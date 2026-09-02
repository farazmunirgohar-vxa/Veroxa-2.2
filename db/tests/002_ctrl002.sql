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
   WHERE migration_id IN (
     '001_build_control_ctrl001',
     '002_build_control_program_dag'
   )) = 2,
  'CTRL-001 and CTRL-002 migrations must both be admitted'
);

SET ROLE veroxa_build_owner;

INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-A', 'controlled-foundation-gates-0-1', 2,
  '2026-09-02T02:40:00Z'
);
INSERT INTO build_control.program_versions (
  program_id, version, status, recorded_at
) VALUES (
  'PROGRAM-A', 1, 'active', '2026-09-02T02:40:01Z'
);

INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES
  ('GATE-000', 'PROGRAM-A', 0, 'truthful-current-state-baseline',
    '2026-09-02T02:40:02Z'),
  ('GATE-001', 'PROGRAM-A', 1, 'minimal-auto-build-control-plane',
    '2026-09-02T02:40:03Z');
INSERT INTO build_control.gate_versions (
  gate_id, version, status, recorded_at
) VALUES
  ('GATE-000', 1, 'held', '2026-09-02T02:40:04Z'),
  ('GATE-001', 1, 'active', '2026-09-02T02:40:05Z');

INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-G1-001', 'PROGRAM-A', 1, '2026-09-02T02:40:06Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-G1-001', 1, 'draft', false, '2026-09-02T02:40:07Z'
);

INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-G1-002', 'PROGRAM-A', 2, '2026-09-02T02:40:08Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-G1-002', 1, 'draft', false, '2026-09-02T02:40:09Z'
);

INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-001', 'GATE-001', 'WAVE-G1-001', 1,
    'governing-records-and-immutable-identities', 10, 1,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:11Z'),
  ('CTRL-002', 'GATE-001', 'WAVE-G1-001', 1,
    'finite-program-and-dependency-dag', 10, 2,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:12Z'),
  ('CTRL-003', 'GATE-001', 'WAVE-G1-001', 1,
    'coordinator-lock-lease-and-fencing-safety', 10, 3,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:13Z'),
  ('CTRL-004', 'GATE-001', 'WAVE-G1-001', 1,
    'default-deny-action-authority', 10, 4,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:14Z'),
  ('CTRL-005', 'GATE-001', 'WAVE-G1-001', 1,
    'executor-verifier-and-atomic-pass', 10, 5,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:15Z'),
  ('CTRL-006', 'GATE-001', 'WAVE-G1-001', 1,
    'bounded-recovery-and-strategy-change', 10, 6,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:16Z'),
  ('CTRL-007', 'GATE-001', 'WAVE-G1-001', 1,
    'guard-cost-and-evidence-status', 10, 7,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:17Z'),
  ('CTRL-008', 'GATE-001', 'WAVE-G1-001', 1,
    'release-revocation-and-terminal-shutdown', 10, 8,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:18Z'),
  ('CTRL-101', 'GATE-001', 'WAVE-G1-001', 1,
    'synthetic-ordering-proof-a', 20, 101,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:19Z'),
  ('CTRL-102', 'GATE-001', 'WAVE-G1-001', 1,
    'synthetic-ordering-proof-b', 20, 102,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:20Z'),
  ('CTRL-200', 'GATE-001', 'WAVE-G1-002', 2,
    'synthetic-cross-wave-proof', 20, 200,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:21Z');

INSERT INTO build_control.task_versions (
  task_id, version, status, recorded_at
) VALUES
  ('CTRL-001', 1, 'planned', '2026-09-02T02:41:01Z'),
  ('CTRL-002', 1, 'planned', '2026-09-02T02:41:02Z'),
  ('CTRL-003', 1, 'planned', '2026-09-02T02:41:03Z'),
  ('CTRL-004', 1, 'planned', '2026-09-02T02:41:04Z'),
  ('CTRL-005', 1, 'planned', '2026-09-02T02:41:05Z'),
  ('CTRL-006', 1, 'planned', '2026-09-02T02:41:06Z'),
  ('CTRL-007', 1, 'planned', '2026-09-02T02:41:07Z'),
  ('CTRL-008', 1, 'planned', '2026-09-02T02:41:08Z'),
  ('CTRL-101', 1, 'planned', '2026-09-02T02:41:09Z'),
  ('CTRL-102', 1, 'planned', '2026-09-02T02:41:10Z'),
  ('CTRL-200', 1, 'planned', '2026-09-02T02:41:11Z');

INSERT INTO build_control.task_dependencies (
  task_id, depends_on_task_id, created_at
) VALUES
  ('CTRL-002', 'CTRL-001', '2026-09-02T02:42:02Z'),
  ('CTRL-003', 'CTRL-002', '2026-09-02T02:42:03Z'),
  ('CTRL-004', 'CTRL-003', '2026-09-02T02:42:04Z'),
  ('CTRL-005', 'CTRL-004', '2026-09-02T02:42:05Z'),
  ('CTRL-006', 'CTRL-005', '2026-09-02T02:42:06Z'),
  ('CTRL-007', 'CTRL-006', '2026-09-02T02:42:07Z'),
  ('CTRL-008', 'CTRL-007', '2026-09-02T02:42:08Z'),
  ('CTRL-101', 'CTRL-001', '2026-09-02T02:42:09Z'),
  ('CTRL-102', 'CTRL-001', '2026-09-02T02:42:10Z');

INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES
  ('EXIT-G1-CTRL-001', 'GATE-001', 1,
    'Governing records and immutable identities pass', true,
    '2026-09-02T02:43:01Z'),
  ('EXIT-G1-CTRL-002', 'GATE-001', 2,
    'Finite program and dependency DAG pass', true,
    '2026-09-02T02:43:02Z'),
  ('EXIT-G1-CTRL-003', 'GATE-001', 3,
    'Coordinator safety passes', true,
    '2026-09-02T02:43:03Z'),
  ('EXIT-G1-CTRL-004', 'GATE-001', 4,
    'Action authority passes', true,
    '2026-09-02T02:43:04Z'),
  ('EXIT-G1-CTRL-005', 'GATE-001', 5,
    'Execution and atomic PASS separation passes', true,
    '2026-09-02T02:43:05Z'),
  ('EXIT-G1-CTRL-006', 'GATE-001', 6,
    'Recovery behavior passes', true,
    '2026-09-02T02:43:06Z'),
  ('EXIT-G1-CTRL-007', 'GATE-001', 7,
    'Guard cost and status behavior passes', true,
    '2026-09-02T02:43:07Z'),
  ('EXIT-G1-CTRL-008', 'GATE-001', 8,
    'Release revocation and shutdown behavior passes', true,
    '2026-09-02T02:43:08Z');

INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES
  ('EXIT-G1-CTRL-001', 'CTRL-001', '2026-09-02T02:44:01Z'),
  ('EXIT-G1-CTRL-002', 'CTRL-002', '2026-09-02T02:44:02Z'),
  ('EXIT-G1-CTRL-003', 'CTRL-003', '2026-09-02T02:44:03Z'),
  ('EXIT-G1-CTRL-004', 'CTRL-004', '2026-09-02T02:44:04Z'),
  ('EXIT-G1-CTRL-005', 'CTRL-005', '2026-09-02T02:44:05Z'),
  ('EXIT-G1-CTRL-006', 'CTRL-006', '2026-09-02T02:44:06Z'),
  ('EXIT-G1-CTRL-007', 'CTRL-007', '2026-09-02T02:44:07Z');

-- Owner-role dependency-integrity regression. A draft graph may be assembled
-- incrementally, but neither direct activation nor the activation API may
-- freeze it while any task identity lacks a current immutable task version.
INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-INTEGRITY', 'headless-dependency-adversarial-proof', 1,
  '2026-09-02T02:44:20Z'
);
INSERT INTO build_control.program_versions (
  program_id, version, status, recorded_at
) VALUES (
  'PROGRAM-INTEGRITY', 1, 'active', '2026-09-02T02:44:21Z'
);
INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES (
  'GATE-900', 'PROGRAM-INTEGRITY', 0,
  'headless-dependency-adversarial-gate', '2026-09-02T02:44:22Z'
);
INSERT INTO build_control.gate_versions (
  gate_id, version, status, recorded_at
) VALUES (
  'GATE-900', 1, 'active', '2026-09-02T02:44:23Z'
);
INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-INTEGRITY-001', 'PROGRAM-INTEGRITY', 1,
  '2026-09-02T02:44:24Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-INTEGRITY-001', 1, 'draft', false,
  '2026-09-02T02:44:25Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-900', 'GATE-900', 'WAVE-INTEGRITY-001', 1,
    'identity-only-predecessor-a', 10, 900,
    '2026-09-01T00:00:00Z', '2026-09-02T02:44:26Z'),
  ('CTRL-901', 'GATE-900', 'WAVE-INTEGRITY-001', 1,
    'planned-dependent-b', 10, 901,
    '2026-09-01T00:00:00Z', '2026-09-02T02:44:27Z');
INSERT INTO build_control.task_versions (
  task_id, version, status, recorded_at
) VALUES (
  'CTRL-901', 1, 'planned', '2026-09-02T02:44:28Z'
);
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-901', 'CTRL-900')
$sql$, 'dependency endpoint lacks a current task version');
INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES (
  'EXIT-INTEGRITY-HEAD', 'GATE-900', 1,
  'Every mandatory exit is covered by a task with a current head', true,
  '2026-09-02T02:44:30Z'
);

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_versions (task_id, version, status)
  VALUES ('CTRL-900', 1, 'passed')
$sql$, 'must begin as planned version 1');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_versions (task_id, version, status)
  VALUES ('CTRL-900', 1, 'verified_candidate')
$sql$, 'must begin as planned version 1');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_versions (task_id, version, status)
  VALUES ('CTRL-900', 1, 'cancelled')
$sql$, 'must begin as planned version 1');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_exit_coverage (exit_criterion_id, task_id)
  VALUES ('EXIT-INTEGRITY-HEAD', 'CTRL-900')
$sql$, 'coverage task CTRL-900 lacks a current task version');

INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES (
  'EXIT-INTEGRITY-HEAD', 'CTRL-901', '2026-09-02T02:44:31Z'
);

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.wave_versions (
    wave_id, version, status, frozen, supersedes_version, supersession_reason
  ) VALUES (
    'WAVE-INTEGRITY-001', 2, 'active', true, 1,
    'Direct owner activation of incomplete dependency graph'
  )
$sql$, 'task identity without a current task version');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.activate_wave('WAVE-INTEGRITY-001', 1, 1)
$sql$, 'task identity without a current task version');

-- Defense-in-depth for a pre-existing malformed graph: transaction-scoped
-- trigger suppression simulates legacy corruption, and the eligibility
-- projection must reject the graph rather than lose B -> A through a join.
-- The surrounding exception subtransaction rolls back both DDL and rows.
SELECT pg_temp.expect_failure($sql$
  DO $legacy_headless_eligibility$
  BEGIN
    EXECUTE 'ALTER TABLE build_control.task_dependencies DISABLE TRIGGER task_dependencies_validate_insert';
    INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
    VALUES ('CTRL-901', 'CTRL-900');
    EXECUTE 'ALTER TABLE build_control.wave_versions DISABLE TRIGGER wave_versions_validate_insert';
    INSERT INTO build_control.wave_versions (
      wave_id, version, status, frozen, supersedes_version, supersession_reason
    ) VALUES (
      'WAVE-INTEGRITY-001', 2, 'active', true, 1,
      'Legacy malformed graph eligibility defense-in-depth proof'
    );
    PERFORM 1
    FROM build_control.project_eligible_set('WAVE-INTEGRITY-001', 1);
  END;
  $legacy_headless_eligibility$
$sql$, 'active wave WAVE-INTEGRITY-001 epoch 1 has an incomplete task head');

SELECT pg_temp.expect_failure($sql$
  SELECT * FROM build_control.project_eligible_set('WAVE-INTEGRITY-001', 1)
$sql$, 'stale or inactive wave');

SELECT pg_temp.assert_true(
  (SELECT version = 1 AND status = 'draft' AND NOT frozen
   FROM build_control.wave_heads WHERE wave_id = 'WAVE-INTEGRITY-001')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.eligible_tasks WHERE task_id = 'CTRL-901'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_dependencies
    WHERE task_id = 'CTRL-901' AND depends_on_task_id = 'CTRL-900'
  )
  AND NOT EXISTS (SELECT 1 FROM build_control.primary_next)
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_identities WHERE task_id = 'BOOT-000'
  ),
  'identity-only A and B -> A must stay inactive, keep B ineligible, preserve primary-next, and require no bootstrap exception'
);

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_identities (
    task_id, gate_id, wave_id, control_epoch, intent_key,
    deterministic_priority, deterministic_order, eligible_after
  ) VALUES (
    'CTRL-099', 'GATE-001', 'WAVE-G1-001', 1,
    'finite-program-and-dependency-dag', 99, 99, '2026-09-01T00:00:00Z'
  )
