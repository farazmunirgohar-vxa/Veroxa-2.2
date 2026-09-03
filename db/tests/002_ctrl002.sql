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

-- Disposable, superuser-created fault injector used only inside this rolled-back
-- test transaction. Production authority never depends on an application flag.
CREATE FUNCTION pg_temp.suppress_pass_component()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RETURN NULL;
END;
$function$;

CREATE FUNCTION pg_temp.assert_ctrl001_pass_attempt_rolled_back(p_label text)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NOT EXISTS (
      SELECT 1
      FROM build_control.task_heads
      WHERE task_id = 'CTRL-001'
        AND status = 'verified_candidate'
        AND version = 2
    )
    OR EXISTS (
      SELECT 1 FROM build_control.task_pass_closeouts
      WHERE task_id = 'CTRL-001'
    )
    OR EXISTS (
      SELECT 1 FROM build_control.task_evidence_admissions
      WHERE task_id = 'CTRL-001'
    )
    OR EXISTS (
      SELECT 1 FROM build_control.task_lock_releases
      WHERE task_id = 'CTRL-001'
    )
    OR EXISTS (
      SELECT 1 FROM build_control.current_state_invalidations
      WHERE task_id = 'CTRL-001'
    )
    OR EXISTS (
      SELECT 1 FROM build_control.task_transition_events
      WHERE task_id = 'CTRL-001'
    )
    OR EXISTS (SELECT 1 FROM build_control.task_outbox_events)
  THEN
    RAISE EXCEPTION '% left committed atomic PASS residue', p_label;
  END IF;
END;
$function$;

CREATE FUNCTION pg_temp.close_ctrl001_exact()
RETURNS text
LANGUAGE sql
VOLATILE
AS $function$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 1,
    'VXA-AUTH-G1A-2026-09-03-008', 1, '1.0.0',
    (
      SELECT record_sha256 FROM build_control.record_versions
      WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1
    ),
    'EVIDENCE-CTRL-001-PASS',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541,
    'GPT-5.6-sol-Ultra-verifier', 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001', 1, '1.0.9',
    (
      SELECT record_sha256 FROM build_control.record_versions
      WHERE record_id = 'CS-20260901-001' AND version = 1
    )
  );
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

SELECT pg_temp.assert_true(
  NOT has_table_privilege(
    'veroxa_pass_guardian', 'build_control.control_owners', 'UPDATE'
  )
  AND NOT has_table_privilege(
    'veroxa_pass_guardian', 'build_control.record_identities', 'UPDATE'
  )
  AND NOT has_table_privilege(
    'veroxa_pass_guardian', 'build_control.record_versions', 'UPDATE'
  )
  AND NOT has_table_privilege(
    'veroxa_pass_guardian', 'build_control.control_events', 'UPDATE'
  )
  AND has_column_privilege(
    'veroxa_pass_guardian', 'build_control.control_owners', 'created_at', 'UPDATE'
  )
  AND has_column_privilege(
    'veroxa_pass_guardian', 'build_control.record_identities', 'created_at', 'UPDATE'
  )
  AND has_column_privilege(
    'veroxa_pass_guardian', 'build_control.record_versions', 'effective_at', 'UPDATE'
  )
  AND has_column_privilege(
    'veroxa_pass_guardian', 'build_control.control_events', 'event_type', 'UPDATE'
  )
  AND NOT has_any_column_privilege(
    'veroxa_build_owner', 'build_control.control_owners', 'UPDATE'
  )
  AND NOT has_any_column_privilege(
    'veroxa_build_owner', 'build_control.record_identities', 'UPDATE'
  )
  AND NOT has_any_column_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'UPDATE'
  )
  AND NOT has_any_column_privilege(
    'veroxa_build_owner', 'build_control.control_events', 'UPDATE'
  ),
  'guardian PostgreSQL 17 foreign-key lock columns must be exact and must not leak UPDATE to the ordinary owner'
);

SET ROLE veroxa_build_owner;

INSERT INTO build_control.control_owners (
  owner_id, owner_kind, database_principal, display_name, created_at
) VALUES (
  'OWNER-CTRL002-TEST', 'founder', 'veroxa_build_owner',
  'CTRL-002 atomic PASS regression owner', '2026-09-02T02:39:50Z'
);

INSERT INTO build_control.record_identities (
  record_id, record_kind, created_by_owner_id, created_at
) VALUES
  ('VXA-AUTH-G1A-2026-09-03-008', 'authorization',
    'OWNER-CTRL002-TEST', '2026-09-02T02:39:51Z'),
  ('CS-20260901-001', 'current_state',
    'OWNER-CTRL002-TEST', '2026-09-02T02:39:52Z');

INSERT INTO build_control.record_versions (
  record_id, version, record_kind, owner_id, status,
  recorded_at, effective_at, payload
) VALUES (
  'VXA-AUTH-G1A-2026-09-03-008', 1, 'authorization',
  'OWNER-CTRL002-TEST', 'active',
  '2026-09-02T02:39:53Z', '2026-09-02T02:39:53Z',
  jsonb_build_object(
    'issuer_owner_id', 'OWNER-CTRL002-TEST',
    'action_class', 'B',
    'systems', jsonb_build_array('Veroxa Build OS'),
    'environments', jsonb_build_array('disposable-test'),
    'allowed_actions', jsonb_build_array('close_task_pass_atomic'),
    'exclusions', jsonb_build_array('Product OS', 'production', 'merge'),
    'limits', jsonb_build_object('atomic_closeouts', 1),
    'conditions', jsonb_build_object(
      'task_id', 'CTRL-001',
      'successor_task_id', 'CTRL-002',
      'wave_id', 'WAVE-G1-001',
      'control_epoch', '1'
    ),
    'valid_from', '2026-09-01T00:00:00Z',
    'expires_at', '2099-01-01T00:00:00Z',
    'rollback_plan', 'Rollback the complete database transaction.'
  )
), (
  'CS-20260901-001', 1, 'current_state',
  'OWNER-CTRL002-TEST', 'verified',
  '2026-09-02T02:39:54Z', '2026-09-02T02:39:54Z',
  jsonb_build_object(
    'observed_at', '2026-09-02T02:39:54Z',
    'user_timezone', 'UTC',
    'observer_owner_id', 'OWNER-CTRL002-TEST',
    'observations', '[]'::jsonb,
    'unresolved_unknowns', '[]'::jsonb,
    'limitations', jsonb_build_array('Synthetic disposable test state only.')
  )
);

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.record_identities
   WHERE record_id IN (
     'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
   )) = 2
  AND (SELECT count(*) FROM build_control.record_versions
       WHERE record_id IN (
         'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
       ) AND version = 1) = 2
  AND (SELECT count(*) FROM build_control.control_events
       WHERE aggregate_record_id IN (
         'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
       )) = 2
  AND (SELECT count(*)
       FROM build_control.control_events AS event
       JOIN build_control.outbox_events AS outbox
         ON outbox.event_id = event.event_id
        AND outbox.event_sha256 = event.event_sha256
        AND outbox.correlation_id = event.correlation_id
        AND outbox.created_at = event.occurred_at
       WHERE event.aggregate_record_id IN (
         'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
       )) = 2,
  'owner-role PostgreSQL 17 foreign-key FOR KEY SHARE path must append the complete inherited ledger chain'
);

SELECT record_sha256 AS ctrl002_auth_record_sha256
FROM build_control.record_versions
WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1
\gset

