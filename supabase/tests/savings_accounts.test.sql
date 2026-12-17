-- Rollback-only test: savings accounts, balance snapshots, rename. Always ends with an exception.
-- Success: ERROR  RESULT <flags>, each flag equal to the value in parentheses.
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  acc uuid; accb uuid; tt uuid; tp uuid; ma uuid; tx1 uuid; tx2 uuid;
  r text := ''; n int; e numeric; d numeric; w numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ua||'@t.test'),
    (ub, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ub||'@t.test');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);

  insert into public.savings_accounts (user_id, name) values (ua, 'KBank') returning id into acc;
  begin
    insert into public.savings_accounts (user_id, name) values (ua, ' kbank ');
    r := r || 'dup_name=allowed(blocked);';
  exception when unique_violation then r := r || 'dup_name=blocked(blocked);'; end;

  insert into public.treatments (user_id, kind, title, savings_account_id) values (ua, 'TRANSFER', 'To KBank', acc) returning id into tt;
  begin
    insert into public.treatments (user_id, kind, title, savings_account_id) values (ua, 'PASS_THROUGH', 'x', acc);
    r := r || 'pass_through_account=allowed(blocked);';
  exception when check_violation then r := r || 'pass_through_account=blocked(blocked);'; end;

  perform public.import_statement('{"file_hash":"h1"}'::jsonb, '[
   {"transaction_date":"2026-03-01","description":"โอนไป KBank","transaction_type":"EXPENSE","amount":"1000"},
   {"transaction_date":"2026-03-10","description":"โอนไป KBank","transaction_type":"EXPENSE","amount":"500"},
   {"transaction_date":"2026-03-12","description":"คืนจาก KBank","transaction_type":"INCOME","amount":"200"}]'::jsonb);
  select id into tx1 from public.transactions where user_id = ua and amount = 1000;
  select id into tx2 from public.transactions where user_id = ua and amount = 500;
  perform public.set_transaction_allocations(tx1, jsonb_build_array(jsonb_build_object('treatment_id', tt, 'amount', '1000')));
  perform public.set_transaction_allocations(tx2, jsonb_build_array(jsonb_build_object('treatment_id', tt, 'amount', '500')));
  select deposited, withdrawn, estimated_balance into d, w, e from public.savings_account_summaries where id = acc;
  r := r || 'deposited=' || d || '(1500);withdrawn=' || w || '(0);est_no_snapshot=' || e || '(1500);';

  insert into public.savings_balances (user_id, account_id, as_of, balance) values (ua, acc, '2026-03-05', 1100);
  select estimated_balance into e from public.savings_account_summaries where id = acc;
  r := r || 'est_with_snapshot=' || e || '(1600);';

  begin
    insert into public.savings_balances (user_id, account_id, as_of, balance) values (ua, acc, '2026-03-06', -1);
    r := r || 'negative=allowed(blocked);';
  exception when check_violation then r := r || 'negative=blocked(blocked);'; end;

  update public.treatments set is_cancelled = true where id = tt;
  select deposited into d from public.savings_account_summaries where id = acc;
  r := r || 'cancelled_excluded=' || d || '(0);';

  -- Rename keeps matching key; later import is not renamed back.
  select id into ma from public.merchants where user_id = ua and normalized_name like '%kbank%' limit 1;
  update public.merchants set merchant_name = 'ออมเงิน KBank' where id = ma;
  perform public.import_statement('{"file_hash":"h2"}'::jsonb, '[
   {"transaction_date":"2026-04-01","description":"โอนไป KBank","transaction_type":"EXPENSE","amount":"300"}]'::jsonb);
  select count(*) into n from public.merchants where id = ma and merchant_name = 'ออมเงิน KBank';
  r := r || 'rename_kept=' || n || '(1);';
  select count(*) into n from public.transactions where merchant_id = ma;
  r := r || 'rename_matches_new=' || n || '(3);';
  begin
    update public.merchants set normalized_name = 'x' where id = ma;
    r := r || 'key_edit=allowed(blocked);';
  exception when insufficient_privilege then r := r || 'key_edit=blocked(blocked);'; end;
  begin
    update public.merchants set merchant_name = '  ' where id = ma;
    r := r || 'blank_name=allowed(blocked);';
  exception when check_violation then r := r || 'blank_name=blocked(blocked);'; end;

  -- Cross-user isolation.
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  select count(*) into n from public.savings_accounts where id = acc;
  r := r || 'other_user_sees=' || n || '(0);';
  begin
    insert into public.savings_balances (user_id, account_id, as_of, balance) values (ub, acc, '2030-01-01', 1);
    r := r || 'foreign_account=allowed(blocked);';
  exception when foreign_key_violation then r := r || 'foreign_account=blocked(blocked);'; end;

  raise exception 'RESULT %', r;
end $$;
