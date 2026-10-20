import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import entry,* as entryModule from './team-package-local-entry.mjs';
import {createLocalPackageFixture} from './team-package-local-fixture.mjs';
import {runPackageProofPhase} from './team-package-local-proof.mjs';
import {runtimePlan,childEnvironment,OUTPUT,stopLocalWorker,restartAfterTeardown,inspectPreparedPermissions,readPreparedArtifacts,atPreparedBoundary} from './team-package-local-runner.mjs';
import {LOCAL_ORIGIN,LOCAL_OWNER,LOCAL_TEAM,LOCAL_IMAGE,UPLOAD_OPERATION,PROOF_LIMITS,DOMAIN_TABLES} from './team-package-local-constants.mjs';
import {environment} from './synthetic-storage.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const audit=db=>{const values=DOMAIN_TABLES.map(name=>({name,rows:db.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()}));return {tables:values,sha256:hash(JSON.stringify(values)),counts:Object.fromEntries(values.map(v=>[v.name,v.rows.length]))};};
test('finite ordinary imported Worker flow proves exact18+4 sequence without HTTP or runtime launch',async t=>{
 const local=environment(t),observations=[],fixture=createLocalPackageFixture({observe:row=>observations.push(row)}),env={PACKAGE_TEST_DB:local.DB,PACKAGE_TEST_BUCKET:local.BUCKET,FIXTURE_EXPIRES_AT:String(Math.floor(Date.now()/1000)+7200)};
 let calls=0;const call=async step=>{calls++;const headers={'Authorization':'ignored caller','Cookie':'ignored caller','oai-authenticated-user-id':'ignored caller'};
  if(step.method==='POST')Object.assign(headers,{'Origin':LOCAL_ORIGIN,'Content-Type':step.binary?'application/octet-stream':'application/json','X-Demo-Intent':'synthetic-demo'});
  if(step.operation)headers['X-Demo-Operation']=step.operation;
  const response=await fixture.fetch(new Request(LOCAL_ORIGIN+step.route,{method:step.method,headers,body:step.binary??(step.json?JSON.stringify(step.json):undefined)}),env);
  return {status:response.status,headers:Object.fromEntries(response.headers),bytes:new Uint8Array(await response.arrayBuffer())};};
 const first=await runPackageProofPhase('first',{call,audit:async()=>audit(local.DB)});
 const second=await runPackageProofPhase('after_restart',{call,previous:first,audit:async()=>audit(local.DB)});
 assert.equal(first.requests,18);assert.equal(second.requests,4);assert.equal(calls,22);assert.equal(observations.length,22);
 assert.equal(first.receipt.command.request_version,1);assert.equal(second.historical.current_attachment_state,'NONE_FOR_CURRENT_VERSION');assert.equal(second.historical.request.version,2);
 for(const row of observations.filter(v=>v.route.startsWith('/team/')||v.route.startsWith('/wrong/')||v.route==='/owner/team-package'))for(const key of ['d1_batches','d1_mutation_queries','r2_get','r2_put','r2_delete'])assert.equal(row.counts[key],0,row.route+' '+key);
 assert.deepEqual(first.steps.map(v=>v.expected_status),[200,200,200,200,200,200,200,200,200,200,200,200,403,403,405,200,200,200]);
 assert.deepEqual([audit(local.DB).counts.owner_setup_requests,audit(local.DB).counts.owner_setup_versions,audit(local.DB).counts.owner_media_attachments,audit(local.DB).counts.demo_sessions],[1,2,1,1]);
});
test('workerd entry is synchronous default-only and fixture denies foreign origin, host, operation, image, routes and expiry',async()=>{
 assert.deepEqual(Object.keys(entryModule),['default']);assert.equal(typeof entry.fetch,'function');
 const env=new Proxy({FIXTURE_EXPIRES_AT:'1'},{get(target,key){if(key==='FIXTURE_EXPIRES_AT')return target[key];throw Error('Storage touched');}});
 for(const [url,headers,status] of [['https://hosted.invalid/owner/page',{},403],[LOCAL_ORIGIN+'/owner/page',{Host:'foreign.invalid'},403],[LOCAL_ORIGIN+'/owner/page',{Origin:'https://foreign.invalid'},403],[LOCAL_ORIGIN+'/unknown',{},404],[LOCAL_ORIGIN+'/owner/page',{},403]])assert.equal((await entry.fetch(new Request(url,{headers}),env)).status,status);
 for(const [sample,operation] of [['png8-portrait',UPLOAD_OPERATION],[LOCAL_IMAGE,'different.operation']])assert.equal((await entry.fetch(new Request(LOCAL_ORIGIN+'/owner/upload?sample='+sample,{method:'POST',headers:{'X-Demo-Operation':operation}}),env)).status,403);
 assert.ok(LOCAL_OWNER!==LOCAL_TEAM);
});
test('proof requires audit, stops at first unexpected HTTP result and never retries',async()=>{
 let calls=0;const call=async()=>{calls++;return {status:503,headers:{'cache-control':'private, no-store'},body:'unavailable'};};
 await assert.rejects(()=>runPackageProofPhase('first',{call}),/auditor/);assert.equal(calls,0);
 await assert.rejects(()=>runPackageProofPhase('first',{call,audit:async()=>({})}));assert.equal(calls,1);
 calls=0;await assert.rejects(()=>runPackageProofPhase('after_restart',{call,audit:async()=>({})}));assert.equal(calls,0);
});
test('runtime plan is fixed local-only, retained no-bundle config, finite budgets and credential-free subprocess environment',()=>{
 const plan=runtimePlan();assert.ok(plan.migration.includes('--local'));assert.ok(plan.launch.includes('--local'));assert.ok(plan.launch.includes('--no-bundle'));assert.ok(plan.launch.includes('127.0.0.1'));assert.ok(!plan.migration.includes('--remote'));
 assert.throws(()=>runtimePlan('/tmp/different'));
 assert.deepEqual(PROOF_LIMITS,{first:18,after_restart:4,total_requests:22,starts:2,compilations:1,migrations:1,request_ms:10000,command_ms:30000,phase_ms:120000,runtime_ms:480000,teardown_ms:30000,reserve_ms:60000,response_bytes:524288});
 const env=childEnvironment();assert.equal(env.WRANGLER_SEND_METRICS,'false');assert.ok(Object.keys(env).every(key=>!/(TOKEN|SECRET|PASSWORD|API_KEY|CREDENTIAL)/i.test(key)));assert.ok(env.XDG_CONFIG_HOME.startsWith(OUTPUT));
 const config=JSON.parse(readFileSync(new URL('./team-package-local-wrangler.json',import.meta.url)));assert.equal(config.no_bundle,true);assert.equal(config.main,'modules/fixture.mjs');assert.equal(config.dev.ip,'127.0.0.1');assert.equal(config.send_metrics,false);
 assert.equal(config.d1_databases.length,1);assert.equal(config.d1_databases[0].remote,false);assert.equal(config.r2_buckets.length,1);assert.equal(config.r2_buckets[0].remote,false);assert.equal(config.account_id,undefined);assert.equal(config.services,undefined);assert.equal(config.routes,undefined);
});
test('fixture constants and runtime code remain outside the production import graph',()=>{
 const root=fileURLToPath(new URL('../',import.meta.url)),visited=new Set();
 function visit(file){file=path.resolve(root,file);if(visited.has(file))return;assert.ok(!file.includes('/ci/'));visited.add(file);const source=readFileSync(file,'utf8');assert.ok(!source.includes(LOCAL_OWNER));assert.ok(!source.includes(LOCAL_TEAM));
  for(const match of source.matchAll(/\b(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g)){if(!match[1].startsWith('.'))continue;const target=path.resolve(path.dirname(file),match[1]);const found=[target,target+'.ts',target+'.tsx',target.replace(/\.mjs$/,'.mts')].find(existsSync);assert.ok(found);visit(found);}}
 for(const file of ['app/team/package/route.ts','app/onboarding/route.ts','build/sites-worker.ts'])visit(file);
});
function teardownHarness({code=0,signal=null,already=false,unsolicited=false,forced=false,deliveryError=false,timeoutMs=PROOF_LIMITS.teardown_ms}={}){
 const child=new EventEmitter();Object.assign(child,{pid:123456,exitCode:already?code:null,signalCode:already?signal:null});
 const events=[],signals=[];let timer,scheduled,starts=1;
 const stop=()=>stopLocalWorker(child,{event:value=>events.push(value),timeout_ms:timeoutMs,schedule:(callback,ms)=>{timer=callback;scheduled=ms;return 1;},cancel:()=>{},kill:(pid,sent)=>{
  signals.push({pid,signal:sent});if(deliveryError)throw Error('Synthetic missing process.');
  if(sent==='SIGKILL'){child.emit('exit',code,signal);return;}
  if(unsolicited)child.emit('exit',code,signal);
  else if(forced)queueMicrotask(()=>timer());
  else queueMicrotask(()=>child.emit('exit',code,signal));
 }});
 const result=restartAfterTeardown(stop,()=>{starts++;return 'second-start';});
 return {result,events,signals,starts:()=>starts,scheduled:()=>scheduled};
}
for(const code of [0,143])test('owned SIGTERM normal numeric exit '+code+' admits exactly one restart',async()=>{
 const h=teardownHarness({code});assert.equal(await h.result,'second-start');assert.equal(h.starts(),2);
 assert.deepEqual(h.signals,[{pid:-123456,signal:'SIGTERM'}]);assert.deepEqual(h.events,[{type:'teardown',reason:'owned_sigterm_normal_exit',forced:false,owned_sigterm_sent:true,exit_code:code,signal:null,accepted:true}]);
});
for(const [name,options,reason] of [
 ['code1',{code:1},'unexpected_exit_tuple'],['SIGKILL',{code:null,signal:'SIGKILL'},'unexpected_exit_tuple'],
 ['null SIGTERM',{code:null,signal:'SIGTERM'},'unexpected_exit_tuple'],['unexpected other numeric code',{code:2},'unexpected_exit_tuple'],
 ['forced cleanup even if exit0',{forced:true},'graceful_timeout'],['already exited0',{already:true},'already_exited'],
 ['already signalled',{already:true,code:null,signal:'SIGTERM'},'already_exited'],['unsolicited exit0',{unsolicited:true},'unsolicited_exit'],
 ['failed owned signal delivery',{deliveryError:true},'sigterm_delivery_failed'],
])test('teardown '+name+' rejects and cannot start Worker2',async()=>{
 const h=teardownHarness(options);await assert.rejects(h.result,/Worker teardown rejected/);assert.equal(h.starts(),1);
 assert.equal(h.events[0].reason,reason);assert.equal(h.events[0].accepted,false);
 if(options.forced){assert.deepEqual(h.signals.map(v=>v.signal),['SIGTERM','SIGKILL']);assert.ok(h.events.some(v=>v.type==='teardown_late_exit'&&v.forced&&v.exit_code===0&&v.signal===null&&!v.accepted));}
 if(options.already)assert.deepEqual(h.signals,[]);
 if(!options.already&&!options.forced&&!options.deliveryError)assert.equal(h.events[0].signal,options.signal??null);
});

// Recovery regressions operate in process only; no Worker/listener/schema/HTTP.
import {mkdtempSync,mkdirSync,writeFileSync,appendFileSync,rmSync,chmodSync,lstatSync,unlinkSync,symlinkSync,renameSync} from 'node:fs';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {once} from 'node:events';
import {TASK_ROOT,PREPARATION_EXPIRES_AT,preparationExpiry,isolatedPaths,assertOutsideModule,createRuntimeLogFence} from './team-package-local-isolation.mjs';
import {installedWatcher} from './team-package-local-watcher.mjs';
test('candidate paths are fixed to the fresh task and reject every historical output root',()=>{
 assert.equal(TASK_ROOT,'/workspace/scratch/ebe0ee8ccbea/fresh-candidate-20261020T0100Z');assert.equal(OUTPUT,path.join(TASK_ROOT,'prepared'));
 for(const old of ['/workspace/scratch/a8298fbb1e0f/isolation-20261018T2225Z/prepared','/workspace/scratch/ebe0ee8ccbea/permission-boundaries-20261020/prepared',TASK_ROOT])assert.throws(()=>isolatedPaths(old),/fresh task directory/);
});
test('preparation expiry is bounded by both two hours from input time and the fixed UTC cap',()=>{
 assert.equal(PREPARATION_EXPIRES_AT,'2026-10-20T03:00:00Z');const cap=Date.parse(PREPARATION_EXPIRES_AT),early=cap-3*3600000+999;
 assert.equal(preparationExpiry(early),Math.floor(early/1000)+7200);assert.ok(preparationExpiry(early)*1000<=early+7200000);
 assert.equal(preparationExpiry(cap-3600000),cap/1000);
});
for(const now of [NaN,Infinity,-Infinity,Number.MAX_SAFE_INTEGER+1,-1])test('preparation rejects invalid time '+String(now),()=>{
 assert.throws(()=>preparationExpiry(now),/finite safe milliseconds/);
});
test('preparation rejects expiry and insufficient full runtime reserve before creating outputs',()=>{
 const cap=Date.parse(PREPARATION_EXPIRES_AT),required=PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms;
 for(const now of [cap+1,cap,cap-required,cap-required+1])assert.throws(()=>preparationExpiry(now),/expired or insufficient/);
 assert.equal(preparationExpiry(cap-required-1),cap/1000);
});
test('every mutable output and schema stays outside dedicated immutable module root',()=>{
 const paths=isolatedPaths();assert.equal(paths.bundle,path.join(paths.moduleRoot,'fixture.mjs'));
 for(const file of [paths.schema,paths.config,paths.state,paths.runtimeLog,paths.registry,paths.miniflareRegistry,paths.xdg,paths.tools,paths.tmp,paths.reviews])assert.doesNotThrow(()=>assertOutsideModule(paths.moduleRoot,file));
 for(const file of [paths.moduleRoot,paths.bundle,path.join(paths.moduleRoot,'logs/runtime.log'),path.join(paths.moduleRoot,'nested/../schema.sql')])assert.throws(()=>assertOutsideModule(paths.moduleRoot,file));
 assert.doesNotThrow(()=>assertOutsideModule(paths.moduleRoot,paths.moduleRoot+'-sibling/log'));assert.throws(()=>isolatedPaths('/tmp/attempt-1'));
});
test('actual installed no-bundle watcher ignores sibling outputs and observes module changes',async t=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'vxa-watcher-isolation-')),moduleRoot=path.join(root,'modules'),bundle=path.join(moduleRoot,'fixture.mjs');mkdirSync(moduleRoot);writeFileSync(bundle,'export default {};\n');
 const adapter=installedWatcher(),changes=[],watcher=adapter.create(moduleRoot,()=>changes.push('change'));
 t.after(async()=>{await watcher.close();rmSync(root,{recursive:true,force:true});});
 await Promise.race([once(watcher,'ready'),delay(3000).then(()=>{throw Error('Native watcher readiness timeout.');})]);
 const names=['schema.sql','runtime.log','state/db.sqlite','registry/record','miniflare-registry/record','writer-evidence/review.json','wrangler.json','compile.metafile.json','requests.jsonl'];
 for(const name of names){const file=path.join(root,name);mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,'initial\n');appendFileSync(file,'change\n');}
 await delay(200);assert.equal(changes.length,0,'Sibling outputs triggered reload.');
 // Positive control proves the installed watcher is active and its change hook runs.
 const positive=once(watcher,'change');appendFileSync(bundle,'// positive module change\n');
 await Promise.race([positive,delay(3000).then(()=>{throw Error('Native watcher missed module change.');})]);assert.equal(changes.length,1);
 t.diagnostic(JSON.stringify({...adapter.receipt,outside_output_names:names,outside_change_events:0,positive_module_change_events:changes.length}));
});
test('strict exact-origin readiness survives chunks; generic ready and wrong origin never qualify',()=>{
 let count=0;const fence=createRuntimeLogFence({onReady:()=>count++});
 fence.push('Local server updated and ready\n');assert.equal(fence.ready,false);assert.equal(count,0);assert.throws(()=>fence.check(),/reload/);
 const clean=createRuntimeLogFence({onReady:()=>count++});clean.push('Ready on http://127.0.0.1:87950\nReady on https://127.0.0.1:8795\n');assert.equal(clean.ready,false);
 clean.push('Ready on http://127.0.');clean.push('0.1:8795\n');assert.equal(clean.ready,true);assert.equal(count,1);clean.check();
});
test('continuous runtime fence rejects reloads before and after readiness and repeated starts/ready',()=>{
 for(const marker of ['Reloading local server...','Local server updated and ready'])for(const before of [true,false]){
  let failures=0;const fence=createRuntimeLogFence({onFailure:()=>failures++});if(!before)fence.push('Ready on '+LOCAL_ORIGIN+'\n');
  fence.push(marker+'\n');assert.throws(()=>fence.check(),/reload/);fence.push(marker+'\n');assert.equal(failures,1);
 }
 for(const marker of ['Starting local server...','Ready on '+LOCAL_ORIGIN]){const fence=createRuntimeLogFence();fence.push(marker+'\n'+marker+'\n');assert.throws(()=>fence.check(),/Unexpected/);}
});
test('runtime fence retains exact observations and rejects malformed audit lines',()=>{
 const values=[],fence=createRuntimeLogFence({onObservation:value=>values.push(value)});fence.push('VXA_LOCAL_PROOF {"route":"/team/package","counts":{"r2_get":0}}\n');assert.equal(values[0].counts.r2_get,0);
 fence.push('VXA_LOCAL_PROOF {broken}\n');assert.throws(()=>fence.check(),/Malformed/);
});

