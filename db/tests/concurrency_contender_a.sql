\set ON_ERROR_STOP on
\set VERBOSITY verbose
INSERT INTO ctrl001_test.concurrent_arrivals (contender) VALUES ('A');
DO $barrier$
DECLARE deadline timestamptz := clock_timestamp() + interval '10 seconds';
BEGIN
  WHILE (SELECT count(*) FROM ctrl001_test.concurrent_arrivals) < 2 LOOP
    IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'concurrency barrier timeout'; END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;
END;
$barrier$;
\ir concurrency_contender.sql
SELECT 'concurrency-contender-a-ok' AS contender_result;
