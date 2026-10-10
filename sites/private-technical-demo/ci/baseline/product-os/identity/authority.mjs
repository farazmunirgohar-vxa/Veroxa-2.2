import crypto from 'node:crypto';
import {
  SCHEMA_VERSIONS, FEATURE_FLAGS, canonicalJson, deepFreeze, assertPrivacySafe,
  validateHumanIdentity, validateServiceIdentity, validateMembership,
  validateRoleEvidence, validateSessionCore, validateSessionEvidence
} from './schema.mjs';

export class AuthorityDeniedError extends Error {
  constructor(code) {
    super(code);
    this.name = 'AuthorityDeniedError';
    this.code = code;
  }
}

const deny = code => { throw new AuthorityDeniedError(code); };
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const exactEnvelopeKeys = Object.freeze(['humanIdentity', 'membership', 'roleEvidence', 'serviceIdentity', 'session']);
const HUMAN_CAPABILITIES = Object.freeze(['product.identity.self.read', 'product.membership.self.read']);
const SERVICE_CAPABILITIES = Object.freeze(['product.identity.metadata.read']);
const UNSAFE_PROPERTY_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const clonePlainData = globalThis.structuredClone;

function assertSnapshotSource(value, code, active = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) deny(code);
    return;
  }
  if (typeof value !== 'object') deny(code);

  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== (array ? Array.prototype : Object.prototype) && prototype !== null) deny(code);
  if (active.has(value)) deny(code);
  active.add(value);
  try {
    const keys = Reflect.ownKeys(value);
    if (array) {
      if (!Number.isSafeInteger(value.length) || value.length > 32
        || keys.length !== value.length + 1 || keys.at(-1) !== 'length') deny(code);
      for (let index = 0; index < value.length; index++) {
        if (keys[index] !== String(index)) deny(code);
        const descriptor = Object.getOwnPropertyDescriptor(value, keys[index]);
        if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) deny(code);
        assertSnapshotSource(descriptor.value, code, active);
      }
      return;
    }
    for (const key of keys) {
      if (typeof key !== 'string' || UNSAFE_PROPERTY_NAMES.has(key)) deny(code);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) deny(code);
      assertSnapshotSource(descriptor.value, code, active);
    }
  } finally {
    active.delete(value);
  }
}

function ownedPlainDataSnapshot(value, code = 'E_EVIDENCE_SNAPSHOT') {
  try {
    if (typeof clonePlainData !== 'function') deny(code);
    assertSnapshotSource(value, code);
    const snapshot = clonePlainData(value);
    assertSnapshotSource(snapshot, code);
    return deepFreeze(snapshot);
  } catch (error) {
    if (error instanceof AuthorityDeniedError && error.code === code) throw error;
    deny(code);
  }
}

const exactObject = (value, keys) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) deny('E_EVIDENCE_SHAPE');
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) deny('E_EVIDENCE_SHAPE');
};

const sessionCore = session => {
  const {evidence_digest: ignored, ...core} = session;
  return core;
};

function normalizedEvidence(input, requireDigest) {
  exactObject(input, exactEnvelopeKeys);
  const session = requireDigest ? validateSessionEvidence(input.session) : validateSessionCore(input.session);
  const human = input.humanIdentity !== null;
  const service = input.serviceIdentity !== null;
  if (human === service) deny('E_PRINCIPAL_CARDINALITY');
  if (human) {
    validateHumanIdentity(input.humanIdentity);
    validateMembership(input.membership);
    validateRoleEvidence(input.roleEvidence);
    if (input.humanIdentity.identity_id !== input.membership.identity_id
      || input.membership.membership_id !== input.roleEvidence.membership_id
      || session.subject !== input.humanIdentity.identity_id
      || session.authentication_class !== 'owner_login'
      || session.role_evidence_version !== input.roleEvidence.role_evidence_version) deny('E_EVIDENCE_LINK');
  } else {
    validateServiceIdentity(input.serviceIdentity);
    if (input.membership !== null || input.roleEvidence !== null
      || session.subject !== input.serviceIdentity.service_id
      || session.authentication_class !== 'service_assertion'
      || session.role_evidence_version !== 1) deny('E_EVIDENCE_LINK');
  }
  assertPrivacySafe(input);
  return {human, service, session};
}

function computeSnapshotDigest(snapshot) {
  const {session} = normalizedEvidence(snapshot, false);
  const canonical = {
    humanIdentity: snapshot.humanIdentity,
    membership: snapshot.membership,
    roleEvidence: snapshot.roleEvidence,
    serviceIdentity: snapshot.serviceIdentity,
    session
  };
  return sha256(canonicalJson(canonical));
}

export function computeEvidenceDigest(input) {
  return computeSnapshotDigest(ownedPlainDataSnapshot(input));
}

