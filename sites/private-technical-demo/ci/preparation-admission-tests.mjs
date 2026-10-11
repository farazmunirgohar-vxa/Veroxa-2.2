import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{createWorker,createMediaReadAccess,FIXTURES,bytesOf,hashBytes,upload,processPreview,decide,humanReview,decideHuman,readOriginal,readHumanPreview} from '../worker/index.js';
import {environment} from './synthetic-storage.mjs';
const identity='preparation-admission-owner',owner=await hashBytes(identity);
const epoch=()=>Math.floor(Date.now()/1000);
async function setup(t){
 const env=environment(t),f=FIXTURES.find(f=>f.width),{binding}=await upload(env,owner,'preparation.upload.0001',f.id,bytesOf(f));
 const preview=await processPreview(env,owner,{binding,operation_id:'preparation.preview.0001',expected_preview_version:0});
 const view=await humanReview(env,owner,binding);
 const input={binding,preview_id:preview.preview_id,expected_review_version:0,operation_id:'preparation.decision.0001',decision:'RETAIN_FOR_PREPARATION',reason:'Retain this synthetic composition'};
 return {env,binding,view,input};
}
function wiring(binding){
 const state={principal:{kind:'human',ref_sha256:owner},membership:{tenant_id:binding.tenant_id,principal_ref_sha256:owner,membership_id:'synthetic.preparation-member',role:'synthetic_fixture_reviewer',actions:['technical-review:read','preview:read'],status:'active',grant_revision:1,current_revision:1,expires_at:epoch()+3600},object:{tenant_id:binding.tenant_id,owner_ref_sha256:owner,binding}};
 const resolvers={resolvePrincipal:()=>state.principal,resolveMembership:()=>state.membership,resolveObject:()=>state.object};
 return {state,resolvers,access:createMediaReadAccess(resolvers)};
}
function snapshot(env){return JSON.stringify(env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'demo_%' ORDER BY name").all().map(({name})=>[name,env.DB.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));}
function images(f,access){return [()=>readOriginal(f.env,owner,f.binding,f.view.original.original_ref_sha256,access),()=>readHumanPreview(f.env,owner,f.binding,f.view.preview.preview_id,access)];}
for(const [kind,sql]of [
 ['missing grant','DELETE FROM demo_human_review_grants'],['revoked grant','UPDATE demo_human_review_grants SET can_read=0'],['expired grant','UPDATE demo_human_review_grants SET expires_at=1'],['wrong tenant grant',"UPDATE demo_human_review_grants SET tenant_id='synthetic.other'"],['wrong actor grant',"UPDATE demo_human_review_grants SET actor_ref='"+owner+"'"],
 ['missing rights','DELETE FROM demo_image_permissions'],['revoked rights','UPDATE demo_image_permissions SET processing=0'],['expired rights','UPDATE demo_image_permissions SET expires_at=1'],['stale rights','UPDATE demo_image_permissions SET revision=revision+1']
])test('known '+kind+' blocks all human R2 reads and writes while preserving history',async t=>{
 const f=await setup(t);const decision=await decideHuman(f.env,owner,f.input);f.env.DB.db.exec(sql);const before=snapshot(f.env),reads=f.env.BUCKET.reads;
 const blocked=await humanReview(f.env,owner,f.binding);assert.equal(blocked.current_acceptance,false);assert.equal(blocked.human_status,'REVIEW_INVALIDATED');assert.deepEqual(blocked.history,JSON.parse(JSON.stringify([decision.decision])));
 for(const call of images(f))await assert.rejects(call());
 await assert.rejects(decideHuman(f.env,owner,{...f.input,operation_id:'preparation.denied.0002',expected_review_version:1}));
 const replay=await decideHuman(f.env,owner,f.input);assert.equal(replay.idempotent,true);assert.deepEqual(replay.decision,JSON.parse(JSON.stringify(decision.decision)));assert.equal(Object.hasOwn(replay,'current_acceptance'),false);
 assert.equal(f.env.BUCKET.reads,reads);assert.equal(snapshot(f.env),before);
});
for(const [name,change]of [
 ['absent',s=>{s.membership=null}],['revoked',s=>{s.membership.status='revoked'}],['expired',s=>{s.membership.expires_at=1}],['stale',s=>{s.membership.current_revision++}],['cross tenant',s=>{s.membership.tenant_id='synthetic.other'}],['wrong object',s=>{s.object.binding={...s.object.binding,review_id:'0'.repeat(64)}}],['service principal',s=>{s.principal.kind='product_service'}]
])test('trusted adapter '+name+' denial is propagated through human metadata, both images, and decisions',async t=>{
 const f=await setup(t),{state,access}=wiring(f.binding);change(state);const before=snapshot(f.env),reads=f.env.BUCKET.reads;
 for(const call of [()=>humanReview(f.env,owner,f.binding,access),...images(f,access),()=>decideHuman(f.env,owner,f.input,access)])await assert.rejects(call());
 assert.equal(f.env.BUCKET.reads,reads);assert.equal(snapshot(f.env),before);
});
const request=(path,body)=>new Request('https://private.example'+path,{method:body?'POST':'GET',headers:{'oai-authenticated-user-id':identity,...(body?{'Content-Type':'application/json',Origin:'https://private.example','X-Demo-Intent':'synthetic-demo'}:{})},...(body?{body:JSON.stringify(body)}:{})});
test('production worker missing wiring denies and request fields cannot choose authority',async t=>{
 const f=await setup(t),reads=f.env.BUCKET.reads,before=snapshot(f.env);
 for(const app of [createWorker(),createWorker({mediaReadAccess:null}),createWorker({mediaReadAccess:{}}),createWorker({mediaReadAccess:{authorize:async()=>null}})]){
  for(const path of ['/api/human-review?session='+f.binding.session_id,'/api/human-original?session='+f.binding.session_id+'&evidence='+f.view.original.original_ref_sha256,'/api/human-preview?session='+f.binding.session_id+'&evidence='+f.view.preview.preview_id])assert.ok((await app.fetch(request(path),f.env)).status>=400);
  assert.ok((await app.fetch(request('/api/human-decision',f.input),f.env)).status>=400);
 }
 for(const extra of ['&role=restaurant_owner','&authority=synthetic','&access=synthetic'])assert.equal((await worker.fetch(request('/api/human-review?session='+f.binding.session_id+extra),f.env)).status,400);
 assert.equal(f.env.BUCKET.reads,reads);assert.equal(snapshot(f.env),before);
});
test('strict human image queries require one exact pin and reject duplicates, wrong evidence, and extra fields before R2',async t=>{
 const f=await setup(t),reads=f.env.BUCKET.reads,before=snapshot(f.env);
 for(const [route,pin]of [['human-original',f.view.original.original_ref_sha256],['human-preview',f.view.preview.preview_id]]){
  const base='/api/'+route+'?session='+f.binding.session_id;
  for(const suffix of ['', '&evidence=bad', '&evidence='+'0'.repeat(64),'&evidence='+pin+'&evidence='+pin,'&evidence='+pin+'&role=owner','&evidence='+pin+'&session='+f.binding.session_id])assert.ok((await worker.fetch(request(base+suffix),f.env)).status>=400);
 }
 assert.equal(f.env.BUCKET.reads,reads);assert.equal(snapshot(f.env),before);
});
test('both actions require current meaningful reasons without weakening technical reason policy',async t=>{
 const f=await setup(t),reads=f.env.BUCKET.reads;
 for(const reason of ['', 'a','ab','   ','!!!','\nValid','x'.repeat(129)])for(const decision of ['RETAIN_FOR_PREPARATION','REJECT_FOR_PREPARATION'])await assert.rejects(decideHuman(f.env,owner,{...f.input,decision,reason}),/reason_required/);
 assert.equal(f.env.BUCKET.reads,reads);
 await assert.rejects(decide(f.env,owner,{binding:f.binding,expected_verification_attempt:1,expected_decision_version:0,operation_id:'preparation.technical.0001',decision:'APPROVE_TECHNICAL',reason:''}),/reason_required/);
});
test('late adapter revocation after an admitted R2 read denies the response and decision',async t=>{
 const f=await setup(t),{state,access}=wiring(f.binding);const before=snapshot(f.env);
 f.env.BUCKET.afterGet=()=>{state.membership.status='revoked'};
 await assert.rejects(readOriginal(f.env,owner,f.binding,f.view.original.original_ref_sha256,access));assert.equal(snapshot(f.env),before);
});
test('newly valid trusted grant revision invalidates retained approval without erasing history',async t=>{
 const f=await setup(t),{state,access}=wiring(f.binding);const saved=await decideHuman(f.env,owner,f.input,access);
 state.membership.grant_revision++;state.membership.current_revision++;
 const view=await humanReview(f.env,owner,f.binding,access);assert.equal(view.current_eligibility.state,'ELIGIBLE');assert.equal(view.current_acceptance,false);assert.equal(view.human_status,'REVIEW_INVALIDATED');assert.deepEqual(view.history,JSON.parse(JSON.stringify([saved.decision])));
});
test('additive local upgrade preserves old image and technical evidence and never backfills reviewer grants',async t=>{
 const f=await setup(t);await decide(f.env,owner,{binding:f.binding,expected_verification_attempt:1,expected_decision_version:0,operation_id:'preparation.legacy.0001',decision:'APPROVE_TECHNICAL',reason:'Bundled bytes matched'});
 const tables=['demo_sessions','demo_records','demo_decisions','demo_decision_operations','demo_image_permissions','demo_image_assessments','demo_image_previews','demo_image_audit','demo_preview_operations'];
 const records=tables.map(table=>[table,f.env.DB.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');db.function('unixepoch',epoch);
 const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8')).entries;assert.equal(journal.length,5);
 for(const entry of journal.slice(0,4))db.exec(readFileSync(new URL('../drizzle/'+entry.tag+'.sql',import.meta.url),'utf8'));
 for(const [table,rows]of records)for(const row of rows){const keys=Object.keys(row);db.prepare('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...Object.values(row));}
 db.exec(readFileSync(new URL('../drizzle/'+journal[4].tag+'.sql',import.meta.url),'utf8'));
 for(const [table,rows]of records)assert.deepEqual(db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all(),rows);
 assert.equal(db.prepare('SELECT count(*) n FROM demo_human_review_grants').get().n,0);
});

test('a newly generated preview cannot inherit a decision bound to the older preview',async t=>{
 const f=await setup(t),saved=await decideHuman(f.env,owner,f.input);
 // Disposable corruption/replacement fixture only. There is no production replacement API.
 for(const table of ['demo_preview_operations','demo_image_audit','demo_image_previews','demo_image_assessments']){
  for(const {name}of f.env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name=?").all(table))f.env.DB.db.exec('DROP TRIGGER '+name);
  f.env.DB.db.exec('DELETE FROM '+table);
 }
 f.env.DB.db.exec('UPDATE demo_image_permissions SET revision=revision+1');
 const newer=await processPreview(f.env,owner,{binding:f.binding,operation_id:'preparation.preview.0002',expected_preview_version:0});assert.notEqual(newer.preview_id,f.input.preview_id);
 const current=await humanReview(f.env,owner,f.binding);assert.equal(current.current_eligibility.state,'ELIGIBLE');assert.equal(current.human_status,'REVIEW_INVALIDATED');assert.equal(current.current_acceptance,false);assert.deepEqual(current.history,JSON.parse(JSON.stringify([saved.decision])));
 const reads=f.env.BUCKET.reads;await assert.rejects(readHumanPreview(f.env,owner,f.binding,f.input.preview_id),/stale_human_preview/);assert.equal(f.env.BUCKET.reads,reads);
});

test('metadata cannot return cached history after adapter revocation during its admitted byte check',async t=>{
 const f=await setup(t),{state,access}=wiring(f.binding);f.env.BUCKET.afterGet=()=>{state.membership.status='revoked'};await assert.rejects(humanReview(f.env,owner,f.binding,access),/media_read_denied/);
});
test('exact historical reconciliation rechecks trusted access after slow history validation',async t=>{
 const f=await setup(t),{state,access}=wiring(f.binding);await decideHuman(f.env,owner,f.input,access);const reads=f.env.BUCKET.reads;const prepare=f.env.DB.prepare.bind(f.env.DB);f.env.DB.prepare=sql=>{const statement=prepare(sql);if(sql.startsWith('SELECT * FROM demo_human_decisions'))state.membership.status='revoked';return statement;};await assert.rejects(decideHuman(f.env,owner,f.input,access),/media_read_denied/);assert.equal(f.env.BUCKET.reads,reads);
});
