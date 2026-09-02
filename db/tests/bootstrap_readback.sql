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
    SELECT 1
    FROM pg_class AS c
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    JOIN pg_roles AS r ON r.oid = c.relowner
    WHERE n.nspname = 'build_control'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i')
      AND r.rolname <> 'veroxa_build_owner'
  ) OR EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    JOIN pg_roles AS r ON r.oid = p.proowner
    WHERE n.nspname = 'build_control' AND r.rolname <> 'veroxa_build_owner'
  ) THEN
    RAISE EXCEPTION 'relation, view, index, sequence, or function owner mismatch';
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

  IF to_regprocedure('build_control.register_owner(text,build_control.owner_kind,text,name)') IS NULL
    OR to_regprocedure('build_control.append_record(text,build_control.record_kind,integer,text,build_control.record_status,timestamp with time zone,integer,text,jsonb)') IS NULL
    OR (SELECT count(*) FROM pg_proc AS p
        JOIN pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname = 'build_control' AND p.prosecdef) <> 2
    OR EXISTS (
      SELECT 1
      FROM pg_proc AS p
      JOIN pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'build_control'
        AND p.prosecdef
        AND (
          p.oid NOT IN (
            to_regprocedure('build_control.register_owner(text,build_control.owner_kind,text,name)'),
            to_regprocedure('build_control.append_record(text,build_control.record_kind,integer,text,build_control.record_status,timestamp with time zone,integer,text,jsonb)')
          )
          OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, build_control']
        )
    )
  THEN
    RAISE EXCEPTION 'exact SECURITY DEFINER signature set/search_path mismatch';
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
    SELECT 1
    FROM pg_roles AS exposed
    WHERE exposed.rolname IN ('anon', 'authenticated', 'service_role')
      AND (
        has_schema_privilege(exposed.rolname, 'build_control', 'USAGE')
        OR has_schema_privilege(exposed.rolname, 'build_control', 'CREATE')
        OR EXISTS (
          SELECT 1 FROM pg_class AS c
          JOIN pg_namespace AS n ON n.oid = c.relnamespace
          WHERE n.nspname = 'build_control'
            AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND has_table_privilege(
              exposed.rolname,
              c.oid,
              'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'
            )
        )
        OR EXISTS (
          SELECT 1 FROM pg_class AS c
          JOIN pg_namespace AS n ON n.oid = c.relnamespace
          WHERE n.nspname = 'build_control'
            AND CASE WHEN c.relkind = 'S'
              THEN has_sequence_privilege(exposed.rolname, c.oid, 'SELECT,USAGE,UPDATE')
              ELSE false
            END
        )
        OR EXISTS (
          SELECT 1 FROM pg_proc AS p
          JOIN pg_namespace AS n ON n.oid = p.pronamespace
          WHERE n.nspname = 'build_control'
            AND has_function_privilege(exposed.rolname, p.oid, 'EXECUTE')
        )
      )
  ) THEN
    RAISE EXCEPTION 'exposed role has effective build_control access';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_auth_members AS membership
    JOIN pg_roles AS granted_role ON granted_role.oid = membership.roleid
    JOIN pg_roles AS member_role ON member_role.oid = membership.member
    WHERE granted_role.rolname IN ('anon', 'authenticated', 'service_role')
       OR member_role.rolname IN ('anon', 'authenticated', 'service_role')
  ) THEN
    RAISE EXCEPTION 'exposed-role fixture has an unexpected membership';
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
