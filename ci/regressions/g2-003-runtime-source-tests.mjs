import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventory, validateInventory, validateSource} from './g2-003-runtime-source-contract.mjs';
import {SCHEMA_VERSIONS, FEATURE_FLAGS as ID_FLAGS, computeEvidenceDigest, createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {CONTEXT_SCHEMA, OWNERSHIP_SCHEMA, FEATURE_FLAGS} from '../../product-os/tenant/index.mjs';
import {CLAIM_SCHEMA, TRUTH_SCHEMA, evidenceDigest} from '../../product-os/truth/index.mjs';
import {createPostgresTruthApiGuard} from '../../product-os/truth/api-guard.mjs';
import {LEDGER_QUERY, APPEND_QUERY} from '../../product-os/truth/postgres-resolvers.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const NOW=2_000_000_000;
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const deny=async(fn,code)=>assert.rejects(fn,error=>error?.code===code);
const objectHash=tenant=>sha(`${tenant}/data/object.truth`);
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
function sourceEvent(tenant, changes={}) {
  return {revision:2,evidence_id:'evidence.menu',kind:'source',record:record(tenant,changes),
    source_evidence_id:null,source_digest:null,principal_ref_sha256:null,
    identity_evidence_digest:null,context_version:null,confirmed_at:null,
    claim_valid_from:null,claim_valid_to:null};
}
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

test('exact frozen predecessor and ten mode-0644 additions',()=>{
  const result=validateSource(ROOT);
  assert.equal(result.predecessor.files,457);
  assert.equal(result.predecessor.tree,'f958367c48b1b5e509ff395b05c7f6db1ed03923');
  assert.equal(result.predecessor.manifest_sha256,'5d7b0c658b967167ed77f1645903cb8492fe09d13db8a01f7eb19ea7328f1938');
  assert.equal(result.candidate.files,467);
  const rows=inventory(ROOT);
  assert.throws(()=>validateInventory([...rows,{...rows[0],path:'unadmitted'}]),/G2_003_RUNTIME_SCOPE/);
  assert.throws(()=>validateInventory(rows.map(r=>r.path==='AGENTS.md'?{...r,blob:'0'.repeat(40)}:r)),/G2_003_RUNTIME_PREDECESSOR/);
  assert.throws(()=>validateInventory(rows.map(r=>r.path==='product-os/truth/api-guard.mjs'?{...r,mode:'755'}:r)),/G2_003_RUNTIME_MODE/);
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
