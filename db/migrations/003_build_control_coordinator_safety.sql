-- Veroxa 2.2 / Gate 1 / CTRL-003
-- Coordinator safety for PostgreSQL 17. Apply only after CTRL-001 and
-- CTRL-002 through db/bootstrap/bootstrap_ctrl003.psql in a pristine,
-- disposable Build-test database. This migration creates no scheduler,
-- worker, queue, host, or persistent coordinator.

DO $guardian_role$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'veroxa_coordinator_guardian'
  ) THEN
    RAISE EXCEPTION 'unexpected pre-existing veroxa_coordinator_guardian role'
      USING ERRCODE = '55000';
  END IF;
  CREATE ROLE veroxa_coordinator_guardian
    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
    NOREPLICATION NOBYPASSRLS;
END;
$guardian_role$;

CREATE TYPE build_control.coordinator_event_kind AS ENUM (
  'acquired',
  'resumed',
  'heartbeat',
  'checkpoint',
  'drain',
  'fence',
  'released',
  'superseded'
);

CREATE TYPE build_control.coordinator_pause_mode AS ENUM ('DRAIN', 'FENCE');

CREATE SEQUENCE build_control.coordinator_fence_tokens AS bigint
  MINVALUE 1 START WITH 1 INCREMENT BY 1 NO CYCLE;

CREATE TABLE build_control.coordinator_wave_policies (
  program_id text NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  concurrency_budget integer NOT NULL,
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  baseline_sha256 text NOT NULL,
  compatibility_sha256 text NOT NULL,
  policy_sha256 text NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (program_id, wave_id, control_epoch),
  CONSTRAINT coordinator_wave_policies_wave_fk
    FOREIGN KEY (wave_id, control_epoch)
    REFERENCES build_control.wave_identities (wave_id, control_epoch)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_wave_policies_budget
    CHECK (concurrency_budget BETWEEN 1 AND 16),
  CONSTRAINT coordinator_wave_policies_commit
    CHECK (source_commit ~ '^[0-9a-f]{40}$' AND source_tree ~ '^[0-9a-f]{40}$'),
  CONSTRAINT coordinator_wave_policies_hashes CHECK (
    baseline_sha256 ~ '^[0-9a-f]{64}$'
    AND compatibility_sha256 ~ '^[0-9a-f]{64}$'
    AND policy_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT coordinator_wave_policies_time CHECK (isfinite(admitted_at)),
  CONSTRAINT coordinator_wave_policies_integrity CHECK (
    policy_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'program_id', program_id,
      'wave_id', wave_id,
      'control_epoch', control_epoch,
      'concurrency_budget', concurrency_budget,
      'source_commit', source_commit,
      'source_tree', source_tree,
      'baseline_sha256', baseline_sha256,
      'compatibility_sha256', compatibility_sha256
    )::text, 'UTF8')), 'hex')
  )
);

CREATE TABLE build_control.coordinator_authority_admissions (
  admission_id text PRIMARY KEY,
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  authorization_semantic_version text NOT NULL,
  program_id text NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  action_class text NOT NULL,
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  baseline_sha256 text NOT NULL,
  dependency_sha256 text NOT NULL,
  compatibility_sha256 text NOT NULL,
  lock_set_sha256 text NOT NULL,
  valid_from timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  maximum_lease_seconds integer NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  admission_sha256 text NOT NULL,
  CONSTRAINT coordinator_authority_admissions_auth_unique UNIQUE (
    authorization_record_id, authorization_version, task_id
  ),
  CONSTRAINT coordinator_authority_admissions_policy_fk
    FOREIGN KEY (program_id, wave_id, control_epoch)
    REFERENCES build_control.coordinator_wave_policies (
      program_id, wave_id, control_epoch
    ) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_authority_admissions_task_fk
    FOREIGN KEY (task_id, task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_authority_admissions_scope CHECK (
    admission_id ~ '^COORD-ADMISSION-[A-Z0-9-]{3,120}$'
    AND authorization_record_id ~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$'
    AND authorization_version > 0
    AND authorization_semantic_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    AND control_epoch > 0
    AND action_class ~ '^A_[A-Z0-9_]{2,80}$'
    AND source_commit ~ '^[0-9a-f]{40}$'
    AND source_tree ~ '^[0-9a-f]{40}$'
  ),
  CONSTRAINT coordinator_authority_admissions_hashes CHECK (
    baseline_sha256 ~ '^[0-9a-f]{64}$'
    AND dependency_sha256 ~ '^[0-9a-f]{64}$'
    AND compatibility_sha256 ~ '^[0-9a-f]{64}$'
    AND lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND admission_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT coordinator_authority_admissions_time CHECK (
    isfinite(valid_from) AND isfinite(expires_at) AND isfinite(admitted_at)
    AND valid_from < expires_at
    AND maximum_lease_seconds BETWEEN 1 AND 720
  ),
  CONSTRAINT coordinator_authority_admissions_integrity CHECK (
    admission_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'admission_id', admission_id,
      'authorization_record_id', authorization_record_id,
      'authorization_version', authorization_version,
      'authorization_semantic_version', authorization_semantic_version,
      'program_id', program_id,
      'wave_id', wave_id,
      'control_epoch', control_epoch,
      'task_id', task_id,
      'task_version', task_version,
      'action_class', action_class,
      'source_commit', source_commit,
      'source_tree', source_tree,
      'baseline_sha256', baseline_sha256,
      'dependency_sha256', dependency_sha256,
      'compatibility_sha256', compatibility_sha256,
      'lock_set_sha256', lock_set_sha256,
      'valid_from_utc', to_char(
        valid_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ),
      'expires_at_utc', to_char(
        expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ),
      'maximum_lease_seconds', maximum_lease_seconds
    )::text, 'UTF8')), 'hex')
  )
);