SELECT record_sha256 AS ctrl002_state_record_sha256
FROM build_control.record_versions
WHERE record_id = 'CS-20260901-001' AND version = 1
\gset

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
  ('BOOT-900', 'GATE-001', 'WAVE-G1-001', 1,
    'synthetic-reusable-boot-route-proof', 30, 900,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:20.1Z'),
  ('CTRL-105', 'GATE-001', 'WAVE-G1-001', 1,
    'synthetic-boot-dependent-proof', 30, 105,
    '2026-09-01T00:00:00Z', '2026-09-02T02:40:20.2Z'),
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
  ('BOOT-900', 1, 'planned', '2026-09-02T02:41:10.1Z'),
  ('CTRL-105', 1, 'planned', '2026-09-02T02:41:10.2Z'),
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
  ('CTRL-102', 'CTRL-001', '2026-09-02T02:42:10Z'),
  ('CTRL-105', 'BOOT-900', '2026-09-02T02:42:11Z');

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
-- superuser-only trigger suppression simulates legacy corruption, and the eligibility
-- projection must reject the graph rather than lose B -> A through a join.
-- The surrounding exception subtransaction rolls back both DDL and rows.
RESET ROLE;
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
SET ROLE veroxa_build_owner;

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

INSERT INTO build_control.task_versions (
  task_id, version, status, supersedes_version, supersession_reason, recorded_at
) VALUES (
  'BOOT-900', 2, 'verified_candidate', 1,
  'Reusable BOOT route direct-PASS adversarial candidate',
  '2026-09-02T02:44:09.1Z'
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
$sql$, 'append-only|permission denied.*task_versions');

INSERT INTO build_control.task_locks (
  lock_id, task_id, lock_key, acquired_at
) VALUES (
  'LOCK-CTRL-001-SOURCE', 'CTRL-001',
  'repository:farazmunirgohar-vxa/Veroxa-2.2:build/gate1-ctrl-001',
  '2026-09-02T02:45:00Z'
);

-- The exact denied owner-role exploit must fail at both steps: self-hashed
-- evidence cannot be admitted directly, and a later PASSED version cannot be
-- appended outside the guardian-owned canonical closeout.
SELECT pg_temp.expect_failure($sql$
  WITH candidate AS (
    SELECT
      'EVIDENCE-CTRL-001-DIRECT'::text AS evidence_id,
      'PASS-CLOSEOUT-DIRECT'::text AS closeout_id,
      'CTRL-001'::text AS task_id,
      2::integer AS task_version,
      'VXA-AUTH-G1A-2026-09-03-008'::text AS authorization_record_id,
      1::integer AS authorization_version,
      '1.0.0'::text AS authorization_semantic_version,
      repeat('a', 64)::text AS authorization_binding_sha256,
      '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f'::text AS source_commit,
      'fcb77bd2d32a22935201c9f3f27aec4017dbe532'::text AS source_tree,
      33583027916::bigint AS workflow_run_id,
      100101183541::bigint AS workflow_job_id,
      'owner-forged-verifier'::text AS verifier_identity,
      'PASS'::text AS verifier_decision,
      5503472695::bigint AS verifier_comment_id,
      '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff'::text
        AS candidate_sha256,
      '2026-09-02T02:45:01Z'::timestamptz AS admitted_at
  ), self_hashed AS (
    SELECT candidate.*,
      encode(sha256(convert_to(jsonb_build_object(
        'evidence_id', evidence_id,
        'closeout_id', closeout_id,
        'task_id', task_id,
        'task_version', task_version,
        'authorization_record_id', authorization_record_id,
        'authorization_version', authorization_version,
        'authorization_semantic_version', authorization_semantic_version,
        'authorization_binding_sha256', authorization_binding_sha256,
        'source_commit', source_commit,
        'source_tree', source_tree,
        'workflow_run_id', workflow_run_id,
        'workflow_job_id', workflow_job_id,
        'verifier_identity', verifier_identity,
        'verifier_decision', verifier_decision,
        'verifier_comment_id', verifier_comment_id,
        'candidate_sha256', candidate_sha256,
        'admitted_at_utc', to_char(
          admitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        )
      )::text, 'UTF8')), 'hex') AS evidence_sha256
    FROM candidate
  )
  INSERT INTO build_control.task_evidence_admissions (
    evidence_id, closeout_id, task_id, task_version,
    authorization_record_id, authorization_version,
    authorization_semantic_version, authorization_binding_sha256,
    source_commit, source_tree, workflow_run_id, workflow_job_id,
    verifier_identity, verifier_decision, verifier_comment_id,
    candidate_sha256, evidence_sha256, admitted_at
  )
  SELECT evidence_id, closeout_id, task_id, task_version,
    authorization_record_id, authorization_version,
    authorization_semantic_version, authorization_binding_sha256,
    source_commit, source_tree, workflow_run_id, workflow_job_id,
    verifier_identity, verifier_decision, verifier_comment_id,
    candidate_sha256, evidence_sha256, admitted_at
  FROM self_hashed
$sql$, 'permission denied.*task_evidence_admissions');

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_versions (
    task_id, version, status, supersedes_version,
    supersession_reason, pass_closeout_id
  ) VALUES (
    'CTRL-001', 3, 'passed', 2,
    'Owner-forged direct PASS', 'PASS-CLOSEOUT-DIRECT'
  )
$sql$, 'only the guarded atomic closeout capability');

SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back(
  'direct self-hashed evidence and PASSED-version attempt'
);

-- Directly constructing one or every supporting row cannot manufacture PASS.
SELECT pg_temp.assert_true(
  NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.task_pass_authorization_bindings', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.task_pass_closeouts', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.task_evidence_admissions', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.task_lock_releases', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.current_state_invalidations', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.task_transition_events', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.task_outbox_events', 'INSERT'
  ),
  'owner must have no direct INSERT authority over any canonical PASS support row'
);
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_pass_closeouts DEFAULT VALUES
$sql$, 'permission denied.*task_pass_closeouts');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.task_versions
  DISABLE TRIGGER task_versions_validate_insert
$sql$, 'must be owner|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.program_versions
  DISABLE TRIGGER program_versions_validate_insert
$sql$, 'must be owner|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.gate_versions
  DISABLE TRIGGER gate_versions_validate_insert
$sql$, 'must be owner|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.wave_versions
  DISABLE TRIGGER wave_versions_validate_insert
$sql$, 'must be owner|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP TRIGGER wave_versions_validate_insert ON build_control.wave_versions
$sql$, 'must be owner|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_program_version_insert() CASCADE
$sql$, 'must be owner.*validate_program_version_insert|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_gate_version_insert() CASCADE
$sql$, 'must be owner.*validate_gate_version_insert|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_wave_version_insert() CASCADE
$sql$, 'must be owner.*validate_wave_version_insert|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.activate_wave(text, integer, bigint) CASCADE
$sql$, 'must be owner.*activate_wave|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TYPE build_control.program_runtime_status
  RENAME VALUE 'active' TO 'owner_bypass_program_active'
$sql$, 'must be owner.*program_runtime_status|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TYPE build_control.gate_runtime_status
  RENAME VALUE 'passed' TO 'owner_bypass_gate_passed'
$sql$, 'must be owner.*gate_runtime_status|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TYPE build_control.wave_runtime_status
  RENAME VALUE 'superseded' TO 'owner_bypass_wave_superseded'
$sql$, 'must be owner.*wave_runtime_status|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TYPE build_control.task_runtime_status
  RENAME VALUE 'passed' TO 'owner_bypass_passed'
$sql$, 'must be owner.*task_runtime_status|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.reject_mutation() CASCADE
$sql$, 'must be owner.*reject_mutation|permission denied');

-- Guardian ownership must close ordinary-owner DDL escape routes across the
-- frozen dependency, task-priority, and mandatory-exit graph.  Neither
-- disabling a structural trigger nor deleting a frozen edge/coverage row can
-- make a successor eligible or reopen deterministic primary-next.
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.task_dependencies
  DISABLE TRIGGER task_dependencies_reject_mutation
$sql$, 'must be owner.*task_dependencies|permission denied');
SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.task_dependencies
  WHERE task_id = 'CTRL-002' AND depends_on_task_id = 'CTRL-001'
