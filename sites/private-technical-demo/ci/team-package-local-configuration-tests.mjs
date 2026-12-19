// Pure controlled-clock regressions; no filesystem writes or process/runtime start.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {PROOF_LIMITS} from './team-package-local-constants.mjs';
import {preparationScope,preparationExpiry,verifyPreparationScope,isolatedPaths} from './team-package-local-isolation.mjs';
import {runtimePlan,childEnvironment,prepare,execute,verifyPrepared,afterVerifiedProofLoad} from './team-package-local-runner.mjs';
const taskConfig=Object.freeze({taskId:'synthetic-preparation-task',taskRoot:'/workspace/scratch/synthetic-tests/synthetic-preparation-task',admittedAt:'2030-01-01T00:00:00Z',expiresAt:'2030-01-01T02:00:00Z'});
const OUTPUT=isolatedPaths(taskConfig).output;
test('explicit secure task roots preserve exact context, task, output and expiry binding',()=>{
 const secure={...taskConfig,taskRoot:'/root/veroxa-runtime/synthetic-tests/'+taskConfig.taskId};
 assert.deepEqual(preparationScope(secure),secure);
 assert.equal(isolatedPaths(secure).output,secure.taskRoot+'/prepared');
 assert.equal(preparationExpiry(secure,Date.parse('2030-01-01T00:30:00Z')),Date.parse(secure.expiresAt)/1000);
 for(const root of ['/root/'+taskConfig.taskId,'/root/veroxa-runtime-evil/synthetic-tests/'+taskConfig.taskId,
  '/root/veroxa-runtime/synthetic.tests/'+taskConfig.taskId,'/root/veroxa-runtime/synthetic-tests/../'+taskConfig.taskId,
  '/root/veroxa-runtime/synthetic-tests/'+taskConfig.taskId+'/', '/root/veroxa-runtime/synthetic-tests/other-task-name'])
  assert.throws(()=>preparationScope({...secure,taskRoot:root}));
 const old={preparation_scope:taskConfig,expiry:Date.parse(taskConfig.expiresAt)/1000};
 assert.throws(()=>verifyPreparationScope(secure,old,Date.parse('2030-01-01T00:30:00Z')),/configuration changed/);
});
test('preparation uses explicit task configuration and rejects missing, mismatched or unsafe roots',()=>{
 assert.equal(OUTPUT,path.join(taskConfig.taskRoot,'prepared'));
 assert.deepEqual(preparationScope(taskConfig),taskConfig);assert.ok(Object.isFrozen(preparationScope(taskConfig)));
 for(const invalid of [undefined,null,{}, {...taskConfig,extra:true},{...taskConfig,taskId:'short'},
  {...taskConfig,taskRoot:'/tmp/synthetic-preparation-task'}, {...taskConfig,taskRoot:'/workspace/scratch/a/../synthetic-preparation-task'},
  {...taskConfig,taskRoot:'/workspace/scratch/synthetic-tests/other-task-name'}])assert.throws(()=>preparationScope(invalid));
 for(const old of ['/workspace/scratch/a8298fbb1e0f/isolation-20261018T2225Z/prepared','/workspace/scratch/ebe0ee8ccbea/fresh-candidate-20261020T0100Z/prepared',taskConfig.taskRoot])assert.throws(()=>isolatedPaths(taskConfig,old),/fresh task directory/);
});
test('new finite task configuration works after the historical fixed cap, with no outputs',()=>{
 const now=Date.parse('2030-01-01T00:30:00Z'),expiry=preparationExpiry(taskConfig,now);
 assert.equal(expiry,Date.parse(taskConfig.expiresAt)/1000);assert.ok(expiry*1000<=now+7200000);
});
test('task configuration rejects overlong, reversed, invalid UTC and insufficient lifetimes',()=>{
 for(const expiresAt of ['2030-01-01T02:00:01Z','2029-12-31T23:59:59Z','2030-02-30T00:00:00Z','2030-01-01T01:00:00+00:00','2030-01-01T00:09:00Z'])assert.throws(()=>preparationScope({...taskConfig,expiresAt}));
 assert.throws(()=>preparationExpiry(taskConfig,Date.parse(taskConfig.admittedAt)-1),/not yet effective/);
});
for(const now of [NaN,Infinity,-Infinity,Number.MAX_SAFE_INTEGER+1,-1])test('preparation rejects invalid time '+String(now),()=>{
 assert.throws(()=>preparationExpiry(taskConfig,now),/finite safe milliseconds/);
});
test('preparation rejects expiry and insufficient full runtime reserve before creating outputs',()=>{
 const cap=Date.parse(taskConfig.expiresAt),required=PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms;
 for(const now of [cap+1,cap,cap-required,cap-required+1])assert.throws(()=>preparationExpiry(taskConfig,now),/expired or insufficient/);
 assert.equal(preparationExpiry(taskConfig,cap-required-1),cap/1000);
});
test('prepared scope cannot be rebound, extended or replayed after expiry',()=>{
 const now=Date.parse('2030-01-01T00:30:00Z'),manifest={preparation_scope:taskConfig,expiry:Date.parse(taskConfig.expiresAt)/1000};
 assert.deepEqual(verifyPreparationScope(taskConfig,manifest,now),taskConfig);
 for(const changed of [{...manifest,preparation_scope:{...taskConfig,taskId:'different-synthetic-task'}},{...manifest,expiry:manifest.expiry+1},{...manifest,expiry:NaN},{...manifest,expiry:manifest.expiry+0.1}])assert.throws(()=>verifyPreparationScope(taskConfig,changed,now));
 assert.throws(()=>verifyPreparationScope(taskConfig,manifest,Date.parse(taskConfig.expiresAt)),/expired or insufficient/);
});
test('runner requires task configuration before commands, files or provider-capable imports',async()=>{
 assert.throws(()=>runtimePlan());assert.throws(()=>childEnvironment());assert.throws(()=>verifyPrepared('a'.repeat(64)));
 await assert.rejects(()=>prepare());await assert.rejects(()=>execute('a'.repeat(64)));
 const plan=runtimePlan(taskConfig),env=childEnvironment(taskConfig),paths=isolatedPaths(taskConfig);
 assert.ok(plan.migration.includes(paths.config));assert.ok(plan.migration.includes(paths.state));assert.ok(plan.migration.includes('--local'));assert.ok(!plan.migration.includes('--remote'));
 assert.ok(plan.launch.includes(paths.config));assert.ok(plan.launch.includes('--no-bundle'));assert.ok(plan.launch.includes('127.0.0.1'));
 assert.equal(env.XDG_CONFIG_HOME,paths.xdg);assert.equal(env.TMPDIR,paths.tmp);assert.equal(env.WRANGLER_SEND_METRICS,'false');
 assert.ok(Object.keys(env).every(key=>!/(TOKEN|SECRET|PASSWORD|API_KEY|CREDENTIAL)/i.test(key)));
});
test('delayed proof loading revalidates full candidate before first execution effect',async()=>{
 for(const change of ['expiry','insufficient-reserve','source','permissions','valid']){
  let now=Date.parse('2030-01-01T00:30:00Z'),source='exact-source',mode='0444',release,checks=0,effects=0;
  const manifest={preparation_scope:taskConfig,expiry:Date.parse(taskConfig.expiresAt)/1000},expected='a'.repeat(64),events=[];
  const pending=afterVerifiedProofLoad(expected,taskConfig,()=>{events.push('first-effect');effects++;return 'continued';},{
   loadProof:()=>{events.push('load-begin');return new Promise(resolve=>{release=()=>{events.push('load-end');resolve({});};});},
   verify:(received,scope)=>{events.push('verify');checks++;assert.equal(received,expected);verifyPreparationScope(scope,manifest,now);assert.equal(source,'exact-source');assert.equal(mode,'0444');},
  });
  assert.equal(checks,1);assert.equal(effects,0);assert.deepEqual(events,['verify','load-begin']);
  if(change==='expiry')now=Date.parse(taskConfig.expiresAt);
  if(change==='insufficient-reserve')now=Date.parse(taskConfig.expiresAt)-PROOF_LIMITS.runtime_ms-PROOF_LIMITS.reserve_ms;
  if(change==='source')source='changed-source';
  if(change==='permissions')mode='0644';
  release();
  if(change==='valid'){assert.equal(await pending,'continued');assert.equal(effects,1);assert.deepEqual(events,['verify','load-begin','load-end','verify','first-effect']);}
  else{await assert.rejects(pending);assert.equal(effects,0);assert.deepEqual(events,['verify','load-begin','load-end','verify']);}
  assert.equal(checks,2);
 }
});
test('proof loading failure never reaches a first execution effect',async()=>{
 let effects=0,checks=0;
 await assert.rejects(afterVerifiedProofLoad('a'.repeat(64),taskConfig,()=>{effects++;},{loadProof:async()=>{throw Error('Fictional load failure');},verify:()=>{checks++;}}),/Fictional load failure/);
 assert.equal(checks,1);assert.equal(effects,0);
});
