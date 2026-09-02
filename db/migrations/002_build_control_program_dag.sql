-- Veroxa 2.2 / Gate 1 / CTRL-002
-- Finite Program-and-DAG control records for PostgreSQL 17.
-- Apply only after CTRL-001 through db/bootstrap/bootstrap_ctrl002.psql
-- in a disposable Build-test database.

CREATE TYPE build_control.program_runtime_status AS ENUM (
  'planned',
  'active',
  'completed',
  'cancelled'
);

CREATE TYPE build_control.gate_runtime_status AS ENUM (
  'planned',
  'active',
  'passed',
  'held',
  'completed'
);

CREATE TYPE build_control.wave_runtime_status AS ENUM (
  'draft',
  'active',
  'superseded',
  'completed'
);

CREATE TYPE build_control.task_runtime_status AS ENUM (
  'planned',
  'leased',
  'implementing',
  'verifying',
  'verified_candidate',
  'passed',
  'held',
  'superseded',
  'cancelled'
);

CREATE TABLE build_control.program_identities (
  program_id text PRIMARY KEY,
  intent_key text NOT NULL UNIQUE,
  finite_gate_count integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_identities_id_format
    CHECK (program_id ~ '^PROGRAM-[A-Z0-9][A-Z0-9-]{0,80}$'),
  CONSTRAINT program_identities_intent_nonempty
    CHECK (btrim(intent_key) <> ''),
  CONSTRAINT program_identities_finite_gate_count
    CHECK (finite_gate_count > 0 AND finite_gate_count <= 100),
  CONSTRAINT program_identities_time_finite CHECK (isfinite(created_at))
);

