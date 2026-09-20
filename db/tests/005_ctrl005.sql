\set ON_ERROR_STOP on
\set VERBOSITY verbose
SET TIME ZONE 'UTC';
BEGIN;
\ir ctrl004_helpers.sql

CREATE FUNCTION pg_temp.execution_snapshot() RETURNS text LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog AS $$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'attempts',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY execution_attempt_id),'[]') FROM build_execution.execution_attempts x),
    'journal',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY execution_attempt_id,stage_ordinal),'[]') FROM build_execution.execution_action_journal x),
    'verifications',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY execution_attempt_id),'[]') FROM build_execution.execution_verifications x),
    'closeouts',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY execution_attempt_id),'[]') FROM build_execution.execution_closeout_links x),
    'receipts',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY outbox_id),'[]') FROM build_execution.successor_outbox_receipts x)
  )::text,'UTF8')),'hex')
$$;
CREATE FUNCTION pg_temp.fail_boundary() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'CTRL005 fault boundary %',TG_TABLE_NAME USING ERRCODE='P5005'; END $$;
CREATE FUNCTION pg_temp.assert_preclose(p_label text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog AS $$
BEGIN
  IF build_control.coordinator_runtime_live((SELECT coordinator_lease_id FROM build_execution.execution_attempts WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001')) IS DISTINCT FROM true
    OR (SELECT version<>1 OR status<>'planned' FROM build_control.task_heads WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_control.task_pass_authorization_bindings WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_control.task_pass_closeouts WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_control.task_evidence_admissions WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_control.task_lock_releases WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_control.current_state_invalidations WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_control.task_transition_events WHERE task_id='CTRL-850')
    OR EXISTS(SELECT FROM build_execution.execution_closeout_links WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001') THEN
    RAISE EXCEPTION '% left partial closeout state',p_label; END IF;
END $$;

-- Complete disposable predecessor fixture with an exact planned predecessor and
-- dependent planned successor. Existing migrations/functions are not modified.
SET ROLE veroxa_build_owner;
INSERT INTO build_control.control_owners(owner_id,owner_kind,database_principal,display_name,created_at)
VALUES('OWNER-CTRL005-TEST','founder','veroxa_build_owner','CTRL005 disposable proof owner','2026-09-20T00:00:00Z');
INSERT INTO build_control.program_identities VALUES('PROGRAM-CTRL005-PROOF','ctrl005-atomic-pass-proof',1,'2026-09-20T00:00:01Z');
INSERT INTO build_control.program_versions(program_id,version,status,recorded_at) VALUES('PROGRAM-CTRL005-PROOF',1,'active','2026-09-20T00:00:02Z');
INSERT INTO build_control.gate_identities VALUES('GATE-850','PROGRAM-CTRL005-PROOF',1,'ctrl005-proof','2026-09-20T00:00:03Z');
INSERT INTO build_control.gate_versions(gate_id,version,status,recorded_at) VALUES('GATE-850',1,'active','2026-09-20T00:00:04Z');
INSERT INTO build_control.wave_identities VALUES('WAVE-CTRL005-001','PROGRAM-CTRL005-PROOF',1,'2026-09-20T00:00:05Z');
INSERT INTO build_control.wave_versions(wave_id,version,status,frozen,recorded_at) VALUES('WAVE-CTRL005-001',1,'draft',false,'2026-09-20T00:00:06Z');
INSERT INTO build_control.task_identities(task_id,gate_id,wave_id,control_epoch,intent_key,deterministic_priority,deterministic_order,eligible_after,created_at) VALUES
 ('CTRL-850','GATE-850','WAVE-CTRL005-001',1,'ctrl005-predecessor',1,1,'2026-09-20T00:00:00Z','2026-09-20T00:00:07Z'),
 ('CTRL-851','GATE-850','WAVE-CTRL005-001',1,'ctrl005-successor',2,2,'2026-09-20T00:00:00Z','2026-09-20T00:00:08Z'),
 ('CTRL-852','GATE-850','WAVE-CTRL005-001',1,'ctrl005-independent-child-proof',3,3,'2026-09-20T00:00:00Z','2026-09-20T00:00:08Z');
INSERT INTO build_control.task_versions(task_id,version,status,recorded_at) VALUES
 ('CTRL-850',1,'planned','2026-09-20T00:00:09Z'),('CTRL-851',1,'planned','2026-09-20T00:00:10Z'),
 ('CTRL-852',1,'planned','2026-09-20T00:00:10Z');
INSERT INTO build_control.task_dependencies(task_id,depends_on_task_id,created_at) VALUES('CTRL-851','CTRL-850','2026-09-20T00:00:11Z');
INSERT INTO build_control.gate_exit_criteria VALUES('EXIT-CTRL005-001','GATE-850',1,'CTRL005 successor projection proof',true,'2026-09-20T00:00:12Z');
INSERT INTO build_control.gate_exit_coverage VALUES('EXIT-CTRL005-001','CTRL-850','2026-09-20T00:00:13Z');
INSERT INTO build_control.task_locks(lock_id,task_id,lock_key,acquired_at) VALUES
 ('LOCK-CTRL-850-SOURCE','CTRL-850','repository:ctrl005-proof','2026-09-20T00:00:14Z'),
 ('LOCK-CTRL-852-SOURCE','CTRL-852','repository:ctrl005-helper-proof','2026-09-20T00:00:14Z');
SELECT (build_control.activate_wave('WAVE-CTRL005-001',1,1)).status;

INSERT INTO build_control.record_identities(record_id,record_kind,created_by_owner_id,created_at) VALUES
 ('TEST-AUTH-CTRL005-PASS','authorization','OWNER-CTRL005-TEST','2026-09-20T00:00:15Z'),
 ('CS-CTRL005-001','current_state','OWNER-CTRL005-TEST','2026-09-20T00:00:16Z');
INSERT INTO build_control.record_versions(record_id,version,record_kind,owner_id,status,recorded_at,effective_at,payload) VALUES
 ('TEST-AUTH-CTRL005-PASS',1,'authorization','OWNER-CTRL005-TEST','active','2026-09-20T00:00:17Z','2026-09-20T00:00:17Z',jsonb_build_object(
   'issuer_owner_id','OWNER-CTRL005-TEST','action_class','B','systems',jsonb_build_array('Veroxa Build OS'),
   'environments',jsonb_build_array('disposable-test'),'allowed_actions',jsonb_build_array('close_task_pass_atomic'),
   'exclusions',jsonb_build_array('Product OS','production','merge'),'limits',jsonb_build_object('atomic_closeouts',1),
   'conditions',jsonb_build_object('task_id','CTRL-850','successor_task_id','CTRL-851','wave_id','WAVE-CTRL005-001','control_epoch','1'),
   'valid_from','2026-09-01T00:00:00Z','expires_at','2099-01-01T00:00:00Z','rollback_plan','Rollback complete CTRL005 proof transaction.')),
 ('CS-CTRL005-001',1,'current_state','OWNER-CTRL005-TEST','verified','2026-09-20T00:00:18Z','2026-09-20T00:00:18Z',jsonb_build_object(
   'observed_at','2026-09-20T00:00:18Z','user_timezone','UTC','observer_owner_id','OWNER-CTRL005-TEST',
   'observations','[]'::jsonb,'unresolved_unknowns','[]'::jsonb,'limitations',jsonb_build_array('Disposable CTRL005 proof only.')));
RESET ROLE;
SELECT max(record_sha256) FILTER(WHERE record_id='TEST-AUTH-CTRL005-PASS') pass_auth_sha,
 max(record_sha256) FILTER(WHERE record_id='CS-CTRL005-001') current_state_sha
FROM build_control.record_versions \gset
SELECT build_control.coordinator_dependency_sha256('CTRL-850') dep850,
  build_control.coordinator_dependency_sha256('CTRL-851') dep851,
  build_control.coordinator_dependency_sha256('CTRL-852') dep852 \gset

SET ROLE veroxa_build_identity_admin;
SELECT build_control.admit_coordinator_wave_policy('PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,2,repeat('2',40),repeat('3',40),repeat('4',64),repeat('5',64));
SELECT build_control.admit_coordinator_authority(
 'COORD-ADMISSION-CTRL005-850','TEST-AUTH-CTRL005-COORD-A',1,'1.0.0','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-850',1,
 'A_COORDINATOR_MUTATION',repeat('2',40),repeat('3',40),repeat('4',64),:'dep850',repeat('5',64),
 ARRAY['task:ctrl-850','file:ctrl005/predecessor'],clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',720);
SELECT build_control.admit_coordinator_authority(
 'COORD-ADMISSION-CTRL005-851','TEST-AUTH-CTRL005-COORD-B',1,'1.0.0','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-851',1,
 'A_COORDINATOR_MUTATION',repeat('2',40),repeat('3',40),repeat('4',64),:'dep851',repeat('5',64),
 ARRAY['task:ctrl-851','file:ctrl005/successor'],clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',720);
SELECT build_control.admit_coordinator_authority(
 'COORD-ADMISSION-CTRL005-852','TEST-AUTH-CTRL005-COORD-C',1,'1.0.0','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-852',1,
 'A_COORDINATOR_MUTATION',repeat('2',40),repeat('3',40),repeat('4',64),:'dep852',repeat('5',64),
 ARRAY['task:ctrl-852','file:ctrl005/helper'],clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',720);
RESET ROLE;

SET ROLE veroxa_build_owner;
SELECT (build_control.acquire_coordinator_leader(
 'COORD-ADMISSION-CTRL005-850','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-850',1,
 'ATTEMPT-CTRL005-850','COORDINATOR-CTRL005',1,'A_COORDINATOR_MUTATION',ARRAY['task:ctrl-850','file:ctrl005/predecessor'],720,
 'coord-acquire:ctrl005-leader',repeat('6',64))).lease_id leader_lease_id \gset
RESET ROLE;
SELECT * FROM build_control.coordinator_leases WHERE lease_id=:'leader_lease_id' \gset leader_

SELECT jsonb_build_object('authorization_id','AUTH-CTRL005-001','version',1,'issuer_id','PRINCIPAL-TEST-ISSUER','actor_id','PRINCIPAL-TEST-ACTOR',
 'program_id','PROGRAM-CTRL005-PROOF','gate_id','GATE-850','task_id','CTRL-850','task_version',1,'wave_id','WAVE-CTRL005-001','control_epoch',1,
 'environment','disposable','system','disposable-build-test','scope','fixture:ctrl005','allowed_actions',jsonb_build_array('synthetic.inspect'),'excluded_actions','[]'::jsonb,
 'budget_limit',10,'valid_from',to_char(clock_timestamp()-interval '1 minute','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 'expires_at',to_char(clock_timestamp()+interval '30 minutes','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 'coordinator',jsonb_build_object('lease_id',l.lease_id,'attempt_id',l.attempt_id,'runtime_generation',l.runtime_generation,
   'leader_fence_token',l.leader_fence_token,'fence_token',l.fence_token,'authorization_id',l.authorization_record_id,
   'authorization_version',l.authorization_version,'action_class',l.action_class,'lock_set_sha256',l.lock_set_sha256,
   'source_commit',a.source_commit,'source_tree',a.source_tree),'rollback','cancel-reservation-no-external-effect')::text grant_json
FROM build_control.coordinator_leases l JOIN build_control.coordinator_authority_admissions a USING(admission_id) WHERE l.lease_id=:'leader_lease_id' \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(:'grant_json'::jsonb);
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-CTRL005-001',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('7',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_action.decide(pg_temp.base_request('AUTH-CTRL005-001','REQUEST-CTRL005-001'))->>'state'='active','exact action reservation');
RESET SESSION AUTHORIZATION;

SELECT jsonb_build_object(
 'execution_attempt_id','EXEC-ATTEMPT-CTRL005-001','task_id','CTRL-850','planned_task_version',1,'candidate_task_version',2,
 'successor_task_id','CTRL-851','successor_task_version',1,'wave_id','WAVE-CTRL005-001','control_epoch',1,
 'coordinator_lease_id',l.lease_id,'coordinator_attempt_id',l.attempt_id,'runtime_generation',l.runtime_generation,
 'leader_fence_token',l.leader_fence_token,'fence_token',l.fence_token,'coordinator_authorization_id',l.authorization_record_id,
 'coordinator_authorization_version',l.authorization_version,'coordinator_action_class',l.action_class,'lock_set_sha256',l.lock_set_sha256,
 'action_authorization_id','AUTH-CTRL005-001','action_authorization_version',1,'action_request_id','REQUEST-CTRL005-001',
 'candidate_source_commit',repeat('8',40),'candidate_source_tree',repeat('9',40),'candidate_sha256',repeat('a',64),'evidence_manifest_sha256',repeat('b',64),
 'pass_authorization_record_id','TEST-AUTH-CTRL005-PASS','pass_authorization_version',1,'pass_authorization_semantic_version','1.0.0',
 'pass_authorization_record_sha256',:'pass_auth_sha','evidence_id','EVIDENCE-CTRL005-001','workflow_run_id',5005,'workflow_job_id',50051,
 'current_state_record_id','CS-CTRL005-001','current_state_version',1,'current_state_semantic_version','1.0.0',
 'current_state_record_sha256',:'current_state_sha','intent_sha256',repeat('c',64))::text attempt_json
FROM build_control.coordinator_leases l WHERE l.lease_id=:'leader_lease_id' \gset

SAVEPOINT stale_successor_admission;
SET ROLE veroxa_build_owner;
INSERT INTO build_control.task_versions(task_id,version,status,supersedes_version,supersession_reason)
VALUES('CTRL-851',2,'verified_candidate',1,'stale-head admission proof');
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_execution_attempt(%L::jsonb)',:'attempt_json'),'55000:successor is not exact planned head');
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT stale_successor_admission;

SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.record_execution_attempt(:'attempt_json'::jsonb);
SELECT pg_temp.assert_true(build_execution.record_execution_attempt(:'attempt_json'::jsonb)='EXEC-ATTEMPT-CTRL005-001','exact attempt replay');
SELECT pg_temp.expect_failure(format('SELECT build_execution.record_execution_attempt(%L::jsonb)',(:'attempt_json'::jsonb)||'{"candidate_task_version":3}'),'23514:changed execution attempt replay');
SELECT pg_temp.expect_failure($q$SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','ACTION_ATTEMPTED','{}')$q$,'23514:journal stage skipped');
DO $actor_acl$
BEGIN
  BEGIN
    PERFORM 1 FROM build_execution.execution_attempts WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
    RAISE EXCEPTION 'actor direct private execution_attempts read unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;
END
$actor_acl$;
SELECT pg_temp.assert_true(
 build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','AUTHORITY_AND_FENCE_RECHECKED',jsonb_build_object(
  'kind','AUTHORITY_AND_FENCE_RECHECKED','lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',
  'runtime_generation',(:'attempt_json'::jsonb)->'runtime_generation',
  'leader_fence_token',(:'attempt_json'::jsonb)->'leader_fence_token','fence_token',(:'attempt_json'::jsonb)->'fence_token',
  'authorization_id',(:'attempt_json'::jsonb)->>'coordinator_authorization_id',
  'authorization_version',(:'attempt_json'::jsonb)->'coordinator_authorization_version',
  'action_authorization_id',(:'attempt_json'::jsonb)->>'action_authorization_id',
  'action_authorization_version',(:'attempt_json'::jsonb)->'action_authorization_version',
  'lock_set_sha256',(:'attempt_json'::jsonb)->>'lock_set_sha256')) ~ '^[0-9a-f]{64}$',
 'actor append journal API success after expected 42501 private read denial');
SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','ACTION_ATTEMPTED','{"kind":"ACTION_ATTEMPTED","action_request_id":"REQUEST-CTRL005-001","attempted":true}');
SELECT pg_temp.expect_failure($q$SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','RESULT_RECORDED',
 '{"kind":"RESULT_RECORDED","decision":"PASS","result_sha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","test_manifest_sha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","tests_total":12,"tests_passed":11,"tests_failed":1,"tests_skipped":0}')$q$,'23514:journal payload');
SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','RESULT_RECORDED',jsonb_build_object(
 'kind','RESULT_RECORDED','decision','PASS','result_sha256',repeat('d',64),'test_manifest_sha256',repeat('e',64),
 'tests_total',12,'tests_passed',12,'tests_failed',0,'tests_skipped',0));
SELECT pg_temp.expect_failure($q$SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','TARGET_READ_BACK',
 '{"kind":"TARGET_READ_BACK","decision":"PASS","result_sha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","readback_sha256":"1111111111111111111111111111111111111111111111111111111111111111","candidate_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","evidence_manifest_sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}')$q$,'23514:journal payload');
SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','TARGET_READ_BACK',jsonb_build_object(
 'kind','TARGET_READ_BACK','decision','PASS','result_sha256',repeat('d',64),'readback_sha256',repeat('f',64),
 'candidate_sha256',repeat('a',64),'evidence_manifest_sha256',repeat('b',64)));
SELECT pg_temp.expect_failure($q$SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','SETTLED',
 '{"kind":"SETTLED","action_request_id":"REQUEST-CTRL005-001","settlement_outcome":"consumed","settlement_receipt_sha256":"1111111111111111111111111111111111111111111111111111111111111111"}')$q$,'23514:journal payload');
SELECT build_action.settle('REQUEST-CTRL005-001','consumed',repeat('1',64));
SELECT build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','SETTLED',jsonb_build_object(
 'kind','SETTLED','action_request_id','REQUEST-CTRL005-001','settlement_outcome','consumed','settlement_receipt_sha256',repeat('1',64)));
