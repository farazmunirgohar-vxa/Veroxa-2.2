\set ON_ERROR_STOP on
\set VERBOSITY verbose
\ir ctrl004_helpers.sql

-- Install an exact Gate-1 coordinator source for CTRL-008.  The predecessor
-- runtime fixtures intentionally exercise unrelated PROGRAM-ACTION-PROOF /
-- GATE-840 work and therefore cannot authenticate this terminal transition.
SELECT build_control.coordinator_dependency_sha256('CTRL-008') ctrl008_dependency_sha \gset
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_wave_policy(
  'PROGRAM-A','WAVE-G1-001',1,1,repeat('1',40),repeat('2',40),repeat('3',64),repeat('4',64));
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL008-TERMINAL','TEST-AUTH-CTRL008-A',1,'1.0.0',
  'PROGRAM-A','WAVE-G1-001',1,'CTRL-008',1,'A_COORDINATOR_MUTATION',
  repeat('1',40),repeat('2',40),repeat('3',64),:'ctrl008_dependency_sha',repeat('4',64),
  ARRAY['task:ctrl-008','file:terminal/ctrl008'],clock_timestamp()-interval '1 minute',
  clock_timestamp()+interval '8 minutes',480);
RESET ROLE;
CREATE FUNCTION pg_temp.ctrl008_install_coordinator() RETURNS text LANGUAGE plpgsql AS $$
DECLARE a build_control.coordinator_authority_admissions; lease_id_value text;
  fence_value bigint; acquired_value timestamptz:=clock_timestamp(); expires_value timestamptz;
  locks text[]:=build_control.canonical_lock_set(ARRAY['task:ctrl-008','file:terminal/ctrl008']);
BEGIN
  SELECT * INTO a FROM build_control.coordinator_authority_admissions
    WHERE admission_id='COORD-ADMISSION-CTRL008-TERMINAL';
  fence_value:=nextval('build_control.coordinator_fence_tokens');
  expires_value:=least(acquired_value+interval '6 minutes',a.expires_at);
  lease_id_value:='COORD-LEASE-'||encode(sha256(convert_to(
    'PROGRAM-A:WAVE-G1-001:CTRL-008:ATTEMPT-CTRL008-TERMINAL:'||fence_value::text,'UTF8')),'hex');
  INSERT INTO build_control.coordinator_leases(
    lease_id,leader_lease_id,resume_from_lease_id,program_id,wave_id,control_epoch,task_id,task_version,
    attempt_id,coordinator_id,runtime_generation,leader_fence_token,fence_token,admission_id,
    authorization_record_id,authorization_version,authorization_semantic_version,action_class,lock_set_sha256,
    acquisition_idempotency_key,acquisition_request_sha256,acquisition_kind,acquisition_behavior_sha256,
    acquired_at,initial_expires_at)
  VALUES(lease_id_value,NULL,NULL,'PROGRAM-A','WAVE-G1-001',1,'CTRL-008',1,
    'ATTEMPT-CTRL008-TERMINAL','COORDINATOR-CTRL008-TERMINAL',1,fence_value,fence_value,a.admission_id,
    a.authorization_record_id,a.authorization_version,a.authorization_semantic_version,a.action_class,a.lock_set_sha256,
    'coord-acquire:ctrl008-terminal',repeat('5',64),'leader',repeat('6',64),acquired_value,expires_value);
  INSERT INTO build_control.coordinator_lock_claims(lease_id,lock_identity,claimed_at)
    SELECT lease_id_value,claim,acquired_value FROM unnest(locks) claim;
  PERFORM build_control.coordinator_append_event(lease_id_value,'acquired',
    'coord-event:acquired:'||substr(lease_id_value,13),repeat('5',64),expires_value);
  RETURN lease_id_value;
END $$;
SELECT pg_temp.ctrl008_install_coordinator() ctrl008_coordinator_lease_id \gset

