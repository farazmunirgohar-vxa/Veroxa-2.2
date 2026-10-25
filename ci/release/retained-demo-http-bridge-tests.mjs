import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpBridge} from './retained-demo-http-bridge.mjs';
import {createCaseRunner} from './retained-demo-runtime.mjs';
const ORIGIN='http://127.0.0.1:8793';
const bytes=s=>new TextEncoder().encode(s);
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
async function flush(){for(let i=0;i<12;i++)await Promise.resolve();}
function config(count=2){return Array.from({length:count},(_,i)=>({id:'case'+i,path:'/toy?x='+i,method:'GET',headers:{accept:'application/json'},body:null}));}
function input(c){return {origin:ORIGIN,id:c.id,path:c.path,method:c.method,expectedStatus:200,expectedError:null};}
function native({status=200,redirected=false,chunks=[bytes('{"ok":true}')],read,cancel,releaseLock,bodyNull=false}={}){
  const counts={getReader:0,read:0,cancel:0,release:0,bodyCancel:0};let index=0;
  class Reader {read(){assert.equal(this,reader);counts.read++;return read?read():Promise.resolve(index<chunks.length?{done:false,value:chunks[index++]}:{done:true,value:undefined});}
    cancel(){assert.equal(this,reader);counts.cancel++;return cancel?cancel():Promise.resolve();}
    releaseLock(){assert.equal(this,reader);counts.release++;if(releaseLock)return releaseLock();}}
  const reader=new Reader();
  class Body {getReader(){assert.equal(this,body);counts.getReader++;return reader;}cancel(){assert.equal(this,body);counts.bodyCancel++;return cancel?cancel():Promise.resolve();}}
  const body=new Body();
  class Response {get status(){return status;}get redirected(){return redirected;}get body(){return bodyNull?null:body;}}
  return {response:new Response(),counts,reader,body};
}
function setup(fetchImpl=()=>native().response,cases=config(),makeController){let calls=0,aborts=0;const signals=[];
  const bridge=createHttpBridge({origin:ORIGIN,cases,fetchImpl:(...args)=>{calls++;return fetchImpl(...args);},makeController:makeController||(()=>{const signal={aborted:false};signals.push(signal);return {signal,abort(){aborts++;signal.aborted=true;}};})});
  return {bridge,cases,calls:()=>calls,aborts:()=>aborts,signals};}
async function consume(response){const r=response.body.getReader();for(;;){const p=await r.read();if(p.done)break;}r.releaseLock();}