CREATE TABLE build_control.program_versions (
  program_id text NOT NULL,
  version integer NOT NULL,
  status build_control.program_runtime_status NOT NULL,
  supersedes_version integer,
  supersession_reason text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (program_id, version),
  CONSTRAINT program_versions_identity_fk
    FOREIGN KEY (program_id)
    REFERENCES build_control.program_identities (program_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT program_versions_version_positive CHECK (version > 0),
  CONSTRAINT program_versions_supersession_shape CHECK (
    (version = 1 AND supersedes_version IS NULL AND supersession_reason IS NULL)
    OR
    (version > 1 AND supersedes_version = version - 1
      AND supersession_reason IS NOT NULL
      AND btrim(supersession_reason) <> '')
  ),
  CONSTRAINT program_versions_time_finite CHECK (isfinite(recorded_at))
);

CREATE TABLE build_control.gate_identities (
  gate_id text PRIMARY KEY,
  program_id text NOT NULL,
  ordinal integer NOT NULL,
  intent_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT gate_identities_program_fk
    FOREIGN KEY (program_id)
    REFERENCES build_control.program_identities (program_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT gate_identities_id_format
    CHECK (gate_id ~ '^GATE-[0-9]{3}$'),
  CONSTRAINT gate_identities_ordinal_nonnegative CHECK (ordinal >= 0),
  CONSTRAINT gate_identities_intent_nonempty CHECK (btrim(intent_key) <> ''),
  CONSTRAINT gate_identities_program_ordinal_unique UNIQUE (program_id, ordinal),
  CONSTRAINT gate_identities_program_intent_unique UNIQUE (program_id, intent_key),
  CONSTRAINT gate_identities_time_finite CHECK (isfinite(created_at))
);

CREATE TABLE build_control.gate_versions (
  gate_id text NOT NULL,
  version integer NOT NULL,
  status build_control.gate_runtime_status NOT NULL,
  supersedes_version integer,
  supersession_reason text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (gate_id, version),
  CONSTRAINT gate_versions_identity_fk
    FOREIGN KEY (gate_id)
    REFERENCES build_control.gate_identities (gate_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT gate_versions_version_positive CHECK (version > 0),
  CONSTRAINT gate_versions_supersession_shape CHECK (
    (version = 1 AND supersedes_version IS NULL AND supersession_reason IS NULL)
    OR
    (version > 1 AND supersedes_version = version - 1
      AND supersession_reason IS NOT NULL
      AND btrim(supersession_reason) <> '')
  ),
  CONSTRAINT gate_versions_time_finite CHECK (isfinite(recorded_at))
);

CREATE TABLE build_control.wave_identities (
  wave_id text PRIMARY KEY,
  program_id text NOT NULL,
  control_epoch bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT wave_identities_program_fk
    FOREIGN KEY (program_id)
    REFERENCES build_control.program_identities (program_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT wave_identities_id_format
    CHECK (wave_id ~ '^WAVE-[A-Z0-9][A-Z0-9-]{1,80}$'),
  CONSTRAINT wave_identities_epoch_positive CHECK (control_epoch > 0),
  CONSTRAINT wave_identities_program_epoch_unique UNIQUE (program_id, control_epoch),
  CONSTRAINT wave_identities_identity_epoch_unique UNIQUE (wave_id, control_epoch),
  CONSTRAINT wave_identities_time_finite CHECK (isfinite(created_at))
);

CREATE TABLE build_control.wave_versions (
  wave_id text NOT NULL,
  version integer NOT NULL,
  status build_control.wave_runtime_status NOT NULL,
  frozen boolean NOT NULL,
  supersedes_version integer,
  supersession_reason text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (wave_id, version),
  CONSTRAINT wave_versions_identity_fk
    FOREIGN KEY (wave_id)
    REFERENCES build_control.wave_identities (wave_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT wave_versions_version_positive CHECK (version > 0),
  CONSTRAINT wave_versions_supersession_shape CHECK (
    (version = 1 AND supersedes_version IS NULL AND supersession_reason IS NULL)
    OR
    (version > 1 AND supersedes_version = version - 1
      AND supersession_reason IS NOT NULL
      AND btrim(supersession_reason) <> '')
  ),
  CONSTRAINT wave_versions_freeze_shape CHECK (
    (status = 'draft' AND NOT frozen)
    OR (status IN ('active', 'superseded', 'completed') AND frozen)
  ),
  CONSTRAINT wave_versions_time_finite CHECK (isfinite(recorded_at))
);

CREATE TABLE build_control.task_identities (
  task_id text PRIMARY KEY,
  gate_id text NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  intent_key text NOT NULL,
  deterministic_priority integer NOT NULL,
  deterministic_order bigint NOT NULL,
  eligible_after timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT task_identities_gate_fk
    FOREIGN KEY (gate_id)
    REFERENCES build_control.gate_identities (gate_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_identities_wave_epoch_fk
    FOREIGN KEY (wave_id, control_epoch)
    REFERENCES build_control.wave_identities (wave_id, control_epoch)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_identities_id_format
    CHECK (task_id ~ '^(BOOT|CTRL)-[0-9]{3}$'),
  CONSTRAINT task_identities_intent_nonempty CHECK (btrim(intent_key) <> ''),
  CONSTRAINT task_identities_priority_bounded
    CHECK (deterministic_priority >= 0 AND deterministic_priority <= 1000000),
  CONSTRAINT task_identities_order_nonnegative CHECK (deterministic_order >= 0),
  CONSTRAINT task_identities_wave_intent_unique
    UNIQUE (wave_id, control_epoch, intent_key),
  CONSTRAINT task_identities_wave_order_unique
    UNIQUE (wave_id, control_epoch, deterministic_order),
  CONSTRAINT task_identities_time_finite
    CHECK (isfinite(eligible_after) AND isfinite(created_at))
);

CREATE TABLE build_control.task_versions (
  task_id text NOT NULL,
  version integer NOT NULL,
  status build_control.task_runtime_status NOT NULL,
  supersedes_version integer,
  supersession_reason text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (task_id, version),
  CONSTRAINT task_versions_identity_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_versions_version_positive CHECK (version > 0),
  CONSTRAINT task_versions_supersession_shape CHECK (
    (version = 1 AND supersedes_version IS NULL AND supersession_reason IS NULL)
    OR
    (version > 1 AND supersedes_version = version - 1
      AND supersession_reason IS NOT NULL
      AND btrim(supersession_reason) <> '')
  ),
  CONSTRAINT task_versions_time_finite CHECK (isfinite(recorded_at))
);

CREATE TABLE build_control.task_dependencies (
  task_id text NOT NULL,
  depends_on_task_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (task_id, depends_on_task_id),
  CONSTRAINT task_dependencies_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_dependencies_predecessor_fk
    FOREIGN KEY (depends_on_task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_dependencies_not_self CHECK (task_id <> depends_on_task_id),
  CONSTRAINT task_dependencies_time_finite CHECK (isfinite(created_at))
);

CREATE TABLE build_control.gate_exit_criteria (
  exit_criterion_id text PRIMARY KEY,
  gate_id text NOT NULL,
  ordinal integer NOT NULL,
  description text NOT NULL,
  mandatory boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT gate_exit_criteria_gate_fk
    FOREIGN KEY (gate_id)
    REFERENCES build_control.gate_identities (gate_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT gate_exit_criteria_id_format
    CHECK (exit_criterion_id ~ '^EXIT-[A-Z0-9][A-Z0-9-]{2,100}$'),
  CONSTRAINT gate_exit_criteria_ordinal_positive CHECK (ordinal > 0),
  CONSTRAINT gate_exit_criteria_description_nonempty CHECK (btrim(description) <> ''),
  CONSTRAINT gate_exit_criteria_gate_ordinal_unique UNIQUE (gate_id, ordinal),
  CONSTRAINT gate_exit_criteria_time_finite CHECK (isfinite(created_at))
);

CREATE TABLE build_control.gate_exit_coverage (
  exit_criterion_id text NOT NULL,
  task_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (exit_criterion_id, task_id),
  CONSTRAINT gate_exit_coverage_exit_fk
    FOREIGN KEY (exit_criterion_id)
    REFERENCES build_control.gate_exit_criteria (exit_criterion_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT gate_exit_coverage_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT gate_exit_coverage_time_finite CHECK (isfinite(created_at))
);

CREATE TABLE build_control.task_locks (
  lock_id text PRIMARY KEY,
  task_id text NOT NULL,
  lock_key text NOT NULL UNIQUE,
  acquired_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT task_locks_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_locks_identity_unique UNIQUE (lock_id, task_id),
  CONSTRAINT task_locks_id_format CHECK (lock_id ~ '^LOCK-[A-Z0-9-]{3,120}$'),
  CONSTRAINT task_locks_key_nonempty CHECK (btrim(lock_key) <> ''),
  CONSTRAINT task_locks_time_finite CHECK (isfinite(acquired_at))
);

CREATE TABLE build_control.task_lock_releases (
  lock_id text PRIMARY KEY,
  task_id text NOT NULL,
  released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  release_reason text NOT NULL,
  CONSTRAINT task_lock_releases_lock_fk
    FOREIGN KEY (lock_id)
    REFERENCES build_control.task_locks (lock_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_lock_releases_exact_lock_fk
    FOREIGN KEY (lock_id, task_id)
    REFERENCES build_control.task_locks (lock_id, task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_lock_releases_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_lock_releases_reason_nonempty CHECK (btrim(release_reason) <> ''),
  CONSTRAINT task_lock_releases_time_finite CHECK (isfinite(released_at))
);

CREATE TABLE build_control.task_evidence_admissions (
  evidence_id text PRIMARY KEY,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  workflow_run_id bigint NOT NULL,
  workflow_job_id bigint NOT NULL,
  verifier_comment_id bigint NOT NULL,
  candidate_sha256 text NOT NULL,
  evidence_sha256 text NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT task_evidence_task_fk
    FOREIGN KEY (task_id, task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_evidence_id_format CHECK (evidence_id ~ '^EVIDENCE-[A-Z0-9-]{3,120}$'),
  CONSTRAINT task_evidence_source_hashes CHECK (
    source_commit ~ '^[0-9a-f]{40}$'
    AND source_tree ~ '^[0-9a-f]{40}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$'
    AND evidence_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT task_evidence_numeric_ids_positive CHECK (
    workflow_run_id > 0 AND workflow_job_id > 0 AND verifier_comment_id > 0
  ),
  CONSTRAINT task_evidence_identity_unique UNIQUE (
    task_id, task_version, source_commit, source_tree,
    workflow_run_id, workflow_job_id, verifier_comment_id, candidate_sha256
  ),
  CONSTRAINT task_evidence_time_finite CHECK (isfinite(admitted_at)),
  CONSTRAINT task_evidence_integrity CHECK (
    evidence_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'evidence_id', evidence_id,
      'task_id', task_id,
      'task_version', task_version,
      'source_commit', source_commit,
      'source_tree', source_tree,
      'workflow_run_id', workflow_run_id,
      'workflow_job_id', workflow_job_id,
      'verifier_comment_id', verifier_comment_id,
      'candidate_sha256', candidate_sha256,
      'admitted_at_utc', to_char(
        admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )
    )::text, 'UTF8')), 'hex')
  )
);

CREATE TABLE build_control.current_state_invalidations (
  invalidation_id text PRIMARY KEY,
  task_id text NOT NULL,
  current_state_ref text NOT NULL,
  reason text NOT NULL,
  invalidated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT current_state_invalidations_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT current_state_invalidations_id_format
    CHECK (invalidation_id ~ '^INVALIDATION-[A-Z0-9-]{3,120}$'),
  CONSTRAINT current_state_invalidations_ref_nonempty CHECK (btrim(current_state_ref) <> ''),
  CONSTRAINT current_state_invalidations_reason_nonempty CHECK (btrim(reason) <> ''),
  CONSTRAINT current_state_invalidations_time_finite CHECK (isfinite(invalidated_at))
);

CREATE TABLE build_control.task_transition_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  contract_version integer NOT NULL,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  evidence_id text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL,
  event_sha256 text NOT NULL UNIQUE,
  CONSTRAINT task_transition_events_event_hash_unique
    UNIQUE (event_id, event_sha256),
  CONSTRAINT task_transition_events_task_fk
    FOREIGN KEY (task_id, task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_transition_events_successor_fk
    FOREIGN KEY (successor_task_id, successor_task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_transition_events_wave_epoch_fk
    FOREIGN KEY (wave_id, control_epoch)
    REFERENCES build_control.wave_identities (wave_id, control_epoch)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_transition_events_evidence_fk
    FOREIGN KEY (evidence_id)
    REFERENCES build_control.task_evidence_admissions (evidence_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_transition_events_contract CHECK (
    event_type = 'build.task.passed.successor_eligible'
    AND contract_version = 1
  ),
  CONSTRAINT task_transition_events_id_shape CHECK (
    event_id = 'CTRL-EVT-' || encode(sha256(convert_to(
      task_id || ':' || task_version::text || ':' || successor_task_id || ':' ||
      successor_task_version::text || ':' || evidence_id,
      'UTF8'
    )), 'hex')
    AND idempotency_key = 'task-pass:' || task_id || ':' || task_version::text
  ),
  CONSTRAINT task_transition_events_time_finite CHECK (isfinite(occurred_at)),
  CONSTRAINT task_transition_events_hash_format CHECK (event_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT task_transition_events_integrity CHECK (
    event_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'event_id', event_id,
      'event_type', event_type,
      'contract_version', contract_version,
      'task_id', task_id,
      'task_version', task_version,
      'successor_task_id', successor_task_id,
      'successor_task_version', successor_task_version,
      'wave_id', wave_id,
      'control_epoch', control_epoch,
      'evidence_id', evidence_id,
      'idempotency_key', idempotency_key,
      'occurred_at_utc', to_char(
        occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )
    )::text, 'UTF8')), 'hex')
  )
);

CREATE TABLE build_control.task_outbox_events (
  outbox_id text PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  topic text NOT NULL,
  contract_version integer NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  event_sha256 text NOT NULL,
  created_at timestamptz NOT NULL,
  available_at timestamptz NOT NULL,
  delivery_state text NOT NULL,
  CONSTRAINT task_outbox_events_event_fk
    FOREIGN KEY (event_id, event_sha256)
    REFERENCES build_control.task_transition_events (event_id, event_sha256)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_outbox_events_contract CHECK (
    topic = 'build_control.task.passed.successor_eligible.v1'
    AND contract_version = 1
    AND delivery_state = 'pending'
  ),
  CONSTRAINT task_outbox_events_identity_shape CHECK (
    outbox_id = 'CTRL-OUT-' || encode(sha256(convert_to(event_id, 'UTF8')), 'hex')
    AND idempotency_key = 'task-outbox:' || event_id
  ),
  CONSTRAINT task_outbox_events_time_shape CHECK (
    isfinite(created_at)
    AND isfinite(available_at)
    AND available_at = created_at
  ),
  CONSTRAINT task_outbox_events_hash_format CHECK (event_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE VIEW build_control.program_heads
WITH (security_barrier = true)
AS
SELECT DISTINCT ON (program_id) *
FROM build_control.program_versions
ORDER BY program_id, version DESC;

CREATE VIEW build_control.gate_heads
WITH (security_barrier = true)
AS
SELECT DISTINCT ON (gate_id) *
FROM build_control.gate_versions
ORDER BY gate_id, version DESC;

CREATE VIEW build_control.wave_heads
WITH (security_barrier = true)
AS
SELECT DISTINCT ON (wave_id) *
FROM build_control.wave_versions
ORDER BY wave_id, version DESC;

CREATE VIEW build_control.task_heads
WITH (security_barrier = true)
AS
SELECT DISTINCT ON (task_id) *
FROM build_control.task_versions
ORDER BY task_id, version DESC;

CREATE VIEW build_control.gate_exit_coverage_status
WITH (security_barrier = true)
AS
SELECT
  criterion.gate_id,
  criterion.exit_criterion_id,
  criterion.ordinal,
  criterion.mandatory,
  count(head.task_id)::integer AS covering_task_count,
  coalesce(array_agg(coverage.task_id ORDER BY coverage.task_id)
    FILTER (WHERE head.task_id IS NOT NULL), ARRAY[]::text[]) AS covering_tasks
FROM build_control.gate_exit_criteria AS criterion
LEFT JOIN build_control.gate_exit_coverage AS coverage
  ON coverage.exit_criterion_id = criterion.exit_criterion_id
LEFT JOIN build_control.task_heads AS head
  ON head.task_id = coverage.task_id
GROUP BY criterion.gate_id, criterion.exit_criterion_id,
  criterion.ordinal, criterion.mandatory;

CREATE FUNCTION build_control.validate_program_version_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  prior build_control.program_versions;
BEGIN
  SELECT * INTO prior
  FROM build_control.program_versions
  WHERE program_id = NEW.program_id
  ORDER BY version DESC
  LIMIT 1;

  IF NEW.version = 1 THEN
    IF FOUND THEN
      RAISE EXCEPTION 'program % already has a version', NEW.program_id
        USING ERRCODE = '23505';
    END IF;
  ELSE
    IF NOT FOUND OR prior.version <> NEW.version - 1
      OR NEW.supersedes_version <> prior.version
    THEN
      RAISE EXCEPTION 'invalid program supersession for % version %',
        NEW.program_id, NEW.version USING ERRCODE = '23514';
    END IF;
    IF prior.status = 'completed' OR prior.status = 'cancelled' THEN
      RAISE EXCEPTION 'terminal program % cannot be superseded', NEW.program_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_gate_version_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  prior build_control.gate_versions;
BEGIN
  SELECT * INTO prior FROM build_control.gate_versions
  WHERE gate_id = NEW.gate_id ORDER BY version DESC LIMIT 1;
  IF NEW.version = 1 THEN
    IF FOUND THEN
      RAISE EXCEPTION 'gate % already has a version', NEW.gate_id USING ERRCODE = '23505';
    END IF;
  ELSE
    IF NOT FOUND OR prior.version <> NEW.version - 1
      OR NEW.supersedes_version <> prior.version
    THEN
      RAISE EXCEPTION 'invalid gate supersession for % version %',
        NEW.gate_id, NEW.version USING ERRCODE = '23514';
    END IF;
    IF prior.status IN ('passed', 'completed') THEN
      RAISE EXCEPTION 'terminal gate % cannot be superseded', NEW.gate_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_wave_identity_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  latest_control_epoch bigint;
BEGIN
  -- Serialize every compilation identity with activation and graph mutation.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.program_id, 0));
  SELECT max(control_epoch) INTO latest_control_epoch
  FROM build_control.wave_identities
  WHERE program_id = NEW.program_id;
  IF latest_control_epoch IS NOT NULL
    AND NEW.control_epoch <= latest_control_epoch
  THEN
    RAISE EXCEPTION
      'new wave % control epoch % must be strictly newer than program % epoch %',
      NEW.wave_id, NEW.control_epoch, NEW.program_id, latest_control_epoch
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_gate_identity_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.program_id, 0));
  IF EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS identity
    JOIN build_control.wave_versions AS version ON version.wave_id = identity.wave_id
    WHERE identity.program_id = NEW.program_id
      AND version.status = 'active'
      AND version.frozen
  ) THEN
    RAISE EXCEPTION 'historically activated program % rejects new gate identities', NEW.program_id
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_wave_version_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  prior build_control.wave_versions;
  prior_found boolean;
  wave_program text;
  wave_epoch bigint;
  historically_activated boolean;
BEGIN
  SELECT program_id, control_epoch INTO wave_program, wave_epoch
  FROM build_control.wave_identities
  WHERE wave_id = NEW.wave_id;
  IF wave_program IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(wave_program, 0));
  END IF;
  SELECT * INTO prior FROM build_control.wave_versions
  WHERE wave_id = NEW.wave_id ORDER BY version DESC LIMIT 1;
  prior_found := FOUND;
  SELECT EXISTS (
    SELECT 1 FROM build_control.wave_versions
    WHERE wave_id = NEW.wave_id AND status = 'active' AND frozen
  ) INTO historically_activated;
  IF NOT historically_activated AND EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS other_identity
    JOIN build_control.wave_versions AS other_version
      ON other_version.wave_id = other_identity.wave_id
    WHERE other_identity.program_id = wave_program
      AND other_identity.wave_id <> NEW.wave_id
      AND other_identity.control_epoch >= wave_epoch
      AND other_version.status = 'active'
      AND other_version.frozen
  ) THEN
    RAISE EXCEPTION
      'wave % epoch % cannot compile after program % activated the same or a newer control epoch',
      NEW.wave_id, wave_epoch, wave_program USING ERRCODE = '55000';
  END IF;
  IF NEW.version = 1 THEN
    IF prior_found OR NEW.status <> 'draft' OR NEW.frozen THEN
      RAISE EXCEPTION 'wave % must begin as unfrozen draft version 1', NEW.wave_id
        USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NOT prior_found OR prior.version <> NEW.version - 1
      OR NEW.supersedes_version <> prior.version
    THEN
      RAISE EXCEPTION 'invalid wave supersession for % version %',
        NEW.wave_id, NEW.version USING ERRCODE = '23514';
    END IF;
    IF prior.status = 'draft' AND NEW.status <> 'active' THEN
      RAISE EXCEPTION 'draft wave % may transition only to active', NEW.wave_id
        USING ERRCODE = '23514';
    END IF;
    IF prior.status IN ('superseded', 'completed') THEN
      RAISE EXCEPTION 'terminal wave % cannot be superseded', NEW.wave_id
        USING ERRCODE = '23514';
    END IF;
    IF historically_activated THEN
      IF NOT NEW.frozen OR NEW.status = 'draft' THEN
        RAISE EXCEPTION
          'historically activated wave % cannot return to draft or unfrozen state',
          NEW.wave_id USING ERRCODE = '55000';
      END IF;
      IF prior.status <> 'active'
        OR NEW.status NOT IN ('superseded', 'completed')
      THEN
        RAISE EXCEPTION
          'historically activated wave % may transition only once to a frozen terminal state',
          NEW.wave_id USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW.status = 'active' THEN
      IF NOT EXISTS (
        SELECT 1 FROM build_control.program_heads
        WHERE program_id = wave_program AND status = 'active'
      ) THEN
        RAISE EXCEPTION 'program % is not active', wave_program
          USING ERRCODE = '55000';
      END IF;
      IF (SELECT count(*) FROM build_control.gate_identities
          WHERE program_id = wave_program)
        <> (SELECT finite_gate_count FROM build_control.program_identities
            WHERE program_id = wave_program)
      THEN
        RAISE EXCEPTION 'finite program % gate count is incomplete', wave_program
          USING ERRCODE = '23514';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM build_control.task_identities
        WHERE wave_id = NEW.wave_id AND control_epoch = wave_epoch
      ) THEN
        RAISE EXCEPTION 'wave % has no finite task set', NEW.wave_id
          USING ERRCODE = '23514';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM build_control.task_identities AS identity
        LEFT JOIN build_control.task_heads AS head
          ON head.task_id = identity.task_id
        WHERE identity.wave_id = NEW.wave_id
          AND identity.control_epoch = wave_epoch
          AND head.task_id IS NULL
      ) THEN
        RAISE EXCEPTION 'wave % has a task identity without a current task version',
          NEW.wave_id USING ERRCODE = '23514';
      END IF;
      IF EXISTS (
        SELECT 1 FROM build_control.gate_exit_criteria AS criterion
        LEFT JOIN build_control.gate_exit_coverage AS coverage
          ON coverage.exit_criterion_id = criterion.exit_criterion_id
        LEFT JOIN build_control.task_identities AS covering_task
          ON covering_task.task_id = coverage.task_id
          AND covering_task.wave_id = NEW.wave_id
          AND covering_task.control_epoch = wave_epoch
        LEFT JOIN build_control.task_heads AS covering_head
          ON covering_head.task_id = covering_task.task_id
        JOIN build_control.gate_identities AS gate
          ON gate.gate_id = criterion.gate_id
        WHERE gate.program_id = wave_program
          AND criterion.mandatory
        GROUP BY criterion.exit_criterion_id
        HAVING count(covering_head.task_id) = 0
      ) THEN
        RAISE EXCEPTION 'wave % has uncovered mandatory gate exits', NEW.wave_id
          USING ERRCODE = '23514';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM build_control.wave_heads AS other_head
        JOIN build_control.wave_identities AS other_identity
          ON other_identity.wave_id = other_head.wave_id
        WHERE other_identity.program_id = wave_program
          AND other_head.wave_id <> NEW.wave_id
          AND other_head.status = 'active'
          AND other_head.frozen
      ) THEN
        RAISE EXCEPTION 'program % already has an active wave', wave_program
          USING ERRCODE = '55000';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM build_control.wave_identities AS other_identity
        JOIN build_control.wave_versions AS other_version
          ON other_version.wave_id = other_identity.wave_id
        WHERE other_identity.program_id = wave_program
          AND other_identity.wave_id <> NEW.wave_id
          AND other_identity.control_epoch >= wave_epoch
          AND other_version.status = 'active'
          AND other_version.frozen
      ) THEN
        RAISE EXCEPTION
          'wave % epoch % is not newer than every historically activated program % wave',
          NEW.wave_id, wave_epoch, wave_program USING ERRCODE = '55000';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_task_identity_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  gate_program text;
  wave_program text;
