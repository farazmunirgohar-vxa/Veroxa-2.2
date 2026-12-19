import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCaseRunner} from './retained-demo-runtime.mjs';
import {createHttpBridge} from './retained-demo-http-bridge.mjs';

const ORIGIN='http://127.0.0.1:8794';
const PAYLOAD=new TextEncoder().encode('{"probe":"synthetic"}');
const PINS=Object.freeze({head:'c9fdbe7626a91de781c573df8f3e2b6193f01787',tree:'5225105f0a6420153bb9da6de1f9d9b74c826e33',buildInventory:'c7e0fe7b7cbfa05e59d92ceb7a727eeea5b2bb559bba2c1b0c18fc5d6ad361ce'});
const CORPUS=Object.freeze(['/echo','/denied','/empty','/redirect','/oversize','/headers-hold','/body-hold','/after']);
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});promise.catch(()=>{});return {promise,resolve,reject};}
function fakeClock(){let n=0,id=0;const timers=new Map();return {now:()=>n,setTimer:(fn,ms)=>{const key=++id;timers.set(key,{fn,at:n+ms});return key;},clearTimer:key=>timers.delete(key),advance:ms=>{n+=ms;for(const [key,t]of [...timers])if(t.at<=n){timers.delete(key);t.fn();}}};}

