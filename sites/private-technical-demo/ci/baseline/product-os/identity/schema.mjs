const SCHEMA = Object.freeze({
  humanIdentity: 'product.identity/human/v1',
  serviceIdentity: 'product.identity/service/v1',
  membership: 'product.identity/membership/v1',
  roleEvidence: 'product.identity/role-evidence/v1',
  sessionEvidence: 'product.identity/session-evidence/v1',
  authority: 'product.identity/authority/v1',
  bridgeEvidence: 'product.identity/bridge-evidence/v1'
});

export const SCHEMA_VERSIONS = SCHEMA;
export const PRINCIPAL_KINDS = Object.freeze(['human', 'product_service']);
export const ROLE_KINDS = Object.freeze(['restaurant_owner']);
export const SERVICE_CLASSES = Object.freeze(['identity_reader', 'identity_verifier']);
export const AUTHENTICATION_CLASSES = Object.freeze(['owner_login', 'service_assertion']);
export const FEATURE_FLAGS = Object.freeze({
  multi_membership: false,
  multi_location: false,
  maximum_memberships: 1,
  maximum_locations: 1
});

const IDENTIFIER = /^[a-z][a-z0-9._:-]{2,63}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const SENSITIVE_KEYS = Object.freeze([
  'password', 'secret', 'credential', 'access_token', 'refresh_token',
  'email', 'phone', 'address', 'display_name', 'free_text', 'content'
]);

export class IdentitySchemaError extends Error {
  constructor(code) {
    super(code);
    this.name = 'IdentitySchemaError';
    this.code = code;
  }
}

const fail = code => { throw new IdentitySchemaError(code); };
const isPlainObject = value => value !== null && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

const exactKeys = (value, keys, code) => {
  if (!isPlainObject(value)) fail(code);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) fail(code);
};

const identifier = (value, code) => {
  if (typeof value !== 'string' || !IDENTIFIER.test(value)) fail(code);
  return value;
};

const digest = (value, code) => {
  if (typeof value !== 'string' || !DIGEST.test(value)) fail(code);
  return value;
};

const positiveInteger = (value, code) => {
  if (!Number.isSafeInteger(value) || value < 1) fail(code);
  return value;
};

const timestamp = (value, code) => {
  if (!Number.isSafeInteger(value) || value < 0) fail(code);
  return value;
};

const oneOf = (value, values, code) => {
  if (!values.includes(value)) fail(code);
  return value;
};

export function assertPrivacySafe(value, code = 'E_UNSAFE_EVIDENCE') {
  const visit = (current, depth) => {
    if (depth > 8) fail(code);
    if (typeof current === 'string' && current.length > 128) fail(code);
    if (Array.isArray(current)) {
      if (current.length > 32) fail(code);
      for (const item of current) visit(item, depth + 1);
      return;
    }
    if (!isPlainObject(current)) return;
    for (const [key, item] of Object.entries(current)) {
      if (SENSITIVE_KEYS.includes(key.toLowerCase())) fail(code);
      visit(item, depth + 1);
    }
  };
  visit(value, 0);
  return true;
}

export function validateHumanIdentity(value) {
  exactKeys(value, ['schema_version', 'kind', 'identity_id', 'status', 'identity_version'], 'E_HUMAN_IDENTITY');
  if (value.schema_version !== SCHEMA.humanIdentity || value.kind !== 'human' || value.status !== 'active') fail('E_HUMAN_IDENTITY');
  identifier(value.identity_id, 'E_HUMAN_IDENTITY');
  positiveInteger(value.identity_version, 'E_HUMAN_IDENTITY');
  assertPrivacySafe(value);
  return value;
}

export function validateServiceIdentity(value) {
  exactKeys(value, ['schema_version', 'kind', 'service_id', 'status', 'service_version', 'service_class', 'plane'], 'E_SERVICE_IDENTITY');
  if (value.schema_version !== SCHEMA.serviceIdentity || value.kind !== 'product_service'
    || value.status !== 'active' || value.plane !== 'product') fail('E_SERVICE_IDENTITY');
  identifier(value.service_id, 'E_SERVICE_IDENTITY');
  positiveInteger(value.service_version, 'E_SERVICE_IDENTITY');
  oneOf(value.service_class, SERVICE_CLASSES, 'E_SERVICE_IDENTITY');
  assertPrivacySafe(value);
  return value;
}

