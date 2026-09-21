import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ADMITTED_PATHS,BASELINE,inventory,validateCatalogReadback,validateIntegrationFixture,validateMigration,validateSource} from './ctrl007-source-contract.mjs';
import {assertInjectedBootstrapFailure} from '../../scripts/test-ctrl007-postgres.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const migrationPath=path.join(root,'db/migrations/007_build_control_liveness_progress_guard.sql');
const migration=fs.readFileSync(migrationPath,'utf8');
const catalogReadback=fs.readFileSync(path.join(root,'db/tests/ctrl007_catalog_readback.sql'),'utf8');
const integrationFixture=fs.readFileSync(path.join(root,'db/tests/007_ctrl007.sql'),'utf8');
const copyTree=()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl007-source-'));
  fs.cpSync(root,temp,{recursive:true});return temp;
};
const mutate=(source,from,to)=>{
  assert.ok(source.includes(from),`fixture absent: ${from}`);return source.split(from).join(to);
};
const rejected=(name,from,to)=>test(name,()=>assert.throws(()=>validateMigration(mutate(migration,from,to))));
const readbackRejected=(name,from,to)=>test(name,()=>
  assert.throws(()=>validateCatalogReadback(mutate(catalogReadback,from,to))));
const fixtureRejected=(name,from,to)=>test(name,()=>
  assert.throws(()=>validateIntegrationFixture(mutate(integrationFixture,from,to))));

test('exact CTRL007 source candidate validates',()=>assert.ok(validateSource(root)));
test('admitted path list is exact and unique',()=>{
  assert.equal(ADMITTED_PATHS.length,15);assert.equal(new Set(ADMITTED_PATHS).size,15);
  assert.deepEqual([...ADMITTED_PATHS].sort(),ADMITTED_PATHS);
});
test('accepted baseline remains exact',()=>{
  const rows=inventory(root).filter(row=>!ADMITTED_PATHS.includes(row.path));
  assert.equal(rows.length,BASELINE.files);assert.equal(rows.reduce((n,row)=>n+row.bytes,0),BASELINE.bytes);
});

rejected('parallel controller is rejected','CREATE TABLE build_execution.guard_policies','CREATE TABLE build_execution.parallel_controller');
rejected('scheduler is rejected','CREATE TABLE build_execution.guard_policies','CREATE FUNCTION build_execution.guard_scheduler() RETURNS void LANGUAGE sql AS $$ SELECT $$;\nCREATE TABLE build_execution.guard_policies');
rejected('runner is rejected','CREATE TABLE build_execution.guard_policies','CREATE VIEW build_execution.guard_runner AS SELECT 1;\nCREATE TABLE build_execution.guard_policies');
rejected('external alert is rejected','CREATE TABLE build_execution.guard_policies','CREATE FUNCTION build_execution.external_notifier() RETURNS void LANGUAGE sql AS $$ SELECT $$;\nCREATE TABLE build_execution.guard_policies');
rejected('outbox consumption is rejected','RETURN expected;','PERFORM build_execution.consume_successor_outbox(NULL,NULL,NULL,NULL,1,NULL); RETURN expected;');
rejected('recovery mutation is rejected','RETURN expected;','PERFORM build_control.resume_coordinator(NULL,NULL,NULL,1,1,1,NULL,1,NULL,NULL,NULL,NULL,1,ARRAY[NULL],1,NULL,true,NULL,NULL); RETURN expected;');
rejected('PASS mutation is rejected','RETURN expected;','PERFORM build_execution.close_execution_pass_atomic(NULL); RETURN expected;');
rejected('mutable observation update is rejected','RETURN expected;','UPDATE build_execution.guard_observations SET evidence_kind=evidence_kind; RETURN expected;');
rejected('mutable incident delete is rejected','RETURN expected;','DELETE FROM build_execution.guard_incidents; RETURN expected;');
rejected('dead false proof is rejected','CREATE TABLE build_execution.guard_policies','IF false THEN\nCREATE TABLE build_execution.guard_policies');
rejected('heartbeat fact class cannot be removed',"'HEARTBEAT','USEFUL_PROGRESS','EXPECTED_OPERATION','RESOURCE_USAGE'","'USEFUL_PROGRESS','EXPECTED_OPERATION','RESOURCE_USAGE'");
rejected('useful progress class cannot be removed',"'HEARTBEAT','USEFUL_PROGRESS','EXPECTED_OPERATION','RESOURCE_USAGE'","'HEARTBEAT','EXPECTED_OPERATION','RESOURCE_USAGE'");
rejected('successor class cannot be removed',"'RECOVERY_OBSERVATION','SUCCESSOR_EXECUTION'","'RECOVERY_OBSERVATION'");
rejected('heartbeat cannot become useful progress',"fact_kind='HEARTBEAT'","fact_kind='USEFUL_PROGRESS'");
rejected('receipt alone cannot become successor execution','receipt IS NOT NULL AND successor.observation_id IS NULL','receipt IS NOT NULL');
rejected('unchanged long operation exception is mandatory','operation.operation_expected_until>=at_time','operation.operation_expected_until<at_time');
rejected('strict monotonic observation is mandatory','guard observation is reordered or nonmonotonic','guard observation ordering ignored');
rejected('future fact rejection is mandatory','future guard fact rejected','future fact accepted');
rejected('canonical trusted instant is mandatory','CREATE FUNCTION build_execution.ctrl007_trusted_instant','CREATE FUNCTION build_execution.ctrl007_untrusted_instant');
rejected('future evaluation rejection is mandatory','future guard evaluation instant rejected','future evaluation accepted');
rejected('future policy epoch rejection is mandatory','future trusted policy epoch rejected','future policy epoch accepted');
rejected('policy id text extraction must remain explicitly grouped',
  "expected:='GUARD-POLICY-'::text||(p->>'request_sha256');",
  "expected:='GUARD-POLICY-'||p->>'request_sha256';");
