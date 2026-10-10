import crypto from 'node:crypto';
import {exact, safeHash, safeId, safeInteger, snapshot, freeze} from '../tenant/schema.mjs';

export const AUTHORITY_SCHEMA = 'product.intake/authority/v1';
export const INTENT_SCHEMA = 'product.intake/intent/v1';
export const SESSION_SCHEMA = 'product.intake/session/v1';
export const OBSERVATION_SCHEMA = 'product.intake/object-observation/v1';
export const VERIFIED_OBJECT_SCHEMA = 'product.intake/verified-object/v1';
export const MEDIA_EVIDENCE_SCHEMA = 'product.media/original/v1';
export const RIGHTS_ELIGIBILITY_SCHEMA = 'product.intake/rights-eligibility/v1';
export const RECEIPT_SCHEMA = 'product.intake/receipt/v1';
export const SESSION_STATES = Object.freeze(['PENDING', 'ABORTED', 'FAILED', 'ACCEPTED', 'UNKNOWN_EFFECT']);
export const EFFECT_STATES = Object.freeze(['PENDING', 'COMMITTED', 'FAILED', 'UNKNOWN_EFFECT']);
export const ACTOR_KINDS = Object.freeze(['human', 'product_service']);
export const DENIAL_CODES = Object.freeze([
  'malformed_request', 'authority_denied', 'cross_tenant_reference', 'principal_mismatch',
  'wrong_purpose', 'limit_exceeded', 'version_mismatch', 'session_expired',
  'session_aborted', 'session_failed', 'object_incomplete', 'object_mismatch',
  'dependency_denied', 'replay_conflict', 'unknown_effect', 'component_failure'
]);

export class IntakeDeniedError extends Error {
  constructor(code) { super(code); this.name = 'IntakeDeniedError'; this.code = code; }
}

export const deny = code => { throw new IntakeDeniedError(code); };
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    if (Reflect.ownKeys(value).length !== keys.length) deny('malformed_request');
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'string'
    || (typeof value === 'number' && Number.isSafeInteger(value))) return JSON.stringify(value);
  deny('malformed_request');
}

export const digest = value => sha256(canonical(value));

function boundedText(value, code = 'malformed_request', max = 128) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max
    || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

function boundedNatural(value, code = 'malformed_request', max = Number.MAX_SAFE_INTEGER) {
  safeInteger(value, code);
  if (value > max) deny(code);
  return value;
}

function sortedUniqueText(value, code, {min = 0, max = 16, itemMax = 96} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max
    || new Set(value).size !== value.length) deny(code);
  for (const item of value) boundedText(item, code, itemMax);
  if (value.some((item, index) => item !== [...value].sort()[index])) deny(code);
  return value;
}

export function validateActor(value) {
  const row = snapshot(value, 'malformed_request');
  exact(row, ['kind', 'ref_sha256'], 'malformed_request');
  if (!ACTOR_KINDS.includes(row.kind)) deny('authority_denied');
  safeHash(row.ref_sha256, 'authority_denied');
  return freeze(row);
}

export function validateIntent(value) {
  const row = snapshot(value, 'malformed_request');
  exact(row, ['schema_version', 'purpose', 'object_count', 'max_object_bytes',
    'allowed_media_types', 'session_ttl_seconds', 'version'], 'malformed_request');
  if (row.schema_version !== INTENT_SCHEMA) deny('version_mismatch');
  safeId(row.purpose, 'wrong_purpose');
  boundedNatural(row.object_count, 'limit_exceeded', 16);
  boundedNatural(row.max_object_bytes, 'limit_exceeded', 104857600);
  sortedUniqueText(row.allowed_media_types, 'limit_exceeded', {min: 1, max: 16});
  if (row.allowed_media_types.some(type => !/^(image|video|audio)\/[a-z0-9.+-]+$/u.test(type))) {
    deny('limit_exceeded');
  }
  boundedNatural(row.session_ttl_seconds, 'limit_exceeded', 3600);
  safeInteger(row.version, 'version_mismatch');
  return freeze(row);
}

export function validateAuthority(value, {tenantId, actor, purpose, now}) {
  const row = snapshot(value, 'authority_denied');
  exact(row, ['schema_version', 'decision', 'tenant_id', 'principal_kind',
    'principal_ref_sha256', 'purpose', 'authority_version', 'source_ref_sha256',
    'evaluated_at', 'expires_at'], 'authority_denied');
  if (row.schema_version !== AUTHORITY_SCHEMA || row.decision !== 'allow') deny('authority_denied');
  safeId(row.tenant_id, 'cross_tenant_reference');
  if (!ACTOR_KINDS.includes(row.principal_kind)) deny('authority_denied');
  safeHash(row.principal_ref_sha256, 'authority_denied');
  safeId(row.purpose, 'wrong_purpose');
  safeInteger(row.authority_version, 'version_mismatch');
  safeHash(row.source_ref_sha256, 'authority_denied');
  safeInteger(row.evaluated_at, 'authority_denied');
  safeInteger(row.expires_at, 'authority_denied');
  if (row.tenant_id !== tenantId) deny('cross_tenant_reference');
  if (row.principal_kind !== actor.kind || row.principal_ref_sha256 !== actor.ref_sha256) {
    deny('principal_mismatch');
  }
  if (row.purpose !== purpose) deny('wrong_purpose');
  if (row.evaluated_at > now || row.expires_at <= now) deny('authority_denied');
  return freeze(row);
}

