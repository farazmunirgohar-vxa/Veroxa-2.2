import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inventory,validateCarrierSource,validateCarrierInventory,validateWorkflowText,
 CARRIER_PATHS,BASE_TREE,BASE_MANIFEST,ACTIVATION_PATH} from './g2-003-runtime-carrier-contract.mjs';
import {validateActivation,validateAuthorityReadback,validateNativeRunContext,
 sqlStdinFor,validateSqlGroupOutput,executeSqlGroup,executeApiLiveProof,
 REPOSITORY,REF,WORKFLOW_PATH,IMAGE,NODE_SHA256,NODE_BYTES} from '../../scripts/test-g2-003-postgres-live.mjs';
import {identityEvidence,fixtures,claim,verifyDeniedWithoutMutation} from '../../scripts/test-g2-003-api-live.mjs';
import {createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {validateEvidence} from '../../product-os/truth/index.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)
 ?`[${value.map(canonical).join(',')}]`
 :`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const rows=()=>inventory(root);
const comment=()=>{
 const body='G2-003 reviewer source PASS, exact carrier and one-run authorization';
 const manifest={author_id:287048686,author_login:'farazmunirgohar-vxa',
  body_utf8_bytes:Buffer.byteLength(body),body_utf8_sha256:sha(body),comment_id:5876771132,
  conversation_kind:'issue',conversation_number:129,created_at:'2026-09-28T20:00:00Z',
  html_url:`https://github.com/${REPOSITORY}/issues/129#issuecomment-5876771132`,
  node_id:'IC_futureSynthetic',repository_full_name:REPOSITORY,repository_id:1353041974,
  updated_at:'2026-09-28T20:00:00Z'};
 return {schema:'GITHUB_COMMENT_READBACK/v2',comment_manifest:manifest,
  comment_manifest_sha256:sha(canonical(manifest))};
};
const marker=(candidate,now=Date.parse('2026-09-28T20:01:00Z'))=>({
 schema:'G2_003_DISPOSABLE_ACTIVATION/v1',repository:REPOSITORY,workflow:WORKFLOW_PATH,ref:REF,
 predecessor:{commit:'30841f768dad24978cc242b5ea398d66db302755',tree:BASE_TREE,
  manifest_sha256:BASE_MANIFEST,files:467},
 carrier:{parent_commit:'a'.repeat(40),tree:candidate.candidate.tree,
  manifest_sha256:candidate.candidate.manifest_sha256,files:474,additions:candidate.additions},
 authority:{issue:129,admission_comment:5876771131,comment_readback:comment()},
 limits:{runs:1,attempt:1},image:{reference:IMAGE},
 actions:{checkout:'11bd71901bbe5b1630ceea73d27597364c9af683',
  setup_node:'49933ea5288caeca8642d1e84afbd3f7d6820020'},
 node:{version:'v24.19.0',bytes:NODE_BYTES,sha256:NODE_SHA256,
  path_suffix:'/node/24.19.0/x64/bin/node'},nonce:'f'.repeat(64),
 expires_at:new Date(now+3600000).toISOString()});
const env=()=>({CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:REPOSITORY,GITHUB_REPOSITORY_ID:'1353041974',GITHUB_REF:REF,
 GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'b'.repeat(40),
 GITHUB_RUN_ID:'12345678',GITHUB_WORKFLOW_REF:`${REPOSITORY}/${WORKFLOW_PATH}@${REF}`,
 GITHUB_WORKFLOW_SHA:'b'.repeat(40),G2_003_SERVICE_CONTAINER_ID:'c'.repeat(64)});

