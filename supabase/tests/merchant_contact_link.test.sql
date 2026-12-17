-- Rollback-only test: merchant <-> contact link. Always ends with an exception.
-- Success: ERROR  RESULT view_name=Nok(Nok);foreign_contact=blocked(blocked);normalized_edit=blocked(blocked);contact_delete_unlinks=1(1);
do $$
declare ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ca uuid; cb uuid; m uuid; r text := ''; n text;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ua||'@t.test'),
    (ub,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ub||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  insert into public.contacts (user_id, name) values (ub,'B friend') returning id into cb;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  insert into public.contacts (user_id, name) values (ua,'Nok') returning id into ca;
  perform public.import_statement('{"file_hash":"hx"}'::jsonb, '[
   {"transaction_date":"2026-03-01","description":"รับโอนจาก นาย ยาวมาก","transaction_type":"INCOME","amount":"100"},
   {"transaction_date":"2026-03-02","description":"รับโอนจาก นาย ยาวมาก","transaction_type":"INCOME","amount":"200"}]'::jsonb);
  select id into m from public.merchants limit 1;
  update public.merchants set contact_id = ca where id = m;
  select contact_name into n from public.transaction_list limit 1;
  r := r || 'view_name=' || coalesce(n,'null') || '(Nok);';
  begin
    update public.merchants set contact_id = cb where id = m;
    r := r || 'foreign_contact=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'foreign_contact=blocked(blocked);'; end;
  begin
    update public.merchants set merchant_name = 'x', normalized_name = 'zzz' where id = m;
    r := r || 'normalized_edit=allowed(blocked);';
  exception when insufficient_privilege then r := r || 'normalized_edit=blocked(blocked);'; end;
  reset role;
  delete from public.contacts where id = ca;
  select count(*) into n from public.merchants where id = m and contact_id is null;
  r := r || 'contact_delete_unlinks=' || n || '(1);';
  raise exception 'RESULT %', r;
end $$;
