// Pure isolated proposal regression checks. Never imports/executes the runtime driver,
// Wrangler, application code, launcher, SQL, network or process control.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {EventEmitter} from 'node:events';
import {inspect} from 'node:util';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const source=fs.readFileSync(path.join(here,'proposed-runtime.mjs'),'utf8');
const begin='// BEGIN ISOLATABLE SUPERVISOR LIFETIME',end='// END ISOLATABLE SUPERVISOR LIFETIME';
assert.equal(source.split(begin).length,2);assert.equal(source.split(end).length,2);
const block=source.slice(source.indexOf(begin)+begin.length,source.indexOf(end));
const finishStart=source.indexOf(" put('sequence-and-audit-pass.json'");
assert.ok(finishStart>0);
const finish=source.slice(finishStart,source.indexOf('}catch(e){fail(e);',finishStart));
assert.match(finish,/provisional_stage_result:true/);assert.match(finish,/stageChecksComplete=true;assert.ok\(!fatal/);
const cli=fs.readFileSync(path.join(here,'../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/node_modules/wrangler/wrangler-dist/cli.js'),'utf8');
assert.equal(createHash('sha256').update(cli).digest('hex'),'fc1aa72afc91906759a3555e76e6dae1b13504f71dec6d3bbfa0fe24c351ebd7');
assert.match(cli,/case "error":\s+this\.handleErrorEvent\(event\);/);
assert.match(cli,/event\.source === "ConfigController" && event\.cause instanceof ParseError\) \{\s+logger\.error\(event\.cause\);/);
const bundlerBranch=cli.slice(cli.indexOf('} else if (event.source === "BundlerController") {'),cli.indexOf('async teardown() {',cli.indexOf('} else if (event.source === "BundlerController") {')));
assert.match(bundlerBranch,/logBuildFailure\(event\.cause\.errors, event\.cause\.warnings\)/);
assert.match(bundlerBranch,/logger\.error\(event\.cause\.message\)/);
assert.match(source,/observeControllerErrors\(dev,label\);\s+const reload=/);
assert.match(source,/dev\.on\('reloadComplete',event=>observeReload\(event,label,reloadState,resolveReload\)\)/);
const results=[];
function fixture({failWrites=false}={}){
 const files=new Map(),stderr=[],signals=[];const process=new EventEmitter();process.exitCode=0;
 let duringPut;
 const put=(name,value)=>{
  if(failWrites)throw new Error('Mock evidence storage failure.');
  assert.ok(!files.has(name),'Exclusive mock evidence write');files.set(name,JSON.stringify(value));
  duringPut?.(name);
 };
 const mockFs={appendFileSync(p,bytes){if(failWrites)throw new Error('Mock evidence storage failure.');const name=path.basename(p);files.set(name,(files.get(name)??'')+bytes);},writeSync(fd,bytes){assert.equal(fd,2);stderr.push(bytes);}};
 const context=vm.createContext({assert,fs:mockFs,OUT:'/mock-only',put,inspect,process,AbortController,Error,Reflect,Date,JSON,Boolean});
 vm.runInContext(block+`\nglobalThis.hooks={fail,observeControllerErrors,observeReload,setChild(value){activeChild=value;},fatal(){return fatal;},aborted(){return abort.signal.aborted;},setActive(value){activeDev=value;},checkDispatch(){assert.ok(!fatal);}};`,context,{timeout:1000});
 return {context,hooks:context.hooks,files,stderr,signals,process,put,
  finish(){vm.runInContext(finish,context,{timeout:1000});},
  duringPut(fn){duringPut=fn;},
  exit(){process.emit('beforeExit');process.emit('exit',process.exitCode??0);},
  lifetime(){return JSON.parse(files.get('process-lifetime.json'));}};
}
function test(name,fn){fn();results.push({name,result:'PASS'});}
function event(source,reason='exact reason',cause=new Error('exact cause')){return {type:'error',source,reason,cause,data:{fixture:'synthetic',nested:{number:7}}};}
function mockVendor(f){return {calls:[],dispatch(e){this.calls.push(e);assert.equal(f.process.exitCode,1);assert.equal(f.hooks.aborted(),true);assert.ok(f.files.has('fatal.json'));return 'vendor-result';}};}
for(const source of ['ConfigController','BundlerController','ProxyController'])test(source+' logged-only error is fatal before vendor handling',()=>{
 const f=fixture(),dev=mockVendor(f),e=event(source);f.hooks.observeControllerErrors(dev,'test-stage');
 assert.equal(dev.dispatch(e),'vendor-result');assert.equal(dev.calls.length,1);assert.equal(dev.calls[0],e);
 assert.match(f.files.get('fatal.json'),new RegExp(source));assert.match(f.files.get('fatal.json'),/exact reason/);assert.match(f.files.get('fatal.json'),/exact cause/);f.exit();assert.equal(f.lifetime().status,'FAIL');
});
test('non-error dispatch preserves receiver, event and return without failure',()=>{
 const f=fixture(),e={type:'configUpdate'},dev={calls:[],dispatch(value){assert.equal(this,dev);this.calls.push(value);return 19;}};
 f.hooks.observeControllerErrors(dev,'test');assert.equal(dev.dispatch(e),19);assert.deepEqual(dev.calls,[e]);assert.equal(f.hooks.fatal(),undefined);assert.equal(f.files.size,0);
});
test('vendor dispatch throw is preserved and latched',()=>{
 const f=fixture(),error=new Error('vendor throw'),dev={dispatch(){throw error;}};f.hooks.observeControllerErrors(dev,'test');
 assert.throws(()=>dev.dispatch({type:'configUpdate'}),e=>e===error);assert.equal(f.process.exitCode,1);assert.match(f.files.get('fatal.json'),/vendor throw/);
});
test('first failure immutable; later failure retained; active client cancelled only once',()=>{
 const f=fixture(),calls=[];f.hooks.setChild({kill(signal){calls.push(signal);}});
 f.hooks.fail(new Error('first'));const first=f.files.get('fatal.json');f.hooks.fail(new Error('second'));
 assert.equal(f.files.get('fatal.json'),first);assert.match(f.files.get('fatal-events.jsonl'),/second/);assert.deepEqual(calls,['SIGTERM']);assert.throws(()=>f.hooks.checkDispatch());
});
test('late logged-only controller error overrides serialized stage pass and exit0',()=>{
 const f=fixture();f.finish();assert.ok(f.files.has('sequence-and-audit-pass.json'));
 const dev=mockVendor(f);f.hooks.observeControllerErrors(dev,'already-torn-down');dev.dispatch(event('BundlerController','late build failure'));
 f.exit();assert.equal(f.process.exitCode,1);assert.equal(f.lifetime().status,'FAIL');assert.equal(JSON.parse(f.files.get('fatal.json')).overrides_any_stage_pass,true);
});
test('late second reload overrides stage pass and resolves readiness only once',()=>{
 const f=fixture(),state={count:0},ready=[];f.hooks.observeReload({type:'reloadComplete'},'stage',state,e=>ready.push(e));f.finish();
 f.hooks.observeReload({type:'reloadComplete',extra:true},'stage',state,e=>ready.push(e));f.exit();assert.equal(ready.length,1);assert.equal(f.process.exitCode,1);assert.equal(f.lifetime().status,'FAIL');assert.match(f.files.get('fatal.json'),/reloads: 2/);
});
test('failure during success serialization cannot complete with exit0',()=>{
 const f=fixture();f.duringPut(name=>{if(name==='sequence-and-audit-pass.json')f.hooks.fail(new Error('during serialization'));});
 assert.throws(()=>f.finish(),/Failure during stage-result serialization/);f.exit();assert.equal(f.process.exitCode,1);assert.equal(f.lifetime().status,'FAIL');
});
test('clean complete stages receive provisional clean lifetime receipt',()=>{
 const f=fixture();f.finish();f.exit();assert.equal(f.process.exitCode,0);assert.equal(f.lifetime().status,'CLEAN_EXIT_PENDING_LAUNCHER_REVIEW');assert.equal(f.lifetime().stage_pass_is_not_terminal_acceptance,true);
});
test('incomplete lifetime fails even with exit0',()=>{
 const f=fixture();f.exit();assert.equal(f.process.exitCode,1);assert.equal(f.lifetime().status,'FAIL');
});
test('active DevEnv at exit prevents clean lifetime acceptance',()=>{
 const f=fixture();f.finish();f.hooks.setActive({mock:true});f.exit();assert.equal(f.process.exitCode,1);assert.equal(f.lifetime().active_dev,true);
});
test('fatal evidence storage failure remains nonzero with captured stderr',()=>{
 const f=fixture({failWrites:true});f.hooks.fail(new Error('storage must not bless success'));f.exit();assert.equal(f.process.exitCode,1);assert.ok(f.stderr.length>=2);assert.match(f.stderr.join(''),/FATAL/);
});
test('uncaught monitor records without replacing default uncaught handler',()=>{
 const f=fixture();assert.equal(f.process.listenerCount('uncaughtException'),0);assert.equal(f.process.listenerCount('unhandledRejection'),0);
 f.process.emit('uncaughtExceptionMonitor',new Error('unhandled rejection'), 'unhandledRejection');assert.equal(f.process.exitCode,1);assert.match(f.files.get('fatal.json'),/unhandledRejection/);
});
test('beforeExit restores nonzero from the immutable fatal latch',()=>{
 const f=fixture();f.hooks.fail(new Error('first'));f.process.exitCode=0;f.process.emit('beforeExit');assert.equal(f.process.exitCode,1);f.exit();assert.equal(f.lifetime().required_exit_code,1);
});
console.log(JSON.stringify({status:'PASS_ISOLATED_SUPERVISOR_REGRESSIONS',tests:results.length,results,
 extraction:'Exact marked lifetime block and exact final stage-result serialization from revised driver; mocked process/filesystem/vendor only. Driver and application modules never imported or executed.',
 static_pinned_route_checks:'Config parse and Bundler build errors route through dispatch and may be logged without external error emission; pinned CLI hash verified.',
 source_sha256:createHash('sha256').update(source).digest('hex'),
 lifetime_block_sha256:createHash('sha256').update(block).digest('hex'),
 final_serialization_sha256:createHash('sha256').update(finish).digest('hex')},null,2));
