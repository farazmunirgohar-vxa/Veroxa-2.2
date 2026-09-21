-- CTRL-007: authenticated, observation-only liveness and incident guard.
-- This migration derives status from accepted immutable facts.  It does not
-- schedule, dispatch, retry, recover, consume an outbox, or send an alert.

CREATE TYPE build_execution.ctrl007_fact_kind AS ENUM (
  'HEARTBEAT','USEFUL_PROGRESS','EXPECTED_OPERATION','RESOURCE_USAGE',
  'RECOVERY_OBSERVATION','SUCCESSOR_EXECUTION'
);
CREATE TYPE build_execution.ctrl007_state AS ENUM (
  'HEALTHY','HEARTBEAT_MISSING','NO_USEFUL_PROGRESS','SUCCESSOR_START_LATE',
  'RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED','RECOVERY_OVERDUE'
);

-- Narrow predecessor projections.  Their owners retain the underlying table
-- privileges; the CTRL-007 guardian receives SELECT on these views only.
CREATE VIEW build_control.ctrl007_coordinator_source
WITH (security_barrier=true) AS
SELECT l.lease_id,l.task_id,l.task_version,l.attempt_id,l.runtime_generation,
  l.fence_token,l.lock_set_sha256,l.authorization_record_id,l.authorization_version,
  h.sequence,h.event_kind,h.database_time,h.expires_at,h.checkpoint_payload_sha256,
  h.remaining_budget
FROM build_control.coordinator_leases l
JOIN build_control.coordinator_lease_heads h USING(lease_id);

CREATE VIEW build_control.ctrl007_capacity_source
WITH (security_barrier=true) AS
SELECT capacity_revision_id,paused_lease_id,successor_principal_id,
  resource_class,capacity_units,additional_spend_usd_micros,
  old_checkpoint_sha256,lock_set_sha256,attestation_sha256,admitted_at
FROM build_control.coordinator_capacity_revisions;

CREATE VIEW build_execution.ctrl007_receipt_source
WITH (security_barrier=true) AS
SELECT outbox_id,pass_event_id,event_sha256,successor_task_id,
  successor_task_version,consumer_principal_id,receipt_sha256,consumed_at
FROM build_execution.successor_outbox_receipts;

