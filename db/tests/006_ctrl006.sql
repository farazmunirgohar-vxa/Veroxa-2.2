\set ON_ERROR_STOP on
\set VERBOSITY verbose
SET TIME ZONE 'UTC';
BEGIN;

CREATE FUNCTION pg_temp.assert_true(p boolean,p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p IS DISTINCT FROM true THEN RAISE EXCEPTION '%',p_message; END IF; END $$;
CREATE FUNCTION pg_temp.expect_23514(p_sql text,p_fragment text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE m text; BEGIN EXECUTE p_sql; RAISE EXCEPTION 'expected 23514';
EXCEPTION WHEN SQLSTATE '23514' THEN GET STACKED DIAGNOSTICS m=MESSAGE_TEXT;
  IF position(p_fragment IN m)=0 THEN RAISE EXCEPTION 'unexpected 23514: %',m; END IF; END $$;
CREATE FUNCTION pg_temp.expect_42501(p_sql text,p_fragment text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE m text; BEGIN EXECUTE p_sql; RAISE EXCEPTION 'expected 42501';
EXCEPTION WHEN SQLSTATE '42501' THEN GET STACKED DIAGNOSTICS m=MESSAGE_TEXT;
  IF position(p_fragment IN m)=0 THEN RAISE EXCEPTION 'unexpected 42501: %',m; END IF; END $$;
CREATE FUNCTION pg_temp.expect_22023(p_sql text,p_fragment text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE m text; BEGIN EXECUTE p_sql; RAISE EXCEPTION 'expected 22023';
EXCEPTION WHEN SQLSTATE '22023' THEN GET STACKED DIAGNOSTICS m=MESSAGE_TEXT;
  IF position(p_fragment IN m)=0 THEN RAISE EXCEPTION 'unexpected 22023: %',m; END IF; END $$;
CREATE FUNCTION pg_temp.expect_55000(p_sql text,p_fragment text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE m text; BEGIN EXECUTE p_sql; RAISE EXCEPTION 'expected 55000';
EXCEPTION WHEN SQLSTATE '55000' THEN GET STACKED DIAGNOSTICS m=MESSAGE_TEXT;
  IF position(p_fragment IN m)=0 THEN RAISE EXCEPTION 'unexpected 55000: %',m; END IF; END $$;

SELECT * FROM build_control.coordinator_leases
WHERE task_id='CTRL-850' AND attempt_id='ATTEMPT-CTRL005-850' \gset old_

SELECT jsonb_build_object(
  'request_id','REQUEST-CTRL006-UNKNOWN-001','authorization_id',g.authorization_id,'version',g.version,
  'issuer_id',g.issuer_id,'program_id',g.program_id,'gate_id',g.gate_id,'task_id',g.task_id,
  'task_version',g.task_version,'wave_id',g.wave_id,'control_epoch',g.control_epoch,
  'environment',g.environment,'system',g.system_name,'scope',g.scope,'action_name','synthetic.inspect',
  'action_class','A','parameters',jsonb_build_object('fixture_sha256',repeat('6',64)),
  'condition_version',1,'consent_id','NONE','coordinator',g.coordinator) request
FROM build_action.grants g WHERE authorization_id='AUTH-CTRL005-001' AND version=1 \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_action.decide(:'request'::jsonb)->>'state'='active','unresolved action reservation');
RESET SESSION AUTHORIZATION;
SELECT build_execution.sha256_json(request) unresolved_request_sha
FROM build_action.decisions WHERE request_id='REQUEST-CTRL006-UNKNOWN-001' \gset

-- The accepted CTRL005 race fixture intentionally leaves the live lease at its
-- acquired event.  That event has no checkpoint-only remaining_budget value,
-- so freeze the complete six-stage execution journal and the remaining
-- included test capacity before constructing any recovery payload.  Recovery
-- must consume this observed checkpoint; it must not invent/coalesce capacity.
SELECT build_execution.execution_journal_binding_sha256('EXEC-ATTEMPT-CTRL005-001') ctrl005_journal_binding \gset
SET ROLE veroxa_build_owner;
SELECT build_control.checkpoint_coordinator_lease(
  :'old_lease_id','CTRL-850','ATTEMPT-CTRL005-850',(:'old_runtime_generation')::bigint,
  (:'old_leader_fence_token')::bigint,(:'old_fence_token')::bigint,
  'TEST-AUTH-CTRL005-COORD-A',1,'A_COORDINATOR_MUTATION',:'old_lock_set_sha256',
  'BOUNDARY-EXEC-ATTEMPT-CTRL005-001',:'ctrl005_journal_binding',1,false,
  'coord-event:ctrl006-freeze-recovery-input',repeat('f',64));
RESET ROLE;
SELECT pg_temp.assert_true(
  (build_control.ctrl006_recovery_snapshot(:'old_lease_id')->>'remaining_budget')::integer=1
  AND build_control.ctrl006_recovery_snapshot(:'old_lease_id')->>'checkpoint_boundary'='BOUNDARY-EXEC-ATTEMPT-CTRL005-001'
  AND build_control.ctrl006_recovery_snapshot(:'old_lease_id')->>'checkpoint_payload_sha256'=:'ctrl005_journal_binding',
  'accepted live CTRL005 recovery input requires an observed non-null checkpoint budget');

-- Exercise a real APPLIED readback and consumed settlement while the accepted
-- coordinator/grant remains live, then roll the entire transaction fragment back.
SAVEPOINT applied_atomic_proof;
SELECT build_control.ctrl006_recovery_snapshot(:'old_lease_id') live_snapshot \gset
SELECT jsonb_build_object(
  'recovery_case_id','PENDING','original_task_id','CTRL-850','original_task_version',1,
  'original_attempt_id','ATTEMPT-CTRL005-850','prior_lease_id',:'old_lease_id',
  'prior_runtime_generation',(:'old_runtime_generation')::bigint,
  'prior_leader_fence_token',(:'old_leader_fence_token')::bigint,'prior_fence_token',(:'old_fence_token')::bigint,
  'prior_authorization_id','TEST-AUTH-CTRL005-COORD-A','prior_authorization_version',1,
  'prior_action_class','A_COORDINATOR_MUTATION','prior_lock_set_sha256',:'old_lock_set_sha256',
  'checkpoint_boundary',(:'live_snapshot'::jsonb)->>'execution_checkpoint_boundary',
  'checkpoint_payload_sha256',(:'live_snapshot'::jsonb)->>'execution_checkpoint_sha256',
  'valid_work_manifest_sha256',(:'live_snapshot'::jsonb)->>'execution_evidence_manifest_sha256',
  'failure_evidence_sha256',(:'live_snapshot'::jsonb)->>'execution_checkpoint_sha256',
  'dependency_sha256',(:'live_snapshot'::jsonb)->>'dependency_sha256',
  'compatibility_sha256',(:'live_snapshot'::jsonb)->>'compatibility_sha256',
  'candidate_sha256',(:'live_snapshot'::jsonb)->>'execution_candidate_sha256',
  'unresolved_action_request_id','REQUEST-CTRL006-UNKNOWN-001',
  'unresolved_action_idempotency_sha256',:'unresolved_request_sha','remaining_included_budget',
  ((:'live_snapshot'::jsonb)->>'remaining_budget')::integer,
  'included_capacity_revision',1,'authority_version',1,'failure_class','TRANSIENT',
  'failure_fingerprint_sha256','PENDING','strategy_revision',1,'strategy_sha256',repeat('6',64),
  'reproduction_sha256',repeat('7',64),'research_sha256',repeat('8',64),'contract_sha256',repeat('9',64),
  'gate_sha256',repeat('a',64),'quality_sha256',repeat('b',64),'security_sha256',repeat('c',64),
  'failure_domain_sha256',repeat('d',64),'next_action','COMPLETE_SUCCESSOR_HANDOFF',
  'disposition','COMPLETE_SUCCESSOR_HANDOFF','resume_condition_sha256',repeat('e',64),'request_sha256','PENDING') applied_case_draft \gset
SELECT jsonb_set(:'applied_case_draft'::jsonb,'{failure_fingerprint_sha256}',
  to_jsonb(build_execution.ctrl006_failure_fingerprint(:'applied_case_draft'::jsonb))) applied_case_fingerprinted \gset
SELECT build_execution.ctrl006_case_request_sha(:'applied_case_fingerprinted'::jsonb) applied_case_request_sha \gset
SELECT jsonb_set(jsonb_set(:'applied_case_fingerprinted'::jsonb,'{request_sha256}',to_jsonb(:'applied_case_request_sha'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'applied_case_request_sha')::text)) applied_case_payload \gset
SELECT pg_temp.assert_true(
  NOT EXISTS(SELECT FROM jsonb_each(:'applied_case_payload'::jsonb) x WHERE x.value='null'::jsonb)
  AND (:'applied_case_payload'::jsonb)->>'remaining_included_budget'='1'
  AND (:'applied_case_payload'::jsonb)->>'request_sha256'=build_execution.ctrl006_case_request_sha(:'applied_case_payload'::jsonb)
  AND (:'applied_case_payload'::jsonb)->>'recovery_case_id'='RECOVERY-CASE-'||build_execution.ctrl006_case_request_sha(:'applied_case_payload'::jsonb)
  AND (:'applied_case_payload'::jsonb)->>'failure_fingerprint_sha256'=build_execution.ctrl006_failure_fingerprint(:'applied_case_payload'::jsonb),
  'first recovery payload is fully non-null and canonically bound before open');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.open_recovery_case(:'applied_case_payload'::jsonb) applied_case_id \gset
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_action_target_readback(:'applied_case_id','APPLIED',repeat('a',64),
  'recovery-event:ctrl006-applied-readback') applied_readback_event \gset
RESET SESSION AUTHORIZATION;
SELECT jsonb_build_object('action_request_id','REQUEST-CTRL006-UNKNOWN-001',
  'action_idempotency_sha256',:'unresolved_request_sha','settlement_receipt_sha256',repeat('c',64),
  'callback_request_sha256','PENDING') applied_callback_draft \gset
SELECT jsonb_set(:'applied_callback_draft'::jsonb,'{callback_request_sha256}',
  to_jsonb(build_execution.sha256_json(:'applied_callback_draft'::jsonb-'callback_request_sha256'))) applied_callback \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.reconcile_uncertain_action(:'applied_case_id',:'applied_callback'::jsonb) applied_reconciliation \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(EXISTS(SELECT FROM build_action.settlements
    WHERE request_id='REQUEST-CTRL006-UNKNOWN-001' AND outcome='consumed' AND receipt_sha256=repeat('c',64))
  AND EXISTS(SELECT FROM build_execution.action_reconciliations
    WHERE recovery_case_id=:'applied_case_id' AND readback_class='APPLIED' AND settlement_outcome='consumed')
  AND EXISTS(SELECT FROM build_execution.recovery_events
    WHERE recovery_case_id=:'applied_case_id' AND event_kind='ACTION_RECONCILED'),
  'APPLIED consumed settlement is exact and atomic');
SELECT 'ctrl006-applied-settlement-ok';
ROLLBACK TO SAVEPOINT applied_atomic_proof;
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_action.settlements
    WHERE request_id='REQUEST-CTRL006-UNKNOWN-001')
  AND NOT EXISTS(SELECT FROM build_execution.recovery_cases
    WHERE recovery_case_id=:'applied_case_id'),
  'APPLIED transaction rollback removes settlement reconciliation and events');

-- Open from the immutable complete execution journal, then prove the accepted
-- CTRL005 closeout can advance the head and the CTRL006 successor consumer can
-- recover exactly once. The outer savepoint restores the live fixture for the
-- independent original-task-resume scenario below.
SAVEPOINT successor_positive_proof;
SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(:'applied_case_draft'::jsonb,
  '{unresolved_action_request_id}',to_jsonb('NONE'::text)),
  '{unresolved_action_idempotency_sha256}',to_jsonb('NONE'::text)),
  '{failure_fingerprint_sha256}',to_jsonb('PENDING'::text)),
  '{request_sha256}',to_jsonb('PENDING'::text)) successor_case_draft \gset
