-- Core tables for the Personal Finance Tracker.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  type text not null check (type in ('INCOME', 'EXPENSE')),
  icon text,
  color text,
  created_at timestamptz not null default now(),
  -- Target for the transactions composite foreign key (ownership + type match).
  constraint categories_id_user_type_key unique (id, user_id, type)
);

create unique index categories_user_type_name_unique
  on public.categories (user_id, type, lower(name));

create table public.statement_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bank_name text,
  account_holder_name text,
  statement_period_start date,
  statement_period_end date,
  file_name text,
  file_hash text not null,
  created_at timestamptz not null default now(),
  constraint statement_imports_user_file_hash_key unique (user_id, file_hash),
  constraint statement_imports_id_user_key unique (id, user_id),
  constraint statement_imports_period_check check (
    statement_period_start is null
    or statement_period_end is null
    or statement_period_end >= statement_period_start
  )
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  import_id uuid not null,
  transaction_date date not null,
  transaction_time time,
  description text not null default '',
  transaction_type text not null check (transaction_type in ('INCOME', 'EXPENSE')),
  amount numeric(14, 2) not null check (amount >= 0),
  balance numeric(14, 2),
  category_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Import must belong to the same user; deleting an import deletes its transactions.
  constraint transactions_import_fkey
    foreign key (import_id, user_id)
    references public.statement_imports (id, user_id)
    on delete cascade,
  -- Category must belong to the same user and have the same type as the transaction.
  -- On category delete only category_id is nulled (user_id and type are untouched).
  -- MATCH SIMPLE: a null category_id skips the check.
  constraint transactions_category_fkey
    foreign key (category_id, user_id, transaction_type)
    references public.categories (id, user_id, type)
    on delete set null (category_id)
);

create index transactions_user_date_idx
  on public.transactions (user_id, transaction_date desc);
create index transactions_import_id_idx on public.transactions (import_id);
create index transactions_category_id_idx on public.transactions (category_id);
create index statement_imports_user_period_idx
  on public.statement_imports (user_id, statement_period_start);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger transactions_set_updated_at
  before update on public.transactions
  for each row execute function public.set_updated_at();
