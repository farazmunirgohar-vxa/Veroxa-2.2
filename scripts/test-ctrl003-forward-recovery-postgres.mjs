import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');
export function assertSafeTarget(raw,env=process.env){
  if(env.CTRL003F_DISPOSABLE_DATABASE!=='YES'||env.CTRL003F_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw);
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('CTRL003F target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl003f_ci')throw Error('CTRL003F target must be postgres on exact disposable ctrl003f_ci database');
  if(u.search||u.hash)throw Error('CTRL003F target options forbidden'); return u.toString();
}
export function safetySelfTest(){
  const ok={CTRL003F_DISPOSABLE_DATABASE:'YES',CTRL003F_ISOLATED_CLUSTER:'YES'};
  const cases=[
    ['postgresql://postgres@127.0.0.1:5432/ctrl003f_ci',ok,true],
    ['postgresql://postgres@localhost/ctrl003f_ci',ok,true],
    ['postgresql://postgres@db.example/ctrl003f_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/postgres',ok,false],
    ['postgresql://user@127.0.0.1/ctrl003f_ci',ok,false],
    ['postgresql://postgres:secret@127.0.0.1/ctrl003f_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/ctrl003f_ci',{},false],
    ['postgresql://postgres@127.0.0.1/ctrl003f_ci?sslmode=require',ok,false]
  ];
  for(const [url,env,expected] of cases){let accepted=true;try{assertSafeTarget(url,env);}catch{accepted=false;}if(accepted!==expected)throw Error('target safety self-test mismatch');}
  process.stdout.write('ctrl003f-runner-guard-ok 8/8\n');
}
const env=()=>({...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'});
const run=(cmd,args)=>{const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:90000,env:env()});if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`);return r;};
const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);
const marker=(r,m)=>{if(!r.stdout.split(/\r?\n/).some(x=>x.includes(m)))throw Error('missing marker '+m);};
const contender=(url,key)=>new Promise((resolve,reject)=>{const c=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,'--set',`contender_key=${key}`,'--file',path.join(root,'db/tests/ctrl003_forward_recovery_contender.sql')],{cwd:root,env:env(),stdio:['ignore','pipe','pipe']});let o='',e='';c.stdout.on('data',b=>o+=b);c.stderr.on('data',b=>e+=b);const t=setTimeout(()=>c.kill('SIGKILL'),30000);c.on('error',reject);c.on('close',code=>{clearTimeout(t);resolve({code,stdout:o,stderr:e});});});
export async function main(){
  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);
  const migrations=['001_build_control_ctrl001','002_build_control_program_dag','003_build_control_coordinator_safety','004_build_control_action_authority','005_build_control_execution_atomic_pass'];
  const vars={}; for(let i=0;i<migrations.length;i++)vars[`ctrl00${i+1}_migration_sha256`]=sha(`db/migrations/${migrations[i]}.sql`);
  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars); psql(url,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl004.psql',vars); psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars);
  marker(psql(url,'db/tests/ctrl003_forward_recovery_absent.sql'),'ctrl003f-absent-ok');
  const ctrl003f=sha('db/migrations/005a_build_control_forward_coordinator_recovery.sql');
  const fail=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,'--set',`ctrl003f_migration_sha256=${ctrl003f}`,'--set','ctrl003f_test_fail_after_migration=1','--file',path.join(root,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql')],{cwd:root,encoding:'utf8',timeout:60000,env:env()});
  if(fail.status===0||!fail.stderr.includes('division by zero'))throw Error('transactional failure injection missing');
  marker(psql(url,'db/tests/ctrl003_forward_recovery_absent.sql'),'ctrl003f-absent-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',{ctrl003f_migration_sha256:ctrl003f}),'ctrl003f-bootstrap-ok');
  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl003-action-setup-ok');
  marker(psql(url,'db/tests/ctrl003_forward_recovery_setup.sql'),'ctrl003f-setup-ok');
  const outputs=await Promise.all([
    contender(url,'coord-forward-recover:ctrl003f-race-a'),
    contender(url,'coord-forward-recover:ctrl003f-race-b')
  ]);
  const winners=outputs.filter(x=>x.code===0),losers=outputs.filter(x=>x.code!==0);
  if(winners.length!==1||losers.length!==1||!winners[0].stdout.includes('ctrl003f-contender-ok')
    ||!/paused lease already has a forward successor/i.test(losers[0].stderr))
    throw Error(`distinct-successor race mismatch: ${JSON.stringify(outputs)}`);
  marker(psql(url,'db/tests/ctrl003_forward_recovery_verify.sql'),'ctrl003f-verify-ok');
  marker(psql(url,'db/tests/005a_ctrl003_forward_recovery.sql'),'ctrl003f-postgres-ok');
  marker(psql(url,'db/tests/ctrl003_forward_recovery_catalog.sql'),'ctrl003f-catalog-ok');
  process.stdout.write('ctrl003f-concurrency-ok\nctrl003f-rollback-ok\nctrl003f-postgres-ok\n');
}
if(process.argv[2]==='--self-test-target-safety')safetySelfTest();
else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