CREATE TABLE build_control.coordinator_authority_revocations (
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  task_id text NOT NULL,
  reason_sha256 text NOT NULL,
  effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (authorization_record_id, authorization_version, task_id),
  CONSTRAINT coordinator_authority_revocations_admission_fk
    FOREIGN KEY (authorization_record_id, authorization_version, task_id)
    REFERENCES build_control.coordinator_authority_admissions (
      authorization_record_id, authorization_version, task_id
    ) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_authority_revocations_hash
    CHECK (reason_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT coordinator_authority_revocations_time CHECK (isfinite(effective_at))
);

CREATE TABLE build_control.coordinator_leases (
  lease_id text PRIMARY KEY,
  leader_lease_id text,
  resume_from_lease_id text,
  program_id text NOT NULL,
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  attempt_id text NOT NULL,
  coordinator_id text NOT NULL,
  runtime_generation bigint NOT NULL,
  leader_fence_token bigint NOT NULL,
  fence_token bigint NOT NULL,
  admission_id text NOT NULL,
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  authorization_semantic_version text NOT NULL,
  action_class text NOT NULL,
  lock_set_sha256 text NOT NULL,
  acquisition_idempotency_key text NOT NULL UNIQUE,
  acquisition_request_sha256 text NOT NULL,
  acquisition_kind text NOT NULL,
  acquisition_behavior_sha256 text NOT NULL,
  acquired_at timestamptz NOT NULL,
  initial_expires_at timestamptz NOT NULL,
  CONSTRAINT coordinator_leases_leader_fk
    FOREIGN KEY (leader_lease_id)
    REFERENCES build_control.coordinator_leases (lease_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_leases_resume_fk
    FOREIGN KEY (resume_from_lease_id)
    REFERENCES build_control.coordinator_leases (lease_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_leases_policy_fk
    FOREIGN KEY (program_id, wave_id, control_epoch)
    REFERENCES build_control.coordinator_wave_policies (
      program_id, wave_id, control_epoch
    ) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_leases_task_fk
    FOREIGN KEY (task_id, task_version)
    REFERENCES build_control.task_versions (task_id, version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_leases_admission_fk
    FOREIGN KEY (admission_id)
    REFERENCES build_control.coordinator_authority_admissions (admission_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_leases_identities CHECK (
    lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
    AND attempt_id ~ '^ATTEMPT-[A-Z0-9-]{3,120}$'
    AND coordinator_id ~ '^COORDINATOR-[A-Z0-9-]{3,120}$'
    AND acquisition_idempotency_key ~ '^coord-acquire:[a-zA-Z0-9:_-]{3,180}$'
  ),
  CONSTRAINT coordinator_leases_numbers CHECK (
    control_epoch > 0 AND task_version > 0 AND runtime_generation > 0
    AND leader_fence_token > 0 AND fence_token > 0
    AND (
      (leader_lease_id IS NULL AND leader_fence_token = fence_token)
      OR leader_lease_id IS NOT NULL
    )
  ),
  CONSTRAINT coordinator_leases_hashes CHECK (
    lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND acquisition_request_sha256 ~ '^[0-9a-f]{64}$'
    AND acquisition_behavior_sha256 ~ '^[0-9a-f]{64}$'
    AND acquisition_kind IN ('leader', 'task', 'resume')
    AND ((acquisition_kind = 'leader' AND leader_lease_id IS NULL AND resume_from_lease_id IS NULL)
      OR (acquisition_kind = 'task' AND leader_lease_id IS NOT NULL AND resume_from_lease_id IS NULL)
      OR (acquisition_kind = 'resume' AND leader_lease_id IS NULL AND resume_from_lease_id IS NOT NULL))
  ),
  CONSTRAINT coordinator_leases_time CHECK (
    isfinite(acquired_at) AND isfinite(initial_expires_at)
    AND acquired_at < initial_expires_at
  )
);

CREATE INDEX coordinator_task_attempt_generation_history
  ON build_control.coordinator_leases (
    program_id, wave_id, control_epoch, task_id, attempt_id, runtime_generation
  );

CREATE TABLE build_control.coordinator_lock_claims (
  lease_id text NOT NULL,
  lock_identity text NOT NULL,
  claimed_at timestamptz NOT NULL,
  PRIMARY KEY (lease_id, lock_identity),
  CONSTRAINT coordinator_lock_claims_lease_fk
    FOREIGN KEY (lease_id)
    REFERENCES build_control.coordinator_leases (lease_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_lock_claims_identity
    CHECK (lock_identity ~ '^[a-z][a-z0-9_-]{1,31}:[a-z0-9][a-z0-9._/-]{0,220}$'),
  CONSTRAINT coordinator_lock_claims_time CHECK (isfinite(claimed_at))
);

CREATE TABLE build_control.coordinator_lease_events (
  event_id text PRIMARY KEY,
  lease_id text NOT NULL,
  sequence integer NOT NULL,
  event_kind build_control.coordinator_event_kind NOT NULL,
  task_id text NOT NULL,
  attempt_id text NOT NULL,
  runtime_generation bigint NOT NULL,
  leader_fence_token bigint NOT NULL,
  fence_token bigint NOT NULL,
  authorization_record_id text NOT NULL,
  authorization_version integer NOT NULL,
  action_class text NOT NULL,
  lock_set_sha256 text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_sha256 text NOT NULL,
  database_time timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  checkpoint_boundary text,
  checkpoint_payload_sha256 text,
  remaining_budget integer,
  ambiguous_effect boolean,
  pause_mode build_control.coordinator_pause_mode,
  heartbeat_extend_seconds integer,
  CONSTRAINT coordinator_lease_events_lease_fk
    FOREIGN KEY (lease_id)
    REFERENCES build_control.coordinator_leases (lease_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT coordinator_lease_events_sequence_unique UNIQUE (lease_id, sequence),
  CONSTRAINT coordinator_lease_events_identity CHECK (
    event_id ~ '^COORD-EVENT-[0-9a-f]{64}$'
    AND sequence > 0
    AND idempotency_key ~ '^coord-event:[a-zA-Z0-9:_-]{3,180}$'
  ),
  CONSTRAINT coordinator_lease_events_hashes CHECK (
    lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'
    AND (
      checkpoint_payload_sha256 IS NULL
      OR checkpoint_payload_sha256 ~ '^[0-9a-f]{64}$'
    )
  ),
  CONSTRAINT coordinator_lease_events_time CHECK (
    isfinite(database_time) AND isfinite(expires_at)
  ),
  CONSTRAINT coordinator_lease_events_checkpoint_shape CHECK (
    CASE
      WHEN event_kind IN ('checkpoint', 'drain', 'fence') THEN
        checkpoint_boundary IS NOT NULL
        AND checkpoint_boundary ~ '^BOUNDARY-[A-Z0-9-]{3,120}$'
        AND checkpoint_payload_sha256 IS NOT NULL
        AND remaining_budget IS NOT NULL AND remaining_budget >= 0
        AND ambiguous_effect IS NOT NULL
      ELSE checkpoint_boundary IS NULL
        AND checkpoint_payload_sha256 IS NULL
        AND remaining_budget IS NULL
        AND ambiguous_effect IS NULL
    END
  ),
  CONSTRAINT coordinator_lease_events_pause_shape CHECK (
    (event_kind = 'drain' AND pause_mode IS NOT NULL AND pause_mode = 'DRAIN')
    OR (event_kind = 'fence' AND pause_mode IS NOT NULL AND pause_mode = 'FENCE')
    OR (event_kind NOT IN ('drain', 'fence') AND pause_mode IS NULL)
  ),
  CONSTRAINT coordinator_lease_events_heartbeat_shape CHECK (
    CASE WHEN event_kind = 'heartbeat' THEN
      heartbeat_extend_seconds IS NOT NULL AND heartbeat_extend_seconds > 0
    ELSE heartbeat_extend_seconds IS NULL END
  )
);

CREATE VIEW build_control.coordinator_lease_heads
WITH (security_barrier = true)
AS
SELECT DISTINCT ON (event.lease_id)
  event.*
FROM build_control.coordinator_lease_events AS event
ORDER BY event.lease_id, event.sequence DESC;

CREATE FUNCTION build_control.canonical_lock_set(p_claims text[])
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  canonical text[];
  raw_claim text;
  normalized text;
  left_claim text;
  right_claim text;
BEGIN
  IF cardinality(p_claims) IS NULL OR cardinality(p_claims) = 0 THEN
    RAISE EXCEPTION 'canonical lock set is incomplete' USING ERRCODE = '22023';
  END IF;
  canonical := ARRAY[]::text[];
  FOREACH raw_claim IN ARRAY p_claims LOOP
    IF raw_claim IS NULL OR btrim(raw_claim) = '' THEN
      RAISE EXCEPTION 'canonical lock identity is missing' USING ERRCODE = '22023';
    END IF;
    normalized := lower(btrim(replace(raw_claim, E'\\\\', '/')));
    -- Normalize complete segments once. Consecutive ./ segments must not survive
    -- a non-overlapping regex pass or change on a second canonicalization.
    IF normalized ~ '^[a-z][a-z0-9_-]{1,31}:'
      AND normalized NOT LIKE '%:%:%' THEN
      normalized := split_part(normalized, ':', 1) || ':' || array_to_string(ARRAY(
        SELECT part FROM unnest(string_to_array(split_part(normalized, ':', 2), '/'))
          WITH ORDINALITY AS segments(part, ordinal)
        WHERE part NOT IN ('', '.') ORDER BY ordinal
      ), '/');
    END IF;
    IF normalized !~ '^[a-z][a-z0-9_-]{1,31}:[a-z0-9][a-z0-9._/-]{0,220}$'
      OR normalized ~ '(^|/)\.\.(/|$)'
      OR normalized LIKE '%:%:%'
    THEN
      RAISE EXCEPTION 'malformed canonical lock identity %', raw_claim
        USING ERRCODE = '22023';
    END IF;
    canonical := array_append(canonical, normalized);
  END LOOP;
  IF cardinality(canonical) <> (
    SELECT count(DISTINCT claim) FROM unnest(canonical) AS value(claim)
  ) THEN
    RAISE EXCEPTION 'duplicate or alias-colliding lock identity'
      USING ERRCODE = '23505';
  END IF;
  FOREACH left_claim IN ARRAY canonical LOOP
    FOREACH right_claim IN ARRAY canonical LOOP
      IF left_claim <> right_claim
        AND (starts_with(left_claim, right_claim || '/')
          OR starts_with(right_claim, left_claim || '/'))
      THEN
        RAISE EXCEPTION 'hierarchical-overlap lock claims % and %',
          left_claim, right_claim USING ERRCODE = '23P01';
      END IF;
    END LOOP;
  END LOOP;
  RETURN ARRAY(
    SELECT claim FROM unnest(canonical) AS value(claim) ORDER BY claim
  );
END;
$function$;

CREATE FUNCTION build_control.lock_set_sha256(p_claims text[])
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT encode(sha256(convert_to(
    array_to_json(build_control.canonical_lock_set(p_claims))::text, 'UTF8'
  )), 'hex');
$function$;

CREATE FUNCTION build_control.lock_sets_overlap(
  p_left text[], p_right text[]
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM unnest(build_control.canonical_lock_set(p_left)) AS left_set(claim)
    CROSS JOIN unnest(build_control.canonical_lock_set(p_right)) AS right_set(claim)
    WHERE left_set.claim = right_set.claim
       OR starts_with(left_set.claim, right_set.claim || '/')
       OR starts_with(right_set.claim, left_set.claim || '/')
  );
$function$;

CREATE FUNCTION build_control.coordinator_dependency_sha256(p_task_id text)
RETURNS text
LANGUAGE sql
STABLE
STRICT
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
  SELECT encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object(
    'task_id', dependency.task_id,
    'depends_on_task_id', dependency.depends_on_task_id,
    'head_version', predecessor.version,
    'head_status', predecessor.status,
    'complete_pass', CASE WHEN predecessor.status = 'passed'
      THEN build_control.task_pass_bundle_is_complete(
        predecessor.task_id, predecessor.version
      ) ELSE false END
  ) ORDER BY dependency.depends_on_task_id), '[]'::jsonb)::text, 'UTF8')), 'hex')
  FROM build_control.task_dependencies AS dependency
  LEFT JOIN build_control.task_heads AS predecessor
    ON predecessor.task_id = dependency.depends_on_task_id
  WHERE dependency.task_id = p_task_id;
$function$;

-- Public read capability: only the same live bit already exposed by the view.
-- A view does not confer EXECUTE on its protected function dependencies.
-- Resolve the complete predicate as its existing guardian without exposing
-- dependency digests, mutation helpers, caller SQL or privileged row writes.
CREATE FUNCTION build_control.coordinator_runtime_live(p_lease_id text)
RETURNS boolean
LANGUAGE sql
VOLATILE
STRICT
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
SELECT
  head.event_kind NOT IN ('released', 'superseded', 'drain', 'fence')
    AND clock_timestamp() < head.expires_at
    AND EXISTS (
      SELECT 1 FROM build_control.coordinator_authority_admissions AS admitted
      JOIN build_control.coordinator_wave_policies AS policy USING (program_id,wave_id,control_epoch)
      JOIN build_control.task_heads AS current_task ON current_task.task_id=admitted.task_id
      JOIN build_control.wave_heads AS current_wave ON current_wave.wave_id=admitted.wave_id
      WHERE admitted.admission_id=lease.admission_id
        AND clock_timestamp() >= admitted.valid_from AND clock_timestamp() < admitted.expires_at
        AND current_task.version=admitted.task_version AND current_task.status='planned'
        AND current_wave.status='active' AND current_wave.frozen
        AND admitted.source_commit=policy.source_commit AND admitted.source_tree=policy.source_tree
        AND admitted.baseline_sha256=policy.baseline_sha256 AND admitted.compatibility_sha256=policy.compatibility_sha256
        AND admitted.dependency_sha256=build_control.coordinator_dependency_sha256(admitted.task_id)
        AND NOT EXISTS (SELECT 1 FROM build_control.coordinator_authority_revocations AS revoked
          WHERE revoked.authorization_record_id=admitted.authorization_record_id
          AND revoked.authorization_version=admitted.authorization_version AND revoked.task_id=admitted.task_id
          AND revoked.effective_at <= clock_timestamp())
    )
    AND NOT EXISTS (
      SELECT 1 FROM build_control.coordinator_leases AS newer_leader
      WHERE newer_leader.program_id = lease.program_id
        AND newer_leader.wave_id = lease.wave_id
        AND newer_leader.control_epoch = lease.control_epoch
        AND newer_leader.leader_lease_id IS NULL
        AND newer_leader.runtime_generation > lease.runtime_generation
    )
    AND (
      lease.leader_lease_id IS NULL OR EXISTS (
        SELECT 1
        FROM build_control.coordinator_leases AS leader
        JOIN build_control.coordinator_lease_heads AS leader_head USING (lease_id)
        WHERE leader.lease_id = lease.leader_lease_id
          AND leader.runtime_generation = lease.runtime_generation
          AND leader.leader_fence_token = lease.leader_fence_token
          AND leader_head.event_kind NOT IN (
            'released', 'superseded', 'drain', 'fence'
          )
          AND clock_timestamp() < leader_head.expires_at
          AND EXISTS (SELECT 1 FROM build_control.coordinator_authority_admissions AS leader_admission
            JOIN build_control.task_heads AS leader_task ON leader_task.task_id=leader_admission.task_id
            WHERE leader_admission.admission_id=leader.admission_id
              AND clock_timestamp() >= leader_admission.valid_from AND clock_timestamp() < leader_admission.expires_at
              AND leader_task.version=leader_admission.task_version AND leader_task.status='planned'
              AND leader_admission.dependency_sha256=build_control.coordinator_dependency_sha256(leader.task_id)
              AND NOT EXISTS (SELECT 1 FROM build_control.coordinator_authority_revocations AS revoked
                WHERE revoked.authorization_record_id=leader_admission.authorization_record_id
                  AND revoked.authorization_version=leader_admission.authorization_version AND revoked.task_id=leader.task_id
                  AND revoked.effective_at <= clock_timestamp()))
      )
    )
FROM build_control.coordinator_leases AS lease
JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
WHERE lease.lease_id = p_lease_id;
$function$;

CREATE VIEW build_control.coordinator_runtime_state
WITH (security_barrier = true)
AS
SELECT
  lease.*,
  head.event_kind,
  head.sequence AS event_sequence,
  head.database_time AS last_database_time,
  head.expires_at,
  head.checkpoint_boundary,
  head.checkpoint_payload_sha256,
  head.remaining_budget,
  head.ambiguous_effect,
  head.pause_mode,
  clock_timestamp() >= head.expires_at AS expired,
  build_control.coordinator_runtime_live(lease.lease_id) AS live
FROM build_control.coordinator_leases AS lease
JOIN build_control.coordinator_lease_heads AS head USING (lease_id);

CREATE FUNCTION build_control.coordinator_lease_live_at(
  p_expires_at timestamptz,
  p_database_time timestamptz
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT p_database_time < p_expires_at;
$function$;

CREATE FUNCTION build_control.admit_coordinator_wave_policy(
  p_program_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_concurrency_budget integer,
  p_source_commit text,
  p_source_tree text,
  p_baseline_sha256 text,
  p_compatibility_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  expected_sha text;
  existing build_control.coordinator_wave_policies;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_program_id IS NULL OR
    p_wave_id IS NULL OR
    p_control_epoch IS NULL OR
    p_concurrency_budget IS NULL OR
    p_source_commit IS NULL OR
    p_source_tree IS NULL OR
    p_baseline_sha256 IS NULL OR
    p_compatibility_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_program_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_wave_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_control_epoch < 1 OR
    p_concurrency_budget NOT BETWEEN 1 AND 16 OR
    p_source_commit !~ '^[0-9a-f]{40}$' OR
    p_source_tree !~ '^[0-9a-f]{40}$' OR
    p_baseline_sha256 !~ '^[0-9a-f]{64}$' OR
    p_compatibility_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_program_id || ':' || p_wave_id, 0));
  IF NOT EXISTS (
    SELECT 1 FROM build_control.wave_identities
    WHERE program_id = p_program_id AND wave_id = p_wave_id
      AND control_epoch = p_control_epoch
  ) THEN
    RAISE EXCEPTION 'policy wave identity mismatch' USING ERRCODE = '23514';
  END IF;
  expected_sha := encode(sha256(convert_to(jsonb_build_object(
    'program_id', p_program_id,
    'wave_id', p_wave_id,
    'control_epoch', p_control_epoch,
    'concurrency_budget', p_concurrency_budget,
    'source_commit', p_source_commit,
    'source_tree', p_source_tree,
    'baseline_sha256', p_baseline_sha256,
    'compatibility_sha256', p_compatibility_sha256
  )::text, 'UTF8')), 'hex');
  SELECT * INTO existing FROM build_control.coordinator_wave_policies
  WHERE program_id = p_program_id AND wave_id = p_wave_id
    AND control_epoch = p_control_epoch;
  IF FOUND THEN
    IF existing.policy_sha256 IS DISTINCT FROM expected_sha THEN
      RAISE EXCEPTION 'contradictory coordinator wave policy replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing.policy_sha256;
  END IF;
  INSERT INTO build_control.coordinator_wave_policies (
    program_id, wave_id, control_epoch, concurrency_budget,
    source_commit, source_tree, baseline_sha256, compatibility_sha256,
    policy_sha256
  ) VALUES (
    p_program_id, p_wave_id, p_control_epoch, p_concurrency_budget,
    p_source_commit, p_source_tree, p_baseline_sha256, p_compatibility_sha256,
    expected_sha
  );
  RETURN expected_sha;
END;
$function$;

CREATE FUNCTION build_control.admit_coordinator_authority(
  p_admission_id text,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_authorization_semantic_version text,
  p_program_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_task_id text,
  p_task_version integer,
  p_action_class text,
  p_source_commit text,
  p_source_tree text,
  p_baseline_sha256 text,
  p_dependency_sha256 text,
  p_compatibility_sha256 text,
  p_lock_claims text[],
  p_valid_from timestamptz,
  p_expires_at timestamptz,
  p_maximum_lease_seconds integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  canonical_locks text[];
  lock_sha text;
  expected_sha text;
  existing build_control.coordinator_authority_admissions;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_admission_id IS NULL OR
    p_authorization_record_id IS NULL OR
    p_authorization_version IS NULL OR
    p_authorization_semantic_version IS NULL OR
    p_program_id IS NULL OR
    p_wave_id IS NULL OR
    p_control_epoch IS NULL OR
    p_task_id IS NULL OR
    p_task_version IS NULL OR
    p_action_class IS NULL OR
    p_source_commit IS NULL OR
    p_source_tree IS NULL OR
    p_baseline_sha256 IS NULL OR
    p_dependency_sha256 IS NULL OR
    p_compatibility_sha256 IS NULL OR
    p_lock_claims IS NULL OR
    p_valid_from IS NULL OR
    p_expires_at IS NULL OR
    p_maximum_lease_seconds IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_admission_id !~ '^COORD-ADMISSION-[A-Z0-9-]{3,120}$' OR
    p_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_authorization_version < 1 OR
    p_authorization_semantic_version !~ '^[0-9]+\.[0-9]+\.[0-9]+$' OR
    p_program_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_wave_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_control_epoch < 1 OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_task_version < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_source_commit !~ '^[0-9a-f]{40}$' OR
    p_source_tree !~ '^[0-9a-f]{40}$' OR
    p_baseline_sha256 !~ '^[0-9a-f]{64}$' OR
    p_dependency_sha256 !~ '^[0-9a-f]{64}$' OR
    p_compatibility_sha256 !~ '^[0-9a-f]{64}$' OR
    NOT isfinite(p_valid_from) OR
    NOT isfinite(p_expires_at) OR
    p_maximum_lease_seconds NOT BETWEEN 1 AND 720 THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  IF p_valid_from >= p_expires_at THEN
    RAISE EXCEPTION 'invalid coordinator authority interval' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_program_id || ':' || p_wave_id, 0));
  canonical_locks := build_control.canonical_lock_set(p_lock_claims);
  IF NOT ('task:' || lower(p_task_id) = ANY(canonical_locks)) THEN
    RAISE EXCEPTION 'authorization lock set lacks canonical task identity'
      USING ERRCODE = '23514';
  END IF;
  lock_sha := build_control.lock_set_sha256(canonical_locks);
  expected_sha := encode(sha256(convert_to(jsonb_build_object(
    'admission_id', p_admission_id,
    'authorization_record_id', p_authorization_record_id,
    'authorization_version', p_authorization_version,
    'authorization_semantic_version', p_authorization_semantic_version,
    'program_id', p_program_id,
    'wave_id', p_wave_id,
    'control_epoch', p_control_epoch,
    'task_id', p_task_id,
    'task_version', p_task_version,
    'action_class', p_action_class,
    'source_commit', p_source_commit,
    'source_tree', p_source_tree,
    'baseline_sha256', p_baseline_sha256,
    'dependency_sha256', p_dependency_sha256,
    'compatibility_sha256', p_compatibility_sha256,
    'lock_set_sha256', lock_sha,
    'valid_from_utc', to_char(
      p_valid_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ),
    'expires_at_utc', to_char(
      p_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ),
    'maximum_lease_seconds', p_maximum_lease_seconds
  )::text, 'UTF8')), 'hex');
  SELECT * INTO existing FROM build_control.coordinator_authority_admissions
  WHERE admission_id = p_admission_id;
  IF FOUND THEN
    IF existing.admission_sha256 IS DISTINCT FROM expected_sha THEN
      RAISE EXCEPTION 'contradictory coordinator authority replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing.admission_sha256;
  END IF;
  IF build_control.coordinator_dependency_sha256(p_task_id) IS DISTINCT FROM p_dependency_sha256 THEN
    RAISE EXCEPTION 'authorization dependency state is stale'
      USING ERRCODE = '55000';
  END IF;
  INSERT INTO build_control.coordinator_authority_admissions (
    admission_id, authorization_record_id, authorization_version,
    authorization_semantic_version, program_id, wave_id, control_epoch,
    task_id, task_version, action_class, source_commit, source_tree,
    baseline_sha256, dependency_sha256, compatibility_sha256,
    lock_set_sha256, valid_from, expires_at, maximum_lease_seconds,
    admission_sha256
  ) VALUES (
    p_admission_id, p_authorization_record_id, p_authorization_version,
    p_authorization_semantic_version, p_program_id, p_wave_id, p_control_epoch,
    p_task_id, p_task_version, p_action_class, p_source_commit, p_source_tree,
    p_baseline_sha256, p_dependency_sha256, p_compatibility_sha256,
    lock_sha, p_valid_from, p_expires_at, p_maximum_lease_seconds,
    expected_sha
  );
  RETURN expected_sha;
END;
$function$;

CREATE FUNCTION build_control.revoke_coordinator_authority(
  p_authorization_record_id text,
  p_authorization_version integer,
  p_task_id text,
  p_reason_sha256 text
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  existing build_control.coordinator_authority_revocations;
  database_now timestamptz := clock_timestamp();
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_authorization_record_id IS NULL OR
    p_authorization_version IS NULL OR
    p_task_id IS NULL OR
    p_reason_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_authorization_version < 1 OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_reason_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    (SELECT program_id || ':' || wave_id FROM build_control.coordinator_authority_admissions
      WHERE authorization_record_id = p_authorization_record_id
        AND authorization_version = p_authorization_version AND task_id = p_task_id), 0));
  database_now := clock_timestamp();
  SELECT * INTO existing FROM build_control.coordinator_authority_revocations
  WHERE authorization_record_id = p_authorization_record_id
    AND authorization_version = p_authorization_version
    AND task_id = p_task_id;
  IF FOUND THEN
    IF existing.reason_sha256 IS DISTINCT FROM p_reason_sha256 THEN
      RAISE EXCEPTION 'contradictory coordinator revocation replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing.effective_at;
  END IF;
  INSERT INTO build_control.coordinator_authority_revocations (
    authorization_record_id, authorization_version, task_id,
    reason_sha256, effective_at
  ) VALUES (
    p_authorization_record_id, p_authorization_version, p_task_id,
    p_reason_sha256, database_now
  );
  RETURN database_now;
