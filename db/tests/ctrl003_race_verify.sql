\set ON_ERROR_STOP on

DO $verify$
DECLARE
  leader_id text;
  prior_leader_id text;
BEGIN
  SELECT lease_id INTO leader_id
  FROM build_control.coordinator_leases
  WHERE program_id = 'PROGRAM-COORD-RACE' AND leader_lease_id IS NULL
  ORDER BY runtime_generation DESC LIMIT 1;
  SELECT resume_from_lease_id INTO prior_leader_id
  FROM build_control.coordinator_leases WHERE lease_id = leader_id;
  IF leader_id IS NULL
    OR (SELECT count(*) FROM build_control.coordinator_leases
        WHERE program_id = 'PROGRAM-COORD-RACE'
          AND leader_lease_id IS NULL) <> 2
    OR (SELECT runtime_generation FROM build_control.coordinator_leases
        WHERE lease_id = leader_id) <> 2
    OR (SELECT event_kind FROM build_control.coordinator_lease_heads
        WHERE lease_id = leader_id) <> 'fence'
    OR (SELECT event_kind FROM build_control.coordinator_lease_heads
        WHERE lease_id = prior_leader_id) <> 'superseded'
    OR NOT EXISTS (
      SELECT 1 FROM build_control.coordinator_lease_events
      WHERE lease_id = prior_leader_id AND event_kind = 'drain'
        AND checkpoint_boundary = 'BOUNDARY-RACE-DRAIN'
    )
    OR (SELECT count(*) FROM build_control.coordinator_leases
        WHERE leader_lease_id = prior_leader_id
          AND acquisition_idempotency_key IN (
            'coord-acquire:race-disjoint-a', 'coord-acquire:race-disjoint-b'
          )) <> 2
    OR NOT EXISTS (
      SELECT 1
      FROM build_control.coordinator_leases AS lease
      JOIN build_control.coordinator_lease_heads AS head USING (lease_id)
      WHERE lease.acquisition_idempotency_key IN (
        'coord-acquire:race-task-a', 'coord-acquire:race-task-b'
      ) AND head.event_kind = 'superseded'
    )
    OR NOT EXISTS (
      SELECT 1
      FROM build_control.coordinator_leases AS expired_attempt
      JOIN build_control.coordinator_lease_heads AS expired_head
        ON expired_head.lease_id = expired_attempt.lease_id
      JOIN build_control.coordinator_leases AS reacquired_attempt
        ON reacquired_attempt.task_id = expired_attempt.task_id
       AND reacquired_attempt.attempt_id = expired_attempt.attempt_id
       AND reacquired_attempt.runtime_generation
         = expired_attempt.runtime_generation
       AND reacquired_attempt.fence_token > expired_attempt.fence_token
      WHERE expired_attempt.acquisition_idempotency_key IN (
        'coord-acquire:race-task-a', 'coord-acquire:race-task-b'
      )
        AND reacquired_attempt.acquisition_idempotency_key
          = 'coord-acquire:race-disjoint-a'
        AND expired_head.event_kind = 'superseded'
        -- task_attempt_reacquisition_history
    )
    OR EXISTS (
      SELECT 1
      FROM build_control.coordinator_lock_claims AS left_claim
      JOIN build_control.coordinator_lock_claims AS right_claim
        ON left_claim.lease_id <> right_claim.lease_id
       AND left_claim.lock_identity = right_claim.lock_identity
      JOIN build_control.coordinator_leases AS left_lease
        ON left_lease.lease_id = left_claim.lease_id
      JOIN build_control.coordinator_leases AS right_lease
        ON right_lease.lease_id = right_claim.lease_id
      WHERE left_lease.program_id = 'PROGRAM-COORD-RACE'
        AND left_lease.runtime_generation = 2
        AND right_lease.runtime_generation = 2
    )
    OR EXISTS (
      SELECT 1 FROM build_control.coordinator_runtime_state
      WHERE program_id = 'PROGRAM-COORD-RACE' AND live
    )
    OR EXISTS (
      SELECT 1 FROM build_control.coordinator_lease_events
      WHERE idempotency_key = 'coord-event:race-stale-fence'
    )
  THEN
    RAISE EXCEPTION 'CTRL-003 race proof mismatch';
  END IF;
END;
$verify$;

SELECT 'ctrl003-race-verify-ok' AS ctrl003_race_verify_result;
