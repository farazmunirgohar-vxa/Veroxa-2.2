import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  SCHEMA_VERSIONS, FEATURE_FLAGS, computeEvidenceDigest, createAuthorityDeriver,
  validateBridgeEvidence, validateMembership
} from '../../product-os/identity/index.mjs';
import {
  ADMITTED_PATHS, PREDECESSOR, inventory, validateInventory,
  validateExecutableSurface, validateGenericity, validateSource
} from './g2-001-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 2_000_000_000;
const digest64 = 'a'.repeat(64);

function coreFixture({service = false} = {}) {
  const humanIdentity = service ? null : {
    schema_version: SCHEMA_VERSIONS.humanIdentity,
    kind: 'human',
    identity_id: 'person.synthetic-001',
    status: 'active',
    identity_version: 1
  };
  const serviceIdentity = service ? {
    schema_version: SCHEMA_VERSIONS.serviceIdentity,
    kind: 'product_service',
    service_id: 'service.synthetic-001',
    status: 'active',
    service_version: 1,
    service_class: 'identity_reader',
    plane: 'product'
  } : null;
  const membership = service ? null : {
    schema_version: SCHEMA_VERSIONS.membership,
    kind: 'membership',
    membership_id: 'membership.synthetic-001',
    identity_id: humanIdentity.identity_id,
    status: 'active',
    membership_version: 1,
    feature_flags: {...FEATURE_FLAGS}
  };
  const roleEvidence = service ? null : {
    schema_version: SCHEMA_VERSIONS.roleEvidence,
    kind: 'role_evidence',
    membership_id: membership.membership_id,
    role: 'restaurant_owner',
    status: 'active',
    role_evidence_version: 1
  };
  const session = {
    schema_version: SCHEMA_VERSIONS.sessionEvidence,
    kind: 'session_evidence',
    issuer: 'issuer.synthetic',
    subject: service ? serviceIdentity.service_id : humanIdentity.identity_id,
    audience: 'product.identity',
    issued_at: NOW - 10,
    expires_at: NOW + 300,
    session_id: service ? 'session.service-001' : 'session.human-001',
    session_version: 1,
    authentication_class: service ? 'service_assertion' : 'owner_login',
    revocation_state: 'active',
    role_evidence_version: 1,
    nonce: service ? 'nonce.service-001' : 'nonce.human-001'
  };
  return {humanIdentity, membership, roleEvidence, serviceIdentity, session};
}

function signedFixture(options) {
  const core = coreFixture(options);
  return {...core, session: {...core.session, evidence_digest: computeEvidenceDigest(core)}};
}

function deriver({authenticated = true} = {}) {
  return createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence: evidence => ({authenticated, evidence_digest: evidence.evidence_digest})
  });
}

const clone = value => structuredClone(value);
const resign = value => {
  const changed = clone(value);
  const {evidence_digest: ignored, ...session} = changed.session;
  changed.session = session;
  const digest = computeEvidenceDigest(changed);
  changed.session = {...session, evidence_digest: digest};
  return changed;
};

const denied = (operation, code) => assert.throws(operation, error => error?.code === code);

test('exact predecessor and nine-path candidate scope validate', () => {
  const result = validateSource(root);
  assert.deepEqual(result.base, PREDECESSOR);
  assert.equal(result.candidate.files, 421);
  assert.deepEqual(result.additions.map(row => row.path).sort(), [...ADMITTED_PATHS]);
});

test('inventory rejects an unauthorized path', () => {
  const rows = inventory(root);
  rows.push({path: 'outside.txt', mode: '644', bytes: 1, sha256: digest64, git_blob: 'b'.repeat(40)});
  assert.throws(() => validateInventory(rows), /G2_SCOPE_UNAUTHORIZED_PATH/);
});

test('inventory rejects predecessor mutation', () => {
  const rows = inventory(root).map(row => row.path === 'README.md' ? {...row, sha256: digest64} : row);
  assert.throws(() => validateInventory(rows), /G2_PREDECESSOR_IDENTITY_MISMATCH/);
});