END;
$function$;

CREATE FUNCTION build_control.coordinator_append_event(
  p_lease_id text,
  p_event_kind build_control.coordinator_event_kind,
  p_idempotency_key text,
  p_request_sha256 text,
  p_expires_at timestamptz,
  p_checkpoint_boundary text DEFAULT NULL,
  p_checkpoint_payload_sha256 text DEFAULT NULL,
  p_remaining_budget integer DEFAULT NULL,
  p_ambiguous_effect boolean DEFAULT NULL,
  p_pause_mode build_control.coordinator_pause_mode DEFAULT NULL,
  p_heartbeat_extend_seconds integer DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  lease_row build_control.coordinator_leases;
  existing build_control.coordinator_lease_events;
  current_head build_control.coordinator_lease_events;
  next_sequence integer;
  database_now timestamptz := clock_timestamp();
  event_id_value text;
BEGIN
  SELECT * INTO existing FROM build_control.coordinator_lease_events
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF existing.lease_id IS DISTINCT FROM p_lease_id
      OR existing.event_kind IS DISTINCT FROM p_event_kind
      OR existing.request_sha256 IS DISTINCT FROM p_request_sha256
      OR existing.expires_at IS DISTINCT FROM p_expires_at
      OR existing.checkpoint_boundary IS DISTINCT FROM p_checkpoint_boundary
      OR existing.checkpoint_payload_sha256
        IS DISTINCT FROM p_checkpoint_payload_sha256
      OR existing.remaining_budget IS DISTINCT FROM p_remaining_budget
      OR existing.ambiguous_effect IS DISTINCT FROM p_ambiguous_effect
      OR existing.pause_mode IS DISTINCT FROM p_pause_mode
      OR existing.heartbeat_extend_seconds IS DISTINCT FROM p_heartbeat_extend_seconds
    THEN
      RAISE EXCEPTION 'contradictory coordinator event replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing.event_id;
  END IF;
  SELECT * INTO lease_row FROM build_control.coordinator_leases
  WHERE lease_id = p_lease_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown coordinator lease' USING ERRCODE = '55000';
  END IF;
  IF p_event_kind IN ('heartbeat', 'checkpoint', 'drain', 'fence', 'released') THEN
    SELECT * INTO current_head FROM build_control.coordinator_lease_heads
    WHERE lease_id = p_lease_id;
    IF NOT FOUND OR current_head.event_kind IN ('released', 'superseded')
      OR database_now >= current_head.expires_at
    THEN
      RAISE EXCEPTION 'coordinator event cannot mutate an expired or terminal lease'
        USING ERRCODE = '55000';
    END IF;
  END IF;
  SELECT coalesce(max(sequence), 0) + 1 INTO next_sequence
  FROM build_control.coordinator_lease_events WHERE lease_id = p_lease_id;
  event_id_value := 'COORD-EVENT-' || encode(sha256(convert_to(
    p_lease_id || ':' || next_sequence::text || ':' || p_request_sha256 ||
    ':' || coalesce(p_heartbeat_extend_seconds::text, 'none'),
    'UTF8'
  )), 'hex');
  INSERT INTO build_control.coordinator_lease_events (
    event_id, lease_id, sequence, event_kind, task_id, attempt_id,
    runtime_generation, leader_fence_token, fence_token,
    authorization_record_id, authorization_version, action_class,
    lock_set_sha256, idempotency_key, request_sha256, database_time,
    expires_at, checkpoint_boundary, checkpoint_payload_sha256,
    remaining_budget, ambiguous_effect, pause_mode, heartbeat_extend_seconds
  ) VALUES (
    event_id_value, p_lease_id, next_sequence, p_event_kind,
    lease_row.task_id, lease_row.attempt_id, lease_row.runtime_generation,
    lease_row.leader_fence_token, lease_row.fence_token,
    lease_row.authorization_record_id, lease_row.authorization_version,
    lease_row.action_class, lease_row.lock_set_sha256,
    p_idempotency_key, p_request_sha256, database_now, p_expires_at,
    p_checkpoint_boundary, p_checkpoint_payload_sha256,
    p_remaining_budget, p_ambiguous_effect, p_pause_mode, p_heartbeat_extend_seconds
  );
  RETURN event_id_value;
END;
$function$;

CREATE FUNCTION build_control.coordinator_assert_admission(
  p_admission_id text,
  p_program_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_task_id text,
  p_task_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_database_now timestamptz
)
RETURNS build_control.coordinator_authority_admissions
LANGUAGE plpgsql
STABLE
STRICT
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  admission build_control.coordinator_authority_admissions;
  policy build_control.coordinator_wave_policies;
  task_head build_control.task_versions;
BEGIN
  SELECT * INTO admission
  FROM build_control.coordinator_authority_admissions
  WHERE admission_id = p_admission_id;
  IF NOT FOUND
    OR admission.program_id IS DISTINCT FROM p_program_id
    OR admission.wave_id IS DISTINCT FROM p_wave_id
    OR admission.control_epoch IS DISTINCT FROM p_control_epoch
    OR admission.task_id IS DISTINCT FROM p_task_id
    OR admission.task_version IS DISTINCT FROM p_task_version
    OR admission.action_class IS DISTINCT FROM p_action_class
    OR admission.lock_set_sha256 IS DISTINCT FROM p_lock_set_sha256
  THEN
    RAISE EXCEPTION 'stale or mismatched coordinator admission'
      USING ERRCODE = '55000';
  END IF;
  IF p_database_now < admission.valid_from
    OR p_database_now >= admission.expires_at
    OR EXISTS (
      SELECT 1 FROM build_control.coordinator_authority_revocations AS revoked
      WHERE revoked.authorization_record_id = admission.authorization_record_id
        AND revoked.authorization_version = admission.authorization_version
        AND revoked.task_id = admission.task_id
        AND revoked.effective_at <= p_database_now
    )
  THEN
    RAISE EXCEPTION 'coordinator authorization is not currently valid'
      USING ERRCODE = '55000';
  END IF;
  SELECT * INTO policy FROM build_control.coordinator_wave_policies
  WHERE program_id = p_program_id AND wave_id = p_wave_id
    AND control_epoch = p_control_epoch;
  IF NOT FOUND
    OR policy.source_commit IS DISTINCT FROM admission.source_commit
    OR policy.source_tree IS DISTINCT FROM admission.source_tree
    OR policy.baseline_sha256 IS DISTINCT FROM admission.baseline_sha256
    OR policy.compatibility_sha256 IS DISTINCT FROM admission.compatibility_sha256
  THEN
    RAISE EXCEPTION 'coordinator policy or baseline mismatch'
      USING ERRCODE = '55000';
  END IF;
  IF build_control.coordinator_dependency_sha256(p_task_id)
      IS DISTINCT FROM admission.dependency_sha256
  THEN
    RAISE EXCEPTION 'coordinator dependency state is stale'
      USING ERRCODE = '55000';
  END IF;
  SELECT * INTO task_head FROM build_control.task_heads WHERE task_id = p_task_id;
  IF NOT FOUND OR task_head.version IS DISTINCT FROM p_task_version
    OR task_head.status <> 'planned'
  THEN
    RAISE EXCEPTION 'coordinator task head is stale or not claimable'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM build_control.wave_heads AS head
    JOIN build_control.wave_identities AS identity USING (wave_id)
    WHERE identity.program_id = p_program_id
      AND identity.wave_id = p_wave_id
      AND identity.control_epoch = p_control_epoch
      AND head.status = 'active' AND head.frozen
  ) OR NOT EXISTS (
    SELECT 1 FROM build_control.project_eligible_set(p_wave_id, p_control_epoch)
    WHERE task_id = p_task_id AND task_version = p_task_version
  ) THEN
    RAISE EXCEPTION 'wave, dependency, or eligibility state rejects claim'
      USING ERRCODE = '55000';
  END IF;
  RETURN admission;
