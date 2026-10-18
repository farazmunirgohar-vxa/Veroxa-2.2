// Explicit prepare and execute phases. Importing this module starts nothing.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,statSync,chmodSync,appendFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {LOCAL_ORIGIN,PROOF_LIMITS,DOMAIN_TABLES,ROUTES} from './team-package-local-constants.mjs';
import {runPackageProofPhase} from './team-package-local-proof.mjs';
const site=fileURLToPath(new URL('../',import.meta.url)),repo=path.resolve(site,'../..');
export const OUTPUT='/workspace/scratch/1ba9f244b995/runtime-evidence/attempt-1';
const digest=value=>createHash('sha256').update(value).digest('hex');
const fileHash=file=>digest(readFileSync(file));
const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const git=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8',timeout:PROOF_LIMITS.command_ms});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
export function childEnvironment(output=OUTPUT){
 const env={};for(const key of ['PATH','LANG','LC_ALL','TZ','TMPDIR','SystemRoot'])if(process.env[key])env[key]=process.env[key];
 return {...env,XDG_CONFIG_HOME:path.join(output,'xdg-config'),SITES_RUNTIME_ROOT:path.join(output,'runtime-tools'),
  CLOUDFLARE_CF_FETCH_ENABLED:'false',WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',WRANGLER_LOG_PATH:path.join(output,'wrangler.log'),
  WRANGLER_REGISTRY_PATH:path.join(output,'registry'),MINIFLARE_REGISTRY_PATH:path.join(output,'miniflare-registry')};
}
export function runtimePlan(output=OUTPUT){
 assert.equal(path.resolve(output),OUTPUT);
 const cli=path.join(site,'node_modules/wrangler/bin/wrangler.js'),config=path.join(output,'wrangler.json'),state=path.join(output,'state');
 return {migration:[cli,'d1','execute','PACKAGE_TEST_DB','--local','--config',config,'--persist-to',state,'--file',path.join(output,'schema.sql')],
  launch:[cli,'dev','--local','--config',config,'--persist-to',state,'--ip','127.0.0.1','--port','8795','--inspector-port','0','--no-bundle']};
}
export async function prepare(){
 assert.equal(git('status','--porcelain'),'','Freeze clean source before prepare.');
 mkdirSync(OUTPUT,{recursive:false});writeFileSync(path.join(OUTPUT,'prepare.started'),new Date().toISOString()+'\n',{flag:'wx'});
 const sourceFiles=git('ls-files').split('\n').map(relative=>({path:relative,sha256:fileHash(path.join(repo,relative))}));
 const journal=JSON.parse(readFileSync(path.join(site,'drizzle/meta/_journal.json')));assert.equal(journal.entries.length,6);
 const migrations=journal.entries.map(entry=>{const relative='drizzle/'+entry.tag+'.sql';return {path:relative,sha256:fileHash(path.join(site,relative))};});
 writeFileSync(path.join(OUTPUT,'schema.sql'),migrations.map(item=>readFileSync(path.join(site,item.path),'utf8')).join('\n'),{flag:'wx'});
 const config=JSON.parse(readFileSync(path.join(site,'ci/team-package-local-wrangler.json'))),expiry=Math.floor(Date.now()/1000)+7200;
 config.vars={FIXTURE_EXPIRES_AT:String(expiry)};save(path.join(OUTPUT,'wrangler.json'),config);
 const {build}=await import('esbuild');
 const compile=await build({absWorkingDir:site,entryPoints:['ci/team-package-local-entry.mjs'],outfile:path.join(OUTPUT,'fixture.mjs'),bundle:true,format:'esm',platform:'browser',target:'es2022',metafile:true,logLevel:'silent'});
 save(path.join(OUTPUT,'compile.metafile.json'),compile.metafile);
 const manifest={schema:'veroxa.team-package-local-preparation/v1',head:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),sourceFiles,migrations,expiry,limits:PROOF_LIMITS,
  artifacts:Object.fromEntries(['schema.sql','wrangler.json','fixture.mjs','compile.metafile.json'].map(name=>[name,{sha256:fileHash(path.join(OUTPUT,name)),bytes:statSync(path.join(OUTPUT,name)).size}])),
  compiler_inputs:Object.keys(compile.metafile.inputs).map(relative=>({path:relative,sha256:fileHash(path.join(site,relative))})),compile_count:1,runtime_started:false,migrations_applied:false};
 save(path.join(OUTPUT,'prepared.json'),manifest);for(const name of [...Object.keys(manifest.artifacts),'prepared.json'])chmodSync(path.join(OUTPUT,name),0o444);
 return {output:OUTPUT,manifest_sha256:fileHash(path.join(OUTPUT,'prepared.json')),head:manifest.head,tree:manifest.tree,artifacts:manifest.artifacts,compile_count:1,runtime_started:false,migrations_applied:false};
}
export function verifyPrepared(expected){
 assert.match(expected,/^[a-f0-9]{64}$/);assert.equal(fileHash(path.join(OUTPUT,'prepared.json')),expected);
 const manifest=JSON.parse(readFileSync(path.join(OUTPUT,'prepared.json')));assert.equal(manifest.schema,'veroxa.team-package-local-preparation/v1');
 assert.deepEqual(manifest.limits,PROOF_LIMITS);assert.equal(manifest.compile_count,1);assert.equal(manifest.migrations.length,6);
 assert.equal(git('status','--porcelain'),'');assert.equal(git('rev-parse','HEAD'),manifest.head);assert.equal(git('rev-parse','HEAD^{tree}'),manifest.tree);
 for(const item of manifest.sourceFiles)assert.equal(fileHash(path.join(repo,item.path)),item.sha256,item.path);
 for(const [name,artifact] of Object.entries(manifest.artifacts))assert.equal(fileHash(path.join(OUTPUT,name)),artifact.sha256,name);
 for(const item of manifest.compiler_inputs)assert.equal(fileHash(path.join(site,item.path)),item.sha256,item.path);
 assert.ok(manifest.expiry>Math.floor(Date.now()/1000)+(PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms)/1000,'Prepared fixture expired or insufficient remaining time.');return manifest;
}
function files(root){return readdirSync(root,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(path.join(root,entry.name)):entry.isFile()?[path.join(root,entry.name)]:[]);}
function domainAudit(){
 const candidates=files(path.join(OUTPUT,'state')).filter(file=>file.endsWith('.sqlite'));let result=null;
 for(const file of candidates){const db=new DatabaseSync(file,{readOnly:true});try{
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='owner_setup_requests'").get())continue;
  assert.equal(result,null,'More than one matching disposable domain database.');
  db.exec('BEGIN');const tables=DOMAIN_TABLES.map(name=>({name,rows:db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()}));db.exec('COMMIT');
  result={sha256:digest(JSON.stringify(tables)),counts:Object.fromEntries(tables.map(table=>[table.name,table.rows.length])),scope:'Named domain rows only; no full database integrity claim.'};
 }finally{db.close();}}
 assert.ok(result,'Disposable domain database not found.');return result;
}
// Parent-process evidence only. Miniflare's installed SIGTERM hook exits128+15;
// Wrangler's bin wrapper propagates that numeric143 as code, with signal===null.
// An observed signal tuple (including null/SIGTERM) is not accepted as that exit.
export function stopLocalWorker(current,{event,kill=(pid,signal)=>process.kill(pid,signal),schedule=setTimeout,cancel=clearTimeout}={}){
 assert.equal(typeof event,'function');
 return new Promise((resolve,reject)=>{
  let ownedSignalSent=false,forced=false,settled=false,timer;
  const finish=(reason,code,signal,accepted=false)=>{
   event({type:settled?'teardown_late_exit':'teardown',reason,forced,owned_sigterm_sent:ownedSignalSent,exit_code:code,signal,accepted});
   if(settled)return;settled=true;cancel(timer);
   if(accepted)resolve({code,signal});else reject(Error('Worker teardown rejected: '+reason+' '+JSON.stringify({code,signal,forced,ownedSignalSent})));
  };
  if(current.exitCode!==null||current.signalCode!==null){finish('already_exited',current.exitCode,current.signalCode);return;}
  current.once('exit',(code,signal)=>{
   const accepted=ownedSignalSent&&!forced&&signal===null&&(code===0||code===143);
   finish(accepted?'owned_sigterm_normal_exit':forced?'forced_cleanup':!ownedSignalSent?'unsolicited_exit':'unexpected_exit_tuple',code,signal,accepted);
  });
  timer=schedule(()=>{
   forced=true;finish('graceful_timeout',current.exitCode,current.signalCode);
   try{kill(-current.pid,'SIGKILL');}catch(error){event({type:'teardown_cleanup_error',error:String(error),forced:true});}
  },PROOF_LIMITS.teardown_ms);
  try{kill(-current.pid,'SIGTERM');ownedSignalSent=true;}
  catch(error){finish('sigterm_delivery_failed',current.exitCode,current.signalCode);event({type:'teardown_signal_error',error:String(error)});}
 });
}
export async function restartAfterTeardown(stop,start){
 await stop();return start();
}
export async function execute(expected){
 const manifest=verifyPrepared(expected),plan=runtimePlan(),started=Date.now(),deadline=started+PROOF_LIMITS.runtime_ms,env=childEnvironment();
 writeFileSync(path.join(OUTPUT,'execute.started'),new Date().toISOString()+'\n',{flag:'wx'});
 let child=null,starts=0,total=0;const events=[],runtimeLog=path.join(OUTPUT,'runtime.log');
 const event=value=>{events.push({at:new Date().toISOString(),...value});appendFileSync(path.join(OUTPUT,'events.jsonl'),JSON.stringify(events.at(-1))+'\n');};
 function remaining(){assert.ok(Date.now()<deadline,'Runtime budget exhausted.');}
 async function stop(){
  if(!child)return;const current=child;child=null;
  await stopLocalWorker(current,{event});
 }
 async function launch(){
  remaining();assert.ok(++starts<=2);assert.equal(fileHash(path.join(OUTPUT,'fixture.mjs')),manifest.artifacts['fixture.mjs'].sha256);
  child=spawn(process.execPath,plan.launch,{cwd:site,env,stdio:['ignore','pipe','pipe'],detached:true});
  const current=child;event({type:'start',number:starts,pid:current.pid,bundle_sha256:fileHash(path.join(OUTPUT,'fixture.mjs'))});
  await new Promise((resolve,reject)=>{let seen='',settled=false;
   const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve();};
   const timer=setTimeout(()=>finish(Error('Worker readiness log deadline.')),PROOF_LIMITS.command_ms);
   const output=chunk=>{appendFileSync(runtimeLog,chunk);seen=(seen+chunk.toString()).slice(-131072);if(seen.includes('Ready on '+LOCAL_ORIGIN)){event({type:'ready',number:starts});finish();}};
   current.stdout.on('data',output);current.stderr.on('data',output);current.once('error',finish);current.once('exit',code=>finish(Error('Worker exited '+code)));});
 }
 async function call(step){
  remaining();assert.ok(++total<=22);const url=new URL(step.route,LOCAL_ORIGIN);assert.equal(url.origin,LOCAL_ORIGIN);assert.ok(ROUTES[url.pathname]);
  const headers={'oai-authenticated-user-id':'ignored-caller-auth','Authorization':'ignored-caller-auth'};
  if(step.method==='POST')Object.assign(headers,{'Origin':LOCAL_ORIGIN,'X-Demo-Intent':'synthetic-demo','Sec-Fetch-Site':'same-origin','Content-Type':step.binary?'application/octet-stream':'application/json'});
  if(step.operation)headers['X-Demo-Operation']=step.operation;
  const row={request_number:total,route:step.route,method:step.method,expected_status:step.expected_status,json:step.json,operation:step.operation};
  try{
   const response=await fetch(url,{method:step.method,headers,body:step.binary??(step.json?JSON.stringify(step.json):undefined),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(PROOF_LIMITS.request_ms)});
   const reader=response.body?.getReader();assert.ok(reader);const chunks=[];let size=0;
   try{for(;;){const value=await reader.read();if(value.done)break;size+=value.value.length;assert.ok(size<=PROOF_LIMITS.response_bytes);chunks.push(value.value);}}
   finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const value of chunks){bytes.set(value,offset);offset+=value.length;}
   const result={status:response.status,headers:Object.fromEntries(response.headers),bytes};
   appendFileSync(path.join(OUTPUT,'requests.jsonl'),JSON.stringify({...row,response:{status:result.status,headers:result.headers,body_base64:Buffer.from(bytes).toString('base64'),sha256:digest(bytes),bytes:size}})+'\n');return result;
  }catch(error){appendFileSync(path.join(OUTPUT,'requests.jsonl'),JSON.stringify({...row,error:String(error),retry:false})+'\n');throw error;}
 }
 try{
  remaining();const migrated=spawnSync(process.execPath,plan.migration,{cwd:site,env,encoding:'utf8',timeout:PROOF_LIMITS.command_ms});
  writeFileSync(path.join(OUTPUT,'migration.log'),(migrated.stdout??'')+(migrated.stderr??''),{flag:'wx'});event({type:'migration',exit_code:migrated.status,signal:migrated.signal,count:1});assert.equal(migrated.status,0,migrated.stderr);
  await launch();const first=await runPackageProofPhase('first',{call,audit:domainAudit});save(path.join(OUTPUT,'first.result.json'),first);
  await restartAfterTeardown(stop,launch);const after=await runPackageProofPhase('after_restart',{call,previous:first,audit:domainAudit});save(path.join(OUTPUT,'after-restart.result.json'),after);
  await stop();assert.equal(total,22);assert.equal(starts,2);
  const lines=readFileSync(runtimeLog,'utf8').split('\n'),observations=lines.filter(line=>line.includes('VXA_LOCAL_PROOF ')).map(line=>JSON.parse(line.slice(line.indexOf('VXA_LOCAL_PROOF ')+'VXA_LOCAL_PROOF '.length)));
  assert.equal(observations.length,22);for(const item of observations.filter(row=>/\/(team|wrong)\//.test(row.route)||row.route==='/owner/team-package'))for(const key of ['d1_mutation_queries','d1_batches','r2_get','r2_put','r2_delete'])assert.equal(item.counts[key],0,item.route+' '+key);
  const result={schema:'veroxa.team-package-local-execution/v1',request_count:total,starts,graceful_restart:true,compile_count:1,migration_count:1,manifest_sha256:expected,
   bundle_sha256:fileHash(path.join(OUTPUT,'fixture.mjs')),elapsed_ms:Date.now()-started,domain:domainAudit(),observations,teardown:'Both Wrangler parent processes exited after SIGTERM; no HTTP liveness request or full OS-process-tree claim.',scope:after.scope};
  save(path.join(OUTPUT,'execution.result.json'),result);return result;
 }catch(error){event({type:'failure',error:String(error),retry:false,total_requests:total,starts});save(path.join(OUTPUT,'execution.failed.json'),{error:String(error),total_requests:total,starts,retry:false});throw error;}
 finally{if(child)await stop();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [mode,arg,...extra]=process.argv.slice(2);assert.equal(extra.length,0);
 if(mode==='prepare'&&!arg)prepare().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
 else if(mode==='execute'&&arg)execute(arg).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
 else throw Error('Usage: node ci/team-package-local-runner.mjs prepare | execute <reviewed-prepared-manifest-sha256>. Execution requires separate controller dispatch.');
}
