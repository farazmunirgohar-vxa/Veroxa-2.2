// Reviewer R1 reproductions copied for executor regression checks, not a new independent review.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import worker, {upload,current,decide,hashBytes,FIXTURES,bytesOf,PAGE} from '../worker/index.js';

// Independent local binding harness. Actual SQLite SQL and transactional rollback;
// R2 remains only an in-memory byte-stream API emulator. No network or browser.
class D1 {
 constructor(){this.sql=new DatabaseSync(':memory:');this.sql.function('unixepoch',()=>Math.floor(Date.now()/1000));this.sql.exec('PRAGMA foreign_keys=ON');const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8'));for(const migration of journal.entries)this.sql.exec(readFileSync(new URL('../drizzle/'+migration.tag+'.sql',import.meta.url),'utf8'));this.hook=null;this.failIndex=null;this.ackLost=false;}
 prepare(sql){const db=this.sql;return {sql,params:[],bind(...params){return {...this,params}},async first(){return db.prepare(sql).get(...this.params)??null},async all(){return {results:db.prepare(sql).all(...this.params)}}};}
 withSession(mode){assert.equal(mode,'first-primary');return this;}
 async batch(statements){if(this.hook){const fn=this.hook;this.hook=null;await fn(statements)}this.sql.exec('BEGIN IMMEDIATE');try{const results=statements.map((s,i)=>{if(i===this.failIndex){this.failIndex=null;throw Error('independent rollback fault')}return this.sql.prepare(s.sql).run(...s.params)});this.sql.exec('COMMIT');if(this.ackLost){this.ackLost=false;throw Error('independent lost acknowledgement')}return results}catch(e){if(this.sql.isTransaction)this.sql.exec('ROLLBACK');throw e}}
}
class R2 {
 constructor(){this.objects=new Map();this.putCalls=0;this.readCalls=0;this.onPut=null;this.onGet=null;}
 async put(key,bytes,options){this.putCalls++;assert.equal(options.onlyIf.get('If-None-Match'),'*');assert.equal(options.sha256,await hashBytes(bytes));if(this.onPut)await this.onPut();if(this.objects.has(key))return null;const obj={bytes:Uint8Array.from(bytes),version:'independent-version-'+this.putCalls,etag:'independent-etag',httpMetadata:options.httpMetadata};this.objects.set(key,obj);return obj;}
 async get(key){this.readCalls++;if(this.onGet)await this.onGet();const obj=this.objects.get(key);return obj?{...obj,size:obj.bytes.length,body:new Blob([obj.bytes]).stream()}:null;}
}
function env(t){const e={DB:new D1(),BUCKET:new R2()};t.after(()=>e.DB.sql.close());return e;}
const owner=await hashBytes('independent-owner');
const other=await hashBytes('independent-other');
const sample=()=>bytesOf(FIXTURES[0]);
const submit=(e,op='independent.upload.0001',actor=owner)=>upload(e,actor,op,FIXTURES[0].id,sample());
const input=(binding,version=0,op='independent.decision.0001',decision='APPROVE_TECHNICAL')=>({binding,expected_verification_attempt:1,expected_decision_version:version,operation_id:op,decision,reason:decision==='REJECT_TECHNICAL'?'Synthetic demo rejection':'Synthetic bytes match the fixture'});
const count=(e,table)=>e.DB.sql.prepare('SELECT count(*) n FROM '+table).get().n;
const request=(e,path,options={})=>worker.fetch(new Request('https://review.invalid'+path,{...options,headers:{'oai-authenticated-user-id':'independent-owner',...options.headers}}),e);

// Minimal DOM stub only exercises the unchanged embedded JavaScript state machine.
// This is not browser, layout, accessibility, mobile, or visual QA.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function domHarness(handler,initialStorage=[]){
 class Element {constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.disabled=false;this.hidden=false;this.textContent='';this.className='';}replaceChildren(...children){this.children=[...children];if(this.tag==='select')this.value='';}append(...children){this.children.push(...children);if(this.tag==='select'&&!this.value&&children.length)this.value=children[0].value;}}
 const ids=['sample','upload','refresh','sessions','approve','reject','retry','status','review','binding','history','preview','imagePreview','decisionForm','decisionHeading','decisionReason','submitDecision','cancelDecision'];
 const elements=Object.fromEntries(ids.map(id=>[id,new Element(['sample','sessions'].includes(id)?'select':'div')]));elements.sample.value='sample.one';
 const store=new Map(initialStorage);const context=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new Element(tag)},sessionStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},fetch:handler,Uint8Array,TextDecoder,crypto,console,Date,JSON,encodeURIComponent});
 vm.runInContext(PAGE.match(/<script nonce="__NONCE__">([\s\S]+)<\/script>/)[1],context);
 return {elements,context,store,get:value=>vm.runInContext(value,context)};
}
const response=data=>{const r=new Response(sample());r.json=async()=>data;return r;};
const view=id=>({binding:{session_id:id},current_eligibility:{state:'VERIFIED'},technical_status:'AWAITING_TECHNICAL_DECISION',decision_version:0,verification_attempt:1,history:[]});
test('database time alone fences finalize expiry after application prechecks',async t=>{const e=env(t);e.BUCKET.onPut=()=>{e.DB.hook=()=>e.DB.sql.function('unixepoch',()=>Math.floor(Date.now()/1000)+601)};await assert.rejects(submit(e),/session_expired/);assert.equal(count(e,'demo_records'),0);assert.equal(count(e,'demo_guards'),0)});
test('accepted operation replay remains valid after original session expiry',async t=>{const e=env(t),r=await submit(e),originalNow=Date.now;t.after(()=>Date.now=originalNow);Date.now=()=>originalNow()+601000;assert.equal((await submit(e)).idempotent,true);assert.equal((await current(e,owner,r.binding)).view.current_eligibility.state,'VERIFIED');assert.equal(count(e,'demo_records'),7)});
test('empty selection invalidates an older in-flight review',async()=>{let releaseA;const h=domHarness(async path=>{if(path==='/api/sessions')return response({sessions:[]});return new Promise(resolve=>releaseA=()=>resolve(response(view('A'))))});await tick();h.elements.sessions.value='A';const read=h.elements.sessions.onchange();await tick();h.elements.sessions.value='';await h.elements.sessions.onchange();releaseA();await read;assert.equal(h.get('active'),null);assert.equal(h.elements.approve.disabled,true);assert.equal(h.get('loadingReview'),false)});
test('session-cap terminal response clears retry state and reports no acceptance',async()=>{const h=domHarness(async path=>{if(path==='/api/sessions')return response({sessions:[]});if(path.startsWith('/api/sample'))return response({});return {ok:false,json:async()=>({error:'synthetic_session_limit_reached'})}});await tick();await h.elements.upload.onclick();assert.equal(h.get('pending'),null);assert.equal(h.elements.retry.hidden,true);assert.match(h.elements.status.textContent,/No new upload was accepted/)});
test('REGRESSION: initial review read failure must stay visible without a permanent checking label',async()=>{const h=domHarness(async path=>path==='/api/sessions'?response({sessions:[{session_id:'A',fixture_label:'Synthetic sample',created_at:1700000000}]}):{ok:false,json:async()=>({error:'review_unavailable'})});await tick();await tick();assert.match(h.elements.status.textContent,/review_unavailable/);assert.doesNotMatch(h.elements.review.textContent,/Checking/);assert.equal(h.elements.approve.disabled,true)});
test('accepted upload followed by failed review refresh reports saved upload without recreating a retry',async()=>{
 let lists=0;
 const h=domHarness(async path=>{
  if(path==='/api/sessions')return response({sessions:++lists===1?[]:[{session_id:'A',fixture_label:'Synthetic sample',created_at:1700000000}]});
  if(path.startsWith('/api/sample'))return response({});
  if(path.startsWith('/api/upload'))return response({binding:{session_id:'A'},idempotent:false});
  return {ok:false,json:async()=>({error:'review_unavailable'})};
 });
 await tick();await h.elements.upload.onclick();
 assert.equal(h.get('pending'),null);assert.equal(h.elements.retry.hidden,true);assert.equal(h.elements.approve.disabled,true);
 assert.match(h.elements.status.textContent,/Upload saved/);assert.match(h.elements.status.textContent,/could not be refreshed/);
 assert.doesNotMatch(h.elements.status.textContent,/Current review refreshed|retry the same operation/);
});
test('stale decision followed by failed current read cannot claim a refreshed review',async()=>{
 let reviewReads=0;
 const h=domHarness(async path=>{
  if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic sample',created_at:1700000000}]});
  if(path.startsWith('/api/review')&&++reviewReads===1)return response(view('A'));
  return {ok:false,json:async()=>({error:path==='/api/decision'?'stale_decision':'review_unavailable'})};
 });
 await tick();await tick();await h.elements.approve.onclick();h.elements.decisionReason.value='Synthetic bytes match the fixture';await h.elements.submitDecision.onclick();
 assert.equal(h.get('pending'),null);assert.equal(h.elements.approve.disabled,true);
 assert.match(h.elements.status.textContent,/stale_decision/);assert.match(h.elements.status.textContent,/could not be refreshed/);
 assert.doesNotMatch(h.elements.status.textContent,/has been refreshed/);
});

