import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ADMITTED_PATHS=Object.freeze([
  'ci/regressions/ctrl007-source-contract.mjs',
  'ci/regressions/ctrl007-tests.mjs',
  'db/bootstrap/bootstrap_ctrl007.psql',
  'db/migrations/007_build_control_liveness_progress_guard.sql',
  'db/tests/007_ctrl007.sql',
  'db/tests/ctrl007_absent.sql',
  'db/tests/ctrl007_catalog_readback.sql',
  'db/tests/ctrl007_fingerprint.sql',
  'db/tests/ctrl007_guard_contender.sql',
  'db/tests/ctrl007_guard_setup.sql',
  'db/tests/ctrl007_guard_verify.sql',
  'docs/contracts/CTRL-007-liveness-progress-guard.md',
  'docs/tasks/CTRL-007.json',
  'scripts/test-ctrl007-postgres.mjs',
  'scripts/validate-ctrl007.mjs'
].sort());

export const BASELINE=Object.freeze({
  files:382,bytes:8286200,
  manifest_sha256:'8da9916935d103eafd0b6737d5872a5777c8060b9994ab76b2660fec050a52de',
  identity_sha256:'96d962bdec785d73209cd67097a617c41fd8724b03c766bd6f86e25ebfdc382d'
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
      }else throw Error('unsupported entry: '+rel);
    }
  };
  visit(root);
  return rows.sort((a,b)=>a.path.localeCompare(b.path));
}
const summarize=rows=>({
  files:rows.length,
  bytes:rows.reduce((sum,row)=>sum+row.bytes,0),
  manifest_sha256:sha(rows.map(row=>`${row.sha256}  ./${row.path}\n`).join('')),
  identity_sha256:sha(rows.map(row=>`${row.mode} ${row.bytes} ${row.sha256}  ./${row.path}\n`).join(''))
});

const stripComments=source=>{
  let out='',line=false,block=0,quote='',dollar='',escaped=false;
  for(let i=0;i<source.length;){
    const c=source[i],n=source[i+1];
    if(line){if(c==='\n'){line=false;out+='\n';}else out+=' ';i++;continue;}
    if(block){if(c==='/'&&n==='*'){block++;out+='  ';i+=2;continue;}if(c==='*'&&n==='/'){block--;out+='  ';i+=2;continue;}out+=c==='\n'?'\n':' ';i++;continue;}
    if(dollar){if(source.startsWith(dollar,i)){out+=dollar;i+=dollar.length;dollar='';}else{out+=c;i++;}continue;}
    if(quote){out+=c;i++;if(escaped){escaped=false;continue;}if(c==='\\'){escaped=true;continue;}if(c===quote){if(source[i]===quote){out+=source[i++];}else quote='';}continue;}
    if(c==='-'&&n==='-'){line=true;out+='  ';i+=2;continue;}
    if(c==='/'&&n==='*'){block=1;out+='  ';i+=2;continue;}
    const tag=c==='$'?source.slice(i).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/)?.[0]:null;
    if(tag){dollar=tag;out+=tag;i+=tag.length;continue;}
    if(c==="'"||c==='"'){quote=c;out+=c;i++;continue;}
    out+=c;i++;
  }
  return out;
};
const required=(source,parts,label)=>{
  for(const part of parts)if(!source.includes(part))throw Error(`${label} missing: ${part}`);
};

