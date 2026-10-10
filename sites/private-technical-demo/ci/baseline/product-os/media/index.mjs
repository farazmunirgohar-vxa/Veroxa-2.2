import {exact, safeHash, safeId, safeInteger, snapshot} from '../tenant/schema.mjs';
import {
  ACTOR_KINDS, PROPOSAL_ACTOR_KINDS, ASSESSMENT_RESULTS, ASSESSMENT_SCHEMA, ASSESSMENT_TYPES, DECISION_SCHEMA,
  DENIAL_CODES, DERIVATIVE_SCHEMA, MANIFEST_SCHEMA, MediaDeniedError, ORIGINAL_SCHEMA,
  RIGHTS_ELIGIBILITY_SCHEMA, assessmentDigest, canonical, deny, derivativeDigest, derivativeIdentity,
  eligibilityDigest, freeze, intendedUseDigest, manifestDigest, originalDigest, sha256,
  validateAssessment, validateDerivative, validateIntendedUse, validateManifest,
  validateOriginal, validateRightsDecision, validateRightsEligibility
} from './schema.mjs';
import {validateLineage} from './lineage.mjs';
import {validateCurrentRightsClosure, validateManifestClosure} from './manifest.mjs';
import {createRightsAuthority} from '../rights/authority.mjs';

export {
  ACTOR_KINDS, PROPOSAL_ACTOR_KINDS, ASSESSMENT_RESULTS, ASSESSMENT_SCHEMA, ASSESSMENT_TYPES, DECISION_SCHEMA,
  DENIAL_CODES, DERIVATIVE_SCHEMA, MANIFEST_SCHEMA, MediaDeniedError, ORIGINAL_SCHEMA,
  RIGHTS_ELIGIBILITY_SCHEMA, assessmentDigest, canonical, derivativeDigest, derivativeIdentity, eligibilityDigest,
  intendedUseDigest, manifestDigest, originalDigest, sha256, validateAssessment,
  validateDerivative, validateIntendedUse, validateLineage, validateManifest,
  validateCurrentRightsClosure, validateManifestClosure, validateOriginal, validateRightsDecision,
  validateRightsEligibility
};

const exactJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = code => { throw new MediaDeniedError(code); };
const DEPENDENCY_KEYS = Object.freeze(['observeContent', 'resolveAssessment', 'resolveDerivative',
  'resolveGrantorAuthority', 'resolveManifest', 'resolveOriginal', 'resolveRightsEligibility',
  'resolveRightsLedger', 'tenantScopeDeriver']);

