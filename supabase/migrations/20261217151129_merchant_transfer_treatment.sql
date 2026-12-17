-- Own-account transfers on merchants, and "mark as completed" for own-account transfers.
--
-- 1) treatments.is_acknowledged: the user accepts a TRANSFER as accounted for, so it is COMPLETED
--    even if only one side (or unequal sides) is linked. Only meaningful for TRANSFER.
-- 2) merchants.treatment_id: a merchant can point at a TRANSFER treatment. New imports then link
--    the full amount of every matching transaction to it automatically, and the user can apply it
--    to the merchant's existing transactions.

alter table public.treatments
  add column is_acknowledged boolean not null default false,
  add constraint treatments_ack_transfer_only check (not is_acknowledged or kind = 'TRANSFER');

-- Status: an acknowledged TRANSFER with at least one linked transaction is COMPLETED.
-- (New column is appended last so the view can be replaced in place.)
create or replace view public.treatment_summaries
with (security_invoker = true)
as
select
  q.id, q.user_id, q.kind, q.title, q.contact_id, q.contact_name, q.expected_amount, q.note,
  q.is_cancelled, q.created_at, q.updated_at, q.allocation_count, q.received_total, q.paid_total,
  greatest(q.received_total - q.paid_total, 0)::numeric(14, 2) as held_amount,
  greatest(q.paid_total - q.received_total, 0)::numeric(14, 2) as unreimbursed_amount,
  least(q.received_total, q.paid_total)::numeric(14, 2) as settled_amount,
  q.excess_amount,
  (q.received_total - q.paid_total)::numeric(14, 2) as remaining_balance,
  (case
    when q.is_cancelled then 'CANCELLED'
    when q.allocation_count = 0 then 'PENDING'
    when q.kind = 'TRANSFER' and q.is_acknowledged then 'COMPLETED'
    when q.excess_amount > 0 then 'UNBALANCED'
    when q.kind = 'TRANSFER' and q.received_total > 0 and q.paid_total > 0 and q.received_total <> q.paid_total then 'UNBALANCED'
    when q.received_total > 0 and q.paid_total > 0 and q.received_total = q.paid_total
         and (q.expected_amount is null or q.paid_total >= q.expected_amount) then 'COMPLETED'
    when q.received_total > 0 and q.paid_total > 0 then 'PARTIAL'
    else 'PENDING'
  end)::text as status,
  q.is_acknowledged
from (
  select
    tr.id, tr.user_id, tr.kind, tr.title, tr.contact_id, c.name as contact_name, tr.expected_amount,
    tr.note, tr.is_cancelled, tr.created_at, tr.updated_at, tr.is_acknowledged,
    count(a.id)::integer as allocation_count,
    coalesce(sum(a.amount) filter (where t.transaction_type = 'INCOME'), 0)::numeric(14, 2) as received_total,
    coalesce(sum(a.amount) filter (where t.transaction_type = 'EXPENSE'), 0)::numeric(14, 2) as paid_total,
    (case
      when tr.kind = 'PASS_THROUGH' and tr.expected_amount is not null then
        greatest(
          coalesce(sum(a.amount) filter (where t.transaction_type = 'INCOME'), 0)
          - greatest(tr.expected_amount, coalesce(sum(a.amount) filter (where t.transaction_type = 'EXPENSE'), 0)),
          0)
      else 0
    end)::numeric(14, 2) as excess_amount
  from public.treatments tr
  left join public.contacts c on c.id = tr.contact_id and c.user_id = tr.user_id
  left join public.transaction_allocations a on a.treatment_id = tr.id and a.user_id = tr.user_id
  left join public.transactions t on t.id = a.transaction_id and t.user_id = a.user_id
  group by tr.id, c.name
) q;

-- Merchant -> treatment ---------------------------------------------------------------------
alter table public.merchants add column treatment_id uuid;

-- A treatment that still has allocations cannot be deleted, so this only ever nulls on an empty one.
alter table public.merchants
  add constraint merchants_treatment_fkey
  foreign key (treatment_id, user_id) references public.treatments (id, user_id)
  on delete set null (treatment_id);

create index merchants_treatment_idx on public.merchants (treatment_id, user_id);

create or replace function public.merchants_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category_id is null then
    new.auto_categorize := false;
  end if;
  if new.treatment_id is not null
     and (tg_op = 'INSERT' or new.treatment_id is distinct from old.treatment_id)
     and not exists (
       select 1 from public.treatments tr
       where tr.id = new.treatment_id and tr.user_id = new.user_id
         and tr.kind = 'TRANSFER' and not tr.is_cancelled) then
    raise exception 'A merchant can only use an active own-account transfer treatment'
      using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

grant update (treatment_id) on public.merchants to authenticated;

