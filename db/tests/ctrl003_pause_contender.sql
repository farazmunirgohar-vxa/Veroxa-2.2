\set ON_ERROR_STOP on
SELECT lease.lease_id AS leader_lease_id,
       lease.attempt_id AS leader_attempt,
       lease.runtime_generation AS leader_generation,
       lease.leader_fence_token AS leader_fence,
       lease.fence_token AS leader_task_fence,
       lease.coordinator_id AS leader_coordinator,
       lease.authorization_record_id AS leader_auth,
       lease.authorization_version AS leader_auth_version,
       lease.action_class AS leader_action,
       lease.lock_set_sha256 AS leader_lock_sha,
       lease.task_id AS leader_task
FROM build_control.coordinator_leases AS lease
WHERE lease.program_id = 'PROGRAM-COORD-RACE'
  AND lease.leader_lease_id IS NULL
ORDER BY lease.runtime_generation DESC LIMIT 1 \gset
SET ROLE veroxa_build_owner;
\if :{?resume_phase}
  SELECT (build_control.resume_coordinator(
    :'leader_lease_id', :'leader_task', :'leader_attempt', :leader_generation,
    :leader_fence, :leader_task_fence, :'leader_auth', :leader_auth_version,
    :'leader_action', :'leader_lock_sha', 'COORD-ADMISSION-RACE-830',
    :'leader_coordinator', :leader_generation + 1,
    ARRAY['task:ctrl-830','file:race/leader'], 120, repeat('3',64), true,
    'coord-acquire:race-resume', repeat('4',64)
  )).lease_id;
  SELECT 'ctrl003-race-resume-ok' AS result;
\elif :{?fence_phase}
  SELECT build_control.pause_coordinator(
    :'leader_lease_id', :'leader_task', :'leader_attempt', :leader_generation,
    :leader_fence, :leader_task_fence, :'leader_auth', :leader_auth_version,
    :'leader_action', :'leader_lock_sha', 'FENCE',
    'BOUNDARY-RACE-FENCE', repeat('5',64), 1, false,
    'coord-event:race-fence', repeat('6',64)
  );
  SELECT 'ctrl003-fence-contender-ok' AS result;
\else
  SELECT build_control.pause_coordinator(
    :'leader_lease_id', :'leader_task', :'leader_attempt', :leader_generation,
    :leader_fence, :leader_task_fence, :'leader_auth', :leader_auth_version,
    :'leader_action', :'leader_lock_sha', 'DRAIN',
    'BOUNDARY-RACE-DRAIN', repeat('1',64), 2, false,
    'coord-event:race-drain', repeat('2',64)
  );
  SELECT 'ctrl003-pause-contender-ok' AS result;
\endif
