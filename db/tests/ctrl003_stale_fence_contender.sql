\set ON_ERROR_STOP on
\set VERBOSITY verbose
-- ctrl003-stale-fence-contender-expected-denial
SELECT lease.lease_id AS child_lease_id, lease.attempt_id AS child_attempt,
       lease.leader_fence_token AS leader_fence,
       lease.fence_token AS child_fence,
       lease.authorization_record_id AS child_auth,
       lease.authorization_version AS child_auth_version,
       lease.action_class AS child_action,
       lease.lock_set_sha256 AS child_lock_sha,
       lease.task_id AS child_task
FROM build_control.coordinator_leases AS lease
WHERE lease.program_id = 'PROGRAM-COORD-RACE'
  AND lease.leader_lease_id IS NOT NULL
ORDER BY lease.task_id LIMIT 1 \gset
SET ROLE veroxa_build_owner;
SELECT build_control.heartbeat_coordinator_lease(
  :'child_lease_id', :'child_task', :'child_attempt', 1,
  :leader_fence, :child_fence + 1, :'child_auth', :child_auth_version,
  :'child_action', :'child_lock_sha', 120,
  'coord-event:race-stale-fence', repeat('f',64)
);
