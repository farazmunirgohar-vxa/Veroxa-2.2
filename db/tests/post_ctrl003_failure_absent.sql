\set ON_ERROR_STOP on

DO $assert_rollback$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'veroxa_coordinator_guardian'
  ) OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_class AS class
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
      AND class.relname LIKE 'coordinator_%'
  ) OR EXISTS (
    SELECT 1 FROM build_control.schema_migrations
    WHERE migration_id = '003_build_control_coordinator_safety'
  ) THEN
    RAISE EXCEPTION 'injected CTRL-003 failure left committed residue';
  END IF;
END;
$assert_rollback$;

SELECT 'ctrl003-rollback-clean' AS ctrl003_rollback_result;
