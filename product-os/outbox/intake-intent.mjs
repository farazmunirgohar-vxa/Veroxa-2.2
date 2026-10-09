import {validateReceipt} from '../intake/receipt.mjs';
import {canonical, digest, freeze, PAYLOAD_SCHEMA, REQUEST_SCHEMA,
  TRANSACTION_EVIDENCE_SCHEMA, sha256} from './schema.mjs';

// Deterministic receipt-derived work description, never an assertion of processing.
export function intakeIntent(receipt) {
  const accepted = validateReceipt(receipt);
  const bytes = Buffer.from(canonical({schema_version: 'product.intake/processing-intent/v1',
    tenant_id: accepted.tenant_id, receipt_id: accepted.receipt_id}), 'utf8');
  const payload = {schema_version: PAYLOAD_SCHEMA, encoding: 'base64',
    bytes_base64: bytes.toString('base64'), byte_length: bytes.length,
    sha256: sha256(bytes), version: 1};
  const transaction_id = `intake.${accepted.receipt_id}`;
  // This lifetime is for an immutable local commit fact, never an authority grant.
  // Each dispatch resolver re-reads persisted bindings; identity stays stable.
  const basis = {schema_version: TRANSACTION_EVIDENCE_SCHEMA, state: 'COMMITTED',
    tenant_id: accepted.tenant_id, transaction_id, transaction_version: 1,
    receipt_id: accepted.receipt_id, principal_kind: accepted.principal_kind,
    principal_ref_sha256: accepted.principal_ref_sha256, correlation_id: transaction_id,
    payload_sha256: payload.sha256,
    commit_ref_sha256: digest({schema_version: 'product.intake/local-commit/v1', receipt: accepted}),
    committed_at: accepted.accepted_at, verified_at: accepted.accepted_at, expires_at: Number.MAX_SAFE_INTEGER};
  return freeze({receipt: accepted, transaction: {...basis, evidence_ref_sha256: digest(basis)},
    request: {schema_version: REQUEST_SCHEMA, tenant_id: accepted.tenant_id, receipt: accepted,
      transaction_id, transaction_version: 1, correlation_id: transaction_id,
      event_name: 'intake.receipt.committed', event_version: 1, payload,
      idempotency_key: transaction_id}});
}
