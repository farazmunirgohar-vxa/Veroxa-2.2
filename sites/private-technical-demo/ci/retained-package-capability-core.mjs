// SYNTHETIC SOURCE FIXTURE ONLY. A platform host supplies props; HTTP callers do not.
import {createRetainedOwnerTeamPackageEntry} from './retained-owner-team-package-entry.mjs';

export const CAPABILITY_SCHEMA = 'veroxa.synthetic-worker-package-capability/v1';
export const denyCapabilityRequest = () => Response.json({error: 'capability_fixture_denied', synthetic: true},
  {status: 403, headers: {'Cache-Control': 'private, no-store'}});
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);

// Inspect descriptors before reading any supplied value. No getters are evaluated.
export function snapshotCapabilityProps(input, at) {
  const seen = new Set(), encoder = new TextEncoder(); let properties = 0, stringBytes = 0;
  const string = value => {
    const bytes = encoder.encode(value).length;
    if (bytes > 4096 || (stringBytes += bytes) > 32768) throw Error('string_cap');
    return value;
  };
  const copy = (value, depth) => {
    if (depth > 8) throw Error('depth_cap');
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') return string(value);
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'object' || seen.has(value)) throw Error('non_json_or_shared');
    const array = Array.isArray(value);
    if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) throw Error('prototype');
    seen.add(value);
    const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(descriptors);
    if ((properties += keys.length) > 512 || keys.some(key => typeof key !== 'string')) throw Error('property_cap');
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (!Object.hasOwn(descriptor, 'value') || forbidden.has(key)) throw Error('accessor_or_key');
      string(key);
    }
    if (array) {
      const length = descriptors.length.value;
      if (!Number.isSafeInteger(length) || length > 128 || keys.length !== length + 1) throw Error('array_cap');
      const out = [];
      for (let i = 0; i < length; i++) {
        if (!Object.hasOwn(descriptors, String(i))) throw Error('sparse_array');
        out.push(copy(descriptors[String(i)].value, depth + 1));
      }
      return Object.freeze(out);
    }
    if (keys.length > 64) throw Error('object_cap');
    const out = {};
    for (const key of keys) Object.defineProperty(out, key,
      {value: copy(descriptors[key].value, depth + 1), enumerable: true});
    return Object.freeze(out);
  };
  const props = copy(input, 0);
  if (!props || Array.isArray(props) || Object.keys(props).sort().join(',') !== 'expiresAt,principal,schema_version,teamAssignment,teamObject'
      || props.schema_version !== CAPABILITY_SCHEMA || !['owner', 'team'].includes(props.principal)
      || !Number.isSafeInteger(at) || at < 1 || !Number.isSafeInteger(props.expiresAt)
      || props.expiresAt <= at || props.expiresAt > at + 300) throw Error('closed_envelope');
  if (props.principal === 'owner') {
    if (props.teamAssignment !== null || props.teamObject !== null) throw Error('owner_grants');
  } else if (!props.teamAssignment || !props.teamObject || typeof props.teamAssignment !== 'object' || typeof props.teamObject !== 'object'
      || Array.isArray(props.teamAssignment) || Array.isArray(props.teamObject)) {
    throw Error('explicit_team_grants_required');
  }
  return props;
}

// One method body is shared by the real platform subclass and fake-platform tests.
// Only this host factory accepts a clock seam; the real Worker module never supplies it.
export function createCapabilityEntrypoint(BaseEntrypoint, now = () => Math.floor(Date.now() / 1000)) {
  return class RetainedPackageCapability extends BaseEntrypoint {
    async fetch(request) {
      try {
        let last = now();
        const props = snapshotCapabilityProps(this.ctx.props, last);
        const check = () => {
          const at = now();
          if (!Number.isSafeInteger(at) || at < last || at < 1 || at >= props.expiresAt || props.expiresAt > at + 300) throw Error('expired');
          last = at;
          return at;
        };
        check(); const database = this.env.PACKAGE_TEST_DB;
        check(); const bucket = this.env.PACKAGE_TEST_BUCKET; check();
        const entry = createRetainedOwnerTeamPackageEntry({database, bucket, now: check, expiresAt: props.expiresAt,
          resolvePrincipal: () => props.principal,
          resolveTeamAssignment: () => props.teamAssignment, resolveTeamObject: () => props.teamObject});
        return await entry.fetch(request, Object.freeze({kind: 'platform_host_props'}));
      } catch {return denyCapabilityRequest();}
    }
  };
}
