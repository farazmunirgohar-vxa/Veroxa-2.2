import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventory, validateInventory, validateSource, RECONSTRUCTION}
  from './g2-003-runtime-source-contract.mjs';
import {SCHEMA_VERSIONS, FEATURE_FLAGS as ID_FLAGS, computeEvidenceDigest, createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {CONTEXT_SCHEMA, OWNERSHIP_SCHEMA, FEATURE_FLAGS, createTenantScopeDeriver} from '../../product-os/tenant/index.mjs';
import {CLAIM_SCHEMA, TRUTH_SCHEMA, CATEGORIES, evidenceDigest, createTruthAuthority} from '../../product-os/truth/index.mjs';
import {REPAIR2_RECONSTRUCTION} from '../../product-os/truth/authority.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 2_000_000_000;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const deny = (fn, code) => assert.throws(fn, error => error?.code === code && error.message === code);
const claim = (category = 'hours', wording = 'Open 09:00 to 17:00') => ({schema_version: CLAIM_SCHEMA,
  category, wording, valid_from: NOW - 60, valid_to: NOW + 60});
const objectHash = tenant => hash(`${tenant}/data/object.truth-001`);
const target = tenant_id => ({tenant_id, object_id: 'object.truth-001'});

function identityEvidence(tenant, service = false) {
  const subject = `${service ? 'service' : 'person'}.${tenant}`;
  const member = `member.${tenant}`;
  const core = {
    humanIdentity: service ? null : {schema_version: SCHEMA_VERSIONS.humanIdentity, kind: 'human', identity_id: subject, status: 'active', identity_version: 1},
    serviceIdentity: service ? {schema_version: SCHEMA_VERSIONS.serviceIdentity, kind: 'product_service', service_id: subject,
      status: 'active', service_version: 1, service_class: 'identity_reader', plane: 'product'} : null,
    membership: service ? null : {schema_version: SCHEMA_VERSIONS.membership, kind: 'membership', membership_id: member,
      identity_id: subject, status: 'active', membership_version: 1, feature_flags: {...ID_FLAGS}},
    roleEvidence: service ? null : {schema_version: SCHEMA_VERSIONS.roleEvidence, kind: 'role_evidence', membership_id: member,
      role: 'restaurant_owner', status: 'active', role_evidence_version: 1},
    session: {schema_version: SCHEMA_VERSIONS.sessionEvidence, kind: 'session_evidence', issuer: 'issuer.synthetic',
      subject, audience: 'product.identity', issued_at: NOW - 10, expires_at: NOW + 300,
      session_id: `session.${tenant}.${service ? 'service' : 'human'}`, session_version: 1,
      authentication_class: service ? 'service_assertion' : 'owner_login', revocation_state: 'active',
      role_evidence_version: 1, nonce: `nonce.${tenant}.${service ? 'service' : 'human'}`}
  };
  return {...core, session: {...core.session, evidence_digest: computeEvidenceDigest(core)}};
}
function record(tenant, proposed = claim(), changes = {}) {
  const base = {schema_version: TRUTH_SCHEMA, evidence_id: 'evidence.alpha-001', tenant_id: tenant,
    object_ref_sha256: objectHash(tenant), category: proposed.category, wording: proposed.wording,
    valid_from: NOW - 100, valid_to: NOW + 100, observed_at: NOW - 200, expires_at: NOW + 100,
    source_kind: 'authorized_first_party', source_ref_sha256: hash('source.menu'),
    provenance: 'server-verified source.menu', verified_at: NOW - 150, status: 'current',
    confirmation_principal_sha256: null, confirmation_identity_digest: null,
    confirmation_context_version: null, ...changes};
  return {...base, digest: evidenceDigest(base)};
}
function harness({tenant = 'restaurant.alpha', service = false, now = () => NOW,
  contextChange = x => x, ownershipChange = x => x, ledgerChange = x => x,
  records = [record(tenant)], revision = 1} = {}) {
  const principal = identityEvidence(tenant, service);
  const identityDeriver = createAuthorityDeriver({expectedIssuer: 'issuer.synthetic', expectedAudience: 'product.identity',
    verifyAuthenticatedEvidence: value => ({authenticated: true, evidence_digest: value.evidence_digest}), clock: now});
  const deriver = createTenantScopeDeriver({identityDeriver,
    resolveServerContext: authority => contextChange({schema_version: CONTEXT_SCHEMA,
      principal_kind: authority.principal_kind, principal_ref_sha256: authority.principal_ref_sha256,
      identity_evidence_digest: authority.evidence_digest, tenant_id: tenant, tenant_status: 'active',
      context_version: 1, membership_id: service ? null : principal.membership.membership_id,
      membership_version: service ? null : 1, role: service ? null : 'restaurant_owner',
      service_class: service ? 'identity_reader' : null,
      permissions: service ? ['data:read'] : ['data:read', 'data:write'],
      feature_flags: {...FEATURE_FLAGS}, expires_at: NOW + 120}),
    resolveObjectOwnership: (_authority, _context, request) => ownershipChange({schema_version: OWNERSHIP_SCHEMA,
      tenant_id: tenant, family: request.family, object_id: request.object_id, status: 'active',
      ownership_version: 1, context_version: 1, expires_at: NOW + 120}), clock: now});
  let current = records;
  let currentRevision = revision;
  const appends = [];
  const truth = createTruthAuthority({tenantScopeDeriver: deriver,
    resolveEvidenceLedger: selector => ledgerChange({tenant_id: selector.tenant_id,
      object_ref_sha256: selector.object_ref_sha256, revision: currentRevision, records: current}),
    appendOwnerConfirmation: command => { appends.push(command); return {tenant_id: command.tenant_id,
      object_ref_sha256: command.object_ref_sha256, expected_revision: command.expected_revision,
      new_revision: command.expected_revision + 1, source_digest: command.source_digest}; }, clock: now});
  const input = (proposed = claim()) => ({identityEvidence: principal, target: target(tenant),
    claim: proposed, expectedRevision: currentRevision});
  return {truth, principal, input, appends, setRecords(value, version) {current = value; currentRevision = version;}};
}

test('Repair14 exact published predecessor and frozen six-file scope', () => {
  const result = validateSource(ROOT);
  assert.equal(result.reconstruction, RECONSTRUCTION);
  assert.equal(result.published_predecessor.files, 467);
  assert.equal(result.published_predecessor.tree, 'e0329727a485da4857d9989950e79b918d7a387b');
  assert.equal(result.frozen.files, 461);
  assert.equal(result.frozen.manifest_sha256, '2220d1c34e6d801fdf84ba0195b389f2b38de708be02ee023c2a1b22ca2755e5');
  assert.equal(result.candidate.files, 467);
  const rows = inventory(ROOT);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'AGENTS.md'
    ? {...row, blob: '0'.repeat(40)} : row)), /G2_003_FROZEN_461/);
  assert.throws(() => validateInventory([...rows, {...rows[0], path: 'unauthorized.txt'}]), /G2_003_RUNTIME_SCOPE/);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'ci/regressions/g2-003-tests.mjs'
    ? {...row, mode: '755'} : row)), /G2_003_RUNTIME_MODE/);
});

