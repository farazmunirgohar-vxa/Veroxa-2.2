import {createOutboxService} from './index.mjs';
import {validateAuthority, deny, freeze, canonical} from './schema.mjs';

// Trusted server composition. Credentials/identity are supplied fresh, never persisted.
export function createIntakeOutboxReconciler({intakeService, store, deriveAuthority}) {
  if (typeof intakeService?.authorizeReceiptProcessing !== 'function'
    || typeof store?.readProcessingIntent !== 'function' || typeof deriveAuthority !== 'function') {
    deny('component_failure');
  }
  return freeze({
    reconcile(request) {
      // The intake service performs exact-shape, actor, tenant, current grant and live
      // object/original/rights checks even when recovering historical event evidence.
      const receipt = intakeService.authorizeReceiptProcessing(request);
      const status = store.readProcessingIntent({tenant_id: request.tenant_id, receipt_id: receipt.receipt_id});
      if (!status.intent) return freeze({decision: 'legacy_intent_absent', event: null});
      const service = createOutboxService({
        deriveAuthority(input) {
          const authority = validateAuthority(deriveAuthority(input), {tenantId: input.tenant_id, now: input.now});
          if (authority.source_ref_sha256 !== receipt.authority_ref_sha256
            || authority.authority_version !== receipt.authority_version) deny('authority_denied');
          return authority;
        },
        resolveTransactionEvidence() {
          // Fresh trusted confirmation of the durable receipt/session/intent bindings.
          // The historical verification timestamp stays stable for logical identity.
          const current = store.readProcessingIntent({tenant_id: receipt.tenant_id,
            receipt_id: receipt.receipt_id});
          if (!current.intent || canonical(current.intent) !== canonical(status.intent)) deny('commit_required');
          return current.intent.transaction;
        },
        store: store.outboxStore
      });
      return service.emit({...status.intent.request, identity_evidence: request.identityEvidence, now: request.now});
    }
  });
}
