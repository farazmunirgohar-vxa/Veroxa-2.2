import {snapshot, freeze, exact, safeId, safeInteger, deny} from './schema.mjs';
import {types} from 'node:util';
import {createPostgresScopeAdapter} from './postgres-resolvers.mjs';

const FAMILIES = new Set(['data','storage','prompts','reports','work']);
const SECRET_KEYS = /(^|_)(secret|password|token|credential|authorization|cookie|receipt)(_|$)/i;
const ALIAS_KEYS = new Set(['tenant','tenantId','restaurant','restaurant_id','restaurantId','scope','allowed']);

function assertNoProxy(value, seen = new Set(), depth = 0) {
  if (depth > 8) deny('cross_tenant_reference');
  if (value === null || typeof value !== 'object') return;
  if (types.isProxy(value) || seen.has(value)) deny('cross_tenant_reference');
  seen.add(value);
  try {
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
      if (Object.hasOwn(descriptor, 'get') || Object.hasOwn(descriptor, 'set')) deny('cross_tenant_reference');
      assertNoProxy(descriptor.value, seen, depth + 1);
    }
  } finally { seen.delete(value); }
}

function capture(value, code = 'cross_tenant_reference') {
  assertNoProxy(value);
  return snapshot(value, code);
}

function inspectContent(value, tenantId, depth = 0) {
  if (depth > 8) deny('cross_tenant_reference');
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isSafeInteger(value)) return;
  if (Array.isArray(value)) { for (const item of value) inspectContent(item, tenantId, depth + 1); return; }
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEYS.test(key) || ALIAS_KEYS.has(key)) deny('cross_tenant_reference');
    if (key === 'tenant_id' && item !== tenantId) deny('cross_tenant_reference');
    inspectContent(item, tenantId, depth + 1);
  }
}

function validateScope(scope, target, expectedAction) {
  const copy = capture(scope, 'cross_tenant_reference');
  if (copy?.decision !== 'allow' || copy.tenant_id !== target.tenant_id
    || copy.target?.tenant_id !== target.tenant_id || copy.target?.family !== target.family
    || copy.target?.action !== expectedAction || !Array.isArray(copy.allowed)
    || !copy.allowed.some(x => x?.tenant_id === target.tenant_id && x.family === target.family && x.action === expectedAction)) {
    deny('cross_tenant_reference');
  }
  return freeze(copy);
}

function targetOf(value, action) {
  const target = capture(value, 'cross_tenant_reference');
  exact(target, ['tenant_id','family','action','object_id'], 'cross_tenant_reference');
  safeId(target.tenant_id, 'unknown_tenant');
  safeId(target.object_id, 'cross_tenant_reference');
  if (!FAMILIES.has(target.family) || target.action !== action) deny('role_denied');
  return freeze(target);
}

function validatedRow(value, target) {
  const row = capture(value, 'cross_tenant_reference');
  exact(row, ['tenant_id','family','object_id','version','content'], 'cross_tenant_reference');
  if (row.tenant_id !== target.tenant_id || row.family !== target.family || row.object_id !== target.object_id) {
    deny('cross_tenant_reference');
  }
  safeInteger(row.version, 'cross_tenant_reference');
  inspectContent(row.content, target.tenant_id);
  return freeze(row);
}

function prepareCreate(target, body) {
  const content = capture(body, 'cross_tenant_reference');
  inspectContent(content, target.tenant_id);
  return freeze({tenant_id:target.tenant_id, family:target.family, object_id:target.object_id,
    expected_version:null, content});
}

function prepareUpdate(target, body, expectedVersion) {
  safeInteger(expectedVersion, 'cross_tenant_reference');
  const content = capture(body, 'cross_tenant_reference');
  inspectContent(content, target.tenant_id);
  return freeze({tenant_id:target.tenant_id, family:target.family, object_id:target.object_id,
    expected_version:expectedVersion, content});
}

export function createTenantApiGuard({deriveScope, readObject, commitCreate, commitUpdate}) {
  if (typeof deriveScope !== 'function' || typeof readObject !== 'function'
    || typeof commitCreate !== 'function' || typeof commitUpdate !== 'function') deny('role_denied');
  let active = false;
  const exclusive = async operation => {
    if (active) deny('role_denied');
    active = true;
    try { return await operation(); } finally { active = false; }
  };
  return Object.freeze({
    read(request) {
      return exclusive(async () => {
        const input = capture(request, 'cross_tenant_reference');
        exact(input, ['identityEvidence','target'], 'cross_tenant_reference');
        const target = targetOf(input.target, 'read');
        const scope = validateScope(await deriveScope(freeze({identityEvidence:freeze(input.identityEvidence), target})), target, 'read');
        const returned = await readObject(freeze({scope, target}));
        return validatedRow(returned, target);
      });
    },
    create(request) {
      return exclusive(async () => {
        const input = capture(request, 'cross_tenant_reference');
        exact(input, ['identityEvidence','target','body'], 'cross_tenant_reference');
        const target = targetOf(input.target, 'write');
        const proposal = prepareCreate(target, input.body);
        const scope = validateScope(await deriveScope(freeze({identityEvidence:freeze(input.identityEvidence), target})), target, 'write');
        const committed = await commitCreate(freeze({scope, proposal}));
        return validatedRow(committed, target);
      });
    },
    update(request) {
      return exclusive(async () => {
        const input = capture(request, 'cross_tenant_reference');
        exact(input, ['identityEvidence','target','body','expected_version'], 'cross_tenant_reference');
        const target = targetOf(input.target, 'write');
        const proposal = prepareUpdate(target, input.body, input.expected_version);
        const scope = validateScope(await deriveScope(freeze({identityEvidence:freeze(input.identityEvidence), target})), target, 'write');
        const committed = await commitUpdate(freeze({scope, proposal}));
        return validatedRow(committed, target);
      });
    }
  });
}

export function createPostgresTenantApiGuard({identityDeriver, query, clock, readObject, commitCreate, commitUpdate}) {
  const scopeAdapter = createPostgresScopeAdapter({identityDeriver, query, clock});
  const guard = createTenantApiGuard({deriveScope:scopeAdapter.deriveScope, readObject, commitCreate, commitUpdate});
  return Object.freeze({
    read: guard.read,
    create: guard.create,
    update: guard.update,
    requireContextVersion: scopeAdapter.requireContextVersion,
    requireObjectVersion: scopeAdapter.requireObjectVersion
  });
}
