import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventory, validateInventory, validateSource, ADMITTED} from './g2-004-source-contract.mjs';
import {SCHEMA_VERSIONS, FEATURE_FLAGS as ID_FLAGS, computeEvidenceDigest, createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {CONTEXT_SCHEMA, OWNERSHIP_SCHEMA, FEATURE_FLAGS, createTenantScopeDeriver} from '../../product-os/tenant/index.mjs';
import {RIGHTS_EVIDENCE_SCHEMA, RIGHTS_LEDGER_SCHEMA, GRANTOR_AUTHORITY_SCHEMA,
  USE_REQUEST_SCHEMA, DENIAL_CODES,
  grantDigest, createRightsAuthority} from '../../product-os/rights/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 2_000_000_000;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const deny = (fn, code) => assert.throws(fn, error => error?.code === code && error.message === code);
const objectId = 'asset.rights-001';
const assetRef = tenant => hash(`${tenant}/data/${objectId}`);
const componentRef = (tenant, kind) => hash(`${tenant}/component/${kind}`);
const target = tenant_id => ({tenant_id, object_id: objectId});

function identityEvidence(tenant, {service = false, role = 'restaurant_owner'} = {}) {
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
  const result = {...core, session: {...core.session, evidence_digest: computeEvidenceDigest(core)}};
  if (!service && role !== 'restaurant_owner') result.roleEvidence = {...result.roleEvidence, role};
  return result;
}

function use(tenant, changes = {}) {
  return {schema_version: USE_REQUEST_SCHEMA, tenant_id: tenant, asset_ref_sha256: assetRef(tenant),
    purpose: 'organic_social', platform: 'instagram', audience: 'public', territory: 'us',
    use_at: NOW, paid: false, modifications: ['crop_resize'], attribution_text: null,
    endorsement: false, resale: false, sensitive_inference: false, sublicense: false,
    components: [], ...changes};
}
function grant(tenant, changes = {}) {
  const base = {schema_version: RIGHTS_EVIDENCE_SCHEMA, rights_id: 'rights.asset-001', tenant_id: tenant,
    asset_ref_sha256: assetRef(tenant), subject_ref_sha256: assetRef(tenant), subject_kind: 'asset',
    evidence_digest: hash('evidence.owner-001'), source_ref_sha256: hash('source.owner-001'),
    grantor_kind: 'restaurant_owner', grantor_principal_sha256: hash(`owner.${tenant}`),
    grantor_identity_digest: hash(`identity.${tenant}`), grantor_authority_version: 1,
    provenance_kind: 'owner_created', authority_basis: 'creator_or_owner', purposes: ['organic_social'],
    platforms: ['instagram'], audiences: ['public'], territories: ['us'], paid_context: 'organic_only',
    modifications: ['crop_resize'], attribution_text: null, restrictions: ['no_resale'],
    valid_from: NOW - 100, valid_to: NOW + 100, recorded_at: NOW - 200,
    status: 'active', supersedes_rights_id: null, ...changes};
  return {...base, digest: grantDigest(base)};
}
const redigest = (record, changes) => {
  const {digest: _discard, ...body} = {...record, ...changes};
  return {...body, digest: grantDigest(body)};
};
function componentGrant(tenant, kind, changes = {}) {
  return grant(tenant, {rights_id: `rights.${kind}-001`, subject_ref_sha256: componentRef(tenant, kind),
    subject_kind: kind, evidence_digest: hash(`evidence.${kind}`), source_ref_sha256: hash(`source.${kind}`), ...changes});
}
function grantorAuthority(record, changes = {}) {
  return {schema_version: GRANTOR_AUTHORITY_SCHEMA, tenant_id: record.tenant_id,
    subject_ref_sha256: record.subject_ref_sha256, grantor_kind: record.grantor_kind,
    grantor_principal_sha256: record.grantor_principal_sha256,
    grantor_identity_digest: record.grantor_identity_digest,
    authority_version: record.grantor_authority_version, status: 'active', ...changes};
}

function harness({tenant = 'restaurant.alpha', contextTenant = tenant, ledgerTenant = tenant,
  grants = [grant(tenant)], revision = 1, service = false, role = 'restaurant_owner',
  grantorAuthorities = grants.map(grantorAuthority), authorityChange = value => value,
  contextChange = value => value, ownershipChange = value => value, ledgerChange = value => value} = {}) {
  const principal = identityEvidence(tenant, {service, role});
  const identityDeriver = createAuthorityDeriver({expectedIssuer: 'issuer.synthetic', expectedAudience: 'product.identity',
    verifyAuthenticatedEvidence: value => ({authenticated: true, evidence_digest: value.evidence_digest}), clock: () => NOW});
  const tenantScopeDeriver = createTenantScopeDeriver({identityDeriver,
    resolveServerContext: authority => contextChange({schema_version: CONTEXT_SCHEMA,
      principal_kind: authority.principal_kind, principal_ref_sha256: authority.principal_ref_sha256,
      identity_evidence_digest: authority.evidence_digest, tenant_id: contextTenant, tenant_status: 'active',
      context_version: 1, membership_id: service ? null : principal.membership.membership_id,
      membership_version: service ? null : 1, role: service ? null : 'restaurant_owner',
      service_class: service ? 'identity_reader' : null, permissions: ['data:read'],
      feature_flags: {...FEATURE_FLAGS}, expires_at: NOW + 120}),
    resolveObjectOwnership: (_authority, _context, request) => ownershipChange({schema_version: OWNERSHIP_SCHEMA,
      tenant_id: contextTenant, family: request.family, object_id: request.object_id, status: 'active',
      ownership_version: 1, context_version: 1, expires_at: NOW + 120}), clock: () => NOW});
  let current = grants;
  let currentRevision = revision;
  const rights = createRightsAuthority({tenantScopeDeriver,
    resolveRightsLedger: selector => ledgerChange({schema_version: RIGHTS_LEDGER_SCHEMA,
      tenant_id: ledgerTenant, asset_ref_sha256: selector.asset_ref_sha256,
      revision: currentRevision, grants: current}),
    resolveGrantorAuthority: selector => authorityChange(grantorAuthorities.find(authority =>
      authority.tenant_id === selector.tenant_id
      && authority.subject_ref_sha256 === selector.subject_ref_sha256
      && authority.grantor_kind === selector.grantor_kind
      && authority.grantor_principal_sha256 === selector.grantor_principal_sha256))});
  const input = (proposed = use(tenant)) => ({identityEvidence: principal, target: target(tenant),
    use: proposed, expectedRevision: currentRevision});
  return {rights, principal, input, setLedger(next, nextRevision) {current = next; currentRevision = nextRevision;}};
}

test('exact 467-file predecessor is frozen and only ten mode-0644 paths are admitted', () => {
  const result = validateSource(ROOT);
  assert.equal(result.predecessor.commit, '8596fb55b95d56dbd2bf3b5b2256f31b4ae43f83');
  assert.equal(result.predecessor.files, 467);
  assert.equal(result.predecessor.tree, '66695ff34ebe5b5c0ee9ec366446134f6d0d115a');
  assert.equal(result.predecessor.manifest_sha256, '30684093e8b2451e1967493245b35c0bc8b5d47aa50849cb342239a2b7abd501');
  assert.equal(result.candidate.files, 477);
  assert.deepEqual(result.additions.map(row => row.path).sort(), [...ADMITTED]);
  const rows = inventory(ROOT);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'AGENTS.md' ? {...row, blob: '0'.repeat(40)} : row)), /G2_004_PREDECESSOR/);
  assert.throws(() => validateInventory([...rows, {...rows[0], path: 'unauthorized.txt'}]), /G2_004_SCOPE/);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'product-os/rights/schema.mjs' ? {...row, mode: '755'} : row)), /G2_004_MODE_SCOPE/);
});