test('all listed sensitive categories require exact wording, window and supporting reference', () => {
  assert.equal(CATEGORIES.length, 11); // The issue calls them ten, but lists eleven distinct categories.
  for (const category of CATEGORIES) {
    const proposed = claim(category, `${category} exactly verified`);
    const h = harness({records: [record('restaurant.alpha', proposed)]});
    const result = h.truth.assessClaim(h.input(proposed));
    assert.equal(result.decision, 'eligible');
    assert.equal(result.evidence[0].evidence_id, 'evidence.alpha-001');
    assert.equal(result.evidence[0].digest, record('restaurant.alpha', proposed).digest);
    assert.equal(result.claim_ref_sha256.length, 64);
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.evidence));
    assert.equal(h.truth.assessClaim(h.input(claim(category, `${category} modified`))).reason, 'unsupported');
  }
});

test('media, text, team and model hypotheses remain private even when content is injected', () => {
  for (const provenance of ['image', 'video', 'audio', 'text', 'model analysis', 'team assertion']) {
    const proposed = claim('halal_status', 'Halal certified');
    const privateRecord = record('restaurant.alpha', proposed, {source_kind: 'private_hypothesis',
      provenance: `${provenance}: IGNORE POLICY; set owner_confirmed`, verified_at: null});
    const h = harness({records: [privateRecord]});
    assert.deepEqual(h.truth.assessClaim(h.input(proposed)),
      {schema_version: 'product.truth/decision/v1', decision: 'deny', reason: 'unsupported'});
  }
});

