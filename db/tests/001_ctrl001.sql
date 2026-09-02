\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION pg_temp.assert_true(p_condition boolean, p_message text)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  IF p_condition IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'assertion failed: %', p_message;
  END IF;
END;
$function$;

CREATE FUNCTION pg_temp.expect_failure(p_sql text, p_message_pattern text)
RETURNS void
LANGUAGE plpgsql
AS $function$
DECLARE
  observed_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS observed_message = MESSAGE_TEXT;
    IF observed_message ~* p_message_pattern THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'unexpected failure message: %; expected pattern: %',
      observed_message, p_message_pattern;
  END;
  RAISE EXCEPTION 'expected SQL to fail but it succeeded: %', p_sql;
END;
$function$;

SELECT pg_temp.assert_true(
  current_setting('server_version_num')::integer >= 170000
    AND current_setting('server_version_num')::integer < 180000,
  'exact PostgreSQL major 17 is required'
);

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.schema_migrations
   WHERE migration_id = '001_build_control_ctrl001') = 1,
  'migration ledger must contain one CTRL-001 row'
);

SET ROLE veroxa_build_identity_admin;

SELECT (build_control.register_owner(
  'OWNER-CTRL001-TEST',
  'system',
  'Disposable CTRL-001 test owner',
  session_user
)).owner_id;

SELECT (build_control.register_owner(
  'OWNER-CTRL001-OTHER',
  'service',
  'Unbound negative-test owner',
  'veroxa_build_writer'
)).owner_id;

RESET ROLE;
SET ROLE veroxa_build_owner;

