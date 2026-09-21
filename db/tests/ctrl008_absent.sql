\set ON_ERROR_STOP on
DO $$ BEGIN
  IF to_regclass('build_execution.terminal_requests') IS NOT NULL
    OR to_regclass('build_execution.terminal_records') IS NOT NULL
    OR to_regclass('build_execution.terminal_shutdown_outbox') IS NOT NULL
    OR to_regprocedure('build_execution.apply_terminal_control(text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'CTRL008 objects unexpectedly present';
  END IF;
END $$;
SELECT 'ctrl008-absent-ok';

