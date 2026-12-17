-- Links a statement description to a contact even when it has only one transaction so far
-- (merchants are otherwise created only for descriptions seen at least twice).
create or replace function public.link_contact_account(p_contact_id uuid, p_type text, p_description text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_key text := public.merchant_key(p_description);
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if v_key = '' then
    raise exception 'Empty description' using errcode = '22023';
  end if;

  insert into public.merchants (user_id, transaction_type, normalized_name, merchant_name, representative_description, contact_id)
  values (
    v_user_id, p_type, v_key,
    coalesce(nullif(btrim(regexp_replace(btrim(p_description), '^(จ่ายบิล|รับโอนจาก|โอนไป)\s+', '')), ''), btrim(p_description)),
    btrim(p_description), p_contact_id
  )
  on conflict (user_id, transaction_type, normalized_name) do update set contact_id = excluded.contact_id
  returning id into v_id;

  update public.transactions t
  set merchant_id = v_id
  where t.user_id = v_user_id
    and t.merchant_id is null
    and t.transaction_type = p_type
    and public.merchant_key(t.description) = v_key;

  return v_id;
end;
$$;

revoke all on function public.link_contact_account(uuid, text, text) from public, anon;
grant execute on function public.link_contact_account(uuid, text, text) to authenticated;
