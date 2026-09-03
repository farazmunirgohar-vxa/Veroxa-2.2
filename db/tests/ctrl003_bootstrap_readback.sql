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
  IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_type AS type_record
      JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = type_record.typnamespace
      JOIN pg_catalog.pg_roles AS owner ON owner.oid = type_record.typowner
      WHERE namespace.nspname = 'build_control'
        AND type_record.typname IN (
          'coordinator_event_kind', 'coordinator_pause_mode'
        )
        AND (owner.rolname <> 'veroxa_coordinator_guardian' OR EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(coalesce(
            type_record.typacl,
            pg_catalog.acldefault('T', type_record.typowner)
          )) AS acl
          WHERE acl.grantee = 0
        ))
    )
  THEN
    RAISE EXCEPTION 'CTRL-003 type ownership or PUBLIC ACL mismatch';
  END IF;
  IF (
      SELECT count(*)
      FROM pg_catalog.pg_default_acl AS default_acl
      JOIN pg_catalog.pg_roles AS owner
        ON owner.oid = default_acl.defaclrole
      WHERE owner.rolname = 'veroxa_coordinator_guardian'
    ) <> 2
    OR (
      SELECT count(*)
      FROM pg_catalog.pg_default_acl AS default_acl
      JOIN pg_catalog.pg_roles AS owner
        ON owner.oid = default_acl.defaclrole
      CROSS JOIN LATERAL pg_catalog.aclexplode(default_acl.defaclacl) AS acl
      WHERE owner.rolname = 'veroxa_coordinator_guardian'
    ) <> 2
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_default_acl AS default_acl
      JOIN pg_catalog.pg_roles AS owner
        ON owner.oid = default_acl.defaclrole
      CROSS JOIN LATERAL pg_catalog.aclexplode(default_acl.defaclacl) AS acl
      WHERE owner.rolname = 'veroxa_coordinator_guardian'
        AND (default_acl.defaclnamespace <> 0
          OR default_acl.defaclobjtype NOT IN ('f', 'T')
          OR acl.grantor <> default_acl.defaclrole
          OR acl.grantee <> default_acl.defaclrole
          OR acl.privilege_type <> CASE default_acl.defaclobjtype
            WHEN 'f' THEN 'EXECUTE'
            WHEN 'T' THEN 'USAGE'
          END
          OR acl.is_grantable)
    )
  THEN
    RAISE EXCEPTION 'CTRL-003 global default ACL mismatch';
  END IF;
END;
$readback$;

SELECT 'ctrl003-bootstrap-readback-ok' AS ctrl003_readback_result;
