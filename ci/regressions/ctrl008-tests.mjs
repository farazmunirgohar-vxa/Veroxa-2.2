import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ADMITTED_PATHS,BASELINE,assertNoPsqlVariablesInDollarQuotedBodies,inventory,validateMigration,validateRunner,validateSource,validateTerminalIdentityFixture} from './ctrl008-source-contract.mjs';
import {assertInjectedBootstrapFailure,assertSessionHelperImports,assertUnknownContenderFailure} from '../../scripts/test-ctrl008-postgres.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const migration=fs.readFileSync(path.join(root,'db/migrations/008_build_control_terminal_control.sql'),'utf8');
const terminalSetup=fs.readFileSync(path.join(root,'db/tests/ctrl008_terminal_setup.sql'),'utf8');
const terminalContender=fs.readFileSync(path.join(root,'db/tests/ctrl008_terminal_contender.sql'),'utf8');
const terminalVerify=fs.readFileSync(path.join(root,'db/tests/ctrl008_terminal_verify.sql'),'utf8');
const catalogReadback=fs.readFileSync(path.join(root,'db/tests/ctrl008_catalog_readback.sql'),'utf8');
const runner=fs.readFileSync(path.join(root,'scripts/test-ctrl008-postgres.mjs'),'utf8');
const fingerprint=fs.readFileSync(path.join(root,'db/tests/ctrl008_fingerprint.sql'),'utf8');
const mutate=(source,from,to)=>{assert.ok(source.includes(from),`fixture absent: ${from}`);return source.split(from).join(to);};
const rejected=(name,from,to)=>test(name,()=>assert.throws(()=>validateMigration(mutate(migration,from,to))));
const copyTree=()=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl008-source-'));fs.cpSync(root,temp,{recursive:true});return temp;};
const rejectedSource=(name,file,from,to)=>test(name,()=>{const temp=copyTree();const target=path.join(temp,file);
  fs.writeFileSync(target,mutate(fs.readFileSync(target,'utf8'),from,to));assert.throws(()=>validateSource(temp));});

test('exact CTRL008 source candidate validates',()=>assert.ok(validateSource(root)));
test('admitted path list is exact and unique',()=>{assert.equal(ADMITTED_PATHS.length,15);assert.equal(new Set(ADMITTED_PATHS).size,15);assert.deepEqual([...ADMITTED_PATHS].sort(),ADMITTED_PATHS);});
test('accepted 397-file baseline remains exact',()=>{
  const rows=inventory(root).filter(r=>!ADMITTED_PATHS.includes(r.path));
  assert.equal(rows.length,BASELINE.files);assert.equal(rows.reduce((n,r)=>n+r.bytes,0),BASELINE.bytes);
});
test('positive terminal fixture uses exact program gate and Gate-1 coordinator',()=>{
  for(const marker of ["pg_temp.ctrl008_action_grant('AUTH-CTRL008-001')","'PROGRAM-A','WAVE-G1-001',1,'CTRL-008'","'TEST-AUTH-CTRL008-A'",
    'build_action.issue_grant','build_execution.admit_terminal_authority'])
    assert.ok(terminalSetup.includes(marker),`matching terminal fixture missing: ${marker}`);
});
test('terminal fixture composes and activates the complete finite Gate-1 identity chain',()=>
  assert.ok(validateTerminalIdentityFixture(terminalSetup)));