END;
$function$;

CREATE FUNCTION build_control.acquire_coordinator_leader(
  p_admission_id text,
  p_program_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_task_id text,
  p_task_version integer,
  p_attempt_id text,
  p_coordinator_id text,
  p_runtime_generation bigint,
  p_action_class text,
  p_lock_claims text[],
  p_lease_seconds integer,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS build_control.coordinator_leases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  database_now timestamptz;
  canonical_locks text[];
  behavior_sha text;
  lock_sha text;
  admission build_control.coordinator_authority_admissions;
  existing build_control.coordinator_leases;
  prior_leader record;
  next_generation bigint;
  new_fence bigint;
  lease_id_value text;
  expires_value timestamptz;
  claim text;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_admission_id IS NULL OR
    p_program_id IS NULL OR
    p_wave_id IS NULL OR
    p_control_epoch IS NULL OR
    p_task_id IS NULL OR
    p_task_version IS NULL OR
    p_attempt_id IS NULL OR
    p_coordinator_id IS NULL OR
    p_runtime_generation IS NULL OR
    p_action_class IS NULL OR
    p_lock_claims IS NULL OR
    p_lease_seconds IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_admission_id !~ '^COORD-ADMISSION-[A-Z0-9-]{3,120}$' OR
    p_program_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_wave_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_control_epoch < 1 OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_task_version < 1 OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_coordinator_id !~ '^COORDINATOR-[A-Z0-9-]{3,120}$' OR
    p_runtime_generation < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_lease_seconds NOT BETWEEN 1 AND 720 OR
    p_idempotency_key !~ '^coord-acquire:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_program_id || ':' || p_wave_id, 0));
  canonical_locks := build_control.canonical_lock_set(p_lock_claims);
  IF NOT ('task:' || lower(p_task_id) = ANY(canonical_locks)) THEN
    RAISE EXCEPTION 'leader claim lacks canonical task lock'
      USING ERRCODE = '23514';
  END IF;
  lock_sha := build_control.lock_set_sha256(canonical_locks);
  behavior_sha := encode(sha256(convert_to(jsonb_build_array(
    'leader', p_admission_id, p_program_id, p_wave_id, p_control_epoch, p_task_id, p_task_version, p_attempt_id, p_coordinator_id, p_runtime_generation, p_action_class, canonical_locks, p_lease_seconds, p_idempotency_key, p_request_sha256)::text, 'UTF8')), 'hex');
  SELECT * INTO existing FROM build_control.coordinator_leases
  WHERE acquisition_idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF existing.acquisition_kind IS DISTINCT FROM 'leader'
      OR existing.acquisition_behavior_sha256 IS DISTINCT FROM behavior_sha
      OR existing.acquisition_request_sha256 IS DISTINCT FROM p_request_sha256
      OR existing.program_id IS DISTINCT FROM p_program_id OR existing.wave_id IS DISTINCT FROM p_wave_id
      OR existing.control_epoch IS DISTINCT FROM p_control_epoch OR existing.task_id IS DISTINCT FROM p_task_id
      OR existing.task_version IS DISTINCT FROM p_task_version
      OR existing.attempt_id IS DISTINCT FROM p_attempt_id
      OR existing.coordinator_id IS DISTINCT FROM p_coordinator_id
      OR existing.runtime_generation IS DISTINCT FROM p_runtime_generation
      OR existing.admission_id IS DISTINCT FROM p_admission_id
      OR existing.action_class IS DISTINCT FROM p_action_class
      OR existing.lock_set_sha256 IS DISTINCT FROM lock_sha
    THEN
      RAISE EXCEPTION 'contradictory leader acquisition replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing;
  END IF;
  database_now := clock_timestamp();
  admission := build_control.coordinator_assert_admission(
    p_admission_id, p_program_id, p_wave_id, p_control_epoch,
    p_task_id, p_task_version, p_action_class, lock_sha, database_now
  );
  IF p_lease_seconds < 1
    OR p_lease_seconds > admission.maximum_lease_seconds
  THEN
    RAISE EXCEPTION 'lease duration exceeds admitted bound'
      USING ERRCODE = '22023';
  END IF;
  SELECT lease.*, head.event_kind, head.expires_at, head.pause_mode
  INTO prior_leader
  FROM build_control.coordinator_leases AS lease
  JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
  WHERE lease.program_id = p_program_id AND lease.wave_id = p_wave_id
    AND lease.control_epoch = p_control_epoch AND lease.leader_lease_id IS NULL
  ORDER BY lease.runtime_generation DESC LIMIT 1;
  next_generation := coalesce(prior_leader.runtime_generation, 0) + 1;
  IF prior_leader.lease_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(prior_leader.lease_id, 0));
    database_now := clock_timestamp();
    admission := build_control.coordinator_assert_admission(
      p_admission_id, p_program_id, p_wave_id, p_control_epoch,
      p_task_id, p_task_version, p_action_class, lock_sha, database_now
    );
    SELECT lease.*, head.event_kind, head.expires_at, head.pause_mode
    INTO prior_leader
    FROM build_control.coordinator_leases AS lease
    JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
    WHERE lease.lease_id = prior_leader.lease_id;
    IF prior_leader.event_kind IN ('drain', 'fence') THEN
      RAISE EXCEPTION 'durable pause requires explicit authorized RESUME'
        USING ERRCODE = '55000';
    END IF;
    IF prior_leader.event_kind NOT IN ('released', 'superseded')
      AND database_now < prior_leader.expires_at
    THEN
      RAISE EXCEPTION 'an authoritative coordinator generation is already active'
        USING ERRCODE = '55P03';
    END IF;
    IF prior_leader.event_kind NOT IN ('released', 'superseded') THEN
      IF prior_leader.task_id <> p_task_id
        OR prior_leader.task_version <> p_task_version
        OR prior_leader.attempt_id <> p_attempt_id
      THEN
        RAISE EXCEPTION 'expired coordinator takeover must preserve task and attempt'
          USING ERRCODE = '55000';
      END IF;
      PERFORM build_control.coordinator_append_event(
        prior_leader.lease_id, 'superseded',
        'coord-event:auto-supersede:' || prior_leader.lease_id,
        encode(sha256(convert_to(
          'expired:' || prior_leader.lease_id || ':' || p_runtime_generation::text,
          'UTF8'
        )), 'hex'),
        prior_leader.expires_at
      );
    END IF;
  END IF;
  IF p_runtime_generation <> next_generation THEN
    RAISE EXCEPTION 'runtime generation is stale or non-monotonic'
      USING ERRCODE = '55000';
  END IF;
  new_fence := nextval('build_control.coordinator_fence_tokens');
  expires_value := least(
    database_now + make_interval(secs => p_lease_seconds),
    admission.expires_at
  );
  lease_id_value := 'COORD-LEASE-' || encode(sha256(convert_to(
    p_program_id || ':' || p_wave_id || ':' || p_control_epoch::text || ':' ||
    p_task_id || ':' || p_attempt_id || ':' || p_runtime_generation::text || ':' ||
    new_fence::text || ':' || p_idempotency_key || ':' || p_request_sha256,
    'UTF8'
  )), 'hex');
  INSERT INTO build_control.coordinator_leases (
    lease_id, leader_lease_id, resume_from_lease_id,
    program_id, wave_id, control_epoch, task_id, task_version, attempt_id,
    coordinator_id, runtime_generation, leader_fence_token, fence_token,
    admission_id, authorization_record_id, authorization_version,
    authorization_semantic_version, action_class, lock_set_sha256,
    acquisition_idempotency_key, acquisition_request_sha256,
    acquired_at, initial_expires_at, acquisition_kind, acquisition_behavior_sha256
  ) VALUES (
    lease_id_value, NULL, NULL,
    p_program_id, p_wave_id, p_control_epoch, p_task_id, p_task_version,
    p_attempt_id, p_coordinator_id, p_runtime_generation, new_fence, new_fence,
    p_admission_id, admission.authorization_record_id,
    admission.authorization_version, admission.authorization_semantic_version,
    p_action_class, lock_sha, p_idempotency_key, p_request_sha256,
    database_now, expires_value, 'leader', behavior_sha
  ) RETURNING * INTO existing;
  FOREACH claim IN ARRAY canonical_locks LOOP
    INSERT INTO build_control.coordinator_lock_claims (
      lease_id, lock_identity, claimed_at
    ) VALUES (lease_id_value, claim, database_now);
  END LOOP;
  PERFORM build_control.coordinator_append_event(
    lease_id_value, 'acquired',
    'coord-event:acquired:' || substr(lease_id_value, 13),
    p_request_sha256, expires_value
  );
  RETURN existing;
END;
$function$;