test('inventory rejects a missing admitted path', () => {
  const rows = inventory(root).filter(row => row.path !== ADMITTED_PATHS[0]);
  assert.throws(() => validateInventory(rows), /G2_SCOPE_MISSING/);
});

test('executable surface rejects comment-only markers', () => {
  const sources = {
    'product-os/identity/schema.mjs': '// export const SCHEMA_VERSIONS = {}; export function validateHumanIdentity(){} export function validateServiceIdentity(){} export function validateMembership(){} export function validateRoleEvidence(){} export function validateSessionEvidence(){}',
    'product-os/identity/authority.mjs': '// export class AuthorityDeniedError{} export function computeEvidenceDigest(){} export function createAuthorityDeriver(){}',
    'product-os/identity/index.mjs': '// export {}'
  };
  assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
});

test('executable surface rejects dead-code lookalikes', () => {
  const sources = {
    'product-os/identity/schema.mjs': 'if(false){} export const SCHEMA_VERSIONS={}; export function validateHumanIdentity(){} export function validateServiceIdentity(){} export function validateMembership(){} export function validateRoleEvidence(){} export function validateSessionEvidence(){}',
    'product-os/identity/authority.mjs': 'export class AuthorityDeniedError{} export function computeEvidenceDigest(){} export function createAuthorityDeriver(){}',
    'product-os/identity/index.mjs': 'export {}'
  };
  assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_DEAD_LOOKALIKE/);
});

test('human evidence derives frozen minimal Product authority', () => {
  const authority = deriver().deriveAuthority(signedFixture());
  assert.equal(authority.decision, 'allow');
  assert.equal(authority.principal_kind, 'human');
  assert.equal(authority.role, 'restaurant_owner');
  assert.deepEqual(authority.feature_flags, FEATURE_FLAGS);
  assert.ok(authority.capabilities.every(item => item.startsWith('product.')));
  assert.ok(Object.isFrozen(authority));
  assert.ok(Object.isFrozen(authority.capabilities));
  assert.ok(JSON.stringify(authority).length < 2048);
});

test('Product service identity is distinct and roleless', () => {
  const authority = deriver().deriveAuthority(signedFixture({service: true}));
  assert.equal(authority.principal_kind, 'product_service');
  assert.equal(authority.role, null);
  assert.deepEqual(authority.capabilities, ['product.identity.metadata.read']);
});

test('human and service records cannot substitute for or accompany one another', () => {
  const evidence = signedFixture();
  evidence.serviceIdentity = signedFixture({service: true}).serviceIdentity;
  denied(() => deriver().deriveAuthority(evidence), 'E_PRINCIPAL_CARDINALITY');
});

test('exact replay is object-idempotent', () => {
  const engine = deriver();
  const evidence = signedFixture();
  assert.equal(engine.deriveAuthority(evidence), engine.deriveAuthority(clone(evidence)));
});

test('changed replay is denied even when re-authenticated', () => {
  const engine = deriver();
  const evidence = signedFixture();
  engine.deriveAuthority(evidence);
  const changed = clone(evidence);
  changed.session.expires_at += 1;
  denied(() => engine.deriveAuthority(resign(changed)), 'E_CHANGED_REPLAY');
});

test('unknown and blank principal kinds fail closed', () => {
  const unknown = signedFixture();
  unknown.humanIdentity.kind = 'guest';
  denied(() => deriver().deriveAuthority(unknown), 'E_HUMAN_IDENTITY');
  const blank = signedFixture();
  blank.humanIdentity.identity_id = '';
  denied(() => deriver().deriveAuthority(blank), 'E_HUMAN_IDENTITY');
});

test('unknown role fails closed', () => {
  const evidence = signedFixture();
  evidence.roleEvidence.role = 'operator';
  denied(() => deriver().deriveAuthority(evidence), 'E_ROLE_EVIDENCE');
});