test('factory and import are inert; closed interface and native-shaped projection integrate',async()=>{
  const n=native(),h=setup(()=>n.response);assert.equal(h.calls(),0);assert.equal(h.aborts(),0);
  assert.deepEqual(Object.keys(h.bridge),['request','finish','close','state']);assert.ok(Object.isFrozen(h.bridge));
  const response=await h.bridge.request(input(h.cases[0]));assert.deepEqual(Object.keys(response),['status','redirected','body']);
  assert.equal(n.counts.read,0);await consume(response);assert.equal(n.counts.release,1);assert.equal(n.counts.getReader,1);
  assert.equal(h.bridge.finish('case0').active,false);assert.equal(h.bridge.state().nativeCleanup,'NOT_QUALIFIED');
  await consume(await h.bridge.request(input(h.cases[1])));h.bridge.finish('case1');assert.equal(h.calls(),2);
});
test('preset POST payload and headers are privately copied at factory and dispatch',async()=>{
  const cases=config();cases[0].method='POST';cases[0].body=bytes('abc');cases[0].headers={'content-type':'text/plain'};const seen=[];
  const h=setup((url,options)=>{seen.push([url,options]);options.body[0]=120;return native().response;},cases);
  cases[0].body[1]=120;cases[0].headers['content-type']='changed';cases[0].path='/changed';
  const q={origin:ORIGIN,id:'case0',path:'/toy?x=0',method:'POST',expectedStatus:200,expectedError:null};
  await consume(await h.bridge.request(q));h.bridge.finish('case0');
  const [url,o]=seen[0];assert.equal(url,ORIGIN+'/toy?x=0');assert.equal(o.method,'POST');assert.deepEqual([...o.body],[120,98,99]);
  assert.deepEqual(o.headers,{'content-type':'text/plain'});assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');assert.equal(o.signal,h.signals[0]);
  assert.deepEqual(Object.keys(o).sort(),['body','credentials','headers','method','redirect','signal']);
});
test('configuration rejects extra keys accessors sparse arrays and bad injection without callback',()=>{
  let touched=0;const o={origin:ORIGIN,cases:config(),fetchImpl:()=>{touched++;},makeController:()=>{touched++;}};
  for(const change of [x=>x.extra=1,x=>x.fetchImpl=null,x=>x.cases[0].extra=1,x=>delete x.cases[0],x=>x.cases.extra=1,
    x=>Object.defineProperty(x,'origin',{enumerable:true,get(){touched++;return ORIGIN;}}),
    x=>Object.defineProperty(x.cases[0],'path',{enumerable:true,get(){touched++;return '/toy';}})]){
    const x={...o,cases:config()};change(x);assert.throws(()=>createHttpBridge(x),TypeError);}
  assert.equal(touched,0);
});
test('origin path method id body header limits reject before callbacks',()=>{
  let calls=0;const make=cases=>({origin:ORIGIN,cases,fetchImpl:()=>calls++,makeController:()=>calls++});
  for(const origin of ['https://127.0.0.1:8','http://localhost:8','http://127.0.0.1:0','http://127.0.0.1:65536',ORIGIN+'/',ORIGIN+'@remote.invalid'])assert.throws(()=>createHttpBridge({...make(config()),origin}),{message:'invalid_origin'});
  for(const path of ['//remote','/../x','/%2e','/%2F','/%5c','/x#y','/x\\y','/'+'a'.repeat(2048),'/%41']){
    const c=config();c[0].path=path;
    if(path==='/%41') {const h=createHttpBridge(make(c));assert.ok(h);}
    else assert.throws(()=>createHttpBridge(make(c)),TypeError);
  }
  for(const mutate of [c=>c[0].method='PUT',c=>c[0].id='Bad',c=>c[1].id=c[0].id,c=>c[0].body=bytes('GET body'),c=>c[0].body='text',
    c=>{c[0].method='POST';c[0].body=new Uint8Array(524289);},c=>c[0].headers.authorization='secret',c=>c[0].headers.Accept='json',c=>c[0].headers.accept='a\r\nb',
    c=>c[0].headers.accept='a'.repeat(1025),c=>Object.defineProperty(c[0].headers,'accept',{enumerable:true,get(){calls++;return 'json';}})]){
    const c=config();mutate(c);assert.throws(()=>createHttpBridge(make(c)),TypeError);
  }
  const many=config(161);assert.throws(()=>createHttpBridge(make(many)),{message:'invalid_cases'});
  const headers=config(9);for(const c of headers)c.headers={accept:'x'.repeat(1024)};assert.throws(()=>createHttpBridge(make(headers)),{message:'header_limit'});
  const aggregate=config();for(const c of aggregate){c.method='POST';c.body=new Uint8Array(262145);}assert.throws(()=>createHttpBridge(make(aggregate)),{message:'body_limit'});
  assert.equal(calls,0);
});
test('request is closed data and exact identity and expectations reject before callback',()=>{
  for(const mutate of [q=>q.origin='http://127.0.0.1:8794',q=>q.path='/other',q=>q.method='POST',q=>q.id='unknown',q=>q.headers={},q=>q.expectedStatus=302,q=>q.expectedError={},
    q=>Object.defineProperty(q,'origin',{enumerable:true,get(){throw Error('getter must not run');}})]) {
    const h=setup(),q=input(h.cases[0]);mutate(q);assert.throws(()=>h.bridge.request(q),TypeError);assert.equal(h.calls(),0);assert.equal(h.aborts(),0);assert.equal(h.bridge.state().terminal,true);
  }
});
test('reservation precedes controller callback throws and reentrancy',()=>{
  let bridge,calls=0;const cases=config();bridge=createHttpBridge({origin:ORIGIN,cases,fetchImpl(){calls++;},makeController(){assert.equal(bridge.state().consumed,1);throw Error('factory');}});
  assert.throws(()=>bridge.request(input(cases[0])),/factory/);assert.equal(calls,0);assert.equal(bridge.state().terminal,true);assert.throws(()=>bridge.request(input(cases[0])),/closed/);
  let reentrant;reentrant=createHttpBridge({origin:ORIGIN,cases,fetchImpl(){calls++;},makeController(){assert.throws(()=>reentrant.request(input(cases[1])),/concurrent_request/);return {signal:{},abort(){}};}});
  assert.throws(()=>reentrant.request(input(cases[0])),/closed/);assert.equal(calls,0);
});
test('throwing/rejected fetch consumes once aborts and never retries',async()=>{
  for(const fetchImpl of [()=>{throw Error('fetch');},()=>Promise.reject(Error('fetch'))]){
    const h=setup(fetchImpl);await assert.rejects(async()=>h.bridge.request(input(h.cases[0])),/fetch/);assert.equal(h.calls(),1);assert.equal(h.aborts(),1);
    h.bridge.close();assert.equal(h.aborts(),1);assert.throws(()=>h.bridge.request(input(h.cases[0])),/closed/);
  }
});
test('concurrency is terminal and finish is mandatory even after reader release',async()=>{
  const h=setup(),response=await h.bridge.request(input(h.cases[0]));await consume(response);
  assert.throws(()=>h.bridge.request(input(h.cases[1])),/concurrent_request/);assert.equal(h.calls(),1);assert.equal(h.bridge.state().terminal,true);
  const other=setup();await consume(await other.bridge.request(input(other.cases[0])));other.bridge.finish('case0');
  assert.throws(()=>other.bridge.request(input(other.cases[0])),/repeated_case/);assert.equal(other.calls(),1);
});
test('wrong finish closes the lane and unread body is cancelled without acquiring reader',async()=>{
  const n=native(),h=setup(()=>n.response);await h.bridge.request(input(h.cases[0]));const s=h.bridge.finish('wrong');assert.equal(s.terminal,true);
  assert.equal(n.counts.getReader,0);assert.equal(n.counts.bodyCancel,1);h.bridge.close();assert.equal(n.counts.bodyCancel,1);await flush();assert.equal(h.bridge.state().pending.cancel,false);
});
test('redirect and malformed response reject while retaining unread-body cleanup',async()=>{
  for(const options of [{status:302},{redirected:true},{status:99},{redirected:'false'}]){
    const n=native(options),h=setup(()=>n.response);await assert.rejects(h.bridge.request(input(h.cases[0])),TypeError);assert.equal(n.counts.bodyCancel,1);assert.equal(n.counts.getReader,0);
  }
  const h=setup(()=>({status:200,redirected:false,body:{}}));await assert.rejects(h.bridge.request(input(h.cases[0])),/invalid_body/);assert.equal(h.bridge.state().terminal,true);
});
test('null body projects a closed empty reader with safe completion',async()=>{
  const h=setup(()=>native({bodyNull:true}).response),response=await h.bridge.request(input(h.cases[0]));const r=response.body.getReader();
  assert.deepEqual(Object.keys(r),['read','cancel','releaseLock']);assert.deepEqual(await r.read(),{done:true,value:undefined});r.releaseLock();assert.equal(h.bridge.finish('case0').active,false);
});
test('one reader and one outstanding read; premature release fails closed',async()=>{
  const pending=deferred(),n=native({read:()=>pending.promise}),h=setup(()=>n.response),res=await h.bridge.request(input(h.cases[0])),r=res.body.getReader();
  const reading=r.read();assert.throws(()=>r.read(),/read_not_available/);assert.equal(n.counts.read,1);assert.equal(h.bridge.state().pending.read,true);
  pending.reject(Error('late read'));await assert.rejects(reading);await flush();assert.equal(h.bridge.state().pending.read,false);
  const h2=setup(()=>native().response),res2=await h2.bridge.request(input(h2.cases[0]));res2.body.getReader();assert.throws(()=>res2.body.getReader(),/reader_not_available/);
  const pending2=deferred(),h3=setup(()=>native({read:()=>pending2.promise}).response),r3=(await h3.bridge.request(input(h3.cases[0]))).body.getReader(),reading3=r3.read();
  assert.throws(()=>r3.releaseLock(),/release_while_reading/);pending2.resolve({done:true,value:undefined});await assert.rejects(reading3);
});
test('stream chunks preserve Uint8Array identity and malformed chunks fail',async()=>{
  const chunk=bytes('abc'),h=setup(()=>native({chunks:[chunk]}).response),r=(await h.bridge.request(input(h.cases[0]))).body.getReader();assert.equal((await r.read()).value,chunk);assert.deepEqual(await r.read(),{done:true,value:undefined});r.releaseLock();h.bridge.finish('case0');
  for(const part of [{done:'false',value:chunk},{done:false,value:'bad'},{done:true,value:chunk},{done:true,value:undefined,extra:1}]) {
    const x=setup(()=>native({read:()=>part}).response),reader=(await x.bridge.request(input(x.cases[0]))).body.getReader();await assert.rejects(reader.read(),TypeError);assert.equal(x.bridge.state().terminal,true);
  }
});
test('reader cancellation and release preserve receivers and remain non-successful cleanup observations',async()=>{
  const n=native(),h=setup(()=>n.response),r=(await h.bridge.request(input(h.cases[0]))).body.getReader();await r.cancel();assert.throws(()=>r.releaseLock(),/closed/);
  assert.equal(n.counts.cancel,1);assert.equal(n.counts.release,1);assert.equal(h.aborts(),1);h.bridge.close();assert.equal(n.counts.cancel,1);assert.equal(h.bridge.state().terminal,true);
});
test('close pending fetch observes late success and cancels unread body without new reader',async()=>{
  const pending=deferred(),n=native(),h=setup(()=>pending.promise),fetching=h.bridge.request(input(h.cases[0]));h.bridge.close();assert.equal(h.bridge.state().pending.fetch,true);
  pending.resolve(n.response);await assert.rejects(fetching,/closed/);await flush();assert.equal(n.counts.bodyCancel,1);assert.equal(n.counts.getReader,0);assert.equal(h.aborts(),1);assert.equal(h.bridge.state().pending.fetch,false);
});
test('close pending fetch observes late rejection; no callback after closure',async()=>{
  const pending=deferred(),h=setup(()=>pending.promise),fetching=h.bridge.request(input(h.cases[0]));h.bridge.close();pending.reject(Error('late'));await assert.rejects(fetching,/late/);await flush();
  assert.equal(h.bridge.state().pending.fetch,false);assert.throws(()=>h.bridge.request(input(h.cases[1])),/closed/);assert.equal(h.calls(),1);
});
test('stuck and rejected cancellation remain explicit and never permit another request',async()=>{
  const stuck=deferred(),n=native({cancel:()=>stuck.promise}),h=setup(()=>n.response);await h.bridge.request(input(h.cases[0]));h.bridge.finish('case0');
  assert.equal(h.bridge.state().pending.cancel,true);assert.throws(()=>h.bridge.request(input(h.cases[1])),/closed/);assert.equal(n.counts.bodyCancel,1);h.bridge.close();assert.equal(n.counts.bodyCancel,1);
  stuck.reject(Error('cancel'));await flush();assert.equal(h.bridge.state().pending.cancel,false);assert.ok(h.bridge.state().errors.includes('cancel_failed'));
  const x=setup(()=>native({cancel:()=>{throw Error('cancel');}}).response);await x.bridge.request(input(x.cases[0]));assert.equal(x.bridge.close().terminal,true);assert.ok(x.bridge.state().errors.includes('cancel_failed'));
});
test('abort/release failure stays explicit and cannot advance lane',async()=>{
  const h=setup(()=>native().response,config(),()=>({signal:{},abort(){throw Error('abort');}}));await h.bridge.request(input(h.cases[0]));h.bridge.close();assert.ok(h.bridge.state().errors.includes('abort_failed'));
  const n=native({releaseLock:()=>{throw Error('release');}}),x=setup(()=>n.response),r=(await x.bridge.request(input(x.cases[0]))).body.getReader();while(!(await r.read()).done){}assert.throws(()=>r.releaseLock(),/release_failed/);assert.equal(x.bridge.finish('case0').terminal,true);assert.equal(n.counts.release,1);
});
test('core success integrates with owner finally finish and keeps simulated pins',async()=>{
  const h=setup(),pins={head:'a'.repeat(40),tree:'b'.repeat(40),buildInventory:'c'.repeat(64)},plan={schema:'veroxa.retained-demo-plan/v1',pins,origin:ORIGIN,
    cases:h.cases.map(c=>({id:c.id,path:c.path,method:c.method,expectedStatus:200,expectedError:null})),limits:{cases:2,requestMs:10,totalMs:30,bodyBytes:64,emptyChunks:2},expiresAt:100};
  let now=0,serial=0;const timers=new Map();const runner=createCaseRunner(plan,pins,{request:h.bridge.request,now:()=>now,setTimer:(f,ms)=>{const id=++serial;timers.set(id,{f,at:now+ms});return id;},clearTimer:id=>timers.delete(id)});
  for(const c of h.cases){let result;try{result=await runner.runCase(c.id);}finally{h.bridge.finish(c.id);}assert.equal(result.outcome,'PASS');assert.equal(result.kind,'SIMULATED');assert.equal(result.pinState,'INPUT_PINS_VALIDATED_NOT_OBSERVED');}
  h.bridge.close();assert.equal(timers.size,0);assert.equal(h.bridge.state().active,false);assert.equal(h.calls(),2);
});
test('core deadline alone does not abort: owner finally finish/close reports pending cleanup',async()=>{
  const pending=deferred(),h=setup(()=>pending.promise),pins={head:'a'.repeat(40),tree:'b'.repeat(40),buildInventory:'c'.repeat(64)};
  const plan={schema:'veroxa.retained-demo-plan/v1',pins,origin:ORIGIN,cases:h.cases.map(c=>({id:c.id,path:c.path,method:c.method,expectedStatus:200,expectedError:null})),limits:{cases:2,requestMs:10,totalMs:30,bodyBytes:64,emptyChunks:2},expiresAt:100};
  let now=0,timer;const runner=createCaseRunner(plan,pins,{request:h.bridge.request,now:()=>now,setTimer:f=>{timer=f;return 1;},clearTimer:()=>{}});
  const run=runner.runCase('case0');await flush();now=10;timer();const result=await run;assert.equal(result.reason,'deadline');assert.equal(h.aborts(),0);
  h.bridge.finish('case0');h.bridge.close();assert.equal(h.aborts(),1);assert.equal(h.bridge.state().pending.fetch,true);assert.equal(h.bridge.state().nativeCleanup,'NOT_QUALIFIED');
  pending.reject(Error('late observed'));await flush();assert.equal(h.bridge.state().pending.fetch,false);assert.equal(h.calls(),1);
});
test('core unexpected status leaves body unread; owner finalizer cancels it',async()=>{
  const n=native({status:503}),h=setup(()=>n.response),pins={head:'a'.repeat(40),tree:'b'.repeat(40),buildInventory:'c'.repeat(64)};
  const runner=createCaseRunner({schema:'veroxa.retained-demo-plan/v1',pins,origin:ORIGIN,cases:[{id:'case0',path:'/toy?x=0',method:'GET',expectedStatus:200,expectedError:null}],limits:{cases:1,requestMs:10,totalMs:30,bodyBytes:64,emptyChunks:2},expiresAt:100},pins,{request:h.bridge.request,now:()=>0,setTimer:()=>1,clearTimer:()=>{}});
  let result;try{result=await runner.runCase('case0');}finally{h.bridge.finish('case0');}assert.equal(result.reason,'unexpected_status');assert.equal(n.counts.read,0);assert.equal(n.counts.getReader,0);assert.equal(n.counts.bodyCancel,1);
});
test('oversized intrinsic body is rejected before any private copy allocation',()=>{
  const Original=globalThis.Uint8Array,oversized=new Original(524289),cases=config();cases[0].method='POST';cases[0].body=oversized;
  // A constructor spy is pure fake instrumentation; always restore the intrinsic.
  let constructions=0;globalThis.Uint8Array=new Proxy(Original,{construct(target,args,newTarget){constructions++;return Reflect.construct(target,args,newTarget);}});
  try {assert.throws(()=>setup(undefined,cases),{message:'body_limit'});assert.equal(constructions,0);}
  finally {globalThis.Uint8Array=Original;}
});
test('intrinsic body length ignores caller byteLength shadow and no iterator is consumed',async()=>{
  const body=bytes('abc');Object.defineProperty(body,'byteLength',{value:0});Object.defineProperty(body,Symbol.iterator,{value(){throw Error('must not iterate');}});
  const cases=config();cases[0].method='POST';cases[0].body=body;let seen;
  const h=setup((url,o)=>{seen=o.body;return native().response;},cases);await consume(await h.bridge.request(input(cases[0])));h.bridge.finish('case0');assert.deepEqual([...seen],[97,98,99]);
});
test('reentrant getReader close rejects acquisition and cancels the acquired reader once',async()=>{
  let bridge,readerCancels=0,bodyCancels=0,reads=0;
  const reader={read(){reads++;return {done:true,value:undefined};},cancel(){readerCancels++;return Promise.resolve();},releaseLock(){}};
  const body={getReader(){bridge.close();return reader;},cancel(){bodyCancels++;return Promise.resolve();}};
  const h=setup(()=>({status:200,redirected:false,body}));bridge=h.bridge;const res=await bridge.request(input(h.cases[0]));
  assert.throws(()=>res.body.getReader(),/invalid_reader/);await flush();assert.equal(reads,0);assert.equal(readerCancels,1);assert.equal(bodyCancels,0);assert.equal(bridge.state().terminal,true);
});
test('reentrant read close cannot return a successful chunk or advance',async()=>{
  let bridge;const h=setup(()=>native({read:()=>{bridge.close();return {done:true,value:undefined};}}).response);bridge=h.bridge;
  const r=(await bridge.request(input(h.cases[0]))).body.getReader();await assert.rejects(r.read(),/closed/);assert.equal(bridge.finish('case0').terminal,true);assert.equal(h.calls(),1);
});
test('reentrant release close prevents a core PASS',async()=>{
  let bridge;const h=setup(()=>native({releaseLock:()=>bridge.close()}).response);bridge=h.bridge;
  const pins={head:'a'.repeat(40),tree:'b'.repeat(40),buildInventory:'c'.repeat(64)},runner=createCaseRunner({schema:'veroxa.retained-demo-plan/v1',pins,origin:ORIGIN,
    cases:[{id:'case0',path:'/toy?x=0',method:'GET',expectedStatus:200,expectedError:null}],limits:{cases:1,requestMs:10,totalMs:30,bodyBytes:64,emptyChunks:2},expiresAt:100},pins,
    {request:bridge.request,now:()=>0,setTimer:()=>1,clearTimer:()=>{}});
  const result=await runner.runCase('case0');bridge.finish('case0');assert.equal(result.outcome,'FAIL');assert.equal(bridge.state().released,false);assert.ok(bridge.state().errors.includes('release_failed'));
});
test('rejected Promise controller and reader factory products are observed and rejected',async()=>{
  const h=setup(()=>native().response,config(),()=>Promise.reject(Error('async controller')));
  assert.throws(()=>h.bridge.request(input(h.cases[0])),/async_controller/);assert.equal(h.calls(),0);await flush();
  const body={getReader(){return Promise.reject(Error('async reader'));},cancel(){return Promise.resolve();}},x=setup(()=>({status:200,redirected:false,body}));
  const res=await x.bridge.request(input(x.cases[0]));assert.throws(()=>res.body.getReader(),/invalid_reader/);await flush();assert.equal(x.bridge.state().terminal,true);
});
test('async abort/release products are observed explicit failures, not successful cleanup',async()=>{
  const h=setup(()=>native().response,config(),()=>({signal:{},abort(){return Promise.reject(Error('async abort'));}}));await h.bridge.request(input(h.cases[0]));h.bridge.close();await flush();assert.ok(h.bridge.state().errors.includes('abort_failed'));
  const x=setup(()=>native({releaseLock:()=>Promise.reject(Error('async release'))}).response),r=(await x.bridge.request(input(x.cases[0]))).body.getReader();while(!(await r.read()).done){}
  assert.throws(()=>r.releaseLock(),/release_failed/);await flush();assert.equal(x.bridge.state().released,false);assert.equal(x.bridge.finish('case0').terminal,true);
});


