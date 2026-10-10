import {
  MediaDeniedError, deny, intendedUseDigest, validateAssessment, validateManifest,
  validateRightsDecision, validateRightsEligibility, freeze
} from './schema.mjs';

const exactJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function validateManifestClosure({manifest: input, lineage, assessments, rights, now}) {
  const manifest = validateManifest(input);
  if (!Number.isSafeInteger(now) || now < 1) deny('manifest_mismatch');
  const originals = lineage.originals.map(row => row.original_ref_sha256).sort();
  const derivatives = lineage.derivatives.map(row => row.derivative_ref_sha256).sort();
  if (!exactJson(manifest.original_refs, originals) || !exactJson(manifest.derivative_refs, derivatives)) {
    deny('manifest_mismatch');
  }
  const components = lineage.components;
  let checkedAssessments;
  let checkedRights;
  try {
    checkedAssessments = assessments.map(validateAssessment);
    checkedRights = rights.map(validateRightsEligibility);
  } catch (error) {
    if (error instanceof MediaDeniedError) throw error;
    deny('component_failure');
  }
  const assessmentRefs = checkedAssessments.map(row => row.assessment_ref_sha256).sort();
  const rightsRefs = checkedRights.map(row => row.eligibility_ref_sha256).sort();
  if (!exactJson(manifest.assessment_refs, assessmentRefs) || !exactJson(manifest.rights_refs, rightsRefs)) {
    deny('manifest_mismatch');
  }
  const byInput = new Map();
  for (const assessment of checkedAssessments) {
    if (assessment.tenant_id !== manifest.tenant_id) deny('cross_tenant_reference');
    const existing = byInput.get(assessment.input_ref_sha256);
    if (existing && existing.assessment_ref_sha256 !== assessment.assessment_ref_sha256) {
      deny('assessment_equivocated');
    }
    byInput.set(assessment.input_ref_sha256, assessment);
  }
  for (const component of components) {
    const assessment = byInput.get(component.ref);
    if (!assessment) deny('assessment_missing');
    if (assessment.input_digest !== component.content_digest || assessment.input_version !== component.version) {
      deny('assessment_stale');
    }
    if (assessment.expires_at <= now) deny('assessment_stale');
    if (assessment.result !== 'pass') deny('component_failure');
  }
  if (byInput.size !== components.length) deny('manifest_mismatch');
  const useDigest = intendedUseDigest(manifest.intended_use);
  const byComponent = new Map();
  for (const eligibility of checkedRights) {
    if (eligibility.tenant_id !== manifest.tenant_id) deny('cross_tenant_reference');
    if (byComponent.has(eligibility.component_ref_sha256)) deny('rights_ineligible');
    byComponent.set(eligibility.component_ref_sha256, eligibility);
  }
  for (const component of components) {
    const eligibility = byComponent.get(component.ref);
    if (!eligibility || eligibility.intended_use_digest !== useDigest
      || eligibility.expires_at <= now || eligibility.evaluated_at > now) deny('rights_ineligible');
  }
  if (byComponent.size !== components.length) deny('manifest_mismatch');
  return freeze({manifest, assessments: checkedAssessments, rights: checkedRights,
    intended_use_digest: useDigest, components});
}

export function validateCurrentRightsClosure({manifest, closure, decision: input, assetRef, now}) {
  let decision;
  try { decision = validateRightsDecision(input); } catch { deny('rights_ineligible'); }
  const use = manifest.intended_use;
  if (decision.tenant_id !== manifest.tenant_id || decision.asset_ref_sha256 !== assetRef
    || decision.use_at !== now || decision.purpose !== use.purpose || decision.platform !== use.platform
    || decision.audience !== use.audience || decision.territory !== use.territory
    || decision.paid !== use.paid || !exactJson(decision.modifications, use.modifications)
    || decision.attribution_text !== use.attribution_text || decision.endorsement !== use.endorsement
    || decision.resale !== use.resale || decision.sensitive_inference !== use.sensitive_inference
    || decision.sublicense !== use.sublicense) deny('rights_ineligible');
  const revisions = new Set(closure.rights.map(row => row.ledger_revision));
  if (revisions.size !== 1 || !revisions.has(decision.ledger_revision)) deny('rights_ineligible');
  const references = new Map(decision.rights_references.map(reference => [
    `${reference.subject_ref_sha256}/${reference.subject_kind}`, reference
  ]));
  if (references.size !== closure.components.length + 1 || !references.has(`${assetRef}/asset`)) {
    deny('rights_ineligible');
  }
  for (const component of closure.components) {
    const historical = closure.rights.find(row => row.component_ref_sha256 === component.ref);
    const current = references.get(`${component.ref}/${historical.subject_kind}`);
    if (!current) deny('rights_ineligible');
    const currentRefs = [current.digest, current.evidence_digest, current.source_ref_sha256].sort();
    if (!exactJson(currentRefs, historical.rights_evidence_refs)) deny('rights_ineligible');
  }
  return decision;
}
