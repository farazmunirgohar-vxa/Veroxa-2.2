// Test-driver isolation and log fence. Importing this module starts nothing.
import assert from 'node:assert/strict';
import path from 'node:path';
import {LOCAL_ORIGIN,PROOF_LIMITS} from './team-package-local-constants.mjs';
// Configuration is supplied by a newly admitted task, never by a stale source date
// or ambient environment. Validation is pure; importing this module starts nothing.
export function preparationScope(config){
 assert.ok(config&&Object.getPrototypeOf(config)===Object.prototype,'Explicit preparation task configuration is required.');
 assert.deepEqual(Object.keys(config).sort(),['admittedAt','expiresAt','taskId','taskRoot']);
 assert.match(config.taskId,/^[a-z0-9][a-z0-9-]{7,95}$/,'Invalid preparation task ID.');
 assert.equal(typeof config.taskRoot,'string');
 assert.equal(path.resolve(config.taskRoot),config.taskRoot,'Preparation task root must be normalized and absolute.');
 assert.match(config.taskRoot,/^(?:\/workspace\/scratch|\/root\/veroxa-runtime)\/[A-Za-z0-9_-]+\/[a-z0-9][a-z0-9-]{7,95}$/,'Preparation task root must be an exclusive directory under a configured project anchor.');
 assert.equal(path.basename(config.taskRoot),config.taskId,'Preparation task root/ID mismatch.');
 const utc=value=>{assert.equal(typeof value,'string');assert.match(value,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/,'Preparation times must be exact UTC seconds.');
  const time=Date.parse(value);assert.ok(Number.isSafeInteger(time)&&time>=0,'Invalid preparation time.');assert.equal(new Date(time).toISOString(),value.replace('Z','.000Z'),'Invalid preparation calendar time.');return time;};
 const admitted=utc(config.admittedAt),cap=utc(config.expiresAt),duration=cap-admitted;
 assert.ok(duration>PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms&&duration<=7200000,'Preparation task lifetime must exceed runtime reserve and be at most two hours.');
 return Object.freeze({...config});
}
// Select a finite fixture lifetime before preparation creates any output.
export function preparationExpiry(config,now=Date.now()){
 const scope=preparationScope(config);
 assert.ok(Number.isSafeInteger(now)&&now>=0,'Preparation time must be finite safe milliseconds.');
 assert.ok(now>=Date.parse(scope.admittedAt),'Preparation task is not yet effective.');
 const cap=Date.parse(scope.expiresAt),expiry=Math.min(Math.floor(now/1000)+7200,cap/1000);
 assert.ok(expiry*1000-now>PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms,'Prepared fixture expired or insufficient remaining time.');
 return expiry;
}
export function verifyPreparationScope(config,manifest,now=Date.now()){
 const scope=preparationScope(config);preparationExpiry(scope,now);
 assert.deepEqual(manifest.preparation_scope,scope,'Prepared task configuration changed.');
 assert.ok(Number.isSafeInteger(manifest.expiry)&&manifest.expiry<=Date.parse(scope.expiresAt)/1000,'Prepared fixture exceeds admitted expiry.');
 assert.ok(manifest.expiry*1000-now>PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms,'Prepared fixture expired or insufficient remaining time.');
 return scope;
}
export function isolatedPaths(config,output){
 const scope=preparationScope(config),expected=path.join(scope.taskRoot,'prepared');
 output??=expected;assert.equal(path.resolve(output),expected,'Only this explicitly admitted fresh task directory is allowed.');
 const moduleRoot=path.join(output,'modules');
 const result={output,moduleRoot,bundle:path.join(moduleRoot,'fixture.mjs'),config:path.join(output,'wrangler.json'),schema:path.join(output,'schema.sql'),
  state:path.join(output,'state'),runtimeLog:path.join(output,'runtime.log'),registry:path.join(output,'registry'),miniflareRegistry:path.join(output,'miniflare-registry'),
  xdg:path.join(output,'xdg-config'),tools:path.join(output,'runtime-tools'),tmp:path.join(output,'tmp'),reviews:path.join(scope.taskRoot,'writer-evidence')};
 for(const [name,file] of Object.entries(result))if(!['output','moduleRoot','bundle'].includes(name))assertOutsideModule(moduleRoot,file);
 return result;
}
export function assertOutsideModule(moduleRoot,file){
 const relative=path.relative(path.resolve(moduleRoot),path.resolve(file));
 assert.ok(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative),'Output entered watched module root: '+file);
}
// Continuous across readiness and requests; generic update-ready is never readiness.
export function createRuntimeLogFence({onReady=()=>{},onFailure=()=>{},onObservation=()=>{}}={}){
 let pending='',ready=false,failure=null,starts=0;
 const fail=reason=>{if(!failure){failure=Error(reason);onFailure(failure);}};
 function line(value){
  value=value.replace(/\x1b\[[0-9;]*m/g,'');
  if(value.includes('Reloading local server')||value.includes('Local server updated and ready'))fail('Unexpected internal Worker reload: '+value);
  if(value.includes('Starting local server')){starts++;if(starts>1)fail('Unexpected additional internal local server initialization.');}
  const marker='Ready on '+LOCAL_ORIGIN;
  if(value.includes(marker)&&new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:\\s|$)').test(value)){
   if(ready)fail('Unexpected repeated strict readiness marker.');
   else if(!failure){ready=true;onReady();}
  }
  const tag='VXA_LOCAL_PROOF ',index=value.indexOf(tag);
  if(index!==-1){try{onObservation(JSON.parse(value.slice(index+tag.length)));}catch(error){fail('Malformed proof observation: '+String(error));}}
 }
 return {push(chunk){pending+=chunk.toString();if(pending.length>131072&&!pending.includes('\n')){fail('Oversized unterminated runtime log line.');pending='';return;}
  let index;while((index=pending.indexOf('\n'))!==-1){line(pending.slice(0,index));pending=pending.slice(index+1);}},
  flush(){if(pending){line(pending);pending='';}},check(){if(failure)throw failure;},get ready(){return ready;},get failure(){return failure;},get internalStartLogCount(){return starts;}};
}

