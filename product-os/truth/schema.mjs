import crypto from 'node:crypto';
import {exact, safeHash, safeId, safeInteger, snapshot, freeze} from '../tenant/schema.mjs';

export const TRUTH_SCHEMA = 'product.truth/evidence/v1';
export const CLAIM_SCHEMA = 'product.truth/claim/v1';
export const CATEGORIES = Object.freeze(['ingredients', 'prices', 'hours', 'offers', 'halal_status',
  'cuisine', 'ownership', 'popularity', 'freshness', 'health', 'availability']);
export const SOURCE_RANK = Object.freeze({owner_confirmed: 5, authorized_first_party: 4,
  verified_first_party: 3, qualified_public: 2, private_hypothesis: 1});
export const STATUS = Object.freeze(['current', 'disputed', 'historical', 'retracted']);
export const EVIDENCE_KEYS = Object.freeze(['schema_version', 'evidence_id', 'tenant_id',
  'object_ref_sha256', 'category', 'wording', 'valid_from', 'valid_to', 'observed_at',
  'expires_at', 'source_kind', 'source_ref_sha256', 'provenance', 'verified_at', 'status',
  'confirmation_principal_sha256', 'confirmation_identity_digest', 'confirmation_context_version']);
const HASH = /^[0-9a-f]{64}$/;
const DENY = code => { throw new TruthDeniedError(code); };
export class TruthDeniedError extends Error {
  constructor(code) { super(code); this.name = 'TruthDeniedError'; this.code = code; }
}
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
export function safeText(value, code = 'invalid_evidence') {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128 || /[\u0000-\u001f\u007f]/u.test(value)) DENY(code);
  return value;
}
export function validateClaim(value) {
  const claim = snapshot(value, 'invalid_claim');
  exact(claim, ['schema_version', 'category', 'wording', 'valid_from', 'valid_to'], 'invalid_claim');
  if (claim.schema_version !== CLAIM_SCHEMA || !CATEGORIES.includes(claim.category)) DENY('invalid_claim');
  safeText(claim.wording, 'invalid_claim');
  safeInteger(claim.valid_from, 'invalid_claim');
  safeInteger(claim.valid_to, 'invalid_claim');
  if (claim.valid_to <= claim.valid_from) DENY('invalid_claim');
  return freeze(claim);
}
export function evidenceDigest(record) {
  const body = Object.fromEntries(EVIDENCE_KEYS.map(key => [key, record[key]]));
  return sha256(JSON.stringify(body));
}
export function validateEvidence(value) {
  const record = snapshot(value, 'invalid_evidence');
  exact(record, [...EVIDENCE_KEYS, 'digest'], 'invalid_evidence');
  if (record.schema_version !== TRUTH_SCHEMA) DENY('invalid_evidence');
  safeId(record.evidence_id, 'invalid_evidence');
  safeId(record.tenant_id, 'invalid_evidence');
  safeHash(record.object_ref_sha256, 'invalid_evidence');
  if (!CATEGORIES.includes(record.category)) DENY('invalid_evidence');
  safeText(record.wording);
  for (const key of ['valid_from', 'valid_to', 'observed_at', 'expires_at']) safeInteger(record[key], 'invalid_evidence');
  if (record.valid_to <= record.valid_from || record.expires_at < record.observed_at) DENY('invalid_evidence');
  if (!Object.hasOwn(SOURCE_RANK, record.source_kind) || !STATUS.includes(record.status)) DENY('invalid_evidence');
  safeHash(record.source_ref_sha256, 'invalid_evidence');
  safeText(record.provenance);
  if (record.source_kind === 'private_hypothesis') {
    if (record.verified_at !== null || record.confirmation_principal_sha256 !== null
      || record.confirmation_identity_digest !== null || record.confirmation_context_version !== null) DENY('invalid_evidence');
  } else {
    safeInteger(record.verified_at, 'invalid_evidence');
    if (record.verified_at < record.observed_at) DENY('invalid_evidence');
    if (record.source_kind === 'owner_confirmed') {
      safeHash(record.confirmation_principal_sha256, 'invalid_evidence');
      safeHash(record.confirmation_identity_digest, 'invalid_evidence');
      safeInteger(record.confirmation_context_version, 'invalid_evidence');
    } else if (record.confirmation_principal_sha256 !== null || record.confirmation_identity_digest !== null
      || record.confirmation_context_version !== null) DENY('invalid_evidence');
  }
  if (typeof record.digest !== 'string' || !HASH.test(record.digest) || evidenceDigest(record) !== record.digest) DENY('invalid_evidence');
  return freeze(record);
}
export function validateLedger(value) {
  const ledger = snapshot(value, 'unavailable');
  exact(ledger, ['tenant_id', 'object_ref_sha256', 'revision', 'records'], 'unavailable');
  safeId(ledger.tenant_id, 'unavailable');
  safeHash(ledger.object_ref_sha256, 'unavailable');
  safeInteger(ledger.revision, 'unavailable');
  if (!Array.isArray(ledger.records) || ledger.records.length > 32) DENY('unavailable');
  ledger.records = ledger.records.map(validateEvidence);
  if (new Set(ledger.records.map(record => record.evidence_id)).size !== ledger.records.length) DENY('unavailable');
  return freeze(ledger);
}
