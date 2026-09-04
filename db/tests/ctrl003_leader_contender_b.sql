\set ON_ERROR_STOP on
\set VERBOSITY verbose
BEGIN;
SET ROLE veroxa_build_owner;
SELECT (build_control.acquire_coordinator_leader(
  'COORD-ADMISSION-RACE-830', 'PROGRAM-COORD-RACE',
  'WAVE-COORD-RACE-001', 1, 'CTRL-830', 1,
  'ATTEMPT-CTRL-830-RACE', 'COORDINATOR-RACE-B', 1,
  'A_COORDINATOR_MUTATION', ARRAY['task:ctrl-830','file:race/leader'],
  120, 'coord-acquire:race-leader-b', repeat('b',64)
)).lease_id;
SELECT pg_sleep(0.35);
COMMIT;
SELECT 'ctrl003-leader-contender-b-ok' AS result;
