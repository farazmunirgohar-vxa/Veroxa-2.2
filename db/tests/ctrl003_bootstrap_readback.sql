\set ON_ERROR_STOP on

SELECT
  count(*) FILTER (
    WHERE migration_id = '003_build_control_coordinator_safety'
      AND checksum_sha256 = :'ctrl003_migration_sha256'
  )::integer AS ctrl003_matching_migration,
  count(*) FILTER (
    WHERE migration_id = '003_build_control_coordinator_safety'
      AND source_path <> 'db/migrations/003_build_control_coordinator_safety.sql'
  )::integer AS ctrl003_wrong_source_path
FROM build_control.schema_migrations
WHERE migration_id = '003_build_control_coordinator_safety'
\gset

\if :ctrl003_matching_migration
\else
  \echo 'CTRL-003 bootstrap readback migration/checksum mismatch'
  \quit 21
\endif

\if :ctrl003_wrong_source_path
  \echo 'CTRL-003 bootstrap readback source-path mismatch'
  \quit 22
\endif

DO $readback$
BEGIN
  IF EXISTS (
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
