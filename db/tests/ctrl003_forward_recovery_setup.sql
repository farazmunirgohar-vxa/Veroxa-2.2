\set ON_ERROR_STOP on
\set VERBOSITY verbose

-- Establish the authenticated included zero-cost revision for the recovery proof.

-- ctrl004_setup supplies a real accepted CTRL-003 leader and authenticated test principals.
SELECT l.lease_id old_lease_id,l.runtime_generation old_generation,l.leader_fence_token old_leader_fence,
  l.fence_token old_fence,l.lock_set_sha256 old_lock_sha,a.dependency_sha256 old_dependency_sha,
  a.compatibility_sha256 old_compatibility_sha,a.source_commit old_source_commit,a.source_tree old_source_tree,
  h.checkpoint_payload_sha256 old_checkpoint_sha
FROM build_control.coordinator_leases l
JOIN build_control.coordinator_authority_admissions a ON a.admission_id=l.admission_id
JOIN build_control.coordinator_lease_heads h USING(lease_id)
WHERE l.task_id='CTRL-840' AND l.leader_lease_id IS NULL
ORDER BY l.runtime_generation DESC LIMIT 1 \gset

SET ROLE veroxa_build_owner;
SELECT build_control.pause_coordinator(
  :'old_lease_id','CTRL-840','ATTEMPT-CTRL-840-ACTION',:old_generation,
  :old_leader_fence,:old_fence,'TEST-AUTH-ACTION-A',1,'A_COORDINATOR_MUTATION',
  :'old_lock_sha','FENCE','BOUNDARY-CTRL003F-ZERO',repeat('b',64),0,false,
  'coord-event:ctrl003f-zero',repeat('c',64));
RESET ROLE;

SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority('TEST-AUTH-ACTION-A',1,'CTRL-840',repeat('d',64));
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-ACTION-840-RECOVERY','TEST-AUTH-ACTION-R',1,'1.0.0',
  'PROGRAM-ACTION-PROOF','WAVE-ACTION-PROOF-001',1,'CTRL-840',1,
  'A_COORDINATOR_MUTATION',:'old_source_commit',:'old_source_tree',repeat('8',64),
  :'old_dependency_sha',:'old_compatibility_sha',ARRAY['task:ctrl-840','file:race/leader'],
  clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',720);
RESET ROLE;

SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'old_lease_id','successor_admission_id','COORD-ADMISSION-ACTION-840-RECOVERY',
  'successor_principal_id','PRINCIPAL-TEST-ACTOR','successor_coordinator_id','COORDINATOR-CTRL003F-SUCCESSOR',
  'capacity_units',1,'old_checkpoint_sha256',repeat('b',64),'lock_set_sha256',:'old_lock_sha')) capacity_revision_id \gset
RESET SESSION AUTHORIZATION;

-- The forward path must delegate current authority, dependency, task, wave,
-- policy and eligibility checks to accepted coordinator_assert_admission.
-- A transaction-local successor revocation exercises that canonical denial
-- without changing the durable accepted fixture.
SELECT (SELECT runtime_generation+1 FROM build_control.coordinator_leases
        WHERE lease_id=:'old_lease_id') stale_generation \gset
SELECT encode(sha256(convert_to(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'old_lease_id',
  'new_runtime_generation',:stale_generation,'lease_seconds',120,
  'idempotency_key','coord-forward-recover:ctrl003f-stale-admission')::text,'UTF8')),'hex') stale_request_sha \gset
BEGIN;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority('TEST-AUTH-ACTION-R',1,'CTRL-840',repeat('9',64));
RESET ROLE;
SAVEPOINT stale_admission_attempt;
SET SESSION AUTHORIZATION ctrl004_test_actor;
\set ON_ERROR_STOP off
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'old_lease_id',
  'new_runtime_generation',:stale_generation,'lease_seconds',120,
  'idempotency_key','coord-forward-recover:ctrl003f-stale-admission',
  'request_sha256',:'stale_request_sha'));
\set stale_admission_sqlstate :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT stale_admission_attempt;
RESET SESSION AUTHORIZATION;
ROLLBACK;
SELECT :'stale_admission_sqlstate'='55000' stale_admission_denied \gset
\if :stale_admission_denied
\else
  SELECT 1/0 AS ctrl003f_stale_admission_not_denied;
\endif

-- Inject a failure at receipt insertion, after the function has attempted the
-- supersession event, successor lease, lock claims, and resumed event. The
-- statement must roll every durable row back atomically.
SELECT (SELECT runtime_generation+1 FROM build_control.coordinator_leases
        WHERE lease_id=:'old_lease_id') rollback_generation \gset
SELECT encode(sha256(convert_to(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'old_lease_id',
  'new_runtime_generation',:rollback_generation,'lease_seconds',120,
  'idempotency_key','coord-forward-recover:ctrl003f-rollback')::text,'UTF8')),'hex') rollback_request_sha \gset
CREATE FUNCTION pg_temp.ctrl003f_fail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'CTRL003F injected receipt failure' USING ERRCODE='Z03F1'; END $$;
CREATE TRIGGER ctrl003f_injected_receipt_failure
  BEFORE INSERT ON build_control.coordinator_forward_recoveries
  FOR EACH ROW EXECUTE FUNCTION pg_temp.ctrl003f_fail_receipt();
SET SESSION AUTHORIZATION ctrl004_test_actor;
\set ON_ERROR_STOP off
SELECT build_control.forward_recover_coordinator(jsonb_build_object(
  'capacity_revision_id',:'capacity_revision_id','paused_lease_id',:'old_lease_id',
  'new_runtime_generation',:rollback_generation,'lease_seconds',120,
  'idempotency_key','coord-forward-recover:ctrl003f-rollback',
  'request_sha256',:'rollback_request_sha'));
\set rollback_sqlstate :SQLSTATE
\set ON_ERROR_STOP on
RESET SESSION AUTHORIZATION;
DROP TRIGGER ctrl003f_injected_receipt_failure ON build_control.coordinator_forward_recoveries;
DROP FUNCTION pg_temp.ctrl003f_fail_receipt();
SELECT :'rollback_sqlstate'='Z03F1'
  AND NOT EXISTS(SELECT FROM build_control.coordinator_forward_recoveries)
  AND NOT EXISTS(SELECT FROM build_control.coordinator_leases WHERE resume_from_lease_id=:'old_lease_id')
  AND (SELECT event_kind IN('drain','fence') FROM build_control.coordinator_lease_heads
       WHERE lease_id=:'old_lease_id') rollback_atomic \gset
\if :rollback_atomic
\else
  SELECT 1/0 AS ctrl003f_injected_rollback_failed;
\endif

SELECT CASE WHEN EXISTS(SELECT FROM build_control.coordinator_authority_revocations
  WHERE authorization_record_id='TEST-AUTH-ACTION-A' AND authorization_version=1 AND task_id='CTRL-840')
  AND (SELECT remaining_budget=0 FROM build_control.coordinator_lease_heads WHERE lease_id=:'old_lease_id')
  AND (SELECT resource_class='INCLUDED_ZERO_COST' AND additional_spend_usd_micros=0
       FROM build_control.coordinator_capacity_revisions WHERE capacity_revision_id=:'capacity_revision_id')
  THEN 'ctrl003f-rollback-ok ctrl003f-setup-ok' ELSE 'ctrl003f-setup-failed' END;
