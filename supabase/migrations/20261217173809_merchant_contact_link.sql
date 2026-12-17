-- Links statement accounts (merchants) to contacts, so a friend's transfers show up under a nickname.
-- One contact can own several merchants (e.g. a friend's second bank account); a merchant has at most one contact.
alter table public.merchants add column contact_id uuid;

alter table public.merchants
  add constraint merchants_contact_fkey
  foreign key (contact_id, user_id)
  references public.contacts (id, user_id)
  on delete set null (contact_id);

create index merchants_contact_idx on public.merchants (contact_id, user_id);

grant update (contact_id) on public.merchants to authenticated;

create or replace view public.merchant_summaries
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
  m.treatment_id,
  m.is_hidden,
  m.contact_id
from public.merchants m
join public.transactions t
  on t.merchant_id = m.id and t.user_id = m.user_id
group by m.id
having count(t.id) >= 2;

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
  ), 0) >= t.amount) as is_fully_reimbursed,
  m.contact_id,
  c.name as contact_name
from public.transactions t
left join public.merchants m on m.id = t.merchant_id and m.user_id = t.user_id
left join public.contacts c on c.id = m.contact_id and c.user_id = m.user_id;