import {createDeadline,boundedDuration,createRuntimeClock} from './team-package-local-isolation.mjs';
function fakeClock(){
 let at=0,serial=0;const timers=new Map();
 return {now:()=>at,schedule:(callback,ms)=>{const id=++serial;timers.set(id,{at:at+ms,callback});return id;},cancel:id=>timers.delete(id),
  set:value=>{at=value;},advance(value){for(;;){const next=[...timers.entries()].filter(([,timer])=>timer.at<=value).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;at=next[1].at;timers.delete(next[0]);next[1].callback();}at=value;},count:()=>timers.size};
}
test('absolute phase timer aborts an active wait at120s; post-await checks reject boundary completion',()=>{
 const clock=fakeClock(),events=[],budget=createDeadline(120000,{...clock,label:'Phase',onExpire:error=>events.push(String(error))});
 clock.set(119999);assert.equal(budget.duration(10000),1);assert.equal(boundedDuration(10000,[130000,120000],clock),1);
 let aborted=0;budget.signal.addEventListener('abort',()=>aborted++);clock.advance(120000);assert.equal(aborted,1);assert.equal(events.length,1);assert.throws(()=>budget.check(),/deadline/);
 assert.throws(()=>boundedDuration(10000,[120000],clock),/deadline/);budget.close();assert.equal(clock.count(),0);
});
test('actual runtime clock actively aborts at480s and enforces absolute540s/60s reserve',()=>{
 const clock=fakeClock(),events=[],runtime=createRuntimeClock({...clock,started:0,onMainExpire:()=>events.push('main'),onReserveExpire:()=>events.push('reserve')});
 clock.set(479999);assert.equal(runtime.main.duration(30000),1);clock.advance(480000);assert.deepEqual(events,['main']);assert.ok(runtime.main.signal.aborted);
 const reserve=runtime.enterReserve();assert.equal(reserve.deadline,540000);assert.equal(reserve.duration(30000),30000);
 clock.set(539999);assert.equal(reserve.duration(30000),1);clock.advance(540000);assert.ok(reserve.signal.aborted);assert.ok(runtime.overall.signal.aborted);assert.throws(()=>reserve.check(),/deadline/);runtime.close();assert.equal(clock.count(),0);
});
test('early observation/teardown starts its own60s reserve and never extends the absolute cap',()=>{
 const clock=fakeClock(),events=[],runtime=createRuntimeClock({...clock,started:0,onMainExpire:()=>events.push('main'),onReserveExpire:()=>events.push('reserve')});
 clock.set(1000);const reserve=runtime.enterReserve();assert.equal(reserve.deadline,61000);assert.equal(runtime.enterReserve(),reserve);
 clock.advance(61000);assert.deepEqual(events,['reserve']);assert.ok(reserve.signal.aborted);assert.equal(runtime.main.signal.aborted,false);runtime.close();assert.equal(clock.count(),0);
});
for(const boundary of ['before audit','after audit','last response'])test('phase deadline crossing '+boundary+' cannot admit next call or successful result',async t=>{
 const clock=fakeClock(),local=environment(t),fixture=createLocalPackageFixture({observe:()=>{}}),env={PACKAGE_TEST_DB:local.DB,PACKAGE_TEST_BUCKET:local.BUCKET,FIXTURE_EXPIRES_AT:String(Math.floor(Date.now()/1000)+7200)};
 let calls=0,audits=0,expired=0;
 const call=async step=>{calls++;assert.equal(step.phase_deadline,120000);assert.ok(step.phase_signal instanceof AbortSignal);
  const headers={};if(step.method==='POST')Object.assign(headers,{'Origin':LOCAL_ORIGIN,'Content-Type':step.binary?'application/octet-stream':'application/json','X-Demo-Intent':'synthetic-demo'});if(step.operation)headers['X-Demo-Operation']=step.operation;
  const response=await fixture.fetch(new Request(LOCAL_ORIGIN+step.route,{method:step.method,headers,body:step.binary??(step.json?JSON.stringify(step.json):undefined)}),env);
  const result={status:response.status,headers:Object.fromEntries(response.headers),bytes:new Uint8Array(await response.arrayBuffer())};if(boundary==='last response'&&calls===18)clock.set(120000);return result;
 };
 const domainAudit=async()=>{audits++;const value=audit(local.DB);if((boundary==='before audit'&&audits===1)||(boundary==='after audit'&&audits===2))clock.set(120000);return value;};
 await assert.rejects(()=>runPackageProofPhase('first',{call,audit:domainAudit,clock,onDeadline:()=>expired++}),/deadline/);
 assert.equal(calls,boundary==='before audit'?9:boundary==='after audit'?10:18);assert.equal(expired,1);assert.equal(clock.count(),0);
});

