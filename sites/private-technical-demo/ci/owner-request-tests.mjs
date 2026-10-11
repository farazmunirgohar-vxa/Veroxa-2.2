import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {LocalD1} from './synthetic-storage.mjs';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createOwnerRequestHandler} from '../worker/owner-request-handler.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import demo from '../worker/index.js';
const tools = createOwnerRequestTools(draftTools);
export const OWNER = 'a'.repeat(64), OTHER = 'b'.repeat(64);
export const syntheticDraft = () => ({schema_version: draftTools.SCHEMA, restaurant_label: '  Fictional cafe  ', priority: 'lunch',
  facts: [{category: 'hours', wording: '  Synthetic wording only </script>  ', valid_from: '2026-10-11', valid_to: '2026-10-12',
    source_note: '  Unverified supplied text  ', status: 'UNCONFIRMED'}]});
const input = (draft = syntheticDraft(), request = null) => ({operation_id: randomUUID(), request_id: request?.request_id ?? null,
  expected_version: request?.version ?? 0, draft});
function fixture(t, extra = {}) {
  const db = new LocalD1(); t.after(() => db.db.close());
  const service = createOwnerRequestService({database: () => db, resolveOwnerScope: ({owner_ref}) => ({kind: 'synthetic_owner', owner_ref, tenant_id: 'synthetic.owner.' + owner_ref}), ...extra});
  return {db, service, handler: createOwnerRequestHandler(service)};
}
const request = (body, query = '', headers = {}) => new Request('https://synthetic.invalid/api/owner-setup' + query, body
  ? {method: 'POST', headers: {'Origin': 'https://synthetic.invalid', 'X-Demo-Intent': 'synthetic-demo', 'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)} : {headers});
const count = db => ['owner_setup_requests', 'owner_setup_versions', 'owner_setup_operations'].map(name => db.db.prepare('SELECT COUNT(*) AS n FROM ' + name).get().n);

test('Owner creates, reads and edits one stable server-issued synthetic request with exact authored text', async t => {
  const {service, db} = fixture(t);
  assert.equal((await service.read(OWNER)).request, null);
  const create = input(), first = await service.save(OWNER, create);
  assert.ok(tools.uuid(first.request.request_id)); assert.equal(first.request.owner_ref, OWNER);
  assert.equal(first.request.tenant_id, 'synthetic.owner.' + OWNER); assert.deepEqual(first.request.draft, create.draft);
  assert.deepEqual(first.request, first.operation); assert.equal(first.request.state, 'UNCONFIRMED');
  assert.deepEqual((await service.read(OWNER, {request_id: first.request.request_id})).request, first.request);
  const update = input({...syntheticDraft(), priority: 'dinner'}, first.request), second = await service.save(OWNER, update);
  assert.equal(second.request.version, 2); assert.equal(second.request.request_id, first.request.request_id);
  assert.equal(second.request.created_at, first.request.created_at); assert.equal(second.request.expected_version, 1);
  assert.deepEqual(count(db), [1, 2, 2]);
  const old = await service.read(OWNER, {operation_id: create.operation_id});
  assert.deepEqual(old.operation, first.operation); assert.deepEqual(old.request, second.request);
});
test('exact operation retries preserve result even after later versions; changed payload conflicts', async t => {
  const {service, db} = fixture(t); const create = input(), first = await service.save(OWNER, create);
  assert.deepEqual(await service.save(OWNER, structuredClone(create)), first);
  await service.save(OWNER, input({...syntheticDraft(), priority: 'weekend'}, first.request));
  assert.deepEqual((await service.save(OWNER, create)).operation, first.operation);
  for (const changed of [{...create, draft: {...create.draft, restaurant_label: create.draft.restaurant_label.trim()}},
    {...create, request_id: first.request.request_id, expected_version: 1}])
    await assert.rejects(service.save(OWNER, changed), error => error.code === 'owner_request_operation_conflict');
  assert.deepEqual(count(db), [1, 2, 2]);
});
test('concurrent creates and stale concurrent edits have exactly one winner', async t => {
  const {service, db} = fixture(t);
  const creates = await Promise.allSettled([service.save(OWNER, input()), service.save(OWNER, input())]);
  assert.equal(creates.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(creates.find(value => value.status === 'rejected').reason.code, 'owner_request_version_conflict');
  const current = (await service.read(OWNER)).request;
  const updates = await Promise.allSettled(['dinner', 'weekend'].map(priority => service.save(OWNER, input({...syntheticDraft(), priority}, current))));
  assert.equal(updates.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(updates.find(value => value.status === 'rejected').reason.code, 'owner_request_version_conflict');
  assert.deepEqual(count(db), [1, 2, 2]);
});
test('concurrent identical operations resolve to identical immutable version', async t => {
  const {service, db} = fixture(t); const operation = input();
  const [a, b] = await Promise.all([service.save(OWNER, operation), service.save(OWNER, operation)]);
  assert.deepEqual(a, b); assert.deepEqual(count(db), [1, 1, 1]);
});
for (const index of [0, 1, 2]) test('create batch failure at statement ' + index + ' rolls back all evidence', async t => {
  const {service, db} = fixture(t); const operation = input(); db.failAt = index;
  await assert.rejects(service.save(OWNER, operation), error => error.code === 'owner_request_outcome_unknown');
  assert.deepEqual(count(db), [0, 0, 0]);
  await service.save(OWNER, operation); assert.deepEqual(count(db), [1, 1, 1]);
});
for (const index of [0, 1]) test('update batch failure at statement ' + index + ' preserves prior history', async t => {
  const {service, db} = fixture(t); const before = await service.save(OWNER, input()); db.failAt = index;
  const update = input({...syntheticDraft(), priority: 'weekday'}, before.request);
  await assert.rejects(service.save(OWNER, update), error => error.code === 'owner_request_outcome_unknown');
  assert.deepEqual(count(db), [1, 1, 1]); assert.deepEqual((await service.read(OWNER)).request, before.request);
  await service.save(OWNER, update); assert.deepEqual(count(db), [1, 2, 2]);
});
test('lost batch acknowledgement reconciles the same operation without another write', async t => {
  const {service, db} = fixture(t); db.loseAck = true;
  const operation = input(), value = await service.save(OWNER, operation);
  assert.ok(tools.matches(value.operation, operation)); assert.deepEqual(count(db), [1, 1, 1]);
});
test('lost acknowledgement plus inaccessible read is unknown; later exact retry recovers', async t => {
  const {service, db, handler} = fixture(t); const operation = input(), originalBatch = db.batch.bind(db), prepare = db.prepare.bind(db);
  db.batch = async statements => { await originalBatch(statements); db.prepare = () => { throw Error('inaccessible'); }; throw Error('lost acknowledgement'); };
  const response = await handler(request(operation), OWNER); assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'owner_request_outcome_unknown');
  db.prepare = prepare; db.batch = originalBatch;
  const recovered = await service.save(OWNER, operation); assert.ok(tools.matches(recovered.operation, operation)); assert.deepEqual(count(db), [1, 1, 1]);
});
test('other Owner, tenant and forged request identity cannot read or alter the original', async t => {
  const {service, db} = fixture(t); const original = await service.save(OWNER, input());
  assert.equal((await service.read(OTHER)).request, null);
  assert.equal((await service.read(OTHER, {operation_id: original.operation.operation_id})).operation, null);
  await assert.rejects(service.read(OTHER, {request_id: original.request.request_id}), error => error.status === 404);
  await assert.rejects(service.save(OTHER, input(syntheticDraft(), original.request)), error => error.code === 'owner_request_version_conflict');
  const otherTenant = createOwnerRequestService({database: () => db, resolveOwnerScope: ({owner_ref}) => ({kind: 'synthetic_owner', owner_ref, tenant_id: 'synthetic.different'})});
  assert.equal((await otherTenant.read(OWNER)).request, null);
  await assert.rejects(otherTenant.read(OWNER, {request_id: original.request.request_id}), error => error.status === 404);
  const forged = input(syntheticDraft(), {...original.request, request_id: randomUUID()});
  await assert.rejects(service.save(OWNER, forged), error => error.code === 'owner_request_version_conflict');
  assert.deepEqual(count(db), [1, 1, 1]);
});
for (const scope of [null, {}, {kind: 'team', owner_ref: OWNER, tenant_id: 'synthetic.one'},
  {kind: 'synthetic_owner', owner_ref: OTHER, tenant_id: 'synthetic.one'},
  {kind: 'synthetic_owner', owner_ref: OWNER, tenant_id: 'real.restaurant'},
  {kind: 'synthetic_owner', owner_ref: OWNER, tenant_id: 'synthetic.one', role: 'owner'}])
  test('invalid or real membership wiring denies before database access: ' + JSON.stringify(scope), async () => {
    let accessed = false;
    const service = createOwnerRequestService({resolveOwnerScope: () => scope, database() { accessed = true; throw Error('forbidden'); }});
    await assert.rejects(service.save(OWNER, input()), error => error.status === 403); assert.equal(accessed, false);
  });
test('default policy, missing primary sessions and invalid server IDs/times fail closed', async t => {
  await assert.rejects(createOwnerRequestService().read(OWNER), error => error.status === 403);
  for (const extra of [{database: () => ({prepare() {}, batch() {}})}, {issueId: () => 'forged'}, {now: () => -1}]) {
    const {service, db} = fixture(t, extra);
    await assert.rejects(service.save(OWNER, input())); assert.deepEqual(count(db), [0, 0, 0]);
  }
});
test('strict commands reject actor/tenant/role/truth authority, partial proposals and changed text bounds', async t => {
  const {service, db} = fixture(t);
  const invalid = [null, {}, ...['owner_ref', 'tenant_id', 'role', 'confirmed'].map(key => ({...input(), [key]: 'forged'})),
    {...input(), expected_version: -1}, {...input(), request_id: randomUUID()}, {...input(), operation_id: 'forged'},
    input({...syntheticDraft(), facts: []}), input({...syntheticDraft(), restaurant_label: ' '}),
    input({...syntheticDraft(), facts: [{...syntheticDraft().facts[0], status: 'CONFIRMED'}]}),
    input({...syntheticDraft(), facts: [{...syntheticDraft().facts[0], source_note: 'x\n'}]})];
  for (const value of invalid) await assert.rejects(service.save(OWNER, value), error => error.status === 400);
  assert.deepEqual(count(db), [0, 0, 0]);
});
test('database rejects rewrite/removal of binding, version and operation history', async t => {
  const {service, db} = fixture(t); await service.save(OWNER, input());
  for (const table of ['owner_setup_requests', 'owner_setup_versions', 'owner_setup_operations']) {
    assert.throws(() => db.db.exec('DELETE FROM ' + table), /immutable/);
    assert.throws(() => db.db.exec('UPDATE ' + table + ' SET request_id=request_id'), /immutable/);
  }
  assert.deepEqual(count(db), [1, 1, 1]);
});
test('imported handler validates CSRF, query/body bounds and owner readback; default Worker never enables it', async t => {
  const {handler, db} = fixture(t); const operation = input();
  const saved = await handler(request(operation), OWNER); assert.equal(saved.status, 200);
  assert.equal(saved.headers.get('cache-control'), 'private, no-store');
  assert.ok(tools.matches((await saved.json()).operation, operation));
  const read = await handler(request(null), OWNER); assert.equal(read.status, 200);
  for (const headers of [{'Origin': 'https://foreign.invalid'}, {'X-Demo-Intent': ''}, {'Sec-Fetch-Site': 'cross-site'}])
    assert.equal((await handler(request(input(), '', headers), OWNER)).status, 403);
  for (const query of ['?owner=A', '?operation_id=no', '?operation_id=x&operation_id=y', '?request_id=x&tenant=x'])
    assert.equal((await handler(request(null, query), OWNER)).status, 400);
  assert.equal((await handler(request({...input(), junk: 'x'.repeat(20001)}), OWNER)).status, 400);
  assert.equal((await handler(new Request('https://synthetic.invalid/api/owner-setup', {method: 'POST', headers: {'Origin': 'https://synthetic.invalid', 'X-Demo-Intent': 'synthetic-demo', 'Content-Type': 'application/json'}, body: '{'}), OWNER)).status, 400);
  const env = new Proxy({}, {get() { throw Error('No binding access'); }});
  assert.equal((await demo.fetch(new Request('https://synthetic.invalid/api/owner-setup'), env)).status, 401);
  assert.equal((await demo.fetch(new Request('https://synthetic.invalid/api/owner-setup', {headers: {'oai-authenticated-user-id': 'synthetic-owner'}}), env)).status, 403);
  assert.deepEqual(count(db), [1, 1, 1]);
});
test('additive migration upgrades the safe journal without altering baseline records or granting membership', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url)));
    for (const entry of journal.entries.slice(0, -1)) db.exec(readFileSync(new URL('../drizzle/' + entry.tag + '.sql', import.meta.url), 'utf8'));
    db.exec(`INSERT INTO demo_sessions VALUES('baseline','owner','op','digest','fixture','key','ACCEPTED',2,1,'{}','{}','{}');
      INSERT INTO demo_records VALUES('baseline','record','baseline','{"preserve":"exact"}');`);
    const before = db.prepare('SELECT * FROM demo_sessions').all(), records = db.prepare('SELECT * FROM demo_records').all();
    db.exec(readFileSync(new URL('../drizzle/0004_synthetic_owner_requests.sql', import.meta.url), 'utf8'));
    assert.deepEqual(db.prepare('SELECT * FROM demo_sessions').all(), before); assert.deepEqual(db.prepare('SELECT * FROM demo_records').all(), records);
    assert.deepEqual(count({db}), [0, 0, 0]); assert.throws(() => db.exec('DELETE FROM demo_records'), /immutable/);
  } finally { db.close(); }
});

