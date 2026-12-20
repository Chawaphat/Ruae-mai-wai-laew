-- Rollback-only test: 96 baht transfer, 95 linked as repayment, the 1 baht remainder booked as Other Income.
-- Success: ERROR  RESULT avail_before=1(1);avail_after=0(0);base_personal=95.00(95.00, less 95 reimbursed);slice=1.00(1.00);over_blocked=blocked(blocked);
do $$
declare ua uuid := gen_random_uuid(); ex uuid; inc uuid; cid uuid; cat uuid; sp uuid; sid uuid; r text := ''; a numeric; b numeric; s numeric; used numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email) values (ua,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ua||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  insert into public.contacts (user_id, name) values (ua,'F') returning id into cid;
  perform public.import_statement('{"file_hash":"hr"}'::jsonb, '[{"transaction_date":"2026-03-01","description":"court","transaction_type":"EXPENSE","amount":"190"},{"transaction_date":"2026-03-02","description":"from F","transaction_type":"INCOME","amount":"96"}]'::jsonb);
  select id into ex from public.transactions where transaction_type='EXPENSE';
  select id into inc from public.transactions where transaction_type='INCOME';
  perform public.save_shared_expense(ex,'t','','CUSTOM', jsonb_build_array(jsonb_build_object('is_owner',true,'share_amount',95), jsonb_build_object('contact_id',cid,'share_amount',95)));
  select id into sp from public.expense_splits where not is_owner;
  insert into public.expense_settlements (user_id, expense_split_id, amount, settled_on, transaction_id) values (ua, sp, 95, current_date, inc);
  select (t.amount - r2.gross_amount + r2.reimbursed_amount) into used from public.transactions t join public.transaction_report r2 on r2.id=t.id and not r2.is_allocation where t.id=inc;
  r := r || 'avail_before=' || (96 - used) || '(1);';
  select id into cat from public.categories where name='Other Income' and type='INCOME';
  insert into public.transaction_allocations (user_id, transaction_id, treatment_id, category_id, amount) values (ua, inc, null, cat, 1);
  select (t.amount - r2.gross_amount + r2.reimbursed_amount) into used from public.transactions t join public.transaction_report r2 on r2.id=t.id and not r2.is_allocation where t.id=inc;
  r := r || 'avail_after=' || (96 - used) || '(0);';
  select personal_amount into b from public.transaction_report where id=inc and not is_allocation;
  select personal_amount into s from public.transaction_report where id=inc and is_allocation;
  r := r || 'base_personal=' || b || '(95.00);slice=' || s || '(1.00);';
  begin
    insert into public.transaction_allocations (user_id, transaction_id, treatment_id, category_id, amount) values (ua, inc, null, null, 1);
    r := r || 'over_blocked=allowed(blocked);';
  exception when check_violation then r := r || 'over_blocked=blocked(blocked);'; end;
  raise exception 'RESULT %', r;
end $$;