CREATE FUNCTION build_execution.ctrl007_coordinator_snapshot(p_lease_id text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_execution SET row_security=off AS $function$
  SELECT CASE WHEN s.lease_id IS NULL THEN NULL ELSE jsonb_build_object(
    'lease_id',s.lease_id,'task_id',s.task_id,'task_version',s.task_version,
    'attempt_id',s.attempt_id,'runtime_generation',s.runtime_generation,
    'fence_token',s.fence_token,'lock_set_sha256',s.lock_set_sha256,
    'authorization_record_id',s.authorization_record_id,
    'authorization_version',s.authorization_version,'sequence',s.sequence,
    'event_kind',s.event_kind,'database_time',s.database_time,
    'expires_at',s.expires_at,'checkpoint_payload_sha256',s.checkpoint_payload_sha256,
    'remaining_budget',s.remaining_budget) END
  FROM (SELECT p_lease_id lease_id) q
  LEFT JOIN build_control.ctrl007_coordinator_source s USING(lease_id)
$function$;

CREATE FUNCTION build_execution.ctrl007_capacity_snapshot(p_revision_id text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_execution SET row_security=off AS $function$
  SELECT CASE WHEN s.capacity_revision_id IS NULL THEN NULL ELSE jsonb_build_object(
    'capacity_revision_id',s.capacity_revision_id,'paused_lease_id',s.paused_lease_id,
    'successor_principal_id',s.successor_principal_id,
    'resource_class',s.resource_class,'capacity_units',s.capacity_units,
    'additional_spend_usd_micros',s.additional_spend_usd_micros,
    'old_checkpoint_sha256',s.old_checkpoint_sha256,
    'lock_set_sha256',s.lock_set_sha256,'attestation_sha256',s.attestation_sha256,
    'admitted_at',s.admitted_at) END
  FROM (SELECT p_revision_id capacity_revision_id) q
  LEFT JOIN build_control.ctrl007_capacity_source s USING(capacity_revision_id)
$function$;

CREATE FUNCTION build_execution.ctrl007_receipt_snapshot(p_outbox_id text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
  SELECT CASE WHEN s.outbox_id IS NULL THEN NULL ELSE jsonb_build_object(
    'outbox_id',s.outbox_id,'pass_event_id',s.pass_event_id,
    'event_sha256',s.event_sha256,'successor_task_id',s.successor_task_id,
    'successor_task_version',s.successor_task_version,
    'consumer_principal_id',s.consumer_principal_id,
    'receipt_sha256',s.receipt_sha256,'consumed_at',s.consumed_at) END
  FROM (SELECT p_outbox_id outbox_id) q
  LEFT JOIN build_execution.ctrl007_receipt_source s USING(outbox_id)
$function$;

CREATE TABLE build_execution.guard_policies (
  policy_id text PRIMARY KEY,
  project_id text NOT NULL,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  attempt_id text NOT NULL,
  lease_id text NOT NULL,
  runtime_generation bigint NOT NULL,
  fence_token bigint NOT NULL,
  lock_set_sha256 text NOT NULL,
  worker_principal_id text NOT NULL,
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL,
  planned_successor_head_sha256 text NOT NULL,
  handoff_outbox_id text NOT NULL,
  capacity_revision_id text NOT NULL,
  capacity_units integer NOT NULL,
  heartbeat_expected_seconds integer NOT NULL,
  heartbeat_missing_seconds integer NOT NULL,
  successor_start_seconds integer NOT NULL,
  recovery_seconds integer NOT NULL,
  no_progress_seconds integer NOT NULL,
  source_evidence_sha256 text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL UNIQUE,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT guard_policy_identity CHECK (
    policy_id ~ '^GUARD-POLICY-[0-9a-f]{64}$'
    AND project_id='VEROXA-2.2'
    AND task_id ~ '^CTRL-[0-9]{3}$'
    AND attempt_id ~ '^ATTEMPT-[A-Z0-9-]{3,120}$'
    AND lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
    AND worker_principal_id ~ '^PRINCIPAL-[A-Z0-9-]{3,120}$'
    AND idempotency_key ~ '^guard-policy:[a-zA-Z0-9:_-]{3,160}$'
  ),
  CONSTRAINT guard_policy_numbers CHECK (
    task_version>0 AND runtime_generation>0 AND fence_token>0
    AND successor_task_version>0 AND capacity_units>0
    AND heartbeat_expected_seconds=60 AND heartbeat_missing_seconds=180
    AND successor_start_seconds=60 AND recovery_seconds=300
    AND no_progress_seconds=1800
  ),
  CONSTRAINT guard_policy_hashes CHECK (
    lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND planned_successor_head_sha256 ~ '^[0-9a-f]{64}$'
    AND source_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'
    AND capacity_revision_id ~ '^CAPACITY-REVISION-[0-9a-f]{64}$'
    AND handoff_outbox_id ~ '^(NONE|CTRL-OUT-[0-9a-f]{64})$'
  ),
  CONSTRAINT guard_policy_time CHECK (isfinite(admitted_at))
);

CREATE TABLE build_execution.guard_observations (
  observation_id text PRIMARY KEY,
  policy_id text NOT NULL REFERENCES build_execution.guard_policies(policy_id),
  fact_kind build_execution.ctrl007_fact_kind NOT NULL,
  monotonic_sequence bigint NOT NULL,
  worker_principal_id text NOT NULL,
  subject_lease_id text NOT NULL,
  subject_attempt_id text NOT NULL,
  observed_at timestamptz NOT NULL,
  evidence_kind text NOT NULL,
  evidence_sha256 text NOT NULL,
  operation_code text NOT NULL,
  operation_expected_until timestamptz NOT NULL,
  resource_unit text NOT NULL,
  resource_delta integer NOT NULL,
  recovery_status text NOT NULL,
  handoff_outbox_id text NOT NULL,
  planned_head_sha256 text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT guard_observation_identity CHECK (
    observation_id ~ '^GUARD-OBS-[0-9a-f]{64}$'
    AND worker_principal_id ~ '^PRINCIPAL-[A-Z0-9-]{3,120}$'
    AND subject_lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
    AND subject_attempt_id ~ '^ATTEMPT-[A-Z0-9-]{3,120}$'
    AND monotonic_sequence>0
    AND idempotency_key ~ '^guard-observation:[a-zA-Z0-9:_-]{3,160}$'
  ),
  CONSTRAINT guard_observation_hashes CHECK (
    evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'
    AND planned_head_sha256 ~ '^(NONE|[0-9a-f]{64})$'
  ),
  CONSTRAINT guard_observation_time CHECK (
    isfinite(observed_at) AND isfinite(operation_expected_until)
    AND operation_expected_until>=observed_at
  ),
  CONSTRAINT guard_observation_closed_shape CHECK (
    CASE fact_kind
      WHEN 'HEARTBEAT' THEN evidence_kind='HEARTBEAT_OBSERVATION'
        AND operation_code='NONE' AND resource_unit='NONE' AND resource_delta=0
        AND recovery_status='NONE' AND handoff_outbox_id='NONE' AND planned_head_sha256='NONE'
      WHEN 'USEFUL_PROGRESS' THEN evidence_kind IN (
        'PATCH_SAVED','TEST_STAGE_COMPLETED','FAILURE_DIAGNOSED','DEPENDENCY_ACCEPTED')
        AND operation_code='NONE' AND resource_unit='NONE' AND resource_delta=0
        AND recovery_status='NONE' AND handoff_outbox_id='NONE' AND planned_head_sha256='NONE'
      WHEN 'EXPECTED_OPERATION' THEN evidence_kind='EXPECTED_OPERATION'
        AND operation_code IN ('SOURCE_BUILD','INDEPENDENT_REVIEW','DATABASE_PROOF')
        AND operation_expected_until>observed_at AND resource_unit='NONE' AND resource_delta=0
        AND recovery_status='NONE' AND handoff_outbox_id='NONE' AND planned_head_sha256='NONE'
      WHEN 'RESOURCE_USAGE' THEN evidence_kind='RESOURCE_USAGE'
        AND operation_code='NONE' AND resource_unit='INCLUDED_UNIT' AND resource_delta>=0
        AND recovery_status='NONE' AND handoff_outbox_id='NONE' AND planned_head_sha256='NONE'
      WHEN 'RECOVERY_OBSERVATION' THEN evidence_kind='RECOVERY_OBSERVATION'
        AND operation_code='NONE' AND resource_unit='NONE' AND resource_delta=0
        AND recovery_status IN ('STARTED','COMPLETED')
        AND handoff_outbox_id='NONE' AND planned_head_sha256='NONE'
      WHEN 'SUCCESSOR_EXECUTION' THEN evidence_kind='SUCCESSOR_EXECUTION'
        AND operation_code='NONE' AND resource_unit='NONE' AND resource_delta=0
        AND recovery_status='NONE'
        AND handoff_outbox_id ~ '^CTRL-OUT-[0-9a-f]{64}$'
        AND planned_head_sha256 ~ '^[0-9a-f]{64}$'
    END
  )
);

CREATE TABLE build_execution.guard_evaluations (
  evaluation_id text PRIMARY KEY,
  policy_id text NOT NULL REFERENCES build_execution.guard_policies(policy_id),
  evaluator_principal_id text NOT NULL,
  observed_at timestamptz NOT NULL,
  derived_state build_execution.ctrl007_state NOT NULL,
  state_reason_code text NOT NULL,
  evidence_set_sha256 text NOT NULL,
  last_useful_evidence_sha256 text NOT NULL,
  last_useful_at timestamptz NOT NULL,
  recovery_result_code text NOT NULL,
  retry_condition_code text NOT NULL,
  retry_after timestamptz NOT NULL,
  faraz_action_code text NOT NULL,
  other_work_code text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL UNIQUE,
  evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT guard_evaluation_identity CHECK (
    evaluation_id ~ '^GUARD-EVAL-[0-9a-f]{64}$'
    AND evaluator_principal_id ~ '^PRINCIPAL-[A-Z0-9-]{3,120}$'
    AND idempotency_key ~ '^guard-evaluation:[a-zA-Z0-9:_-]{3,160}$'
  ),
  CONSTRAINT guard_evaluation_hashes CHECK (
    evidence_set_sha256 ~ '^[0-9a-f]{64}$'
    AND last_useful_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT guard_evaluation_closed CHECK (
    state_reason_code IN ('WITHIN_POLICY','HEARTBEAT_DEADLINE_EXCEEDED',
      'USEFUL_PROGRESS_DEADLINE_EXCEEDED','SUCCESSOR_START_DEADLINE_EXCEEDED',
      'INCLUDED_RESOURCE_EVIDENCE_UNKNOWN','INCLUDED_RESOURCE_CAPACITY_EXHAUSTED',
      'RECOVERY_DEADLINE_EXCEEDED')
    AND recovery_result_code IN ('NOT_ATTEMPTED','STARTED','COMPLETED')
    AND retry_condition_code IN ('NEXT_OBSERVATION','ON_HEARTBEAT',
      'ON_USEFUL_PROGRESS_OR_EXPECTED_DURATION','ON_SUCCESSOR_LEASE',
      'ON_CAPACITY_EVIDENCE','ON_INCLUDED_CAPACITY_REVISION','ON_RECOVERY_RESULT')
    AND faraz_action_code IN ('NOTHING','INCLUDED_CAPACITY_DECISION_REQUIRED')
    AND other_work_code='CONTINUE_INDEPENDENT_ELIGIBLE_WORK'
    AND isfinite(observed_at) AND isfinite(last_useful_at)
    AND isfinite(retry_after) AND retry_after>=observed_at
  )
);

CREATE TABLE build_execution.guard_incidents (
  incident_id text PRIMARY KEY,
  evaluation_id text NOT NULL REFERENCES build_execution.guard_evaluations(evaluation_id),
  policy_id text NOT NULL REFERENCES build_execution.guard_policies(policy_id),
  incident_version integer NOT NULL,
  material_state_sha256 text NOT NULL UNIQUE,
  incident_evidence_sha256 text NOT NULL,
  retry_condition_code text NOT NULL,
  faraz_action_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT guard_incident_identity CHECK (
    incident_id ~ '^GUARD-INCIDENT-[0-9a-f]{64}$' AND incident_version>0
    AND material_state_sha256 ~ '^[0-9a-f]{64}$'
    AND incident_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND isfinite(created_at)
  ),
  CONSTRAINT guard_incident_policy_version UNIQUE(policy_id,incident_version)
);

CREATE TABLE build_execution.guard_incident_callbacks (
  callback_id text PRIMARY KEY,
  incident_id text NOT NULL REFERENCES build_execution.guard_incidents(incident_id),
  evaluation_id text NOT NULL REFERENCES build_execution.guard_evaluations(evaluation_id),
  suppressed boolean NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL UNIQUE,
  callback_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT guard_callback_identity CHECK (
    callback_id ~ '^GUARD-CALLBACK-[0-9a-f]{64}$'
    AND idempotency_key ~ '^guard-incident:[a-zA-Z0-9:_-]{3,160}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$' AND isfinite(callback_at)
  )
);

CREATE FUNCTION build_execution.ctrl007_request_sha(p jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_execution AS $function$
  SELECT build_execution.sha256_json(p-'request_sha256'-'policy_id'-'observation_id'-'evaluation_id')
$function$;

-- One textual representation maps to one stored instant.  This makes the
-- request digest bind the exact database value and rejects relative wall-clock
-- expressions, timezone aliases, non-finite values, and precision aliases.
CREATE FUNCTION build_execution.ctrl007_trusted_instant(p text)
RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_execution AS $function$
DECLARE v timestamptz; canonical text;
BEGIN
  IF p !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}\+00:00$' THEN
    RAISE EXCEPTION 'trusted observation instant must be canonical UTC' USING ERRCODE='22023';
  END IF;
  v:=p::timestamptz;
  canonical:=to_char(v AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'+00:00';
  IF NOT isfinite(v) OR canonical<>p THEN
    RAISE EXCEPTION 'trusted observation instant is not canonical' USING ERRCODE='22023';
  END IF;
  RETURN v;
END
$function$;

CREATE FUNCTION build_execution.admit_guard_policy(p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
DECLARE who text; lease jsonb; capacity jsonb; prior build_execution.guard_policies; expected text;
  policy_epoch timestamptz;
BEGIN
  who:=build_execution.principal('actor');
  IF build_execution.exact_keys(p,ARRAY['policy_id','project_id','task_id','task_version',
    'attempt_id','lease_id','runtime_generation','fence_token','lock_set_sha256',
    'worker_principal_id','successor_task_id','successor_task_version',
    'planned_successor_head_sha256','handoff_outbox_id','capacity_revision_id',
    'capacity_units','heartbeat_expected_seconds','heartbeat_missing_seconds',
    'successor_start_seconds','recovery_seconds','no_progress_seconds',
    'source_evidence_sha256','idempotency_key','request_sha256']) IS DISTINCT FROM true
    OR p->>'request_sha256'<>build_execution.ctrl007_request_sha(p) THEN
    RAISE EXCEPTION 'invalid guard policy shape or digest' USING ERRCODE='22023'; END IF;
  expected:='GUARD-POLICY-'::text||(p->>'request_sha256');
  IF p->>'policy_id'<>expected OR p->>'worker_principal_id'<>who THEN
    RAISE EXCEPTION 'guard policy caller is not authenticated worker' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'idempotency_key',0));
  SELECT * INTO prior FROM build_execution.guard_policies WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF prior.request_sha256<>p->>'request_sha256' THEN
      RAISE EXCEPTION 'changed guard policy replay' USING ERRCODE='23514'; END IF;
    RETURN prior.policy_id;
  END IF;
  lease:=build_execution.ctrl007_coordinator_snapshot(p->>'lease_id');
  capacity:=build_execution.ctrl007_capacity_snapshot(p->>'capacity_revision_id');
  IF lease IS NULL OR lease->>'task_id'<>p->>'task_id'
    OR lease->>'task_version'<>p->>'task_version' OR lease->>'attempt_id'<>p->>'attempt_id'
    OR lease->>'runtime_generation'<>p->>'runtime_generation'
    OR lease->>'fence_token'<>p->>'fence_token'
    OR lease->>'lock_set_sha256'<>p->>'lock_set_sha256' THEN
    RAISE EXCEPTION 'guard policy stale coordinator fence' USING ERRCODE='55000'; END IF;
  IF capacity IS NULL OR capacity->>'paused_lease_id'<>p->>'lease_id'
    OR capacity->>'successor_principal_id'<>who
    OR capacity->>'resource_class'<>'INCLUDED_ZERO_COST'
    OR capacity->>'additional_spend_usd_micros'<>'0'
    OR capacity->>'capacity_units'<>p->>'capacity_units'
    OR capacity->>'lock_set_sha256'<>p->>'lock_set_sha256' THEN
    RAISE EXCEPTION 'included-resource capacity evidence is unknown or contradictory' USING ERRCODE='23514'; END IF;
  policy_epoch:=build_execution.ctrl007_trusted_instant(
    to_char((capacity->>'admitted_at')::timestamptz AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US')||'+00:00');
  IF policy_epoch>clock_timestamp() THEN
    RAISE EXCEPTION 'future trusted policy epoch rejected' USING ERRCODE='23514'; END IF;
  INSERT INTO build_execution.guard_policies(policy_id,project_id,task_id,task_version,
    attempt_id,lease_id,runtime_generation,fence_token,lock_set_sha256,worker_principal_id,
    successor_task_id,successor_task_version,planned_successor_head_sha256,handoff_outbox_id,
    capacity_revision_id,capacity_units,heartbeat_expected_seconds,heartbeat_missing_seconds,
    successor_start_seconds,recovery_seconds,no_progress_seconds,source_evidence_sha256,
    idempotency_key,request_sha256,admitted_at)
  VALUES(expected,p->>'project_id',p->>'task_id',(p->>'task_version')::integer,
    p->>'attempt_id',p->>'lease_id',(p->>'runtime_generation')::bigint,
    (p->>'fence_token')::bigint,p->>'lock_set_sha256',who,p->>'successor_task_id',
    (p->>'successor_task_version')::integer,p->>'planned_successor_head_sha256',
    p->>'handoff_outbox_id',p->>'capacity_revision_id',(p->>'capacity_units')::integer,
    (p->>'heartbeat_expected_seconds')::integer,(p->>'heartbeat_missing_seconds')::integer,
    (p->>'successor_start_seconds')::integer,(p->>'recovery_seconds')::integer,
    (p->>'no_progress_seconds')::integer,p->>'source_evidence_sha256',
    p->>'idempotency_key',p->>'request_sha256',policy_epoch);
  RETURN expected;
END
$function$;

CREATE FUNCTION build_execution.record_guard_observation(p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
DECLARE who text; policy build_execution.guard_policies; prior build_execution.guard_observations;
  latest build_execution.guard_observations; receipt jsonb; lease jsonb; expected text;
  observation_time timestamptz; expected_until timestamptz;
BEGIN
  who:=build_execution.principal('actor');
  IF build_execution.exact_keys(p,ARRAY['observation_id','policy_id','fact_kind',
    'monotonic_sequence','worker_principal_id','subject_lease_id','subject_attempt_id',
    'observed_at','evidence_kind',
    'evidence_sha256','operation_code','operation_expected_until','resource_unit',
    'resource_delta','recovery_status','handoff_outbox_id','planned_head_sha256',
    'idempotency_key','request_sha256']) IS DISTINCT FROM true
    OR p->>'request_sha256'<>build_execution.ctrl007_request_sha(p) THEN
    RAISE EXCEPTION 'invalid guard observation shape or digest' USING ERRCODE='22023'; END IF;
  expected:='GUARD-OBS-'::text||(p->>'request_sha256');
  IF p->>'observation_id'<>expected OR p->>'worker_principal_id'<>who THEN
    RAISE EXCEPTION 'guard observation caller is not authenticated worker' USING ERRCODE='42501'; END IF;
  observation_time:=build_execution.ctrl007_trusted_instant(p->>'observed_at');
  expected_until:=build_execution.ctrl007_trusted_instant(p->>'operation_expected_until');
  IF observation_time>clock_timestamp() OR expected_until<observation_time THEN
    RAISE EXCEPTION 'future, negative, or contradictory guard observation time' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'policy_id',0));
  SELECT * INTO prior FROM build_execution.guard_observations WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF prior.request_sha256<>p->>'request_sha256' THEN
      RAISE EXCEPTION 'changed guard observation replay' USING ERRCODE='23514'; END IF;
    RETURN prior.observation_id;
  END IF;
  SELECT * INTO policy FROM build_execution.guard_policies WHERE policy_id=p->>'policy_id';
  IF policy.policy_id IS NULL OR policy.worker_principal_id<>who THEN
    RAISE EXCEPTION 'unknown or foreign guard policy' USING ERRCODE='42501'; END IF;
  IF observation_time<policy.admitted_at THEN
    RAISE EXCEPTION 'guard observation predates trusted policy epoch' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM build_execution.guard_evaluations
      WHERE policy_id=policy.policy_id AND observed_at>=observation_time) THEN
    RAISE EXCEPTION 'guard observation backdates an existing evaluation' USING ERRCODE='23514'; END IF;
  SELECT * INTO latest FROM build_execution.guard_observations
    WHERE policy_id=policy.policy_id ORDER BY monotonic_sequence DESC LIMIT 1;
  IF latest.observation_id IS NOT NULL AND ((p->>'monotonic_sequence')::bigint<=latest.monotonic_sequence
    OR observation_time<=latest.observed_at) THEN
    RAISE EXCEPTION 'guard observation is reordered or nonmonotonic' USING ERRCODE='23514'; END IF;
  lease:=build_execution.ctrl007_coordinator_snapshot(p->>'subject_lease_id');
  IF p->>'fact_kind'<>'SUCCESSOR_EXECUTION' THEN
    IF p->>'subject_lease_id'<>policy.lease_id OR p->>'subject_attempt_id'<>policy.attempt_id THEN
      RAISE EXCEPTION 'guard fact substituted task lease or attempt' USING ERRCODE='23514'; END IF;
    IF lease IS NULL OR lease->>'task_id'<>policy.task_id OR lease->>'task_version'<>policy.task_version::text
      OR lease->>'attempt_id'<>policy.attempt_id OR lease->>'runtime_generation'<>policy.runtime_generation::text
      OR lease->>'fence_token'<>policy.fence_token::text THEN
      RAISE EXCEPTION 'guard observation stale coordinator fence' USING ERRCODE='55000'; END IF;
  END IF;
  IF p->>'fact_kind'='SUCCESSOR_EXECUTION' THEN
    lease:=build_execution.ctrl007_coordinator_snapshot(p->>'subject_lease_id');
    receipt:=build_execution.ctrl007_receipt_snapshot(p->>'handoff_outbox_id');
    IF policy.handoff_outbox_id='NONE' OR receipt IS NULL
      OR p->>'handoff_outbox_id'<>policy.handoff_outbox_id
      OR receipt->>'successor_task_id'<>policy.successor_task_id
      OR receipt->>'successor_task_version'<>policy.successor_task_version::text
      OR p->>'planned_head_sha256'<>policy.planned_successor_head_sha256
      OR p->>'evidence_sha256'<>policy.planned_successor_head_sha256
      OR lease IS NULL OR lease->>'task_id'<>policy.successor_task_id
      OR lease->>'task_version'<>policy.successor_task_version::text
      OR lease->>'attempt_id'<>p->>'subject_attempt_id' THEN
      RAISE EXCEPTION 'successor execution lacks exact accepted handoff receipt and planned head' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO build_execution.guard_observations(observation_id,policy_id,fact_kind,
    monotonic_sequence,worker_principal_id,subject_lease_id,subject_attempt_id,
    observed_at,evidence_kind,evidence_sha256,
    operation_code,operation_expected_until,resource_unit,resource_delta,recovery_status,
    handoff_outbox_id,planned_head_sha256,idempotency_key,request_sha256)
  VALUES(expected,policy.policy_id,(p->>'fact_kind')::build_execution.ctrl007_fact_kind,
    (p->>'monotonic_sequence')::bigint,who,p->>'subject_lease_id',p->>'subject_attempt_id',
    observation_time,
    p->>'evidence_kind',p->>'evidence_sha256',p->>'operation_code',
    expected_until,p->>'resource_unit',
    (p->>'resource_delta')::integer,p->>'recovery_status',p->>'handoff_outbox_id',
    p->>'planned_head_sha256',p->>'idempotency_key',p->>'request_sha256');
  RETURN expected;
END
$function$;

CREATE FUNCTION build_execution.evaluate_guard(p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
DECLARE who text; policy build_execution.guard_policies; prior build_execution.guard_evaluations;
  previous build_execution.guard_evaluations; hb build_execution.guard_observations;
  progress build_execution.guard_observations; operation build_execution.guard_observations;
  recovery_started build_execution.guard_observations; recovery_done build_execution.guard_observations;
  successor build_execution.guard_observations; receipt jsonb; capacity jsonb;
  resource_total bigint; resource_count bigint;
  at_time timestamptz; state build_execution.ctrl007_state; reason text;
  retry text; retry_at timestamptz; recovery_result text; faraz text; evidence text; expected text;
BEGIN
  who:=build_execution.principal('attestor');
  IF build_execution.exact_keys(p,ARRAY['evaluation_id','policy_id','observed_at',
    'evidence_sha256','idempotency_key','request_sha256']) IS DISTINCT FROM true
    OR p->>'request_sha256'<>build_execution.ctrl007_request_sha(p) THEN
    RAISE EXCEPTION 'invalid guard evaluation shape or digest' USING ERRCODE='22023'; END IF;
  expected:='GUARD-EVAL-'::text||(p->>'request_sha256');
  IF p->>'evaluation_id'<>expected THEN
    RAISE EXCEPTION 'guard evaluation identity mismatch' USING ERRCODE='22023'; END IF;
  at_time:=build_execution.ctrl007_trusted_instant(p->>'observed_at');
  IF at_time>clock_timestamp() THEN
    RAISE EXCEPTION 'future guard evaluation instant rejected' USING ERRCODE='23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'policy_id',0));
  SELECT * INTO prior FROM build_execution.guard_evaluations WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF prior.request_sha256<>p->>'request_sha256' THEN
      RAISE EXCEPTION 'changed guard evaluation replay' USING ERRCODE='23514'; END IF;
    RETURN prior.evaluation_id;
  END IF;
  SELECT * INTO policy FROM build_execution.guard_policies WHERE policy_id=p->>'policy_id';
  IF policy.policy_id IS NULL THEN RAISE EXCEPTION 'unknown guard policy' USING ERRCODE='22023'; END IF;
  IF at_time<policy.admitted_at THEN
    RAISE EXCEPTION 'guard evaluation predates trusted policy epoch' USING ERRCODE='23514'; END IF;
  SELECT * INTO previous FROM build_execution.guard_evaluations
    WHERE policy_id=policy.policy_id ORDER BY observed_at DESC LIMIT 1;
  IF previous.evaluation_id IS NOT NULL AND at_time<=previous.observed_at THEN
    RAISE EXCEPTION 'guard evaluation is reordered' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM build_execution.guard_observations
      WHERE policy_id=policy.policy_id AND observed_at>at_time) THEN
    RAISE EXCEPTION 'future guard fact rejected' USING ERRCODE='23514'; END IF;
  SELECT * INTO hb FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
    AND fact_kind='HEARTBEAT' AND observed_at<=at_time ORDER BY observed_at DESC LIMIT 1;
  SELECT * INTO progress FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
    AND fact_kind='USEFUL_PROGRESS' AND observed_at<=at_time ORDER BY observed_at DESC LIMIT 1;
  SELECT * INTO operation FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
    AND fact_kind='EXPECTED_OPERATION' AND observed_at<=at_time ORDER BY observed_at DESC LIMIT 1;
  SELECT * INTO recovery_started FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
    AND fact_kind='RECOVERY_OBSERVATION' AND recovery_status='STARTED' AND observed_at<=at_time
    ORDER BY observed_at DESC LIMIT 1;
  SELECT * INTO recovery_done FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
    AND fact_kind='RECOVERY_OBSERVATION' AND recovery_status='COMPLETED' AND observed_at<=at_time
    ORDER BY observed_at DESC LIMIT 1;
  SELECT * INTO successor FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
    AND fact_kind='SUCCESSOR_EXECUTION' AND observed_at<=at_time ORDER BY observed_at DESC LIMIT 1;
  SELECT count(*),coalesce(sum(resource_delta),0) INTO resource_count,resource_total
    FROM build_execution.guard_observations WHERE policy_id=policy.policy_id
      AND fact_kind='RESOURCE_USAGE' AND observed_at<=at_time;
  capacity:=build_execution.ctrl007_capacity_snapshot(policy.capacity_revision_id);
  receipt:=CASE WHEN policy.handoff_outbox_id='NONE' THEN NULL
    ELSE build_execution.ctrl007_receipt_snapshot(policy.handoff_outbox_id) END;
  recovery_result:=CASE WHEN recovery_done.observation_id IS NOT NULL
      AND (recovery_started.observation_id IS NULL OR recovery_done.observed_at>=recovery_started.observed_at)
    THEN 'COMPLETED' WHEN recovery_started.observation_id IS NOT NULL THEN 'STARTED' ELSE 'NOT_ATTEMPTED' END;
  faraz:='NOTHING';
  IF capacity IS NULL OR resource_count=0
      OR capacity->>'resource_class'<>'INCLUDED_ZERO_COST'
      OR capacity->>'capacity_units'<>policy.capacity_units::text
      OR capacity->>'additional_spend_usd_micros'<>'0'
      OR EXISTS(SELECT FROM build_execution.guard_observations
        WHERE policy_id=policy.policy_id AND fact_kind='RESOURCE_USAGE'
          AND observed_at<=at_time AND (resource_unit<>'INCLUDED_UNIT' OR resource_delta<0)) THEN
    state:='RESOURCE_UNKNOWN';reason:='INCLUDED_RESOURCE_EVIDENCE_UNKNOWN';retry:='ON_CAPACITY_EVIDENCE';
  ELSIF resource_total>=policy.capacity_units THEN
    state:='RESOURCE_EXHAUSTED';reason:='INCLUDED_RESOURCE_CAPACITY_EXHAUSTED';
    retry:='ON_INCLUDED_CAPACITY_REVISION';faraz:='INCLUDED_CAPACITY_DECISION_REQUIRED';
  ELSIF recovery_started.observation_id IS NOT NULL
      AND (recovery_done.observation_id IS NULL OR recovery_done.observed_at<recovery_started.observed_at)
      AND at_time-recovery_started.observed_at>make_interval(secs=>policy.recovery_seconds) THEN
    state:='RECOVERY_OVERDUE';reason:='RECOVERY_DEADLINE_EXCEEDED';retry:='ON_RECOVERY_RESULT';
  ELSIF hb.observation_id IS NULL OR at_time-hb.observed_at>make_interval(secs=>policy.heartbeat_missing_seconds) THEN
    state:='HEARTBEAT_MISSING';reason:='HEARTBEAT_DEADLINE_EXCEEDED';retry:='ON_HEARTBEAT';
  ELSIF receipt IS NOT NULL AND successor.observation_id IS NULL
      AND receipt->>'consumed_at' IS NOT NULL
      AND at_time-(receipt->>'consumed_at')::timestamptz>make_interval(secs=>policy.successor_start_seconds) THEN
    state:='SUCCESSOR_START_LATE';reason:='SUCCESSOR_START_DEADLINE_EXCEEDED';retry:='ON_SUCCESSOR_LEASE';
  ELSIF (progress.observation_id IS NULL
      AND at_time-policy.admitted_at>make_interval(secs=>policy.no_progress_seconds)
      OR progress.observation_id IS NOT NULL
      AND at_time-progress.observed_at>make_interval(secs=>policy.no_progress_seconds))
      AND NOT (operation.observation_id IS NOT NULL AND operation.operation_expected_until>=at_time) THEN
    state:='NO_USEFUL_PROGRESS';reason:='USEFUL_PROGRESS_DEADLINE_EXCEEDED';
    retry:='ON_USEFUL_PROGRESS_OR_EXPECTED_DURATION';
  ELSE
    state:='HEALTHY';reason:='WITHIN_POLICY';retry:='NEXT_OBSERVATION';
  END IF;
  retry_at:=at_time+interval '1 second';
  evidence:=build_execution.sha256_json(jsonb_build_object(
    'policy_request_sha256',policy.request_sha256,'evaluation_evidence_sha256',p->>'evidence_sha256',
    'heartbeat',coalesce(hb.evidence_sha256,'NONE'),'progress',coalesce(progress.evidence_sha256,'NONE'),
    'operation',coalesce(operation.evidence_sha256,'NONE'),
    'recovery_started',coalesce(recovery_started.evidence_sha256,'NONE'),
    'recovery_done',coalesce(recovery_done.evidence_sha256,'NONE'),
    'successor',coalesce(successor.evidence_sha256,'NONE'),'resource_total',resource_total,
    'receipt',coalesce(receipt->>'receipt_sha256','NONE'),'state',state,
    'heartbeat_expected_seconds',policy.heartbeat_expected_seconds,
    'heartbeat_missing_seconds',policy.heartbeat_missing_seconds,
    'successor_start_seconds',policy.successor_start_seconds,
    'recovery_seconds',policy.recovery_seconds,
    'no_progress_seconds',policy.no_progress_seconds));
  INSERT INTO build_execution.guard_evaluations(evaluation_id,policy_id,evaluator_principal_id,
    observed_at,derived_state,state_reason_code,evidence_set_sha256,
    last_useful_evidence_sha256,last_useful_at,recovery_result_code,retry_condition_code,
    retry_after,faraz_action_code,other_work_code,idempotency_key,request_sha256)
  VALUES(expected,policy.policy_id,who,at_time,state,reason,evidence,
    coalesce(progress.evidence_sha256,policy.source_evidence_sha256),
    coalesce(progress.observed_at,policy.admitted_at),recovery_result,retry,retry_at,faraz,
    'CONTINUE_INDEPENDENT_ELIGIBLE_WORK',p->>'idempotency_key',p->>'request_sha256');
  RETURN expected;
END
$function$;

CREATE FUNCTION build_execution.record_guard_incident(p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
DECLARE who text; evaluation build_execution.guard_evaluations; policy build_execution.guard_policies;
  prior build_execution.guard_incident_callbacks; incident build_execution.guard_incidents;
  material text; iid text; cid text; version integer;
BEGIN
  who:=build_execution.principal('attestor');
  IF build_execution.exact_keys(p,ARRAY['evaluation_id','incident_evidence_sha256',
    'idempotency_key','request_sha256']) IS DISTINCT FROM true
    OR p->>'request_sha256'<>build_execution.ctrl007_request_sha(p) THEN
    RAISE EXCEPTION 'invalid guard incident callback' USING ERRCODE='22023'; END IF;
  SELECT * INTO evaluation FROM build_execution.guard_evaluations
    WHERE evaluation_id=p->>'evaluation_id';
  SELECT * INTO policy FROM build_execution.guard_policies WHERE policy_id=evaluation.policy_id;
  IF evaluation.evaluation_id IS NULL OR p->>'incident_evidence_sha256'!~'^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'unknown evaluation or unsafe incident evidence' USING ERRCODE='22023'; END IF;
  -- Serialize the material incident stream, not a caller-chosen replay key.
  -- This protects both duplicate suppression and consecutive version allocation.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('ctrl007-incident-stream:'||policy.policy_id,0));
  SELECT * INTO prior FROM build_execution.guard_incident_callbacks
    WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF prior.request_sha256<>p->>'request_sha256' THEN
      RAISE EXCEPTION 'changed guard incident callback replay' USING ERRCODE='23514'; END IF;
    RETURN prior.incident_id;
  END IF;
  material:=build_execution.sha256_json(jsonb_build_object('project',policy.project_id,
    'task_id',policy.task_id,'task_version',policy.task_version,'attempt_id',policy.attempt_id,
    'lease_id',policy.lease_id,'runtime_generation',policy.runtime_generation,
    'fence_token',policy.fence_token,'state',evaluation.derived_state,
    'evidence_set_sha256',evaluation.evidence_set_sha256,
    'retry_condition_code',evaluation.retry_condition_code,
    'faraz_action_code',evaluation.faraz_action_code,
    'incident_evidence_sha256',p->>'incident_evidence_sha256'));
  SELECT * INTO incident FROM build_execution.guard_incidents WHERE material_state_sha256=material;
  IF NOT FOUND THEN
    SELECT coalesce(max(incident_version),0)+1 INTO version
      FROM build_execution.guard_incidents WHERE policy_id=policy.policy_id;
    iid:='GUARD-INCIDENT-'||material;
    INSERT INTO build_execution.guard_incidents VALUES(iid,evaluation.evaluation_id,policy.policy_id,
      version,material,p->>'incident_evidence_sha256',evaluation.retry_condition_code,
      evaluation.faraz_action_code,clock_timestamp());
  ELSE iid:=incident.incident_id;
  END IF;
  cid:='GUARD-CALLBACK-'::text||(p->>'request_sha256');
  INSERT INTO build_execution.guard_incident_callbacks VALUES(cid,iid,evaluation.evaluation_id,
    incident.incident_id IS NOT NULL,p->>'idempotency_key',p->>'request_sha256',clock_timestamp());
  RETURN iid;
END
$function$;

CREATE VIEW build_execution.guard_incident_projection
WITH (security_barrier=true) AS
SELECT i.incident_id,i.incident_version,p.project_id project,p.task_id,p.task_version,
  p.attempt_id,p.lease_id,p.runtime_generation,p.fence_token,
  e.derived_state exact_verified_state,e.last_useful_evidence_sha256,
  e.last_useful_at,e.state_reason_code why_stopped_or_unobservable,
  e.recovery_result_code recovery_attempted_and_result,e.other_work_code other_approved_work,
  e.faraz_action_code action_needed_from_faraz,e.retry_condition_code automatic_retry_condition,
  e.retry_after,e.evidence_set_sha256,i.incident_evidence_sha256
FROM build_execution.guard_incidents i
JOIN build_execution.guard_evaluations e
  ON e.evaluation_id=i.evaluation_id AND e.policy_id=i.policy_id
JOIN build_execution.guard_policies p ON p.policy_id=i.policy_id;

DO $seal$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['guard_policies','guard_observations','guard_evaluations',
    'guard_incidents','guard_incident_callbacks'] LOOP
    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_execution_guardian',t);
    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl007_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl007_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t);
  END LOOP;
END $seal$;

ALTER TYPE build_execution.ctrl007_fact_kind OWNER TO veroxa_execution_guardian;
ALTER TYPE build_execution.ctrl007_state OWNER TO veroxa_execution_guardian;
ALTER VIEW build_control.ctrl007_coordinator_source OWNER TO veroxa_coordinator_guardian;
ALTER VIEW build_control.ctrl007_capacity_source OWNER TO veroxa_coordinator_guardian;
ALTER VIEW build_execution.ctrl007_receipt_source OWNER TO veroxa_execution_guardian;
ALTER VIEW build_execution.guard_incident_projection OWNER TO veroxa_execution_guardian;

ALTER FUNCTION build_execution.ctrl007_coordinator_snapshot(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl007_capacity_snapshot(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl007_receipt_snapshot(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl007_request_sha(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl007_trusted_instant(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.admit_guard_policy(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.record_guard_observation(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.evaluate_guard(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.record_guard_incident(jsonb) OWNER TO veroxa_execution_guardian;

REVOKE ALL ON TABLE build_execution.guard_policies,build_execution.guard_observations,
  build_execution.guard_evaluations,build_execution.guard_incidents,
  build_execution.guard_incident_callbacks,build_execution.guard_incident_projection,
  build_execution.ctrl007_receipt_source,build_control.ctrl007_coordinator_source,
  build_control.ctrl007_capacity_source FROM PUBLIC;
REVOKE ALL ON FUNCTION build_execution.ctrl007_coordinator_snapshot(text),
  build_execution.ctrl007_capacity_snapshot(text),build_execution.ctrl007_receipt_snapshot(text),
  build_execution.ctrl007_request_sha(jsonb),build_execution.ctrl007_trusted_instant(text),
  build_execution.admit_guard_policy(jsonb),
  build_execution.record_guard_observation(jsonb),build_execution.evaluate_guard(jsonb),
  build_execution.record_guard_incident(jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION build_execution.admit_guard_policy(jsonb),
  build_execution.record_guard_observation(jsonb) TO veroxa_action_actor;
GRANT EXECUTE ON FUNCTION build_execution.evaluate_guard(jsonb),
  build_execution.record_guard_incident(jsonb) TO veroxa_action_attestor;
GRANT SELECT ON TABLE build_control.ctrl007_coordinator_source,
  build_control.ctrl007_capacity_source TO veroxa_execution_guardian;

ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian IN SCHEMA build_execution
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian IN SCHEMA build_execution
  REVOKE ALL ON TABLES FROM PUBLIC;
