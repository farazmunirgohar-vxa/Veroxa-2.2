\set ON_ERROR_STOP on
\ir ctrl004_helpers.sql
DO $$ BEGIN
  IF (SELECT count(*) FROM build_execution.terminal_records)<>1
    OR (SELECT count(*) FROM build_execution.terminal_revocations)<>1
    OR (SELECT count(*) FROM build_execution.terminal_shutdown_outbox)<>1
    OR (SELECT count(*) FROM build_execution.terminal_events)<>4 THEN
    RAISE EXCEPTION 'concurrent identical callbacks did not leave one terminal result';
  END IF;
  IF NOT EXISTS(SELECT FROM build_execution.terminal_records WHERE terminal_state='SEALED'
      AND live_lease_count+unresolved_action_count+incomplete_execution_count+
      unconsumed_successor_count+open_recovery_count+retry_incident_count+unknown_resource_count=0) THEN
    RAISE EXCEPTION 'clean seal does not prove zero pending work';
  END IF;
  IF NOT EXISTS(SELECT FROM build_control.coordinator_authority_revocations
      WHERE authorization_record_id='TEST-AUTH-CTRL008-A' AND authorization_version=1 AND task_id='CTRL-008')
    OR NOT EXISTS(SELECT FROM build_action.revocations WHERE authorization_id='AUTH-CTRL008-001') THEN
    RAISE EXCEPTION 'accepted predecessor revocations are missing';
  END IF;
END $$;

-- The shared catalog readback is intentionally fixture-free.  Prove the
-- positive CTRL-008 wave mapping only here, after terminal setup and contender
-- execution have created the accepted fixture.  Each direct view invoker must
-- observe exactly one task row and that one row must carry the exact mapping.
SET ROLE veroxa_terminal_guardian;
DO $$
DECLARE ctrl008_task_mapping_count bigint; ctrl008_exact_mapping_count bigint;
BEGIN
  SELECT count(*),count(*) FILTER (WHERE
      s.program_id IS NOT DISTINCT FROM 'VEROXA-2.2'
      AND s.coordinator_program_id IS NOT DISTINCT FROM 'PROGRAM-A'
      AND s.gate_id IS NOT DISTINCT FROM 'GATE-001'
      AND s.task_id IS NOT DISTINCT FROM 'CTRL-008')
    INTO ctrl008_task_mapping_count,ctrl008_exact_mapping_count
    FROM build_control.ctrl008_wave_source s WHERE s.task_id='CTRL-008';
  IF ctrl008_task_mapping_count IS DISTINCT FROM 1
    OR ctrl008_exact_mapping_count IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'terminal guardian must observe exactly one exact CTRL008 wave mapping';
  END IF;
END $$;
RESET ROLE;
DO $ctrl008_role_reset$
BEGIN
  IF current_user IS DISTINCT FROM session_user
    OR current_user IN ('veroxa_terminal_guardian','veroxa_execution_guardian') THEN
    RAISE EXCEPTION 'terminal guardian wave readback did not restore the session role';
  END IF;
END $ctrl008_role_reset$;
SET ROLE veroxa_execution_guardian;
DO $$
DECLARE ctrl008_task_mapping_count bigint; ctrl008_exact_mapping_count bigint;
BEGIN
  SELECT count(*),count(*) FILTER (WHERE
      s.program_id IS NOT DISTINCT FROM 'VEROXA-2.2'
      AND s.coordinator_program_id IS NOT DISTINCT FROM 'PROGRAM-A'
      AND s.gate_id IS NOT DISTINCT FROM 'GATE-001'
      AND s.task_id IS NOT DISTINCT FROM 'CTRL-008')
    INTO ctrl008_task_mapping_count,ctrl008_exact_mapping_count
    FROM build_control.ctrl008_wave_source s WHERE s.task_id='CTRL-008';
  IF ctrl008_task_mapping_count IS DISTINCT FROM 1
    OR ctrl008_exact_mapping_count IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'execution guardian must observe exactly one exact CTRL008 wave mapping';
  END IF;
END $$;
RESET ROLE;
DO $ctrl008_role_reset$
BEGIN
  IF current_user IS DISTINCT FROM session_user
    OR current_user IN ('veroxa_terminal_guardian','veroxa_execution_guardian') THEN
    RAISE EXCEPTION 'execution guardian wave readback did not restore the session role';
  END IF;
END $ctrl008_role_reset$;