const PROJECTION_COLUMNS=Object.freeze([
  ['incident_id','text','pg_catalog','text'],
  ['incident_version','integer','pg_catalog','int4'],
  ['project','text','pg_catalog','text'],
  ['task_id','text','pg_catalog','text'],
  ['task_version','integer','pg_catalog','int4'],
  ['attempt_id','text','pg_catalog','text'],
  ['lease_id','text','pg_catalog','text'],
  ['runtime_generation','bigint','pg_catalog','int8'],
  ['fence_token','bigint','pg_catalog','int8'],
  ['exact_verified_state','USER-DEFINED','build_execution','ctrl007_state'],
  ['last_useful_evidence_sha256','text','pg_catalog','text'],
  ['last_useful_at','timestamp with time zone','pg_catalog','timestamptz'],
  ['why_stopped_or_unobservable','text','pg_catalog','text'],
  ['recovery_attempted_and_result','text','pg_catalog','text'],
  ['other_approved_work','text','pg_catalog','text'],
  ['action_needed_from_faraz','text','pg_catalog','text'],
  ['automatic_retry_condition','text','pg_catalog','text'],
  ['retry_after','timestamp with time zone','pg_catalog','timestamptz'],
  ['evidence_set_sha256','text','pg_catalog','text'],
  ['incident_evidence_sha256','text','pg_catalog','text']
]);