DO $actor_complete_acl$
DECLARE
  denied_state text;
  denied_message text;
BEGIN
  BEGIN
    PERFORM build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001');
    RAISE EXCEPTION 'actor direct execution_journal_complete unexpectedly succeeded' USING ERRCODE='P0001';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;
    IF denied_state <> '42501'
      OR denied_message <> 'permission denied for function execution_journal_complete' THEN
      RAISE EXCEPTION 'unexpected actor completeness denial: [%] %',denied_state,denied_message USING ERRCODE='P0001';
    END IF;
  END;
END
$actor_complete_acl$;
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001'),'exact six-stage journal after actor denial and owner reset');

SAVEPOINT corrupt_journal;
ALTER TABLE build_execution.execution_action_journal DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_action_journal SET payload=payload||jsonb_build_object('result_sha256',repeat('0',64))
 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001' AND stage_ordinal=4;
SELECT pg_temp.assert_true(NOT build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001'),'corrupt result rejected');
ROLLBACK TO SAVEPOINT corrupt_journal;

SET SESSION AUTHORIZATION ctrl004_test_actor;
DO $actor_attest_acl$
DECLARE
  denied_state text;
  denied_message text;
BEGIN
  BEGIN
    PERFORM build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001','{}'::jsonb);
    RAISE EXCEPTION 'actor direct attest_execution_pass unexpectedly succeeded' USING ERRCODE='P0001';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;
    IF denied_state <> '42501'
      OR denied_message <> 'permission denied for function attest_execution_pass' THEN
      RAISE EXCEPTION 'unexpected actor attestation denial: [%] %',denied_state,denied_message USING ERRCODE='P0001';
    END IF;
  END;
END
$actor_attest_acl$;
RESET SESSION AUTHORIZATION;
SET ROLE veroxa_action_attestor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001','{}')$q$,'42501:unauthenticated action principal');
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001',
 '{"candidate_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","evidence_manifest_sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","result_sha256":"0000000000000000000000000000000000000000000000000000000000000000","readback_sha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","test_manifest_sha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","tests_total":12,"tests_passed":12,"tests_failed":0,"tests_skipped":0,"review_sha256":"2222222222222222222222222222222222222222222222222222222222222222","verifier_comment_id":5005001}')$q$,'23514:verification does not authenticate');
