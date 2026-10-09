import {validateReceipt} from '../intake/index.mjs';
import {
  AUTHORITY_SCHEMA, CLAIM_STATES, DENIAL_CODES, EVENT_SCHEMA, OutboxDeniedError,
  PAYLOAD_SCHEMA, REQUEST_SCHEMA, SUPPORTED_EVENTS, TRANSACTION_EVIDENCE_SCHEMA,
  TRANSACTION_STATES, canonical, deny, digest, freeze, safeHash, snapshot,
  sha256, validateAuthority, validateEmitRequest, validatePayload, validateTransactionEvidence
} from './schema.mjs';
import {buildLogicalEvent, eventCanonical, eventCanonicalBytes, validateLogicalEvent}
  from './event.mjs';
import {STORE_INPUT_KEYS, createMemoryOutboxStore} from './outbox.mjs';

export {
  AUTHORITY_SCHEMA, CLAIM_STATES, DENIAL_CODES, EVENT_SCHEMA, OutboxDeniedError,
  PAYLOAD_SCHEMA, REQUEST_SCHEMA, SUPPORTED_EVENTS, TRANSACTION_EVIDENCE_SCHEMA,
  STORE_INPUT_KEYS, TRANSACTION_STATES, buildLogicalEvent, canonical,
  createMemoryOutboxStore, digest,
  eventCanonical, eventCanonicalBytes, sha256, validateAuthority, validateEmitRequest,
  validateLogicalEvent, validatePayload, validateTransactionEvidence
};

const DEPENDENCIES = Object.freeze(['deriveAuthority', 'resolveTransactionEvidence', 'store']);

function exactDependencies(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) deny('component_failure');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== DEPENDENCIES.length
    || keys.some(key => typeof key !== 'string' || !DEPENDENCIES.includes(key))) {
    deny('component_failure');
  }
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) {
      deny('component_failure');
    }
  }
  return value;
}

export function createOutboxService(input) {
  const dependencies = exactDependencies(input);
  const {deriveAuthority, resolveTransactionEvidence, store} = dependencies;
  if (typeof deriveAuthority !== 'function' || typeof resolveTransactionEvidence !== 'function') {
    deny('component_failure');
  }
  for (const method of ['appendEvent', 'reconcileEvent']) {
    if (typeof store?.[method] !== 'function') deny('component_failure');
  }

  function emit(raw) {
    const request = validateEmitRequest(raw);
    let receipt;
    try { receipt = validateReceipt(request.receipt); }
    catch (error) { deny(error?.code === 'version_mismatch' ? 'version_mismatch' : 'receipt_mismatch'); }
    if (receipt.tenant_id !== request.tenant_id) deny('cross_tenant_reference');

    let authorityRaw;
    try {
      authorityRaw = deriveAuthority(freeze({identity_evidence: request.identity_evidence,
        tenant_id: request.tenant_id, action: 'outbox:append', now: request.now}));
    } catch { deny('authority_denied'); }
    const authority = validateAuthority(authorityRaw,
      {tenantId: request.tenant_id, now: request.now});
    if (receipt.principal_kind !== authority.principal_kind
      || receipt.principal_ref_sha256 !== authority.principal_ref_sha256) {
      deny('principal_mismatch');
    }

    let transactionRaw;
    try {
      transactionRaw = resolveTransactionEvidence(freeze({tenant_id: request.tenant_id,
        transaction_id: request.transaction_id, transaction_version: request.transaction_version,
        receipt_id: receipt.receipt_id, principal_kind: authority.principal_kind,
        principal_ref_sha256: authority.principal_ref_sha256,
        correlation_id: request.correlation_id, payload_sha256: request.payload.sha256,
        now: request.now}));
    } catch { deny('commit_required'); }
    if (!transactionRaw) deny('commit_required');
    const transaction = validateTransactionEvidence(transactionRaw, {now: request.now});
    if (transaction.tenant_id !== request.tenant_id) deny('cross_tenant_reference');
    if (transaction.receipt_id !== receipt.receipt_id) deny('receipt_mismatch');
    if (transaction.transaction_id !== request.transaction_id
      || transaction.transaction_version !== request.transaction_version
      || transaction.correlation_id !== request.correlation_id
      || transaction.payload_sha256 !== request.payload.sha256) deny('transaction_mismatch');
    if (transaction.principal_kind !== authority.principal_kind
      || transaction.principal_ref_sha256 !== authority.principal_ref_sha256) {
      deny('principal_mismatch');
    }

    const event = buildLogicalEvent({receipt, authority, transaction, request});
    let result;
    try { result = store.appendEvent({event}); }
    catch (error) {
      if (error instanceof OutboxDeniedError) throw error;
      result = store.reconcileEvent({event});
      if (result.state !== 'COMMITTED') deny('unknown_effect');
      if (canonical(validateLogicalEvent(result.event)) !== canonical(event)) deny('unknown_effect');
      return freeze({decision: 'event_available', event: validateLogicalEvent(result.event),
        idempotent: true});
    }
    if (result.state !== 'COMMITTED') deny('unknown_effect');
    return freeze({decision: 'event_available', event: validateLogicalEvent(result.event),
      idempotent: result.idempotent});
  }

  return freeze({emit});
}
