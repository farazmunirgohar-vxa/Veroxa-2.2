\set ON_ERROR_STOP on
BEGIN;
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

SELECT * FROM build_control.coordinator_leases
WHERE task_id='CTRL-840' AND attempt_id='ATTEMPT-CTRL-840-ACTION' \gset current_
SELECT clock_timestamp()-interval '10 minutes' base_time \gset
WITH x AS (
  SELECT 'CAPACITY-REVISION-'||repeat('8',64) capacity_revision_id,
    :'current_lease_id'::text paused_lease_id,'COORD-ADMISSION-ACTION-840'::text successor_admission_id,
    'PRINCIPAL-TEST-ACTOR'::text successor_principal_id,'COORDINATOR-CTRL007-CONCURRENCY'::text successor_coordinator_id,
    'INCLUDED_ZERO_COST'::text resource_class,5::integer capacity_units,0::bigint additional_spend_usd_micros,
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
SELECT pg_temp.bind_policy(jsonb_build_object(
  'policy_id','PENDING','project_id','VEROXA-2.2','task_id','CTRL-840','task_version',1,
  'attempt_id','ATTEMPT-CTRL-840-ACTION','lease_id',:'current_lease_id',
  'runtime_generation',(:'current_runtime_generation')::bigint,'fence_token',(:'current_fence_token')::bigint,
  'lock_set_sha256',:'current_lock_set_sha256','worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'successor_task_id','CTRL-841','successor_task_version',1,
  'planned_successor_head_sha256',repeat('b',64),'handoff_outbox_id','NONE',
  'capacity_revision_id','CAPACITY-REVISION-'||repeat('8',64),'capacity_units',5,
  'heartbeat_expected_seconds',60,'heartbeat_missing_seconds',180,'successor_start_seconds',60,
  'recovery_seconds',300,'no_progress_seconds',1800,'source_evidence_sha256',repeat('4',64),
  'idempotency_key','guard-policy:ctrl007-concurrency','request_sha256','PENDING')) policy \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.admit_guard_policy(:'policy'::jsonb) policy_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','HEARTBEAT','monotonic_sequence',1,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz,'evidence_kind','HEARTBEAT_OBSERVATION',
  'evidence_sha256',repeat('5',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz,
  'resource_unit','NONE','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:concurrency-heartbeat','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.record_guard_observation(:'obs'::jsonb);
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_observation(jsonb_build_object('observation_id','PENDING','policy_id',:'policy_id',
  'fact_kind','RESOURCE_USAGE','monotonic_sequence',2,'worker_principal_id','PRINCIPAL-TEST-ACTOR',
  'subject_lease_id',:'current_lease_id','subject_attempt_id','ATTEMPT-CTRL-840-ACTION',
  'observed_at',(:'base_time')::timestamptz+interval '1 second','evidence_kind','RESOURCE_USAGE',
  'evidence_sha256',repeat('6',64),'operation_code','NONE','operation_expected_until',(:'base_time')::timestamptz+interval '1 second',
  'resource_unit','INCLUDED_UNIT','resource_delta',0,'recovery_status','NONE','handoff_outbox_id','NONE',
  'planned_head_sha256','NONE','idempotency_key','guard-observation:concurrency-resource','request_sha256','PENDING')) obs \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.record_guard_observation(:'obs'::jsonb);
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '181 seconds','evidence_sha256',repeat('7',64),
  'idempotency_key','guard-evaluation:concurrency-missing-heartbeat-1','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '182 seconds','evidence_sha256',repeat('8',64),
  'idempotency_key','guard-evaluation:concurrency-missing-heartbeat-2','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.bind_evaluation(jsonb_build_object('evaluation_id','PENDING','policy_id',:'policy_id',
  'observed_at',(:'base_time')::timestamptz+interval '183 seconds','evidence_sha256',repeat('a',64),
  'idempotency_key','guard-evaluation:concurrency-missing-heartbeat-3','request_sha256','PENDING')) evaluation \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.evaluate_guard(:'evaluation'::jsonb) evaluation_id \gset
RESET SESSION AUTHORIZATION;
COMMIT;
SELECT 'ctrl007-guard-setup-ok';