test('native synthetic HTTP bridge corpus; no application or real-time deadline qualification',async()=>{
 assert.equal(PAYLOAD.byteLength,21);
 let eventCount=0,dispatches=0,requests=0,connections=0,binds=0,current=null,fatal=null,bound=false,closedAck=false,closeEvent=false;
 const sockets=new Set(),socketClosures=[],seen=[],arrivals=new Map(),responseCloses=new Map();
 const failures=[],nativeRejects=new Map();let redirectComplete=false;
 const safeCode=e=>['ECONNRESET','EPIPE','EPERM','EACCES','EADDRINUSE','ERR_ASSERTION'].includes(e?.code)?e.code:'UNCLASSIFIED';
 const safeName=e=>['AssertionError','TypeError','AbortError','Error','AggregateError'].includes(e?.name)?e.name:'UNCLASSIFIED';
 const expectedBodies=new Map([['/echo',new TextEncoder().encode('{"ok":true}')],['/denied',new TextEncoder().encode('{"error":"synthetic_denied"}')],['/empty',new Uint8Array()],['/oversize',new Uint8Array(65).fill(120)],['/after',new TextEncoder().encode('after')]]);
 const emit=(kind,detail={})=>{assert.ok(++eventCount<=1024,'native evidence event bound');console.log('VXA_NATIVE_HTTP '+JSON.stringify({kind,...detail}));};
 const failServer=(error,res)=>{fatal??=Error('fixture request rejected');emit('server_failure',{error:safeName(error),code:safeCode(error)});res?.destroy();};
 const server=http.createServer({maxHeaderSize:8192},(req,res)=>{
  const route=CORPUS.includes(req.url)?req.url:'unexpected';requests++;seen.push(route);
  res.once('finish',()=>{if(route==='/redirect'&&res.statusCode===302)redirectComplete=true;emit('server_response_finish',{route,status:res.statusCode});});
  res.once('close',()=>{emit('response_close',{route});responseCloses.get(route)?.resolve();});
  emit('request',{number:requests,method:['GET','POST'].includes(req.method)?req.method:'unexpected',path:route});
  (async()=>{
   assert.ok(requests<=8,'extra native HTTP arrival');assert.equal(route,current,'unexpected or repeated route');assert.equal(route,CORPUS[requests-1]);
   assert.ok(req.method===(route==='/echo'?'POST':'GET'),'unexpected method');assert.ok(req.headers.authorization===undefined&&req.headers.cookie===undefined,'unexpected credential header');
   let bytes=0;const chunks=[];
   for await(const chunk of req){bytes+=chunk.byteLength;assert.ok(bytes<=64,'fixture request body overflow');chunks.push(new Uint8Array(chunk));}
   const body=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}
   if(route==='/echo')assert.ok(body.byteLength===PAYLOAD.byteLength&&body.every((v,i)=>v===PAYLOAD[i]),'unexpected synthetic request body');else assert.ok(bytes===0,'unexpected request body');
   emit('request_body',{route,bytes,text:route==='/echo'?new TextDecoder().decode(body):''});
   arrivals.get(route)?.resolve();
   if(route==='/headers-hold')return;
   if(route==='/body-hold'){res.writeHead(200,{'content-type':'application/octet-stream'});res.flushHeaders();res.write(new Uint8Array([120]));return;}
   if(route==='/redirect'){res.writeHead(302,{location:'/forbidden'});res.end();return;}
   if(route==='/empty'){res.writeHead(204);res.end();return;}
   if(route==='/denied'){res.writeHead(403,{'content-type':'application/json'});res.end('{"error":"synthetic_denied"}');return;}
   if(route==='/oversize'){res.writeHead(200,{'content-type':'application/octet-stream'});res.end(new Uint8Array(65).fill(120));return;}
   if(route==='/echo'){res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');return;}
   assert.equal(route,'/after');res.writeHead(200,{'content-type':'text/plain'});res.end('after');
  })().catch(error=>failServer(error,res));
 });
 server.on('close',()=>{closeEvent=true;emit('server_close_event');});
 server.on('error',error=>{fatal??=Error('owned server error');emit('server_error',{code:safeCode(error)});});
 server.on('connection',socket=>{
  connections++;sockets.add(socket);
  socketClosures.push(new Promise(resolve=>socket.once('close',()=>{sockets.delete(socket);emit('socket_close',{remaining:sockets.size});resolve();})));
  socket.on('error',error=>{fatal??=Error('owned socket error');emit('socket_error',{code:safeCode(error)});});
  if(connections>16){fatal??=Error('connection bound');socket.destroy();}
 });
 const protocolDenied=(req,socket)=>{fatal??=Error('unexpected upgraded protocol');emit('unexpected_protocol',{method:['GET','POST','CONNECT'].includes(req.method)?req.method:'unexpected',path:CORPUS.includes(req.url)?req.url:'unexpected',pathLength:Math.min(String(req.url).length,65536)});socket.destroy();};
 server.on('upgrade',protocolDenied);server.on('connect',protocolDenied);
 server.on('clientError',(error,socket)=>{fatal??=Error('owned parser error');emit('client_error',{code:safeCode(error)});socket.destroy();});

 function context(route,{status=200,error=null,body=null}={}){
  assert.equal(fatal,null);assert.equal(route,CORPUS[dispatches]);current=route;
  arrivals.set(route,deferred());responseCloses.set(route,deferred());
  const id='case'+(dispatches+1),method=route==='/echo'?'POST':'GET',controllers=[];
  let reader,requestPromise;const received=[];let receivedBytes=0;
  const bridge=createHttpBridge({origin:ORIGIN,cases:[{id,path:route,method,headers:body?{'content-type':'application/json'}:{},body}],
   makeController:()=>{const c=new AbortController();controllers.push(c);return c;},
   fetchImpl:(url,options)=>{
    assert.equal(fatal,null);assert.ok(dispatches<8);assert.equal(url,ORIGIN+CORPUS[dispatches]);dispatches++;
    emit('fetch_dispatch',{number:dispatches,url,method:options.method,redirect:options.redirect,credentials:options.credentials});
    return fetch(url,options).then(response=>{emit('native_response',{route,status:response.status,bodyNull:response.body===null,redirected:response.redirected});if(route==='/empty')assert.equal(response.body,null);return response;},e=>{const classification={name:safeName(e),code:safeCode(e),cause:e?.cause?.message==='unexpected redirect'?'UNEXPECTED_REDIRECT':'UNCLASSIFIED'};nativeRejects.set(route,classification);emit('native_fetch_rejected',{route,...classification});throw e;});
   }});
  const clock=fakeClock();
  const plan={schema:'veroxa.retained-demo-plan/v1',pins:{...PINS},origin:ORIGIN,cases:[{id,path:route,method,expectedStatus:status,expectedError:error}],limits:{cases:1,requestMs:10,totalMs:1000,bodyBytes:64,emptyChunks:4},expiresAt:1000000};
  const request=q=>{
   requestPromise=bridge.request(q).then(response=>({status:response.status,redirected:response.redirected,body:{getReader(){const original=response.body.getReader();reader={read:()=>original.read.call(original).then(part=>{if(!part.done){assert.ok(part.value instanceof Uint8Array,'unexpected client chunk');assert.ok(part.value.byteLength<=65-receivedBytes,'client observation byte cap');const expected=expectedBodies.get(route);assert.ok(expected&&receivedBytes+part.value.byteLength<=expected.byteLength&&part.value.every((v,i)=>v===expected[receivedBytes+i]),'unexpected client response bytes');received.push(new Uint8Array(part.value));receivedBytes+=part.value.byteLength;emit('client_body_chunk',{route,bytes:part.value.byteLength,value:Array.from(part.value)});}else emit('client_body_done',{route,bytes:receivedBytes});return part;}),cancel:()=>original.cancel.call(original),releaseLock:()=>original.releaseLock.call(original)};return reader;}}}));
   requestPromise.catch(()=>{});return requestPromise;
  };
  const runner=createCaseRunner(plan,PINS,{request,now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer});
  return {id,route,method,bridge,clock,runner,controllers,getReader:()=>reader,getRequest:()=>requestPromise,getBody:()=>{const b=new Uint8Array(receivedBytes);let at=0;for(const chunk of received){b.set(chunk,at);at+=chunk.byteLength;}return b;}};
 }
 async function settle(c,{acquired=false,allowed=[]}={}){
  if(c.getRequest())await Promise.allSettled([c.getRequest()]);
  if(c.getReader()&&c.bridge.state().terminal&&c.bridge.state().active)await c.getReader().cancel();
  // Await the observable cancellation promise rather than polling pending state.
  const state=c.bridge.state();emit('bridge_cleanup',{route:c.route,state});
  assert.deepEqual(state.pending,{fetch:false,read:false,cancel:false});
  assert.ok(state.errors.every(reason=>allowed.includes(reason)),'unexpected cleanup error: '+state.errors.join(','));
  assert.ok(!state.errors.some(reason=>['cancel_failed','abort_failed','release_failed'].includes(reason)),'native cleanup failure is HOLD');
  if(acquired)assert.equal(state.released,true,'acquired reader was not released');
  assert.equal(fatal,null);
 }
 async function normal(route,options={}){
  const c=context(route,options);let result;
  try{result=await c.runner.runCase(c.id);emit('core_outcome',{route,result});}
  finally{c.bridge.finish(c.id);c.bridge.close();}
  await settle(c,{acquired:true});assert.equal(result.outcome,'PASS');assert.equal(result.kind,'SIMULATED');assert.deepEqual(c.getBody(),expectedBodies.get(route),'exact native client response body');
  return c;
 }
 try{
  binds++;await new Promise((resolve,reject)=>{const error=e=>reject(e);server.once('error',error);server.listen(8794,'127.0.0.1',()=>{server.removeListener('error',error);bound=true;resolve();});});
  assert.deepEqual({address:server.address().address,port:server.address().port,family:server.address().family},{address:'127.0.0.1',port:8794,family:'IPv4'});
  emit('listening',{origin:ORIGIN,binds});
  await normal('/echo',{body:PAYLOAD});await normal('/denied',{status:403,error:'synthetic_denied'});await normal('/empty',{status:204});

  const redirect=context('/redirect');let result;
  try{result=await redirect.runner.runCase(redirect.id);emit('core_outcome',{route:redirect.route,result});}
  finally{redirect.bridge.finish(redirect.id);redirect.bridge.close();}
  await settle(redirect,{allowed:['fetch failed','request_failed','unfinished_case']});
  assert.equal(result.outcome,'FAIL');assert.equal(result.reason,'request_failed');assert.equal(seen.includes('/forbidden'),false);assert.equal(redirectComplete,true,'owned server302completion required');assert.equal(nativeRejects.get('/redirect')?.cause,'UNEXPECTED_REDIRECT','native redirect refusal cause required');

  const overflow=context('/oversize');
  try{result=await overflow.runner.runCase(overflow.id);emit('core_outcome',{route:overflow.route,result});}
  finally{overflow.bridge.finish(overflow.id);overflow.bridge.close();}
  await settle(overflow,{acquired:true,allowed:['reader_cancelled','closed','unfinished_case']});
  assert.equal(result.outcome,'FAIL');assert.equal(result.reason,'body_overflow');

  const held=context('/headers-hold');let running=held.runner.runCase(held.id);
  try{await arrivals.get(held.route).promise;held.clock.advance(10);result=await running;emit('controlled_clock_outcome',{route:held.route,result,realTimeDeadlineQualified:false});}
  finally{held.bridge.finish(held.id);held.bridge.close();}
  await assert.rejects(held.getRequest());await responseCloses.get(held.route).promise;
  await settle(held,{allowed:['unfinished_case','request_failed']});
  assert.equal(held.controllers[0].signal.aborted,true);assert.equal(result.reason,'deadline');

  const bodyHeld=context('/body-hold');let bodyReader,second;
  try{
   const response=await bodyHeld.bridge.request({origin:ORIGIN,id:bodyHeld.id,path:bodyHeld.route,method:'GET',expectedStatus:200,expectedError:null});
   bodyReader=response.body.getReader();const first=await bodyReader.read();assert.equal(first.done,false);assert.ok(first.value instanceof Uint8Array&&first.value.byteLength===1&&first.value[0]===120,'unexpected held-body first byte');
   second=bodyReader.read();second.catch(()=>{});assert.equal(bodyHeld.bridge.state().pending.read,true);emit('native_body_read_pending',{firstByte:120,pending:true});
  }finally{bodyHeld.bridge.finish(bodyHeld.id);bodyHeld.bridge.close();}
  await assert.rejects(second);await bodyReader.cancel();await responseCloses.get(bodyHeld.route).promise;
  const bodyState=bodyHeld.bridge.state();emit('bridge_cleanup',{route:bodyHeld.route,state:bodyState});
  assert.deepEqual(bodyState.pending,{fetch:false,read:false,cancel:false});assert.equal(bodyState.released,true);assert.equal(bodyHeld.controllers[0].signal.aborted,true);
  assert.ok(bodyState.errors.every(reason=>['unfinished_case','closed','reader_cancelled'].includes(reason)),'unexpected native body cleanup error');assert.equal(fatal,null);
  await normal('/after');assert.equal(dispatches,8);assert.equal(requests,8);assert.deepEqual(seen,CORPUS);
 }catch(error){failures.push(Error('native case failed: '+safeName(error)));emit('proof_failure',{name:safeName(error),code:safeCode(error),route:CORPUS.includes(current)?current:'unexpected',dispatches,requests});}
 finally{
  if(bound){try{await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});closedAck=true;await Promise.all(socketClosures);assert.equal(sockets.size,0);assert.equal(server.listening,false);assert.equal(closeEvent,true);}catch(error){failures.push(Error('native teardown failed: '+safeName(error)));emit('teardown_failure',{name:safeName(error),code:safeCode(error)});}}
  if(fatal)failures.push(Error('fixture fatal event'));
  if(!failures.length){try{assert.equal(bound,true);assert.equal(closedAck,true);assert.equal(closeEvent,true);assert.equal(sockets.size,0);assert.equal(server.listening,false);assert.equal(dispatches,8);assert.equal(requests,8);assert.deepEqual(seen,CORPUS);}catch(error){failures.push(Error('final acceptance gate failed'));emit('final_gate_failure',{name:safeName(error)});}}
  emit('final_observation',{classification:failures.length?'NATIVE_SYNTHETIC_HTTP_HOLD':'NATIVE_SYNTHETIC_HTTP_BRIDGE_ACCEPTED_ONLY',binds,dispatches,requests,connections,sockets:sockets.size,serverListening:server.listening,closedAck,closeEvent,failed:failures.length});
 }
 if(failures.length)throw new AggregateError(failures,'native synthetic HTTP proof HOLD');
});