const imageView=(id,exists=false)=>({...view(id),synthetic_image_available:true,synthetic_preview_exists:exists});
test('preview image clears immediately on session change and stale response cannot restore it', async()=>{
 let releaseB;
 const h=domHarness(async path=>{
  if(path==='/api/sessions')return response({sessions:[]});
  if(path.endsWith('session=A'))return response(imageView('A',true));
  if(path.endsWith('session=B'))return new Promise(resolve=>releaseB=()=>resolve(response(imageView('B',false))));
  throw Error('unexpected '+path);
 });
 await tick();h.elements.sessions.value='A';await h.elements.sessions.onchange();
 assert.equal(h.elements.imagePreview.children.length,1);
 assert.equal(h.elements.imagePreview.children[0].src,'/api/preview?session=A');
 h.elements.sessions.value='B';const reading=h.elements.sessions.onchange();await tick();
 assert.equal(h.elements.imagePreview.children.length,0);assert.equal(h.elements.preview.disabled,true);
 h.elements.sessions.value='';await h.elements.sessions.onchange();releaseB();await reading;
 assert.equal(h.elements.imagePreview.children.length,0);assert.equal(h.get('active'),null);
});
test('rapid preview clicks preserve one pending operation and issue one request', async()=>{
 let releasePreview,posts=0,stored=false;
 const h=domHarness(async(path,options={})=>{
  if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic image',created_at:1700000000}]});
  if(path.startsWith('/api/review'))return response(imageView('A',stored));
  if(path==='/api/preview'){posts++;assert.equal(options.method,'POST');return new Promise(resolve=>releasePreview=()=>{stored=true;resolve(response({idempotent:false}))});}
  throw Error('unexpected '+path);
 });
 await tick();await tick();assert.equal(h.elements.preview.disabled,false);
 const first=h.elements.preview.onclick();await tick();
 const operation=h.get('pending.body.operation_id');
 h.elements.preview.onclick();assert.equal(h.get('pending.body.operation_id'),operation);
 assert.equal(h.elements.preview.disabled,true);assert.equal(posts,1);
 releasePreview();await first;
 assert.equal(h.get('pending'),null);assert.equal(h.get('busy'),false);
 assert.equal(h.elements.preview.disabled,true);assert.equal(h.elements.imagePreview.children.length,1);
});
test('historical byte-only sample disables and refuses preview creation', async()=>{
 let posts=0;
 const h=domHarness(async path=>{
  if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Historical bytes',created_at:1700000000}]});
  if(path.startsWith('/api/review'))return response({...view('A'),synthetic_image_available:false,synthetic_preview_exists:false});
  posts++;throw Error('unexpected request');
 });
 await tick();await tick();assert.equal(h.elements.preview.disabled,true);
 await h.elements.preview.onclick();assert.equal(posts,0);assert.equal(h.get('pending'),null);
});
test('preview lost acknowledgement retries the exact persisted operation without a new ID', async()=>{
 const bodies=[];let stored=false;
 const h=domHarness(async(path,options={})=>{
  if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic image',created_at:1700000000}]});
  if(path.startsWith('/api/review'))return response(imageView('A',stored));
  if(path==='/api/preview'){
   bodies.push(options.body);stored=true;
   if(bodies.length===1)throw Error('lost acknowledgement');
   return response({idempotent:true});
  }
  throw Error('unexpected '+path);
 });
 await tick();await tick();await h.elements.preview.onclick();
 const pending=JSON.parse(h.store.get('veroxa.pending'));
 assert.equal(pending.kind,'preview');assert.equal(pending.body.expected_preview_version,0);
 assert.equal(h.elements.retry.hidden,false);assert.equal(h.elements.preview.disabled,true);
 await h.elements.retry.onclick();assert.equal(bodies.length,2);assert.equal(bodies[0],bodies[1]);
 assert.equal(JSON.parse(bodies[1]).operation_id,pending.body.operation_id);
 assert.equal(h.get('pending'),null);assert.equal(h.store.has('veroxa.pending'),false);
 assert.match(h.elements.status.textContent,/Existing synthetic preview reconciled/);
});
test('saved preview followed by failed refresh claims storage but never visibility or refreshed review', async()=>{
 let reads=0;
 const h=domHarness(async path=>{
  if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic image',created_at:1700000000}]});
  if(path.startsWith('/api/review'))return ++reads===1?response(imageView('A')):{ok:false,json:async()=>({error:'review_unavailable'})};
  if(path==='/api/preview')return response({idempotent:false});
  throw Error('unexpected '+path);
 });
 await tick();await tick();await h.elements.preview.onclick();
 assert.equal(h.get('pending'),null);assert.equal(h.get('active'),null);
 assert.equal(h.elements.retry.hidden,true);assert.equal(h.elements.preview.disabled,true);
 assert.equal(h.elements.imagePreview.children.length,0);
 assert.match(h.elements.status.textContent,/preview stored/i);
 assert.doesNotMatch(h.elements.status.textContent,/preview (?:visible|shown|displayed)|(?:review|eligibility) refreshed|has been refreshed/i);
 assert.match(h.elements.review.textContent,/could not be loaded/);
});