export function validateCatalogReadback(source){
  const live=stripComments(source);
  const canonical=live.replace(/\s+/g,' ').replace(/\s*,\s*/g,',')
    .replace(/\(\s+/g,'(').replace(/\s+\)/g,')').trim();
  const tuples=PROJECTION_COLUMNS.map(([name,type,schema,udt],index)=>
    `jsonb_build_array(${index+1},'${name}','${type}','${schema}','${udt}')`).join(',');
  const columns=PROJECTION_COLUMNS.map(([name])=>`p.${name}`).join(',');
  required(canonical,[
    `jsonb_build_array(${tuples})`,
    `SELECT ${columns} INTO STRICT projection_row FROM build_execution.guard_incident_projection p ORDER BY p.incident_version,p.incident_id LIMIT 1;`,
    '(SELECT count(*) FROM jsonb_each(to_jsonb(projection_row)))<>20',
    "jsonb_each(to_jsonb(projection_row)) field WHERE field.value='null'::jsonb"
  ],'catalog readback');
  if(/\bjsonb_object_length\s*\(/i.test(live)){
    throw Error('catalog readback cannot use unsupported jsonb_object_length');
  }
  if(/PERFORM\s+1\s+FROM\s+build_execution\.guard_incident_projection\s+WHERE\s+false/i.test(live)){
    throw Error('catalog readback cannot use a zero-row literal projection');
  }
  return true;
}

export function validateIntegrationFixture(source){
  const live=stripComments(source);
  const canonical=live.replace(/\s+/g,' ').replace(/\s*,\s*/g,',')
    .replace(/\(\s+/g,'(').replace(/\s+\)/g,')').trim();
  required(canonical,[
    'JOIN build_control.coordinator_lease_heads h USING(lease_id)',
    "WHERE l.task_id='CTRL-840' AND l.attempt_id='ATTEMPT-CTRL-840-ACTION' AND l.leader_lease_id IS NULL ORDER BY l.runtime_generation DESC,l.fence_token DESC LIMIT 1",
    "l.program_id='PROGRAM-ACTION-PROOF' AND l.wave_id='WAVE-ACTION-PROOF-001'",
    "l.coordinator_id=:'current_coordinator_id'",
    "l.runtime_generation=(:'current_runtime_generation')::bigint",
    "l.leader_fence_token=(:'current_leader_fence_token')::bigint",
    "h.event_kind NOT IN ('released','superseded','drain','fence')",
    'clock_timestamp()<h.expires_at',
    'successor fixture requires current valid exact leader authority',
    "'CTRL-841',1,'ATTEMPT-CTRL007-SUCCESSOR',:'current_coordinator_id',(:'current_runtime_generation')::bigint",
    'valid policy request returns exact deterministic policy id',
    'valid observation request returns exact deterministic observation id',
    'valid evaluation request returns exact deterministic evaluation id',
    'valid incident request stores exact deterministic callback id'
  ],'integration fixture');
  if((canonical.match(/l\.leader_lease_id IS NULL/g)??[]).length<2){
    throw Error('integration fixture must bind and recheck the exact leader lease');
  }
  if(canonical.includes('COORDINATOR-CTRL007-SUCCESSOR')){
    throw Error('successor fixture cannot substitute a different leader coordinator');
  }
  return true;
}

export function validateMigration(source){
  const live=stripComments(source),compact=live.replace(/\s+/g,' ');
  required(live,[
    'CREATE TABLE build_execution.guard_policies',
    'CREATE TABLE build_execution.guard_observations',
    'CREATE TABLE build_execution.guard_evaluations',
    'CREATE TABLE build_execution.guard_incidents',
    'CREATE TABLE build_execution.guard_incident_callbacks',
    'CREATE FUNCTION build_execution.admit_guard_policy',
    'CREATE FUNCTION build_execution.record_guard_observation',
    'CREATE FUNCTION build_execution.evaluate_guard',
    'CREATE FUNCTION build_execution.record_guard_incident',
    'CREATE FUNCTION build_execution.ctrl007_trusted_instant',
    "'HEARTBEAT','USEFUL_PROGRESS','EXPECTED_OPERATION','RESOURCE_USAGE'",
    "'RECOVERY_OBSERVATION','SUCCESSOR_EXECUTION'",
    "'HEALTHY','HEARTBEAT_MISSING','NO_USEFUL_PROGRESS','SUCCESSOR_START_LATE'",
    "'RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED','RECOVERY_OVERDUE'",
    "evidence_kind IN (",
    "'PATCH_SAVED','TEST_STAGE_COMPLETED','FAILURE_DIAGNOSED','DEPENDENCY_ACCEPTED'",
    "policy.heartbeat_expected_seconds",
    "policy.heartbeat_missing_seconds",
    "policy.successor_start_seconds",
    "policy.recovery_seconds",
    "policy.no_progress_seconds",
    "guard observation is reordered or nonmonotonic",
    "future guard fact rejected",
    "future guard evaluation instant rejected",
    "future trusted policy epoch rejected",
    "guard observation predates trusted policy epoch",
    "guard observation backdates an existing evaluation",
    "resource_count=0",
    "resource_total>=policy.capacity_units",
    "resource_unit<>'INCLUDED_UNIT' OR resource_delta<0",
    "guard_incident_policy_version UNIQUE(policy_id,incident_version)",
    "'ctrl007-incident-stream:'||policy.policy_id",
    "JOIN build_execution.guard_evaluations e\n  ON e.evaluation_id=i.evaluation_id AND e.policy_id=i.policy_id",
    "JOIN build_execution.guard_policies p ON p.policy_id=i.policy_id",
    "successor execution lacks exact accepted handoff receipt and planned head",
    "included-resource capacity evidence is unknown or contradictory",
    "changed guard observation replay",
    "changed guard evaluation replay",
    "changed guard incident callback replay",
    "incident.incident_id IS NOT NULL",
    "CONTINUE_INDEPENDENT_ELIGIBLE_WORK",
    "INCLUDED_CAPACITY_DECISION_REQUIRED",
    "ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY",
    "CREATE TRIGGER immutable_ctrl007_row BEFORE UPDATE OR DELETE",
    "SET search_path=pg_catalog,build_execution",
    "REVOKE ALL ON TABLE build_execution.guard_policies",
    "FROM PUBLIC",
    "GRANT EXECUTE ON FUNCTION build_execution.admit_guard_policy(jsonb)",
    "TO veroxa_action_actor",
    "TO veroxa_action_attestor"
  ],'migration');
  const forbidden=[
    /CREATE\s+(?:TABLE|FUNCTION|VIEW)\s+[^\s(]*(?:controller|scheduler|runner|dispatcher|publisher|notifier)/i,
    /\bpg_cron\b|\bdblink\b|\bhttp_(?:get|post)\b/i,
    /\bUPDATE\s+build_execution\.guard_|\bDELETE\s+FROM\s+build_execution\.guard_/i,
    /\bconsume_successor_outbox\s*\(/i,
    /\bforward_recover_coordinator\s*\(|\bresume_coordinator\s*\(/i,
    /\bclose_execution_pass_atomic\s*\(/i,
    /\bIF\s+(?:false|1\s*=\s*0)\s+THEN/i
  ];
  for(const re of forbidden)if(re.test(live))throw Error('forbidden CTRL007 scope or dead-code construct: '+re);
  if(!/fact_kind='HEARTBEAT'.*fact_kind='USEFUL_PROGRESS'/s.test(compact))throw Error('heartbeat and useful progress must remain separate queries');
  if(/event_kind\s*=\s*'heartbeat'.{0,240}(PATCH_SAVED|TEST_STAGE_COMPLETED)/is.test(compact))throw Error('heartbeat cannot count as progress');
  if(!/receipt IS NOT NULL AND successor\.observation_id IS NULL/s.test(compact))throw Error('receipt alone cannot prove successor execution');
  if(!/operation\.operation_expected_until>=at_time/s.test(compact))throw Error('expected operation must protect unchanged long work');
  if(!/ctrl007_trusted_instant\(p->>'observed_at'\)/s.test(compact))throw Error('stored observation instant must be canonical and digest bound');
  if(!/resource_count=0.*resource_total>=policy\.capacity_units/s.test(compact))throw Error('included usage must fail closed and exhaust at equality');
  for(const [variable,prefix] of [
    ['expected','GUARD-POLICY-'],['expected','GUARD-OBS-'],
    ['expected','GUARD-EVAL-'],['cid','GUARD-CALLBACK-']
  ]){
    const expression=new RegExp(`${variable}\\s*:=\\s*'${prefix}'::text\\s*\\|\\|\\s*\\(p->>'request_sha256'\\)`);
    if(!expression.test(compact))throw Error(`${prefix} id must use explicitly grouped text extraction`);
  }
  if(/JOIN build_execution\.guard_evaluations e USING\s*\(evaluation_id\).*JOIN build_execution\.guard_policies p USING\s*\(policy_id\)/s.test(compact))throw Error('incident projection join cannot expose ambiguous policy_id');
  return true;
}

export function validateSource(root){
  const rows=inventory(root),byPath=new Map(rows.map(row=>[row.path,row]));
  for(const admitted of ADMITTED_PATHS){
    const row=byPath.get(admitted);
    if(!row)throw Error('missing admitted CTRL007 path: '+admitted);
    if(row.mode!=='644')throw Error('CTRL007 path must be mode 0644: '+admitted);
  }
  const additions=rows.filter(row=>!ADMITTED_PATHS.includes(row.path));
  const baseline=summarize(additions);
  for(const key of Object.keys(BASELINE))if(baseline[key]!==BASELINE[key])throw Error(`baseline ${key} mismatch`);
  const extras=rows.filter(row=>!additions.includes(row)&&!ADMITTED_PATHS.includes(row.path));
  if(extras.length)throw Error('unadmitted CTRL007 path: '+extras[0].path);
  validateMigration(fs.readFileSync(path.join(root,'db/migrations/007_build_control_liveness_progress_guard.sql'),'utf8'));
  validateCatalogReadback(fs.readFileSync(path.join(root,'db/tests/ctrl007_catalog_readback.sql'),'utf8'));
  validateIntegrationFixture(fs.readFileSync(path.join(root,'db/tests/007_ctrl007.sql'),'utf8'));
  const task=JSON.parse(fs.readFileSync(path.join(root,'docs/tasks/CTRL-007.json'),'utf8'));
  if(task.task_id!=='CTRL-007'||task.status!=='SOURCE_CANDIDATE'||task.acceptance_criteria?.length!==16)throw Error('CTRL007 task record shape mismatch');
  const contract=fs.readFileSync(path.join(root,'docs/contracts/CTRL-007-liveness-progress-guard.md'),'utf8');
  required(contract,['heartbeat is not useful progress','receipt is not successor execution','zero additional spend','No external alert'], 'contract');
  return {candidate:summarize(rows),baseline,rows};
}
