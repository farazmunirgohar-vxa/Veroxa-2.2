-- Veroxa 2.2 / Gate 1 / CTRL-002
-- Finite Program-and-DAG control records for PostgreSQL 17.
-- Apply only after CTRL-001 through db/bootstrap/bootstrap_ctrl002.psql
-- in a disposable Build-test database.

DO $guardian_role$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'veroxa_pass_guardian'
  ) THEN
    RAISE EXCEPTION 'unexpected pre-existing veroxa_pass_guardian role'
      USING ERRCODE = '55000';
  END IF;
  CREATE ROLE veroxa_pass_guardian
    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
    NOREPLICATION NOBYPASSRLS;
END;
$guardian_role$;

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
  pass_closeout_id text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (task_id, version),
  CONSTRAINT task_versions_closeout_binding_unique
    UNIQUE (task_id, version, pass_closeout_id),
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
  CONSTRAINT task_versions_pass_closeout_shape CHECK (
    (status = 'passed') = (pass_closeout_id IS NOT NULL)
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

ALTER TABLE build_control.record_versions
  ADD CONSTRAINT record_versions_task_pass_binding_unique
  UNIQUE (record_id, version, record_sha256);

CREATE TABLE build_control.task_pass_authorization_bindings (
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  authorization_semantic_version text NOT NULL,
  authorization_record_sha256 text NOT NULL,
  authorization_payload_sha256 text NOT NULL,
  task_id text NOT NULL,
  candidate_task_version integer NOT NULL,
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  evidence_id text NOT NULL,
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  workflow_run_id bigint NOT NULL,
  workflow_job_id bigint NOT NULL,
  verifier_identity text NOT NULL,
  verifier_decision text NOT NULL,
  verifier_comment_id bigint NOT NULL,
  candidate_sha256 text NOT NULL,
  current_state_record_id text NOT NULL,
  current_state_version integer NOT NULL,
  current_state_semantic_version text NOT NULL,
  current_state_record_sha256 text NOT NULL,
  valid_from timestamptz NOT NULL,
  expires_at timestamptz,
  maximum_closeouts integer NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  binding_sha256 text NOT NULL,
  PRIMARY KEY (authorization_record_id, authorization_version),
  CONSTRAINT task_pass_authorization_bindings_evidence_unique UNIQUE (
    authorization_record_id, authorization_version,
    authorization_semantic_version, binding_sha256
  ),
  CONSTRAINT task_pass_authorization_bindings_exact_unique UNIQUE (
    authorization_record_id, authorization_version,
    authorization_semantic_version, authorization_record_sha256,
    task_id, candidate_task_version, successor_task_id,
    successor_task_version, wave_id, control_epoch, evidence_id,
    source_commit, source_tree, workflow_run_id, workflow_job_id,
    verifier_identity, verifier_decision, verifier_comment_id,
    candidate_sha256, current_state_record_id, current_state_version,
    current_state_semantic_version, current_state_record_sha256,
    binding_sha256
  ),
  CONSTRAINT task_pass_authorization_bindings_record_fk
    FOREIGN KEY (
      authorization_record_id, authorization_version,
      authorization_record_sha256
    )
    REFERENCES build_control.record_versions (
      record_id, version, record_sha256
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_successor_fk
    FOREIGN KEY (successor_task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_candidate_version_fk
    FOREIGN KEY (task_id, candidate_task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_successor_version_fk
    FOREIGN KEY (successor_task_id, successor_task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_wave_epoch_fk
    FOREIGN KEY (wave_id, control_epoch)
    REFERENCES build_control.wave_identities (wave_id, control_epoch)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_current_state_fk
    FOREIGN KEY (
      current_state_record_id, current_state_version,
      current_state_record_sha256
    )
    REFERENCES build_control.record_versions (
      record_id, version, record_sha256
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_authorization_bindings_version_shape CHECK (
    authorization_version > 0
    AND authorization_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
  ),
  CONSTRAINT task_pass_authorization_bindings_hash_shapes CHECK (
    authorization_record_sha256 ~ '^[0-9a-f]{64}$'
    AND authorization_payload_sha256 ~ '^[0-9a-f]{64}$'
    AND binding_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT task_pass_authorization_bindings_scope_shape CHECK (
    control_epoch > 0
    AND task_id <> successor_task_id
    AND candidate_task_version > 0
    AND successor_task_version > 0
    AND workflow_run_id > 0
    AND workflow_job_id > 0
    AND verifier_comment_id > 0
    AND maximum_closeouts = 1
    AND btrim(verifier_identity) <> ''
    AND verifier_decision = 'PASS'
    AND evidence_id ~ '^EVIDENCE-[A-Z0-9-]{3,120}$'
    AND source_commit ~ '^[0-9a-f]{40}$'
    AND source_tree ~ '^[0-9a-f]{40}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$'
    AND current_state_version > 0
    AND current_state_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    AND current_state_record_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT task_pass_authorization_bindings_time_shape CHECK (
    isfinite(valid_from)
    AND (expires_at IS NULL OR (isfinite(expires_at) AND expires_at > valid_from))
    AND isfinite(admitted_at)
  ),
  CONSTRAINT task_pass_authorization_bindings_integrity CHECK (
    binding_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'authorization_record_id', authorization_record_id,
      'authorization_version', authorization_version,
      'authorization_semantic_version', authorization_semantic_version,
      'authorization_record_sha256', authorization_record_sha256,
      'authorization_payload_sha256', authorization_payload_sha256,
      'task_id', task_id,
      'candidate_task_version', candidate_task_version,
      'successor_task_id', successor_task_id,
      'successor_task_version', successor_task_version,
      'wave_id', wave_id,
      'control_epoch', control_epoch,
      'evidence_id', evidence_id,
      'source_commit', source_commit,
      'source_tree', source_tree,
      'workflow_run_id', workflow_run_id,
      'workflow_job_id', workflow_job_id,
      'verifier_identity', verifier_identity,
      'verifier_decision', verifier_decision,
      'verifier_comment_id', verifier_comment_id,
      'candidate_sha256', candidate_sha256,
      'current_state_record_id', current_state_record_id,
      'current_state_version', current_state_version,
      'current_state_semantic_version', current_state_semantic_version,
      'current_state_record_sha256', current_state_record_sha256,
      'valid_from_utc', to_char(
        valid_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ),
      'expires_at_utc', CASE WHEN expires_at IS NULL THEN NULL ELSE to_char(
        expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) END,
      'maximum_closeouts', maximum_closeouts,
      'admitted_at_utc', to_char(
        admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )
    )::text, 'UTF8')), 'hex')
  )
);

CREATE TABLE build_control.task_lock_releases (
  lock_id text PRIMARY KEY,
  task_id text NOT NULL,
  closeout_id text NOT NULL,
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
  closeout_id text NOT NULL UNIQUE,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  authorization_semantic_version text NOT NULL,
  authorization_binding_sha256 text NOT NULL,
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  workflow_run_id bigint NOT NULL,
  workflow_job_id bigint NOT NULL,
  verifier_identity text NOT NULL,
  verifier_decision text NOT NULL,
  verifier_comment_id bigint NOT NULL,
  candidate_sha256 text NOT NULL,
  evidence_sha256 text NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT task_evidence_task_fk
    FOREIGN KEY (task_id, task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_evidence_authorization_fk
    FOREIGN KEY (
      authorization_record_id, authorization_version,
      authorization_semantic_version, authorization_binding_sha256
    )
    REFERENCES build_control.task_pass_authorization_bindings (
      authorization_record_id, authorization_version,
      authorization_semantic_version, binding_sha256
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_evidence_id_format CHECK (evidence_id ~ '^EVIDENCE-[A-Z0-9-]{3,120}$'),
  CONSTRAINT task_evidence_source_hashes CHECK (
    source_commit ~ '^[0-9a-f]{40}$'
    AND source_tree ~ '^[0-9a-f]{40}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$'
    AND evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND authorization_binding_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT task_evidence_numeric_ids_positive CHECK (
    authorization_version > 0
    AND authorization_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    AND workflow_run_id > 0 AND workflow_job_id > 0 AND verifier_comment_id > 0
    AND btrim(verifier_identity) <> ''
    AND verifier_decision = 'PASS'
  ),
  CONSTRAINT task_evidence_identity_unique UNIQUE (
    task_id, task_version, source_commit, source_tree,
    workflow_run_id, workflow_job_id, verifier_comment_id, candidate_sha256
  ),
  CONSTRAINT task_evidence_time_finite CHECK (isfinite(admitted_at)),
  CONSTRAINT task_evidence_integrity CHECK (
    evidence_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'evidence_id', evidence_id,
      'closeout_id', closeout_id,
      'task_id', task_id,
      'task_version', task_version,
      'authorization_record_id', authorization_record_id,
      'authorization_version', authorization_version,
      'authorization_semantic_version', authorization_semantic_version,
      'authorization_binding_sha256', authorization_binding_sha256,
      'source_commit', source_commit,
      'source_tree', source_tree,
      'workflow_run_id', workflow_run_id,
      'workflow_job_id', workflow_job_id,
      'verifier_identity', verifier_identity,
      'verifier_decision', verifier_decision,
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
  closeout_id text NOT NULL UNIQUE,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  current_state_record_id text NOT NULL,
  current_state_version integer NOT NULL,
  current_state_semantic_version text NOT NULL,
  current_state_record_sha256 text NOT NULL,
  reason text NOT NULL,
  invalidated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT current_state_invalidations_record_once UNIQUE (
    current_state_record_id, current_state_version,
    current_state_record_sha256
  ),
  CONSTRAINT current_state_invalidations_task_fk
    FOREIGN KEY (task_id)
    REFERENCES build_control.task_identities (task_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT current_state_invalidations_task_version_fk
    FOREIGN KEY (task_id, task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT current_state_invalidations_record_fk
    FOREIGN KEY (
      current_state_record_id, current_state_version,
      current_state_record_sha256
    )
    REFERENCES build_control.record_versions (
      record_id, version, record_sha256
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT current_state_invalidations_id_format
    CHECK (invalidation_id ~ '^INVALIDATION-[A-Z0-9-]{3,120}$'),
  CONSTRAINT current_state_invalidations_record_shape CHECK (
    current_state_version > 0
    AND current_state_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    AND current_state_record_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT current_state_invalidations_reason_nonempty CHECK (btrim(reason) <> ''),
  CONSTRAINT current_state_invalidations_time_finite CHECK (isfinite(invalidated_at))
);

CREATE TABLE build_control.task_transition_events (
  event_id text PRIMARY KEY,
  closeout_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  contract_version integer NOT NULL,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL,
  successor_eligible_at_closeout boolean NOT NULL,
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
    event_type = 'build.task.passed.successor_projection'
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
      'closeout_id', closeout_id,
      'event_type', event_type,
      'contract_version', contract_version,
      'task_id', task_id,
      'task_version', task_version,
      'successor_task_id', successor_task_id,
      'successor_task_version', successor_task_version,
      'successor_eligible_at_closeout', successor_eligible_at_closeout,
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
  closeout_id text NOT NULL UNIQUE,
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
    topic = 'build_control.task.passed.successor_projection.v1'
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

CREATE TABLE build_control.task_pass_closeouts (
  closeout_id text PRIMARY KEY,
  task_id text NOT NULL,
  candidate_task_version integer NOT NULL,
  passed_task_version integer NOT NULL,
  successor_task_id text NOT NULL,
  successor_task_version integer NOT NULL,
  successor_eligible_at_closeout boolean NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  evidence_id text NOT NULL UNIQUE,
  evidence_sha256 text NOT NULL,
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  workflow_run_id bigint NOT NULL,
  workflow_job_id bigint NOT NULL,
  verifier_identity text NOT NULL,
  verifier_decision text NOT NULL,
  verifier_comment_id bigint NOT NULL,
  candidate_sha256 text NOT NULL,
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  authorization_semantic_version text NOT NULL,
  authorization_record_sha256 text NOT NULL,
  authorization_binding_sha256 text NOT NULL,
  lock_count integer NOT NULL,
  lock_set_sha256 text NOT NULL,
  invalidation_id text NOT NULL UNIQUE,
  current_state_record_id text NOT NULL,
  current_state_version integer NOT NULL,
  current_state_semantic_version text NOT NULL,
  current_state_record_sha256 text NOT NULL,
  event_id text NOT NULL UNIQUE,
  outbox_id text NOT NULL UNIQUE,
  closed_at timestamptz NOT NULL,
  bundle_sha256 text NOT NULL UNIQUE,
  CONSTRAINT task_pass_closeouts_task_versions_adjacent CHECK (
    candidate_task_version > 0
    AND passed_task_version = candidate_task_version + 1
    AND successor_task_version > 0
  ),
  CONSTRAINT task_pass_closeouts_identity_unique
    UNIQUE (task_id, passed_task_version),
  CONSTRAINT task_pass_closeouts_closeout_task_unique
    UNIQUE (closeout_id, task_id),
  CONSTRAINT task_pass_closeouts_authorization_consumed_once
    UNIQUE (authorization_record_id, authorization_version),
  CONSTRAINT task_pass_closeouts_reverse_binding_unique
    UNIQUE (closeout_id, task_id, passed_task_version),
  CONSTRAINT task_pass_closeouts_candidate_fk
    FOREIGN KEY (task_id, candidate_task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_passed_fk
    FOREIGN KEY (task_id, passed_task_version, closeout_id)
    REFERENCES build_control.task_versions (
      task_id, version, pass_closeout_id
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_successor_fk
    FOREIGN KEY (successor_task_id, successor_task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_wave_epoch_fk
    FOREIGN KEY (wave_id, control_epoch)
    REFERENCES build_control.wave_identities (wave_id, control_epoch)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_closeouts_evidence_fk
    FOREIGN KEY (evidence_id)
    REFERENCES build_control.task_evidence_admissions (evidence_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_authorization_fk
    FOREIGN KEY (
      authorization_record_id, authorization_version,
      authorization_semantic_version, authorization_record_sha256,
      task_id, candidate_task_version, successor_task_id,
      successor_task_version, wave_id, control_epoch, evidence_id,
      source_commit, source_tree, workflow_run_id, workflow_job_id,
      verifier_identity, verifier_decision, verifier_comment_id,
      candidate_sha256, current_state_record_id, current_state_version,
      current_state_semantic_version, current_state_record_sha256,
      authorization_binding_sha256
    )
    REFERENCES build_control.task_pass_authorization_bindings (
      authorization_record_id, authorization_version,
      authorization_semantic_version, authorization_record_sha256,
      task_id, candidate_task_version, successor_task_id,
      successor_task_version, wave_id, control_epoch, evidence_id,
      source_commit, source_tree, workflow_run_id, workflow_job_id,
      verifier_identity, verifier_decision, verifier_comment_id,
      candidate_sha256, current_state_record_id, current_state_version,
      current_state_semantic_version, current_state_record_sha256,
      binding_sha256
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT task_pass_closeouts_invalidation_fk
    FOREIGN KEY (invalidation_id)
    REFERENCES build_control.current_state_invalidations (invalidation_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_event_fk
    FOREIGN KEY (event_id)
    REFERENCES build_control.task_transition_events (event_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_outbox_fk
    FOREIGN KEY (outbox_id)
    REFERENCES build_control.task_outbox_events (outbox_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT task_pass_closeouts_id_shape CHECK (
    closeout_id = 'PASS-CLOSEOUT-' || encode(sha256(convert_to(
      task_id || ':' || passed_task_version::text,
      'UTF8'
    )), 'hex')
  ),
  CONSTRAINT task_pass_closeouts_hash_shapes CHECK (
    evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND source_commit ~ '^[0-9a-f]{40}$'
    AND source_tree ~ '^[0-9a-f]{40}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$'
    AND authorization_record_sha256 ~ '^[0-9a-f]{64}$'
    AND authorization_binding_sha256 ~ '^[0-9a-f]{64}$'
    AND lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND current_state_record_sha256 ~ '^[0-9a-f]{64}$'
    AND bundle_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT task_pass_closeouts_positive_values CHECK (
    control_epoch > 0
    AND authorization_version > 0
    AND authorization_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    AND current_state_version > 0
    AND current_state_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    AND workflow_run_id > 0
    AND workflow_job_id > 0
    AND verifier_comment_id > 0
    AND btrim(verifier_identity) <> ''
    AND verifier_decision = 'PASS'
    AND lock_count > 0
  ),
  CONSTRAINT task_pass_closeouts_time_finite CHECK (isfinite(closed_at)),
  CONSTRAINT task_pass_closeouts_bundle_integrity CHECK (
    bundle_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'closeout_id', closeout_id,
      'task_id', task_id,
      'candidate_task_version', candidate_task_version,
      'passed_task_version', passed_task_version,
      'successor_task_id', successor_task_id,
      'successor_task_version', successor_task_version,
      'successor_eligible_at_closeout', successor_eligible_at_closeout,
      'wave_id', wave_id,
      'control_epoch', control_epoch,
      'evidence_id', evidence_id,
      'evidence_sha256', evidence_sha256,
      'source_commit', source_commit,
      'source_tree', source_tree,
      'workflow_run_id', workflow_run_id,
      'workflow_job_id', workflow_job_id,
      'verifier_identity', verifier_identity,
      'verifier_decision', verifier_decision,
      'verifier_comment_id', verifier_comment_id,
      'candidate_sha256', candidate_sha256,
      'authorization_record_id', authorization_record_id,
      'authorization_version', authorization_version,
      'authorization_semantic_version', authorization_semantic_version,
      'authorization_record_sha256', authorization_record_sha256,
      'authorization_binding_sha256', authorization_binding_sha256,
      'lock_count', lock_count,
      'lock_set_sha256', lock_set_sha256,
      'invalidation_id', invalidation_id,
      'current_state_record_id', current_state_record_id,
      'current_state_version', current_state_version,
      'current_state_semantic_version', current_state_semantic_version,
      'current_state_record_sha256', current_state_record_sha256,
      'event_id', event_id,
      'outbox_id', outbox_id,
      'closed_at_utc', to_char(
        closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )
    )::text, 'UTF8')), 'hex')
  )
);

ALTER TABLE build_control.task_versions
  ADD CONSTRAINT task_versions_pass_closeout_fk
  FOREIGN KEY (pass_closeout_id, task_id, version)
  REFERENCES build_control.task_pass_closeouts (
    closeout_id, task_id, passed_task_version
  )
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE build_control.task_lock_releases
  ADD CONSTRAINT task_lock_releases_closeout_fk
  FOREIGN KEY (closeout_id, task_id)
  REFERENCES build_control.task_pass_closeouts (closeout_id, task_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE build_control.task_evidence_admissions
  ADD CONSTRAINT task_evidence_closeout_fk
  FOREIGN KEY (closeout_id)
  REFERENCES build_control.task_pass_closeouts (closeout_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE build_control.current_state_invalidations
  ADD CONSTRAINT current_state_invalidations_closeout_fk
  FOREIGN KEY (closeout_id)
  REFERENCES build_control.task_pass_closeouts (closeout_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE build_control.task_transition_events
  ADD CONSTRAINT task_transition_events_closeout_fk
  FOREIGN KEY (closeout_id)
  REFERENCES build_control.task_pass_closeouts (closeout_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE build_control.task_outbox_events
  ADD CONSTRAINT task_outbox_events_closeout_fk
  FOREIGN KEY (closeout_id)
  REFERENCES build_control.task_pass_closeouts (closeout_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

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

CREATE FUNCTION build_control.task_lock_manifest(p_task_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'lock_id', lock.lock_id,
        'lock_key', lock.lock_key,
        'acquired_at_utc', to_char(
          lock.acquired_at AT TIME ZONE 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        )
      ) ORDER BY lock.lock_id
    ),
    '[]'::jsonb
  )
  FROM build_control.task_locks AS lock
  WHERE lock.task_id = p_task_id;
$function$;

CREATE FUNCTION build_control.admit_task_pass_authorization(
  p_authorization_record_id text,
  p_authorization_version integer,
  p_authorization_semantic_version text,
  p_expected_authorization_record_sha256 text,
  p_task_id text,
  p_candidate_task_version integer,
  p_successor_task_id text,
  p_successor_task_version integer,
  p_wave_id text,
  p_control_epoch bigint,
  p_evidence_id text,
  p_source_commit text,
  p_source_tree text,
  p_workflow_run_id bigint,
  p_workflow_job_id bigint,
  p_verifier_identity text,
  p_verifier_decision text,
  p_verifier_comment_id bigint,
  p_candidate_sha256 text,
  p_current_state_record_id text,
  p_current_state_version integer,
  p_current_state_semantic_version text,
  p_current_state_record_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  authorization_row build_control.record_versions;
  wave_program_id text;
  lock_identity text;
  admitted_at_value timestamptz;
  valid_from_value timestamptz;
  expires_at_value timestamptz;
  maximum_closeouts_value integer;
  calculated_payload_sha256 text;
  calculated_record_sha256 text;
  binding_sha256_value text;
BEGIN
  IF p_authorization_record_id IS NULL OR p_current_state_record_id IS NULL
    OR p_task_id IS NULL OR p_successor_task_id IS NULL OR p_wave_id IS NULL
  THEN
    RAISE EXCEPTION 'authorization cannot be admitted for incomplete task PASS scope'
      USING ERRCODE = '22023';
  END IF;
  SELECT program_id INTO wave_program_id
  FROM build_control.wave_identities
  WHERE wave_id = p_wave_id AND control_epoch = p_control_epoch;
  IF wave_program_id IS NULL THEN
    RAISE EXCEPTION 'authorization cannot be admitted for exact task PASS scope'
      USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wave_program_id, 0));
  FOR lock_identity IN
    SELECT identity
    FROM unnest(ARRAY[
      p_authorization_record_id, p_current_state_record_id,
      p_task_id, p_successor_task_id
    ]) AS locked(identity)
    ORDER BY identity
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(lock_identity, 0));
  END LOOP;
  SELECT * INTO authorization_row
  FROM build_control.record_versions
  WHERE record_id = p_authorization_record_id
    AND version = p_authorization_version;

  calculated_payload_sha256 := encode(sha256(convert_to(
    authorization_row.payload::text, 'UTF8'
  )), 'hex');
  calculated_record_sha256 := encode(sha256(convert_to(jsonb_build_object(
    'record_id', authorization_row.record_id,
    'version', authorization_row.version,
    'record_kind', authorization_row.record_kind::text,
    'owner_id', authorization_row.owner_id,
    'status', authorization_row.status::text,
    'recorded_at_utc', to_char(
      authorization_row.recorded_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ),
    'effective_at_utc', to_char(
      authorization_row.effective_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ),
    'supersedes_version', authorization_row.supersedes_version,
    'supersession_reason', authorization_row.supersession_reason,
    'payload_sha256', authorization_row.payload_sha256,
    'previous_record_sha256', authorization_row.previous_record_sha256
  )::text, 'UTF8')), 'hex');

  IF authorization_row.record_id IS NULL
    OR p_authorization_semantic_version
      !~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    OR p_expected_authorization_record_sha256 !~ '^[0-9a-f]{64}$'
    OR p_candidate_task_version <= 0
    OR p_successor_task_version <= 0
    OR p_evidence_id !~ '^EVIDENCE-[A-Z0-9-]{3,120}$'
    OR p_source_commit !~ '^[0-9a-f]{40}$'
    OR p_source_tree !~ '^[0-9a-f]{40}$'
    OR p_workflow_run_id <= 0
    OR p_workflow_job_id <= 0
    OR btrim(p_verifier_identity) = ''
    OR p_verifier_decision <> 'PASS'
    OR p_verifier_comment_id <= 0
    OR p_candidate_sha256 !~ '^[0-9a-f]{64}$'
    OR p_current_state_version <= 0
    OR p_current_state_semantic_version
      !~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    OR p_current_state_record_sha256 !~ '^[0-9a-f]{64}$'
    OR authorization_row.record_sha256
      <> p_expected_authorization_record_sha256
    OR authorization_row.payload_sha256 <> calculated_payload_sha256
    OR authorization_row.record_sha256 <> calculated_record_sha256
    OR authorization_row.record_kind <> 'authorization'
    OR authorization_row.status <> 'active'
    OR EXISTS (
      SELECT 1 FROM build_control.record_versions AS later
      WHERE later.record_id = authorization_row.record_id
        AND later.version > authorization_row.version
    )
    OR authorization_row.payload -> 'allowed_actions'
      @> '["close_task_pass_atomic"]'::jsonb IS NOT TRUE
    OR authorization_row.payload -> 'conditions' ->> 'task_id'
      IS DISTINCT FROM p_task_id
    OR authorization_row.payload -> 'conditions' ->> 'successor_task_id'
      IS DISTINCT FROM p_successor_task_id
    OR authorization_row.payload -> 'conditions' ->> 'wave_id'
      IS DISTINCT FROM p_wave_id
    OR authorization_row.payload -> 'conditions' ->> 'control_epoch'
      IS DISTINCT FROM p_control_epoch::text
    OR authorization_row.payload -> 'limits' ->> 'atomic_closeouts'
      !~ '^[1-9][0-9]*$'
    OR authorization_row.payload ->> 'valid_from'
      !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$'
    OR (
      authorization_row.payload ? 'expires_at'
      AND authorization_row.payload -> 'expires_at' <> 'null'::jsonb
      AND authorization_row.payload ->> 'expires_at'
        !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$'
    )
    OR (authorization_row.payload ? 'revoked_at'
      AND authorization_row.payload -> 'revoked_at' <> 'null'::jsonb)
    OR NOT EXISTS (
      SELECT 1
      FROM build_control.task_identities AS task
      JOIN build_control.task_identities AS successor
        ON successor.task_id = p_successor_task_id
      WHERE task.task_id = p_task_id
        AND task.wave_id = p_wave_id
        AND task.control_epoch = p_control_epoch
        AND successor.wave_id = p_wave_id
        AND successor.control_epoch = p_control_epoch
    )
    OR NOT EXISTS (
      SELECT 1 FROM build_control.task_dependencies
      WHERE task_id = p_successor_task_id
        AND depends_on_task_id = p_task_id
    )
    OR NOT EXISTS (
      SELECT 1 FROM build_control.task_versions AS candidate
      WHERE candidate.task_id = p_task_id
        AND candidate.version = p_candidate_task_version
        AND candidate.status = 'verified_candidate'
    )
    OR NOT EXISTS (
      SELECT 1 FROM build_control.task_versions AS successor
      WHERE successor.task_id = p_successor_task_id
        AND successor.version = p_successor_task_version
        AND successor.status = 'planned'
    )
    OR build_control.current_state_record_is_exact(
      p_current_state_record_id,
      p_current_state_version,
      p_current_state_record_sha256,
      true
    ) IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION 'authorization cannot be admitted for exact task PASS scope'
      USING ERRCODE = '42501';
  END IF;

  valid_from_value := (authorization_row.payload ->> 'valid_from')::timestamptz;
  IF authorization_row.payload ? 'expires_at'
    AND authorization_row.payload -> 'expires_at' <> 'null'::jsonb
  THEN
    expires_at_value := (authorization_row.payload ->> 'expires_at')::timestamptz;
  END IF;
  maximum_closeouts_value := (
    authorization_row.payload -> 'limits' ->> 'atomic_closeouts'
  )::integer;
  IF maximum_closeouts_value <> 1 THEN
    RAISE EXCEPTION 'task PASS authorization must admit exactly one closeout'
      USING ERRCODE = '42501';
  END IF;
  admitted_at_value := clock_timestamp();
  IF authorization_row.effective_at > admitted_at_value
    OR valid_from_value > admitted_at_value
    OR (expires_at_value IS NOT NULL AND expires_at_value <= admitted_at_value)
  THEN
    RAISE EXCEPTION 'task PASS authorization is not effective at admission time'
      USING ERRCODE = '42501';
  END IF;
  binding_sha256_value := encode(sha256(convert_to(jsonb_build_object(
    'authorization_record_id', p_authorization_record_id,
    'authorization_version', p_authorization_version,
    'authorization_semantic_version', p_authorization_semantic_version,
    'authorization_record_sha256', authorization_row.record_sha256,
    'authorization_payload_sha256', authorization_row.payload_sha256,
    'task_id', p_task_id,
    'candidate_task_version', p_candidate_task_version,
    'successor_task_id', p_successor_task_id,
    'successor_task_version', p_successor_task_version,
    'wave_id', p_wave_id,
    'control_epoch', p_control_epoch,
    'evidence_id', p_evidence_id,
    'source_commit', p_source_commit,
    'source_tree', p_source_tree,
    'workflow_run_id', p_workflow_run_id,
    'workflow_job_id', p_workflow_job_id,
    'verifier_identity', p_verifier_identity,
    'verifier_decision', p_verifier_decision,
    'verifier_comment_id', p_verifier_comment_id,
    'candidate_sha256', p_candidate_sha256,
    'current_state_record_id', p_current_state_record_id,
    'current_state_version', p_current_state_version,
    'current_state_semantic_version', p_current_state_semantic_version,
    'current_state_record_sha256', p_current_state_record_sha256,
    'valid_from_utc', to_char(
      valid_from_value AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ),
    'expires_at_utc', CASE WHEN expires_at_value IS NULL THEN NULL ELSE to_char(
      expires_at_value AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ) END,
    'maximum_closeouts', maximum_closeouts_value,
    'admitted_at_utc', to_char(
      admitted_at_value AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
  )::text, 'UTF8')), 'hex');

  INSERT INTO build_control.task_pass_authorization_bindings (
    authorization_record_id, authorization_version,
    authorization_semantic_version, authorization_record_sha256,
    authorization_payload_sha256, task_id, candidate_task_version,
    successor_task_id, successor_task_version, wave_id, control_epoch,
    evidence_id, source_commit, source_tree, workflow_run_id,
    workflow_job_id, verifier_identity, verifier_decision,
    verifier_comment_id, candidate_sha256, current_state_record_id,
    current_state_version, current_state_semantic_version,
    current_state_record_sha256, valid_from, expires_at,
    maximum_closeouts, admitted_at, binding_sha256
  ) VALUES (
    p_authorization_record_id, p_authorization_version,
    p_authorization_semantic_version, authorization_row.record_sha256,
    authorization_row.payload_sha256, p_task_id, p_candidate_task_version,
    p_successor_task_id, p_successor_task_version, p_wave_id,
    p_control_epoch, p_evidence_id, p_source_commit, p_source_tree,
    p_workflow_run_id, p_workflow_job_id, p_verifier_identity,
    p_verifier_decision, p_verifier_comment_id, p_candidate_sha256,
    p_current_state_record_id, p_current_state_version,
    p_current_state_semantic_version, p_current_state_record_sha256,
    valid_from_value, expires_at_value, maximum_closeouts_value,
    admitted_at_value, binding_sha256_value
  );
  RETURN binding_sha256_value;
END;
$function$;

CREATE FUNCTION build_control.authorization_allows_task_pass(
  p_authorization_record_id text,
  p_authorization_version integer,
  p_authorization_semantic_version text,
  p_authorization_binding_sha256 text,
  p_task_id text,
  p_successor_task_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_action_at timestamptz,
  p_require_current_head boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM build_control.task_pass_authorization_bindings AS binding
    JOIN build_control.record_versions AS authorization_row
      ON authorization_row.record_id = binding.authorization_record_id
      AND authorization_row.version = binding.authorization_version
      AND authorization_row.record_sha256 = binding.authorization_record_sha256
    WHERE binding.authorization_record_id = p_authorization_record_id
      AND binding.authorization_version = p_authorization_version
      AND binding.authorization_semantic_version
        = p_authorization_semantic_version
      AND binding.binding_sha256 = p_authorization_binding_sha256
      AND binding.task_id = p_task_id
      AND binding.successor_task_id = p_successor_task_id
      AND binding.wave_id = p_wave_id
      AND binding.control_epoch = p_control_epoch
      AND binding.valid_from <= p_action_at
      AND (binding.expires_at IS NULL OR binding.expires_at > p_action_at)
      AND authorization_row.record_kind = 'authorization'
      AND authorization_row.status = 'active'
      AND authorization_row.effective_at <= p_action_at
      AND authorization_row.payload_sha256 = binding.authorization_payload_sha256
      AND authorization_row.payload_sha256 = encode(sha256(convert_to(
        authorization_row.payload::text, 'UTF8'
      )), 'hex')
      AND authorization_row.record_sha256 = encode(sha256(convert_to(
        jsonb_build_object(
          'record_id', authorization_row.record_id,
          'version', authorization_row.version,
          'record_kind', authorization_row.record_kind::text,
          'owner_id', authorization_row.owner_id,
          'status', authorization_row.status::text,
          'recorded_at_utc', to_char(
            authorization_row.recorded_at AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'effective_at_utc', to_char(
            authorization_row.effective_at AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'supersedes_version', authorization_row.supersedes_version,
          'supersession_reason', authorization_row.supersession_reason,
          'payload_sha256', authorization_row.payload_sha256,
          'previous_record_sha256', authorization_row.previous_record_sha256
        )::text, 'UTF8'
      )), 'hex')
      AND authorization_row.payload -> 'allowed_actions'
        @> '["close_task_pass_atomic"]'::jsonb
      AND authorization_row.payload -> 'conditions' ->> 'task_id' = p_task_id
      AND authorization_row.payload -> 'conditions' ->> 'successor_task_id'
        = p_successor_task_id
      AND authorization_row.payload -> 'conditions' ->> 'wave_id' = p_wave_id
      AND authorization_row.payload -> 'conditions' ->> 'control_epoch'
        = p_control_epoch::text
      AND (
        SELECT count(*)
        FROM build_control.task_pass_closeouts AS closeout
        WHERE closeout.authorization_record_id = binding.authorization_record_id
          AND closeout.authorization_version = binding.authorization_version
      ) <= binding.maximum_closeouts
      AND (
        NOT p_require_current_head
        OR (
          NOT EXISTS (
            SELECT 1 FROM build_control.record_versions AS later
            WHERE later.record_id = authorization_row.record_id
              AND later.version > authorization_row.version
          )
          AND (
            SELECT count(*)
            FROM build_control.task_pass_closeouts AS closeout
            WHERE closeout.authorization_record_id
              = binding.authorization_record_id
              AND closeout.authorization_version = binding.authorization_version
          ) < binding.maximum_closeouts
        )
      )
  );
$function$;

CREATE FUNCTION build_control.current_state_record_is_exact(
  p_record_id text,
  p_version integer,
  p_record_sha256 text,
  p_require_current_head boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM build_control.record_versions AS state
    WHERE state.record_id = p_record_id
      AND state.version = p_version
      AND state.record_sha256 = p_record_sha256
      AND state.record_kind = 'current_state'
      AND state.status IN ('verified', 'partial', 'unavailable', 'conflicting')
      AND state.payload_sha256 = encode(sha256(convert_to(
        state.payload::text, 'UTF8'
      )), 'hex')
      AND state.record_sha256 = encode(sha256(convert_to(
        jsonb_build_object(
          'record_id', state.record_id,
          'version', state.version,
          'record_kind', state.record_kind::text,
          'owner_id', state.owner_id,
          'status', state.status::text,
          'recorded_at_utc', to_char(
            state.recorded_at AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'effective_at_utc', to_char(
            state.effective_at AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'supersedes_version', state.supersedes_version,
          'supersession_reason', state.supersession_reason,
          'payload_sha256', state.payload_sha256,
          'previous_record_sha256', state.previous_record_sha256
        )::text, 'UTF8'
      )), 'hex')
      AND (
        NOT p_require_current_head
        OR (
          NOT EXISTS (
            SELECT 1 FROM build_control.record_versions AS later
            WHERE later.record_id = state.record_id
              AND later.version > state.version
          )
          AND NOT EXISTS (
            SELECT 1
            FROM build_control.current_state_invalidations AS invalidation
            WHERE invalidation.current_state_record_id = state.record_id
              AND invalidation.current_state_version = state.version
              AND invalidation.current_state_record_sha256 = state.record_sha256
          )
        )
      )
  );
$function$;

CREATE FUNCTION build_control.task_pass_bundle_is_complete(
  p_task_id text,
  p_passed_task_version integer
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  closeout build_control.task_pass_closeouts;
  lock_manifest jsonb;
BEGIN
  SELECT * INTO closeout
  FROM build_control.task_pass_closeouts
  WHERE task_id = p_task_id
    AND passed_task_version = p_passed_task_version;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  lock_manifest := build_control.task_lock_manifest(closeout.task_id);

  RETURN
    jsonb_array_length(lock_manifest) = closeout.lock_count
    AND encode(sha256(convert_to(lock_manifest::text, 'UTF8')), 'hex')
      = closeout.lock_set_sha256
    AND build_control.authorization_allows_task_pass(
      closeout.authorization_record_id,
      closeout.authorization_version,
      closeout.authorization_semantic_version,
      closeout.authorization_binding_sha256,
      closeout.task_id,
      closeout.successor_task_id,
      closeout.wave_id,
      closeout.control_epoch,
      closeout.closed_at,
      false
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_versions AS candidate
      WHERE candidate.task_id = closeout.task_id
        AND candidate.version = closeout.candidate_task_version
        AND candidate.status = 'verified_candidate'
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_versions AS passed
      WHERE passed.task_id = closeout.task_id
        AND passed.version = closeout.passed_task_version
        AND passed.status = 'passed'
        AND passed.pass_closeout_id = closeout.closeout_id
        AND passed.supersedes_version = closeout.candidate_task_version
        AND passed.supersession_reason
          = 'Exact evidence and complete canonical closeout committed atomically'
        AND passed.recorded_at = closeout.closed_at
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_versions AS successor
      WHERE successor.task_id = closeout.successor_task_id
        AND successor.version = closeout.successor_task_version
        AND successor.status = 'planned'
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_identities AS task_identity
      JOIN build_control.task_identities AS successor_identity
        ON successor_identity.task_id = closeout.successor_task_id
      WHERE task_identity.task_id = closeout.task_id
        AND task_identity.wave_id = closeout.wave_id
        AND task_identity.control_epoch = closeout.control_epoch
        AND successor_identity.wave_id = closeout.wave_id
        AND successor_identity.control_epoch = closeout.control_epoch
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_dependencies AS dependency
      WHERE dependency.task_id = closeout.successor_task_id
        AND dependency.depends_on_task_id = closeout.task_id
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_evidence_admissions AS evidence
      WHERE evidence.evidence_id = closeout.evidence_id
        AND evidence.closeout_id = closeout.closeout_id
        AND evidence.task_id = closeout.task_id
        AND evidence.task_version = closeout.candidate_task_version
        AND evidence.authorization_record_id = closeout.authorization_record_id
        AND evidence.authorization_version = closeout.authorization_version
        AND evidence.authorization_semantic_version
          = closeout.authorization_semantic_version
        AND evidence.authorization_binding_sha256
          = closeout.authorization_binding_sha256
        AND evidence.source_commit = closeout.source_commit
        AND evidence.source_tree = closeout.source_tree
        AND evidence.workflow_run_id = closeout.workflow_run_id
        AND evidence.workflow_job_id = closeout.workflow_job_id
        AND evidence.verifier_identity = closeout.verifier_identity
        AND evidence.verifier_decision = closeout.verifier_decision
        AND evidence.verifier_comment_id = closeout.verifier_comment_id
        AND evidence.candidate_sha256 = closeout.candidate_sha256
        AND evidence.evidence_sha256 = closeout.evidence_sha256
        AND evidence.admitted_at = closeout.closed_at
    )
    AND NOT EXISTS (
      SELECT 1
      FROM build_control.task_locks AS lock
      LEFT JOIN build_control.task_lock_releases AS release
        ON release.lock_id = lock.lock_id
      WHERE lock.task_id = closeout.task_id
        AND (
          release.lock_id IS NULL
          OR release.task_id <> closeout.task_id
          OR release.closeout_id <> closeout.closeout_id
          OR release.released_at <> closeout.closed_at
          OR release.release_reason <> 'Atomic task PASS'
        )
    )
    AND (
      SELECT count(*)
      FROM build_control.task_lock_releases AS release
      WHERE release.task_id = closeout.task_id
        AND release.closeout_id = closeout.closeout_id
        AND release.released_at = closeout.closed_at
        AND release.release_reason = 'Atomic task PASS'
    ) = closeout.lock_count
    AND EXISTS (
      SELECT 1
      FROM build_control.current_state_invalidations AS invalidation
      WHERE invalidation.invalidation_id = closeout.invalidation_id
        AND invalidation.closeout_id = closeout.closeout_id
        AND invalidation.task_id = closeout.task_id
        AND invalidation.task_version = closeout.passed_task_version
        AND invalidation.current_state_record_id
          = closeout.current_state_record_id
        AND invalidation.current_state_version = closeout.current_state_version
        AND invalidation.current_state_semantic_version
          = closeout.current_state_semantic_version
        AND invalidation.current_state_record_sha256
          = closeout.current_state_record_sha256
        AND invalidation.reason
          = 'Canonical task PASS invalidated exact Current State'
        AND invalidation.invalidated_at = closeout.closed_at
    )
    AND build_control.current_state_record_is_exact(
      closeout.current_state_record_id,
      closeout.current_state_version,
      closeout.current_state_record_sha256,
      false
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_transition_events AS event
      WHERE event.event_id = closeout.event_id
        AND event.closeout_id = closeout.closeout_id
        AND event.task_id = closeout.task_id
        AND event.task_version = closeout.passed_task_version
        AND event.successor_task_id = closeout.successor_task_id
        AND event.successor_task_version = closeout.successor_task_version
        AND event.successor_eligible_at_closeout
          = closeout.successor_eligible_at_closeout
        AND event.event_type = 'build.task.passed.successor_projection'
        AND event.contract_version = 1
        AND event.wave_id = closeout.wave_id
        AND event.control_epoch = closeout.control_epoch
        AND event.evidence_id = closeout.evidence_id
        AND event.occurred_at = closeout.closed_at
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_outbox_events AS outbox
      WHERE outbox.outbox_id = closeout.outbox_id
        AND outbox.closeout_id = closeout.closeout_id
        AND outbox.event_id = closeout.event_id
        AND outbox.topic = 'build_control.task.passed.successor_projection.v1'
        AND outbox.contract_version = 1
        AND outbox.created_at = closeout.closed_at
        AND outbox.available_at = closeout.closed_at
        AND outbox.delivery_state = 'pending'
    );
END;
$function$;

-- Return the exact successor-eligibility projection at one database timestamp.
-- The optional assumed dependency is used only by the guardian to calculate
-- the prospective result of the PASS row that the same transaction is about
-- to seal.  Authoritative eligibility never calls this assumption path.
CREATE FUNCTION build_control.successor_is_eligible_at(
  p_successor_task_id text,
  p_successor_task_version integer,
  p_wave_id text,
  p_control_epoch bigint,
  p_as_of timestamptz,
  p_assume_satisfied_task_id text
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
BEGIN
  IF p_successor_task_id IS NULL
    OR p_successor_task_version IS NULL
    OR p_successor_task_version <= 0
    OR p_wave_id IS NULL
    OR p_control_epoch IS NULL
    OR p_control_epoch <= 0
    OR p_as_of IS NULL
    OR NOT isfinite(p_as_of)
  THEN
    RETURN false;
  END IF;

  IF p_assume_satisfied_task_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM build_control.task_dependencies AS dependency
      WHERE dependency.task_id = p_successor_task_id
        AND dependency.depends_on_task_id = p_assume_satisfied_task_id
    )
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
      SELECT 1
      FROM build_control.task_identities AS identity
      JOIN build_control.task_heads AS head
        ON head.task_id = identity.task_id
      JOIN build_control.wave_identities AS wave_identity
        ON wave_identity.wave_id = identity.wave_id
        AND wave_identity.control_epoch = identity.control_epoch
      JOIN build_control.wave_heads AS wave_head
        ON wave_head.wave_id = wave_identity.wave_id
      WHERE identity.task_id = p_successor_task_id
        AND identity.wave_id = p_wave_id
        AND identity.control_epoch = p_control_epoch
        AND identity.eligible_after <= p_as_of
        AND head.version = p_successor_task_version
        AND head.status = 'planned'
        AND wave_head.status = 'active'
        AND wave_head.frozen
    )
    AND EXISTS (
      SELECT 1
      FROM build_control.task_dependencies AS dependency
      WHERE dependency.task_id = p_successor_task_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM build_control.task_dependencies AS dependency
      LEFT JOIN build_control.task_heads AS predecessor
        ON predecessor.task_id = dependency.depends_on_task_id
      WHERE dependency.task_id = p_successor_task_id
        AND dependency.depends_on_task_id
          IS DISTINCT FROM p_assume_satisfied_task_id
        AND (
          predecessor.task_id IS NULL
          OR predecessor.status <> 'passed'
          OR build_control.task_pass_bundle_is_complete(
            predecessor.task_id, predecessor.version
          ) IS DISTINCT FROM true
        )
    );
END;
$function$;

CREATE FUNCTION build_control.ensure_task_pass_bundle_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  bundle_task_id text;
  bundle_passed_version integer;
BEGIN
  IF TG_TABLE_NAME = 'task_versions' THEN
    IF NEW.status <> 'passed' THEN
      RETURN NULL;
    END IF;
    bundle_task_id := NEW.task_id;
    bundle_passed_version := NEW.version;
  ELSE
    SELECT closeout.task_id, closeout.passed_task_version
      INTO bundle_task_id, bundle_passed_version
    FROM build_control.task_pass_closeouts AS closeout
    WHERE closeout.closeout_id = NEW.closeout_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION '% row is outside a canonical task PASS closeout', TG_TABLE_NAME
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF build_control.task_pass_bundle_is_complete(
    bundle_task_id, bundle_passed_version
  ) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'task % version % lacks a complete canonical atomic PASS bundle',
      bundle_task_id, bundle_passed_version USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$function$;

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
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.task_id, 0));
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
    IF NEW.status = 'passed' AND current_user <> 'veroxa_pass_guardian' THEN
      RAISE EXCEPTION 'only the guarded atomic closeout capability may insert PASS'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'passed' AND NOT EXISTS (
      SELECT 1 FROM build_control.task_pass_closeouts AS closeout
      WHERE closeout.task_id = NEW.task_id
        AND closeout.candidate_task_version = prior.version
        AND closeout.passed_task_version = NEW.version
        AND closeout.closeout_id = NEW.pass_closeout_id
    ) THEN
      RAISE EXCEPTION
        'task % cannot pass outside its canonical atomic closeout', NEW.task_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_task_lock_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  -- Serialize late-lock checks with task version appends and the closeout's
  -- canonical lock-manifest seal. A concurrent insert cannot pass this check
  -- before PASS and commit after the sealed bundle.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.task_id, 0));
  IF EXISTS (
    SELECT 1
    FROM build_control.task_versions AS version
    WHERE version.task_id = NEW.task_id
      AND version.status = 'passed'
  ) THEN
    RAISE EXCEPTION 'terminal passed task % cannot acquire a later lock', NEW.task_id
      USING ERRCODE = '23514';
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
SET row_security = off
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
SET row_security = off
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
  IF EXISTS (
    SELECT 1
    FROM build_control.task_identities AS identity
    JOIN build_control.task_heads AS head ON head.task_id = identity.task_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.status = 'passed'
      AND build_control.task_pass_bundle_is_complete(
        head.task_id, head.version
      ) IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION
      'active wave % epoch % contains a malformed or incomplete PASS head',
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
        AND (
          predecessor.task_id IS NULL
          OR predecessor.status <> 'passed'
          OR build_control.task_pass_bundle_is_complete(
            predecessor.task_id, predecessor.version
          ) IS DISTINCT FROM true
        )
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
  p_expected_successor_task_version integer,
  p_wave_id text,
  p_control_epoch bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_authorization_semantic_version text,
  p_expected_authorization_record_sha256 text,
  p_evidence_id text,
  p_source_commit text,
  p_source_tree text,
  p_workflow_run_id bigint,
  p_workflow_job_id bigint,
  p_verifier_identity text,
  p_verifier_comment_id bigint,
  p_candidate_sha256 text,
  p_current_state_record_id text,
  p_current_state_version integer,
  p_current_state_semantic_version text,
  p_current_state_record_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  wave_identity build_control.wave_identities;
  task_identity build_control.task_identities;
  task_head build_control.task_versions;
  successor_identity build_control.task_identities;
  successor_head build_control.task_versions;
  authorization_binding build_control.task_pass_authorization_bindings;
  admitted_at timestamptz;
  closeout_id_value text;
  invalidation_id_value text;
  outbox_id_value text;
  lock_manifest jsonb;
  lock_count_value integer;
  lock_set_sha text;
  evidence_sha text;
  event_id_value text;
  event_sha text;
  bundle_sha text;
  successor_eligible_value boolean;
  actual_successor_eligible boolean;
  existing_closeout build_control.task_pass_closeouts;
  lock_identity text;
BEGIN
  IF p_task_id IS NULL OR p_successor_task_id IS NULL OR p_wave_id IS NULL
    OR p_authorization_record_id IS NULL
    OR p_authorization_semantic_version
      !~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    OR p_expected_authorization_record_sha256 !~ '^[0-9a-f]{64}$'
    OR p_evidence_id !~ '^EVIDENCE-[A-Z0-9-]{3,120}$'
    OR p_source_commit !~ '^[0-9a-f]{40}$'
    OR p_source_tree !~ '^[0-9a-f]{40}$'
    OR p_candidate_sha256 !~ '^[0-9a-f]{64}$'
    OR btrim(p_verifier_identity) = ''
    OR p_current_state_record_id IS NULL
    OR p_current_state_semantic_version
      !~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    OR p_current_state_record_sha256 !~ '^[0-9a-f]{64}$'
    OR p_expected_task_version <= 0
    OR p_expected_successor_task_version <= 0
    OR p_control_epoch <= 0
    OR p_authorization_version <= 0
    OR p_current_state_version <= 0
    OR p_workflow_run_id <= 0 OR p_workflow_job_id <= 0
    OR p_verifier_comment_id <= 0
  THEN
    RAISE EXCEPTION 'invalid or incomplete canonical task PASS identity'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO wave_identity
  FROM build_control.wave_identities
  WHERE wave_id = p_wave_id AND control_epoch = p_control_epoch;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'stale or missing wave % epoch %', p_wave_id, p_control_epoch
      USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wave_identity.program_id, 0));
  FOR lock_identity IN
    SELECT identity
    FROM unnest(ARRAY[
      p_authorization_record_id, p_current_state_record_id,
      p_task_id, p_successor_task_id
    ]) AS locked(identity)
    ORDER BY identity
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(lock_identity, 0));
  END LOOP;

  SELECT * INTO task_head
  FROM build_control.task_versions
  WHERE task_id = p_task_id
  ORDER BY version DESC
  LIMIT 1;
  IF task_head.task_id IS NULL THEN
    RAISE EXCEPTION 'task % lacks a current task version', p_task_id
      USING ERRCODE = '23514';
  END IF;

  IF task_head.status = 'passed' THEN
    SELECT * INTO existing_closeout
    FROM build_control.task_pass_closeouts
    WHERE task_id = p_task_id
      AND passed_task_version = task_head.version;
    IF existing_closeout.closeout_id IS NULL
      OR task_head.version IS DISTINCT FROM p_expected_task_version + 1
      OR task_head.pass_closeout_id IS DISTINCT FROM existing_closeout.closeout_id
      OR existing_closeout.candidate_task_version
        IS DISTINCT FROM p_expected_task_version
      OR existing_closeout.successor_task_id
        IS DISTINCT FROM p_successor_task_id
      OR existing_closeout.successor_task_version
        IS DISTINCT FROM p_expected_successor_task_version
      OR existing_closeout.wave_id IS DISTINCT FROM p_wave_id
      OR existing_closeout.control_epoch IS DISTINCT FROM p_control_epoch
      OR existing_closeout.authorization_record_id
        IS DISTINCT FROM p_authorization_record_id
      OR existing_closeout.authorization_version
        IS DISTINCT FROM p_authorization_version
      OR existing_closeout.authorization_semantic_version
        IS DISTINCT FROM p_authorization_semantic_version
      OR existing_closeout.authorization_record_sha256
        IS DISTINCT FROM p_expected_authorization_record_sha256
      OR existing_closeout.evidence_id IS DISTINCT FROM p_evidence_id
      OR existing_closeout.source_commit IS DISTINCT FROM p_source_commit
      OR existing_closeout.source_tree IS DISTINCT FROM p_source_tree
      OR existing_closeout.workflow_run_id IS DISTINCT FROM p_workflow_run_id
      OR existing_closeout.workflow_job_id IS DISTINCT FROM p_workflow_job_id
      OR existing_closeout.verifier_identity
        IS DISTINCT FROM p_verifier_identity
      OR existing_closeout.verifier_decision IS DISTINCT FROM 'PASS'
      OR existing_closeout.verifier_comment_id IS DISTINCT FROM p_verifier_comment_id
      OR existing_closeout.candidate_sha256 IS DISTINCT FROM p_candidate_sha256
      OR existing_closeout.current_state_record_id
        IS DISTINCT FROM p_current_state_record_id
      OR existing_closeout.current_state_version
        IS DISTINCT FROM p_current_state_version
      OR existing_closeout.current_state_semantic_version
        IS DISTINCT FROM p_current_state_semantic_version
      OR existing_closeout.current_state_record_sha256
        IS DISTINCT FROM p_current_state_record_sha256
      OR build_control.task_pass_bundle_is_complete(
        p_task_id, task_head.version
      ) IS DISTINCT FROM true
    THEN
      RAISE EXCEPTION 'task % already passed with a contradictory or incomplete bundle',
        p_task_id USING ERRCODE = '23514';
    END IF;
    RETURN existing_closeout.event_id;
  END IF;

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
  IF EXISTS (
    SELECT 1
    FROM build_control.task_identities AS identity
    JOIN build_control.task_heads AS head ON head.task_id = identity.task_id
    WHERE identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.status = 'passed'
      AND build_control.task_pass_bundle_is_complete(
        head.task_id, head.version
      ) IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION
      'active wave % epoch % contains a malformed or incomplete PASS head',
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

  SELECT * INTO successor_head
  FROM build_control.task_versions
  WHERE task_id = p_successor_task_id
  ORDER BY version DESC
  LIMIT 1;

  IF successor_head.task_id IS NULL THEN
    RAISE EXCEPTION 'successor lacks a current task version'
      USING ERRCODE = '23514';
  END IF;

  IF task_head.version <> p_expected_task_version
    OR task_head.status <> 'verified_candidate'
  THEN
    RAISE EXCEPTION 'task % is not the expected verified candidate version', p_task_id
      USING ERRCODE = '55000';
  END IF;
  IF successor_head.version <> p_expected_successor_task_version
    OR successor_head.status <> 'planned'
  THEN
    RAISE EXCEPTION 'successor % is not the expected planned version',
      p_successor_task_id
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO authorization_binding
  FROM build_control.task_pass_authorization_bindings
  WHERE authorization_record_id = p_authorization_record_id
    AND authorization_version = p_authorization_version;
  IF authorization_binding.authorization_record_id IS NULL
    OR authorization_binding.authorization_semantic_version
      IS DISTINCT FROM p_authorization_semantic_version
    OR authorization_binding.authorization_record_sha256
      IS DISTINCT FROM p_expected_authorization_record_sha256
    OR authorization_binding.task_id IS DISTINCT FROM p_task_id
    OR authorization_binding.candidate_task_version
      IS DISTINCT FROM p_expected_task_version
    OR authorization_binding.successor_task_id
      IS DISTINCT FROM p_successor_task_id
    OR authorization_binding.successor_task_version
      IS DISTINCT FROM p_expected_successor_task_version
    OR authorization_binding.wave_id IS DISTINCT FROM p_wave_id
    OR authorization_binding.control_epoch IS DISTINCT FROM p_control_epoch
    OR authorization_binding.evidence_id IS DISTINCT FROM p_evidence_id
    OR authorization_binding.source_commit IS DISTINCT FROM p_source_commit
    OR authorization_binding.source_tree IS DISTINCT FROM p_source_tree
    OR authorization_binding.workflow_run_id IS DISTINCT FROM p_workflow_run_id
    OR authorization_binding.workflow_job_id IS DISTINCT FROM p_workflow_job_id
    OR authorization_binding.verifier_identity
      IS DISTINCT FROM p_verifier_identity
    OR authorization_binding.verifier_decision IS DISTINCT FROM 'PASS'
    OR authorization_binding.verifier_comment_id
      IS DISTINCT FROM p_verifier_comment_id
    OR authorization_binding.candidate_sha256 IS DISTINCT FROM p_candidate_sha256
    OR authorization_binding.current_state_record_id
      IS DISTINCT FROM p_current_state_record_id
    OR authorization_binding.current_state_version
      IS DISTINCT FROM p_current_state_version
    OR authorization_binding.current_state_semantic_version
      IS DISTINCT FROM p_current_state_semantic_version
    OR authorization_binding.current_state_record_sha256
      IS DISTINCT FROM p_current_state_record_sha256
    OR build_control.authorization_allows_task_pass(
      p_authorization_record_id,
      p_authorization_version,
      p_authorization_semantic_version,
      authorization_binding.binding_sha256,
      p_task_id,
      p_successor_task_id,
      p_wave_id,
      p_control_epoch,
      statement_timestamp(),
      true
    ) IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION 'exact admitted task PASS authorization is missing or inactive'
      USING ERRCODE = '42501';
  END IF;

  IF build_control.current_state_record_is_exact(
    p_current_state_record_id,
    p_current_state_version,
    p_current_state_record_sha256,
    true
  ) IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION 'exact current State record is missing, malformed, or stale'
      USING ERRCODE = '23514';
  END IF;

  admitted_at := clock_timestamp();
  successor_eligible_value := build_control.successor_is_eligible_at(
    p_successor_task_id,
    p_expected_successor_task_version,
    p_wave_id,
    p_control_epoch,
    admitted_at,
    p_task_id
  );
  closeout_id_value := 'PASS-CLOSEOUT-' || encode(sha256(convert_to(
    p_task_id || ':' || (p_expected_task_version + 1)::text, 'UTF8'
  )), 'hex');
  invalidation_id_value := 'INVALIDATION-' || p_task_id || '-' ||
    (p_expected_task_version + 1)::text;
  event_id_value := 'CTRL-EVT-' || encode(sha256(convert_to(
    p_task_id || ':' || (p_expected_task_version + 1)::text || ':' ||
    p_successor_task_id || ':' || p_expected_successor_task_version::text || ':' ||
    p_evidence_id,
    'UTF8'
  )), 'hex');
  outbox_id_value := 'CTRL-OUT-' || encode(sha256(convert_to(
    event_id_value, 'UTF8'
  )), 'hex');

  lock_manifest := build_control.task_lock_manifest(p_task_id);
  lock_count_value := jsonb_array_length(lock_manifest);
  lock_set_sha := encode(sha256(convert_to(lock_manifest::text, 'UTF8')), 'hex');
  IF lock_count_value = 0 OR EXISTS (
    SELECT 1
    FROM build_control.task_locks AS lock
    JOIN build_control.task_lock_releases AS release
      ON release.lock_id = lock.lock_id
    WHERE lock.task_id = p_task_id
  ) THEN
    RAISE EXCEPTION 'task % lacks a complete unreleased canonical lock set', p_task_id
      USING ERRCODE = '23514';
  END IF;

  evidence_sha := encode(sha256(convert_to(jsonb_build_object(
    'evidence_id', p_evidence_id,
    'closeout_id', closeout_id_value,
    'task_id', p_task_id,
    'task_version', p_expected_task_version,
    'authorization_record_id', p_authorization_record_id,
    'authorization_version', p_authorization_version,
    'authorization_semantic_version', p_authorization_semantic_version,
    'authorization_binding_sha256', authorization_binding.binding_sha256,
    'source_commit', p_source_commit,
    'source_tree', p_source_tree,
    'workflow_run_id', p_workflow_run_id,
    'workflow_job_id', p_workflow_job_id,
    'verifier_identity', p_verifier_identity,
    'verifier_decision', 'PASS',
    'verifier_comment_id', p_verifier_comment_id,
    'candidate_sha256', p_candidate_sha256,
    'admitted_at_utc', to_char(
      admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
  )::text, 'UTF8')), 'hex');

  event_sha := encode(sha256(convert_to(jsonb_build_object(
    'event_id', event_id_value,
    'closeout_id', closeout_id_value,
    'event_type', 'build.task.passed.successor_projection',
    'contract_version', 1,
    'task_id', p_task_id,
    'task_version', p_expected_task_version + 1,
    'successor_task_id', p_successor_task_id,
    'successor_task_version', p_expected_successor_task_version,
    'successor_eligible_at_closeout', successor_eligible_value,
    'wave_id', p_wave_id,
    'control_epoch', p_control_epoch,
    'evidence_id', p_evidence_id,
    'idempotency_key', 'task-pass:' || p_task_id || ':' ||
      (p_expected_task_version + 1)::text,
    'occurred_at_utc', to_char(
      admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
  )::text, 'UTF8')), 'hex');

  bundle_sha := encode(sha256(convert_to(jsonb_build_object(
    'closeout_id', closeout_id_value,
    'task_id', p_task_id,
    'candidate_task_version', p_expected_task_version,
    'passed_task_version', p_expected_task_version + 1,
    'successor_task_id', p_successor_task_id,
    'successor_task_version', p_expected_successor_task_version,
    'successor_eligible_at_closeout', successor_eligible_value,
    'wave_id', p_wave_id,
    'control_epoch', p_control_epoch,
    'evidence_id', p_evidence_id,
    'evidence_sha256', evidence_sha,
    'source_commit', p_source_commit,
    'source_tree', p_source_tree,
    'workflow_run_id', p_workflow_run_id,
    'workflow_job_id', p_workflow_job_id,
    'verifier_identity', p_verifier_identity,
    'verifier_decision', 'PASS',
    'verifier_comment_id', p_verifier_comment_id,
    'candidate_sha256', p_candidate_sha256,
    'authorization_record_id', p_authorization_record_id,
    'authorization_version', p_authorization_version,
    'authorization_semantic_version', p_authorization_semantic_version,
    'authorization_record_sha256', authorization_binding.authorization_record_sha256,
    'authorization_binding_sha256', authorization_binding.binding_sha256,
    'lock_count', lock_count_value,
    'lock_set_sha256', lock_set_sha,
    'invalidation_id', invalidation_id_value,
    'current_state_record_id', p_current_state_record_id,
    'current_state_version', p_current_state_version,
    'current_state_semantic_version', p_current_state_semantic_version,
    'current_state_record_sha256', p_current_state_record_sha256,
    'event_id', event_id_value,
    'outbox_id', outbox_id_value,
    'closed_at_utc', to_char(
      admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
  )::text, 'UTF8')), 'hex');

  INSERT INTO build_control.task_pass_closeouts (
    closeout_id, task_id, candidate_task_version, passed_task_version,
    successor_task_id, successor_task_version,
    successor_eligible_at_closeout, wave_id, control_epoch,
    evidence_id, evidence_sha256, source_commit, source_tree,
    workflow_run_id, workflow_job_id, verifier_identity,
    verifier_decision, verifier_comment_id, candidate_sha256,
    authorization_record_id, authorization_version,
    authorization_semantic_version, authorization_record_sha256,
    authorization_binding_sha256, lock_count, lock_set_sha256,
    invalidation_id, current_state_record_id, current_state_version,
    current_state_semantic_version, current_state_record_sha256,
    event_id, outbox_id, closed_at, bundle_sha256
  ) VALUES (
    closeout_id_value, p_task_id, p_expected_task_version,
    p_expected_task_version + 1, p_successor_task_id,
    p_expected_successor_task_version, successor_eligible_value,
    p_wave_id, p_control_epoch,
    p_evidence_id, evidence_sha, p_source_commit, p_source_tree,
    p_workflow_run_id, p_workflow_job_id, p_verifier_identity,
    'PASS', p_verifier_comment_id,
    p_candidate_sha256, p_authorization_record_id, p_authorization_version,
    p_authorization_semantic_version, authorization_binding.authorization_record_sha256,
    authorization_binding.binding_sha256, lock_count_value, lock_set_sha,
    invalidation_id_value, p_current_state_record_id, p_current_state_version,
    p_current_state_semantic_version, p_current_state_record_sha256,
    event_id_value, outbox_id_value, admitted_at, bundle_sha
  );

  INSERT INTO build_control.task_evidence_admissions (
    evidence_id, closeout_id, task_id, task_version,
    authorization_record_id, authorization_version,
    authorization_semantic_version, authorization_binding_sha256,
    source_commit, source_tree, workflow_run_id, workflow_job_id,
    verifier_identity, verifier_decision, verifier_comment_id,
    candidate_sha256, evidence_sha256, admitted_at
  ) VALUES (
    p_evidence_id, closeout_id_value, p_task_id, p_expected_task_version,
    p_authorization_record_id, p_authorization_version,
    p_authorization_semantic_version, authorization_binding.binding_sha256,
    p_source_commit, p_source_tree, p_workflow_run_id, p_workflow_job_id,
    p_verifier_identity, 'PASS', p_verifier_comment_id,
    p_candidate_sha256, evidence_sha, admitted_at
  );

  INSERT INTO build_control.task_versions (
    task_id, version, status, supersedes_version,
    supersession_reason, pass_closeout_id, recorded_at
  ) VALUES (
    p_task_id, p_expected_task_version + 1, 'passed',
    p_expected_task_version,
    'Exact evidence and complete canonical closeout committed atomically',
    closeout_id_value, admitted_at
  );

  INSERT INTO build_control.task_lock_releases (
    lock_id, task_id, closeout_id, released_at, release_reason
  )
  SELECT lock.lock_id, lock.task_id, closeout_id_value,
    admitted_at, 'Atomic task PASS'
  FROM build_control.task_locks AS lock
  WHERE lock.task_id = p_task_id;

  INSERT INTO build_control.current_state_invalidations (
    invalidation_id, closeout_id, task_id, task_version,
    current_state_record_id, current_state_version,
    current_state_semantic_version, current_state_record_sha256,
    reason, invalidated_at
  ) VALUES (
    invalidation_id_value, closeout_id_value, p_task_id,
    p_expected_task_version + 1, p_current_state_record_id,
    p_current_state_version, p_current_state_semantic_version,
    p_current_state_record_sha256,
    'Canonical task PASS invalidated exact Current State', admitted_at
  );

  INSERT INTO build_control.task_transition_events (
    event_id, closeout_id, event_type, contract_version, task_id, task_version,
    successor_task_id, successor_task_version,
    successor_eligible_at_closeout, wave_id, control_epoch,
    evidence_id, idempotency_key, occurred_at, event_sha256
  ) VALUES (
    event_id_value, closeout_id_value,
    'build.task.passed.successor_projection', 1,
    p_task_id, p_expected_task_version + 1,
    p_successor_task_id, p_expected_successor_task_version,
    successor_eligible_value, p_wave_id, p_control_epoch,
    p_evidence_id, 'task-pass:' || p_task_id || ':' ||
      (p_expected_task_version + 1)::text,
    admitted_at, event_sha
  );

  INSERT INTO build_control.task_outbox_events (
    outbox_id, closeout_id, event_id, topic, contract_version, idempotency_key,
    event_sha256, created_at, available_at, delivery_state
  ) VALUES (
    outbox_id_value, closeout_id_value, event_id_value,
    'build_control.task.passed.successor_projection.v1', 1,
    'task-outbox:' || event_id_value, event_sha,
    admitted_at, admitted_at, 'pending'
  );

  IF build_control.task_pass_bundle_is_complete(
    p_task_id, p_expected_task_version + 1
  ) IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION 'canonical task PASS bundle did not close completely'
      USING ERRCODE = '23514';
  END IF;

  actual_successor_eligible := build_control.successor_is_eligible_at(
    p_successor_task_id,
    p_expected_successor_task_version,
    p_wave_id,
    p_control_epoch,
    admitted_at,
    NULL
  );
  IF actual_successor_eligible IS DISTINCT FROM successor_eligible_value THEN
    RAISE EXCEPTION 'successor % projection changed inside atomic closeout',
      p_successor_task_id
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

CREATE TRIGGER task_locks_validate_insert
BEFORE INSERT ON build_control.task_locks
FOR EACH ROW EXECUTE FUNCTION build_control.validate_task_lock_insert();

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

CREATE CONSTRAINT TRIGGER task_versions_require_complete_pass
AFTER INSERT ON build_control.task_versions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

CREATE CONSTRAINT TRIGGER task_pass_closeouts_require_complete_bundle
AFTER INSERT ON build_control.task_pass_closeouts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

CREATE CONSTRAINT TRIGGER task_lock_releases_require_complete_bundle
AFTER INSERT ON build_control.task_lock_releases
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

CREATE CONSTRAINT TRIGGER task_evidence_require_complete_bundle
AFTER INSERT ON build_control.task_evidence_admissions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

CREATE CONSTRAINT TRIGGER current_state_invalidations_require_complete_bundle
AFTER INSERT ON build_control.current_state_invalidations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

CREATE CONSTRAINT TRIGGER task_transition_events_require_complete_bundle
AFTER INSERT ON build_control.task_transition_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

CREATE CONSTRAINT TRIGGER task_outbox_events_require_complete_bundle
AFTER INSERT ON build_control.task_outbox_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_task_pass_bundle_complete();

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
    'task_locks', 'task_pass_authorization_bindings',
    'task_lock_releases', 'task_evidence_admissions',
    'current_state_invalidations', 'task_transition_events',
    'task_outbox_events', 'task_pass_closeouts'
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

REVOKE ALL ON SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM PUBLIC;

REVOKE ALL ON
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
  build_control.record_history,
  build_control.record_heads,
  build_control.program_versions,
  build_control.gate_versions,
  build_control.wave_versions,
  build_control.task_versions,
  build_control.task_locks,
  build_control.task_pass_authorization_bindings,
  build_control.task_lock_releases,
  build_control.task_evidence_admissions,
  build_control.current_state_invalidations,
  build_control.task_transition_events,
  build_control.task_outbox_events,
  build_control.task_pass_closeouts,
  build_control.wave_heads,
  build_control.task_heads,
  build_control.eligible_tasks,
  build_control.primary_next
FROM veroxa_build_owner, veroxa_build_identity_admin,
  veroxa_build_reader, veroxa_build_writer;

REVOKE ALL ON FUNCTION
  build_control.validate_program_version_insert(),
  build_control.validate_gate_version_insert(),
  build_control.validate_wave_version_insert(),
  build_control.activate_wave(text, integer, bigint),
  build_control.validate_task_version_insert(),
  build_control.validate_task_lock_insert(),
  build_control.ensure_task_event_has_outbox(),
  build_control.task_lock_manifest(text),
  build_control.admit_task_pass_authorization(
    text, integer, text, text, text, integer, text, integer, text, bigint,
    text, text, text, bigint, bigint, text, text, bigint, text,
    text, integer, text, text
  ),
  build_control.authorization_allows_task_pass(
    text, integer, text, text, text, text, text, bigint,
    timestamp with time zone, boolean
  ),
  build_control.current_state_record_is_exact(text, integer, text, boolean),
  build_control.task_pass_bundle_is_complete(text, integer),
  build_control.successor_is_eligible_at(
    text, integer, text, bigint, timestamp with time zone, text
  ),
  build_control.ensure_task_pass_bundle_complete(),
  build_control.project_eligible_set(text, bigint),
  build_control.close_task_pass_atomic(
    text, integer, text, integer, text, bigint,
    text, integer, text, text,
    text, text, text, bigint, bigint, text, bigint, text,
    text, integer, text, text
  )
FROM veroxa_build_owner, veroxa_build_identity_admin,
  veroxa_build_reader, veroxa_build_writer;

DO $revoke_exposed_roles$
DECLARE
  exposed_role text;
BEGIN
  FOREACH exposed_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = exposed_role) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA build_control FROM %I', exposed_role);
      EXECUTE format(
        'REVOKE ALL ON ALL TABLES IN SCHEMA build_control FROM %I', exposed_role
      );
      EXECUTE format(
        'REVOKE ALL ON ALL SEQUENCES IN SCHEMA build_control FROM %I', exposed_role
      );
      EXECUTE format(
        'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM %I', exposed_role
      );
    END IF;
  END LOOP;
END;
$revoke_exposed_roles$;

GRANT SELECT ON
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
  build_control.record_history,
  build_control.record_heads,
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
  build_control.task_pass_authorization_bindings,
  build_control.task_lock_releases,
  build_control.task_evidence_admissions,
  build_control.current_state_invalidations,
  build_control.task_transition_events,
  build_control.task_outbox_events,
  build_control.task_pass_closeouts,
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

GRANT USAGE ON SCHEMA build_control TO
  veroxa_build_owner, veroxa_pass_guardian;

GRANT SELECT ON ALL TABLES IN SCHEMA build_control
TO veroxa_pass_guardian;

GRANT SELECT ON
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
  build_control.record_history,
  build_control.record_heads,
  build_control.task_versions,
  build_control.task_locks,
  build_control.task_pass_authorization_bindings,
  build_control.task_lock_releases,
  build_control.task_evidence_admissions,
  build_control.current_state_invalidations,
  build_control.task_transition_events,
  build_control.task_outbox_events,
  build_control.task_pass_closeouts,
  build_control.wave_heads,
  build_control.task_heads,
  build_control.eligible_tasks,
  build_control.primary_next
TO veroxa_build_owner;

GRANT INSERT ON
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
  build_control.task_versions,
  build_control.task_locks
TO veroxa_build_owner;

GRANT EXECUTE ON FUNCTION build_control.payload_has_forbidden_key(jsonb),
  build_control.payload_has_secret_value(jsonb)
TO veroxa_build_owner, veroxa_pass_guardian;

GRANT EXECUTE ON FUNCTION
  build_control.jsonb_has_only_keys(jsonb, text[]),
  build_control.jsonb_has_required_keys(jsonb, text[]),
  build_control.jsonb_is_string_array(jsonb),
  build_control.jsonb_is_nonempty_string_array(jsonb),
  build_control.jsonb_is_nonempty_string_map(jsonb),
  build_control.jsonb_is_nonempty_scalar_map(jsonb),
  build_control.jsonb_is_source_ref_array(jsonb),
  build_control.validate_ref(jsonb, text),
  build_control.validate_rfc3339_timestamp(text, text),
  build_control.assert_exact_record_ref(
    jsonb, build_control.record_kind, text
  ),
  build_control.assert_owner_exists(text, text),
  build_control.validate_current_state_observations(jsonb),
  build_control.validate_record_payload(build_control.record_kind, jsonb),
  build_control.status_allowed(
    build_control.record_kind, build_control.record_status
  )
TO veroxa_build_owner, veroxa_pass_guardian;

GRANT EXECUTE ON FUNCTION build_control.project_eligible_set(text, bigint),
  build_control.task_pass_bundle_is_complete(text, integer)
TO veroxa_build_owner;

GRANT EXECUTE ON FUNCTION build_control.close_task_pass_atomic(
  text, integer, text, integer, text, bigint,
  text, integer, text, text,
  text, text, text, bigint, bigint, text, bigint, text,
  text, integer, text, text
)
TO veroxa_build_owner;

GRANT EXECUTE ON FUNCTION build_control.admit_task_pass_authorization(
  text, integer, text, text, text, integer, text, integer, text, bigint,
  text, text, text, bigint, bigint, text, text, bigint, text,
  text, integer, text, text
)
TO veroxa_build_identity_admin;

ALTER TYPE build_control.program_runtime_status OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.gate_runtime_status OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.wave_runtime_status OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.task_runtime_status OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.owner_kind OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.owner_status OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.record_kind OWNER TO veroxa_pass_guardian;
ALTER TYPE build_control.record_status OWNER TO veroxa_pass_guardian;

GRANT USAGE ON TYPE
  build_control.owner_kind,
  build_control.owner_status,
  build_control.record_kind,
  build_control.record_status
TO veroxa_build_owner;

DO $pass_guardian_ownership$
DECLARE
  object_name text;
BEGIN
  FOREACH object_name IN ARRAY ARRAY[
    'control_owners', 'record_identities',
    'record_versions', 'control_events', 'outbox_events',
    'program_identities',
    'program_versions', 'gate_versions', 'wave_versions',
    'gate_identities', 'wave_identities', 'task_identities',
    'task_dependencies', 'gate_exit_criteria', 'gate_exit_coverage',
    'task_versions', 'task_locks', 'task_pass_authorization_bindings',
    'task_lock_releases', 'task_evidence_admissions',
    'current_state_invalidations', 'task_transition_events',
    'task_outbox_events', 'task_pass_closeouts'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE build_control.%I OWNER TO veroxa_pass_guardian', object_name
    );
  END LOOP;
  FOREACH object_name IN ARRAY ARRAY[
    'record_history', 'record_heads',
    'program_heads', 'gate_heads', 'wave_heads', 'task_heads',
    'gate_exit_coverage_status', 'eligible_tasks', 'primary_next'
  ]
  LOOP
    EXECUTE format(
      'ALTER VIEW build_control.%I OWNER TO veroxa_pass_guardian', object_name
    );
  END LOOP;
END;
$pass_guardian_ownership$;

-- PostgreSQL RI checks acquire FOR KEY SHARE as the referenced relation owner.
-- CTRL-001 deliberately reduced the ordinary owner ACL before these inherited
-- relations moved to the NOLOGIN guardian, so preserve only the four exact
-- column privileges the guardian needs to lock referenced rows.  No capability
-- is granted to veroxa_build_owner, and every relation remains protected by its
-- guardian-owned append-only statement trigger.
GRANT UPDATE (created_at) ON build_control.control_owners
TO veroxa_pass_guardian;
GRANT UPDATE (created_at) ON build_control.record_identities
TO veroxa_pass_guardian;
GRANT UPDATE (effective_at) ON build_control.record_versions
TO veroxa_pass_guardian;
GRANT UPDATE (event_type) ON build_control.control_events
TO veroxa_pass_guardian;

ALTER FUNCTION build_control.validate_program_version_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_has_only_keys(jsonb, text[]) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_has_required_keys(jsonb, text[]) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_is_string_array(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_is_nonempty_string_array(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_is_nonempty_string_map(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_is_nonempty_scalar_map(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.jsonb_is_source_ref_array(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.payload_has_forbidden_key(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.payload_has_secret_value(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_ref(jsonb, text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_rfc3339_timestamp(text, text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.assert_exact_record_ref(
  jsonb, build_control.record_kind, text
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.assert_owner_exists(text, text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_current_state_observations(jsonb) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_record_payload(
  build_control.record_kind, jsonb
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.status_allowed(
  build_control.record_kind, build_control.record_status
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_record_version_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_record_version_insert() SECURITY DEFINER;
ALTER FUNCTION build_control.validate_record_version_insert()
SET row_security = off;
ALTER FUNCTION build_control.emit_record_version_event() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ensure_identity_has_version() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ensure_event_has_outbox() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_gate_version_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_wave_identity_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_gate_identity_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_wave_version_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_task_identity_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.reject_mutation() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.reject_sensitive_row() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_task_version_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_task_lock_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_dependency_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_exit_criterion_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.validate_coverage_insert() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.activate_wave(text, integer, bigint) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.task_lock_manifest(text) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.admit_task_pass_authorization(
  text, integer, text, text, text, integer, text, integer, text, bigint,
  text, text, text, bigint, bigint, text, text, bigint, text,
  text, integer, text, text
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.authorization_allows_task_pass(
  text, integer, text, text, text, text, text, bigint,
  timestamp with time zone, boolean
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.current_state_record_is_exact(
  text, integer, text, boolean
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.task_pass_bundle_is_complete(
  text, integer
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.successor_is_eligible_at(
  text, integer, text, bigint, timestamp with time zone, text
) OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.ensure_task_pass_bundle_complete()
OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.project_eligible_set(text, bigint)
OWNER TO veroxa_pass_guardian;
ALTER FUNCTION build_control.close_task_pass_atomic(
  text, integer, text, integer, text, bigint,
  text, integer, text, text,
  text, text, text, bigint, bigint, text, bigint, text,
  text, integer, text, text
) OWNER TO veroxa_pass_guardian;

-- The trigger runs with the inserting principal's privileges.  Preserve the
-- ordinary owner's exact append path while keeping every validator dependency
-- non-replaceable and non-droppable under guardian ownership.
GRANT EXECUTE ON FUNCTION
  build_control.jsonb_has_only_keys(jsonb, text[]),
  build_control.jsonb_has_required_keys(jsonb, text[]),
  build_control.jsonb_is_string_array(jsonb),
  build_control.jsonb_is_nonempty_string_array(jsonb),
  build_control.jsonb_is_nonempty_string_map(jsonb),
  build_control.jsonb_is_nonempty_scalar_map(jsonb),
  build_control.jsonb_is_source_ref_array(jsonb),
  build_control.payload_has_forbidden_key(jsonb),
  build_control.payload_has_secret_value(jsonb),
  build_control.validate_ref(jsonb, text),
  build_control.validate_rfc3339_timestamp(text, text),
  build_control.assert_exact_record_ref(
    jsonb, build_control.record_kind, text
  ),
  build_control.assert_owner_exists(text, text),
  build_control.validate_current_state_observations(jsonb),
  build_control.validate_record_payload(build_control.record_kind, jsonb),
  build_control.status_allowed(
    build_control.record_kind, build_control.record_status
  )
TO veroxa_build_owner;

ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_pass_guardian IN SCHEMA build_control
  REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_pass_guardian IN SCHEMA build_control
  REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_pass_guardian IN SCHEMA build_control
  REVOKE ALL ON FUNCTIONS FROM PUBLIC;

ALTER SCHEMA build_control OWNER TO veroxa_pass_guardian;
REVOKE CREATE ON SCHEMA build_control FROM veroxa_build_owner;
GRANT USAGE ON SCHEMA build_control TO veroxa_build_owner;
GRANT SELECT ON
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
  build_control.record_history,
  build_control.record_heads,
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
  build_control.task_pass_authorization_bindings,
  build_control.task_lock_releases,
  build_control.task_evidence_admissions,
  build_control.current_state_invalidations,
  build_control.task_transition_events,
  build_control.task_outbox_events,
  build_control.task_pass_closeouts,
  build_control.program_heads,
  build_control.gate_heads,
  build_control.wave_heads,
  build_control.task_heads,
  build_control.gate_exit_coverage_status,
  build_control.eligible_tasks,
  build_control.primary_next
TO veroxa_build_owner;
GRANT INSERT ON
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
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
  build_control.task_locks
TO veroxa_build_owner;
GRANT EXECUTE ON FUNCTION build_control.activate_wave(text, integer, bigint)
TO veroxa_build_owner;
GRANT EXECUTE ON FUNCTION build_control.project_eligible_set(text, bigint),
  build_control.task_pass_bundle_is_complete(text, integer)
TO veroxa_build_owner;
GRANT EXECUTE ON FUNCTION build_control.close_task_pass_atomic(
  text, integer, text, integer, text, bigint,
  text, integer, text, text,
  text, text, text, bigint, bigint, text, bigint, text,
  text, integer, text, text
)
TO veroxa_build_owner;