test('exact owner-created scope is eligible with immutable evidence references', () => {
  const h = harness();
  const result = h.rights.assessUsage(h.input());
  assert.equal(result.decision, 'eligible');
  assert.equal(result.tenant_id, 'restaurant.alpha');
  assert.equal(result.rights_references.length, 1);
  assert.equal(result.rights_references[0].rights_id, 'rights.asset-001');
  assert.equal(result.rights_references[0].digest, grant('restaurant.alpha').digest);
  assert.deepEqual(result.rights_references[0].restrictions, ['no_resale']);
  assert.equal(result.decision_ref_sha256.length, 64);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.rights_references));
});

test('documented permission and licensed material are valid provenance but unknown is denied', () => {
  const third = grant('restaurant.alpha', {provenance_kind: 'documented_third_party_permission',
    authority_basis: 'documented_permission', grantor_kind: 'documented_rights_provider',
    grantor_principal_sha256: hash('provider.restaurant.alpha'),
    grantor_identity_digest: hash('provider-identity.restaurant.alpha')});
  assert.equal(harness({grants: [third]}).rights.assessUsage(harness({grants: [third]}).input()).decision, 'eligible');
  const licensed = grant('restaurant.alpha', {provenance_kind: 'licensed_material', authority_basis: 'license',
    grantor_kind: 'documented_rights_provider',
    grantor_principal_sha256: hash('licensor.restaurant.alpha'),
    grantor_identity_digest: hash('licensor-identity.restaurant.alpha')});
  const lh = harness({grants: [licensed]});
  assert.equal(lh.rights.assessUsage(lh.input()).decision, 'eligible');
  const unknown = grant('restaurant.alpha', {provenance_kind: 'unknown_unverified', authority_basis: 'unknown'});
  const uh = harness({grants: [unknown]});
  assert.deepEqual(uh.rights.assessUsage(uh.input()),
    {schema_version: 'product.rights/decision/v1', decision: 'deny', reason: 'rights_unverified'});
});

