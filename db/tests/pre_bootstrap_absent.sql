\set ON_ERROR_STOP on
DO $test$
BEGIN
  IF current_setting('server_version_num')::integer < 170000
    OR current_setting('server_version_num')::integer >= 180000 THEN
    RAISE EXCEPTION 'exact PostgreSQL major 17 is required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class AS c
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_toast%'
      AND n.nspname NOT LIKE 'pg_temp%'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  ) THEN
    RAISE EXCEPTION 'disposable target is not empty';
  END IF;
END;
$test$;

SELECT CASE
  WHEN to_regnamespace('build_control') IS NULL THEN 'clean'
  ELSE 'not_clean'
END AS bootstrap_precondition;
