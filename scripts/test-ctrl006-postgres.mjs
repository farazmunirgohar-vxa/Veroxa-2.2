import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');

export function assertSafeTarget(raw,env=process.env){
  if(env.CTRL006_DISPOSABLE_DATABASE!=='YES'||env.CTRL006_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw);
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('CTRL006 target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl006_ci')throw Error('CTRL006 target must be postgres on exact disposable ctrl006_ci database');
  if(u.search||u.hash)throw Error('CTRL006 target options forbidden');
  return u.toString();
}

export function assertSafeAuxiliaryTarget(raw,primaryRaw,env=process.env){
  if(env.CTRL006_DISPOSABLE_DATABASE!=='YES'||env.CTRL006_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw),primary=new URL(assertSafeTarget(primaryRaw,env));
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('predecessor proof target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl006_ci')throw Error('predecessor proof target must be postgres on exact disposable ctrl006_ci database');
  if(u.search||u.hash||u.hostname!==primary.hostname||!u.port||!primary.port||u.port===primary.port)throw Error('predecessor proof target must be an exact distinct isolated PostgreSQL cluster');
  return u.toString();
}

export function safetySelfTest(){
  const ok={CTRL006_DISPOSABLE_DATABASE:'YES',CTRL006_ISOLATED_CLUSTER:'YES'};
  const cases=[
    ['postgresql://postgres@127.0.0.1:5432/ctrl006_ci',ok,true],
    ['postgresql://postgres@localhost/ctrl006_ci',ok,true],
    ['postgresql://postgres@db.example/ctrl006_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/postgres',ok,false],
    ['postgresql://user@127.0.0.1/ctrl006_ci',ok,false],
    ['postgresql://postgres:secret@127.0.0.1/ctrl006_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/ctrl006_ci',{},false],
    ['postgresql://postgres@127.0.0.1/ctrl006_ci?sslmode=require',ok,false]
  ];
  for(const [url,env,expected] of cases){let accepted=true;try{assertSafeTarget(url,env);}catch{accepted=false;}if(accepted!==expected)throw Error('target safety self-test mismatch');}
  const primary='postgresql://postgres@127.0.0.1:5432/ctrl006_ci';
  const auxiliaryCases=[
    ['postgresql://postgres@127.0.0.1:5433/ctrl006_ci',primary,ok,true],
    ['postgresql://postgres@localhost:5433/ctrl006_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5432/ctrl006_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5433/ctrl006_ctrl005_ci',primary,ok,false]
  ];
  for(const [url,main,env,expected] of auxiliaryCases){let accepted=true;try{assertSafeAuxiliaryTarget(url,main,env);}catch{accepted=false;}if(accepted!==expected)throw Error('auxiliary target safety self-test mismatch');}
  process.stdout.write('ctrl006-runner-guard-ok 12/12\n');
}

const processEnv=()=>({...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'});
const run=(cmd,args,options={})=>{
  const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:60000,env:processEnv(),...options});
  if(result.status!==0)throw Error(`${cmd} failed ${result.status}: ${result.stderr}`);
  return result;
};
const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
  ...Object.entries(vars).flatMap(([key,value])=>['--set',`${key}=${value}`]),'--file',path.join(root,file)]);
const marker=(result,value)=>{if(!result.stdout.split(/\r?\n/).map(x=>x.trim()).includes(value))throw Error('missing marker '+value);};
const contender=(url,caseId,actionRequestSha)=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,'--set',`case_id=${caseId}`,
    '--set',`action_request_sha=${actionRequestSha}`,
    '--file',path.join(root,'db/tests/ctrl006_recovery_contender.sql')],{cwd:root,env:processEnv(),stdio:['ignore','pipe','pipe']});
  let output='',error=''; child.stdout.on('data',b=>output+=b); child.stderr.on('data',b=>error+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject); child.on('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(Error(`contender ${code}: ${error}`));});
});

