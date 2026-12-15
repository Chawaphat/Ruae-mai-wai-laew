-- Row Level Security: authenticated users can only access their own rows.

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.statement_imports enable row level security;
alter table public.transactions enable row level security;

revoke all on public.profiles, public.categories, public.statement_imports, public.transactions
  from anon, authenticated;

-- Profiles are created by the signup trigger and removed by cascade from auth.users.
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.statement_imports to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;

create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "categories_select_own" on public.categories
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "categories_insert_own" on public.categories
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "categories_update_own" on public.categories
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "categories_delete_own" on public.categories
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "statement_imports_select_own" on public.statement_imports
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "statement_imports_insert_own" on public.statement_imports
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "statement_imports_update_own" on public.statement_imports
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "statement_imports_delete_own" on public.statement_imports
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "transactions_select_own" on public.transactions
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "transactions_insert_own" on public.transactions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "transactions_update_own" on public.transactions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "transactions_delete_own" on public.transactions
  for delete to authenticated
  using ((select auth.uid()) = user_id);
