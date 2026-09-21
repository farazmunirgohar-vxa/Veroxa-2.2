import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
export function assertSafeTarget(raw,env=process.env){
  if(env.CTRL008_DISPOSABLE_DATABASE!=='YES'||env.CTRL008_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw);
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('CTRL008 target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl008_ci')throw Error('CTRL008 target must be postgres on exact disposable ctrl008_ci database');
  if(u.search||u.hash)throw Error('CTRL008 target options forbidden');
  return u.toString();
}
export function assertSafeAuxiliaryTarget(raw,primaryRaw,env=process.env){
  const u=new URL(raw),primary=new URL(assertSafeTarget(primaryRaw,env));
  if(env.CTRL008_DISPOSABLE_DATABASE!=='YES'||env.CTRL008_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('predecessor target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl008_ci')throw Error('predecessor target must use exact disposable ctrl008_ci database');
  if(u.search||u.hash||u.hostname!==primary.hostname||!u.port||!primary.port||u.port===primary.port)throw Error('predecessor target must be a distinct isolated cluster');
  return u.toString();
}
export function safetySelfTest(){
  const ok={CTRL008_DISPOSABLE_DATABASE:'YES',CTRL008_ISOLATED_CLUSTER:'YES'};
  const cases=[
    ['postgresql://postgres@127.0.0.1:5432/ctrl008_ci',ok,true],
    ['postgresql://postgres@localhost/ctrl008_ci',ok,true],
    ['postgresql://postgres@db.example/ctrl008_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/postgres',ok,false],
    ['postgresql://user@127.0.0.1/ctrl008_ci',ok,false],
    ['postgresql://postgres:secret@127.0.0.1/ctrl008_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/ctrl008_ci',{},false],
    ['postgresql://postgres@127.0.0.1/ctrl008_ci?sslmode=require',ok,false]
  ];
  for(const [url,env,expected] of cases){let accepted=true;try{assertSafeTarget(url,env);}catch{accepted=false;}if(accepted!==expected)throw Error('target safety self-test mismatch');}
  const primary='postgresql://postgres@127.0.0.1:5432/ctrl008_ci';
  const aux=[
    ['postgresql://postgres@127.0.0.1:5433/ctrl008_ci',primary,ok,true],
    ['postgresql://postgres@localhost:5433/ctrl008_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5432/ctrl008_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5433/other',primary,ok,false]
  ];
  for(const [url,main,env,expected] of aux){let accepted=true;try{assertSafeAuxiliaryTarget(url,main,env);}catch{accepted=false;}if(accepted!==expected)throw Error('auxiliary target safety self-test mismatch');}
  process.stdout.write('ctrl008-runner-guard-ok 12/12\n');
}

const processEnv=()=>({...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'});
const run=(cmd,args,options={})=>{const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:180000,env:processEnv(),...options});if(result.status!==0)throw Error(`${cmd} failed ${result.status}: ${result.stdout}\n${result.stderr}`);return result;};
const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);
const marker=(result,value)=>{if(!result.stdout.split(/\r?\n/).map(x=>x.trim()).includes(value))throw Error('missing marker '+value);};
export function assertSessionHelperImports(){
  for(const file of ['db/tests/ctrl008_terminal_setup.sql','db/tests/ctrl008_terminal_contender.sql',
    'db/tests/ctrl008_terminal_verify.sql']){
    const source=fs.readFileSync(path.join(root,file),'utf8');
    if(source.split('\\ir ctrl004_helpers.sql').length!==2)
      throw Error('CTRL008 separate psql session must import helpers exactly once: '+file);
  }
  return true;
}
export function assertInjectedBootstrapFailure(result){
  const detail=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.status===0)throw Error('missing transactional CTRL008 bootstrap failure');
  if(!detail.includes('division by zero'))throw Error(`unexpected CTRL008 bootstrap error before injected sentinel:\n${detail}`);
}
export function assertUnknownContenderFailure(result){
  const detail=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.status===0)throw Error('unknown CTRL008 contender kind was accepted');
  if(!/ERROR:\s+unknown CTRL008 contender kind(?:\r?\n|$)/.test(detail)
    ||/syntax error/i.test(detail))
    throw Error(`unknown CTRL008 contender did not reach the deliberate rejection:\n${detail}`);
  return true;
}
const contender=(url,kind)=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--set',`contender_kind=${kind}`,'--dbname',url,'--file',path.join(root,'db/tests/ctrl008_terminal_contender.sql')],{cwd:root,env:processEnv(),stdio:['ignore','pipe','pipe']});
  let output='',error='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>error+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(Error(`contender ${kind} ${code}: ${output}\n${error}`));});
});
const unknownContender=url=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--set','contender_kind=unknown',
    '--dbname',url,'--file',path.join(root,'db/tests/ctrl008_terminal_contender.sql')],
  {cwd:root,env:processEnv(),stdio:['ignore','pipe','pipe']});
  let output='',error='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>error+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);try{
    assertUnknownContenderFailure({status:code,stdout:output,stderr:error});resolve();
  }catch(failure){reject(failure);}});
});
const fingerprint=(url)=>{
  const output=psql(url,'db/tests/ctrl008_fingerprint.sql').stdout;
  const match=output.match(/CTRL008_FINGERPRINT ([0-9a-f]{64})/);
  if(!match)throw Error('CTRL008 fingerprint absent');
  return match[1];
};
const restoreFingerprint=(sourceUrl,restoreUrl)=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl008-restore-'));
  const dump=path.join(dir,'ctrl008.dump');
  try{
    const roleOutput=run('psql',['-X','--tuples-only','--no-align','--dbname',sourceUrl,'--command',
      "SELECT rolname FROM pg_roles WHERE rolname ~ '^(veroxa_|ctrl004_test_)' ORDER BY rolname"]).stdout;
    const roles=roleOutput.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const target=new URL(restoreUrl),database=target.pathname.slice(1),maintenance=new URL(restoreUrl);
    maintenance.pathname='/postgres';
    for(const role of roles){
      if(!/^[a-z][a-z0-9_]{2,62}$/.test(role))throw Error('unsafe restore role name');
      const literal=`'${role.replaceAll("'","''")}'`;
      run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',maintenance.toString(),'--command',
        `DO $role$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname=${literal}) THEN EXECUTE format('CREATE ROLE %I',${literal}); END IF; END $role$;`]);
    }
    run('pg_dump',['--format=custom','--dbname',sourceUrl,'--file',dump]);
    run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',maintenance.toString(),'--command',
      `DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`]);
    run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',maintenance.toString(),'--command',
      `CREATE DATABASE "${database}"`]);
    run('pg_restore',['--exit-on-error','--dbname',restoreUrl,dump]);
    return fingerprint(restoreUrl);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
};