test('normative readable cancellation closes before later settlement and precedes abort on overflow',async()=>{
 const events=[],settlement=deferred();let stream='readable';
 const n=native({chunks:[new Uint8Array(65)],cancel(){events.push('cancel');if(stream==='errored')return Promise.reject(Error('stored_abort'));stream='closed';return settlement.promise;},releaseLock(){events.push('release');}});
 const h=setup(()=>n.response,config(1),()=>({signal:{},abort(){events.push('abort');if(stream==='readable')stream='errored';}}));
 const pins={head:'a'.repeat(40),tree:'b'.repeat(40),buildInventory:'c'.repeat(64)};
 const plan={schema:'veroxa.retained-demo-plan/v1',pins,origin:ORIGIN,cases:[{id:'case0',path:h.cases[0].path,method:'GET',expectedStatus:200,expectedError:null}],limits:{cases:1,requestMs:10,totalMs:30,bodyBytes:64,emptyChunks:2},expiresAt:100};
 const runner=createCaseRunner(plan,pins,{request:h.bridge.request,now:()=>0,setTimer:()=>1,clearTimer(){}});
 const result=await runner.runCase('case0');
 assert.equal(result.outcome,'FAIL');assert.equal(result.reason,'body_overflow');assert.equal(result.kind,'SIMULATED');
 assert.deepEqual(events,['cancel','abort']);assert.equal(stream,'closed');assert.equal(h.bridge.state().pending.cancel,true);assert.equal(n.counts.release,0);
 h.bridge.finish('case0');h.bridge.close();assert.equal(n.counts.cancel,1);assert.equal(events.filter(x=>x==='abort').length,1);
 settlement.resolve();await flush();
 assert.deepEqual(events,['cancel','abort','release']);assert.equal(h.bridge.state().released,true);assert.equal(h.bridge.state().pending.cancel,false);
 assert.ok(h.bridge.state().errors.includes('reader_cancelled'));assert.ok(!h.bridge.state().errors.includes('cancel_failed'));
 assert.equal(h.bridge.state().terminal,true);assert.equal(h.bridge.state().nativeCleanup,'NOT_QUALIFIED');assert.throws(()=>h.bridge.request(input(h.cases[0])),/closed/);
});