SELECT jsonb_set(:'successor_case_draft'::jsonb,'{failure_fingerprint_sha256}',
  to_jsonb(build_execution.ctrl006_failure_fingerprint(:'successor_case_draft'::jsonb))) successor_case_fingerprinted \gset
SELECT build_execution.ctrl006_case_request_sha(:'successor_case_fingerprinted'::jsonb) successor_case_request_sha \gset
SELECT jsonb_set(jsonb_set(:'successor_case_fingerprinted'::jsonb,'{request_sha256}',to_jsonb(:'successor_case_request_sha'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'successor_case_request_sha')::text)) successor_case_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.open_recovery_case(:'successor_case_payload'::jsonb) successor_case_id \gset
SELECT build_execution.close_execution_pass_atomic((:'live_snapshot'::jsonb)->>'execution_attempt_id') successor_pass_event \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns direct private outbox inspection');
SELECT o.outbox_id,e.event_id,e.event_sha256,e.successor_task_id,e.successor_task_version
FROM build_control.task_outbox_events o JOIN build_control.task_transition_events e USING(event_id)
WHERE e.task_id='CTRL-850' \gset recovered_
SELECT pg_temp.assert_true(
  build_control.ctrl006_recovery_snapshot(:'old_lease_id')->>'event_kind'='released'
  AND build_control.ctrl006_recovery_snapshot(:'old_lease_id')->'remaining_budget'='null'::jsonb,
  'accepted closeout exposes terminal released head with no checkpoint-only budget');
