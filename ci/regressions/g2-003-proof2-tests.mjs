import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inventory,validateProof2Inventory,validateCarrierSource,validateMigrationRepair,validateCriticalSources,
 CARRIER_PATHS,MIGRATION_PATH,BASE_TREE,BASE_MANIFEST,ACTIVATION_PATH} from './g2-003-proof2-source-contract.mjs';
import {validateActivation,validateNativeRunContext,sqlStdinFor,validateSqlGroupOutput,
 executeApiLiveProof,classifyApiFailure,SQL_GROUPS,IMAGE,NODE_SHA256,NODE_BYTES,REPOSITORY,REF,WORKFLOW_PATH}
 from '../../scripts/test-g2-003-postgres-live-proof2.mjs';
import {fixtures,identityEvidence,boundedFailureClass,runProof2Child,
 verifyDeniedWithoutMutation} from '../../scripts/test-g2-003-api-live-proof2.mjs';
import {validateEvidence} from '../../product-os/truth/index.mjs';
import {createAuthorityDeriver} from '../../product-os/identity/index.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)
 ?`[${value.map(canonical).join(',')}]`
 :`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const comment=()=>{
 const text='G2-003 proof2 exact review and single-run authority';
 const m={author_id:287048686,author_login:'farazmunirgohar-vxa',body_utf8_bytes:Buffer.byteLength(text),
  body_utf8_sha256:sha(text),comment_id:5877414359,conversation_kind:'issue',conversation_number:129,
  created_at:'2026-09-28T20:30:00Z',html_url:`https://github.com/${REPOSITORY}/issues/129#issuecomment-5877414359`,
  node_id:'IC_syntheticProof2',repository_full_name:REPOSITORY,repository_id:1353041974,
  updated_at:'2026-09-28T20:30:00Z'};
 return {schema:'GITHUB_COMMENT_READBACK/v2',comment_manifest:m,comment_manifest_sha256:sha(canonical(m))};
};
const marker=(candidate,now=Date.parse('2026-09-28T20:31:00Z'))=>({schema:'G2_003_DISPOSABLE_ACTIVATION_PROOF2/v1',
 repository:REPOSITORY,workflow:WORKFLOW_PATH,ref:REF,
 predecessor:{commit:'95637de7399171cb7bdf4c9bda14f6cb71258911',tree:BASE_TREE,
  manifest_sha256:BASE_MANIFEST,files:474},
 carrier:{parent_commit:'a'.repeat(40),tree:candidate.candidate.tree,
  manifest_sha256:candidate.candidate.manifest_sha256,files:482,additions:candidate.additions},
 authority:{issue:129,admission_comment:5877414358,comment_readback:comment()},limits:{runs:1,attempt:1},
 image:{reference:IMAGE},actions:{checkout:'11bd71901bbe5b1630ceea73d27597364c9af683',
  setup_node:'49933ea5288caeca8642d1e84afbd3f7d6820020'},
 node:{version:'v24.19.0',bytes:NODE_BYTES,sha256:NODE_SHA256,path_suffix:'/node/24.19.0/x64/bin/node'},
 nonce:'f'.repeat(64),expires_at:new Date(now+3600000).toISOString()});