BEGIN
  SELECT program_id INTO gate_program
  FROM build_control.gate_identities WHERE gate_id = NEW.gate_id;
  SELECT program_id INTO wave_program
  FROM build_control.wave_identities
  WHERE wave_id = NEW.wave_id AND control_epoch = NEW.control_epoch;
  IF gate_program IS NULL OR wave_program IS NULL OR gate_program <> wave_program THEN
    RAISE EXCEPTION 'task % gate and wave do not share one program', NEW.task_id
      USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wave_program, 0));
  IF EXISTS (
    SELECT 1 FROM build_control.wave_versions
    WHERE wave_id = NEW.wave_id AND status = 'active' AND frozen
  ) THEN
    RAISE EXCEPTION 'historically activated wave % rejects new task identities', NEW.wave_id
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS other_identity
    JOIN build_control.wave_versions AS other_version
      ON other_version.wave_id = other_identity.wave_id
    WHERE other_identity.program_id = wave_program
      AND other_identity.wave_id <> NEW.wave_id
      AND other_identity.control_epoch >= NEW.control_epoch
      AND other_version.status = 'active'
      AND other_version.frozen
  ) THEN
    RAISE EXCEPTION
      'wave % epoch % cannot compile after program % activated that epoch or newer',
      NEW.wave_id, NEW.control_epoch, wave_program USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_task_version_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  prior build_control.task_versions;
