import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ADMITTED_PATHS,BASELINE,EXECUTION_GUARDIAN_WAVE_READBACK,TERMINAL_GUARDIAN_WAVE_READBACK,assertNoPsqlVariablesInDollarQuotedBodies,inventory,validateMigration,validateRunner,validateSource,validateTerminalGuardPolicyFixture,validateTerminalIdentityFixture,validateTerminalPsqlFailFast,validateTerminalWaveReadback} from './ctrl008-source-contract.mjs';
import {ACL_SEMANTICS_FIXTURE_SETUP_SQL,ACL_SEMANTICS_FIXTURE_SQL,
  SEMANTIC_FINGERPRINT_COMPONENTS,SEMANTIC_FINGERPRINT_SQL,
  assertAclSemanticsFixtureQuery,assertInjectedBootstrapFailure,assertSemanticFingerprintQuery,
  assertSessionHelperImports,assertUnknownContenderFailure,fingerprintMismatchDiagnostic,
  parseAclSemanticsFixture,parseSemanticFingerprint} from '../../scripts/test-ctrl008-postgres.mjs';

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
const rejectedGrant=(name,grant)=>test(name,()=>assert.throws(()=>validateMigration(`${migration}\n${grant}\n`),
  /terminal guardian predecessor helper grant is broader than exact call graph/));
const rejectedAdapterGrant=(name,grant)=>test(name,()=>assert.throws(()=>validateMigration(`${migration}\n${grant}\n`),
  /terminal program adapter grant is not the exact single three-role grant/));