export function createMediaAuthority(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) fail('component_failure');
  const keys = Reflect.ownKeys(input);
  if (keys.some(key => typeof key !== 'string') || keys.length !== DEPENDENCY_KEYS.length
    || [...keys].sort().some((key, index) => key !== DEPENDENCY_KEYS[index])) fail('component_failure');
  const descriptors = Object.getOwnPropertyDescriptors(input);
  if (Object.values(descriptors).some(row => typeof row.get === 'function' || typeof row.set === 'function')) {
    fail('component_failure');
  }
  const {tenantScopeDeriver, resolveManifest, resolveOriginal, resolveDerivative, resolveAssessment,
    resolveRightsEligibility, resolveRightsLedger, resolveGrantorAuthority, observeContent} = input;
  if (typeof tenantScopeDeriver?.deriveScope !== 'function' || typeof resolveManifest !== 'function'
    || typeof resolveOriginal !== 'function' || typeof resolveDerivative !== 'function'
    || typeof resolveAssessment !== 'function' || typeof resolveRightsEligibility !== 'function'
    || typeof resolveRightsLedger !== 'function' || typeof resolveGrantorAuthority !== 'function'
    || typeof observeContent !== 'function') fail('component_failure');
  let rightsAuthority;
  try {
    rightsAuthority = createRightsAuthority({tenantScopeDeriver, resolveRightsLedger,
      resolveGrantorAuthority});
  } catch { fail('component_failure'); }
  let active = false;
  return Object.freeze({
    assessUsage(input) {
      if (active) fail('component_failure');
      active = true;
      try {
        const request = snapshot(input, 'manifest_mismatch');
        exact(request, ['identityEvidence', 'target', 'proposal_actor', 'manifest',
          'expected_manifest_ref_sha256', 'now'], 'manifest_mismatch');
        exact(request.target, ['tenant_id', 'object_id'], 'cross_tenant_reference');
        safeId(request.target.tenant_id, 'cross_tenant_reference');
        safeId(request.target.object_id, 'cross_tenant_reference');
        exact(request.proposal_actor, ['kind', 'ref_sha256'], 'role_limit');
        if (!PROPOSAL_ACTOR_KINDS.includes(request.proposal_actor.kind)) fail('role_limit');
        safeHash(request.proposal_actor.ref_sha256, 'role_limit');
        safeHash(request.expected_manifest_ref_sha256, 'manifest_mismatch');
        safeInteger(request.now, 'manifest_mismatch');
        let scope;
        try {
          scope = tenantScopeDeriver.deriveScope({identityEvidence: request.identityEvidence,
            target: {...request.target, family: 'data', action: 'read'}});
        } catch { fail('cross_tenant_reference'); }
        const expectedObjectRef = sha256(`${request.target.tenant_id}/data/${request.target.object_id}`);
        if (scope?.schema_version !== 'product.tenant/scope/v1' || scope.decision !== 'allow'
          || scope.tenant_id !== request.target.tenant_id || scope.target?.tenant_id !== scope.tenant_id
          || scope.target.family !== 'data' || scope.target.action !== 'read'
          || scope.target.object_ref_sha256 !== expectedObjectRef
          || !['human', 'product_service'].includes(scope.principal_kind)
          || !/^[0-9a-f]{64}$/.test(scope.principal_ref_sha256)) fail('cross_tenant_reference');
        if ((request.proposal_actor.kind === 'product_service' && scope.principal_kind !== 'product_service')
          || (request.proposal_actor.kind === 'human' && scope.principal_kind !== 'human')
          || request.proposal_actor.ref_sha256 !== scope.principal_ref_sha256) fail('role_limit');
        const manifest = validateManifest(request.manifest);
        if (manifest.tenant_id !== scope.tenant_id || manifest.manifest_id !== request.target.object_id) {
          fail('cross_tenant_reference');
        }
        if (manifest.manifest_ref_sha256 !== request.expected_manifest_ref_sha256) fail('manifest_mismatch');
        const currentManifest = validateManifest(resolveManifest(freeze({tenant_id: scope.tenant_id,
          manifest_ref_sha256: manifest.manifest_ref_sha256})));
        if (!exactJson(currentManifest, manifest)) fail('manifest_mismatch');
        const originals = manifest.original_refs.map(ref => {
          const row = validateOriginal(resolveOriginal(freeze({tenant_id: scope.tenant_id,
            original_ref_sha256: ref})));
          if (row.tenant_id !== scope.tenant_id) fail('cross_tenant_reference');
          if (row.original_ref_sha256 !== ref) fail('ambiguous_reference');
          return row;
        });
        const derivatives = manifest.derivative_refs.map(ref => {
          const row = validateDerivative(resolveDerivative(freeze({tenant_id: scope.tenant_id,
            derivative_ref_sha256: ref})));
          if (row.tenant_id !== scope.tenant_id) fail('cross_tenant_reference');
          if (row.derivative_ref_sha256 !== ref) fail('ambiguous_reference');
          return row;
        });
        const lineage = validateLineage({tenant_id: scope.tenant_id, originals, derivatives});
        for (const component of lineage.components) {
          const observed = snapshot(observeContent(freeze({tenant_id: scope.tenant_id,
            component_ref_sha256: component.ref})), 'digest_mismatch');
          exact(observed, ['content_sha256', 'byte_length', 'media_type'], 'digest_mismatch');
          safeHash(observed.content_sha256, 'digest_mismatch');
          if (!Number.isSafeInteger(observed.byte_length) || observed.byte_length < 1
            || typeof observed.media_type !== 'string') fail('digest_mismatch');
          const record = component.kind === 'original'
            ? originals.find(row => row.original_ref_sha256 === component.ref)
            : derivatives.find(row => row.derivative_ref_sha256 === component.ref);
          const digest = component.kind === 'original' ? record.content_sha256 : record.output_sha256;
          if (observed.content_sha256 !== digest || observed.byte_length !== record.byte_length
            || observed.media_type !== record.media_type) fail('digest_mismatch');
        }
        const assessments = manifest.assessment_refs.map(ref => {
          const row = validateAssessment(resolveAssessment(freeze({tenant_id: scope.tenant_id,
            assessment_ref_sha256: ref})));
          if (row.tenant_id !== scope.tenant_id) fail('cross_tenant_reference');
          if (row.assessment_ref_sha256 !== ref) fail('assessment_stale');
          return row;
        });
        const rights = manifest.rights_refs.map(ref => {
          const row = validateRightsEligibility(resolveRightsEligibility(freeze({tenant_id: scope.tenant_id,
            eligibility_ref_sha256: ref})));
          if (row.tenant_id !== scope.tenant_id) fail('cross_tenant_reference');
          if (row.eligibility_ref_sha256 !== ref) fail('rights_ineligible');
          return row;
        });
        const closure = validateManifestClosure({manifest, lineage, assessments, rights, now: request.now});
        const assetRef = sha256(`${scope.tenant_id}/data/${request.target.object_id}`);
        const rightsByComponent = new Map(closure.rights.map(row => [row.component_ref_sha256, row]));
        const revisions = new Set(closure.rights.map(row => row.ledger_revision));
        if (revisions.size !== 1) fail('rights_ineligible');
        let currentRights;
        try {
          currentRights = rightsAuthority.assessUsage({identityEvidence: request.identityEvidence,
            target: request.target, expectedRevision: [...revisions][0], use: {
              schema_version: 'product.rights/use-request/v1', tenant_id: scope.tenant_id,
              asset_ref_sha256: assetRef, ...manifest.intended_use, use_at: request.now,
              components: closure.components.map(component => ({
                subject_ref_sha256: component.ref,
                subject_kind: rightsByComponent.get(component.ref).subject_kind
              })).sort((a, b) => a.subject_ref_sha256.localeCompare(b.subject_ref_sha256))
            }});
        } catch { fail('rights_ineligible'); }
        const acceptedRights = validateCurrentRightsClosure({manifest, closure,
          decision: currentRights, assetRef, now: request.now});
        const core = {schema_version: DECISION_SCHEMA, decision: 'eligible', tenant_id: scope.tenant_id,
          manifest_ref_sha256: manifest.manifest_ref_sha256, intended_use_digest: closure.intended_use_digest,
          component_refs: closure.components.map(item => item.ref).sort(),
          assessment_refs: manifest.assessment_refs, rights_refs: manifest.rights_refs,
          rights_decision_ref_sha256: acceptedRights.decision_ref_sha256,
          rights_ledger_revision: acceptedRights.ledger_revision,
          evaluated_at: request.now};
        return freeze({...core, decision_ref_sha256: sha256(canonical(core))});
      } catch (error) {
        if (error instanceof MediaDeniedError) throw error;
        if (typeof error?.code === 'string' && DENIAL_CODES.includes(error.code)) fail(error.code);
        fail('component_failure');
      } finally { active = false; }
    }
  });
}