test('exact 474-file predecessor, one narrow migration edit and eight new paths',()=>{
 const x=validateCarrierSource(root);
 assert.equal(x.base.files,474);assert.equal(x.base.tree,BASE_TREE);
 assert.equal(x.base.manifest_sha256,BASE_MANIFEST);assert.equal(x.frozen.files,473);
 assert.equal(x.candidate.files,482);assert.deepEqual(x.additions.map(i=>i.path),CARRIER_PATHS);
 assert.equal(inventory(root).some(i=>i.path===ACTIVATION_PATH),false);
});
test('migration reconstruction rejects any second semantic change',()=>{
 const sql=fs.readFileSync(path.join(root,MIGRATION_PATH),'utf8');
 assert.equal(validateMigrationRepair(sql),true);
 assert.throws(()=>validateMigrationRepair(sql.replace('floor(extract(epoch from statement_timestamp()))::bigint',
  'extract(epoch from statement_timestamp())::bigint')),/CLOCK_REPAIR/);
 assert.throws(()=>validateMigrationRepair(sql.replace('owner_confirmation','owner_confirmation_changed')),/MIGRATION_DRIFT/);
});
test('adversarial temporal, per-denial, and child-exit mutations fail source validation',()=>{
 const original={
  temporal:fs.readFileSync(path.join(root,'supabase/tests/g2_003_truth_temporal_boundary.sql'),'utf8'),
  child:fs.readFileSync(path.join(root,'scripts/test-g2-003-api-live-proof2.mjs'),'utf8'),
  runner:fs.readFileSync(path.join(root,'scripts/test-g2-003-postgres-live-proof2.mjs'),'utf8')};
 assert.equal(validateCriticalSources(original),true);
 const temporal=original.temporal.replaceAll('raise exception','null; -- raise exception');
 const child=original.child.replace('const after=digest();','const after=before;');
 const runner=original.runner.replace(
  'if(result.error||result.status!==0||result.signal!==null||result.stderr.length!==0){',
  'if(false&&result.error&&result.status!==0&&result.signal!==null&&result.stderr.length!==0){');
 assert.notEqual(temporal,original.temporal);
 assert.notEqual(child,original.child);
 assert.notEqual(runner,original.runner);
 assert.throws(()=>validateCriticalSources({...original,temporal}),/CRITICAL_IDENTITY:temporal/);
 assert.throws(()=>validateCriticalSources({...original,child}),/CRITICAL_IDENTITY:child/);
 assert.throws(()=>validateCriticalSources({...original,runner}),/CRITICAL_IDENTITY:runner/);
});
test('inventory mutation rejects hidden path, frozen blob and mode deviations',()=>{
 const rows=inventory(root);
 assert.throws(()=>validateProof2Inventory([...rows,{...rows[0],path:'unauthorized.txt'}]),/COUNT/);
 assert.throws(()=>validateProof2Inventory(rows.map(i=>i.path==='AGENTS.md'?{...i,blob:'0'.repeat(40)}:i)),/FROZEN_DRIFT/);
 assert.throws(()=>validateProof2Inventory(rows.map(i=>i.path===MIGRATION_PATH?{...i,mode:'755'}:i)),/MIGRATION/);
 assert.throws(()=>validateProof2Inventory(rows.map(i=>i.path===CARRIER_PATHS[0]?{...i,mode:'755'}:i)),/ADMISSION/);
 const activation={path:ACTIVATION_PATH,mode:'644',bytes:10,sha256:'e'.repeat(64),blob:'e'.repeat(40)};
 assert.throws(()=>validateProof2Inventory([...rows,activation]),/MARKER/);
 assert.equal(validateProof2Inventory([...rows,activation],{activation:true}).candidate.files,482);
});
test('proof2 route is distinct, first-attempt, pinned, tokenless and artifact-free',()=>{
 const workflow=fs.readFileSync(path.join(root,WORKFLOW_PATH),'utf8');
 assert(workflow.includes('runtime/g2-003-disposable-proof2-20260928'));
 assert(!workflow.includes('runtime/g2-003-disposable-proof1-20260928'));
 assert(workflow.includes('github.run_attempt == 1'));
 assert(workflow.includes('persist-credentials: false'));
 assert(!workflow.includes('workflow_dispatch:'));
 assert(!workflow.includes('upload-artifact'));
 assert.deepEqual(SQL_GROUPS,['fresh-instance','bootstrap','tenant-migration','truth-migration',
  'truth-sql-proof','temporal-boundary','post-proof-readback','cleanup']);
});
test('proof2 marker and run context reject stale predecessor, old route and missing later authority',()=>{
 const x=validateCarrierSource(root),now=Date.parse('2026-09-28T20:31:00Z');
 const m=marker(x,now);assert.equal(validateActivation(m,now),true);
 for(const edited of [{...m,predecessor:{...m.predecessor,files:467}},
  {...m,ref:'refs/heads/runtime/g2-003-disposable-proof1-20260928'},
  {...m,carrier:{...m.carrier,files:474}},
  {...m,authority:{...m.authority,comment_readback:{...m.authority.comment_readback,
   comment_manifest:{...m.authority.comment_readback.comment_manifest,comment_id:5877414358}}}}])
  assert.throws(()=>validateActivation(edited,now));
 const env={CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_REPOSITORY:REPOSITORY,GITHUB_REPOSITORY_ID:'1353041974',GITHUB_REF:REF,
  GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'b'.repeat(40),GITHUB_RUN_ID:'123456',
  GITHUB_WORKFLOW_REF:`${REPOSITORY}/${WORKFLOW_PATH}@${REF}`,GITHUB_WORKFLOW_SHA:'b'.repeat(40),
  G2_003_PROOF2_SERVICE_CONTAINER_ID:'c'.repeat(64)};
 assert.equal(validateNativeRunContext(env).container,'c'.repeat(64));
 assert.throws(()=>validateNativeRunContext({...env,GITHUB_RUN_ATTEMPT:'2'}));
});
test('fractional-second repair proof is deterministic and SQL transport exact',()=>{
 const sql=fs.readFileSync(path.join(root,'supabase/tests/g2_003_truth_temporal_boundary.sql'),'utf8');
 assert(sql.includes("interval '0.75 seconds'"));
 assert.equal(Math.floor(2000000000.75),2000000000);
 assert.equal(Math.round(2000000000.75),2000000001);
 const input=sqlStdinFor('temporal-boundary',Buffer.from(sql));
 assert(input.toString().includes('G2_003_DB_MARKER/v1|group=temporal-boundary'));
 const result={status:0,signal:null,stderr:Buffer.alloc(0),
  stdout:Buffer.from('G2_003_DB_MARKER/v1|group=temporal-boundary|db=postgres|user=postgres|server=170011\n')};
 assert.equal(validateSqlGroupOutput('temporal-boundary',result).includes('temporal-boundary'),true);
 assert.throws(()=>validateSqlGroupOutput('temporal-boundary',
  {...result,stdout:Buffer.concat([result.stdout,Buffer.from('\n')])}));
});
test('live child failure reports only bounded stage and class; parent keeps exit and hashes',async()=>{
 assert.equal(boundedFailureClass(Object.assign(Error('x'),{code:'ERR_ASSERTION'})),'ASSERTION');
 assert.equal(boundedFailureClass(Error('G2_003_API_PSQL')),'DATABASE');
 const output=[];const previous=process.exitCode;
 const ok=await runProof2Child(async()=>{throw Error('SECRET claim and source content');},x=>output.push(x));
 process.exitCode=previous;
 assert.equal(ok,false);assert.equal(output.length,1);
 assert.deepEqual(JSON.parse(output[0]),{schema:'G2_003_API_FAILURE_PROOF2/v1',stage:'INIT',class:'UNEXPECTED'});
 assert(!output[0].includes('SECRET'));
 const childResult={status:1,signal:null,stdout:Buffer.alloc(0),stderr:Buffer.from(output[0])};
 assert.deepEqual(classifyApiFailure(childResult).stage,'INIT');
 let failure;
 try{executeApiLiveProof('c'.repeat(64),()=>childResult);}catch(error){failure=error;}
 assert.equal(failure.message,'G2_003_API_PROCESS');
 assert.equal(failure.apiFailure.class,'UNEXPECTED');
 assert.equal(failure.apiFailure.exit,1);
 assert.equal(failure.apiFailure.stderr_sha256,sha(childResult.stderr));
 assert(!JSON.stringify(failure.apiFailure).includes('SECRET'));
 const malformed=classifyApiFailure({...childResult,stderr:Buffer.from('secret raw diagnostic')});
 assert.equal(malformed.stage,'UNCLASSIFIED');
 assert(!JSON.stringify(malformed).includes('secret raw'));
 let malformedOutput;
 try{executeApiLiveProof('c'.repeat(64),()=>({status:0,signal:null,
   stdout:Buffer.from('claim content from a malformed child'),stderr:Buffer.alloc(0)}));}
 catch(error){malformedOutput=error;}
 assert.equal(malformedOutput.apiFailure.stage,'UNCLASSIFIED');
 assert.equal(malformedOutput.apiFailure.class,'PROTOCOL');
 assert(!JSON.stringify(malformedOutput.apiFailure).includes('claim content'));
 const successfulLine=Buffer.from(`${JSON.stringify({schema:'G2_003_API_LIVE_PROOF_PROOF2/v1',
  outcome:'PASS',owners:2,service_reads:1,confirmations:2,denials:14,denial_state_checks:14,
  state_before_sha256:'a'.repeat(64),state_after_sha256:'a'.repeat(64),query_calls:30})}\n`);
 let nonzeroWithSuccess;
 try{executeApiLiveProof('c'.repeat(64),()=>({status:1,signal:null,
   stdout:successfulLine,stderr:Buffer.alloc(0)}));}catch(error){nonzeroWithSuccess=error;}
 assert.equal(nonzeroWithSuccess?.message,'G2_003_API_PROCESS');
 assert.equal(nonzeroWithSuccess?.apiFailure?.exit,1);
});
test('per-denial state comparison detects mutation after an expected denial',async()=>{
 let value='before';
 await verifyDeniedWithoutMutation(async()=>{throw Object.assign(Error('denied'),{code:'scope_denied'});},
  {kind:'error',code:'scope_denied'},()=>value);
 await assert.rejects(()=>verifyDeniedWithoutMutation(async()=>{
  value='after';throw Object.assign(Error('denied'),{code:'scope_denied'});
 },{kind:'error',code:'scope_denied'},()=>value),/denied operation mutated/);
});
test('proof2 fixtures remain digest valid and per-denial checks are preserved',()=>{
 const deriver=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',expectedAudience:'product.identity',
  clock:()=>Math.floor(Date.now()/1000),verifyAuthenticatedEvidence:v=>({authenticated:true,evidence_digest:v.evidence_digest})});
 assert.equal(deriver.deriveAuthority(identityEvidence({id:'tenant.alpha'})).principal_kind,'human');
 assert.equal(deriver.deriveAuthority(identityEvidence({id:'tenant.alpha'},true)).principal_kind,'product_service');
 for(const item of fixtures)assert.equal(validateEvidence(item.record).digest,item.record.digest);
 const child=fs.readFileSync(path.join(root,'scripts/test-g2-003-api-live-proof2.mjs'),'utf8');
 assert(child.includes('verifyDeniedWithoutMutation'));
 assert(child.includes('const denials=denialStateChecks;'));
 assert(!child.includes('await denied('));
});