export async function main(){
  assertSessionHelperImports();
  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);
  const restoreUrl=assertSafeAuxiliaryTarget(process.env.PREDECESSOR_TEST_DATABASE_URL??'',url,process.env);
  const files={
    ctrl001:'db/migrations/001_build_control_ctrl001.sql',ctrl002:'db/migrations/002_build_control_program_dag.sql',
    ctrl003:'db/migrations/003_build_control_coordinator_safety.sql',ctrl004:'db/migrations/004_build_control_action_authority.sql',
    ctrl005:'db/migrations/005_build_control_execution_atomic_pass.sql',ctrl003f:'db/migrations/005a_build_control_forward_coordinator_recovery.sql',
    ctrl006:'db/migrations/006_build_control_recovery_reconciliation.sql',ctrl007:'db/migrations/007_build_control_liveness_progress_guard.sql',
    ctrl008:'db/migrations/008_build_control_terminal_control.sql'};
  const vars=Object.fromEntries(Object.entries(files).map(([k,v])=>[`${k}_migration_sha256`,sha(v)]));
  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);psql(url,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl004.psql',vars);marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars);
  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl006.psql',vars);marker(psql(url,'db/tests/006_ctrl006.sql'),'ctrl006-integration-sql-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl007.psql',vars);marker(psql(url,'db/tests/007_ctrl007.sql'),'ctrl007-integration-sql-ok');
  marker(psql(url,'db/tests/ctrl008_absent.sql'),'ctrl008-absent-ok');
  const failure=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
    ...Object.entries({...vars,ctrl008_test_fail_after_migration:'1'}).flatMap(([k,v])=>['--set',`${k}=${v}`]),
    '--file',path.join(root,'db/bootstrap/bootstrap_ctrl008.psql')],{cwd:root,encoding:'utf8',timeout:60000,env:processEnv()});
  assertInjectedBootstrapFailure(failure);marker(psql(url,'db/tests/ctrl008_absent.sql'),'ctrl008-absent-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl008.psql',vars),'ctrl008-bootstrap-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl008.psql',vars),'ctrl008-bootstrap-ok');
  marker(psql(url,'db/tests/008_ctrl008.sql'),'ctrl008-integration-sql-ok');
  marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');
  await unknownContender(url);
  const cross=await Promise.all([contender(url,'terminal'),contender(url,'action')]);
  if(!cross[0].includes('ctrl008-cross-terminal-ok')||!cross[1].includes('ctrl008-cross-action-ok'))
    throw Error('terminal-vs-action serialization marker absent');
  if(cross.some(x=>/deadlock detected|40P01/i.test(x)))throw Error('terminal-vs-action deadlock');
  const settled=await contender(url,'settle');
  if(!settled.includes('ctrl008-cross-settle-ok'))throw Error('cross-API settlement marker absent');
  const terminals=await Promise.all([contender(url,'terminal'),contender(url,'terminal')]);
  if(terminals.some(x=>!x.includes('ctrl008-cross-terminal-ok')||/deadlock detected|40P01/i.test(x)))
    throw Error('terminal-vs-terminal serialization failed');
  marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');
  marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');
  const originalFingerprint=fingerprint(url);
  const restoredFingerprint=restoreFingerprint(url,restoreUrl);
  if(restoredFingerprint!==originalFingerprint)throw Error(`CTRL008 backup/restore fingerprint mismatch ${originalFingerprint} ${restoredFingerprint}`);
  process.stdout.write('ctrl008-matrix-ok revoke,drain,hold,seal,replay,terminal-vs-action,terminal-vs-terminal,stale-writers,crash,predecessors,backup-restore\nctrl008-concurrency-ok no-deadlock\nctrl008-restore-ok fingerprint='+originalFingerprint+'\nctrl008-cleanup-ok processes=0\nctrl008-postgres-ok\n');
}

if(process.argv[2]==='--self-test-target-safety')safetySelfTest();
else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
