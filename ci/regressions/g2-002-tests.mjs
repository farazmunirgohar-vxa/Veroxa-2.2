import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SCHEMA_VERSIONS, FEATURE_FLAGS as ID_FLAGS, computeEvidenceDigest, createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {validateSource, inventory, validateInventory} from './g2-002-source-contract.mjs';
import {CONTEXT_SCHEMA, OWNERSHIP_SCHEMA, FEATURE_FLAGS, createTenantScopeDeriver} from '../../product-os/tenant/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 2_000_000_000;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const deny = (fn, code) => assert.throws(fn, error => error?.code === code && error.message === code);

function evidence(tenant, service = false) {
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

function harness({service = false, tenant = 'restaurant.alpha', contextChange = x => x,
  ownershipChange = x => x, now = () => NOW} = {}) {
  const identityDeriver = createAuthorityDeriver({expectedIssuer: 'issuer.synthetic', expectedAudience: 'product.identity',
    verifyAuthenticatedEvidence: value => ({authenticated: true, evidence_digest: value.evidence_digest}), clock: now});
  const principal = evidence(tenant, service);
  let callbackCalls = 0;
  const resolver = authority => {
    callbackCalls++;
    return contextChange({schema_version: CONTEXT_SCHEMA, principal_kind: authority.principal_kind,
      principal_ref_sha256: authority.principal_ref_sha256, identity_evidence_digest: authority.evidence_digest,
      tenant_id: tenant, tenant_status: 'active', context_version: 1,
      membership_id: service ? null : principal.membership.membership_id,
      membership_version: service ? null : 1, role: service ? null : 'restaurant_owner',
      service_class: service ? 'identity_reader' : null,
      permissions: service ? ['data:read'] : ['data:read', 'storage:read', 'prompts:read', 'reports:read', 'work:read'],
      feature_flags: {...FEATURE_FLAGS}, expires_at: NOW + 120});
  };
  const ownershipResolver = (_authority, _context, request) => ownershipChange({
    schema_version: OWNERSHIP_SCHEMA, tenant_id: tenant, family: request.family,
    object_id: request.object_id, status: 'active', ownership_version: 1,
    context_version: 1, expires_at: NOW + 120
  }, request);
  return {identityDeriver, principal,
    get calls() { return callbackCalls; },
    deriver: createTenantScopeDeriver({identityDeriver, resolveServerContext: resolver,
      resolveObjectOwnership: ownershipResolver, clock: now})};
}
const target = (tenant_id, family = 'data', action = 'read') => ({tenant_id, family, action, object_id: 'object.synthetic-001'});

test('exact predecessor tree, mode and nine admitted additions', () => {
  const result = validateSource(ROOT);
  assert.equal(result.predecessor.tree, 'c8aec1e059a9fd61bec9a59ab9d6bbeb69624be5');
  assert.equal(result.predecessor.files, 421);
  assert.equal(result.candidate.files, 430);
});

test('scope guard rejects predecessor mutation, unauthorized addition and mode change', () => {
  const rows = inventory(ROOT);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'AGENTS.md' ? {...row, blob: '0'.repeat(40)} : row)), /G2_002_PREDECESSOR/);
  assert.throws(() => validateInventory([...rows, {...rows[0], path: 'extra.txt'}]), /G2_002_SCOPE/);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'product-os/tenant/schema.mjs' ? {...row, mode: '755'} : row)), /G2_002_MODE/);
});

test('human scope carries one restaurant across five resource families', () => {
  const h = harness();
  for (const family of ['data', 'storage', 'prompts', 'reports', 'work']) {
    const scope = h.deriver.deriveScope({identityEvidence: h.principal, target: target('restaurant.alpha', family)});
    assert.equal(scope.tenant_id, 'restaurant.alpha');
    assert.equal(scope.target.family, family);
    assert.equal(scope.target.object_ref_sha256, hash(`restaurant.alpha/${family}/object.synthetic-001`));
    assert.deepEqual(Object.keys(scope.bindings).sort(), ['data', 'prompts', 'reports', 'storage', 'work']);
    assert.ok(Object.values(scope.bindings).every(value => value.startsWith('restaurant.alpha/')));
    assert.ok(scope.allowed.every(value => value.tenant_id === 'restaurant.alpha'));
    assert.ok(Object.isFrozen(scope) && Object.isFrozen(scope.target) && Object.isFrozen(scope.allowed));
  }
  assert.equal(h.calls, 5);
});

