\set ON_ERROR_STOP on
DO $$ BEGIN
  IF to_regclass('build_execution.recovery_cases') IS NOT NULL
    OR to_regclass('build_execution.recovery_events') IS NOT NULL
    OR to_regclass('build_execution.action_reconciliations') IS NOT NULL
    OR to_regclass('build_execution.recovery_handoff_links') IS NOT NULL
    OR to_regclass('build_control.ctrl006_recovery_snapshot_source') IS NOT NULL
    OR to_regclass('build_control.ctrl006_authority_reissue_source') IS NOT NULL
    OR to_regclass('build_action.ctrl006_unsettled_request_source') IS NOT NULL
    OR to_regprocedure('build_execution.open_recovery_case(jsonb)') IS NOT NULL
    OR to_regprocedure('build_control.ctrl006_recovery_snapshot(text)') IS NOT NULL
    OR to_regprocedure('build_action.ctrl006_unsettled_request_binding(text,text,integer,text,text,text,text)') IS NOT NULL
    OR EXISTS(SELECT FROM build_control.schema_migrations WHERE migration_id='006_build_control_recovery_reconciliation') THEN
    RAISE EXCEPTION 'CTRL006 rollback/absence proof failed';
  END IF;
END $$;
SELECT 'ctrl006-absent-ok';
