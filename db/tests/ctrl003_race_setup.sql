\set ON_ERROR_STOP on
\set VERBOSITY verbose

SET ROLE veroxa_build_owner;
INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-COORD-RACE', 'synthetic-ctrl003-race-proof', 1,
  '2026-09-03T07:00:00Z'
);
INSERT INTO build_control.program_versions (program_id, version, status, recorded_at)
VALUES ('PROGRAM-COORD-RACE', 1, 'active', '2026-09-03T07:00:01Z');
INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES (
  'GATE-830', 'PROGRAM-COORD-RACE', 1, 'coordinator-race',
  '2026-09-03T07:00:02Z'
);
INSERT INTO build_control.gate_versions (gate_id, version, status, recorded_at)
VALUES ('GATE-830', 1, 'active', '2026-09-03T07:00:03Z');
INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-COORD-RACE-001', 'PROGRAM-COORD-RACE', 1,
  '2026-09-03T07:00:04Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-COORD-RACE-001', 1, 'draft', false, '2026-09-03T07:00:05Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-830', 'GATE-830', 'WAVE-COORD-RACE-001', 1, 'race-leader',
    1, 1, '2026-09-03T07:00:00Z', '2026-09-03T07:00:10Z'),
  ('CTRL-831', 'GATE-830', 'WAVE-COORD-RACE-001', 1, 'race-disjoint-a',
    2, 2, '2026-09-03T07:00:00Z', '2026-09-03T07:00:11Z'),
  ('CTRL-832', 'GATE-830', 'WAVE-COORD-RACE-001', 1, 'race-disjoint-b',
    3, 3, '2026-09-03T07:00:00Z', '2026-09-03T07:00:12Z'),
  ('CTRL-833', 'GATE-830', 'WAVE-COORD-RACE-001', 1, 'race-overlap',
    4, 4, '2026-09-03T07:00:00Z', '2026-09-03T07:00:13Z');
INSERT INTO build_control.task_versions (task_id, version, status, recorded_at)
VALUES
  ('CTRL-830', 1, 'planned', '2026-09-03T07:01:00Z'),
  ('CTRL-831', 1, 'planned', '2026-09-03T07:01:01Z'),
  ('CTRL-832', 1, 'planned', '2026-09-03T07:01:02Z'),
  ('CTRL-833', 1, 'planned', '2026-09-03T07:01:03Z');
INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES (
  'EXIT-COORD-RACE', 'GATE-830', 1, 'Synthetic race proof', true,
  '2026-09-03T07:02:00Z'
);
INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES ('EXIT-COORD-RACE', 'CTRL-830', '2026-09-03T07:02:01Z');
SELECT (build_control.activate_wave('WAVE-COORD-RACE-001', 1, 1)).status;
RESET ROLE;

SELECT encode(sha256(convert_to('[]','UTF8')), 'hex') AS dep_sha \gset
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_wave_policy(
  'PROGRAM-COORD-RACE', 'WAVE-COORD-RACE-001', 1, 3,
  repeat('6',40), repeat('7',40), repeat('8',64), repeat('9',64)
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-RACE-830', 'TEST-AUTH-RACE-A', 1, '1.0.0',
  'PROGRAM-COORD-RACE', 'WAVE-COORD-RACE-001', 1, 'CTRL-830', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-830','file:race/leader'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '10 minutes', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-RACE-831', 'TEST-AUTH-RACE-B', 1, '1.0.0',
  'PROGRAM-COORD-RACE', 'WAVE-COORD-RACE-001', 1, 'CTRL-831', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-831','file:race/disjoint-a'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '10 minutes', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-RACE-832', 'TEST-AUTH-RACE-C', 1, '1.0.0',
  'PROGRAM-COORD-RACE', 'WAVE-COORD-RACE-001', 1, 'CTRL-832', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-832','file:race/disjoint-b'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '10 minutes', 120
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-RACE-833', 'TEST-AUTH-RACE-D', 1, '1.0.0',
  'PROGRAM-COORD-RACE', 'WAVE-COORD-RACE-001', 1, 'CTRL-833', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-833','file:race/leader/child'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '10 minutes', 120
);
RESET ROLE;
SELECT 'ctrl003-race-setup-ok' AS ctrl003_race_setup_result;
