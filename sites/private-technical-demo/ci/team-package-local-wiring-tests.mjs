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
import {runtimePlan,childEnvironment,OUTPUT,stopLocalWorker,restartAfterTeardown} from './team-package-local-runner.mjs';
import {LOCAL_ORIGIN,LOCAL_OWNER,LOCAL_TEAM,LOCAL_IMAGE,UPLOAD_OPERATION,PROOF_LIMITS,DOMAIN_TABLES} from './team-package-local-constants.mjs';
import {environment} from './synthetic-storage.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const audit=db=>{const values=DOMAIN_TABLES.map(name=>({name,rows:db.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()}));return {sha256:hash(JSON.stringify(values)),counts:Object.fromEntries(values.map(v=>[v.name,v.rows.length]))};};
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
 const config=JSON.parse(readFileSync(new URL('./team-package-local-wrangler.json',import.meta.url)));assert.equal(config.no_bundle,true);assert.equal(config.main,'fixture.mjs');assert.equal(config.dev.ip,'127.0.0.1');assert.equal(config.send_metrics,false);
 assert.equal(config.d1_databases.length,1);assert.equal(config.d1_databases[0].remote,false);assert.equal(config.r2_buckets.length,1);assert.equal(config.r2_buckets[0].remote,false);assert.equal(config.account_id,undefined);assert.equal(config.services,undefined);assert.equal(config.routes,undefined);
});
test('fixture constants and runtime code remain outside the production import graph',()=>{
 const root=fileURLToPath(new URL('../',import.meta.url)),visited=new Set();
 function visit(file){file=path.resolve(root,file);if(visited.has(file))return;assert.ok(!file.includes('/ci/'));visited.add(file);const source=readFileSync(file,'utf8');assert.ok(!source.includes(LOCAL_OWNER));assert.ok(!source.includes(LOCAL_TEAM));
  for(const match of source.matchAll(/\b(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g)){if(!match[1].startsWith('.'))continue;const target=path.resolve(path.dirname(file),match[1]);const found=[target,target+'.ts',target+'.tsx',target.replace(/\.mjs$/,'.mts')].find(existsSync);assert.ok(found);visit(found);}}
 for(const file of ['app/team/package/route.ts','app/onboarding/route.ts','build/sites-worker.ts'])visit(file);
});
function teardownHarness({code=0,signal=null,already=false,unsolicited=false,forced=false,deliveryError=false}={}){
 const child=new EventEmitter();Object.assign(child,{pid:123456,exitCode:already?code:null,signalCode:already?signal:null});
 const events=[],signals=[];let timer,starts=1;
 const stop=()=>stopLocalWorker(child,{event:value=>events.push(value),schedule:callback=>{timer=callback;return 1;},cancel:()=>{},kill:(pid,sent)=>{
  signals.push({pid,signal:sent});if(deliveryError)throw Error('Synthetic missing process.');
  if(sent==='SIGKILL'){child.emit('exit',code,signal);return;}
  if(unsolicited)child.emit('exit',code,signal);
  else if(forced)queueMicrotask(()=>timer());
  else queueMicrotask(()=>child.emit('exit',code,signal));
 }});
 const result=restartAfterTeardown(stop,()=>{starts++;return 'second-start';});
 return {result,events,signals,starts:()=>starts};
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
