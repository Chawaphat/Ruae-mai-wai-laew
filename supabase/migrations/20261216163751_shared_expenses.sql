-- Shared expenses, contacts and repayment (settlement) tracking.
-- Business rules live in triggers/RPCs so they hold for every write path, not just the UI.

-- ---------------------------------------------------------------- contacts
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  note text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contacts_id_user_key unique (id, user_id)
);

-- Prevents accidental duplicates per user (archived contacts included: restore instead).
create unique index contacts_user_name_unique
  on public.contacts (user_id, lower(btrim(name)));

-- Targets for the composite ownership foreign keys below.
alter table public.transactions
  add constraint transactions_id_user_key unique (id, user_id),
  add constraint transactions_id_user_type_key unique (id, user_id, transaction_type);

-- ---------------------------------------------------------- shared_expenses
-- One row per split transaction. The payer is the owner split for now; a future
-- "paid by someone else" feature can add a payer reference without changing this shape.
create table public.shared_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  transaction_id uuid not null,
  transaction_type text not null default 'EXPENSE' check (transaction_type = 'EXPENSE'),
  title text not null check (length(btrim(title)) > 0),
  total_amount numeric(14, 2) not null check (total_amount > 0),
  split_method text not null check (split_method in ('EQUAL', 'CUSTOM')),
  expense_date date not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shared_expenses_transaction_key unique (transaction_id),
  constraint shared_expenses_id_user_key unique (id, user_id),
  -- Same user, and the transaction must be an EXPENSE (type is part of the key).
  -- NO ACTION: a transaction with a split cannot be deleted or re-typed.
  constraint shared_expenses_transaction_fkey
    foreign key (transaction_id, user_id, transaction_type)
    references public.transactions (id, user_id, transaction_type)
);

create index shared_expenses_user_date_idx on public.shared_expenses (user_id, expense_date desc);

-- ----------------------------------------------------------- expense_splits
create table public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  shared_expense_id uuid not null,
  contact_id uuid,
  participant_name_snapshot text not null check (length(btrim(participant_name_snapshot)) > 0),
  is_owner boolean not null default false,
  share_amount numeric(14, 2) not null check (share_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_splits_id_user_key unique (id, user_id),
  constraint expense_splits_expense_contact_key unique (shared_expense_id, contact_id),
  constraint expense_splits_owner_contact_check check (is_owner = (contact_id is null)),
  constraint expense_splits_expense_fkey
    foreign key (shared_expense_id, user_id)
    references public.shared_expenses (id, user_id) on delete cascade,
  -- Contacts are archived, never needed to be deleted: history keeps referencing them.
  constraint expense_splits_contact_fkey
    foreign key (contact_id, user_id)
    references public.contacts (id, user_id)
);

create unique index expense_splits_one_owner on public.expense_splits (shared_expense_id) where is_owner;
create index expense_splits_expense_user_idx on public.expense_splits (shared_expense_id, user_id);
create index expense_splits_contact_user_idx on public.expense_splits (contact_id, user_id);

-- -------------------------------------------------------- expense_settlements
-- One row per repayment. transaction_id (an INCOME transaction) is optional so a repayment
-- can be recorded by hand first and linked to the imported transaction later.
create table public.expense_settlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  expense_split_id uuid not null,
  transaction_id uuid,
  amount numeric(14, 2) not null check (amount > 0),
  settled_on date not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_settlements_split_fkey
    foreign key (expense_split_id, user_id)
    references public.expense_splits (id, user_id),
  -- Deleting the bank transaction keeps the repayment, as an unlinked manual one.
  constraint expense_settlements_transaction_fkey
    foreign key (transaction_id, user_id)
    references public.transactions (id, user_id)
    on delete set null (transaction_id)
);

create index expense_settlements_split_user_idx on public.expense_settlements (expense_split_id, user_id);
create index expense_settlements_transaction_user_idx on public.expense_settlements (transaction_id, user_id);
create index expense_settlements_user_date_idx on public.expense_settlements (user_id, settled_on);

-- ---------------------------------------------------------------- triggers
create trigger contacts_set_updated_at before update on public.contacts
  for each row execute function public.set_updated_at();
