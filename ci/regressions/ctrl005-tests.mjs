import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSql,validateBootstrap,validateDbTests,validateCatalogReadback,validateRunner,validateRunnerSemantics,validateSource,MUTABLE_PATHS} from './ctrl005-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const insertBeforeRunnerMain=(source,code)=>source.replace('\n\nexport async function main(){',`\n\n${code}\nexport async function main(){`);
const sql=read('db/migrations/005_build_control_execution_atomic_pass.sql');
const dbTests=read('db/tests/005_ctrl005.sql');
const catalogReadback=read('db/tests/ctrl005_catalog_readback.sql');
const taskEventOutboxGuardHardening=[
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_pass_guardian;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() SECURITY DEFINER;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox()',
  '  SET search_path = pg_catalog, build_control;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox()',
  '  SET row_security = off;',
  'REVOKE ALL ON FUNCTION build_control.ensure_task_event_has_outbox() FROM PUBLIC;'
].join('\n');
const journalCompleteCall="build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001')";
const actorCompletenessDenied=[
  'DO $actor_complete_acl$',
  'DECLARE',
  '  denied_state text;',
  '  denied_message text;',
  'BEGIN',
  '  BEGIN',
  `    PERFORM ${journalCompleteCall};`,
  "    RAISE EXCEPTION 'actor direct execution_journal_complete unexpectedly succeeded' USING ERRCODE='P0001';",
  "  EXCEPTION WHEN SQLSTATE '42501' THEN",
  '    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;',
  "    IF denied_state <> '42501'",
  "      OR denied_message <> 'permission denied for function execution_journal_complete' THEN",
  "      RAISE EXCEPTION 'unexpected actor completeness denial: [%] %',denied_state,denied_message USING ERRCODE='P0001';",
  '    END IF;',
  '  END;',
  'END',
  '$actor_complete_acl$;'
].join('\n');
const ownerCompletenessPositive=`SELECT pg_temp.assert_true(${journalCompleteCall},'exact six-stage journal after actor denial and owner reset');`;
const completenessBoundary=`${actorCompletenessDenied}\nRESET SESSION AUTHORIZATION;\n${ownerCompletenessPositive}`;
const commentedActorCompletenessDenied=actorCompletenessDenied.split('\n').map(line=>`-- ${line}`).join('\n');
const attestCall="build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001','{}'::jsonb)";
const actorAttestationDenied=[
  'DO $actor_attest_acl$',
  'DECLARE',
  '  denied_state text;',
  '  denied_message text;',
  'BEGIN',
  '  BEGIN',
  `    PERFORM ${attestCall};`,
  "    RAISE EXCEPTION 'actor direct attest_execution_pass unexpectedly succeeded' USING ERRCODE='P0001';",
  "  EXCEPTION WHEN SQLSTATE '42501' THEN",
  '    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;',
  "    IF denied_state <> '42501'",
  "      OR denied_message <> 'permission denied for function attest_execution_pass' THEN",
  "      RAISE EXCEPTION 'unexpected actor attestation denial: [%] %',denied_state,denied_message USING ERRCODE='P0001';",
  '    END IF;',
  '  END;',
  'END',
  '$actor_attest_acl$;'
].join('\n');
const attestationBoundary=`${actorAttestationDenied}\nRESET SESSION AUTHORIZATION;`;
const commentedActorAttestationDenied=actorAttestationDenied.split('\n').map(line=>`-- ${line}`).join('\n');
const childEligibilityBoundary=[
  'SELECT pg_temp.assert_true(',
  " NOT EXISTS(SELECT FROM build_control.project_eligible_set('WAVE-CTRL005-001',1) WHERE task_id='CTRL-851' AND task_version=1)",
  " AND EXISTS(SELECT FROM build_control.project_eligible_set('WAVE-CTRL005-001',1) WHERE task_id='CTRL-852' AND task_version=1),",
  " 'dependent successor is ineligible and independent child proof is eligible before acquisition');"
].join('\n');
const childAcquireBoundary=[
  'SELECT (build_control.acquire_coordinator_task_lease(',
  " 'COORD-ADMISSION-CTRL005-852',:'leader_lease_id','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-852',1,",
  " 'ATTEMPT-CTRL005-852','COORDINATOR-CTRL005',1,(:'leader_leader_fence_token')::bigint,'A_COORDINATOR_MUTATION',",
  " ARRAY['task:ctrl-852','file:ctrl005/helper'],720,'coord-acquire:ctrl005-helper-child',repeat('d',64))).lease_id child_lease_id \\gset"
].join('\n');
const childReleaseBoundary=[
  "SELECT build_control.release_coordinator_lease(:'child_lease_id','CTRL-852','ATTEMPT-CTRL005-852',1,",
  " (:'child_leader_fence_token')::bigint,(:'child_fence_token')::bigint,'TEST-AUTH-CTRL005-COORD-C',1,",
  " 'A_COORDINATOR_MUTATION',:'child_lock_set_sha256','coord-event:ctrl005-helper-child-release',repeat('e',64));"
].join('\n');
const rejects=(name,mutate)=>test(name,()=>assert.throws(()=>validateSql(mutate(sql))));
const rejectsDbTests=(name,mutate)=>test(name,()=>assert.throws(()=>validateDbTests(mutate(dbTests))));
const rejectsCatalog=(name,mutate)=>test(name,()=>assert.throws(()=>validateCatalogReadback(mutate(catalogReadback))));
const rejectsRunner=(name,mutate)=>test(name,()=>assert.throws(()=>validateRunnerSemantics(mutate(read('scripts/test-ctrl005-postgres.mjs')))));
const rejectsRunnerWith=(name,expected,mutate)=>test(name,()=>assert.throws(()=>validateRunnerSemantics(mutate(read('scripts/test-ctrl005-postgres.mjs'))),expected));
const runnerSource=read('scripts/test-ctrl005-postgres.mjs');
const exactReleaseDeclaration=runnerSource.match(/  const releaseSelector=`FROM build_execution\.execution_attempts a[\s\S]*?`;/)?.[0];
assert.ok(exactReleaseDeclaration,'exact selector declaration absent from reviewed runner');
const releaseProofStart='  const releaseSelector=`FROM build_execution.execution_attempts a';
const exactBundleAssertion="  if(verifyBundle!=='1|1|1|1|1|1|1|1|1')throw Error('concurrent closeout did not leave one complete atomic winner: '+verifyBundle);";
const wrapReleaseProof=(s,prefix,suffix)=>s.replace(releaseProofStart,prefix+releaseProofStart).replace(exactBundleAssertion,exactBundleAssertion+suffix);
const closeoutAgreement="  if(closeEventIds[0]!==closeEventIds[1])throw Error('closeout contenders returned different events');";
const receiptEnd="  if(verifyReceipt.stdout.trim()!=='1')throw Error('concurrent receipt consumption did not leave one exact receipt');";
const releaseProof=runnerSource.slice(runnerSource.indexOf(releaseProofStart),runnerSource.indexOf(exactBundleAssertion)+exactBundleAssertion.length);
const insertBefore=(s,needle,text)=>s.replace(needle,text+needle);
const insertAfter=(s,needle,text)=>s.replace(needle,needle+text);
const weakReleaseSelector="`FROM build_execution.execution_attempts a\n    JOIN build_execution.execution_closeout_links l ON true\n    JOIN build_control.coordinator_lease_events r ON true\n    JOIN build_control.coordinator_leases c ON true\n    JOIN build_control.coordinator_runtime_state s ON true\n    WHERE r.event_kind='released'`";

test('exact source candidate validates',()=>{
  const r=validateSource(root); assert.equal(r.aggregate.count,339); assert.equal(r.rows.length,353);
});
test('admitted path list is exact and unique',()=>assert.equal(new Set(MUTABLE_PATHS).size,14));
test('bootstrap contract validates',()=>assert.equal(validateBootstrap(read('db/bootstrap/bootstrap_ctrl005.psql')),true));
test('database adversarial contract validates',()=>assert.equal(validateDbTests(read('db/tests/005_ctrl005.sql')),true));
test('catalog security readback contract validates',()=>assert.equal(validateCatalogReadback(read('db/tests/ctrl005_catalog_readback.sql')),true));
test('runner contract validates',()=>assert.equal(validateRunner(read('scripts/test-ctrl005-postgres.mjs')),true));
test('runner selector semantics validate independently of byte identity',()=>assert.equal(validateRunnerSemantics(read('scripts/test-ctrl005-postgres.mjs')),true));
test('runner exact-byte identity remains a separate fail-closed boundary',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs')+'\n')));

rejects('journal cardinality weakening is rejected',s=>s.replace('RETURN n = 6','RETURN n >= 5'));
rejects('journal hash-chain removal is rejected',s=>s.replace('previous_entry_sha256 IS DISTINCT FROM previous_sha','previous_entry_sha256 IS DISTINCT FROM previous_entry_sha256'));
rejects('unparenthesized journal outcome CASE is rejected',s=>s.replace("OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)","OR j.outcome<>CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END"));
rejects('comparison-level parentheses cannot replace CASE operand parentheses',s=>s.replace("OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)","OR (j.outcome<>CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)"));
rejects('comment-separated ambiguous OR cannot hide behind line-commented safe text',s=>s.replace(
  "OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)",
  "OR /* live ambiguous operand */ j.outcome<>CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END\n      -- OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)"
));
rejects('newline comment-separated ambiguity cannot hide behind safe text',s=>s.replace(
  "OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)",
  "OR/*x*/\n        j.outcome<>CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END\n      -- OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)"
));
rejects('comment between comparison and CASE cannot evade ambiguity guard',s=>s.replace(
  "OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)",
  "-- OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)\n      OR j.outcome<>/* ambiguity */CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END"
));
rejects('safe text in dead false branch cannot admit live comment-separated ambiguity',s=>s.replace(
  "OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)",
  "OR /*x*/ j.outcome<>CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END\n      OR (false AND OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END))"
));
rejects('planned successor weakening is rejected',s=>s.replace("status='planned'","status IN ('planned','ready')"));
rejects('historical successor acceptance is rejected',s=>s.replace('AND NOT EXISTS (SELECT FROM build_control.task_versions newer','AND EXISTS (SELECT FROM build_control.task_versions newer'));
rejects('decision authorization binding removal is rejected',s=>s.replace('d.authorization_id=g.authorization_id AND d.authorization_version=g.version','d.authorization_id=d.authorization_id AND d.authorization_version=d.authorization_version'));
rejects('closeout-link receipt guard removal is rejected',s=>s.replace('WHERE pass_event_id=p_event_id AND outbox_id=p_outbox_id','WHERE pass_event_id=p_event_id'));
rejects('consumer RLS removal is rejected',s=>s.replace("EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t.tablename);",''));
rejects('payload digest recomputation removal is rejected',s=>s.replace('build_execution.sha256_json(j.payload)','j.payload_sha256'));
rejects('result cross-binding removal is rejected',s=>s.replace("p->>'result_sha256'<>p4->>'result_sha256'","false"));
rejects('readback attestation binding removal is rejected',s=>s.replace("p->>'readback_sha256'<>p5->>'readback_sha256'","false"));
rejects('test manifest binding removal is rejected',s=>s.replace("p->>'test_manifest_sha256'<>p4->>'test_manifest_sha256'","false"));
rejects('atomic closeout journal recomputation removal is rejected',s=>s.replace('v.journal_binding_sha256<>binding','false'));
rejects('historic closeout binding recomputation removal is rejected',s=>s.replace('old.journal_binding_sha256<>binding','old.journal_binding_sha256<>old.journal_binding_sha256'));
rejects('verification attestation recomputation removal is rejected',s=>s.replaceAll('v.attestation_sha256<>attest_expected','false'));
rejects('historic bundle recomputation removal is rejected',s=>s.replace('old.bundle_sha256<>bundle','false'));
rejects('settlement consumption guard removal is rejected',s=>s.replace("s->>'outcome' = 'consumed'","s->>'outcome' IN ('consumed','cancelled')"));
rejects('independent principal guard removal is rejected',s=>s.replace('who=a.executor_principal_id','false'));
rejects('original executor outbox-consumer guard removal is rejected',s=>s.replace('IF who IS DISTINCT FROM (SELECT executor_principal_id FROM build_execution.execution_attempts','IF false AND who IS DISTINCT FROM (SELECT executor_principal_id FROM build_execution.execution_attempts'));
rejects('outbox current-planned guard removal is rejected',s=>s.replace('OR build_control.ctrl005_successor_planned(p_successor_task_id,p_successor_task_version) IS DISTINCT FROM true','OR false'));
rejects('atomic lease release removal is rejected',s=>s.replace('release_event:=build_control.release_coordinator_lease(','release_event:=build_control.coordinator_runtime_live('));
rejects('attempt row lock removal is rejected',s=>s.replaceAll('SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id FOR UPDATE','SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id'));
rejects('canonical closeout lock removal is rejected',s=>s.replace('PERFORM build_control.ctrl005_lock_closeout_scope(','PERFORM build_control.ctrl005_successor_planned('));
rejects('verified candidate transition removal is rejected',s=>s.replace('IF build_control.ctrl005_transition_verified_candidate(a.task_id,a.planned_task_version,','IF build_control.ctrl005_successor_planned(a.task_id,a.planned_task_version,'));
rejects('accepted closeout reuse removal is rejected',s=>s.replace('event_value:=build_control.close_task_pass_atomic(','event_value:=build_control.task_pass_bundle_is_complete('));
rejects('public table revocation removal is rejected',s=>s.replace('REVOKE ALL ON ALL TABLES IN SCHEMA build_execution FROM PUBLIC','-- removed'));
rejects('deferred trigger guard SECURITY DEFINER removal is rejected',s=>s.replace(
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() SECURITY DEFINER;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() SECURITY INVOKER;'
));
rejects('deferred trigger guard unsafe public search path is rejected',s=>s.replace(
  'SET search_path = pg_catalog, build_control;',
  'SET search_path = public, pg_catalog, build_control;'
));
rejects('deferred trigger guard extra temporary search path is rejected',s=>s.replace(
  'SET search_path = pg_catalog, build_control;',
  'SET search_path = pg_catalog, pg_temp, build_control;'
));
rejects('deferred trigger guard missing row security setting is rejected',s=>s.replace(
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox()\n  SET row_security = off;',
  '-- row security setting removed'
));
rejects('deferred trigger guard row security on is rejected',s=>s.replace(
  'SET row_security = off;',
  'SET row_security = on;'
));
rejects('deferred trigger guard owner drift is rejected',s=>s.replace(
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_pass_guardian;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_execution_guardian;'
));
rejects('deferred trigger guard public grant is rejected',s=>s.replace(
  'REVOKE ALL ON FUNCTION build_control.ensure_task_event_has_outbox() FROM PUBLIC;',
  'GRANT EXECUTE ON FUNCTION build_control.ensure_task_event_has_outbox() TO PUBLIC;'
));
rejects('deferred trigger invariant body rewrite is rejected',s=>`${s}\nCREATE OR REPLACE FUNCTION build_control.ensure_task_event_has_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;\n`);
rejects('deferred trigger disable is rejected',s=>`${s}\nALTER TABLE build_control.task_transition_events DISABLE TRIGGER task_transition_events_require_outbox;\n`);
rejects('deferred trigger immediacy is rejected',s=>`${s}\nSET CONSTRAINTS task_transition_events_require_outbox IMMEDIATE;\n`);
rejects('deferred constraint trigger replacement is rejected',s=>`${s}\nALTER CONSTRAINT task_transition_events_require_outbox NOT DEFERRABLE;\n`);
rejects('comment-spoofed deferred trigger hardening is rejected',s=>s.replace(
  taskEventOutboxGuardHardening,
  taskEventOutboxGuardHardening.split('\n').map(line=>`-- ${line}`).join('\n')
));
rejects('unreachable dynamic deferred trigger hardening is rejected',s=>s.replace(
  taskEventOutboxGuardHardening,
  `DO $dead$ BEGIN IF false THEN EXECUTE ${JSON.stringify(taskEventOutboxGuardHardening)}; END IF; END $dead$;`
));
rejectsCatalog('catalog proof requires SECURITY DEFINER',s=>s.replace(
  'trigger_guard.prosecdef IS DISTINCT FROM true',
  'trigger_guard.prosecdef IS NULL'
));
rejectsCatalog('catalog proof requires pass guardian owner',s=>s.replace(
  "trigger_guard.owner_name IS DISTINCT FROM 'veroxa_pass_guardian'",
  'trigger_guard.owner_name IS NULL'
));
rejectsCatalog('catalog proof requires exact two-item configuration',s=>s.replace(
  'cardinality(trigger_guard.proconfig) IS DISTINCT FROM 2',
  'cardinality(trigger_guard.proconfig)>=1'
));
rejectsCatalog('catalog proof requires safe exact search path',s=>s.replace(
  "('search_path=pg_catalog, build_control'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true",
  "('search_path=public, pg_catalog, build_control'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true"
));
rejectsCatalog('catalog proof requires row security off',s=>s.replace(
  "('row_security=off'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true",
  "('row_security=on'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true"
));
rejectsCatalog('catalog proof requires exact event identity predicate',s=>s.replace(
  'outbox.event_id = NEW.event_id',
  'outbox.event_id = outbox.event_id'
));
rejectsCatalog('catalog proof requires exact event digest predicate',s=>s.replace(
  'outbox.event_sha256 = NEW.event_sha256',
  'outbox.event_sha256 = outbox.event_sha256'
));
rejectsCatalog('catalog proof requires exact event timestamp predicate',s=>s.replace(
  'outbox.created_at = NEW.occurred_at',
  'outbox.created_at = outbox.created_at'
));
rejectsCatalog('catalog proof requires constraint trigger identity',s=>s.replace(
  'NOT tr.tgisinternal AND tr.tgconstraint<>0',
  'NOT tr.tgisinternal'
));
rejectsCatalog('catalog proof requires deferred trigger semantics',s=>s.replace(
  'tr.tgdeferrable AND tr.tginitdeferred',
  'NOT tr.tgdeferrable AND NOT tr.tginitdeferred'
));
rejectsCatalog('catalog proof rejects disabled trigger acceptance',s=>s.replace(
  "tr.tgenabled='O'",
  "tr.tgenabled IN ('O','D')"
));
rejectsCatalog('catalog proof requires constraint catalog type',s=>s.replace(
  "con.contype='t'",
  'con.contype IS NOT NULL'
));
rejectsCatalog('catalog proof requires actor schema denial',s=>s.replace(
  "has_schema_privilege('veroxa_action_actor','build_control','USAGE')",
  'false'
));
rejectsCatalog('catalog proof requires actor table denial',s=>s.replace(
  "has_table_privilege('veroxa_action_actor','build_control.task_outbox_events','SELECT')",
  'false'
));
rejectsCatalog('catalog proof requires public function denial',s=>s.replace(
  "has_function_privilege('public','build_control.ensure_task_event_has_outbox()','EXECUTE')",
  'false'
));
rejectsCatalog('catalog proof requires actor function denial',s=>s.replace(
  "has_function_privilege('veroxa_action_actor','build_control.ensure_task_event_has_outbox()','EXECUTE')",
  'false'
));

test('migration cannot own commit',()=>assert.throws(()=>validateSql(sql+'\nCOMMIT;')));
test('bootstrap missing failure injection is rejected',()=>assert.throws(()=>validateBootstrap(read('db/bootstrap/bootstrap_ctrl005.psql').replaceAll('ctrl005_test_fail_after_migration','removed'))));
test('bootstrap broad predecessor count is rejected',()=>assert.throws(()=>validateBootstrap(read('db/bootstrap/bootstrap_ctrl005.psql').replace("WHERE migration_id IN (\n  '001_build_control_ctrl001','002_build_control_program_dag',\n  '003_build_control_coordinator_safety','004_build_control_action_authority')","WHERE migration_id LIKE '00%_build_control_%'"))));
test('database tests missing rollback assertion are rejected',()=>assert.throws(()=>validateDbTests(read('db/tests/005_ctrl005.sql').replaceAll('assert_preclose','removed'))));
test('database wrong-role ACL expectation is required',()=>assert.throws(()=>validateDbTests(read('db/tests/005_ctrl005.sql').replace('permission denied for function attest_execution_pass','unauthenticated'))));
test('database fixture rejects reintroduced actor-side private attempt read',()=>assert.throws(()=>validateDbTests(read('db/tests/005_ctrl005.sql')
 .replace("'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',\n  'runtime_generation',(:'attempt_json'::jsonb)->'runtime_generation',",
   "'lease_id',a.coordinator_lease_id,'runtime_generation',a.runtime_generation,")
 .replace("'actor append journal API success after expected 42501 private read denial');",
   "'actor append journal API success after expected 42501 private read denial')\nFROM build_execution.execution_attempts a WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';")
)));
test('database fixture requires exact 42501 direct-read denial',()=>assert.throws(()=>validateDbTests(read('db/tests/005_ctrl005.sql').replace(
  "EXCEPTION WHEN SQLSTATE '42501' THEN NULL","EXCEPTION WHEN OTHERS THEN NULL"
))));
test('database fixture preserves numeric JSON type in frozen payload',()=>assert.throws(()=>validateDbTests(read('db/tests/005_ctrl005.sql').replace(
  "(:'attempt_json'::jsonb)->'runtime_generation'","(:'attempt_json'::jsonb)->>'runtime_generation'"
))));
test('database fixture cannot omit authority journal API call',()=>assert.throws(()=>validateDbTests(read('db/tests/005_ctrl005.sql').replace(
  "build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','AUTHORITY_AND_FENCE_RECHECKED',jsonb_build_object(",
  "build_execution.sha256_json(jsonb_build_object("
))));
rejectsDbTests('database fixture rejects private scalar subquery hidden by safe comment',s=>s.replace(
  "'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',",
  "'lease_id',(SELECT coordinator_lease_id::text FROM build_execution.execution_attempts WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'),\n  -- 'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',"
));
rejectsDbTests('database fixture rejects comment-obfuscated private relation read',s=>s.replace(
  "'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',",
  "'lease_id',(SELECT e.coordinator_lease_id FROM build_execution./*private*/execution_attempts e WHERE e.execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'),\n  -- 'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',"
));
rejectsDbTests('database fixture rejects OTHERS ACL catch hidden by safe comment',s=>s.replace(
  "EXCEPTION WHEN SQLSTATE '42501' THEN NULL;",
  "EXCEPTION WHEN OTHERS THEN NULL; -- EXCEPTION WHEN SQLSTATE '42501' THEN NULL;"
));
rejectsDbTests('database fixture rejects commented ACL read and self-error catch',s=>s
  .replace(
    "PERFORM 1 FROM build_execution.execution_attempts WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';",
    "-- PERFORM 1 FROM build_execution.execution_attempts WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001';"
  )
  .replace(
    "EXCEPTION WHEN SQLSTATE '42501' THEN NULL;",
    "EXCEPTION WHEN OTHERS THEN NULL; -- EXCEPTION WHEN SQLSTATE '42501' THEN NULL;"
  )
);
rejectsDbTests('database fixture rejects numeric replacement of text JSON field',s=>s.replace(
  "'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',",
  "'lease_id',1,\n  -- 'lease_id',(:'attempt_json'::jsonb)->>'coordinator_lease_id',"
));
rejectsDbTests('database fixture rejects local hash substituted for journal API',s=>s.replace(
  "build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','AUTHORITY_AND_FENCE_RECHECKED',jsonb_build_object(",
  "-- build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','AUTHORITY_AND_FENCE_RECHECKED',jsonb_build_object(\n build_execution.sha256_json(jsonb_build_object("
));
rejectsDbTests('database fixture rejects weakened journal API result assertion',s=>s.replace(
  ")) ~ '^[0-9a-f]{64}$',",
  ')) IS NOT NULL,'
));
rejectsDbTests('database fixture rejects success-label comment spoofing',s=>s.replace(
  "'actor append journal API success after expected 42501 private read denial'",
  "'generic success' /* actor append journal API success after expected 42501 private read denial */"
));
rejectsDbTests('database fixture rejects reset moved after positive completeness',s=>s.replace(
  completenessBoundary,
  `${actorCompletenessDenied}\n${ownerCompletenessPositive}\nRESET SESSION AUTHORIZATION;`
));
rejectsDbTests('database fixture rejects wrong completeness SQLSTATE',s=>s.replace(
  "EXCEPTION WHEN SQLSTATE '42501' THEN",
  "EXCEPTION WHEN SQLSTATE '42500' THEN"
));
rejectsDbTests('database fixture rejects OTHERS completeness expectation',s=>s.replace(
  "EXCEPTION WHEN SQLSTATE '42501' THEN",
  'EXCEPTION WHEN OTHERS THEN'
));
rejectsDbTests('database fixture rejects granting actor completeness access',s=>s.replace(
  actorCompletenessDenied,
  `GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO ctrl004_test_actor;\n${actorCompletenessDenied}`
));
rejectsDbTests('database fixture rejects actor positive completeness assertion',s=>s.replace(
  actorCompletenessDenied,
  ownerCompletenessPositive
));
rejectsDbTests('database fixture rejects omitted owner positive completeness',s=>s.replace(
  ownerCompletenessPositive,
  'SELECT true;'
));
rejectsDbTests('database fixture rejects line-comment spoofed actor denial',s=>s.replace(
  actorCompletenessDenied,
  `${commentedActorCompletenessDenied}\nSELECT pg_temp.expect_failure($q$SELECT ${journalCompleteCall}$q$,'42501:permission denied for function execution_journal_complete');`
));
rejectsDbTests('database fixture rejects block-comment spoofed owner positive',s=>s.replace(
  ownerCompletenessPositive,
  `SELECT true; /* ${ownerCompletenessPositive} */`
));
rejectsDbTests('database fixture rejects dead-branch owner positive completeness',s=>s.replace(
  ownerCompletenessPositive,
  `DO $completeness_dead$ BEGIN IF false THEN PERFORM ${journalCompleteCall}; END IF; END $completeness_dead$; -- ${ownerCompletenessPositive}`
));
rejectsDbTests('database fixture rejects commented reset with late live reset',s=>s.replace(
  completenessBoundary,
  `${actorCompletenessDenied}\n-- RESET SESSION AUTHORIZATION;\n${ownerCompletenessPositive}\nRESET SESSION AUTHORIZATION;`
));
rejectsDbTests('database fixture rejects SECURITY DEFINER failure helper route',s=>s.replace(
  actorCompletenessDenied,
  `SELECT pg_temp.expect_failure($q$SELECT ${journalCompleteCall}$q$,'42501:permission denied for function execution_journal_complete');`
));
rejectsDbTests('database fixture rejects custom definer-context completeness wrapper',s=>s.replace(
  actorCompletenessDenied,
  `CREATE FUNCTION pg_temp.actor_complete_probe() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT ${journalCompleteCall} $$;\nSELECT pg_temp.actor_complete_probe();`
));
rejectsDbTests('database fixture rejects dynamic completeness execution',s=>s.replace(
  `    PERFORM ${journalCompleteCall};`,
  `    EXECUTE $call$SELECT ${journalCompleteCall}$call$;`
));
rejectsDbTests('database fixture rejects swallowed exact completeness denial',s=>s.replace(
  '    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;',
  '    NULL; -- GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;'
));
rejectsDbTests('database fixture rejects missing direct actor completeness call',s=>s.replace(
  `    PERFORM ${journalCompleteCall};`,
  `    -- PERFORM ${journalCompleteCall};`
));
rejectsDbTests('database fixture rejects unreachable actor completeness call',s=>s.replace(
  `    PERFORM ${journalCompleteCall};`,
  `    IF false THEN PERFORM ${journalCompleteCall}; END IF;`
));
rejectsDbTests('database fixture rejects weak owner completeness assertion',s=>s.replace(
  ownerCompletenessPositive,
  "SELECT pg_temp.assert_true(true,'exact six-stage journal after actor denial and owner reset');"
));
rejectsDbTests('database fixture rejects SECURITY DEFINER attestation failure helper route',s=>s.replace(
  actorAttestationDenied,
  `SELECT pg_temp.expect_failure($q$SELECT ${attestCall}$q$,'42501:permission denied for function attest_execution_pass');`
));
rejectsDbTests('database fixture rejects custom definer-context attestation wrapper',s=>s.replace(
  actorAttestationDenied,
  `CREATE FUNCTION pg_temp.actor_attest_probe() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT ${attestCall} $$;\nSELECT pg_temp.actor_attest_probe();`
));
rejectsDbTests('database fixture rejects dynamic attestation execution',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace(`    PERFORM ${attestCall};`,`    EXECUTE $call$SELECT ${attestCall}$call$;`)
));
rejectsDbTests('database fixture rejects indirect attestation probe',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace(`    PERFORM ${attestCall};`,'    PERFORM pg_temp.actor_attest_probe();')
));
rejectsDbTests('database fixture rejects OTHERS attestation handler',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace("  EXCEPTION WHEN SQLSTATE '42501' THEN",'  EXCEPTION WHEN OTHERS THEN')
));
rejectsDbTests('database fixture rejects wrong attestation SQLSTATE handler',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace("  EXCEPTION WHEN SQLSTATE '42501' THEN","  EXCEPTION WHEN SQLSTATE '42500' THEN")
));
rejectsDbTests('database fixture rejects weak attestation SQLSTATE diagnostic',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace("    IF denied_state <> '42501'",'    IF denied_state IS NULL')
));
rejectsDbTests('database fixture rejects weak attestation message diagnostic',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace("      OR denied_message <> 'permission denied for function attest_execution_pass' THEN","      OR denied_message NOT LIKE 'permission denied%' THEN")
));
rejectsDbTests('database fixture rejects omitted direct actor attestation call',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace(`    PERFORM ${attestCall};`,`    -- PERFORM ${attestCall};`)
));
rejectsDbTests('database fixture rejects duplicated direct actor attestation call',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace(`    PERFORM ${attestCall};`,`    PERFORM ${attestCall};\n    PERFORM ${attestCall};`)
));
rejectsDbTests('database fixture rejects unreachable direct actor attestation call',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace(`    PERFORM ${attestCall};`,`    IF false THEN PERFORM ${attestCall}; END IF;`)
));
rejectsDbTests('database fixture rejects swallowed actor attestation success',s=>s.replace(
  actorAttestationDenied,
  actorAttestationDenied.replace(
    "    RAISE EXCEPTION 'actor direct attest_execution_pass unexpectedly succeeded' USING ERRCODE='P0001';",
    "    NULL; -- RAISE EXCEPTION 'actor direct attest_execution_pass unexpectedly succeeded' USING ERRCODE='P0001';"
  )
));
rejectsDbTests('database fixture rejects comment-spoofed actor attestation denial',s=>s.replace(
  actorAttestationDenied,
  `${commentedActorAttestationDenied}\nSELECT pg_temp.expect_failure($q$SELECT ${attestCall}$q$,'42501:permission denied for function attest_execution_pass');`
));
rejectsDbTests('database fixture rejects dead-branch actor attestation token',s=>s.replace(
  actorAttestationDenied,
  `DO $attest_dead$ BEGIN IF false THEN PERFORM ${attestCall}; END IF; END $attest_dead$; -- ${actorAttestationDenied}`
));
rejectsDbTests('database fixture rejects non-immediate attestation reset',s=>s.replace(
  attestationBoundary,
  `${actorAttestationDenied}\nSELECT true;\nRESET SESSION AUTHORIZATION;`
));
rejectsDbTests('database fixture rejects removed attestation reset hidden in comment',s=>s.replace(
  attestationBoundary,
  `${actorAttestationDenied}\n-- RESET SESSION AUTHORIZATION;`
));
rejectsDbTests('database fixture rejects granting actor attestation access',s=>s.replace(
  actorAttestationDenied,
  `GRANT EXECUTE ON FUNCTION build_execution.attest_execution_pass(text,jsonb) TO ctrl004_test_actor;\n${actorAttestationDenied}`
));
rejectsDbTests('database fixture rejects actor positive attestation access',s=>s.replace(
  actorAttestationDenied,
  `SELECT ${attestCall};`
));
rejectsDbTests('database fixture rejects leasing dependent CTRL-851 before predecessor PASS',s=>s.replace(
  childAcquireBoundary,
  childAcquireBoundary.replaceAll('CTRL005-852','CTRL005-851').replaceAll('CTRL-852','CTRL-851').replaceAll('ctrl-852','ctrl-851').replace('file:ctrl005/helper','file:ctrl005/successor')
));
rejectsDbTests('database fixture rejects removing the CTRL-850 to CTRL-851 dependency',s=>s.replace(
  "INSERT INTO build_control.task_dependencies(task_id,depends_on_task_id,created_at) VALUES('CTRL-851','CTRL-850','2026-09-20T00:00:11Z');",
  'SELECT true;'
));
rejectsDbTests('database fixture rejects weakening the real successor dependency',s=>s.replace(
  "VALUES('CTRL-851','CTRL-850','2026-09-20T00:00:11Z');",
  "VALUES('CTRL-851','CTRL-852','2026-09-20T00:00:11Z');"
));
rejectsDbTests('database fixture rejects fabricated predecessor PASS before acquisition',s=>s.replace(
  "('CTRL-850',1,'planned','2026-09-20T00:00:09Z')",
  "('CTRL-850',1,'passed','2026-09-20T00:00:09Z')"
));
rejectsDbTests('database fixture rejects omitted pre-acquisition eligibility proof',s=>s.replace(
  childEligibilityBoundary,
  'SELECT true;'
));
rejectsDbTests('database fixture rejects weak helper-only eligibility proof',s=>s.replace(
  childEligibilityBoundary,
  "SELECT pg_temp.assert_true(EXISTS(SELECT FROM build_control.project_eligible_set('WAVE-CTRL005-001',1) WHERE task_id='CTRL-852'),'helper eligible');"
));
rejectsDbTests('database fixture rejects a dependency added to independent CTRL-852',s=>s.replace(
  "VALUES('CTRL-851','CTRL-850','2026-09-20T00:00:11Z');",
  "VALUES('CTRL-851','CTRL-850','2026-09-20T00:00:11Z'),('CTRL-852','CTRL-850','2026-09-20T00:00:11Z');"
));
rejectsDbTests('database fixture rejects stale CTRL-851 dependency digest for CTRL-852 admission',s=>s.replace(
  "ARRAY['task:ctrl-852','file:ctrl005/helper'],clock_timestamp()-interval '1 minute'",
  "ARRAY['task:ctrl-852','file:ctrl005/helper'],clock_timestamp()-interval '1 minute'"
).replace(":'dep852',repeat('5',64),\n ARRAY['task:ctrl-852'",":'dep851',repeat('5',64),\n ARRAY['task:ctrl-852'"));
rejectsDbTests('database fixture rejects coordinator lock overlap with the leader',s=>s.replaceAll(
  'file:ctrl005/helper',
  'file:ctrl005/predecessor'
));
rejectsDbTests('database fixture rejects overlapping durable helper source lock',s=>s.replace(
  "'repository:ctrl005-helper-proof'",
  "'repository:ctrl005-proof'"
));
rejectsDbTests('database fixture rejects mismatched child task on release',s=>s.replace(
  childReleaseBoundary,
  childReleaseBoundary.replace("'CTRL-852'","'CTRL-851'")
));
rejectsDbTests('database fixture rejects mismatched child attempt on release',s=>s.replace(
  childReleaseBoundary,
  childReleaseBoundary.replace("'ATTEMPT-CTRL005-852'","'ATTEMPT-CTRL005-851'")
));
rejectsDbTests('database fixture rejects mismatched child authorization on release',s=>s.replace(
  childReleaseBoundary,
  childReleaseBoundary.replace("'TEST-AUTH-CTRL005-COORD-C'","'TEST-AUTH-CTRL005-COORD-B'")
));
rejectsDbTests('database fixture rejects mismatched child fence on release',s=>s.replace(
  childReleaseBoundary,
  childReleaseBoundary.replace(":'child_fence_token'",":'child_leader_fence_token'")
));
rejectsDbTests('database fixture rejects mismatched child lock digest on release',s=>s.replace(
  childReleaseBoundary,
  childReleaseBoundary.replace(":'child_lock_set_sha256'",":'leader_lock_set_sha256'")
));
rejectsDbTests('database fixture rejects changing the real atomic successor to helper CTRL-852',s=>s.replace(
  "'successor_task_id','CTRL-851','successor_task_version',1",
  "'successor_task_id','CTRL-852','successor_task_version',1"
));
rejectsDbTests('database fixture rejects product eligibility-function weakening',s=>`${s}\nCREATE OR REPLACE FUNCTION build_control.project_eligible_set(text,bigint) RETURNS SETOF record LANGUAGE sql AS $$ SELECT NULL $$;\n`);
test('runner closeout contenders are required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replaceAll('close_execution_pass_atomic','removed'))));
test('runner receipt contenders are required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replaceAll('consume_successor_outbox','removed'))));
test('runner complete-winner verification is required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace("verifyBundle!=='1|1|1|1|1|1|1|1|1'","false"))));
test('runner candidate-bundle assertion is required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace("(SELECT count(*) FROM build_control.task_versions WHERE task_id='CTRL-850' AND version=2 AND status='verified_candidate')","0"))));
test('runner exact CTRL-EVT marker is required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace('/CTRL-EVT-[0-9a-f]{64}/g',"'pass-event:'"))));
test('runner canonical invalidation table is required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace('build_control.current_state_invalidations','build_control.dependent_task_invalidations'))));
test('runner canonical event type is required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replaceAll("event_type='build.task.passed.successor_projection'","event_kind='PASS'"))));
test('runner canonical outbox table is required',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replaceAll('build_control.task_outbox_events','build_control.task_transition_outbox'))));
rejectsRunner('runner rejects the observed fabricated hardcoded lease selector',s=>s.replace(
  '(SELECT count(*) ${releaseSelector})',
  "(SELECT count(*) FROM build_control.coordinator_lease_events WHERE lease_id='LEASE-CTRL005-850' AND event_kind='released')"
));
rejectsRunner('runner rejects a syntactically valid hardcoded generated lease selector',s=>s.replace(
  'r.lease_id=a.coordinator_lease_id',
  "r.lease_id='COORD-LEASE-'||repeat('0',64)"
));
rejectsRunner('runner rejects event-kind-only uncorrelated release count',s=>s.replace(
  '(SELECT count(*) ${releaseSelector})',
  "(SELECT count(*) FROM build_control.coordinator_lease_events WHERE event_kind='released')"
));
rejectsRunner('runner rejects uncorrelated EXISTS release count',s=>s.replace(
  '(SELECT count(*) ${releaseSelector})',
  "(SELECT count(*) FROM build_execution.execution_attempts WHERE EXISTS(SELECT FROM build_control.coordinator_lease_events WHERE event_kind='released'))"
));
rejectsRunner('runner requires closeout-link to execution-attempt join',s=>s.replace(
  'JOIN build_execution.execution_closeout_links l ON l.execution_attempt_id=a.execution_attempt_id',
  'JOIN build_execution.execution_closeout_links l ON true'
));
rejectsRunner('runner requires release-event to closeout-link join',s=>s.replace(
  'ON r.event_id=l.release_event_id AND r.lease_id=a.coordinator_lease_id',
  'ON r.lease_id=a.coordinator_lease_id'
));
rejectsRunner('runner requires actual attempt lease correlation',s=>s.replace(
  'ON r.event_id=l.release_event_id AND r.lease_id=a.coordinator_lease_id',
  'ON r.event_id=l.release_event_id AND r.lease_id=r.lease_id'
));
rejectsRunner('runner requires coordinator lease-table correlation',s=>s.replace(
  'JOIN build_control.coordinator_leases c ON c.lease_id=a.coordinator_lease_id',
  'JOIN build_control.coordinator_leases c ON c.task_id=a.task_id'
));
rejectsRunner('runner requires runtime-state lease correlation',s=>s.replace(
  'JOIN build_control.coordinator_runtime_state s ON s.lease_id=a.coordinator_lease_id',
  'JOIN build_control.coordinator_runtime_state s ON s.task_id=a.task_id'
));
rejectsRunner('runner requires exact execution attempt identity',s=>s.replace(
  "a.execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'",
  "a.execution_attempt_id LIKE 'EXEC-ATTEMPT-CTRL005-%'"
));
rejectsRunner('runner requires exact program identity',s=>s.replace(
  "c.program_id='PROGRAM-CTRL005-PROOF'",
  "c.program_id LIKE 'PROGRAM-CTRL005-%'"
));
rejectsRunner('runner requires exact task identity',s=>s.replace(
  "a.task_id='CTRL-850'",
  "a.task_id IN ('CTRL-850','CTRL-852')"
));
rejectsRunner('runner requires coordinator attempt identity match',s=>s.replace(
  'c.attempt_id=a.coordinator_attempt_id',
  'c.attempt_id=c.attempt_id'
));
rejectsRunner('runner requires release event attempt identity match',s=>s.replace(
  'r.task_id=a.task_id AND r.attempt_id=a.coordinator_attempt_id',
  'r.task_id=a.task_id AND r.attempt_id=r.attempt_id'
));
rejectsRunner('runner requires runtime generation match',s=>s.replace(
  'r.runtime_generation=a.runtime_generation',
  'r.runtime_generation=r.runtime_generation'
));
rejectsRunner('runner requires leader fence match',s=>s.replace(
  'r.leader_fence_token=a.leader_fence_token',
  'r.leader_fence_token=r.leader_fence_token'
));
rejectsRunner('runner requires task fence match',s=>s.replace(
  'r.fence_token=a.fence_token',
  'r.fence_token=r.fence_token'
));
rejectsRunner('runner requires coordinator authorization identity match',s=>s.replace(
  'r.authorization_record_id=a.coordinator_authorization_id',
  'r.authorization_record_id=r.authorization_record_id'
));
rejectsRunner('runner requires coordinator authorization version match',s=>s.replace(
  'r.authorization_version=a.coordinator_authorization_version',
  'r.authorization_version>0'
));
rejectsRunner('runner requires action class match',s=>s.replace(
  'r.action_class=a.coordinator_action_class',
  'r.action_class=r.action_class'
));
rejectsRunner('runner requires lock-set digest match',s=>s.replace(
  'r.lock_set_sha256=a.lock_set_sha256',
  'r.lock_set_sha256=r.lock_set_sha256'
));
rejectsRunner('runner requires released event status',s=>s.replace(
  "r.event_kind='released'",
  "r.event_kind IN ('released','superseded')"
));
rejectsRunner('runner requires exact release reason identity',s=>s.replace(
  "r.idempotency_key='coord-event:ctrl005-release:'||substr(a.execution_attempt_id,14)",
  "r.idempotency_key LIKE 'coord-event:ctrl005-release:%'"
));
rejectsRunner('runner requires release reason digest binding',s=>s.replace(
  "r.request_sha256=encode(sha256(convert_to('ctrl005-release:'||l.journal_binding_sha256,'UTF8')),'hex')",
  'r.request_sha256=r.request_sha256'
));
rejectsRunner('runner requires released coordinator head status',s=>s.replace(
  "s.event_kind='released'",
  "s.event_kind IN ('released','superseded')"
));
rejectsRunner('runner requires non-live coordinator status',s=>s.replace(
  's.live IS FALSE',
  's.live IS NOT NULL'
));
rejectsRunner('runner rejects fallback OR in correlated selector',s=>s.replace(
  "AND r.event_kind='released'",
  "AND (r.event_kind='released' OR r.event_kind='superseded')"
));
rejectsRunner('runner rejects weak positive release cardinality',s=>s.replace(
  '(SELECT count(*) ${releaseSelector})',
  '(SELECT CASE WHEN count(*)>0 THEN 1 ELSE 0 END ${releaseSelector})'
));
rejectsRunner('runner requires exactly nine release facts',s=>s.replace(
  'releaseFacts.length!==9',
  'releaseFacts.length<5'
));
rejectsRunner('runner requires actual lease and event identity formats',s=>s.replace(
  "!/^COORD-LEASE-[0-9a-f]{64}$/.test(releaseFacts[3])||!/^COORD-EVENT-[0-9a-f]{64}$/.test(releaseFacts[4])",
  'releaseFacts[3].length===0||releaseFacts[4].length===0'
));
rejectsRunner('runner requires actual release-facts diagnostic log',s=>s.replace(
  'process.stdout.write(`ctrl005-release-facts program=',
  'false&&process.stdout.write(`ctrl005-release-facts program='
));
rejectsRunner('runner rejects comment-only correlated selector spoof',s=>s.replace(
  'const releaseSelector=`FROM build_execution.execution_attempts a',
  "// const releaseSelector=`FROM build_execution.execution_attempts a\n  const releaseSelector=`FROM build_execution.execution_attempts a"
));
rejectsRunner('runner rejects dead-code correlated selector spoof',s=>s.replace(
  'const releaseSelector=`FROM build_execution.execution_attempts a',
  'if(false){const releaseSelector=`FROM build_execution.execution_attempts a'
));
rejectsRunner('runner rejects exact selector retained only in a block comment',s=>s.replace(
  exactReleaseDeclaration,
  `  /* ${exactReleaseDeclaration.trim()} */\n  const releaseSelector=${weakReleaseSelector};`
));
rejectsRunner('runner rejects exact selector retained only in an unreachable branch',s=>s.replace(
  exactReleaseDeclaration,
  `  if(false){${exactReleaseDeclaration.trim()}}\n  const releaseSelector=${weakReleaseSelector};`
));
rejectsRunner('runner rejects a correct outer selector shadowed by a weak live selector',s=>s
  .replace(exactReleaseDeclaration,`${exactReleaseDeclaration}\n  { const releaseSelector=${weakReleaseSelector};`)
  .replace(
    exactBundleAssertion,
    `${exactBundleAssertion}\n  }`
  )
);
rejectsRunnerWith('runner rejects release proof wrapped in if false',/exact canonical unconditional success path/,s=>wrapReleaseProof(s,'  if(false){\n','\n  }'));
rejectsRunnerWith('runner rejects release proof wrapped in while false',/exact canonical unconditional success path/,s=>wrapReleaseProof(s,'  while(false){\n','\n  }'));
rejectsRunnerWith('runner rejects release proof skipped by labeled break',/exact canonical unconditional success path/,s=>wrapReleaseProof(s,'  releaseProof: { break releaseProof;\n','\n  }'));
rejectsRunnerWith('runner rejects release proof behind environment conditional',/exact canonical unconditional success path/,s=>wrapReleaseProof(s,"  if(process.env.CTRL005_RELEASE_PROOF==='run'){\n",'\n  }'));
rejectsRunnerWith('runner rejects release proof skipped by do break',/exact canonical unconditional success path/,s=>wrapReleaseProof(s,'  do { break;\n','\n  } while(false);'));
rejectsRunner('runner rejects release proof skipped by caught throw',s=>wrapReleaseProof(s,"  try{throw Error('skip release proof');\n",'\n  }catch{}'));
rejectsRunner('runner rejects release proof behind logical short circuit',s=>wrapReleaseProof(s,'  false&&(()=>{\n','\n  })();'));
rejectsRunner('runner rejects release proof behind ternary branch',s=>wrapReleaseProof(s,'  false?(()=>{\n','\n  })():undefined;'));
rejectsRunner('runner rejects release proof moved into uncalled function',s=>wrapReleaseProof(s,'  function releaseProof(){\n','\n  }'));
rejectsRunner('runner rejects release proof moved into promise callback',s=>wrapReleaseProof(s,'  Promise.resolve().then(()=>{\n','\n  });'));
rejectsRunner('runner rejects release proof moved into timer callback',s=>wrapReleaseProof(s,'  setTimeout(()=>{\n','\n  },0);'));
rejectsRunner('runner rejects release proof moved into uncalled class method',s=>wrapReleaseProof(s,'  class DeferredReleaseProof { static run(){\n','\n  }}'));
rejectsRunner('runner rejects release proof in zero-iteration for loop',s=>wrapReleaseProof(s,'  for(;false;){\n','\n  }'));
rejectsRunner('runner rejects release proof in nonmatching switch case',s=>wrapReleaseProof(s,'  switch(0){case 1:\n','\n  }'));
rejectsRunner('runner rejects release proof after early callback return',s=>wrapReleaseProof(s,'  (()=>{return;\n','\n  })();'));
rejectsRunner('runner rejects release proof after labeled continue',s=>wrapReleaseProof(s,'  releaseOuter: do{continue releaseOuter;\n','\n  }while(false);'));
rejectsRunner('runner rejects process exit inserted before release proof',s=>s.replace(releaseProofStart,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')process.exit(0);\n"+releaseProofStart));
const review3Cases=[
  ['regex-brace if-false wrapper',s=>insertAfter(insertBefore(s,closeoutAgreement,'  if(false){ /}/;\n'),receiptEnd,'\n  /{/; }')],
  ['regex-brace nonmatching switch wrapper',s=>insertAfter(insertBefore(s,closeoutAgreement,'  switch(0){case 1: /}/;\n'),receiptEnd,'\n  /{/; }')],
  ['regex-brace labeled-break wrapper',s=>insertAfter(insertBefore(s,closeoutAgreement,'  proof: { break proof; /}/;\n'),receiptEnd,'\n  /{/; }')],
  ['regex-brace zero-iteration loop wrapper',s=>insertAfter(insertBefore(s,closeoutAgreement,'  while(false){ /}/;\n'),receiptEnd,'\n  /{/; }')],
  ['regex-brace caught-throw wrapper',s=>insertAfter(insertBefore(s,closeoutAgreement,"  try{ throw Error('skip'); /}/;\n"),receiptEnd,'\n  /{/; } catch {}')],
  ['pre-bound conditional return',s=>insertBefore(s,closeoutAgreement,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')return;\n")],
  ['pre-bound process exit',s=>insertBefore(s,closeoutAgreement,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')process.exit(0);\n")],
  ['pre-bound conditional throw',s=>insertBefore(s,closeoutAgreement,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')throw Error('skip');\n")],
  ['pre-bound eval exit',s=>insertBefore(s,closeoutAgreement,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')eval('process.exit(0)');\n")],
  ['pre-bound dynamic Function exit',s=>insertBefore(s,closeoutAgreement,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')Function('process.exit(0)')();\n")],
  ['pre-bound async-IIFE exit',s=>insertBefore(s,closeoutAgreement,"  if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')(async()=>process.exit(0))();\n")],
  ['pre-bound process-exit alias',s=>insertBefore(s,closeoutAgreement,"  const stop=process.exit.bind(process); if(process.env.CTRL005_SKIP_RELEASE_PROOF==='1')stop(0);\n")],
  ['normal block around release and receipt',s=>insertAfter(insertBefore(s,closeoutAgreement,'  {\n'),receiptEnd,'\n  }')],
  ['try-finally around release and receipt',s=>insertAfter(insertBefore(s,closeoutAgreement,'  try{\n'),receiptEnd,'\n  }finally{}')],
  ['ASI async-IIFE around release and receipt',s=>insertAfter(insertBefore(s,closeoutAgreement,'  ;(async()=>{\n'),receiptEnd,'\n  })();')],
  ['earlier uncalled duplicate proof',s=>insertBefore(s,closeoutAgreement,`  async function clonedProof(){\n${releaseProof}\n  }\n`)],
  ['later uncalled duplicate proof',s=>insertAfter(s,receiptEnd,`\n  async function clonedProof(){\n${releaseProof}\n  }`)],
  ['proof cloned in string data',s=>insertBefore(s,closeoutAgreement,`  const proofClone=${JSON.stringify(releaseProof)};\n`)],
  ['proof whitespace mutation',s=>s.replace('  const releaseSelector=`FROM','  const  releaseSelector=`FROM')],
  ['proof comment insertion',s=>s.replace('  const releaseSelector=`FROM','  /* normalized */ const releaseSelector=`FROM')],
];
for(const [name,mutate] of review3Cases)
  rejectsRunnerWith(`runner rejects review3 ${name}`,/exact canonical unconditional success path/,mutate);
const structuralBoundaryCases=[
  ['pre-main process exit',s=>insertBeforeRunnerMain(s,'process.exit(0);')],
  ['pre-main regex-brace data',s=>insertBeforeRunnerMain(s,'/}/; /{/;')],
  ['pre-main eval rebind',s=>insertBeforeRunnerMain(s,"eval('main=async()=>{}');")],
  ['pre-main dynamic Function exit',s=>insertBeforeRunnerMain(s,"Function('process.exit(0)')();")],
  ['post-main process exit',s=>s+"process.exit(0);\n"],
  ['post-main eval exit',s=>s+"eval('process.exit(0)');\n"],
  ['post-main comment append',s=>s+'// appended execution shell\n'],
  ['post-main whitespace append',s=>s+'\n'],
  ['main invocation catch',s=>s.replace('await main();','await main().catch(()=>{});')],
  ['main signature spacing',s=>s.replace('export async function main(){','export async function  main(){')],
];
for(const [name,mutate] of structuralBoundaryCases)
  rejectsRunner(`runner rejects structural boundary ${name}`,mutate);
rejectsRunner('runner preserves successor receipt contention',s=>s.replace(
  'const receiptWinners=await Promise.all([raceProcess(url,receiptSql),raceProcess(url,receiptSql)]);',
  'const receiptWinners=[await raceProcess(url,receiptSql)];'
));
rejectsRunner('runner preserves catalog readback after concurrency proof',s=>s.replace(
  "marker(psql(url,'db/tests/ctrl005_catalog_readback.sql'),'ctrl005-catalog-readback-ok');",
  "marker(psql(url,'db/tests/ctrl005_absent.sql'),'ctrl005-absent-ok');"
));
rejectsRunner('runner preserves fingerprint readback after concurrency proof',s=>s.replace(
  "psql(url,'db/tests/ctrl005_fingerprint.sql')",
  "psql(url,'db/tests/ctrl005_absent.sql')"
));
rejectsRunner('runner preserves final PostgreSQL success marker',s=>s.replace(
  "process.stdout.write('ctrl005-concurrency-ok\\nctrl005-postgres-ok\\n');",
  "process.stdout.write('ctrl005-concurrency-ok\\n');"
));
test('runner rejects bootstrap001 wrong key',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace('{migration_sha256:vars.ctrl001_migration_sha256}','{ctrl001_migration_sha256:vars.ctrl001_migration_sha256}'))));
test('runner rejects bootstrap001 omitted key',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(",{migration_sha256:vars.ctrl001_migration_sha256});",");"))));
test('runner rejects bootstrap001 renamed key',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace('migration_sha256:vars.ctrl001_migration_sha256','migration_checksum:vars.ctrl001_migration_sha256'))));
test('runner rejects swallowed bootstrap001 failure',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace("  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});","  try{psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});}catch{}"))));
test('runner rejects masked psql command failure',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace('if(r.status!==0)throw Error','if(false&&r.status!==0)throw Error'))));
test('runner rejects psql catch with fake success',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  "const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);",
  "const psql=(url,file,vars={})=>{try{return run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);}catch{return {status:0,stdout:'',stderr:''};}};"
))));
test('runner rejects early return before retained status throw',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  '  if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`); return r;',
  '  if(r.status!==0)return r; if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`); return r;'
))));
test('runner rejects status overwrite before retained throw',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  '  if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`); return r;',
  '  r.status=0; if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`); return r;'
))));
test('runner rejects local psql shadowing inside main',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  "  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);",
  "  const psql=()=>({status:0,stdout:'',stderr:''});\n  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);"
))));
test('runner rejects try catch swallowing consecutive predecessor bootstraps',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  "  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});\n  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);",
  "  try{\n  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});\n  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);\n  }catch{}"
))));
test('runner rejects nested block psql shadow around predecessor bootstraps',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  "  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});\n  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);",
  "  {const psql=()=>({status:0,stdout:'',stderr:''});\n  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});\n  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);\n  }"
))));
test('runner rejects alias capture of psql before predecessor bootstraps',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  "  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});",
  "  const invoke=psql;\n  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});"
))));
test('runner rejects early successful return before retained bootstraps',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  "  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});",
  "  return;\n  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});"
))));
test('runner rejects catch on the returned main promise',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs').replace(
  'await main();','await main().catch(()=>{});'
))));
test('runner rejects pre-main process exit success',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),'process.exit(0);'
))));
test('runner rejects pre-main argv invocation suppression',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),"process.argv[1]='';"
))));
test('runner rejects pre-main direct main rebind',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),'main=async()=>{};'
))));
test('runner rejects pre-main eval main rebind',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),"eval('main=async()=>{}');"
))));
test('runner rejects pre-main dynamic Function exit',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),"Function('process.exit(0)')();"
))));
test('runner rejects pre-main uncaught exception success handler',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),"process.on('uncaughtException',()=>process.exit(0));"
))));
test('runner rejects pre-main path resolver override',()=>assert.throws(()=>validateRunner(insertBeforeRunnerMain(
  read('scripts/test-ctrl005-postgres.mjs'),"path.resolve=()=>'';"
))));
test('runner shell execution is rejected',()=>assert.throws(()=>validateRunner(read('scripts/test-ctrl005-postgres.mjs')+'\nconst x={shell:true};')));
