-- Rollback-only test: link_plan_payment. Always ends with an exception.
-- Success: ERROR  RESULT linked=1(1);upsert=1(1);period=2026-10-01(2026-10-01);over_blocked=blocked(blocked);income_blocked=blocked(blocked);other_user_hidden=0(0);cascade=0(0);
do $$
declare ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); pid uuid; txe uuid; txi uuid; r text := ''; n int; per date;
begin
  insert into auth.users (id, instance_id, aud, role, email) values (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ua||'@t.test');
  insert into auth.users (id, instance_id, aud, role, email) values (ub,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ub||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"x"}'::jsonb, '[{"transaction_date":"2026-10-20","description":"Phone","transaction_type":"EXPENSE","amount":1000},{"transaction_date":"2026-10-21","description":"Pay","transaction_type":"INCOME","amount":500}]'::jsonb);
  select id into txe from public.transactions where transaction_type='EXPENSE';
  select id into txi from public.transactions where transaction_type='INCOME';
  pid := public.save_recurring_plan(null,'Phone',null,600,3600,6,'2026-10-01','',true,'[]'::jsonb);
  perform public.link_plan_payment(pid, txe, 600, null);
  select count(*), min(period) into n, per from public.recurring_plan_payments; r := r || 'linked=' || n || '(1);';
  perform public.link_plan_payment(pid, txe, 700, null);
  select count(*) into n from public.recurring_plan_payments where amount = 700; r := r || 'upsert=' || n || '(1);';
  r := r || 'period=' || per || '(2026-10-01);';
  begin
    perform public.link_plan_payment(pid, txe, 1200, '2026-11-01');
    r := r || 'over_blocked=allowed(blocked);';
  exception when check_violation then r := r || 'over_blocked=blocked(blocked);'; end;
  begin
    perform public.link_plan_payment(pid, txi, 100, null);
    r := r || 'income_blocked=allowed(blocked);';
  exception when check_violation then r := r || 'income_blocked=blocked(blocked);'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  select count(*) into n from public.recurring_plan_payments; r := r || 'other_user_hidden=' || n || '(0);';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  delete from public.recurring_plans where id = pid;
  select count(*) into n from public.recurring_plan_payments; r := r || 'cascade=' || n || '(0);';
  raise exception 'RESULT %', r;
end $$;
