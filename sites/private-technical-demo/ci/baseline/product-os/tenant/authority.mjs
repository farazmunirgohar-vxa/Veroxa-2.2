import crypto from 'node:crypto';
import {
  TENANT_SCHEMA, FEATURE_FLAGS, FAMILIES, HUMAN_PERMISSIONS, SERVICE_PERMISSIONS,
  TenantDeniedError, deny, exact, safeId, safeInteger, snapshot, freeze,
  validateTarget, validateServerContext, validateObjectOwnership
} from './schema.mjs';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');

/** Trusted wiring supplies the accepted ARCH-IDENTITY deriver and a server-only resolver. */
export function createTenantScopeDeriver({identityDeriver, resolveServerContext, resolveObjectOwnership, clock}) {
  if (!identityDeriver || typeof identityDeriver.deriveAuthority !== 'function'
    || typeof resolveServerContext !== 'function' || typeof resolveObjectOwnership !== 'function'
    || typeof clock !== 'function') deny('role_denied');
  const contextFloors = new Map();
  const ownershipFloors = new Map();
  let active = false;
  let reentered = false;

  function deriveScope({identityEvidence, target}) {
    if (active) { reentered = true; deny('role_denied'); }
    active = true;
    reentered = false;
    try {
      const evidence = snapshot(identityEvidence);
      const request = validateTarget(snapshot(target, 'cross_tenant_reference'));
      let authority;
      try { authority = identityDeriver.deriveAuthority(evidence); }
      catch { deny('role_denied'); }
      if (reentered) deny('role_denied');
      if (!authority || authority.schema_version !== 'product.identity/authority/v1'
        || authority.decision !== 'allow'
        || !['human', 'product_service'].includes(authority.principal_kind)) deny('role_denied');

      let context;
      try { context = resolveServerContext(authority); }
      catch { deny(authority.principal_kind === 'human' ? 'no_membership' : 'service_scope_denied'); }
      if (reentered) deny('role_denied');
      if (context === null || context === undefined) deny(authority.principal_kind === 'human' ? 'no_membership' : 'service_scope_denied');
      context = validateServerContext(snapshot(context));
      if (context.principal_kind !== authority.principal_kind
        || context.principal_ref_sha256 !== authority.principal_ref_sha256
        || context.identity_evidence_digest !== authority.evidence_digest) deny('role_denied');
      if (context.principal_kind === 'human') {
        if (context.membership_id !== evidence?.membership?.membership_id
          || context.membership_version !== evidence?.membership?.membership_version) deny('no_membership');
        if (context.role !== authority.role || context.role !== evidence?.roleEvidence?.role) deny('role_denied');
      } else if (context.service_class !== evidence?.serviceIdentity?.service_class) deny('service_scope_denied');
      let now;
      try { now = clock(); } catch { deny('role_denied'); }
      if (!Number.isSafeInteger(now) || now < 0 || context.expires_at <= now) deny('role_denied');
      if (context.context_version < (contextFloors.get(context.principal_ref_sha256) ?? 1)) deny('role_denied');
      if (request.tenant_id !== context.tenant_id) deny('cross_tenant_reference');

      // The request's tenant label and object ID are selectors only. A trusted,
      // current ownership record must bind the exact selected family and object.
      let ownership;
      try { ownership = resolveObjectOwnership(authority, context, freeze({...request})); }
      catch { deny('cross_tenant_reference'); }
      if (reentered || ownership === null || ownership === undefined) deny('cross_tenant_reference');
      ownership = validateObjectOwnership(snapshot(ownership, 'cross_tenant_reference'));
      const objectKey = `${request.family}/${request.object_id}`;
      if (ownership.family !== request.family || ownership.object_id !== request.object_id
        || ownership.tenant_id !== context.tenant_id
        || ownership.context_version !== context.context_version
        || ownership.expires_at <= now
        || ownership.ownership_version < (ownershipFloors.get(objectKey) ?? 1)) {
        deny('cross_tenant_reference');
      }
      ownershipFloors.set(objectKey, Math.max(ownership.ownership_version, ownershipFloors.get(objectKey) ?? 1));
      const policy = context.principal_kind === 'human' ? HUMAN_PERMISSIONS : SERVICE_PERMISSIONS;
      if (context.permissions.some(permission => !policy.includes(permission))) {
        deny(context.principal_kind === 'human' ? 'role_denied' : 'service_scope_denied');
      }
      const requestedPermission = `${request.family}:${request.action}`;
      if (!context.permissions.includes(requestedPermission)) {
        deny(context.principal_kind === 'human' ? 'role_denied' : 'service_scope_denied');
      }
      // A reference names exactly one object; never produce an unscoped path or mixed-tenant set.
      const descriptor = `${context.tenant_id}/${request.family}/${request.object_id}`;
      return freeze({
        schema_version: TENANT_SCHEMA,
        decision: 'allow',
        tenant_id: context.tenant_id,
        principal_kind: context.principal_kind,
        principal_ref_sha256: authority.principal_ref_sha256,
        identity_evidence_digest: authority.evidence_digest,
        context_version: context.context_version,
        ownership_version: ownership.ownership_version,
        feature_flags: {...FEATURE_FLAGS},
        allowed: context.permissions.map(permission => {
          const [family, action] = permission.split(':');
          return {family, action, tenant_id: context.tenant_id};
        }),
        target: {tenant_id: context.tenant_id, family: request.family, action: request.action,
          object_ref_sha256: hash(descriptor)},
        bindings: Object.fromEntries(['data', 'storage', 'prompts', 'reports', 'work']
          .map(family => [family, `${context.tenant_id}/${family}`]))
      });
    } catch (error) {
      if (error instanceof TenantDeniedError) throw error;
      deny('role_denied');
    } finally {
      active = false;
      reentered = false;
    }
  }

  return Object.freeze({
    deriveScope,
    requireContextVersion(principalRefSha256, version) {
      if (active) { reentered = true; deny('role_denied'); }
      if (typeof principalRefSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(principalRefSha256)) deny('role_denied');
      safeInteger(version, 'role_denied');
      contextFloors.set(principalRefSha256, Math.max(version, contextFloors.get(principalRefSha256) ?? 1));
    },
    requireObjectVersion(family, objectId, version) {
      if (active) { reentered = true; deny('cross_tenant_reference'); }
      if (!FAMILIES.includes(family)) deny('cross_tenant_reference');
      safeId(objectId, 'cross_tenant_reference');
      safeInteger(version, 'cross_tenant_reference');
      const key = `${family}/${objectId}`;
      ownershipFloors.set(key, Math.max(version, ownershipFloors.get(key) ?? 1));
    }
  });
}
