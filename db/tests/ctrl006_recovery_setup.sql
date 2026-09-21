\set ON_ERROR_STOP on
BEGIN;
SELECT * FROM build_control.coordinator_leases
WHERE task_id='CTRL-850' AND attempt_id='ATTEMPT-CTRL005-850' \gset old_

SELECT jsonb_build_object(
  'request_id','REQUEST-CTRL006-CONCURRENT-001','authorization_id',g.authorization_id,'version',g.version,
  'issuer_id',g.issuer_id,'program_id',g.program_id,'gate_id',g.gate_id,'task_id',g.task_id,
  'task_version',g.task_version,'wave_id',g.wave_id,'control_epoch',g.control_epoch,
  'environment',g.environment,'system',g.system_name,'scope',g.scope,'action_name','synthetic.inspect',
  'action_class','A','parameters',jsonb_build_object('fixture_sha256',repeat('6',64)),
  'condition_version',1,'consent_id','NONE','coordinator',g.coordinator) concurrent_request
FROM build_action.grants g WHERE authorization_id='AUTH-CTRL005-001' AND version=1 \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT CASE WHEN build_action.decide(:'concurrent_request'::jsonb)->>'state'='active' THEN 1 ELSE 0 END concurrent_decision_ok \gset
RESET SESSION AUTHORIZATION;
\if :concurrent_decision_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'concurrent recovery action reservation failed'; END $$;
\endif
SELECT build_execution.sha256_json(request) concurrent_request_sha
FROM build_action.decisions WHERE request_id='REQUEST-CTRL006-CONCURRENT-001' \gset
SET ROLE veroxa_build_owner;
SELECT build_control.pause_coordinator(
  :'old_lease_id','CTRL-850','ATTEMPT-CTRL005-850',(:'old_runtime_generation')::bigint,
  (:'old_leader_fence_token')::bigint,(:'old_fence_token')::bigint,
  'TEST-AUTH-CTRL005-COORD-A',1,'A_COORDINATOR_MUTATION',:'old_lock_set_sha256',
  'DRAIN','BOUNDARY-CTRL006-CONCURRENT-RECOVERY',repeat('1',64),2,false,
  'coord-event:ctrl006-concurrency-pause',repeat('2',64));
RESET ROLE;
SELECT build_control.ctrl006_recovery_snapshot(:'old_lease_id') snapshot \gset
SELECT jsonb_build_object(
  'recovery_case_id','PENDING','original_task_id','CTRL-850','original_task_version',1,
  'original_attempt_id','ATTEMPT-CTRL005-850','prior_lease_id',:'old_lease_id',
  'prior_runtime_generation',(:'old_runtime_generation')::bigint,
  'prior_leader_fence_token',(:'old_leader_fence_token')::bigint,'prior_fence_token',(:'old_fence_token')::bigint,
  'prior_authorization_id','TEST-AUTH-CTRL005-COORD-A','prior_authorization_version',1,
  'prior_action_class','A_COORDINATOR_MUTATION','prior_lock_set_sha256',:'old_lock_set_sha256',
  'checkpoint_boundary','BOUNDARY-CTRL006-CONCURRENT-RECOVERY','checkpoint_payload_sha256',repeat('1',64),
  'valid_work_manifest_sha256',repeat('3',64),'failure_evidence_sha256',repeat('4',64),
  'dependency_sha256',(:'snapshot'::jsonb)->>'dependency_sha256',
  'compatibility_sha256',(:'snapshot'::jsonb)->>'compatibility_sha256',
  'candidate_sha256',(:'snapshot'::jsonb)->>'baseline_sha256',
  'unresolved_action_request_id','REQUEST-CTRL006-CONCURRENT-001',
  'unresolved_action_idempotency_sha256',:'concurrent_request_sha',
  'remaining_included_budget',2,'included_capacity_revision',1,
  'authority_version',1,'failure_class','TRANSIENT',
  'failure_fingerprint_sha256',repeat('5',64),'strategy_revision',1,'strategy_sha256',repeat('6',64),
  'reproduction_sha256',repeat('7',64),'research_sha256',repeat('8',64),'contract_sha256',repeat('9',64),
  'gate_sha256',repeat('a',64),'quality_sha256',repeat('b',64),'security_sha256',repeat('c',64),
  'failure_domain_sha256',repeat('d',64),'next_action','RESUME_ORIGINAL_TASK',
  'disposition','RESUME_ORIGINAL_TASK','resume_condition_sha256',repeat('e',64),'request_sha256','PENDING') draft \gset
SELECT jsonb_set(:'draft'::jsonb,'{failure_fingerprint_sha256}',
  to_jsonb(build_execution.ctrl006_failure_fingerprint(:'draft'::jsonb))) fingerprinted \gset
SELECT build_execution.ctrl006_case_request_sha(:'fingerprinted'::jsonb) request_sha \gset
SELECT jsonb_set(jsonb_set(:'fingerprinted'::jsonb,'{request_sha256}',to_jsonb(:'request_sha'::text)),
  '{recovery_case_id}',to_jsonb(('RECOVERY-CASE-'||:'request_sha')::text)) payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.open_recovery_case(:'payload'::jsonb) case_id \gset
SELECT build_execution.append_recovery_event(:'case_id',jsonb_build_object(
  'event_kind','OWNER_RELEASED','idempotency_key','recovery-event:ctrl006-concurrent-owner-release',
  'request_sha256',repeat('1',64),'evidence_sha256',repeat('2',64),
  'subject_id',:'old_lease_id','subject_sha256',repeat('3',64)));
SELECT build_execution.append_recovery_event(:'case_id',jsonb_build_object(
  'event_kind','BASELINE_CONFIRMED','idempotency_key','recovery-event:ctrl006-concurrent-baseline',
  'request_sha256',repeat('4',64),'evidence_sha256',repeat('5',64),
  'subject_id','BASELINE-CTRL006','subject_sha256',(:'snapshot'::jsonb)->>'baseline_sha256'));
RESET SESSION AUTHORIZATION;
COMMIT;
SELECT 'ctrl006-recovery-setup-ok';
