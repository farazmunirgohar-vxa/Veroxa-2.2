import test from 'node:test';
import assert from 'node:assert/strict';
import demo,{createDemoWorker,createTeamMediaReadAccess,createTeamMediaComparisonService,createStoredMediaComparisonService,
 createMediaReadAccess,FIXTURES,bytesOf,hashBytes,upload,processPreview,current,readPreview} from '../worker/index.js';
import {createComparisonTools} from '../worker/media-comparison.mjs';
import {environment} from './synthetic-storage.mjs';
const tools=createComparisonTools(),owner=await hashBytes('assigned-source-owner'),team=await hashBytes('assigned-team-reader'),other=await hashBytes('unassigned-reader');
const sort=v=>v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;
const canonical=v=>JSON.stringify(sort(v));
const sign=async payload=>({...payload,assignment_ref_sha256:await hashBytes(canonical(payload))});
const identity='assigned-team-reader';
const request=(path,method='GET',actor=identity)=>new Request('https://synthetic.example'+path,{method,headers:{'oai-authenticated-user-id':actor}});
function ownerAccess(binding,sourceOwner){return createMediaReadAccess({
 resolvePrincipal:()=>({kind:'human',ref_sha256:sourceOwner}),
 resolveMembership:()=>({tenant_id:binding.tenant_id,principal_ref_sha256:sourceOwner,membership_id:'synthetic.owner-fixture',
  role:'synthetic_fixture_reviewer',actions:['technical-review:read','preview:read'],status:'active',grant_revision:1,current_revision:1,expires_at:Number.MAX_SAFE_INTEGER}),
 resolveObject:()=>({tenant_id:binding.tenant_id,owner_ref_sha256:sourceOwner,binding})});}
