import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');

export function assertSafeTarget(raw,env=process.env){
  if(env.CTRL005_DISPOSABLE_DATABASE!=='YES'||env.CTRL005_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw);
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('CTRL005 target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl005_ci')throw Error('CTRL005 target must be postgres on exact disposable ctrl005_ci database');
  if(u.search||u.hash)throw Error('CTRL005 target options forbidden');
  return u.toString();
}

export function safetySelfTest(){
  const ok={CTRL005_DISPOSABLE_DATABASE:'YES',CTRL005_ISOLATED_CLUSTER:'YES'};
  const cases=[
    ['postgresql://postgres@127.0.0.1:5432/ctrl005_ci',ok,true],
    ['postgresql://postgres@localhost/ctrl005_ci',ok,true],
    ['postgresql://postgres@db.example/ctrl005_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/postgres',ok,false],
    ['postgresql://user@127.0.0.1/ctrl005_ci',ok,false],
    ['postgresql://postgres:secret@127.0.0.1/ctrl005_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/ctrl005_ci',{},false],
    ['postgresql://postgres@127.0.0.1/ctrl005_ci?sslmode=require',ok,false]
  ];
  for(const [url,env,expected] of cases){let accepted=true;try{assertSafeTarget(url,env);}catch{accepted=false;}if(accepted!==expected)throw Error('target safety self-test mismatch');}
  process.stdout.write('ctrl005-runner-guard-ok 8/8\n');
}

const run=(cmd,args,options={})=>{
  const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:60000,env:{...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'},...options});
  if(r.status!==0)throw Error(`${cmd} failed ${r.status}: ${r.stderr}`); return r;
};
const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);
const marker=(r,m)=>{if(!r.stdout.split(/\r?\n/).map(x=>x.trim()).includes(m))throw Error('missing marker '+m);};
const raceProcess=(url,sql)=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,'--command',sql],{cwd:root,env:{...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'},stdio:['ignore','pipe','pipe']});
  let out='',err=''; child.stdout.on('data',b=>out+=b); child.stderr.on('data',b=>err+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject); child.on('close',code=>{clearTimeout(timer);code===0?resolve(out):reject(Error(`race process ${code}: ${err}`));});
});

