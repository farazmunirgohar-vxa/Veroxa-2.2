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

  IF (SELECT count(*) FROM build_control.control_events
      WHERE aggregate_record_id = 'TEST-CONCURRENT-PROGRAM') <> 2
    OR (SELECT count(*)
        FROM build_control.outbox_events AS outbox
        JOIN build_control.control_events AS event ON event.event_id = outbox.event_id
        WHERE event.aggregate_record_id = 'TEST-CONCURRENT-PROGRAM') <> 2
  THEN
    RAISE EXCEPTION 'concurrent append did not atomically produce exactly one event/outbox pair per version';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM build_control.control_events AS child
    JOIN build_control.control_events AS parent
      ON parent.aggregate_record_id = child.aggregate_record_id
     AND parent.aggregate_version = child.aggregate_version - 1
    JOIN build_control.record_versions AS version_row
      ON version_row.record_id = child.aggregate_record_id
     AND version_row.version = child.aggregate_version
    JOIN build_control.outbox_events AS outbox ON outbox.event_id = child.event_id
    WHERE child.aggregate_record_id = 'TEST-CONCURRENT-PROGRAM'
      AND child.aggregate_version = 2
      AND child.causation_event_id = parent.event_id
      AND child.previous_event_sha256 = parent.event_sha256
      AND child.record_sha256 = version_row.record_sha256
      AND outbox.event_sha256 = child.event_sha256
      AND outbox.delivery_state = 'pending'
  ) THEN
    RAISE EXCEPTION 'winning concurrent append event/outbox integrity mismatch';
  END IF;
END;
$test$;
SELECT 'concurrency-one-winner-ok' AS concurrency_result;
