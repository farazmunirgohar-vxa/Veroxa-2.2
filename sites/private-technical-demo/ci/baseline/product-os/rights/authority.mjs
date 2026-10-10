import {exact, safeId, safeInteger, snapshot, freeze} from '../tenant/schema.mjs';
import {RightsDeniedError, validateGrantorAuthority, validateLedger, validateUseRequest, sha256} from './schema.mjs';
import {decideUsage} from './eligibility.mjs';

const fail = code => { throw new RightsDeniedError(code); };

/** Wire only accepted ARCH-TENANT and trusted immutable rights evidence storage. */
export function createRightsAuthority({tenantScopeDeriver, resolveRightsLedger, resolveGrantorAuthority}) {
  if (typeof tenantScopeDeriver?.deriveScope !== 'function' || typeof resolveRightsLedger !== 'function'
    || typeof resolveGrantorAuthority !== 'function') fail('rights_unverified');
  let active = false;
  let reentered = false;
  const revisions = new Map();
  return Object.freeze({
    assessUsage(input) {
      if (active) { reentered = true; fail('rights_unverified'); }
      active = true;
      reentered = false;
      try {
        const request = snapshot(input, 'rights_scope_mismatch');
        exact(request, ['identityEvidence', 'target', 'use', 'expectedRevision'], 'rights_scope_mismatch');
        exact(request.target, ['tenant_id', 'object_id'], 'cross_tenant_reference');
        safeId(request.target.tenant_id, 'cross_tenant_reference');
        safeId(request.target.object_id, 'cross_tenant_reference');
        safeInteger(request.expectedRevision, 'rights_unverified');
        const use = validateUseRequest(request.use);
        if (use.tenant_id !== request.target.tenant_id) fail('cross_tenant_reference');
        let scope;
        try {
          scope = tenantScopeDeriver.deriveScope({identityEvidence: request.identityEvidence,
            target: {...request.target, family: 'data', action: 'read'}});
        } catch { fail('cross_tenant_reference'); }
        if (reentered) fail('rights_unverified');
        const expectedObjectRef = sha256(`${scope?.tenant_id}/data/${request.target.object_id}`);
        if (scope?.schema_version !== 'product.tenant/scope/v1' || scope.decision !== 'allow'
          || scope.tenant_id !== request.target.tenant_id || scope.target?.tenant_id !== scope.tenant_id
          || scope.target.family !== 'data' || scope.target.action !== 'read'
          || scope.target.object_ref_sha256 !== expectedObjectRef || use.asset_ref_sha256 !== expectedObjectRef
          || !['human', 'product_service'].includes(scope.principal_kind)
          || !/^[0-9a-f]{64}$/.test(scope.principal_ref_sha256)
          || !/^[0-9a-f]{64}$/.test(scope.identity_evidence_digest)
          || !Number.isSafeInteger(scope.context_version) || scope.context_version < 1) fail('cross_tenant_reference');
        let ledger;
        try {
          ledger = validateLedger(resolveRightsLedger(freeze({tenant_id: scope.tenant_id,
            asset_ref_sha256: use.asset_ref_sha256})));
        } catch (error) {
          if (error instanceof RightsDeniedError) throw error;
          if (typeof error?.code === 'string' && [
            'rights_missing', 'rights_unverified', 'rights_scope_mismatch', 'rights_expired',
            'rights_revoked', 'rights_disputed', 'component_rights_missing',
            'grantor_authority_invalid', 'cross_tenant_reference'
          ].includes(error.code)) fail(error.code);
          fail('rights_unverified');
        }
        if (reentered) fail('rights_unverified');
        if (ledger.tenant_id !== scope.tenant_id || ledger.asset_ref_sha256 !== use.asset_ref_sha256
          || ledger.grants.some(grant => grant.tenant_id !== scope.tenant_id
            || grant.asset_ref_sha256 !== use.asset_ref_sha256)) fail('cross_tenant_reference');
        for (const grant of ledger.grants) {
          let grantor;
          try {
            grantor = validateGrantorAuthority(resolveGrantorAuthority(freeze({
              tenant_id: scope.tenant_id,
              subject_ref_sha256: grant.subject_ref_sha256,
              grantor_kind: grant.grantor_kind,
              grantor_principal_sha256: grant.grantor_principal_sha256
            })));
          } catch (error) {
            if (error instanceof RightsDeniedError && error.code === 'cross_tenant_reference') throw error;
            fail('grantor_authority_invalid');
          }
          if (reentered) fail('rights_unverified');
          if (grantor.tenant_id !== scope.tenant_id) fail('cross_tenant_reference');
          if (grantor.subject_ref_sha256 !== grant.subject_ref_sha256
            || grantor.grantor_kind !== grant.grantor_kind
            || grantor.grantor_principal_sha256 !== grant.grantor_principal_sha256
            || grantor.grantor_identity_digest !== grant.grantor_identity_digest
            || grantor.authority_version !== grant.grantor_authority_version
            || grantor.status !== 'active') fail('grantor_authority_invalid');
        }
        const ledgerDigest = sha256(JSON.stringify([ledger.tenant_id, ledger.asset_ref_sha256,
          ledger.revision, ledger.grants.map(grant => [grant.rights_id, grant.digest]).sort(([a], [b]) => a.localeCompare(b))]));
        const key = `${ledger.tenant_id}/${ledger.asset_ref_sha256}`;
        const seen = revisions.get(key);
        if (ledger.revision !== request.expectedRevision || ledger.revision < (seen?.revision ?? 1)
          || (ledger.revision === seen?.revision && seen.digest !== ledgerDigest)) fail('rights_unverified');
        revisions.set(key, {revision: ledger.revision, digest: ledgerDigest});
        const result = decideUsage({ledger, use});
        if (reentered) fail('rights_unverified');
        return result;
      } catch (error) {
        if (error instanceof RightsDeniedError) throw error;
        if (typeof error?.code === 'string' && [
          'rights_missing', 'rights_unverified', 'rights_scope_mismatch', 'rights_expired',
          'rights_revoked', 'rights_disputed', 'component_rights_missing',
          'grantor_authority_invalid', 'cross_tenant_reference'
        ].includes(error.code)) fail(error.code);
        fail('rights_unverified');
      } finally {
        active = false;
        reentered = false;
      }
    }
  });
}
