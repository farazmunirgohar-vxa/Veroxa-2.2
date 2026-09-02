\set ON_ERROR_STOP on

WITH ctrl002_objects AS (
  SELECT jsonb_build_object(
    'kind', class.relkind,
    'name', namespace.nspname || '.' || class.relname,
    'owner', role.rolname,
    'acl', coalesce(class.relacl::text, ''),
    'definition', CASE
      WHEN class.relkind IN ('v', 'm') THEN pg_get_viewdef(class.oid, true)
      ELSE ''
    END
  ) AS object_value
  FROM pg_class AS class
  JOIN pg_namespace AS namespace ON namespace.oid = class.relnamespace
  JOIN pg_roles AS role ON role.oid = class.relowner
  WHERE namespace.nspname = 'build_control'
    AND (
      class.relname LIKE 'program_%'
      OR class.relname LIKE 'gate_%'
      OR class.relname LIKE 'wave_%'
      OR class.relname LIKE 'task_%'
      OR class.relname IN ('eligible_tasks', 'primary_next', 'current_state_invalidations')
    )
), ctrl002_functions AS (
  SELECT jsonb_build_object(
    'kind', 'function',
    'name', procedure.oid::regprocedure::text,
    'owner', role.rolname,
    'security_definer', procedure.prosecdef,
    'config', procedure.proconfig,
    'definition', pg_get_functiondef(procedure.oid)
  ) AS object_value
  FROM pg_proc AS procedure
  JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
  JOIN pg_roles AS role ON role.oid = procedure.proowner
  WHERE namespace.nspname = 'build_control'
    AND procedure.proname IN (
      'validate_program_version_insert',
      'validate_gate_identity_insert',
      'validate_gate_version_insert',
      'validate_wave_identity_insert',
      'validate_wave_version_insert',
      'validate_task_identity_insert',
      'validate_task_version_insert',
      'validate_dependency_insert',
      'validate_exit_criterion_insert',
      'validate_coverage_insert',
      'ensure_task_event_has_outbox',
      'activate_wave',
      'project_eligible_set',
      'close_task_pass_atomic'
    )
), ctrl002_migration AS (
  SELECT jsonb_build_object(
    'kind', 'migration',
    'migration_id', migration_id,
    'checksum_sha256', checksum_sha256,
    'source_path', source_path
  ) AS object_value
  FROM build_control.schema_migrations
  WHERE migration_id = '002_build_control_program_dag'
), combined AS (
  SELECT object_value FROM ctrl002_objects
  UNION ALL
  SELECT object_value FROM ctrl002_functions
  UNION ALL
  SELECT object_value FROM ctrl002_migration
)
SELECT 'ctrl002-catalog-fingerprint:' || encode(sha256(convert_to(
  coalesce(jsonb_agg(object_value ORDER BY object_value::text), '[]'::jsonb)::text,
  'UTF8'
)), 'hex') AS ctrl002_catalog_fingerprint
FROM combined;