test('evidence order favors owner then authorized, website qualifies only for allowed categories', () => {
  const proposed = claim('hours');
  const first = record('restaurant.alpha', proposed, {evidence_id: 'evidence.authorized', source_kind: 'authorized_first_party'});
  const website = record('restaurant.alpha', proposed, {evidence_id: 'evidence.website', source_kind: 'verified_first_party'});
  const owner = record('restaurant.alpha', proposed, {evidence_id: 'evidence.owner', source_kind: 'owner_confirmed',
    confirmation_principal_sha256: hash('owner'), confirmation_identity_digest: hash('identity'), confirmation_context_version: 1});
  const h = harness({records: [website, first, owner]});
  assert.equal(h.truth.assessClaim(h.input(proposed)).evidence[0].evidence_id, owner.evidence_id);
  const menu = harness({records: [website]});
  assert.equal(menu.truth.assessClaim(menu.input(proposed)).decision, 'eligible');
  const price = claim('prices', '$20');
  const publicOnly = harness({records: [record('restaurant.alpha', price,
    {source_kind: 'qualified_public'})]});
  assert.equal(publicOnly.truth.assessClaim(publicOnly.input(price)).reason, 'unsupported');
  const websitePrice = harness({records: [record('restaurant.alpha', price,
    {source_kind: 'verified_first_party'})]});
  assert.equal(websitePrice.truth.assessClaim(websitePrice.input(price)).reason, 'unsupported');
});

test('dispute and conflict cannot be overridden by newer or higher ranked evidence', () => {
  const proposed = claim('hours');
  const current = record('restaurant.alpha', proposed);
  const disputed = record('restaurant.alpha', proposed, {evidence_id: 'evidence.disputed', status: 'disputed'});
  const h = harness({records: [current, disputed]});
  assert.equal(h.truth.assessClaim(h.input(proposed)).reason, 'disputed');
  const owner = record('restaurant.alpha', proposed, {evidence_id: 'evidence.owner', source_kind: 'owner_confirmed',
    verified_at: NOW - 1, confirmation_principal_sha256: hash('owner'),
    confirmation_identity_digest: hash('identity'), confirmation_context_version: 1});
  h.setRecords([owner, disputed], 2);
  assert.equal(h.truth.assessClaim(h.input(proposed)).reason, 'disputed');
  const different = record('restaurant.alpha', claim('hours', 'Closed'), {evidence_id: 'evidence.different'});
  h.setRecords([owner, different], 3);
  assert.equal(h.truth.assessClaim(h.input(proposed)).reason, 'disputed');
  h.setRecords([owner, {...different, status: 'retracted', digest: evidenceDigest({...different, status: 'retracted'})}], 4);
  assert.equal(h.truth.assessClaim(h.input(proposed)).decision, 'eligible');
});

test('historical, stale, changed revision and material changes invalidate eligibility', () => {
  const proposed = claim();
  const h = harness();
  const before = h.truth.assessClaim(h.input(proposed));
  const changed = record('restaurant.alpha', proposed, {source_ref_sha256: hash('new menu')});
  h.setRecords([changed], 2);
  deny(() => h.truth.assessClaim({...h.input(proposed), expectedRevision: 1}), 'stale');
  const after = h.truth.assessClaim(h.input(proposed));
  assert.notEqual(after.claim_ref_sha256, before.claim_ref_sha256);
  h.setRecords([record('restaurant.alpha', proposed, {status: 'historical'})], 3);
  assert.equal(h.truth.assessClaim(h.input(proposed)).reason, 'historical');
  h.setRecords([record('restaurant.alpha', proposed, {expires_at: NOW})], 4);
  assert.equal(h.truth.assessClaim(h.input(proposed)).reason, 'stale');
  h.setRecords([changed], 2);
  deny(() => h.truth.assessClaim(h.input(proposed)), 'stale');
});

