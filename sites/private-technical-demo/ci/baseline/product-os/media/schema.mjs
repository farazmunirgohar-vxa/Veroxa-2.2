import crypto from 'node:crypto';
import {exact, safeHash, safeId, safeInteger, snapshot, freeze} from '../tenant/schema.mjs';
import {
  AUDIENCES, MODIFICATIONS, PLATFORMS, PURPOSES, RESTRICTIONS, RIGHTS_DECISION_SCHEMA,
  SUBJECT_KINDS, TERRITORIES, decisionDigest
} from '../rights/schema.mjs';

export const ORIGINAL_SCHEMA = 'product.media/original/v1';
export const DERIVATIVE_SCHEMA = 'product.media/derivative/v1';
export const ASSESSMENT_SCHEMA = 'product.media/assessment/v1';
export const RIGHTS_ELIGIBILITY_SCHEMA = 'product.media/rights-eligibility/v1';
export const MANIFEST_SCHEMA = 'product.media/manifest/v1';
export const DECISION_SCHEMA = 'product.media/decision/v1';
export const ACTOR_KINDS = Object.freeze(['restaurant_owner', 'team_member', 'ai_model', 'product_service']);
export const PROPOSAL_ACTOR_KINDS = Object.freeze(['human', 'product_service']);
export const ASSESSMENT_TYPES = Object.freeze(['technical_quality', 'pixel_only_content', 'safety']);
export const ASSESSMENT_RESULTS = Object.freeze(['pass', 'fail', 'abstain']);
export const DENIAL_CODES = Object.freeze([
  'malformed_media_identity', 'digest_mismatch', 'missing_lineage', 'lineage_cycle',
  'stale_derivative', 'assessment_missing', 'assessment_stale', 'assessment_equivocated',
  'manifest_mismatch', 'component_failure', 'rights_ineligible',
  'cross_tenant_reference', 'role_limit', 'ambiguous_reference'
]);

export class MediaDeniedError extends Error {
  constructor(code) { super(code); this.name = 'MediaDeniedError'; this.code = code; }
}
export const deny = code => { throw new MediaDeniedError(code); };
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function text(value, code, max = 128) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max
    || /[\u0000-\u001f\u007f]/u.test(value)) deny(code);
  return value;
}
function enumValue(value, allowed, code) {
  if (typeof value !== 'string' || !allowed.includes(value)) deny(code);
  return value;
}
function natural(value, code, {zero = false} = {}) {
  if (!Number.isSafeInteger(value) || value < (zero ? 0 : 1)) deny(code);
  return value;
}
function sortedHashes(value, code, {min = 0, max = 64} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max
    || new Set(value).size !== value.length) deny(code);
  for (const item of value) safeHash(item, code);
  const sorted = [...value].sort();
  if (sorted.some((item, index) => item !== value[index])) deny(code);
  return value;
}
function sortedText(value, code, {min = 0, max = 16} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max
    || new Set(value).size !== value.length) deny(code);
  for (const item of value) text(item, code, 128);
  const sorted = [...value].sort();
  if (sorted.some((item, index) => item !== value[index])) deny(code);
  return value;
}
function exactScalarObject(value, code) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) deny(code);
  const keys = Object.keys(value);
  if (keys.length > 16 || Reflect.ownKeys(value).length !== keys.length) deny(code);
  if ([...keys].sort().some((key, index) => key !== keys[index])) deny(code);
  for (const key of keys) {
    text(key, code, 64);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    const item = value[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable
      || !(['string', 'boolean', 'number'].includes(typeof item)) || item === null
      || (typeof item === 'string' && (item.length > 128 || /[\u0000-\u001f\u007f]/u.test(item)))
      || (typeof item === 'number' && !Number.isSafeInteger(item))) deny(code);
  }
  return value;
}

const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
export const originalDigest = value => sha256(canonical(without(value, 'original_ref_sha256')));
export const derivativeDigest = value => sha256(canonical(without(value, 'derivative_record_digest')));
export const derivativeIdentity = value => sha256(`${value.tenant_id}/derivative/${value.derivative_id}/${value.version}`);
export const assessmentDigest = value => sha256(canonical(without(value, 'assessment_ref_sha256')));
export const eligibilityDigest = value => sha256(canonical(without(value, 'eligibility_ref_sha256')));
export const manifestDigest = value => sha256(canonical(without(value, 'manifest_ref_sha256')));
export const intendedUseDigest = value => sha256(canonical(value));

