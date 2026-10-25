// Pure profile/serialization tests. No Worker, storage, SQL, HTTP or host dispatch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CAPABILITY_SCHEMA} from './retained-package-capability-core.mjs';
import {buildCapabilityPlatformProfile as build} from './retained-package-capability-platform-profile.mjs';
const at = 1000;
function inputs() {
  const binding = {tenant_id: 'synthetic.restaurant', session_id: 'session.synthetic.profile', receipt_id: '1'.repeat(64),
    event_id: '2'.repeat(64), job_id: '3'.repeat(64), verification_result_id: '4'.repeat(64), review_id: '5'.repeat(64)};
  const ownerProps = {schema_version: CAPABILITY_SCHEMA, principal: 'owner', expiresAt: 1300, teamAssignment: null, teamObject: null};
  // Explicit authored observations, not proof that these opaque records authorize anything.
  const teamProps = {schema_version: CAPABILITY_SCHEMA, principal: 'team', expiresAt: 1300,
    teamAssignment: {record: {schema_version: 'veroxa.synthetic-team-media-assignment/v1', kind: 'synthetic_team_media_reader',
      tenant_id: 'synthetic.restaurant', reader_ref_sha256: '6'.repeat(64), source_owner_ref_sha256: '7'.repeat(64),
      binding: structuredClone(binding), original_ref_sha256: '8'.repeat(64), preview_id: '9'.repeat(64),
      assignment_version: 1, action: 'media-comparison:read', assignment_ref_sha256: 'a'.repeat(64)},
    status: 'active', current_version: 1, expires_at: 1300},
    teamObject: {tenant_id: 'synthetic.restaurant', owner_ref_sha256: '7'.repeat(64), binding: structuredClone(binding),
      original_ref_sha256: '8'.repeat(64), preview_id: '9'.repeat(64)}};
  return {ownerProps, teamProps};
}
const reject = value => assert.throws(() => build(value, at));
test('fixed two local descriptors contain only adopted fields and names', () => {
  const profile = build(inputs(), at); assert.equal(profile.length, 2);
  assert.deepEqual(profile.map(x => x.binding), ['OWNER_PACKAGE', 'TEAM_PACKAGE']);
  for (const item of profile) {
    assert.deepEqual(Object.keys(item), ['binding', 'service', 'entrypoint', 'props', 'remote']);
    assert.equal(item.service, 'veroxa-synthetic-package'); assert.equal(item.entrypoint, 'RetainedPackageCapability'); assert.equal(item.remote, false);
  }
  assert.deepEqual(profile.map(x => x.props.principal), ['owner', 'team']);
  assert.equal(profile[0].props.teamAssignment, null); assert.equal(profile[0].props.teamObject, null);
});
test('JSON roundtrip preserves explicit records with no synthesized authority fields', () => {
  const input = inputs(), profile = build(input, at);
  assert.deepEqual(JSON.parse(JSON.stringify(profile)).map(x => x.props), [input.ownerProps, input.teamProps]);
  assert.notEqual(profile[1].props.teamAssignment, input.teamProps.teamAssignment);
  assert.notEqual(profile[1].props.teamObject, input.teamProps.teamObject);
  assert.notEqual(profile[1].props.teamObject.binding, profile[1].props.teamAssignment.record.binding);
});
test('deep frozen output is independent from caller mutations', () => {
  const input = inputs(), profile = build(input, at), before = JSON.stringify(profile);
  const visit = value => {if (value && typeof value === 'object') {assert.ok(Object.isFrozen(value)); Object.values(value).forEach(visit);}};
  visit(profile); input.ownerProps.expiresAt = 1400; input.teamProps.teamAssignment.status = 'revoked';
  input.teamProps.teamObject.binding.tenant_id = 'synthetic.foreign'; assert.equal(JSON.stringify(profile), before);
  assert.throws(() => {profile[0].binding = 'TEAM_PACKAGE';});
});
test('explicit trusted time has no default and common expiry is finite', () => {
  for (const time of [undefined, null, 0, -1, 1000.5, NaN, Infinity, '1000', () => at, new Date(0)]) assert.throws(() => build(inputs(), time));
  for (const expiry of [1000, 999, 1301, 1300.5, Infinity]) {
    const input = inputs(); input.ownerProps.expiresAt = expiry; input.teamProps.expiresAt = expiry; reject(input);
  }
  for (const expiry of [1001, 1300]) {
    const input = inputs(); input.ownerProps.expiresAt = expiry; input.teamProps.expiresAt = expiry; assert.equal(build(input, at)[0].props.expiresAt, expiry);
  }
});
test('role swaps, duplicate or unknown roles and unequal expiry reject', () => {
  const swapped = inputs(); [swapped.ownerProps, swapped.teamProps] = [swapped.teamProps, swapped.ownerProps]; reject(swapped);
  const duplicate = inputs(); duplicate.teamProps = structuredClone(duplicate.ownerProps); reject(duplicate);
  const unknown = inputs(); unknown.teamProps.principal = 'administrator'; reject(unknown);
  const expiry = inputs(); expiry.teamProps.expiresAt = 1299; reject(expiry);
});
test('outer closed shape rejects missing, extra, array, prototype and symbol inputs', () => {
  for (const value of [undefined, null, [], {}, {ownerProps: inputs().ownerProps}, Object.create(null),
    {...inputs(), role: 'owner'}, {...inputs(), [Symbol('host')]: true}, Object.assign(Object.create({}), inputs())]) reject(value);
});
test('outer accessors and hidden fields reject before any supplied getter executes', () => {
  let reads = 0; const getter = inputs();
  Object.defineProperty(getter, 'ownerProps', {get() {reads++; return inputs().ownerProps;}, enumerable: true}); reject(getter);
  const hidden = inputs(); Object.defineProperty(hidden, 'teamProps', {value: hidden.teamProps, enumerable: false}); reject(hidden);
  const extra = inputs(); Object.defineProperty(extra, 'extra', {get() {reads++;}, enumerable: true}); reject(extra); assert.equal(reads, 0);
});
test('nested accessors and toJSON hooks are neither read nor serialized', () => {
  let calls = 0; const getter = inputs();
  Object.defineProperty(getter.teamProps.teamObject, 'tenant_id', {get() {calls++; return 'synthetic.restaurant';}, enumerable: true}); reject(getter);
  const hook = inputs(); hook.teamProps.teamObject.toJSON = () => {calls++; return {};}; reject(hook); assert.equal(calls, 0);
});
test('explicit Team objects and Owner null grants are required without fallback', () => {
  for (const key of ['teamAssignment', 'teamObject']) {
    for (const value of [null, undefined, true, []]) {const input = inputs(); input.teamProps[key] = value; reject(input);}
    const owner = inputs(); owner.ownerProps[key] = {}; reject(owner);
  }
});
test('extra envelope fields, dangerous nested keys and symbols retain core rejection', () => {
  const extra = inputs(); extra.teamProps.extra = 'not allowed'; reject(extra);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const input = inputs(); Object.defineProperty(input.teamProps.teamObject, key, {value: {}, enumerable: true}); reject(input);
  }
  const symbol = inputs(); symbol.teamProps.teamAssignment[Symbol('grant')] = 'denied'; reject(symbol);
});
test('within-envelope aliases and cycles retain core rejection', () => {
  const shared = inputs(); shared.teamProps.teamObject.binding = shared.teamProps.teamAssignment.record.binding; reject(shared);
  const cyclic = inputs(); cyclic.teamProps.teamObject.self = cyclic.teamProps.teamObject; reject(cyclic);
});
test('nested nonenumerable data retains unchanged snapshot JSON-value semantics', () => {
  const input = inputs(); Object.defineProperty(input.teamProps.teamObject, 'host_note', {value: 'opaque supplied value', enumerable: false});
  const profile = build(input, at); assert.equal(profile[1].props.teamObject.host_note, 'opaque supplied value');
  assert.equal(JSON.parse(JSON.stringify(profile))[1].props.teamObject.host_note, 'opaque supplied value');
});
test('inactive grant records remain inactive rather than being approved or renewed', () => {
  const input = inputs(); input.teamProps.teamAssignment.status = 'revoked'; input.teamProps.teamAssignment.current_version = 2;
  const profile = build(input, at); assert.equal(profile[1].props.teamAssignment.status, 'revoked'); assert.equal(profile[1].props.teamAssignment.current_version, 2);
});
test('caller-controlled configuration and HTTP selectors cannot enter the profile', () => {
  for (const key of ['service', 'binding', 'entrypoint', 'remote', 'main', 'request', 'headers']) reject({...inputs(), [key]: 'caller-selected'});
});
test('descriptor fields align with the actual installed Wrangler services schema', () => {
  const raw = readFileSync(new URL('../node_modules/wrangler/config-schema.json', import.meta.url)); assert.ok(raw.length > 0 && raw.length <= 1048576);
  const schema = JSON.parse(raw.toString('utf8')).definitions.RawConfig.properties.services.items;
  assert.equal(schema.additionalProperties, false); assert.deepEqual(schema.required, ['binding', 'service']);
  for (const item of build(inputs(), at)) {
    assert.ok(Object.keys(item).every(key => Object.hasOwn(schema.properties, key)));
    for (const key of ['binding', 'service', 'entrypoint']) assert.equal(typeof item[key], schema.properties[key].type);
    assert.equal(schema.properties.props.type, 'object'); assert.equal(schema.properties.remote.type, 'boolean');
  }
});