$sql$, 'append-only|permission denied.*task_dependencies');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_dependency_insert() CASCADE
$sql$, 'must be owner.*validate_dependency_insert|permission denied');

SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.task_identities
  DISABLE TRIGGER task_identities_validate_insert
$sql$, 'must be owner.*task_identities|permission denied');
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_identities (
    task_id, gate_id, wave_id, control_epoch, intent_key,
    deterministic_priority, deterministic_order, eligible_after
  ) VALUES (
    'CTRL-103', 'GATE-001', 'WAVE-G1-001', 1,
    'owner-ddl-priority-zero-injection', 0, 103,
    '2026-09-01T00:00:00Z'
  )
$sql$, 'historically activated wave.*rejects new task');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_task_identity_insert() CASCADE
$sql$, 'must be owner.*validate_task_identity_insert|permission denied');

SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.gate_exit_coverage
  DISABLE TRIGGER gate_exit_coverage_reject_mutation
$sql$, 'must be owner.*gate_exit_coverage|permission denied');
SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.gate_exit_coverage
  WHERE exit_criterion_id = 'EXIT-G1-CTRL-001' AND task_id = 'CTRL-001'
$sql$, 'append-only|permission denied.*gate_exit_coverage');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_coverage_insert() CASCADE
$sql$, 'must be owner.*validate_coverage_insert|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.gate_exit_criteria
  DISABLE TRIGGER gate_exit_criteria_validate_insert
$sql$, 'must be owner.*gate_exit_criteria|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_exit_criterion_insert() CASCADE
$sql$, 'must be owner.*validate_exit_criterion_insert|permission denied');

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_dependencies
   WHERE task_id = 'CTRL-002' AND depends_on_task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.gate_exit_coverage
       WHERE exit_criterion_id = 'EXIT-G1-CTRL-001'
         AND task_id = 'CTRL-001') = 1
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_identities WHERE task_id = 'CTRL-103'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_versions WHERE task_id = 'CTRL-103'
  )
  AND NOT EXISTS (SELECT 1 FROM build_control.primary_next),
  'owner graph DDL, dependency-delete, coverage-delete, and priority-injection attempts must leave zero residue and primary-next unchanged'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back(
  'direct supporting-row construction attempt'
);

-- No reusable BOOT-* route may escape the same structural invariant.
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_versions (
    task_id, version, status, supersedes_version,
    supersession_reason, pass_closeout_id
  ) VALUES (
    'BOOT-900', 3, 'passed', 2,
    'Reusable BOOT route direct PASS', 'PASS-CLOSEOUT-BOOT-900'
  )
$sql$, 'only the guarded atomic closeout capability');
SELECT pg_temp.assert_true(
  (SELECT status = 'verified_candidate' AND version = 2
   FROM build_control.task_heads WHERE task_id = 'BOOT-900')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.project_eligible_set('WAVE-G1-001', 1)
    WHERE task_id = 'CTRL-105'
  ),
  'BOOT direct PASS must fail and keep its successor ineligible'
);

-- A record forged through the owner-controlled generic CTRL-001 ledger is not
-- a PASS capability until identity-admin admits its exact immutable binding.
SELECT pg_temp.expect_failure($sql$
  DO $owner_forged_authorization$
  BEGIN
    INSERT INTO build_control.record_identities (
      record_id, record_kind, created_by_owner_id, created_at
    ) VALUES (
      'TEST-AUTHORIZATION-OWNER-FORGED', 'authorization',
      'OWNER-CTRL002-TEST', '2026-09-02T02:45:02Z'
    );
    INSERT INTO build_control.record_versions (
      record_id, version, record_kind, owner_id, status,
      recorded_at, effective_at, payload
    ) VALUES (
      'TEST-AUTHORIZATION-OWNER-FORGED', 1, 'authorization',
      'OWNER-CTRL002-TEST', 'active',
      '2026-09-02T02:45:03Z', '2026-09-02T02:45:03Z',
      jsonb_build_object(
        'issuer_owner_id', 'OWNER-CTRL002-TEST',
        'action_class', 'B',
        'systems', jsonb_build_array('Veroxa Build OS'),
        'environments', jsonb_build_array('disposable-test'),
        'allowed_actions', jsonb_build_array('close_task_pass_atomic'),
        'exclusions', jsonb_build_array('Product OS'),
        'limits', jsonb_build_object('atomic_closeouts', 1),
        'conditions', jsonb_build_object(
          'task_id', 'CTRL-001',
          'successor_task_id', 'CTRL-002',
          'wave_id', 'WAVE-G1-001',
          'control_epoch', '1'
        ),
        'valid_from', '2026-09-01T00:00:00Z',
        'expires_at', '2099-01-01T00:00:00Z',
        'rollback_plan', 'Rollback the complete database transaction.'
      )
    );
    PERFORM build_control.close_task_pass_atomic(
      'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 1,
      'TEST-AUTHORIZATION-OWNER-FORGED', 1, '1.0.0',
      (SELECT record_sha256 FROM build_control.record_versions
       WHERE record_id = 'TEST-AUTHORIZATION-OWNER-FORGED' AND version = 1),
      'EVIDENCE-CTRL-001-FORGED',
      '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
      'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
      33583027916, 100101183541,
      'owner-forged-verifier', 5503472695,
      '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
      'CS-20260901-001', 1, '1.0.9',
      (SELECT record_sha256 FROM build_control.record_versions
       WHERE record_id = 'CS-20260901-001' AND version = 1)
    );
  END;
  $owner_forged_authorization$
$sql$, 'exact admitted task PASS authorization is missing');
SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM build_control.record_identities
    WHERE record_id = 'TEST-AUTHORIZATION-OWNER-FORGED'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.record_versions
    WHERE record_id = 'TEST-AUTHORIZATION-OWNER-FORGED'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.control_events
    WHERE aggregate_record_id = 'TEST-AUTHORIZATION-OWNER-FORGED'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.outbox_events
    WHERE correlation_id = 'CORR-' || encode(sha256(convert_to(
      'TEST-AUTHORIZATION-OWNER-FORGED', 'UTF8'
    )), 'hex')
  ),
  'owner-forged authorization attempt and inherited events must roll back completely'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back(
  'owner-forged generic authorization attempt'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.admit_task_pass_authorization(
    'VXA-AUTH-G1A-2026-09-03-008', 1, '1.0.0',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1),
    'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 1,
    'EVIDENCE-CTRL-001-PASS',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541,
    'GPT-5.6-sol-Ultra-verifier', 'PASS', 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001', 1, '1.0.9',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'CS-20260901-001' AND version = 1)
  )
$sql$, 'permission denied for function admit_task_pass_authorization');

RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_task_pass_authorization(
  'VXA-AUTH-G1A-2026-09-03-008', 1, '1.0.0',
  :'ctrl002_auth_record_sha256',
  'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 1,
  'EVIDENCE-CTRL-001-PASS',
  '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
  'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
  33583027916, 100101183541,
  'GPT-5.6-sol-Ultra-verifier', 'PASS', 5503472695,
  '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
  'CS-20260901-001', 1, '1.0.9', :'ctrl002_state_record_sha256'
) AS authorization_binding_sha256;
RESET ROLE;
SET ROLE veroxa_build_owner;

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_pass_authorization_bindings
   WHERE authorization_record_id = 'VXA-AUTH-G1A-2026-09-03-008'
     AND authorization_version = 1
     AND task_id = 'CTRL-001'
     AND candidate_task_version = 2
     AND successor_task_id = 'CTRL-002'
     AND successor_task_version = 1
     AND evidence_id = 'EVIDENCE-CTRL-001-PASS'
     AND verifier_decision = 'PASS') = 1,
  'identity-admin must admit one exact immutable one-use PASS binding'
);

