import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validateSql,ReferenceAuthority,request,ACTIONS} from './ctrl004-source-contract.mjs';
import {runBoundaryTests} from './ctrl004-boundary-tests.mjs';
const sql=fs.readFileSync(new URL('../../db/migrations/004_build_control_action_authority.sql',import.meta.url),'utf8');
test('closed SQL structure and protected source predicates',()=>assert.deepEqual(validateSql(sql),{functions:16,syntheticActions:3,sqlExecuted:false}));
test('each security-relevant SQL counterexample is detected',()=>{
 const mutations=[['hashtextextended(g.program_id,0)','hashtextextended(g.program_id,1)'],['hashtextextended(task_lock,0)','hashtextextended(task_lock,1)'],['r.oid=p.role_oid AND r.rolname=p.role_name','r.oid=p.role_oid'],['r.rolname=session_user','r.rolname=current_user'],['NOT r.rolsuper','true'],['RETURN old.response','RETURN NULL'],['EXISTS(SELECT FROM build_action.settlements WHERE request_id=old.request_id)','false'],["principal('attestor')","principal('issuer')"],['old.request IS DISTINCT FROM p','false'],['clock_timestamp()>=g.expires_at','clock_timestamp()>g.expires_at'],['p_from<=p_now AND p_now<p_expiry','p_from<=p_now AND p_now<=p_expiry'],['b.limit_units-b.reserved_units-b.consumed_units<r.units','false'],['g.coordinator IS DISTINCT FROM p->\'coordinator\'','false'],['c.gates<>','c.gates='],['old.receipt_sha256<>p_receipt','false'],['ENABLE ROW LEVEL SECURITY','DISABLE ROW LEVEL SECURITY']];
 for(const [from,to]of mutations){assert.ok(sql.includes(from));assert.throws(()=>validateSql(sql.replaceAll(from,to)),undefined,from);}
});
test('synthetic A-C controls reserve exact known cost',()=>{for(const[action,a]of Object.entries(ACTIONS)){const m=new ReferenceAuthority({budget:10});assert.equal(m.decide(request({action,class:a.actionClass,consent:a.consent?'C1':'NONE'})),'active');assert.equal(m.reserved,a.cost);}});
test('every adversarial input denial conserves synthetic state',()=>{
 const mutations=[{issuer:'forged'},{actor:'other'},{version:2},{scope:'fixture:wrong'},{class:'D'},{environment:'production'},{fixture:'bad'},{conditionVersion:2},{coordinator:'stale'},{action:'spend'},{action:'outreach'},{action:'momo-data'},{action:'restaurant-truth'},{action:'old-repository-import'},{action:'secret'},{action:'credentials'},{class:'E'}];
 for(const mutation of mutations){const m=new ReferenceAuthority(),before=m.snapshot();assert.notEqual(m.decide(request(mutation)),'active');assert.equal(m.snapshot(),before);}
});
test('revocation, database-time equality, condition and version invalidate read-only replay',()=>{
 for(const change of [m=>m.revoked=true,m=>m.version++,m=>m.gates=false,m=>m.conditionVersion++]){const m=new ReferenceAuthority();assert.equal(m.decide(request()),'active');change(m);const before=m.snapshot();assert.notEqual(m.decide(request()),'active');assert.equal(before,m.snapshot());}
 const m=new ReferenceAuthority();assert.equal(m.decide(request(),{now:20}),'expired');assert.equal(m.decide(request(),{now:9}),'condition_failed');assert.equal(m.snapshot(),new ReferenceAuthority().snapshot());
});
test('replay binds all request inputs and makes no duplicate reservation',()=>{const m=new ReferenceAuthority();assert.equal(m.decide(request()),'active');const before=m.snapshot();assert.equal(m.decide(request()),'active');assert.equal(before,m.snapshot());assert.equal(m.decide(request({fixture:'b'.repeat(64)})),'out_of_scope');assert.equal(before,m.snapshot());});
test('all two-caller arrival orders conserve budget and consent',()=>{for(const order of [[0,1],[1,0]]){const m=new ReferenceAuthority({budget:1});const outcomes=order.map(i=>m.decide(request({id:'R'+i})));assert.equal(outcomes.filter(x=>x==='active').length,1);assert.equal(m.reserved,1);const c=new ReferenceAuthority({budget:10});const cs=order.map(i=>c.decide(request({id:'R'+i,action:'synthetic.prepare',class:'B',consent:'C1'})));assert.equal(cs.filter(x=>x==='active').length,1);assert.equal(c.reserved,2);}});
test('cancellation releases budget without resurrecting consent; settlement replay is exact',()=>{const m=new ReferenceAuthority({budget:2}),p=request({action:'synthetic.prepare',class:'B',consent:'C1'});assert.equal(m.decide(p),'active');assert.equal(m.settle(p.id,'cancelled','receipt'),'settled');assert.equal(m.reserved,0);const before=m.snapshot();assert.equal(m.settle(p.id,'cancelled','receipt'),'settled');assert.equal(before,m.snapshot());assert.equal(m.settle(p.id,'consumed','receipt'),'out_of_scope');assert.equal(m.decide({...p,id:'R2'}),'condition_failed');assert.equal(before,m.snapshot());});
test('unknown and exhausted budgets fail closed',()=>{for(const budget of [0,undefined,NaN,Infinity]){const m=new ReferenceAuthority({budget:0});m.budget=budget;const before=m.snapshot();assert.equal(m.decide(request()),'budget_exceeded');assert.equal(m.snapshot(),before);}});
test('future runtime boundary adversarial suite is inert',()=>assert.ok(runBoundaryTests()>60));
test('a settled request cannot be presented as a currently active reservation',()=>{const m=new ReferenceAuthority(),p=request();assert.equal(m.decide(p),'active');assert.equal(m.settle(p.id,'cancelled','receipt'),'settled');const before=m.snapshot();assert.equal(m.decide(p),'condition_failed');assert.equal(m.snapshot(),before);});

import {expectedOperations,verifyRequiredOperations,operationCounts} from './ctrl004-operations.mjs';
import {PHASES,SQL_PHASES,IMAGE} from './ctrl004-runtime-contract.mjs';
test('new runtime operations reject omitted, altered, unsuccessful, and incomplete commands',()=>{
 const b={root:'/source',hashes:['a','b','c','d'].map(x=>x.repeat(64)),container:'a'.repeat(64),run_id:'1'};
 const output=(e,name)=>e.bootstrap_case?syntheticBootstrap(e.bootstrap_case).stdout:['install','noop'].includes(name)?syntheticBootstrap(name).stdout:e.output==='marker'?e.value+'\n':e.output==='text'?e.value+'\n':e.output==='fingerprint'?e.value+'f'.repeat(64)+'\n':e.output==='sql-error'?'':e.output==='positive-integer'?'1024\n':e.output==='backup-hash'?'f'.repeat(64)+'  '+e.value+'\n':'';
 for(const name of [...Object.keys(SQL_PHASES),'budget-race','consent-race','revocation-race','backup','restore','cleanup']){
  const expected=expectedOperations(name,b,[],()=>''),records=expected.map((e,i)=>({...e,started_at:new Date(1000+(e.group?0:i)*1000).toISOString(),finished_at:new Date(1500+(e.group?0:i)*1000).toISOString(),exit_status:e.status,capture_complete:true,signal:null,error:null,capture_error:null,timeout_ms:1000,kill_signal:e.killSignal,simulation:'SYNTHETIC',out:output(e,name),err:e.bootstrap_case?syntheticBootstrap(e.bootstrap_case).stderr:e.output==='sql-error'?e.value.join(' '):''}));
  const read=(m,s)=>s==='stdout'?m.out:m.err;
  assert.equal(verifyRequiredOperations(name,b,records,read),true,name);
  assert.throws(()=>verifyRequiredOperations(name,b,records.slice(1),read),undefined,name+' omission');
  for(const change of [m=>m.args=[...m.args,'--unexpected'],m=>m.exit_status=99,m=>m.capture_complete=false,m=>{m.out='forged success marker';m.err='forged error';}]){const copy=structuredClone(records);change(copy[0]);assert.throws(()=>verifyRequiredOperations(name,b,copy,read),undefined,name+' mutation');}
 }
 assert.deepEqual(operationCounts().predecessors,{'test-postgres.mjs':{node:1,psql:21,docker:8,total:30},'test-ctrl002-postgres.mjs':{node:1,psql:12,docker:0,total:13},'test-ctrl003-postgres.mjs':{node:1,psql:33,docker:9,total:43}});
 assert.equal(PHASES.length,operationCounts().phases);assert.equal(Object.keys(SQL_PHASES).length+6,operationCounts().new_psql);
});

import './ctrl004-time-tests.mjs';

import vm from 'node:vm';
import {join,dirname} from 'node:path';
import {parseCtrl004Fingerprint,sha} from './ctrl004-runtime-contract.mjs';
const fingerprintFixture=fs.readFileSync(new URL('../../docs/evidence/ctrl004-source-20260910/runtime-fingerprint-repair-history/failed-fingerprint-stdout.bin',import.meta.url));
const fingerprintMarker='ctrl004-fingerprint:389f22baff3f6b387ea9aa966d7d0f2be675a5740a1fdb1fbb11dff0c4b8b2e9';
const fingerprintPhases=['fingerprint-before-noop','fingerprint-after-noop','fingerprint-before-backup','fingerprint-after-restore'];
// Execute the actual isolated consumer declarations, without entering either runtime adapter.
const runnerSource=fs.readFileSync(new URL('../../scripts/test-ctrl004-postgres.mjs',import.meta.url),'utf8');
const evidenceSource=fs.readFileSync(new URL('./ctrl004-evidence.mjs',import.meta.url),'utf8');
const runnerFingerprintDeclaration=runnerSource.split('\n').find(l=>l.startsWith(' const fingerprint='));
const evidenceFingerprintDeclaration=evidenceSource.split('\n').find(l=>l.startsWith(' const fp='));
const liveFingerprint=vm.runInNewContext(runnerFingerprintDeclaration+'\nfingerprint',{parseCtrl004Fingerprint});
function savedFingerprint(stdout,name){
 const phases=fingerprintPhases.map(name=>({name}));
 const fp=vm.runInNewContext(evidenceFingerprintDeclaration+'\nfp',{
  parseCtrl004Fingerprint,phases,phaseRecords:p=>{assert.ok(p);return [{command:'psql',path:'/fixture/'+p.name+'/metadata.json'}];},
  fs:{readFileSync:(path,encoding)=>{assert.equal(path,'/fixture/'+name+'/stdout.bin');assert.equal(encoding,'utf8');return stdout;}},join,dirname
 });
 return fp(name);
}
test('exact failed aligned stdout is accepted identically by all four operations and both consumers',()=>{
 assert.equal(fingerprintFixture.length,292);
 assert.equal(sha(fingerprintFixture),'c05b68db12e43d09f5219a31d8a77a7cf11c5ac15dbeff9eae9cbb9543253a2f');
 const before=Buffer.from(fingerprintFixture),stdout=fingerprintFixture.toString();
 const b={root:'/source',hashes:['a','b','c','d'].map(x=>x.repeat(64)),container:'a'.repeat(64),run_id:'1'};
 for(const name of fingerprintPhases){
  const expected=expectedOperations(name,b,[],()=>''),records=expected.map(e=>({...e,started_at:'2026-01-01T00:00:00.000Z',finished_at:'2026-01-01T00:00:00.001Z',exit_status:e.status,capture_complete:true,signal:null,error:null,capture_error:null,timeout_ms:1000,kill_signal:e.killSignal,simulation:'SYNTHETIC',out:stdout,err:''}));
  assert.equal(verifyRequiredOperations(name,b,records,(m,s)=>s==='stdout'?m.out:m.err),true);
  assert.equal(liveFingerprint({stdout}),fingerprintMarker,name);
  assert.equal(savedFingerprint(stdout,name),fingerprintMarker,name);
 }
 assert.deepEqual(fingerprintFixture,before);
});
test('fingerprint format permits only ASCII horizontal padding and LF/CRLF alignment',()=>{
 for(const stdout of [fingerprintMarker,fingerprintMarker+'\n',' '+fingerprintMarker+' \n','\t'+fingerprintMarker+'\t\r\n',fingerprintFixture.toString().replaceAll('\n','\r\n')]){
  assert.equal(parseCtrl004Fingerprint(stdout),fingerprintMarker);
  assert.equal(liveFingerprint({stdout}),fingerprintMarker);
  for(const name of fingerprintPhases)assert.equal(savedFingerprint(stdout,name),fingerprintMarker);
 }
});
test('all malformed marker-bearing lines deny even when accompanied by a valid marker',()=>{
 const p='ctrl004-fingerprint:',h='a'.repeat(64),m=p+h;
 const malformed=[p+'a'.repeat(63),p+'a'.repeat(65),p+'A'.repeat(64),p+'g'.repeat(64),p,p+'short','ctrl004-fingerprint'+h,'CTRL004-FINGERPRINT:'+h,'x'+m,m+'x','prefix '+m,m+' suffix',p+'a'.repeat(32)+'\n'+'a'.repeat(32),p+'a'.repeat(32)+'\r\n'+'a'.repeat(32),'\u00a0'+m,m+'\u00a0','\u2003'+m,m+'\u2003','\ufeff'+m,m+'\ufeff',m+'\v',m+'\f',m+'\r',m+'\u2028',m+'\u2029','\u2028'+m,'\u2029'+m,'\0'+m,m+'\0',m+m];
 const bad=[null,{},42,'','SET\n(0 rows)\n',m+'\n'+m,m+'\r\n\t'+p+'b'.repeat(64),...malformed,...malformed.flatMap(x=>[m+'\n'+x,x+'\n'+m])];
 for(const stdout of bad){
  assert.throws(()=>parseCtrl004Fingerprint(stdout),undefined,JSON.stringify(stdout));
  assert.throws(()=>liveFingerprint({stdout}),undefined,JSON.stringify(stdout));
  for(const name of fingerprintPhases)assert.throws(()=>savedFingerprint(stdout,name),undefined,name+' '+JSON.stringify(stdout));
 }
});
test('both consumers preserve exact no-op and backup/restore digest inequality',()=>{
 const other='ctrl004-fingerprint:'+'f'.repeat(64);
 for(const [before,after]of [[fingerprintPhases[0],fingerprintPhases[1]],[fingerprintPhases[2],fingerprintPhases[3]]]){
  assert.equal(savedFingerprint(' '+fingerprintMarker+'\n',before),savedFingerprint('\t'+fingerprintMarker+'\t\r\n',after));
  assert.notEqual(savedFingerprint(fingerprintMarker,before),savedFingerprint(other,after));
  assert.notEqual(liveFingerprint({stdout:fingerprintMarker}),liveFingerprint({stdout:other}));
 }
 assert.ok(runnerSource.includes("save('fingerprint-comparison-'+name+'.json'"));
 assert.ok(runnerSource.indexOf("save('fingerprint-comparison-'+name+'.json'")<runnerSource.indexOf("if(observedDigest!==expectedDigest||!comparison.equal)throw Error"));
 assert.ok(evidenceSource.includes('verifyFingerprintComparisonEvidence(directory,phases'));
 assert.ok(runnerSource.includes("['rev-list','--parents','-n','1','HEAD']"));
 assert.ok(runnerSource.includes("!==grant.head+' '+grant.activation_parent"));
 assert.ok(evidenceSource.includes("['git',['rev-list','--parents','-n','1','HEAD'],grant.head+' '+grant.activation_parent]"));
 assert.ok(!runnerSource.includes("['rev-parse','HEAD^']"));
});

test('every marker split position rejects alone and beside a valid marker in either order',()=>{
 const malformed='ctrl004-fingerprint:'+'a'.repeat(64),valid='ctrl004-fingerprint:'+'b'.repeat(64);
 let cases=0;
 for(let split=1;split<malformed.length;split++)for(const separator of ['\n','\r\n'])for(const padding of ['', ' ', '\t', ' \t']){
  const fragmented=malformed.slice(0,split)+padding+separator+padding+malformed.slice(split);
  for(const stdout of [fragmented,valid+'\n'+fragmented,fragmented+'\n'+valid]){
   assert.throws(()=>parseCtrl004Fingerprint(stdout),undefined,'parser split '+split);
   assert.throws(()=>liveFingerprint({stdout}),undefined,'runner split '+split);
   for(const phase of fingerprintPhases)assert.throws(()=>savedFingerprint(stdout,phase),undefined,phase+' split '+split);
   cases++;
  }
 }
 assert.equal(cases,1992);
});
test('multiple and non-ASCII whitespace fragments cannot hide a second marker name',()=>{
 const name='ctrl004-fingerprint',digest=':'+'a'.repeat(64),valid='ctrl004-fingerprint:'+'b'.repeat(64);
 for(const gap of ['\n','\r\n',' \n\t','\n\n','\r\n \t\r\n','\u00a0\n\u2003','\u2028','\u2029','\t','\v','\f','\ufeff']){
  for(const fragment of [name.split('').join(gap)+digest,'prefix '+name.split('').join(gap)+digest,name.toUpperCase().split('').join(gap)+digest]){
   for(const stdout of [fragment,valid+'\n'+fragment,fragment+'\n'+valid]){
    assert.throws(()=>parseCtrl004Fingerprint(stdout));
    assert.throws(()=>liveFingerprint({stdout}));
    for(const phase of fingerprintPhases)assert.throws(()=>savedFingerprint(stdout,phase));
   }
  }
 }
});

