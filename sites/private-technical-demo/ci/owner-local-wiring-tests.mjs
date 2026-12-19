import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import demo, {createDemoWorker, hashBytes} from '../worker/index.js';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createOwnerRequestSurface} from '../worker/owner-request-surface.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {LocalD1} from './synthetic-storage.mjs';
import localEntry, * as localEntryModule from './owner-local-runtime-entry.mjs';
import {LOCAL_IDENTITY, LOCAL_TENANT, LOCAL_ORIGIN} from './owner-local-fixture-constants.mjs';
import {fixtureDraft, PROOF_LIMITS, runOwnerProofPhase} from './owner-local-runtime-proof.mjs';

const identity = 'synthetic-wiring-owner', owner = await hashBytes(identity);
const request = (route, command, id = identity, extra = {}) => new Request('https://synthetic.invalid' + route,
  {method: command ? 'POST' : 'GET', headers: {'oai-authenticated-user-id': id,
    ...(command ? {'Origin': 'https://synthetic.invalid', 'X-Demo-Intent': 'synthetic-demo', 'Content-Type': 'application/json'} : {}), ...extra},
  body: command ? JSON.stringify(command) : undefined});
const command = () => ({operation_id: randomUUID(), request_id: null, expected_version: 0, draft: fixtureDraft()});
function database(t) { const db = new LocalD1(); t.after(() => db.db.close()); return db; }
const scope = ({owner_ref}) => {
  if (owner_ref !== owner) throw Error('Wrong fictional owner.');
  return {kind: 'synthetic_owner', owner_ref, tenant_id: 'synthetic.wiring-test'};
};
function enabled(db) {
  return createDemoWorker({ownerRequestServiceFactory: () => createOwnerRequestService({resolveOwnerScope: scope, database: () => db})});
}
async function pageState(worker, env, expected, id = identity) {
  const response = await worker.fetch(request('/onboarding', undefined, id), env);
  assert.equal(response.status, 200);
  const html = await response.text(), csp = response.headers.get('content-security-policy');
  assert.ok(csp.includes("connect-src '" + (expected ? 'self' : 'none') + "';"));
  assert.match(html, expected ? /id="loadRequest">/ : /id="loadRequest" disabled/);
  assert.match(html, /id="saveRequest" disabled/);
  const nonce = html.match(/<script nonce="([a-zA-Z0-9-]+)">/)?.[1];
  assert.ok(nonce && csp.includes("script-src 'nonce-" + nonce + "'"));
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  return html;
}

