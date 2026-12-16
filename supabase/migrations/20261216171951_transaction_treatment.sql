-- Transaction Treatment: marks parts of a bank transaction as pass-through money or own-account
-- transfers so they stay out of personal income/expense reports.
-- Original transactions are never changed. Everything here is additive; a transaction with no
-- allocation behaves exactly as before.

-- ---------------------------------------------------------------- treatments
create table public.treatments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('PASS_THROUGH', 'TRANSFER')),
  title text not null check (length(btrim(title)) > 0),
  contact_id uuid,
  expected_amount numeric(14, 2) check (expected_amount is null or expected_amount > 0),
  note text,
  -- Cancelling keeps the allocations for audit/recovery but removes them from every report.
  is_cancelled boolean not null default false,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint treatments_id_user_key unique (id, user_id),
  constraint treatments_contact_fkey
    foreign key (contact_id, user_id) references public.contacts (id, user_id)
);
create index treatments_user_idx on public.treatments (user_id, created_at desc);
create index treatments_contact_idx on public.treatments (contact_id, user_id);

-- ------------------------------------------------------ transaction_allocations
-- A slice of one bank transaction. treatment_id set => the slice belongs to a treatment
-- (pass-through / transfer). treatment_id null => the slice is explicitly personal and
-- carries its own category (e.g. the excess re-classified as a Gift).
create table public.transaction_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  transaction_id uuid not null,
  treatment_id uuid,
  category_id uuid,
  amount numeric(14, 2) not null check (amount > 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transaction_allocations_kind_check
    check (treatment_id is null or category_id is null),
  -- Allocated transactions cannot be deleted; remove the allocation first.
  constraint transaction_allocations_transaction_fkey
    foreign key (transaction_id, user_id) references public.transactions (id, user_id),
  constraint transaction_allocations_treatment_fkey
    foreign key (treatment_id, user_id) references public.treatments (id, user_id),
  -- Ownership and type of the category are verified by the before-write trigger.
  constraint transaction_allocations_category_fkey
    foreign key (category_id) references public.categories (id) on delete set null
);
create unique index transaction_allocations_tx_treatment_unique
  on public.transaction_allocations (transaction_id, treatment_id) where treatment_id is not null;
create unique index transaction_allocations_tx_personal_unique
  on public.transaction_allocations (transaction_id, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where treatment_id is null;
create index transaction_allocations_tx_user_idx on public.transaction_allocations (transaction_id, user_id);
create index transaction_allocations_treatment_user_idx on public.transaction_allocations (treatment_id, user_id);
create index transaction_allocations_category_idx on public.transaction_allocations (category_id);
create index transaction_allocations_user_idx on public.transaction_allocations (user_id);

create trigger treatments_set_updated_at before update on public.treatments
  for each row execute function public.set_updated_at();
create trigger transaction_allocations_set_updated_at before update on public.transaction_allocations
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------------- helpers
-- Amount of a transaction already taken by treatments / personal slices (cancelled treatments
-- do not count).
create or replace function public.allocated_total(p_transaction_id uuid, p_exclude uuid default null)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(a.amount), 0)
  from public.transaction_allocations a
  left join public.treatments t on t.id = a.treatment_id and t.user_id = a.user_id
  where a.transaction_id = p_transaction_id
    and a.id is distinct from p_exclude
    and (a.treatment_id is null or not t.is_cancelled);
$$;

-- Amount of a transaction already taken by Shared Expenses: the other participants' shares of
-- a split expense, or the repayments linked to an incoming transaction.
create or replace function public.shared_committed(p_transaction_id uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case
    when t.transaction_type = 'EXPENSE' then coalesce((
      select t.amount - o.share_amount
      from public.shared_expenses e
      join public.expense_splits o on o.shared_expense_id = e.id and o.is_owner
      where e.transaction_id = t.id), 0)
    else coalesce((
      select sum(st.amount) from public.expense_settlements st where st.transaction_id = t.id), 0)
  end
  from public.transactions t
  where t.id = p_transaction_id;
$$;

-- ------------------------------------------------------------ allocation rules
create or replace function public.transaction_allocations_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_amount numeric;
  v_type text;
  v_cancelled boolean := false;
begin
  if tg_op = 'UPDATE' and (new.transaction_id <> old.transaction_id
      or new.treatment_id is distinct from old.treatment_id) then
    raise exception 'An allocation cannot move to another transaction or treatment' using errcode = '23514';
  end if;

  -- Row lock serializes concurrent allocations of one transaction.
  select t.amount, t.transaction_type into v_amount, v_type
  from public.transactions t
  where t.id = new.transaction_id and t.user_id = new.user_id
  for update;
  if not found then
    return new;
  end if;

  if new.treatment_id is not null then
    select tr.is_cancelled into v_cancelled
    from public.treatments tr where tr.id = new.treatment_id and tr.user_id = new.user_id;
    if coalesce(v_cancelled, false) and (tg_op = 'INSERT' or new.amount is distinct from old.amount) then
      raise exception 'This treatment is cancelled; restore it before changing its allocations' using errcode = '23514';
    end if;
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = new.category_id and c.user_id = new.user_id and c.type = v_type
  ) then
    raise exception 'The category must match the transaction type' using errcode = '23514';
  end if;

  if not coalesce(v_cancelled, false)
     and public.shared_committed(new.transaction_id) + public.allocated_total(new.transaction_id, new.id) + new.amount > v_amount then
    raise exception 'Only % of this transaction is still available',
      v_amount - public.shared_committed(new.transaction_id) - public.allocated_total(new.transaction_id, new.id)
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger transaction_allocations_before_write
  before insert or update on public.transaction_allocations
  for each row execute function public.transaction_allocations_before_write();

