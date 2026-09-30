import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inventory, validateInventory, validateSource, validateSourceRaceTest,
  RECONSTRUCTION, PUBLISHED_PREDECESSOR_TREE, FROZEN_TREE, FROZEN_MANIFEST,
  normalizedGuardDigest} from './g2-003-runtime-source-contract.mjs';
import {validateMigrationSource, validateProofSource,
  validateMigrationSemanticsForMutant, validateProofSemanticsForMutant}
  from '../../scripts/test-g2-003-postgres.mjs';
import {SCHEMA_VERSIONS, FEATURE_FLAGS as ID_FLAGS, computeEvidenceDigest, createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {CONTEXT_SCHEMA, OWNERSHIP_SCHEMA, FEATURE_FLAGS} from '../../product-os/tenant/index.mjs';
import {CLAIM_SCHEMA, TRUTH_SCHEMA, evidenceDigest} from '../../product-os/truth/index.mjs';
import {createPostgresTruthApiGuard} from '../../product-os/truth/api-guard.mjs';
import {LEDGER_QUERY, APPEND_QUERY} from '../../product-os/truth/postgres-resolvers.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const CORE_AUTHORITY='product-os/truth/authority.mjs';
const CORE_TESTS='ci/regressions/g2-003-tests.mjs';
const CONTRACT='ci/regressions/g2-003-runtime-source-contract.mjs';
const TESTS='ci/regressions/g2-003-runtime-source-tests.mjs';
const DIRECT='scripts/test-g2-003-postgres.mjs';
const API='scripts/test-g2-003-api.mjs';
const MIGRATION='supabase/migrations/20260928190000_g2_003_truth_ledger.sql';
const PROOF='supabase/tests/g2_003_truth_ledger.sql';
const NOW=2_000_000_000;
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const deny=async(fn,code)=>assert.rejects(fn,error=>error?.code===code);
const objectHash=tenant=>sha(`${tenant}/data/object.truth`);
const read=(root,name)=>fs.readFileSync(path.join(root,name),'utf8');
const write=(root,name,value)=>fs.writeFileSync(path.join(root,name),value);
const run=(root,name,args=[],env={})=>{
  // The API's already-bound child suite uses the source validator for nested negative probes;
  // a top-level matrix still invokes the real API for every such probe, without recursion.
  const entry=process.env.G2_003_API_CHILD==='1' && name===API
    ? 'scripts/validate-g2-003-runtime.mjs' : name;
  return spawnSync(process.execPath,[entry,...args],
    {cwd:root,encoding:'utf8',env:{...process.env,NODE_OPTIONS:'',...env},timeout:180000});
};
function withCopy(label,fn) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),`g2-003-${label}-`));
  try { fs.cpSync(ROOT,root,{recursive:true,filter:source=>!source.split(path.sep).includes('.git')}); return fn(root); }
  finally { fs.rmSync(root,{recursive:true,force:true}); }
}
const beforeRollback=(source,statement)=>source.replace(/rollback;\s*$/i,`${statement}\nrollback;\n`);
const mustFail=(result,pattern=/G2_003/)=>{
  assert.notEqual(result.status,0,`unexpected success: ${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr+result.stdout,pattern);
};
const claim={schema_version:CLAIM_SCHEMA,category:'hours',wording:'09:00 to 17:00',valid_from:NOW-60,valid_to:NOW+60};
function identityEvidence(tenant) {
  const subject=`person.${tenant}`, member=`member.${tenant}`;
  const core={
    humanIdentity:{schema_version:SCHEMA_VERSIONS.humanIdentity,kind:'human',identity_id:subject,status:'active',identity_version:1},
    serviceIdentity:null,
    membership:{schema_version:SCHEMA_VERSIONS.membership,kind:'membership',membership_id:member,
      identity_id:subject,status:'active',membership_version:1,feature_flags:{...ID_FLAGS}},
    roleEvidence:{schema_version:SCHEMA_VERSIONS.roleEvidence,kind:'role_evidence',membership_id:member,
      role:'restaurant_owner',status:'active',role_evidence_version:1},
    session:{schema_version:SCHEMA_VERSIONS.sessionEvidence,kind:'session_evidence',issuer:'issuer.synthetic',
      subject,audience:'product.identity',issued_at:NOW-10,expires_at:NOW+300,
      session_id:`session.${tenant}`,session_version:1,authentication_class:'owner_login',
      revocation_state:'active',role_evidence_version:1,nonce:`nonce.${tenant}`}
  };
  return {...core,session:{...core.session,evidence_digest:computeEvidenceDigest(core)}};
}
function record(tenant, changes={}) {
  const base={schema_version:TRUTH_SCHEMA,evidence_id:'evidence.menu',tenant_id:tenant,
    object_ref_sha256:objectHash(tenant),category:claim.category,wording:claim.wording,
    valid_from:NOW-100,valid_to:NOW+100,observed_at:NOW-200,expires_at:NOW+100,
    source_kind:'authorized_first_party',source_ref_sha256:sha('verified.menu'),
    provenance:'server-verified menu',verified_at:NOW-150,status:'current',
    confirmation_principal_sha256:null,confirmation_identity_digest:null,
    confirmation_context_version:null,...changes};
  return {...base,digest:evidenceDigest(base)};
}
function sourceEventForRecord(row,revision=2) {
  return {revision,evidence_id:row.evidence_id,kind:'source',record:row,
    source_evidence_id:null,source_digest:null,principal_ref_sha256:null,
    identity_evidence_digest:null,context_version:null,confirmed_at:null,
    claim_valid_from:null,claim_valid_to:null};
}
function sourceEvent(tenant, changes={}) { return sourceEventForRecord(record(tenant,changes)); }
function harness(tenant='restaurant.alpha',opts={}) {
  const principal=identityEvidence(tenant);
  const identityDeriver=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',
    expectedAudience:'product.identity',verifyAuthenticatedEvidence:value=>({authenticated:true,
      evidence_digest:value.evidence_digest}),clock:()=>NOW});
  const calls=[];
  let revision=opts.revision??2, events=opts.events??[sourceEvent(tenant)];
  let finishAppend=opts.appendPromise??null;
  const query=async request=>{
    calls.push(request);
    if(request.name==='g2_002_context_v1') {
      const authority=identityDeriver.deriveAuthority(principal);
      return {rows:[{schema_version:CONTEXT_SCHEMA,principal_kind:'human',
        principal_ref_sha256:authority.principal_ref_sha256,
        identity_evidence_digest:authority.evidence_digest,tenant_id:tenant,tenant_status:'active',
        context_version:'7',membership_id:principal.membership.membership_id,
        membership_version:'1',role:opts.forgedRole??'restaurant_owner',service_class:null,
        permissions:['data:read','data:write'],feature_flags:{...FEATURE_FLAGS},expires_at:String(NOW+120)}]};
    }
    if(request.name==='g2_002_ownership_v1') return {rows:[{schema_version:OWNERSHIP_SCHEMA,
      tenant_id:opts.forgedOwnership??tenant,family:'data',object_id:'object.truth',status:'active',
      ownership_version:'3',context_version:'7',expires_at:String(NOW+120)}]};
    if(request.name==='g2_003_ledger_v1' && opts.rotatedDigest
      && request.values[6] !== opts.rotatedDigest) return {rows:[]};
    if(request.name==='g2_003_ledger_v1') return {rows:[{tenant_id:opts.forgedLedgerTenant??tenant,
      object_ref_sha256:objectHash(tenant),revision:String(revision),events}]};
    if(request.name==='g2_003_confirm_v1') {
      if(finishAppend) return finishAppend;
      if(opts.appendFailure) return {rows:[]};
      return {rows:[{tenant_id:tenant,object_ref_sha256:objectHash(tenant),
        expected_revision:String(revision),new_revision:String(revision+1),
        source_digest:opts.forgedAckDigest??record(tenant).digest}]};
    }
    throw Error('unexpected query');
  };
  const api=createPostgresTruthApiGuard({identityDeriver,query,clock:()=>NOW});
  const input=()=>({identityEvidence:principal,target:{tenant_id:tenant,object_id:'object.truth'},
    claim:{...claim},expectedRevision:revision});
  return {api,calls,input,principal,setEvents(next,version){events=next;revision=version;},
    setAppend(value){finishAppend=value;}};
}

test('Repair14 preserves exact six-file temporal scope and freezes 461 files',()=>{
  const result=validateSource(ROOT);
  assert.equal(result.reconstruction,RECONSTRUCTION);
  assert.equal(result.published_predecessor.tree,PUBLISHED_PREDECESSOR_TREE);
  assert.equal(result.frozen.files,461);
  assert.equal(result.frozen.tree,FROZEN_TREE);
  assert.equal(result.frozen.manifest_sha256,FROZEN_MANIFEST);
  assert.equal(result.candidate.files,467);
  const rows=inventory(ROOT);
  assert.throws(()=>validateInventory([...rows,{...rows[0],path:'unadmitted'}]),/G2_003_RUNTIME_SCOPE/);
  assert.throws(()=>validateInventory(rows.map(r=>r.path==='AGENTS.md'?{...r,blob:'0'.repeat(40)}:r)),/G2_003_FROZEN_461/);
  assert.throws(()=>validateInventory(rows.map(r=>r.path===API?{...r,mode:'755'}:r)),/G2_003_RUNTIME_MODE/);
});

test('real accepted tenant derivation and frozen truth evaluator return bounded evidence',async()=>{
  for(const tenant of ['restaurant.alpha','restaurant.beta']) {
    const h=harness(tenant);
    const result=await h.api.assessClaim(h.input());
    assert.equal(result.decision,'eligible');
    assert.equal(result.evidence[0].digest,record(tenant).digest);
    assert.deepEqual(h.calls.map(x=>x.name),['g2_002_context_v1','g2_002_ownership_v1','g2_003_ledger_v1']);
    assert.equal(h.calls[2].text,LEDGER_QUERY);
    assert.deepEqual(h.calls[2].values.slice(0,3),[tenant,'object.truth',objectHash(tenant)]);
    assert.equal(h.calls[2].values.length,7);
    assert.equal(h.calls.filter(x=>x.name==='g2_003_confirm_v1').length,0);
  }
});

test('pending only after conditional DB acknowledgement, exact binding and single append',async()=>{
  let release;
  const delayed=new Promise(resolve=>{release=resolve;});
  const h=harness('restaurant.alpha',{appendPromise:delayed});
  let settled=false;
  const pending=h.api.confirmOwnerFact({...h.input(),sourceEvidenceId:'evidence.menu'}).then(x=>{settled=true;return x;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(settled,false);
  assert.deepEqual(h.calls.map(x=>x.name),['g2_002_context_v1','g2_002_ownership_v1','g2_003_ledger_v1','g2_003_confirm_v1']);
  assert.equal(h.calls[3].text,APPEND_QUERY);
  assert.equal(h.calls[3].values.length,14);
  assert.equal(h.calls[3].values[7],record('restaurant.alpha').digest);
  release({rows:[{tenant_id:'restaurant.alpha',object_ref_sha256:objectHash('restaurant.alpha'),
    expected_revision:'2',new_revision:'3',source_digest:record('restaurant.alpha').digest}]});
  assert.deepEqual(await pending,{schema_version:'product.truth/confirmation-request/v1',decision:'pending',
    expected_revision:2,next_revision:3});
  h.setAppend(Promise.resolve({rows:[]}));
  await deny(()=>h.api.confirmOwnerFact({...h.input(),sourceEvidenceId:'evidence.menu'}),'stale');
  assert.equal(h.calls.filter(x=>x.name==='g2_003_confirm_v1').length,2);
});

test('both tenant directions, forged role, mismatch and source tampering deny before DB append',async()=>{
  for(const [source,other] of [['restaurant.alpha','restaurant.beta'],['restaurant.beta','restaurant.alpha']]) {
    const h=harness(source);
    await deny(()=>h.api.assessClaim({...h.input(),target:{tenant_id:other,object_id:'object.truth'}}),'scope_denied');
    assert.equal(h.calls.some(x=>x.name==='g2_003_ledger_v1'),false);
    const forged=harness(source,{forgedRole:'team_admin'});
    await deny(()=>forged.api.confirmOwnerFact({...forged.input(),sourceEvidenceId:'evidence.menu'}),'scope_denied');
    assert.equal(forged.calls.some(x=>x.name==='g2_003_confirm_v1'),false);
    const ownership=harness(source,{forgedOwnership:other});
    await deny(()=>ownership.api.assessClaim(ownership.input()),'scope_denied');
    const mismatched=harness(source,{forgedLedgerTenant:other});
    await deny(()=>mismatched.api.assessClaim(mismatched.input()),'unavailable');
    const altered=sourceEvent(source,{source_ref_sha256:sha('tampered')});
    altered.record.digest='f'.repeat(64);
    const bad=harness(source,{events:[altered]});
    await deny(()=>bad.api.assessClaim(bad.input()),'unavailable');
    assert.equal(bad.calls.some(x=>x.name==='g2_003_confirm_v1'),false);
  }
});

test('stale and equivocated ledgers, failed CAS and forged acknowledgements fail closed',async()=>{
  const stale=harness();
  await stale.api.assessClaim(stale.input());
  stale.setEvents([sourceEvent('restaurant.alpha',{source_ref_sha256:sha('changed')})],2);
  await deny(()=>stale.api.assessClaim(stale.input()),'stale');
  stale.setEvents([sourceEvent('restaurant.alpha')],3);
  await deny(()=>stale.api.assessClaim(stale.input()),'unavailable'); // Missing event revision 3.
  const failed=harness('restaurant.alpha',{appendFailure:true});
  await deny(()=>failed.api.confirmOwnerFact({...failed.input(),sourceEvidenceId:'evidence.menu'}),'stale');
  const forged=harness('restaurant.alpha',{forgedAckDigest:sha('wrong')});
  await deny(()=>forged.api.confirmOwnerFact({...forged.input(),sourceEvidenceId:'evidence.menu'}),'unavailable');
  const unsupported=harness();
  await deny(()=>unsupported.api.confirmOwnerFact({...unsupported.input(),sourceEvidenceId:'evidence.other'}),'unsupported');
  assert.equal(unsupported.calls.filter(x=>x.name==='g2_003_confirm_v1').length,0);
});

test('same-context identity digest rotation revokes the old ledger read',async()=>{
  const h=harness('restaurant.alpha',{rotatedDigest:sha('new identity evidence')});
  await deny(()=>h.api.assessClaim(h.input()),'unavailable');
  const read=h.calls.find(x=>x.name==='g2_003_ledger_v1');
  assert.equal(read.values.length,7);
  assert.match(read.values[6],/^[0-9a-f]{64}$/);
  assert.equal(h.calls.some(x=>x.name==='g2_003_confirm_v1'),false);
});

test('owner confirmation events synthesize validated provenance and preserve source history',async()=>{
  const tenant='restaurant.alpha', source=sourceEvent(tenant);
  const owner={revision:3,evidence_id:'confirmation.abc',kind:'owner_confirmation',record:source.record,
    source_evidence_id:source.evidence_id,source_digest:source.record.digest,
    principal_ref_sha256:sha('owner'),identity_evidence_digest:sha('identity'),
    context_version:7,confirmed_at:NOW-1,
    claim_valid_from:claim.valid_from,claim_valid_to:claim.valid_to};
  const h=harness(tenant,{revision:3,events:[source,owner]});
  const decision=await h.api.assessClaim(h.input());
  assert.equal(decision.decision,'eligible');
  assert.equal(decision.evidence[0].source_kind,'owner_confirmed');
  assert.equal(decision.evidence[0].source_ref_sha256,source.record.digest);
  const broader={...h.input(),claim:{...claim,valid_from:NOW-90,valid_to:NOW+90}};
  assert.equal((await h.api.assessClaim(broader)).evidence[0].source_kind,'authorized_first_party');
  const flag=await h.api.flagSuspectedError(h.input());
  assert.equal(flag.decision,'advisory_only');
  assert.equal(h.calls.some(x=>x.name==='g2_003_confirm_v1'),false);
  const disputed=sourceEvent(tenant,{status:'disputed'});
  disputed.revision=4;
  h.setEvents([source,owner,disputed],4);
  const denied=await h.api.assessClaim(h.input());
  assert.deepEqual(denied,{schema_version:'product.truth/decision/v1',decision:'deny',reason:'disputed'});
});

test('PostgreSQL public API denies full-grammar fact conflicts before append query or acknowledgement',async()=>{
  const tenant='restaurant.alpha', longFact='a'.repeat(50);
  const cases=[
    {reason:'stale',confirmation:'stale',records:[
      record(tenant,{evidence_id:`${longFact}:v1:a`}),
      record(tenant,{evidence_id:`${longFact}:v2:b`})]},
    {reason:'disputed',confirmation:'unsupported',records:[
      record(tenant,{evidence_id:'fact:shared:v1:a'}),
      record(tenant,{evidence_id:'fact:shared:v1:b',category:'cuisine',wording:'Italian'})]}
  ];
  for(const item of cases) for(const records of [item.records,[...item.records].reverse()]) {
    const events=records.map((row,index)=>sourceEventForRecord(row,index+2));
    const assessed=harness(tenant,{revision:3,events});
    assert.deepEqual(await assessed.api.assessClaim(assessed.input()),
      {schema_version:'product.truth/decision/v1',decision:'deny',reason:item.reason});
    assert.equal(assessed.calls.filter(call=>call.name==='g2_003_confirm_v1').length,0);
    const confirmed=harness(tenant,{revision:3,events});
    await deny(()=>confirmed.api.confirmOwnerFact({...confirmed.input(),
      sourceEvidenceId:records[0].evidence_id}),item.confirmation);
    assert.equal(confirmed.calls.filter(call=>call.name==='g2_003_confirm_v1').length,0);
  }
});

test('immutable migration and proof oracles admit only the published pristine bytes',()=>{
  const migration=read(ROOT,MIGRATION), proof=read(ROOT,PROOF);
  assert.equal(validateMigrationSource(migration),true);
  assert.equal(validateProofSource(proof),true);
  assert.equal(validateMigrationSemanticsForMutant(migration),true);
  assert.equal(validateProofSemanticsForMutant(proof),true);
  assert.throws(()=>validateMigrationSource(migration.replace(/\n/g,'\r\n')),/IMMUTABLE_ORACLE/);
  assert.throws(()=>validateProofSource(`-- prefix\n${proof}`),/IMMUTABLE_ORACLE/);
});

test('Repair14 rejects the exact published rounding migration and requires the proof3 floor clock',()=>{
  const repaired=read(ROOT,MIGRATION);
  const floorClock='v_now := floor(extract(epoch from statement_timestamp()))::bigint;';
  const roundedClock='v_now := extract(epoch from statement_timestamp())::bigint;';
  assert.equal(repaired.split(floorClock).length,2);
  const published=repaired.replace(floorClock,roundedClock);
  assert.equal(Buffer.byteLength(published),11425);
  assert.equal(sha(published),'93bb1f08e938b12ceb117222e706541be91a2c88f03b415952ef4ab96f1e52d5');
  assert.throws(()=>validateMigrationSemanticsForMutant(published),/MIGRATION_TEMPORAL_FLOOR/);
  assert.equal(validateMigrationSemanticsForMutant(repaired),true);
});

test('migration oracle closes the accumulated DDL ACL role session and execution matrix',()=>{
  const source=read(ROOT,MIGRATION);
  const hazards=[
    'grant select on veroxa_truth.evidence_events to authenticated;',
    'grant execute on all functions in schema veroxa_truth to public;',
    'grant execute on all routines in schema veroxa_truth to unapproved_runtime;',
    'grant authenticated to unapproved_runtime;',
    'create role unapproved_runtime in role authenticated;',
    'alter default privileges grant execute on functions to public;',
    'reassign owned by postgres to authenticated;','drop owned by postgres;',
    'set role authenticated;','reset role;','set session authorization public;',
    'alter schema veroxa_truth owner to authenticated;','drop schema veroxa_truth cascade;',
    'alter table veroxa_truth.evidence_events set schema public;',
    'alter table veroxa_truth.evidence_events rename to exposed_events;',
    'alter table veroxa_truth.evidence_events no force row level security;',
    'truncate veroxa_truth.evidence_events;','create policy leak on veroxa_truth.evidence_events using (true);',
    'create rule leak as on select to veroxa_truth.evidence_events do instead nothing;',
    'create trigger leak before insert on veroxa_truth.evidence_events execute function public.leak();',
    'create view public.leak as select * from veroxa_truth.evidence_events;',
    'create function public.leak() returns setof veroxa_truth.evidence_events language sql security definer as $$ select * from veroxa_truth.evidence_events $$;',
    'create publication leak for all tables;','create subscription leak connection \'x\' publication leak;',
    'create extension dblink;','create foreign data wrapper leak;','create server leak foreign data wrapper leak;',
    'create user mapping for public server leak;','call public.leak();','create event trigger leak on ddl_command_end execute function public.leak();'
  ];
  for(const hazard of hazards) assert.throws(()=>validateMigrationSource(`${source}\n${hazard}\n`),/IMMUTABLE_ORACLE/,hazard);
});

test('fresh validators reject publication and reordered-RLS migration mutations',()=>{
  for(const [label,mutate] of [
    ['publication',source=>`${source}\ncreate publication leak for all tables;\n`],
    ['reorder',source=>source.replace(
      'alter table veroxa_truth.ledger_head enable row level security;\nalter table veroxa_truth.ledger_head force row level security;',
      'alter table veroxa_truth.ledger_head force row level security;\nalter table veroxa_truth.ledger_head enable row level security;')]]) {
    withCopy(label,root=>{
      write(root,MIGRATION,mutate(read(root,MIGRATION)));
      mustFail(run(root,'scripts/validate-g2-003-runtime.mjs'),/MIGRATION_IMMUTABLE_ORACLE/);
      mustFail(run(root,DIRECT),/MIGRATION_IMMUTABLE_ORACLE|ENTRY_(SIZE|DIGEST)/);
    });
  }
});

test('proof oracle rejects all eight independently recorded executable insertions',()=>{
  const proof=read(ROOT,PROOF);
  const hazards=[
    'copy veroxa_truth.evidence_events to stdout;',
    'create view public.leak as select * from veroxa_truth.evidence_events;',
    'grant select on veroxa_truth.evidence_events to public;',
    'create role leak login;',
    'set session authorization public;',
    'create policy leak on veroxa_truth.evidence_events using (true);',
    'create trigger leak before insert on veroxa_truth.evidence_events execute function public.leak();',
    'create function public.leak() returns setof veroxa_truth.evidence_events language sql security definer set search_path=pg_catalog,veroxa_truth as $$ select * from veroxa_truth.evidence_events $$;'
  ];
  for(const hazard of hazards) assert.throws(()=>validateProofSource(beforeRollback(proof,hazard)),/PROOF_IMMUTABLE_ORACLE/,hazard);
});

test('all eight proof mutants fail fresh validator direct and API entry processes',()=>{
  const hazards=[
    'copy veroxa_truth.evidence_events to stdout;',
    'create view public.leak as select * from veroxa_truth.evidence_events;',
    'grant select on veroxa_truth.evidence_events to public;',
    'create role leak login;','set session authorization public;',
    'create policy leak on veroxa_truth.evidence_events using (true);',
    'create trigger leak before insert on veroxa_truth.evidence_events execute function public.leak();',
    'create function public.leak() returns setof veroxa_truth.evidence_events language sql security definer as $$ select * from veroxa_truth.evidence_events $$;'
  ];
  hazards.forEach((hazard,index)=>withCopy(`proof-${index}`,root=>{
    write(root,PROOF,beforeRollback(read(root,PROOF),hazard));
    mustFail(run(root,'scripts/validate-g2-003-runtime.mjs'),/PROOF_IMMUTABLE_ORACLE/);
    mustFail(run(root,DIRECT),/PROOF_IMMUTABLE_ORACLE|ENTRY_(SIZE|DIGEST)/);
    mustFail(run(root,API),/PROOF_IMMUTABLE_ORACLE|not ok|G2_003/);
  }));
});

test('frozen-file byte drift and symlink drift fail closed',()=>{
  withCopy('frozen-drift',root=>{
    fs.appendFileSync(path.join(root,'AGENTS.md'),'\n');
    assert.throws(()=>validateSource(root),/FROZEN_461/);
    mustFail(run(root,DIRECT),/FROZEN_461/);
    mustFail(run(root,API),/FROZEN_461/);
  });
  withCopy('frozen-link',root=>{
    const target=path.join(os.tmpdir(),`g2-frozen-${process.pid}-${Date.now()}`);
    fs.writeFileSync(target,read(root,'AGENTS.md'));
    try {
      fs.unlinkSync(path.join(root,'AGENTS.md')); fs.symlinkSync(target,path.join(root,'AGENTS.md'));
      assert.throws(()=>validateSource(root),/SYMLINK|PATH/);
    } finally { fs.rmSync(target,{force:true}); }
  });
});

test('source contract exact-binds reconstructed core and all guards without exported oracle literals or cache bypass',async()=>{
  const contractModule=await import('./g2-003-runtime-source-contract.mjs');
  const directModule=await import('../../scripts/test-g2-003-postgres.mjs');
  assert.deepEqual(Object.keys(contractModule).filter(name=>/BINDING|MIGRATION|PROOF/.test(name)),[]);
  assert.deepEqual(Object.keys(directModule).filter(name=>/BINDING|MIGRATION|PROOF/.test(name)),[]);
  for(const name of [CORE_AUTHORITY,CORE_TESTS,TESTS,DIRECT,API]) withCopy(`bind-${path.basename(name)}`,root=>{
    fs.appendFileSync(path.join(root,name),'\n// drift\n');
    assert.throws(()=>validateSource(root),/BINDING|FROZEN_461/); // Frozen authority is rejected before bundle binding.
    mustFail(run(root,'scripts/validate-g2-003-runtime.mjs'),/BINDING|FROZEN_461/);
  });
});

test('direct entry independently binds reconstructed core, source tests, API and normalized source contract',()=>{
  for(const name of [CORE_AUTHORITY,CORE_TESTS,TESTS,API,CONTRACT]) withCopy(`direct-bind-${path.basename(name)}`,root=>{
    fs.appendFileSync(path.join(root,name),'\n// drift\n');
    mustFail(run(root,DIRECT),/ENTRY_(SIZE|DIGEST)|CORE_(AUTHORITY|TEST)_BINDING|FROZEN_461/);
  });
});

test('API rejects an exact-name 27-test no-op semantic forgery before spawn',()=>{
  withCopy('noop-forgery',root=>{
    const names=[...Array(27)].map((_,i)=>`recorded substantive test ${i+1}`);
    write(root,TESTS,`import test from 'node:test';\n${names.map(name=>`test(${JSON.stringify(name)},()=>{});\n`).join('')}`);
    mustFail(run(root,API),/SOURCE_TEST_BINDING|API_BINDING/);
  });
});

test('source validation rejects an inert API wrapper',()=>{
  withCopy('inert-api',root=>{
    write(root,API,'process.exit(0);\n');
    mustFail(run(root,'scripts/validate-g2-003-runtime.mjs'),/API_BINDING/);
  });
});

test('source validation rejects an inert direct guard and API observes the drift',()=>{
  withCopy('inert-direct',root=>{
    write(root,DIRECT,'process.exit(0);\n');
    mustFail(run(root,'scripts/validate-g2-003-runtime.mjs'),/DIRECT_BINDING/);
    mustFail(run(root,API),/not ok|DIRECT_BINDING|G2_003/);
  });
});

test('direct guard cannot be invoked through a symlink',()=>{
  const link=path.join(os.tmpdir(),`g2-direct-link-${process.pid}-${Date.now()}.mjs`);
  fs.symlinkSync(path.join(ROOT,DIRECT),link);
  try { mustFail(spawnSync(process.execPath,[link],{cwd:ROOT,encoding:'utf8'}),/DIRECT_SYMLINK/); }
  finally { fs.rmSync(link,{force:true}); }
});

test('API wrapper cannot be invoked through a symlink',()=>{
  const link=path.join(os.tmpdir(),`g2-api-link-${process.pid}-${Date.now()}.mjs`);
  fs.symlinkSync(path.join(ROOT,API),link);
  try { mustFail(spawnSync(process.execPath,[link],{cwd:ROOT,encoding:'utf8'}),/API_SYMLINK/); }
  finally { fs.rmSync(link,{force:true}); }
});

test('migration and proof paths reject symlink substitution',()=>{
  for(const name of [MIGRATION,PROOF]) withCopy(`sql-link-${path.basename(name)}`,root=>{
    const target=path.join(os.tmpdir(),`g2-sql-${process.pid}-${Date.now()}`);
    fs.writeFileSync(target,fs.readFileSync(path.join(root,name)));
    try {
      fs.unlinkSync(path.join(root,name)); fs.symlinkSync(target,path.join(root,name));
      mustFail(run(root,'scripts/validate-g2-003-runtime.mjs'),/SYMLINK|PATH/);
      mustFail(run(root,DIRECT),/ENTRY_PATH/);
    } finally { fs.rmSync(target,{force:true}); }
  });
});

test('normalized contract logic drift is rejected by both public entries',()=>{
  withCopy('contract-drift',root=>{
    fs.appendFileSync(path.join(root,CONTRACT),'\n// executable-contract-drift\n');
    mustFail(run(root,DIRECT),/ENTRY_DIGEST/);
    mustFail(run(root,API),/CONTRACT_NORMALIZED_DIGEST|API_BINDING/);
    assert.notEqual(normalizedGuardDigest(read(root,CONTRACT)),normalizedGuardDigest(read(ROOT,CONTRACT)));
  });
});

test('deterministic inventory-to-success content swap is denied',()=>{
  withCopy('content-race',root=>{
    assert.throws(()=>validateSourceRaceTest(root,()=>{
      fs.appendFileSync(path.join(root,TESTS),'\n// deterministic swap\n');
    }),/FINAL_INVENTORY_RACE|FINAL_PATH_RACE/);
  });
});

test('deterministic same-byte rename swap is denied by held descriptor identity',()=>{
  withCopy('rename-race',root=>{
    const replacement=path.join(path.dirname(root),`replacement-${path.basename(root)}.mjs`);
    fs.writeFileSync(replacement,fs.readFileSync(path.join(root,TESTS)),{mode:0o644});
    try {
      assert.throws(()=>validateSourceRaceTest(root,()=>fs.renameSync(replacement,path.join(root,TESTS))),
        /FINAL_PATH_RACE/);
    } finally { fs.rmSync(replacement,{force:true}); }
  });
});

test('direct source-only entry emits exact JSON and rejects ambient database identity',()=>{
  const clean=run(ROOT,DIRECT);
  assert.equal(clean.status,0,clean.stderr);
  assert.equal(clean.stdout,'{"source_only":true,"sql_test_ready":true,"postgres_executed":false}\n');
  const ambient=run(ROOT,DIRECT,[],{PGHOST:'forbidden'});
  mustFail(ambient,/SOURCE_ONLY_SERVER_IDENTITY_REQUIRED/);
});

test('API entry executes exactly 28 substantive bound tests with no skip or recursion',()=>{
  if(process.env.G2_003_API_CHILD==='1') {
    assert.equal(validateSource(ROOT).candidate.files,467);
    return;
  }
  const result=run(ROOT,API);
  assert.equal(result.status,0,result.stderr+result.stdout);
  assert.match(result.stdout,/^# tests 28$/m);
  assert.match(result.stdout,/^# pass 28$/m);
  assert.match(result.stdout,/^# fail 0$/m);
  assert.match(result.stdout,/^# skipped 0$/m);
});