-- Create the positive action authority only through accepted CTRL-004.  Its
-- native PROGRAM-A/GATE-001 identity must match the authentic coordinator;
-- owner-facing VEROXA-2.2 remains a separate terminal-attestation identity.
CREATE FUNCTION pg_temp.ctrl008_action_grant(p_id text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('authorization_id',p_id,'version',1,'issuer_id','PRINCIPAL-TEST-ISSUER',
    'actor_id','PRINCIPAL-TEST-ACTOR','program_id',l.program_id,'gate_id','GATE-001','task_id',l.task_id,
    'task_version',l.task_version,'wave_id',l.wave_id,'control_epoch',l.control_epoch,'environment','disposable',
    'system','disposable-build-test','scope','fixture:ctrl008-terminal',
    'allowed_actions',jsonb_build_array('synthetic.inspect'),'excluded_actions','[]'::jsonb,'budget_limit',100,
    'valid_from',to_char(clock_timestamp()-interval '1 minute','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'expires_at',to_char(clock_timestamp()+interval '8 minutes','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'coordinator',jsonb_build_object('lease_id',l.lease_id,'attempt_id',l.attempt_id,
      'runtime_generation',l.runtime_generation,'leader_fence_token',l.leader_fence_token,'fence_token',l.fence_token,
      'authorization_id',l.authorization_record_id,'authorization_version',l.authorization_version,
      'action_class',l.action_class,'lock_set_sha256',l.lock_set_sha256,
      'source_commit',a.source_commit,'source_tree',a.source_tree),
    'rollback','cancel-reservation-no-external-effect')
  FROM build_control.coordinator_leases l JOIN build_control.coordinator_authority_admissions a USING(admission_id)
  WHERE l.admission_id='COORD-ADMISSION-CTRL008-TERMINAL'
    AND l.attempt_id='ATTEMPT-CTRL008-TERMINAL'
$$;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.ctrl008_action_grant('AUTH-CTRL008-001')) authentic_action_grant \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((:'authentic_action_grant'::jsonb->>'state')='recorded',
  'positive action authority must be issued by accepted CTRL004 API');
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-CTRL008-001',1,1,
  '{"security":true,"quality":true,"truth":true,"evidence":true}'::jsonb,repeat('7',64));
RESET SESSION AUTHORIZATION;

