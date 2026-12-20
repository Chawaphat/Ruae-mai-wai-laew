-- Links expense transactions to monthly plans. One transaction may pay several plans or several months.
-- period is the first day of the month the payment is for (defaults to the transaction's month).
create table public.recurring_plan_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null,
  transaction_id uuid not null,
  period date not null check (period = date_trunc('month', period)::date),
  amount numeric(14, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  constraint recurring_plan_payments_plan_fkey
    foreign key (plan_id, user_id) references public.recurring_plans (id, user_id) on delete cascade,
  constraint recurring_plan_payments_tx_fkey
    foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade,
  constraint recurring_plan_payments_unique unique (plan_id, transaction_id, period)
);
create index recurring_plan_payments_user_period_idx on public.recurring_plan_payments (user_id, period);
create index recurring_plan_payments_tx_idx on public.recurring_plan_payments (transaction_id, user_id);
create index recurring_plan_payments_plan_idx on public.recurring_plan_payments (plan_id, user_id);

alter table public.recurring_plan_payments enable row level security;
create policy "recurring_plan_payments_select_own" on public.recurring_plan_payments for select to authenticated using ((select auth.uid()) = user_id);
create policy "recurring_plan_payments_insert_own" on public.recurring_plan_payments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "recurring_plan_payments_update_own" on public.recurring_plan_payments for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "recurring_plan_payments_delete_own" on public.recurring_plan_payments for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.recurring_plan_payments from anon, authenticated;
grant select, insert, update, delete on public.recurring_plan_payments to authenticated;

-- Creates or updates the link of one transaction to one plan month, checking the transaction is not over-linked.
create or replace function public.link_plan_payment(p_plan uuid, p_transaction uuid, p_amount numeric, p_period date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tx record;
  v_period date;
  v_other numeric;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  select t.amount, t.transaction_type, t.transaction_date into v_tx
  from public.transactions t where t.id = p_transaction and t.user_id = v_user;
  if not found then
    raise exception 'Transaction not found' using errcode = 'P0002';
  end if;
  if v_tx.transaction_type <> 'EXPENSE' then
    raise exception 'Only expenses can pay a plan' using errcode = '23514';
  end if;
  if not exists (select 1 from public.recurring_plans p where p.id = p_plan and p.user_id = v_user) then
    raise exception 'Plan not found' using errcode = 'P0002';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'The amount must be positive' using errcode = '23514';
  end if;
  v_period := date_trunc('month', coalesce(p_period, v_tx.transaction_date))::date;
  select coalesce(sum(l.amount), 0) into v_other
  from public.recurring_plan_payments l
  where l.transaction_id = p_transaction and l.user_id = v_user
    and not (l.plan_id = p_plan and l.period = v_period);
  if v_other + p_amount > v_tx.amount then
    raise exception 'Linked amounts (%) exceed the transaction amount (%)', v_other + p_amount, v_tx.amount using errcode = '23514';
  end if;
  insert into public.recurring_plan_payments (user_id, plan_id, transaction_id, period, amount)
  values (v_user, p_plan, p_transaction, v_period, p_amount)
  on conflict (plan_id, transaction_id, period) do update set amount = excluded.amount
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.link_plan_payment(uuid, uuid, numeric, date) from public, anon;
grant execute on function public.link_plan_payment(uuid, uuid, numeric, date) to authenticated;
