-- A treatment is completed when money in equals money out and the expected amount is covered
-- (a returned excess makes the total paid larger than the expected amount).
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
    when q.excess_amount > 0 then 'UNBALANCED'
    when q.kind = 'TRANSFER' and q.received_total > 0 and q.paid_total > 0 and q.received_total <> q.paid_total then 'UNBALANCED'
    when q.received_total > 0 and q.paid_total > 0 and q.received_total = q.paid_total
         and (q.expected_amount is null or q.paid_total >= q.expected_amount) then 'COMPLETED'
    when q.received_total > 0 and q.paid_total > 0 then 'PARTIAL'
    else 'PENDING'
  end)::text as status
from (
  select
    tr.id, tr.user_id, tr.kind, tr.title, tr.contact_id, c.name as contact_name, tr.expected_amount,
    tr.note, tr.is_cancelled, tr.created_at, tr.updated_at,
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
