-- Rollback-only behaviour test for Transaction Treatment (allocations, statuses, reporting,
-- Shared Expenses compatibility, RLS). Run via the SQL editor or MCP execute_sql. It creates two
-- throw-away users and ALWAYS ends with an exception so nothing is persisted. Success looks like:
-- ERROR  RESULT <flags> where every flag equals the expectation in parentheses.
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  ecat uuid; icat uuid;
  mother uuid; univ uuid; unspent uuid; pay60 uuid; rep60 uuid; pay60b uuid; rep100 uuid;
  back40 uuid; big uuid; friend1000 uuid; plain uuid; half uuid; dinner uuid; alicepays uuid;
  bobpays uuid; tout uuid; tin uuid; xb uuid; rep100b uuid; pay60c uuid;
  t1 uuid; t2 uuid; t3 uuid; t4 uuid; t5 uuid; t6 uuid; t7 uuid; t8 uuid; t9 uuid; t10 uuid;
  cal uuid; cbob uuid; cb uuid;
  r text := ''; n int; v numeric; s text; v2 numeric; k text;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ua||'@t.test'),
    (ub, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ub||'@t.test');

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"hb"}'::jsonb, '[
   {"transaction_date":"2026-01-01","description":"B tx","transaction_type":"INCOME","amount":"500"}]'::jsonb);
  select id into xb from public.transactions where user_id = ub;
  insert into public.contacts (user_id, name) values (ub, 'BContact') returning id into cb;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"ha"}'::jsonb, '[
   {"transaction_date":"2026-03-01","description":"Mother in","transaction_type":"INCOME","amount":"20000"},
   {"transaction_date":"2026-03-02","description":"Univ out","transaction_type":"EXPENSE","amount":"20000"},
   {"transaction_date":"2026-03-03","description":"Unspent in","transaction_type":"INCOME","amount":"5000"},
   {"transaction_date":"2026-03-05","description":"Pay60","transaction_type":"EXPENSE","amount":"60"},
   {"transaction_date":"2026-03-09","description":"Rep60","transaction_type":"INCOME","amount":"60"},
   {"transaction_date":"2026-03-10","description":"Pay60b","transaction_type":"EXPENSE","amount":"60"},
   {"transaction_date":"2026-03-11","description":"Rep100","transaction_type":"INCOME","amount":"100"},
   {"transaction_date":"2026-03-12","description":"Back40","transaction_type":"EXPENSE","amount":"40"},
   {"transaction_date":"2026-03-13","description":"Big","transaction_type":"EXPENSE","amount":"1000"},
   {"transaction_date":"2026-03-14","description":"Friend1000","transaction_type":"INCOME","amount":"1000"},
   {"transaction_date":"2026-03-15","description":"Plain","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-03-16","description":"Half","transaction_type":"INCOME","amount":"100"},
   {"transaction_date":"2026-03-17","description":"Dinner","transaction_type":"EXPENSE","amount":"200"},
   {"transaction_date":"2026-03-18","description":"Alice pays","transaction_type":"INCOME","amount":"60"},
   {"transaction_date":"2026-03-19","description":"Bob pays","transaction_type":"INCOME","amount":"80"},
   {"transaction_date":"2026-03-20","description":"Transfer out","transaction_type":"EXPENSE","amount":"300"},
   {"transaction_date":"2026-03-21","description":"Transfer in","transaction_type":"INCOME","amount":"300"},
   {"transaction_date":"2026-03-22","description":"Rep100b","transaction_type":"INCOME","amount":"100"},
   {"transaction_date":"2026-03-23","description":"Pay60c","transaction_type":"EXPENSE","amount":"60"}]'::jsonb);
  select id into mother from public.transactions where description='Mother in';
  select id into univ from public.transactions where description='Univ out';
  select id into unspent from public.transactions where description='Unspent in';
  select id into pay60 from public.transactions where description='Pay60';
  select id into rep60 from public.transactions where description='Rep60';
  select id into pay60b from public.transactions where description='Pay60b';
  select id into rep100 from public.transactions where description='Rep100';
  select id into back40 from public.transactions where description='Back40';
  select id into big from public.transactions where description='Big';
  select id into friend1000 from public.transactions where description='Friend1000';
  select id into plain from public.transactions where description='Plain';
  select id into half from public.transactions where description='Half';
  select id into dinner from public.transactions where description='Dinner';
  select id into alicepays from public.transactions where description='Alice pays';
  select id into bobpays from public.transactions where description='Bob pays';
  select id into tout from public.transactions where description='Transfer out';
  select id into tin from public.transactions where description='Transfer in';
  select id into rep100b from public.transactions where description='Rep100b';
  select id into pay60c from public.transactions where description='Pay60c';
  select id into ecat from public.categories where user_id = ua and type = 'EXPENSE' limit 1;
  select id into icat from public.categories where user_id = ua and type = 'INCOME' limit 1;
  r := r || 'default_cats=' || (ecat is not null and icat is not null) || '(true);';

  -- 19. Existing transactions unchanged without allocations
  select personal_amount, gross_amount into v, v2 from public.transaction_report where id = plain;
  r := r || 'plain_personal=' || v || '/' || v2 || '(10.00/10.00);';

  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Tuition', 20000) returning id into t1;
  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Unspent', 5000) returning id into t2;
  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Pay first', 60) returning id into t3;
  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Friend 60/100', 60) returning id into t4;
  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Excess returned', 60) returning id into t5;
  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Buy for friend', 600) returning id into t6;
  insert into public.treatments (user_id, kind, title, expected_amount) values (ua, 'PASS_THROUGH', 'Second purpose', 400) returning id into t7;
  insert into public.treatments (user_id, kind, title) values (ua, 'PASS_THROUGH', 'Partial') returning id into t8;
  insert into public.treatments (user_id, kind, title) values (ua, 'PASS_THROUGH', 'Shared compat') returning id into t9;
  insert into public.treatments (user_id, kind, title) values (ua, 'TRANSFER', 'Own accounts') returning id into t10;

  -- 1. Tuition: in 20000, out 20000 => completed, nothing personal
  perform public.set_transaction_allocations(mother, jsonb_build_array(jsonb_build_object('treatment_id', t1, 'amount', 20000)));
  perform public.set_transaction_allocations(univ, jsonb_build_array(jsonb_build_object('treatment_id', t1, 'amount', 20000)));
  select status || '/' || received_total || '/' || paid_total || '/' || remaining_balance into s from public.treatment_summaries where id = t1;
  r := r || 'tuition=' || s || '(COMPLETED/20000.00/20000.00/0.00);';
  select personal_amount + gross_amount into v from public.transaction_report where id = mother;
  select personal_amount + gross_amount into v2 from public.transaction_report where id = univ;
  r := r || 'tuition_personal=' || v || '/' || v2 || '(0.00/0.00);';

  -- 2. Money received, not spent
  perform public.set_transaction_allocations(unspent, jsonb_build_array(jsonb_build_object('treatment_id', t2, 'amount', 5000)));
  select status || '/' || held_amount into s from public.treatment_summaries where id = t2;
  r := r || 'unspent=' || s || '(PENDING/5000.00);';

  -- 3. Paid first, repaid later
  perform public.set_transaction_allocations(pay60, jsonb_build_array(jsonb_build_object('treatment_id', t3, 'amount', 60)));
  select status || '/' || unreimbursed_amount || '/' || held_amount into s from public.treatment_summaries where id = t3;
  r := r || 'paid_first=' || s || '(PENDING/60.00/0.00);';
  -- 4. Repaid
  perform public.set_transaction_allocations(rep60, jsonb_build_array(jsonb_build_object('treatment_id', t3, 'amount', 60)));
  select status || '/' || unreimbursed_amount || '/' || settled_amount into s from public.treatment_summaries where id = t3;
  r := r || 'repaid=' || s || '(COMPLETED/0.00/60.00);';

  -- 5. Paid 60, received 100 => excess 40, not personal income
  perform public.set_transaction_allocations(pay60b, jsonb_build_array(jsonb_build_object('treatment_id', t4, 'amount', 60)));
  perform public.set_transaction_allocations(rep100, jsonb_build_array(jsonb_build_object('treatment_id', t4, 'amount', 100)));
  select status || '/' || excess_amount || '/' || held_amount into s from public.treatment_summaries where id = t4;
  r := r || 'excess=' || s || '(UNBALANCED/40.00/40.00);';
  select gross_amount into v from public.transaction_report where id = rep100;
  r := r || 'excess_not_income=' || v || '(0.00);';

  -- 6. Excess re-classified as personal income (Gift) => completed, 40 personal with category
  perform public.set_transaction_allocations(rep100, jsonb_build_array(
    jsonb_build_object('treatment_id', t4, 'amount', 60),
    jsonb_build_object('category_id', icat, 'amount', 40)));
  select status into s from public.treatment_summaries where id = t4;
  select coalesce(sum(gross_amount), 0) into v from public.transaction_report where id = rep100;
  select count(*) into n from public.transaction_report where id = rep100 and is_allocation and category_id = icat and gross_amount = 40;
  r := r || 'reclass=' || s || '/' || v || '/' || n || '(COMPLETED/40.00/1);';
  begin
    perform public.set_transaction_allocations(rep100, jsonb_build_array(
      jsonb_build_object('category_id', ecat, 'amount', 40)));
    r := r || 'wrong_category_type=allowed(blocked);';
  exception when check_violation then r := r || 'wrong_category_type=blocked(blocked);'; end;
  perform public.set_transaction_allocations(rep100, jsonb_build_array(
    jsonb_build_object('treatment_id', t4, 'amount', 60),
    jsonb_build_object('category_id', icat, 'amount', 40)));

  -- 7. Excess returned to the friend via a later outgoing transaction (received 100, paid 60+40)
  perform public.set_transaction_allocations(rep100b, jsonb_build_array(jsonb_build_object('treatment_id', t5, 'amount', 100)));
  perform public.set_transaction_allocations(pay60c, jsonb_build_array(jsonb_build_object('treatment_id', t5, 'amount', 60)));
  select status || '/' || excess_amount into s from public.treatment_summaries where id = t5;
  r := r || 'before_return=' || s || '(UNBALANCED/40.00);';
  perform public.set_transaction_allocations(back40, jsonb_build_array(jsonb_build_object('treatment_id', t5, 'amount', 40)));
  select status || '/' || excess_amount || '/' || settled_amount into s from public.treatment_summaries where id = t5;
  r := r || 'returned=' || s || '(COMPLETED/0.00/100.00);';

  -- 8. Expense split between pass-through (600) and personal (400, own category)
  perform public.set_transaction_allocations(big, jsonb_build_array(
    jsonb_build_object('treatment_id', t6, 'amount', 600),
    jsonb_build_object('category_id', ecat, 'amount', 400)));
  select coalesce(sum(gross_amount), 0), coalesce(sum(personal_amount), 0) into v, v2 from public.transaction_report where id = big;
  r := r || 'split_personal=' || v || '/' || v2 || '(400.00/400.00);';
  select count(*) into n from public.transaction_report where id = big and is_allocation and category_id = ecat;
  r := r || 'split_category_row=' || n || '(1);';

  -- 9. One transaction to several treatments (600 + 400)
  perform public.set_transaction_allocations(friend1000, jsonb_build_array(
    jsonb_build_object('treatment_id', t6, 'amount', 600),
    jsonb_build_object('treatment_id', t7, 'amount', 400)));
  select coalesce(sum(gross_amount), 0) into v from public.transaction_report where id = friend1000;
  select status into s from public.treatment_summaries where id = t6;
  r := r || 'multi_treatment=' || v || '/' || s || '(0.00/COMPLETED);';

  -- 10-12. Partial allocation, unlink, edit
  perform public.set_transaction_allocations(half, jsonb_build_array(jsonb_build_object('treatment_id', t8, 'amount', 40)));
  select gross_amount into v from public.transaction_report where id = half;
  r := r || 'partial_rest_personal=' || v || '(60.00);';
  perform public.set_transaction_allocations(half, '[]'::jsonb);
  select gross_amount into v from public.transaction_report where id = half;
  select count(*) into n from public.transaction_allocations where transaction_id = half;
  r := r || 'unlinked=' || v || '/' || n || '(100.00/0);';
  perform public.set_transaction_allocations(half, jsonb_build_array(jsonb_build_object('treatment_id', t8, 'amount', 25)));
  perform public.set_transaction_allocations(half, jsonb_build_array(jsonb_build_object('treatment_id', t8, 'amount', 30)));
  select amount into v from public.transaction_allocations where transaction_id = half;
  r := r || 'edited=' || v || '(30.00);';

  -- 13. Beyond the transaction amount; 14. duplicates
  begin
    perform public.set_transaction_allocations(half, jsonb_build_array(jsonb_build_object('treatment_id', t8, 'amount', 100.01)));
    r := r || 'over_amount=allowed(blocked);';
  exception when check_violation then r := r || 'over_amount=blocked(blocked);'; end;
  select amount into v from public.transaction_allocations where transaction_id = half;
  r := r || 'over_amount_rolled_back=' || v || '(30.00);';
  begin
    perform public.set_transaction_allocations(half, jsonb_build_array(
      jsonb_build_object('treatment_id', t8, 'amount', 10), jsonb_build_object('treatment_id', t8, 'amount', 10)));
    r := r || 'dup_rpc=allowed(blocked);';
  exception when unique_violation then r := r || 'dup_rpc=blocked(blocked);'; end;
  begin
    insert into public.transaction_allocations (user_id, transaction_id, treatment_id, amount) values (ua, half, t8, 1);
    r := r || 'dup_direct=allowed(blocked);';
  exception when unique_violation then r := r || 'dup_direct=blocked(blocked);'; end;
  begin
    perform public.set_transaction_allocations(half, jsonb_build_array(jsonb_build_object('treatment_id', t8, 'amount', 0)));
    r := r || 'zero_amount=allowed(blocked);';
  exception when invalid_parameter_value then r := r || 'zero_amount=blocked(blocked);'; end;
  begin
    update public.transactions set amount = 1 where id = half;
    r := r || 'amount_edit=allowed(blocked);';
  exception when check_violation then r := r || 'amount_edit=blocked(blocked);'; end;
  begin
    delete from public.transactions where id = half;
    r := r || 'tx_delete=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'tx_delete=blocked(blocked);'; end;
  begin
    delete from public.treatments where id = t8;
    r := r || 'treatment_delete=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'treatment_delete=blocked(blocked);'; end;
  begin
    update public.treatments set kind = 'TRANSFER' where id = t8;
    r := r || 'kind_change=allowed(blocked);';
  exception when check_violation then r := r || 'kind_change=blocked(blocked);'; end;

  -- Transfer between own accounts
  perform public.set_transaction_allocations(tout, jsonb_build_array(jsonb_build_object('treatment_id', t10, 'amount', 300)));
  select status into s from public.treatment_summaries where id = t10;
  r := r || 'transfer_one_side=' || s || '(PENDING);';
  perform public.set_transaction_allocations(tin, jsonb_build_array(jsonb_build_object('treatment_id', t10, 'amount', 300)));
  select status into s from public.treatment_summaries where id = t10;
  select coalesce(sum(gross_amount), 0) into v from public.transaction_report where id in (tout, tin);
  select coalesce(sum(amount), 0) into v2 from public.treatment_allocation_report where treatment_kind = 'TRANSFER';
  r := r || 'transfer_pair=' || s || '/' || v || '/' || v2 || '(COMPLETED/0.00/600.00);';

  -- 16. Shared Expenses compatibility
  insert into public.contacts (user_id, name) values (ua, 'Alice') returning id into cal;
  insert into public.contacts (user_id, name) values (ua, 'Bob') returning id into cbob;
  perform public.save_shared_expense(dinner, 'Dinner', null, 'CUSTOM', jsonb_build_array(
    jsonb_build_object('is_owner', true, 'share_amount', 100),
    jsonb_build_object('contact_id', cal, 'share_amount', 60),
    jsonb_build_object('contact_id', cbob, 'share_amount', 40)));
  set constraints all immediate; set constraints all deferred;
  begin
    perform public.set_transaction_allocations(dinner, jsonb_build_array(jsonb_build_object('treatment_id', t9, 'amount', 101)));
    r := r || 'shared_expense_overlap=allowed(blocked);';
  exception when check_violation then r := r || 'shared_expense_overlap=blocked(blocked);'; end;
  perform public.set_transaction_allocations(dinner, jsonb_build_array(jsonb_build_object('treatment_id', t9, 'amount', 100)));
  select personal_amount || '/' || gross_amount into s from public.transaction_report where id = dinner;
  r := r || 'dinner_report=' || s || '(0.00/100.00);';
  begin
    perform public.save_shared_expense(dinner, 'Dinner', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 50),
      jsonb_build_object('contact_id', cal, 'share_amount', 150)));
    set constraints all immediate;
    r := r || 'shrink_owner_share=allowed(blocked);';
  exception when check_violation then r := r || 'shrink_owner_share=blocked(blocked);'; end;
  set constraints all deferred;

  -- repayment link keeps working and counts as reimbursement, not income
  select id into k from (select es.id::text as id from public.expense_splits es
    join public.shared_expenses e on e.id = es.shared_expense_id where e.transaction_id = dinner and es.contact_id = cal) z;
  insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
  values (ua, k::uuid, alicepays, 60, '2026-03-18');
  select reimbursed_amount into v from public.transaction_report where id = alicepays;
  r := r || 'repayment_linked=' || v || '(60.00);';
  begin
    perform public.set_transaction_allocations(alicepays, jsonb_build_array(jsonb_build_object('treatment_id', t9, 'amount', 1)));
    r := r || 'treatment_on_repayment=allowed(blocked);';
  exception when check_violation then r := r || 'treatment_on_repayment=blocked(blocked);'; end;
  -- treatment first, then a repayment that would not fit
  perform public.set_transaction_allocations(bobpays, jsonb_build_array(jsonb_build_object('treatment_id', t9, 'amount', 50)));
  select id into k from (select es.id::text as id from public.expense_splits es
    join public.shared_expenses e on e.id = es.shared_expense_id where e.transaction_id = dinner and es.contact_id = cbob) z;
  begin
    insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
    values (ua, k::uuid, bobpays, 40, '2026-03-19');
    r := r || 'repayment_over_treatment=allowed(blocked);';
  exception when check_violation then r := r || 'repayment_over_treatment=blocked(blocked);'; end;
  insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
  values (ua, k::uuid, bobpays, 30, '2026-03-19');
  select reimbursed_amount || '/' || gross_amount into s from public.transaction_report where id = bobpays;
  r := r || 'repayment_fits=' || s || '(30.00/30.00);';

  -- 20. Cancelled treatments do not distort reports, data is preserved
  perform public.set_treatment_cancelled(t1, true);
  select status into s from public.treatment_summaries where id = t1;
  select gross_amount into v from public.transaction_report where id = mother;
  select count(*) into n from public.transaction_allocations where treatment_id = t1;
  select count(*) into n from public.transaction_allocations where treatment_id = t1;
  select coalesce(sum(amount), 0) into v2 from public.treatment_allocation_report where treatment_id = t1;
  r := r || 'cancelled=' || s || '/' || v || '/' || n || '/' || v2 || '(CANCELLED/20000.00/2/0);';
  begin
    perform public.set_transaction_allocations(univ, jsonb_build_array(jsonb_build_object('treatment_id', t1, 'amount', 1)));
    r := r || 'alloc_to_cancelled=allowed(blocked);';
  exception when check_violation then r := r || 'alloc_to_cancelled=blocked(blocked);'; end;
  -- the freed money can be used elsewhere, which then blocks a restore
  perform public.set_transaction_allocations(mother, jsonb_build_array(jsonb_build_object('treatment_id', t2, 'amount', 20000)));
  select count(*) into n from public.transaction_allocations where treatment_id = t1;
  r := r || 'cancelled_kept_after_edit=' || n || '(2);';
  begin
    perform public.set_treatment_cancelled(t1, false);
    r := r || 'restore_conflict=allowed(blocked);';
  exception when check_violation then r := r || 'restore_conflict=blocked(blocked);'; end;
  perform public.set_transaction_allocations(mother, '[]'::jsonb);
  perform public.set_treatment_cancelled(t1, false);
  select status into s from public.treatment_summaries where id = t1;
  r := r || 'restored=' || s || '(COMPLETED);';

  -- 15. Cross-user access
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  select count(*) into n from public.treatments; r := r || 'b_sees_treatments=' || n || '(0);';
  select count(*) into n from public.transaction_allocations; r := r || 'b_sees_allocations=' || n || '(0);';
  select count(*) into n from public.treatment_summaries; r := r || 'b_sees_summaries=' || n || '(0);';
  select count(*) into n from public.treatment_allocation_report; r := r || 'b_sees_alloc_report=' || n || '(0);';
  select count(*) into n from public.transaction_report where id <> xb; r := r || 'b_sees_a_report=' || n || '(0);';
  begin
    perform public.set_transaction_allocations(plain, jsonb_build_array(jsonb_build_object('treatment_id', t8, 'amount', 1)));
    r := r || 'b_alloc_a_tx=allowed(blocked);';
  exception when no_data_found then r := r || 'b_alloc_a_tx=blocked(blocked);'; end;
  begin
    insert into public.transaction_allocations (user_id, transaction_id, treatment_id, amount) values (ub, plain, t8, 1);
    r := r || 'b_direct_alloc=allowed(blocked);';
  exception when foreign_key_violation or insufficient_privilege then r := r || 'b_direct_alloc=blocked(blocked);'; end;
  begin
    insert into public.treatments (user_id, kind, title, contact_id) values (ub, 'PASS_THROUGH', 'x', cal);
    r := r || 'b_treatment_a_contact=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'b_treatment_a_contact=blocked(blocked);'; end;
  begin
    insert into public.treatments (user_id, kind, title) values (ua, 'PASS_THROUGH', 'x');
    r := r || 'b_treatment_as_a=allowed(blocked);';
  exception when insufficient_privilege then r := r || 'b_treatment_as_a=blocked(blocked);'; end;
  update public.treatments set title = 'hijack' where id = t1;
  get diagnostics n = row_count; r := r || 'b_update_a_treatment=' || n || '(0);';

  raise exception 'RESULT %', r;
end $$;
