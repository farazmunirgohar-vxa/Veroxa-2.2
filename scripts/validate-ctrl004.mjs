import * as fs from 'node:fs';
import {resolve,join,relative,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {validateSql} from '../ci/regressions/ctrl004-source-contract.mjs';
import {canonical} from '../ci/regressions/ctrl004-runtime-contract.mjs';
import {validateFixtureSource} from '../ci/regressions/ctrl004-fixture-source-checks.mjs';
const root=resolve(import.meta.dirname,'..'),prefix='docs/evidence/ctrl004-source-20260910';
const sha=b=>createHash('sha256').update(b).digest('hex'),read=p=>fs.readFileSync(join(root,p));
const list=d=>{const a=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='.git')continue;const p=join(d,e.name);if(e.isSymbolicLink())throw Error('source symlink forbidden');if(e.isDirectory())a.push(...list(p));else if(e.isFile())a.push(relative(root,p));}return a.sort();};
const runtimeRepairPath='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-sequence-recovery-20260913';
const runtimeBeforePath=runtimeRepairPath+'/before/db/tests/ctrl004_bootstrap_denials.sql';
const runtimeFailurePath=runtimeRepairPath+'/RUNTIME_FAILURE.json';
const runtimeFailureSha256='10753c910d1f12c08ffa18fde5c11d2b6ca1510936ffa341d5b932c52cf617c9';
const defaultAclRepairPath='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-default-acl-recovery-20260913';
const defaultAclBeforePath=defaultAclRepairPath+'/before/db/tests/ctrl004_bootstrap_denials.sql';
const defaultAclFailurePath=defaultAclRepairPath+'/RUNTIME_FAILURE.json';
const defaultAclFailureSha256='d9bf572c7c8a08fccfaa87a4f35528a96e945ed42e69d2743315fc188cac6edc';
const priorNamespaceMutation="[\"IF v_added->'defaclnamespace' IS DISTINCT FROM '0'::jsonb\",\"IF false\"]";
const oidTypedNamespaceMutation="[\"IF v_added->'defaclnamespace' IS DISTINCT FROM to_jsonb(0::oid)\",\"IF false\"]";
function restorePriorRegressionPrefix(bytes){
 const source=bytes.toString(),parts=source.split(oidTypedNamespaceMutation);
 if(parts.length!==2)throw Error('OID-typed namespace regression must occur exactly once');
 return Buffer.from(parts.join(priorNamespaceMutation));
}
export function validateRuntimeRepairEvidence(paths,failureBytes){
 const expected=[runtimeBeforePath,runtimeFailurePath].sort();
 if(canonical([...paths].sort())!==canonical(expected))throw Error('runtime repair evidence paths must be the exact closed two-file set');
 if(failureBytes.length!==620||sha(failureBytes)!==runtimeFailureSha256)throw Error('runtime failure evidence immutable identity');
 const failure=JSON.parse(failureBytes);
 if(failure.schema!=='VXA-CTRL004-RUNTIME-FAILURE/v1'||failure.status!=='RUNTIME_FAILED'||failure.task_state_claim!=='NONE'||failure.activation_commit!=='710da5c5d89fd8035d72971f093931266d15fabb'||failure.activation_tree!=='acea8711f50f6d1d9580df9067eea088a5fc1221'||failure.run_id!==34776395343||failure.run_attempt!==1||failure.job_id!==103775187631||failure.grant_comment!==5655395288||failure.phase!=='checksum-conflict'||failure.sqlstate!=='42809'||failure.error!=='relation coordinator_fence_tokens does not have a composite type'||failure.cleanup?.status!=='COMPLETE'||failure.cleanup?.containers_remaining!==0||failure.evidence?.files!==1746||failure.evidence?.manifest_bytes!==462551||failure.evidence?.manifest_sha256!=='2d58e1e6a9b6c72009eedb936cdbd2d4efc14da80f7de5d3940c3dc05a02353c')throw Error('runtime failure evidence fields');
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
export function validateSource(){
 if(process.versions.node!=='24.19.0')throw Error('exact Node24.19.0 required');
 const failures=[],check=(p,m)=>{if(!p)failures.push(m);};
 const bytes=read(prefix+'/PREDECESSOR_INVENTORY.json');check(sha(bytes)==='2211d79f4a4279f11ad14931ee046e529a5a8a546a5d881aaf2bd11121a0e239','predecessor inventory immutable identity');
 const predecessor=JSON.parse(bytes),history=JSON.parse(read(prefix+'/HISTORY_MANIFEST.json'));
 const names=list(root),known=new Set(predecessor.files.map(f=>f.path)),forward=new Set(predecessor.mutable_forward_paths);
 const repairPrefix='docs/evidence/ctrl004-fixture-recovery-20260912';
 const allowed=p=>known.has(p)||p.startsWith(prefix+'/')||p.startsWith(repairPrefix+'/')||/^db\/migrations\/004_build_control_action_authority\.sql$/.test(p)||/^db\/bootstrap\/bootstrap_ctrl004\.psql$/.test(p)||/^db\/tests\/(004_ctrl004|ctrl004_[a-z0-9_]+)\.sql$/.test(p)||/^scripts\/(validate-ctrl004|test-ctrl004-postgres)\.mjs$/.test(p)||/^ci\/regressions\/ctrl004-[a-z0-9-]+\.mjs$/.test(p)||p==='docs/tasks/CTRL-004.json'||(process.argv.includes('--allow-activated-workflow')&&p==='.github/workflows/ctrl004.yml');
 // Complete failed-activation closure, including every earlier repair/history byte.
 const repairBaselineBytes=read(repairPrefix+'/BASELINE_MANIFEST.json');
 check(sha(repairBaselineBytes)==='ed909cfc18874179a214ff4fc235cd0556fb793a860a6c7a4943ac0dcb8726bc'&&repairBaselineBytes.length===68104,'exact failed activation manifest identity');
 const repairBaseline=JSON.parse(repairBaselineBytes);
 const repairMutable=new Set(['db/tests/ctrl004_bootstrap_denials.sql','ci/regressions/ctrl004-tests.mjs','scripts/validate-ctrl004.mjs','.github/workflows/ctrl004.yml']);
 const baselineNames=new Set(repairBaseline.map(f=>f.path));
 check(repairBaseline.length===258,'exact failed activation inventory');
 for(const p of names)check(baselineNames.has(p)||p.startsWith(repairPrefix+'/')||p==='ci/regressions/ctrl004-fixture-source-checks.mjs','fixture recovery scope '+p);
 for(const f of repairBaseline){
  const p=repairMutable.has(f.path)?repairPrefix+'/before/'+f.path:f.path;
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
 const revision=repairPrefix+'/revision2',priorBytes=read(revision+'/BASELINE_MANIFEST.json');
 check(sha(priorBytes)==="dc604c64ebafc335a42f3b1cc6d4ba9ca950c665d30c4ead3a90f9fb9be493dc"&&priorBytes.length===70628,'exact first-specimen manifest identity');
 const prior=JSON.parse(priorBytes),priorNames=new Set(prior.map(f=>f.path));
 const revised=new Set(['db/tests/ctrl004_bootstrap_denials.sql','ci/regressions/ctrl004-fixture-source-checks.mjs','ci/regressions/ctrl004-tests.mjs','scripts/validate-ctrl004.mjs']);
 check(prior.length===267,'complete first-specimen inventory');
 for(const p of names)check(priorNames.has(p)||p.startsWith(revision+'/')||p.startsWith(focused+'/')||p.startsWith(boundary+'/')||p.startsWith(runtimeRepair+'/')||p.startsWith(defaultAclRepair+'/')||p==='.github/workflows/ctrl004.yml','revision2/focused/boundary/runtime-only added paths '+p);
 for(const f of prior){
  const p=f.path==='db/tests/ctrl004_bootstrap_denials.sql'?runtimeBefore:revised.has(f.path)?revision+'/before/'+f.path:f.path;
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
 for(const p of names)check(focusedNames.has(p)||p.startsWith(focused+'/')||p.startsWith(boundary+'/')||p.startsWith(runtimeRepair+'/')||p.startsWith(defaultAclRepair+'/')||p==='.github/workflows/ctrl004.yml','focused/boundary/runtime-only new path '+p);
 for(const f of focusedPrior){
  const p=f.path==='db/tests/ctrl004_bootstrap_denials.sql'?runtimeBefore:revised.has(f.path)?focused+'/before/'+f.path:f.path;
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
 check(names.length<=320,'fixture recovery source count ceiling');
 try{validateFixtureSource(read('db/tests/ctrl004_bootstrap_denials.sql').toString());}catch(e){failures.push(e.message);}
 for(const p of names)check(allowed(p),'out-of-scope source path '+p);
 for(const f of predecessor.files){const path=forward.has(f.path)?prefix+'/history/'+f.path:f.path;check(names.includes(path),'missing predecessor '+f.path);if(!names.includes(path))continue;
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
 check(!names.includes('.github/workflows/ctrl004.yml')||process.argv.includes('--allow-activated-workflow'),'runnable workflow in source candidate');
 try{validateSql(read('db/migrations/004_build_control_action_authority.sql').toString());}catch(e){failures.push(e.message);}
 const workflow=read(prefix+'/ctrl004-workflow.yml.txt').toString();check(workflow.includes('github.event.pull_request.number == 0')&&workflow.includes('contents: read')&&workflow.includes('issues: read')&&workflow.includes('pull-requests: read')&&!/workflow_dispatch|pull_request_target|schedule:|push:/.test(workflow),'inert workflow trigger/permissions');
 const matrix=JSON.parse(read(prefix+'/ACCEPTANCE_MATRIX.json'));check(matrix.compiled_before_implementation===true&&matrix.criteria.length===16&&matrix.criteria.every(x=>x.runtime_status==='NOT_YET_EXECUTED'),'frozen acceptance matrix');
 if(failures.length)throw Error(failures.join('\n'));
 return {status:'CTRL004_SOURCE_CHECKS_COMPLETE_AWAITING_AUDIT',immutable_predecessor_files:predecessor.files.length,source_files:names.length,sql_executed:false,task_state_claim:'NONE'};
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))console.log(JSON.stringify(validateSource()));
