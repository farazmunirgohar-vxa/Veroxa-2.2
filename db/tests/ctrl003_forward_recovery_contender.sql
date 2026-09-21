\set ON_ERROR_STOP on
SELECT capacity_revision_id,paused_lease_id,
  (SELECT runtime_generation+1 FROM build_control.coordinator_leases l WHERE l.lease_id=r.paused_lease_id) new_generation,
  :'contender_key' idempotency_key
FROM build_control.coordinator_capacity_revisions r ORDER BY admitted_at DESC LIMIT 1 \gset
SELECT encode(sha256(convert_to(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',:new_generation,'lease_seconds',120,
  'idempotency_key',:'idempotency_key')::text,'UTF8')),'hex') request_sha \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',:new_generation,'lease_seconds',120,
  'idempotency_key',:'idempotency_key','request_sha256',:'request_sha'));
RESET SESSION AUTHORIZATION;
SELECT 'ctrl003f-contender-ok';