const copyTree=()=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl008-source-'));fs.cpSync(root,temp,{recursive:true});return temp;};
const rejectedSource=(name,file,from,to)=>test(name,()=>{const temp=copyTree();const target=path.join(temp,file);
  try{fs.writeFileSync(target,mutate(fs.readFileSync(target,'utf8'),from,to));assert.throws(()=>validateSource(temp));}
  finally{fs.rmSync(temp,{recursive:true,force:true});}});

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
test('Repair47 active fingerprint uses semantic ACL tuples instead of raw ACL array text',()=>{
  assert.ok(assertSemanticFingerprintQuery());
  assert.doesNotMatch(SEMANTIC_FINGERPRINT_SQL,/relacl\s*::\s*text|proacl\s*::\s*text|acl_source/i);
  assert.doesNotMatch(runner,/psql\(url,'db\/tests\/ctrl008_fingerprint\.sql'\)/);
});
test('Repair47 semantic ACL tuples cover every protected object class and complete privilege identity',()=>{
  for(const marker of ["acldefault('n'","acldefault('r'","acldefault('s'","acldefault('f'",
    "'schemas'","'tables'","'sequences'","'routines'",'grantor','grantee','privilege','grantable','object'])
    assert.ok(SEMANTIC_FINGERPRINT_SQL.includes(marker),`semantic fingerprint marker missing: ${marker}`);
  assert.ok((SEMANTIC_FINGERPRINT_SQL.match(/FROM aclexplode\(/g)??[]).length>=5);
});
test('Repair47 rejects raw ACL text and incomplete semantic tuple implementations',()=>{
  for(const changed of [
    SEMANTIC_FINGERPRINT_SQL+' SELECT relacl::text;',
    SEMANTIC_FINGERPRINT_SQL+' SELECT proacl :: text;',
    SEMANTIC_FINGERPRINT_SQL+" SELECT 'acl_source';",
    mutate(SEMANTIC_FINGERPRINT_SQL,"'grantor'","'issuer'"),
    mutate(SEMANTIC_FINGERPRINT_SQL,"'grantee'","'recipient'"),
    mutate(SEMANTIC_FINGERPRINT_SQL,"'privilege'","'permission'"),
    mutate(SEMANTIC_FINGERPRINT_SQL,"'grantable'","'delegable'"),
    mutate(SEMANTIC_FINGERPRINT_SQL,"'object'","'subject'"),
    mutate(SEMANTIC_FINGERPRINT_SQL,"acldefault('s'","acldefault('r'")
  ])assert.throws(()=>assertSemanticFingerprintQuery(changed));
});
test('Repair48 requires PostgreSQL sequence defaults and rejects foreign-server defaults',()=>{
  const sequenceStart=SEMANTIC_FINGERPRINT_SQL.indexOf('sequences AS (');
  const sequenceEnd=SEMANTIC_FINGERPRINT_SQL.indexOf('\ncolumns AS (',sequenceStart);
  assert.ok(sequenceStart>=0&&sequenceEnd>sequenceStart);
  const sequenceCte=SEMANTIC_FINGERPRINT_SQL.slice(sequenceStart,sequenceEnd);
  assert.match(sequenceCte,/acldefault\('s',c\.relowner\)/);
  assert.match(sequenceCte,/c\.relkind='S'/);
  assert.doesNotMatch(SEMANTIC_FINGERPRINT_SQL,/acldefault\('S'/);
  assert.throws(()=>assertSemanticFingerprintQuery(
    mutate(SEMANTIC_FINGERPRINT_SQL,"acldefault('s'","acldefault('S'")),
  /FOREIGN SERVER/);
  const tableStart=SEMANTIC_FINGERPRINT_SQL.indexOf('tables AS (');
  const tableEnd=SEMANTIC_FINGERPRINT_SQL.indexOf('\nsequences AS (',tableStart);
  assert.ok(tableStart>=0&&tableEnd>tableStart);
  const tableCte=SEMANTIC_FINGERPRINT_SQL.slice(tableStart,tableEnd);
  assert.match(tableCte,/c\.relkind IN \('r','p'\)/);
  assert.match(tableCte,/acldefault\('r',c\.relowner\)/);
  assert.doesNotMatch(tableCte,/CASE WHEN c\.relkind='S'/);
});
test('Repair47 rejects missing aclexplode coverage and semantic tuple ordering',()=>{
  const explode=SEMANTIC_FINGERPRINT_SQL.indexOf('FROM aclexplode(');
  assert.ok(explode>=0);
  assert.throws(()=>assertSemanticFingerprintQuery(
    SEMANTIC_FINGERPRINT_SQL.slice(0,explode)+'FROM unnest('+SEMANTIC_FINGERPRINT_SQL.slice(explode+'FROM aclexplode('.length)));
  const order=SEMANTIC_FINGERPRINT_SQL.indexOf('ORDER BY pg_get_userbyid(a.grantor)');
  assert.ok(order>=0);
  assert.throws(()=>assertSemanticFingerprintQuery(
    SEMANTIC_FINGERPRINT_SQL.slice(0,order)+'ORDER BY a.privilege_type'+
      SEMANTIC_FINGERPRINT_SQL.slice(order+'ORDER BY pg_get_userbyid(a.grantor)'.length)));
});
test('Attempt017 removes representation-only ACL source while retaining effective defaults and explicit-empty distinction',()=>{
  assert.doesNotMatch(SEMANTIC_FINGERPRINT_SQL,/acl_source|IS NULL THEN 'default' ELSE 'explicit'/);
  assert.match(SEMANTIC_FINGERPRINT_SQL,/aclexplode\(coalesce\(n\.nspacl,acldefault\('n'/);
  assert.match(SEMANTIC_FINGERPRINT_SQL,/aclexplode\(coalesce\(p\.proacl,acldefault\('f'/);
  assert.match(SEMANTIC_FINGERPRINT_SQL,/coalesce\(\(SELECT jsonb_agg[\s\S]*?'\[\]'::jsonb\)/);
});
test('Attempt017 requires table/view row-field subdigests and rejects localization weakening',()=>{
  for(const marker of ["component.key IN ('tables','views')",'jsonb_array_elements(component.component_value)',
    'jsonb_each(row.value)',"'identity',row.value->>'identity'","'fields'"])
    assert.ok(SEMANTIC_FINGERPRINT_SQL.includes(marker),`row-field subdigest marker missing: ${marker}`);
  assert.throws(()=>assertSemanticFingerprintQuery(mutate(SEMANTIC_FINGERPRINT_SQL,
    "component.key IN ('tables','views')","component.key IN ('tables')")));
  assert.throws(()=>assertSemanticFingerprintQuery(mutate(SEMANTIC_FINGERPRINT_SQL,
    'jsonb_each(row.value)','jsonb_each(jsonb_build_object())')));
});
test('Attempt017 executable fixture proves default equivalence, empty distinction, and order normalization',()=>{
  assert.ok(assertAclSemanticsFixtureQuery());
  for(const marker of ['null_default','explicit_default','explicit_empty','default_equivalent',
    'empty_distinct','raw_order_differs','order_normalized'])
    assert.ok(ACL_SEMANTICS_FIXTURE_SQL.includes(marker));
  assert.match(ACL_SEMANTICS_FIXTURE_SQL,/acl IS NOT NULL AND cardinality\(acl\)=0/);
  assert.match(ACL_SEMANTICS_FIXTURE_SQL,/aclexplode\(coalesce\(inputs\.acl,acldefault\('r'/);
});
test('Attempt017 rejects weakened ACL semantic fixture mutants',()=>{
  assert.throws(()=>assertAclSemanticsFixtureQuery(mutate(ACL_SEMANTICS_FIXTURE_SQL,
    '(SELECT acl::text FROM forward_acl)<>(SELECT acl::text FROM reverse_acl)',
    '(SELECT acl::text FROM forward_acl)=(SELECT acl::text FROM reverse_acl)')));
  assert.throws(()=>assertAclSemanticsFixtureQuery(mutate(ACL_SEMANTICS_FIXTURE_SQL,
    "aclexplode(coalesce(inputs.acl,acldefault('r',inputs.owner_oid)))",
    "unnest(coalesce(inputs.acl,acldefault('r',inputs.owner_oid)))")));
  assert.throws(()=>assertAclSemanticsFixtureQuery(mutate(ACL_SEMANTICS_FIXTURE_SQL,
    'acl IS NOT NULL AND cardinality(acl)=0','acl IS NULL')));
});
test('Attempt017 persists its ACL fixture before bootstrap and verifies it after restore',()=>{
  for(const marker of ['CREATE TABLE ctrl008_acl_fixture.null_default',
    'CREATE TABLE ctrl008_acl_fixture.explicit_default','CREATE TABLE ctrl008_acl_fixture.explicit_empty'])
    assert.ok(ACL_SEMANTICS_FIXTURE_SETUP_SQL.includes(marker));
  const fixture='psqlCommand(url,ACL_SEMANTICS_FIXTURE_SETUP_SQL);';
  const bootstrap="psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});";
  assert.ok(runner.indexOf(fixture)>=0&&runner.indexOf(fixture)<runner.indexOf(bootstrap));
  const restore=runner.indexOf("run('pg_restore'");
  const restoredFixture=runner.indexOf('verifyAclSemanticsFixture(restoreUrl,',restore);
  const restoredFingerprint=runner.indexOf('return fingerprint(restoreUrl)',restore);
  assert.ok(restore>=0&&restoredFixture>restore&&restoredFingerprint>restoredFixture);
  assert.match(runner,/ACL-semantics dump\/restore mismatch/);
});
test('Attempt017 ACL fixture parser rejects false, malformed, or incomplete evidence',()=>{
  const digest='a'.repeat(64);
  const normalized=Object.fromEntries(['null_default','explicit_default','explicit_empty','forward','reverse']
    .map(name=>[name,digest]));
  const checks={catalog_shape:true,default_equivalent:true,empty_distinct:true,
    raw_order_differs:true,order_normalized:true,normalized};
  const valid='CTRL008_ACL_SEMANTICS_V1 '+JSON.stringify({version:1,digest,checks});
  assert.deepEqual(parseAclSemanticsFixture(valid).checks,checks);
  assert.throws(()=>parseAclSemanticsFixture(valid.replace('"empty_distinct":true','"empty_distinct":false')));
  const restoredCollapsed=valid.replace('"catalog_shape":true','"catalog_shape":false');
  assert.throws(()=>parseAclSemanticsFixture(restoredCollapsed));
  assert.equal(parseAclSemanticsFixture(restoredCollapsed,{requireCatalogShape:false}).digest,digest);
  assert.throws(()=>parseAclSemanticsFixture('CTRL008_ACL_SEMANTICS_V1 {bad json}'));
});
test('Repair47 parser fails closed on malformed or incomplete fingerprint evidence',()=>{
  const digest='a'.repeat(64);
  const components=Object.fromEntries(SEMANTIC_FINGERPRINT_COMPONENTS.map(name=>[name,
    {sha256:digest,items:0,bytes:2,...(['tables','views'].includes(name)?{rows:[]}:{})}]));
  const valid='CTRL008_FINGERPRINT_V2 '+JSON.stringify({version:2,aggregate:digest,components})+'\n';
  assert.deepEqual(parseSemanticFingerprint(valid).components,components);
  assert.throws(()=>parseSemanticFingerprint('CTRL008_FINGERPRINT_V2 {bad json}'));
  assert.throws(()=>parseSemanticFingerprint('CTRL008_FINGERPRINT_V2 '+JSON.stringify({version:2,aggregate:digest,components:{}})));
  assert.throws(()=>parseSemanticFingerprint('CTRL008_FINGERPRINT_V2 '+JSON.stringify({version:2,aggregate:'short',components})));
});
test('Repair47 mismatch diagnostics are component-localized and bounded without preimages',()=>{
  const digest='a'.repeat(64),changed='b'.repeat(64);
  const row={identity:'build_execution.terminal_fixture',sha256:digest,
    fields:{identity:digest,acl_tuples:digest,owner:digest}};
  const source={components:Object.fromEntries(SEMANTIC_FINGERPRINT_COMPONENTS.map(name=>[name,
    {sha256:digest,items:1,bytes:64,...(['tables','views'].includes(name)?{rows:[structuredClone(row)]}:{})}]))};
  const restored=structuredClone(source);restored.components.routines={sha256:changed,items:2,bytes:96};
  const detail=fingerprintMismatchDiagnostic(source,restored);
  assert.match(detail,/count=1 routines:aaaaaaaaaaaa\/1\/64->bbbbbbbbbbbb\/2\/96/);
  assert.ok(detail.length<=2048);assert.doesNotMatch(detail,/CREATE|GRANT|definition|preimage/i);
});
test('Attempt017 diagnostics identify bounded table and view row-field subdigests without preimages',()=>{
  const digest='a'.repeat(64),changed='b'.repeat(64);
  const components=Object.fromEntries(SEMANTIC_FINGERPRINT_COMPONENTS.map(name=>[name,
    {sha256:digest,items:0,bytes:2,...(['tables','views'].includes(name)?{rows:[]}:{})}]));
  components.tables={sha256:digest,items:1,bytes:64,rows:[{identity:'build_execution.terminal_fixture',
    sha256:digest,fields:{identity:digest,acl_tuples:digest,owner:digest}}]};
  const source={components},restored=structuredClone({components});
  restored.components.tables.sha256=changed;
  restored.components.tables.rows[0].sha256=changed;
  restored.components.tables.rows[0].fields.acl_tuples=changed;
  const detail=fingerprintMismatchDiagnostic(source,restored);
  assert.match(detail,/tables:[^ ]+ rows=build_execution\.terminal_fixture\{acl_tuples:aaaaaaaaaaaa->bbbbbbbbbbbb\}/);
  assert.ok(detail.length<=2048);
  assert.doesNotMatch(detail,/CREATE|GRANT|definition|preimage/i);
});
test('Repair47 comparison remains fail-closed and emits bounded evidence first',()=>{
  const diagnostic="if(restoredFingerprint!==originalFingerprint)process.stderr.write(";
  const rejection='if(restoredFingerprint!==originalFingerprint)throw Error(`CTRL008 backup/restore fingerprint mismatch ${originalFingerprint} ${restoredFingerprint}`);';
  assert.ok(runner.indexOf(diagnostic)>=0&&runner.indexOf(diagnostic)<runner.indexOf(rejection));
  assert.equal(runner.split(rejection).length,2);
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
test('stale guard-policy fixture is self-contained when predecessor rows are empty',()=>{
  assert.ok(validateTerminalGuardPolicyFixture(terminalVerify));
  const start=terminalVerify.indexOf('INSERT INTO build_execution.guard_policies');
  const end=terminalVerify.indexOf(';',start)+1;
  const insertion=terminalVerify.slice(start,end);
  assert.match(insertion,/\bVALUES\s*\(/);
  assert.doesNotMatch(insertion,/\bFROM\s+build_execution\.guard_policies\b/i);
  assert.ok(terminalVerify.indexOf('stale guard-policy fixture must insert exactly one self-contained row',end)
    <terminalVerify.indexOf('SET ROLE veroxa_terminal_guardian;',end));
});
test('stale guard-policy fixture rejects ambient-row dependency',()=>{
  const start=terminalVerify.indexOf('INSERT INTO build_execution.guard_policies');
  const end=terminalVerify.indexOf(';',start)+1;
  const ambient=`INSERT INTO build_execution.guard_policies
SELECT (jsonb_populate_record(NULL::build_execution.guard_policies,to_jsonb(p)||jsonb_build_object(
  'policy_id','GUARD-POLICY-'||repeat('9',64),'lease_id',:'ctrl008_sealed_lease_id'))).*
FROM build_execution.guard_policies p ORDER BY admitted_at LIMIT 1;`;
  assert.throws(()=>validateTerminalGuardPolicyFixture(
    terminalVerify.slice(0,start)+ambient+terminalVerify.slice(end)),/must not depend on ambient guard-policy rows/);
});
test('stale guard-policy fixture rejects a missing exact-row assertion',()=>{
  const changed=mutate(terminalVerify,
    "WHERE policy_id='GUARD-POLICY-'||repeat('9',64))=1,",
    "WHERE policy_id='GUARD-POLICY-'||repeat('9',64))>=0,");
  assert.throws(()=>validateTerminalGuardPolicyFixture(changed),/exact self-contained row and rollback proof/);
});
test('stale guard-policy fixture rejects missing rollback durability proof',()=>{
  const changed=mutate(terminalVerify,
    "  'stale guard-policy fixture rollback must leave no durable mutation');",
    "  'stale guard-policy fixture rollback unchecked');");
  assert.throws(()=>validateTerminalGuardPolicyFixture(changed),/exact self-contained row and rollback proof/);
});
test('Repair42 binds both guard-policy assertions to exact executable predicates',()=>{
  const mutations=[
    ['owner true-left short circuit',
      'SELECT pg_temp.assert_true(build_execution.ctrl008_guard_policy_terminal_denied(',
      'SELECT pg_temp.assert_true(true OR build_execution.ctrl008_guard_policy_terminal_denied('],
    ['raw denial true-left short circuit',
      "SELECT pg_temp.assert_true(NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),",
      "SELECT pg_temp.assert_true(true OR NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),"],
    ['owner true-right short circuit',
      "    'GUARD-POLICY-'||repeat('9',64)),\n  'terminal guardian owner-backed Boolean must observe the sealed guard-policy scope');",
      "    'GUARD-POLICY-'||repeat('9',64)) OR true,\n  'terminal guardian owner-backed Boolean must observe the sealed guard-policy scope');"],
    ['raw denial true-right short circuit',
      "NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),",
      "NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT') OR true,"],
    ['owner constant expression short circuit',
      'SELECT pg_temp.assert_true(build_execution.ctrl008_guard_policy_terminal_denied(',
      'SELECT pg_temp.assert_true((1=1) OR build_execution.ctrl008_guard_policy_terminal_denied('],
    ['raw denial constant expression short circuit',
      "SELECT pg_temp.assert_true(NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),",
      "SELECT pg_temp.assert_true((2>1) OR NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),"],
    ['owner predicate removed',
      "build_execution.ctrl008_guard_policy_terminal_denied(\n    'GUARD-POLICY-'||repeat('9',64))",
      'true'],
    ['raw denial predicate removed',
      "NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT')",
      'true'],
    ['owner predicate replaced',
      'build_execution.ctrl008_guard_policy_terminal_denied(',
      'build_execution.ctrl008_wave_terminal_revoked('],
    ['raw denial predicate replaced',
      "has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT')",
      "has_table_privilege(current_user,'build_execution.guard_policies','SELECT')"]
  ];
  for(const [name,from,to] of mutations)
    assert.throws(()=>validateTerminalGuardPolicyFixture(mutate(terminalVerify,from,to)),
      /single exact executable predicate assertion/,name);
});
test('Repair42 rejects equivalent disjunction orderings and psql-skipped exact assertions',()=>{
  const ownerStart='SELECT pg_temp.assert_true(build_execution.ctrl008_guard_policy_terminal_denied(';
  const ownerEnd="  'terminal guardian owner-backed Boolean must observe the sealed guard-policy scope');";
  const start=terminalVerify.indexOf(ownerStart),end=terminalVerify.indexOf(ownerEnd,start)+ownerEnd.length;
  assert.ok(start>=0&&end>start,'owner-backed assertion absent');
  const owner=terminalVerify.slice(start,end);
  for(const replacement of [
    owner.replace('build_execution.ctrl008_guard_policy_terminal_denied(',
      'NOT false OR build_execution.ctrl008_guard_policy_terminal_denied('),
    owner.replace('build_execution.ctrl008_guard_policy_terminal_denied(',
      'build_execution.ctrl008_guard_policy_terminal_denied(').replace(')),\n  \'terminal guardian', ')) OR (3=3),\n  \'terminal guardian'),
    `\\if false\n${owner}\n\\endif`
  ])assert.throws(()=>validateTerminalGuardPolicyFixture(
    terminalVerify.slice(0,start)+replacement+terminalVerify.slice(end)),
  /single exact executable predicate assertion/);
});
test('Repair42 ignores inert guard-policy assertion lookalikes without false positives',()=>{
  const lookalikes=`\n-- SELECT pg_temp.assert_true(true OR build_execution.ctrl008_guard_policy_terminal_denied('GUARD-POLICY-'||repeat('9',64)));\nSELECT 'true OR NOT has_any_column_privilege(current_user,''build_execution.guard_policies'',''SELECT'')';\nDO $inert$ BEGIN RAISE NOTICE 'true OR guard predicate'; END $inert$;\n`;
  assert.doesNotThrow(()=>validateTerminalGuardPolicyFixture(terminalVerify+lookalikes));
});
test('Repair43 requires psql fail-fast from the first executable byte through final success',()=>{
  assert.ok(validateTerminalPsqlFailFast(terminalVerify));
  const weakenings=[
    ['initial directive removed','\\set ON_ERROR_STOP on\n',''],
    ['off','\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP off'],
    ['false mixed case','\\set ON_ERROR_STOP on','\\SeT on_error_stop FaLsE'],
    ['no with tabs','\\set ON_ERROR_STOP on','\\set\tON_ERROR_STOP\tno'],
    ['numeric zero','\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP 0'],
    ['empty value','\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP'],
    ['unset','\\set ON_ERROR_STOP on','\\unset ON_ERROR_STOP'],
    ['variable value','\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP :ctrl008_fail_fast'],
    ['quoted false value','\\set ON_ERROR_STOP on',"\\set ON_ERROR_STOP 'off'"],
    ['composite weakening','\\set ON_ERROR_STOP on','\\set ON_ERROR_STOP on off'],
    ['conditional weakening','\\ir ctrl004_helpers.sql','\\if true\n\\set ON_ERROR_STOP off\n\\endif\n\\ir ctrl004_helpers.sql'],
    ['computed variable name','\\ir ctrl004_helpers.sql','\\set ctrl008_fail_fast_name ON_ERROR_STOP\n\\set :ctrl008_fail_fast_name off\n\\ir ctrl004_helpers.sql'],
    ['late weaken then re-enable',"SELECT 'ctrl008-terminal-verify-ok';","\\set ON_ERROR_STOP off\n\\set ON_ERROR_STOP on\nSELECT 'ctrl008-terminal-verify-ok';"],
    ['post-assertion unset then re-enable','\\ir ctrl008_catalog_readback.sql','\\unset ON_ERROR_STOP\n\\set ON_ERROR_STOP yes\n\\ir ctrl008_catalog_readback.sql'],
    ['success hidden in psql branch',"SELECT 'ctrl008-terminal-verify-ok';","\\if true\nSELECT 'ctrl008-terminal-verify-ok';\n\\endif"]
  ];
  for(const [name,from,to] of weakenings)
    assert.throws(()=>validateTerminalPsqlFailFast(mutate(terminalVerify,from,to)),/ON_ERROR_STOP|psql setting|terminal success/,name);
});
test('Repair43 accepts inert fail-fast lookalikes and repeated enabled values',()=>{
  const beforeSuccess="SELECT 'ctrl008-terminal-verify-ok';";
  const inert=`-- \\set ON_ERROR_STOP off\n/* \\unset ON_ERROR_STOP */\nSELECT '\\set ON_ERROR_STOP false';\nSELECT "\\set ON_ERROR_STOP 0";\nDO $inert$ BEGIN RAISE NOTICE '\\set ON_ERROR_STOP no'; END $inert$;\n`;
  const repeated=`\\set ON_ERROR_STOP true\n\\set on_error_stop YES\n\\set On_Error_Stop 1\n\\set ON_ERROR_STOP on\n`;
  assert.doesNotThrow(()=>validateTerminalPsqlFailFast(
    terminalVerify.replace(beforeSuccess,inert+repeated+beforeSuccess)));
});
test('terminal guardian uses owner-backed Boolean predecessor projections without raw RLS reads',()=>{
  for(const marker of [
    'GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian',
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
test('every CTRL008 wave projection invoker can execute its program adapter',()=>{
  const exact='GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text)\n  TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian;';
  assert.ok(migration.includes(exact),'complete wave projection invoker grant missing');
  for(const marker of [
    "has_function_privilege('veroxa_coordinator_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')",
    "has_function_privilege('veroxa_execution_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')",
    "has_table_privilege('veroxa_terminal_guardian','build_control.ctrl008_wave_source','SELECT')",
    "has_table_privilege('veroxa_execution_guardian','build_control.ctrl008_wave_source','SELECT')"])
    assert.ok(catalogReadback.includes(marker),`wave projection executable readback missing: ${marker}`);
  for(const marker of [
    'terminal guardian must observe exactly one exact CTRL008 wave mapping',
    'execution guardian must observe exactly one exact CTRL008 wave mapping'])
    assert.ok(terminalVerify.includes(marker),`post-fixture wave mapping readback missing: ${marker}`);
});
test('Repair32 shared catalog readback remains fixture-free',()=>{
  assert.doesNotMatch(catalogReadback,/\bFROM\s+build_control\.ctrl008_wave_source\b/i);
  assert.match(catalogReadback,/has_table_privilege\('veroxa_terminal_guardian','build_control\.ctrl008_wave_source','SELECT'\)/);
  assert.match(catalogReadback,/has_table_privilege\('veroxa_execution_guardian','build_control\.ctrl008_wave_source','SELECT'\)/);
});
test('Repair32 post-fixture wave mapping readback is exact and ordered',()=>{
  assert.ok(validateTerminalWaveReadback(terminalVerify));
  assert.ok(terminalVerify.indexOf(TERMINAL_GUARDIAN_WAVE_READBACK)
    <terminalVerify.indexOf(EXECUTION_GUARDIAN_WAVE_READBACK));
});
test('Repair32 runner rejects terminal verification before fixture setup',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const verify="marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');";
  const placeholder='/* repair32-phase-placeholder */';
  const reordered=runner.replace(setup,placeholder).replace(verify,setup).replace(placeholder,verify);
  assert.throws(()=>validateRunner(reordered),/after terminal fixture setup/);
});
test('Repair32 rejects deletion of either post-fixture role proof',()=>{
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(TERMINAL_GUARDIAN_WAVE_READBACK,'')),/terminal guardian/);
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(EXECUTION_GUARDIAN_WAVE_READBACK,'')),/execution guardian/);
});
test('Repair32 rejects default-role substitution and exact-role swaps',()=>{
  assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,
    'SET ROLE veroxa_execution_guardian;','SELECT current_user;')),/execution guardian/);
  assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,
    'SET ROLE veroxa_execution_guardian;','SET ROLE veroxa_terminal_guardian;')),/execution guardian/);
});
test('Repair32 rejects zero-row and multiple-row tolerance',()=>{
  assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,
    'ctrl008_task_mapping_count IS DISTINCT FROM 1','ctrl008_task_mapping_count >= 0')),/wave mapping readback/);
  assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,
    'ctrl008_exact_mapping_count IS DISTINCT FROM 1','ctrl008_exact_mapping_count > 0')),/wave mapping readback/);
});
test('Repair32 rejects wrong program coordinator gate or task mapping',()=>{
  for(const [from,to] of [
    ["s.program_id IS NOT DISTINCT FROM 'VEROXA-2.2'","s.program_id IS NOT DISTINCT FROM 'PROGRAM-A'"],
    ["s.coordinator_program_id IS NOT DISTINCT FROM 'PROGRAM-A'","s.coordinator_program_id IS NOT DISTINCT FROM 'VEROXA-2.2'"],
    ["s.gate_id IS NOT DISTINCT FROM 'GATE-001'","s.gate_id IS NOT DISTINCT FROM 'GATE-999'"],
    ["s.task_id IS NOT DISTINCT FROM 'CTRL-008'","s.task_id IS NOT DISTINCT FROM 'CTRL-007'"]])
    assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,from,to)),/wave mapping readback/);
});
test('Repair33 rejects a terminal wave proof preserved only in a SQL block comment',()=>{
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(
    TERMINAL_GUARDIAN_WAVE_READBACK,`/*${TERMINAL_GUARDIAN_WAVE_READBACK}*/`)),/terminal guardian/);
});
test('Repair33 rejects an execution wave proof skipped by a psql conditional',()=>{
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(
    EXECUTION_GUARDIAN_WAVE_READBACK,`\\if false\n${EXECUTION_GUARDIAN_WAVE_READBACK}\n\\endif`)));
});
test('Repair33 rejects a catalog handoff skipped by a psql conditional',()=>{
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(
    '\\ir ctrl008_catalog_readback.sql','\\if false\n\\ir ctrl008_catalog_readback.sql\n\\endif')),
  /catalog handoff/);
});
test('Repair33 rejects guardian role re-entry after the execution proof reset',()=>{
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(
    EXECUTION_GUARDIAN_WAVE_READBACK,
    `${EXECUTION_GUARDIAN_WAVE_READBACK}\nSET ROLE veroxa_execution_guardian;`)));
});
test('Repair33 requires both runtime session-role reset assertions',()=>{
  for(const marker of [
    'terminal guardian wave readback did not restore the session role',
    'execution guardian wave readback did not restore the session role'])
    assert.match(terminalVerify,new RegExp(marker));
  assert.throws(()=>validateTerminalWaveReadback(terminalVerify.replace(
    "OR current_user IN ('veroxa_terminal_guardian','veroxa_execution_guardian')",'OR false')),
  /terminal guardian/);
});
test('Repair33 rejects terminal setup moved beneath a JavaScript false branch',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  assert.throws(()=>validateRunner(mutate(runner,setup,`if(false){${setup}}`)),/direct executable main statement/);
});
test('Repair33 rejects terminal verification preserved only in a JavaScript comment',()=>{
  const verify="marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');";
  assert.throws(()=>validateRunner(mutate(runner,verify,`/*${verify}*/`)),/executable JavaScript/);
});
test('Repair33 rejects PUBLIC SELECT on the wave projection',()=>{
  assert.throws(()=>validateMigration(`${migration}\nGRANT SELECT ON build_control.ctrl008_wave_source TO PUBLIC;\n`),
    /exact two-guardian set/);
});
test('Repair33 catalog readback proves PUBLIC has no wave projection SELECT',()=>{
  assert.match(catalogReadback,/acl\.grantee=0 AND acl\.privilege_type='SELECT'/);
  assert.match(catalogReadback,/c\.relname='ctrl008_wave_source'/);
});
test('Repair34 rejects short-circuited mandatory runner phases',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const verify="marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');";
  assert.throws(()=>validateRunner(mutate(runner,setup,`false&&${setup}`)),/direct executable main statement/);
  assert.throws(()=>validateRunner(mutate(runner,verify,`true||${verify}`)),/direct executable main statement/);
  assert.throws(()=>validateRunner(mutate(runner,setup,`false&&\n${setup}`)),/direct executable main statement/);
});
test('Repair34 rejects mandatory runner phases preserved only as strings or templates',()=>{
  const catalog="marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');";
  const verify="marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');";
  assert.throws(()=>validateRunner(mutate(runner,catalog,`${JSON.stringify(catalog)};`)),/executable JavaScript/);
  assert.throws(()=>validateRunner(mutate(runner,verify,`\`${verify}\`;`)),/executable JavaScript/);
});
test('Repair34 rejects an early return before catalog fingerprint restore and final success',()=>{
  const catalog="marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');";
  assert.throws(()=>validateRunner(mutate(runner,catalog,`return;\n  ${catalog}`)),/reachable before final success/);
});
test('Repair34 rejects ternary comma and label phase contexts',()=>{
  const catalog="marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');";
  const call=catalog.slice(0,-1);
  assert.throws(()=>validateRunner(mutate(runner,catalog,`true?${call}:void 0;`)),/executable JavaScript/);
  assert.throws(()=>validateRunner(mutate(runner,catalog,`${call},void 0;`)),/executable JavaScript/);
  assert.throws(()=>validateRunner(mutate(runner,catalog,`catalogPhase:${catalog}`)),/direct executable main statement/);
});
test('Repair34 binds fingerprint restore comparison and final success as ordered direct main phases',()=>{
  const fingerprint='const originalFingerprint=fingerprint(url);';
  const restore='const restoredFingerprint=restoreFingerprint(url,restoreUrl);';
  const success="process.stdout.write('ctrl008-matrix-ok revoke,drain,hold,seal,replay,terminal-vs-action,terminal-vs-terminal,stale-writers,crash,predecessors,backup-restore\\nctrl008-concurrency-ok no-deadlock\\nctrl008-restore-ok fingerprint='+originalFingerprint+'\\nctrl008-cleanup-ok processes=0\\nctrl008-postgres-ok\\n');";
  assert.throws(()=>validateRunner(mutate(runner,fingerprint,`false&&(${fingerprint.slice(6,-1)});`)));
  assert.throws(()=>validateRunner(mutate(runner,restore,`restorePhase:${restore}`)));
  assert.throws(()=>validateRunner(mutate(runner,success,`true||${success}`)));
});
test('Repair34 accepts unrelated adjacent JavaScript lexical and expression forms',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const adjacent=`void \`${setup}\`;\n  false&&void 0;\n  true?void 0:void 0;\n  void 0,void 0;\n  adjacentPhase:{break adjacentPhase;}\n  ${setup}`;
  assert.doesNotThrow(()=>validateRunner(mutate(runner,setup,adjacent)));
  assert.doesNotThrow(()=>validateRunner(`const adjacentHelper=()=>{return;};\n${runner}`));
});
test('Repair34 rejects a catalog handoff preserved only inside PostgreSQL strings',()=>{
  const handoff='\\ir ctrl008_catalog_readback.sql';
  for(const quoted of [
    `SELECT $hold$\n${handoff}\n$hold$;`,
    `SELECT '\n${handoff}\n';`,
    `SELECT E'\n${handoff}\n';`,
    `SELECT U&'\n${handoff}\n';`
  ])assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,handoff,quoted)),/catalog handoff/);
});
test('Repair34 ignores inert string handoffs while accepting the one executable handoff',()=>{
  const handoff='\\ir ctrl008_catalog_readback.sql';
  for(const quoted of [
    `SELECT $hold$\n${handoff}\n$hold$;`,
    `SELECT '\n${handoff}\n';`,
    `SELECT E'\n${handoff}\n';`,
    `SELECT U&'\n${handoff}\n';`
  ])assert.doesNotThrow(()=>validateTerminalWaveReadback(mutate(terminalVerify,handoff,`${quoted}\n${handoff}`)));
});
test('Repair35 rejects unconditional abrupt and statically nonterminating direct-main predecessors',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const catalog="marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');";
  assert.throws(()=>validateRunner(mutate(runner,setup,`throw Error('unreachable setup');\n  ${setup}`)),/reachable before mandatory phase/);
  assert.throws(()=>validateRunner(mutate(runner,setup,`while(true){}\n  ${setup}`)),/reachable before mandatory phase/);
  assert.throws(()=>validateRunner(mutate(runner,catalog,`for(;;);\n  ${catalog}`)),/reachable before mandatory phase/);
});
test('Repair35 preserves conditional throws before mandatory phases',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  assert.doesNotThrow(()=>validateRunner(mutate(runner,setup,
    `if(process.env.CTRL008_REPAIR35_PROBE)throw Error('conditional probe');\n  ${setup}`)));
  assert.doesNotThrow(()=>validateRunner(runner));
});
test('Repair35 full-tree unconditional-throw mutant fails source validation',()=>{const temp=copyTree();try{
  const target=path.join(temp,'scripts/test-ctrl008-postgres.mjs');
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  fs.writeFileSync(target,mutate(fs.readFileSync(target,'utf8'),setup,`throw Error('unreachable setup');\n  ${setup}`));
  assert.throws(()=>validateSource(temp),/reachable before mandatory phase/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}});
test('Repair36 rejects behavioral constant-truthy loops before every mandatory runner phase',()=>{
  const phases=[
    "marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');",
    "marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');",
    "marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');",
    'const originalFingerprint=fingerprint(url);',
    'const restoredFingerprint=restoreFingerprint(url,restoreUrl);',
    'if(restoredFingerprint!==originalFingerprint)throw Error(`CTRL008 backup/restore fingerprint mismatch ${originalFingerprint} ${restoredFingerprint}`);',
    "process.stdout.write('ctrl008-matrix-ok revoke,drain,hold,seal,replay,terminal-vs-action,terminal-vs-terminal,stale-writers,crash,predecessors,backup-restore\\nctrl008-concurrency-ok no-deadlock\\nctrl008-restore-ok fingerprint='+originalFingerprint+'\\nctrl008-cleanup-ok processes=0\\nctrl008-postgres-ok\\n');"
  ];
  for(const phase of phases){
    assert.throws(()=>validateRunner(mutate(runner,phase,`while(1){}\n  ${phase}`)),/reachable before mandatory phase/);
    assert.throws(()=>validateRunner(mutate(runner,phase,`for(;true;){}\n  ${phase}`)),/reachable before mandatory phase/);
  }
  const setup=phases[0];
  for(const loop of [`while(1.0){}`,`while(0x1){}`,`while(-1){}`,`while('truthy'){}`,`while(!0){}`])
    assert.throws(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),/reachable before mandatory phase/);
});
test('Repair36 accepts terminating and false constant loop controls',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  for(const loop of [
    'while(true){break;}',
    'for(;;){break;}',
    'while(false){}',
    'while(0){}',
    'for(let i=0;i<1;i++){}',
    "while(''){}",
    'while(true){if(process.env.CTRL008_REPAIR36_PROBE)break;}',
    'outer:while(true){break outer;}'
  ])assert.doesNotThrow(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),loop);
});
test('Repair36 counts only reachable breaks that exit the classified loop',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  for(const loop of [
    'while(true){while(true){break;}}',
    'while(true){for(;;){break;}}',
    'while(true){switch(1){case 1:break;}}',
    'while(true){escape:{break escape;}}',
    'while(true){if(false){break;}}',
    "while(true){throw Error('stop');break;}"
  ])assert.throws(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),/reachable before mandatory phase/,loop);
});
test('Repair37 applies behavioral truthiness and reachable loop exits to the recovered 21-case matrix',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const rejectedLoops=[
    'while(-1n){}',
    'while(0x1n){}',
    'while(1.){}',
    'while([ ]){}',
    'while({ value: 0 }){}',
    'while(true){while(true){} break;}',
    'while(true){for(;;){} break;}',
    'while(true){do{}while(true); break;}',
    'outer:while(true){while(false){break outer;}}',
    'outer:while(true){for(;false;){break outer;}}',
    'while(true){block:{throw Error("stop");} break;}',
    'while(true){switch(1){case 1:throw Error("stop");} break;}',
    'while(true){if(-0n){break;}}'
  ];
  const acceptedLoops=[
    'while(+0x0){}',
    "while('\\\n'){}",
    'outer:while(true){while(true){break outer;}}',
    'outer:while(true){switch(1){case 1:break outer;}}',
    'outer:while(true){switch(1){default:break outer;}}',
    'while(true){while(true){break;} break;}',
    'while(true){if(true){break;}}',
    'while(true){if(false){throw Error("no");}else{break;}}'
  ];
  assert.equal(rejectedLoops.length+acceptedLoops.length,21);
  for(const loop of rejectedLoops)
    assert.throws(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),/reachable before mandatory phase/,loop);
  for(const loop of acceptedLoops)
    assert.doesNotThrow(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),loop);
});
test('Repair38 preserves abrupt constants, switch evaluation order and do-loop continue completion',()=>{
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const rejectedLoops=[
    'while(+0n){}',
    'while(+(0n)){}',
    'while(+0x0n){}',
    'while(!(+1n)){}',
    'outer:while(true){switch(1){case +0n:break;default:break outer;}}',
    'outer:while(true){switch(2){case 1:break;case +(1n):break;default:break outer;}}',
    'outer:while(true){switch(1){default:break outer;case +0n:break;}}',
    'while(true){do{continue;}while(true);break;}',
    'outer:while(true){inner:do{continue inner;}while(true);break outer;}',
    'while(true){do{continue;}while(+0n);break;}'
  ];
  const acceptedLoops=[
    'while(true){do{continue;}while(false);break;}',
    'outer:while(true){inner:do{continue inner;}while(false);break outer;}',
    'while(true){do{if(true)continue;}while(0);break;}',
    'outer:while(true){inner:do{if(false)throw Error("no");else continue inner;}while(0n);break outer;}',
    'outer:while(true){switch(1){case 1:break outer;case +0n:break;}}'
  ];
  for(const loop of rejectedLoops)
    assert.throws(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),/reachable before mandatory phase/,loop);
  for(const loop of acceptedLoops)
    assert.doesNotThrow(()=>validateRunner(mutate(runner,setup,`${loop}\n  ${setup}`)),loop);
});
test('Repair36 full-tree while-one mutant fails source validation',()=>{const temp=copyTree();try{
  const target=path.join(temp,'scripts/test-ctrl008-postgres.mjs');
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  fs.writeFileSync(target,mutate(fs.readFileSync(target,'utf8'),setup,`while(1){}\n  ${setup}`));
  assert.throws(()=>validateSource(temp),/reachable before mandatory phase/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}});
test('Repair35 distinguishes PostgreSQL string escapes while masking inert catalog handoffs',()=>{
  const handoff='\\ir ctrl008_catalog_readback.sql';
  const inert=[
    String.raw`SELECT 'ordinary\';`,
    String.raw`SELECT E'escape\\';`,
    String.raw`SELECT U&'unicode\' UESCAPE '!';`,
    `SELECT $hold$${handoff}$hold$;`,
    `SELECT 1 AS "${handoff}";`,
    `-- ${handoff}\nSELECT 1;`,
    `/* ${handoff} */ SELECT 1;`
  ];
  for(const sql of inert){
    assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,handoff,sql)),/catalog handoff/);
    assert.doesNotThrow(()=>validateTerminalWaveReadback(mutate(terminalVerify,handoff,`${sql}\n${handoff}`)));
  }
  assert.throws(()=>validateTerminalWaveReadback(mutate(terminalVerify,handoff,
    `SET standard_conforming_strings=off;\n${handoff}`)),/fixed standard string configuration/);
});
rejected('wave projection grant cannot omit its direct terminal selector',
  'veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian',
  'veroxa_coordinator_guardian,veroxa_execution_guardian');
