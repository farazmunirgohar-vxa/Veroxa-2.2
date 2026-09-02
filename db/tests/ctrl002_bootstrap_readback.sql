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
  exposed_role text;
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
    IF to_regclass('build_control.' || object_name) IS NULL THEN
      RAISE EXCEPTION 'required CTRL-002 relation % is missing', object_name;
    END IF;
    IF (SELECT role.rolname
        FROM pg_class AS class
        JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
        JOIN pg_roles AS role ON role.oid = class.relowner
        WHERE namespace.nspname = 'build_control'
          AND class.relname = object_name) <> 'veroxa_build_owner'
    THEN
      RAISE EXCEPTION 'CTRL-002 relation % has wrong owner', object_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger AS trigger
      JOIN pg_class AS class ON class.oid = trigger.tgrelid
      JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
      WHERE namespace.nspname = 'build_control'
        AND class.relname = object_name
        AND trigger.tgname = object_name || '_reject_mutation'
        AND NOT trigger.tgisinternal
        AND trigger.tgenabled = 'O'
    ) THEN
      RAISE EXCEPTION 'CTRL-002 relation % lacks append-only trigger', object_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger AS trigger
      JOIN pg_class AS class ON class.oid = trigger.tgrelid
      JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
      WHERE namespace.nspname = 'build_control'
        AND class.relname = object_name
        AND trigger.tgname = object_name || '_reject_sensitive'
        AND NOT trigger.tgisinternal
        AND trigger.tgenabled = 'O'
    ) THEN
      RAISE EXCEPTION 'CTRL-002 relation % lacks secret/Product-data guard', object_name;
    END IF;
  END LOOP;

  IF to_regprocedure('build_control.validate_wave_identity_insert()') IS NULL
    OR to_regprocedure('build_control.validate_task_version_insert()') IS NULL
    OR to_regprocedure('build_control.validate_dependency_insert()') IS NULL
    OR to_regprocedure('build_control.validate_coverage_insert()') IS NULL
    OR to_regprocedure('build_control.activate_wave(text,integer,bigint)') IS NULL
    OR to_regprocedure('build_control.project_eligible_set(text,bigint)') IS NULL
    OR to_regprocedure(
      'build_control.close_task_pass_atomic(text,integer,text,text,bigint,text,text,text,bigint,bigint,bigint,text,text)'
    ) IS NULL
  THEN
    RAISE EXCEPTION 'required CTRL-002 functions are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger AS trigger
    JOIN pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'wave_identities'
      AND trigger.tgname = 'wave_identities_validate_insert'
      AND NOT trigger.tgisinternal
      AND trigger.tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'wave identities lack monotonic control-epoch validation';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger AS trigger
    JOIN pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_versions'
      AND trigger.tgname = 'task_versions_validate_insert'
      AND NOT trigger.tgisinternal
      AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger AS trigger
    JOIN pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'task_dependencies'
      AND trigger.tgname = 'task_dependencies_validate_insert'
      AND NOT trigger.tgisinternal
      AND trigger.tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger AS trigger
    JOIN pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'gate_exit_coverage'
      AND trigger.tgname = 'gate_exit_coverage_validate_insert'
      AND NOT trigger.tgisinternal
      AND trigger.tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'task-version, dependency, or coverage integrity trigger is missing or disabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint AS constraint_record
    JOIN pg_class AS class ON class.oid = constraint_record.conrelid
    JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'wave_versions'
      AND constraint_record.conname = 'wave_versions_freeze_shape'
      AND constraint_record.convalidated
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger AS trigger
    JOIN pg_class AS class ON class.oid = trigger.tgrelid
    JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname = 'wave_versions'
      AND trigger.tgname = 'wave_versions_validate_insert'
      AND NOT trigger.tgisinternal
      AND trigger.tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'wave versions lack irreversible freeze-shape enforcement';
  END IF;

  IF has_function_privilege(
      'veroxa_build_writer',
      'build_control.activate_wave(text,integer,bigint)', 'EXECUTE'
    )
    OR has_function_privilege(
      'veroxa_build_writer',
      'build_control.close_task_pass_atomic(text,integer,text,text,bigint,text,text,text,bigint,bigint,bigint,text,text)',
      'EXECUTE'
    )
  THEN
    RAISE EXCEPTION 'runtime writer received control-transition authority';
  END IF;

  FOREACH exposed_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = exposed_role) THEN
      IF has_schema_privilege(exposed_role, 'build_control', 'USAGE')
        OR has_table_privilege(exposed_role, 'build_control.task_identities', 'SELECT')
        OR has_function_privilege(
          exposed_role,
          'build_control.close_task_pass_atomic(text,integer,text,text,bigint,text,text,text,bigint,bigint,bigint,text,text)',
          'EXECUTE'
        )
      THEN
        RAISE EXCEPTION 'exposed role % received CTRL-002 access', exposed_role;
      END IF;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS procedure
    JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
    WHERE namespace.nspname = 'build_control'
      AND procedure.prosecdef
      AND procedure.proname IN (
        'activate_wave', 'project_eligible_set', 'close_task_pass_atomic'
      )
      AND procedure.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, build_control']
  ) THEN
    RAISE EXCEPTION 'CTRL-002 SECURITY DEFINER function lacks fixed search_path';
  END IF;
END;
$readback$;

SELECT 'ctrl002-bootstrap-readback-ok' AS ctrl002_bootstrap_readback_result;
