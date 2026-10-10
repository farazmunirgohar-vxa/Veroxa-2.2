import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {writeFileSync,createWriteStream,readFileSync} from 'node:fs';
import {IMAGE_FIXTURES} from '../worker/synthetic-image-fixtures.mjs';
import {auditPng,sha256} from '../worker/synthetic-image-codec.mjs';
const origin='http://127.0.0.1:8793',identity='hosted-preview-local-'+crypto.randomUUID();
const log=createWriteStream('evidence/hosted-preview-workerd.log');
const persistence='.wrangler/preview-runtime-'+crypto.randomUUID();
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json'));
writeFileSync('evidence/hosted-runtime-schema.sql',journal.entries.map(e=>readFileSync('drizzle/'+e.tag+'.sql','utf8')).join('\n'));
const migrate=spawnSync(process.execPath,['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',persistence,'--file','evidence/hosted-runtime-schema.sql'],{env:{...process.env,XDG_CONFIG_HOME:process.cwd()+'/.sites-runtime/config'},encoding:'utf8'});
assert.equal(migrate.status,0,migrate.stderr);
writeFileSync('evidence/hosted-runtime-migrations.log',migrate.stdout+migrate.stderr);
let child;
const launch=()=>{child=spawn(process.execPath,['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','dev','--config','dist/server/wrangler.json','--local','--ip','127.0.0.1','--inspector-port','0','--port','8793','--persist-to',persistence],{env:{...process.env,XDG_CONFIG_HOME:process.cwd()+'/.sites-runtime/config'},stdio:['ignore','pipe','pipe'],detached:true});
return new Promise((resolve,reject)=>{let seen='';const timer=setTimeout(()=>reject(Error('runtime readiness timeout')),60000);const output=chunk=>{log.write(chunk);seen+=chunk;if(seen.includes('Ready on '+origin)){clearTimeout(timer);resolve()}};child.stdout.on('data',output);child.stderr.on('data',output);child.once('exit',code=>{clearTimeout(timer);reject(Error('runtime exit '+code))})});};
const timings=[];
async function call(path,{method='GET',body,type,auth=true,owner=identity,op}={}){
 const start=performance.now();const response=await fetch(origin+path,{method,headers:{...(auth?{'oai-authenticated-user-id':owner}:{}),...(method==='POST'?{Origin:origin,'X-Demo-Intent':'synthetic-demo'}:{}),...(type?{'Content-Type':type}:{}),...(op?{'X-Demo-Operation':op}:{})},body});
 timings.push({path:path.split('?')[0],method,status:response.status,wall_ms:Math.round((performance.now()-start)*100)/100});return response;
}
async function json(path,options){const response=await call(path,options),data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;}
const records=[];
try{
 await launch();
 assert.equal((await call('/',{auth:false})).status,401);
 assert.equal((await call('/api/preview?session=session.unknown',{auth:false})).status,401);
 const page=await call('/');assert.match(await page.text(),/Create synthetic preview/);
 for(const f of IMAGE_FIXTURES){
  const sample=await call('/api/sample?sample='+f.id),bytes=await sample.arrayBuffer();assert.equal(bytes.byteLength,f.byte_length);
  const operation='runtime.upload.'+crypto.randomUUID();
  const uploaded=await json('/api/upload?sample='+f.id,{method:'POST',type:'application/octet-stream',op:operation,body:bytes});
  const input={binding:uploaded.binding,operation_id:'runtime.preview.'+crypto.randomUUID(),expected_preview_version:0};
  const created=await json('/api/preview',{method:'POST',type:'application/json',body:JSON.stringify(input)});assert.equal(created.idempotent,false);
  const replay=await json('/api/preview',{method:'POST',type:'application/json',body:JSON.stringify(input)});assert.equal(replay.idempotent,true);assert.equal(replay.preview_id,created.preview_id);
  let response=await call('/api/preview?session='+uploaded.binding.session_id);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');assert.match(response.headers.get('cache-control'),/private, no-store/);
  const png=new Uint8Array(await response.arrayBuffer());auditPng(png,{width:created.width,height:created.height,channels:4});assert.equal(await sha256(png),created.content_sha256);
  writeFileSync('evidence/workerd-'+f.id+'.png',png);
  response=await call('/api/preview?session='+uploaded.binding.session_id,{owner:identity+'other'});assert.equal(response.status,404);
  const review=await json('/api/review?session='+uploaded.binding.session_id);assert.equal(review.synthetic_preview_exists,true);assert.equal(review.content_review,'NOT_PERFORMED');
  const repeated=await json('/api/upload?sample='+f.id,{method:'POST',type:'application/octet-stream',op:operation,body:bytes});assert.equal(repeated.idempotent,true);assert.equal(repeated.r2_version,uploaded.r2_version);
  records.push({fixture:f.id,source_bytes:f.byte_length,preview_bytes:png.length,width:created.width,height:created.height,preview_id:created.preview_id,assessment_id:created.assessment_id,content_sha256:created.content_sha256,session_id:uploaded.binding.session_id});
 }
 const mutation=spawnSync(process.execPath,['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',persistence,'--command',`UPDATE demo_image_permissions SET crop_resize=0 WHERE session_id='${records[0].session_id}'; UPDATE demo_image_permissions SET expires_at=1 WHERE session_id='${records[1].session_id}';`],{env:{...process.env,XDG_CONFIG_HOME:process.cwd()+'/.sites-runtime/config'},encoding:'utf8'});
 assert.equal(mutation.status,0,mutation.stderr);writeFileSync('evidence/hosted-preview-local-revocation.log',mutation.stdout+mutation.stderr);
 let revoked=await call('/api/preview?session='+records[0].session_id);assert.equal(revoked.status,403);assert.equal((await revoked.json()).error,'derivative_rights_denied');
 let expired=await call('/api/preview?session='+records[1].session_id);assert.equal(expired.status,403);assert.equal((await expired.json()).error,'image_authority_expired');
 const old=await call('/api/sample?sample=sample.one');const oldUpload=await json('/api/upload?sample=sample.one',{method:'POST',type:'application/octet-stream',op:'runtime.old.'+crypto.randomUUID(),body:await old.arrayBuffer()});
 const denied=await call('/api/preview',{method:'POST',type:'application/json',body:JSON.stringify({binding:oldUpload.binding,operation_id:'runtime.oldpreview.'+crypto.randomUUID(),expected_preview_version:0})});assert.equal(denied.status,400);assert.equal((await denied.json()).error,'byte_only_sample_not_decodable');
 await new Promise(resolve=>{child.once('exit',resolve);process.kill(-child.pid,'SIGTERM')});await launch();
 const persisted=await call('/api/preview?session='+records[2].session_id);assert.equal(persisted.status,200);assert.equal(await sha256(new Uint8Array(await persisted.arrayBuffer())),records[2].content_sha256);
 assert.equal((await call('/api/preview?session='+records[0].session_id)).status,403);
 const output={status:'pass',runtime:'official Sites/Vinext built Worker, local Wrangler/workerd, local D1/R2',records,timings,limits:{isolate_memory_documented_bytes:134217728,actual_sites_cpu_allowance:'unknown',measured_cpu:'not available; wall times are not CPU timings',arbitrary_uploads_supported:false,hard_synchronous_timeout:false,hosted_acceptance:false,browser_acceptance:false},checks:['all three valid fixture decodes','local D1 atomic BLOB/evidence/audit path','authenticated no-store PNG reads','same-operation replay','cross-owner 404','anonymous 401','historical byte-only verdict preserved','R2 version unchanged on replay','local D1 permission revocation immediately denies subsequent GET','local D1 expiry immediately denies subsequent GET','Worker restart preserves stored PNG hash and denied permission']};
 writeFileSync('evidence/hosted-preview-runtime.json',JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(output,null,2));
}finally{try{process.kill(-child.pid,'SIGTERM')}catch{}log.end()}
