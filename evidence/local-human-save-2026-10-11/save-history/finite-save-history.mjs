import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, createWriteStream} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequestEvidence} from '../save-repair-2026-10-11/candidate/sites/private-technical-demo/ci/human-review-request-evidence.mjs';
import {IMAGE_FIXTURES} from '../save-repair-2026-10-11/candidate/sites/private-technical-demo/worker/synthetic-image-fixtures.mjs';

// One finite ordinary-flow qualification. Stop at the first unexpected outcome.
// Replay follows an acknowledged, independently read-back retain. No failure retry.
const root=path.dirname(fileURLToPath(import.meta.url));
const site=path.resolve(root,'../save-repair-2026-10-11/candidate/sites/private-technical-demo');
const evidence=path.join(root,'evidence');
const state=path.join(evidence,'disposable-local-state');
const runtimeRoot=path.join(root,'runtime-bookkeeping');
const config=path.join(site,'dist/server/wrangler.json');
const origin='http://127.0.0.1:8794';
const identity='human-save-history-local-synthetic';
const fixture=IMAGE_FIXTURES[0];
const env={...process.env,SITES_RUNTIME_ROOT:runtimeRoot};
const commands=[],timings=[],lifecycles=[];
let recorder=null,child=null,stream=null,requestCount=0,stops=0;
const checked={};
const result={schema_version:'veroxa.finite-save-history/v1',status:'NOT_STARTED',
 source_ref:'5e0839f660778d7dd4970638122ca93f02300490',source_tree:'ab0a7e36494fdea27a8c2ccfbee95464d87d525c',
 fixture:fixture.id,request_limit:12,requests:0,server_start_limit:2,server_stop_limit:2,
 retain_outcome:'NOT_SUBMITTED',reject_outcome:'NOT_SUBMITTED',exact_replay:'NOT_RUN',restart_history:'NOT_RUN',
 historical_operation_outcome:'UNKNOWN',historical_root_cause_identified:false,hosted_verified:false,browser_verified:false};
