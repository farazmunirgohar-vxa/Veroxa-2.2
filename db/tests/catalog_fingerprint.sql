\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

\if :{?include_build_control_data}
\else
  \set include_build_control_data 0
\endif

-- Use names and canonical definitions instead of OIDs so the digest measures
-- governed state rather than allocation history. This remains safe before the
-- build_control schema exists.
WITH facts AS (
  SELECT 'schema:' || jsonb_build_object(
    'name', n.nspname,
    'owner', owner_role.rolname,
    'acl', COALESCE(n.nspacl::text, '')
  )::text AS fact
  FROM pg_namespace AS n
  JOIN pg_roles AS owner_role ON owner_role.oid = n.nspowner
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'type:' || jsonb_build_object(
    'name', t.typname,
    'kind', t.typtype,
    'category', t.typcategory,
    'not_null', t.typnotnull,
    'owner', owner_role.rolname,
    'acl', COALESCE(t.typacl::text, '')
  )::text
  FROM pg_type AS t
  JOIN pg_namespace AS n ON n.oid = t.typnamespace
  JOIN pg_roles AS owner_role ON owner_role.oid = t.typowner
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'enum:' || jsonb_build_object(
    'type', t.typname,
    'sort_order', e.enumsortorder,
    'label', e.enumlabel
  )::text
  FROM pg_enum AS e
  JOIN pg_type AS t ON t.oid = e.enumtypid
  JOIN pg_namespace AS n ON n.oid = t.typnamespace
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'relation:' || jsonb_build_object(
    'name', c.relname,
    'kind', c.relkind,
    'persistence', c.relpersistence,
    'owner', owner_role.rolname,
    'row_security', c.relrowsecurity,
    'force_row_security', c.relforcerowsecurity,
    'replica_identity', c.relreplident,
    'acl', COALESCE(c.relacl::text, ''),
    'options', COALESCE(c.reloptions::text, '')
  )::text
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  JOIN pg_roles AS owner_role ON owner_role.oid = c.relowner
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'column:' || jsonb_build_object(
    'relation', c.relname,
    'number', a.attnum,
    'name', a.attname,
    'type', format_type(a.atttypid, a.atttypmod),
    'not_null', a.attnotnull,
    'identity', a.attidentity,
    'generated', a.attgenerated,
    'collation', CASE WHEN a.attcollation = 0 THEN NULL
      ELSE collation_namespace.nspname || '.' || collation_row.collname END,
    'default', pg_get_expr(attribute_default.adbin, attribute_default.adrelid),
    'acl', COALESCE(a.attacl::text, '')
  )::text
  FROM pg_attribute AS a
  JOIN pg_class AS c ON c.oid = a.attrelid
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef AS attribute_default
    ON attribute_default.adrelid = a.attrelid
   AND attribute_default.adnum = a.attnum
  LEFT JOIN pg_collation AS collation_row ON collation_row.oid = a.attcollation
  LEFT JOIN pg_namespace AS collation_namespace
    ON collation_namespace.oid = collation_row.collnamespace
  WHERE n.nspname = 'build_control'
    AND a.attnum > 0
    AND NOT a.attisdropped

  UNION ALL
  SELECT 'constraint:' || jsonb_build_object(
    'relation', relation.relname,
    'name', constraint_row.conname,
    'type', constraint_row.contype,
    'deferrable', constraint_row.condeferrable,
    'initially_deferred', constraint_row.condeferred,
    'validated', constraint_row.convalidated,
    'definition', pg_get_constraintdef(constraint_row.oid, true)
  )::text
  FROM pg_constraint AS constraint_row
  JOIN pg_namespace AS n ON n.oid = constraint_row.connamespace
  LEFT JOIN pg_class AS relation ON relation.oid = constraint_row.conrelid
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'index:' || jsonb_build_object(
    'relation', relation.relname,
    'name', index_relation.relname,
    'valid', index_row.indisvalid,
    'ready', index_row.indisready,
    'unique', index_row.indisunique,
    'primary', index_row.indisprimary,
    'definition', pg_get_indexdef(index_row.indexrelid)
  )::text
  FROM pg_index AS index_row
  JOIN pg_class AS relation ON relation.oid = index_row.indrelid
  JOIN pg_class AS index_relation ON index_relation.oid = index_row.indexrelid
  JOIN pg_namespace AS n ON n.oid = relation.relnamespace
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'view:' || jsonb_build_object(
    'name', c.relname,
    'definition', pg_get_viewdef(c.oid, true)
  )::text
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'build_control'
    AND c.relkind IN ('v', 'm')

  UNION ALL
  SELECT 'function:' || jsonb_build_object(
    'name', p.proname,
    'identity_arguments', pg_get_function_identity_arguments(p.oid),
    'result', pg_get_function_result(p.oid),
    'language', language.lanname,
    'owner', owner_role.rolname,
    'kind', p.prokind,
    'security_definer', p.prosecdef,
    'volatility', p.provolatile,
    'parallel', p.proparallel,
    'strict', p.proisstrict,
    'leakproof', p.proleakproof,
    'config', COALESCE(p.proconfig::text, ''),
    'acl', COALESCE(p.proacl::text, ''),
    'definition', pg_get_functiondef(p.oid)
  )::text
  FROM pg_proc AS p
  JOIN pg_namespace AS n ON n.oid = p.pronamespace
  JOIN pg_language AS language ON language.oid = p.prolang
  JOIN pg_roles AS owner_role ON owner_role.oid = p.proowner
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'trigger:' || jsonb_build_object(
    'relation', c.relname,
    'name', trigger_row.tgname,
    'enabled', trigger_row.tgenabled,
    'internal', trigger_row.tgisinternal,
    'definition', pg_get_triggerdef(trigger_row.oid, true)
  )::text
  FROM pg_trigger AS trigger_row
  JOIN pg_class AS c ON c.oid = trigger_row.tgrelid
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'build_control'
    AND NOT trigger_row.tgisinternal

  UNION ALL
  SELECT 'policy:' || jsonb_build_object(
    'relation', c.relname,
    'name', policy.polname,
    'command', policy.polcmd,
    'permissive', policy.polpermissive,
    'roles', policy.polroles::text,
    'using', pg_get_expr(policy.polqual, policy.polrelid),
    'check', pg_get_expr(policy.polwithcheck, policy.polrelid)
  )::text
  FROM pg_policy AS policy
  JOIN pg_class AS c ON c.oid = policy.polrelid
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'default-acl:' || jsonb_build_object(
    'owner', owner_role.rolname,
    'namespace', n.nspname,
    'object_type', default_acl.defaclobjtype,
    'acl', default_acl.defaclacl::text
  )::text
  FROM pg_default_acl AS default_acl
  JOIN pg_roles AS owner_role ON owner_role.oid = default_acl.defaclrole
  LEFT JOIN pg_namespace AS n ON n.oid = default_acl.defaclnamespace
  WHERE n.nspname = 'build_control'

  UNION ALL
  SELECT 'role:' || jsonb_build_object(
    'name', role_row.rolname,
    'login', role_row.rolcanlogin,
    'superuser', role_row.rolsuper,
    'inherit', role_row.rolinherit,
    'create_role', role_row.rolcreaterole,
    'create_database', role_row.rolcreatedb,
    'replication', role_row.rolreplication,
    'bypass_rls', role_row.rolbypassrls,
    'connection_limit', role_row.rolconnlimit,
    'valid_until', role_row.rolvaliduntil,
    'config', COALESCE(role_row.rolconfig::text, '')
  )::text
  FROM pg_roles AS role_row
  WHERE role_row.rolname LIKE 'veroxa_build_%'

  UNION ALL
  SELECT 'membership:' || jsonb_build_object(
    'granted_role', granted_role.rolname,
    'member_role', member_role.rolname,
    'grantor', grantor_role.rolname,
    'admin', membership.admin_option,
    'inherit', membership.inherit_option,
    'set', membership.set_option
  )::text
  FROM pg_auth_members AS membership
  JOIN pg_roles AS granted_role ON granted_role.oid = membership.roleid
  JOIN pg_roles AS member_role ON member_role.oid = membership.member
  JOIN pg_roles AS grantor_role ON grantor_role.oid = membership.grantor
  WHERE granted_role.rolname LIKE 'veroxa_build_%'
     OR member_role.rolname LIKE 'veroxa_build_%'
)
SELECT encode(sha256(convert_to(
  COALESCE(string_agg(fact, E'\n' ORDER BY fact), ''),
  'UTF8'
)), 'hex') AS ctrl001_catalog_sha256
FROM facts
\gset

