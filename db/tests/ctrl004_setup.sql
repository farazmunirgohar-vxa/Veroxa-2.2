\set ON_ERROR_STOP on
\set VERBOSITY verbose

SET ROLE veroxa_build_owner;
INSERT INTO build_control.program_identities (
  program_id, intent_key, finite_gate_count, created_at
) VALUES (
  'PROGRAM-ACTION-PROOF', 'synthetic-ctrl003-action-proof', 1,
  '2026-09-03T07:00:00Z'
);
INSERT INTO build_control.program_versions (program_id, version, status, recorded_at)
VALUES ('PROGRAM-ACTION-PROOF', 1, 'active', '2026-09-03T07:00:01Z');
INSERT INTO build_control.gate_identities (
  gate_id, program_id, ordinal, intent_key, created_at
) VALUES (
  'GATE-840', 'PROGRAM-ACTION-PROOF', 1, 'coordinator-race',
  '2026-09-03T07:00:02Z'
);
INSERT INTO build_control.gate_versions (gate_id, version, status, recorded_at)
VALUES ('GATE-840', 1, 'active', '2026-09-03T07:00:03Z');
INSERT INTO build_control.wave_identities (
  wave_id, program_id, control_epoch, created_at
) VALUES (
  'WAVE-ACTION-PROOF-001', 'PROGRAM-ACTION-PROOF', 1,
  '2026-09-03T07:00:04Z'
);
INSERT INTO build_control.wave_versions (
  wave_id, version, status, frozen, recorded_at
) VALUES (
  'WAVE-ACTION-PROOF-001', 1, 'draft', false, '2026-09-03T07:00:05Z'
);
INSERT INTO build_control.task_identities (
  task_id, gate_id, wave_id, control_epoch, intent_key,
  deterministic_priority, deterministic_order, eligible_after, created_at
) VALUES
  ('CTRL-840', 'GATE-840', 'WAVE-ACTION-PROOF-001', 1, 'action-leader',
    1, 1, '2026-09-03T07:00:00Z', '2026-09-03T07:00:10Z'),
  ('CTRL-841', 'GATE-840', 'WAVE-ACTION-PROOF-001', 1, 'action-disjoint-a',
    2, 2, '2026-09-03T07:00:00Z', '2026-09-03T07:00:11Z'),
  ('CTRL-842', 'GATE-840', 'WAVE-ACTION-PROOF-001', 1, 'action-disjoint-b',
    3, 3, '2026-09-03T07:00:00Z', '2026-09-03T07:00:12Z'),
  ('CTRL-843', 'GATE-840', 'WAVE-ACTION-PROOF-001', 1, 'action-overlap',
    4, 4, '2026-09-03T07:00:00Z', '2026-09-03T07:00:13Z');
INSERT INTO build_control.task_versions (task_id, version, status, recorded_at)
VALUES
  ('CTRL-840', 1, 'planned', '2026-09-03T07:01:00Z'),
  ('CTRL-841', 1, 'planned', '2026-09-03T07:01:01Z'),
  ('CTRL-842', 1, 'planned', '2026-09-03T07:01:02Z'),
  ('CTRL-843', 1, 'planned', '2026-09-03T07:01:03Z');
INSERT INTO build_control.gate_exit_criteria (
  exit_criterion_id, gate_id, ordinal, description, mandatory, created_at
) VALUES (
  'EXIT-ACTION-PROOF', 'GATE-840', 1, 'Synthetic race proof', true,
  '2026-09-03T07:02:00Z'
);
INSERT INTO build_control.gate_exit_coverage (
  exit_criterion_id, task_id, created_at
) VALUES ('EXIT-ACTION-PROOF', 'CTRL-840', '2026-09-03T07:02:01Z');
SELECT (build_control.activate_wave('WAVE-ACTION-PROOF-001', 1, 1)).status;
RESET ROLE;

SELECT encode(sha256(convert_to('[]','UTF8')), 'hex') AS dep_sha \gset
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_wave_policy(
  'PROGRAM-ACTION-PROOF', 'WAVE-ACTION-PROOF-001', 1, 3,
  repeat('6',40), repeat('7',40), repeat('8',64), repeat('9',64)
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-ACTION-840', 'TEST-AUTH-ACTION-A', 1, '1.0.0',
  'PROGRAM-ACTION-PROOF', 'WAVE-ACTION-PROOF-001', 1, 'CTRL-840', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-840','file:race/leader'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 720
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-ACTION-841', 'TEST-AUTH-ACTION-B', 1, '1.0.0',
  'PROGRAM-ACTION-PROOF', 'WAVE-ACTION-PROOF-001', 1, 'CTRL-841', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-841','file:race/disjoint-a'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 720
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-ACTION-842', 'TEST-AUTH-ACTION-C', 1, '1.0.0',
  'PROGRAM-ACTION-PROOF', 'WAVE-ACTION-PROOF-001', 1, 'CTRL-842', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-842','file:race/disjoint-b'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 720
);
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-ACTION-843', 'TEST-AUTH-ACTION-D', 1, '1.0.0',
  'PROGRAM-ACTION-PROOF', 'WAVE-ACTION-PROOF-001', 1, 'CTRL-843', 1,
  'A_COORDINATOR_MUTATION', repeat('6',40), repeat('7',40),
  repeat('8',64), :'dep_sha', repeat('9',64),
  ARRAY['task:ctrl-843','file:race/leader/child'],
  clock_timestamp() - interval '1 minute',
  clock_timestamp() + interval '1 hour', 720
);
RESET ROLE;
SELECT 'ctrl003-action-setup-ok' AS ctrl003_race_setup_result;

SET ROLE veroxa_build_owner;
SELECT (build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-ACTION-840','PROGRAM-ACTION-PROOF','WAVE-ACTION-PROOF-001',1,'CTRL-840',1,
  'ATTEMPT-CTRL-840-ACTION','COORDINATOR-ACTION-A',1,'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-840','file:race/leader'],720,'coord-acquire:action-leader',repeat('a',64))).lease_id;
RESET ROLE;
CREATE ROLE ctrl004_test_issuer LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE ctrl004_test_actor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE ctrl004_test_attestor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE ctrl004_test_other LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS;
GRANT veroxa_action_issuer TO ctrl004_test_issuer;
GRANT veroxa_action_attestor TO ctrl004_test_attestor;
GRANT veroxa_action_actor TO ctrl004_test_actor,ctrl004_test_other;
INSERT INTO build_action.principals VALUES
 ('PRINCIPAL-TEST-ISSUER','ctrl004_test_issuer'::regrole,'ctrl004_test_issuer','issuer',true),
 ('PRINCIPAL-TEST-ACTOR','ctrl004_test_actor'::regrole,'ctrl004_test_actor','actor',true),
 ('PRINCIPAL-TEST-ATTESTOR','ctrl004_test_attestor'::regrole,'ctrl004_test_attestor','attestor',true);
SELECT 'ctrl004-setup-ok';