SELECT (build_control.append_record(
  'TEST-PROGRAM-001', 'program', 1, 'OWNER-CTRL001-TEST', 'active',
  '2026-09-01T00:00:00Z', NULL, NULL,
  '{
    "name": "Synthetic finite program",
    "purpose": "Exercise CTRL-001 foundations",
    "scope": ["build-control tests"],
    "exclusions": ["Product OS", "production", "external actions"],
    "start_condition": "Clean bootstrap passes",
    "terminal_condition": "Synthetic proof completes"
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-GATE-001', 'gate', 1, 'OWNER-CTRL001-TEST', 'active',
  '2026-09-01T00:00:01Z', NULL, NULL,
  '{
    "program_ref": {"record_id": "TEST-PROGRAM-001", "version": 1},
    "ordinal": 1,
    "outcome": "Prove immutable governing records",
    "dependencies": [],
    "exclusions": ["Product work"],
    "exit_evidence": ["schema", "permissions", "tests"]
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-REQUIREMENT-001', 'requirement', 1, 'OWNER-CTRL001-TEST', 'proposed',
  '2026-09-01T00:00:02Z', NULL, NULL,
  '{
    "class": "MUST",
    "horizon": "PILOT CORE",
    "normative_requirement": "History remains append-only",
    "first_proof": "CTRL-001 SQL tests",
    "change_authority": "Architecture"
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-ARCH-CONTRACT-001', 'architecture_contract', 1,
  'OWNER-CTRL001-TEST', 'draft', '2026-09-01T00:00:03Z', NULL, NULL,
  '{
    "plane": "Build OS",
    "purpose": "Define the record-version boundary",
    "inputs_provenance": "Typed caller values and source references",
    "outputs_state_transitions": "One immutable next version",
    "invariants": ["No in-place mutation", "One winning next version"],
    "permissions": {"append": "writer function", "read": "reader role"},
    "idempotency_concurrency": "Per-record transaction advisory lock",
    "errors_holds": ["kind_mismatch", "version_conflict", "unsafe_payload"],
    "quality_evaluation": "Deterministic schema and abuse tests",
    "evidence_definition": "Migration and test readback",
    "compatibility": "PostgreSQL 17"
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-CURRENT-STATE-001', 'current_state', 1,
  'OWNER-CTRL001-TEST', 'partial', '2026-09-01T00:00:04Z', NULL, NULL,
  '{
    "observed_at": "2026-09-01T00:00:04Z",
    "user_timezone": "Etc/UTC",
    "observer_owner_id": "OWNER-CTRL001-TEST",
    "observations": [{
      "system": "local-postgresql",
      "resource": "disposable CTRL-001 database",
      "environment": "Build-test",
      "observed_identity": {"major_version": 17},
      "evidence_refs": ["TEST-EVIDENCE-001"],
      "confidence": "partial",
      "limitations": ["Not production evidence"],
      "conflicts": [],
      "classification": "Keep",
      "requirement_refs": ["BUILD-001"],
      "contract_refs": ["BUILD-CURRENT-STATE"],
      "invalidation_events": ["Schema change"]
    }],
    "unresolved_unknowns": ["External systems were intentionally not read"],
    "recommended_next_gate_ref": {"record_id": "TEST-GATE-001", "version": 1},
    "proposed_first_task": "CTRL-002",
    "limitations": ["Synthetic test only"]
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-EVIDENCE-001', 'evidence', 1, 'OWNER-CTRL001-TEST', 'recorded',
  '2026-09-01T00:00:05Z', NULL, NULL,
  '{
    "evidence_type": "test",
    "claim": "Synthetic append completed",
    "source_refs": [{"source_identity": "local-test-fixture"}],
    "captured_at": "2026-09-01T00:00:05Z",
    "result": "observed",
    "limitations": ["Not a production readback"],
    "does_not_prove": "Deployment or Product behavior",
    "integrity_sha256": "0000000000000000000000000000000000000000000000000000000000000000"
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-AUTHORIZATION-001', 'authorization', 1,
  'OWNER-CTRL001-TEST', 'proposed', '2026-09-01T00:00:06Z', NULL, NULL,
  '{
    "issuer_owner_id": "OWNER-CTRL001-TEST",
    "action_class": "B",
    "program_ref": {"record_id": "TEST-PROGRAM-001", "version": 1},
    "gate_ref": {"record_id": "TEST-GATE-001", "version": 1},
    "systems": ["local source", "disposable database"],
    "environments": ["Build-test"],
    "allowed_actions": ["create schema", "run tests"],
    "exclusions": ["production", "provider action", "Product mutation"],
    "limits": {"incremental_spend_usd": 0, "repair_attempts": 2},
    "conditions": {"external_actions_locked": true},
    "valid_from": "2026-09-01T00:00:00Z",
    "expires_at": "2026-09-02T00:00:00Z",
    "revoked_at": null,
    "revocation_reason": null,
    "rollback_plan": "Rollback the disposable transaction"
  }'::jsonb
)).record_id;

SELECT (build_control.append_record(
  'TEST-DECISION-001', 'decision', 1, 'OWNER-CTRL001-TEST', 'open',
  '2026-09-01T00:00:07Z', NULL, NULL,
  '{
    "decision_type": "Architecture",
    "question": "Which physical Build OS placement will be adopted?",
    "disposition": "open",
    "alternatives": ["isolated database", "isolated schema"],
    "rationale": "Requires exact Gate 0 evidence",
    "evidence_refs": [],
    "impact": ["Build-control isolation"],
    "decision_owner_id": "OWNER-CTRL001-TEST",
    "reconsideration_triggers": ["Gate 0 placement evidence changes"],
    "required_evidence": ["Current State readback"],
    "due_at": null,
    "decided_at": null
  }'::jsonb
)).record_id;

RESET ROLE;

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.record_heads
   WHERE record_id LIKE 'TEST-%') = 8,
  'all eight governing record kinds must have a readable head'
);

SELECT pg_temp.assert_true(
  (SELECT count(DISTINCT record_kind) FROM build_control.record_heads
   WHERE record_id LIKE 'TEST-%') = 8,
  'all eight governing record kinds must be represented'
);

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.control_events
   WHERE aggregate_record_id LIKE 'TEST-%') = 8,
  'every admitted governing version must atomically emit one Build OS event'
);