-- The inherited authorization and Current State ledger is itself inside the
-- guardian boundary.  The ordinary owner may append exact fixtures, but cannot
-- alter, disable, or drop its mutation/validation/event guards, introduce an
-- RLS filter, or receive any destructive table capability.
SELECT pg_temp.assert_true(
  (SELECT role.rolname
   FROM pg_catalog.pg_class AS class
   JOIN pg_catalog.pg_namespace AS namespace
     ON namespace.oid = class.relnamespace
   JOIN pg_catalog.pg_roles AS role ON role.oid = class.relowner
   WHERE namespace.nspname = 'build_control'
     AND class.relname = 'record_versions') = 'veroxa_pass_guardian'
  AND has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'SELECT'
  )
  AND has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'INSERT'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'UPDATE'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'DELETE'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'TRUNCATE'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'REFERENCES'
  )
  AND NOT has_table_privilege(
    'veroxa_build_owner', 'build_control.record_versions', 'TRIGGER'
  ),
  'owner record-version authoring must be append/read only under guardian ownership'
);
SELECT pg_temp.assert_true(
  (SELECT bool_and(
      has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'SELECT'
      )
      AND has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'INSERT'
      )
      AND NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'UPDATE'
      )
      AND NOT has_any_column_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'UPDATE'
      )
      AND NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'DELETE'
      )
      AND NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'TRUNCATE'
      )
      AND NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'REFERENCES'
      )
      AND NOT has_table_privilege(
        'veroxa_build_owner', 'build_control.' || protected.name, 'TRIGGER'
      )
    )
   FROM unnest(ARRAY[
     'control_owners', 'record_identities', 'control_events', 'outbox_events'
   ]) AS protected(name)),
  'owner inherited-ledger foundation authoring must be append/read only'
);
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.control_owners
  DISABLE TRIGGER control_owners_reject_mutation
$sql$, 'must be owner.*control_owners|permission denied');
SELECT pg_temp.assert_true(
  (SELECT status = 'active'
   FROM build_control.control_owners
   WHERE owner_id = 'OWNER-CTRL002-TEST'),
  'owner mutation fixture must begin at the exact active owner_status'
);
SELECT pg_temp.expect_failure($sql$
  UPDATE build_control.control_owners SET status = 'retired'
  WHERE owner_id = 'OWNER-CTRL002-TEST'
$sql$, 'append-only|permission denied.*control_owners');
SELECT pg_temp.assert_true(
  (SELECT status = 'active'
   FROM build_control.control_owners
   WHERE owner_id = 'OWNER-CTRL002-TEST'),
  'valid-enum owner mutation fixture must leave the owner active'
);
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.record_identities
  DISABLE TRIGGER record_identities_require_version
$sql$, 'must be owner.*record_identities|permission denied');
SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.record_identities
  WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008'
$sql$, 'append-only|permission denied.*record_identities');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.ensure_identity_has_version() CASCADE
$sql$, 'must be owner.*ensure_identity_has_version|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.control_events
  DISABLE TRIGGER control_events_require_outbox
$sql$, 'must be owner.*control_events|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.ensure_event_has_outbox() CASCADE
$sql$, 'must be owner.*ensure_event_has_outbox|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.outbox_events
  DISABLE TRIGGER outbox_events_reject_mutation
$sql$, 'must be owner.*outbox_events|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP VIEW build_control.record_heads
$sql$, 'must be owner.*record_heads|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TYPE build_control.record_status
  RENAME VALUE 'revoked' TO 'owner_bypass_revoked'
$sql$, 'must be owner.*record_status|permission denied');
SELECT pg_temp.assert_true(
  (SELECT status = 'active'
   FROM build_control.control_owners
   WHERE owner_id = 'OWNER-CTRL002-TEST')
  AND (SELECT count(*) FROM build_control.record_identities
       WHERE record_id IN (
         'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
       )) = 2
  AND (SELECT count(*) FROM build_control.control_events
       WHERE aggregate_record_id IN (
         'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
       )) = 2
  AND (SELECT count(*) FROM build_control.outbox_events AS outbox
       JOIN build_control.control_events AS event
         ON event.event_id = outbox.event_id
       WHERE event.aggregate_record_id IN (
         'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
       )) = 2,
  'owner foundation DDL and mutation attempts must leave the revocation path intact'
);
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.record_versions
  DISABLE TRIGGER record_versions_reject_mutation
$sql$, 'must be owner.*record_versions|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP TRIGGER record_versions_validate_insert
  ON build_control.record_versions
$sql$, 'must be owner.*record_versions|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER FUNCTION build_control.validate_record_version_insert()
  RENAME TO owner_bypass_record_version_insert
$sql$, 'must be owner.*validate_record_version_insert|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_record_version_insert() CASCADE
$sql$, 'must be owner.*validate_record_version_insert|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.emit_record_version_event() CASCADE
$sql$, 'must be owner.*emit_record_version_event|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.validate_record_payload(
    build_control.record_kind, jsonb
  ) CASCADE
$sql$, 'must be owner.*validate_record_payload|permission denied');
SELECT pg_temp.expect_failure($sql$
  DROP FUNCTION build_control.status_allowed(
    build_control.record_kind, build_control.record_status
  ) CASCADE
$sql$, 'must be owner.*status_allowed|permission denied');
SELECT pg_temp.expect_failure($sql$
  ALTER TABLE build_control.record_versions ENABLE ROW LEVEL SECURITY
$sql$, 'must be owner.*record_versions|permission denied');
SELECT pg_temp.expect_failure($sql$
  CREATE POLICY test_hide_pass_authorization_from_guardian
  ON build_control.record_versions
  FOR SELECT TO veroxa_pass_guardian
  USING (record_id <> 'VXA-AUTH-G1A-2026-09-03-008')
$sql$, 'must be owner.*record_versions|permission denied');
SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polname = 'test_hide_pass_authorization_from_guardian'
  ),
  'owner cannot install an inherited-ledger RLS hiding policy'
);

-- After identity-admin admission, an appended revocation must immediately make
-- the binding unusable.  The owner cannot erase the later version to resurrect
-- it, and the failed closeout leaves no canonical PASS residue.
SAVEPOINT owner_authorization_revocation;
INSERT INTO build_control.record_versions (
  record_id, version, record_kind, owner_id, status,
  recorded_at, effective_at, supersedes_version, supersession_reason, payload
)
SELECT record_id, 2, record_kind, owner_id, 'revoked',
  '2026-09-02T02:46:00Z', '2026-09-02T02:46:00Z', 1,
  'Authorization revoked after exact admission',
  payload || jsonb_build_object(
    'revoked_at', '2026-09-02T02:46:00Z',
    'revocation_reason', 'Synthetic monotonic-ledger regression.'
  )
FROM build_control.record_versions
WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1;
SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.record_versions
  WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 2