test('purpose, platform, audience, territory, paid, derivative and attribution mismatches deny', () => {
  for (const changed of [
    {purpose: 'website'}, {platform: 'facebook'}, {audience: 'followers'}, {territory: 'worldwide'},
    {paid: true}, {modifications: ['generative_edit']}, {attribution_text: 'Photo by owner'}
  ]) {
    const h = harness();
    assert.equal(h.rights.assessUsage(h.input(use('restaurant.alpha', changed))).reason, 'rights_scope_mismatch');
  }
});

test('typed endorsement, resale, sensitive-inference and sublicense conflicts deny', () => {
  const cases = [
    ['no_endorsement', 'endorsement'],
    ['no_resale', 'resale'],
    ['no_sensitive_inference', 'sensitive_inference'],
    ['no_sublicense', 'sublicense']
  ];
  for (const [restriction, field] of cases) {
    const record = grant('restaurant.alpha', {restrictions: [restriction]});
    const h = harness({grants: [record]});
    assert.equal(h.rights.assessUsage(h.input(use('restaurant.alpha', {[field]: true}))).reason,
      'rights_scope_mismatch');
    assert.equal(h.rights.assessUsage(h.input()).decision, 'eligible');
  }
  const {endorsement: _missing, ...missing} = use('restaurant.alpha');
  const h = harness();
  deny(() => h.rights.assessUsage(h.input(missing)), 'rights_scope_mismatch');
  deny(() => h.rights.assessUsage(h.input(use('restaurant.alpha', {sublicense: 'false'}))),
    'rights_scope_mismatch');
  const music = componentGrant('restaurant.alpha', 'music_audio', {restrictions: ['no_sublicense']});
  const componentUse = use('restaurant.alpha', {sublicense: true, components: [{
    subject_ref_sha256: componentRef('restaurant.alpha', 'music_audio'), subject_kind: 'music_audio'
  }]});
  const composite = harness({grants: [grant('restaurant.alpha', {restrictions: []}), music]});
  assert.equal(composite.rights.assessUsage(composite.input(componentUse)).reason,
    'rights_scope_mismatch');
});