const sha=b=>createHash('sha256').update(b).digest('hex');
function persist(name,value){const file=path.join(evidence,name),tmp=file+'.tmp';writeFileSync(tmp,JSON.stringify(value,null,2)+'\n');renameSync(tmp,file);}
function saveResult(){persist('result.json',{...result,requests:requestCount,lifecycles,stops,timings});}
function saveChecked(){persist('checked-synthetic-records.json',checked);}
function noPromotion(view){assert.equal(view.restaurant_truth,'NOT_CONFIRMED');assert.equal(view.legal_rights,'NOT_DETERMINED');assert.equal(view.ready,'NOT_CREATED');assert.equal(view.publication_approval,'NOT_GRANTED');}
function validateDecision(record,input,version,previous){
 assert.ok(record&&/^[a-f0-9]{64}$/.test(record.decision_id));
 for(const key of ['operation_id','preview_id','decision','reason'])assert.equal(record[key],input[key]);
 for(const [key,value]of Object.entries(input.binding))assert.equal(record[key],value);
 assert.equal(record.version,version);assert.equal(record.expected_review_version,version-1);assert.equal(record.supersedes_decision_id,previous);
 noPromotion(record);
}
function migration(){
 const built=JSON.parse(readFileSync(config,'utf8'));
 assert.equal(built.d1_databases?.[0]?.binding,'DB');assert.equal(built.d1_databases[0].database_id,'00000000-0000-4000-8000-000000000000');
 assert.equal(built.r2_buckets?.[0]?.binding,'BUCKET');assert.equal(built.services.length,0);
 assert.ok(!built.d1_databases.some(x=>x.remote));assert.ok(!built.r2_buckets.some(x=>x.remote));
 const journal=JSON.parse(readFileSync(path.join(site,'drizzle/meta/_journal.json'),'utf8')).entries;
 assert.equal(journal.length,5);assert.equal(journal[4].tag,'0004_synthetic_preparation_review');
 const migrations=journal.map(e=>({name:e.tag+'.sql',bytes:readFileSync(path.join(site,'drizzle',e.tag+'.sql'))}));
 const sql=path.join(evidence,'local-migrations.sql');writeFileSync(sql,migrations.map(x=>x.bytes.toString()).join('\n'));
 persist('inputs.json',{source_ref:result.source_ref,source_tree:result.source_tree,built_config_sha256:sha(readFileSync(config)),migration_files:migrations.map(x=>({name:x.name,sha256:sha(x.bytes)})),fixture:fixture.id,origin,request_limit:12,server_start_limit:2});
 const args=['--import',path.join(site,'scripts/sites-env.mjs'),path.join(site,'node_modules/wrangler/bin/wrangler.js'),'d1','execute','DB','--local','--config',config,'--persist-to',state,'--file',sql];
 commands.push({program:'node',args,local_only:true});persist('commands.json',commands);
 const r=spawnSync(process.execPath,args,{cwd:site,env,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,killSignal:'SIGTERM'});
 writeFileSync(path.join(evidence,'migration-output.log'),(r.stdout??'')+(r.stderr??''));
 assert.equal(r.error,undefined);assert.equal(r.signal,null);assert.equal(r.status,0);
}
async function launch(){
 assert.equal(child,null);assert.ok(lifecycles.length<2);assert.equal(stream,null);
 const number=lifecycles.length+1;
 const life={number,ready:false,stop_requested:false,exit_code:null,exit_signal:null,exit_observed:false,close_observed:false};lifecycles.push(life);saveResult();
 const args=['--import',path.join(site,'scripts/sites-env.mjs'),path.join(site,'node_modules/wrangler/bin/wrangler.js'),'dev','--config',config,'--local','--persist-to',state,'--ip','127.0.0.1','--inspector-port','0','--port','8794'];
 commands.push({program:'node',args,local_only:true});persist('commands.json',commands);
 const log=createWriteStream(path.join(evidence,'workerd-'+number+'.log'),{flags:'wx'});stream=log;
 const current=spawn(process.execPath,args,{cwd:site,env,stdio:['ignore','pipe','pipe']});child=current;
 current.once('exit',(code,signal)=>{life.exit_code=code;life.exit_signal=signal;life.exit_observed=true;saveResult();});
 current.once('close',()=>{life.close_observed=true;saveResult();});
 await new Promise((resolve,reject)=>{
  let seen='';const timer=setTimeout(()=>reject(Error('official server readiness timeout')),60000);
  const accept=data=>{log.write(data);seen=(seen+data.toString()).slice(-32000);if(seen.includes('Ready on '+origin)){clearTimeout(timer);life.ready=true;saveResult();resolve();}};
  current.stdout.on('data',accept);current.stderr.on('data',accept);
  current.once('error',()=>{clearTimeout(timer);reject(Error('official server launch failed'));});
  current.once('exit',()=>{clearTimeout(timer);if(!life.ready)reject(Error('official server exited before readiness'));});
 });
}
async function stop(){
 if(child){
  const current=child,life=lifecycles.at(-1);child=null;
  if(current.exitCode===null&&current.signalCode===null){
   assert.ok(stops<2);stops++;life.stop_requested=true;saveResult();
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('owned server termination timeout')),15000);current.once('close',()=>{clearTimeout(timer);resolve();});current.kill('SIGTERM');});
  }else if(!life.close_observed){
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('owned server stream-close timeout')),15000);current.once('close',()=>{clearTimeout(timer);resolve();});});
  }
  assert.equal(life.exit_observed,true);
  assert.equal(life.close_observed,true);
  assert.ok(life.exit_code===0||life.exit_signal==='SIGTERM');
 }
 if(stream){const log=stream;stream=null;await new Promise(resolve=>log.end(resolve));}
 saveResult();
}
async function run(){
 assert.ok(!existsSync(evidence),'one attempt only; evidence directory must be new');mkdirSync(evidence,{recursive:true});
 recorder=createRequestEvidence({persist:s=>persist('request-evidence.json',s)});recorder.setFixture(fixture.id);
 const fetchImpl=(url,options)=>{
  assert.ok(url.startsWith(origin+'/api/'));assert.ok(child&&lifecycles.at(-1).ready&&!lifecycles.at(-1).exit_observed);assert.ok(++requestCount<=12);
  if(url===origin+'/api/human-decision'&&options.method==='POST'){
   const body=JSON.parse(options.body);
   if(body.decision==='RETAIN_FOR_PREPARATION'&&result.retain_outcome==='NOT_SUBMITTED')result.retain_outcome='UNKNOWN';
   if(body.decision==='REJECT_FOR_PREPARATION')result.reject_outcome='UNKNOWN';
  }
  saveResult();return fetch(url,options);
 };
 const {call,json}=recorder.client({origin,fetchImpl,timings,prepareRequest:({method='GET',body,type,op}={})=>({method,body,signal:AbortSignal.timeout(20000),headers:{'oai-authenticated-user-id':identity,...(method==='POST'?{Origin:origin,'X-Demo-Intent':'synthetic-demo'}:{}),...(type?{'Content-Type':type}:{}),...(op?{'X-Demo-Operation':op}:{})}})});
 const post=(route,body)=>json(route,{method:'POST',type:'application/json',body:JSON.stringify(body)});
 result.status='RUNNING';saveResult();migration();await launch();
 const sampleResponse=await call('/api/sample?sample='+fixture.id);assert.equal(sampleResponse.status,200);
 const sample=new Uint8Array(await sampleResponse.arrayBuffer());assert.equal(sample.length,fixture.byte_length);assert.equal(sha(sample),sha(Buffer.from(fixture.hex,'hex')));
 const uploaded=await json('/api/upload?sample='+fixture.id,{method:'POST',type:'application/octet-stream',body:sample,op:'human.runtime.upload.'+randomUUID()});
 const preview=await post('/api/preview',{binding:uploaded.binding,operation_id:'human.runtime.preview.'+randomUUID(),expected_preview_version:0});
 const reviewPath='/api/human-review?session='+uploaded.binding.session_id;
 const initial=await json(reviewPath);assert.equal(initial.human_status,'AWAITING_REVIEW');assert.equal(initial.review_version,0);assert.equal(initial.current_acceptance,false);assert.deepEqual(initial.history,[]);noPromotion(initial);
 const original=await call('/api/human-original?session='+uploaded.binding.session_id+'&evidence='+initial.original.original_ref_sha256);assert.equal(original.status,200);assert.equal(sha(new Uint8Array(await original.arrayBuffer())),sha(sample));
 const derivative=await call('/api/human-preview?session='+uploaded.binding.session_id+'&evidence='+preview.preview_id);assert.equal(derivative.status,200);assert.equal(sha(new Uint8Array(await derivative.arrayBuffer())),preview.content_sha256);
 const retain={binding:uploaded.binding,preview_id:preview.preview_id,expected_review_version:0,operation_id:'human.runtime.retain.'+randomUUID(),decision:'RETAIN_FOR_PREPARATION',reason:'Retain synthetic composition'};
 const retained=await post('/api/human-decision',retain);assert.equal(retained.idempotent,false);validateDecision(retained.decision,retain,1,null);checked.retained_response=retained;saveChecked();
 const retainedView=await json(reviewPath);assert.deepEqual(retainedView.history,[retained.decision]);assert.deepEqual(retainedView.latest_decision,retained.decision);assert.equal(retainedView.review_version,1);assert.equal(retainedView.human_status,'RETAINED_FOR_PREPARATION');assert.equal(retainedView.current_acceptance,true);noPromotion(retainedView);
 checked.retained_readback=retainedView;saveChecked();result.retain_outcome='COMMITTED_READBACK';saveResult();
 // Intentional idempotency exercise begins only after acknowledged save and readback.
 const replay=await post('/api/human-decision',retain);assert.equal(replay.idempotent,true);assert.deepEqual(replay.decision,retained.decision);assert.equal(Object.hasOwn(replay,'current_acceptance'),false);checked.replay_response=replay;saveChecked();result.exact_replay='PASS_SAME_DECISION';saveResult();
 const reject={...retain,expected_review_version:1,operation_id:'human.runtime.reject.'+randomUUID(),decision:'REJECT_FOR_PREPARATION',reason:'Synthetic crop not selected'};
 const rejected=await post('/api/human-decision',reject);assert.equal(rejected.idempotent,false);validateDecision(rejected.decision,reject,2,retained.decision.decision_id);checked.rejected_response=rejected;saveChecked();
 const before=await json(reviewPath);assert.deepEqual(before.history,[retained.decision,rejected.decision]);assert.deepEqual(before.latest_decision,rejected.decision);assert.equal(before.review_version,2);assert.equal(before.human_status,'REJECTED_FOR_PREPARATION');assert.equal(before.current_acceptance,false);noPromotion(before);
 checked.before_restart=before;saveChecked();result.reject_outcome='COMMITTED_READBACK';result.history_sha256=sha(JSON.stringify(before.history));saveResult();
 // The one planned restart occurs only after all prior checks have passed.
 await stop();assert.equal(requestCount,11);await launch();
 const after=await json(reviewPath);assert.deepEqual(after.history,before.history);assert.deepEqual(after.latest_decision,before.latest_decision);assert.equal(after.review_version,2);assert.equal(after.human_status,'REJECTED_FOR_PREPARATION');assert.equal(after.current_acceptance,false);assert.equal(after.preview.preview_id,before.preview.preview_id);noPromotion(after);
 checked.after_restart=after;saveChecked();assert.equal(sha(JSON.stringify(after.history)),result.history_sha256);result.restart_history='PASS_EXACT_HISTORY';assert.equal(requestCount,12);
 await stop();assert.equal(lifecycles.length,2);assert.equal(stops,2);
 result.status='PASS_LOCAL_REPLAY_REJECT_RESTART';result.request_evidence=recorder.snapshot();saveResult();
 console.log(JSON.stringify({status:result.status,requests:requestCount,starts:lifecycles.length,stops,retain_outcome:result.retain_outcome,reject_outcome:result.reject_outcome,exact_replay:result.exact_replay,restart_history:result.restart_history,historical_operation_outcome:'UNKNOWN'}));
}
try{await run();}catch(error){
 result.status='HOLD';result.failure={kind:error instanceof assert.AssertionError?'assertion':error instanceof TypeError?'type':'error'};
 try{if(recorder)recorder.fail(error);}catch{result.evidence_write_failure=true;}
 // No further application request/readback/replay follows an unexpected result.
 try{if(existsSync(evidence))saveResult();}catch{}
 try{if(existsSync(evidence))await stop();}catch{result.server_teardown='UNCONFIRMED';}
 try{if(recorder)result.request_evidence=recorder.snapshot();if(existsSync(evidence))saveResult();}catch{}
 console.error('Bounded save-history qualification stopped; retained evidence has the safe failure phase.');process.exitCode=1;
}