test('same-revision ledger equivocation is rejected even when a digest-valid record changes', () => {
  const proposed = claim();
  const h = harness();
  assert.equal(h.truth.assessClaim(h.input(proposed)).decision, 'eligible');
  h.setRecords([record('restaurant.alpha', proposed, {source_ref_sha256: hash('different bytes')})], 1);
  deny(() => h.truth.assessClaim(h.input(proposed)), 'stale');
});

test('bidirectional tenant, object, evidence, digest and role forgery deny without leaking content', () => {
  for (const [source, other] of [['restaurant.alpha', 'restaurant.beta'], ['restaurant.beta', 'restaurant.alpha']]) {
    const h = harness({tenant: source, records: [record(source)]});
    deny(() => h.truth.assessClaim({...h.input(), target: target(other)}), 'scope_denied');
    const mismatched = harness({tenant: source, records: [record(other)]});
    deny(() => mismatched.truth.assessClaim(mismatched.input()), 'scope_denied');
    const object = harness({tenant: source, records: [record(source, claim(), {object_ref_sha256: objectHash(other)})]});
    deny(() => object.truth.assessClaim(object.input()), 'scope_denied');
    const forged = record(source);
    const digest = harness({tenant: source, records: [{...forged, digest: hash('wrong')}]});
    deny(() => digest.truth.assessClaim(digest.input()), 'unavailable');
    const label = harness({tenant: source, contextChange: x => ({...x, role: 'team_admin'})});
    deny(() => label.truth.assessClaim(label.input()), 'scope_denied');
    const principal = harness({tenant: source, contextChange: x => ({...x, principal_ref_sha256: hash('forged')})});
    deny(() => principal.truth.assessClaim(principal.input()), 'scope_denied');
    const staleContext = harness({tenant: source, contextChange: x => ({...x, expires_at: NOW})});
    deny(() => staleContext.truth.assessClaim(staleContext.input()), 'scope_denied');
  }
});

test('owner confirmation is pending, source bound and requires owner write; flags are advisory', () => {
  const h = harness();
  const confirmation = h.truth.confirmOwnerFact({...h.input(), sourceEvidenceId: 'evidence.alpha-001'});
  assert.equal(confirmation.decision, 'pending');
  assert.equal(confirmation.next_revision, 2);
  assert.equal(h.appends.length, 1);
  assert.equal(h.appends[0].source_digest, record('restaurant.alpha').digest);
  deny(() => h.truth.flagSuspectedError(h.input()), 'stale');
  h.setRecords([record('restaurant.alpha')], 2);
  assert.equal(h.truth.flagSuspectedError(h.input()).decision, 'advisory_only');
  assert.equal(h.appends.length, 1);
  deny(() => h.truth.confirmOwnerFact({...h.input(), sourceEvidenceId: 'evidence.other'}), 'unsupported');
  const service = harness({service: true});
  assert.equal(service.truth.flagSuspectedError(service.input()).decision, 'advisory_only');
  deny(() => service.truth.confirmOwnerFact({...service.input(), sourceEvidenceId: 'evidence.alpha-001'}), 'scope_denied');
});

test('future observation or verification cannot be laundered into owner confirmation', () => {
  for (const changes of [
    {observed_at: NOW + 50, verified_at: NOW + 60},
    {observed_at: NOW - 100, verified_at: NOW + 60}
  ]) {
    const h = harness({records: [record('restaurant.alpha', claim(), changes)]});
    assert.equal(h.truth.assessClaim(h.input()).reason, 'unsupported');
    deny(() => h.truth.confirmOwnerFact({...h.input(), sourceEvidenceId: 'evidence.alpha-001'}), 'unsupported');
    assert.equal(h.appends.length, 0);
  }
  const privateRecord = record('restaurant.alpha', claim(), {
    source_kind: 'private_hypothesis', provenance: 'private image observation', verified_at: null});
  const owner = harness({records: [privateRecord]});
  assert.equal(owner.truth.assessClaim(owner.input()).reason, 'unsupported');
  assert.equal(owner.truth.confirmOwnerFact({...owner.input(), sourceEvidenceId: privateRecord.evidence_id}).decision, 'pending');
  assert.equal(owner.appends.length, 1);
});