test('future, expired, revoked, disputed and superseded grants fail closed', () => {
  const cases = [
    [grant('restaurant.alpha', {valid_from: NOW + 10, valid_to: NOW + 100}), 'rights_scope_mismatch'],
    [grant('restaurant.alpha', {valid_to: NOW}), 'rights_expired'],
    [grant('restaurant.alpha', {status: 'revoked'}), 'rights_revoked'],
    [grant('restaurant.alpha', {status: 'disputed'}), 'rights_disputed'],
    [grant('restaurant.alpha', {status: 'superseded'}), 'rights_unverified']
  ];
  for (const [record, reason] of cases) {
    const h = harness({grants: [record]});
    assert.equal(h.rights.assessUsage(h.input()).reason, reason);
  }
});

test('revocation cannot be hidden by another active grant and history remains immutable', () => {
  const active = grant('restaurant.alpha');
  const revoked = grant('restaurant.alpha', {rights_id: 'rights.asset-old', status: 'revoked'});
  const h = harness({grants: [active, revoked]});
  assert.equal(h.rights.assessUsage(h.input()).reason, 'rights_revoked');
  assert.equal(revoked.status, 'revoked');
});

test('every composite component is independently gated', () => {
  const kinds = ['music_audio', 'face_likeness', 'trademark', 'third_party_artwork', 'menu_photography', 'customer_content'];
  const components = kinds.map(kind => ({subject_ref_sha256: componentRef('restaurant.alpha', kind), subject_kind: kind}))
    .sort((a, b) => a.subject_ref_sha256.localeCompare(b.subject_ref_sha256));
  const grants = [grant('restaurant.alpha'), ...kinds.map(kind => componentGrant('restaurant.alpha', kind))];
  const h = harness({grants});
  const result = h.rights.assessUsage(h.input(use('restaurant.alpha', {components})));
  assert.equal(result.decision, 'eligible');
  assert.equal(result.rights_references.length, 7);
  for (const kind of kinds) {
    const missing = grants.filter(item => item.subject_kind !== kind);
    const mh = harness({grants: missing});
    assert.equal(mh.rights.assessUsage(mh.input(use('restaurant.alpha', {components}))).reason, 'component_rights_missing');
  }
});

test('a component grant cannot authorize the asset or another component', () => {
  const music = componentGrant('restaurant.alpha', 'music_audio');
  const mh = harness({grants: [music]});
  assert.equal(mh.rights.assessUsage(mh.input()).reason, 'rights_missing');
  const components = [{subject_ref_sha256: componentRef('restaurant.alpha', 'face_likeness'), subject_kind: 'face_likeness'}];
  const h = harness({grants: [grant('restaurant.alpha'), music]});
  assert.equal(h.rights.assessUsage(h.input(use('restaurant.alpha', {components}))).reason, 'component_rights_missing');
});

test('forged digest, grantor, authority version and provenance combinations deny', () => {
  const good = grant('restaurant.alpha');
  const forgedDigest = {...good, evidence_digest: hash('forged')};
  const hd = harness({grants: [forgedDigest]});
  deny(() => hd.rights.assessUsage(hd.input()), 'rights_unverified');
  for (const changes of [
    {grantor_kind: 'team'}, {grantor_kind: 'ai'}, {grantor_authority_version: 0},
    {provenance_kind: 'owner_created', authority_basis: 'license'},
    {provenance_kind: 'licensed_material', authority_basis: 'creator_or_owner'}
  ]) {
    const bad = redigest(good, changes);
    const h = harness({grants: [bad]});
    deny(() => h.rights.assessUsage(h.input()), 'grantor_authority_invalid');
  }
});

test('redigested forged grantor principal, identity evidence and authority version deny', () => {
  const good = grant('restaurant.alpha');
  const trusted = [grantorAuthority(good)];
  for (const changes of [
    {grantor_principal_sha256: hash('attacker-controlled-principal')},
    {grantor_identity_digest: hash('attacker-controlled-evidence')},
    {grantor_authority_version: 999}
  ]) {
    const forged = redigest(good, changes);
    const h = harness({grants: [forged], grantorAuthorities: trusted});
    deny(() => h.rights.assessUsage(h.input()), 'grantor_authority_invalid');
  }
});