$sql$, 'task_identities_wave_intent_unique|duplicate key');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-002', 'CTRL-999')
$sql$, 'missing dependency endpoint');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-002', 'CTRL-002')
$sql$, 'dependency cycle rejected|task_dependencies_not_self|violates check');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-200', 'CTRL-001')
$sql$, 'dependency endpoints must share one wave and epoch');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-001', 'CTRL-008')
$sql$, 'dependency cycle rejected');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_versions (
    task_id, version, status, supersedes_version, supersession_reason
  ) VALUES (
    'CTRL-002', 3, 'held', 2, 'Skipped version abuse'
  )
$sql$, 'invalid task supersession');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.activate_wave('WAVE-G1-001', 1, 1)
$sql$, 'uncovered mandatory gate exits');

INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES (
  'EXIT-G1-CTRL-008', 'CTRL-008', '2026-09-02T02:44:08Z'
);

SELECT (build_control.activate_wave('WAVE-G1-001', 1, 1)).status;

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.gate_exit_coverage_status
   WHERE mandatory AND covering_task_count = 0) = 0,
  'every mandatory gate exit must be covered before activation'
);

SELECT pg_temp.assert_true(
  (SELECT task_id FROM build_control.primary_next) = 'CTRL-001',
  'a planned CTRL-001 with no dependency must be deterministic primary-next'
);

