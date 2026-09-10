\set ON_ERROR_STOP on
\set VERBOSITY verbose

-- CTRL-003 proof-map identifiers, each bound below to executable assertions or
-- a paired fixed-session race file:
-- database_time_expiry_equality; application_clock_spoof_resistance;
-- heartbeat_before_expiry; heartbeat_at_expiry; heartbeat_after_expiry;
-- monotonic_fence_release_reacquire; monotonic_fence_expiry_reacquire;
-- crash_before_boundary; crash_after_boundary; orphan_lease_reconciliation;
-- drain_before_boundary; drain_during_boundary; fence_before_boundary;
-- fence_during_boundary; pause_heartbeat_expiry_takeover;
-- resume_stale_baseline; resume_stale_authorization; resume_revocation;
-- resume_stale_dependency; resume_stale_task_head;
-- resume_stale_compatibility; resume_stale_budget;
-- resume_ambiguous_effect; malformed_lock; duplicate_lock; alias_collision;
-- incomplete_lock; hierarchical_overlap; valid_idempotent_replay;
-- contradictory_replay; rollback_without_residue; direct_owner_forgery;
-- supporting_row_forgery.

BEGIN;

CREATE FUNCTION pg_temp.assert_true(condition boolean, message text)
RETURNS void LANGUAGE plpgsql AS $function$
BEGIN
  IF condition IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'assertion failed: %', message USING ERRCODE = 'P0001';
  END IF;
END;
$function$;

CREATE FUNCTION pg_temp.expect_failure(statement text, expected_pattern text)
RETURNS void LANGUAGE plpgsql AS $function$
DECLARE
  observed_message text;
  observed_state text;
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS
      observed_message = MESSAGE_TEXT,
      observed_state = RETURNED_SQLSTATE;
    IF (observed_state || ':' || observed_message) !~* expected_pattern THEN
      RAISE EXCEPTION 'unexpected failure [%] %, expected /%/',
        observed_state, observed_message, expected_pattern;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'statement unexpectedly succeeded; expected /%/', expected_pattern;
END;
$function$;

SELECT pg_temp.assert_true(
  (SELECT status = 'superseded' AND frozen AND version = 3
   FROM build_control.wave_heads WHERE wave_id = 'WAVE-G1-001')
  AND (SELECT control_epoch = 1 FROM build_control.wave_identities
       WHERE wave_id = 'WAVE-G1-001')
  AND NOT EXISTS (
    SELECT 1 FROM build_control.coordinator_wave_policies
    WHERE wave_id = 'WAVE-G1-001'
  ),
  'real WAVE-G1-001 and control_epoch 1 must remain frozen and unmodified'
);

SELECT pg_temp.assert_true(
  build_control.canonical_lock_set(ARRAY[
    ' FILE:synthetic//alpha/./item ', 'TASK:CTRL-810'
  ]) = ARRAY['file:synthetic/alpha/item', 'task:ctrl-810'],
  'canonical lock identities must normalize deterministically'
);
SELECT pg_temp.expect_failure(
  $$SELECT build_control.canonical_lock_set(ARRAY[]::text[])$$,
  '22023:.*incomplete'
);
SELECT pg_temp.expect_failure(
  $$SELECT build_control.canonical_lock_set(ARRAY['file:ok', 'FILE:ok'])$$,
  '23505:.*alias-colliding'
);
SELECT pg_temp.expect_failure(
  $$SELECT build_control.canonical_lock_set(ARRAY['file:../escape'])$$,
  '22023:.*malformed'
);
SELECT pg_temp.expect_failure(
  $$SELECT build_control.canonical_lock_set(ARRAY['file:a', 'file:a/b'])$$,
  '23P01:.*hierarchical-overlap'
);
SELECT pg_temp.assert_true(
  NOT build_control.coordinator_lease_live_at(
    '2026-09-03T12:00:00Z', '2026-09-03T12:00:00Z'
  )
  AND build_control.coordinator_lease_live_at(
    '2026-09-03T12:00:00Z', '2026-09-03T11:59:59.999999Z'
  )
  AND NOT build_control.coordinator_lease_live_at(
    '2026-09-03T12:00:00Z', '2026-09-03T12:00:00.000001Z'
  ),
  'database_now >= expires_at must be expired, including equality'
);

SET ROLE veroxa_build_owner;
INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-COORD-A', 'synthetic-ctrl003-parallel-proof', 1,
  '2026-09-03T06:00:00Z'
);
INSERT INTO build_control.program_versions (
  program_id, version, status, recorded_at
) VALUES ('PROGRAM-COORD-A', 1, 'active', '2026-09-03T06:00:01Z');
INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES (
  'GATE-810', 'PROGRAM-COORD-A', 1, 'synthetic-coordinator-safety',
  '2026-09-03T06:00:02Z'
);
INSERT INTO build_control.gate_versions (
  gate_id, version, status, recorded_at
) VALUES ('GATE-810', 1, 'active', '2026-09-03T06:00:03Z');
INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-COORD-A-001', 'PROGRAM-COORD-A', 1, '2026-09-03T06:00:04Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-COORD-A-001', 1, 'draft', false, '2026-09-03T06:00:05Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-810', 'GATE-810', 'WAVE-COORD-A-001', 1, 'leader',
    1, 1, '2026-09-03T06:00:00Z', '2026-09-03T06:00:10Z'),
  ('CTRL-811', 'GATE-810', 'WAVE-COORD-A-001', 1, 'disjoint-a',
    2, 2, '2026-09-03T06:00:00Z', '2026-09-03T06:00:11Z'),
  ('CTRL-812', 'GATE-810', 'WAVE-COORD-A-001', 1, 'disjoint-b',
    3, 3, '2026-09-03T06:00:00Z', '2026-09-03T06:00:12Z'),
  ('CTRL-813', 'GATE-810', 'WAVE-COORD-A-001', 1, 'overlap',
    4, 4, '2026-09-03T06:00:00Z', '2026-09-03T06:00:13Z'),
  ('CTRL-814', 'GATE-810', 'WAVE-COORD-A-001', 1, 'serialized-migration',
    5, 5, '2026-09-03T06:00:00Z', '2026-09-03T06:00:14Z'),
  ('CTRL-815', 'GATE-810', 'WAVE-COORD-A-001', 1, 'serialized-contender',
    6, 6, '2026-09-03T06:00:00Z', '2026-09-03T06:00:15Z');
INSERT INTO build_control.task_versions (task_id, version, status, recorded_at)
VALUES
  ('CTRL-810', 1, 'planned', '2026-09-03T06:01:00Z'),
  ('CTRL-811', 1, 'planned', '2026-09-03T06:01:01Z'),
  ('CTRL-812', 1, 'planned', '2026-09-03T06:01:02Z'),
  ('CTRL-813', 1, 'planned', '2026-09-03T06:01:03Z'),
  ('CTRL-814', 1, 'planned', '2026-09-03T06:01:04Z'),
  ('CTRL-815', 1, 'planned', '2026-09-03T06:01:05Z');
INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES (
  'EXIT-COORD-A', 'GATE-810', 1, 'Synthetic CTRL-003 concurrency proof',
  true, '2026-09-03T06:02:00Z'
);
INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES ('EXIT-COORD-A', 'CTRL-810', '2026-09-03T06:02:01Z');
SELECT (build_control.activate_wave('WAVE-COORD-A-001', 1, 1)).status;
RESET ROLE;

SELECT encode(sha256(convert_to('[]', 'UTF8')), 'hex') AS empty_dependency_sha \gset
SELECT repeat('1', 40) AS source_commit,
       repeat('2', 40) AS source_tree,
       repeat('3', 64) AS baseline_sha,
       repeat('4', 64) AS compatibility_sha \gset

SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_wave_policy(
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 3,
  :'source_commit', :'source_tree', :'baseline_sha', :'compatibility_sha'
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-810', 'TEST-AUTH-COORD-A', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-810', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-810', 'file:synthetic/alpha'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-811', 'TEST-AUTH-COORD-B', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-811', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-811', 'file:synthetic/bravo'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-812', 'TEST-AUTH-COORD-C', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-812', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-812', 'file:synthetic/charlie'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-813', 'TEST-AUTH-COORD-D', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-813', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-813', 'file:synthetic/alpha/child'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-814', 'TEST-AUTH-COORD-G', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-814', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-814', 'migration:build-control/003'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-815', 'TEST-AUTH-COORD-H', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-815', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-815', 'file:synthetic/hotel'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
RESET ROLE;

\ir ctrl003_completion_nulls.sql

-- Independent normalization, same-set collision and public-overlap controls.
SELECT pg_temp.assert_true(
  build_control.canonical_lock_set(ARRAY['file:synthetic/././././bravo']) = ARRAY['file:synthetic/bravo']
  AND build_control.canonical_lock_set(build_control.canonical_lock_set(ARRAY['file:./synthetic//././././bravo/./'])) = ARRAY['file:synthetic/bravo'],
  'consecutive current-directory segments normalize completely and idempotently');
SELECT pg_temp.expect_failure($sql$SELECT build_control.canonical_lock_set(ARRAY['file:synthetic/bravo','file:synthetic/././././bravo'])$sql$, '23505:.*alias');
SELECT pg_temp.assert_true(build_control.lock_sets_overlap(ARRAY['file:synthetic/././bravo'],ARRAY['file:synthetic/bravo']), 'repeated-dot public overlap');
SELECT pg_temp.assert_true(build_control.lock_sets_overlap(ARRAY['file:synthetic/././bravo'],ARRAY['file:synthetic/bravo/child']), 'repeated-dot hierarchical overlap');
SELECT pg_temp.assert_true(NOT build_control.lock_sets_overlap(ARRAY['file:synthetic/././bravo'],ARRAY['file:synthetic/charlie']), 'distinct normalized paths remain disjoint');

SELECT pg_temp.assert_true(build_control.canonical_lock_set(ARRAY['file:a_/']) = ARRAY['file:a_'], 'trailing-slash alias normalizes');
SELECT pg_temp.expect_failure($sql$SELECT build_control.canonical_lock_set(ARRAY['file:a_/','file:a_'])$sql$, '23505:.*alias');
SELECT pg_temp.assert_true(NOT build_control.lock_sets_overlap(ARRAY['file:a_'],ARRAY['file:ab/child']), 'underscore is literal in hierarchy');
SELECT pg_temp.assert_true(build_control.lock_sets_overlap(ARRAY['file:a_'],ARRAY['file:a_/child']), 'literal hierarchy still overlaps');

SELECT build_control.lock_set_sha256(
  ARRAY['task:ctrl-810', 'file:synthetic/alpha']
) AS leader_lock_sha,
build_control.lock_set_sha256(
  ARRAY['task:ctrl-811', 'file:synthetic/bravo']
) AS child_a_lock_sha,
build_control.lock_set_sha256(
  ARRAY['task:ctrl-812', 'file:synthetic/charlie']
) AS child_b_lock_sha \gset

SET ROLE veroxa_build_owner;
SAVEPOINT crash_before_acquisition;
SELECT (build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-810', 'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1,
  'CTRL-810', 1, 'ATTEMPT-CTRL-810-ROLLBACK', 'COORDINATOR-TEST-A', 1,
  'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-810', 'file:synthetic/alpha'], 120,
  'coord-acquire:leader-a-rollback', repeat('0',64)
)).lease_id;
ROLLBACK TO SAVEPOINT crash_before_acquisition;
SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM build_control.coordinator_leases
    WHERE acquisition_idempotency_key = 'coord-acquire:leader-a-rollback'
  ) AND NOT EXISTS (
    SELECT 1 FROM build_control.coordinator_lease_events
    WHERE request_sha256 = repeat('0',64)
  ),
  'crash during acquisition must leave no committed lease, lock, or event residue'
);
SELECT acquired.lease_id AS leader_lease_id,
       acquired.fence_token AS leader_fence
FROM build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-810', 'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1,
  'CTRL-810', 1, 'ATTEMPT-CTRL-810-A', 'COORDINATOR-TEST-A', 1,
  'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-810', 'file:synthetic/alpha'], 120,
  'coord-acquire:leader-a-1', repeat('a', 64)
) AS acquired \gset

SELECT pg_temp.assert_true(
  (SELECT lease_id FROM build_control.acquire_coordinator_leader(
    'COORD-ADMISSION-CTRL-810', 'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1,
    'CTRL-810', 1, 'ATTEMPT-CTRL-810-A', 'COORDINATOR-TEST-A', 1,
    'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-810', 'file:synthetic/alpha'], 120,
    'coord-acquire:leader-a-1', repeat('a', 64)
  )) = :'leader_lease_id',
  'identical leader acquisition must be idempotent'
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.acquire_coordinator_leader(
    'COORD-ADMISSION-CTRL-810', 'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1,
    'CTRL-810', 1, 'ATTEMPT-CTRL-810-A', 'COORDINATOR-TEST-A', 1,
    'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-810','file:synthetic/alpha'],
    120, 'coord-acquire:leader-a-1', repeat('b',64))
$sql$), '23514:.*contradictory');

SELECT pg_temp.expect_failure($sql$SELECT build_control.acquire_coordinator_leader('COORD-ADMISSION-CTRL-810','PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-810',1,'ATTEMPT-CTRL-810-A','COORDINATOR-TEST-A',1,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-810','file:synthetic/alpha'],121,'coord-acquire:leader-a-1',repeat('a',64))$sql$, '23514:.*contradictory');

SAVEPOINT completion_leader_revocation;
RESET ROLE; SET ROLE veroxa_build_identity_admin; SELECT build_control.revoke_coordinator_authority('TEST-AUTH-COORD-A',1,'CTRL-810',repeat('c',64)); SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-811',%L,'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-811',1,'ATTEMPT-CTRL-811-A','COORDINATOR-TEST-A',1,%s,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-811','file:synthetic/bravo'],120,'coord-acquire:completion-child-blocked',repeat('b',64))$sql$, :'leader_lease_id', :leader_fence), '55000:.*authorization');
ROLLBACK TO SAVEPOINT completion_leader_revocation;

SAVEPOINT completion_leader_task_head;
INSERT INTO build_control.task_versions(task_id,version,status,supersedes_version,supersession_reason,recorded_at) VALUES('CTRL-810',2,'implementing',1,'completion leader head denial',clock_timestamp());
SELECT pg_temp.expect_failure(format($sql$SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-811',%L,'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-811',1,'ATTEMPT-CTRL-811-A','COORDINATOR-TEST-A',1,%s,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-811','file:synthetic/bravo'],120,'coord-acquire:completion-child-blocked',repeat('b',64))$sql$, :'leader_lease_id', :leader_fence), '55000:.*task head');
ROLLBACK TO SAVEPOINT completion_leader_task_head;

SAVEPOINT completion_wave_state;
INSERT INTO build_control.wave_versions(wave_id,version,status,frozen,supersedes_version,supersession_reason,recorded_at) VALUES('WAVE-COORD-A-001',3,'completed',true,2,'completion wave denial',clock_timestamp());
SELECT pg_temp.expect_failure(format($sql$SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-811',%L,'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-811',1,'ATTEMPT-CTRL-811-A','COORDINATOR-TEST-A',1,%s,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-811','file:synthetic/bravo'],120,'coord-acquire:completion-child-blocked',repeat('b',64))$sql$, :'leader_lease_id', :leader_fence), '55000:.*wave');
ROLLBACK TO SAVEPOINT completion_wave_state;

SAVEPOINT completion_acquisition_stale_dependency;
RESET ROLE;
ALTER TABLE build_control.task_dependencies DISABLE TRIGGER USER;
INSERT INTO build_control.task_dependencies(task_id,depends_on_task_id,created_at) VALUES('CTRL-811','CTRL-815',clock_timestamp());
ALTER TABLE build_control.task_dependencies ENABLE TRIGGER USER;
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-811',%L,'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-811',1,'ATTEMPT-CTRL-811-A','COORDINATOR-TEST-A',1,%s,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-811','file:synthetic/bravo'],120,'coord-acquire:completion-child-dep',repeat('b',64))$sql$, :'leader_lease_id', :leader_fence),'55000:.*dependency');
ROLLBACK TO SAVEPOINT completion_acquisition_stale_dependency;

SELECT pg_temp.expect_failure(format($sql$SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-810',%L,'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-810',1,'ATTEMPT-CTRL-810-A','COORDINATOR-TEST-A',1,%s,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-810','file:synthetic/alpha'],120,'coord-acquire:leader-a-1',repeat('a',64))$sql$, :'leader_lease_id', :leader_fence),'23514:.*contradictory');

SELECT acquired.lease_id AS child_a_lease_id,
       acquired.fence_token AS child_a_fence
FROM build_control.acquire_coordinator_task_lease(
  'COORD-ADMISSION-CTRL-811', :'leader_lease_id',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-811', 1,
  'ATTEMPT-CTRL-811-A', 'COORDINATOR-TEST-A', 1, :leader_fence,
  'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-811', 'file:synthetic/bravo'], 120,
  'coord-acquire:child-a-1', repeat('b', 64)
) AS acquired \gset
SELECT pg_temp.assert_true(
  :child_a_fence > :leader_fence,
  'plpgsql_claim_alias_collision: qualified lock serialization must permit valid task lease acquisition'
);
SELECT pg_temp.assert_true(
  (SELECT lease_id FROM build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-CTRL-811', :'leader_lease_id',
    'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-811', 1,
    'ATTEMPT-CTRL-811-A', 'COORDINATOR-TEST-A', 1, :leader_fence,
    'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-811','file:synthetic/bravo'], 120,
    'coord-acquire:child-a-1', repeat('b',64)
  )) = :'child_a_lease_id',
  'identical task-lease acquisition must be idempotent'
);
SAVEPOINT completion_parent_revoke_mutation;
RESET ROLE; SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority('TEST-AUTH-COORD-A',1,'CTRL-810',repeat('c',64));
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$SELECT build_control.heartbeat_coordinator_lease(%L,'CTRL-811','ATTEMPT-CTRL-811-A',1,%s,%s,'TEST-AUTH-COORD-B',1,'A_COORDINATOR_MUTATION',%L,120,'coord-event:completion-revoked-parent',repeat('c',64))$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence, :'child_a_lock_sha'),'55000:.*authorization');
ROLLBACK TO SAVEPOINT completion_parent_revoke_mutation;

SELECT pg_temp.expect_failure(format($sql$SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-811',%L,'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-811',1,'ATTEMPT-CTRL-811-A','COORDINATOR-TEST-A',1,%s,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-811','file:synthetic/bravo'],121,'coord-acquire:child-a-1',repeat('b',64))$sql$, :'leader_lease_id', :leader_fence),'23514:.*contradictory');

