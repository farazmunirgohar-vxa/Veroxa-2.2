import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {createRetainedOwnerTeamPackageEntry,PACKAGE_PROFILE as P} from './retained-owner-team-package-entry.mjs';
import demo,{FIXTURES,bytesOf,hashBytes} from '../worker/index.js';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
const a=createAttachmentTools(),sha=b=>createHash('sha256').update(b).digest('hex');
const SCHEMAS=[
 ['0000_many_mentor.sql','ebe35fa8bb171e2a7299f520974deb8cd7e6c86e8f668095946ae2bfe39304ac'],
 ['0001_immutable_records.sql','bd317b68bf7dc4b35ec770e9bd59c4f749ca8aa356a55b008771727b8e18f782'],
 ['0002_synthetic_image_previews.sql','ad5d89021c67c1dc1c92128c0a368da3fb8ea564f36a24d100a42a13c464149a'],
 ['0003_immutable_image_evidence.sql','2e7048405c6a27337d3d82f74073090050463352b66c10d11d43b72728b349e2'],
 ['0004_synthetic_owner_requests.sql','51f7809f5640c3bff086feb3ff04d7a5ec4613f102f1dd26da0878440aba2a29'],
 ['0005_owner_media_attachments.sql','b86e92daf2000973f1b8c64cdba69c65e2f27f4cca6e81a7902033cbc7b54abd']];