test('genuine cancellation rejection releases an idle owned reader without blessing cancellation',async()=>{
 const n=native({cancel:()=>Promise.reject(Error('genuine_cancel_failure'))}),h=setup(()=>n.response);
 (await h.bridge.request(input(h.cases[0]))).body.getReader();h.bridge.close();await flush();
 assert.equal(n.counts.cancel,1);assert.equal(n.counts.release,1);assert.equal(h.bridge.state().released,true);
 assert.ok(h.bridge.state().errors.includes('cancel_failed'));assert.equal(h.bridge.state().terminal,true);assert.equal(h.bridge.state().nativeCleanup,'NOT_QUALIFIED');
 assert.throws(()=>h.bridge.request(input(h.cases[1])),/closed/);assert.equal(h.calls(),1);
});

test('rejected cancellation waits for both fulfilled and rejected late reads before reader release',async()=>{
 for(const rejectRead of [false,true]){
  const pending=deferred(),n=native({read:()=>pending.promise,cancel:()=>Promise.reject(Error('genuine_cancel_failure'))}),h=setup(()=>n.response);
  const reader=(await h.bridge.request(input(h.cases[0]))).body.getReader(),reading=reader.read();
  const rejected=assert.rejects(reading,rejectRead?/late_read/:/closed/);
  h.bridge.close();await flush();assert.equal(n.counts.release,0);assert.equal(h.bridge.state().pending.read,true);
  assert.ok(h.bridge.state().errors.includes('cancel_failed'));assert.equal(h.bridge.state().pending.cancel,false);
  if(rejectRead)pending.reject(Error('late_read'));else pending.resolve({done:false,value:bytes('late')});
  await rejected;await flush();assert.equal(n.counts.release,1);assert.equal(h.bridge.state().released,true);
  assert.equal(h.bridge.state().pending.read,false);assert.ok(h.bridge.state().errors.includes('cancel_failed'));
  if(rejectRead)assert.ok(h.bridge.state().errors.includes('read_failed'));else assert.ok(h.bridge.state().errors.includes('closed'));
  assert.equal(h.bridge.state().terminal,true);assert.equal(h.bridge.state().nativeCleanup,'NOT_QUALIFIED');assert.equal(n.counts.cancel,1);
 }
});

