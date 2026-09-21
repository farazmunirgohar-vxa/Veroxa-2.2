\set ON_ERROR_STOP on
DO $$
BEGIN
  IF to_regclass('build_execution.guard_policies') IS NOT NULL
    OR to_regclass('build_execution.guard_observations') IS NOT NULL
    OR to_regclass('build_execution.guard_evaluations') IS NOT NULL
    OR to_regclass('build_execution.guard_incidents') IS NOT NULL
    OR to_regprocedure('build_execution.admit_guard_policy(jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'CTRL007 objects unexpectedly present';
  END IF;
END $$;
SELECT 'ctrl007-absent-ok';
