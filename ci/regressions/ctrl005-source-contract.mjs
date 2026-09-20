import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MUTABLE_PATHS = Object.freeze([
  'AGENTS.md','ci/regressions/ctrl005-source-contract.mjs','ci/regressions/ctrl005-tests.mjs',
  'db/bootstrap/bootstrap_ctrl005.psql','db/migrations/005_build_control_execution_atomic_pass.sql',
  'db/tests/005_ctrl005.sql','db/tests/ctrl005_absent.sql','db/tests/ctrl005_catalog_readback.sql','db/tests/ctrl005_fingerprint.sql',
  'docs/ACTIVE_DOCS_INDEX.md','docs/contracts/CTRL-005-atomic-pass.md','docs/tasks/CTRL-005.json',
  'scripts/test-ctrl005-postgres.mjs','scripts/validate-ctrl005.mjs'
].sort());
export const IMMUTABLE_COUNT = 339;
export const IMMUTABLE_AGGREGATE = '23c080b111d975a30276becf6af1e042913978de50a49911ef94bfb745fec9cd';
export const MIGRATION002_SHA256 = '41097dff6ada0866c91f3fe81f46b02bb7d5865e8a9cc65d535cb46e715cc3e4';
export const sha = b => crypto.createHash('sha256').update(b).digest('hex');

export function inventory(root){
  const out=[];
  function visit(dir){
    for(const e of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      const p=path.join(dir,e.name), rel=path.relative(root,p).split(path.sep).join('/');
      if(e.isSymbolicLink())throw Error('symlink forbidden: '+rel);
      if(e.isDirectory())visit(p); else if(e.isFile())out.push({path:rel,bytes:fs.statSync(p).size,sha256:sha(fs.readFileSync(p))});
      else throw Error('unsupported entry: '+rel);
    }
  }
  visit(root); return out.sort((a,b)=>a.path.localeCompare(b.path));
}

export function immutableAggregate(rows){
  const mutable=new Set(MUTABLE_PATHS);
  const frozen=rows.filter(x=>!mutable.has(x.path));
  return {count:frozen.length,sha256:sha(frozen.map(x=>`${x.sha256}  ./${x.path}\n`).join(''))};
}

const required=(s,fragments,label)=>{
  for(const fragment of fragments)if(!s.includes(fragment))throw Error(`${label} missing: ${fragment}`);
};

const actorCompletenessBoundary=[
  'DO $actor_complete_acl$',
  'DECLARE',
  '  denied_state text;',
  '  denied_message text;',
  'BEGIN',
  '  BEGIN',
  "    PERFORM build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001');",
  "    RAISE EXCEPTION 'actor direct execution_journal_complete unexpectedly succeeded' USING ERRCODE='P0001';",
  "  EXCEPTION WHEN SQLSTATE '42501' THEN",
  '    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;',
  "    IF denied_state <> '42501'",
  "      OR denied_message <> 'permission denied for function execution_journal_complete' THEN",
  "      RAISE EXCEPTION 'unexpected actor completeness denial: [%] %',denied_state,denied_message USING ERRCODE='P0001';",
  '    END IF;',
  '  END;',
  'END',
  '$actor_complete_acl$;',
  'RESET SESSION AUTHORIZATION;',
  "SELECT pg_temp.assert_true(build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL005-001'),'exact six-stage journal after actor denial and owner reset');"
].join('\n');

const actorAttestationBoundary=[
  'DO $actor_attest_acl$',
  'DECLARE',
  '  denied_state text;',
  '  denied_message text;',
  'BEGIN',
  '  BEGIN',
  "    PERFORM build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001','{}'::jsonb);",
  "    RAISE EXCEPTION 'actor direct attest_execution_pass unexpectedly succeeded' USING ERRCODE='P0001';",
  "  EXCEPTION WHEN SQLSTATE '42501' THEN",
  '    GET STACKED DIAGNOSTICS denied_state = RETURNED_SQLSTATE, denied_message = MESSAGE_TEXT;',
  "    IF denied_state <> '42501'",
  "      OR denied_message <> 'permission denied for function attest_execution_pass' THEN",
  "      RAISE EXCEPTION 'unexpected actor attestation denial: [%] %',denied_state,denied_message USING ERRCODE='P0001';",
  '    END IF;',
  '  END;',
  'END',
  '$actor_attest_acl$;',
  'RESET SESSION AUTHORIZATION;'
].join('\n');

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

