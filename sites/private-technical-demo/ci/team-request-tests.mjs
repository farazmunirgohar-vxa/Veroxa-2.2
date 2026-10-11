import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import demo, {createDemoWorker, hashBytes} from '../worker/index.js';
import {createOwnerRequestService, createTeamRequestReadService} from '../worker/owner-requests.mjs';
import {createTeamRequestSurface} from '../worker/team-request-surface.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {createTeamRequestTools} from '../worker/team-request-contract.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {LocalD1} from './synthetic-storage.mjs';

const OWNER_ID = 'synthetic-team-test-owner', TEAM_ID = 'synthetic-team-test-reader';
const OWNER = await hashBytes(OWNER_ID), TEAM = await hashBytes(TEAM_ID), OTHER = 'c'.repeat(64);
const TENANT = 'synthetic.team-readback', owners = createOwnerRequestTools(draftTools), tools = createTeamRequestTools(owners);
const draft = () => ({schema_version: draftTools.SCHEMA, restaurant_label: '  Fictional cafe  ', priority: 'lunch',
  facts: [{category: 'hours', wording: '  Synthetic text </script>  ', valid_from: '2026-10-11', valid_to: '2026-10-12',
    source_note: '  Owner supplied only  ', status: 'UNCONFIRMED'}]});
const command = (record = null) => ({operation_id: randomUUID(), request_id: record?.request_id ?? null,
  expected_version: record?.version ?? 0, draft: {...draft(), priority: record ? 'dinner' : 'lunch'}});
const grant = (team_ref = TEAM, owner_ref = OWNER, tenant_id = TENANT) => ({kind: 'synthetic_team_reader', team_ref, owner_ref, tenant_id});
const request = (path = '/api/team-owner-request', id = TEAM_ID, options = {}) => new Request('https://synthetic.invalid' + path,
  {...options, headers: {'oai-authenticated-user-id': id, ...options.headers}});
const snapshot = db => ['owner_setup_requests', 'owner_setup_versions', 'owner_setup_operations'].map(table => db.db.prepare('SELECT * FROM ' + table + ' ORDER BY request_id').all());
function fixture(t) {
  const db = new LocalD1(); t.after(() => db.db.close());
  const reads = [], policies = []; let databaseCalls = 0;
  const ownerScope = ({owner_ref}) => { if (owner_ref !== OWNER) throw Error('Not this Owner'); return {kind: 'synthetic_owner', owner_ref, tenant_id: TENANT}; };
  const policy = {resolve({team_ref}) { policies.push(team_ref); if (team_ref !== TEAM) throw Error('Not allowlisted'); return grant(); }};
  const readonly = {withSession(mode) {
    assert.equal(mode, 'first-primary');
    return {prepare(sql) { assert.match(sql, /^SELECT /); reads.push(sql); return db.prepare(sql); }, get batch() { throw Error('Team cannot access batch'); }};
  }};
  const owner = createOwnerRequestService({resolveOwnerScope: ownerScope, database: () => db});
  const team = createTeamRequestReadService({resolveTeamScope: value => policy.resolve(value), database: () => { databaseCalls++; return readonly; }});
  return {db, owner, team, reads, policies, policy, databaseCalls: () => databaseCalls,
    surface: createTeamRequestSurface(team), worker: createDemoWorker({ownerRequestServiceFactory: () => owner, teamRequestServiceFactory: () => team})};
}

test('Team reads exact canonical A then B while original Owner history and all database bytes remain unchanged', async t => {
  const f = fixture(t); const empty = snapshot(f.db);
  assert.equal((await f.team.read(TEAM)).request, null); assert.deepEqual(snapshot(f.db), empty);
  assert.deepEqual(Object.keys(f.team), ['read']); assert.equal(Object.isFrozen(f.team), true);
  const aCommand = command(), a = (await f.owner.save(OWNER, aCommand)).request, beforeA = snapshot(f.db);
  const teamA = await f.team.read(TEAM); assert.deepEqual(teamA.request, a); assert.equal(teamA.team_ref, TEAM);
  assert.equal(teamA.request.owner_ref, OWNER); assert.equal(teamA.request.state, 'UNCONFIRMED');
  assert.deepEqual(snapshot(f.db), beforeA);
  const b = (await f.owner.save(OWNER, command(a))).request, beforeB = snapshot(f.db);
  assert.deepEqual((await f.team.read(TEAM, {request_id: a.request_id})).request, b);
  assert.deepEqual((await f.owner.read(OWNER, {operation_id: a.operation_id})).operation, a);
  assert.equal(b.request_id, a.request_id); assert.equal(b.created_at, a.created_at); assert.equal(b.version, 2);
  assert.deepEqual(snapshot(f.db), beforeB); assert.equal(f.reads.length, 3); assert.equal(f.policies.length, 3);
  assert.ok(f.reads.every(sql => sql.includes('tally.operation_count') && sql.includes('LEFT JOIN owner_setup_operations')));
});

