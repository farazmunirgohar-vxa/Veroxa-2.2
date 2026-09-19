import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validateExecutionEvidence } from '../../build-os/execution-evidence.mjs';

const hash = b => createHash('sha256').update(b).digest('hex');
const ordered = v => Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, ordered(v[k])])) : v;
const bytes = o => Buffer.from(JSON.stringify(ordered(o)));
const descriptor = f => ({path:f.path,mode:f.mode,size:f.bytes.length,sha256:hash(f.bytes)});
const context = {taskId:'CTRL-005',taskVersion:1,attemptId:'attempt-1',baseCommit:'a'.repeat(40),environment:'synthetic',wave:1,epoch:2,leaseId:'lease-1',fence:3,authorizationId:'auth-1',authorizationVersion:1,locks:['build-os','source']};
const principals = {executorPrincipalId:'executor-1',verifierPrincipalId:'verifier-1'};
function fixture() {
  const contract = {schema:'VXA-EXECUTION-CONTRACT/v1',context,sourceScope:['build-os/a.mjs','tests/a.test.mjs'],requiredTests:['test-a','test-b'],requiredCriteria:['criterion-a']};
  const contractBytes = bytes(contract), expectedContractSha256 = hash(contractBytes);
  const candidateFiles = [{path:'build-os/a.mjs',mode:'100644',bytes:Buffer.from('export const a = 1;\n')},{path:'tests/a.test.mjs',mode:'100644',bytes:Buffer.from([0,255,1])}];
  const attempt = {...context,locks:[...context.locks],candidateCommit:'b'.repeat(40),candidateTree:'c'.repeat(40)};
  const candidateManifest = bytes({schema:'VXA-CANDIDATE-MANIFEST/v1',contractSha256:expectedContractSha256,attempt,files:candidateFiles.map(descriptor)});
  const expectedCandidateManifestSha256 = hash(candidateManifest);
  const evidenceFiles = [['test','test-a'],['test','test-b'],['criterion','criterion-a']].map(([kind,id]) => ({path:`evidence/${id}.json`,mode:'100644',bytes:bytes({schema:'VXA-EXECUTION-RECEIPT/v1',kind,id,outcome:'PASS',attempt,contractSha256:expectedContractSha256,candidateManifestSha256:expectedCandidateManifestSha256})}));
  const review = bytes({schema:'VXA-INDEPENDENT-REVIEW/v1',verdict:'PASS',...principals,attempt,contractSha256:expectedContractSha256,candidateManifestSha256:expectedCandidateManifestSha256,evidenceManifest:evidenceFiles.map(descriptor)});
  return {contractBytes,expectedContractSha256,attempt,candidateManifest,expectedCandidateManifestSha256,candidateFiles,review,evidenceFiles};
}
const change = (input,key,fn) => {const value=JSON.parse(input[key]);fn(value);input[key]=bytes(value);};
const deny = f => assert.throws(() => validateExecutionEvidence(f,principals),{code:'ERR_EXECUTION_EVIDENCE'});
function rebindEvidence(f) {
  change(f,'review',r => {r.evidenceManifest=f.evidenceFiles.map(descriptor);});
}