CREATE FUNCTION build_control.acquire_coordinator_task_lease(
  p_admission_id text,
  p_leader_lease_id text,
  p_program_id text,
  p_wave_id text,
  p_control_epoch bigint,
  p_task_id text,
  p_task_version integer,
  p_attempt_id text,
  p_coordinator_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_action_class text,
  p_lock_claims text[],
  p_lease_seconds integer,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS build_control.coordinator_leases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  database_now timestamptz;
  canonical_locks text[];
  behavior_sha text;
  lock_sha text;
  admission build_control.coordinator_authority_admissions;
  policy build_control.coordinator_wave_policies;
  leader record;
  prior_task record;
  existing build_control.coordinator_leases;
  live_lease record;
  live_locks text[];
  new_fence bigint;
  lease_id_value text;
  expires_value timestamptz;
  claim text;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_admission_id IS NULL OR
    p_leader_lease_id IS NULL OR
    p_program_id IS NULL OR
    p_wave_id IS NULL OR
    p_control_epoch IS NULL OR
    p_task_id IS NULL OR
    p_task_version IS NULL OR
    p_attempt_id IS NULL OR
    p_coordinator_id IS NULL OR
    p_runtime_generation IS NULL OR
    p_leader_fence_token IS NULL OR
    p_action_class IS NULL OR
    p_lock_claims IS NULL OR
    p_lease_seconds IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_admission_id !~ '^COORD-ADMISSION-[A-Z0-9-]{3,120}$' OR
    p_leader_lease_id !~ '^COORD-LEASE-[0-9a-f]{64}$' OR
    p_program_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_wave_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_control_epoch < 1 OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_task_version < 1 OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_coordinator_id !~ '^COORDINATOR-[A-Z0-9-]{3,120}$' OR
    p_runtime_generation < 1 OR
    p_leader_fence_token < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_lease_seconds NOT BETWEEN 1 AND 720 OR
    p_idempotency_key !~ '^coord-acquire:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_program_id || ':' || p_wave_id, 0));
  canonical_locks := build_control.canonical_lock_set(p_lock_claims);
  IF NOT ('task:' || lower(p_task_id) = ANY(canonical_locks)) THEN
    RAISE EXCEPTION 'task lease lacks canonical task lock'
      USING ERRCODE = '23514';
  END IF;
  lock_sha := build_control.lock_set_sha256(canonical_locks);
  behavior_sha := encode(sha256(convert_to(jsonb_build_array(
    'task', p_admission_id, p_leader_lease_id, p_program_id, p_wave_id, p_control_epoch, p_task_id, p_task_version, p_attempt_id, p_coordinator_id, p_runtime_generation, p_leader_fence_token, p_action_class, canonical_locks, p_lease_seconds, p_idempotency_key, p_request_sha256)::text, 'UTF8')), 'hex');
  SELECT * INTO existing FROM build_control.coordinator_leases
  WHERE acquisition_idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF existing.acquisition_kind IS DISTINCT FROM 'task'
      OR existing.acquisition_behavior_sha256 IS DISTINCT FROM behavior_sha
      OR existing.acquisition_request_sha256 IS DISTINCT FROM p_request_sha256
      OR existing.leader_lease_id IS DISTINCT FROM p_leader_lease_id
      OR existing.task_id IS DISTINCT FROM p_task_id OR existing.attempt_id IS DISTINCT FROM p_attempt_id
      OR existing.runtime_generation IS DISTINCT FROM p_runtime_generation
      OR existing.leader_fence_token IS DISTINCT FROM p_leader_fence_token
      OR existing.admission_id IS DISTINCT FROM p_admission_id
      OR existing.program_id IS DISTINCT FROM p_program_id OR existing.wave_id IS DISTINCT FROM p_wave_id
      OR existing.control_epoch IS DISTINCT FROM p_control_epoch
      OR existing.task_version IS DISTINCT FROM p_task_version
      OR existing.coordinator_id IS DISTINCT FROM p_coordinator_id
      OR existing.action_class IS DISTINCT FROM p_action_class
      OR existing.lock_set_sha256 IS DISTINCT FROM lock_sha
    THEN
      RAISE EXCEPTION 'contradictory task-lease acquisition replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing;
  END IF;
  database_now := clock_timestamp();
  admission := build_control.coordinator_assert_admission(
    p_admission_id, p_program_id, p_wave_id, p_control_epoch,
    p_task_id, p_task_version, p_action_class, lock_sha, database_now
  );
  IF p_lease_seconds < 1 OR p_lease_seconds > admission.maximum_lease_seconds THEN
    RAISE EXCEPTION 'lease duration exceeds admitted bound'
      USING ERRCODE = '22023';
  END IF;
  SELECT lease.*, head.event_kind, head.expires_at, head.pause_mode
  INTO leader
  FROM build_control.coordinator_leases AS lease
  JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
  WHERE lease.lease_id = p_leader_lease_id;
  IF leader.lease_id IS NULL THEN
    RAISE EXCEPTION 'leader lease is missing' USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(leader.lease_id, 0));
  database_now := clock_timestamp();
  admission := build_control.coordinator_assert_admission(
    p_admission_id, p_program_id, p_wave_id, p_control_epoch,
    p_task_id, p_task_version, p_action_class, lock_sha, database_now
  );
  SELECT lease.*, head.event_kind, head.expires_at, head.pause_mode
  INTO leader
  FROM build_control.coordinator_leases AS lease
  JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
  WHERE lease.lease_id = p_leader_lease_id;
  IF leader.lease_id IS NULL
    OR leader.leader_lease_id IS NOT NULL
    OR leader.program_id <> p_program_id OR leader.wave_id <> p_wave_id
    OR leader.control_epoch <> p_control_epoch
    OR leader.coordinator_id <> p_coordinator_id
    OR leader.runtime_generation <> p_runtime_generation
    OR leader.leader_fence_token <> p_leader_fence_token
    OR leader.event_kind IN ('released', 'superseded', 'drain', 'fence')
    OR database_now >= leader.expires_at
  THEN
    RAISE EXCEPTION 'leader lease is stale, expired, paused, or mismatched'
      USING ERRCODE = '55000';
  END IF;
  SELECT lease.*, head.event_kind, head.expires_at
  INTO prior_task
  FROM build_control.coordinator_leases AS lease
  JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
  WHERE lease.program_id = p_program_id AND lease.wave_id = p_wave_id
    AND lease.control_epoch = p_control_epoch
    AND lease.runtime_generation = p_runtime_generation
    AND lease.task_id = p_task_id
    AND lease.leader_lease_id IS NOT NULL
  ORDER BY lease.fence_token DESC LIMIT 1;
  IF prior_task.lease_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(prior_task.lease_id, 0));
    database_now := clock_timestamp();
    admission := build_control.coordinator_assert_admission(
      p_admission_id, p_program_id, p_wave_id, p_control_epoch,
      p_task_id, p_task_version, p_action_class, lock_sha, database_now
    );
    SELECT lease.*, head.event_kind, head.expires_at
    INTO prior_task
    FROM build_control.coordinator_leases AS lease
    JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
    WHERE lease.lease_id = prior_task.lease_id;
    IF prior_task.event_kind NOT IN ('released', 'superseded')
      AND database_now < prior_task.expires_at
    THEN
      RAISE EXCEPTION 'canonical task lock overlaps active work'
        USING ERRCODE = '23P01';
    END IF;
    IF prior_task.event_kind NOT IN ('released', 'superseded') THEN
      IF prior_task.task_version <> p_task_version
        OR prior_task.attempt_id <> p_attempt_id
      THEN
        RAISE EXCEPTION 'expired task-lease takeover must preserve immutable attempt'
          USING ERRCODE = '55000';
      END IF;
      PERFORM build_control.coordinator_append_event(
        prior_task.lease_id, 'superseded',
        'coord-event:auto-supersede:' || prior_task.lease_id,
        encode(sha256(convert_to(
          'expired-task:' || prior_task.lease_id || ':' || p_request_sha256,
          'UTF8'
        )), 'hex'), prior_task.expires_at
      );
    END IF;
  END IF;
  SELECT * INTO policy FROM build_control.coordinator_wave_policies
  WHERE program_id = p_program_id AND wave_id = p_wave_id
    AND control_epoch = p_control_epoch;
  IF (SELECT count(*)
      FROM build_control.coordinator_leases AS lease
      JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
      WHERE lease.program_id = p_program_id AND lease.wave_id = p_wave_id
        AND lease.control_epoch = p_control_epoch
        AND lease.runtime_generation = p_runtime_generation
        AND head.event_kind NOT IN ('released', 'superseded')
        AND database_now < head.expires_at) >= policy.concurrency_budget
  THEN
    RAISE EXCEPTION 'frozen-wave concurrency budget exhausted'
      USING ERRCODE = '54000';
  END IF;
  FOR live_lease IN
    SELECT lease.lease_id, lease.leader_lease_id
    FROM build_control.coordinator_leases AS lease
    JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
    WHERE lease.program_id = p_program_id AND lease.wave_id = p_wave_id
      AND lease.control_epoch = p_control_epoch
      AND lease.runtime_generation = p_runtime_generation
      AND head.event_kind NOT IN ('released', 'superseded')
      AND database_now < head.expires_at
  LOOP
    SELECT array_agg(lock_identity ORDER BY lock_identity) INTO live_locks
    FROM build_control.coordinator_lock_claims
    WHERE lease_id = live_lease.lease_id;
    IF build_control.lock_sets_overlap(canonical_locks, live_locks) THEN
      RAISE EXCEPTION 'canonical lock sets overlap active work'
        USING ERRCODE = '23P01';
    END IF;
    IF EXISTS (
      SELECT 1 FROM unnest(live_locks) AS lock_value(lock_identity)
      WHERE lock_value.lock_identity LIKE 'migration:%'
        OR lock_value.lock_identity LIKE 'release:%'
        OR lock_value.lock_identity LIKE 'external:%'
        OR lock_value.lock_identity LIKE 'build-os:%'
    ) OR (live_lease.leader_lease_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM unnest(canonical_locks) AS lock_value(lock_identity)
      WHERE lock_value.lock_identity LIKE 'migration:%'
        OR lock_value.lock_identity LIKE 'release:%'
        OR lock_value.lock_identity LIKE 'external:%'
        OR lock_value.lock_identity LIKE 'build-os:%'
    )) THEN
      RAISE EXCEPTION 'shared migration, release, external, or Build OS domain is serialized'
        USING ERRCODE = '23P01';
    END IF;
  END LOOP;
  -- Re-read both authorities after all acquisition locks and before writes.
  database_now := clock_timestamp();
  PERFORM build_control.coordinator_assert_admission(
    leader.admission_id, leader.program_id, leader.wave_id, leader.control_epoch,
    leader.task_id, leader.task_version, leader.action_class, leader.lock_set_sha256, database_now);
  PERFORM build_control.coordinator_assert_admission(
    p_admission_id, p_program_id, p_wave_id, p_control_epoch, p_task_id, p_task_version,
    p_action_class, lock_sha, database_now);
  IF database_now >= leader.expires_at THEN
    RAISE EXCEPTION 'leader expired before child acquisition' USING ERRCODE = '55000';
  END IF;
  new_fence := nextval('build_control.coordinator_fence_tokens');
  expires_value := least(
    database_now + make_interval(secs => p_lease_seconds),
    admission.expires_at, leader.expires_at
  );
  lease_id_value := 'COORD-LEASE-' || encode(sha256(convert_to(
    p_program_id || ':' || p_wave_id || ':' || p_control_epoch::text || ':' ||
    p_task_id || ':' || p_attempt_id || ':' || p_runtime_generation::text || ':' ||
    new_fence::text || ':' || p_idempotency_key || ':' || p_request_sha256,
    'UTF8'
  )), 'hex');
  INSERT INTO build_control.coordinator_leases (
    lease_id, leader_lease_id, resume_from_lease_id,
    program_id, wave_id, control_epoch, task_id, task_version, attempt_id,
    coordinator_id, runtime_generation, leader_fence_token, fence_token,
    admission_id, authorization_record_id, authorization_version,
    authorization_semantic_version, action_class, lock_set_sha256,
    acquisition_idempotency_key, acquisition_request_sha256,
    acquired_at, initial_expires_at, acquisition_kind, acquisition_behavior_sha256
  ) VALUES (
    lease_id_value, p_leader_lease_id, NULL,
    p_program_id, p_wave_id, p_control_epoch, p_task_id, p_task_version,
    p_attempt_id, p_coordinator_id, p_runtime_generation,
    p_leader_fence_token, new_fence, p_admission_id,
    admission.authorization_record_id, admission.authorization_version,
    admission.authorization_semantic_version, p_action_class, lock_sha,
    p_idempotency_key, p_request_sha256, database_now, expires_value, 'task', behavior_sha
  ) RETURNING * INTO existing;
  FOREACH claim IN ARRAY canonical_locks LOOP
    INSERT INTO build_control.coordinator_lock_claims (
      lease_id, lock_identity, claimed_at
    ) VALUES (lease_id_value, claim, database_now);
  END LOOP;
  PERFORM build_control.coordinator_append_event(
    lease_id_value, 'acquired',
    'coord-event:acquired:' || substr(lease_id_value, 13),
    p_request_sha256, expires_value
  );
  RETURN existing;
END;
$function$;

