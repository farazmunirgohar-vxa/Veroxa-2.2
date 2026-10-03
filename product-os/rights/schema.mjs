import crypto from 'node:crypto';
import {exact, safeHash, safeId, safeInteger, snapshot, freeze} from '../tenant/schema.mjs';

export const RIGHTS_EVIDENCE_SCHEMA = 'product.rights/evidence/v1';
export const RIGHTS_LEDGER_SCHEMA = 'product.rights/ledger/v1';
export const GRANTOR_AUTHORITY_SCHEMA = 'product.rights/grantor-authority/v1';
export const USE_REQUEST_SCHEMA = 'product.rights/use-request/v1';
export const RIGHTS_DECISION_SCHEMA = 'product.rights/decision/v1';
export const PROVENANCE_KINDS = Object.freeze([
  'owner_created', 'documented_third_party_permission', 'licensed_material', 'unknown_unverified'
]);
export const GRANTOR_KINDS = Object.freeze(['restaurant_owner', 'documented_rights_provider']);
export const AUTHORITY_BASES = Object.freeze(['creator_or_owner', 'documented_permission', 'license', 'unknown']);
export const GRANT_STATUSES = Object.freeze(['active', 'revoked', 'disputed', 'superseded']);
export const GRANTOR_AUTHORITY_STATUSES = Object.freeze(['active', 'revoked']);
export const PURPOSES = Object.freeze(['organic_social', 'paid_social', 'website', 'digital_menu', 'internal_review']);
export const PLATFORMS = Object.freeze(['instagram', 'facebook', 'tiktok', 'google_business', 'website', 'internal']);
export const AUDIENCES = Object.freeze(['public', 'followers', 'targeted_paid', 'internal']);
export const TERRITORIES = Object.freeze(['worldwide', 'us', 'us_tx', 'restaurant_premises']);
export const PAID_CONTEXTS = Object.freeze(['organic_only', 'paid_only', 'paid_and_organic']);
export const MODIFICATIONS = Object.freeze([
  'none', 'crop_resize', 'color_correction', 'caption_overlay', 'audio_sync', 'generative_edit'
]);
export const SUBJECT_KINDS = Object.freeze([
  'asset', 'music_audio', 'face_likeness', 'trademark', 'third_party_artwork',
  'menu_photography', 'customer_content'
]);
export const RESTRICTIONS = Object.freeze([
  'no_endorsement', 'no_resale', 'no_sensitive_inference', 'no_sublicense'
]);
export const DENIAL_CODES = Object.freeze([
  'rights_missing', 'rights_unverified', 'rights_scope_mismatch', 'rights_expired',
  'rights_revoked', 'rights_disputed', 'component_rights_missing',
  'grantor_authority_invalid', 'cross_tenant_reference'
]);
export const GRANT_KEYS = Object.freeze([
  'schema_version', 'rights_id', 'tenant_id', 'asset_ref_sha256', 'subject_ref_sha256',
  'subject_kind', 'evidence_digest', 'source_ref_sha256', 'grantor_kind',
  'grantor_principal_sha256', 'grantor_identity_digest', 'grantor_authority_version',
  'provenance_kind', 'authority_basis', 'purposes', 'platforms', 'audiences',
  'territories', 'paid_context', 'modifications', 'attribution_text', 'restrictions',
  'valid_from', 'valid_to', 'recorded_at', 'status', 'supersedes_rights_id'
]);

export class RightsDeniedError extends Error {
  constructor(code) { super(code); this.name = 'RightsDeniedError'; this.code = code; }
}
export const deny = code => { throw new RightsDeniedError(code); };
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

export function safeText(value, code = 'rights_unverified') {
  if (typeof value !== 'string' || value.length < 1 || value.length > 256
    || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}
function enumValue(value, allowed, code) {
  if (typeof value !== 'string' || !allowed.includes(value)) deny(code);
  return value;
}
function enumList(value, allowed, code, {min = 1, max = 16} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max
    || new Set(value).size !== value.length || value.some(item => typeof item !== 'string' || !allowed.includes(item))) deny(code);
  const sorted = [...value].sort();
  if (sorted.some((item, index) => item !== value[index])) deny(code);
  return value;
}
function textList(value, code, max = 8) {
  if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length) deny(code);
  for (const item of value) safeText(item, code);
  const sorted = [...value].sort();
  if (sorted.some((item, index) => item !== value[index])) deny(code);
  return value;
}