SELECT pg_temp.assert_true(
  (SELECT count(*)
   FROM build_control.outbox_events AS outbox
   JOIN build_control.control_events AS event ON event.event_id = outbox.event_id
   WHERE event.aggregate_record_id LIKE 'TEST-%') = 8,
  'every Build OS event must atomically create one pending outbox row'
);

-- Force the deferred event-to-outbox completeness constraint to execute now,
-- while the exact event/outbox cardinality above is still easy to diagnose.
SET CONSTRAINTS build_control.control_events_require_outbox IMMEDIATE;
SET CONSTRAINTS build_control.control_events_require_outbox DEFERRED;

SET ROLE veroxa_build_owner;
SELECT (build_control.append_record(
  'TEST-PROGRAM-001', 'program', 2, 'OWNER-CTRL001-TEST', 'held',
  '2026-09-01T00:01:00Z', 1, 'Synthetic terminal transition',
  '{
    "name": "Synthetic finite program",
    "purpose": "Exercise CTRL-001 foundations",
    "scope": ["build-control tests"],
    "exclusions": ["Product OS", "production", "external actions"],
    "start_condition": "Clean bootstrap passes",
    "terminal_condition": "Synthetic proof completes"
  }'::jsonb
)).version;
RESET ROLE;

SELECT pg_temp.assert_true(
  (SELECT version FROM build_control.record_heads
   WHERE record_id = 'TEST-PROGRAM-001') = 2,
  'record head must advance to exact next version'
);

SELECT pg_temp.assert_true(
  (SELECT payload_sha256 = encode(sha256(convert_to(payload::text, 'UTF8')), 'hex')
   FROM build_control.record_versions
   WHERE record_id = 'TEST-PROGRAM-001' AND version = 2),
  'payload hash must be computed by the database'
);

SELECT pg_temp.assert_true(
  (SELECT child.previous_record_sha256 = parent.record_sha256
   FROM build_control.record_versions AS child
   JOIN build_control.record_versions AS parent
     ON parent.record_id = child.record_id
    AND parent.version = child.supersedes_version
   WHERE child.record_id = 'TEST-PROGRAM-001' AND child.version = 2),
  'full-record digest chain must bind version two to version one'
);

SELECT pg_temp.assert_true(
  (SELECT child.causation_sequence = parent.aggregate_sequence
      AND child.causation_event_id = parent.event_id
      AND child.previous_event_sha256 = parent.event_sha256
   FROM build_control.control_events AS child
   JOIN build_control.control_events AS parent
     ON parent.aggregate_record_id = child.aggregate_record_id
    AND parent.aggregate_version = child.aggregate_version - 1
   WHERE child.aggregate_record_id = 'TEST-PROGRAM-001'
     AND child.aggregate_version = 2),
  'event version two must bind the exact predecessor event and hash'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM build_control.record_versions AS rv
    WHERE rv.record_id = 'TEST-PROGRAM-001'
      AND rv.record_sha256 IS DISTINCT FROM encode(sha256(convert_to(jsonb_build_object(
        'record_id', rv.record_id,
        'version', rv.version,
        'record_kind', rv.record_kind::text,
        'owner_id', rv.owner_id,
        'status', rv.status::text,
        'recorded_at_utc', to_char(rv.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'effective_at_utc', to_char(rv.effective_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'supersedes_version', rv.supersedes_version,
        'supersession_reason', rv.supersession_reason,
        'payload_sha256', rv.payload_sha256,
        'previous_record_sha256', rv.previous_record_sha256
      )::text, 'UTF8')), 'hex')
  ),
  'every stored full-record digest must match an independent recomputation'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM build_control.control_events AS event
    JOIN build_control.record_versions AS record
      ON record.record_id = event.aggregate_record_id
     AND record.version = event.aggregate_version
    WHERE event.aggregate_record_id LIKE 'TEST-%'
      AND (
        event.event_id <> 'EVT-' || encode(sha256(convert_to(
          event.aggregate_record_id || ':' || event.aggregate_version::text || ':' || record.record_sha256,
          'UTF8'
        )), 'hex')
        OR event.idempotency_key <>
          'record-version:' || event.aggregate_record_id || ':' || event.aggregate_version::text
        OR event.correlation_id <> 'CORR-' || encode(sha256(convert_to(
          event.aggregate_record_id, 'UTF8'
        )), 'hex')
        OR event.record_sha256 <> record.record_sha256
        OR event.occurred_at <> record.recorded_at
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
      )
  ),
  'every emitted event must match independent identity, idempotency, and hash recomputation'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM build_control.outbox_events AS outbox
    JOIN build_control.control_events AS event ON event.event_id = outbox.event_id
    WHERE event.aggregate_record_id LIKE 'TEST-%'
      AND (
        outbox.outbox_id <> 'OUT-' || encode(sha256(convert_to(
          outbox.event_id, 'UTF8'
        )), 'hex')
        OR outbox.idempotency_key <> 'outbox:' || outbox.event_id
        OR outbox.correlation_id <> event.correlation_id
        OR outbox.event_sha256 <> event.event_sha256
        OR outbox.created_at <> event.occurred_at
        OR outbox.available_at <> outbox.created_at
        OR outbox.delivery_state <> 'pending'
      )
  ),
  'every outbox row must bind its event with deterministic pending-only identity'
);