-- A live first child holds bravo. Budget 3 permits another child only if disjoint.
SAVEPOINT completion_repeated_dot_child_overlap;
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-812-DOTS','TEST-AUTH-COORD-C',2,'1.0.1',
  'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-812',1,'A_COORDINATOR_MUTATION',
  :'source_commit',:'source_tree',:'baseline_sha',:'empty_dependency_sha',:'compatibility_sha',
  ARRAY['task:ctrl-812','file:synthetic/././././bravo'],
  clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',120);
SET ROLE veroxa_build_owner;
SELECT encode(sha256(convert_to(jsonb_build_object('leases',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id) FROM build_control.coordinator_leases x),'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM build_control.coordinator_lease_events x),'locks',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id,lock_identity) FROM build_control.coordinator_lock_claims x))::text,'UTF8')),'hex') AS completion_alias_before \gset
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.acquire_coordinator_task_lease('COORD-ADMISSION-CTRL-812-DOTS',%L,
    'PROGRAM-COORD-A','WAVE-COORD-A-001',1,'CTRL-812',1,'ATTEMPT-CTRL-812-A','COORDINATOR-TEST-A',1,%s,
    'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-812','file:synthetic/././././bravo'],120,
    'coord-acquire:completion-repeated-dot-child',repeat('b',64))
$sql$, :'leader_lease_id', :leader_fence),'23P01:.*overlap');
SELECT pg_temp.assert_true(encode(sha256(convert_to(jsonb_build_object('leases',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id) FROM build_control.coordinator_leases x),'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM build_control.coordinator_lease_events x),'locks',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id,lock_identity) FROM build_control.coordinator_lock_claims x))::text,'UTF8')),'hex')=:'completion_alias_before',
  'rejected alias acquisition adds no persisted lease, lock, event, fence, generation, budget or expiry change');
ROLLBACK TO SAVEPOINT completion_repeated_dot_child_overlap;

SELECT acquired.lease_id AS child_b_lease_id,
       acquired.fence_token AS child_b_fence
FROM build_control.acquire_coordinator_task_lease(
  'COORD-ADMISSION-CTRL-812', :'leader_lease_id',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-812', 1,
  'ATTEMPT-CTRL-812-A', 'COORDINATOR-TEST-A', 1, :leader_fence,
  'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-812', 'file:synthetic/charlie'], 120,
  'coord-acquire:child-b-1', repeat('c', 64)
) AS acquired \gset
SELECT pg_temp.assert_true(
  :child_a_fence > :leader_fence AND :child_b_fence > :child_a_fence
  AND (SELECT count(*) FROM build_control.coordinator_runtime_state
       WHERE program_id = 'PROGRAM-COORD-A' AND runtime_generation = 1
         AND live) = 3,
  'explicit synthetic budget >=2 must allow only disjoint concurrent lock sets'
);
\ir ctrl003_completion_view_roles.sql
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-CTRL-813', %L,
    'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-813', 1,
    'ATTEMPT-CTRL-813-A', 'COORDINATOR-TEST-A', 1, %s,
    'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-813','file:synthetic/alpha/child'], 120,
    'coord-acquire:overlap-a-1', repeat('d',64))
$sql$, :'leader_lease_id', :leader_fence), '(23P01:.*overlap|54000:.*budget)');

SAVEPOINT crash_during_heartbeat;
SELECT build_control.heartbeat_coordinator_lease(
  :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
  :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
  'A_COORDINATOR_MUTATION', :'child_a_lock_sha', 120,
  'coord-event:heartbeat-child-a-rollback', repeat('0', 64)
);
ROLLBACK TO SAVEPOINT crash_during_heartbeat;
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.coordinator_lease_events
    WHERE idempotency_key = 'coord-event:heartbeat-child-a-rollback'),
  'crash during heartbeat must leave no committed event residue'
);
SELECT build_control.heartbeat_coordinator_lease(
  :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
  :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
  'A_COORDINATOR_MUTATION', :'child_a_lock_sha', 120,
  'coord-event:heartbeat-child-a', repeat('e', 64)
) AS heartbeat_event \gset
SELECT pg_temp.assert_true(
  build_control.heartbeat_coordinator_lease(
    :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
    :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
    'A_COORDINATOR_MUTATION', :'child_a_lock_sha', 120,
    'coord-event:heartbeat-child-a', repeat('e', 64)
  ) = :'heartbeat_event',
  'identical heartbeat must be idempotent'
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L, 120,
    'coord-event:heartbeat-child-a', repeat('e',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence + 1,
  :'child_a_lock_sha'), '23514:.*contradictory');
SELECT pg_temp.assert_true(
  (SELECT event.expires_at <= admission.expires_at
     AND event.expires_at <= leader_head.expires_at
   FROM build_control.coordinator_lease_events AS event
   JOIN build_control.coordinator_leases AS lease USING (lease_id)
   JOIN build_control.coordinator_authority_admissions AS admission
     USING (admission_id)
   JOIN build_control.coordinator_lease_heads AS leader_head
     ON leader_head.lease_id = lease.leader_lease_id
   WHERE event.event_id = :'heartbeat_event'),
  'heartbeat expiry must not exceed authorization or authoritative leader expiry'
);
SAVEPOINT heartbeat_revocation_denial;
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority(
  'TEST-AUTH-COORD-B', 1, 'CTRL-811', repeat('0',64)
);
RESET ROLE;
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L, 120,
    'coord-event:heartbeat-revoked', repeat('0',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '55000:.*authorization');
ROLLBACK TO SAVEPOINT heartbeat_revocation_denial;
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L, 120,
    'coord-event:heartbeat-child-a', repeat('f',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '23514:.*contradictory');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L, 120,
    'coord-event:wrong-fence', repeat('1',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence + 1,
  :'child_a_lock_sha'), '55000:.*wrong-fence');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-812', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-WRONG-TASK', repeat('1',64), 1, false,
    'coord-event:wrong-task', repeat('2',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '55000:.*wrong-task');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-WRONG-001', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-WRONG-ATTEMPT', repeat('3',64), 1, false,
    'coord-event:wrong-attempt', repeat('4',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '55000:.*wrong');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 2, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-WRONG-GENERATION', repeat('5',64), 1, false,
    'coord-event:wrong-generation', repeat('6',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '55000:.*wrong-generation');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 2, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-WRONG-AUTH', repeat('7',64), 1, false,
    'coord-event:wrong-auth', repeat('8',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '55000:.*wrong');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-CTRL-811', %L, 'PROGRAM-COORD-A', 'WAVE-G1-001', 1,
    'CTRL-811', 1, 'ATTEMPT-WRONG-WAVE-001', 'COORDINATOR-TEST-A', 1, %s,
    'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-811','file:synthetic/bravo'],
    120, 'coord-acquire:wrong-wave', repeat('9',64))
$sql$, :'leader_lease_id', :leader_fence), '55000:.*(admission|mismatch)');

RESET ROLE;
SET ROLE veroxa_build_writer;
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-WRONG-OWNER', repeat('a',64), 1, false,
    'coord-event:wrong-owner', repeat('b',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '42501:.*permission denied');
RESET ROLE;
SET ROLE veroxa_build_owner;

SAVEPOINT crash_before_checkpoint;
SELECT build_control.checkpoint_coordinator_lease(
  :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
  :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
  'A_COORDINATOR_MUTATION', :'child_a_lock_sha',
  'BOUNDARY-BEFORE-WRITE', repeat('5', 64), 8, false,
  'coord-event:checkpoint-rollback', repeat('6', 64)
);
ROLLBACK TO SAVEPOINT crash_before_checkpoint;
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.coordinator_lease_events
    WHERE idempotency_key = 'coord-event:checkpoint-rollback'),
  'crash before checkpoint commit must leave no residue'
);
SELECT build_control.checkpoint_coordinator_lease(
  :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
  :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
  'A_COORDINATOR_MUTATION', :'child_a_lock_sha',
  'BOUNDARY-AFTER-WRITE', repeat('7', 64), 7, false,
  'coord-event:checkpoint-commit', repeat('8', 64)
) AS checkpoint_event \gset
SELECT pg_temp.assert_true(
  build_control.checkpoint_coordinator_lease(
    :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
    :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
    'A_COORDINATOR_MUTATION', :'child_a_lock_sha',
    'BOUNDARY-AFTER-WRITE', repeat('7', 64), 7, false,
    'coord-event:checkpoint-commit', repeat('8', 64)
  ) = :'checkpoint_event',
  'committed checkpoint replay must be idempotent'
);

-- R1 baseline-portable regression: only original public API and original fixture.
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-AFTER-WRITE', repeat('7',64), 6, false,
    'coord-event:checkpoint-commit', repeat('8',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '23514:.*contradictory');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1, %s, %s,
    'TEST-AUTH-COORD-B', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-AFTER-WRITE', repeat('6',64), 7, false,
    'coord-event:checkpoint-commit', repeat('8',64))
$sql$, :'child_a_lease_id', :leader_fence, :child_a_fence,
  :'child_a_lock_sha'), '23514:.*contradictory');


