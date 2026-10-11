import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {writeFileSync,renameSync,createWriteStream,readFileSync,mkdirSync} from 'node:fs';
import {IMAGE_FIXTURES} from '../worker/synthetic-image-fixtures.mjs';
import {auditPng,sha256} from '../worker/synthetic-image-codec.mjs';
import {createRequestEvidence} from './human-review-request-evidence.mjs';

// Isolated LOCAL runtime acceptance. This uses the official built Worker and
// actual Wrangler/workerd, D1 and R2; it never deploys or mutates hosted data.
const port=8798,origin='http://127.0.0.1:'+port,identity='human-runtime-synthetic-'+crypto.randomUUID();
const persistence='.wrangler/human-runtime-'+crypto.randomUUID();
const config='dist/server/wrangler.json';
mkdirSync('evidence',{recursive:true});
const log=createWriteStream('evidence/human-review-workerd.log');
const env={...process.env,XDG_CONFIG_HOME:process.cwd()+'/.sites-runtime/config'};
const wrangler=['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js'];
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
const firstHuman=journal.findIndex(e=>readFileSync('drizzle/'+e.tag+'.sql','utf8').includes('demo_human_review_grants'));
assert.ok(firstHuman>0,'new human migrations must follow baseline migrations');
const commands=[],timings=[],checks=[],records=[],runtimeBodyErrors=[];
// Separate incremental artifact: exact synthetic intent is saved before fetch.
// Atomic replacement avoids a truncated snapshot if an ordinary write fails.
const requestEvidence=createRequestEvidence({persist:snapshot=>{
 const path='evidence/human-review-request-evidence.json';
 writeFileSync(path+'.tmp',JSON.stringify(snapshot,null,2)+'\n');renameSync(path+'.tmp',path);
}});
writeFileSync('evidence/human-review-runtime.json',JSON.stringify({status:'running',started_at:new Date().toISOString()})+'\n');
function command(args,{expectedFailure=false,label='local command'}={}){
 const result=spawnSync(process.execPath,[...wrangler,...args],{env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:60000,killSignal:'SIGTERM'});
 commands.push({label,status:result.status,stdout:result.stdout,stderr:result.stderr,error:result.error?.message,signal:result.signal});
 assert.equal(result.error,undefined,label+' must finish without a launch error or timeout');assert.equal(result.signal,null,label+' must not be terminated');
 if(expectedFailure){assert.notEqual(result.status,0,label+' must fail');assert.match(result.stdout+result.stderr,/immutable human evidence/,label+' must hit the immutable trigger');}else assert.equal(result.status,0,label+': '+result.stderr+'\n'+result.stdout);
 return result;
}
function sql(query,options={}){
 const result=command(['d1','execute','DB','--local','--config',config,'--persist-to',persistence,'--command',query,'--json'],options);
 if(options.expectedFailure)return null;
 return JSON.parse(result.stdout);
}
function rows(query){return sql(query).flatMap(result=>result.results??[])}
function migrate(entries,label){
 const path='evidence/human-runtime-'+label+'.sql';writeFileSync(path,entries.map(e=>readFileSync('drizzle/'+e.tag+'.sql','utf8')).join('\n'));
 command(['d1','execute','DB','--local','--config',config,'--persist-to',persistence,'--file',path],{label:'migration '+label});
}
let child=null;
async function launch(){
 child=spawn(process.execPath,[...wrangler,'dev','--config',config,'--local','--ip','127.0.0.1','--inspector-port','0','--port',String(port),'--persist-to',persistence],{env,stdio:['ignore','pipe','pipe'],detached:true});
 await new Promise((resolve,reject)=>{
  let seen='',diagnosticTail='';const timer=setTimeout(()=>reject(Error('human runtime readiness timeout')),60000);
  const output=chunk=>{log.write(chunk);seen+=chunk;const lines=(diagnosticTail+chunk.toString()).split(/\r?\n/);diagnosticTail=lines.pop();for(const line of lines)if(line.includes("Can't read from request stream after response has been sent"))runtimeBodyErrors.push(line);if(seen.includes('Ready on '+origin)){clearTimeout(timer);resolve()}};
  child.stdout.on('data',output);child.stderr.on('data',output);child.once('exit',code=>{clearTimeout(timer);reject(Error('human runtime exited '+code))});
 });
}
async function stop(){if(!child)return;const running=child;child=null;if(running.exitCode!==null||running.signalCode!==null)return;await new Promise(resolve=>{running.once('exit',resolve);try{process.kill(-running.pid,'SIGTERM')}catch{resolve()}})}
const {call,json}=requestEvidence.client({origin,fetchImpl:fetch,timings,
 prepareRequest:({method='GET',body,type,auth=true,owner=identity,op,headers={}}={})=>({
  signal:AbortSignal.timeout(20000),method,headers:{...(auth?{'oai-authenticated-user-id':owner}:{}),...(method==='POST'?{Origin:origin,'X-Demo-Intent':'synthetic-demo'}:{}),...(type?{'Content-Type':type}:{}),...(op?{'X-Demo-Operation':op}:{}),...headers},body,
 })});
