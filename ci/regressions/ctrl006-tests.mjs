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
  'GRANT EXECUTE ON FUNCTION build_control.coordinator_dependency_sha256(text)\n  TO veroxa_execution_guardian;',
  'REVOKE EXECUTE ON FUNCTION build_control.coordinator_dependency_sha256(text)\n  FROM veroxa_execution_guardian;'));
rejects('accepted CTRL003F composition cannot be removed',s=>s.replace(
  'forward_result:=build_control.forward_recover_coordinator(p);',
  "forward_result:=jsonb_build_object('successor_lease_id',c.prior_lease_id);"));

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
