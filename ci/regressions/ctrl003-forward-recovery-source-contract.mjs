import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ADMITTED_PATHS=Object.freeze([
  'docs/contracts/CTRL-003-forward-recovery.md',
  'docs/tasks/CTRL-003F.json',
  'db/migrations/005a_build_control_forward_coordinator_recovery.sql',
  'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',
  'db/tests/005a_ctrl003_forward_recovery.sql',
  'db/tests/ctrl003_forward_recovery_absent.sql',
  'db/tests/ctrl003_forward_recovery_catalog.sql',
  'db/tests/ctrl003_forward_recovery_setup.sql',
  'db/tests/ctrl003_forward_recovery_contender.sql',
  'db/tests/ctrl003_forward_recovery_verify.sql',
  'ci/regressions/ctrl003-forward-recovery-source-contract.mjs',
  'ci/regressions/ctrl003-forward-recovery-tests.mjs',
  'scripts/validate-ctrl003-forward-recovery.mjs',
  'scripts/test-ctrl003-forward-recovery-postgres.mjs'
].sort());
export const BASELINE=Object.freeze({
  files:353,bytes:7932019,
  manifest_sha256:'f9e4dd182480df539d743a0770f5deb6b9caa8d969438f820dc1d7abed8cde5e',
  identity_sha256:'0dc84994af179d64966254e9d3158ad543fcd6c2250ccb425e465a1825fe592a'
});
export const sha=value=>crypto.createHash('sha256').update(value).digest('hex');

export function inventory(root){
  const rows=[];
  const visit=dir=>{
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      const full=path.join(dir,entry.name),rel=path.relative(root,full).split(path.sep).join('/');
      if(entry.isSymbolicLink())throw Error('symlink forbidden: '+rel);
      if(entry.isDirectory())visit(full);
      else if(entry.isFile()){
        const bytes=fs.readFileSync(full),mode=(fs.statSync(full).mode&0o777).toString(8).padStart(3,'0');
        rows.push({path:rel,mode,bytes:bytes.length,sha256:sha(bytes)});
      }else throw Error('unsupported candidate entry: '+rel);
    }
  };
  visit(root); return rows.sort((a,b)=>a.path.localeCompare(b.path));
}
const manifest=rows=>sha(rows.map(x=>`${x.sha256}  ./${x.path}\n`).join(''));
const identities=rows=>sha(rows.map(x=>`${x.mode} ${x.bytes} ${x.sha256}  ./${x.path}\n`).join(''));
const liveSql=source=>source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/--[^\n]*/g,'');
const requireAll=(source,items,label)=>{for(const item of items)if(!source.includes(item))throw Error(`${label} missing ${item}`);};

