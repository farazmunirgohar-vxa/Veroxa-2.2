import {createAttachmentService} from './owner-media-attachments.mjs';
import {createOwnerMediaAttachmentSurface} from './owner-media-attachment-surface.mjs';
import {createMediaComparison} from './media-comparison.mjs';
import {createTeamMediaReadAccess as teamMediaReadAccessFactory} from './team-media-access.mjs';
import {createMediaComparisonSurface} from './media-comparison-surface.mjs';
import {createOwnerRequestService, createTeamRequestReadService} from './owner-requests.mjs';
import {createTeamRequestSurface} from './team-request-surface.mjs';
import {createTeamPackageReadService} from './team-package.mjs';
import {createTeamPackageSurface} from './team-package-surface.mjs';
import {IncomingBodyError, readIncomingBytes} from './incoming-body.mjs';
import {createOwnerRequestSurface} from './owner-request-surface.mjs';
import {boundedResponseScript} from './bounded-response-inline.mjs';
import {IMAGE_FIXTURES} from './synthetic-image-fixtures.mjs';
import {createHostedPreview} from './hosted-preview.mjs';
import {createMediaReadAccess as mediaReadAccessFactory} from './media-access.mjs';
// Async Worker port of strict PR151 pure record contracts. See PORT-BOUNDARY.md.
// No Node imports, local filesystem, SQLite native API, or client-owned authority.
const encodeBase64 = bytes => btoa(String.fromCharCode(...bytes));
const decodeBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function hashBytes(value) {
 const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), v => v.toString(16).padStart(2,'0')).join('');
}
class ContractDeniedError extends Error {}
const Tenant = (() => {
const TENANT_SCHEMA = 'product.tenant/scope/v1';
const CONTEXT_SCHEMA = 'product.tenant/server-context/v1';
const OWNERSHIP_SCHEMA = 'product.tenant/object-ownership/v1';
const FAMILIES = Object.freeze(['data', 'storage', 'prompts', 'reports', 'work']);
const ACTIONS = Object.freeze(['read', 'write']);
const HUMAN_PERMISSIONS = Object.freeze([
  'data:read', 'data:write', 'storage:read', 'storage:write',
  'prompts:read', 'reports:read', 'work:read'
]);
const SERVICE_PERMISSIONS = Object.freeze(['data:read']);
const FEATURE_FLAGS = Object.freeze({multi_membership: false, multi_location: false, maximum_memberships: 1, maximum_locations: 1});
const ID = /^[a-z][a-z0-9._:-]{2,63}$/;
const HASH = /^[0-9a-f]{64}$/;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

class TenantDeniedError extends ContractDeniedError {
  constructor(code) { super(code); this.name = 'TenantDeniedError'; this.code = code; }
}
const deny = code => { throw new TenantDeniedError(code); };
function exact(value, keys, code) {
  if (!plain(value)) deny(code);
  const actual = Reflect.ownKeys(value);
  if (actual.length !== keys.length || actual.some(key => typeof key !== 'string' || !keys.includes(key))) deny(code);
  for (const key of actual) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) deny(code);
  }
}
function safeId(value, code) { if (typeof value !== 'string' || !ID.test(value)) deny(code); return value; }
function safeHash(value, code) { if (typeof value !== 'string' || !HASH.test(value)) deny(code); return value; }
function safeInteger(value, code) { if (!Number.isSafeInteger(value) || value < 1) deny(code); return value; }
function snapshot(value, code = 'role_denied') {
  const copy = (item, seen, depth) => {
    if (depth > 8) deny(code);
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'string') { if (item.length > 128) deny(code); return item; }
    if (typeof item === 'number') { if (!Number.isSafeInteger(item)) deny(code); return item; }
    if (typeof item !== 'object' || seen.has(item)) deny(code);
    const array = Array.isArray(item);
    const proto = Object.getPrototypeOf(item);
    if (proto !== (array ? Array.prototype : Object.prototype) && proto !== null) deny(code);
    seen.add(item);
    try {
      const keys = Reflect.ownKeys(item);
      if (keys.length > 32 || (array && (keys.length !== item.length + 1 || keys.at(-1) !== 'length'))) deny(code);
      const result = array ? [] : {};
      for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key)) deny(code);
        if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length)) deny(code);
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) deny(code);
        Object.defineProperty(result, key, {value: copy(descriptor.value, seen, depth + 1), enumerable: true, writable: true, configurable: true});
      }
      return result;
    } finally { seen.delete(item); }
  };
  return copy(value, new Set(), 0);
}
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}
function validateTarget(value) {
  exact(value, ['tenant_id', 'family', 'action', 'object_id'], 'cross_tenant_reference');
  safeId(value.tenant_id, 'unknown_tenant');
  if (!FAMILIES.includes(value.family) || !ACTIONS.includes(value.action)) deny('role_denied');
  safeId(value.object_id, 'cross_tenant_reference');
  return value;
}
function validateServerContext(value) {
  exact(value, ['schema_version', 'principal_kind', 'principal_ref_sha256', 'identity_evidence_digest',
    'tenant_id', 'tenant_status', 'context_version', 'membership_id', 'membership_version',
    'role', 'service_class', 'permissions', 'feature_flags', 'expires_at'], 'role_denied');
  if (value.schema_version !== CONTEXT_SCHEMA || !['human', 'product_service'].includes(value.principal_kind)) deny('role_denied');
  safeHash(value.principal_ref_sha256, 'role_denied');
  safeHash(value.identity_evidence_digest, 'role_denied');
  safeId(value.tenant_id, 'unknown_tenant');
  if (value.tenant_status !== 'active') deny('unknown_tenant');
  safeInteger(value.context_version, 'role_denied');
  safeInteger(value.expires_at, 'role_denied');
  exact(value.feature_flags, Object.keys(FEATURE_FLAGS), 'role_denied');
  if (Object.entries(FEATURE_FLAGS).some(([key, expected]) => value.feature_flags[key] !== expected)) deny('role_denied');
  if (!Array.isArray(value.permissions) || value.permissions.length > 10
    || new Set(value.permissions).size !== value.permissions.length
    || value.permissions.some(item => typeof item !== 'string' || !FAMILIES.some(family => ACTIONS.some(action => item === `${family}:${action}`)))) deny('role_denied');
  if (value.principal_kind === 'human') {
    safeId(value.membership_id, 'no_membership');
    safeInteger(value.membership_version, 'no_membership');
    if (value.role !== 'restaurant_owner' || value.service_class !== null) deny('role_denied');
  } else if (value.membership_id !== null || value.membership_version !== null || value.role !== null
    || !['identity_reader', 'identity_verifier'].includes(value.service_class)) deny('service_scope_denied');
  return value;
}
function validateObjectOwnership(value) {
  exact(value, ['schema_version', 'tenant_id', 'family', 'object_id', 'status',
    'ownership_version', 'context_version', 'expires_at'], 'cross_tenant_reference');
  if (value.schema_version !== OWNERSHIP_SCHEMA) deny('cross_tenant_reference');
  safeId(value.tenant_id, 'cross_tenant_reference');
  if (!FAMILIES.includes(value.family)) deny('cross_tenant_reference');
  safeId(value.object_id, 'cross_tenant_reference');
  if (value.status !== 'active') deny('cross_tenant_reference');
  safeInteger(value.ownership_version, 'cross_tenant_reference');
  safeInteger(value.context_version, 'cross_tenant_reference');
  safeInteger(value.expires_at, 'cross_tenant_reference');
  return value;
}