SAVEPOINT crash_during_release;
SELECT build_control.release_coordinator_lease(
  :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
  :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
  'A_COORDINATOR_MUTATION', :'child_a_lock_sha',
  'coord-event:release-child-a-rollback', repeat('0',64)
);
ROLLBACK TO SAVEPOINT crash_during_release;
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.coordinator_lease_events
    WHERE idempotency_key = 'coord-event:release-child-a-rollback')
  AND (SELECT event_kind <> 'released'
       FROM build_control.coordinator_lease_heads
       WHERE lease_id = :'child_a_lease_id'),
  'crash during release must preserve the prior live lease head'
);
SELECT build_control.release_coordinator_lease(
  :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
  :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
  'A_COORDINATOR_MUTATION', :'child_a_lock_sha',
  'coord-event:release-child-a', repeat('9', 64)
) AS release_child_a_event \gset
SELECT pg_temp.assert_true(
  build_control.release_coordinator_lease(
    :'child_a_lease_id', 'CTRL-811', 'ATTEMPT-CTRL-811-A', 1,
    :leader_fence, :child_a_fence, 'TEST-AUTH-COORD-B', 1,
    'A_COORDINATOR_MUTATION', :'child_a_lock_sha',
    'coord-event:release-child-a', repeat('9',64)
  ) = :'release_child_a_event',
  'identical release must be idempotent'
);
SELECT build_control.release_coordinator_lease(
  :'child_b_lease_id', 'CTRL-812', 'ATTEMPT-CTRL-812-A', 1,
  :leader_fence, :child_b_fence, 'TEST-AUTH-COORD-C', 1,
  'A_COORDINATOR_MUTATION', :'child_b_lock_sha',
  'coord-event:release-child-b', repeat('a', 64)
);

SELECT build_control.lock_set_sha256(
  ARRAY['task:ctrl-814','migration:build-control/003']
) AS migration_lock_sha \gset
SELECT acquired.lease_id AS migration_lease_id,
       acquired.fence_token AS migration_fence
FROM build_control.acquire_coordinator_task_lease(
  'COORD-ADMISSION-CTRL-814', :'leader_lease_id',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-814', 1,
  'ATTEMPT-CTRL-814-A', 'COORDINATOR-TEST-A', 1, :leader_fence,
  'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-814','migration:build-control/003'], 120,
  'coord-acquire:migration-serialized', repeat('a',64)
) AS acquired \gset
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-CTRL-815', %L,
    'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-815', 1,
    'ATTEMPT-CTRL-815-A', 'COORDINATOR-TEST-A', 1, %s,
    'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-815','file:synthetic/hotel'],
    120, 'coord-acquire:while-migration-live', repeat('b',64))
$sql$, :'leader_lease_id', :leader_fence), '23P01:.*serialized');
SELECT build_control.release_coordinator_lease(
  :'migration_lease_id', 'CTRL-814', 'ATTEMPT-CTRL-814-A', 1,
  :leader_fence, :migration_fence, 'TEST-AUTH-COORD-G', 1,
  'A_COORDINATOR_MUTATION', :'migration_lock_sha',
  'coord-event:release-migration', repeat('c',64)
);

SAVEPOINT crash_during_pause;
SAVEPOINT resume_budget_denial;
SELECT build_control.pause_coordinator(
  :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
  :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'FENCE',
  'BOUNDARY-BUDGET-EXHAUSTED', repeat('0',64), 0, false,
  'coord-event:budget-exhausted', repeat('1',64)
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('2',64), true,
    'coord-acquire:resume-budget-denial', repeat('3',64))
$sql$, :'leader_lease_id', :leader_fence, :leader_fence,
  :'leader_lock_sha'), '54000:.*budget');
ROLLBACK TO SAVEPOINT resume_budget_denial;

SELECT build_control.pause_coordinator(
  :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
  :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'DRAIN',
  'BOUNDARY-DRAIN-ROLLBACK', repeat('0',64), 6, false,
  'coord-event:drain-leader-a-rollback', repeat('0',64)
);
ROLLBACK TO SAVEPOINT crash_during_pause;
SELECT pg_temp.assert_true(
  NOT EXISTS (SELECT 1 FROM build_control.coordinator_lease_events
    WHERE idempotency_key = 'coord-event:drain-leader-a-rollback')
  AND (SELECT event_kind NOT IN ('drain','fence')
       FROM build_control.coordinator_lease_heads
       WHERE lease_id = :'leader_lease_id'),
  'crash during DRAIN must leave no pause residue'
);
SELECT build_control.pause_coordinator(
  :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
  :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'DRAIN',
  'BOUNDARY-DRAIN-SAFE', repeat('b', 64), 6, true,
  'coord-event:drain-leader-a', repeat('c', 64)
) AS drain_event \gset
SELECT pg_temp.assert_true(
  build_control.pause_coordinator(
    :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
    :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
    'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'DRAIN',
    'BOUNDARY-DRAIN-SAFE', repeat('b',64), 6, true,
    'coord-event:drain-leader-a', repeat('c',64)
  ) = :'drain_event',
  'identical DRAIN must be idempotent'
);

-- R1 semantic replay: direct owner SQL calls must bind actual arguments,
-- even when the caller repeats its declared request hash unchanged.
DO $r1_semantic_replay$
DECLARE
  event_row build_control.coordinator_lease_events;
  args text[];
  changed text[];
  function_name text;
  actual_receipt text;
  snapshot_before jsonb;
  field_index integer;
  replacement text;
BEGIN
  PERFORM pg_temp.assert_true((SELECT heartbeat_extend_seconds = 120
    FROM build_control.coordinator_lease_events
    WHERE idempotency_key = 'coord-event:heartbeat-child-a'),
    'R1 original heartbeat extension is persisted independent of clipped expiry');
  SELECT jsonb_agg(to_jsonb(e) ORDER BY event_id) INTO snapshot_before
  FROM build_control.coordinator_lease_events e;
  FOR event_row IN SELECT * FROM build_control.coordinator_lease_events
    WHERE idempotency_key IN ('coord-event:heartbeat-child-a',
      'coord-event:checkpoint-commit', 'coord-event:release-child-a',
      'coord-event:drain-leader-a')
  LOOP
    args := ARRAY[quote_literal(event_row.lease_id), quote_literal(event_row.task_id),
      quote_literal(event_row.attempt_id), event_row.runtime_generation::text,
      event_row.leader_fence_token::text, event_row.fence_token::text,
      quote_literal(event_row.authorization_record_id), event_row.authorization_version::text,
      quote_literal(event_row.action_class), quote_literal(event_row.lock_set_sha256)];
    CASE event_row.event_kind
      WHEN 'heartbeat' THEN
        function_name := 'heartbeat_coordinator_lease';
        args := args || ARRAY['120'];
      WHEN 'checkpoint' THEN
        function_name := 'checkpoint_coordinator_lease';
        args := args || ARRAY[quote_literal(event_row.checkpoint_boundary),
          quote_literal(event_row.checkpoint_payload_sha256),
          event_row.remaining_budget::text, event_row.ambiguous_effect::text];
      WHEN 'drain' THEN
        function_name := 'pause_coordinator';
        args := args || ARRAY[quote_literal(event_row.pause_mode),
          quote_literal(event_row.checkpoint_boundary),
          quote_literal(event_row.checkpoint_payload_sha256),
          event_row.remaining_budget::text, event_row.ambiguous_effect::text];
      ELSE function_name := 'release_coordinator_lease';
    END CASE;
    args := args || ARRAY[quote_literal(event_row.idempotency_key),
      quote_literal(event_row.request_sha256)];
    EXECUTE format('SELECT build_control.%I(%s)', function_name,
      array_to_string(args, ',')) INTO actual_receipt;
    PERFORM pg_temp.assert_true(actual_receipt = event_row.event_id,
      'R1 valid historic receipt including released child and paused leader');
    -- Every null context/behavior/key/hash input must fail; no SQL NULL bypass.
    FOR field_index IN 1..cardinality(args) LOOP
      changed := args; changed[field_index] := 'NULL';
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
        function_name, array_to_string(changed, ',')), '(22023|23514|55000):');
      IF field_index >= 11 AND field_index <= cardinality(args)-2 THEN
        changed[cardinality(args)-1] := quote_literal('coord-event:r1-invalid-new');
        PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
          function_name, array_to_string(changed, ',')), '22023:');
      END IF;
    END LOOP;
    -- Same key/hash, changed fence for every public caller including release.
    changed := args; changed[6] := (event_row.fence_token + 1)::text;
    PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
      function_name, array_to_string(changed, ',')), '23514:.*contradictory');
    FOR field_index IN 11..cardinality(args)-2 LOOP
      changed := args;
      IF function_name = 'heartbeat_coordinator_lease' THEN replacement := '119';
      ELSIF function_name = 'pause_coordinator' AND field_index = 11 THEN replacement := quote_literal('FENCE');
      ELSIF field_index = cardinality(args)-2 THEN replacement := (NOT event_row.ambiguous_effect)::text;
      ELSIF field_index = cardinality(args)-3 THEN replacement := (event_row.remaining_budget-1)::text;
      ELSIF field_index = cardinality(args)-4 THEN replacement := quote_literal(repeat('6',64));
      ELSE replacement := quote_literal('BOUNDARY-CHANGED'); END IF;
      changed[field_index] := replacement;
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
        function_name, array_to_string(changed, ',')), '23514:.*contradictory');
    END LOOP;
    IF function_name = 'heartbeat_coordinator_lease' THEN
      FOREACH replacement IN ARRAY ARRAY['0','-1','2147483647'] LOOP
        changed := args; changed[11] := replacement;
        PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
          function_name, array_to_string(changed, ',')), '(22023|23514):');
      END LOOP;
    ELSIF function_name IN ('checkpoint_coordinator_lease','pause_coordinator') THEN
      changed := args; changed[cardinality(args)-5] := quote_literal('bad-boundary');
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
        function_name, array_to_string(changed, ',')), '22023:');
      changed := args; changed[cardinality(args)-4] := quote_literal('bad-hash');
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
        function_name, array_to_string(changed, ',')), '22023:');
      changed := args; changed[cardinality(args)-3] := '-1';
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',
        function_name, array_to_string(changed, ',')), '22023:');
    END IF;
  END LOOP;
  PERFORM pg_temp.assert_true((SELECT count(*) = 4 FROM build_control.coordinator_lease_events
    WHERE idempotency_key IN ('coord-event:heartbeat-child-a',
      'coord-event:checkpoint-commit', 'coord-event:release-child-a',
      'coord-event:drain-leader-a')), 'R1 requires all four replay fixtures');
  PERFORM pg_temp.assert_true(snapshot_before = (SELECT jsonb_agg(to_jsonb(e) ORDER BY event_id)
    FROM build_control.coordinator_lease_events e), 'R1 valid and rejected replays leave no event residue');