SELECT jsonb_build_object('execution_attempt_id',(:'live_snapshot'::jsonb)->>'execution_attempt_id',
  'outbox_id',:'recovered_outbox_id','event_id',:'recovered_event_id','event_sha256',:'recovered_event_sha256',
  'successor_task_id',:'recovered_successor_task_id','successor_task_version',(:'recovered_successor_task_version')::integer,
  'receipt_sha256',repeat('5',64),'request_sha256','PENDING') successor_handoff_draft \gset
SELECT jsonb_set(:'successor_handoff_draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'successor_handoff_draft'::jsonb-'request_sha256'))) successor_handoff \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before recovery mutations');
SELECT build_execution.append_recovery_event(:'successor_case_id',jsonb_build_object(
  'event_kind','OWNER_RELEASED','idempotency_key','recovery-event:ctrl006-successor-owner-release',
  'request_sha256',repeat('1',64),'evidence_sha256',repeat('2',64),
  'subject_id',:'old_lease_id','subject_sha256',repeat('3',64)));
SELECT build_execution.append_recovery_event(:'successor_case_id',jsonb_build_object(
  'event_kind','BASELINE_CONFIRMED','idempotency_key','recovery-event:ctrl006-successor-baseline',
  'request_sha256',repeat('4',64),'evidence_sha256',repeat('5',64),
  'subject_id','BASELINE-CTRL006-SUCCESSOR','subject_sha256',(:'live_snapshot'::jsonb)->>'execution_candidate_sha256'));
SELECT pg_temp.assert_true(build_execution.recovery_case_ready(:'successor_case_id'),
  'accepted passed head makes exact successor recovery reachable');
SAVEPOINT successor_receipt_crash;
SELECT build_execution.complete_recovered_successor_handoff(:'successor_case_id',:'successor_handoff'::jsonb);
ROLLBACK TO SAVEPOINT successor_receipt_crash;
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns post-crash successor evidence inspection');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.successor_outbox_receipts
    WHERE outbox_id=:'recovered_outbox_id')
  AND NOT EXISTS(SELECT FROM build_execution.recovery_handoff_links
    WHERE recovery_case_id=:'successor_case_id'),
  'crash before recovered successor receipt leaves no receipt or terminal link');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after post-crash successor evidence inspection');
SELECT build_execution.complete_recovered_successor_handoff(:'successor_case_id',:'successor_handoff'::jsonb) successor_receipt \gset
SELECT pg_temp.assert_true(build_execution.complete_recovered_successor_handoff(
  :'successor_case_id',:'successor_handoff'::jsonb)=:'successor_receipt',
  'successor handoff exact replay is read-only');
SELECT pg_temp.expect_55000(format('SELECT build_execution.append_recovery_event(%L,%L::jsonb)',
  :'successor_case_id',jsonb_build_object('event_kind','FAILURE_OBSERVED',
  'idempotency_key','recovery-event:ctrl006-after-terminal','request_sha256',repeat('9',64),
  'evidence_sha256',repeat('a',64),'subject_id','FAILURE-AFTER-TERMINAL','subject_sha256',repeat('b',64))),
  'terminal recovery chain is sealed');
SELECT 'ctrl006-successor-handoff-ok';
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT successor_positive_proof;

-- Accepted CTRL-003F recovers the true exhausted-capacity case without changing
-- the immutable zero checkpoint or revoked predecessor authority.
SAVEPOINT capacity_structural_hold_proof;
SET ROLE veroxa_build_owner;
SELECT build_control.pause_coordinator(
  :'old_lease_id','CTRL-850','ATTEMPT-CTRL005-850',(:'old_runtime_generation')::bigint,
  (:'old_leader_fence_token')::bigint,(:'old_fence_token')::bigint,
  'TEST-AUTH-CTRL005-COORD-A',1,'A_COORDINATOR_MUTATION',:'old_lock_set_sha256',
  'FENCE','BOUNDARY-CTRL006-ZERO-CAPACITY',repeat('0',64),0,false,
  'coord-event:ctrl006-zero-capacity-pause',repeat('1',64));
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority(
  'TEST-AUTH-CTRL005-COORD-A',1,'CTRL-850',repeat('8',64));
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL006-CAPACITY-FORWARD','TEST-AUTH-CTRL006-CAPACITY-R',1,'1.0.0',
  'PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-850',1,'A_COORDINATOR_MUTATION',
  repeat('2',40),repeat('3',40),(:'live_snapshot'::jsonb)->>'baseline_sha256',
  (:'live_snapshot'::jsonb)->>'dependency_sha256',(:'live_snapshot'::jsonb)->>'compatibility_sha256',
  ARRAY['task:ctrl-850','file:ctrl005/predecessor'],clock_timestamp()-interval '1 minute',
  clock_timestamp()+interval '1 hour',720);
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'old_lease_id',
  'successor_admission_id','COORD-ADMISSION-CTRL006-CAPACITY-FORWARD',
  'successor_principal_id','PRINCIPAL-TEST-ACTOR',
  'successor_coordinator_id','COORDINATOR-CTRL006-CAPACITY-FORWARD',
  'capacity_units',5,'old_checkpoint_sha256',repeat('0',64),
  'lock_set_sha256',:'old_lock_set_sha256')) capacity_forward_revision \gset
RESET SESSION AUTHORIZATION;
SELECT attestation_sha256 capacity_forward_attestation
FROM build_control.coordinator_capacity_revisions
WHERE capacity_revision_id=:'capacity_forward_revision' \gset
SELECT build_control.ctrl006_recovery_snapshot(:'old_lease_id') capacity_zero_snapshot \gset
SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(
  :'applied_case_draft'::jsonb,
  '{checkpoint_boundary}',to_jsonb('BOUNDARY-CTRL006-ZERO-CAPACITY'::text)),
  '{checkpoint_payload_sha256}',to_jsonb(repeat('0',64))),
  '{candidate_sha256}',to_jsonb((:'capacity_zero_snapshot'::jsonb)->>'baseline_sha256')),
  '{unresolved_action_request_id}',to_jsonb('NONE'::text)),
  '{unresolved_action_idempotency_sha256}',to_jsonb('NONE'::text)),
  '{remaining_included_budget}',to_jsonb(0)),
  '{failure_class}',to_jsonb('BUDGET_USAGE'::text)),
  '{disposition}',to_jsonb('HOLD_CAPACITY'::text)) capacity_zero_seed_a \gset