test('strict shared contract rejects accessors, symbols, malformed bindings and truth promotion without invoking getters', async t => {
  const {service} = fixture(t); const original = input(); let touched = false;
  const accessor = {...original}; Object.defineProperty(accessor, 'draft', {enumerable: true, get() { touched = true; return original.draft; }});
  for (const value of [accessor, Object.assign(Object.create({}), original), {...original, [Symbol('authority')]: true}]) assert.throws(() => tools.command(value));
  assert.equal(touched, false);
  const saved = (await service.save(OWNER, original)).request;
  for (const [key, value] of [['request_id', 'forged'], ['owner_ref', OTHER], ['tenant_id', 'real.restaurant'], ['created_at', 0],
    ['version', 0], ['saved_at', saved.created_at - 1], ['expected_version', 1], ['state', 'CONFIRMED'], ['role', 'owner']])
    assert.throws(() => tools.record({...saved, [key]: value}, OWNER));
  assert.throws(() => tools.envelope({schema_version: tools.SCHEMA, synthetic: true, request: saved, operation: {...saved, tenant_id: 'synthetic.other'}}, OWNER));
  assert.throws(() => tools.envelope({schema_version: tools.SCHEMA, synthetic: true, request: null, operation: saved}, OWNER));
});
test('operation equality ignores JSON object order but preserves every exact field and whitespace', async t => {
  const {service} = fixture(t), create = input(); const first = await service.save(OWNER, create);
  const reordered = {draft: create.draft, expected_version: 0, request_id: null, operation_id: create.operation_id};
  assert.deepEqual(await service.save(OWNER, reordered), first);
  for (const draft of [{...create.draft, priority: 'dinner'}, {...create.draft, facts: [{...create.draft.facts[0], source_note: create.draft.facts[0].source_note.trim()}]},
    {...create.draft, facts: [{...create.draft.facts[0], wording: create.draft.facts[0].wording.trim()}]}])
    await assert.rejects(service.save(OWNER, {...create, draft}), error => error.code === 'owner_request_operation_conflict');
});
test('Owner scope is resolved fresh, never cached across revoked or changed policy', async t => {
  let active = true;
  const {service, db} = fixture(t, {resolveOwnerScope: ({owner_ref}) => active ? {kind: 'synthetic_owner', owner_ref, tenant_id: 'synthetic.policy'} : null});
  const create = input(); await service.save(OWNER, create); active = false;
  await assert.rejects(service.read(OWNER), error => error.status === 403);
  await assert.rejects(service.save(OWNER, create), error => error.status === 403); assert.deepEqual(count(db), [1, 1, 1]);
});
test('database enforces sequence and operation binding even for malformed direct insert fixtures', async t => {
  const {service, db} = fixture(t), create = input(), first = (await service.save(OWNER, create)).request;
  const operation = randomUUID(), next = {...first, operation_id: operation, expected_version: 1, version: 2};
  const insert = row => db.db.prepare('INSERT INTO owner_setup_versions VALUES(?,?,?,?,?)').run(row.request_id, row.version, row.operation_id, row.saved_at, JSON.stringify(row));
  assert.throws(() => insert({...next, version: 3, expected_version: 2}), /stale request version/);
  assert.throws(() => insert({...next, owner_ref: OTHER}), /invalid request binding/);
  assert.throws(() => insert({...next, state: 'CONFIRMED'}), /invalid request binding/);
  assert.deepEqual(count(db), [1, 1, 1]);
  assert.throws(() => db.db.prepare('INSERT INTO owner_setup_operations VALUES(?,?,?,?,?,?)').run('synthetic.wrong', OWNER, randomUUID(), JSON.stringify(create), first.request_id, 1), /invalid operation binding/);
});
test('clock rollback cannot change immutable creation time or regress saved time', async t => {
  let now = 1791696000000;
  const {service} = fixture(t, {now: () => now}); const first = (await service.save(OWNER, input())).request;
  now -= 100000; const second = (await service.save(OWNER, input({...syntheticDraft(), priority: 'dinner'}, first))).request;
  assert.equal(first.created_at, second.created_at); assert.equal(first.saved_at, second.saved_at);
});

