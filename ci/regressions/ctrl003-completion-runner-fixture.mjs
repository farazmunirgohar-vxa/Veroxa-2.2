// This fixture replaces every child_process spawn before loading any runner.
// It cannot authorize or execute SQL, Docker or another external subprocess.
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import * as fs from 'node:fs';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
if(process.env.CTRL003_OFFLINE_RUNNER_FIXTURE!=='SYNTHETIC_ONLY')throw new Error('Explicit offline synthetic fixture required');
const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));let expected,index=1,syntheticOutput,mismatch;const seen=[],races={};
function respond(command,args,options){
 const e=expected?.[index++];
 if(!e||e.command!==command||JSON.stringify(e.args)!==JSON.stringify(args)||(options.cwd??process.cwd())!==e.cwd){mismatch={index:index-1,expected:e,actual:{command,args,cwd:options.cwd??process.cwd()}};throw new Error('Mocked actual runner differs from closed operation contract: '+JSON.stringify(mismatch));}
 const winner=e.output!=='race'||!races[e.value.group];if(e.output==='race')races[e.value.group]=(races[e.value.group]??0)+1;
 const out=syntheticOutput(e,{generation:config.phase.split('/')[0]},winner);seen.push({command,args,status:out.status,synthetic_only:true});return out;
}
cp.spawnSync=(command,args=[],options={})=>{const out=respond(command,args,options);for(const [i,stream]of [[1,'stdout'],[2,'stderr']])if(typeof options.stdio?.[i]==='number')fs.writeSync(options.stdio[i],out[stream]);const decode=s=>options.encoding?out[s]:Buffer.from(out[s]);return {pid:90000001,status:out.status,signal:null,stdout:decode('stdout'),stderr:decode('stderr'),output:[null,decode('stdout'),decode('stderr')]};};
cp.spawn=(command,args=[],options={})=>{const out=respond(command,args,options),child=new EventEmitter();child.pid=90000002;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>true;setImmediate(()=>{for(const [i,stream]of [[1,'stdout'],[2,'stderr']])if(typeof options.stdio?.[i]==='number')fs.writeSync(options.stdio[i],out[stream]);else child[stream].emit('data',Buffer.from(out[stream]));child.emit('close',out.status,null);});return child;};
syncBuiltinESMExports();
const contract=await import('./ctrl003-completion-phase-contract.mjs');({syntheticOutput}=await import('./ctrl003-completion-phase-fixture.mjs'));const bindings=contract.runtimeBindings(config.identity);bindings.containers=config.containers;expected=contract.suiteOperations(config.phase,bindings);
Object.assign(process.env,{TEST_DATABASE_URL:'postgresql://postgres@127.0.0.1:5432/ctrl003_ci',CTRL001_DISPOSABLE_DATABASE:'YES',CTRL001_ISOLATED_CLUSTER:'YES',CTRL002_DISPOSABLE_DATABASE:'YES',CTRL002_ISOLATED_CLUSTER:'YES',CTRL003_DISPOSABLE_DATABASE:'YES',CTRL003_ISOLATED_CLUSTER:'YES',CTRL001_POSTGRES_SERVICE_CONTAINER_ID:config.containers[config.phase.split('/')[0]],CTRL003_POSTGRES_SERVICE_CONTAINER_ID:config.containers[config.phase.split('/')[0]],CTRL003_PROCESS_EVIDENCE_DIR:config.capture_dir});
let thrown;process.argv[1]=expected[0].args.at(-1);
try{await import('file://'+expected[0].args.at(-1));}catch(error){thrown=error;}
if(mismatch)throw new Error(JSON.stringify(mismatch));
if(config.phase==='original/test-ctrl003-postgres.mjs'){if(!thrown?.message.includes('statement unexpectedly succeeded; expected /23514:.*contradictory/'))throw thrown??new Error('Original counterexample was not reached');}else if(thrown)throw thrown;
if(index!==expected.length)throw new Error(`Expected ${expected.length-1} mocked calls; observed ${index-1}`);
fs.writeFileSync(config.output,JSON.stringify({schema:'CTRL003_MOCKED_RUNNER_CONTRACT/v1',phase:config.phase,observed:seen,sql_executed:false,docker_executed:false,external_subprocesses_executed:false}));console.log('MOCKED_RUNNER_CONTRACT_COMPLETE '+config.phase);