export function grantDigest(value) {
  return sha256(JSON.stringify(Object.fromEntries(GRANT_KEYS.map(key => [key, value[key]]))));
}

export function validateGrant(value) {
  const grant = snapshot(value, 'rights_unverified');
  exact(grant, [...GRANT_KEYS, 'digest'], 'rights_unverified');
  if (grant.schema_version !== RIGHTS_EVIDENCE_SCHEMA) deny('rights_unverified');
  safeId(grant.rights_id, 'rights_unverified');
  safeId(grant.tenant_id, 'cross_tenant_reference');
  safeHash(grant.asset_ref_sha256, 'rights_unverified');
  safeHash(grant.subject_ref_sha256, 'rights_unverified');
  enumValue(grant.subject_kind, SUBJECT_KINDS, 'rights_unverified');
  if ((grant.subject_kind === 'asset') !== (grant.subject_ref_sha256 === grant.asset_ref_sha256)) deny('rights_unverified');
  safeHash(grant.evidence_digest, 'rights_unverified');
  safeHash(grant.source_ref_sha256, 'rights_unverified');
  enumValue(grant.grantor_kind, GRANTOR_KINDS, 'grantor_authority_invalid');
  safeHash(grant.grantor_principal_sha256, 'grantor_authority_invalid');
  safeHash(grant.grantor_identity_digest, 'grantor_authority_invalid');
  safeInteger(grant.grantor_authority_version, 'grantor_authority_invalid');
  enumValue(grant.provenance_kind, PROVENANCE_KINDS, 'rights_unverified');
  enumValue(grant.authority_basis, AUTHORITY_BASES, 'rights_unverified');
  enumList(grant.purposes, PURPOSES, 'rights_unverified');
  enumList(grant.platforms, PLATFORMS, 'rights_unverified');
  enumList(grant.audiences, AUDIENCES, 'rights_unverified');
  enumList(grant.territories, TERRITORIES, 'rights_unverified');
  enumValue(grant.paid_context, PAID_CONTEXTS, 'rights_unverified');
  enumList(grant.modifications, MODIFICATIONS, 'rights_unverified');
  if (grant.modifications.includes('none') && grant.modifications.length !== 1) deny('rights_unverified');
  if (grant.attribution_text !== null) safeText(grant.attribution_text, 'rights_unverified');
  enumList(grant.restrictions, RESTRICTIONS, 'rights_unverified', {min: 0, max: 4});
  for (const key of ['valid_from', 'valid_to', 'recorded_at']) safeInteger(grant[key], 'rights_unverified');
  if (grant.valid_to <= grant.valid_from || grant.recorded_at > grant.valid_from) deny('rights_unverified');
  enumValue(grant.status, GRANT_STATUSES, 'rights_unverified');
  if (grant.supersedes_rights_id !== null) safeId(grant.supersedes_rights_id, 'rights_unverified');
  if (grant.supersedes_rights_id === grant.rights_id) deny('rights_unverified');
  if (grant.status === 'superseded' && grant.supersedes_rights_id !== null) deny('rights_unverified');
  if (grant.provenance_kind === 'unknown_unverified' || grant.authority_basis === 'unknown') {
    if (grant.provenance_kind !== 'unknown_unverified' || grant.authority_basis !== 'unknown') deny('rights_unverified');
  } else if (grant.provenance_kind === 'owner_created') {
    if (grant.grantor_kind !== 'restaurant_owner' || grant.authority_basis !== 'creator_or_owner') deny('grantor_authority_invalid');
  } else if (grant.provenance_kind === 'documented_third_party_permission') {
    if (grant.authority_basis !== 'documented_permission') deny('grantor_authority_invalid');
  } else if (grant.provenance_kind === 'licensed_material' && grant.authority_basis !== 'license') {
    deny('grantor_authority_invalid');
  }
  safeHash(grant.digest, 'rights_unverified');
  if (grantDigest(grant) !== grant.digest) deny('rights_unverified');
  return freeze(grant);
}

