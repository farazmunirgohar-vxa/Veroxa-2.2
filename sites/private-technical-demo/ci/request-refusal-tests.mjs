import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

for(const [name,path,headers,status]of [
 ['signed-out POST','/api/human-decision',{},401],
 ['cross-origin POST','/api/human-decision',{'oai-authenticated-user-id':'synthetic-refusal-owner',Origin:'https://foreign.example','X-Demo-Intent':'synthetic-demo'},403],
 ['wrong media type','/api/human-decision',{'oai-authenticated-user-id':'synthetic-refusal-owner',Origin:'https://local.example','X-Demo-Intent':'synthetic-demo','Content-Type':'text/plain'},400],
 ['unknown endpoint','/api/unknown',{'oai-authenticated-user-id':'synthetic-refusal-owner',Origin:'https://local.example','X-Demo-Intent':'synthetic-demo'},404],
])test('refusal discards only bounded input before responding: '+name,async()=>{
 let cancelled=0,pulls=0;
 const body=new ReadableStream({pull(controller){pulls++;controller.enqueue(new Uint8Array(1024))},cancel(){cancelled++}});
 const request=new Request('https://local.example'+path,{method:'POST',headers,body,duplex:'half'});
 const response=await worker.fetch(request,{});
 assert.equal(response.status,status);assert.equal(cancelled,1);assert.ok(pulls<=198,'denied input stops at the fixed200000-byte cap');
 assert.match(response.headers.get('cache-control'),/private, no-store/);assert.ok((await response.json()).error);
});


test('small refused body is fully consumed without retaining it',async()=>{
 let cancelled=false;
 const body=new ReadableStream({start(c){c.enqueue(new Uint8Array(512));c.close()},cancel(){cancelled=true}});
 const request=new Request('https://local.example/api/human-decision',{method:'POST',body,duplex:'half'});
 const response=await worker.fetch(request,{});assert.equal(response.status,401);assert.equal(cancelled,false);assert.equal(request.bodyUsed,true);
});
test('refusal cleanup has a time cap for a stream that never supplies bytes',async()=>{
 let cancelled=false;
 const body=new ReadableStream({pull(){return new Promise(()=>{})},cancel(){cancelled=true}});
 const request=new Request('https://local.example/api/human-decision',{method:'POST',body,duplex:'half'});
 const started=performance.now();const response=await worker.fetch(request,{});
 assert.equal(response.status,401);assert.equal(cancelled,true);assert.ok(performance.now()-started<2000);
});