async function setup(t,{image=FIXTURES.find(f=>f.width),preview=true,sourceOwner=owner,reader=team,env=environment(t),operation='assigned.upload.0001'}={}){
 const {binding}=await upload(env,sourceOwner,operation,image.id,bytesOf(image));
 if(preview&&image.width)await processPreview(env,sourceOwner,{binding,operation_id:operation+'.preview',expected_preview_version:0});
 const legacy=ownerAccess(binding,sourceOwner),ownerService=createStoredMediaComparisonService({mediaReadAccess:legacy,environment:env});
 const metadata=await ownerService.read(sourceOwner,binding.session_id);
 // The only assignment issuer in this slice is deterministic synthetic test setup.
 const payload={schema_version:'veroxa.synthetic-team-media-assignment/v1',kind:'synthetic_team_media_reader',tenant_id:binding.tenant_id,
  reader_ref_sha256:reader,source_owner_ref_sha256:sourceOwner,binding,original_ref_sha256:metadata.original.evidence_id,
  preview_id:metadata.preview?.evidence_id??null,assignment_version:1,action:'media-comparison:read'};
 const state={principal:{kind:'human',ref_sha256:reader},assignment:{record:await sign(payload),status:'active',current_version:1,expires_at:2000000000},
  object:{tenant_id:binding.tenant_id,owner_ref_sha256:sourceOwner,binding,original_ref_sha256:payload.original_ref_sha256,preview_id:payload.preview_id},at:1900000000,
  counts:{principal:0,assignment:0,object:0},hook:null,targets:[]};
 const resolvers={
  resolvePrincipal:target=>{state.targets.push(target);state.counts.principal++;state.hook?.('principal',state.counts.principal);return target.reader_ref_sha256===reader?state.principal:null;},
  resolveAssignment:target=>{state.counts.assignment++;state.hook?.('assignment',state.counts.assignment);return target.reader_ref_sha256===reader&&target.session_id===binding.session_id?state.assignment:null;},
  resolveObject:target=>{state.counts.object++;state.hook?.('object',state.counts.object);return target.reader_ref_sha256===reader&&target.source_owner_ref_sha256===sourceOwner?state.object:null;},
  now:()=>state.at};
 const access=createTeamMediaReadAccess(resolvers),service=createTeamMediaComparisonService({mediaReadAccess:access,environment:env});
 const worker=createDemoWorker({mediaComparisonServiceFactory:environment=>createTeamMediaComparisonService({mediaReadAccess:access,environment})});
 return {env,binding,image,state,payload,resolvers,access,service,worker,legacy,ownerService,metadata,reader,sourceOwner};
}
function records(env){return canonical(env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
 .map(({name})=>[name,env.DB.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));}
async function unchanged(env,fn,reads=null){
 const before=records(env),changes=env.DB.db.prepare('SELECT total_changes() AS n').get().n,puts=env.BUCKET.puts,count=env.BUCKET.reads;
 const result=await fn();assert.equal(records(env),before);assert.equal(env.DB.db.prepare('SELECT total_changes() AS n').get().n,changes);assert.equal(env.BUCKET.puts,puts);
 if(reads!==null)assert.equal(env.BUCKET.reads-count,reads);return result;
}
for(const image of FIXTURES.filter(f=>f.width))test('assigned distinct Team reads exact persisted pair: '+image.id,async t=>{
 const s=await setup(t,{image}),{env,binding,service,worker,state,metadata}=s;
 const v=await unchanged(env,()=>service.read(team,binding.session_id),0);tools.readerEnvelope(v,team,binding.session_id);
 assert.equal(v.team_ref,team);assert.equal(v.comparison.owner_ref,owner);assert.deepEqual(v.comparison,metadata);
 assert.equal(v.assignment.assignment_ref_sha256,state.assignment.record.assignment_ref_sha256);
 assert.deepEqual(Object.keys(service),['read','readOriginal','readPreview']);assert.ok(Object.isFrozen(service));
 for(const kind of ['original','preview']){
  const pin=metadata[kind].evidence_id;
  const result=await unchanged(env,()=>service[kind==='original'?'readOriginal':'readPreview'](team,binding.session_id,pin),1);
  assert.equal(await hashBytes(result.bytes),metadata[kind].content_sha256);if(kind==='original')assert.deepEqual(result.bytes,bytesOf(image));
  const r=await unchanged(env,()=>worker.fetch(request('/api/media-'+kind+'?session='+binding.session_id+'&evidence='+pin),env),1);
  assert.equal(r.status,200);assert.equal(r.headers.get('X-Evidence-Id'),pin);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
  assert.equal(r.headers.get('Cross-Origin-Resource-Policy'),'same-origin');assert.equal(await hashBytes(new Uint8Array(await r.arrayBuffer())),metadata[kind].content_sha256);
 }
 assert.ok(state.targets.every(x=>Object.isFrozen(x)&&Object.keys(x).join(',')==='reader_ref_sha256,session_id'&&x.reader_ref_sha256===team));
 const page=await worker.fetch(request('/media/compare?session='+binding.session_id),env);assert.match(await page.text(),/Explicitly assigned synthetic Team reader/);
 assert.match(page.headers.get('Content-Security-Policy'),/img-src 'self'/);
});
test('legacy and Team capability brands remain separate; public readers never impersonate source owner',async t=>{
 const s=await setup(t),{env,binding,access,legacy,ownerService,metadata}=s;
 assert.deepEqual(await ownerService.read(owner,binding.session_id),metadata);
 for(const service of [createTeamMediaComparisonService({mediaReadAccess:legacy,environment:env}),createStoredMediaComparisonService({mediaReadAccess:access,environment:env})])
  await unchanged(env,()=>assert.rejects(()=>service.read(team,binding.session_id),/comparison_denied/),0);
 await unchanged(env,()=>assert.rejects(()=>current(env,owner,binding,access,'preview:read')),0);
 await unchanged(env,()=>assert.rejects(()=>readPreview(env,owner,binding,access)),0);
 await unchanged(env,()=>assert.rejects(()=>ownerService.read(team,binding.session_id)),0);
});
function trap(){let count=0;return {env:new Proxy({},{get(){count++;throw Error('Storage touched');}}),count:()=>count};}
for(const mode of ['missing','partial','invalid','clock','throwing_getter','plain','legacy'])test('Team construction '+mode+' denies before storage access',async()=>{
 const {env,count}=trap();let adapter;
 if(mode==='missing')adapter=createTeamMediaReadAccess();
 if(mode==='partial')adapter=createTeamMediaReadAccess({resolvePrincipal(){}});
 if(mode==='invalid')adapter=createTeamMediaReadAccess({resolvePrincipal:1,resolveAssignment(){},resolveObject(){},now(){}});
 if(mode==='clock')adapter=createTeamMediaReadAccess({resolvePrincipal(){},resolveAssignment(){},resolveObject(){},now:0});
 if(mode==='throwing_getter')adapter=createTeamMediaReadAccess({get resolvePrincipal(){throw Error('No');}});
 if(mode==='plain')adapter={resolve(){},authorize(){}};
 if(mode==='legacy')adapter=createMediaReadAccess();
 const service=createTeamMediaComparisonService({mediaReadAccess:adapter,environment:env});
 for(const method of ['read','readOriginal','readPreview'])await assert.rejects(()=>service[method](team,'synthetic.no-object','a'.repeat(64)),/comparison_denied/);
 const worker=createDemoWorker({mediaComparisonServiceFactory:environment=>createTeamMediaComparisonService({mediaReadAccess:adapter,environment})});
 assert.equal((await worker.fetch(request('/api/media-comparison?session=synthetic.no-object'),env)).status,403);assert.equal(count(),0);
});
for(const key of ['resolvePrincipal','resolveAssignment','resolveObject','now'])test('Team resolver '+key+' captured once for both brand and use',async t=>{
 const s=await setup(t);let calls=0;
 const r={...s.resolvers};Object.defineProperty(r,key,{enumerable:true,get(){calls++;return calls===1?null:s.resolvers[key];}});
 const {env,count}=trap(),service=createTeamMediaComparisonService({environment:env,mediaReadAccess:createTeamMediaReadAccess(r)});
 await assert.rejects(()=>service.read(team,s.binding.session_id),/comparison_denied/);assert.equal(calls,1);assert.equal(count(),0);
 const captured={...s.resolvers},access=createTeamMediaReadAccess(captured);captured[key]=()=>{throw Error('Replaced wiring must not execute');};
 const valid=createTeamMediaComparisonService({environment:s.env,mediaReadAccess:access});assert.equal((await valid.read(team,s.binding.session_id)).team_ref,team);
});
for(const mode of ['absent','revoked','expired','stale','digest','reader','owner_equal','tenant','binding','original','preview','version','action','kind','role_extra','request_grant','principal_service','principal_other','object_owner','object_binding','object_original','object_preview','object_tenant','record_accessor','record_prototype'])
 test('Team exact authority denial '+mode+' exposes no bytes',async t=>{
 const s=await setup(t),{env,state,binding,service}=s;let record={...state.assignment.record};
 if(mode==='absent')state.assignment=null;
 if(mode==='revoked')state.assignment.status='revoked';if(mode==='expired')state.assignment.expires_at=state.at;
 if(mode==='stale')state.assignment.current_version=2;
 if(mode==='digest')record.assignment_ref_sha256='0'.repeat(64);
 if(mode==='reader')record.reader_ref_sha256=other;if(mode==='owner_equal')record.source_owner_ref_sha256=team;
 if(mode==='tenant')record.tenant_id='synthetic.other';if(mode==='binding')record.binding={...record.binding,review_id:'0'.repeat(64)};
 if(mode==='original')record.original_ref_sha256='0'.repeat(64);if(mode==='preview')record.preview_id='0'.repeat(64);
 if(mode==='version')record.assignment_version=1.5;if(mode==='action')record.action='technical-review:approve';if(mode==='kind')record.kind='synthetic_team_reader';
 if(mode==='role_extra')record.role='owner';
 if(mode==='request_grant')state.assignment={kind:'synthetic_team_reader',team_ref:team,tenant_id:'synthetic.restaurant',owner_ref:owner};
 if(mode==='principal_service')state.principal.kind='service';if(mode==='principal_other')state.principal.ref_sha256=other;
 if(mode==='object_owner')state.object.owner_ref_sha256=other;if(mode==='object_binding')state.object.binding={...binding,review_id:'0'.repeat(64)};
 if(mode==='object_original')state.object.original_ref_sha256='0'.repeat(64);if(mode==='object_preview')state.object.preview_id='0'.repeat(64);if(mode==='object_tenant')state.object.tenant_id='synthetic.other';
 if(mode==='record_accessor')Object.defineProperty(record,'action',{enumerable:true,get(){throw Error('Must not read accessor');}});
 if(mode==='record_prototype')record=Object.assign(Object.create({}),record);
 if(state.assignment?.record)state.assignment.record=record;
 await unchanged(env,()=>assert.rejects(()=>service.read(team,binding.session_id)),0);
 await unchanged(env,()=>assert.rejects(()=>service.readOriginal(team,binding.session_id,s.metadata.original.evidence_id)),0);
 const blocked=trap(),denied=createTeamMediaComparisonService({environment:blocked.env,mediaReadAccess:s.access});
 await assert.rejects(()=>denied.read(team,binding.session_id));assert.equal(blocked.count(),0);
});
test('resigned mismatched assignment cannot replace source evidence',async t=>{
 const s=await setup(t);for(const key of ['binding','original_ref_sha256','preview_id']){
  const payload={...s.payload,[key]:key==='binding'?{...s.binding,review_id:'f'.repeat(64)}:'f'.repeat(64)};
  s.state.assignment.record=await sign(payload);s.state.object={tenant_id:payload.tenant_id,owner_ref_sha256:owner,binding:payload.binding,original_ref_sha256:payload.original_ref_sha256,preview_id:payload.preview_id};
  await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.binding.session_id)),0);
 }
});
test('two distinct reader/source pairs cannot select each other in either direction',async t=>{
 const a=await setup(t),b=await setup(t,{env:a.env,sourceOwner:other,reader:await hashBytes('second-team'),operation:'assigned.upload.0002'});
 for(const [allowed,denied] of [[a,b],[b,a]]){
  assert.equal((await allowed.service.read(allowed.reader,allowed.binding.session_id)).comparison.owner_ref,allowed.sourceOwner);
  await unchanged(a.env,()=>assert.rejects(()=>allowed.service.read(allowed.reader,denied.binding.session_id)),0);
  await unchanged(a.env,()=>assert.rejects(()=>allowed.service.read(denied.reader,allowed.binding.session_id)),0);
 }
});
for(const phase of ['principal','assignment','object'])for(const occurrence of [1,2,3])test('changed '+phase+' during awaited resolution '+occurrence+' fails closed',async t=>{
 const s=await setup(t);s.state.hook=(kind,n)=>{if(kind===phase&&n===occurrence){
  if(phase==='principal')s.state.principal.ref_sha256=other;
  if(phase==='assignment')s.state.assignment.status='revoked';
  if(phase==='object')s.state.object.owner_ref_sha256=other;
 }};
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.binding.session_id)),0);
});
for(const kind of ['original','preview'])for(const mode of ['assignment','principal','object','expiry','rights','locator'])test(kind+' withholds after admitted R2 '+mode+' change',async t=>{
 const s=await setup(t),{env,state,binding,metadata}=s;
 env.BUCKET.afterGet=()=>{
  if(mode==='assignment')state.assignment.status='revoked';if(mode==='principal')state.principal.ref_sha256=other;if(mode==='object')state.object.owner_ref_sha256=other;
  if(mode==='expiry')state.at=state.assignment.expires_at;
  if(mode==='rights')env.DB.db.prepare('UPDATE demo_image_permissions SET internal_review=0,revision=revision+1 WHERE session_id=?').run(binding.session_id);
  if(mode==='locator')env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run('synthetic.changed-key',binding.session_id);
 };
 const reads=env.BUCKET.reads,puts=env.BUCKET.puts;
 await assert.rejects(()=>s.service[kind==='original'?'readOriginal':'readPreview'](team,binding.session_id,metadata[kind].evidence_id));
 assert.equal(env.BUCKET.reads-reads,1);assert.equal(env.BUCKET.puts,puts);
});
for(const mode of ['locator','rights','original_bytes','original_version','preview_blob','wrong_pin'])test('assigned path retains '+mode+' checks',async t=>{
 const s=await setup(t),{env,binding,metadata}=s;
 if(mode==='locator')env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run('synthetic.changed-key',binding.session_id);
 if(mode==='rights')env.DB.db.prepare('UPDATE demo_image_permissions SET internal_review=0 WHERE session_id=?').run(binding.session_id);
 if(mode==='original_bytes')[...env.BUCKET.objects.values()][0].bytes.fill(0);
 if(mode==='original_version')[...env.BUCKET.objects.values()][0].version='changed';
 if(mode==='preview_blob'){
  const prepare=env.DB.prepare.bind(env.DB);env.DB.prepare=sql=>{const st=prepare(sql),bind=st.bind;st.bind=function(...args){const b=bind.apply(this,args);
   if(sql.includes('SELECT * FROM demo_image_previews')){const first=b.first;b.first=async()=>({...await first.call(b),png:new Uint8Array([1])});}return b;};return st;};
 }
 await unchanged(env,()=>assert.rejects(()=>s.service.readOriginal(team,binding.session_id,mode==='wrong_pin'?'f'.repeat(64):metadata.original.evidence_id)),mode.startsWith('original_')?1:0);
});
for(const image of [FIXTURES.find(f=>f.width),FIXTURES.find(f=>!f.width)])test('explicit null preview assignment for '+image.id,async t=>{
 const s=await setup(t,{image,preview:false}),v=await s.service.read(team,s.binding.session_id);
 assert.equal(v.comparison.status,image.width?'NO_PREVIEW':'UNSUPPORTED');assert.equal(v.assignment.preview_id,null);
 await unchanged(s.env,()=>assert.rejects(()=>s.service.readOriginal(team,s.binding.session_id,v.comparison.original.evidence_id)),0);
 if(image.width){await processPreview(s.env,owner,{binding:s.binding,operation_id:'assigned.later-preview.0001',expected_preview_version:0});
  await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.binding.session_id)),0);}
});
test('Team response wire cannot transfer reader, assignment, source or truth',async t=>{
 const s=await setup(t),v=await s.service.read(team,s.binding.session_id);
 for(const mutate of [v=>{v.team_ref=other;},v=>{v.assignment.reader_ref_sha256=other;},v=>{v.assignment.source_owner_ref_sha256=team;},
  v=>{v.assignment.original_ref_sha256='f'.repeat(64);},v=>{v.assignment.preview_id='f'.repeat(64);},v=>{v.comparison.owner_ref=team;},
  v=>{v.comparison.business_truth='CONFIRMED';},v=>{v.assignment.role='team';},v=>{v.request_id='not-authority';}]){
  const changed=structuredClone(v);mutate(changed);assert.throws(()=>tools.readerEnvelope(changed,team,s.binding.session_id));
 }
 assert.throws(()=>tools.envelope(v,team,s.binding.session_id));
});
test('default denial, strict selectors and unsupported methods preserve existing surface',async t=>{
 const s=await setup(t),{env,binding,worker}=s;
 for(const suffix of ['&owner='+owner,'&tenant=synthetic.restaurant','&role=team','&assignment='+'a'.repeat(64),'&session='+binding.session_id])
  assert.equal((await worker.fetch(request('/api/media-comparison?session='+binding.session_id+suffix),env)).status,400);
 const denied=await worker.fetch(request('/media/compare?session='+binding.session_id,'GET','unassigned-reader'),env),html=await denied.text();
 assert.ok(!html.includes(team)&&!html.includes(owner)&&!html.includes(binding.session_id)&&!html.includes(s.state.assignment.record.assignment_ref_sha256));
 assert.match(denied.headers.get('Content-Security-Policy'),/connect-src 'none'; img-src 'none'/);
 const {env:trapped,count}=trap();assert.equal((await demo.fetch(request('/api/media-comparison?session='+binding.session_id),trapped)).status,403);assert.equal(count(),0);
 let constructed=0,body=0;const guarded=createDemoWorker({mediaComparisonServiceFactory:()=>{constructed++;return s.service;}});
 for(const path of ['/media/compare','/api/media-comparison','/api/media-original','/api/media-preview']){
  const r={url:'https://synthetic.example'+path,method:'POST',headers:new Headers({'oai-authenticated-user-id':identity}),get body(){body++;throw Error('No body');}};
  assert.equal((await guarded.fetch(r,env)).status,405);
 }
 assert.equal(constructed,0);assert.equal(body,0);
});

