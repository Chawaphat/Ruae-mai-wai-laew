-- Merchant management and opt-in automatic categorization.
-- A merchant is a recurring description (>= 2 transactions, same user and type).
-- Auto categorization is OFF by default and only acts when the user turns it on.

-- Single source of truth for matching. Conservative on purpose: Unicode (NFKC),
-- trimmed, whitespace collapsed, lower-cased. Nothing else is stripped, so
-- "PromptPay x1234 A" and "PromptPay x5678 B" stay different merchants.
-- The TypeScript twin is merchantKey() in src/lib/merchants/normalize.ts.
create or replace function public.merchant_key(p_description text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(btrim(regexp_replace(normalize(coalesce(p_description, ''), NFKC), '\s+', ' ', 'g')));
$$;

create table public.merchants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  transaction_type text not null check (transaction_type in ('INCOME', 'EXPENSE')),
  merchant_name text not null check (length(btrim(merchant_name)) > 0),
  normalized_name text not null check (length(normalized_name) > 0),
  representative_description text not null,
  category_id uuid,
  auto_categorize boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint merchants_user_type_name_key unique (user_id, transaction_type, normalized_name),
  -- Target for the transactions composite foreign key (ownership + type match).
  constraint merchants_id_user_type_key unique (id, user_id, transaction_type),
  -- Category must belong to the same user and match the merchant's type.
  -- Deleting a category only nulls category_id (the trigger below then turns auto off).
  constraint merchants_category_fkey
    foreign key (category_id, user_id, transaction_type)
    references public.categories (id, user_id, type)
    on delete set null (category_id),
  constraint merchants_auto_needs_category check (not auto_categorize or category_id is not null)
);

create index merchants_category_idx on public.merchants (category_id, user_id, transaction_type);

create or replace function public.merchants_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category_id is null then
    new.auto_categorize := false;
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger merchants_before_write
  before insert or update on public.merchants
  for each row execute function public.merchants_before_write();

alter table public.transactions add column merchant_id uuid;

alter table public.transactions
  add constraint transactions_merchant_fkey
  foreign key (merchant_id, user_id, transaction_type)
  references public.merchants (id, user_id, transaction_type)
  on delete set null (merchant_id);

create index transactions_merchant_idx
  on public.transactions (merchant_id, user_id, transaction_type);
create index transactions_merchant_key_idx
  on public.transactions (user_id, transaction_type, (public.merchant_key(description)));

-- If the description or type changes, the old merchant link no longer applies.
create or replace function public.transactions_reset_merchant()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.description is distinct from old.description
     or new.transaction_type is distinct from old.transaction_type then
    new.merchant_id := null;
  end if;
  return new;
end;
$$;

create trigger transactions_reset_merchant
  before update on public.transactions
  for each row execute function public.transactions_reset_merchant();

alter table public.merchants enable row level security;

revoke all on public.merchants from anon, authenticated;
grant select, insert, delete on public.merchants to authenticated;
-- Users can only change the category and the auto setting.
grant update (category_id, auto_categorize) on public.merchants to authenticated;

create policy "merchants_select_own" on public.merchants
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "merchants_insert_own" on public.merchants
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "merchants_update_own" on public.merchants
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "merchants_delete_own" on public.merchants
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Only merchants with at least 2 transactions are listed; the count is derived, never stored.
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
  max(t.transaction_date) as last_transaction_date
from public.merchants m
join public.transactions t
  on t.merchant_id = m.id and t.user_id = m.user_id
group by m.id
having count(t.id) >= 2;

revoke all on public.merchant_summaries from anon, authenticated;
grant select on public.merchant_summaries to authenticated;

-- Registers merchants for descriptions that now have >= 2 matching transactions and
-- links every unlinked matching transaction to its merchant. Never touches categories.
create or replace function public.refresh_merchants(p_import_id uuid default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_new integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  with cand as (
    select distinct t.transaction_type, public.merchant_key(t.description) as k
    from public.transactions t
    where t.user_id = v_user_id
      and t.merchant_id is null
      and (p_import_id is null or t.import_id = p_import_id)
  ),
  stats as (
    select
      c.transaction_type,
      c.k,
      (array_agg(t.description order by t.transaction_date desc, t.transaction_time desc nulls last, t.id))[1] as rep
    from cand c
    join public.transactions t
      on t.user_id = v_user_id
     and t.transaction_type = c.transaction_type
     and public.merchant_key(t.description) = c.k
    where c.k <> ''
    group by c.transaction_type, c.k
    having count(*) >= 2
  )
  insert into public.merchants (user_id, transaction_type, normalized_name, merchant_name, representative_description)
  select
    v_user_id,
    s.transaction_type,
    s.k,
    coalesce(
      nullif(btrim(regexp_replace(btrim(s.rep), '^(จ่ายบิล|รับโอนจาก|โอนไป)\s+', '')), ''),
      btrim(s.rep)
    ),
    btrim(s.rep)
  from stats s
  on conflict (user_id, transaction_type, normalized_name) do nothing;
  get diagnostics v_new = row_count;

  update public.transactions t
  set merchant_id = m.id
  from public.merchants m
  where t.user_id = v_user_id
    and t.merchant_id is null
    and m.user_id = v_user_id
    and m.transaction_type = t.transaction_type
    and m.normalized_name = public.merchant_key(t.description);

  return v_new;
end;
$$;

-- Changes a merchant's category; optionally re-categorizes all of its transactions.
-- One function call = one database transaction, so both changes happen or neither.
create or replace function public.update_merchant_category(
  p_merchant_id uuid,
  p_category_id uuid,
  p_apply_to_transactions boolean default false
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_updated integer := 0;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  update public.merchants
  set category_id = p_category_id
  where id = p_merchant_id and user_id = v_user_id;
  if not found then
    raise exception 'Merchant not found' using errcode = 'P0002';
  end if;

  if p_apply_to_transactions then
    update public.transactions
    set category_id = p_category_id
    where merchant_id = p_merchant_id and user_id = v_user_id;
    get diagnostics v_updated = row_count;
  end if;

  return v_updated;
end;
$$;

-- Same atomic import as before, now merchant-aware:
--  * rows of a known merchant with auto categorization ON get its category,
--    unless the caller already chose one (manual choices are never overwritten);
--  * merchants are registered/linked once a description has >= 2 transactions.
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

  return v_import_id;
end;
$$;

revoke all on function public.merchant_key(text) from public, anon;
revoke all on function public.refresh_merchants(uuid) from public, anon;
revoke all on function public.update_merchant_category(uuid, uuid, boolean) from public, anon;
revoke all on function public.import_statement(jsonb, jsonb) from public, anon;
revoke all on function public.merchants_before_write() from public, anon, authenticated;
revoke all on function public.transactions_reset_merchant() from public, anon, authenticated;
grant execute on function public.merchant_key(text) to authenticated;
grant execute on function public.refresh_merchants(uuid) to authenticated;
grant execute on function public.update_merchant_category(uuid, uuid, boolean) to authenticated;
grant execute on function public.import_statement(jsonb, jsonb) to authenticated;

-- Link any pre-existing transactions (no-op when there is no data or no session).
-- Backfill runs per user so it cannot cross user boundaries.
do $$
declare
  u record;
begin
  for u in select distinct user_id from public.transactions loop
    perform set_config('request.jwt.claim.sub', u.user_id::text, true);
    perform public.refresh_merchants(null);
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