test('Owner-as-Team, Team-as-Owner and other actors deny before Team database access', async t => {
  const f = fixture(t); await f.owner.save(OWNER, command()); const before = snapshot(f.db);
  for (const actor of [OWNER, OTHER, '', 'forged']) await assert.rejects(f.team.read(actor), e => e.status === 403);
  assert.equal(f.databaseCalls(), 0);
  await assert.rejects(f.owner.read(TEAM), e => e.status === 403);
  await assert.rejects(f.owner.save(TEAM, command()), e => e.status === 403);
  assert.equal((await f.worker.fetch(request('/api/team-owner-request', OWNER_ID), {})).status, 403);
  assert.equal((await f.worker.fetch(request('/api/owner-setup', TEAM_ID), {})).status, 403);
  assert.deepEqual(snapshot(f.db), before);
});

for (const [label, scope] of [['missing', null], ['empty', {}], ['Owner kind', {...grant(), kind: 'synthetic_owner'}],
  ['mismatched actor', grant(OTHER)], ['Owner as reader', grant(TEAM, TEAM)], ['real tenant', grant(TEAM, OWNER, 'real.restaurant')],
  ['extra role', {...grant(), role: 'team'}], ['invalid Owner', grant(TEAM, 'forged')]]) {
  test('invalid Team scope ' + label + ' denies before database lookup', async () => {
    let calls = 0; const service = createTeamRequestReadService({resolveTeamScope: () => scope, database: () => { calls++; throw Error('No database'); }});
    await assert.rejects(service.read(TEAM), e => e.status === 403); assert.equal(calls, 0);
  });
}
test('missing/throwing resolvers and malformed read bindings fail closed', async () => {
  for (const options of [{}, {database: () => { throw Error('No access'); }}, {resolveTeamScope: () => { throw Error('Denied'); }},
    {resolveTeamScope: () => grant(), database: () => ({prepare() {}})},
    {resolveTeamScope: () => grant(), database: () => ({withSession: () => ({})})}]) {
    await assert.rejects(createTeamRequestReadService(options).read(TEAM), e => e.status === 403);
  }
});
test('accessors and extra symbol policy fields reject without evaluating getters', async () => {
  let touched = false, called = false; const value = grant();
  Object.defineProperty(value, 'owner_ref', {enumerable: true, get() { touched = true; return OWNER; }});
  for (const scope of [value, {...grant(), [Symbol('role')]: true}]) {
    const service = createTeamRequestReadService({resolveTeamScope: () => scope, database() { called = true; }});
    await assert.rejects(service.read(TEAM), e => e.status === 403);
  }
  assert.equal(touched, false); assert.equal(called, false);
});
test('authority is rechecked on each read and revocation denies without another database query', async t => {
  const f = fixture(t); await f.team.read(TEAM); f.policy.resolve = () => { throw Error('Revoked'); };
  await assert.rejects(f.team.read(TEAM), e => e.status === 403); assert.equal(f.databaseCalls(), 1);
});
test('different tenant, original Owner and forged request selectors cannot read the original record', async t => {
  const f = fixture(t), record = (await f.owner.save(OWNER, command())).request, before = snapshot(f.db);
  for (const scope of [grant(TEAM, OWNER, 'synthetic.other-tenant'), grant(TEAM, OTHER)]) {
    const reader = createTeamRequestReadService({resolveTeamScope: () => scope, database: () => f.db});
    assert.equal((await reader.read(TEAM)).request, null);
    await assert.rejects(reader.read(TEAM, {request_id: record.request_id}), e => e.code === 'team_request_not_found' && e.status === 404);
  }
  await assert.rejects(f.team.read(TEAM, {request_id: randomUUID()}), e => e.status === 404);
  assert.deepEqual(snapshot(f.db), before);
});
test('direct service query rejects authority and operation selectors before database access', async t => {
  const f = fixture(t); let touched = false;
  const accessor = {}; Object.defineProperty(accessor, 'request_id', {enumerable: true, get() { touched = true; return randomUUID(); }});
  for (const query of [null, [], {role: 'team'}, {owner_ref: OWNER}, {tenant_id: TENANT}, {operation_id: randomUUID()},
    {request_id: 'bad'}, {request_id: randomUUID(), extra: true}, accessor]) await assert.rejects(f.team.read(TEAM, query), e => e.status === 400);
  assert.equal(touched, false); assert.equal(f.databaseCalls(), 0);
});
test('API is GET-only, rejects every authority selector, leaves bodies untouched and returns private responses', async t => {
  const f = fixture(t), record = (await f.owner.save(OWNER, command())).request, before = snapshot(f.db);
  const response = await f.worker.fetch(request(), {}); assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).request, record); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff'); assert.equal(response.headers.get('access-control-allow-origin'), null);
  for (const query of ['?request_id=bad', '?request_id=' + record.request_id + '&request_id=' + record.request_id,
    '?role=team', '?owner_ref=' + OWNER, '?tenant_id=' + TENANT, '?operation_id=' + record.operation_id]) {
    assert.equal((await f.worker.fetch(request('/api/team-owner-request' + query), {})).status, 400);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
    let factories = 0;
    const worker = createDemoWorker({teamRequestServiceFactory() { factories++; throw Error('Must not construct'); }});
    const input = request('/api/team-owner-request', TEAM_ID, {method, ...(method === 'HEAD' ? {} : {body: 'must stay untouched'})});
    const denied = await worker.fetch(input, {}); assert.equal(denied.status, 405); assert.equal(denied.headers.get('allow'), 'GET');
    assert.equal(input.bodyUsed, false); assert.equal(factories, 0);
  }
  assert.deepEqual(snapshot(f.db), before);
});
test('shipped defaults deny Team before binding lookup, ignoring client authority headers and environment flags', async () => {
  let bindings = 0; const env = new Proxy({}, {get() { bindings++; throw Error('Default must not inspect env'); }});
  for (const headers of [{}, {'X-Team-Role': 'synthetic_team_reader', 'X-Tenant': TENANT, 'X-Owner': OWNER, 'X-Team-Enabled': 'true'}]) {
    assert.equal((await demo.fetch(request('/api/team-owner-request', TEAM_ID, {headers}), env)).status, 403);
    const page = await demo.fetch(request('/team/request', TEAM_ID, {headers}), env), html = await page.text();
    assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /connect-src 'none'/);
    assert.match(html, /id="refreshTeamRequest" disabled/); assert.ok(!html.includes(TENANT) && !html.includes(OWNER));
  }
  assert.equal((await demo.fetch(new Request('https://synthetic.invalid/api/team-owner-request'), env)).status, 401);
  assert.equal(bindings, 0);
});
test('trusted factory sees only server env; admitted page uses nonce CSP without widening Owner or media paths', async t => {
  const f = fixture(t), marker = Object.freeze({synthetic: true}); let calls = 0;
  const worker = createDemoWorker({teamRequestServiceFactory: (...args) => { calls++; assert.deepEqual(args, [marker]); return f.team; }});
  const page = await worker.fetch(request('/team/request'), marker), html = await page.text();
  assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  const nonce = html.match(/<script nonce="([a-zA-Z0-9-]+)">/)[1]; assert.ok(page.headers.get('content-security-policy').includes("nonce-" + nonce));
  assert.equal(page.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal((await worker.fetch(request('/api/owner-setup'), marker)).status, 403);
  assert.equal((await worker.fetch(request('/'), marker)).status, 200); assert.equal(calls, 1);
  assert.equal((await worker.fetch(request('/team/request?role=team'), marker)).status, 400);
});
for (const [label, factory] of [['missing', undefined], ['not function', false], ['throws', () => { throw Error('Broken'); }],
  ['empty', () => ({})], ['writable', () => ({read() {}, save() {}})], ['Owner envelope', () => ({read: async () => ({schema_version: owners.SCHEMA, synthetic: true, request: null, operation: null})})]]) {
  test('bad factory ' + label + ' never admits Team or enables page networking', async () => {
    const worker = createDemoWorker({teamRequestServiceFactory: factory});
    assert.ok((await worker.fetch(request(), {})).status >= 400);
    const page = await worker.fetch(request('/team/request'), {}); assert.match(page.headers.get('content-security-policy'), /connect-src 'none'/);
  });
}
for (const variant of ['orphan_binding', 'missing_operation', 'malformed_operation', 'older_missing_operation', 'older_malformed_operation', 'older_malformed_record', 'regressed_history_time']) {
  test('Team rejects complete-history corruption with immutable triggers intact: ' + variant, async t => {
    const f = fixture(t), id = randomUUID(), at = 1791696000000;
    f.db.db.prepare('INSERT INTO owner_setup_requests VALUES(?,?,?,?)').run(id, TENANT, OWNER, at);
    const total = variant.startsWith('older_') ? 2 : variant === 'regressed_history_time' ? 3 : variant === 'orphan_binding' ? 0 : 1;
    for (let version = 1; version <= total; version++) {
      const input = {operation_id: randomUUID(), request_id: version === 1 ? null : id, expected_version: version - 1, draft: draft()};
      const record = {schema_version: owners.SCHEMA, request_id: id, tenant_id: TENANT, owner_ref: OWNER, created_at: at,
        version, saved_at: at + (variant === 'regressed_history_time' && version === 3 ? 50 : (version - 1) * 100),
        operation_id: input.operation_id, expected_version: version - 1, draft: input.draft, state: 'UNCONFIRMED'};
      const stored = variant === 'older_malformed_record' && version === 1 ? {...record, confirmed: true} : record;
      f.db.db.prepare('INSERT INTO owner_setup_versions VALUES(?,?,?,?,?)').run(id, version, input.operation_id, record.saved_at, JSON.stringify(stored));
      if (!(version === 1 && ['missing_operation', 'older_missing_operation'].includes(variant))) {
        const storedInput = version === 1 && ['malformed_operation', 'older_malformed_operation'].includes(variant) ? {...input, role: 'forged'} : input;
        f.db.db.prepare('INSERT INTO owner_setup_operations VALUES(?,?,?,?,?,?)').run(TENANT, OWNER, input.operation_id, JSON.stringify(storedInput), id, version);
      }
    }
    const before = snapshot(f.db);
    assert.equal(f.db.db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='trigger' AND name LIKE 'owner_setup_%'").get().n, 8);
    assert.equal(f.db.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    for (const query of [{}, {request_id: id}]) await assert.rejects(f.team.read(TEAM, query), e => e.code === 'team_request_unavailable' && e.status === 503);
    const page = await f.surface.fetch(request('/team/request'), TEAM); assert.match(page.headers.get('content-security-policy'), /connect-src 'none'/);
    assert.deepEqual(snapshot(f.db), before);
  });
}
for (const variant of ['discontinuity', 'orphan_tally', 'wrong_binding', 'wrong_command']) {
  test('read-result fault fails closed without SQL mutation: ' + variant, async t => {
    const f = fixture(t), a = (await f.owner.save(OWNER, command())).request;
    await f.owner.save(OWNER, command(a)); const before = snapshot(f.db), prepare = f.db.prepare.bind(f.db);
    f.db.prepare = sql => {
      const prepared = prepare(sql), all = prepared.all;
      return {...prepared, async all() {
        const {results} = await all.call(this);
        if (variant === 'discontinuity') return {results: results.slice(1).map(row => ({...row, operation_count: 1}))};
        return {results: results.map((row, i) => i ? row : {...row,
          ...(variant === 'orphan_tally' ? {operation_count: row.operation_count + 1} : {}),
          ...(variant === 'wrong_binding' ? {operation_owner: OTHER} : {}),
          ...(variant === 'wrong_command' ? {input_json: JSON.stringify({...JSON.parse(row.input_json), expected_version: 1, request_id: a.request_id})} : {}),
        })};
      }};
    };
    await assert.rejects(f.team.read(TEAM), e => e.code === 'team_request_unavailable'); assert.deepEqual(snapshot(f.db), before);
  });
}
test('shared Team envelope keeps exact Owner record and rejects scope/reader/truth changes', async t => {
  const f = fixture(t); await f.owner.save(OWNER, command()); const value = await f.team.read(TEAM);
  assert.deepEqual(tools.envelope(value, TEAM), value);
  for (const changed of [{...value, team_ref: OWNER}, {...value, role: 'team'}, {...value, synthetic: false},
    {...value, scope: {...value.scope, owner_ref: TEAM}}, {...value, scope: {...value.scope, tenant_id: 'synthetic.wrong'}},
    {...value, request: {...value.request, state: 'CONFIRMED'}}, {...value, request: {...value.request, owner_ref: TEAM}}]) assert.throws(() => tools.envelope(changed, TEAM));
});
test('thin framework page uses default-deny Worker; unchanged API catch-all forwards GET', () => {
  const page = readFileSync(new URL('../app/team/request/route.ts', import.meta.url), 'utf8');
  const api = readFileSync(new URL('../app/api/[...path]/route.ts', import.meta.url), 'utf8');
  assert.match(page, /import demo from '\.\.\/\.\.\/\.\.\/worker\/index.js'/); assert.match(page, /demo.fetch\(request, env\)/);
  assert.doesNotMatch(page, /createDemoWorker|resolveTeamScope/); assert.match(api, /export async function GET/);
});