for(const point of ['principal_after_snapshot','assignment_after_snapshot','source_final_lookup'])test('authority change after '+point+' is withheld',async t=>{
 const s=await setup(t);
 if(point==='principal_after_snapshot')s.state.hook=(kind,n)=>{if(kind==='assignment'&&n===1)s.state.principal.ref_sha256=other;};
 if(point==='assignment_after_snapshot')s.state.hook=(kind,n)=>{if(kind==='object'&&n===1)s.state.assignment.status='revoked';};
 if(point==='source_final_lookup'){
  let changed=false;const prepare=s.env.DB.prepare.bind(s.env.DB);
  s.env.DB.prepare=sql=>{const st=prepare(sql),bind=st.bind;st.bind=function(...args){const b=bind.apply(this,args);
   if(sql.startsWith('SELECT r2_key FROM demo_sessions')){const first=b.first;b.first=async()=>{const row=await first.call(b);if(!changed){changed=true;s.state.assignment.status='revoked';}return row;};}
   return b;};return st;};
 }
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.binding.session_id)),0);
});
test('expiry evaluated after awaited object resolver, never before',async t=>{
 const s=await setup(t);s.state.hook=(kind,n)=>{if(kind==='object'&&n===2)s.state.at=s.state.assignment.expires_at;};
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.binding.session_id)),0);
});