$sql$, 'append-only|permission denied.*record_versions');
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'exact admitted task PASS authorization is missing or inactive'
);
SELECT pg_temp.assert_true(
  (SELECT status = 'revoked'
   FROM build_control.record_versions
   WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 2),
  'later authorization revocation must remain visible and keep the admitted binding inactive'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back(
  'owner authorization-revocation deletion attempt'
);
ROLLBACK TO SAVEPOINT owner_authorization_revocation;
RELEASE SAVEPOINT owner_authorization_revocation;

-- A newer exact Current State likewise makes the admitted v1 state stale.  Its
-- deletion is denied, the old state cannot be hidden back into currency, and
-- closeout again rolls back without residue.
SAVEPOINT owner_current_state_supersession;
INSERT INTO build_control.record_versions (
  record_id, version, record_kind, owner_id, status,
  recorded_at, effective_at, supersedes_version, supersession_reason, payload
)
SELECT record_id, 2, record_kind, owner_id, 'verified',
  '2026-09-02T02:47:00Z', '2026-09-02T02:47:00Z', 1,
  'Current State refreshed after exact admission',
  payload || jsonb_build_object(
    'observed_at', '2026-09-02T02:47:00Z',
    'limitations', jsonb_build_array(
      'Synthetic newer Current State monotonic-ledger regression.'
    )
  )
FROM build_control.record_versions
WHERE record_id = 'CS-20260901-001' AND version = 1;
SELECT pg_temp.expect_failure($sql$
  DELETE FROM build_control.record_versions
  WHERE record_id = 'CS-20260901-001' AND version = 2
$sql$, 'append-only|permission denied.*record_versions');
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'exact current State record is missing, malformed, or stale'
);
SELECT pg_temp.assert_true(
  EXISTS (
    SELECT 1 FROM build_control.record_versions
    WHERE record_id = 'CS-20260901-001' AND version = 2
      AND status = 'verified'
  ),
  'later Current State must remain visible and keep the admitted state binding stale'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back(
  'owner Current State deletion attempt'
);
ROLLBACK TO SAVEPOINT owner_current_state_supersession;
RELEASE SAVEPOINT owner_current_state_supersession;
SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.record_versions
   WHERE record_id IN (
     'VXA-AUTH-G1A-2026-09-03-008', 'CS-20260901-001'
   )) = 2,
  'savepoint cleanup must restore the exact admitted authorization and Current State fixture heads'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'BOOT-900', 2, 'CTRL-105', 1, 'WAVE-G1-001', 1,
    'VXA-AUTH-G1A-2026-09-03-008', 1, '1.0.0',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1),
    'EVIDENCE-BOOT-900-DIRECT',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541,
    'GPT-5.6-sol-Ultra-verifier', 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001', 1, '1.0.9',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'CS-20260901-001' AND version = 1)
  )
$sql$, 'exact admitted task PASS authorization is missing');
SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_versions
   WHERE task_id = 'BOOT-900') = 2
  AND (SELECT status = 'verified_candidate' AND version = 2
       FROM build_control.task_heads WHERE task_id = 'BOOT-900')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_pass_closeouts
    WHERE task_id = 'BOOT-900'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_evidence_admissions
    WHERE task_id = 'BOOT-900'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_lock_releases
    WHERE task_id = 'BOOT-900'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.current_state_invalidations
    WHERE task_id = 'BOOT-900'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_transition_events
    WHERE task_id = 'BOOT-900'
  )
  AND NOT EXISTS (
    SELECT 1 FROM build_control.task_outbox_events
    WHERE closeout_id = 'PASS-CLOSEOUT-' || encode(sha256(convert_to(
      'BOOT-900:3', 'UTF8'
    )), 'hex')
  ),
  'reusable BOOT closeout bypass must leave no committed residue'
);

-- Authorization omission: no protected binding exists for version 2.
SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 1,
    'VXA-AUTH-G1A-2026-09-03-008', 2, '1.0.1', repeat('0', 64),
    'EVIDENCE-CTRL-001-PASS',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541,
    'GPT-5.6-sol-Ultra-verifier', 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001', 1, '1.0.9',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'CS-20260901-001' AND version = 1)
  )
$sql$, 'exact admitted task PASS authorization is missing');
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('authorization omission');

-- A malformed or legacy status-text-only PASS must fail closed before it can
-- satisfy any dependency or alter deterministic primary-next. Superuser-only
-- test setup simulates legacy corruption; the actual projection attempt runs
-- as the exact owner role, then the savepoint removes the DDL and row.
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SAVEPOINT legacy_malformed_pass_setup;
ALTER TABLE build_control.task_versions
  DROP CONSTRAINT task_versions_pass_closeout_shape;
ALTER TABLE build_control.task_versions
  DISABLE TRIGGER task_versions_validate_insert;
INSERT INTO build_control.task_versions (
  task_id, version, status, supersedes_version, supersession_reason
) VALUES (
  'CTRL-001', 3, 'passed', 2,
  'Legacy malformed status-text-only PASS'
);
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(
  'SELECT 1 FROM build_control.project_eligible_set(''WAVE-G1-001'', 1)',
  'malformed or incomplete PASS head'
);
RESET ROLE;
ROLLBACK TO SAVEPOINT legacy_malformed_pass_setup;
RELEASE SAVEPOINT legacy_malformed_pass_setup;
SET ROLE veroxa_build_owner;
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('malformed predecessor PASS');
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.primary_next)
  AND NOT EXISTS (
    SELECT 1 FROM build_control.project_eligible_set('WAVE-G1-001', 1)
    WHERE task_id IN ('CTRL-002', 'CTRL-101', 'CTRL-102')
  ),
  'malformed predecessor PASS must not expose successors or alter primary-next'
);

-- Exact component-omission rollbacks. Each disposable suppressor removes one
-- row from the nominal function path; structural checks reject the whole unit.
RESET ROLE;
CREATE TRIGGER test_suppress_pass_evidence
BEFORE INSERT ON build_control.task_evidence_admissions
FOR EACH ROW EXECUTE FUNCTION pg_temp.suppress_pass_component();
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'foreign key constraint|canonical task PASS bundle|complete canonical atomic PASS bundle'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('evidence omission');
RESET ROLE;
DROP TRIGGER test_suppress_pass_evidence ON build_control.task_evidence_admissions;

CREATE TRIGGER test_suppress_pass_lock_release
BEFORE INSERT ON build_control.task_lock_releases
FOR EACH ROW EXECUTE FUNCTION pg_temp.suppress_pass_component();
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'canonical task PASS bundle|complete canonical atomic PASS bundle'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('lock-release omission');
RESET ROLE;
DROP TRIGGER test_suppress_pass_lock_release ON build_control.task_lock_releases;

CREATE TRIGGER test_suppress_pass_invalidation
BEFORE INSERT ON build_control.current_state_invalidations
FOR EACH ROW EXECUTE FUNCTION pg_temp.suppress_pass_component();
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'canonical task PASS bundle|complete canonical atomic PASS bundle'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('Current State invalidation omission');
RESET ROLE;
DROP TRIGGER test_suppress_pass_invalidation ON build_control.current_state_invalidations;

CREATE TRIGGER test_suppress_pass_event
BEFORE INSERT ON build_control.task_transition_events
FOR EACH ROW EXECUTE FUNCTION pg_temp.suppress_pass_component();
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'foreign key constraint|canonical task PASS bundle|complete canonical atomic PASS bundle'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('transition-event omission');
RESET ROLE;
DROP TRIGGER test_suppress_pass_event ON build_control.task_transition_events;

CREATE TRIGGER test_suppress_pass_outbox
BEFORE INSERT ON build_control.task_outbox_events
FOR EACH ROW EXECUTE FUNCTION pg_temp.suppress_pass_component();
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(
  'SELECT pg_temp.close_ctrl001_exact()',
  'canonical task PASS bundle|complete canonical atomic PASS bundle'
);
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('outbox omission');
RESET ROLE;
DROP TRIGGER test_suppress_pass_outbox ON build_control.task_outbox_events;
SET ROLE veroxa_build_owner;

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname LIKE 'test_suppress_pass_%' AND NOT tgisinternal
  ),
  'no disposable omission trigger may survive the regression'
);

DO $atomic_rollback$
BEGIN
  BEGIN
    PERFORM pg_temp.close_ctrl001_exact();
    PERFORM 1 / 0;
  EXCEPTION WHEN division_by_zero THEN
    NULL;
  END;
END;
$atomic_rollback$;
SELECT pg_temp.assert_ctrl001_pass_attempt_rolled_back('interrupted atomic closeout');
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.primary_next),
  'every failed PASS must preserve empty primary-next while both roots are candidates'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 2,
    'VXA-AUTH-G1A-2026-09-03-008', 1, '1.0.0',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1),
    'EVIDENCE-CTRL-001-PASS',
    '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541,
    'GPT-5.6-sol-Ultra-verifier', 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001', 1, '1.0.9',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'CS-20260901-001' AND version = 1)
  )
$sql$, 'stale or missing wave|stale or inactive wave');