return {exact,safeHash,safeId,safeInteger,snapshot,freeze};})();
const Intake = (() => {
const {exact,safeHash,safeId,safeInteger,snapshot,freeze} = Tenant;
const AUTHORITY_SCHEMA = 'product.intake/authority/v1';
const INTENT_SCHEMA = 'product.intake/intent/v1';
const SESSION_SCHEMA = 'product.intake/session/v1';
const OBSERVATION_SCHEMA = 'product.intake/object-observation/v1';
const VERIFIED_OBJECT_SCHEMA = 'product.intake/verified-object/v1';
const MEDIA_EVIDENCE_SCHEMA = 'product.media/original/v1';
const RIGHTS_ELIGIBILITY_SCHEMA = 'product.intake/rights-eligibility/v1';
const RECEIPT_SCHEMA = 'product.intake/receipt/v1';
const SESSION_STATES = Object.freeze(['PENDING', 'ABORTED', 'FAILED', 'ACCEPTED', 'UNKNOWN_EFFECT']);
const EFFECT_STATES = Object.freeze(['PENDING', 'COMMITTED', 'FAILED', 'UNKNOWN_EFFECT']);
const ACTOR_KINDS = Object.freeze(['human', 'product_service']);
const DENIAL_CODES = Object.freeze([
  'malformed_request', 'authority_denied', 'cross_tenant_reference', 'principal_mismatch',
  'wrong_purpose', 'limit_exceeded', 'version_mismatch', 'session_expired',
  'session_aborted', 'session_failed', 'object_incomplete', 'object_mismatch',
  'dependency_denied', 'replay_conflict', 'unknown_effect', 'component_failure'
]);

class IntakeDeniedError extends ContractDeniedError {
  constructor(code) { super(code); this.name = 'IntakeDeniedError'; this.code = code; }
}

const deny = code => { throw new IntakeDeniedError(code); };
const sha256 = hashBytes;

function canonical(value) {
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

const digest = value => sha256(canonical(value));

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

function validateActor(value) {
  const row = snapshot(value, 'malformed_request');
  exact(row, ['kind', 'ref_sha256'], 'malformed_request');
  if (!ACTOR_KINDS.includes(row.kind)) deny('authority_denied');
  safeHash(row.ref_sha256, 'authority_denied');
  return freeze(row);
}

function validateIntent(value) {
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

function validateAuthority(value, {tenantId, actor, purpose, now}) {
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

async function validateSession(value) {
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
  if (row.intent_sha256 !== await digest(row.intent)) deny('object_mismatch');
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

function validateObservation(value) {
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

async function validateVerifiedObject(value) {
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
  if (await digest(basis) !== verification_ref_sha256) deny('object_mismatch');
  return freeze(row);
}

function validateRightsEligibility(value, {tenantId, componentRef, purpose, now}) {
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

function publicResult(value) {
  return freeze(snapshot(value, 'component_failure'));
}



return {canonical,digest,validateSession,validateIntent,validateVerifiedObject,validateAuthority,validateRightsEligibility,RECEIPT_SCHEMA,deny};})();
const Receipt = (() => {
const {canonical,digest,validateVerifiedObject,RECEIPT_SCHEMA,deny}=Intake; const {freeze,safeHash,safeId,safeInteger,snapshot}=Tenant;
async function buildReceipt({session, objects, mediaEvidence, rightsEvidence, acceptedAt}) {
  const verified = (await Promise.all(objects.map(validateVerifiedObject))).sort((a, b) => a.slot - b.slot);
  if (verified.length !== session.intent.object_count) deny('object_incomplete');
  if (mediaEvidence.length !== verified.length || rightsEvidence.length !== verified.length) {
    deny('dependency_denied');
  }
  const object_records = verified.map((object, index) => {
    const media = mediaEvidence[index];
    const rights = rightsEvidence[index];
    if (media.content_sha256 !== object.content_sha256 || media.byte_length !== object.byte_length
      || media.media_type !== object.media_type || media.object_id !== object.object_id) {
      deny('dependency_denied');
    }
    return freeze({
      slot: object.slot,
      object_id: object.object_id,
      storage_provider_id: object.storage_provider_id,
      storage_object_id: object.storage_object_id,
      storage_version: object.storage_version,
      storage_locator_sha256: object.storage_locator_sha256,
      byte_length: object.byte_length,
      media_type: object.media_type,
      content_sha256: object.content_sha256,
      verification_ref_sha256: object.verification_ref_sha256,
      original_ref_sha256: media.original_ref_sha256,
      rights_authority_ref_sha256: rights.authority_ref_sha256,
      rights_ledger_revision: rights.ledger_revision
    });
  });
  const basis = {
    schema_version: RECEIPT_SCHEMA,
    tenant_id: session.tenant_id,
    session_id: session.session_id,
    session_version: session.version,
    principal_kind: session.principal_kind,
    principal_ref_sha256: session.principal_ref_sha256,
    purpose: session.purpose,
    intent_sha256: session.intent_sha256,
    authority_ref_sha256: session.authority_ref_sha256,
    authority_version: session.authority_version,
    accepted_at: acceptedAt,
    object_records
  };
  return validateReceipt({...basis, receipt_id: await digest(basis)});
}

async function validateReceipt(value) {
  const row = snapshot(value, 'dependency_denied');
  const keys = ['schema_version', 'tenant_id', 'session_id', 'session_version', 'principal_kind',
    'principal_ref_sha256', 'purpose', 'intent_sha256', 'authority_ref_sha256',
    'authority_version', 'accepted_at', 'object_records', 'receipt_id'];
  if (!row || typeof row !== 'object' || Array.isArray(row)
    || Reflect.ownKeys(row).length !== keys.length
    || Reflect.ownKeys(row).some(key => typeof key !== 'string' || !keys.includes(key))) {
    deny('dependency_denied');
  }
  if (row.schema_version !== RECEIPT_SCHEMA) deny('version_mismatch');
  for (const key of ['tenant_id', 'session_id', 'purpose']) safeId(row[key], 'dependency_denied');
  if (!['human', 'product_service'].includes(row.principal_kind)) deny('dependency_denied');
  for (const key of ['principal_ref_sha256', 'intent_sha256', 'authority_ref_sha256', 'receipt_id']) {
    safeHash(row[key], 'dependency_denied');
  }
  for (const key of ['session_version', 'authority_version', 'accepted_at']) {
    safeInteger(row[key], 'dependency_denied');
  }
  if (!Array.isArray(row.object_records) || row.object_records.length < 1 || row.object_records.length > 16) {
    deny('object_incomplete');
  }
  const objectKeys = ['slot', 'object_id', 'storage_provider_id', 'storage_object_id',
    'storage_version', 'storage_locator_sha256', 'byte_length', 'media_type', 'content_sha256',
    'verification_ref_sha256', 'original_ref_sha256', 'rights_authority_ref_sha256',
    'rights_ledger_revision'];
  row.object_records = row.object_records.map((object, index) => {
    if (!object || typeof object !== 'object' || Array.isArray(object)
      || Reflect.ownKeys(object).length !== objectKeys.length
      || Reflect.ownKeys(object).some(key => typeof key !== 'string' || !objectKeys.includes(key))) {
      deny('dependency_denied');
    }
    if (object.slot !== index + 1) deny('object_mismatch');
    for (const key of ['object_id', 'storage_provider_id', 'storage_object_id', 'storage_version']) {
      safeId(object[key], 'object_mismatch');
    }
    for (const key of ['storage_locator_sha256', 'content_sha256', 'verification_ref_sha256',
      'original_ref_sha256', 'rights_authority_ref_sha256']) safeHash(object[key], 'object_mismatch');
    safeInteger(object.byte_length, 'object_mismatch');
    safeInteger(object.rights_ledger_revision, 'dependency_denied');
    if (typeof object.media_type !== 'string' || object.media_type.length > 96) deny('object_mismatch');
    return object;
  });
  const {receipt_id, ...basis} = row;
  if (await digest(basis) !== receipt_id) deny('dependency_denied');
  return freeze(row);
}

const receiptCanonical = async receipt => canonical(await validateReceipt(receipt));

return {buildReceipt,validateReceipt,receiptCanonical};})();
const Outbox = (() => {
const AUTHORITY_SCHEMA = 'product.outbox/authority/v1';
const TRANSACTION_EVIDENCE_SCHEMA = 'product.outbox/transaction-evidence/v1';
const PAYLOAD_SCHEMA = 'product.outbox/payload/v1';
const REQUEST_SCHEMA = 'product.outbox/emit-request/v1';
const EVENT_SCHEMA = 'product.outbox/event/v1';
const SUPPORTED_EVENTS = Object.freeze({
  'intake.receipt.committed': Object.freeze({event_version: 1, payload_version: 1})
});
const TRANSACTION_STATES = Object.freeze([
  'PENDING', 'COMMITTED', 'ABORTED', 'FAILED', 'ROLLED_BACK', 'UNKNOWN_EFFECT'
]);
const CLAIM_STATES = Object.freeze([
  'UNCLAIMED', 'CLAIMED', 'UNKNOWN_EFFECT', 'DEAD_LETTERED'
]);
const DENIAL_CODES = Object.freeze([
  'malformed_request', 'authority_denied', 'cross_tenant_reference',
  'principal_mismatch', 'version_mismatch', 'unsupported_event', 'commit_required',
  'commit_evidence_stale', 'commit_evidence_forged', 'receipt_mismatch',
  'transaction_mismatch', 'replay_conflict', 'correlation_conflict',
  'serialization_failure', 'claim_conflict', 'unknown_effect', 'terminal_state',
  'component_failure'
]);

const ID = /^[a-z][a-z0-9._:-]{2,127}$/u;
const KEY = /^[a-z0-9][a-z0-9._:-]{7,127}$/u;
const HASH = /^[0-9a-f]{64}$/u;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

class OutboxDeniedError extends ContractDeniedError {
  constructor(code) {
    super(code);
    this.name = 'OutboxDeniedError';
    this.code = code;
  }
}

const deny = code => { throw new OutboxDeniedError(code); };
const sha256 = hashBytes;

function dataDescriptor(value, key, code) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable
    || typeof descriptor.get === 'function' || typeof descriptor.set === 'function') deny(code);
  return descriptor.value;
}

function snapshot(value, code = 'malformed_request') {
  const copy = (item, seen, depth) => {
    if (depth > 16) deny(code);
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'string') {
      if (item.length > 131072) deny(code);
      return item;
    }
    if (typeof item === 'number') {
      if (!Number.isSafeInteger(item)) deny(code);
      return item;
    }
    if (typeof item !== 'object' || seen.has(item)) deny(code);
    const array = Array.isArray(item);
    const proto = Object.getPrototypeOf(item);
    if (proto !== (array ? Array.prototype : Object.prototype) && proto !== null) deny(code);
    seen.add(item);
    try {
      const keys = Reflect.ownKeys(item);
      if (keys.length > 128 || (array && (keys.length !== item.length + 1 || keys.at(-1) !== 'length'))) {
        deny(code);
      }
      const result = array ? [] : {};
      for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || /[\u0000-\u001f\u007f]/u.test(key)
          || ['__proto__', 'constructor', 'prototype'].includes(key)) deny(code);
        if (array && (!/^(0|[1-9]\d*)$/u.test(key) || Number(key) >= item.length)) deny(code);
        Object.defineProperty(result, key, {
          value: copy(dataDescriptor(item, key, code), seen, depth + 1),
          enumerable: true, writable: true, configurable: true
        });
      }
      return result;
    } finally {
      seen.delete(item);
    }
  };
  return copy(value, new Set(), 0);
}

function exact(value, keys, code = 'malformed_request') {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) deny(code);
  const actual = Reflect.ownKeys(value);
  if (actual.length !== keys.length
    || actual.some(key => typeof key !== 'string' || !keys.includes(key))) deny(code);
  for (const key of actual) dataDescriptor(value, key, code);
  return value;
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

function canonical(value) {
  const walk = (item, seen) => {
    if (item === null || typeof item === 'boolean' || typeof item === 'string') {
      return JSON.stringify(item);
    }
    if (typeof item === 'number') {
      if (!Number.isSafeInteger(item)) deny('serialization_failure');
      return JSON.stringify(item);
    }
    if (typeof item !== 'object' || seen.has(item)) deny('serialization_failure');
    const array = Array.isArray(item);
    const proto = Object.getPrototypeOf(item);
    if (proto !== (array ? Array.prototype : Object.prototype) && proto !== null) {
      deny('serialization_failure');
    }
    seen.add(item);
    try {
      const keys = Reflect.ownKeys(item);
      if (keys.some(key => typeof key !== 'string')) deny('serialization_failure');
      if (array) {
        if (keys.length !== item.length + 1 || keys.at(-1) !== 'length') deny('serialization_failure');
        return `[${item.map((_, index) => walk(dataDescriptor(item, String(index),
          'serialization_failure'), seen)).join(',')}]`;
      }
      const sorted = [...keys].sort();
      return `{${sorted.map(key => `${JSON.stringify(key)}:${walk(dataDescriptor(item, key,
        'serialization_failure'), seen)}`).join(',')}}`;
    } finally {
      seen.delete(item);
    }
  };
  return walk(value, new Set());
}

const digest = value => sha256(canonical(value));

function safeId(value, code = 'malformed_request') {
  if (typeof value !== 'string' || !ID.test(value) || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

function safeKey(value, code = 'malformed_request') {
  if (typeof value !== 'string' || !KEY.test(value) || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

function safeHash(value, code = 'malformed_request') {
  if (typeof value !== 'string' || !HASH.test(value)) deny(code);
  return value;
}

function safeInteger(value, code = 'malformed_request') {
  if (!Number.isSafeInteger(value) || value < 1) deny(code);
  return value;
}

function boundedText(value, code = 'malformed_request', max = 128) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max
    || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

async function validatePayload(value) {
  const row = snapshot(value, 'serialization_failure');
  exact(row, ['schema_version', 'encoding', 'bytes_base64', 'byte_length', 'sha256', 'version'],
    'serialization_failure');
  if (row.schema_version !== PAYLOAD_SCHEMA) deny('version_mismatch');
  if (row.encoding !== 'base64' || typeof row.bytes_base64 !== 'string'
    || row.bytes_base64.length < 4 || row.bytes_base64.length > 87384
    || !BASE64.test(row.bytes_base64)) deny('serialization_failure');
  safeInteger(row.byte_length, 'serialization_failure');
  if (row.byte_length > 65536) deny('serialization_failure');
  safeHash(row.sha256, 'serialization_failure');
  safeInteger(row.version, 'version_mismatch');
  let bytes;
  try { bytes = decodeBase64(row.bytes_base64); } catch { deny('serialization_failure'); }
  if (bytes.length !== row.byte_length || encodeBase64(bytes) !== row.bytes_base64
    || await sha256(bytes) !== row.sha256) deny('serialization_failure');
  return freeze(row);
}

function validateAuthority(value, {tenantId, now}) {
  const row = snapshot(value, 'authority_denied');
  exact(row, ['schema_version', 'decision', 'tenant_id', 'principal_kind',
    'principal_ref_sha256', 'action', 'authority_version', 'source_ref_sha256',
    'evaluated_at', 'expires_at'], 'authority_denied');
  if (row.schema_version !== AUTHORITY_SCHEMA || row.decision !== 'allow'
    || row.action !== 'outbox:append') deny('authority_denied');
  safeId(row.tenant_id, 'cross_tenant_reference');
  if (!['human', 'product_service'].includes(row.principal_kind)) deny('authority_denied');
  safeHash(row.principal_ref_sha256, 'authority_denied');
  safeInteger(row.authority_version, 'authority_denied');
  safeHash(row.source_ref_sha256, 'authority_denied');
  safeInteger(row.evaluated_at, 'authority_denied');
  safeInteger(row.expires_at, 'authority_denied');
  if (row.tenant_id !== tenantId) deny('cross_tenant_reference');
  if (row.evaluated_at > now || row.expires_at <= now) deny('authority_denied');
  return freeze(row);
}

async function validateTransactionEvidence(value, {now}) {
  const row = snapshot(value, 'commit_required');
  exact(row, ['schema_version', 'state', 'tenant_id', 'transaction_id',
    'transaction_version', 'receipt_id', 'principal_kind', 'principal_ref_sha256',
    'correlation_id', 'payload_sha256', 'commit_ref_sha256', 'committed_at',
    'verified_at', 'expires_at', 'evidence_ref_sha256'], 'commit_required');
  if (row.schema_version !== TRANSACTION_EVIDENCE_SCHEMA) deny('version_mismatch');
  if (!TRANSACTION_STATES.includes(row.state)) deny('version_mismatch');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.transaction_id, 'transaction_mismatch');
  safeInteger(row.transaction_version, 'transaction_mismatch');
  safeHash(row.receipt_id, 'receipt_mismatch');
  if (!['human', 'product_service'].includes(row.principal_kind)) deny('principal_mismatch');
  safeHash(row.principal_ref_sha256, 'principal_mismatch');
  safeId(row.correlation_id, 'transaction_mismatch');
  safeHash(row.payload_sha256, 'transaction_mismatch');
  safeHash(row.commit_ref_sha256, 'commit_evidence_forged');
  safeInteger(row.committed_at, 'commit_evidence_stale');
  safeInteger(row.verified_at, 'commit_evidence_stale');
  safeInteger(row.expires_at, 'commit_evidence_stale');
  safeHash(row.evidence_ref_sha256, 'commit_evidence_forged');
  const {evidence_ref_sha256, ...basis} = row;
  if (await digest(basis) !== evidence_ref_sha256) deny('commit_evidence_forged');
  if (row.state === 'UNKNOWN_EFFECT') deny('unknown_effect');
  if (row.state !== 'COMMITTED') deny('commit_required');
  if (row.committed_at > now || row.verified_at > now || row.expires_at <= now
    || row.expires_at <= row.verified_at) deny('commit_evidence_stale');
  return freeze(row);
}

async function validateEmitRequest(value) {
  const row = snapshot(value, 'malformed_request');
  exact(row, ['schema_version', 'identity_evidence', 'tenant_id', 'receipt',
    'transaction_id', 'transaction_version', 'correlation_id', 'event_name',
    'event_version', 'payload', 'idempotency_key', 'now'], 'malformed_request');
  if (row.schema_version !== REQUEST_SCHEMA) deny('version_mismatch');
  boundedText(row.identity_evidence, 'authority_denied', 256);
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.transaction_id, 'transaction_mismatch');
  safeInteger(row.transaction_version, 'transaction_mismatch');
  safeId(row.correlation_id, 'transaction_mismatch');
  safeId(row.event_name, 'unsupported_event');
  safeInteger(row.event_version, 'version_mismatch');
  row.payload = await validatePayload(row.payload);
  safeKey(row.idempotency_key, 'malformed_request');
  safeInteger(row.now, 'malformed_request');
  const supported = SUPPORTED_EVENTS[row.event_name];
  if (!supported) deny('unsupported_event');
  if (supported.event_version !== row.event_version
    || supported.payload_version !== row.payload.version) deny('version_mismatch');
  return freeze(row);
}

return {canonical,digest,freeze,PAYLOAD_SCHEMA,REQUEST_SCHEMA,TRANSACTION_EVIDENCE_SCHEMA,EVENT_SCHEMA,SUPPORTED_EVENTS,sha256,safeHash,safeId,safeInteger,safeKey,snapshot,exact,validatePayload,deny};})();
const Event = (() => {
const {validateReceipt,receiptCanonical}=Receipt; const {canonical,digest,freeze,EVENT_SCHEMA,PAYLOAD_SCHEMA,SUPPORTED_EVENTS,sha256,safeHash,safeId,safeInteger,safeKey,snapshot,exact,validatePayload,deny}=Outbox;
const EVENT_KEYS = [
  'schema_version', 'event_id', 'tenant_id', 'event_name', 'event_version',
  'payload_schema_version', 'payload_version', 'payload_encoding', 'payload_bytes_base64',
  'payload_byte_length', 'payload_sha256', 'receipt_schema_version', 'receipt_id',
  'receipt_sha256', 'transaction_id', 'transaction_version',
  'transaction_evidence_ref_sha256', 'commit_ref_sha256', 'committed_at',
  'principal_kind', 'principal_ref_sha256', 'authority_ref_sha256',
  'authority_version', 'correlation_id', 'idempotency_key', 'logical_state',
  'future_job_creation_readback'
];

async function buildLogicalEvent({receipt, authority, transaction, request}) {
  const accepted = await validateReceipt(receipt);
  const basis = {
    schema_version: EVENT_SCHEMA,
    tenant_id: request.tenant_id,
    event_name: request.event_name,
    event_version: request.event_version,
    payload_schema_version: request.payload.schema_version,
    payload_version: request.payload.version,
    payload_encoding: request.payload.encoding,
    payload_bytes_base64: request.payload.bytes_base64,
    payload_byte_length: request.payload.byte_length,
    payload_sha256: request.payload.sha256,
    receipt_schema_version: accepted.schema_version,
    receipt_id: accepted.receipt_id,
    receipt_sha256: await digest(JSON.parse(await receiptCanonical(accepted))),
    transaction_id: transaction.transaction_id,
    transaction_version: transaction.transaction_version,
    transaction_evidence_ref_sha256: transaction.evidence_ref_sha256,
    commit_ref_sha256: transaction.commit_ref_sha256,
    committed_at: transaction.committed_at,
    principal_kind: authority.principal_kind,
    principal_ref_sha256: authority.principal_ref_sha256,
    authority_ref_sha256: authority.source_ref_sha256,
    authority_version: authority.authority_version,
    correlation_id: request.correlation_id,
    idempotency_key: request.idempotency_key,
    logical_state: 'CLAIMABLE',
    future_job_creation_readback: 'NOT_RUN_ABSENT'
  };
  return validateLogicalEvent({...basis, event_id: await digest(basis)});
}

async function validateLogicalEvent(value) {
  const row = snapshot(value, 'serialization_failure');
  exact(row, EVENT_KEYS, 'serialization_failure');
  if (row.schema_version !== EVENT_SCHEMA) deny('version_mismatch');
  safeHash(row.event_id, 'serialization_failure');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.event_name, 'unsupported_event');
  safeInteger(row.event_version, 'version_mismatch');
  const supported = SUPPORTED_EVENTS[row.event_name];
  if (!supported) deny('unsupported_event');
  const payload = await validatePayload({
    schema_version: row.payload_schema_version,
    encoding: row.payload_encoding,
    bytes_base64: row.payload_bytes_base64,
    byte_length: row.payload_byte_length,
    sha256: row.payload_sha256,
    version: row.payload_version
  });
  if (payload.schema_version !== PAYLOAD_SCHEMA) deny('version_mismatch');
  if (supported.event_version !== row.event_version
    || supported.payload_version !== payload.version) deny('version_mismatch');
  if (row.receipt_schema_version !== 'product.intake/receipt/v1') deny('version_mismatch');
  for (const key of ['receipt_id', 'receipt_sha256', 'transaction_evidence_ref_sha256',
    'commit_ref_sha256', 'principal_ref_sha256', 'authority_ref_sha256']) safeHash(row[key]);
  safeId(row.transaction_id, 'transaction_mismatch');
  safeInteger(row.transaction_version, 'transaction_mismatch');
  safeInteger(row.committed_at, 'commit_evidence_stale');
  if (!['human', 'product_service'].includes(row.principal_kind)) deny('principal_mismatch');
  safeInteger(row.authority_version, 'authority_denied');
  safeId(row.correlation_id, 'transaction_mismatch');
  safeKey(row.idempotency_key, 'malformed_request');
  if (row.logical_state !== 'CLAIMABLE'
    || row.future_job_creation_readback !== 'NOT_RUN_ABSENT') deny('serialization_failure');
  const {event_id, ...basis} = row;
  if (await digest(basis) !== event_id) deny('serialization_failure');
  return freeze(row);
}


return {buildLogicalEvent,validateLogicalEvent};})();
const Intent = (() => {
const {validateReceipt}=Receipt; const {canonical,digest,freeze,PAYLOAD_SCHEMA,REQUEST_SCHEMA,TRANSACTION_EVIDENCE_SCHEMA,sha256}=Outbox;
// Deterministic receipt-derived work description, never an assertion of processing.
async function intakeIntent(receipt) {
  const accepted = await validateReceipt(receipt);
  const bytes = new TextEncoder().encode(canonical({schema_version: 'product.intake/processing-intent/v1',
    tenant_id: accepted.tenant_id, receipt_id: accepted.receipt_id}));
  const payload = {schema_version: PAYLOAD_SCHEMA, encoding: 'base64',
    bytes_base64: encodeBase64(bytes), byte_length: bytes.length,
    sha256: await sha256(bytes), version: 1};
  const transaction_id = `intake.${accepted.receipt_id}`;
  // This lifetime is for an immutable local commit fact, never an authority grant.
  // Each dispatch resolver re-reads persisted bindings; identity stays stable.
  const basis = {schema_version: TRANSACTION_EVIDENCE_SCHEMA, state: 'COMMITTED',
    tenant_id: accepted.tenant_id, transaction_id, transaction_version: 1,
    receipt_id: accepted.receipt_id, principal_kind: accepted.principal_kind,
    principal_ref_sha256: accepted.principal_ref_sha256, correlation_id: transaction_id,
    payload_sha256: payload.sha256,
    commit_ref_sha256: await digest({schema_version: 'product.intake/local-commit/v1', receipt: accepted}),
    committed_at: accepted.accepted_at, verified_at: accepted.accepted_at, expires_at: Number.MAX_SAFE_INTEGER};
  return freeze({receipt: accepted, transaction: {...basis, evidence_ref_sha256: await digest(basis)},
    request: {schema_version: REQUEST_SCHEMA, tenant_id: accepted.tenant_id, receipt: accepted,
      transaction_id, transaction_version: 1, correlation_id: transaction_id,
      event_name: 'intake.receipt.committed', event_version: 1, payload,
      idempotency_key: transaction_id}});
}

return {intakeIntent};})();

const {canonical, digest, exact, safeKey, safeHash, snapshot} = Outbox;
const TENANT = 'synthetic.restaurant';
const CAP = 200000;
const KIND = 'original-bytes-sha256/v1';
const FIXTURES = Object.freeze([
 Object.freeze({id:'sample.one', label:'Synthetic byte sample A', hex:'89504e470d0a1a0a00010203040506070809', media_type:'image/png'}),
 Object.freeze({id:'sample.two', label:'Synthetic byte sample B', hex:'89504e470d0a1a0a09080706050403020100', media_type:'image/png'}),
 ...IMAGE_FIXTURES
]);
const bytesOf = f => Uint8Array.from(f.hex.match(/../g), h => parseInt(h,16));
class DemoError extends Error { constructor(code,status=409) { super(code); this.code=code; this.status=status; } }
const fail = (code,status) => {throw new DemoError(code,status);};
const nowSeconds = () => Math.floor(Date.now()/1000);
async function assertSyntheticAuthority(owner, action) {
 const at=nowSeconds(); safeHash(owner,'principal_mismatch');
 const actor={kind:'human',ref_sha256:owner};
 const grant={schema_version:'product.intake/authority/v1',decision:'allow',tenant_id:TENANT,
  principal_kind:'human',principal_ref_sha256:owner,purpose:'media.upload',authority_version:1,
  source_ref_sha256:await hashBytes('synthetic-intake-authority'),evaluated_at:at,expires_at:at+100};
 Intake.validateAuthority(grant,{tenantId:TENANT,actor,purpose:'media.upload',now:at});
 // This is a fixed SERVER fixture permission, never production Team membership.
 if(!['upload','technical-review:read','technical-review:approve','technical-review:reject'].includes(action))fail('team_authority_denied',403);
 return grant;
}

const BINDING_KEYS = ['tenant_id','session_id','receipt_id','event_id','job_id','verification_result_id','review_id'];
function fixture(id) { const f=FIXTURES.find(f=>f.id===id); if(!f) fail('unknown_synthetic_sample',400); return f; }
async function identity(request) {
 // Trust only Sites dispatch's documented identity headers. This Worker MUST remain owner-private.
 // A caller directly invoking this module locally does not receive authentication guarantees.
 const id=request.headers.get('oai-authenticated-user-id');
 if(!id || id.length>256 || /[\u0000-\u001f\u007f]/u.test(id)) fail('sign_in_required',401);
 return hashBytes(id);
}
function sourceBound(binding) {
 exact(binding,BINDING_KEYS);
 if(binding.tenant_id!==TENANT) fail('cross_tenant_reference',403);
 Tenant.safeId(binding.session_id,'malformed_request');
 for(const key of BINDING_KEYS.slice(2)) safeHash(binding[key]);
 return binding;
}
async function boundedBytes(stream,cap=CAP) {
 if(!stream) return new Uint8Array();
 const reader=stream.getReader(),chunks=[]; let size=0;
 try {for(;;) {const part=await reader.read(); if(part.done) break;
  size+=part.value.byteLength; if(size>cap) {await reader.cancel(); fail('limit_exceeded',413);} chunks.push(part.value);
 }} finally {reader.releaseLock();}
 const bytes=new Uint8Array(size); let offset=0; for(const part of chunks) {bytes.set(part,offset);offset+=part.byteLength;} return bytes;
}
async function readObject(bucket,key,f,expectedVersion) {
 const object=await bucket.get(key);
 if(!object?.body) fail('object_missing');
 if(object.size>CAP || object.size!==bytesOf(f).length) {await object.body.cancel();fail('object_mismatch');}
 const bytes=await boundedBytes(object.body);
 const hash=await hashBytes(bytes);
 if(bytes.length!==object.size || hash!==await hashBytes(bytesOf(f)) || object.httpMetadata?.contentType!==f.media_type) fail('object_mismatch');
 if(expectedVersion && object.version!==expectedVersion) fail('storage_version_changed');
 return {hash,byte_length:bytes.length,version:object.version,etag:object.etag};
}
function database(env) {
 if(!env.DB?.prepare || !env.DB?.batch || !env.BUCKET?.get || !env.BUCKET?.put) fail('storage_not_configured',503);
 // All operations use the primary by default; a fresh primary session avoids stale replica admission.
 return env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
}
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const first=(db,sql,...args)=>stmt(db,sql,...args).first();
const all=async(db,sql,...args)=>(await stmt(db,sql,...args).all()).results;
function guard(db,condition,args,token) {
 return stmt(db,`INSERT INTO demo_guards(token,ok) SELECT ?,CASE WHEN (${condition}) THEN 1 ELSE 0 END`,token,...args);
}
const clearGuard=(db,token)=>stmt(db,'DELETE FROM demo_guards WHERE token = ?',token);
async function signedRecord(basis,key) {return {...basis,[key]:await digest(basis)};}
async function checkSigned(record,key) {const {[key]:hash,...basis}=record; safeHash(hash); if(hash!==await digest(basis)) fail('binding_mismatch');return record;}
async function sessionFor(owner,operation,f,at) {
 const operationHash=await digest({owner,operation});
 const session_id='session.'+operationHash.slice(0,48), object_id='original.'+operationHash.slice(0,48);
 const key='synthetic/'+operationHash+'/'+await hashBytes(bytesOf(f));
 const intent=Intake.validateIntent({schema_version:'product.intake/intent/v1',purpose:'media.upload',object_count:1,
 max_object_bytes:CAP,allowed_media_types:f.media_type==='image/png'?['image/png']:['image/jpeg'],session_ttl_seconds:600,version:1});
 const session=await Intake.validateSession({schema_version:'product.intake/session/v1',session_id,tenant_id:TENANT,
 principal_kind:'human',principal_ref_sha256:owner,purpose:'media.upload',intent,intent_sha256:await digest(intent),
 authority_ref_sha256:await hashBytes('synthetic-intake-authority'),authority_version:1,issued_at:at,expires_at:at+600,
 version:1,state:'PENDING',slots:[{slot:1,object_id,storage_locator_sha256:await hashBytes(key)}]});
 return {session,key};
}
async function buildRecords(session,object,f,at) {
 const slot=session.slots[0];
 const verified=await signedRecord({schema_version:'product.intake/verified-object/v1',tenant_id:TENANT,
 session_id:session.session_id,...slot,storage_provider_id:'sites.r2',storage_object_id:slot.object_id,
 storage_version:'version.'+(await hashBytes(object.version)).slice(0,48),byte_length:object.byte_length,
 media_type:f.media_type,content_sha256:object.hash,verified_at:at,session_version:session.version},'verification_ref_sha256');
 await Intake.validateVerifiedObject(verified);
 const original=await signedRecord({schema_version:'product.media/original/v1',tenant_id:TENANT,
 object_id:slot.object_id,object_ref_sha256:await hashBytes(`${TENANT}/media/${slot.object_id}`),content_sha256:object.hash,
 byte_length:object.byte_length,media_type:f.media_type,ingestion_evidence_ref_sha256:verified.verification_ref_sha256,
 version:1,recorded_at:at},'original_ref_sha256');
 const rights={schema_version:'product.intake/rights-eligibility/v1',contract:'ARCH-RIGHTS',decision:'eligible',
 tenant_id:TENANT,component_ref_sha256:original.original_ref_sha256,purpose:'media.upload',ledger_revision:1,
 authority_ref_sha256:await hashBytes('synthetic-rights'),evaluated_at:at,expires_at:at+100};
 Intake.validateRightsEligibility(rights,{tenantId:TENANT,componentRef:original.original_ref_sha256,purpose:'media.upload',now:at});
 const receipt=await Receipt.buildReceipt({session,objects:[verified],mediaEvidence:[original],rightsEvidence:[rights],acceptedAt:at});
 const intent=await Intent.intakeIntent(receipt);
 const event=await Event.buildLogicalEvent({receipt,authority:{principal_kind:'human',principal_ref_sha256:session.principal_ref_sha256,
 source_ref_sha256:session.authority_ref_sha256,authority_version:1},transaction:intent.transaction,request:intent.request});
 const job_id=await digest({event_id:event.event_id,kind:KIND});
 const result=await signedRecord({schema_version:'product.processing/byte-verification/v1',kind:KIND,job_id,
 event_id:event.event_id,receipt_id:receipt.receipt_id,tenant_id:TENANT,byte_integrity:'VERIFIED',
 format_validation:'NOT_PERFORMED',content_review:'NOT_PERFORMED',objects:[{object_id:slot.object_id,
 original_ref_sha256:original.original_ref_sha256,content_sha256:object.hash,byte_length:object.byte_length,
 declared_media_type:f.media_type}]},'result_id');
 const review=await signedRecord({schema_version:'product.team/technical-review/v1',tenant_id:TENANT,job_id,
 event_id:event.event_id,receipt_id:receipt.receipt_id,verification_result_id:result.result_id,
 status:'AWAITING_HUMAN_CONTENT_REVIEW',kind:'TECHNICAL_BYTE_VERIFICATION',
 label:'Original bytes verified; human and content review still required',marketing_content:'NOT_CREATED',publication_approval:'NOT_GRANTED'},'review_id');
 const binding={tenant_id:TENANT,session_id:session.session_id,receipt_id:receipt.receipt_id,event_id:event.event_id,
 job_id,verification_result_id:result.result_id,review_id:review.review_id};
 return {binding,receipt,intent,event,result,review,original,verified,r2_version:object.version,verification_attempt:1};
}
async function upload(env,owner,operation,sampleId,bytes) {
 await assertSyntheticAuthority(owner,'upload');
 safeKey(operation); const f=fixture(sampleId),hash=await hashBytes(bytes);
 if(bytes.length>CAP || bytes.length!==bytesOf(f).length || hash!==await hashBytes(bytesOf(f))) fail('only_bundled_synthetic_bytes_allowed',400);
 const db=database(env),payload=await digest({sample_id:f.id,content_sha256:hash,byte_length:bytes.length});
 let row=await first(db,'SELECT * FROM demo_sessions WHERE owner_ref = ? AND operation_id = ?',owner,operation);
 if(row && row.payload_digest!==payload) fail('replay_conflict');
 if(!row) {
  const at=nowSeconds(),{session,key}=await sessionFor(owner,operation,f,at);
  const reservationToken=crypto.randomUUID();
  try {await db.batch([guard(db,'(SELECT COUNT(*) FROM demo_sessions WHERE owner_ref=?) < 30',[owner],reservationToken),
   stmt(db,`INSERT INTO demo_sessions(session_id,owner_ref,operation_id,payload_digest,fixture_id,r2_key,state,version,created_at,session_record)
   VALUES(?,?,?,?,?,?,'PENDING',1,?,?)`,session.session_id,owner,operation,payload,f.id,key,at,canonical(session)),clearGuard(db,reservationToken)]);}
  catch { /* Winner or uncertain acknowledgement: always reconcile exact persisted payload below. */ }
  row=await first(db,'SELECT * FROM demo_sessions WHERE owner_ref = ? AND operation_id = ?',owner,operation);
  if(!row) {const count=await first(db,'SELECT COUNT(*) AS n FROM demo_sessions WHERE owner_ref=?',owner);
   if(count.n>=30)fail('synthetic_session_limit_reached',409);fail('reservation_unavailable',503);}
  if(row.payload_digest!==payload) fail('replay_conflict');
 }
 if(row.state==='ACCEPTED') return {...JSON.parse(row.result),idempotent:true};
 const session=await Intake.validateSession(JSON.parse(row.session_record));
 // Recover only the exact operation within its original session window. Expiry is not extended.
 if(nowSeconds()>=session.expires_at) fail('session_expired');
 try {
  await env.BUCKET.put(row.r2_key,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),sha256:hash,
   httpMetadata:{contentType:f.media_type},customMetadata:{synthetic:'true',session_id:row.session_id}});
 } catch {
  // Unknown put outcome must be reconciled by real readback. Never overwrite the key.
 }
 let object;
 try {object=await readObject(env.BUCKET,row.r2_key,f);} catch(error) {throw error;}
 const acceptedAt=nowSeconds();
 if(acceptedAt>=session.expires_at)fail('session_expired');
 const records=await buildRecords(session,object,f,acceptedAt);
 const token=crypto.randomUUID();
 const result={binding:records.binding,receipt:records.receipt,event:records.event,verification_attempt:1,
 r2_version:records.r2_version,synthetic:true};
 const inserts=[['receipt',records.receipt.receipt_id,records.receipt],['intent',records.receipt.receipt_id,records.intent],
 ['event',records.event.event_id,records.event],['result',records.result.result_id,records.result],
 ['review',records.review.review_id,records.review],['original',records.original.original_ref_sha256,records.original],
 ['verified',records.verified.verification_ref_sha256,records.verified]];
 try {
  await db.batch([
   guard(db,"EXISTS(SELECT 1 FROM demo_sessions WHERE session_id=? AND owner_ref=? AND payload_digest=? AND state='PENDING' AND version=1 AND session_record=? AND json_extract(session_record,'$.expires_at') > unixepoch())",
    [row.session_id,owner,payload,row.session_record],token),
   ...(f.width?[stmt(db,'INSERT INTO demo_image_permissions(session_id,owner_ref,revision,processing,internal_review,crop_resize,expires_at) VALUES(?,?,1,1,1,1,?)',row.session_id,owner,acceptedAt+3600)]:[]),
   ...inserts.map(([kind,id,record])=>stmt(db,'INSERT INTO demo_records(kind,record_id,session_id,record) VALUES(?,?,?,?)',kind,id,row.session_id,canonical(record))),
   stmt(db,"UPDATE demo_sessions SET state='ACCEPTED',version=2,binding=?,result=? WHERE session_id=?",canonical(records.binding),canonical(result),row.session_id),
   clearGuard(db,token)
  ]);
 } catch {
  const current=await first(db,'SELECT * FROM demo_sessions WHERE owner_ref=? AND operation_id=?',owner,operation);
  if(current?.payload_digest!==payload) fail('replay_conflict');
  if(current?.state==='ACCEPTED') return {...JSON.parse(current.result),idempotent:true};
  const databaseTime=await first(db,'SELECT unixepoch() AS now');
  if(nowSeconds()>=session.expires_at || databaseTime.now>=session.expires_at)fail('session_expired');
  fail('stored_but_unreceipted_retry_same_operation',503);
 }
 return {...result,idempotent:false};
}
// The deployed adapter is deliberately limited to the bundled synthetic demo.
// Sites owner identity is not a restaurant/Team membership provider.
const comparisonAdapters = new WeakSet();
const createMediaReadAccess = (resolvers = {}) => {
 // Capture each property exactly once, in the legacy adapter's order. Eligibility
 // and authorization consume the same values even when the caller uses getters.
 const {resolvePrincipal,resolveMembership,resolveObject,now}=resolvers;
 const captured=Object.freeze({resolvePrincipal,resolveMembership,resolveObject,now});
 const access=mediaReadAccessFactory({...Tenant, canonical}, captured);
 if([resolvePrincipal,resolveMembership,resolveObject].every(fn=>typeof fn==='function')
  &&(now===undefined||typeof now==='function'))comparisonAdapters.add(access);
 return access;
};
const syntheticMediaReadAccess = createMediaReadAccess({
 resolvePrincipal: ({owner}) => ({kind:'human',ref_sha256:owner}),
 resolveMembership: ({principal,tenantId}) => tenantId===TENANT ? {
  tenant_id:TENANT,principal_ref_sha256:principal.ref_sha256,membership_id:'synthetic.fixture-membership',
  role:'synthetic_fixture_reviewer',actions:['technical-review:read','preview:read'],status:'active',
  grant_revision:1,current_revision:1,expires_at:Number.MAX_SAFE_INTEGER
 } : null,
 resolveObject: async ({context:{env},principal,binding}) => {
  const row=await first(database(env),"SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED'",binding.session_id,principal.ref_sha256);
  return row?.binding ? {tenant_id:TENANT,owner_ref_sha256:principal.ref_sha256,binding:JSON.parse(row.binding)} : null;
 }
});
async function current(env,owner,binding,access,action) {
 return currentWithReadAdmission(env,owner,binding,access,action);
}
// Preview-only admission is an internal dependency; public current() cannot supply it.
async function currentWithReadAdmission(env,owner,binding,access=syntheticMediaReadAccess,action='technical-review:read',admitOriginalRead,readOriginal=true,readContext) {
 binding=Tenant.freeze(snapshot(binding));sourceBound(binding); const db=database(env);
 // The optional adapter is a server-side dependency, never parsed from an HTTP request.
 if(!access || typeof access.authorize!=='function')fail('media_read_denied',403);
 const context=readContext??{env,owner};
 const row=await first(db,"SELECT * FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED'",binding.session_id,owner);
 if(!row || row.binding!==canonical(binding)) fail('review_unavailable',404);
 const grant=await access.authorize(context,binding,action);
 const recheckAccess=()=>access.authorize(context,binding,action,grant);
 if(row.version!==2) fail('binding_mismatch');
 const rows=await all(db,'SELECT kind,record_id,record FROM demo_records WHERE session_id=?',binding.session_id);
 const records=Object.fromEntries(rows.map(r=>[r.kind,JSON.parse(r.record)]));
 if(Object.keys(records).length!==7) fail('binding_mismatch');
 await Receipt.validateReceipt(records.receipt);await Event.validateLogicalEvent(records.event);
 await Intake.validateVerifiedObject(records.verified);
 await checkSigned(records.original,'original_ref_sha256');await checkSigned(records.result,'result_id');await checkSigned(records.review,'review_id');
 const stored=JSON.parse(row.result),f=fixture(row.fixture_id);
 const acceptedAt=records.receipt.accepted_at,session=await Intake.validateSession(JSON.parse(row.session_record));
 if(acceptedAt<session.issued_at || acceptedAt>=session.expires_at)fail('binding_mismatch');
 const expected=await buildRecords(session,{
 hash:await hashBytes(bytesOf(f)),byte_length:bytesOf(f).length,version:stored.r2_version},f,acceptedAt);
 for(const key of ['receipt','intent','event','result','review','original','verified']) {
  if(canonical(records[key])!==canonical(expected[key])) fail('binding_mismatch');
 }
 if(canonical(expected.binding)!==row.binding || stored.verification_attempt!==1) fail('binding_mismatch');
 // Record identity is proven before image-rights admission. Bytes still require R2 verification.
 if(admitOriginalRead)await admitOriginalRead({db,row,f});
 await recheckAccess();
 let eligibility={state:'BLOCKED',code:'current_bytes_not_checked'};
 if(readOriginal){eligibility={state:'VERIFIED',code:null};
 try {await readObject(env.BUCKET,row.r2_key,f,stored.r2_version);} catch(error) {eligibility={state:'BLOCKED',code:error.code??'verification_unavailable'};}}
 const history=(await all(db,'SELECT record FROM demo_decisions WHERE owner_ref=? AND review_id=? ORDER BY version',owner,binding.review_id)).map(r=>JSON.parse(r.record));
 let prior=null;
 for(const d of history) {
  await checkSigned(d,'decision_id');
  if(d.version!==(prior?.version??0)+1 || d.supersedes_decision_id!==(prior?.decision_id??null)
   || BINDING_KEYS.some(k=>d[k]!==binding[k]) || d.reviewer_ref_sha256!==owner) fail('binding_mismatch');
  prior=d;
 }
 const latest=history.at(-1)??null;
 const view={binding,verification_attempt:1,decision_version:latest?.version??0,latest_decision:latest,
 current_eligibility:eligibility,technical_status:latest?.decision==='REJECT_TECHNICAL'?'TECHNICALLY_REJECTED'
 :latest?.decision==='APPROVE_TECHNICAL'&&eligibility.state==='VERIFIED'?'TECHNICALLY_APPROVED'
 :eligibility.state==='VERIFIED'?'AWAITING_TECHNICAL_DECISION':'TECHNICAL_REVIEW_BLOCKED',history,
 marketing_content:'NOT_CREATED',content_review:'NOT_PERFORMED',publication_approval:'NOT_GRANTED',synthetic_image_available:Boolean(f.width),synthetic_preview_exists:Boolean(f.width&&await first(db,'SELECT preview_id FROM demo_image_previews WHERE session_id=? AND owner_ref=?',row.session_id,owner))};
 await recheckAccess();
 return {db,row,records,view,recheckAccess,accessEvidence:grant};
}
function validDecisionReason(reason){
 return typeof reason==='string'&&reason.length<=128&&reason.trim().length>=3&&!/[\u0000-\u001f\u007f]/u.test(reason)&&/[\p{L}\p{N}]/u.test(reason);
}
async function decide(env,owner,raw) {
 const input=snapshot(raw);exact(input,['binding','expected_verification_attempt','expected_decision_version','operation_id','decision','reason']);
 sourceBound(input.binding);safeKey(input.operation_id);
 Tenant.safeInteger(input.expected_verification_attempt,'malformed_request');
 if(!Number.isSafeInteger(input.expected_decision_version)||input.expected_decision_version<0||input.expected_decision_version>=Number.MAX_SAFE_INTEGER) fail('malformed_request',400);
 if(!['APPROVE_TECHNICAL','REJECT_TECHNICAL'].includes(input.decision)) fail('malformed_request',400);
 if(typeof input.reason!=='string'||input.reason.length>128||/[\u0000-\u001f\u007f]/u.test(input.reason)||
 (input.decision==='REJECT_TECHNICAL'&&!input.reason.trim())) fail('reason_required',400);
 await assertSyntheticAuthority(owner,input.decision==='APPROVE_TECHNICAL'?'technical-review:approve':'technical-review:reject');
 const observation=await current(env,owner,input.binding),{db,row,view}=observation;
 const payload=await digest({binding:input.binding,reviewer_ref_sha256:owner,expected_verification_attempt:input.expected_verification_attempt,
 expected_decision_version:input.expected_decision_version,decision:input.decision,reason:input.reason});
 async function replay() {
  const op=await first(db,'SELECT * FROM demo_decision_operations WHERE owner_ref=? AND operation_id=?',owner,input.operation_id);
  if(!op)return null;if(op.payload_digest!==payload)fail('replay_conflict');
  const currentView=(await current(env,owner,input.binding)).view;
  const decision=currentView.history.find(d=>d.decision_id===op.decision_id);if(!decision)fail('binding_mismatch');
  return {...currentView,operation_decision:decision,idempotent:true};
 }
 const prior=await replay();if(prior)return prior;
 // Preserve exact committed legacy retries; require a reason for every new decision.
 if(!validDecisionReason(input.reason))fail('reason_required',400);
 if(input.expected_verification_attempt!==1)fail('stale_verification');
 if(input.expected_decision_version!==view.decision_version)fail('stale_decision');
 if(input.decision==='APPROVE_TECHNICAL'&&view.current_eligibility.state!=='VERIFIED')fail('current_verification_required');
 const decision=await signedRecord({schema_version:'product.team/technical-decision/v1',...input.binding,
 verification_attempt:1,version:view.decision_version+1,supersedes_decision_id:view.latest_decision?.decision_id??null,
 operation_id:input.operation_id,reviewer_ref_sha256:owner,team_authority_version:1,
 team_authority_ref_sha256:await hashBytes('synthetic-team-authority'),decision:input.decision,reason:input.reason,
 decided_at:nowSeconds(),eligibility_at_decision:view.current_eligibility,content_review:'NOT_PERFORMED',
 marketing_content:'NOT_CREATED',publication_approval:'NOT_GRANTED'},'decision_id');
 const token=crypto.randomUUID();
 try {
  await db.batch([
   guard(db,`EXISTS(SELECT 1 FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED' AND version=2 AND binding=? AND result=?)
    AND COALESCE((SELECT MAX(version) FROM demo_decisions WHERE owner_ref=? AND review_id=?),0)=?
    AND NOT EXISTS(SELECT 1 FROM demo_decision_operations WHERE owner_ref=? AND operation_id=?)`,
    [row.session_id,owner,row.binding,row.result,owner,input.binding.review_id,input.expected_decision_version,owner,input.operation_id],token),
   stmt(db,'INSERT INTO demo_decisions(decision_id,owner_ref,session_id,review_id,version,record) VALUES(?,?,?,?,?,?)',
    decision.decision_id,owner,row.session_id,decision.review_id,decision.version,canonical(decision)),
   stmt(db,'INSERT INTO demo_decision_operations(owner_ref,operation_id,payload_digest,decision_id) VALUES(?,?,?,?)',owner,input.operation_id,payload,decision.decision_id),
   clearGuard(db,token)
  ]);
 } catch {
  const recovered=await replay();if(recovered)return recovered;
  const latest=(await current(env,owner,input.binding)).view;
  if(latest.decision_version!==input.expected_decision_version)fail('stale_decision');
  fail('decision_outcome_unconfirmed_retry_same_operation',503);
 }
 return {...(await current(env,owner,input.binding)).view,operation_decision:decision,idempotent:false};
}