// T1 regressions: the last storage await, not an earlier locator query.
function invalidate(s,mode){
 if(mode==='revoked')s.state.assignment.status='revoked';
 if(mode==='expired')s.state.at=s.state.assignment.expires_at;
 if(mode==='version')s.state.assignment.current_version++;
 if(mode==='principal')s.state.principal.ref_sha256=other;
 if(mode==='object')s.state.object.owner_ref_sha256=other;
}
function afterLocator(s,n,callback){
 const prepare=s.env.DB.prepare.bind(s.env.DB);let count=0;
 s.env.DB.prepare=sql=>{const st=prepare(sql),bind=st.bind;st.bind=function(...args){const b=bind.apply(this,args);
  if(sql.startsWith('SELECT r2_key FROM demo_sessions')){const first=b.first;b.first=async()=>{const row=await first.call(b);count++;if(count===n)callback();return row;};}
  return b;};return st;};
 return ()=>count;
}
function readAssigned(s,method){return method==='read'?s.service.read(team,s.binding.session_id)
 :s.service[method](team,s.binding.session_id,s.metadata[method==='readOriginal'?'original':'preview'].evidence_id);}
for(const method of ['read','readOriginal','readPreview'])for(const point of method==='read'?['metadata']:['admission','release'])
 for(const mode of ['revoked','expired','version','principal','object'])test('T1 '+method+' final-locator '+point+' '+mode+' withholds the decision',async t=>{
  const s=await setup(t),n=point==='metadata'?2:point==='admission'?4:6;
  const hits=afterLocator(s,n,()=>invalidate(s,mode));
  await unchanged(s.env,()=>assert.rejects(()=>readAssigned(s,method),/comparison_denied/),point==='release'?1:0);
  assert.equal(hits(),n);
 });