const taskEventOutboxGuardHardening=[
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() OWNER TO veroxa_pass_guardian;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox() SECURITY DEFINER;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox()',
  '  SET search_path = pg_catalog, build_control;',
  'ALTER FUNCTION build_control.ensure_task_event_has_outbox()',
  '  SET row_security = off;',
  'REVOKE ALL ON FUNCTION build_control.ensure_task_event_has_outbox() FROM PUBLIC;'
].join('\n');

export function validateSql(sql){
  if(sha(Buffer.from(sql))!=='e83a570f06277a5d2b8a2ba8e6ed9389eacfad71f74dad678581150ff1311796')
    throw Error('migration005 bytes do not match the exact post-Attempt009 deferred-trigger ACL repair candidate');
  required(sql,[
    'CREATE TABLE build_execution.execution_attempts',
    'CREATE TABLE build_execution.execution_action_journal',
    'CREATE TABLE build_execution.execution_verifications',
    'CREATE TABLE build_execution.execution_closeout_links',
    'CREATE TABLE build_execution.successor_outbox_receipts',
    "'INTENT_RECORDED',\n  'AUTHORITY_AND_FENCE_RECHECKED',\n  'ACTION_ATTEMPTED',\n  'RESULT_RECORDED',\n  'TARGET_READ_BACK',\n  'SETTLED'",
    'planned_task_version integer NOT NULL','candidate_task_version integer NOT NULL',
    'candidate_task_version = planned_task_version + 1',
    'payload jsonb NOT NULL','payload_sha256 text NOT NULL','build_execution.sha256_json(j.payload)',
    "OR j.outcome<>(CASE WHEN n<4 THEN 'READY' ELSE 'PASS' END)",
    'previous_entry_sha256 IS DISTINCT FROM previous_sha','RETURN n = 6',
    "p->>'result_sha256'<>p4->>'result_sha256'","p->>'readback_sha256'<>p5->>'readback_sha256'",
    "p->>'test_manifest_sha256'<>p4->>'test_manifest_sha256'",
    'build_execution.execution_journal_binding_sha256(p_execution_attempt_id)',
    'v.journal_binding_sha256<>binding','old.journal_binding_sha256<>binding',
    'v.attestation_sha256<>attest_expected','old.bundle_sha256<>bundle',
    'build_control.ctrl005_successor_planned(a.successor_task_id,a.successor_task_version)',"status='planned'",
    'AND NOT EXISTS (SELECT FROM build_control.task_versions newer\n        WHERE newer.task_id=p_task_id AND newer.version>p_version)',
    'd.authorization_id=g.authorization_id AND d.authorization_version=g.version',
    "d.response->>'state'='active' AND d.response->>'authorization_id'=g.authorization_id",
    'WHERE pass_event_id=p_event_id AND outbox_id=p_outbox_id',
    "o.topic='build_control.task.passed.successor_projection.v1'",
    "ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY",
    "who:=build_execution.principal('actor');\n  SELECT * INTO a FROM build_execution.execution_attempts WHERE execution_attempt_id=p_execution_attempt_id FOR UPDATE;\n  IF NOT FOUND OR a.executor_principal_id<>who",
    'SELECT * INTO head FROM build_control.task_versions WHERE task_id=p_task_id',
    'PERFORM build_control.ctrl005_lock_closeout_scope(',
    'release_event:=build_control.release_coordinator_lease(',
    'IF build_control.ctrl005_transition_verified_candidate(a.task_id,a.planned_task_version,',
    'build_control.admit_task_pass_authorization(',
    'event_value:=build_control.close_task_pass_atomic(',
    "s->>'outcome' = 'consumed'",'IF who IS DISTINCT FROM (SELECT executor_principal_id FROM build_execution.execution_attempts',
    'OR build_control.ctrl005_successor_planned(p_successor_task_id,p_successor_task_version) IS DISTINCT FROM true',
    'build_action.ctrl005_binding_live(','build_control.ctrl005_coordinator_binding_live(',
    'OWNER TO veroxa_action_guardian','OWNER TO veroxa_coordinator_guardian','OWNER TO veroxa_pass_guardian',
    'who=a.executor_principal_id','independent verifier required',
    'REVOKE ALL ON ALL TABLES IN SCHEMA build_execution FROM PUBLIC',
    'GRANT EXECUTE ON FUNCTION build_execution.attest_execution_pass(text,jsonb)',
    taskEventOutboxGuardHardening
  ],'migration');
  if(sql.split(taskEventOutboxGuardHardening).length-1!==1)
    throw Error('task event/outbox deferred trigger guard hardening must occur exactly once');
  if(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+build_control\.ensure_task_event_has_outbox/i.test(sql))
    throw Error('migration005 must not rewrite the frozen task event/outbox invariant body');
  if(/GRANT[\s\S]{0,240}build_control\.ensure_task_event_has_outbox\(\)/i.test(sql))
    throw Error('task event/outbox deferred trigger guard must not gain broader execution grants');
  if(/(?:DISABLE\s+TRIGGER|ENABLE\s+ALWAYS\s+TRIGGER|SET\s+CONSTRAINTS|ALTER\s+CONSTRAINT)[\s\S]{0,240}task_transition_events_require_outbox/i.test(sql))
    throw Error('migration005 must not weaken deferred constraint-trigger semantics');
  if(/'INTENT'\s*,/.test(sql))throw Error('legacy INTENT journal stage forbidden');
  if(/\bOR\s+\(?\s*j\.outcome\s*<>\s*CASE\b/.test(sql))throw Error('journal outcome CASE operand must be parenthesized');
  if(/\b(COMMIT|ROLLBACK)\s*;/i.test(sql))throw Error('migration owns no transaction boundary');
  if((sql.match(/CREATE TABLE build_execution\./g)||[]).length!==5)throw Error('exactly five CTRL005 tables required');
  if((sql.match(/ENABLE ROW LEVEL SECURITY/g)||[]).length!==1)throw Error('single exhaustive RLS loop required');
  return true;
}

export function validateCatalogReadback(s){
  if(sha(Buffer.from(s))!=='224765aef18df98054f7a975ab88dc2f836697fbfe357ee6ca8b26ed233daa5d')
    throw Error('catalog readback bytes do not match the exact post-Attempt009 deferred-trigger proof');
  required(s,[
    "ns.nspname='build_control' AND p.proname='ensure_task_event_has_outbox'",
    'trigger_guard.prosecdef IS DISTINCT FROM true',
    "trigger_guard.owner_name IS DISTINCT FROM 'veroxa_pass_guardian'",
    'cardinality(trigger_guard.proconfig) IS DISTINCT FROM 2',
    "('search_path=pg_catalog, build_control'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true",
    "('row_security=off'=ANY(trigger_guard.proconfig)) IS DISTINCT FROM true",
    'trigger_guard.prosrc IS DISTINCT FROM $body$',
    'outbox.event_id = NEW.event_id',
    'outbox.event_sha256 = NEW.event_sha256',
    'outbox.created_at = NEW.occurred_at',
    "USING ERRCODE = '23514'",
    "position('EXECUTE' IN upper(trigger_guard.prosrc))<>0",
    "tr.tgname='task_transition_events_require_outbox'",
    'NOT tr.tgisinternal AND tr.tgconstraint<>0',
    "tr.tgdeferrable AND tr.tginitdeferred AND tr.tgenabled='O'",
    "con.contype='t'",
    "has_schema_privilege('public','build_control','USAGE')",
    "has_schema_privilege('veroxa_action_actor','build_control','USAGE')",
    "has_table_privilege('veroxa_action_actor','build_control.task_outbox_events','SELECT')",
    "has_function_privilege('public','build_control.ensure_task_event_has_outbox()','EXECUTE')",
    "has_function_privilege('veroxa_action_actor','build_control.ensure_task_event_has_outbox()','EXECUTE')",
    'ctrl005-catalog-readback-ok'
  ],'catalog readback');
  if(/\bUPDATE\s+pg_(?:proc|trigger|constraint|class)\b/i.test(s))
    throw Error('catalog readback must not mutate system catalogs');
  return true;
}

export function validateBootstrap(s){
  required(s,['BEGIN;','ROLLBACK;','005_build_control_execution_atomic_pass','ctrl005_test_fail_after_migration','ctrl005_catalog_readback.sql','COMMIT;','ctrl005-bootstrap-ok',
    "WHERE migration_id IN (\n  '001_build_control_ctrl001','002_build_control_program_dag',\n  '003_build_control_coordinator_safety','004_build_control_action_authority')"],'bootstrap');
  if(s.includes("migration_id LIKE '00%_build_control_%'"))throw Error('bootstrap predecessor count includes migration005');
  for(let i=1;i<=5;i++)required(s,[`ctrl00${i}_migration_sha256`],'bootstrap');
  return true;
}

export function validateDbTests(s){
  if(sha(Buffer.from(s))!=='1ba7b0cb20bb6c52e224b69b91f6904f52554913e47146ef412888709d81d03e')
    throw Error('database fixture bytes do not match the exact post-Attempt008 child-lease repair candidate');
  required(s,[
    'journal stage skipped','tests_passed',
    'ctrl005_fault_candidate','ctrl005_fault_authorization','ctrl005_fault_closeout','ctrl005_fault_link',
    'leader cannot release while a child lease remains live','verified_candidate',"version=3 AND status='passed'",
    'stale-head admission proof','stale-head closeout proof','stale-head receipt proof',
    'permission denied for function attest_execution_pass','unauthenticated action principal',
    "PERFORM 1 FROM build_execution.execution_attempts WHERE execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'",
    "EXCEPTION WHEN SQLSTATE '42501' THEN NULL",
    "(:'attempt_json'::jsonb)->>'coordinator_lease_id'",
    "(:'attempt_json'::jsonb)->'runtime_generation'",
    "(:'attempt_json'::jsonb)->'leader_fence_token'",
    "(:'attempt_json'::jsonb)->'fence_token'",
    "(:'attempt_json'::jsonb)->'coordinator_authorization_version'",
    "(:'attempt_json'::jsonb)->'action_authorization_version'",
    "build_execution.append_execution_journal_stage('EXEC-ATTEMPT-CTRL005-001','AUTHORITY_AND_FENCE_RECHECKED',jsonb_build_object(",
    "actor append journal API success after expected 42501 private read denial",
    actorCompletenessBoundary,
    actorAttestationBoundary,
    "('CTRL-851','GATE-850','WAVE-CTRL005-001',1,'ctrl005-successor',2,2,",
    "('CTRL-852','GATE-850','WAVE-CTRL005-001',1,'ctrl005-independent-child-proof',3,3,",
    "('CTRL-852',1,'planned','2026-09-20T00:00:10Z')",
    "INSERT INTO build_control.task_dependencies(task_id,depends_on_task_id,created_at) VALUES('CTRL-851','CTRL-850','2026-09-20T00:00:11Z');",
    "('LOCK-CTRL-852-SOURCE','CTRL-852','repository:ctrl005-helper-proof','2026-09-20T00:00:14Z')",
    "build_control.coordinator_dependency_sha256('CTRL-852') dep852",
    "'COORD-ADMISSION-CTRL005-852','TEST-AUTH-CTRL005-COORD-C',1,'1.0.0','PROGRAM-CTRL005-PROOF','WAVE-CTRL005-001',1,'CTRL-852',1,",
    "ARRAY['task:ctrl-852','file:ctrl005/helper'],clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',720);",
    childEligibilityBoundary,
    childAcquireBoundary,
    childReleaseBoundary,
    'changed successor receipt replay','assert_preclose','ctrl005_race_fixture_only','ctrl005-integration-sql-ok'
  ],'database tests');
  const dependencyInserts=s.match(/INSERT INTO build_control\.task_dependencies[\s\S]*?;/g)||[];
  if(dependencyInserts.length!==1||dependencyInserts[0].includes('CTRL-852'))
    throw Error('CTRL-851 must keep its exact CTRL-850 dependency and CTRL-852 must remain independent');
  const taskVersionInserts=s.match(/INSERT INTO build_control\.task_versions[\s\S]*?;/g)||[];
  if(taskVersionInserts.length<1||!taskVersionInserts[0].includes("('CTRL-850',1,'planned'")||taskVersionInserts[0].includes("'CTRL-850',1,'passed'"))
    throw Error('fixture must not fabricate predecessor PASS before the real atomic closeout');
  if((s.match(/build_control\.acquire_coordinator_task_lease\(/g)||[]).length!==1||
     (s.match(/build_control\.release_coordinator_lease\(:'child_lease_id'/g)||[]).length!==1)
    throw Error('fixture must acquire and release exactly one matching independent child lease');
  if(/(?:CREATE(?:\s+OR\s+REPLACE)?|DROP)\s+FUNCTION\s+build_control\.project_eligible_set|UPDATE\s+build_control\.task_(?:versions|heads)|DELETE\s+FROM\s+build_control\.task_dependencies/i.test(s))
    throw Error('fixture must not weaken or rewrite product eligibility state');
  if(s.includes("'lease_id',a.coordinator_lease_id,'runtime_generation',a.runtime_generation"))
    throw Error('actor fixture must not construct journal payload from the private execution_attempts table');
  if(s.includes("pg_temp.expect_failure($q$SELECT build_execution.execution_journal_complete"))
    throw Error('actor completeness denial must not use a SECURITY DEFINER failure helper');
  if(/\bEXECUTE\b[\s\S]{0,240}execution_journal_complete/i.test(s))
    throw Error('actor completeness denial must be a direct invoker-context call');
  if(/SECURITY DEFINER[\s\S]{0,600}execution_journal_complete/i.test(s))
    throw Error('actor completeness denial must not use a definer-context wrapper');
  if(s.includes("pg_temp.expect_failure($q$SELECT build_execution.attest_execution_pass('EXEC-ATTEMPT-CTRL005-001','{}')$q$,'42501:permission denied for function attest_execution_pass')"))
    throw Error('actor attestation denial must not use a SECURITY DEFINER failure helper');
  if(/\bEXECUTE\b[\s\S]{0,240}attest_execution_pass/i.test(s))
    throw Error('actor attestation denial must be a direct invoker-context call');
  if(/SECURITY DEFINER[\s\S]{0,600}attest_execution_pass/i.test(s))
    throw Error('actor attestation denial must not use a definer-context wrapper');
  if(/\bWHEN\s+OTHERS\b/i.test(s))throw Error('database fixture must not swallow unexpected actor ACL failures');
  return true;
}

export function validateRunnerSemantics(s){
  const exactRunHelper=[
    'const run=(cmd,args,options={})=>{',
    "  const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:60000,env:{...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'},...options});",
    '  if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`); return r;',
    '};'
  ].join('\n');
  const exactPsqlHelper="const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);";
  const exactReleaseSelector=[
    'FROM build_execution.execution_attempts a',
    '    JOIN build_execution.execution_closeout_links l ON l.execution_attempt_id=a.execution_attempt_id',
    '    JOIN build_control.coordinator_lease_events r',
    '      ON r.event_id=l.release_event_id AND r.lease_id=a.coordinator_lease_id',
    '    JOIN build_control.coordinator_leases c ON c.lease_id=a.coordinator_lease_id',
    '    JOIN build_control.coordinator_runtime_state s ON s.lease_id=a.coordinator_lease_id',
    "    WHERE a.execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'",
    "      AND c.program_id='PROGRAM-CTRL005-PROOF' AND c.wave_id=a.wave_id AND c.control_epoch=a.control_epoch",
    "      AND c.task_id=a.task_id AND a.task_id='CTRL-850' AND c.task_version=a.planned_task_version",
    '      AND c.attempt_id=a.coordinator_attempt_id AND c.runtime_generation=a.runtime_generation',
    '      AND c.leader_fence_token=a.leader_fence_token AND c.fence_token=a.fence_token',
    '      AND c.authorization_record_id=a.coordinator_authorization_id',
    '      AND c.authorization_version=a.coordinator_authorization_version',
    '      AND c.action_class=a.coordinator_action_class AND c.lock_set_sha256=a.lock_set_sha256',
    '      AND r.task_id=a.task_id AND r.attempt_id=a.coordinator_attempt_id',
    '      AND r.runtime_generation=a.runtime_generation AND r.leader_fence_token=a.leader_fence_token',
    '      AND r.fence_token=a.fence_token AND r.authorization_record_id=a.coordinator_authorization_id',
    '      AND r.authorization_version=a.coordinator_authorization_version',
    '      AND r.action_class=a.coordinator_action_class AND r.lock_set_sha256=a.lock_set_sha256',
    "      AND r.event_kind='released'",
    "      AND r.idempotency_key='coord-event:ctrl005-release:'||substr(a.execution_attempt_id,14)",
    "      AND r.request_sha256=encode(sha256(convert_to('ctrl005-release:'||l.journal_binding_sha256,'UTF8')),'hex')",
    "      AND s.event_kind='released' AND s.live IS FALSE"
  ].join('\n');
  const exactReleaseFacts=[
    "  const releaseFacts=run('psql',['-X','--tuples-only','--no-align','--dbname',url,'--command',`SELECT concat_ws('|',",
    '      c.program_id,a.task_id,a.coordinator_attempt_id,a.coordinator_lease_id,l.release_event_id,',
    '      r.idempotency_key,r.event_kind::text,s.event_kind::text,s.live::text) ${releaseSelector}`]).stdout.trim().split(\'|\');',
    '  if(releaseFacts.length!==9',
    "    ||releaseFacts[0]!=='PROGRAM-CTRL005-PROOF'||releaseFacts[1]!=='CTRL-850'||releaseFacts[2]!=='ATTEMPT-CTRL005-850'",
    '    ||!/^COORD-LEASE-[0-9a-f]{64}$/.test(releaseFacts[3])||!/^COORD-EVENT-[0-9a-f]{64}$/.test(releaseFacts[4])',
    "    ||releaseFacts[5]!=='coord-event:ctrl005-release:CTRL005-001'||releaseFacts[6]!=='released'",
    "    ||releaseFacts[7]!=='released'||releaseFacts[8]!=='false')throw Error('exact correlated coordinator release facts absent');",
    '  process.stdout.write(`ctrl005-release-facts program=${releaseFacts[0]} task=${releaseFacts[1]} attempt=${releaseFacts[2]} lease=${releaseFacts[3]} event=${releaseFacts[4]} reason=${releaseFacts[5]} status=${releaseFacts[7]} live=${releaseFacts[8]}\\n`);'
  ].join('\n');
  const exactCloseContention='  const closeWinners=await Promise.all([raceProcess(url,closeSql),raceProcess(url,closeSql)]);';
  const exactReceiptContention='  const receiptWinners=await Promise.all([raceProcess(url,receiptSql),raceProcess(url,receiptSql)]);';
  const exactCatalogReadback="  marker(psql(url,'db/tests/ctrl005_catalog_readback.sql'),'ctrl005-catalog-readback-ok');";
  const exactFingerprintReadback="  if(!psql(url,'db/tests/ctrl005_fingerprint.sql').stdout.includes('CTRL005_FINGERPRINT '))throw Error('fingerprint absent');";
  const exactFinalMarkers="  process.stdout.write('ctrl005-concurrency-ok\\nctrl005-postgres-ok\\n');";
  const exactCloseoutAgreement="  if(closeEventIds[0]!==closeEventIds[1])throw Error('closeout contenders returned different events');";
  const exactBundleAssertion="  if(verifyBundle!=='1|1|1|1|1|1|1|1|1')throw Error('concurrent closeout did not leave one complete atomic winner: '+verifyBundle);";
  const mainStart='export async function main(){';
  const mainEnd="\n}\n\nif(process.argv[2]==='--self-test-target-safety')";
  const bootstrapSequence="  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});\n  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);";
  const exactBootstrapPrelude=[
    mainStart,
    "  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);",
    "  const files=[1,2,3,4,5].map(n=>`db/migrations/00${n}_build_control_${['ctrl001','program_dag','coordinator_safety','action_authority','execution_atomic_pass'][n-1]}.sql`);",
    '  const vars=Object.fromEntries(files.map((p,i)=>[`ctrl00${i+1}_migration_sha256`,sha(p)]));',
    '  // Target creation and PostgreSQL provisioning are deliberately outside this',
    '  // bounded runner. The caller supplies one already-disposable empty database.',
    bootstrapSequence
  ].join('\n');
  const exactMainInvocation="else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();";
  const exactReleaseDeclaration=`  const releaseSelector=\`${exactReleaseSelector}\`;`;
  if(s.split(mainStart).length-1!==1||s.split(mainEnd).length-1!==1)
    throw Error('runner must have one exact main scope');
  const mainStartOffset=s.indexOf(mainStart);
  const mainCloseOffset=s.indexOf(mainEnd)+2;
  const prefix=s.slice(0,mainStartOffset);
  const main=s.slice(mainStartOffset,mainCloseOffset);
  const suffix=s.slice(mainCloseOffset);
  if(Buffer.byteLength(prefix)!==3070||sha(Buffer.from(prefix))!=='48e57431381ccbb6de18c4fb1f97ab3b4a1a9f0e9a57964984841f18902267ea')
    throw Error('runner must match the exact canonical pre-main execution shell');
  if(Buffer.byteLength(main)!==9323||sha(Buffer.from(main))!=='8708fcdd3611d0e06d6f9da28aca9842e520fb70a8c6d00804c047703c77c739')
    throw Error('runner main must match the exact canonical unconditional success path');
  if(Buffer.byteLength(suffix)!==171||sha(Buffer.from(suffix))!=='0e4e83f0fb7c65d8c02bc9316fb1f53a41b3db202da0cf0337f6870d34957c54')
    throw Error('runner must match the exact canonical post-main invocation shell');
  required(s,['--self-test-target-safety','127.0.0.1','ctrl005_test_fail_after_migration','ctrl005_absent.sql',
    bootstrapSequence,
    'if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`)',
    '005_ctrl005.sql',exactCloseContention,exactReceiptContention,'close_execution_pass_atomic','consume_successor_outbox',
    '/CTRL-EVT-[0-9a-f]{64}/g','closeEventIds[0]!==closeEventIds[1]',
    'build_control.current_state_invalidations',"event_type='build.task.passed.successor_projection'",
    'build_control.task_outbox_events','build_control.task_pass_bundle_is_complete',
    "r.consumer_principal_id='PRINCIPAL-TEST-ACTOR' AND r.receipt_sha256=repeat('5',64)",
    "(SELECT count(*) FROM build_control.task_versions WHERE task_id='CTRL-850' AND version=2 AND status='verified_candidate')",
    exactReleaseDeclaration,exactReleaseFacts,'(SELECT count(*) ${releaseSelector})',
    "verifyBundle!=='1|1|1|1|1|1|1|1|1'",'verifyReceipt.stdout.trim()',
    exactCatalogReadback,exactFingerprintReadback,exactFinalMarkers],'runner');
  if(!s.includes(`${exactRunHelper}\n${exactPsqlHelper}`))
    throw Error('run and psql helpers must be adjacent exact fail-closed implementations');
  if(s.split(exactRunHelper).length-1!==1||s.split(exactPsqlHelper).length-1!==1)
    throw Error('run and psql helpers must each have one exact implementation');
  if(!main.startsWith(exactBootstrapPrelude))
    throw Error('predecessor bootstraps must be unconditionally reached in the exact main prelude');
  if(s.split(exactMainInvocation).length-1!==1)
    throw Error('main invocation must propagate every synchronous or asynchronous failure');
  const lexicalMain=main.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,m=>' '.repeat(m.length));
  if(/\\u(?:[\da-fA-F]{4}|\{[\da-fA-F]+\})/.test(lexicalMain))
    throw Error('escaped identifiers are forbidden in main');
  const psqlTokens=[...lexicalMain.matchAll(/\bpsql\b/g)];
  if(psqlTokens.length!==13||psqlTokens.some(m=>!/^\s*\(/.test(lexicalMain.slice(m.index+m[0].length))))
    throw Error('main must contain only the 13 direct calls to the top-level psql helper');
  if(/\b(?:try|catch)\b/.test(lexicalMain))
    throw Error('main must not catch or swallow synchronous bootstrap failures');
  for(const stale of ['pass-event:','build_control.dependent_task_invalidations','event_kind=\'PASS\'','build_control.task_transition_outbox'])
    if(s.includes(stale))throw Error('runner uses noncanonical runtime readback: '+stale);
  if(!/^  psql\(url,'db\/bootstrap\/bootstrap_ctrl001\.psql',\{migration_sha256:vars\.ctrl001_migration_sha256\}\);$/m.test(s))
    throw Error('bootstrap001 must be a direct exact-key fail-closed call');
  if((s.match(/bootstrap_ctrl001\.psql/g)||[]).length!==1)throw Error('bootstrap001 must execute exactly once');
  if(s.includes('{ctrl001_migration_sha256:vars.ctrl001_migration_sha256}'))throw Error('bootstrap001 wrong variable name');
  if(s.includes('LEASE-CTRL005-850'))throw Error('runner must not use a fabricated coordinator lease ID');
  const declarationOffset=s.indexOf(exactReleaseDeclaration);
  if(declarationOffset<0)throw Error('exact release selector declaration must be present');
  if((s.match(/\breleaseSelector\b/g)||[]).length!==3)
    throw Error('runner must have no commented, dead, duplicated, shadowed, or aliased release selector');
  if(s.split(exactReleaseDeclaration).length-1!==1||s.split('${releaseSelector}').length-1!==2)
    throw Error('runner must use one exact correlated release selector for facts and aggregate count');
  if(s.split(exactBundleAssertion).length-1!==1)
    throw Error('runner must have one exact nine-component bundle assertion');
  const proofStart=s.indexOf(exactReleaseDeclaration);
  const proofEnd=s.indexOf(exactBundleAssertion)+exactBundleAssertion.length;
  const releaseProof=s.slice(proofStart,proofEnd);
  if(sha(Buffer.from(releaseProof))!=='470218fb500a47ac438a860fd817b39e7494fcb830949e8b4a25ae0718f5008b')
    throw Error('release selector, actual facts log and nine-component bundle assertion must be one exact sequence');
  if(s.slice(proofStart-exactCloseoutAgreement.length-1,proofStart)!==`${exactCloseoutAgreement}\n`
    ||s.slice(proofEnd,proofEnd+'\n  const receiptFacts='.length)!=='\n  const receiptFacts=')
    throw Error('release proof must be directly bounded by closeout agreement and receipt proof');
  if(/\b(?:OR|EXISTS)\b/i.test(exactReleaseSelector))
    throw Error('exact release selector must not contain fallback OR or uncorrelated EXISTS');
  if((s.match(/\(SELECT count\(\*\) \$\{releaseSelector\}\)/g)||[]).length!==1)
    throw Error('runner must count exactly one fully correlated coordinator release row');
  if(s.includes('shell:true'))throw Error('runner must not use a shell');
  return true;
}

export function validateRunner(s){
  if(sha(Buffer.from(s))!=='8c3ef0900776ef89dbd04c7c35ab522efd75077b9bc130fd0b9d4f6872bdafeb')
    throw Error('runner bytes do not match the exact post-Attempt010 correlated-release candidate');
  return validateRunnerSemantics(s);
}

export function validateSource(root){
  const rows=inventory(root), aggregate=immutableAggregate(rows);
  if(aggregate.count!==IMMUTABLE_COUNT||aggregate.sha256!==IMMUTABLE_AGGREGATE)
    throw Error(`immutable baseline changed: ${aggregate.count}/${aggregate.sha256}`);
  for(const p of MUTABLE_PATHS)if(!rows.some(x=>x.path===p))throw Error('missing admitted path: '+p);
  validateSql(fs.readFileSync(path.join(root,'db/migrations/005_build_control_execution_atomic_pass.sql'),'utf8'));
  if(sha(fs.readFileSync(path.join(root,'db/migrations/002_build_control_program_dag.sql')))!==MIGRATION002_SHA256)
    throw Error('frozen migration002 bytes changed');
  validateBootstrap(fs.readFileSync(path.join(root,'db/bootstrap/bootstrap_ctrl005.psql'),'utf8'));
  validateDbTests(fs.readFileSync(path.join(root,'db/tests/005_ctrl005.sql'),'utf8'));
  validateCatalogReadback(fs.readFileSync(path.join(root,'db/tests/ctrl005_catalog_readback.sql'),'utf8'));
  validateRunner(fs.readFileSync(path.join(root,'scripts/test-ctrl005-postgres.mjs'),'utf8'));
  const workflows=rows.filter(x=>x.path.startsWith('.github/workflows/')).map(x=>x.path).sort();
  const expectedWorkflows=['.github/workflows/ctrl001.yml','.github/workflows/ctrl002.yml','.github/workflows/ctrl003-r1.yml','.github/workflows/ctrl003.yml','.github/workflows/ctrl004.yml'].sort();
  if(JSON.stringify(workflows)!==JSON.stringify(expectedWorkflows))throw Error('workflow inventory changed');
  return {rows,aggregate,candidate:{count:rows.length,bytes:rows.reduce((n,x)=>n+x.bytes,0),manifest_sha256:sha(rows.map(x=>`${x.sha256}  ./${x.path}\n`).join(''))}};
}