CREATE TEMP TABLE ctrl002_event_result AS
SELECT pg_temp.close_ctrl001_exact() AS event_id;

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

SELECT pg_temp.assert_true(
  (SELECT status FROM build_control.task_heads WHERE task_id = 'CTRL-001') = 'passed'
  AND (SELECT version FROM build_control.task_heads WHERE task_id = 'CTRL-001') = 3
  AND (SELECT successor_eligible_at_closeout
       FROM build_control.task_pass_closeouts
       WHERE task_id = 'CTRL-001' AND passed_task_version = 3)
  AND (SELECT successor_eligible_at_closeout
       FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-001' AND task_version = 3)
  AND build_control.task_pass_bundle_is_complete('CTRL-001', 3),
  'CTRL-001 must atomically PASS with a true immediate successor projection'
);
SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_pass_closeouts
   WHERE task_id = 'CTRL-001' AND passed_task_version = 3) = 1
  AND (SELECT count(*) FROM build_control.task_evidence_admissions
   WHERE evidence_id = 'EVIDENCE-CTRL-001-PASS') = 1
  AND (SELECT count(*) FROM build_control.task_lock_releases
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.current_state_invalidations
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_outbox_events) = 1,
  'closeout, evidence, lock release, invalidation, successor event, and outbox must be one-to-one'
);

SELECT pg_temp.assert_true(
  (SELECT authorization_record_id = 'VXA-AUTH-G1A-2026-09-03-008'
      AND authorization_version = 1
      AND authorization_semantic_version = '1.0.0'
      AND verifier_identity = 'GPT-5.6-sol-Ultra-verifier'
      AND verifier_decision = 'PASS'
      AND verifier_comment_id = 5503472695
      AND current_state_record_id = 'CS-20260901-001'
      AND current_state_version = 1
      AND current_state_semantic_version = '1.0.9'
   FROM build_control.task_pass_closeouts
   WHERE task_id = 'CTRL-001' AND passed_task_version = 3),
  'canonical closeout must bind exact authorization, verifier, and Current State identity/version'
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
RESET ROLE;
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
      'CTRL-900', 1, 'CTRL-901', 1, 'WAVE-INTEGRITY-001', 1,
      'TEST-AUTHORIZATION-INCOMPLETE-GRAPH', 1, '1.0.0',
      repeat('a', 64),
      'EVIDENCE-INCOMPLETE-GRAPH',
      '1111111111111111111111111111111111111111',
      '2222222222222222222222222222222222222222',
      1, 1, 'incomplete-graph-verifier', 1,
      '3333333333333333333333333333333333333333333333333333333333333333',
      'CS-INCOMPLETE-GRAPH', 1, '1.0.0', repeat('b', 64)
    );
  END;
$legacy_headless_closeout$
$sql$, 'lacks a current task version|incomplete task head');
SET ROLE veroxa_build_owner;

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
    'CTRL-900', 1, 'CTRL-901', 1, 'WAVE-INTEGRITY-001', 1,
    'TEST-AUTHORIZATION-INCOMPLETE-GRAPH', 1, '1.0.0',
    repeat('a', 64),
    'EVIDENCE-INCOMPLETE-GRAPH',
    '1111111111111111111111111111111111111111',
    '2222222222222222222222222222222222222222',
    1, 1, 'incomplete-graph-verifier', 1,
    '3333333333333333333333333333333333333333333333333333333333333333',
    'CS-INCOMPLETE-GRAPH', 1, '1.0.0', repeat('b', 64)
  )
$sql$, 'stale or inactive wave|lacks a current task version');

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

INSERT INTO build_control.task_versions (
  task_id, version, status, supersedes_version,
  supersession_reason, recorded_at
) VALUES (
  'CTRL-002', 2, 'implementing', 1,
  'Successor advanced after predecessor canonical PASS',
  '2026-09-02T02:49:30Z'
);

SELECT pg_temp.assert_true(
  build_control.task_pass_bundle_is_complete('CTRL-001', 3)
  AND (SELECT pg_temp.close_ctrl001_exact())
    = (SELECT event_id FROM ctrl002_event_result),
  'exact successor advancement must preserve bundle validity and idempotent replay'
);

SELECT pg_temp.assert_true(
  (SELECT count(*) FROM build_control.task_versions
   WHERE task_id = 'CTRL-001') = 3
  AND (SELECT count(*) FROM build_control.task_pass_closeouts
   WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_evidence_admissions
   WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_lock_releases
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.current_state_invalidations
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-001') = 1
  AND (SELECT count(*) FROM build_control.task_outbox_events) = 1,
  'idempotent replay must not duplicate task versions, evidence, release, invalidation, event, or outbox'
);

SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.task_locks (lock_id, task_id, lock_key)
  VALUES ('LOCK-CTRL-001-LATE', 'CTRL-001', 'late:retroactive:lock')
$sql$, 'terminal passed task CTRL-001 cannot acquire a later lock');

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.close_task_pass_atomic(
    'CTRL-001', 2, 'CTRL-002', 1, 'WAVE-G1-001', 1,
    'VXA-AUTH-G1A-2026-09-03-008', 1, '1.0.0',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'VXA-AUTH-G1A-2026-09-03-008' AND version = 1),
    'EVIDENCE-CTRL-001-PASS',
    '0000000000000000000000000000000000000000',
    'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
    33583027916, 100101183541,
    'GPT-5.6-sol-Ultra-verifier', 5503472695,
    '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
    'CS-20260901-001', 1, '1.0.9',
    (SELECT record_sha256 FROM build_control.record_versions
     WHERE record_id = 'CS-20260901-001' AND version = 1)
  )
$sql$, 'contradictory or incomplete bundle');

INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, supersedes_version, supersession_reason,
  recorded_at
) VALUES (
  'WAVE-G1-001', 3, 'superseded', true, 2,
  'Terminal supersession after the finite wave proof',
  '2026-09-02T02:50:00Z'
);

SELECT pg_temp.assert_true(
  (SELECT pg_temp.close_ctrl001_exact())
    = (SELECT event_id FROM ctrl002_event_result)
  AND build_control.task_pass_bundle_is_complete('CTRL-001', 3),
  'identical replay must remain valid after successor advancement and wave supersession'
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

-- A successor projection is an immutable eligibility snapshot, not an
-- unconditional assertion that one predecessor PASS must unlock a fan-in or
-- override a future eligible_after.  Exercise both cases in an isolated wave.
INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-PROJECTION', 'atomic-successor-projection-regression', 1,
  '2026-09-03T03:00:00Z'
);
INSERT INTO build_control.program_versions (
  program_id, version, status, recorded_at
) VALUES (
  'PROGRAM-PROJECTION', 1, 'active', '2026-09-03T03:00:01Z'
);
INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES (
  'GATE-910', 'PROGRAM-PROJECTION', 0,
  'successor-projection-regression', '2026-09-03T03:00:02Z'
);
INSERT INTO build_control.gate_versions (
  gate_id, version, status, recorded_at
) VALUES (
  'GATE-910', 1, 'active', '2026-09-03T03:00:03Z'
);
INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-PROJECTION-001', 'PROGRAM-PROJECTION', 1,
  '2026-09-03T03:00:04Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-PROJECTION-001', 1, 'draft', false,
  '2026-09-03T03:00:05Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-301', 'GATE-910', 'WAVE-PROJECTION-001', 1,
    'fanin-predecessor-a', 10, 1,
    '2026-09-01T00:00:00Z', '2026-09-03T03:00:06Z'),
  ('CTRL-302', 'GATE-910', 'WAVE-PROJECTION-001', 1,
    'fanin-predecessor-b', 10, 2,
    '2026-09-01T00:00:00Z', '2026-09-03T03:00:07Z'),
  ('CTRL-303', 'GATE-910', 'WAVE-PROJECTION-001', 1,
    'fanin-successor', 10, 3,
    '2026-09-01T00:00:00Z', '2026-09-03T03:00:08Z'),
  ('CTRL-304', 'GATE-910', 'WAVE-PROJECTION-001', 1,
    'future-predecessor', 20, 4,
    '2026-09-01T00:00:00Z', '2026-09-03T03:00:09Z'),
  ('CTRL-305', 'GATE-910', 'WAVE-PROJECTION-001', 1,
    'future-successor', 20, 5,
    '2099-01-01T00:00:00Z', '2026-09-03T03:00:10Z');