create trigger shared_expenses_set_updated_at before update on public.shared_expenses
  for each row execute function public.set_updated_at();
create trigger expense_splits_set_updated_at before update on public.expense_splits
  for each row execute function public.set_updated_at();
create trigger expense_settlements_set_updated_at before update on public.expense_settlements
  for each row execute function public.set_updated_at();

-- The shared expense must mirror its transaction.
create or replace function public.shared_expenses_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_amount numeric;
  v_date date;
begin
  select t.amount, t.transaction_date into v_amount, v_date
  from public.transactions t
  where t.id = new.transaction_id and t.user_id = new.user_id;
  if found then
    if new.total_amount <> v_amount then
      raise exception 'The total must equal the transaction amount' using errcode = '23514';
    end if;
    new.expense_date := v_date;
  end if;
  return new;
end;
$$;

create trigger shared_expenses_before_write
  before insert or update on public.shared_expenses
  for each row execute function public.shared_expenses_before_write();

-- Shares must add up to the total and there must be exactly one owner. Checked at commit
-- (deferred) so several rows can be changed in one transaction.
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
begin
  if tg_table_name = 'shared_expenses' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.shared_expense_id;
  else
    v_id := new.shared_expense_id;
  end if;

  select e.total_amount into v_total from public.shared_expenses e where e.id = v_id;
  if not found then
    return null;
  end if;

  select coalesce(sum(s.share_amount), 0), count(*) filter (where s.is_owner)
  into v_sum, v_owners
  from public.expense_splits s
  where s.shared_expense_id = v_id;

  if v_sum <> v_total then
    raise exception 'Shares (%) must add up to the total (%)', v_sum, v_total using errcode = '23514';
  end if;
  if v_owners <> 1 then
    raise exception 'A shared expense needs exactly one owner participant' using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger shared_expenses_balance
  after insert or update on public.shared_expenses
  deferrable initially deferred
  for each row execute function public.check_shared_expense_balance();
create constraint trigger expense_splits_balance
  after insert or update or delete on public.expense_splits
  deferrable initially deferred
  for each row execute function public.check_shared_expense_balance();

create or replace function public.expense_splits_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_paid numeric;
begin
  if new.shared_expense_id <> old.shared_expense_id
     or new.contact_id is distinct from old.contact_id
     or new.is_owner <> old.is_owner then
    raise exception 'A participant cannot be changed, only its share' using errcode = '23514';
  end if;
  select coalesce(sum(st.amount), 0) into v_paid
  from public.expense_settlements st where st.expense_split_id = old.id;
  if new.share_amount < v_paid then
    raise exception 'The share cannot be lower than the % already repaid', v_paid using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger expense_splits_before_update
  before update on public.expense_splits
  for each row execute function public.expense_splits_before_update();

-- Repayment rules: never above the participant's share, never above what is left of the
-- incoming transaction, only INCOME transactions, never the owner's own share.
-- Row locks serialize concurrent repayments so allocations cannot overshoot.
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
      select coalesce(sum(st.amount), 0) into v_allocated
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

create trigger expense_settlements_before_write
  before insert or update on public.expense_settlements
  for each row execute function public.expense_settlements_before_write();

-- A transaction that is split or used as a repayment cannot change in a way that breaks the books.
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
          or exists (select 1 from public.expense_settlements st where st.transaction_id = old.id)) then
    raise exception 'This transaction is part of a shared expense; unlink it before changing amount, date or type'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger transactions_guard_shared
  before update on public.transactions
  for each row execute function public.transactions_guard_shared();

-- ------------------------------------------------------------------- RLS
alter table public.contacts enable row level security;
alter table public.shared_expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.expense_settlements enable row level security;

revoke all on public.contacts, public.shared_expenses, public.expense_splits, public.expense_settlements
  from anon, authenticated;
grant select, insert, update, delete on public.contacts to authenticated;
grant select, insert, update, delete on public.shared_expenses to authenticated;
grant select, insert, update, delete on public.expense_splits to authenticated;
grant select, insert, update, delete on public.expense_settlements to authenticated;

