\set ON_ERROR_STOP on

WITH namespace_objects AS (
  SELECT jsonb_build_object(
    'kind', 'relation',
    'name', class.oid::regclass::text,
    'relkind', class.relkind,
    'owner', owner.rolname,
    'acl', coalesce(class.relacl::text, ''),
    'definition', CASE
      WHEN class.relkind IN ('v', 'm') THEN pg_get_viewdef(class.oid, true)
      WHEN class.relkind = 'i' THEN pg_get_indexdef(class.oid)
      ELSE '' END
  ) AS value
  FROM pg_catalog.pg_class AS class
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = class.relowner
  WHERE namespace.nspname = 'build_control'
), columns AS (
  SELECT jsonb_build_object(
    'kind', 'column',
    'relation', class.oid::regclass::text,
    'ordinal', attribute.attnum,
    'name', attribute.attname,
    'type', pg_catalog.format_type(attribute.atttypid, attribute.atttypmod),
    'not_null', attribute.attnotnull,
    'identity', attribute.attidentity,
    'generated', attribute.attgenerated,
    'acl', coalesce(attribute.attacl::text, ''),
    'default', pg_get_expr(default_value.adbin, default_value.adrelid)
  ) AS value
  FROM pg_catalog.pg_class AS class
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  JOIN pg_catalog.pg_attribute AS attribute ON attribute.attrelid = class.oid
  LEFT JOIN pg_catalog.pg_attrdef AS default_value
    ON default_value.adrelid = class.oid AND default_value.adnum = attribute.attnum
  WHERE namespace.nspname = 'build_control'
    AND class.relkind IN ('r', 'p', 'v', 'm', 'S')
    AND attribute.attnum > 0 AND NOT attribute.attisdropped
), constraints AS (
  SELECT jsonb_build_object(
    'kind', 'constraint',
    'relation', class.oid::regclass::text,
    'name', constraint_record.conname,
    'type', constraint_record.contype,
    'validated', constraint_record.convalidated,
    'deferrable', constraint_record.condeferrable,
    'initially_deferred', constraint_record.condeferred,
    'definition', pg_get_constraintdef(constraint_record.oid, true)
  ) AS value
  FROM pg_catalog.pg_constraint AS constraint_record
  JOIN pg_catalog.pg_class AS class ON class.oid = constraint_record.conrelid
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  WHERE namespace.nspname = 'build_control'
), triggers AS (
  SELECT jsonb_build_object(
    'kind', 'trigger',
    'relation', class.oid::regclass::text,
    'name', trigger.tgname,
    'enabled', trigger.tgenabled,
    'function_owner', owner.rolname,
    'definition', pg_get_triggerdef(trigger.oid, true)
  ) AS value
  FROM pg_catalog.pg_trigger AS trigger
  JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  JOIN pg_catalog.pg_proc AS function_record ON function_record.oid = trigger.tgfoid
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = function_record.proowner
  WHERE namespace.nspname = 'build_control' AND NOT trigger.tgisinternal
), functions AS (
  SELECT jsonb_build_object(
    'kind', 'function',
    'name', function_record.oid::regprocedure::text,
    'owner', owner.rolname,
    'acl', coalesce(function_record.proacl::text, ''),
    'security_definer', function_record.prosecdef,
    'config', function_record.proconfig,
    'definition', pg_get_functiondef(function_record.oid)
  ) AS value
  FROM pg_catalog.pg_proc AS function_record
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = function_record.pronamespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = function_record.proowner
  WHERE namespace.nspname = 'build_control'
), types AS (
  SELECT jsonb_build_object(
    'kind', 'type',
    'name', 'build_control.' || type_record.typname,
    'owner', owner.rolname,
    'acl', coalesce(type_record.typacl::text, ''),
    'labels', coalesce((
      SELECT jsonb_agg(enum.enumlabel ORDER BY enum.enumsortorder)
      FROM pg_catalog.pg_enum AS enum WHERE enum.enumtypid = type_record.oid
    ), '[]'::jsonb)
  ) AS value
  FROM pg_catalog.pg_type AS type_record
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = type_record.typnamespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = type_record.typowner
  WHERE namespace.nspname = 'build_control'
), roles AS (
  SELECT jsonb_build_object(
    'kind', 'role', 'name', role.rolname,
    'superuser', role.rolsuper, 'inherit', role.rolinherit,
    'create_role', role.rolcreaterole, 'create_db', role.rolcreatedb,
    'can_login', role.rolcanlogin, 'replication', role.rolreplication,
    'bypass_rls', role.rolbypassrls,
    'memberships', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'granted_role', granted.rolname, 'member', member.rolname,
        'admin_option', membership.admin_option
      ) ORDER BY granted.rolname, member.rolname)
      FROM pg_catalog.pg_auth_members AS membership
      JOIN pg_catalog.pg_roles AS granted ON granted.oid = membership.roleid
      JOIN pg_catalog.pg_roles AS member ON member.oid = membership.member
      WHERE membership.roleid = role.oid OR membership.member = role.oid
    ), '[]'::jsonb)
  ) AS value
  FROM pg_catalog.pg_roles AS role
  WHERE role.rolname IN (
    'veroxa_build_owner', 'veroxa_build_identity_admin',
    'veroxa_build_reader', 'veroxa_build_writer',
    'veroxa_pass_guardian', 'veroxa_coordinator_guardian'
  )
), defaults AS (
  SELECT jsonb_build_object(
    'kind', 'default_acl',
    'owner', owner.rolname,
    'namespace', coalesce(namespace.nspname, ''),
    'object_type', default_acl.defaclobjtype,
    'acl', coalesce(default_acl.defaclacl::text, '')
  ) AS value
  FROM pg_catalog.pg_default_acl AS default_acl
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = default_acl.defaclrole
  LEFT JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = default_acl.defaclnamespace
  WHERE owner.rolname IN ('veroxa_pass_guardian', 'veroxa_coordinator_guardian')
), data_state AS (
  SELECT jsonb_build_object(
    'kind', 'data_state',
    'migrations', (SELECT coalesce(jsonb_agg(to_jsonb(migration)
      ORDER BY migration.migration_id), '[]'::jsonb)
      FROM build_control.schema_migrations AS migration),
    'policies', CASE WHEN to_regclass('build_control.coordinator_wave_policies')
      IS NULL THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(to_jsonb(policy)
          ORDER BY policy.program_id, policy.wave_id), '[]'::jsonb)
        FROM build_control.coordinator_wave_policies AS policy) END,
    'admissions', CASE WHEN to_regclass(
      'build_control.coordinator_authority_admissions') IS NULL
      THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(to_jsonb(admission)
          ORDER BY admission.admission_id), '[]'::jsonb)
        FROM build_control.coordinator_authority_admissions AS admission) END,
    'revocations', CASE WHEN to_regclass(
      'build_control.coordinator_authority_revocations') IS NULL
      THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(to_jsonb(revocation)
          ORDER BY revocation.authorization_record_id,
            revocation.authorization_version, revocation.task_id), '[]'::jsonb)
        FROM build_control.coordinator_authority_revocations AS revocation) END,
    'leases', CASE WHEN to_regclass('build_control.coordinator_leases')
      IS NULL THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(to_jsonb(lease)
          ORDER BY lease.lease_id), '[]'::jsonb)
        FROM build_control.coordinator_leases AS lease) END,
    'locks', CASE WHEN to_regclass('build_control.coordinator_lock_claims')
      IS NULL THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(to_jsonb(claim)
          ORDER BY claim.lease_id, claim.lock_identity), '[]'::jsonb)
        FROM build_control.coordinator_lock_claims AS claim) END,
    'events', CASE WHEN to_regclass('build_control.coordinator_lease_events')
      IS NULL THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(to_jsonb(event)
          ORDER BY event.lease_id, event.sequence), '[]'::jsonb)
        FROM build_control.coordinator_lease_events AS event) END
  ) AS value
), combined AS (
  SELECT value FROM namespace_objects
  UNION ALL SELECT value FROM columns
  UNION ALL SELECT value FROM constraints
  UNION ALL SELECT value FROM triggers
  UNION ALL SELECT value FROM functions
  UNION ALL SELECT value FROM types
  UNION ALL SELECT value FROM roles
  UNION ALL SELECT value FROM defaults
  UNION ALL SELECT value FROM data_state
)
SELECT 'ctrl003-catalog-fingerprint:' || encode(sha256(convert_to(
  coalesce(jsonb_agg(value ORDER BY value::text), '[]'::jsonb)::text,
  'UTF8'
)), 'hex') AS ctrl003_catalog_fingerprint
FROM combined;