INSERT INTO build_control.task_versions (
  task_id, version, status, supersedes_version, supersession_reason, recorded_at
) VALUES (
  'CTRL-001', 2, 'verified_candidate', 1,
  'Exact frozen CTRL-001 candidate completed independent verification',
  '2026-09-02T02:44:09Z'
);

SELECT pg_temp.expect_failure($sql$
  SELECT * FROM build_control.project_eligible_set('WAVE-G1-001', 2)
$sql$, 'stale or inactive wave');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-102', 'CTRL-002')
$sql$, 'historically activated wave.*rejects dependency');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_exit_coverage (exit_criterion_id, task_id)
  VALUES ('EXIT-G1-CTRL-001', 'CTRL-002')
$sql$, 'historically activated wave.*rejects coverage');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_identities (
    gate_id, program_id, ordinal, intent_key
  ) VALUES ('GATE-002', 'PROGRAM-A', 2, 'late-gate-injection')
$sql$, 'historically activated program.*rejects new gate');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_exit_criteria (
    exit_criterion_id, gate_id, ordinal, description, mandatory
  ) VALUES (
    'EXIT-G1-LATE', 'GATE-001', 99, 'Late uncovered exit', true
  )
$sql$, 'historically activated program.*rejects new gate exit');

SELECT pg_temp.expect_failure($sql$
  UPDATE build_control.task_versions SET status = 'passed'
  WHERE task_id = 'CTRL-002' AND version = 1
$sql$, 'append-only');