export function validateSession(value) {
  const row = snapshot(value, 'malformed_request');
  exact(row, ['schema_version', 'session_id', 'tenant_id', 'principal_kind',
    'principal_ref_sha256', 'purpose', 'intent', 'intent_sha256', 'authority_ref_sha256',
    'authority_version', 'issued_at', 'expires_at', 'version', 'state', 'slots'],
  'malformed_request');
  if (row.schema_version !== SESSION_SCHEMA) deny('version_mismatch');
  for (const key of ['session_id', 'tenant_id', 'purpose']) safeId(row[key], 'malformed_request');
  if (!ACTOR_KINDS.includes(row.principal_kind)) deny('authority_denied');
  safeHash(row.principal_ref_sha256, 'principal_mismatch');
  row.intent = validateIntent(row.intent);
  safeHash(row.intent_sha256, 'malformed_request');
  if (row.intent_sha256 !== digest(row.intent)) deny('object_mismatch');
  safeHash(row.authority_ref_sha256, 'authority_denied');
  safeInteger(row.authority_version, 'version_mismatch');
  safeInteger(row.issued_at, 'malformed_request');
  safeInteger(row.expires_at, 'session_expired');
  if (row.expires_at <= row.issued_at) deny('session_expired');
  safeInteger(row.version, 'version_mismatch');
  if (!SESSION_STATES.includes(row.state)) deny('malformed_request');
  if (!Array.isArray(row.slots) || row.slots.length !== row.intent.object_count) deny('object_mismatch');
  const seen = new Set();
  row.slots = row.slots.map((slot, index) => {
    exact(slot, ['slot', 'object_id', 'storage_locator_sha256'], 'object_mismatch');
    boundedNatural(slot.slot, 'object_mismatch', row.intent.object_count);
    if (slot.slot !== index + 1) deny('object_mismatch');
    safeId(slot.object_id, 'object_mismatch');
    safeHash(slot.storage_locator_sha256, 'object_mismatch');
    if (seen.has(slot.object_id)) deny('object_mismatch');
    seen.add(slot.object_id);
    return slot;
  });
  return freeze(row);
}

export function validateObservation(value) {
  const row = snapshot(value, 'object_mismatch');
  exact(row, ['schema_version', 'tenant_id', 'session_id', 'slot', 'object_id',
    'storage_provider_id', 'storage_object_id', 'storage_version', 'storage_locator_sha256',
    'completion_state', 'byte_length', 'media_type', 'content_sha256', 'observed_at'],
  'object_mismatch');
  if (row.schema_version !== OBSERVATION_SCHEMA) deny('version_mismatch');
  for (const key of ['tenant_id', 'session_id', 'object_id', 'storage_provider_id',
    'storage_object_id', 'storage_version']) safeId(row[key], 'object_mismatch');
  safeInteger(row.slot, 'object_mismatch');
  safeHash(row.storage_locator_sha256, 'object_mismatch');
  if (!['complete', 'incomplete', 'missing'].includes(row.completion_state)) deny('object_incomplete');
  boundedNatural(row.byte_length, 'object_mismatch', 104857600);
  boundedText(row.media_type, 'object_mismatch', 96);
  safeHash(row.content_sha256, 'object_mismatch');
  safeInteger(row.observed_at, 'object_mismatch');
  return freeze(row);
}

export function validateVerifiedObject(value) {
  const row = snapshot(value, 'object_mismatch');
  exact(row, ['schema_version', 'tenant_id', 'session_id', 'slot', 'object_id',
    'storage_provider_id', 'storage_object_id', 'storage_version', 'storage_locator_sha256',
    'byte_length', 'media_type', 'content_sha256', 'verified_at', 'session_version',
    'verification_ref_sha256'], 'object_mismatch');
  if (row.schema_version !== VERIFIED_OBJECT_SCHEMA) deny('version_mismatch');
  for (const key of ['tenant_id', 'session_id', 'object_id', 'storage_provider_id',
    'storage_object_id', 'storage_version']) safeId(row[key], 'object_mismatch');
  safeInteger(row.slot, 'object_mismatch');
  safeHash(row.storage_locator_sha256, 'object_mismatch');
  boundedNatural(row.byte_length, 'object_mismatch', 104857600);
  boundedText(row.media_type, 'object_mismatch', 96);
  safeHash(row.content_sha256, 'object_mismatch');
  safeInteger(row.verified_at, 'object_mismatch');
  safeInteger(row.session_version, 'version_mismatch');
  safeHash(row.verification_ref_sha256, 'object_mismatch');
  const {verification_ref_sha256, ...basis} = row;
  if (digest(basis) !== verification_ref_sha256) deny('object_mismatch');
  return freeze(row);
}

export function validateRightsEligibility(value, {tenantId, componentRef, purpose, now}) {
  const row = snapshot(value, 'dependency_denied');
  exact(row, ['schema_version', 'contract', 'decision', 'tenant_id', 'component_ref_sha256',
    'purpose', 'ledger_revision', 'authority_ref_sha256', 'evaluated_at', 'expires_at'],
  'dependency_denied');
  if (row.schema_version !== RIGHTS_ELIGIBILITY_SCHEMA || row.contract !== 'ARCH-RIGHTS'
    || row.decision !== 'eligible') deny('dependency_denied');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeHash(row.component_ref_sha256, 'dependency_denied');
  safeId(row.purpose, 'wrong_purpose');
  safeInteger(row.ledger_revision, 'version_mismatch');
  safeHash(row.authority_ref_sha256, 'dependency_denied');
  safeInteger(row.evaluated_at, 'dependency_denied');
  safeInteger(row.expires_at, 'dependency_denied');
  if (row.tenant_id !== tenantId) deny('cross_tenant_reference');
  if (row.component_ref_sha256 !== componentRef || row.purpose !== purpose
    || row.evaluated_at > now || row.expires_at <= now) deny('dependency_denied');
  return freeze(row);
}

export function publicResult(value) {
  return freeze(snapshot(value, 'component_failure'));
}

export {exact, safeHash, safeId, safeInteger, snapshot, freeze};
