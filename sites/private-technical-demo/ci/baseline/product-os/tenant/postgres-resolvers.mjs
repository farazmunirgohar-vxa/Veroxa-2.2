import fs from 'node:fs';
import crypto from 'node:crypto';
import {
  snapshot, freeze, exact, safeId, safeInteger, deny,
  validateServerContext, validateObjectOwnership
} from './schema.mjs';
import {createTenantScopeDeriver} from './authority.mjs';

export const SOURCE_ONLY_SERVER_IDENTITY_REQUIRED = 'SOURCE_ONLY_SERVER_IDENTITY_REQUIRED';
export const ADMITTED_NODE = Object.freeze({
  path: '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node',
  version: 'v24.19.0',
  bytes: 125989464,
  sha256: 'bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12'
});

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export function verifyAdmittedNodeFile() {
  const pathname = ADMITTED_NODE.path;
  const lst = fs.lstatSync(pathname);
  if (!lst.isFile() || lst.isSymbolicLink() || lst.nlink !== 1 || lst.size !== ADMITTED_NODE.bytes) {
    throw Error('RUNTIME_IDENTITY_UNAVAILABLE');
  }
  const opened = fs.openSync(pathname, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const fst = fs.fstatSync(opened);
    if (!fst.isFile() || fst.nlink !== 1 || fst.dev !== lst.dev || fst.ino !== lst.ino || fst.size !== ADMITTED_NODE.bytes) {
      throw Error('RUNTIME_IDENTITY_UNAVAILABLE');
    }
    const bytes = fs.readFileSync(opened);
    if (sha256(bytes) !== ADMITTED_NODE.sha256) throw Error('RUNTIME_IDENTITY_UNAVAILABLE');
    return freeze({path: ADMITTED_NODE.path, bytes: fst.size, sha256: ADMITTED_NODE.sha256});
  } finally { fs.closeSync(opened); }
}