\if :include_build_control_data
  WITH data_facts AS (
    SELECT 'data:schema_migrations:' || to_jsonb(row_data)::text AS fact
    FROM build_control.schema_migrations AS row_data
    UNION ALL
    SELECT 'data:control_owners:' || to_jsonb(row_data)::text
    FROM build_control.control_owners AS row_data
    UNION ALL
    SELECT 'data:record_identities:' || to_jsonb(row_data)::text
    FROM build_control.record_identities AS row_data
    UNION ALL
    SELECT 'data:record_versions:' || to_jsonb(row_data)::text
    FROM build_control.record_versions AS row_data
    UNION ALL
    SELECT 'data:control_events:' || to_jsonb(row_data)::text
    FROM build_control.control_events AS row_data
    UNION ALL
    SELECT 'data:outbox_events:' || to_jsonb(row_data)::text
    FROM build_control.outbox_events AS row_data
  ), combined_facts AS (
    SELECT 'catalog:' || :'ctrl001_catalog_sha256' AS fact
    UNION ALL
    SELECT fact FROM data_facts
  )
  SELECT 'catalog-fingerprint:' || encode(sha256(convert_to(
    COALESCE(string_agg(fact, E'\n' ORDER BY fact), ''),
    'UTF8'
  )), 'hex')
  FROM combined_facts;
\else
  SELECT 'catalog-fingerprint:' || :'ctrl001_catalog_sha256';
\endif
