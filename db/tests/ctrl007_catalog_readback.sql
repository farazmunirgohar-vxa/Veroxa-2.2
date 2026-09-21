\set ON_ERROR_STOP on
DO $$
DECLARE n integer; f record;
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
