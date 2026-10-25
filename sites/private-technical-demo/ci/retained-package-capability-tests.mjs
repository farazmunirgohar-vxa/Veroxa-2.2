// Pure fake-platform/fake-I/O proof, NOT actual Workerd or D1/R2 qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CAPABILITY_SCHEMA, createCapabilityEntrypoint, snapshotCapabilityProps, denyCapabilityRequest} from './retained-package-capability-core.mjs';
import {PACKAGE_PROFILE as P} from './retained-owner-team-package-entry.mjs';
import {hashBytes} from '../worker/index.js';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
let tests = 0, requests = 0, fakeDBCalls = 0, fakeBucketCalls = 0;
const outcomes = [], began = performance.now();
const named = (name, fn) => {tests++; test(name, async () => {await fn(); outcomes.push(name);});};
class FakeBase {constructor(ctx, env) {this.ctx = ctx; this.env = env;}}
const owner = () => ({schema_version: CAPABILITY_SCHEMA, principal: 'owner', expiresAt: 1300, teamAssignment: null, teamObject: null});
const team = () => ({...owner(), principal: 'team', teamAssignment: {record: {tenant_id: P.tenant}, status: 'active'},
  teamObject: {tenant_id: P.tenant, binding: {session_id: 'synthetic.explicit'}}});
const request = (path = '/api/owner-setup', headers = {}) => new Request(P.origin + path,
  {headers: {Origin: P.origin, 'X-Demo-Intent': 'synthetic-demo', ...headers}});
async function call(instance, req = request(), extra) {
  assert.ok(++requests <= 100); const response = await instance.fetch(req, extra);
  const body = await response.text(); assert.ok(Buffer.byteLength(body) <= 262144); return {status: response.status, body: JSON.parse(body)};
}
const poisoned = () => {const state = {reads: 0}; return {state, env: new Proxy({}, {get() {state.reads++; throw Error('binding_access');}})};};
async function rejectWithoutBinding(props, req = request()) {
  const {state, env} = poisoned(), Entrypoint = createCapabilityEntrypoint(FakeBase, () => 1000);
  assert.equal((await call(new Entrypoint({props}, env), req)).status, 403); assert.equal(state.reads, 0);
}
function fakeEnvironment() {
  const state = {bindingReads: [], statements: [], args: [], writes: 0, buckets: 0};
  const db = {withSession(mode) {assert.ok(++fakeDBCalls <= 5000); assert.equal(mode, 'first-primary'); return this;},
    prepare(sql) {
      assert.ok(++fakeDBCalls <= 5000); state.statements.push(sql); assert.match(sql, /^\s*SELECT\b/i);
      return {bind(...args) {assert.ok(++fakeDBCalls <= 5000); state.args.push(args); return this;},
        async all() {assert.ok(++fakeDBCalls <= 5000); return {results: [{operation_count: 0, binding_id: null}]};},
        async first() {assert.ok(++fakeDBCalls <= 5000); return null;}};
    }, batch() {state.writes++; throw Error('fake_write_denied');}};
  const bucket = Object.fromEntries(['get', 'put', 'delete'].map(name => [name, () => {fakeBucketCalls++; state.buckets++; throw Error('fake_bucket_denied');}]));
  const env = new Proxy({}, {get(_target, key) {state.bindingReads.push(key);
    if (key === 'PACKAGE_TEST_DB') return db; if (key === 'PACKAGE_TEST_BUCKET') return bucket; throw Error('unexpected_binding');}});
  return {env, state};
}

