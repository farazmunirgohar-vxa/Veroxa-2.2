\set ON_ERROR_STOP on
\set VERBOSITY verbose
\ir ctrl004_helpers.sql

-- Protected predecessor state is read only by this harness-owned fixture
-- layer.  Each generated API statement is then executed after
-- SET SESSION AUTHORIZATION as the exact NOSUPERUSER/NOBYPASSRLS principal.
CREATE FUNCTION pg_temp.ctrl008_snapshot() RETURNS jsonb LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog AS $snapshot$
  SELECT jsonb_build_object(
    'authorities',(SELECT count(*) FROM build_execution.terminal_authorities),
    'requests',(SELECT count(*) FROM build_execution.terminal_requests),
    'revocations',(SELECT count(*) FROM build_execution.terminal_revocations),
    'records',(SELECT count(*) FROM build_execution.terminal_records),
    'events',(SELECT count(*) FROM build_execution.terminal_events),
    'outbox',(SELECT count(*) FROM build_execution.terminal_shutdown_outbox),
    'receipts',(SELECT count(*) FROM build_execution.terminal_shutdown_receipts),
    'action_revocations',(SELECT count(*) FROM build_action.revocations),
    'coordinator_revocations',(SELECT count(*) FROM build_control.coordinator_authority_revocations))
