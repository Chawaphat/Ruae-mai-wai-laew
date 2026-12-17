-- transactions + flags for active (non-cancelled) treatment links; used by the Transactions filter.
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
  ) as has_transfer
from public.transactions t;

revoke all on public.transaction_list from anon, authenticated;
grant select on public.transaction_list to authenticated;
