import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import demo,{createDemoWorker,createStoredMediaComparisonService,createMediaReadAccess,FIXTURES,bytesOf,hashBytes,upload,processPreview,current,readPreview} from '../worker/index.js';
import {createComparisonTools} from '../worker/media-comparison.mjs';
import {environment} from './synthetic-storage.mjs';
const identity='comparison-synthetic-owner',owner=await hashBytes(identity),other=await hashBytes('comparison-other');
const tools=createComparisonTools();
function wiring(binding){
 const state={principal:{kind:'human',ref_sha256:owner},membership:{tenant_id:binding.tenant_id,principal_ref_sha256:owner,
  membership_id:'synthetic.comparison',role:'synthetic_fixture_reviewer',actions:['technical-review:read','preview:read'],status:'active',
  grant_revision:1,current_revision:1,expires_at:Math.floor(Date.now()/1000)+3600},object:{tenant_id:binding.tenant_id,owner_ref_sha256:owner,binding}};
 const access=createMediaReadAccess({resolvePrincipal:()=>state.principal,resolveMembership:()=>state.membership,resolveObject:()=>state.object});
 return {state,access};
}
async function setup(t,{image=FIXTURES.find(f=>f.width),preview=true}={}){
 const env=environment(t),{binding}=await upload(env,owner,'comparison.upload.0001',image.id,bytesOf(image));
 if(preview&&image.width)await processPreview(env,owner,{binding,operation_id:'comparison.preview.0001',expected_preview_version:0});
 const w=wiring(binding),service=createStoredMediaComparisonService({mediaReadAccess:w.access,environment:env});
 const worker=createDemoWorker({mediaComparisonServiceFactory:environment=>createStoredMediaComparisonService({mediaReadAccess:w.access,environment})});
 return {env,binding,image,service,worker,...w};
}
const request=(path,method='GET')=>new Request('https://synthetic.example'+path,{method,headers:{'oai-authenticated-user-id':identity}});
function records(env){return JSON.stringify(env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'demo_%' ORDER BY name").all().map(({name})=>[name,env.DB.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));}
async function unchanged(env,operation,{reads=null}={}){
 const before=records(env),changes=env.DB.db.prepare('SELECT total_changes() AS n').get().n,puts=env.BUCKET.puts,count=env.BUCKET.reads;
 const result=await operation();assert.equal(records(env),before);assert.equal(env.DB.db.prepare('SELECT total_changes() AS n').get().n,changes);assert.equal(env.BUCKET.puts,puts);
 if(reads!==null)assert.equal(env.BUCKET.reads-count,reads);return result;
}
for(const image of FIXTURES.filter(f=>f.width))test('exact stored original and preview for '+image.id+' are read-only and independently pinned',async t=>{
 const {env,binding,service,worker}=await setup(t,{image});
 const metadata=await unchanged(env,()=>service.read(owner,binding.session_id),{reads:0});
 assert.equal(metadata.status,'AVAILABLE');assert.equal(metadata.byte_verification,'NOT_PERFORMED');assert.equal(metadata.business_truth,'UNCONFIRMED');
 for(const kind of ['original','preview']){
  const result=await unchanged(env,()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,metadata[kind].evidence_id),{reads:1});
  assert.equal(await hashBytes(result.bytes),metadata[kind].content_sha256);assert.equal(result.evidence_id,metadata[kind].evidence_id);
  if(kind==='original')assert.deepEqual(result.bytes,bytesOf(image));
  const response=await unchanged(env,()=>worker.fetch(request('/api/media-'+kind+'?session='+binding.session_id+'&evidence='+metadata[kind].evidence_id),env),{reads:1});
  assert.equal(response.status,200);assert.equal(response.headers.get('X-Evidence-Id'),metadata[kind].evidence_id);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal(response.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
  assert.equal(response.headers.get('Content-Security-Policy'),"default-src 'none'; sandbox");assert.equal(await hashBytes(new Uint8Array(await response.arrayBuffer())),metadata[kind].content_sha256);
 }
});
test('no preview and byte-only samples return explicit metadata states without fetching originals',async t=>{
 for(const image of [FIXTURES.find(f=>f.width),FIXTURES.find(f=>!f.width)]){
  const {env,binding,service}=await setup(t,{image,preview:false});
  const view=await unchanged(env,()=>service.read(owner,binding.session_id),{reads:0});
  assert.equal(view.status,image.width?'NO_PREVIEW':'UNSUPPORTED');assert.equal(view.preview,null);
  await unchanged(env,()=>assert.rejects(()=>service.readOriginal(owner,binding.session_id,view.original.evidence_id),/comparison_no_preview|comparison_unsupported/),{reads:0});
 }
});
test('default service and Worker deny without reading database or bucket bindings',async()=>{
 const env=new Proxy({},{get(){throw Error('Bindings must not be read');}}),s=createStoredMediaComparisonService({environment:env});
 assert.deepEqual(Object.keys(s),['read','readOriginal','readPreview']);assert.ok(Object.isFrozen(s));
 for(const method of ['read','readOriginal','readPreview'])await assert.rejects(()=>s[method](owner,'synthetic.session','a'.repeat(64)),/comparison_denied/);
 for(const route of ['media-comparison','media-original','media-preview']){
  const pin=route==='media-comparison'?'':'&evidence='+'a'.repeat(64);
  assert.equal((await demo.fetch(request('/api/'+route+'?session=synthetic.session'+pin),env)).status,403);
 }
 const page=await demo.fetch(request('/media/compare?session=synthetic.session'),env),html=await page.text();
 assert.equal(page.status,200);assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'none'; img-src 'none'/);
 assert.ok(!html.includes(owner)&&!html.includes('synthetic.session'));assert.doesNotMatch(html,/<img|<form/);
});
for(const wiringCase of ['missing','throwing','partial','extra','wrong_method','accessor','plain_adapter'])test('malformed factory '+wiringCase+' grants no capability',async()=>{
 let bindingReads=0;
 const env=new Proxy({},{get(){bindingReads++;throw Error('Unexpected data lookup');}});
 let factory;
 if(wiringCase==='throwing')factory=()=>{throw Error('Unavailable');};
 if(wiringCase==='partial')factory=()=>({read:()=>{throw Error('Must not run');}});
 if(wiringCase==='extra')factory=()=>({read(){},readOriginal(){},readPreview(){},write(){}});
 if(wiringCase==='wrong_method')factory=()=>({read:1,readOriginal(){},readPreview(){}});
 if(wiringCase==='accessor')factory=()=>({get read(){throw Error('Must not evaluate');},readOriginal(){},readPreview(){}});
 if(wiringCase==='plain_adapter')factory=()=>createStoredMediaComparisonService({environment:env,mediaReadAccess:{authorize:()=>({})}});
 const worker=createDemoWorker({mediaComparisonServiceFactory:factory});
 assert.equal((await worker.fetch(request('/api/media-comparison?session=synthetic.session'),env)).status,403);assert.equal(bindingReads,0);
});
test('unsupported methods do not construct service or acquire a body',async()=>{
 let factories=0,bodyReads=0;
 const worker=createDemoWorker({mediaComparisonServiceFactory:()=>{factories++;throw Error('Must not construct');}});
 for(const route of ['/media/compare','/api/media-comparison','/api/media-original','/api/media-preview']){
  const r={url:'https://synthetic.example'+route+'?session=synthetic.session',method:'POST',headers:new Headers({'oai-authenticated-user-id':identity}),get body(){bodyReads++;throw Error('Must not read');}};
  const response=await worker.fetch(r,{});assert.equal(response.status,405);assert.equal(response.headers.get('Allow'),'GET');
 }
 assert.equal(factories,0);assert.equal(bodyReads,0);
});
for(const query of ['', '?session=bad%20id','?session=synthetic.session&session=synthetic.session','?session=synthetic.session&role=owner',
 '?session=synthetic.session&tenant=synthetic.restaurant','?session=synthetic.session&evidence='+'a'.repeat(64)])test('metadata rejects selectors '+query,async()=>{
 assert.equal((await demo.fetch(request('/api/media-comparison'+query),{})).status,400);
});
for(const query of ['?session=synthetic.session','?session=synthetic.session&evidence=bad','?session=synthetic.session&evidence='+'a'.repeat(64)+'&evidence='+'a'.repeat(64),
 '?session=synthetic.session&evidence='+'a'.repeat(64)+'&owner='+owner])test('image rejects missing/duplicate/authority selectors '+query,async()=>{
 assert.equal((await demo.fetch(request('/api/media-original'+query),{})).status,400);
});
test('new two-parameter exception does not change old routes and cannot bypass identity',async()=>{
 assert.equal((await demo.fetch(request('/api/preview?session=synthetic.session&evidence='+'a'.repeat(64)),{})).status,400);
 assert.equal((await demo.fetch(new Request('https://synthetic.example/api/media-comparison?session=synthetic.session'),{})).status,401);
 const route=readFileSync(new URL('../app/media/compare/route.ts',import.meta.url),'utf8');assert.match(route,/import demo from/);assert.match(route,/demo.fetch\(request, env\)/);assert.doesNotMatch(route,/createStored|createDemoWorker/);
});
for(const change of ['owner','tenant','binding','principal','revoked','expired','scope','rights_missing','rights_revoked','rights_expired','rights_revision'])test('known denial '+change+' precedes R2 and writes',async t=>{
 const {env,binding,service,state}=await setup(t);let actor=owner;
 if(change==='owner')actor=other;
 if(change==='tenant')state.membership.tenant_id='synthetic.other';
 if(change==='binding')state.object={...state.object,binding:{...binding,review_id:'0'.repeat(64)}};
 if(change==='principal')state.principal.ref_sha256=other;
 if(change==='revoked')state.membership.status='revoked';
 if(change==='expired')state.membership.expires_at=1;
 if(change==='scope')state.membership.actions=['technical-review:read'];
 if(change==='rights_missing')env.DB.db.prepare('DELETE FROM demo_image_permissions WHERE session_id=?').run(binding.session_id);
 if(change==='rights_revoked')env.DB.db.prepare('UPDATE demo_image_permissions SET internal_review=0 WHERE session_id=?').run(binding.session_id);
 if(change==='rights_expired')env.DB.db.prepare('UPDATE demo_image_permissions SET expires_at=1 WHERE session_id=?').run(binding.session_id);
 if(change==='rights_revision')env.DB.db.prepare('UPDATE demo_image_permissions SET revision=1.5 WHERE session_id=?').run(binding.session_id);
 await unchanged(env,()=>assert.rejects(()=>service.read(actor,binding.session_id)),{reads:0});
 await unchanged(env,()=>assert.rejects(()=>service.readOriginal(actor,binding.session_id,'a'.repeat(64))),{reads:0});
});
test('distinct Team request-style identity is not original media owner',async t=>{
 const {env,binding,service,state}=await setup(t);state.principal.ref_sha256=other;state.membership.principal_ref_sha256=other;state.membership.role='team_reviewer';
 await unchanged(env,()=>assert.rejects(()=>service.read(other,binding.session_id),/comparison_not_found/),{reads:0});
 await unchanged(env,()=>assert.rejects(()=>service.read(owner,binding.session_id),/media_read_denied/),{reads:0});
});
for(const mode of ['wrong_pin','corrupt_session','missing_record','corrupt_preview','corrupt_audit'])test(mode+' cannot admit original bytes',async t=>{
 const {env,binding,service}=await setup(t);const view=await service.read(owner,binding.session_id);
 if(mode==='corrupt_session')env.DB.db.prepare("UPDATE demo_sessions SET result=json_set(result,'$.verification_attempt',2) WHERE session_id=?").run(binding.session_id);
 // Query-result faults leave immutable triggers and stored evidence intact.
 if(mode==='missing_record'||mode==='corrupt_preview'||mode==='corrupt_audit'){
  const prepare=env.DB.prepare.bind(env.DB);env.DB.prepare=sql=>{
   const s=prepare(sql),bind=s.bind;s.bind=function(...args){const b=bind.apply(this,args);
    if(mode==='missing_record'&&sql.includes('SELECT kind,record_id,record')){const all=b.all;b.all=async()=>({results:(await all.call(b)).results.slice(1)});}
    if(mode==='corrupt_preview'&&sql.includes('SELECT * FROM demo_image_previews')){const first=b.first;b.first=async()=>{const row=await first.call(b);return {...row,png:new Uint8Array([1,2,3])};};}
    if(mode==='corrupt_audit'&&sql.includes('SELECT record FROM demo_image_audit'))b.first=async()=>({record:'{}'});
    return b;};return s;
  };
 }
 await unchanged(env,()=>assert.rejects(()=>service.readOriginal(owner,binding.session_id,mode==='wrong_pin'?'0'.repeat(64):view.original.evidence_id)),{reads:0});
});
for(const kind of ['original','preview'])for(const mode of ['rights','grant','source'])test(kind+' withholds after in-flight '+mode+' change',async t=>{
 const {env,binding,service,state}=await setup(t),view=await service.read(owner,binding.session_id);
 env.BUCKET.afterGet=()=>{
  if(mode==='rights')env.DB.db.prepare('UPDATE demo_image_permissions SET internal_review=0,revision=revision+1 WHERE session_id=?').run(binding.session_id);
  if(mode==='grant')state.membership.status='revoked';
  if(mode==='source')env.DB.db.prepare("UPDATE demo_sessions SET result=json_set(result,'$.verification_attempt',2) WHERE session_id=?").run(binding.session_id);
 };
 const reads=env.BUCKET.reads,puts=env.BUCKET.puts;
 await assert.rejects(()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id));
 assert.equal(env.BUCKET.reads,reads+1);assert.equal(env.BUCKET.puts,puts);
});
for(const mode of ['bytes','version','type','size','missing'])test('stored original '+mode+' mismatch never returns substitute fixture bytes',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id),object=[...env.BUCKET.objects.values()][0];
 if(mode==='bytes')object.bytes=new Uint8Array(object.bytes).fill(0);
 if(mode==='version')object.version='changed';if(mode==='type')object.httpMetadata={contentType:'text/plain'};
 if(mode==='size')object.bytes=new Uint8Array([1]);if(mode==='missing')env.BUCKET.objects.clear();
 await unchanged(env,()=>assert.rejects(()=>service.readOriginal(owner,binding.session_id,view.original.evidence_id),/comparison_original_unavailable/),{reads:1});
});
test('successful metadata/page and missing session have precise private states',async t=>{
 const {env,binding,worker}=await setup(t);
 const response=await worker.fetch(request('/api/media-comparison?session='+binding.session_id),env);assert.equal(response.status,200);
 const view=await response.json();tools.envelope(view,owner,binding.session_id);
 const page=await worker.fetch(request('/media/compare?session='+binding.session_id),env),html=await page.text();
 assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'self'; img-src 'self'/);assert.match(html,/Stored original/);assert.match(html,/UNCONFIRMED/);
 const absent=await worker.fetch(request('/media/compare?session=synthetic.absent'),env),body=await absent.text();
 assert.match(absent.headers.get('Content-Security-Policy'),/connect-src 'none'; img-src 'none'/);assert.ok(!body.includes(owner)&&!body.includes('synthetic.absent'));
 assert.match(body,/,null,null,null,"empty"/);
});
test('existing current and preview exports cannot request metadata-only bypass',async t=>{
 const {env,binding,access}=await setup(t);const reads=env.BUCKET.reads;
 assert.equal((await current(env,owner,binding,access,'preview:read',false)).view.current_eligibility.state,'VERIFIED');
 assert.equal(env.BUCKET.reads,reads+1);const before=env.BUCKET.reads;
 await readPreview(env,owner,binding,access,false);assert.equal(env.BUCKET.reads,before+2);
});
test('wire validator rejects truth promotion, extra authority and mismatched source linkage',async t=>{
 const {binding,service}=await setup(t),valid=await service.read(owner,binding.session_id);
 for(const mutate of [v=>{v.business_truth='CONFIRMED';},v=>{v.role='owner';},v=>{v.preview.source_sha256='0'.repeat(64);},v=>{v.owner_ref=other;},v=>{v.binding.tenant_id='synthetic.other';}]){
  const v=structuredClone(valid);mutate(v);assert.throws(()=>tools.envelope(v,owner,binding.session_id));
 }
});