rejected('wave projection grant cannot omit the execution-owner predicate selector',
  'veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian',
  'veroxa_coordinator_guardian,veroxa_terminal_guardian');
rejected('wave projection grant cannot expand to an API caller',
  'veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian',
  'veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian,veroxa_action_issuer');
rejected('wave projection grant cannot omit its coordinator view owner',
  'veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian',
  'veroxa_terminal_guardian,veroxa_execution_guardian');
for(const principal of ['PUBLIC','veroxa_action_attestor'])rejected(`wave projection grant cannot broaden to ${principal}`,
  'veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian',
  `veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian,${principal}`);
rejected('wave projection grant cannot delegate grant option',
  'TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian;',
  'TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian WITH GRANT OPTION;');
rejected('wave projection grant cannot be split across duplicate statements',
  'GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text)\n  TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian;',
  `GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO veroxa_coordinator_guardian;
GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO veroxa_terminal_guardian;
GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO veroxa_execution_guardian;`);
for(const [name,grant] of [
  ['review counterexample: EXECUTE ON ROUTINE to API caller','GRANT EXECUTE ON ROUTINE build_execution.ctrl008_terminal_program(text,text) TO veroxa_action_issuer;'],
  ['review counterexample: EXECUTE ON ROUTINE to PUBLIC','GRANT EXECUTE ON ROUTINE build_execution.ctrl008_terminal_program(text,text) TO PUBLIC;'],
  ['review counterexample: ALL ON ROUTINE to PUBLIC','GRANT ALL ON ROUTINE build_execution.ctrl008_terminal_program(text,text) TO PUBLIC;'],
  ['review counterexample: quoted FUNCTION to PUBLIC','GRANT EXECUTE ON FUNCTION "build_execution"."ctrl008_terminal_program"(text,text) TO PUBLIC;'],
  ['ALL PRIVILEGES ON FUNCTION to other principal','GRANT ALL PRIVILEGES ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO veroxa_build_reader;'],
  ['unqualified ROUTINE to other principal','GRANT EXECUTE ON ROUTINE ctrl008_terminal_program(text,text) TO veroxa_build_reader;'],
  ['schema-wide FUNCTIONS grant includes adapter','GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA build_execution TO veroxa_build_reader;'],
  ['quoted schema-wide ROUTINES grant includes adapter','GRANT ALL ON ALL ROUTINES IN SCHEMA "build_execution" TO veroxa_build_reader;'],
  ['review counterexample: protected schema is second in FUNCTIONS list','GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_catalog, build_execution TO veroxa_build_reader;'],
  ['mixed-case quoted protected schema is later in commented ROUTINES list','GrAnT ALL ON ALL ROUTINES IN SCHEMA "pg_catalog", /* protected second */ "build_execution" TO veroxa_build_reader;'],
  ['fresh equivalent: protected schema is third after whitespace','GRANT EXECUTE ON ALL ROUTINES IN SCHEMA pg_catalog,\n public ,\n build_execution TO veroxa_action_issuer;'],
  ['duplicate exact grant is forbidden','GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian;']
])rejectedAdapterGrant(name,grant);
test('procedural ALL grant cannot hide an adapter privilege',()=>assert.throws(()=>validateMigration(`${migration}\nDO $x$ BEGIN
  GRANT ALL ON ROUTINE build_execution.ctrl008_terminal_program(text,text) TO PUBLIC;
END $x$;\n`),/procedural grant or role-membership statement is forbidden/));
for(const [name,grant] of [
  ['review counterexample: action issuer can SET ROLE into terminal guardian',
    'GRANT veroxa_terminal_guardian TO veroxa_action_issuer;'],
  ['quoted coordinator guardian membership with admin option',
    'GRANT "veroxa_coordinator_guardian" TO "veroxa_action_issuer" WITH ADMIN OPTION;'],
  ['execution guardian hidden in a granted-role list',
    'GRANT veroxa_build_reader, /* bridge */ veroxa_execution_guardian TO veroxa_action_attestor;'],
  ['legacy ALTER GROUP membership spelling',
    'ALTER GROUP veroxa_terminal_guardian ADD USER veroxa_action_issuer;']
])test(`Repair28 role-membership privilege bridge is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${grant}\n`),/role-membership bridge is forbidden/));
for(const [name,sql] of [
  ['review counterexample: CREATE ROLE IN ROLE enters terminal guardian',
    'CREATE ROLE ctrl008_qa_bridge IN ROLE veroxa_terminal_guardian;'],
  ['CREATE USER complete IN ROLE list reaches quoted execution guardian',
    'CrEaTe UsEr ctrl008_qa_user In RoLe veroxa_build_reader, "veroxa_execution_guardian";'],
  ['legacy IN GROUP list reaches coordinator guardian after unrelated role',
    'CREATE ROLE ctrl008_qa_group IN GROUP veroxa_build_reader, veroxa_coordinator_guardian;'],
  ['converse ROLE option makes a member of newly created terminal guardian',
    'CREATE ROLE veroxa_terminal_guardian ROLE ctrl008_qa_member, ctrl008_qa_member_two;'],
  ['converse ADMIN option makes an admin member of newly created execution guardian',
    'CREATE USER veroxa_execution_guardian ADMIN ctrl008_qa_admin;'],
  ['converse USER option makes a member of newly created coordinator guardian',
    'CREATE GROUP veroxa_coordinator_guardian USER ctrl008_qa_legacy_user;'],
  ['grouped CREATE options contain a guardian route after unrelated options',
    `CREATE ROLE ctrl008_qa_grouped NOLOGIN IN ROLE veroxa_build_reader,
      veroxa_terminal_guardian ROLE ctrl008_qa_child ADMIN ctrl008_qa_admin;`],
  ['indirect CREATE ROLE chain terminates at terminal guardian',
    `CREATE ROLE ctrl008_qa_mid IN ROLE veroxa_terminal_guardian;
CREATE ROLE ctrl008_qa_leaf IN ROLE ctrl008_qa_mid;`],
  ['indirect mixed CREATE USER and GRANT chain terminates at execution guardian',
    `CREATE USER ctrl008_qa_mid_user IN ROLE veroxa_execution_guardian;
GRANT ctrl008_qa_mid_user TO ctrl008_qa_leaf_user;`],
  ['procedural static CREATE ROLE membership reaches terminal guardian',
    'DO $body$ BEGIN CREATE ROLE ctrl008_qa_proc IN ROLE veroxa_terminal_guardian; END $body$;'],
  ['procedural static CREATE USER mixed-case membership reaches coordinator guardian',
    'DO $body$ BEGIN CrEaTe UsEr ctrl008_qa_proc_user In RoLe veroxa_build_reader, veroxa_coordinator_guardian; END $body$;']
])test(`Repair29 CREATE ROLE/USER membership bridge is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/role-membership bridge is forbidden/));
for(const [name,sql] of [
  ['review counterexample: first IN ROLE list identifier is the LOGIN keyword',
    `CREATE ROLE login;
CREATE ROLE ctrl008_qa_keyword_list IN ROLE login, veroxa_terminal_guardian;`],
  ['fresh IN ROLE equivalent uses mixed-case option and keyword-named first member',
    `CREATE ROLE inherit;
CrEaTe UsEr ctrl008_qa_keyword_user In RoLe InHeRiT, veroxa_execution_guardian;`],
  ['ROLE family consumes LOGIN as the required first member',
    'CREATE ROLE veroxa_terminal_guardian ROLE login, ctrl008_qa_role_member;'],
  ['ADMIN family consumes VALID as the required first member',
    'CREATE USER veroxa_execution_guardian ADMIN valid, ctrl008_qa_admin_member;'],
  ['quoted keyword and mixed-case unquoted guardian remain complete list items',
    'CREATE ROLE ctrl008_qa_quoted IN ROLE "login", VeRoXa_CoOrDiNaToR_GuArDiAn;'],
  ['grouped options and chained keyword-first memberships reach terminal guardian',
    `CREATE ROLE login;
CREATE ROLE ctrl008_qa_keyword_mid NOLOGIN IN ROLE login, veroxa_terminal_guardian ROLE ctrl008_qa_child;
CREATE USER ctrl008_qa_keyword_leaf IN ROLE admin, ctrl008_qa_keyword_mid;`]
])test(`Repair30 contextual CREATE membership list is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/role-membership bridge is forbidden/));
for(const [name,sql] of [
  ['unrelated CREATE ROLE IN ROLE and ROLE options',
    'CREATE ROLE ctrl008_legit_parent; CREATE ROLE ctrl008_legit_child IN ROLE ctrl008_legit_parent ROLE ctrl008_legit_grandchild;'],
  ['unrelated quoted and comma-separated CREATE USER memberships',
    'CREATE USER "ctrl008_legit_user" IN ROLE ctrl008_legit_parent, "ctrl008_legit_second" ADMIN ctrl008_legit_admin;'],
  ['unrelated keyword-named roles in IN ROLE, ROLE, and ADMIN lists',
    `CREATE ROLE login;
CREATE ROLE valid;
CREATE ROLE ctrl008_legit_keyword_lists IN ROLE login, valid ROLE admin, user ADMIN inherit, nologin;`],
  ['quoted and mixed-case keyword-named unrelated roles across grouped options',
    'CrEaTe UsEr ctrl008_legit_keyword_quoted In RoLe "LOGIN", NoLoGiN AdMiN "VALID", SySiD;']
])test(`Repair30 preserves ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['inert single-quoted adapter grant',`DO $body$ BEGIN RAISE NOTICE 'GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO PUBLIC'; END $body$;`],
  ['inert line-comment membership',`DO $body$ BEGIN\n  -- GRANT veroxa_terminal_guardian TO veroxa_action_issuer;\n  PERFORM 1;\nEND $body$;`],
  ['inert nested block-comment membership',`DO $body$ BEGIN\n  /* outer /* GRANT veroxa_execution_guardian TO veroxa_action_issuer; */ outer */\n  PERFORM 1;\nEND $body$;`]
  ,['inert grant text inside a single-quoted procedural body',`DO 'BEGIN RAISE NOTICE ''GRANT veroxa_terminal_guardian TO veroxa_action_issuer''; END';`]
])test(`Repair28 procedural lexer accepts ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['executable static role membership',`DO $body$ BEGIN GRANT veroxa_terminal_guardian TO veroxa_action_issuer; END $body$;`],
  ['executable static adapter grant',`CREATE PROCEDURE pg_temp.bridge() LANGUAGE plpgsql AS $body$ BEGIN GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO PUBLIC; END $body$;`],
  ['single-quoted executable membership body',`DO 'BEGIN GRANT veroxa_terminal_guardian TO veroxa_action_issuer; END';`],
  ['dynamic composed membership',`DO $body$ BEGIN EXECUTE 'GRANT veroxa_'||'terminal_guardian TO veroxa_action_issuer'; END $body$;`]
])test(`Repair28 procedural lexer rejects ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/procedural grant or role-membership|unsupported procedural dynamic SQL/));
rejectedSource('Repair31 catalog readback cannot accept a missing ACL row','db/tests/ctrl008_catalog_readback.sql',
  "p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>3",
  "p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>2");
rejectedSource('Repair31 catalog readback cannot accept an extra ACL row','db/tests/ctrl008_catalog_readback.sql',
  "p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>3",
  "p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>4");
rejectedSource('Repair31 catalog readback requires the terminal guardian function owner','db/tests/ctrl008_catalog_readback.sql',
  "IS DISTINCT FROM 'veroxa_terminal_guardian'::regrole",
  "IS DISTINCT FROM 'veroxa_coordinator_guardian'::regrole");
rejectedSource('Repair31 catalog readback cannot give owner grant option','db/tests/ctrl008_catalog_readback.sql',
  "acl.grantee='veroxa_terminal_guardian'::regrole AND NOT acl.is_grantable",
  "acl.grantee='veroxa_terminal_guardian'::regrole AND acl.is_grantable");
rejectedSource('Repair31 catalog readback cannot give coordinator grant option','db/tests/ctrl008_catalog_readback.sql',
  "acl.grantee='veroxa_coordinator_guardian'::regrole AND NOT acl.is_grantable",
  "acl.grantee='veroxa_coordinator_guardian'::regrole AND acl.is_grantable");
rejectedSource('Repair31 catalog readback cannot give execution guardian grant option','db/tests/ctrl008_catalog_readback.sql',
  "acl.grantee='veroxa_execution_guardian'::regrole AND NOT acl.is_grantable",
  "acl.grantee='veroxa_execution_guardian'::regrole AND acl.is_grantable");
rejectedSource('Repair31 catalog readback cannot accept PUBLIC as an adapter grantee','db/tests/ctrl008_catalog_readback.sql',
  "acl.grantee='veroxa_terminal_guardian'::regrole AND NOT acl.is_grantable",
  "acl.grantee=0 AND NOT acl.is_grantable");
rejectedSource('Repair31 catalog readback cannot broaden adapter ACL to an extra grantee','db/tests/ctrl008_catalog_readback.sql',
  "acl.grantee='veroxa_execution_guardian'::regrole AND NOT acl.is_grantable",
  "acl.grantee='veroxa_action_issuer'::regrole AND NOT acl.is_grantable");
rejectedSource('Repair31 catalog readback cannot accept the wrong ACL grantor','db/tests/ctrl008_catalog_readback.sql',
  'acl.grantor<>p.proowner',"acl.grantor<>'veroxa_coordinator_guardian'::regrole");
rejectedSource('Repair31 catalog readback cannot accept the wrong privilege type','db/tests/ctrl008_catalog_readback.sql',
  "acl.privilege_type<>'EXECUTE'","acl.privilege_type<>'UPDATE'");
rejectedSource('Repair31 catalog readback cannot omit bounded normalized ACL failure detail','db/tests/ctrl008_catalog_readback.sql',
  "USING DETAIL=format('owner=%s;acl_rows=%s'","USING HINT=format('owner=%s;acl_rows=%s'");
for(const [name,from,to] of [
  ['false-AND short circuit',
    "  IF (SELECT p.proowner FROM pg_proc p",
    "  IF false AND (SELECT p.proowner FROM pg_proc p"],
  ['OR-true short circuit',
    ")))) THEN\n    SELECT left(coalesce(string_agg(format('grantor=%s,grantee=%s,privilege=%s,is_grantable=%s',",
    ")))) OR true THEN\n    SELECT left(coalesce(string_agg(format('grantor=%s,grantee=%s,privilege=%s,is_grantable=%s',"],
  ['cardinality assertion removal',
    ")<>3\n    OR EXISTS(SELECT FROM pg_proc p",
    ")<>3\n    AND false\n    OR EXISTS(SELECT FROM pg_proc p"],
  ['no-other-principal assertion removal',
    "OR (acl.grantee='veroxa_execution_guardian'::regrole AND NOT acl.is_grantable)))) THEN",
    "OR true)))) THEN"],
  ['membership assertion disabled',
    "  IF EXISTS(SELECT FROM pg_catalog.pg_auth_members membership",
    "  IF false AND EXISTS(SELECT FROM pg_catalog.pg_auth_members membership"],
  ['outer procedural RETURN bypass preserving the exact inner ACL text',
    "BEGIN\n  FOREACH name IN ARRAY",
    "BEGIN\n  RETURN;\n  FOREACH name IN ARRAY"]
])rejectedSource(`Repair28 structurally bound catalog assertion rejects ${name}`,
  'db/tests/ctrl008_catalog_readback.sql',from,to);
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
rejected('terminal guardian exact journal-completion helper execution is mandatory','GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian','-- exact journal-completion helper grant removed');
rejected('terminal guardian journal-completion helper grant cannot be rebound','GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian','GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_action_issuer');
rejected('terminal guardian cannot receive journal transitive helper execution','GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian','GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian');
for(const [name,signature] of [
  ['entry_sha','text,integer,text,text,text,text,text,timestamptz'],
  ['stage_payload_valid','build_execution.execution_attempts,build_execution.journal_stage,jsonb'],
  ['execution_journal_binding_sha256','text']
]) rejected(`terminal guardian grouped grant cannot include ${name}`,
  'GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian',
  `GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian; GRANT EXECUTE ON FUNCTION build_execution.${name}(${signature}), build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian`);
for(const [name,signature] of [
  ['entry_sha','text,integer,text,text,text,text,text,timestamptz'],
  ['stage_payload_valid','build_execution.execution_attempts,build_execution.journal_stage,jsonb'],
  ['execution_journal_binding_sha256','text']
]){
  const object=`build_execution.${name}(${signature})`;
  rejectedGrant(`${name}: forbidden first and allowed last`,
    `GRANT EXECUTE ON FUNCTION\n ${object},\n /* allowed function last */ build_execution.execution_journal_complete(text)\n TO veroxa_terminal_guardian;`);
  rejectedGrant(`${name}: allowed first, forbidden last, guardian last`,
    `GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text),\n -- forbidden function last\n ${object} TO veroxa_action_issuer, veroxa_terminal_guardian;`);
  rejectedGrant(`${name}: guardian first in grantee list`,
    `GRANT EXECUTE ON FUNCTION ${object} TO veroxa_terminal_guardian, veroxa_action_issuer;`);
  rejectedGrant(`${name}: WITH GRANT OPTION`,
    `GRANT EXECUTE ON FUNCTION ${object} TO veroxa_terminal_guardian WITH GRANT OPTION;`);
  rejectedGrant(`${name}: quoted exact guardian`,
    `GRANT EXECUTE ON FUNCTION ${object} TO "veroxa_terminal_guardian";`);
  rejectedGrant(`${name}: ALL PRIVILEGES`,
    `GRANT ALL PRIVILEGES ON FUNCTION ${object} TO veroxa_terminal_guardian;`);
  rejectedGrant(`${name}: ALL privilege`,
    `GRANT ALL ON FUNCTION ${object} TO veroxa_terminal_guardian;`);
  rejectedGrant(`${name}: ROUTINE spelling`,
    `GRANT EXECUTE ON ROUTINE ${object} TO veroxa_terminal_guardian;`);
  rejectedGrant(`${name}: combined equivalent privilege grammar`,
    `GRANT ALL PRIVILEGES ON ROUTINE "build_execution"."${name}"(${signature})\n TO "veroxa_terminal_guardian", veroxa_action_issuer WITH GRANT OPTION;`);
  rejectedGrant(`${name}: quoted schema/function with comments and whitespace`,
    `GRANT /* privilege */ EXECUTE ON FUNCTION\n "build_execution" . "${name}" ( ${signature} )\n TO /* exact role */ "veroxa_terminal_guardian";`);
}
for(const grant of [
  'GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian WITH GRANT OPTION;',
  'GRANT ALL ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian;',
  'GRANT ALL PRIVILEGES ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian;',
  'GRANT EXECUTE ON ROUTINE build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian;',
  'GRANT EXECUTE ON FUNCTION "build_execution"."execution_journal_complete"(text) TO "veroxa_terminal_guardian";'
]) rejectedGrant(`journal completion admits only its exact canonical grant: ${grant}`,grant);
rejectedGrant('terminal guardian cannot receive all build_execution function privileges',
  'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "build_execution" TO "veroxa_terminal_guardian" WITH GRANT OPTION;');
for(const grant of [
  'GRANT EXECUTE ON ALL ROUTINES IN SCHEMA build_execution TO veroxa_terminal_guardian;',
  'GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA "build_execution" TO "veroxa_terminal_guardian" WITH GRANT OPTION;',
  'GRANT ALL ON ALL FUNCTIONS IN SCHEMA build_execution TO veroxa_action_issuer, veroxa_terminal_guardian;',
  'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "build_execution" TO veroxa_terminal_guardian;'
]) rejectedGrant(`terminal guardian cannot receive schema-wide protected routine privileges: ${grant}`,grant);
for(const prefix of [
  'SET search_path=build_execution,pg_catalog;',
  'SET search_path TO build_execution,pg_catalog;',
  'SET LOCAL search_path="build_execution",pg_catalog;'
]) rejectedGrant(`unqualified forbidden helper is rejected under effective search path: ${prefix}`,
  `${prefix}\nGRANT EXECUTE ON FUNCTION entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;`);
for(const target of [
  'entry_sha(text,integer,text,text,text,text,text,timestamptz)',
  '"entry_sha"(text,integer,text,text,text,text,text,timestamptz)'
]) rejectedGrant(`unqualified protected helper is conservatively rejected: ${target}`,
  `GRANT EXECUTE ON FUNCTION ${target} TO veroxa_terminal_guardian;`);
for(const sql of [
  `SELECT '--'; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;`,
  `DO $x$ BEGIN RAISE NOTICE '--'; END $x$; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;`,
  `SELECT '/*'; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian; SELECT '*/';`,
  `SELECT "--"; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;`,
  `SELECT $tag$/* not a comment */$tag$; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;`,
  "SELECT E'quoted\\'--still string'; GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;"
]) rejectedGrant('quoted comment marker cannot mask a later forbidden helper grant: '+sql,sql);
test('actual comments can safely contain forbidden grant text',()=>{
  const forbidden='GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;';
  assert.doesNotThrow(()=>validateMigration(`${migration}\n-- ${forbidden}\n`));
  assert.doesNotThrow(()=>validateMigration(`${migration}\n/* outer /* ${forbidden} */ outer */\n`));
});
const forbiddenEntryGrant='GRANT EXECUTE ON FUNCTION build_execution.entry_sha(text,integer,text,text,text,text,text,timestamptz) TO veroxa_terminal_guardian;';
const unqualifiedEntryGrant=forbiddenEntryGrant.replace('build_execution.','');
const repair18ReviewMatrix=[
  ['REJECT','embedded tagged-dollar delimiters in unquoted aliases',`SELECT 1 AS before$x$; ${forbiddenEntryGrant} SELECT 1 AS after$x$;`],
  ['REJECT','embedded untagged-dollar delimiters in unquoted aliases',`SELECT 1 AS before$$; ${forbiddenEntryGrant} SELECT 1 AS after$$;`],
  ['REJECT','non-ASCII PostgreSQL dollar tag',`SELECT $é$--$é$; ${forbiddenEntryGrant}`],
  ['REJECT','ordinary escaped string after standard_conforming_strings off',`SET standard_conforming_strings=off; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['REJECT','E string escaped quote followed by forbidden grant',`SELECT E'x\\'--'; ${forbiddenEntryGrant}`],
  ['REJECT','nested block comment followed by forbidden grant',`/* a /* b */ c */ ${forbiddenEntryGrant}`],
  ['REJECT','ALL ROUTINES protected schema grant','GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA build_execution TO veroxa_terminal_guardian;'],
  ['REJECT','ALL FUNCTIONS quoted protected schema mixed grantees','GRANT ALL ON ALL FUNCTIONS IN SCHEMA "build_execution" TO veroxa_action_issuer,veroxa_terminal_guardian;'],
  ['REJECT','SET LOCAL search_path transaction then unqualified helper',`BEGIN; SET LOCAL search_path=build_execution,pg_catalog; ${unqualifiedEntryGrant} ROLLBACK;`],
  ['REJECT','SET search_path then RESET then unqualified helper',`SET search_path=build_execution,pg_catalog; RESET search_path; ${unqualifiedEntryGrant}`],
  ['REJECT','quoted E-like identifier and E string',`SELECT "E", E'x\\'--'; ${forbiddenEntryGrant}`],
  ['ACCEPT','nested comments contain non-executable grant',`/* outer /* ${forbiddenEntryGrant} */ outer */`],
  ['ACCEPT','line comment contains non-executable grant',`-- ${forbiddenEntryGrant}\nSELECT 1;`],
  ['ACCEPT','tagged dollar string contains grant text',`SELECT $tag$${forbiddenEntryGrant}$tag$;`]
];
for(const [expected,name,sql] of repair18ReviewMatrix)test(`Repair18 reviewer matrix: ${name}`,()=>{
  const validate=()=>validateMigration(`${migration}\n${sql}\n`);
  if(expected==='REJECT')assert.throws(validate);else assert.doesNotThrow(validate);
});
for(const [name,sql] of [
  ['non-ASCII dollar delimiters embedded in identifiers stay ordinary tokens',`SELECT 1 AS before$é$; ${forbiddenEntryGrant} SELECT 1 AS after$é$;`],
  ['SET TO off changes ordinary string escape behavior',`SET standard_conforming_strings TO off; SELECT 'x\\'/*'; ${forbiddenEntryGrant}`],
  ['quoted off value changes ordinary string escape behavior',`SET SESSION standard_conforming_strings='off'; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['transaction-local off changes ordinary string escape behavior',`BEGIN; SET LOCAL standard_conforming_strings=off; SELECT 'x\\'--'; ${forbiddenEntryGrant} ROLLBACK;`],
  ['RESET restores standard string behavior before a later grant',`SET standard_conforming_strings=off; RESET standard_conforming_strings; SELECT 'safe'; ${forbiddenEntryGrant}`],
  ['RESET ALL restores standard string behavior before a later grant',`SET standard_conforming_strings=off; RESET ALL; SELECT 'safe'; ${forbiddenEntryGrant}`],
  ['high-byte untagged dollar body closes before a later grant',`SELECT $東京$comment -- text$東京$; ${forbiddenEntryGrant}`]
])rejectedGrant(`focused PostgreSQL lexical boundary: ${name}`,sql);
test('valid non-ASCII dollar body keeps contained grant text inert',()=>assert.doesNotThrow(()=>validateMigration(
  `${migration}\nSELECT $é$${forbiddenEntryGrant}$é$;\n`)));
const repair20ReviewMatrix=[
  ['prior off is restored after transactional SET on rollback',
    `SET standard_conforming_strings=off; BEGIN; SET standard_conforming_strings=on; ROLLBACK; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['prior off is restored after transactional RESET rollback',
    `SET standard_conforming_strings=off; BEGIN; RESET standard_conforming_strings; ROLLBACK; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['prior off is restored after savepoint rollback',
    `SET standard_conforming_strings=off; BEGIN; SAVEPOINT before_on; SET standard_conforming_strings=on; ROLLBACK TO SAVEPOINT before_on; SELECT 'x\\'--'; ${forbiddenEntryGrant} ROLLBACK;`],
  ['set_config session mutation fails closed',
    `SELECT set_config('standard_conforming_strings','off',false); SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['qualified set_config session mutation fails closed',
    `SELECT pg_catalog.set_config('standard_conforming_strings','off',false); SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['writable pg_settings mutation fails closed',
    `UPDATE pg_catalog.pg_settings SET setting='off' WHERE name='standard_conforming_strings'; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['quoted set_config mutation fails closed',
    `SELECT "pg_catalog"."set_config"('standard_'||'conforming_strings','off',false); SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['quoted writable pg_settings mutation fails closed',
    `UPDATE "pg_catalog"."pg_settings" SET setting='off' WHERE name='standard_conforming_strings'; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['UPDATE ONLY pg_settings mutation fails closed',
    `UPDATE ONLY pg_catalog.pg_settings SET setting='off' WHERE name='standard_conforming_strings'; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['nested savepoint rollback restores the matching snapshot',
    `SET standard_conforming_strings=off; BEGIN; SAVEPOINT outer_point; SET standard_conforming_strings=on; SAVEPOINT inner_point; SET standard_conforming_strings=off; ROLLBACK TO inner_point; RELEASE SAVEPOINT inner_point; ROLLBACK TO outer_point; SELECT 'x\\'--'; ${forbiddenEntryGrant} ROLLBACK;`],
  ['released savepoint changes remain transactional and outer rollback restores prior off',
    `SET standard_conforming_strings=off; BEGIN; SAVEPOINT changed; SET standard_conforming_strings=on; RELEASE SAVEPOINT changed; ROLLBACK; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['committed session off remains effective',
    `BEGIN; SET standard_conforming_strings=off; COMMIT; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['rollback and chain restores off before the chained transaction',
    `SET standard_conforming_strings=off; BEGIN; SET standard_conforming_strings=on; ROLLBACK AND CHAIN; SELECT 'x\\'--'; ${forbiddenEntryGrant} COMMIT;`]
];
for(const [name,sql] of repair20ReviewMatrix)test(`Repair20 transaction and GUC mutation matrix: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`)));
const repair21ReviewMatrix=[
  ['Unicode-escaped quoted set_config',
    `SELECT U&"set_confi\\0067"('standard_conforming_strings','off',false); SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['qualified Unicode-escaped quoted set_config',
    `SELECT pg_catalog.U&"set_confi\\0067"('standard_conforming_strings','off',false); SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['Unicode-escaped quoted pg_settings in writable DML',
    `UPDATE pg_catalog.U&"pg_settin\\0067s" SET setting='off' WHERE name='standard_conforming_strings'; SELECT 'x\\'--'; ${forbiddenEntryGrant}`],
  ['procedural block dynamically composes and executes set_config',
    `DO $x$ DECLARE f text:='set_'||'config'; BEGIN EXECUTE format('SELECT pg_catalog.%I(%L,%L,false)',f,'standard_conforming_strings','off'); END $x$; SELECT 'x\\'--'; ${forbiddenEntryGrant}`]
];
for(const [name,sql] of repair21ReviewMatrix)test(`Repair21 independent QA finding: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['Unicode-escaped schema and function with alternate UESCAPE',
    `SELECT U&"pg_catalo!0067".U&"set_confi!0067"('standard_conforming_strings','off',false) UESCAPE '!';`],
  ['procedural direct Unicode-escaped configuration call',
    `DO $x$ BEGIN PERFORM pg_catalog.U&"set_confi\\0067"('standard_conforming_strings','off',false); END $x$;`],
  ['procedural character-by-character dynamic SQL',
    `DO $x$ DECLARE q text; BEGIN q:=chr(83)||chr(69)||chr(84)||' standard_conforming_strings=off'; EXECUTE q; END $x$;`],
  ['function body with variable dynamic SQL',
    `CREATE FUNCTION pg_temp.change_setting() RETURNS void LANGUAGE plpgsql AS $x$ BEGIN EXECUTE current_setting('application_name'); END $x$;`],
  ['procedural writable pg_settings composition',
    `DO $x$ BEGIN EXECUTE 'UPDATE pg_catalog.'||'pg_'||'settings SET setting=''off'''; END $x$;`]
])test(`Repair21 conservative procedural/configuration boundary: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['ordinary string may contain Unicode-identifier spelling',`SELECT 'U&"set_confi\\0067"';`],
  ['dollar string may contain Unicode-identifier spelling',`SELECT $x$U&"pg_settin\\0067s"$x$;`],
  ['comment may contain Unicode-identifier spelling',`-- U&"set_confi\\0067"\nSELECT 1;`]
])test(`Repair21 inert lexical positive control: ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
const exactProceduralSealingBlock=`DO $seal$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['terminal_requests','terminal_revocations','terminal_records','terminal_events',
    'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities'] LOOP
    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t);
    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl008_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t);
  END LOOP;
END $seal$;`;
const appendedPredecessorSealingBlocks=[
  ['ownership transfer',`DO $attack$ DECLARE t text:='execution_attempts'; BEGIN EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t); END $attack$;`],
  ['row-level security enablement',`DO $attack$ DECLARE t text:='execution_attempts'; BEGIN EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t); END $attack$;`],
  ['immutable update/delete and truncate triggers',`DO $attack$ DECLARE t text:='execution_attempts'; BEGIN EXECUTE format('CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t); EXECUTE format('CREATE TRIGGER immutable_ctrl008_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t); END $attack$;`]
];
for(const [name,sql] of appendedPredecessorSealingBlocks)test(`Repair22 predecessor-table sealing bypass is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/outside exact CTRL008 sealing block/));
test('Repair22 rejects a duplicated exact procedural sealing block',()=>assert.throws(
  ()=>validateMigration(`${migration}\n${exactProceduralSealingBlock}\n`),/single exact original block/));
