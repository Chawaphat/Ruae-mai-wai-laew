-- Rollback-only test: save_recurring_plan with friend shares. Always ends with an exception.
do $$
declare ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); cid uuid; pid uuid; incat uuid; r text := ''; n int;
begin
  insert into auth.users (id, instance_id, aud, role, email) values (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ua||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  insert into public.contacts (user_id, name) values (ua,'F') returning id into cid;
  select id into incat from public.categories where type='INCOME' limit 1;
  pid := public.save_recurring_plan(null,'Phone',null,1000,6000,6,'2026-10-01','',true, jsonb_build_array(jsonb_build_object('contact_id',cid,'monthly_share',400)));
  select count(*) into n from public.recurring_plans; r := r || 'created=' || n || '(1);';
  select count(*) into n from public.recurring_plan_shares; r := r || 'shares=' || n || '(1);';
  begin
    perform public.save_recurring_plan(pid,'Phone',null,1000,6000,6,'2026-10-01','',true, jsonb_build_array(jsonb_build_object('contact_id',cid,'monthly_share',1200)));
    r := r || 'over_blocked=allowed(blocked);';
  exception when check_violation then r := r || 'over_blocked=blocked(blocked);'; end;
  perform public.save_recurring_plan(pid,'Phone',null,1000,6000,6,'2026-10-01','',true,'[]'::jsonb);
  select count(*) into n from public.recurring_plan_shares; r := r || 'replaced=' || n || '(0);';
  begin
    perform public.save_recurring_plan(null,'X',incat,10,null,null,'2026-10-01','',true,'[]'::jsonb);
    r := r || 'bad_category=allowed(blocked);';
  exception when check_violation then r := r || 'bad_category=blocked(blocked);'; end;
  raise exception 'RESULT %', r;
end $$;
