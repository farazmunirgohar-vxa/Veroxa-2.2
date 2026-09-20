-- CTRL-005: authenticated execution evidence and atomic PASS bridge, PostgreSQL 17.
-- This migration composes CTRL-002 closeout, CTRL-003 leases, and CTRL-004
-- action authority. It does not create a second scheduler or execution engine.

DO $roles$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'veroxa_execution_guardian') THEN
    RAISE EXCEPTION 'unexpected pre-existing execution guardian' USING ERRCODE = '55000';
  END IF;
  CREATE ROLE veroxa_execution_guardian NOLOGIN NOSUPERUSER NOCREATEDB
    NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
END $roles$;

CREATE SCHEMA build_execution AUTHORIZATION veroxa_execution_guardian;
REVOKE ALL ON SCHEMA build_execution FROM PUBLIC;

-- Narrow guardian-owned read adapters preserve predecessor RLS boundaries.
-- They expose only booleans or exact immutable identifiers needed by CTRL-005.
CREATE FUNCTION build_action.ctrl005_binding_live(
  p_authorization_id text,p_authorization_version integer,p_request_id text,
  p_actor_id text,p_lease_id text,p_task_id text,p_task_version integer,
  p_wave_id text,p_control_epoch bigint
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_action SET row_security=off AS $function$
DECLARE g build_action.grants; d build_action.decisions;
BEGIN
  SELECT * INTO g FROM build_action.grants WHERE authorization_id=p_authorization_id AND version=p_authorization_version;
  SELECT * INTO d FROM build_action.decisions WHERE request_id=p_request_id;
  RETURN coalesce(g.authorization_id IS NOT NULL AND d.request_id IS NOT NULL
    AND d.authorization_id=g.authorization_id AND d.authorization_version=g.version
    AND d.response->>'state'='active' AND d.response->>'authorization_id'=g.authorization_id
    AND (d.response->>'version')::integer=g.version AND d.response->>'request_id'=d.request_id
    AND d.actor_id=p_actor_id AND g.actor_id=p_actor_id AND g.task_id=p_task_id
    AND g.task_version=p_task_version AND g.wave_id=p_wave_id AND g.control_epoch=p_control_epoch
    AND g.coordinator->>'lease_id'=p_lease_id AND build_action.context_live(g),false);
END
$function$;

CREATE FUNCTION build_action.ctrl005_settlement_receipt(p_request_id text,p_actor_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_action SET row_security=off AS $function$
  SELECT CASE WHEN s.request_id IS NULL THEN NULL ELSE jsonb_build_object(
    'request_id',s.request_id,'actor_id',s.actor_id,'outcome',s.outcome,
    'receipt_sha256',s.receipt_sha256) END
  FROM (SELECT p_request_id request_id) q
  LEFT JOIN build_action.settlements s ON s.request_id=q.request_id AND s.actor_id=p_actor_id
$function$;

CREATE FUNCTION build_control.ctrl005_coordinator_binding_live(
  p_lease_id text,p_task_id text,p_task_version integer,p_attempt_id text,
  p_runtime_generation bigint,p_leader_fence_token bigint,p_fence_token bigint,
  p_authorization_id text,p_authorization_version integer,p_action_class text,p_lock_set_sha256 text
) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
  SELECT coalesce(EXISTS(SELECT FROM build_control.coordinator_leases l
    WHERE l.lease_id=p_lease_id AND l.task_id=p_task_id AND l.task_version=p_task_version
      AND l.attempt_id=p_attempt_id AND l.runtime_generation=p_runtime_generation
      AND l.leader_fence_token=p_leader_fence_token AND l.fence_token=p_fence_token
      AND l.authorization_record_id=p_authorization_id AND l.authorization_version=p_authorization_version
      AND l.action_class=p_action_class AND l.lock_set_sha256=p_lock_set_sha256
      AND build_control.coordinator_runtime_live(l.lease_id)),false)
$function$;

CREATE FUNCTION build_control.ctrl005_successor_planned(p_task_id text,p_version integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
  SELECT coalesce(EXISTS(SELECT FROM build_control.task_versions
    WHERE task_id=p_task_id AND version=p_version AND status='planned'
      AND NOT EXISTS (SELECT FROM build_control.task_versions newer
        WHERE newer.task_id=p_task_id AND newer.version>p_version)),false)
$function$;

CREATE FUNCTION build_control.ctrl005_lock_closeout_scope(
  p_wave_id text,p_control_epoch bigint,p_authorization_record_id text,
  p_current_state_record_id text,p_task_id text,p_successor_task_id text
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
DECLARE program_value text; identity_value text;
BEGIN
  SELECT program_id INTO program_value FROM build_control.wave_identities
    WHERE wave_id=p_wave_id AND control_epoch=p_control_epoch;
  IF program_value IS NULL THEN RAISE EXCEPTION 'unknown exact closeout wave' USING ERRCODE='55000'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(program_value,0));
  FOR identity_value IN SELECT identity FROM unnest(ARRAY[
    p_authorization_record_id,p_current_state_record_id,p_task_id,p_successor_task_id
  ]) locked(identity) ORDER BY identity LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(identity_value,0));
  END LOOP;
END
$function$;

CREATE FUNCTION build_control.ctrl005_transition_verified_candidate(
  p_task_id text,p_planned_version integer,p_candidate_version integer,p_binding_sha256 text
) RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
DECLARE head build_control.task_versions; reason_value text;
BEGIN
  IF p_candidate_version<>p_planned_version+1 OR p_binding_sha256!~'^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid verified-candidate transition identity' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_task_id,0));
  SELECT * INTO head FROM build_control.task_versions WHERE task_id=p_task_id
    ORDER BY version DESC LIMIT 1 FOR UPDATE;
  reason_value:='CTRL005 exact verified candidate '||p_binding_sha256;
  IF head.version=p_candidate_version AND head.status='verified_candidate' THEN
    IF head.supersedes_version<>p_planned_version OR head.supersession_reason<>reason_value THEN
      RAISE EXCEPTION 'changed verified-candidate transition replay' USING ERRCODE='23514'; END IF;
    RETURN head.version;
  END IF;
  IF head.version IS DISTINCT FROM p_planned_version OR head.status IS DISTINCT FROM 'planned' THEN
    RAISE EXCEPTION 'task is not the exact planned version' USING ERRCODE='55000'; END IF;
  INSERT INTO build_control.task_versions(task_id,version,status,supersedes_version,supersession_reason,recorded_at)
  VALUES(p_task_id,p_candidate_version,'verified_candidate',p_planned_version,reason_value,clock_timestamp());
  RETURN p_candidate_version;
