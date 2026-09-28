import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inventory,validateProof3Inventory,validateCarrierSource,validateProof3Workflow,
 validateProof3Controls,validateCriticalSources,CARRIER_PATHS,BASE_TREE,BASE_MANIFEST,ACTIVATION_PATH}
 from './g2-003-proof3-source-contract.mjs';
import {validateActivation,validateNativeRunContext,executeApiLiveProof,classifyApiFailure,
 SQL_GROUPS,IMAGE,NODE_SHA256,NODE_BYTES,REPOSITORY,REF,WORKFLOW_PATH}
 from '../../scripts/test-g2-003-postgres-live-proof3.mjs';
import {fixtures,identityEvidence,proveServiceReadAfterConfirmation,verifyDeniedWithoutMutation,
 runProof3Child,boundedFailureClass}
 from '../../scripts/test-g2-003-api-live-proof3.mjs';
import {validateEvidence} from '../../product-os/truth/index.mjs';
import {createAuthorityDeriver} from '../../product-os/identity/index.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)
 ?`[${value.map(canonical).join(',')}]`
 :`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const comment=()=>{
 const text='G2-003 proof3 exact review and single-run authority';
 const m={author_id:287048686,author_login:'farazmunirgohar-vxa',body_utf8_bytes:Buffer.byteLength(text),
  body_utf8_sha256:sha(text),comment_id:5877793842,conversation_kind:'issue',conversation_number:129,
  created_at:'2026-09-28T20:30:00Z',html_url:`https://github.com/${REPOSITORY}/issues/129#issuecomment-5877793842`,
  node_id:'IC_syntheticProof3',repository_full_name:REPOSITORY,repository_id:1353041974,
  updated_at:'2026-09-28T20:30:00Z'};
 return {schema:'GITHUB_COMMENT_READBACK/v2',comment_manifest:m,comment_manifest_sha256:sha(canonical(m))};
};
const marker=(candidate,now=Date.parse('2026-09-28T20:31:00Z'))=>({
 schema:'G2_003_DISPOSABLE_ACTIVATION_PROOF3/v1',repository:REPOSITORY,workflow:WORKFLOW_PATH,ref:REF,
 predecessor:{commit:'14293199fb1770e7da533124fc0216011f2e9706',tree:BASE_TREE,
  manifest_sha256:BASE_MANIFEST,files:482},
 carrier:{parent_commit:'a'.repeat(40),tree:candidate.candidate.tree,
  manifest_sha256:candidate.candidate.manifest_sha256,files:489,additions:candidate.additions},
 authority:{issue:129,admission_comment:5877793841,comment_readback:comment()},limits:{runs:1,attempt:1},
 image:{reference:IMAGE},actions:{checkout:'11bd71901bbe5b1630ceea73d27597364c9af683',
  setup_node:'49933ea5288caeca8642d1e84afbd3f7d6820020'},
 node:{version:'v24.19.0',bytes:NODE_BYTES,sha256:NODE_SHA256,path_suffix:'/node/24.19.0/x64/bin/node'},
 nonce:'f'.repeat(64),expires_at:new Date(now+3600000).toISOString()});

