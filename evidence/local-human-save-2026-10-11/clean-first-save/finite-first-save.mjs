import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, createWriteStream} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequestEvidence} from './candidate/sites/private-technical-demo/ci/human-review-request-evidence.mjs';
import {IMAGE_FIXTURES} from './candidate/sites/private-technical-demo/worker/synthetic-image-fixtures.mjs';

// One admitted intended-use verification. No proxy/socket changes or retries.
// This is a new local observation, never reconstruction of the historical run.
const root=path.dirname(fileURLToPath(import.meta.url));
const site=path.join(root,'candidate/sites/private-technical-demo');
const evidence=path.join(root,'evidence/finite-first-save');
const persistence=path.join(evidence,'disposable-local-state');
const config=path.join(site,'dist/server/wrangler.json');
const origin='http://127.0.0.1:8793';
const identity='human-first-save-local-synthetic';
const fixture=IMAGE_FIXTURES[0];
const commands=[],timings=[];
let child=null,log=null,requestCount=0,retainSubmitted=false,input=null;
let recorder=null;
const result={schema_version:'veroxa.finite-first-save/v1',status:'NOT_STARTED',
 source_ref:'5e0839f660778d7dd4970638122ca93f02300490',source_tree:'ab0a7e36494fdea27a8c2ccfbee95464d87d525c',
 fixture:fixture.id,request_limit:8,requests:0,retain_response:null,readback:null,
 new_operation_outcome:'NOT_SUBMITTED',historical_operation_outcome:'UNKNOWN',
 hosted_verified:false,browser_verified:false,historical_root_cause_identified:false};