test('remaining deadline shortens the same strict teardown wait and never admits forced restart',async()=>{
 const h=teardownHarness({timeoutMs:1,forced:true});await assert.rejects(h.result,/Worker teardown rejected/);assert.equal(h.scheduled(),1);assert.equal(h.starts(),1);assert.equal(h.events[0].reason,'graceful_timeout');
});

test('coincident absolute/reserve timers abort both signals and deliver exactly one cleanup effect',()=>{
 const clock=fakeClock();let callbacks=0,cleanupEffects=0;const runtime=createRuntimeClock({...clock,started:0,onReserveExpire:()=>{callbacks++;cleanupEffects++;}});
 clock.advance(480000);const reserve=runtime.enterReserve();assert.equal(reserve.deadline,runtime.overall.deadline);clock.advance(540000);
 assert.equal(reserve.signal.aborted,true);assert.equal(runtime.overall.signal.aborted,true);assert.equal(callbacks,1);assert.equal(cleanupEffects,1);
 for(const budget of [reserve,runtime.overall])assert.throws(()=>budget.check(),/deadline/);clock.advance(600000);assert.equal(callbacks,1);assert.equal(cleanupEffects,1);runtime.close();
});
test('early reserve expiry cannot redeliver cleanup when the later absolute timer aborts',()=>{
 const clock=fakeClock();let callbacks=0;const runtime=createRuntimeClock({...clock,started:0,onReserveExpire:()=>callbacks++});clock.set(1000);const reserve=runtime.enterReserve();
 clock.advance(61000);assert.equal(callbacks,1);assert.ok(reserve.signal.aborted);assert.equal(runtime.overall.signal.aborted,false);clock.advance(540000);
 assert.ok(runtime.overall.signal.aborted);assert.equal(callbacks,1);runtime.close();
});