$snapshot$;
CREATE FUNCTION pg_temp.ctrl008_expect_api(p_sql text,p_expected text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $probe$
DECLARE message text;
BEGIN
  IF current_user<>session_user
    OR session_user NOT IN ('ctrl004_test_issuer','ctrl004_test_attestor')
    OR (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) THEN
    RAISE EXCEPTION 'API probe is not running as exact restricted principal';
  END IF;
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'negative API probe unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF position(p_expected IN message)=0 THEN RAISE; END IF;
  END;
END $probe$;
CREATE FUNCTION pg_temp.ctrl008_case(p_role text,p_sql text,p_expected text,p_label text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER AS $case$
DECLARE before_state jsonb:=pg_temp.ctrl008_snapshot();
BEGIN
  IF p_role NOT IN ('ctrl004_test_issuer','ctrl004_test_attestor') THEN
    RAISE EXCEPTION 'unexpected test principal';
  END IF;
  RETURN format(
    'SET SESSION AUTHORIZATION %I; SELECT pg_temp.ctrl008_expect_api(%L,%L); RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(pg_temp.ctrl008_snapshot()=%L::jsonb,%L);',
    p_role,p_sql,p_expected,before_state,p_label);
END $case$;

-- Install an exact Gate-1 coordinator source for CTRL-008.  The predecessor
-- runtime fixtures intentionally exercise unrelated PROGRAM-ACTION-PROOF /
-- GATE-840 work and therefore cannot authenticate this terminal transition.
-- Compose only the finite identity chain needed by this CTRL-008 fixture. The
-- full historical CTRL-002 integration fixture is intentionally not replayed.
SET ROLE veroxa_build_owner;
INSERT INTO build_control.program_identities (
  program_id,intent_key,finite_gate_count,created_at
) VALUES (
  'PROGRAM-A','ctrl008-terminal-gate1-fixture',1,'2026-09-21T00:00:00Z'
);
INSERT INTO build_control.program_versions (
  program_id,version,status,recorded_at
) VALUES ('PROGRAM-A',1,'active','2026-09-21T00:00:01Z');
INSERT INTO build_control.gate_identities (
  gate_id,program_id,ordinal,intent_key,created_at
) VALUES (
  'GATE-001','PROGRAM-A',1,'ctrl008-terminal-control','2026-09-21T00:00:02Z'
);
INSERT INTO build_control.gate_versions (
  gate_id,version,status,recorded_at
) VALUES ('GATE-001',1,'active','2026-09-21T00:00:03Z');
INSERT INTO build_control.wave_identities (
  wave_id,program_id,control_epoch,created_at
) VALUES (
  'WAVE-G1-001','PROGRAM-A',1,'2026-09-21T00:00:04Z'
);
INSERT INTO build_control.wave_versions (
  wave_id,version,status,frozen,recorded_at
) VALUES ('WAVE-G1-001',1,'draft',false,'2026-09-21T00:00:05Z');
INSERT INTO build_control.task_identities (
  task_id,gate_id,wave_id,control_epoch,intent_key,
  deterministic_priority,deterministic_order,eligible_after,created_at
) VALUES (
  'CTRL-008','GATE-001','WAVE-G1-001',1,'release-revocation-and-terminal-shutdown',
  10,8,'2026-09-01T00:00:00Z','2026-09-21T00:00:06Z'
);
INSERT INTO build_control.task_versions (
  task_id,version,status,recorded_at
) VALUES ('CTRL-008',1,'planned','2026-09-21T00:00:07Z');
SELECT (build_control.activate_wave('WAVE-G1-001',1,1)).status;
RESET ROLE;
SELECT pg_temp.assert_true(EXISTS(
  SELECT FROM build_control.program_heads p
  JOIN build_control.gate_identities g ON g.program_id=p.program_id
  JOIN build_control.gate_heads gh ON gh.gate_id=g.gate_id
  JOIN build_control.wave_identities w ON w.program_id=p.program_id
  JOIN build_control.wave_heads wh ON wh.wave_id=w.wave_id
  JOIN build_control.task_identities t
    ON t.gate_id=g.gate_id AND t.wave_id=w.wave_id AND t.control_epoch=w.control_epoch
  JOIN build_control.task_heads th ON th.task_id=t.task_id
  WHERE p.program_id='PROGRAM-A' AND p.version=1 AND p.status='active'
    AND g.gate_id='GATE-001' AND g.ordinal=1
    AND gh.version=1 AND gh.status='active'
    AND w.wave_id='WAVE-G1-001' AND w.control_epoch=1
    AND wh.version=2 AND wh.status='active' AND wh.frozen
    AND t.task_id='CTRL-008' AND th.version=1 AND th.status='planned'
), 'complete active Gate-1 identity chain must precede coordinator policy admission');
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
SELECT pg_temp.ctrl008_action_grant('AUTH-CTRL008-001')::text action_grant_input \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(:'action_grant_input'::jsonb) authentic_action_grant \gset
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
SELECT pg_temp.ctrl008_action_grant('AUTH-CTRL008-REVOKED')::text revoked_grant_input \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(:'revoked_grant_input'::jsonb) authentic_revoked_grant \gset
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
RETURNS text LANGUAGE plpgsql SECURITY INVOKER AS $forbidden_authority$
DECLARE p jsonb;
BEGIN
  p:=jsonb_set(pg_temp.ctrl008_terminal_authority(),ARRAY[p_field],p_value);
  p:=jsonb_set(p,'{compatibility_sha256}',
    to_jsonb(build_execution.sha256_json(p-'compatibility_sha256')));
  RETURN pg_temp.ctrl008_case('ctrl004_test_issuer',
    format('SELECT build_execution.admit_terminal_authority(%L::jsonb)',p),
    'terminal caller payload contains forbidden data',
    'forbidden terminal authority left durable state: '||p_field);
END $forbidden_authority$;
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
  ('expires_at','owner@example.invalid')) AS forbidden(field_name,field_value) \gexec
SELECT pg_temp.ctrl008_terminal_authority()::text terminal_authority_input \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.admit_terminal_authority(:'terminal_authority_input'::jsonb) authentic_terminal_authority \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(:'authentic_terminal_authority'='TERMINAL-AUTH-'||repeat('6',64),
  'terminal authority must be admitted through authenticated CTRL008 API');

CREATE FUNCTION pg_temp.ctrl008_expect_authority_rejection(p_field text,p_value jsonb,p_fragment text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER AS $authority_rejection$
DECLARE p jsonb;
BEGIN
  p:=jsonb_set(pg_temp.ctrl008_terminal_authority(),ARRAY[p_field],p_value);
  p:=jsonb_set(p,'{terminal_authorization_id}',to_jsonb(('TERMINAL-AUTH-'||
    encode(sha256(convert_to(p_field,'UTF8')),'hex'))::text));
  p:=jsonb_set(p,'{compatibility_sha256}',
    to_jsonb(build_execution.sha256_json(p-'compatibility_sha256')));
  RETURN pg_temp.ctrl008_case('ctrl004_test_issuer',
    format('SELECT build_execution.admit_terminal_authority(%L::jsonb)',p),p_fragment,
    'rejected terminal authority left durable state');
END $authority_rejection$;
SELECT pg_temp.ctrl008_expect_authority_rejection('action_program_id',to_jsonb('PROGRAM-MISMATCH'::text),
  'terminal authority is not bound to authentic predecessor authority') \gexec
SELECT pg_temp.ctrl008_expect_authority_rejection('action_gate_id',to_jsonb('GATE-840'::text),
  'terminal authority is not bound to authentic predecessor authority') \gexec
SELECT pg_temp.ctrl008_expect_authority_rejection('coordinator_authorization_id',to_jsonb('TEST-AUTH-CHANGED-A'::text),
  'terminal authority is not bound to authentic predecessor authority') \gexec
SELECT pg_temp.ctrl008_expect_authority_rejection('action_authorization_id',to_jsonb('AUTH-CTRL008-REVOKED'::text),
  'terminal authority is not bound to authentic predecessor authority') \gexec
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
RETURNS text LANGUAGE plpgsql SECURITY INVOKER AS $forbidden_request$
BEGIN
  p:=pg_temp.ctrl008_bind_request(p);
  RETURN pg_temp.ctrl008_case('ctrl004_test_issuer',
    format('SELECT build_execution.admit_terminal_request(%L::jsonb)',p),
    'terminal caller payload contains forbidden data',
    'forbidden terminal request left durable state: '||p_label);
END $forbidden_request$;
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
  ('idempotency_key','terminal-request:customer-profile')) AS forbidden(field_name,field_value) \gexec
SELECT pg_temp.ctrl008_expect_forbidden_request(
  jsonb_set(
    jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-nested-key'),
      '{accepted_pass_evidence,CTRL-001,customer_profile}',to_jsonb('OPAQUE-CONTROL-001'::text),true),
    '{accepted_pass_evidence_sha256}',
    to_jsonb(build_execution.sha256_json(jsonb_set(pg_temp.ctrl008_evidence(),
      '{CTRL-001,customer_profile}',to_jsonb('OPAQUE-CONTROL-001'::text),true)))),
  'nested-json-key') \gexec