INSERT INTO build_control.task_locks (
  lock_id, task_id, lock_key, acquired_at
) VALUES (
  'LOCK-CTRL-001-SOURCE', 'CTRL-001',
  'repository:farazmunirgohar-vxa/Veroxa-2.2:build/gate1-ctrl-001',
  '2026-09-02T02:45:00Z'
);

DO $atomic_rollback$
BEGIN
  BEGIN
    PERFORM build_control.close_task_pass_atomic(
      'CTRL-001', 2, 'CTRL-002', 'WAVE-G1-001', 1,
      'EVIDENCE-CTRL-001-ROLLBACK',
      '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
      'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
      33583027916, 100101183541, 5503472695,
      '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
      'CS-20260901-001@1.0.9'
    );
    PERFORM 1 / 0;
  EXCEPTION WHEN division_by_zero THEN
    NULL;
  END;
END;
$atomic_rollback$;

SELECT pg_temp.assert_true(
  (SELECT status FROM build_control.task_heads WHERE task_id = 'CTRL-001')
    = 'verified_candidate',
  'interrupted atomic PASS must leave CTRL-001 unpassed'
);
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.task_evidence_admissions
              WHERE evidence_id = 'EVIDENCE-CTRL-001-ROLLBACK')
  AND NOT EXISTS (SELECT 1 FROM build_control.task_lock_releases
                  WHERE task_id = 'CTRL-001')
  AND NOT EXISTS (SELECT 1 FROM build_control.current_state_invalidations
                  WHERE task_id = 'CTRL-001')
  AND NOT EXISTS (SELECT 1 FROM build_control.task_transition_events
                  WHERE task_id = 'CTRL-001')
  AND NOT EXISTS (SELECT 1 FROM build_control.task_outbox_events),
  'interrupted atomic PASS must roll back evidence, releases, invalidation, event, and outbox'
);
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.primary_next),
  'failed PASS must preserve the deterministic empty primary-next while CTRL-001 remains a verified candidate'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 'WAVE-G1-001', 2,
    'EVIDENCE-CTRL-001-STALE',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541, 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001@1.0.9'
  )
$sql$, 'stale or missing wave|stale or inactive wave');

CREATE TEMP TABLE ctrl002_event_result AS
SELECT build_control.close_task_pass_atomic(
  'CTRL-001', 2, 'CTRL-002', 'WAVE-G1-001', 1,
  'EVIDENCE-CTRL-001-PASS',
  '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
  'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
  33583027916, 100101183541, 5503472695,
  '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
  'CS-20260901-001@1.0.9'
) AS event_id;

SET CONSTRAINTS build_control.task_transition_events_require_outbox IMMEDIATE;
SET CONSTRAINTS build_control.task_transition_events_require_outbox DEFERRED;

SELECT pg_temp.assert_true(
  (SELECT status FROM build_control.task_heads WHERE task_id = 'CTRL-001') = 'passed'
  AND (SELECT version FROM build_control.task_heads WHERE task_id = 'CTRL-001') = 3,
  'CTRL-001 must become PASSED only as immutable version 3 after planned and verified-candidate states'
);
SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_evidence_admissions
   WHERE evidence_id = 'EVIDENCE-CTRL-001-PASS') = 1
  AND (SELECT count(*) FROM build_control.task_lock_releases
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.current_state_invalidations
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_outbox_events) = 1,
  'evidence, lock release, invalidation, successor event, and outbox must be one-to-one'
);

