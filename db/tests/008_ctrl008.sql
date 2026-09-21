\set ON_ERROR_STOP on
\set VERBOSITY verbose
BEGIN;
\ir ctrl004_helpers.sql
CREATE FUNCTION pg_temp.ctrl008_snapshot() RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'requests',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY terminal_request_id),'[]') FROM build_execution.terminal_requests t),
    'revocations',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY terminal_request_id),'[]') FROM build_execution.terminal_revocations t),
    'records',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY terminal_record_id),'[]') FROM build_execution.terminal_records t),
    'events',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY terminal_request_id,sequence),'[]') FROM build_execution.terminal_events t),
    'outbox',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY outbox_id),'[]') FROM build_execution.terminal_shutdown_outbox t))::text,'UTF8')),'hex')
$$;
CREATE FUNCTION pg_temp.expect_ctrl008_failure(p_sql text,p_fragment text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE before_sha text; message text; BEGIN before_sha:=pg_temp.ctrl008_snapshot();
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF position(p_fragment IN message)=0 THEN RAISE EXCEPTION 'unexpected error: %',message; END IF;
    IF before_sha<>pg_temp.ctrl008_snapshot() THEN RAISE EXCEPTION 'failed callback left partial terminal state'; END IF; RETURN;
  END; RAISE EXCEPTION 'expected CTRL008 failure'; END $$;

-- Closed enum, exact evidence map, privacy shape, stale epoch, and caller truth are enforced by source/runtime APIs.
SELECT pg_temp.assert_true((SELECT enum_range(NULL::build_execution.ctrl008_terminal_mode)::text=
  '{REVOKE_NEW_WORK,DRAIN_AND_SEAL,EMERGENCY_HOLD}'),'terminal modes are exact closed set');
SELECT pg_temp.assert_true(build_execution.ctrl008_evidence_valid(
  build_execution.ctrl008_accepted_pass_evidence()),
  'repository-derived seven-control PASS evidence accepted');
SELECT pg_temp.assert_true(NOT build_execution.ctrl008_evidence_valid(
  (SELECT jsonb_object_agg(format('CTRL-%s',lpad(n::text,3,'0')),
    jsonb_build_object('verdict','PASS','evidence_sha256',repeat(to_hex(n),64))) FROM generate_series(1,7)n)),
  'caller-shaped seven-control PASS evidence rejected');
SELECT pg_temp.assert_true(NOT build_execution.ctrl008_evidence_valid('{"CTRL-001":{"verdict":"PASS","evidence_sha256":"bad"}}'),
  'incomplete caller PASS assertion rejected');
SELECT pg_temp.assert_true(build_execution.ctrl008_caller_payload_safe(
  '{"opaque_id":"CONTROL-ALPHA-001","nested":{"state":"HELD","digest":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}}'),
  'bounded synthetic opaque control metadata accepted');
SELECT pg_temp.assert_true(NOT build_execution.ctrl008_caller_payload_safe(
  '{"nested":{"customer_profile":"OPAQUE-CONTROL-001"}}'),
  'forbidden nested caller key rejected');
SELECT pg_temp.assert_true(NOT build_execution.ctrl008_caller_payload_safe(
  '{"nested":{"opaque":"provider-secret@example.invalid"}}'),
  'forbidden nested caller value rejected');
SELECT pg_temp.assert_true(NOT build_execution.ctrl008_caller_payload_safe(
  (WITH RECURSIVE nested(depth,payload) AS (
    SELECT 0,'{}'::jsonb
    UNION ALL
    SELECT depth+1,jsonb_build_object('opaque',payload) FROM nested WHERE depth<18
  ) SELECT payload FROM nested WHERE depth=18)),
  'caller JSON deeper than 16 levels rejected');
SELECT pg_temp.assert_true(NOT build_execution.ctrl008_caller_payload_safe(
  jsonb_build_object('opaque_padding',repeat('z',16384))),
  'caller JSON over 16 KiB rejected independently of depth');

-- Admission fences are installed on every in-scope admission table and predecessor rows remain immutable.
SELECT pg_temp.assert_true((SELECT count(*)=5 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  WHERE t.tgname='ctrl008_terminal_fence' AND NOT t.tgisinternal),'five admission fences installed');
\ir ctrl008_catalog_readback.sql
ROLLBACK;
SELECT 'ctrl008-integration-sql-ok';
