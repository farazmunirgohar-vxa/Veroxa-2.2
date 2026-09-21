\set ON_ERROR_STOP on
\set VERBOSITY verbose
SET TIME ZONE 'UTC';
BEGIN;

CREATE FUNCTION pg_temp.assert_true(p boolean,p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p IS DISTINCT FROM true THEN RAISE EXCEPTION '%',p_message; END IF; END $$;
CREATE FUNCTION pg_temp.expect_failure(p_sql text,p_state text,p_fragment text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE m text;s text; BEGIN EXECUTE p_sql; RAISE EXCEPTION 'expected failure';
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS m=MESSAGE_TEXT,s=RETURNED_SQLSTATE;
  IF s<>p_state OR position(p_fragment IN m)=0 THEN RAISE EXCEPTION 'unexpected failure %: %',s,m; END IF; END $$;
CREATE FUNCTION pg_temp.bind_policy(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN h:=build_execution.ctrl007_request_sha(p);RETURN jsonb_set(jsonb_set(p,'{request_sha256}',to_jsonb(h)),'{policy_id}',to_jsonb('GUARD-POLICY-'||h));END $$;
CREATE FUNCTION pg_temp.bind_observation(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN
  p:=jsonb_set(p,'{observed_at}',to_jsonb(to_char((p->>'observed_at')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'+00:00'));
  p:=jsonb_set(p,'{operation_expected_until}',to_jsonb(to_char((p->>'operation_expected_until')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'+00:00'));
  h:=build_execution.ctrl007_request_sha(p);RETURN jsonb_set(jsonb_set(p,'{request_sha256}',to_jsonb(h)),'{observation_id}',to_jsonb('GUARD-OBS-'||h));END $$;
CREATE FUNCTION pg_temp.bind_evaluation(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN
  p:=jsonb_set(p,'{observed_at}',to_jsonb(to_char((p->>'observed_at')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'+00:00'));
  h:=build_execution.ctrl007_request_sha(p);RETURN jsonb_set(jsonb_set(p,'{request_sha256}',to_jsonb(h)),'{evaluation_id}',to_jsonb('GUARD-EVAL-'||h));END $$;
CREATE FUNCTION pg_temp.bind_raw_observation(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN h:=build_execution.ctrl007_request_sha(p);RETURN jsonb_set(jsonb_set(p,'{request_sha256}',to_jsonb(h)),'{observation_id}',to_jsonb('GUARD-OBS-'||h));END $$;
CREATE FUNCTION pg_temp.bind_raw_evaluation(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN h:=build_execution.ctrl007_request_sha(p);RETURN jsonb_set(jsonb_set(p,'{request_sha256}',to_jsonb(h)),'{evaluation_id}',to_jsonb('GUARD-EVAL-'||h));END $$;
CREATE FUNCTION pg_temp.bind_incident(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE h text; BEGIN h:=build_execution.ctrl007_request_sha(p);RETURN jsonb_set(p,'{request_sha256}',to_jsonb(h));END $$;

SELECT l.lease_id,l.runtime_generation,l.leader_fence_token,l.fence_token,
  l.lock_set_sha256,l.coordinator_id
FROM build_control.coordinator_leases l
JOIN build_control.coordinator_lease_heads h USING(lease_id)
WHERE l.task_id='CTRL-840' AND l.attempt_id='ATTEMPT-CTRL-840-ACTION'
  AND l.leader_lease_id IS NULL
ORDER BY l.runtime_generation DESC,l.fence_token DESC LIMIT 1 \gset current_

-- A separately observed compatible successor lease.  It is created by the
-- accepted CTRL-003 API; CTRL-007 never creates or changes a lease.
SELECT pg_temp.assert_true(EXISTS(
  SELECT FROM build_control.coordinator_leases l
  JOIN build_control.coordinator_lease_heads h USING(lease_id)
  WHERE l.lease_id=:'current_lease_id' AND l.leader_lease_id IS NULL
    AND l.program_id='PROGRAM-ACTION-PROOF' AND l.wave_id='WAVE-ACTION-PROOF-001'
    AND l.control_epoch=1 AND l.coordinator_id=:'current_coordinator_id'
    AND l.runtime_generation=(:'current_runtime_generation')::bigint
    AND l.leader_fence_token=(:'current_leader_fence_token')::bigint
    AND h.event_kind NOT IN ('released','superseded','drain','fence')
    AND clock_timestamp()<h.expires_at),
  'successor fixture requires current valid exact leader authority');
SET ROLE veroxa_build_owner;
SELECT (build_control.acquire_coordinator_task_lease(
  'COORD-ADMISSION-ACTION-841',:'current_lease_id','PROGRAM-ACTION-PROOF','WAVE-ACTION-PROOF-001',1,
  'CTRL-841',1,'ATTEMPT-CTRL007-SUCCESSOR',:'current_coordinator_id',(:'current_runtime_generation')::bigint,
  (:'current_leader_fence_token')::bigint,'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-841','file:race/disjoint-a'],600,'coord-acquire:ctrl007-successor',repeat('d',64))).lease_id successor_lease_id \gset
RESET ROLE;

SELECT clock_timestamp()-interval '1 hour' base_time \gset
WITH x AS (
  SELECT 'CAPACITY-REVISION-'||repeat('7',64) capacity_revision_id,
    :'current_lease_id'::text paused_lease_id,'COORD-ADMISSION-ACTION-840'::text successor_admission_id,
    'PRINCIPAL-TEST-ACTOR'::text successor_principal_id,'COORDINATOR-CTRL007-GUARD'::text successor_coordinator_id,
    'INCLUDED_ZERO_COST'::text resource_class,10::integer capacity_units,0::bigint additional_spend_usd_micros,
    repeat('1',64)::text old_checkpoint_sha256,:'current_lock_set_sha256'::text lock_set_sha256,
    'PRINCIPAL-TEST-ISSUER'::text issuer_principal_id)
INSERT INTO build_control.coordinator_capacity_revisions
SELECT x.*,encode(sha256(convert_to(jsonb_build_object(
  'capacity_revision_id',capacity_revision_id,'paused_lease_id',paused_lease_id,
  'successor_admission_id',successor_admission_id,'successor_principal_id',successor_principal_id,
  'successor_coordinator_id',successor_coordinator_id,'resource_class',resource_class,
  'capacity_units',capacity_units,'additional_spend_usd_micros',additional_spend_usd_micros,
  'old_checkpoint_sha256',old_checkpoint_sha256,'lock_set_sha256',lock_set_sha256,
  'issuer_principal_id',issuer_principal_id)::text,'UTF8')),'hex'),(:'base_time')::timestamptz FROM x;

INSERT INTO build_execution.successor_outbox_receipts(outbox_id,pass_event_id,event_sha256,
  successor_task_id,successor_task_version,consumer_principal_id,receipt_sha256,consumed_at)
VALUES('CTRL-OUT-'||repeat('a',64),'CTRL-EVT-CTRL007-SYNTHETIC',repeat('2',64),
  'CTRL-841',1,'PRINCIPAL-TEST-ACTOR',repeat('3',64),(:'base_time')::timestamptz);

SELECT pg_temp.bind_policy(jsonb_build_object(
  'policy_id','PENDING','project_id','VEROXA-2.2','task_id','CTRL-840','task_version',1,
  'attempt_id','ATTEMPT-CTRL-840-ACTION','lease_id',:'current_lease_id',
  'runtime_generation',(:'current_runtime_generation')::bigint,'fence_token',(:'current_fence_token')::bigint,
  'lock_set_sha256',:'current_lock_set_sha256','worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'successor_task_id','CTRL-841','successor_task_version',1,
  'planned_successor_head_sha256',repeat('b',64),'handoff_outbox_id','CTRL-OUT-'||repeat('a',64),
  'capacity_revision_id','CAPACITY-REVISION-'||repeat('7',64),'capacity_units',10,
  'heartbeat_expected_seconds',60,'heartbeat_missing_seconds',180,'successor_start_seconds',60,
  'recovery_seconds',300,'no_progress_seconds',1800,'source_evidence_sha256',repeat('4',64),
  'idempotency_key','guard-policy:ctrl007-main','request_sha256','PENDING')) policy \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.admit_guard_policy(:'policy'::jsonb) policy_id \gset
SELECT pg_temp.assert_true(
  :'policy_id'=('GUARD-POLICY-'::text||((:'policy')::jsonb->>'request_sha256')),
  'valid policy request returns exact deterministic policy id');
SELECT pg_temp.assert_true(build_execution.admit_guard_policy(:'policy'::jsonb)=:'policy_id','exact policy replay');
SELECT pg_temp.expect_failure(format('SELECT build_execution.admit_guard_policy(%L::jsonb)',
  jsonb_set(:'policy'::jsonb,'{source_evidence_sha256}',to_jsonb(repeat('5',64)))),'22023','digest');
RESET SESSION AUTHORIZATION;

-- Heartbeat and useful progress are recorded separately.
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',1,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz,'evidence_kind','HEARTBEAT_OBSERVATION',
  'evidence_sha256',repeat('5',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz,
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-heartbeat-1','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.record_guard_observation(:'obs'::jsonb) heartbeat_observation_id \gset
SELECT pg_temp.assert_true(
  :'heartbeat_observation_id'=('GUARD-OBS-'::text||((:'obs')::jsonb->>'request_sha256')),
  'valid observation request returns exact deterministic observation id');
SELECT pg_temp.assert_true(build_execution.record_guard_observation(:'obs'::jsonb)=:'heartbeat_observation_id',
  'exact canonical observation replay');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_set(jsonb_set(:'obs'::jsonb,'{observed_at}',
  to_jsonb((:'base_time')::timestamptz+interval '0.000001 second')),
  '{operation_expected_until}',to_jsonb((:'base_time')::timestamptz+interval '0.000001 second'))) changed_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'changed_obs'),
  '23514','changed guard observation replay');
RESET SESSION AUTHORIZATION;

SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','USEFUL_PROGRESS','monotonic_sequence',2,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '1 second','evidence_kind','PATCH_SAVED',
  'evidence_sha256',repeat('6',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '1 second',
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-progress-1','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.record_guard_observation(:'obs'::jsonb);
RESET SESSION AUTHORIZATION;

-- Missing included-usage evidence is not inferred as zero or safe.
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '1.5 seconds','evidence_sha256',repeat('0',64),
  'idempotency_key','guard-evaluation:main-resource-unknown','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(
  :'evaluation_id'=('GUARD-EVAL-'::text||((:'evaluation')::jsonb->>'request_sha256')),
  'valid evaluation request returns exact deterministic evaluation id');
SELECT pg_temp.assert_true((SELECT derived_state='RESOURCE_UNKNOWN' FROM build_execution.guard_evaluations
  WHERE evaluation_id=:'evaluation_id'),'absent usage evidence fails closed');
SELECT pg_temp.bind_incident(jsonb_build_object('evaluation_id',:'evaluation_id',
  'incident_evidence_sha256',repeat('9',64),'idempotency_key','guard-incident:integration-exact-id',
  'request_sha256','PENDING')) incident \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_guard_incident(:'incident'::jsonb) incident_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(EXISTS(SELECT FROM build_execution.guard_incident_callbacks
  WHERE callback_id=('GUARD-CALLBACK-'::text||((:'incident')::jsonb->>'request_sha256'))
    AND incident_id=:'incident_id'),
  'valid incident request stores exact deterministic callback id');
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','RESOURCE_USAGE','monotonic_sequence',3,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '2 seconds','evidence_kind','RESOURCE_USAGE',
  'evidence_sha256',repeat('7',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '2 seconds',
  'resource_unit','INCLUDED_UNIT','resource_delta',1,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-resource-1','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.record_guard_observation(:'obs'::jsonb);
RESET SESSION AUTHORIZATION;

-- At 70 seconds the handoff receipt is present but no successor observation:
-- the receipt alone is insufficient and the successor-start target fires.
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',4,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '69 seconds','evidence_kind','HEARTBEAT_OBSERVATION',
  'evidence_sha256',repeat('8',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '69 seconds',
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-heartbeat-2','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT build_execution.record_guard_observation(:'obs'::jsonb); RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '70 seconds','evidence_sha256',repeat('9',64),
  'idempotency_key','guard-evaluation:main-successor-late','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT derived_state='SUCCESSOR_START_LATE' FROM build_execution.guard_evaluations WHERE evaluation_id=:'evaluation_id'),'receipt alone is not successor execution');

-- The authenticated exact successor lease/attempt/head observation clears the state.
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','SUCCESSOR_EXECUTION','monotonic_sequence',5,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'successor_lease_id','subject_attempt_id','ATTEMPT-CTRL007-SUCCESSOR',
  'observed_at',(:'base_time')::timestamptz+interval '71 seconds','evidence_kind','SUCCESSOR_EXECUTION',
  'evidence_sha256',repeat('b',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '71 seconds',
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','CTRL-OUT-'||repeat('a',64),
  'planned_head_sha256',repeat('b',64),'idempotency_key','guard-observation:main-successor','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT build_execution.record_guard_observation(:'obs'::jsonb); RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '72 seconds','evidence_sha256',repeat('9',64),
  'idempotency_key','guard-evaluation:main-healthy','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT derived_state='HEALTHY' FROM build_execution.guard_evaluations WHERE evaluation_id=:'evaluation_id'),'exact successor observation is healthy');

-- Repeated status is not useful progress.  A closed expected-operation fact
-- protects legitimate long work; once it expires, no-progress wins while a
-- fresh heartbeat remains separate.
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','EXPECTED_OPERATION','monotonic_sequence',6,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '73 seconds','evidence_kind','EXPECTED_OPERATION',
  'evidence_sha256',repeat('c',64),'operation_code','DATABASE_PROOF','operation_expected_until',(:'base_time')::timestamptz+interval '2400 seconds',
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-operation','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT build_execution.record_guard_observation(:'obs'::jsonb); RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',7,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '1899 seconds','evidence_kind','HEARTBEAT_OBSERVATION',
  'evidence_sha256',repeat('d',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '1899 seconds',
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-heartbeat-3','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT build_execution.record_guard_observation(:'obs'::jsonb); RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '1900 seconds','evidence_sha256',repeat('e',64),
  'idempotency_key','guard-evaluation:main-long-operation','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT derived_state='HEALTHY' FROM build_execution.guard_evaluations WHERE evaluation_id=:'evaluation_id'),'expected long operation is not branch stall');
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',8,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '2499 seconds','evidence_kind','HEARTBEAT_OBSERVATION',
  'evidence_sha256',repeat('f',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '2499 seconds',
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-heartbeat-4','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT build_execution.record_guard_observation(:'obs'::jsonb); RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '2500 seconds','evidence_sha256',repeat('1',64),
  'idempotency_key','guard-evaluation:main-no-progress','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT derived_state='NO_USEFUL_PROGRESS' FROM build_execution.guard_evaluations WHERE evaluation_id=:'evaluation_id'),'heartbeat does not create useful progress');

-- Unknown/contradictory included use fails closed; exceeding immutable units is exhausted.
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','RESOURCE_USAGE','monotonic_sequence',9,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '2500.1 seconds','evidence_kind','RESOURCE_USAGE',
  'evidence_sha256',repeat('2',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '2500.1 seconds',
  'resource_unit','INCLUDED_UNIT','resource_delta',-1,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:negative-resource','request_sha256','PENDING')) bad_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'bad_obs'),'23514','guard_observation_closed_shape');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','RESOURCE_USAGE','monotonic_sequence',9,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '2500.2 seconds','evidence_kind','RESOURCE_USAGE',
  'evidence_sha256',repeat('2',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '2500.2 seconds',
  'resource_unit','SECONDS','resource_delta',1,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:wrong-resource-unit','request_sha256','PENDING')) bad_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'bad_obs'),'23514','guard_observation_closed_shape');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','RESOURCE_USAGE','monotonic_sequence',9,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '2501 seconds','evidence_kind','RESOURCE_USAGE',
  'evidence_sha256',repeat('2',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '2501 seconds',
  'resource_unit','INCLUDED_UNIT','resource_delta',9,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:main-resource-2','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT build_execution.record_guard_observation(:'obs'::jsonb); RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '2502 seconds','evidence_sha256',repeat('3',64),
  'idempotency_key','guard-evaluation:main-exhausted','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT derived_state='RESOURCE_EXHAUSTED' AND faraz_action_code='INCLUDED_CAPACITY_DECISION_REQUIRED' FROM build_execution.guard_evaluations WHERE evaluation_id=:'evaluation_id'),'included units fail closed at exhaustion');

-- Relative, future, backdated, and negative intervals are rejected after the
-- request digest is correctly bound. Exact replay binds the canonical stored instant.
SELECT pg_temp.bind_raw_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',10,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at','now','evidence_kind','HEARTBEAT_OBSERVATION','evidence_sha256',repeat('a',64),
  'operation_code','NONE','operation_expected_until','now','resource_unit','NONE','resource_delta',0,
  'recovery_status','NONE','handoff_outbox_id','NONE','planned_head_sha256','NONE',
  'idempotency_key','guard-observation:relative-time','request_sha256','PENDING')) bad_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'bad_obs'),'22023','canonical UTC');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',10,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',clock_timestamp()+interval '1 hour','evidence_kind','HEARTBEAT_OBSERVATION','evidence_sha256',repeat('a',64),
  'operation_code','NONE','operation_expected_until',clock_timestamp()+interval '1 hour','resource_unit','NONE','resource_delta',0,
  'recovery_status','NONE','handoff_outbox_id','NONE','planned_head_sha256','NONE',
  'idempotency_key','guard-observation:future-time','request_sha256','PENDING')) bad_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'bad_obs'),'23514','future');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',10,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz-interval '1 second','evidence_kind','HEARTBEAT_OBSERVATION','evidence_sha256',repeat('a',64),
  'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz-interval '1 second','resource_unit','NONE','resource_delta',0,
  'recovery_status','NONE','handoff_outbox_id','NONE','planned_head_sha256','NONE',
  'idempotency_key','guard-observation:backdated-time','request_sha256','PENDING')) bad_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'bad_obs'),'23514','predates');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','EXPECTED_OPERATION','monotonic_sequence',10,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '2503 seconds','evidence_kind','EXPECTED_OPERATION','evidence_sha256',repeat('a',64),
  'operation_code','DATABASE_PROOF','operation_expected_until',(:'base_time')::timestamptz+interval '2502 seconds','resource_unit','NONE','resource_delta',0,
  'recovery_status','NONE','handoff_outbox_id','NONE','planned_head_sha256','NONE',
  'idempotency_key','guard-observation:negative-duration','request_sha256','PENDING')) bad_obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',:'bad_obs'),'23514','negative');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_raw_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at','now','evidence_sha256',repeat('b',64),
  'idempotency_key','guard-evaluation:relative-time','request_sha256','PENDING')) bad_evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.evaluate_guard(%L::jsonb)',:'bad_evaluation'),'22023','canonical UTC');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',clock_timestamp()+interval '1 hour','evidence_sha256',repeat('b',64),
  'idempotency_key','guard-evaluation:future-time','request_sha256','PENDING')) bad_evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.evaluate_guard(%L::jsonb)',:'bad_evaluation'),'23514','future');
RESET SESSION AUTHORIZATION;

-- Caller prose and identity substitution are rejected by exact shapes/bindings.
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',
  (:'obs'::jsonb)||jsonb_build_object('failure_detail','secret customer payload')),'22023','shape');
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_guard_observation(%L::jsonb)',
  jsonb_set(:'obs'::jsonb,'{worker_principal_id}',to_jsonb('PRINCIPAL-TEST-OTHER'::text))),
  '22023','digest');
RESET SESSION AUTHORIZATION;

\ir ctrl007_catalog_readback.sql
ROLLBACK;
SELECT 'ctrl007-integration-sql-ok';
