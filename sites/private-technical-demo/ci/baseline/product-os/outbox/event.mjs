import {receiptCanonical, validateReceipt} from '../intake/index.mjs';
import {
  EVENT_SCHEMA, PAYLOAD_SCHEMA, SUPPORTED_EVENTS, canonical, deny, digest, freeze,
  safeHash, safeId, safeInteger, safeKey, snapshot, exact, validatePayload
} from './schema.mjs';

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

export function buildLogicalEvent({receipt, authority, transaction, request}) {
  const accepted = validateReceipt(receipt);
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
    receipt_sha256: digest(JSON.parse(receiptCanonical(accepted))),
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
  return validateLogicalEvent({...basis, event_id: digest(basis)});
}

export function validateLogicalEvent(value) {
  const row = snapshot(value, 'serialization_failure');
  exact(row, EVENT_KEYS, 'serialization_failure');
  if (row.schema_version !== EVENT_SCHEMA) deny('version_mismatch');
  safeHash(row.event_id, 'serialization_failure');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.event_name, 'unsupported_event');
  safeInteger(row.event_version, 'version_mismatch');
  const supported = SUPPORTED_EVENTS[row.event_name];
  if (!supported) deny('unsupported_event');
  const payload = validatePayload({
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
  if (digest(basis) !== event_id) deny('serialization_failure');
  return freeze(row);
}

export const eventCanonical = event => canonical(validateLogicalEvent(event));
export const eventCanonicalBytes = event => Buffer.from(eventCanonical(event), 'utf8');
