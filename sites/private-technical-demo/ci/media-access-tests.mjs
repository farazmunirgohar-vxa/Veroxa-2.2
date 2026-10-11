import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {createMediaReadAccess, FIXTURES, bytesOf, hashBytes, upload, current, decide, processPreview, readPreview} from '../worker/index.js';
import {environment} from './synthetic-storage.mjs';

const owner = await hashBytes('media-access-owner');
const other = await hashBytes('media-access-other');
const action = 'technical-review:read';
function wiring(binding, ref = owner) {
 const state = {
  principal: {kind:'human',ref_sha256:ref},
  membership: {tenant_id:binding.tenant_id,principal_ref_sha256:ref,membership_id:'synthetic.membership',
   role:'synthetic_fixture_reviewer',actions:[action,'preview:read'],status:'active',grant_revision:1,current_revision:1,
   expires_at:Math.floor(Date.now()/1000)+3600},
  object: {tenant_id:binding.tenant_id,owner_ref_sha256:ref,binding:structuredClone(binding)},
  clock: Math.floor(Date.now()/1000)
 };
 const resolvers = {resolvePrincipal:()=>state.principal,resolveMembership:()=>state.membership,resolveObject:()=>state.object,now:()=>state.clock};
 return {state,resolvers,access:()=>createMediaReadAccess(resolvers)};
}
async function setup(t) {
 const env=environment(t),fixture=FIXTURES.find(f=>f.width);
 const {binding}=await upload(env,owner,'media.read.upload.0001',fixture.id,bytesOf(fixture));
 await decide(env,owner,{binding,expected_verification_attempt:1,expected_decision_version:0,
  operation_id:'media.read.decision.0001',decision:'APPROVE_TECHNICAL',reason:'Synthetic original bytes checked'});
 await processPreview(env,owner,{binding,operation_id:'media.read.preview.0001',expected_preview_version:0});
 return {env,binding,...wiring(binding)};
}
function records(env) {
 const tables=env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'demo_%' ORDER BY name").all();
 return JSON.stringify(tables.map(({name})=>[name,env.DB.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));
}
async function deniedWithoutEffects(env,read) {
 const before=records(env),reads=env.BUCKET.reads,puts=env.BUCKET.puts;
 await assert.rejects(read,/media_read_denied|review_unavailable|cross_tenant_reference/);
 assert.equal(env.BUCKET.reads,reads,'denied grant must not fetch original R2 bytes');
 assert.equal(env.BUCKET.puts,puts);assert.equal(records(env),before,'read denial must not mutate records');
}

test('valid server access preserves review, preview and immutable history',async t=>{
 const {env,binding,access}=await setup(t),before=records(env),a=access();
 const result=await current(env,owner,binding,a);
 assert.equal(result.view.technical_status,'TECHNICALLY_APPROVED');assert.equal(result.view.history.length,1);
 assert.equal(result.view.history[0].reason,'Synthetic original bytes checked');
 const preview=await readPreview(env,owner,binding,a);assert.ok(preview.png.length>0);
 assert.equal(preview.record.publication_approval,'NOT_GRANTED');assert.equal(records(env),before);
 const granted=await a.authorize({owner},binding,action);
 assert.ok(Object.isFrozen(granted));assert.ok(Object.isFrozen(granted.membership.actions));
});
const denials = [
 ['missing principal',s=>s.principal=null],
 ['service principal',s=>s.principal.kind='product_service'],
 ['wrong principal',s=>s.principal.ref_sha256=other],
 ['missing membership',s=>s.membership=null],
 ['wrong membership tenant',s=>s.membership.tenant_id='synthetic.other'],
 ['wrong membership principal',s=>s.membership.principal_ref_sha256=other],
 ['unsupported role',s=>s.membership.role='admin'],
 ['insufficient actions',s=>s.membership.actions=[]],
 ['expired grant',s=>s.membership.expires_at=s.clock],
 ['revoked grant',s=>s.membership.status='revoked'],
 ['stale grant',s=>s.membership.current_revision=2],
 ['invalid revision',s=>s.membership.grant_revision=0],
 ['missing object',s=>s.object=null],
 ['wrong object tenant',s=>s.object.tenant_id='synthetic.other'],
 ['wrong owner',s=>s.object.owner_ref_sha256=other],
 ['substituted binding',s=>s.object.binding.review_id='0'.repeat(64)],
 ['extra grant field',s=>s.membership.client_override=true],
 ['extra principal field',s=>s.principal.role='team_reviewer'],
];
for(const [name,mutate] of denials)test(name+' denies review and preview before R2 or records',async t=>{
 const {env,binding,state,access}=await setup(t);mutate(state);const a=access();
 await deniedWithoutEffects(env,()=>current(env,owner,binding,a));
 await deniedWithoutEffects(env,()=>readPreview(env,owner,binding,a));
});
for(const name of ['resolvePrincipal','resolveMembership','resolveObject'])test(name+' failure denies without effects',async t=>{
 const {env,binding,resolvers}=await setup(t);resolvers[name]=()=>{throw Error('unavailable')};const a=createMediaReadAccess(resolvers);
 await deniedWithoutEffects(env,()=>current(env,owner,binding,a));await deniedWithoutEffects(env,()=>readPreview(env,owner,binding,a));
});
test('missing production wiring cannot fall back to synthetic authority',async t=>{
 const {env,binding}=await setup(t);
 for(const a of [null,createMediaReadAccess(),createMediaReadAccess({resolvePrincipal:()=>({kind:'human',ref_sha256:owner})})]) {
  await deniedWithoutEffects(env,()=>current(env,owner,binding,a));await deniedWithoutEffects(env,()=>readPreview(env,owner,binding,a));
 }
 const realBinding={...binding,tenant_id:'restaurant.real'};
 await deniedWithoutEffects(env,()=>current(env,owner,realBinding));
 const w=wiring(realBinding);await assert.rejects(w.access().authorize({owner},realBinding,action),/media_read_denied/);
});
test('preview action cannot be obtained from review-only or preview-only grant',async t=>{
 const {env,binding,state,access}=await setup(t);state.membership.actions=[action];
 await current(env,owner,binding,access());
 await deniedWithoutEffects(env,()=>readPreview(env,owner,binding,access()));
 state.membership.actions=['preview:read'];
 await deniedWithoutEffects(env,()=>readPreview(env,owner,binding,access()));
});
test('fresh checks honor revocation, expiry and changed revision after successful reads',async t=>{
 const {env,binding,state,access}=await setup(t),a=access();
 await current(env,owner,binding,a);await readPreview(env,owner,binding,a);
 state.membership.status='revoked';await deniedWithoutEffects(env,()=>current(env,owner,binding,a));
 state.membership.status='active';state.membership.current_revision=2;
 await deniedWithoutEffects(env,()=>readPreview(env,owner,binding,a));
 state.membership.current_revision=1;state.clock=state.membership.expires_at;
 await deniedWithoutEffects(env,()=>current(env,owner,binding,a));
});
test('revocation during object resolution is detected before bytes',async t=>{
 const {env,binding,state,resolvers}=await setup(t);
 resolvers.resolveObject=()=>{state.membership.status='revoked';return state.object;};
 await deniedWithoutEffects(env,()=>current(env,owner,binding,createMediaReadAccess(resolvers)));
});
test('revocation immediately before R2 admission is detected',async t=>{
 const {env,binding,state,resolvers}=await setup(t);let checks=0;
 resolvers.resolvePrincipal=()=>{if(++checks===2)state.membership.status='revoked';return state.principal;};
 await deniedWithoutEffects(env,()=>current(env,owner,binding,createMediaReadAccess(resolvers)));
});
test('revocation during an admitted R2 read withholds the result',async t=>{
 const {env,binding,state,access}=await setup(t),before=records(env),reads=env.BUCKET.reads;
 env.BUCKET.afterGet=()=>{state.membership.status='revoked';};
 await assert.rejects(current(env,owner,binding,access()),/media_read_denied/);
 assert.equal(env.BUCKET.reads,reads+1,'already-admitted R2 fetch cannot be undone');assert.equal(records(env),before);
});
test('a new valid revision cannot replace an in-flight grant snapshot',async t=>{
 const {env,binding,state,resolvers}=await setup(t);let checks=0;
 resolvers.resolvePrincipal=()=>{if(++checks===2){state.membership.grant_revision=2;state.membership.current_revision=2;}return state.principal;};
 await deniedWithoutEffects(env,()=>current(env,owner,binding,createMediaReadAccess(resolvers)));
});
test('untrusted accessor records are denied without invoking the accessor',async t=>{
 const {env,binding,state,access}=await setup(t);let invoked=false;
 Object.defineProperty(state.membership,'role',{enumerable:true,get(){invoked=true;return 'team_reviewer';}});
 await deniedWithoutEffects(env,()=>current(env,owner,binding,access()));assert.equal(invoked,false);
});
test('two synthetic adapter tenants cannot substitute bindings or client authority',async t=>{
 const {binding}=await setup(t),aBinding={...binding,tenant_id:'synthetic.alpha'},bBinding={...binding,tenant_id:'synthetic.beta'};
 const a=wiring(aBinding),b=wiring(bBinding,other),aa=a.access(),bb=b.access();
 await aa.authorize({owner},aBinding,action);await bb.authorize({owner:other},bBinding,action);
 for(const [access,ref,target] of [[aa,owner,bBinding],[bb,other,aBinding]]) {
  await assert.rejects(access.authorize({owner:ref,tenant_id:target.tenant_id,role:'team_reviewer',actions:[action],grant_revision:1},target,action),/media_read_denied/);
 }
 await assert.rejects(aa.authorize({owner}, {...aBinding,role:'team_reviewer'},action),/media_read_denied/);
 await assert.rejects(aa.authorize({owner},aBinding,'storage:write'),/media_read_denied/);
});
test('existing HTTP identity and owner SQL defeat forged IDs, roles and service bypass',async t=>{
 const {env,binding}=await setup(t),before=records(env),reads=env.BUCKET.reads;
 const send=(path,headers={})=>worker.fetch(new Request('https://private.example'+path,{headers}),env);
 for(const path of ['/api/review?session='+binding.session_id,'/api/preview?session='+binding.session_id]) {
  assert.equal((await send(path,{'OAI-Sites-Authorization':'Bearer service','X-Tenant-Id':binding.tenant_id,'X-Role':'team_reviewer'})).status,401);
  assert.equal((await send(path,{'oai-authenticated-user-id':'other-http-user','X-Owner-Ref':owner,'X-Tenant-Id':binding.tenant_id,'X-Role':'team_reviewer'})).status,404);
  assert.equal((await send(path+'&role=team_reviewer',{'oai-authenticated-user-id':'media-access-owner'})).status,400);
 }
 assert.equal(env.BUCKET.reads,reads);assert.equal(records(env),before);
 const response=await send('/api/review?session='+binding.session_id,{'oai-authenticated-user-id':'media-access-owner','X-Role':'admin'});
 assert.equal(response.status,200);assert.equal((await response.json()).history.length,1);
});