-- Post-seal stale writers exercise every fenced admission table.  Each real
-- INSERT reaches the installed trigger, must receive the terminal denial, and
-- must leave all five target tables byte-for-byte/count unchanged.  The one
-- temporary authorized guard-policy setup exists only inside a rolled-back
-- savepoint so the real incident trigger can resolve the sealed lease scope.
CREATE FUNCTION pg_temp.ctrl008_fenced_counts() RETURNS jsonb LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'leases',(SELECT count(*) FROM build_control.coordinator_leases),
    'decisions',(SELECT count(*) FROM build_action.decisions),
    'attempts',(SELECT count(*) FROM build_execution.execution_attempts),
    'recoveries',(SELECT count(*) FROM build_execution.recovery_cases),
    'incidents',(SELECT count(*) FROM build_execution.guard_incidents))
$$;
CREATE FUNCTION pg_temp.ctrl008_expect_stale_writer(p_name text,p_sql text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE before_state jsonb; message text;
BEGIN
  before_state:=pg_temp.ctrl008_fenced_counts();
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'stale writer unexpectedly admitted: %',p_name;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF message<>'terminal revocation denies new same-wave or same-epoch work' THEN RAISE; END IF;
  END;
  IF before_state IS DISTINCT FROM pg_temp.ctrl008_fenced_counts() THEN
    RAISE EXCEPTION 'stale writer left durable mutation: %',p_name; END IF;
END $$;
SELECT lease_id ctrl008_sealed_lease_id FROM build_control.ctrl008_wave_source
  WHERE authorization_record_id='TEST-AUTH-CTRL008-A' AND task_id='CTRL-008' LIMIT 1 \gset
SELECT pg_temp.ctrl008_expect_stale_writer('coordinator lease',$sql$
  INSERT INTO build_control.coordinator_leases
  SELECT (jsonb_populate_record(NULL::build_control.coordinator_leases,jsonb_build_object(
    'lease_id','COORD-LEASE-'||repeat('9',64),'program_id','PROGRAM-A','wave_id','WAVE-G1-001',
    'control_epoch',1,'task_id','CTRL-008'))).*
$sql$);
SELECT pg_temp.ctrl008_expect_stale_writer('action decision',format($sql$
  INSERT INTO build_action.decisions
  SELECT (jsonb_populate_record(NULL::build_action.decisions,jsonb_build_object(
    'request_id','REQUEST-CTRL008-STALE','request',jsonb_build_object(
      'coordinator',jsonb_build_object('lease_id',%L))))).*
$sql$,:'ctrl008_sealed_lease_id'));
SELECT pg_temp.ctrl008_expect_stale_writer('execution attempt',format($sql$
  INSERT INTO build_execution.execution_attempts
  SELECT (jsonb_populate_record(NULL::build_execution.execution_attempts,jsonb_build_object(
    'execution_attempt_id','EXECUTION-ATTEMPT-CTRL008-STALE','wave_id','WAVE-G1-001',
    'control_epoch',1,'coordinator_lease_id',%L))).*
$sql$,:'ctrl008_sealed_lease_id'));
SELECT pg_temp.ctrl008_expect_stale_writer('recovery case',format($sql$
  INSERT INTO build_execution.recovery_cases
  SELECT (jsonb_populate_record(NULL::build_execution.recovery_cases,jsonb_build_object(
    'recovery_case_id','RECOVERY-CASE-CTRL008-STALE','prior_lease_id',%L))).*
$sql$,:'ctrl008_sealed_lease_id'));
SELECT count(*) ctrl008_guard_policy_count_before FROM build_execution.guard_policies \gset
BEGIN;
SAVEPOINT ctrl008_guard_stale_fixture;
INSERT INTO build_execution.guard_policies(
  policy_id,project_id,task_id,task_version,attempt_id,lease_id,runtime_generation,
  fence_token,lock_set_sha256,worker_principal_id,successor_task_id,
  successor_task_version,planned_successor_head_sha256,handoff_outbox_id,
  capacity_revision_id,capacity_units,heartbeat_expected_seconds,
  heartbeat_missing_seconds,successor_start_seconds,recovery_seconds,
  no_progress_seconds,source_evidence_sha256,idempotency_key,request_sha256)
VALUES(
  'GUARD-POLICY-'||repeat('9',64),'VEROXA-2.2','CTRL-008',1,
  'ATTEMPT-CTRL008-TERMINAL',:'ctrl008_sealed_lease_id',1,1,repeat('0',64),
  'PRINCIPAL-CTRL008-STALE','CTRL-008',1,repeat('1',64),'NONE',
  'CAPACITY-REVISION-'||repeat('2',64),1,60,180,60,300,1800,repeat('3',64),
  'guard-policy:ctrl008-stale',repeat('9',64));
SELECT pg_temp.assert_true((SELECT count(*) FROM build_execution.guard_policies
    WHERE policy_id='GUARD-POLICY-'||repeat('9',64))=1,
  'stale guard-policy fixture must insert exactly one self-contained row');
SET ROLE veroxa_terminal_guardian;
SELECT pg_temp.assert_true(build_execution.ctrl008_guard_policy_terminal_denied(
    'GUARD-POLICY-'||repeat('9',64)),
  'terminal guardian owner-backed Boolean must observe the sealed guard-policy scope');
SELECT pg_temp.assert_true(NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),
  'terminal guardian must retain no raw guard-policy visibility');