test('bidirectional cross-tenant denials across every family and action', () => {
  for (const [source, other] of [['restaurant.alpha', 'restaurant.beta'], ['restaurant.beta', 'restaurant.alpha']]) {
    const h = harness({tenant: source});
    for (const family of ['data', 'storage', 'prompts', 'reports', 'work']) {
      for (const action of ['read', 'write']) {
        deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: target(other, family, action)}), 'cross_tenant_reference');
      }
    }
  }
});

test('trusted object ownership defeats client tenant relabeling in both directions and all family/actions', () => {
  for (const [source, other] of [['restaurant.alpha', 'restaurant.beta'], ['restaurant.beta', 'restaurant.alpha']]) {
    const h = harness({tenant: source, ownershipChange: (record, request) => ({
      ...record, tenant_id: request.object_id.startsWith('object.beta') || request.object_id.startsWith('object.alpha') ? other : source
    })});
    for (const family of ['data', 'storage', 'prompts', 'reports', 'work']) {
      for (const action of ['read', 'write']) {
        for (const object_id of ['object.beta:invoice-7', 'object.alpha:invoice-7']) {
          const request = {...target(source, family, action), object_id};
          deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: request}), 'cross_tenant_reference');
        }
      }
    }
  }
});

test('missing, revoked, changed and stale ownership evidence fails closed', () => {
  const cases = [
    () => null,
    x => ({...x, status: 'revoked'}),
    x => ({...x, tenant_id: 'restaurant.beta'}),
    x => ({...x, family: 'storage'}),
    x => ({...x, object_id: 'object.other'}),
    x => ({...x, context_version: 2}),
    x => ({...x, expires_at: NOW})
  ];
  for (const ownershipChange of cases) {
    const h = harness({ownershipChange});
    deny(() => h.deriver.deriveScope({identityEvidence: h.principal,
      target: target('restaurant.alpha')}), 'cross_tenant_reference');
  }
  const unresolved = harness({ownershipChange: () => { throw Error('secret.object'); }});
  deny(() => unresolved.deriver.deriveScope({identityEvidence: unresolved.principal,
    target: target('restaurant.alpha')}), 'cross_tenant_reference');
  let version = 2;
  const h = harness({ownershipChange: x => ({...x, ownership_version: version})});
  h.deriver.deriveScope({identityEvidence: h.principal, target: target('restaurant.alpha')});
  version = 1;
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal,
    target: target('restaurant.alpha')}), 'cross_tenant_reference');
  h.deriver.requireObjectVersion('data', 'object.synthetic-001', 3);
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal,
    target: target('restaurant.alpha')}), 'cross_tenant_reference');
});

test('missing/unknown membership, denied role, and changed authenticated binding', () => {
  for (const [change, code] of [
    [() => null, 'no_membership'],
    [x => ({...x, tenant_status: 'unknown'}), 'unknown_tenant'],
    [x => ({...x, membership_id: 'member.other'}), 'no_membership'],
    [x => ({...x, membership_version: 2}), 'no_membership'],
    [x => ({...x, role: 'team_admin'}), 'role_denied'],
    [x => ({...x, identity_evidence_digest: '0'.repeat(64)}), 'role_denied'],
    [x => ({...x, principal_ref_sha256: '0'.repeat(64)}), 'role_denied'],
    [x => ({...x, feature_flags: {...x.feature_flags, multi_location: true}}), 'role_denied']
  ]) {
    const h = harness({contextChange: change});
    deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: target('restaurant.alpha')}), code);
  }
});

test('untrusted scope expansion, malformed target, and changed server context deny', () => {
  const broaden = harness({contextChange: x => ({...x, permissions: ['data:read', 'work:write']})});
  deny(() => broaden.deriver.deriveScope({identityEvidence: broaden.principal, target: target('restaurant.alpha')}), 'role_denied');
  const unknown = harness();
  deny(() => unknown.deriver.deriveScope({identityEvidence: unknown.principal, target: target('x')}), 'unknown_tenant');
  deny(() => unknown.deriver.deriveScope({identityEvidence: unknown.principal, target: target('restaurant.alpha', 'build_control')}), 'role_denied');
  const stale = harness({contextChange: x => ({...x, expires_at: NOW})});
  deny(() => stale.deriver.deriveScope({identityEvidence: stale.principal, target: target('restaurant.alpha')}), 'role_denied');
  const future = harness({contextChange: x => ({...x, context_version: 0})});
  deny(() => future.deriver.deriveScope({identityEvidence: future.principal, target: target('restaurant.alpha')}), 'role_denied');
});

