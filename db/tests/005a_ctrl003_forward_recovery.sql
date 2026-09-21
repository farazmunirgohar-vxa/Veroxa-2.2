\set ON_ERROR_STOP on
\set VERBOSITY verbose

-- Matrix: canonical replay, changed replay, untrusted request hash,
-- exact-integer input, stale writer, injected atomic rollback (setup),
-- concurrent distinct successors, PUBLIC denial and row security.
SELECT r.capacity_revision_id,r.paused_lease_id,r.new_runtime_generation,
  r.lease_seconds,r.idempotency_key,r.request_sha256,
  r.old_runtime_generation,r.old_fence_token,r.lock_set_sha256,
  l.leader_fence_token,cr.successor_admission_id,cr.successor_principal_id,
  cr.successor_coordinator_id,cr.capacity_units,cr.old_checkpoint_sha256 AS old_checkpoint_sha
FROM build_control.coordinator_forward_recoveries r
JOIN build_control.coordinator_leases l ON l.lease_id=r.paused_lease_id
JOIN build_control.coordinator_capacity_revisions cr USING(capacity_revision_id) \gset
SELECT encode(sha256(convert_to(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',:new_runtime_generation,'lease_seconds',(:lease_seconds+1),
  'idempotency_key',:'idempotency_key')::text,'UTF8')),'hex') changed_request_sha \gset

-- Exact canonical replay succeeds without a second successor.
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',:new_runtime_generation,'lease_seconds',:lease_seconds,
  'idempotency_key',:'idempotency_key','request_sha256',:'request_sha256'));

-- A changed lease with a recomputed hash is a changed replay.
\set ON_ERROR_STOP off
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',:new_runtime_generation,'lease_seconds',(:lease_seconds+1),
  'idempotency_key',:'idempotency_key','request_sha256',:'changed_request_sha'));
\set changed_replay_state :SQLSTATE

-- A caller-supplied hash that is not derived from the canonical request fails.
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',:new_runtime_generation,'lease_seconds',:lease_seconds,
  'idempotency_key',:'idempotency_key','request_sha256',repeat('f',64)));
\set untrusted_hash_state :SQLSTATE

-- JSON numerics must be exact positive integers, never rounded casts.
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'paused_lease_id',
  'new_runtime_generation',(:new_runtime_generation+0.5),'lease_seconds',:lease_seconds,
  'idempotency_key','coord-forward-recover:ctrl003f-fractional',
  'request_sha256',repeat('0',64)));
\set fractional_recovery_state :SQLSTATE
\set ON_ERROR_STOP on
RESET SESSION AUTHORIZATION;

SET SESSION AUTHORIZATION ctrl004_test_issuer;
-- Exact capacity-revision replay remains stable after the old head is superseded.
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'paused_lease_id','successor_admission_id',:'successor_admission_id',
  'successor_principal_id',:'successor_principal_id',
  'successor_coordinator_id',:'successor_coordinator_id',
  'capacity_units',:capacity_units,'old_checkpoint_sha256',:'old_checkpoint_sha',
  'lock_set_sha256',:'lock_set_sha256'));
\set ON_ERROR_STOP off
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'paused_lease_id','successor_admission_id',:'successor_admission_id',
  'successor_principal_id',:'successor_principal_id',
  'successor_coordinator_id',:'successor_coordinator_id',
  'capacity_units',(:capacity_units+1),'old_checkpoint_sha256',:'old_checkpoint_sha',
  'lock_set_sha256',:'lock_set_sha256'));
\set changed_revision_state :SQLSTATE
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'paused_lease_id',
  'successor_admission_id','COORD-ADMISSION-ACTION-840-RECOVERY',
  'successor_principal_id','PRINCIPAL-TEST-ACTOR',
  'successor_coordinator_id','COORDINATOR-CTRL003F-SUCCESSOR',
  'capacity_units',1.5,
  'old_checkpoint_sha256',:'old_checkpoint_sha',
  'lock_set_sha256',:'lock_set_sha256'));
\set fractional_capacity_state :SQLSTATE
\set ON_ERROR_STOP on
RESET SESSION AUTHORIZATION;

-- A stale snapshot capable transaction is rejected before capacity replay or
-- mutable predecessor state can be read, even for an otherwise exact replay.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT count(*) FROM build_control.coordinator_capacity_revisions;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SAVEPOINT stale_snapshot_capacity_replay;
\set ON_ERROR_STOP off
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'paused_lease_id','successor_admission_id',:'successor_admission_id',
  'successor_principal_id',:'successor_principal_id',
  'successor_coordinator_id',:'successor_coordinator_id',
  'capacity_units',:capacity_units,'old_checkpoint_sha256',:'old_checkpoint_sha',
  'lock_set_sha256',:'lock_set_sha256'));
\set stale_snapshot_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT stale_snapshot_capacity_replay;
RESET SESSION AUTHORIZATION;
ROLLBACK;

-- The historical writer remains fenced after successor publication.
SET ROLE veroxa_build_owner;
\set ON_ERROR_STOP off
SELECT build_control.checkpoint_coordinator_lease(
  :'paused_lease_id','CTRL-840','ATTEMPT-CTRL-840-ACTION',:old_runtime_generation,
  :leader_fence_token,:old_fence_token,'TEST-AUTH-ACTION-A',1,
  'A_COORDINATOR_MUTATION',:'lock_set_sha256','BOUNDARY-STALE',repeat('1',64),0,false,
  'coord-event:stale-ctrl003f',repeat('2',64));
\set stale_writer_state :SQLSTATE
\set ON_ERROR_STOP on
RESET ROLE;

SELECT :'changed_replay_state'='23514'
  AND :'untrusted_hash_state'='22023'
  AND :'fractional_recovery_state'='22023'
  AND :'changed_revision_state'='23514'
  AND :'fractional_capacity_state'='22023'
  AND :'stale_snapshot_state'='0A000'
  AND :'stale_writer_state'='55000'
  AND (SELECT count(*)=1 FROM build_control.coordinator_forward_recoveries)
  AS ctrl003f_behavior_ok \gset
\if :ctrl003f_behavior_ok
\else
  SELECT 1/0 AS ctrl003f_behavior_matrix_failed;
\endif
SELECT 'ctrl003f-postgres-ok';