const {processPreview,readPreview,readPreviewEvidence}=createHostedPreview({current:currentWithReadAdmission,hashBytes,canonical,digest,exact,sourceBound,fail,fixture,boundedBytes,checkSigned,signedRecord,snapshot});

// A distinct private brand prevents assignment adapters entering the legacy Owner service.
const teamComparisonAdapters=new WeakSet();
export function createTeamMediaReadAccess(resolvers={}) {
 let captured={};
 try{const {resolvePrincipal,resolveAssignment,resolveObject,now}=resolvers;
  captured=Object.freeze({resolvePrincipal,resolveAssignment,resolveObject,now});
 }catch{/* Throwing construction is deny-only, before storage binding access. */}
 const access=teamMediaReadAccessFactory({...Tenant,canonical,hashBytes,fail},captured);
 if([captured.resolvePrincipal,captured.resolveAssignment,captured.resolveObject,captured.now].every(fn=>typeof fn==='function'))
  teamComparisonAdapters.add(access);
 return access;
}
export function createTeamMediaComparisonService({mediaReadAccess,environment}={}) {
 const access=teamComparisonAdapters.has(mediaReadAccess)?mediaReadAccess:null;
 return createMediaComparison({storedCurrent:(env,owner,binding,adapter,context)=>
  currentWithReadAdmission(env,owner,binding,adapter,'preview:read',undefined,false,context),
  readPreviewEvidence,database,first,hashBytes,canonical,fixture,boundedBytes,sourceBound,fail,
  resolveReadScope:(reader,id)=>access.resolve({reader_ref_sha256:reader},id)},access,environment);
}

