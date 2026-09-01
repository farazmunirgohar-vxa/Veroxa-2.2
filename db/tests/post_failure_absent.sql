\set ON_ERROR_STOP on
DO $test$
BEGIN
  IF to_regnamespace('build_control') IS NOT NULL THEN
    RAISE EXCEPTION 'failed bootstrap left build_control schema behind';
  END IF;
END;
$test$;
SELECT 'rollback-clean' AS failure_rollback_result;