-- The view's column order changes, so it has to be recreated.
drop view public.merchant_summaries;
create view public.merchant_summaries
with (security_invoker = true)
as
select
  m.id,
  m.user_id,
  m.transaction_type,
  m.merchant_name,
  m.normalized_name,
  m.representative_description,
  m.category_id,
  m.auto_categorize,
  m.created_at,
  m.updated_at,
  count(t.id)::integer as transaction_count,
  max(t.transaction_date) as last_transaction_date,
  m.treatment_id
from public.merchants m
join public.transactions t
  on t.merchant_id = m.id and t.user_id = m.user_id
group by m.id
having count(t.id) >= 2;

revoke all on public.merchant_summaries from anon, authenticated;
grant select on public.merchant_summaries to authenticated;

-- Links the full amount of transactions to their merchant's treatment. Only touches transactions
-- that have nothing allocated and nothing committed to Shared Expenses yet, so it never
-- overrides a choice the user already made. Returns how many transactions were linked.
create or replace function public.apply_merchant_treatments(
  p_import_id uuid default null,
  p_merchant_id uuid default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_count integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  with todo as (
    select t.id as transaction_id, t.amount, m.treatment_id
    from public.transactions t
    join public.merchants m on m.id = t.merchant_id and m.user_id = t.user_id
    join public.treatments tr on tr.id = m.treatment_id and tr.user_id = m.user_id
    where t.user_id = v_user_id
      and tr.kind = 'TRANSFER' and not tr.is_cancelled
      and (p_import_id is null or t.import_id = p_import_id)
      and (p_merchant_id is null or m.id = p_merchant_id)
      and not exists (select 1 from public.transaction_allocations a where a.transaction_id = t.id)
      and public.shared_committed(t.id) = 0
  ),
  ins as (
    insert into public.transaction_allocations (user_id, transaction_id, treatment_id, amount)
    select v_user_id, d.transaction_id, d.treatment_id, d.amount from todo d
    returning 1
  )
  select count(*)::integer into v_count from ins;
  return v_count;
end;
$$;

-- Sets (or clears) a merchant's transfer treatment, optionally linking its existing transactions.
-- Clearing never unlinks anything that was already allocated.
create or replace function public.set_merchant_treatment(
  p_merchant_id uuid,
  p_treatment_id uuid,
  p_apply_to_existing boolean default false
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  update public.merchants
  set treatment_id = p_treatment_id
  where id = p_merchant_id and user_id = v_user_id;
  if not found then
    raise exception 'Merchant not found' using errcode = 'P0002';
  end if;

  if p_treatment_id is not null and p_apply_to_existing then
    return public.apply_merchant_treatments(null, p_merchant_id);
  end if;
  return 0;
end;
$$;

-- Same atomic import as before; additionally links rows of merchants that have a transfer treatment.
create or replace function public.import_statement(
  p_import jsonb,
  p_transactions jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_import_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if jsonb_typeof(p_transactions) is distinct from 'array'
     or jsonb_array_length(p_transactions) = 0 then
    raise exception 'At least one transaction is required' using errcode = '22023';
  end if;

  insert into public.statement_imports (
    user_id, bank_name, account_holder_name,
    statement_period_start, statement_period_end, file_name, file_hash
  )
  values (
    v_user_id,
    p_import ->> 'bank_name',
    p_import ->> 'account_holder_name',
    (p_import ->> 'statement_period_start')::date,
    (p_import ->> 'statement_period_end')::date,
    p_import ->> 'file_name',
    p_import ->> 'file_hash'
  )
  returning id into v_import_id;

  insert into public.transactions (
    user_id, import_id, transaction_date, transaction_time, description,
    transaction_type, amount, balance, category_id, merchant_id
  )
  select
    v_user_id, v_import_id, t.transaction_date, t.transaction_time,
    t.description, t.transaction_type, t.amount, t.balance,
    coalesce(t.category_id, case when m.auto_categorize then m.category_id end),
    m.id
  from jsonb_to_recordset(p_transactions) as t (
    transaction_date date,
    transaction_time time,
    description text,
    transaction_type text,
    amount numeric,
    balance numeric,
    category_id uuid
  )
  left join public.merchants m
    on m.user_id = v_user_id
   and m.transaction_type = t.transaction_type
   and m.normalized_name = public.merchant_key(t.description);

  perform public.refresh_merchants(v_import_id);
  perform public.apply_merchant_treatments(v_import_id, null);

  return v_import_id;
end;
$$;

revoke all on function public.apply_merchant_treatments(uuid, uuid) from public, anon;
revoke all on function public.set_merchant_treatment(uuid, uuid, boolean) from public, anon;
revoke all on function public.import_statement(jsonb, jsonb) from public, anon;
grant execute on function public.apply_merchant_treatments(uuid, uuid) to authenticated;
grant execute on function public.set_merchant_treatment(uuid, uuid, boolean) to authenticated;
grant execute on function public.import_statement(jsonb, jsonb) to authenticated;
