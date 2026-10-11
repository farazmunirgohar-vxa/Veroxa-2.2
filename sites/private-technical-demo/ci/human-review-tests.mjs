import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import worker, {FIXTURES, bytesOf, hashBytes, upload, current, decide, processPreview, humanReview, decideHuman, readOriginal} from '../worker/index.js';

// Fast adversarial contract harness only. D1/R2 emulators do not establish hosted
// behavior; human-review-runtime.mjs separately exercises real local workerd/D1/R2.
class LocalD1 {
 constructor() {
  this.db=new DatabaseSync(':memory:');
  this.db.function('unixepoch',()=>Math.floor(Date.now()/1000));
  this.db.exec('PRAGMA foreign_keys=ON');
  const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8'));
  for(const entry of journal.entries)this.db.exec(readFileSync(new URL('../drizzle/'+entry.tag+'.sql',import.meta.url),'utf8'));
  this.failAt=null;this.loseAck=false;this.beforeBatch=null;this.lastBatch=[];
 }
 prepare(sql) {
  const database=this.db;
  return {sql,args:[],bind(...args){return {...this,args:args.map(a=>Array.isArray(a)?new Uint8Array(a):a)}},
   async first(){const row=database.prepare(sql).get(...this.args);return row?{...row}:null},
   async all(){return {results:database.prepare(sql).all(...this.args).map(row=>({...row}))}}};
 }
 withSession(mode){assert.equal(mode,'first-primary');return this}
 async batch(statements){
  if(this.beforeBatch){const hook=this.beforeBatch;this.beforeBatch=null;await hook(statements)}
  this.lastBatch=statements;this.db.exec('BEGIN IMMEDIATE');
  try{
   const result=statements.map((s,i)=>{if(this.failAt===i){this.failAt=null;throw Error('injected human SQL failure')}return this.db.prepare(s.sql).run(...s.args)});
   this.db.exec('COMMIT');
   if(this.loseAck){this.loseAck=false;throw Error('lost human acknowledgement')}
   return result;
  }catch(error){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw error}
 }
}
class LocalR2 {
 constructor(){this.objects=new Map();this.puts=0;this.reads=0;this.afterGet=null}
 async put(key,bytes,options){
  this.puts++;assert.equal(options.onlyIf.get('If-None-Match'),'*');
  assert.equal(options.sha256,createHash('sha256').update(bytes).digest('hex'));
  if(this.objects.has(key))return null;
  const stored={bytes:new Uint8Array(bytes),version:'human-local-'+this.puts,etag:'etag-'+this.puts,httpMetadata:options.httpMetadata};
  this.objects.set(key,stored);return stored;
 }
 async get(key){
  this.reads++;const stored=this.objects.get(key);
  const result=stored?{...stored,size:stored.bytes.length,body:new Blob([stored.bytes]).stream()}:null;
  if(this.afterGet){const hook=this.afterGet;this.afterGet=null;await hook()}
  return result;
 }
}
const user='human-review-owner',owner=await hashBytes(user),other=await hashBytes('human-other-owner');
const tables=['demo_human_decisions','demo_human_audit','demo_human_operations'];
const imageFixtures=FIXTURES.filter(f=>f.width);
const count=(env,table)=>env.DB.db.prepare('SELECT count(*) n FROM '+table).get().n;
const row=(env,sql,...args)=>env.DB.db.prepare(sql).get(...args);
const grant=env=>row(env,'SELECT * FROM demo_human_review_grants');
function environment(t){const env={DB:new LocalD1(),BUCKET:new LocalR2()};t.after(()=>env.DB.db.close());return env}
async function setup(t,{preview=true,fixture=imageFixtures[0],operation='human.upload.0001'}={}){
 const env=environment(t),uploaded=await upload(env,owner,operation,fixture.id,bytesOf(fixture));
 const created=preview?await processPreview(env,owner,{binding:uploaded.binding,operation_id:'human.preview.0001',expected_preview_version:0}):null;
 const input={binding:uploaded.binding,preview_id:created?.preview_id??'0'.repeat(64),expected_review_version:0,
  operation_id:'human.decision.0001',decision:'RETAIN_FOR_PREPARATION',reason:'Retain this synthetic composition'};
 return {env,fixture,binding:uploaded.binding,created,input};
}
function outputs(env,n=0){for(const table of tables)assert.equal(count(env,table),n,table+' expected '+n+' records');assert.equal(count(env,'demo_guards'),0,'transaction guards must be removed')}
function mutateGrant(env,sql){env.DB.db.exec('UPDATE demo_human_review_grants SET '+sql)}
function mutateRights(env,sql){env.DB.db.exec('UPDATE demo_image_permissions SET '+sql)}
function dropMutationTriggers(env,table){
 // Fixture attack only, never a production operation. Explicitly remove the
 // immutable boundary to test detection of corrupt persisted rows below the API.
 for(const {name}of env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name=?").all(table))env.DB.db.exec('DROP TRIGGER "'+name.replaceAll('"','""')+'"');
}
function corrupt(env,table,mutate,where='',args=[]){
 dropMutationTriggers(env,table);
 const stored=row(env,'SELECT record FROM '+table+where,...args);assert.ok(stored,table+' fixture exists');
 const record=JSON.parse(stored.record);mutate(record);
 env.DB.db.prepare('UPDATE '+table+' SET record=?'+where).run(JSON.stringify(record),...args);
}
function humanBatchHook(env,hook){const arm=async statements=>{if(statements.some(s=>/INSERT INTO demo_human_decisions/.test(s.sql)))await hook(statements);else env.DB.beforeBatch=arm};env.DB.beforeBatch=arm}
function rawHistory(env){return env.DB.db.prepare('SELECT decision_id,version,record FROM demo_human_decisions ORDER BY version').all().map(x=>({...x}))}
function noPromotion(view){assert.equal(view.restaurant_truth,'NOT_CONFIRMED');assert.equal(view.ready,'NOT_CREATED');assert.equal(view.publication_approval,'NOT_GRANTED')}
const send=(env,path,{auth=true,identity=user,method='GET',body,headers={}}={})=>worker.fetch(new Request('https://private.example'+path,{method,headers:{...(auth?{'oai-authenticated-user-id':identity}:{}),...(method==='POST'?{Origin:'https://private.example','X-Demo-Intent':'synthetic-demo','Content-Type':'application/json'}:{}),...headers},body}),env);
const post=(env,input,options={})=>send(env,'/api/human-decision',{method:'POST',body:JSON.stringify(input),...options});

test('server fixture issues a distinct synthetic actor grant and no inherited content acceptance',async t=>{
 const {env,binding,input}=await setup(t);
 const g=grant(env);assert.ok(g);assert.equal(g.owner_ref,owner);assert.notEqual(g.actor_ref,owner);assert.match(g.actor_ref,/^[0-9a-f]{64}$/);
 assert.equal(g.session_id,binding.session_id);assert.equal(g.tenant_id,binding.tenant_id);
 assert.equal(g.can_read,1);assert.equal(g.can_retain,1);assert.equal(g.can_reject,1);
 let view=await humanReview(env,owner,binding);assert.equal(view.review_version,0);assert.equal(view.latest_decision,null);assert.deepEqual(view.history,[]);noPromotion(view);
 await decide(env,owner,{binding,operation_id:'technical.approve.0001',expected_verification_attempt:1,expected_decision_version:0,decision:'APPROVE_TECHNICAL',reason:'Bundled bytes match'});
 view=await humanReview(env,owner,binding);assert.equal(view.review_version,0);assert.equal(view.latest_decision,null);noPromotion(view);outputs(env);
 const result=await decideHuman(env,owner,input);assert.equal(result.idempotent,false);assert.equal(result.decision.version,1);assert.equal(result.decision.decision,'RETAIN_FOR_PREPARATION');
 assert.equal((await current(env,owner,binding)).view.content_review,'NOT_PERFORMED');noPromotion(await humanReview(env,owner,binding));outputs(env,1);
});
for(const fixture of imageFixtures)test('full original and preview binding supports synthetic human review: '+fixture.id,async t=>{
 const {env,binding,input,created}=await setup(t,{fixture});
 const before=env.BUCKET.puts;const result=await decideHuman(env,owner,input),view=await humanReview(env,owner,binding);
 assert.equal(result.decision.preview_id,created.preview_id);assert.equal(view.review_version,1);assert.equal(view.history.length,1);
 assert.deepEqual(view.history[0],result.decision);assert.equal(env.BUCKET.puts,before,'review must not create any storage object');
 assert.equal(view.current_eligibility.state,'ELIGIBLE');noPromotion(view);outputs(env,1);
});
test('unprocessed images and historical arbitrary-byte samples cannot be human-retained or rejected',async t=>{
 for(const fixture of [imageFixtures[0],...FIXTURES.filter(f=>!f.width)]){
  const {env,binding,input}=await setup(t,{fixture,preview:false});
  for(const decision of ['RETAIN_FOR_PREPARATION','REJECT_FOR_PREPARATION'])await assert.rejects(decideHuman(env,owner,{...input,decision,reason:decision==='REJECT_FOR_PREPARATION'?'Synthetic demo rejection':'Synthetic demo retention'}));
  outputs(env);
  const response=await send(env,'/api/original?session='+binding.session_id);
  if(!fixture.width)assert.ok(response.status>=400,'byte-only samples must not be emitted as images');
 }
});
test('wrong owner cannot inspect original, human history, or commit a decision',async t=>{
 const {env,binding,input}=await setup(t);
 await assert.rejects(humanReview(env,other,binding));await assert.rejects(readOriginal(env,other,binding));await assert.rejects(decideHuman(env,other,input));outputs(env);
});
for(const [field,value]of [['tenant_id','synthetic.other'],['session_id','session.unknown'],['receipt_id','0'.repeat(64)],['event_id','0'.repeat(64)],['job_id','0'.repeat(64)],['verification_result_id','0'.repeat(64)],['review_id','0'.repeat(64)]])test('full binding rejects substitution of '+field,async t=>{
 const {env,binding,input}=await setup(t);const changed={...binding,[field]:value};
 await assert.rejects(decideHuman(env,owner,{...input,binding:changed}));await assert.rejects(readOriginal(env,owner,changed));await assert.rejects(humanReview(env,owner,changed));outputs(env);
});
test('exact schema rejects client identity, role, rights, effect and prototype authority injection',async t=>{
 const {env,input}=await setup(t);
 for(const extra of [{owner_ref:owner},{actor_ref:owner},{reviewer_ref_sha256:owner},{role:'restaurant_owner'},{authority:{can_retain:1}},{rights:{internal_review:1}},{can_retain:1},{restaurant_truth:'CONFIRMED'},{ready:'CREATED'},{publication_approval:'GRANTED'}]){
  await assert.rejects(decideHuman(env,owner,{...input,...extra}));outputs(env);
 }
 await assert.rejects(decideHuman(env,owner,Object.assign(Object.create({can_retain:1}),input)));
 const accessor={...input};Object.defineProperty(accessor,'reason',{get(){throw Error('untrusted getter evaluated')},enumerable:true});await assert.rejects(decideHuman(env,owner,accessor),error=>error.message!=='untrusted getter evaluated');outputs(env);
});
for(const extra of [{preview_id:'0'.repeat(64)},{expected_review_version:-1},{expected_review_version:1},{expected_review_version:0.1},{expected_review_version:Number.MAX_SAFE_INTEGER},{operation_id:'x'},{decision:'APPROVE_TECHNICAL'},{decision:'PUBLISH'},{reason:'\u0000'}])test('invalid human request fails closed: '+JSON.stringify(extra),async t=>{
 const {env,input}=await setup(t);await assert.rejects(decideHuman(env,owner,{...input,...extra}));outputs(env);
});
for(const mutation of ["owner_ref='"+other+"'","actor_ref='"+owner+"'","actor_ref='"+'0'.repeat(64)+"'","tenant_id='synthetic.other'",'can_read=0','expires_at=1'])test('server grant denial gates reads and writes: '+mutation,async t=>{
 const {env,binding,input}=await setup(t);mutateGrant(env,mutation);
 await assert.rejects(decideHuman(env,owner,input));await assert.rejects(readOriginal(env,owner,binding));outputs(env);
});
test('a missing grant is never reconstructed from owner identity or preview success',async t=>{
 const {env,binding,input}=await setup(t);env.DB.db.exec('DELETE FROM demo_human_review_grants');
 await assert.rejects(decideHuman(env,owner,input));await assert.rejects(readOriginal(env,owner,binding));outputs(env);
});
for(const [flag,decision]of [['can_retain','RETAIN_FOR_PREPARATION'],['can_reject','REJECT_FOR_PREPARATION']])test('the exact human action requires its own '+flag+' grant',async t=>{
 const {env,input}=await setup(t);mutateGrant(env,flag+'=0');
 await assert.rejects(decideHuman(env,owner,{...input,decision,reason:decision==='REJECT_FOR_PREPARATION'?'Synthetic demo rejection':'Synthetic demo retention'}));outputs(env);
});
for(const mutation of ['processing=0','internal_review=0','crop_resize=0','expires_at=1','revision=revision+1'])test('current rights change blocks both human choices: '+mutation,async t=>{
 const {env,input,binding}=await setup(t);mutateRights(env,mutation);
 for(const decision of ['RETAIN_FOR_PREPARATION','REJECT_FOR_PREPARATION'])await assert.rejects(decideHuman(env,owner,{...input,decision,reason:decision==='REJECT_FOR_PREPARATION'?'Synthetic demo rejection':'Synthetic demo retention'}));
 await assert.rejects(readOriginal(env,owner,binding));outputs(env);
});
test('a same-byte replacement is a different original and cannot be retained or delivered',async t=>{
 const {env,input,binding}=await setup(t);env.BUCKET.objects.values().next().value.version='replacement-version';
 await assert.rejects(decideHuman(env,owner,input));await assert.rejects(readOriginal(env,owner,binding));outputs(env);
});
test('corrupt or missing original bytes block all human writes and private original delivery',async t=>{
 for(const attack of ['bytes','missing','metadata']){
  const {env,input,binding}=await setup(t);const object=env.BUCKET.objects.values().next().value;
  if(attack==='bytes')object.bytes[object.bytes.length-1]^=1;else if(attack==='missing')env.BUCKET.objects.clear();else object.httpMetadata={contentType:'text/html'};
  for(const decision of ['RETAIN_FOR_PREPARATION','REJECT_FOR_PREPARATION'])await assert.rejects(decideHuman(env,owner,{...input,decision,reason:decision==='REJECT_FOR_PREPARATION'?'Synthetic demo rejection':'Synthetic demo retention'}));
  await assert.rejects(readOriginal(env,owner,binding));outputs(env);
 }
});
for(const table of ['demo_records','demo_image_assessments','demo_image_previews','demo_image_audit'])test('tampered '+table+' fails closed before human decision',async t=>{
 const {env,input}=await setup(t);corrupt(env,table,r=>{r.attacker_added=true},table==='demo_records'?" WHERE kind='original'":'');
 await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
test('persisted preview BLOB corruption blocks retain and reject',async t=>{
 const {env,input}=await setup(t);dropMutationTriggers(env,'demo_image_previews');
 const bytes=new Uint8Array(row(env,'SELECT png FROM demo_image_previews').png);bytes[bytes.length-1]^=1;env.DB.db.prepare('UPDATE demo_image_previews SET png=?').run(bytes);
 for(const decision of ['RETAIN_FOR_PREPARATION','REJECT_FOR_PREPARATION'])await assert.rejects(decideHuman(env,owner,{...input,decision,reason:decision==='REJECT_FOR_PREPARATION'?'Synthetic demo rejection':'Synthetic demo retention'}));outputs(env);
});
for(const [kind,mutation]of [['grant','can_retain=0'],['grant','revision=revision+1'],['grant','expires_at=1'],['rights','processing=0'],['rights','internal_review=0'],['rights','crop_resize=0'],['rights','revision=revision+1'],['rights','expires_at=1']])test('atomic guard sees late '+kind+' change '+mutation,async t=>{
 const {env,input}=await setup(t);humanBatchHook(env,async()=>kind==='grant'?mutateGrant(env,mutation):mutateRights(env,mutation));
 await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
for(const table of ['demo_records','demo_image_assessments','demo_image_previews','demo_image_audit'])test('atomic guard sees late persisted evidence change '+table,async t=>{
 const {env,input}=await setup(t);humanBatchHook(env,async()=>corrupt(env,table,r=>{r.atomic_attack=true},table==='demo_records'?" WHERE kind='verified'":''));
 await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
test('atomic guard sees late preview BLOB mutation',async t=>{
 const {env,input}=await setup(t);humanBatchHook(env,async()=>{dropMutationTriggers(env,'demo_image_previews');env.DB.db.exec("UPDATE demo_image_previews SET png=x'01'")});
 await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
test('late original replacement during awaited reads is rejected',async t=>{
 const {env,input}=await setup(t);env.BUCKET.afterGet=async()=>{env.BUCKET.objects.values().next().value.version='late-replacement'};
 await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
test('revocation during private original delivery cannot escape the final recheck',async t=>{
 for(const type of ['grant','rights']){
  const {env,binding}=await setup(t);env.BUCKET.afterGet=async()=>type==='grant'?mutateGrant(env,'can_read=0,revision=revision+1'):mutateRights(env,'internal_review=0,revision=revision+1');
  await assert.rejects(readOriginal(env,owner,binding));outputs(env);
 }
});
test('exact replay preserves the original decision after a later rejection',async t=>{
 const {env,binding,input}=await setup(t);const retained=await decideHuman(env,owner,input);
 const rejected=await decideHuman(env,owner,{...input,expected_review_version:1,operation_id:'human.reject.0002',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'});
 assert.equal(rejected.decision.version,2);assert.equal(rejected.decision.supersedes_decision_id,retained.decision.decision_id);
 const replay=await decideHuman(env,owner,input);assert.equal(replay.idempotent,true);assert.deepEqual(replay.decision,retained.decision);
 const view=await humanReview(env,owner,binding);assert.equal(view.review_version,2);assert.deepEqual(view.history,[retained.decision,rejected.decision]);noPromotion(view);outputs(env,2);
});
test('operation key cannot be reused for a changed payload or a different valid source',async t=>{
 const {env,input}=await setup(t);await decideHuman(env,owner,input);
 for(const change of [{reason:'changed'},{decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'},{expected_review_version:1},{preview_id:'0'.repeat(64)}])await assert.rejects(decideHuman(env,owner,{...input,...change}));
 const f=imageFixtures[1],uploaded=await upload(env,owner,'human.upload.0002',f.id,bytesOf(f));
 const preview=await processPreview(env,owner,{binding:uploaded.binding,operation_id:'human.preview.0002',expected_preview_version:0});
 await assert.rejects(decideHuman(env,owner,{...input,binding:uploaded.binding,preview_id:preview.preview_id}));outputs(env,1);
 const fresh=await humanReview(env,owner,uploaded.binding);assert.equal(fresh.review_version,0);assert.equal(fresh.latest_decision,null);noPromotion(fresh);
});
test('same-key concurrent retries converge to one exact decision',async t=>{
 const {env,input}=await setup(t);const results=await Promise.all([decideHuman(env,owner,input),decideHuman(env,owner,input)]);
 assert.deepEqual(results[0].decision,results[1].decision);assert.equal(results.filter(r=>r.idempotent===false).length,1);outputs(env,1);
});
test('competing version-zero decisions have exactly one winner',async t=>{
 const {env,input}=await setup(t);
 const results=await Promise.allSettled([decideHuman(env,owner,input),decideHuman(env,owner,{...input,operation_id:'human.competing.0002',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);outputs(env,1);
});
test('lost commit acknowledgement reconciles exact immutable output',async t=>{
 const {env,input}=await setup(t);humanBatchHook(env,async()=>{env.DB.loseAck=true});
 const result=await decideHuman(env,owner,input);assert.equal(result.idempotent,true);outputs(env,1);
 assert.deepEqual((await decideHuman(env,owner,input)).decision,result.decision);
});
test('every SQL statement fault rolls back decision, audit and operation together',async t=>{
 const baseline=await setup(t);await decideHuman(baseline.env,owner,baseline.input);
 const statements=baseline.env.DB.lastBatch;assert.ok(statements.some(s=>/INSERT INTO demo_human_decisions/.test(s.sql)));assert.ok(statements.length>=5);
 for(let index=0;index<statements.length;index++){
  const {env,input}=await setup(t);humanBatchHook(env,async()=>{env.DB.failAt=index});
  await assert.rejects(decideHuman(env,owner,input),undefined,'statement '+index);outputs(env);
  const retried=await decideHuman(env,owner,input);assert.equal(retried.decision.version,1);outputs(env,1);
 }
});
test('decision, human audit and operation records are append-only',async t=>{
 const {env,input}=await setup(t);await decideHuman(env,owner,input);
 for(const table of tables){
  assert.throws(()=>env.DB.db.exec('DELETE FROM '+table),/immutable|append|denied/i);
  const column=table==='demo_human_operations'?'payload_digest':'record';assert.throws(()=>env.DB.db.exec('UPDATE '+table+' SET '+column+'='+column),/immutable|append|denied/i);
 }outputs(env,1);
});
for(const [kind,mutation]of [['grant','can_retain=0'],['grant','revision=revision+1'],['grant','expires_at=1'],['rights','processing=0'],['rights','revision=revision+1'],['rights','expires_at=1']])test('retention is invalidated without rewriting history after '+kind+' '+mutation,async t=>{
 const {env,input,binding}=await setup(t);await decideHuman(env,owner,input);const before=rawHistory(env);
 if(kind==='grant')mutateGrant(env,mutation);else mutateRights(env,mutation);
 const view=await humanReview(env,owner,binding);assert.equal(view.current_eligibility.state,kind==='grant'&&mutation==='revision=revision+1'?'ELIGIBLE':'BLOCKED');assert.equal(view.human_status,'REVIEW_INVALIDATED');assert.equal(view.current_acceptance,false);assert.deepEqual(rawHistory(env),before);assert.equal(view.history.length,1);noPromotion(view);
 const replay=await decideHuman(env,owner,input);assert.equal(replay.idempotent,true);assert.deepEqual(replay.decision,JSON.parse(before[0].record));assert.equal(Object.hasOwn(replay,'current_acceptance'),false);outputs(env,1);
});
test('retention is invalidated after original replacement with history preserved',async t=>{
 const {env,input,binding}=await setup(t);await decideHuman(env,owner,input);const before=rawHistory(env);env.BUCKET.objects.values().next().value.version='post-retain-replacement';
 const view=await humanReview(env,owner,binding);assert.equal(view.current_eligibility.state,'BLOCKED');assert.equal(view.human_status,'REVIEW_INVALIDATED');assert.deepEqual(rawHistory(env),before);noPromotion(view);outputs(env,1);
});
test('private HTTP original, preview and human review enforce identity and no-store',async t=>{
 const {env,input,binding,fixture}=await setup(t);const view=await humanReview(env,owner,binding);
 for(const path of ['/api/human-original','/api/human-preview','/api/human-review']){
  const suffix='?session='+binding.session_id+(path==='/api/human-review'?'':'&evidence='+(path==='/api/human-original'?view.original.original_ref_sha256:view.preview.preview_id));
  const response=await send(env,path+suffix);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/private, no-store/);
  if(path==='/api/human-original'){assert.equal(response.headers.get('content-type'),fixture.media_type);assert.equal(await hashBytes(new Uint8Array(await response.arrayBuffer())),await hashBytes(bytesOf(fixture)));assert.match(response.headers.get('content-security-policy'),/sandbox/);assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin')}
  for(const options of [{auth:false},{auth:false,headers:{'OAI-Sites-Authorization':'Bearer synthetic-service-token'}},{identity:user+'-other'}]){
   const denied=await send(env,path+suffix,options);assert.ok(denied.status>=400);assert.match(denied.headers.get('cache-control'),/no-store/);assert.doesNotMatch(denied.headers.get('content-type')??'',/^image\//);
  }
 }
 const response=await post(env,input);assert.equal(response.status,200);assert.equal((await response.json()).decision.version,1);outputs(env,1);
});
test('HTTP human decisions reject anonymous, service-only, cross-origin and extra-identity submissions',async t=>{
 const {env,input}=await setup(t);
 for(const options of [{auth:false},{auth:false,headers:{'OAI-Sites-Authorization':'Bearer synthetic-service-token'}},{identity:user+'-other'},{headers:{Origin:'https://attacker.example'}},{headers:{'Sec-Fetch-Site':'cross-site'}},{headers:{'X-Demo-Intent':''}}]){assert.ok((await post(env,input,options)).status>=400);outputs(env)}
 assert.ok((await post(env,{...input,actor_ref:owner})).status>=400);outputs(env);
});
test('HTTP reasons are bounded, control-free and required for rejection',async t=>{
 const {env,input}=await setup(t);
 for(const change of [{reason:'x'.repeat(129)},{reason:'bad\u0000text'},{decision:'REJECT_FOR_PREPARATION',reason:''},{decision:'REJECT_FOR_PREPARATION',reason:'   '}])assert.ok((await post(env,{...input,...change})).status>=400);outputs(env);
});
for(const column of ['binding','result','session_record'])test('atomic guard sees late session '+column+' change',async t=>{
 const {env,input}=await setup(t);humanBatchHook(env,async()=>{
  dropMutationTriggers(env,'demo_sessions');const stored=JSON.parse(row(env,'SELECT '+column+' FROM demo_sessions')[column]);stored.atomic_attack=true;
  env.DB.db.prepare('UPDATE demo_sessions SET '+column+'=?').run(JSON.stringify(stored));
 });await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
for(const table of ['demo_human_decisions','demo_human_audit'])test('corrupted persisted '+table+' cannot be silently read or replayed',async t=>{
 const {env,input,binding}=await setup(t);await decideHuman(env,owner,input);corrupt(env,table,r=>{r.attacker_added=true});
 await assert.rejects(humanReview(env,owner,binding));await assert.rejects(decideHuman(env,owner,input));outputs(env,1);
});
for(const column of ['payload_digest','decision_id','result'])test('corrupted operation '+column+' cannot produce successful exact replay',async t=>{
 const {env,input}=await setup(t);await decideHuman(env,owner,input);dropMutationTriggers(env,'demo_human_operations');
 const value=column==='result'?'{}':'0'.repeat(64);
 // Foreign keys remain active, so a wrong decision pointer must refer to a real
 // row. The pointer case uses a later valid decision instead of a dangling ID.
 if(column==='decision_id'){
  const later=await decideHuman(env,owner,{...input,expected_review_version:1,operation_id:'human.later.0002',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'});
  env.DB.db.prepare('UPDATE demo_human_operations SET decision_id=? WHERE operation_id=?').run(later.decision.decision_id,input.operation_id);
 }else env.DB.db.prepare('UPDATE demo_human_operations SET '+column+'=?').run(value);
 await assert.rejects(decideHuman(env,owner,input));
});
for(const table of ['demo_human_decisions','demo_human_audit'])test('atomic guard rejects late predecessor corruption in '+table,async t=>{
 const {env,input}=await setup(t);await decideHuman(env,owner,input);
 humanBatchHook(env,async()=>corrupt(env,table,r=>{r.atomic_attack=true}));
 await assert.rejects(decideHuman(env,owner,{...input,expected_review_version:1,operation_id:'human.next.0002',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'}));outputs(env,1);
});
test('grant revision change during awaited original read prevents retain',async t=>{
 const {env,input}=await setup(t);let remaining=3;const duringAuthorityBoundRead=async()=>{if(--remaining===0)mutateGrant(env,'revision=revision+1');else env.BUCKET.afterGet=duringAuthorityBoundRead};env.BUCKET.afterGet=duringAuthorityBoundRead;
 await assert.rejects(decideHuman(env,owner,input));outputs(env);
});
test('preview evidence corruption invalidates retained status without changing history',async t=>{
 const {env,input,binding}=await setup(t);await decideHuman(env,owner,input);const before=rawHistory(env);
 corrupt(env,'demo_image_previews',r=>{r.width++});
 const view=await humanReview(env,owner,binding);assert.equal(view.human_status,'REVIEW_INVALIDATED');assert.equal(view.current_eligibility.state,'BLOCKED');assert.deepEqual(rawHistory(env),before);noPromotion(view);
});
for(const column of ['payload_digest','result'])test('atomic guard rejects late predecessor operation '+column+' corruption',async t=>{
 const {env,input}=await setup(t);await decideHuman(env,owner,input);
 humanBatchHook(env,async()=>{dropMutationTriggers(env,'demo_human_operations');env.DB.db.prepare('UPDATE demo_human_operations SET '+column+'=?').run(column==='result'?'{}':'0'.repeat(64))});
 await assert.rejects(decideHuman(env,owner,{...input,expected_review_version:1,operation_id:'human.next.0002',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'}));outputs(env,1);
});
for(const table of ['demo_human_decisions','demo_human_audit','demo_human_operations'])test('atomic guard protects older history as well as latest predecessor: '+table,async t=>{
 const {env,input}=await setup(t);const first=await decideHuman(env,owner,input);
 await decideHuman(env,owner,{...input,expected_review_version:1,operation_id:'human.second.0002',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'});
 humanBatchHook(env,async()=>{
  if(table==='demo_human_operations'){dropMutationTriggers(env,table);env.DB.db.prepare("UPDATE demo_human_operations SET result='{}' WHERE operation_id=?").run(input.operation_id)}
  else corrupt(env,table,r=>{r.earlier_history_attack=true},' WHERE decision_id=?',[first.decision.decision_id]);
 });
 await assert.rejects(decideHuman(env,owner,{...input,expected_review_version:2,operation_id:'human.third.0003'}));outputs(env,2);
});
test('evidence-pinned original and preview HTTP reads return only exact requested evidence',async t=>{
 const {env,binding,created}=await setup(t),view=await humanReview(env,owner,binding);
 for(const [endpoint,pin]of [['human-original',view.original.original_ref_sha256],['human-preview',created.preview_id]]){
  const prefix='/api/'+endpoint+'?session='+binding.session_id+'&evidence=';
  const good=await send(env,prefix+pin);assert.equal(good.status,200);assert.match(good.headers.get('content-type'),/^image\//);
  const bad=await send(env,prefix+'0'.repeat(64));assert.equal(bad.status,409);assert.doesNotMatch(bad.headers.get('content-type')??'',/^image\//);assert.match(bad.headers.get('cache-control'),/private, no-store/);
  const malformed=await send(env,prefix+'anything');assert.ok(malformed.status>=400);assert.doesNotMatch(malformed.headers.get('content-type')??'',/^image\//);
 }
});
test('a new explicit review can bind a newly issued grant revision while old judgment stays invalidated',async t=>{
 const {env,input,binding}=await setup(t);const first=await decideHuman(env,owner,input);mutateGrant(env,'revision=revision+1');
 let view=await humanReview(env,owner,binding);assert.equal(view.current_eligibility.state,'ELIGIBLE');assert.equal(view.human_status,'REVIEW_INVALIDATED');assert.equal(view.current_acceptance,false);
 const second=await decideHuman(env,owner,{...input,expected_review_version:1,operation_id:'human.renewed.0002'});
 assert.equal(second.decision.action_grant_revision,first.decision.action_grant_revision+1);assert.equal(second.decision.version,2);
 view=await humanReview(env,owner,binding);assert.equal(view.human_status,'RETAINED_FOR_PREPARATION');assert.equal(view.current_acceptance,true);assert.deepEqual(view.history[0],first.decision);noPromotion(view);outputs(env,2);
});