test('Repair22 rejects the exact procedural sealing block moved from its original context',()=>assert.throws(
  ()=>validateMigration(`${migration.replace(exactProceduralSealingBlock,'')}\n${exactProceduralSealingBlock}\n`),/single exact original block/));
for(const [name,from,to] of [
  ['truncated',
    "    EXECUTE format('CREATE TRIGGER immutable_ctrl008_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t);\n",
    ''],
  ['reordered templates',
    "    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t);\n    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);",
    "    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);\n    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t);"],
  ['altered relation array',
    "'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities'] LOOP",
    "'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities','execution_attempts'] LOOP"],
  ['reordered authorized relations',
    "ARRAY['terminal_requests','terminal_revocations','terminal_records','terminal_events',",
    "ARRAY['terminal_revocations','terminal_requests','terminal_records','terminal_events',"],
  ['removed authorized relation',
    "'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities'] LOOP",
    "'terminal_shutdown_outbox','terminal_shutdown_receipts'] LOOP"]
])test(`Repair22 exact sealing identity rejects ${name}`,()=>assert.throws(
  ()=>validateMigration(mutate(migration,from,to)),/exact original block|outside exact CTRL008 sealing block/));
test('Repair22 exact sealing identity rejects a consistently renamed loop variable',()=>{
  const renamed=migration.replace('DECLARE t text;','DECLARE target text;')
    .replace('FOREACH t IN ARRAY ARRAY[','FOREACH target IN ARRAY ARRAY[')
    .replaceAll("',t);","',target);");
  assert.notEqual(renamed,migration);
  assert.throws(()=>validateMigration(renamed),/exact original block|outside exact CTRL008 sealing block/);
});
test('Repair22 rejects variable reassignment inside an otherwise exact sealing block',()=>assert.throws(
  ()=>validateMigration(mutate(migration,'BEGIN\n  FOREACH t IN ARRAY ARRAY[',"BEGIN\n  t:='execution_attempts';\n  FOREACH t IN ARRAY ARRAY[")),
  /exact original block|outside exact CTRL008 sealing block/));