test('revision-zero schema guard stays enabled; malformed revision fixture must not bypass it',async t=>{
 const {env,binding,service}=await setup(t),before=records(env);
 assert.throws(()=>env.DB.db.prepare('UPDATE demo_image_permissions SET revision=0 WHERE session_id=?').run(binding.session_id),/CHECK constraint failed/);
 assert.equal(records(env),before);assert.equal((await service.read(owner,binding.session_id)).status,'AVAILABLE');
 env.DB.db.prepare('UPDATE demo_image_permissions SET revision=1.5 WHERE session_id=?').run(binding.session_id);
 await unchanged(env,()=>assert.rejects(()=>service.read(owner,binding.session_id),/image_authority_expired/),{reads:0});
});

function storageTrap(){
 const events=[];
 const environment=new Proxy({},{get(target,key){events.push(String(key));throw Error('Construction must deny before any binding lookup');}});
 return {events,environment};
}
async function constructionDenies(access){
 const {environment,events}=storageTrap(),service=createStoredMediaComparisonService({mediaReadAccess:access,environment});
 for(const method of ['read','readOriginal','readPreview']){
  await assert.rejects(()=>service[method](owner,'synthetic.absent','a'.repeat(64)),e=>e.code==='comparison_denied'&&e.status===403);
 }
 const worker=createDemoWorker({mediaComparisonServiceFactory:environment=>createStoredMediaComparisonService({mediaReadAccess:access,environment})});
 for(const route of ['media-comparison','media-original','media-preview']){
  const suffix=route==='media-comparison'?'':'&evidence='+'a'.repeat(64);
  const response=await worker.fetch(request('/api/'+route+'?session=synthetic.absent'+suffix),environment);
  assert.equal(response.status,403);assert.equal((await response.json()).error,'comparison_denied');
 }
 const page=await worker.fetch(request('/media/compare?session=synthetic.absent'),environment);
 assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'none'; img-src 'none'/);
 assert.deepEqual(events,[]);
}
const resolverNames=['resolvePrincipal','resolveMembership','resolveObject'];
for(const name of resolverNames)for(const bad of ['missing','undefined','null','number','object','string'])test('F1 '+name+' '+bad+' denies every comparison method before storage',async()=>{
 let calls=0;const resolvers=Object.fromEntries(resolverNames.map(key=>[key,()=>{calls++;return null;}]));
 if(bad==='missing')delete resolvers[name];
 else resolvers[name]=({undefined:undefined,null:null,number:1,object:{},string:'resolver'})[bad];
 const access=createMediaReadAccess(resolvers);assert.equal(calls,0,'qualifying construction must not probe resolvers');
 await constructionDenies(access);assert.equal(calls,0);
 await assert.rejects(()=>access.authorize({owner},{},'preview:read'),/media_read_denied/);assert.equal(calls,0,'legacy incomplete adapter still denies before resolver execution');
});
for(const bad of [null,0,{},'clock',false])test('F1 invalid optional clock '+String(bad)+' denies before bindings',async()=>{
 let calls=0;const resolvers=Object.fromEntries(resolverNames.map(name=>[name,()=>{calls++;return null;}]));resolvers.now=bad;
 const access=createMediaReadAccess(resolvers);await constructionDenies(access);assert.equal(calls,0);
 await assert.rejects(()=>access.authorize({owner},{},'preview:read'),/media_read_denied/);assert.equal(calls,0);
});
test('F1 absent factory resolvers remain legacy deny-only and comparison-ineligible',async()=>{
 const access=createMediaReadAccess();await constructionDenies(access);
 await assert.rejects(()=>access.authorize({owner},{},'preview:read'),/media_read_denied/);
});
for(const name of [...resolverNames,'now'])test('F1 changing accessor '+name+' cannot qualify a different second value',async()=>{
 let reads=0,calls=0;const valid=()=>{calls++;return null;};
 const resolvers={resolvePrincipal:valid,resolveMembership:valid,resolveObject:valid,now:()=>Math.floor(Date.now()/1000)};
 Object.defineProperty(resolvers,name,{get(){reads++;return reads===1?(name==='now'?0:undefined):valid;},enumerable:true});
 const access=createMediaReadAccess(resolvers);assert.equal(reads,1);assert.equal(calls,0);
 await constructionDenies(access);assert.equal(reads,1);assert.equal(calls,0);
});
for(const name of [...resolverNames,'now'])test('F1 throwing accessor '+name+' preserves factory failure and Worker denial without storage',async()=>{
 let reads=0;const resolvers={resolvePrincipal:()=>null,resolveMembership:()=>null,resolveObject:()=>null,now:()=>1};
 Object.defineProperty(resolvers,name,{get(){reads++;throw Error('Cannot capture resolver');},enumerable:true});
 assert.throws(()=>createMediaReadAccess(resolvers),/Cannot capture resolver/);assert.equal(reads,1);
 const {environment,events}=storageTrap(),worker=createDemoWorker({mediaComparisonServiceFactory:environment=>
  createStoredMediaComparisonService({environment,mediaReadAccess:createMediaReadAccess(resolvers)})});
 for(const route of ['media-comparison','media-original','media-preview']){
  const prior=reads,response=await worker.fetch(request('/api/'+route+'?session=synthetic.absent'+(route==='media-comparison'?'':'&evidence='+'a'.repeat(64))),environment);
  assert.equal(response.status,403);assert.equal(reads,prior+1);
 }
 assert.deepEqual(events,[]);
});
test('F1 valid getters are captured once in legacy order and later mutation cannot replace captured functions',async t=>{
 const {env,binding,state}=await setup(t),reads=[],calls=[];
 const funcs={resolvePrincipal:()=>{calls.push('principal');return state.principal;},resolveMembership:()=>{calls.push('membership');return state.membership;},
  resolveObject:()=>{calls.push('object');return state.object;},now:()=>{calls.push('clock');return Math.floor(Date.now()/1000);}};
 const resolvers={};
 for(const name of [...resolverNames,'now'])Object.defineProperty(resolvers,name,{get(){reads.push(name);return reads.filter(x=>x===name).length===1?funcs[name]:null;},configurable:true,enumerable:true});
 const access=createMediaReadAccess(resolvers);assert.deepEqual(reads,[...resolverNames,'now']);assert.deepEqual(calls,[]);
 for(const name of [...resolverNames,'now'])Object.defineProperty(resolvers,name,{get(){throw Error('Captured construction must not be re-read');},configurable:true});
 const service=createStoredMediaComparisonService({mediaReadAccess:access,environment:env});
 const view=await service.read(owner,binding.session_id);assert.equal(view.status,'AVAILABLE');
 await service.readOriginal(owner,binding.session_id,view.original.evidence_id);await service.readPreview(owner,binding.session_id,view.preview.evidence_id);
 assert.deepEqual(reads,[...resolverNames,'now']);assert.ok(['principal','membership','object','clock'].every(name=>calls.includes(name)));
 // Current records, rather than replacement functions, still control subsequent authorization.
 state.membership.status='revoked';await assert.rejects(()=>service.read(owner,binding.session_id),/media_read_denied/);
});
for(const mode of ['omitted','undefined','function'])test('F1 valid clock '+mode+' preserves ordinary authorized comparison',async t=>{
 const {env,binding,state}=await setup(t),resolvers={resolvePrincipal:()=>state.principal,resolveMembership:()=>state.membership,resolveObject:()=>state.object};
 if(mode==='undefined')resolvers.now=undefined;if(mode==='function')resolvers.now=()=>Math.floor(Date.now()/1000);
 const service=createStoredMediaComparisonService({mediaReadAccess:createMediaReadAccess(resolvers),environment:env});
 const view=await unchanged(env,()=>service.read(owner,binding.session_id),{reads:0});assert.equal(view.status,'AVAILABLE');
});