// Entirely new synthetic files. These tests never call prepare/execute or a process.
function preparedInputs(t){
 const output=mkdtempSync(path.join(os.tmpdir(),'vxa-permission-boundary-')),moduleRoot=path.join(output,'modules');mkdirSync(moduleRoot);
 const names=['schema.sql','wrangler.json','modules/fixture.mjs','compile.metafile.json'];
 const artifacts=Object.fromEntries(names.map(name=>{const bytes=Buffer.from('synthetic '+name+'\n');writeFileSync(path.join(output,name),bytes,{flag:'wx'});return [name,{sha256:hash(bytes),bytes:bytes.length}];}));
 writeFileSync(path.join(output,'prepared.json'),JSON.stringify({artifacts}),{flag:'wx'});
 for(const name of [...names,'prepared.json'])chmodSync(path.join(output,name),0o444);chmodSync(moduleRoot,0o555);
 const expected=hash(readFileSync(path.join(output,'prepared.json')));
 t.after(()=>{for(const name of ['modules','relocated-modules']){const file=path.join(output,name);if(existsSync(file)&&!lstatSync(file).isSymbolicLink())chmodSync(file,0o700);}rmSync(output,{recursive:true,force:true});});
 return {output,moduleRoot,names:[...names,'prepared.json'],expected};
}
test('prepared inspection records exact string metadata and admits unchanged synthetic boundaries',async t=>{
 const p=preparedInputs(t),before=inspectPreparedPermissions(p.output),calls=[];
 for(const [name,entry] of Object.entries(before)){
  const stat=lstatSync(path.join(p.output,name),{bigint:true});assert.equal(entry.mode_octal,name==='modules'?'0555':'0444');
  for(const key of ['dev','ino','uid','gid','size','ctimeNs','mtimeNs']){assert.equal(typeof entry[key],'string');assert.equal(entry[key],stat[key].toString());}
  assert.ok(BigInt(entry.ctimeNs)>BigInt(Number.MAX_SAFE_INTEGER));
 }
 assert.deepEqual(readPreparedArtifacts(p.expected,p.output).permissions,before);
 const action=name=>atPreparedBoundary(p.expected,observation=>{assert.deepEqual(observation.permissions,before);calls.push(name);return name;},p.output);
 assert.equal(action('migration'),'migration');assert.equal(action('launch1'),'launch1');
 assert.equal(await restartAfterTeardown(async()=>{calls.push('owned-stop');},()=>action('launch2')),'launch2');
 assert.deepEqual(calls,['migration','launch1','owned-stop','launch2']);assert.deepEqual(inspectPreparedPermissions(p.output),before);
});
for(const name of ['modules','schema.sql','wrangler.json','modules/fixture.mjs','compile.metafile.json','prepared.json'])test('prepared verification rejects unchanged-byte permission drift in '+name,t=>{
 const p=preparedInputs(t),file=path.join(p.output,name),before=name==='modules'?null:hash(readFileSync(file));
 readPreparedArtifacts(p.expected,p.output);chmodSync(file,name==='modules'?0o755:0o644);
 if(before)assert.equal(hash(readFileSync(file)),before,'Mode drift need not change bytes.');
 assert.throws(()=>readPreparedArtifacts(p.expected,p.output),/permission drift/);
 let called=0;assert.throws(()=>atPreparedBoundary(p.expected,()=>called++,p.output),/permission drift/);assert.equal(called,0);
});
for(const [name,mode] of [['modules',0o4555],['schema.sql',0o2444],['wrangler.json',0o444|0o001]])test('prepared verification rejects special or executable permission bits on '+name,t=>{
 const p=preparedInputs(t);chmodSync(path.join(p.output,name),mode);assert.throws(()=>readPreparedArtifacts(p.expected,p.output),/permission drift/);
});
test('drift after successful verification fences the next migration and first launch callbacks',t=>{
 for(const boundary of ['migration','launch1']){
  const p=preparedInputs(t);let migrations=0,starts=0;readPreparedArtifacts(p.expected,p.output);
  if(boundary==='launch1')atPreparedBoundary(p.expected,()=>migrations++,p.output);
  chmodSync(path.join(p.output,'modules/fixture.mjs'),0o644);
  assert.throws(()=>atPreparedBoundary(p.expected,()=>boundary==='migration'?migrations++:starts++,p.output),/permission drift/);
  assert.equal(migrations,boundary==='migration'?0:1);assert.equal(starts,0);
 }
});
test('directory drift between launches rejects restart after successful owned teardown',async t=>{
 const p=preparedInputs(t),child=new EventEmitter(),events=[];Object.assign(child,{pid:123456,exitCode:null,signalCode:null});
 let starts=0;atPreparedBoundary(p.expected,()=>starts++,p.output);
 const stop=async()=>{await stopLocalWorker(child,{event:value=>events.push(value),kill:()=>queueMicrotask(()=>child.emit('exit',143,null))});chmodSync(p.moduleRoot,0o755);};
 await assert.rejects(()=>restartAfterTeardown(stop,()=>atPreparedBoundary(p.expected,()=>starts++,p.output)),/permission drift/);
 assert.equal(starts,1);assert.equal(events[0].accepted,true);
});
for(const name of ['schema.sql','wrangler.json','modules/fixture.mjs','compile.metafile.json','prepared.json'])test('prepared verification rejects symlink replacement of '+name+' despite identical target bytes',t=>{
 const p=preparedInputs(t),file=path.join(p.output,name),target=path.join(p.output,'same-bytes');
 writeFileSync(target,readFileSync(file),{flag:'wx'});chmodSync(target,0o444);
 if(name.startsWith('modules/'))chmodSync(p.moduleRoot,0o755);unlinkSync(file);symlinkSync(target,file);if(name.startsWith('modules/'))chmodSync(p.moduleRoot,0o555);
 assert.throws(()=>readPreparedArtifacts(p.expected,p.output),/type drift/);
});
test('prepared verification rejects a symlink module directory and extra module files',t=>{
 const p=preparedInputs(t);renameSync(p.moduleRoot,path.join(p.output,'relocated-modules'));symlinkSync(path.join(p.output,'relocated-modules'),p.moduleRoot);
 assert.throws(()=>readPreparedArtifacts(p.expected,p.output),/type drift/);
 const q=preparedInputs(t);chmodSync(q.moduleRoot,0o755);writeFileSync(path.join(q.moduleRoot,'extra.mjs'),'extra',{flag:'wx'});chmodSync(q.moduleRoot,0o555);
 assert.throws(()=>readPreparedArtifacts(q.expected,q.output));
});
test('prepared boundary rejects changed manifest or artifact bytes and never invokes operation',t=>{
 for(const name of ['prepared.json','schema.sql']){
  const p=preparedInputs(t);let called=0;const file=path.join(p.output,name);chmodSync(file,0o644);appendFileSync(file,' ');chmodSync(file,0o444);
  assert.throws(()=>atPreparedBoundary(p.expected,()=>called++,p.output));assert.equal(called,0);
 }
});
for(const operation of ['migration','launch1','launch2'])test('time-consuming prepared inspection cannot cross main deadline into '+operation,t=>{
 const p=preparedInputs(t),clock=fakeClock(),deadline=createDeadline(120000,{...clock,label:'Main runtime'});let called=0;
 t.after(()=>deadline.close());
 const inspect=(...args)=>{const observation=readPreparedArtifacts(...args);clock.set(120000);return observation;};
 assert.throws(()=>atPreparedBoundary(p.expected,()=>called++,p.output,{deadline,inspect}),/deadline/);assert.equal(called,0);
});
for(const operation of ['migration','launch1','launch2'])test(operation+' command duration is recomputed after prepared inspection',t=>{
 const p=preparedInputs(t),clock=fakeClock(),deadline=createDeadline(120000,{...clock,label:'Main runtime'});let observedTimeout;
 t.after(()=>deadline.close());assert.equal(deadline.duration(PROOF_LIMITS.command_ms),30000);
 const inspect=(...args)=>{const observation=readPreparedArtifacts(...args);clock.set(119999);return observation;};
 atPreparedBoundary(p.expected,()=>{observedTimeout=deadline.duration(PROOF_LIMITS.command_ms);},p.output,{deadline,inspect});assert.equal(observedTimeout,1);
});