let created=0,closed=0,requests=0,objects=0,objectBytes=0;
const events=[],start=performance.now();
const event=x=>{assert.ok(events.length<4096);assert.ok(performance.now()-start<60000);events.push(x);};
// This meter counts raw SQLite API invocations dispatched, including raw throws.
// Budget-denied calls never dispatch or increment; close always remains available.
function apiBudget(limit,beforeClaim=()=>{}){
 assert.ok(Number.isSafeInteger(limit)&&limit>0);let calls=0;
 return Object.freeze({claim(){if(calls>=limit){const error=Error('sqlite_api_budget_exhausted');error.code='SQLITE_API_BUDGET_EXHAUSTED';throw error;}
  beforeClaim();calls++;},get calls(){return calls;},get remaining(){return limit-calls;}});
}
function meteredSqlite(raw,budget){
 const invoke=(target,name,args)=>{budget.claim();return target[name](...args);};
 return Object.freeze({exec(...args){return invoke(raw,'exec',args);},prepare(...args){const statement=invoke(raw,'prepare',args);
  return Object.freeze({get(...values){return invoke(statement,'get',values);},all(...values){return invoke(statement,'all',values);},run(...values){return invoke(statement,'run',values);}});},
  get isTransaction(){return raw.isTransaction;},close(){return raw.close();}});
}
const realSqlBudget=apiBudget(2000),secondaryRollbackFailures=[];let secondaryRollbackOverflow=false;
function preserveRollbackFailure(sql,original){
 try{if(sql.isTransaction)sql.exec('ROLLBACK');}
 catch(secondary){if(secondaryRollbackFailures.length<32)secondaryRollbackFailures.push({name:secondary.name,code:secondary.code??null,message:secondary.message});else secondaryRollbackOverflow=true;}
 return original;
}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
async function fixture(t){
 assert.ok(++created<=4);
 const schemas=SCHEMAS.map(([name,pin])=>{const b=readFileSync(new URL('../drizzle/'+name,import.meta.url));assert.equal(sha(b),pin);return b.toString('utf8');});
 assert.equal(sha(readFileSync(new URL('../worker/synthetic-image-fixtures.mjs',import.meta.url))),'eca5d940903ebe9769347f8c7003f93b6960bbee7f0641b4dcab60410c86bbf2');
 const bytes=bytesOf(FIXTURES.find(f=>f.id===P.image));assert.equal(bytes.length,1441);assert.equal(sha(bytes),'f77f8a5eddf6c04b468b70a0635666890c9914026ccfd470d54462ce016248f6');
 const sql=meteredSqlite(new DatabaseSync(':memory:'),realSqlBudget);t.after(()=>{sql.close();closed++;event({kind:'database_closed'});});
 sql.exec('PRAGMA foreign_keys=ON');for(const schema of schemas)sql.exec(schema);
 assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n,14);
 const owner=await hashBytes(P.owner),team=await hashBytes(P.team),map=new Map();
 let at=Math.floor(Date.now()/1000),principalHook=null,readHook=null,assignmentHook=null;
 const expiresAt=at+300,state={assignment:null,object:null},counters={prepare:0,batch:0,write:0,get:0,put:0,delete:0};
 const database={withSession(mode){assert.equal(mode,'first-primary');event({kind:'session'});return this;},
  prepare(text){counters.prepare++;event({kind:'prepare',verb:text.trim().split(/\s/)[0]});if(!/^\s*SELECT\b/i.test(text))counters.write++;
   return {sql:text,args:[],bind(...args){return {...this,args:args.map(x=>Array.isArray(x)?new Uint8Array(x):x)};},
    async first(){if(readHook){const hook=readHook;readHook=null;await hook();}return sql.prepare(this.sql).get(...this.args)??null;},
    async all(){if(readHook){const hook=readHook;readHook=null;await hook();}return {results:sql.prepare(this.sql).all(...this.args)};}};},
  async batch(items){counters.batch++;assert.ok(items.length<=32);event({kind:'batch',count:items.length});sql.exec('BEGIN IMMEDIATE');
   try{const result=items.map(s=>{return sql.prepare(s.sql).run(...s.args);});sql.exec('COMMIT');return result;}
   catch(error){throw preserveRollbackFailure(sql,error);}}};
 const bucket={async put(key,value,options){counters.put++;event({kind:'bucket_put'});assert.equal(options.onlyIf.get('If-None-Match'),'*');
  const copy=new Uint8Array(value);assert.equal(options.sha256,sha(copy));assert.ok(copy.length<=262144);if(map.has(key))return null;
  assert.ok(++objects<=16);objectBytes+=copy.length;assert.ok(objectBytes<=1048576);
  const out={bytes:copy,version:'memory-'+objects,etag:'etag-'+objects,httpMetadata:options.httpMetadata};map.set(key,out);return out;},
  async get(key){counters.get++;event({kind:'bucket_get'});const v=map.get(key);return v?{...v,size:v.bytes.length,body:new Blob([v.bytes]).stream()}:null;},
  async delete(){counters.delete++;throw Error('delete_denied');}};
 const entry=createRetainedOwnerTeamPackageEntry({database,bucket,now:()=>at,expiresAt,
  resolvePrincipal:async context=>{if(principalHook){const hook=principalHook;principalHook=null;await hook();}return context?.principal;},
  resolveTeamAssignment:async target=>{if(assignmentHook)await assignmentHook(target);return state.assignment;},resolveTeamObject:()=>state.object});
 const rows=()=>JSON.stringify(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,sql.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));
 async function call(path,{principal='owner',method='GET',body,headers={},status=200}={}){
  assert.ok(++requests<=200);const payload=body===undefined?undefined:body instanceof Uint8Array?body:JSON.stringify(body);
  if(payload!==undefined)assert.ok((typeof payload==='string'?new TextEncoder().encode(payload).length:payload.length)<=65536);
  const response=await entry.fetch(new Request(P.origin+path,{method,headers:{Origin:P.origin,'X-Demo-Intent':'synthetic-demo',
   ...(body===undefined?{}:{'Content-Type':body instanceof Uint8Array?'application/octet-stream':'application/json'}),...headers},body:payload}),{principal});
  const text=await response.text();assert.ok(new TextEncoder().encode(text).length<=262144);event({kind:'response',path,status:response.status});assert.equal(response.status,status,text);return JSON.parse(text);
 }
 return {entry,sql,owner,team,state,bytes,counters,call,rows,expiresAt,setClock:n=>{at=n;},holdPrincipal:fn=>{principalHook=fn;},holdRead:fn=>{readHook=fn;},onAssignment:fn=>{assignmentHook=fn;}};
}
const draft=priority=>({schema_version:'veroxa.synthetic-owner-draft/v1',restaurant_label:'Fictional package cafe',priority,
 facts:[{category:'hours',wording:'Fictional supplied hours',valid_from:'2026-10-25',valid_to:'2026-10-26',source_note:'Synthetic unverified',status:'UNCONFIRMED'}]});