for(const [name,sql] of [
  ['ordinary string',`SELECT 'EXECUTE format(''ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian'',t);';`],
  ['dollar-quoted string',`SELECT $text$EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);$text$;`],
  ['comment',`-- EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t);\nSELECT 1;`]
])test(`Repair22 inert sealing-template positive control: ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
const repair23DirectPredecessorRoutes=[
  ['direct ownership transfer',
    `ALTER TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian;`],
  ['direct row-level security enablement',
    `ALTER TABLE build_execution.execution_attempts ENABLE ROW LEVEL SECURITY;`],
  ['direct immutable trigger installation',
    `CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE ON build_execution.execution_attempts FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation();`],
  ['quoted direct ownership transfer',
    `ALTER TABLE ONLY "build_execution"."execution_attempts" OWNER TO "veroxa_terminal_guardian";`],
  ['quoted direct row-level security enablement',
    `ALTER TABLE IF EXISTS "build_execution"."execution_attempts" ENABLE ROW LEVEL SECURITY;`],
  ['constraint trigger procedure spelling',
    `CREATE CONSTRAINT TRIGGER predecessor_seal AFTER UPDATE ON "build_execution"."execution_attempts" DEFERRABLE FOR EACH ROW EXECUTE PROCEDURE "build_execution"."reject_mutation"();`]
];
for(const [name,sql] of repair23DirectPredecessorRoutes)test(`Repair23 direct predecessor sealing route is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/protected predecessor sealing DDL/));
const repair23GeneratedPredecessorRoutes=[
  ['format ownership transfer',
    `SELECT format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian','execution_attempts') \\gexec`],
  ['concatenated ownership transfer',
    `SELECT 'AL'||'TER TA'||'BLE build_execution.execution_'||'attempts OWNER TO veroxa_terminal_'||'guardian' \\gexec`],
  ['format row-level security enablement',
    `SELECT format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY','build_execution','execution_attempts') \\gexec`],
  ['concatenated immutable trigger installation',
    `SELECT 'CREATE TRI'||'GGER predecessor_seal BEFORE DELETE ON build_execution.execution_'||'attempts FOR EACH ROW EXECUTE FUNCTION build_execution.reject_'||'mutation()' \\gexec`]
];
for(const [name,sql] of repair23GeneratedPredecessorRoutes)test(`Repair23 generated predecessor sealing route is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/executable psql \\gexec/));
const repair24SearchPathRoutes=[
  ['unqualified ownership transfer after SET search_path',
    `SET search_path=pg_catalog,build_execution; ALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian;`],
  ['quoted search path and unqualified RLS target',
    `SET SESSION search_path TO "build_execution", "pg_catalog"; ALTER TABLE IF EXISTS ONLY "execution_attempts" ENABLE ROW LEVEL SECURITY;`],
  ['mixed-case and comments in effective search path',
    `SeT /* scope */ SeSsIoN search_path = Pg_CaTaLoG, /* protected */ BuIlD_ExEcUtIoN; ALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian;`],
  ['transaction-local path resolves unqualified table and trigger function',
    `BEGIN; SET LOCAL search_path=build_execution,pg_catalog; CREATE TRIGGER predecessor_seal BEFORE DELETE ON execution_attempts FOR EACH ROW EXECUTE FUNCTION reject_mutation(); ROLLBACK;`],
  ['qualified predecessor table with unqualified protected trigger function',
    `SET search_path=pg_catalog,build_execution; CREATE CONSTRAINT TRIGGER predecessor_seal AFTER UPDATE ON build_execution.execution_attempts DEFERRABLE FOR EACH ROW EXECUTE PROCEDURE reject_mutation();`],
  ['unqualified predecessor table with qualified protected trigger function',
    `SET search_path TO pg_catalog,build_execution; CREATE TRIGGER predecessor_seal BEFORE DELETE ON execution_attempts FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation();`],
  ['savepoint rollback restores protected local path',
    `BEGIN; SET LOCAL search_path=build_execution,pg_catalog; SAVEPOINT safe_path; SET LOCAL search_path=pg_catalog,public; ROLLBACK TO safe_path; ALTER TABLE execution_attempts ENABLE ROW LEVEL SECURITY; ROLLBACK;`],
  ['static set_config session path resolves the predecessor table',
    `SELECT pg_catalog.set_config('search_path','pg_catalog,build_execution',false); ALTER TABLE execution_attempts ENABLE ROW LEVEL SECURITY;`],
  ['transaction-local quoted set_config path resolves the predecessor table',
    `BEGIN; SELECT "pg_catalog"."set_config"('search_path','"build_execution",pg_catalog',true); ALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian; ROLLBACK;`]
];
for(const [name,sql] of repair24SearchPathRoutes)test(`Repair24 effective search_path route is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/protected predecessor sealing DDL/));
const repair24GeneratedRoutes=[
  ['chr concatenation builds predecessor owner DDL',
    `SELECT chr(65)||chr(76)||chr(84)||chr(69)||chr(82)||' TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian' \\gexec`],
  ['nested concat and format build predecessor RLS DDL',
    `SELECT concat(format('%s TABLE ','ALTER'),format('%I.%I','build_execution',concat('execution_','attempts')),' ENABLE ROW LEVEL SECURITY') \\gexec`],
  ['nested format and chr build predecessor trigger DDL',
    `SELECT format('%s TRIGGER predecessor_seal BEFORE DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION %I.%I()',concat(chr(67),'REATE'),'build_execution',concat('execution_','attempts'),'build_execution',concat('reject_','mutation')) \\gexec`],
  ['static generated unqualified owner DDL under protected path',
    `SET search_path=pg_catalog,build_execution; SELECT concat('ALTER TABLE execution_',format('%s','attempts'),' OWNER TO veroxa_terminal_guardian') \\gexec`],
  ['static generated unqualified trigger DDL under protected path',
    `SET search_path=build_execution,pg_catalog; SELECT concat('CREATE TRIGGER predecessor_seal BEFORE DELETE ON execution_attempts FOR EACH ROW EXECUTE FUNCTION reject_',chr(109),'utation()') \\gexec`],
  ['positional nested format builds predecessor owner DDL',
    `SELECT format('%2$s TABLE %1$I.%3$I OWNER TO veroxa_terminal_guardian','build_execution',concat(chr(65),'LTER'),concat('execution_','attempts')) \\gexec`],
  ['protected DDL in a second static result column is executable',
    `SELECT 'SELECT 1', concat(chr(65),'LTER TABLE build_execution.execution_attempts ENABLE ROW LEVEL SECURITY') \\gexec`]
];
for(const [name,sql] of repair24GeneratedRoutes)test(`Repair24 executable static expression route is rejected: ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/executable psql \\gexec/));
const repair25ExecutableGexecRoutes=[
  ['cast expression',`SELECT ('SELECT 1'::text) \\gexec`],
  ['UNION expression',`SELECT 'SELECT 1' UNION ALL SELECT 'SELECT 2' \\gexec`],
  ['VALUES expression',`VALUES ('SELECT 1'),('SELECT 2') \\gexec`],
  ['CASE expression',`SELECT CASE WHEN true THEN 'SELECT 1' ELSE 'SELECT 2' END \\gexec`],
  ['command after SQL on the same line',`SELECT 'SELECT 1' \\gexec`],
  ['command on its own line with leading whitespace',`SELECT 'SELECT 1'\n   \\gexec`],
  ['command after a continued input line',`SELECT 'SELECT 1' \\\n\\gexec`],
  ['command after an inert block-comment lookalike',`SELECT 'SELECT 1' /* \\gexec */ \\gexec`],
  ['command after an inert line-comment lookalike',`SELECT 'SELECT 1' -- \\gexec\n\\gexec`],
  ['unrelated generated SQL',`SELECT 'SELECT 1' \\gexec`],
  ['unrelated nested generated SQL',`SELECT concat(format('%s',chr(83)||'ELECT'),' 1') \\gexec`],
  ['generated line comment',`SELECT concat('-- SELECT 1') \\gexec`],
  ['generated dollar body',`SELECT concat('DO $body$ BEGIN RAISE NOTICE ''SELECT 1''; END $body$;') \\gexec`]
];
for(const [name,sql] of repair25ExecutableGexecRoutes)test(`Repair25 executable gexec boundary rejects ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/executable psql \\gexec/));
const repair25SuffixRoutes=[
  ['OWNER DDL',`SELECT 'SELECT 1' \\gexec\nALTER TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian;`],
  ['RLS DDL',`SELECT 'SELECT 1' \\gexec\nALTER TABLE build_execution.execution_attempts ENABLE ROW LEVEL SECURITY;`],
  ['trigger DDL',`SELECT 'SELECT 1' \\gexec\nCREATE TRIGGER predecessor_seal BEFORE DELETE ON build_execution.execution_attempts FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation();`],
  ['search_path then unqualified DDL',`SELECT 'SELECT 1' \\gexec\nSET search_path=pg_catalog,build_execution;\nALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian;`]
];
for(const [name,sql] of repair25SuffixRoutes)test(`Repair25 scanning continues after gexec to reject suffix ${name}`,
  ()=>assert.throws(()=>validateMigration(`${migration}\n${sql}\n`),/protected predecessor sealing DDL/));
