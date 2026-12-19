// Explicit prepare and execute phases. Importing this module starts nothing.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {EventEmitter,once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,statSync,lstatSync,realpathSync,chmodSync,appendFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {LOCAL_ORIGIN,PROOF_LIMITS,DOMAIN_TABLES,ROUTES} from './team-package-local-constants.mjs';
import {preparationScope,verifyPreparationScope,isolatedPaths,preparationExpiry,createRuntimeLogFence,createRuntimeClock,boundedDuration} from './team-package-local-isolation.mjs';
const site=fileURLToPath(new URL('../',import.meta.url)),repo=path.resolve(site,'../..');
const digest=value=>createHash('sha256').update(value).digest('hex');
const fileHash=file=>digest(readFileSync(file));
const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const git=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8',timeout:PROOF_LIMITS.command_ms});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const PREPARED_ARTIFACTS=['schema.sql','wrangler.json','modules/fixture.mjs','compile.metafile.json'];
// A boundary observation, not a claim of continuous custody or actor attribution.
// Bigint stat fields stay decimal strings; nanoseconds must never pass through Number.
export function inspectPreparedPermissions(output){
 const root=lstatSync(output,{bigint:true});assert.ok(root.isDirectory()&&!root.isSymbolicLink(),'Prepared output must be a real directory.');
 return Object.fromEntries([['modules','directory',0o555n],...PREPARED_ARTIFACTS.map(name=>[name,'file',0o444n]),['prepared.json','file',0o444n]].map(([name,kind,mode])=>{
  const stat=lstatSync(path.join(output,name),{bigint:true});
  assert.ok(!stat.isSymbolicLink()&&(kind==='directory'?stat.isDirectory():stat.isFile()),'Prepared input type drift: '+name);
  assert.equal(stat.mode&0o7777n,mode,'Prepared input permission drift: '+name);
  return [name,{kind,mode_octal:(stat.mode&0o7777n).toString(8).padStart(4,'0'),
   ...Object.fromEntries(['dev','ino','uid','gid','size','ctimeNs','mtimeNs'].map(key=>[key,stat[key].toString()]))}];
 }));
}
// This test seam only reads inputs. Prepare/verify/execute bind an explicit task scope.
export function readPreparedArtifacts(expected,output){
 assert.match(expected,/^[a-f0-9]{64}$/);inspectPreparedPermissions(output);
 const prepared=path.join(output,'prepared.json');assert.equal(fileHash(prepared),expected,'Prepared manifest changed.');
 const manifest=JSON.parse(readFileSync(prepared));
 assert.deepEqual(Object.keys(manifest.artifacts).sort(),[...PREPARED_ARTIFACTS].sort());
 assert.deepEqual(readdirSync(path.join(output,'modules')),['fixture.mjs']);
 for(const name of PREPARED_ARTIFACTS){const bytes=readFileSync(path.join(output,name));assert.equal(digest(bytes),manifest.artifacts[name].sha256,name);assert.equal(bytes.length,manifest.artifacts[name].bytes,name);}
 return {manifest,permissions:inspectPreparedPermissions(output)};
}
export function atPreparedBoundary(expected,action,output,{deadline,inspect=readPreparedArtifacts}={}){
 assert.equal(typeof action,'function');deadline?.check();const observation=inspect(expected,output);deadline?.check();
 // Keep the observation and operation synchronous with no await or hook between them.
 return action(observation);
}
export function childEnvironment(scope){
 const p=isolatedPaths(scope),output=p.output;
 const env={};for(const key of ['PATH','LANG','LC_ALL','TZ','SystemRoot'])if(process.env[key])env[key]=process.env[key];
 return {...env,TMPDIR:p.tmp,XDG_CONFIG_HOME:p.xdg,SITES_RUNTIME_ROOT:p.tools,
  CLOUDFLARE_CF_FETCH_ENABLED:'false',WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',WRANGLER_LOG_PATH:path.join(output,'wrangler.log'),
  WRANGLER_REGISTRY_PATH:path.join(output,'registry'),MINIFLARE_REGISTRY_PATH:path.join(output,'miniflare-registry')};
}
export function runtimePlan(scope){
 const p=isolatedPaths(scope),cli=path.join(site,'node_modules/wrangler/bin/wrangler.js'),config=p.config,state=p.state;
 return {migration:[cli,'d1','execute','PACKAGE_TEST_DB','--local','--config',config,'--persist-to',state,'--file',p.schema],
  launch:[cli,'dev','--local','--config',config,'--persist-to',state,'--ip','127.0.0.1','--port','8795','--inspector-port','0','--no-bundle']};
}
export async function prepare(configuration){
 const scope=preparationScope(configuration),paths=isolatedPaths(scope),OUTPUT=paths.output;
 assert.equal(git('status','--porcelain'),'','Freeze clean source before prepare.');
 const expiry=preparationExpiry(scope);
 assert.equal(realpathSync(scope.taskRoot),scope.taskRoot,'Preparation task root must not traverse symlinks.');
 mkdirSync(OUTPUT,{recursive:false});mkdirSync(paths.moduleRoot,{recursive:false});mkdirSync(paths.tmp,{recursive:false});writeFileSync(path.join(OUTPUT,'prepare.started'),new Date().toISOString()+'\n',{flag:'wx'});
 const sourceFiles=git('ls-files').split('\n').map(relative=>({path:relative,sha256:fileHash(path.join(repo,relative))}));
 const journal=JSON.parse(readFileSync(path.join(site,'drizzle/meta/_journal.json')));assert.equal(journal.entries.length,6);
 const migrations=journal.entries.map(entry=>{const relative='drizzle/'+entry.tag+'.sql';return {path:relative,sha256:fileHash(path.join(site,relative))};});
 writeFileSync(path.join(OUTPUT,'schema.sql'),migrations.map(item=>readFileSync(path.join(site,item.path),'utf8')).join('\n'),{flag:'wx'});
 const config=JSON.parse(readFileSync(path.join(site,'ci/team-package-local-wrangler.json')));
 assert.equal(config.main,'modules/fixture.mjs');assert.equal(config.base_dir,undefined);
 config.vars={FIXTURE_EXPIRES_AT:String(expiry)};save(path.join(OUTPUT,'wrangler.json'),config);
 const {build}=await import('esbuild');
 const compile=await build({absWorkingDir:site,entryPoints:['ci/team-package-local-entry.mjs'],outfile:paths.bundle,bundle:true,format:'esm',platform:'browser',target:'es2022',metafile:true,logLevel:'silent'});
 save(path.join(OUTPUT,'compile.metafile.json'),compile.metafile);
 const manifest={schema:'veroxa.team-package-local-preparation/v2',preparation_scope:scope,head:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),sourceFiles,migrations,expiry,limits:PROOF_LIMITS,
  artifacts:Object.fromEntries(PREPARED_ARTIFACTS.map(name=>[name,{sha256:fileHash(path.join(OUTPUT,name)),bytes:statSync(path.join(OUTPUT,name)).size}])),
  compiler_inputs:Object.keys(compile.metafile.inputs).map(relative=>({path:relative,sha256:fileHash(path.join(site,relative))})),compile_count:1,runtime_started:false,migrations_applied:false,module_root:paths.moduleRoot,output:OUTPUT};
 save(path.join(OUTPUT,'prepared.json'),manifest);for(const name of [...Object.keys(manifest.artifacts),'prepared.json'])chmodSync(path.join(OUTPUT,name),0o444);chmodSync(paths.moduleRoot,0o555);
 return {output:OUTPUT,manifest_sha256:fileHash(path.join(OUTPUT,'prepared.json')),head:manifest.head,tree:manifest.tree,artifacts:manifest.artifacts,permissions:inspectPreparedPermissions(OUTPUT),compile_count:1,runtime_started:false,migrations_applied:false};
}
export function verifyPrepared(expected,configuration){
 const scope=preparationScope(configuration),paths=isolatedPaths(scope),OUTPUT=paths.output;
 assert.equal(realpathSync(scope.taskRoot),scope.taskRoot,'Preparation task root must not traverse symlinks.');
 const {manifest}=readPreparedArtifacts(expected,OUTPUT);assert.equal(manifest.schema,'veroxa.team-package-local-preparation/v2');verifyPreparationScope(scope,manifest);assert.equal(manifest.module_root,paths.moduleRoot);assert.equal(manifest.output,OUTPUT);
 const config=JSON.parse(readFileSync(paths.config));assert.equal(config.main,'modules/fixture.mjs');assert.equal(config.base_dir,undefined);
 assert.deepEqual(manifest.limits,PROOF_LIMITS);assert.equal(manifest.compile_count,1);assert.equal(manifest.migrations.length,6);
 assert.equal(git('status','--porcelain'),'');assert.equal(git('rev-parse','HEAD'),manifest.head);assert.equal(git('rev-parse','HEAD^{tree}'),manifest.tree);
 for(const item of manifest.sourceFiles)assert.equal(fileHash(path.join(repo,item.path)),item.sha256,item.path);
 for(const item of manifest.compiler_inputs)assert.equal(fileHash(path.join(site,item.path)),item.sha256,item.path);
 assert.ok(manifest.expiry>Math.floor(Date.now()/1000)+(PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms)/1000,'Prepared fixture expired or insufficient remaining time.');readPreparedArtifacts(expected,OUTPUT);return manifest;
}
function files(root){return readdirSync(root,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(path.join(root,entry.name)):entry.isFile()?[path.join(root,entry.name)]:[]);}
function domainAudit(OUTPUT){
 const candidates=files(path.join(OUTPUT,'state')).filter(file=>file.endsWith('.sqlite'));let result=null;
 for(const file of candidates){const db=new DatabaseSync(file,{readOnly:true});try{
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='owner_setup_requests'").get())continue;
  assert.equal(result,null,'More than one matching disposable domain database.');
  db.exec('BEGIN');const tables=DOMAIN_TABLES.map(name=>({name,rows:db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()}));db.exec('COMMIT');
  result={tables,sha256:digest(JSON.stringify(tables)),counts:Object.fromEntries(tables.map(table=>[table.name,table.rows.length])),scope:'Named domain rows only; no full database integrity claim.'};
 }finally{db.close();}}
 assert.ok(result,'Disposable domain database not found.');appendFileSync(path.join(OUTPUT,'domain-snapshots.jsonl'),JSON.stringify({at:new Date().toISOString(),snapshot:result})+'\n');return result;
}
// Parent-process evidence only. Miniflare's installed SIGTERM hook exits128+15;
// Wrangler's bin wrapper propagates that numeric143 as code, with signal===null.
// An observed signal tuple (including null/SIGTERM) is not accepted as that exit.
export function stopLocalWorker(current,{event,kill=(pid,signal)=>process.kill(pid,signal),schedule=setTimeout,cancel=clearTimeout,timeout_ms=PROOF_LIMITS.teardown_ms}={}){
 assert.equal(typeof event,'function');assert.ok(timeout_ms>0&&timeout_ms<=PROOF_LIMITS.teardown_ms);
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
  },timeout_ms);
  try{kill(-current.pid,'SIGTERM');ownedSignalSent=true;}
  catch(error){finish('sigterm_delivery_failed',current.exitCode,current.signalCode);event({type:'teardown_signal_error',error:String(error)});}
 });
}
export async function restartAfterTeardown(stop,start){
 await stop();return start();
}
// The post-load verifier and first-effect callback run synchronously together.
// Injected load/verify functions are an in-process regression seam; execute never
// accepts or forwards caller overrides for them.
export async function afterVerifiedProofLoad(expected,configuration,begin,{loadProof=()=>import('./team-package-local-proof.mjs'),verify=verifyPrepared}={}){
 const scope=preparationScope(configuration);assert.equal(typeof begin,'function');
 verify(expected,scope);const proof=await loadProof();
 verify(expected,scope);return begin(proof,scope);
}
export async function execute(expected,config){
 return afterVerifiedProofLoad(expected,config,(proof,scope)=>executeVerified(expected,scope,proof));
}
async function executeVerified(expected,scope,{runPackageProofPhase}){
 const paths=isolatedPaths(scope),OUTPUT=paths.output,plan=runtimePlan(scope),started=Date.now(),env=childEnvironment(scope);
 writeFileSync(path.join(OUTPUT,'execute.started'),new Date().toISOString()+'\n',{flag:'wx'});
 let child=null,ownedChild=null,stopping=null,teardownFault=null,main,reserve,overall,starts=0,total=0,fault=null,activeRequest=null,reserveExpiredHandled=false;const events=[],observations=[],fences=[],proofEvents=new EventEmitter();
 const event=value=>{events.push({at:new Date().toISOString(),...value});appendFileSync(path.join(OUTPUT,'events.jsonl'),JSON.stringify(events.at(-1))+'\n');};
 function beginReserve(){return runtimeClock.enterReserve();}
 function reserveExpired(error){
  if(reserveExpiredHandled)return;reserveExpiredHandled=true;
  if(!fault)fault=error;event({type:'reserve_exhausted',error:String(error)});activeRequest?.abort(error);
  if(ownedChild&&ownedChild.exitCode===null&&ownedChild.signalCode===null){try{process.kill(-ownedChild.pid,'SIGKILL');event({type:'reserve_owned_forced_cleanup',pid:ownedChild.pid});}catch(error){event({type:'reserve_cleanup_error',error:String(error)});}}
 }
 function fail(error){if(!fault){fault=error;event({type:'runtime_fault',error:String(error)});activeRequest?.abort(error);beginReserve();
   if(child)void stop().catch(error=>{teardownFault=error;event({type:'owned_teardown_failure',error:String(error)});});}}
 function remaining(){if(fault)throw fault;assert.equal(reserve,undefined,'Main application phase already closed.');main.check();}
 const runtimeClock=createRuntimeClock({started,onMainExpire:fail,onReserveExpire:reserveExpired,onReserveBegin:value=>{reserve=value;event({type:'reserve_begin',deadline:reserve.deadline});}});main=runtimeClock.main;overall=runtimeClock.overall;
 async function stop({withinMain=false}={}){
  if(stopping)return stopping;if(!child)return;const current=child;
  const timeout=boundedDuration(PROOF_LIMITS.teardown_ms,[withinMain?main.deadline:beginReserve().deadline,overall.deadline]);child=null;
  stopping=(async()=>{let timer;const closed=new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('Worker stdio close deadline.')),timeout);
   current.once('close',(code,signal)=>{clearTimeout(timer);event({type:'teardown_streams_closed',exit_code:code,signal});ownedChild=null;resolve();});
  });
  const stopped=await Promise.allSettled([stopLocalWorker(current,{event,timeout_ms:timeout}),closed]);clearTimeout(timer);
  for(const result of stopped)if(result.status==='rejected')throw result.reason;
  if(withinMain)remaining();else beginReserve().check();
  })();try{return await stopping;}finally{stopping=null;}
 }
 async function launch(){
  remaining();assert.ok(++starts<=2);let startupTimeout;
  child=atPreparedBoundary(expected,observation=>{event({type:'prepared_boundary',operation:'launch',number:starts,manifest_sha256:expected,permissions:observation.permissions});remaining();startupTimeout=main.duration(PROOF_LIMITS.command_ms);return spawn(process.execPath,plan.launch,{cwd:OUTPUT,env,stdio:['ignore','pipe','pipe'],detached:true});},OUTPUT,{deadline:main});
  const current=child;ownedChild=current;event({type:'start',number:starts,pid:current.pid,bundle_sha256:fileHash(paths.bundle),actual_worker_initialization_count:'UNKNOWN'});
  await new Promise((resolve,reject)=>{let settled=false;
   const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);main.signal.removeEventListener('abort',abort);if(error)reject(error);else resolve();};
   const timer=setTimeout(()=>{const error=Error('Worker readiness log deadline.');fail(error);finish(error);},startupTimeout);
   const abort=()=>finish(main.signal.reason);main.signal.addEventListener('abort',abort,{once:true});
   const fence=createRuntimeLogFence({onReady:()=>{event({type:'ready',number:starts,marker:'Ready on '+LOCAL_ORIGIN});finish();},
    onFailure:error=>{fail(error);finish(error);},onObservation:row=>{observations.push(row);appendFileSync(path.join(OUTPUT,'observations.jsonl'),JSON.stringify(row)+'\n');proofEvents.emit('proof');}});fences.push(fence);
   const output=chunk=>{appendFileSync(paths.runtimeLog,chunk);fence.push(chunk);};
   current.stdout.on('data',output);current.stderr.on('data',output);current.once('error',error=>{fail(error);finish(error);});
   current.once('exit',(code,signal)=>{fence.flush();finish(Error('Worker exited '+JSON.stringify({code,signal})));if(child===current)fail(Error('Unsolicited Worker parent exit '+JSON.stringify({code,signal})));});});
  remaining();
 }
 async function call(step){
  remaining();assert.ok(++total<=22);const url=new URL(step.route,LOCAL_ORIGIN);assert.equal(url.origin,LOCAL_ORIGIN);assert.ok(ROUTES[url.pathname]);
  const headers={'oai-authenticated-user-id':'ignored-caller-auth','Authorization':'ignored-caller-auth'};
  if(step.method==='POST')Object.assign(headers,{'Origin':LOCAL_ORIGIN,'X-Demo-Intent':'synthetic-demo','Sec-Fetch-Site':'same-origin','Content-Type':step.binary?'application/octet-stream':'application/json'});
  if(step.operation)headers['X-Demo-Operation']=step.operation;
  const body=step.binary??(step.json?JSON.stringify(step.json):undefined),bodyBytes=body===undefined?new Uint8Array():typeof body==='string'?Buffer.from(body):body;
  const row={request_number:total,route:step.route,method:step.method,expected_status:step.expected_status,json:step.json,operation:step.operation,
   request:{url:url.href,headers,body_base64:Buffer.from(bodyBytes).toString('base64'),sha256:digest(bodyBytes),bytes:bodyBytes.length}};
  appendFileSync(path.join(OUTPUT,'requests.started.jsonl'),JSON.stringify(row)+'\n');
  activeRequest=new AbortController();const requestTimeout=boundedDuration(PROOF_LIMITS.request_ms,[main.deadline,step.phase_deadline]);
  const requestSignal=AbortSignal.any([AbortSignal.timeout(requestTimeout),activeRequest.signal,main.signal,step.phase_signal]);
  try{
   remaining();const response=await fetch(url,{method:step.method,headers,body,redirect:'error',cache:'no-store',signal:requestSignal});remaining();
   const reader=response.body?.getReader();assert.ok(reader);const chunks=[];let size=0;
   try{for(;;){remaining();const value=await reader.read();remaining();if(value.done)break;size+=value.value.length;assert.ok(size<=PROOF_LIMITS.response_bytes);chunks.push(value.value);}}
   finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const value of chunks){bytes.set(value,offset);offset+=value.length;}
   const result={status:response.status,headers:Object.fromEntries(response.headers),bytes};
   appendFileSync(path.join(OUTPUT,'requests.jsonl'),JSON.stringify({...row,response:{status:result.status,headers:result.headers,body_base64:Buffer.from(bytes).toString('base64'),sha256:digest(bytes),bytes:size}})+'\n');
   remaining();requestSignal.throwIfAborted();if(observations.length<total)await once(proofEvents,'proof',{signal:requestSignal});
   remaining();requestSignal.throwIfAborted();assert.equal(observations.length,total,'Missing or extra per-request observation; no further requests.');
   const observed=observations.at(-1);assert.equal(observed.route,url.pathname);assert.equal(observed.method,step.method);assert.equal(observed.status,response.status);
   if(/\/(team|wrong)\//.test(observed.route)||observed.route==='/owner/team-package')for(const key of ['d1_mutation_queries','d1_batches','r2_get','r2_put','r2_delete'])assert.equal(observed.counts?.[key],0,observed.route+' '+key);
   return result;
  }catch(error){appendFileSync(path.join(OUTPUT,'requests.jsonl'),JSON.stringify({...row,error:String(error),retry:false})+'\n');throw error;}
  finally{activeRequest=null;}
 }
 try{
  remaining();const migrated=atPreparedBoundary(expected,observation=>{event({type:'prepared_boundary',operation:'migration',manifest_sha256:expected,permissions:observation.permissions});remaining();return spawnSync(process.execPath,plan.migration,{cwd:OUTPUT,env,encoding:'utf8',timeout:main.duration(PROOF_LIMITS.command_ms)});},OUTPUT,{deadline:main});
  writeFileSync(path.join(OUTPUT,'migration.log'),(migrated.stdout??'')+(migrated.stderr??''),{flag:'wx'});event({type:'migration',exit_code:migrated.status,signal:migrated.signal,error:migrated.error?String(migrated.error):null,count:1});remaining();assert.equal(migrated.error,undefined);assert.equal(migrated.signal,null);assert.equal(migrated.status,0,migrated.stderr);
  await launch();remaining();const first=await runPackageProofPhase('first',{call,audit:()=>domainAudit(OUTPUT),onDeadline:fail});save(path.join(OUTPUT,'first.result.json'),first);remaining();
  await restartAfterTeardown(()=>stop({withinMain:true}),launch);remaining();const after=await runPackageProofPhase('after_restart',{call,previous:first,audit:()=>domainAudit(OUTPUT),onDeadline:fail});save(path.join(OUTPUT,'after-restart.result.json'),after);remaining();
  beginReserve();await stop();reserve.check();if(fault)throw fault;assert.equal(total,22);assert.equal(starts,2);assert.equal(observations.length,22);for(const fence of fences){fence.flush();fence.check();}
  reserve.check();const domain=domainAudit(OUTPUT);reserve.check();if(fault)throw fault;
  const result={schema:'veroxa.team-package-local-execution/v1',request_count:total,explicit_parent_starts:starts,actual_worker_initialization_count:'UNKNOWN',graceful_restart:true,compile_count:1,migration_count:1,manifest_sha256:expected,
   bundle_sha256:fileHash(paths.bundle),elapsed_ms:Date.now()-started,domain,observations,internal_start_log_counts:fences.map(fence=>fence.internalStartLogCount),
   teardown:'Both Wrangler parent processes exited after owned SIGTERM; no HTTP liveness request or full OS-process-tree claim.',scope:after.scope};
  reserve.check();save(path.join(OUTPUT,'execution.result.json'),result);reserve.check();return result;
 }catch(error){fail(error);event({type:'failure',error:String(error),retry:false,total_requests:total,explicit_parent_starts:starts});save(path.join(OUTPUT,'execution.failed.json'),{error:String(error),total_requests:total,explicit_parent_starts:starts,actual_worker_initialization_count:'UNKNOWN',retry:false});throw error;}
 finally{
  try{if(child||stopping)await stop();for(const fence of fences)fence.flush();beginReserve().check();if(teardownFault)throw teardownFault;if(fault)throw fault;}
  finally{runtimeClock.close();}
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [mode,configFile,arg,...extra]=process.argv.slice(2);assert.equal(extra.length,0);
 assert.ok(configFile,'Explicit task configuration file is required.');
 const stat=lstatSync(configFile);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=4096,'Task configuration must be a bounded regular file.');
 const scope=preparationScope(JSON.parse(readFileSync(configFile,'utf8')));
 if(mode==='prepare'&&!arg)prepare(scope).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
 else if(mode==='execute'&&arg)execute(arg,scope).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
 else throw Error('Usage: node ci/team-package-local-runner.mjs prepare task-config.json | execute task-config.json reviewed-prepared-manifest-sha256. Execution requires separate controller dispatch.');
}
