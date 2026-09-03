\set ON_ERROR_STOP on

DO $readback$
BEGIN
  IF (SELECT count(*) FROM build_control.schema_migrations
      WHERE migration_id = '003_build_control_coordinator_safety'
        AND checksum_sha256 = :'ctrl003_migration_sha256') <> 1
    OR (SELECT source_path FROM build_control.schema_migrations
        WHERE migration_id = '003_build_control_coordinator_safety')
      <> 'db/migrations/003_build_control_coordinator_safety.sql'
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles AS role
      WHERE role.rolname = 'veroxa_coordinator_guardian'
        AND (role.rolcanlogin OR role.rolsuper OR role.rolcreatedb
          OR role.rolcreaterole OR role.rolinherit OR role.rolreplication
          OR role.rolbypassrls)
    )
  THEN
    RAISE EXCEPTION 'CTRL-003 bootstrap readback mismatch';
  END IF;
END;
$readback$;

SELECT 'ctrl003-bootstrap-readback-ok' AS ctrl003_readback_result;
