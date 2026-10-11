// PROPOSAL ONLY. Do not execute before exact independent review and parent runtime admission.
// Separate orchestration file; never part of the frozen application or its production build.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {inspect} from 'node:util';

const BASE='[LOCAL_WORKSPACE]';
const TASK=BASE+'/team-canonical-request-readback-20261011T2137Z';
const PROPOSAL=BASE+'/cross-role-local-proof-proposal-r2-20261011';
const ROOT=TASK+'/candidate', SITE=ROOT+'/sites/private-technical-demo', EVIDENCE=TASK+'/evidence';
const OUT=BASE+'/cross-role-local-proof-20261011-952fd75';
const STATE=OUT+'/state', HTTP=OUT+'/http';
const CONFIG=SITE+'/ci/owner-local-runtime.wrangler.json';
const ENTRY=SITE+'/ci/owner-local-runtime-entry.mjs';
const TEAM_ENTRY=PROPOSAL+'/team-local-entry.mjs';
const TEAM_CLIENT=PROPOSAL+'/proposed-team-client.mjs';
const SQL=PROPOSAL+'/final-audit.sql';
const AUDIT_STATE=OUT+'/state-byte-copy';
const CLIENT=SITE+'/ci/owner-local-runtime-proof.mjs';
const CLI=SITE+'/node_modules/wrangler/wrangler-dist/cli.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=p=>fs.readFileSync(p);
const json=p=>JSON.parse(read(p));
const put=(name,data)=>fs.writeFileSync(OUT+'/'+name,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const MIGRATIONS=[
 ['0000_many_mentor.sql','ebe35fa8bb171e2a7299f520974deb8cd7e6c86e8f668095946ae2bfe39304ac'],
 ['0001_immutable_records.sql','bd317b68bf7dc4b35ec770e9bd59c4f749ca8aa356a55b008771727b8e18f782'],
 ['0002_synthetic_image_previews.sql','ad5d89021c67c1dc1c92128c0a368da3fb8ea564f36a24d100a42a13c464149a'],
 ['0003_immutable_image_evidence.sql','2e7048405c6a27337d3d82f74073090050463352b66c10d11d43b72728b349e2'],
 ['0004_synthetic_owner_requests.sql','51f7809f5640c3bff086feb3ff04d7a5ec4613f102f1dd26da0878440aba2a29'],
];
// A fresh directory is mandatory. Its existence prevents another attempt.
fs.mkdirSync(OUT); fs.mkdirSync(STATE); fs.mkdirSync(HTTP); fs.mkdirSync(OUT+'/logs');
process.chdir(SITE);
process.env.WRANGLER_SEND_METRICS='false';
process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
process.env.WRANGLER_LOG_PATH=OUT+'/logs';
process.env.CI='true';
put('started.json',{dispatch:'cross-role-local-proof-20261011-952fd75',at:new Date().toISOString(),pid:process.pid,proc_stat:fs.readFileSync('/proc/self/stat','utf8'),source_commit:'952fd7505c6fe4e8121ece0fd16b08bef4f118c4',source_tree:'222571e12bbf0c68d75e27fbd23dcad2d338d292'});
// BEGIN ISOLATABLE SUPERVISOR LIFETIME
let fatal, activeChild, activeDev, timer, starts=0, stageChecksComplete=false;
const abort=new AbortController();
function failureText(value){
 try{return inspect(value,{depth:null,showHidden:true,customInspect:false,getters:false,maxArrayLength:null,maxStringLength:null});}
 catch{return '[Failure observation could not be inspected; fatal remains latched.]';}
}
function persistFailure(e,details,first){
 const row={at:new Date().toISOString(),first,overrides_any_stage_pass:true,error:failureText(e),details:failureText(details)};
 try{
  // Synchronous evidence precedes cancellation; a caught/late event cannot erase it.
  fs.appendFileSync(OUT+'/fatal-events.jsonl',JSON.stringify(row)+'\n');
  if(first)put('fatal.json',row);
 }catch(writeError){
  process.exitCode=1;
  try{fs.writeSync(2,'FATAL evidence write failed: '+failureText(writeError)+'; original: '+JSON.stringify(row)+'\n');}catch{}
 }
}
function fail(e,details={}){
 // This latch remains active after teardown and after provisional stage-pass output.
 process.exitCode=1;
 const first=!fatal;
 if(first)fatal=e instanceof Error?e:new Error('Non-Error fatal event; see exact observation.');
 persistFailure(e,details,first);
 if(first){
  abort.abort(fatal);
  try{activeChild?.kill('SIGTERM');}catch(killError){persistFailure(killError,{route:'active-client-termination'},false);}
 }
}
function observeControllerErrors(dev,label){
 const vendorDispatch=dev.dispatch;
 assert.equal(typeof vendorDispatch,'function','Pinned ControllerBus dispatch is required.');
 // Public typed controller bus, before DevEnv filters logged-only errors.
 // Retain the vendor receiver, original event, return value and thrown behavior.
 dev.dispatch=function(event){
  if(event?.type==='error')fail(new Error('Wrangler controller error'),{stage:label,route:'controller-dispatch',event});
  try{return Reflect.apply(vendorDispatch,this,[event]);}
  catch(error){fail(error,{stage:label,route:'controller-dispatch-throw',event});throw error;}
 };
}
function observeReload(event,label,state,resolveReload){
 if(++state.count!==1){fail(new Error('Unexpected additional reload; stop.'),{stage:label,route:'reloadComplete',event,reloads:state.count});return;}
 resolveReload(event);
}
process.on('SIGTERM',()=>fail(new Error('External termination; no retry.')));
process.on('SIGINT',()=>fail(new Error('External interruption; no retry.')));
// Observe without replacing Node's default uncaught-exception/rejection termination.
process.on('uncaughtExceptionMonitor',(error,origin)=>fail(error,{route:'uncaughtExceptionMonitor',origin}));
process.on('beforeExit',()=>{if(fatal)process.exitCode=1;});
process.once('exit',code=>{
 if(fatal||!stageChecksComplete||activeDev||code!==0||(process.exitCode??0)!==0){
  if(!fatal)fail(new Error('Supervisor lifetime ended without clean completed stages.'),{route:'exit',code,stageChecksComplete,active_dev:Boolean(activeDev)});
  process.exitCode=1;
 }
 try{put('process-lifetime.json',{at:new Date().toISOString(),status:fatal?'FAIL':'CLEAN_EXIT_PENDING_LAUNCHER_REVIEW',fatal:Boolean(fatal),stage_checks_complete:stageChecksComplete,active_dev:Boolean(activeDev),observed_exit_code:code,required_exit_code:process.exitCode??0,stage_pass_is_not_terminal_acceptance:true});}
 catch(error){process.exitCode=1;try{fs.writeSync(2,'FATAL lifetime receipt write failed: '+failureText(error)+'\n');}catch{}}
});
// END ISOLATABLE SUPERVISOR LIFETIME
function bounded(p,ms,label,observeAbort=true){
 return new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(new Error(label+' timeout')),ms);
  const onAbort=()=>reject(abort.signal.reason);
  if(observeAbort)abort.signal.addEventListener('abort',onAbort,{once:true});
  Promise.resolve(p).then(resolve,reject).finally(()=>{clearTimeout(t);abort.signal.removeEventListener('abort',onAbort);});
  if(observeAbort&&abort.signal.aborted)onAbort();
 });
}
function verifySource(){
 assert.equal(sha(read(EVIDENCE+'/complete-source-manifest.json')),'59823dc72ce16ab121d7384a952f7b919568a03d20100c1f7dc5ec14f9b6a7a4');
 const manifest=json(EVIDENCE+'/complete-source-manifest.json');assert.equal(manifest.length,252);
 for(const f of manifest){const file=ROOT+'/'+f.path;assert.ok(fs.lstatSync(file).isFile());assert.equal(fs.realpathSync(file),file);assert.equal(sha(read(file)),f.sha256,f.path);assert.equal(read(file).length,f.bytes);assert.equal(fs.statSync(file).mode&0o111,f.mode==='100755'?0o111:0);}
 assert.equal(sha(read(EVIDENCE+'/frozen-source-identity.json')),'002ecc2b78796f7bd137228716ea1c99e80de5aa8aa596f465918d8d36e5c61e');
 const identity=json(EVIDENCE+'/frozen-source-identity.json');
 assert.equal(identity.local_commit,'952fd7505c6fe4e8121ece0fd16b08bef4f118c4');assert.equal(identity.tree,'222571e12bbf0c68d75e27fbd23dcad2d338d292');
 assert.equal(sha(read(EVIDENCE+'/source-build-receipt.json')),'b0d368cccd648377e69c4e702a151ab8adc32c2bb25f56bf0390b882081fe7e0');
 const build=json(EVIDENCE+'/source-build-receipt.json').build;assert.equal(build.length,73);
 for(const f of build){const file=SITE+'/'+f.path;assert.ok(fs.lstatSync(file).isFile());assert.equal(sha(read(file)),f.sha256,f.path);assert.equal(read(file).length,f.bytes);assert.equal(Boolean(fs.statSync(file).mode&0o111),f.executable);}
 assert.equal(sha(read(EVIDENCE+'/official-build.tar.gz')),'636059f06d9cc2ed0878de31860b2ab327dbb1d83e283695855deb56a331f4a7');
 for(const [f,h] of MIGRATIONS)assert.equal(sha(read(SITE+'/drizzle/'+f)),h,f);
 assert.equal(sha(read(CONFIG)),'5568c2a9b51dcd12d3561255464cc0950e54d4b27d931d543c73b7f76cf3f48f');
 for(const dir of [SITE,SITE+'/ci',PROPOSAL])assert.deepEqual(fs.readdirSync(dir).filter(n=>/^\.env(?:\.|$)|^\.dev\.vars(?:\.|$)/.test(n)),[],'Unexpected environment file; stop without reading it.');
 const proposal=json(PROPOSAL+'/proposal-files.json');
 for(const f of proposal.files)assert.equal(sha(read(PROPOSAL+'/'+f.path)),f.sha256,f.path);
 const binding=json(PROPOSAL+'/source-publication-binding.json');
 assert.equal(binding.status,'VERIFIED_PRIVATE_PRESERVATION');assert.equal(binding.source_tree,identity.tree);
 assert.equal(binding.local_source_commit,identity.local_commit);assert.match(binding.remote_head,/^[0-9a-f]{40}$/);
 assert.equal(binding.remote_parent,'3b1480e2aa15db1a9c3b4f2250e01f5f8b62d406');
 assert.equal(sha(read(binding.receipt_path)),binding.receipt_sha256);
 assert.equal(sha(read(binding.result_path)),binding.result_sha256);
 const remote=json(binding.receipt_path),preserved=json(binding.result_path);
 assert.equal(remote.result,'PASS');assert.equal(remote.head,binding.remote_head);assert.equal(remote.tree,identity.tree);assert.equal(remote.sole_parent,binding.remote_parent);
 assert.equal(remote.all_source_bytes_verified,true);assert.equal(remote.all_remote_tree_paths_modes_blob_ids_and_sizes_match,true);
 assert.deepEqual(remote.files.map(({verification_method,...file})=>file),manifest);
 assert.equal(preserved.result,'PASS_SOURCE_PRESERVATION_ONLY');assert.equal(preserved.private_open_draft_unmerged,true);assert.equal(preserved.head,binding.remote_head);assert.equal(preserved.tree,identity.tree);assert.equal(preserved.sole_parent,binding.remote_parent);
 assert.equal(preserved.remote_source_readback_sha256,binding.receipt_sha256);
}
async function command(label,args,ms){
 assert.ok(!fatal);const begin=Date.now();
 const stdout=fs.openSync(OUT+'/'+label+'.stdout','wx'),stderr=fs.openSync(OUT+'/'+label+'.stderr','wx');
 const child=activeChild=spawn(process.execPath,args,{cwd:SITE,env:process.env,stdio:['ignore',stdout,stderr]});
 put(label+'.command.json',{executable:process.execPath,args,cwd:SITE,pid:child.pid,deadline_ms:ms});
 try {
  const result=await bounded(new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));}),ms,label);
  put(label+'.exit.json',{...result,elapsed_ms:Date.now()-begin});
  assert.equal(result.code,0,label+' failed'); assert.equal(result.signal,null);
 }catch(e){child.kill('SIGTERM');setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');},5000).unref();throw e;}
 finally{activeChild=undefined;fs.closeSync(stdout);fs.closeSync(stderr);}
}
function d1Args(file,state=STATE){return [CLI,'d1','execute','OWNER_TEST_DB','--config',CONFIG,'--local','--persist-to',state,'--file',file,'--json'];}
function regularFiles(dir){
 return fs.readdirSync(dir).sort().map(name=>{const file=path.join(dir,name);assert.ok(fs.lstatSync(file).isFile(),'Unexpected nested/symlink artifact');const bytes=read(file);return {name,bytes,sha256:sha(bytes)};});
}
function equalFiles(dir,files){assert.deepEqual(regularFiles(dir).map(({name,sha256})=>({name,sha256})),files.map(({name,sha256})=>({name,sha256})));}
// Pure path resolution for review tests; no file reads or runtime imports.
function resolveMapPath(raw, site, dir){
 assert.equal(typeof raw,'string');assert.ok(raw.length>0);
 assert.ok(path.isAbsolute(site)&&path.isAbsolute(dir),'Map base and artifact directory must be absolute');
 const resolved=path.resolve(site,raw);
 assert.equal(path.dirname(resolved),dir,'Map metadata escaped the exact artifact directory');
 return resolved;
}
function capture(event,label,role,previous){
 const b=event.bundle;
 put(label+'.bundle.json',{id:b.id,path:b.path,type:b.type,entry:b.entry,sourceMapPath:b.sourceMapPath??null,sourceMapMetadata:b.sourceMapMetadata??null,dependencies:b.dependencies,modules:b.modules.map(m=>({name:m.name,type:m.type,filePath:m.filePath??null,content_base64:Buffer.from(m.content).toString('base64')}))});
 assert.equal(b.id,0);assert.equal(b.type,'esm');assert.equal(b.modules.length,0,'Unexpected modules: preserved; stop before HTTP for separate review.');
 const dir=path.dirname(b.path);
 assert.equal(path.dirname(dir),SITE+'/.wrangler/tmp');assert.match(path.basename(dir),/^dev-[A-Za-z0-9_-]+$/);
 assert.equal(fs.realpathSync(b.path),b.path);assert.equal(read(b.path).toString(),b.entrypointSource);
 const files=regularFiles(dir), runtimeSource=b.entrypointSource+'\n//# sourceURL='+pathToFileURL(b.path);
 fs.mkdirSync(OUT+'/'+label+'.artifact');for(const f of files)fs.writeFileSync(OUT+'/'+label+'.artifact/'+f.name,f.bytes,{flag:'wx'});
 const discoveryExports=[...b.entry.exports].sort();
 assert.equal(new Set(discoveryExports).size,discoveryExports.length);
 const expectedOriginalExports=['default'];
 const expectedDiscoveryExports=previous?[...expectedOriginalExports,'__INTERNAL_WRANGLER_MIDDLEWARE__'].sort():expectedOriginalExports;
 assert.deepEqual(discoveryExports,expectedDiscoveryExports,'Unexpected entry discovery export metadata');
 put(label+'.discovery-exports.json',{exports:discoveryExports,stage:previous?'compiled middleware bundle':'original fixture',expected_vendor_added_export:previous?'__INTERNAL_WRANGLER_MIDDLEWARE__':null});
 const identity={path:b.path,type:b.type,modules:[],runtime_source_sha256:sha(runtimeSource),files:files.map(({name,sha256})=>({name,sha256}))};
 put(label+'.identity.json',identity);
 if(previous){assert.deepEqual(identity,previous.identity);assert.equal(b.sourceMapPath,undefined);
  assert.deepEqual(discoveryExports.filter(name=>name!=='__INTERNAL_WRANGLER_MIDDLEWARE__'),previous.discoveryExports);}
 else {
  assert.equal(process.cwd(),SITE,'Unexpected cwd for relative source-map metadata');
  const mapPath=resolveMapPath(b.sourceMapPath,SITE,dir);
  assert.equal(fs.realpathSync(mapPath),mapPath,'Source map path must not traverse a symlink');
  assert.ok(files.some(file=>path.join(dir,file.name)===mapPath),'Source map must be a captured regular artifact');
  put(label+'.source-map-path.json',{raw:b.sourceMapPath,base:SITE,resolved:mapPath,artifact_directory:dir,sha256:sha(read(mapPath))});
  const map=json(mapPath);
  const common=['ci/owner-local-fixture-constants.mjs','worker/index.js','worker/owner-requests.mjs',
   'worker/owner-request-contract.mjs','worker/onboarding-draft.mjs','worker/team-request-contract.mjs',
   'worker/team-request-surface.mjs','worker/team-request-page.mjs','worker/owner-request-surface.mjs',
   'worker/owner-request-handler.mjs','worker/incoming-body.mjs','worker/onboarding-page.mjs','worker/owner-request-client.mjs'];
  const required=[...common.map(f=>SITE+'/'+f),...(role==='owner'?[ENTRY]:[TEAM_ENTRY,PROPOSAL+'/team-fixture-constants.mjs'])];
  assert.equal(map.sourceRoot,dir,'Map sourceRoot must be the captured original artifact directory');
  assert.equal(map.sources.length,map.sourcesContent.length);
  const mappings=required.map(file=>{const matches=map.sources.map((raw,i)=>({raw,i,resolved:path.resolve(map.sourceRoot,raw)})).filter(r=>r.resolved===file);assert.equal(matches.length,1,'Missing/duplicate exact source-map path: '+file);const row=matches[0];assert.equal(map.sourcesContent[row.i],read(file).toString(),'Source-map bytes differ: '+file);return {path:file,raw:row.raw,sha256:sha(read(file))};});
  put(label+'.compiled-inputs.json',{role,mappings,source_map_sha256:sha(read(mapPath)),official_application_build_exercised:false});
 }
 return {identity,discoveryExports,dir,files,path:b.path};
}
async function start(label,role,previous){
 assert.ok(!fatal,'Fatal state forbids another start');assert.ok(++starts<=3);assert.ok(['owner','team'].includes(role));assert.ok(!previous||role==='owner');const dev=activeDev=new DevEnv();const reloadState={count:0};let resolveReload;
 observeControllerErrors(dev,label);
 const reload=new Promise(resolve=>{resolveReload=resolve;});
 dev.on('error',event=>fail(new Error('Wrangler external error'),{stage:label,route:'DevEnv-error',event}));
 dev.on('reloadComplete',event=>observeReload(event,label,reloadState,resolveReload));
 const options={config:CONFIG,entrypoint:previous?.path??(role==='owner'?ENTRY:TEAM_ENTRY),envFiles:[],sendMetrics:false,
  build:previous?{bundle:false,processEntrypoint:false,moduleRoot:previous.dir,additionalModules:[],findAdditionalModules:false}:{bundle:true},
  dev:{remote:false,inspector:false,persist:STATE,server:{hostname:'127.0.0.1',port:8792,secure:false},
   auth:()=>{throw new Error('Credential access is outside admission.');},liveReload:false,testScheduled:false,enableContainers:false,generateTypes:false,tunnel:{enabled:false},logLevel:'info'}};
 put(label+'.options.json',{...options,dev:{...options.dev,auth:'throws without accessing credentials'}});
 const [worker,event]=await bounded((async()=>{assert.ok(!fatal,'Fatal state forbids startWorker');const w=await dev.startWorker(options);const [,e]=await Promise.all([w.ready,reload]);return [w,e];})(),30000,label+' readiness');
 assert.equal((await worker.url).href,'http://127.0.0.1:8792/');assert.equal(await worker.inspectorUrl,undefined);
 const c=worker.config;
 assert.equal(c.projectRoot,SITE);assert.equal(c.entrypoint,previous?.path??(role==='owner'?ENTRY:TEAM_ENTRY));
 assert.equal(c.dev.remote,false);assert.equal(c.dev.inspector,false);assert.equal(c.dev.persist,STATE);
 assert.deepEqual(Object.keys(c.bindings),['OWNER_TEST_DB']);assert.equal(c.bindings.OWNER_TEST_DB.type,'d1');
 assert.equal(c.bindings.OWNER_TEST_DB.database_id,'00000000-0000-4000-8000-000000000000');assert.equal(c.bindings.OWNER_TEST_DB.remote,false);
 if(previous){assert.equal(c.build.bundle,false);assert.equal(c.build.processEntrypoint,false);assert.equal(c.entrypoint,previous.path);}
 put(label+'.ready.json',{at:new Date().toISOString(),url:(await worker.url).href,inspector:false,bindings:c.bindings,build:c.build,entrypoint:c.entrypoint,projectRoot:c.projectRoot});
 return capture(event,label,role,previous);
}
async function stop(label){
 const dev=activeDev;assert.ok(dev);await bounded(dev.teardown(),10000,label+' teardown',false);activeDev=undefined;
 put(label+'.teardown.json',{at:new Date().toISOString(),resolved:true});
}
let DevEnv;
try {
 verifySource();
 assert.equal(sha(read(CLI)),'fc1aa72afc91906759a3555e76e6dae1b13504f71dec6d3bbfa0fe24c351ebd7');
 assert.equal(sha(read(EVIDENCE+'/dependency-manifest.json')),'3308e39959438d2c7d237265b1cc428091946c70f534a1e4817154d2c7408851');
 const dependencies=json(EVIDENCE+'/dependency-manifest.json');assert.equal(dependencies.length,52390);
 for(const f of dependencies){const p=SITE+'/node_modules/'+f.path;if(f.type==='link')assert.equal(fs.readlinkSync(p),f.target);else {assert.ok(fs.lstatSync(p).isFile());assert.equal(sha(read(p)),f.sha256,f.path);assert.equal(read(p).length,f.bytes);assert.equal(fs.statSync(p).mode&0o777,f.mode);}}
 put('preflight.json',{source_files:252,official_build_files:73,dependency_entries:52390,verified:true});
 for(const [file] of MIGRATIONS)await command('migration-'+file,d1Args(SITE+'/drizzle/'+file),30000);
 ({unstable_DevEnv:DevEnv}=createRequire(import.meta.url)(CLI));assert.equal(typeof DevEnv,'function');
 const httpStarted=Date.now();timer=setTimeout(()=>fail(new Error('Seven-minute HTTP lifecycle limit exceeded.')),420000);
 const first=await start('owner-start1','owner');
 await command('owner-first-client',[CLIENT,'first',HTTP],120000);equalFiles(first.dir,first.files);verifySource();
 await stop('owner-start1');assert.ok(!fatal,'Owner teardown error forbids Team start');
 const team=await start('team-start2','team');
 await command('team-client',[TEAM_CLIENT,HTTP],60000);equalFiles(team.dir,team.files);verifySource();
 await stop('team-start2');assert.ok(!fatal,'Team teardown error forbids Owner restart');
 // Restore only Owner's exact captured original path after both prior instances stopped.
 // Wrangler's appended sourceURL depends on this unchanged absolute path.
 if(!fs.existsSync(first.dir)){fs.mkdirSync(first.dir);for(const f of first.files)fs.writeFileSync(path.join(first.dir,f.name),f.bytes,{flag:'wx'});}
 equalFiles(first.dir,first.files);
 const second=await start('owner-restart3','owner',first);
 await command('owner-after-restart-client',[CLIENT,'after_restart',HTTP],120000);equalFiles(second.dir,first.files);verifySource();
 await stop('owner-restart3');clearTimeout(timer);assert.ok(Date.now()-httpStarted<=420000);assert.ok(!fatal);
 const ownerFirst=json(HTTP+'/first.result.json'),ownerFinal=json(HTTP+'/after_restart.result.json'),teamResult=json(HTTP+'/team.result.json');
 assert.equal(ownerFirst.requests,7);assert.equal(ownerFinal.requests,4);assert.equal(ownerFinal.total_requests,11);assert.equal(teamResult.requests,3);
 assert.deepEqual(teamResult.recordB,ownerFirst.recordB);assert.notEqual(teamResult.team_ref,ownerFirst.recordB.owner_ref);
 put('http-lifecycle.json',{starts,role_handoffs:2,owner_same_byte_restarts:1,test_entry_compilations:2,requests:14,owner_requests:11,team_GET_requests:3,elapsed_ms:Date.now()-httpStarted,api_teardowns:3,owner_artifact_identity_equal:true,transport_release_gate:'UNRESOLVED'});
 // Audit only a complete byte-verified copy of the closed state. Never reopen the original.
 function stateFiles(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);assert.ok(e.isDirectory()||e.isFile(),'Nonregular state input');assert.equal(fs.realpathSync(p),p);return e.isDirectory()?stateFiles(p):[p];}).sort();}
 const rows=stateFiles(STATE).map(p=>({path:path.relative(STATE,p),bytes:read(p).length,sha256:sha(read(p))}));assert.ok(rows.length>0);
 const verifyClosedState=()=>{assert.deepEqual(stateFiles(STATE).map(p=>path.relative(STATE,p)),rows.map(r=>r.path));for(const r of rows){assert.equal(sha(read(STATE+'/'+r.path)),r.sha256);assert.equal(read(STATE+'/'+r.path).length,r.bytes);}};
 fs.cpSync(STATE,AUDIT_STATE,{recursive:true,errorOnExist:true,force:false});
 assert.deepEqual(stateFiles(AUDIT_STATE).map(p=>path.relative(AUDIT_STATE,p)),rows.map(r=>r.path));
 for(const r of rows){assert.equal(sha(read(AUDIT_STATE+'/'+r.path)),r.sha256);assert.equal(read(AUDIT_STATE+'/'+r.path).length,r.bytes);}
 put('state-copy-receipt.json',{original:STATE,audit_target:AUDIT_STATE,all_file_bytes_identical_before_open:true,files:rows});
 assert.equal(sha(read(SQL)),'7d81b0045213cc22bc00bf6578862f9a05d9ba71571552a793361b23dc019e61');
 await command('final-audit',d1Args(SQL,AUDIT_STATE),30000);
 const audit=json(OUT+'/final-audit.stdout');assert.equal(audit.length,19);for(const r of audit)assert.equal(r.success,true);
 const tables=['demo_decision_operations','demo_decisions','demo_guards','demo_image_assessments','demo_image_audit','demo_image_permissions','demo_image_previews','demo_preview_operations','demo_records','demo_sessions','owner_setup_operations','owner_setup_requests','owner_setup_versions'];
 for(let i=0;i<13;i++)assert.deepEqual(audit[i].results,[{name:tables[i],n:({owner_setup_requests:1,owner_setup_versions:2,owner_setup_operations:2})[tables[i]]??0}]);
 const details=audit.slice(13),a=ownerFirst.recordA,b=ownerFirst.recordB;
 assert.deepEqual(details[0].results,[{request_id:a.request_id,tenant_id:a.tenant_id,owner_ref:a.owner_ref,created_at:a.created_at}]);
 assert.deepEqual(details[1].results.map(r=>({...r,record:JSON.parse(r.record)})),[a,b].map(record=>({request_id:record.request_id,version:record.version,operation_id:record.operation_id,saved_at:record.saved_at,record})));
 assert.deepEqual(details[2].results.map(r=>({...r,input_json:JSON.parse(r.input_json)})),[a,b].map((record,i)=>({tenant_id:record.tenant_id,owner_ref:record.owner_ref,operation_id:record.operation_id,input_json:i?ownerFirst.operationB:ownerFirst.operationA,request_id:record.request_id,version:record.version})));
 const triggers=read(SITE+'/drizzle/0004_synthetic_owner_requests.sql').toString().split('--> statement-breakpoint').map(s=>s.trim()).filter(s=>s.startsWith('CREATE TRIGGER')).map(sql=>({name:sql.match(/^CREATE TRIGGER (\w+)/)[1],tbl_name:sql.match(/ BEFORE (?:UPDATE|DELETE|INSERT) ON (\w+)/)[1],sql:sql.replace(/;$/,'')})).sort((a,b)=>a.name.localeCompare(b.name));
 assert.equal(triggers.length,8);assert.deepEqual(details[3].results,triggers);
 assert.deepEqual(details[4].results,[]);assert.deepEqual(details[5].results,[{quick_check:'ok'}]);
 verifyClosedState();verifySource();assert.ok(!fatal);
 put('sequence-and-audit-pass.json',{at:new Date().toISOString(),provisional_stage_result:true,terminal_acceptance:'Requires clean process-lifetime.json, exit0, clean launcher and independent review; any fatal evidence overrides this file.',ordinary_http_requests:14,application_starts:3,test_entry_compilations:2,official_builds:0,counts:[1,2,2],exact_owner_A_B_history_and_commands:true,distinct_team_exact_B:true,all_non_owner_tables_empty:true,owner_triggers:8,foreign_key_check:'empty',quick_check:'ok',integrity_check:'UNVERIFIED',uncovered_integrity_checks:['UNIQUE constraint integrity','index-content versus table-content consistency'],closed_original_state_unchanged:true,scope:'Worker-layer synthetic local cross-role integration only',transport_release_gate:'UNRESOLVED',external_owned_process_group_teardown:'must be verified separately before independent acceptance'});
 stageChecksComplete=true;assert.ok(!fatal,'Failure during stage-result serialization forbids success.');
}catch(e){fail(e);put('failure.json',{at:new Date().toISOString(),error:e.stack??String(e),starts});process.exitCode=1;}
finally{clearTimeout(timer);if(activeDev){try{await stop('failure-cleanup');}catch(e){put('cleanup-failure.json',{error:String(e)});process.exitCode=1;}}}