SELECT jsonb_set(jsonb_set(jsonb_set(:'capacity_zero_seed_a'::jsonb,
  '{next_action}',to_jsonb('WAIT_FOR_EXACT_RESOLUTION'::text)),
  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'capacity_zero_seed_a'::jsonb))),
  '{request_sha256}',to_jsonb('PENDING'::text)) capacity_zero_seed \gset
SELECT build_execution.ctrl006_case_request_sha(:'capacity_zero_seed'::jsonb) capacity_zero_request \gset
SELECT jsonb_set(jsonb_set(:'capacity_zero_seed'::jsonb,'{request_sha256}',to_jsonb(:'capacity_zero_request'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'capacity_zero_request')::text)) capacity_zero_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.open_recovery_case(:'capacity_zero_payload'::jsonb) capacity_zero_case \gset
SELECT build_execution.append_recovery_event(:'capacity_zero_case',jsonb_build_object(
  'event_kind','OWNER_RELEASED','idempotency_key','recovery-event:ctrl006-zero-capacity-owner-release',
  'request_sha256',repeat('1',64),'evidence_sha256',repeat('2',64),
  'subject_id',:'old_lease_id','subject_sha256',repeat('3',64)));
SELECT build_execution.append_recovery_event(:'capacity_zero_case',jsonb_build_object(
  'event_kind','BASELINE_CONFIRMED','idempotency_key','recovery-event:ctrl006-zero-capacity-baseline',
  'request_sha256',repeat('4',64),'evidence_sha256',repeat('5',64),
  'subject_id','BASELINE-CTRL006-ZERO-CAPACITY',
  'subject_sha256',(:'capacity_zero_snapshot'::jsonb)->>'baseline_sha256'));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.append_recovery_event(:'capacity_zero_case',jsonb_build_object(
  'event_kind','CAPACITY_RESTORED','idempotency_key','recovery-event:ctrl006-zero-capacity-attested-topup',
  'request_sha256',:'capacity_zero_request','evidence_sha256',repeat('e',64),
  'subject_id',:'capacity_forward_revision','subject_sha256',:'capacity_forward_attestation'));
SELECT build_execution.append_recovery_event(:'capacity_zero_case',jsonb_build_object(
  'event_kind','AUTHORITY_RESOLVED','idempotency_key','recovery-event:ctrl006-zero-capacity-successor-authority',
  'request_sha256',:'capacity_zero_request','evidence_sha256',repeat('e',64),
  'subject_id',:'capacity_forward_revision','subject_sha256',:'capacity_forward_attestation'));
RESET SESSION AUTHORIZATION;
SELECT jsonb_build_object('capacity_revision_id',:'capacity_forward_revision',
  'paused_lease_id',:'old_lease_id','new_runtime_generation',(:'old_runtime_generation')::bigint+1,
  'lease_seconds',300,'idempotency_key','coord-forward-recover:ctrl006-zero-capacity-resume',
  'request_sha256','PENDING') capacity_zero_resume_draft \gset
SELECT jsonb_set(:'capacity_zero_resume_draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'capacity_zero_resume_draft'::jsonb-'request_sha256'))) capacity_zero_resume \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_execution.recovery_case_ready(:'capacity_zero_case'),
  'actual remaining_budget=0 becomes ready only after exact accepted CTRL003F attestation pair');
SELECT build_execution.resume_recovery_case(:'capacity_zero_case',:'capacity_zero_resume'::jsonb) capacity_forward_lease \gset
SELECT build_execution.resume_recovery_case(:'capacity_zero_case',:'capacity_zero_resume'::jsonb)=:'capacity_forward_lease'
  capacity_forward_replay_ok \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(:'capacity_forward_replay_ok'::boolean
  AND EXISTS(SELECT FROM build_control.coordinator_leases
    WHERE lease_id=:'capacity_forward_lease' AND resume_from_lease_id=:'old_lease_id'
      AND runtime_generation=(:'old_runtime_generation')::bigint+1
      AND lock_set_sha256=:'old_lock_set_sha256'),
  'accepted CTRL003F atomically restores exhausted included capacity and exact locks');
SELECT 'ctrl006-capacity-forward-recovery-ok';
ROLLBACK TO SAVEPOINT capacity_structural_hold_proof;

-- The authority-hold route uses the same accepted forward API.  The old
-- revocation remains immutable while a distinct authenticated successor wins.
SAVEPOINT authority_structural_hold_proof;
SET ROLE veroxa_build_owner;
SELECT build_control.pause_coordinator(
  :'old_lease_id','CTRL-850','ATTEMPT-CTRL005-850',(:'old_runtime_generation')::bigint,
  (:'old_leader_fence_token')::bigint,(:'old_fence_token')::bigint,
  'TEST-AUTH-CTRL005-COORD-A',1,'A_COORDINATOR_MUTATION',:'old_lock_set_sha256',
  'FENCE','BOUNDARY-CTRL006-REVOKED-AUTHORITY',repeat('6',64),0,false,
  'coord-event:ctrl006-revoked-authority-pause',repeat('7',64));
RESET ROLE;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL006-AUTH-FORWARD','TEST-AUTH-CTRL006-AUTHORITY-R',1,'1.0.0',
  'PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-850',1,'A_COORDINATOR_MUTATION',
  repeat('2',40),repeat('3',40),(:'live_snapshot'::jsonb)->>'baseline_sha256',
  (:'live_snapshot'::jsonb)->>'dependency_sha256',(:'live_snapshot'::jsonb)->>'compatibility_sha256',
  ARRAY['task:ctrl-850','file:ctrl005/predecessor'],clock_timestamp()-interval '1 minute',
  clock_timestamp()+interval '1 hour',720);
SELECT build_control.revoke_coordinator_authority(
  'TEST-AUTH-CTRL005-COORD-A',1,'CTRL-850',repeat('8',64));
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_control.admit_coordinator_capacity_revision(jsonb_build_object(
  'paused_lease_id',:'old_lease_id',
  'successor_admission_id','COORD-ADMISSION-CTRL006-AUTH-FORWARD',
  'successor_principal_id','PRINCIPAL-TEST-ACTOR',
  'successor_coordinator_id','COORDINATOR-CTRL006-AUTH-FORWARD',
  'capacity_units',3,'old_checkpoint_sha256',repeat('6',64),
  'lock_set_sha256',:'old_lock_set_sha256')) authority_forward_revision \gset