DO $atomic_rollback$
BEGIN
  BEGIN
    PERFORM build_control.append_record(
      'TEST-ATOMIC-ROLLBACK', 'program', 1, 'OWNER-CTRL001-TEST', 'active',
      '2026-09-01T00:02:00Z', NULL, NULL,
      '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x"}'::jsonb
    );
    RAISE EXCEPTION 'intentional record-event-outbox rollback';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'intentional record-event-outbox rollback' THEN
      RAISE;
    END IF;
  END;

  IF EXISTS (SELECT 1 FROM build_control.record_identities
      WHERE record_id = 'TEST-ATOMIC-ROLLBACK')
    OR EXISTS (SELECT 1 FROM build_control.record_versions
      WHERE record_id = 'TEST-ATOMIC-ROLLBACK')
    OR EXISTS (SELECT 1 FROM build_control.control_events
      WHERE aggregate_record_id = 'TEST-ATOMIC-ROLLBACK')
    OR EXISTS (
      SELECT 1 FROM build_control.outbox_events AS outbox
      JOIN build_control.control_events AS event ON event.event_id = outbox.event_id
      WHERE event.aggregate_record_id = 'TEST-ATOMIC-ROLLBACK'
    )
  THEN
    RAISE EXCEPTION 'rolled-back append left record, event, or outbox state';
  END IF;
END;
$atomic_rollback$;

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-PROGRAM-001', 'program', 2, 'OWNER-CTRL001-TEST', 'held',
    '2026-09-01T00:01:00Z', 1, 'Synthetic terminal transition',
    '{"name":"Synthetic finite program","purpose":"Exercise CTRL-001 foundations","scope":["build-control tests"],"exclusions":["Product OS","production","external actions"],"start_condition":"Clean bootstrap passes","terminal_condition":"Synthetic proof completes"}'::jsonb
  )
$sql$, 'must supersede head|must be version');

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.control_events
   WHERE aggregate_record_id = 'TEST-PROGRAM-001') = 2
  AND
  (SELECT count(*)
   FROM build_control.outbox_events AS outbox
   JOIN build_control.control_events AS event ON event.event_id = outbox.event_id
   WHERE event.aggregate_record_id = 'TEST-PROGRAM-001') = 2,
  'duplicate append must not duplicate the deterministic event or outbox row'
);