-- A treatment's kind is fixed once it has allocations; restoring a cancelled treatment must
-- still fit inside every transaction it touches.
create or replace function public.treatments_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  r record;
begin
  if new.kind <> old.kind and exists (
    select 1 from public.transaction_allocations a where a.treatment_id = old.id) then
    raise exception 'The kind of a treatment with allocations cannot change' using errcode = '23514';
  end if;

  if new.is_cancelled and not old.is_cancelled then
    new.cancelled_at := now();
  elsif old.is_cancelled and not new.is_cancelled then
    new.cancelled_at := null;
    for r in
      select a.transaction_id, a.amount, t.amount as tx_amount
      from public.transaction_allocations a
      join public.transactions t on t.id = a.transaction_id and t.user_id = a.user_id
      where a.treatment_id = old.id
      order by a.transaction_id
      for update of t
    loop
      if public.shared_committed(r.transaction_id) + public.allocated_total(r.transaction_id) + r.amount > r.tx_amount then
        raise exception 'Cannot restore: a transaction in this treatment has since been used elsewhere'
          using errcode = '23514';
      end if;
    end loop;
  end if;
  return new;
end;
$$;

create trigger treatments_before_update
  before update on public.treatments
  for each row execute function public.treatments_before_update();

-- Shared Expenses compatibility ------------------------------------------------------------
-- 1) Repayments cannot take money already allocated to a treatment.
create or replace function public.expense_settlements_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_share numeric;
  v_is_owner boolean;
  v_paid numeric;
  v_tx_amount numeric;
  v_tx_type text;
  v_tx_date date;
  v_allocated numeric;
begin
  if tg_op = 'UPDATE' and new.expense_split_id <> old.expense_split_id then
    raise exception 'A repayment cannot move to another participant' using errcode = '23514';
  end if;

  select s.share_amount, s.is_owner into v_share, v_is_owner
  from public.expense_splits s
  where s.id = new.expense_split_id and s.user_id = new.user_id
  for update;
  if not found then
    return new;
  end if;
  if v_is_owner then
    raise exception 'Your own share is not repaid by anyone' using errcode = '23514';
  end if;

  select coalesce(sum(st.amount), 0) into v_paid
  from public.expense_settlements st
  where st.expense_split_id = new.expense_split_id and st.id is distinct from new.id;
  if v_paid + new.amount > v_share then
    raise exception 'Repayment exceeds the amount owed (remaining %)', v_share - v_paid using errcode = '23514';
  end if;

  if new.transaction_id is not null then
    select t.amount, t.transaction_type, t.transaction_date into v_tx_amount, v_tx_type, v_tx_date
    from public.transactions t
    where t.id = new.transaction_id and t.user_id = new.user_id
    for update;
    if found then
      if v_tx_type <> 'INCOME' then
        raise exception 'Only incoming transactions can be linked as repayments' using errcode = '23514';
      end if;
      select coalesce(sum(st.amount), 0) + public.allocated_total(new.transaction_id) into v_allocated
      from public.expense_settlements st
      where st.transaction_id = new.transaction_id and st.id is distinct from new.id;
      if v_allocated + new.amount > v_tx_amount then
        raise exception 'Only % of this transaction is still available', v_tx_amount - v_allocated using errcode = '23514';
      end if;
      if tg_op = 'INSERT' or new.transaction_id is distinct from old.transaction_id then
        new.settled_on := v_tx_date;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- 2) A split expense keeps at least as much for the owner as is allocated to treatments.
create or replace function public.check_shared_expense_balance()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_total numeric;
  v_sum numeric;
  v_owners integer;
  v_tx uuid;
  v_owner_share numeric;