rejected('observation id text extraction must remain explicitly grouped',
  "expected:='GUARD-OBS-'::text||(p->>'request_sha256');",
  "expected:='GUARD-OBS-'||p->>'request_sha256';");
rejected('evaluation id text extraction must remain explicitly grouped',
  "expected:='GUARD-EVAL-'::text||(p->>'request_sha256');",
  "expected:='GUARD-EVAL-'||p->>'request_sha256';");
rejected('callback id text extraction must remain explicitly grouped',
  "cid:='GUARD-CALLBACK-'::text||(p->>'request_sha256');",
  "cid:='GUARD-CALLBACK-'||p->>'request_sha256';");
rejected('policy-epoch lower bound is mandatory','guard observation predates trusted policy epoch','backdated guard observation accepted');
rejected('fact cannot backdate an evaluation','guard observation backdates an existing evaluation','backdated evaluation fact accepted');
rejected('changed observation replay rejection is mandatory','changed guard observation replay','changed observation accepted');
rejected('changed evaluation replay rejection is mandatory','changed guard evaluation replay','changed evaluation accepted');
rejected('changed incident replay rejection is mandatory','changed guard incident callback replay','changed incident accepted');
rejected('resource unknown state is mandatory',"'RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED','RECOVERY_OVERDUE'","'RESOURCE_EXHAUSTED','RECOVERY_OVERDUE'");
rejected('resource exhaustion state is mandatory',"'RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED','RECOVERY_OVERDUE'","'RESOURCE_UNKNOWN','RECOVERY_OVERDUE'");
rejected('recovery overdue state is mandatory',"'RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED','RECOVERY_OVERDUE'","'RESOURCE_UNKNOWN','RESOURCE_EXHAUSTED'");
rejected('no progress state is mandatory',"'HEALTHY','HEARTBEAT_MISSING','NO_USEFUL_PROGRESS','SUCCESSOR_START_LATE'","'HEALTHY','HEARTBEAT_MISSING','SUCCESSOR_START_LATE'");
rejected('successor late state is mandatory',"'HEALTHY','HEARTBEAT_MISSING','NO_USEFUL_PROGRESS','SUCCESSOR_START_LATE'","'HEALTHY','HEARTBEAT_MISSING','NO_USEFUL_PROGRESS'");
rejected('heartbeat missing state is mandatory',"'HEALTHY','HEARTBEAT_MISSING','NO_USEFUL_PROGRESS','SUCCESSOR_START_LATE'","'HEALTHY','NO_USEFUL_PROGRESS','SUCCESSOR_START_LATE'");
rejected('expected heartbeat target is mandatory','policy.heartbeat_expected_seconds','60');
rejected('three-minute threshold is mandatory','policy.heartbeat_missing_seconds','180');
rejected('successor target is mandatory','policy.successor_start_seconds','60');
rejected('recovery target is mandatory','policy.recovery_seconds','300');
rejected('progress target is mandatory','policy.no_progress_seconds','1800');
rejected('included capacity binding is mandatory','included-resource capacity evidence is unknown or contradictory','capacity accepted from caller');
rejected('absent usage evidence must fail closed','resource_count=0','resource_count<0');
rejected('capacity equality must be exhausted','resource_total>=policy.capacity_units','resource_total>policy.capacity_units');
rejected('contradictory usage must fail closed',"resource_unit<>'INCLUDED_UNIT' OR resource_delta<0","resource_unit='INCLUDED_UNIT' AND resource_delta>=0");
rejected('incident stream serialization cannot use caller key',"'ctrl007-incident-stream:'||policy.policy_id","p->>'idempotency_key'");
rejected('policy version uniqueness is mandatory','guard_incident_policy_version UNIQUE(policy_id,incident_version)','guard_incident_policy_version CHECK(incident_version>0)');
rejected('incident projection joins must be explicit and unambiguous',
  'JOIN build_execution.guard_evaluations e\n  ON e.evaluation_id=i.evaluation_id AND e.policy_id=i.policy_id\nJOIN build_execution.guard_policies p ON p.policy_id=i.policy_id',
  'JOIN build_execution.guard_evaluations e USING(evaluation_id)\nJOIN build_execution.guard_policies p USING(policy_id)');