export function validateMembership(value) {
  exactKeys(value, ['schema_version', 'kind', 'membership_id', 'identity_id', 'status', 'membership_version', 'feature_flags'], 'E_MEMBERSHIP');
  if (value.schema_version !== SCHEMA.membership || value.kind !== 'membership' || value.status !== 'active') fail('E_MEMBERSHIP');
  identifier(value.membership_id, 'E_MEMBERSHIP');
  identifier(value.identity_id, 'E_MEMBERSHIP');
  positiveInteger(value.membership_version, 'E_MEMBERSHIP');
  exactKeys(value.feature_flags, Object.keys(FEATURE_FLAGS), 'E_FEATURE_FLAGS');
  if (Object.entries(FEATURE_FLAGS).some(([key, expected]) => value.feature_flags[key] !== expected)) fail('E_FEATURE_FLAGS');
  assertPrivacySafe(value);
  return value;
}

export function validateRoleEvidence(value) {
  exactKeys(value, ['schema_version', 'kind', 'membership_id', 'role', 'status', 'role_evidence_version'], 'E_ROLE_EVIDENCE');
  if (value.schema_version !== SCHEMA.roleEvidence || value.kind !== 'role_evidence' || value.status !== 'active') fail('E_ROLE_EVIDENCE');
  identifier(value.membership_id, 'E_ROLE_EVIDENCE');
  oneOf(value.role, ROLE_KINDS, 'E_ROLE_EVIDENCE');
  positiveInteger(value.role_evidence_version, 'E_ROLE_EVIDENCE');
  assertPrivacySafe(value);
  return value;
}

const SESSION_CORE_KEYS = Object.freeze([
  'schema_version', 'kind', 'issuer', 'subject', 'audience', 'issued_at', 'expires_at',
  'session_id', 'session_version', 'authentication_class', 'revocation_state',
  'role_evidence_version', 'nonce'
]);

export function validateSessionCore(value) {
  exactKeys(value, SESSION_CORE_KEYS, 'E_SESSION_EVIDENCE');
  if (value.schema_version !== SCHEMA.sessionEvidence || value.kind !== 'session_evidence') fail('E_SESSION_EVIDENCE');
  identifier(value.issuer, 'E_SESSION_EVIDENCE');
  identifier(value.subject, 'E_SESSION_EVIDENCE');
  identifier(value.audience, 'E_SESSION_EVIDENCE');
  identifier(value.session_id, 'E_SESSION_EVIDENCE');
  identifier(value.nonce, 'E_SESSION_EVIDENCE');
  timestamp(value.issued_at, 'E_SESSION_EVIDENCE');
  timestamp(value.expires_at, 'E_SESSION_EVIDENCE');
  positiveInteger(value.session_version, 'E_SESSION_EVIDENCE');
  positiveInteger(value.role_evidence_version, 'E_SESSION_EVIDENCE');
  oneOf(value.authentication_class, AUTHENTICATION_CLASSES, 'E_SESSION_EVIDENCE');
  oneOf(value.revocation_state, ['active', 'revoked'], 'E_SESSION_EVIDENCE');
  assertPrivacySafe(value);
  return value;
}

export function validateSessionEvidence(value) {
  exactKeys(value, [...SESSION_CORE_KEYS, 'evidence_digest'], 'E_SESSION_EVIDENCE');
  const core = Object.fromEntries(SESSION_CORE_KEYS.map(key => [key, value[key]]));
  validateSessionCore(core);
  digest(value.evidence_digest, 'E_SESSION_EVIDENCE');
  return value;
}

export function validateBridgeEvidence(value) {
  exactKeys(value, ['schema_version', 'kind', 'source_plane', 'target_plane', 'principal_digest', 'evidence_digest'], 'E_BRIDGE_EVIDENCE');
  if (value.schema_version !== SCHEMA.bridgeEvidence || value.kind !== 'minimized_bridge'
    || value.source_plane !== 'build' || value.target_plane !== 'product') fail('E_BRIDGE_EVIDENCE');
  digest(value.principal_digest, 'E_BRIDGE_EVIDENCE');
  digest(value.evidence_digest, 'E_BRIDGE_EVIDENCE');
  return value;
}

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}

export function canonicalJson(value) {
  const encode = current => {
    if (current === null || typeof current === 'boolean' || typeof current === 'string') return JSON.stringify(current);
    if (typeof current === 'number') {
      if (!Number.isSafeInteger(current)) fail('E_CANONICAL_VALUE');
      return JSON.stringify(current);
    }
    if (Array.isArray(current)) return `[${current.map(encode).join(',')}]`;
    if (!isPlainObject(current)) fail('E_CANONICAL_VALUE');
    return `{${Object.keys(current).sort().map(key => `${JSON.stringify(key)}:${encode(current[key])}`).join(',')}}`;
  };
  return encode(value);
}

