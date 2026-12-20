-- is_fully_reimbursed now also counts the remainder booked as personal income (e.g. Other Income),
-- so an incoming transaction with nothing left available is hidden by "Hide Reimbursement".
create or replace view public.transaction_list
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
