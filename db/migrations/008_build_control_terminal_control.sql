-- CTRL-008: authenticated terminal control for the finite Gate-1 wave.
-- It composes the accepted coordinator/action/execution/recovery/guard APIs;
-- it is not a scheduler, controller, executor, recovery engine, guard, or PASS store.

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='veroxa_terminal_guardian') THEN
    CREATE ROLE veroxa_terminal_guardian NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $roles$;

CREATE TYPE build_execution.ctrl008_terminal_mode AS ENUM (
  'REVOKE_NEW_WORK','DRAIN_AND_SEAL','EMERGENCY_HOLD'
);
CREATE TYPE build_execution.ctrl008_terminal_state AS ENUM ('REVOKED','SEALED','HELD');

-- All caller-supplied terminal payloads are bounded control metadata.  Scan
-- the canonical JSON text so forbidden material is rejected in object keys,
-- scalar values, arrays, and nested objects before any durable insert.  Both
-- serialized size and recursive depth are explicit independent bounds.
-- Legitimate variable facts use closed enums/identifiers or digests.
CREATE FUNCTION build_execution.ctrl008_caller_payload_safe(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT
SET search_path=pg_catalog AS $f$
  WITH RECURSIVE nodes(value,depth) AS (
    SELECT p,0
    UNION ALL
    SELECT child.value,nodes.depth+1
    FROM nodes
    CROSS JOIN LATERAL (
      SELECT value FROM jsonb_each(
        CASE WHEN jsonb_typeof(nodes.value)='object' THEN nodes.value ELSE '{}'::jsonb END)
      UNION ALL
      SELECT value FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(nodes.value)='array' THEN nodes.value ELSE '[]'::jsonb END)
    ) child
    WHERE nodes.depth<=16
  )
  SELECT octet_length(p::text)<=16384
    AND NOT EXISTS(SELECT FROM nodes WHERE depth>16)
    AND p::text !~* '(customer|provider|restaurant|campaign|credential|secret|password|passphrase|private[_ -]?key|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|bearer|e[-_ ]?mail|phone|telephone|address|product[_ -]?os|customer[_ -]?content)'
    AND p::text !~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
    AND p::text !~* '((https?|ftp)://|www\.)'
    AND p::text !~* '(\+[1-9][0-9]{7,14}|\([0-9]{3}\)[ .-]?[0-9]{3}[ .-][0-9]{4}|[0-9]{3}[ .-][0-9]{3}[ .-][0-9]{4})'
    AND p::text !~* '[0-9]{1,6}[[:space:]]+[a-z0-9 .''-]+[[:space:]](street|st|road|rd|avenue|ave|boulevard|blvd|lane|ln|drive|dr|court|ct|highway|hwy)([^a-z0-9]|$)'
$f$;

-- The accepted Gate-1 DAG calls its finite build program PROGRAM-A while the
-- owner-facing terminal namespace is VEROXA-2.2.  This narrow adapter is the
-- only canonicalization boundary: it applies only to an exact PROGRAM-A task
-- in GATE-001 and preserves the coordinator-native namespace separately for
-- serialization with CTRL-003.
CREATE FUNCTION build_execution.ctrl008_terminal_program(p_coordinator_program text,p_task text)
RETURNS text LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_control SET row_security=off AS $f$
  SELECT CASE WHEN p_coordinator_program='PROGRAM-A' AND EXISTS(
    SELECT FROM build_control.task_identities t
    WHERE t.task_id=p_task AND t.gate_id='GATE-001'
  ) THEN 'VEROXA-2.2' ELSE p_coordinator_program END
$f$;

-- Privacy-safe, immutable predecessor projections.  CTRL-008 never updates them.
CREATE VIEW build_control.ctrl008_wave_source WITH (security_barrier=true) AS
SELECT l.lease_id,
  build_execution.ctrl008_terminal_program(l.program_id,l.task_id) program_id,
  l.program_id coordinator_program_id,t.gate_id,l.wave_id,l.control_epoch,l.task_id,l.task_version,
  l.attempt_id,l.runtime_generation,l.fence_token,l.authorization_record_id,
  l.authorization_version,l.lock_set_sha256,h.event_kind,h.expires_at,
  EXISTS(SELECT FROM build_control.coordinator_authority_revocations r
    WHERE r.authorization_record_id=l.authorization_record_id
      AND r.authorization_version=l.authorization_version AND r.task_id=l.task_id) revoked
FROM build_control.coordinator_leases l
JOIN build_control.coordinator_lease_heads h USING(lease_id)
JOIN build_control.task_identities t ON t.task_id=l.task_id;

CREATE VIEW build_action.ctrl008_action_source WITH (security_barrier=true) AS
SELECT d.request_id,d.authorization_id,d.authorization_version,d.request,d.response,
  EXISTS(SELECT FROM build_action.settlements s WHERE s.request_id=d.request_id) settled
FROM build_action.decisions d;

-- Narrow immutable action-authority projection used only to authenticate the
-- terminal authority compatibility binding.  It does not issue authority.
CREATE VIEW build_action.ctrl008_terminal_authority_source WITH (security_barrier=true) AS
SELECT g.authorization_id,g.version,g.issuer_id,g.program_id,g.gate_id,g.task_id,
  g.task_version,g.wave_id,g.control_epoch,g.valid_from,g.expires_at,g.coordinator,
  EXISTS(SELECT FROM build_action.revocations r
    WHERE r.authorization_id=g.authorization_id) revoked
FROM build_action.grants g;

-- The action guardian owns the RLS-protected revocation history.  Expose only
-- the one Boolean needed by CTRL-008; callers cannot enumerate or project a
-- revocation row.  The body is static and the search path is catalog-only.
CREATE FUNCTION build_action.ctrl008_action_authority_revoked(p_authorization_id text)
RETURNS boolean LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog SET row_security=off AS $f$
  SELECT EXISTS(SELECT FROM build_action.revocations r
    WHERE r.authorization_id=p_authorization_id)
$f$;

CREATE VIEW build_execution.ctrl008_execution_source WITH (security_barrier=true) AS
SELECT a.execution_attempt_id,a.wave_id,a.control_epoch,a.coordinator_lease_id,
  build_execution.execution_journal_complete(a.execution_attempt_id) journal_complete,
  c.execution_attempt_id IS NOT NULL closeout_present,c.outbox_id,
  r.outbox_id IS NOT NULL successor_receipt_present
FROM build_execution.execution_attempts a
LEFT JOIN build_execution.execution_closeout_links c USING(execution_attempt_id)
LEFT JOIN build_execution.successor_outbox_receipts r USING(outbox_id);

CREATE VIEW build_execution.ctrl008_recovery_source WITH (security_barrier=true) AS
SELECT c.recovery_case_id,c.prior_lease_id,c.unresolved_action_request_id,c.disposition,
  h.recovery_case_id IS NOT NULL handoff_present,
  ar.readback_class,ar.settlement_outcome
FROM build_execution.recovery_cases c
LEFT JOIN build_execution.recovery_handoff_links h USING(recovery_case_id)
LEFT JOIN build_execution.action_reconciliations ar USING(recovery_case_id);

CREATE VIEW build_execution.ctrl008_guard_source WITH (security_barrier=true) AS
SELECT p.policy_id,p.lease_id,p.capacity_revision_id,e.evaluation_id,e.derived_state,
  e.retry_condition_code,e.observed_at
FROM build_execution.guard_policies p
LEFT JOIN LATERAL (
  SELECT e.* FROM build_execution.guard_evaluations e WHERE e.policy_id=p.policy_id
  ORDER BY e.observed_at DESC LIMIT 1
) e ON true;