export function createAuthorityDeriver({expectedIssuer, expectedAudience, verifyAuthenticatedEvidence, clock}) {
  if (typeof expectedIssuer !== 'string' || typeof expectedAudience !== 'string'
    || typeof verifyAuthenticatedEvidence !== 'function' || typeof clock !== 'function') deny('E_DERIVER_CONFIGURATION');
  const replay = new Map();
  const revokedSessions = new Set();
  const minimumSessionVersions = new Map();
  const minimumRoleVersions = new Map();
  let derivationActive = false;
  let derivationViolation = false;

  const setFloor = (map, key, version) => {
    if (typeof key !== 'string' || !Number.isSafeInteger(version) || version < 1) deny('E_STATE_UPDATE');
    map.set(key, Math.max(map.get(key) ?? 1, version));
  };

  const deriveAuthority = input => {
    if (derivationActive) {
      derivationViolation = true;
      deny('E_REENTRANT_DERIVATION');
    }
    derivationActive = true;
    derivationViolation = false;
    try {
    const evidence = ownedPlainDataSnapshot(input);
    const {human, session} = normalizedEvidence(evidence, true);
    let now;
    try { now = clock(); } catch { deny('E_CLOCK'); }
    if (!Number.isSafeInteger(now) || now < 0) deny('E_CLOCK');
    if (session.issuer !== expectedIssuer) deny('E_ISSUER');
    if (session.audience !== expectedAudience) deny('E_AUDIENCE');
    if (session.issued_at > now) deny('E_FUTURE_SESSION');
    if (session.expires_at <= now || session.expires_at <= session.issued_at) deny('E_EXPIRED_SESSION');
    if (session.expires_at - session.issued_at > 3600) deny('E_SESSION_WINDOW');
    if (session.revocation_state !== 'active' || revokedSessions.has(`${session.session_id}:${session.session_version}`)) deny('E_REVOKED_SESSION');
    if (session.session_version < (minimumSessionVersions.get(session.subject) ?? 1)) deny('E_STALE_SESSION');
    const roleKey = human ? evidence.membership.membership_id : evidence.serviceIdentity.service_id;
    if (session.role_evidence_version < (minimumRoleVersions.get(roleKey) ?? 1)) deny('E_STALE_ROLE_EVIDENCE');

    const coreInput = {...evidence, session: sessionCore(session)};
    const computedDigest = computeSnapshotDigest(coreInput);
    if (session.evidence_digest !== computedDigest) deny('E_EVIDENCE_DIGEST');
    let verified;
    try {
      verified = verifyAuthenticatedEvidence(deepFreeze({
        canonical_evidence: canonicalJson(coreInput),
        evidence_digest: computedDigest
      }));
    } catch {
      deny('E_UNAUTHENTICATED');
    }
    if (derivationViolation) deny('E_UNAUTHENTICATED');
    verified = ownedPlainDataSnapshot(verified, 'E_UNAUTHENTICATED');
    if (verified === null || typeof verified !== 'object' || verified.authenticated !== true
      || verified.evidence_digest !== computedDigest || Object.keys(verified).sort().join(',') !== 'authenticated,evidence_digest') deny('E_UNAUTHENTICATED');

    const replayKey = `${session.issuer}:${session.audience}:${session.session_id}:${session.nonce}`;
    const previous = replay.get(replayKey);
    if (previous && previous.digest !== computedDigest) deny('E_CHANGED_REPLAY');
    if (previous) return previous.authority;

    const principalKind = human ? 'human' : 'product_service';
    const authority = deepFreeze({
      schema_version: SCHEMA_VERSIONS.authority,
      decision: 'allow',
      principal_kind: principalKind,
      principal_ref_sha256: sha256(session.subject),
      audience: session.audience,
      session_ref_sha256: sha256(`${session.session_id}:${session.session_version}`),
      session_version: session.session_version,
      authentication_class: session.authentication_class,
      role: human ? evidence.roleEvidence.role : null,
      role_evidence_version: session.role_evidence_version,
      capabilities: human ? HUMAN_CAPABILITIES : SERVICE_CAPABILITIES,
      feature_flags: FEATURE_FLAGS,
      evidence_digest: computedDigest,
      replay_ref_sha256: sha256(replayKey)
    });
    replay.set(replayKey, {digest: computedDigest, authority});
    return authority;
    } finally {
      derivationActive = false;
      derivationViolation = false;
    }
  };

  return Object.freeze({
    deriveAuthority,
    revokeSession({session_id, session_version}) {
      if (derivationActive) {
        derivationViolation = true;
        deny('E_REENTRANT_STATE_UPDATE');
      }
      if (typeof session_id !== 'string' || !Number.isSafeInteger(session_version) || session_version < 1) deny('E_STATE_UPDATE');
      revokedSessions.add(`${session_id}:${session_version}`);
    },
    requireSessionVersion(subject, version) {
      if (derivationActive) {
        derivationViolation = true;
        deny('E_REENTRANT_STATE_UPDATE');
      }
      setFloor(minimumSessionVersions, subject, version);
    },
    requireRoleEvidenceVersion(membershipOrServiceId, version) {
      if (derivationActive) {
        derivationViolation = true;
        deny('E_REENTRANT_STATE_UPDATE');
      }
      setFloor(minimumRoleVersions, membershipOrServiceId, version);
    }
  });
}
