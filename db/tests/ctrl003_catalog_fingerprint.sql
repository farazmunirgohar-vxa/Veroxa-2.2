\set ON_ERROR_STOP on

WITH namespace_state AS (
  SELECT jsonb_build_object(
    'kind', 'schema',
    'name', namespace.nspname,
    'owner', owner.rolname,
    'acl', canonical_acl.value
  ) AS value
  FROM pg_catalog.pg_namespace AS namespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = namespace.nspowner
  LEFT JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'grantor', pg_catalog.pg_get_userbyid(acl.grantor),
      'grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      'privilege_type', acl.privilege_type,
      'is_grantable', acl.is_grantable
    ) ORDER BY pg_catalog.pg_get_userbyid(acl.grantor),
      CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      acl.privilege_type, acl.is_grantable), '[]'::jsonb) AS value
    FROM pg_catalog.aclexplode(coalesce(namespace.nspacl,
      pg_catalog.acldefault('n', namespace.nspowner))) AS acl
  ) AS canonical_acl ON true
  WHERE namespace.nspname = 'build_control'
), relation_kinds AS (
  SELECT pg_catalog.string_agg(
    observed.kind || '=' || observed.object_count::text, ','
    ORDER BY observed.kind COLLATE "C") AS value
  FROM (
    SELECT class.relkind::text AS kind, count(*) AS object_count
    FROM pg_catalog.pg_class AS class
    JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'build_control'
    GROUP BY class.relkind
  ) AS observed
), namespace_objects AS (
  SELECT jsonb_build_object(
    'kind', 'relation',
    'name', class.oid::regclass::text,
    'relkind', class.relkind,
    'rls_enabled', class.relrowsecurity,
    'rls_forced', class.relforcerowsecurity,
    'owner', owner.rolname,
    'acl', canonical_acl.value,
    'definition', CASE
      WHEN class.relkind IN ('v', 'm') THEN pg_get_viewdef(class.oid, true)
      WHEN class.relkind = 'i' THEN pg_get_indexdef(class.oid)
      ELSE '' END
  ) AS value
  FROM pg_catalog.pg_class AS class
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = class.relowner
  LEFT JOIN LATERAL (
    SELECT CASE
      WHEN class.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'grantor', pg_catalog.pg_get_userbyid(acl.grantor),
          'grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
            ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
          'privilege_type', acl.privilege_type,
          'is_grantable', acl.is_grantable
        ) ORDER BY pg_catalog.pg_get_userbyid(acl.grantor),
          CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
            ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
          acl.privilege_type, acl.is_grantable), '[]'::jsonb)
        FROM pg_catalog.aclexplode(coalesce(class.relacl, CASE
          WHEN class.relkind = 'S'
            THEN pg_catalog.acldefault('s', class.relowner)
          ELSE pg_catalog.acldefault('r', class.relowner)
        END)) AS acl
      )
      ELSE '[]'::jsonb
    END AS value
  ) AS canonical_acl ON true
  WHERE namespace.nspname = 'build_control'
), policies AS (
  SELECT jsonb_build_object('kind','policy','relation',pol.polrelid::regclass::text,
    'name',pol.polname,'command',pol.polcmd,'permissive',pol.polpermissive,
    'roles',(SELECT jsonb_agg(CASE WHEN roleid=0 THEN 'PUBLIC' ELSE pg_get_userbyid(roleid) END ORDER BY CASE WHEN roleid=0 THEN 'PUBLIC' ELSE pg_get_userbyid(roleid) END) FROM unnest(pol.polroles) AS r(roleid)),
    'using',pg_get_expr(pol.polqual,pol.polrelid),'check',pg_get_expr(pol.polwithcheck,pol.polrelid)) AS value
  FROM pg_policy pol JOIN pg_class c ON c.oid=pol.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='build_control'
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
    'acl', canonical_acl.value,
    'default', pg_get_expr(default_value.adbin, default_value.adrelid)
  ) AS value
  FROM pg_catalog.pg_class AS class
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  JOIN pg_catalog.pg_attribute AS attribute ON attribute.attrelid = class.oid
  LEFT JOIN pg_catalog.pg_attrdef AS default_value
    ON default_value.adrelid = class.oid AND default_value.adnum = attribute.attnum
  LEFT JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'grantor', pg_catalog.pg_get_userbyid(acl.grantor),
      'grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      'privilege_type', acl.privilege_type,
      'is_grantable', acl.is_grantable
    ) ORDER BY pg_catalog.pg_get_userbyid(acl.grantor),
      CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      acl.privilege_type, acl.is_grantable), '[]'::jsonb) AS value
    FROM pg_catalog.aclexplode(coalesce(attribute.attacl,
      pg_catalog.acldefault('c', class.relowner))) AS acl
  ) AS canonical_acl ON true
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
    'acl', canonical_acl.value,
    'security_definer', function_record.prosecdef,
    'config', coalesce((
      SELECT jsonb_agg(config.setting ORDER BY config.setting)
      FROM pg_catalog.unnest(function_record.proconfig) AS config(setting)
    ), '[]'::jsonb),
    'definition', pg_get_functiondef(function_record.oid)
  ) AS value
  FROM pg_catalog.pg_proc AS function_record
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = function_record.pronamespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = function_record.proowner
  LEFT JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'grantor', pg_catalog.pg_get_userbyid(acl.grantor),
      'grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      'privilege_type', acl.privilege_type,
      'is_grantable', acl.is_grantable
    ) ORDER BY pg_catalog.pg_get_userbyid(acl.grantor),
      CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      acl.privilege_type, acl.is_grantable), '[]'::jsonb) AS value
    FROM pg_catalog.aclexplode(coalesce(function_record.proacl,
      pg_catalog.acldefault('f', function_record.proowner))) AS acl
  ) AS canonical_acl ON true
  WHERE namespace.nspname = 'build_control'
), types AS (
  SELECT jsonb_build_object(
    'kind', 'type',
    'name', 'build_control.' || type_record.typname,
    'owner', owner.rolname,
    'acl', canonical_acl.value,
    'labels', coalesce((
      SELECT jsonb_agg(enum.enumlabel ORDER BY enum.enumsortorder)
      FROM pg_catalog.pg_enum AS enum WHERE enum.enumtypid = type_record.oid
    ), '[]'::jsonb)
  ) AS value
  FROM pg_catalog.pg_type AS type_record
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = type_record.typnamespace
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = type_record.typowner
  LEFT JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'grantor', pg_catalog.pg_get_userbyid(acl.grantor),
      'grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      'privilege_type', acl.privilege_type,
      'is_grantable', acl.is_grantable
    ) ORDER BY pg_catalog.pg_get_userbyid(acl.grantor),
      CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      acl.privilege_type, acl.is_grantable), '[]'::jsonb) AS value
    FROM pg_catalog.aclexplode(coalesce(type_record.typacl,
      pg_catalog.acldefault('T', type_record.typowner))) AS acl
  ) AS canonical_acl ON true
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
        'grantor', grantor.rolname,
        'admin_option', membership.admin_option,
        'inherit_option', membership.inherit_option,
        'set_option', membership.set_option
      ) ORDER BY granted.rolname, member.rolname, grantor.rolname,
        membership.admin_option, membership.inherit_option,
        membership.set_option)
      FROM pg_catalog.pg_auth_members AS membership
      JOIN pg_catalog.pg_roles AS granted ON granted.oid = membership.roleid
      JOIN pg_catalog.pg_roles AS member ON member.oid = membership.member
      JOIN pg_catalog.pg_roles AS grantor ON grantor.oid = membership.grantor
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
    'acl', canonical_acl.value
  ) AS value
  FROM pg_catalog.pg_default_acl AS default_acl
  JOIN pg_catalog.pg_roles AS owner ON owner.oid = default_acl.defaclrole
  LEFT JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = default_acl.defaclnamespace
  LEFT JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'grantor', pg_catalog.pg_get_userbyid(acl.grantor),
      'grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      'privilege_type', acl.privilege_type,
      'is_grantable', acl.is_grantable
    ) ORDER BY pg_catalog.pg_get_userbyid(acl.grantor),
      CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
      acl.privilege_type, acl.is_grantable), '[]'::jsonb) AS value
    FROM pg_catalog.aclexplode(default_acl.defaclacl) AS acl
  ) AS canonical_acl ON true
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
          ORDER BY policy.program_id, policy.wave_id, policy.control_epoch),
          '[]'::jsonb)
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
        FROM build_control.coordinator_lease_events AS event) END,
    'fence_sequence', CASE WHEN to_regclass(
        'build_control.coordinator_fence_tokens') IS NULL
      THEN '{}'::jsonb ELSE (
        SELECT jsonb_build_object(
          'last_value', sequence_state.last_value,
          'is_called', sequence_state.is_called,
          'data_type', pg_catalog.format_type(sequence_catalog.seqtypid, NULL),
          'start_value', sequence_catalog.seqstart,
          'increment_by', sequence_catalog.seqincrement,
          'minimum_value', sequence_catalog.seqmin,
          'maximum_value', sequence_catalog.seqmax,
          'cache_size', sequence_catalog.seqcache,
          'cycles', sequence_catalog.seqcycle
        )
        FROM build_control.coordinator_fence_tokens AS sequence_state
        JOIN pg_catalog.pg_sequence AS sequence_catalog
          ON sequence_catalog.seqrelid =
            'build_control.coordinator_fence_tokens'::regclass
      ) END
  ) AS value
), combined AS (
  SELECT 'relations'::text AS section, value FROM namespace_state
  UNION ALL SELECT 'relations', value FROM namespace_objects
  UNION ALL SELECT 'policies', value FROM policies
  UNION ALL SELECT 'columns', value FROM columns
  UNION ALL SELECT 'constraints', value FROM constraints
  UNION ALL SELECT 'triggers', value FROM triggers
  UNION ALL SELECT 'functions', value FROM functions
  UNION ALL SELECT 'types', value FROM types
  UNION ALL SELECT 'roles', value FROM roles
  UNION ALL SELECT 'default_acls', value FROM defaults
  UNION ALL SELECT 'data_state', value FROM data_state
), expected_sections(section) AS (
  VALUES
    ('relations'::text),
    ('policies'),
    ('columns'),
    ('constraints'),
    ('triggers'),
    ('functions'),
    ('types'),
    ('roles'),
    ('default_acls'),
    ('data_state')
), section_fingerprints AS (
  SELECT expected_sections.section, encode(sha256(convert_to(
    coalesce(
      jsonb_agg(combined.value ORDER BY combined.value::text)
        FILTER (WHERE combined.value IS NOT NULL),
      '[]'::jsonb
    )::text,
    'UTF8'
  )), 'hex') AS fingerprint
  FROM expected_sections
  LEFT JOIN combined ON combined.section = expected_sections.section
  GROUP BY expected_sections.section
), total_fingerprint AS (
  SELECT encode(sha256(convert_to(
    coalesce(jsonb_agg(value ORDER BY value::text), '[]'::jsonb)::text,
    'UTF8'
  )), 'hex') AS fingerprint
  FROM combined
), output_rows AS (
  SELECT -1 AS output_order, '' AS section,
    'ctrl003-catalog-relkinds:' || value AS value
  FROM relation_kinds
  UNION ALL
  SELECT 0, section,
    'ctrl003-catalog-section:' || section || ':' || fingerprint AS value
  FROM section_fingerprints
  UNION ALL
  SELECT 1, '', 'ctrl003-catalog-fingerprint:' || fingerprint
  FROM total_fingerprint
)
SELECT value AS ctrl003_catalog_fingerprint
FROM output_rows
ORDER BY output_order, section;