rejected('exact successor receipt and head are mandatory','successor execution lacks exact accepted handoff receipt and planned head','successor accepted from caller');
rejected('duplicate suppression marker is mandatory','incident.incident_id IS NOT NULL','false');
rejected('other eligible work code is mandatory','CONTINUE_INDEPENDENT_ELIGIBLE_WORK','STOP_ALL_WORK');
rejected('Faraz capacity action is closed','INCLUDED_CAPACITY_DECISION_REQUIRED','CALL_FARAZ_WITH_PROSE');
rejected('RLS sealing is mandatory','ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY','ALTER TABLE build_execution.%I DISABLE ROW LEVEL SECURITY');
rejected('append-only trigger is mandatory','CREATE TRIGGER immutable_ctrl007_row BEFORE UPDATE OR DELETE','CREATE TRIGGER immutable_ctrl007_row BEFORE DELETE');
rejected('fixed search path is mandatory','SET search_path=pg_catalog,build_execution','SET search_path=public');
rejected('PUBLIC denial is mandatory','FROM PUBLIC','FROM nobody');
rejected('actor boundary is mandatory','TO veroxa_action_actor','TO PUBLIC');
rejected('attestor boundary is mandatory','TO veroxa_action_attestor','TO PUBLIC');
rejected('source cannot use pg_cron','CREATE TABLE build_execution.guard_policies','SELECT pg_cron.schedule();\nCREATE TABLE build_execution.guard_policies');
rejected('source cannot use dblink','CREATE TABLE build_execution.guard_policies','SELECT dblink();\nCREATE TABLE build_execution.guard_policies');
rejected('source cannot use HTTP','CREATE TABLE build_execution.guard_policies','SELECT http_post();\nCREATE TABLE build_execution.guard_policies');
readbackRejected('projection ordinal name/type mutation is rejected',
  "jsonb_build_array(20,'incident_evidence_sha256','text','pg_catalog','text')",
  "jsonb_build_array(20,'incident_evidence_digest','text','pg_catalog','text')");