const save=(f,prior)=>f.call('/api/owner-setup',{method:'POST',body:{operation_id:randomUUID(),request_id:prior?.request_id??null,expected_version:prior?.version??0,draft:draft(prior?'dinner':'lunch')}});
async function teamRead(f,path,status=200){const before=f.rows(),counts={...f.counters},eventAt=events.length;
 const value=await f.call(path,{principal:'team',status});assert.equal(f.rows(),before);
 for(const k of ['batch','write','get','put','delete'])assert.equal(f.counters[k],counts[k],k);
 assert.ok(events.slice(eventAt).every(e=>e.kind!=='batch'&&(e.kind!=='prepare'||e.verb==='SELECT')));return value;}

test('fourteen-table Owner attachment and separately assigned Team preserve immutable provenance and version history',async t=>{
 const f=await fixture(t),first=await save(f);
 const uploaded=await f.call('/api/upload?sample='+P.image,{method:'POST',body:f.bytes,headers:{'X-Demo-Operation':P.upload}}),binding=a.binding(uploaded.binding);
 await f.call('/api/preview',{method:'POST',body:{binding,operation_id:P.preview,expected_preview_version:0}});
 const comparison=await f.call('/api/media-comparison?session='+binding.session_id);assert.equal(comparison.status,'AVAILABLE');
 const command=a.command({operation_id:randomUUID(),request_id:first.request.request_id,request_version:1,
  request_record_sha256:await hashBytes(a.canonical(first.request)),binding,original_ref_sha256:comparison.original.evidence_id,preview_id:comparison.preview.evidence_id});
 const attached=await f.call('/api/owner-media-attachment',{method:'POST',body:command});assert.equal(attached.outcome,'attached');assert.deepEqual(attached.receipt.command,command);
 const receiptRows=f.sql.prepare('SELECT * FROM owner_media_attachments').all();
 assert.deepEqual((await f.call('/api/owner-media-attachment',{method:'POST',body:command})).receipt,attached.receipt);
 assert.deepEqual((await f.call('/api/owner-media-attachment?operation_id='+command.operation_id)).receipt,attached.receipt);
 // This explicit independent host assignment is not issued by request/receipt existence.
 const payload={schema_version:'veroxa.synthetic-team-media-assignment/v1',kind:'synthetic_team_media_reader',tenant_id:P.tenant,
  reader_ref_sha256:f.team,source_owner_ref_sha256:f.owner,binding,original_ref_sha256:command.original_ref_sha256,
  preview_id:command.preview_id,assignment_version:1,action:'media-comparison:read'};
 const assignment={record:{...payload,assignment_ref_sha256:await hashBytes(a.canonical(payload))},status:'active',current_version:1,expires_at:f.expiresAt};
 const object={tenant_id:P.tenant,owner_ref_sha256:f.owner,binding,original_ref_sha256:command.original_ref_sha256,preview_id:command.preview_id};
 const path='/api/team-owner-package?request_id='+first.request.request_id;
 await teamRead(f,path,403);f.state.assignment=assignment;f.state.object=object;
 const canonical=await teamRead(f,path);assert.equal(canonical.metadata_only,true);assert.deepEqual(canonical.request,first.request);
 assert.equal(canonical.current_attachment_state,'ATTACHED_TO_CURRENT_VERSION');assert.equal(canonical.attachments.length,1);
 const item=canonical.attachments[0];assert.deepEqual(item.receipt,attached.receipt);assert.equal(item.state,'CURRENT_VERSION');
 assert.equal(item.media.team_ref,f.team);assert.equal(item.media.comparison.owner_ref,f.owner);
 assert.equal(item.media.comparison.original.evidence_id,command.original_ref_sha256);assert.equal(item.media.comparison.preview.evidence_id,command.preview_id);
 assert.equal(item.media.comparison.byte_verification,'NOT_PERFORMED');assert.deepEqual(await teamRead(f,path),canonical);
 const before=f.counters.prepare;
 for(const principal of ['owner','foreign','unknown'])await f.call(path,{principal,status:403,headers:{'oai-authenticated-user-id':P.team}});
 assert.equal(f.counters.prepare,before);
 for(const mode of ['revoked','mismatched_version','foreign_tenant','preview_pin','source_pin']){
  f.state.assignment=structuredClone(assignment);f.state.object=structuredClone(object);
  if(mode==='revoked')f.state.assignment.status='revoked';
  if(mode==='mismatched_version')f.state.assignment.current_version=2;
  if(mode==='foreign_tenant')f.state.object.tenant_id='synthetic.foreign';
  if(mode==='preview_pin')f.state.object.preview_id='0'.repeat(64);
  if(mode==='source_pin')f.state.object.original_ref_sha256='0'.repeat(64);
  await teamRead(f,path,403);
 }
 f.state.assignment=assignment;f.state.object=object;
 const next=await save(f,first.request),historical=await teamRead(f,path);
 assert.equal(next.request.version,2);assert.deepEqual(historical.request,next.request);
 assert.equal(historical.current_attachment_state,'NONE_FOR_CURRENT_VERSION');assert.equal(historical.attachments[0].state,'HISTORICAL_VERSION');
 assert.deepEqual(historical.attachments[0].receipt,attached.receipt);assert.deepEqual(historical.attachments[0].request_version_record,first.request);
 assert.deepEqual(f.sql.prepare('SELECT * FROM owner_media_attachments').all(),receiptRows);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM owner_setup_versions').get().n,2);
 let assignmentReads=0;f.onAssignment(async()=>{if(++assignmentReads===2)f.state.assignment={...assignment,status:'revoked'};});
 await teamRead(f,path,403);f.onAssignment(null);f.state.assignment=assignment;
 f.setClock(f.expiresAt);const n=f.counters.prepare;await teamRead(f,path,403);assert.equal(f.counters.prepare,n);
 const env=new Proxy({},{get(){throw Error('default_binding_access');}});
 const response=await demo.fetch(new Request(P.origin+path,{headers:{'oai-authenticated-user-id':P.team}}),env);assert.equal(response.status,403);await response.body?.cancel();
});
test('expiry after awaited principal resolution precedes first storage access',async t=>{
 const f=await fixture(t),gate=deferred(),started=deferred();f.holdPrincipal(async()=>{started.resolve();await gate.promise;});
 const pending=f.call('/api/owner-setup',{method:'POST',status:403,body:{operation_id:randomUUID(),request_id:null,expected_version:0,draft:draft('lunch')}});
 await started.promise;f.setClock(f.expiresAt);gate.resolve();await pending;assert.equal(f.counters.prepare,0);assert.equal(f.counters.batch,0);
});
test('expiry after awaited SQL observation prevents subsequent Owner writes',async t=>{
 const f=await fixture(t),gate=deferred(),started=deferred();f.holdRead(async()=>{started.resolve();await gate.promise;});
 const pending=f.call('/api/owner-setup',{method:'POST',status:403,body:{operation_id:randomUUID(),request_id:null,expected_version:0,draft:draft('lunch')}});
 await started.promise;const counts={...f.counters};f.setClock(f.expiresAt);gate.resolve();await pending;
 assert.equal(f.counters.prepare,counts.prepare);assert.equal(f.counters.batch,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM owner_setup_versions').get().n,0);
});
test('SQLite API budgets reject every exhausted method before effects, including after a raw throw',()=>{
 let spyEffects=0;
 for(const allowed of ['exec','prepare','get','all','run']){
  const effects=[],budget=apiBudget(2),statement={get(){effects.push('get');spyEffects++;},all(){effects.push('all');spyEffects++;},run(){effects.push('run');spyEffects++;}};
  const sql=meteredSqlite({exec(){effects.push('exec');spyEffects++;},prepare(){effects.push('prepare');spyEffects++;return statement;}},budget);
  const prepared=sql.prepare('SELECT 1');
  if(allowed==='exec')sql.exec('SELECT 1');else if(allowed==='prepare')sql.prepare('SELECT 1');else prepared[allowed]();
  assert.deepEqual(effects,['prepare',allowed]);assert.equal(budget.calls,2);
  for(const denied of [()=>sql.exec('SELECT 1'),()=>sql.prepare('SELECT 1'),()=>prepared.get(),()=>prepared.all(),()=>prepared.run()]){
   assert.throws(denied,{code:'SQLITE_API_BUDGET_EXHAUSTED'});assert.equal(budget.calls,2);assert.equal(effects.length,2);
  }
 }
 const rawFailure=Error('fictional_raw_sql_failure'),budget=apiBudget(1);
 const sql=meteredSqlite({exec(){spyEffects++;throw rawFailure;}},budget);
 assert.throws(()=>sql.exec('SELECT 1'),error=>error===rawFailure);assert.equal(budget.calls,1);
 assert.throws(()=>sql.exec('SELECT 1'),{code:'SQLITE_API_BUDGET_EXHAUSTED'});assert.equal(budget.calls,1);assert.equal(spyEffects,11);assert.ok(spyEffects<=100);
});
test('a real memory database closes after exhaustion without unmetered rollback or replacing the original error',()=>{
 assert.ok(++created<=4);const raw=new DatabaseSync(':memory:'),local=apiBudget(2,()=>realSqlBudget.claim()),sql=meteredSqlite(raw,local);
 const before=realSqlBudget.calls,secondaryBefore=secondaryRollbackFailures.length;let original;
 try{
  sql.exec('BEGIN IMMEDIATE');const prepared=sql.prepare('SELECT 1');
  try{prepared.get();}catch(error){original=error;}
  assert.equal(original?.code,'SQLITE_API_BUDGET_EXHAUSTED');assert.equal(local.calls,2);assert.equal(realSqlBudget.calls,before+2);
  assert.equal(raw.isTransaction,true);assert.equal(preserveRollbackFailure(sql,original),original);
  assert.equal(local.calls,2);assert.equal(realSqlBudget.calls,before+2);assert.equal(secondaryRollbackFailures.length,secondaryBefore+1);
  assert.equal(secondaryRollbackFailures.at(-1).code,'SQLITE_API_BUDGET_EXHAUSTED');assert.equal(raw.isTransaction,true);
 }finally{sql.close();closed++;event({kind:'database_closed'});}
 assert.equal(raw.isOpen,false);
});
test('all disposable databases and finite counters close exactly once',()=>{
 assert.equal(created,4);assert.equal(closed,created);assert.equal(secondaryRollbackOverflow,false);assert.ok(requests<=200&&realSqlBudget.calls<=2000&&objects<=16&&objectBytes<=1048576);
 console.log('VXA_PACKAGE_MEMORY '+JSON.stringify({created,closed,requests,totalSQLiteApiCalls:realSqlBudget.calls,objects,objectBytes,events:events.length,secondaryRollbackFailures,secondaryRollbackOverflow,elapsed_ms:performance.now()-start}));
});
