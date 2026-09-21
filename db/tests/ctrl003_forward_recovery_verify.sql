\set ON_ERROR_STOP on
DO $$
DECLARE r build_control.coordinator_forward_recoveries; old_head build_control.coordinator_lease_events;
BEGIN
  SELECT * INTO r FROM build_control.coordinator_forward_recoveries;
  IF NOT FOUND OR (SELECT count(*) FROM build_control.coordinator_forward_recoveries)<>1
    OR r.new_runtime_generation<>r.old_runtime_generation+1 OR r.new_fence_token<=r.old_fence_token
  THEN RAISE EXCEPTION 'concurrent recovery did not produce one consecutive successor'; END IF;
  SELECT * INTO old_head FROM build_control.coordinator_lease_heads WHERE lease_id=r.paused_lease_id;
  IF old_head.event_kind<>'superseded' THEN RAISE EXCEPTION 'old lease not superseded'; END IF;
  IF (SELECT acquisition_idempotency_key FROM build_control.coordinator_leases
      WHERE lease_id=r.successor_lease_id) IS DISTINCT FROM r.lease_acquisition_key
    OR r.lease_acquisition_key !~ '^coord-acquire:[a-zA-Z0-9:_-]{3,180}$'
  THEN RAISE EXCEPTION 'successor lease acquisition key is not constraint-compatible or receipt-bound'; END IF;
  IF (SELECT array_agg(lock_identity ORDER BY lock_identity) FROM build_control.coordinator_lock_claims WHERE lease_id=r.paused_lease_id)
     IS DISTINCT FROM
     (SELECT array_agg(lock_identity ORDER BY lock_identity) FROM build_control.coordinator_lock_claims WHERE lease_id=r.successor_lease_id)
  THEN RAISE EXCEPTION 'exact canonical lock transfer failed'; END IF;
  IF NOT EXISTS(SELECT FROM build_control.coordinator_authority_revocations v
    JOIN build_control.coordinator_leases l ON l.authorization_record_id=v.authorization_record_id
      AND l.authorization_version=v.authorization_version AND l.task_id=v.task_id
    WHERE l.lease_id=r.paused_lease_id)
    OR (SELECT remaining_budget FROM build_control.coordinator_lease_events
        WHERE lease_id=r.paused_lease_id AND event_kind IN('drain','fence') ORDER BY sequence DESC LIMIT 1)<>0
  THEN RAISE EXCEPTION 'historical revoked authority or exhausted checkpoint changed'; END IF;
END $$;
SELECT 'ctrl003f-verify-ok';
