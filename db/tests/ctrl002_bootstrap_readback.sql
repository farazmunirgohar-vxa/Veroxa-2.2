\set ON_ERROR_STOP on

SELECT count(*) = 1 AS ctrl002_migration_exact
FROM build_control.schema_migrations
WHERE migration_id = '002_build_control_program_dag'
  AND checksum_sha256 = :'ctrl002_migration_sha256'
\gset

\if :ctrl002_migration_exact
\else
  \echo 'ERROR: migration ledger must contain one exact CTRL-002 row'
  \quit 9
\endif

DO $readback$
DECLARE
  object_name text;
  lock_column text;
  function_signature text;
  exposed_role text;
  closeout_signature text :=
    'build_control.close_task_pass_atomic(text,integer,text,integer,text,bigint,text,integer,text,text,text,text,text,bigint,bigint,text,bigint,text,text,integer,text,text)';
  admission_signature text :=
    'build_control.admit_task_pass_authorization(text,integer,text,text,text,integer,text,integer,text,bigint,text,text,text,bigint,bigint,text,text,bigint,text,text,integer,text,text)';
  projection_signature text :=
    'build_control.successor_is_eligible_at(text,integer,text,bigint,timestamp with time zone,text)';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles AS role
    WHERE role.rolname = 'veroxa_pass_guardian'
      AND NOT role.rolcanlogin
      AND NOT role.rolsuper
      AND NOT role.rolcreatedb
      AND NOT role.rolcreaterole
      AND NOT role.rolinherit
      AND NOT role.rolreplication
      AND NOT role.rolbypassrls
  ) OR EXISTS (
    SELECT 1
    FROM pg_catalog.pg_auth_members AS membership
    JOIN pg_catalog.pg_roles AS role
      ON role.oid = membership.roleid OR role.oid = membership.member
    WHERE role.rolname = 'veroxa_pass_guardian'
  ) OR pg_has_role(
    'veroxa_build_owner', 'veroxa_pass_guardian', 'MEMBER'
  ) THEN
    RAISE EXCEPTION 'PASS guardian role is unsafe or assumable';
  END IF;

  IF (
    SELECT owner.rolname
    FROM pg_catalog.pg_namespace AS namespace
    JOIN pg_catalog.pg_roles AS owner ON owner.oid = namespace.nspowner
    WHERE namespace.nspname = 'build_control'
  ) IS DISTINCT FROM 'veroxa_pass_guardian'
    OR NOT has_schema_privilege('veroxa_build_owner', 'build_control', 'USAGE')
    OR has_schema_privilege('veroxa_build_owner', 'build_control', 'CREATE')
  THEN
    RAISE EXCEPTION 'build_control schema lacks guardian ownership or owner isolation';
  END IF;

  IF (
    SELECT count(*)
    FROM pg_catalog.pg_type AS type_record
    JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = type_record.typnamespace
    JOIN pg_catalog.pg_roles AS role ON role.oid = type_record.typowner
    WHERE namespace.nspname = 'build_control'
      AND type_record.typname IN (
        'owner_kind', 'owner_status', 'record_kind', 'record_status',
        'program_runtime_status', 'gate_runtime_status',
        'wave_runtime_status', 'task_runtime_status'
      )
      AND role.rolname = 'veroxa_pass_guardian'
  ) <> 8
  THEN
    RAISE EXCEPTION 'runtime status types are not protected by the PASS guardian';
  END IF;

  FOREACH object_name IN ARRAY ARRAY[
    'owner_kind', 'owner_status', 'record_kind', 'record_status'
  ]
  LOOP
    IF NOT has_type_privilege(
      'veroxa_build_owner', 'build_control.' || object_name, 'USAGE'
    ) THEN
      RAISE EXCEPTION 'owner append path lacks protected type %', object_name;
    END IF;
  END LOOP;

  FOREACH object_name IN ARRAY ARRAY[
    'control_owners', 'record_identities', 'record_versions',
    'control_events', 'outbox_events',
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
    IF to_regclass('build_control.' || object_name) IS NULL THEN
      RAISE EXCEPTION 'required CTRL-002 relation % is missing', object_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger AS trigger
      JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
      WHERE namespace.nspname = 'build_control'
        AND class.relname = object_name
        AND trigger.tgname = object_name || '_reject_mutation'
        AND NOT trigger.tgisinternal
        AND trigger.tgenabled = 'O'
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger AS trigger
      JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
      WHERE namespace.nspname = 'build_control'
        AND class.relname = object_name
        AND trigger.tgname = object_name || '_reject_sensitive'
        AND NOT trigger.tgisinternal
        AND trigger.tgenabled = 'O'
    ) THEN
      RAISE EXCEPTION 'CTRL-002 relation % lacks immutable data guards', object_name;
    END IF;
  END LOOP;

  FOREACH object_name IN ARRAY ARRAY[
    'control_owners', 'record_identities', 'record_versions',
    'control_events', 'outbox_events',
    'program_identities', 'program_versions',
    'gate_identities', 'gate_versions',
    'wave_identities', 'wave_versions',
    'task_identities', 'task_dependencies',
    'gate_exit_criteria', 'gate_exit_coverage',
    'task_versions', 'task_locks', 'task_pass_authorization_bindings',
    'task_lock_releases', 'task_evidence_admissions',
    'current_state_invalidations', 'task_transition_events',
    'task_outbox_events', 'task_pass_closeouts',
    'record_history', 'record_heads',
    'program_heads', 'gate_heads', 'wave_heads', 'task_heads',
    'gate_exit_coverage_status', 'eligible_tasks', 'primary_next'
  ]
  LOOP
    IF (
      SELECT role.rolname
      FROM pg_catalog.pg_class AS class
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
      JOIN pg_catalog.pg_roles AS role ON role.oid = class.relowner
      WHERE namespace.nspname = 'build_control'
        AND class.relname = object_name
    ) IS DISTINCT FROM 'veroxa_pass_guardian'
    THEN
      RAISE EXCEPTION 'protected CTRL-002 relation % has wrong owner', object_name;
    END IF;
  END LOOP;

  FOREACH object_name IN ARRAY ARRAY[
    'control_owners', 'record_identities', 'record_versions',
    'control_events', 'outbox_events',
    'program_identities', 'program_versions',
    'gate_identities', 'gate_versions',
    'wave_identities', 'wave_versions',
    'task_identities', 'task_versions', 'task_dependencies',
    'gate_exit_criteria', 'gate_exit_coverage', 'task_locks'
  ]
  LOOP
    IF NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'SELECT'
      )
      OR NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'INSERT'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'UPDATE'
      )
      OR has_any_column_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'UPDATE'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'DELETE'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'TRUNCATE'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'REFERENCES'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'TRIGGER'
      )
    THEN
      RAISE EXCEPTION 'owner-writable CTRL-002 relation % has unsafe ACLs', object_name;
    END IF;
  END LOOP;

  FOREACH object_name IN ARRAY ARRAY[
    'task_pass_authorization_bindings', 'task_lock_releases',
    'task_evidence_admissions', 'current_state_invalidations',
    'task_transition_events', 'task_outbox_events', 'task_pass_closeouts',
    'record_history', 'record_heads',
    'program_heads', 'gate_heads', 'wave_heads', 'task_heads',
    'gate_exit_coverage_status', 'eligible_tasks', 'primary_next'
  ]
  LOOP
    IF NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'SELECT'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'INSERT'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'UPDATE'
      )
      OR has_any_column_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'UPDATE'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'DELETE'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'TRUNCATE'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'REFERENCES'
      )
      OR has_table_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'TRIGGER'
      )
    THEN
      RAISE EXCEPTION 'owner-read-only CTRL-002 relation % has unsafe ACLs', object_name;
    END IF;
  END LOOP;

  FOR object_name, lock_column IN
    SELECT expected.relation_name, expected.column_name
    FROM (VALUES
      ('control_owners', 'created_at'),
      ('record_identities', 'created_at'),
      ('record_versions', 'effective_at'),
      ('control_events', 'event_type')
    ) AS expected(relation_name, column_name)
  LOOP
    IF has_table_privilege(
        'veroxa_pass_guardian', 'build_control.' || object_name, 'UPDATE'
      )
      OR NOT has_column_privilege(
        'veroxa_pass_guardian', 'build_control.' || object_name,
        lock_column, 'UPDATE'
      )
      OR (
        SELECT pg_catalog.array_agg(attribute.attname::text ORDER BY attribute.attname)
        FROM pg_catalog.pg_attribute AS attribute
        JOIN pg_catalog.pg_class AS class ON class.oid = attribute.attrelid
        JOIN pg_catalog.pg_namespace AS namespace
          ON namespace.oid = class.relnamespace
        WHERE namespace.nspname = 'build_control'
          AND class.relname = object_name
          AND attribute.attnum > 0
          AND NOT attribute.attisdropped
          AND has_column_privilege(
            'veroxa_pass_guardian', class.oid, attribute.attnum, 'UPDATE'
          )
      ) IS DISTINCT FROM ARRAY[lock_column]
      OR has_any_column_privilege(
        'veroxa_build_owner', 'build_control.' || object_name, 'UPDATE'
      )
    THEN
      RAISE EXCEPTION
        'guardian foreign-key lock ACL for %.% is not exact or leaked to owner',
        object_name, lock_column;
    END IF;
  END LOOP;

  IF to_regprocedure('build_control.jsonb_has_only_keys(jsonb,text[])') IS NULL
    OR to_regprocedure('build_control.jsonb_has_required_keys(jsonb,text[])') IS NULL
    OR to_regprocedure('build_control.jsonb_is_string_array(jsonb)') IS NULL
    OR to_regprocedure(
      'build_control.jsonb_is_nonempty_string_array(jsonb)'
    ) IS NULL
    OR to_regprocedure(
      'build_control.jsonb_is_nonempty_string_map(jsonb)'
    ) IS NULL
    OR to_regprocedure('build_control.jsonb_is_nonempty_scalar_map(jsonb)') IS NULL
    OR to_regprocedure('build_control.jsonb_is_source_ref_array(jsonb)') IS NULL
    OR to_regprocedure('build_control.payload_has_forbidden_key(jsonb)') IS NULL
    OR to_regprocedure('build_control.payload_has_secret_value(jsonb)') IS NULL
    OR to_regprocedure('build_control.validate_ref(jsonb,text)') IS NULL
    OR to_regprocedure('build_control.validate_rfc3339_timestamp(text,text)') IS NULL
    OR to_regprocedure(
      'build_control.assert_exact_record_ref(jsonb,build_control.record_kind,text)'
    ) IS NULL
    OR to_regprocedure('build_control.assert_owner_exists(text,text)') IS NULL
    OR to_regprocedure(
      'build_control.validate_current_state_observations(jsonb)'
    ) IS NULL
    OR to_regprocedure(
      'build_control.validate_record_payload(build_control.record_kind,jsonb)'
    ) IS NULL
    OR to_regprocedure(
      'build_control.status_allowed(build_control.record_kind,build_control.record_status)'
    ) IS NULL
    OR to_regprocedure('build_control.validate_record_version_insert()') IS NULL
    OR to_regprocedure('build_control.emit_record_version_event()') IS NULL
    OR to_regprocedure('build_control.ensure_identity_has_version()') IS NULL
    OR to_regprocedure('build_control.ensure_event_has_outbox()') IS NULL
    OR to_regprocedure('build_control.validate_program_version_insert()') IS NULL
    OR to_regprocedure('build_control.validate_gate_identity_insert()') IS NULL
    OR to_regprocedure('build_control.validate_gate_version_insert()') IS NULL
    OR to_regprocedure('build_control.validate_wave_version_insert()') IS NULL
    OR to_regprocedure('build_control.validate_wave_identity_insert()') IS NULL
    OR to_regprocedure('build_control.validate_task_identity_insert()') IS NULL
    OR to_regprocedure('build_control.validate_task_version_insert()') IS NULL
    OR to_regprocedure('build_control.validate_task_lock_insert()') IS NULL
    OR to_regprocedure('build_control.validate_dependency_insert()') IS NULL
    OR to_regprocedure('build_control.validate_exit_criterion_insert()') IS NULL
    OR to_regprocedure('build_control.validate_coverage_insert()') IS NULL
    OR to_regprocedure('build_control.activate_wave(text,integer,bigint)') IS NULL
    OR to_regprocedure('build_control.project_eligible_set(text,bigint)') IS NULL
    OR to_regprocedure('build_control.task_lock_manifest(text)') IS NULL
    OR to_regprocedure('build_control.task_pass_bundle_is_complete(text,integer)') IS NULL
    OR to_regprocedure(projection_signature) IS NULL
    OR to_regprocedure('build_control.ensure_task_pass_bundle_complete()') IS NULL
    OR to_regprocedure(
      'build_control.current_state_record_is_exact(text,integer,text,boolean)'
    ) IS NULL
    OR to_regprocedure(closeout_signature) IS NULL
    OR to_regprocedure(admission_signature) IS NULL
  THEN
    RAISE EXCEPTION 'required CTRL-002 functions are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'record_versions'
      AND trigger.tgname = 'record_versions_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'record_identities'
      AND trigger.tgname = 'record_identities_require_version'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
      AND trigger.tgdeferrable AND trigger.tginitdeferred
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'control_events'
      AND trigger.tgname = 'control_events_require_outbox'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
      AND trigger.tgdeferrable AND trigger.tginitdeferred
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'record_versions'
      AND trigger.tgname = 'record_versions_emit_event'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'program_versions'
      AND trigger.tgname = 'program_versions_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'gate_versions'
      AND trigger.tgname = 'gate_versions_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'wave_identities'
      AND trigger.tgname = 'wave_identities_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'gate_identities'
      AND trigger.tgname = 'gate_identities_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_identities'
      AND trigger.tgname = 'task_identities_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_versions'
      AND trigger.tgname = 'task_versions_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_locks'
      AND trigger.tgname = 'task_locks_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_dependencies'
      AND trigger.tgname = 'task_dependencies_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'gate_exit_criteria'
      AND trigger.tgname = 'gate_exit_criteria_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'gate_exit_coverage'
      AND trigger.tgname = 'gate_exit_coverage_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'runtime, task, lock, dependency, wave, or coverage validator is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint AS constraint_record
    JOIN pg_catalog.pg_class AS class ON class.oid = constraint_record.conrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'wave_versions'
      AND constraint_record.conname = 'wave_versions_freeze_shape'
      AND constraint_record.convalidated
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'wave_versions'
      AND trigger.tgname = 'wave_versions_validate_insert'
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'wave versions lack irreversible freeze enforcement';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute AS attribute
    JOIN pg_catalog.pg_class AS class ON class.oid = attribute.attrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_versions'
      AND attribute.attname = 'pass_closeout_id'
      AND NOT attribute.attisdropped
  ) OR (
    SELECT count(*)
    FROM pg_catalog.pg_attribute AS attribute
    JOIN pg_catalog.pg_class AS class ON class.oid = attribute.attrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    JOIN pg_catalog.pg_type AS type_record ON type_record.oid = attribute.atttypid
    WHERE namespace.nspname = 'build_control'
      AND class.relname IN (
        'task_pass_closeouts', 'task_transition_events'
      )
      AND attribute.attname = 'successor_eligible_at_closeout'
      AND attribute.attnotnull
      AND NOT attribute.attisdropped
      AND type_record.typname = 'bool'
  ) <> 2 OR (
    SELECT count(*)
    FROM pg_catalog.pg_constraint AS constraint_record
    JOIN pg_catalog.pg_class AS class ON class.oid = constraint_record.conrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND constraint_record.conname IN (
        'task_versions_pass_closeout_shape',
        'task_versions_pass_closeout_fk',
        'task_pass_closeouts_passed_fk',
        'task_pass_closeouts_authorization_fk',
        'task_lock_releases_closeout_fk',
        'task_evidence_closeout_fk',
        'current_state_invalidations_closeout_fk',
        'task_transition_events_closeout_fk',
        'task_outbox_events_closeout_fk'
      )
      AND constraint_record.convalidated
  ) <> 9 THEN
    RAISE EXCEPTION 'canonical PASS columns or structural constraints are missing';
  END IF;

  IF (
    SELECT count(*)
    FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND trigger.tgname IN (
        'task_versions_require_complete_pass',
        'task_pass_closeouts_require_complete_bundle',
        'task_lock_releases_require_complete_bundle',
        'task_evidence_require_complete_bundle',
        'current_state_invalidations_require_complete_bundle',
        'task_transition_events_require_complete_bundle',
        'task_outbox_events_require_complete_bundle'
      )
      AND NOT trigger.tgisinternal AND trigger.tgenabled = 'O'
      AND trigger.tgdeferrable AND trigger.tginitdeferred
  ) <> 7 THEN
    RAISE EXCEPTION 'complete-bundle constraint triggers are not fully deferred';
  END IF;

  IF has_function_privilege(
      'veroxa_build_writer', 'build_control.activate_wave(text,integer,bigint)',
      'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_reader', 'build_control.activate_wave(text,integer,bigint)',
      'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_identity_admin',
      'build_control.activate_wave(text,integer,bigint)', 'EXECUTE'
    ) OR NOT has_function_privilege(
      'veroxa_build_owner', 'build_control.activate_wave(text,integer,bigint)',
      'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_writer', closeout_signature, 'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_identity_admin', closeout_signature, 'EXECUTE'
    ) OR NOT has_function_privilege(
      'veroxa_build_owner', closeout_signature, 'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_owner', admission_signature, 'EXECUTE'
    ) OR NOT has_function_privilege(
      'veroxa_build_identity_admin', admission_signature, 'EXECUTE'
    ) OR has_table_privilege(
      'veroxa_build_owner',
      'build_control.task_pass_authorization_bindings', 'INSERT'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.task_pass_closeouts', 'INSERT'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.task_evidence_admissions', 'INSERT'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.task_versions', 'TRIGGER'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.record_versions', 'TRIGGER'
    ) OR has_function_privilege(
      'veroxa_build_owner', projection_signature, 'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_identity_admin', projection_signature, 'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_writer', projection_signature, 'EXECUTE'
    ) OR has_function_privilege(
      'veroxa_build_reader', projection_signature, 'EXECUTE'
    ) OR NOT has_table_privilege(
      'veroxa_build_owner', 'build_control.record_versions', 'SELECT'
    ) OR NOT has_table_privilege(
      'veroxa_build_owner', 'build_control.record_versions', 'INSERT'
    ) OR NOT has_table_privilege(
      'veroxa_build_owner', 'build_control.task_versions', 'INSERT'
    ) OR NOT has_table_privilege(
      'veroxa_build_owner', 'build_control.task_locks', 'INSERT'
    ) THEN
    RAISE EXCEPTION 'PASS capability ACLs are unsafe';
  END IF;

  FOREACH function_signature IN ARRAY ARRAY[
    'build_control.jsonb_has_only_keys(jsonb,text[])',
    'build_control.jsonb_has_required_keys(jsonb,text[])',
    'build_control.jsonb_is_string_array(jsonb)',
    'build_control.jsonb_is_nonempty_string_array(jsonb)',
    'build_control.jsonb_is_nonempty_string_map(jsonb)',
    'build_control.jsonb_is_nonempty_scalar_map(jsonb)',
    'build_control.jsonb_is_source_ref_array(jsonb)',
    'build_control.payload_has_forbidden_key(jsonb)',
    'build_control.payload_has_secret_value(jsonb)',
    'build_control.validate_ref(jsonb,text)',
    'build_control.validate_rfc3339_timestamp(text,text)',
    'build_control.assert_exact_record_ref(jsonb,build_control.record_kind,text)',
    'build_control.assert_owner_exists(text,text)',
    'build_control.validate_current_state_observations(jsonb)',
    'build_control.validate_record_payload(build_control.record_kind,jsonb)',
    'build_control.status_allowed(build_control.record_kind,build_control.record_status)'
  ]
  LOOP
    IF NOT has_function_privilege(
      'veroxa_build_owner', function_signature, 'EXECUTE'
    ) THEN
      RAISE EXCEPTION
        'owner append path lacks protected validator dependency %',
        function_signature;
    END IF;
  END LOOP;

  FOREACH exposed_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = exposed_role) THEN
      IF has_schema_privilege(exposed_role, 'build_control', 'USAGE')
        OR has_table_privilege(
          exposed_role, 'build_control.task_identities', 'SELECT'
        )
        OR has_function_privilege(
          exposed_role, 'build_control.activate_wave(text,integer,bigint)',
          'EXECUTE'
        )
        OR has_function_privilege(exposed_role, closeout_signature, 'EXECUTE')
      THEN
        RAISE EXCEPTION 'exposed role % received CTRL-002 access', exposed_role;
      END IF;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS procedure
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
    WHERE namespace.nspname = 'build_control'
      AND procedure.prosecdef
      AND procedure.proname IN (
        'validate_record_version_insert',
        'activate_wave', 'task_lock_manifest',
        'admit_task_pass_authorization', 'authorization_allows_task_pass',
        'current_state_record_is_exact', 'task_pass_bundle_is_complete',
        'successor_is_eligible_at',
        'ensure_task_pass_bundle_complete', 'project_eligible_set',
        'close_task_pass_atomic'
      )
      AND (
        procedure.proconfig IS NULL
        OR cardinality(procedure.proconfig) <> 2
        OR NOT (
          procedure.proconfig @> ARRAY[
            'search_path=pg_catalog, build_control',
            'row_security=off'
          ]::text[]
        )
      )
  ) THEN
    RAISE EXCEPTION
      'CTRL-002 SECURITY DEFINER function lacks fixed search_path or fail-closed row_security';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS procedure
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
    JOIN pg_catalog.pg_roles AS owner ON owner.oid = procedure.proowner
    WHERE namespace.nspname = 'build_control'
      AND procedure.proname IN (
        'reject_mutation', 'reject_sensitive_row',
        'jsonb_has_only_keys', 'jsonb_has_required_keys',
        'jsonb_is_string_array', 'jsonb_is_nonempty_string_array',
        'jsonb_is_nonempty_string_map', 'jsonb_is_nonempty_scalar_map',
        'jsonb_is_source_ref_array',
        'payload_has_forbidden_key', 'payload_has_secret_value',
        'validate_ref', 'validate_rfc3339_timestamp',
        'assert_exact_record_ref', 'assert_owner_exists',
        'validate_current_state_observations', 'validate_record_payload',
        'status_allowed',
        'validate_record_version_insert', 'emit_record_version_event',
        'ensure_identity_has_version', 'ensure_event_has_outbox',
        'validate_program_version_insert', 'validate_gate_identity_insert',
        'validate_gate_version_insert', 'validate_wave_identity_insert',
        'validate_wave_version_insert', 'validate_task_identity_insert',
        'validate_dependency_insert', 'validate_exit_criterion_insert',
        'validate_coverage_insert', 'activate_wave',
        'task_lock_manifest', 'admit_task_pass_authorization',
        'authorization_allows_task_pass', 'current_state_record_is_exact',
        'task_pass_bundle_is_complete', 'successor_is_eligible_at',
        'ensure_task_pass_bundle_complete',
        'validate_task_version_insert', 'validate_task_lock_insert',
        'ensure_task_event_has_outbox', 'project_eligible_set',
        'close_task_pass_atomic'
      )
      AND owner.rolname <> 'veroxa_pass_guardian'
  ) THEN
    RAISE EXCEPTION 'protected PASS function has the wrong owner';
  END IF;
END;
$readback$;

SELECT 'ctrl002-bootstrap-readback-ok' AS ctrl002_bootstrap_readback_result;
