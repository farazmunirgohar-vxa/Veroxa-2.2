import * as fs from 'node:fs';
import {resolve,join,relative,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {validateSql} from '../ci/regressions/ctrl004-source-contract.mjs';
import {canonical} from '../ci/regressions/ctrl004-runtime-contract.mjs';
import {validateFixtureSource} from '../ci/regressions/ctrl004-fixture-source-checks.mjs';
const root=resolve(import.meta.dirname,'..'),prefix='docs/evidence/ctrl004-source-20260910';
const sha=b=>createHash('sha256').update(b).digest('hex'),read=p=>fs.readFileSync(join(root,p));
const list=d=>{const a=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='.git')continue;const p=join(d,e.name);if(e.isSymbolicLink())throw Error('source symlink forbidden');if(e.isDirectory())a.push(...list(p));else if(e.isFile())a.push(relative(root,p));}return a.sort();};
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
 const revision=repairPrefix+'/revision2',priorBytes=read(revision+'/BASELINE_MANIFEST.json');
 check(sha(priorBytes)==="dc604c64ebafc335a42f3b1cc6d4ba9ca950c665d30c4ead3a90f9fb9be493dc"&&priorBytes.length===70628,'exact first-specimen manifest identity');
 const prior=JSON.parse(priorBytes),priorNames=new Set(prior.map(f=>f.path));
 const revised=new Set(['ci/regressions/ctrl004-fixture-source-checks.mjs','ci/regressions/ctrl004-tests.mjs','scripts/validate-ctrl004.mjs']);
 check(prior.length===267,'complete first-specimen inventory');
 for(const p of names)check(priorNames.has(p)||p.startsWith(revision+'/'),'revision2-only added paths '+p);
 for(const f of prior){
  const p=revised.has(f.path)?revision+'/before/'+f.path:f.path;
  check(names.includes(p),'missing first-specimen byte '+p);if(!names.includes(p))continue;
  const b=read(p),mode=(fs.statSync(join(root,p)).mode&0o111)?'100755':'100644';
  check(b.length===f.bytes&&sha(b)===f.sha256&&mode===f.mode,'frozen first-specimen byte '+f.path);
  check(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`),b])).digest('hex')===f.git_blob_sha1,'first-specimen Git blob '+f.path);
 }
 const contractBytes=read(revision+'/STRUCTURAL_CONTRACT.json');
 check(sha(contractBytes)==="38fcf4e1af338c1eadde9f09a3dff711dd6f852cef015acab5bab4cada3ff8d9"&&contractBytes.length===83917,'readable finite structural contract identity');
 const priorTests=read(revision+'/before/ci/regressions/ctrl004-tests.mjs'),currentTests=read('ci/regressions/ctrl004-tests.mjs');
 check(currentTests.subarray(0,priorTests.length).equals(priorTests),'all previous37 regression source bytes retained as prefix');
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