begin
  if tg_table_name = 'shared_expenses' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.shared_expense_id;
  else
    v_id := new.shared_expense_id;
  end if;

  select e.total_amount, e.transaction_id into v_total, v_tx from public.shared_expenses e where e.id = v_id;
  if not found then
    return null;
  end if;

  select coalesce(sum(s.share_amount), 0), count(*) filter (where s.is_owner),
         coalesce(sum(s.share_amount) filter (where s.is_owner), 0)
  into v_sum, v_owners, v_owner_share
  from public.expense_splits s
  where s.shared_expense_id = v_id;

  if v_sum <> v_total then
    raise exception 'Shares (%) must add up to the total (%)', v_sum, v_total using errcode = '23514';
  end if;
  if v_owners <> 1 then
    raise exception 'A shared expense needs exactly one owner participant' using errcode = '23514';
  end if;
  if public.allocated_total(v_tx) > v_owner_share then
    raise exception 'This transaction has % allocated to treatments, more than your share; adjust the treatment first',
      public.allocated_total(v_tx) using errcode = '23514';
  end if;
  return null;
end;
$$;

-- 3) Allocated transactions cannot change amount, date or type (or be deleted: see the FK).
create or replace function public.transactions_guard_shared()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.amount is distinct from old.amount
      or new.transaction_type is distinct from old.transaction_type
      or new.transaction_date is distinct from old.transaction_date)
     and (exists (select 1 from public.shared_expenses e where e.transaction_id = old.id)
          or exists (select 1 from public.expense_settlements st where st.transaction_id = old.id)
          or exists (select 1 from public.transaction_allocations a where a.transaction_id = old.id)) then
    raise exception 'This transaction is part of a shared expense or treatment; unlink it before changing amount, date or type'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------- RPCs