// Absolute deadlines fence both active waits and post-await completion. Test clocks
// exercise these same primitives without a listener, command, schema or HTTP.
export function boundedDuration(cap,deadlines,{now=Date.now}={}){
 assert.ok(Number.isFinite(cap)&&cap>0);assert.ok(deadlines.length&&deadlines.every(Number.isFinite));
 const duration=Math.min(cap,...deadlines.map(deadline=>deadline-now()));assert.ok(duration>0,'Applicable deadline exhausted.');return duration;
}
export function createDeadline(deadline,{label='Operation',now=Date.now,schedule=setTimeout,cancel=clearTimeout,onExpire=()=>{}}={}){
 assert.ok(Number.isFinite(deadline));const controller=new AbortController();let timer;
 const expire=()=>{if(!controller.signal.aborted){const error=Error(label+' deadline exhausted.');controller.abort(error);onExpire(error);}};
 timer=schedule(expire,Math.max(0,deadline-now()));
 return {deadline,signal:controller.signal,check(){if(now()>=deadline)expire();controller.signal.throwIfAborted();},
  duration(cap,...otherDeadlines){this.check();return boundedDuration(cap,[deadline,...otherDeadlines],{now});},close(){cancel(timer);}};
}
export function createRuntimeClock({started=Date.now(),now=Date.now,schedule=setTimeout,cancel=clearTimeout,onMainExpire=()=>{},onReserveExpire=()=>{},onReserveBegin=()=>{}}={}){
 const options={now,schedule,cancel};let reserve,delivered=false;
 const deliverReserve=error=>{if(delivered)return;delivered=true;onReserveExpire(error);};
 const overall=createDeadline(started+PROOF_LIMITS.runtime_ms+PROOF_LIMITS.reserve_ms,{...options,label:'Absolute runtime/reserve',onExpire:deliverReserve});
 const enterReserve=()=>{if(!reserve){main.close();reserve=createDeadline(Math.min(overall.deadline,now()+PROOF_LIMITS.reserve_ms),{...options,label:'Observation/teardown reserve',onExpire:deliverReserve});onReserveBegin(reserve);}return reserve;};
 const main=createDeadline(started+PROOF_LIMITS.runtime_ms,{...options,label:'Main runtime',onExpire:error=>{enterReserve();onMainExpire(error);}});
 return {main,overall,enterReserve,close(){main.close();reserve?.close();overall.close();}};
}