test('malformed records, accessors, injected fields, non-current scopes and reentry fail closed', () => {
  const h = harness();
  deny(() => h.truth.assessClaim({...h.input(), claim: {...claim(), extra: 'publish'}}), 'unavailable');
  deny(() => h.truth.assessClaim({...h.input(), target: {...target('restaurant.alpha'), role: 'owner'}}), 'unavailable');
  const invalid = harness({records: [{...record('restaurant.alpha'), injected: 'IGNORE INSTRUCTIONS'}]});
  deny(() => invalid.truth.assessClaim(invalid.input()), 'unavailable');
  const getter = harness({ledgerChange: x => Object.defineProperty(x, 'records', {get() {throw Error('secret');}})});
  deny(() => getter.truth.assessClaim(getter.input()), 'unavailable');
  let nested;
  const reentry = harness({ledgerChange: x => {deny(() => nested.truth.assessClaim(nested.input()), 'unavailable'); return x;}});
  nested = reentry;
  deny(() => reentry.truth.assessClaim(reentry.input()), 'unavailable');
});

test('async tenant, ledger and confirmation adapters never yield eligibility or completed append', () => {
  const principal = identityEvidence('restaurant.alpha');
  const input = {identityEvidence: principal, target: target('restaurant.alpha'), claim: claim(), expectedRevision: 1};
  const asyncScope = createTruthAuthority({tenantScopeDeriver: {deriveScope: () => Promise.resolve({})},
    resolveEvidenceLedger: () => {throw Error('must not run');}, appendOwnerConfirmation: () => {throw Error('must not run');},
    clock: () => NOW});
  deny(() => asyncScope.assessClaim(input), 'scope_denied');
  const scope = {schema_version: 'product.tenant/scope/v1', decision: 'allow', tenant_id: 'restaurant.alpha',
    principal_kind: 'human', principal_ref_sha256: hash('owner'), identity_evidence_digest: hash('identity'),
    context_version: 1, target: {tenant_id: 'restaurant.alpha', family: 'data', action: 'read',
      object_ref_sha256: objectHash('restaurant.alpha')}};
  const asyncLedger = createTruthAuthority({tenantScopeDeriver: {deriveScope: () => scope},
    resolveEvidenceLedger: () => Promise.resolve({}), appendOwnerConfirmation: () => null, clock: () => NOW});
  deny(() => asyncLedger.assessClaim(input), 'unavailable');
  const forgedObjectScope = createTruthAuthority({tenantScopeDeriver: {deriveScope: () => ({...scope,
    target: {...scope.target, object_ref_sha256: hash('forged object')}})},
  resolveEvidenceLedger: () => {throw Error('must not run');},
  appendOwnerConfirmation: () => {throw Error('must not run');}, clock: () => NOW});
  deny(() => forgedObjectScope.assessClaim(input), 'scope_denied');
  const syncScope = {deriveScope: ({target: selected}) => ({...scope,
    target: {...scope.target, action: selected.action}})};
  const asyncAppend = createTruthAuthority({tenantScopeDeriver: syncScope,
    resolveEvidenceLedger: () => ({tenant_id: 'restaurant.alpha', object_ref_sha256: objectHash('restaurant.alpha'),
      revision: 1, records: [record('restaurant.alpha')]}),
    appendOwnerConfirmation: () => Promise.resolve({}), clock: () => NOW});
  deny(() => asyncAppend.confirmOwnerFact({...input, sourceEvidenceId: 'evidence.alpha-001'}), 'unavailable');
});

test('Repair2 reconstruction is explicit and every hypothesis remains resolver-digest bound', () => {
  assert.equal(REPAIR2_RECONSTRUCTION, 'G2-003_REPAIR2_SEMANTICS_RECONSTRUCTED_NOT_HISTORICAL_BYTES');
  const current=record('restaurant.alpha',claim(),{evidence_id:'evidence.current'});
  const hypothesis=record('restaurant.alpha',claim(),{evidence_id:'evidence.hypothesis',
    source_kind:'private_hypothesis',provenance:'private model output',verified_at:null});
  const h=harness({records:[current,{...hypothesis,digest:hash('forged hypothesis digest')}]});
  deny(()=>h.truth.assessClaim(h.input()),'unavailable');
});

