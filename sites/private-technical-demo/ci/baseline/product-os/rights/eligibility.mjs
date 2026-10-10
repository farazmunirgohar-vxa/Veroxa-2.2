import {freeze} from '../tenant/schema.mjs';
import {RIGHTS_DECISION_SCHEMA, decisionDigest} from './schema.mjs';

const denial = reason => freeze({schema_version: RIGHTS_DECISION_SCHEMA, decision: 'deny', reason});
const paidMatches = (grant, paid) => grant.paid_context === 'paid_and_organic'
  || (paid && grant.paid_context === 'paid_only') || (!paid && grant.paid_context === 'organic_only');
const scopeFingerprint = grant => JSON.stringify({
  purposes: grant.purposes, platforms: grant.platforms, audiences: grant.audiences,
  territories: grant.territories, paid_context: grant.paid_context,
  modifications: grant.modifications, attribution_text: grant.attribution_text,
  restrictions: grant.restrictions, valid_from: grant.valid_from, valid_to: grant.valid_to
});
const scopeMatches = (grant, use) => grant.purposes.includes(use.purpose)
  && grant.platforms.includes(use.platform) && grant.audiences.includes(use.audience)
  && grant.territories.includes(use.territory) && paidMatches(grant, use.paid)
  && use.modifications.every(item => grant.modifications.includes(item))
  && grant.attribution_text === use.attribution_text;
const restrictionMatches = (grant, use) => !(grant.restrictions.includes('no_endorsement') && use.endorsement)
  && !(grant.restrictions.includes('no_resale') && use.resale)
  && !(grant.restrictions.includes('no_sensitive_inference') && use.sensitive_inference)
  && !(grant.restrictions.includes('no_sublicense') && use.sublicense);

function decideSubject(grants, subject, use, component) {
  const rows = grants.filter(grant => grant.subject_ref_sha256 === subject.subject_ref_sha256
    && grant.subject_kind === subject.subject_kind);
  if (!rows.length) return {denial: denial(component ? 'component_rights_missing' : 'rights_missing')};
  if (rows.some(grant => grant.status === 'disputed')) return {denial: denial('rights_disputed')};
  if (rows.some(grant => grant.status === 'revoked')) return {denial: denial('rights_revoked')};
  if (rows.some(grant => grant.provenance_kind === 'unknown_unverified' || grant.authority_basis === 'unknown')) {
    return {denial: denial('rights_unverified')};
  }
  const active = rows.filter(grant => grant.status === 'active');
  if (!active.length) return {denial: denial('rights_unverified')};
  const current = active.filter(grant => grant.valid_from <= use.use_at && use.use_at < grant.valid_to);
  if (!current.length) {
    if (active.every(grant => grant.valid_to <= use.use_at)) return {denial: denial('rights_expired')};
    return {denial: denial('rights_scope_mismatch')};
  }
  const eligible = current.filter(grant => scopeMatches(grant, use));
  if (!eligible.length || eligible.some(grant => !restrictionMatches(grant, use))) {
    return {denial: denial('rights_scope_mismatch')};
  }
  if (new Set(eligible.map(scopeFingerprint)).size !== 1) return {denial: denial('rights_scope_mismatch')};
  const selected = [...eligible].sort((a, b) => a.rights_id.localeCompare(b.rights_id))[0];
  return {reference: freeze({rights_id: selected.rights_id, digest: selected.digest,
    evidence_digest: selected.evidence_digest, source_ref_sha256: selected.source_ref_sha256,
    subject_ref_sha256: selected.subject_ref_sha256, subject_kind: selected.subject_kind,
    grantor_principal_sha256: selected.grantor_principal_sha256,
    grantor_identity_digest: selected.grantor_identity_digest,
    grantor_authority_version: selected.grantor_authority_version,
    restrictions: selected.restrictions, attribution_text: selected.attribution_text})};
}

export function decideUsage({ledger, use}) {
  const subjects = [{subject_ref_sha256: use.asset_ref_sha256, subject_kind: 'asset'}, ...use.components];
  const references = [];
  for (let index = 0; index < subjects.length; index += 1) {
    const result = decideSubject(ledger.grants, subjects[index], use, index > 0);
    if (result.denial) return result.denial;
    references.push(result.reference);
  }
  const basis = {schema_version: RIGHTS_DECISION_SCHEMA, decision: 'eligible',
    tenant_id: ledger.tenant_id, asset_ref_sha256: use.asset_ref_sha256,
    ledger_revision: ledger.revision, purpose: use.purpose, platform: use.platform,
    audience: use.audience, territory: use.territory, use_at: use.use_at, paid: use.paid,
    modifications: use.modifications, attribution_text: use.attribution_text,
    endorsement: use.endorsement, resale: use.resale,
    sensitive_inference: use.sensitive_inference, sublicense: use.sublicense,
    rights_references: references.sort((a, b) => a.subject_ref_sha256.localeCompare(b.subject_ref_sha256))};
  return freeze({...basis, decision_ref_sha256: decisionDigest(basis)});
}
