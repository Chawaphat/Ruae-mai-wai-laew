-- Rollback-only behaviour test for merchants / auto categorization / RLS.
-- Run in the SQL editor or via MCP execute_sql. It creates two throw-away users, exercises the
-- RPCs as `authenticated`, and ALWAYS ends with an exception so nothing is persisted.
-- Success looks like: ERROR  RESULT <flags>  — every flag must read as annotated below.
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  catfood uuid; catshop uuid; catinc uuid;
  imp2 uuid; imp3 uuid;
  m uuid; r text := ''; n int; c uuid; ac boolean; cnt int;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ua||'@t.test'),
    (ub, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ub||'@t.test');
  select id into catfood from public.categories where user_id=ua and type='EXPENSE' and name='Food';
  select id into catshop from public.categories where user_id=ua and type='EXPENSE' and name='Shopping';
  select id into catinc from public.categories where user_id=ua and type='INCOME' limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);

  -- single / recurring / variants / different type
  perform public.import_statement('{"file_hash":"h1"}'::jsonb, '[
   {"transaction_date":"2026-01-01","description":"Solo Shop","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-01-02","description":"7-ELEVEN  Branch 1","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-01-03","description":"  7-eleven branch 1 ","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-01-04","description":"7-ELEVEN BRANCH 2","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-01-05","description":"7-11","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-01-06","description":"7-11","transaction_type":"INCOME","amount":"10"}]'::jsonb);
  select count(*) into n from public.merchant_summaries;
  r := r || 'listed=' || n || '(1);';
  select id, auto_categorize, transaction_count into m, ac, cnt from public.merchant_summaries;
  r := r || 'auto_default=' || ac || '(false) count=' || cnt || '(2);';

  -- Auto OFF with a category: not applied; merchant-only change keeps history untouched
  perform public.update_merchant_category(m, catfood, false);
  imp2 := public.import_statement('{"file_hash":"h2"}'::jsonb, '[
   {"transaction_date":"2026-02-01","description":"7-ELEVEN BRANCH 1","transaction_type":"EXPENSE","amount":"5"}]'::jsonb);
  select count(*) into n from public.transactions where import_id=imp2 and category_id is null and merchant_id=m;
  r := r || 'autoOFF_uncategorized=' || n || '(1);';
  select count(*) into n from public.transactions where merchant_id=m and category_id is not null;
  r := r || 'history_changed=' || n || '(0);';

  -- Auto ON: applied; manual choice kept
  update public.merchants set auto_categorize = true where id = m;
  imp3 := public.import_statement('{"file_hash":"h3"}'::jsonb, format('[
   {"transaction_date":"2026-03-01","description":"7-eleven branch 1","transaction_type":"EXPENSE","amount":"5"},
   {"transaction_date":"2026-03-02","description":"7-eleven branch 1","transaction_type":"EXPENSE","amount":"6","category_id":"%s"}]', catshop)::jsonb);
  select count(*) into n from public.transactions where import_id=imp3 and category_id=catfood;
  r := r || 'autoON_applied=' || n || '(1);';
  select count(*) into n from public.transactions where import_id=imp3 and category_id=catshop;
  r := r || 'manual_kept=' || n || '(1);';

  -- Bulk update touches only this merchant
  select count(*) into n from public.transactions where merchant_id=m;
  cnt := public.update_merchant_category(m, catshop, true);
  r := r || 'bulk=' || cnt || '/' || n || '(equal);';
  select count(*) into n from public.transactions where category_id=catshop and merchant_id is distinct from m;
  r := r || 'others_touched=' || n || '(0);';

  begin
    perform public.update_merchant_category(m, catinc, false);
    r := r || 'type_mismatch=ALLOWED(BAD);';
  exception when foreign_key_violation then r := r || 'type_mismatch=blocked;'; end;

  -- Deleting a category: merchant loses category and auto, transactions become uncategorized
  delete from public.categories where id = catshop;
  select category_id, auto_categorize into c, ac from public.merchants where id = m;
  r := r || 'after_cat_delete cat_null=' || (c is null) || ' auto=' || ac || '(false);';
  select count(*) into n from public.transactions where merchant_id=m and category_id is not null;
  r := r || 'txn_with_cat=' || n || '(0);';

  -- Editing a description unlinks that transaction
  update public.transactions set description='Other' where id=(select id from public.transactions where merchant_id=m limit 1);
  select count(*) into n from public.transactions where merchant_id=m;
  r := r || 'linked_after_edit=' || n || '(3 of 4);';

  -- Duplicate statement
  begin
    perform public.import_statement('{"file_hash":"h1"}'::jsonb, '[{"transaction_date":"2026-01-01","description":"x","transaction_type":"EXPENSE","amount":"1"}]'::jsonb);
    r := r || 'dup=ALLOWED(BAD);';
  exception when unique_violation then r := r || 'dup=blocked;'; end;

  -- Another user sees/changes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  select count(*) into n from public.merchants; r := r || 'B_merchants=' || n || '(0);';
  select count(*) into n from public.merchant_summaries; r := r || 'B_summaries=' || n || '(0);';
  select count(*) into n from public.transactions; r := r || 'B_txn=' || n || '(0);';
  update public.merchants set category_id = null where id = m; get diagnostics n = row_count;
  r := r || 'B_update_rows=' || n || '(0);';
  begin
    perform public.update_merchant_category(m, null, true); r := r || 'B_rpc=ALLOWED(BAD);';
  exception when sqlstate 'P0002' then r := r || 'B_rpc=not_found;'; end;
  begin
    insert into public.merchants(user_id, transaction_type, merchant_name, normalized_name, representative_description) values (ua,'EXPENSE','x','x','x');
    r := r || 'B_insert_as_A=ALLOWED(BAD);';
  exception when insufficient_privilege then r := r || 'B_insert_as_A=blocked;'; end;

  reset role; set local role anon;
  begin
    perform public.refresh_merchants(null); r := r || 'anon=ALLOWED(BAD);';
  exception when insufficient_privilege then r := r || 'anon=denied;'; end;

  raise exception 'RESULT %', r;
end $$;
