import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePlan,createCaseRunner,runCase} from './retained-demo-runtime.mjs';
const PINS=Object.freeze({head:'a'.repeat(40),tree:'b'.repeat(40),buildInventory:'c'.repeat(64)});
const encode=s=>new TextEncoder().encode(s);
function plan(count=2) { return {schema:'veroxa.retained-demo-plan/v1',pins:{...PINS},origin:'http://127.0.0.1:8793',
 cases:Array.from({length:count},(_,i)=>({id:'case'+i,path:'/toy',method:'GET',expectedStatus:200,expectedError:null})),
 limits:{cases:count,requestMs:10,totalMs:30,bodyBytes:64,emptyChunks:2},expiresAt:100}; }
function deferred() { let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject}; }
function fakeClock() {
 let value=0,serial=0;const timers=new Map();
 return {now:()=>value,setTimer:(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:value+ms});return id;},clearTimer:id=>timers.delete(id),
 advance:n=>{value+=n;for(const [id,timer] of [...timers])if(timer.at<=value){timers.delete(id);timer.fn();}},pending:()=>timers.size};
}
function response({status=200,redirected=false,chunks=[encode('toy')],read,cancel=()=>Promise.resolve(),releaseLock=()=>{}}={}) {
 let position=0;return {status,redirected,body:{getReader:()=>({read:read || (()=>Promise.resolve(position<chunks.length?{done:false,value:chunks[position++]}:{done:true,value:undefined})),cancel,releaseLock})}};
}
function setup(request=()=>response(),p=plan()) { const clock=fakeClock();let calls=0;const runner=createCaseRunner(p,PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,request:c=>{calls++;return request(c);}});return {runner,clock,calls:()=>calls}; }
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};

