import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  ADMITTED_PATHS,BASELINE,validateSql,validateBootstrap,validateDbTests,
  validateCatalogReadback,validateRunner,validateSource
} from './ctrl006-source-contract.mjs';
import {assertSafeTarget,safetySelfTest} from '../../scripts/test-ctrl006-postgres.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const sql=read('db/migrations/006_build_control_recovery_reconciliation.sql');
const dbTests=[
  'db/tests/006_ctrl006.sql',
  'db/tests/ctrl006_recovery_setup.sql',
  'db/tests/ctrl006_recovery_contender.sql',
  'db/tests/ctrl006_recovery_verify.sql'
].map(read).join('\n');
const terminalHeadProof=`SELECT pg_temp.assert_true(
  build_control.ctrl006_recovery_snapshot(:'old_lease_id')->>'event_kind'='released'
  AND build_control.ctrl006_recovery_snapshot(:'old_lease_id')->'remaining_budget'='null'::jsonb,
  'accepted closeout exposes terminal released head with no checkpoint-only budget');`;
const handoffHash=`SELECT jsonb_set(:'successor_handoff_draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.sha256_json(:'successor_handoff_draft'::jsonb-'request_sha256'))) successor_handoff \\gset`;
const actorRestore=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before recovery mutations');`;
const postCrashHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns post-crash successor evidence inspection');`;
const postCrashActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after post-crash successor evidence inspection');`;
const driftHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns lock-drift private evidence inspection');`;
const driftActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after lock-drift private evidence inspection');`;
const wrongRouteHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns wrong-route crash private evidence inspection');`;
const wrongRouteActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after wrong-route crash private evidence inspection');`;
const selfReviewHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns self-review denial evidence inspection');`;
const typedHoldHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns typed-hold private evidence inspection');`;
const typedHoldActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after typed-hold private evidence inspection');`;
const eventRollbackHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns event-rollback private evidence inspection');`;
const eventRollbackActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored after event-rollback private evidence inspection');`;
const deterministicHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns deterministic fingerprint derivation');`;
const deterministicActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before deterministic recovery mutations');`;
const deterministicReviewHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_attestor',
  'harness identity owns deterministic review binding hash');`;
const deterministicReviewAttestor=`SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_attestor',
  'attestor identity restored before deterministic review event');`;
const changedReconciliationHarness=`RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns changed reconciliation hash');`;
const changedReconciliationActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before changed reconciliation denial');`;
const driftResumeHarness=`SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns drift resume hash');`;
const driftDenialActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(current_user='ctrl004_test_actor',
  'actor identity restored before drift denial');`;
const wrongRouteHashHarness=`SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',
  'harness identity owns wrong-route handoff hash');`;
const concurrentHashHarness=`RESET SESSION AUTHORIZATION;
DO $identity$ BEGIN
  IF current_user='ctrl004_test_actor' THEN
    RAISE EXCEPTION 'harness identity owns concurrent reconciliation hash' USING ERRCODE='42501';
  END IF;
END $identity$;`;
const concurrentActor=`SET SESSION AUTHORIZATION ctrl004_test_actor;
DO $identity$ BEGIN
  IF current_user<>'ctrl004_test_actor' THEN
    RAISE EXCEPTION 'actor identity restored before concurrent reconciliation mutation' USING ERRCODE='42501';
  END IF;