test('synchronous cancellation failure still contains an idle reader and retains exact failure',async()=>{
 const n=native({cancel(){throw Error('sync_cancel_failure');}}),h=setup(()=>n.response);
 (await h.bridge.request(input(h.cases[0]))).body.getReader();h.bridge.close();
 assert.equal(n.counts.release,1);assert.equal(h.bridge.state().released,true);assert.ok(h.bridge.state().errors.includes('cancel_failed'));
 assert.equal(h.bridge.state().terminal,true);assert.equal(h.bridge.state().nativeCleanup,'NOT_QUALIFIED');h.bridge.close();assert.equal(n.counts.cancel,1);assert.equal(n.counts.release,1);
});

test('no-body close aborts immediately once through reentrancy and later body cancellation stays owned',async()=>{
 const pending=deferred(),events=[];let bridge;
 const n=native({cancel(){events.push('cancel');return Promise.resolve();}});
 const h=setup(()=>pending.promise,config(1),()=>({signal:{},abort(){events.push('abort');bridge.close();}}));bridge=h.bridge;
 const fetching=bridge.request(input(h.cases[0]));const rejected=assert.rejects(fetching,/closed/);
 bridge.close();bridge.close();assert.deepEqual(events,['abort']);assert.equal(bridge.state().pending.fetch,true);
 pending.resolve(n.response);await rejected;await flush();assert.deepEqual(events,['abort','cancel']);assert.equal(n.counts.getReader,0);assert.equal(n.counts.bodyCancel,1);
 assert.deepEqual(bridge.state().pending,{fetch:false,read:false,cancel:false});assert.equal(bridge.state().terminal,true);assert.equal(bridge.state().nativeCleanup,'NOT_QUALIFIED');
});