// The metadata-only dependency stays private; public current() always verifies bytes.
export function createStoredMediaComparisonService({mediaReadAccess,environment} = {}) {
 return createMediaComparison({storedCurrent:(env,owner,binding,access)=>currentWithReadAdmission(env,owner,binding,access,'preview:read',undefined,false),
  readPreviewEvidence,database,first,hashBytes,canonical,fixture,boundedBytes,sourceBound,fail},
  comparisonAdapters.has(mediaReadAccess)?mediaReadAccess:null,environment);
}

// Only this factory supplies the private validated comparison capture. Team adapters do not qualify.
export function createOwnerMediaAttachmentService({mediaReadAccess,environment,resolveAttachmentScope,now,issueId}={}) {
 const valid=comparisonAdapters.has(mediaReadAccess);
 const capture=valid?async(env,owner,id,db)=>{
  let captured;
  const service=createMediaComparison({storedCurrent:(e,o,b,a)=>currentWithReadAdmission(e,o,b,a,'preview:read',undefined,false),
   readPreviewEvidence,database:()=>db,first,hashBytes,canonical,fixture,boundedBytes,sourceBound,fail,
   captureAttachment:c=>{captured=c;}},mediaReadAccess,
   // All downstream database() calls reuse the captured primary session, without fresh sessions.
   {...env,DB:{prepare:db.prepare.bind(db),batch:db.batch.bind(db),withSession:()=>db}});
  await service.read(owner,id);return captured;
 }:null;
 return createAttachmentService({environment,resolveAttachmentScope,capture,hashBytes,now,issueId});
}