for(const method of ['read','readOriginal','readPreview'])for(const point of method==='read'?['metadata']:['admission','release'])
 test('T1 synchronous caller expiry after resolved authority: '+method+' '+point,async t=>{
  const s=await setup(t),n=point==='metadata'?2:point==='admission'?4:6;let armed=false,scheduled=false;const trace=[];
  afterLocator(s,n,()=>{armed=true;trace.push('terminal-storage');});
  const access=createTeamMediaReadAccess({...s.resolvers,now:()=>{
   trace.push(armed?'decision-clock':'earlier-clock');
   if(armed&&!scheduled){
    scheduled=true;
    // resolve() returns, then authorize() resumes, then expiry changes before
    // the service's await continuation. A helper-only clock check misses this.
    queueMicrotask(()=>queueMicrotask(()=>{s.state.at=s.state.assignment.expires_at;trace.push('expired-between-helper-and-caller');}));
   }
   return s.state.at;
  }});
  s.service=createTeamMediaComparisonService({mediaReadAccess:access,environment:s.env});
  await unchanged(s.env,()=>assert.rejects(()=>readAssigned(s,method),/comparison_denied/),point==='release'?1:0);
  const changed=trace.indexOf('expired-between-helper-and-caller');assert.ok(changed>trace.indexOf('terminal-storage'));
  assert.equal(trace[changed+1],'decision-clock');assert.equal(trace.at(-1),'decision-clock');
 });
