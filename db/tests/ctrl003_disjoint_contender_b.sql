\set ON_ERROR_STOP on
\set VERBOSITY verbose
SELECT lease_id AS leader_lease_id, leader_fence_token AS leader_fence,
       coordinator_id AS leader_coordinator
FROM build_control.coordinator_leases
WHERE program_id = 'PROGRAM-COORD-RACE' AND leader_lease_id IS NULL
ORDER BY runtime_generation DESC LIMIT 1 \gset
\if :{?lease_race}
  BEGIN;
  SET ROLE veroxa_build_owner;
  SELECT (build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-RACE-831', :'leader_lease_id', 'PROGRAM-COORD-RACE',
    'WAVE-COORD-RACE-001', 1, 'CTRL-831', 1, 'ATTEMPT-CTRL-831-RACE',
    :'leader_coordinator', 1, :leader_fence, 'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-831','file:race/disjoint-a'], :lease_race_seconds,
    'coord-acquire:race-task-b', repeat('2',64)
  )).lease_id;
  SELECT pg_sleep(0.35);
  COMMIT;
  SELECT 'ctrl003-lease-race-contender-b-ok' AS result;
\else
  BEGIN;
  SET ROLE veroxa_build_owner;
  SELECT (build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-RACE-832', :'leader_lease_id', 'PROGRAM-COORD-RACE',
    'WAVE-COORD-RACE-001', 1, 'CTRL-832', 1, 'ATTEMPT-CTRL-832-RACE',
    :'leader_coordinator', 1, :leader_fence, 'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-832','file:race/disjoint-b'], 120,
    'coord-acquire:race-disjoint-b', repeat('e',64)
  )).lease_id;
  SELECT pg_sleep(0.4);
  COMMIT;
  SELECT 'ctrl003-disjoint-contender-b-ok' AS result;
\endif