create policy "contacts_select_own" on public.contacts for select to authenticated using ((select auth.uid()) = user_id);
create policy "contacts_insert_own" on public.contacts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "contacts_update_own" on public.contacts for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "contacts_delete_own" on public.contacts for delete to authenticated using ((select auth.uid()) = user_id);

create policy "shared_expenses_select_own" on public.shared_expenses for select to authenticated using ((select auth.uid()) = user_id);
create policy "shared_expenses_insert_own" on public.shared_expenses for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "shared_expenses_update_own" on public.shared_expenses for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "shared_expenses_delete_own" on public.shared_expenses for delete to authenticated using ((select auth.uid()) = user_id);

create policy "expense_splits_select_own" on public.expense_splits for select to authenticated using ((select auth.uid()) = user_id);
create policy "expense_splits_insert_own" on public.expense_splits for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "expense_splits_update_own" on public.expense_splits for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "expense_splits_delete_own" on public.expense_splits for delete to authenticated using ((select auth.uid()) = user_id);

create policy "expense_settlements_select_own" on public.expense_settlements for select to authenticated using ((select auth.uid()) = user_id);
create policy "expense_settlements_insert_own" on public.expense_settlements for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "expense_settlements_update_own" on public.expense_settlements for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "expense_settlements_delete_own" on public.expense_settlements for delete to authenticated using ((select auth.uid()) = user_id);

-- ------------------------------------------------------------------ views
-- All views are security_invoker: RLS of the underlying tables applies to the caller.

-- Per participant: what they owe, have repaid, and still owe. The owner never owes.
create view public.expense_split_balances
with (security_invoker = true)
as
select
  s.id as split_id,
  s.user_id,
  s.shared_expense_id,
  s.contact_id,
  s.participant_name_snapshot,
  s.is_owner,
  s.share_amount,
  coalesce(p.paid, 0)::numeric(14, 2) as paid_amount,
  (case when s.is_owner then 0 else s.share_amount - coalesce(p.paid, 0) end)::numeric(14, 2) as remaining_amount,
  case
    when s.is_owner then 'OWNER'
    when s.share_amount - coalesce(p.paid, 0) = 0 then 'PAID'
    when coalesce(p.paid, 0) > 0 then 'PARTIAL'
    else 'UNPAID'
  end as status
from public.expense_splits s
left join (
  select st.expense_split_id, sum(st.amount) as paid
  from public.expense_settlements st
  group by st.expense_split_id
) p on p.expense_split_id = s.id;

create view public.shared_expense_summaries
with (security_invoker = true)
as
select
  e.id,
  e.user_id,
  e.transaction_id,
  e.title,
  e.total_amount,
  e.split_method,
  e.expense_date,
  e.note,
  e.created_at,
  e.updated_at,
  b.personal_share,
  b.external_total,
  b.repaid_total,
  b.outstanding,
  b.participant_count,
  case
    when b.outstanding = 0 then 'SETTLED'
    when b.repaid_total > 0 then 'PARTIAL'
    else 'PENDING'
  end as status
from public.shared_expenses e
cross join lateral (
  select
    coalesce(sum(x.share_amount) filter (where x.is_owner), 0)::numeric(14, 2) as personal_share,
    coalesce(sum(x.share_amount) filter (where not x.is_owner), 0)::numeric(14, 2) as external_total,
    coalesce(sum(x.paid_amount) filter (where not x.is_owner), 0)::numeric(14, 2) as repaid_total,
    coalesce(sum(x.remaining_amount), 0)::numeric(14, 2) as outstanding,
    count(*)::integer as participant_count
  from public.expense_split_balances x
  where x.shared_expense_id = e.id
) b;

create view public.contact_balances
with (security_invoker = true)
as
select
  b.contact_id,
  b.user_id,
  count(*)::integer as expense_count,
  sum(b.share_amount)::numeric(14, 2) as total_owed,
  sum(b.paid_amount)::numeric(14, 2) as total_paid,
  sum(b.remaining_amount)::numeric(14, 2) as outstanding