-- A second authority follows the same accepted issuance/condition APIs and is
-- then revoked through accepted CTRL-004.  The terminal guardian can observe
-- only the Boolean owner-backed result, never the protected revocation row.
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.ctrl008_action_grant('AUTH-CTRL008-REVOKED')) authentic_revoked_grant \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((:'authentic_revoked_grant'::jsonb->>'state')='recorded',
  'revocation fence fixture must use accepted action issuance');
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-CTRL008-REVOKED',1,1,
  '{"security":true,"quality":true,"truth":true,"evidence":true}'::jsonb,repeat('7',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.revoke_grant('AUTH-CTRL008-REVOKED',1,repeat('d',64));
RESET SESSION AUTHORIZATION;
SET ROLE veroxa_terminal_guardian;
SELECT pg_temp.assert_true(build_action.ctrl008_action_authority_revoked('AUTH-CTRL008-REVOKED'),
  'terminal guardian owner-backed Boolean must observe authentic action revocation');
SELECT pg_temp.assert_true(NOT has_any_column_privilege(current_user,'build_action.revocations','SELECT'),
  'terminal guardian must retain no raw action revocation visibility');
RESET ROLE;

CREATE FUNCTION pg_temp.ctrl008_evidence() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT build_execution.ctrl008_accepted_pass_evidence()
$$;
-- CTRL-008 then authenticates a separate terminal attestation over that exact
-- predecessor-issued grant. No positive authority row is table-inserted.
CREATE FUNCTION pg_temp.ctrl008_terminal_authority() RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE g build_action.grants; p jsonb;
BEGIN
  SELECT * INTO g FROM build_action.grants WHERE authorization_id='AUTH-CTRL008-001' AND version=1;
  p:=jsonb_build_object('terminal_authorization_id','TERMINAL-AUTH-'||repeat('6',64),
    'terminal_authorization_version',1,'program_id','VEROXA-2.2','gate_id','GATE-001',
    'wave_id',g.wave_id,'control_epoch',g.control_epoch,'requester_principal_id','PRINCIPAL-TEST-ISSUER',
    'coordinator_authorization_id',g.coordinator->>'authorization_id',
    'coordinator_authorization_version',(g.coordinator->>'authorization_version')::integer,
    'coordinator_task_id',g.task_id,'action_authorization_id',g.authorization_id,
    'action_authorization_version',g.version,'action_program_id',g.program_id,'action_gate_id',g.gate_id,
    'accepted_pass_evidence_sha256',build_execution.sha256_json(pg_temp.ctrl008_evidence()),
    'current_state_sha256',repeat('8',64),'lock_set_sha256',g.coordinator->>'lock_set_sha256',
    'valid_from',g.valid_from,'expires_at',g.expires_at,'compatibility_sha256','PENDING');
  RETURN jsonb_set(p,'{compatibility_sha256}',
    to_jsonb(build_execution.sha256_json(p-'compatibility_sha256')));
END $$;
CREATE FUNCTION pg_temp.ctrl008_expect_forbidden_authority(p_field text,p_value jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $$
DECLARE p jsonb; message text; before_count bigint;
BEGIN
  p:=jsonb_set(pg_temp.ctrl008_terminal_authority(),ARRAY[p_field],p_value);
  p:=jsonb_set(p,'{compatibility_sha256}',
    to_jsonb(build_execution.sha256_json(p-'compatibility_sha256')));
  SELECT count(*) INTO before_count FROM build_execution.terminal_authorities;
  BEGIN
    PERFORM build_execution.admit_terminal_authority(p);
    RAISE EXCEPTION 'forbidden terminal authority unexpectedly admitted: %',p_field;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF message<>'terminal caller payload contains forbidden data' THEN RAISE; END IF;
  END;
  IF before_count<>(SELECT count(*) FROM build_execution.terminal_authorities) THEN
    RAISE EXCEPTION 'forbidden terminal authority left durable state: %',p_field; END IF;
END $$;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT pg_temp.ctrl008_expect_forbidden_authority(field_name,to_jsonb(field_value))
FROM (VALUES
  ('terminal_authorization_id','AUTH-CUSTOMER-001'),
  ('program_id','CUSTOMER-PROGRAM'),
  ('gate_id','GATE-PROVIDER'),
  ('wave_id','WAVE-RESTAURANT-001'),
  ('requester_principal_id','PRINCIPAL-CAMPAIGN-001'),
  ('coordinator_authorization_id','COORD-CREDENTIAL-001'),
  ('coordinator_task_id','CTRL-SECRET'),
  ('action_authorization_id','AUTH-PASSWORD-001'),
  ('action_program_id','PROGRAM-PRODUCT-OS'),
  ('action_gate_id','GATE-ADDRESS'),
  ('valid_from','https://forbidden.invalid/authority'),
  ('expires_at','owner@example.invalid')) AS forbidden(field_name,field_value);
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.admit_terminal_authority(pg_temp.ctrl008_terminal_authority()) authentic_terminal_authority \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(:'authentic_terminal_authority'='TERMINAL-AUTH-'||repeat('6',64),
  'terminal authority must be admitted through authenticated CTRL008 API');

CREATE FUNCTION pg_temp.ctrl008_expect_authority_rejection(p_field text,p_value jsonb,p_fragment text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $$
DECLARE p jsonb; message text; before_count bigint;
BEGIN
  p:=jsonb_set(pg_temp.ctrl008_terminal_authority(),ARRAY[p_field],p_value);
  p:=jsonb_set(p,'{terminal_authorization_id}',to_jsonb(('TERMINAL-AUTH-'||
    encode(sha256(convert_to(p_field,'UTF8')),'hex'))::text));
  p:=jsonb_set(p,'{compatibility_sha256}',
    to_jsonb(build_execution.sha256_json(p-'compatibility_sha256')));
  SELECT count(*) INTO before_count FROM build_execution.terminal_authorities;
  BEGIN
    PERFORM build_execution.admit_terminal_authority(p);
    RAISE EXCEPTION 'mutated terminal authority unexpectedly admitted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF position(p_fragment IN message)=0 THEN RAISE; END IF;
  END;
  IF before_count<>(SELECT count(*) FROM build_execution.terminal_authorities) THEN
    RAISE EXCEPTION 'rejected terminal authority left durable state'; END IF;
END $$;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT pg_temp.ctrl008_expect_authority_rejection('action_program_id',to_jsonb('PROGRAM-MISMATCH'::text),
  'terminal authority is not bound to authentic predecessor authority');
SELECT pg_temp.ctrl008_expect_authority_rejection('action_gate_id',to_jsonb('GATE-840'::text),
  'terminal authority is not bound to authentic predecessor authority');
SELECT pg_temp.ctrl008_expect_authority_rejection('coordinator_authorization_id',to_jsonb('TEST-AUTH-CHANGED-A'::text),
  'terminal authority is not bound to authentic predecessor authority');
SELECT pg_temp.ctrl008_expect_authority_rejection('action_authorization_id',to_jsonb('AUTH-CTRL008-REVOKED'::text),
  'terminal authority is not bound to authentic predecessor authority');
RESET SESSION AUTHORIZATION;
CREATE FUNCTION pg_temp.ctrl008_bind_request(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN h:=build_execution.ctrl008_request_sha(p);
  RETURN jsonb_set(jsonb_set(p,'{request_sha256}',to_jsonb(h)),
    '{terminal_request_id}',to_jsonb('TERMINAL-REQUEST-'||h)); END $$;
CREATE FUNCTION pg_temp.ctrl008_request(p_mode text,p_suffix text,
  p_terminal_authority text DEFAULT ('TERMINAL-AUTH-'||repeat('6',64)),
  p_action_authority text DEFAULT 'AUTH-CTRL008-001') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.ctrl008_bind_request(jsonb_build_object(
    'terminal_request_id','PENDING','program_id','VEROXA-2.2','gate_id','GATE-001',
    'wave_id',g.wave_id,'control_epoch',g.control_epoch,'terminal_mode',p_mode,
    'requester_principal_id','PRINCIPAL-TEST-ISSUER','terminal_authorization_id',p_terminal_authority,
    'terminal_authorization_version',1,'coordinator_authorization_id',g.coordinator->>'authorization_id',
    'coordinator_authorization_version',(g.coordinator->>'authorization_version')::integer,'coordinator_task_id',g.task_id,
    'action_authorization_id',p_action_authority,'action_authorization_version',1,
    'accepted_pass_evidence',pg_temp.ctrl008_evidence(),
    'accepted_pass_evidence_sha256',build_execution.sha256_json(pg_temp.ctrl008_evidence()),
    'current_state_sha256',repeat('8',64),'lock_set_sha256',g.coordinator->>'lock_set_sha256',
    'disposition_sha256',repeat('9',64),'recovery_attempt_sha256',repeat('a',64),
    'faraz_action_code','NOTHING','resume_condition_sha256',repeat('b',64),
    'idempotency_key','terminal-request:'||encode(sha256(convert_to('ctrl008-'||p_suffix,'UTF8')),'hex'),
    'request_sha256','PENDING'))
  FROM build_action.grants g WHERE g.authorization_id=p_action_authority AND g.version=1
$$;
CREATE FUNCTION pg_temp.ctrl008_callback(p_request text,p_state text,p_crash text DEFAULT 'NONE') RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p jsonb; counts jsonb:=jsonb_build_object('live_lease_count',0,'unresolved_action_count',0,
  'incomplete_execution_count',0,'unconsumed_successor_count',0,'open_recovery_count',0,
  'retry_incident_count',0,'unknown_resource_count',0); projection text;
BEGIN
  projection:=build_execution.sha256_json(jsonb_build_object(
    'request_sha256',(SELECT request_sha256 FROM build_execution.terminal_requests WHERE terminal_request_id=p_request),
    'state',p_state,'counts',counts,'final_evidence_manifest_sha256',repeat('c',64),
    'current_state_invalidation_sha256',repeat('d',64),'lock_release_disposition_sha256',repeat('e',64),
    'retry_condition_sha256',repeat('f',64)));
  p:=jsonb_build_object('terminal_request_id',p_request,'request_sha256','PENDING',
    'final_evidence_manifest_sha256',repeat('c',64),'current_state_invalidation_sha256',repeat('d',64),
    'lock_release_disposition_sha256',repeat('e',64),'terminal_projection_sha256',projection,
    'retry_condition_sha256',repeat('f',64),'test_crash_at',p_crash);
  RETURN jsonb_set(p,'{request_sha256}',to_jsonb(build_execution.sha256_json(p-'request_sha256')));
END $$;

CREATE FUNCTION pg_temp.ctrl008_expect_forbidden_request(p jsonb,p_label text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $$
DECLARE message text; before_count bigint;
BEGIN
  SELECT count(*) INTO before_count FROM build_execution.terminal_requests;
  p:=pg_temp.ctrl008_bind_request(p);
  BEGIN
    PERFORM build_execution.admit_terminal_request(p);
    RAISE EXCEPTION 'forbidden terminal request unexpectedly admitted: %',p_label;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF message<>'terminal caller payload contains forbidden data' THEN RAISE; END IF;
  END;
  IF before_count<>(SELECT count(*) FROM build_execution.terminal_requests) THEN
    RAISE EXCEPTION 'forbidden terminal request left durable state: %',p_label; END IF;
END $$;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT pg_temp.ctrl008_expect_forbidden_request(
  jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy'),ARRAY[field_name],to_jsonb(field_value)),field_name)
FROM (VALUES
  ('program_id','CUSTOMER-PROGRAM'),
  ('gate_id','GATE-PROVIDER'),
  ('wave_id','WAVE-RESTAURANT-001'),
  ('terminal_mode','CAMPAIGN'),
  ('requester_principal_id','PRINCIPAL-CREDENTIAL-001'),
  ('terminal_authorization_id','AUTH-SECRET-001'),
  ('coordinator_authorization_id','COORD-PASSWORD-001'),
  ('coordinator_task_id','CTRL-PRODUCT-OS'),
  ('action_authorization_id','AUTH-ADDRESS-001'),
  ('faraz_action_code','PHONE'),
  ('idempotency_key','terminal-request:customer-profile')) AS forbidden(field_name,field_value);
SELECT pg_temp.ctrl008_expect_forbidden_request(
  jsonb_set(
    jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-nested-key'),
      '{accepted_pass_evidence,CTRL-001,customer_profile}',to_jsonb('OPAQUE-CONTROL-001'::text),true),
    '{accepted_pass_evidence_sha256}',
    to_jsonb(build_execution.sha256_json(jsonb_set(pg_temp.ctrl008_evidence(),
      '{CTRL-001,customer_profile}',to_jsonb('OPAQUE-CONTROL-001'::text),true)))),
  'nested-json-key');
SELECT pg_temp.ctrl008_expect_forbidden_request(
  jsonb_set(
    jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-nested-value'),
      '{accepted_pass_evidence,CTRL-001,evidence_sha256}',to_jsonb('provider-secret@example.invalid'::text)),
    '{accepted_pass_evidence_sha256}',
    to_jsonb(build_execution.sha256_json(jsonb_set(pg_temp.ctrl008_evidence(),
      '{CTRL-001,evidence_sha256}',to_jsonb('provider-secret@example.invalid'::text))))),
  'nested-json-value');
WITH RECURSIVE nested(depth,payload) AS (
  SELECT 0,'{}'::jsonb
  UNION ALL
  SELECT depth+1,jsonb_build_object('opaque',payload) FROM nested WHERE depth<18
)
SELECT pg_temp.ctrl008_expect_forbidden_request(
  pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-depth')||
    jsonb_build_object('opaque_nested',(SELECT payload FROM nested WHERE depth=18)),
  'nested-over-depth');
SELECT pg_temp.ctrl008_expect_forbidden_request(
  pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-size')||
    jsonb_build_object('opaque_padding',repeat('z',16384)),
  'over-16kib');
RESET SESSION AUTHORIZATION;

SELECT pg_temp.ctrl008_request('REVOKE_NEW_WORK','revoke')::text revoke_request \gset
SELECT pg_temp.ctrl008_request('EMERGENCY_HOLD','hold')::text hold_request \gset
SELECT pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain')::text drain_request \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.admit_terminal_request(:'revoke_request'::jsonb) revoke_request_id \gset
SELECT build_execution.admit_terminal_request(:'hold_request'::jsonb) hold_request_id \gset
SELECT build_execution.admit_terminal_request(:'drain_request'::jsonb) drain_request_id \gset
RESET SESSION AUTHORIZATION;

-- Recomputing the self-hash cannot turn any changed governed request field
-- into an exact replay.  All such same-key mutations conflict.
CREATE FUNCTION pg_temp.ctrl008_expect_changed_request(p_field text,p_value jsonb) RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $$
DECLARE p jsonb; message text; replay_id text; before_state jsonb; after_state jsonb;
BEGIN
  SELECT jsonb_build_object(
    'requests',(SELECT count(*) FROM build_execution.terminal_requests),
    'revocations',(SELECT count(*) FROM build_execution.terminal_revocations),
    'records',(SELECT count(*) FROM build_execution.terminal_records),
    'outbox',(SELECT count(*) FROM build_execution.terminal_shutdown_outbox)) INTO before_state;
  p:=pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain');
  p:=pg_temp.ctrl008_bind_request(jsonb_set(p,ARRAY[p_field],p_value));
  BEGIN
    replay_id:=build_execution.admit_terminal_request(p);
    RAISE EXCEPTION 'changed request unexpectedly replayed: % -> %',p_field,replay_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF message<>'changed terminal request replay' THEN RAISE; END IF;
  END;
  SELECT jsonb_build_object(
    'requests',(SELECT count(*) FROM build_execution.terminal_requests),
    'revocations',(SELECT count(*) FROM build_execution.terminal_revocations),
    'records',(SELECT count(*) FROM build_execution.terminal_records),
    'outbox',(SELECT count(*) FROM build_execution.terminal_shutdown_outbox)) INTO after_state;
  IF after_state IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'changed request replay left durable terminal/current-state/outbox mutation';
  END IF;
END $$;
CREATE FUNCTION pg_temp.ctrl008_expect_request_rejection(p jsonb,p_fragment text) RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $$
DECLARE message text; replay_id text; before_count bigint;
BEGIN
  SELECT count(*) INTO before_count FROM build_execution.terminal_requests;
  BEGIN
    replay_id:=build_execution.admit_terminal_request(p);
    RAISE EXCEPTION 'mutated request unexpectedly admitted: %',replay_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF position(p_fragment IN message)=0 THEN RAISE; END IF;
  END;
  IF before_count<>(SELECT count(*) FROM build_execution.terminal_requests) THEN
    RAISE EXCEPTION 'rejected terminal authority left a durable request';
  END IF;
END $$;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT pg_temp.ctrl008_expect_changed_request('wave_id',to_jsonb('WAVE-CHANGED-001'::text));
SELECT pg_temp.ctrl008_expect_changed_request('control_epoch',to_jsonb(2));
SELECT pg_temp.ctrl008_expect_changed_request('terminal_mode',to_jsonb('EMERGENCY_HOLD'::text));
SELECT pg_temp.ctrl008_expect_changed_request('terminal_authorization_id',to_jsonb('AUTH-TERMINAL-CHANGED'::text));
SELECT pg_temp.ctrl008_expect_changed_request('terminal_authorization_version',to_jsonb(2));
SELECT pg_temp.ctrl008_expect_changed_request('coordinator_authorization_id',to_jsonb('TEST-AUTH-CHANGED-A'::text));
SELECT pg_temp.ctrl008_expect_changed_request('coordinator_authorization_version',to_jsonb(2));
SELECT pg_temp.ctrl008_expect_changed_request('coordinator_task_id',to_jsonb('CTRL-841'::text));
SELECT pg_temp.ctrl008_expect_changed_request('action_authorization_id',to_jsonb('AUTH-CTRL008-CHANGED'::text));
SELECT pg_temp.ctrl008_expect_changed_request('action_authorization_version',to_jsonb(2));
SELECT pg_temp.ctrl008_expect_changed_request('current_state_sha256',to_jsonb(repeat('1',64)));
SELECT pg_temp.ctrl008_expect_changed_request('lock_set_sha256',to_jsonb(repeat('2',64)));
SELECT pg_temp.ctrl008_expect_changed_request('disposition_sha256',to_jsonb(repeat('3',64)));
SELECT pg_temp.ctrl008_expect_changed_request('recovery_attempt_sha256',to_jsonb(repeat('4',64)));
SELECT pg_temp.ctrl008_expect_changed_request('faraz_action_code',to_jsonb('SECURITY_DECISION_REQUIRED'::text));
SELECT pg_temp.ctrl008_expect_changed_request('resume_condition_sha256',to_jsonb(repeat('5',64)));
SELECT pg_temp.ctrl008_expect_request_rejection(
  pg_temp.ctrl008_bind_request(jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain'),'{program_id}',to_jsonb('PROGRAM-CALLER'::text))),
  'invalid terminal request shape, digest, or accepted evidence');
SELECT pg_temp.ctrl008_expect_request_rejection(
  pg_temp.ctrl008_bind_request(jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain'),'{gate_id}',to_jsonb('GATE-999'::text))),
  'invalid terminal request shape, digest, or accepted evidence');
SELECT pg_temp.ctrl008_expect_request_rejection(
  pg_temp.ctrl008_bind_request(
    jsonb_set(jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain'),'{accepted_pass_evidence,CTRL-001,evidence_sha256}',to_jsonb(repeat('0',64))),
      '{accepted_pass_evidence_sha256}',to_jsonb(build_execution.sha256_json(jsonb_set(pg_temp.ctrl008_evidence(),'{CTRL-001,evidence_sha256}',to_jsonb(repeat('0',64))))))),
  'invalid terminal request shape, digest, or accepted evidence');
RESET SESSION AUTHORIZATION;

-- REVOKE and HOLD are demonstrated without leaving history behind for the
-- subsequent clean-seal concurrency proof.
BEGIN;
SAVEPOINT ctrl008_revoke_probe;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.apply_terminal_control(:'revoke_request_id',
  pg_temp.ctrl008_callback(:'revoke_request_id','REVOKED')) revoke_result \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((:'revoke_result'::jsonb->>'state')='REVOKED','revoke mode is distinct');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.terminal_shutdown_outbox),'revoke does not claim clean shutdown');
ROLLBACK TO SAVEPOINT ctrl008_revoke_probe;
COMMIT;

BEGIN;
SAVEPOINT ctrl008_hold_probe;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.apply_terminal_control(:'hold_request_id',
  pg_temp.ctrl008_callback(:'hold_request_id','HELD')) hold_result \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((:'hold_result'::jsonb->>'state')='HELD','emergency hold is distinct from clean seal');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.terminal_shutdown_outbox),'hold does not claim clean shutdown');
ROLLBACK TO SAVEPOINT ctrl008_hold_probe;
COMMIT;

-- Each injected exception is caught in its own PL/pgSQL subtransaction. All
-- terminal rows and predecessor revocations from that call must roll back.
SET SESSION AUTHORIZATION ctrl004_test_issuer;
CREATE FUNCTION pg_temp.ctrl008_expect_crash(p_request text,boundary text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE message text; p jsonb;
BEGIN
  p:=pg_temp.ctrl008_callback(p_request,'SEALED',boundary);
  BEGIN
    PERFORM build_execution.apply_terminal_control(p_request,p);
    RAISE EXCEPTION 'crash boundary unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF position('CTRL008_TEST_CRASH_' IN message)=0 THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT FROM build_execution.terminal_revocations WHERE terminal_request_id=p_request)
    OR EXISTS(SELECT FROM build_execution.terminal_records WHERE terminal_request_id=p_request)
    OR EXISTS(SELECT FROM build_execution.terminal_shutdown_outbox) THEN
    RAISE EXCEPTION 'crash injection left partial terminal state at %',boundary;
  END IF;
END $$;
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','BEFORE_REVOCATION');
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_REVOCATION');
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_DRAIN_DECISION');
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_TERMINAL_RECORD');
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_OUTBOX');
RESET SESSION AUTHORIZATION;
SELECT 'ctrl008-terminal-setup-ok';