test('terminal fixture rejects the Repair13 missing predecessor composition',()=>{
  const start=terminalSetup.indexOf('SET ROLE veroxa_build_owner;');
  const end=terminalSetup.indexOf('RESET ROLE;',start);
  assert.ok(start>=0&&end>start,'finite identity fixture block absent');
  assert.throws(()=>validateTerminalIdentityFixture(
    terminalSetup.slice(0,start)+terminalSetup.slice(end+'RESET ROLE;'.length)),/finite identity chain|build owner/);
});
test('terminal fixture rejects identity installation after policy admission',()=>{
  const start=terminalSetup.indexOf('SET ROLE veroxa_build_owner;');
  const end=terminalSetup.indexOf('RESET ROLE;',start)+'RESET ROLE;'.length;
  const block=terminalSetup.slice(start,end);
  const without=terminalSetup.slice(0,start)+terminalSetup.slice(end);
  const policy=without.indexOf('SELECT build_control.admit_coordinator_wave_policy(');
  assert.ok(policy>=0,'coordinator policy admission absent');
  assert.throws(()=>validateTerminalIdentityFixture(without.slice(0,policy)+block+'\n'+without.slice(policy)),
    /readback must precede coordinator policy admission/);
});
test('recomputed authority and request mismatch probes are mandatory',()=>{
  for(const marker of ["ctrl008_expect_authority_rejection('action_program_id'",
    "ctrl008_expect_authority_rejection('action_gate_id'","ctrl008_expect_authority_rejection('coordinator_authorization_id'",
    "build_execution.sha256_json(p-'compatibility_sha256')",'rejected terminal authority left durable state'])
    assert.ok(terminalSetup.includes(marker),`terminal mismatch proof missing: ${marker}`);
});
test('positive authority fixtures cannot bypass authenticated APIs',()=>{
  assert.ok(terminalSetup.includes('build_action.issue_grant'));
  assert.ok(terminalSetup.includes('build_execution.admit_terminal_authority'));
  assert.doesNotMatch(terminalSetup,/INSERT INTO build_action\.(?:grants|budgets)/);
  assert.doesNotMatch(terminalSetup,/INSERT INTO build_execution\.terminal_authorities/);
});
test('runtime runner requires real dump restore and exact comparison',()=>{
  for(const marker of ['pg_dump','pg_restore','--exit-on-error','restoreFingerprint','restoredFingerprint!==originalFingerprint'])
    assert.ok(runner.includes(marker),`backup/restore runner marker missing: ${marker}`);
});
test('runtime runner requires accepted CTRL005 race fixture before CTRL003F and CTRL006',()=>assert.ok(validateRunner(runner)));
test('each separate CTRL008 psql session imports its helpers exactly once',()=>assert.ok(assertSessionHelperImports()));
test('runtime runner rejects omitted CTRL005 race fixture',()=>assert.throws(()=>validateRunner(mutate(runner,
  "  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');\n",''))));
test('runtime runner rejects reordered CTRL005 race fixture',()=>assert.throws(()=>validateRunner(mutate(runner,
  "  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');\n  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');",
  "  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');\n  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');"))));
test('runtime runner rejects race fixture rebound to auxiliary cluster',()=>assert.throws(()=>validateRunner(mutate(runner,
  "marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');",
  "marker(psql(restoreUrl,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');"))));
test('runtime runner composes one deliberate unknown contender rejection before known actions',()=>{
  assert.ok(validateRunner(runner));
  assert.doesNotThrow(()=>assertUnknownContenderFailure({status:3,stdout:'',stderr:'ERROR:  unknown CTRL008 contender kind\n'}));
  assert.throws(()=>assertUnknownContenderFailure({status:3,stdout:'',stderr:'ERROR:  syntax error at or near ":"\n'}),/did not reach/);
  assert.throws(()=>assertUnknownContenderFailure({status:0,stdout:'',stderr:''}),/was accepted/);
});
test('runtime runner rejects omitted unknown contender session',()=>assert.throws(()=>validateRunner(mutate(runner,
  '  await unknownContender(url);\n',''))));