export function validateOriginal(value) {
  const row = snapshot(value, 'malformed_media_identity');
  exact(row, ['schema_version', 'tenant_id', 'object_id', 'object_ref_sha256', 'content_sha256',
    'byte_length', 'media_type', 'ingestion_evidence_ref_sha256', 'version', 'recorded_at',
    'original_ref_sha256'], 'malformed_media_identity');
  if (row.schema_version !== ORIGINAL_SCHEMA) deny('malformed_media_identity');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.object_id, 'malformed_media_identity');
  safeHash(row.object_ref_sha256, 'malformed_media_identity');
  if (row.object_ref_sha256 !== sha256(`${row.tenant_id}/media/${row.object_id}`)) deny('malformed_media_identity');
  safeHash(row.content_sha256, 'digest_mismatch');
  natural(row.byte_length, 'digest_mismatch');
  text(row.media_type, 'malformed_media_identity', 96);
  if (!/^(image|video|audio)\/[a-z0-9.+-]+$/u.test(row.media_type)) deny('malformed_media_identity');
  safeHash(row.ingestion_evidence_ref_sha256, 'malformed_media_identity');
  safeInteger(row.version, 'malformed_media_identity');
  safeInteger(row.recorded_at, 'malformed_media_identity');
  safeHash(row.original_ref_sha256, 'malformed_media_identity');
  if (originalDigest(row) !== row.original_ref_sha256) deny('digest_mismatch');
  return freeze(row);
}

export function validateDerivative(value) {
  const row = snapshot(value, 'stale_derivative');
  exact(row, ['schema_version', 'tenant_id', 'derivative_id', 'parent_ref_sha256', 'parent_kind',
    'parent_version', 'transform_id', 'transform_parameters', 'tool_name', 'tool_version',
    'tool_evidence_ref_sha256', 'output_sha256', 'byte_length', 'media_type', 'actor_kind',
    'actor_ref_sha256', 'version', 'created_at', 'derivative_ref_sha256',
    'derivative_record_digest'], 'stale_derivative');
  if (row.schema_version !== DERIVATIVE_SCHEMA) deny('stale_derivative');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.derivative_id, 'stale_derivative');
  safeHash(row.parent_ref_sha256, 'missing_lineage');
  enumValue(row.parent_kind, ['original', 'derivative'], 'missing_lineage');
  safeInteger(row.parent_version, 'stale_derivative');
  safeId(row.transform_id, 'stale_derivative');
  exactScalarObject(row.transform_parameters, 'stale_derivative');
  text(row.tool_name, 'stale_derivative', 96);
  text(row.tool_version, 'stale_derivative', 96);
  safeHash(row.tool_evidence_ref_sha256, 'stale_derivative');
  safeHash(row.output_sha256, 'digest_mismatch');
  natural(row.byte_length, 'digest_mismatch');
  text(row.media_type, 'stale_derivative', 96);
  if (!/^(image|video|audio)\/[a-z0-9.+-]+$/u.test(row.media_type)) deny('stale_derivative');
  enumValue(row.actor_kind, ACTOR_KINDS, 'role_limit');
  safeHash(row.actor_ref_sha256, 'role_limit');
  safeInteger(row.version, 'stale_derivative');
  safeInteger(row.created_at, 'stale_derivative');
  safeHash(row.derivative_ref_sha256, 'stale_derivative');
  if (derivativeIdentity(row) !== row.derivative_ref_sha256) deny('stale_derivative');
  safeHash(row.derivative_record_digest, 'stale_derivative');
  if (derivativeDigest(row) !== row.derivative_record_digest) deny('digest_mismatch');
  return freeze(row);
}