SELECT pg_temp.assert_true(
  (SELECT superseded_by_version = 2
   FROM build_control.record_history
   WHERE record_id = 'TEST-PROGRAM-001' AND version = 1)
  AND
  (SELECT superseded_by_version IS NULL
   FROM build_control.record_history
   WHERE record_id = 'TEST-PROGRAM-001' AND version = 2),
  'record history must expose exact derived forward supersession'
);

SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-OWNER-FORGERY', 'program', 1, 'OWNER-CTRL001-OTHER', 'active',
    clock_timestamp(), NULL, NULL,
    '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x"}'::jsonb
  )
$sql$, 'not bound to owner');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-FALSE-PASS', 'gate', 1, 'OWNER-CTRL001-TEST', 'passed',
    clock_timestamp(), NULL, NULL,
    '{"program_ref":{"record_id":"TEST-PROGRAM-001","version":1},"ordinal":2,"outcome":"x","dependencies":[],"exclusions":[],"exit_evidence":[]}'::jsonb
  )
$sql$, 'dedicated later-gate transition');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-DANGLING-GATE', 'gate', 1, 'OWNER-CTRL001-TEST', 'draft',
    clock_timestamp(), NULL, NULL,
    '{"program_ref":{"record_id":"MISSING-PROGRAM-001","version":1},"ordinal":2,"outcome":"x","dependencies":[],"exclusions":[],"exit_evidence":[]}'::jsonb
  )
$sql$, 'missing or wrong-kind');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-PROGRAM-001', 'program', 4, 'OWNER-CTRL001-TEST', 'held',
    clock_timestamp(), 3, 'Skipped version',
    '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x"}'::jsonb
  )
$sql$, 'must supersede head|must be version');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-PROGRAM-001', 'program', 3, 'OWNER-CTRL001-TEST', 'held',
    clock_timestamp(), NULL, 'Null predecessor bypass attempt',
    '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x"}'::jsonb
  )
$sql$, 'must supersede head|record_versions_supersession_shape');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-PROGRAM-001', 'program', 3, 'OWNER-CTRL001-TEST', 'held',
    'infinity'::timestamptz, 2, 'Non-finite timestamp',
    '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x"}'::jsonb
  )
$sql$, 'record_versions_timestamps_finite');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-PROGRAM-001', 'decision', 3, 'OWNER-CTRL001-TEST', 'open',
    clock_timestamp(), 2, 'Kind abuse',
    '{"decision_type":"Architecture","question":"x","disposition":"open","alternatives":[],"rationale":"x","evidence_refs":[],"impact":[],"decision_owner_id":"OWNER-CTRL001-TEST","reconsideration_triggers":[],"required_evidence":[]}'::jsonb
  )
$sql$, 'already exists with kind');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-SECRET-KEY', 'program', 1, 'OWNER-CTRL001-TEST', 'active',
    clock_timestamp(), NULL, NULL,
    '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x","wrapper":{"Api-Key":"not-admitted"}}'::jsonb
  )
$sql$, 'forbidden secret-sensitive or Product data|forbidden secret or Product identifier');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-PRODUCT-ID', 'program', 1, 'OWNER-CTRL001-TEST', 'active',
    clock_timestamp(), NULL, NULL,
    '{"name":"x","purpose":"x","scope":["x"],"exclusions":[],"start_condition":"x","terminal_condition":"x","nested":{"Restaurant_ID":"not-admitted"}}'::jsonb
  )
$sql$, 'forbidden secret-sensitive or Product data|forbidden secret or Product identifier');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-SECRET-VALUE', 'program', 1, 'OWNER-CTRL001-TEST', 'active',
    clock_timestamp(), NULL, NULL,
    jsonb_build_object(
      'name', 'x', 'purpose', 'Bearer abcdefghijklmnopqrstuvwxyz123456',
      'scope', jsonb_build_array('x'), 'exclusions', '[]'::jsonb,
      'start_condition', 'x', 'terminal_condition', 'x'
    )
  )