test('inert import exposes functions and missing adapter rejects before any request',()=>{
 assert.equal(typeof validatePlan,'function');assert.equal(typeof createCaseRunner,'function');assert.equal(typeof runCase,'function');
 assert.throws(()=>createCaseRunner(plan(),PINS),TypeError);assert.throws(()=>runCase({},'case0'),TypeError);
});
test('closed plan pins limits IDs expiry and origin reject before request I/O',()=>{
 const cases=[[p=>p.extra=true,'closed_object_required'],[p=>p.pins.head='d'.repeat(40),'pin_mismatch'],[p=>p.pins.extra=true,'closed_object_required'],
 [p=>p.expiresAt=0,'invalid_limit'],[p=>p.origin='https://remote.invalid','invalid_origin'],[p=>p.origin='http://127.0.0.1:99999','invalid_origin'],
 [p=>p.cases[1].id=p.cases[0].id,'invalid_case_id'],[p=>p.cases[0].path='//foreign','invalid_path'],[p=>p.cases[0].path='/%2e%2e','invalid_path'],
 [p=>p.cases[0].extra=true,'closed_object_required'],[p=>p.limits.requestMs=10001,'invalid_limit'],[p=>p.limits.totalMs=480001,'invalid_limit'],
 [p=>p.limits.bodyBytes=524289,'invalid_limit'],[p=>p.limits.emptyChunks=1025,'invalid_limit'],[p=>p.limits.cases=161,'invalid_limit'],
 [p=>p.cases[0].expectedStatus=302,'redirect_expectation'],[p=>p.cases[0].expectedError={},'invalid_expected_error'],[p=>p.cases[0].method='CONNECT','invalid_method']];
 for(const [mutate,reason] of cases) {let calls=0;const p=plan();mutate(p);const clock=fakeClock();
 assert.throws(()=>createCaseRunner(p,PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,request:()=>{calls++;}}),{name:'TypeError',message:reason});assert.equal(calls,0);}
 const clock=fakeClock();const runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,request:()=>response()});assert.equal(runner.state().consumed,0);
});
test('plan accessors/sparse/extra array members rejected without invoking getter',()=>{
 const p=plan();let called=0;Object.defineProperty(p,'origin',{enumerable:true,get(){called++;return 'bad';}});assert.throws(()=>validatePlan(p,PINS,0));assert.equal(called,0);
 const sparse=plan();delete sparse.cases[0];assert.throws(()=>validatePlan(sparse,PINS,0));const extra=plan();extra.cases.extra=1;assert.throws(()=>validatePlan(extra,PINS,0));
});
test('validatePlan copies/freezes nested plan and normal fake response is immutable SIMULATED',async()=>{
 const original=plan();const frozen=validatePlan(original,PINS,0);original.cases[0].path='/changed';assert.equal(frozen.cases[0].path,'/toy');
 assert.ok(Object.isFrozen(frozen)&&Object.isFrozen(frozen.cases)&&Object.isFrozen(frozen.cases[0])&&Object.isFrozen(frozen.pins)&&Object.isFrozen(frozen.limits));
 const h=setup();const result=await runCase(h.runner,'case0');assert.equal(result.outcome,'PASS');assert.equal(result.kind,'SIMULATED');assert.equal(result.pinState,'INPUT_PINS_VALIDATED_NOT_OBSERVED');
 assert.equal(result.bytes,3);assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.cleanup));assert.equal(result.cleanup.pendingCleanup,false);assert.equal(h.clock.pending(),0);
});
test('reservation precedes throwing callback and thrown request cannot be retried',async()=>{
 let runner;const clock=fakeClock();let calls=0;runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,request:()=>{calls++;assert.equal(runner.state().consumed,1);throw Error('fake');}});
 const result=await runner.runCase('case0');assert.equal(result.outcome,'FAIL');assert.equal(result.consumed,1);await runner.runCase('case0');assert.equal(calls,1);
});
test('duplicate and unknown IDs reject with no following request',async()=>{
 const h=setup();await h.runner.runCase('case0');const duplicate=await h.runner.runCase('case0');assert.equal(duplicate.reason,'repeated_case');await h.runner.runCase('case1');assert.equal(h.calls(),1);
 const other=setup();assert.equal((await other.runner.runCase('unknown')).reason,'unknown_case');assert.equal(other.calls(),0);
});
test('concurrent case fences active response and dispatches no second callback',async()=>{
 const pending=deferred(),h=setup(()=>pending.promise);const first=h.runner.runCase('case0');const second=await h.runner.runCase('case1');
 assert.equal(second.reason,'concurrent_case');assert.equal((await first).outcome,'FAIL');pending.resolve(response());await flush();assert.equal(h.calls(),1);
});
test('formerly unbounded response await terminates at injected deadline without settlement',async()=>{
 const pending=deferred(),h=setup(()=>pending.promise);let finished=false;const result=h.runner.runCase('case0').then(v=>{finished=true;return v;});await flush();assert.equal(finished,false);
 h.clock.advance(10);await flush();assert.equal(finished,true,'deadline must terminate before never-settling response');const observed=await result;assert.equal(observed.reason,'deadline');assert.equal(observed.cleanup.requestPending,true);assert.equal(observed.cleanup.pendingCleanup,true);assert.equal(h.calls(),1);
});
test('never-settling complete-body read shares response acquisition deadline',async()=>{
 const pending=deferred(),h=setup(()=>response({read:()=>pending.promise}));let finished=false;const result=h.runner.runCase('case0').then(v=>{finished=true;return v;});await flush();assert.equal(finished,false);
 h.clock.advance(10);const observed=await result;assert.equal(observed.reason,'deadline');assert.equal(observed.cleanup.readPending,true);assert.equal(observed.cleanup.pendingCleanup,true);
});
test('time spent acquiring response reduces remaining body deadline',async()=>{
 const acquire=deferred(),body=deferred(),h=setup(()=>acquire.promise);const result=h.runner.runCase('case0');h.clock.advance(7);acquire.resolve(response({read:()=>body.promise}));await flush();h.clock.advance(3);
 assert.equal((await result).reason,'deadline');
});
test('late response success cannot inspect body or advance; late rejection observed',async()=>{
 for(const reject of [false,true]) {const late=deferred(),h=setup(()=>late.promise);const run=h.runner.runCase('case0');h.clock.advance(10);const result=await run;
 let touched=0;if(reject)late.reject(Error('late'));else {const item={};Object.defineProperty(item,'body',{get(){touched++;throw Error('must not inspect');}});late.resolve(item);}
 await flush();assert.equal(touched,0);assert.equal(result.outcome,'FAIL');assert.equal((await h.runner.runCase('case1')).outcome,'FAIL');assert.equal(h.calls(),1);}
});
test('late body success/rejection cannot read chunk properties or accept',async()=>{
 for(const reject of [false,true]) {const late=deferred(),h=setup(()=>response({read:()=>late.promise}));const run=h.runner.runCase('case0');await flush();h.clock.advance(10);const result=await run;
 let touched=0;if(reject)late.reject(Error('late'));else {const item={};Object.defineProperty(item,'done',{get(){touched++;throw Error('late chunk');}});late.resolve(item);}
 await flush();assert.equal(touched,0);assert.equal(result.outcome,'FAIL');assert.equal(result.cleanup.readPending,true);assert.equal(h.calls(),1);}
});
test('one outstanding body read; byte overflow and malformed chunk fail closed',async()=>{
 for(const options of [{chunks:[new Uint8Array(65)]},{chunks:['bad']},{read:()=>({done:'false',value:new Uint8Array()})},{read:()=>({done:true,value:new Uint8Array()})}]) {
 const h=setup(()=>response(options));assert.equal((await h.runner.runCase('case0')).outcome,'FAIL');assert.equal((await h.runner.runCase('case1')).outcome,'FAIL');assert.equal(h.calls(),1);}
 let reads=0;const pending=deferred(),h=setup(()=>response({read:()=>{reads++;return pending.promise;}}));const run=h.runner.runCase('case0');await flush();assert.equal(reads,1);h.clock.advance(10);await run;
});
test('empty chunks are bounded and all positive bytes count toward cap',async()=>{
 const h=setup(()=>response({chunks:[new Uint8Array(),new Uint8Array(),new Uint8Array()]}));assert.equal((await h.runner.runCase('case0')).reason,'empty_chunk_limit');
 const p=plan();p.limits.bodyBytes=3;const exact=setup(()=>response({chunks:[encode('a'),encode('bc')]}),p);assert.equal((await exact.runner.runCase('case0')).outcome,'PASS');
});
test('total deadline and case exhaustion prohibit subsequent dispatch',async()=>{
 const p=plan();p.limits.totalMs=5;const h=setup(undefined,p);await h.runner.runCase('case0');h.clock.advance(5);assert.equal((await h.runner.runCase('case1')).reason,'total_deadline');assert.equal(h.calls(),1);
 const one=setup(undefined,plan(1));assert.equal((await one.runner.runCase('case0')).outcome,'PASS');assert.equal((await one.runner.runCase('case0')).reason,'post_terminal');assert.equal(one.calls(),1);
});
test('redirects never follow; malformed response and reader reject',async()=>{
 for(const item of [response({status:302}),response({redirected:true}),{status:200,redirected:false,body:null},{status:200,redirected:false,body:{getReader:()=>({read:1,cancel(){},releaseLock(){}})}}]) {
 const h=setup(()=>item);assert.equal((await h.runner.runCase('case0')).outcome,'FAIL');assert.equal(h.calls(),1);}
});
test('expected negative does not excuse following unexpected 503 or allow third dispatch',async()=>{
 const p=plan(3);p.cases[0].expectedStatus=403;p.cases[0].expectedError='denied';let calls=0;
 const h=setup(()=>++calls===1?response({status:403,chunks:[encode('{"error":"denied"}')]}):response({status:503}),p);
 assert.equal((await h.runner.runCase('case0')).outcome,'PASS');assert.equal((await h.runner.runCase('case1')).reason,'unexpected_status');assert.equal((await h.runner.runCase('case2')).outcome,'FAIL');assert.equal(h.calls(),2);
});
test('wrong error/invalid JSON/read rejection/clock reversal all fail closed',async()=>{
 for(const chunks of [[encode('{"error":"different"}')],[encode('invalid')]]) {const p=plan();p.cases[0].expectedError='denied';const h=setup(()=>response({chunks}),p);assert.equal((await h.runner.runCase('case0')).outcome,'FAIL');}
 const h=setup(()=>response({read:()=>Promise.reject(Error('fake read'))}));assert.equal((await h.runner.runCase('case0')).reason,'read_failed');
 const clock=fakeClock();let n=1;const runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,now:()=>n--,request:()=>response()});assert.equal((await runner.runCase('case0')).outcome,'FAIL');
});
test('stuck cancellation does not stall completion or claim cleanup',async()=>{
 let calls=0;const h=setup(()=>response({chunks:[new Uint8Array(65)],cancel:()=>{calls++;return new Promise(()=>{});}}));const result=await h.runner.runCase('case0');
 assert.equal(result.outcome,'FAIL');assert.equal(result.cleanup.cancelPending,true);assert.equal(result.cleanup.pendingCleanup,true);assert.equal(calls,1);assert.equal(h.clock.pending(),0);
});
test('timer cleanup/release failure cannot emit success',async()=>{
 const clock=fakeClock();const runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,clearTimer:()=>{throw Error('fake clear');},request:()=>response()});assert.equal((await runner.runCase('case0')).outcome,'FAIL');
 const h=setup(()=>response({releaseLock:()=>{throw Error('fake release');}}));assert.equal((await h.runner.runCase('case0')).reason,'release_failed');
});