RESET SESSION AUTHORIZATION;
SELECT attestation_sha256 authority_forward_attestation
FROM build_control.coordinator_capacity_revisions
WHERE capacity_revision_id=:'authority_forward_revision' \gset
SELECT build_control.ctrl006_recovery_snapshot(:'old_lease_id') authority_revoked_snapshot \gset
SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(
  :'applied_case_draft'::jsonb,
  '{checkpoint_boundary}',to_jsonb('BOUNDARY-CTRL006-REVOKED-AUTHORITY'::text)),
  '{checkpoint_payload_sha256}',to_jsonb(repeat('6',64))),
  '{candidate_sha256}',to_jsonb((:'authority_revoked_snapshot'::jsonb)->>'baseline_sha256')),
  '{unresolved_action_request_id}',to_jsonb('NONE'::text)),
  '{unresolved_action_idempotency_sha256}',to_jsonb('NONE'::text)),
  '{failure_class}',to_jsonb('AUTHORITY'::text)),
  '{disposition}',to_jsonb('HOLD_AUTHORITY'::text)) authority_revoked_seed_a \gset
SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(:'authority_revoked_seed_a'::jsonb,
  '{remaining_included_budget}',to_jsonb(0)),
  '{next_action}',to_jsonb('WAIT_FOR_EXACT_RESOLUTION'::text)),
  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'authority_revoked_seed_a'::jsonb))),
  '{request_sha256}',to_jsonb('PENDING'::text)) authority_revoked_seed \gset
SELECT build_execution.ctrl006_case_request_sha(:'authority_revoked_seed'::jsonb) authority_revoked_request \gset
SELECT jsonb_set(jsonb_set(:'authority_revoked_seed'::jsonb,'{request_sha256}',to_jsonb(:'authority_revoked_request'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'authority_revoked_request')::text)) authority_revoked_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.open_recovery_case(:'authority_revoked_payload'::jsonb) authority_revoked_case \gset
SELECT build_execution.append_recovery_event(:'authority_revoked_case',jsonb_build_object(
  'event_kind','OWNER_RELEASED','idempotency_key','recovery-event:ctrl006-revoked-authority-owner-release',
  'request_sha256',repeat('1',64),'evidence_sha256',repeat('2',64),
  'subject_id',:'old_lease_id','subject_sha256',repeat('3',64)));
SELECT build_execution.append_recovery_event(:'authority_revoked_case',jsonb_build_object(
  'event_kind','BASELINE_CONFIRMED','idempotency_key','recovery-event:ctrl006-revoked-authority-baseline',
  'request_sha256',repeat('4',64),'evidence_sha256',repeat('5',64),
  'subject_id','BASELINE-CTRL006-REVOKED-AUTHORITY',
  'subject_sha256',(:'authority_revoked_snapshot'::jsonb)->>'baseline_sha256'));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.append_recovery_event(:'authority_revoked_case',jsonb_build_object(
  'event_kind','AUTHORITY_RESOLVED','idempotency_key','recovery-event:ctrl006-revoked-authority-attested-reissue',
  'request_sha256',:'authority_revoked_request','evidence_sha256',repeat('e',64),
  'subject_id',:'authority_forward_revision','subject_sha256',:'authority_forward_attestation'));
SELECT build_execution.append_recovery_event(:'authority_revoked_case',jsonb_build_object(
  'event_kind','CAPACITY_RESTORED','idempotency_key','recovery-event:ctrl006-revoked-authority-capacity',
  'request_sha256',:'authority_revoked_request','evidence_sha256',repeat('e',64),
  'subject_id',:'authority_forward_revision','subject_sha256',:'authority_forward_attestation'));
RESET SESSION AUTHORIZATION;
SELECT jsonb_build_object('capacity_revision_id',:'authority_forward_revision',
  'paused_lease_id',:'old_lease_id','new_runtime_generation',(:'old_runtime_generation')::bigint+1,
  'lease_seconds',300,'idempotency_key','coord-forward-recover:ctrl006-revoked-authority-resume',
  'request_sha256','PENDING') authority_structural_resume_draft \gset
SELECT jsonb_set(:'authority_structural_resume_draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'authority_structural_resume_draft'::jsonb-'request_sha256'))) authority_structural_resume \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_execution.recovery_case_ready(:'authority_revoked_case'),
  'actually revoked old authority becomes ready only after exact accepted CTRL003F attestation pair');
SELECT build_execution.resume_recovery_case(:'authority_revoked_case',:'authority_structural_resume'::jsonb) authority_forward_lease \gset
SELECT build_execution.resume_recovery_case(:'authority_revoked_case',:'authority_structural_resume'::jsonb)=:'authority_forward_lease'
  authority_forward_replay_ok \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(:'authority_forward_replay_ok'::boolean
  AND EXISTS(SELECT FROM build_control.coordinator_leases
    WHERE lease_id=:'authority_forward_lease' AND resume_from_lease_id=:'old_lease_id'
      AND authorization_record_id='TEST-AUTH-CTRL006-AUTHORITY-R'
      AND runtime_generation=(:'old_runtime_generation')::bigint+1),
  'accepted CTRL003F preserves old revocation and installs authenticated successor authority');
SELECT 'ctrl006-authority-forward-recovery-ok';
ROLLBACK TO SAVEPOINT authority_structural_hold_proof;

SET ROLE veroxa_build_owner;
SELECT build_control.pause_coordinator(
  :'old_lease_id','CTRL-850','ATTEMPT-CTRL005-850',(:'old_runtime_generation')::bigint,
  (:'old_leader_fence_token')::bigint,(:'old_fence_token')::bigint,
  'TEST-AUTH-CTRL005-COORD-A',1,'A_COORDINATOR_MUTATION',:'old_lock_set_sha256',
  'FENCE','BOUNDARY-CTRL006-ACTION-ATTEMPTED',repeat('1',64),3,true,
  'coord-event:ctrl006-pause',repeat('2',64));
RESET ROLE;
SELECT build_control.ctrl006_recovery_snapshot(:'old_lease_id') snapshot \gset