test('shipped default stays disabled and denies before any environment binding lookup', async () => {
  let reads = 0;
  const env = new Proxy({}, {get() { reads++; throw Error('Forbidden default binding access.'); }});
  await pageState(demo, env, false);
  for (const input of [undefined, command()]) {
    const response = await demo.fetch(request('/api/owner-setup', input), env);
    assert.equal(response.status, 403); assert.equal((await response.json()).error, 'owner_request_denied');
  }
  assert.equal(reads, 0);
});
test('an explicit valid scoped service admits page capability and API without widening other routes', async t => {
  const db = database(t), marker = Object.freeze({DB: db}); let factories = 0, scopes = 0;
  const worker = createDemoWorker({ownerRequestServiceFactory: (...args) => {
    assert.deepEqual(args, [marker]); factories++;
    return createOwnerRequestService({resolveOwnerScope: value => { scopes++; return scope(value); }, database: () => db});
  }});
  await pageState(worker, marker, true);
  const saved = await worker.fetch(request('/api/owner-setup', command()), marker);
  assert.equal(saved.status, 200); const record = (await saved.json()).request;
  assert.equal(record.owner_ref, owner); assert.equal(record.tenant_id, 'synthetic.wiring-test');
  assert.equal(record.state, 'UNCONFIRMED'); assert.deepEqual(record.draft, fixtureDraft());
  assert.equal(factories, 2); assert.equal(scopes, 2);
  const home = await worker.fetch(request('/'), marker); assert.equal(home.status, 200);
  assert.equal(factories, 2, 'Owner factory must not run for media/home paths.');
});
for (const [label, make] of [
  ['absent factory', () => undefined],
  ['non-function factory', () => false],
  ['throwing factory', () => () => { throw Error('Unavailable'); }],
  ['async throwing factory', () => async () => { throw Error('Unavailable'); }],
  ['missing service methods', () => () => ({read: async () => ({})})],
  ['missing policy', db => () => createOwnerRequestService({database: () => db})],
  ['missing database resolver', () => () => createOwnerRequestService({resolveOwnerScope: scope})],
  ['real tenant', db => () => createOwnerRequestService({resolveOwnerScope: ({owner_ref}) => ({kind: 'synthetic_owner', owner_ref, tenant_id: 'real.owner'}), database: () => db})],
  ['wrong owner', db => () => createOwnerRequestService({resolveOwnerScope: () => ({kind: 'synthetic_owner', owner_ref: 'b'.repeat(64), tenant_id: 'synthetic.other'}), database: () => db})],
  ['extra policy field', db => () => createOwnerRequestService({resolveOwnerScope: value => ({...scope(value), enabled: true}), database: () => db})],
  ['no primary-session interface', db => () => createOwnerRequestService({resolveOwnerScope: scope, database: () => ({prepare: db.prepare.bind(db), batch: db.batch.bind(db)})})],
  ['no atomic batch interface', db => () => createOwnerRequestService({resolveOwnerScope: scope, database: () => ({withSession: () => ({prepare: db.prepare.bind(db)})})})],
  ['malformed service envelope', () => () => ({read: async () => ({synthetic: true}), save: async () => ({synthetic: true})})],
]) {
  test(label + ' keeps the page disabled and the API unsuccessful', async t => {
    const db = database(t), worker = createDemoWorker({ownerRequestServiceFactory: make(db)});
    await pageState(worker, {}, false);
    const response = await worker.fetch(request('/api/owner-setup'), {});
    assert.ok(response.status >= 400); assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM owner_setup_requests').get().n, 0);
  });
}
test('default, malformed and denied policies never resolve their database', async () => {
  for (const policy of [undefined, () => null, () => ({kind: 'synthetic_owner', owner_ref: owner, tenant_id: 'real.owner'})]) {
    let reads = 0;
    const worker = createDemoWorker({ownerRequestServiceFactory: () => createOwnerRequestService({
      resolveOwnerScope: policy, database() { reads++; throw Error('Must not resolve.'); },
    })});
    await pageState(worker, {}, false);
    assert.equal((await worker.fetch(request('/api/owner-setup'), {})).status, 403); assert.equal(reads, 0);
  }
});
test('incomplete persisted history cannot enable a page or become a save base', async t => {
  const db = database(t), worker = enabled(db);
  db.db.prepare('INSERT INTO owner_setup_requests VALUES(?,?,?,?)').run(randomUUID(), 'synthetic.wiring-test', owner, Date.now());
  await pageState(worker, {}, false);
  assert.equal((await worker.fetch(request('/api/owner-setup'), {})).status, 503);
  assert.equal((await worker.fetch(request('/api/owner-setup', command()), {})).status, 503);
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM owner_setup_versions').get().n, 0);
});
test('another signed identity and caller authority fields cannot change the admitted scope', async t => {
  const db = database(t), worker = enabled(db);
  await pageState(worker, {}, false, 'some-other-sites-user');
  assert.equal((await worker.fetch(request('/api/owner-setup', undefined, 'some-other-sites-user'), {})).status, 403);
  for (const route of ['/api/owner-setup?tenant_id=synthetic.other', '/api/owner-setup?enabled=true', '/onboarding?enabled=true'])
    assert.equal((await worker.fetch(request(route), {})).status, 400);
  for (const field of ['owner_ref', 'tenant_id', 'role', 'enabled'])
    assert.equal((await worker.fetch(request('/api/owner-setup', {...command(), [field]: 'caller-choice'}), {})).status, 400);
  const saved = await worker.fetch(request('/api/owner-setup', command(), identity,
    {'x-owner-ref': 'b'.repeat(64), 'x-tenant-id': 'synthetic.other', 'x-role': 'owner', 'x-enable-save': 'true'}), {});
  assert.equal(saved.status, 200); assert.equal((await saved.json()).request.tenant_id, 'synthetic.wiring-test');
});
test('the surface does not render for malformed onboarding paths or methods', async () => {
  const surface = createOwnerRequestSurface();
  for (const [url, method, status] of [['https://synthetic.invalid/onboarding?x=1', 'GET', 400],
    ['https://synthetic.invalid/onboarding', 'POST', 404], ['https://synthetic.invalid/not-owner', 'GET', 404]])
    assert.equal((await surface.fetch(new Request(url, {method}), owner)).status, status);
});
test('workerd entry exports only its default handler, never fixture data entrypoints', () => {
  assert.deepEqual(Object.keys(localEntryModule), ['default']);
  assert.equal(localEntryModule.default, localEntry);
  assert.equal(typeof localEntry.fetch, 'function');
});
test('test-only entry fixes identity server-side, uses only its disposable binding and restricts routes', async t => {
  const db = database(t), env = {OWNER_TEST_DB: db, get DB() { throw Error('Wrong binding'); }};
  const response = await localEntry.fetch(new Request(LOCAL_ORIGIN + '/api/owner-setup',
    {method: 'POST', headers: {'Origin': LOCAL_ORIGIN, 'Content-Type': 'application/json', 'X-Demo-Intent': 'synthetic-demo',
      'oai-authenticated-user-id': 'forged-real-owner', 'oai-authenticated-user-email': 'unused@example.invalid',
      'oai-authenticated-user-tenant': 'real.tenant'}, body: JSON.stringify(command())}), env);
  assert.equal(response.status, 200); const record = (await response.json()).request;
  assert.equal(record.owner_ref, await hashBytes(LOCAL_IDENTITY)); assert.equal(record.tenant_id, LOCAL_TENANT);
  for (const route of ['/', '/api/upload', '/signin-with-chatgpt', '/signout-with-chatgpt'])
    assert.equal((await localEntry.fetch(new Request(LOCAL_ORIGIN + route), env)).status, 404);
  assert.equal((await localEntry.fetch(new Request('https://hosted.invalid/onboarding'), env)).status, 403);
  assert.equal((await localEntry.fetch(new Request(LOCAL_ORIGIN + '/api/owner-setup'), {})).status, 403);
});
test('finite proof sequence is contract-tested with imported Worker and SQLite, without HTTP', async t => {
  const db = database(t); let calls = 0;
  const call = async (route, input) => {
    calls++;
    const response = await localEntry.fetch(new Request(LOCAL_ORIGIN + route, {method: input ? 'POST' : 'GET',
      headers: input ? {'Origin': LOCAL_ORIGIN, 'X-Demo-Intent': 'synthetic-demo', 'Content-Type': 'application/json'} : {},
      body: input ? JSON.stringify(input) : undefined}), {OWNER_TEST_DB: db});
    return {status: response.status, headers: Object.fromEntries(response.headers), body: await response.text()};
  };
  const first = await runOwnerProofPhase('first', {call});
  const second = await runOwnerProofPhase('after_restart', {call, previous: first});
  assert.equal(first.requests, 7); assert.equal(second.requests, 4); assert.equal(calls, 11);
  assert.equal(second.total_requests, 11);
  assert.deepEqual(['owner_setup_requests', 'owner_setup_versions', 'owner_setup_operations']
    .map(name => db.db.prepare('SELECT COUNT(*) AS n FROM ' + name).get().n), [1, 2, 2]);
  assert.match(second.server_teardown, /requires/); assert.match(second.database_audit, /requires/);
});
test('proof transport failure stops immediately without request retry', async () => {
  let calls = 0;
  await assert.rejects(runOwnerProofPhase('first', {call: async () => { calls++; throw Error('injected transport failure'); }}), /injected/);
  assert.equal(calls, 1); assert.equal(PROOF_LIMITS.request_ms, 10000);
  await assert.rejects(runOwnerProofPhase('after_restart', {call: async () => { calls++; }}));
  assert.equal(calls, 1);
});