END
$function$;

CREATE FUNCTION build_control.ctrl005_outbox_id(p_event_id text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
  SELECT outbox_id FROM build_control.task_outbox_events WHERE event_id=p_event_id
$function$;

CREATE FUNCTION build_control.ctrl005_outbox_binding(
  p_outbox_id text,p_event_id text,p_event_sha256 text,p_successor_task_id text,p_successor_task_version integer
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
  SELECT coalesce(EXISTS(
    SELECT FROM build_control.task_outbox_events o
    JOIN build_control.task_transition_events e USING(event_id,event_sha256)
    WHERE o.outbox_id=p_outbox_id AND o.event_id=p_event_id AND o.event_sha256=p_event_sha256
      AND o.topic='build_control.task.passed.successor_projection.v1' AND o.contract_version=1
      AND e.successor_task_id=p_successor_task_id AND e.successor_task_version=p_successor_task_version
  ),false)
$function$;

CREATE TYPE build_execution.journal_stage AS ENUM (
  'INTENT_RECORDED',
  'AUTHORITY_AND_FENCE_RECHECKED',
  'ACTION_ATTEMPTED',
  'RESULT_RECORDED',
  'TARGET_READ_BACK',
  'SETTLED'
);

CREATE TABLE build_execution.execution_attempts (
  execution_attempt_id text PRIMARY KEY,
  executor_principal_id text NOT NULL,
  task_id text NOT NULL,
  planned_task_version integer NOT NULL,
  candidate_task_version integer NOT NULL,
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  coordinator_lease_id text NOT NULL UNIQUE,
  coordinator_attempt_id text NOT NULL,
  runtime_generation bigint NOT NULL,
  leader_fence_token bigint NOT NULL,
  fence_token bigint NOT NULL,
  coordinator_authorization_id text NOT NULL,
  coordinator_authorization_version integer NOT NULL,
  coordinator_action_class text NOT NULL,
  lock_set_sha256 text NOT NULL,
  action_authorization_id text NOT NULL,
  action_authorization_version integer NOT NULL,
  action_request_id text NOT NULL UNIQUE,
  candidate_source_commit text NOT NULL,
  candidate_source_tree text NOT NULL,
  candidate_sha256 text NOT NULL,
  evidence_manifest_sha256 text NOT NULL,
  pass_authorization_record_id text NOT NULL,
  pass_authorization_version integer NOT NULL,
  pass_authorization_semantic_version text NOT NULL,
  pass_authorization_record_sha256 text NOT NULL,
  evidence_id text NOT NULL UNIQUE,
  workflow_run_id bigint NOT NULL,
  workflow_job_id bigint NOT NULL,
  current_state_record_id text NOT NULL,
  current_state_version integer NOT NULL,
  current_state_semantic_version text NOT NULL,
  current_state_record_sha256 text NOT NULL,
  intent_sha256 text NOT NULL,
  request jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT execution_attempt_identity CHECK (
    execution_attempt_id ~ '^EXEC-ATTEMPT-[A-Z0-9-]{3,120}$'
    AND coordinator_lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
    AND coordinator_attempt_id ~ '^ATTEMPT-[A-Z0-9-]{3,120}$'
    AND action_request_id ~ '^REQUEST-[A-Z0-9-]{3,80}$'
    AND evidence_id ~ '^EVIDENCE-[A-Z0-9-]{3,120}$'
  ),
  CONSTRAINT execution_attempt_numbers CHECK (
    planned_task_version > 0 AND candidate_task_version = planned_task_version + 1
    AND successor_task_version > 0 AND control_epoch > 0
    AND runtime_generation > 0 AND leader_fence_token > 0 AND fence_token > 0
    AND coordinator_authorization_version > 0 AND action_authorization_version > 0
    AND pass_authorization_version > 0 AND workflow_run_id > 0
    AND workflow_job_id > 0 AND current_state_version > 0
  ),
  CONSTRAINT execution_attempt_hashes CHECK (
    lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND candidate_source_commit ~ '^[0-9a-f]{40}$'
    AND candidate_source_tree ~ '^[0-9a-f]{40}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$'
    AND evidence_manifest_sha256 ~ '^[0-9a-f]{64}$'
    AND pass_authorization_record_sha256 ~ '^[0-9a-f]{64}$'
    AND current_state_record_sha256 ~ '^[0-9a-f]{64}$'
    AND intent_sha256 ~ '^[0-9a-f]{64}$'
  )
);

CREATE TABLE build_execution.execution_action_journal (
  execution_attempt_id text NOT NULL REFERENCES build_execution.execution_attempts(execution_attempt_id),
  stage_ordinal integer NOT NULL CHECK (stage_ordinal BETWEEN 1 AND 6),
  stage build_execution.journal_stage NOT NULL,
  executor_principal_id text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('READY', 'PASS')),
  payload jsonb NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  previous_entry_sha256 text,
  entry_sha256 text NOT NULL CHECK (entry_sha256 ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (execution_attempt_id, stage_ordinal),
  UNIQUE (execution_attempt_id, stage),
  CHECK ((stage_ordinal = 1 AND previous_entry_sha256 IS NULL)
    OR (stage_ordinal > 1 AND previous_entry_sha256 ~ '^[0-9a-f]{64}$'))
);

CREATE TABLE build_execution.execution_verifications (
  execution_attempt_id text PRIMARY KEY REFERENCES build_execution.execution_attempts(execution_attempt_id),
  verifier_principal_id text NOT NULL,
  candidate_sha256 text NOT NULL CHECK (candidate_sha256 ~ '^[0-9a-f]{64}$'),
  evidence_manifest_sha256 text NOT NULL CHECK (evidence_manifest_sha256 ~ '^[0-9a-f]{64}$'),
  result_sha256 text NOT NULL CHECK (result_sha256 ~ '^[0-9a-f]{64}$'),
  readback_sha256 text NOT NULL CHECK (readback_sha256 ~ '^[0-9a-f]{64}$'),
  test_manifest_sha256 text NOT NULL CHECK (test_manifest_sha256 ~ '^[0-9a-f]{64}$'),
  tests_total integer NOT NULL CHECK (tests_total > 0),
  tests_passed integer NOT NULL CHECK (tests_passed > 0),
  tests_failed integer NOT NULL CHECK (tests_failed = 0),
  tests_skipped integer NOT NULL CHECK (tests_skipped = 0),
  review_sha256 text NOT NULL CHECK (review_sha256 ~ '^[0-9a-f]{64}$'),
  verifier_comment_id bigint NOT NULL CHECK (verifier_comment_id > 0),
  journal_binding_sha256 text NOT NULL CHECK (journal_binding_sha256 ~ '^[0-9a-f]{64}$'),
  attestation_sha256 text NOT NULL UNIQUE CHECK (attestation_sha256 ~ '^[0-9a-f]{64}$'),
  attested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (tests_passed = tests_total)
);

CREATE TABLE build_execution.execution_closeout_links (
  execution_attempt_id text PRIMARY KEY REFERENCES build_execution.execution_attempts(execution_attempt_id),
  release_event_id text NOT NULL UNIQUE,
  pass_event_id text NOT NULL UNIQUE,
  outbox_id text NOT NULL UNIQUE,
  verification_sha256 text NOT NULL CHECK (verification_sha256 ~ '^[0-9a-f]{64}$'),
  journal_binding_sha256 text NOT NULL CHECK (journal_binding_sha256 ~ '^[0-9a-f]{64}$'),
  bundle_sha256 text NOT NULL UNIQUE CHECK (bundle_sha256 ~ '^[0-9a-f]{64}$'),
  closed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE build_execution.successor_outbox_receipts (
  outbox_id text PRIMARY KEY,
  pass_event_id text NOT NULL UNIQUE,
  event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[0-9a-f]{64}$'),
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL CHECK (successor_task_version > 0),
  consumer_principal_id text NOT NULL,
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[0-9a-f]{64}$'),
  consumed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION build_execution.exact_keys(p jsonb, p_keys text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER
SET search_path = pg_catalog, build_execution AS $function$
  SELECT CASE WHEN p IS NULL OR jsonb_typeof(p) <> 'object' THEN false ELSE
    (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k) =
      (SELECT array_agg(k ORDER BY k) FROM unnest(p_keys) k)
    AND NOT EXISTS (SELECT FROM jsonb_each(p) x WHERE x.value = 'null'::jsonb)
  END
$function$;

CREATE FUNCTION build_execution.sha256_json(p jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, build_execution AS $function$
  SELECT encode(sha256(convert_to(p::text, 'UTF8')), 'hex')
$function$;

CREATE FUNCTION build_execution.principal(p_kind text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution SET row_security = off AS $function$
DECLARE who text;
BEGIN
  IF p_kind NOT IN ('actor','attestor') THEN RAISE EXCEPTION 'invalid execution principal kind' USING ERRCODE='22023'; END IF;
  RETURN build_action.principal(p_kind);
END
$function$;

CREATE FUNCTION build_execution.entry_sha(
  p_attempt text, p_ordinal integer, p_stage text, p_executor text,
  p_outcome text, p_payload_sha text, p_previous text, p_recorded_at timestamptz
) RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, build_execution AS $function$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'attempt', p_attempt, 'ordinal', p_ordinal, 'stage', p_stage,
    'executor', p_executor, 'outcome', p_outcome,
    'payload_sha256', p_payload_sha, 'previous_entry_sha256', p_previous,
    'recorded_at_utc', to_char(p_recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  )::text, 'UTF8')), 'hex')
$function$;

CREATE FUNCTION build_execution.stage_payload_valid(
  a build_execution.execution_attempts,
  p_stage build_execution.journal_stage,
  p jsonb
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, build_execution, build_action SET row_security = off AS $function$
DECLARE r jsonb; s jsonb;
BEGIN
  CASE p_stage
  WHEN 'INTENT_RECORDED' THEN
    RETURN build_execution.exact_keys(p, ARRAY['kind','intent_sha256','candidate_sha256','evidence_manifest_sha256','planned_task_version','candidate_task_version'])
      AND p->>'kind' = 'INTENT_RECORDED' AND p->>'intent_sha256' = a.intent_sha256
      AND p->>'candidate_sha256' = a.candidate_sha256
      AND p->>'evidence_manifest_sha256' = a.evidence_manifest_sha256
      AND p->>'planned_task_version'=a.planned_task_version::text
      AND p->>'candidate_task_version'=a.candidate_task_version::text
      AND jsonb_typeof(p->'planned_task_version')='number'
      AND jsonb_typeof(p->'candidate_task_version')='number';
  WHEN 'AUTHORITY_AND_FENCE_RECHECKED' THEN
    RETURN build_execution.exact_keys(p, ARRAY['kind','lease_id','runtime_generation','leader_fence_token','fence_token','authorization_id','authorization_version','action_authorization_id','action_authorization_version','lock_set_sha256'])
      AND p->>'kind' = 'AUTHORITY_AND_FENCE_RECHECKED'
      AND p->>'lease_id' = a.coordinator_lease_id
      AND p->>'runtime_generation' = a.runtime_generation::text
      AND p->>'leader_fence_token' = a.leader_fence_token::text
      AND p->>'fence_token' = a.fence_token::text
      AND p->>'authorization_id' = a.coordinator_authorization_id
      AND p->>'authorization_version' = a.coordinator_authorization_version::text
      AND p->>'action_authorization_id' = a.action_authorization_id
      AND p->>'action_authorization_version' = a.action_authorization_version::text
      AND p->>'lock_set_sha256' = a.lock_set_sha256
      AND jsonb_typeof(p->'runtime_generation')='number'
      AND jsonb_typeof(p->'leader_fence_token')='number'
      AND jsonb_typeof(p->'fence_token')='number'
      AND jsonb_typeof(p->'authorization_version')='number'
      AND jsonb_typeof(p->'action_authorization_version')='number';
  WHEN 'ACTION_ATTEMPTED' THEN
    RETURN build_execution.exact_keys(p, ARRAY['kind','action_request_id','attempted'])
      AND p->>'kind' = 'ACTION_ATTEMPTED' AND p->>'action_request_id' = a.action_request_id
      AND p->'attempted' = 'true'::jsonb;
  WHEN 'RESULT_RECORDED' THEN
    RETURN build_execution.exact_keys(p, ARRAY['kind','decision','result_sha256','test_manifest_sha256','tests_total','tests_passed','tests_failed','tests_skipped'])
      AND p->>'kind' = 'RESULT_RECORDED' AND p->>'decision' = 'PASS'
      AND p->>'result_sha256' ~ '^[0-9a-f]{64}$'
      AND p->>'test_manifest_sha256' ~ '^[0-9a-f]{64}$'
      AND jsonb_typeof(p->'tests_total') = 'number' AND (p->>'tests_total') ~ '^[1-9][0-9]*$'
      AND jsonb_typeof(p->'tests_passed') = 'number'
      AND jsonb_typeof(p->'tests_failed') = 'number'
      AND jsonb_typeof(p->'tests_skipped') = 'number'
      AND p->>'tests_passed' = p->>'tests_total'
      AND p->>'tests_failed' = '0' AND p->>'tests_skipped' = '0';
  WHEN 'TARGET_READ_BACK' THEN
    SELECT payload INTO r FROM build_execution.execution_action_journal
      WHERE execution_attempt_id = a.execution_attempt_id AND stage_ordinal = 4;
    RETURN build_execution.exact_keys(p, ARRAY['kind','decision','result_sha256','readback_sha256','candidate_sha256','evidence_manifest_sha256'])
      AND p->>'kind' = 'TARGET_READ_BACK' AND p->>'decision' = 'PASS'
      AND p->>'result_sha256' = r->>'result_sha256'
      AND p->>'readback_sha256' ~ '^[0-9a-f]{64}$'
      AND p->>'candidate_sha256' = a.candidate_sha256
      AND p->>'evidence_manifest_sha256' = a.evidence_manifest_sha256;
  WHEN 'SETTLED' THEN
    s:=build_action.ctrl005_settlement_receipt(a.action_request_id,a.executor_principal_id);
    RETURN build_execution.exact_keys(p, ARRAY['kind','action_request_id','settlement_outcome','settlement_receipt_sha256'])
      AND p->>'kind' = 'SETTLED' AND p->>'action_request_id' = a.action_request_id
      AND p->>'settlement_outcome' = 'consumed'
      AND s IS NOT NULL AND s->>'outcome' = 'consumed'
      AND p->>'settlement_receipt_sha256' = s->>'receipt_sha256';
  END CASE;
  RETURN false;
END
$function$;

CREATE FUNCTION build_execution.assert_live(a build_execution.execution_attempts)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution, build_control, build_action SET row_security = off AS $function$
BEGIN
  IF build_control.ctrl005_coordinator_binding_live(
    a.coordinator_lease_id,a.task_id,a.planned_task_version,a.coordinator_attempt_id,
    a.runtime_generation,a.leader_fence_token,a.fence_token,a.coordinator_authorization_id,
    a.coordinator_authorization_version,a.coordinator_action_class,a.lock_set_sha256
  ) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'stale lease, generation, fence, authority, or lock set' USING ERRCODE = '55000';
  END IF;
  IF build_action.ctrl005_binding_live(a.action_authorization_id,a.action_authorization_version,
    a.action_request_id,a.executor_principal_id,a.coordinator_lease_id,a.task_id,
    a.planned_task_version,a.wave_id,a.control_epoch) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'stale or contradictory action authority' USING ERRCODE = '42501';
  END IF;
END
$function$;

CREATE FUNCTION build_execution.record_execution_attempt(p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution, build_control, build_action SET row_security = off AS $function$
DECLARE who text; a build_execution.execution_attempts; prior build_execution.execution_attempts;
  payload jsonb; now_at timestamptz; payload_sha text; entry_sha_value text;
BEGIN
  who := build_execution.principal('actor');
  IF build_execution.exact_keys(p, ARRAY[
    'execution_attempt_id','task_id','planned_task_version','candidate_task_version','successor_task_id','successor_task_version','wave_id','control_epoch',
    'coordinator_lease_id','coordinator_attempt_id','runtime_generation','leader_fence_token','fence_token',
    'coordinator_authorization_id','coordinator_authorization_version','coordinator_action_class','lock_set_sha256',
    'action_authorization_id','action_authorization_version','action_request_id','candidate_source_commit','candidate_source_tree',
    'candidate_sha256','evidence_manifest_sha256','pass_authorization_record_id','pass_authorization_version',
    'pass_authorization_semantic_version','pass_authorization_record_sha256','evidence_id','workflow_run_id','workflow_job_id',
    'current_state_record_id','current_state_version','current_state_semantic_version','current_state_record_sha256','intent_sha256'
  ]) IS DISTINCT FROM true THEN RAISE EXCEPTION 'malformed execution attempt' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'task_id', 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'coordinator_lease_id', 0));
  SELECT * INTO prior FROM build_execution.execution_attempts WHERE execution_attempt_id = p->>'execution_attempt_id';
  IF FOUND THEN
    IF prior.executor_principal_id <> who OR prior.request IS DISTINCT FROM p THEN
      RAISE EXCEPTION 'changed execution attempt replay' USING ERRCODE = '23514';
    END IF;
    RETURN prior.execution_attempt_id;
  END IF;
  INSERT INTO build_execution.execution_attempts (
    execution_attempt_id,executor_principal_id,task_id,planned_task_version,candidate_task_version,successor_task_id,successor_task_version,wave_id,control_epoch,
    coordinator_lease_id,coordinator_attempt_id,runtime_generation,leader_fence_token,fence_token,coordinator_authorization_id,
    coordinator_authorization_version,coordinator_action_class,lock_set_sha256,action_authorization_id,action_authorization_version,
    action_request_id,candidate_source_commit,candidate_source_tree,candidate_sha256,evidence_manifest_sha256,
    pass_authorization_record_id,pass_authorization_version,pass_authorization_semantic_version,pass_authorization_record_sha256,
    evidence_id,workflow_run_id,workflow_job_id,current_state_record_id,current_state_version,current_state_semantic_version,
    current_state_record_sha256,intent_sha256,request
  ) VALUES (
    p->>'execution_attempt_id',who,p->>'task_id',(p->>'planned_task_version')::integer,(p->>'candidate_task_version')::integer,p->>'successor_task_id',(p->>'successor_task_version')::integer,p->>'wave_id',(p->>'control_epoch')::bigint,
    p->>'coordinator_lease_id',p->>'coordinator_attempt_id',(p->>'runtime_generation')::bigint,(p->>'leader_fence_token')::bigint,(p->>'fence_token')::bigint,p->>'coordinator_authorization_id',
    (p->>'coordinator_authorization_version')::integer,p->>'coordinator_action_class',p->>'lock_set_sha256',p->>'action_authorization_id',(p->>'action_authorization_version')::integer,
    p->>'action_request_id',p->>'candidate_source_commit',p->>'candidate_source_tree',p->>'candidate_sha256',p->>'evidence_manifest_sha256',
    p->>'pass_authorization_record_id',(p->>'pass_authorization_version')::integer,p->>'pass_authorization_semantic_version',p->>'pass_authorization_record_sha256',
    p->>'evidence_id',(p->>'workflow_run_id')::bigint,(p->>'workflow_job_id')::bigint,p->>'current_state_record_id',(p->>'current_state_version')::integer,p->>'current_state_semantic_version',
    p->>'current_state_record_sha256',p->>'intent_sha256',p
  ) RETURNING * INTO a;
  IF build_control.ctrl005_successor_planned(a.successor_task_id,a.successor_task_version) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'successor is not exact planned head' USING ERRCODE = '55000';
  END IF;
  PERFORM build_execution.assert_live(a);
  payload := jsonb_build_object('kind','INTENT_RECORDED','intent_sha256',a.intent_sha256,
    'candidate_sha256',a.candidate_sha256,'evidence_manifest_sha256',a.evidence_manifest_sha256,
    'planned_task_version',a.planned_task_version,'candidate_task_version',a.candidate_task_version);
  payload_sha := build_execution.sha256_json(payload); now_at := clock_timestamp();
  entry_sha_value := build_execution.entry_sha(a.execution_attempt_id,1,'INTENT_RECORDED',who,'READY',payload_sha,'',now_at);
  INSERT INTO build_execution.execution_action_journal VALUES
    (a.execution_attempt_id,1,'INTENT_RECORDED',who,'READY',payload,payload_sha,NULL,entry_sha_value,now_at);
  RETURN a.execution_attempt_id;
END
$function$;

CREATE FUNCTION build_execution.append_execution_journal_stage(
  p_execution_attempt_id text, p_stage build_execution.journal_stage, p_payload jsonb
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution SET row_security = off AS $function$
DECLARE who text; a build_execution.execution_attempts; prior build_execution.execution_action_journal;
  old build_execution.execution_action_journal; ordinal integer; expected_stage build_execution.journal_stage;
  outcome_value text; payload_sha text; entry_sha_value text; now_at timestamptz;
BEGIN
  who := build_execution.principal('actor');
  SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id = p_execution_attempt_id FOR UPDATE;
  IF NOT FOUND OR a.executor_principal_id <> who THEN RAISE EXCEPTION 'wrong execution owner' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(a.task_id,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(a.coordinator_lease_id,0));
  SELECT * INTO old FROM build_execution.execution_action_journal
    WHERE execution_attempt_id=p_execution_attempt_id AND stage=p_stage;
  IF FOUND THEN
    IF old.executor_principal_id<>who OR old.payload IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION 'changed journal replay' USING ERRCODE='23514'; END IF;
    RETURN old.entry_sha256;
  END IF;
  SELECT * INTO prior FROM build_execution.execution_action_journal
    WHERE execution_attempt_id=p_execution_attempt_id ORDER BY stage_ordinal DESC LIMIT 1 FOR UPDATE;
  ordinal := prior.stage_ordinal + 1;
  expected_stage := (ARRAY['INTENT_RECORDED','AUTHORITY_AND_FENCE_RECHECKED','ACTION_ATTEMPTED','RESULT_RECORDED','TARGET_READ_BACK','SETTLED']::build_execution.journal_stage[])[ordinal];
  IF ordinal NOT BETWEEN 2 AND 6 OR p_stage IS DISTINCT FROM expected_stage THEN
    RAISE EXCEPTION 'journal stage skipped or reordered' USING ERRCODE='23514'; END IF;
  PERFORM build_execution.assert_live(a);
  IF build_execution.stage_payload_valid(a,p_stage,p_payload) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'journal payload is not bound to exact stage evidence' USING ERRCODE='23514'; END IF;
  outcome_value := CASE WHEN ordinal < 4 THEN 'READY' ELSE 'PASS' END;
  payload_sha := build_execution.sha256_json(p_payload); now_at:=clock_timestamp();
  entry_sha_value:=build_execution.entry_sha(a.execution_attempt_id,ordinal,p_stage::text,who,outcome_value,payload_sha,prior.entry_sha256,now_at);
  INSERT INTO build_execution.execution_action_journal VALUES
    (a.execution_attempt_id,ordinal,p_stage,who,outcome_value,p_payload,payload_sha,prior.entry_sha256,entry_sha_value,now_at);
  RETURN entry_sha_value;
END
$function$;

CREATE FUNCTION build_execution.execution_journal_complete(p_execution_attempt_id text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, build_execution SET row_security = off AS $function$
DECLARE a build_execution.execution_attempts; j build_execution.execution_action_journal;
  previous_sha text := NULL; n integer := 0; expected text[] := ARRAY['INTENT_RECORDED','AUTHORITY_AND_FENCE_RECHECKED','ACTION_ATTEMPTED','RESULT_RECORDED','TARGET_READ_BACK','SETTLED'];
BEGIN
  SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id;
  IF NOT FOUND THEN RETURN false; END IF;
  FOR j IN SELECT * FROM build_execution.execution_action_journal WHERE execution_attempt_id=p_execution_attempt_id ORDER BY stage_ordinal LOOP
    n:=n+1;
    IF j.stage_ordinal<>n OR j.stage::text<>expected[n]
      OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)
      OR j.executor_principal_id<>a.executor_principal_id
      OR j.payload_sha256<>build_execution.sha256_json(j.payload)
      OR (n=1 AND j.previous_entry_sha256 IS NOT NULL)
      OR (n>1 AND j.previous_entry_sha256 IS DISTINCT FROM previous_sha)
      OR j.entry_sha256<>build_execution.entry_sha(j.execution_attempt_id,j.stage_ordinal,j.stage::text,j.executor_principal_id,j.outcome,j.payload_sha256,coalesce(j.previous_entry_sha256,''),j.recorded_at)
      OR build_execution.stage_payload_valid(a,j.stage,j.payload) IS DISTINCT FROM true THEN RETURN false;
    END IF;
    previous_sha:=j.entry_sha256;
  END LOOP;
  RETURN n = 6;
END
$function$;

CREATE FUNCTION build_execution.execution_journal_binding_sha256(p_execution_attempt_id text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, build_execution SET row_security = off AS $function$
DECLARE a build_execution.execution_attempts; p4 jsonb; p5 jsonb; p6 jsonb;
BEGIN
  IF build_execution.execution_journal_complete(p_execution_attempt_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'incomplete or corrupt six-stage journal' USING ERRCODE='23514'; END IF;
  SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id;
  SELECT payload INTO p4 FROM build_execution.execution_action_journal WHERE execution_attempt_id=p_execution_attempt_id AND stage_ordinal=4;
  SELECT payload INTO p5 FROM build_execution.execution_action_journal WHERE execution_attempt_id=p_execution_attempt_id AND stage_ordinal=5;
  SELECT payload INTO p6 FROM build_execution.execution_action_journal WHERE execution_attempt_id=p_execution_attempt_id AND stage_ordinal=6;
  RETURN build_execution.sha256_json(jsonb_build_object(
    'execution_attempt_id',a.execution_attempt_id,'candidate_sha256',a.candidate_sha256,
    'evidence_manifest_sha256',a.evidence_manifest_sha256,'result',p4,'readback',p5,'settlement',p6));
END
$function$;

CREATE FUNCTION build_execution.attest_execution_pass(p_execution_attempt_id text, p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution SET row_security = off AS $function$
DECLARE who text; a build_execution.execution_attempts; old build_execution.execution_verifications;
  p4 jsonb; p5 jsonb; binding text; attest text;
BEGIN
  who:=build_execution.principal('attestor');
  IF build_execution.exact_keys(p,ARRAY['candidate_sha256','evidence_manifest_sha256','result_sha256','readback_sha256','test_manifest_sha256','tests_total','tests_passed','tests_failed','tests_skipped','review_sha256','verifier_comment_id']) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'malformed verification' USING ERRCODE='22023'; END IF;
  SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id FOR UPDATE;
  IF NOT FOUND OR who=a.executor_principal_id THEN RAISE EXCEPTION 'independent verifier required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(a.task_id,0)); PERFORM build_execution.assert_live(a);
  binding:=build_execution.execution_journal_binding_sha256(p_execution_attempt_id);
  SELECT payload INTO p4 FROM build_execution.execution_action_journal WHERE execution_attempt_id=p_execution_attempt_id AND stage_ordinal=4;
  SELECT payload INTO p5 FROM build_execution.execution_action_journal WHERE execution_attempt_id=p_execution_attempt_id AND stage_ordinal=5;
  IF p->>'candidate_sha256'<>a.candidate_sha256 OR p->>'evidence_manifest_sha256'<>a.evidence_manifest_sha256
    OR p->>'result_sha256'<>p4->>'result_sha256' OR p->>'readback_sha256'<>p5->>'readback_sha256'
    OR p->>'test_manifest_sha256'<>p4->>'test_manifest_sha256'
    OR p->>'tests_total'<>p4->>'tests_total' OR p->>'tests_passed'<>p4->>'tests_passed'
    OR p->>'tests_failed'<>'0' OR p->>'tests_skipped'<>'0' OR p->>'tests_passed'<>p->>'tests_total'
    OR p->>'review_sha256'!~'^[0-9a-f]{64}$' OR p->>'verifier_comment_id'!~'^[1-9][0-9]*$' THEN
    RAISE EXCEPTION 'verification does not authenticate exact result/readback/test evidence' USING ERRCODE='23514'; END IF;
  attest:=build_execution.sha256_json(jsonb_build_object('attempt',p_execution_attempt_id,'verifier',who,'journal_binding_sha256',binding,'verification',p));
  SELECT * INTO old FROM build_execution.execution_verifications WHERE execution_attempt_id=p_execution_attempt_id;
  IF FOUND THEN
    IF old.verifier_principal_id<>who OR old.attestation_sha256<>attest THEN RAISE EXCEPTION 'changed verification replay' USING ERRCODE='23514'; END IF;
    RETURN old.attestation_sha256;
  END IF;
  INSERT INTO build_execution.execution_verifications VALUES (
    p_execution_attempt_id,who,p->>'candidate_sha256',p->>'evidence_manifest_sha256',p->>'result_sha256',p->>'readback_sha256',p->>'test_manifest_sha256',
    (p->>'tests_total')::integer,(p->>'tests_passed')::integer,(p->>'tests_failed')::integer,(p->>'tests_skipped')::integer,
    p->>'review_sha256',(p->>'verifier_comment_id')::bigint,binding,attest,clock_timestamp());
  RETURN attest;
END
$function$;

CREATE FUNCTION build_execution.close_execution_pass_atomic(p_execution_attempt_id text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution, build_control SET row_security = off AS $function$
DECLARE who text; a build_execution.execution_attempts; v build_execution.execution_verifications;
  old build_execution.execution_closeout_links; binding text; release_event text; event_value text;
  outbox_value text; bundle text; attest_expected text; transition_binding text;
BEGIN
  who:=build_execution.principal('actor');
  SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id FOR UPDATE;
  IF NOT FOUND OR a.executor_principal_id<>who THEN RAISE EXCEPTION 'wrong closeout owner' USING ERRCODE='42501'; END IF;
  PERFORM build_control.ctrl005_lock_closeout_scope(a.wave_id,a.control_epoch,
    a.pass_authorization_record_id,a.current_state_record_id,a.task_id,a.successor_task_id);
  binding:=build_execution.execution_journal_binding_sha256(p_execution_attempt_id);
  SELECT * INTO v FROM build_execution.execution_verifications WHERE execution_attempt_id=p_execution_attempt_id;
  attest_expected:=build_execution.sha256_json(jsonb_build_object(
    'attempt',p_execution_attempt_id,'verifier',v.verifier_principal_id,'journal_binding_sha256',binding,
    'verification',jsonb_build_object('candidate_sha256',v.candidate_sha256,
      'evidence_manifest_sha256',v.evidence_manifest_sha256,'result_sha256',v.result_sha256,
      'readback_sha256',v.readback_sha256,'test_manifest_sha256',v.test_manifest_sha256,
      'tests_total',v.tests_total,'tests_passed',v.tests_passed,'tests_failed',v.tests_failed,
      'tests_skipped',v.tests_skipped,'review_sha256',v.review_sha256,
      'verifier_comment_id',v.verifier_comment_id)));
  SELECT * INTO old FROM build_execution.execution_closeout_links WHERE execution_attempt_id=p_execution_attempt_id;
  IF FOUND THEN
    bundle:=build_execution.sha256_json(jsonb_build_object('attempt',p_execution_attempt_id,
      'release_event',old.release_event_id,'pass_event',old.pass_event_id,'outbox',old.outbox_id,
      'verification',attest_expected,'journal_binding',binding));
    IF old.journal_binding_sha256<>binding OR old.verification_sha256<>attest_expected
      OR old.bundle_sha256<>bundle OR v.attestation_sha256<>attest_expected THEN
      RAISE EXCEPTION 'historic closeout evidence binding changed' USING ERRCODE='23514'; END IF;
    RETURN old.pass_event_id;
  END IF;
  PERFORM build_execution.assert_live(a);
  IF v.execution_attempt_id IS NULL OR v.journal_binding_sha256<>binding OR v.candidate_sha256<>a.candidate_sha256
    OR v.evidence_manifest_sha256<>a.evidence_manifest_sha256 OR v.tests_passed<>v.tests_total
    OR v.tests_failed<>0 OR v.tests_skipped<>0 OR v.attestation_sha256<>attest_expected THEN
    RAISE EXCEPTION 'missing, corrupt, or unbound independent PASS' USING ERRCODE='23514'; END IF;
  IF build_control.ctrl005_successor_planned(a.successor_task_id,a.successor_task_version) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'successor is no longer exact planned head' USING ERRCODE='55000'; END IF;
  transition_binding:=build_execution.sha256_json(jsonb_build_object(
    'execution_attempt_id',a.execution_attempt_id,'planned_task_version',a.planned_task_version,
    'candidate_task_version',a.candidate_task_version,'candidate_sha256',a.candidate_sha256,
    'evidence_manifest_sha256',a.evidence_manifest_sha256,'journal_binding_sha256',binding,
    'attestation_sha256',attest_expected));
  release_event:=build_control.release_coordinator_lease(
    a.coordinator_lease_id,a.task_id,a.coordinator_attempt_id,a.runtime_generation,
    a.leader_fence_token,a.fence_token,a.coordinator_authorization_id,
    a.coordinator_authorization_version,a.coordinator_action_class,a.lock_set_sha256,
    'coord-event:ctrl005-release:'||substr(a.execution_attempt_id,14),
    encode(sha256(convert_to('ctrl005-release:'||binding,'UTF8')),'hex'));
  IF build_control.ctrl005_transition_verified_candidate(a.task_id,a.planned_task_version,
      a.candidate_task_version,transition_binding) IS DISTINCT FROM a.candidate_task_version THEN
    RAISE EXCEPTION 'verified-candidate transition failed' USING ERRCODE='23514'; END IF;
  PERFORM build_control.admit_task_pass_authorization(
    a.pass_authorization_record_id,a.pass_authorization_version,a.pass_authorization_semantic_version,
    a.pass_authorization_record_sha256,a.task_id,a.candidate_task_version,a.successor_task_id,a.successor_task_version,
    a.wave_id,a.control_epoch,a.evidence_id,a.candidate_source_commit,a.candidate_source_tree,
    a.workflow_run_id,a.workflow_job_id,v.verifier_principal_id,'PASS',v.verifier_comment_id,a.candidate_sha256,
    a.current_state_record_id,a.current_state_version,a.current_state_semantic_version,a.current_state_record_sha256);
  event_value:=build_control.close_task_pass_atomic(
    a.task_id,a.candidate_task_version,a.successor_task_id,a.successor_task_version,a.wave_id,a.control_epoch,
    a.pass_authorization_record_id,a.pass_authorization_version,a.pass_authorization_semantic_version,
    a.pass_authorization_record_sha256,a.evidence_id,a.candidate_source_commit,a.candidate_source_tree,
    a.workflow_run_id,a.workflow_job_id,v.verifier_principal_id,v.verifier_comment_id,a.candidate_sha256,
    a.current_state_record_id,a.current_state_version,a.current_state_semantic_version,a.current_state_record_sha256);
  outbox_value:=build_control.ctrl005_outbox_id(event_value);
  IF outbox_value IS NULL THEN RAISE EXCEPTION 'atomic PASS omitted outbox' USING ERRCODE='23514'; END IF;
  bundle:=build_execution.sha256_json(jsonb_build_object('attempt',p_execution_attempt_id,'release_event',release_event,
    'pass_event',event_value,'outbox',outbox_value,'verification',v.attestation_sha256,'journal_binding',binding));
  INSERT INTO build_execution.execution_closeout_links VALUES
    (p_execution_attempt_id,release_event,event_value,outbox_value,v.attestation_sha256,binding,bundle,clock_timestamp());
  RETURN event_value;
END
$function$;

CREATE FUNCTION build_execution.consume_successor_outbox(
  p_outbox_id text,p_event_id text,p_event_sha256 text,p_successor_task_id text,
  p_successor_task_version integer,p_receipt_sha256 text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, build_execution, build_control SET row_security = off AS $function$
DECLARE who text; old build_execution.successor_outbox_receipts; l build_execution.execution_closeout_links;
BEGIN
  who:=build_execution.principal('actor');
  IF p_event_sha256!~'^[0-9a-f]{64}$' OR p_receipt_sha256!~'^[0-9a-f]{64}$' OR p_successor_task_version<1 THEN
    RAISE EXCEPTION 'malformed successor receipt' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_outbox_id,0));
  SELECT * INTO old FROM build_execution.successor_outbox_receipts WHERE outbox_id=p_outbox_id;
  IF FOUND THEN
    IF old.pass_event_id<>p_event_id OR old.event_sha256<>p_event_sha256
      OR old.successor_task_id<>p_successor_task_id OR old.successor_task_version<>p_successor_task_version
      OR old.consumer_principal_id<>who OR old.receipt_sha256<>p_receipt_sha256 THEN
      RAISE EXCEPTION 'changed successor receipt replay' USING ERRCODE='23514'; END IF;
    RETURN old.receipt_sha256;
  END IF;
  SELECT * INTO l FROM build_execution.execution_closeout_links
    WHERE pass_event_id=p_event_id AND outbox_id=p_outbox_id;
  IF l.execution_attempt_id IS NULL OR build_control.ctrl005_outbox_binding(
      p_outbox_id,p_event_id,p_event_sha256,p_successor_task_id,p_successor_task_version) IS DISTINCT FROM true
    OR build_control.ctrl005_successor_planned(p_successor_task_id,p_successor_task_version) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'wrong event, closeout link, or planned successor' USING ERRCODE='23514'; END IF;
  IF who IS DISTINCT FROM (SELECT executor_principal_id FROM build_execution.execution_attempts
      WHERE execution_attempt_id=l.execution_attempt_id) THEN
    RAISE EXCEPTION 'successor consumer is not the authenticated executor' USING ERRCODE='42501'; END IF;
  INSERT INTO build_execution.successor_outbox_receipts VALUES
    (p_outbox_id,p_event_id,p_event_sha256,p_successor_task_id,p_successor_task_version,who,p_receipt_sha256,clock_timestamp());
  RETURN p_receipt_sha256;
END
$function$;

CREATE FUNCTION build_execution.reject_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $function$
BEGIN RAISE EXCEPTION 'immutable execution evidence' USING ERRCODE='55000'; END
$function$;

DO $seal$
DECLARE t record; f record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='build_execution' LOOP
    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_execution_guardian',t.tablename);
    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t.tablename);
    EXECUTE format('CREATE TRIGGER immutable_execution_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t.tablename);
    EXECUTE format('CREATE TRIGGER immutable_execution_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t.tablename);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='build_execution' LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO veroxa_execution_guardian',f.signature);
  END LOOP;
END $seal$;

ALTER TYPE build_execution.journal_stage OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_action.ctrl005_binding_live(text,integer,text,text,text,text,integer,text,bigint) OWNER TO veroxa_action_guardian;
ALTER FUNCTION build_action.ctrl005_settlement_receipt(text,text) OWNER TO veroxa_action_guardian;
ALTER FUNCTION build_control.ctrl005_coordinator_binding_live(text,text,integer,text,bigint,bigint,bigint,text,integer,text,text) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.ctrl005_successor_planned(text,integer) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ctrl005_lock_closeout_scope(text,bigint,text,text,text,text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ctrl005_transition_verified_candidate(text,integer,integer,text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ctrl005_outbox_id(text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ctrl005_outbox_binding(text,text,text,text,integer) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ensure_task_event_has_outbox() SECURITY DEFINER;
ALTER FUNCTION build_control.ensure_task_event_has_outbox()
  SET search_path = pg_catalog, build_control;
ALTER FUNCTION build_control.ensure_task_event_has_outbox()
  SET row_security = off;
REVOKE ALL ON FUNCTION build_control.ensure_task_event_has_outbox() FROM PUBLIC;
REVOKE ALL ON FUNCTION build_action.ctrl005_binding_live(text,integer,text,text,text,text,integer,text,bigint),
  build_action.ctrl005_settlement_receipt(text,text),
  build_control.ctrl005_coordinator_binding_live(text,text,integer,text,bigint,bigint,bigint,text,integer,text,text),
  build_control.ctrl005_successor_planned(text,integer),
  build_control.ctrl005_lock_closeout_scope(text,bigint,text,text,text,text),
  build_control.ctrl005_transition_verified_candidate(text,integer,integer,text),build_control.ctrl005_outbox_id(text),
  build_control.ctrl005_outbox_binding(text,text,text,text,integer) FROM PUBLIC;

REVOKE ALL ON ALL TABLES IN SCHEMA build_execution FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_execution FROM PUBLIC;
GRANT USAGE ON SCHEMA build_execution TO veroxa_action_actor,veroxa_action_attestor;
GRANT EXECUTE ON FUNCTION build_execution.record_execution_attempt(jsonb),
  build_execution.append_execution_journal_stage(text,build_execution.journal_stage,jsonb),
  build_execution.close_execution_pass_atomic(text),
  build_execution.consume_successor_outbox(text,text,text,text,integer,text)
  TO veroxa_action_actor;
GRANT EXECUTE ON FUNCTION build_execution.attest_execution_pass(text,jsonb)
  TO veroxa_action_attestor;

GRANT USAGE ON SCHEMA build_action,build_control TO veroxa_execution_guardian;
GRANT EXECUTE ON FUNCTION build_action.principal(text),
  build_action.ctrl005_binding_live(text,integer,text,text,text,text,integer,text,bigint),
  build_action.ctrl005_settlement_receipt(text,text),
  build_control.ctrl005_coordinator_binding_live(text,text,integer,text,bigint,bigint,bigint,text,integer,text,text),
  build_control.ctrl005_successor_planned(text,integer),
  build_control.ctrl005_lock_closeout_scope(text,bigint,text,text,text,text),
  build_control.ctrl005_transition_verified_candidate(text,integer,integer,text),build_control.ctrl005_outbox_id(text),
  build_control.ctrl005_outbox_binding(text,text,text,text,integer),
  build_control.release_coordinator_lease(text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text),
  build_control.admit_task_pass_authorization(text,integer,text,text,text,integer,text,integer,text,bigint,text,text,text,bigint,bigint,text,text,bigint,text,text,integer,text,text),
  build_control.close_task_pass_atomic(text,integer,text,integer,text,bigint,text,integer,text,text,text,text,text,bigint,bigint,text,bigint,text,text,integer,text,text)
  TO veroxa_execution_guardian;

ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian IN SCHEMA build_execution REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian IN SCHEMA build_execution REVOKE ALL ON TABLES FROM PUBLIC;