test('unknown session field fails closed', () => {
  const evidence = signedFixture();
  evidence.session.extra = true;
  denied(() => deriver().deriveAuthority(evidence), 'E_SESSION_EVIDENCE');
});

test('expired session fails closed', () => {
  const evidence = signedFixture();
  evidence.session.issued_at = NOW - 200;
  evidence.session.expires_at = NOW;
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_EXPIRED_SESSION');
});

test('future-issued session fails closed', () => {
  const evidence = signedFixture();
  evidence.session.issued_at = NOW + 1;
  evidence.session.expires_at = NOW + 100;
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_FUTURE_SESSION');
});

test('evidence-declared revocation fails closed', () => {
  const evidence = signedFixture();
  evidence.session.revocation_state = 'revoked';
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_REVOKED_SESSION');
});

test('local revocation denies subsequent exact evidence without rewriting authority', () => {
  const engine = deriver();
  const evidence = signedFixture();
  const historical = engine.deriveAuthority(evidence);
  engine.revokeSession({session_id: evidence.session.session_id, session_version: 1});
  denied(() => engine.deriveAuthority(evidence), 'E_REVOKED_SESSION');
  assert.equal(historical.decision, 'allow');
  assert.ok(Object.isFrozen(historical));
});

test('raised session version floor denies stale exact evidence', () => {
  const engine = deriver();
  const evidence = signedFixture();
  engine.deriveAuthority(evidence);
  engine.requireSessionVersion(evidence.session.subject, 2);
  denied(() => engine.deriveAuthority(evidence), 'E_STALE_SESSION');
});

test('raised role-evidence floor denies stale exact evidence', () => {
  const engine = deriver();
  const evidence = signedFixture();
  engine.deriveAuthority(evidence);
  engine.requireRoleEvidenceVersion(evidence.membership.membership_id, 2);
  denied(() => engine.deriveAuthority(evidence), 'E_STALE_ROLE_EVIDENCE');
});

test('wrong audience fails closed', () => {
  const evidence = signedFixture();
  evidence.session.audience = 'product.other';
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_AUDIENCE');
});

test('wrong issuer fails closed', () => {
  const evidence = signedFixture();
  evidence.session.issuer = 'issuer.other';
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_ISSUER');
});

test('digest mismatch and unauthenticated evidence fail closed', () => {
  const mismatch = signedFixture();
  mismatch.session.evidence_digest = 'b'.repeat(64);
  denied(() => deriver().deriveAuthority(mismatch), 'E_EVIDENCE_DIGEST');
  denied(() => deriver({authenticated: false}).deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
});

test('authentication-verifier exceptions collapse to a bounded denial', () => {
  const engine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence() { throw Error('unbounded internal detail that must not escape'); }
  });
  denied(() => engine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
});

test('authentication class cannot be swapped by a caller', () => {
  const evidence = signedFixture();
  evidence.session.authentication_class = 'service_assertion';
  denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_LINK');
});

test('forged caller authority fields cannot grant access', () => {
  for (const field of ['role', 'founder', 'Team', 'operator', 'service', 'capabilities']) {
    const evidence = signedFixture();
    evidence[field] = field === 'capabilities' ? ['product.all'] : true;
    denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_SHAPE');
  }
});

test('scope injection is rejected', () => {
  const evidence = signedFixture();
  evidence.membership[['ten', 'ant_id'].join('')] = 'scope.synthetic';
  denied(() => deriver().deriveAuthority(evidence), 'E_MEMBERSHIP');
});

test('Build principal cannot become a Product service principal', () => {
  const evidence = signedFixture({service: true});
  evidence.serviceIdentity.plane = 'build';
  denied(() => deriver().deriveAuthority(evidence), 'E_SERVICE_IDENTITY');
});

test('Product authority never contains a Build capability', () => {
  for (const options of [{}, {service: true}]) {
    const authority = deriver().deriveAuthority(signedFixture(options));
    assert.ok(authority.capabilities.every(item => !item.startsWith('build.')));
  }
});

