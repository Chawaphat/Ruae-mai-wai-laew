-- Manually entered transactions (cash, test entries). They live in one per-user "Manual entry" import record.
create or replace function public.add_manual_transaction(
  p_date date,
  p_time time,
  p_description text,
  p_type text,
  p_amount numeric,
  p_category uuid
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_import uuid;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_type not in ('INCOME', 'EXPENSE') or p_amount is null or p_amount <= 0 or p_date is null or length(btrim(coalesce(p_description, ''))) = 0 then
    raise exception 'Invalid transaction' using errcode = '22023';
  end if;
  select id into v_import from public.statement_imports where user_id = v_user and file_hash = 'manual-entry';
  if v_import is null then
    insert into public.statement_imports (user_id, bank_name, file_name, file_hash)
    values (v_user, 'Manual entry', 'Manual entry', 'manual-entry')
    returning id into v_import;
  end if;
  insert into public.transactions (user_id, import_id, transaction_date, transaction_time, description, transaction_type, amount, category_id)
  values (v_user, v_import, p_date, p_time, btrim(p_description), p_type, p_amount, p_category)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.add_manual_transaction(date, time, text, text, numeric, uuid) from public, anon;
grant execute on function public.add_manual_transaction(date, time, text, text, numeric, uuid) to authenticated;