SELECT jsonb_build_object(
  'recovery_case_id','PENDING','original_task_id','CTRL-850','original_task_version',1,
  'original_attempt_id','ATTEMPT-CTRL005-850','prior_lease_id',:'old_lease_id',
  'prior_runtime_generation',(:'old_runtime_generation')::bigint,
  'prior_leader_fence_token',(:'old_leader_fence_token')::bigint,'prior_fence_token',(:'old_fence_token')::bigint,
  'prior_authorization_id','TEST-AUTH-CTRL005-COORD-A','prior_authorization_version',1,
  'prior_action_class','A_COORDINATOR_MUTATION','prior_lock_set_sha256',:'old_lock_set_sha256',
  'checkpoint_boundary','BOUNDARY-CTRL006-ACTION-ATTEMPTED','checkpoint_payload_sha256',repeat('1',64),
  'valid_work_manifest_sha256',repeat('3',64),'failure_evidence_sha256',repeat('4',64),
  'dependency_sha256',(:'snapshot'::jsonb)->>'dependency_sha256',
  'compatibility_sha256',(:'snapshot'::jsonb)->>'compatibility_sha256',
  'candidate_sha256',(:'snapshot'::jsonb)->>'baseline_sha256',
  'unresolved_action_request_id','REQUEST-CTRL006-UNKNOWN-001',
  'unresolved_action_idempotency_sha256',:'unresolved_request_sha','remaining_included_budget',3,
  'included_capacity_revision',1,
  'authority_version',1,'failure_class','TRANSIENT','failure_fingerprint_sha256',repeat('5',64),
  'strategy_revision',1,'strategy_sha256',repeat('6',64),'reproduction_sha256',repeat('7',64),
  'research_sha256',repeat('8',64),'contract_sha256',repeat('9',64),'gate_sha256',repeat('a',64),
  'quality_sha256',repeat('b',64),'security_sha256',repeat('c',64),'failure_domain_sha256',repeat('d',64),
  'next_action','RESUME_ORIGINAL_TASK','disposition','RESUME_ORIGINAL_TASK',
  'resume_condition_sha256',repeat('e',64),'request_sha256','PENDING') case_draft \gset
SELECT jsonb_set(:'case_draft'::jsonb,'{failure_fingerprint_sha256}',
  to_jsonb(build_execution.ctrl006_failure_fingerprint(:'case_draft'::jsonb))) case_fingerprinted \gset
SELECT build_execution.ctrl006_case_request_sha(:'case_fingerprinted'::jsonb) case_request_sha \gset
SELECT jsonb_set(jsonb_set(:'case_fingerprinted'::jsonb,'{request_sha256}',to_jsonb(:'case_request_sha'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'case_request_sha')::text)) case_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.open_recovery_case(:'case_payload'::jsonb) case_id \gset
SELECT pg_temp.assert_true(build_execution.open_recovery_case(:'case_payload'::jsonb)=:'case_id','exact case replay');
SELECT pg_temp.assert_true(NOT build_execution.recovery_case_ready(:'case_id'),'uncertain action blocks resume');
SELECT pg_temp.expect_22023(format('SELECT build_execution.open_recovery_case(%L::jsonb)',
  jsonb_set(:'case_payload'::jsonb,'{failure_evidence_sha256}',to_jsonb(repeat('f',64)))),'malformed or noncanonical');

SELECT build_execution.append_recovery_event(:'case_id',jsonb_build_object(
  'event_kind','OWNER_RELEASED','idempotency_key','recovery-event:ctrl006-owner-released',
  'request_sha256',repeat('1',64),'evidence_sha256',repeat('2',64),
  'subject_id',:'old_lease_id','subject_sha256',repeat('3',64)));
SELECT build_execution.append_recovery_event(:'case_id',jsonb_build_object(
  'event_kind','BASELINE_CONFIRMED','idempotency_key','recovery-event:ctrl006-baseline',
  'request_sha256',repeat('4',64),'evidence_sha256',repeat('5',64),
  'subject_id','BASELINE-CTRL006','subject_sha256',(:'snapshot'::jsonb)->>'baseline_sha256'));
SELECT pg_temp.assert_true(NOT build_execution.recovery_case_ready(:'case_id'),'unbound readback must keep recovery blocked');
SELECT pg_temp.expect_42501(format('SELECT build_execution.append_recovery_event(%L,%L::jsonb)',:'case_id',jsonb_build_object(
  'event_kind','CHILD_REVIEW_ACCEPTED','idempotency_key','recovery-event:ctrl006-self-review',
  'request_sha256',repeat('6',64),'evidence_sha256',repeat('7',64),
  'subject_id','PRINCIPAL-TEST-ACTOR','subject_sha256',repeat('8',64))),'unauthenticated action principal');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns self-review denial evidence inspection');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_events
  WHERE recovery_case_id=:'case_id' AND event_kind='CHILD_REVIEW_ACCEPTED'),
  'authenticated child review required');

SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT pg_temp.expect_23514(format('SELECT build_execution.append_recovery_event(%L,%L::jsonb)',:'case_id',jsonb_build_object(
  'event_kind','AUTHORITY_RESOLVED','idempotency_key','recovery-event:ctrl006-wrong-authority-hold',
  'request_sha256',:'case_request_sha','evidence_sha256',repeat('e',64),
  'subject_id','TEST-AUTH-CTRL005-COORD-A','subject_sha256',repeat('8',64))),
  'forward recovery proof must bind exact authenticated successor authority and included zero-cost revision');
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(NOT build_execution.recovery_case_ready(:'case_id'),
  'typed authority hold remains blocked');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns typed-hold private evidence inspection');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_events
  WHERE recovery_case_id=:'case_id' AND event_kind='TRUTH_RIGHTS_RESOLVED'),
  'typed truth/rights hold remains blocked');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_events
  WHERE recovery_case_id=:'case_id' AND event_kind='SECURITY_RESOLVED'),
  'typed security hold remains blocked');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_events
  WHERE recovery_case_id=:'case_id' AND event_kind='CAPACITY_RESTORED'),
  'typed capacity hold remains blocked');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after typed-hold private evidence inspection');

SAVEPOINT event_crash;
SELECT build_execution.append_recovery_event(:'case_id',jsonb_build_object(
  'event_kind','FAILURE_OBSERVED','idempotency_key','recovery-event:ctrl006-rollback',
  'request_sha256',repeat('9',64),'evidence_sha256',repeat('a',64),
  'subject_id','FAILURE-CTRL006','subject_sha256',repeat('b',64)));
ROLLBACK TO SAVEPOINT event_crash;
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns event-rollback private evidence inspection');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_events
  WHERE idempotency_key='recovery-event:ctrl006-rollback'),'transaction rollback preserves no partial recovery state');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after event-rollback private evidence inspection');

