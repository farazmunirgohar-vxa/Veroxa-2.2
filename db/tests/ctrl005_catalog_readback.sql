\set ON_ERROR_STOP on
DO $$
DECLARE n integer; t text; trigger_guard record;
BEGIN
  IF to_regnamespace('build_execution') IS NULL
    OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='veroxa_execution_guardian' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'CTRL005 schema/guardian absent'; END IF;
  SELECT count(*) INTO n FROM pg_tables WHERE schemaname='build_execution';
  IF n<>5 THEN RAISE EXCEPTION 'expected five execution tables, got %',n; END IF;
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='build_execution' LOOP
    IF NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
      WHERE ns.nspname='build_execution' AND c.relname=t AND c.relrowsecurity) THEN
      RAISE EXCEPTION 'RLS absent on %',t; END IF;
    IF NOT EXISTS(SELECT FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace
      WHERE ns.nspname='build_execution' AND c.relname=t AND NOT tr.tgisinternal AND tr.tgname='immutable_execution_row') THEN
      RAISE EXCEPTION 'immutable trigger absent on %',t; END IF;
  END LOOP;
  IF has_schema_privilege('public','build_execution','USAGE')
    OR has_table_privilege('public','build_execution.successor_outbox_receipts','SELECT')
    OR has_function_privilege('public','build_execution.close_execution_pass_atomic(text)','EXECUTE') THEN
    RAISE EXCEPTION 'public execution privilege leaked'; END IF;
  IF NOT has_function_privilege('veroxa_action_actor','build_execution.close_execution_pass_atomic(text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_attestor','build_execution.attest_execution_pass(text,jsonb)','EXECUTE')
    OR has_function_privilege('veroxa_action_actor','build_execution.attest_execution_pass(text,jsonb)','EXECUTE')
    OR has_function_privilege('veroxa_action_attestor','build_execution.close_execution_pass_atomic(text)','EXECUTE') THEN
    RAISE EXCEPTION 'bounded API grants absent'; END IF;
  IF has_table_privilege('veroxa_execution_guardian','build_action.grants','SELECT')
    OR has_table_privilege('veroxa_execution_guardian','build_control.coordinator_leases','SELECT')
    OR has_table_privilege('veroxa_execution_guardian','build_control.task_versions','SELECT') THEN
    RAISE EXCEPTION 'execution guardian bypasses predecessor RLS adapter'; END IF;
  IF has_function_privilege('public','build_action.ctrl005_binding_live(text,integer,text,text,text,text,integer,text,bigint)','EXECUTE')
    OR has_function_privilege('public','build_control.ctrl005_outbox_binding(text,text,text,text,integer)','EXECUTE')
    OR has_function_privilege('public','build_control.ctrl005_transition_verified_candidate(text,integer,integer,text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_action.ctrl005_binding_live(text,integer,text,text,text,text,integer,text,bigint)','EXECUTE')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_control.ctrl005_coordinator_binding_live(text,text,integer,text,bigint,bigint,bigint,text,integer,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'predecessor read adapter ACL mismatch'; END IF;
  SELECT p.prosecdef,pg_get_userbyid(p.proowner) owner_name,p.proconfig,p.prosrc
  INTO STRICT trigger_guard
  FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
  WHERE ns.nspname='build_control' AND p.proname='ensure_task_event_has_outbox'
    AND p.pronargs=0;
  IF trigger_guard.prosecdef IS DISTINCT FROM true
    OR trigger_guard.owner_name IS DISTINCT FROM 'veroxa_pass_guardian'
    OR cardinality(trigger_guard.proconfig) IS DISTINCT FROM 2
    OR ('search_path=pg_catalog, build_control'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true
    OR ('row_security=off'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'task event/outbox deferred trigger guard execution context mismatch'; END IF;
  IF trigger_guard.prosrc IS DISTINCT FROM $body$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM build_control.task_outbox_events AS outbox
    WHERE outbox.event_id = NEW.event_id
      AND outbox.event_sha256 = NEW.event_sha256
      AND outbox.created_at = NEW.occurred_at
  ) THEN
    RAISE EXCEPTION 'task transition event % has no exact outbox row', NEW.event_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$body$ OR position('EXECUTE' IN upper(trigger_guard.prosrc))<>0 THEN
    RAISE EXCEPTION 'task event/outbox invariant body changed'; END IF;
  SELECT count(*) INTO n
  FROM pg_trigger tr
  JOIN pg_class c ON c.oid=tr.tgrelid
  JOIN pg_namespace ns ON ns.oid=c.relnamespace
  JOIN pg_proc p ON p.oid=tr.tgfoid
  JOIN pg_namespace pns ON pns.oid=p.pronamespace
  JOIN pg_constraint con ON con.oid=tr.tgconstraint
  WHERE ns.nspname='build_control' AND c.relname='task_transition_events'
    AND tr.tgname='task_transition_events_require_outbox'
    AND NOT tr.tgisinternal AND tr.tgconstraint<>0
    AND tr.tgdeferrable AND tr.tginitdeferred AND tr.tgenabled='O'
    AND con.contype='t' AND pns.nspname='build_control'
    AND p.proname='ensure_task_event_has_outbox';
  IF n<>1 THEN RAISE EXCEPTION 'task event/outbox constraint trigger semantics changed'; END IF;
  IF has_schema_privilege('public','build_control','USAGE')
    OR has_schema_privilege('veroxa_action_actor','build_control','USAGE')
    OR has_table_privilege('public','build_control.task_transition_events','SELECT')
    OR has_table_privilege('public','build_control.task_outbox_events','SELECT')
    OR has_table_privilege('veroxa_action_actor','build_control.task_transition_events','SELECT')
    OR has_table_privilege('veroxa_action_actor','build_control.task_outbox_events','SELECT')
    OR has_function_privilege('public','build_control.ensure_task_event_has_outbox()','EXECUTE')
    OR has_function_privilege('veroxa_action_actor','build_control.ensure_task_event_has_outbox()','EXECUTE') THEN
    RAISE EXCEPTION 'task event/outbox trigger guard privilege leaked'; END IF;
END $$;
SELECT 'ctrl005-catalog-readback-ok';