SELECT pg_temp.assert_true(
  (SELECT event_id LIKE 'CTRL-EVT-%'
      AND NOT build_control.payload_has_forbidden_key(to_jsonb(event_row))
      AND NOT build_control.payload_has_secret_value(to_jsonb(event_row))
   FROM build_control.task_transition_events AS event_row
   WHERE task_id = 'CTRL-001')
  AND
  (SELECT outbox_id LIKE 'CTRL-OUT-%'
      AND NOT build_control.payload_has_forbidden_key(to_jsonb(outbox_row))
      AND NOT build_control.payload_has_secret_value(to_jsonb(outbox_row))
   FROM build_control.task_outbox_events AS outbox_row),
  'system event and outbox identities must not collide with secret/Product guards'
);

SELECT pg_temp.assert_true(
  (SELECT task_id FROM build_control.primary_next) = 'CTRL-002',
  'deterministic primary-next must become CTRL-002 before the owner-role bypass attempt'
);

-- The atomic closeout has its own fail-closed graph guard. Simulate the same
-- malformed historical state inside one exception subtransaction, invoke the
-- exact A -> B closeout path, and prove the entire attempt disappears.
SELECT pg_temp.expect_failure($sql$
  DO $legacy_headless_closeout$
  BEGIN
    EXECUTE 'ALTER TABLE build_control.task_dependencies DISABLE TRIGGER task_dependencies_validate_insert';
    INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
    VALUES ('CTRL-901', 'CTRL-900');
    EXECUTE 'ALTER TABLE build_control.wave_versions DISABLE TRIGGER wave_versions_validate_insert';
    INSERT INTO build_control.wave_versions (
      wave_id, version, status, frozen, supersedes_version, supersession_reason
    ) VALUES (
      'WAVE-INTEGRITY-001', 2, 'active', true, 1,
      'Legacy malformed graph closeout defense-in-depth proof'
    );
    PERFORM build_control.close_task_pass_atomic(
      'CTRL-900', 1, 'CTRL-901', 'WAVE-INTEGRITY-001', 1,
      'EVIDENCE-INCOMPLETE-GRAPH',
      '1111111111111111111111111111111111111111',
      '2222222222222222222222222222222222222222',
      1, 1, 1,
      '3333333333333333333333333333333333333333333333333333333333333333',
      'CS-INCOMPLETE-GRAPH'
    );
  END;
  $legacy_headless_closeout$
$sql$, 'active wave WAVE-INTEGRITY-001 epoch 1 has an incomplete task head');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-901', 'CTRL-900')
$sql$, 'dependency endpoint lacks a current task version');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_exit_coverage (exit_criterion_id, task_id)
  VALUES ('EXIT-INTEGRITY-HEAD', 'CTRL-900')
$sql$, 'coverage task CTRL-900 lacks a current task version');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.activate_wave('WAVE-INTEGRITY-001', 1, 1)
$sql$, 'task identity without a current task version');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-900', 1, 'CTRL-901', 'WAVE-INTEGRITY-001', 1,
    'EVIDENCE-INCOMPLETE-GRAPH',
    '1111111111111111111111111111111111111111',
    '2222222222222222222222222222222222222222',
    1, 1, 1,
    '3333333333333333333333333333333333333333333333333333333333333333',
    'CS-INCOMPLETE-GRAPH'
  )
$sql$, 'stale or inactive wave');

SELECT pg_temp.assert_true(
  (SELECT task_id FROM build_control.primary_next) = 'CTRL-002'
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_dependencies
    WHERE task_id = 'CTRL-901' AND depends_on_task_id = 'CTRL-900'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_evidence_admissions
    WHERE evidence_id = 'EVIDENCE-INCOMPLETE-GRAPH'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_transition_events
    WHERE task_id IN ('CTRL-900', 'CTRL-901')
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.wave_versions
    WHERE wave_id = 'WAVE-INTEGRITY-001' AND version = 2
  ),
  'headless dependency, coverage, activation, eligibility, and PASS attempts must roll back completely without changing primary-next'
);