export async function main(){
  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);
  const files=[1,2,3,4,5].map(n=>`db/migrations/00${n}_build_control_${['ctrl001','program_dag','coordinator_safety','action_authority','execution_atomic_pass'][n-1]}.sql`);
  const vars=Object.fromEntries(files.map((p,i)=>[`ctrl00${i+1}_migration_sha256`,sha(p)]));
  // Target creation and PostgreSQL provisioning are deliberately outside this
  // bounded runner. The caller supplies one already-disposable empty database.
  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{ctrl001_migration_sha256:vars.ctrl001_migration_sha256});
  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl004.psql',vars);
  marker(psql(url,'db/tests/ctrl005_absent.sql'),'ctrl005-absent-ok');
  const failure=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries({...vars,ctrl005_test_fail_after_migration:'1'}).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,'db/bootstrap/bootstrap_ctrl005.psql')],{cwd:root,encoding:'utf8',timeout:60000,env:{...process.env,PSQLRC:'/dev/null'}});
  if(failure.status===0||!failure.stderr.includes('division by zero'))throw Error('missing precise transactional bootstrap failure');
  marker(psql(url,'db/tests/ctrl005_absent.sql'),'ctrl005-absent-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars),'ctrl005-bootstrap-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars),'ctrl005-bootstrap-ok');
  marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');

  // A second disposable fixture commits the complete independently-attested
  // pre-close state. Two fresh sessions contend for the whole closeout, then
  // two more contend for the exact successor receipt.
  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');
  const closeSql=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.close_execution_pass_atomic('EXEC-ATTEMPT-CTRL005-001');`;
  const closeWinners=await Promise.all([raceProcess(url,closeSql),raceProcess(url,closeSql)]);
  const closeEventIds=closeWinners.map(output=>{
    const matches=output.match(/CTRL-EVT-[0-9a-f]{64}/g);
    if(matches?.length!==1)throw Error('closeout contender did not return one exact CTRL-EVT event');
    return matches[0];
  });
  if(closeEventIds[0]!==closeEventIds[1])throw Error('closeout contenders returned different events');
  const bundleSql=`SELECT concat_ws('|',
    (SELECT count(*) FROM build_execution.execution_closeout_links l
      JOIN build_control.task_transition_events e ON e.event_id=l.pass_event_id
      JOIN build_control.task_outbox_events o ON o.outbox_id=l.outbox_id AND o.event_id=e.event_id
      WHERE l.execution_attempt_id='EXEC-ATTEMPT-CTRL005-001' AND e.task_id='CTRL-850'
        AND e.event_type='build.task.passed.successor_projection'),
    (SELECT count(*) FROM build_control.task_versions WHERE task_id='CTRL-850' AND version=2 AND status='verified_candidate'),
    (SELECT count(*) FROM build_control.task_versions WHERE task_id='CTRL-850' AND version=3 AND status='passed'),
    (SELECT count(*) FROM build_control.coordinator_lease_events WHERE lease_id='LEASE-CTRL005-850' AND event_kind='released'),
    (SELECT count(*) FROM build_control.task_lock_releases WHERE task_id='CTRL-850'),
    (SELECT count(*) FROM build_control.current_state_invalidations WHERE task_id='CTRL-850' AND task_version=3),
    (SELECT count(*) FROM build_control.task_transition_events WHERE task_id='CTRL-850' AND task_version=3
      AND event_type='build.task.passed.successor_projection'),
    (SELECT count(*) FROM build_control.task_outbox_events o JOIN build_control.task_transition_events e USING(event_id)
      WHERE e.task_id='CTRL-850' AND e.event_type='build.task.passed.successor_projection'),
    (SELECT count(*) FROM build_control.task_pass_closeouts WHERE task_id='CTRL-850' AND passed_task_version=3
      AND build_control.task_pass_bundle_is_complete('CTRL-850',3)))`;
  const verifyBundle=run('psql',['-X','--tuples-only','--no-align','--dbname',url,'--command',bundleSql]).stdout.trim();
  if(verifyBundle!=='1|1|1|1|1|1|1|1|1')throw Error('concurrent closeout did not leave one complete atomic winner: '+verifyBundle);
  const receiptFacts=run('psql',['-X','--tuples-only','--no-align','--dbname',url,'--command',`SELECT concat_ws('|',l.outbox_id,l.pass_event_id,e.event_sha256,e.successor_task_id,e.successor_task_version)
    FROM build_execution.execution_closeout_links l JOIN build_control.task_transition_events e ON e.event_id=l.pass_event_id
    WHERE l.execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'`]).stdout.trim().split('|');
  if(receiptFacts.length!==5)throw Error('closeout receipt facts absent');
  const receiptSql=`SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_execution.consume_successor_outbox('${receiptFacts[0]}','${receiptFacts[1]}','${receiptFacts[2]}','${receiptFacts[3]}',${Number(receiptFacts[4])},repeat('5',64));`;
  const receiptWinners=await Promise.all([raceProcess(url,receiptSql),raceProcess(url,receiptSql)]);
  if(receiptWinners.some(x=>!x.includes('55555555')))throw Error('receipt contender did not complete');
  const verifyReceipt=run('psql',['-X','--tuples-only','--no-align','--dbname',url,'--command',`SELECT count(*)
    FROM build_execution.successor_outbox_receipts r
    JOIN build_execution.execution_closeout_links l ON l.outbox_id=r.outbox_id AND l.pass_event_id=r.pass_event_id
    JOIN build_control.task_transition_events e ON e.event_id=r.pass_event_id AND e.event_sha256=r.event_sha256
    WHERE l.execution_attempt_id='EXEC-ATTEMPT-CTRL005-001'
      AND r.successor_task_id=e.successor_task_id AND r.successor_task_version=e.successor_task_version
      AND r.consumer_principal_id='PRINCIPAL-TEST-ACTOR' AND r.receipt_sha256=repeat('5',64)`]);
  if(verifyReceipt.stdout.trim()!=='1')throw Error('concurrent receipt consumption did not leave one exact receipt');
  marker(psql(url,'db/tests/ctrl005_catalog_readback.sql'),'ctrl005-catalog-readback-ok');
  if(!psql(url,'db/tests/ctrl005_fingerprint.sql').stdout.includes('CTRL005_FINGERPRINT '))throw Error('fingerprint absent');
  process.stdout.write('ctrl005-concurrency-ok\nctrl005-postgres-ok\n');
}

if(process.argv[2]==='--self-test-target-safety')safetySelfTest();
else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