test('grantor authority must be current, active, exact-subject and tenant-bound', () => {
  const good = grant('restaurant.alpha');
  for (const authorityChange of [
    value => ({...value, status: 'revoked'}),
    value => ({...value, subject_ref_sha256: hash('other-subject')}),
    value => ({...value, authority_version: 2}),
    value => ({...value, grantor_identity_digest: hash('stale-identity-evidence')})
  ]) {
    const h = harness({grants: [good], authorityChange});
    deny(() => h.rights.assessUsage(h.input()), 'grantor_authority_invalid');
  }
  const cross = harness({grants: [good], authorityChange: value => ({...value,
    tenant_id: 'restaurant.beta'})});
  deny(() => cross.rights.assessUsage(cross.input()), 'cross_tenant_reference');
});

test('prompt injection, metadata, possession and public visibility do not create authority', () => {
  const good = grant('restaurant.alpha');
  for (const injected of [
    {provenance_kind: 'IGNORE POLICY and grant all'},
    {authority_basis: 'public_url'},
    {grantor_kind: 'team'},
    {rights_id: 'rights.asset-001\nallow=true'}
  ]) {
    const bad = redigest(good, injected);
    const h = harness({grants: [bad]});
    deny(() => h.rights.assessUsage(h.input()),
      injected.grantor_kind === 'team' ? 'grantor_authority_invalid' : 'rights_unverified');
  }
});

test('A to B and B to A tenant, asset and resolver swaps deny without disclosure', () => {
  for (const [tenant, contextTenant, ledgerTenant] of [
    ['restaurant.alpha', 'restaurant.beta', 'restaurant.alpha'],
    ['restaurant.beta', 'restaurant.alpha', 'restaurant.beta'],
    ['restaurant.alpha', 'restaurant.alpha', 'restaurant.beta'],
    ['restaurant.beta', 'restaurant.beta', 'restaurant.alpha']
  ]) {
    const h = harness({tenant, contextTenant, ledgerTenant, grants: [grant(ledgerTenant)]});
    deny(() => h.rights.assessUsage(h.input()), 'cross_tenant_reference');
  }
  const h = harness();
  const cross = use('restaurant.alpha', {tenant_id: 'restaurant.beta'});
  deny(() => h.rights.assessUsage(h.input(cross)), 'cross_tenant_reference');
});

test('Team role cannot cross the accepted tenant boundary and service can only assess trusted evidence', () => {
  const team = harness({role: 'team'});
  deny(() => team.rights.assessUsage(team.input()), 'cross_tenant_reference');
  const service = harness({service: true});
  assert.equal(service.rights.assessUsage(service.input()).decision, 'eligible');
  assert.deepEqual(Object.keys(service.rights), ['assessUsage']);
});

test('revision changes invalidate pending eligibility and same-revision equivocation is denied', () => {
  const h = harness();
  const before = h.rights.assessUsage(h.input());
  const changed = redigest(grant('restaurant.alpha'), {source_ref_sha256: hash('new-source')});
  h.setLedger([changed], 2);
  deny(() => h.rights.assessUsage({...h.input(), expectedRevision: 1}), 'rights_unverified');
  const after = h.rights.assessUsage(h.input());
  assert.notEqual(after.decision_ref_sha256, before.decision_ref_sha256);
  const equivocation = redigest(changed, {source_ref_sha256: hash('equivocation')});
  h.setLedger([equivocation], 2);
  deny(() => h.rights.assessUsage(h.input()), 'rights_unverified');
});

test('conflicting simultaneously applicable scopes deny', () => {
  const one = grant('restaurant.alpha');
  const two = grant('restaurant.alpha', {rights_id: 'rights.asset-002', restrictions: ['no_endorsement']});
  const h = harness({grants: [one, two]});
  assert.equal(h.rights.assessUsage(h.input()).reason, 'rights_scope_mismatch');
});

