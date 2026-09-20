import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export function assertSafeTarget(value) {
  const u=new URL(value);
  if (u.protocol!=='postgres:' && u.protocol!=='postgresql:') throw Error('PostgreSQL URL required');
  if (!['127.0.0.1','localhost','::1','[::1]'].includes(u.hostname)) throw Error('only loopback disposable PostgreSQL is allowed');
  if (!u.pathname.slice(1).startsWith('veroxa_ctrl005_')) throw Error('database name must start veroxa_ctrl005_');
  if (u.search || u.hash) throw Error('URL options are prohibited');
  return u;
}
const sha=(path)=>createHash('sha256').update(readFileSync(path)).digest('hex');
export const requiredRuntimeCases=[
  'clean_absence','rollback_after_migration','install','checksum_noop','catalog_acl',
  'positive_atomic_pass','executor_false_claim','missing_evidence','candidate_mutation',
  'contradictory_or_corrupt_evidence','incomplete_or_ambiguous_journal','wrong_successor',
  'verifier_mutation','release_verify_close_order','interrupted_transaction_rollback',
  'idempotent_exact_replay','backup_restore','restored_state_equality',
];
if(process.argv.includes('--print-contract')){console.log(JSON.stringify({schema:'CTRL005_RUNTIME_MATRIX/v1',cases:requiredRuntimeCases}));process.exit(0);}
if (process.argv.includes('--self-test-target-safety')) {
  let checks=0;
  for (const unsafe of ['postgres://db.example/veroxa_ctrl005_x','postgres://localhost/postgres','https://localhost/veroxa_ctrl005_x','postgres://localhost/veroxa_ctrl005_x?sslmode=disable']) {
    checks++; try { assertSafeTarget(unsafe); throw Error('unsafe target accepted'); } catch (e) { if (e.message==='unsafe target accepted') throw e; }
  }
  assertSafeTarget('postgres://localhost/veroxa_ctrl005_fixture'); checks++;
  if(requiredRuntimeCases.length!==18||new Set(requiredRuntimeCases).size!==18)throw Error('runtime matrix is incomplete or duplicated');checks+=18;
  console.log(JSON.stringify({status:'CTRL005_TARGET_SAFETY_AND_MATRIX_PASS',checks,target_checks:5,matrix_cases:18,sql_executed:false}));
  process.exit(0);
}
const databaseUrl=process.env.CTRL005_DATABASE_URL;
if (!databaseUrl) throw Error('CTRL005_DATABASE_URL is required');
assertSafeTarget(databaseUrl);
const vars=[1,2,3,4,5].flatMap((n)=>['-v',`ctrl00${n}_migration_sha256=${sha(`db/migrations/00${n}_${['build_control_ctrl001','build_control_program_dag','build_control_coordinator_safety','build_control_action_authority','build_control_execution_atomic_pass'][n-1]}.sql`)}`]);
const run=(args)=>{const r=spawnSync('psql',['-X','--no-psqlrc','--set','ON_ERROR_STOP=1','--dbname',databaseUrl,...args],{stdio:'inherit',env:{...process.env,PGAPPNAME:'veroxa-ctrl005-disposable-test'}});if(r.error)throw r.error;if(r.status!==0)throw Error(`psql exited ${r.status}`);};
run([...vars,'-f','db/bootstrap/bootstrap_ctrl001.psql']);
run([...vars,'-f','db/bootstrap/bootstrap_ctrl002.psql']);
run([...vars,'-f','db/bootstrap/bootstrap_ctrl003.psql']);
run([...vars,'-f','db/bootstrap/bootstrap_ctrl004.psql']);
run(['-f','db/tests/ctrl005_rollback.psql']);
run([...vars,'-f','db/bootstrap/bootstrap_ctrl005.psql']);
run(['-f','db/tests/005_ctrl005.sql']);
run([...vars,'-f','db/bootstrap/bootstrap_ctrl005.psql']);
console.log(JSON.stringify({status:'CTRL005_POSTGRES_INSTALL_CATALOG_NOOP_PASS_RUNTIME_MATRIX_PENDING',database:new URL(databaseUrl).pathname.slice(1),executed:['clean_absence','rollback_after_migration','install','catalog_acl','checksum_noop'],pending:requiredRuntimeCases.filter(x=>!['clean_absence','rollback_after_migration','install','catalog_acl','checksum_noop'].includes(x))}));