from public.expense_split_balances b
where b.contact_id is not null
group by b.contact_id, b.user_id;

-- Reporting rows: for an EXPENSE, personal_amount is the owner's share when it is split;
-- for an INCOME, reimbursed_amount is the part allocated to repayments (not real income).
create view public.transaction_report
with (security_invoker = true)
as
select
  t.id,
  t.user_id,
  t.transaction_date,
  t.transaction_type,
  t.amount,
  t.category_id,
  (case
    when t.transaction_type = 'EXPENSE' then coalesce(o.share_amount, t.amount)
    else t.amount
  end)::numeric(14, 2) as personal_amount,
  coalesce(r.reimbursed, 0)::numeric(14, 2) as reimbursed_amount
from public.transactions t
left join public.shared_expenses e on e.transaction_id = t.id
left join public.expense_splits o on o.shared_expense_id = e.id and o.is_owner
left join (
  select st.transaction_id, sum(st.amount) as reimbursed
  from public.expense_settlements st
  where st.transaction_id is not null
  group by st.transaction_id
) r on r.transaction_id = t.id;

revoke all on public.expense_split_balances, public.shared_expense_summaries,
  public.contact_balances, public.transaction_report from anon, authenticated;
grant select on public.expense_split_balances, public.shared_expense_summaries,
  public.contact_balances, public.transaction_report to authenticated;