function sessionReadFault(env,transform){
 const prepare=env.DB.prepare.bind(env.DB);
 env.DB.prepare=sql=>{
  const statement=prepare(sql),bind=statement.bind;
  statement.bind=function(...args){const bound=bind.apply(this,args);
   if(sql.startsWith('SELECT * FROM demo_sessions WHERE session_id=? AND owner_ref=?')){
    const first=bound.first;bound.first=async()=>transform(await first.call(bound));
   }
   return bound;
  };return statement;
 };
}
for(const kind of ['original','preview'])for(const fault of ['wrong','empty','missing','null','number','object'])test('F2 '+kind+' rejects '+fault+' actual locator before R2',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id);
 sessionReadFault(env,row=>{
  const altered={...row};if(fault==='missing')delete altered.r2_key;
  else altered.r2_key=({wrong:'synthetic/unbound',empty:'',null:null,number:7,object:{key:'synthetic/unbound'}})[fault];
  return altered;
 });
 await unchanged(env,()=>assert.rejects(()=>service.read(owner,binding.session_id),/comparison_locator_mismatch/),{reads:0});
 await unchanged(env,()=>assert.rejects(()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id),/comparison_locator_mismatch/),{reads:0});
});
for(const kind of ['original','preview'])test('F2 '+kind+' rejects persisted wrong key even if that object has identical bytes and version',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id),old=[...env.BUCKET.objects.values()][0],wrong='synthetic/unbound-copy';
 env.BUCKET.objects.set(wrong,{...old,bytes:new Uint8Array(old.bytes)});
 env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run(wrong,binding.session_id);
 await unchanged(env,()=>assert.rejects(()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id),/comparison_locator_mismatch/),{reads:0});
});
for(const kind of ['original','preview'])test('F2 '+kind+' key change between admission collections denies before R2',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id);let collections=0;
 const prepare=env.DB.prepare.bind(env.DB);
 env.DB.prepare=sql=>{const statement=prepare(sql),bind=statement.bind;statement.bind=function(...args){const bound=bind.apply(this,args);
  if(sql.startsWith('SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=?')){
   const first=bound.first;bound.first=async()=>{if(++collections===2)env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run('synthetic/between-snapshots',binding.session_id);return first.call(bound);};
  }return bound;};return statement;};
 const reads=env.BUCKET.reads,puts=env.BUCKET.puts;
 await assert.rejects(()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id),/comparison_locator_mismatch/);
 assert.equal(collections,2);assert.equal(env.BUCKET.reads,reads);assert.equal(env.BUCKET.puts,puts);
});
for(const kind of ['original','preview'])test('F2 '+kind+' rejects key change during original retrieval and never returns bytes',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id),keys=[];
 const saved=env.DB.db.prepare('SELECT r2_key,session_record FROM demo_sessions WHERE session_id=?').get(binding.session_id);
 assert.equal(await hashBytes(saved.r2_key),JSON.parse(saved.session_record).slots[0].storage_locator_sha256);
 const get=env.BUCKET.get.bind(env.BUCKET);env.BUCKET.get=async key=>{keys.push(key);return get(key);};
 env.BUCKET.afterGet=()=>env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run('synthetic/changed-during-read',binding.session_id);
 const puts=env.BUCKET.puts;await assert.rejects(()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id),/comparison_locator_mismatch/);
 assert.deepEqual(keys,[saved.r2_key]);assert.equal(env.BUCKET.puts,puts);
});
for(const kind of ['original','preview'])test('F2 '+kind+' late key change inside final metadata collection is caught by final exact-key read',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id);let fullReads=0;
 sessionReadFault(env,row=>{
  // Each collection reads one outer source and two preview source snapshots.
  // This changes the key after the last source snapshot in the final collection.
  if(++fullReads===9)env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run('synthetic/late-final-collection',binding.session_id);
  return row;
 });
 const reads=env.BUCKET.reads;await assert.rejects(()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id),/comparison_locator_mismatch/);
 assert.equal(fullReads,9);assert.equal(env.BUCKET.reads,reads+1);
});
test('F2 valid comparison fetch uses the exact committed locator and never writes',async t=>{
 const {env,binding,service}=await setup(t),view=await service.read(owner,binding.session_id),row=env.DB.db.prepare('SELECT r2_key,session_record FROM demo_sessions WHERE session_id=?').get(binding.session_id),keys=[];
 const get=env.BUCKET.get.bind(env.BUCKET);env.BUCKET.get=async key=>{keys.push(key);return get(key);};
 for(const kind of ['original','preview'])await unchanged(env,()=>service[kind==='original'?'readOriginal':'readPreview'](owner,binding.session_id,view[kind].evidence_id),{reads:1});
 assert.deepEqual(keys,[row.r2_key,row.r2_key]);assert.equal(await hashBytes(row.r2_key),JSON.parse(row.session_record).slots[0].storage_locator_sha256);
});
