// Closed runtime protocol. These expectations are code, never supplied by an evidence journal.
import * as fs from 'node:fs';
import {join,isAbsolute,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {readGrant,EXPECTED_GRANT_SHA256} from './ctrl003-completion-contract.mjs';
export const PINNED_IMAGE='postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const OPERATION_CONTRACT={schema:'CTRL003_REQUIRED_OPERATIONS/v2',ordering:'Exact phase and invocation order; parent suite encloses all children; only named concurrent pairs may overlap',readiness:{minimum:1,maximum:30,prior_statuses:[1,2],terminal_status:0},cleanup:{successful_phase:'present exact ID, forced removal exact ID, absent exact ID',failed_creation:'two exact-name absence inspections; cannot complete a successful runtime'},identity:'exact grant/repository/head/tree/source roots, original source, container ID, migration hashes and command arguments',outputs:'exact statuses; semantic versions, markers, SQLSTATE, fingerprint equalities, backup byte/hash and successful test summaries'};
const sha=b=>createHash('sha256').update(b).digest('hex');
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=message=>{throw new Error('Required operation contract: '+message);};
export const SOURCE_ROOT=resolve(import.meta.dirname,'../..');
const migrationPaths=['db/migrations/001_build_control_ctrl001.sql','db/migrations/002_build_control_program_dag.sql','db/migrations/003_build_control_coordinator_safety.sql'];
const originalBindingBytes=fs.readFileSync(join(SOURCE_ROOT,'docs/evidence/ctrl003-completion-20260909/ORIGINAL_RUNTIME_BINDINGS.json'));
if(sha(originalBindingBytes)!=='a1668ce2780495af104192f843a7cf27818738f9926660535eb14bf64e1811cd')fail('altered original source binding');
const originalHashes=JSON.parse(originalBindingBytes);
export function runtimeBindings(identity){
 const grant=readGrant(SOURCE_ROOT);
 const keys=['source_root','original_root','node_version','head','run_id','run_attempt','job','repository','grant_sha256','job_deadline_epoch_ms','work_deadline_epoch_ms','cleanup_transport_reserve_ms'];
 if(!eq(Object.keys(identity).sort(),keys.sort())||identity.node_version!=='24.19.0')fail('identity fields or exact Node version');
 if(identity.repository!==grant.repository||identity.grant_sha256!==EXPECTED_GRANT_SHA256||identity.run_attempt!=='1'||identity.job!=='runtime'||!/^\d+$/.test(identity.run_id??'')||!/^[a-f0-9]{40}$/.test(identity.head??''))fail('runtime identity');
 if(!isAbsolute(identity.source_root??'')||!isAbsolute(identity.original_root??'')||identity.source_root===identity.original_root||identity.source_root==='/'||!identity.original_root.split('/').at(-1).startsWith('ctrl003-original-'))fail('source roots');
 if(!Number.isSafeInteger(identity.job_deadline_epoch_ms)||!Number.isSafeInteger(identity.work_deadline_epoch_ms)||identity.cleanup_transport_reserve_ms!==120000||identity.work_deadline_epoch_ms>Math.min(identity.job_deadline_epoch_ms,Date.parse(grant.expires_at))-120000)fail('deadline identity');
 return {identity,grant,root:identity.source_root,original:identity.original_root,hashes:{original:originalHashes.migration_sha256,repaired:migrationPaths.map(p=>sha(fs.readFileSync(join(SOURCE_ROOT,p))))},containers:{}};
}
export function operation(command,args,{cwd,status=0,output='empty',value,group,bind,equals,maximum,timeoutMaximum=30000,killSignal='SIGKILL'}={}){return {command,args,cwd,status,output,timeoutMaximum,killSignal,...(value===undefined?{}:{value}),...(group?{group}:{}),...(bind?{bind}:{}),...(equals?{equals}:{}),...(maximum?{maximum}:{})};}
export function fixedOperations(name,b){
 const {root,original,identity,grant}=b,op=(c,a,o={})=>operation(c,a,{cwd:root,...o});
 if(name==='preflight')return [op('git',['rev-parse','HEAD'],{output:'text',value:identity.head}),op('git',['status','--porcelain']),op('git',['merge-base','--is-ancestor',grant.starting_head,identity.head]),op('git',['rev-parse',grant.base+'^{tree}'],{output:'text',value:grant.base_tree}),op('docker',['version','--format','{{json .}}'],{output:'docker-version'}),op('docker',['pull',PINNED_IMAGE],{output:'image-digest',timeoutMaximum:90000}),op('psql',['--version'],{output:'psql-version'})];
 if(name==='original-source')return [op('git',['archive',grant.base,'-o',join(original,'original.tar')]),op('tar',['-xf',join(original,'original.tar'),'-C',original]),op('git',['apply',join(root,'ci/regressions/ctrl003-r1-original.patch')],{cwd:original})];
 if(name==='deterministic')return [op('node',['scripts/validate-ctrl003.mjs'],{output:'json-status',value:'CTRL003_STATIC_VALIDATION_PASS_CANDIDATE_ONLY'}),op('node',['--test','--test-timeout=20000','ci/regressions/test-ctrl003-r1-boundary.mjs','ci/regressions/ctrl003-completion-regressions.mjs','ci/regressions/ctrl003-completion-phase-regressions.mjs'],{output:'tests',value:63}),op('node',['ci/regressions/test-ctrl003-process-evidence.mjs'],{output:'tests',value:13}),...['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'].map((s,i)=>op('node',[`scripts/${s}`,'--self-test-target-safety'],{output:'json-status',value:['RUNNER_GUARD_SELF_TEST_PASS_NOT_CTRL001_PASS','CTRL002_RUNNER_GUARD_PASS','CTRL003_RUNNER_GUARD_PASS'][i]}))];
 fail('unknown fixed phase '+name);
}
export function startOperations(generation,b,readinessStatuses=[0],container='a'.repeat(64)){
 const {root,identity}=b,op=(a,o={})=>operation('docker',a,{cwd:root,...o}),name=`ctrl003-${identity.run_id}-${generation}`;
 return [op(['run','--name',name,'--detach','--rm','--publish','127.0.0.1:5432:5432','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_DB=ctrl003_ci',PINNED_IMAGE],{output:'text',value:container}),...readinessStatuses.map(status=>op(['exec',container,'pg_isready','-U','postgres','-d','ctrl003_ci'],{status,output:'readiness',value:status,timeoutMaximum:5000})),op(['exec',container,'psql','-U','postgres','-d','ctrl003_ci','-X','-Atc','SHOW server_version'],{output:'server-version'})];
}
export function cleanupOperations(container,b,{created=true,name}={}){
 const filter=created?'id='+container:'name=^/'+name+'$',op=(a,o={})=>operation('docker',a,{cwd:b.root,timeoutMaximum:a[0]==='ps'?10000:30000,...o}),inspect=['ps','--all','--quiet','--no-trunc','--filter',filter];
 return created?[op(inspect,{output:'text',value:container}),op(['rm','--force',container],{output:'text',value:container}),op(inspect)]:[op(inspect),op(inspect)];
}
export function suiteOperations(name,b){
 const [generation,script]=name.split('/'),cwd=generation==='original'?b.original:b.root,id=b.containers[generation];if(!id)fail('missing container identity');
 const n=script==='test-postgres.mjs'?'001':script==='test-ctrl002-postgres.mjs'?'002':'003',hashes=b.hashes[generation],db='ctrl003_ci',url='postgresql://postgres@127.0.0.1:5432/'+db,restore='ctrl'+n+'_ci_restore',restoreURL='postgresql://postgres@127.0.0.1:5432/'+restore;
 const list=[],add=(c,a,o={})=>list.push(operation(c,a,{cwd,killSignal:generation==='repaired'&&n==='003'?'SIGKILL':'SIGTERM',...o})),docker=(a,o={})=>add('docker',['exec',id,...a],{timeoutMaximum:a[1]==='--version'||['stat','sha256sum','rm'].includes(a[0])?5000:a[0]==='createdb'?10000:30000,...o}),sql=(file,{vars={},target=url,...o}={})=>add('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',target,...Object.entries(vars).flatMap(([k,v])=>['--set',k+'='+v]),'--file',join(cwd,file.endsWith('.psql')?'db/bootstrap':'db/tests',file)],{timeoutMaximum:file==='003_ctrl003.sql'?45000:30000,...o}),marker=(file,value,opts={})=>sql(file,{...opts,output:'marker',value}),fp=(file,value,opts={})=>sql(file,{...opts,output:'fingerprint',value});
 add('node',['--import',join(b.root,'scripts/test-ctrl003-r1-runtime.mjs'),join(cwd,'scripts',script)],{status:generation==='original'&&n==='003'?1:0,output:generation==='original'&&n==='003'?'original-runner':'json-status',value:n==='001'?'POSTGRES_TESTS_PASS_NOT_CTRL001_PASS':`CTRL${n}_POSTGRES_TESTS_PASS_CANDIDATE_ONLY`,group:'parent',timeoutMaximum:180000,killSignal:'SIGKILL'});
 add('psql',['--version'],{output:'psql-version',timeoutMaximum:5000});
 if(n==='003')add('psql',['-X','--dbname',url,'--tuples-only','--no-align','--command','SHOW server_version;'],{output:'server-version',timeoutMaximum:5000});
 if(n!=='002')for(const tool of ['pg_dump','pg_restore','createdb'])docker([tool,'--version'],{output:'tool-version',value:tool});
 const vars=n==='001'?{migration_sha256:hashes[0]}:{ctrl001_migration_sha256:hashes[0],ctrl002_migration_sha256:hashes[1],...(n==='003'?{ctrl003_migration_sha256:hashes[2]}:{})};
 const bootstrap='bootstrap_ctrl'+n+'.psql',fingerprint=n==='001'?'catalog_fingerprint.sql':`ctrl${n}_catalog_fingerprint.sql`,prefix=n==='001'?'catalog-fingerprint:':`ctrl${n}-catalog-fingerprint:`,fpVars=n==='001'?{include_build_control_data:'0'}:{};
 marker(n==='001'?'pre_bootstrap_absent.sql':`pre_ctrl${n}_absent.sql`,n==='001'?'clean':`ctrl${n}-clean`);
 fp(n==='003'?'ctrl002_catalog_fingerprint.sql':fingerprint,n==='003'?'ctrl002-catalog-fingerprint:':prefix,{vars:fpVars,bind:'rollback-before'});
 sql(bootstrap,{vars:{...vars,[`ctrl${n}_test_fail_after_migration`]:'1'},status:3,output:'sql-error',value:['22012','division by zero']});
 marker(n==='001'?'post_failure_absent.sql':`post_ctrl${n}_failure_absent.sql`,n==='001'?'rollback-clean':`ctrl${n}-rollback-clean`);
 fp(n==='003'?'ctrl002_catalog_fingerprint.sql':fingerprint,n==='003'?'ctrl002-catalog-fingerprint:':prefix,{vars:fpVars,equals:'rollback-before'});
 const bootVars={...vars,[`ctrl${n}_test_fail_after_migration`]:'0'};
 if(n==='001'){
  marker(bootstrap,'ctrl001-bootstrap-ok',{vars:{...bootVars,ctrl001_test_hold_lock_seconds:'1'},group:'bootstrap'});marker(bootstrap,'ctrl001-bootstrap-ok',{vars:{...bootVars,ctrl001_test_hold_lock_seconds:'0'},group:'bootstrap'});
 }else marker(bootstrap,`ctrl${n}-bootstrap-ok`,{vars:bootVars});
 fp(fingerprint,prefix,{vars:n==='001'?{include_build_control_data:'1'}:{},bind:'rerun-before'});marker(bootstrap,`ctrl${n}-bootstrap-ok`,{vars:bootVars});fp(fingerprint,prefix,{vars:n==='001'?{include_build_control_data:'1'}:{},equals:'rerun-before'});
 marker(n==='001'?'bootstrap_readback.sql':`ctrl${n}_bootstrap_readback.sql`,n==='001'?'bootstrap-readback-ok':`ctrl${n}-bootstrap-readback-ok`,{vars:n==='002'?{ctrl002_migration_sha256:hashes[1]}:vars});
 if(generation==='original'&&n==='003'){sql('003_ctrl003.sql',{status:3,output:'original-counterexample',value:join(cwd,'db/tests/003_ctrl003.sql')});return list;}
 marker(`${n}_ctrl${n}.sql`,`ctrl${n}-sql-tests-ok`);
 if(n==='002')return list;
 if(n==='001'){
  marker('concurrency_setup.sql','concurrency-setup-ok');
  for(const who of ['a','b'])sql(`concurrency_contender_${who}.sql`,{status:'race',output:'race',value:{group:'append',marker:`concurrency-contender-${who}-ok`,sqlstate:'40001',message:'must supersede head'},group:'append'});
  marker('concurrency_verify.sql','concurrency-one-winner-ok');
 }else{
  marker('ctrl003_completion_isolation.sql','ctrl003-completion-isolation-ok');sql('ctrl003_completion_catalog_tamper.sql',{output:'tamper'});marker('ctrl003_race_setup.sql','ctrl003-race-setup-ok');
  for(const who of ['a','b'])sql(`ctrl003_leader_contender_${who}.sql`,{status:'race',output:'race',value:{group:'leader',marker:`ctrl003-leader-contender-${who}-ok`,sqlstate:'55P03',message:'already active'},group:'leader'});
  for(const who of ['a','b'])sql(`ctrl003_disjoint_contender_${who}.sql`,{vars:{lease_race:'1'},status:'race',output:'race',value:{group:'lease',marker:`ctrl003-lease-race-contender-${who}-ok`,sqlstate:'23P01',message:'overlap'},group:'lease'});
  sql('ctrl003_overlap_contender.sql',{status:3,output:'sql-error',value:['23P01','overlap']});
  for(const who of ['a','b'])marker(`ctrl003_disjoint_contender_${who}.sql`,`ctrl003-disjoint-contender-${who}-ok`,{group:'disjoint'});
  sql('ctrl003_stale_fence_contender.sql',{status:3,output:'sql-error',value:['55000','wrong-fence']});
  for(const mode of ['drain','fence']){
   marker('ctrl003_disjoint_contender_a.sql',`ctrl003-boundary-mutation-${mode}-ok`,{vars:{boundary_mutation:'1',boundary_idempotency_key:`coord-event:race-${mode}-heartbeat`,boundary_request_sha256:(mode==='drain'?'3':'5').repeat(64),boundary_success_marker:`ctrl003-boundary-mutation-${mode}-ok`},group:mode});
   marker('ctrl003_pause_contender.sql',mode==='drain'?'ctrl003-pause-contender-ok':'ctrl003-fence-contender-ok',{vars:mode==='drain'?{}:{fence_phase:'1'},group:mode});
   if(mode==='drain')marker('ctrl003_pause_contender.sql','ctrl003-race-resume-ok',{vars:{resume_phase:'1'}});
  }
  marker('ctrl003_race_verify.sql','ctrl003-race-verify-ok');
 }
 fp(fingerprint,prefix,{vars:n==='001'?{include_build_control_data:'1'}:{},bind:'backup-before'});
 const backup=`/tmp/ctrl${n}-build-control.dump`,connection=['--host','127.0.0.1','--port','5432','--username','postgres','--no-password'];
 docker(['pg_dump',...connection,'--dbname',db,'--format','custom',...(n==='001'?['--schema','build_control']:[]),'--file',backup]);docker(['stat','-c','%s',backup],{output:'positive-integer',maximum:(n==='001'?8:16)*1024*1024});docker(['sha256sum',backup],{output:'backup-hash',value:backup});docker(['createdb',...connection,'--maintenance-db','postgres','--template','template0',restore]);docker(['pg_restore',...connection,'--dbname',restore,'--exit-on-error','--single-transaction',backup]);
 marker(n==='001'?'bootstrap_readback.sql':'ctrl003_bootstrap_readback.sql',n==='001'?'bootstrap-readback-ok':'ctrl003-bootstrap-readback-ok',{vars:n==='001'?{...vars,expect_empty_event_stream:'0'}:vars,target:restoreURL});
 if(n==='001')marker('backup_restore_readback.sql','backup-restore-readback-ok',{vars,target:restoreURL});
 fp(fingerprint,prefix,{vars:n==='001'?{include_build_control_data:'1'}:{},target:restoreURL,equals:'backup-before'});
 if(n==='003')docker(['rm','-f',backup]);return list;
}
function outputValid(spec,m,out,err,state){
 const lines=out.split(/\r?\n/).map(s=>s.trim()),marker=v=>lines.includes(v),both=out+'\n'+err;
 switch(spec.output){
 case 'empty':return out.trim()==='';
 case 'text':return out.trim()===spec.value;
 case 'marker':return marker(spec.value)&&(spec.value!=='ctrl003-sql-tests-ok'||marker('ctrl003-completion-view-roles-ok'));
 case 'psql-version':return /^psql \(PostgreSQL\) \d+\.\d+(?:\s|$)/.test(out.trim());
 case 'server-version':return /^17\.11(?:\s|$)/.test(out.trim());
 case 'tool-version':return out.trim().startsWith(spec.value+' (PostgreSQL) 17.11');
 case 'image-digest':return both.includes('Digest: '+PINNED_IMAGE.split('@')[1]);
 case 'docker-version':{let v;try{v=JSON.parse(out);}catch{return false;}return typeof v.Client?.Version==='string'&&v.Client.Version.length>0&&typeof v.Server?.Version==='string'&&v.Server.Version.length>0;}
 case 'json-status':{let v;try{v=JSON.parse(out);}catch{return false;}return v.status===spec.value;}
 case 'tests':{const tests=out.match(/(?:ℹ|#)\s+tests (\d+)/),pass=out.match(/(?:ℹ|#)\s+pass (\d+)/),failures=out.match(/(?:ℹ|#)\s+fail (\d+)/);return tests&&pass&&failures&&Number(tests[1])===spec.value&&tests[1]===pass[1]&&failures[1]==='0';}
 case 'readiness':return /(?:accepting connections|rejecting connections|no response)/.test(both)&&both.includes(spec.value===0?'accepting connections':spec.value===1?'rejecting connections':'no response');
 case 'sql-error':return err.includes(spec.value[0])&&err.includes(spec.value[1]);
 case 'original-runner':return err.includes('statement unexpectedly succeeded; expected /23514:.*contradictory/');
 case 'original-counterexample':return err.split(/\r?\n/).some(l=>l.startsWith(`psql:${spec.value}:${originalHashes.counterexample_line}:`)&&l.includes('ERROR:')&&l.includes('P0001')&&l.includes('statement unexpectedly succeeded; expected /23514:.*contradictory/'));
 case 'fingerprint':{const hits=lines.filter(l=>l.startsWith(spec.value)&&/^[a-f0-9]{64}$/.test(l.slice(spec.value.length)));if(hits.length!==1)return false;const value=hits[0].slice(spec.value.length);if(spec.equals&&state.values[spec.equals]!==value)return false;if(spec.bind)state.values[spec.bind]=value;return true;}
 case 'race':{const good=m.exit_status===0&&marker(spec.value.marker),bad=m.exit_status===3&&err.includes(spec.value.sqlstate)&&err.includes(spec.value.message);if(!good&&!bad)return false;(state.races[spec.value.group]??=[]).push(good);return true;}
 case 'tamper':{const values=lines.filter(l=>/^ctrl003-catalog-fingerprint:[a-f0-9]{64}$/.test(l));return marker('ctrl003-completion-catalog-tamper-ok')&&values.length===9&&values.every((v,i)=>i%2===0?v===values[0]:v!==values[0]);}
 case 'positive-integer':return /^[1-9][0-9]*$/.test(out.trim())&&Number(out.trim())<=spec.maximum;
 case 'backup-hash':return new RegExp('^[a-f0-9]{64}[ \\t]+'+spec.value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$').test(out.trim());
 default:fail('unknown output predicate '+spec.output);
 }
}
export function verifyOperations(expected,records,read){
 if(expected.length!==records.length)fail('required command omitted or added');const state={values:{},races:{},groups:{}};let lastStart=-Infinity,priorEnd=-Infinity,group,groupEnd=-Infinity;
 for(let i=0;i<expected.length;i++){
  const e=expected[i],m=records[i],start=Date.parse(m.started_at),end=Date.parse(m.finished_at);
  if(m.command!==e.command||!eq(m.args,e.args)||m.cwd!==e.cwd||e.status!=='race'&&m.exit_status!==e.status||m.capture_complete!==true||m.signal!==null||m.error!==null||m.capture_error!==null||!Number.isSafeInteger(m.timeout_ms)||m.timeout_ms<1||m.timeout_ms>e.timeoutMaximum||m.kill_signal!==e.killSignal)fail('command/arguments/identity/status mismatch at '+i+' '+e.command);
  if(e.group&&e.group!=='parent')(state.groups[e.group]??=[]).push(m);
  if(e.group!=='parent'){
   if(start<lastStart||start<priorEnd)fail('invocation or dependency order');
   if(!e.group||e.group!==group){priorEnd=groupEnd;if(start<priorEnd)fail('sequential operation overlap');group=e.group;groupEnd=end;}else groupEnd=Math.max(groupEnd,end);
   lastStart=start;
  }
  if(!outputValid(e,m,read(m,'stdout'),read(m,'stderr'),state))fail('output meaning mismatch at '+i+' '+e.command+' '+e.output);
 }
 if(expected[0]?.group==='parent')for(const m of records.slice(1))if(Date.parse(m.started_at)<Date.parse(records[0].started_at)||Date.parse(m.finished_at)>Date.parse(records[0].finished_at))fail('suite child outside parent interval');
 for(const group of Object.values(state.groups))if(group.length!==2||Math.max(...group.map(m=>Date.parse(m.started_at)))>=Math.min(...group.map(m=>Date.parse(m.finished_at))))fail('declared parallel group did not overlap');
 for(const values of Object.values(state.races))if(values.length!==2||values.filter(Boolean).length!==1)fail('race did not retain exactly one winner and one expected loser');return true;
}
export function verifyPhaseOperations(name,records,read,b){
 let expected;
 if(name.endsWith('-start')){
  const generation=name.split('-')[0],container=read(records[0],'stdout').trim();
  if(!/^[a-f0-9]{64}$/.test(container)||Object.values(b.containers).includes(container))fail('container output identity');
  const statuses=records.slice(1,-1).map(m=>m.exit_status);if(statuses.length<1||statuses.length>30||statuses.at(-1)!==0||statuses.slice(0,-1).some(s=>![1,2].includes(s)))fail('bounded readiness sequence');
  expected=startOperations(generation,b,statuses,container);b.containers[generation]=container;
 }else if(name.endsWith('-cleanup'))expected=cleanupOperations(b.containers[name.split('-')[0]],b);
 else if(name.includes('/test-'))expected=suiteOperations(name,b);
 else expected=fixedOperations(name,b);
 return verifyOperations(expected,records,read);
}