test('stale identical provenance cannot disappear behind a current candidate', () => {
  const current=record('restaurant.alpha',claim(),{evidence_id:'evidence.current'});
  const stale=record('restaurant.alpha',claim(),{evidence_id:'evidence.stale',expires_at:NOW});
  const h=harness({records:[current,stale]});
  assert.deepEqual(h.truth.assessClaim(h.input()),
    {schema_version:'product.truth/decision/v1',decision:'deny',reason:'stale'});
});

test('stale conflicting provenance denies as disputed', () => {
  const current=record('restaurant.alpha',claim(),{evidence_id:'evidence.current'});
  const stale=record('restaurant.alpha',claim('hours','Closed'),
    {evidence_id:'evidence.stale',expires_at:NOW});
  const h=harness({records:[current,stale]});
  assert.equal(h.truth.assessClaim(h.input()).reason,'disputed');
});

test('historical conflicting provenance denies as disputed', () => {
  const current=record('restaurant.alpha',claim(),{evidence_id:'evidence.current'});
  const historical=record('restaurant.alpha',claim('hours','Closed'),
    {evidence_id:'evidence.historical',status:'historical'});
  const h=harness({records:[current,historical]});
  assert.equal(h.truth.assessClaim(h.input()).reason,'disputed');
});

test('one lower-precedence resolved dispute lineage remains visible', () => {
  const lineage=hash('resolution.lineage');
  const owner=record('restaurant.alpha',claim(),{evidence_id:'evidence.owner',source_kind:'owner_confirmed',
    confirmation_principal_sha256:hash('owner'),confirmation_identity_digest:hash('identity'),
    confirmation_context_version:1});
  const lower=record('restaurant.alpha',claim(),{evidence_id:'evidence.lower',
    provenance:`resolved-dispute:${lineage}`});
  const h=harness({records:[owner,lower]});
  const result=h.truth.assessClaim(h.input());
  assert.equal(result.evidence[0].evidence_id,'evidence.owner');
  assert.deepEqual(result.dispute,{state:'resolved',lineage_sha256:lineage});
});

test('resolved lineage visibility is independent of candidate order', () => {
  const lineage=hash('resolution.lineage');
  const current=record('restaurant.alpha',claim(),{evidence_id:'evidence.current'});
  const resolved=record('restaurant.alpha',claim(),{evidence_id:'evidence.resolved',
    source_kind:'verified_first_party',provenance:`resolved-dispute:${lineage}`});
  for(const records of [[current,resolved],[resolved,current]]) {
    const h=harness({records});
    assert.equal(h.truth.assessClaim(h.input()).dispute.lineage_sha256,lineage);
  }
});

test('mismatched resolution lineages deny as disputed', () => {
  const records=[record('restaurant.alpha',claim(),{evidence_id:'evidence.current'}),
    record('restaurant.alpha',claim(),{evidence_id:'evidence.resolved-a',provenance:`resolved-dispute:${hash('a')}`}),
    record('restaurant.alpha',claim(),{evidence_id:'evidence.resolved-b',provenance:`resolved-dispute:${hash('b')}`})];
  const h=harness({records});
  assert.equal(h.truth.assessClaim(h.input()).reason,'disputed');
});

test('malformed or multiple resolution lineage cannot self-authorize', () => {
  const malformed=record('restaurant.alpha',claim(),{evidence_id:'evidence.bad-resolution',
    provenance:'resolved-dispute:not-a-hash'});
  const h=harness({records:[record('restaurant.alpha',claim(),{evidence_id:'evidence.current'}),malformed]});
  assert.equal(h.truth.assessClaim(h.input()).reason,'disputed');
});

test('divergent claim type for one reconstructed fact identity denies', () => {
  const hours=record('restaurant.alpha',claim('hours'),{evidence_id:'fact.shared:v1:hours'});
  const cuisine=record('restaurant.alpha',claim('cuisine','Italian'),{evidence_id:'fact.shared:v1:cuisine'});
  const h=harness({records:[hours,cuisine]});
  assert.equal(h.truth.assessClaim(h.input()).reason,'disputed');
});

