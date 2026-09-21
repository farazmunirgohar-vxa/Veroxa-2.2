\set ON_ERROR_STOP on
DO $$
DECLARE
  n integer;
  f record;
  projection_contract jsonb;
  projection_row build_execution.guard_incident_projection%ROWTYPE;
BEGIN
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='veroxa_execution_guardian'
      AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'execution guardian absent or unsafe'; END IF;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE ns.nspname='build_execution' AND c.relkind='r'
      AND c.relname IN ('guard_policies','guard_observations','guard_evaluations',
        'guard_incidents','guard_incident_callbacks') AND c.relrowsecurity;
  IF n<>5 THEN RAISE EXCEPTION 'expected five RLS CTRL007 tables, got %',n; END IF;
  SELECT count(*) INTO n FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid
    JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='build_execution'
      AND c.relname IN ('guard_policies','guard_observations','guard_evaluations',
        'guard_incidents','guard_incident_callbacks')
      AND NOT tr.tgisinternal AND tr.tgname='immutable_ctrl007_row';
  IF n<>5 THEN RAISE EXCEPTION 'append-only CTRL007 row guards absent'; END IF;
  IF has_table_privilege('public','build_execution.guard_policies','SELECT')
    OR has_table_privilege('public','build_execution.guard_incident_projection','SELECT')
    OR has_function_privilege('public','build_execution.admit_guard_policy(jsonb)','EXECUTE')
    OR has_function_privilege('public','build_execution.evaluate_guard(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'PUBLIC CTRL007 privilege leaked'; END IF;
  IF NOT has_function_privilege('veroxa_action_actor','build_execution.admit_guard_policy(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_actor','build_execution.record_guard_observation(jsonb)','EXECUTE')
    OR has_function_privilege('veroxa_action_actor','build_execution.evaluate_guard(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_attestor','build_execution.evaluate_guard(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_attestor','build_execution.record_guard_incident(jsonb)','EXECUTE')
    OR has_table_privilege('veroxa_action_actor','build_execution.guard_observations','SELECT') THEN
    RAISE EXCEPTION 'CTRL007 authenticated API boundary mismatch'; END IF;
  IF has_table_privilege('veroxa_execution_guardian','build_control.coordinator_leases','SELECT')
    OR has_table_privilege('veroxa_execution_guardian','build_control.coordinator_capacity_revisions','SELECT')
    OR NOT has_table_privilege('veroxa_execution_guardian','build_control.ctrl007_coordinator_source','SELECT')
    OR NOT has_table_privilege('veroxa_execution_guardian','build_control.ctrl007_capacity_source','SELECT') THEN
    RAISE EXCEPTION 'CTRL007 predecessor projection ACL mismatch'; END IF;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE (ns.nspname,c.relname,pg_get_userbyid(c.relowner)) IN (
      ('build_control','ctrl007_coordinator_source','veroxa_coordinator_guardian'),
      ('build_control','ctrl007_capacity_source','veroxa_coordinator_guardian'),
      ('build_execution','ctrl007_receipt_source','veroxa_execution_guardian'),
      ('build_execution','guard_incident_projection','veroxa_execution_guardian'))
      AND c.relkind='v' AND coalesce(c.reloptions,ARRAY[]::text[]) @> ARRAY['security_barrier=true'];
  IF n<>4 THEN RAISE EXCEPTION 'CTRL007 view owner or security barrier mismatch'; END IF;
  SELECT jsonb_agg(jsonb_build_array(
      c.ordinal_position,c.column_name,c.data_type,c.udt_schema,c.udt_name)
      ORDER BY c.ordinal_position)
    INTO projection_contract
    FROM information_schema.columns c
    WHERE c.table_schema='build_execution' AND c.table_name='guard_incident_projection';
  IF projection_contract IS DISTINCT FROM jsonb_build_array(
      jsonb_build_array(1,'incident_id','text','pg_catalog','text'),
      jsonb_build_array(2,'incident_version','integer','pg_catalog','int4'),
      jsonb_build_array(3,'project','text','pg_catalog','text'),
      jsonb_build_array(4,'task_id','text','pg_catalog','text'),
      jsonb_build_array(5,'task_version','integer','pg_catalog','int4'),
      jsonb_build_array(6,'attempt_id','text','pg_catalog','text'),
      jsonb_build_array(7,'lease_id','text','pg_catalog','text'),
      jsonb_build_array(8,'runtime_generation','bigint','pg_catalog','int8'),
      jsonb_build_array(9,'fence_token','bigint','pg_catalog','int8'),
      jsonb_build_array(10,'exact_verified_state','USER-DEFINED','build_execution','ctrl007_state'),
      jsonb_build_array(11,'last_useful_evidence_sha256','text','pg_catalog','text'),
      jsonb_build_array(12,'last_useful_at','timestamp with time zone','pg_catalog','timestamptz'),
      jsonb_build_array(13,'why_stopped_or_unobservable','text','pg_catalog','text'),
      jsonb_build_array(14,'recovery_attempted_and_result','text','pg_catalog','text'),
      jsonb_build_array(15,'other_approved_work','text','pg_catalog','text'),
      jsonb_build_array(16,'action_needed_from_faraz','text','pg_catalog','text'),
      jsonb_build_array(17,'automatic_retry_condition','text','pg_catalog','text'),
      jsonb_build_array(18,'retry_after','timestamp with time zone','pg_catalog','timestamptz'),
      jsonb_build_array(19,'evidence_set_sha256','text','pg_catalog','text'),
      jsonb_build_array(20,'incident_evidence_sha256','text','pg_catalog','text')) THEN
    RAISE EXCEPTION 'CTRL007 incident projection ordinal name/type contract mismatch: %',
      projection_contract;
  END IF;
  -- Every expression is evaluated when this reusable check runs after incident creation.
  IF EXISTS(SELECT FROM build_execution.guard_incidents) THEN
    SELECT p.incident_id,p.incident_version,p.project,p.task_id,p.task_version,
      p.attempt_id,p.lease_id,p.runtime_generation,p.fence_token,p.exact_verified_state,
      p.last_useful_evidence_sha256,p.last_useful_at,p.why_stopped_or_unobservable,
      p.recovery_attempted_and_result,p.other_approved_work,p.action_needed_from_faraz,
      p.automatic_retry_condition,p.retry_after,p.evidence_set_sha256,
      p.incident_evidence_sha256
      INTO STRICT projection_row
      FROM build_execution.guard_incident_projection p
      ORDER BY p.incident_version,p.incident_id LIMIT 1;
    IF (SELECT count(*) FROM jsonb_each(to_jsonb(projection_row)))<>20
      OR EXISTS(SELECT FROM jsonb_each(to_jsonb(projection_row)) field WHERE field.value='null'::jsonb) THEN
      RAISE EXCEPTION 'CTRL007 incident projection all-column row read failed';
    END IF;
  END IF;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='build_execution' AND p.proname IN (
      'ctrl007_coordinator_snapshot','ctrl007_capacity_snapshot','ctrl007_receipt_snapshot',
      'ctrl007_request_sha','ctrl007_trusted_instant','admit_guard_policy','record_guard_observation',
      'evaluate_guard','record_guard_incident');
  IF n<>9 THEN RAISE EXCEPTION 'expected exact nine CTRL007 functions, got %',n; END IF;
  FOR f IN SELECT p.oid::regprocedure signature,p.prosecdef,p.proconfig,
      pg_get_userbyid(p.proowner) owner_name
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='build_execution' AND p.proname IN (
      'ctrl007_coordinator_snapshot','ctrl007_capacity_snapshot','ctrl007_receipt_snapshot',
      'ctrl007_request_sha','ctrl007_trusted_instant','admit_guard_policy','record_guard_observation',
      'evaluate_guard','record_guard_incident') LOOP
    IF f.prosecdef IS DISTINCT FROM true OR f.proconfig IS NULL
      OR NOT EXISTS(SELECT FROM unnest(f.proconfig) x WHERE x LIKE 'search_path=%')
      OR f.owner_name IS DISTINCT FROM 'veroxa_execution_guardian' THEN
      RAISE EXCEPTION 'unsafe CTRL007 function %',f.signature; END IF;
  END LOOP;
  IF NOT EXISTS(SELECT FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid
      JOIN pg_namespace ns ON ns.oid=r.relnamespace
      WHERE ns.nspname='build_execution' AND r.relname='guard_incidents'
        AND c.conname='guard_incident_policy_version' AND c.contype='u') THEN
    RAISE EXCEPTION 'CTRL007 policy/version uniqueness invariant absent'; END IF;
END $$;
SELECT 'ctrl007-catalog-readback-ok';