export function validateAssessment(value) {
  const row = snapshot(value, 'assessment_missing');
  exact(row, ['schema_version', 'tenant_id', 'assessment_id', 'input_ref_sha256', 'input_digest',
    'input_version', 'assessment_type', 'assessor_kind', 'assessor_ref_sha256',
    'model_or_ruleset_version', 'result', 'confidence_basis_points', 'limitations',
    'evidence_ref_sha256', 'assessed_at', 'expires_at', 'version', 'assessment_ref_sha256'],
  'assessment_missing');
  if (row.schema_version !== ASSESSMENT_SCHEMA) deny('assessment_missing');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.assessment_id, 'assessment_missing');
  safeHash(row.input_ref_sha256, 'assessment_missing');
  safeHash(row.input_digest, 'assessment_missing');
  safeInteger(row.input_version, 'assessment_missing');
  enumValue(row.assessment_type, ASSESSMENT_TYPES, 'assessment_missing');
  enumValue(row.assessor_kind, ACTOR_KINDS, 'role_limit');
  safeHash(row.assessor_ref_sha256, 'assessment_missing');
  text(row.model_or_ruleset_version, 'assessment_missing', 96);
  enumValue(row.result, ASSESSMENT_RESULTS, 'assessment_missing');
  natural(row.confidence_basis_points, 'assessment_missing', {zero: true});
  if (row.confidence_basis_points > 10000) deny('assessment_missing');
  sortedText(row.limitations, 'assessment_missing');
  safeHash(row.evidence_ref_sha256, 'assessment_missing');
  safeInteger(row.assessed_at, 'assessment_missing');
  safeInteger(row.expires_at, 'assessment_missing');
  if (row.expires_at <= row.assessed_at) deny('assessment_stale');
  safeInteger(row.version, 'assessment_missing');
  safeHash(row.assessment_ref_sha256, 'assessment_missing');
  if (assessmentDigest(row) !== row.assessment_ref_sha256) deny('digest_mismatch');
  return freeze(row);
}

export function validateIntendedUse(value) {
  const use = snapshot(value, 'manifest_mismatch');
  exact(use, ['purpose', 'platform', 'audience', 'territory', 'paid', 'modifications',
    'attribution_text', 'endorsement', 'resale', 'sensitive_inference', 'sublicense'],
  'manifest_mismatch');
  for (const key of ['purpose', 'platform', 'audience', 'territory']) text(use[key], 'manifest_mismatch', 64);
  if (typeof use.paid !== 'boolean') deny('manifest_mismatch');
  sortedText(use.modifications, 'manifest_mismatch', {min: 1});
  if (use.attribution_text !== null) text(use.attribution_text, 'manifest_mismatch', 256);
  for (const key of ['endorsement', 'resale', 'sensitive_inference', 'sublicense']) {
    if (typeof use[key] !== 'boolean') deny('manifest_mismatch');
  }
  return freeze(use);
}

export function validateRightsEligibility(value) {
  const row = snapshot(value, 'rights_ineligible');
  exact(row, ['schema_version', 'tenant_id', 'component_ref_sha256', 'intended_use_digest',
    'rights_contract', 'subject_kind', 'decision', 'decision_ref_sha256', 'rights_evidence_refs',
    'ledger_revision', 'evaluated_at', 'expires_at', 'eligibility_ref_sha256'], 'rights_ineligible');
  if (row.schema_version !== RIGHTS_ELIGIBILITY_SCHEMA || row.rights_contract !== 'ARCH-RIGHTS'
    || row.decision !== 'eligible') deny('rights_ineligible');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeHash(row.component_ref_sha256, 'rights_ineligible');
  safeHash(row.intended_use_digest, 'rights_ineligible');
  enumValue(row.subject_kind, SUBJECT_KINDS.filter(kind => kind !== 'asset'), 'rights_ineligible');
  safeHash(row.decision_ref_sha256, 'rights_ineligible');
  sortedHashes(row.rights_evidence_refs, 'rights_ineligible', {min: 1});
  safeInteger(row.ledger_revision, 'rights_ineligible');
  safeInteger(row.evaluated_at, 'rights_ineligible');
  safeInteger(row.expires_at, 'rights_ineligible');
  if (row.expires_at <= row.evaluated_at) deny('rights_ineligible');
  safeHash(row.eligibility_ref_sha256, 'rights_ineligible');
  if (eligibilityDigest(row) !== row.eligibility_ref_sha256) deny('rights_ineligible');
  return freeze(row);
}