RESET ROLE;
SELECT pg_temp.ctrl008_expect_stale_writer('guard incident',$sql$
  INSERT INTO build_execution.guard_incidents
  SELECT (jsonb_populate_record(NULL::build_execution.guard_incidents,jsonb_build_object(
    'incident_id','GUARD-INCIDENT-'||repeat('9',64),'policy_id','GUARD-POLICY-'||repeat('9',64)))).*
$sql$);
ROLLBACK TO SAVEPOINT ctrl008_guard_stale_fixture;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_execution.guard_policies)
    =:'ctrl008_guard_policy_count_before'::bigint,
  'stale guard-policy fixture rollback must leave no durable mutation');
COMMIT;
SELECT 'ctrl008-stale-writers-ok all-five';

-- Caller privacy applies before callback lookup or durable mutation too.  A
-- recomputed self-digest cannot smuggle forbidden text through a callback.
CREATE FUNCTION pg_temp.ctrl008_terminal_durable_counts() RETURNS jsonb LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'requests',(SELECT count(*) FROM build_execution.terminal_requests),
    'revocations',(SELECT count(*) FROM build_execution.terminal_revocations),
    'records',(SELECT count(*) FROM build_execution.terminal_records),
    'events',(SELECT count(*) FROM build_execution.terminal_events),
    'outbox',(SELECT count(*) FROM build_execution.terminal_shutdown_outbox),
    'receipts',(SELECT count(*) FROM build_execution.terminal_shutdown_receipts))
