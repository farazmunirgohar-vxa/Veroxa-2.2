\set ON_ERROR_STOP on
DO $$
DECLARE n integer; f record;
BEGIN
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='veroxa_execution_guardian'
      AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'execution guardian absent or unsafe'; END IF;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE ns.nspname='build_execution' AND c.relkind='r'
      AND c.relname IN ('recovery_cases','recovery_events','action_reconciliations','recovery_handoff_links')
      AND c.relrowsecurity;
  IF n<>4 THEN RAISE EXCEPTION 'expected four RLS CTRL006 tables, got %',n; END IF;
  SELECT count(*) INTO n FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid
    JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE ns.nspname='build_execution'
      AND c.relname IN ('recovery_cases','recovery_events','action_reconciliations','recovery_handoff_links')
      AND NOT tr.tgisinternal AND tr.tgname='immutable_ctrl006_row';
  IF n<>4 THEN RAISE EXCEPTION 'append-only row guards absent'; END IF;
  IF has_schema_privilege('public','build_execution','USAGE')
    OR has_table_privilege('public','build_execution.recovery_cases','SELECT')
    OR has_function_privilege('public','build_execution.open_recovery_case(jsonb)','EXECUTE')
    OR has_function_privilege('public','build_control.ctrl006_recovery_snapshot(text)','EXECUTE')
    OR has_function_privilege('public','build_control.ctrl006_authority_reissue_snapshot(text)','EXECUTE')
    OR has_function_privilege('public','build_action.ctrl006_unsettled_request_binding(text,text,integer,text,text,text,text)','EXECUTE')
    OR has_function_privilege('public','build_action.ctrl006_unsettled_request_target_sha(text,text,integer,text,text,text,text)','EXECUTE')
    OR has_function_privilege('public','build_execution.ctrl006_failure_fingerprint(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'PUBLIC CTRL006 privilege leaked'; END IF;
  IF NOT has_function_privilege('veroxa_action_actor','build_execution.open_recovery_case(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_actor','build_execution.reconcile_uncertain_action(text,jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_actor','build_execution.recovery_case_ready(text)','EXECUTE')
    OR has_function_privilege('veroxa_action_actor','build_execution.record_action_target_readback(text,text,text,text)','EXECUTE')
    OR has_table_privilege('veroxa_action_actor','build_execution.recovery_cases','SELECT') THEN
    RAISE EXCEPTION 'actor API boundary mismatch'; END IF;
  IF NOT has_function_privilege('veroxa_action_attestor','build_execution.append_recovery_event(text,jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_attestor','build_execution.record_action_target_readback(text,text,text,text)','EXECUTE')
    OR has_table_privilege('veroxa_action_attestor','build_execution.recovery_events','SELECT') THEN
    RAISE EXCEPTION 'attestor API boundary mismatch'; END IF;
  IF has_table_privilege('veroxa_execution_guardian','build_control.coordinator_leases','SELECT')
    OR has_table_privilege('veroxa_execution_guardian','build_control.coordinator_capacity_revisions','SELECT')
    OR has_table_privilege('veroxa_execution_guardian','build_action.decisions','SELECT')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_control.coordinator_dependency_sha256(text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_control.canonical_lock_set(text[])','EXECUTE')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_control.lock_set_sha256(text[])','EXECUTE') THEN
    RAISE EXCEPTION 'execution guardian bypasses predecessor adapters'; END IF;
  IF NOT has_table_privilege('veroxa_execution_guardian','build_control.ctrl006_recovery_snapshot_source','SELECT')
    OR NOT has_table_privilege('veroxa_execution_guardian','build_control.ctrl006_authority_reissue_source','SELECT')
    OR NOT has_table_privilege('veroxa_execution_guardian','build_control.ctrl006_forward_revision_source','SELECT')
    OR NOT has_table_privilege('veroxa_execution_guardian','build_action.ctrl006_unsettled_request_source','SELECT')
    OR has_table_privilege('public','build_control.ctrl006_recovery_snapshot_source','SELECT')
    OR has_table_privilege('public','build_control.ctrl006_authority_reissue_source','SELECT')
    OR has_table_privilege('public','build_control.ctrl006_forward_revision_source','SELECT')
    OR has_table_privilege('public','build_action.ctrl006_unsettled_request_source','SELECT') THEN
    RAISE EXCEPTION 'CTRL006 predecessor projection ACL mismatch'; END IF;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE (ns.nspname,c.relname,pg_get_userbyid(c.relowner)) IN (
      ('build_control','ctrl006_recovery_snapshot_source','veroxa_coordinator_guardian'),
      ('build_control','ctrl006_authority_reissue_source','veroxa_coordinator_guardian'),
      ('build_control','ctrl006_forward_revision_source','veroxa_coordinator_guardian'),
      ('build_action','ctrl006_unsettled_request_source','veroxa_action_guardian'))
      AND c.relkind='v' AND coalesce(c.reloptions,ARRAY[]::text[]) @> ARRAY['security_barrier=true'];
  IF n<>4 THEN RAISE EXCEPTION 'CTRL006 predecessor projection owner or security barrier mismatch'; END IF;
  FOR f IN SELECT p.oid::regprocedure signature,p.prosecdef,p.proconfig,pg_get_userbyid(p.proowner) owner_name
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE (ns.nspname,p.proname) IN (
      ('build_control','ctrl006_recovery_snapshot'),('build_control','ctrl006_authority_reissue_snapshot'),
      ('build_action','ctrl006_unsettled_request_binding'),('build_action','ctrl006_unsettled_request_target_sha'),
      ('build_execution','ctrl006_event_sha'),('build_execution','ctrl006_case_request_sha'),
      ('build_execution','ctrl006_failure_fingerprint'),('build_execution','open_recovery_case'),
      ('build_execution','append_recovery_event'),('build_execution','record_action_target_readback'),
      ('build_execution','reconcile_uncertain_action'),('build_execution','ctrl006_chain_sha'),
      ('build_execution','recovery_case_ready'),('build_execution','resume_recovery_case'),
      ('build_execution','complete_recovered_successor_handoff')) LOOP
    IF f.prosecdef IS DISTINCT FROM true OR f.proconfig IS NULL
      OR NOT EXISTS(SELECT FROM unnest(f.proconfig) x WHERE x LIKE 'search_path=%')
      OR f.owner_name IS DISTINCT FROM 'veroxa_execution_guardian' THEN
      RAISE EXCEPTION 'unsafe CTRL006 function %',f.signature; END IF;
    n:=coalesce(n,0)+1;
  END LOOP;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE (ns.nspname,p.proname) IN (
      ('build_control','ctrl006_recovery_snapshot'),('build_control','ctrl006_authority_reissue_snapshot'),
      ('build_action','ctrl006_unsettled_request_binding'),('build_action','ctrl006_unsettled_request_target_sha'),
      ('build_execution','ctrl006_event_sha'),('build_execution','ctrl006_case_request_sha'),
      ('build_execution','ctrl006_failure_fingerprint'),('build_execution','open_recovery_case'),
      ('build_execution','append_recovery_event'),('build_execution','record_action_target_readback'),
      ('build_execution','reconcile_uncertain_action'),('build_execution','ctrl006_chain_sha'),
      ('build_execution','recovery_case_ready'),('build_execution','resume_recovery_case'),
      ('build_execution','complete_recovered_successor_handoff'));
  IF n<>15 THEN RAISE EXCEPTION 'expected exact 15 CTRL006 functions, got %',n; END IF;
END $$;
SELECT 'ctrl006-catalog-readback-ok';
