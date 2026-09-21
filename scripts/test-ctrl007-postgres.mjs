import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');

export function assertSafeTarget(raw,env=process.env){
  if(env.CTRL007_DISPOSABLE_DATABASE!=='YES'||env.CTRL007_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw);
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('CTRL007 target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl007_ci')throw Error('CTRL007 target must be postgres on exact disposable ctrl007_ci database');
  if(u.search||u.hash)throw Error('CTRL007 target options forbidden');
  return u.toString();
}
export function assertSafeAuxiliaryTarget(raw,primaryRaw,env=process.env){
  const u=new URL(raw),primary=new URL(assertSafeTarget(primaryRaw,env));
  if(env.CTRL007_DISPOSABLE_DATABASE!=='YES'||env.CTRL007_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('predecessor target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl007_ci')throw Error('predecessor target must use exact disposable ctrl007_ci database');
  if(u.search||u.hash||u.hostname!==primary.hostname||!u.port||!primary.port||u.port===primary.port)throw Error('predecessor target must be a distinct isolated cluster');
  return u.toString();
}
export function safetySelfTest(){
  const ok={CTRL007_DISPOSABLE_DATABASE:'YES',CTRL007_ISOLATED_CLUSTER:'YES'};
  const cases=[
    ['postgresql://postgres@127.0.0.1:5432/ctrl007_ci',ok,true],
    ['postgresql://postgres@localhost/ctrl007_ci',ok,true],
    ['postgresql://postgres@db.example/ctrl007_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/postgres',ok,false],
    ['postgresql://user@127.0.0.1/ctrl007_ci',ok,false],
    ['postgresql://postgres:secret@127.0.0.1/ctrl007_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/ctrl007_ci',{},false],
    ['postgresql://postgres@127.0.0.1/ctrl007_ci?sslmode=require',ok,false]
  ];
  for(const [url,env,expected] of cases){let accepted=true;try{assertSafeTarget(url,env);}catch{accepted=false;}if(accepted!==expected)throw Error('target safety self-test mismatch');}
  const primary='postgresql://postgres@127.0.0.1:5432/ctrl007_ci';
  const aux=[
    ['postgresql://postgres@127.0.0.1:5433/ctrl007_ci',primary,ok,true],
    ['postgresql://postgres@localhost:5433/ctrl007_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5432/ctrl007_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5433/other',primary,ok,false]
  ];
  for(const [url,main,env,expected] of aux){let accepted=true;try{assertSafeAuxiliaryTarget(url,main,env);}catch{accepted=false;}if(accepted!==expected)throw Error('auxiliary target safety self-test mismatch');}
  process.stdout.write('ctrl007-runner-guard-ok 12/12\n');
}

const processEnv=()=>({...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'});
const run=(cmd,args,options={})=>{
  const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:120000,env:processEnv(),...options});
  if(result.status!==0)throw Error(`${cmd} failed ${result.status}: ${result.stdout}\n${result.stderr}`);
  return result;
};
const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
  ...Object.entries(vars).flatMap(([key,value])=>['--set',`${key}=${value}`]),'--file',path.join(root,file)]);
const marker=(result,value)=>{if(!result.stdout.split(/\r?\n/).map(x=>x.trim()).includes(value))throw Error('missing marker '+value);};
export function assertInjectedBootstrapFailure(result){
  const detail=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.status===0)throw Error('missing transactional CTRL007 bootstrap failure');
  if(!detail.includes('division by zero')){
    throw Error(`unexpected CTRL007 bootstrap error before injected sentinel:\n${detail}`);
  }
}
const contender=(url,evaluationRank,callbackKey)=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
    '--set',`evaluation_rank=${evaluationRank}`,'--set',`callback_key=${callbackKey}`,
    '--file',path.join(root,'db/tests/ctrl007_guard_contender.sql')],{cwd:root,env:processEnv(),stdio:['ignore','pipe','pipe']});
  let output='',error='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>error+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(Error(`contender ${code}: ${error}`));});
});