CREATE FUNCTION build_control.coordinator_find_event_replay(
  p_lease_id text,
  p_event_kind build_control.coordinator_event_kind,
  p_idempotency_key text,
  p_request_sha256 text,
  p_task_id text,
  p_attempt_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_fence_token bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_checkpoint_boundary text DEFAULT NULL,
  p_checkpoint_payload_sha256 text DEFAULT NULL,
  p_remaining_budget integer DEFAULT NULL,
  p_ambiguous_effect boolean DEFAULT NULL,
  p_pause_mode build_control.coordinator_pause_mode DEFAULT NULL,
  p_heartbeat_extend_seconds integer DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  existing build_control.coordinator_lease_events;
BEGIN
  -- Validate behavior before a historic receipt can bypass live-state checks.
  -- Identity never depends on the current clock or a recomputed expiry.
  IF array_position(ARRAY[p_lease_id, p_event_kind::text, p_task_id, p_attempt_id,
      p_runtime_generation::text, p_leader_fence_token::text, p_fence_token::text,
      p_authorization_record_id, p_authorization_version::text, p_action_class,
      p_lock_set_sha256, p_idempotency_key, p_request_sha256], NULL) IS NOT NULL
    OR p_idempotency_key !~ '^coord-event:[a-zA-Z0-9:_-]{3,180}$'
    OR p_request_sha256 !~ '^[0-9a-f]{64}$'
    OR p_lock_set_sha256 !~ '^[0-9a-f]{64}$'
  THEN
    RAISE EXCEPTION 'invalid coordinator replay identity' USING ERRCODE = '22023';
  END IF;
  IF p_event_kind IN ('checkpoint', 'drain', 'fence') AND (
      p_checkpoint_boundary IS NULL
      OR p_checkpoint_boundary !~ '^BOUNDARY-[A-Z0-9-]{3,120}$'
      OR p_checkpoint_payload_sha256 IS NULL
      OR p_checkpoint_payload_sha256 !~ '^[0-9a-f]{64}$'
      OR p_remaining_budget IS NULL OR p_remaining_budget < 0
      OR p_ambiguous_effect IS NULL)
    OR p_event_kind IN ('drain', 'fence') AND (
      p_pause_mode IS NULL
      OR p_pause_mode::text <> upper(p_event_kind::text))
    OR p_event_kind = 'heartbeat' AND (
      p_heartbeat_extend_seconds IS NULL OR p_heartbeat_extend_seconds < 1)
  THEN
    RAISE EXCEPTION 'invalid coordinator replay behavior' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO existing FROM build_control.coordinator_lease_events
  WHERE idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF existing.lease_id IS DISTINCT FROM p_lease_id
    OR existing.event_kind IS DISTINCT FROM p_event_kind
    OR existing.request_sha256 IS DISTINCT FROM p_request_sha256
    OR existing.task_id IS DISTINCT FROM p_task_id
    OR existing.attempt_id IS DISTINCT FROM p_attempt_id
    OR existing.runtime_generation IS DISTINCT FROM p_runtime_generation
    OR existing.leader_fence_token IS DISTINCT FROM p_leader_fence_token
    OR existing.fence_token IS DISTINCT FROM p_fence_token
    OR existing.authorization_record_id IS DISTINCT FROM p_authorization_record_id
    OR existing.authorization_version IS DISTINCT FROM p_authorization_version
    OR existing.action_class IS DISTINCT FROM p_action_class
    OR existing.lock_set_sha256 IS DISTINCT FROM p_lock_set_sha256
    OR existing.checkpoint_boundary IS DISTINCT FROM p_checkpoint_boundary
    OR existing.checkpoint_payload_sha256 IS DISTINCT FROM p_checkpoint_payload_sha256
    OR existing.remaining_budget IS DISTINCT FROM p_remaining_budget
    OR existing.ambiguous_effect IS DISTINCT FROM p_ambiguous_effect
    OR existing.pause_mode IS DISTINCT FROM p_pause_mode
    OR existing.heartbeat_extend_seconds IS DISTINCT FROM p_heartbeat_extend_seconds
  THEN
    RAISE EXCEPTION 'contradictory coordinator mutation replay'
      USING ERRCODE = '23514';
  END IF;
  RETURN existing.event_id;
END;
$function$;

CREATE FUNCTION build_control.coordinator_assert_mutation_context(
  p_lease_id text,
  p_task_id text,
  p_attempt_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_fence_token bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_allow_paused boolean DEFAULT false
)
RETURNS build_control.coordinator_runtime_state
LANGUAGE plpgsql
VOLATILE
STRICT
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  database_now timestamptz := clock_timestamp();
  state build_control.coordinator_runtime_state;
  leader_state build_control.coordinator_runtime_state;
  admission build_control.coordinator_authority_admissions;
  actual_lock_sha text;
BEGIN
  SELECT * INTO state FROM build_control.coordinator_runtime_state
  WHERE lease_id = p_lease_id;
  IF NOT FOUND
    OR state.task_id IS DISTINCT FROM p_task_id
    OR state.attempt_id IS DISTINCT FROM p_attempt_id
    OR state.runtime_generation IS DISTINCT FROM p_runtime_generation
    OR state.leader_fence_token IS DISTINCT FROM p_leader_fence_token
    OR state.fence_token IS DISTINCT FROM p_fence_token
    OR state.authorization_record_id IS DISTINCT FROM p_authorization_record_id
    OR state.authorization_version IS DISTINCT FROM p_authorization_version
    OR state.action_class IS DISTINCT FROM p_action_class
    OR state.lock_set_sha256 IS DISTINCT FROM p_lock_set_sha256
  THEN
    RAISE EXCEPTION 'stale, wrong-owner, wrong-task, wrong-generation, or wrong-fence mutation'
      USING ERRCODE = '55000';
  END IF;
  SELECT build_control.lock_set_sha256(array_agg(lock_identity ORDER BY lock_identity))
  INTO actual_lock_sha
  FROM build_control.coordinator_lock_claims WHERE lease_id = p_lease_id;
  IF actual_lock_sha IS DISTINCT FROM state.lock_set_sha256 THEN
    RAISE EXCEPTION 'canonical lock ownership is incomplete or contradictory'
      USING ERRCODE = '23514';
  END IF;
  IF state.event_kind IN ('released', 'superseded')
    OR database_now >= state.expires_at
    OR (NOT p_allow_paused AND state.event_kind IN ('drain', 'fence'))
  THEN
    RAISE EXCEPTION 'lease is expired, released, superseded, or paused'
      USING ERRCODE = '55000';
  END IF;
  SELECT * INTO admission FROM build_control.coordinator_authority_admissions
  WHERE admission_id = state.admission_id;
  IF NOT FOUND OR database_now < admission.valid_from
    OR database_now >= admission.expires_at
    OR admission.authorization_record_id <> p_authorization_record_id
    OR admission.authorization_version <> p_authorization_version
    OR admission.baseline_sha256 IS DISTINCT FROM (
      SELECT baseline_sha256 FROM build_control.coordinator_wave_policies
      WHERE program_id = state.program_id AND wave_id = state.wave_id
        AND control_epoch = state.control_epoch
    )
    OR admission.compatibility_sha256 IS DISTINCT FROM (
      SELECT compatibility_sha256 FROM build_control.coordinator_wave_policies
      WHERE program_id = state.program_id AND wave_id = state.wave_id
        AND control_epoch = state.control_epoch
    )
    OR admission.dependency_sha256
      IS DISTINCT FROM build_control.coordinator_dependency_sha256(state.task_id)
    OR EXISTS (
      SELECT 1 FROM build_control.coordinator_authority_revocations AS revoked
      WHERE revoked.authorization_record_id = p_authorization_record_id
        AND revoked.authorization_version = p_authorization_version
        AND revoked.task_id = state.task_id
        AND revoked.effective_at <= database_now
    )
  THEN
    RAISE EXCEPTION 'authorization, baseline, dependency, or compatibility state is stale'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_heads
    WHERE task_id = state.task_id AND version = state.task_version
      AND status = 'planned'
  ) THEN
    RAISE EXCEPTION 'task head changed after lease acquisition'
      USING ERRCODE = '55000';
  END IF;
  PERFORM build_control.coordinator_assert_admission(
    state.admission_id, state.program_id, state.wave_id, state.control_epoch,
    state.task_id, state.task_version, state.action_class, state.lock_set_sha256, database_now);
  IF state.leader_lease_id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM build_control.coordinator_leases AS newer
      WHERE newer.program_id = state.program_id AND newer.wave_id = state.wave_id
        AND newer.control_epoch = state.control_epoch
        AND newer.leader_lease_id IS NULL
        AND newer.runtime_generation > state.runtime_generation
    ) THEN
      RAISE EXCEPTION 'newer coordinator generation fences this mutation'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM build_control.coordinator_leases AS newer_task
      WHERE newer_task.program_id = state.program_id
        AND newer_task.wave_id = state.wave_id
        AND newer_task.control_epoch = state.control_epoch
        AND newer_task.task_id = state.task_id
        AND newer_task.runtime_generation = state.runtime_generation
        AND newer_task.leader_lease_id IS NOT NULL
        AND newer_task.fence_token > state.fence_token
    ) THEN
      RAISE EXCEPTION 'newer task fence rejects this old-worker mutation'
        USING ERRCODE = '55000';
    END IF;
    SELECT * INTO leader_state FROM build_control.coordinator_runtime_state
    WHERE lease_id = state.leader_lease_id;
    IF NOT FOUND
      OR leader_state.runtime_generation <> state.runtime_generation
      OR leader_state.leader_fence_token <> state.leader_fence_token
      OR leader_state.event_kind IN ('released', 'superseded', 'drain', 'fence')
      OR database_now >= leader_state.expires_at
    THEN
      RAISE EXCEPTION 'authoritative leader no longer permits this mutation'
        USING ERRCODE = '55000';
    END IF;
    PERFORM build_control.coordinator_assert_admission(
      leader_state.admission_id, leader_state.program_id, leader_state.wave_id, leader_state.control_epoch,
      leader_state.task_id, leader_state.task_version, leader_state.action_class, leader_state.lock_set_sha256, database_now);
  END IF;
  RETURN state;
END;
$function$;

CREATE FUNCTION build_control.heartbeat_coordinator_lease(
  p_lease_id text,
  p_task_id text,
  p_attempt_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_fence_token bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_extend_seconds integer,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  replay text;
  state build_control.coordinator_runtime_state;
  admission build_control.coordinator_authority_admissions;
  leader_expiry timestamptz;
  database_now timestamptz;
  expires_value timestamptz;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_lease_id IS NULL OR
    p_task_id IS NULL OR
    p_attempt_id IS NULL OR
    p_runtime_generation IS NULL OR
    p_leader_fence_token IS NULL OR
    p_fence_token IS NULL OR
    p_authorization_record_id IS NULL OR
    p_authorization_version IS NULL OR
    p_action_class IS NULL OR
    p_lock_set_sha256 IS NULL OR
    p_extend_seconds IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_lease_id !~ '^COORD-LEASE-[0-9a-f]{64}$' OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_runtime_generation < 1 OR
    p_leader_fence_token < 1 OR
    p_fence_token < 1 OR
    p_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_authorization_version < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_lock_set_sha256 !~ '^[0-9a-f]{64}$' OR
    p_extend_seconds NOT BETWEEN 1 AND 720 OR
    p_idempotency_key !~ '^coord-event:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    (SELECT program_id || ':' || wave_id FROM build_control.coordinator_leases
      WHERE lease_id = p_lease_id), 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_lease_id, 0));
  replay := build_control.coordinator_find_event_replay(
    p_lease_id, 'heartbeat', p_idempotency_key, p_request_sha256,
    p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256,
    NULL, NULL, NULL, NULL, NULL, p_extend_seconds
  );
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  state := build_control.coordinator_assert_mutation_context(
    p_lease_id, p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256, false
  );
  SELECT * INTO admission FROM build_control.coordinator_authority_admissions
  WHERE admission_id = state.admission_id;
  IF p_extend_seconds < 1 OR p_extend_seconds > admission.maximum_lease_seconds THEN
    RAISE EXCEPTION 'heartbeat extension exceeds admitted bound'
      USING ERRCODE = '22023';
  END IF;
  database_now := clock_timestamp();
  IF state.leader_lease_id IS NOT NULL THEN
    SELECT expires_at INTO leader_expiry
    FROM build_control.coordinator_lease_heads
    WHERE lease_id = state.leader_lease_id;
  END IF;
  expires_value := least(
    database_now + make_interval(secs => p_extend_seconds),
    admission.expires_at,
    coalesce(leader_expiry, admission.expires_at)
  );
  RETURN build_control.coordinator_append_event(
    p_lease_id, 'heartbeat', p_idempotency_key, p_request_sha256,
    expires_value, NULL, NULL, NULL, NULL, NULL, p_extend_seconds
  );
END;
$function$;

CREATE FUNCTION build_control.checkpoint_coordinator_lease(
  p_lease_id text,
  p_task_id text,
  p_attempt_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_fence_token bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_checkpoint_boundary text,
  p_checkpoint_payload_sha256 text,
  p_remaining_budget integer,
  p_ambiguous_effect boolean,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  replay text;
  state build_control.coordinator_runtime_state;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_lease_id IS NULL OR
    p_task_id IS NULL OR
    p_attempt_id IS NULL OR
    p_runtime_generation IS NULL OR
    p_leader_fence_token IS NULL OR
    p_fence_token IS NULL OR
    p_authorization_record_id IS NULL OR
    p_authorization_version IS NULL OR
    p_action_class IS NULL OR
    p_lock_set_sha256 IS NULL OR
    p_checkpoint_boundary IS NULL OR
    p_checkpoint_payload_sha256 IS NULL OR
    p_remaining_budget IS NULL OR
    p_ambiguous_effect IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_lease_id !~ '^COORD-LEASE-[0-9a-f]{64}$' OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_runtime_generation < 1 OR
    p_leader_fence_token < 1 OR
    p_fence_token < 1 OR
    p_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_authorization_version < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_lock_set_sha256 !~ '^[0-9a-f]{64}$' OR
    p_checkpoint_boundary !~ '^BOUNDARY-[A-Z0-9-]{3,120}$' OR
    p_checkpoint_payload_sha256 !~ '^[0-9a-f]{64}$' OR
    p_remaining_budget < 0 OR
    p_idempotency_key !~ '^coord-event:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    (SELECT program_id || ':' || wave_id FROM build_control.coordinator_leases
      WHERE lease_id = p_lease_id), 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_lease_id, 0));
  replay := build_control.coordinator_find_event_replay(
    p_lease_id, 'checkpoint', p_idempotency_key, p_request_sha256,
    p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256,
    p_checkpoint_boundary, p_checkpoint_payload_sha256,
    p_remaining_budget, p_ambiguous_effect, NULL, NULL
  );
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  state := build_control.coordinator_assert_mutation_context(
    p_lease_id, p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256, false
  );
  RETURN build_control.coordinator_append_event(
    p_lease_id, 'checkpoint', p_idempotency_key, p_request_sha256,
    state.expires_at, p_checkpoint_boundary, p_checkpoint_payload_sha256,
    p_remaining_budget, p_ambiguous_effect, NULL
  );
END;
$function$;

CREATE FUNCTION build_control.pause_coordinator(
  p_lease_id text,
  p_task_id text,
  p_attempt_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_fence_token bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_pause_mode build_control.coordinator_pause_mode,
  p_checkpoint_boundary text,
  p_checkpoint_payload_sha256 text,
  p_remaining_budget integer,
  p_ambiguous_effect boolean,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  replay text;
  state build_control.coordinator_runtime_state;
  event_kind_value build_control.coordinator_event_kind;
  child_lease_id text;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_lease_id IS NULL OR
    p_task_id IS NULL OR
    p_attempt_id IS NULL OR
    p_runtime_generation IS NULL OR
    p_leader_fence_token IS NULL OR
    p_fence_token IS NULL OR
    p_authorization_record_id IS NULL OR
    p_authorization_version IS NULL OR
    p_action_class IS NULL OR
    p_lock_set_sha256 IS NULL OR
    p_pause_mode IS NULL OR
    p_checkpoint_boundary IS NULL OR
    p_checkpoint_payload_sha256 IS NULL OR
    p_remaining_budget IS NULL OR
    p_ambiguous_effect IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_lease_id !~ '^COORD-LEASE-[0-9a-f]{64}$' OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_runtime_generation < 1 OR
    p_leader_fence_token < 1 OR
    p_fence_token < 1 OR
    p_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_authorization_version < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_lock_set_sha256 !~ '^[0-9a-f]{64}$' OR
    p_checkpoint_boundary !~ '^BOUNDARY-[A-Z0-9-]{3,120}$' OR
    p_checkpoint_payload_sha256 !~ '^[0-9a-f]{64}$' OR
    p_remaining_budget < 0 OR
    p_idempotency_key !~ '^coord-event:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  event_kind_value := CASE WHEN p_pause_mode = 'DRAIN'
    THEN 'drain'::build_control.coordinator_event_kind
    ELSE 'fence'::build_control.coordinator_event_kind END;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    (SELECT program_id || ':' || wave_id
     FROM build_control.coordinator_leases WHERE lease_id = p_lease_id), 0
  ));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_lease_id, 0));
  FOR child_lease_id IN
    SELECT lease.lease_id
    FROM build_control.coordinator_leases AS lease
    JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
    WHERE lease.leader_lease_id = p_lease_id
      AND head.event_kind NOT IN ('released', 'superseded')
      AND clock_timestamp() < head.expires_at
    ORDER BY lease.lease_id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(child_lease_id, 0));
  END LOOP;
  replay := build_control.coordinator_find_event_replay(
    p_lease_id, event_kind_value, p_idempotency_key, p_request_sha256,
    p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256,
    p_checkpoint_boundary, p_checkpoint_payload_sha256,
    p_remaining_budget, p_ambiguous_effect, p_pause_mode, NULL
  );
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  state := build_control.coordinator_assert_mutation_context(
    p_lease_id, p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256, false
  );
  IF state.leader_lease_id IS NOT NULL THEN
    RAISE EXCEPTION 'only the authoritative leader may pause a generation'
      USING ERRCODE = '42501';
  END IF;
  RETURN build_control.coordinator_append_event(
    p_lease_id, event_kind_value, p_idempotency_key, p_request_sha256,
    state.expires_at, p_checkpoint_boundary, p_checkpoint_payload_sha256,
    p_remaining_budget, p_ambiguous_effect, p_pause_mode
  );