BEGIN
  SELECT * INTO prior FROM build_control.task_versions
  WHERE task_id = NEW.task_id ORDER BY version DESC LIMIT 1;
  IF NEW.version = 1 THEN
    IF FOUND OR NEW.status <> 'planned' THEN
      RAISE EXCEPTION 'task % must begin as planned version 1', NEW.task_id
        USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NOT FOUND OR prior.version <> NEW.version - 1
      OR NEW.supersedes_version <> prior.version
    THEN
      RAISE EXCEPTION 'invalid task supersession for % version %',
        NEW.task_id, NEW.version USING ERRCODE = '23514';
    END IF;
    IF prior.status IN ('passed', 'superseded', 'cancelled') THEN
      RAISE EXCEPTION 'terminal task % cannot be superseded', NEW.task_id
        USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'passed' AND prior.status <> 'verified_candidate' THEN
      RAISE EXCEPTION 'task % can pass only from verified_candidate', NEW.task_id
        USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'passed' AND NOT EXISTS (
      SELECT 1 FROM build_control.task_evidence_admissions AS evidence
      WHERE evidence.task_id = NEW.task_id
        AND evidence.task_version = prior.version
    ) THEN
      RAISE EXCEPTION 'task % cannot pass before evidence admission', NEW.task_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_dependency_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  task_wave text;
  task_epoch bigint;
  dependency_wave text;
  dependency_epoch bigint;
  task_program text;