END;
$r1_semantic_replay$;

SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L, 120,
    'coord-event:paused-heartbeat', repeat('d',64))
$sql$, :'leader_lease_id', :leader_fence, :leader_fence,
  :'leader_lock_sha'), '55000:.*paused');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('e',64), false,
    'coord-acquire:resume-deny-ambiguous', repeat('f',64))
$sql$, :'leader_lease_id', :leader_fence, :leader_fence,
  :'leader_lock_sha'), '55000:.*ambiguous');

SAVEPOINT resume_stale_task_head;
INSERT INTO build_control.task_versions (
  task_id, version, status, supersedes_version, supersession_reason, recorded_at
) VALUES (
  'CTRL-810', 2, 'implementing', 1, 'synthetic stale-head RESUME denial',
  '2026-09-03T06:05:00Z'
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('4',64), true,
    'coord-acquire:resume-stale-task-head', repeat('5',64))
$sql$, :'leader_lease_id', :leader_fence, :leader_fence,
  :'leader_lock_sha'), '55000:.*task head');
ROLLBACK TO SAVEPOINT resume_stale_task_head;

SAVEPOINT completion_resume_stale_dependency;
RESET ROLE;
ALTER TABLE build_control.task_dependencies DISABLE TRIGGER USER;
INSERT INTO build_control.task_dependencies(task_id,depends_on_task_id,created_at) VALUES('CTRL-810','CTRL-815',clock_timestamp());
ALTER TABLE build_control.task_dependencies ENABLE TRIGGER USER;
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$SELECT build_control.resume_coordinator(%L,'CTRL-810','ATTEMPT-CTRL-810-A',1,%s,%s,'TEST-AUTH-COORD-A',1,'A_COORDINATOR_MUTATION',%L,'COORD-ADMISSION-CTRL-810','COORDINATOR-TEST-A',2,ARRAY['task:ctrl-810','file:synthetic/alpha'],120,repeat('e',64),true,'coord-acquire:completion-stale-dep',repeat('1',64))$sql$, :'leader_lease_id', :leader_fence, :leader_fence, :'leader_lock_sha'),'55000:.*dependency');
ROLLBACK TO SAVEPOINT completion_resume_stale_dependency;

SAVEPOINT crash_during_resume;
SELECT (build_control.resume_coordinator(
  :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
  :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha',
  'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
  ARRAY['task:ctrl-810', 'file:synthetic/alpha'], 120, repeat('0',64), true,
  'coord-acquire:resume-leader-a-rollback', repeat('0',64)
)).lease_id;
ROLLBACK TO SAVEPOINT crash_during_resume;
SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM build_control.coordinator_leases
    WHERE acquisition_idempotency_key = 'coord-acquire:resume-leader-a-rollback'
  ) AND (SELECT event_kind = 'drain'
         FROM build_control.coordinator_lease_heads
         WHERE lease_id = :'leader_lease_id'),
  'crash during RESUME must retain the durable paused head and no new lease'
);
SELECT resumed.lease_id AS resumed_lease_id,
       resumed.fence_token AS resumed_fence
FROM build_control.resume_coordinator(
  :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
  :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha',
  'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
  ARRAY['task:ctrl-810', 'file:synthetic/alpha'], 120, repeat('e', 64), true,
  'coord-acquire:resume-leader-a-2', repeat('1', 64)
) AS resumed \gset
SELECT pg_temp.assert_true(
  (SELECT lease_id FROM build_control.resume_coordinator(
    :'leader_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1,
    :leader_fence, :leader_fence, 'TEST-AUTH-COORD-A', 1,
    'A_COORDINATOR_MUTATION', :'leader_lock_sha',
    'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('e',64), true,
    'coord-acquire:resume-leader-a-2', repeat('1',64)
  )) = :'resumed_lease_id',
  'identical RESUME must be idempotent'
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 2,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('e',64), true,
    'coord-acquire:resume-leader-a-2', repeat('1',64))
$sql$, :'leader_lease_id', :leader_fence, :leader_fence + 1,
  :'leader_lock_sha'), '23514:.*contradictory');
SELECT pg_temp.assert_true(
  :resumed_fence > :leader_fence
  AND (SELECT resume_from_lease_id = :'leader_lease_id'
       FROM build_control.coordinator_leases
       WHERE lease_id = :'resumed_lease_id')
  AND (SELECT event_kind = 'superseded'
       FROM build_control.coordinator_lease_heads
       WHERE lease_id = :'leader_lease_id'),
  'RESUME must issue a new generation and fence while preserving old checkpoint history'
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 1, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-STALE', repeat('2',64), 1, false,
    'coord-event:stale-after-resume', repeat('3',64))
$sql$, :'leader_lease_id', :leader_fence, :leader_fence,
  :'leader_lock_sha'), '55000:.*(superseded|newer)');

SELECT build_control.pause_coordinator(
  :'resumed_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 2,
  :resumed_fence, :resumed_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'FENCE',
  'BOUNDARY-FENCE-SAFE', repeat('4', 64), 5, false,
  'coord-event:fence-leader-a', repeat('5', 64)
);
SELECT resumed.lease_id AS fenced_resume_lease_id,
       resumed.fence_token AS fenced_resume_fence
FROM build_control.resume_coordinator(
  :'resumed_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 2,
  :resumed_fence, :resumed_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha',
  'COORD-ADMISSION-CTRL-810', 'COORDINATOR-TEST-A', 3,
  ARRAY['task:ctrl-810', 'file:synthetic/alpha'], 120, repeat('6', 64), true,
  'coord-acquire:resume-leader-a-3', repeat('7', 64)
) AS resumed \gset
SELECT pg_temp.assert_true(
  :fenced_resume_fence > :resumed_fence,
  'FENCE resume must monotonically advance runtime generation and fence'
);

-- A second pause on the same immutable wave exercises every fresh RESUME
-- binding independently: baseline, compatibility, authorization version,
-- ambiguity reconciliation, and revocation.
SELECT build_control.pause_coordinator(
  :'fenced_resume_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 3,
  :fenced_resume_fence, :fenced_resume_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'DRAIN',
  'BOUNDARY-SECOND-DRAIN', repeat('8',64), 4, false,
  'coord-event:second-drain', repeat('9',64)
);
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-810-BASELINE-STALE',
  'TEST-AUTH-COORD-A', 2, '1.0.1',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-810', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  repeat('f',64), :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-810','file:synthetic/alpha'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-810-COMPAT-STALE',
  'TEST-AUTH-COORD-A', 3, '1.0.2',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-810', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', repeat('e',64),
  ARRAY['task:ctrl-810','file:synthetic/alpha'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-810-WRONG-AUTH',
  'TEST-AUTH-COORD-Z', 1, '1.0.0',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-810', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-810','file:synthetic/alpha'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-810-FRESH',
  'TEST-AUTH-COORD-A', 4, '1.0.3',
  'PROGRAM-COORD-A', 'WAVE-COORD-A-001', 1, 'CTRL-810', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-810','file:synthetic/alpha'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 120
);
RESET ROLE;
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 3, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810-BASELINE-STALE', 'COORDINATOR-TEST-A', 4,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('a',64), true,
    'coord-acquire:resume-stale-baseline', repeat('b',64))
$sql$, :'fenced_resume_lease_id', :fenced_resume_fence,
  :fenced_resume_fence, :'leader_lock_sha'), '55000:.*baseline');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 3, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810-COMPAT-STALE', 'COORDINATOR-TEST-A', 4,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('c',64), true,
    'coord-acquire:resume-stale-compat', repeat('d',64))
$sql$, :'fenced_resume_lease_id', :fenced_resume_fence,
  :fenced_resume_fence, :'leader_lock_sha'), '55000:.*(baseline|policy)');
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 3, %s, %s,
    'TEST-AUTH-COORD-A', 1, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810-WRONG-AUTH', 'COORDINATOR-TEST-A', 4,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('0',64), true,
    'coord-acquire:resume-wrong-authorization', repeat('1',64))
$sql$, :'fenced_resume_lease_id', :fenced_resume_fence,
  :fenced_resume_fence, :'leader_lock_sha'), '55000:.*authorization');
SELECT resumed.lease_id AS fresh_resume_lease_id,
       resumed.fence_token AS fresh_resume_fence