// Request scope and independently assigned Team media authority remain separate.
// No Owner adapter, request grant, or unbranded client-selected adapter qualifies.
export function createTeamOwnerPackageService({mediaReadAccess,environment,resolveTeamScope,now}={}) {
 const access=teamComparisonAdapters.has(mediaReadAccess)?mediaReadAccess:null;
 const capture=access?async(env,team,id,db)=>{
  let captured;
  const service=createMediaComparison({storedCurrent:(e,o,b,a,context)=>currentWithReadAdmission(e,o,b,a,'preview:read',undefined,false,context),
   readPreviewEvidence,database:()=>db,first,hashBytes,canonical,fixture,boundedBytes,sourceBound,fail,
   resolveReadScope:(reader,session)=>access.resolve({reader_ref_sha256:reader},session),captureAttachment:c=>{captured=c;}},access,
   {...env,DB:{prepare:db.prepare.bind(db),batch:db.batch.bind(db),withSession:()=>db}});
  await service.read(team,id);return captured;
 }:null;
 return createTeamPackageReadService({environment,resolveTeamScope,capture,hashBytes,now,
  authorize:access?c=>access.authorize(c.context,c.view.binding,'preview:read',c.scope):null,
  checkExpiry:access?observed=>access.checkExpiry(observed):null});
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Veroxa private synthetic technical review demo"><title>Veroxa • Private technical demo</title><style>
:root{color-scheme:light;--ink:#153326;--muted:#55685d;--line:#d9e4dc;--green:#175c43;--paper:#f5f7f2;--warm:#f9f2de}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,sans-serif}main{max-width:1050px;margin:auto;padding:24px 20px 70px}header{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-bottom:36px}.brand{font-size:25px;letter-spacing:-1.2px;font-weight:750}.tag{border:1px solid var(--line);border-radius:50px;padding:5px 12px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;background:white}h1{font-size:clamp(32px,6vw,48px);letter-spacing:-1.9px;line-height:1.12;max-width:660px;margin:8px 0 18px}h2{font-size:21px;line-height:1.25;margin:0 0 14px}.intro{color:var(--muted);max-width:720px}.notice{background:var(--warm);border:1px solid #e5d9b2;padding:16px 20px;border-radius:14px;margin:24px 0;font-size:14px}.grid{display:grid;grid-template-columns:1fr 1.35fr;gap:20px}.card{background:#fff;border:1px solid var(--line);padding:24px;border-radius:18px;min-width:0}.step{color:var(--muted);font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin-bottom:12px}.muted,small{color:var(--muted)}button,select,input{font:inherit;border-radius:10px;min-height:48px;padding:10px 15px}button{background:var(--green);color:white;border:1px solid var(--green);cursor:pointer;font-weight:600}button.secondary{background:white;color:var(--ink);border-color:var(--line)}button.reject{background:#fff3ef;color:#873d28;border-color:#e0b9ab}button:disabled{opacity:.45;cursor:default}select,input{width:100%;border:1px solid var(--line);background:white;margin:10px 0 14px}.actions{display:flex;gap:10px;flex-wrap:wrap}.actions button{flex:1}.flow{padding:0;list-style:none;display:grid;gap:8px;margin:20px 0}.flow li{padding:10px 12px;border:1px solid var(--line);border-radius:9px;font-size:14px}.flow b{margin-right:8px}#status{margin:16px 0;min-height:25px;font-size:14px;overflow-wrap:anywhere}#review{margin-top:18px}#history{padding-left:22px}#review,#history{overflow-wrap:anywhere}.code{font:12px/1.5 ui-monospace,monospace;overflow-wrap:anywhere;background:var(--paper);padding:12px;border-radius:8px}.status{font-size:18px;font-weight:700;margin-bottom:12px}label{display:block;font-size:14px}details{margin-top:18px}summary{cursor:pointer;color:var(--green)}a{color:var(--green)}footer{font-size:12px;color:var(--muted);margin-top:24px}.revision{font-size:14px;margin:-16px 0 24px;overflow-wrap:anywhere}.revision code{font-family:ui-monospace,monospace}.empty{padding:22px 0;color:var(--muted)}:focus-visible{outline:3px solid #cc8830;outline-offset:3px}@media(max-width:700px){main{padding:20px 16px 48px}header{margin-bottom:28px}.grid{grid-template-columns:1fr}.card{padding:20px}.tag{font-size:10px}h1{letter-spacing:-1.2px}.actions button{flex-basis:100%}}
</style></head><body><main><header><div class="brand">veroxa<span aria-hidden="true">.</span></div><span class="tag">Owner-private · synthetic demo · signed in · <a href="/signout-with-chatgpt?return_to=%2F">Sign out</a></span></header><details class="revision"><summary>Interface revision: <code>sha256:__INTERFACE_SHORT__</code></summary><p>Interface template SHA-256: <code>__INTERFACE_FULL__</code></p></details><div class="step">Upload → Verify → Technical review</div><h1>Follow the bytes.<br>Keep the evidence.</h1><p class="intro">A small, private demonstration of original-byte verification and append-only technical decisions. Every step is tied to the same stored sample.</p><nav aria-label="Demo navigation"><a href="/onboarding">Owner setup draft</a></nav><div class="notice"><strong>Synthetic fixtures only.</strong> These are bundled synthetic images and historical byte-only samples, not customer media. Roles and rights are demo fixtures. This does not enhance media with AI, review content or legal rights, grant publication approval, schedule, or post anything.</div><div class="grid"><section class="card"><div class="step">01 / Sample intake</div><h2>Start with a safe sample</h2><label for="sample">Bundled synthetic bytes</label><select id="sample">${FIXTURES.map(f=>`<option value="${f.id}">${f.label} · ${bytesOf(f).length} bytes</option>`).join('')}</select><button id="upload">Upload & verify sample</button><p class="muted"><small>No camera, personal file picker, or customer data. The server accepts only the exact bundled hash and size.</small></p><p id="flowHelp" class="muted"><small>What happens after upload (explanatory steps):</small></p><ol class="flow" aria-describedby="flowHelp"><li><b>1</b> Create-only original storage</li><li><b>2</b> Actual readback and SHA-256 check</li><li><b>3</b> Bound receipt, intent and event</li><li><b>4</b> Synthetic technical decision history</li></ol><div id="status" role="status" aria-live="polite">Loading private demo…</div><button id="retry" class="secondary" hidden>Retry pending operation</button></section><section class="card"><div class="step">02 / Technical review</div><h2>Check the current evidence</h2><label for="sessions">Your previous sample sessions</label><select id="sessions"><option value="">No sessions loaded</option></select><button id="refresh" class="secondary">Refresh current byte check</button><div id="review" class="empty">Upload a bundled sample to begin.</div><div id="imagePreview"></div><button id="preview" class="secondary" disabled>Create synthetic preview</button><p><small>Preview uses nearest-neighbor resizing. It is not AI enhancement, color-accurate rendering, security sanitization, or content review.</small></p><div class="actions"><button id="approve" disabled>Approve technical bytes</button><button id="reject" class="reject" disabled>Reject technical bytes</button></div><small>Both technical decisions require your reason before submission. Reasons are saved in immutable history. Use only comments about this synthetic sample; do not enter personal, customer, or sensitive information. This is not AI/content review.</small><div id="decisionForm" hidden><h3 id="decisionHeading">Technical decision</h3><label for="decisionReason">Your technical reason (3–128 characters)</label><input id="decisionReason" type="text" minlength="3" maxlength="128" required aria-describedby="decisionHelp"><p id="decisionHelp" class="muted">Explain your decision about the synthetic sample. Include at least one letter or number. This records your judgment, not an AI or content assessment.</p><div class="actions"><button id="submitDecision" type="button">Submit technical decision</button><button id="cancelDecision" type="button" class="secondary">Cancel</button></div></div><details><summary>Receipt & binding details</summary><div id="binding" class="code">No review selected.</div></details><details open><summary>Append-only decision history</summary><ol id="history"><li>No technical decisions.</li></ol></details></section></div><footer>Hosted mode is real D1 records and R2 bytes only when configured and deployed. Local contract tests are emulated and do not establish hosted durability, phone sign-in, or visual acceptance. Stored bytes and D1 records do not share a cross-service transaction.</footer></main><script nonce="__NONCE__">
${boundedResponseScript}
const $=id=>document.getElementById(id);
let decisionDraft=null;
let active=null,busy=false,pending=null,loadingReview=false,reviewGeneration=0,listGeneration=0,previewGeneration=0;
try{pending=JSON.parse(sessionStorage.getItem('veroxa.pending')||'null')}catch{}
function message(text){$('status').textContent=text}
function controls(){
 for(const id of ['sessions'])$(id).disabled=busy;
 $('refresh').disabled=busy||loadingReview;
 $('upload').disabled=busy||Boolean(pending)||Boolean(decisionDraft);
 $('sample').disabled=busy||Boolean(pending)||Boolean(decisionDraft);
 const stale=loadingReview||!active||active.binding.session_id!==$('sessions').value;
 $('approve').disabled=busy||Boolean(pending)||Boolean(decisionDraft)||stale||active?.current_eligibility.state!=='VERIFIED';
 $('reject').disabled=busy||Boolean(pending)||Boolean(decisionDraft)||stale;
 $('preview').disabled=busy||Boolean(pending)||Boolean(decisionDraft)||stale||!active?.synthetic_image_available||active?.synthetic_preview_exists;
 $('retry').hidden=!pending;$('retry').disabled=busy;
 $('submitDecision').disabled=busy||Boolean(pending)||stale||!decisionDraft;
 $('cancelDecision').disabled=busy;
 $('decisionReason').disabled=busy;
}
async function api(path,options={}){
 const response=await fetch(path,{cache:'no-store',credentials:'same-origin',...options,headers:{'X-Demo-Intent':'synthetic-demo',...options.headers}});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Request failed');return data;
}
function demonstrationReason(decision){
 const reason=decision?.reason;
 return typeof reason==='string'&&reason.trim()&&reason.length<=128&&!/[\\u0000-\\u001f\\u007f]/u.test(reason)
  ?'Recorded technical reason: '+reason
  :'No reason is available in this record. No image diagnosis can be inferred.';
}
function clearDecisionDraft(){decisionDraft=null;$('decisionForm').hidden=true;$('decisionReason').value='';}
function render(view){
 clearDecisionDraft();active=view;const imageGeneration=++previewGeneration;$('imagePreview').replaceChildren();
 if(view.synthetic_preview_exists){const img=document.createElement('img');img.alt='Decoded synthetic fixture preview. No content review or AI enhancement.';img.style='max-width:100%;height:auto;image-rendering:auto;border:1px solid #d9e4dc;margin:12px 0';img.src='/api/preview?session='+encodeURIComponent(view.binding.session_id);const imageSession=view.binding.session_id;img.onerror=()=>{if(imageGeneration!==previewGeneration||active?.binding.session_id!==imageSession||$('sessions').value!==imageSession||$('imagePreview').children[0]!==img)return;$('imagePreview').textContent='Preview unavailable. Refresh to recheck current permission and source.'};$('imagePreview').append(img)}
 $('review').className='';$('review').replaceChildren();
 const title=document.createElement('div');title.className='status';title.textContent=view.technical_status.replaceAll('_',' ');
 const note=document.createElement('p');note.className='muted';note.textContent='Fresh byte observation: '+view.current_eligibility.state+'. Decision version '+view.decision_version+'. Content review has not been performed.';
 $('review').append(title,note);
 if(view.latest_decision||view.technical_status==='TECHNICALLY_REJECTED'){
  const reason=document.createElement('p');reason.textContent=demonstrationReason(view.latest_decision);$('review').append(reason);
 }
 if(view.technical_status==='TECHNICALLY_REJECTED'){
  const explanation=document.createElement('p');explanation.className='muted';explanation.textContent='This technical rejection records your decision, not an AI or content assessment.'+(view.current_eligibility.state==='VERIFIED'?' VERIFIED means the stored bytes still match the bundled sample. That byte check and your rejection choice can both be true.':'');$('review').append(explanation);
 }
 $('binding').textContent=JSON.stringify(view.binding,null,2);$('history').replaceChildren();
 for(const d of view.history){const li=document.createElement('li');li.textContent='v'+d.version+' · '+d.decision.replaceAll('_',' ')+' · '+new Date(d.decided_at*1000).toLocaleString()+' · '+demonstrationReason(d);$('history').append(li)}
 if(!view.history.length){const li=document.createElement('li');li.textContent='No technical decisions yet.';$('history').append(li)}controls();
}
async function readSelected(){
 const id=$('sessions').value,generation=++reviewGeneration;
 clearDecisionDraft();active=null;++previewGeneration;$('imagePreview').replaceChildren();loadingReview=Boolean(id);$('review').textContent=id?'Checking the selected session…':'Upload a bundled sample to begin.';
 $('binding').textContent='Waiting for the selected review.';$('history').replaceChildren();controls();
 if(!id)return false;
 try{
  const view=await api('/api/review?session='+encodeURIComponent(id));
  if(generation!==reviewGeneration||$('sessions').value!==id)return false;
  if(view.binding.session_id!==id)throw Error('Review binding mismatch');
  render(view);return true;
 }catch(error){
  if(generation===reviewGeneration&&$('sessions').value===id){$('review').textContent='The current review could not be loaded. Refresh to try again.';message(error.message);}
  return false;
 }finally{if(generation===reviewGeneration){loadingReview=false;controls()}}
}
async function list(selected){
 const generation=++listGeneration,selectionGeneration=reviewGeneration;
 const data=await api('/api/sessions');
 if(generation!==listGeneration||selectionGeneration!==reviewGeneration)return false;
 const previous=$('sessions').value;$('sessions').replaceChildren();
 for(const session of data.sessions){const option=document.createElement('option');option.value=session.session_id;option.textContent=session.fixture_label+' · '+new Date(session.created_at*1000).toLocaleString();$('sessions').append(option)}
 if(selected)$('sessions').value=selected;else if(data.sessions.some(s=>s.session_id===previous))$('sessions').value=previous;
 const hasSelection=Boolean($('sessions').value),loaded=await readSelected();controls();return hasSelection?loaded:true;
}
function savePending(p){pending=p;try{if(p)sessionStorage.setItem('veroxa.pending',JSON.stringify(p));else sessionStorage.removeItem('veroxa.pending')}catch{}controls()}
async function execute(){
 if(busy||!pending)return;busy=true;controls();const p=pending;
 try{
  let result;
  if(p.kind==='upload'){
   const sample=await fetch('/api/sample?sample='+encodeURIComponent(p.sample),{credentials:'same-origin',cache:'no-store'});
   if(!sample.ok)throw Error('Sample unavailable');
   result=await api('/api/upload?sample='+encodeURIComponent(p.sample),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Demo-Operation':p.operation},body:await readBoundedResponseBytes(sample,{maxBytes:${CAP},minBytes:1,errorMessage:'Sample response is missing, invalid, or exceeds the size limit'})});
   savePending(null);let refreshed=false;try{refreshed=await list(result.binding.session_id)}catch{active=null;loadingReview=false;$('review').textContent='The current review could not be loaded. Refresh to try again.';controls()}
   if(refreshed)message(result.idempotent?'Existing upload reconciled. Current review refreshed.':'Synthetic original stored, read back, and verified.');
   else message((result.idempotent?'Existing upload reconciled.':'Upload saved.')+' The current review could not be refreshed. Use Refresh current byte check to try again.');
  }else if(p.kind==='preview'){
   result=await api('/api/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p.body)});
   savePending(null);await readSelected();message(result.idempotent?'Existing synthetic preview reconciled.':'Synthetic preview stored with bound assessment and audit.');
  }else{
   result=await api('/api/decision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p.body)});
   savePending(null);
   if(result.binding.session_id===$('sessions').value)render(result);
   message(result.idempotent?'Existing decision reconciled. Current eligibility refreshed.':'Technical decision saved in append-only history.');
  }
 }catch(error){
  if(error.message==='session_expired'){
   savePending(null);message('That upload session expired. Its server history is preserved. Choose Upload & verify sample to start a new session.');
  }else if(['reason_required','stale_decision','stale_verification','replay_conflict','current_verification_required','preview_already_exists','stale_image_assessment','image_authority_changed','image_authority_expired','derivative_rights_denied','processing_authority_denied'].includes(error.message)){
   savePending(null);const refreshed=await readSelected();message(error.message+(refreshed?'. The current review has been refreshed.':'. The current review could not be refreshed. Use Refresh current byte check to try again.'));
  }else if(['synthetic_session_limit_reached','only_bundled_synthetic_bytes_allowed','unknown_synthetic_sample'].includes(error.message)){
   savePending(null);message(error.message+'. No new upload was accepted.');
  }else message(error.message+'. Keep this page open and retry the same operation.');
 }finally{busy=false;controls()}
}
$('upload').onclick=()=>{if(busy||pending)return;savePending({kind:'upload',sample:$('sample').value,operation:crypto.randomUUID()});return execute()};
$('retry').onclick=execute;
$('preview').onclick=()=>{if(busy||pending||loadingReview||!active||!active.synthetic_image_available)return;savePending({kind:'preview',body:{binding:active.binding,operation_id:crypto.randomUUID(),expected_preview_version:0}});return execute()};
for(const [id,decision]of [['approve','APPROVE_TECHNICAL'],['reject','REJECT_TECHNICAL']])$(id).onclick=()=>{
 if(busy||loadingReview||pending||!active||active.binding.session_id!==$('sessions').value)return;
 if(decisionDraft)return;
 decisionDraft={binding:active.binding,expected_verification_attempt:active.verification_attempt,expected_decision_version:active.decision_version,decision};
 $('decisionReason').value='';$('decisionHeading').textContent=decision==='APPROVE_TECHNICAL'?'Why approve these technical bytes?':'Why reject these technical bytes?';$('decisionForm').hidden=false;controls();$('decisionReason').focus?.();
};
$('cancelDecision').onclick=()=>{if(busy)return;clearDecisionDraft();controls();message('Decision cancelled. No decision was submitted.');};
$('submitDecision').onclick=()=>{
 if(busy||pending||loadingReview||!decisionDraft||!active||active.binding.session_id!==$('sessions').value||decisionDraft.binding.session_id!==active.binding.session_id||decisionDraft.expected_decision_version!==active.decision_version)return;
 const reason=$('decisionReason').value;
 if(!(${validDecisionReason.toString()})(reason)){message('Enter a technical reason of 3–128 characters with at least one letter or number and no control characters.');$('decisionReason').focus?.();return;}
 const body={...decisionDraft,operation_id:crypto.randomUUID(),reason};clearDecisionDraft();savePending({kind:'decision',body});return execute();
};
$('refresh').onclick=async()=>{if(await readSelected())message('Fresh current byte check complete.')};
$('sessions').onchange=readSelected;
list().then(ok=>{if(ok)message(pending?'A pending operation can be retried with its original ID.':'Private synthetic demo connected.')}).catch(e=>message(e.message));controls();

</script></body></html>`;
// Shown only to a browser page request that carries no platform identity. It holds no script and no data.
const SIGNED_OUT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Veroxa private synthetic technical review demo"><title>Veroxa • Private technical demo</title><style>
:root{color-scheme:light}body{margin:0;background:#f5f7f2;color:#153326;font:16px/1.55 system-ui,-apple-system,sans-serif}main{max-width:640px;margin:auto;padding:72px 20px}h1{font-size:28px;line-height:1.2;margin:0 0 16px}p{color:#55685d}a.go{display:inline-block;margin-top:12px;padding:10px 18px;border-radius:8px;background:#175c43;color:#fff;text-decoration:none;font-weight:600}
</style></head><body><main><h1>Veroxa private technical demo</h1><p>A small, private demonstration of original-byte verification and append-only technical decisions. It uses bundled synthetic samples only. No restaurant or customer media is involved.</p><p>You are not signed in. Sign in to use the demo.</p><a class="go" id="signin" href="/signin-with-chatgpt?return_to=%2F">Sign in</a></main></body></html>`;
const wantsPage=request=>request.method==='GET'&&(request.headers.get('Accept')||'').includes('text/html');
const missingTable=error=>/no such table/i.test(String(error?.message)+' '+String(error?.cause?.message));
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
const json=(data,status=200)=>Response.json(data,{status,headers:HEADERS});
// Only a trusted server entry may inject a service factory; the shipped default denies.
export function createDemoWorker({ownerRequestServiceFactory = () => createOwnerRequestService(),
 teamRequestServiceFactory = () => createTeamRequestReadService(),
 teamOwnerPackageServiceFactory = () => createTeamOwnerPackageService(),
 mediaComparisonServiceFactory = () => createStoredMediaComparisonService(),
 ownerMediaAttachmentServiceFactory = () => createOwnerMediaAttachmentService()} = {}) {
 return {
 async fetch(request,env) {
  try {
   const url=new URL(request.url);
   const comparison=['/media/compare','/api/media-comparison','/api/media-original','/api/media-preview'].includes(url.pathname);
   if(!comparison&&url.searchParams.size>1)fail('malformed_request',400);
   let owner;
   try{owner=await identity(request);}
   catch(error) {
    // The API contract is unchanged: every signed-out request is 401. Only the body of a browser page request differs.
    if(error instanceof DemoError&&error.code==='sign_in_required'&&error.status===401&&url.pathname==='/'&&wantsPage(request))return new Response(SIGNED_OUT_PAGE,{status:401,headers:{...HEADERS,'Content-Type':'text/html; charset=utf-8',
     'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://chatgpt.com"}});
    throw error;
   }
   if(url.pathname==='/api/team-owner-package'||url.pathname==='/team/package'){
    if(request.method!=='GET')return createTeamPackageSurface().fetch(request,owner);
    let service;
    try{if(typeof teamOwnerPackageServiceFactory==='function')service=await teamOwnerPackageServiceFactory(env);}catch{/* Missing wiring denies. */}
    return createTeamPackageSurface(service).fetch(request,owner);
   }
   if(url.pathname==='/api/owner-media-attachment'){
    let attachment;
    try{if(typeof ownerMediaAttachmentServiceFactory==='function')attachment=await ownerMediaAttachmentServiceFactory(env);}catch{/* Deny malformed wiring. */}
    return createOwnerMediaAttachmentSurface(attachment).fetch(request,owner);
   }
   if(comparison){
    if(request.method!=='GET')return createMediaComparisonSurface().fetch(request,owner);
    let service;
    try{if(typeof mediaComparisonServiceFactory==='function')service=await mediaComparisonServiceFactory(env);}catch{/* Explicit wiring only; failure denies. */}
    let attachment;
    if(url.pathname==='/media/compare')try{if(typeof ownerMediaAttachmentServiceFactory==='function')attachment=await ownerMediaAttachmentServiceFactory(env);}catch{/* Optional capability remains absent. */}
    return createMediaComparisonSurface(service,attachment).fetch(request,owner);
   }
   if(url.pathname==='/api/team-owner-request'||url.pathname==='/team/request') {
    // Unsupported methods never construct the injected service or acquire a body.
    if(request.method!=='GET')return createTeamRequestSurface().fetch(request,owner);
    let service;
    try { if(typeof teamRequestServiceFactory==='function')service=await teamRequestServiceFactory(env); }
    catch { /* Missing or failed Team wiring remains default-denied. */ }
    return createTeamRequestSurface(service).fetch(request,owner);
   }
   if(url.pathname==='/api/owner-setup'||(url.pathname==='/onboarding'&&request.method==='GET')) {
    let service;
    try { if(typeof ownerRequestServiceFactory==='function')service=await ownerRequestServiceFactory(env); }
    catch { /* Missing or failed wiring must not disable the independent tab editor. */ }
    return createOwnerRequestSurface(service).fetch(request,owner);
   }
   if(url.pathname==='/'&&request.method==='GET') {
    const nonce=crypto.randomUUID();
    // Hash the exact interface template before substituting request-specific nonce or hash tokens.
    // This identifies the instantiated HTML/CSS/client script, including build transforms.
    // It is an interface-template identity, not a hosted deployment version.
    const revision=await hashBytes(PAGE);
    const html=PAGE.replace('__INTERFACE_SHORT__',revision.slice(0,12)).replace('__INTERFACE_FULL__',revision).replace('__NONCE__',nonce);
    return new Response(html,{headers:{...HEADERS,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com`}});
   }
   if(!url.pathname.startsWith('/api/'))fail('not_found',404);
   if(request.method==='POST') {
    if(request.headers.get('Origin')!==url.origin||request.headers.get('X-Demo-Intent')!=='synthetic-demo')fail('same_origin_required',403);
    const fetchSite=request.headers.get('Sec-Fetch-Site');if(fetchSite&&fetchSite!=='same-origin')fail('same_origin_required',403);
   }
   if(url.pathname==='/api/sample'&&request.method==='GET') {
    if(!url.searchParams.has('sample'))fail('malformed_request',400);const f=fixture(url.searchParams.get('sample'));
    return new Response(bytesOf(f),{headers:{...HEADERS,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="synthetic-byte-sample.bin"'}});
   }
   if(url.pathname==='/api/upload'&&request.method==='POST') {
    if(request.headers.get('Content-Type')!=='application/octet-stream'||!url.searchParams.has('sample'))fail('malformed_request',400);
    return json(await upload(env,owner,request.headers.get('X-Demo-Operation'),url.searchParams.get('sample'),await readIncomingBytes(request.body,CAP).catch(error=>{
     if(error instanceof IncomingBodyError&&error.reason==='max_bytes')fail('limit_exceeded',413);throw error;
    })));
   }
   if(url.pathname==='/api/sessions'&&request.method==='GET') {
    if(url.search)fail('malformed_request',400);const db=database(env);
    const sessions=await all(db,"SELECT session_id,fixture_id,created_at FROM demo_sessions WHERE owner_ref=? AND state='ACCEPTED' ORDER BY created_at DESC,session_id LIMIT 30",owner);
    return json({sessions:sessions.map(s=>({...s,fixture_label:fixture(s.fixture_id).label})),synthetic:true});
   }
   if(url.pathname==='/api/review'&&request.method==='GET') {
    if(!url.searchParams.has('session'))fail('malformed_request',400);const sessionId=url.searchParams.get('session');Tenant.safeId(sessionId,'malformed_request');
    const row=await first(database(env),'SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=?',sessionId,owner);
    if(!row?.binding)fail('review_unavailable',404);return json((await current(env,owner,JSON.parse(row.binding))).view);
   }
   if(url.pathname==='/api/preview'&&request.method==='POST') {
    if(url.search||request.headers.get('Content-Type')!=='application/json')fail('malformed_request',400);
    let input;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIncomingBytes(request.body,4096)))}catch{fail('malformed_request',400)}
    return json(await processPreview(env,owner,input));
   }
   if(url.pathname==='/api/preview'&&request.method==='GET') {
    if(!url.searchParams.has('session'))fail('malformed_request',400);
    const sessionId=url.searchParams.get('session');Tenant.safeId(sessionId,'malformed_request');
    const row=await first(database(env),'SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=?',sessionId,owner);
    if(!row?.binding)fail('preview_unavailable',404);
    const preview=await readPreview(env,owner,JSON.parse(row.binding));
    return new Response(preview.png,{headers:{...HEADERS,'Content-Type':'image/png','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'}});
   }
   if(url.pathname==='/api/decision'&&request.method==='POST') {
    if(url.search||request.headers.get('Content-Type')!=='application/json')fail('malformed_request',400);
    let input;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIncomingBytes(request.body,4096)))}catch{fail('malformed_request',400)}
    return json(await decide(env,owner,input));
   }
   fail('not_found',404);
  } catch(error) {
   if(!(error instanceof DemoError)&&missingTable(error)) {
    console.error('demo_database_not_initialised: the D1 database has no demo tables. Locally, run `npm run db:setup`.');
    return json({error:'database_not_initialised',synthetic:true},503);
   }
   // Only expected domain denials may return their own code/status. Never
   // expose arbitrary upstream error codes, status, message, stack or cause.
   if(error instanceof DemoError)return json({error:error.code,synthetic:true},error.status);
   if(error instanceof ContractDeniedError)return json({error:error.code,synthetic:true},400);
   console.error('demo_unexpected_error');
   return json({error:'temporarily_unavailable',synthetic:true},503);
  }
 }
 };
}
export default createDemoWorker();
export {Intake,Receipt,Outbox,Event,Intent,FIXTURES,bytesOf,hashBytes,upload,current,decide,buildRecords,PAGE,SIGNED_OUT_PAGE,processPreview,readPreview,createMediaReadAccess};
