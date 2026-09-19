import * as fs from 'node:fs';
import {join,resolve,dirname,isAbsolute,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {createBoundaryCapture,transportEvidence,cleanupDisposable,verifySuiteInventory} from './test-ctrl003-r1-runtime.mjs';
import {IMAGE,PHASES,SQL_PHASES,canonical,sha,parseCtrl004Fingerprint,parseCtrl004FingerprintEvidence,compareCtrl004FingerprintEvidence,validateGrant,verifyPhaseOrder,validateSourceTree,validateSourceManifestReservation} from '../ci/regressions/ctrl004-runtime-contract.mjs';
import {verifyCtrl004Evidence,decodeCtrl004Evidence,validateAuthorityTransportReservation,readAuthorityResponseBody} from '../ci/regressions/ctrl004-evidence.mjs';
import {verifyBootstrapCapture,BOOTSTRAP_DENIALS,DENIAL_CASES,DENIAL_DATABASE,DENIAL_FIXTURE,denialVariables,parseDenialState} from '../ci/regressions/ctrl004-source-contract.mjs';
export function verifyBootstrapResult(r,id){return verifyBootstrapCapture(r,id);}
// Called only from the admitted checksum-conflict phase. Dependencies below are
// the runner's guarded operations; this module never accepts caller SQL or paths.
export function runBootstrapDenialSuite({vars,sql,run,ok,marker,container,save}){
 const fixture=(action,id='NONE',target=DENIAL_DATABASE)=>{
  const r=ok('psql',sql(DENIAL_FIXTURE,{denial_action:action,denial_case:id},target),{timeout:60000});
  if(!['state','primary-state'].includes(action))marker(r,'ctrl004-denial-'+action+'-ok');return r;
 };
 const state=target=>parseDenialState(fixture(target==='ctrl003_ci'?'primary-state':'state','NONE',target).stdout);
 const primary=state('ctrl003_ci'),rows=[];
 const conn=['--host','127.0.0.1','--port','5432','--username','postgres','--no-password','--maintenance-db','postgres'];
 save('bootstrap-denials.json',{status:'STARTED',database:DENIAL_DATABASE,cases:rows,positive_install_phase:'install',task_state_claim:'NONE'});
 ok('docker',['exec',container,'createdb',...conn,'--template','ctrl003_ci',DENIAL_DATABASE],{timeout:60000});
 fixture('init');const restored=state(DENIAL_DATABASE);
 for(const id of DENIAL_CASES){
  const row={id,status:'STARTED'};rows.push(row);
  try{
   fixture('setup',id);row.baseline=state(DENIAL_DATABASE);
   const r=run('psql',sql('bootstrap_ctrl004.psql',denialVariables(vars,id),DENIAL_DATABASE),{timeout:60000});verifyBootstrapResult(r,id);
   row.after=state(DENIAL_DATABASE);if(row.after!==row.baseline)throw Error('denial or no-op changed protected state: '+id);
   fixture('release');fixture('restore',id);row.restored=state(DENIAL_DATABASE);if(row.restored!==restored)throw Error('denial fixture did not restore original state: '+id);row.status='COMPLETE';
  }catch(error){row.status='FAILED';row.error=error.message;throw error;}
  finally{save('bootstrap-denials.json',{status:row.status==='FAILED'?'FAILED':'STARTED',database:DENIAL_DATABASE,cases:rows,positive_install_phase:'install',task_state_claim:'NONE'});}
 }
 ok('docker',['exec',container,'dropdb',...conn,DENIAL_DATABASE],{timeout:60000});fixture('absent','NONE','postgres');
 if(state('ctrl003_ci')!==primary)throw Error('denial suite changed primary protected state');
 save('bootstrap-denials.json',{status:'COMPLETE',database:DENIAL_DATABASE,cases:rows,positive_install_phase:'install',clone_absent:true,primary_unchanged:true,task_state_claim:'NONE'});
 // On any throw the enclosing runner enters its existing unconditional reserved
 // container removal/absence path, which also disposes the clone without new work.
 return true;
}
import {orderRecords,operationCounts,verifyRequiredOperations} from '../ci/regressions/ctrl004-operations.mjs';
// This is the exact predecessor verifier used by the live runner. Keeping the
// call boundary exported lets regressions replay captured runtime evidence
// through the same path instead of testing only the underlying helper.
export function verifyLivePredecessorOperations({name,script,binding,records,read}){
 const scripts=['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'];
 if(name!=='predecessor-00'+(scripts.indexOf(script)+1))throw Error('closed live predecessor phase');
 verifySuiteInventory('repaired/'+script,records);
 return verifyRequiredOperations(name,binding,records,read);
}
// Closed resource reservation surrounds the unchanged live authority adapter.
// Every caller (main runner and all predecessor preload/direct-FD paths) reaches
// this same CLI boundary. No authority, time, HTTP, or grant-parser rule changes.
export function validateAuthorityReserve(receipts,cap,{allowCurrent=false,root}={}){
 const inventory=operationCounts();
 if(!Number.isSafeInteger(cap)||cap<inventory.github_required_reserve||cap>inventory.github_cap)throw Error('expanded denial inventory needs closed GitHub read reserve');
 const transport=validateAuthorityTransportReservation(receipts,{root});
 const batches=new Map();
 for(const r of receipts){const batch=batches.get(r.batch_id)??[];batch.push(r);batches.set(r.batch_id,batch);}
 if(batches.size>inventory.authority_batches_max||!allowCurrent&&batches.size===inventory.authority_batches_max)throw Error('closed authority batch inventory exhausted');
 for(const batch of batches.values()){
  batch.sort((a,b)=>a.page-b.page);
  if(batch.length!==2||batch[0].kind!=='pull'||batch[0].page!==0||batch[1].kind!=='comments'||batch[1].page!==1)throw Error('closed denial reserve requires one short comment page');
  const comments=JSON.parse(readAuthorityResponseBody(batch[1],{root}));if(!Array.isArray(comments)||comments.length>=100)throw Error('closed denial reserve requires one short comment page');
 }
 const remaining=inventory.authority_batches_max-batches.size;
 if(receipts.length+remaining*2+inventory.github_failure_page_reserve>cap)throw Error('insufficient remaining complete-proof read reserve');
 return {batches:batches.size,reads:receipts.length,remaining_batches:remaining,reserved_failure_reads:9,transport};
}
export async function readReservedAuthority(readAuthority,env=process.env){
 const dir=join(env.CTRL004_RUNTIME_EVIDENCE_DIR??'','authority-reads'),cap=Number(env.CTRL004_MAX_GITHUB_READS);
 const records=()=>fs.existsSync(dir)?fs.readdirSync(dir).sort().map(p=>JSON.parse(fs.readFileSync(join(dir,p),'utf8'))):[];
 validateAuthorityReserve(records(),cap,{root:resolve(env.CTRL004_RUNTIME_EVIDENCE_DIR)});
 const result=await readAuthority(env);
 validateAuthorityReserve(records(),cap,{allowCurrent:true,root:resolve(env.CTRL004_RUNTIME_EVIDENCE_DIR)});
 return result;
}
export function saveAndEnforceFingerprintComparison({before,after,name,expectedDigest,observedDigest,save}){
 if(!['noop','restore'].includes(name)||typeof save!=='function')throw Error('invalid fingerprint comparison destination');
 const comparison=compareCtrl004FingerprintEvidence(before,after);
 save('fingerprint-comparison-'+name+'.json',{...comparison,task_state_claim:'NONE'});
 if(observedDigest!==expectedDigest||!comparison.equal)throw Error(name==='noop'?'checksum noop changed catalog/data':'backup restore content/catalog mismatch');
 return comparison;
}
const self=fileURLToPath(import.meta.url),root=resolve(dirname(self),'..');
const read=p=>fs.readFileSync(p),json=p=>JSON.parse(read(p));
const files=d=>{const result=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isSymbolicLink())throw Error('symlink evidence');if(e.isDirectory())result.push(...files(p));else if(e.isFile())result.push(p);else throw Error('unsupported evidence entry');}return result.sort();};
// This is the real source-phase caller. Tests may supply inert command/read
// adapters, but they exercise this exact predicate and its validator callback.
export function validateRuntimeSourceInventory({grant,ok,readFile=read,sourceRoot=root,save,validateTree=validateSourceTree}){
 if(ok('git',['rev-parse','HEAD']).stdout.trim()!==grant.head||ok('git',['rev-parse','HEAD^{tree}']).stdout.trim()!==grant.tree||ok('git',['rev-list','--parents','-n','1','HEAD']).stdout.trim()!==grant.head+' '+grant.activation_parent||ok('git',['status','--porcelain']).stdout.trim())throw Error('runtime source identity/sole-parent/cleanliness');
 ok('git',['merge-base','--is-ancestor',grant.source_commit,grant.head]);
 if(ok('git',['rev-parse',grant.source_commit+'^{tree}']).stdout.trim()!==grant.source_tree)throw Error('audited source tree');
 const rawNames=ok('git',['ls-tree','-r','--name-only',grant.source_commit]).stdout.trim();
 const sourceNames=rawNames?rawNames.split('\n').sort():[];
 const sourceFiles=sourceNames.map(path=>{const b=ok('git',['show',grant.source_commit+':'+path],{encoding:undefined}).stdout;return {path,bytes:b.length,sha256:sha(b)};});
 validateSourceManifestReservation(sourceFiles,grant.source_manifest_sha256);
 const rawHeadNames=ok('git',['ls-tree','-r','--name-only','HEAD']).stdout.trim();
 const names=rawHeadNames?rawHeadNames.split('\n').sort():[];const map=new Map(names.map(p=>[p,readFile(join(sourceRoot,p))]));
 validateTree(map,sourceFiles,sha(readFile(join(sourceRoot,'.github/workflows/ctrl004.yml'))),grant);save('source-manifest.json',sourceFiles);
 ok('node',['scripts/validate-ctrl004.mjs','--allow-activated-workflow','--expected-source-commit',grant.source_commit]);
 return {sourceFiles,names};
}
export async function main(){
 if(process.versions.node!=='24.19.0'||process.env.CTRL004_LIVE_RUNTIME!=='YES')throw Error('separate live runtime authority required; exact Node24.19.0');
 const evidence=process.env.CTRL004_RUNTIME_EVIDENCE_DIR;if(!isAbsolute(evidence??''))throw Error('absolute evidence path required');
 fs.mkdirSync(evidence,{recursive:true});if(fs.readdirSync(evidence).length)throw Error('evidence must be pristine');
 const capture=createBoundaryCapture(join(evidence,'commands'));
 const phases=[];let grant,receipt,container,containerName,workEnd,hardEnd,monotonicEnd,failure;let counter=0;
 const event=json(process.env.GITHUB_EVENT_PATH);
 for(const k of Object.keys(process.env))if(k.startsWith('PG')||k==='NODE_OPTIONS')delete process.env[k];
 process.env.PSQLRC='/dev/null';process.env.PGCONNECT_TIMEOUT='5';process.env.PGOPTIONS='-c statement_timeout=45000 -c lock_timeout=15000';
 fs.writeFileSync(join(evidence,'event.json'),canonical(event));
 const save=(p,x)=>fs.writeFileSync(join(evidence,p),canonical(x));
 function authority(){
  const result=capture.spawnSync(process.execPath,[self,'--authority-read'],{cwd:root,env:{...process.env,CTRL004_ADMITTED_GRANT_SHA256:receipt?.body_sha256??'',CTRL003_CAPTURE_HOOK:'NO'},encoding:'utf8',timeout:20000});
  if(result.status!==0||!result.captureComplete)throw Error('fresh authority read rejected');
  const current=JSON.parse(result.stdout);if(receipt&&current.body_sha256!==receipt.body_sha256)throw Error('grant changed');
  validateGrant(current.grant,event,process.env);return current;
 }
 function boundary(fresh=true){if(!grant||Date.now()>=workEnd||performance.now()>=monotonicEnd)throw Error('work deadline exhausted');if(fresh)authority();if(Date.now()>=workEnd||performance.now()>=monotonicEnd)throw Error('deadline elapsed during authority read');}
 function run(command,args,options={}){
  boundary(['psql','docker'].includes(command));const r=capture.spawnSync(command,args,{cwd:root,env:process.env,encoding:'utf8',...options,timeout:Math.min(grant.max_command_ms,workEnd-Date.now(),options.timeout??30000),killSignal:'SIGKILL'});
  if(!r.captureComplete)throw Error('incomplete subprocess evidence');return r;
 }
 function ok(command,args,options={}){const r=run(command,args,options);if(r.status!==0)throw Error('command failed: '+command+' '+args[0]+' status '+r.status);return r;}
 const phase=async(name,fn)=>{const before=new Set(files(evidence).filter(p=>p.endsWith('/metadata.json')));const p={schema:'CTRL004_PHASE_CAPTURE/v2',name,status:'STARTED',started_at:new Date().toISOString(),capture_paths:[]};phases.push(p);save('phases.json',phases);try{await fn();p.status='COMPLETE';}catch(error){p.status='FAILED';p.error=error.message;throw error;}finally{p.capture_paths=files(evidence).filter(p=>p.endsWith('/metadata.json')&&!before.has(p)).map(p=>relative(evidence,p));p.finished_at=new Date().toISOString();save('phases.json',phases);}};
 const sql=(name,vars={},target='ctrl003_ci',user='postgres')=>['-X','--set','ON_ERROR_STOP=1','--dbname',`postgresql://${user}@127.0.0.1:5432/${target}`,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',join(root,name.endsWith('.psql')?'db/bootstrap':'db/tests',name)];
 const marker=(r,m)=>{if(!r.stdout.split(/\r?\n/).map(x=>x.trim()).includes(m))throw Error('required SQL assertion completion absent: '+m);};
 const fingerprint=r=>parseCtrl004Fingerprint(r.stdout);
 const fingerprintEvidence=(r,name)=>{const parsed=parseCtrl004FingerprintEvidence(r.stdout);save(name+'.json',{schema:'CTRL004-CANONICAL-FINGERPRINT/v1',phase:name,digest:parsed.digest,payload:parsed.payload,payload_utf8_bytes:parsed.bytes,task_state_claim:'NONE'});return parsed;};
 const directRecords=()=>files(evidence).filter(p=>p.endsWith('/metadata.json')).map(p=>({...json(p),record_path:p}));
 try{
  await phase('admission',()=>{receipt=authority();grant=receipt.grant;const now=Date.now();hardEnd=Math.min(Date.parse(grant.expires_at),now+grant.max_job_ms,Number(process.env.CTRL004_JOB_DEADLINE_EPOCH_MS));if(!Number.isSafeInteger(hardEnd)||hardEnd>now+1200000)throw Error('missing conservative job deadline');workEnd=hardEnd-120000;monotonicEnd=performance.now()+(workEnd-now);if(workEnd<=now)throw Error('insufficient admitted runtime');process.env.CTRL004_ADMITTED_GRANT_SHA256=receipt.body_sha256;process.env.CTRL004_WORK_DEADLINE_EPOCH_MS=String(workEnd);save('identity.json',{receipt,run_id:process.env.GITHUB_RUN_ID,run_attempt:process.env.GITHUB_RUN_ATTEMPT,root,hard_end:hardEnd,work_end:workEnd,task_state_claim:'NONE'});save('plan.json',{phases:PHASES,sql_phases:SQL_PHASES,task_state_claim:'NONE'});});
	  await phase('source',()=>{
	   validateRuntimeSourceInventory({grant,ok,readFile:read,sourceRoot:root,save});
	  });
  await phase('start',async()=>{
   ok('docker',['pull',IMAGE],{timeout:90000});containerName=`ctrl004-${process.env.GITHUB_RUN_ID}`;if(!/^ctrl004-[0-9]+$/.test(containerName))throw Error('run identity invalid');
   const r=ok('docker',['run','--name',containerName,'--detach','--rm','--publish','127.0.0.1:5432:5432','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_DB=ctrl003_ci',IMAGE]);container=r.stdout.trim();if(!/^[a-f0-9]{64}$/.test(container))throw Error('invalid container');
   for(let i=0;i<30;i++){const r=run('docker',['exec',container,'pg_isready','-U','postgres','-d','ctrl003_ci'],{timeout:5000});if(r.status===0)break;if(![1,2].includes(r.status)||i===29)throw Error('bounded readiness failed');await new Promise(r=>setTimeout(r,500));}
   if(!/^17\.11(?:\s|$)/.test(ok('docker',['exec',container,'psql','-U','postgres','-d','ctrl003_ci','-X','-Atc','SHOW server_version']).stdout.trim()))throw Error('wrong PostgreSQL version');
  });
  const migrationFiles=['001_build_control_ctrl001.sql','002_build_control_program_dag.sql','003_build_control_coordinator_safety.sql','004_build_control_action_authority.sql'];const hashes=migrationFiles.map(p=>sha(read(join(root,'db/migrations',p))));
  for(const [i,script]of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'].entries())await phase('predecessor-00'+(i+1),()=>{
   const before=new Set(directRecords().map(m=>m.record_path));
   const env={...process.env,TEST_DATABASE_URL:'postgresql://postgres@127.0.0.1:5432/ctrl003_ci',CTRL004_LIVE_CHILD:'YES',CTRL001_DISPOSABLE_DATABASE:'YES',CTRL001_ISOLATED_CLUSTER:'YES',CTRL002_DISPOSABLE_DATABASE:'YES',CTRL002_ISOLATED_CLUSTER:'YES',CTRL003_DISPOSABLE_DATABASE:'YES',CTRL003_ISOLATED_CLUSTER:'YES',CTRL001_POSTGRES_SERVICE_CONTAINER_ID:container,CTRL003_POSTGRES_SERVICE_CONTAINER_ID:container,CTRL003_CAPTURE_HOOK:'YES',CTRL003_WORK_DEADLINE_EPOCH_MS:String(workEnd),CTRL003_BOUNDARY_DIR:join(evidence,script,'boundary'),CTRL003_PROCESS_EVIDENCE_DIR:join(evidence,script,'process')};
   const result=ok('node',['--import',join(root,'ci/regressions/ctrl004-preload.mjs'),join(root,'scripts',script)],{env,timeout:180000});
   const records=orderRecords(directRecords().filter(m=>!before.has(m.record_path)&&!m.args.includes('--authority-read')));
   verifyLivePredecessorOperations({name:'predecessor-00'+(i+1),script,binding:{root,hashes,container,run_id:process.env.GITHUB_RUN_ID},records,read:(m,s)=>fs.readFileSync(join(dirname(m.record_path),s+'.bin'),'utf8')});
  });
  const vars=Object.fromEntries(hashes.map((h,i)=>['ctrl00'+(i+1)+'_migration_sha256',h]));let fp,fpEvidence;
  for(const name of ['absence','failure','failure-absence','install','fingerprint-before-noop','noop','fingerprint-after-noop','checksum-conflict','setup','role-forgery','adversarial','race-setup'])await phase(name,()=>{
   if(name==='checksum-conflict'){runBootstrapDenialSuite({vars,sql,run,ok,marker,container,save});return;}
   const v={...vars,...(name==='failure'?{ctrl004_test_fail_after_migration:'1'}:{}),...(name==='checksum-conflict'?{ctrl004_migration_sha256:'0'.repeat(64)}:{})};
   const r=run('psql',sql(SQL_PHASES[name],v,'ctrl003_ci',name==='role-forgery'?'ctrl004_test_actor':'postgres'),{timeout:60000});
   if(name==='failure'){if(r.status!==3||!r.stderr.includes('22012')||!r.stderr.includes('division by zero'))throw Error('missing precise transactional failure');}
   else if(name==='checksum-conflict'){verifyBootstrapResult(r,'wrong-checksum-004');}
   else{if(r.status!==0)throw Error('SQL phase failed '+name);if(['install','noop'].includes(name))verifyBootstrapResult(r,name);if(name==='fingerprint-before-noop'){fp=fingerprint(r);fpEvidence=fingerprintEvidence(r,name);}if(name==='fingerprint-after-noop'){const after=fingerprintEvidence(r,name),observed=fingerprint(r);saveAndEnforceFingerprintComparison({before:fpEvidence,after,name:'noop',expectedDigest:fp,observedDigest:observed,save});}}
  });
  async function pair(name,commands){await phase(name,async()=>{boundary();const records=await Promise.all(commands.map(async args=>{const child=capture.spawn('psql',args,{cwd:root,env:process.env,timeout:Math.min(30000,workEnd-Date.now()),killSignal:'SIGKILL'});return await new Promise((done,reject)=>{child.on('error',reject);child.on('close',()=>done({...json(child.captureEvidence),record_path:child.captureEvidence}));});}));if(records.some(r=>r.exit_status!==0||!r.capture_complete)||Math.max(...records.map(r=>Date.parse(r.started_at)))>=Math.min(...records.map(r=>Date.parse(r.finished_at))))throw Error('concurrent pair failed or did not overlap');save(name+'.json',records);});}
  for(const [name,id,action,consent]of [['budget-race','AUTH-RACE-BUDGET','synthetic.inspect','NONE'],['consent-race','AUTH-RACE-CONSENT','synthetic.prepare','CONSENT-RACE-001']])await pair(name,['A','B'].map(w=>sql('ctrl004_race_decide.sql',{authorization_id:id,request_id:'REQUEST-'+name.toUpperCase()+'-'+w,action_name:action,consent_id:consent})));
  await pair('revocation-race',[sql('ctrl004_race_revoke.sql'),sql('ctrl004_race_decide.sql',{authorization_id:'AUTH-RACE-REVOKE',request_id:'REQUEST-REVOKE-RACE',action_name:'synthetic.inspect',consent_id:'NONE'})]);
  await phase('race-verify',()=>marker(ok('psql',sql('ctrl004_race_verify.sql')),'ctrl004-races-ok'));
  await phase('fingerprint-before-backup',()=>{const r=ok('psql',sql('ctrl004_fingerprint.sql'));fp=fingerprint(r);fpEvidence=fingerprintEvidence(r,'fingerprint-before-backup');});
  const conn=['--host','127.0.0.1','--port','5432','--username','postgres','--no-password'];
  await phase('backup',()=>{ok('docker',['exec',container,'pg_dump',...conn,'--dbname','ctrl003_ci','--format','custom','--file','/tmp/ctrl004.dump']);const size=ok('docker',['exec',container,'stat','-c','%s','/tmp/ctrl004.dump']).stdout.trim();if(!/^[1-9][0-9]*$/.test(size)||Number(size)>16777216)throw Error('bounded backup size');ok('docker',['exec',container,'sha256sum','/tmp/ctrl004.dump']);});
  await phase('restore',()=>{ok('docker',['exec',container,'createdb',...conn,'--maintenance-db','postgres','--template','template0','ctrl004_ci_restore']);ok('docker',['exec',container,'pg_restore',...conn,'--dbname','ctrl004_ci_restore','--exit-on-error','--single-transaction','/tmp/ctrl004.dump']);});
  await phase('restore-catalog',()=>marker(ok('psql',sql('ctrl004_catalog_readback.sql',{},'ctrl004_ci_restore')),'ctrl004-catalog-readback-ok'));
  await phase('fingerprint-after-restore',()=>{const r=ok('psql',sql('ctrl004_fingerprint.sql',{},'ctrl004_ci_restore')),after=fingerprintEvidence(r,'fingerprint-after-restore'),observed=fingerprint(r);saveAndEnforceFingerprintComparison({before:fpEvidence,after,name:'restore',expectedDigest:fp,observedDigest:observed,save});});
 }catch(e){failure=e;}
 finally{
  try{if(container||containerName)await phase('cleanup',()=>{cleanupDisposable({container:container??containerName,requirePresent:!!container,check:()=>{if(Date.now()>=hardEnd)throw Error('cleanup deadline');},run:args=>capture.spawnSync('docker',args,{cwd:root,encoding:'utf8',timeout:Math.min(args[0]==='ps'?10000:30000,hardEnd-Date.now()),killSignal:'SIGKILL'})});container=null;save('cleanup.json',{status:'COMPLETE',containers_remaining:0});});}catch(e){failure??=e;save('cleanup.json',{status:'FAILED',error:e.message});}
  if(!failure){try{verifyPhaseOrder(phases);if(Date.now()>=hardEnd)throw Error('terminal deadline');}catch(e){failure=e;}}
  save('result.json',{status:failure?'RUNTIME_FAILED':'RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION',error:failure?.message??null,task_state_claim:'NONE'});
  if(!failure){try{verifyCtrl004Evidence(evidence);}catch(e){failure=e;save('result.json',{status:'RUNTIME_FAILED',error:e.message,task_state_claim:'NONE'});}}
  transportEvidence(evidence,line=>{if(hardEnd&&Date.now()>=hardEnd)throw Error('transport deadline');fs.writeSync(1,line+'\n');});
 }
 if(failure)throw failure;
}
if(process.argv[1]&&resolve(process.argv[1])===self){
 if(process.argv[2]==='--authority-read'){const {readLiveAuthority}=await import('../ci/regressions/ctrl004-authority-adapter.mjs');process.stdout.write(canonical(await readReservedAuthority(readLiveAuthority)));}
 else if(process.argv[2]==='--decode')decodeCtrl004Evidence(fs.readFileSync(process.argv[3],'utf8'),process.argv[4]);
 else if(process.argv[2]==='--self-test-target-safety'){const {runBoundaryTests}=await import('../ci/regressions/ctrl004-boundary-tests.mjs');runBoundaryTests();}
 else await main();
}
