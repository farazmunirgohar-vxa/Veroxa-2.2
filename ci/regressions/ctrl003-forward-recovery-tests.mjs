import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateMigration,validateBootstrap,validateRunner,validateSource} from './ctrl003-forward-recovery-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const sql=read('db/migrations/005a_build_control_forward_coordinator_recovery.sql');
const bootstrap=read('db/bootstrap/bootstrap_ctrl003_forward_recovery.psql');
test('exact candidate preserves accepted baseline',()=>assert.ok(validateSource(root)));
test('migration surface is valid',()=>assert.equal(validateMigration(sql),true));
test('bootstrap is transactional and checksum-bound',()=>assert.equal(validateBootstrap(bootstrap),true));
test('rejects schema-incompatible migration ledger id',()=>assert.throws(()=>validateBootstrap(
  bootstrap.replaceAll('005_build_control_forward_coordinator_recovery','005a_build_control_forward_coordinator_recovery'))));
test('rejects a different schema-compatible migration ledger id',()=>assert.throws(()=>validateBootstrap(
  bootstrap.replaceAll('005_build_control_forward_coordinator_recovery','006_build_control_forward_coordinator_recovery'))));
test('runner is loopback-only and explicit',()=>assert.equal(validateRunner(read('scripts/test-ctrl003-forward-recovery-postgres.mjs')),true));

const mutations=[
  ['caller actor',s=>s.replace("who:=build_action.principal('actor');","who:=p->>'actor_principal_id';")],
  ['caller issuer',s=>s.replace("who := build_action.principal('issuer');","who := p->>'issuer_principal_id';")],
  ['direct principal table read',s=>s+'\nSELECT 1 FROM build_action.principals;'],
  ['unbound successor actor',s=>s.replace('revision.successor_principal_id<>who','false')],
  ['paid capacity',s=>s.replace('additional_spend_usd_micros = 0','additional_spend_usd_micros >= 0')],
  ['nonzero checkpoint',s=>s.replaceAll('old_head.remaining_budget IS DISTINCT FROM 0','old_head.remaining_budget < 0')],
  ['remove revocation',s=>s.replace("THEN RAISE EXCEPTION 'old authority must remain revoked'", "AND false THEN RAISE EXCEPTION 'old authority must remain revoked'")],
  ['bypass canonical admission',s=>s.replaceAll('build_control.coordinator_assert_admission(','build_control.coordinator_assert_admission_removed(')],
  ['remove early capacity replay',s=>s.replace('SELECT * INTO prior FROM build_control.coordinator_capacity_revisions','SELECT * INTO missing_prior FROM build_control.coordinator_capacity_revisions')],
  ['remove capacity isolation guard',s=>s.replace("IF current_setting('transaction_isolation')<>'read committed' THEN","IF false THEN")],
  ['inclusive admission expiry',s=>s.replace('database_now:=clock_timestamp();','database_now:=clock_timestamp();\nIF clock_timestamp() NOT BETWEEN admission.valid_from AND admission.expires_at THEN NULL; END IF;')],
  ['changed locks',s=>s.replaceAll('admission.lock_set_sha256<>old_lease.lock_set_sha256','false').replaceAll('old_lease.lock_set_sha256<>revision.lock_set_sha256','false')],
  ['skip generation',s=>s.replace('expected_generation<>old_lease.runtime_generation+1','false')],
  ['parallel resume override',s=>s+'\nCREATE OR REPLACE FUNCTION build_control.resume_coordinator() RETURNS void LANGUAGE sql AS $$ SELECT $$;'],
  ['history update',s=>s+'\nUPDATE build_control.coordinator_authority_revocations SET reason_sha256=repeat(\'0\',64);'],
  ['unsafe search path',s=>s.replace('SET search_path = pg_catalog, build_control, build_action','SET search_path = public')],
  ['transaction commit',s=>s+'\nCOMMIT;'],
  ['always true',s=>s.replace('revision.capacity_units<=0','revision.capacity_units<=0 OR true')],
  ['customer path',s=>s+'\nSELECT customer_data;\n'],
  ['provider path',s=>s+"\nSELECT 'provider action';\n"],
  ['credential path',s=>s+"\nSELECT 'credential change';\n"],
  ['second successor',s=>s.replace("THEN RAISE EXCEPTION 'paused lease already has a forward successor'", "AND false THEN RAISE EXCEPTION 'paused lease already has a forward successor'")],
  ['untrusted resource',s=>s.replace("revision.resource_class<>'INCLUDED_ZERO_COST'","false")],
  ['nonzero spend runtime',s=>s.replace('revision.additional_spend_usd_micros<>0','false')],
  ['remove RLS',s=>s.replaceAll('ENABLE ROW LEVEL SECURITY','ENABLE ROW_SECURITY')],
  ['force guardian RLS',s=>s.replace('ALTER TABLE build_control.coordinator_capacity_revisions ENABLE ROW LEVEL SECURITY;',
    'ALTER TABLE build_control.coordinator_capacity_revisions ENABLE ROW LEVEL SECURITY;\nALTER TABLE build_control.coordinator_capacity_revisions FORCE ROW LEVEL SECURITY;')],
  ['remove schema usage',s=>s.replace('GRANT USAGE ON SCHEMA build_control TO veroxa_action_issuer,veroxa_action_actor;','')],
  ['remove guardian action schema usage',s=>s.replace('GRANT USAGE ON SCHEMA build_action TO veroxa_coordinator_guardian;','')],
  ['remove guardian execution schema usage',s=>s.replace('GRANT USAGE ON SCHEMA build_execution TO veroxa_coordinator_guardian;','')],
  ['trust request hash',s=>s.replace("IF p->>'request_sha256'<>expected_request_sha","IF p->>'request_sha256'=expected_request_sha")],
  ['omit lease replay binding',s=>s.replace("OR prior.lease_seconds<>(p->>'lease_seconds')::integer",'')],
  ['wrong lease acquisition namespace',s=>s.replace("lease_acquisition_key:='coord-acquire:forward:'||expected_request_sha","lease_acquisition_key:='coord-forward-recover:'||expected_request_sha")],
  ['unsafe request digest concatenation precedence',s=>s.replace("'forward:'||(p->>'request_sha256')","'forward:'||p->>'request_sha256'")],
  ['unbound lease acquisition key',s=>s.replace("OR prior.lease_acquisition_key<>lease_acquisition_key",'')],
  ['insert forward key into inherited lease',s=>s.replace("revision.lock_set_sha256,lease_acquisition_key,p->>'request_sha256','resume'","revision.lock_set_sha256,p->>'idempotency_key',p->>'request_sha256','resume'")],
  ['round capacity',s=>s.replace("OR p->>'capacity_units' !~ '^[1-9][0-9]*$'",'')],
  ['round generation',s=>s.replace("OR p->>'new_runtime_generation' !~ '^[1-9][0-9]*$'",'')],
  ['round lease duration',s=>s.replace("OR p->>'lease_seconds' !~ '^[1-9][0-9]*$'",'')],
  ['remove mutation trigger',s=>s.replaceAll('reject_mutation()','reject_mutation_removed()')]
];
for(const [name,mutate] of mutations)test('rejects '+name,()=>assert.throws(()=>validateMigration(mutate(sql))));
