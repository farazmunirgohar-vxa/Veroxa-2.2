import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {makeRuntimeFixture,save,sha,syntheticOutput} from './ctrl003-completion-phase-fixture.mjs';
import {SOURCE_ROOT,runtimeBindings,cleanupOperations,verifyOperations} from './ctrl003-completion-phase-contract.mjs';
import {verifyCaptureTree,verifyRuntimePhases,transportEvidence,decodeEvidence} from '../../scripts/test-ctrl003-r1-runtime.mjs';
const temp=()=>fs.mkdtempSync(join(tmpdir(),'ctrl003-phase-tests-'));
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function mutate(dir,paths,change,check){const before=new Map(paths.map(p=>[p,fs.readFileSync(join(dir,p))]));try{change();check();}finally{for(const [p,b]of before){fs.mkdirSync(dirname(join(dir,p)),{recursive:true});fs.writeFileSync(join(dir,p),b);}}}
function remove(dir,path,check){const folder=dirname(path),paths=['capture-inventory.json','runtime-phases.json',path,folder+'/stdout.bin',folder+'/stderr.bin'];mutate(dir,paths,()=>{fs.rmSync(join(dir,folder),{recursive:true});const i=json(join(dir,'capture-inventory.json'));i.captures=i.captures.filter(c=>c.path!==folder);save(join(dir,'capture-inventory.json'),i);const p=json(join(dir,'runtime-phases.json'));for(const x of p)x.capture_paths=x.capture_paths.filter(v=>v!==path);save(join(dir,'runtime-phases.json'),p);},check);}
function replace(dir,path,change,check){const folder=dirname(path),paths=['capture-inventory.json',path,folder+'/stdout.bin',folder+'/stderr.bin'];mutate(dir,paths,()=>{const m=json(join(dir,path));change(m,folder);save(join(dir,path),m);const i=json(join(dir,'capture-inventory.json'));Object.assign(i.captures.find(c=>c.path===folder),{command:m.command,args:m.args});save(join(dir,'capture-inventory.json'),i);},check);}
const reject=dir=>{verifyCaptureTree(dir);assert.throws(()=>verifyRuntimePhases(dir));};
test('complete runtime-shaped controls verify all phases and bounded readiness before and after relocation',()=>{
 for(const statuses of [[0],[2,1,0],Array(29).fill(2).concat(0)]){const f=makeRuntimeFixture({readinessStatuses:statuses});verifyCaptureTree(f.directory);assert.equal(verifyRuntimePhases(f.directory),true);const lines=[];transportEvidence(f.directory,l=>lines.push(l));const dest=temp();fs.rmSync(f.directory,{recursive:true});decodeEvidence(lines.join('\n'),dest);assert.equal(verifyRuntimePhases(dest),true);}
});
test('each required operation rejects omission even when its journal and phase entries are removed',()=>{
 const f=makeRuntimeFixture();for(const item of f.specs)remove(f.directory,item.path,()=>reject(f.directory));console.log('Required-operation omission cases:',f.specs.length);
});
test('every phase rejects self-consistent command, argument, working-directory and status substitution',()=>{
 const f=makeRuntimeFixture(),chosen=new Map(f.specs.map(v=>[v.phase,v]));for(const item of chosen.values())for(const field of ['command','args','cwd','exit_status','timeout_ms','kill_signal'])replace(f.directory,item.path,m=>{if(field==='command')m.command='substituted';if(field==='args')m.args=[...m.args,'--substituted'];if(field==='cwd')m.cwd='/wrong/source';if(field==='exit_status')m.exit_status=73;if(field==='timeout_ms')m.timeout_ms=900001;if(field==='kill_signal')m.kill_signal='SIGSTOP';},()=>reject(f.directory));
});
test('every phase rejects reordered operations despite reordered journal entries',()=>{
 const f=makeRuntimeFixture();for(const target of json(join(f.directory,'runtime-phases.json'))){if(target.capture_paths.length<2)continue;mutate(f.directory,['runtime-phases.json','capture-inventory.json'],()=>{const phases=json(join(f.directory,'runtime-phases.json')),p=phases.find(x=>x.name===target.name);[p.capture_paths[0],p.capture_paths[1]]=[p.capture_paths[1],p.capture_paths[0]];save(join(f.directory,'runtime-phases.json'),phases);const i=json(join(f.directory,'capture-inventory.json')),a=i.captures.findIndex(x=>x.path===dirname(p.capture_paths[0])),b=i.captures.findIndex(x=>x.path===dirname(p.capture_paths[1]));[i.captures[a],i.captures[b]]=[i.captures[b],i.captures[a]];save(join(f.directory,'capture-inventory.json'),i);},()=>reject(f.directory));}
});
test('every output predicate rejects altered semantic output with matching byte counts and hashes',()=>{
 const f=makeRuntimeFixture(),chosen=new Map(f.specs.map(v=>[v.spec.output,v]));for(const item of chosen.values())replace(f.directory,item.path,(m,folder)=>{for(const stream of ['stdout','stderr']){const b=Buffer.from('SUBSTITUTED OUTPUT\n');fs.writeFileSync(join(f.directory,folder,stream+'.bin'),b);m[stream+'_bytes']=b.length;m[stream+'_sha256']=sha(b);}},()=>reject(f.directory));
});
test('image, patch, validator, server, cleanup and SQL omissions remain rejected after lossless fresh decode',()=>{
 const f=makeRuntimeFixture(),selected=f.specs.filter(v=>v.spec.args[0]==='pull'||v.spec.args[0]==='apply'||v.spec.args[0]==='scripts/validate-ctrl003.mjs'||v.phase.endsWith('-start')&&v.spec.output==='server-version'||v.phase.endsWith('-cleanup')&&v.spec.args[0]==='rm'||v.phase.includes('/test-')&&v.spec.output==='marker'&&v.spec.value.endsWith('-sql-tests-ok'));
 for(const item of selected)remove(f.directory,item.path,()=>{const lines=[];transportEvidence(f.directory,l=>lines.push(l));assert.throws(()=>decodeEvidence(lines.join('\n'),temp()));});assert.ok(selected.length>=10);
});
test('readiness, deadline, race outcome and successful-cleanup branches fail closed',()=>{
 for(const statuses of [[],[1],[0,0],[3,0],Array(30).fill(1).concat(0)]){const f=makeRuntimeFixture({readinessStatuses:statuses});assert.throws(()=>verifyRuntimePhases(f.directory));}
 const f=makeRuntimeFixture();mutate(f.directory,['identity.json'],()=>{const v=json(join(f.directory,'identity.json'));v.work_deadline_epoch_ms=Date.parse('2026-09-09T23:45:00Z');save(join(f.directory,'identity.json'),v);},()=>assert.throws(()=>verifyRuntimePhases(f.directory)));
 const last=f.specs.find(v=>v.spec.output==='race'&&json(join(f.directory,v.path)).exit_status===3);replace(f.directory,last.path,(m,folder)=>{m.exit_status=0;const out=Buffer.from(last.spec.value.marker+'\n');fs.writeFileSync(join(f.directory,folder,'stdout.bin'),out);m.stdout_bytes=out.length;m.stdout_sha256=sha(out);},()=>reject(f.directory));
 const inspection=f.specs.find(v=>v.phase==='original-cleanup');replace(f.directory,inspection.path,(m,folder)=>{fs.writeFileSync(join(f.directory,folder,'stdout.bin'),'');m.stdout_bytes=0;m.stdout_sha256=sha('');},()=>reject(f.directory));
});
test('failed-creation cleanup has an explicit bounded absence-only contract that cannot substitute for successful cleanup',()=>{
 const f=makeRuntimeFixture(),b=runtimeBindings(f.identity),spec=cleanupOperations(null,b,{created:false,name:'ctrl003-123456789-original'}),records=spec.map((e,i)=>({...e,started_at:new Date(1000+i*2).toISOString(),finished_at:new Date(1001+i*2).toISOString(),exit_status:0,timeout_ms:e.timeoutMaximum,kill_signal:e.killSignal,capture_complete:true,signal:null,error:null,capture_error:null}));assert.equal(verifyOperations(spec,records,()=>''),true);assert.throws(()=>verifyOperations(cleanupOperations('1'.repeat(64),b),records,()=>''));
});
test('source-derived complete-segment normalization is idempotent and collides across repeated-dot aliases',()=>{
 const source=fs.readFileSync(join(SOURCE_ROOT,'db/migrations/003_build_control_coordinator_safety.sql'),'utf8');assert.ok(source.includes("WHERE part NOT IN ('', '.') ORDER BY ordinal"));assert.ok(!source.includes("regexp_replace(normalized, '/\\./', '/', 'g')"));
 const normalize=value=>{const [space,path,...rest]=value.trim().toLowerCase().replaceAll('\\\\','/').split(':');assert.equal(rest.length,0);const parts=path.split('/').filter(v=>v!==''&&v!=='.');assert.ok(!parts.includes('..'));return space+':'+parts.join('/');};
 for(const alias of ['file:synthetic/././././bravo','file:./synthetic//././bravo/./','FILE:synthetic/bravo/']){const one=normalize(alias);assert.equal(one,'file:synthetic/bravo');assert.equal(normalize(one),one);assert.equal(new Set([one,normalize('file:synthetic/bravo')]).size,1);assert.ok(normalize('file:synthetic/bravo/child').startsWith(one+'/'));}
});
test('actual immutable and repaired runners match all closed subprocess arguments under synthetic responses',()=>{
 const f=makeRuntimeFixture(),original=fs.mkdtempSync(join(tmpdir(),'ctrl003-original-contract-')),archive=join(original,'source.tar');
 for(const [command,args]of [['git',['archive','d3b85935878bb884185bc01234ed92aeaf8f9621','-o',archive]],['tar',['-xf',archive,'-C',original]],['git',['apply',join(SOURCE_ROOT,'ci/regressions/ctrl003-r1-original.patch')]]]){const result=spawnSync(command,args,{cwd:command==='git'&&args[0]==='apply'?original:SOURCE_ROOT,encoding:'utf8'});assert.equal(result.status,0,result.stderr);}
 for(const generation of ['original','repaired'])for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs']){
  const directory=temp(),config={phase:generation+'/'+script,identity:{...f.identity,source_root:SOURCE_ROOT,original_root:original},containers:{original:'1'.repeat(64),repaired:'2'.repeat(64)},capture_dir:join(directory,'captures'),output:join(directory,'mocked-calls.json')},path=join(directory,'config.json');save(path,config);
  const result=spawnSync(process.execPath,[join(SOURCE_ROOT,'ci/regressions/ctrl003-completion-runner-fixture.mjs'),path],{cwd:generation==='original'?original:SOURCE_ROOT,env:{...process.env,CTRL003_CAPTURE_HOOK:'NO',CTRL003_OFFLINE_RUNNER_FIXTURE:'SYNTHETIC_ONLY'},encoding:'utf8',timeout:15000});fs.writeFileSync(join(directory,'stdout.txt'),result.stdout??'');fs.writeFileSync(join(directory,'stderr.txt'),result.stderr??'');assert.equal(result.status,0,result.stderr);assert.ok(result.stdout.includes('MOCKED_RUNNER_CONTRACT_COMPLETE '+config.phase));assert.equal(json(config.output).sql_executed,false);
 }
});

