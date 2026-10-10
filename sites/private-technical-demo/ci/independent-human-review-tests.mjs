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
  operation_id:'human.decision.0001',decision:'RETAIN_FOR_PREPARATION',reason:''};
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


test('independent: twelve distinct concurrent operations at one version produce exactly one immutable winner',async t=>{
 const {env,input,binding}=await setup(t);
 const results=await Promise.allSettled(Array.from({length:12},(_,i)=>decideHuman(env,owner,{...input,operation_id:'independent.race.'+i,decision:i%2?'REJECT_FOR_PREPARATION':'RETAIN_FOR_PREPARATION',reason:i%2?'synthetic disagreement':''})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);outputs(env,1);
 const view=await humanReview(env,owner,binding);assert.equal(view.review_version,1);noPromotion(view);
});
test('independent: twenty-decision alternating chain retains exact historical replay through revocation and grant renewal',async t=>{
 const {env,input,binding}=await setup(t);const requests=[],decisions=[];
 for(let i=0;i<20;i++){const req={...input,expected_review_version:i,operation_id:'independent.chain.'+i,decision:i%2?'REJECT_FOR_PREPARATION':'RETAIN_FOR_PREPARATION',reason:i%2?'<img src=x onerror=alert(1)>':''};requests.push(req);decisions.push((await decideHuman(env,owner,req)).decision);}
 outputs(env,20);const view=await humanReview(env,owner,binding);assert.equal(view.review_version,20);assert.equal(view.human_status,'REJECTED_FOR_PREPARATION');assert.deepEqual(view.history,decisions);
 mutateGrant(env,'can_read=0,revision=revision+1');const revoked=await humanReview(env,owner,binding);assert.equal(revoked.current_acceptance,false);assert.equal(revoked.human_status,'REVIEW_INVALIDATED');assert.deepEqual(revoked.history,decisions);
 for(const index of [0,9,19])assert.deepEqual((await decideHuman(env,owner,requests[index])).decision,decisions[index]);
 mutateGrant(env,'can_read=1,revision=revision+1');const renewed=await humanReview(env,owner,binding);assert.equal(renewed.current_eligibility.state,'ELIGIBLE');assert.equal(renewed.current_acceptance,false);
 const next=await decideHuman(env,owner,{...input,expected_review_version:20,operation_id:'independent.chain.20'});assert.equal(next.decision.version,21);assert.equal(next.decision.supersedes_decision_id,decisions[19].decision_id);outputs(env,21);
});
test('independent: duplicate query parameters and method overrides cannot select alternate evidence or mutate history',async t=>{
 const {env,input,binding}=await setup(t);
 for(const suffix of ['&session='+binding.session_id,'&evidence=0&evidence=1','&unknown=1']){
  const r=await send(env,'/api/original?session='+binding.session_id+suffix);assert.equal(r.status,400);
 }
 const r=await send(env,'/api/human-decision',{method:'GET',headers:{'X-HTTP-Method-Override':'POST'}});assert.equal(r.status,404);outputs(env);
 const unchanged=await humanReview(env,owner,binding);assert.equal(unchanged.review_version,0);
});
