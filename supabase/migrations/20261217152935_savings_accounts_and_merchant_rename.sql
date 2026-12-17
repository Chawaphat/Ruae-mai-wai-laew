-- Savings accounts (own accounts such as KBank / Kept), balance snapshots, and merchant renaming.
-- Cash-flow reporting is unchanged: TRANSFER treatments already remove transfers from income/expense.
-- A TRANSFER treatment may point at a savings account; money moved through it counts as savings.

-- ------------------------------------------------------------ savings_accounts
create table public.savings_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  note text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint savings_accounts_id_user_key unique (id, user_id)
);
create unique index savings_accounts_user_name_unique on public.savings_accounts (user_id, lower(btrim(name)));

create table public.savings_balances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null,
  as_of date not null,
  balance numeric(14, 2) not null check (balance >= 0),
  created_at timestamptz not null default now(),
  constraint savings_balances_account_fkey
    foreign key (account_id, user_id) references public.savings_accounts (id, user_id) on delete cascade,
  constraint savings_balances_account_date_key unique (account_id, as_of)
);
create index savings_balances_user_idx on public.savings_balances (user_id);

create or replace function public.savings_accounts_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger savings_accounts_touch before update on public.savings_accounts
  for each row execute function public.savings_accounts_touch();

alter table public.savings_accounts enable row level security;
alter table public.savings_balances enable row level security;

create policy "savings_accounts_select_own" on public.savings_accounts for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "savings_accounts_insert_own" on public.savings_accounts for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "savings_accounts_update_own" on public.savings_accounts for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "savings_accounts_delete_own" on public.savings_accounts for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "savings_balances_select_own" on public.savings_balances for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "savings_balances_insert_own" on public.savings_balances for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "savings_balances_update_own" on public.savings_balances for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "savings_balances_delete_own" on public.savings_balances for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.savings_accounts, public.savings_balances from anon, authenticated;
grant select, insert, delete on public.savings_accounts, public.savings_balances to authenticated;
grant update (name, note, is_archived) on public.savings_accounts to authenticated;
grant update (as_of, balance) on public.savings_balances to authenticated;

-- ------------------------------------------------- treatments -> savings account
alter table public.treatments add column savings_account_id uuid;
alter table public.treatments
  add constraint treatments_savings_account_fkey
    foreign key (savings_account_id, user_id) references public.savings_accounts (id, user_id)
    on delete set null (savings_account_id),
  add constraint treatments_savings_transfer_only
    check (savings_account_id is null or kind = 'TRANSFER');
create index treatments_savings_account_idx on public.treatments (savings_account_id, user_id);

-- --------------------------------------------------------------- summary view
-- deposited  = money that left the bank account into this account (EXPENSE slices)
-- withdrawn  = money that came back (INCOME slices)
-- estimated  = latest snapshot + net flows after the snapshot date (or all net flows without one).
-- Interest and fees are not tracked, so record a snapshot to correct the estimate.
create view public.savings_account_summaries
with (security_invoker = true)
as
with flows as (
  select tr.savings_account_id as account_id, r.transaction_date, r.transaction_type, r.amount
  from public.treatment_allocation_report r
  join public.treatments tr on tr.id = r.treatment_id and tr.user_id = r.user_id
  where tr.savings_account_id is not null
)
select
  a.id, a.user_id, a.name, a.note, a.is_archived, a.created_at,
  coalesce(sum(f.amount) filter (where f.transaction_type = 'EXPENSE'), 0)::numeric(14, 2) as deposited,
  coalesce(sum(f.amount) filter (where f.transaction_type = 'INCOME'), 0)::numeric(14, 2) as withdrawn,
  s.balance as snapshot_balance,
  s.as_of as snapshot_date,
  (coalesce(s.balance, 0) + coalesce(sum(case when f.transaction_type = 'EXPENSE' then f.amount else -f.amount end)
      filter (where s.as_of is null or f.transaction_date > s.as_of), 0))::numeric(14, 2) as estimated_balance
from public.savings_accounts a
left join flows f on f.account_id = a.id
left join lateral (
  select b.balance, b.as_of from public.savings_balances b
  where b.account_id = a.id and b.user_id = a.user_id
  order by b.as_of desc limit 1
) s on true
group by a.id, a.user_id, a.name, a.note, a.is_archived, a.created_at, s.balance, s.as_of;

revoke all on public.savings_account_summaries from anon, authenticated;
grant select on public.savings_account_summaries to authenticated;

-- ------------------------------------------------------------ merchant rename
-- Matching uses normalized_name, so renaming only changes the display name; it is kept on later imports
-- because refresh_merchants never overwrites an existing merchant.
grant update (merchant_name) on public.merchants to authenticated;
grant update (savings_account_id) on public.treatments to authenticated;

-- ------------------------------------------------ default accounts (existing users)
insert into public.savings_accounts (user_id, name)
select u.id, n.name
from auth.users u
cross join (values ('KBank (กสิกร)'), ('Kept (กรุงศรี)')) as n (name)
on conflict do nothing;
