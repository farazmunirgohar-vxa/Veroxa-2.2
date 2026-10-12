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

const BASE='<WORKSPACE>';
const TASK=BASE+'/stored-media-comparison-f1f2-20261011T2314Z';
const PROPOSAL=BASE+'/stored-media-local-proof-proposal-20261011';
const ROOT=TASK+'/candidate', SITE=ROOT+'/sites/private-technical-demo', EVIDENCE=TASK+'/evidence';
const OUT=BASE+'/stored-media-local-proof-20261011-bf958fd';
const STATE=OUT+'/state', HTTP=OUT+'/http';
const CONFIG=PROPOSAL+'/media-local.wrangler.json';
const ENTRY=PROPOSAL+'/media-local-entry.mjs';
const SQL=PROPOSAL+'/state-audit.sql';
const CLIENT=PROPOSAL+'/proposed-client.mjs';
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
process.env.WRANGLER_SEND_ERROR_REPORTS='false';
process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV='false';
process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV='false';
process.env.WRANGLER_LOG_PATH=OUT+'/logs';
process.env.CI='true';
put('started.json',{dispatch:'stored-media-local-proof-20261011-bf958fd',at:new Date().toISOString(),pid:process.pid,proc_stat:fs.readFileSync('/proc/self/stat','utf8'),source_commit:'bf958fd99185a5ffd560728b7e06c5114439e0fe',source_tree:'fd3785d386415770771312bea311df4fd3b18458'});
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
 assert.equal(sha(read(EVIDENCE+'/complete-source-manifest.json')),'d283bc2af1b2a1d29b0c69d359f1afb8af00617ab3baa56eb5519c1b02c45254');
 const manifest=json(EVIDENCE+'/complete-source-manifest.json');assert.equal(manifest.length,259);
 for(const f of manifest){const file=ROOT+'/'+f.path;assert.ok(fs.lstatSync(file).isFile());assert.equal(fs.realpathSync(file),file);assert.equal(sha(read(file)),f.sha256,f.path);assert.equal(read(file).length,f.bytes);assert.equal(fs.statSync(file).mode&0o111,f.mode==='100755'?0o111:0);}
 assert.equal(sha(read(EVIDENCE+'/frozen-source-identity.json')),'240dc819170f79ef3668191aaf4f8e25790b226747f83a25b5addc09f3757d2f');
 const identity=json(EVIDENCE+'/frozen-source-identity.json');
 assert.equal(identity.local_commit,'bf958fd99185a5ffd560728b7e06c5114439e0fe');assert.equal(identity.tree,'fd3785d386415770771312bea311df4fd3b18458');
 assert.equal(sha(read(EVIDENCE+'/source-build-receipt.json')),'36068bf71490c7aadc65c01ee7a91e0de59f3572eacc152438f84b0eecd67eb1');
 const build=json(EVIDENCE+'/source-build-receipt.json').build;assert.equal(build.length,74);
 assert.deepEqual(stateFiles(SITE+'/dist').map(p=>path.relative(SITE,p)).sort(),build.map(f=>f.path).sort());
 for(const f of build){const file=SITE+'/'+f.path;assert.ok(fs.lstatSync(file).isFile());assert.equal(sha(read(file)),f.sha256,f.path);assert.equal(read(file).length,f.bytes);assert.equal(Boolean(fs.statSync(file).mode&0o111),f.executable);}
 assert.equal(sha(read(EVIDENCE+'/official-build.tar.gz')),'3865e38a5a1496041d4dda9b9e7ef60007f00ba3ba4d03fe11210adf87a8cb28');
 for(const [f,h] of MIGRATIONS)assert.equal(sha(read(SITE+'/drizzle/'+f)),h,f);
 assert.equal(sha(read(CONFIG)),json(PROPOSAL+'/source-publication-binding.json').fixture_config_sha256);
 for(const dir of [SITE,SITE+'/ci',PROPOSAL])assert.deepEqual(fs.readdirSync(dir).filter(n=>/^\.env(?:\.|$)|^\.dev\.vars(?:\.|$)/.test(n)),[],'Unexpected environment file; stop without reading it.');
 const proposal=json(PROPOSAL+'/proposal-files.json');
 for(const f of proposal.files)assert.equal(sha(read(PROPOSAL+'/'+f.path)),f.sha256,f.path);
 const binding=json(PROPOSAL+'/source-publication-binding.json');
 assert.equal(binding.status,'VERIFIED_PRIVATE_PRESERVATION');assert.equal(binding.source_tree,identity.tree);
 assert.equal(binding.local_source_commit,identity.local_commit);assert.match(binding.remote_head,/^[0-9a-f]{40}$/);
 assert.equal(binding.remote_parent,'f454e1ec2c0511c9462afa83562693dfdf06519c');
 assert.equal(sha(read(binding.receipt_path)),binding.receipt_sha256);
 assert.equal(sha(read(binding.result_path)),binding.result_sha256);
 const remote=json(binding.receipt_path),preserved=json(binding.result_path);
 assert.equal(remote.result,'PASS');assert.equal(remote.head,binding.remote_head);assert.equal(remote.tree,identity.tree);assert.equal(remote.sole_parent,binding.remote_parent);
 assert.equal(remote.all_source_bytes_verified,true);assert.equal(remote.all_remote_tree_paths_modes_blob_ids_and_sizes_match,true);
 assert.deepEqual(remote.files.map(({verification_method,...file})=>file),manifest);
 assert.equal(preserved.status,'COMPLETE_SOURCE_PRESERVATION_ONLY');assert.equal(preserved.private_open_draft_unmerged,true);assert.equal(preserved.head,binding.remote_head);assert.equal(preserved.tree,identity.tree);assert.equal(preserved.sole_parent,binding.remote_parent);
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
function d1Args(file,state=STATE){return [CLI,'d1','execute','DB','--config',CONFIG,'--local','--persist-to',state,'--file',file,'--json'];}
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
function capture(event,label,previous){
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
  const required=[ENTRY,PROPOSAL+'/media-fixture-constants.mjs',...['index.js','media-access.mjs','hosted-preview.mjs','media-comparison.mjs','media-comparison-page.mjs','media-comparison-surface.mjs','incoming-body.mjs','synthetic-image-codec.mjs','synthetic-image-fixtures.mjs'].map(f=>SITE+'/worker/'+f)];
  assert.equal(map.sourceRoot,dir,'Map sourceRoot must be the captured original artifact directory');
  assert.equal(map.sources.length,map.sourcesContent.length);
  const mappings=required.map(file=>{const matches=map.sources.map((raw,i)=>({raw,i,resolved:path.resolve(map.sourceRoot,raw)})).filter(r=>r.resolved===file);assert.equal(matches.length,1,'Missing/duplicate exact source-map path: '+file);const row=matches[0];assert.equal(map.sourcesContent[row.i],read(file).toString(),'Source-map bytes differ: '+file);return {path:file,raw:row.raw,sha256:sha(read(file))};});
  put(label+'.compiled-inputs.json',{role:'fixed-synthetic-media-owner',mappings,source_map_sha256:sha(read(mapPath)),official_application_build_exercised:false});
 }
 return {identity,discoveryExports,dir,files,path:b.path};
}
async function start(label,previous){
 assert.ok(!fatal,'Fatal state forbids another start');assert.ok(++starts<=2);const dev=activeDev=new DevEnv();const reloadState={count:0};let resolveReload;
 observeControllerErrors(dev,label);
 const reload=new Promise(resolve=>{resolveReload=resolve;});
 dev.on('error',event=>fail(new Error('Wrangler external error'),{stage:label,route:'DevEnv-error',event}));
 dev.on('reloadComplete',event=>observeReload(event,label,reloadState,resolveReload));
 const options={config:CONFIG,entrypoint:previous?.path??ENTRY,envFiles:[],sendMetrics:false,
  build:previous?{bundle:false,processEntrypoint:false,moduleRoot:previous.dir,additionalModules:[],findAdditionalModules:false}:{bundle:true},
  dev:{remote:false,inspector:false,persist:STATE,server:{hostname:'127.0.0.1',port:8792,secure:false},
   auth:()=>{throw new Error('Credential access is outside admission.');},liveReload:false,testScheduled:false,enableContainers:false,generateTypes:false,tunnel:{enabled:false},logLevel:'info'}};
 put(label+'.options.json',{...options,dev:{...options.dev,auth:'throws without accessing credentials'}});
 const [worker,event]=await bounded((async()=>{assert.ok(!fatal,'Fatal state forbids startWorker');const w=await dev.startWorker(options);const [,e]=await Promise.all([w.ready,reload]);return [w,e];})(),30000,label+' readiness');
 assert.equal((await worker.url).href,'http://127.0.0.1:8792/');assert.equal(await worker.inspectorUrl,undefined);
 const c=worker.config;
 assert.equal(c.projectRoot,SITE);assert.equal(c.entrypoint,previous?.path??ENTRY);
 assert.equal(c.dev.remote,false);assert.equal(c.dev.inspector,false);assert.equal(c.dev.persist,STATE);
 assert.deepEqual(Object.keys(c.bindings).sort(),['BUCKET','DB']);assert.equal(c.bindings.DB.type,'d1');
 assert.equal(c.bindings.DB.database_id,'00000000-0000-4000-8000-000000000000');assert.equal(c.bindings.DB.remote,false);
 assert.equal(c.bindings.BUCKET.type,'r2_bucket');assert.equal(c.bindings.BUCKET.bucket_name,'veroxa-stored-media-local-fixture');assert.equal(c.bindings.BUCKET.remote,false);
 if(previous){assert.equal(c.build.bundle,false);assert.equal(c.build.processEntrypoint,false);assert.equal(c.entrypoint,previous.path);}
 put(label+'.ready.json',{at:new Date().toISOString(),url:(await worker.url).href,inspector:false,bindings:c.bindings,build:c.build,entrypoint:c.entrypoint,projectRoot:c.projectRoot});
 return capture(event,label,previous);
}
async function stop(label){
 const dev=activeDev;assert.ok(dev);await bounded(dev.teardown(),10000,label+' teardown',false);activeDev=undefined;
 put(label+'.teardown.json',{at:new Date().toISOString(),resolved:true});
}
function stateFiles(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);assert.ok(e.isDirectory()||e.isFile(),'Nonregular state input');assert.equal(fs.realpathSync(p),p);return e.isDirectory()?stateFiles(p):[p];}).sort();}
async function snapshotAudit(label){
 assert.ok(['before','after'].includes(label));assert.ok(!activeDev&&!fatal);
 const target=OUT+'/'+label+'-state-byte-copy';
 const files=stateFiles(STATE).map(p=>({path:path.relative(STATE,p),bytes:read(p).length,sha256:sha(read(p))}));assert.ok(files.length>0);
 const verifyOriginal=()=>{assert.deepEqual(stateFiles(STATE).map(p=>path.relative(STATE,p)),files.map(r=>r.path));for(const r of files){assert.equal(sha(read(STATE+'/'+r.path)),r.sha256);assert.equal(read(STATE+'/'+r.path).length,r.bytes);}};
 fs.cpSync(STATE,target,{recursive:true,errorOnExist:true,force:false});
 assert.deepEqual(stateFiles(target).map(p=>path.relative(target,p)),files.map(r=>r.path));
 for(const r of files){assert.equal(sha(read(target+'/'+r.path)),r.sha256);assert.equal(read(target+'/'+r.path).length,r.bytes);}
 put(label+'-state-copy-receipt.json',{original:STATE,audit_target:target,all_file_bytes_identical_before_open:true,files});
 await command(label+'-audit',d1Args(SQL,target),30000);
 const audit=json(OUT+'/'+label+'-audit.stdout');assert.equal(audit.length,16);for(const r of audit)assert.equal(r.success,true);
 assert.deepEqual(audit[14].results,[]);assert.deepEqual(audit[15].results,[{quick_check:'ok'}]);
 verifyOriginal();verifySource();assert.ok(!fatal);
 put(label+'-audit-checked.json',{results:16,original_unchanged_by_copy_audit:true,foreign_key_check:'empty',quick_check:'ok',integrity_check:'UNVERIFIED'});
 return {rows:audit.map(r=>r.results),files};
}
function validateAudit(rows,setup,comparison){
 const canonical=v=>JSON.stringify((function sort(x){return Array.isArray(x)?x.map(sort):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sort(x[k])])):x;})(v));
 const expected=[0,0,0,1,1,1,1,1,7,1,0,0,0];
 for(let i=0;i<13;i++)assert.equal(rows[i].length,expected[i],'Unexpected table rows at result '+i);
 const session=rows[9][0],owner=setup.owner,binding=setup.uploaded.binding,id=binding.session_id;
 assert.equal(session.session_id,id);assert.equal(session.owner_ref,owner);assert.equal(session.fixture_id,'jpeg8-landscape');
 assert.equal(session.payload_digest,sha(canonical({sample_id:'jpeg8-landscape',content_sha256:comparison.metadata.original.content_sha256,byte_length:8876})));
 assert.equal(session.operation_id,'comparison.local.upload.20261011');assert.equal(session.state,'ACCEPTED');assert.equal(session.version,2);
 assert.deepEqual(JSON.parse(session.binding),binding);
 const {idempotent,...uploaded}=setup.uploaded;assert.equal(idempotent,false);assert.deepEqual(JSON.parse(session.result),uploaded);
 const sessionRecord=JSON.parse(session.session_record);assert.equal(sessionRecord.principal_ref_sha256,owner);assert.equal(sessionRecord.tenant_id,'synthetic.restaurant');
 assert.equal(sessionRecord.slots[0].storage_locator_sha256,sha(session.r2_key));
 const records=Object.fromEntries(rows[8].map(r=>{assert.equal(r.session_id,id);return[r.kind,JSON.parse(r.record)];}));
 assert.deepEqual(Object.keys(records).sort(),['event','intent','original','receipt','result','review','verified']);
 assert.deepEqual(records.receipt,setup.uploaded.receipt);assert.deepEqual(records.event,setup.uploaded.event);
 assert.equal(records.original.original_ref_sha256,comparison.metadata.original.evidence_id);assert.equal(records.original.content_sha256,comparison.metadata.original.content_sha256);
 assert.equal(records.verified.storage_locator_sha256,sha(session.r2_key));assert.equal(records.verified.object_id,sessionRecord.slots[0].object_id);
 const assessment=rows[3][0],audit=rows[4][0],permission=rows[5][0],preview=rows[6][0],operation=rows[7][0];
 assert.equal(assessment.session_id,id);assert.equal(assessment.owner_ref,owner);assert.equal(assessment.assessment_id,comparison.metadata.preview.assessment_id);
 const assessed=JSON.parse(assessment.record);assert.equal(assessed.assessment_id,assessment.assessment_id);assert.equal(assessed.original_ref_sha256,records.original.original_ref_sha256);assert.equal(assessed.rules_sha256,comparison.metadata.preview.rules_sha256);
 assert.equal(permission.session_id,id);assert.equal(permission.owner_ref,owner);for(const k of ['revision','processing','internal_review','crop_resize'])assert.equal(permission[k],1);assert.ok(permission.expires_at>Math.floor(Date.now()/1000));
 assert.equal(preview.session_id,id);assert.equal(preview.owner_ref,owner);assert.equal(preview.preview_id,setup.preview.preview_id);
 const {idempotent:replayed,...expectedPreview}=setup.preview;assert.equal(replayed,false);assert.deepEqual(JSON.parse(preview.record),expectedPreview);
 const bytes=Buffer.from(preview.png_hex,'hex');assert.equal(bytes.length,preview.png_bytes);assert.equal(sha(bytes),comparison.metadata.preview.content_sha256);assert.deepEqual(bytes,read(HTTP+'/comparison-preview.body'));
 assert.equal(audit.preview_id,preview.preview_id);assert.deepEqual(JSON.parse(audit.record),{action:'synthetic_preview_created',assessment_id:assessment.assessment_id,authority_revision:1,owner_ref:owner,preview_id:preview.preview_id});
 assert.equal(operation.owner_ref,owner);assert.equal(operation.operation_id,'comparison.local.preview.20261011');assert.equal(operation.preview_id,preview.preview_id);
 assert.equal(operation.payload_digest,sha(canonical({owner,...setup.preview_command,rules_sha256:comparison.metadata.preview.rules_sha256})));
 const triggers=MIGRATIONS.flatMap(([file])=>read(SITE+'/drizzle/'+file).toString().split('--> statement-breakpoint').map(s=>s.trim()).filter(s=>s.startsWith('CREATE TRIGGER')).map(sql=>({name:sql.match(/^CREATE TRIGGER (\w+)/)[1],tbl_name:sql.match(/ BEFORE (?:UPDATE|DELETE|INSERT) ON (\w+)/)[1],sql:sql.replace(/;$/,'')}))).sort((a,b)=>a.name.localeCompare(b.name));
 // 0001 begins with a line comment; recover that first trigger without changing migration bytes.
 const firstMigration=read(SITE+'/drizzle/0001_immutable_records.sql').toString().split('--> statement-breakpoint')[0];
 if(!triggers.some(t=>t.name==='demo_records_no_update')){const sql=firstMigration.slice(firstMigration.indexOf('CREATE TRIGGER')).trim();triggers.push({name:'demo_records_no_update',tbl_name:'demo_records',sql:sql.replace(/;$/,'')});triggers.sort((a,b)=>a.name.localeCompare(b.name));}
 assert.equal(triggers.length,22);assert.deepEqual(rows[13],triggers);
}
function verifyDependencies(){
 assert.equal(sha(read(EVIDENCE+'/dependency-manifest.json')),'3308e39959438d2c7d237265b1cc428091946c70f534a1e4817154d2c7408851');
 const dependencies=json(EVIDENCE+'/dependency-manifest.json');assert.equal(dependencies.length,52390);
 for(const f of dependencies){const p=SITE+'/node_modules/'+f.path;if(f.type==='link')assert.equal(fs.readlinkSync(p),f.target);else {assert.ok(fs.lstatSync(p).isFile());assert.equal(sha(read(p)),f.sha256,f.path);assert.equal(read(p).length,f.bytes);assert.equal(fs.statSync(p).mode&0o777,f.mode);}}
}
let DevEnv;
try {
 for(const key of ['NODE_OPTIONS','NODE_USE_ENV_PROXY','CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','CLOUDFLARE_EMAIL','CLOUDFLARE_ACCOUNT_ID','CF_API_TOKEN','CF_API_KEY','CF_EMAIL','CF_ACCOUNT_ID','WRANGLER_API_TOKEN','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY'])assert.ok(!Object.hasOwn(process.env,key),'Credential-bearing environment name present; stop without inspecting value.');
 verifySource();
 assert.equal(sha(read(CLI)),'fc1aa72afc91906759a3555e76e6dae1b13504f71dec6d3bbfa0fe24c351ebd7');
 verifyDependencies();
 put('preflight.json',{source_files:259,official_build_files:74,dependency_entries:52390,verified:true});
 for(const [file] of MIGRATIONS)await command('migration-'+file,d1Args(SITE+'/drizzle/'+file),30000);
 ({unstable_DevEnv:DevEnv}=createRequire(import.meta.url)(CLI));assert.equal(typeof DevEnv,'function');
 const httpStarted=Date.now();timer=setTimeout(()=>fail(new Error('Five-minute lifecycle limit exceeded.')),300000);
 const first=await start('media-start1');
 await command('setup-client',[CLIENT,'setup',HTTP],60000);equalFiles(first.dir,first.files);verifySource();
 await stop('media-start1');assert.ok(!fatal,'Setup teardown failure forbids audit/restart');
 const before=await snapshotAudit('before');
 // Restore exactly the same captured executable and map at their original absolute path.
 if(!fs.existsSync(first.dir)){fs.mkdirSync(first.dir);for(const f of first.files)fs.writeFileSync(path.join(first.dir,f.name),f.bytes,{flag:'wx'});}
 equalFiles(first.dir,first.files);
 const second=await start('media-restart2',first);
 await command('comparison-client',[CLIENT,'comparison',HTTP],60000);equalFiles(second.dir,first.files);verifySource();
 await stop('media-restart2');assert.ok(!fatal,'Comparison teardown failure forbids final audit');
 const after=await snapshotAudit('after');
 assert.deepEqual(after.rows,before.rows,'Complete application data or trigger definitions changed during comparison reads.');
 const setup=json(HTTP+'/setup.result.json'),comparison=json(HTTP+'/comparison.result.json');
 assert.equal(setup.requests,3);assert.equal(comparison.requests,4);assert.equal(comparison.total_requests,7);
 validateAudit(before.rows,setup,comparison);
 clearTimeout(timer);assert.ok(Date.now()-httpStarted<=300000);verifySource();verifyDependencies();assert.ok(!fatal);
 put('http-lifecycle.json',{starts,test_entry_compilations:1,same_byte_restarts:1,requests:7,positive_POST_requests:2,GET_requests:5,elapsed_ms:Date.now()-httpStarted,api_teardowns:2,artifact_identity_equal:true,transport_release_gate:'UNRESOLVED'});
 put('sequence-and-audit-pass.json',{at:new Date().toISOString(),provisional_stage_result:true,terminal_acceptance:'Requires clean process-lifetime.json, exit0, clean launcher and independent review; any fatal evidence overrides this file.',ordinary_http_requests:7,application_starts:2,test_entry_compilations:1,official_builds:0,copied_state_audits:2,audit_results_each:16,all_application_rows_and_trigger_definitions_unchanged:true,returned_original_equals_uploaded_sample:true,returned_preview_equals_persisted_png:true,foreign_key_check:'empty',quick_check:'ok',integrity_check:'UNVERIFIED',uncovered_integrity_checks:['UNIQUE constraint integrity','index-content versus table-content consistency'],scope:'Worker-layer synthetic local stored-media comparison only',browser_script_executed:false,transport_release_gate:'UNRESOLVED',external_owned_process_group_teardown:'must be verified separately before independent acceptance'});
 stageChecksComplete=true;assert.ok(!fatal,'Failure during stage-result serialization forbids success.');
}catch(e){fail(e);put('failure.json',{at:new Date().toISOString(),error:e.stack??String(e),starts});process.exitCode=1;}
finally{clearTimeout(timer);if(activeDev){try{await stop('failure-cleanup');}catch(e){put('cleanup-failure.json',{error:String(e)});process.exitCode=1;}}}
