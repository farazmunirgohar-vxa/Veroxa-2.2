export const TENANT_SCHEMA = 'product.tenant/scope/v1';
export const CONTEXT_SCHEMA = 'product.tenant/server-context/v1';
export const OWNERSHIP_SCHEMA = 'product.tenant/object-ownership/v1';
export const FAMILIES = Object.freeze(['data', 'storage', 'prompts', 'reports', 'work']);
export const ACTIONS = Object.freeze(['read', 'write']);
export const HUMAN_PERMISSIONS = Object.freeze([
  'data:read', 'data:write', 'storage:read', 'storage:write',
  'prompts:read', 'reports:read', 'work:read'
]);
export const SERVICE_PERMISSIONS = Object.freeze(['data:read']);
export const FEATURE_FLAGS = Object.freeze({multi_membership: false, multi_location: false, maximum_memberships: 1, maximum_locations: 1});
const ID = /^[a-z][a-z0-9._:-]{2,63}$/;
const HASH = /^[0-9a-f]{64}$/;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export class TenantDeniedError extends Error {
  constructor(code) { super(code); this.name = 'TenantDeniedError'; this.code = code; }
}
export const deny = code => { throw new TenantDeniedError(code); };
export function exact(value, keys, code) {
  if (!plain(value)) deny(code);
  const actual = Reflect.ownKeys(value);
  if (actual.length !== keys.length || actual.some(key => typeof key !== 'string' || !keys.includes(key))) deny(code);
  for (const key of actual) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) deny(code);
  }
}
export function safeId(value, code) { if (typeof value !== 'string' || !ID.test(value)) deny(code); return value; }
export function safeHash(value, code) { if (typeof value !== 'string' || !HASH.test(value)) deny(code); return value; }
export function safeInteger(value, code) { if (!Number.isSafeInteger(value) || value < 1) deny(code); return value; }
export function snapshot(value, code = 'role_denied') {
  const copy = (item, seen, depth) => {
    if (depth > 8) deny(code);
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'string') { if (item.length > 128) deny(code); return item; }
    if (typeof item === 'number') { if (!Number.isSafeInteger(item)) deny(code); return item; }
    if (typeof item !== 'object' || seen.has(item)) deny(code);
    const array = Array.isArray(item);
    const proto = Object.getPrototypeOf(item);
    if (proto !== (array ? Array.prototype : Object.prototype) && proto !== null) deny(code);
    seen.add(item);
    try {
      const keys = Reflect.ownKeys(item);
      if (keys.length > 32 || (array && (keys.length !== item.length + 1 || keys.at(-1) !== 'length'))) deny(code);
      const result = array ? [] : {};
      for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key)) deny(code);
        if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length)) deny(code);
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) deny(code);
        Object.defineProperty(result, key, {value: copy(descriptor.value, seen, depth + 1), enumerable: true, writable: true, configurable: true});
      }
      return result;
    } finally { seen.delete(item); }
  };
  return copy(value, new Set(), 0);
}
export function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}
export function validateTarget(value) {
  exact(value, ['tenant_id', 'family', 'action', 'object_id'], 'cross_tenant_reference');
  safeId(value.tenant_id, 'unknown_tenant');
  if (!FAMILIES.includes(value.family) || !ACTIONS.includes(value.action)) deny('role_denied');
  safeId(value.object_id, 'cross_tenant_reference');
  return value;
}
export function validateServerContext(value) {
  exact(value, ['schema_version', 'principal_kind', 'principal_ref_sha256', 'identity_evidence_digest',
    'tenant_id', 'tenant_status', 'context_version', 'membership_id', 'membership_version',
    'role', 'service_class', 'permissions', 'feature_flags', 'expires_at'], 'role_denied');
  if (value.schema_version !== CONTEXT_SCHEMA || !['human', 'product_service'].includes(value.principal_kind)) deny('role_denied');
  safeHash(value.principal_ref_sha256, 'role_denied');
  safeHash(value.identity_evidence_digest, 'role_denied');
  safeId(value.tenant_id, 'unknown_tenant');
  if (value.tenant_status !== 'active') deny('unknown_tenant');
  safeInteger(value.context_version, 'role_denied');
  safeInteger(value.expires_at, 'role_denied');
  exact(value.feature_flags, Object.keys(FEATURE_FLAGS), 'role_denied');
  if (Object.entries(FEATURE_FLAGS).some(([key, expected]) => value.feature_flags[key] !== expected)) deny('role_denied');
  if (!Array.isArray(value.permissions) || value.permissions.length > 10
    || new Set(value.permissions).size !== value.permissions.length
    || value.permissions.some(item => typeof item !== 'string' || !FAMILIES.some(family => ACTIONS.some(action => item === `${family}:${action}`)))) deny('role_denied');
  if (value.principal_kind === 'human') {
    safeId(value.membership_id, 'no_membership');
    safeInteger(value.membership_version, 'no_membership');
    if (value.role !== 'restaurant_owner' || value.service_class !== null) deny('role_denied');
  } else if (value.membership_id !== null || value.membership_version !== null || value.role !== null
    || !['identity_reader', 'identity_verifier'].includes(value.service_class)) deny('service_scope_denied');
  return value;
}
export function validateObjectOwnership(value) {
  exact(value, ['schema_version', 'tenant_id', 'family', 'object_id', 'status',
    'ownership_version', 'context_version', 'expires_at'], 'cross_tenant_reference');
  if (value.schema_version !== OWNERSHIP_SCHEMA) deny('cross_tenant_reference');
  safeId(value.tenant_id, 'cross_tenant_reference');
  if (!FAMILIES.includes(value.family)) deny('cross_tenant_reference');
  safeId(value.object_id, 'cross_tenant_reference');
  if (value.status !== 'active') deny('cross_tenant_reference');
  safeInteger(value.ownership_version, 'cross_tenant_reference');
  safeInteger(value.context_version, 'cross_tenant_reference');
  safeInteger(value.expires_at, 'cross_tenant_reference');
  return value;
}
