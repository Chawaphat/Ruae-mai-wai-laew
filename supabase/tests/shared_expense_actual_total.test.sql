-- Rollback-only test: shared expense with an actual total above the transaction amount. Always ends with an exception.
-- Success: ERROR  RESULT default_total_mismatch=blocked(blocked);total=400.00(400.00);my_cost=66.66(66.66);below_cost=blocked(blocked);status=PENDING(PENDING);
do $$
declare ua uuid := gen_random_uuid(); tx uuid; c uuid[] := '{}'; cid uuid; i int; r text := ''; id1 uuid; parts jsonb; st text; k numeric; own numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email) values (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ua||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  for i in 1..5 loop insert into public.contacts (user_id, name) values (ua,'F'||i) returning id into cid; c := c || cid; end loop;
  perform public.import_statement('{"file_hash":"hq"}'::jsonb, '[{"transaction_date":"2026-03-01","description":"court","transaction_type":"EXPENSE","amount":"300"}]'::jsonb);
  select id into tx from public.transactions limit 1;
  parts := jsonb_build_array(jsonb_build_object('is_owner',true,'share_amount',66.66));
  for i in 1..5 loop parts := parts || jsonb_build_array(jsonb_build_object('contact_id',c[i],'share_amount',case when i<=4 then 66.67 else 66.66 end)); end loop;
  begin
    perform public.save_shared_expense(tx,'Badminton','','EQUAL',parts);
    r := r || 'default_total_mismatch=allowed(blocked);';
  exception when check_violation then r := r || 'default_total_mismatch=blocked(blocked);'; end;
  id1 := public.save_shared_expense(tx,'Badminton','','EQUAL',parts,400);
  select total_amount into k from public.shared_expenses where id = id1;
  r := r || 'total=' || k || '(400.00);';
  select personal_amount into own from public.transaction_report where id = tx and not is_allocation;
  r := r || 'my_cost=' || own || '(66.66);';
  begin
    perform public.save_shared_expense(tx,'Badminton','','CUSTOM', jsonb_build_array(jsonb_build_object('is_owner',true,'share_amount',100), jsonb_build_object('contact_id',c[1],'share_amount',100)), 200);
    r := r || 'below_cost=allowed(blocked);';
  exception when check_violation then r := r || 'below_cost=blocked(blocked);'; end;
  select status into st from public.shared_expense_summaries where id = id1;
  r := r || 'status=' || st || '(PENDING);';
  raise exception 'RESULT %', r;
end $$;
