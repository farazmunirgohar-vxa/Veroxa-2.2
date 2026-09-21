\set ON_ERROR_STOP on
DO $$ BEGIN
  IF (SELECT count(*) FROM build_execution.recovery_cases)<>1
    OR (SELECT count(*) FROM build_execution.action_reconciliations)<>1
    OR (SELECT count(*) FROM build_action.settlements
        WHERE request_id='REQUEST-CTRL006-CONCURRENT-001' AND outcome='cancelled')<>1
    OR (SELECT count(*) FROM build_execution.recovery_events
        WHERE idempotency_key LIKE 'recovery-event:action-reconciled:%')<>1
    OR (SELECT count(DISTINCT event_id) FROM build_execution.recovery_events
        WHERE idempotency_key LIKE 'recovery-event:action-reconciled:%')<>1 THEN
    RAISE EXCEPTION 'concurrent identical reconciliation did not leave one settlement/row/event';
  END IF;
  IF build_execution.recovery_case_ready((SELECT recovery_case_id FROM build_execution.recovery_cases LIMIT 1)) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'concurrent recovery case is not ready after exact evidence';
  END IF;
END $$;
SELECT 'ctrl006-recovery-verify-ok';