// Independent expected status/identity table: these are SYNTHETIC observations,
// not psql execution and not expectations copied from expectedOperations().
import {BOOTSTRAP_DENIALS,DENIAL_CASES,DENIAL_DATABASE,DENIAL_FIXTURE,denialVariables,verifyBootstrapCapture} from './ctrl004-source-contract.mjs';
import {verifyBootstrapResult,runBootstrapDenialSuite,validateAuthorityReserve,readReservedAuthority,saveAndEnforceFingerprintComparison} from '../../scripts/test-ctrl004-postgres.mjs';
import {verifyBootstrapOperation} from './ctrl004-operations.mjs';
import {verifyBootstrapEvidence} from './ctrl004-evidence.mjs';
const denialOracle=[['missing-checksum-001','V4001',false],['missing-checksum-002','V4002',false],['missing-checksum-003','V4003',false],['missing-checksum-004','V4004',false],['wrong-checksum-001','V4005',true],['missing-predecessor-001','V4006',true],['wrong-checksum-002','V4007',true],['missing-predecessor-002','V4008',true],['wrong-checksum-003','V4009',true],['missing-predecessor-003','V4010',true],['wrong-checksum-004','V4011',true]];
function syntheticBootstrap(id){
 const row=denialOracle.find(x=>x[0]===id),base={simulation:'SYNTHETIC',captureComplete:true,signal:null,error:null};
 if(row)return {...base,status:3,stdout:row[2]?'BEGIN\n'+(id.startsWith('wrong-checksum-')?'checksum conflict':'missing exact predecessor')+'\nROLLBACK\n':'missing CTRL'+id.slice(-3)+' checksum\n',stderr:`psql:/source/db/bootstrap/bootstrap_ctrl004.psql:66: ERROR:  ${row[1]}: CTRL004_DENIED ${id}\nCONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE\nLOCATION:  exec_stmt_raise, pl_exec.c:3905\n`};
 assert.ok(['install','noop','positive-noop'].includes(id));
 return {...base,status:0,stdout:`BEGIN\n${id==='install'?'ctrl004-install-applied':'ctrl004-matching-checksum-noop'}\nctrl004-catalog-readback-ok\nCOMMIT\nctrl004-bootstrap-ok\n`,stderr:''};
}
const bootstrapConsumers=[['runner',verifyBootstrapResult],['operations',verifyBootstrapOperation],['evidence',verifyBootstrapEvidence]];
test('all eleven original guards use documented distinct nonzero SQL errors with rollback preserved',()=>{
 const source=fs.readFileSync(new URL('../../db/bootstrap/bootstrap_ctrl004.psql',import.meta.url),'utf8');
 const old=fs.readFileSync(new URL('../../docs/evidence/ctrl004-source-20260910/psql-exit-repair-history/before/db/bootstrap/bootstrap_ctrl004.psql',import.meta.url),'utf8');
 assert.equal((old.match(/\\quit [345]/g)??[]).length,11);assert.equal((source.match(/\\quit/g)??[]).length,0);
 let i=0;const exact=old.replace(/\\quit [345]/g,()=>{const [id,state]=denialOracle[i++];return `DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='${state}', MESSAGE='CTRL004_DENIED ${id}'; END $$;`;}).replace("'db/migrations/004_build_control_action_authority.sql');", "'db/migrations/004_build_control_action_authority.sql');\n  \\echo 'ctrl004-install-applied'");
 assert.equal(source,exact,'all unaffected guard conditions, queries, lock, rollback and install bytes remain exact');
 assert.deepEqual(BOOTSTRAP_DENIALS.map(x=>[x.id,x.sqlstate,x.rollback]),denialOracle);
});
test('all three bootstrap consumers reject observed exit zero and finite adversarial diagnostics for every guard',()=>{
 const base=new URL('../../docs/evidence/ctrl004-source-20260910/psql-exit-repair-history/failed-runtime/commands/boundary-ReN25G/',import.meta.url),meta=JSON.parse(fs.readFileSync(new URL('metadata.json',base)));
 const observed={provenance:'OBSERVED_FAILED_RUNTIME_34646398655',status:meta.exit_status,captureComplete:meta.capture_complete,signal:meta.signal,error:meta.error,stdout:fs.readFileSync(new URL('stdout.bin',base),'utf8'),stderr:fs.readFileSync(new URL('stderr.bin',base),'utf8')};
 assert.equal(observed.status,0);assert.equal(Buffer.byteLength(observed.stdout),95);assert.equal(Buffer.byteLength(observed.stderr),128);
 assert.equal(sha(observed.stdout),'a3cb47f9f8a4b577a6b8cdc2c4ef2da9bc4fbd1d1019a8d27e91e7f9e0eaa0fb');assert.equal(sha(observed.stderr),'01d07ccefdf0011c26c2a77ddc4cf135e13e4d7c56a7b9ea9209fd17dd512173');
 let checks=0;
 for(const [id]of denialOracle)for(const [name,consume]of bootstrapConsumers){
  const good=syntheticBootstrap(id);assert.equal(consume(good,id),true,name+' '+id);assert.throws(()=>consume(observed,id));
  const bad=[null,{},...[-1,0,1,2,4,5,null].map(status=>({...good,status})),{...good,captureComplete:false},{...good,signal:'SIGKILL'},{...good,error:{code:'ETIMEDOUT'}},{...good,stdout:null},{...good,stdout:''},{...good,stdout:good.stdout+'\0\n'},{...good,stderr:null},{...good,stderr:''},{...good,stderr:'ERROR: unrelated failure\n'},{...good,stderr:good.stderr.replace(/V40[0-9]{2}/,'P0001')},{...good,stderr:good.stderr.replace('CTRL004_DENIED','CTRL004_OTHER')},{...good,stderr:good.stderr.replace(id,id+'-suffix')},{...good,stderr:good.stderr+'extra\n'},{...good,stderr:'prefix\n'+good.stderr},{...good,stderr:good.stderr.replace('ERROR:','WARNING:')},{...good,stderr:good.stderr.replace('ERROR:  ','ERROR: ')},{...good,stderr:good.stderr.replace('bootstrap_ctrl004.psql','other.sql')},{...good,stderr:good.stderr+'\0'},{...good,stderr:good.stderr.replace(/\n/g,'\r')},{...good,stdout:good.stdout+'COMMIT\n'},{...good,stdout:good.stdout+'ctrl004-bootstrap-ok\n'},{...good,stdout:good.stdout+'ctrl004-install-applied\n'}];
  if(good.stdout)bad.push({...good,stdout:''},{...good,stdout:good.stdout+'ROLLBACK\n'});else bad.push({...good,stdout:'ROLLBACK\n'});
  for(let end=1;end<good.stderr.length;end++)bad.push({...good,stderr:good.stderr.slice(0,end)});
  for(const r of bad){assert.throws(()=>consume(r,id),undefined,name+' '+id+' malformed capture');checks++;}
 }
 console.log(JSON.stringify({status:'SYNTHETIC_BOOTSTRAP_ADVERSARIAL_CHECKS',checks,guards:11,consumers:3,sql_executed:false}));
});
test('install and both no-op contexts require complete positive evidence in all consumers',()=>{
 for(const id of ['install','noop','positive-noop'])for(const [name,consume]of bootstrapConsumers){const good=syntheticBootstrap(id);assert.equal(consume(good,id),true);for(const line of good.stdout.trim().split('\n'))if(line!=='BEGIN')assert.throws(()=>consume({...good,stdout:good.stdout.replace(line+'\n','')},id),undefined,name+' missing '+line);for(const r of [{...good,status:3},{...good,stderr:'warning\n'},{...good,stdout:good.stdout+'ROLLBACK\n'},{...good,stdout:good.stdout+'ctrl004-bootstrap-ok\n'},{...good,captureComplete:false}])assert.throws(()=>consume(r,id));}
});
function syntheticNativeSuite({corruptAfter=false,corruptRestore=false,failAt=-1}={}){
 const binding={root:'/source',hashes:['a','b','c','d'].map(x=>x.repeat(64)),container:'a'.repeat(64),run_id:'1'},records=[],summaries=[];let active='NONE',stateReads=0,clock=0;
 const vars=Object.fromEntries(binding.hashes.map((h,i)=>['ctrl00'+(i+1)+'_migration_sha256',h]));
 const sql=(name,v={},target='ctrl003_ci',user='postgres')=>['-X','--set','ON_ERROR_STOP=1','--dbname',`postgresql://${user}@127.0.0.1:5432/${target}`,...Object.entries(v).flatMap(([k,v])=>['--set',k+'='+v]),'--file',join('/source',name.endsWith('.psql')?'db/bootstrap':'db/tests',name)];
 const run=(command,args)=>{
  if(records.length===failAt)throw Error('SYNTHETIC protected boundary failure');
  let r={simulation:'SYNTHETIC',status:0,captureComplete:true,signal:null,error:null,stdout:'',stderr:''};
  if(command==='psql'){
   const v=Object.fromEntries(args.filter((x,i)=>args[i-1]==='--set'&&x!=='ON_ERROR_STOP=1').map(x=>x.split('='))),action=v.denial_action;
   if(action){if(action==='setup'){active=v.denial_case;stateReads=0;}if(action==='restore')active='NONE';
    if(['state','primary-state'].includes(action)){let hash=action==='primary-state'?'a':active.startsWith('missing-predecessor-')?'b':'c';if(corruptAfter&&active!=='NONE'&&stateReads++===1)hash='d';if(corruptRestore&&action==='state'&&active==='NONE'&&records.length>10)hash='e';r.stdout='ctrl004-denial-state:'+hash.repeat(64)+'\n';}
    else r.stdout='ctrl004-denial-'+action+'-ok\n';
   }else r=syntheticBootstrap(active);
  }
  const m={simulation:'SYNTHETIC',command,args,cwd:'/source',exit_status:r.status,capture_complete:r.captureComplete,signal:null,error:null,capture_error:null,started_at:new Date(1000+clock++*1000).toISOString(),finished_at:new Date(1500+(clock-1)*1000).toISOString(),timeout_ms:1000,kill_signal:'SIGKILL',out:r.stdout,err:r.stderr};records.push(m);return r;
 };
 const marker=(r,m)=>assert.ok(r.stdout.split('\n').includes(m));let error;
 try{runBootstrapDenialSuite({vars,sql,run,ok:run,marker,container:binding.container,save:(_,x)=>summaries.push(structuredClone(x))});}catch(e){error=e;}
 return {binding,records,summaries,error};
}
test('complete native suite matches independent operations and checks after-setup and restored state',()=>{
 const x=syntheticNativeSuite();assert.equal(x.error,undefined);assert.equal(x.records.length,91);assert.equal(x.records.filter(r=>r.command==='psql').length,89);assert.equal(x.records.filter(r=>r.command==='docker').length,2);
 assert.equal(verifyRequiredOperations('checksum-conflict',x.binding,x.records,(m,s)=>s==='stdout'?m.out:m.err),true);
 assert.deepEqual(x.summaries.at(-1).cases.map(c=>c.id),[...denialOracle.map(x=>x[0]),'positive-noop']);
 assert.equal(x.summaries.at(-1).status,'COMPLETE');
 for(const [i,id]of [...denialOracle.map(x=>x[0]),'positive-noop'].entries()){
  const start=4+i*7,row=x.records.slice(start,start+7);assert.equal(row.length,7);assert.deepEqual(row.map(m=>m.args.at(-1).split('/').at(-1)),[DENIAL_FIXTURE,DENIAL_FIXTURE,'bootstrap_ctrl004.psql',DENIAL_FIXTURE,DENIAL_FIXTURE,DENIAL_FIXTURE,DENIAL_FIXTURE]);
  assert.ok(row.every(m=>m.args.includes('postgresql://postgres@127.0.0.1:5432/'+DENIAL_DATABASE)));assert.equal(row[1].out,row[3].out);assert.equal(row[6].out,x.records[3].out);
  const spec=BOOTSTRAP_DENIALS.find(x=>x.id===id);if(spec?.kind==='missing-checksum')assert.ok(!row[2].args.some(a=>a.startsWith(spec.variable+'=')));if(spec?.kind==='wrong-checksum')assert.ok(row[2].args.includes(spec.variable+'='+'0'.repeat(64)));
 }
 for(const mode of [{corruptAfter:true},{corruptRestore:true},{failAt:6}]){const bad=syntheticNativeSuite(mode);assert.ok(bad.error);assert.notEqual(bad.summaries.at(-1).status,'COMPLETE');assert.ok(bad.records.length<91);}
 const changed=structuredClone(x.records);changed[7].args=changed[7].args.map(a=>a.includes('/ctrl004_ci_denials')?a.replace('/ctrl004_ci_denials','/ctrl003_ci'):a);assert.throws(()=>verifyRequiredOperations('checksum-conflict',x.binding,changed,(m,s)=>s==='stdout'?m.out:m.err));
});
test('thrown phase closes FAILED with authority and psql captures and permits reserved cleanup',async()=>{
 const declaration=runnerSource.split('\n').find(l=>l.startsWith(' const phase=')),paths=[],phases=[],saved=[];
 const phase=vm.runInNewContext(declaration+'\nphase',{files:()=>paths,evidence:'/evidence',relative:(_,p)=>p.slice(10),phases,save:(_,v)=>saved.push(JSON.parse(JSON.stringify(v))),Set,Date});
 await assert.rejects(phase('checksum-conflict',()=>{paths.push('/evidence/authority/metadata.json','/evidence/psql/metadata.json');throw Error('SYNTHETIC bad denial');}),/SYNTHETIC bad denial/);
 await phase('cleanup',()=>paths.push('/evidence/cleanup/metadata.json'));
 assert.equal(phases[0].status,'FAILED');assert.equal(phases[0].error,'SYNTHETIC bad denial');assert.ok(phases[0].finished_at);assert.deepEqual(Array.from(phases[0].capture_paths),['authority/metadata.json','psql/metadata.json']);assert.equal(phases[1].status,'COMPLETE');assert.deepEqual(Array.from(phases[1].capture_paths),['cleanup/metadata.json']);assert.equal(saved.at(-1)[0].status,'FAILED');
 assert.match(runnerSource,/finally\{\s*try\{if\(container\|\|containerName\)await phase\('cleanup'/);assert.match(runnerSource,/cleanupDisposable\(\{/);
});
test('expanded resource reserve derives complete inventory and applies to direct and preload authority paths',async()=>{
 const c=operationCounts();assert.equal(c.new_psql,22);assert.equal(c.denial_psql,89);assert.equal(c.denial_docker,2);assert.equal(c.new_psql_total,110);assert.equal(c.authority_batches_min,202);assert.equal(c.authority_batches_max,231);assert.equal(c.github_get_max,462);assert.equal(c.github_required_reserve,471);assert.ok(c.github_required_reserve<=2000);assert.equal(c.source_operation_addend,9);assert.equal(c.capture_addend_min,421);assert.equal(c.capture_addend_max,479);
 const receipt=(batch,kind,page,body)=>({simulation:'SYNTHETIC',batch_id:String(batch),kind,page,status:'COMPLETE',response_body:body,response_bytes:Buffer.byteLength(body),response_sha256:sha(body)}),batch=n=>[receipt(n,'pull',0,'{}'),receipt(n,'comments',1,'[]')];
 assert.equal(validateAuthorityReserve([],471).remaining_batches,231);assert.equal(validateAuthorityReserve(batch(1),471).batches,1);
 for(const cap of [0,1,470,2001,NaN])assert.throws(()=>validateAuthorityReserve([],cap));
 assert.throws(()=>validateAuthorityReserve([...batch(1),receipt(1,'comments',2,'[]')],471));assert.throws(()=>validateAuthorityReserve([receipt(1,'pull',0,'{}'),receipt(1,'comments',1,JSON.stringify(Array(100).fill({})))],471));assert.throws(()=>validateAuthorityReserve([{...batch(1)[0],status:'FAILED'},batch(1)[1]],471));
 const full=Array.from({length:231},(_,i)=>batch(i)).flat();assert.throws(()=>validateAuthorityReserve(full,471));assert.equal(validateAuthorityReserve(full,471,{allowCurrent:true}).remaining_batches,0);
 assert.match(runnerSource,/readReservedAuthority\(readLiveAuthority\)/);const preload=fs.readFileSync(new URL('./ctrl004-preload.mjs',import.meta.url),'utf8');assert.match(preload,/runner\.pathname,'--authority-read'/);
});

import {verifyFailureCaptureLinkage,verifyFingerprintComparisonEvidence} from './ctrl004-evidence.mjs';
test('failure transport, capture ownership and runtime completeness remain distinct',()=>{
 const paths=['commands/authority/metadata.json','commands/psql/metadata.json','commands/cleanup/metadata.json'];
 const modern=[{schema:'CTRL004_PHASE_CAPTURE/v2',name:'checksum-conflict',status:'FAILED',error:'SYNTHETIC assertion failure',finished_at:'2026-01-01T00:00:00.001Z',capture_paths:paths.slice(0,2)},{schema:'CTRL004_PHASE_CAPTURE/v2',name:'cleanup',status:'COMPLETE',finished_at:'2026-01-01T00:00:00.002Z',capture_paths:paths.slice(2)}];
 assert.equal(verifyFailureCaptureLinkage(modern,paths).status,'COMPLETE');
 for(const mutation of [x=>x[0].capture_paths.pop(),x=>x[0].capture_paths.push(paths[2]),x=>x[0].status='STARTED',x=>delete x[0].error,x=>delete x[0].finished_at]){const copy=structuredClone(modern);mutation(copy);assert.throws(()=>verifyFailureCaptureLinkage(copy,paths));}
 assert.throws(()=>verifyFailureCaptureLinkage(modern,paths.slice(1)));
 const legacy=modern.map(x=>({...x}));delete legacy[0].schema;delete legacy[1].schema;legacy[0].status='STARTED';legacy[0].capture_paths=[];
 assert.equal(verifyFailureCaptureLinkage(legacy,paths).status,'INCOMPLETE_LEGACY');assert.deepEqual(verifyFailureCaptureLinkage(legacy,paths).unclaimed,paths.slice(0,2));
});

import {fixture as authorityFixture} from './ctrl004-boundary-tests.mjs';
import {readLiveAuthority} from './ctrl004-authority-adapter.mjs';
import {canonical} from './ctrl004-runtime-contract.mjs';
test('actual shared authority entry rejects pagination and byte growth with full mocked receipts',async()=>{
 const f=authorityFixture(),originalFetch=globalThis.fetch,originalNow=Date.now,root=fs.mkdtempSync(join(process.env.CTRL004_TIME_TEST_EVIDENCE_DIR,'ctrl004-reserve-'));Date.now=()=>f.now;
 const report=[];
 try{
  for(const mode of ['valid','insufficient-cap','pagination-growth','response-growth']){
   const dir=join(root,mode);fs.mkdirSync(dir);const eventPath=join(dir,'event.json');fs.writeFileSync(eventPath,canonical(f.event));const requests=[];
   const filler=i=>({id:100000+i,user:{id:0},body:'SYNTHETIC inert unrelated comment'});
   const pages=mode==='pagination-growth'?[[f.reviewComment,f.comment,...Array.from({length:98},(_,i)=>filler(i))],[]]:mode==='response-growth'?[[f.reviewComment,f.comment,{...filler(1),body:'SYNTHETIC '+ 'x'.repeat(8*1024*1024)}]]:[[f.reviewComment,f.comment]];
   globalThis.fetch=async(url,options)=>{requests.push(url);assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer SYNTHETIC-NONCREDENTIAL');const value=requests.length===1?f.event.pull_request:pages[requests.length-2];assert.notEqual(value,undefined);return new Response(canonical(value),{status:200});};
   const env={...f.env,GITHUB_TOKEN:'SYNTHETIC-NONCREDENTIAL',CTRL004_RUNTIME_EVIDENCE_DIR:dir,CTRL004_MAX_GITHUB_READS:mode==='insufficient-cap'?'470':'2000',GITHUB_EVENT_PATH:eventPath};let error,result;
   try{result=await readReservedAuthority(readLiveAuthority,env);}catch(e){error=e.message;}
   if(mode==='valid'){assert.equal(error,undefined);assert.equal(result.body_sha256,sha(f.comment.body));}else assert.match(error,mode==='insufficient-cap'?/closed GitHub read reserve/:mode==='pagination-growth'?/one short comment page/:/bounded transport reservation/);
   const captures=fs.existsSync(join(dir,'authority-reads'))?fs.readdirSync(join(dir,'authority-reads')).sort().map(p=>JSON.parse(fs.readFileSync(join(dir,'authority-reads',p)))):[];
   assert.equal(captures.length,mode==='insufficient-cap'?0:mode==='pagination-growth'?3:2);assert.equal(requests.length,captures.length);for(const c of captures){if(mode==='response-growth'&&c===captures.at(-1)){assert.equal(c.status,'FAILED');assert.ok(c.response_bytes>AUTHORITY_TRANSPORT_LIMITS.response_bytes);assert.equal(c.response_body_path,undefined);continue;}const body=readAuthorityResponseBody(c,{root:dir});assert.equal(c.status,'COMPLETE');assert.equal(sha(body),c.response_sha256);assert.equal(Buffer.byteLength(body),c.response_bytes);}
   report.push({simulation:'SYNTHETIC',mode,error:error??null,requests,captures,network_calls:0,sql_executed:false});
  }
 }finally{globalThis.fetch=originalFetch;Date.now=originalNow;}
 fs.writeFileSync(join(root,'results.json'),canonical(report));console.log(canonical({status:'SYNTHETIC_SHARED_AUTHORITY_RESERVE_CHECKS',cases:report.length,evidence_root:root,network_calls:0,sql_executed:false}));
});

test('native fixture has closed cases, isolated writes, complete state and explicit release probes',()=>{
 const fixture=fs.readFileSync(new URL('../../db/tests/ctrl004_bootstrap_denials.sql',import.meta.url),'utf8');
 for(const id of DENIAL_CASES)assert.ok(fixture.includes("'"+id+"'"),id);
 assert.deepEqual(fixtureFindings(fixture),[],'finite guarded target, grammar hazards and complete state-source checks');
 assert.match(fixture,/a IN\('setup','restore'\) AND c='NONE'/);assert.match(fixture,/a NOT IN\('init','setup','state','release','restore','absent','primary-state'\)/);
 assert.ok(fixture.indexOf('denial fixture target containment')<fixture.indexOf('CREATE SCHEMA ctrl004_denial_fixture'));
 for(const required of ['prior denial case was not restored','setup baseline migration mismatch','GET DIAGNOSTICS affected=ROW_COUNT','restored migration mismatch','pg_try_advisory_xact_lock','pg_prepared_xacts','backend_type=\'client backend\'','denial clone containment incomplete','pg_attribute','pg_default_acl','pg_constraint','pg_index','pg_policy','pg_trigger','pg_roles','pg_auth_members',"c.relkind IN('r','p','S')"] )assert.ok(fixture.includes(required),required);
 assert.equal((fixture.match(/DISABLE TRIGGER USER/g)??[]).length,2);assert.equal((fixture.match(/ENABLE TRIGGER USER/g)??[]).length,2);
 assert.ok(fixture.indexOf('CREATE FUNCTION pg_temp.ctrl004_denial_state')<fixture.indexOf('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'));
 assert.doesNotMatch(fixture,/\\(?:i|ir|!|copy)\b|COPY[^;]*PROGRAM|CREATE (?:OR REPLACE )?FUNCTION (?!pg_temp\.)|DROP ROLE|CREATE ROLE|ALTER ROLE/);
});

import {tokens as fixtureTokens,syntaxFindings,fixtureFindings,validateFixtureSource} from './ctrl004-fixture-source-checks.mjs';
const fixtureSource=fs.readFileSync(new URL('../../db/tests/ctrl004_bootstrap_denials.sql',import.meta.url),'utf8');
const exactFailedFixture=fs.readFileSync(new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/before/db/tests/ctrl004_bootstrap_denials.sql',import.meta.url),'utf8');
test('fixture source oracle rejects the exact failed native input without claiming SQL execution',()=>{
 assert.equal(Buffer.byteLength(exactFailedFixture),9805);
 assert.equal(sha(exactFailedFixture),'ab5f7c554dd8b411e9b3366de0a33597e75b407854a5d779abc18a408f9b8812');
 const findings=fixtureFindings(exactFailedFixture);
 for(const f of ['BARE_CASE_IF','RECORD_ALIAS_COLLISION','CATALOG_pg_sequence',"PAYLOAD_'global_default_acls'"])assert.ok(findings.includes(f),f);
 assert.throws(()=>validateFixtureSource(exactFailedFixture));
 assert.deepEqual(validateFixtureSource(fixtureSource),{status:'FINITE_FIXTURE_SOURCE_CHECKS_COMPLETE',sql_executed:false,postgresql_grammar_proven:false});
});
test('CASE grammar checks distinguish nesting and lexical quoting from semicolon assignments',()=>{
 const mapping="CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END";
 for(const expr of [mapping,'CASE WHEN a=1 THEN true ELSE false END'])assert.ok(syntaxFindings(`BEGIN IF x<>${expr} THEN RAISE EXCEPTION 'bad'; END IF; END`).includes('BARE_CASE_IF'));
 for(const body of [`BEGIN IF x<>(${mapping}) THEN NULL; END IF; END`,`BEGIN IF (x<>${mapping}) THEN NULL; END IF; END`,`DECLARE target text; BEGIN target:=${mapping}; IF x<>target THEN NULL; END IF; END`,"BEGIN IF x='CASE THEN' THEN NULL; END IF; END","BEGIN IF x=$tag$CASE THEN$tag$ THEN NULL; END IF; END","BEGIN IF x /* CASE /* nested THEN */ THEN */ =1 THEN NULL; END IF; END","BEGIN IF x=1 -- CASE THEN\n THEN NULL; END IF; END"]){assert.ok(!syntaxFindings(body).includes('BARE_CASE_IF'),body);}
 assert.throws(()=>fixtureTokens("'unclosed"));assert.throws(()=>fixtureTokens('/* unclosed'));assert.throws(()=>fixtureTokens('$tag$unclosed'));
 assert.equal(fixtureTokens("SELECT 'it''s CASE',\"CASE\"; -- THEN").filter(t=>t.v==='case').length,0);
 assert.ok(syntaxFindings("BEGIN IF x=$tag$CASE THEN$tag$ OR CASE WHEN y THEN true ELSE false END THEN NULL; END IF; END").includes('BARE_CASE_IF'));
});
test('safe grouped and separately assigned closed target forms remain eligible',()=>{
 const old="current_database()<>(CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END)";
 const grouped=fixtureSource.replace(old,"(current_database()<>CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END)");
 assert.deepEqual(fixtureFindings(grouped),[]);
 const assigned=fixtureSource.replace("c text:=current_setting('ctrl004.denial_case');","c text:=current_setting('ctrl004.denial_case'); target text;").replace(' IF '+old," target:=CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END;\n IF current_database()<>target");
 assert.deepEqual(fixtureFindings(assigned),[]);
 assert.deepEqual(fixtureFindings(fixtureSource.replace('current_database()<>(',"current_database()<> /* CASE THEN inert comment */ (")),[]);
});
test('record aliases reject whole-row and field ambiguity but preserve explicit qualification',()=>{
 for(const select of ['to_jsonb(r)','r.oid','r.*'])assert.ok(syntaxFindings(`DECLARE r record; BEGIN SELECT ${select} FROM pg_roles r; END`).includes('RECORD_ALIAS_COLLISION'));
 for(const body of ['DECLARE v_relation record; BEGIN SELECT to_jsonb(role_row) FROM pg_roles role_row; END','<<blk>> DECLARE r record; BEGIN SELECT blk.r FROM pg_roles r; END','DECLARE r record; BEGIN SELECT role_row.oid FROM pg_roles role_row; END'])assert.deepEqual(syntaxFindings(body),[]);
 for(const policy of ['use_variable','use_column'])assert.ok(syntaxFindings(`#variable_conflict ${policy}\nDECLARE r record; BEGIN NULL; END`).includes('CONFLICT_POLICY_WEAKENED'));
});
test('fixture source guard mutations and added readonly-branch SQL are rejected',()=>{
 const mutations=[['current_database()<>(CASE','current_database()<>CASE'],["WHEN 'primary-state' THEN 'ctrl003_ci'","WHEN 'primary-state' THEN 'postgres'"],["IF a NOT IN('init','setup','state','release','restore','absent','primary-state')","IF false"],["IF c NOT IN('NONE'","IF c NOT IN('OTHER'"],["a NOT IN('setup','restore') AND c<>'NONE'","false"],["RAISE EXCEPTION 'denial fixture target containment'","NULL"],["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;","BEGIN;"],["SELECT 'ctrl004-denial-state:'||pg_temp.ctrl004_denial_state();","DELETE FROM build_control.schema_migrations; SELECT 'ctrl004-denial-state:'||pg_temp.ctrl004_denial_state();"]];
 for(const [from,to]of mutations){assert.ok(fixtureSource.includes(from),from);assert.throws(()=>validateFixtureSource(fixtureSource.replace(from,to)),undefined,from);}
 assert.throws(()=>validateFixtureSource('DELETE FROM build_control.schema_migrations;\n'+fixtureSource));
 assert.throws(()=>validateFixtureSource(fixtureSource.replace("SELECT :'denial_action'='init' AS do_init","SELECT :'denial_action'='state' AS do_init")));
 assert.throws(()=>validateFixtureSource(fixtureSource.replace(" IF session_user<>'postgres'"," RETURN;\n IF session_user<>'postgres'")));
});
test('catalog omissions cannot be hidden by comments or dead quoted markers',()=>{
 for(const name of ['pg_sequence','pg_default_acl','pg_depend','pg_shdepend','pg_type','pg_enum','pg_range','pg_rewrite','pg_inherits','pg_partitioned_table','pg_db_role_setting']){
  const changed=fixtureSource.replaceAll(name,'not_'+name)+`\n-- ${name}\nSELECT '${name}';\n`;
  assert.throws(()=>validateFixtureSource(changed),undefined,name);
 }
 for(const [from,to]of [["WHERE s.seqrelid=ANY(v_rel)","WHERE false"],["WHERE d.defaclnamespace=0;","WHERE d.defaclnamespace<>0;"],["RETURN payload;","RETURN '{}'::jsonb;"],["FROM %I.%I t","FROM %I.%I t WHERE false"]]){assert.ok(fixtureSource.includes(from));assert.throws(()=>validateFixtureSource(fixtureSource.replace(from,to)),undefined,from);}
 for(const from of ["OR EXISTS(SELECT FROM pg_operator o WHERE o.oprnamespace=ANY(v_ns))","THEN RAISE EXCEPTION 'unsupported protected logical catalog class'; END IF;"])assert.throws(()=>validateFixtureSource(fixtureSource.replace(from,'/* omitted */')));
});
test('fixed sensitivity witnesses reject marker-only, nonrollback, wrong delta and position changes',()=>{
 const mutations=[['CACHE 2;','CACHE 3;'],['GRANT SELECT ON TABLES TO PUBLIC;','GRANT INSERT ON TABLES TO PUBLIC;'],['ROLLBACK;','COMMIT;'],["'2'::jsonb);","'1'::jsonb);"],["IF v_mutated IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'sequence sensitivity unexpected logical delta'; END IF;",'NULL;'],["RAISE EXCEPTION 'sequence rollback full logical mismatch'",'NULL'],["RAISE EXCEPTION 'default ACL rollback full logical mismatch'",'NULL'],["IF v_added->'defaclnamespace' IS DISTINCT FROM to_jsonb(0::oid)","IF false"],["ALTER SEQUENCE build_control.coordinator_fence_tokens CACHE 2;","PERFORM nextval('build_control.coordinator_fence_tokens');"]];
 for(const [from,to]of mutations){assert.ok(fixtureSource.includes(from),from);assert.throws(()=>validateFixtureSource(fixtureSource.replace(from,to)),undefined,from);}
 const init=fixtureSource.split('\\if :do_init\n')[1].split('\\endif')[0];
 assert.equal((init.match(/^ROLLBACK;$/gm)??[]).length,2);
 for(const probe of ['sequence','default-acl'])for(const stage of ['baseline','mutated','restored'])assert.ok(init.includes(`ctrl004-sensitivity-${probe}-${stage}:`));
 assert.equal((init.match(/pg_temp\.ctrl004_denial_payload\(\)/g)??[]).length,8,'every probe baseline/current/mutated/restored reads the shared complete payload');
});

import {AUTHORITY_TRANSPORT_LIMITS,validateAuthorityTransportReservation,validateTransportReservation,persistAuthorityResponseBody,readAuthorityResponseBody} from './ctrl004-evidence.mjs';
test('runtime007 exact UTF-8 authority responses and full call count fit the shared bounded partition',()=>{
 assert.match(runnerSource,/const transport=validateAuthorityTransportReservation\(receipts,\{root\}\)/);assert.match(evidenceSource,/authorityTransport=validateAuthorityTransportReservation\(receipts,\{root:directory\}\)/);assert.doesNotMatch(runnerSource,/65536|64 KiB transport reserve/);assert.doesNotMatch(evidenceSource,/Buffer\.byteLength\(canonical\(batch\)\)>65536/);
 const fixture=new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/runtime007-authority-transport-repair-20260914/authority-reads/',import.meta.url);
 const captured=['00001.json','00002.json'].map(p=>JSON.parse(fs.readFileSync(new URL(p,fixture))));
 assert.equal(Buffer.byteLength(canonical(captured)),82956);assert.equal(captured.reduce((n,r)=>n+r.response_bytes,0),75335);assert.ok(captured.every(r=>/[^\x00-\x7f]/.test(r.response_body)));assert.ok(captured[1].response_body.includes('\\"'));
 const actual=validateAuthorityTransportReservation(captured);assert.deepEqual(actual,{reads:2,response_bytes:75335,evidence_bytes:82953,remaining_evidence_bytes:AUTHORITY_TRANSPORT_LIMITS.authority_bytes-82953});
 assert.equal(validateAuthorityReserve(captured,471).transport.evidence_bytes,82953);
 const receipt=(batch,kind,page,body)=>({simulation:'SYNTHETIC',batch_id:'full-'+batch,kind,page,status:'COMPLETE',response_body:body,response_bytes:Buffer.byteLength(body),response_sha256:sha(body)});
 const remaining=Array.from({length:230},(_,i)=>[receipt(i,'pull',0,'{}'),receipt(i,'comments',1,'[]')]).flat(),full=[...captured,...remaining];
 const complete=validateAuthorityReserve(full,471,{allowCurrent:true});assert.equal(complete.batches,231);assert.equal(complete.reads,462);assert.equal(complete.remaining_batches,0);assert.ok(complete.transport.evidence_bytes<AUTHORITY_TRANSPORT_LIMITS.authority_bytes);
 const responseOverflow='x'.repeat(AUTHORITY_TRANSPORT_LIMITS.response_bytes+1),large=receipt('large','pull',0,responseOverflow);assert.throws(()=>validateAuthorityTransportReservation([large]),/response exceeds bounded/);
 const aggregateBody='x'.repeat(6*1024*1024),aggregate=[0,1,2].map(i=>receipt('aggregate-'+i,'pull',0,aggregateBody));assert.throws(()=>validateAuthorityTransportReservation(aggregate),/per-file transport reservation/);
});
test('expanded transport reservation admits exact partition limits and rejects each overflow',()=>{
 assert.equal(validateTransportReservation({source:8388608,authority:16777216,other:8388608}),true);
 for(const key of ['source','authority','other'])for(const value of [-1,NaN,Infinity,null,undefined])assert.throws(()=>validateTransportReservation({source:0,authority:0,other:0,[key]:value}));
 for(const [key,limit]of [['source',8388608],['authority',16777216],['other',8388608]])assert.throws(()=>validateTransportReservation({source:0,authority:0,other:0,[key]:limit+1}));
});
test('runtime012 exact 120-file 17055480-byte cumulative failure is preserved and deduplicated without widening the reservation',()=>{
 const failure=JSON.parse(fs.readFileSync(new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/runtime012-authority-budget-repair-20260914/RUNTIME012_TRANSPORT_FAILURE.json',import.meta.url)));
 assert.deepEqual(failure,{authority_evidence_bytes:17055480,authority_read_files:120,authority_reservation_bytes:16777216,excess_bytes:278264,job_id:104059438986,job_log_bytes:7687732,job_log_sha256:'71a9f9cc002c5bad09aaeeade70e0364a4c8ce43b0ebdbd7c1234620d5387efb',product_sql_defect_established:false,run_attempt:1,run_id:34868847888,schema:'CTRL004_RUNTIME012_TRANSPORT_FAILURE/v1',status:'CUMULATIVE_AUTHORITY_EVIDENCE_TRANSPORT_RESERVATION_EXCEEDED',task_state_claim:'NONE',transport_decoded_bytes:25680239,transport_decoded_files:1544,transport_manifest_sha256:'8d8ece341c59ab4d915168c5609172f347ae7bff21df3c461f0c0a5de649cfec'});
 const make=(i,pad)=>{const kind=i%2?'comments':'pull',body=kind==='comments'?JSON.stringify([{pad:'x'.repeat(pad)}]):JSON.stringify({pad:'x'.repeat(pad)});return {batch_id:'runtime012-'+String(Math.floor(i/2)).padStart(4,'0'),finished_at:'2026-09-14T16:30:00.000Z',http_status:200,kind,page:kind==='pull'?0:1,response_body:body,response_bytes:Buffer.byteLength(body),response_sha256:sha(body),started_at:'2026-09-14T16:29:59.000Z',status:'COMPLETE',url:'https://api.github.com/synthetic/'+i};};
 const receipts=Array.from({length:120},(_,i)=>make(i,141000));let current=receipts.reduce((n,r)=>n+Buffer.byteLength(canonical(r)),0),pad=141000+(failure.authority_evidence_bytes-current);receipts[119]=make(119,pad);current=receipts.reduce((n,r)=>n+Buffer.byteLength(canonical(r)),0);if(current!==failure.authority_evidence_bytes){pad+=failure.authority_evidence_bytes-current;receipts[119]=make(119,pad);current=receipts.reduce((n,r)=>n+Buffer.byteLength(canonical(r)),0);}
 assert.equal(current,failure.authority_evidence_bytes);assert.throws(()=>validateAuthorityTransportReservation(receipts),/bounded cumulative transport reservation/);
 const root=fs.mkdtempSync(join(process.env.CTRL004_TIME_TEST_EVIDENCE_DIR,'runtime012-transport-'));
 const compact=receipts.map(r=>{const response_body_path=persistAuthorityResponseBody(root,r.response_body),saved={...r,response_body_path};delete saved.response_body;return saved;});
 assert.equal(fs.readdirSync(join(root,'authority-bodies')).length,3);const repaired=validateAuthorityTransportReservation(compact,{root});assert.equal(repaired.reads,120);assert.ok(repaired.evidence_bytes<failure.authority_reservation_bytes);assert.equal(repaired.response_bytes,receipts.reduce((n,r)=>n+r.response_bytes,0));assert.equal(validateAuthorityReserve(compact,471,{allowCurrent:true,root}).transport.reads,120);
 for(let i=0;i<receipts.length;i++)assert.equal(readAuthorityResponseBody(compact[i],{root}),receipts[i].response_body);
});
test('content-addressed authority bodies fail closed on overflow, truncation, partial writes, unsafe references, duplicates and page disorder',()=>{
 const root=fs.mkdtempSync(join(process.env.CTRL004_TIME_TEST_EVIDENCE_DIR,'authority-body-negatives-')),body='[{"id":1}]',response_sha256=sha(body),base={batch_id:'b',finished_at:'2026-09-14T16:30:00.000Z',http_status:200,kind:'comments',page:1,response_bytes:Buffer.byteLength(body),response_sha256,started_at:'2026-09-14T16:29:59.000Z',status:'COMPLETE',url:'https://api.github.com/synthetic'};
 const response_body_path=persistAuthorityResponseBody(root,body);assert.equal(persistAuthorityResponseBody(root,body),response_body_path);assert.equal(fs.readdirSync(join(root,'authority-bodies')).length,1);
 const compact={...base,response_body_path};assert.equal(readAuthorityResponseBody(compact,{root}),body);
 assert.throws(()=>readAuthorityResponseBody({...compact,response_body:body},{root}),/ambiguous authority response body/);
 assert.throws(()=>persistAuthorityResponseBody(root,'x'.repeat(AUTHORITY_TRANSPORT_LIMITS.response_bytes+1)),/bounded transport/);
 assert.throws(()=>readAuthorityResponseBody({...compact,response_body_path:'../escape.json'},{root}),/missing authority response body reference/);
 const path=join(root,response_body_path),saved=fs.readFileSync(path);fs.truncateSync(path,saved.length-1);assert.throws(()=>readAuthorityResponseBody(compact,{root}),/identity mismatch/);fs.writeFileSync(path,saved);
 fs.writeFileSync(path,Buffer.alloc(AUTHORITY_TRANSPORT_LIMITS.response_bytes+1));assert.throws(()=>readAuthorityResponseBody(compact,{root}),/bounded transport/);fs.writeFileSync(path,saved);
 const pullBody='{}',pull={...base,kind:'pull',page:0,response_body:pullBody,response_bytes:2,response_sha256:sha(pullBody)};
 assert.throws(()=>validateAuthorityReserve([pull,{...base,response_body:body,page:2}],471),/one short comment page/);
 assert.throws(()=>validateAuthorityReserve([pull,{...base,response_body:body}, {...base,response_body:body}],471),/one short comment page/);
});

test('authority body raw identities reject replacement-decoding corruption in reads and persistence',()=>{
 const root=fs.mkdtempSync(join(process.env.CTRL004_TIME_TEST_EVIDENCE_DIR,'authority-raw-')),body='["\ufffd"]',reference=persistAuthorityResponseBody(root,body),path=join(root,reference),original=Buffer.from(body),receipt={status:'COMPLETE',response_body_path:reference,response_bytes:original.length,response_sha256:sha(original)};
 // Independent audit's exact counterexample: 7 valid bytes become 5 invalid bytes.
 for(const corrupt of [Buffer.from([0x5b,0x22,0xff,0x22,0x5d]),Buffer.from('["abc"]'),Buffer.concat([original,Buffer.from(' ')])]){
  fs.writeFileSync(path,corrupt);
  assert.throws(()=>readAuthorityResponseBody(receipt,{root}),/identity mismatch/);
  assert.throws(()=>validateAuthorityTransportReservation([receipt],{root}),/identity mismatch/);
  assert.throws(()=>persistAuthorityResponseBody(root,body),/existing authority response body identity mismatch/);
  assert.deepEqual(fs.readFileSync(path),corrupt,'failed deduplication never overwrites evidence');
 }
 fs.writeFileSync(path,original);
 assert.throws(()=>readAuthorityResponseBody({...receipt,response_bytes:original.length+1},{root}),/identity mismatch/);
 assert.equal(persistAuthorityResponseBody(root,body),reference);
 assert.equal(readAuthorityResponseBody(receipt,{root}),body);
});
test('authority body readers reject malformed UTF-8 even with matching raw size and hash',()=>{
 const root=fs.mkdtempSync(join(process.env.CTRL004_TIME_TEST_EVIDENCE_DIR,'authority-utf8-'));fs.mkdirSync(join(root,'authority-bodies'));
 const invalid=[['invalid leading byte',[0xff]],['lone continuation',[0x80]],['invalid continuation',[0xc2,0x20]],['overlong',[0xc0,0xaf]],['truncated',[0xe2,0x82]],['surrogate',[0xed,0xa0,0x80]],['out of Unicode range',[0xf4,0x90,0x80,0x80]]];
 for(const [label,sequence]of invalid){
  const raw=Buffer.from([0x5b,0x22,...sequence,0x22,0x5d]),response_sha256=sha(raw),response_body_path=`authority-bodies/${response_sha256}.json`,receipt={status:'COMPLETE',response_body_path,response_bytes:raw.length,response_sha256};fs.writeFileSync(join(root,response_body_path),raw);
  assert.throws(()=>readAuthorityResponseBody(receipt,{root}),/encoded data was not valid/,label);
  assert.throws(()=>validateAuthorityTransportReservation([receipt],{root}),/encoded data was not valid/,label);
 }
});
test('authority bodies preserve legitimate Unicode and BOM bytes through write read and deduplication',()=>{
 const root=fs.mkdtempSync(join(process.env.CTRL004_TIME_TEST_EVIDENCE_DIR,'authority-unicode-'));
 for(const body of ['', '[]', '["\ufffd"]', '["é اردو 中文 😀"]', '\ufeff[]', '\ufeff\ufeff["\ufeff"]']){
  const raw=Buffer.from(body),response_body_path=persistAuthorityResponseBody(root,body),receipt={status:'COMPLETE',response_body_path,response_bytes:raw.length,response_sha256:sha(raw)};
  assert.deepEqual(fs.readFileSync(join(root,response_body_path)),raw);
  assert.equal(readAuthorityResponseBody(receipt,{root}),body);
  assert.equal(persistAuthorityResponseBody(root,body),response_body_path);
  assert.equal(validateAuthorityTransportReservation([receipt],{root}).response_bytes,raw.length);
 }
 for(const body of ['\ud800','\udc00'])assert.throws(()=>persistAuthorityResponseBody(root,body),/not lossless UTF-8/);
});

// D3-04 strategy 2: retain all 37 earlier tests verbatim, then exercise actual
// statement ownership. Specimens are source text only; none is sent to SQL.
const structuralEvidence=process.env.CTRL004_TIME_TEST_EVIDENCE_DIR;
let structuralCaseNumber=0;
function structuralCase(description,source,accept=false){
 const findings=fixtureFindings(source),record={case_number:++structuralCaseNumber,description,expected_rejection:!accept,actual_rejection:findings.length>0,findings,source_sha256:sha(source),source_bytes:Buffer.byteLength(source),sql_executed:false};
 if(structuralEvidence){
  const directory=structuralEvidence+'/fixture-structure-v2';fs.mkdirSync(directory,{recursive:true});
  const name=String(structuralCaseNumber).padStart(4,'0');
  fs.writeFileSync(directory+'/'+name+'.sql.txt',source,{flag:'wx'});
  fs.writeFileSync(directory+'/'+name+'.json',JSON.stringify(record),{flag:'wx'});
 }
 assert.equal(findings.length===0,accept,description+' '+findings.join('; '));
}
test('independent eight executable-context false acceptances are now rejected as exact raw specimens',()=>{
 for(const id of ['A03','A04','A10','A11','A12','A13','A14','A15']){
  const text=fs.readFileSync(new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/revision2/counterexamples/'+id+'.sql.txt',import.meta.url),'utf8');
  structuralCase('independent exact '+id,text);
 }
});
test('ordered preguard structure rejects every extra executable statement and psql bypass',()=>{
 const boundary=fixtureSource.indexOf('DO $$\nDECLARE a text');
 for(const executable of ["DO $x$ BEGIN DELETE FROM build_control.schema_migrations; END $x$;", "DO $x$ BEGIN CREATE TABLE public.ctrl004_probe(n integer); END $x$;",'SELECT 1;',"SELECT 'DO $$ BEGIN RAISE EXCEPTION THEN END $$';",'BEGIN;','COMMIT;','\\set ON_ERROR_STOP off','\\unset ON_ERROR_STOP','\\set on_error_stop on','\\gexec']){
  for(const position of [0,boundary])structuralCase('extra preguard '+position+' '+executable,fixtureSource.slice(0,position)+executable+'\n'+fixtureSource.slice(position));
 }
 for(const from of ['\\set ON_ERROR_STOP on','\\set VERBOSITY verbose']){
  structuralCase('remove setting '+from,fixtureSource.replace(from,''));
  structuralCase('psql false around setting '+from,fixtureSource.replace(from,'\\if false\n'+from+'\n\\endif'));
 }
 for(const value of ['off','false','0',"'on'",':enabled'])structuralCase('unsupported error-stop '+value,fixtureSource.replace('\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP '+value));
 for(const name of ['on_error_stop','On_Error_Stop'])structuralCase('case-sensitive psql variable '+name,fixtureSource.replace('ON_ERROR_STOP',name));
 for(const command of ['SET','Set'])structuralCase('case-sensitive psql command '+command,fixtureSource.replace('\\set ON_ERROR_STOP','\\'+command+' ON_ERROR_STOP'));
 for(const condition of ['false','0',':do_state',':do_setup'])structuralCase('conditional whole guard '+condition,fixtureSource.replace('DO $$\nDECLARE a text',()=>'\\if '+condition+'\nDO $$\nDECLARE a text').replace("END $$;\nSELECT :'denial_action'",()=>"END $$;\n\\endif\nSELECT :'denial_action'"));
});
test('each mandatory containment and probe assertion has its real direct executable parent',()=>{
 const guard=fixtureSource.slice(fixtureSource.indexOf('DO $$\nDECLARE a text'),fixtureSource.indexOf("SELECT :'denial_action'"));
 const init=fixtureSource.split('\\if :do_init\n')[1].split('\\endif')[0];
 const assertions=[...guard.split('\n'),...init.split('\n')].filter(l=>/^ IF .* THEN RAISE EXCEPTION .* END IF;$/.test(l));
 assert.ok(assertions.length>=20);
 for(const line of assertions){
  for(const condition of ['false','NULL'])structuralCase('dead direct assertion '+condition+' '+line,fixtureSource.replace(line,' IF '+condition+' THEN\n'+line+'\n END IF;'));
  structuralCase('unconditional return before assertion '+line,fixtureSource.replace(line,' RETURN;\n'+line));
 }
});
test('complete payload queries and sole final return cannot move into dead or alternate contexts',()=>{
 const start=fixtureSource.indexOf('CREATE FUNCTION pg_temp.ctrl004_denial_payload'),end=fixtureSource.indexOf('CREATE FUNCTION pg_temp.ctrl004_denial_state');
 const body=fixtureSource.slice(start,end),queries=body.split('\n').filter(l=>/^ SELECT /.test(l));
 assert.ok(queries.length>=30);
 for(const line of queries.filter(l=>l.endsWith(';'))){
  structuralCase('dead catalog query '+line,fixtureSource.replace(line,' IF false THEN\n'+line+'\n END IF;'));
  structuralCase('return preceding catalog query '+line,fixtureSource.replace(line," RETURN '{}'::jsonb;\n"+line));
 }
 for(const value of ["'{}'::jsonb",'NULL','payload'])structuralCase('early payload return '+value,fixtureSource.slice(0,start)+body.replace('BEGIN\n','BEGIN\n RETURN '+value+';\n')+fixtureSource.slice(end));
 structuralCase('return moved ahead of absence rejection',fixtureSource.replace(" IF EXISTS(SELECT FROM pg_class c WHERE c.oid=ANY(v_rel)"," RETURN payload;\n IF EXISTS(SELECT FROM pg_class c WHERE c.oid=ANY(v_rel)"));
 structuralCase('snapshot selector routed to setup',fixtureSource.replace("IN('init','state','primary-state') AS do_snapshot","IN('setup','state','primary-state') AS do_snapshot"));
 structuralCase('snapshot branch disabled',fixtureSource.replace('\\if :do_snapshot','\\if false'));
 structuralCase('init branch disabled',fixtureSource.replace('\\if :do_init','\\if false'));
});
test('structural contract binds real rollback, witness order and exact query deltas',()=>{
 for(const probe of ['sequence','default-acl']){
  structuralCase('success before mutation '+probe,fixtureSource.replace("SELECT 'ctrl004-sensitivity-"+probe+"-ok';",'').replace("INSERT INTO pg_temp.ctrl004_sensitivity_baseline VALUES('"+probe+"'","SELECT 'ctrl004-sensitivity-"+probe+"-ok';\nINSERT INTO pg_temp.ctrl004_sensitivity_baseline VALUES('"+probe+"'"));
 }
 for(const change of [['ROLLBACK;','SELECT \'ROLLBACK;\';'],['v_mutated:=pg_temp.ctrl004_denial_payload();','v_mutated:=v_baseline;'],['RETURN payload;','RETURN payload; RETURN \'{}\'::jsonb;'],['WHERE s.seqrelid=ANY(v_rel)','WHERE s.seqrelid=ANY(v_rel) AND false'],['WHERE d.defaclnamespace=0;','WHERE d.defaclnamespace=0 AND false;']])structuralCase('complete statement altered '+change[0],fixtureSource.replace(...change));
 const marker="IF v_mutated IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'sequence sensitivity unexpected logical delta'; END IF;";
 structuralCase('assertion preserved only in quoted dynamic text',fixtureSource.replace(marker,"PERFORM '"+marker.replaceAll("'","''")+"';"));
 structuralCase('exception handler bypasses guard',fixtureSource.replace("END $$;\nSELECT :'denial_action'",()=>"EXCEPTION WHEN OTHERS THEN NULL; END $$;\nSELECT :'denial_action'"));
});
test('supported structural safe equivalents are not one exact replacement spelling',()=>{
 structuralCase('baseline',fixtureSource,true);
 structuralCase('CRLF whitespace',fixtureSource.replaceAll('\n','\r\n'),true);
 structuralCase('nested comments around outer SQL', '/* outer /* nested */ harmless */\n'+fixtureSource+'\n-- end',true);
 for(const value of ['on','ON','true','TRUE','1'])structuralCase('psql documented enabled spelling '+value,fixtureSource.replace('ON_ERROR_STOP on','ON_ERROR_STOP '+value),true);
 const guard=fixtureSource.slice(fixtureSource.indexOf('DO $$\nDECLARE a text'),fixtureSource.indexOf("SELECT :'denial_action'"));
 const grouped=guard.replace(/^ IF (.*) THEN RAISE EXCEPTION (.*)$/gm,' IF (($1)) THEN RAISE EXCEPTION $2');
 structuralCase('all complete containment predicates grouped',fixtureSource.replace(guard,()=>grouped),true);
 const target="current_database()<>(CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END)";
 for(const name of ['target','expected_target','closed_database']){
  const s=fixtureSource.replace("c text:=current_setting('ctrl004.denial_case');","c text:=current_setting('ctrl004.denial_case'); "+name+' text;').replace(' IF '+target,name+":=(CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END);\n IF (current_database()<>"+name+')');
  structuralCase('fresh immediate target assignment '+name,s,true);
 }
 function caseAndTags(text,level=0){
  let out='',offset=0,index=0;
  for(const t of fixtureTokens(text)){
   out+=text.slice(offset,t.start);let raw=t.raw;
   const line=text.slice(text.lastIndexOf('\n',t.start-1)+1,text.indexOf('\n',t.start)<0?text.length:text.indexOf('\n',t.start));
   if(t.kind==='dollar'){const tag='$level_'+level+'_'+index+++'$';raw=tag+caseAndTags(t.v,level+1)+tag;}
   else if(t.kind==='word'&&!line.includes('\\'))raw=t.raw.toUpperCase();
   out+=raw;offset=t.end;
  }
  return out+text.slice(offset);
 }
 structuralCase('SQL keyword/identifier case and independently renamed dollar delimiters',caseAndTags(fixtureSource),true);
});
test('psql raw arguments are not normalized as SQL comments or case-insensitive variable names',()=>{
 for(const suffix of [' -- on',' /* on */',' -- ignored\n',' `echo on`',' :enabled',' \\set ON_ERROR_STOP off'])structuralCase('raw psql suffix '+suffix,fixtureSource.replace('\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP on'+suffix));
 for(const gap of [' /* inert only in SQL */ ','\u00a0','\ufeff'])structuralCase('raw psql gap '+gap,fixtureSource.replace('ON_ERROR_STOP on','ON_ERROR_STOP'+gap+'on'));
 for(const gap of ['\u00a0','\ufeff'])structuralCase('non-ASCII executable SQL whitespace',fixtureSource.replace('SELECT set_config','SELECT'+gap+'set_config'));
 for(const suffix of [' -- :do_init',' /* :do_init */'])structuralCase('psql condition comment suffix '+suffix,fixtureSource.replace('\\if :do_init','\\if :do_init'+suffix));
});

// Focused reviewed lexical maintenance: all earlier 52,459 bytes are retained.
test('all six independently observed CR and interpolation false acceptances reject',()=>{
 for(const id of ['B01','B02','B03','B19','B20','B21'])structuralCase('focused exact audit '+id,fs.readFileSync(new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/focused-lexical-20260913/counterexamples/'+id+'.sql.txt',import.meta.url),'utf8'));
});
test('SQL line comments terminate on CR LF or CRLF and remain inert through EOF',()=>{
 for(const ending of ['\r','\n','\r\n']){
  const raw='-- comment'+ending+'SELECT 1;',ts=fixtureTokens(raw);
  assert.equal(ts[0].v,'select');assert.equal(ts[0].start,raw.indexOf('SELECT'));assert.equal(raw.slice(ts[0].start,ts[0].end),'SELECT');
  structuralCase('safe leading comment '+JSON.stringify(ending),'-- inert'+ending+fixtureSource,true);
  structuralCase('safe PL comment '+JSON.stringify(ending),fixtureSource.replace('BEGIN\n IF session_user','BEGIN\n -- inert'+ending+' IF session_user'),true);
  structuralCase('visible preguard SQL after comment '+JSON.stringify(ending),'-- comment'+ending+'CREATE TABLE public.visible_after_comment(n integer);\n'+fixtureSource);
  structuralCase('visible payload RETURN after comment '+JSON.stringify(ending),fixtureSource.replace('BEGIN\n SELECT array_agg(n.oid',"BEGIN\n -- comment"+ending+" RETURN '{}'::jsonb;\n SELECT array_agg(n.oid"));
  structuralCase('visible false guard after comment '+JSON.stringify(ending),fixtureSource.replace('BEGIN\n IF session_user','BEGIN\n -- comment'+ending+' IF false THEN\n IF session_user').replace("END $$;\nSELECT :'denial_action'",()=> '-- comment'+ending+" END IF;\nEND $$;\nSELECT :'denial_action'"));
 }
 for(const nonEnd of [' ','\t','\f','\v']){
  assert.deepEqual(fixtureTokens('-- still a comment'+nonEnd+'SELECT 1;'),[]);
  structuralCase('non-newline comment whitespace '+JSON.stringify(nonEnd),'-- still a comment'+nonEnd+'CREATE TABLE public.inert(n integer);\n'+fixtureSource,true);
 }
 assert.deepEqual(fixtureTokens('-- comment at EOF'),[]);
 structuralCase('trailing EOF comment',fixtureSource+'-- no final newline',true);
});
test('every required interpolation occurrence retains raw internal atom adjacency',()=>{
 const atoms=fixtureTokens(fixtureSource).filter(t=>t.v===':').map(t=>({start:t.start,raw:fixtureSource.slice(t.start).match(/^:(?:[A-Za-z_0-9]+|'[A-Za-z_0-9]+'|"[A-Za-z_0-9]+"|\{\?[A-Za-z_0-9]+\})/)?.[0]}));
 assert.ok(atoms.length>=15);assert.ok(atoms.every(a=>a.raw));
 for(const atom of atoms){
  const positions=atom.raw.startsWith(':{?')?[1,2,3,atom.raw.length-1]:atom.raw.startsWith(":'")||atom.raw.startsWith(':"')?[1,2,atom.raw.length-1]:[1,2];
  for(const position of positions)for(const gap of [' ','\t','\r','\n','/* gap */','-- gap\r']){
   const offset=atom.start+position,s=fixtureSource.slice(0,offset)+gap+fixtureSource.slice(offset);
   structuralCase('broken required atom '+atom.start+' '+position+' '+JSON.stringify(gap),s);
  }
 }
});
test('complete atoms permit supported outside whitespace without changing the reference',()=>{
 for(const gap of [' ','\t','  \t ']){
  structuralCase('outside meta atom whitespace '+JSON.stringify(gap),fixtureSource.replace('\\if :do_init','\\if'+gap+':do_init'+gap),true);
  structuralCase('outside existence atom whitespace '+JSON.stringify(gap),fixtureSource.replace('\\if :{?denial_action}','\\if'+gap+':{?denial_action}'+gap),true);
 }
 for(const gap of [' ','\t','\r','\n','/* outside atom */'])structuralCase('outside quoted SQL atom '+JSON.stringify(gap),fixtureSource.replace("set_config('ctrl004.denial_action',:'denial_action',false)","set_config('ctrl004.denial_action',"+gap+":'denial_action'"+gap+',false)'),true);
 for(const raw of [':value',":'value'",':"value"',':{?value}','x::text','x:=1'])assert.ok(fixtureTokens(raw).length);
 for(const raw of [':',': value',": 'value'",': "value"',': {?value}',':{ ?value}',':{? value}',':{?value }',":' value'",':"value "',':{?value',":'value",':"value'])assert.throws(()=>fixtureTokens(raw),undefined,raw);
});
test('quoted string identifier and dollar contents retain exact CR and colon bytes',()=>{
 for(const raw of ["'-- comment\r : split'",'"-- comment\r : split"','$body$-- comment\r : split$body$',"E'-- comment\\r : split'"]){
  const ts=fixtureTokens(raw),quoted=ts.find(t=>['string','identifier','dollar'].includes(t.kind));assert.ok(quoted);assert.equal(quoted.raw,raw.startsWith('E')?raw.slice(1):raw);
 }
 const raw="SELECT '-- comment\r : split', $body$-- comment\r : split$body$; -- EOF : broken";
 assert.equal(fixtureTokens(raw).filter(t=>t.v===':').length,0);
 for(const ending of ['\r','\n','\r\n'])assert.deepEqual(fixtureTokens('/* -- block'+ending+': broken */ SELECT 1;').map(t=>t.v),['select','1',';']);
});

// Terminal D3-04 command-boundary recovery. Every preceding byte is the
// frozen 49-test prefix; these cases exercise only the finite source oracle.
import {structuralModel} from './ctrl004-fixture-source-checks.mjs';
test('raw slash command names bind immediately after backslash for all five families',()=>{
 const examples=[['set','\\set ON_ERROR_STOP on'],['if','\\if :do_init'],['else','\\else'],['endif','\\endif'],['gset','\\gset']];
 const mutate=(verb,original,replacement)=>verb==='gset'?fixtureSource.replace('\\gset',()=>replacement):fixtureSource.replace(original,()=>replacement);
 for(const [verb,original] of examples){
  for(const gap of [' ','\t','\r','\f','\v','\n','\\'])structuralCase('leading raw command delimiter '+verb+' '+JSON.stringify(gap),mutate(verb,original,'\\'+gap+original.slice(1)));
  const tail=original.slice(verb.length+1);
  for(const suffix of ['/*joined*/',"'joined'",':joined']){const joined='\\'+verb+suffix+tail;structuralCase('joined raw command suffix '+verb+' '+joined,mutate(verb,original,joined));}
 }
 for(const raw of ['\\SET ON_ERROR_STOP on','\\If :do_init','\\ELSE','\\ENDIF','\\GSET'])structuralCase('case-sensitive raw command '+raw,fixtureSource.replace(/\\(?:set ON_ERROR_STOP on|if :do_init|else|endif|gset)/,()=>raw));
});
test('first arguments require scanner separators while declared delimiter controls remain exact',()=>{
 const conditions=[...new Set(fixtureSource.split('\n').filter(line=>/^\\if[ \t\r]+:/.test(line)))];
 assert.equal(conditions.length,9);
 for(const original of conditions){
  structuralCase('joined conditional '+original,fixtureSource.replace(original,()=>original.replace(/^\\if[ \t\r]+:/,'\\if:')));
  for(const separator of [' ','\t','\r','\f','\v',' \t\r\f\v '])structuralCase('safe conditional separator '+JSON.stringify(separator)+' '+original,fixtureSource.replace(original,()=>original.replace(/^\\if[ \t\r]+:/,'\\if'+separator+':')),true);
  structuralCase('LF ends conditional before argument '+original,fixtureSource.replace(original,()=>original.replace(/^\\if[ \t\r]+:/,'\\if\n:')));
  structuralCase('backslash ends conditional before argument '+original,fixtureSource.replace(original,()=>original.replace(/^\\if[ \t\r]+:/,'\\if\\:')));
 }
 for(const separator of [' ','\t','\r','\f','\v',' \t\r\f\v '])structuralCase('safe set separator '+JSON.stringify(separator),fixtureSource.replace('\\set ON_ERROR_STOP on',()=>`\\set${separator}ON_ERROR_STOP on`),true);
 structuralCase('set missing first-argument separator',fixtureSource.replace('\\set ON_ERROR_STOP on','\\setON_ERROR_STOP on'));
 structuralCase('set ends at LF before first argument',fixtureSource.replace('\\set ON_ERROR_STOP on','\\set\nON_ERROR_STOP on'));
 for(const [verb,original] of [['else','\\else'],['endif','\\endif'],['gset','\\gset']])for(const separator of [' ','\t','\r','\f','\v'])structuralCase('safe no-argument delimiter '+verb+' '+JSON.stringify(separator),fixtureSource.replace(original,()=>original+separator),true);
 structuralCase('EOF terminates exact endif command',fixtureSource.endsWith('\\endif\n')?fixtureSource.slice(0,-1):fixtureSource,true);
 assert.deepEqual(structuralModel('\\set ON_ERROR_STOP on\n').body,[{kind:'meta',command:'set',arguments:[['word','ON_ERROR_STOP'],['word','on']]}]);
 assert.throws(()=>structuralModel('\\setON_ERROR_STOP on\n'));
 assert.throws(()=>structuralModel('\\set\nON_ERROR_STOP on\n'));
});
test('validator binds the committed xz evidence archive name exactly',()=>{
 const validator=fs.readFileSync(new URL('../../scripts/validate-ctrl004.mjs',import.meta.url),'utf8');
 assert.ok(validator.includes("archive=read(boundary+'/RAW_EVIDENCE.json.xz')"));
 assert.ok(!validator.includes('RAW_EVIDENCE.json.gz'));
});

test('sequence rows use explicit fields instead of unsupported composite conversion',()=>{
 const block="  IF v_relation.relkind='S' THEN\n   EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(''last_value'',last_value,''log_cnt'',log_cnt,''is_called'',is_called) ORDER BY last_value,log_cnt,is_called),''[]''::jsonb) FROM %I.%I',v_relation.nspname,v_relation.relname) INTO rows;\n  ELSE\n   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',v_relation.nspname,v_relation.relname) INTO rows;\n  END IF;";
 assert.equal(fixtureSource.split(block).length-1,1);
 for(const [from,to] of [["v_relation.relkind='S'","v_relation.relkind='r'"],["''last_value'',last_value","''last_value'',NULL"],["''log_cnt'',log_cnt","''log_cnt'',NULL"],["''is_called'',is_called","''is_called'',NULL"],["ORDER BY last_value,log_cnt,is_called","ORDER BY last_value"]])assert.throws(()=>validateFixtureSource(fixtureSource.replace(from,to)),undefined,from);
});

import {validateRuntimeRepairEvidence} from '../../scripts/validate-ctrl004.mjs';
test('runtime repair evidence is an exact closed set with immutable observed failure bytes',()=>{
 const prefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-sequence-recovery-20260913';
 const paths=[prefix+'/before/db/tests/ctrl004_bootstrap_denials.sql',prefix+'/RUNTIME_FAILURE.json'];
 const bytes=fs.readFileSync(new URL('../../'+paths[1],import.meta.url));
 assert.equal(validateRuntimeRepairEvidence(paths,bytes),true);
 for(const changed of [paths.slice(1),[...paths,prefix+'/UNBOUND.txt'],[...paths,prefix+'/fabricated/RUNTIME_FAILURE.json']])assert.throws(()=>validateRuntimeRepairEvidence(changed,bytes));
 const failure=JSON.parse(bytes);
 for(const key of Object.keys(failure)){
  const changed=structuredClone(failure);delete changed[key];
  assert.throws(()=>validateRuntimeRepairEvidence(paths,Buffer.from(JSON.stringify(changed))),undefined,key);
 }
 assert.throws(()=>validateRuntimeRepairEvidence(paths,Buffer.concat([bytes,Buffer.from('\n')])));
 const fabricated=Buffer.from(JSON.stringify({...failure,status:'RUNTIME_PASSED'}));
 assert.throws(()=>validateRuntimeRepairEvidence(paths,fabricated));
});

import {validateDefaultAclRuntimeRepairEvidence} from '../../scripts/validate-ctrl004.mjs';
test('default ACL runtime failure is an exact closed two-file record',()=>{
 const prefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-default-acl-recovery-20260913';
 const paths=[prefix+'/before/db/tests/ctrl004_bootstrap_denials.sql',prefix+'/RUNTIME_FAILURE.json'];
 const bytes=fs.readFileSync(new URL('../../'+paths[1],import.meta.url));
 assert.equal(validateDefaultAclRuntimeRepairEvidence(paths,bytes),true);
 for(const changed of [paths.slice(1),[...paths,prefix+'/UNBOUND.txt'],[...paths,prefix+'/fabricated/RUNTIME_FAILURE.json']])assert.throws(()=>validateDefaultAclRuntimeRepairEvidence(changed,bytes));
 const failure=JSON.parse(bytes);
 for(const key of Object.keys(failure)){
  const changed=structuredClone(failure);delete changed[key];
  assert.throws(()=>validateDefaultAclRuntimeRepairEvidence(paths,Buffer.from(JSON.stringify(changed))),undefined,key);
 }
 for(const changed of [{...failure,arbitrary:true},{...failure,artifacts:['fabricated']},{...failure,evidence:{...failure.evidence,files:1760}},{...failure,result:{...failure.result,status:'RUNTIME_PASSED'}},{...failure,cleanup:{...failure.cleanup,containers_remaining:1}},{...failure,completed_phases:[...failure.completed_phases,'fabricated']}])assert.throws(()=>validateDefaultAclRuntimeRepairEvidence(paths,Buffer.from(JSON.stringify(changed))));
 assert.throws(()=>validateDefaultAclRuntimeRepairEvidence(paths,Buffer.concat([bytes,Buffer.from('\n')])),undefined,'trailing bytes');
});

test('default ACL row-set repair rejects missing extra changed or unpreserved rows',()=>{
 const mutations=[
  ["'grantee',0::oid,'privilege_type'","'grantee',0,'privilege_type'"],
  ["to_jsonb(0::oid) THEN RAISE EXCEPTION 'global namespace zero required'","'0'::jsonb THEN RAISE EXCEPTION 'global namespace zero required'"],
  [") a(value) WHERE a.value=v_public_acl)<>1",") a(value) WHERE a.value=v_public_acl)<1"],
  ["jsonb_array_length(v_mutated->'postgres_global_table_acl')<>jsonb_array_length(v_baseline->'postgres_global_table_acl')+1","false"],
  [")<>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') x(value)",")>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') x(value)"],
  ["m.value IS DISTINCT FROM v_public_acl AND NOT EXISTS","false AND NOT EXISTS"],
  ["'privilege_type','SELECT','is_grantable',false","'privilege_type','INSERT','is_grantable',false"],
  ["(v_mutated-ARRAY['global_default_acls','postgres_global_table_acl']) IS DISTINCT FROM (v_baseline-ARRAY['global_default_acls','postgres_global_table_acl'])","false"]
 ];
 for(const [from,to] of mutations){assert.ok(fixtureSource.includes(from),from);assert.throws(()=>validateFixtureSource(fixtureSource.replace(from,to)),undefined,from);}
 assert.ok(!fixtureSource.includes('v_expected_acl'),'repair must not construct an order-sensitive expected JSON array');
});

import {validateCanonicalCtrl004Fingerprint,validateRun004RestoreFingerprintRepairEvidence} from '../../scripts/validate-ctrl004.mjs';
test('run004 restore mismatch is an exact closed two-file failure record',()=>{
 const prefix='docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run004-restore-fingerprint-recovery-20260913';
 const paths=[prefix+'/before/db/tests/ctrl004_fingerprint.sql',prefix+'/RUNTIME_FAILURE.json'];
 const failure=fs.readFileSync(new URL('../../'+paths[1],import.meta.url));
 const before=fs.readFileSync(new URL('../../'+paths[0],import.meta.url));
 const repaired=fs.readFileSync(new URL('../../db/tests/ctrl004_fingerprint.sql',import.meta.url));
 assert.equal(validateRun004RestoreFingerprintRepairEvidence(paths,failure,before,repaired),true);
 for(const changed of [paths.slice(1),[...paths,prefix+'/UNBOUND.txt'],[...paths,prefix+'/fabricated.json']])assert.throws(()=>validateRun004RestoreFingerprintRepairEvidence(changed,failure,before,repaired));
 const record=JSON.parse(failure);
 for(const key of Object.keys(record)){const changed=structuredClone(record);delete changed[key];assert.throws(()=>validateRun004RestoreFingerprintRepairEvidence(paths,Buffer.from(JSON.stringify(changed)),before,repaired),undefined,key);}
 for(const changed of [{...record,status:'RUNTIME_PASSED'},{...record,restore_catalog:'FAIL'},{...record,completed_phases:[...record.completed_phases,'fingerprint-after-restore']},{...record,evidence:{...record.evidence,files:2610}},{...record,cleanup:{status:'COMPLETE',containers_remaining:1}}])assert.throws(()=>validateRun004RestoreFingerprintRepairEvidence(paths,Buffer.from(JSON.stringify(changed)),before,repaired));
 assert.throws(()=>validateRun004RestoreFingerprintRepairEvidence(paths,Buffer.concat([failure,Buffer.from('\n')]),before,repaired));
 assert.throws(()=>validateRun004RestoreFingerprintRepairEvidence(paths,failure,Buffer.concat([before,Buffer.from('\n')]),repaired));
});

test('restore fingerprint canonicalizes unordered ACLs and function config without dropping semantics',()=>{
 const source=fs.readFileSync(new URL('../../db/tests/ctrl004_fingerprint.sql',import.meta.url),'utf8');
 assert.equal(validateCanonicalCtrl004Fingerprint(source),true);
 const mutations=[
  ["jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)","jsonb_agg('{}'::jsonb ORDER BY to_jsonb(t)::text)"],
  ["'name',n.nspname,'owner',n.nspowner::regrole::text,'acl'","'name',n.nspname,'owner','omitted','acl'"],
  ["coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner))","n.nspacl"],
  ["c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relowner::regrole::text","c.relname,c.relkind,false,c.relforcerowsecurity,c.relowner::regrole::text"],
  ["a.attname,a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)","a.attname,a.attnum,format_type(a.atttypid,a.atttypmod),false,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)"],
  ["CASE WHEN pg_catalog.cardinality(a.attacl)=0 THEN NULL ELSE a.attacl END","'{}'::aclitem[]"],
  ["'source',p.prosrc,'sql_body',CASE WHEN p.prosqlbody IS NULL THEN NULL ELSE pg_get_function_sqlbody(p.oid) END","'source',p.prosrc,'sql_body',NULL"],
  ["pg_catalog.unnest(p.protrftypes) transform(transform_type)","pg_catalog.unnest(NULL::oid[]) transform(transform_type)"],
  ["jsonb_agg(transform_type::regtype::text ORDER BY transform_type::regtype::text)","jsonb_agg(transform_type::regtype::text)"],
  ["'language',l.lanname,'kind',p.prokind,'volatility',p.provolatile,'parallel',p.proparallel","'language','omitted','kind',p.prokind,'volatility',p.provolatile,'parallel',p.proparallel"],
  ["c.conname,c.conrelid::regclass::text,pg_get_constraintdef(c.oid)","c.conname,c.conrelid::regclass::text,'omitted'"],
  ["'permissive',polpermissive,'roles'","'permissive',true,'roles'"],
  ["pg_catalog.unnest(polroles)","pg_catalog.unnest(ARRAY[]::oid[])"],
  ["'command',polcmd,'using',pg_get_expr(polqual,polrelid),'with_check',pg_get_expr(polwithcheck,polrelid)","'command',polcmd,'using',NULL,'with_check',NULL"],
  ["ORDER BY polrelid::regclass::text,polname","ORDER BY polname"],
  ["'enabled',tgenabled,'definition',pg_get_triggerdef(oid)","'enabled','O','definition',pg_get_triggerdef(oid)"],
  ["'definition',pg_get_triggerdef(oid)","'definition',tgname"],
  ["CASE WHEN pg_catalog.cardinality(c.relacl)=0 THEN NULL ELSE coalesce(c.relacl","CASE WHEN pg_catalog.cardinality(c.relacl)=0 THEN NULL ELSE coalesce(NULL"],
  ["pg_catalog.acldefault('s',c.relowner)","pg_catalog.acldefault('r',c.relowner)"],
  ["WHEN x.grantee=0 THEN 'PUBLIC'","WHEN x.grantee=0 THEN 'postgres'"],
  ["'privilege_type',x.privilege_type,'is_grantable',x.is_grantable","'privilege_type',x.privilege_type"],
  ["END,x.privilege_type,x.is_grantable),'[]'::jsonb","END,x.is_grantable),'[]'::jsonb"],
  ["pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(d.defaclacl)=0 THEN NULL ELSE d.defaclacl END)","pg_catalog.aclexplode(NULL)"],
  ["coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))","p.proacl"],
  ["jsonb_agg(config.setting ORDER BY config.setting)","jsonb_agg(config.setting)"],
  ["pg_catalog.unnest(p.proconfig)","pg_catalog.unnest(NULL::text[])"],
  ["'ctrl004-components:'||value::text","'ctrl004-components:{}'"],
 ];
 for(const [from,to] of mutations){assert.ok(source.includes(from),from);assert.throws(()=>validateCanonicalCtrl004Fingerprint(source.replaceAll(from,to)),undefined,from);}
 const normalize=rows=>[...rows].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 const grants=[{grantor:'guardian',grantee:'actor',privilege_type:'EXECUTE',is_grantable:false},{grantor:'guardian',grantee:'issuer',privilege_type:'EXECUTE',is_grantable:false}];
 assert.deepEqual(normalize(grants),normalize([...grants].reverse()));
 assert.notDeepEqual(normalize(grants),normalize([{...grants[0],is_grantable:true},grants[1]]));
 assert.notDeepEqual(normalize(grants),normalize([grants[0]]));
 assert.ok(!source.includes('pg_get_functiondef('),'physical proconfig order must not leak through deparsed full DDL');
});

import {ACTIVATION_REVIEW_KEYS,GRANT_KEYS,validateGrant,selectAuthority,parseCtrl004FingerprintEvidence,compareCtrl004FingerprintEvidence,CONSUMED_AUTHORIZATION_ID,CONSUMED_COMMAND_ID,CONSUMED_RUNTIME_IDENTIFIERS,LATEST_PREDECESSOR_AUTHORIZATION_ID,LATEST_PREDECESSOR_COMMAND_ID,validateRuntimeSuccessorIdentifiers} from './ctrl004-runtime-contract.mjs';
test('durable exact activation PASS is closed, connector-bound, and strictly before grant and ref update',()=>{
 const f=authorityFixture(),select=(review=f.review,reviewCommentChange={},grantChange={},eventChange={})=>{
  const reviewComment={...f.reviewComment,...reviewCommentChange,body:canonical(review)},grant={...f.grant,activation_review_body_sha256:sha(canonical(review)),...grantChange},comment={...f.comment,body:canonical(grant)},event={...f.event,pull_request:{...f.event.pull_request,...eventChange}};
  return selectAuthority([[reviewComment,comment]],event,f.env,f.now);
 };
 assert.equal(select().review.review_id,f.review.review_id);
 for(const key of ACTIVATION_REVIEW_KEYS){const review={...f.review};delete review[key];assert.throws(()=>select(review),undefined,key);}
 for(const key of ['activation_parent','activation_review_id','activation_review_comment_id','activation_review_body_sha256','predecessor_authorization_id','predecessor_command_id']){const grant={...f.grant};delete grant[key];assert.throws(()=>validateGrant(grant,f.event,f.env,f.now),undefined,key);assert.ok(GRANT_KEYS.includes(key));}
 for(const [key,value] of [['reviewer_context_id','root/ctrl004_implementer'],['reviewer_role','IMPLEMENTER'],['implementation_owner_state','ACTIVE'],['runtime_state','DISPATCHED'],['scope','SOURCE_ONLY'],['verdict','HOLD'],['status','DRAFT'],['task_state_claim','PASS'],['activation_commit','0'.repeat(40)],['activation_tree','0'.repeat(40)],['activation_parent','0'.repeat(40)],['workflow_sha256','0'.repeat(64)],['source_commit','0'.repeat(40)],['source_tree','0'.repeat(40)],['source_manifest_sha256','0'.repeat(64)]])assert.throws(()=>select({...f.review,[key]:value}),undefined,key);
 assert.throws(()=>select(f.review,{updated_at:'2026-10-01T00:00:02Z'}),undefined,'edited review');
 assert.throws(()=>select(f.review,{performed_via_github_app:null}),undefined,'non-connector review');
 assert.throws(()=>select(f.review,{author_association:'CONTRIBUTOR'}),undefined,'non-owner review');
 assert.throws(()=>select(f.review,{created_at:f.comment.created_at,updated_at:f.comment.created_at}),undefined,'review after/same as grant');
 assert.throws(()=>select(f.review,{}, {},{updated_at:f.comment.created_at}),undefined,'grant after/same as ref update');
 const duplicate={...f.reviewComment,id:99999,html_url:f.reviewComment.html_url.replace(String(f.reviewComment.id),'99999')};
 assert.throws(()=>selectAuthority([[f.reviewComment,duplicate,f.comment]],f.event,f.env,f.now),undefined,'duplicate review');
 assert.throws(()=>selectAuthority([[f.reviewComment,{...duplicate,body:'{"schema":"CTRL004-ACTIVATION-REVIEW/v1","authorization_id":"'+f.env.CTRL004_AUTHORIZATION_ID+'"'},f.comment]],f.event,f.env,f.now),/malformed authority record/,'malformed duplicate review');
 assert.throws(()=>select(f.review,{}, {activation_review_comment_id:99999}),undefined,'review comment id mismatch');
 assert.throws(()=>select(f.review,{}, {activation_review_body_sha256:'0'.repeat(64)}),undefined,'review body mismatch');
 for(const [key,value] of [['predecessor_authorization_id','VXA-AUTH-CTRL004-RUNTIME-20260913-003'],['predecessor_command_id','VXA-CMD-CTRL004-RUNTIME-20260913-003']]){assert.throws(()=>validateGrant({...f.grant,[key]:value},f.event,f.env,f.now),/predecessor binding/,key);assert.throws(()=>select({...f.review,[key]:value}),undefined,key);}
 assert.throws(()=>validateGrant({...f.grant,authorization_id:CONSUMED_AUTHORIZATION_ID},{...f.event},{...f.env,CTRL004_AUTHORIZATION_ID:CONSUMED_AUTHORIZATION_ID},f.now),/consumed runtime authority/);
 assert.throws(()=>validateGrant({...f.grant,command_id:CONSUMED_COMMAND_ID},f.event,f.env,f.now),/consumed runtime authority/);
 assert.throws(()=>select({...f.review,authorization_id:'VXA-AUTH-CTRL004-RUNTIME-SYNTHETIC-006'}),undefined,'review future authorization mismatch');
 assert.throws(()=>select({...f.review,command_id:'VXA-CMD-CTRL004-RUNTIME-SYNTHETIC-006'}),undefined,'review future command mismatch');
});

test('Runtime010 exact prose collision is ignored without widening the canonical authority namespace',async()=>{
 const {validateRuntime010SelectorFailureEvidence}=await import('../../scripts/validate-ctrl004.mjs');
 const path=new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/runtime010-selector-prose-repair-20260914/RUNTIME_FAILURE.json',import.meta.url),raw=fs.readFileSync(path),evidence=JSON.parse(raw);
 assert.equal(validateRuntime010SelectorFailureEvidence(raw),true);
 const f=authorityFixture(),authorizationId=evidence.authority.authorization_id,commandId=evidence.authority.command_id;
 f.env.CTRL004_AUTHORIZATION_ID=authorizationId;
 Object.assign(f.review,{authorization_id:authorizationId,command_id:commandId});f.reviewComment.body=canonical(f.review);
 Object.assign(f.grant,{authorization_id:authorizationId,command_id:commandId,activation_review_body_sha256:sha(f.reviewComment.body)});f.comment.body=canonical(f.grant);
 const comment=(id,body,change={})=>({...f.reviewComment,id,body,html_url:`https://github.com/${evidence.repository}/pull/${f.event.pull_request.number}#issuecomment-${id}`,...change});
 const prose=comment(evidence.preparation_comment.id,evidence.preparation_comment.body);
 assert.ok(prose.body.includes(authorizationId));assert.throws(()=>JSON.parse(prose.body));
 assert.equal(selectAuthority([[prose,f.reviewComment,f.comment]],f.event,f.env,f.now).grant.authorization_id,authorizationId);
 assert.equal(selectAuthority([[prose,comment(5662318979,'Implementation evidence mentions '+authorizationId),comment(5662318980,canonical({schema:'CTRL004-RUNTIME-RESULT/v2',authorization_id:authorizationId,review_id:f.review.review_id})),f.reviewComment,f.comment]],f.event,f.env,f.now).review.review_id,f.review.review_id);
 for(const body of [
  '{"authorization_id":"'+authorizationId+'"',
  'CTRL004-RUNTIME-GRANT/v2\nAuthorization: '+authorizationId,
  '{ "schema":"CTRL004-RUNTIME-GRANT/v2","authorization_id":"'+authorizationId+'"}',
  '["'+authorizationId+'"'
 ])assert.throws(()=>selectAuthority([[comment(5662318990,body),f.reviewComment,f.comment]],f.event,f.env,f.now),/malformed authority record/);
 const duplicateReview=comment(5662318991,f.reviewComment.body),duplicateGrant=comment(5662318992,f.comment.body);
 assert.throws(()=>selectAuthority([[f.reviewComment,duplicateReview,f.comment]],f.event,f.env,f.now),/duplicate|unbound/);
 assert.throws(()=>selectAuthority([[f.reviewComment,f.comment,duplicateGrant]],f.event,f.env,f.now),/duplicate/);
 const wrongId=canonical({...f.grant,authorization_id:'VXA-AUTH-CTRL004-RUNTIME-20260914-011',command_id:'VXA-CMD-CTRL004-RUNTIME-20260914-011'}),wrongOwner=comment(5662318993,f.comment.body,{user:{id:1,login:'spoof'}});
 assert.equal(selectAuthority([[comment(5662318994,wrongId),wrongOwner,prose,f.reviewComment,f.comment]],f.event,f.env,f.now).grant.authorization_id,authorizationId);
 for(const changed of [{...evidence,status:'PASS'},{...evidence,task_state_claim:'PASS'},{...evidence,preparation_comment:{...evidence.preparation_comment,id:0}},{...evidence,effects:{...evidence.effects,postgres_started:true}}])assert.throws(()=>validateRuntime010SelectorFailureEvidence(Buffer.from(canonical(changed))));
 assert.throws(()=>validateRuntime010SelectorFailureEvidence(Buffer.concat([raw,Buffer.from('\n')])));
});

test('canonical component evidence is bounded, digest-bound, and retains exact path old/new differences',()=>{
 const payload={columns:[['build_action.grants','status',2,'text',true,'','','active']],relations:[['grants','r',true,true,'owner',[{grantor:'owner',grantee:'PUBLIC',privilege_type:'SELECT',is_grantable:false}]]],triggers:['CREATE TRIGGER exact'],functions:[['f()','CREATE FUNCTION f()','owner',[{grantor:'owner',grantee:'actor',privilege_type:'EXECUTE',is_grantable:false}],['search_path=pg_catalog']]],constraints:[['c','grants','CHECK (true)']],policies:[['p','grants','r','true','true']],default_acls:[],['data:grants']:[{id:'1',status:'active'}]};
 const raw=JSON.stringify(payload),digest=sha(raw),stdout=`ctrl004-components:${raw}\nctrl004-fingerprint:${digest}\n`,before=parseCtrl004FingerprintEvidence(stdout);
 assert.equal(before.digest,digest);assert.deepEqual(before.payload,payload);assert.equal(before.bytes,Buffer.byteLength(raw));
 const changed=structuredClone(payload);changed.relations[0][2]=false;changed['data:grants'][0].status='cancelled';delete changed.columns[0][7];changed.triggers=[];
 const changedRaw=JSON.stringify(changed),after=parseCtrl004FingerprintEvidence(`ctrl004-components:${changedRaw}\nctrl004-fingerprint:${sha(changedRaw)}\n`),comparison=compareCtrl004FingerprintEvidence(before,after);
 assert.equal(comparison.equal,false);assert.deepEqual(comparison.differences.map(x=>x.path),['/columns/0/7','/data:grants/0/status','/relations/0/2','/triggers/0']);
 assert.deepEqual(comparison.differences[0].old,{present:true,value:'active'});assert.deepEqual(comparison.differences[0].new,{present:true,value:null});
 assert.throws(()=>parseCtrl004FingerprintEvidence(`ctrl004-components:${raw}\nctrl004-fingerprint:${'0'.repeat(64)}\n`),/digest mismatch/);
 assert.throws(()=>parseCtrl004FingerprintEvidence(`ctrl004-components:${'x'.repeat(262145)}\nctrl004-fingerprint:${digest}\n`),/invalid or oversized/);
 const bounded=compareCtrl004FingerprintEvidence(before,after,2);
 assert.equal(bounded.schema,'CTRL004-FINGERPRINT-COMPARISON/v3');assert.equal(bounded.complete,false);assert.equal(bounded.overflow,true);assert.equal(bounded.overflow_at_least,3);assert.equal(bounded.differences.length,2);
});

test('fingerprint inequality saves bounded exact comparison evidence before either failure is thrown',()=>{
 const base={};for(let i=0;i<520;i++)base['field'+String(i).padStart(3,'0')]=i;
 const changed=Object.fromEntries(Object.entries(base).map(([k,v])=>[k,v+1])),before={payload:base,digest:sha(JSON.stringify(base))},after={payload:changed,digest:sha(JSON.stringify(changed))};
 for(const [name,message] of [['noop','checksum noop changed catalog/data'],['restore','backup restore content/catalog mismatch']]){
  const saved=[];
  assert.throws(()=>saveAndEnforceFingerprintComparison({before,after,name,expectedDigest:before.digest,observedDigest:after.digest,save:(path,value)=>saved.push({path,value})}),new RegExp(message));
  assert.equal(saved.length,1);assert.equal(saved[0].path,'fingerprint-comparison-'+name+'.json');assert.equal(saved[0].value.schema,'CTRL004-FINGERPRINT-COMPARISON/v3');assert.equal(saved[0].value.complete,false);assert.equal(saved[0].value.overflow,true);assert.equal(saved[0].value.overflow_at_least,513);assert.equal(saved[0].value.differences.length,512);assert.equal(saved[0].value.task_state_claim,'NONE');
 }
});

test('failure comparison verifier reconstructs digest-bound payloads before accepting diagnostics',()=>{
 const directory=fs.mkdtempSync(join(structuralEvidence,'ctrl004-fingerprint-failure-')),phases=[];
 const payloads={
  'fingerprint-before-backup':{relations:[{name:'grants',rls:true}]},
  'fingerprint-after-restore':{relations:[{name:'grants',rls:false}]}
 };
 const parsed={};
 for(const [name,payload] of Object.entries(payloads)){
  const capture='commands/'+name+'/metadata.json',captureDir=dirname(join(directory,capture));fs.mkdirSync(captureDir,{recursive:true});
  const raw=JSON.stringify(payload),digest=sha(raw),stdout=`ctrl004-components:${raw}\nctrl004-fingerprint:${digest}\n`;parsed[name]=parseCtrl004FingerprintEvidence(stdout);
  fs.writeFileSync(join(captureDir,'metadata.json'),JSON.stringify({command:'psql'}));fs.writeFileSync(join(captureDir,'stdout.bin'),stdout);
  fs.writeFileSync(join(directory,name+'.json'),canonical({schema:'CTRL004-CANONICAL-FINGERPRINT/v1',phase:name,digest,payload,payload_utf8_bytes:Buffer.byteLength(raw),task_state_claim:'NONE'}));phases.push({name,capture_paths:[capture]});
 }
 const comparison={...compareCtrl004FingerprintEvidence(parsed['fingerprint-before-backup'],parsed['fingerprint-after-restore']),task_state_claim:'NONE'},path=join(directory,'fingerprint-comparison-restore.json');fs.writeFileSync(path,canonical(comparison));
 assert.deepEqual(verifyFingerprintComparisonEvidence(directory,phases,'restore'),comparison);
 fs.writeFileSync(path,canonical({...comparison,before_digest:'0'.repeat(64)}));assert.throws(()=>verifyFingerprintComparisonEvidence(directory,phases,'restore'),/comparison evidence mismatch/);
});

import {readCtrl004FingerprintJSON,FINGERPRINT_LIMITS} from './ctrl004-runtime-contract.mjs';
import {verifyCtrl004Evidence} from './ctrl004-evidence.mjs';
function strictFingerprintFixture(beforePayload,afterPayload,name='restore'){
 const directory=fs.mkdtempSync(join(structuralEvidence,'strict-fingerprint-')),phases=[],parsed=[];
 const names=name==='restore'?['fingerprint-before-backup','fingerprint-after-restore']:['fingerprint-before-noop','fingerprint-after-noop'];
 for(const [i,payload]of [beforePayload,afterPayload].entries()){
  const phase=names[i],raw=JSON.stringify(payload),stdout='ctrl004-components:'+raw+'\nctrl004-fingerprint:'+sha(raw)+'\n',capture='commands/'+phase+'/metadata.json';
  fs.mkdirSync(dirname(join(directory,capture)),{recursive:true});fs.writeFileSync(join(directory,capture),canonical({command:'psql'}));fs.writeFileSync(join(directory,dirname(capture),'stdout.bin'),stdout);
  parsed.push(parseCtrl004FingerprintEvidence(stdout));
  fs.writeFileSync(join(directory,phase+'.json'),canonical({schema:'CTRL004-CANONICAL-FINGERPRINT/v1',phase,digest:sha(raw),payload,payload_utf8_bytes:Buffer.byteLength(raw),task_state_claim:'NONE'}));
  phases.push({schema:'CTRL004_PHASE_CAPTURE/v2',name:phase,status:i?'FAILED':'COMPLETE',finished_at:'2026-09-13T23:40:00Z',...(i?{error:'fingerprint mismatch'}:{}),capture_paths:[capture]});
 }
 const comparison={...compareCtrl004FingerprintEvidence(...parsed),task_state_claim:'NONE'},comparisonPath=join(directory,'fingerprint-comparison-'+name+'.json');
 fs.writeFileSync(comparisonPath,canonical(comparison));fs.writeFileSync(join(directory,'phases.json'),canonical(phases));fs.writeFileSync(join(directory,'identity.json'),canonical({receipt:{grant:{schema:'CTRL004-RUNTIME-GRANT/v2'}}}));fs.writeFileSync(join(directory,'result.json'),canonical({status:'RUNTIME_FAILED',task_state_claim:'NONE'}));
 return {directory,phases,comparison,comparisonPath,names};
}
test('F01 strict canonical reader rejects duplicate keys, hidden 513 rows, padding, UTF-8 and false failure COMPLETE',()=>{
 for(const name of ['noop','restore']){
  const f=strictFingerprintFixture({relations:[{name:'grants',rls:true}]},{relations:[{name:'grants',rls:false}]},name),raw=canonical(f.comparison);
  assert.deepEqual(verifyFingerprintComparisonEvidence(f.directory,f.phases,name),f.comparison);
  assert.equal(verifyCtrl004Evidence(f.directory,{allowFailure:true}).fingerprint_diagnostics,'COMPLETE');
  const variants={
   duplicate_top:'{"equal":true,'+raw.slice(1),
   duplicate_nested:raw.replace('"value":true','"value":false,"value":true'),
   duplicate_differences_hidden_513:'{"differences":'+JSON.stringify(Array(513).fill(f.comparison.differences[0]))+','+raw.slice(1),
   whitespace_1MiB:raw+' '.repeat(1048576),
   rows_513:canonical({...f.comparison,differences:Array(513).fill(f.comparison.differences[0])}),
   duplicate_row:canonical({...f.comparison,differences:[...f.comparison.differences,...f.comparison.differences]}),
   wrong_value:canonical({...f.comparison,differences:[{...f.comparison.differences[0],old:{present:true,value:false}}]}),
   unknown_field:canonical({...f.comparison,hidden:true}),
   wrong_size:canonical({...f.comparison,serialized_bytes:f.comparison.serialized_bytes+1}),
   wrong_bound:canonical({...f.comparison,limits:{...f.comparison.limits,serialized_bytes:8388608}}),
   invalid_utf8:Buffer.concat([Buffer.from(raw),Buffer.from([0xff])]),
   noncanonical:JSON.stringify(f.comparison),
  };
  for(const [label,bytes]of Object.entries(variants)){
   assert.notDeepEqual(bytes,raw,label);fs.writeFileSync(f.comparisonPath,bytes);fs.writeFileSync(join(f.directory,'preserved-'+label+'.json'),bytes);
   assert.throws(()=>verifyFingerprintComparisonEvidence(f.directory,f.phases,name),undefined,label);
   const failure=verifyCtrl004Evidence(f.directory,{allowFailure:true});assert.equal(failure.fingerprint_diagnostics,'INCOMPLETE',label);assert.ok(failure.fingerprint_diagnostic_error,label);
  }
  fs.writeFileSync(f.comparisonPath,raw);const payloadPath=join(f.directory,f.names[0]+'.json'),payloadRaw=fs.readFileSync(payloadPath,'utf8');
  for(const bytes of ['{"payload":{},'+payloadRaw.slice(1),payloadRaw.replace('"rls":true','"rls":false,"rls":true'),payloadRaw+' '.repeat(1048576)]){
   fs.writeFileSync(payloadPath,bytes);assert.throws(()=>verifyFingerprintComparisonEvidence(f.directory,f.phases,name));assert.equal(verifyCtrl004Evidence(f.directory,{allowFailure:true}).fingerprint_diagnostics,'INCOMPLETE');
  }
  const record=JSON.parse(payloadRaw);for(const changed of [{...record,payload_utf8_bytes:record.payload_utf8_bytes+1},{...record,digest:'0'.repeat(64)},{...record,extra:true}]){fs.writeFileSync(payloadPath,canonical(changed));assert.throws(()=>verifyFingerprintComparisonEvidence(f.directory,f.phases,name));}
 }
 for(const raw of ['{"x":1,"x":2}','{"x":{"n":1,"n":2}}','{"x":1,"\\u0078":2}','{"x":9007199254740993}','{"x":1e999}','{"x":"\\ud800"}']){
  assert.throws(()=>readCtrl004FingerprintJSON(raw));assert.throws(()=>parseCtrl004FingerprintEvidence('ctrl004-components:'+raw+'\nctrl004-fingerprint:'+sha(raw)+'\n'));
 }
 assert.deepEqual(readCtrl004FingerprintJSON('{"x": 1.00}',{canonicalRequired:false}),{x:1});
 assert.throws(()=>readCtrl004FingerprintJSON(Buffer.from([0xc0,0xaf])));
});
test('F02 exact 10285024-byte legacy comparison becomes a bounded verifiable prefix',()=>{
 const key='k'.repeat(20000),a={[key]:Object.fromEntries(Array.from({length:512},(_,i)=>['x'+i,i]))},b={[key]:Object.fromEntries(Array.from({length:512},(_,i)=>['x'+i,i+1]))};
 assert.equal(Buffer.byteLength(JSON.stringify(a)),25418);assert.equal(Buffer.byteLength(JSON.stringify(b)),25420);
 const legacy={schema:'CTRL004-FINGERPRINT-COMPARISON/v2',before_digest:sha(JSON.stringify(a)),after_digest:sha(JSON.stringify(b)),equal:false,complete:true,overflow:false,overflow_at_least:0,differences:Object.keys(a[key]).sort().map(k=>({path:'/'+key+'/'+k,old:{present:true,value:a[key][k]},new:{present:true,value:b[key][k]}}))};
 assert.equal(Buffer.byteLength(JSON.stringify(legacy)),10285024);
 const f=strictFingerprintFixture(a,b),r=verifyFingerprintComparisonEvidence(f.directory,f.phases,'restore');
 assert.equal(r.complete,false);assert.equal(r.overflow,true);assert.equal(r.truncation.reason,'PATH_BYTES');assert.equal(r.truncation.path_overflow,true);assert.equal(r.differences.length,0);
 assert.equal(r.serialized_bytes,fs.statSync(f.comparisonPath).size);assert.ok(r.serialized_bytes<FINGERPRINT_LIMITS.comparison_bytes);assert.equal(verifyCtrl004Evidence(f.directory,{allowFailure:true}).fingerprint_diagnostics,'INCOMPLETE');
 fs.writeFileSync(join(f.directory,'preserved-legacy-10285024.json'),JSON.stringify(legacy));
});
test('F02 cumulative serialized-byte, UTF-8 path, depth and row bounds reconstruct exactly',()=>{
 const key='k'.repeat(1000),a={[key]:Object.fromEntries(Array.from({length:512},(_,i)=>['x'+i,i]))},b={[key]:Object.fromEntries(Array.from({length:512},(_,i)=>['x'+i,i+1]))};
 const f=strictFingerprintFixture(a,b),r=verifyFingerprintComparisonEvidence(f.directory,f.phases,'restore');
 assert.equal(r.truncation.reason,'BYTE_LIMIT');assert.equal(r.truncation.byte_overflow,true);assert.ok(r.differences.length>1&&r.differences.length<512);assert.equal(r.overflow_at_least,r.differences.length+1);assert.equal(r.serialized_bytes,fs.statSync(f.comparisonPath).size);assert.ok(r.serialized_bytes<=FINGERPRINT_LIMITS.comparison_bytes);
 const all=Object.keys(a[key]).sort();assert.deepEqual(r.differences.map(d=>d.path),all.slice(0,r.differences.length).map(k=>'/'+key+'/'+k));assert.equal(r.truncation.next_path_sha256,sha('/'+key+'/'+all[r.differences.length]));
 for(const changed of [{...r,complete:true},{...r,truncation:{...r.truncation,byte_overflow:false}},{...r,differences:[...r.differences].reverse()},{...r,differences:r.differences.slice(1)}]){fs.writeFileSync(f.comparisonPath,canonical(changed));assert.throws(()=>verifyFingerprintComparisonEvidence(f.directory,f.phases,'restore'));}
 const nested=(depth,value)=>depth?{x:nested(depth-1,value)}:value;
 for(const [a,b,reason]of [[nested(33,1),nested(33,2),'PATH_DEPTH'],[{['é'.repeat(512)]:1},{['é'.repeat(512)]:2},'PATH_BYTES'],[{x:'a'.repeat(262100)},{x:'b'.repeat(262100)},'BYTE_LIMIT']]){const f=strictFingerprintFixture(a,b),r=verifyFingerprintComparisonEvidence(f.directory,f.phases,'restore');assert.equal(r.truncation.reason,reason);assert.equal(r.complete,false);assert.equal(r.serialized_bytes,fs.statSync(f.comparisonPath).size);assert.equal(verifyCtrl004Evidence(f.directory,{allowFailure:true}).fingerprint_diagnostics,'INCOMPLETE');}
 const sparse=Object.fromEntries(Array.from({length:513},(_,i)=>['f'+i,i])),changed=Object.fromEntries(Object.entries(sparse).map(([k,v])=>[k,v+1]));const rows=strictFingerprintFixture(sparse,changed);assert.equal(rows.comparison.truncation.reason,'ROW_LIMIT');assert.equal(rows.comparison.differences.length,512);
 const pointers=strictFingerprintFixture({'a~/b':{x:null}},{'a~/b':{y:false}});assert.deepEqual(pointers.comparison.differences.map(d=>d.path),['/a~0~1b/x','/a~0~1b/y']);assert.equal(pointers.comparison.complete,true);
 assert.ok(2*FINGERPRINT_LIMITS.comparison_bytes+4*FINGERPRINT_LIMITS.payload_record_bytes<8388608/2);
});

test('runtime007 is the exact latest predecessor and consumed004/005/007 cannot be replayed as current authority',()=>{
 const f=authorityFixture(),authorization_id='VXA-AUTH-CTRL004-RUNTIME-20260914-008',command_id='VXA-CMD-CTRL004-RUNTIME-20260914-008';
 const env={...f.env,CTRL004_AUTHORIZATION_ID:authorization_id},review={...f.review,authorization_id,command_id},reviewComment={...f.reviewComment,body:canonical(review)};
 const grant={...f.grant,authorization_id,command_id,activation_review_body_sha256:sha(reviewComment.body)},comment={...f.comment,body:canonical(grant)};
 assert.equal(grant.predecessor_authorization_id,LATEST_PREDECESSOR_AUTHORIZATION_ID);assert.equal(grant.predecessor_command_id,LATEST_PREDECESSOR_COMMAND_ID);
 assert.equal(selectAuthority([[reviewComment,comment]],f.event,env,f.now).grant.authorization_id,authorization_id);
 assert.deepEqual(CONSUMED_RUNTIME_IDENTIFIERS.map(x=>[x.authorization_id,x.command_id]),[
  ['VXA-AUTH-CTRL004-RUNTIME-20260913-004','VXA-CMD-CTRL004-RUNTIME-20260913-004'],
  ['VXA-AUTH-CTRL004-RUNTIME-20260914-005','VXA-CMD-CTRL004-RUNTIME-20260914-005'],
  ['VXA-AUTH-CTRL004-RUNTIME-20260914-007','VXA-CMD-CTRL004-RUNTIME-20260914-007']
 ]);
 for(const {authorization_id:consumedAuth,command_id:consumedCommand} of CONSUMED_RUNTIME_IDENTIFIERS){
  assert.throws(()=>validateGrant({...grant,authorization_id:consumedAuth},f.event,{...env,CTRL004_AUTHORIZATION_ID:consumedAuth},f.now),/consumed runtime authority/);
  assert.throws(()=>validateGrant({...grant,command_id:consumedCommand},f.event,env,f.now),/consumed runtime authority/);
 }
 for(const [key,value] of [['predecessor_authorization_id','VXA-AUTH-CTRL004-RUNTIME-20260914-005'],['predecessor_command_id','VXA-CMD-CTRL004-RUNTIME-20260914-005']]){
  assert.throws(()=>validateGrant({...grant,[key]:value},f.event,env,f.now),/predecessor binding/);
  const staleReview={...review,[key]:value},staleComment={...reviewComment,body:canonical(staleReview)},boundGrant={...grant,activation_review_body_sha256:sha(staleComment.body)};
  assert.throws(()=>selectAuthority([[staleComment,{...comment,body:canonical(boundGrant)}]],f.event,env,f.now));
 }
 for(const [auth,command]of [
  ['VXA-AUTH-CTRL004-RUNTIME-20260914-007','VXA-CMD-CTRL004-RUNTIME-20260914-007'],
  ['VXA-AUTH-CTRL004-RUNTIME-20260914-006','VXA-CMD-CTRL004-RUNTIME-20260914-006'],
  ['VXA-AUTH-CTRL004-RUNTIME-20260914-008','VXA-CMD-CTRL004-RUNTIME-20260914-009'],
  ['VXA-AUTH-CTRL004-RUNTIME-20260915-008','VXA-CMD-CTRL004-RUNTIME-20260914-008']
 ])assert.throws(()=>validateRuntimeSuccessorIdentifiers(auth,command));
});
test('activation008 predecessor denial is preserved exactly and the repaired workflow binds predecessor007',async()=>{
 const {validateActivation008PredecessorFailureEvidence}=await import('../../scripts/validate-ctrl004.mjs');
 const failurePath=new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/runtime008-predecessor-binding-repair-20260914/ACTIVATION008_HOLD.json',import.meta.url),raw=fs.readFileSync(failurePath);
 assert.equal(validateActivation008PredecessorFailureEvidence(raw),true);
 const failure=JSON.parse(raw);assert.equal(failure.authority.required_predecessor_authorization_id,LATEST_PREDECESSOR_AUTHORIZATION_ID);assert.equal(failure.authority.required_predecessor_command_id,LATEST_PREDECESSOR_COMMAND_ID);
 for(const changed of [{...failure,status:'PASS'},{...failure,authority:{...failure.authority,required_predecessor_authorization_id:'VXA-AUTH-CTRL004-RUNTIME-20260914-005'}},{...failure,detached_candidate:{...failure.detached_candidate,must_not_be_activated:false}}])assert.throws(()=>validateActivation008PredecessorFailureEvidence(Buffer.from(canonical(changed))));
 const workflow=buildActivatedCtrl004Workflow({sourceCommit:'a'.repeat(40),authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260914-008',commandId:'VXA-CMD-CTRL004-RUNTIME-20260914-008'}).toString();
 assert.ok(workflow.includes('predecessor '+LATEST_PREDECESSOR_AUTHORIZATION_ID+' / '+LATEST_PREDECESSOR_COMMAND_ID));assert.ok(workflow.includes('Consumed004,005,007 remain closed'));
 assert.throws(()=>buildActivatedCtrl004Workflow({sourceCommit:'a'.repeat(40),authorizationId:LATEST_PREDECESSOR_AUTHORIZATION_ID,commandId:LATEST_PREDECESSOR_COMMAND_ID}));
});
test('run005 preserved independent failure bytes reject missing changed appended or false success evidence',async()=>{
 const {validateRun005AclFailureEvidence}=await import('../../scripts/validate-ctrl004.mjs');
 const raw=fs.readFileSync(new URL('../../docs/evidence/ctrl004-fixture-recovery-20260912/runtime-run005-acl-recovery-20260914/RUNTIME_FAILURE.json',import.meta.url));
 assert.equal(validateRun005AclFailureEvidence(raw),true);const r=JSON.parse(raw);
 for(const key of Object.keys(r)){const changed={...r};delete changed[key];assert.throws(()=>validateRun005AclFailureEvidence(Buffer.from(canonical(changed))),undefined,key);}
 for(const changed of [{...r,authority_005:'ACTIVE'},{...r,run_id:34784740860},{...r,task_state_claim:'PASS'},{...r,cleanup:{status:'COMPLETE',containers_remaining:1}},{...r,cause:{...r.cause,error:'not the preserved defect'}}])assert.throws(()=>validateRun005AclFailureEvidence(Buffer.from(canonical(changed))));
 assert.throws(()=>validateRun005AclFailureEvidence(Buffer.concat([raw,Buffer.from('\n')])));
});
test('run005 ACL arguments bypass NULL and zero-dimensional empty arrays without inventing grants',()=>{
 const source=fs.readFileSync(new URL('../../db/tests/ctrl004_fingerprint.sql',import.meta.url),'utf8');
 const args=[
  ['a.attacl','a.attacl'],
  ['n.nspacl',"coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner))"],
  ['c.relacl',"coalesce(c.relacl,CASE WHEN c.relkind='S' THEN pg_catalog.acldefault('s',c.relowner) ELSE pg_catalog.acldefault('r',c.relowner) END)"],
  ['d.defaclacl','d.defaclacl'],
  ['p.proacl',"coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))"]
 ];
 for(const [acl,otherwise]of args){
  const safe=`CASE WHEN pg_catalog.cardinality(${acl})=0 THEN NULL ELSE ${otherwise} END`;
  assert.ok(source.includes(`pg_catalog.aclexplode(${safe})`),acl+' must protect the argument, not filter rows after expansion');
  for(const unsafe of [otherwise,`coalesce(${acl},'{}'::aclitem[])`, `CASE WHEN pg_catalog.cardinality(${acl})>0 THEN NULL ELSE ${otherwise} END`, `CASE WHEN pg_catalog.cardinality(${acl})=0 THEN ${otherwise} ELSE NULL END`]){
   assert.throws(()=>validateCanonicalCtrl004Fingerprint(source.replace(safe,unsafe)),undefined,acl+' unsafe argument');
  }
 }
});
test('run005 ACL source/model preserves empty versus object defaults and every explicit grant tuple',()=>{
 // Finite PostgreSQL-contract model, not native SQL execution. The source test
 // above binds each CASE/default branch; PostgreSQL 17.11 rejects ndim != 1.
 const zero={ndim:0,items:[]},one=items=>({ndim:1,items});
 const explode=acl=>{if(acl===null)return [];if(acl.ndim!==1)throw Error('ACL arrays must be one-dimensional');return acl.items;};
 const normalize=(acl,fallback=null)=>explode(acl?.items.length===0?null:(acl??fallback)).map(g=>({...g})).sort((a,b)=>{
  for(const k of ['grantor','grantee','privilege_type','is_grantable']){if(a[k]<b[k])return -1;if(a[k]>b[k])return 1;}return 0;
 });
 const a={grantor:'owner',grantee:'PUBLIC',privilege_type:'SELECT',is_grantable:false},b={grantor:'owner',grantee:'actor',privilege_type:'UPDATE',is_grantable:true};
 assert.throws(()=>explode(null??zero),/one-dimensional/);assert.throws(()=>explode(zero),/one-dimensional/);
 assert.deepEqual(normalize(null),[]);assert.deepEqual(normalize(zero),[]);assert.deepEqual(normalize(one([])),[]);
 for(const fallback of [null,one([a,b])]){
  assert.deepEqual(normalize(zero,fallback),[]);assert.deepEqual(normalize(one([]),fallback),[]);
  assert.deepEqual(normalize(null,fallback),fallback?normalize(fallback):[]);
  assert.deepEqual(normalize(one([a,b]),fallback),normalize(one([b,a]),fallback));
  for(const [field,value]of [['grantor','other'],['grantee','other'],['privilege_type','DELETE'],['is_grantable',true]])assert.notDeepEqual(normalize(one([a,b]),fallback),normalize(one([{...a,[field]:value},b]),fallback),field);
  assert.notDeepEqual(normalize(one([a,b]),fallback),normalize(one([a]),fallback));
 }
 assert.notDeepEqual(normalize(null,one([a,b])),normalize(zero,one([a,b])),'explicit empty is NOT object default');
 assert.throws(()=>normalize({ndim:2,items:[a]}),/one-dimensional/,'invalid nonempty arrays remain rejected');
});
test('run005 each ACL aggregate retains exact tuple fields and deterministic complete ordering',()=>{
 const source=fs.readFileSync(new URL('../../db/tests/ctrl004_fingerprint.sql',import.meta.url),'utf8');
 const lines=source.split('\n').filter(line=>line.includes('FROM pg_catalog.aclexplode('));assert.equal(lines.length,5);
 const order="ORDER BY pg_catalog.pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable";
 for(const line of lines){
  for(const [from,to]of [["'grantor',pg_catalog.pg_get_userbyid(x.grantor)","'grantor','omitted'"],["'grantee',CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END","'grantee','omitted'"],["'privilege_type',x.privilege_type","'privilege_type','omitted'"],["'is_grantable',x.is_grantable","'is_grantable',false"],[order,'ORDER BY x.grantor']]){
   assert.ok(line.includes(from));const changed=source.replace(line,line.replace(from,to));assert.notEqual(changed,source);assert.throws(()=>validateCanonicalCtrl004Fingerprint(changed));
  }
 }
});

test('semantic fingerprint model ignores only ACL/config order and NULL/default ACL representation',()=>{
 const normalize=value=>{
  const copy=structuredClone(value),sort=rows=>[...rows].sort((a,b)=>canonical(a).localeCompare(canonical(b)));
  for(const schema of copy.schemas)schema.acl=sort(schema.acl??schema.default_acl);
  for(const relation of copy.relations)relation.acl=sort(relation.acl??relation.default_acl);
  for(const column of copy.columns)column.acl=sort(column.acl??[]);
  for(const fn of copy.functions){fn.acl=sort(fn.acl??fn.default_acl);fn.config=sort(fn.config);fn.transform_types=sort(fn.transform_types);}
  copy.default_acls=sort(copy.default_acls.map(row=>({...row,acl:sort(row.acl)})));
  return canonical(copy);
 };
 const grantA={grantor:'owner',grantee:'PUBLIC',privilege_type:'SELECT',is_grantable:false},grantB={grantor:'owner',grantee:'actor',privilege_type:'UPDATE',is_grantable:true};
 const state={schemas:[{name:'build_action',owner:'owner',acl:null,default_acl:[grantA,grantB]}],relations:[{name:'grants',kind:'r',rls:true,force_rls:true,owner:'owner',acl:null,default_acl:[grantA,grantB]}],columns:[{relation:'grants',name:'status',type:'text',not_null:true,acl:[]}],data:{grants:[{id:1,status:'active'}]},functions:[{name:'f()',definition:'RETURN 1',sql_body:'RETURN 1',owner:'owner',acl:[grantA,grantB],default_acl:[grantA],config:['search_path=pg_catalog','statement_timeout=1s'],transform_types:['integer','text']}],constraints:['CHECK true'],policies:[{name:'owner_only',roles:['owner'],permissive:true}],triggers:[{name:'audit',enabled:'O'}],default_acls:[{role:'owner',type:'r',acl:[grantA,grantB]}]};
 const physical=structuredClone(state);physical.schemas[0].acl=[grantB,grantA];physical.relations[0].acl=[grantB,grantA];physical.columns[0].acl=null;physical.functions[0].acl.reverse();physical.functions[0].config.reverse();physical.functions[0].transform_types.reverse();physical.default_acls[0].acl.reverse();
 assert.equal(normalize(state),normalize(physical),'physical order and NULL/default-equivalent ACL must normalize equally');
 const changes=[x=>x.schemas[0].owner='other',x=>x.schemas[0].acl=[grantA],x=>x.relations[0].rls=false,x=>x.columns[0].name='other',x=>x.columns[0].acl=[grantA],x=>x.data.grants[0].status='cancelled',x=>x.functions[0].definition='RETURN 2',x=>x.functions[0].sql_body='RETURN 2',x=>x.functions[0].transform_types=['integer'],x=>x.constraints[0]='CHECK false',x=>x.policies[0].roles=['PUBLIC'],x=>x.policies[0].permissive=false,x=>x.triggers[0].name='other',x=>x.triggers[0].enabled='D',x=>x.functions[0].acl[0].is_grantable=true,x=>x.functions[0].config[0]='search_path=public'];
 for(const change of changes){const changed=structuredClone(state);change(changed);assert.notEqual(normalize(state),normalize(changed));}
});

// Recovery successor: lost uncheckpointed work is not reused or claimed accepted.
import {spawnSync as recoverySpawn} from 'node:child_process';
import {buildActivatedCtrl004Workflow,buildActivatedCtrl004WorkflowBinding,validateActivatedCtrl004Workflow} from '../../scripts/validate-ctrl004.mjs';
import {validateRuntimeIdentifiers} from './ctrl004-runtime-contract.mjs';
import {establishSourceManifestBinding,validateSourceManifestReservation} from './ctrl004-runtime-contract.mjs';
import {validateRuntimeSourceInventory} from '../../scripts/test-ctrl004-postgres.mjs';
import {validateEvidenceSourceManifest} from './ctrl004-evidence.mjs';
const recoverySource='11428217a0234ae2aaa048d8b364df6705c50fe9';
const recoveryIds={authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260914-008',commandId:'VXA-CMD-CTRL004-RUNTIME-20260914-008'};
const recoveryWorkflow=()=>buildActivatedCtrl004Workflow({sourceCommit:recoverySource,...recoveryIds});
test('recovery successor binds full externally supplied source, exact workflow bytes and mode',()=>{
 const bytes=recoveryWorkflow();assert.equal(validateActivatedCtrl004Workflow(bytes,'100644',recoverySource),true);
 for(const expected of [undefined,'',recoverySource.slice(0,8),recoverySource.slice(0,8)+'f'.repeat(32),'f'.repeat(40)])assert.throws(()=>validateActivatedCtrl004Workflow(bytes,'100644',expected));
 for(const mode of ['100755','120000','040000'])assert.throws(()=>validateActivatedCtrl004Workflow(bytes,mode,recoverySource));
 for(const sourceCommit of [recoverySource.slice(0,8)+'f'.repeat(32),'f'.repeat(40)])assert.throws(()=>validateActivatedCtrl004Workflow(buildActivatedCtrl004Workflow({sourceCommit,...recoveryIds}),'100644',recoverySource));
 assert.throws(()=>validateActivatedCtrl004Workflow(Buffer.from('name: wrong\non: push\njobs: {}\n'),'100644',recoverySource));
});
test('recovery successor requires real matching date and number in both identifiers',()=>{
 for(const date of ['20260914','20280229','00010101'])for(const suffix of ['006','007','999'])assert.deepEqual(validateRuntimeIdentifiers('VXA-AUTH-CTRL004-RUNTIME-'+date+'-'+suffix,'VXA-CMD-CTRL004-RUNTIME-'+date+'-'+suffix),{date,suffix});
 for(const date of ['20261399','20260229','20260431','00000101','20260900'])assert.throws(()=>validateRuntimeIdentifiers('VXA-AUTH-CTRL004-RUNTIME-'+date+'-006','VXA-CMD-CTRL004-RUNTIME-'+date+'-006'));
 for(const suffix of ['003','004','005','6','BOGUS','006-extra','1000'])assert.throws(()=>validateRuntimeIdentifiers('VXA-AUTH-CTRL004-RUNTIME-20260914-'+suffix,'VXA-CMD-CTRL004-RUNTIME-20260914-'+suffix));
 for(const commandId of ['VXA-CMD-CTRL004-RUNTIME-20260914-007','VXA-CMD-CTRL004-RUNTIME-20260915-006','VXA-CMD-CTRL004-RUNTIME-20261399-006'])assert.throws(()=>validateRuntimeIdentifiers(recoveryIds.authorizationId,commandId));
});
test('recovery successor actual PR11 authority selection rejects coordinated invalid identifiers',()=>{
 const base=authorityFixture();
 const select=(auth,command)=>{
  const f=structuredClone(base);f.env.CTRL004_AUTHORIZATION_ID=auth;f.event.pull_request.number=11;
  Object.assign(f.review,{authorization_id:auth,command_id:command,pr:11});
  Object.assign(f.grant,{authorization_id:auth,command_id:command,pr:11});
  for(const c of [f.reviewComment,f.comment])c.html_url=c.html_url.replace('/pull/6#','/pull/11#');
  f.reviewComment.body=canonical(f.review);f.grant.activation_review_body_sha256=sha(f.reviewComment.body);f.comment.body=canonical(f.grant);
  return selectAuthority([[f.reviewComment,f.comment]],f.event,f.env,f.now);
 };
 for(const suffix of ['008','009'])assert.equal(select('VXA-AUTH-CTRL004-RUNTIME-20260914-'+suffix,'VXA-CMD-CTRL004-RUNTIME-20260914-'+suffix).grant.pr,11);
 const badPairs=[['20261399-008','20261399-008'],['20260229-008','20260229-008'],['20260914-008','20260914-009'],['20260914-008','20260914-003'],['20260914-008','BOGUS'],['20260914-008','20260915-008'],['20260913-004','20260913-004'],['20260914-005','20260914-005'],['20260914-006','20260914-006'],['20260914-007','20260914-007'],['20260914-008','20261399-008']];
 for(const [a,c]of badPairs)assert.throws(()=>select('VXA-AUTH-CTRL004-RUNTIME-'+a,'VXA-CMD-CTRL004-RUNTIME-'+c),undefined,a+'/'+c);
});
test('recovery successor runtime and evidence callers supply authenticated full source',()=>{
 const expected="['scripts/validate-ctrl004.mjs','--allow-activated-workflow','--expected-source-commit',grant.source_commit]";
 assert.ok(runnerSource.includes(expected));assert.ok(evidenceSource.includes(expected));
 assert.ok(runnerSource.includes('validateRuntimeSourceInventory({grant,ok,readFile:read,sourceRoot:root,save})'));
 assert.ok(evidenceSource.includes('validateEvidenceSourceManifest(source,grant)'));
 assert.ok(runnerSource.includes("!==grant.head+' '+grant.activation_parent"));
});
const recoveryCandidateRoot=fileURLToPath(new URL('../../',import.meta.url));
const recoveryInventory=(()=>{const rows=[];const walk=(directory,prefix='')=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){if(entry.name==='.git')continue;const relativePath=prefix?prefix+'/'+entry.name:entry.name,path=join(directory,entry.name);if(entry.isSymbolicLink())throw Error('test candidate symlink');if(entry.isDirectory())walk(path,relativePath);else if(entry.isFile()&&relativePath!=='.github/workflows/ctrl004.yml'){const bytes=fs.readFileSync(path);rows.push({path:relativePath,bytes:bytes.length,sha256:sha(bytes)});}else if(!entry.isFile())throw Error('test candidate non-file');}};walk(recoveryCandidateRoot);return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);})();
function exerciseActualRuntimeSourceCaller(rows,{sourceRoot=recoveryCandidateRoot,manifestSha256=sha(canonical(rows)),actualValidator=false}={}){
 const workflow=recoveryWorkflow(),grant={head:'a'.repeat(40),tree:'b'.repeat(40),activation_parent:recoverySource,source_commit:recoverySource,source_tree:'c'.repeat(40),source_manifest_sha256:manifestSha256,workflow_sha256:sha(workflow)},calls=[];
 const sourceNames=rows.map(row=>row.path),headNames=[...sourceNames,'.github/workflows/ctrl004.yml'].sort();
 const readFile=path=>path===join(sourceRoot,'.github/workflows/ctrl004.yml')?workflow:fs.readFileSync(path);
 const ok=(command,args,options={})=>{
  calls.push({command,args});
  if(command==='node'){
   if(actualValidator){const result=recoverySpawn(process.execPath,[join(sourceRoot,args[0]),...args.slice(1)],{cwd:sourceRoot,encoding:'utf8',maxBuffer:8*1024*1024});if(result.status!==0)throw Error('actual validator rejected: '+result.stderr);return {stdout:result.stdout};}
   return {stdout:canonical({status:'CTRL004_SOURCE_CHECKS_COMPLETE_AWAITING_AUDIT'})};
  }
  assert.equal(command,'git');
  if(args[0]==='rev-parse')return {stdout:(args[1]==='HEAD'?grant.head:args[1]==='HEAD^{tree}'?grant.tree:grant.source_tree)+'\n'};
  if(args[0]==='rev-list')return {stdout:grant.head+' '+grant.activation_parent+'\n'};
  if(args[0]==='status'||args[0]==='merge-base')return {stdout:''};
  if(args[0]==='ls-tree')return {stdout:(args.at(-1)==='HEAD'?headNames:sourceNames).join('\n')+'\n'};
  if(args[0]==='show'){const path=args[1].slice(grant.source_commit.length+1),row=rows.find(item=>item.path===path);if(!row)throw Error('unexpected source path');const bytes=path==='zz-malicious-extra.txt'?Buffer.alloc(0):fs.readFileSync(join(sourceRoot,path));return {stdout:bytes};}
  throw Error('unexpected source caller command');
 };
 const saved=[];const result=validateRuntimeSourceInventory({grant,ok,readFile,sourceRoot,save:(path,value)=>saved.push({path,value})});
 return {calls,saved,result,grant};
}
test('activation generator canonical manifest binding passes the actual runtime caller across key insertion orders',()=>{
 const variants=[
  recoveryInventory.map(({path,bytes,sha256})=>({path,bytes,sha256})),
  recoveryInventory.map(({path,bytes,sha256})=>({bytes,path,sha256})),
  recoveryInventory.map(({path,bytes,sha256})=>({sha256,path,bytes}))
 ];
 const bindings=variants.map(sourceFiles=>buildActivatedCtrl004WorkflowBinding({sourceCommit:recoverySource,...recoveryIds,sourceFiles}));
 assert.ok(bindings.every(binding=>binding.source_manifest_sha256===bindings[0].source_manifest_sha256));
 assert.ok(bindings.every(binding=>binding.workflow.equals(bindings[0].workflow)&&binding.workflow_sha256===sha(binding.workflow)));
 assert.equal(bindings[0].source_manifest_sha256,establishSourceManifestBinding(recoveryInventory).manifest_sha256);
 assert.notEqual(sha(JSON.stringify(variants[0])),bindings[0].source_manifest_sha256,'observed insertion-order generator defect must remain detectable');
 const actual=exerciseActualRuntimeSourceCaller(recoveryInventory,{manifestSha256:bindings[0].source_manifest_sha256});
 assert.equal(actual.result.sourceFiles.length,recoveryInventory.length);assert.equal(actual.saved.length,1);
 for(const sourceFiles of variants)assert.deepEqual(validateSourceManifestReservation(sourceFiles,bindings[0].source_manifest_sha256),establishSourceManifestBinding(sourceFiles));
 for(const mismatch of ['0'.repeat(64),sha(JSON.stringify(variants[0])),sha(canonical(recoveryInventory.slice(1)))]){
  assert.notEqual(mismatch,bindings[0].source_manifest_sha256);assert.throws(()=>exerciseActualRuntimeSourceCaller(recoveryInventory,{manifestSha256:mismatch}),/source manifest binding/);
 }
});
test('real source and evidence callers have resource bounds without a stale semantic file-count ceiling',()=>{
 assert.equal(recoveryInventory.length,337,'exact Runtime012 transport repair successor inventory includes preserved Runtime010, Runtime011 and Runtime012 failures');
 for(const count of [320,321,323,recoveryInventory.length]){
  const rows=recoveryInventory.slice(0,count),runtime=exerciseActualRuntimeSourceCaller(rows);
  assert.equal(runtime.result.sourceFiles.length,count);assert.equal(runtime.calls.filter(call=>call.command==='node').length,1);
  assert.equal(runtime.saved.length,1);assert.deepEqual(runtime.saved[0].value,rows);
  assert.equal(validateEvidenceSourceManifest(rows,runtime.grant).files,count);
 }
 const exact=exerciseActualRuntimeSourceCaller(recoveryInventory);assert.equal(exact.result.names.length,recoveryInventory.length+1);
 const mismatch=structuredClone(recoveryInventory);mismatch[0].sha256='f'.repeat(64);assert.throws(()=>validateEvidenceSourceManifest(mismatch,exact.grant));
 assert.throws(()=>validateEvidenceSourceManifest(recoveryInventory.slice(1),exact.grant));
 const extra=[...recoveryInventory,{path:'zz-malicious-extra.txt',bytes:0,sha256:sha(Buffer.alloc(0))}];assert.throws(()=>validateEvidenceSourceManifest(extra,exact.grant));
 assert.throws(()=>exerciseActualRuntimeSourceCaller(extra,{manifestSha256:exact.grant.source_manifest_sha256}));
 assert.throws(()=>validateSourceManifestReservation([recoveryInventory[0],recoveryInventory[0]],sha(canonical([recoveryInventory[0],recoveryInventory[0]]))));
 const oversize=[{path:'large.bin',bytes:8388609,sha256:'f'.repeat(64)}];assert.throws(()=>validateEvidenceSourceManifest(oversize,{source_manifest_sha256:sha(canonical(oversize))}));
 const oversizedManifest=Array.from({length:260},(_,i)=>({path:String(i).padStart(3,'0')+'-'+('a'.repeat(4080)),bytes:0,sha256:'f'.repeat(64)}));assert.ok(Buffer.byteLength(canonical(oversizedManifest))>1048576);assert.throws(()=>validateEvidenceSourceManifest(oversizedManifest,{source_manifest_sha256:sha(canonical(oversizedManifest))}));
});
test('real source caller reaches the actual closed validator for exact activated, extra and missing inventories',()=>{
 const evidence=process.env.CTRL004_TIME_TEST_EVIDENCE_DIR;assert.ok(evidence&&evidence.startsWith('/'));
 const work=fs.mkdtempSync(join(evidence,'actual-source-caller-')),copy=join(work,'candidate');fs.cpSync(recoveryCandidateRoot,copy,{recursive:true});
 const workflowPath=join(copy,'.github/workflows/ctrl004.yml');fs.mkdirSync(dirname(workflowPath),{recursive:true});fs.writeFileSync(workflowPath,recoveryWorkflow());
 const exact=exerciseActualRuntimeSourceCaller(recoveryInventory,{sourceRoot:copy,actualValidator:true});assert.equal(exact.calls.filter(call=>call.command==='node').length,1);
 const extraPath=join(copy,'zz-malicious-extra.txt');fs.writeFileSync(extraPath,'');const extra=[...recoveryInventory,{path:'zz-malicious-extra.txt',bytes:0,sha256:sha(Buffer.alloc(0))}];assert.throws(()=>exerciseActualRuntimeSourceCaller(extra,{sourceRoot:copy,manifestSha256:sha(canonical(extra)),actualValidator:true}),/actual validator rejected/);fs.unlinkSync(extraPath);
 const holdPath='docs/evidence/ctrl004-fixture-recovery-20260912/activation-006-recovery-successor-20260914/REPAIR3_HOLD.json',missing=recoveryInventory.filter(row=>row.path!==holdPath);fs.unlinkSync(join(copy,holdPath));assert.throws(()=>exerciseActualRuntimeSourceCaller(missing,{sourceRoot:copy,manifestSha256:sha(canonical(missing)),actualValidator:true}),/actual validator rejected/);
});
test('recovery successor actual validator rejects source, workflow, path, count, mode and identifier attacks',()=>{
 const evidence=process.env.CTRL004_TIME_TEST_EVIDENCE_DIR;
 assert.ok(evidence&&evidence.startsWith('/'),'fresh absolute external evidence directory required');
 const candidate=fileURLToPath(new URL('../../',import.meta.url));assert.ok(!evidence.startsWith(candidate));
 const work=fs.mkdtempSync(join(evidence,'recovery-cli-')),copy=join(work,'candidate');fs.cpSync(candidate,copy,{recursive:true});
 const workflowPath=join(copy,'.github/workflows/ctrl004.yml'),validator=join(copy,'scripts/validate-ctrl004.mjs');
 fs.rmSync(workflowPath,{force:true});const bytes=recoveryWorkflow();
 const results=[];
 const run=(name,expectedExit,args=[])=>{
  const argv=[validator,...args],r=recoverySpawn(process.execPath,argv,{cwd:copy,encoding:'utf8',maxBuffer:8*1024*1024});
  fs.writeFileSync(join(work,name+'.log'),r.stdout+r.stderr);results.push({name,argv,exit:r.status,signal:r.signal,expected:expectedExit,output_sha256:sha(r.stdout+r.stderr)});
  fs.writeFileSync(join(work,'results.json'),canonical(results));assert.equal(r.signal,null,name);assert.equal(r.status,expectedExit,name+'\n'+r.stderr);
 };
 const args=['--allow-activated-workflow','--expected-source-commit',recoverySource];
 run('inert-exact',0);fs.writeFileSync(workflowPath,bytes,{mode:0o644});fs.chmodSync(workflowPath,0o644);run('activated-exact',0,args);
 run('missing-binding',1,['--allow-activated-workflow']);run('prefix-binding',1,['--allow-activated-workflow','--expected-source-commit',recoverySource.slice(0,8)]);
 run('wrong-external-binding',1,['--allow-activated-workflow','--expected-source-commit','f'.repeat(40)]);
 run('activation-not-allowed',1);
 for(const [name,text]of [
  ['wrong-push','name: wrong\non: push\njobs: {}\n'],
  ['same-prefix-source',bytes.toString().replaceAll(recoverySource,recoverySource.slice(0,8)+'f'.repeat(32))],
  ['coordinated-source',bytes.toString().replaceAll(recoverySource,'f'.repeat(40))],
  ['invalid-calendar',bytes.toString().replaceAll('20260914-008','20261399-008')],
  ['mismatched-command',bytes.toString().replace(recoveryIds.commandId,'VXA-CMD-CTRL004-RUNTIME-20260914-007')],
  ['lower-command',bytes.toString().replace(recoveryIds.commandId,'VXA-CMD-CTRL004-RUNTIME-20260914-003')],
  ['malformed-command',bytes.toString().replace(recoveryIds.commandId,'VXA-CMD-CTRL004-RUNTIME-BOGUS')],
  ['wrong-pr',bytes.toString().replace('number == 11','number == 12')],
  ['wrong-predecessor',bytes.toString().replaceAll('20260914-007','20260914-005')],
  ['wrong-trigger',bytes.toString().replace('types: [synchronize]','types: [opened]')],
  ['increased-read-ceiling',bytes.toString().replace("'2000'","'2001'")],
  ['extra-workflow-content',bytes.toString()+'# additional\n']
 ]){fs.writeFileSync(workflowPath,text);run(name,1,args);}
 fs.writeFileSync(workflowPath,bytes);fs.chmodSync(workflowPath,0o755);run('executable-workflow',1,args);fs.chmodSync(workflowPath,0o644);
 for(const [name,p]of [['second-workflow','.github/workflows/other.yml'],['alternate-workflow','.github/workflows/ctrl004.yaml'],['unrelated','unrelated.txt'],['arbitrary-evidence','docs/evidence/ctrl004-fixture-recovery-20260912/arbitrary.json']]){
  const file=join(copy,p);fs.writeFileSync(file,'unexpected');run(name,1,args);fs.unlinkSync(file);
 }
 const required=join(copy,'docs/evidence/ctrl004-fixture-recovery-20260912/activation-006-recovery-successor-20260914/REPAIR2_HOLD.json'),raw=fs.readFileSync(required);
 fs.unlinkSync(required);run('missing-required-count-minus-one',1,args);const extra=join(copy,'docs/evidence/ctrl004-fixture-recovery-20260912/arbitrary.json');fs.writeFileSync(extra,raw);run('same-count-prefix-substitution',1,args);fs.unlinkSync(extra);fs.writeFileSync(required,Buffer.concat([raw,Buffer.from('\n')]));run('changed-preserved-hold',1,args);fs.writeFileSync(required,raw);
 fs.writeFileSync(workflowPath,buildActivatedCtrl004Workflow({sourceCommit:recoverySource,authorizationId:'VXA-AUTH-CTRL004-RUNTIME-20260915-007',commandId:'VXA-CMD-CTRL004-RUNTIME-20260915-007'}));run('valid-future007',0,args);
});

import {leaseRaceTiming,validateLeaseRaceLaunchWindow} from '../../scripts/test-ctrl003-postgres.mjs';
test('Runtime011 lease race preserves a measured overlap window across preload skew',()=>{
 assert.deepEqual(leaseRaceTiming,{leaseSeconds:10,minimumOverlapMs:3000,expirySlackMs:500});
 const captured=[
  {startedAt:'2026-09-14T14:21:00.406Z',finishedAt:'2026-09-14T14:21:03.706Z'},
  {startedAt:'2026-09-14T14:21:01.835Z',finishedAt:'2026-09-14T14:21:04.341Z'}
 ];
 assert.throws(()=>validateLeaseRaceLaunchWindow(captured,{...leaseRaceTiming,leaseSeconds:1}),/preload skew exceeded safe overlap window/);
 assert.deepEqual(validateLeaseRaceLaunchWindow(captured),{
  launchSkewMs:1429,
  overlapBudgetMs:8571,
  waitUntilMs:Date.parse('2026-09-14T14:21:04.341Z')+10500
 });
 const exactBoundary=structuredClone(captured);
 exactBoundary[1].startedAt=new Date(Date.parse(captured[0].startedAt)+7001).toISOString();
 exactBoundary[1].finishedAt=new Date(Date.parse(exactBoundary[1].startedAt)+1000).toISOString();
 assert.throws(()=>validateLeaseRaceLaunchWindow(exactBoundary),/preload skew exceeded safe overlap window/);
 for(const malformed of [[],[captured[0]],[{...captured[0],startedAt:'invalid'},captured[1]],[{...captured[0],finishedAt:'2026-09-14T14:20:59.000Z'},captured[1]]]){
  assert.throws(()=>validateLeaseRaceLaunchWindow(malformed));
 }
 const runner=fs.readFileSync(new URL('../../scripts/test-ctrl003-postgres.mjs',import.meta.url),'utf8');
 for(const who of ['a','b']){
  const contender=fs.readFileSync(new URL(`../../db/tests/ctrl003_disjoint_contender_${who}.sql`,import.meta.url),'utf8');
  assert.equal((contender.match(/:lease_race_seconds/g)||[]).length,1);
 }
 assert.equal((runner.match(/lease_race_seconds: String\(leaseRaceTiming\.leaseSeconds\)/g)||[]).length,2);
 assert.match(runner,/leaseRaceWindow\.waitUntilMs - Date\.now\(\)/);
});

import {inflateSync as inflateRuntime013} from 'node:zlib';
import {verifyLivePredecessorOperations} from '../../scripts/test-ctrl004-postgres.mjs';
// Exact 43-operation predecessor-003 capture from run 35463490795 (Runtime013).
// Outputs and metadata are preserved; only local record_path is excluded.
// JSON SHA256 f612fbbca2d165b30e397030a214afef6d6ce076cd5f5be87a36c6c1427affc2, 110979 bytes.
const runtime013Capture=JSON.parse(inflateRuntime013(Buffer.from(
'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','base64')).toString());
const replayRuntime013=(records=runtime013Capture.records)=>verifyRequiredOperations('predecessor-003',runtime013Capture.binding,records,(m,s)=>m[s]);
test('Runtime013 complete captured predecessor trace passes exact updated lease contract',()=>{
 assert.equal(runtime013Capture.records.length,43);
 assert.equal(replayRuntime013(),true);
 const expected=expectedOperations('predecessor-003',runtime013Capture.binding,[],()=>''),lease=expected.filter(e=>e.group==='lease');
 assert.equal(lease.length,2);
 for(const e of lease)assert.deepEqual(e.args.slice(5,9),['--set','lease_race=1','--set','lease_race_seconds=10']);
});
test('Runtime013 captured lease traces reject missing wrong reordered and extra duration arguments',()=>{
 for(const index of [22,23])for(const change of [
  a=>a.splice(7,2),
  a=>a[8]='lease_race_seconds=1',
  a=>a[8]='lease_race_seconds=11',
  a=>a.splice(5,4,...a.slice(7,9),...a.slice(5,7)),
  a=>a.splice(9,0,'--set','lease_race_seconds=10')
 ]){const records=structuredClone(runtime013Capture.records);change(records[index].args);assert.throws(()=>replayRuntime013(records),/command\/arguments\/identity\/status mismatch/);}
});
test('Runtime013 captured full trace retains exact status ordering completeness and output checks',()=>{
 const mutations=[
  r=>r[24].exit_status=0,
  r=>r[25].exit_status=3,
  r=>r[22].exit_status=1,
  r=>r[23].exit_status=0,
  r=>r[22].stdout='',
  r=>r[23].stderr='',
  r=>r[22].capture_complete=false,
  r=>r[22].kill_signal='SIGTERM',
  r=>r[22].timeout_ms=30001,
  r=>r[25].started_at=r[24].started_at,
  r=>[r[25],r[26]]=[r[26],r[25]],
  r=>r.splice(42,1),
  r=>r.push(structuredClone(r.at(-1)))
 ];
 for(const mutate of mutations){const records=structuredClone(runtime013Capture.records);mutate(records);assert.throws(()=>replayRuntime013(records));}
});


// Exact Runtime014 predecessor-003 capture from run 35466158693. This replay
// enters the exported verifier called by the live runner, not just its helper.
// Canonical projected JSON: 80490 bytes, SHA-256
// f3a99d2764f83e39245a976dc929150dd1f8c4e6e2e9de7685e79181f2b0f24b.
const runtime014Bytes=inflateRuntime013(Buffer.from(
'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'
,'base64'));
const runtime014Records=JSON.parse(runtime014Bytes);
const runtime014Binding={
 root:runtime014Records[0].cwd,
 hashes:['001_build_control_ctrl001.sql','002_build_control_program_dag.sql','003_build_control_coordinator_safety.sql','004_build_control_action_authority.sql'].map(p=>sha(fs.readFileSync(new URL('../../db/migrations/'+p,import.meta.url)))),
 container:runtime014Records.find(m=>m.command==='docker'&&m.args[0]==='exec').args[1],
 run_id:'35466158693'
};
const replayRuntime014=(records=runtime014Records,name='predecessor-003',script='test-ctrl003-postgres.mjs')=>verifyLivePredecessorOperations({name,script,binding:runtime014Binding,records,read:(m,s)=>m[s]});
test('Runtime014 exact capture passes the actual live predecessor verification path',()=>{
 assert.equal(runtime014Records.length,43);assert.equal(runtime014Bytes.length,80490);assert.equal(sha(runtime014Bytes),'f3a99d2764f83e39245a976dc929150dd1f8c4e6e2e9de7685e79181f2b0f24b');
 assert.equal((runnerSource.match(/verifyLivePredecessorOperations\(/g)??[]).length,2);
 assert.doesNotMatch(runnerSource,/suiteOperations|verifyOperations/);
 assert.equal(replayRuntime014(),true);
});
test('Runtime014 live path rejects predecessor mismatch and lease contract mutations',()=>{
 assert.throws(()=>replayRuntime014(runtime014Records,'predecessor-002'),/closed live predecessor phase/);
 assert.throws(()=>replayRuntime014(runtime014Records,'predecessor-003','test-ctrl002-postgres.mjs'),/closed live predecessor phase/);
 for(const [index,mutate] of [[22,a=>a.splice(7,2)],[22,a=>a[8]='lease_race_seconds=9'],[23,a=>a.splice(9,0,'--set','lease_race_seconds=10')]]){
  const records=structuredClone(runtime014Records);mutate(records[index].args);assert.throws(()=>replayRuntime014(records),/command\/arguments\/identity\/status mismatch/);
 }
 const output=structuredClone(runtime014Records);output[22].stdout='';assert.throws(()=>replayRuntime014(output));
});