test('proof3 preserves all 482 predecessor files and admits exactly seven mode 0644 files',()=>{
 const result=validateCarrierSource(root);
 assert.equal(result.base.files,482);assert.equal(result.base.tree,BASE_TREE);
 assert.equal(result.base.manifest_sha256,BASE_MANIFEST);
 assert.equal(result.candidate.files,489);
 assert.deepEqual(result.additions.map(x=>x.path),CARRIER_PATHS);
 assert.equal(inventory(root).some(x=>x.path===ACTIVATION_PATH),false);
});
test('inventory rejects an extra path, predecessor drift, executable admission and marker drift',()=>{
 const rows=inventory(root);
 assert.throws(()=>validateProof3Inventory([...rows,{...rows[0],path:'extra.txt'}]),/COUNT/);
 assert.throws(()=>validateProof3Inventory(rows.map(x=>x.path==='AGENTS.md'?{...x,blob:'0'.repeat(40)}:x)),/PREDECESSOR/);
 assert.throws(()=>validateProof3Inventory(rows.map(x=>x.path===CARRIER_PATHS[0]?{...x,mode:'755'}:x)),/ADMISSION/);
 const activation={path:ACTIVATION_PATH,mode:'755',bytes:3,sha256:'e'.repeat(64),blob:'e'.repeat(40)};
 assert.throws(()=>validateProof3Inventory([...rows,activation],{activation:true}),/MARKER/);
 assert.throws(()=>validateProof3Inventory([...rows,{...activation,mode:'644'}]),/MARKER/);
 assert.equal(validateProof3Inventory([...rows,{...activation,mode:'644'}],{activation:true}).candidate.files,489);
});
test('workflow has a distinct inert proof3 route and pinned one-attempt service',()=>{
 const workflow=read(WORKFLOW_PATH);
 assert.equal(validateProof3Workflow(workflow),true);
 assert(workflow.includes('runtime/g2-003-disposable-proof3-20260928'));
 assert(!workflow.includes('runtime/g2-003-disposable-proof2-20260928'));
 assert.deepEqual(SQL_GROUPS,['fresh-instance','bootstrap','tenant-migration','truth-migration',
  'truth-sql-proof','temporal-boundary','post-proof-readback','cleanup']);
 assert.throws(()=>validateProof3Workflow(workflow.replace('github.run_attempt == 1','github.run_attempt >= 1')));
 assert.throws(()=>validateProof3Workflow(workflow.replace('  push:','  workflow_dispatch:')));
});
test('marker requires exact proof3 predecessor, seven additions and later issue readback',()=>{
 const result=validateCarrierSource(root),now=Date.parse('2026-09-28T20:31:00Z');
 const m=marker(result,now);assert.equal(validateActivation(m,now),true);
 for(const changed of [
  {...m,predecessor:{...m.predecessor,files:481}},
  {...m,ref:'refs/heads/runtime/g2-003-disposable-proof2-20260928'},
  {...m,carrier:{...m.carrier,files:488}},
  {...m,authority:{...m.authority,comment_readback:{...m.authority.comment_readback,
   comment_manifest:{...m.authority.comment_readback.comment_manifest,comment_id:5877793841}}}}
 ])assert.throws(()=>validateActivation(changed,now));
 const env={CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_REPOSITORY:REPOSITORY,GITHUB_REPOSITORY_ID:'1353041974',GITHUB_REF:REF,
  GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'b'.repeat(40),GITHUB_RUN_ID:'123456',
  GITHUB_WORKFLOW_REF:`${REPOSITORY}/${WORKFLOW_PATH}@${REF}`,GITHUB_WORKFLOW_SHA:'b'.repeat(40),
  G2_003_PROOF3_SERVICE_CONTAINER_ID:'c'.repeat(64)};
 assert.equal(validateNativeRunContext(env).container,'c'.repeat(64));
 assert.throws(()=>validateNativeRunContext({...env,GITHUB_RUN_ATTEMPT:'2'}));
});
test('service read proves stale revision 2, current revision 3, and owner confirmation',async()=>{
 const calls=[];
 const guard={assessClaim:async request=>{
  calls.push(request.expectedRevision);
  if(request.expectedRevision===2)throw Object.assign(Error('stale'),{code:'stale'});
  return {decision:'eligible',revision:3,evidence:[{source_kind:'owner_confirmed'}]};
 }};
 const result=await proveServiceReadAfterConfirmation(guard,{test:true},'tenant.alpha',()=>'unchanged');
 assert.deepEqual(calls,[2,3]);assert.equal(result.request.expectedRevision,3);
 assert.equal(result.result.revision,3);
 const base=async request=>request.expectedRevision===2
  ?Promise.reject(Object.assign(Error('stale'),{code:'stale'}))
  :{decision:'eligible',revision:3,evidence:[{source_kind:'owner_confirmed'}]};
 await assert.rejects(()=>proveServiceReadAfterConfirmation({assessClaim:async request=>
  request.expectedRevision===2?{decision:'eligible',revision:2}:base(request)},null,'tenant.alpha',()=>'unchanged'));
 await assert.rejects(()=>proveServiceReadAfterConfirmation({assessClaim:async request=>
  request.expectedRevision===3?{decision:'eligible',revision:2,evidence:[{source_kind:'owner_confirmed'}]}:base(request)},null,'tenant.alpha',()=>'unchanged'));
 await assert.rejects(()=>proveServiceReadAfterConfirmation({assessClaim:async request=>
  request.expectedRevision===3?{decision:'eligible',revision:3,evidence:[{source_kind:'authorized_first_party'}]}:base(request)},null,'tenant.alpha',()=>'unchanged'));
});
test('source contract rejects disabled child state comparison, revision assertion and parent exit check',()=>{
 const original={workflow:read(WORKFLOW_PATH),runner:read('scripts/test-g2-003-postgres-live-proof3.mjs'),
  child:read('scripts/test-g2-003-api-live-proof3.mjs')};
 assert.equal(validateProof3Controls(original),true);
 assert.equal(validateCriticalSources(original),true);
 const mutations=[
  {child:original.child.replace('const after=digest();','const after=before;')},
  {child:original.child.replace('assert.equal(result.revision,3);','void result.revision;')},
  {child:original.child.replace("assert.equal(result.evidence?.[0]?.source_kind,'owner_confirmed');",'void result.evidence;')},
  {runner:original.runner.replace('if(result.error||result.status!==0||result.signal!==null||result.stderr.length!==0){',
   'if(false&&result.error&&result.status!==0&&result.signal!==null&&result.stderr.length!==0){')}
 ];
 for(const mutation of mutations){
  const changed={...original,...mutation};
  assert.notDeepEqual(changed,original);
  assert.throws(()=>validateProof3Controls(changed));
  assert.throws(()=>validateCriticalSources(changed));
 }
 assert.throws(()=>validateCriticalSources({...original,workflow:`${original.workflow}\n# changed`}),/CRITICAL_IDENTITY:workflow/);
 assert.throws(()=>validateCriticalSources({...original,child:`${original.child}\n// changed`}),/CRITICAL_IDENTITY:child/);
 assert.throws(()=>validateCriticalSources({...original,runner:`${original.runner}\n// changed`}),/CRITICAL_IDENTITY:runner/);
});
test('parent rejects nonzero child even with a syntactically passing result',()=>{
 const output=Buffer.from(`${JSON.stringify({schema:'G2_003_API_LIVE_PROOF_PROOF3/v1',outcome:'PASS',
  owners:2,service_reads:1,confirmations:2,denials:15,denial_state_checks:15,
  state_before_sha256:'a'.repeat(64),state_after_sha256:'a'.repeat(64),query_calls:30})}\n`);
 let failure;
 try{executeApiLiveProof('c'.repeat(64),()=>({status:1,signal:null,stdout:output,stderr:Buffer.alloc(0)}));}
 catch(error){failure=error;}
 assert.equal(failure?.message,'G2_003_API_PROCESS');assert.equal(failure?.apiFailure?.exit,1);
});
test('denial guard rejects a state mutation and failure output stays bounded',async()=>{
 let value='before';
 await assert.rejects(()=>verifyDeniedWithoutMutation(async()=>{
  value='after';throw Object.assign(Error('denied'),{code:'scope_denied'});
 },{kind:'error',code:'scope_denied'},()=>value),/denied operation mutated/);
 assert.equal(boundedFailureClass(Object.assign(Error('x'),{code:'ERR_ASSERTION'})),'ASSERTION');
 const output=[];const previous=process.exitCode;
 const ok=await runProof3Child(async()=>{throw Error('SECRET claim and source content');},x=>output.push(x));
 process.exitCode=previous;
 assert.equal(ok,false);assert.deepEqual(JSON.parse(output[0]),
  {schema:'G2_003_API_FAILURE_PROOF3/v1',stage:'INIT',class:'UNEXPECTED'});
 assert(!output[0].includes('SECRET'));
 assert.equal(classifyApiFailure({status:1,signal:null,stdout:Buffer.alloc(0),
  stderr:Buffer.from(output[0])}).stage,'INIT');
});
test('synthetic identity and truth fixtures retain real digest validity',()=>{
 const deriver=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',expectedAudience:'product.identity',
  clock:()=>Math.floor(Date.now()/1000),verifyAuthenticatedEvidence:value=>({
   authenticated:true,evidence_digest:value.evidence_digest})});
 assert.equal(deriver.deriveAuthority(identityEvidence({id:'tenant.alpha'})).principal_kind,'human');
 assert.equal(deriver.deriveAuthority(identityEvidence({id:'tenant.alpha'},true)).principal_kind,'product_service');
 for(const item of fixtures)assert.equal(validateEvidence(item.record).digest,item.record.digest);
});