-- An authenticated administrator admits the one terminal authority before
-- use.  Runtime callers can neither mint nor alter this append-only record.
CREATE TABLE build_execution.terminal_authorities (
  terminal_authorization_id text NOT NULL,
  terminal_authorization_version integer NOT NULL,
  program_id text NOT NULL CHECK(program_id='VEROXA-2.2'),
  gate_id text NOT NULL CHECK(gate_id='GATE-001'),
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL CHECK(control_epoch>0),
  requester_principal_id text NOT NULL,
  coordinator_authorization_id text NOT NULL,
  coordinator_authorization_version integer NOT NULL CHECK(coordinator_authorization_version>0),
  coordinator_task_id text NOT NULL,
  action_authorization_id text NOT NULL,
  action_authorization_version integer NOT NULL CHECK(action_authorization_version>0),
  action_program_id text NOT NULL,
  action_gate_id text NOT NULL,
  accepted_pass_evidence_sha256 text NOT NULL,
  current_state_sha256 text NOT NULL,
  lock_set_sha256 text NOT NULL,
  valid_from timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  compatibility_sha256 text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(terminal_authorization_id,terminal_authorization_version),
  CHECK(terminal_authorization_id ~ '^TERMINAL-AUTH-[0-9a-f]{64}$'
    AND wave_id ~ '^WAVE-[A-Z0-9-]{3,120}$'
    AND requester_principal_id ~ '^PRINCIPAL-[A-Z0-9-]{3,80}$'
    AND coordinator_authorization_id ~ '^[A-Z][A-Z0-9-]{3,120}$'
    AND coordinator_task_id ~ '^CTRL-[0-9]{3}$'
    AND action_authorization_id ~ '^[A-Z][A-Z0-9-]{3,120}$'
    AND action_program_id ~ '^[A-Z][A-Z0-9-]{3,120}$'
    AND action_gate_id ~ '^GATE-[A-Z0-9-]{3,120}$'),
  CHECK(accepted_pass_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND current_state_sha256 ~ '^[0-9a-f]{64}$'
    AND lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND compatibility_sha256 ~ '^[0-9a-f]{64}$'),
  CHECK(isfinite(valid_from) AND isfinite(expires_at) AND valid_from<expires_at)
);

