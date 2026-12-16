-- Rollback-only behaviour test for contacts / shared expenses / settlements / reporting / RLS.
-- Run via the SQL editor or MCP execute_sql. It creates two throw-away users and ALWAYS ends with
-- an exception so nothing is persisted. Success looks like: ERROR  RESULT <flags> where every
-- flag reads as the expectation in parentheses.
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  cat uuid; inc uuid;
  tx1 uuid; tx2 uuid; tx3 uuid; ti1 uuid; ti2 uuid; ti_b uuid;
  c1 uuid; c2 uuid; cb uuid;
  se uuid; sp1 uuid; sp2 uuid; st uuid;
  r text := ''; n int; v numeric; s text;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ua||'@t.test'),
    (ub, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ub||'@t.test');

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"hb"}'::jsonb, '[
   {"transaction_date":"2026-01-01","description":"B income","transaction_type":"INCOME","amount":"500"}]'::jsonb);
  select id into ti_b from public.transactions where user_id = ub;
  insert into public.contacts (user_id, name) values (ub, 'Bob') returning id into cb;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"ha"}'::jsonb, '[
   {"transaction_date":"2026-01-10","description":"Dinner","transaction_type":"EXPENSE","amount":"100.01"},
   {"transaction_date":"2026-01-11","description":"Trip","transaction_type":"EXPENSE","amount":"300"},
   {"transaction_date":"2026-01-12","description":"Other","transaction_type":"EXPENSE","amount":"50"},
   {"transaction_date":"2026-01-20","description":"Alice pays","transaction_type":"INCOME","amount":"100"},
   {"transaction_date":"2026-02-02","description":"Bob pays","transaction_type":"INCOME","amount":"40"}]'::jsonb);
  select id into tx1 from public.transactions where description='Dinner';
  select id into tx2 from public.transactions where description='Trip';
  select id into tx3 from public.transactions where description='Other';
  select id into ti1 from public.transactions where description='Alice pays';
  select id into ti2 from public.transactions where description='Bob pays';

  insert into public.contacts (user_id, name) values (ua, 'Alice') returning id into c1;
  insert into public.contacts (user_id, name) values (ua, 'Bob') returning id into c2;
  begin
    insert into public.contacts (user_id, name) values (ua, '  alice ');
    r := r || 'dup_contact=allowed(blocked);';
  exception when unique_violation then r := r || 'dup_contact=blocked(blocked);'; end;

  -- Equal split 100.01 / 2 with rounding remainder
  perform public.save_shared_expense(tx1, 'Dinner', null, 'EQUAL', jsonb_build_array(
    jsonb_build_object('is_owner', true, 'share_amount', 50.01),
    jsonb_build_object('contact_id', c1, 'share_amount', 50.00)));
  set constraints all immediate; set constraints all deferred;
  select id into se from public.shared_expenses where transaction_id = tx1;
  r := r || 'split_created=' || (se is not null) || '(true);';

  -- Only once per transaction => edit path keeps a single row
  perform public.save_shared_expense(tx1, 'Dinner 2', 'n', 'EQUAL', jsonb_build_array(
    jsonb_build_object('is_owner', true, 'share_amount', 50.01),
    jsonb_build_object('contact_id', c1, 'share_amount', 50.00)));
  select count(*) into n from public.shared_expenses where transaction_id = tx1;
  r := r || 'one_split_per_tx=' || n || '(1);';
  begin
    insert into public.shared_expenses (user_id, transaction_id, title, total_amount, split_method, expense_date)
    values (ua, tx1, 'x', 100.01, 'EQUAL', '2026-01-10');
    r := r || 'direct_dup=allowed(blocked);';
  exception when unique_violation then r := r || 'direct_dup=blocked(blocked);'; end;

  -- Invalid splits
  begin
    perform public.save_shared_expense(tx2, 'T', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 100),
      jsonb_build_object('contact_id', c1, 'share_amount', 100)));
    r := r || 'sum_mismatch=allowed(blocked);';
  exception when check_violation then r := r || 'sum_mismatch=blocked(blocked);'; end;
  begin
    perform public.save_shared_expense(tx2, 'T', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 400),
      jsonb_build_object('contact_id', c1, 'share_amount', -100)));
    r := r || 'negative=allowed(blocked);';
  exception when check_violation then r := r || 'negative=blocked(blocked);'; end;
  begin
    perform public.save_shared_expense(tx2, 'T', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 300)));
    r := r || 'no_other=allowed(blocked);';
  exception when others then r := r || 'no_other=blocked(blocked);'; end;
  begin
    perform public.save_shared_expense(tx2, 'T', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 150),
      jsonb_build_object('contact_id', cb, 'share_amount', 150)));
    r := r || 'foreign_contact=allowed(blocked);';
  exception when others then r := r || 'foreign_contact=blocked(blocked);'; end;
  begin
    perform public.save_shared_expense(ti1, 'T', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 50),
      jsonb_build_object('contact_id', c1, 'share_amount', 50)));
    r := r || 'split_income=allowed(blocked);';
  exception when others then r := r || 'split_income=blocked(blocked);'; end;
  begin
    perform public.save_shared_expense(tx2, 'T', null, 'EQUAL', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 200),
      jsonb_build_object('contact_id', c1, 'share_amount', 100)));
    r := r || 'equal_uneven=allowed(blocked);';
  exception when check_violation then r := r || 'equal_uneven=blocked(blocked);'; end;

  -- Custom 3-way split, 300 = 100 owner + 120 Alice + 80 Bob
  perform public.save_shared_expense(tx2, 'Trip', null, 'CUSTOM', jsonb_build_array(
    jsonb_build_object('is_owner', true, 'share_amount', 100),
    jsonb_build_object('contact_id', c1, 'share_amount', 120),
    jsonb_build_object('contact_id', c2, 'share_amount', 80)));
  set constraints all immediate; set constraints all deferred;
  select id into se from public.shared_expenses where transaction_id = tx2;
  select split_id into sp1 from public.expense_split_balances where shared_expense_id = se and contact_id = c1;
  select split_id into sp2 from public.expense_split_balances where shared_expense_id = se and contact_id = c2;

  select status, outstanding into s, v from public.shared_expense_summaries where id = se;
  r := r || 'initial=' || s || '/' || v || '(PENDING/200);';

  -- Manual partial repayment, then link a bank transaction, partial allocation
  insert into public.expense_settlements (user_id, expense_split_id, amount, settled_on) values (ua, sp1, 20, '2026-01-15');
  select status, outstanding into s, v from public.shared_expense_summaries where id = se;
  r := r || 'partial=' || s || '/' || v || '(PARTIAL/180);';
  begin
    insert into public.expense_settlements (user_id, expense_split_id, amount, settled_on) values (ua, sp1, 101, '2026-01-15');
    r := r || 'over_share=allowed(blocked);';
  exception when check_violation then r := r || 'over_share=blocked(blocked);'; end;

  insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
  values (ua, sp1, ti1, 60, '2000-01-01') returning id into st;
  select settled_on::text into s from public.expense_settlements where id = st;
  r := r || 'link_date=' || s || '(2026-01-20);';
  begin
    insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
    values (ua, sp2, ti1, 50, '2026-01-20');
    r := r || 'over_alloc=allowed(blocked);';
  exception when check_violation then r := r || 'over_alloc=blocked(blocked);'; end;
  insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
  values (ua, sp2, ti1, 40, '2026-01-20');
  begin
    insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
    values (ua, sp2, tx3, 10, '2026-01-20');
    r := r || 'link_expense=allowed(blocked);';
  exception when check_violation then r := r || 'link_expense=blocked(blocked);'; end;
  begin
    insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on)
    values (ua, sp2, ti_b, 10, '2026-01-20');
    r := r || 'cross_user_tx=allowed(blocked);';
  exception when others then r := r || 'cross_user_tx=blocked(blocked);'; end;
  begin
    insert into public.expense_settlements (user_id, expense_split_id, amount, settled_on)
    select ua, sp.id, 1, '2026-01-15' from public.expense_splits sp where sp.shared_expense_id = se and sp.is_owner;
    r := r || 'owner_repay=allowed(blocked);';
  exception when check_violation then r := r || 'owner_repay=blocked(blocked);'; end;

  select status, outstanding into s, v from public.shared_expense_summaries where id = se;
  r := r || 'after_links=' || s || '/' || v || '(PARTIAL/80);';
  select reimbursed_amount into v from public.transaction_report where id = ti1;
  r := r || 'reimbursed_ti1=' || v || '(100);';
  select personal_amount into v from public.transaction_report where id = tx2;
  r := r || 'personal_tx2=' || v || '(100);';
  select personal_amount into v from public.transaction_report where id = tx3;
  r := r || 'personal_unsplit=' || v || '(50);';

  -- Settle fully
  insert into public.expense_settlements (user_id, expense_split_id, amount, settled_on) values (ua, sp1, 40, '2026-02-01');
  insert into public.expense_settlements (user_id, expense_split_id, transaction_id, amount, settled_on) values (ua, sp2, ti2, 40, '2026-02-02');
  select status, outstanding into s, v from public.shared_expense_summaries where id = se;
  r := r || 'settled=' || s || '/' || v || '(SETTLED/0);';

  -- Guards on the shared records
  begin
    update public.transactions set amount = 999 where id = tx2;
    r := r || 'edit_amount=allowed(blocked);';
  exception when check_violation then r := r || 'edit_amount=blocked(blocked);'; end;
  update public.transactions set description = 'Trip renamed' where id = tx2;
  r := r || 'edit_desc=ok(ok);';
  begin
    update public.transactions set amount = 1 where id = ti1;
    r := r || 'edit_linked_income=allowed(blocked);';
  exception when check_violation then r := r || 'edit_linked_income=blocked(blocked);'; end;
  begin
    delete from public.transactions where id = tx2;
    r := r || 'delete_split_tx=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'delete_split_tx=blocked(blocked);'; end;
  begin
    perform public.save_shared_expense(tx2, 'Trip', null, 'CUSTOM', jsonb_build_array(
      jsonb_build_object('is_owner', true, 'share_amount', 180),
      jsonb_build_object('contact_id', c1, 'share_amount', 120)));
    r := r || 'remove_paid_participant=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'remove_paid_participant=blocked(blocked);'; end;
  begin
    update public.expense_splits set share_amount = 10 where id = sp1;
    r := r || 'share_below_paid=allowed(blocked);';
  exception when check_violation then r := r || 'share_below_paid=blocked(blocked);'; end;

  -- Deleting the bank transaction keeps the repayment as manual
  delete from public.transactions where id = ti2;
  select count(*) into n from public.expense_settlements where expense_split_id = sp2 and transaction_id is null and amount = 40;
  r := r || 'tx_deleted_keeps_settlement=' || n || '(1);';

  -- Unlink (set transaction_id null) frees the allocation
  update public.expense_settlements set transaction_id = null where id = st;
  select reimbursed_amount into v from public.transaction_report where id = ti1;
  r := r || 'unlinked_ti1=' || v || '(40);';

  -- Contact balances
  select outstanding into v from public.contact_balances where contact_id = c1;
  r := r || 'contact_alice_outstanding=' || v || '(50: Dinner share);';

  -- Isolation
  select count(*) into n from public.shared_expenses; r := r || 'a_sees_expenses=' || n || '(2);';
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  select count(*) into n from public.shared_expenses; r := r || 'b_sees_expenses=' || n || '(0);';
  select count(*) into n from public.expense_settlements; r := r || 'b_sees_settlements=' || n || '(0);';
  select count(*) into n from public.shared_expense_summaries; r := r || 'b_sees_summaries=' || n || '(0);';
  select count(*) into n from public.contacts; r := r || 'b_sees_contacts=' || n || '(1);';
  update public.contacts set name = 'hijack' where id = c1;
  get diagnostics n = row_count; r := r || 'b_update_a_contact=' || n || '(0);';

  -- Delete shared expense (as owner)
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  perform public.delete_shared_expense(se);
  select count(*) into n from public.expense_splits where shared_expense_id = se;
  r := r || 'deleted_splits=' || n || '(0);';
  select count(*) into n from public.transactions where id = tx2;
  r := r || 'tx_kept=' || n || '(1);';

  raise exception 'RESULT %', r;
end $$;
