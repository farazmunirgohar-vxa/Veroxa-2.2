\set ON_ERROR_STOP on

DO $test$
BEGIN
  IF to_regclass('build_control.program_identities') IS NOT NULL
    OR to_regclass('build_control.task_dependencies') IS NOT NULL
    OR to_regclass('build_control.primary_next') IS NOT NULL
    OR to_regclass('build_control.task_pass_authorization_bindings') IS NOT NULL
    OR to_regclass('build_control.task_pass_closeouts') IS NOT NULL
    OR to_regprocedure('build_control.validate_wave_identity_insert()') IS NOT NULL
    OR to_regprocedure('build_control.ensure_task_pass_bundle_complete()') IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles
      WHERE rolname = 'veroxa_pass_guardian'
    )
    OR EXISTS (
      SELECT 1 FROM build_control.schema_migrations
      WHERE migration_id = '002_build_control_program_dag'
    )
  THEN
    RAISE EXCEPTION 'injected CTRL-002 bootstrap failure did not roll back atomically';
  END IF;
END;
$test$;

SELECT 'ctrl002-rollback-clean' AS ctrl002_failure_result;