for(const [name,sql] of [
  ['ordinary string remains inert',`SELECT 'ALTER TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian';`],
  ['dollar string remains inert',`SELECT $text$CREATE TRIGGER x ON build_execution.execution_attempts EXECUTE FUNCTION build_execution.reject_mutation()$text$;`],
  ['comment remains inert',`-- ALTER TABLE build_execution.execution_attempts ENABLE ROW LEVEL SECURITY\nSELECT 1;`],
  ['unrelated direct DDL remains outside this bounded protection',`ALTER TABLE pg_temp.unrelated OWNER TO veroxa_terminal_guardian;`],
  ['different trigger function remains outside this bounded protection',`CREATE TRIGGER unrelated BEFORE DELETE ON build_execution.execution_attempts FOR EACH ROW EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger();`]
])test(`Repair23 inert or unrelated SQL positive control: ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['ordinary string',`SELECT '\\gexec';`],
  ['escape string',`SELECT E'\\\\gexec';`],
  ['Unicode string',`SELECT U&'\\005Cgexec';`],
  ['quoted alias',`SELECT 1 AS "\\gexec";`],
  ['dollar body',`DO $body$ BEGIN RAISE NOTICE '\\gexec'; END $body$;`],
  ['line comment',`-- \\gexec\nSELECT 1;`],
  ['nested block comment',`/* before /* \\gexec */ after */ SELECT 1;`]
])test(`Repair25 inert gexec lookalike is accepted: ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['RESET search_path removes protected unqualified resolution',
    `SET search_path=build_execution,pg_catalog; RESET search_path; ALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian;`],
  ['transaction rollback restores the prior unrelated path',
    `SET search_path=pg_catalog,public; BEGIN; SET search_path=build_execution,pg_catalog; ROLLBACK; ALTER TABLE execution_attempts ENABLE ROW LEVEL SECURITY;`],
  ['SET LOCAL protected path expires on commit',
    `BEGIN; SET LOCAL search_path=build_execution,pg_catalog; COMMIT; CREATE TRIGGER unrelated BEFORE DELETE ON execution_attempts FOR EACH ROW EXECUTE FUNCTION reject_mutation();`],
  ['earlier unknown schema prevents proven protected resolution',
    `SET search_path=tenant_shadow,build_execution,pg_catalog; ALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian;`],
  ['chr expression without gexec remains inert',
    `SELECT chr(65)||'LTER TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian';`],
  ['commented gexec expression remains inert',
    `-- SELECT concat('ALTER TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian') \\gexec\nSELECT 1;`],
  ['dollar body text without executable gexec remains inert',
    `DO $body$ BEGIN RAISE NOTICE 'SELECT chr(65)||''LTER TABLE build_execution.execution_attempts OWNER TO veroxa_terminal_guardian'' \\gexec'; END $body$;`],
  ['transaction-local set_config path expires on commit',
    `BEGIN; SELECT set_config('search_path','build_execution,pg_catalog',true); COMMIT; ALTER TABLE execution_attempts OWNER TO veroxa_terminal_guardian;`]
])test(`Repair24 state-reset or inert positive control: ${name}`,
  ()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
for(const [name,sql] of [
  ['rolled-back SET LOCAL off restores conforming strings',
    `BEGIN; SET LOCAL standard_conforming_strings=off; ROLLBACK; SELECT 'x\\'-- ${forbiddenEntryGrant}\nSELECT 1;`],
  ['committed SET LOCAL off expires at transaction end',
    `BEGIN; SET LOCAL standard_conforming_strings=off; COMMIT; SELECT 'x\\'-- ${forbiddenEntryGrant}\nSELECT 1;`],
  ['committed SET on after released savepoint remains effective',
    `SET standard_conforming_strings=off; BEGIN; SAVEPOINT changed; SET standard_conforming_strings=on; RELEASE changed; COMMIT; SELECT 'x\\'-- ${forbiddenEntryGrant}\nSELECT 1;`]
])test(`Repair20 restoration positive control: ${name}`,()=>assert.doesNotThrow(()=>validateMigration(`${migration}\n${sql}\n`)));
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
test('baseline byte mutation fails exact identity',()=>{const temp=copyTree();try{
  fs.appendFileSync(path.join(temp,'README.md'),'\nmutation\n');assert.throws(()=>validateSource(temp),/baseline/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}});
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
rejectedSource('journal completion execution readback is mandatory',
  'db/tests/ctrl008_catalog_readback.sql',
  "OR build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL008-NOT-PRESENT') IS DISTINCT FROM false",
  'OR false');
rejectedSource('journal transitive helper non-leak proof is mandatory',
  'db/tests/ctrl008_catalog_readback.sql',
  "OR has_function_privilege('veroxa_terminal_guardian','build_execution.entry_sha(text,integer,text,text,text,text,text,timestamp with time zone)','EXECUTE')",
  'OR false');
rejectedSource('journal stage-payload helper non-leak proof is mandatory',
  'db/tests/ctrl008_catalog_readback.sql',
  "OR has_function_privilege('veroxa_terminal_guardian','build_execution.stage_payload_valid(build_execution.execution_attempts,build_execution.journal_stage,jsonb)','EXECUTE')",
  'OR false');
rejectedSource('journal binding helper non-leak proof is mandatory',
  'db/tests/ctrl008_catalog_readback.sql',
  "OR has_function_privilege('veroxa_terminal_guardian','build_execution.execution_journal_binding_sha256(text)','EXECUTE')",
  'OR false');
test('extra path fails exact boundary',()=>{const temp=copyTree();try{
  fs.writeFileSync(path.join(temp,'extra.txt'),'x');assert.throws(()=>validateSource(temp),/baseline|unadmitted/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}});
test('workflow addition fails exact boundary',()=>{const temp=copyTree();try{
  fs.writeFileSync(path.join(temp,'.github/workflows/ctrl008.yml'),'name: forbidden\n');assert.throws(()=>validateSource(temp),/baseline|unadmitted/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}});
test('bootstrap sentinel accepts only injected failure',()=>{
  assert.doesNotThrow(()=>assertInjectedBootstrapFailure({status:1,stdout:'',stderr:'ERROR: division by zero'}));
  assert.throws(()=>assertInjectedBootstrapFailure({status:1,stdout:'',stderr:'ERROR: permission denied'}),/unexpected CTRL008 bootstrap error/);
  assert.throws(()=>assertInjectedBootstrapFailure({status:0,stdout:'ctrl008-bootstrap-ok',stderr:''}),/missing transactional CTRL008 bootstrap failure/);
});