BEGIN
  SELECT wave_id, control_epoch INTO task_wave, task_epoch
  FROM build_control.task_identities WHERE task_id = NEW.task_id;
  SELECT wave_id, control_epoch INTO dependency_wave, dependency_epoch
  FROM build_control.task_identities WHERE task_id = NEW.depends_on_task_id;
  IF task_wave IS NULL OR dependency_wave IS NULL THEN
    RAISE EXCEPTION 'missing dependency endpoint for % -> %',
      NEW.task_id, NEW.depends_on_task_id USING ERRCODE = '23503';
  END IF;
  IF task_wave <> dependency_wave OR task_epoch <> dependency_epoch THEN
    RAISE EXCEPTION 'dependency endpoints must share one wave and epoch'
      USING ERRCODE = '23514';
  END IF;
  SELECT program_id INTO task_program
  FROM build_control.wave_identities
  WHERE wave_id = task_wave AND control_epoch = task_epoch;
  PERFORM pg_advisory_xact_lock(hashtextextended(task_program, 0));
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_heads AS head
    WHERE head.task_id = NEW.task_id
  ) OR NOT EXISTS (
    SELECT 1 FROM build_control.task_heads AS head
    WHERE head.task_id = NEW.depends_on_task_id
  ) THEN
    RAISE EXCEPTION 'dependency endpoint lacks a current task version for % -> %',
      NEW.task_id, NEW.depends_on_task_id USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    WITH RECURSIVE predecessors(task_id) AS (
      SELECT NEW.depends_on_task_id
      UNION
      SELECT dependency.depends_on_task_id
      FROM build_control.task_dependencies AS dependency
      JOIN predecessors AS prior ON dependency.task_id = prior.task_id
    )
    SELECT 1 FROM predecessors WHERE task_id = NEW.task_id
  ) THEN
    RAISE EXCEPTION 'dependency cycle rejected for % -> %',
      NEW.task_id, NEW.depends_on_task_id USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM build_control.wave_versions
    WHERE wave_id = task_wave AND status = 'active' AND frozen
  ) THEN
    RAISE EXCEPTION 'historically activated wave % rejects dependency changes', task_wave
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS other_identity
    JOIN build_control.wave_versions AS other_version
      ON other_version.wave_id = other_identity.wave_id
    WHERE other_identity.program_id = task_program
      AND other_identity.wave_id <> task_wave
      AND other_identity.control_epoch >= task_epoch
      AND other_version.status = 'active'
      AND other_version.frozen
  ) THEN
    RAISE EXCEPTION
      'wave % epoch % rejects dependency compilation after that program epoch or newer activated',
      task_wave, task_epoch USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_exit_criterion_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  gate_program text;
BEGIN
  SELECT program_id INTO gate_program
  FROM build_control.gate_identities WHERE gate_id = NEW.gate_id;
  IF gate_program IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(gate_program, 0));
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS identity
    JOIN build_control.wave_versions AS version ON version.wave_id = identity.wave_id
    WHERE identity.program_id = gate_program
      AND version.status = 'active'
      AND version.frozen
  ) THEN
    RAISE EXCEPTION 'historically activated program % rejects new gate exit criteria', gate_program
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_coverage_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  exit_gate text;
  task_gate text;
  task_wave text;
  task_epoch bigint;
  task_program text;
BEGIN
  SELECT gate_id INTO exit_gate FROM build_control.gate_exit_criteria
  WHERE exit_criterion_id = NEW.exit_criterion_id;
  SELECT gate_id, wave_id, control_epoch INTO task_gate, task_wave, task_epoch
  FROM build_control.task_identities
  WHERE task_id = NEW.task_id;
  IF exit_gate IS NULL OR task_gate IS NULL OR exit_gate <> task_gate THEN
    RAISE EXCEPTION 'gate exit % cannot be covered by task % from another gate',
      NEW.exit_criterion_id, NEW.task_id USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_heads AS head
    WHERE head.task_id = NEW.task_id
  ) THEN
    RAISE EXCEPTION 'gate exit % coverage task % lacks a current task version',
      NEW.exit_criterion_id, NEW.task_id USING ERRCODE = '23514';
  END IF;
  SELECT program_id INTO task_program
  FROM build_control.wave_identities
  WHERE wave_id = task_wave AND control_epoch = task_epoch;
  PERFORM pg_advisory_xact_lock(hashtextextended(task_program, 0));
  IF EXISTS (
    SELECT 1 FROM build_control.wave_versions
    WHERE wave_id = task_wave AND status = 'active' AND frozen
  ) THEN
    RAISE EXCEPTION 'historically activated wave % rejects coverage changes', task_wave
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS other_identity
    JOIN build_control.wave_versions AS other_version
      ON other_version.wave_id = other_identity.wave_id
    WHERE other_identity.program_id = task_program
      AND other_identity.wave_id <> task_wave
      AND other_identity.control_epoch >= task_epoch
      AND other_version.status = 'active'
      AND other_version.frozen
  ) THEN
    RAISE EXCEPTION
      'wave % epoch % rejects coverage compilation after that program epoch or newer activated',
      task_wave, task_epoch USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.ensure_task_event_has_outbox()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_outbox_events AS outbox
    WHERE outbox.event_id = NEW.event_id
      AND outbox.event_sha256 = NEW.event_sha256
      AND outbox.created_at = NEW.occurred_at
  ) THEN
    RAISE EXCEPTION 'task transition event % has no exact outbox row', NEW.event_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION build_control.activate_wave(
  p_wave_id text,
  p_expected_version integer,
  p_control_epoch bigint
)
RETURNS build_control.wave_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  wave_identity build_control.wave_identities;
  wave_head build_control.wave_versions;
  program_head build_control.program_versions;
  created build_control.wave_versions;
