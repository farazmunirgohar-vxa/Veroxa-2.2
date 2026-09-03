\set ON_ERROR_STOP on

WITH ctrl002_relations AS (
  SELECT class.oid, class.relname, class.relkind
  FROM pg_catalog.pg_class AS class
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
  WHERE namespace.nspname = 'build_control'
    AND (
      class.relname LIKE 'program_%'
      OR class.relname LIKE 'gate_%'
      OR class.relname LIKE 'wave_%'
      OR class.relname LIKE 'task_%'
      OR class.relname IN (
        'control_owners', 'record_identities', 'record_versions',
        'control_events', 'outbox_events', 'record_history', 'record_heads',
        'eligible_tasks', 'primary_next',
        'current_state_invalidations'
      )
    )
), ctrl002_objects AS (
  SELECT jsonb_build_object(
    'kind', relation.relkind,
    'name', 'build_control.' || relation.relname,
    'owner', role.rolname,
    'owner_is_guardian', role.rolname = 'veroxa_pass_guardian',
    'acl', coalesce(class.relacl::text, ''),
    'definition', CASE
      WHEN relation.relkind IN ('v', 'm') THEN pg_get_viewdef(relation.oid, true)
      WHEN relation.relkind = 'i' THEN pg_get_indexdef(relation.oid)
      ELSE ''
    END
  ) AS object_value
  FROM ctrl002_relations AS relation
  JOIN pg_catalog.pg_class AS class ON class.oid = relation.oid
  JOIN pg_catalog.pg_roles AS role ON role.oid = class.relowner
), ctrl002_columns AS (
  SELECT jsonb_build_object(
    'kind', 'column',
    'relation', 'build_control.' || relation.relname,
    'ordinal', attribute.attnum,
    'name', attribute.attname,
    'type', pg_catalog.format_type(attribute.atttypid, attribute.atttypmod),
    'not_null', attribute.attnotnull,
    'identity', attribute.attidentity,
    'generated', attribute.attgenerated,
    'acl', coalesce(attribute.attacl::text, ''),
    'default', pg_get_expr(default_value.adbin, default_value.adrelid)
  ) AS object_value
  FROM ctrl002_relations AS relation
  JOIN pg_catalog.pg_attribute AS attribute ON attribute.attrelid = relation.oid
  LEFT JOIN pg_catalog.pg_attrdef AS default_value
    ON default_value.adrelid = relation.oid
    AND default_value.adnum = attribute.attnum
  WHERE relation.relkind IN ('r', 'p', 'v', 'm')
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped
), ctrl002_constraints AS (
  SELECT jsonb_build_object(
    'kind', 'constraint',
    'relation', 'build_control.' || relation.relname,
    'name', constraint_record.conname,
    'type', constraint_record.contype,
    'validated', constraint_record.convalidated,
    'deferrable', constraint_record.condeferrable,
    'initially_deferred', constraint_record.condeferred,
    'definition', pg_get_constraintdef(constraint_record.oid, true)
  ) AS object_value
  FROM ctrl002_relations AS relation
  JOIN pg_catalog.pg_constraint AS constraint_record
    ON constraint_record.conrelid = relation.oid
), ctrl002_triggers AS (
  SELECT jsonb_build_object(
    'kind', 'trigger',
    'relation', 'build_control.' || relation.relname,
    'name', trigger.tgname,
    'enabled', trigger.tgenabled,
    'deferrable', trigger.tgdeferrable,
    'initially_deferred', trigger.tginitdeferred,
    'function_owner', trigger_owner.rolname,
    'definition', pg_get_triggerdef(trigger.oid, true)
  ) AS object_value
  FROM ctrl002_relations AS relation
  JOIN pg_catalog.pg_trigger AS trigger ON trigger.tgrelid = relation.oid
  JOIN pg_catalog.pg_proc AS trigger_function
    ON trigger_function.oid = trigger.tgfoid
  JOIN pg_catalog.pg_roles AS trigger_owner
    ON trigger_owner.oid = trigger_function.proowner
  WHERE NOT trigger.tgisinternal
), ctrl002_functions AS (
  SELECT jsonb_build_object(
    'kind', 'function',
    'name', procedure.oid::regprocedure::text,
    'owner', role.rolname,
    'owner_is_guardian', role.rolname = 'veroxa_pass_guardian',
    'acl', coalesce(procedure.proacl::text, ''),
    'security_definer', procedure.prosecdef,
    'config', procedure.proconfig,
    'definition', pg_get_functiondef(procedure.oid)
  ) AS object_value
  FROM pg_catalog.pg_proc AS procedure
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
  JOIN pg_catalog.pg_roles AS role ON role.oid = procedure.proowner
  WHERE namespace.nspname = 'build_control'
    AND procedure.proname IN (
      'reject_mutation',
      'reject_sensitive_row',
      'jsonb_has_only_keys',
      'jsonb_has_required_keys',
      'jsonb_is_string_array',
      'jsonb_is_nonempty_string_array',
      'jsonb_is_nonempty_string_map',
      'jsonb_is_nonempty_scalar_map',
      'jsonb_is_source_ref_array',
      'payload_has_forbidden_key',
      'payload_has_secret_value',
      'validate_ref',
      'validate_rfc3339_timestamp',
      'assert_exact_record_ref',
      'assert_owner_exists',
      'validate_current_state_observations',
      'validate_record_payload',
      'status_allowed',
      'validate_record_version_insert',
      'emit_record_version_event',
      'ensure_identity_has_version',
      'ensure_event_has_outbox',
      'validate_program_version_insert',
      'validate_gate_identity_insert',
      'validate_gate_version_insert',
      'validate_wave_identity_insert',
      'validate_wave_version_insert',
      'validate_task_identity_insert',
      'validate_task_version_insert',
      'validate_task_lock_insert',
      'validate_dependency_insert',
      'validate_exit_criterion_insert',
      'validate_coverage_insert',
      'ensure_task_event_has_outbox',
      'task_lock_manifest',
      'admit_task_pass_authorization',
      'authorization_allows_task_pass',
      'current_state_record_is_exact',
      'task_pass_bundle_is_complete',
      'successor_is_eligible_at',
      'ensure_task_pass_bundle_complete',
      'activate_wave',
      'project_eligible_set',
      'close_task_pass_atomic'
    )
), ctrl002_types AS (
  SELECT jsonb_build_object(
    'kind', 'type',
    'name', 'build_control.' || type_record.typname,
    'owner', role.rolname,
    'acl', coalesce(type_record.typacl::text, ''),
    'labels', coalesce((
      SELECT jsonb_agg(enum.enumlabel ORDER BY enum.enumsortorder)
      FROM pg_catalog.pg_enum AS enum
      WHERE enum.enumtypid = type_record.oid
    ), '[]'::jsonb)
  ) AS object_value
  FROM pg_catalog.pg_type AS type_record
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = type_record.typnamespace
  JOIN pg_catalog.pg_roles AS role ON role.oid = type_record.typowner
  WHERE namespace.nspname = 'build_control'
    AND type_record.typname IN (
      'owner_kind', 'owner_status', 'record_kind', 'record_status',
      'program_runtime_status', 'gate_runtime_status',
      'wave_runtime_status', 'task_runtime_status'
    )
), ctrl002_roles AS (
  SELECT jsonb_build_object(
    'kind', 'role',
    'name', role.rolname,
    'superuser', role.rolsuper,
    'inherit', role.rolinherit,
    'create_role', role.rolcreaterole,
    'create_db', role.rolcreatedb,
    'can_login', role.rolcanlogin,
    'replication', role.rolreplication,
    'bypass_rls', role.rolbypassrls,
    'memberships', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'granted_role', granted.rolname,
        'member', member.rolname,
        'admin_option', membership.admin_option
      ) ORDER BY granted.rolname, member.rolname)
      FROM pg_catalog.pg_auth_members AS membership
      JOIN pg_catalog.pg_roles AS granted ON granted.oid = membership.roleid
      JOIN pg_catalog.pg_roles AS member ON member.oid = membership.member
      WHERE membership.roleid = role.oid OR membership.member = role.oid
    ), '[]'::jsonb)
  ) AS object_value
  FROM pg_catalog.pg_roles AS role
  WHERE role.rolname = 'veroxa_pass_guardian'
), ctrl002_schema AS (
  SELECT jsonb_build_object(
    'kind', 'schema',
    'name', namespace.nspname,
    'owner', role.rolname,
    'acl', coalesce(namespace.nspacl::text, '')
  ) AS object_value
  FROM pg_catalog.pg_namespace AS namespace
  JOIN pg_catalog.pg_roles AS role ON role.oid = namespace.nspowner
  WHERE namespace.nspname = 'build_control'
), ctrl002_migration AS (
  SELECT jsonb_build_object(
    'kind', 'migration',
    'migration_id', migration_id,
    'checksum_sha256', checksum_sha256,
    'source_path', source_path
  ) AS object_value
  FROM build_control.schema_migrations
  WHERE migration_id = '002_build_control_program_dag'
), combined AS (
  SELECT object_value FROM ctrl002_objects
  UNION ALL SELECT object_value FROM ctrl002_columns
  UNION ALL SELECT object_value FROM ctrl002_constraints
  UNION ALL SELECT object_value FROM ctrl002_triggers
  UNION ALL SELECT object_value FROM ctrl002_functions
  UNION ALL SELECT object_value FROM ctrl002_types
  UNION ALL SELECT object_value FROM ctrl002_roles
  UNION ALL SELECT object_value FROM ctrl002_schema
  UNION ALL SELECT object_value FROM ctrl002_migration
)
SELECT 'ctrl002-catalog-fingerprint:' || encode(sha256(convert_to(
  coalesce(jsonb_agg(object_value ORDER BY object_value::text), '[]'::jsonb)::text,
  'UTF8'
)), 'hex') AS ctrl002_catalog_fingerprint
FROM combined;