test('deadline firing synchronously inside request callback cannot leave response wait unbounded',async()=>{
 const pending=deferred(),clock=fakeClock();const runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,
 request:()=>{clock.advance(10);return pending.promise;}});let finished=false;
 const result=runner.runCase('case0').then(value=>{finished=true;return value;});await flush();assert.equal(finished,true,'already-fired deadline must wake response wait');
 assert.equal((await result).reason,'deadline');pending.reject(Error('late observed'));await flush();
});
test('deadline firing synchronously inside read callback cannot leave body wait unbounded',async()=>{
 const pending=deferred(),clock=fakeClock();const runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,
 request:()=>response({read:()=>{clock.advance(10);return pending.promise;}})});let finished=false;
 const result=runner.runCase('case0').then(value=>{finished=true;return value;});await flush();assert.equal(finished,true,'already-fired deadline must wake body wait');
 assert.equal((await result).reason,'deadline');pending.reject(Error('late observed'));await flush();
});
test('reentrant concurrent halt before wait installation still wakes first case',async()=>{
 const pending=deferred(),clock=fakeClock();let runner,calls=0,second;runner=createCaseRunner(plan(),PINS,{now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,
 request:()=>{calls++;second=runner.runCase('case1');return pending.promise;}});let finished=false;
 const result=runner.runCase('case0').then(value=>{finished=true;return value;});await flush();assert.equal(finished,true);
 assert.equal((await result).outcome,'FAIL');assert.equal((await second).reason,'concurrent_case');assert.equal(calls,1);pending.reject(Error('late'));await flush();
});
test('expected null error rejects every recognized non-null JSON error and preserves opaque bodies',async()=>{
 for(const error of ['surprise',503,false,{},[]]) {const h=setup(()=>response({chunks:[encode(JSON.stringify({error}))]}));assert.equal((await h.runner.runCase('case0')).reason,'unexpected_error');assert.equal(h.calls(),1);}
 for(const chunks of [[encode('{"error":null}')],[encode('{"ok":true}')],[new Uint8Array([255])],[encode('opaque')]]) {const h=setup(()=>response({chunks}));assert.equal((await h.runner.runCase('case0')).outcome,'PASS');}
});