SELECT pg_temp.expect_failure($sql$
  DO $verifier_bypass$
  BEGIN
    INSERT INTO build_control.wave_versions (
      wave_id, version, status, frozen, supersedes_version, supersession_reason
    ) VALUES (
      'WAVE-G1-001', 3, 'draft', false, 2,
      'Verifier bypass: reopen the active frozen wave'
    );
    INSERT INTO build_control.task_identities (
      task_id, gate_id, wave_id, control_epoch, intent_key,
      deterministic_priority, deterministic_order, eligible_after
    ) VALUES (
      'CTRL-103', 'GATE-001', 'WAVE-G1-001', 1,
      'verifier-priority-zero-injection', 0, 103,
      '2026-09-01T00:00:00Z'
    );
    INSERT INTO build_control.task_versions (
      task_id, version, status, recorded_at
    ) VALUES (
      'CTRL-103', 1, 'planned', '2026-09-02T02:49:00Z'
    );
    PERFORM build_control.activate_wave('WAVE-G1-001', 3, 1);
  END;
  $verifier_bypass$
$sql$, 'historically activated wave.*cannot return to draft or unfrozen');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_identities (
    task_id, gate_id, wave_id, control_epoch, intent_key,
    deterministic_priority, deterministic_order, eligible_after
  ) VALUES (
    'CTRL-103', 'GATE-001', 'WAVE-G1-001', 1,
    'verifier-priority-zero-injection', 0, 103, '2026-09-01T00:00:00Z'
  )
$sql$, 'historically activated wave.*rejects new task');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.activate_wave('WAVE-G1-001', 3, 1)
$sql$, 'historically activated wave.*cannot be reactivated');

SELECT pg_temp.assert_true(
  (SELECT version = 2 AND status = 'active' AND frozen
   FROM build_control.wave_heads WHERE wave_id = 'WAVE-G1-001')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_identities WHERE task_id = 'CTRL-103'
  )
  AND (SELECT task_id FROM build_control.primary_next) = 'CTRL-002',
  'owner-role reopen, planned priority-0 injection, and same-epoch reactivation must fail closed without changing primary-next'
);

SELECT pg_temp.assert_true(
  (SELECT jsonb_agg(task_id ORDER BY starvation_rank)
   FROM build_control.project_eligible_set('WAVE-G1-001', 1))
    = '["CTRL-002", "CTRL-101", "CTRL-102"]'::jsonb,
  'frozen finite wave must yield deterministic starvation-safe ordering'
);

SELECT pg_temp.assert_true(
  (SELECT max(starvation_rank) FROM build_control.project_eligible_set(
     'WAVE-G1-001', 1
   )) = 3
  AND (SELECT count(DISTINCT starvation_rank) FROM build_control.project_eligible_set(
     'WAVE-G1-001', 1
   )) = 3,
  'every eligible task must have one finite contiguous starvation rank'
);

SELECT pg_temp.assert_true(
  (SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 'WAVE-G1-001', 1,
    'EVIDENCE-CTRL-001-PASS',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541, 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001@1.0.9'
  )) = (SELECT event_id FROM ctrl002_event_result),
  'identical atomic closeout replay must be idempotent'
);

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_evidence_admissions
   WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_outbox_events) = 1,
  'idempotent replay must not duplicate evidence, event, or outbox'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 'WAVE-G1-001', 1,
    'EVIDENCE-CTRL-001-PASS',
    '0000000000000000000000000000000000000000',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541, 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001@1.0.9'
  )
$sql$, 'contradictory evidence');

INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, supersedes_version, supersession_reason,
  recorded_at
) VALUES (
  'WAVE-G1-001', 3, 'superseded', true, 2,
  'Terminal supersession after the finite wave proof',
  '2026-09-02T02:50:00Z'
);

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.wave_versions (
    wave_id, version, status, frozen, supersedes_version, supersession_reason
  ) VALUES (
    'WAVE-G1-001', 4, 'draft', false, 3,
    'Terminal reopen attempt'
  )