test('the rendered admitted page uses its gated client with imported transport; reload stays a VM claim', async t => {
  const db = database(t), fixedOwner = await hashBytes(LOCAL_IDENTITY), store = new Map();
  store.set(draftTools.storageKey(fixedOwner), draftTools.encode(fixedOwner, fixtureDraft()));
  let posts = 0;
  async function harness() {
    const page = await localEntry.fetch(new Request(LOCAL_ORIGIN + '/onboarding'), {OWNER_TEST_DB: db});
    const html = await page.text();
    class Element {
      constructor() { this.value = ''; this.textContent = ''; this.children = []; this.hidden = false; this.disabled = false; }
      append(...values) { this.children.push(...values); }
      replaceChildren(...values) { this.children = values; }
      focus() {}
    }
    const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
    const events = {}; let context;
    const fetch = async (route, init = {}) => {
      if (init.method === 'POST') posts++;
      const response = await localEntry.fetch(new Request(LOCAL_ORIGIN + route, {...init,
        headers: {...init.headers, ...(init.method === 'POST' ? {'Origin': LOCAL_ORIGIN} : {})}}), {OWNER_TEST_DB: db});
      const raw = await response.text();
      return {ok: response.ok, status: response.status, json: async () => vm.runInContext('JSON.parse(' + JSON.stringify(raw) + ')', context)};
    };
    context = vm.createContext({document: {getElementById: id => elements[id], createElement: () => new Element()},
      window: {addEventListener: (name, fn) => { events[name] = fn; }, location: {reload() {}}},
      sessionStorage: {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key)},
      crypto: {randomUUID}, fetch});
    vm.runInContext(html.match(/<script nonce="[^"]+">([\s\S]+)<\/script>/)[1], context);
    return {elements, events};
  }
  const first = await harness();
  assert.equal(first.elements.loadRequest.disabled, false); assert.equal(first.elements.saveRequest.disabled, true);
  await first.elements.loadRequest.onclick(); first.elements.checkDraft.onclick();
  const saving = first.elements.saveRequest.onclick(); await first.elements.saveRequest.onclick(); await saving;
  assert.equal(posts, 1); assert.equal(first.elements.serverState.textContent, 'Server save: confirmed');
  first.events.pagehide(); assert.equal(first.elements.restaurantLabel.value, '');
  const reloaded = await harness(); assert.equal(posts, 1);
  await reloaded.elements.loadRequest.onclick();
  assert.equal(reloaded.elements.serverState.textContent, 'Server save: confirmed');
  assert.equal(reloaded.elements.restaurantLabel.value, fixtureDraft().restaurant_label);
  assert.equal(posts, 1);
});

