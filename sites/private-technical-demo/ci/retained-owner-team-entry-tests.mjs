import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createRetainedOwnerTeamEntry, REQUEST_PROFILE as P} from './retained-owner-team-entry.mjs';
import demo from '../worker/index.js';
const schema = readFileSync(new URL('../drizzle/0004_synthetic_owner_requests.sql', import.meta.url), 'utf8');
let databases = 0, closed = 0;
function fixture(t, resolvePrincipal = context => context?.principal) {
  assert.ok(++databases <= 16, 'memory database/schema cap');
  const sql = new DatabaseSync(':memory:'); sql.exec('PRAGMA foreign_keys=ON'); sql.exec(schema);
  t.after(() => {sql.close(); closed++;});
  let clock = 1000, holdRead; const started = deferred();
  const events = [];
  const db = {withSession(mode) {events.push(['session', mode]); assert.equal(mode, 'first-primary'); return this;},
    prepare(text) {
      events.push(['prepare', text.trim().split(/\s/)[0]]);
      const statement = {sql: text, args: [], bind(...args) {events.push(['bind']); return {...this, args};},
        async all() {events.push(['all']); started.resolve(); if (holdRead) {const wait = holdRead; holdRead = null; await wait;}
          return {results: sql.prepare(this.sql).all(...this.args)};}};
      return statement;
    },
    async batch(statements) {events.push(['batch']); sql.exec('BEGIN IMMEDIATE');
      try {const out = statements.map(s => sql.prepare(s.sql).run(...s.args)); sql.exec('COMMIT'); return out;}
      catch (error) {if (sql.isTransaction) sql.exec('ROLLBACK'); throw error;}}
  };
  const entry = createRetainedOwnerTeamEntry({database: db, now: () => clock, expiresAt: 2000, resolvePrincipal});
  return {entry, events, sql, readStarted: started.promise, setClock: n => {clock = n;}, hold: promise => {holdRead = promise;}};
}
const owner = Object.freeze({principal: 'owner'}), team = Object.freeze({principal: 'team'});
const request = (path, body, headers = {}) => new Request(P.origin + path, body === undefined ? {headers}
  : {method: 'POST', headers: {Origin: P.origin, 'X-Demo-Intent': 'synthetic-demo', 'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)});
let operation = 0;
const draft = () => ({schema_version: 'veroxa.synthetic-owner-draft/v1', restaurant_label: 'Fictional cafe', priority: 'lunch',
  facts: [{category: 'hours', wording: 'Fictional supplied wording', valid_from: '2026-10-11', valid_to: '2026-10-12', source_note: 'Synthetic unverified', status: 'UNCONFIRMED'}]});
const command = prior => ({operation_id: '00000000-0000-4000-8000-' + String(++operation).padStart(12, '0'), request_id: prior?.request_id ?? null, expected_version: prior?.version ?? 0, draft: draft()});
async function saved(f, prior) {const input = command(prior); const response = await f.entry.fetch(request('/api/owner-setup', input), owner);
  assert.equal(response.status, 200); const body = await response.json(); return {input, body};}
const deferred = () => {let resolve; const promise = new Promise(r => {resolve = r;}); return {promise, resolve};};

test('fresh three-table save, distinct Team current read/reload, second version and Owner historical replay', async t => {
  const f = fixture(t), first = await saved(f), second = await saved(f, first.body.request);
  assert.equal(second.body.request.version, 2); assert.equal(first.body.request.request_id, second.body.request.request_id);
  f.events.length = 0;
  for (let i = 0; i < 2; i++) {
    const response = await f.entry.fetch(request('/api/team-owner-request?request_id=' + second.body.request.request_id), team);
    assert.equal(response.status, 200); const value = await response.json(); assert.deepEqual(value.request, second.body.request);
  }
  assert.ok(f.events.some(e => e[0] === 'all')); assert.ok(f.events.every(e => e[0] !== 'batch' && (e[0] !== 'prepare' || e[1] === 'SELECT')));
  const replay = await f.entry.fetch(request('/api/owner-setup?operation_id=' + first.input.operation_id), owner);
  const historical = await replay.json(); assert.deepEqual(historical.operation, first.body.operation); assert.deepEqual(historical.request, second.body.request);
  for (const [path, context] of [['/onboarding', owner], ['/team/request', team]]) {
    const page = await f.entry.fetch(request(path), context); assert.equal(page.status, 200); assert.match(page.headers.get('content-type'), /text\/html/);
  }
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM owner_setup_versions').get().n, 2);
});
test('scope comes only from trusted host context; caller identity headers and foreign roles cannot grant access', async t => {
  const f = fixture(t);
  for (const context of [undefined, {}, {principal: 'foreign'}, team]) {
    assert.equal((await f.entry.fetch(request('/api/owner-setup', command(), {'oai-authenticated-user-id': P.owner}), context)).status, 403);
  }
  assert.equal((await f.entry.fetch(request('/api/team-owner-request', undefined, {'oai-authenticated-user-id': P.team}), owner)).status, 403);
  assert.equal(f.events.length, 0);
  await saved(f);
  const spoof = await f.entry.fetch(request('/api/team-owner-request', undefined, {'oai-authenticated-user-id': P.owner, 'oai-authenticated-user-email': 'untrusted'}), team);
  assert.equal(spoof.status, 200);
});
test('closed routes, methods, origins and expiry reject before any storage effects', async t => {
  const f = fixture(t);
  for (const req of [request('/api/team-owner-package'), new Request(P.origin + '/team/request', {method: 'POST'}),
    new Request('https://foreign.invalid/api/owner-setup'), request('/api/owner-setup', command(), {Origin: 'https://foreign.invalid'})])
    assert.ok((await f.entry.fetch(req, owner)).status >= 400);
  f.setClock(2000); assert.equal((await f.entry.fetch(request('/api/owner-setup'), owner)).status, 403);
  assert.equal(f.events.length, 0);
});
test('expiry after awaited principal resolution prevents even first database access', async t => {
  const gate = deferred(), f = fixture(t, async context => {await gate.promise; return context.principal;});
  const pending = f.entry.fetch(request('/api/owner-setup', command()), owner); f.setClock(2000); gate.resolve();
  assert.equal((await pending).status, 403); assert.equal(f.events.length, 0);
});
test('expiry after awaited history read prevents a later write or database operation', async t => {
  const f = fixture(t), gate = deferred(); f.hold(gate.promise);
  const pending = f.entry.fetch(request('/api/owner-setup', command()), owner);
  await f.readStarted; // Owned read barrier, no polling or wall-clock wait.
  assert.ok(f.events.some(e => e[0] === 'all')); const before = f.events.length;
  f.setClock(2000); gate.resolve(); assert.ok((await pending).status >= 400);
  assert.equal(f.events.length, before); assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM owner_setup_requests').get().n, 0);
});
test('interleaved principal resolutions capture separate immutable Owner and Team roles', async t => {
  const gate = deferred(), f = fixture(t, async context => {if (context === owner) await gate.promise; return context.principal;});
  const waitingOwner = f.entry.fetch(request('/api/owner-setup', command()), owner);
  const currentTeam = await f.entry.fetch(request('/api/team-owner-request'), team);
  assert.equal(currentTeam.status, 200); assert.equal((await currentTeam.json()).request, null);
  gate.resolve(); assert.equal((await waitingOwner).status, 200);
  assert.equal((await f.entry.fetch(request('/api/team-owner-request'), owner)).status, 403);
});
test('backwards or invalid trusted clock denies before subsequent storage; default remains denied', async t => {
  const f = fixture(t); await saved(f); const count = f.events.length;
  f.setClock(999); assert.equal((await f.entry.fetch(request('/api/owner-setup'), owner)).status, 403); assert.equal(f.events.length, count);
  f.setClock(NaN); assert.equal((await f.entry.fetch(request('/api/owner-setup'), owner)).status, 403); assert.equal(f.events.length, count);
  const env = new Proxy({}, {get() {throw Error('No default binding access');}});
  assert.equal((await demo.fetch(request('/api/owner-setup', undefined, {'oai-authenticated-user-id': P.owner}), env)).status, 403);
});
test('every memory database is capped and closed', () => {assert.equal(databases, 7); assert.equal(closed, databases);});
