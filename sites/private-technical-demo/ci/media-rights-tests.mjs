import test from 'node:test';
import assert from 'node:assert/strict';
import {FIXTURES, bytesOf, hashBytes, upload, current, processPreview, readPreview} from '../worker/index.js';
import {environment} from './synthetic-storage.mjs';

const owner=await hashBytes('rights-admission-owner');
async function setup(t, image=true) {
 const env=environment(t),f=FIXTURES.find(f=>Boolean(f.width)===image);
 const {binding}=await upload(env,owner,'rights.admission.upload',f.id,bytesOf(f));
 return {env,binding,input:{binding,operation_id:'rights.admission.preview',expected_preview_version:0}};
}
function records(env) {
 const tables=env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'demo_%' ORDER BY name").all();
 return JSON.stringify(tables.map(({name})=>[name,env.DB.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));
}
const update=(env,binding,sql)=>env.DB.db.prepare('UPDATE demo_image_permissions SET '+sql+' WHERE session_id=?').run(binding.session_id);
async function noEffects(env,operation,error) {
 const before=records(env),reads=env.BUCKET.reads,puts=env.BUCKET.puts;
 const changes=env.DB.db.prepare('SELECT total_changes() AS n').get().n;
 await assert.rejects(operation,error);
 assert.equal(env.BUCKET.reads,reads,'pre-existing image-rights denial must precede original R2 fetch');
 assert.equal(env.BUCKET.puts,puts);
 assert.equal(records(env),before,'denial must preserve every demo record');
 assert.equal(env.DB.db.prepare('SELECT total_changes() AS n').get().n,changes,'even temporary D1 writes are forbidden on denial');
}
const denials=[
 ['missing permission',(env,b)=>env.DB.db.prepare('DELETE FROM demo_image_permissions WHERE session_id=?').run(b.session_id),/processing_authority_denied/],
 ['wrong permission owner',(env,b)=>update(env,b,"owner_ref='unrelated-owner'"),/processing_authority_denied/],
 ['processing revoked',(env,b)=>update(env,b,'processing=0'),/processing_authority_denied/],
 ['internal review revoked',(env,b)=>update(env,b,'internal_review=0'),/derivative_rights_denied/],
 ['crop/resize revoked',(env,b)=>update(env,b,'crop_resize=0'),/derivative_rights_denied/],
 ['expired permission',(env,b)=>update(env,b,'expires_at=1'),/image_authority_expired/],
 ['invalid rights revision',(env,b)=>update(env,b,'revision=1.5'),/image_authority_expired/]
];
for(const [name,mutate,error] of denials) {
 test(name+' prevents preview creation before R2 or any D1 mutation',async t=>{
  const {env,binding,input}=await setup(t);mutate(env,binding);
  await noEffects(env,()=>processPreview(env,owner,input),error);
 });
 test(name+' prevents existing preview delivery and exact replay before R2 or any D1 mutation',async t=>{
  const {env,binding,input}=await setup(t);await processPreview(env,owner,input);mutate(env,binding);
  await noEffects(env,()=>readPreview(env,owner,binding),error);
  await noEffects(env,()=>processPreview(env,owner,input),error);
 });
}
test('known rights denial precedes an unread missing original; restored rights still require original bytes',async t=>{
 const {env,binding,input}=await setup(t);await processPreview(env,owner,input);
 env.BUCKET.objects.clear();update(env,binding,'crop_resize=0');
 await noEffects(env,()=>readPreview(env,owner,binding),/derivative_rights_denied/);
 update(env,binding,'crop_resize=1');const reads=env.BUCKET.reads;
 await assert.rejects(readPreview(env,owner,binding),/current_verification_required/);
 assert.equal(env.BUCKET.reads,reads+1);
});
test('owner and immutable record denials retain precedence over image rights',async t=>{
 const {env,binding}=await setup(t);update(env,binding,'crop_resize=0');
 await noEffects(env,async()=>readPreview(env,await hashBytes('other-rights-owner'),binding),/review_unavailable/);
 await noEffects(env,()=>readPreview(env,owner,{...binding,review_id:'0'.repeat(64)}),/review_unavailable/);
 // Compromise the mutable session envelope, without changing the immutable records.
 env.DB.db.prepare("UPDATE demo_sessions SET result=json_set(result,'$.verification_attempt',2) WHERE session_id=?").run(binding.session_id);
 await noEffects(env,()=>readPreview(env,owner,binding),/binding_mismatch/);
});
test('technical review remains available under its own grant when derivative rights are denied',async t=>{
 const {env,binding}=await setup(t);update(env,binding,'crop_resize=0');
 const before=records(env),reads=env.BUCKET.reads;
 assert.equal((await current(env,owner,binding)).view.current_eligibility.state,'VERIFIED');
 assert.equal(env.BUCKET.reads,reads+1);assert.equal(records(env),before);
});
test('byte-only samples retain byte verification and their existing outcome ordering',async t=>{
 const {env,input}=await setup(t,false);let reads=env.BUCKET.reads;
 await assert.rejects(processPreview(env,owner,input),/byte_only_sample_not_decodable/);
 assert.equal(env.BUCKET.reads,reads+1);env.BUCKET.objects.clear();reads=env.BUCKET.reads;
 await assert.rejects(processPreview(env,owner,input),/current_verification_required/);
 assert.equal(env.BUCKET.reads,reads+1);
});
for(const existing of [false,true])for(const [change,error] of [
 ['processing=0, revision=revision+1',/processing_authority_denied/],
 ['crop_resize=0, revision=revision+1',/derivative_rights_denied/],
 ['expires_at=1',/image_authority_expired/],
 ['revision=revision+1',/image_authority_changed/]
])test((existing?'read':'creation')+' withholds result after an admitted original fetch when '+change,async t=>{
 const {env,binding,input}=await setup(t);if(existing)await processPreview(env,owner,input);
 const reads=env.BUCKET.reads,puts=env.BUCKET.puts;
 let afterExternalChange;
 env.BUCKET.afterGet=()=>{update(env,binding,change);afterExternalChange=records(env);};
 await assert.rejects(existing?()=>readPreview(env,owner,binding):()=>processPreview(env,owner,input),error);
 assert.equal(env.BUCKET.reads,reads+1,'a revocation cannot undo the one already-admitted fetch');
 assert.equal(env.BUCKET.puts,puts);assert.equal(records(env),afterExternalChange,'the request itself must not mutate records');
});
test('the final permission read still withholds an otherwise valid preview after late revocation',async t=>{
 const {env,binding,input}=await setup(t);await processPreview(env,owner,input);
 const prepare=env.DB.prepare.bind(env.DB);let permissionReads=0;
 env.DB.prepare=sql=>{
  const statement=prepare(sql);
  if(sql==='SELECT * FROM demo_image_permissions WHERE session_id=? AND owner_ref=?') {
   const bind=statement.bind;
   statement.bind=function(...args){const bound=bind.apply(this,args),first=bound.first;
    bound.first=async function(){if(++permissionReads===5)update(env,binding,'internal_review=0, revision=revision+1');return first.call(this);};return bound;};
  }
  return statement;
 };
 await assert.rejects(readPreview(env,owner,binding),/image_authority_changed/);
 assert.equal(permissionReads,5);
});
