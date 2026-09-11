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
 const output=e=>e.output==='marker'?e.value+'\n':e.output==='text'?e.value+'\n':e.output==='fingerprint'?e.value+'f'.repeat(64)+'\n':e.output==='sql-error'?'':e.output==='positive-integer'?'1024\n':e.output==='backup-hash'?'f'.repeat(64)+'  '+e.value+'\n':'';
 for(const name of [...Object.keys(SQL_PHASES),'budget-race','consent-race','revocation-race','backup','restore','cleanup']){
  const expected=expectedOperations(name,b,[],()=>''),records=expected.map((e,i)=>({...e,started_at:new Date(1000+(e.group?0:i)*1000).toISOString(),finished_at:new Date(1500+(e.group?0:i)*1000).toISOString(),exit_status:e.status,capture_complete:true,signal:null,error:null,capture_error:null,timeout_ms:1000,kill_signal:e.killSignal,out:output(e),err:e.output==='sql-error'?e.value.join(' '):''}));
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
  const expected=expectedOperations(name,b,[],()=>''),records=expected.map(e=>({...e,started_at:'2026-01-01T00:00:00.000Z',finished_at:'2026-01-01T00:00:00.001Z',exit_status:e.status,capture_complete:true,signal:null,error:null,capture_error:null,timeout_ms:1000,kill_signal:e.killSignal,out:stdout,err:''}));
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
 assert.ok(runnerSource.includes("fingerprint(r)!==fp"));
 assert.ok(runnerSource.includes("fingerprint(ok('psql',sql('ctrl004_fingerprint.sql',{},'ctrl004_ci_restore')))!==fp"));
 assert.ok(evidenceSource.includes("fp('fingerprint-before-noop')!==fp('fingerprint-after-noop')||fp('fingerprint-before-backup')!==fp('fingerprint-after-restore')"));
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