test('typed minimized bridge evidence is validated but not derivation input', () => {
  const bridge = validateBridgeEvidence({
    schema_version: SCHEMA_VERSIONS.bridgeEvidence,
    kind: 'minimized_bridge',
    source_plane: 'build',
    target_plane: 'product',
    principal_digest: digest64,
    evidence_digest: 'b'.repeat(64)
  });
  assert.equal(bridge.kind, 'minimized_bridge');
  const evidence = signedFixture();
  evidence.bridgeEvidence = bridge;
  denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_SHAPE');
});

test('future expansion flags cannot be enabled', () => {
  for (const field of ['multi_membership', 'multi_location']) {
    const membership = clone(signedFixture().membership);
    membership.feature_flags[field] = true;
    assert.throws(() => validateMembership(membership), error => error?.code === 'E_FEATURE_FLAGS');
  }
});

test('sensitive-like and unbounded fields are rejected', () => {
  const key = ['pass', 'word'].join('');
  const evidence = signedFixture();
  evidence.membership[key] = 'synthetic';
  denied(() => deriver().deriveAuthority(evidence), 'E_MEMBERSHIP');
  const prose = signedFixture();
  prose.session.nonce = `n.${'x'.repeat(200)}`;
  denied(() => deriver().deriveAuthority(prose), 'E_SESSION_EVIDENCE');
});

test('genericity leakage labels are absent and validator detects synthetic leakage', () => {
  const labels = [
    ['Mo', 'mo'].join(''),
    ['leg', 'acy'].join(''),
    ['pro', 'vider'].join(''),
    ['cus', 'tomer'].join('')
  ];
  const addedText = ADMITTED_PATHS.map(file => `${file}\n${fs.readFileSync(path.join(root, file), 'utf8')}`).join('');
  assert.ok(labels.every(label => !addedText.toLowerCase().includes(label.toLowerCase())));
  assert.throws(() => validateGenericity({'synthetic.mjs': labels[0]}), /G2_GENERICITY/);
});

test('session binding changes all alter immutable digest', () => {
  const base = coreFixture();
  const digest = computeEvidenceDigest(base);
  const fields = ['issuer', 'subject', 'audience', 'issued_at', 'expires_at', 'session_id', 'session_version', 'revocation_state', 'role_evidence_version', 'nonce'];
  for (const field of fields) {
    const changed = clone(base);
    if (typeof changed.session[field] === 'number') changed.session[field] += 1;
    else if (field === 'revocation_state') changed.session[field] = 'revoked';
    else changed.session[field] = `${changed.session[field]}.x`;
    if (field === 'subject') {
      changed.humanIdentity.identity_id = changed.session.subject;
      changed.membership.identity_id = changed.session.subject;
    }
    if (field === 'role_evidence_version') changed.roleEvidence.role_evidence_version += 1;
    assert.notEqual(computeEvidenceDigest(changed), digest, field);
  }
  assert.notEqual(computeEvidenceDigest(coreFixture({service: true})), digest, 'authentication_class');
});

test('stateful role getter cannot substitute authority after authentication', () => {
  const evidence = signedFixture();
  let reads = 0;
  Object.defineProperty(evidence.roleEvidence, 'role', {
    enumerable: true,
    configurable: true,
    get() {
      reads += 1;
      return reads === 1 ? 'restaurant_owner' : 'founder';
    }
  });
  denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_SNAPSHOT');
  assert.equal(reads, 0, 'snapshot boundary must not invoke caller accessors');
});

test('verifier-time source mutation cannot alter role audience or nested evidence', () => {
  const evidence = signedFixture();
  const engine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      evidence.roleEvidence.role = 'founder';
      evidence.session.audience = 'product.other';
      evidence.membership.feature_flags.maximum_memberships = 99;
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  const authority = engine.deriveAuthority(evidence);
  assert.equal(authority.role, 'restaurant_owner');
  assert.equal(authority.audience, 'product.identity');
  assert.deepEqual(authority.feature_flags, FEATURE_FLAGS);
});