$sql$, 'terminal wave.*cannot be superseded');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_identities (
    task_id, gate_id, wave_id, control_epoch, intent_key,
    deterministic_priority, deterministic_order, eligible_after
  ) VALUES (
    'CTRL-104', 'GATE-001', 'WAVE-G1-001', 1,
    'terminal-priority-zero-injection', 0, 104, '2026-09-01T00:00:00Z'
  )
$sql$, 'historically activated wave.*rejects new task');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_dependencies (task_id, depends_on_task_id)
  VALUES ('CTRL-102', 'CTRL-002')
$sql$, 'historically activated wave.*rejects dependency');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_exit_coverage (exit_criterion_id, task_id)
  VALUES ('EXIT-G1-CTRL-001', 'CTRL-002')
$sql$, 'historically activated wave.*rejects coverage');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_identities (
    gate_id, program_id, ordinal, intent_key
  ) VALUES ('GATE-002', 'PROGRAM-A', 2, 'terminal-gate-reopen')
$sql$, 'historically activated program.*rejects new gate');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.gate_exit_criteria (
    exit_criterion_id, gate_id, ordinal, description, mandatory
  ) VALUES (
    'EXIT-G1-TERMINAL-REOPEN', 'GATE-001', 99,
    'Terminal head must not reopen exit criteria', true
  )
$sql$, 'historically activated program.*rejects new gate exit');

SELECT pg_temp.assert_true(
  (SELECT version = 3 AND status = 'superseded' AND frozen
   FROM build_control.wave_heads WHERE wave_id = 'WAVE-G1-001')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_identities
    WHERE task_id IN ('CTRL-103', 'CTRL-104')
  ),
  'terminal supersession must remain frozen and must not reopen the old graph'
);

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.wave_identities (
    wave_id, program_id, control_epoch
  ) VALUES ('WAVE-G1-STALE', 'PROGRAM-A', 2)
$sql$, 'must be strictly newer than program.*epoch 2');

INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-G1-003', 'PROGRAM-A', 3, '2026-09-02T02:51:00Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-G1-003', 1, 'draft', false, '2026-09-02T02:51:01Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES (
  'CTRL-201', 'GATE-001', 'WAVE-G1-003', 3,
  'strictly-newer-wave-compilation', 0, 201,
  '2026-09-01T00:00:00Z', '2026-09-02T02:51:02Z'
);
INSERT INTO build_control.task_versions (
  task_id, version, status, recorded_at
) VALUES (
  'CTRL-201', 1, 'planned', '2026-09-02T02:51:03Z'
);

SELECT pg_temp.assert_true(
  (SELECT status = 'draft' AND NOT frozen
   FROM build_control.wave_heads WHERE wave_id = 'WAVE-G1-003')
  AND NOT EXISTS (SELECT 1 FROM build_control.primary_next),
  'later compilation must use a new wave and strictly newer epoch without projecting a draft task'
);

RESET ROLE;

DO $acl$
DECLARE
  exposed_role text;
BEGIN
  FOREACH exposed_role IN ARRAY ARRAY[
    'veroxa_build_reader', 'veroxa_build_writer',
    'anon', 'authenticated', 'service_role'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = exposed_role) THEN
      IF has_function_privilege(
        exposed_role,
        'build_control.close_task_pass_atomic(text,integer,text,text,bigint,text,text,text,bigint,bigint,bigint,text,text)',
        'EXECUTE'
      ) THEN
        RAISE EXCEPTION 'role % received atomic PASS authority', exposed_role;
      END IF;
    END IF;
  END LOOP;
END;
$acl$;

COMMIT;
SELECT 'ctrl002-sql-tests-ok' AS ctrl002_sql_test_result;
