// Server wiring only. This module does not authenticate requests or discover membership.
// Missing resolvers deny; callers must never fill these records from request fields.
export function createMediaReadAccess(contracts, resolvers = {}) {
 const {snapshot, exact, safeId, safeHash, safeInteger, freeze, canonical} = contracts;
 const deny = () => { const error = new Error('media_read_denied'); error.code = 'media_read_denied'; error.status = 403; throw error; };
 const actions = ['technical-review:read', 'preview:read'];
 const bindingKeys = ['tenant_id','session_id','receipt_id','event_id','job_id','verification_result_id','review_id'];
 // Capture wiring once. Returned records are copied, validated and frozen each time.
 const {resolvePrincipal, resolveMembership, resolveObject, now = () => Math.floor(Date.now()/1000)} = resolvers;
 return Object.freeze({
  async authorize(context, rawBinding, action, previous = null) {
   try {
    if (![resolvePrincipal, resolveMembership, resolveObject, now].every(fn => typeof fn === 'function') || !actions.includes(action)) deny();
    const binding = freeze(snapshot(rawBinding));
    exact(binding, bindingKeys); safeId(binding.tenant_id); safeId(binding.session_id);
    for (const key of bindingKeys.slice(2)) safeHash(binding[key]);
    const principal = freeze(snapshot(await resolvePrincipal(context)));
    exact(principal, ['kind','ref_sha256']);
    if (principal.kind !== 'human' || principal.ref_sha256 !== context.owner) deny(); safeHash(principal.ref_sha256);
    const membership = freeze(snapshot(await resolveMembership({context, principal, tenantId: binding.tenant_id})));
    exact(membership, ['tenant_id','principal_ref_sha256','membership_id','role','actions','status','grant_revision','current_revision','expires_at']);
    safeId(membership.membership_id); safeInteger(membership.grant_revision); safeInteger(membership.current_revision); safeInteger(membership.expires_at);
    if (membership.tenant_id !== binding.tenant_id || membership.principal_ref_sha256 !== principal.ref_sha256
     || membership.status !== 'active' || membership.grant_revision !== membership.current_revision
     || !['synthetic_fixture_reviewer','restaurant_owner','team_reviewer'].includes(membership.role)
     || (membership.role === 'synthetic_fixture_reviewer' && !binding.tenant_id.startsWith('synthetic.'))
     || !Array.isArray(membership.actions) || new Set(membership.actions).size !== membership.actions.length
     || membership.actions.some(value => !actions.includes(value)) || !membership.actions.includes(action)
     || (action === 'preview:read' && !membership.actions.includes('technical-review:read'))) deny();
    const object = freeze(snapshot(await resolveObject({context, principal, binding, action})));
    exact(object, ['tenant_id','owner_ref_sha256','binding']);
    if (object.tenant_id !== binding.tenant_id || object.owner_ref_sha256 !== principal.ref_sha256 || canonical(object.binding) !== canonical(binding)) deny();
    const fresh = snapshot(await resolveMembership({context, principal, tenantId: binding.tenant_id}));
    if (canonical(fresh) !== canonical(membership)) deny();
    const at = now(); safeInteger(at);
    // Check expiry after all asynchronous resolvers. No cached grant survives a read.
    if (membership.expires_at <= at) deny();
    const result = freeze({principal, membership, object, action});
    if (previous !== null && canonical(previous) !== canonical(result)) deny();
    return result;
   } catch { deny(); }
  }
 });
}