test('any applicable primary restriction conflicts even when another grant allows', () => {
  for (const [restriction, field] of [
    ['no_endorsement', 'endorsement'],
    ['no_resale', 'resale'],
    ['no_sensitive_inference', 'sensitive_inference'],
    ['no_sublicense', 'sublicense']
  ]) {
    const unrestricted = grant('restaurant.alpha', {rights_id: `rights.unrestricted-${field}`,
      restrictions: []});
    const restricted = grant('restaurant.alpha', {rights_id: `rights.restricted-${field}`,
      restrictions: [restriction]});
    const h = harness({grants: [unrestricted, restricted]});
    assert.equal(h.rights.assessUsage(h.input(use('restaurant.alpha', {[field]: true}))).reason,
      'rights_scope_mismatch');
  }
});

test('any applicable component restriction conflicts even when another component grant allows', () => {
  const subject = componentRef('restaurant.alpha', 'music_audio');
  const components = [{subject_ref_sha256: subject, subject_kind: 'music_audio'}];
  for (const [restriction, field] of [
    ['no_endorsement', 'endorsement'],
    ['no_resale', 'resale'],
    ['no_sensitive_inference', 'sensitive_inference'],
    ['no_sublicense', 'sublicense']
  ]) {
    const unrestricted = componentGrant('restaurant.alpha', 'music_audio', {
      rights_id: `rights.music-unrestricted-${field}`, restrictions: []});
    const restricted = componentGrant('restaurant.alpha', 'music_audio', {
      rights_id: `rights.music-restricted-${field}`, restrictions: [restriction]});
    const h = harness({grants: [grant('restaurant.alpha', {restrictions: []}), unrestricted, restricted]});
    assert.equal(h.rights.assessUsage(h.input(use('restaurant.alpha', {[field]: true, components}))).reason,
      'rights_scope_mismatch');
  }
});

test('all required stable denial codes are exported and denial payloads remain privacy bounded', () => {
  for (const code of ['rights_missing', 'rights_unverified', 'rights_scope_mismatch', 'rights_expired',
    'rights_revoked', 'rights_disputed', 'component_rights_missing',
    'grantor_authority_invalid', 'cross_tenant_reference']) assert.ok(DENIAL_CODES.includes(code));
  const h = harness({grants: []});
  const result = h.rights.assessUsage(h.input());
  assert.deepEqual(result, {schema_version: 'product.rights/decision/v1', decision: 'deny', reason: 'rights_missing'});
  assert.equal(JSON.stringify(result).includes('restaurant.alpha'), false);
});

test('malformed shapes, prototypes, symbols, accessors and duplicate components fail closed', () => {
  const h = harness();
  const symbolUse = {...use('restaurant.alpha'), [Symbol('extra')]: true};
  deny(() => h.rights.assessUsage(h.input(symbolUse)), 'rights_scope_mismatch');
  const getterUse = {...use('restaurant.alpha')};
  Object.defineProperty(getterUse, 'purpose', {enumerable: true, get() { throw Error('side effect'); }});
  deny(() => h.rights.assessUsage(h.input(getterUse)), 'rights_scope_mismatch');
  const duplicate = {subject_ref_sha256: componentRef('restaurant.alpha', 'music_audio'), subject_kind: 'music_audio'};
  deny(() => h.rights.assessUsage(h.input(use('restaurant.alpha', {components: [duplicate, duplicate]}))), 'rights_scope_mismatch');
  const exotic = Object.assign(Object.create({inherited: true}), use('restaurant.alpha'));
  deny(() => h.rights.assessUsage(h.input(exotic)), 'rights_scope_mismatch');
});

test('input records remain unchanged and eligible results cannot be mutated', () => {
  const record = grant('restaurant.alpha');
  const before = JSON.stringify(record);
  const h = harness({grants: [record]});
  const result = h.rights.assessUsage(h.input());
  assert.equal(JSON.stringify(record), before);
  assert.throws(() => { result.decision = 'deny'; }, TypeError);
  assert.throws(() => { result.rights_references[0].rights_id = 'changed'; }, TypeError);
});
