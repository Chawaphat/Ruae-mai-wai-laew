-- Rollback-only end-to-end scenario: 1000 bill (SleepyHappy) = mattress plan 560 (me 280 + fah 280) + 440 Shopping.
-- fah's 280 arrives on 2026-11-25 16:28. Always ends with an exception carrying the result.
do $$
declare
  ua uuid := gen_random_uuid(); cid uuid; pid uuid; txe uuid; txi uuid; se uuid; sp uuid; inst uuid; shop uuid;
  rep jsonb; r jsonb := '{}'::jsonb;
begin
  insert into auth.users (id, instance_id, aud, role, email) values (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ua||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  insert into public.categories (user_id, name, type, icon, color, is_monthly) values (ua,'Installments & Payments','EXPENSE','tag','#5b6fd6',true) returning id into inst;
  select id into shop from public.categories where name='Shopping' and type='EXPENSE';
  insert into public.contacts (user_id, name) values (ua,'fah') returning id into cid;
  perform public.import_statement('{"file_hash":"s"}'::jsonb,
    '[{"transaction_date":"2026-12-30","description":"SleepyHappy","transaction_type":"EXPENSE","amount":1000},
      {"transaction_date":"2026-11-25","transaction_time":"16:28","description":"fah","transaction_type":"INCOME","amount":280}]'::jsonb);
  select id into txe from public.transactions where transaction_type='EXPENSE';
  select id into txi from public.transactions where transaction_type='INCOME';
  update public.transactions set category_id = inst where id = txe;
  pid := public.save_recurring_plan(null,'Mattress',inst,560,null,null,'2026-12-01','',true, jsonb_build_array(jsonb_build_object('contact_id',cid,'monthly_share',280)));
  perform public.set_transaction_allocations(txe, jsonb_build_array(jsonb_build_object('treatment_id',null,'category_id',shop,'amount',440)));
  perform public.link_plan_payment(pid, txe, 560, null);
  perform public.save_shared_expense(txe,'SleepyHappy','','CUSTOM', jsonb_build_array(jsonb_build_object('is_owner',true,'share_amount',720), jsonb_build_object('contact_id',cid,'share_amount',280)), 1000);
  select s.id into sp from public.expense_splits s where not s.is_owner;
  r := r || jsonb_build_object('before_repay', (select jsonb_build_object('status',status,'remaining',remaining_amount) from public.expense_split_balances where not is_owner));
  insert into public.expense_settlements (user_id, expense_split_id, amount, settled_on, transaction_id) values (ua, sp, 280, '2026-11-25', txi);
  r := r || jsonb_build_object('after_repay', (select jsonb_build_object('status',status,'remaining',remaining_amount,'paid',paid_amount) from public.expense_split_balances where not is_owner));
  r := r || jsonb_build_object('shared_status', (select status from public.shared_expense_summaries));
  r := r || jsonb_build_object('plan_link', (select jsonb_build_object('period',period,'amount',amount) from public.recurring_plan_payments));
  r := r || jsonb_build_object('income_fully_reimbursed', (select is_fully_reimbursed from public.transaction_list where id = txi));
  r := r || jsonb_build_object('report', (select jsonb_agg(jsonb_build_object('type',transaction_type,'desc',description,'cat',(select name from public.categories c where c.id=category_id),'alloc',is_allocation,'gross',gross_amount,'personal',personal_amount,'reimb',reimbursed_amount) order by transaction_type, is_allocation) from public.transaction_report));
  raise exception 'RESULT %', r::text;
end $$;