export function validateUseRequest(value) {
  const use = snapshot(value, 'rights_scope_mismatch');
  exact(use, ['schema_version', 'tenant_id', 'asset_ref_sha256', 'purpose', 'platform',
    'audience', 'territory', 'use_at', 'paid', 'modifications', 'attribution_text',
    'endorsement', 'resale', 'sensitive_inference', 'sublicense', 'components'], 'rights_scope_mismatch');
  if (use.schema_version !== USE_REQUEST_SCHEMA) deny('rights_scope_mismatch');
  safeId(use.tenant_id, 'cross_tenant_reference');
  safeHash(use.asset_ref_sha256, 'rights_scope_mismatch');
  enumValue(use.purpose, PURPOSES, 'rights_scope_mismatch');
  enumValue(use.platform, PLATFORMS, 'rights_scope_mismatch');
  enumValue(use.audience, AUDIENCES, 'rights_scope_mismatch');
  enumValue(use.territory, TERRITORIES, 'rights_scope_mismatch');
  safeInteger(use.use_at, 'rights_scope_mismatch');
  if (typeof use.paid !== 'boolean') deny('rights_scope_mismatch');
  enumList(use.modifications, MODIFICATIONS, 'rights_scope_mismatch');
  if (use.modifications.includes('none') && use.modifications.length !== 1) deny('rights_scope_mismatch');
  if (use.attribution_text !== null) safeText(use.attribution_text, 'rights_scope_mismatch');
  for (const key of ['endorsement', 'resale', 'sensitive_inference', 'sublicense']) {
    if (typeof use[key] !== 'boolean') deny('rights_scope_mismatch');
  }
  if (!Array.isArray(use.components) || use.components.length > 16) deny('rights_scope_mismatch');
  use.components = use.components.map(component => {
    exact(component, ['subject_ref_sha256', 'subject_kind'], 'rights_scope_mismatch');
    safeHash(component.subject_ref_sha256, 'rights_scope_mismatch');
    enumValue(component.subject_kind, SUBJECT_KINDS, 'rights_scope_mismatch');
    if (component.subject_kind === 'asset' || component.subject_ref_sha256 === use.asset_ref_sha256) deny('rights_scope_mismatch');
    return component;
  });
  if (new Set(use.components.map(item => item.subject_ref_sha256)).size !== use.components.length) deny('rights_scope_mismatch');
  const sorted = [...use.components].sort((a, b) => a.subject_ref_sha256.localeCompare(b.subject_ref_sha256));
  if (sorted.some((item, index) => item.subject_ref_sha256 !== use.components[index].subject_ref_sha256)) deny('rights_scope_mismatch');
  return freeze(use);
}

export function validateGrantorAuthority(value) {
  const authority = snapshot(value, 'grantor_authority_invalid');
  exact(authority, ['schema_version', 'tenant_id', 'subject_ref_sha256', 'grantor_kind',
    'grantor_principal_sha256', 'grantor_identity_digest', 'authority_version', 'status'],
  'grantor_authority_invalid');
  if (authority.schema_version !== GRANTOR_AUTHORITY_SCHEMA) deny('grantor_authority_invalid');
  safeId(authority.tenant_id, 'cross_tenant_reference');
  safeHash(authority.subject_ref_sha256, 'grantor_authority_invalid');
  enumValue(authority.grantor_kind, GRANTOR_KINDS, 'grantor_authority_invalid');
  safeHash(authority.grantor_principal_sha256, 'grantor_authority_invalid');
  safeHash(authority.grantor_identity_digest, 'grantor_authority_invalid');
  safeInteger(authority.authority_version, 'grantor_authority_invalid');
  enumValue(authority.status, GRANTOR_AUTHORITY_STATUSES, 'grantor_authority_invalid');
  return freeze(authority);
}

export function validateLedger(value) {
  const ledger = snapshot(value, 'rights_unverified');
  exact(ledger, ['schema_version', 'tenant_id', 'asset_ref_sha256', 'revision', 'grants'], 'rights_unverified');
  if (ledger.schema_version !== RIGHTS_LEDGER_SCHEMA) deny('rights_unverified');
  safeId(ledger.tenant_id, 'cross_tenant_reference');
  safeHash(ledger.asset_ref_sha256, 'rights_unverified');
  safeInteger(ledger.revision, 'rights_unverified');
  if (!Array.isArray(ledger.grants) || ledger.grants.length > 64) deny('rights_unverified');
  ledger.grants = ledger.grants.map(validateGrant);
  if (new Set(ledger.grants.map(grant => grant.rights_id)).size !== ledger.grants.length) deny('rights_unverified');
  return freeze(ledger);
}

export function decisionDigest(value) {
  return sha256(JSON.stringify(value));
}