END;
$function$;

CREATE FUNCTION build_control.release_coordinator_lease(
  p_lease_id text,
  p_task_id text,
  p_attempt_id text,
  p_runtime_generation bigint,
  p_leader_fence_token bigint,
  p_fence_token bigint,
  p_authorization_record_id text,
  p_authorization_version integer,
  p_action_class text,
  p_lock_set_sha256 text,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  replay text;
  state build_control.coordinator_runtime_state;
  lease_scope record;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_lease_id IS NULL OR
    p_task_id IS NULL OR
    p_attempt_id IS NULL OR
    p_runtime_generation IS NULL OR
    p_leader_fence_token IS NULL OR
    p_fence_token IS NULL OR
    p_authorization_record_id IS NULL OR
    p_authorization_version IS NULL OR
    p_action_class IS NULL OR
    p_lock_set_sha256 IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_lease_id !~ '^COORD-LEASE-[0-9a-f]{64}$' OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_runtime_generation < 1 OR
    p_leader_fence_token < 1 OR
    p_fence_token < 1 OR
    p_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_authorization_version < 1 OR
    p_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_lock_set_sha256 !~ '^[0-9a-f]{64}$' OR
    p_idempotency_key !~ '^coord-event:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  SELECT program_id, wave_id INTO lease_scope
  FROM build_control.coordinator_leases WHERE lease_id = p_lease_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown coordinator lease' USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    lease_scope.program_id || ':' || lease_scope.wave_id, 0
  ));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_lease_id, 0));
  replay := build_control.coordinator_find_event_replay(
    p_lease_id, 'released', p_idempotency_key, p_request_sha256,
    p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256
  );
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  state := build_control.coordinator_assert_mutation_context(
    p_lease_id, p_task_id, p_attempt_id, p_runtime_generation,
    p_leader_fence_token, p_fence_token, p_authorization_record_id,
    p_authorization_version, p_action_class, p_lock_set_sha256, false
  );
  IF state.leader_lease_id IS NULL AND EXISTS (
    SELECT 1 FROM build_control.coordinator_runtime_state AS task_state
    WHERE task_state.leader_lease_id = p_lease_id
      AND task_state.event_kind NOT IN ('released', 'superseded')
      AND clock_timestamp() < task_state.expires_at
  ) THEN
    RAISE EXCEPTION 'leader cannot release while a child lease remains live'
      USING ERRCODE = '55000';
  END IF;
  RETURN build_control.coordinator_append_event(
    p_lease_id, 'released', p_idempotency_key, p_request_sha256,
    state.expires_at
  );
END;
$function$;

CREATE FUNCTION build_control.resume_coordinator(
  p_paused_lease_id text,
  p_task_id text,
  p_attempt_id text,
  p_old_runtime_generation bigint,
  p_old_leader_fence_token bigint,
  p_old_fence_token bigint,
  p_old_authorization_record_id text,
  p_old_authorization_version integer,
  p_old_action_class text,
  p_old_lock_set_sha256 text,
  p_new_admission_id text,
  p_coordinator_id text,
  p_new_runtime_generation bigint,
  p_new_lock_claims text[],
  p_lease_seconds integer,
  p_resolved_hold_evidence_sha256 text,
  p_ambiguous_effect_reconciled boolean,
  p_idempotency_key text,
  p_request_sha256 text
)
RETURNS build_control.coordinator_leases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
SET row_security = off
AS $function$
DECLARE
  old_lease build_control.coordinator_leases;
  paused_head build_control.coordinator_lease_events;
  new_admission build_control.coordinator_authority_admissions;
  existing build_control.coordinator_leases;
  canonical_locks text[];
  behavior_sha text;
  lock_sha text;
  database_now timestamptz;
  expected_generation bigint;
  new_fence bigint;
  new_lease_id text;
  expires_value timestamptz;
  claim text;
BEGIN
  -- Advisory locks require fresh command snapshots; stronger isolation is rejected.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'coordinator operations require READ COMMITTED isolation' USING ERRCODE = '0A000';
  END IF;
  IF p_paused_lease_id IS NULL OR
    p_task_id IS NULL OR
    p_attempt_id IS NULL OR
    p_old_runtime_generation IS NULL OR
    p_old_leader_fence_token IS NULL OR
    p_old_fence_token IS NULL OR
    p_old_authorization_record_id IS NULL OR
    p_old_authorization_version IS NULL OR
    p_old_action_class IS NULL OR
    p_old_lock_set_sha256 IS NULL OR
    p_new_admission_id IS NULL OR
    p_coordinator_id IS NULL OR
    p_new_runtime_generation IS NULL OR
    p_new_lock_claims IS NULL OR
    p_lease_seconds IS NULL OR
    p_resolved_hold_evidence_sha256 IS NULL OR
    p_ambiguous_effect_reconciled IS NULL OR
    p_idempotency_key IS NULL OR
    p_request_sha256 IS NULL THEN
    RAISE EXCEPTION 'required coordinator argument is NULL' USING ERRCODE = '22023';
  END IF;
  IF p_paused_lease_id !~ '^COORD-LEASE-[0-9a-f]{64}$' OR
    p_task_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_attempt_id !~ '^ATTEMPT-[A-Z0-9-]{3,120}$' OR
    p_old_runtime_generation < 1 OR
    p_old_leader_fence_token < 1 OR
    p_old_fence_token < 1 OR
    p_old_authorization_record_id !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$' OR
    p_old_authorization_version < 1 OR
    p_old_action_class !~ '^A_[A-Z0-9_]{2,80}$' OR
    p_old_lock_set_sha256 !~ '^[0-9a-f]{64}$' OR
    p_new_admission_id !~ '^COORD-ADMISSION-[A-Z0-9-]{3,120}$' OR
    p_coordinator_id !~ '^COORDINATOR-[A-Z0-9-]{3,120}$' OR
    p_new_runtime_generation < 1 OR
    p_lease_seconds NOT BETWEEN 1 AND 720 OR
    p_resolved_hold_evidence_sha256 !~ '^[0-9a-f]{64}$' OR
    p_idempotency_key !~ '^coord-acquire:[a-zA-Z0-9:_-]{3,180}$' OR
    p_request_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid coordinator argument range or format' USING ERRCODE = '22023';
  END IF;
  canonical_locks := build_control.canonical_lock_set(p_new_lock_claims);
  lock_sha := build_control.lock_set_sha256(canonical_locks);
  SELECT * INTO old_lease FROM build_control.coordinator_leases
  WHERE lease_id = p_paused_lease_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'paused coordinator lease is missing' USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    old_lease.program_id || ':' || old_lease.wave_id, 0
  ));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_paused_lease_id, 0));
  behavior_sha := encode(sha256(convert_to(jsonb_build_array(
    'resume', p_paused_lease_id, p_task_id, p_attempt_id, p_old_runtime_generation, p_old_leader_fence_token, p_old_fence_token, p_old_authorization_record_id, p_old_authorization_version, p_old_action_class, p_old_lock_set_sha256, p_new_admission_id, p_coordinator_id, p_new_runtime_generation, canonical_locks, p_lease_seconds, p_resolved_hold_evidence_sha256, p_ambiguous_effect_reconciled, p_idempotency_key, p_request_sha256)::text, 'UTF8')), 'hex');
  SELECT * INTO existing FROM build_control.coordinator_leases
  WHERE acquisition_idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF existing.acquisition_kind IS DISTINCT FROM 'resume'
      OR existing.acquisition_behavior_sha256 IS DISTINCT FROM behavior_sha
      OR existing.acquisition_request_sha256 IS DISTINCT FROM p_request_sha256
      OR existing.resume_from_lease_id IS DISTINCT FROM p_paused_lease_id
      OR existing.task_id IS DISTINCT FROM p_task_id OR existing.attempt_id IS DISTINCT FROM p_attempt_id
      OR existing.coordinator_id IS DISTINCT FROM p_coordinator_id
      OR existing.runtime_generation IS DISTINCT FROM p_new_runtime_generation
      OR existing.admission_id IS DISTINCT FROM p_new_admission_id
      OR existing.action_class IS DISTINCT FROM p_old_action_class
      OR existing.lock_set_sha256 IS DISTINCT FROM lock_sha
      OR old_lease.task_id IS DISTINCT FROM p_task_id
      OR old_lease.attempt_id IS DISTINCT FROM p_attempt_id
      OR old_lease.runtime_generation IS DISTINCT FROM p_old_runtime_generation
      OR old_lease.leader_fence_token IS DISTINCT FROM p_old_leader_fence_token
      OR old_lease.fence_token IS DISTINCT FROM p_old_fence_token
      OR old_lease.authorization_record_id IS DISTINCT FROM p_old_authorization_record_id
      OR old_lease.authorization_version IS DISTINCT FROM p_old_authorization_version
      OR old_lease.action_class IS DISTINCT FROM p_old_action_class
      OR old_lease.lock_set_sha256 IS DISTINCT FROM p_old_lock_set_sha256
    THEN
      RAISE EXCEPTION 'contradictory coordinator RESUME replay'
        USING ERRCODE = '23514';
    END IF;
    RETURN existing;
  END IF;
  SELECT * INTO paused_head FROM build_control.coordinator_lease_heads
  WHERE lease_id = p_paused_lease_id;
  IF old_lease.leader_lease_id IS NOT NULL
    OR old_lease.task_id IS DISTINCT FROM p_task_id OR old_lease.attempt_id IS DISTINCT FROM p_attempt_id
    OR old_lease.runtime_generation IS DISTINCT FROM p_old_runtime_generation
    OR old_lease.leader_fence_token IS DISTINCT FROM p_old_leader_fence_token
    OR old_lease.fence_token IS DISTINCT FROM p_old_fence_token
    OR old_lease.authorization_record_id IS DISTINCT FROM p_old_authorization_record_id
    OR old_lease.authorization_version IS DISTINCT FROM p_old_authorization_version
    OR old_lease.action_class IS DISTINCT FROM p_old_action_class
    OR old_lease.lock_set_sha256 IS DISTINCT FROM p_old_lock_set_sha256
    OR paused_head.event_kind NOT IN ('drain', 'fence')
  THEN
    RAISE EXCEPTION 'RESUME context is stale, wrong-generation, or not paused'
      USING ERRCODE = '55000';
  END IF;
  IF p_resolved_hold_evidence_sha256 !~ '^[0-9a-f]{64}$'
    OR p_ambiguous_effect_reconciled IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION 'RESUME requires resolved hold and reconciled ambiguous effect evidence'
      USING ERRCODE = '55000';
  END IF;
  IF paused_head.remaining_budget IS NULL OR paused_head.remaining_budget <= 0 THEN
    RAISE EXCEPTION 'RESUME budget is absent or exhausted'
      USING ERRCODE = '54000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM build_control.coordinator_authority_revocations AS revoked
    WHERE revoked.authorization_record_id = old_lease.authorization_record_id
      AND revoked.authorization_version = old_lease.authorization_version
      AND revoked.task_id = old_lease.task_id
  ) THEN
    RAISE EXCEPTION 'revocation cannot be undone by RESUME'
      USING ERRCODE = '55000';
  END IF;
  database_now := clock_timestamp();
  new_admission := build_control.coordinator_assert_admission(
    p_new_admission_id, old_lease.program_id, old_lease.wave_id,
    old_lease.control_epoch, p_task_id, old_lease.task_version,
    p_old_action_class, lock_sha, database_now
  );
  IF new_admission.authorization_record_id <> p_old_authorization_record_id
    OR new_admission.authorization_version < p_old_authorization_version
  THEN
    RAISE EXCEPTION 'RESUME lacks a fresh compatible authorization version'
      USING ERRCODE = '55000';
  END IF;
  IF p_lease_seconds < 1
    OR p_lease_seconds > new_admission.maximum_lease_seconds
  THEN
    RAISE EXCEPTION 'RESUME lease duration exceeds admitted bound'
      USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(max(runtime_generation), 0) + 1 INTO expected_generation
  FROM build_control.coordinator_leases
  WHERE program_id = old_lease.program_id AND wave_id = old_lease.wave_id
    AND control_epoch = old_lease.control_epoch AND leader_lease_id IS NULL;
  IF p_new_runtime_generation <> expected_generation THEN
    RAISE EXCEPTION 'RESUME runtime generation is stale or non-monotonic'
      USING ERRCODE = '55000';
  END IF;
  new_fence := nextval('build_control.coordinator_fence_tokens');
  expires_value := least(
    database_now + make_interval(secs => p_lease_seconds),
    new_admission.expires_at
  );
  new_lease_id := 'COORD-LEASE-' || encode(sha256(convert_to(
    old_lease.program_id || ':' || old_lease.wave_id || ':' ||
    old_lease.control_epoch::text || ':' || p_task_id || ':' || p_attempt_id || ':' ||
    p_new_runtime_generation::text || ':' || new_fence::text || ':' ||
    p_idempotency_key || ':' || p_request_sha256 || ':' ||
    p_resolved_hold_evidence_sha256,
    'UTF8'
  )), 'hex');
  PERFORM build_control.coordinator_append_event(
    p_paused_lease_id, 'superseded',
    'coord-event:resume-supersede:' || substr(new_lease_id, 13),
    encode(sha256(convert_to('resume:' || p_request_sha256, 'UTF8')), 'hex'),
    paused_head.expires_at
  );
  INSERT INTO build_control.coordinator_leases (
    lease_id, leader_lease_id, resume_from_lease_id,
    program_id, wave_id, control_epoch, task_id, task_version, attempt_id,
    coordinator_id, runtime_generation, leader_fence_token, fence_token,
    admission_id, authorization_record_id, authorization_version,
    authorization_semantic_version, action_class, lock_set_sha256,
    acquisition_idempotency_key, acquisition_request_sha256,
    acquired_at, initial_expires_at, acquisition_kind, acquisition_behavior_sha256
  ) VALUES (
    new_lease_id, NULL, p_paused_lease_id,
    old_lease.program_id, old_lease.wave_id, old_lease.control_epoch,
    p_task_id, old_lease.task_version, p_attempt_id, p_coordinator_id,
    p_new_runtime_generation, new_fence, new_fence, p_new_admission_id,
    new_admission.authorization_record_id, new_admission.authorization_version,
    new_admission.authorization_semantic_version, p_old_action_class, lock_sha,
    p_idempotency_key, p_request_sha256, database_now, expires_value, 'resume', behavior_sha
  ) RETURNING * INTO existing;
  FOREACH claim IN ARRAY canonical_locks LOOP
    INSERT INTO build_control.coordinator_lock_claims (
      lease_id, lock_identity, claimed_at
    ) VALUES (new_lease_id, claim, database_now);
  END LOOP;
  PERFORM build_control.coordinator_append_event(
    new_lease_id, 'resumed',
    'coord-event:resumed:' || substr(new_lease_id, 13),
    p_request_sha256, expires_value
  );
  RETURN existing;