-- Replaces the active allocations of one transaction atomically. Allocations that belong to
-- cancelled treatments are left alone. Each element: {treatment_id, category_id, amount, note}.
-- treatment_id null => a personal slice (category optional).
create or replace function public.set_transaction_allocations(p_transaction_id uuid, p_allocations jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_amount numeric;
  v_bad integer;
  p record;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' then
    raise exception 'Allocations must be a list' using errcode = '22023';
  end if;

  select t.amount into v_amount
  from public.transactions t
  where t.id = p_transaction_id and t.user_id = v_user_id
  for update;
  if not found then
    raise exception 'Transaction not found' using errcode = 'P0002';
  end if;

  select count(*) into v_bad
  from jsonb_to_recordset(p_allocations) as x(treatment_id uuid, category_id uuid, amount numeric, note text)
  where x.amount is null or x.amount <= 0 or (x.treatment_id is not null and x.category_id is not null);
  if v_bad > 0 then
    raise exception 'Every allocation needs a positive amount' using errcode = '22023';
  end if;

  delete from public.transaction_allocations a
  where a.transaction_id = p_transaction_id and a.user_id = v_user_id
    and (a.treatment_id is null
         or exists (select 1 from public.treatments t where t.id = a.treatment_id and t.user_id = a.user_id and not t.is_cancelled));

  for p in
    select x.treatment_id, x.category_id, round(x.amount, 2) as amount, nullif(btrim(x.note), '') as note
    from jsonb_to_recordset(p_allocations) as x(treatment_id uuid, category_id uuid, amount numeric, note text)
  loop
    insert into public.transaction_allocations (user_id, transaction_id, treatment_id, category_id, amount, note)
    values (v_user_id, p_transaction_id, p.treatment_id, p.category_id, p.amount, p.note);
  end loop;
end;
$$;

-- Cancels or restores a treatment (allocations are kept either way).
create or replace function public.set_treatment_cancelled(p_treatment_id uuid, p_cancelled boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  update public.treatments
  set is_cancelled = p_cancelled
  where id = p_treatment_id and user_id = v_user_id;
  if not found then
    raise exception 'Treatment not found' using errcode = 'P0002';
  end if;
end;
$$;

-- --------------------------------------------------------------------- RLS
alter table public.treatments enable row level security;
alter table public.transaction_allocations enable row level security;

revoke all on public.treatments, public.transaction_allocations from anon, authenticated;
grant select, insert, update, delete on public.treatments to authenticated;
grant select, insert, update, delete on public.transaction_allocations to authenticated;

create policy "treatments_select_own" on public.treatments for select to authenticated using ((select auth.uid()) = user_id);
create policy "treatments_insert_own" on public.treatments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "treatments_update_own" on public.treatments for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "treatments_delete_own" on public.treatments for delete to authenticated using ((select auth.uid()) = user_id);

create policy "transaction_allocations_select_own" on public.transaction_allocations for select to authenticated using ((select auth.uid()) = user_id);
create policy "transaction_allocations_insert_own" on public.transaction_allocations for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "transaction_allocations_update_own" on public.transaction_allocations for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "transaction_allocations_delete_own" on public.transaction_allocations for delete to authenticated using ((select auth.uid()) = user_id);

-- --------------------------------------------------------------------- views
-- One row per treatment. Status is derived here only (single source of truth).
-- Distinct concepts: held_amount (received, not yet spent), unreimbursed_amount (paid on
-- someone's behalf, not yet received), settled_amount (matched in and out) and excess_amount
-- (received beyond what was needed: needs a decision).
create view public.treatment_summaries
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
         and (q.expected_amount is null or q.paid_total = q.expected_amount) then 'COMPLETED'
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

-- Active (non-cancelled) treatment slices, for cash-movement reporting.
create view public.treatment_allocation_report
with (security_invoker = true)
as
select
  a.id, a.user_id, a.transaction_id, a.treatment_id, tr.kind as treatment_kind,
  t.transaction_date, t.transaction_type, a.amount
from public.transaction_allocations a
join public.treatments tr on tr.id = a.treatment_id and tr.user_id = a.user_id
join public.transactions t on t.id = a.transaction_id and t.user_id = a.user_id
where not tr.is_cancelled;

-- Personal reporting. gross_amount = what is still personal after treatments (shared-expense
-- shares are NOT removed here: gross keeps other people's shares, as before).
-- personal_amount also removes the other participants' shares. Personal slices with their own
-- category are returned as extra rows (is_allocation = true) and removed from the base row.
create or replace view public.transaction_report
with (security_invoker = true)
as
select
  t.id,
  t.user_id,
  t.transaction_date,
  t.transaction_type,
  t.amount,
  t.category_id,
  ((case
    when t.transaction_type = 'EXPENSE' then coalesce(o.share_amount, t.amount)
    else t.amount
  end) - coalesce(al.treatment_total, 0) - coalesce(al.personal_total, 0))::numeric(14, 2) as personal_amount,
  coalesce(r.reimbursed, 0)::numeric(14, 2) as reimbursed_amount,
  (t.amount - coalesce(al.treatment_total, 0) - coalesce(al.personal_total, 0))::numeric(14, 2) as gross_amount,
  false as is_allocation
from public.transactions t
left join public.shared_expenses e on e.transaction_id = t.id
left join public.expense_splits o on o.shared_expense_id = e.id and o.is_owner
left join (
  select st.transaction_id, sum(st.amount) as reimbursed
  from public.expense_settlements st
  where st.transaction_id is not null
  group by st.transaction_id
) r on r.transaction_id = t.id
left join (
  select a.transaction_id,
         sum(a.amount) filter (where a.treatment_id is not null) as treatment_total,
         sum(a.amount) filter (where a.treatment_id is null) as personal_total
  from public.transaction_allocations a
  left join public.treatments tr on tr.id = a.treatment_id and tr.user_id = a.user_id
  where a.treatment_id is null or not tr.is_cancelled
  group by a.transaction_id
) al on al.transaction_id = t.id
union all
select
  a.transaction_id, a.user_id, t.transaction_date, t.transaction_type, a.amount, a.category_id,
  a.amount::numeric(14, 2), 0::numeric(14, 2), a.amount::numeric(14, 2), true
from public.transaction_allocations a
join public.transactions t on t.id = a.transaction_id and t.user_id = a.user_id
where a.treatment_id is null;

revoke all on public.treatment_summaries, public.treatment_allocation_report, public.transaction_report from anon, authenticated;
grant select on public.treatment_summaries, public.treatment_allocation_report, public.transaction_report to authenticated;

-- --------------------------------------------------------------- privileges
revoke all on function public.set_transaction_allocations(uuid, jsonb) from public, anon;
revoke all on function public.set_treatment_cancelled(uuid, boolean) from public, anon;
revoke all on function public.allocated_total(uuid, uuid) from public, anon;
revoke all on function public.shared_committed(uuid) from public, anon;
revoke all on function public.transaction_allocations_before_write() from public, anon, authenticated;
revoke all on function public.treatments_before_update() from public, anon, authenticated;
revoke all on function public.expense_settlements_before_write() from public, anon, authenticated;
revoke all on function public.check_shared_expense_balance() from public, anon, authenticated;
revoke all on function public.transactions_guard_shared() from public, anon, authenticated;
grant execute on function public.set_transaction_allocations(uuid, jsonb) to authenticated;
grant execute on function public.set_treatment_cancelled(uuid, boolean) to authenticated;
grant execute on function public.allocated_total(uuid, uuid) to authenticated;
grant execute on function public.shared_committed(uuid) to authenticated;
