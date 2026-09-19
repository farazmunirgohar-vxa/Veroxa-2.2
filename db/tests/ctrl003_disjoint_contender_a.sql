\set ON_ERROR_STOP on
\set VERBOSITY verbose
SELECT lease_id AS leader_lease_id, leader_fence_token AS leader_fence,
       fence_token AS leader_task_fence,
       coordinator_id AS leader_coordinator,
       attempt_id AS leader_attempt,
       runtime_generation AS leader_generation,
       authorization_record_id AS leader_auth,
       authorization_version AS leader_auth_version,
       action_class AS leader_action,
       lock_set_sha256 AS leader_lock_sha,
       task_id AS leader_task
FROM build_control.coordinator_leases
WHERE program_id = 'PROGRAM-COORD-RACE' AND leader_lease_id IS NULL
ORDER BY runtime_generation DESC LIMIT 1 \gset
\if :{?boundary_mutation}
  BEGIN;
  SET ROLE veroxa_build_owner;
  SELECT build_control.heartbeat_coordinator_lease(
    :'leader_lease_id', :'leader_task', :'leader_attempt', :leader_generation,
    :leader_fence, :leader_task_fence, :'leader_auth', :leader_auth_version,
    :'leader_action', :'leader_lock_sha', 120,
    :'boundary_idempotency_key', :'boundary_request_sha256'
  );
  SELECT pg_sleep(0.35);
  COMMIT;
  SELECT :'boundary_success_marker' AS result;
\elif :{?lease_race}
  BEGIN;
  SET ROLE veroxa_build_owner;
  SELECT (build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-RACE-831', :'leader_lease_id', 'PROGRAM-COORD-RACE',
    'WAVE-COORD-RACE-001', 1, 'CTRL-831', 1, 'ATTEMPT-CTRL-831-RACE',
    :'leader_coordinator', 1, :leader_fence, 'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-831','file:race/disjoint-a'], :lease_race_seconds,
    'coord-acquire:race-task-a', repeat('1',64)
  )).lease_id;
  SELECT pg_sleep(0.35);
  COMMIT;
  SELECT 'ctrl003-lease-race-contender-a-ok' AS result;
\else
  BEGIN;
  SET ROLE veroxa_build_owner;
  SELECT (build_control.acquire_coordinator_task_lease(
    'COORD-ADMISSION-RACE-831', :'leader_lease_id', 'PROGRAM-COORD-RACE',
    'WAVE-COORD-RACE-001', 1, 'CTRL-831', 1, 'ATTEMPT-CTRL-831-RACE',
    :'leader_coordinator', 1, :leader_fence, 'A_COORDINATOR_MUTATION',
    ARRAY['task:ctrl-831','file:race/disjoint-a'], 120,
    'coord-acquire:race-disjoint-a', repeat('d',64)
  )).lease_id;
  SELECT pg_sleep(0.4);
  COMMIT;
  SELECT 'ctrl003-disjoint-contender-a-ok' AS result;
\endif
