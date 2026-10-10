import {
  RECEIPT_SCHEMA, canonical, deny, digest, freeze, safeHash, safeId, safeInteger,
  snapshot, validateVerifiedObject
} from './schema.mjs';

export function buildReceipt({session, objects, mediaEvidence, rightsEvidence, acceptedAt}) {
  const verified = objects.map(validateVerifiedObject).sort((a, b) => a.slot - b.slot);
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
  return validateReceipt({...basis, receipt_id: digest(basis)});
}

export function validateReceipt(value) {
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
  if (digest(basis) !== receipt_id) deny('dependency_denied');
  return freeze(row);
}

export const receiptCanonical = receipt => canonical(validateReceipt(receipt));