const post=(path,body,options={})=>call(path,{method:'POST',type:'application/json',body:JSON.stringify(body),...options});
const postJson=(path,body)=>json(path,{method:'POST',type:'application/json',body:JSON.stringify(body)});
const view=binding=>json('/api/human-review?session='+binding.session_id);
function noPromotion(v){assert.equal(v.restaurant_truth,'NOT_CONFIRMED');assert.equal(v.ready,'NOT_CREATED');assert.equal(v.publication_approval,'NOT_GRANTED')}
function storedCounts(session){return rows(`SELECT (SELECT count(*) FROM demo_human_decisions WHERE session_id='${session}') decisions,(SELECT count(*) FROM demo_human_audit a JOIN demo_human_decisions d ON d.decision_id=a.decision_id WHERE d.session_id='${session}') audits,(SELECT count(*) FROM demo_human_operations o JOIN demo_human_decisions d ON d.decision_id=o.decision_id WHERE d.session_id='${session}') operations,(SELECT count(*) FROM demo_guards) guards;`)[0]}
function counts(session,n){assert.deepEqual(storedCounts(session),{decisions:n,audits:n,operations:n,guards:0})}
try{
 // Upgrade actual existing legacy receipt/technical history, not just an empty DB.
 migrate(journal.slice(0,firstHuman),'baseline-schema');await launch();
 const oldBytes=await (await call('/api/sample?sample=sample.one')).arrayBuffer();
 const oldUpload=await json('/api/upload?sample=sample.one',{method:'POST',type:'application/octet-stream',op:'human.runtime.legacy.'+crypto.randomUUID(),body:oldBytes});
 const oldDecision=await postJson('/api/decision',{binding:oldUpload.binding,expected_verification_attempt:1,expected_decision_version:0,operation_id:'human.runtime.legacydecision.'+crypto.randomUUID(),decision:'APPROVE_TECHNICAL',reason:'Bundled bytes match'});
 assert.equal(oldDecision.decision_version,1);await stop();
 for(const entry of journal.slice(firstHuman))migrate([entry],entry.tag);
 await launch();
 const legacyReview=await json('/api/review?session='+oldUpload.binding.session_id);assert.equal(legacyReview.decision_version,1);assert.equal(legacyReview.latest_decision.decision_id,oldDecision.latest_decision.decision_id);
 const legacyHuman=await view(oldUpload.binding);assert.equal(legacyHuman.review_version,0);assert.equal(legacyHuman.current_acceptance,false);assert.equal(legacyHuman.human_status,'REVIEW_BLOCKED');noPromotion(legacyHuman);
 assert.equal(rows(`SELECT count(*) n FROM demo_human_review_grants WHERE session_id='${oldUpload.binding.session_id}'`)[0].n,0);
 checks.push('forward migration preserves existing accepted byte-only receipt and technical decision without granting human acceptance');
 assert.equal((await call('/',{auth:false})).status,401);
 for(const f of IMAGE_FIXTURES){
  requestEvidence.setFixture(f.id);
  const source=new Uint8Array(await (await call('/api/sample?sample='+f.id)).arrayBuffer());assert.equal(source.length,f.byte_length);
  const uploaded=await json('/api/upload?sample='+f.id,{method:'POST',type:'application/octet-stream',op:'human.runtime.upload.'+crypto.randomUUID(),body:source});
  const before=await view(uploaded.binding);assert.equal(before.review_version,0);assert.equal(before.human_status,'REVIEW_BLOCKED');assert.equal(before.current_acceptance,false);
  const preview=await postJson('/api/preview',{binding:uploaded.binding,operation_id:'human.runtime.preview.'+crypto.randomUUID(),expected_preview_version:0});
  const initial=await view(uploaded.binding);assert.equal(initial.human_status,'AWAITING_REVIEW');assert.equal(initial.current_acceptance,false);assert.equal(initial.current_eligibility.state,'ELIGIBLE');noPromotion(initial);
  const grants=rows(`SELECT * FROM demo_human_review_grants WHERE session_id='${uploaded.binding.session_id}'`);assert.equal(grants.length,1);assert.notEqual(grants[0].actor_ref,grants[0].owner_ref);assert.equal(grants[0].can_retain,1);
  const originalPath='/api/human-original?session='+uploaded.binding.session_id+'&evidence='+initial.original.original_ref_sha256;
  const original=await call(originalPath);assert.equal(original.status,200);assert.equal(original.headers.get('content-type'),f.media_type);assert.equal(original.headers.get('x-evidence-id'),initial.original.original_ref_sha256);assert.match(original.headers.get('cache-control'),/private, no-store/);assert.match(original.headers.get('content-security-policy'),/sandbox/);assert.equal(original.headers.get('cross-origin-resource-policy'),'same-origin');
  const originalBytes=new Uint8Array(await original.arrayBuffer());assert.equal(await sha256(originalBytes),await sha256(source));
  const previewResponse=await call('/api/human-preview?session='+uploaded.binding.session_id+'&evidence='+preview.preview_id);assert.equal(previewResponse.status,200);const png=new Uint8Array(await previewResponse.arrayBuffer());auditPng(png,{width:preview.width,height:preview.height,channels:4});assert.equal(await sha256(png),preview.content_sha256);
  for(const endpoint of ['human-original','human-preview']){
   const wrong=await call('/api/'+endpoint+'?session='+uploaded.binding.session_id+'&evidence='+'0'.repeat(64));assert.equal(wrong.status,409);assert.doesNotMatch(wrong.headers.get('content-type')??'',/^image\//);
  }
  for(const endpoint of ['human-original','human-preview','human-review']){
   const path='/api/'+endpoint+'?session='+uploaded.binding.session_id+(endpoint==='human-review'?'':'&evidence='+(endpoint==='human-original'?initial.original.original_ref_sha256:preview.preview_id));
   for(const options of [{auth:false},{auth:false,headers:{'OAI-Sites-Authorization':'Bearer local-synthetic-service-token'}},{owner:identity+'-other'}]){
    const denied=await call(path,options);assert.ok(denied.status>=400);assert.match(denied.headers.get('cache-control'),/no-store/);assert.doesNotMatch(denied.headers.get('content-type')??'',/^image\//);
   }
  }
  const input={binding:uploaded.binding,preview_id:preview.preview_id,expected_review_version:0,operation_id:'human.runtime.retain.'+crypto.randomUUID(),decision:'RETAIN_FOR_PREPARATION',reason:'Retain synthetic composition'};
  for(const extra of [{actor_ref:grants[0].actor_ref},{role:'restaurant_owner'},{publication_approval:'GRANTED'}])assert.ok((await post('/api/human-decision',{...input,...extra})).status>=400);
  for(const options of [{auth:false},{owner:identity+'-other'},{headers:{Origin:'https://attacker.example'}},{headers:{'Sec-Fetch-Site':'cross-site'}}])assert.ok((await post('/api/human-decision',input,options)).status>=400);
  const retained=await postJson('/api/human-decision',input);assert.equal(retained.idempotent,false);assert.equal(retained.decision.version,1);assert.equal(retained.decision.actor_ref,grants[0].actor_ref);
  const retainedView=await view(uploaded.binding);assert.equal(retainedView.human_status,'RETAINED_FOR_PREPARATION');assert.equal(retainedView.current_acceptance,true);noPromotion(retainedView);
  const replay=await postJson('/api/human-decision',input);assert.equal(replay.idempotent,true);assert.deepEqual(replay.decision,retained.decision);
  assert.ok((await post('/api/human-decision',{...input,reason:'Changed payload'})).status>=400);
  counts(uploaded.binding.session_id,1);
  const rejected=await postJson('/api/human-decision',{...input,expected_review_version:1,operation_id:'human.runtime.reject.'+crypto.randomUUID(),decision:'REJECT_FOR_PREPARATION',reason:'Synthetic crop not selected'});
  const rejectedView=await view(uploaded.binding);assert.equal(rejectedView.human_status,'REJECTED_FOR_PREPARATION');assert.equal(rejectedView.current_acceptance,false);assert.deepEqual(rejectedView.history,[retained.decision,rejected.decision]);counts(uploaded.binding.session_id,2);
  records.push({fixture:f.id,binding:uploaded.binding,preview_id:preview.preview_id,preview_sha256:preview.content_sha256,source_sha256:await sha256(source),original_ref_sha256:initial.original.original_ref_sha256,input,retained:retained.decision,rejected:rejected.decision,original_bytes:source.length,preview_bytes:png.length});
 }
 checks.push('all bundled image originals and preview PNGs are read from actual local R2/D1 and hash-verified','distinct server-issued synthetic actor grants','authentication and cross-owner read/write isolation','exact evidence-pinned image delivery and stale pin denial','same-origin and request authority injection denial','one atomic retain/audit/operation chain per image','exact replay and changed-payload conflict','retaining never grants restaurant truth, Ready, or publication approval');
 // Inject failures inside the actual local D1 batch at every write position.
 // These temporary test triggers exist only in this isolated local database.
 requestEvidence.setFixture(IMAGE_FIXTURES[0].id);
 const faultFixture=IMAGE_FIXTURES[0],faultSource=await (await call('/api/sample?sample='+faultFixture.id)).arrayBuffer();
 const faultUpload=await json('/api/upload?sample='+faultFixture.id,{method:'POST',type:'application/octet-stream',op:'human.runtime.faultupload.'+crypto.randomUUID(),body:faultSource});
 const faultPreview=await postJson('/api/preview',{binding:faultUpload.binding,operation_id:'human.runtime.faultpreview.'+crypto.randomUUID(),expected_preview_version:0});
 const faultInput={binding:faultUpload.binding,preview_id:faultPreview.preview_id,expected_review_version:0,operation_id:'human.runtime.faultdecision.'+crypto.randomUUID(),decision:'RETAIN_FOR_PREPARATION',reason:'Retain synthetic composition'};
 for(const [event,table]of [['INSERT','demo_guards'],['INSERT','demo_human_decisions'],['INSERT','demo_human_audit'],['INSERT','demo_human_operations'],['DELETE','demo_guards']]){
  sql(`CREATE TRIGGER runtime_human_fault BEFORE ${event} ON ${table} BEGIN SELECT RAISE(ABORT,'injected local runtime human failure'); END;`,{label:'arm local D1 fault '+event+' '+table});
  const denied=await post('/api/human-decision',faultInput);assert.ok(denied.status>=400,event+' '+table+' must fail');counts(faultUpload.binding.session_id,0);
  sql('DROP TRIGGER runtime_human_fault',{label:'remove local D1 fault'});
 }
 const faultRecovered=await postJson('/api/human-decision',faultInput);assert.equal(faultRecovered.decision.version,1);assert.equal(faultRecovered.idempotent,false);counts(faultUpload.binding.session_id,1);
 checks.push('actual local D1 failures at all five batch positions leave no partial decision, audit, operation or guard; exact retry succeeds');
 // A later human rejection retains both immutable judgments and original replay.
 requestEvidence.setFixture(null);
 const first=records[0];
 const history=await view(first.binding);assert.equal(history.human_status,'REJECTED_FOR_PREPARATION');assert.deepEqual(history.history,[first.retained,first.rejected]);
 assert.deepEqual((await postJson('/api/human-decision',first.input)).decision,first.retained);counts(first.binding.session_id,2);
 checks.push('every bundled image reloads a reasoned retain, then a reasoned rejection, with both immutable decisions');
 // Concurrency is exercised through real workerd and real D1 serialization.
 const second=records[1],next={...second.input,expected_review_version:2};
 const contenders=await Promise.all([post('/api/human-decision',{...next,operation_id:'human.runtime.race.a.'+crypto.randomUUID()}),post('/api/human-decision',{...next,operation_id:'human.runtime.race.b.'+crypto.randomUUID(),decision:'REJECT_FOR_PREPARATION',reason:'Synthetic demo rejection'})]);
 assert.equal(contenders.filter(r=>r.status===200).length,1);assert.equal(contenders.filter(r=>r.status>=400).length,1);counts(second.binding.session_id,3);
 checks.push('two competing expected-version submissions produce exactly one D1 winner');
 for(const table of ['demo_human_decisions','demo_human_audit','demo_human_operations']){
  sql('DELETE FROM '+table,{expectedFailure:true,label:'immutable DELETE '+table});
  const column=table==='demo_human_operations'?'payload_digest':'record';sql('UPDATE '+table+' SET '+column+'='+column,{expectedFailure:true,label:'immutable UPDATE '+table});
 }
 checks.push('actual local D1 immutable triggers reject update and delete for all human evidence tables');
 // Preserve serialized history across authority invalidation and process restart.
 const beforeHistories=records.map(r=>rows(`SELECT record FROM demo_human_decisions WHERE session_id='${r.binding.session_id}' ORDER BY version`).map(x=>x.record));
 sql(`UPDATE demo_human_review_grants SET can_retain=0,revision=revision+1 WHERE session_id='${first.binding.session_id}'; UPDATE demo_image_permissions SET expires_at=1 WHERE session_id='${second.binding.session_id}'; UPDATE demo_human_review_grants SET revision=revision+1 WHERE session_id='${records[2].binding.session_id}';`,{label:'local authority invalidation'});
 for(const [i,r]of records.entries()){
  const invalid=await view(r.binding);assert.equal(invalid.human_status,'REVIEW_INVALIDATED');assert.equal(invalid.current_acceptance,false);noPromotion(invalid);
  assert.deepEqual(rows(`SELECT record FROM demo_human_decisions WHERE session_id='${r.binding.session_id}' ORDER BY version`).map(x=>x.record),beforeHistories[i]);
  const replay=await postJson('/api/human-decision',r.input);assert.equal(replay.idempotent,true);assert.deepEqual(replay.decision,r.retained);assert.equal(Object.hasOwn(replay,'current_acceptance'),false);
 }
 for(const r of records.slice(0,2))assert.ok((await call('/api/human-original?session='+r.binding.session_id+'&evidence='+r.original_ref_sha256)).status>=400);
 checks.push('grant revocation, rights expiry and grant revision invalidate current status without mutating history','historical operation replay after invalidation makes no current-acceptance claim');
 await stop();await launch();
 for(const [i,r]of records.entries()){
  const restored=await view(r.binding);assert.equal(restored.human_status,'REVIEW_INVALIDATED');assert.equal(restored.current_acceptance,false);assert.deepEqual(restored.history.map(d=>d.decision_id),beforeHistories[i].map(d=>JSON.parse(d).decision_id));
 }
 const last=records[2];const persisted=await call('/api/human-preview?session='+last.binding.session_id+'&evidence='+last.preview_id);assert.equal(persisted.status,200);assert.equal(await sha256(new Uint8Array(await persisted.arrayBuffer())),last.preview_sha256);
 assert.equal(rows('SELECT count(*) n FROM demo_guards')[0].n,0);
 checks.push('restart preserves original decision chain, denial state, and exact stored PNG hash');
 assert.equal(runtimeBodyErrors.length,0,'unread incoming request body errors must not be hidden by HTTP success');
 checks.push('no unread-request stream lifecycle exceptions in the local runtime log');
 const output={status:'pass',request_evidence:requestEvidence.snapshot(),runtime_unread_body_errors:runtimeBodyErrors.length,runtime:'official Sites/Vinext built Worker with isolated local Wrangler/workerd, actual local D1 and R2',migration_count:journal.length,fixture_count:records.length,records:records.map(r=>({...r,input:undefined,retained:undefined,rejected:undefined,retained_decision_id:r.retained.decision_id,rejected_decision_id:r.rejected.decision_id})),checks,timings,limits:{hosted_acceptance:false,browser_acceptance:false,real_user_identity:false,arbitrary_customer_uploads:false,production_team_rights:false,cross_service_r2_d1_transaction:false,sql_fault_injection:'all five human batch positions fail atomically using temporary actual local D1 triggers, plus every statement contract faults',cpu_measurement:'wall-clock durations only, not Worker CPU'}};
 writeFileSync('evidence/human-review-runtime.json',JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(output,null,2));
}catch(error){
 requestEvidence.fail(error);
 writeFileSync('evidence/human-review-runtime.json',JSON.stringify({status:'fail',error:'See safe failure kind and phase in request_evidence; no raw exception text is retained',request_evidence:requestEvidence.snapshot(),checks,timings,runtime_unread_body_errors:runtimeBodyErrors.length},null,2)+'\n');throw error;
}finally{
 await stop();await new Promise(resolve=>log.end(resolve));
 writeFileSync('evidence/human-review-runtime-commands.json',JSON.stringify(commands,null,2)+'\n');
}
