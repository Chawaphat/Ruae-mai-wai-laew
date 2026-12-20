-- Monthly categories + recurring payment plans (instalments, subscriptions) with optional friend shares.
-- Plans are a planning tool: they never create or change transactions. Spending in categories flagged
-- is_monthly is compared with the plans on the dashboard.

alter table public.categories add column is_monthly boolean not null default false;

-- Existing user's fixed-cost categories: utilities ("Bills") and a new instalments category.
update public.categories set is_monthly = true where type = 'EXPENSE' and name = 'Bills';
insert into public.categories (user_id, name, type, icon, color, is_monthly)
select distinct c.user_id, 'Installments & Payments', 'EXPENSE', 'tag', '#5b6fd6', true
from public.categories c
where not exists (
  select 1 from public.categories x where x.user_id = c.user_id and x.type = 'EXPENSE' and x.name = 'Installments & Payments'
);

create table public.recurring_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  category_id uuid references public.categories (id) on delete set null,
  monthly_amount numeric(14, 2) not null check (monthly_amount > 0),
  -- Fixed-term plans: total_months set (and total_amount is the full price). Ongoing plans: both null.
  total_amount numeric(14, 2) check (total_amount is null or total_amount > 0),
  total_months integer check (total_months is null or total_months > 0),
  start_date date not null,
  note text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_plans_id_user_key unique (id, user_id),
  constraint recurring_plans_term_check check ((total_months is null) = (total_amount is null))
);
create index recurring_plans_user_idx on public.recurring_plans (user_id, start_date);
create index recurring_plans_category_idx on public.recurring_plans (category_id);

create table public.recurring_plan_shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null,
  contact_id uuid not null,
  monthly_share numeric(14, 2) not null check (monthly_share > 0),
  constraint recurring_plan_shares_plan_fkey
    foreign key (plan_id, user_id) references public.recurring_plans (id, user_id) on delete cascade,
  constraint recurring_plan_shares_contact_fkey
    foreign key (contact_id, user_id) references public.contacts (id, user_id),
  constraint recurring_plan_shares_unique unique (plan_id, contact_id)
);
create index recurring_plan_shares_user_idx on public.recurring_plan_shares (user_id);
create index recurring_plan_shares_contact_idx on public.recurring_plan_shares (contact_id, user_id);

create or replace function public.recurring_plans_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger recurring_plans_touch before update on public.recurring_plans
  for each row execute function public.recurring_plans_touch();

alter table public.recurring_plans enable row level security;
alter table public.recurring_plan_shares enable row level security;

create policy "recurring_plans_select_own" on public.recurring_plans for select to authenticated using ((select auth.uid()) = user_id);
create policy "recurring_plans_insert_own" on public.recurring_plans for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "recurring_plans_update_own" on public.recurring_plans for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "recurring_plans_delete_own" on public.recurring_plans for delete to authenticated using ((select auth.uid()) = user_id);
create policy "recurring_plan_shares_select_own" on public.recurring_plan_shares for select to authenticated using ((select auth.uid()) = user_id);
create policy "recurring_plan_shares_insert_own" on public.recurring_plan_shares for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "recurring_plan_shares_update_own" on public.recurring_plan_shares for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "recurring_plan_shares_delete_own" on public.recurring_plan_shares for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.recurring_plans, public.recurring_plan_shares from anon, authenticated;
grant select, insert, update, delete on public.recurring_plans, public.recurring_plan_shares to authenticated;

-- Creates (p_id null) or updates a plan and replaces its friend shares atomically.
create or replace function public.save_recurring_plan(
  p_id uuid,
  p_name text,
  p_category_id uuid,
  p_monthly numeric,
  p_total numeric,
  p_months integer,
  p_start date,
  p_note text,
  p_active boolean,
  p_shares jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_sum numeric;
  v_bad integer;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_shares is null or jsonb_typeof(p_shares) <> 'array' then
    raise exception 'Shares must be a list' using errcode = '22023';
  end if;
  if p_category_id is not null and not exists (
    select 1 from public.categories c where c.id = p_category_id and c.user_id = v_user and c.type = 'EXPENSE'
  ) then
    raise exception 'The category must be one of your expense categories' using errcode = '23514';
  end if;

  select count(*), coalesce(sum(x.monthly_share), 0) into v_bad, v_sum
  from jsonb_to_recordset(p_shares) as x(contact_id uuid, monthly_share numeric);
  if v_sum > p_monthly then
    raise exception 'Friend shares (%) exceed the monthly amount (%)', v_sum, p_monthly using errcode = '23514';
  end if;

  if p_id is null then
    insert into public.recurring_plans (user_id, name, category_id, monthly_amount, total_amount, total_months, start_date, note, is_active)
    values (v_user, btrim(p_name), p_category_id, p_monthly, p_total, p_months, p_start, nullif(btrim(p_note), ''), p_active)
    returning id into v_id;
  else
    update public.recurring_plans
    set name = btrim(p_name), category_id = p_category_id, monthly_amount = p_monthly, total_amount = p_total,
        total_months = p_months, start_date = p_start, note = nullif(btrim(p_note), ''), is_active = p_active
    where id = p_id and user_id = v_user
    returning id into v_id;
    if v_id is null then
      raise exception 'Plan not found' using errcode = 'P0002';
    end if;
    delete from public.recurring_plan_shares where plan_id = v_id and user_id = v_user;
  end if;

  insert into public.recurring_plan_shares (user_id, plan_id, contact_id, monthly_share)
  select v_user, v_id, x.contact_id, round(x.monthly_share, 2)
  from jsonb_to_recordset(p_shares) as x(contact_id uuid, monthly_share numeric);
  return v_id;
end;
$$;
revoke all on function public.save_recurring_plan(uuid, text, uuid, numeric, numeric, integer, date, text, boolean, jsonb) from public, anon;
grant execute on function public.save_recurring_plan(uuid, text, uuid, numeric, numeric, integer, date, text, boolean, jsonb) to authenticated;