FROM build_control.resume_coordinator(
  :'fenced_resume_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 3,
  :fenced_resume_fence, :fenced_resume_fence, 'TEST-AUTH-COORD-A', 1,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha',
  'COORD-ADMISSION-CTRL-810-FRESH', 'COORDINATOR-TEST-A', 4,
  ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('e',64), true,
  'coord-acquire:resume-fresh-4', repeat('f',64)
) AS resumed \gset
SELECT build_control.pause_coordinator(
  :'fresh_resume_lease_id', 'CTRL-810', 'ATTEMPT-CTRL-810-A', 4,
  :fresh_resume_fence, :fresh_resume_fence, 'TEST-AUTH-COORD-A', 4,
  'A_COORDINATOR_MUTATION', :'leader_lock_sha', 'FENCE',
  'BOUNDARY-REVOCATION-FENCE', repeat('1',64), 3, false,
  'coord-event:revocation-fence', repeat('2',64)
);
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority(
  'TEST-AUTH-COORD-A', 4, 'CTRL-810', repeat('3',64)
);
RESET ROLE;
SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.resume_coordinator(
    %L, 'CTRL-810', 'ATTEMPT-CTRL-810-A', 4, %s, %s,
    'TEST-AUTH-COORD-A', 4, 'A_COORDINATOR_MUTATION', %L,
    'COORD-ADMISSION-CTRL-810-FRESH', 'COORDINATOR-TEST-A', 5,
    ARRAY['task:ctrl-810','file:synthetic/alpha'], 120, repeat('4',64), true,
    'coord-acquire:resume-after-revocation', repeat('5',64))
$sql$, :'fresh_resume_lease_id', :fresh_resume_fence,
  :fresh_resume_fence, :'leader_lock_sha'), '55000:.*revocation');

-- An isolated second synthetic wave proves default-one concurrency, expiry,
-- orphan takeover, release/reacquisition fencing, and heartbeat timing.
RESET ROLE;
SET ROLE veroxa_build_owner;
INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-COORD-B', 'synthetic-ctrl003-default-one-proof', 1,
  '2026-09-03T06:10:00Z'
);
INSERT INTO build_control.program_versions (
  program_id, version, status, recorded_at
) VALUES ('PROGRAM-COORD-B', 1, 'active', '2026-09-03T06:10:01Z');
INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES (
  'GATE-820', 'PROGRAM-COORD-B', 1, 'default-one',
  '2026-09-03T06:10:02Z'
);
INSERT INTO build_control.gate_versions (
  gate_id, version, status, recorded_at
) VALUES ('GATE-820', 1, 'active', '2026-09-03T06:10:03Z');
INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-COORD-B-001', 'PROGRAM-COORD-B', 1, '2026-09-03T06:10:04Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-COORD-B-001', 1, 'draft', false, '2026-09-03T06:10:05Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-820', 'GATE-820', 'WAVE-COORD-B-001', 1, 'leader-b',
    1, 1, '2026-09-03T06:10:00Z', '2026-09-03T06:10:10Z'),
  ('CTRL-821', 'GATE-820', 'WAVE-COORD-B-001', 1, 'child-b',
    2, 2, '2026-09-03T06:10:00Z', '2026-09-03T06:10:11Z');
INSERT INTO build_control.task_versions (task_id, version, status, recorded_at)
VALUES
  ('CTRL-820', 1, 'planned', '2026-09-03T06:11:00Z'),
  ('CTRL-821', 1, 'planned', '2026-09-03T06:11:01Z');
INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES (
  'EXIT-COORD-B', 'GATE-820', 1, 'Synthetic default-one proof', true,
  '2026-09-03T06:12:00Z'
);
INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES ('EXIT-COORD-B', 'CTRL-820', '2026-09-03T06:12:01Z');
SELECT (build_control.activate_wave('WAVE-COORD-B-001', 1, 1)).status;
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_wave_policy(
  'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1, 1,
  :'source_commit', :'source_tree', :'baseline_sha', :'compatibility_sha'
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-820', 'TEST-AUTH-COORD-E', 1, '1.0.0',
  'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1, 'CTRL-820', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-820', 'file:synthetic/echo'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 5
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL-821', 'TEST-AUTH-COORD-F', 1, '1.0.0',
  'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1, 'CTRL-821', 1,
  'A_COORDINATOR_MUTATION', :'source_commit', :'source_tree',
  :'baseline_sha', :'empty_dependency_sha', :'compatibility_sha',
  ARRAY['task:ctrl-821', 'file:synthetic/foxtrot'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 5
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.admit_coordinator_authority(
    'COORD-ADMISSION-STALE-DEP', 'TEST-AUTH-COORD-STALE', 1, '1.0.0',
    'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1, 'CTRL-821', 1,
    'A_COORDINATOR_MUTATION', %L, %L, %L, repeat('f',64), %L,
    ARRAY['task:ctrl-821','file:synthetic/foxtrot'],
    clock_timestamp() - interval '1 minute',
    clock_timestamp() + interval '1 hour', 5)
$sql$, :'source_commit', :'source_tree', :'baseline_sha',
  :'compatibility_sha'), '55000:.*dependency');
RESET ROLE;

SELECT build_control.lock_set_sha256(
  ARRAY['task:ctrl-820', 'file:synthetic/echo']
) AS leader_b_lock_sha \gset
SET ROLE veroxa_build_owner;
SELECT acquired.lease_id AS leader_b_lease_1,
       acquired.fence_token AS leader_b_fence_1
FROM build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-820', 'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1,
  'CTRL-820', 1, 'ATTEMPT-CTRL-820-A', 'COORDINATOR-TEST-B', 1,
  'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-820','file:synthetic/echo'],
  1, 'coord-acquire:leader-b-1', repeat('8',64)
) AS acquired \gset
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-CTRL-821', %L,
    'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1, 'CTRL-821', 1,
    'ATTEMPT-CTRL-821-A', 'COORDINATOR-TEST-B', 1, %s,
    'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-821','file:synthetic/foxtrot'],
    1, 'coord-acquire:default-one-child', repeat('9',64))
$sql$, :'leader_b_lease_1', :leader_b_fence_1), '54000:.*budget');
SELECT build_control.heartbeat_coordinator_lease(
  :'leader_b_lease_1', 'CTRL-820', 'ATTEMPT-CTRL-820-A', 1,
  :leader_b_fence_1, :leader_b_fence_1, 'TEST-AUTH-COORD-E', 1,
  'A_COORDINATOR_MUTATION', :'leader_b_lock_sha', 1,
  'coord-event:heartbeat-before-expiry', repeat('a',64)
);
SELECT build_control.checkpoint_coordinator_lease(
  :'leader_b_lease_1', 'CTRL-820', 'ATTEMPT-CTRL-820-A', 1,
  :leader_b_fence_1, :leader_b_fence_1, 'TEST-AUTH-COORD-E', 1,
  'A_COORDINATOR_MUTATION', :'leader_b_lock_sha',
  'BOUNDARY-ORPHAN-SAFE', repeat('b',64), 4, false,
  'coord-event:orphan-checkpoint', repeat('c',64)
);
SELECT pg_sleep(1.1);
-- SR-N1: snapshot durable events, including stored expiry, before expired replay.
SELECT jsonb_agg(to_jsonb(event) ORDER BY event_id)::text AS r1_expiry_event_snapshot
FROM build_control.coordinator_lease_events AS event \gset

SELECT pg_temp.assert_true(
  build_control.heartbeat_coordinator_lease(
    :'leader_b_lease_1', 'CTRL-820', 'ATTEMPT-CTRL-820-A', 1,
    :leader_b_fence_1, :leader_b_fence_1, 'TEST-AUTH-COORD-E', 1,
    'A_COORDINATOR_MUTATION', :'leader_b_lock_sha', 1,
    'coord-event:heartbeat-before-expiry', repeat('a',64)) =
    (SELECT event_id FROM build_control.coordinator_lease_events
      WHERE idempotency_key = 'coord-event:heartbeat-before-expiry')
  AND build_control.checkpoint_coordinator_lease(
    :'leader_b_lease_1', 'CTRL-820', 'ATTEMPT-CTRL-820-A', 1,
    :leader_b_fence_1, :leader_b_fence_1, 'TEST-AUTH-COORD-E', 1,
    'A_COORDINATOR_MUTATION', :'leader_b_lock_sha',
    'BOUNDARY-ORPHAN-SAFE', repeat('b',64), 4, false,
    'coord-event:orphan-checkpoint', repeat('c',64)) =
    (SELECT event_id FROM build_control.coordinator_lease_events
      WHERE idempotency_key = 'coord-event:orphan-checkpoint'),
  'R1 identical heartbeat/checkpoint receipt survives expiry without new expiry');
SELECT pg_temp.assert_true(
  (SELECT jsonb_agg(to_jsonb(event) ORDER BY event_id)
   FROM build_control.coordinator_lease_events AS event)
    = :'r1_expiry_event_snapshot'::jsonb,
  'SR-N1 expired receipt replay preserves every event and stored expiry without residue');


SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-820', 'ATTEMPT-CTRL-820-A', 1, %s, %s,
    'TEST-AUTH-COORD-E', 1, 'A_COORDINATOR_MUTATION', %L, 1,
    'coord-event:heartbeat-after-expiry', repeat('d',64))
$sql$, :'leader_b_lease_1', :leader_b_fence_1, :leader_b_fence_1,
  :'leader_b_lock_sha'), '55000:.*expired');
SELECT acquired.lease_id AS leader_b_lease_2,
       acquired.fence_token AS leader_b_fence_2
