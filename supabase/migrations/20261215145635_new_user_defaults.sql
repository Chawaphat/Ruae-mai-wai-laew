-- Create a profile and default categories for every new auth user.
-- The functions are SECURITY DEFINER, live in a non-exposed schema, use an empty
-- search_path with fully qualified references, and are not executable by API roles.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.seed_user_defaults(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id)
  values (p_user_id)
  on conflict (id) do nothing;

  insert into public.categories (user_id, name, type)
  select p_user_id, c.name, c.type
  from (values
    ('Salary', 'INCOME'),
    ('Freelance', 'INCOME'),
    ('Transfer Received', 'INCOME'),
    ('Other Income', 'INCOME'),
    ('Food', 'EXPENSE'),
    ('Drinks', 'EXPENSE'),
    ('Transportation', 'EXPENSE'),
    ('Fuel', 'EXPENSE'),
    ('Shopping', 'EXPENSE'),
    ('Entertainment', 'EXPENSE'),
    ('Bills', 'EXPENSE'),
    ('Accommodation', 'EXPENSE'),
    ('Healthcare', 'EXPENSE'),
    ('Other Expenses', 'EXPENSE')
  ) as c (name, type)
  on conflict do nothing;
end;
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_user_defaults(new.id);
  return new;
end;
$$;

revoke all on function private.seed_user_defaults(uuid) from public, anon, authenticated;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Backfill for users that already exist (no-op when there are none).
select private.seed_user_defaults(u.id) from auth.users u;