readbackRejected('projection all-column omission is rejected',
  ',p.incident_evidence_sha256\n      INTO STRICT projection_row',
  '\n      INTO STRICT projection_row');
readbackRejected('unsupported jsonb_object_length is rejected before runtime',
  '(SELECT count(*) FROM jsonb_each(to_jsonb(projection_row)))<>20',
  'jsonb_object_length(to_jsonb(projection_row))<>20');
readbackRejected('projection zero-row weak readback is rejected',
  'SELECT p.incident_id,p.incident_version,p.project,p.task_id,p.task_version,',
  'PERFORM 1 FROM build_execution.guard_incident_projection WHERE false;\n    SELECT p.incident_id,p.incident_version,p.project,p.task_id,p.task_version,');
fixtureRejected('successor acquisition cannot substitute leader coordinator',
  "'CTRL-841',1,'ATTEMPT-CTRL007-SUCCESSOR',:'current_coordinator_id',(:'current_runtime_generation')::bigint",
  "'CTRL-841',1,'ATTEMPT-CTRL007-SUCCESSOR','COORDINATOR-CTRL007-SUCCESSOR',1");
fixtureRejected('successor prerequisite must reject expired leader',
  'clock_timestamp()<h.expires_at','clock_timestamp()>h.expires_at');
fixtureRejected('successor prerequisite must reject paused or terminal leader',
  "h.event_kind NOT IN ('released','superseded','drain','fence')","h.event_kind IS NOT NULL");
fixtureRejected('runtime must assert the exact deterministic policy id',
  'valid policy request returns exact deterministic policy id',
  'policy admission returned some id');
fixtureRejected('runtime must assert the exact deterministic observation id',
  'valid observation request returns exact deterministic observation id',
  'observation admission returned some id');
fixtureRejected('runtime must assert the exact deterministic evaluation id',
  'valid evaluation request returns exact deterministic evaluation id',
  'evaluation admission returned some id');
fixtureRejected('runtime must assert the exact deterministic callback id',
  'valid incident request stores exact deterministic callback id',
  'incident callback stored some id');

test('commented lookalike cannot satisfy required proof',()=>{
  const changed=mutate(migration,'guard observation is reordered or nonmonotonic','removed ordering guard');
  assert.throws(()=>validateMigration(changed+'\n-- guard observation is reordered or nonmonotonic\n'));
});
test('block-commented lookalike cannot satisfy required proof',()=>{
  const changed=mutate(migration,'future guard fact rejected','future fact accepted');
  assert.throws(()=>validateMigration(changed+'\n/* future guard fact rejected */\n'));
});
test('bootstrap sentinel classifier accepts only the injected failure',()=>{
  assert.doesNotThrow(()=>assertInjectedBootstrapFailure({status:1,stdout:'',stderr:'ERROR: division by zero'}));
  assert.throws(()=>assertInjectedBootstrapFailure({status:1,stdout:'',stderr:'ERROR: common column name "policy_id" appears more than once in left table'}),
    /unexpected CTRL007 bootstrap error before injected sentinel:.*common column name/s);
  assert.throws(()=>assertInjectedBootstrapFailure({status:0,stdout:'ctrl007-bootstrap-ok',stderr:''}),
    /missing transactional CTRL007 bootstrap failure/);
});
test('baseline byte mutation fails exact identity',()=>{
  const temp=copyTree(),file=path.join(temp,'README.md');fs.appendFileSync(file,'\nmutation\n');
  assert.throws(()=>validateSource(temp),/baseline/);
});
test('extra non-admitted path fails exact boundary',()=>{
  const temp=copyTree();fs.writeFileSync(path.join(temp,'extra.txt'),'x');
  assert.throws(()=>validateSource(temp),/baseline/);
});
test('workflow addition fails exact boundary',()=>{
  const temp=copyTree();fs.writeFileSync(path.join(temp,'.github/workflows/ctrl007.yml'),'name: forbidden\n');
  assert.throws(()=>validateSource(temp),/baseline/);
});