CREATE TABLE build_execution.terminal_requests (
  terminal_request_id text PRIMARY KEY,
  program_id text NOT NULL,
  gate_id text NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  terminal_mode build_execution.ctrl008_terminal_mode NOT NULL,
  requester_principal_id text NOT NULL,
  terminal_authorization_id text NOT NULL,
  terminal_authorization_version integer NOT NULL,
  coordinator_authorization_id text NOT NULL,
  coordinator_authorization_version integer NOT NULL,
  coordinator_task_id text NOT NULL,
  action_authorization_id text NOT NULL,
  action_authorization_version integer NOT NULL,
  accepted_pass_evidence jsonb NOT NULL,
  accepted_pass_evidence_sha256 text NOT NULL,
  current_state_sha256 text NOT NULL,
  lock_set_sha256 text NOT NULL,
  disposition_sha256 text NOT NULL,
  recovery_attempt_sha256 text NOT NULL,
  faraz_action_code text NOT NULL,
  resume_condition_sha256 text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL UNIQUE,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT terminal_request_identity CHECK (
    terminal_request_id ~ '^TERMINAL-REQUEST-[0-9a-f]{64}$'
    AND program_id='VEROXA-2.2' AND gate_id='GATE-001'
    AND wave_id ~ '^WAVE-[A-Z0-9-]{3,120}$' AND control_epoch>0
    AND terminal_authorization_id ~ '^TERMINAL-AUTH-[0-9a-f]{64}$'
    AND coordinator_authorization_id ~ '^[A-Z][A-Z0-9-]{3,120}$'
    AND coordinator_task_id ~ '^CTRL-[0-9]{3}$'
    AND action_authorization_id ~ '^[A-Z][A-Z0-9-]{3,120}$'
    AND terminal_authorization_version>0 AND coordinator_authorization_version>0
    AND action_authorization_version>0
    AND idempotency_key ~ '^terminal-request:[0-9a-f]{64}$'),
  CONSTRAINT terminal_request_hashes CHECK (
    accepted_pass_evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND current_state_sha256 ~ '^[0-9a-f]{64}$'
    AND lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND disposition_sha256 ~ '^[0-9a-f]{64}$'
    AND recovery_attempt_sha256 ~ '^[0-9a-f]{64}$'
    AND resume_condition_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT terminal_request_privacy CHECK (
    faraz_action_code IN ('NOTHING','SECURITY_DECISION_REQUIRED','EXTERNAL_SETTLEMENT_REQUIRED')
    AND octet_length(accepted_pass_evidence::text)<=4096
    AND accepted_pass_evidence::text !~* '(password|secret|credential|customer|provider|product[_ -]?os|content)')
);

CREATE TABLE build_execution.terminal_revocations (
  terminal_request_id text PRIMARY KEY REFERENCES build_execution.terminal_requests(terminal_request_id),
  coordinator_effective_at timestamptz NOT NULL,
  action_effective_at timestamptz NOT NULL,
  reason_sha256 text NOT NULL,
  revocation_sha256 text NOT NULL UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (reason_sha256 ~ '^[0-9a-f]{64}$' AND revocation_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE TABLE build_execution.terminal_records (
  terminal_record_id text PRIMARY KEY,
  terminal_request_id text NOT NULL UNIQUE REFERENCES build_execution.terminal_requests(terminal_request_id),
  terminal_state build_execution.ctrl008_terminal_state NOT NULL,
  live_lease_count integer NOT NULL,
  unresolved_action_count integer NOT NULL,
  incomplete_execution_count integer NOT NULL,
  unconsumed_successor_count integer NOT NULL,
  open_recovery_count integer NOT NULL,
  retry_incident_count integer NOT NULL,
  unknown_resource_count integer NOT NULL,
  final_evidence_manifest_sha256 text NOT NULL,
  current_state_invalidation_sha256 text NOT NULL,
  lock_release_disposition_sha256 text NOT NULL,
  terminal_projection_sha256 text NOT NULL,
  retry_condition_sha256 text NOT NULL,
  callback_request_sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT terminal_record_identity CHECK (terminal_record_id ~ '^TERMINAL-RECORD-[0-9a-f]{64}$'),
  CONSTRAINT terminal_record_counts CHECK (
    live_lease_count>=0 AND unresolved_action_count>=0 AND incomplete_execution_count>=0
    AND unconsumed_successor_count>=0 AND open_recovery_count>=0
    AND retry_incident_count>=0 AND unknown_resource_count>=0
    AND (terminal_state<>'SEALED' OR
      live_lease_count+unresolved_action_count+incomplete_execution_count+
      unconsumed_successor_count+open_recovery_count+retry_incident_count+
      unknown_resource_count=0)),
  CONSTRAINT terminal_record_hashes CHECK (
    final_evidence_manifest_sha256 ~ '^[0-9a-f]{64}$'
    AND current_state_invalidation_sha256 ~ '^[0-9a-f]{64}$'
    AND lock_release_disposition_sha256 ~ '^[0-9a-f]{64}$'
    AND terminal_projection_sha256 ~ '^[0-9a-f]{64}$'
    AND retry_condition_sha256 ~ '^[0-9a-f]{64}$'
    AND callback_request_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE TABLE build_execution.terminal_events (
  terminal_request_id text NOT NULL REFERENCES build_execution.terminal_requests(terminal_request_id),
  sequence integer NOT NULL CHECK(sequence>0),
  event_id text NOT NULL UNIQUE,
  event_kind text NOT NULL CHECK(event_kind IN ('AUTHORITY_REVOKED','DRAIN_DECIDED','TERMINAL_RECORDED','OUTBOX_ENQUEUED','RECEIPT_RECORDED')),
  evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[0-9a-f]{64}$'),
  previous_event_sha256 text,
  event_sha256 text NOT NULL UNIQUE CHECK(event_sha256 ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(terminal_request_id,sequence),
  CHECK((sequence=1 AND previous_event_sha256 IS NULL) OR (sequence>1 AND previous_event_sha256 ~ '^[0-9a-f]{64}$'))
);

CREATE TABLE build_execution.terminal_shutdown_outbox (
  outbox_id text PRIMARY KEY,
  terminal_record_id text NOT NULL UNIQUE REFERENCES build_execution.terminal_records(terminal_record_id),
  event_sha256 text NOT NULL UNIQUE,
  payload_sha256 text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(outbox_id ~ '^TERMINAL-OUTBOX-[0-9a-f]{64}$'
    AND event_sha256 ~ '^[0-9a-f]{64}$' AND payload_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE TABLE build_execution.terminal_shutdown_receipts (
  outbox_id text PRIMARY KEY REFERENCES build_execution.terminal_shutdown_outbox(outbox_id),
  receiver_principal_id text NOT NULL,
  receipt_sha256 text NOT NULL UNIQUE CHECK(receipt_sha256 ~ '^[0-9a-f]{64}$'),
  request_sha256 text NOT NULL UNIQUE CHECK(request_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Terminal state is projected as a Boolean only.  The execution guardian uses
-- this narrow owner-backed predicate after resolving a guard policy in its own
-- RLS domain; no predecessor or terminal row payload crosses the boundary.
CREATE FUNCTION build_execution.ctrl008_wave_terminal_revoked(
  p_program text,p_gate text,p_wave text,p_epoch bigint) RETURNS boolean
LANGUAGE sql VOLATILE STRICT SECURITY DEFINER
SET search_path=pg_catalog SET row_security=off AS $f$
  SELECT EXISTS(SELECT FROM build_execution.terminal_requests tr
    JOIN build_execution.terminal_revocations rv USING(terminal_request_id)
    WHERE tr.program_id=p_program AND tr.gate_id=p_gate
      AND tr.wave_id=p_wave AND tr.control_epoch=p_epoch)
$f$;

CREATE FUNCTION build_execution.ctrl008_guard_policy_terminal_denied(p_policy_id text)
RETURNS boolean LANGUAGE plpgsql VOLATILE STRICT SECURITY DEFINER
SET search_path=pg_catalog SET row_security=off AS $f$
DECLARE coordinator_program text; program_value text; gate_value text;
  wave_value text; epoch_value bigint;
BEGIN
  SELECT s.coordinator_program_id,s.program_id,s.gate_id,s.wave_id,s.control_epoch
    INTO coordinator_program,program_value,gate_value,wave_value,epoch_value
  FROM build_execution.guard_policies p
  JOIN build_control.ctrl008_wave_source s ON s.lease_id=p.lease_id
  WHERE p.policy_id=p_policy_id;
  IF wave_value IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(coordinator_program||':'||wave_value,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'ctrl008:'||program_value||':'||gate_value||':'||wave_value,0));
  RETURN build_execution.ctrl008_wave_terminal_revoked(
    program_value,gate_value,wave_value,epoch_value);
END $f$;

CREATE FUNCTION build_execution.ctrl008_request_sha(p jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $f$
  SELECT build_execution.sha256_json(p-'terminal_request_id'-'request_sha256')
$f$;

-- The seven evidence identities are derived from immutable installed source
-- state plus exact repository acceptance references.  Callers cannot choose
-- either the control set or any evidence digest.
CREATE FUNCTION build_execution.ctrl008_accepted_pass_evidence() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_execution SET row_security=off AS $f$
  WITH required(control_id,migration_id,acceptance_ref) AS (VALUES
    ('CTRL-001','001_build_control_ctrl001','repo:1353041974/comment:5503472695'),
    ('CTRL-002','002_build_control_program_dag','repo:1353041974/comment:5520921387'),
    ('CTRL-003','003_build_control_coordinator_safety','repo:1353041974/comment:5611762607'),
    ('CTRL-004','004_build_control_action_authority','repo:1353041974/comment:5745840200'),
    ('CTRL-005','005_build_control_execution_atomic_pass','repo:1353041974/issue:12/final-report:6cfebd4fbcb8759eee9c6e5a4e27866be11cb31155038f9b4215e7fe5b865325'),
    ('CTRL-006','006_build_control_recovery_reconciliation','repo:1353041974/comment:5759738562'),
    ('CTRL-007','007_build_control_liveness_progress_guard','repo:1353041974/comment:5762158595')
  ), resolved AS (
    SELECT r.control_id,r.migration_id,r.acceptance_ref,m.checksum_sha256
    FROM required r JOIN build_control.schema_migrations m USING(migration_id)
  )
  SELECT CASE WHEN count(*)=7 THEN jsonb_object_agg(control_id,
    jsonb_build_object('verdict','PASS','evidence_sha256',
      build_execution.sha256_json(jsonb_build_object(
        'control_id',control_id,'migration_id',migration_id,
        'migration_sha256',checksum_sha256,'acceptance_ref',acceptance_ref)))
    ORDER BY control_id) END
  FROM resolved
$f$;

CREATE FUNCTION build_execution.ctrl008_evidence_valid(p jsonb) RETURNS boolean
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_execution SET row_security=off AS $f$
  SELECT jsonb_typeof(p)='object' AND (SELECT count(*) FROM jsonb_object_keys(p))=7
    AND NOT EXISTS(SELECT FROM generate_series(1,7) n
      WHERE NOT (p ? format('CTRL-%s',lpad(n::text,3,'0')))
        OR (p -> format('CTRL-%s',lpad(n::text,3,'0')))->>'verdict'<>'PASS'
        OR (p -> format('CTRL-%s',lpad(n::text,3,'0')))->>'evidence_sha256' !~ '^[0-9a-f]{64}$'
        OR (SELECT count(*) FROM jsonb_object_keys(p -> format('CTRL-%s',lpad(n::text,3,'0'))))<>2)
    AND p IS NOT DISTINCT FROM build_execution.ctrl008_accepted_pass_evidence()
$f$;

-- Every transition that can race accepted CTRL-004 takes the accepted action
-- order first (program -> program/wave -> sorted tasks -> grant), followed by
-- the CTRL-008-only terminal lock.  The accepted decide path already holds the
-- same action prefix before its terminal-fence trigger runs, so neither side
-- can form an action-lock/terminal-lock cycle.
CREATE FUNCTION build_execution.ctrl008_lock_transition(
  p_action_authorization_id text,p_terminal_program text,p_terminal_gate text,p_wave text)
RETURNS build_action.grants LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_action,build_execution SET row_security=off AS $f$
DECLARE g build_action.grants;
BEGIN
  g:=build_action.lock_grant(p_action_authorization_id);
  IF g.wave_id IS DISTINCT FROM p_wave THEN
    RAISE EXCEPTION 'terminal action authority has incompatible wave' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'ctrl008:'||p_terminal_program||':'||p_terminal_gate||':'||p_wave,0));
  RETURN g;
END $f$;

-- A terminal authority is an authenticated CTRL-008 attestation over one
-- action grant that was itself issued by accepted CTRL-004.  The owner-facing
-- VEROXA-2.2/GATE-001 identity remains distinct from the native predecessor
-- program binding, which must match the authentic coordinator lease.
CREATE FUNCTION build_execution.admit_terminal_authority(p jsonb) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_action,build_control,build_execution SET row_security=off AS $f$
DECLARE who text; g build_action.grants; source record;
  prior build_execution.terminal_authorities; compatibility text; accepted_sha text;
BEGIN
  who:=build_action.principal('issuer');
  IF build_execution.ctrl008_caller_payload_safe(p) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'terminal caller payload contains forbidden data' USING ERRCODE='22023';
  END IF;
  IF build_execution.exact_keys(p,ARRAY['terminal_authorization_id','terminal_authorization_version',
    'program_id','gate_id','wave_id','control_epoch','requester_principal_id',
    'coordinator_authorization_id','coordinator_authorization_version','coordinator_task_id',
    'action_authorization_id','action_authorization_version','action_program_id','action_gate_id',
    'accepted_pass_evidence_sha256','current_state_sha256','lock_set_sha256',
    'valid_from','expires_at','compatibility_sha256']) IS DISTINCT FROM true
    OR p->>'terminal_authorization_id' !~ '^TERMINAL-AUTH-[0-9a-f]{64}$'
    OR p->>'terminal_authorization_version' !~ '^[1-9][0-9]{0,7}$'
    OR p->>'program_id'<>'VEROXA-2.2' OR p->>'gate_id'<>'GATE-001'
    OR p->>'requester_principal_id'<>who
    OR p->>'control_epoch' !~ '^[1-9][0-9]{0,14}$'
    OR p->>'coordinator_authorization_version' !~ '^[1-9][0-9]{0,7}$'
    OR p->>'action_authorization_version' !~ '^[1-9][0-9]{0,7}$'
    OR p->>'accepted_pass_evidence_sha256' !~ '^[0-9a-f]{64}$'
    OR p->>'current_state_sha256' !~ '^[0-9a-f]{64}$'
    OR p->>'lock_set_sha256' !~ '^[0-9a-f]{64}$'
    OR p->>'compatibility_sha256' !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid terminal authority attestation' USING ERRCODE='22023';
  END IF;
  g:=build_execution.ctrl008_lock_transition(p->>'action_authorization_id',
    p->>'program_id',p->>'gate_id',p->>'wave_id');
  SELECT * INTO source FROM build_control.ctrl008_wave_source s
    WHERE s.lease_id=g.coordinator->>'lease_id'
      AND s.authorization_record_id=p->>'coordinator_authorization_id'
      AND s.authorization_version=(p->>'coordinator_authorization_version')::integer
      AND s.task_id=p->>'coordinator_task_id'
      AND s.wave_id=p->>'wave_id' AND s.control_epoch=(p->>'control_epoch')::bigint
      AND s.lock_set_sha256=p->>'lock_set_sha256';
  accepted_sha:=build_execution.sha256_json(build_execution.ctrl008_accepted_pass_evidence());
  IF source.lease_id IS NULL OR source.program_id<>p->>'program_id' OR source.gate_id<>p->>'gate_id'
    OR source.coordinator_program_id<>g.program_id OR g.gate_id<>p->>'action_gate_id'
    OR g.program_id<>p->>'action_program_id' OR g.task_id<>p->>'coordinator_task_id'
    OR g.version<>(p->>'action_authorization_version')::integer OR g.issuer_id<>who
    OR g.wave_id<>p->>'wave_id' OR g.control_epoch<>(p->>'control_epoch')::bigint
    OR g.coordinator->>'authorization_id'<>p->>'coordinator_authorization_id'
    OR (g.coordinator->>'authorization_version')::integer<>(p->>'coordinator_authorization_version')::integer
    OR g.coordinator->>'lock_set_sha256'<>p->>'lock_set_sha256'
    OR build_action.ctrl008_action_authority_revoked(g.authorization_id)
    OR build_action.context_live(g) IS DISTINCT FROM true
    OR p->>'accepted_pass_evidence_sha256'<>accepted_sha
    OR (p->>'valid_from')::timestamptz<g.valid_from
    OR (p->>'expires_at')::timestamptz>g.expires_at
    OR clock_timestamp()<(p->>'valid_from')::timestamptz
    OR clock_timestamp()>=(p->>'expires_at')::timestamptz THEN
    RAISE EXCEPTION 'terminal authority is not bound to authentic predecessor authority' USING ERRCODE='42501';
  END IF;
  compatibility:=build_execution.sha256_json(jsonb_build_object(
    'terminal_authorization_id',p->>'terminal_authorization_id',
    'terminal_authorization_version',(p->>'terminal_authorization_version')::integer,
    'program_id',p->>'program_id','gate_id',p->>'gate_id','wave_id',p->>'wave_id',
    'control_epoch',(p->>'control_epoch')::bigint,'requester_principal_id',who,
    'coordinator_authorization_id',p->>'coordinator_authorization_id',
    'coordinator_authorization_version',(p->>'coordinator_authorization_version')::integer,
    'coordinator_task_id',p->>'coordinator_task_id','action_authorization_id',g.authorization_id,
    'action_authorization_version',g.version,'action_program_id',g.program_id,'action_gate_id',g.gate_id,
    'accepted_pass_evidence_sha256',p->>'accepted_pass_evidence_sha256',
    'current_state_sha256',p->>'current_state_sha256','lock_set_sha256',p->>'lock_set_sha256',
    'valid_from',(p->>'valid_from')::timestamptz,'expires_at',(p->>'expires_at')::timestamptz));
  IF compatibility<>p->>'compatibility_sha256' THEN
    RAISE EXCEPTION 'terminal authority compatibility digest mismatch' USING ERRCODE='42501'; END IF;
  SELECT * INTO prior FROM build_execution.terminal_authorities
    WHERE terminal_authorization_id=p->>'terminal_authorization_id'
      AND terminal_authorization_version=(p->>'terminal_authorization_version')::integer;
  IF FOUND THEN
    IF prior.compatibility_sha256<>compatibility THEN
      RAISE EXCEPTION 'changed terminal authority replay' USING ERRCODE='23514'; END IF;
    RETURN prior.terminal_authorization_id;
  END IF;
  INSERT INTO build_execution.terminal_authorities(
    terminal_authorization_id,terminal_authorization_version,program_id,gate_id,wave_id,control_epoch,
    requester_principal_id,coordinator_authorization_id,coordinator_authorization_version,coordinator_task_id,
    action_authorization_id,action_authorization_version,action_program_id,action_gate_id,
    accepted_pass_evidence_sha256,current_state_sha256,lock_set_sha256,valid_from,expires_at,compatibility_sha256)
  VALUES(p->>'terminal_authorization_id',(p->>'terminal_authorization_version')::integer,
    p->>'program_id',p->>'gate_id',p->>'wave_id',(p->>'control_epoch')::bigint,who,
    p->>'coordinator_authorization_id',(p->>'coordinator_authorization_version')::integer,
    p->>'coordinator_task_id',g.authorization_id,g.version,g.program_id,g.gate_id,
    p->>'accepted_pass_evidence_sha256',p->>'current_state_sha256',p->>'lock_set_sha256',
    (p->>'valid_from')::timestamptz,(p->>'expires_at')::timestamptz,compatibility);
  RETURN p->>'terminal_authorization_id';
END $f$;

CREATE FUNCTION build_execution.ctrl008_wave_counts(p_wave text,p_epoch bigint) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_action,build_execution SET row_security=off AS $f$
  WITH leases AS (SELECT * FROM build_control.ctrl008_wave_source WHERE wave_id=p_wave AND control_epoch=p_epoch),
  counts AS (
    SELECT
      (SELECT count(*) FROM leases WHERE revoked IS DISTINCT FROM true
        AND event_kind NOT IN ('released','superseded','drain','fence') AND clock_timestamp()<expires_at) live_lease_count,
      (SELECT count(*) FROM build_action.ctrl008_action_source a
        JOIN leases l ON l.lease_id=a.request->'coordinator'->>'lease_id'
        WHERE a.settled IS DISTINCT FROM true) unresolved_action_count,
      (SELECT count(*) FROM build_execution.ctrl008_execution_source e
        WHERE e.wave_id=p_wave AND e.control_epoch=p_epoch
          AND (e.journal_complete IS DISTINCT FROM true OR e.closeout_present IS DISTINCT FROM true)) incomplete_execution_count,
      (SELECT count(*) FROM build_execution.ctrl008_execution_source e
        WHERE e.wave_id=p_wave AND e.control_epoch=p_epoch AND e.closeout_present
          AND e.successor_receipt_present IS DISTINCT FROM true) unconsumed_successor_count,
      (SELECT count(*) FROM build_execution.ctrl008_recovery_source r JOIN leases l ON l.lease_id=r.prior_lease_id
        WHERE r.handoff_present IS DISTINCT FROM true
          OR (r.unresolved_action_request_id IS NOT NULL AND coalesce(r.readback_class::text,'CONFLICT')='CONFLICT')) open_recovery_count,
      (SELECT count(*) FROM build_execution.ctrl008_guard_source g JOIN leases l ON l.lease_id=g.lease_id
        WHERE g.evaluation_id IS NULL OR g.derived_state<>'HEALTHY') retry_incident_count,
      (SELECT count(*) FROM build_execution.ctrl008_guard_source g JOIN leases l ON l.lease_id=g.lease_id
        WHERE g.evaluation_id IS NULL OR g.derived_state IN ('RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED')) unknown_resource_count)
  SELECT to_jsonb(counts) FROM counts
$f$;

CREATE FUNCTION build_execution.admit_terminal_request(p jsonb) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_action,build_execution SET row_security=off AS $f$
DECLARE who text; old build_execution.terminal_requests; expected text;
  authority build_execution.terminal_authorities; action_authority build_action.grants;
  accepted jsonb; compatibility text; coordinator_program text;
BEGIN
  who:=build_action.principal('issuer');
  accepted:=build_execution.ctrl008_accepted_pass_evidence();
  IF build_execution.ctrl008_caller_payload_safe(p) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'terminal caller payload contains forbidden data' USING ERRCODE='22023';
  END IF;
  IF build_execution.exact_keys(p,ARRAY['terminal_request_id','program_id','gate_id','wave_id','control_epoch',
    'terminal_mode','requester_principal_id','terminal_authorization_id','terminal_authorization_version',
    'coordinator_authorization_id','coordinator_authorization_version','coordinator_task_id',
    'action_authorization_id','action_authorization_version','accepted_pass_evidence',
    'accepted_pass_evidence_sha256','current_state_sha256','lock_set_sha256','disposition_sha256',
    'recovery_attempt_sha256','faraz_action_code','resume_condition_sha256','idempotency_key','request_sha256']) IS DISTINCT FROM true
    OR p->>'program_id'<>'VEROXA-2.2' OR p->>'gate_id'<>'GATE-001'
    OR p->>'request_sha256'<>build_execution.ctrl008_request_sha(p)
    OR p->'accepted_pass_evidence' IS DISTINCT FROM accepted
    OR p->>'accepted_pass_evidence_sha256'<>build_execution.sha256_json(p->'accepted_pass_evidence')
    OR build_execution.ctrl008_evidence_valid(p->'accepted_pass_evidence') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'invalid terminal request shape, digest, or accepted evidence' USING ERRCODE='22023';
  END IF;
  expected:='TERMINAL-REQUEST-'::text||(p->>'request_sha256');
  IF p->>'terminal_request_id'<>expected OR p->>'requester_principal_id'<>who THEN
    RAISE EXCEPTION 'terminal requester is not authenticated issuer' USING ERRCODE='42501'; END IF;
  -- Once shape, self-digest, deterministic request identity, and caller are
  -- authenticated, the opaque idempotency key is safe to classify.  This
  -- preserves precise changed-replay behavior without trusting mutated
  -- compatibility fields or allowing any durable mutation.
  SELECT * INTO old FROM build_execution.terminal_requests WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF old.request_sha256<>p->>'request_sha256' THEN RAISE EXCEPTION 'changed terminal request replay' USING ERRCODE='23514'; END IF;
    RETURN old.terminal_request_id;
  END IF;
  SELECT * INTO authority FROM build_execution.terminal_authorities a
    WHERE a.terminal_authorization_id=p->>'terminal_authorization_id'
      AND a.terminal_authorization_version=(p->>'terminal_authorization_version')::integer;
  IF authority.terminal_authorization_id IS NULL
    OR authority.program_id<>p->>'program_id' OR authority.gate_id<>p->>'gate_id'
    OR authority.wave_id<>p->>'wave_id' OR authority.control_epoch<>(p->>'control_epoch')::bigint
    OR authority.requester_principal_id<>who
    OR authority.coordinator_authorization_id<>p->>'coordinator_authorization_id'
    OR authority.coordinator_authorization_version<>(p->>'coordinator_authorization_version')::integer
    OR authority.coordinator_task_id<>p->>'coordinator_task_id'
    OR authority.action_authorization_id<>p->>'action_authorization_id'
    OR authority.action_authorization_version<>(p->>'action_authorization_version')::integer
    OR authority.accepted_pass_evidence_sha256<>p->>'accepted_pass_evidence_sha256'
    OR authority.current_state_sha256<>p->>'current_state_sha256'
    OR authority.lock_set_sha256<>p->>'lock_set_sha256'
    OR clock_timestamp()<authority.valid_from OR clock_timestamp()>=authority.expires_at THEN
    RAISE EXCEPTION 'terminal authority is absent, expired, or incompatible' USING ERRCODE='42501';
  END IF;
  action_authority:=build_execution.ctrl008_lock_transition(authority.action_authorization_id,
    authority.program_id,authority.gate_id,authority.wave_id);
  SELECT s.coordinator_program_id INTO coordinator_program
  FROM build_control.ctrl008_wave_source s
  WHERE s.lease_id=action_authority.coordinator->>'lease_id'
    AND s.wave_id=p->>'wave_id' AND s.control_epoch=(p->>'control_epoch')::bigint
    AND s.authorization_record_id=p->>'coordinator_authorization_id'
    AND s.authorization_version=(p->>'coordinator_authorization_version')::integer
    AND s.task_id=p->>'coordinator_task_id'
  LIMIT 1;
  IF coordinator_program IS NULL THEN
    RAISE EXCEPTION 'terminal request has stale wave authority, epoch, or lock set' USING ERRCODE='55000';
  END IF;
  IF action_authority.authorization_id IS NULL
    OR build_action.ctrl008_action_authority_revoked(action_authority.authorization_id)
    OR action_authority.issuer_id IS DISTINCT FROM who
    OR clock_timestamp()<action_authority.valid_from OR clock_timestamp()>=action_authority.expires_at
    OR action_authority.program_id IS DISTINCT FROM authority.action_program_id
    OR action_authority.gate_id IS DISTINCT FROM authority.action_gate_id
    OR action_authority.program_id IS DISTINCT FROM coordinator_program
    OR action_authority.wave_id IS DISTINCT FROM authority.wave_id
    OR action_authority.control_epoch IS DISTINCT FROM authority.control_epoch
    OR action_authority.task_id IS DISTINCT FROM authority.coordinator_task_id
    OR action_authority.coordinator->>'authorization_id' IS DISTINCT FROM authority.coordinator_authorization_id
    OR (action_authority.coordinator->>'authorization_version')::integer IS DISTINCT FROM authority.coordinator_authorization_version
    OR action_authority.coordinator->>'lock_set_sha256' IS DISTINCT FROM authority.lock_set_sha256 THEN
    RAISE EXCEPTION 'terminal authority has no authenticated compatible action authority' USING ERRCODE='42501';
  END IF;
  compatibility:=build_execution.sha256_json(jsonb_build_object(
    'terminal_authorization_id',authority.terminal_authorization_id,
    'terminal_authorization_version',authority.terminal_authorization_version,
    'program_id',authority.program_id,'gate_id',authority.gate_id,
    'wave_id',authority.wave_id,'control_epoch',authority.control_epoch,
    'requester_principal_id',authority.requester_principal_id,
    'coordinator_authorization_id',authority.coordinator_authorization_id,
    'coordinator_authorization_version',authority.coordinator_authorization_version,
    'coordinator_task_id',authority.coordinator_task_id,
    'action_authorization_id',authority.action_authorization_id,
    'action_authorization_version',authority.action_authorization_version,
    'action_program_id',authority.action_program_id,'action_gate_id',authority.action_gate_id,
    'accepted_pass_evidence_sha256',authority.accepted_pass_evidence_sha256,
    'current_state_sha256',authority.current_state_sha256,'lock_set_sha256',authority.lock_set_sha256,
    'valid_from',authority.valid_from,'expires_at',authority.expires_at));
  IF compatibility<>authority.compatibility_sha256 THEN
    RAISE EXCEPTION 'terminal authority compatibility digest mismatch' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT FROM build_control.ctrl008_wave_source s WHERE
      s.program_id=p->>'program_id'
      AND s.gate_id=p->>'gate_id'
      AND s.wave_id=p->>'wave_id' AND s.control_epoch=(p->>'control_epoch')::bigint
      AND s.authorization_record_id=p->>'coordinator_authorization_id'
      AND s.authorization_version=(p->>'coordinator_authorization_version')::integer
      AND s.task_id=p->>'coordinator_task_id' AND s.lock_set_sha256=p->>'lock_set_sha256') THEN
    RAISE EXCEPTION 'terminal request has stale wave authority, epoch, or lock set' USING ERRCODE='55000'; END IF;
  IF p->>'terminal_mode'='EMERGENCY_HOLD' AND p->>'resume_condition_sha256'=repeat('0',64) THEN
    RAISE EXCEPTION 'emergency hold requires exact resume condition' USING ERRCODE='23514'; END IF;
  INSERT INTO build_execution.terminal_requests VALUES(expected,p->>'program_id',p->>'gate_id',p->>'wave_id',
    (p->>'control_epoch')::bigint,(p->>'terminal_mode')::build_execution.ctrl008_terminal_mode,who,
    p->>'terminal_authorization_id',(p->>'terminal_authorization_version')::integer,
    p->>'coordinator_authorization_id',(p->>'coordinator_authorization_version')::integer,p->>'coordinator_task_id',
    p->>'action_authorization_id',(p->>'action_authorization_version')::integer,p->'accepted_pass_evidence',
    p->>'accepted_pass_evidence_sha256',p->>'current_state_sha256',p->>'lock_set_sha256',
    p->>'disposition_sha256',p->>'recovery_attempt_sha256',p->>'faraz_action_code',
    p->>'resume_condition_sha256',p->>'idempotency_key',p->>'request_sha256',clock_timestamp());
  RETURN expected;
END $f$;

CREATE FUNCTION build_execution.ctrl008_event(p_request text,p_sequence integer,p_kind text,p_evidence text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_execution SET row_security=off AS $f$
DECLARE previous text; event_value text; event_id text;
BEGIN
  SELECT event_sha256 INTO previous FROM build_execution.terminal_events
    WHERE terminal_request_id=p_request AND sequence=p_sequence-1;
  event_value:=build_execution.sha256_json(jsonb_build_object('request',p_request,'sequence',p_sequence,
    'kind',p_kind,'evidence_sha256',p_evidence,'previous_event_sha256',previous));
  event_id:='TERMINAL-EVENT-'||event_value;
  INSERT INTO build_execution.terminal_events VALUES(p_request,p_sequence,event_id,p_kind,p_evidence,previous,event_value,clock_timestamp());
  RETURN event_value;
END $f$;

CREATE FUNCTION build_execution.apply_terminal_control(p_request text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_action,build_execution SET row_security=off AS $f$
DECLARE who text; r build_execution.terminal_requests; prior build_execution.terminal_records;
  counts jsonb; coordinator_at timestamptz; action_at timestamptz; reason text;
  revsha text; record_id text; projection text; state build_execution.ctrl008_terminal_state;
  ev text; outbox text; crash text; coordinator_program text; locked_action build_action.grants;
BEGIN
  who:=build_action.principal('issuer');
  IF build_execution.ctrl008_caller_payload_safe(
      jsonb_build_object('terminal_request_id',p_request,'callback',p)) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'terminal caller payload contains forbidden data' USING ERRCODE='22023';
  END IF;
  IF build_execution.exact_keys(p,ARRAY['terminal_request_id','request_sha256','final_evidence_manifest_sha256',
    'current_state_invalidation_sha256','lock_release_disposition_sha256','terminal_projection_sha256',
    'retry_condition_sha256','test_crash_at']) IS DISTINCT FROM true
    OR p->>'terminal_request_id'<>p_request
    OR p->>'request_sha256'<>build_execution.sha256_json(p-'request_sha256') THEN
    RAISE EXCEPTION 'invalid terminal callback shape or digest' USING ERRCODE='22023'; END IF;
  crash:=p->>'test_crash_at';
  IF crash NOT IN ('NONE','BEFORE_REVOCATION','AFTER_REVOCATION','AFTER_DRAIN_DECISION','AFTER_TERMINAL_RECORD','AFTER_OUTBOX') THEN
    RAISE EXCEPTION 'invalid crash boundary' USING ERRCODE='22023'; END IF;
  SELECT * INTO r FROM build_execution.terminal_requests WHERE terminal_request_id=p_request FOR SHARE;
  IF r.terminal_request_id IS NULL OR r.requester_principal_id<>who THEN RAISE EXCEPTION 'unknown or foreign terminal request' USING ERRCODE='42501'; END IF;
  -- Global order: accepted CTRL-004 action locks first, terminal-only lock last.
  -- revoke_grant below reacquires only this already-held prefix.
  locked_action:=build_execution.ctrl008_lock_transition(r.action_authorization_id,
    r.program_id,r.gate_id,r.wave_id);
  SELECT s.coordinator_program_id INTO coordinator_program
  FROM build_control.ctrl008_wave_source s
  WHERE s.program_id=r.program_id AND s.gate_id=r.gate_id
    AND s.wave_id=r.wave_id AND s.control_epoch=r.control_epoch
    AND s.authorization_record_id=r.coordinator_authorization_id
    AND s.authorization_version=r.coordinator_authorization_version
    AND s.task_id=r.coordinator_task_id
  LIMIT 1;
  IF coordinator_program IS NULL THEN
    RAISE EXCEPTION 'terminal request lost its exact coordinator source' USING ERRCODE='55000';
  END IF;
  IF locked_action.program_id<>coordinator_program OR locked_action.wave_id<>r.wave_id THEN
    RAISE EXCEPTION 'terminal request lost its authentic action binding' USING ERRCODE='55000'; END IF;
  SELECT * INTO prior FROM build_execution.terminal_records WHERE terminal_request_id=p_request;
  IF FOUND THEN
    IF prior.callback_request_sha256<>p->>'request_sha256' THEN
      RAISE EXCEPTION 'changed terminal callback replay' USING ERRCODE='23514'; END IF;
    RETURN jsonb_build_object('terminal_request_id',p_request,'terminal_record_id',prior.terminal_record_id,
      'state',prior.terminal_state,'replay',true);
  END IF;
  IF crash='BEFORE_REVOCATION' THEN RAISE EXCEPTION 'CTRL008_TEST_CRASH_BEFORE_REVOCATION'; END IF;
  reason:=build_execution.sha256_json(jsonb_build_object('terminal_request_id',p_request,'request_sha256',r.request_sha256));
  coordinator_at:=build_control.revoke_coordinator_authority(r.coordinator_authorization_id,
    r.coordinator_authorization_version,r.coordinator_task_id,reason);
  action_at:=build_action.revoke_grant(r.action_authorization_id,r.action_authorization_version,reason);
  revsha:=build_execution.sha256_json(jsonb_build_object('coordinator_effective_at',coordinator_at,
    'action_effective_at',action_at,'reason_sha256',reason));
  INSERT INTO build_execution.terminal_revocations VALUES(p_request,coordinator_at,action_at,reason,revsha,clock_timestamp());
  ev:=build_execution.ctrl008_event(p_request,1,'AUTHORITY_REVOKED',revsha);
  IF crash='AFTER_REVOCATION' THEN RAISE EXCEPTION 'CTRL008_TEST_CRASH_AFTER_REVOCATION'; END IF;
  counts:=build_execution.ctrl008_wave_counts(r.wave_id,r.control_epoch);
  ev:=build_execution.ctrl008_event(p_request,2,'DRAIN_DECIDED',build_execution.sha256_json(counts));
  IF crash='AFTER_DRAIN_DECISION' THEN RAISE EXCEPTION 'CTRL008_TEST_CRASH_AFTER_DRAIN_DECISION'; END IF;
  IF r.terminal_mode='DRAIN_AND_SEAL' AND (
      (counts->>'live_lease_count')::integer+(counts->>'unresolved_action_count')::integer+
      (counts->>'incomplete_execution_count')::integer+(counts->>'unconsumed_successor_count')::integer+
      (counts->>'open_recovery_count')::integer+(counts->>'retry_incident_count')::integer+
      (counts->>'unknown_resource_count')::integer<>0) THEN
    RAISE EXCEPTION 'terminal drain is not ready; live, unresolved, incomplete, retry, or unknown work remains' USING ERRCODE='55000';
  END IF;
  state:=CASE r.terminal_mode WHEN 'DRAIN_AND_SEAL' THEN 'SEALED'::build_execution.ctrl008_terminal_state
    WHEN 'EMERGENCY_HOLD' THEN 'HELD'::build_execution.ctrl008_terminal_state ELSE 'REVOKED'::build_execution.ctrl008_terminal_state END;
  projection:=build_execution.sha256_json(jsonb_build_object('request_sha256',r.request_sha256,'state',state,
    'counts',counts,'final_evidence_manifest_sha256',p->>'final_evidence_manifest_sha256',
    'current_state_invalidation_sha256',p->>'current_state_invalidation_sha256',
    'lock_release_disposition_sha256',p->>'lock_release_disposition_sha256',
    'retry_condition_sha256',p->>'retry_condition_sha256'));
  IF projection<>p->>'terminal_projection_sha256' THEN RAISE EXCEPTION 'caller terminal truth does not match derived projection' USING ERRCODE='23514'; END IF;
  record_id:='TERMINAL-RECORD-'||projection;
  INSERT INTO build_execution.terminal_records VALUES(record_id,p_request,state,
    (counts->>'live_lease_count')::integer,(counts->>'unresolved_action_count')::integer,
    (counts->>'incomplete_execution_count')::integer,(counts->>'unconsumed_successor_count')::integer,
    (counts->>'open_recovery_count')::integer,(counts->>'retry_incident_count')::integer,
    (counts->>'unknown_resource_count')::integer,p->>'final_evidence_manifest_sha256',
    p->>'current_state_invalidation_sha256',p->>'lock_release_disposition_sha256',projection,
    p->>'retry_condition_sha256',p->>'request_sha256',clock_timestamp());
  ev:=build_execution.ctrl008_event(p_request,3,'TERMINAL_RECORDED',projection);
  IF crash='AFTER_TERMINAL_RECORD' THEN RAISE EXCEPTION 'CTRL008_TEST_CRASH_AFTER_TERMINAL_RECORD'; END IF;
  IF state='SEALED' THEN
    outbox:='TERMINAL-OUTBOX-'||build_execution.sha256_json(jsonb_build_object('record',record_id,'event',ev));
    INSERT INTO build_execution.terminal_shutdown_outbox VALUES(outbox,record_id,ev,
      build_execution.sha256_json(jsonb_build_object('terminal_record_id',record_id,'state','SEALED')),
      clock_timestamp());
    PERFORM build_execution.ctrl008_event(p_request,4,'OUTBOX_ENQUEUED',substr(outbox,17));
  END IF;
  IF crash='AFTER_OUTBOX' THEN RAISE EXCEPTION 'CTRL008_TEST_CRASH_AFTER_OUTBOX'; END IF;
  RETURN jsonb_build_object('terminal_request_id',p_request,'terminal_record_id',record_id,
    'state',state,'outbox_id',outbox,'replay',false);
END $f$;

CREATE FUNCTION build_execution.record_terminal_shutdown_receipt(p jsonb) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_execution SET row_security=off AS $f$
DECLARE who text; o build_execution.terminal_shutdown_outbox; old build_execution.terminal_shutdown_receipts;
  expected text; request_id text;
BEGIN
  who:=build_action.principal('attestor');
  IF build_execution.ctrl008_caller_payload_safe(p) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'terminal caller payload contains forbidden data' USING ERRCODE='22023';
  END IF;
  IF build_execution.exact_keys(p,ARRAY['outbox_id','receiver_principal_id','receipt_sha256','request_sha256']) IS DISTINCT FROM true
    OR p->>'receiver_principal_id'<>who
    OR p->>'request_sha256'<>build_execution.sha256_json(p-'request_sha256') THEN
    RAISE EXCEPTION 'invalid terminal receipt callback' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p->>'outbox_id',0));
  SELECT * INTO old FROM build_execution.terminal_shutdown_receipts WHERE outbox_id=p->>'outbox_id';
  IF FOUND THEN
    IF old.request_sha256<>p->>'request_sha256' THEN RAISE EXCEPTION 'changed terminal receipt replay' USING ERRCODE='23514'; END IF;
    RETURN old.receipt_sha256;
  END IF;
  SELECT * INTO o FROM build_execution.terminal_shutdown_outbox WHERE outbox_id=p->>'outbox_id';
  IF o.outbox_id IS NULL THEN RAISE EXCEPTION 'unknown terminal outbox' USING ERRCODE='22023'; END IF;
  expected:=build_execution.sha256_json(jsonb_build_object('outbox_id',o.outbox_id,'payload_sha256',o.payload_sha256,'receiver',who));
  IF p->>'receipt_sha256'<>expected THEN RAISE EXCEPTION 'terminal receipt does not bind exact outbox' USING ERRCODE='23514'; END IF;
  INSERT INTO build_execution.terminal_shutdown_receipts VALUES(o.outbox_id,who,expected,p->>'request_sha256',clock_timestamp());
  SELECT r.terminal_request_id INTO request_id FROM build_execution.terminal_records r WHERE r.terminal_record_id=o.terminal_record_id;
  PERFORM build_execution.ctrl008_event(request_id,5,'RECEIPT_RECORDED',expected);
  RETURN expected;
END $f$;

-- Fail closed at admission time after a matching wave/epoch has been revoked.
CREATE FUNCTION build_execution.ctrl008_deny_after_terminal() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_control,build_action,build_execution SET row_security=off AS $f$
DECLARE coordinator_program text; program_value text; gate_value text; wave_value text; epoch_value bigint;
BEGIN
  IF TG_TABLE_SCHEMA='build_control' AND TG_TABLE_NAME='coordinator_leases' THEN
    coordinator_program:=NEW.program_id;
    program_value:=build_execution.ctrl008_terminal_program(NEW.program_id,NEW.task_id);
    SELECT t.gate_id INTO gate_value FROM build_control.task_identities t WHERE t.task_id=NEW.task_id;
    wave_value:=NEW.wave_id;epoch_value:=NEW.control_epoch;
  ELSIF TG_TABLE_SCHEMA='build_execution' AND TG_TABLE_NAME='execution_attempts' THEN
    SELECT s.coordinator_program_id,s.program_id,s.gate_id INTO coordinator_program,program_value,gate_value
      FROM build_control.ctrl008_wave_source s WHERE s.lease_id=NEW.coordinator_lease_id;
    wave_value:=NEW.wave_id;epoch_value:=NEW.control_epoch;
  ELSIF TG_TABLE_SCHEMA='build_action' AND TG_TABLE_NAME='decisions' THEN
    SELECT s.coordinator_program_id,s.program_id,s.gate_id,s.wave_id,s.control_epoch
      INTO coordinator_program,program_value,gate_value,wave_value,epoch_value FROM build_control.ctrl008_wave_source s
      WHERE s.lease_id=NEW.request->'coordinator'->>'lease_id';
  ELSIF TG_TABLE_SCHEMA='build_execution' AND TG_TABLE_NAME='recovery_cases' THEN
    SELECT s.coordinator_program_id,s.program_id,s.gate_id,s.wave_id,s.control_epoch
      INTO coordinator_program,program_value,gate_value,wave_value,epoch_value
      FROM build_control.ctrl008_wave_source s WHERE s.lease_id=NEW.prior_lease_id;
  ELSIF TG_TABLE_SCHEMA='build_execution' AND TG_TABLE_NAME='guard_incidents' THEN
    IF build_execution.ctrl008_guard_policy_terminal_denied(NEW.policy_id) THEN
      RAISE EXCEPTION 'terminal revocation denies new same-wave or same-epoch work' USING ERRCODE='55000';
    END IF;
    RETURN NEW;
  END IF;
  IF wave_value IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(coordinator_program||':'||wave_value,0));
    IF EXISTS(SELECT FROM build_execution.terminal_requests tr
      JOIN build_execution.terminal_revocations rv USING(terminal_request_id)
      WHERE tr.program_id=program_value AND tr.gate_id=gate_value
        AND tr.wave_id=wave_value AND tr.control_epoch=epoch_value) THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('ctrl008:'||program_value||':'||gate_value||':'||wave_value,0));
      RAISE EXCEPTION 'terminal revocation denies new same-wave or same-epoch work' USING ERRCODE='55000';
    END IF;
  END IF;
  RETURN NEW;
END $f$;

CREATE TRIGGER ctrl008_terminal_fence BEFORE INSERT ON build_control.coordinator_leases
  FOR EACH ROW EXECUTE FUNCTION build_execution.ctrl008_deny_after_terminal();
CREATE TRIGGER ctrl008_terminal_fence BEFORE INSERT ON build_action.decisions
  FOR EACH ROW EXECUTE FUNCTION build_execution.ctrl008_deny_after_terminal();
CREATE TRIGGER ctrl008_terminal_fence BEFORE INSERT ON build_execution.execution_attempts
  FOR EACH ROW EXECUTE FUNCTION build_execution.ctrl008_deny_after_terminal();
CREATE TRIGGER ctrl008_terminal_fence BEFORE INSERT ON build_execution.recovery_cases
  FOR EACH ROW EXECUTE FUNCTION build_execution.ctrl008_deny_after_terminal();
CREATE TRIGGER ctrl008_terminal_fence BEFORE INSERT ON build_execution.guard_incidents
  FOR EACH ROW EXECUTE FUNCTION build_execution.ctrl008_deny_after_terminal();

CREATE VIEW build_execution.terminal_projection WITH (security_barrier=true) AS
SELECT r.terminal_record_id,r.terminal_state,q.program_id,q.gate_id,q.wave_id,q.control_epoch,
  q.terminal_mode,q.requester_principal_id,q.accepted_pass_evidence_sha256,
  r.live_lease_count,r.unresolved_action_count,r.incomplete_execution_count,
  r.unconsumed_successor_count,r.open_recovery_count,r.retry_incident_count,r.unknown_resource_count,
  r.final_evidence_manifest_sha256,r.current_state_invalidation_sha256,
  r.lock_release_disposition_sha256,r.retry_condition_sha256,o.outbox_id,
  x.receipt_sha256,r.created_at
FROM build_execution.terminal_records r JOIN build_execution.terminal_requests q USING(terminal_request_id)
LEFT JOIN build_execution.terminal_shutdown_outbox o USING(terminal_record_id)
LEFT JOIN build_execution.terminal_shutdown_receipts x USING(outbox_id);

DO $seal$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['terminal_requests','terminal_revocations','terminal_records','terminal_events',
    'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities'] LOOP
    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t);
    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl008_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t);
  END LOOP;
END $seal$;

ALTER TYPE build_execution.ctrl008_terminal_mode OWNER TO veroxa_terminal_guardian;
ALTER TYPE build_execution.ctrl008_terminal_state OWNER TO veroxa_terminal_guardian;
ALTER VIEW build_control.ctrl008_wave_source OWNER TO veroxa_coordinator_guardian;
ALTER VIEW build_action.ctrl008_action_source OWNER TO veroxa_action_guardian;
ALTER VIEW build_action.ctrl008_terminal_authority_source OWNER TO veroxa_action_guardian;
ALTER VIEW build_execution.ctrl008_execution_source OWNER TO veroxa_execution_guardian;
ALTER VIEW build_execution.ctrl008_recovery_source OWNER TO veroxa_execution_guardian;
ALTER VIEW build_execution.ctrl008_guard_source OWNER TO veroxa_execution_guardian;
ALTER VIEW build_execution.terminal_projection OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_action.ctrl008_action_authority_revoked(text) OWNER TO veroxa_action_guardian;
ALTER FUNCTION build_execution.ctrl008_caller_payload_safe(jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_terminal_program(text,text) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_request_sha(jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_accepted_pass_evidence() OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_evidence_valid(jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_lock_transition(text,text,text,text) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.admit_terminal_authority(jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_wave_counts(text,bigint) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.admit_terminal_request(jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_event(text,integer,text,text) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.apply_terminal_control(text,jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.record_terminal_shutdown_receipt(jsonb) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_deny_after_terminal() OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint) OWNER TO veroxa_terminal_guardian;
ALTER FUNCTION build_execution.ctrl008_guard_policy_terminal_denied(text) OWNER TO veroxa_execution_guardian;

REVOKE ALL ON TABLE build_execution.terminal_requests,build_execution.terminal_revocations,
  build_execution.terminal_records,build_execution.terminal_events,
  build_execution.terminal_shutdown_outbox,build_execution.terminal_shutdown_receipts,
  build_execution.terminal_authorities,build_execution.terminal_projection,build_control.ctrl008_wave_source,
  build_action.ctrl008_action_source,build_action.ctrl008_terminal_authority_source,build_execution.ctrl008_execution_source,
  build_execution.ctrl008_recovery_source,build_execution.ctrl008_guard_source FROM PUBLIC;
REVOKE ALL ON FUNCTION build_execution.ctrl008_caller_payload_safe(jsonb),build_execution.ctrl008_terminal_program(text,text),build_execution.ctrl008_request_sha(jsonb),
  build_execution.ctrl008_accepted_pass_evidence(),build_execution.ctrl008_evidence_valid(jsonb),
  build_execution.ctrl008_lock_transition(text,text,text,text),build_execution.admit_terminal_authority(jsonb),
  build_execution.ctrl008_wave_counts(text,bigint),
  build_execution.admit_terminal_request(jsonb),build_execution.ctrl008_event(text,integer,text,text),
  build_execution.apply_terminal_control(text,jsonb),build_execution.record_terminal_shutdown_receipt(jsonb),
  build_execution.ctrl008_deny_after_terminal() FROM PUBLIC;
REVOKE ALL ON FUNCTION build_action.ctrl008_action_authority_revoked(text),
  build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint),
  build_execution.ctrl008_guard_policy_terminal_denied(text) FROM PUBLIC;

GRANT SELECT ON build_control.ctrl008_wave_source TO veroxa_terminal_guardian;
-- PostgreSQL checks functions referenced by a view against the invoking role,
-- even though the view owner's privileges cover its underlying relations.
-- Cover the complete finite call chain: the coordinator guardian owns the
-- view, while the terminal guardian selects it directly and the execution
-- guardian selects it from the guard-policy owner-backed predicate.
GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text)
  TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian;
GRANT USAGE ON SCHEMA build_control,build_action,build_execution TO veroxa_terminal_guardian;
GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian;
GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian;
-- ctrl008_execution_source projects the accepted six-stage completion Boolean.
-- Admit exactly that predecessor entry point: its entry/hash/payload checks stay
-- behind the CTRL-005 guardian's fixed-path SECURITY DEFINER boundary.
GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian;
GRANT SELECT (task_id,gate_id) ON build_control.task_identities TO veroxa_terminal_guardian;
GRANT SELECT ON build_action.ctrl008_action_source TO veroxa_terminal_guardian;
GRANT SELECT ON build_action.ctrl008_terminal_authority_source TO veroxa_terminal_guardian;
GRANT SELECT ON build_control.schema_migrations TO veroxa_terminal_guardian;
GRANT SELECT ON build_execution.ctrl008_execution_source,build_execution.ctrl008_recovery_source,
  build_execution.ctrl008_guard_source TO veroxa_terminal_guardian;
GRANT EXECUTE ON FUNCTION build_control.revoke_coordinator_authority(text,integer,text,text),
  build_action.revoke_grant(text,integer,text),build_action.principal(text),
  build_action.lock_grant(text),build_action.context_live(build_action.grants) TO veroxa_terminal_guardian;
GRANT EXECUTE ON FUNCTION build_action.ctrl008_action_authority_revoked(text),
  build_execution.ctrl008_guard_policy_terminal_denied(text) TO veroxa_terminal_guardian;
GRANT SELECT ON build_control.ctrl008_wave_source TO veroxa_execution_guardian;
GRANT EXECUTE ON FUNCTION build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)
  TO veroxa_execution_guardian;
-- Accepted CTRL-005 revoked PUBLIC schema access.  These are the only two
-- external principals admitted to call CTRL-008 APIs; schema USAGE merely
-- permits exact function lookup and confers no raw predecessor visibility.
GRANT USAGE ON SCHEMA build_execution TO veroxa_action_issuer,veroxa_action_attestor;
GRANT EXECUTE ON FUNCTION build_execution.admit_terminal_authority(jsonb),build_execution.admit_terminal_request(jsonb),
  build_execution.apply_terminal_control(text,jsonb) TO veroxa_action_issuer;
GRANT EXECUTE ON FUNCTION build_execution.record_terminal_shutdown_receipt(jsonb) TO veroxa_action_attestor;

ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_terminal_guardian IN SCHEMA build_execution REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_terminal_guardian IN SCHEMA build_execution REVOKE ALL ON TABLES FROM PUBLIC;
