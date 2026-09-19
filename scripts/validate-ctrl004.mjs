import * as fs from 'node:fs';
import {resolve,join,relative,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {validateSql} from '../ci/regressions/ctrl004-source-contract.mjs';
import {canonical,establishSourceManifestBinding,validateRuntimeIdentifiers,validateRuntimeSuccessorIdentifiers,LATEST_PREDECESSOR_AUTHORIZATION_ID,LATEST_PREDECESSOR_COMMAND_ID,CONSUMED_RUNTIME_IDENTIFIERS} from '../ci/regressions/ctrl004-runtime-contract.mjs';
import {validateFixtureSource} from '../ci/regressions/ctrl004-fixture-source-checks.mjs';
const root=resolve(import.meta.dirname,'..'),prefix='docs/evidence/ctrl004-source-20260910';
const sha=b=>createHash('sha256').update(b).digest('hex'),read=p=>fs.readFileSync(join(root,p));
const list=d=>{const a=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='.git')continue;const p=join(d,e.name);if(e.isSymbolicLink())throw Error('source symlink forbidden');if(e.isDirectory())a.push(...list(p));else if(e.isFile())a.push(relative(root,p));}return a.sort();};
const runtimeRepairPath='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-sequence-recovery-20260913';
const recoveryPrefix='docs/evidence/ctrl004-fixture-recovery-20260912/activation-006-recovery-successor-20260914';
const recoveryEvidence=new Map([
 [recoveryPrefix+'/PREPARATION_FAILURE.json',[4423,'66309db27e945f56b86b8f533f19a39ef2b062adb7b2bf431a7515b33779b49c']],
 [recoveryPrefix+'/REPAIR1_HOLD.json',[53780,'8a24064bcd84915e4c4c319f99c1f06bf8c840797d708adba241371c1e5a3bc1']],
 [recoveryPrefix+'/REPAIR2_HOLD.json',[512027,'1d76db4b19390bf8f908fdc24369f88aac4cda94be95803df7670e2232af7e80']],
 [recoveryPrefix+'/REPAIR3_HOLD.json',[832990,'2f1bcca799889dfa362512f156e719fa85cdf81cf9b139fe1a1b7754a4e06d19']]
]);
const runtime007RepairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime007-authority-transport-repair-20260914';
for(const entry of [
 [runtime007RepairPrefix+'/RUNTIME_FAILURE.md',[1064,'a85e820b2d280b671ca65d0ba63e1a1bedc00797d72c775400604eb3817169cd']],
 [runtime007RepairPrefix+'/authority-reads/00001.json',[19664,'46613a7ec80c2f1ee22d20e97932bedcf71d88538d064599568eec893d33f4d2']],
 [runtime007RepairPrefix+'/authority-reads/00002.json',[63289,'85828baeba1f14fb7386282207a71a734b12a5df9b425ff2191c120a5d4c5a53']]
])recoveryEvidence.set(...entry);
const runtime008RepairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime008-predecessor-binding-repair-20260914';
recoveryEvidence.set(runtime008RepairPrefix+'/ACTIVATION008_HOLD.json',[14367,'d21bdfecd4325a62988fb4d188b612d06b5522a05dd6b232ad581ba09d76464f']);
const runtime010SelectorRepairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime010-selector-prose-repair-20260914';
recoveryEvidence.set(runtime010SelectorRepairPrefix+'/RUNTIME_FAILURE.json',[6065,'a5fb2c055da0190f894bebe80e41451d3ff7229001b4a1280fb525c5d99cabb1']);
const runtime011RepairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime011-lease-race-harness-repair-20260914';
const runtime011NewMutable=new Set(['scripts/test-ctrl003-postgres.mjs','db/tests/ctrl003_disjoint_contender_a.sql','db/tests/ctrl003_disjoint_contender_b.sql']);
const runtime011Before=path=>runtime011RepairPrefix+'/before/'+path;
const runtime011BeforeIdentity=new Map([
 ['ci/regressions/ctrl004-tests.mjs',[124848,'df771e3f9b5d0926f62d520bbda2ee1e127518b0045ea3fc80955ed314d4e5df']],
 ['db/tests/ctrl003_disjoint_contender_a.sql',[2195,'5befcdd15476daf1965dc7b0ca7c4f5d536ca6694e07ea8d788bdb7e38793e03']],
 ['db/tests/ctrl003_disjoint_contender_b.sql',[1387,'6a079757dc269c94a3511dd49a0600de37df2941cbde5a4c811067b3226d33df']],
 ['scripts/test-ctrl003-postgres.mjs',[27756,'25b5804739ef61e86b39c6842203e7662b9007ffdc774dcb836051e60a4788a2']],
 ['scripts/validate-ctrl004.mjs',[62618,'95ec68dfbac367811f6f9cb920808b648f4aa17375dbd7cee329ffcac7b3ac93']]
]);
const runtime011EvidenceExpected=[runtime011RepairPrefix+'/REPAIR.md',runtime011RepairPrefix+'/RUNTIME_FAILURE.json',...[...runtime011BeforeIdentity.keys()].map(runtime011Before)].sort();
const runtime012RepairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime012-authority-budget-repair-20260914';
recoveryEvidence.set(runtime012RepairPrefix+'/RUNTIME012_TRANSPORT_FAILURE.json',[642,'9ec16c8d2a7ebd4416fdb536d5da6ba7be751da77ac4ac95c508a2edb7faac61']);
const recoveryMutable=new Set(['scripts/validate-ctrl004.mjs','ci/regressions/ctrl004-tests.mjs','ci/regressions/ctrl004-time-tests.mjs','ci/regressions/ctrl004-runtime-contract.mjs','ci/regressions/ctrl004-boundary-tests.mjs','scripts/test-ctrl004-postgres.mjs','ci/regressions/ctrl004-evidence.mjs','ci/regressions/ctrl004-authority-adapter.mjs','docs/evidence/ctrl004-source-20260910/RUNTIME_CONTRACT.md',...runtime011NewMutable]);
export function buildActivatedCtrl004Workflow({sourceCommit,authorizationId,commandId}){
 if(typeof sourceCommit!=='string'||!/^[0-9a-f]{40}$/.test(sourceCommit))throw Error('full external expected source commit required');
 validateRuntimeSuccessorIdentifiers(authorizationId,commandId);
 let text=read(prefix+'/ctrl004-workflow.yml.txt').toString();
 const consumedSuffixes=CONSUMED_RUNTIME_IDENTIFIERS.map(x=>x.authorization_id.slice(-3)).join(',');
 const edits=[
  ['# INERT SOURCE-ONLY TEXT. Activation is a separately reviewed source change.\n# Replace only the documented future PR, authorization ID and API-read allocation.',`# One-use reviewed activation from exact source ${sourceCommit}.\n# Grant v2; predecessor ${LATEST_PREDECESSOR_AUTHORIZATION_ID} / ${LATEST_PREDECESSOR_COMMAND_ID}.\n# Consumed${consumedSuffixes} remain closed; review must precede grant and ref update.`],
  ['github.event.pull_request.number == 0','github.event.pull_request.number == 11'],
  ['github.event.after == github.event.pull_request.head.sha',`github.head_ref == 'build/gate1-ctrl004-runtime-recovery-20260913-001' &&\n      github.event.before == '${sourceCommit}' &&\n      github.event.after == github.event.pull_request.head.sha`],
  ["CTRL004_AUTHORIZATION_ID: 'NO_RUNTIME_AUTHORITY'",`CTRL004_AUTHORIZATION_ID: '${authorizationId}'\n      CTRL004_COMMAND_ID: '${commandId}'`],
  ["CTRL004_MAX_GITHUB_READS: '0'","CTRL004_MAX_GITHUB_READS: '2000'"]
 ];
 for(const [before,after]of edits){const parts=text.split(before);if(parts.length!==2)throw Error('activation template occurrence');text=parts.join(after);}
 return Buffer.from(text);
}
export function buildActivatedCtrl004WorkflowBinding({sourceCommit,authorizationId,commandId,sourceFiles}){
 const workflow=buildActivatedCtrl004Workflow({sourceCommit,authorizationId,commandId});
 const source=establishSourceManifestBinding(sourceFiles);
 return {workflow,workflow_sha256:sha(workflow),source_manifest_sha256:source.manifest_sha256,source_files:source.files,source_bytes:source.bytes,source_manifest_bytes:source.manifest_bytes};
}
export function validateActivatedCtrl004Workflow(bytes,mode,expectedSourceCommit){
 if(mode!=='100644')throw Error('activated workflow mode must be 100644');
 if(typeof expectedSourceCommit!=='string'||!/^[0-9a-f]{40}$/.test(expectedSourceCommit))throw Error('full external expected source commit required');
 const text=bytes.toString(),auth=[...text.matchAll(/^      CTRL004_AUTHORIZATION_ID: '([^']+)'$/gm)],command=[...text.matchAll(/^      CTRL004_COMMAND_ID: '([^']+)'$/gm)];
 if(auth.length!==1||command.length!==1)throw Error('exact workflow identifier fields required');
 const expected=buildActivatedCtrl004Workflow({sourceCommit:expectedSourceCommit,authorizationId:auth[0][1],commandId:command[0][1]});
 if(!bytes.equals(expected))throw Error('activated workflow exact content and external source contract');
 return true;
}
export function validateRecoveryInventory(names,{allowActivatedWorkflow=false,expectedSourceCommit}={}){
 for(const [p,[size,digest]]of recoveryEvidence){const b=read(p);if(b.length!==size||sha(b)!==digest)throw Error('exact recovery evidence identity '+p);}
 const rows=JSON.parse(read(recoveryPrefix+'/REPAIR2_HOLD.json')).parent.rows;
 const expected=[...rows.map(r=>r.path),...recoveryEvidence.keys(),...runtime011EvidenceExpected].sort();
 if(rows.length!==320)throw Error('exact accepted source parent inventory');
 const workflowPath='.github/workflows/ctrl004.yml',active=names.includes(workflowPath),inert=names.filter(p=>p!==workflowPath);
 if(canonical(inert)!==canonical(expected))throw Error('exact closed inert source inventory');
 if(active){
  if(!allowActivatedWorkflow)throw Error('runnable workflow in source candidate');
  validateActivatedCtrl004Workflow(read(workflowPath),(fs.statSync(join(root,workflowPath)).mode&0o111)?'100755':'100644',expectedSourceCommit);
 }
 // Runtime013 aligns the current predecessor lease argv; every other parent
 // byte remains frozen. Pin this one reviewed forward repair exactly.
 const repairedOperations=read('ci/regressions/ctrl004-operations.mjs');
 if(repairedOperations.length!==10717||sha(repairedOperations)!=='60fe8c4013b93eaec665c2d4dd1a7f30359430d9caa65d57b2653f9277e26323'||(fs.statSync(join(root,'ci/regressions/ctrl004-operations.mjs')).mode&0o111))throw Error('Runtime013 exact operation contract repair');
 for(const r of rows){if(r.path==='ci/regressions/ctrl004-operations.mjs'||recoveryMutable.has(r.path))continue;const b=read(r.path),mode=(fs.statSync(join(root,r.path)).mode&0o111)?'100755':'100644';if(b.length!==r.bytes||sha(b)!==r.sha256||mode!==r.mode)throw Error('accepted source immutable byte/mode '+r.path);}
 return {inert_files:inert.length,activated:active};
}
const runtimeBeforePath=runtimeRepairPath+'/before/db/tests/ctrl004_bootstrap_denials.sql';
const runtimeFailurePath=runtimeRepairPath+'/RUNTIME_FAILURE.json';
const runtimeFailureSha256='10753c910d1f12c08ffa18fde5c11d2b6ca1510936ffa341d5b932c52cf617c9';
const defaultAclRepairPath='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-default-acl-recovery-20260913';
const defaultAclBeforePath=defaultAclRepairPath+'/before/db/tests/ctrl004_bootstrap_denials.sql';
const defaultAclFailurePath=defaultAclRepairPath+'/RUNTIME_FAILURE.json';
const defaultAclFailureSha256='d9bf572c7c8a08fccfaa87a4f35528a96e945ed42e69d2743315fc188cac6edc';
const run004RepairPath='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run004-restore-fingerprint-recovery-20260913';
const run004BeforePath=run004RepairPath+'/before/db/tests/ctrl004_fingerprint.sql';
const run004FailurePath=run004RepairPath+'/RUNTIME_FAILURE.json';
const run004FailureSha256='2106fbf95a75dc0594ba4dad1ccf1ce2912c0493f956f8d4468bfc4cca317a4f';
const forwardRepairPath='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run004-forward-repair-20260913';
const forwardRepair2Path='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run004-forward-repair2-20260913';
const forwardMutable=new Set(['ci/regressions/ctrl004-authority-adapter.mjs','ci/regressions/ctrl004-boundary-tests.mjs','ci/regressions/ctrl004-evidence.mjs','ci/regressions/ctrl004-operations.mjs','ci/regressions/ctrl004-runtime-contract.mjs','ci/regressions/ctrl004-time-tests.mjs','docs/evidence/ctrl004-source-20260910/RUNTIME_CONTRACT.md','scripts/test-ctrl004-postgres.mjs']);
const forwardBefore=p=>forwardRepairPath+'/before/'+p;
const forwardBeforeIdentity=new Map([
 ['ci/regressions/ctrl004-authority-adapter.mjs',[3222,'cf1707e11028dc02ce0315218cc64b81fabf922a5199e7d54c00a2b22634675b']],
 ['ci/regressions/ctrl004-boundary-tests.mjs',[7095,'bf3bdda3061e372cfd57a1d650e6b174801e9b41dee280e59d2dc06987e6fff6']],
 ['ci/regressions/ctrl004-evidence.mjs',[17987,'ebaaa0a19d77b1d1b4e74b328a032c74b0dd93cd979e7f816174506f7b149367']],
 ['ci/regressions/ctrl004-operations.mjs',[10085,'09a556acfb281f03f75f85f11f5480c165d152ea248764d86ac887f5586f0473']],
 ['ci/regressions/ctrl004-runtime-contract.mjs',[9328,'6dbdcc16dc1a0b393100488b65926c2e34a7c41512915084f65b480b2f18f2c8']],
 ['ci/regressions/ctrl004-time-tests.mjs',[3977,'fff44b322abe3aa67bcc6fcc7fbe76e916c14e866a04f4c153d4a94724dd9a1c']],
 ['docs/evidence/ctrl004-source-20260910/RUNTIME_CONTRACT.md',[28575,'9dee8926f3c0869116e08156b8db02e633a47f997f7bbe8e092e1bb5a59f367b']],
 ['scripts/test-ctrl004-postgres.mjs',[20464,'cf2273b3794f1a868d2592662962d2bc2a10036d597ef7b412bba4cfff8bf5bc']]
]);
const repairedFingerprintSha256='29f08518e48b4e96d4389d415e1cc25da11cafd80b89bbfa6fed1f7d37cf3945';
const priorNamespaceMutation="[\"IF v_added->'defaclnamespace' IS DISTINCT FROM '0'::jsonb\",\"IF false\"]";
const oidTypedNamespaceMutation="[\"IF v_added->'defaclnamespace' IS DISTINCT FROM to_jsonb(0::oid)\",\"IF false\"]";
function restorePriorRegressionPrefix(bytes){
 let source=bytes.toString(),parts=source.split("import {AUTHORITY_TRANSPORT_LIMITS,validateAuthorityTransportReservation,validateTransportReservation,persistAuthorityResponseBody,readAuthorityResponseBody} from './ctrl004-evidence.mjs';");
 if(parts.length!==2)throw Error('runtime012 transport import edit must occur exactly once');
 source=parts.join("import {AUTHORITY_TRANSPORT_LIMITS,validateAuthorityTransportReservation,validateTransportReservation} from './ctrl004-evidence.mjs';");
 const runtime012Start=source.indexOf("test('runtime012 exact 120-file 17055480-byte cumulative failure is preserved and deduplicated without widening the reservation'");
 const runtime012End=source.indexOf('// D3-04 strategy 2:',runtime012Start);
 if(runtime012Start<0||runtime012End<0)throw Error('runtime012 regression block must occur exactly once');
 source=source.slice(0,runtime012Start)+'\n'+source.slice(runtime012End);
 parts=source.split("assert.equal(recoveryInventory.length,337,'exact Runtime012 transport repair successor inventory includes preserved Runtime010, Runtime011 and Runtime012 failures');");
 if(parts.length!==2)throw Error('runtime012 recovery inventory edit must occur exactly once');
 source=parts.join("assert.equal(recoveryInventory.length,336,'exact repair8 successor inventory includes preserved Runtime010 and Runtime011 failures');");
 parts=source.split("assert.equal(captures.length,mode==='insufficient-cap'?0:mode==='pagination-growth'?3:2);assert.equal(requests.length,captures.length);for(const c of captures){if(mode==='response-growth'&&c===captures.at(-1)){assert.equal(c.status,'FAILED');assert.ok(c.response_bytes>AUTHORITY_TRANSPORT_LIMITS.response_bytes);assert.equal(c.response_body_path,undefined);continue;}const body=readAuthorityResponseBody(c,{root:dir});assert.equal(c.status,'COMPLETE');assert.equal(sha(body),c.response_sha256);assert.equal(Buffer.byteLength(body),c.response_bytes);}");
 if(parts.length!==2)throw Error('runtime012 adapter regression edit must occur exactly once');
 source=parts.join("assert.equal(captures.length,mode==='insufficient-cap'?0:mode==='pagination-growth'?3:2);assert.equal(requests.length,captures.length);for(const c of captures){assert.equal(c.status,'COMPLETE');assert.equal(sha(c.response_body),c.response_sha256);assert.equal(Buffer.byteLength(c.response_body),c.response_bytes);}");
 parts=source.split("assert.equal(recoveryInventory.length,336,'exact repair8 successor inventory includes preserved Runtime010 and Runtime011 failures');");
 if(parts.length!==2)throw Error('runtime011 recovery inventory edit must occur exactly once');
 source=parts.join("assert.equal(recoveryInventory.length,329,'exact repair7 successor inventory includes preserved Runtime010 failure');");
 parts=source.split(oidTypedNamespaceMutation);
 if(parts.length!==2)throw Error('OID-typed namespace regression must occur exactly once');
 source=parts.join(priorNamespaceMutation);
 const repair7Start=source.indexOf("test('Runtime010 exact prose collision is ignored without widening the canonical authority namespace'");
 const repair7End=source.indexOf("test('canonical component evidence is bounded, digest-bound, and retains exact path old/new differences'",repair7Start);
 if(repair7Start<0||repair7End<0)throw Error('runtime010 selector repair regression block must occur exactly once');
 source=source.slice(0,repair7Start)+source.slice(repair7End);
 parts=source.split("assert.throws(()=>selectAuthority([[f.reviewComment,{...duplicate,body:'{\"schema\":\"CTRL004-ACTIVATION-REVIEW/v1\",\"authorization_id\":\"'+f.env.CTRL004_AUTHORIZATION_ID+'\"'},f.comment]],f.event,f.env,f.now),/malformed authority record/,'malformed duplicate review');");
 if(parts.length!==2)throw Error('runtime010 selector repair predecessor edit must occur exactly once');
 source=parts.join("assert.throws(()=>selectAuthority([[f.reviewComment,{...duplicate,body:'malformed '+f.review.review_id},f.comment]],f.event,f.env,f.now),undefined,'malformed duplicate review');");
 const repair6Start=source.indexOf("test('runtime007 is the exact latest predecessor and consumed004/005/007 cannot be replayed as current authority'");
 const repair6End=source.indexOf("test('run005 preserved independent failure bytes reject missing changed appended or false success evidence'",repair6Start);
 if(repair6Start<0||repair6End<0)throw Error('predecessor007 repair regression block must occur exactly once');
 const priorRun005Test=`test('run005 consumed IDs cannot be replayed and a future006 review/grant must bind predecessor005',()=>{
 const f=authorityFixture(),authorization_id='VXA-AUTH-CTRL004-RUNTIME-20260914-006',command_id='VXA-CMD-CTRL004-RUNTIME-20260914-006';
 const env={...f.env,CTRL004_AUTHORIZATION_ID:authorization_id},review={...f.review,authorization_id,command_id},reviewComment={...f.reviewComment,body:canonical(review)};
 const grant={...f.grant,authorization_id,command_id,activation_review_body_sha256:sha(reviewComment.body)},comment={...f.comment,body:canonical(grant)};
 assert.equal(grant.predecessor_authorization_id,'VXA-AUTH-CTRL004-RUNTIME-20260914-005');assert.equal(grant.predecessor_command_id,'VXA-CMD-CTRL004-RUNTIME-20260914-005');
 assert.equal(selectAuthority([[reviewComment,comment]],f.event,env,f.now).grant.authorization_id,authorization_id);
 for(const suffix of ['20260913-004','20260914-005']){
  const consumedAuth='VXA-AUTH-CTRL004-RUNTIME-'+suffix,consumedCommand='VXA-CMD-CTRL004-RUNTIME-'+suffix;
  assert.throws(()=>validateGrant({...grant,authorization_id:consumedAuth},f.event,{...env,CTRL004_AUTHORIZATION_ID:consumedAuth},f.now),/consumed runtime authority/);
  assert.throws(()=>validateGrant({...grant,command_id:consumedCommand},f.event,env,f.now),/consumed runtime authority/);
 }
 for(const [key,value] of [['predecessor_authorization_id','VXA-AUTH-CTRL004-RUNTIME-20260913-004'],['predecessor_command_id','VXA-CMD-CTRL004-RUNTIME-20260913-004']]){
  assert.throws(()=>validateGrant({...grant,[key]:value},f.event,env,f.now),/predecessor binding/);
  const staleReview={...review,[key]:value},staleComment={...reviewComment,body:canonical(staleReview)},boundGrant={...grant,activation_review_body_sha256:sha(staleComment.body)};
  assert.throws(()=>selectAuthority([[staleComment,{...comment,body:canonical(boundGrant)}]],f.event,env,f.now));
 }
});
`;
 source=source.slice(0,repair6Start)+priorRun005Test+source.slice(repair6End);
 const repair6Edits=[
  ["import {ACTIVATION_REVIEW_KEYS,GRANT_KEYS,validateGrant,selectAuthority,parseCtrl004FingerprintEvidence,compareCtrl004FingerprintEvidence,CONSUMED_AUTHORIZATION_ID,CONSUMED_COMMAND_ID,CONSUMED_RUNTIME_IDENTIFIERS,LATEST_PREDECESSOR_AUTHORIZATION_ID,LATEST_PREDECESSOR_COMMAND_ID,validateRuntimeSuccessorIdentifiers} from './ctrl004-runtime-contract.mjs';","import {ACTIVATION_REVIEW_KEYS,GRANT_KEYS,validateGrant,selectAuthority,parseCtrl004FingerprintEvidence,compareCtrl004FingerprintEvidence,CONSUMED_AUTHORIZATION_ID,CONSUMED_COMMAND_ID} from './ctrl004-runtime-contract.mjs';"],
  ["const recoveryIds={authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260914-008',commandId:'VXA-CMD-CTRL004-RUNTIME-20260914-008'};","const recoveryIds={authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260914-006',commandId:'VXA-CMD-CTRL004-RUNTIME-20260914-006'};"],
  ["['invalid-calendar',bytes.toString().replaceAll('20260914-008','20261399-008')],","['invalid-calendar',bytes.toString().replaceAll('20260914-006','20261399-006')],"],
  ["for(const suffix of ['008','009'])assert.equal(select('VXA-AUTH-CTRL004-RUNTIME-20260914-'+suffix,'VXA-CMD-CTRL004-RUNTIME-20260914-'+suffix).grant.pr,11);","for(const suffix of ['006','007'])assert.equal(select('VXA-AUTH-CTRL004-RUNTIME-20260914-'+suffix,'VXA-CMD-CTRL004-RUNTIME-20260914-'+suffix).grant.pr,11);"],
  ["const badPairs=[['20261399-008','20261399-008'],['20260229-008','20260229-008'],['20260914-008','20260914-009'],['20260914-008','20260914-003'],['20260914-008','BOGUS'],['20260914-008','20260915-008'],['20260913-004','20260913-004'],['20260914-005','20260914-005'],['20260914-006','20260914-006'],['20260914-007','20260914-007'],['20260914-008','20261399-008']];","const badPairs=[['20261399-006','20261399-006'],['20260229-006','20260229-006'],['20260914-006','20260914-007'],['20260914-006','20260914-003'],['20260914-006','BOGUS'],['20260914-006','20260915-006'],['20260913-004','20260913-004'],['20260914-005','20260914-005'],['20260914-006','20261399-006']];"],
  ["assert.equal(recoveryInventory.length,329,'exact repair7 successor inventory includes preserved Runtime010 failure');","assert.equal(recoveryInventory.length,327,'exact repair5 successor inventory includes preserved runtime007 failure receipts');"],
  ["['wrong-predecessor',bytes.toString().replaceAll('20260914-007','20260914-005')],","['wrong-predecessor',bytes.toString().replaceAll('20260914-005','20260913-004')],"]
 ];
 for(const [current,prior]of repair6Edits){parts=source.split(current);if(parts.length!==2)throw Error('predecessor007 repair edit must occur exactly once');source=parts.join(prior);}
 const repair5Start=source.indexOf("test('runtime007 exact UTF-8 authority responses and full call count fit the shared bounded partition'");
 const repair5End=source.indexOf("test('expanded transport reservation admits exact partition limits and rejects each overflow'",repair5Start);
 if(repair5Start<0||repair5End<0)throw Error('transport repair regression block must occur exactly once');
 source=source.slice(0,repair5Start)+source.slice(repair5End);
 const repair5Edits=[
  ["import {AUTHORITY_TRANSPORT_LIMITS,validateAuthorityTransportReservation,validateTransportReservation} from './ctrl004-evidence.mjs';","import {validateTransportReservation} from './ctrl004-evidence.mjs';"],
  ["assert.throws(()=>validateAuthorityReserve([...batch(1),receipt(1,'comments',2,'[]')],471));assert.throws(()=>validateAuthorityReserve([receipt(1,'pull',0,'{}'),receipt(1,'comments',1,JSON.stringify(Array(100).fill({})))],471));assert.throws(()=>validateAuthorityReserve([{...batch(1)[0],status:'FAILED'},batch(1)[1]],471));","assert.throws(()=>validateAuthorityReserve([...batch(1),receipt(1,'comments',2,'[]')],471));assert.throws(()=>validateAuthorityReserve([receipt(1,'pull',0,'{}'),receipt(1,'comments',1,JSON.stringify(Array(100).fill({})))],471));assert.throws(()=>validateAuthorityReserve([receipt(1,'pull',0,JSON.stringify({large:'x'.repeat(65536)})),receipt(1,'comments',1,'[]')],471));assert.throws(()=>validateAuthorityReserve([{...batch(1)[0],status:'FAILED'},batch(1)[1]],471));"],
  ["const pages=mode==='pagination-growth'?[[f.reviewComment,f.comment,...Array.from({length:98},(_,i)=>filler(i))],[]]:mode==='response-growth'?[[f.reviewComment,f.comment,{...filler(1),body:'SYNTHETIC '+ 'x'.repeat(8*1024*1024)}]]:[[f.reviewComment,f.comment]];","const pages=mode==='pagination-growth'?[[f.reviewComment,f.comment,...Array.from({length:98},(_,i)=>filler(i))],[]]:mode==='response-growth'?[[f.reviewComment,f.comment,{...filler(1),body:'SYNTHETIC '+ 'x'.repeat(70000)}]]:[[f.reviewComment,f.comment]];"],
  ["if(mode==='valid'){assert.equal(error,undefined);assert.equal(result.body_sha256,sha(f.comment.body));}else assert.match(error,mode==='insufficient-cap'?/closed GitHub read reserve/:mode==='pagination-growth'?/one short comment page/:/bounded transport reservation/);","if(mode==='valid'){assert.equal(error,undefined);assert.equal(result.body_sha256,sha(f.comment.body));}else assert.match(error,mode==='insufficient-cap'?/closed GitHub read reserve/:mode==='pagination-growth'?/one short comment page/:/64 KiB transport reserve/);"]
 ];
 for(const [current,prior]of repair5Edits){parts=source.split(current);if(parts.length!==2)throw Error('transport repair predecessor edit must occur exactly once');source=parts.join(prior);}
 const forwardEdits=[
  ["assert.ok(runnerSource.includes(\"save('fingerprint-comparison-'+name+'.json'\"));\n assert.ok(runnerSource.indexOf(\"save('fingerprint-comparison-'+name+'.json'\")<runnerSource.indexOf(\"if(observedDigest!==expectedDigest||!comparison.equal)throw Error\"));\n assert.ok(evidenceSource.includes('verifyFingerprintComparisonEvidence(directory,phases'));\n assert.ok(runnerSource.includes(\"['rev-list','--parents','-n','1','HEAD']\"));\n assert.ok(runnerSource.includes(\"!==grant.head+' '+grant.activation_parent\"));\n assert.ok(evidenceSource.includes(\"['git',['rev-list','--parents','-n','1','HEAD'],grant.head+' '+grant.activation_parent]\"));\n assert.ok(!runnerSource.includes(\"['rev-parse','HEAD^']\"));","assert.ok(runnerSource.includes(\"save('fingerprint-comparison-'+name+'.json'\"));\n assert.ok(runnerSource.indexOf(\"save('fingerprint-comparison-'+name+'.json'\")<runnerSource.indexOf(\"if(observedDigest!==expectedDigest||!comparison.equal)throw Error\"));\n assert.ok(evidenceSource.includes('verifyFingerprintComparisonEvidence(directory,phases'));"],
  ["assert.ok(runnerSource.includes(\"save('fingerprint-comparison-'+name+'.json'\"));\n assert.ok(runnerSource.indexOf(\"save('fingerprint-comparison-'+name+'.json'\")<runnerSource.indexOf(\"if(observedDigest!==expectedDigest||!comparison.equal)throw Error\"));\n assert.ok(evidenceSource.includes('verifyFingerprintComparisonEvidence(directory,phases'));","assert.ok(runnerSource.includes(\"fingerprint(r)!==fp\"));\n assert.ok(runnerSource.includes(\"fingerprint(r)!==fp||!compareFingerprints(fpEvidence,after,'restore').equal\"));\n assert.ok(evidenceSource.includes(\"fp('fingerprint-before-noop')!==fp('fingerprint-after-noop')||fp('fingerprint-before-backup')!==fp('fingerprint-after-restore')\"));"],
  ["assert.ok(runnerSource.includes(\"fingerprint(r)!==fp||!compareFingerprints(fpEvidence,after,'restore').equal\"));","assert.ok(runnerSource.includes(\"fingerprint(ok('psql',sql('ctrl004_fingerprint.sql',{},'ctrl004_ci_restore')))!==fp\"));"],
  ["import {verifyBootstrapResult,runBootstrapDenialSuite,validateAuthorityReserve,readReservedAuthority,saveAndEnforceFingerprintComparison} from '../../scripts/test-ctrl004-postgres.mjs';","import {verifyBootstrapResult,runBootstrapDenialSuite,validateAuthorityReserve,readReservedAuthority} from '../../scripts/test-ctrl004-postgres.mjs';"],
  ["import {verifyFailureCaptureLinkage,verifyFingerprintComparisonEvidence} from './ctrl004-evidence.mjs';","import {verifyFailureCaptureLinkage} from './ctrl004-evidence.mjs';"],
  ["const pages=mode==='pagination-growth'?[[f.reviewComment,f.comment,...Array.from({length:98},(_,i)=>filler(i))],[]]:mode==='response-growth'?[[f.reviewComment,f.comment,{...filler(1),body:'SYNTHETIC '+ 'x'.repeat(70000)}]]:[[f.reviewComment,f.comment]];","const pages=mode==='pagination-growth'?[[f.comment,...Array.from({length:99},(_,i)=>filler(i))],[]]:mode==='response-growth'?[[f.comment,{...filler(1),body:'SYNTHETIC '+ 'x'.repeat(70000)}]]:[[f.comment]];"],
  ["const c=operationCounts();assert.equal(c.new_psql,22);assert.equal(c.denial_psql,89);assert.equal(c.denial_docker,2);assert.equal(c.new_psql_total,110);assert.equal(c.authority_batches_min,202);assert.equal(c.authority_batches_max,231);assert.equal(c.github_get_max,462);assert.equal(c.github_required_reserve,471);assert.ok(c.github_required_reserve<=2000);assert.equal(c.source_operation_addend,9);assert.equal(c.capture_addend_min,421);assert.equal(c.capture_addend_max,479);","const c=operationCounts();assert.equal(c.new_psql,22);assert.equal(c.denial_psql,89);assert.equal(c.denial_docker,2);assert.equal(c.new_psql_total,110);assert.equal(c.authority_batches_min,202);assert.equal(c.authority_batches_max,231);assert.equal(c.github_get_max,462);assert.equal(c.github_required_reserve,471);assert.ok(c.github_required_reserve<=2000);assert.equal(c.capture_addend_min,420);assert.equal(c.capture_addend_max,478);"]
 ];
 for(const [current,prior] of forwardEdits){parts=source.split(current);if(parts.length!==2)throw Error('forward regression edit must occur exactly once');source=parts.join(prior);}
 return Buffer.from(source);
}
export function validateRuntimeRepairEvidence(paths,failureBytes){
 const expected=[runtimeBeforePath,runtimeFailurePath].sort();
 if(canonical([...paths].sort())!==canonical(expected))throw Error('runtime repair evidence paths must be the exact closed two-file set');
 if(failureBytes.length!==620||sha(failureBytes)!==runtimeFailureSha256)throw Error('runtime failure evidence immutable identity');
 const failure=JSON.parse(failureBytes);
 if(failure.schema!=='VXA-CTRL004-RUNTIME-FAILURE/v1'||failure.status!=='RUNTIME_FAILED'||failure.task_state_claim!=='NONE'||failure.activation_commit!=='710da5c5d89fd8035d72971f093931266d15fabb'||failure.activation_tree!=='acea8711f50f6d1d9580df9067eea088a5fc1221'||failure.run_id!==34776395343||failure.run_attempt!==1||failure.job_id!==103775187631||failure.grant_comment!==5655395288||failure.phase!=='checksum-conflict'||failure.sqlstate!=='42809'||failure.error!=='relation coordinator_fence_tokens does not have a composite type'||failure.cleanup?.status!=='COMPLETE'||failure.cleanup?.containers_remaining!==0||failure.evidence?.files!==1746||failure.evidence?.manifest_bytes!==462551||failure.evidence?.manifest_sha256!=='2d58e1e6a9b6c72009eedb936cdbd2d4efc14da80f7de5d3940c3dc05a02353c')throw Error('runtime failure evidence fields');
 return true;
}
export function validateActivation008PredecessorFailureEvidence(raw){
 if(!(Buffer.isBuffer(raw)||typeof raw==='string')||Buffer.byteLength(raw)!==14367||sha(raw)!=='d21bdfecd4325a62988fb4d188b612d06b5522a05dd6b232ad581ba09d76464f')throw Error('activation008 predecessor failure immutable identity');
 const failure=JSON.parse(raw);
 if(canonical(failure)!==raw.toString()||failure.schema!=='CTRL004_ACTIVATION008_PREPARATION_RESULT/v1'||failure.status!=='HOLD_SOURCE_CONTRACT_REJECTS_REQUIRED_PREDECESSOR007'||failure.verdict!=='HOLD'||failure.task_state_claim!=='NONE'||failure.source?.commit!=='2a54e93f0ed6580180f58a2184be1bb9fc7050ae'||failure.source?.tree!=='33a215eb90bf99e1d4b15eb3fbeed0ca3ad0f286'||failure.source?.manifest_sha256!=='273e431fb4e3f474ec3d4aee961703fc7425a13d994d959d0d03a7933735fba0'||failure.source?.files!==327||failure.source?.workflow_absent!==true||failure.detached_candidate?.commit!=='2d393f163bdbbb5c26e418ffae842127ec37cd41'||failure.detached_candidate?.tree!=='78515a376803c4c2764b589b12e075c5f8dc4c72'||failure.detached_candidate?.sole_parent!==failure.source.commit||failure.detached_candidate?.must_not_be_activated!==true||failure.authority?.required_predecessor_authorization_id!==LATEST_PREDECESSOR_AUTHORIZATION_ID||failure.authority?.required_predecessor_command_id!==LATEST_PREDECESSOR_COMMAND_ID||failure.authority?.grant_created!==false||failure.authority?.review_created!==false||failure.blocking_proof?.diagnostic!=='consumed runtime authority or predecessor binding'||failure.blocking_proof?.exit!==1||failure.effects?.hosted_runs!==0||failure.effects?.runtime_database_sql_docker!==0)throw Error('activation008 predecessor failure fields');
 return true;
}
export function validateRuntime010SelectorFailureEvidence(raw){
 if(!(Buffer.isBuffer(raw)||typeof raw==='string')||Buffer.byteLength(raw)!==6065||sha(raw)!=='a5fb2c055da0190f894bebe80e41451d3ff7229001b4a1280fb525c5d99cabb1')throw Error('runtime010 selector failure immutable identity');
 const failure=JSON.parse(raw);
 if(canonical(failure)+'\n'!==raw.toString()||failure.schema!=='CTRL004_RUNTIME010_SELECTOR_FAILURE/v1'||failure.status!=='RUNTIME_FAILED_ADMISSION_MALFORMED_PROSE_AUTHORITY_RECORD'||failure.task_state_claim!=='NONE'||failure.repository!=='farazmunirgohar-vxa/Veroxa-2.2'||failure.run?.id!==34833782385||failure.run?.conclusion!=='failure'||failure.job?.id!==103942878849||failure.job?.run_attempt!==1||failure.activation?.commit!=='c6642d0c56808996e96162c7d3f58bfd449b46ba'||failure.activation?.tree!=='4e7ffaf564fe32cc486bcc924c8dd093dc95663e'||failure.activation?.parent!=='21b0b9df4f0e468aad51e7185fb6b7df249ddd24'||failure.authority?.authorization_id!=='VXA-AUTH-CTRL004-RUNTIME-20260914-010'||failure.authority?.command_id!=='VXA-CMD-CTRL004-RUNTIME-20260914-010'||failure.authority?.review_comment_id!==5662506301||failure.authority?.grant_comment_id!==5662603300||failure.preparation_comment?.id!==5662318978||sha(failure.preparation_comment?.body??'')!=='fcc6b2942ddd3e9cdda291826d974018ab46d65774b745c7d8c13a5f7c3a9f62'||!failure.preparation_comment.body.includes(failure.authority.authorization_id)||failure.failure?.phase!=='admission'||failure.failure?.error!=='fresh authority read rejected'||failure.effects?.postgres_started!==false||failure.effects?.sql_executed!==false||failure.effects?.docker_started!==false||failure.effects?.external_spend_usd!==0)throw Error('runtime010 selector failure fields');
 return true;
}
export function validateDefaultAclRuntimeRepairEvidence(paths,failureBytes){
 const expectedPaths=[defaultAclBeforePath,defaultAclFailurePath].sort();
 if(canonical([...paths].sort())!==canonical(expectedPaths))throw Error('default ACL runtime repair evidence paths must be the exact closed two-file set');
 if(failureBytes.length!==976||sha(failureBytes)!==defaultAclFailureSha256)throw Error('default ACL runtime failure evidence immutable identity');
 const expected={activation_commit:'ce7da3e1951866941a0373e215182960141a24d1',activation_tree:'e44a86b884d53358e08521d585190a2f22847334',artifacts:[],cleanup:{containers_remaining:0,status:'COMPLETE'},completed_phases:['admission','source','start','predecessor-001','predecessor-002','predecessor-003','absence','failure','failure-absence','install','fingerprint-before-noop','noop','fingerprint-after-noop','cleanup'],error:'global ACL exact PUBLIC SELECT delta required',evidence:{envelope_sha256:'4d926b989d3113c9ce91a1d9a707230d7526e8f49bcdb8398c11fc49235c5388',files:1761,manifest_bytes:466488},failed_phase:'checksum-conflict',grant_comment:5655985661,job_id:103789333659,postgres_version:'17.11',result:{error:'command failed: psql -X status 3',status:'RUNTIME_FAILED',task_state_claim:'NONE'},run_attempt:1,run_id:34781537413,schema:'VXA-CTRL004-RUNTIME-FAILURE/v2',sqlstate:'P0001',status:'RUNTIME_FAILED',task_state_claim:'NONE'};
 let failure;try{failure=JSON.parse(failureBytes);}catch{throw Error('default ACL runtime failure evidence JSON');}
 if(canonical(failure)!==canonical(expected))throw Error('default ACL runtime failure evidence closed fields');
 return true;
}
export function validateCanonicalCtrl004Fingerprint(source){
 if(typeof source!=='string')throw Error('run004 canonical fingerprint must be text');
 const required=["CREATE FUNCTION pg_temp.ctrl004_fingerprint_payload() RETURNS jsonb","FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace='build_action'::regnamespace AND c.relkind='r' ORDER BY c.relname LOOP","jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)","payload:=payload||jsonb_build_object('data:'||r.relname,rows)","jsonb_build_object('name',n.nspname,'owner',n.nspowner::regrole::text,'acl'","FROM pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(n.nspacl)=0 THEN NULL ELSE coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner)) END) x","jsonb_build_array(c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relowner::regrole::text","FROM pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(c.relacl)=0 THEN NULL ELSE coalesce(c.relacl,CASE WHEN c.relkind='S' THEN pg_catalog.acldefault('s',c.relowner) ELSE pg_catalog.acldefault('r',c.relowner) END) END) x","jsonb_build_array(a.attrelid::regclass::text,a.attname,a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid),(SELECT coalesce(jsonb_agg(jsonb_build_object('grantor'","FROM pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(a.attacl)=0 THEN NULL ELSE a.attacl END) x","jsonb_build_object('default_acls'","FROM pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(d.defaclacl)=0 THEN NULL ELSE d.defaclacl END) x","jsonb_build_object('signature',p.oid::regprocedure::text,'arguments',pg_get_function_arguments(p.oid),'result',pg_get_function_result(p.oid),'language',l.lanname,'kind',p.prokind,'volatility',p.provolatile,'parallel',p.proparallel,'strict',p.proisstrict,'security_definer',p.prosecdef,'leakproof',p.proleakproof,'returns_set',p.proretset,'cost',p.procost,'rows',p.prorows,'support',CASE WHEN p.prosupport=0 THEN NULL ELSE p.prosupport::regprocedure::text END,'source',p.prosrc,'sql_body',CASE WHEN p.prosqlbody IS NULL THEN NULL ELSE pg_get_function_sqlbody(p.oid) END,'binary',p.probin,'transform_types'","FROM pg_catalog.unnest(p.protrftypes) transform(transform_type)","FROM pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(p.proacl)=0 THEN NULL ELSE coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner)) END) x","'grantor',pg_catalog.pg_get_userbyid(x.grantor)","'grantee',CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END","'privilege_type',x.privilege_type,'is_grantable',x.is_grantable","ORDER BY pg_catalog.pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable","SELECT coalesce(jsonb_agg(config.setting ORDER BY config.setting),'[]'::jsonb) FROM pg_catalog.unnest(p.proconfig) config(setting)","JOIN pg_language l ON l.oid=p.prolang","jsonb_build_array(c.conname,c.conrelid::regclass::text,pg_get_constraintdef(c.oid))","'permissive',polpermissive,'roles',(SELECT coalesce(jsonb_agg(CASE WHEN role_oid=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(role_oid) END ORDER BY CASE WHEN role_oid=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(role_oid) END)","FROM pg_catalog.unnest(polroles) role(role_oid)","'command',polcmd,'using',pg_get_expr(polqual,polrelid),'with_check',pg_get_expr(polwithcheck,polrelid)","jsonb_build_object('relation',tgrelid::regclass::text,'name',tgname,'enabled',tgenabled,'definition',pg_get_triggerdef(oid))","WITH payload AS MATERIALIZED (SELECT pg_temp.ctrl004_fingerprint_payload() AS value)","'ctrl004-components:'||value::text","'ctrl004-fingerprint:'||encode(sha256(convert_to(value::text,'UTF8')),'hex')"];
 for(const part of required)if(!source.includes(part))throw Error('run004 canonical fingerprint field missing');
 if(!source.includes("ORDER BY polrelid::regclass::text,polname),'[]')"))throw Error('run004 canonical fingerprint policy order');
 if(!source.includes("jsonb_agg(transform_type::regtype::text ORDER BY transform_type::regtype::text),'[]'::jsonb"))throw Error('run004 canonical fingerprint transform type order');
 const counts=[[/FROM pg_catalog\.aclexplode\(/g,5,'ACL inventory'],[/jsonb_build_object\('grantor',pg_catalog\.pg_get_userbyid\(x\.grantor\)/g,5,'ACL shape'],[/n\.nspacl/g,2,'schema ACL use'],[/a\.attacl/g,2,'column ACL use'],[/c\.relacl/g,2,'relation ACL use'],[/d\.defaclacl/g,2,'default ACL use'],[/p\.proacl/g,2,'function ACL use'],[/p\.proconfig/g,1,'function config use'],[/p\.prosqlbody/g,1,'SQL body use'],[/p\.protrftypes/g,1,'transform types use'],[/ctrl004-components:/g,1,'component payload output'],[/ctrl004-fingerprint:/g,1,'digest output'],[/RETURN payload;/g,1,'payload return']];
 for(const [pattern,count,label] of counts)if((source.match(pattern)??[]).length!==count)throw Error('run004 canonical fingerprint '+label);

 const aclLines=source.split('\n').filter(line=>line.includes('FROM pg_catalog.aclexplode('));
 const tupleAggregate="jsonb_agg(jsonb_build_object('grantor',pg_catalog.pg_get_userbyid(x.grantor),'grantee',CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END,'privilege_type',x.privilege_type,'is_grantable',x.is_grantable) ORDER BY pg_catalog.pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable)";
 if(aclLines.length!==5||aclLines.some(line=>!line.includes(tupleAggregate)))throw Error('run005 every ACL aggregate requires complete grant tuple and deterministic order');
 if(source.includes('pg_get_functiondef('))throw Error('run004 canonical fingerprint embeds physical function config order');
 return true;
}
export function validateRun004RestoreFingerprintRepairEvidence(paths,failureBytes,beforeBytes,repairedBytes){
 const expectedPaths=[run004BeforePath,run004FailurePath].sort();
 if(canonical([...paths].sort())!==canonical(expectedPaths))throw Error('run004 restore fingerprint evidence paths must be the exact closed two-file set');
 if(beforeBytes.length!==3211||sha(beforeBytes)!=='56a790a96701cf51d337cad4e98a3dd432409aa6cc8f70960625fe58e7b06a3b')throw Error('run004 exact pre-failure fingerprint source');
 if(failureBytes.length!==1555||sha(failureBytes)!==run004FailureSha256)throw Error('run004 failure evidence immutable identity');
 if(repairedBytes.length!==8497||sha(repairedBytes)!==repairedFingerprintSha256)throw Error('run004 repaired fingerprint source identity');
 const expected={activation_commit:'0b33b2507d3deb765931be7f66faf875f7728b8c',activation_tree:'47caac630cef4927e9ad299985984d494425b39e',artifacts:[],cleanup:{containers_remaining:0,status:'COMPLETE'},completed_phases:['admission','source','start','predecessor-001','predecessor-002','predecessor-003','absence','failure','failure-absence','install','fingerprint-before-noop','noop','fingerprint-after-noop','checksum-conflict','setup','role-forgery','adversarial','race-setup','budget-race','consent-race','revocation-race','race-verify','fingerprint-before-backup','backup','restore','restore-catalog','cleanup'],evidence:{files:2611,manifest_bytes:683965,source_manifest_sha256:'7f0c8613d760e284129c9adeb5a5f18cb6df34001f9be3c32fd7872eda18af15',transport_nonce:'16f8473eda63ba6da5743bb66147b3fc8eb4a540882e155f8c347c59fcba02fd'},failed_phase:'fingerprint-after-restore',fingerprint_after_restore:'564e0fee0ac79b65fe188fdacdfe9f6701c38c9ab86d7ec935be139eb345b83f',fingerprint_before_backup:'bd64654294a94184827641f5af7aa88a7af314746c3476bfa39e2b00af4f212b',grant_comment:5656357616,job_id:103798038556,planned_phases:28,postgres_version:'17.11',restore_catalog:'PASS',result:{error:'backup restore content/catalog mismatch',status:'RUNTIME_FAILED',task_state_claim:'NONE'},run_attempt:1,run_id:34784740860,schema:'VXA-CTRL004-RUNTIME-FAILURE/v3',source_commit:'589723d72f1bca1b2132f1a1ac69826d214733d8',source_tree:'23957227a3428ecac418971d58407e7381cb0c18',status:'RUNTIME_FAILED',task_state_claim:'NONE'};
 let failure;try{failure=JSON.parse(failureBytes);}catch{throw Error('run004 runtime failure evidence JSON');}
 if(canonical(failure)!==canonical(expected))throw Error('run004 runtime failure evidence closed fields');
 validateCanonicalCtrl004Fingerprint(repairedBytes.toString());
 return true;
}
export function validateRun005AclFailureEvidence(bytes){
 if(bytes.length!==3302||sha(bytes)!=="97215a4623397dda692e29715c4d83222decfabe9aba9bc7d438329861826f8e")throw Error('run005 exact independent failure record identity');
 const failure=JSON.parse(bytes);if(failure.run_id!==34795368192||failure.authority_005!=='CONSUMED_NO_RERUN'||failure.task_state_claim!=='NONE')throw Error('run005 failure state');
 return true;
}
export function validateSource({allowActivatedWorkflow=false,expectedSourceCommit}={}){
 if(process.versions.node!=='24.19.0')throw Error('exact Node24.19.0 required');
 const failures=[],check=(p,m)=>{if(!p)failures.push(m);};
 const bytes=read(prefix+'/PREDECESSOR_INVENTORY.json');check(sha(bytes)==='2211d79f4a4279f11ad14931ee046e529a5a8a546a5d881aaf2bd11121a0e239','predecessor inventory immutable identity');
 const predecessor=JSON.parse(bytes),history=JSON.parse(read(prefix+'/HISTORY_MANIFEST.json'));
 const names=list(root),known=new Set(predecessor.files.map(f=>f.path)),forward=new Set(predecessor.mutable_forward_paths);
 validateRecoveryInventory(names,{allowActivatedWorkflow,expectedSourceCommit});
 const runtime011Names=names.filter(path=>path.startsWith(runtime011RepairPrefix+'/'));
 check(canonical(runtime011Names)===canonical(runtime011EvidenceExpected),'exact Runtime011 harness-repair evidence inventory');
 for(const [path,[size,digest]]of runtime011BeforeIdentity){const prior=read(runtime011Before(path));check(prior.length===size&&sha(prior)===digest,'Runtime011 exact prior byte '+path);}
 const runtime011Failure=read(runtime011RepairPrefix+'/RUNTIME_FAILURE.json');
 check(runtime011Failure.length===2567&&sha(runtime011Failure)==='efcde75d10f3414620c1e48ed28441dd86bda208bf648f6f7a09f4230efde0a6','Runtime011 failure evidence identity');
 try{const failure=JSON.parse(runtime011Failure);check(failure.classification==='CAPTURE_PRELOAD_RACE_TIMING_DEFECT'&&failure.start_skew_ms===1429&&failure.requested_lease_seconds===1&&failure.contender_a.exit_status===0&&failure.contender_b.exit_status===0,'Runtime011 failure classification');}catch(e){failures.push('Runtime011 failure JSON '+e.message);}
 const runtime011Repair=read(runtime011RepairPrefix+'/REPAIR.md');
 check(runtime011Repair.length===1555&&sha(runtime011Repair)==='27b499fc7a524d3ad858ad5fc6e71d0fb0e3f2fe068c416dcf8dc0fea973299b','Runtime011 repair explanation identity');
 const repairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912';
 const allowed=p=>known.has(p)||p.startsWith(prefix+'/')||p.startsWith(repairPrefix+'/')||/^db\/migrations\/004_build_control_action_authority\.sql$/.test(p)||/^db\/bootstrap\/bootstrap_ctrl004\.psql$/.test(p)||/^db\/tests\/(004_ctrl004|ctrl004_[a-z0-9_]+)\.sql$/.test(p)||/^scripts\/(validate-ctrl004|test-ctrl004-postgres)\.mjs$/.test(p)||/^ci\/regressions\/ctrl004-[a-z0-9-]+\.mjs$/.test(p)||p==='docs/tasks/CTRL-004.json'||(allowActivatedWorkflow&&p==='.github/workflows/ctrl004.yml');
 // Complete failed-activation closure, including every earlier repair/history byte.
 const repairBaselineBytes=read(repairPrefix+'/BASELINE_MANIFEST.json');
 check(sha(repairBaselineBytes)==='ed909cfc18874179a214ff4fc235cd0556fb793a860a6c7a4943ac0dcb8726bc'&&repairBaselineBytes.length===68104,'exact failed activation manifest identity');
 const repairBaseline=JSON.parse(repairBaselineBytes);
 const repairMutable=new Set(['db/tests/ctrl004_bootstrap_denials.sql','db/tests/ctrl004_fingerprint.sql','ci/regressions/ctrl004-tests.mjs','scripts/validate-ctrl004.mjs','.github/workflows/ctrl004.yml']);
 const baselineNames=new Set(repairBaseline.map(f=>f.path));
 check(repairBaseline.length===258,'exact failed activation inventory');
 for(const p of names)check(baselineNames.has(p)||p.startsWith(repairPrefix+'/')||p==='ci/regressions/ctrl004-fixture-source-checks.mjs','fixture recovery scope '+p);
 for(const f of repairBaseline){
  const p=runtime011NewMutable.has(f.path)?runtime011Before(f.path):f.path==='db/tests/ctrl004_fingerprint.sql'?run004BeforePath:forwardMutable.has(f.path)?forwardBefore(f.path):repairMutable.has(f.path)?repairPrefix+'/before/'+f.path:f.path;
  check(names.includes(p),'missing complete repair predecessor '+p);if(!names.includes(p))continue;
  const b=read(p),mode=(fs.statSync(join(root,p)).mode&0o111)?'100755':'100644';
  check(b.length===f.bytes&&sha(b)===f.sha256&&mode===f.mode,'frozen complete repair predecessor '+f.path);
  check(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`),b])).digest('hex')===f.git_blob_sha1,'complete predecessor Git blob '+f.path);
 }
 
 // Revision 2 preserves the complete rejected first specimen, not a reset.
 const focused=repairPrefix+'/focused-lexical-20260913';
 const boundary=repairPrefix+'/psql-command-boundary-20260913';
 const runtimeRepair=runtimeRepairPath;
 const defaultAclRepair=defaultAclRepairPath;
 const runtimeBefore=runtimeBeforePath;
 const runtimeBeforeBytes=read(runtimeBefore);
 check(runtimeBeforeBytes.length===25829&&sha(runtimeBeforeBytes)==='20f2dcf5b5306eeda3198ab1c11579e93a36e507c18ab9caa06b3f345b403027','runtime repair preserves exact pre-failure fixture');
 check(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${runtimeBeforeBytes.length}\0`),runtimeBeforeBytes])).digest('hex')==='12e9f225e59754e1ae35b41bc9f7373445533a1d','runtime repair predecessor Git blob');
 const runtimeNames=names.filter(p=>p.startsWith(runtimeRepair+'/'));
 if(names.includes(runtimeFailurePath)){try{validateRuntimeRepairEvidence(runtimeNames,read(runtimeFailurePath));}catch(e){failures.push(e.message);}}else failures.push('missing exact runtime failure evidence');
 const defaultAclBeforeBytes=read(defaultAclBeforePath);
 check(defaultAclBeforeBytes.length===26131&&sha(defaultAclBeforeBytes)==='9d030165b33e7a89d76a21d60463e7889149552ba4ffa774c5e1fee7c3c56a76','default ACL repair preserves exact pre-failure fixture');
 check(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${defaultAclBeforeBytes.length}\0`),defaultAclBeforeBytes])).digest('hex')==='c92327028e195955ccad53a89efddc50985a435b','default ACL repair predecessor Git blob');
 const defaultAclNames=names.filter(p=>p.startsWith(defaultAclRepair+'/'));
 if(names.includes(defaultAclFailurePath)){try{validateDefaultAclRuntimeRepairEvidence(defaultAclNames,read(defaultAclFailurePath));}catch(e){failures.push(e.message);}}else failures.push('missing exact default ACL runtime failure evidence');
 const run004Names=names.filter(p=>p.startsWith(run004RepairPath+'/'));
 if(names.includes(run004FailurePath)&&names.includes(run004BeforePath)){try{validateRun004RestoreFingerprintRepairEvidence(run004Names,read(run004FailurePath),read(run004BeforePath),read('db/tests/ctrl004_fingerprint.sql'));}catch(e){failures.push(e.message);}}else failures.push('missing exact run004 restore fingerprint evidence');
 const forwardBeforeNames=names.filter(p=>p.startsWith(forwardRepairPath+'/before/'));
 check(canonical(forwardBeforeNames)===canonical([...forwardMutable].map(forwardBefore).sort()),'exact forward repair before inventory');
 for(const [p,[bytes,digest]] of forwardBeforeIdentity){const b=read(forwardBefore(p));check(b.length===bytes&&sha(b)===digest,'exact forward repair predecessor '+p);}
 const forward2Names=names.filter(p=>p.startsWith(forwardRepair2Path+'/')),forward2Expected=[forwardRepair2Path+'/FORWARD007_BEFORE.json.xz',forwardRepair2Path+'/FORWARD007_BEFORE_MANIFEST.json'];
 check(canonical(forward2Names)===canonical(forward2Expected),'exact second forward repair before inventory');
 if(forward2Expected.every(p=>names.includes(p))){
  const manifestBytes=read(forward2Expected[1]),archive=read(forward2Expected[0]);check(manifestBytes.length===1441&&sha(manifestBytes)==='5e8f68ddefe6305d72f25ed23026fbbb10a3fc84c565eec7e0215218f7f393bb','second forward repair manifest identity');
  const manifest=JSON.parse(manifestBytes);check(manifest.schema==='VXA-CTRL004-FORWARD007-BEFORE-MANIFEST/v1'&&manifest.task_state_claim==='NONE'&&manifest.archive.bytes===archive.length&&manifest.archive.sha256===sha(archive),'second forward repair archive identity');
  let entries=[];try{const decoded=spawnSync('xz',['-dc'],{input:archive,maxBuffer:64*1024*1024});check(decoded.status===0&&decoded.stdout.length===manifest.archive.decoded_bytes&&sha(decoded.stdout)===manifest.archive.decoded_sha256,'second forward repair archive decode');entries=JSON.parse(decoded.stdout);}catch(e){failures.push('second forward repair archive '+e.message);}
  check(Array.isArray(entries)&&entries.length===7&&canonical(entries.map(e=>{const {content_base64,...rest}=e;return rest;}))===canonical(manifest.files),'second forward repair entry inventory');
  if(Array.isArray(entries))for(let i=0;i<entries.length;i++){const e=entries[i],b=Buffer.from(e.content_base64,'base64');check(b.length===e.bytes&&sha(b)===e.sha256,'second forward repair exact prior byte '+i);}
 }
 const revision=repairPrefix+'/revision2',priorBytes=read(revision+'/BASELINE_MANIFEST.json');
 check(sha(priorBytes)==="dc604c64ebafc335a42f3b1cc6d4ba9ca950c665d30c4ead3a90f9fb9be493dc"&&priorBytes.length===70628,'exact first-specimen manifest identity');
 const prior=JSON.parse(priorBytes),priorNames=new Set(prior.map(f=>f.path));
 const revised=new Set(['db/tests/ctrl004_bootstrap_denials.sql','ci/regressions/ctrl004-fixture-source-checks.mjs','ci/regressions/ctrl004-tests.mjs','scripts/validate-ctrl004.mjs']);
 check(prior.length===267,'complete first-specimen inventory');
 for(const p of names)check(priorNames.has(p)||p.startsWith(revision+'/')||p.startsWith(focused+'/')||p.startsWith(boundary+'/')||p.startsWith(runtimeRepair+'/')||p.startsWith(defaultAclRepair+'/')||p.startsWith(run004RepairPath+'/')||p.startsWith(forwardRepairPath+'/')||p.startsWith(forwardRepair2Path+'/')||p.startsWith(runtime011RepairPrefix+'/')||p==='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run005-acl-recovery-20260914/RUNTIME_FAILURE.json'||recoveryEvidence.has(p)||p==='.github/workflows/ctrl004.yml','revision2/focused/boundary/runtime-only added paths '+p);
 for(const f of prior){
  const p=runtime011NewMutable.has(f.path)?runtime011Before(f.path):f.path==='db/tests/ctrl004_bootstrap_denials.sql'?runtimeBefore:f.path==='db/tests/ctrl004_fingerprint.sql'?run004BeforePath:forwardMutable.has(f.path)?forwardBefore(f.path):revised.has(f.path)?revision+'/before/'+f.path:f.path;
  check(names.includes(p),'missing first-specimen byte '+p);if(!names.includes(p))continue;
  const b=read(p),mode=(fs.statSync(join(root,p)).mode&0o111)?'100755':'100644';
  check(b.length===f.bytes&&sha(b)===f.sha256&&mode===f.mode,'frozen first-specimen byte '+f.path);
  check(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`),b])).digest('hex')===f.git_blob_sha1,'first-specimen Git blob '+f.path);
 }
 const contractBytes=read(revision+'/STRUCTURAL_CONTRACT.json');
 check(sha(contractBytes)==="38fcf4e1af338c1eadde9f09a3dff711dd6f852cef015acab5bab4cada3ff8d9"&&contractBytes.length===83917,'readable finite structural contract identity');
 const priorTests=read(revision+'/before/ci/regressions/ctrl004-tests.mjs'),currentTests=read('ci/regressions/ctrl004-tests.mjs');let priorNormalizedTests;
 try{priorNormalizedTests=restorePriorRegressionPrefix(currentTests);}catch(e){failures.push(e.message);priorNormalizedTests=currentTests;}
 check(priorNormalizedTests.subarray(0,priorTests.length).equals(priorTests),'all previous37 regression source bytes retained except reviewed OID-type assertion');
 // Focused child maintenance: preserve every285 previous file and the reference.
 const focusedBytes=read(focused+'/BASELINE_MANIFEST.json');
 check(sha(focusedBytes)==="821cbb0cf292e878d87b0205a0ecb0e7cda9888e2dbe6fd783156240a40de2b3"&&focusedBytes.length===75795,'focused exact285 manifest identity');
 const focusedPrior=JSON.parse(focusedBytes),focusedNames=new Set(focusedPrior.map(f=>f.path));
 check(focusedPrior.length===285,'focused full285 source inventory');
 for(const p of names)check(focusedNames.has(p)||p.startsWith(focused+'/')||p.startsWith(boundary+'/')||p.startsWith(runtimeRepair+'/')||p.startsWith(defaultAclRepair+'/')||p.startsWith(run004RepairPath+'/')||p.startsWith(forwardRepairPath+'/')||p.startsWith(forwardRepair2Path+'/')||p.startsWith(runtime011RepairPrefix+'/')||p==='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run005-acl-recovery-20260914/RUNTIME_FAILURE.json'||recoveryEvidence.has(p)||p==='.github/workflows/ctrl004.yml','focused/boundary/runtime-only new path '+p);
 for(const f of focusedPrior){
  const p=runtime011NewMutable.has(f.path)?runtime011Before(f.path):f.path==='db/tests/ctrl004_bootstrap_denials.sql'?runtimeBefore:f.path==='db/tests/ctrl004_fingerprint.sql'?run004BeforePath:forwardMutable.has(f.path)?forwardBefore(f.path):revised.has(f.path)?focused+'/before/'+f.path:f.path;
  check(names.includes(p),'missing focused predecessor '+p);if(!names.includes(p))continue;
  const b=read(p),mode=(fs.statSync(join(root,p)).mode&0o111)?'100755':'100644';
  check(b.length===f.bytes&&sha(b)===f.sha256&&mode===f.mode,'focused immutable predecessor '+f.path);
  check(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`),b])).digest('hex')===f.git_blob_sha1,'focused predecessor Git blob '+f.path);
 }
 const all44=read(focused+'/before/ci/regressions/ctrl004-tests.mjs');
 check(all44.length===52459&&priorNormalizedTests.subarray(0,all44.length).equals(all44),'exact52459-byte44-test prefix preserved except reviewed OID-type assertion');
 const boundaryNames=names.filter(p=>p.startsWith(boundary+'/'));
 const expectedBoundary=[boundary+'/RAW_EVIDENCE.json.xz',boundary+'/RAW_EVIDENCE_MANIFEST.json',boundary+'/SOURCE_SUMMARY.md',boundary+'/VALIDATION_SUMMARY.json'];
 check(canonical(boundaryNames)===canonical(expectedBoundary),'exact command-boundary evidence paths');
 if(expectedBoundary.every(p=>names.includes(p))){
  const manifest=JSON.parse(read(boundary+'/RAW_EVIDENCE_MANIFEST.json')),archive=read(boundary+'/RAW_EVIDENCE.json.xz');
  check(manifest.schema==='VXA-CTRL004-BOUNDARY-EVIDENCE-MANIFEST/v1','boundary evidence manifest schema');
  check(manifest.archive.bytes===archive.length&&manifest.archive.sha256===sha(archive),'boundary evidence archive identity');
  let entries=[];try{const decoded=spawnSync('xz',['-dc'],{input:archive,maxBuffer:96*1024*1024});check(decoded.status===0,'boundary evidence archive xz status');entries=JSON.parse(decoded.stdout);}catch(e){failures.push('boundary evidence archive decode '+e.message);}
  check(Array.isArray(entries)&&entries.length===manifest.raw_files.length,'boundary evidence archive inventory');
  if(Array.isArray(entries))for(let i=0;i<entries.length;i++){const e=entries[i],m=manifest.raw_files[i],b=Buffer.from(e.content_base64,'base64');check(e.path===m.path&&e.bytes===m.bytes&&e.sha256===m.sha256,'boundary evidence entry '+i);check(b.length===e.bytes&&sha(b)===e.sha256,'boundary evidence entry bytes '+i);}
  const validation=JSON.parse(read(boundary+'/VALIDATION_SUMMARY.json'));
  check(validation.task_state_claim==='NONE'&&validation.sql_executed===false&&validation.docker_executed===false,'boundary evidence status');
  check(validation.corpus_before.false_acceptance_rows===29&&validation.corpus_before.false_acceptance_unique_specimens===26&&validation.corpus_after.mismatches===0,'boundary evidence corpus');
  check(validation.coverage.prior_546_sql_bytes_exact===546&&validation.coverage.first_215_specimens_exact===215,'boundary evidence preserved cases');
  check(validation.boundaries.success_operations===91&&validation.boundaries.immediate_failure_boundaries===91,'boundary evidence operation boundaries');
 }
 try{validateRun005AclFailureEvidence(read('docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run005-acl-recovery-20260914/RUNTIME_FAILURE.json'));}catch(e){failures.push(e.message);}
 try{validateActivation008PredecessorFailureEvidence(read(runtime008RepairPrefix+'/ACTIVATION008_HOLD.json'));}catch(e){failures.push(e.message);}
 try{validateRuntime010SelectorFailureEvidence(read(runtime010SelectorRepairPrefix+'/RUNTIME_FAILURE.json'));}catch(e){failures.push(e.message);}
 check(canonical(names.filter(p=>p.startsWith('docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run005-acl-recovery-20260914/')))===canonical(['docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run005-acl-recovery-20260914/RUNTIME_FAILURE.json']),'exact run005 failure evidence inventory');
 check(names.filter(p=>p!=='.github/workflows/ctrl004.yml').length===320+recoveryEvidence.size+runtime011EvidenceExpected.length,'fixture recovery derived exact inert source inventory');
 try{validateFixtureSource(read('db/tests/ctrl004_bootstrap_denials.sql').toString());}catch(e){failures.push(e.message);}
 for(const p of names)check(allowed(p),'out-of-scope source path '+p);
 for(const f of predecessor.files){const path=runtime011NewMutable.has(f.path)?runtime011Before(f.path):forward.has(f.path)?prefix+'/history/'+f.path:f.path;check(names.includes(path),'missing predecessor '+f.path);if(!names.includes(path))continue;
  if(f.path==='package.json'){
   const prior=JSON.parse(read(prefix+'/history-package.json')),current=JSON.parse(read('package.json'));check(sha(read(prefix+'/history-package.json'))===f.sha256,'prior package identity');
   check(canonical(Object.keys(prior).sort())===canonical(Object.keys(current).sort()),'package top-level fields changed');
   const additions={'test:ctrl004-static':'node scripts/validate-ctrl004.mjs','test:ctrl004-synthetic':'node --test ci/regressions/ctrl004-tests.mjs','test:ctrl004-runner-guard':'node scripts/test-ctrl004-postgres.mjs --self-test-target-safety','test:ctrl004-postgres':'node scripts/test-ctrl004-postgres.mjs'};for(const[k,v]of Object.entries(additions))check(current.scripts[k]===v,'new script identity '+k);
   for(const[k,v]of Object.entries(prior))if(k!=='scripts')check(canonical(v)===canonical(current[k]),'package identity changed '+k);
   for(const[k,v]of Object.entries(prior.scripts))check(current.scripts[k]===v,'prior script changed '+k);
   check(Object.keys(current.scripts).filter(k=>!(k in prior.scripts)).every(k=>['test:ctrl004-static','test:ctrl004-synthetic','test:ctrl004-runner-guard','test:ctrl004-postgres'].includes(k)),'unapproved script registration');
  }else check(sha(read(path))===f.sha256&&read(path).length===f.bytes,'immutable predecessor bytes changed '+f.path);
 }
 for(const f of history.files)check(sha(read(f.history_path))===f.sha256&&read(f.history_path).length===f.bytes,'historical bytes changed '+f.path);
 const jsonRoutes=[...forward].filter(p=>p.endsWith('.json')).concat('docs/tasks/CTRL-004.json');
 for(const p of jsonRoutes){const x=JSON.parse(read(p));for(const k of ['record_id','record_type','version','status','owner','created_at','updated_at','supersedes','superseded_by'])check(Object.hasOwn(x,k),'record lacks '+k+' '+p);check(x.task_pass_claim===false&&x.runtime_proof==='NOT_YET_EXECUTED'&&x.gate_count.accepted===3&&x.gate_count.total===8,'forward status '+p);}
 check(JSON.parse(read('docs/tasks/CTRL-004.json')).status==='IMPLEMENTED_AWAITING_ACCEPTANCE','CTRL004 task must await acceptance');
 for(const p of ['AGENTS.md','README.md','docs/ACTIVE_DOCS_INDEX.md'])check(read(p).toString().includes('3/8')&&read(p).toString().includes('Prompt Launcher is retired')&&read(p).toString().includes('NOT YET EXECUTED'),'routing posture '+p);
 check(!names.includes('.github/workflows/ctrl004.yml')||allowActivatedWorkflow,'runnable workflow in source candidate');
 try{validateSql(read('db/migrations/004_build_control_action_authority.sql').toString());}catch(e){failures.push(e.message);}
 const workflow=read(prefix+'/ctrl004-workflow.yml.txt').toString();check(workflow.includes('github.event.pull_request.number == 0')&&workflow.includes('contents: read')&&workflow.includes('issues: read')&&workflow.includes('pull-requests: read')&&!/workflow_dispatch|pull_request_target|schedule:|push:/.test(workflow),'inert workflow trigger/permissions');
 const runtimeContract=read('ci/regressions/ctrl004-runtime-contract.mjs').toString(),adapter=read('ci/regressions/ctrl004-authority-adapter.mjs').toString(),runner=read('scripts/test-ctrl004-postgres.mjs').toString(),evidenceVerifier=read('ci/regressions/ctrl004-evidence.mjs').toString(),runtimeDoc=read(prefix+'/RUNTIME_CONTRACT.md').toString();
 for(const part of ['CTRL004-RUNTIME-GRANT/v2','CTRL004-ACTIVATION-REVIEW/v1','activation_review_comment_id','activation_review_body_sha256','FRESH_INDEPENDENT_ACTIVATION_REVIEWER','NOT_DISPATCHED','reviewCreated>=grantCreated||grantCreated>=refUpdated',"LATEST_PREDECESSOR_AUTHORIZATION_ID='VXA-AUTH-CTRL004-RUNTIME-20260914-007'","LATEST_PREDECESSOR_COMMAND_ID='VXA-CMD-CTRL004-RUNTIME-20260914-007'","authorization_id:'VXA-AUTH-CTRL004-RUNTIME-20260913-004'","authorization_id:'VXA-AUTH-CTRL004-RUNTIME-20260914-005'",'consumedAuthorizationIds.has(authorizationId)||consumedCommandIds.has(commandId)','runtime authority must advance beyond latest predecessor','review.predecessor_authorization_id!==LATEST_PREDECESSOR_AUTHORIZATION_ID','review.predecessor_command_id!==LATEST_PREDECESSOR_COMMAND_ID','review.predecessor_authorization_id!==grant.predecessor_authorization_id','review.predecessor_command_id!==grant.predecessor_command_id'])check(runtimeContract.includes(part),'activation review admission '+part);
 const activationProbe=buildActivatedCtrl004Workflow({sourceCommit:'f'.repeat(40),authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260914-008',commandId:'VXA-CMD-CTRL004-RUNTIME-20260914-008'}).toString();
 check(activationProbe.includes(`predecessor ${LATEST_PREDECESSOR_AUTHORIZATION_ID} / ${LATEST_PREDECESSOR_COMMAND_ID}`)&&activationProbe.includes('Consumed004,005,007 remain closed'),'activation workflow predecessor007 binding');
 const activationBindingProbe=buildActivatedCtrl004WorkflowBinding({sourceCommit:'f'.repeat(40),authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260914-008',commandId:'VXA-CMD-CTRL004-RUNTIME-20260914-008',sourceFiles:[{path:'probe',bytes:1,sha256:'f'.repeat(64)}]});
 check(activationBindingProbe.source_manifest_sha256===sha(canonical([{path:'probe',bytes:1,sha256:'f'.repeat(64)}]))&&activationBindingProbe.workflow_sha256===sha(activationBindingProbe.workflow),'activation generator canonical source/workflow binding');
 check(adapter.includes('activation_review:{review:selected.review,comment_id:selected.review_comment.id,body_sha256:sha(selected.review_comment.body)'),'activation review receipt preservation');
 for(const part of ['parseCtrl004FingerprintEvidence','compareCtrl004FingerprintEvidence','saveAndEnforceFingerprintComparison',"save('fingerprint-comparison-'+name",'if(observedDigest!==expectedDigest||!comparison.equal)throw Error',"name:'noop'", "name:'restore'"])check(runner.includes(part),'diagnostic component preservation '+part);
 check(runner.indexOf("save('fingerprint-comparison-'+name")<runner.indexOf('if(observedDigest!==expectedDigest||!comparison.equal)throw Error'),'fingerprint comparison must save before inequality throw');
 for(const part of ["schema:'CTRL004-FINGERPRINT-COMPARISON/v3'",'readCtrl004FingerprintJSON','duplicate fingerprint JSON key','canonicalRequired&&canonical(parsed)!==s','comparison_bytes:524288','path_bytes:1024','path_depth:32',"stop('ROW_LIMIT'","stop('BYTE_LIMIT'","stop('PATH_BYTES'","stop('PATH_DEPTH'",'size()+add+512>FINGERPRINT_LIMITS.comparison_bytes','result.serialized_bytes=bytes'])check(runtimeContract.includes(part),'bounded comparison schema '+part);
 for(const part of ['readCtrl004FingerprintJSON(fingerprintBytes(path,maxBytes),{maxBytes})','FINGERPRINT_LIMITS.payload_record_bytes','FINGERPRINT_LIMITS.comparison_bytes',"for(const name of ['noop','restore']){const expected=verifyFingerprintComparisonEvidence(directory,phases,name)","if(!comparison.complete)throw Error('verified bounded fingerprint prefix:"])check(evidenceVerifier.includes(part),'strict shared fingerprint verification '+part);
 for(const part of ['verifyFingerprintComparisonEvidence(directory,phases',"failed.name==='fingerprint-after-noop'?'noop':'restore'",'fingerprint_diagnostics:fingerprintDiagnostics'])check(evidenceVerifier.includes(part),'failure comparison verification '+part);
 for(const part of ['AUTHORITY_TRANSPORT_LIMITS','validateAuthorityTransportReservation(receipts,{root:directory})','response_bytes:8*1024*1024','receipt_bytes:1024*1024','raw_response_bytes:512*1024*1024','authority_bytes:16*1024*1024','overall_bytes:32*1024*1024','persistAuthorityResponseBody','readAuthorityResponseBody','authority-bodies/${digest}.json','authority evidence exceeds bounded cumulative transport reservation'])check(evidenceVerifier.includes(part),'shared authority transport reservation '+part);
 check(runner.includes('validateAuthorityTransportReservation')&&runner.includes('const transport=validateAuthorityTransportReservation(receipts,{root})'),'runner uses shared authority transport reservation');
 check((runner.match(/verifyLivePredecessorOperations\(/g)??[]).length===2,'live predecessor verifier must have one definition and one runner call');
 check(runner.includes("verifySuiteInventory('repaired/'+script,records);")&&runner.includes('return verifyRequiredOperations(name,binding,records,read);'),'live predecessor verifier must consume the closed repaired operation contract');
 check(!runner.includes('suiteOperations')&&!runner.includes('verifyOperations'),'live runner must not reconstruct predecessor expectations through the immutable CTRL003 contract');
 check(adapter.includes('persistAuthorityResponseBody(evidence,raw)')&&adapter.includes('record.response_body_path=')&&!adapter.includes('response_body:raw'),'adapter preserves content-addressed authority responses without inline duplication');
 check(!runner.includes('authority batch response exceeds 64 KiB transport reserve')&&!evidenceVerifier.includes('Buffer.byteLength(canonical(batch))>65536'),'stale authority batch limit removed from both callers');
 check(runner.includes("ok('git',['rev-list','--parents','-n','1','HEAD']).stdout.trim()!==grant.head+' '+grant.activation_parent"),'runner exact sole parent proof');
 check(evidenceVerifier.includes("['git',['rev-list','--parents','-n','1','HEAD'],grant.head+' '+grant.activation_parent]"),'evidence exact sole parent reconstruction');
 check(runtimeDoc.includes('CTRL004-RUNTIME-GRANT/v2')&&runtimeDoc.includes('CTRL004-ACTIVATION-REVIEW/v1')&&runtimeDoc.includes('strictly precede')&&runtimeDoc.includes('globally path-sorted'),'runtime contract documents forward gates');
 const matrix=JSON.parse(read(prefix+'/ACCEPTANCE_MATRIX.json'));check(matrix.compiled_before_implementation===true&&matrix.criteria.length===16&&matrix.criteria.every(x=>x.runtime_status==='NOT_YET_EXECUTED'),'frozen acceptance matrix');
 if(failures.length)throw Error(failures.join('\n'));
 return {status:'CTRL004_SOURCE_CHECKS_COMPLETE_AWAITING_AUDIT',immutable_predecessor_files:predecessor.files.length,source_files:names.length,sql_executed:false,task_state_claim:'NONE'};
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 const args=process.argv.slice(2);let allowActivatedWorkflow=false,expectedSourceCommit;
 while(args.length){const arg=args.shift();if(arg==='--allow-activated-workflow'&&!allowActivatedWorkflow)allowActivatedWorkflow=true;else if(arg==='--expected-source-commit'&&expectedSourceCommit===undefined)expectedSourceCommit=args.shift();else throw Error('unknown or duplicate validator option');}
 console.log(JSON.stringify(validateSource({allowActivatedWorkflow,expectedSourceCommit})));
}