BEGIN
  SELECT * INTO wave_identity FROM build_control.wave_identities
  WHERE wave_id = p_wave_id AND control_epoch = p_control_epoch;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'stale or missing wave % epoch %', p_wave_id, p_control_epoch
      USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wave_identity.program_id, 0));
  IF EXISTS (
    SELECT 1 FROM build_control.wave_versions
    WHERE wave_id = p_wave_id AND status = 'active' AND frozen
  ) THEN
    RAISE EXCEPTION
      'historically activated wave % cannot be reactivated; use a new wave identity and strictly newer control epoch',
      p_wave_id USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS other_identity
    JOIN build_control.wave_versions AS other_version
      ON other_version.wave_id = other_identity.wave_id
    WHERE other_identity.program_id = wave_identity.program_id
      AND other_identity.wave_id <> p_wave_id
      AND other_identity.control_epoch >= p_control_epoch
      AND other_version.status = 'active'
      AND other_version.frozen
  ) THEN
    RAISE EXCEPTION
      'wave % epoch % is not newer than every historically activated program % wave',
      p_wave_id, p_control_epoch, wave_identity.program_id
      USING ERRCODE = '55000';
  END IF;
  SELECT * INTO wave_head FROM build_control.wave_heads WHERE wave_id = p_wave_id;
  IF wave_head.wave_id IS NULL
    OR wave_head.version <> p_expected_version OR wave_head.status <> 'draft'
    OR wave_head.frozen
  THEN
    RAISE EXCEPTION 'wave % is not the expected unfrozen draft version', p_wave_id
      USING ERRCODE = '55000';
  END IF;
  SELECT * INTO program_head FROM build_control.program_heads
  WHERE program_id = wave_identity.program_id;
  IF program_head.program_id IS NULL OR program_head.status <> 'active' THEN
    RAISE EXCEPTION 'program % is not active', wave_identity.program_id
      USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM build_control.gate_identities
      WHERE program_id = wave_identity.program_id)
    <> (SELECT finite_gate_count FROM build_control.program_identities
        WHERE program_id = wave_identity.program_id)
  THEN
    RAISE EXCEPTION 'finite program % gate count is incomplete', wave_identity.program_id
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_identities
    WHERE wave_id = p_wave_id AND control_epoch = p_control_epoch
  ) THEN
    RAISE EXCEPTION 'wave % has no finite task set', p_wave_id USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.task_identities AS identity
    LEFT JOIN build_control.task_heads AS head
      ON head.task_id = identity.task_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.task_id IS NULL
  ) THEN
    RAISE EXCEPTION 'wave % has a task identity without a current task version',
      p_wave_id USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM build_control.gate_exit_criteria AS criterion
    LEFT JOIN build_control.gate_exit_coverage AS coverage
      ON coverage.exit_criterion_id = criterion.exit_criterion_id
    LEFT JOIN build_control.task_identities AS covering_task
      ON covering_task.task_id = coverage.task_id
      AND covering_task.wave_id = p_wave_id
      AND covering_task.control_epoch = p_control_epoch
    LEFT JOIN build_control.task_heads AS covering_head
      ON covering_head.task_id = covering_task.task_id
    JOIN build_control.gate_identities AS gate ON gate.gate_id = criterion.gate_id
    WHERE gate.program_id = wave_identity.program_id
      AND criterion.mandatory
    GROUP BY criterion.exit_criterion_id
    HAVING count(covering_head.task_id) = 0
  ) THEN
    RAISE EXCEPTION 'wave % has uncovered mandatory gate exits', p_wave_id
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM build_control.wave_heads AS other
    JOIN build_control.wave_identities AS identity ON identity.wave_id = other.wave_id
    WHERE identity.program_id = wave_identity.program_id
      AND other.wave_id <> p_wave_id
      AND other.status = 'active'
      AND other.frozen
  ) THEN
    RAISE EXCEPTION 'program % already has an active wave', wave_identity.program_id
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO build_control.wave_versions (
    wave_id, version, status, frozen, supersedes_version, supersession_reason
  ) VALUES (
    p_wave_id, p_expected_version + 1, 'active', true,
    p_expected_version, 'Coverage-complete finite wave activated'
  ) RETURNING * INTO created;
  RETURN created;
END;
$function$;

CREATE FUNCTION build_control.project_eligible_set(
  p_wave_id text,
  p_control_epoch bigint
)
RETURNS TABLE (
  starvation_rank bigint,
  task_id text,
  task_version integer,
  deterministic_priority integer,
  eligible_after timestamptz,
  deterministic_order bigint
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM build_control.wave_identities AS identity
    JOIN build_control.wave_heads AS head ON head.wave_id = identity.wave_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.status = 'active'
      AND head.frozen
  ) THEN
    RAISE EXCEPTION 'stale or inactive wave % epoch %', p_wave_id, p_control_epoch
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.task_identities AS identity
    LEFT JOIN build_control.task_heads AS head
      ON head.task_id = identity.task_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.task_id IS NULL
  ) THEN
    RAISE EXCEPTION 'active wave % epoch % has an incomplete task head',
      p_wave_id, p_control_epoch USING ERRCODE = '23514';
  END IF;
  RETURN QUERY
  SELECT
    row_number() OVER (
      ORDER BY identity.deterministic_priority,
        identity.eligible_after,
        identity.deterministic_order,
        identity.task_id
    ),
    identity.task_id,
    head.version,
    identity.deterministic_priority,
    identity.eligible_after,
    identity.deterministic_order
  FROM build_control.task_identities AS identity
  JOIN build_control.task_heads AS head ON head.task_id = identity.task_id
  WHERE identity.wave_id = p_wave_id
    AND identity.control_epoch = p_control_epoch
    AND head.status = 'planned'
    AND identity.eligible_after <= statement_timestamp()
    AND NOT EXISTS (
      SELECT 1
      FROM build_control.task_dependencies AS dependency
      LEFT JOIN build_control.task_heads AS predecessor
        ON predecessor.task_id = dependency.depends_on_task_id
      WHERE dependency.task_id = identity.task_id
        AND (predecessor.task_id IS NULL OR predecessor.status <> 'passed')
    )
  ORDER BY identity.deterministic_priority,
    identity.eligible_after,
    identity.deterministic_order,
    identity.task_id;
END;
$function$;

CREATE VIEW build_control.eligible_tasks
WITH (security_barrier = true)
AS
SELECT eligible.*
FROM build_control.wave_identities AS identity
JOIN build_control.wave_heads AS head ON head.wave_id = identity.wave_id
CROSS JOIN LATERAL build_control.project_eligible_set(
  identity.wave_id, identity.control_epoch
) AS eligible
WHERE head.status = 'active' AND head.frozen;

CREATE VIEW build_control.primary_next
WITH (security_barrier = true)
AS
SELECT * FROM build_control.eligible_tasks
ORDER BY starvation_rank, task_id
LIMIT 1;

