import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import worker,{PAGE,FIXTURES,bytesOf} from '../worker/index.js';
import {boundedResponseScript} from '../worker/bounded-response-inline.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function domHarness(handler,initialStorage=[]){
 class Element {constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.disabled=false;this.hidden=false;this.textContent='';this.className='';}replaceChildren(...children){this.children=[...children];if(this.tag==='select')this.value='';}append(...children){this.children.push(...children);if(this.tag==='select'&&!this.value&&children.length)this.value=children[0].value;}}
 const ids=['sample','upload','refresh','sessions','approve','reject','retry','status','review','binding','history','preview','imagePreview','decisionForm','decisionHeading','decisionReason','submitDecision','cancelDecision'];
 const elements=Object.fromEntries(ids.map(id=>[id,new Element(['sample','sessions'].includes(id)?'select':'div')]));elements.sample.value='sample.one';
 const store=new Map(initialStorage);const context=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new Element(tag)},sessionStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},fetch:handler,Uint8Array,TextDecoder,crypto,console,Date,JSON,encodeURIComponent});
 vm.runInContext(PAGE.match(/<script nonce="__NONCE__">([\s\S]+)<\/script>/)[1],context);
 return {elements,context,store,get:value=>vm.runInContext(value,context)};
}
// Fetch/DOM emulation only: no network, browser, deadline, or visual claims.
const json=data=>({ok:true,json:async()=>data});
function stream(chunks,headers={}) {return new Response(new ReadableStream({start(c){for(const chunk of chunks)c.enqueue(chunk);c.close();}}),{headers});}
async function uploadHarness(sampleFactory){
 const requests=[];let sampleReads=0;
 const h=domHarness(async(path,options={})=>{
  if(path==='/api/sessions')return json({sessions:[]});
  if(path.startsWith('/api/sample')){sampleReads++;return sampleFactory(sampleReads);}
  if(path.startsWith('/api/upload')){requests.push({path,options});return json({binding:{session_id:'A'}});}
  if(path.startsWith('/api/review'))return json({binding:{session_id:'A'},current_eligibility:{state:'VERIFIED'},technical_status:'AWAITING_TECHNICAL_DECISION',decision_version:0,verification_attempt:1,history:[]});
  throw Error('Unexpected path '+path);
 });await tick();return {...h,requests,sampleReads:()=>sampleReads};
}
test('single-source inline package is fresh and nonce/CSP path remains intact',()=>{
 const check=spawnSync(process.execPath,['scripts/package-response-reader.mjs','--check'],{cwd:new URL('..',import.meta.url),encoding:'utf8'});assert.equal(check.status,0,check.stderr);
 const source=readFileSync(new URL('../product-os/transport/bounded-response.mjs',import.meta.url),'utf8');assert.equal(boundedResponseScript,source.replace(/^export /gm,''));assert.ok(PAGE.includes('<script nonce="__NONCE__">\n'+boundedResponseScript));assert.equal((PAGE.match(/<script/g)||[]).length,1);assert.doesNotMatch(PAGE,/sample\.arrayBuffer|unsafe-eval|unsafe-inline/);
});
for(const fixture of FIXTURES)test('sample route and bounded client preserve exact bytes: '+fixture.id,async()=>{
 const h=await uploadHarness(()=>worker.fetch(new Request('https://private.example/api/sample?sample='+fixture.id,{headers:{'oai-authenticated-user-id':'bounded-test-user'}}),{}));h.elements.sample.value=fixture.id;await h.elements.upload.onclick();assert.equal(h.requests.length,1);assert.deepEqual(new Uint8Array(h.requests[0].options.body),bytesOf(fixture));assert.equal(h.get('pending'),null);assert.equal(h.get('busy'),false);assert.equal(h.elements.upload.disabled,false);
});
for(const [label,factory] of [
 ['absent body',()=>new Response(null)],
 ['empty body',()=>new Response('')],
 ['oversized declaration',()=>new Response('a',{headers:{'content-length':'200001'}})],
 ['malformed length',()=>new Response('a',{headers:{'content-length':'1e0'}})],
 ['truncated body',()=>new Response('a',{headers:{'content-length':'2'}})],
 ['oversized stream',()=>stream([new Uint8Array(100000),new Uint8Array(100001)])],
 ['malformed chunk',()=>stream(['not bytes'])],
 ['failed stream',()=>new Response(new ReadableStream({start(c){c.error(Error('private upstream error'));}}))],
 ['failed fetch',()=>{throw Error('Fetch failed');}],
 ['unavailable HTTP response',()=>new Response('unavailable',{status:503})],
])test(label+' stops before upload and retains one operation for explicit retry',async()=>{
 const h=await uploadHarness(n=>n===1?factory():new Response(bytesOf(FIXTURES[0])));await h.elements.upload.onclick();
 const pending=h.store.get('veroxa.pending');const op=h.get('pending.operation');assert.ok(op);assert.equal(h.requests.length,0);assert.equal(h.sampleReads(),1);assert.equal(h.get('busy'),false);assert.equal(h.elements.retry.hidden,false);assert.equal(h.elements.retry.disabled,false);assert.equal(h.elements.upload.disabled,true);assert.equal(h.elements.sample.disabled,true);
 await tick();await h.elements.upload.onclick();assert.equal(h.sampleReads(),1);assert.equal(h.store.get('veroxa.pending'),pending);assert.doesNotMatch(h.elements.status.textContent,/private upstream error/);
 await h.elements.retry.onclick();assert.equal(h.sampleReads(),2);assert.equal(h.requests.length,1);assert.equal(h.requests[0].options.headers['X-Demo-Operation'],op);assert.equal(h.get('pending'),null);assert.equal(h.elements.upload.disabled,false);assert.equal(h.elements.sample.disabled,false);assert.equal(h.elements.retry.hidden,true);
});
for(const declared of [false,true])test('exact 200000-byte chunked transport cap is inclusive, declared='+declared,async()=>{
 const bytes=Uint8Array.from({length:200000},(_,i)=>i%251);const h=await uploadHarness(()=>stream([bytes.slice(0,17),new Uint8Array(),bytes.slice(17,100000),bytes.slice(100000)],declared?{'content-length':'200000'}:{}));await h.elements.upload.onclick();assert.equal(h.requests.length,1);assert.deepEqual(h.requests[0].options.body,bytes);
 // This mock verifies the transport cap only; real upload separately enforces exact catalog bytes.
});
test('download in progress rejects duplicate upload/retry clicks and failure releases controls',async()=>{
 let fail;const h=await uploadHarness(()=>new Response(new ReadableStream({start(c){fail=()=>c.error(Error('network broke'));}})));const running=h.elements.upload.onclick();await tick();const op=h.get('pending.operation');assert.equal(h.get('busy'),true);assert.equal(h.elements.retry.disabled,true);await h.elements.upload.onclick();await h.elements.retry.onclick();assert.equal(h.sampleReads(),1);fail();await running;assert.equal(h.requests.length,0);assert.equal(h.get('pending.operation'),op);assert.equal(h.get('busy'),false);assert.equal(h.elements.retry.disabled,false);
});
