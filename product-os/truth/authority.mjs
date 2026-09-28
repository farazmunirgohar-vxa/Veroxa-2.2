import {exact, safeId, safeInteger, snapshot, freeze} from '../tenant/schema.mjs';
import {TruthDeniedError, validateClaim, validateLedger, sha256} from './schema.mjs';
import {decideClaim} from './claims.mjs';

const fail = code => { throw new TruthDeniedError(code); };

/** Wire only accepted ARCH-TENANT and server-owned atomic evidence storage. */
export function createTruthAuthority({tenantScopeDeriver, resolveEvidenceLedger, appendOwnerConfirmation, clock}) {
  if (typeof tenantScopeDeriver?.deriveScope !== 'function' || typeof resolveEvidenceLedger !== 'function'
    || typeof appendOwnerConfirmation !== 'function' || typeof clock !== 'function') fail('unavailable');
  let active = false;
  let reentered = false;
  const revisions = new Map();
  function operation(input, action, execute) {
    if (active) { reentered = true; fail('unavailable'); }
    active = true;
    reentered = false;
    try {
      const request = snapshot(input, 'invalid_request');
      const keys = action === 'write' ? ['identityEvidence', 'target', 'claim', 'sourceEvidenceId', 'expectedRevision']
        : ['identityEvidence', 'target', 'claim', 'expectedRevision'];
      exact(request, keys, 'invalid_request');
      exact(request.target, ['tenant_id', 'object_id'], 'scope_denied');
      safeId(request.target.tenant_id, 'scope_denied');
      safeId(request.target.object_id, 'scope_denied');
      safeInteger(request.expectedRevision, 'stale');
      const claim = validateClaim(request.claim);
      let scope;
      try {
        scope = tenantScopeDeriver.deriveScope({identityEvidence: request.identityEvidence,
          target: {...request.target, family: 'data', action}});
      } catch { fail('scope_denied'); }
      if (reentered) fail('unavailable');
      if (scope?.schema_version !== 'product.tenant/scope/v1' || scope.decision !== 'allow'
        || scope.tenant_id !== request.target.tenant_id || scope.target?.tenant_id !== scope.tenant_id
        || scope.target.family !== 'data' || scope.target.action !== action
        || scope.target.object_ref_sha256 !== sha256(`${scope.tenant_id}/data/${request.target.object_id}`)
        || !['human', 'product_service'].includes(scope.principal_kind)
        || !/^[0-9a-f]{64}$/.test(scope.principal_ref_sha256)
        || !/^[0-9a-f]{64}$/.test(scope.identity_evidence_digest)
        || !Number.isSafeInteger(scope.context_version) || scope.context_version < 1) fail('scope_denied');
      let now;
      try { now = clock(); } catch { fail('unavailable'); }
      if (!Number.isSafeInteger(now) || now < 1) fail('unavailable');
      let ledger;
      try { ledger = validateLedger(resolveEvidenceLedger(freeze({tenant_id: scope.tenant_id,
        object_ref_sha256: scope.target.object_ref_sha256, category: claim.category}))); }
      catch { fail('unavailable'); }
      if (reentered) fail('unavailable');
      if (ledger.tenant_id !== scope.tenant_id || ledger.object_ref_sha256 !== scope.target.object_ref_sha256
        || ledger.records.some(record => record.tenant_id !== scope.tenant_id
          || record.object_ref_sha256 !== scope.target.object_ref_sha256)) fail('scope_denied');
      const key = `${scope.tenant_id}/${scope.target.object_ref_sha256}`;
      const seen = revisions.get(key);
      const ledgerDigest = sha256(JSON.stringify([ledger.tenant_id, ledger.object_ref_sha256,
        ledger.revision, ledger.records.map(record => [record.evidence_id, record.digest])
          .sort(([a], [b]) => a.localeCompare(b))]));
      if (ledger.revision !== request.expectedRevision || ledger.revision < (seen?.revision ?? 1)
        || (ledger.revision === seen?.revision && seen.digest !== null && seen.digest !== ledgerDigest)) fail('stale');
      revisions.set(key, {revision: ledger.revision, digest: ledgerDigest});
      const result = execute({request, scope, claim, ledger, now});
      if (reentered) fail('unavailable');
      return result;
    } catch (error) {
      if (error instanceof TruthDeniedError) throw error;
      fail('unavailable');
    } finally { active = false; reentered = false; }
  }
  return Object.freeze({
    assessClaim(input) {
      return operation(input, 'read', decideClaim);
    },
    confirmOwnerFact(input) {
      return operation(input, 'write', ({request, scope, claim, ledger, now}) => {
        if (scope.principal_kind !== 'human'
          || request.identityEvidence?.roleEvidence?.role !== 'restaurant_owner') fail('role_denied');
        safeId(request.sourceEvidenceId, 'invalid_request');
        const source = ledger.records.find(record => record.evidence_id === request.sourceEvidenceId);
        if (!source || source.category !== claim.category || source.wording !== claim.wording
          || source.status !== 'current' || source.valid_from > claim.valid_from
          || source.valid_to < claim.valid_to || source.expires_at <= now
          || source.observed_at > now
          || (source.source_kind !== 'private_hypothesis' && source.verified_at > now)) fail('unsupported');
        // This command must be persisted atomically at expectedRevision by the
        // trusted server. The result is pending; only a fresh ledger can qualify a claim.
        const command = freeze({tenant_id: scope.tenant_id, object_ref_sha256: scope.target.object_ref_sha256,
          expected_revision: ledger.revision, source_evidence_id: source.evidence_id,
          source_digest: source.digest, category: claim.category, wording: claim.wording,
          valid_from: claim.valid_from, valid_to: claim.valid_to,
          principal_ref_sha256: scope.principal_ref_sha256,
          identity_evidence_digest: scope.identity_evidence_digest,
          context_version: scope.context_version, confirmed_at: now});
        let receipt;
        try { receipt = appendOwnerConfirmation(command); } catch { fail('unavailable'); }
        // A synchronous trusted receipt is required; a Promise is never taken
        // as a completed append in this source-only reference.
        try {
          const ack = snapshot(receipt, 'unavailable');
          exact(ack, ['tenant_id', 'object_ref_sha256', 'expected_revision', 'new_revision', 'source_digest'], 'unavailable');
          if (ack.tenant_id !== command.tenant_id || ack.object_ref_sha256 !== command.object_ref_sha256
            || ack.expected_revision !== command.expected_revision || ack.source_digest !== command.source_digest
            || !Number.isSafeInteger(ack.new_revision) || ack.new_revision <= ack.expected_revision) fail('unavailable');
          revisions.set(`${scope.tenant_id}/${scope.target.object_ref_sha256}`, {revision: ack.new_revision, digest: null});
          return freeze({schema_version: 'product.truth/confirmation-request/v1', decision: 'pending',
            expected_revision: ledger.revision, next_revision: ack.new_revision});
        } catch { fail('unavailable'); }
      });
    },
    flagSuspectedError(input) {
      return operation(input, 'read', ({request, scope, claim, ledger}) => freeze({
        schema_version: 'product.truth/clarification-request/v1', decision: 'advisory_only',
        tenant_id: scope.tenant_id, object_ref_sha256: scope.target.object_ref_sha256,
        category: claim.category, expected_revision: ledger.revision,
        // Never authorizes or changes the restaurant-owned fact.
        claim_ref_sha256: null
      }));
    }
  });
}
