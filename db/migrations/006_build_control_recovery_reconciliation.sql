-- CTRL-006: immutable recovery and reconciliation bridge.
-- Composes accepted CTRL-003/004/005 APIs; it creates no alternate engine.

-- Narrow, security-barrier projections preserve the predecessor RLS boundary.
-- They expose only the immutable fields needed by CTRL-006.  The CTRL-006
-- functions themselves are all owned by veroxa_execution_guardian; that role
-- receives SELECT on these projections, never on predecessor base tables.
CREATE VIEW build_control.ctrl006_recovery_snapshot_source
WITH (security_barrier=true) AS
SELECT l.lease_id,l.task_id,l.task_version,l.attempt_id,l.runtime_generation,
  l.leader_fence_token,l.fence_token,l.authorization_record_id,l.authorization_version,
  l.action_class,l.lock_set_sha256,h.checkpoint_boundary,h.checkpoint_payload_sha256,
  h.event_kind,h.remaining_budget,a.dependency_sha256,
  build_control.coordinator_dependency_sha256(l.task_id) current_dependency_sha256,
  a.compatibility_sha256,a.baseline_sha256,t.version task_head_version,t.status task_head_status,
  EXISTS(SELECT FROM build_control.coordinator_authority_revocations r
    WHERE r.authorization_record_id=l.authorization_record_id
      AND r.authorization_version=l.authorization_version AND r.task_id=l.task_id) revoked
FROM build_control.coordinator_leases l
JOIN build_control.coordinator_lease_heads h USING(lease_id)
JOIN build_control.coordinator_authority_admissions a USING(admission_id)
JOIN build_control.task_heads t ON t.task_id=l.task_id;

CREATE VIEW build_control.ctrl006_authority_reissue_source
WITH (security_barrier=true) AS
SELECT a.admission_id,a.authorization_record_id,a.authorization_version,a.task_id,
  a.task_version,a.action_class,a.baseline_sha256,a.dependency_sha256,
  a.compatibility_sha256,a.lock_set_sha256,a.admission_sha256,a.valid_from,a.expires_at,
  EXISTS(SELECT FROM build_control.coordinator_authority_revocations r
    WHERE r.authorization_record_id=a.authorization_record_id
      AND r.authorization_version=a.authorization_version AND r.task_id=a.task_id) revoked
FROM build_control.coordinator_authority_admissions a;

CREATE VIEW build_control.ctrl006_forward_revision_source
WITH (security_barrier=true) AS
SELECT capacity_revision_id,paused_lease_id,successor_admission_id,
  successor_principal_id,successor_coordinator_id,resource_class,capacity_units,
  additional_spend_usd_micros,old_checkpoint_sha256,lock_set_sha256,
  issuer_principal_id,attestation_sha256
FROM build_control.coordinator_capacity_revisions;

CREATE VIEW build_action.ctrl006_unsettled_request_source
WITH (security_barrier=true) AS
SELECT d.request_id,d.response->>'state' response_state,
  d.response->>'authorization_id' response_authorization_id,g.authorization_id,
  d.request->>'task_id' task_id,(d.request->>'task_version')::integer task_version,
  d.request->'coordinator'->>'action_class' action_class,
  d.request->'coordinator'->>'lease_id' lease_id,
  d.request->'coordinator'->>'attempt_id' attempt_id,
  encode(sha256(convert_to(d.request::text,'UTF8')),'hex') request_sha256,
  encode(sha256(convert_to(jsonb_build_object(
    'request_id',d.request_id,'action_name',d.request->>'action_name',
    'scope',d.request->>'scope','parameters',d.request->'parameters',
    'coordinator',d.request->'coordinator')::text,'UTF8')),'hex') target_identity_sha256,
  EXISTS(SELECT FROM build_action.settlements s WHERE s.request_id=d.request_id) settled
FROM build_action.decisions d
JOIN build_action.grants g ON g.authorization_id=d.authorization_id
  AND g.version=d.authorization_version;

