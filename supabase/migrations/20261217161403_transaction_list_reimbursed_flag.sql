-- Adds is_fully_reimbursed: an INCOME transaction whose repayments (settlements) cover its whole amount.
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
  (t.transaction_type = 'INCOME' and coalesce((
    select sum(st.amount) from public.expense_settlements st
    where st.transaction_id = t.id and st.user_id = t.user_id
  ), 0) >= t.amount) as is_fully_reimbursed
from public.transactions t;