-- -------------------------------------------------------------------- RPC
-- Creates or updates the shared expense of a transaction (atomic).
-- p_participants: [{ "is_owner": true, "share_amount": 50 }, { "contact_id": "<uuid>", "share_amount": 50 }, ...]
-- Existing participants keep their repayments; one with repayments cannot be removed.
create or replace function public.save_shared_expense(
  p_transaction_id uuid,
  p_title text,
  p_note text,
  p_split_method text,
  p_participants jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_amount numeric;
  v_type text;
  v_expense_id uuid;
  v_count integer;
  v_owners integer;
  v_sum numeric;
  v_min numeric;
  v_max numeric;
  v_bad integer;
  v_contacts integer;
  v_distinct integer;
  v_name text;
  p record;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_split_method not in ('EQUAL', 'CUSTOM') then
    raise exception 'Unknown split method' using errcode = '22023';
  end if;
  if p_title is null or length(btrim(p_title)) = 0 then
    raise exception 'A title is required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_participants) is distinct from 'array' then
    raise exception 'Participants must be a list' using errcode = '22023';
  end if;

  select t.amount, t.transaction_type into v_amount, v_type
  from public.transactions t
  where t.id = p_transaction_id and t.user_id = v_user_id
  for update;
  if not found then
    raise exception 'Transaction not found' using errcode = 'P0002';
  end if;
  if v_type <> 'EXPENSE' then
    raise exception 'Only expenses can be split' using errcode = '22023';
  end if;

  select
    count(*),
    count(*) filter (where coalesce(x.is_owner, false)),
    coalesce(sum(x.share_amount), 0),
    coalesce(min(x.share_amount), 0),
    coalesce(max(x.share_amount), 0),
    count(*) filter (where x.share_amount is null or x.share_amount <> round(x.share_amount, 2)
                       or (coalesce(x.is_owner, false) = (x.contact_id is not null))),
    count(x.contact_id),
    count(distinct x.contact_id)
  into v_count, v_owners, v_sum, v_min, v_max, v_bad, v_contacts, v_distinct
  from jsonb_to_recordset(p_participants) as x(contact_id uuid, is_owner boolean, share_amount numeric);

  if v_count < 2 then
    raise exception 'Add at least one other participant' using errcode = '22023';
  end if;
  if v_owners <> 1 or v_bad > 0 or v_contacts <> v_distinct then
    raise exception 'Participants are not valid' using errcode = '22023';
  end if;
  if v_min < 0 then
    raise exception 'Shares cannot be negative' using errcode = '23514';
  end if;
  if v_sum <> v_amount then
    raise exception 'Shares (%) must add up to %', v_sum, v_amount using errcode = '23514';
  end if;
  if p_split_method = 'EQUAL' and v_max - v_min > 0.01 then
    raise exception 'An equal split cannot differ by more than 0.01' using errcode = '23514';
  end if;

  select e.id into v_expense_id
  from public.shared_expenses e
  where e.transaction_id = p_transaction_id and e.user_id = v_user_id
  for update;

  if v_expense_id is null then
    insert into public.shared_expenses (user_id, transaction_id, title, total_amount, split_method, expense_date, note)
    select v_user_id, t.id, btrim(p_title), t.amount, p_split_method, t.transaction_date, nullif(btrim(p_note), '')
    from public.transactions t where t.id = p_transaction_id
    returning id into v_expense_id;
  else
    update public.shared_expenses
    set title = btrim(p_title), split_method = p_split_method, note = nullif(btrim(p_note), '')
    where id = v_expense_id;

    if exists (
      select 1
      from public.expense_splits s
      join public.expense_settlements st on st.expense_split_id = s.id
      where s.shared_expense_id = v_expense_id
        and not s.is_owner
        and s.contact_id not in (
          select x.contact_id
          from jsonb_to_recordset(p_participants) as x(contact_id uuid)
          where x.contact_id is not null
        )
    ) then
      raise exception 'A participant with repayments cannot be removed' using errcode = '23503';
    end if;

    delete from public.expense_splits s
    where s.shared_expense_id = v_expense_id
      and not s.is_owner
      and s.contact_id not in (
        select x.contact_id
        from jsonb_to_recordset(p_participants) as x(contact_id uuid)
        where x.contact_id is not null
      );
  end if;

  for p in
    select x.contact_id, coalesce(x.is_owner, false) as is_owner, x.share_amount
    from jsonb_to_recordset(p_participants) as x(contact_id uuid, is_owner boolean, share_amount numeric)
  loop
    if p.is_owner then
      update public.expense_splits set share_amount = p.share_amount
      where shared_expense_id = v_expense_id and is_owner;
      if not found then
        insert into public.expense_splits (user_id, shared_expense_id, contact_id, participant_name_snapshot, is_owner, share_amount)
        values (v_user_id, v_expense_id, null, 'Me', true, p.share_amount);
      end if;
    else
      update public.expense_splits set share_amount = p.share_amount
      where shared_expense_id = v_expense_id and contact_id = p.contact_id;
      if not found then
        select c.name into v_name from public.contacts c where c.id = p.contact_id and c.user_id = v_user_id;
        if v_name is null then
          raise exception 'Contact not found' using errcode = 'P0002';
        end if;
        insert into public.expense_splits (user_id, shared_expense_id, contact_id, participant_name_snapshot, is_owner, share_amount)
        values (v_user_id, v_expense_id, p.contact_id, v_name, false, p.share_amount);
      end if;
    end if;
  end loop;

  return v_expense_id;
end;
$$;

-- Deletes a shared expense with its participants and repayments (the bank transactions stay).
create or replace function public.delete_shared_expense(p_shared_expense_id uuid)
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
  perform 1 from public.shared_expenses e
  where e.id = p_shared_expense_id and e.user_id = v_user_id for update;
  if not found then
    raise exception 'Shared expense not found' using errcode = 'P0002';
  end if;
  delete from public.expense_settlements st
  where st.user_id = v_user_id
    and st.expense_split_id in (select s.id from public.expense_splits s where s.shared_expense_id = p_shared_expense_id);
  delete from public.shared_expenses where id = p_shared_expense_id and user_id = v_user_id;
end;
$$;

revoke all on function public.save_shared_expense(uuid, text, text, text, jsonb) from public, anon;
revoke all on function public.delete_shared_expense(uuid) from public, anon;
revoke all on function public.shared_expenses_before_write() from public, anon, authenticated;
revoke all on function public.check_shared_expense_balance() from public, anon, authenticated;
revoke all on function public.expense_splits_before_update() from public, anon, authenticated;
revoke all on function public.expense_settlements_before_write() from public, anon, authenticated;
revoke all on function public.transactions_guard_shared() from public, anon, authenticated;
grant execute on function public.save_shared_expense(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.delete_shared_expense(uuid) to authenticated;