-- A deterministic defect requires an actual bounded repair plus an independent
-- authenticated review bound to the same request, repair event, and candidate.
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns deterministic fingerprint derivation');
SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(:'case_payload'::jsonb,
  '{unresolved_action_request_id}',to_jsonb('NONE'::text)),
  '{unresolved_action_idempotency_sha256}',to_jsonb('NONE'::text)),
  '{failure_class}',to_jsonb('DETERMINISTIC_DEFECT'::text)),
  '{strategy_revision}',to_jsonb(2)),
  '{strategy_sha256}',to_jsonb(repeat('f',64))),
  '{reproduction_sha256}',to_jsonb(repeat('0',64))) deterministic_seed \gset
SELECT jsonb_set(jsonb_set(jsonb_set(:'deterministic_seed'::jsonb,
  '{research_sha256}',to_jsonb(repeat('1',64))),
  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'deterministic_seed'::jsonb))),
  '{request_sha256}',to_jsonb('PENDING'::text)) deterministic_fingerprinted \gset
SELECT build_execution.ctrl006_case_request_sha(:'deterministic_fingerprinted'::jsonb) deterministic_request \gset
SELECT jsonb_set(jsonb_set(:'deterministic_fingerprinted'::jsonb,'{request_sha256}',to_jsonb(:'deterministic_request'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'deterministic_request')::text)) deterministic_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before deterministic recovery mutations');
SELECT build_execution.open_recovery_case(:'deterministic_payload'::jsonb) deterministic_case \gset
SELECT build_execution.append_recovery_event(:'deterministic_case',jsonb_build_object(
  'event_kind','OWNER_RELEASED','idempotency_key','recovery-event:ctrl006-deterministic-owner-release',
  'request_sha256',repeat('1',64),'evidence_sha256',repeat('2',64),
  'subject_id',:'old_lease_id','subject_sha256',repeat('3',64)));
SELECT build_execution.append_recovery_event(:'deterministic_case',jsonb_build_object(
  'event_kind','BASELINE_CONFIRMED','idempotency_key','recovery-event:ctrl006-deterministic-baseline',
  'request_sha256',repeat('4',64),'evidence_sha256',repeat('5',64),
  'subject_id','BASELINE-CTRL006-DETERMINISTIC','subject_sha256',(:'snapshot'::jsonb)->>'baseline_sha256'));
SELECT build_execution.append_recovery_event(:'deterministic_case',jsonb_build_object(
  'event_kind','CHILD_REPAIR_RECORDED','idempotency_key','recovery-event:ctrl006-deterministic-repair',
  'request_sha256',repeat('6',64),'evidence_sha256',repeat('7',64),
  'subject_id','CHILD-REPAIR-CTRL006-FOCUSED','subject_sha256',repeat('8',64))) repair_event \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_attestor',
  'harness identity owns deterministic review binding hash');
SELECT build_execution.sha256_json(jsonb_build_object(
  'recovery_case_id',:'deterministic_case','reviewer_principal_id','PRINCIPAL-TEST-ATTESTOR',
  'repair_event_id',:'repair_event','repair_sha256',repeat('8',64),
  'candidate_sha256',(:'snapshot'::jsonb)->>'baseline_sha256','review_request_sha256',repeat('6',64))) deterministic_review_subject_sha \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_attestor',
  'attestor identity restored before deterministic review event');
SELECT build_execution.append_recovery_event(:'deterministic_case',jsonb_build_object(
  'event_kind','CHILD_REVIEW_ACCEPTED','idempotency_key','recovery-event:ctrl006-deterministic-review',
  'request_sha256',repeat('6',64),'evidence_sha256',(:'snapshot'::jsonb)->>'baseline_sha256',
  'subject_id','CHILD-REVIEW-'||substr(:'repair_event',16),
  'subject_sha256',:'deterministic_review_subject_sha'));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_execution.recovery_case_ready(:'deterministic_case'),
  'repeated deterministic defect requires a materially different strategy and independent child review');
SELECT 'ctrl006-child-review-ok';

SAVEPOINT applied_readback_path;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_action_target_readback(:'case_id','APPLIED',repeat('6',64),
  'recovery-event:ctrl006-paused-applied-readback');
RESET SESSION AUTHORIZATION;
SELECT jsonb_build_object('action_request_id','REQUEST-CTRL006-UNKNOWN-001',
  'action_idempotency_sha256',:'unresolved_request_sha',
  'settlement_receipt_sha256',repeat('c',64),'callback_request_sha256','PENDING') applied_draft \gset
SELECT jsonb_set(:'applied_draft'::jsonb,'{callback_request_sha256}',
  to_jsonb(build_execution.sha256_json(:'applied_draft'::jsonb-'callback_request_sha256'))) applied_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_23514(format('SELECT build_execution.reconcile_uncertain_action(%L,%L::jsonb)',
  :'case_id',:'applied_payload'),'CTRL-004 settlement did not bind reconciliation');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_action.settlements
    WHERE request_id='REQUEST-CTRL006-UNKNOWN-001')
  AND NOT EXISTS(SELECT FROM build_execution.action_reconciliations WHERE recovery_case_id=:'case_id'),
  'APPLIED denial cannot create phantom consumed settlement');
ROLLBACK TO SAVEPOINT applied_readback_path;
SET SESSION AUTHORIZATION ctrl004_test_actor;

SAVEPOINT conflict_readback_path;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_action_target_readback(:'case_id','CONFLICT',repeat('7',64),
  'recovery-event:ctrl006-conflict-readback');
RESET SESSION AUTHORIZATION;
SELECT jsonb_build_object('action_request_id','REQUEST-CTRL006-UNKNOWN-001',
  'action_idempotency_sha256',:'unresolved_request_sha',
  'settlement_receipt_sha256','NONE','callback_request_sha256','PENDING') conflict_draft \gset
SELECT jsonb_set(:'conflict_draft'::jsonb,'{callback_request_sha256}',
  to_jsonb(build_execution.sha256_json(:'conflict_draft'::jsonb-'callback_request_sha256'))) conflict_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.reconcile_uncertain_action(:'case_id',:'conflict_payload'::jsonb);
SELECT pg_temp.assert_true(NOT build_execution.recovery_case_ready(:'case_id'),'CONFLICT readback remains typed hold');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_action.settlements
  WHERE request_id='REQUEST-CTRL006-UNKNOWN-001'),'CONFLICT readback never settles or retries');