FROM build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-820', 'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1,
  'CTRL-820', 1, 'ATTEMPT-CTRL-820-A', 'COORDINATOR-TEST-B', 2,
  'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-820','file:synthetic/echo'],
  5, 'coord-acquire:leader-b-2', repeat('e',64)
) AS acquired \gset
SELECT pg_temp.assert_true(
  :leader_b_fence_2 > :leader_b_fence_1
  AND (SELECT event_kind = 'superseded'
       FROM build_control.coordinator_lease_heads
       WHERE lease_id = :'leader_b_lease_1')
  AND EXISTS (
    SELECT 1 FROM build_control.coordinator_lease_events
    WHERE lease_id = :'leader_b_lease_1'
      AND event_kind = 'checkpoint'
      AND checkpoint_boundary = 'BOUNDARY-ORPHAN-SAFE'
  ),
  'orphan takeover must preserve attempt/checkpoint and issue a newer fence'
);
SELECT build_control.release_coordinator_lease(
  :'leader_b_lease_2', 'CTRL-820', 'ATTEMPT-CTRL-820-A', 2,
  :leader_b_fence_2, :leader_b_fence_2, 'TEST-AUTH-COORD-E', 1,
  'A_COORDINATOR_MUTATION', :'leader_b_lock_sha',
  'coord-event:release-leader-b-2', repeat('f',64)
);
SELECT acquired.lease_id AS leader_b_lease_3,
       acquired.fence_token AS leader_b_fence_3
FROM build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-820', 'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1,
  'CTRL-820', 1, 'ATTEMPT-CTRL-820-A', 'COORDINATOR-TEST-B', 3,
  'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-820','file:synthetic/echo'],
  5, 'coord-acquire:leader-b-3', repeat('1',64)
) AS acquired \gset
SELECT pg_temp.assert_true(
  :leader_b_fence_3 > :leader_b_fence_2,
  'fence tokens must increase across expiry, takeover, release, and reacquisition'
);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.checkpoint_coordinator_lease(
    %L, 'CTRL-820', 'ATTEMPT-CTRL-820-A', 2, %s, %s,
    'TEST-AUTH-COORD-E', 1, 'A_COORDINATOR_MUTATION', %L,
    'BOUNDARY-LATE-OLD-WORKER', repeat('2',64), 0, false,
    'coord-event:late-old-worker', repeat('3',64))
$sql$, :'leader_b_lease_2', :leader_b_fence_2, :leader_b_fence_2,
  :'leader_b_lock_sha'), '55000:.*(released|newer)');

SELECT build_control.release_coordinator_lease(
  :'leader_b_lease_3', 'CTRL-820', 'ATTEMPT-CTRL-820-A', 3,
  :leader_b_fence_3, :leader_b_fence_3, 'TEST-AUTH-COORD-E', 1,
  'A_COORDINATOR_MUTATION', :'leader_b_lock_sha',
  'coord-event:release-leader-b-3', repeat('4',64)
);
SELECT acquired.lease_id AS leader_b_lease_4,
       acquired.fence_token AS leader_b_fence_4
FROM build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-820', 'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1,
  'CTRL-820', 1, 'ATTEMPT-CTRL-820-A', 'COORDINATOR-TEST-B', 4,
  'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-820','file:synthetic/echo'],
  1, 'coord-acquire:leader-b-4-expiry-boundary', repeat('5',64)
) AS acquired \gset
SELECT expires_at::text AS leader_b_expiry_4
FROM build_control.coordinator_lease_heads
WHERE lease_id = :'leader_b_lease_4' \gset
SELECT pg_sleep_until(:'leader_b_expiry_4'::timestamptz);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-820', 'ATTEMPT-CTRL-820-A', 4, %s, %s,
    'TEST-AUTH-COORD-E', 1, 'A_COORDINATOR_MUTATION', %L, 1,
    'coord-event:heartbeat-at-expiry', repeat('6',64))
$sql$, :'leader_b_lease_4', :leader_b_fence_4, :leader_b_fence_4,
  :'leader_b_lock_sha'), '55000:.*expired');
SELECT pg_sleep(0.01);
SELECT pg_temp.expect_failure(format($sql$
  SELECT build_control.heartbeat_coordinator_lease(
    %L, 'CTRL-820', 'ATTEMPT-CTRL-820-A', 4, %s, %s,
    'TEST-AUTH-COORD-E', 1, 'A_COORDINATOR_MUTATION', %L, 1,
    'coord-event:heartbeat-after-equality', repeat('7',64))
$sql$, :'leader_b_lease_4', :leader_b_fence_4, :leader_b_fence_4,
  :'leader_b_lock_sha'), '55000:.*expired');
SELECT acquired.lease_id AS leader_b_lease_5,
       acquired.fence_token AS leader_b_fence_5
FROM build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-CTRL-820', 'PROGRAM-COORD-B', 'WAVE-COORD-B-001', 1,
  'CTRL-820', 1, 'ATTEMPT-CTRL-820-A', 'COORDINATOR-TEST-B', 5,
  'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-820','file:synthetic/echo'],
  5, 'coord-acquire:leader-b-5-after-equality', repeat('8',64)
) AS acquired \gset
SELECT pg_temp.assert_true(
  :leader_b_fence_5 > :leader_b_fence_4
  AND (SELECT event_kind = 'superseded'
       FROM build_control.coordinator_lease_heads
       WHERE lease_id = :'leader_b_lease_4'),
  'heartbeat at and after expiry must fail while takeover issues a newer fence'
);

-- Exact acquisition and RESUME receipt replays survive terminal state; every behavior field is bound.
DO $completion_replays$
DECLARE lease build_control.coordinator_leases; admission build_control.coordinator_authority_admissions; old build_control.coordinator_leases;
  args text[]; changed text[]; function_name text; i integer; replay_count integer := 0; actual_id text; before_state jsonb; after_state jsonb;
BEGIN
  SELECT jsonb_build_object('leases',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id) FROM build_control.coordinator_leases x),'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM build_control.coordinator_lease_events x),'locks',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id,lock_identity) FROM build_control.coordinator_lock_claims x)) INTO before_state;
  FOR lease IN SELECT * FROM build_control.coordinator_leases WHERE acquisition_idempotency_key IN ('coord-acquire:leader-a-1','coord-acquire:child-a-1','coord-acquire:resume-leader-a-2') LOOP
    replay_count := replay_count + 1;
    SELECT * INTO admission FROM build_control.coordinator_authority_admissions WHERE admission_id=lease.admission_id;
    IF lease.acquisition_kind='resume' THEN
      SELECT * INTO old FROM build_control.coordinator_leases WHERE lease_id=lease.resume_from_lease_id;
      function_name:='resume_coordinator';
      args:=ARRAY[quote_literal(old.lease_id),quote_literal(old.task_id),quote_literal(old.attempt_id),old.runtime_generation::text,old.leader_fence_token::text,old.fence_token::text,quote_literal(old.authorization_record_id),old.authorization_version::text,quote_literal(old.action_class),quote_literal(old.lock_set_sha256),quote_literal(lease.admission_id),quote_literal(lease.coordinator_id),lease.runtime_generation::text,quote_literal(ARRAY['file:synthetic/alpha','task:ctrl-810'])||'::text[]','120',quote_literal(repeat('e',64)),'true',quote_literal(lease.acquisition_idempotency_key),quote_literal(lease.acquisition_request_sha256)];
    ELSE
      function_name:=CASE WHEN lease.acquisition_kind='leader' THEN 'acquire_coordinator_leader' ELSE 'acquire_coordinator_task_lease' END;
      args:=ARRAY[quote_literal(lease.admission_id)];
      IF lease.acquisition_kind='task' THEN args:=args||quote_literal(lease.leader_lease_id); END IF;
      args:=args||ARRAY[quote_literal(lease.program_id),quote_literal(lease.wave_id),lease.control_epoch::text,quote_literal(lease.task_id),lease.task_version::text,quote_literal(lease.attempt_id),quote_literal(lease.coordinator_id),lease.runtime_generation::text];
      IF lease.acquisition_kind='task' THEN args:=args||lease.leader_fence_token::text; END IF;
      args:=args||ARRAY[quote_literal(lease.action_class),(SELECT quote_literal(array_agg(lock_identity ORDER BY lock_identity))||'::text[]' FROM build_control.coordinator_lock_claims WHERE lease_id=lease.lease_id),'120',quote_literal(lease.acquisition_idempotency_key),quote_literal(lease.acquisition_request_sha256)];
    END IF;
    EXECUTE format('SELECT (build_control.%I(%s)).lease_id',function_name,array_to_string(args,',')) INTO actual_id;
    PERFORM pg_temp.assert_true(actual_id=lease.lease_id,'exact historical acquisition replay');
    FOR i IN 1..array_length(args,1) LOOP
      changed:=args;changed[i]:='NULL';
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',function_name,array_to_string(changed,',')),'22023:');
      IF i <> array_length(args,1)-1 THEN
        changed:=args;
        IF args[i] ~ '^[0-9]+$' THEN changed[i]:=(args[i]::bigint+1)::text;
        ELSIF args[i]='true' THEN changed[i]:='false';
        ELSIF args[i] LIKE '%::text[]' THEN changed[i]:=replace(args[i],'file:synthetic/','file:changed/');
        ELSIF args[i] ~ '^''[a-f0-9]{64}''$' THEN changed[i]:=quote_literal(repeat('f',64));
        ELSE changed[i]:=quote_literal('CHANGED-IDENTITY'); END IF;
        IF changed[i] IS DISTINCT FROM args[i] THEN
          PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',function_name,array_to_string(changed,',')),'(22023|23514|55000):');
        END IF;
      END IF;
    END LOOP;
    changed:=args;changed[CASE WHEN lease.acquisition_kind='resume' THEN 15 ELSE array_length(args,1)-2 END]:='119';
    PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',function_name,array_to_string(changed,',')),'23514:.*contradictory');
    IF lease.acquisition_kind='resume' THEN
      changed:=args;changed[16]:=quote_literal(repeat('d',64));
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',function_name,array_to_string(changed,',')),'23514:.*contradictory');
      changed:=args;changed[17]:='false';
      PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',function_name,array_to_string(changed,',')),'23514:.*contradictory');
    END IF;
  END LOOP;
  SELECT jsonb_build_object('leases',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id) FROM build_control.coordinator_leases x),'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM build_control.coordinator_lease_events x),'locks',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id,lock_identity) FROM build_control.coordinator_lock_claims x)) INTO after_state;
  PERFORM pg_temp.assert_true(replay_count=3,'leader, child and RESUME exact receipts all exercised');
  PERFORM pg_temp.assert_true(before_state=after_state,'completion replays leave no persisted lease/event/lock/budget/generation/expiry changes');
