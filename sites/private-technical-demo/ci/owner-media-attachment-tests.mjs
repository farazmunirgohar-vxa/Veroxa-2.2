import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import demo,{createDemoWorker,createOwnerMediaAttachmentService,createStoredMediaComparisonService,createMediaReadAccess,FIXTURES,bytesOf,hashBytes,upload,processPreview} from '../worker/index.js';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {createOwnerMediaAttachmentSurface} from '../worker/owner-media-attachment-surface.mjs';
import {ATTACHMENT_LIMITS,checkAttachmentBounds} from '../worker/owner-media-attachments.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {environment} from './synthetic-storage.mjs';
const tools=createAttachmentTools(),identity='attachment-owner',owner=await hashBytes(identity),other=await hashBytes('attachment-other');
const draft=()=>({schema_version:draftTools.SCHEMA,restaurant_label:'  Fictional cafe </script>  ',priority:'lunch',facts:[{category:'hours',wording:'Synthetic hours',valid_from:'2026-10-11',valid_to:'2026-10-12',source_note:'Unconfirmed',status:'UNCONFIRMED'}]});
async function setup(t){
 const env=environment(t),image=FIXTURES.find(f=>f.width),{binding}=await upload(env,owner,'attachment.upload.0001',image.id,bytesOf(image));
 await processPreview(env,owner,{binding,operation_id:'attachment.preview.0001',expected_preview_version:0});
 const state={policy:{kind:'synthetic_owner_attachment',owner_ref:owner,tenant_id:binding.tenant_id,actions:['owner-media:read','owner-media:attach'],expires_at:Math.floor(Date.now()/1000)+3000},
 membership:{tenant_id:binding.tenant_id,principal_ref_sha256:owner,membership_id:'synthetic.attachment',role:'restaurant_owner',actions:['technical-review:read','preview:read'],status:'active',grant_revision:1,current_revision:1,expires_at:Math.floor(Date.now()/1000)+3000}};
 const access=createMediaReadAccess({resolvePrincipal:()=>({kind:'human',ref_sha256:owner}),resolveMembership:()=>state.membership,resolveObject:()=>({tenant_id:binding.tenant_id,owner_ref_sha256:owner,binding})});
 const ownerService=createOwnerRequestService({database:()=>env.DB,resolveOwnerScope:()=>({kind:'synthetic_owner',owner_ref:owner,tenant_id:binding.tenant_id})});
 const saved=(await ownerService.save(owner,{operation_id:randomUUID(),request_id:null,expected_version:0,draft:draft()})).request;
 const factory=environment=>createOwnerMediaAttachmentService({environment,mediaReadAccess:access,resolveAttachmentScope:()=>state.policy});
 const service=factory(env),selection=await service.select(owner,binding.session_id);
 return {env,binding,state,access,saved,ownerService,service,selection,command:selection.command,factory};
}
const count=env=>env.DB.db.prepare('SELECT count(*) n FROM owner_media_attachments').get().n;
const request=(command,query='')=>new Request('https://synthetic.invalid/api/owner-media-attachment'+query,{method:command?'POST':'GET',headers:{'oai-authenticated-user-id':identity,'Origin':'https://synthetic.invalid','Content-Type':'application/json','X-Demo-Intent':'synthetic-demo'},...(command?{body:JSON.stringify(command)}:{})});
test('attach/read/replay keep exact immutable receipt and do not change request or R2',async t=>{
 const {env,service,command,saved}=await setup(t),puts=env.BUCKET.puts,reads=env.BUCKET.reads;
 const first=await service.attach(owner,command);assert.equal(first.outcome,'attached');assert.deepEqual(first.receipt.command,command);
 assert.deepEqual(await service.attach(owner,command),first);assert.deepEqual(await service.read(owner,{operation_id:command.operation_id}),first);
 assert.equal(count(env),1);assert.equal(env.BUCKET.puts,puts);assert.equal(env.BUCKET.reads,reads);
 assert.equal(env.DB.db.prepare('SELECT max(version) v FROM owner_setup_versions').get().v,saved.version);
 const duplicate=await service.attach(owner,{...command,operation_id:randomUUID()});assert.equal(duplicate.outcome,'already_attached');assert.deepEqual(duplicate.receipt,first.receipt);
});
test('concurrent same operation has one immutable receipt',async t=>{
 const {env,service,command}=await setup(t);const results=await Promise.all([service.attach(owner,command),service.attach(owner,command)]);
 assert.deepEqual(results[0],results[1]);assert.equal(count(env),1);
});
test('historical replay precedes latest version; new stale selection conflicts',async t=>{
 const {service,command,ownerService,saved}=await setup(t),first=await service.attach(owner,command);
 await ownerService.save(owner,{operation_id:randomUUID(),request_id:saved.request_id,expected_version:1,draft:draft()});
 assert.deepEqual(await service.attach(owner,command),first);
 await assert.rejects(()=>service.attach(owner,{...command,operation_id:randomUUID(),preview_id:'a'.repeat(64)}));
 // A valid new association for an old version is forbidden (duplicate association returns its original receipt).
 const {service:s2,command:c2,ownerService:o2,saved:v2}=await setup(t);
 await o2.save(owner,{operation_id:randomUUID(),request_id:v2.request_id,expected_version:1,draft:draft()});
 await assert.rejects(()=>s2.attach(owner,c2),/version_conflict/);
});
test('same operation with different command conflicts; no new receipt',async t=>{
 const {service,command,env,ownerService,saved}=await setup(t);await service.attach(owner,command);
 await ownerService.save(owner,{operation_id:randomUUID(),request_id:saved.request_id,expected_version:1,draft:draft()});
 const latest=await service.select(owner,command.binding.session_id);
 await assert.rejects(()=>service.attach(owner,{...latest.command,operation_id:command.operation_id}),/operation_conflict/);assert.equal(count(env),1);
});
test('lost acknowledgement reconciles exact token; failure rolls back sole batch position',async t=>{
 const a=await setup(t);a.env.DB.loseAck=true;assert.equal((await a.service.attach(owner,a.command)).outcome,'attached');assert.equal(count(a.env),1);
 const b=await setup(t);b.env.DB.failAt=0;await assert.rejects(()=>b.service.attach(owner,b.command),/outcome_unknown/);assert.equal(count(b.env),0);
 assert.equal((await b.service.attach(owner,b.command)).outcome,'attached');
});
test('committed but unreadable acknowledgement remains unknown; same token recovers',async t=>{
 const a=await setup(t),batch=a.env.DB.batch.bind(a.env.DB);a.env.DB.batch=async statements=>{const r=await batch(statements);a.state.membership.status='inactive';return r;};
 await assert.rejects(()=>a.service.attach(owner,a.command),/outcome_unknown/);assert.equal(count(a.env),1);
 a.state.membership.status='active';assert.equal((await a.service.read(owner,{operation_id:a.command.operation_id})).outcome,'attached');
});
for(const kind of ['actor','membership','rights'])test(kind+' expiry in actual INSERT writes nothing',async t=>{
 const a=await setup(t);const expiry=kind==='actor'?a.state.policy.expires_at:kind==='membership'?a.state.membership.expires_at:a.env.DB.db.prepare('SELECT expires_at FROM demo_image_permissions').get().expires_at;
 a.env.DB.beforeBatch=()=>{a.env.DB.db.function('unixepoch',()=>expiry);};
 await assert.rejects(()=>a.service.attach(owner,a.command),/outcome_unknown/);assert.equal(count(a.env),0);
 assert.equal(a.env.DB.lastBatch.length,1);assert.match(a.env.DB.lastBatch[0].sql,/INSERT INTO owner_media_attachments/);
});
for(const kind of ['actor','membership','rights'])test(kind+' loss prevents replay confirmation without erasing receipt',async t=>{
 const a=await setup(t);await a.service.attach(owner,a.command);
 if(kind==='actor')a.state.policy.expires_at=1;else if(kind==='membership')a.state.membership.status='inactive';else a.env.DB.db.exec('UPDATE demo_image_permissions SET internal_review=0');
 await assert.rejects(()=>a.service.read(owner,{operation_id:a.command.operation_id}));assert.equal(count(a.env),1);
});
for(const field of ['request_record_sha256','original_ref_sha256','preview_id','request_id','request_version'])test('forged '+field+' writes nothing',async t=>{
 const a=await setup(t),bad={...a.command,[field]:field==='request_id'?randomUUID():field==='request_version'?2:'f'.repeat(64)};
 await assert.rejects(()=>a.service.attach(owner,bad));assert.equal(count(a.env),0);
});
for(const change of ['rights','locator','session_raw','record_raw','record_added','record_removed','audit_raw','preview_blob','operation_raw','history_raw','orphan_operation','attachment_added'])test('SQL exact-set fence rejects intervening '+change,async t=>{
 const a=await setup(t);a.env.DB.beforeBatch=()=>{
  const db=a.env.DB.db;
  if(change==='rights')db.exec('UPDATE demo_image_permissions SET revision=revision+1');
  if(change==='locator')db.exec("UPDATE demo_sessions SET r2_key=r2_key||'.changed'");
  if(change==='session_raw')db.exec("UPDATE demo_sessions SET binding=binding||' '");
  if(change==='record_raw'){db.exec('DROP TRIGGER demo_records_no_update');db.exec("UPDATE demo_records SET record=record||' ' WHERE kind='original'");}
  if(change==='record_added')db.exec("INSERT INTO demo_records SELECT 'unexpected',record_id,session_id,record FROM demo_records WHERE kind='original'");
  if(change==='record_removed'){db.exec('DROP TRIGGER demo_records_no_delete');db.exec("DELETE FROM demo_records WHERE kind='original'");}
  if(change==='audit_raw'){db.exec('DROP TRIGGER image_audit_no_update');db.exec("UPDATE demo_image_audit SET record=record||' '");}
  if(change==='preview_blob'){db.exec('DROP TRIGGER image_preview_no_update');db.exec("UPDATE demo_image_previews SET png=zeroblob(length(png))");}
  if(change==='operation_raw'){db.exec('DROP TRIGGER preview_operation_no_update');db.exec("UPDATE demo_preview_operations SET payload_digest='"+'0'.repeat(64)+"'");}
  if(change==='history_raw'){db.exec('DROP TRIGGER owner_setup_versions_no_update');db.exec("UPDATE owner_setup_versions SET record=record||' '");}
  if(change==='orphan_operation'){db.exec('PRAGMA foreign_keys=OFF; DROP TRIGGER owner_setup_operations_binding');db.prepare('INSERT INTO owner_setup_operations VALUES(?,?,?,?,?,?)').run(a.binding.tenant_id,owner,randomUUID(),'{}',randomUUID(),1);}
  if(change==='attachment_added'){
   const c={...a.command,operation_id:randomUUID()},r={schema_version:tools.SCHEMA,receipt_id:randomUUID(),tenant_id:a.binding.tenant_id,owner_ref:owner,recorded_at:Math.floor(Date.now()/1000),command:c};
   db.prepare('INSERT INTO owner_media_attachments VALUES(?,?,?,?,?,?,?,?)').run(r.receipt_id,r.tenant_id,owner,c.operation_id,c.request_id,c.request_version,tools.association(c),JSON.stringify(r));
  }
 };
 if(change==='attachment_added'){const r=await a.service.attach(owner,a.command);assert.equal(r.outcome,'already_attached');assert.notEqual(r.receipt.command.operation_id,a.command.operation_id);assert.equal(count(a.env),1);}
 else{await assert.rejects(()=>a.service.attach(owner,a.command),/outcome_unknown/);assert.equal(count(a.env),0);}
});
test('malformed older history fails before any attachment batch',async t=>{
 const a=await setup(t);await a.ownerService.save(owner,{operation_id:randomUUID(),request_id:a.saved.request_id,expected_version:1,draft:draft()});
 a.env.DB.db.exec("DROP TRIGGER owner_setup_versions_no_update; UPDATE owner_setup_versions SET record=json_set(record,'$.draft.priority','invalid') WHERE version=1");
 let batches=0;a.env.DB.batch=()=>{batches++;throw Error('Unexpected write');};await assert.rejects(()=>a.service.select(owner,a.binding.session_id));assert.equal(batches,0);
});
test('cross owner, tenant and Team role deny',async t=>{
 const a=await setup(t);await assert.rejects(()=>a.service.attach(other,a.command));
 await assert.rejects(()=>a.service.attach(owner,{...a.command,binding:{...a.binding,tenant_id:'synthetic.other'}}));
 a.state.membership.role='team_reviewer';await assert.rejects(()=>a.service.attach(owner,a.command));assert.equal(count(a.env),0);
});
test('default/missing/plain/throwing wiring denies before binding access and body acquisition',async()=>{
 const env=new Proxy({},{get(){throw Error('No binding access');}});
 for(const options of [{},{mediaReadAccess:{authorize(){throw Error('No plain adapter');}},resolveAttachmentScope:()=>null},{resolveAttachmentScope:()=>{throw Error('No policy');}}]){
  const s=createOwnerMediaAttachmentService({environment:env,...options});await assert.rejects(()=>s.admit(owner),/denied/);
  const surface=createOwnerMediaAttachmentSurface(s);let bodyReads=0;
  const req={url:'https://synthetic.invalid/api/owner-media-attachment',method:'POST',headers:new Headers({'Origin':'https://synthetic.invalid','Content-Type':'application/json','X-Demo-Intent':'synthetic-demo'}),get body(){bodyReads++;throw Error('Body read');}};
  assert.equal((await surface.fetch(req,owner)).status,403);assert.equal(bodyReads,0);
 }
 assert.equal((await demo.fetch(request({}),env)).status,403);
 assert.equal((await createOwnerMediaAttachmentSurface({admit(){},read(){},attach(){}}).fetch(request({}),owner)).status,403);
});
test('strict command rejects accessors, symbols, extra fields without evaluating getters',async t=>{
 const a=await setup(t);let called=0;const accessor={...a.command};Object.defineProperty(accessor,'request_id',{enumerable:true,get(){called++;return a.command.request_id;}});
 for(const bad of [accessor,{...a.command,extra:true},{...a.command,[Symbol('extra')]:1}])await assert.rejects(()=>a.service.attach(owner,bad),/malformed/);
 assert.equal(called,0);assert.equal(count(a.env),0);
});
test('bounded handler and Owner-only page use explicit wiring, strict query and no-store',async t=>{
 const a=await setup(t),worker=createDemoWorker({ownerMediaAttachmentServiceFactory:a.factory,mediaComparisonServiceFactory:environment=>createStoredMediaComparisonService({environment,mediaReadAccess:a.access})});
 const response=await worker.fetch(request(a.command),a.env);assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.equal((await worker.fetch(request(null,'?operation_id='+a.command.operation_id),a.env)).status,200);
 assert.equal((await worker.fetch(request(null,'?operation_id='+a.command.operation_id+'&operation_id='+a.command.operation_id),a.env)).status,400);
 const html=await (await worker.fetch(new Request('https://synthetic.invalid/media/compare?session='+a.binding.session_id,{headers:{'oai-authenticated-user-id':identity}}),a.env)).text();
 assert.match(html,/id="addPhoto"/);assert.ok(!html.includes('Fictional cafe </script>'));
});
test('availability limits admit exact boundary and reject overflow, not truncation',()=>{
 assert.deepEqual(ATTACHMENT_LIMITS,{observation:262144,parameters:64,sql:32768});
 checkAttachmentBounds('a'.repeat(262144),'b'.repeat(32768),Array(64).fill(1));
 for(const args of [['a'.repeat(262145),'',[]],['','b'.repeat(32769),[]],['','',Array(65).fill(1)],['é'.repeat(131073),'',[]]])assert.throws(()=>checkAttachmentBounds(...args),/unavailable/);
});
test('oversized complete observation fails with zero receipt writes',async t=>{
 const a=await setup(t);a.env.DB.db.exec('DROP TRIGGER owner_setup_versions_no_update');
 a.env.DB.db.prepare('UPDATE owner_setup_versions SET record=record||?').run(' '.repeat(262144));
 await assert.rejects(()=>a.service.attach(owner,a.command),/unavailable/);assert.equal(count(a.env),0);
});
test('append-only constraints and additive populated 0000–0004 upgrade',async t=>{
 const a=await setup(t);await a.service.attach(owner,a.command);
 assert.throws(()=>a.env.DB.db.exec('DELETE FROM owner_media_attachments'),/immutable/);assert.throws(()=>a.env.DB.db.exec('UPDATE owner_media_attachments SET request_version=2'),/immutable/);
 assert.throws(()=>a.env.DB.db.exec('INSERT INTO owner_media_attachments SELECT * FROM owner_media_attachments'),/UNIQUE/);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8'));
 assert.deepEqual(journal.entries.map(e=>e.idx),[0,1,2,3,4,5]);
 for(const e of journal.entries.slice(0,5))db.exec(readFileSync(new URL('../drizzle/'+e.tag+'.sql',import.meta.url),'utf8'));
 db.prepare('INSERT INTO owner_setup_requests VALUES(?,?,?,?)').run(randomUUID(),'synthetic.restaurant',owner,1);
 const before=db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();const rows=db.prepare('SELECT * FROM owner_setup_requests').all();
 db.exec(readFileSync(new URL('../drizzle/0005_owner_media_attachments.sql',import.meta.url),'utf8'));
 assert.deepEqual(db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE 'owner_media_attachment%' ORDER BY name").all(),before);
 assert.deepEqual(db.prepare('SELECT * FROM owner_setup_requests').all(),rows);
 const c=a.command,r={schema_version:tools.SCHEMA,receipt_id:randomUUID(),tenant_id:'synthetic.restaurant',owner_ref:owner,recorded_at:1,command:c};
 assert.throws(()=>db.prepare('INSERT INTO owner_media_attachments VALUES(?,?,?,?,?,?,?,?)').run(r.receipt_id,r.tenant_id,owner,c.operation_id,c.request_id,1,tools.association(c),JSON.stringify(r)));
});
test('expiry during commit acknowledgement withholds confirmation but preserves receipt',async t=>{
 const a=await setup(t);let clock=Math.floor(Date.now()/1000);
 const service=createOwnerMediaAttachmentService({environment:a.env,mediaReadAccess:a.access,resolveAttachmentScope:()=>a.state.policy,now:()=>clock});
 const batch=a.env.DB.batch.bind(a.env.DB);a.env.DB.batch=async statements=>{const result=await batch(statements);clock=a.state.policy.expires_at;return result;};
 await assert.rejects(()=>service.attach(owner,a.command),/outcome_unknown/);assert.equal(count(a.env),1);
 clock=Math.floor(Date.now()/1000);assert.equal((await service.read(owner,{operation_id:a.command.operation_id})).outcome,'attached');
});
test('current request advancement during INSERT fence writes no stale receipt',async t=>{
 const a=await setup(t);a.env.DB.beforeBatch=()=>a.ownerService.save(owner,{operation_id:randomUUID(),request_id:a.saved.request_id,expected_version:1,draft:draft()});
 await assert.rejects(()=>a.service.attach(owner,a.command),/outcome_unknown/);assert.equal(count(a.env),0);
});
