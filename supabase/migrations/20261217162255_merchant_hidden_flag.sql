-- Hidden merchants stay in the database and keep matching/auto-categorizing; the UI just leaves them out.
alter table public.merchants add column is_hidden boolean not null default false;
grant update (is_hidden) on public.merchants to authenticated;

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
  m.is_hidden
from public.merchants m
join public.transactions t
  on t.merchant_id = m.id and t.user_id = m.user_id
group by m.id
having count(t.id) >= 2;