$$;
CREATE FUNCTION pg_temp.ctrl008_verify_expect_api(p_sql text,p_expected text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $probe$
DECLARE message text;
BEGIN
  IF current_user<>session_user
    OR session_user NOT IN ('ctrl004_test_issuer','ctrl004_test_attestor')
    OR (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) THEN
    RAISE EXCEPTION 'verification API probe is not running as exact restricted principal';
  END IF;
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'negative verification API probe unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF position(p_expected IN message)=0 THEN RAISE; END IF;
  END;
END $probe$;
CREATE FUNCTION pg_temp.ctrl008_verify_case(p_role text,p_sql text,p_expected text,p_label text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER AS $case$
DECLARE before_state jsonb:=pg_temp.ctrl008_terminal_durable_counts();
BEGIN
  IF p_role NOT IN ('ctrl004_test_issuer','ctrl004_test_attestor') THEN
    RAISE EXCEPTION 'unexpected verification principal';
  END IF;
  RETURN format(
    'SET SESSION AUTHORIZATION %I; SELECT pg_temp.ctrl008_verify_expect_api(%L,%L); RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(pg_temp.ctrl008_terminal_durable_counts()=%L::jsonb,%L);',
    p_role,p_sql,p_expected,before_state,p_label);
END $case$;
CREATE FUNCTION pg_temp.ctrl008_expect_forbidden_callback(p_request text,p jsonb,p_label text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER AS $forbidden_callback$
BEGIN
  p:=jsonb_set(p,'{request_sha256}',to_jsonb(build_execution.sha256_json(p-'request_sha256')));
  RETURN pg_temp.ctrl008_verify_case('ctrl004_test_issuer',
    format('SELECT build_execution.apply_terminal_control(%L,%L::jsonb)',p_request,p),
    'terminal caller payload contains forbidden data',
    'forbidden callback left durable mutation: '||p_label);
END $forbidden_callback$;
CREATE FUNCTION pg_temp.ctrl008_existing_callback(p_request text) RETURNS jsonb LANGUAGE sql
SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('terminal_request_id',r.terminal_request_id,'request_sha256','PENDING',
    'final_evidence_manifest_sha256',r.final_evidence_manifest_sha256,
    'current_state_invalidation_sha256',r.current_state_invalidation_sha256,
    'lock_release_disposition_sha256',r.lock_release_disposition_sha256,
    'terminal_projection_sha256',r.terminal_projection_sha256,
    'retry_condition_sha256',r.retry_condition_sha256,'test_crash_at','NONE')
  FROM build_execution.terminal_records r WHERE r.terminal_request_id=p_request
$$;
SELECT r.terminal_request_id ctrl008_recorded_request_id FROM build_execution.terminal_records r LIMIT 1 \gset
SELECT pg_temp.ctrl008_expect_forbidden_callback(:'ctrl008_recorded_request_id',
  jsonb_set(pg_temp.ctrl008_existing_callback(:'ctrl008_recorded_request_id'),
    '{test_crash_at}',to_jsonb('CUSTOMER'::text)),'callback-value') \gexec
SELECT pg_temp.ctrl008_expect_forbidden_callback('TERMINAL-REQUEST-PROVIDER',
  pg_temp.ctrl008_existing_callback(:'ctrl008_recorded_request_id'),'callback-identifier') \gexec

-- Exact replay means every governed callback field participates in the one
-- canonical callback digest.  A caller may recompute its self-hash, but that
-- produces a conflicting callback identity rather than replay=true.
CREATE FUNCTION pg_temp.ctrl008_expect_changed_callback(p_field text,p_value text) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog AS $changed_callback$
DECLARE r build_execution.terminal_records; p jsonb;
BEGIN
  SELECT * INTO r FROM build_execution.terminal_records LIMIT 1;
  p:=jsonb_build_object('terminal_request_id',r.terminal_request_id,'request_sha256','PENDING',
    'final_evidence_manifest_sha256',r.final_evidence_manifest_sha256,
    'current_state_invalidation_sha256',r.current_state_invalidation_sha256,
    'lock_release_disposition_sha256',r.lock_release_disposition_sha256,
    'terminal_projection_sha256',r.terminal_projection_sha256,
    'retry_condition_sha256',r.retry_condition_sha256,'test_crash_at','NONE');
  p:=jsonb_set(p,ARRAY[p_field],to_jsonb(p_value));
  p:=jsonb_set(p,'{request_sha256}',to_jsonb(build_execution.sha256_json(p-'request_sha256')));
  RETURN pg_temp.ctrl008_verify_case('ctrl004_test_issuer',
    format('SELECT build_execution.apply_terminal_control(%L,%L::jsonb)',r.terminal_request_id,p),
    'changed terminal callback replay','changed callback left durable mutation: '||p_field);
END $changed_callback$;
SELECT pg_temp.ctrl008_expect_changed_callback('final_evidence_manifest_sha256',repeat('1',64)) \gexec
SELECT pg_temp.ctrl008_expect_changed_callback('current_state_invalidation_sha256',repeat('2',64)) \gexec
SELECT pg_temp.ctrl008_expect_changed_callback('lock_release_disposition_sha256',repeat('3',64)) \gexec
SELECT pg_temp.ctrl008_expect_changed_callback('terminal_projection_sha256',repeat('4',64)) \gexec
SELECT pg_temp.ctrl008_expect_changed_callback('retry_condition_sha256',repeat('5',64)) \gexec
SELECT pg_temp.ctrl008_expect_changed_callback('test_crash_at','AFTER_OUTBOX') \gexec
SELECT o.outbox_id,o.payload_sha256,
  build_execution.sha256_json(jsonb_build_object('outbox_id',o.outbox_id,
    'payload_sha256',o.payload_sha256,'receiver','PRINCIPAL-TEST-ATTESTOR')) receipt_sha256
FROM build_execution.terminal_shutdown_outbox o \gset
SELECT jsonb_build_object('outbox_id',:'outbox_id','receiver_principal_id','PRINCIPAL-TEST-ATTESTOR',
  'receipt_sha256',:'receipt_sha256','request_sha256','PENDING')::text receipt_request \gset
SELECT jsonb_set(:'receipt_request'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'receipt_request'::jsonb-'request_sha256')))::text receipt_request \gset
CREATE FUNCTION pg_temp.ctrl008_expect_forbidden_receipt(p jsonb) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER AS $forbidden_receipt$
BEGIN
  p:=jsonb_set(p,'{request_sha256}',to_jsonb(build_execution.sha256_json(p-'request_sha256')));
  RETURN pg_temp.ctrl008_verify_case('ctrl004_test_attestor',
    format('SELECT build_execution.record_terminal_shutdown_receipt(%L::jsonb)',p),
    'terminal caller payload contains forbidden data',
    'forbidden receipt left durable mutation');
END $forbidden_receipt$;
SELECT pg_temp.ctrl008_expect_forbidden_receipt(
  jsonb_set(:'receipt_request'::jsonb,'{receiver_principal_id}',to_jsonb('PRINCIPAL-CUSTOMER-001'::text))) \gexec
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_terminal_shutdown_receipt(:'receipt_request'::jsonb) recorded_receipt \gset
SELECT build_execution.record_terminal_shutdown_receipt(:'receipt_request'::jsonb) replayed_receipt \gset
RESET SESSION AUTHORIZATION;
SELECT (:'recorded_receipt'=:'receipt_sha256' AND :'replayed_receipt'=:'receipt_sha256'
  AND (SELECT count(*) FROM build_execution.terminal_shutdown_receipts)=1
  AND (SELECT count(*) FROM build_execution.terminal_events)=5) receipt_ok \gset
\if :receipt_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'exact terminal receipt/replay evidence mismatch'; END $$;
\endif
\ir ctrl008_catalog_readback.sql
SELECT 'ctrl008-terminal-verify-ok';
