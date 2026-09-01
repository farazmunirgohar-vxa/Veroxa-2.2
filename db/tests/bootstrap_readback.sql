\set ON_ERROR_STOP on

SELECT count(*) FILTER (
         WHERE migration_id = '001_build_control_ctrl001'
           AND checksum_sha256 = :'migration_sha256'
       )::integer AS matching_ledger_rows
FROM build_control.schema_migrations
\gset

\if :matching_ledger_rows
\else
  \echo 'ERROR: migration checksum readback mismatch'
  \quit 5
\endif

DO $test$
BEGIN
  IF (SELECT count(*) FROM build_control.schema_migrations
      WHERE migration_id = '001_build_control_ctrl001') <> 1 THEN
    RAISE EXCEPTION 'migration ledger must contain exactly one CTRL-001 row';
  END IF;

  IF (SELECT r.rolname
      FROM pg_namespace AS n
      JOIN pg_roles AS r ON r.oid = n.nspowner
      WHERE n.nspname = 'build_control') <> 'veroxa_build_owner' THEN
    RAISE EXCEPTION 'schema owner mismatch';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'build_control' AND tableowner <> 'veroxa_build_owner'
  ) OR EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    JOIN pg_roles AS r ON r.oid = p.proowner
    WHERE n.nspname = 'build_control' AND r.rolname <> 'veroxa_build_owner'
  ) THEN
    RAISE EXCEPTION 'object owner mismatch';
  END IF;

  IF (SELECT count(*) FROM pg_trigger AS t
      JOIN pg_class AS c ON c.oid = t.tgrelid
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'build_control' AND NOT t.tgisinternal) < 10
    OR EXISTS (
      SELECT 1 FROM pg_trigger AS t
      JOIN pg_class AS c ON c.oid = t.tgrelid
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'build_control'
        AND NOT t.tgisinternal
        AND t.tgenabled <> 'O'
    )
  THEN
    RAISE EXCEPTION 'required trigger missing or disabled';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'build_control'
      AND p.prosecdef
      AND (
        p.proname NOT IN ('append_record', 'register_owner')
        OR NOT (p.proconfig @> ARRAY['search_path=pg_catalog, build_control'])
      )
  ) THEN
    RAISE EXCEPTION 'SECURITY DEFINER function allowlist/search_path mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
    WHERE n.nspname = 'build_control'
      AND acl.grantee = 0
      AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC function execute privilege detected';
  END IF;

  IF has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'INSERT')
    OR has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'UPDATE')
    OR has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'DELETE')
    OR has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'TRUNCATE')
    OR has_function_privilege(
      'veroxa_build_writer',
      'build_control.register_owner(text,build_control.owner_kind,text,name)',
      'EXECUTE'
    )
    OR has_function_privilege(
      'veroxa_build_writer',
      'build_control.append_record(text,build_control.record_kind,integer,text,build_control.record_status,timestamp with time zone,integer,text,jsonb)',
      'EXECUTE'
    )
  THEN
    RAISE EXCEPTION 'runtime writer has mutation/append authority before caller binding';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname LIKE 'veroxa_build_%'
      AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole
           OR rolinherit OR rolreplication OR rolbypassrls)
  ) OR EXISTS (
    SELECT 1
    FROM pg_auth_members AS membership
    JOIN pg_roles AS granted_role ON granted_role.oid = membership.roleid
    JOIN pg_roles AS member_role ON member_role.oid = membership.member
    WHERE granted_role.rolname LIKE 'veroxa_build_%'
       OR member_role.rolname LIKE 'veroxa_build_%'
  ) THEN
    RAISE EXCEPTION 'build-control role hardening or membership mismatch';
  END IF;
END;
$test$;
SELECT 'bootstrap-readback-ok' AS bootstrap_readback_result;