ROLLBACK TO SAVEPOINT conflict_readback_path;
SET SESSION AUTHORIZATION ctrl004_test_actor;

RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_action_target_readback(:'case_id','NOT_APPLIED',repeat('8',64),
  'recovery-event:ctrl006-not-applied-readback');
RESET SESSION AUTHORIZATION;
SELECT jsonb_build_object('action_request_id','REQUEST-CTRL006-UNKNOWN-001',
  'action_idempotency_sha256',:'unresolved_request_sha',
  'settlement_receipt_sha256',repeat('e',64),'callback_request_sha256','PENDING') reconciliation_draft \gset
SELECT jsonb_set(:'reconciliation_draft'::jsonb,'{callback_request_sha256}',
  to_jsonb(build_execution.sha256_json(:'reconciliation_draft'::jsonb-'callback_request_sha256'))) reconciliation_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.reconcile_uncertain_action(:'case_id',:'reconciliation_payload'::jsonb) reconciliation_sha \gset
SELECT pg_temp.assert_true(build_execution.reconcile_uncertain_action(:'case_id',:'reconciliation_payload'::jsonb)=:'reconciliation_sha','exact reconciliation replay');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns changed reconciliation hash');
SELECT jsonb_set(jsonb_set(:'reconciliation_payload'::jsonb,'{settlement_receipt_sha256}',to_jsonb(repeat('f',64))),
  '{callback_request_sha256}',to_jsonb(build_execution.sha256_json(jsonb_set(:'reconciliation_payload'::jsonb,
    '{settlement_receipt_sha256}',to_jsonb(repeat('f',64)))-'callback_request_sha256'))) changed_reconciliation \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before changed reconciliation denial');
SELECT pg_temp.expect_23514(format('SELECT build_execution.reconcile_uncertain_action(%L,%L::jsonb)',
  :'case_id',:'changed_reconciliation'),'changed action reconciliation replay');
SELECT pg_temp.assert_true(build_execution.recovery_case_ready(:'case_id'),'readback and old owner release make recovery ready');
RESET SESSION AUTHORIZATION;

SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_authority(
  'COORD-ADMISSION-CTRL006-850','TEST-AUTH-CTRL005-COORD-A',2,'1.0.1',
  'PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-850',1,'A_COORDINATOR_MUTATION',
  repeat('2',40),repeat('3',40),(:'snapshot'::jsonb)->>'baseline_sha256',
  (:'snapshot'::jsonb)->>'dependency_sha256',(:'snapshot'::jsonb)->>'compatibility_sha256',
  ARRAY['task:ctrl-850','file:ctrl005/predecessor'],clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',720);
RESET ROLE;

SELECT jsonb_build_object('new_admission_id','COORD-ADMISSION-CTRL006-850','coordinator_id','COORDINATOR-CTRL006',
  'new_runtime_generation',2,'new_lock_claims',jsonb_build_array('file:ctrl005/predecessor','task:ctrl-850'),
  'lease_seconds',300,'idempotency_key','coord-acquire:ctrl006-recovery-resume','request_sha256','PENDING') resume_draft \gset
SELECT jsonb_set(:'resume_draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'resume_draft'::jsonb-'request_sha256'))) resume_payload \gset
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns drift resume hash');
SELECT jsonb_set(jsonb_set(:'resume_payload'::jsonb,'{new_lock_claims}',
  '["file:ctrl005/predecessor","task:ctrl-850","task:drift"]'::jsonb),'{request_sha256}',
  to_jsonb(build_execution.sha256_json(jsonb_set(:'resume_payload'::jsonb,'{new_lock_claims}',
  '["file:ctrl005/predecessor","task:ctrl-850","task:drift"]'::jsonb)-'request_sha256'))) drift_resume \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before drift denial');
SELECT pg_temp.expect_23514(format('SELECT build_execution.resume_recovery_case(%L,%L::jsonb)',
  :'case_id',:'drift_resume'),'new lock claims do not equal frozen recovery lock set');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns lock-drift private evidence inspection');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_handoff_links
  WHERE recovery_case_id=:'case_id'),'lock-set drift blocks recovery resume');
SELECT jsonb_build_object('execution_attempt_id','EXEC-ATTEMPT-CTRL005-001','outbox_id','OUTBOX-NONE',
  'event_id','EVENT-NONE','event_sha256',repeat('1',64),'successor_task_id','CTRL-851',
  'successor_task_version',1,'receipt_sha256',repeat('2',64),'request_sha256','PENDING') wrong_route_handoff_draft \gset
SELECT jsonb_set(:'wrong_route_handoff_draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'wrong_route_handoff_draft'::jsonb-'request_sha256'))) wrong_route_handoff \gset
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns wrong-route handoff hash');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after lock-drift private evidence inspection');
SAVEPOINT successor_crash;
SELECT pg_temp.expect_55000(format('SELECT build_execution.complete_recovered_successor_handoff(%L,%L::jsonb)',
  :'case_id',:'wrong_route_handoff'::jsonb),'recovery case is not ready for successor handoff');
ROLLBACK TO SAVEPOINT successor_crash;
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns wrong-route crash private evidence inspection');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.successor_outbox_receipts
  WHERE outbox_id='OUTBOX-NONE'),'wrong-route successor crash creates no receipt');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after wrong-route crash private evidence inspection');
SELECT build_execution.resume_recovery_case(:'case_id',:'resume_payload'::jsonb) resumed_lease_id \gset
SELECT pg_temp.assert_true(build_execution.resume_recovery_case(:'case_id',:'resume_payload'::jsonb)=:'resumed_lease_id','exact resume replay');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(NOT build_control.coordinator_runtime_live(:'old_lease_id'),'stale lease remains excluded');
SELECT pg_temp.assert_true(build_control.coordinator_runtime_live(:'resumed_lease_id'),'new generation is live');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM build_execution.recovery_cases
  WHERE recovery_case_id=:'case_id'),'changed recovery case replay is rejected without duplicate');
SELECT pg_temp.assert_true(EXISTS(SELECT FROM build_execution.recovery_events
  WHERE recovery_case_id=:'case_id' AND event_kind='OWNER_RELEASED'),'old owner release is durable');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_execution.recovery_events
  WHERE recovery_case_id=:'case_id' AND event_kind='CHILD_REVIEW_ACCEPTED'
    AND actor_principal_id='PRINCIPAL-TEST-ACTOR'),'reviewer self-PASS is impossible');

\ir ctrl006_catalog_readback.sql
ROLLBACK;
SELECT 'ctrl006-integration-sql-ok';
