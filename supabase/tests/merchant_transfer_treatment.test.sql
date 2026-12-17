-- Rollback-only test: merchant -> own-account transfer treatment, auto-linking on import, and
-- "mark as completed" for TRANSFER. Creates throw-away users and ALWAYS ends with an exception, so
-- nothing is persisted. Success: ERROR  RESULT <flags>, each flag equal to the value in parentheses.
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  tt uuid; tp uuid; ma uuid; mb uuid; mo uuid; tb uuid;
  r text := ''; n int; s text; v numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ua||'@t.test'),
    (ub, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', ub||'@t.test');

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"h1"}'::jsonb, '[
   {"transaction_date":"2026-03-01","description":"โอนไป Savings","transaction_type":"EXPENSE","amount":"500"},
   {"transaction_date":"2026-03-02","description":"โอนไป Savings","transaction_type":"EXPENSE","amount":"700"},
   {"transaction_date":"2026-03-03","description":"Coffee","transaction_type":"EXPENSE","amount":"60"},
   {"transaction_date":"2026-03-03","description":"Coffee","transaction_type":"EXPENSE","amount":"70"}]'::jsonb);
  select id into ma from public.merchants where user_id = ua and normalized_name like '%savings%';
  select id into mo from public.merchants where user_id = ua and normalized_name = 'coffee';
  r := r || 'merchants=' || (ma is not null and mo is not null) || '(true);';

  insert into public.treatments (user_id, kind, title) values (ua, 'TRANSFER', 'To savings') returning id into tt;
  insert into public.treatments (user_id, kind, title) values (ua, 'PASS_THROUGH', 'Tuition') returning id into tp;

  begin
    perform public.set_merchant_treatment(ma, tp, false);
    r := r || 'pass_through_on_merchant=allowed(blocked);';
  exception when check_violation then r := r || 'pass_through_on_merchant=blocked(blocked);'; end;

  n := public.set_merchant_treatment(ma, tt, false);
  select count(*) into n from public.transaction_allocations; r := r || 'no_apply_existing=' || n || '(0);';
  n := public.set_merchant_treatment(ma, tt, true);
  r := r || 'applied=' || n || '(2);';
  n := public.apply_merchant_treatments(null, ma);
  r := r || 'idempotent=' || n || '(0);';
  select sum(x.personal_amount) into v from public.transaction_report x join public.transactions t on t.id = x.id where t.description = 'โอนไป Savings' and not x.is_allocation;
  r := r || 'linked_personal_amount=' || coalesce(v, -1) || '(0);';
  select sum(x.personal_amount) into v from public.transaction_report x join public.transactions t on t.id = x.id where t.description = 'Coffee' and not x.is_allocation;
  r := r || 'other_untouched=' || v || '(130);';

  select status into s from public.treatment_summaries where id = tt;
  r := r || 'status_one_sided=' || s || '(PENDING);';
  update public.treatments set is_acknowledged = true where id = tt;
  select status into s from public.treatment_summaries where id = tt;
  r := r || 'status_acknowledged=' || s || '(COMPLETED);';
  update public.treatments set is_acknowledged = false where id = tt;
  select status into s from public.treatment_summaries where id = tt;
  r := r || 'status_reopened=' || s || '(PENDING);';
  begin
    update public.treatments set is_acknowledged = true where id = tp;
    r := r || 'ack_pass_through=allowed(blocked);';
  exception when check_violation then r := r || 'ack_pass_through=blocked(blocked);'; end;
  select status into s from public.treatment_summaries where id = tp;
  r := r || 'ack_needs_allocations=' || s || '(PENDING);';

  -- A later import is linked automatically; manual choices are never overridden.
  perform public.import_statement('{"file_hash":"h2"}'::jsonb, '[
   {"transaction_date":"2026-04-01","description":"โอนไป Savings","transaction_type":"EXPENSE","amount":"900"},
   {"transaction_date":"2026-04-02","description":"Coffee","transaction_type":"EXPENSE","amount":"50"}]'::jsonb);
  select count(*) into n from public.transaction_allocations a join public.transactions t on t.id = a.transaction_id
    where t.import_id is not null and t.transaction_date = '2026-04-01' and a.treatment_id = tt;
  r := r || 'import_autolinked=' || n || '(1);';
  select count(*) into n from public.transaction_allocations a join public.transactions t on t.id = a.transaction_id
    where t.transaction_date = '2026-04-02';
  r := r || 'import_other_untouched=' || n || '(0);';
  select paid_total into v from public.treatment_summaries where id = tt;
  r := r || 'paid_total=' || v || '(2100);';

  -- Cancelled treatments are not linked to, and cannot be newly assigned.
  perform public.set_treatment_cancelled(tt, true);
  perform public.import_statement('{"file_hash":"h3"}'::jsonb, '[
   {"transaction_date":"2026-05-01","description":"โอนไป Savings","transaction_type":"EXPENSE","amount":"100"}]'::jsonb);
  select count(*) into n from public.transaction_allocations a join public.transactions t on t.id = a.transaction_id
    where t.transaction_date = '2026-05-01';
  r := r || 'cancelled_not_linked=' || n || '(0);';
  begin
    perform public.set_merchant_treatment(mo, tt, false);
    r := r || 'cancelled_on_merchant=allowed(blocked);';
  exception when check_violation then r := r || 'cancelled_on_merchant=blocked(blocked);'; end;
  perform public.set_treatment_cancelled(tt, false);

  -- Clearing never unlinks; deleting the pointer leaves allocations intact.
  perform public.set_merchant_treatment(ma, null, true);
  select count(*) into n from public.transaction_allocations where treatment_id = tt;
  r := r || 'clear_keeps_allocations=' || n || '(3);';

  -- Another user cannot point a merchant at A's treatment.
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  perform public.import_statement('{"file_hash":"hb"}'::jsonb, '[
   {"transaction_date":"2026-03-01","description":"B xfer","transaction_type":"EXPENSE","amount":"10"},
   {"transaction_date":"2026-03-02","description":"B xfer","transaction_type":"EXPENSE","amount":"20"}]'::jsonb);
  select id into mb from public.merchants where user_id = ub;
  begin
    perform public.set_merchant_treatment(mb, tt, true);
    r := r || 'b_uses_a_treatment=allowed(blocked);';
  exception when check_violation or foreign_key_violation then r := r || 'b_uses_a_treatment=blocked(blocked);'; end;
  select count(*) into n from public.treatment_summaries; r := r || 'b_sees_summaries=' || n || '(0);';

  raise exception 'RESULT %', r;
end $$;