test('verifier mutation cannot persist a poisoned exact replay', () => {
  const attacked = signedFixture();
  let first = true;
  const engine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      if (first) {
        first = false;
        attacked.roleEvidence.role = 'founder';
      }
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  const initial = engine.deriveAuthority(attacked);
  const replayed = engine.deriveAuthority(signedFixture());
  assert.equal(initial.role, 'restaurant_owner');
  assert.equal(replayed.role, 'restaurant_owner');
  assert.equal(initial, replayed);
});

test('snapshot boundary rejects accessors, exotic objects, cycles, and unsafe values', () => {
  const accessor = signedFixture();
  let getterReads = 0;
  Object.defineProperty(accessor.membership, 'membership_id', {
    enumerable: true,
    configurable: true,
    get() {
      getterReads += 1;
      throw Error('must not execute');
    }
  });
  denied(() => deriver().deriveAuthority(accessor), 'E_EVIDENCE_SNAPSHOT');
  assert.equal(getterReads, 0);

  const exotic = signedFixture();
  Object.setPrototypeOf(exotic.membership, {unexpected: true});
  denied(() => deriver().deriveAuthority(exotic), 'E_EVIDENCE_SNAPSHOT');

  const proxyEvidence = signedFixture();
  let proxyTraps = 0;
  proxyEvidence.membership = new Proxy(proxyEvidence.membership, {
    ownKeys() { proxyTraps += 1; throw Error('must not execute'); }
  });
  denied(() => deriver().deriveAuthority(proxyEvidence), 'E_EVIDENCE_SNAPSHOT');
  assert.equal(proxyTraps, 1);

  const cyclic = signedFixture();
  cyclic.membership.loop = cyclic.membership;
  denied(() => deriver().deriveAuthority(cyclic), 'E_EVIDENCE_SNAPSHOT');

  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const unsafe = signedFixture();
    Object.defineProperty(unsafe.membership, key, {value: 'blocked', enumerable: true});
    denied(() => deriver().deriveAuthority(unsafe), 'E_EVIDENCE_SNAPSHOT');
  }

  const symbolic = signedFixture();
  symbolic.membership[Symbol('hidden')] = true;
  denied(() => deriver().deriveAuthority(symbolic), 'E_EVIDENCE_SNAPSHOT');

  for (const value of [1n, () => true]) {
    const invalid = signedFixture();
    invalid.membership.unexpected = value;
    denied(() => deriver().deriveAuthority(invalid), 'E_EVIDENCE_SNAPSHOT');
  }

  denied(() => deriver().deriveAuthority(null), 'E_EVIDENCE_SHAPE');
  const wrongNestedType = signedFixture();
  wrongNestedType.membership = null;
  denied(() => deriver().deriveAuthority(wrongNestedType), 'E_MEMBERSHIP');
});

test('tampered verifier results fail closed without invoking accessors or traps', () => {
  let resultGetterReads = 0;
  const accessorEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      return Object.defineProperties({}, {
        authenticated: {
          enumerable: true,
          get() { resultGetterReads += 1; return true; }
        },
        evidence_digest: {enumerable: true, value: proof.evidence_digest}
      });
    }
  });
  denied(() => accessorEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
  assert.equal(resultGetterReads, 0);

  const proxyEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      return new Proxy({authenticated: true, evidence_digest: proof.evidence_digest}, {});
    }
  });
  denied(() => proxyEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
});

test('verifier reentrancy and verifier-time state updates fail the outer decision', () => {
  let reentrantEngine;
  let nestedCode;
  reentrantEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      try { reentrantEngine.deriveAuthority(signedFixture()); } catch (error) { nestedCode = error.code; }
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  denied(() => reentrantEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
  assert.equal(nestedCode, 'E_REENTRANT_DERIVATION');

  let stateEngine;
  let stateCode;
  stateEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      try { stateEngine.requireSessionVersion('person.synthetic-001', 2); } catch (error) { stateCode = error.code; }
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  denied(() => stateEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
  assert.equal(stateCode, 'E_REENTRANT_STATE_UPDATE');
});