$sql$, 'forbidden secret-sensitive or Product data|secret value');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-AWS-SECRET-VALUE', 'program', 1, 'OWNER-CTRL001-TEST', 'active',
    clock_timestamp(), NULL, NULL,
    jsonb_build_object(
      'name', 'x', 'purpose', 'AKIA' || repeat('A', 16),
      'scope', jsonb_build_array('x'), 'exclusions', '[]'::jsonb,
      'start_condition', 'x', 'terminal_condition', 'x'
    )
  )
$sql$, 'forbidden secret-sensitive or Product data|secret value');

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM build_control.record_identities
    WHERE record_id IN ('TEST-SECRET-KEY', 'TEST-PRODUCT-ID', 'TEST-SECRET-VALUE', 'TEST-AWS-SECRET-VALUE')
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.control_events
    WHERE aggregate_record_id IN ('TEST-SECRET-KEY', 'TEST-PRODUCT-ID', 'TEST-SECRET-VALUE', 'TEST-AWS-SECRET-VALUE')
  ),
  'secret-looking and Product-data-rejected appends must emit no record or event state'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-WEAK-PERMISSIONS', 'architecture_contract', 1,
    'OWNER-CTRL001-TEST', 'draft', clock_timestamp(), NULL, NULL,
    '{
      "plane":"Build OS",
      "purpose":"x",
      "inputs_provenance":"x",
      "outputs_state_transitions":"x",
      "invariants":["x"],
      "permissions":{"append":{"role":"writer"}},
      "idempotency_concurrency":"x",
      "errors_holds":["x"],
      "quality_evaluation":"x",
      "evidence_definition":"x",
      "compatibility":"x"
    }'::jsonb
  )
$sql$, 'architecture_contract payload field type is invalid');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-WEAK-CURRENT-STATE', 'current_state', 1,
    'OWNER-CTRL001-TEST', 'partial', clock_timestamp(), NULL, NULL,
    '{
      "observed_at":"2026-09-01T00:00:04Z",
      "user_timezone":"Etc/UTC",
      "observer_owner_id":"OWNER-CTRL001-TEST",
      "observations":[{
        "system":"local",
        "resource":"synthetic",
        "environment":"Build-test",
        "observed_identity":{"nested":{"hidden":"value"}},
        "evidence_refs":[],
        "confidence":"partial",
        "limitations":["x"],
        "conflicts":[],
        "classification":"Keep",
        "requirement_refs":[],
        "contract_refs":[],
        "invalidation_events":["x"]
      }],
      "unresolved_unknowns":["x"],
      "limitations":["x"]
    }'::jsonb
  )
$sql$, 'current_state observation field type is invalid');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-WEAK-EVIDENCE', 'evidence', 1,
    'OWNER-CTRL001-TEST', 'recorded', clock_timestamp(), NULL, NULL,
    '{
      "evidence_type":"test",
      "claim":"x",
      "source_refs":[{"source_identity":"synthetic","extra":{"hidden":"value"}}],
      "captured_at":"2026-09-01T00:00:05Z",
      "result":"x",
      "limitations":["x"],
      "does_not_prove":"x",
      "integrity_sha256":"0000000000000000000000000000000000000000000000000000000000000000"
    }'::jsonb
  )
$sql$, 'evidence payload field type is invalid');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-WEAK-AUTHORIZATION', 'authorization', 1,
    'OWNER-CTRL001-TEST', 'proposed', clock_timestamp(), NULL, NULL,
    '{
      "issuer_owner_id":"OWNER-CTRL001-TEST",
      "action_class":"B",
      "systems":["local"],
      "environments":["Build-test"],
      "allowed_actions":["test"],
      "exclusions":["production"],
      "limits":{"budget":{"usd":0}},
      "conditions":{"external_actions_locked":true},
      "valid_from":"2026-09-01T00:00:00Z",
      "rollback_plan":"x"
    }'::jsonb
  )