const sha=b=>createHash('sha256').update(b).digest('hex');
function persist(name,value){const dest=path.join(evidence,name),temp=dest+'.tmp';writeFileSync(temp,JSON.stringify(value,null,2)+'\n');renameSync(temp,dest);}
function command(args){
 const full=['--import',path.join(site,'scripts/sites-env.mjs'),path.join(site,'node_modules/wrangler/bin/wrangler.js'),...args];
 commands.push({program:'node',args:full,local_only:true});persist('commands.json',commands);
 const r=spawnSync(process.execPath,full,{cwd:site,env:process.env,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,killSignal:'SIGTERM'});
 writeFileSync(path.join(evidence,'migration-output.log'),(r.stdout??'')+(r.stderr??''));
 assert.equal(r.error,undefined,'local migration launch failed');assert.equal(r.signal,null,'local migration stopped');assert.equal(r.status,0,'local migration failed');
}
function decisionMatches(d){return Boolean(d&&input&&d.operation_id===input.operation_id&&d.preview_id===input.preview_id&&d.decision===input.decision&&d.reason===input.reason&&d.version===1&&/^[a-f0-9]{64}$/.test(d.decision_id)&&Object.entries(input.binding).every(([k,v])=>d[k]===v));}
async function stop(){
 if(!child)return;const current=child;child=null;
 if(current.exitCode!==null||current.signalCode!==null)return;
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('owned server stop timeout')),15000);
  current.once('exit',()=>{clearTimeout(timer);resolve();});
  current.kill('SIGTERM');
 });
}
async function launch(){
 const args=['--import',path.join(site,'scripts/sites-env.mjs'),path.join(site,'node_modules/wrangler/bin/wrangler.js'),'dev','--config',config,'--local','--persist-to',persistence,'--ip','127.0.0.1','--inspector-port','0','--port','8793'];
 commands.push({program:'node',args,local_only:true});persist('commands.json',commands);
 log=createWriteStream(path.join(evidence,'workerd.log'),{flags:'wx'});
 child=spawn(process.execPath,args,{cwd:site,env:process.env,stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{
  let seen='';const timer=setTimeout(()=>reject(Error('official server readiness timeout')),60000);
  const accept=data=>{log.write(data);seen=(seen+data.toString()).slice(-32000);if(seen.includes('Ready on '+origin)){clearTimeout(timer);resolve();}};
  child.stdout.on('data',accept);child.stderr.on('data',accept);
  child.once('error',()=>{clearTimeout(timer);reject(Error('official server launch failed'));});
  child.once('exit',()=>{clearTimeout(timer);reject(Error('official server exited before readiness'));});
 });
}
async function main(){
 assert.ok(!existsSync(evidence),'this finite verification cannot be repeated in place');
 mkdirSync(evidence,{recursive:true});
 const built=JSON.parse(readFileSync(config,'utf8'));
 assert.equal(built.d1_databases?.[0]?.binding,'DB');assert.equal(built.d1_databases[0].database_id,'00000000-0000-4000-8000-000000000000');
 assert.equal(built.r2_buckets?.[0]?.binding,'BUCKET');assert.equal(built.services.length,0);
 assert.ok(!built.d1_databases.some(x=>x.remote));assert.ok(!built.r2_buckets.some(x=>x.remote));
 const journal=JSON.parse(readFileSync(path.join(site,'drizzle/meta/_journal.json'),'utf8')).entries;
 assert.equal(journal.length,5);assert.equal(journal[4].tag,'0004_synthetic_preparation_review');
 const migrations=journal.map(e=>({name:e.tag+'.sql',bytes:readFileSync(path.join(site,'drizzle',e.tag+'.sql'))}));
 const migrationPath=path.join(evidence,'local-migrations.sql');writeFileSync(migrationPath,migrations.map(x=>x.bytes.toString()).join('\n'));
 persist('inputs.json',{source_ref:result.source_ref,source_tree:result.source_tree,built_config_sha256:sha(readFileSync(config)),migration_files:migrations.map(x=>({name:x.name,sha256:sha(x.bytes)})),fixture:fixture.id,origin,request_limit:8});
 recorder=createRequestEvidence({persist:s=>persist('request-evidence.json',s)});recorder.setFixture(fixture.id);
 const fetchImpl=async(url,options)=>{
  assert.ok(url.startsWith(origin+'/api/'));assert.ok(++requestCount<=8);result.requests=requestCount;
  if(url===origin+'/api/human-decision'&&options.method==='POST'){assert.equal(retainSubmitted,false);retainSubmitted=true;result.new_operation_outcome='UNKNOWN';}
  persist('result.json',result);return fetch(url,options);
 };
 const {call,json}=recorder.client({origin,fetchImpl,timings,
  prepareRequest:({method='GET',body,type,op}={})=>({method,body,signal:AbortSignal.timeout(20000),headers:{'oai-authenticated-user-id':identity,...(method==='POST'?{Origin:origin,'X-Demo-Intent':'synthetic-demo'}:{}),...(type?{'Content-Type':type}:{}),...(op?{'X-Demo-Operation':op}:{})}})});
 const postJson=(route,body)=>json(route,{method:'POST',type:'application/json',body:JSON.stringify(body)});
 let failure=null;
 try{
  result.status='RUNNING';persist('result.json',result);
  command(['d1','execute','DB','--local','--config',config,'--persist-to',persistence,'--file',migrationPath]);
  await launch();
  const sampleResponse=await call('/api/sample?sample='+fixture.id);assert.equal(sampleResponse.status,200);
  const sample=new Uint8Array(await sampleResponse.arrayBuffer());assert.equal(sample.length,fixture.byte_length);assert.equal(sha(sample),sha(Buffer.from(fixture.hex,'hex')));
  const uploaded=await json('/api/upload?sample='+fixture.id,{method:'POST',type:'application/octet-stream',body:sample,op:'human.runtime.upload.'+randomUUID()});
  const preview=await postJson('/api/preview',{binding:uploaded.binding,operation_id:'human.runtime.preview.'+randomUUID(),expected_preview_version:0});
  const initial=await json('/api/human-review?session='+uploaded.binding.session_id);assert.equal(initial.human_status,'AWAITING_REVIEW');assert.equal(initial.review_version,0);assert.equal(initial.current_acceptance,false);
  const original=await call('/api/human-original?session='+uploaded.binding.session_id+'&evidence='+initial.original.original_ref_sha256);assert.equal(original.status,200);assert.equal(sha(new Uint8Array(await original.arrayBuffer())),sha(sample));
  const derivative=await call('/api/human-preview?session='+uploaded.binding.session_id+'&evidence='+preview.preview_id);assert.equal(derivative.status,200);assert.equal(sha(new Uint8Array(await derivative.arrayBuffer())),preview.content_sha256);
  input={binding:uploaded.binding,preview_id:preview.preview_id,expected_review_version:0,operation_id:'human.runtime.retain.'+randomUUID(),decision:'RETAIN_FOR_PREPARATION',reason:'Retain synthetic composition'};
  const retained=await call('/api/human-decision',{method:'POST',type:'application/json',body:JSON.stringify(input)});
  let returned=null;try{returned=await retained.json();}catch{}
  result.retain_response={status:retained.status,exact_decision:decisionMatches(returned?.decision),decision_id:decisionMatches(returned?.decision)?returned.decision.decision_id:null,error:typeof returned?.error==='string'&&/^[a-z_]+$/.test(returned.error)?returned.error:null};persist('result.json',result);
 }catch(error){failure=error;recorder.fail(error);result.failure={kind:error instanceof assert.AssertionError?'assertion':error instanceof TypeError?'type':'error'};}
 // One ordinary read-only reconciliation, only after the single POST was attempted.
 // No decision about the old historical operation can be made from these bytes.
 if(retainSubmitted&&input){
  try{
   const viewed=await json('/api/human-review?session='+input.binding.session_id);
   const matches=viewed.history.filter(decisionMatches);
   const found=matches.length===1?matches[0]:null;
   result.readback={status:200,exact_operation_count:matches.length,decision_id:found?.decision_id??null,record_sha256:found?sha(JSON.stringify(found)):null,review_version:viewed.review_version,human_status:viewed.human_status,current_acceptance:viewed.current_acceptance,restaurant_truth:viewed.restaurant_truth,ready:viewed.ready,publication_approval:viewed.publication_approval};
   if(found)result.new_operation_outcome='COMMITTED_READBACK';
   assert.equal(matches.length,1);assert.equal(viewed.review_version,1);assert.equal(viewed.human_status,'RETAINED_FOR_PREPARATION');assert.equal(viewed.current_acceptance,true);
   assert.equal(viewed.restaurant_truth,'NOT_CONFIRMED');assert.equal(viewed.ready,'NOT_CREATED');assert.equal(viewed.publication_approval,'NOT_GRANTED');
  }catch(error){failure??=error;recorder.fail(error);result.readback??={status:null,exact_operation_count:null,decision_id:null};}
 }
 result.status=!failure&&result.retain_response?.status===200&&result.retain_response.exact_decision&&result.readback?.decision_id===result.retain_response.decision_id?'PASS_NEW_LOCAL_FLOW':'HOLD';
 result.timings=timings;result.request_evidence=recorder.snapshot();persist('result.json',result);
 await stop();if(log)await new Promise(resolve=>log.end(resolve));
 console.log(JSON.stringify({status:result.status,requests:result.requests,retain_status:result.retain_response?.status??null,new_operation_outcome:result.new_operation_outcome,historical_operation_outcome:'UNKNOWN'}));
 if(result.status!=='PASS_NEW_LOCAL_FLOW')process.exitCode=1;
}
try{await main();}catch(error){
 result.status='HOLD';result.failure??={kind:error instanceof assert.AssertionError?'assertion':'error'};
 if(existsSync(evidence))persist('result.json',result);
 try{await stop();}catch{result.server_teardown='UNCONFIRMED';if(existsSync(evidence))persist('result.json',result);}
 if(log)await new Promise(resolve=>log.end(resolve));
 console.error('Finite first-save verification stopped; inspect the retained local evidence.');process.exitCode=1;
}
