\set ON_ERROR_STOP on
\set VERBOSITY verbose
-- ctrl003-overlap-contender-expected-denial
SELECT lease_id AS leader_lease_id, leader_fence_token AS leader_fence,
       coordinator_id AS leader_coordinator
FROM build_control.coordinator_leases
WHERE program_id = 'PROGRAM-COORD-RACE' AND leader_lease_id IS NULL
ORDER BY runtime_generation DESC LIMIT 1 \gset
SET ROLE veroxa_build_owner;
SELECT build_control.acquire_coordinator_task_lease(
  'COORD-ADMISSION-RACE-833', :'leader_lease_id', 'PROGRAM-COORD-RACE',
  'WAVE-COORD-RACE-001', 1, 'CTRL-833', 1, 'ATTEMPT-CTRL-833-RACE',
  :'leader_coordinator', 1, :leader_fence, 'A_COORDINATOR_MUTATION',
  ARRAY['task:ctrl-833','file:race/leader/child'], 120,
  'coord-acquire:race-overlap', repeat('c',64)
);
