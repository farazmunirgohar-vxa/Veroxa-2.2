import {snapshot, exact, freeze, safeId, safeInteger} from '../tenant/schema.mjs';
import {createPostgresScopeAdapter} from '../tenant/postgres-resolvers.mjs';
import {createTruthAuthority} from './authority.mjs';
import {createPostgresTruthResolvers} from './postgres-resolvers.mjs';
import {TruthDeniedError, validateClaim, sha256} from './schema.mjs';

const fail = code => { throw new TruthDeniedError(code); };
const captured = Symbol('validated confirmation command');

export function createPostgresTruthApiGuard({identityDeriver, query, clock}) {
  if (typeof query !== 'function' || typeof clock !== 'function') fail('unavailable');
  const scopeAdapter = createPostgresScopeAdapter({identityDeriver, query, clock});
  const ledgerAdapter = createPostgresTruthResolvers({query});
  let active = false;
  let slot = null;
  let used = null;
  let command = null;

  const truth = createTruthAuthority({
    tenantScopeDeriver: Object.freeze({deriveScope(value) {
      if (!slot || used?.scope || JSON.stringify(snapshot(value, 'scope_denied')) !== slot.scopeRequest) fail('scope_denied');
      used.scope = true;
      return slot.scope;
    }}),
    resolveEvidenceLedger(value) {
      if (!slot || !used?.scope || used.ledger
        || JSON.stringify(snapshot(value, 'unavailable')) !== slot.ledgerSelector) fail('unavailable');
      used.ledger = true;
      return slot.ledger;
    },
    appendOwnerConfirmation(value) {
      if (!slot || !used?.ledger || used.append || command) fail('unavailable');
      used.append = true;
      command = freeze(snapshot(value, 'unavailable'));
      throw captured;
    }, clock
  });

  async function operation(request, kind) {
    if (active) fail('unavailable');
    active = true;
    try {
      const input = freeze(snapshot(request, 'invalid_request'));
      exact(input, kind === 'confirm'
        ? ['identityEvidence','target','claim','sourceEvidenceId','expectedRevision']
        : ['identityEvidence','target','claim','expectedRevision'], 'invalid_request');
      exact(input.target, ['tenant_id','object_id'], 'scope_denied');
      safeId(input.target.tenant_id, 'scope_denied');
      safeId(input.target.object_id, 'scope_denied');
      safeInteger(input.expectedRevision, 'stale');
      const claim = validateClaim(input.claim);
      const action = kind === 'confirm' ? 'write' : 'read';
      const scopeTarget = freeze({...input.target, family:'data', action});
      let scope;
      try { scope = await scopeAdapter.deriveScope(freeze({identityEvidence:input.identityEvidence, target:scopeTarget})); }
      catch { fail('scope_denied'); }
      if (scope?.decision !== 'allow' || scope.target?.family !== 'data' || scope.target?.action !== action
        || scope.tenant_id !== input.target.tenant_id
        || scope.target?.object_ref_sha256 !== sha256(`${scope.tenant_id}/data/${input.target.object_id}`)) fail('scope_denied');
      const selector = freeze({tenant_id:scope.tenant_id, object_ref_sha256:scope.target.object_ref_sha256,
        object_id:input.target.object_id, action});
      let ledger;
      try { ledger = await ledgerAdapter.resolveEvidenceLedger(scope, selector); }
      catch (error) { if (error instanceof TruthDeniedError) throw error; fail('unavailable'); }
      slot = freeze({scopeRequest:JSON.stringify({identityEvidence:input.identityEvidence, target:scopeTarget}),
        ledgerSelector:JSON.stringify({tenant_id:scope.tenant_id, object_ref_sha256:scope.target.object_ref_sha256,
          category:claim.category}), scope, ledger});
      used = {scope:false, ledger:false, append:false};
      if (kind === 'assess') {
        const result = truth.assessClaim(input);
        if (!used.scope || !used.ledger || used.append) fail('unavailable');
        return result;
      }
      if (kind === 'flag') {
        const result = truth.flagSuspectedError(input);
        if (!used.scope || !used.ledger || used.append) fail('unavailable');
        return result;
      }
      try { truth.confirmOwnerFact(input); fail('unavailable'); }
      catch (error) {
        if (!command || error?.code !== 'unavailable' || !used.scope || !used.ledger || !used.append) throw error;
      }
      // The frozen synchronous evaluator has approved this exact command. Its
      // callback deliberately threw before a receipt existed. Only PostgreSQL
      // may now advance the revision; no speculative evaluator receipt escapes.
      const approved = command;
      command = null;
      const ack = await ledgerAdapter.appendOwnerConfirmation(scope, selector, approved);
      return freeze({schema_version:'product.truth/confirmation-request/v1', decision:'pending',
        expected_revision:ack.expected_revision, next_revision:ack.new_revision});
    } catch (error) {
      if (error instanceof TruthDeniedError) throw error;
      fail('unavailable');
    } finally { slot = null; used = null; command = null; active = false; }
  }

  return Object.freeze({assessClaim:input => operation(input, 'assess'),
    flagSuspectedError:input => operation(input, 'flag'),
    confirmOwnerFact:input => operation(input, 'confirm'),
    requireContextVersion:scopeAdapter.requireContextVersion,
    requireObjectVersion:scopeAdapter.requireObjectVersion});
}
