\set ON_ERROR_STOP on
DO $test$
BEGIN
  IF (SELECT count(*) FROM build_control.record_versions
      WHERE record_id = 'TEST-CONCURRENT-PROGRAM') <> 2 THEN
    RAISE EXCEPTION 'concurrent append did not produce exactly two total versions';
  END IF;

  IF (SELECT version FROM build_control.record_heads
      WHERE record_id = 'TEST-CONCURRENT-PROGRAM') <> 2 THEN
    RAISE EXCEPTION 'concurrent append head is not version two';
  END IF;
END;
$test$;
SELECT 'concurrency-one-winner-ok' AS concurrency_result;