test('declared parallel operation groups reject serialized evidence despite valid winner and loser outputs',()=>{
 const f=makeRuntimeFixture(),pair=f.specs.filter(v=>v.phase==='repaired/test-ctrl003-postgres.mjs'&&v.spec.group==='leader'),records=pair.map(v=>({...json(join(f.directory,v.path)),evidence_path:join(f.directory,v.path)}));
 records[1].started_at=records[0].finished_at;records[1].finished_at=new Date(Date.parse(records[1].started_at)+1).toISOString();
 assert.throws(()=>verifyOperations(pair.map(v=>v.spec),records,(m,stream)=>fs.readFileSync(join(dirname(m.evidence_path),stream+'.bin'),'utf8')),/parallel group/);
});

test('required identity, original counterexample and terminal records cannot disappear or contradict success',()=>{
 const f=makeRuntimeFixture();for(const path of ['identity.json','runtime-plan.json','runtime-phases.json','cleanup.json','original-r1.json','runtime-result.json'])mutate(f.directory,[path],()=>fs.unlinkSync(join(f.directory,path)),()=>{assert.throws(()=>verifyRuntimePhases(f.directory));const lines=[];transportEvidence(f.directory,l=>lines.push(l));assert.throws(()=>decodeEvidence(lines.join('\n'),temp()));});
 save(join(f.directory,'runtime-failure.json'),{status:'RUNTIME_FAILED',task_state_claim:'NONE'});assert.throws(()=>verifyRuntimePhases(f.directory),/failure/);
});

test('successful SQL evidence requires the authorized-reader proof marker after fresh decode',()=>{
 const f=makeRuntimeFixture(),item=f.specs.find(v=>v.spec.value==='ctrl003-sql-tests-ok');
 replace(f.directory,item.path,(m,folder)=>{const out=fs.readFileSync(join(f.directory,folder,'stdout.bin'),'utf8').replace('ctrl003-completion-view-roles-ok\n','');const bytes=Buffer.from(out);fs.writeFileSync(join(f.directory,folder,'stdout.bin'),bytes);m.stdout_bytes=bytes.length;m.stdout_sha256=sha(bytes);},()=>{reject(f.directory);const lines=[];transportEvidence(f.directory,l=>lines.push(l));assert.throws(()=>decodeEvidence(lines.join('\n'),temp()));});
});