named('default denies without consulting any environment or caller context', async () => {
  const p = poisoned(); const response = denyCapabilityRequest(request(), p.env, {props: owner()});
  assert.equal(response.status, 403); await response.body.cancel(); assert.equal(p.state.reads, 0);
});
named('missing, scalar, array and unknown principal envelopes deny before binding access', async () => {
  for (const value of [undefined, null, true, [], {}, {...owner(), principal: 'administrator'}, {...owner(), schema_version: 'wrong'}]) await rejectWithoutBinding(value);
});
named('closed fields, expiry and explicit grant requirements deny before binding access', async () => {
  for (const value of [{...owner(), extra: true}, {...owner(), expiresAt: 1000}, {...owner(), expiresAt: 1301},
    {...owner(), expiresAt: 1100.5}, {...owner(), teamAssignment: {}}, {...team(), teamObject: null},
    {...team(), teamAssignment: true}, {...team(), teamObject: []}]) await rejectWithoutBinding(value);
});
named('top and nested getters never execute', async () => {
  let reads = 0; const top = owner(); Object.defineProperty(top, 'principal', {get() {reads++; return 'owner';}, enumerable: true});
  const nested = team(); Object.defineProperty(nested.teamAssignment, 'record', {get() {reads++; return {};}, enumerable: true});
  await rejectWithoutBinding(top); await rejectWithoutBinding(nested); assert.equal(reads, 0);
});
named('symbols, forbidden keys, prototypes, functions and nonfinite values are rejected', async () => {
  const values = [{...owner(), [Symbol('extra')]: 1}, {...team(), teamObject: JSON.parse('{"__proto__":{}}')},
    {...team(), teamObject: {constructor: {}}}, {...team(), teamObject: {prototype: {}}},
    {...team(), teamObject: Object.create(null)}, {...team(), teamObject: {fn() {}}}, {...team(), teamObject: {n: Infinity}}];
  for (const value of values) await rejectWithoutBinding(value);
});
named('cycles and shared references deny without evaluating supplied values', async () => {
  const cyclic = team(); cyclic.teamObject.self = cyclic.teamObject; await rejectWithoutBinding(cyclic);
  const shared = team(); shared.teamObject.same = shared.teamAssignment.record; await rejectWithoutBinding(shared);
});
named('depth, aggregate properties, object, array and UTF8 string caps reject oversized props', async () => {
  const depth = team(); let current = depth.teamObject; for (let i = 0; i < 9; i++) current = current.next = {};
  const object = team(); object.teamObject = Object.fromEntries(Array.from({length: 65}, (_, i) => ['k' + i, null]));
  const array = team(); array.teamObject.list = Array(129).fill(null);
  const sparse = team(); sparse.teamObject.list = Array(2);
  const oneString = team(); oneString.teamObject.s = 'é'.repeat(2049);
  const aggregate = team(); aggregate.teamObject.items = Array.from({length: 10}, (_, i) => String(i) + 'x'.repeat(4000));
  const properties = team(); properties.teamObject.items = Array.from({length: 10}, () => Object.fromEntries(Array.from({length: 60}, (_, i) => ['k' + i, null])));
  for (const value of [depth, object, array, sparse, oneString, aggregate, properties]) await rejectWithoutBinding(value);
});
named('caller headers and route cannot supply missing host capability props', async () => {
  for (const path of ['/api/owner-setup', '/api/team-owner-package']) await rejectWithoutBinding(undefined,
    request(path, {'oai-authenticated-user-id': P.owner, 'x-role': 'owner', 'x-capability-props': JSON.stringify(owner())}));
});
named('valid Owner host capability reaches the unchanged real entry with fake readonly storage', async () => {
  const {env, state} = fakeEnvironment(), Entrypoint = createCapabilityEntrypoint(FakeBase, () => 1000);
  const result = await call(new Entrypoint({props: owner()}, env));
  assert.equal(result.status, 200); assert.equal(result.body.request, null);
  assert.deepEqual(state.bindingReads, ['PACKAGE_TEST_DB', 'PACKAGE_TEST_BUCKET']); assert.equal(state.statements.length, 1);
  assert.ok(state.args[0].includes(P.tenant)); assert.equal(state.writes, 0); assert.equal(state.buckets, 0);
});
named('Owner cannot become Team through headers or additional fetch arguments', async () => {
  const {env, state} = fakeEnvironment(), Entrypoint = createCapabilityEntrypoint(FakeBase, () => 1000);
  const before = fakeDBCalls, result = await call(new Entrypoint({props: owner()}, env),
    request('/api/team-owner-package', {'oai-authenticated-user-id': P.team}), {props: team()});
  assert.equal(result.status, 403); assert.equal(fakeDBCalls, before); assert.equal(state.buckets, 0); assert.equal(state.writes, 0);
});
named('Team cannot become Owner through route or headers', async () => {
  const {env, state} = fakeEnvironment(), Entrypoint = createCapabilityEntrypoint(FakeBase, () => 1000);
  const before = fakeDBCalls, result = await call(new Entrypoint({props: team()}, env), request('/api/owner-setup', {'oai-authenticated-user-id': P.owner}));
  assert.equal(result.status, 403); assert.equal(fakeDBCalls, before); assert.equal(state.writes, 0); assert.equal(state.buckets, 0);
});
named('explicit Team records survive unchanged snapshotting and cannot be minted or mutated by callers', async () => {
  const original = team(), snapshot = snapshotCapabilityProps(original, 1000);
  assert.deepEqual(snapshot.teamAssignment, original.teamAssignment); assert.deepEqual(snapshot.teamObject, original.teamObject);
  original.teamAssignment.status = 'revoked'; original.teamObject.tenant_id = 'synthetic.foreign';
  assert.equal(snapshot.teamAssignment.status, 'active'); assert.equal(snapshot.teamObject.tenant_id, P.tenant);
  assert.ok(Object.isFrozen(snapshot.teamAssignment.record));
  assert.throws(() => snapshotCapabilityProps({...team(), teamAssignment: null}, 1000));
});
named('actual Team class forwards both independent grants through real validation before a deliberately absent media row', async () => {
  // Finite authored JSON observations, not an SQL engine or a replacement business service.
  const a = createAttachmentTools(), owners = createOwnerRequestTools(draftTools);
  const ownerHash = await hashBytes(P.owner), teamHash = await hashBytes(P.team);
  const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const draft = {schema_version: draftTools.SCHEMA, restaurant_label: 'Fictional capability cafe', priority: 'lunch',
    facts: [{category: 'hours', wording: 'Fictional supplied hours', valid_from: '2026-10-25', valid_to: '2026-10-26', source_note: 'Synthetic only', status: 'UNCONFIRMED'}]};
  const input = owners.command({operation_id: uuid(1), request_id: null, expected_version: 0, draft});
  const record = owners.record({schema_version: owners.SCHEMA, request_id: uuid(2), tenant_id: P.tenant, owner_ref: ownerHash,
    created_at: 1000, version: 1, saved_at: 1000, operation_id: input.operation_id, expected_version: 0, draft: input.draft, state: 'UNCONFIRMED'}, ownerHash);
  const binding = a.binding({tenant_id: P.tenant, session_id: 'session.synthetic.capability', receipt_id: '1'.repeat(64),
    event_id: '2'.repeat(64), job_id: '3'.repeat(64), verification_result_id: '4'.repeat(64), review_id: '5'.repeat(64)});
  const command = a.command({operation_id: uuid(3), request_id: record.request_id, request_version: 1,
    request_record_sha256: await hashBytes(a.canonical(record)), binding, original_ref_sha256: '6'.repeat(64), preview_id: '7'.repeat(64)});
  const receipt = a.receipt({schema_version: a.SCHEMA, receipt_id: uuid(4), tenant_id: P.tenant, owner_ref: ownerHash, recorded_at: 1000, command}, ownerHash);
  const data = {requests: [{request_id: record.request_id, tenant_id: P.tenant, owner_ref: ownerHash, created_at: 1000}],
    versions: [{request_id: record.request_id, version: 1, operation_id: input.operation_id, saved_at: 1000, record: JSON.stringify(record)}],
    operations: [{tenant_id: P.tenant, owner_ref: ownerHash, operation_id: input.operation_id, input_json: JSON.stringify(input), request_id: record.request_id, version: 1}],
    attachments: [{receipt_id: receipt.receipt_id, tenant_id: P.tenant, owner_ref: ownerHash, operation_id: command.operation_id,
      request_id: record.request_id, request_version: 1, association: a.association(command), record: JSON.stringify(receipt)}]};
  const payload = {schema_version: 'veroxa.synthetic-team-media-assignment/v1', kind: 'synthetic_team_media_reader', tenant_id: P.tenant,
    reader_ref_sha256: teamHash, source_owner_ref_sha256: ownerHash, binding, original_ref_sha256: command.original_ref_sha256,
    preview_id: command.preview_id, assignment_version: 1, action: 'media-comparison:read'};
  const assignment = {record: {...payload, assignment_ref_sha256: await hashBytes(a.canonical(payload))}, status: 'active', current_version: 1, expires_at: 1300};
  const object = {tenant_id: P.tenant, owner_ref_sha256: ownerHash, binding, original_ref_sha256: command.original_ref_sha256, preview_id: command.preview_id};
  for (const mode of ['valid', 'revoked', 'wrong_object']) {
    const props = {...team(), teamAssignment: JSON.parse(JSON.stringify(assignment)), teamObject: JSON.parse(JSON.stringify(object))};
    if (mode === 'revoked') props.teamAssignment.status = 'revoked';
    if (mode === 'wrong_object') props.teamObject.tenant_id = 'synthetic.foreign';
    let snapshotReads = 0, postAuthorityReads = 0, mutations = 0;
    const db = {withSession(value) {assert.ok(++fakeDBCalls <= 5000); assert.equal(value, 'first-primary'); return this;},
      prepare(sql) {assert.ok(++fakeDBCalls <= 5000); assert.match(sql, /^\s*SELECT\b/i);
        return {bind() {assert.ok(++fakeDBCalls <= 5000); return this;}, async first() {
          assert.ok(++fakeDBCalls <= 5000);
          if (sql.startsWith('SELECT CASE WHEN length(CAST(snapshot')) {snapshotReads++; return {snapshot: JSON.stringify(data)};}
          assert.equal(sql, "SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED'");
          postAuthorityReads++; return null;
        }};}, batch() {mutations++; throw Error('fake_write_denied');}};
    const bucket = new Proxy({}, {get() {fakeBucketCalls++; throw Error('no_bucket_observation');}});
    const Entrypoint = createCapabilityEntrypoint(FakeBase, () => 1000);
    const result = await call(new Entrypoint({props}, {PACKAGE_TEST_DB: db, PACKAGE_TEST_BUCKET: bucket}),
      request('/api/team-owner-package?request_id=' + record.request_id));
    assert.equal(snapshotReads, 1); assert.equal(mutations, 0);
    assert.equal(result.status, mode === 'valid' ? 503 : 403, mode + ':' + JSON.stringify(result.body));
    assert.equal(postAuthorityReads, mode === 'valid' ? 1 : 0, mode);
  }
});
named('expiry and backwards clock during binding reads prevent subsequent storage calls', async () => {
  for (const nextTime of [1300, 999]) {
    let at = 1000, gets = 0; const env = new Proxy({}, {get() {gets++; at = nextTime; return {};}});
    const Entrypoint = createCapabilityEntrypoint(FakeBase, () => at), before = fakeDBCalls;
    assert.equal((await call(new Entrypoint({props: owner()}, env))).status, 403); assert.equal(gets, 1); assert.equal(fakeDBCalls, before);
  }
});
named('finite fake-I/O summary and platform limitation', async () => {
  assert.ok(requests <= 100 && fakeDBCalls <= 5000); assert.equal(fakeBucketCalls, 0); assert.ok(performance.now() - began < 30000);
  console.log('VXA_CAPABILITY_FIXTURE ' + JSON.stringify({tests, completedBeforeSummary: outcomes.length, requests, fakeDBCalls, fakeBucketCalls,
    realSQL: 0, network: 0, binds: 0, workers: 0, elapsedMilliseconds: performance.now() - began,
    outcomes, limitation: 'Fake platform class and fake I/O only; no actual Workerd/service binding/DB/runtime proof.'}));
});
