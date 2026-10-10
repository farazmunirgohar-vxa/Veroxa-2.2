import crypto from 'node:crypto';

export const AUTHORITY_SCHEMA = 'product.outbox/authority/v1';
export const TRANSACTION_EVIDENCE_SCHEMA = 'product.outbox/transaction-evidence/v1';
export const PAYLOAD_SCHEMA = 'product.outbox/payload/v1';
export const REQUEST_SCHEMA = 'product.outbox/emit-request/v1';
export const EVENT_SCHEMA = 'product.outbox/event/v1';
export const SUPPORTED_EVENTS = Object.freeze({
  'intake.receipt.committed': Object.freeze({event_version: 1, payload_version: 1})
});
export const TRANSACTION_STATES = Object.freeze([
  'PENDING', 'COMMITTED', 'ABORTED', 'FAILED', 'ROLLED_BACK', 'UNKNOWN_EFFECT'
]);
export const CLAIM_STATES = Object.freeze([
  'UNCLAIMED', 'CLAIMED', 'UNKNOWN_EFFECT', 'DEAD_LETTERED'
]);
export const DENIAL_CODES = Object.freeze([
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

export class OutboxDeniedError extends Error {
  constructor(code) {
    super(code);
    this.name = 'OutboxDeniedError';
    this.code = code;
  }
}

export const deny = code => { throw new OutboxDeniedError(code); };
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function dataDescriptor(value, key, code) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable
    || typeof descriptor.get === 'function' || typeof descriptor.set === 'function') deny(code);
  return descriptor.value;
}

export function snapshot(value, code = 'malformed_request') {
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

export function exact(value, keys, code = 'malformed_request') {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) deny(code);
  const actual = Reflect.ownKeys(value);
  if (actual.length !== keys.length
    || actual.some(key => typeof key !== 'string' || !keys.includes(key))) deny(code);
  for (const key of actual) dataDescriptor(value, key, code);
  return value;
}

export function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

export function canonical(value) {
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

export const digest = value => sha256(canonical(value));

export function safeId(value, code = 'malformed_request') {
  if (typeof value !== 'string' || !ID.test(value) || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

export function safeKey(value, code = 'malformed_request') {
  if (typeof value !== 'string' || !KEY.test(value) || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

export function safeHash(value, code = 'malformed_request') {
  if (typeof value !== 'string' || !HASH.test(value)) deny(code);
  return value;
}

export function safeInteger(value, code = 'malformed_request') {
  if (!Number.isSafeInteger(value) || value < 1) deny(code);
  return value;
}

export function boundedText(value, code = 'malformed_request', max = 128) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max
    || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}

export function validatePayload(value) {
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
  try { bytes = Buffer.from(row.bytes_base64, 'base64'); } catch { deny('serialization_failure'); }
  if (bytes.length !== row.byte_length || bytes.toString('base64') !== row.bytes_base64
    || sha256(bytes) !== row.sha256) deny('serialization_failure');
  return freeze(row);
}

export function validateAuthority(value, {tenantId, now}) {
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

export function validateTransactionEvidence(value, {now}) {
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
  if (digest(basis) !== evidence_ref_sha256) deny('commit_evidence_forged');
  if (row.state === 'UNKNOWN_EFFECT') deny('unknown_effect');
  if (row.state !== 'COMMITTED') deny('commit_required');
  if (row.committed_at > now || row.verified_at > now || row.expires_at <= now
    || row.expires_at <= row.verified_at) deny('commit_evidence_stale');
  return freeze(row);
}

export function validateEmitRequest(value) {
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
  row.payload = validatePayload(row.payload);
  safeKey(row.idempotency_key, 'malformed_request');
  safeInteger(row.now, 'malformed_request');
  const supported = SUPPORTED_EVENTS[row.event_name];
  if (!supported) deny('unsupported_event');
  if (supported.event_version !== row.event_version
    || supported.payload_version !== row.payload.version) deny('version_mismatch');
  return freeze(row);
}
