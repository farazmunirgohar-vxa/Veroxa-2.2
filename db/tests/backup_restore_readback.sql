\set ON_ERROR_STOP on

SELECT count(*) FILTER (
         WHERE migration_id = '001_build_control_ctrl001'
           AND checksum_sha256 = :'migration_sha256'
       )::integer AS matching_ledger_rows
FROM build_control.schema_migrations
\gset

\if :matching_ledger_rows
\else
  \echo 'ERROR: restored migration checksum mismatch'
  \quit 6
\endif

DO $restore_proof$
BEGIN
  IF current_database() <> 'ctrl001_ci_restore' THEN
    RAISE EXCEPTION 'restore proof ran against unexpected database %', current_database();
  END IF;

  IF current_setting('server_version_num')::integer < 170000
    OR current_setting('server_version_num')::integer >= 180000
  THEN
    RAISE EXCEPTION 'restore proof requires exact PostgreSQL major 17';
  END IF;

  IF to_regnamespace('ctrl001_test') IS NOT NULL THEN
    RAISE EXCEPTION 'schema-scoped backup unexpectedly restored test support state';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM build_control.record_versions)
    OR (SELECT count(*) FROM build_control.control_events)
      <> (SELECT count(*) FROM build_control.record_versions)
    OR (SELECT count(*) FROM build_control.outbox_events)
      <> (SELECT count(*) FROM build_control.control_events)
  THEN
    RAISE EXCEPTION 'restored record/event/outbox cardinality mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM build_control.control_events AS event
    JOIN build_control.record_versions AS record
      ON record.record_id = event.aggregate_record_id
     AND record.version = event.aggregate_version
    WHERE event.event_type <> 'governing_record.version_appended'
      OR event.contract_version <> 1
      OR event.aggregate_sequence <> event.aggregate_version
      OR event.idempotency_key <>
        'record-version:' || event.aggregate_record_id || ':' || event.aggregate_version::text
      OR event.correlation_id <> 'CORR-' || encode(sha256(convert_to(
        event.aggregate_record_id, 'UTF8'
      )), 'hex')
      OR event.event_id <> 'EVT-' || encode(sha256(convert_to(
        event.aggregate_record_id || ':' || event.aggregate_version::text || ':' || record.record_sha256,
        'UTF8'
      )), 'hex')
      OR event.occurred_at <> record.recorded_at
      OR event.record_sha256 <> record.record_sha256
      OR event.event_sha256 <> encode(sha256(convert_to(jsonb_build_object(
        'event_id', event.event_id,
        'event_type', event.event_type,
        'contract_version', event.contract_version,
        'aggregate_record_id', event.aggregate_record_id,
        'aggregate_version', event.aggregate_version,
        'aggregate_sequence', event.aggregate_sequence,
        'idempotency_key', event.idempotency_key,
        'correlation_id', event.correlation_id,
        'causation_sequence', event.causation_sequence,
        'causation_event_id', event.causation_event_id,
        'occurred_at_utc', to_char(
          event.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        ),
        'record_sha256', event.record_sha256,
        'previous_event_sha256', event.previous_event_sha256
      )::text, 'UTF8')), 'hex')
  ) THEN
    RAISE EXCEPTION 'restored event identity or integrity mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM build_control.control_events AS event
    LEFT JOIN build_control.control_events AS predecessor
      ON predecessor.aggregate_record_id = event.aggregate_record_id
     AND predecessor.aggregate_version = event.aggregate_version - 1
    WHERE (event.aggregate_version = 1 AND (
        event.causation_sequence IS NOT NULL
        OR event.causation_event_id IS NOT NULL
        OR event.previous_event_sha256 IS NOT NULL
      ))
      OR (event.aggregate_version > 1 AND (
        predecessor.event_id IS NULL
        OR event.causation_sequence IS NULL
        OR event.causation_sequence <> predecessor.aggregate_sequence
        OR event.causation_event_id <> predecessor.event_id
        OR event.previous_event_sha256 <> predecessor.event_sha256
      ))
  ) THEN
    RAISE EXCEPTION 'restored event chain mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM build_control.outbox_events AS outbox
    JOIN build_control.control_events AS event ON event.event_id = outbox.event_id
    WHERE outbox.outbox_id <> 'OUT-' || encode(sha256(convert_to(
        outbox.event_id, 'UTF8'
      )), 'hex')
      OR outbox.topic <> 'build_control.governing_record.version_appended.v1'
      OR outbox.contract_version <> 1
      OR outbox.idempotency_key <> 'outbox:' || outbox.event_id
      OR outbox.correlation_id <> event.correlation_id
      OR outbox.event_sha256 <> event.event_sha256
      OR outbox.created_at <> event.occurred_at
      OR outbox.available_at <> outbox.created_at
      OR outbox.delivery_state <> 'pending'
  ) THEN
    RAISE EXCEPTION 'restored outbox integrity or pending-state mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    JOIN pg_roles AS owner_role ON owner_role.oid = relation.relowner
    WHERE namespace.nspname = 'build_control'
      AND relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i')
      AND owner_role.rolname <> 'veroxa_build_owner'
  ) THEN
    RAISE EXCEPTION 'restored Build OS object owner mismatch';
  END IF;

  IF has_table_privilege('veroxa_build_writer', 'build_control.control_events', 'INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_table_privilege('veroxa_build_writer', 'build_control.outbox_events', 'INSERT,UPDATE,DELETE,TRUNCATE')
    OR NOT has_table_privilege('veroxa_build_reader', 'build_control.control_events', 'SELECT')
    OR NOT has_table_privilege('veroxa_build_reader', 'build_control.outbox_events', 'SELECT')
  THEN
    RAISE EXCEPTION 'restored event/outbox runtime ACL mismatch';
  END IF;

  IF (SELECT count(*)
      FROM pg_trigger AS trigger_row
      JOIN pg_class AS relation ON relation.oid = trigger_row.tgrelid
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'build_control'
        AND relation.relname IN ('control_events', 'outbox_events')
        AND NOT trigger_row.tgisinternal
        AND trigger_row.tgenabled = 'O') <> 5
  THEN
    RAISE EXCEPTION 'restored event/outbox append-only or admission trigger mismatch';
  END IF;
END;
$restore_proof$;

SELECT 'backup-restore-readback-ok' AS backup_restore_result;