SELECT pg_temp.ctrl008_expect_forbidden_request(
  jsonb_set(
    jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-nested-value'),
      '{accepted_pass_evidence,CTRL-001,evidence_sha256}',to_jsonb('provider-secret@example.invalid'::text)),
    '{accepted_pass_evidence_sha256}',
    to_jsonb(build_execution.sha256_json(jsonb_set(pg_temp.ctrl008_evidence(),
      '{CTRL-001,evidence_sha256}',to_jsonb('provider-secret@example.invalid'::text))))),
  'nested-json-value') \gexec
WITH RECURSIVE nested(depth,payload) AS (
  SELECT 0,'{}'::jsonb
  UNION ALL
  SELECT depth+1,jsonb_build_object('opaque',payload) FROM nested WHERE depth<18
)
SELECT pg_temp.ctrl008_expect_forbidden_request(
  pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-depth')||
    jsonb_build_object('opaque_nested',(SELECT payload FROM nested WHERE depth=18)),
  'nested-over-depth') \gexec
SELECT pg_temp.ctrl008_expect_forbidden_request(
  pg_temp.ctrl008_request('DRAIN_AND_SEAL','privacy-size')||
    jsonb_build_object('opaque_padding',repeat('z',16384)),
  'over-16kib') \gexec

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
CREATE FUNCTION pg_temp.ctrl008_expect_changed_request(p_field text,p_value jsonb) RETURNS text LANGUAGE plpgsql
SECURITY INVOKER AS $changed_request$
DECLARE p jsonb;
BEGIN
  p:=pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain');
  p:=pg_temp.ctrl008_bind_request(jsonb_set(p,ARRAY[p_field],p_value));
  RETURN pg_temp.ctrl008_case('ctrl004_test_issuer',
    format('SELECT build_execution.admit_terminal_request(%L::jsonb)',p),
    'changed terminal request replay',
    'changed request replay left durable terminal/current-state/outbox mutation');
END $changed_request$;
CREATE FUNCTION pg_temp.ctrl008_expect_request_rejection(p jsonb,p_fragment text) RETURNS text LANGUAGE plpgsql
SECURITY INVOKER AS $request_rejection$
BEGIN
  RETURN pg_temp.ctrl008_case('ctrl004_test_issuer',
    format('SELECT build_execution.admit_terminal_request(%L::jsonb)',p),p_fragment,
    'rejected terminal authority left a durable request');