for (const variant of ['orphan_binding', 'missing_operation', 'malformed_operation', 'older_missing_operation', 'older_malformed_operation', 'older_malformed_record', 'regressed_history_time'])
  test('R1: incomplete/corrupt canonical chain denies all reads, replay and append: ' + variant, async t => {
    const {service, handler, db} = fixture(t);
    const tenant = 'synthetic.owner.' + OWNER, requestId = randomUUID(), createdAt = 1791696000000;
    db.db.prepare('INSERT INTO owner_setup_requests VALUES(?,?,?,?)').run(requestId, tenant, OWNER, createdAt);
    const versions = variant.startsWith('older_') ? 2 : variant === 'regressed_history_time' ? 3 : variant === 'orphan_binding' ? 0 : 1;
    let last, firstCommand;
    for (let version = 1; version <= versions; version++) {
      const operationId = randomUUID();
      const command = {operation_id: operationId, request_id: version === 1 ? null : requestId, expected_version: version - 1, draft: syntheticDraft()};
      if (version === 1) firstCommand = command;
      const record = {schema_version: tools.SCHEMA, request_id: requestId, tenant_id: tenant, owner_ref: OWNER, created_at: createdAt,
        version, saved_at: createdAt + (variant === 'regressed_history_time' && version === 3 ? 50 : (version - 1) * 100),
        operation_id: operationId, expected_version: version - 1, draft: command.draft, state: 'UNCONFIRMED'};
      const storedRecord = variant === 'older_malformed_record' && version === 1 ? {...record, confirmed: true} : record;
      db.db.prepare('INSERT INTO owner_setup_versions VALUES(?,?,?,?,?)').run(requestId, version, operationId, record.saved_at, JSON.stringify(storedRecord));
      if (!(version === 1 && ['missing_operation', 'older_missing_operation'].includes(variant))) {
        const storedCommand = version === 1 && ['malformed_operation', 'older_malformed_operation'].includes(variant) ? {...command, role: 'forged'} : command;
        db.db.prepare('INSERT INTO owner_setup_operations VALUES(?,?,?,?,?,?)').run(tenant, OWNER, operationId, JSON.stringify(storedCommand), requestId, version);
      }
      last = record;
    }
    const before = count(db);
    assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='trigger' AND name LIKE 'owner_setup_%'").get().n, 8);
    assert.equal(db.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    for (const query of ['', '?request_id=' + requestId, '?operation_id=' + (last?.operation_id ?? randomUUID())]) {
      const response = await handler(request(null, query), OWNER);
      assert.equal(response.status, 503, 'corrupt evidence is unavailable, never successful absence/current state');
    }
    if (firstCommand) await assert.rejects(service.save(OWNER, firstCommand));
    const append = await handler(request(input({...syntheticDraft(), priority: 'dinner'}, last ?? null)), OWNER);
    assert.equal(append.status, 503); assert.deepEqual(count(db), before, 'no append may bless corrupt history');
    assert.equal((await service.read(OTHER)).request, null, 'unrelated scope remains unaffected');
  });

test('R1: discontinuous database snapshot cannot be read or used as an append base', async t => {
  const {service, db} = fixture(t); const first = (await service.save(OWNER, input())).request;
  const second = (await service.save(OWNER, input({...syntheticDraft(), priority: 'dinner'}, first))).request;
  const prepare = db.prepare.bind(db), before = count(db);
  // Fault injection removes an older row from the returned read snapshot, without changing SQL state or triggers.
  db.prepare = sql => {
    const prepared = prepare(sql); if (!sql.includes('tally.operation_count')) return prepared;
    const all = prepared.all;
    return {...prepared, async all() { const result = await all.call(this); return {results: result.results.slice(1).map(row => ({...row, operation_count: 1}))}; }};
  };
  await assert.rejects(service.read(OWNER), error => error.code === 'owner_request_unavailable');
  await assert.rejects(service.save(OWNER, input(syntheticDraft(), second)), error => error.code === 'owner_request_unavailable');
  assert.deepEqual(count(db), before);
});