export function verifyRunningNodeIdentity() {
  const pathname = process.execPath;
  const lst = fs.lstatSync(pathname);
  if (!lst.isFile() || lst.isSymbolicLink() || lst.nlink !== 1 || lst.size !== ADMITTED_NODE.bytes) {
    throw Error('RUNTIME_IDENTITY_UNAVAILABLE');
  }
  const opened = fs.openSync('/proc/self/exe', fs.constants.O_RDONLY);
  try {
    const fst = fs.fstatSync(opened);
    if (!fst.isFile() || fst.nlink !== 1 || fst.dev !== lst.dev || fst.ino !== lst.ino || fst.size !== ADMITTED_NODE.bytes) {
      throw Error('RUNTIME_IDENTITY_UNAVAILABLE');
    }
    if (sha256(fs.readFileSync(opened)) !== ADMITTED_NODE.sha256) throw Error('RUNTIME_IDENTITY_UNAVAILABLE');
    return freeze({bytes:fst.size, sha256:ADMITTED_NODE.sha256});
  } finally { fs.closeSync(opened); }
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

const digest = value => sha256(Buffer.from(canonical(value)));

function positiveBigint(value, code) {
  if (typeof value === 'string') {
    if (!/^[1-9][0-9]*$/.test(value)) deny(code);
    const number = Number(value);
    if (!Number.isSafeInteger(number) || String(number) !== value) deny(code);
    return number;
  }
  safeInteger(value, code);
  return value;
}

function row(value, kind) {
  const copy = snapshot(value, kind === 'context' ? 'role_denied' : 'cross_tenant_reference');
  if (kind === 'context') {
    exact(copy, ['schema_version','principal_kind','principal_ref_sha256','identity_evidence_digest','tenant_id','tenant_status',
      'context_version','membership_id','membership_version','role','service_class','permissions','feature_flags','expires_at'], 'role_denied');
    copy.context_version = positiveBigint(copy.context_version, 'role_denied');
    if (copy.membership_version !== null) copy.membership_version = positiveBigint(copy.membership_version, 'no_membership');
    copy.expires_at = positiveBigint(copy.expires_at, 'role_denied');
    validateServerContext(copy);
  } else {
    exact(copy, ['schema_version','tenant_id','family','object_id','status','ownership_version','context_version','expires_at'], 'cross_tenant_reference');
    copy.ownership_version = positiveBigint(copy.ownership_version, 'cross_tenant_reference');
    copy.context_version = positiveBigint(copy.context_version, 'cross_tenant_reference');
    copy.expires_at = positiveBigint(copy.expires_at, 'cross_tenant_reference');
    validateObjectOwnership(copy);
  }
  return freeze(copy);
}

export function createPostgresResolvers({query}) {
  if (typeof query !== 'function') deny('role_denied');
  return Object.freeze({
    async resolveServerContext(authority) {
      const key = snapshot(authority, 'role_denied');
      const result = await query(Object.freeze({
        name: 'g2_002_context_v1',
        text: 'select * from veroxa_tenant.resolve_context($1::text,$2::text)',
        values: Object.freeze([key.principal_ref_sha256, key.evidence_digest])
      }));
      if (!result || !Array.isArray(result.rows) || result.rows.length !== 1) deny('role_denied');
      return row(result.rows[0], 'context');
    },
    async resolveObjectOwnership(authority, context, target) {
      const a = snapshot(authority, 'cross_tenant_reference');
      const c = snapshot(context, 'cross_tenant_reference');
      const t = snapshot(target, 'cross_tenant_reference');
      safeId(c.tenant_id, 'cross_tenant_reference');
      safeId(t.object_id, 'cross_tenant_reference');
      safeInteger(c.context_version, 'cross_tenant_reference');
      const result = await query(Object.freeze({
        name: 'g2_002_ownership_v1',
        text: 'select * from veroxa_tenant.resolve_ownership($1::text,$2::text,$3::text,$4::bigint,$5::text)',
        values: Object.freeze([c.tenant_id, t.family, t.object_id, c.context_version, a.principal_ref_sha256])
      }));
      if (!result || !Array.isArray(result.rows) || result.rows.length !== 1) deny('cross_tenant_reference');
      return row(result.rows[0], 'ownership');
    }
  });
}

/**
 * Async database composition for the accepted synchronous tenant deriver.
 * There is one persistent deriver and one request-bound, single-use prefetch
 * slot.  Database rows are evidence for the frozen validator, never authority.
 */
export function createPostgresScopeAdapter({identityDeriver, query, clock}) {
  if (!identityDeriver || typeof identityDeriver.deriveAuthority !== 'function'
    || typeof query !== 'function' || typeof clock !== 'function') deny('role_denied');
  const resolvers = createPostgresResolvers({query});
  let active = false;
  let slot = null;
  let use = null;

  const prefetchedIdentity = Object.freeze({
    deriveAuthority(evidence) {
      if (!slot || !use || use.identity || digest(snapshot(evidence)) !== slot.evidence_binding) deny('role_denied');
      use.identity = true;
      return slot.authority;
    }
  });
  const prefetchedContext = authority => {
    if (!slot || !use || !use.identity || use.context || digest(snapshot(authority)) !== slot.authority_binding) deny('role_denied');
    use.context = true;
    return slot.context;
  };
  const prefetchedOwnership = (authority, context, target) => {
    if (!slot || !use || !use.context || use.ownership
      || digest(snapshot(authority)) !== slot.authority_binding
      || digest(snapshot(context)) !== slot.context_binding
      || digest(snapshot(target, 'cross_tenant_reference')) !== slot.target_binding) deny('cross_tenant_reference');
    use.ownership = true;
    return slot.ownership;
  };
  const deriver = createTenantScopeDeriver({identityDeriver:prefetchedIdentity,
    resolveServerContext:prefetchedContext, resolveObjectOwnership:prefetchedOwnership, clock});

  const deriveScope = async request => {
    if (active) deny('role_denied');
    active = true;
    try {
      const copy = snapshot(request, 'cross_tenant_reference');
      exact(copy, ['identityEvidence','target'], 'cross_tenant_reference');
      const evidence = freeze(snapshot(copy.identityEvidence));
      const target = freeze(snapshot(copy.target, 'cross_tenant_reference'));
      let authority;
      try { authority = freeze(snapshot(await identityDeriver.deriveAuthority(evidence))); }
      catch { deny('role_denied'); }
      const context = await resolvers.resolveServerContext(authority);
      const ownership = await resolvers.resolveObjectOwnership(authority, context, target);
      slot = freeze({
        request_binding:digest(freeze({identityEvidence:evidence,target})),
        evidence_binding:digest(evidence), target_binding:digest(target),
        authority_binding:digest(authority), context_binding:digest(context), ownership_binding:digest(ownership),
        authority, context, ownership
      });
      use = {identity:false, context:false, ownership:false};
      const boundRequest = freeze({identityEvidence:evidence,target});
      if (digest(boundRequest) !== slot.request_binding) deny('role_denied');
      const scope = deriver.deriveScope(boundRequest);
      if (!use.identity || !use.context || !use.ownership) deny('role_denied');
      return scope;
    } finally {
      slot = null;
      use = null;
      active = false;
    }
  };

  return Object.freeze({deriveScope,
    requireContextVersion:deriver.requireContextVersion,
    requireObjectVersion:deriver.requireObjectVersion});
}

export function requireIndependentServerIdentity() {
  throw Object.assign(new Error(SOURCE_ONLY_SERVER_IDENTITY_REQUIRED), {code: SOURCE_ONLY_SERVER_IDENTITY_REQUIRED});
}