END $identity$;`;
const rejects=(name,mutate)=>test(name,()=>assert.throws(()=>validateSql(mutate(sql))));

test('exact CTRL006 source candidate validates',()=>{
  const result=validateSource(root);
  assert.equal(result.baseline.length,BASELINE.files);
  assert.equal(result.additions.length,15);
  assert.equal(result.rows.length,382);
});
test('admitted path list is exact and unique',()=>assert.equal(new Set(ADMITTED_PATHS).size,15));
test('bootstrap validates',()=>assert.equal(validateBootstrap(read('db/bootstrap/bootstrap_ctrl006.psql')),true));
test('database matrix validates',()=>assert.equal(validateDbTests(dbTests),true));
test('database matrix rejects private outbox inspection under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(
    "RESET SESSION AUTHORIZATION;\nSELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor',\n  'harness identity owns direct private outbox inspection');\n",
    ''))));
test('database matrix rejects recovery mutation without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(
    "SET SESSION AUTHORIZATION ctrl004_test_actor;\nSELECT pg_temp.assert_true(current_user='ctrl004_test_actor',\n  'actor identity restored before recovery mutations');\n",
    ''))));
test('database matrix rejects missing terminal released-head proof',()=>assert.throws(()=>validateDbTests(
  dbTests.replace('accepted closeout exposes terminal released head with no checkpoint-only budget','terminal head unchecked'))));
test('database matrix rejects terminal-head inspection after actor authorization is restored',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(terminalHeadProof,'').replace(actorRestore,`${actorRestore}\n${terminalHeadProof}`))));
test('database matrix rejects successor handoff hashing after actor authorization is restored',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${handoffHash}\n${actorRestore}`,`${actorRestore}\n${handoffHash}`))));
test('database matrix rejects post-crash successor evidence under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${postCrashHarness}\n`,''))));
test('database matrix rejects post-crash successor mutation without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${postCrashActor}\n`,''))));
test('database matrix rejects lock-drift evidence under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${driftHarness}\n`,''))));
test('database matrix rejects lock-drift path without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${driftActor}\n`,''))));
test('database matrix rejects wrong-route crash evidence under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${wrongRouteHarness}\n`,''))));
test('database matrix rejects recovery resume without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${wrongRouteActor}\n`,''))));
test('database matrix rejects self-review denial evidence under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${selfReviewHarness}\n`,''))));
test('database matrix rejects typed-hold evidence under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${typedHoldHarness}\n`,''))));
test('database matrix rejects typed-hold mutations without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${typedHoldActor}\n`,''))));
test('database matrix rejects event-rollback evidence under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${eventRollbackHarness}\n`,''))));
test('database matrix rejects deterministic recovery without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${eventRollbackActor}\n`,''))));
test('database matrix rejects deterministic fingerprint derivation under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${deterministicHarness}\n`,''))));
test('database matrix rejects deterministic mutation without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${deterministicActor}\n`,''))));
test('database matrix rejects deterministic review hash under attestor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${deterministicReviewHarness}\n`,''))));
test('database matrix rejects deterministic review event without restored attestor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${deterministicReviewAttestor}\n`,''))));
test('database matrix rejects changed reconciliation hash under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${changedReconciliationHarness}\n`,''))));
test('database matrix rejects changed reconciliation denial without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${changedReconciliationActor}\n`,''))));
test('database matrix rejects drift resume hash under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${driftResumeHarness}\n`,''))));
test('database matrix rejects drift denial without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${driftDenialActor}\n`,''))));
test('database matrix rejects wrong-route handoff hash under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${wrongRouteHashHarness}\n`,''))));
test('database matrix rejects concurrent reconciliation hash under actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${concurrentHashHarness}\n`,''))));
test('database matrix rejects concurrent reconciliation mutation without restored actor authorization',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(`${concurrentActor}\n`,''))));
test('catalog readback validates',()=>assert.equal(validateCatalogReadback(read('db/tests/ctrl006_catalog_readback.sql')),true));
test('runner validates',()=>assert.equal(validateRunner(read('scripts/test-ctrl006-postgres.mjs')),true));
test('runner target safety rejects unsafe destinations',()=>{
  safetySelfTest();
  assert.throws(()=>assertSafeTarget('postgresql://postgres@db.example/ctrl006_ci',{CTRL006_DISPOSABLE_DATABASE:'YES',CTRL006_ISOLATED_CLUSTER:'YES'}));
});

rejects('parallel recovery table is rejected',s=>s+'\nCREATE TABLE build_execution.recovery_scheduler(id text);\n');
rejects('caller supplied readiness replaces derived readiness',s=>s.replaceAll('build_execution.recovery_case_ready(p_case_id) IS DISTINCT FROM true','(p->>\'ready\')::boolean IS DISTINCT FROM true'));
rejects('blind action retry path is rejected',s=>s.replace('build_action.ctrl006_unsettled_request_binding(','build_action.decide('));
rejects('mutable status column is rejected',s=>s.replace('request_sha256 text NOT NULL UNIQUE,','status text, request_sha256 text NOT NULL UNIQUE,'));
rejects('mutable recovery update is rejected',s=>s+'\nUPDATE build_execution.recovery_cases SET next_action=next_action;\n');
rejects('failure class closure weakening is rejected',s=>s.replaceAll("'AUTHORITY','SECURITY'","'AUTHORITY','SECURITY','OTHER'"));
rejects('reused strategy check removal is rejected',s=>s.replace("p->>'strategy_sha256'=prior.strategy_sha256","false"));
rejects('reproduction-digest difference check removal is rejected',s=>s.replace("p->>'reproduction_sha256'=prior.reproduction_sha256","false"));
rejects('research-digest difference check removal is rejected',s=>s.replace("p->>'research_sha256'=prior.research_sha256","false"));
rejects('strategy revision increment removal is rejected',s=>s.replace("p->>'strategy_revision')::integer<>prior.strategy_revision+1","false"));
rejects('unbound target readback is rejected',s=>s.replace('build_action.ctrl006_unsettled_request_binding(','build_action.ctrl005_binding_live('));
rejects('changed reconciliation replay guard removal is rejected',s=>s.replace("RAISE EXCEPTION 'changed action reconciliation replay'","RAISE EXCEPTION 'replay accepted'"));
rejects('old owner release requirement removal is rejected',s=>s.replaceAll("event_kind='OWNER_RELEASED'","event_kind='FAILURE_OBSERVED'"));
rejects('baseline confirmation requirement removal is rejected',s=>s.replaceAll("event_kind='BASELINE_CONFIRMED'","event_kind='FAILURE_OBSERVED'"));
rejects('stale dependency check removal is rejected',s=>s.replace("snapshot->>'current_dependency_sha256' IS DISTINCT FROM c.dependency_sha256","false"));
rejects('stale task head check removal is rejected',s=>s.replace("snapshot->>'task_head_version')::integer IS DISTINCT FROM c.original_task_version","false"));
rejects('non-successor budget freshness cannot be weakened',s=>s.replace("c.disposition<>'COMPLETE_SUCCESSOR_HANDOFF'","false"));
rejects('successor readiness requires accepted released lease head',s=>s.replace("snapshot->>'event_kind' IS DISTINCT FROM 'released'","false"));
rejects('revocation check removal is rejected',s=>s.replaceAll("coalesce((snapshot->>'revoked')::boolean,true)","false"));
rejects('paused-writer check removal is rejected',s=>s.replaceAll("coalesce(snapshot->>'event_kind' NOT IN ('drain','fence'),true)","false"));
rejects('authenticated reviewer independence guard removal is rejected',s=>s.replace('c.actor_principal_id=who','false'));
rejects('child-review evidence requirement removal is rejected',s=>s.replace("event_kind='CHILD_REVIEW_ACCEPTED'","event_kind='FAILURE_OBSERVED'"));
rejects('CTRL007 scope is rejected',s=>s+'\nCREATE FUNCTION build_execution.ctrl007_monitor() RETURNS void LANGUAGE sql AS $$ SELECT $$;\n');
rejects('CTRL008 scope is rejected',s=>s+'\nCREATE FUNCTION build_execution.ctrl008_shutdown() RETURNS void LANGUAGE sql AS $$ SELECT $$;\n');
rejects('secret-shaped payload field is rejected',s=>s.replace('next_action text NOT NULL,','password text, next_action text NOT NULL,'));
rejects('Product-data payload field is rejected',s=>s.replace('next_action text NOT NULL,','product_data text, next_action text NOT NULL,'));
rejects('alternate resume API is rejected',s=>s+'\nCREATE FUNCTION build_control.resume_coordinator() RETURNS void LANGUAGE sql AS $$ SELECT $$;\n');
rejects('alternate settlement API is rejected',s=>s+'\nCREATE FUNCTION build_action.settle() RETURNS void LANGUAGE sql AS $$ SELECT $$;\n');
rejects('alternate successor consumer is rejected',s=>s+'\nCREATE FUNCTION build_execution.consume_successor_outbox() RETURNS void LANGUAGE sql AS $$ SELECT $$;\n');
rejects('migration commit is rejected',s=>s+'\nCOMMIT;\n');
rejects('migration rollback is rejected',s=>s+'\nROLLBACK;\n');
rejects('dead false security lookalike is rejected',s=>s.replace('build_action.ctrl006_unsettled_request_binding(',"IF false THEN PERFORM build_action.ctrl006_unsettled_request_binding("));
rejects('commented owner release cannot satisfy contract',s=>s.replaceAll("event_kind='OWNER_RELEASED'","event_kind='FAILURE_OBSERVED' -- event_kind='OWNER_RELEASED'"));
rejects('commented readback binding cannot satisfy contract',s=>s.replace('build_action.ctrl006_unsettled_request_binding(','build_action.decide( -- build_action.ctrl006_unsettled_request_binding('));
rejects('RLS removal is rejected',s=>s.replace("EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);",''));
rejects('PUBLIC revocation removal is rejected',s=>s.replace('REVOKE ALL ON TABLE build_execution.recovery_cases','GRANT SELECT ON TABLE build_execution.recovery_cases'));
rejects('unsafe recovery search path is rejected',s=>s.replace('SET search_path=pg_catalog,build_execution','SET search_path=public,build_execution'));
rejects('case replay identity guard removal is rejected',s=>s.replace("RAISE EXCEPTION 'changed recovery case replay'","RAISE EXCEPTION 'case replay accepted'"));
rejects('handoff chain binding removal is rejected',s=>s.replaceAll('chain:=build_execution.ctrl006_chain_sha(p_case_id)','chain:=repeat(\'0\',64)'));
rejects('accepted resume composition removal is rejected',s=>s.replaceAll('build_control.resume_coordinator(','build_control.acquire_coordinator_leader('));
rejects('accepted successor consumer composition removal is rejected',s=>s.replaceAll('build_execution.consume_successor_outbox(','build_control.close_task_pass_atomic('));
rejects('atomic reconciliation event removal is rejected',s=>s.replace("'idempotency_key','recovery-event:action-reconciled:'||p_case_id","'idempotency_key','recovery-event:detached:'||p_case_id"));
rejects('unbound child repair is rejected',s=>s.replace('bounded child repair must be unique and bind deterministic defect','unbound child repair accepted'));
rejects('child review without matching repair is rejected',s=>s.replace('child review must bind authenticated reviewer, exact repair, regression and candidate','unbound child review accepted'));
rejects('typed resolution mismatch guard removal is rejected',s=>s.replace('typed resolution does not match recovery hold','generic resolution accepted'));
rejects('forward recovery readiness requires both attested event types',s=>s.replace(
  "authority_event.event_kind='AUTHORITY_RESOLVED'",
  "authority_event.event_kind='FAILURE_OBSERVED'"));
rejects('caller-selected failure fingerprint is rejected',s=>s.replace("OR p->>'failure_fingerprint_sha256' IS DISTINCT FROM build_execution.ctrl006_failure_fingerprint(p)",''));
rejects('null-unsafe settlement proof is rejected',s=>s.replace("settlement->>'outcome' IS DISTINCT FROM outcome_value","settlement->>'outcome'<>outcome_value"));
rejects('lock-set digest drift is rejected',s=>s.replace('build_control.lock_set_sha256(locks) IS DISTINCT FROM c.prior_lock_set_sha256','false'));
rejects('successor original-task binding removal is rejected',s=>s.replace('OR attempt.task_id<>c.original_task_id',''));
rejects('successor original-attempt binding removal is rejected',s=>s.replace('OR attempt.coordinator_attempt_id<>c.original_attempt_id',''));
rejects('typed resolution frozen evidence removal is rejected',s=>s.replaceAll('request_sha256=c.request_sha256 AND evidence_sha256=c.resume_condition_sha256','true'));
rejects('unreachable authenticated review is rejected',s=>s.replace('AND c.actor_principal_id=who','AND false AND c.actor_principal_id=who'));
rejects('replay guard after unconditional return is rejected',s=>s.replace("IF FOUND THEN\n    IF old.actor_principal_id<>who OR old.request_sha256<>p->>'request_sha256' THEN","IF FOUND THEN\n    RETURN old.recovery_case_id;\n    IF old.actor_principal_id<>who OR old.request_sha256<>p->>'request_sha256' THEN"));
rejects('always-true unresolved binding is rejected',s=>s.replace('AND d.settled IS DISTINCT FROM true),false)','AND d.settled IS DISTINCT FROM true OR true),false)'));
rejects('disabled revocation branch is rejected',s=>s.replace(
  "AND coalesce((snapshot->>'revoked')::boolean,true))",
  "AND coalesce((snapshot->>'revoked')::boolean,true) AND false)"));
rejects('synonym reissue engine is rejected',s=>s+'\nCREATE FUNCTION build_execution.reissue_effect(p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT build_action.decide(p) $$;\n');
rejects('dynamic CTRL007 leakage is rejected',s=>s+"\nCREATE FUNCTION build_execution.future_scope() RETURNS text LANGUAGE sql AS $$ SELECT 'CTRL'||'007' $$;\n");
rejects('credential and state aliases are rejected',s=>s+'\nALTER TABLE build_execution.recovery_cases ADD COLUMN credential_material text;\nALTER TABLE build_execution.recovery_cases ADD COLUMN state varchar(16);\n');
rejects('successor planned-version binding removal is rejected',s=>s.replace('OR attempt.planned_task_version<>c.original_task_version',''));
rejects('terminal chain seal removal is rejected',s=>s.replace("RAISE EXCEPTION 'terminal recovery chain is sealed'","RAISE EXCEPTION 'terminal append allowed'"));
rejects('authenticated target-readback API removal is rejected',s=>s.replaceAll('build_execution.record_action_target_readback','build_execution.append_recovery_event'));
rejects('accepted forward revision proof cannot become generic release',s=>s.replace('forward recovery proof must bind exact authenticated successor authority and included zero-cost revision','generic forward release'));
rejects('fingerprint cannot include strategy-controlled class',s=>s.replace("'compatibility_sha256',p->>'compatibility_sha256'","'compatibility_sha256',p->>'compatibility_sha256','failure_class',p->>'failure_class'"));
rejects('disabled numeric branch is rejected',s=>s.replace("c.disposition='HOLD_CONFLICT'","c.disposition='HOLD_CONFLICT' AND 1=0"));
rejects('dynamic action settlement is rejected',s=>s.replace("settlement:=build_action.settle(p->>'action_request_id',outcome_value,p->>'settlement_receipt_sha256');","EXECUTE 'SELECT build_action.settle($1,$2,$3)' INTO settlement USING p->>'action_request_id',outcome_value,p->>'settlement_receipt_sha256';"));
rejects('recovery phase alias is rejected',s=>s.replace('next_action text NOT NULL,','recovery_phase text, next_action text NOT NULL,'));
rejects('explicit target-readback owner alteration is mandatory',s=>s.replace(
  'ALTER FUNCTION build_execution.record_action_target_readback(text,text,text,text)\n  OWNER TO veroxa_execution_guardian;',
  'SELECT build_execution.record_action_target_readback;'));
rejects('all CTRL006 functions must remain execution-guardian owned',s=>s.replace(
  'ALTER FUNCTION build_control.ctrl006_recovery_snapshot(text) OWNER TO veroxa_execution_guardian;',
  'ALTER FUNCTION build_control.ctrl006_recovery_snapshot(text) OWNER TO veroxa_coordinator_guardian;'));
rejects('recovery snapshot dependency helper grant is mandatory',s=>s.replace(
  'GRANT EXECUTE ON FUNCTION build_control.coordinator_dependency_sha256(text),\n  build_control.canonical_lock_set(text[]),\n  build_control.lock_set_sha256(text[])\n  TO veroxa_execution_guardian;',
  'REVOKE EXECUTE ON FUNCTION build_control.coordinator_dependency_sha256(text),\n  build_control.canonical_lock_set(text[]),\n  build_control.lock_set_sha256(text[])\n  FROM veroxa_execution_guardian;'));
rejects('recovery canonical-lock helper grant is mandatory',s=>s.replace(
  '  build_control.canonical_lock_set(text[]),\n  build_control.lock_set_sha256(text[])',
  '  build_control.lock_set_sha256(text[])'));
rejects('recovery exact-lock digest helper grant is mandatory',s=>s.replace(
  '  build_control.lock_set_sha256(text[])\n  TO veroxa_execution_guardian;',
  '  build_control.lock_set_sha256(text[])\n  TO veroxa_action_actor;'));
rejects('accepted CTRL003F composition cannot be removed',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  "forward_result:=jsonb_build_object('successor_lease_id',c.prior_lease_id);"));
rejects('CTRL006 cannot regain private coordinator lease table access',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  "forward_result:=build_control.forward_recover_coordinator(p); SELECT * INTO resumed FROM build_control.coordinator_leases WHERE lease_id=forward_result->>'successor_lease_id';"));
rejects('forward successor must differ from the paused predecessor',s=>s.replace(
  "OR forward_result->>'successor_lease_id'=c.prior_lease_id",'OR false'));
rejects('forward generation JSON number is mandatory',s=>s.replace(
  "OR jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'",'OR false'));
rejects('forward generation string substitution is rejected',s=>s.replace(
  "jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'",
  "jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'string'"));
rejects('forward fence JSON number is mandatory',s=>s.replace(
  "OR jsonb_typeof(forward_result->'new_fence_token') IS DISTINCT FROM 'number'",'OR false'));
rejects('forward fence missing-key default is rejected',s=>s.replace(
  "jsonb_typeof(forward_result->'new_fence_token') IS DISTINCT FROM 'number'",
  "coalesce(jsonb_typeof(forward_result->'new_fence_token'),'number') IS DISTINCT FROM 'number'"));
rejects('forward generation canonical integer is mandatory',s=>s.replace(
  "OR forward_result->>'new_runtime_generation'!~'^[1-9][0-9]{0,14}$'",'OR false'));
rejects('forward fence canonical integer is mandatory',s=>s.replace(
  "OR forward_result->>'new_fence_token'!~'^[1-9][0-9]{0,18}$'",'OR false'));
rejects('forward generation must be newer than the paused predecessor',s=>s.replace(
  "IF (forward_result->>'new_runtime_generation')::bigint<=c.prior_runtime_generation",'IF false'));
rejects('forward generation equality cannot be accepted',s=>s.replace(
  "IF (forward_result->>'new_runtime_generation')::bigint<=c.prior_runtime_generation",
  "IF (forward_result->>'new_runtime_generation')::bigint<c.prior_runtime_generation"));
rejects('forward generation must bind the exact request',s=>s.replace(
  "OR (forward_result->>'new_runtime_generation')::bigint<>(p->>'new_runtime_generation')::bigint",'OR false'));
rejects('forward fence must be strictly newer',s=>s.replace(
  "OR (forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric",'OR false'));
rejects('forward fence equality cannot be accepted',s=>s.replace(
  "OR (forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric",
  "OR (forward_result->>'new_fence_token')::numeric<c.prior_fence_token::numeric"));
rejects('forward result must preserve the frozen lock set',s=>s.replace(
  "OR forward_result->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256",'OR false'));
rejects('forward result receipt hash is mandatory',s=>s.replace(
  "OR forward_result->>'result_sha256' IS DISTINCT FROM build_execution.sha256_json(forward_result-'result_sha256')",'OR false'));
const ignoredBeforeHandoff=(source,ignored)=>source.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  `PERFORM ${ignored}; INSERT INTO build_execution.recovery_handoff_links`);
rejects('ignored generation type duplicate cannot mask disabled rejection',s=>ignoredBeforeHandoff(s.replace(
  "OR jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'",'OR false'),
  "jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'"));
rejects('ignored newer-fence duplicate cannot mask disabled rejection',s=>ignoredBeforeHandoff(s.replace(
  "OR (forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric",'OR false'),
  "(forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric"));
rejects('ignored frozen-lock duplicate cannot mask disabled rejection',s=>ignoredBeforeHandoff(s.replace(
  "OR forward_result->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256",'OR false'),
  "forward_result->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256"));
rejects('ignored receipt-hash duplicate cannot mask disabled rejection',s=>ignoredBeforeHandoff(s.replace(
  "OR forward_result->>'result_sha256' IS DISTINCT FROM build_execution.sha256_json(forward_result-'result_sha256')",'OR false'),
  "forward_result->>'result_sha256' IS DISTINCT FROM build_execution.sha256_json(forward_result-'result_sha256')"));
rejects('dollar-quoted ignored guard cannot mask weakened active fence',s=>{
  const numeric="(forward_result->>'new_runtime_generation')::bigint<=c.prior_runtime_generation OR (forward_result->>'new_runtime_generation')::bigint<>(p->>'new_runtime_generation')::bigint OR (forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric";
  return s.replace(
    "OR (forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric",
    "OR (forward_result->>'new_fence_token')::numeric<c.prior_fence_token::numeric").replace(
    'INSERT INTO build_execution.recovery_handoff_links',
    `PERFORM $ignored$IF ${numeric} THEN RAISE EXCEPTION 'forward CTRL-003 recovery did not return a strictly newer exact generation and fence'$ignored$; INSERT INTO build_execution.recovery_handoff_links`);
});
rejects('unconditional stale return before forward recovery is rejected',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'RETURN c.prior_lease_id; forward_result:=build_control.forward_recover_coordinator(p);'));
rejects('top-level stale return before authority/capacity branch is rejected',s=>s.replace(
  "  IF c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') THEN\n    IF NOT EXISTS(",
  "  RETURN c.prior_lease_id;\n  IF c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') THEN\n    IF NOT EXISTS("));
const beforeResumeReadiness=(source,transfer)=>source.replace(
  "  IF c.actor_principal_id<>who\n    OR c.disposition NOT IN ('RESUME_ORIGINAL_TASK','HOLD_TRUTH_RIGHTS','HOLD_SECURITY','HOLD_AUTHORITY','HOLD_CAPACITY')",
  `  ${transfer}\n  IF c.actor_principal_id<>who\n    OR c.disposition NOT IN ('RESUME_ORIGINAL_TASK','HOLD_TRUTH_RIGHTS','HOLD_SECURITY','HOLD_AUTHORITY','HOLD_CAPACITY')`);
rejects('lowercase stale return before readiness is rejected',s=>beforeResumeReadiness(s,'return c.prior_lease_id;'));
rejects('mixed-case raise before readiness is rejected',s=>beforeResumeReadiness(s,"rAiSe ExCePtIoN 'unreachable receipt';"));
const wrapsForwardGuards=(source,condition)=>source.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  `IF ${condition} THEN forward_result:=build_control.forward_recover_coordinator(p);`).replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  'END IF; INSERT INTO build_execution.recovery_handoff_links');
rejects('disabled wrapper around forward call and guards is rejected',s=>wrapsForwardGuards(s,'1=0'));
rejects('contradictory wrapper around forward call and guards is rejected',s=>wrapsForwardGuards(s,'p_case_id IS NULL AND p_case_id IS NOT NULL'));
const wrapsForwardControl=(source,open,close)=>source.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  `${open} forward_result:=build_control.forward_recover_coordinator(p);`).replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  `${close} INSERT INTO build_execution.recovery_handoff_links`);
rejects('false CASE wrapper around forward receipt path is rejected',s=>wrapsForwardControl(s,'CASE WHEN false THEN','END CASE;'));
rejects('contradictory CASE wrapper around forward receipt path is rejected',s=>wrapsForwardControl(
  s,'CASE WHEN p_case_id IS NULL AND p_case_id IS NOT NULL THEN','END CASE;'));
rejects('false WHILE wrapper around forward receipt path is rejected',s=>wrapsForwardControl(s,'WHILE false LOOP','END LOOP;'));
rejects('early EXIT loop around forward receipt path is rejected',s=>wrapsForwardControl(s,'LOOP EXIT;','END LOOP;'));
rejects('catch-all exception wrapper around forward receipt path is rejected',s=>wrapsForwardControl(
  s,'BEGIN','EXCEPTION WHEN OTHERS THEN NULL; END;'));
rejects('lowercase false IF wrapper is rejected',s=>wrapsForwardControl(s,'if false then','end if;'));
rejects('mixed-case contradictory IF wrapper is rejected',s=>wrapsForwardControl(
  s,'iF p_case_id IS NULL AND p_case_id IS NOT NULL tHeN','eNd iF;'));
rejects('lowercase false CASE wrapper is rejected',s=>wrapsForwardControl(s,'case when false then','end case;'));
rejects('mixed-case contradictory CASE wrapper is rejected',s=>wrapsForwardControl(
  s,'cAsE wHeN p_case_id IS NULL AND p_case_id IS NOT NULL tHeN','eNd cAsE;'));
rejects('lowercase false WHILE wrapper is rejected',s=>wrapsForwardControl(s,'while false loop','end loop;'));
rejects('mixed-case contradictory WHILE wrapper is rejected',s=>wrapsForwardControl(
  s,'wHiLe p_case_id IS NULL AND p_case_id IS NOT NULL lOoP','eNd lOoP;'));
rejects('lowercase empty integer FOR wrapper is rejected',s=>wrapsForwardControl(s,'for i in 1..0 loop','end loop;'));
rejects('mixed-case empty integer FOR wrapper is rejected',s=>wrapsForwardControl(s,'FoR i In 1..0 LoOp','EnD LoOp;'));
rejects('lowercase empty FOREACH wrapper is rejected',s=>wrapsForwardControl(
  s,'foreach who in array ARRAY[]::text[] loop','end loop;'));
rejects('mixed-case empty FOREACH wrapper is rejected',s=>wrapsForwardControl(
  s,'FoReAcH who In ArRaY ARRAY[]::text[] LoOp','EnD LoOp;'));
rejects('lowercase early EXIT loop is rejected',s=>wrapsForwardControl(s,'loop exit;','end loop;'));
rejects('mixed-case exception swallowing is rejected',s=>wrapsForwardControl(
  s,'bEgIn','eXcEpTiOn WhEn OtHeRs ThEn NULL; eNd;'));
rejects('comment-separated mixed-case IF wrapper is rejected',s=>wrapsForwardControl(
  s,'iF/*control boundary*/ false tHeN','eNd/*control boundary*/iF;'));
rejects('comment-separated mixed-case exception swallowing is rejected',s=>wrapsForwardControl(
  s,'bEgIn','eXcEpTiOn/*control boundary*/WhEn OtHeRs ThEn NULL; eNd;'));
rejects('mixed-case ELSE before forward call is rejected',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'NULL; eLsE forward_result:=build_control.forward_recover_coordinator(p);'));
rejects('mixed-case ELSIF before forward call is rejected',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'NULL; eLsIf false tHeN forward_result:=build_control.forward_recover_coordinator(p);'));
rejects('mixed-case ELSE before durable handoff is rejected',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  'eLsE NULL; INSERT INTO build_execution.recovery_handoff_links'));
rejects('mixed-case ELSIF before durable handoff is rejected',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  'eLsIf false tHeN INSERT INTO build_execution.recovery_handoff_links'));
rejects('comment-adjacent ELSIF before forward call is rejected',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'NULL; eLsIf/*control boundary*/ false tHeN forward_result:=build_control.forward_recover_coordinator(p);'));
rejects('comment-adjacent ELSE before durable handoff is rejected',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  'eLsE/*control boundary*/ NULL; INSERT INTO build_execution.recovery_handoff_links'));
const quotedCommentSmuggleBeforeCall=(source,active)=>source.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  `PERFORM '/*'; ${active}; PERFORM '*/'; forward_result:=build_control.forward_recover_coordinator(p);`);
const quotedCommentSmuggleBeforeHandoff=(source,active)=>source.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  `PERFORM '/*'; ${active}; PERFORM '*/'; INSERT INTO build_execution.recovery_handoff_links`);
rejects('quoted comment markers cannot hide ELSE before forward call',s=>quotedCommentSmuggleBeforeCall(s,'eLsE NULL'));
rejects('quoted comment markers cannot hide ELSIF before forward call',s=>quotedCommentSmuggleBeforeCall(s,'eLsIf false tHeN NULL'));
rejects('quoted comment markers cannot hide RETURN before forward call',s=>quotedCommentSmuggleBeforeCall(s,"rEtUrN 'stale'"));
rejects('quoted comment markers cannot hide ELSE before durable handoff',s=>quotedCommentSmuggleBeforeHandoff(s,'eLsE NULL'));
rejects('quoted comment markers cannot hide ELSIF before durable handoff',s=>quotedCommentSmuggleBeforeHandoff(s,'eLsIf false tHeN NULL'));
test('true block comment before forward call remains inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  '/* eLsE rEtUrN hidden only in a real comment */ forward_result:=build_control.forward_recover_coordinator(p);')));
test('true block comment before durable handoff remains inert',()=>validateSql(sql.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  '/* eLsIf false tHeN hidden only in a real comment */ INSERT INTO build_execution.recovery_handoff_links')));
const escapeStringSmuggleBeforeCall=(source,active)=>source.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  `PERFORM E'x\\'y'; ${active}; PERFORM E'a\\'b'; forward_result:=build_control.forward_recover_coordinator(p);`);
const escapeStringSmuggleBeforeHandoff=(source,active)=>source.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  `PERFORM E'x\\'y'; ${active}; PERFORM E'a\\'b'; INSERT INTO build_execution.recovery_handoff_links`);
rejects('escape strings cannot hide ELSE before forward call',s=>escapeStringSmuggleBeforeCall(s,'eLsE NULL'));
rejects('escape strings cannot hide ELSIF before forward call',s=>escapeStringSmuggleBeforeCall(s,'eLsIf false tHeN NULL'));
rejects('escape strings cannot hide RETURN before forward call',s=>escapeStringSmuggleBeforeCall(s,'rEtUrN NULL'));
rejects('escape strings cannot hide ELSE before durable handoff',s=>escapeStringSmuggleBeforeHandoff(s,'eLsE NULL'));
rejects('escape strings cannot hide ELSIF before durable handoff',s=>escapeStringSmuggleBeforeHandoff(s,'eLsIf false tHeN NULL'));
test('benign escape string control words remain inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  `PERFORM E'x\\' ELSE RETURN /* still literal */ y'; forward_result:=build_control.forward_recover_coordinator(p);`)));
test('benign doubled quoted identifier control words remain inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'PERFORM 1 AS "ELSE""RETURN"; forward_result:=build_control.forward_recover_coordinator(p);')));
test('benign nested block-comment control words remain inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  '/* outer /* ELSE */ RETURN */ forward_result:=build_control.forward_recover_coordinator(p);')));
test('benign tagged-dollar control words remain inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'PERFORM $control$ ELSE RETURN /* literal */ $control$; forward_result:=build_control.forward_recover_coordinator(p);')));
rejects('embedded tagged identifier delimiters cannot hide ELSE before forward call',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'PERFORM 1 AS foo$smuggle$; eLsE NULL; PERFORM 1 AS bar$smuggle$; forward_result:=build_control.forward_recover_coordinator(p);'));
rejects('embedded tagged identifier delimiters cannot hide ELSIF before durable handoff',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  'PERFORM 1 AS foo$smuggle$; eLsIf false tHeN NULL; PERFORM 1 AS bar$smuggle$; INSERT INTO build_execution.recovery_handoff_links'));
rejects('non-ASCII identifier delimiters cannot hide ELSE before forward call',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'PERFORM 1 AS café$smuggle$; eLsE NULL; PERFORM 1 AS thé$smuggle$; forward_result:=build_control.forward_recover_coordinator(p);'));
test('dollar-bearing identifier alias remains ordinary code',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  'PERFORM 1 AS foo$ordinary$; forward_result:=build_control.forward_recover_coordinator(p);')));
test('whitespace-separated untagged dollar literal remains inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  ()=>'PERFORM $$ ELSE RETURN /* literal */ $$; forward_result:=build_control.forward_recover_coordinator(p);')));
rejects('post-guard successor rewrite is rejected',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  "forward_result:=jsonb_set(forward_result,'{successor_lease_id}',to_jsonb(c.prior_lease_id)); INSERT INTO build_execution.recovery_handoff_links"));
rejects('post-guard receipt-hash deletion is rejected',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  "forward_result:=forward_result-'result_sha256'; INSERT INTO build_execution.recovery_handoff_links"));
rejects('post-guard second forward recovery call is rejected',s=>s.replace(
  'INSERT INTO build_execution.recovery_handoff_links',
  'PERFORM build_control.forward_recover_coordinator(p); INSERT INTO build_execution.recovery_handoff_links'));
const dollarTaggedApparentProof=(s,tag)=>{
  const start=s.indexOf('forward_result:=build_control.forward_recover_coordinator(p);');
  const endMarker="RETURN forward_result->>'successor_lease_id';";
  const end=s.indexOf(endMarker,start)+endMarker.length;
  const apparentProof=s.slice(start,end);
  return s.slice(0,start)+`PERFORM $${tag}$${apparentProof}$${tag}$; RETURN c.prior_lease_id;`+s.slice(end);
};
rejects('Unicode-letter dollar-tagged apparent proof cannot replace active receipt path',s=>dollarTaggedApparentProof(s,'é'));
rejects('emoji dollar-tagged apparent proof cannot replace active receipt path',s=>dollarTaggedApparentProof(s,'😀'));
rejects('combining-mark dollar-tagged apparent proof cannot replace active receipt path',s=>dollarTaggedApparentProof(s,'á'));
rejects('non-ASCII-digit dollar-tagged apparent proof cannot replace active receipt path',s=>dollarTaggedApparentProof(s,'١'));
test('whitespace-separated Unicode tagged-dollar literal remains inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  ()=>'PERFORM $確認$ ELSE RETURN /* literal */ $確認$; forward_result:=build_control.forward_recover_coordinator(p);')));
test('high-byte PostgreSQL dollar tags remain inert',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  ()=>'PERFORM $😀$ ELSE RETURN $😀$; PERFORM $á$ ELSIF $á$; PERFORM $١$ RETURN $١$; forward_result:=build_control.forward_recover_coordinator(p);')));
test('untagged dollar-quoted forward-call decoy is ignored',()=>validateSql(sql.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  ()=>'PERFORM $$forward_result:=build_control.forward_recover_coordinator(p);$$; forward_result:=build_control.forward_recover_coordinator(p);')));

test('database test rejects catch-all exception swallowing',()=>assert.throws(()=>validateDbTests(dbTests+'\nDO $$ BEGIN NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;')));
test('database test rejects placeholder success',()=>assert.throws(()=>validateDbTests(dbTests+'\nSELECT pg_temp.assert_true(true,\'placeholder\');')));
test('database test rejects disabled positive path',()=>assert.throws(()=>validateDbTests(dbTests+'\nSELECT 1 WHERE 1=1 AND 1=0;')));
test('bootstrap rejects omitted failure injection',()=>assert.throws(()=>validateBootstrap(read('db/bootstrap/bootstrap_ctrl006.psql').replaceAll('ctrl006_test_fail_after_migration','removed'))));
test('catalog rejects missing RLS proof',()=>assert.throws(()=>validateCatalogReadback(read('db/tests/ctrl006_catalog_readback.sql').replace('relrowsecurity','false'))));
test('catalog rejects missing exact function-owner assertion',()=>assert.throws(()=>validateCatalogReadback(
  read('db/tests/ctrl006_catalog_readback.sql').replace("OR f.owner_name IS DISTINCT FROM 'veroxa_execution_guardian'",''))));
test('catalog rejects missing dependency-helper privilege proof',()=>assert.throws(()=>validateCatalogReadback(
  read('db/tests/ctrl006_catalog_readback.sql').replace(
    "OR NOT has_function_privilege('veroxa_execution_guardian','build_control.coordinator_dependency_sha256(text)','EXECUTE')",''))));
test('catalog rejects missing exact-lock helper privilege proof',()=>assert.throws(()=>validateCatalogReadback(
  read('db/tests/ctrl006_catalog_readback.sql').replace(
    "OR NOT has_function_privilege('veroxa_execution_guardian','build_control.lock_set_sha256(text[])','EXECUTE')",''))));
test('catalog rejects missing canonical-lock helper privilege proof',()=>assert.throws(()=>validateCatalogReadback(
  read('db/tests/ctrl006_catalog_readback.sql').replace(
    "OR NOT has_function_privilege('veroxa_execution_guardian','build_control.canonical_lock_set(text[])','EXECUTE')",''))));
test('database matrix rejects inert zero-capacity forward proof',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(/SELECT pg_temp\.assert_true\(build_execution\.recovery_case_ready\(:'capacity_zero_case'\),\n\s*'actual remaining_budget=0 becomes ready only after exact accepted CTRL003F attestation pair'\);/,
    "SELECT 'actual remaining_budget=0 becomes ready only after exact accepted CTRL003F attestation pair';"))));
test('database matrix rejects inert revoked-authority forward proof',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(/SELECT pg_temp\.assert_true\(build_execution\.recovery_case_ready\(:'authority_revoked_case'\),\n\s*'actually revoked old authority becomes ready only after exact accepted CTRL003F attestation pair'\);/,
    "SELECT 'actually revoked old authority becomes ready only after exact accepted CTRL003F attestation pair';"))));
test('database matrix rejects invented recovery budget without an observed checkpoint',()=>assert.throws(()=>validateDbTests(
  dbTests.replace("'coord-event:ctrl006-freeze-recovery-input'","'coord-event:removed-recovery-input'"))));
test('database matrix rejects removal of non-null canonical first-payload proof',()=>assert.throws(()=>validateDbTests(
  dbTests.replace('first recovery payload is fully non-null and canonically bound before open','first payload unchecked'))));
test('database matrix rejects noncanonical capacity-hold next action',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(
    "'{next_action}',to_jsonb('WAIT_FOR_EXACT_RESOLUTION'::text)),\n  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'capacity_zero_seed_a'::jsonb)))",
    "'{next_action}',to_jsonb('WAIT_FOR_FORWARD_CTRL003_CAPACITY_RECOVERY_API'::text)),\n  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'capacity_zero_seed_a'::jsonb)))"))));
test('database matrix rejects noncanonical authority-hold next action',()=>assert.throws(()=>validateDbTests(
  dbTests.replace(
    "'{next_action}',to_jsonb('WAIT_FOR_EXACT_RESOLUTION'::text)),\n  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'authority_revoked_seed_a'::jsonb)))",
    "'{next_action}',to_jsonb('USE_ACCEPTED_CTRL003F_FORWARD_RECOVERY_API'::text)),\n  '{failure_fingerprint_sha256}',to_jsonb(build_execution.ctrl006_failure_fingerprint(:'authority_revoked_seed_a'::jsonb)))"))));
test('runner rejects target provisioning',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs')+'\ncreatedb ctrl006_ci;')));
test('runner rejects missing distinct predecessor-proof cluster binding',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("process.env.PREDECESSOR_TEST_DATABASE_URL??''","url"))));
test('runner rejects predecessor proof rebound to the CTRL006 primary cluster',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("marker(psql(predecessorUrl,'db/tests/001_ctrl001.sql'","marker(psql(url,'db/tests/001_ctrl001.sql'"))));
test('runner rejects non-exact auxiliary predecessor database path',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("u.pathname!=='/ctrl006_ci')throw Error('predecessor proof target","u.pathname!=='/ctrl006_predecessor_ci')throw Error('predecessor proof target"))));
test('runner rejects shared primary and predecessor cluster port',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace('||u.port===primary.port',''))));
test('runner rejects omitted accepted CTRL004 fixture on the primary CTRL005 chain',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');\n  marker(psql(url,'db/tests/005_ctrl005.sql')","  marker(psql(url,'db/tests/005_ctrl005.sql')"))));
test('runner rejects primary CTRL004 fixture after the CTRL005 proof',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace(
  "  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');\n  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');",
  "  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');\n  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');"))));
test('runner rejects CTRL005 fixture moved away from the primary CTRL006 cluster',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replaceAll("psql(url,'db/tests/005_ctrl005.sql'","psql(predecessorUrl,'db/tests/005_ctrl005.sql'"))));
test('runner rejects missing concurrency verifier',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace('db/tests/ctrl006_recovery_verify.sql','db/tests/ctrl006_fingerprint.sql'))));
test('runner rejects missing executable successor marker',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("marker(ctrl006,'ctrl006-successor-handoff-ok');",''))));
test('runner rejects unreachable predecessor invocation',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok');","if(false)marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok');"))));
test('runner rejects omitted accepted CTRL002 fixture predecessor',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("marker(psql(predecessorUrl,'db/tests/002_ctrl002.sql'),'ctrl002-sql-tests-ok');",''))));
test('runner rejects CTRL003 proof before accepted CTRL002 fixture',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace(
  "marker(psql(predecessorUrl,'db/tests/002_ctrl002.sql'),'ctrl002-sql-tests-ok');\n  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl003.psql',vars);\n  marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok');",
  "marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok');\n  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl003.psql',vars);\n  marker(psql(predecessorUrl,'db/tests/002_ctrl002.sql'),'ctrl002-sql-tests-ok');"))));
test('runner rejects omitted integration invocation with retained string',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl006-postgres.mjs').replace("const ctrl006=psql(url,'db/tests/006_ctrl006.sql');","const ctrl006={stdout:'db/tests/006_ctrl006.sql'};"))));

test('baseline byte mutation fails exact identity',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl006-baseline-'));
  fs.cpSync(root,temp,{recursive:true});
  fs.appendFileSync(path.join(temp,'README.md'),'\nmutation\n');
  assert.throws(()=>validateSource(temp),/baseline identity mismatch/);
  fs.rmSync(temp,{recursive:true,force:true});
});
test('extra non-admitted source fails exact baseline',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl006-extra-'));
  fs.cpSync(root,temp,{recursive:true});
  fs.writeFileSync(path.join(temp,'unexpected.txt'),'x');
  assert.throws(()=>validateSource(temp),/baseline identity mismatch/);
  fs.rmSync(temp,{recursive:true,force:true});
});
test('workflow addition fails source boundary',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl006-workflow-'));
  fs.cpSync(root,temp,{recursive:true});
  fs.writeFileSync(path.join(temp,'.github/workflows/ctrl006.yml'),'name: forbidden\n');
  assert.throws(()=>validateSource(temp));
  fs.rmSync(temp,{recursive:true,force:true});
});