CREATE FUNCTION build_control.close_task_pass_atomic(
  p_task_id text,
  p_expected_task_version integer,
  p_successor_task_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_evidence_id text,
  p_source_commit text,
  p_source_tree text,
  p_workflow_run_id bigint,
  p_workflow_job_id bigint,
  p_verifier_comment_id bigint,
  p_candidate_sha256 text,
  p_current_state_ref text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  wave_identity build_control.wave_identities;
  task_identity build_control.task_identities;
  task_head build_control.task_versions;
  successor_identity build_control.task_identities;
  successor_head build_control.task_versions;
  admitted_at timestamptz;
  evidence_sha text;
  event_id_value text;
  event_sha text;
  existing_event build_control.task_transition_events;
  existing_evidence build_control.task_evidence_admissions;
  existing_invalidation build_control.current_state_invalidations;
BEGIN
  SELECT * INTO wave_identity
  FROM build_control.wave_identities
  WHERE wave_id = p_wave_id AND control_epoch = p_control_epoch;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'stale or missing wave % epoch %', p_wave_id, p_control_epoch
      USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wave_identity.program_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_task_id, 0));
  IF NOT EXISTS (
    SELECT 1 FROM build_control.wave_identities AS identity
    JOIN build_control.wave_heads AS head ON head.wave_id = identity.wave_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.status = 'active' AND head.frozen
  ) THEN
    RAISE EXCEPTION 'stale or inactive wave % epoch %', p_wave_id, p_control_epoch
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM build_control.task_identities AS identity
    LEFT JOIN build_control.task_heads AS head
      ON head.task_id = identity.task_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.task_id IS NULL
  ) THEN
    RAISE EXCEPTION 'active wave % epoch % has an incomplete task head',
      p_wave_id, p_control_epoch USING ERRCODE = '23514';
  END IF;

  SELECT * INTO task_identity FROM build_control.task_identities
  WHERE task_id = p_task_id AND wave_id = p_wave_id
    AND control_epoch = p_control_epoch;
  SELECT * INTO successor_identity FROM build_control.task_identities
  WHERE task_id = p_successor_task_id AND wave_id = p_wave_id
    AND control_epoch = p_control_epoch;
  IF task_identity.task_id IS NULL OR successor_identity.task_id IS NULL THEN
    RAISE EXCEPTION 'task or successor is outside the exact active wave'
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_dependencies
    WHERE task_id = p_successor_task_id AND depends_on_task_id = p_task_id
  ) THEN
    RAISE EXCEPTION 'successor % does not depend on %', p_successor_task_id, p_task_id
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO task_head FROM build_control.task_heads WHERE task_id = p_task_id;
  SELECT * INTO successor_head FROM build_control.task_heads
  WHERE task_id = p_successor_task_id;

  IF task_head.task_id IS NULL OR successor_head.task_id IS NULL THEN
    RAISE EXCEPTION 'task or successor lacks a current task version'
      USING ERRCODE = '23514';
  END IF;

  IF task_head.status = 'passed' THEN
    SELECT * INTO existing_event FROM build_control.task_transition_events
    WHERE task_id = p_task_id
      AND task_version = task_head.version
      AND successor_task_id = p_successor_task_id
      AND evidence_id = p_evidence_id;
    SELECT * INTO existing_evidence
    FROM build_control.task_evidence_admissions
    WHERE evidence_id = p_evidence_id;
    SELECT * INTO existing_invalidation
    FROM build_control.current_state_invalidations
    WHERE invalidation_id = 'INVALIDATION-' || p_task_id || '-' || task_head.version::text;
    IF existing_event.event_id IS NULL
      OR existing_event.task_version IS DISTINCT FROM p_expected_task_version + 1
      OR existing_event.successor_task_id IS DISTINCT FROM p_successor_task_id
      OR existing_event.wave_id IS DISTINCT FROM p_wave_id
      OR existing_event.control_epoch IS DISTINCT FROM p_control_epoch
      OR existing_evidence.task_id IS DISTINCT FROM p_task_id
      OR existing_evidence.task_version IS DISTINCT FROM p_expected_task_version
      OR existing_evidence.source_commit IS DISTINCT FROM p_source_commit
      OR existing_evidence.source_tree IS DISTINCT FROM p_source_tree
      OR existing_evidence.workflow_run_id IS DISTINCT FROM p_workflow_run_id
      OR existing_evidence.workflow_job_id IS DISTINCT FROM p_workflow_job_id
      OR existing_evidence.verifier_comment_id IS DISTINCT FROM p_verifier_comment_id
      OR existing_evidence.candidate_sha256 IS DISTINCT FROM p_candidate_sha256
      OR existing_invalidation.current_state_ref IS DISTINCT FROM p_current_state_ref
      OR NOT EXISTS (
      SELECT 1 FROM build_control.task_outbox_events
      WHERE event_id = existing_event.event_id
    ) THEN
      RAISE EXCEPTION 'task % already passed with contradictory evidence', p_task_id
        USING ERRCODE = '23514';
    END IF;
    RETURN existing_event.event_id;
  END IF;

  IF task_head.version <> p_expected_task_version
    OR task_head.status <> 'verified_candidate'
  THEN
    RAISE EXCEPTION 'task % is not the expected verified candidate version', p_task_id
      USING ERRCODE = '55000';
  END IF;
  IF successor_head.status <> 'planned' THEN
    RAISE EXCEPTION 'successor % is not planned', p_successor_task_id
      USING ERRCODE = '55000';
  END IF;
  IF p_source_commit !~ '^[0-9a-f]{40}$'
    OR p_source_tree !~ '^[0-9a-f]{40}$'
    OR p_candidate_sha256 !~ '^[0-9a-f]{64}$'
    OR p_workflow_run_id <= 0 OR p_workflow_job_id <= 0
    OR p_verifier_comment_id <= 0
  THEN
    RAISE EXCEPTION 'invalid immutable evidence identity' USING ERRCODE = '22023';
  END IF;

  admitted_at := clock_timestamp();
  evidence_sha := encode(sha256(convert_to(jsonb_build_object(
    'evidence_id', p_evidence_id,
    'task_id', p_task_id,
    'task_version', p_expected_task_version,
    'source_commit', p_source_commit,
    'source_tree', p_source_tree,
    'workflow_run_id', p_workflow_run_id,
    'workflow_job_id', p_workflow_job_id,
    'verifier_comment_id', p_verifier_comment_id,
    'candidate_sha256', p_candidate_sha256,
    'admitted_at_utc', to_char(
      admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
  )::text, 'UTF8')), 'hex');

  INSERT INTO build_control.task_evidence_admissions (
    evidence_id, task_id, task_version, source_commit, source_tree,
    workflow_run_id, workflow_job_id, verifier_comment_id,
    candidate_sha256, evidence_sha256, admitted_at
  ) VALUES (
    p_evidence_id, p_task_id, p_expected_task_version,
    p_source_commit, p_source_tree, p_workflow_run_id, p_workflow_job_id,
    p_verifier_comment_id, p_candidate_sha256, evidence_sha, admitted_at
  );

  INSERT INTO build_control.task_versions (
    task_id, version, status, supersedes_version,
    supersession_reason, recorded_at
  ) VALUES (
    p_task_id, p_expected_task_version + 1, 'passed',
    p_expected_task_version,
    'Exact evidence admitted and independent verifier passed', admitted_at
  );

  INSERT INTO build_control.task_lock_releases (
    lock_id, task_id, released_at, release_reason
  )
  SELECT lock.lock_id, lock.task_id, admitted_at, 'Atomic task PASS'
  FROM build_control.task_locks AS lock
  LEFT JOIN build_control.task_lock_releases AS released
    ON released.lock_id = lock.lock_id
  WHERE lock.task_id = p_task_id AND released.lock_id IS NULL;

  INSERT INTO build_control.current_state_invalidations (
    invalidation_id, task_id, current_state_ref, reason, invalidated_at
  ) VALUES (
    'INVALIDATION-' || p_task_id || '-' || (p_expected_task_version + 1)::text,
    p_task_id, p_current_state_ref,
    'Verified task material changed Build-control eligibility', admitted_at
  );

  event_id_value := 'CTRL-EVT-' || encode(sha256(convert_to(
    p_task_id || ':' || (p_expected_task_version + 1)::text || ':' ||
    p_successor_task_id || ':' || successor_head.version::text || ':' || p_evidence_id,
    'UTF8'
  )), 'hex');
  event_sha := encode(sha256(convert_to(jsonb_build_object(
    'event_id', event_id_value,
    'event_type', 'build.task.passed.successor_eligible',
    'contract_version', 1,
    'task_id', p_task_id,
    'task_version', p_expected_task_version + 1,
    'successor_task_id', p_successor_task_id,
    'successor_task_version', successor_head.version,
    'wave_id', p_wave_id,
    'control_epoch', p_control_epoch,
    'evidence_id', p_evidence_id,
    'idempotency_key', 'task-pass:' || p_task_id || ':' ||
      (p_expected_task_version + 1)::text,
    'occurred_at_utc', to_char(
      admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
  )::text, 'UTF8')), 'hex');

  INSERT INTO build_control.task_transition_events (
    event_id, event_type, contract_version, task_id, task_version,
    successor_task_id, successor_task_version, wave_id, control_epoch,
    evidence_id, idempotency_key, occurred_at, event_sha256
  ) VALUES (
    event_id_value, 'build.task.passed.successor_eligible', 1,
    p_task_id, p_expected_task_version + 1,
    p_successor_task_id, successor_head.version, p_wave_id, p_control_epoch,
    p_evidence_id, 'task-pass:' || p_task_id || ':' ||
      (p_expected_task_version + 1)::text,
    admitted_at, event_sha
  );

  INSERT INTO build_control.task_outbox_events (
    outbox_id, event_id, topic, contract_version, idempotency_key,
    event_sha256, created_at, available_at, delivery_state
  ) VALUES (
    'CTRL-OUT-' || encode(sha256(convert_to(event_id_value, 'UTF8')), 'hex'),
    event_id_value, 'build_control.task.passed.successor_eligible.v1', 1,
    'task-outbox:' || event_id_value, event_sha,
    admitted_at, admitted_at, 'pending'
  );

  PERFORM 1 FROM build_control.project_eligible_set(p_wave_id, p_control_epoch)
  WHERE task_id = p_successor_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'successor % did not become eligible atomically', p_successor_task_id
      USING ERRCODE = '23514';
  END IF;

  RETURN event_id_value;
END;
$function$;

CREATE TRIGGER program_versions_validate_insert
BEFORE INSERT ON build_control.program_versions
FOR EACH ROW EXECUTE FUNCTION build_control.validate_program_version_insert();

CREATE TRIGGER gate_versions_validate_insert
BEFORE INSERT ON build_control.gate_versions
FOR EACH ROW EXECUTE FUNCTION build_control.validate_gate_version_insert();

CREATE TRIGGER wave_identities_validate_insert
BEFORE INSERT ON build_control.wave_identities
FOR EACH ROW EXECUTE FUNCTION build_control.validate_wave_identity_insert();

CREATE TRIGGER gate_identities_validate_insert
BEFORE INSERT ON build_control.gate_identities
FOR EACH ROW EXECUTE FUNCTION build_control.validate_gate_identity_insert();

CREATE TRIGGER wave_versions_validate_insert
BEFORE INSERT ON build_control.wave_versions
FOR EACH ROW EXECUTE FUNCTION build_control.validate_wave_version_insert();

CREATE TRIGGER task_identities_validate_insert
BEFORE INSERT ON build_control.task_identities
FOR EACH ROW EXECUTE FUNCTION build_control.validate_task_identity_insert();

CREATE TRIGGER task_versions_validate_insert
BEFORE INSERT ON build_control.task_versions
FOR EACH ROW EXECUTE FUNCTION build_control.validate_task_version_insert();

CREATE TRIGGER task_dependencies_validate_insert
BEFORE INSERT ON build_control.task_dependencies
FOR EACH ROW EXECUTE FUNCTION build_control.validate_dependency_insert();

CREATE TRIGGER gate_exit_criteria_validate_insert
BEFORE INSERT ON build_control.gate_exit_criteria
FOR EACH ROW EXECUTE FUNCTION build_control.validate_exit_criterion_insert();

CREATE TRIGGER gate_exit_coverage_validate_insert
BEFORE INSERT ON build_control.gate_exit_coverage
FOR EACH ROW EXECUTE FUNCTION build_control.validate_coverage_insert();

CREATE CONSTRAINT TRIGGER task_transition_events_require_outbox
AFTER INSERT ON build_control.task_transition_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_event_has_outbox();

DO $append_only$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'program_identities', 'program_versions',
    'gate_identities', 'gate_versions',
    'wave_identities', 'wave_versions',
    'task_identities', 'task_versions', 'task_dependencies',
    'gate_exit_criteria', 'gate_exit_coverage',
    'task_locks', 'task_lock_releases', 'task_evidence_admissions',
    'current_state_invalidations', 'task_transition_events',
    'task_outbox_events'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON build_control.%I '
      || 'FOR EACH STATEMENT EXECUTE FUNCTION build_control.reject_mutation()',
      table_name || '_reject_mutation', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT ON build_control.%I '
      || 'FOR EACH ROW EXECUTE FUNCTION build_control.reject_sensitive_row()',
      table_name || '_reject_sensitive', table_name
    );
  END LOOP;
END;
$append_only$;

REVOKE ALL ON ALL TABLES IN SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM PUBLIC;

GRANT SELECT ON
  build_control.program_identities,
  build_control.program_versions,
  build_control.gate_identities,
  build_control.gate_versions,
  build_control.wave_identities,
  build_control.wave_versions,
  build_control.task_identities,
  build_control.task_versions,
  build_control.task_dependencies,
  build_control.gate_exit_criteria,
  build_control.gate_exit_coverage,
  build_control.task_locks,
  build_control.task_lock_releases,
  build_control.task_evidence_admissions,
  build_control.current_state_invalidations,
  build_control.task_transition_events,
  build_control.task_outbox_events,
  build_control.program_heads,
  build_control.gate_heads,
  build_control.wave_heads,
  build_control.task_heads,
  build_control.gate_exit_coverage_status,
  build_control.eligible_tasks,
  build_control.primary_next
TO veroxa_build_reader, veroxa_build_writer;

GRANT EXECUTE ON FUNCTION build_control.project_eligible_set(text, bigint)
TO veroxa_build_reader, veroxa_build_writer;

ALTER TYPE build_control.program_runtime_status OWNER TO veroxa_build_owner;
ALTER TYPE build_control.gate_runtime_status OWNER TO veroxa_build_owner;
ALTER TYPE build_control.wave_runtime_status OWNER TO veroxa_build_owner;
ALTER TYPE build_control.task_runtime_status OWNER TO veroxa_build_owner;

DO $ownership$
DECLARE
  object_name text;
BEGIN
  FOREACH object_name IN ARRAY ARRAY[
    'program_identities', 'program_versions',
    'gate_identities', 'gate_versions',
    'wave_identities', 'wave_versions',
    'task_identities', 'task_versions', 'task_dependencies',
    'gate_exit_criteria', 'gate_exit_coverage',
    'task_locks', 'task_lock_releases', 'task_evidence_admissions',
    'current_state_invalidations', 'task_transition_events',
    'task_outbox_events'
  ]
  LOOP
    EXECUTE format('ALTER TABLE build_control.%I OWNER TO veroxa_build_owner', object_name);
  END LOOP;
  FOREACH object_name IN ARRAY ARRAY[
    'program_heads', 'gate_heads', 'wave_heads', 'task_heads',
    'gate_exit_coverage_status', 'eligible_tasks', 'primary_next'
  ]
  LOOP
    EXECUTE format('ALTER VIEW build_control.%I OWNER TO veroxa_build_owner', object_name);
  END LOOP;
END;
$ownership$;

ALTER FUNCTION build_control.validate_program_version_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_gate_version_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_wave_identity_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_gate_identity_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_wave_version_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_task_identity_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_task_version_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_dependency_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_exit_criterion_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_coverage_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.activate_wave(text, integer, bigint) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.project_eligible_set(text, bigint) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.close_task_pass_atomic(
  text, integer, text, text, bigint, text, text, text,
  bigint, bigint, bigint, text, text
) OWNER TO veroxa_build_owner;