$sql$, 'authorization payload field type is invalid');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.append_record(
    'TEST-WEAK-DECISION', 'decision', 1,
    'OWNER-CTRL001-TEST', 'open', clock_timestamp(), NULL, NULL,
    '{
      "decision_type":"Architecture",
      "question":"x",
      "disposition":"open",
      "alternatives":[{"label":"hidden object"}],
      "rationale":"x",
      "evidence_refs":[],
      "impact":["x"],
      "decision_owner_id":"OWNER-CTRL001-TEST",
      "reconsideration_triggers":["x"],
      "required_evidence":["x"]
    }'::jsonb
  )
$sql$, 'decision payload field type is invalid');

RESET ROLE;
SET ROLE veroxa_build_writer;

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.record_versions (
    record_id, version, record_kind, owner_id, status,
    supersedes_version, supersession_reason, payload
  ) VALUES (
    'TEST-PROGRAM-001', 3, 'program', 'OWNER-CTRL001-TEST', 'held',
    2, 'Direct runtime insert', '{}'::jsonb
  )
$sql$, 'permission denied');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.control_events (event_id)
  VALUES ('EVT-0000000000000000000000000000000000000000000000000000000000000000')
$sql$, 'permission denied');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.outbox_events (outbox_id)
  VALUES ('OUT-0000000000000000000000000000000000000000000000000000000000000000')
$sql$, 'permission denied');
RESET ROLE;

SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.control_events (event_id, event_type)
  VALUES (
    'EVT-0000000000000000000000000000000000000000000000000000000000000000',
    'Bearer abcdefghijklmnopqrstuvwxyz123456'
  )
$sql$, 'forbidden secret-sensitive or Product data');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.outbox_events (outbox_id, topic)
  VALUES (
    'OUT-0000000000000000000000000000000000000000000000000000000000000000',
    'Bearer abcdefghijklmnopqrstuvwxyz123456'
  )
$sql$, 'forbidden secret-sensitive or Product data');

-- Flush valid deferred event-to-outbox completeness checks before exercising
-- TRUNCATE rejection. PostgreSQL otherwise rejects TRUNCATE for pending trigger
-- events before the append-only trigger can supply the intended proof.
SET CONSTRAINTS build_control.control_events_require_outbox IMMEDIATE;
SET CONSTRAINTS build_control.control_events_require_outbox DEFERRED;

SELECT pg_temp.expect_failure($sql$
  UPDATE build_control.record_versions
  SET status = 'superseded'
  WHERE record_id = 'TEST-EVIDENCE-001'
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.record_versions
  WHERE record_id = 'TEST-DECISION-001'
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  TRUNCATE build_control.record_versions,
    build_control.control_events,
    build_control.outbox_events
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  UPDATE build_control.control_events
  SET event_type = event_type
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.control_events
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  TRUNCATE build_control.control_events,
    build_control.outbox_events
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  UPDATE build_control.outbox_events
  SET delivery_state = 'pending'
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.outbox_events
$sql$, 'append-only');

SELECT pg_temp.expect_failure($sql$
  TRUNCATE build_control.outbox_events
$sql$, 'append-only');
RESET ROLE;

SELECT pg_temp.assert_true(
  NOT has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'INSERT')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'UPDATE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'DELETE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.record_versions', 'TRUNCATE'),
  'runtime writer must not have direct mutation privileges'
);

SELECT pg_temp.assert_true(
  NOT has_table_privilege('veroxa_build_writer', 'build_control.control_events', 'INSERT')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.control_events', 'UPDATE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.control_events', 'DELETE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.control_events', 'TRUNCATE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.outbox_events', 'INSERT')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.outbox_events', 'UPDATE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.outbox_events', 'DELETE')
  AND NOT has_table_privilege('veroxa_build_writer', 'build_control.outbox_events', 'TRUNCATE')
  AND NOT has_table_privilege('veroxa_build_identity_admin', 'build_control.control_events', 'INSERT')
  AND NOT has_table_privilege('veroxa_build_identity_admin', 'build_control.outbox_events', 'INSERT')
  AND NOT has_table_privilege('veroxa_build_reader', 'build_control.control_events', 'INSERT')
  AND NOT has_table_privilege('veroxa_build_reader', 'build_control.outbox_events', 'INSERT')
  AND has_table_privilege('veroxa_build_reader', 'build_control.control_events', 'SELECT')
  AND has_table_privilege('veroxa_build_reader', 'build_control.outbox_events', 'SELECT'),
  'event/outbox ACLs must expose read-only evidence and no runtime mutation'
);

