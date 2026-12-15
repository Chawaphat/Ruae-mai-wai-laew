-- Cover the composite foreign keys exactly (cascade / set-null lookups) and
-- replace the single-column indexes they make redundant.
drop index if exists public.transactions_import_id_idx;
drop index if exists public.transactions_category_id_idx;

create index transactions_import_user_idx
  on public.transactions (import_id, user_id);
create index transactions_category_user_type_idx
  on public.transactions (category_id, user_id, transaction_type);

-- Atomic statement import: the import row and all of its transactions are
-- written in one transaction (a function call), or nothing is written.
-- SECURITY INVOKER keeps RLS in force; user_id always comes from auth.uid().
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
    transaction_type, amount, balance, category_id
  )
  select
    v_user_id, v_import_id, t.transaction_date, t.transaction_time,
    t.description, t.transaction_type, t.amount, t.balance, t.category_id
  from jsonb_to_recordset(p_transactions) as t (
    transaction_date date,
    transaction_time time,
    description text,
    transaction_type text,
    amount numeric,
    balance numeric,
    category_id uuid
  );

  return v_import_id;
end;
$$;

revoke all on function public.import_statement(jsonb, jsonb) from public, anon;
grant execute on function public.import_statement(jsonb, jsonb) to authenticated;