export function validateMigration(source){
  const live=liveSql(source),compact=live.replace(/\s+/g,' ');
  requireAll(live,[
    'CREATE TABLE build_control.coordinator_capacity_revisions',
    'CREATE TABLE build_control.coordinator_forward_recoveries',
    'CREATE FUNCTION build_control.admit_coordinator_capacity_revision',
    'CREATE FUNCTION build_control.forward_recover_coordinator',
    "who := build_action.principal('issuer')",
    "who:=build_action.principal('actor')",
    "resource_class = 'INCLUDED_ZERO_COST'",
    'additional_spend_usd_micros = 0',
    'old_head.remaining_budget IS DISTINCT FROM 0',
    'historical coordinator authority is not revoked',
    'successor authority is absent, revoked, expired, or incompatible',
    'build_control.coordinator_assert_admission',
    'build_control.coordinator_authority_revocations',
    'build_control.lock_set_sha256',
    'forward recovery requires exact paused zero-capacity predecessor',
    'old authority must remain revoked',
    'successor authority is not currently compatible',
    'frozen canonical lock claims are incomplete or changed',
    'forward recovery generation is stale or nonconsecutive',
    "PERFORM build_control.coordinator_append_event(old_lease.lease_id,'superseded'",
    "convert_to('forward:'||(p->>'request_sha256'),'UTF8')",
    "PERFORM build_control.coordinator_append_event(new_lease_id,'resumed'",
    'changed forward recovery replay',
    'changed capacity revision replay',
    'prior.capacity_units IS DISTINCT FROM',
    'forward recovery request hash is not canonical',
    'revision.successor_principal_id<>who',
    "p->>'capacity_units' !~ '^[1-9][0-9]*$'",
    "p->>'new_runtime_generation' !~ '^[1-9][0-9]*$'",
    "p->>'lease_seconds' !~ '^[1-9][0-9]*$'",
    "prior.lease_seconds<>(p->>'lease_seconds')::integer",
    "lease_acquisition_key:='coord-acquire:forward:'||expected_request_sha",
    'prior.lease_acquisition_key<>lease_acquisition_key',
    "revision.lock_set_sha256,lease_acquisition_key,p->>'request_sha256','resume'",
    'paused lease already has a forward successor',
    'ENABLE ROW LEVEL SECURITY',
    'reject_mutation()','reject_sensitive_row()',
    'REVOKE ALL ON FUNCTION build_control.admit_coordinator_capacity_revision(jsonb)',
    'GRANT USAGE ON SCHEMA build_action TO veroxa_coordinator_guardian',
    'GRANT USAGE ON SCHEMA build_execution TO veroxa_coordinator_guardian',
    'GRANT USAGE ON SCHEMA build_control TO veroxa_action_issuer,veroxa_action_actor',
    'GRANT EXECUTE ON FUNCTION build_control.forward_recover_coordinator(jsonb)',
    'OWNER TO veroxa_coordinator_guardian'
  ],'migration');
  const functions=[...live.matchAll(/CREATE\s+FUNCTION\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)/gi)].map(m=>m[1].toLowerCase()).sort();
  if(functions.join(',')!=='build_control.admit_coordinator_capacity_revision,build_control.forward_recover_coordinator')throw Error('exact two-function surface required');
  if((live.match(/CREATE TABLE build_control\./g)||[]).length!==2)throw Error('exact two-table surface required');
  if(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+build_control\.resume_coordinator/i.test(live))throw Error('accepted CTRL003 resume API mutation forbidden');
  if(/\b(?:UPDATE|DELETE)\s+build_control\.(?:coordinator_authority_revocations|coordinator_lease_events|coordinator_leases|coordinator_capacity_revisions|coordinator_forward_recoveries)/i.test(live))throw Error('history mutation forbidden');
  if(/\b(?:top.?up|paid|purchase|billing|credit.card|provider|customer.data|credential|password|api.key)\b/i.test(live))throw Error('spend, provider, customer, or credential path forbidden');
  if(/\bFROM\s+build_action\./i.test(live))throw Error('coordinator guardian cannot directly read accepted action tables under RLS');
  if(/\b(?:COMMIT|ROLLBACK)\s*;/i.test(live))throw Error('migration cannot own transaction boundary');
  if(/SET\s+search_path\s*=\s*(?:public|pg_temp)/i.test(live))throw Error('unsafe search path');
  if(/\bIF\s+false\b|\bOR\s+true\b|\bAND\s+false\b/i.test(live))throw Error('unreachable or permissive predicate');
  if(!/new_runtime_generation\s*=\s*old_runtime_generation\s*\+\s*1/.test(compact))throw Error('receipt must enforce consecutive generation');
  if(!/expected_generation<>old_lease\.runtime_generation\+1/.test(compact))throw Error('runtime must enforce consecutive generation');
  if(!/revision\.additional_spend_usd_micros<>0/.test(compact))throw Error('runtime must reject nonzero spend');
  if(!/revision\.resource_class<>'INCLUDED_ZERO_COST'/.test(compact))throw Error('runtime must require included zero-cost resource class');
  if(!/expected_request_sha:=encode\(sha256\(convert_to\(jsonb_build_object\(/.test(compact)
    ||!/p->>'request_sha256'<>expected_request_sha/.test(compact))throw Error('runtime must recompute and compare canonical request hash');
  if(!/lease_acquisition_key:='coord-acquire:forward:'\|\|expected_request_sha/.test(compact)
    ||!/revision\.lock_set_sha256,lease_acquisition_key,p->>'request_sha256','resume'/.test(compact))throw Error('successor lease must use deterministic inherited acquisition key namespace');
  if(!/old_head\.remaining_budget IS DISTINCT FROM 0/.test(compact))throw Error('runtime must require exact zero checkpoint');
  if((live.match(/build_control\.coordinator_assert_admission\(/g)||[]).length!==2)throw Error('both admission and consumption must use accepted canonical admission validation');
  const capacityBody=live.slice(live.indexOf('CREATE FUNCTION build_control.admit_coordinator_capacity_revision'),live.indexOf('CREATE FUNCTION build_control.forward_recover_coordinator'));
  const capacityReplay=capacityBody.indexOf('SELECT * INTO prior FROM build_control.coordinator_capacity_revisions');
  const capacityHead=capacityBody.indexOf('SELECT * INTO old_head FROM build_control.coordinator_lease_heads');
  const capacityAdmission=capacityBody.indexOf('admission:=build_control.coordinator_assert_admission');
  const capacityIsolation=capacityBody.indexOf("IF current_setting('transaction_isolation')<>'read committed' THEN");
  const capacityInput=capacityBody.indexOf('IF p IS NULL OR NOT build_execution.exact_keys');
  if(capacityIsolation<0||capacityIsolation>capacityInput)throw Error('capacity admission must reject stale-snapshot isolation before state access');
  if(capacityReplay<0||capacityReplay>capacityHead||capacityReplay>capacityAdmission)throw Error('immutable capacity replay must precede mutable head and live admission validation');
  if(/clock_timestamp\(\)\s+NOT\s+BETWEEN\s+admission\.valid_from\s+AND\s+admission\.expires_at/i.test(compact))throw Error('inclusive admission expiry check forbidden');
  if(!/old_lease\.lock_set_sha256<>revision\.lock_set_sha256/.test(compact))throw Error('revision must bind the exact old lock set');
  if((live.match(/ENABLE ROW LEVEL SECURITY/g)||[]).length!==2||(live.match(/FORCE ROW LEVEL SECURITY/g)||[]).length!==0)throw Error('both tables require owner-bypass row security for guardian APIs');
  return true;
}

export function validateBootstrap(source){
  requireAll(source,['BEGIN;','COMMIT;','ROLLBACK;','005a_build_control_forward_coordinator_recovery.sql',
    "migration_id='005_build_control_forward_coordinator_recovery'",
    "VALUES('005_build_control_forward_coordinator_recovery'",
    'ctrl003f_migration_sha256','ctrl003f_test_fail_after_migration','ctrl003_forward_recovery_catalog.sql',
    "SELECT 'ctrl003f-bootstrap-ok'"],'bootstrap');
  const ids=[...source.matchAll(/(?:migration_id=|VALUES\()'([^']+)'/g)].map(match=>match[1]);
  if(ids.length!==3||ids.some(id=>!/^\d{3}_[a-z0-9_]+$/.test(id))
    ||ids.some(id=>id!=='005_build_control_forward_coordinator_recovery'))
    throw Error('bootstrap requires one exact schema-compatible CTRL003F migration id');
  return true;
}
export function validateDbSources(sources){
  const all=sources.join('\n');
  requireAll(all,['admit_coordinator_capacity_revision','forward_recover_coordinator',
    '005_build_control_forward_coordinator_recovery',
    'included zero-cost','revoked','remaining_budget','superseded','stale writer',
    'coordinator_assert_admission','stale_admission',
    'changed replay','stale snapshot','concurrent','distinct successors','injected atomic rollback','PUBLIC','row security','ctrl003f-postgres-ok'],'database tests');
  if(/WHEN\s+OTHERS\s+THEN\s+NULL/i.test(all))throw Error('tests cannot swallow unexpected errors');
  return true;
}
export function validateRunner(source){
  requireAll(source,['assertSafeTarget','CTRL003F_DISPOSABLE_DATABASE','CTRL003F_ISOLATED_CLUSTER',
    "u.pathname!=='/ctrl003f_ci'",'--self-test-target-safety','ctrl003f-runner-guard-ok',
    'coord-forward-recover:ctrl003f-race-a','coord-forward-recover:ctrl003f-race-b',
    'distinct-successor race mismatch','ctrl003f-postgres-ok'],'runner');
  if(/shell\s*:\s*true/i.test(source)||/execSync\s*\(/.test(source))throw Error('unsafe runner process path');
  return true;
}

export function validateSource(root){
  const rows=inventory(root),byPath=new Map(rows.map(r=>[r.path,r]));
  const admitted=rows.filter(r=>ADMITTED_PATHS.includes(r.path));
  const baseline=rows.filter(r=>!ADMITTED_PATHS.includes(r.path));
  if(admitted.length!==ADMITTED_PATHS.length||ADMITTED_PATHS.some(p=>!byPath.has(p)))throw Error('admitted path set incomplete');
  if(rows.some(r=>r.mode!=='644'&&r.mode!=='755'))throw Error('unsupported file mode');
  if(admitted.some(r=>r.mode!=='644'))throw Error('forward extension files must be mode 0644');
  const baseBytes=baseline.reduce((n,r)=>n+r.bytes,0);
  if(baseline.length!==BASELINE.files||baseBytes!==BASELINE.bytes||manifest(baseline)!==BASELINE.manifest_sha256||identities(baseline)!==BASELINE.identity_sha256)throw Error('accepted PR33 baseline changed');
  validateMigration(fs.readFileSync(path.join(root,'db/migrations/005a_build_control_forward_coordinator_recovery.sql'),'utf8'));
  validateBootstrap(fs.readFileSync(path.join(root,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql'),'utf8'));
  validateDbSources(ADMITTED_PATHS.filter(p=>p.startsWith('db/tests/')).map(p=>fs.readFileSync(path.join(root,p),'utf8')));
  validateRunner(fs.readFileSync(path.join(root,'scripts/test-ctrl003-forward-recovery-postgres.mjs'),'utf8'));
  JSON.parse(fs.readFileSync(path.join(root,'docs/tasks/CTRL-003F.json'),'utf8'));
  return {baseline:{files:baseline.length,bytes:baseBytes},candidate:{files:rows.length,bytes:rows.reduce((n,r)=>n+r.bytes,0),manifest_sha256:manifest(rows),identity_sha256:identities(rows)}};
}
