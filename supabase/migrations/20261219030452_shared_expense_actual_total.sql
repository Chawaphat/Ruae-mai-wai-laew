-- A shared expense may now have an actual total larger than the bank transaction
-- (e.g. paid 300 for the court, and 100 for shuttlecocks, split 400 between 6 people).
-- The shares must add up to the total; the total can never be below what the transaction cost.
create or replace function public.shared_expenses_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_amount numeric;
  v_date date;
begin
  select t.amount, t.transaction_date into v_amount, v_date
  from public.transactions t
  where t.id = new.transaction_id and t.user_id = new.user_id;
  if found then
    if new.total_amount < v_amount then
      raise exception 'The total cannot be less than the transaction amount' using errcode = '23514';
    end if;
    new.expense_date := v_date;
  end if;
  return new;
end;
$$;

drop function public.save_shared_expense(uuid, text, text, text, jsonb);

create function public.save_shared_expense(
  p_transaction_id uuid,
  p_title text,
  p_note text,
  p_split_method text,
  p_participants jsonb,
  p_total numeric default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_amount numeric;
  v_total numeric;
  v_type text;
  v_expense_id uuid;
  v_count integer;
  v_owners integer;
  v_sum numeric;
  v_min numeric;
  v_max numeric;
  v_bad integer;
  v_contacts integer;
  v_distinct integer;
  v_name text;
  p record;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_split_method not in ('EQUAL', 'CUSTOM') then
    raise exception 'Unknown split method' using errcode = '22023';
  end if;
  if p_title is null or length(btrim(p_title)) = 0 then
    raise exception 'A title is required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_participants) is distinct from 'array' then
    raise exception 'Participants must be a list' using errcode = '22023';
  end if;

  select t.amount, t.transaction_type into v_amount, v_type
  from public.transactions t
  where t.id = p_transaction_id and t.user_id = v_user_id
  for update;
  if not found then
    raise exception 'Transaction not found' using errcode = 'P0002';
  end if;
  if v_type <> 'EXPENSE' then
    raise exception 'Only expenses can be split' using errcode = '22023';
  end if;

  v_total := coalesce(p_total, v_amount);
  if v_total <> round(v_total, 2) then
    raise exception 'The total must have at most 2 decimals' using errcode = '22023';
  end if;
  if v_total < v_amount then
    raise exception 'The total cannot be less than the transaction amount (%)', v_amount using errcode = '23514';
  end if;

  select
    count(*),
    count(*) filter (where coalesce(x.is_owner, false)),
    coalesce(sum(x.share_amount), 0),
    coalesce(min(x.share_amount), 0),
    coalesce(max(x.share_amount), 0),
    count(*) filter (where x.share_amount is null or x.share_amount <> round(x.share_amount, 2)
                       or (coalesce(x.is_owner, false) = (x.contact_id is not null))),
    count(x.contact_id),
    count(distinct x.contact_id)
  into v_count, v_owners, v_sum, v_min, v_max, v_bad, v_contacts, v_distinct
  from jsonb_to_recordset(p_participants) as x(contact_id uuid, is_owner boolean, share_amount numeric);

  if v_count < 2 then
    raise exception 'Add at least one other participant' using errcode = '22023';
  end if;
  if v_owners <> 1 or v_bad > 0 or v_contacts <> v_distinct then
    raise exception 'Participants are not valid' using errcode = '22023';
  end if;
  if v_min < 0 then
    raise exception 'Shares cannot be negative' using errcode = '23514';
  end if;
  if v_sum <> v_total then
    raise exception 'Shares (%) must add up to %', v_sum, v_total using errcode = '23514';
  end if;
  if p_split_method = 'EQUAL' and v_max - v_min > 0.01 then
    raise exception 'An equal split cannot differ by more than 0.01' using errcode = '23514';
  end if;

  select e.id into v_expense_id
  from public.shared_expenses e
  where e.transaction_id = p_transaction_id and e.user_id = v_user_id
  for update;

  if v_expense_id is null then
    insert into public.shared_expenses (user_id, transaction_id, title, total_amount, split_method, expense_date, note)
    select v_user_id, t.id, btrim(p_title), v_total, p_split_method, t.transaction_date, nullif(btrim(p_note), '')
    from public.transactions t where t.id = p_transaction_id
    returning id into v_expense_id;
  else
    update public.shared_expenses
    set title = btrim(p_title), total_amount = v_total, split_method = p_split_method, note = nullif(btrim(p_note), '')
    where id = v_expense_id;

    if exists (
      select 1
      from public.expense_splits s
      join public.expense_settlements st on st.expense_split_id = s.id
      where s.shared_expense_id = v_expense_id
        and not s.is_owner
        and s.contact_id not in (
          select x.contact_id
          from jsonb_to_recordset(p_participants) as x(contact_id uuid)
          where x.contact_id is not null
        )
    ) then
      raise exception 'A participant with repayments cannot be removed' using errcode = '23503';
    end if;

    delete from public.expense_splits s
    where s.shared_expense_id = v_expense_id
      and not s.is_owner
      and s.contact_id not in (
        select x.contact_id
        from jsonb_to_recordset(p_participants) as x(contact_id uuid)
        where x.contact_id is not null
      );
  end if;

  for p in
    select x.contact_id, coalesce(x.is_owner, false) as is_owner, x.share_amount
    from jsonb_to_recordset(p_participants) as x(contact_id uuid, is_owner boolean, share_amount numeric)
  loop
    if p.is_owner then
      update public.expense_splits set share_amount = p.share_amount
      where shared_expense_id = v_expense_id and is_owner;
      if not found then
        insert into public.expense_splits (user_id, shared_expense_id, contact_id, participant_name_snapshot, is_owner, share_amount)
        values (v_user_id, v_expense_id, null, 'Me', true, p.share_amount);
      end if;
    else
      update public.expense_splits set share_amount = p.share_amount
      where shared_expense_id = v_expense_id and contact_id = p.contact_id;
      if not found then
        select c.name into v_name from public.contacts c where c.id = p.contact_id and c.user_id = v_user_id;
        if v_name is null then
          raise exception 'Contact not found' using errcode = 'P0002';
        end if;
        insert into public.expense_splits (user_id, shared_expense_id, contact_id, participant_name_snapshot, is_owner, share_amount)
        values (v_user_id, v_expense_id, p.contact_id, v_name, false, p.share_amount);
      end if;
    end if;
  end loop;

  return v_expense_id;
end;
$$;

revoke all on function public.save_shared_expense(uuid, text, text, text, jsonb, numeric) from public, anon;
grant execute on function public.save_shared_expense(uuid, text, text, text, jsonb, numeric) to authenticated;