END $request_rejection$;
SELECT pg_temp.ctrl008_expect_changed_request('wave_id',to_jsonb('WAVE-CHANGED-001'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('control_epoch',to_jsonb(2)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('terminal_mode',to_jsonb('EMERGENCY_HOLD'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('terminal_authorization_id',to_jsonb('AUTH-TERMINAL-CHANGED'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('terminal_authorization_version',to_jsonb(2)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('coordinator_authorization_id',to_jsonb('TEST-AUTH-CHANGED-A'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('coordinator_authorization_version',to_jsonb(2)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('coordinator_task_id',to_jsonb('CTRL-841'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('action_authorization_id',to_jsonb('AUTH-CTRL008-CHANGED'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('action_authorization_version',to_jsonb(2)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('current_state_sha256',to_jsonb(repeat('1',64))) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('lock_set_sha256',to_jsonb(repeat('2',64))) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('disposition_sha256',to_jsonb(repeat('3',64))) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('recovery_attempt_sha256',to_jsonb(repeat('4',64))) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('faraz_action_code',to_jsonb('SECURITY_DECISION_REQUIRED'::text)) \gexec
SELECT pg_temp.ctrl008_expect_changed_request('resume_condition_sha256',to_jsonb(repeat('5',64))) \gexec
SELECT pg_temp.ctrl008_expect_request_rejection(
  pg_temp.ctrl008_bind_request(jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain'),'{program_id}',to_jsonb('PROGRAM-CALLER'::text))),
  'invalid terminal request shape, digest, or accepted evidence') \gexec
SELECT pg_temp.ctrl008_expect_request_rejection(
  pg_temp.ctrl008_bind_request(jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain'),'{gate_id}',to_jsonb('GATE-999'::text))),
  'invalid terminal request shape, digest, or accepted evidence') \gexec
SELECT pg_temp.ctrl008_expect_request_rejection(
  pg_temp.ctrl008_bind_request(
    jsonb_set(jsonb_set(pg_temp.ctrl008_request('DRAIN_AND_SEAL','drain'),'{accepted_pass_evidence,CTRL-001,evidence_sha256}',to_jsonb(repeat('0',64))),
      '{accepted_pass_evidence_sha256}',to_jsonb(build_execution.sha256_json(jsonb_set(pg_temp.ctrl008_evidence(),'{CTRL-001,evidence_sha256}',to_jsonb(repeat('0',64))))))),
  'invalid terminal request shape, digest, or accepted evidence') \gexec

-- REVOKE and HOLD are demonstrated without leaving history behind for the
-- subsequent clean-seal concurrency proof.
BEGIN;
SAVEPOINT ctrl008_revoke_probe;
SELECT pg_temp.ctrl008_callback(:'revoke_request_id','REVOKED')::text revoke_callback \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.apply_terminal_control(:'revoke_request_id',
  :'revoke_callback'::jsonb) revoke_result \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((:'revoke_result'::jsonb->>'state')='REVOKED','revoke mode is distinct');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.terminal_shutdown_outbox),'revoke does not claim clean shutdown');
ROLLBACK TO SAVEPOINT ctrl008_revoke_probe;
COMMIT;

BEGIN;
SAVEPOINT ctrl008_hold_probe;
SELECT pg_temp.ctrl008_callback(:'hold_request_id','HELD')::text hold_callback \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_execution.apply_terminal_control(:'hold_request_id',
  :'hold_callback'::jsonb) hold_result \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((:'hold_result'::jsonb->>'state')='HELD','emergency hold is distinct from clean seal');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.terminal_shutdown_outbox),'hold does not claim clean shutdown');
ROLLBACK TO SAVEPOINT ctrl008_hold_probe;
COMMIT;

-- Each generated crash call is executed by the restricted issuer. The fixture
-- constructor and durable before/after readback remain harness-owned.
CREATE FUNCTION pg_temp.ctrl008_expect_crash(p_request text,boundary text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER AS $crash$
DECLARE p jsonb;
BEGIN
  p:=pg_temp.ctrl008_callback(p_request,'SEALED',boundary);
  RETURN pg_temp.ctrl008_case('ctrl004_test_issuer',
    format('SELECT build_execution.apply_terminal_control(%L,%L::jsonb)',p_request,p),
    'CTRL008_TEST_CRASH_'||boundary,
    'crash injection left partial terminal state at '||boundary);
END $crash$;
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','BEFORE_REVOCATION') \gexec
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_REVOCATION') \gexec
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_DRAIN_DECISION') \gexec
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_TERMINAL_RECORD') \gexec
SELECT pg_temp.ctrl008_expect_crash(:'drain_request_id','AFTER_OUTBOX') \gexec
SELECT 'ctrl008-terminal-setup-ok';