END;
$completion_replays$;
SELECT 'ctrl003-completion-replay-matrix-ok' AS result;

RESET ROLE;

SELECT pg_temp.assert_true(
  NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS procedure
    JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = procedure.pronamespace
    WHERE namespace.nspname = 'build_control'
      AND procedure.proname IN (
        'heartbeat_coordinator_lease', 'checkpoint_coordinator_lease',
        'pause_coordinator', 'resume_coordinator',
        'release_coordinator_lease'
      ) AND EXISTS (
        SELECT 1 FROM unnest(procedure.proargnames) AS argument(name)
        WHERE argument.name ~ '(application|client|supplied).*time'
      )
  ),
  'mutating APIs must expose no application-clock authority'
);

RESET ROLE;
DO $acl$
DECLARE
  exposed_role text;
  coordinator_relation text;
BEGIN
  FOREACH exposed_role IN ARRAY ARRAY[
    'veroxa_build_reader', 'veroxa_build_writer',
    'veroxa_build_identity_admin', 'anon', 'authenticated', 'service_role'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = exposed_role)
      AND has_function_privilege(
        exposed_role,
        'build_control.acquire_coordinator_leader(text,text,text,bigint,text,integer,text,text,bigint,text,text[],integer,text,text)',
        'EXECUTE'
      )
    THEN
      RAISE EXCEPTION 'role % received coordinator mutation authority', exposed_role;
    END IF;
  END LOOP;
  IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_type AS type_record
      JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = type_record.typnamespace
      JOIN pg_catalog.pg_roles AS owner ON owner.oid = type_record.typowner
      WHERE namespace.nspname = 'build_control'
        AND type_record.typname IN (
          'coordinator_event_kind', 'coordinator_pause_mode'
        )
        AND (owner.rolname <> 'veroxa_coordinator_guardian' OR EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(coalesce(
            type_record.typacl,
            pg_catalog.acldefault('T', type_record.typowner)
          )) AS acl
          WHERE acl.grantee = 0
        ))
    )
  THEN
    RAISE EXCEPTION 'coordinator types are not guardian-owned and PUBLIC-denied';
  END IF;
  IF (
      SELECT count(*)
      FROM pg_catalog.pg_default_acl AS default_acl
      JOIN pg_catalog.pg_roles AS owner
        ON owner.oid = default_acl.defaclrole
      WHERE owner.rolname = 'veroxa_coordinator_guardian'
    ) <> 2
    OR (
      SELECT count(*)
      FROM pg_catalog.pg_default_acl AS default_acl
      JOIN pg_catalog.pg_roles AS owner
        ON owner.oid = default_acl.defaclrole
      CROSS JOIN LATERAL pg_catalog.aclexplode(default_acl.defaclacl) AS acl
      WHERE owner.rolname = 'veroxa_coordinator_guardian'
    ) <> 2
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_default_acl AS default_acl
      JOIN pg_catalog.pg_roles AS owner
        ON owner.oid = default_acl.defaclrole
      CROSS JOIN LATERAL pg_catalog.aclexplode(default_acl.defaclacl) AS acl
      WHERE owner.rolname = 'veroxa_coordinator_guardian'
        AND (default_acl.defaclnamespace <> 0
          OR default_acl.defaclobjtype NOT IN ('f', 'T')
          OR acl.grantor <> default_acl.defaclrole
          OR acl.grantee <> default_acl.defaclrole
          OR acl.privilege_type <> CASE default_acl.defaclobjtype
            WHEN 'f' THEN 'EXECUTE'
            WHEN 'T' THEN 'USAGE'
          END
          OR acl.is_grantable)
    )
  THEN
    RAISE EXCEPTION 'coordinator global default ACL is not exact default-deny';
  END IF;
  FOREACH coordinator_relation IN ARRAY ARRAY[
    'coordinator_wave_policies', 'coordinator_authority_admissions',
    'coordinator_authority_revocations', 'coordinator_leases',
    'coordinator_lock_claims', 'coordinator_lease_events'
  ] LOOP
    IF has_table_privilege(
      'veroxa_build_owner', 'build_control.' || coordinator_relation, 'INSERT'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.' || coordinator_relation, 'UPDATE'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.' || coordinator_relation, 'DELETE'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.' || coordinator_relation, 'TRUNCATE'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.' || coordinator_relation, 'REFERENCES'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.' || coordinator_relation, 'TRIGGER'
    ) THEN
      RAISE EXCEPTION 'ordinary owner received structural DML on %',
        coordinator_relation;
    END IF;
  END LOOP;
  IF has_table_privilege(
      'veroxa_build_owner', 'build_control.coordinator_leases', 'INSERT'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.coordinator_lock_claims', 'INSERT'
    ) OR has_table_privilege(
      'veroxa_build_owner', 'build_control.coordinator_lease_events', 'INSERT'
    ) OR has_sequence_privilege(
      'veroxa_build_owner', 'build_control.coordinator_fence_tokens', 'USAGE'
    ) OR has_schema_privilege(
      'veroxa_build_owner', 'build_control', 'CREATE'
    ) OR pg_has_role(
      'veroxa_build_owner', 'veroxa_coordinator_guardian', 'USAGE'
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_class AS class
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
      JOIN pg_catalog.pg_roles AS owner ON owner.oid = class.relowner
      WHERE namespace.nspname = 'build_control'
        AND class.relname LIKE 'coordinator_%'
        AND class.relkind IN ('r','S','v')
        AND owner.rolname <> 'veroxa_coordinator_guardian'
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc AS procedure
      JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = procedure.pronamespace
      JOIN pg_catalog.pg_roles AS owner ON owner.oid = procedure.proowner
      WHERE namespace.nspname = 'build_control'
        AND (procedure.proname LIKE 'coordinator_%'
          OR procedure.proname IN (
            'canonical_lock_set', 'lock_set_sha256', 'lock_sets_overlap',
            'acquire_coordinator_leader', 'acquire_coordinator_task_lease',
            'heartbeat_coordinator_lease', 'checkpoint_coordinator_lease',
            'pause_coordinator', 'release_coordinator_lease',
            'resume_coordinator', 'admit_coordinator_wave_policy',
            'admit_coordinator_authority', 'revoke_coordinator_authority'
          )) AND owner.rolname <> 'veroxa_coordinator_guardian'
    )
  THEN
    RAISE EXCEPTION 'ordinary owner received coordinator structural or hidden authority';
  END IF;
END;
$acl$;

SET ROLE veroxa_build_owner;
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.coordinator_leases (
    lease_id, program_id, wave_id, control_epoch, task_id, task_version,
    attempt_id, coordinator_id, runtime_generation, leader_fence_token,
    fence_token, admission_id, authorization_record_id,
    authorization_version, authorization_semantic_version, action_class,
    lock_set_sha256, acquisition_idempotency_key,
    acquisition_request_sha256, acquired_at, initial_expires_at
  ) VALUES (
    'COORD-LEASE-' || repeat('f',64), 'PROGRAM-COORD-A',
    'WAVE-COORD-A-001', 1, 'CTRL-810', 1, 'ATTEMPT-FORGED-001',
    'COORDINATOR-FORGED-001', 99, 99, 99,
    'COORD-ADMISSION-CTRL-810', 'TEST-AUTH-COORD-A', 1, '1.0.0',
    'A_COORDINATOR_MUTATION', repeat('f',64), 'coord-acquire:forged',
    repeat('f',64), clock_timestamp(), clock_timestamp() + interval '1 minute'
  )
$sql$, '42501:.*permission denied');
SELECT pg_temp.expect_failure(format($sql$
  INSERT INTO build_control.coordinator_lock_claims (
    lease_id, lock_identity, claimed_at
  ) VALUES (%L, 'file:forged-support', clock_timestamp())
$sql$, :'leader_b_lease_5'), '42501:.*permission denied');
SELECT pg_temp.expect_failure($sql$
  INSERT INTO build_control.coordinator_lease_events DEFAULT VALUES
$sql$, '42501:.*permission denied');
RESET ROLE;

SELECT pg_temp.assert_true(
  (SELECT status = 'passed' AND version = 3
   FROM build_control.task_heads WHERE task_id = 'CTRL-001')
  AND build_control.task_pass_bundle_is_complete('CTRL-001', 3)
  AND (SELECT status = 'implementing' AND version = 2
       FROM build_control.task_heads WHERE task_id = 'CTRL-002')
  AND (SELECT status = 'superseded' AND version = 3 AND frozen
       FROM build_control.wave_heads WHERE wave_id = 'WAVE-G1-001')
  AND (SELECT control_epoch = 1 FROM build_control.wave_identities
       WHERE wave_id = 'WAVE-G1-001'),
  'CTRL-001 and CTRL-002 atomic PASS, eligibility, ownership, and frozen-wave invariants remain intact'
);

COMMIT;
SELECT 'ctrl003-sql-tests-ok' AS ctrl003_sql_test_result;