for(const method of ['read','readOriginal','readPreview'])test('T1 decision trace has final authority then synchronous expiry without another data await: '+method,async t=>{
 const s=await setup(t),trace=[];let keys=0;
 const prepare=s.env.DB.prepare.bind(s.env.DB);s.env.DB.prepare=sql=>{const st=prepare(sql),bind=st.bind;st.bind=function(...args){const b=bind.apply(this,args);
  for(const method of ['first','all'])if(typeof b[method]==='function'){const operation=b[method];b[method]=async()=>{const value=await operation.call(b);
   trace.push(sql.startsWith('SELECT r2_key FROM demo_sessions')?'locator:'+ ++keys:'storage');return value;};}
  return b;};return st;};
 const access=createTeamMediaReadAccess({
  resolvePrincipal:target=>{trace.push('principal');return s.resolvers.resolvePrincipal(target);},
  resolveAssignment:target=>{trace.push('assignment');return s.resolvers.resolveAssignment(target);},
  resolveObject:target=>{trace.push('object');return s.resolvers.resolveObject(target);},
  now:()=>{trace.push('clock');return s.state.at;}});
 s.service=createTeamMediaComparisonService({mediaReadAccess:access,environment:s.env});
 const get=s.env.BUCKET.get.bind(s.env.BUCKET);s.env.BUCKET.get=key=>{trace.push('R2-invocation');return get(key);};
 await readAssigned(s,method);trace.push('service-result');
 const boundaries=method==='read'?['service-result']:['R2-invocation','service-result'];
 for(const boundary of boundaries){
  const at=trace.indexOf(boundary);assert.equal(trace[at-1],'clock');assert.equal(trace[at-2],'clock');
  const lastLocator=trace.slice(0,at).findLastIndex(x=>x.startsWith('locator:'));
  const finalAuthority=trace.slice(0,at).lastIndexOf('principal');assert.ok(finalAuthority>lastLocator);
  assert.ok(!trace.slice(finalAuthority,at).some(x=>x==='storage'||x.startsWith('locator:')));
 }
});
test('T1 authority awaits never replace the commitment-validated captured fetch key',async t=>{
 const s=await setup(t);const original=s.env.DB.db.prepare('SELECT r2_key FROM demo_sessions WHERE session_id=?').get(s.binding.session_id).r2_key;
 let armed=false,changed=false;const fetched=[];afterLocator(s,4,()=>{armed=true;});
 s.state.hook=kind=>{if(armed&&!changed&&kind==='principal'){changed=true;s.env.DB.db.prepare('UPDATE demo_sessions SET r2_key=? WHERE session_id=?').run('synthetic.after-final-storage',s.binding.session_id);}};
 const get=s.env.BUCKET.get.bind(s.env.BUCKET);s.env.BUCKET.get=key=>{fetched.push(key);return get(key);};
 await assert.rejects(()=>readAssigned(s,'readOriginal'),/comparison_locator_mismatch/);
 assert.deepEqual(fetched,[original]);
});
for(const domain of ['principal','object'])test('LIMITATION: later independent resolver can change an already observed '+domain,async t=>{
 const s=await setup(t);let armed=false,assignments=0;afterLocator(s,2,()=>{armed=true;});
 s.state.hook=kind=>{if(armed&&kind==='assignment'&&++assignments===3)invalidate(s,domain);};
 const value=await s.service.read(team,s.binding.session_id);
 assert.equal(value.team_ref,team);assert.equal(assignments,3);
 assert.equal(domain==='principal'?s.state.principal.ref_sha256:s.state.object.owner_ref_sha256,other);
 t.diagnostic('Documented sequential-observation counterexample, not coherent authorization or instantaneous revocation. A conforming provider/fence is required before live Team use.');
});
for(const domain of ['principal','object'])test('LIMITATION: initial cross-resolver change may precede an application lookup for '+domain,async t=>{
 const s=await setup(t);s.state.hook=(kind,n)=>{if(kind==='assignment'&&n===3)invalidate(s,domain);};
 const blocked=trap(),service=createTeamMediaComparisonService({mediaReadAccess:s.access,environment:blocked.env});
 await assert.rejects(()=>service.read(team,s.binding.session_id),/Storage touched/);assert.equal(blocked.count(),1);
 t.diagnostic('Default/malformed construction remains zero-lookup denied; independent later-domain mutations are not a universal zero-lookup guarantee.');
});