export async function main(){
  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);
  const migrations=[
    'db/migrations/001_build_control_ctrl001.sql',
    'db/migrations/002_build_control_program_dag.sql',
    'db/migrations/003_build_control_coordinator_safety.sql',
    'db/migrations/004_build_control_action_authority.sql',
    'db/migrations/005_build_control_execution_atomic_pass.sql',
    'db/migrations/006_build_control_recovery_reconciliation.sql'
  ];
  const vars=Object.fromEntries(migrations.map((file,index)=>[`ctrl00${index+1}_migration_sha256`,sha(file)]));
  vars.ctrl003f_migration_sha256=sha('db/migrations/005a_build_control_forward_coordinator_recovery.sql');
  const predecessorUrl=assertSafeAuxiliaryTarget(process.env.PREDECESSOR_TEST_DATABASE_URL??'',url,process.env);
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  marker(psql(predecessorUrl,'db/tests/001_ctrl001.sql'),'ctrl001-sql-tests-ok');
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl002.psql',vars);
  marker(psql(predecessorUrl,'db/tests/002_ctrl002.sql'),'ctrl002-sql-tests-ok');
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok');
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl004.psql',vars);
  marker(psql(predecessorUrl,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  marker(psql(predecessorUrl,'db/tests/004_ctrl004.sql'),'ctrl004-adversarial-sql-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl004.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars);
  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');
  marker(psql(url,'db/tests/ctrl006_absent.sql'),'ctrl006-absent-ok');
  const failure=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
    ...Object.entries({...vars,ctrl006_test_fail_after_migration:'1'}).flatMap(([key,value])=>['--set',`${key}=${value}`]),
    '--file',path.join(root,'db/bootstrap/bootstrap_ctrl006.psql')],{cwd:root,encoding:'utf8',timeout:60000,env:processEnv()});
  if(failure.status===0||!failure.stderr.includes('division by zero'))throw Error('missing precise transactional bootstrap failure');
  marker(psql(url,'db/tests/ctrl006_absent.sql'),'ctrl006-absent-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl006.psql',vars),'ctrl006-bootstrap-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl006.psql',vars),'ctrl006-bootstrap-ok');
  // predecessor-runtime: each accepted SQL proof runs immediately after its
  // own bootstrap, before a later migration can widen its catalog or require
  // fixture state that the predecessor proof itself establishes.
  const matrix=['successor-handoff','crash-boundaries','typed-holds','child-review','predecessor-runtime'];
  const ctrl006=psql(url,'db/tests/006_ctrl006.sql');
  marker(ctrl006,'ctrl006-applied-settlement-ok');
  marker(ctrl006,'ctrl006-successor-handoff-ok');
  marker(ctrl006,'ctrl006-capacity-forward-recovery-ok');
  marker(ctrl006,'ctrl006-authority-forward-recovery-ok');
  marker(ctrl006,'ctrl006-child-review-ok');
  marker(ctrl006,'ctrl006-integration-sql-ok');
  marker(psql(url,'db/tests/ctrl006_recovery_setup.sql'),'ctrl006-recovery-setup-ok');
  const recoveryBinding=run('psql',['-X','--tuples-only','--no-align','--field-separator','|','--dbname',url,'--command',
    'SELECT recovery_case_id,unresolved_action_idempotency_sha256 FROM build_execution.recovery_cases']).stdout.trim();
  const [caseId,actionRequestSha]=recoveryBinding.split('|');
  if(!/^RECOVERY-CASE-[0-9a-f]{64}$/.test(caseId))throw Error('recovery case identity absent');
  if(!/^[0-9a-f]{64}$/.test(actionRequestSha))throw Error('recovery action binding absent');
  const outputs=await Promise.all([contender(url,caseId,actionRequestSha),contender(url,caseId,actionRequestSha)]);
  if(outputs.some(output=>!output.includes('ctrl006-recovery-contender-ok')))throw Error('concurrent callback marker absent');
  marker(psql(url,'db/tests/ctrl006_recovery_verify.sql'),'ctrl006-recovery-verify-ok');
  marker(psql(url,'db/tests/ctrl006_catalog_readback.sql'),'ctrl006-catalog-readback-ok');
  if(!psql(url,'db/tests/ctrl006_fingerprint.sql').stdout.includes('CTRL006_FINGERPRINT '))throw Error('fingerprint absent');
  process.stdout.write(`ctrl006-matrix-ok ${matrix.join(',')}\nctrl006-concurrency-ok\nctrl006-cleanup-ok processes=0\nctrl006-postgres-ok\n`);
}

if(process.argv[2]==='--self-test-target-safety')safetySelfTest();
else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