export function validateRightsDecision(value) {
  const row = snapshot(value, 'rights_ineligible');
  exact(row, ['schema_version', 'decision', 'tenant_id', 'asset_ref_sha256', 'ledger_revision',
    'purpose', 'platform', 'audience', 'territory', 'use_at', 'paid', 'modifications',
    'attribution_text', 'endorsement', 'resale', 'sensitive_inference', 'sublicense',
    'rights_references', 'decision_ref_sha256'], 'rights_ineligible');
  if (row.schema_version !== RIGHTS_DECISION_SCHEMA || row.decision !== 'eligible') deny('rights_ineligible');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeHash(row.asset_ref_sha256, 'rights_ineligible');
  safeInteger(row.ledger_revision, 'rights_ineligible');
  enumValue(row.purpose, PURPOSES, 'rights_ineligible');
  enumValue(row.platform, PLATFORMS, 'rights_ineligible');
  enumValue(row.audience, AUDIENCES, 'rights_ineligible');
  enumValue(row.territory, TERRITORIES, 'rights_ineligible');
  safeInteger(row.use_at, 'rights_ineligible');
  if (typeof row.paid !== 'boolean') deny('rights_ineligible');
  if (!Array.isArray(row.modifications) || row.modifications.length < 1
    || row.modifications.some(item => !MODIFICATIONS.includes(item))) deny('rights_ineligible');
  sortedText(row.modifications, 'rights_ineligible', {min: 1});
  if (row.attribution_text !== null) text(row.attribution_text, 'rights_ineligible', 256);
  for (const key of ['endorsement', 'resale', 'sensitive_inference', 'sublicense']) {
    if (typeof row[key] !== 'boolean') deny('rights_ineligible');
  }
  if (!Array.isArray(row.rights_references) || row.rights_references.length < 1
    || row.rights_references.length > 65) deny('rights_ineligible');
  row.rights_references = row.rights_references.map(reference => {
    exact(reference, ['rights_id', 'digest', 'evidence_digest', 'source_ref_sha256',
      'subject_ref_sha256', 'subject_kind', 'grantor_principal_sha256',
      'grantor_identity_digest', 'grantor_authority_version', 'restrictions',
      'attribution_text'], 'rights_ineligible');
    text(reference.rights_id, 'rights_ineligible', 128);
    for (const key of ['digest', 'evidence_digest', 'source_ref_sha256', 'subject_ref_sha256',
      'grantor_principal_sha256', 'grantor_identity_digest']) safeHash(reference[key], 'rights_ineligible');
    enumValue(reference.subject_kind, SUBJECT_KINDS, 'rights_ineligible');
    safeInteger(reference.grantor_authority_version, 'rights_ineligible');
    if (!Array.isArray(reference.restrictions)
      || reference.restrictions.some(item => !RESTRICTIONS.includes(item))) deny('rights_ineligible');
    sortedText(reference.restrictions, 'rights_ineligible');
    if (reference.attribution_text !== null) text(reference.attribution_text, 'rights_ineligible', 256);
    return reference;
  });
  const referenceKeys = row.rights_references.map(reference => `${reference.subject_ref_sha256}/${reference.subject_kind}`);
  if (new Set(referenceKeys).size !== referenceKeys.length
    || [...referenceKeys].sort().some((key, index) => key !== referenceKeys[index])) deny('rights_ineligible');
  safeHash(row.decision_ref_sha256, 'rights_ineligible');
  const {decision_ref_sha256: _decisionRef, ...basis} = row;
  if (decisionDigest(basis) !== row.decision_ref_sha256) deny('rights_ineligible');
  return freeze(row);
}

export function validateManifest(value) {
  const row = snapshot(value, 'manifest_mismatch');
  exact(row, ['schema_version', 'tenant_id', 'manifest_id', 'intended_use', 'original_refs',
    'derivative_refs', 'assessment_refs', 'rights_refs', 'created_by_kind',
    'created_by_ref_sha256', 'created_at', 'version', 'manifest_ref_sha256'], 'manifest_mismatch');
  if (row.schema_version !== MANIFEST_SCHEMA) deny('manifest_mismatch');
  safeId(row.tenant_id, 'cross_tenant_reference');
  safeId(row.manifest_id, 'manifest_mismatch');
  row.intended_use = validateIntendedUse(row.intended_use);
  sortedHashes(row.original_refs, 'manifest_mismatch');
  sortedHashes(row.derivative_refs, 'manifest_mismatch');
  sortedHashes(row.assessment_refs, 'manifest_mismatch');
  sortedHashes(row.rights_refs, 'manifest_mismatch');
  if (row.original_refs.length + row.derivative_refs.length < 1) deny('manifest_mismatch');
  enumValue(row.created_by_kind, ACTOR_KINDS, 'role_limit');
  safeHash(row.created_by_ref_sha256, 'role_limit');
  safeInteger(row.created_at, 'manifest_mismatch');
  safeInteger(row.version, 'manifest_mismatch');
  safeHash(row.manifest_ref_sha256, 'manifest_mismatch');
  if (manifestDigest(row) !== row.manifest_ref_sha256) deny('manifest_mismatch');
  return freeze(row);
}

export {freeze};