test('REGRESSION: delayed detached image error cannot replace a newer session preview',async()=>{
 const h=domHarness(async()=>response({sessions:[]}));await tick();
 h.context.a={...view('A'),synthetic_image_available:true,synthetic_preview_exists:true};
 h.context.b={...view('B'),synthetic_image_available:true,synthetic_preview_exists:true};
 h.get("$('sessions').value='A';render(a)");const old=h.elements.imagePreview.children[0];
 h.get("$('sessions').value='B';render(b)");const current=h.elements.imagePreview.children[0],text=h.elements.imagePreview.textContent;
 old.onerror();assert.equal(h.elements.imagePreview.children[0],current);assert.equal(h.elements.imagePreview.textContent,text);
 assert.equal(h.get('active.binding.session_id'),'B');
});
test('REGRESSION: detached image callback from same-session rerender is ignored while current error remains visible',async()=>{
 const h=domHarness(async()=>response({sessions:[]}));await tick();
 h.context.a={...view('A'),synthetic_image_available:true,synthetic_preview_exists:true};
 h.get("$('sessions').value='A';render(a)");const old=h.elements.imagePreview.children[0];
 h.get('render(a)');const current=h.elements.imagePreview.children[0],text=h.elements.imagePreview.textContent;
 old.onerror();assert.equal(h.elements.imagePreview.children[0],current);assert.equal(h.elements.imagePreview.textContent,text);
 current.onerror();assert.match(h.elements.imagePreview.textContent,/Preview unavailable/);
});
test('REGRESSION: delayed image error after clearing selection cannot restore stale content',async()=>{
 const h=domHarness(async()=>response({sessions:[]}));await tick();
 h.context.a={...view('A'),synthetic_image_available:true,synthetic_preview_exists:true};
 h.get("$('sessions').value='A';render(a)");const old=h.elements.imagePreview.children[0];
 h.elements.sessions.value='';await h.elements.sessions.onchange();const text=h.elements.imagePreview.textContent;
 old.onerror();assert.equal(h.elements.imagePreview.children.length,0);assert.equal(h.elements.imagePreview.textContent,text);assert.equal(h.get('active'),null);
});