test('valid local synthetic receipts produce inert immutable result', () => {
  const f=fixture(), before=structuredClone(f), result=validateExecutionEvidence(f,principals);
  assert.equal(result.status,'CLOSEOUT_INPUTS_VALIDATED');assert.equal(result.atomicPass,false);assert.equal(result.authorityGranted,false);
  assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.attempt));assert.ok(Object.isFrozen(result.attempt.locks));
  assert.deepEqual(structuredClone(f),before);assert.throws(()=>{result.attempt.fence=99;});
  f.attempt.locks.push('later');assert.deepEqual(result.attempt.locks,['build-os','source']);
});
test('unordered file transports and review evidence order yield identical output',()=>{
  const f=fixture(), expected=validateExecutionEvidence(f,principals);
  f.candidateFiles.reverse();f.evidenceFiles.reverse();change(f,'review',r=>r.evidenceManifest.reverse());
  assert.deepEqual(validateExecutionEvidence(f,principals),expected);
});
for (const key of Object.keys({...context,candidateCommit:'',candidateTree:''})) test(`attempt binding rejects mismatch: ${key}`,()=>{
  const f=fixture();f.attempt={...f.attempt,[key]:key==='locks'?['different']:typeof f.attempt[key]==='number'?f.attempt[key]+1:'different'};deny(f);
});
for(const location of ['review','candidateManifest']) for(const key of Object.keys({...context,candidateCommit:'',candidateTree:''})) test(`${location} binding rejects ${key}`,()=>{
  const f=fixture();change(f,location,r=>{r.attempt[key]=key==='locks'?['different']:typeof r.attempt[key]==='number'?r.attempt[key]+1:'d'.repeat(40);});
  if(location==='candidateManifest') f.expectedCandidateManifestSha256=hash(f.candidateManifest);deny(f);
});
for(const group of ['candidateFiles','evidenceFiles']) {
  for(const action of ['missing','extra','duplicate','corrupt','truncate','symlink','unsafe','unknown-field']) test(`${group} rejects ${action}`,()=>{
    const f=fixture(), files=f[group];
    if(action==='missing')files.pop();if(action==='extra')files.push({...files[0],path:'extra/file'});if(action==='duplicate')files.push(files[0]);
    if(action==='corrupt')files[0].bytes[0]^=1;if(action==='truncate')files[0].bytes=files[0].bytes.subarray(1);
    if(action==='symlink')files[0].mode='120000';if(action==='unsafe')files[0].path='../escape';if(action==='unknown-field')files[0].link='a';deny(f);
  });
}
test('buffer mutation after manifest freeze is rejected',()=>{const f=fixture();f.candidateFiles[0].bytes.fill(65);deny(f);});
for(const key of ['contractBytes','candidateManifest','review']) {
  for(const kind of ['invalid-utf8','truncated','duplicate-key','whitespace','bom','wrong-type']) test(`${key} rejects ${kind}`,()=>{
    const f=fixture();if(kind==='invalid-utf8')f[key]=Buffer.from([0xff]);if(kind==='truncated')f[key]=f[key].subarray(0,-1);
    if(kind==='duplicate-key')f[key]=Buffer.from('{"schema":1,"schema":2}');if(kind==='whitespace')f[key]=Buffer.concat([Buffer.from(' '),f[key]]);
    if(kind==='bom')f[key]=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),f[key]]);if(kind==='wrong-type')f[key]=f[key].toString();deny(f);
  });
}
for(const field of ['verdict','executorPrincipalId','verifierPrincipalId','contractSha256','candidateManifestSha256']) test(`review rejects ${field}`,()=>{
  const f=fixture();change(f,'review',r=>r[field]='incorrect');deny(f);
});
test('same principal denied even with matching payload',()=>{const f=fixture();change(f,'review',r=>r.verifierPrincipalId=principals.executorPrincipalId);assert.throws(()=>validateExecutionEvidence(f,{...principals,verifierPrincipalId:principals.executorPrincipalId}),{code:'ERR_EXECUTION_EVIDENCE'});});
for(const outcome of ['FAIL','SKIPPED','UNKNOWN','pass',true,null]) test(`non-PASS receipt rejected: ${outcome}`,()=>{const f=fixture();const r=JSON.parse(f.evidenceFiles[0].bytes);r.outcome=outcome;f.evidenceFiles[0].bytes=bytes(r);rebindEvidence(f);deny(f);});
for(const field of ['attempt','contractSha256','candidateManifestSha256','id','kind']) test(`receipt rejects substitution ${field}`,()=>{const f=fixture(),r=JSON.parse(f.evidenceFiles[0].bytes);r[field]=field==='attempt'?{...r.attempt,epoch:9}:'wrong';f.evidenceFiles[0].bytes=bytes(r);rebindEvidence(f);deny(f);});
test('duplicate test identity with different file path rejected',()=>{const f=fixture();f.evidenceFiles[1].bytes=Buffer.from(f.evidenceFiles[0].bytes);rebindEvidence(f);deny(f);});
test('invalid UTF8 evidence rejected even after manifest is rebound',()=>{const f=fixture();f.evidenceFiles[0].bytes=Buffer.from([255]);rebindEvidence(f);deny(f);});
test('extra contradictory receipt cannot hide in manifest',()=>{const f=fixture();const r=JSON.parse(f.evidenceFiles[0].bytes);r.outcome='FAIL';f.evidenceFiles.push({path:'evidence/conflict.json',mode:'100644',bytes:bytes(r)});rebindEvidence(f);deny(f);});
for(const value of [0,-1,1.5,'1',true,null,Number.MAX_SAFE_INTEGER+1]) test(`integer strictness ${value}`,()=>{const f=fixture();change(f,'contractBytes',r=>r.context.taskVersion=value);f.expectedContractSha256=hash(f.contractBytes);deny(f);});
for(const path of ['/absolute','a/../b','a/./b','a//b','a\\b','a/','./a','a/%2e','a/é','a\u0000b','a/.git/config']) test(`unsafe candidate path ${JSON.stringify(path)}`,()=>{const f=fixture();change(f,'candidateManifest',r=>r.files[0].path=path);f.expectedCandidateManifestSha256=hash(f.candidateManifest);deny(f);});
test('accessors rejected without invoking them',()=>{const f=fixture();let calls=0;Object.defineProperty(f.attempt,'epoch',{enumerable:true,get(){calls++;return 2;}});deny(f);assert.equal(calls,0);});
test('foreign prototype and symbol fields denied',()=>{const f=fixture();f.attempt=Object.assign(Object.create({}),f.attempt);deny(f);const g=fixture();g.attempt[Symbol('extra')]=1;deny(g);});
test('explicit size and file count caps',()=>{const f=fixture();f.contractBytes=Buffer.alloc(1024*1024+1);deny(f);const g=fixture();g.candidateFiles=Array(1025).fill(g.candidateFiles[0]);deny(g);const h=fixture();h.candidateFiles[0].bytes=Buffer.alloc(8*1024*1024+1);deny(h);});
test('missing or extra top-level inputs and principal labels denied',()=>{const f=fixture();f.extra=true;deny(f);const g=fixture();delete g.review;deny(g);assert.throws(()=>validateExecutionEvidence(fixture(),{...principals,proof:true}),{code:'ERR_EXECUTION_EVIDENCE'});});
test('contract source scope, tests and criteria cannot be empty or duplicated',()=>{for(const key of ['sourceScope','requiredTests','requiredCriteria'])for(const value of [[],['x','x']]){const f=fixture();change(f,'contractBytes',r=>r[key]=value);f.expectedContractSha256=hash(f.contractBytes);deny(f);}});
test('contract and manifest hashes are exact lowercase SHA256',()=>{for(const key of ['expectedContractSha256','expectedCandidateManifestSha256']){const f=fixture();f[key]=f[key].toUpperCase();deny(f);}});
test('case-fold and nonadjacent file/directory collisions denied',()=>{for(const scope of [['A','a'],['a','a-','a/b']]){const f=fixture();change(f,'contractBytes',r=>r.sourceScope=scope);f.expectedContractSha256=hash(f.contractBytes);deny(f);}});
test('canonical lock-set ordering is semantic, duplicate locks denied',()=>{const f=fixture(),expected=validateExecutionEvidence(f,principals);f.attempt={...f.attempt,locks:[...f.attempt.locks].reverse()};assert.deepEqual(validateExecutionEvidence(f,principals),expected);const g=fixture();g.attempt={...g.attempt,locks:['build-os','build-os']};deny(g);});
test('byte totals checked before copying repeated large source buffers',()=>{const f=fixture(),b=Buffer.alloc(8*1024*1024);f.candidateFiles=Array.from({length:5},(_,i)=>({path:`large/f${i}`,mode:'100644',bytes:b}));deny(f);});
test('shared-memory buffers are denied',()=>{const f=fixture();f.contractBytes=Buffer.from(new SharedArrayBuffer(100));deny(f);const g=fixture();g.candidateFiles[0].bytes=Buffer.from(new SharedArrayBuffer(100));deny(g);});
test('direct malformed JSON with rebound hashes exercises parser defenses',()=>{
  for(const content of ['{"schema":1,"schema":2}',' '+fixture().contractBytes.toString(),'{"x":-0}','{"x":1.5}','{"x":"\\ud800"}','{"__proto__":{}}', '['.repeat(22)+'0'+']'.repeat(22)]){
    const f=fixture();f.contractBytes=Buffer.from(content);f.expectedContractSha256=hash(f.contractBytes);deny(f);
  }
});
test('array accessors, holes and added fields are denied without accessor execution',()=>{for(const kind of ['accessor','hole','field']){const f=fixture();let calls=0;if(kind==='accessor')Object.defineProperty(f.candidateFiles,0,{get(){calls++;return {};}});if(kind==='hole')delete f.candidateFiles[0];if(kind==='field')f.candidateFiles.note='x';deny(f);assert.equal(calls,0);}});
test('manifest size and mode fields are strict',()=>{for(const [field,value]of [['size','1'],['size',-1],['size',1.5],['size',8*1024*1024+1],['mode',100644],['sha256','0'.repeat(63)]]){const f=fixture();change(f,'candidateManifest',r=>r.files[0][field]=value);f.expectedCandidateManifestSha256=hash(f.candidateManifest);deny(f);}});
test('all receipt execution context mismatches denied with rebound evidence bytes',()=>{for(const key of Object.keys(fixture().attempt)){const f=fixture(),r=JSON.parse(f.evidenceFiles[0].bytes);r.attempt[key]=key==='locks'?['wrong']:typeof r.attempt[key]==='number'?r.attempt[key]+1:'d'.repeat(40);f.evidenceFiles[0].bytes=bytes(r);rebindEvidence(f);deny(f);}});
test('missing criterion, wrong test kind and unexpected review evidence denied',()=>{const f=fixture();f.evidenceFiles.pop();rebindEvidence(f);deny(f);const g=fixture();const r=JSON.parse(g.evidenceFiles[0].bytes);r.kind='criterion';g.evidenceFiles[0].bytes=bytes(r);rebindEvidence(g);deny(g);const h=fixture();change(h,'review',r=>r.evidenceManifest.push(r.evidenceManifest[0]));deny(h);});
test('noncanonical and duplicate-key evidence denied despite rebound descriptor',()=>{for(const content of [' '+fixture().evidenceFiles[0].bytes.toString(),'{"outcome":"FAIL","outcome":"PASS"}']){const f=fixture();f.evidenceFiles[0].bytes=Buffer.from(content);rebindEvidence(f);deny(f);}});