-- CTRL-006-owned adapters read only the predecessor-owned projections above.
CREATE FUNCTION build_control.ctrl006_recovery_snapshot(p_lease_id text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_execution SET row_security=off AS $function$
  SELECT CASE WHEN s.lease_id IS NULL THEN NULL ELSE jsonb_build_object(
    'lease_id',s.lease_id,'task_id',s.task_id,'task_version',s.task_version,
    'attempt_id',s.attempt_id,'runtime_generation',s.runtime_generation,
    'leader_fence_token',s.leader_fence_token,'fence_token',s.fence_token,
    'authorization_record_id',s.authorization_record_id,
    'authorization_version',s.authorization_version,'action_class',s.action_class,
    'lock_set_sha256',s.lock_set_sha256,'checkpoint_boundary',s.checkpoint_boundary,
    'checkpoint_payload_sha256',s.checkpoint_payload_sha256,'event_kind',s.event_kind,
    'remaining_budget',s.remaining_budget,'dependency_sha256',s.dependency_sha256,
    'current_dependency_sha256',s.current_dependency_sha256,
    'compatibility_sha256',s.compatibility_sha256,'baseline_sha256',s.baseline_sha256,
    'task_head_version',s.task_head_version,'task_head_status',s.task_head_status,
    'execution_attempt_id',x.execution_attempt_id,
    'execution_planned_task_version',x.planned_task_version,
    'execution_candidate_task_version',x.candidate_task_version,
    'execution_candidate_sha256',x.candidate_sha256,
    'execution_evidence_manifest_sha256',x.evidence_manifest_sha256,
    'execution_checkpoint_boundary',CASE WHEN x.execution_attempt_id IS NULL THEN NULL
      ELSE 'BOUNDARY-'||x.execution_attempt_id END,
    'execution_checkpoint_sha256',CASE WHEN x.execution_attempt_id IS NULL THEN NULL
      ELSE build_execution.execution_journal_binding_sha256(x.execution_attempt_id) END,
    'execution_journal_complete',CASE WHEN x.execution_attempt_id IS NULL THEN false
      ELSE build_execution.execution_journal_complete(x.execution_attempt_id) END,
    'execution_closeout_present',cl.execution_attempt_id IS NOT NULL,
    'execution_pass_event_id',cl.pass_event_id,'execution_outbox_id',cl.outbox_id,
    'revoked',s.revoked
  ) END
  FROM (SELECT p_lease_id lease_id) q
  LEFT JOIN build_control.ctrl006_recovery_snapshot_source s USING(lease_id)
  LEFT JOIN build_execution.execution_attempts x ON x.coordinator_lease_id=s.lease_id
  LEFT JOIN build_execution.execution_closeout_links cl USING(execution_attempt_id)
$function$;

-- Read-only proof of a separately admitted, authenticated replacement authority.
-- This does not issue authority and cannot undo an accepted revocation.
CREATE FUNCTION build_control.ctrl006_authority_reissue_snapshot(p_admission_id text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $function$
  SELECT CASE WHEN a.admission_id IS NULL THEN NULL ELSE jsonb_build_object(
    'admission_id',a.admission_id,'authorization_record_id',a.authorization_record_id,
    'authorization_version',a.authorization_version,'task_id',a.task_id,
    'task_version',a.task_version,'action_class',a.action_class,
    'baseline_sha256',a.baseline_sha256,'dependency_sha256',a.dependency_sha256,
    'compatibility_sha256',a.compatibility_sha256,'lock_set_sha256',a.lock_set_sha256,
    'admission_sha256',a.admission_sha256,
    'currently_valid',a.valid_from<=clock_timestamp() AND clock_timestamp()<a.expires_at,
    'revoked',a.revoked
  ) END
  FROM (SELECT p_admission_id admission_id) q
  LEFT JOIN build_control.ctrl006_authority_reissue_source a USING(admission_id)
$function$;

CREATE FUNCTION build_action.ctrl006_unsettled_request_binding(
  p_request_id text,p_task_id text,p_task_version integer,p_action_class text,p_lease_id text,
  p_attempt_id text,p_request_sha256 text
) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_action SET row_security=off AS $function$
  SELECT coalesce(EXISTS(SELECT FROM build_action.ctrl006_unsettled_request_source d
    WHERE d.request_id=p_request_id AND d.response_state='active'
      AND d.response_authorization_id=d.authorization_id AND d.task_id=p_task_id
      AND d.task_version=p_task_version AND d.action_class=p_action_class
      AND d.lease_id=p_lease_id AND d.attempt_id=p_attempt_id
      AND d.request_sha256=p_request_sha256 AND d.settled IS DISTINCT FROM true),false)
$function$;

-- The accepted CTRL-004 request is the only authority for the action target.
-- This adapter exposes a privacy-safe identity of that exact immutable target;
-- recovery callers cannot choose a different target and merely freeze it later.
CREATE FUNCTION build_action.ctrl006_unsettled_request_target_sha(
  p_request_id text,p_task_id text,p_task_version integer,p_action_class text,p_lease_id text,
  p_attempt_id text,p_request_sha256 text
) RETURNS text LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_action SET row_security=off AS $function$
  SELECT d.target_identity_sha256
  FROM build_action.ctrl006_unsettled_request_source d
  WHERE d.request_id=p_request_id AND d.response_state='active'
    AND d.response_authorization_id=d.authorization_id AND d.task_id=p_task_id
    AND d.task_version=p_task_version AND d.action_class=p_action_class
    AND d.lease_id=p_lease_id AND d.attempt_id=p_attempt_id
    AND d.request_sha256=p_request_sha256 AND d.settled IS DISTINCT FROM true
$function$;

CREATE TYPE build_execution.recovery_failure_class AS ENUM (
  'TRANSIENT','DETERMINISTIC_DEFECT','CONFIGURATION_ENVIRONMENT',
  'PROVIDER_CHANGE','AI_QUALITY','TRUTH_RIGHTS','BUDGET_USAGE',
  'AUTHORITY','SECURITY'
);

CREATE TYPE build_execution.recovery_disposition AS ENUM (
  'RESUME_ORIGINAL_TASK','COMPLETE_SUCCESSOR_HANDOFF',
  'HOLD_AUTHORITY','HOLD_TRUTH_RIGHTS','HOLD_SECURITY',
  'HOLD_CONFLICT','HOLD_CAPACITY'
);

CREATE TYPE build_execution.recovery_event_kind AS ENUM (
  'FAILURE_OBSERVED','OWNER_RELEASED','STRATEGY_REJECTED',
  'BASELINE_CONFIRMED','ACTION_RECONCILED','CHILD_REPAIR_RECORDED',
  'CHILD_REVIEW_ACCEPTED','CAPACITY_RESTORED','AUTHORITY_RESOLVED',
  'TRUTH_RIGHTS_RESOLVED','SECURITY_RESOLVED','REVIEWER_INTERRUPTED',
  'ACTION_TARGET_READ_BACK',
  'RESUMED','SUCCESSOR_HANDOFF'
);

CREATE TYPE build_execution.action_readback_class AS ENUM (
  'APPLIED','NOT_APPLIED','CONFLICT'
);

CREATE TABLE build_execution.recovery_cases (
  recovery_case_id text PRIMARY KEY,
  actor_principal_id text NOT NULL,
  original_task_id text NOT NULL,
  original_task_version integer NOT NULL,
  original_attempt_id text NOT NULL,
  prior_lease_id text NOT NULL,
  prior_runtime_generation bigint NOT NULL,
  prior_leader_fence_token bigint NOT NULL,
  prior_fence_token bigint NOT NULL,
  prior_authorization_id text NOT NULL,
  prior_authorization_version integer NOT NULL,
  prior_action_class text NOT NULL,
  prior_lock_set_sha256 text NOT NULL,
  checkpoint_boundary text NOT NULL,
  checkpoint_payload_sha256 text NOT NULL,
  valid_work_manifest_sha256 text NOT NULL,
  failure_evidence_sha256 text NOT NULL,
  dependency_sha256 text NOT NULL,
  compatibility_sha256 text NOT NULL,
  candidate_sha256 text NOT NULL,
  unresolved_action_request_id text,
  unresolved_action_idempotency_sha256 text,
  remaining_included_budget integer NOT NULL,
  included_capacity_revision integer NOT NULL,
  authority_version integer NOT NULL,
  failure_class build_execution.recovery_failure_class NOT NULL,
  failure_fingerprint_sha256 text NOT NULL,
  strategy_revision integer NOT NULL,
  strategy_sha256 text NOT NULL,
  reproduction_sha256 text NOT NULL,
  research_sha256 text NOT NULL,
  contract_sha256 text NOT NULL,
  gate_sha256 text NOT NULL,
  quality_sha256 text NOT NULL,
  security_sha256 text NOT NULL,
  failure_domain_sha256 text NOT NULL,
  next_action text NOT NULL,
  disposition build_execution.recovery_disposition NOT NULL,
  resume_condition_sha256 text NOT NULL,
  request_sha256 text NOT NULL UNIQUE,
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT recovery_case_identity CHECK (
    recovery_case_id ~ '^RECOVERY-CASE-[0-9a-f]{64}$'
    AND original_task_id ~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$'
    AND original_attempt_id ~ '^ATTEMPT-[A-Z0-9-]{3,120}$'
    AND prior_lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
    AND prior_authorization_id ~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$'
    AND prior_action_class ~ '^A_[A-Z0-9_]{2,80}$'
    AND checkpoint_boundary ~ '^BOUNDARY-[A-Z0-9-]{3,120}$'
    AND next_action IN ('RESUME_ORIGINAL_TASK','COMPLETE_SUCCESSOR_HANDOFF','WAIT_FOR_EXACT_RESOLUTION')
  ),
  CONSTRAINT recovery_case_numbers CHECK (
    original_task_version > 0 AND prior_runtime_generation > 0
    AND prior_leader_fence_token > 0 AND prior_fence_token > 0
    AND prior_authorization_version > 0 AND remaining_included_budget >= 0
    AND authority_version > 0 AND included_capacity_revision > 0 AND strategy_revision > 0
  ),
  CONSTRAINT recovery_case_hashes CHECK (
    prior_lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND checkpoint_payload_sha256 ~ '^[0-9a-f]{64}$'
    AND valid_work_manifest_sha256 ~ '^[0-9a-f]{64}$'
    AND failure_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND dependency_sha256 ~ '^[0-9a-f]{64}$'
    AND compatibility_sha256 ~ '^[0-9a-f]{64}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$'
    AND failure_fingerprint_sha256 ~ '^[0-9a-f]{64}$'
    AND strategy_sha256 ~ '^[0-9a-f]{64}$'
    AND reproduction_sha256 ~ '^[0-9a-f]{64}$'
    AND research_sha256 ~ '^[0-9a-f]{64}$'
    AND contract_sha256 ~ '^[0-9a-f]{64}$'
    AND gate_sha256 ~ '^[0-9a-f]{64}$'
    AND quality_sha256 ~ '^[0-9a-f]{64}$'
    AND security_sha256 ~ '^[0-9a-f]{64}$'
    AND failure_domain_sha256 ~ '^[0-9a-f]{64}$'
    AND resume_condition_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT recovery_case_action_shape CHECK (
    (unresolved_action_request_id IS NULL AND unresolved_action_idempotency_sha256 IS NULL)
    OR (unresolved_action_request_id ~ '^REQUEST-[A-Z0-9-]{3,80}$'
      AND unresolved_action_idempotency_sha256 ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT recovery_case_disposition_shape CHECK (
    (disposition='RESUME_ORIGINAL_TASK' AND next_action='RESUME_ORIGINAL_TASK')
    OR (disposition='COMPLETE_SUCCESSOR_HANDOFF' AND next_action='COMPLETE_SUCCESSOR_HANDOFF')
    OR (disposition::text LIKE 'HOLD_%' AND next_action='WAIT_FOR_EXACT_RESOLUTION')
  )
);

CREATE INDEX recovery_case_fingerprint_history
  ON build_execution.recovery_cases(original_task_id,failure_fingerprint_sha256,strategy_revision);

CREATE TABLE build_execution.recovery_events (
  recovery_case_id text NOT NULL REFERENCES build_execution.recovery_cases(recovery_case_id),
  sequence integer NOT NULL CHECK (sequence > 0),
  event_id text NOT NULL UNIQUE,
  event_kind build_execution.recovery_event_kind NOT NULL,
  actor_principal_id text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL,
  evidence_sha256 text NOT NULL,
  subject_id text NOT NULL,
  subject_sha256 text NOT NULL,
  previous_event_sha256 text,
  event_sha256 text NOT NULL UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(recovery_case_id,sequence),
  CONSTRAINT recovery_event_identity CHECK (
    event_id ~ '^RECOVERY-EVENT-[0-9a-f]{64}$'
    AND idempotency_key ~ '^recovery-event:[a-zA-Z0-9:_-]{3,180}$'
    AND subject_id ~ '^[A-Za-z][A-Za-z0-9:_-]{2,180}$'
  ),
  CONSTRAINT recovery_event_hashes CHECK (
    request_sha256 ~ '^[0-9a-f]{64}$'
    AND evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND subject_sha256 ~ '^[0-9a-f]{64}$'
    AND event_sha256 ~ '^[0-9a-f]{64}$'
    AND ((sequence=1 AND previous_event_sha256 IS NULL)
      OR (sequence>1 AND previous_event_sha256 ~ '^[0-9a-f]{64}$'))
  )
);

CREATE TABLE build_execution.action_reconciliations (
  recovery_case_id text PRIMARY KEY REFERENCES build_execution.recovery_cases(recovery_case_id),
  action_request_id text NOT NULL UNIQUE,
  actor_principal_id text NOT NULL,
  readback_class build_execution.action_readback_class NOT NULL,
  target_identity_sha256 text NOT NULL,
  readback_evidence_sha256 text NOT NULL,
  settlement_outcome text,
  settlement_receipt_sha256 text,
  callback_request_sha256 text NOT NULL UNIQUE,
  reconciliation_sha256 text NOT NULL UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_reconciliation_identity CHECK (
    action_request_id ~ '^REQUEST-[A-Z0-9-]{3,80}$'
  ),
  CONSTRAINT action_reconciliation_hashes CHECK (
    target_identity_sha256 ~ '^[0-9a-f]{64}$'
    AND readback_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND callback_request_sha256 ~ '^[0-9a-f]{64}$'
    AND reconciliation_sha256 ~ '^[0-9a-f]{64}$'
    AND (settlement_receipt_sha256 IS NULL OR settlement_receipt_sha256 ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT action_reconciliation_settlement CHECK (
    (readback_class='APPLIED' AND settlement_outcome='consumed' AND settlement_receipt_sha256 IS NOT NULL)
    OR (readback_class='NOT_APPLIED' AND settlement_outcome='cancelled' AND settlement_receipt_sha256 IS NOT NULL)
    OR (readback_class='CONFLICT' AND settlement_outcome IS NULL AND settlement_receipt_sha256 IS NULL)
  )
);

CREATE TABLE build_execution.recovery_handoff_links (
  recovery_case_id text PRIMARY KEY REFERENCES build_execution.recovery_cases(recovery_case_id),
  route build_execution.recovery_disposition NOT NULL,
  resumed_lease_id text UNIQUE,
  successor_outbox_id text UNIQUE,
  successor_receipt_sha256 text UNIQUE,
  chain_sha256 text NOT NULL,
  request_sha256 text NOT NULL UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT recovery_handoff_hashes CHECK (
    chain_sha256 ~ '^[0-9a-f]{64}$' AND request_sha256 ~ '^[0-9a-f]{64}$'
    AND (successor_receipt_sha256 IS NULL OR successor_receipt_sha256 ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT recovery_handoff_route CHECK (
    (route='RESUME_ORIGINAL_TASK' AND resumed_lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
      AND successor_outbox_id IS NULL AND successor_receipt_sha256 IS NULL)
    OR (route='COMPLETE_SUCCESSOR_HANDOFF' AND resumed_lease_id IS NULL
      AND successor_outbox_id IS NOT NULL AND successor_receipt_sha256 IS NOT NULL)
  )
);

CREATE FUNCTION build_execution.ctrl006_event_sha(
  p_case text,p_sequence integer,p_kind text,p_actor text,p_request text,
  p_evidence text,p_subject text,p_subject_sha text,p_previous text,p_time timestamptz
) RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_execution AS $function$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'case',p_case,'sequence',p_sequence,'kind',p_kind,'actor',p_actor,
    'request_sha256',p_request,'evidence_sha256',p_evidence,
    'subject_id',p_subject,'subject_sha256',p_subject_sha,
    'previous_event_sha256',p_previous,
    'recorded_at_utc',to_char(p_time AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  )::text,'UTF8')),'hex')
$function$;

CREATE FUNCTION build_execution.ctrl006_case_request_sha(p jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_execution AS $function$
  SELECT build_execution.sha256_json(p - 'request_sha256' - 'recovery_case_id')
$function$;

CREATE FUNCTION build_execution.ctrl006_failure_fingerprint(p jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_execution AS $function$
  -- Only immutable coordinator/execution identity is normalized here. Strategy,
  -- research, caller evidence labels, disposition and mutable recovery fields are
  -- deliberately excluded, so the same defect cannot reset revision history.
  SELECT build_execution.sha256_json(jsonb_build_object(
    'original_task_id',p->>'original_task_id',
    'original_task_version',p->'original_task_version',
    'original_attempt_id',p->>'original_attempt_id',
    'prior_lease_id',p->>'prior_lease_id',
    'prior_runtime_generation',p->'prior_runtime_generation',
    'prior_leader_fence_token',p->'prior_leader_fence_token',
    'prior_fence_token',p->'prior_fence_token',
    'checkpoint_boundary',p->>'checkpoint_boundary',
    'checkpoint_payload_sha256',p->>'checkpoint_payload_sha256',
    'candidate_sha256',p->>'candidate_sha256',
    'dependency_sha256',p->>'dependency_sha256',
    'compatibility_sha256',p->>'compatibility_sha256'))
$function$;

CREATE FUNCTION build_execution.open_recovery_case(p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_control SET row_security=off AS $function$
DECLARE who text; old build_execution.recovery_cases; snapshot jsonb;
  prior build_execution.recovery_cases;
  keys text[]:=ARRAY[
    'recovery_case_id','original_task_id','original_task_version','original_attempt_id',
    'prior_lease_id','prior_runtime_generation','prior_leader_fence_token','prior_fence_token',
    'prior_authorization_id','prior_authorization_version','prior_action_class','prior_lock_set_sha256',
    'checkpoint_boundary','checkpoint_payload_sha256','valid_work_manifest_sha256','failure_evidence_sha256',
    'dependency_sha256','compatibility_sha256','candidate_sha256','unresolved_action_request_id',
    'unresolved_action_idempotency_sha256','remaining_included_budget','included_capacity_revision','authority_version','failure_class',
    'failure_fingerprint_sha256','strategy_revision','strategy_sha256','reproduction_sha256','research_sha256',
    'contract_sha256','gate_sha256','quality_sha256','security_sha256','failure_domain_sha256',
    'next_action','disposition','resume_condition_sha256','request_sha256'];
BEGIN
  who:=build_execution.principal('actor');
  IF build_execution.exact_keys(p,keys) IS DISTINCT FROM true
    OR p->>'request_sha256'<>build_execution.ctrl006_case_request_sha(p)
    OR p->>'recovery_case_id'<>'RECOVERY-CASE-'||build_execution.ctrl006_case_request_sha(p)
    OR p->>'failure_class' NOT IN ('TRANSIENT','DETERMINISTIC_DEFECT','CONFIGURATION_ENVIRONMENT','PROVIDER_CHANGE','AI_QUALITY','TRUTH_RIGHTS','BUDGET_USAGE','AUTHORITY','SECURITY')
    OR p->>'disposition' NOT IN ('RESUME_ORIGINAL_TASK','COMPLETE_SUCCESSOR_HANDOFF','HOLD_AUTHORITY','HOLD_TRUTH_RIGHTS','HOLD_SECURITY','HOLD_CONFLICT','HOLD_CAPACITY')
    OR p->>'original_task_version'!~'^[1-9][0-9]{0,7}$'
    OR p->>'prior_runtime_generation'!~'^[1-9][0-9]{0,14}$'
    OR p->>'prior_leader_fence_token'!~'^[1-9][0-9]{0,18}$'
    OR p->>'prior_fence_token'!~'^[1-9][0-9]{0,18}$'
    OR p->>'prior_authorization_version'!~'^[1-9][0-9]{0,7}$'
    OR p->>'remaining_included_budget'!~'^(0|[1-9][0-9]{0,8})$'
    OR p->>'included_capacity_revision'!~'^[1-9][0-9]{0,7}$'
    OR p->>'authority_version'!~'^[1-9][0-9]{0,7}$'
    OR p->>'strategy_revision'!~'^[1-9][0-9]{0,7}$'
    OR p->>'failure_fingerprint_sha256' IS DISTINCT FROM build_execution.ctrl006_failure_fingerprint(p)
  THEN RAISE EXCEPTION 'malformed or noncanonical recovery case' USING ERRCODE='22023'; END IF;
  IF (p->>'unresolved_action_request_id'='NONE')<>(p->>'unresolved_action_idempotency_sha256'='NONE') THEN
    RAISE EXCEPTION 'unresolved action identity is incomplete' USING ERRCODE='22023'; END IF;
  IF p->>'unresolved_action_request_id'='NONE' THEN
    p:=jsonb_set(jsonb_set(p,'{unresolved_action_request_id}','null'::jsonb),'{unresolved_action_idempotency_sha256}','null'::jsonb);
  ELSIF p->>'unresolved_action_request_id'!~'^REQUEST-[A-Z0-9-]{3,80}$'
    OR p->>'unresolved_action_idempotency_sha256'!~'^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'malformed unresolved action identity' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'recovery_case_id',0));
  SELECT * INTO old FROM build_execution.recovery_cases WHERE recovery_case_id=p->>'recovery_case_id';
  IF FOUND THEN
    IF old.actor_principal_id<>who OR old.request_sha256<>p->>'request_sha256' THEN
      RAISE EXCEPTION 'changed recovery case replay' USING ERRCODE='23514'; END IF;
    RETURN old.recovery_case_id;
  END IF;
  snapshot:=build_control.ctrl006_recovery_snapshot(p->>'prior_lease_id');
  IF snapshot IS NULL OR snapshot->>'task_id' IS DISTINCT FROM p->>'original_task_id'
    OR (snapshot->>'task_version')::integer IS DISTINCT FROM (p->>'original_task_version')::integer
    OR snapshot->>'attempt_id' IS DISTINCT FROM p->>'original_attempt_id'
    OR (snapshot->>'runtime_generation')::bigint IS DISTINCT FROM (p->>'prior_runtime_generation')::bigint
    OR (snapshot->>'leader_fence_token')::bigint IS DISTINCT FROM (p->>'prior_leader_fence_token')::bigint
    OR (snapshot->>'fence_token')::bigint IS DISTINCT FROM (p->>'prior_fence_token')::bigint
    OR snapshot->>'authorization_record_id' IS DISTINCT FROM p->>'prior_authorization_id'
    OR (snapshot->>'authorization_version')::integer IS DISTINCT FROM (p->>'prior_authorization_version')::integer
    OR snapshot->>'action_class' IS DISTINCT FROM p->>'prior_action_class'
    OR snapshot->>'lock_set_sha256' IS DISTINCT FROM p->>'prior_lock_set_sha256'
    OR snapshot->>'dependency_sha256' IS DISTINCT FROM p->>'dependency_sha256'
    OR snapshot->>'current_dependency_sha256' IS DISTINCT FROM p->>'dependency_sha256'
    OR snapshot->>'compatibility_sha256' IS DISTINCT FROM p->>'compatibility_sha256'
    OR (snapshot->>'authorization_version')::integer IS DISTINCT FROM (p->>'authority_version')::integer
    OR (snapshot->>'remaining_budget')::integer IS DISTINCT FROM (p->>'remaining_included_budget')::integer
    OR (coalesce((snapshot->>'revoked')::boolean,true)
      AND p->>'disposition' NOT IN ('HOLD_AUTHORITY','HOLD_CAPACITY'))
  THEN RAISE EXCEPTION 'recovery case does not bind exact coordinator checkpoint' USING ERRCODE='23514'; END IF;
  IF p->>'disposition'='COMPLETE_SUCCESSOR_HANDOFF' THEN
    IF coalesce((snapshot->>'execution_journal_complete')::boolean,false) IS DISTINCT FROM true
      OR (snapshot->>'execution_planned_task_version')::integer IS DISTINCT FROM (p->>'original_task_version')::integer
      OR snapshot->>'execution_checkpoint_boundary' IS DISTINCT FROM p->>'checkpoint_boundary'
      OR snapshot->>'execution_checkpoint_sha256' IS DISTINCT FROM p->>'checkpoint_payload_sha256'
      OR snapshot->>'execution_checkpoint_sha256' IS DISTINCT FROM p->>'failure_evidence_sha256'
      OR snapshot->>'execution_candidate_sha256' IS DISTINCT FROM p->>'candidate_sha256'
      OR snapshot->>'execution_evidence_manifest_sha256' IS DISTINCT FROM p->>'valid_work_manifest_sha256'
      OR NOT (((snapshot->>'task_head_version')::integer=(p->>'original_task_version')::integer
          AND snapshot->>'task_head_status'='planned')
        OR ((snapshot->>'task_head_version')::integer=(p->>'original_task_version')::integer+2
          AND snapshot->>'task_head_status'='passed'
          AND coalesce((snapshot->>'execution_closeout_present')::boolean,false))) THEN
      RAISE EXCEPTION 'successor recovery does not bind exact accepted execution checkpoint' USING ERRCODE='23514'; END IF;
  ELSE
    IF snapshot->>'checkpoint_boundary' IS DISTINCT FROM p->>'checkpoint_boundary'
      OR snapshot->>'checkpoint_payload_sha256' IS DISTINCT FROM p->>'checkpoint_payload_sha256'
      OR snapshot->>'baseline_sha256' IS DISTINCT FROM p->>'candidate_sha256'
      OR (snapshot->>'task_head_version')::integer IS DISTINCT FROM (p->>'original_task_version')::integer
      OR (snapshot->>'task_head_status' IS DISTINCT FROM 'planned'
        AND snapshot->>'task_head_status' IS DISTINCT FROM 'verified_candidate') THEN
      RAISE EXCEPTION 'original-task recovery does not bind exact paused checkpoint' USING ERRCODE='23514'; END IF;
  END IF;
  IF p->>'unresolved_action_request_id' IS NOT NULL THEN
    IF build_action.ctrl006_unsettled_request_binding(
      p->>'unresolved_action_request_id',p->>'original_task_id',(p->>'original_task_version')::integer,p->>'prior_action_class',
      p->>'prior_lease_id',p->>'original_attempt_id',p->>'unresolved_action_idempotency_sha256') IS DISTINCT FROM true
    THEN RAISE EXCEPTION 'unresolved action is not the exact unsettled CTRL-004 request' USING ERRCODE='23514'; END IF;
  END IF;
  IF p->>'next_action'='RESUME_ORIGINAL_TASK'
    AND coalesce(snapshot->>'event_kind' NOT IN ('drain','fence'),true) THEN
    RAISE EXCEPTION 'old writer must be paused before recovery resume' USING ERRCODE='55000'; END IF;
  SELECT * INTO prior FROM build_execution.recovery_cases
    WHERE original_task_id=p->>'original_task_id'
      AND failure_fingerprint_sha256=p->>'failure_fingerprint_sha256'
    ORDER BY strategy_revision DESC LIMIT 1;
  IF prior.recovery_case_id IS NOT NULL THEN
    IF p->>'failure_class'='DETERMINISTIC_DEFECT' AND (
      (p->>'strategy_revision')::integer<>prior.strategy_revision+1
      OR p->>'strategy_sha256'=prior.strategy_sha256
      OR p->>'reproduction_sha256'=prior.reproduction_sha256
      OR p->>'research_sha256'=prior.research_sha256) THEN
      RAISE EXCEPTION 'repeated deterministic defect requires a materially different strategy' USING ERRCODE='23514';
    END IF;
  ELSIF (p->>'strategy_revision')::integer<>1 THEN
    RAISE EXCEPTION 'first fingerprint strategy revision must be one' USING ERRCODE='23514';
  END IF;
  INSERT INTO build_execution.recovery_cases VALUES(
    p->>'recovery_case_id',who,p->>'original_task_id',(p->>'original_task_version')::integer,
    p->>'original_attempt_id',p->>'prior_lease_id',(p->>'prior_runtime_generation')::bigint,
    (p->>'prior_leader_fence_token')::bigint,(p->>'prior_fence_token')::bigint,
    p->>'prior_authorization_id',(p->>'prior_authorization_version')::integer,p->>'prior_action_class',
    p->>'prior_lock_set_sha256',p->>'checkpoint_boundary',p->>'checkpoint_payload_sha256',
    p->>'valid_work_manifest_sha256',p->>'failure_evidence_sha256',p->>'dependency_sha256',
    p->>'compatibility_sha256',p->>'candidate_sha256',nullif(p->>'unresolved_action_request_id','NONE'),
    nullif(p->>'unresolved_action_idempotency_sha256','NONE'),(p->>'remaining_included_budget')::integer,
    (p->>'included_capacity_revision')::integer,
    (p->>'authority_version')::integer,(p->>'failure_class')::build_execution.recovery_failure_class,
    p->>'failure_fingerprint_sha256',(p->>'strategy_revision')::integer,p->>'strategy_sha256',
    p->>'reproduction_sha256',p->>'research_sha256',p->>'contract_sha256',p->>'gate_sha256',
    p->>'quality_sha256',p->>'security_sha256',p->>'failure_domain_sha256',p->>'next_action',
    (p->>'disposition')::build_execution.recovery_disposition,p->>'resume_condition_sha256',
    p->>'request_sha256',clock_timestamp());
  RETURN p->>'recovery_case_id';
END
$function$;

CREATE FUNCTION build_execution.append_recovery_event(p_case_id text,p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
DECLARE who text; c build_execution.recovery_cases; old build_execution.recovery_events;
  previous build_execution.recovery_events; sequence_value integer; now_at timestamptz; event_sha_value text;
  revision build_control.ctrl006_forward_revision_source;
BEGIN
  -- Independent observations and external restoration proofs are attestor-only.
  IF p->>'event_kind' IN ('CHILD_REVIEW_ACCEPTED','ACTION_TARGET_READ_BACK',
      'CAPACITY_RESTORED','AUTHORITY_RESOLVED') THEN
    who:=build_execution.principal('attestor');
  ELSE
    who:=build_execution.principal('actor');
  END IF;
  IF build_execution.exact_keys(p,ARRAY['event_kind','idempotency_key','request_sha256','evidence_sha256','subject_id','subject_sha256']) IS DISTINCT FROM true
    OR p->>'event_kind' NOT IN ('FAILURE_OBSERVED','OWNER_RELEASED','STRATEGY_REJECTED','BASELINE_CONFIRMED','ACTION_RECONCILED','CHILD_REPAIR_RECORDED','CHILD_REVIEW_ACCEPTED','CAPACITY_RESTORED','AUTHORITY_RESOLVED','TRUTH_RIGHTS_RESOLVED','SECURITY_RESOLVED','REVIEWER_INTERRUPTED','ACTION_TARGET_READ_BACK','RESUMED','SUCCESSOR_HANDOFF')
    OR p->>'request_sha256'!~'^[0-9a-f]{64}$' OR p->>'evidence_sha256'!~'^[0-9a-f]{64}$'
    OR p->>'subject_sha256'!~'^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'malformed recovery event' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_case_id,0));
  SELECT * INTO c FROM build_execution.recovery_cases WHERE recovery_case_id=p_case_id;
  IF NOT FOUND OR (p->>'event_kind' NOT IN ('CHILD_REVIEW_ACCEPTED','ACTION_TARGET_READ_BACK',
      'CAPACITY_RESTORED','AUTHORITY_RESOLVED') AND c.actor_principal_id<>who)
    OR (p->>'event_kind' IN ('CHILD_REVIEW_ACCEPTED','ACTION_TARGET_READ_BACK',
      'CAPACITY_RESTORED','AUTHORITY_RESOLVED') AND c.actor_principal_id=who) THEN
    RAISE EXCEPTION 'unknown recovery case, wrong owner, or non-independent reviewer' USING ERRCODE='42501'; END IF;
  SELECT * INTO old FROM build_execution.recovery_events WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF old.recovery_case_id<>p_case_id OR old.event_kind::text<>p->>'event_kind'
      OR old.actor_principal_id<>who OR old.request_sha256<>p->>'request_sha256'
      OR old.evidence_sha256<>p->>'evidence_sha256' OR old.subject_id<>p->>'subject_id'
      OR old.subject_sha256<>p->>'subject_sha256' THEN
      RAISE EXCEPTION 'changed recovery event replay' USING ERRCODE='23514'; END IF;
    RETURN old.event_id;
  END IF;
  IF EXISTS(SELECT FROM build_execution.recovery_handoff_links WHERE recovery_case_id=p_case_id) THEN
    RAISE EXCEPTION 'terminal recovery chain is sealed' USING ERRCODE='55000'; END IF;
  IF p->>'event_kind'='OWNER_RELEASED' AND p->>'subject_id'<>c.prior_lease_id THEN
    RAISE EXCEPTION 'owner release does not bind prior lease' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='BASELINE_CONFIRMED' AND p->>'subject_sha256'<>c.candidate_sha256 THEN
    RAISE EXCEPTION 'baseline confirmation changed candidate' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='CHILD_REPAIR_RECORDED' AND (
    c.failure_class<>'DETERMINISTIC_DEFECT' OR p->>'subject_id'!~'^CHILD-REPAIR-[A-Z0-9-]{3,120}$'
    OR EXISTS(SELECT FROM build_execution.recovery_events
      WHERE recovery_case_id=p_case_id AND event_kind='CHILD_REPAIR_RECORDED')) THEN
    RAISE EXCEPTION 'bounded child repair must be unique and bind deterministic defect' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='CHILD_REVIEW_ACCEPTED' AND NOT EXISTS(
    SELECT FROM build_execution.recovery_events repair
    WHERE repair.recovery_case_id=p_case_id AND repair.event_kind='CHILD_REPAIR_RECORDED'
      AND repair.request_sha256=p->>'request_sha256'
      AND p->>'subject_id'='CHILD-REVIEW-'||substr(repair.event_id,16)
      AND p->>'evidence_sha256'=c.candidate_sha256
      AND p->>'subject_sha256'=build_execution.sha256_json(jsonb_build_object(
        'recovery_case_id',p_case_id,'reviewer_principal_id',who,
        'repair_event_id',repair.event_id,'repair_sha256',repair.subject_sha256,
        'candidate_sha256',c.candidate_sha256,'review_request_sha256',p->>'request_sha256'))
  ) THEN RAISE EXCEPTION 'child review must bind authenticated reviewer, exact repair, regression and candidate' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='ACTION_RECONCILED' AND NOT EXISTS(
    SELECT FROM build_execution.action_reconciliations r
    WHERE r.recovery_case_id=p_case_id AND r.action_request_id=p->>'subject_id'
      AND r.reconciliation_sha256=p->>'subject_sha256'
      AND r.callback_request_sha256=p->>'request_sha256'
      AND r.readback_evidence_sha256=p->>'evidence_sha256') THEN
    RAISE EXCEPTION 'action event must bind atomic reconciliation' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='ACTION_TARGET_READ_BACK' THEN
    IF c.unresolved_action_request_id IS NULL
      OR p->>'request_sha256' IS DISTINCT FROM c.request_sha256
      OR p->>'evidence_sha256'!~'^[0-9a-f]{64}$'
      OR p->>'subject_id' NOT IN ('ACTION-READBACK-APPLIED','ACTION-READBACK-NOT-APPLIED','ACTION-READBACK-CONFLICT')
      OR EXISTS(SELECT FROM build_execution.recovery_events
        WHERE recovery_case_id=p_case_id AND event_kind='ACTION_TARGET_READ_BACK')
      OR p->>'subject_sha256' IS DISTINCT FROM build_execution.sha256_json(jsonb_build_object(
        'recovery_case_id',p_case_id,'action_request_id',c.unresolved_action_request_id,
        'target_identity_sha256',build_action.ctrl006_unsettled_request_target_sha(
          c.unresolved_action_request_id,c.original_task_id,c.original_task_version,c.prior_action_class,
          c.prior_lease_id,c.original_attempt_id,c.unresolved_action_idempotency_sha256),
        'readback_class',replace(replace(p->>'subject_id','ACTION-READBACK-',''),'-','_'),
        'attestor_principal_id',who,'observation_evidence_sha256',p->>'evidence_sha256')) THEN
      RAISE EXCEPTION 'action readback must bind authenticated attestor and exact immutable target' USING ERRCODE='23514'; END IF;
  END IF;
  IF p->>'event_kind' IN ('CAPACITY_RESTORED','AUTHORITY_RESOLVED','TRUTH_RIGHTS_RESOLVED','SECURITY_RESOLVED')
    AND (p->>'request_sha256' IS DISTINCT FROM c.request_sha256
      OR p->>'evidence_sha256' IS DISTINCT FROM c.resume_condition_sha256) THEN
    RAISE EXCEPTION 'typed resolution must bind exact case and frozen resume evidence' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind' IN ('CAPACITY_RESTORED','AUTHORITY_RESOLVED') THEN
    SELECT * INTO revision FROM build_control.ctrl006_forward_revision_source
      WHERE capacity_revision_id=p->>'subject_id';
    IF NOT FOUND OR revision.paused_lease_id IS DISTINCT FROM c.prior_lease_id
      OR revision.lock_set_sha256 IS DISTINCT FROM c.prior_lock_set_sha256
      OR revision.old_checkpoint_sha256 IS DISTINCT FROM c.checkpoint_payload_sha256
      OR revision.resource_class IS DISTINCT FROM 'INCLUDED_ZERO_COST'
      OR revision.capacity_units<=0 OR revision.additional_spend_usd_micros<>0
      OR p->>'subject_sha256' IS DISTINCT FROM revision.attestation_sha256 THEN
      RAISE EXCEPTION 'forward recovery proof must bind exact authenticated successor authority and included zero-cost revision' USING ERRCODE='23514'; END IF;
  END IF;
  IF p->>'event_kind'='TRUTH_RIGHTS_RESOLVED' AND p->>'subject_sha256'<>c.quality_sha256 THEN
    RAISE EXCEPTION 'truth/rights resolution must bind frozen quality evidence' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='SECURITY_RESOLVED' AND p->>'subject_sha256'<>c.security_sha256 THEN
    RAISE EXCEPTION 'security resolution must bind frozen security evidence' USING ERRCODE='23514'; END IF;
  IF (p->>'event_kind' IN ('CAPACITY_RESTORED','AUTHORITY_RESOLVED')
      AND c.disposition NOT IN ('HOLD_CAPACITY','HOLD_AUTHORITY'))
    OR (p->>'event_kind'='TRUTH_RIGHTS_RESOLVED' AND c.disposition<>'HOLD_TRUTH_RIGHTS')
    OR (p->>'event_kind'='SECURITY_RESOLVED' AND c.disposition<>'HOLD_SECURITY') THEN
    RAISE EXCEPTION 'typed resolution does not match recovery hold' USING ERRCODE='23514'; END IF;
  IF p->>'event_kind'='STRATEGY_REJECTED' AND p->>'subject_sha256'<>c.strategy_sha256 THEN
    RAISE EXCEPTION 'rejected strategy must bind immutable strategy' USING ERRCODE='23514'; END IF;
  SELECT * INTO previous FROM build_execution.recovery_events WHERE recovery_case_id=p_case_id ORDER BY sequence DESC LIMIT 1;
  sequence_value:=coalesce(previous.sequence,0)+1; now_at:=clock_timestamp();
  event_sha_value:=build_execution.ctrl006_event_sha(p_case_id,sequence_value,p->>'event_kind',who,
    p->>'request_sha256',p->>'evidence_sha256',p->>'subject_id',p->>'subject_sha256',coalesce(previous.event_sha256,''),now_at);
  INSERT INTO build_execution.recovery_events VALUES(p_case_id,sequence_value,'RECOVERY-EVENT-'||event_sha_value,
    (p->>'event_kind')::build_execution.recovery_event_kind,who,p->>'idempotency_key',p->>'request_sha256',
    p->>'evidence_sha256',p->>'subject_id',p->>'subject_sha256',previous.event_sha256,event_sha_value,now_at);
  RETURN 'RECOVERY-EVENT-'||event_sha_value;
END
$function$;

CREATE FUNCTION build_execution.record_action_target_readback(
  p_case_id text,p_readback_class text,p_observation_evidence_sha256 text,p_idempotency_key text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_action SET row_security=off AS $function$
DECLARE who text; c build_execution.recovery_cases; target_sha text; subject text; binding text;
  old build_execution.recovery_events;
BEGIN
  who:=build_execution.principal('attestor');
  IF p_readback_class NOT IN ('APPLIED','NOT_APPLIED','CONFLICT')
    OR p_observation_evidence_sha256!~'^[0-9a-f]{64}$'
    OR p_idempotency_key!~'^recovery-event:[a-zA-Z0-9:_-]{3,180}$' THEN
    RAISE EXCEPTION 'malformed authenticated action readback' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM build_execution.recovery_cases WHERE recovery_case_id=p_case_id;
  IF NOT FOUND OR c.actor_principal_id=who OR c.unresolved_action_request_id IS NULL THEN
    RAISE EXCEPTION 'unknown recovery case or non-independent action readback' USING ERRCODE='42501'; END IF;
  SELECT * INTO old FROM build_execution.recovery_events WHERE idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF old.recovery_case_id<>p_case_id OR old.event_kind<>'ACTION_TARGET_READ_BACK'
      OR old.actor_principal_id<>who
      OR old.subject_id<>'ACTION-READBACK-'||replace(p_readback_class,'_','-')
      OR old.evidence_sha256<>p_observation_evidence_sha256 THEN
      RAISE EXCEPTION 'changed authenticated action readback replay' USING ERRCODE='23514'; END IF;
    RETURN old.event_id;
  END IF;
  target_sha:=build_action.ctrl006_unsettled_request_target_sha(
    c.unresolved_action_request_id,c.original_task_id,c.original_task_version,c.prior_action_class,
    c.prior_lease_id,c.original_attempt_id,c.unresolved_action_idempotency_sha256);
  IF target_sha IS NULL THEN
    RAISE EXCEPTION 'action readback target is absent or already settled' USING ERRCODE='23514'; END IF;
  subject:='ACTION-READBACK-'||replace(p_readback_class,'_','-');
  binding:=build_execution.sha256_json(jsonb_build_object(
    'recovery_case_id',p_case_id,'action_request_id',c.unresolved_action_request_id,
    'target_identity_sha256',target_sha,'readback_class',p_readback_class,
    'attestor_principal_id',who,'observation_evidence_sha256',p_observation_evidence_sha256));
  RETURN build_execution.append_recovery_event(p_case_id,jsonb_build_object(
    'event_kind','ACTION_TARGET_READ_BACK','idempotency_key',p_idempotency_key,
    'request_sha256',c.request_sha256,'evidence_sha256',p_observation_evidence_sha256,
    'subject_id',subject,'subject_sha256',binding));
END
$function$;

CREATE FUNCTION build_execution.reconcile_uncertain_action(p_case_id text,p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_action SET row_security=off AS $function$
DECLARE who text; c build_execution.recovery_cases; old build_execution.action_reconciliations;
  outcome_value text; receipt_value text; reconciliation_value text; settlement jsonb;
  expected_target text; readback build_execution.recovery_events; readback_class_value text;
BEGIN
  who:=build_execution.principal('actor');
  IF build_execution.exact_keys(p,ARRAY['action_request_id','action_idempotency_sha256','settlement_receipt_sha256','callback_request_sha256']) IS DISTINCT FROM true
    OR p->>'callback_request_sha256'<>build_execution.sha256_json(p-'callback_request_sha256') THEN
    RAISE EXCEPTION 'malformed action reconciliation callback' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_case_id,0));
  SELECT * INTO c FROM build_execution.recovery_cases WHERE recovery_case_id=p_case_id;
  IF NOT FOUND OR c.actor_principal_id<>who OR c.unresolved_action_request_id IS NULL
    OR c.unresolved_action_request_id<>p->>'action_request_id'
    OR c.unresolved_action_idempotency_sha256<>p->>'action_idempotency_sha256' THEN
    RAISE EXCEPTION 'reconciliation does not bind exact unresolved action' USING ERRCODE='23514'; END IF;
  SELECT * INTO old FROM build_execution.action_reconciliations WHERE recovery_case_id=p_case_id;
  IF FOUND THEN
    IF old.action_request_id<>p->>'action_request_id' OR old.actor_principal_id<>who
      OR coalesce(old.settlement_receipt_sha256,'NONE')<>p->>'settlement_receipt_sha256'
      OR old.callback_request_sha256<>p->>'callback_request_sha256' THEN
      RAISE EXCEPTION 'changed action reconciliation replay' USING ERRCODE='23514'; END IF;
    RETURN old.reconciliation_sha256;
  END IF;
  expected_target:=build_action.ctrl006_unsettled_request_target_sha(
    c.unresolved_action_request_id,c.original_task_id,c.original_task_version,c.prior_action_class,
    c.prior_lease_id,c.original_attempt_id,c.unresolved_action_idempotency_sha256);
  SELECT * INTO readback FROM build_execution.recovery_events
    WHERE recovery_case_id=p_case_id AND event_kind='ACTION_TARGET_READ_BACK';
  readback_class_value:=replace(replace(readback.subject_id,'ACTION-READBACK-',''),'-','_');
  IF expected_target IS NULL OR readback.event_id IS NULL
    OR readback.actor_principal_id=c.actor_principal_id
    OR readback.request_sha256<>c.request_sha256
    OR readback.subject_sha256<>build_execution.sha256_json(jsonb_build_object(
      'recovery_case_id',p_case_id,'action_request_id',c.unresolved_action_request_id,
      'target_identity_sha256',expected_target,'readback_class',readback_class_value,
      'attestor_principal_id',readback.actor_principal_id,
      'observation_evidence_sha256',readback.evidence_sha256)) THEN
    RAISE EXCEPTION 'readback does not bind exact target and authenticated independent observation' USING ERRCODE='23514'; END IF;
  IF readback_class_value='CONFLICT' THEN
    IF p->>'settlement_receipt_sha256'<>'NONE' THEN RAISE EXCEPTION 'conflict cannot settle' USING ERRCODE='23514'; END IF;
    outcome_value:=NULL; receipt_value:=NULL;
  ELSE
    IF p->>'settlement_receipt_sha256'!~'^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'settlement receipt required' USING ERRCODE='22023'; END IF;
    outcome_value:=CASE readback_class_value WHEN 'APPLIED' THEN 'consumed' ELSE 'cancelled' END;
    settlement:=build_action.settle(p->>'action_request_id',outcome_value,p->>'settlement_receipt_sha256');
    IF settlement->>'outcome' IS DISTINCT FROM outcome_value
      OR settlement->>'receipt_sha256' IS DISTINCT FROM p->>'settlement_receipt_sha256'
      OR settlement->>'request_id' IS DISTINCT FROM p->>'action_request_id' THEN
      RAISE EXCEPTION 'CTRL-004 settlement did not bind reconciliation' USING ERRCODE='23514'; END IF;
    receipt_value:=p->>'settlement_receipt_sha256';
  END IF;
  reconciliation_value:=build_execution.sha256_json(jsonb_build_object(
    'case',p_case_id,'actor',who,'readback_event_sha256',readback.event_sha256,'callback',p));
  INSERT INTO build_execution.action_reconciliations VALUES(p_case_id,p->>'action_request_id',who,
    readback_class_value::build_execution.action_readback_class,expected_target,
    readback.evidence_sha256,outcome_value,receipt_value,p->>'callback_request_sha256',reconciliation_value,clock_timestamp());
  PERFORM build_execution.append_recovery_event(p_case_id,jsonb_build_object(
    'event_kind','ACTION_RECONCILED',
    'idempotency_key','recovery-event:action-reconciled:'||p_case_id,
    'request_sha256',p->>'callback_request_sha256','evidence_sha256',readback.evidence_sha256,
    'subject_id',p->>'action_request_id','subject_sha256',reconciliation_value));
  RETURN reconciliation_value;
END
$function$;

CREATE FUNCTION build_execution.ctrl006_chain_sha(p_case_id text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $function$
  SELECT build_execution.sha256_json(jsonb_build_object(
    'case_request_sha256',c.request_sha256,
    'events',coalesce((SELECT jsonb_agg(e.event_sha256 ORDER BY e.sequence) FROM build_execution.recovery_events e WHERE e.recovery_case_id=c.recovery_case_id),'[]'::jsonb),
    'reconciliation_sha256',(SELECT r.reconciliation_sha256 FROM build_execution.action_reconciliations r WHERE r.recovery_case_id=c.recovery_case_id)
  )) FROM build_execution.recovery_cases c WHERE c.recovery_case_id=p_case_id
$function$;

CREATE VIEW build_execution.recovery_case_state WITH (security_barrier=true) AS
SELECT c.recovery_case_id,c.original_task_id,c.original_task_version,c.original_attempt_id,
  c.failure_class,c.failure_fingerprint_sha256,c.strategy_revision,c.disposition,c.next_action,
  EXISTS(SELECT FROM build_execution.recovery_events e WHERE e.recovery_case_id=c.recovery_case_id AND e.event_kind='OWNER_RELEASED') owner_released,
  EXISTS(SELECT FROM build_execution.recovery_events e WHERE e.recovery_case_id=c.recovery_case_id AND e.event_kind='BASELINE_CONFIRMED') baseline_confirmed,
  r.readback_class,h.route terminal_route,
  CASE WHEN h.recovery_case_id IS NOT NULL THEN 'COMPLETE'
    WHEN r.readback_class='CONFLICT' OR c.disposition::text LIKE 'HOLD_%' THEN 'HELD'
    WHEN c.unresolved_action_request_id IS NOT NULL AND r.recovery_case_id IS NULL THEN 'WAITING_ACTION_READBACK'
    ELSE 'PENDING_EVIDENCE' END derived_state
FROM build_execution.recovery_cases c
LEFT JOIN build_execution.action_reconciliations r USING(recovery_case_id)
LEFT JOIN build_execution.recovery_handoff_links h USING(recovery_case_id);

CREATE FUNCTION build_execution.recovery_case_ready(p_case_id text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_control SET row_security=off AS $function$
DECLARE c build_execution.recovery_cases; r build_execution.action_reconciliations;
  snapshot jsonb;
BEGIN
  SELECT * INTO c FROM build_execution.recovery_cases WHERE recovery_case_id=p_case_id;
  IF NOT FOUND OR EXISTS(SELECT FROM build_execution.recovery_handoff_links WHERE recovery_case_id=p_case_id)
    OR NOT EXISTS(SELECT FROM build_execution.recovery_events WHERE recovery_case_id=p_case_id AND event_kind='OWNER_RELEASED')
    OR NOT EXISTS(SELECT FROM build_execution.recovery_events WHERE recovery_case_id=p_case_id AND event_kind='BASELINE_CONFIRMED' AND subject_sha256=c.candidate_sha256)
  THEN RETURN false; END IF;
  snapshot:=build_control.ctrl006_recovery_snapshot(c.prior_lease_id);
  IF snapshot IS NULL OR snapshot->>'task_id' IS DISTINCT FROM c.original_task_id
    OR (snapshot->>'task_version')::integer IS DISTINCT FROM c.original_task_version
    OR snapshot->>'attempt_id' IS DISTINCT FROM c.original_attempt_id
    OR (snapshot->>'runtime_generation')::bigint IS DISTINCT FROM c.prior_runtime_generation
    OR (snapshot->>'leader_fence_token')::bigint IS DISTINCT FROM c.prior_leader_fence_token
    OR (snapshot->>'fence_token')::bigint IS DISTINCT FROM c.prior_fence_token
    OR snapshot->>'authorization_record_id' IS DISTINCT FROM c.prior_authorization_id
    OR (snapshot->>'authorization_version')::integer IS DISTINCT FROM c.prior_authorization_version
    OR snapshot->>'action_class' IS DISTINCT FROM c.prior_action_class
    OR snapshot->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256
    OR (c.disposition<>'COMPLETE_SUCCESSOR_HANDOFF'
      AND (snapshot->>'remaining_budget')::integer IS DISTINCT FROM c.remaining_included_budget)
    OR snapshot->>'dependency_sha256' IS DISTINCT FROM c.dependency_sha256
    OR snapshot->>'current_dependency_sha256' IS DISTINCT FROM c.dependency_sha256
    OR snapshot->>'compatibility_sha256' IS DISTINCT FROM c.compatibility_sha256
    OR (snapshot->>'authorization_version')::integer IS DISTINCT FROM c.authority_version
    OR (c.disposition NOT IN ('HOLD_AUTHORITY','HOLD_CAPACITY')
      AND coalesce((snapshot->>'revoked')::boolean,true))
    OR (c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY')
      AND coalesce((snapshot->>'revoked')::boolean,false) IS DISTINCT FROM true)
    OR (c.disposition='RESUME_ORIGINAL_TASK'
      AND coalesce(snapshot->>'event_kind' NOT IN ('drain','fence'),true)) THEN RETURN false; END IF;
  IF c.disposition='COMPLETE_SUCCESSOR_HANDOFF' THEN
    IF snapshot->>'event_kind' IS DISTINCT FROM 'released'
      OR coalesce((snapshot->>'execution_journal_complete')::boolean,false) IS DISTINCT FROM true
      OR (snapshot->>'execution_planned_task_version')::integer IS DISTINCT FROM c.original_task_version
      OR snapshot->>'execution_checkpoint_boundary' IS DISTINCT FROM c.checkpoint_boundary
      OR snapshot->>'execution_checkpoint_sha256' IS DISTINCT FROM c.checkpoint_payload_sha256
      OR snapshot->>'execution_candidate_sha256' IS DISTINCT FROM c.candidate_sha256
      OR snapshot->>'execution_evidence_manifest_sha256' IS DISTINCT FROM c.valid_work_manifest_sha256
      OR (snapshot->>'task_head_version')::integer IS DISTINCT FROM c.original_task_version+2
      OR snapshot->>'task_head_status' IS DISTINCT FROM 'passed'
      OR coalesce((snapshot->>'execution_closeout_present')::boolean,false) IS DISTINCT FROM true
    THEN RETURN false; END IF;
  ELSIF snapshot->>'checkpoint_boundary' IS DISTINCT FROM c.checkpoint_boundary
    OR snapshot->>'checkpoint_payload_sha256' IS DISTINCT FROM c.checkpoint_payload_sha256
    OR snapshot->>'baseline_sha256' IS DISTINCT FROM c.candidate_sha256
    OR (snapshot->>'task_head_version')::integer IS DISTINCT FROM c.original_task_version
    OR (snapshot->>'task_head_status' IS DISTINCT FROM 'planned'
      AND snapshot->>'task_head_status' IS DISTINCT FROM 'verified_candidate') THEN RETURN false;
  END IF;
  IF c.unresolved_action_request_id IS NOT NULL THEN
    SELECT * INTO r FROM build_execution.action_reconciliations WHERE recovery_case_id=p_case_id;
    IF r.recovery_case_id IS NULL OR r.readback_class='CONFLICT' THEN RETURN false; END IF;
  END IF;
  IF c.failure_class='DETERMINISTIC_DEFECT' AND NOT EXISTS(
    SELECT FROM build_execution.recovery_events repair
    JOIN build_execution.recovery_events review
      ON review.recovery_case_id=repair.recovery_case_id
     AND review.event_kind='CHILD_REVIEW_ACCEPTED'
     AND review.request_sha256=repair.request_sha256
     AND review.actor_principal_id<>c.actor_principal_id
     AND review.evidence_sha256=c.candidate_sha256
     AND review.subject_id='CHILD-REVIEW-'||substr(repair.event_id,16)
    WHERE repair.recovery_case_id=p_case_id AND repair.event_kind='CHILD_REPAIR_RECORDED') THEN RETURN false; END IF;
  IF c.disposition='HOLD_TRUTH_RIGHTS' AND NOT EXISTS(
    SELECT FROM build_execution.recovery_events WHERE recovery_case_id=p_case_id AND event_kind='TRUTH_RIGHTS_RESOLVED'
      AND request_sha256=c.request_sha256 AND evidence_sha256=c.resume_condition_sha256
      AND subject_sha256=c.quality_sha256) THEN RETURN false; END IF;
  IF c.disposition='HOLD_SECURITY' AND NOT EXISTS(
    SELECT FROM build_execution.recovery_events WHERE recovery_case_id=p_case_id AND event_kind='SECURITY_RESOLVED'
      AND request_sha256=c.request_sha256 AND evidence_sha256=c.resume_condition_sha256
      AND subject_sha256=c.security_sha256) THEN RETURN false; END IF;
  IF c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') AND NOT EXISTS(
    SELECT FROM build_execution.recovery_events authority_event
    JOIN build_execution.recovery_events capacity_event
      ON capacity_event.recovery_case_id=authority_event.recovery_case_id
     AND capacity_event.event_kind='CAPACITY_RESTORED'
     AND capacity_event.subject_id=authority_event.subject_id
     AND capacity_event.subject_sha256=authority_event.subject_sha256
    JOIN build_control.ctrl006_forward_revision_source revision
      ON revision.capacity_revision_id=authority_event.subject_id
    WHERE authority_event.recovery_case_id=p_case_id
      AND authority_event.event_kind='AUTHORITY_RESOLVED'
      AND authority_event.request_sha256=c.request_sha256
      AND authority_event.evidence_sha256=c.resume_condition_sha256
      AND capacity_event.request_sha256=c.request_sha256
      AND capacity_event.evidence_sha256=c.resume_condition_sha256
      AND revision.paused_lease_id=c.prior_lease_id
      AND revision.lock_set_sha256=c.prior_lock_set_sha256
      AND revision.old_checkpoint_sha256=c.checkpoint_payload_sha256
      AND revision.resource_class='INCLUDED_ZERO_COST'
      AND revision.capacity_units>0 AND revision.additional_spend_usd_micros=0
      AND revision.attestation_sha256=authority_event.subject_sha256
  ) THEN RETURN false; END IF;
  IF c.disposition='HOLD_CONFLICT' THEN RETURN false; END IF;
  RETURN true;
END
$function$;

CREATE FUNCTION build_execution.resume_recovery_case(p_case_id text,p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_control SET row_security=off AS $function$
DECLARE who text; c build_execution.recovery_cases; old build_execution.recovery_handoff_links;
  resumed build_control.coordinator_leases; locks text[]; chain text; forward_result jsonb;
BEGIN
  who:=build_execution.principal('actor');
  IF p IS NULL OR p->>'request_sha256'<>build_execution.sha256_json(p-'request_sha256') THEN
    RAISE EXCEPTION 'malformed recovery resume request' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_case_id,0));
  SELECT * INTO c FROM build_execution.recovery_cases WHERE recovery_case_id=p_case_id;
  IF c.recovery_case_id IS NULL THEN
    RAISE EXCEPTION 'recovery case is not ready for original-task resume' USING ERRCODE='55000'; END IF;
  IF c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') THEN
    IF build_execution.exact_keys(p,ARRAY['capacity_revision_id','paused_lease_id','new_runtime_generation','lease_seconds','idempotency_key','request_sha256']) IS DISTINCT FROM true
      OR p->>'capacity_revision_id'!~'^CAPACITY-REVISION-[0-9a-f]{64}$'
      OR p->>'paused_lease_id' IS DISTINCT FROM c.prior_lease_id
      OR p->>'new_runtime_generation'!~'^[1-9][0-9]{0,14}$'
      OR p->>'lease_seconds'!~'^[1-9][0-9]{0,2}$'
      OR (p->>'lease_seconds')::integer>720
      OR p->>'idempotency_key'!~'^coord-forward-recover:[a-zA-Z0-9:_-]{3,170}$' THEN
      RAISE EXCEPTION 'malformed forward recovery resume request' USING ERRCODE='22023'; END IF;
  ELSE
    IF build_execution.exact_keys(p,ARRAY['new_admission_id','coordinator_id','new_runtime_generation','new_lock_claims','lease_seconds','idempotency_key','request_sha256']) IS DISTINCT FROM true
      OR jsonb_typeof(p->'new_lock_claims')<>'array'
      OR p->>'new_runtime_generation'!~'^[1-9][0-9]{0,14}$'
      OR p->>'lease_seconds'!~'^[1-9][0-9]{0,2}$'
      OR (p->>'lease_seconds')::integer>720 THEN
      RAISE EXCEPTION 'malformed recovery resume request' USING ERRCODE='22023'; END IF;
    SELECT array_agg(value ORDER BY value) INTO locks FROM jsonb_array_elements_text(p->'new_lock_claims');
    IF locks IS NULL OR cardinality(locks)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p->'new_lock_claims')) THEN
      RAISE EXCEPTION 'new lock claims must be nonempty and unique' USING ERRCODE='22023'; END IF;
  END IF;
  chain:=build_execution.ctrl006_chain_sha(p_case_id);
  SELECT * INTO old FROM build_execution.recovery_handoff_links WHERE recovery_case_id=p_case_id;
  IF FOUND THEN
    IF old.route<>'RESUME_ORIGINAL_TASK' OR old.request_sha256<>p->>'request_sha256' OR old.chain_sha256<>chain THEN
      RAISE EXCEPTION 'changed recovery resume replay' USING ERRCODE='23514'; END IF;
    RETURN old.resumed_lease_id;
  END IF;
  IF c.actor_principal_id<>who
    OR c.disposition NOT IN ('RESUME_ORIGINAL_TASK','HOLD_TRUTH_RIGHTS','HOLD_SECURITY','HOLD_AUTHORITY','HOLD_CAPACITY')
    OR build_execution.recovery_case_ready(p_case_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'recovery case is not ready for original-task resume' USING ERRCODE='55000'; END IF;
  IF c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') THEN
    IF NOT EXISTS(
      SELECT FROM build_execution.recovery_events authority_event
      JOIN build_execution.recovery_events capacity_event
        ON capacity_event.recovery_case_id=authority_event.recovery_case_id
       AND capacity_event.event_kind='CAPACITY_RESTORED'
       AND capacity_event.subject_id=authority_event.subject_id
       AND capacity_event.subject_sha256=authority_event.subject_sha256
      WHERE authority_event.recovery_case_id=p_case_id
        AND authority_event.event_kind='AUTHORITY_RESOLVED'
        AND authority_event.subject_id=p->>'capacity_revision_id'
    ) THEN RAISE EXCEPTION 'forward recovery request is not bound to the attested recovery chain' USING ERRCODE='23514'; END IF;
    forward_result:=build_control.forward_recover_coordinator(p);
    IF forward_result->>'successor_lease_id' IS NULL
      OR forward_result->>'successor_lease_id'=c.prior_lease_id
      OR forward_result->>'successor_lease_id'!~'^COORD-LEASE-[0-9a-f]{64}$'
      OR jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'
      OR jsonb_typeof(forward_result->'new_fence_token') IS DISTINCT FROM 'number'
      OR forward_result->>'new_runtime_generation'!~'^[1-9][0-9]{0,14}$'
      OR forward_result->>'new_fence_token'!~'^[1-9][0-9]{0,18}$'
      OR forward_result->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256
      OR forward_result->>'result_sha256' IS DISTINCT FROM build_execution.sha256_json(forward_result-'result_sha256') THEN
      RAISE EXCEPTION 'forward CTRL-003 recovery did not atomically supersede stale writer' USING ERRCODE='23514'; END IF;
    IF (forward_result->>'new_runtime_generation')::bigint<=c.prior_runtime_generation
      OR (forward_result->>'new_runtime_generation')::bigint<>(p->>'new_runtime_generation')::bigint
      OR (forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric THEN
      RAISE EXCEPTION 'forward CTRL-003 recovery did not return a strictly newer exact generation and fence' USING ERRCODE='23514'; END IF;
    INSERT INTO build_execution.recovery_handoff_links VALUES(p_case_id,'RESUME_ORIGINAL_TASK',forward_result->>'successor_lease_id',NULL,NULL,chain,p->>'request_sha256',clock_timestamp());
    RETURN forward_result->>'successor_lease_id';
  END IF;
  IF build_control.lock_set_sha256(locks) IS DISTINCT FROM c.prior_lock_set_sha256 THEN
    RAISE EXCEPTION 'new lock claims do not equal frozen recovery lock set' USING ERRCODE='23514'; END IF;
  resumed:=build_control.resume_coordinator(c.prior_lease_id,c.original_task_id,c.original_attempt_id,
    c.prior_runtime_generation,c.prior_leader_fence_token,c.prior_fence_token,c.prior_authorization_id,
    c.prior_authorization_version,c.prior_action_class,c.prior_lock_set_sha256,p->>'new_admission_id',
    p->>'coordinator_id',(p->>'new_runtime_generation')::bigint,locks,(p->>'lease_seconds')::integer,
    chain,true,p->>'idempotency_key',p->>'request_sha256');
  IF resumed.resume_from_lease_id<>c.prior_lease_id OR resumed.task_id<>c.original_task_id
    OR resumed.attempt_id<>c.original_attempt_id OR resumed.runtime_generation<=c.prior_runtime_generation
    OR resumed.fence_token<=c.prior_fence_token THEN
    RAISE EXCEPTION 'CTRL-003 resume did not supersede stale writer' USING ERRCODE='23514'; END IF;
  INSERT INTO build_execution.recovery_handoff_links VALUES(p_case_id,'RESUME_ORIGINAL_TASK',resumed.lease_id,NULL,NULL,chain,p->>'request_sha256',clock_timestamp());
  RETURN resumed.lease_id;
END
$function$;

CREATE FUNCTION build_execution.complete_recovered_successor_handoff(p_case_id text,p jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_control SET row_security=off AS $function$
DECLARE who text; c build_execution.recovery_cases; old build_execution.recovery_handoff_links;
  link build_execution.execution_closeout_links; attempt build_execution.execution_attempts;
  receipt text; chain text;
BEGIN
  who:=build_execution.principal('actor');
  IF build_execution.exact_keys(p,ARRAY['execution_attempt_id','outbox_id','event_id','event_sha256','successor_task_id','successor_task_version','receipt_sha256','request_sha256']) IS DISTINCT FROM true
    OR p->>'successor_task_version'!~'^[1-9][0-9]{0,7}$'
    OR p->>'event_sha256'!~'^[0-9a-f]{64}$' OR p->>'receipt_sha256'!~'^[0-9a-f]{64}$'
    OR p->>'request_sha256'<>build_execution.sha256_json(p-'request_sha256') THEN
    RAISE EXCEPTION 'malformed recovered successor handoff' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_case_id,0));
  SELECT * INTO c FROM build_execution.recovery_cases WHERE recovery_case_id=p_case_id;
  chain:=build_execution.ctrl006_chain_sha(p_case_id);
  SELECT * INTO old FROM build_execution.recovery_handoff_links WHERE recovery_case_id=p_case_id;
  IF FOUND THEN
    IF old.route<>'COMPLETE_SUCCESSOR_HANDOFF' OR old.successor_outbox_id<>p->>'outbox_id'
      OR old.successor_receipt_sha256<>p->>'receipt_sha256' OR old.request_sha256<>p->>'request_sha256'
      OR old.chain_sha256<>chain THEN RAISE EXCEPTION 'changed successor handoff replay' USING ERRCODE='23514'; END IF;
    RETURN old.successor_receipt_sha256;
  END IF;
  IF c.recovery_case_id IS NULL OR c.actor_principal_id<>who OR c.disposition<>'COMPLETE_SUCCESSOR_HANDOFF'
    OR build_execution.recovery_case_ready(p_case_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'recovery case is not ready for successor handoff' USING ERRCODE='55000'; END IF;
  SELECT * INTO link FROM build_execution.execution_closeout_links WHERE execution_attempt_id=p->>'execution_attempt_id';
  SELECT * INTO attempt FROM build_execution.execution_attempts WHERE execution_attempt_id=p->>'execution_attempt_id';
  IF link.execution_attempt_id IS NULL OR link.outbox_id<>p->>'outbox_id' OR link.pass_event_id<>p->>'event_id'
    OR attempt.execution_attempt_id IS NULL OR attempt.task_id<>c.original_task_id
    OR attempt.planned_task_version<>c.original_task_version
    OR attempt.coordinator_attempt_id<>c.original_attempt_id
    OR attempt.candidate_sha256<>c.candidate_sha256
    OR attempt.successor_task_id<>p->>'successor_task_id'
    OR attempt.successor_task_version<>(p->>'successor_task_version')::integer THEN
    RAISE EXCEPTION 'successor handoff lacks exact accepted closeout link' USING ERRCODE='23514'; END IF;
  receipt:=build_execution.consume_successor_outbox(p->>'outbox_id',p->>'event_id',p->>'event_sha256',
    p->>'successor_task_id',(p->>'successor_task_version')::integer,p->>'receipt_sha256');
  IF receipt<>p->>'receipt_sha256' THEN RAISE EXCEPTION 'CTRL-005 receipt mismatch' USING ERRCODE='23514'; END IF;
  INSERT INTO build_execution.recovery_handoff_links VALUES(p_case_id,'COMPLETE_SUCCESSOR_HANDOFF',NULL,
    p->>'outbox_id',receipt,chain,p->>'request_sha256',clock_timestamp());
  RETURN receipt;
END
$function$;

DO $seal$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['recovery_cases','recovery_events','action_reconciliations','recovery_handoff_links'] LOOP
    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_execution_guardian',t);
    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl006_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl006_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t);
  END LOOP;
END $seal$;

ALTER TYPE build_execution.recovery_failure_class OWNER TO veroxa_execution_guardian;
ALTER TYPE build_execution.recovery_disposition OWNER TO veroxa_execution_guardian;
ALTER TYPE build_execution.recovery_event_kind OWNER TO veroxa_execution_guardian;
ALTER TYPE build_execution.action_readback_class OWNER TO veroxa_execution_guardian;
ALTER VIEW build_execution.recovery_case_state OWNER TO veroxa_execution_guardian;
ALTER VIEW build_control.ctrl006_recovery_snapshot_source OWNER TO veroxa_coordinator_guardian;
ALTER VIEW build_control.ctrl006_authority_reissue_source OWNER TO veroxa_coordinator_guardian;
ALTER VIEW build_control.ctrl006_forward_revision_source OWNER TO veroxa_coordinator_guardian;
ALTER VIEW build_action.ctrl006_unsettled_request_source OWNER TO veroxa_action_guardian;

-- Every SECURITY DEFINER function introduced by CTRL-006 has one explicit,
-- catalog-testable owner.  Do not rely on a name-pattern loop: the earlier
-- loop omitted record_action_target_readback.
ALTER FUNCTION build_control.ctrl006_recovery_snapshot(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_control.ctrl006_authority_reissue_snapshot(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_action.ctrl006_unsettled_request_binding(text,text,integer,text,text,text,text)
  OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_action.ctrl006_unsettled_request_target_sha(text,text,integer,text,text,text,text)
  OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl006_event_sha(text,integer,text,text,text,text,text,text,text,timestamptz)
  OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl006_case_request_sha(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl006_failure_fingerprint(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.open_recovery_case(jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.append_recovery_event(text,jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.record_action_target_readback(text,text,text,text)
  OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.reconcile_uncertain_action(text,jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.ctrl006_chain_sha(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.recovery_case_ready(text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.resume_recovery_case(text,jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.complete_recovered_successor_handoff(text,jsonb)
  OWNER TO veroxa_execution_guardian;

REVOKE ALL ON TABLE build_execution.recovery_cases,build_execution.recovery_events,
  build_execution.action_reconciliations,build_execution.recovery_handoff_links,
  build_execution.recovery_case_state FROM PUBLIC;
REVOKE ALL ON TABLE build_control.ctrl006_recovery_snapshot_source,
  build_control.ctrl006_authority_reissue_source,
  build_control.ctrl006_forward_revision_source,
  build_action.ctrl006_unsettled_request_source FROM PUBLIC;
REVOKE ALL ON FUNCTION build_execution.open_recovery_case(jsonb),
  build_execution.append_recovery_event(text,jsonb),
  build_execution.record_action_target_readback(text,text,text,text),
  build_execution.reconcile_uncertain_action(text,jsonb),
  build_execution.recovery_case_ready(text),build_execution.resume_recovery_case(text,jsonb),
  build_execution.complete_recovered_successor_handoff(text,jsonb),
  build_execution.ctrl006_event_sha(text,integer,text,text,text,text,text,text,text,timestamptz),
  build_execution.ctrl006_case_request_sha(jsonb),build_execution.ctrl006_failure_fingerprint(jsonb),
  build_execution.ctrl006_chain_sha(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION build_control.ctrl006_recovery_snapshot(text),
  build_control.ctrl006_authority_reissue_snapshot(text),
  build_action.ctrl006_unsettled_request_binding(text,text,integer,text,text,text,text),
  build_action.ctrl006_unsettled_request_target_sha(text,text,integer,text,text,text,text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION build_execution.open_recovery_case(jsonb),
  build_execution.append_recovery_event(text,jsonb),
  build_execution.reconcile_uncertain_action(text,jsonb),
  build_execution.recovery_case_ready(text),
  build_execution.resume_recovery_case(text,jsonb),
  build_execution.complete_recovered_successor_handoff(text,jsonb) TO veroxa_action_actor;

GRANT EXECUTE ON FUNCTION build_execution.append_recovery_event(text,jsonb)
  TO veroxa_action_attestor;
GRANT EXECUTE ON FUNCTION build_execution.record_action_target_readback(text,text,text,text)
  TO veroxa_action_attestor;

GRANT SELECT ON TABLE build_control.ctrl006_recovery_snapshot_source,
  build_control.ctrl006_authority_reissue_source,
  build_control.ctrl006_forward_revision_source,
  build_action.ctrl006_unsettled_request_source TO veroxa_execution_guardian;

-- The recovery snapshot and exact-lock resume checks evaluate these accepted
-- CTRL-003 read-only helpers as the invoking execution guardian. Grant only
-- those digest helpers; do not expose predecessor tables or a broader API.
GRANT EXECUTE ON FUNCTION build_control.coordinator_dependency_sha256(text),
  build_control.canonical_lock_set(text[]),
  build_control.lock_set_sha256(text[])
  TO veroxa_execution_guardian;

GRANT EXECUTE ON FUNCTION build_action.settle(text,text,text),
  build_action.ctrl006_unsettled_request_binding(text,text,integer,text,text,text,text),
  build_action.ctrl006_unsettled_request_target_sha(text,text,integer,text,text,text,text),
  build_control.ctrl006_recovery_snapshot(text),
  build_control.ctrl006_authority_reissue_snapshot(text),
  build_control.forward_recover_coordinator(jsonb),
  build_control.resume_coordinator(text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,text[],integer,text,boolean,text,text),
  build_execution.consume_successor_outbox(text,text,text,text,integer,text) TO veroxa_execution_guardian;

ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian IN SCHEMA build_execution REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian IN SCHEMA build_execution REVOKE ALL ON TABLES FROM PUBLIC;