END;
$function$;

-- Every coordinator row is append-only and secret/Product-data rejecting.
DO $append_only$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'coordinator_wave_policies',
    'coordinator_authority_admissions',
    'coordinator_authority_revocations',
    'coordinator_leases',
    'coordinator_lock_claims',
    'coordinator_lease_events'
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
REVOKE ALL ON TYPE
  build_control.coordinator_event_kind,
  build_control.coordinator_pause_mode
FROM PUBLIC;

REVOKE ALL ON
  build_control.coordinator_wave_policies,
  build_control.coordinator_authority_admissions,
  build_control.coordinator_authority_revocations,
  build_control.coordinator_leases,
  build_control.coordinator_lock_claims,
  build_control.coordinator_lease_events,
  build_control.coordinator_lease_heads,
  build_control.coordinator_runtime_state
FROM veroxa_build_owner, veroxa_build_identity_admin,
  veroxa_build_reader, veroxa_build_writer;

REVOKE ALL ON SEQUENCE build_control.coordinator_fence_tokens
FROM veroxa_build_owner, veroxa_build_identity_admin,
  veroxa_build_reader, veroxa_build_writer;

REVOKE ALL ON FUNCTION
  build_control.canonical_lock_set(text[]),
  build_control.lock_set_sha256(text[]),
  build_control.lock_sets_overlap(text[], text[]),
  build_control.coordinator_dependency_sha256(text),
  build_control.coordinator_runtime_live(text),
  build_control.coordinator_lease_live_at(timestamp with time zone, timestamp with time zone),
  build_control.admit_coordinator_wave_policy(
    text, text, bigint, integer, text, text, text, text
  ),
  build_control.admit_coordinator_authority(
    text, text, integer, text, text, text, bigint, text, integer,
    text, text, text, text, text, text, text[], timestamp with time zone,
    timestamp with time zone, integer
  ),
  build_control.revoke_coordinator_authority(text, integer, text, text),
  build_control.coordinator_append_event(
    text, build_control.coordinator_event_kind, text, text,
    timestamp with time zone, text, text, integer, boolean,
    build_control.coordinator_pause_mode, integer
  ),
  build_control.coordinator_assert_admission(
    text, text, text, bigint, text, integer, text, text,
    timestamp with time zone
  ),
  build_control.acquire_coordinator_leader(
    text, text, text, bigint, text, integer, text, text, bigint,
    text, text[], integer, text, text
  ),
  build_control.acquire_coordinator_task_lease(
    text, text, text, text, bigint, text, integer, text, text, bigint,
    bigint, text, text[], integer, text, text
  ),
  build_control.coordinator_find_event_replay(
    text, build_control.coordinator_event_kind, text, text,
    text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text, integer, boolean, build_control.coordinator_pause_mode, integer
  ),
  build_control.coordinator_assert_mutation_context(
    text, text, text, bigint, bigint, bigint, text, integer, text, text, boolean
  ),
  build_control.heartbeat_coordinator_lease(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    integer, text, text
  ),
  build_control.checkpoint_coordinator_lease(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text, integer, boolean, text, text
  ),
  build_control.pause_coordinator(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    build_control.coordinator_pause_mode, text, text, integer, boolean,
    text, text
  ),
  build_control.release_coordinator_lease(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text
  ),
  build_control.resume_coordinator(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text, bigint, text[], integer, text, boolean, text, text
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

GRANT USAGE ON SCHEMA build_control TO veroxa_coordinator_guardian;
GRANT SELECT ON ALL TABLES IN SCHEMA build_control
TO veroxa_coordinator_guardian;
GRANT USAGE, SELECT ON SEQUENCE build_control.coordinator_fence_tokens
TO veroxa_coordinator_guardian;
GRANT EXECUTE ON FUNCTION
  build_control.reject_mutation(),
  build_control.reject_sensitive_row(),
  build_control.payload_has_forbidden_key(jsonb),
  build_control.payload_has_secret_value(jsonb),
  build_control.task_pass_bundle_is_complete(text, integer),
  build_control.project_eligible_set(text, bigint)
TO veroxa_coordinator_guardian;

GRANT SELECT ON
  build_control.coordinator_wave_policies,
  build_control.coordinator_authority_admissions,
  build_control.coordinator_authority_revocations,
  build_control.coordinator_leases,
  build_control.coordinator_lock_claims,
  build_control.coordinator_lease_events,
  build_control.coordinator_lease_heads,
  build_control.coordinator_runtime_state
TO veroxa_build_reader, veroxa_build_writer, veroxa_build_owner;

GRANT EXECUTE ON FUNCTION build_control.coordinator_runtime_live(text)
TO veroxa_build_reader, veroxa_build_writer, veroxa_build_owner;

GRANT EXECUTE ON FUNCTION
  build_control.canonical_lock_set(text[]),
  build_control.lock_set_sha256(text[]),
  build_control.lock_sets_overlap(text[], text[]),
  build_control.coordinator_lease_live_at(timestamp with time zone, timestamp with time zone),
  build_control.acquire_coordinator_leader(
    text, text, text, bigint, text, integer, text, text, bigint,
    text, text[], integer, text, text
  ),
  build_control.acquire_coordinator_task_lease(
    text, text, text, text, bigint, text, integer, text, text, bigint,
    bigint, text, text[], integer, text, text
  ),
  build_control.heartbeat_coordinator_lease(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    integer, text, text
  ),
  build_control.checkpoint_coordinator_lease(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text, integer, boolean, text, text
  ),
  build_control.pause_coordinator(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    build_control.coordinator_pause_mode, text, text, integer, boolean,
    text, text
  ),
  build_control.release_coordinator_lease(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text
  ),
  build_control.resume_coordinator(
    text, text, text, bigint, bigint, bigint, text, integer, text, text,
    text, text, bigint, text[], integer, text, boolean, text, text
  )
TO veroxa_build_owner;

GRANT EXECUTE ON FUNCTION
  build_control.admit_coordinator_wave_policy(
    text, text, bigint, integer, text, text, text, text
  ),
  build_control.admit_coordinator_authority(
    text, text, integer, text, text, text, bigint, text, integer,
    text, text, text, text, text, text, text[], timestamp with time zone,
    timestamp with time zone, integer
  ),
  build_control.revoke_coordinator_authority(text, integer, text, text)
TO veroxa_build_identity_admin;

ALTER TYPE build_control.coordinator_event_kind
  OWNER TO veroxa_coordinator_guardian;
ALTER TYPE build_control.coordinator_pause_mode
  OWNER TO veroxa_coordinator_guardian;
ALTER SEQUENCE build_control.coordinator_fence_tokens
  OWNER TO veroxa_coordinator_guardian;

DO $coordinator_ownership$
DECLARE
  object_name text;
BEGIN
  FOREACH object_name IN ARRAY ARRAY[
    'coordinator_wave_policies',
    'coordinator_authority_admissions',
    'coordinator_authority_revocations',
    'coordinator_leases',
    'coordinator_lock_claims',
    'coordinator_lease_events'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE build_control.%I OWNER TO veroxa_coordinator_guardian',
      object_name
    );
  END LOOP;
  FOREACH object_name IN ARRAY ARRAY[
    'coordinator_lease_heads', 'coordinator_runtime_state'
  ]
  LOOP
    EXECUTE format(
      'ALTER VIEW build_control.%I OWNER TO veroxa_coordinator_guardian',
      object_name
    );
  END LOOP;
END;
$coordinator_ownership$;

ALTER FUNCTION build_control.canonical_lock_set(text[])
  OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.lock_set_sha256(text[])
  OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.lock_sets_overlap(text[], text[])
  OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_dependency_sha256(text)
  OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_runtime_live(text)
  OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_lease_live_at(
  timestamp with time zone, timestamp with time zone
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.admit_coordinator_wave_policy(
  text, text, bigint, integer, text, text, text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.admit_coordinator_authority(
  text, text, integer, text, text, text, bigint, text, integer,
  text, text, text, text, text, text, text[], timestamp with time zone,
  timestamp with time zone, integer
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.revoke_coordinator_authority(text, integer, text, text)
  OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_append_event(
  text, build_control.coordinator_event_kind, text, text,
  timestamp with time zone, text, text, integer, boolean,
  build_control.coordinator_pause_mode, integer
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_assert_admission(
  text, text, text, bigint, text, integer, text, text,
  timestamp with time zone
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.acquire_coordinator_leader(
  text, text, text, bigint, text, integer, text, text, bigint,
  text, text[], integer, text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.acquire_coordinator_task_lease(
  text, text, text, text, bigint, text, integer, text, text, bigint,
  bigint, text, text[], integer, text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_find_event_replay(
  text, build_control.coordinator_event_kind, text, text,
  text, text, bigint, bigint, bigint, text, integer, text, text,
  text, text, integer, boolean, build_control.coordinator_pause_mode, integer
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.coordinator_assert_mutation_context(
  text, text, text, bigint, bigint, bigint, text, integer, text, text, boolean
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.heartbeat_coordinator_lease(
  text, text, text, bigint, bigint, bigint, text, integer, text, text,
  integer, text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.checkpoint_coordinator_lease(
  text, text, text, bigint, bigint, bigint, text, integer, text, text,
  text, text, integer, boolean, text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.pause_coordinator(
  text, text, text, bigint, bigint, bigint, text, integer, text, text,
  build_control.coordinator_pause_mode, text, text, integer, boolean,
  text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.release_coordinator_lease(
  text, text, text, bigint, bigint, bigint, text, integer, text, text,
  text, text
) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.resume_coordinator(
  text, text, text, bigint, bigint, bigint, text, integer, text, text,
  text, text, bigint, text[], integer, text, boolean, text, text
) OWNER TO veroxa_coordinator_guardian;

-- Per-schema defaults cannot remove PostgreSQL's built-in PUBLIC grants.
-- Global defaults make future guardian-owned functions and types default-deny;
-- tables and sequences already have no built-in PUBLIC privileges.
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_coordinator_guardian
REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_coordinator_guardian
REVOKE USAGE ON TYPES FROM PUBLIC;