test('stale proof executes every fenced writer and proves no mutation',()=>{
  for(const marker of ['build_control.coordinator_leases','build_action.decisions','build_execution.execution_attempts',
    'build_execution.recovery_cases','build_execution.guard_incidents','before_state IS DISTINCT FROM pg_temp.ctrl008_fenced_counts()'])
    assert.ok(terminalVerify.includes(marker),`stale-writer marker missing: ${marker}`);
});
test('terminal guardian uses owner-backed Boolean predecessor projections without raw RLS reads',()=>{
  for(const marker of [
    'GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian',
    'GRANT SELECT (task_id,gate_id) ON build_control.task_identities TO veroxa_terminal_guardian',
    'CREATE FUNCTION build_action.ctrl008_action_authority_revoked',
    'CREATE FUNCTION build_execution.ctrl008_wave_terminal_revoked',
    'CREATE FUNCTION build_execution.ctrl008_guard_policy_terminal_denied',
    'GRANT EXECUTE ON FUNCTION build_action.ctrl008_action_authority_revoked(text)',
    'build_execution.ctrl008_guard_policy_terminal_denied(text) TO veroxa_terminal_guardian'])
    assert.ok(migration.includes(marker),`owner-backed guardian boundary missing: ${marker}`);
  assert.doesNotMatch(migration,/GRANT SELECT (?:\([^)]*\) )?ON (?:build_action\.revocations|build_execution\.guard_policies) TO veroxa_terminal_guardian/);
  for(const marker of ['AUTH-CTRL008-REVOKED','SET ROLE veroxa_terminal_guardian',
    "NOT has_any_column_privilege(current_user,'build_action.revocations','SELECT')"])
    assert.ok(terminalSetup.includes(marker),`revoked-authority behavior proof missing: ${marker}`);
  for(const marker of ['build_execution.ctrl008_guard_policy_terminal_denied',
    "NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT')"])
    assert.ok(terminalVerify.includes(marker),`guard-policy behavior proof missing: ${marker}`);
});
test('exact API callers receive schema usage but no protected-table visibility',()=>{
  assert.ok(migration.includes('GRANT USAGE ON SCHEMA build_execution TO veroxa_action_issuer,veroxa_action_attestor'));
  for(const marker of [
    "has_schema_privilege('veroxa_action_issuer','build_execution','USAGE')",
    "has_schema_privilege('veroxa_action_attestor','build_execution','USAGE')",
    "has_any_column_privilege('veroxa_action_issuer','build_control.coordinator_leases','SELECT')",
    "has_any_column_privilege('veroxa_action_issuer','build_action.grants','SELECT')",
    "has_any_column_privilege('veroxa_action_attestor','build_execution.terminal_shutdown_outbox','SELECT')"])
    assert.ok(catalogReadback.includes(marker),'API caller boundary missing: '+marker);
});
test('fixture construction is separated from restricted API execution',()=>{
  for(const marker of ['action_grant_input','terminal_authority_input','SET SESSION AUTHORIZATION %I',
    'SECURITY INVOKER','\\gexec'])assert.ok(terminalSetup.includes(marker),'fixture separation missing: '+marker);
  assert.doesNotMatch(terminalSetup,/issue_grant\s*\(\s*pg_temp\./);
  assert.doesNotMatch(terminalSetup,/admit_terminal_authority\s*\(\s*pg_temp\./);
  assert.doesNotMatch(terminalSetup,/apply_terminal_control\([^;]*pg_temp\.ctrl008_callback/);
});
test('contender selects all routes from SQL-evaluated Boolean variables',()=>{
  for(const marker of ["IN ('action','settle','terminal') contender_kind_valid",'contender_is_action',
    'contender_is_settle','contender_is_terminal','unknown CTRL008 contender kind',
    'ctrl008-cross-action-ok','ctrl008-cross-settle-ok','ctrl008-cross-terminal-ok'])
    assert.ok(terminalContender.includes(marker),'contender route marker missing: '+marker);
  assert.doesNotMatch(terminalContender,/\\(?:if|elif)\s+:'contender_kind'\s*=/);
  assert.match(terminalContender,/RAISE EXCEPTION 'unknown CTRL008 contender kind';/);
  assert.ok(assertNoPsqlVariablesInDollarQuotedBodies(terminalContender));
  assert.match(terminalContender,/CREATE FUNCTION pg_temp\.ctrl008_apply_terminal_contender\([\s\S]*?SECURITY INVOKER/);
  assert.match(terminalContender,/SET SESSION AUTHORIZATION ctrl004_test_issuer;[\s\S]*?SELECT pg_temp\.ctrl008_apply_terminal_contender\(/);
});
test('privacy proof covers authority request callback receipt and nested JSON without mutation',()=>{
  for(const marker of ['ctrl008_expect_forbidden_authority','ctrl008_expect_forbidden_request',
    'nested-json-key','nested-json-value','nested-over-depth','over-16kib',
    'forbidden terminal authority left durable state',
    'forbidden terminal request left durable state'])
    assert.ok(terminalSetup.includes(marker),`terminal setup privacy proof missing: ${marker}`);
  for(const marker of ['ctrl008_expect_forbidden_callback','ctrl008_expect_forbidden_receipt',
    'forbidden callback left durable mutation','forbidden receipt left durable mutation'])
    assert.ok(terminalVerify.includes(marker),`terminal verify privacy proof missing: ${marker}`);
});
test('catalog fingerprint covers normalized restore-sensitive objects',()=>{
  for(const marker of ['pg_attribute','pg_get_constraintdef','pg_get_functiondef','pg_get_viewdef','pg_get_triggerdef',"'acl'"])
    assert.ok(fingerprint.includes(marker),`catalog fingerprint marker missing: ${marker}`);
});

rejected('parallel controller is rejected','CREATE TABLE build_execution.terminal_requests','CREATE FUNCTION build_execution.parallel_controller() RETURNS void LANGUAGE sql AS $$ SELECT $$;\nCREATE TABLE build_execution.terminal_requests');
rejected('scheduler is rejected','CREATE TABLE build_execution.terminal_requests','CREATE VIEW build_execution.terminal_scheduler AS SELECT 1;\nCREATE TABLE build_execution.terminal_requests');
rejected('runner is rejected','CREATE TABLE build_execution.terminal_requests','CREATE TABLE build_execution.terminal_runner(id int);\nCREATE TABLE build_execution.terminal_requests');
rejected('external notifier is rejected','CREATE TABLE build_execution.terminal_requests','CREATE FUNCTION build_execution.external_notifier() RETURNS void LANGUAGE sql AS $$ SELECT $$;\nCREATE TABLE build_execution.terminal_requests');
rejected('pg_cron is rejected','CREATE TABLE build_execution.terminal_requests','SELECT pg_cron.schedule();\nCREATE TABLE build_execution.terminal_requests');
rejected('dblink is rejected','CREATE TABLE build_execution.terminal_requests','SELECT dblink();\nCREATE TABLE build_execution.terminal_requests');
rejected('HTTP is rejected','CREATE TABLE build_execution.terminal_requests','SELECT http_post();\nCREATE TABLE build_execution.terminal_requests');
rejected('direct predecessor update is rejected','RETURN NEW;','UPDATE build_control.coordinator_leases SET task_id=task_id; RETURN NEW;');
rejected('direct predecessor delete is rejected','RETURN NEW;','DELETE FROM build_execution.guard_incidents; RETURN NEW;');
rejected('PASS store call is rejected','RETURN NEW;','PERFORM build_execution.close_execution_pass_atomic(NULL); RETURN NEW;');
rejected('recovery engine call is rejected','RETURN NEW;','PERFORM build_execution.complete_recovered_successor_handoff(NULL,NULL); RETURN NEW;');
rejected('guard engine call is rejected','RETURN NEW;','PERFORM build_execution.record_guard_incident(NULL); RETURN NEW;');
rejected('dead false proof is rejected','CREATE TABLE build_execution.terminal_requests','IF false THEN\nCREATE TABLE build_execution.terminal_requests');
rejected('revoke mode cannot be removed',"'REVOKE_NEW_WORK','DRAIN_AND_SEAL','EMERGENCY_HOLD'","'DRAIN_AND_SEAL','EMERGENCY_HOLD'");
rejected('drain mode cannot be removed',"'REVOKE_NEW_WORK','DRAIN_AND_SEAL','EMERGENCY_HOLD'","'REVOKE_NEW_WORK','EMERGENCY_HOLD'");
rejected('hold mode cannot be removed',"'REVOKE_NEW_WORK','DRAIN_AND_SEAL','EMERGENCY_HOLD'","'REVOKE_NEW_WORK','DRAIN_AND_SEAL'");
rejected('coordinator revocation is mandatory','build_control.revoke_coordinator_authority','build_control.observe_coordinator_authority');
rejected('action revocation is mandatory','build_action.revoke_grant','build_action.observe_grant');
rejected('revocation ordering is mandatory','coordinator_at:=build_control.revoke_coordinator_authority','coordinator_at:=clock_timestamp(); -- removed accepted coordinator revocation');
rejected('seven accepted controls are mandatory','jsonb_object_keys(p))=7','jsonb_object_keys(p))>=1');
rejected('evidence validator rejects an unmatched predicate delimiter',
  "))<>2)\n    AND p IS NOT DISTINCT FROM build_execution.ctrl008_accepted_pass_evidence()",
  "))<>2)\n    )\n    AND p IS NOT DISTINCT FROM build_execution.ctrl008_accepted_pass_evidence()");
rejected('exact control names are mandatory',"format('CTRL-%s',lpad(n::text,3,'0'))","format('CTRL-%s',n)");
rejected('repository-derived PASS evidence is mandatory',"p->'accepted_pass_evidence' IS DISTINCT FROM accepted","false");
rejected('CTRL001 immutable acceptance identity is mandatory','repo:1353041974/comment:5503472695','repo:1353041974/comment:0000000000');
rejected('CTRL007 immutable acceptance identity is mandatory','repo:1353041974/comment:5762158595','repo:1353041974/comment:0000000000');
rejected('exact Veroxa program identity is mandatory',"p->>'program_id'<>'VEROXA-2.2'","false");
rejected('exact Gate-1 identity is mandatory',"p->>'gate_id'<>'GATE-001'","false");
rejected('terminal authority store is mandatory','CREATE TABLE build_execution.terminal_authorities','CREATE TABLE build_execution.untrusted_terminal_claims');
rejected('authenticated terminal authority API is mandatory','CREATE FUNCTION build_execution.admit_terminal_authority','CREATE FUNCTION build_execution.untrusted_terminal_authority');
rejected('global transition lock helper is mandatory','CREATE FUNCTION build_execution.ctrl008_lock_transition','CREATE FUNCTION build_execution.unordered_transition');
rejected('authenticated action-authority projection is mandatory','build_action.ctrl008_terminal_authority_source','build_action.ctrl008_action_source');
rejected('terminal authority compatibility denial is mandatory','terminal authority has no authenticated compatible action authority','compatible authority accepted without source');
rejected('action authority program compatibility is mandatory','action_authority.program_id IS DISTINCT FROM authority.action_program_id','false');
rejected('action authority gate compatibility is mandatory','action_authority.gate_id IS DISTINCT FROM authority.action_gate_id','false');
rejected('action authority native coordinator program compatibility is mandatory','action_authority.program_id IS DISTINCT FROM coordinator_program','false');
rejected('coordinator source program compatibility is mandatory',"s.program_id=p->>'program_id'","true");
rejected('coordinator source gate compatibility is mandatory',"s.gate_id=p->>'gate_id'","true");
rejected('task identity join must use an unambiguous qualified lease task id','JOIN build_control.task_identities t ON t.task_id=l.task_id','JOIN build_control.task_identities t USING(task_id)');
rejected('canonical terminal program adapter is mandatory','CREATE FUNCTION build_execution.ctrl008_terminal_program','CREATE FUNCTION build_execution.removed_terminal_program');
rejected('terminal authority compatibility digest is mandatory','terminal authority compatibility digest mismatch','terminal authority digest ignored');
rejected('stale wave authority check is mandatory','terminal request has stale wave authority, epoch, or lock set','stale wave accepted');
rejected('changed request replay fails','changed terminal request replay','changed request accepted');
rejected('changed callback replay fails','changed terminal callback replay','changed callback accepted');
rejected('full canonical callback digest defines replay',"prior.callback_request_sha256<>p->>'request_sha256'","prior.terminal_projection_sha256<>p->>'terminal_projection_sha256'");
rejected('changed receipt replay fails','changed terminal receipt replay','changed receipt accepted');
rejected('drain pending-work denial is mandatory','terminal drain is not ready; live, unresolved, incomplete, retry, or unknown work remains','drain accepted with pending work');
rejected('caller terminal truth is rejected','caller terminal truth does not match derived projection','caller terminal truth accepted');
rejected('same-wave admission denial is mandatory','terminal revocation denies new same-wave or same-epoch work','same epoch reactivation accepted');
rejected('canonical terminal scope lock is mandatory',"'ctrl008:'||p_terminal_program||':'||p_terminal_gate||':'||p_wave","'ctrl008:'||p_wave");
rejected('post-revocation fence matches exact program and gate scope','tr.program_id=program_value AND tr.gate_id=gate_value','tr.program_id=program_value');
rejected('crash before revocation is covered','CTRL008_TEST_CRASH_BEFORE_REVOCATION','missing-before-revocation');
rejected('crash after revocation is covered','CTRL008_TEST_CRASH_AFTER_REVOCATION','missing-after-revocation');
rejected('crash after drain is covered','CTRL008_TEST_CRASH_AFTER_DRAIN_DECISION','missing-after-drain');
rejected('crash after record is covered','CTRL008_TEST_CRASH_AFTER_TERMINAL_RECORD','missing-after-record');
rejected('crash after outbox is covered','CTRL008_TEST_CRASH_AFTER_OUTBOX','missing-after-outbox');
rejected('RLS is mandatory','ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY','ALTER TABLE build_execution.%I DISABLE ROW LEVEL SECURITY');
rejected('append-only update/delete trigger is mandatory','CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE','CREATE TRIGGER immutable_ctrl008_row BEFORE DELETE');
rejected('fixed search path is mandatory','SET search_path=pg_catalog,build_control,build_action,build_execution','SET search_path=public');
rejected('PUBLIC denial is mandatory','FROM PUBLIC','FROM nobody');
rejected('issuer boundary is mandatory','TO veroxa_action_issuer','TO PUBLIC');
rejected('exact terminal API caller schema usage is mandatory',
  'GRANT USAGE ON SCHEMA build_execution TO veroxa_action_issuer,veroxa_action_attestor',
  '-- exact API caller schema usage removed');
rejected('terminal API caller schema usage cannot include CREATE',
  'GRANT USAGE ON SCHEMA build_execution TO veroxa_action_issuer,veroxa_action_attestor',
  'GRANT CREATE ON SCHEMA build_execution TO veroxa_action_issuer');
rejected('attestor boundary is mandatory','TO veroxa_action_attestor','TO PUBLIC');
rejected('task identity least-privilege read is mandatory','GRANT SELECT (task_id,gate_id) ON build_control.task_identities TO veroxa_terminal_guardian','GRANT SELECT (task_id) ON build_control.task_identities TO veroxa_terminal_guardian');
rejected('terminal guardian exact digest helper execution is mandatory','GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian','-- exact digest helper grant removed');
rejected('terminal guardian digest helper grant cannot be rebound','GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian','GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_execution_guardian');
rejected('terminal guardian exact key helper execution is mandatory','GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian','-- exact key helper grant removed');
rejected('terminal guardian exact key helper grant cannot be rebound','GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian','GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_execution_guardian');
rejected('action revocation owner-backed Boolean is mandatory','CREATE FUNCTION build_action.ctrl008_action_authority_revoked','CREATE FUNCTION build_action.untrusted_action_authority_revoked');
rejected('guard policy owner-backed Boolean is mandatory','CREATE FUNCTION build_execution.ctrl008_guard_policy_terminal_denied','CREATE FUNCTION build_execution.untrusted_guard_policy_terminal_denied');
rejected('terminal wave Boolean boundary is mandatory','CREATE FUNCTION build_execution.ctrl008_wave_terminal_revoked','CREATE FUNCTION build_execution.untrusted_wave_terminal_revoked');
rejected('privacy depth ceiling is mandatory','NOT EXISTS(SELECT FROM nodes WHERE depth>16)','true');
rejected('privacy 16KiB ceiling is mandatory','octet_length(p::text)<=16384','true');
rejected('recursive caller privacy validator is mandatory','CREATE FUNCTION build_execution.ctrl008_caller_payload_safe','CREATE FUNCTION build_execution.unchecked_caller_payload');
rejected('forbidden customer/provider payload classes are mandatory','customer|provider|restaurant|campaign|credential|secret|password','opaque-only');
rejected('privacy rejection is mandatory','terminal caller payload contains forbidden data','terminal payload accepted');
rejected('terminal authority identifier must be opaque digest only',"terminal_authorization_id ~ '^TERMINAL-AUTH-[0-9a-f]{64}$'","terminal_authorization_id ~ '^[A-Z0-9-]+$'");
rejected('terminal idempotency must be opaque digest only',"idempotency_key ~ '^terminal-request:[0-9a-f]{64}$'","idempotency_key ~ '^terminal-request:.+$'");

test('commented lookalike cannot satisfy revocation ordering',()=>{
  const changed=mutate(migration,'coordinator_at:=build_control.revoke_coordinator_authority','coordinator_at:=clock_timestamp()');
  assert.throws(()=>validateMigration(changed+'\n-- coordinator_at:=build_control.revoke_coordinator_authority\n'));
});
test('block-commented lookalike cannot satisfy same-wave fence',()=>{
  const changed=mutate(migration,'terminal revocation denies new same-wave or same-epoch work','terminal work accepted');
  assert.throws(()=>validateMigration(changed+'\n/* terminal revocation denies new same-wave or same-epoch work */\n'));
});
test('baseline byte mutation fails exact identity',()=>{const temp=copyTree();fs.appendFileSync(path.join(temp,'README.md'),'\nmutation\n');assert.throws(()=>validateSource(temp),/baseline/);});
rejectedSource('setup cannot construct predecessor fixture inside restricted API call',
  'db/tests/ctrl008_terminal_setup.sql',
  "SELECT build_action.issue_grant(:'action_grant_input'::jsonb) authentic_action_grant",
  "SELECT build_action.issue_grant(pg_temp.ctrl008_action_grant('AUTH-CTRL008-001')) authentic_action_grant");
rejectedSource('contender cannot use unevaluated psql comparison',
  'db/tests/ctrl008_terminal_contender.sql',
  '\\if :contender_is_action',"\\if :'contender_kind' = 'action'");
rejectedSource('unknown contender rejection cannot interpolate inside a dollar-quoted body',
  'db/tests/ctrl008_terminal_contender.sql',
  "RAISE EXCEPTION 'unknown CTRL008 contender kind';",
  "RAISE EXCEPTION 'unknown CTRL008 contender kind: %',:'contender_kind';");
rejectedSource('terminal contender request id cannot interpolate inside a dollar-quoted body',
  'db/tests/ctrl008_terminal_contender.sql',
  'build_execution.apply_terminal_control(p_request_id,p_callback)',
  "build_execution.apply_terminal_control(:'contender_terminal_request_id',p_callback)");
rejectedSource('terminal contender callback cannot interpolate inside a dollar-quoted body',
  'db/tests/ctrl008_terminal_contender.sql',
  'build_execution.apply_terminal_control(p_request_id,p_callback)',
  "build_execution.apply_terminal_control(p_request_id,:'contender_terminal_callback'::jsonb)");
for(const file of ['db/tests/ctrl008_terminal_setup.sql','db/tests/ctrl008_terminal_contender.sql',
  'db/tests/ctrl008_terminal_verify.sql'])
  rejectedSource('separate psql session helper import is mandatory: '+file,file,'\\ir ctrl004_helpers.sql','-- helper import removed');
rejectedSource('issuer raw predecessor denial proof is mandatory',
  'db/tests/ctrl008_catalog_readback.sql',
  "has_any_column_privilege('veroxa_action_issuer','build_control.coordinator_leases','SELECT')",
  'false');
test('extra path fails exact boundary',()=>{const temp=copyTree();fs.writeFileSync(path.join(temp,'extra.txt'),'x');assert.throws(()=>validateSource(temp),/baseline|unadmitted/);});
test('workflow addition fails exact boundary',()=>{const temp=copyTree();fs.writeFileSync(path.join(temp,'.github/workflows/ctrl008.yml'),'name: forbidden\n');assert.throws(()=>validateSource(temp),/baseline|unadmitted/);});
test('bootstrap sentinel accepts only injected failure',()=>{
  assert.doesNotThrow(()=>assertInjectedBootstrapFailure({status:1,stdout:'',stderr:'ERROR: division by zero'}));
  assert.throws(()=>assertInjectedBootstrapFailure({status:1,stdout:'',stderr:'ERROR: permission denied'}),/unexpected CTRL008 bootstrap error/);
  assert.throws(()=>assertInjectedBootstrapFailure({status:0,stdout:'ctrl008-bootstrap-ok',stderr:''}),/missing transactional CTRL008 bootstrap failure/);
});