test('exact 467-file predecessor and seven new mode-0644 paths; marker absent',()=>{
 const v=validateCarrierSource(root);
 assert.equal(v.base.files,467);assert.equal(v.base.tree,BASE_TREE);
 assert.equal(v.base.manifest_sha256,BASE_MANIFEST);assert.equal(v.candidate.files,474);
 assert.deepEqual(v.additions.map(x=>x.path),CARRIER_PATHS);
 assert.equal(rows().some(x=>x.path===ACTIVATION_PATH),false);
});
test('inventory rejects hidden addition, predecessor drift, mode and premature marker',()=>{
 const candidate=rows();
 assert.throws(()=>validateCarrierInventory([...candidate,{...candidate[0],path:'unauthorized'}]),/COUNT/);
 assert.throws(()=>validateCarrierInventory(candidate.map(x=>x.path==='AGENTS.md'?{...x,blob:'0'.repeat(40)}:x)),/PREDECESSOR/);
 assert.throws(()=>validateCarrierInventory(candidate.map(x=>x.path===CARRIER_PATHS[0]?{...x,mode:'755'}:x)),/ADMISSION/);
 const fake={path:ACTIVATION_PATH,mode:'644',bytes:10,sha256:'e'.repeat(64),blob:'e'.repeat(40)};
 assert.throws(()=>validateCarrierInventory([...candidate,fake]),/ACTIVATION_PRESENCE/);
 assert.equal(validateCarrierInventory([...candidate,fake],{activation:true}).candidate.files,474);
 assert.throws(()=>validateCarrierInventory([...candidate,{...fake,mode:'600'}],{activation:true}),/ACTIVATION_PRESENCE/);
});
test('workflow routing is singular first-push and inert on alternate triggers',()=>{
 const workflow=fs.readFileSync(path.join(root,WORKFLOW_PATH),'utf8');
 assert.equal(validateWorkflowText(workflow),true);
 for(const changed of [workflow.replace('github.run_attempt == 1','github.run_attempt >= 1'),
  workflow.replace('persist-credentials: false','persist-credentials: true'),
  `${workflow}\nworkflow_dispatch:\n`,workflow.replace('runtime/g2-003-disposable-proof1-20260928','main')])
  assert.throws(()=>validateWorkflowText(changed),/WORKFLOW/);
});
test('future issue readback is structurally bound but not claimed to exist',()=>{
 const candidate=validateCarrierSource(root),now=Date.parse('2026-09-28T20:01:00Z');
 const m=marker(candidate,now);
 assert.equal(validateActivation(m,now),true);
 for(const edited of [
  {...m,authority:{...m.authority,comment_readback:{...m.authority.comment_readback,
   comment_manifest:{...m.authority.comment_readback.comment_manifest,conversation_number:128}}}},
  {...m,authority:{...m.authority,comment_readback:{...m.authority.comment_readback,comment_manifest_sha256:'0'.repeat(64)}}},
  {...m,authority:{...m.authority,admission_comment:1}},
  {...m,limits:{runs:2,attempt:1}},
  {...m,carrier:{...m.carrier,files:473}},
  {...m,predecessor:{...m.predecessor,tree:'0'.repeat(40)}}])
  assert.throws(()=>validateActivation(edited,now));
 assert.throws(()=>validateAuthorityReadback(comment(),Date.parse('2026-09-28T19:30:00Z')),/COMMENT/);
});
test('native GitHub run identity rejects rerun, wrong workflow/ref/head, tokens',()=>{
 const accepted=env();assert.equal(validateNativeRunContext(accepted).container,'c'.repeat(64));
 for(const changed of [{...accepted,GITHUB_RUN_ATTEMPT:'2'},
  {...accepted,GITHUB_REF:'refs/heads/main'},
  {...accepted,GITHUB_WORKFLOW_SHA:'0'.repeat(40)},
  {...accepted,GH_TOKEN:'secret'},
  {...accepted,G2_003_SERVICE_CONTAINER_ID:'0'}])
  assert.throws(()=>validateNativeRunContext(changed),/G2_003/);
});
test('interactive SQL transport accepts only one exact DB marker, exit zero and no stderr',()=>{
 const bytes=Buffer.from('select 1;\n'),input=sqlStdinFor('fresh-instance',bytes);
 assert(input.toString().includes('G2_003_DB_MARKER/v1|group=fresh-instance'));
 let invoked=0;
 const result=executeSqlGroup('c'.repeat(64),'fresh-instance',bytes,(args,options)=>{
  invoked++;assert(args.includes('--interactive'));assert(args.includes('--no-psqlrc'));
  assert(options.input.equals(input));
  return {status:0,signal:null,stdout:Buffer.from('G2_003_DB_MARKER/v1|group=fresh-instance|db=postgres|user=postgres|server=170011\n'),stderr:Buffer.alloc(0)};
 });
 assert.equal(invoked,1);assert.equal(result.stderr_bytes,0);
 const correct=Buffer.from(`${result.database_marker}\n`);
 for(const stdout of [Buffer.from(`${result.database_marker}\n\n`),Buffer.from(` ${result.database_marker}\n`),
  Buffer.from(`${result.database_marker}\r\n`),Buffer.from(`${result.database_marker}\n${result.database_marker}\n`),Buffer.from('1\n')])
  assert.throws(()=>validateSqlGroupOutput('fresh-instance',{status:0,signal:null,stdout,stderr:Buffer.alloc(0)}),/OUTPUT/);
 assert.throws(()=>validateSqlGroupOutput('fresh-instance',{status:3,signal:null,stdout:correct,stderr:Buffer.alloc(0)}),/OUTPUT/);
 assert.throws(()=>validateSqlGroupOutput('fresh-instance',{status:0,signal:null,stdout:correct,stderr:Buffer.from('NOTICE')}),/OUTPUT/);
});
test('live API child PASS validator requires bounded counts and unchanged denial state',()=>{
 const proof={schema:'G2_003_API_LIVE_PROOF/v1',outcome:'PASS',owners:2,service_reads:1,
  confirmations:2,denials:12,denial_state_checks:12,
  state_before_sha256:'a'.repeat(64),state_after_sha256:'a'.repeat(64),query_calls:30};
 const fake=()=>({status:0,signal:null,stderr:Buffer.alloc(0),stdout:Buffer.from(`${JSON.stringify(proof)}\n`)});
 assert.equal(executeApiLiveProof('c'.repeat(64),fake).status,'PASS');
 for(const changed of [{...proof,state_after_sha256:'b'.repeat(64)},
  {...proof,denial_state_checks:11},{...proof,confirmations:1},
  {...proof,outcome:'FAILED'}])assert.throws(()=>executeApiLiveProof('c'.repeat(64),()=>({
   ...fake(),stdout:Buffer.from(`${JSON.stringify(changed)}\n`)})),/PROOF/);
});
test('each claimed denial checks state immediately; injected mutation fails even on expected denial',async()=>{
 let state='initial';
 const digest=()=>sha(state);
 await verifyDeniedWithoutMutation(async()=>{throw Object.assign(Error('denied'),{code:'scope_denied'});},
  {kind:'error',code:'scope_denied'},digest);
 await verifyDeniedWithoutMutation(async()=>({decision:'deny',reason:'disputed'}),
  {kind:'decision',reason:'disputed'},digest);
 await assert.rejects(()=>verifyDeniedWithoutMutation(async()=>{
  state='changed';throw Object.assign(Error('denied'),{code:'scope_denied'});
 },{kind:'error',code:'scope_denied'},digest),/denied operation mutated/);
 state='initial';
 await assert.rejects(()=>verifyDeniedWithoutMutation(async()=>{
  state='changed';return {decision:'deny',reason:'unsupported'};
 },{kind:'decision',reason:'unsupported'},digest),/denied operation mutated/);
 const source=fs.readFileSync(path.join(root,'scripts/test-g2-003-api-live.mjs'),'utf8');
 assert.equal((source.match(/denials\+\+/g)||[]).length,0);
 assert.equal((source.match(/await denied\(/g)||[]).length,0);
 assert(source.includes('const denials=denialStateChecks;'));
});
test('live synthetic owner/service identities and every source digest validate through accepted contracts',()=>{
 const clock=()=>Math.floor(Date.now()/1000);
 const deriver=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',
  expectedAudience:'product.identity',clock,
  verifyAuthenticatedEvidence:record=>({authenticated:true,evidence_digest:record.evidence_digest})});
 for(const tenant of [{id:'tenant.alpha'},{id:'tenant.beta'}]){
  const human=deriver.deriveAuthority(identityEvidence(tenant));
  assert.equal(human.principal_kind,'human');assert.equal(human.role,'restaurant_owner');
 }
 assert.equal(deriver.deriveAuthority(identityEvidence({id:'tenant.alpha'},true)).principal_kind,'product_service');
 assert.equal(fixtures.length,5);
 for(const item of fixtures){
  assert.equal(validateEvidence(item.record).digest,item.record.digest);
  assert.equal(item.record.object_ref_sha256,sha(`${item.tenant.id}/data/${item.object}`));
 }
 const future=fixtures.find(x=>x.object==='object.future').record;
 assert(future.observed_at>clock());
 assert.equal(fixtures.find(x=>x.object==='object.disputed').record.status,'disputed');
 assert.equal(fixtures.find(x=>x.object==='object.injected').record.source_kind,'private_hypothesis');
 assert.equal(claim().category,'hours');
});