test('test-only fixture/config/runner is outside the production source import graph', () => {
  const root = fileURLToPath(new URL('../', import.meta.url)), visited = new Set();
  function inspect(relative) {
    const file = path.resolve(root, relative); if (visited.has(file)) return;
    assert.ok(file.startsWith(root)); assert.ok(!file.includes('/ci/'));
    assert.ok(existsSync(file), file); visited.add(file);
    const source = readFileSync(file, 'utf8');
    assert.ok(!source.includes(LOCAL_IDENTITY)); assert.ok(!source.includes(LOCAL_TENANT));
    for (const match of source.matchAll(/\b(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g)) {
      if (!match[1].startsWith('.')) continue;
      const imported = path.resolve(path.dirname(file), match[1]);
      const found = [imported, imported + '.ts', imported + '.tsx', imported.replace(/\.mjs$/, '.mts')].find(existsSync);
      assert.ok(found, match[1]); inspect(path.relative(root, found));
    }
  }
  for (const entry of ['app/onboarding/route.ts', 'app/api/owner-setup/route.ts', 'build/sites-worker.ts']) inspect(entry);
  assert.ok(visited.has(path.resolve(root, 'worker/owner-request-surface.mjs')));
  const config = JSON.parse(readFileSync(new URL('./owner-local-runtime.wrangler.json', import.meta.url), 'utf8'));
  assert.equal(config.dev.ip, '127.0.0.1'); assert.equal(config.dev.port, 8792);
  assert.equal(config.send_metrics, false); assert.equal(config.d1_databases.length, 1);
  assert.equal(config.d1_databases[0].binding, 'OWNER_TEST_DB'); assert.equal(config.d1_databases[0].remote, false);
  assert.equal(config.account_id, undefined); assert.equal(config.services, undefined);
  assert.equal(config.r2_buckets, undefined); assert.equal(config.routes, undefined);
});