test('service scope is separate, minimal, and cannot mutate Build or other Product families', () => {
  const h = harness({service: true});
  const result = h.deriver.deriveScope({identityEvidence: h.principal, target: target('restaurant.alpha')});
  assert.equal(result.principal_kind, 'product_service');
  assert.deepEqual(result.allowed, [{family: 'data', action: 'read', tenant_id: 'restaurant.alpha'}]);
  for (const family of ['storage', 'prompts', 'reports', 'work']) {
    deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: target('restaurant.alpha', family)}), 'service_scope_denied');
  }
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: target('restaurant.alpha', 'data', 'write')}), 'service_scope_denied');
  const broaden = harness({service: true, contextChange: x => ({...x, permissions: ['data:read', 'work:write']})});
  deny(() => broaden.deriver.deriveScope({identityEvidence: broaden.principal, target: target('restaurant.alpha')}), 'service_scope_denied');
});

test('client claims never grant tenant, role, membership, or object authority', () => {
  const h = harness();
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: {...target('restaurant.alpha'), role: 'restaurant_owner'}}), 'cross_tenant_reference');
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: {...target('restaurant.alpha'), tenant_id: 'restaurant.beta'}}), 'cross_tenant_reference');
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: {...target('restaurant.alpha'), object_id: '../restaurant.beta'}}), 'cross_tenant_reference');
  const forged = structuredClone(h.principal);
  forged.roleEvidence.role = 'team_admin';
  deny(() => h.deriver.deriveScope({identityEvidence: forged, target: target('restaurant.alpha')}), 'role_denied');
});

test('stale, revoked, changed replay and time expiry fail on fresh derivation', () => {
  let time = NOW;
  const h = harness({now: () => time});
  const request = {identityEvidence: h.principal, target: target('restaurant.alpha')};
  h.deriver.deriveScope(request);
  h.identityDeriver.revokeSession({session_id: h.principal.session.session_id, session_version: 1});
  deny(() => h.deriver.deriveScope(request), 'role_denied');
  const e = harness({now: () => time});
  e.deriver.deriveScope({identityEvidence: e.principal, target: target('restaurant.alpha')});
  const changed = structuredClone(e.principal);
  changed.session.nonce = 'nonce.changed';
  deny(() => e.deriver.deriveScope({identityEvidence: changed, target: target('restaurant.alpha')}), 'role_denied');
  const p = hash('person.restaurant.alpha');
  e.deriver.requireContextVersion(p, 2);
  deny(() => e.deriver.deriveScope({identityEvidence: e.principal, target: target('restaurant.alpha')}), 'role_denied');
  const t = harness({now: () => time});
  time = NOW + 121;
  deny(() => t.deriver.deriveScope({identityEvidence: t.principal, target: target('restaurant.alpha')}), 'role_denied');
  time = NOW;
  const r = harness({now: () => time});
  r.identityDeriver.requireRoleEvidenceVersion(r.principal.membership.membership_id, 2);
  deny(() => r.deriver.deriveScope({identityEvidence: r.principal, target: target('restaurant.alpha')}), 'role_denied');
});

test('privacy bounded denials avoid tenant existence and secrets, and reject hostile shapes', () => {
  const h = harness();
  for (const bad of [null, {'__proto__': null}, {tenant_id: 'restaurant.beta', family: 'data', action: 'read', object_id: 'object.synthetic-001'}]) {
    try { h.deriver.deriveScope({identityEvidence: h.principal, target: bad}); }
    catch (error) { assert.ok(!JSON.stringify(error).includes('restaurant.beta')); assert.ok(!JSON.stringify(error).includes('secret')); }
  }
  const malicious = {...target('restaurant.alpha')};
  Object.defineProperty(malicious, 'family', {get() { throw Error('secret'); }, enumerable: true});
  deny(() => h.deriver.deriveScope({identityEvidence: h.principal, target: malicious}), 'cross_tenant_reference');
});
