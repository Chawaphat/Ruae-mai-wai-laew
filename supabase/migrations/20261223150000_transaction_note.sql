-- Statements can print a separate user note next to the description (SCB "DESC : ... NOTE : ...").
-- The note is stored apart from the description so merchant matching keeps using the description only.
alter table public.transactions add column note text;

drop view public.transaction_list;
create view public.transaction_list
with (security_invoker = true)
as
select
  t.*,
  exists (
    select 1 from public.transaction_allocations a
    join public.treatments tr on tr.id = a.treatment_id and tr.user_id = a.user_id
    where a.transaction_id = t.id and a.user_id = t.user_id and tr.kind = 'PASS_THROUGH' and not tr.is_cancelled
  ) as has_pass_through,
  exists (
    select 1 from public.transaction_allocations a
    join public.treatments tr on tr.id = a.treatment_id and tr.user_id = a.user_id
    where a.transaction_id = t.id and a.user_id = t.user_id and tr.kind = 'TRANSFER' and not tr.is_cancelled
  ) as has_transfer,
  (t.transaction_type = 'INCOME'
    and exists (select 1 from public.expense_settlements st where st.transaction_id = t.id and st.user_id = t.user_id)
    and coalesce((select sum(st.amount) from public.expense_settlements st where st.transaction_id = t.id and st.user_id = t.user_id), 0)
      + coalesce((
          select sum(a.amount) from public.transaction_allocations a
          left join public.treatments tr on tr.id = a.treatment_id and tr.user_id = a.user_id
          where a.transaction_id = t.id and a.user_id = t.user_id and (a.treatment_id is null or not tr.is_cancelled)
        ), 0) >= t.amount) as is_fully_reimbursed,
  m.contact_id,
  c.name as contact_name
from public.transactions t
left join public.merchants m on m.id = t.merchant_id and m.user_id = t.user_id
left join public.contacts c on c.id = m.contact_id and c.user_id = m.user_id;

grant select on public.transaction_list to authenticated;

create or replace function public.import_statement(
  p_import jsonb,
  p_transactions jsonb
)
returns uuid
language plpgsql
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
    user_id, import_id, transaction_date, transaction_time, description, note,
    transaction_type, amount, balance, category_id, merchant_id
  )
  select
    v_user_id, v_import_id, t.transaction_date, t.transaction_time,
    t.description, nullif(btrim(t.note), ''), t.transaction_type, t.amount, t.balance,
    coalesce(t.category_id, case when m.auto_categorize then m.category_id end),
    m.id
  from jsonb_to_recordset(p_transactions) as t (
    transaction_date date,
    transaction_time time,
    description text,
    note text,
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