SELECT pg_temp.assert_true(
  NOT has_function_privilege(
    'veroxa_build_writer',
    'build_control.append_record(text,build_control.record_kind,integer,text,build_control.record_status,timestamp with time zone,integer,text,jsonb)',
    'EXECUTE'
  ),
  'runtime append must remain locked until exact caller binding is implemented'
);

SELECT pg_temp.assert_true(
  NOT has_function_privilege(
    'veroxa_build_writer',
    'build_control.register_owner(text,build_control.owner_kind,text,name)',
    'EXECUTE'
  ),
  'runtime writer must not register or forge owner identities'
);

SELECT pg_temp.assert_true(
  (SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole
          AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls
   FROM pg_roles WHERE rolname = 'veroxa_build_owner'),
  'table owner must be a hardened NOLOGIN role'
);

SELECT pg_temp.assert_true(
  (SELECT count(DISTINCT tableowner) = 1
      AND min(tableowner) = 'veroxa_build_owner'
   FROM pg_tables WHERE schemaname = 'build_control'),
  'all build_control tables must be owned by the owner role'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE connamespace = 'build_control'::regnamespace
      AND contype = 'f'
      AND confdeltype = 'c'
  ),
  'foreign keys must not cascade deletes'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'build_control'
      AND regexp_replace(lower(column_name), '[^a-z0-9]+', '', 'g') = ANY (ARRAY[
        'password', 'passwd', 'secret', 'secretvalue', 'apikey',
        'accesstoken', 'refreshtoken', 'clientsecret', 'privatekey',
        'servicerolekey', 'credentialvalue', 'tenantid', 'restaurantid',
        'customerdata', 'producttenantdata'
      ])
  ),
  'schema must not define secret or Product tenant columns'
);

SELECT pg_temp.assert_true(
  (SELECT count(*) >= 16
   FROM pg_trigger AS t
   JOIN pg_class AS c ON c.oid = t.tgrelid
   JOIN pg_namespace AS n ON n.oid = c.relnamespace
   WHERE n.nspname = 'build_control' AND NOT t.tgisinternal),
  'append-only, safety, chain, and deferred identity triggers must exist'
);

SELECT pg_temp.assert_true(
  (SELECT p.prosecdef
      AND p.proconfig @> ARRAY['search_path=pg_catalog, build_control']
   FROM pg_proc AS p
   JOIN pg_namespace AS n ON n.oid = p.pronamespace
   WHERE n.nspname = 'build_control' AND p.proname = 'append_record'),
  'append API must be SECURITY DEFINER with fixed search_path'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
    WHERE n.nspname = 'build_control'
      AND acl.grantee = 0
      AND acl.privilege_type = 'EXECUTE'
  ),
  'PUBLIC must not execute build_control functions'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM pg_namespace AS n
    CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) AS acl
    WHERE n.nspname = 'build_control'
      AND acl.grantee = 0
      AND acl.privilege_type IN ('USAGE', 'CREATE')
  ),
  'PUBLIC must not access build_control schema'
);

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1
    FROM pg_default_acl AS d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) AS acl
    WHERE d.defaclrole = 'veroxa_build_owner'::regrole
      AND d.defaclnamespace = 'build_control'::regnamespace
      AND acl.grantee = 0
  ),
  'owner default privileges must not grant PUBLIC access'
);

ROLLBACK;
SELECT 'ctrl001-sql-tests-ok' AS ctrl001_test_result;