INSERT INTO build_control.task_versions (
  task_id, version, status, recorded_at
) VALUES
  ('CTRL-301', 1, 'planned', '2026-09-03T03:00:11Z'),
  ('CTRL-302', 1, 'planned', '2026-09-03T03:00:12Z'),
  ('CTRL-303', 1, 'planned', '2026-09-03T03:00:13Z'),
  ('CTRL-304', 1, 'planned', '2026-09-03T03:00:14Z'),
  ('CTRL-305', 1, 'planned', '2026-09-03T03:00:15Z');
INSERT INTO build_control.task_dependencies (
  task_id, depends_on_task_id, created_at
) VALUES
  ('CTRL-303', 'CTRL-301', '2026-09-03T03:00:16Z'),
  ('CTRL-303', 'CTRL-302', '2026-09-03T03:00:17Z'),
  ('CTRL-305', 'CTRL-304', '2026-09-03T03:00:18Z');
INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES (
  'EXIT-PROJECTION-001', 'GATE-910', 1,
  'Atomic successor projection regression is covered', true,
  '2026-09-03T03:00:19Z'
);
INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES (
  'EXIT-PROJECTION-001', 'CTRL-303', '2026-09-03T03:00:20Z'
);
INSERT INTO build_control.task_versions (
  task_id, version, status, supersedes_version,
  supersession_reason, recorded_at
) VALUES
  ('CTRL-301', 2, 'verified_candidate', 1,
    'Fan-in predecessor A verified', '2026-09-03T03:00:21Z'),
  ('CTRL-302', 2, 'verified_candidate', 1,
    'Fan-in predecessor B verified', '2026-09-03T03:00:22Z'),
  ('CTRL-304', 2, 'verified_candidate', 1,
    'Future-gated predecessor verified', '2026-09-03T03:00:23Z');
INSERT INTO build_control.task_locks (
  lock_id, task_id, lock_key, acquired_at
) VALUES
  ('LOCK-CTRL-301-PROJECTION', 'CTRL-301',
    'projection:fanin:a', '2026-09-03T03:00:24Z'),
  ('LOCK-CTRL-302-PROJECTION', 'CTRL-302',
    'projection:fanin:b', '2026-09-03T03:00:25Z'),
  ('LOCK-CTRL-304-PROJECTION', 'CTRL-304',
    'projection:future', '2026-09-03T03:00:26Z');
SELECT (build_control.activate_wave('WAVE-PROJECTION-001', 1, 1)).status;

INSERT INTO build_control.record_identities (
  record_id, record_kind, created_by_owner_id, created_at
)
SELECT auth_id, 'authorization', 'OWNER-CTRL002-TEST',
  '2026-09-03T03:01:00Z'::timestamptz
FROM (VALUES
  ('TEST-AUTH-PROJECTION-A'),
  ('TEST-AUTH-PROJECTION-B'),
  ('TEST-AUTH-PROJECTION-FUTURE')
) AS authorization_fixture(auth_id);
INSERT INTO build_control.record_identities (
  record_id, record_kind, created_by_owner_id, created_at
)
SELECT state_id, 'current_state', 'OWNER-CTRL002-TEST',
  '2026-09-03T03:01:00Z'::timestamptz
FROM (VALUES
  ('CS-PROJECTION-A'),
  ('CS-PROJECTION-B'),
  ('CS-PROJECTION-FUTURE')
) AS state(state_id);

INSERT INTO build_control.record_versions (
  record_id, version, record_kind, owner_id, status,
  recorded_at, effective_at, payload
)
SELECT auth_id, 1, 'authorization', 'OWNER-CTRL002-TEST', 'active',
  '2026-09-03T03:01:01Z'::timestamptz,
  '2026-09-03T03:01:01Z'::timestamptz,
  jsonb_build_object(
    'issuer_owner_id', 'OWNER-CTRL002-TEST',
    'action_class', 'B',
    'systems', jsonb_build_array('Veroxa Build OS'),
    'environments', jsonb_build_array('disposable-test'),
    'allowed_actions', jsonb_build_array('close_task_pass_atomic'),
    'exclusions', jsonb_build_array('Product OS', 'production', 'merge'),
    'limits', jsonb_build_object('atomic_closeouts', 1),
    'conditions', jsonb_build_object(
      'task_id', task_id,
      'successor_task_id', successor_task_id,
      'wave_id', 'WAVE-PROJECTION-001',
      'control_epoch', '1'
    ),
    'valid_from', '2026-09-01T00:00:00Z',
    'expires_at', '2099-01-01T00:00:00Z',
    'rollback_plan', 'Rollback the complete projection transaction.'
  )
FROM (VALUES
  ('TEST-AUTH-PROJECTION-A', 'CTRL-301', 'CTRL-303'),
  ('TEST-AUTH-PROJECTION-B', 'CTRL-302', 'CTRL-303'),
  ('TEST-AUTH-PROJECTION-FUTURE', 'CTRL-304', 'CTRL-305')
) AS authorization_fixture(auth_id, task_id, successor_task_id);

INSERT INTO build_control.record_versions (
  record_id, version, record_kind, owner_id, status,
  recorded_at, effective_at, payload
)
SELECT state_id, 1, 'current_state', 'OWNER-CTRL002-TEST', 'verified',
  '2026-09-03T03:01:02Z'::timestamptz,
  '2026-09-03T03:01:02Z'::timestamptz,
  jsonb_build_object(
    'observed_at', '2026-09-03T03:01:02Z',
    'user_timezone', 'UTC',
    'observer_owner_id', 'OWNER-CTRL002-TEST',
    'observations', '[]'::jsonb,
    'unresolved_unknowns', '[]'::jsonb,
    'limitations', jsonb_build_array('Synthetic projection state only.')
  )
FROM (VALUES
  ('CS-PROJECTION-A'),
  ('CS-PROJECTION-B'),
  ('CS-PROJECTION-FUTURE')
) AS state(state_id);

RESET ROLE;
SELECT
  max(record_sha256) FILTER (
    WHERE record_id = 'TEST-AUTH-PROJECTION-A'
  ) AS projection_auth_a_sha,
  max(record_sha256) FILTER (
    WHERE record_id = 'TEST-AUTH-PROJECTION-B'
  ) AS projection_auth_b_sha,
  max(record_sha256) FILTER (
    WHERE record_id = 'TEST-AUTH-PROJECTION-FUTURE'
  ) AS projection_auth_future_sha,
  max(record_sha256) FILTER (
    WHERE record_id = 'CS-PROJECTION-A'
  ) AS projection_state_a_sha,
  max(record_sha256) FILTER (
    WHERE record_id = 'CS-PROJECTION-B'
  ) AS projection_state_b_sha,
  max(record_sha256) FILTER (
    WHERE record_id = 'CS-PROJECTION-FUTURE'
  ) AS projection_state_future_sha
FROM build_control.record_versions
\gset

SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_task_pass_authorization(
  'TEST-AUTH-PROJECTION-A', 1, '1.0.0', :'projection_auth_a_sha',
  'CTRL-301', 2, 'CTRL-303', 1, 'WAVE-PROJECTION-001', 1,
  'EVIDENCE-PROJECTION-A', repeat('a', 40), repeat('b', 40),
  301, 3011, 'projection-verifier-a', 'PASS', 30101, repeat('c', 64),
  'CS-PROJECTION-A', 1, '1.0.0', :'projection_state_a_sha'
);
SELECT build_control.admit_task_pass_authorization(
  'TEST-AUTH-PROJECTION-B', 1, '1.0.0', :'projection_auth_b_sha',
  'CTRL-302', 2, 'CTRL-303', 1, 'WAVE-PROJECTION-001', 1,
  'EVIDENCE-PROJECTION-B', repeat('d', 40), repeat('e', 40),
  302, 3021, 'projection-verifier-b', 'PASS', 30201, repeat('f', 64),
  'CS-PROJECTION-B', 1, '1.0.0', :'projection_state_b_sha'
);
SELECT build_control.admit_task_pass_authorization(
  'TEST-AUTH-PROJECTION-FUTURE', 1, '1.0.0',
  :'projection_auth_future_sha',
  'CTRL-304', 2, 'CTRL-305', 1, 'WAVE-PROJECTION-001', 1,
  'EVIDENCE-PROJECTION-FUTURE', repeat('1', 40), repeat('2', 40),
  304, 3041, 'projection-verifier-future', 'PASS', 30401, repeat('3', 64),
  'CS-PROJECTION-FUTURE', 1, '1.0.0', :'projection_state_future_sha'
);
RESET ROLE;
SET ROLE veroxa_build_owner;

CREATE TEMP TABLE projection_fanin_a_event AS
SELECT build_control.close_task_pass_atomic(
  'CTRL-301', 2, 'CTRL-303', 1, 'WAVE-PROJECTION-001', 1,
  'TEST-AUTH-PROJECTION-A', 1, '1.0.0', :'projection_auth_a_sha',
  'EVIDENCE-PROJECTION-A', repeat('a', 40), repeat('b', 40),
  301, 3011, 'projection-verifier-a', 30101, repeat('c', 64),
  'CS-PROJECTION-A', 1, '1.0.0', :'projection_state_a_sha'
) AS event_id;
SELECT pg_temp.assert_true(
  build_control.task_pass_bundle_is_complete('CTRL-301', 3)
  AND NOT (SELECT successor_eligible_at_closeout
           FROM build_control.task_pass_closeouts
           WHERE task_id = 'CTRL-301')
  AND NOT (SELECT successor_eligible_at_closeout
           FROM build_control.task_transition_events
           WHERE task_id = 'CTRL-301')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.project_eligible_set(
      'WAVE-PROJECTION-001', 1
    ) WHERE task_id = 'CTRL-303'
  ),
  'first fan-in predecessor PASS must commit a complete false successor projection'
);

CREATE TEMP TABLE projection_fanin_b_event AS
SELECT build_control.close_task_pass_atomic(
  'CTRL-302', 2, 'CTRL-303', 1, 'WAVE-PROJECTION-001', 1,
  'TEST-AUTH-PROJECTION-B', 1, '1.0.0', :'projection_auth_b_sha',
  'EVIDENCE-PROJECTION-B', repeat('d', 40), repeat('e', 40),
  302, 3021, 'projection-verifier-b', 30201, repeat('f', 64),
  'CS-PROJECTION-B', 1, '1.0.0', :'projection_state_b_sha'
) AS event_id;
SELECT pg_temp.assert_true(
  build_control.task_pass_bundle_is_complete('CTRL-302', 3)
  AND (SELECT successor_eligible_at_closeout
       FROM build_control.task_pass_closeouts
       WHERE task_id = 'CTRL-302')
  AND (SELECT successor_eligible_at_closeout
       FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-302')
  AND EXISTS (
    SELECT 1 FROM build_control.project_eligible_set(
      'WAVE-PROJECTION-001', 1
    ) WHERE task_id = 'CTRL-303' AND task_version = 1
  ),
  'final fan-in predecessor PASS must commit a complete true successor projection'
);

SELECT pg_temp.assert_true(
  build_control.close_task_pass_atomic(
    'CTRL-301', 2, 'CTRL-303', 1, 'WAVE-PROJECTION-001', 1,
    'TEST-AUTH-PROJECTION-A', 1, '1.0.0', :'projection_auth_a_sha',
    'EVIDENCE-PROJECTION-A', repeat('a', 40), repeat('b', 40),
    301, 3011, 'projection-verifier-a', 30101, repeat('c', 64),
    'CS-PROJECTION-A', 1, '1.0.0', :'projection_state_a_sha'
  ) = (SELECT event_id FROM projection_fanin_a_event)
  AND NOT (SELECT successor_eligible_at_closeout
           FROM build_control.task_pass_closeouts
           WHERE task_id = 'CTRL-301')
  AND (SELECT count(*) FROM build_control.task_transition_events
       WHERE task_id = 'CTRL-301') = 1,
  'first fan-in replay after the second PASS must remain idempotent and historically false'
);

CREATE TEMP TABLE projection_future_event AS
SELECT build_control.close_task_pass_atomic(
  'CTRL-304', 2, 'CTRL-305', 1, 'WAVE-PROJECTION-001', 1,
  'TEST-AUTH-PROJECTION-FUTURE', 1, '1.0.0',
  :'projection_auth_future_sha',
  'EVIDENCE-PROJECTION-FUTURE', repeat('1', 40), repeat('2', 40),
  304, 3041, 'projection-verifier-future', 30401, repeat('3', 64),
  'CS-PROJECTION-FUTURE', 1, '1.0.0', :'projection_state_future_sha'
) AS event_id;
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.assert_true(
  build_control.task_pass_bundle_is_complete('CTRL-304', 3)
  AND NOT (SELECT successor_eligible_at_closeout
           FROM build_control.task_pass_closeouts
           WHERE task_id = 'CTRL-304')
  AND NOT (SELECT successor_eligible_at_closeout
           FROM build_control.task_transition_events
           WHERE task_id = 'CTRL-304')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.project_eligible_set(
      'WAVE-PROJECTION-001', 1
    ) WHERE task_id = 'CTRL-305'
  )
  AND (SELECT count(*) FROM build_control.task_outbox_events
       WHERE closeout_id = (
         SELECT closeout_id FROM build_control.task_pass_closeouts
         WHERE task_id = 'CTRL-304'
       )) = 1,
  'future eligible_after must preserve predecessor PASS with a false projection'
);
SELECT pg_temp.assert_true(
  (SELECT bool_and(event_type = 'build.task.passed.successor_projection')
   FROM build_control.task_transition_events
   WHERE task_id IN ('CTRL-301', 'CTRL-302', 'CTRL-304'))
  AND (SELECT bool_and(topic = 'build_control.task.passed.successor_projection.v1')
       FROM build_control.task_outbox_events
       WHERE closeout_id IN (
         SELECT closeout_id FROM build_control.task_pass_closeouts
         WHERE task_id IN ('CTRL-301', 'CTRL-302', 'CTRL-304')
       )),
  'fan-in and future closeouts must emit neutral projection events and outbox rows'
);

SELECT pg_temp.expect_failure($sql$
  SELECT build_control.successor_is_eligible_at(
    'CTRL-303', 1, 'WAVE-PROJECTION-001', 1, clock_timestamp(), NULL
  )
$sql$, 'permission denied.*successor_is_eligible_at');

RESET ROLE;

DO $acl$
DECLARE
  exposed_role text;
BEGIN
  FOREACH exposed_role IN ARRAY ARRAY[
    'veroxa_build_reader', 'veroxa_build_writer',
    'veroxa_build_identity_admin',
    'anon', 'authenticated', 'service_role'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = exposed_role) THEN
      IF has_function_privilege(
        exposed_role,
        'build_control.close_task_pass_atomic(text,integer,text,integer,text,bigint,text,integer,text,text,text,text,text,bigint,bigint,text,bigint,text,text,integer,text,text)',
        'EXECUTE'
      ) OR has_function_privilege(
        exposed_role,
        'build_control.successor_is_eligible_at(text,integer,text,bigint,timestamp with time zone,text)',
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