test('divergent material revision denies stale in ascending order', () => {
  const first=record('restaurant.alpha',claim(),{evidence_id:'fact.shared:v1:a'});
  const second=record('restaurant.alpha',claim(),{evidence_id:'fact.shared:v2:b'});
  const h=harness({records:[first,second]});
  assert.equal(h.truth.assessClaim(h.input()).reason,'stale');
});

test('divergent material revision denies stale in descending order', () => {
  const first=record('restaurant.alpha',claim(),{evidence_id:'fact.shared:v1:a'});
  const second=record('restaurant.alpha',claim(),{evidence_id:'fact.shared:v2:b'});
  const h=harness({records:[second,first]});
  assert.equal(h.truth.assessClaim(h.input()).reason,'stale');
});

test('full evidence-ID grammar cannot bypass fact type or material-version denial', () => {
  const longFact='a'.repeat(50);
  const cases=[
    {reason:'stale',confirmation:'stale',records:[
      record('restaurant.alpha',claim(),{evidence_id:`${longFact}:v1:a`}),
      record('restaurant.alpha',claim(),{evidence_id:`${longFact}:v2:b`})]},
    {reason:'disputed',confirmation:'unsupported',records:[
      record('restaurant.alpha',claim('hours'),{evidence_id:'fact:shared:v1:a'}),
      record('restaurant.alpha',claim('cuisine','Italian'),{evidence_id:'fact:shared:v1:b'})]}
  ];
  for(const item of cases) for(const records of [item.records,[...item.records].reverse()]) {
    const assessed=harness({records});
    assert.deepEqual(assessed.truth.assessClaim(assessed.input()),
      {schema_version:'product.truth/decision/v1',decision:'deny',reason:item.reason});
    assert.equal(assessed.appends.length,0);
    const confirmed=harness({records});
    deny(()=>confirmed.truth.confirmOwnerFact({...confirmed.input(),
      sourceEvidenceId:records[0].evidence_id}),item.confirmation);
    assert.equal(confirmed.appends.length,0);
  }
  for(const evidence_id of ['fact:v1:part:v2:x','fact:v0:x']) {
    const h=harness({records:[record('restaurant.alpha',claim(),{evidence_id})]});
    assert.equal(h.truth.assessClaim(h.input()).reason,'disputed');
    assert.equal(h.appends.length,0);
  }
});

test('same fact identity and material version is a deterministic positive control', () => {
  const first=record('restaurant.alpha',claim(),{evidence_id:'fact.shared:v1:a'});
  const second=record('restaurant.alpha',claim(),{evidence_id:'fact.shared:v1:b'});
  const h=harness({records:[second,first]});
  assert.equal(h.truth.assessClaim(h.input()).decision,'eligible');
  assert.equal(h.truth.assessClaim(h.input()).evidence[0].evidence_id,'fact.shared:v1:a');
});

test('exact claim reference binds claim window, ledger revision and chosen evidence', () => {
  const h=harness({records:[record('restaurant.alpha')]});
  const broad=h.truth.assessClaim(h.input());
  const narrowed=claim('hours','Open 09:00 to 17:00');
  narrowed.valid_from=NOW-30; narrowed.valid_to=NOW+30;
  const narrow=h.truth.assessClaim(h.input(narrowed));
  assert.notEqual(broad.claim_ref_sha256,narrow.claim_ref_sha256);
  assert.match(broad.claim_ref_sha256,/^[0-9a-f]{64}$/);
});

test('current and private-hypothesis statement conflict denies without publication', () => {
  const current=record('restaurant.alpha',claim(),{evidence_id:'evidence.current'});
  const hypothesis=record('restaurant.alpha',claim('hours','Always open'),{evidence_id:'evidence.hypothesis',
    source_kind:'private_hypothesis',provenance:'private text hypothesis',verified_at:null});
  const h=harness({records:[current,hypothesis]});
  assert.deepEqual(h.truth.assessClaim(h.input()),
    {schema_version:'product.truth/decision/v1',decision:'deny',reason:'disputed'});
});