SELECT build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001',jsonb_build_object(
 'candidate_sha256',repeat('a',64),'evidence_manifest_sha256',repeat('b',64),'result_sha256',repeat('d',64),
 'readback_sha256',repeat('f',64),'test_manifest_sha256',repeat('e',64),'tests_total',12,'tests_passed',12,
 'tests_failed',0,'tests_skipped',0,'review_sha256',repeat('2',64),'verifier_comment_id',5005001));
RESET SESSION AUTHORIZATION;

SAVEPOINT corrupt_candidate_binding;
ALTER TABLE build_execution.execution_attempts DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_attempts SET candidate_sha256=repeat('9',64)
 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
SELECT pg_temp.assert_true(NOT build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001'),'candidate mutation rejected');
ROLLBACK TO SAVEPOINT corrupt_candidate_binding;
SAVEPOINT corrupt_evidence_binding;
ALTER TABLE build_execution.execution_attempts DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_attempts SET evidence_manifest_sha256=repeat('8',64)
 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
SELECT pg_temp.assert_true(NOT build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001'),'evidence mutation rejected');
ROLLBACK TO SAVEPOINT corrupt_evidence_binding;
SAVEPOINT corrupt_verification_binding;
ALTER TABLE build_execution.execution_verifications DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_verifications SET readback_sha256=repeat('7',64)
 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'23514:missing, corrupt, or unbound independent PASS');
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT corrupt_verification_binding;

-- Stale fence, authorization and successor mutations fail on their first call.
SAVEPOINT stale_fence;
ALTER TABLE build_execution.execution_attempts DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_attempts SET fence_token=fence_token+1 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
SELECT pg_temp.expect_failure($q$SELECT build_execution.assert_live((SELECT a FROM build_execution.execution_attempts a WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'))$q$,'55000:stale lease');
ROLLBACK TO SAVEPOINT stale_fence;
SAVEPOINT stale_auth;
ALTER TABLE build_execution.execution_attempts DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_attempts SET action_authorization_version=2 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
SELECT pg_temp.expect_failure($q$SELECT build_execution.assert_live((SELECT a FROM build_execution.execution_attempts a WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'))$q$,'42501:stale or contradictory');
ROLLBACK TO SAVEPOINT stale_auth;
SAVEPOINT wrong_successor;
ALTER TABLE build_execution.execution_attempts DISABLE TRIGGER immutable_execution_row;
UPDATE build_execution.execution_attempts SET successor_task_version=2 WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'55000:successor');
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT wrong_successor;
SAVEPOINT stale_successor_closeout;
SET ROLE veroxa_build_owner;
INSERT INTO build_control.task_versions(task_id,version,status,supersedes_version,supersession_reason)
VALUES('CTRL-851',2,'verified_candidate',1,'stale-head closeout proof');
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'55000:successor is no longer exact planned head');
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT stale_successor_closeout;

-- Every deliberate insert-boundary failure must roll lease release, candidate,
-- inherited bundle and execution link back together.
CREATE TRIGGER ctrl005_fault_candidate BEFORE INSERT ON build_control.task_versions FOR EACH ROW
 WHEN(NEW.task_id='CTRL-850' AND NEW.status='verified_candidate') EXECUTE FUNCTION pg_temp.fail_boundary();
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'P5005:CTRL005 fault boundary');
RESET SESSION AUTHORIZATION;
DROP TRIGGER ctrl005_fault_candidate ON build_control.task_versions;
SELECT pg_temp.assert_preclose('candidate boundary');

CREATE TRIGGER ctrl005_fault_authorization BEFORE INSERT ON build_control.task_pass_authorization_bindings FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_boundary();
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'P5005:CTRL005 fault boundary');
RESET SESSION AUTHORIZATION;
DROP TRIGGER ctrl005_fault_authorization ON build_control.task_pass_authorization_bindings;
SELECT pg_temp.assert_preclose('authorization boundary');

CREATE TRIGGER ctrl005_fault_closeout BEFORE INSERT ON build_control.task_pass_closeouts FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_boundary();
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'P5005:CTRL005 fault boundary');
RESET SESSION AUTHORIZATION;
DROP TRIGGER ctrl005_fault_closeout ON build_control.task_pass_closeouts;
SELECT pg_temp.assert_preclose('inherited closeout boundary');

CREATE TRIGGER ctrl005_fault_link BEFORE INSERT ON build_execution.execution_closeout_links FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_boundary();
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'P5005:CTRL005 fault boundary');
RESET SESSION AUTHORIZATION;
DROP TRIGGER ctrl005_fault_link ON build_execution.execution_closeout_links;
SELECT pg_temp.assert_preclose('execution link boundary');

-- A live child prevents the leader closeout. Releasing that exact child restores
-- eligibility without changing the leader or borrowing another attempt.
SELECT pg_temp.assert_true(
 NOT EXISTS(SELECT FROM build_control.project_eligible_set('WAVE-CTRL005-001',1) WHERE task_id='CTRL-851' AND task_version=1)
 AND EXISTS(SELECT FROM build_control.project_eligible_set('WAVE-CTRL005-001',1) WHERE task_id='CTRL-852' AND task_version=1),
 'dependent successor is ineligible and independent child proof is eligible before acquisition');
SET ROLE veroxa_build_owner;
SELECT (build_control.acquire_coordinator_task_lease(
 'COORD-ADMISSION-CTRL005-852',:'leader_lease_id','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-852',1,
 'ATTEMPT-CTRL005-852','COORDINATOR-CTRL005',1,(:'leader_leader_fence_token')::bigint,'A_COORDINATOR_MUTATION',
 ARRAY['task:ctrl-852','file:ctrl005/helper'],720,'coord-acquire:ctrl005-helper-child',repeat('d',64))).lease_id child_lease_id \gset
RESET ROLE;
SELECT * FROM build_control.coordinator_leases WHERE lease_id=:'child_lease_id' \gset child_
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure($q$SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')$q$,'55000:leader cannot release while a child lease remains live');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_preclose('live child denial');
SET ROLE veroxa_build_owner;
SELECT build_control.release_coordinator_lease(:'child_lease_id','CTRL-852','ATTEMPT-CTRL005-852',1,
 (:'child_leader_fence_token')::bigint,(:'child_fence_token')::bigint,'TEST-AUTH-CTRL005-COORD-C',1,
 'A_COORDINATOR_MUTATION',:'child_lock_set_sha256','coord-event:ctrl005-helper-child-release',repeat('e',64));
RESET ROLE;

\if :{?ctrl005_race_fixture_only}
  COMMIT;
  SELECT 'ctrl005-race-fixture-ok';
\else
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001') pass_event_id \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(
  NOT build_control.coordinator_runtime_live(:'leader_lease_id')
  AND EXISTS(SELECT FROM build_control.task_versions WHERE task_id='CTRL-850' AND version=2 AND status='verified_candidate')
  AND EXISTS(SELECT FROM build_control.task_heads WHERE task_id='CTRL-850' AND version=3 AND status='passed')
  AND build_control.task_pass_bundle_is_complete('CTRL-850',3)
  AND (SELECT count(*)=1 FROM build_control.task_lock_releases WHERE task_id='CTRL-850')
  AND (SELECT count(*)=1 FROM build_control.current_state_invalidations WHERE task_id='CTRL-850')
  AND (SELECT count(*)=1 FROM build_control.task_transition_events WHERE task_id='CTRL-850')
  AND (SELECT count(*)=1 FROM build_control.task_outbox_events o JOIN build_control.task_transition_events e USING(event_id) WHERE e.task_id='CTRL-850')
  AND (SELECT count(*)=1 FROM build_execution.execution_closeout_links WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'),
  'successful closeout commits release candidate PASS locks invalidation event outbox and link');
SELECT pg_temp.execution_snapshot() exact_closeout_snapshot \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001')=:'pass_event_id','exact closeout replay');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(pg_temp.execution_snapshot()=:'exact_closeout_snapshot','closeout replay read-only');

SELECT o.outbox_id,e.event_id,e.event_sha256,e.successor_task_id,e.successor_task_version
FROM build_control.task_outbox_events o JOIN build_control.task_transition_events e USING(event_id)
WHERE e.task_id='CTRL-850' \gset out_
SAVEPOINT stale_successor_receipt;
SET ROLE veroxa_build_owner;
INSERT INTO build_control.task_versions(task_id,version,status,supersedes_version,supersession_reason)
VALUES('CTRL-851',2,'verified_candidate',1,'stale-head receipt proof');
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.expect_failure(format('SELECT build_execution.consume_successor_outbox(%L,%L,%L,%L,%s,%L)',:'out_outbox_id',:'out_event_id',:'out_event_sha256',:'out_successor_task_id',:'out_successor_task_version',repeat('5',64)),'23514:wrong event, closeout link, or planned successor');
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT stale_successor_receipt;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.consume_successor_outbox(:'out_outbox_id',:'out_event_id',:'out_event_sha256',:'out_successor_task_id',(:'out_successor_task_version')::integer,repeat('5',64));
SELECT pg_temp.assert_true(build_execution.consume_successor_outbox(:'out_outbox_id',:'out_event_id',:'out_event_sha256',:'out_successor_task_id',(:'out_successor_task_version')::integer,repeat('5',64))=repeat('5',64),'receipt exact replay');
SELECT pg_temp.expect_failure(format('SELECT build_execution.consume_successor_outbox(%L,%L,%L,%L,%s,%L)',:'out_outbox_id',:'out_event_id',:'out_event_sha256',:'out_successor_task_id',:'out_successor_task_version',repeat('6',64)),'23514:changed successor receipt replay');
SELECT pg_temp.expect_failure(format('SELECT build_execution.consume_successor_outbox(%L,%L,%L,%L,%s,%L)',:'out_outbox_id',:'out_event_id',:'out_event_sha256','CTRL-850',:'out_successor_task_version',repeat('5',64)),'23514:changed successor receipt replay');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM build_execution.successor_outbox_receipts),'one durable successor receipt');

SELECT pg_temp.expect_failure($q$SELECT build_execution.assert_live((SELECT a FROM build_execution.execution_attempts a WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'))$q$,'55000:stale lease');
\ir ctrl005_catalog_readback.sql
ROLLBACK;
SELECT 'ctrl005-integration-sql-ok';
\endif