export async function main(){
  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);
  const predecessorUrl=assertSafeAuxiliaryTarget(process.env.PREDECESSOR_TEST_DATABASE_URL??'',url,process.env);
  const migrations=[
    'db/migrations/001_build_control_ctrl001.sql','db/migrations/002_build_control_program_dag.sql',
    'db/migrations/003_build_control_coordinator_safety.sql','db/migrations/004_build_control_action_authority.sql',
    'db/migrations/005_build_control_execution_atomic_pass.sql','db/migrations/006_build_control_recovery_reconciliation.sql'
  ];
  const vars={};
  for(const [index,file] of migrations.entries())vars[`ctrl00${index+1}_migration_sha256`]=sha(file);
  vars.ctrl003f_migration_sha256=sha('db/migrations/005a_build_control_forward_coordinator_recovery.sql');
  vars.ctrl007_migration_sha256=sha('db/migrations/007_build_control_liveness_progress_guard.sql');

  // Fresh auxiliary predecessor proof through accepted CTRL-004.
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  marker(psql(predecessorUrl,'db/tests/001_ctrl001.sql'),'ctrl001-sql-tests-ok');
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl002.psql',vars);marker(psql(predecessorUrl,'db/tests/002_ctrl002.sql'),'ctrl002-sql-tests-ok');
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl003.psql',vars);marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok');
  psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl004.psql',vars);marker(psql(predecessorUrl,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  marker(psql(predecessorUrl,'db/tests/004_ctrl004.sql'),'ctrl004-adversarial-sql-ok');

  // Exact primary chain and predecessor regressions through CTRL-006.
  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);psql(url,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl004.psql',vars);psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars);
  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl006.psql',vars);
  marker(psql(url,'db/tests/006_ctrl006.sql'),'ctrl006-integration-sql-ok');

  marker(psql(url,'db/tests/ctrl007_absent.sql'),'ctrl007-absent-ok');
  const failure=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
    ...Object.entries({...vars,ctrl007_test_fail_after_migration:'1'}).flatMap(([key,value])=>['--set',`${key}=${value}`]),
    '--file',path.join(root,'db/bootstrap/bootstrap_ctrl007.psql')],{cwd:root,encoding:'utf8',timeout:60000,env:processEnv()});
  assertInjectedBootstrapFailure(failure);
  marker(psql(url,'db/tests/ctrl007_absent.sql'),'ctrl007-absent-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl007.psql',vars),'ctrl007-bootstrap-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl007.psql',vars),'ctrl007-bootstrap-ok');
  marker(psql(url,'db/tests/007_ctrl007.sql'),'ctrl007-integration-sql-ok');
  marker(psql(url,'db/tests/ctrl007_guard_setup.sql'),'ctrl007-guard-setup-ok');
  const identicalOutputs=await Promise.all([
    contender(url,0,'identical-a'),contender(url,0,'identical-b')]);
  const transitionOutputs=await Promise.all([
    contender(url,1,'transition-a'),contender(url,2,'transition-b')]);
  if([...identicalOutputs,...transitionOutputs].some(output=>!output.includes('ctrl007-guard-contender-ok')))throw Error('concurrent incident callback marker absent');
  marker(psql(url,'db/tests/ctrl007_guard_verify.sql'),'ctrl007-guard-verify-ok');
  marker(psql(url,'db/tests/ctrl007_catalog_readback.sql'),'ctrl007-catalog-readback-ok');
  if(!psql(url,'db/tests/ctrl007_fingerprint.sql').stdout.includes('CTRL007_FINGERPRINT '))throw Error('CTRL007 fingerprint absent');
  process.stdout.write('ctrl007-matrix-ok timing,replay,concurrency,cost,successor,suppression,predecessors\nctrl007-concurrency-ok\nctrl007-cleanup-ok processes=0\nctrl007-postgres-ok\n');
}

if(process.argv[2]==='--self-test-target-safety')safetySelfTest();
else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
