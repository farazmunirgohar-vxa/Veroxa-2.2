import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BODY_READ_MS, MAX_EMPTY_CHUNKS, IncomingBodyError, createIncomingBodyReader} from '../worker/incoming-body.mjs';
import {createOwnerRequestHandler} from '../worker/owner-request-handler.mjs';
import demo from '../worker/index.js';

const bytes = text => new TextEncoder().encode(text);
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return {promise, resolve, reject}; }
function clock() {
  let time = 0, serial = 0; const timers = new Map();
  return {now: () => time,
    setTimer(callback, milliseconds) { const id = ++serial; timers.set(id, {at: time + milliseconds, callback}); return id; },
    clearTimer(id) { timers.delete(id); },
    advance(milliseconds, fire = true) {
      time += milliseconds;
      if (fire) for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.callback(); }
    },
    get timerCount() { return timers.size; },
  };
}
function streamFixture({parts = [], read, acquireError, releaseError} = {}) {
  const acquired = deferred(); let index = 0, pending = false;
  const counts = {readers: 0, reads: 0, releases: 0, cancellations: 0, clones: 0, tees: 0};
  const reader = {
    read() {
      assert.equal(pending, false, 'only one outstanding read'); counts.reads++; pending = true;
      let value;
      try { value = read ? read(counts.reads) : index < parts.length ? {done: false, value: parts[index++]} : {done: true}; }
      catch (error) { pending = false; throw error; }
      return Promise.resolve(value).then(part => { pending = false; return part; }, error => { pending = false; throw error; });
    },
    releaseLock() { counts.releases++; assert.equal(pending, false, 'workerd forbids release with outstanding read'); if (releaseError) throw releaseError; },
    cancel() { counts.cancellations++; throw Error('application cancellation forbidden'); },
  };
  const stream = {
    getReader() { counts.readers++; if (acquireError) throw acquireError; acquired.resolve(); return reader; },
    cancel: reader.cancel,
    clone() { counts.clones++; throw Error('clone forbidden'); },
    tee() { counts.tees++; throw Error('tee forbidden'); },
  };
  return {stream, counts, acquired: acquired.promise};
}
function forbiddenDisposal(fixture) {
  assert.equal(fixture.counts.cancellations, 0); assert.equal(fixture.counts.clones, 0); assert.equal(fixture.counts.tees, 0);
  assert.ok(fixture.counts.readers <= 1); assert.ok(fixture.counts.releases <= 1);
}
async function failure(promise, reason) {
  const error = await promise.then(() => assert.fail('expected body failure'), error => error);
  assert.ok(error instanceof IncomingBodyError); assert.equal(error.reason, reason);
  assert.ok(Object.isFrozen(error.cleanup)); assert.equal(error.cleanup.unreadBody, 'runtime_owned_unconfirmed');
  return error;
}

test('policy constants and invalid construction/caps are fixed', async () => {
  assert.equal(BODY_READ_MS, 5000); assert.equal(MAX_EMPTY_CHUNKS, 1024);
  assert.throws(() => createIncomingBodyReader({now: 0}), TypeError);
  const c = clock(), read = createIncomingBodyReader(c), f = streamFixture();
  for (const cap of [undefined, 0, -1, 1.5, NaN, Infinity, 200001]) await failure(read(f.stream, cap), 'invalid_cap');
  assert.equal(f.counts.readers, 0); assert.equal(c.timerCount, 0);
});
test('null and EOF preserve empty-byte conventions without leftover timers', async () => {
  const c = clock(), read = createIncomingBodyReader(c), f = streamFixture();
  assert.deepEqual(await read(null, 4), new Uint8Array());
  assert.deepEqual(await read(f.stream, 4), new Uint8Array());
  assert.equal(f.counts.releases, 1); assert.equal(c.timerCount, 0); forbiddenDisposal(f);
});
for (const cap of [4096, 20000, 200000]) test('exact cap and overflow remain bounded: ' + cap, async () => {
  const c = clock(), read = createIncomingBodyReader(c);
  const exact = streamFixture({parts: [new Uint8Array(cap)]}); assert.equal((await read(exact.stream, cap)).length, cap);
  const single = streamFixture({parts: [new Uint8Array(cap + 1)]}); await failure(read(single.stream, cap), 'max_bytes');
  const split = streamFixture({parts: [new Uint8Array(cap), new Uint8Array(1)]}); await failure(read(split.stream, cap), 'max_bytes');
  for (const f of [exact, single, split]) { assert.equal(f.counts.releases, 1); forbiddenDisposal(f); }
  assert.equal(single.counts.reads, 1); assert.equal(split.counts.reads, 2); assert.equal(c.timerCount, 0);
});
test('typed-view offset and producer mutation cannot rewrite retained bytes', async () => {
  const c = clock(), value = new Uint8Array([9, 1, 2, 9]);
  const f = streamFixture({read: n => {
    if (n === 1) return {done: false, value: value.subarray(1, 3)};
    value.fill(8); return {done: true};
  }});
  assert.deepEqual(await createIncomingBodyReader(c)(f.stream, 4), new Uint8Array([1, 2])); forbiddenDisposal(f);
});
for (const part of [{done: false, value: 'abc'}, {done: false, value: new Uint16Array(1)}, {done: 'yes'}, null])
  test('invalid stream part rejects without decoding: ' + JSON.stringify(part), async () => {
    const c = clock(), f = streamFixture({read: () => part});
    await failure(createIncomingBodyReader(c)(f.stream, 4), 'invalid_chunk');
    assert.equal(f.counts.reads, 1); assert.equal(f.counts.releases, 1); assert.equal(c.timerCount, 0); forbiddenDisposal(f);
  });
test('1024 empty chunks are ignored; the 1025th ends an otherwise infinite stream', async () => {
  const c = clock(), read = createIncomingBodyReader(c);
  const allowed = streamFixture({parts: [...Array.from({length: MAX_EMPTY_CHUNKS}, () => new Uint8Array()), bytes('x')]});
  assert.deepEqual(await read(allowed.stream, 1), bytes('x'));
  const endless = streamFixture({read: () => ({done: false, value: new Uint8Array()})});
  await failure(read(endless.stream, 1), 'empty_chunk_limit');
  assert.equal(endless.counts.reads, MAX_EMPTY_CHUNKS + 1); assert.equal(c.timerCount, 0); forbiddenDisposal(endless);
});
test('empty chunk allowance is cumulative across nonempty chunks', async () => {
  const c = clock(), f = streamFixture({read: n => ({done: false, value: n % 2 ? new Uint8Array() : bytes('x')})});
  await failure(createIncomingBodyReader(c)(f.stream, 2000), 'empty_chunk_limit');
  assert.equal(f.counts.reads, MAX_EMPTY_CHUNKS * 2 + 1); forbiddenDisposal(f);
});
test('one-byte fragmentation succeeds with one deadline and bounded current-read ownership', async () => {
  const c = clock(), f = streamFixture({parts: Array.from({length: 4096}, () => bytes('x'))});
  assert.equal((await createIncomingBodyReader(c)(f.stream, 4096)).length, 4096);
  assert.equal(f.counts.reads, 4097); assert.equal(c.timerCount, 0); forbiddenDisposal(f);
});
for (const late of ['never', 'fulfill', 'reject']) test('stalled read timeout fences late ' + late, async () => {
  const c = clock(), waiting = deferred(), f = streamFixture({read: () => waiting.promise});
  const result = createIncomingBodyReader(c)(f.stream, 4); await tick();
  c.advance(4999); await tick(); assert.equal(f.counts.releases, 0); assert.equal(c.timerCount, 1);
  c.advance(1); const error = await failure(result, 'deadline');
  assert.deepEqual(error.cleanup, {pendingRead: true, releaseAttempted: false, readerReleased: false, unreadBody: 'runtime_owned_unconfirmed'});
  const snapshot = JSON.stringify(error.cleanup);
  assert.equal(c.timerCount, 0); assert.equal(f.counts.reads, 1);
  if (late === 'fulfill') waiting.resolve({done: false, value: bytes('late')});
  if (late === 'reject') waiting.reject(Error('late failure'));
  await tick(); assert.equal(f.counts.releases, late === 'never' ? 0 : 1);
  assert.equal(f.counts.reads, 1); assert.equal(JSON.stringify(error.cleanup), snapshot); forbiddenDisposal(f);
});
test('trickle chunks never reset the deadline; pending later read is fenced', async () => {
  const c = clock(), waits = [deferred(), deferred(), deferred()], f = streamFixture({read: n => waits[n - 1].promise});
  const result = createIncomingBodyReader(c)(f.stream, 4); await tick();
  c.advance(2000); waits[0].resolve({done: false, value: bytes('a')}); await tick();
  c.advance(2000); waits[1].resolve({done: false, value: bytes('b')}); await tick();
  assert.equal(f.counts.reads, 3); c.advance(1000); await failure(result, 'deadline');
  waits[2].resolve({done: true}); await tick(); assert.equal(f.counts.reads, 3); assert.equal(f.counts.releases, 1); forbiddenDisposal(f);
});
for (const at of [4999, 5000, 5001]) test('EOF boundary uses absolute time even before the timer callback: ' + at, async () => {
  const c = clock(), waiting = deferred(), f = streamFixture({read: () => waiting.promise});
  const result = createIncomingBodyReader(c)(f.stream, 4); await tick();
  c.advance(at, false); waiting.resolve({done: true});
  if (at < BODY_READ_MS) assert.deepEqual(await result, new Uint8Array()); else await failure(result, 'deadline');
  assert.equal(f.counts.releases, 1); assert.equal(c.timerCount, 0); forbiddenDisposal(f);
});
for (const stage of ['acquire', 'read_throw', 'read_reject', 'release']) test('reader exception has honest cleanup: ' + stage, async () => {
  const c = clock(), f = streamFixture({acquireError: stage === 'acquire' ? Error('locked') : null,
    releaseError: stage === 'release' ? Error('release failed') : null,
    read: stage === 'read_throw' ? () => { throw Error('read failed'); } : stage === 'read_reject' ? () => Promise.reject(Error('read failed')) : undefined});
  const expected = stage === 'acquire' ? 'reader_unavailable' : stage === 'release' ? 'release_failed' : 'read_failed';
  const error = await failure(createIncomingBodyReader(c)(f.stream, 4), expected);
  assert.equal(error.cleanup.pendingRead, false);
  assert.equal(error.cleanup.readerReleased, stage !== 'acquire' && stage !== 'release');
  assert.equal(c.timerCount, 0); forbiddenDisposal(f);
});
test('late failed release is caught once without changing the returned failure snapshot', async () => {
  const c = clock(), waiting = deferred(), f = streamFixture({read: () => waiting.promise, releaseError: Error('closing context')});
  const result = createIncomingBodyReader(c)(f.stream, 4); await tick(); c.advance(5000);
  const error = await failure(result, 'deadline'); waiting.reject(Error('teardown')); await tick();
  assert.equal(f.counts.releases, 1); assert.equal(error.cleanup.readerReleased, false); assert.equal(error.cleanup.releaseAttempted, false); forbiddenDisposal(f);
});
test('failed and independent concurrent calls share no reader, deadline or terminal state', async () => {
  const c = clock(), read = createIncomingBodyReader(c), waiting = deferred();
  const stalled = streamFixture({read: () => waiting.promise}), normal = streamFixture({parts: [bytes('ok')]});
  const first = read(stalled.stream, 4); assert.deepEqual(await read(normal.stream, 4), bytes('ok'));
  c.advance(5000); await failure(first, 'deadline');
  const later = streamFixture({parts: [bytes('new')]}); assert.deepEqual(await read(later.stream, 4), bytes('new'));
  assert.equal(c.timerCount, 0); for (const f of [stalled, normal, later]) forbiddenDisposal(f);
});

const OWNER = 'a'.repeat(64);
function request(path, body, {method = 'POST', headers = {}, auth = true} = {}) {
  return {url: 'https://synthetic.invalid' + path, method, body,
    headers: new Headers({'Origin': 'https://synthetic.invalid', 'X-Demo-Intent': 'synthetic-demo', 'Content-Type': 'application/json',
      ...(auth ? {'oai-authenticated-user-id': 'synthetic-owner'} : {}), ...headers})};
}
function serviceFixture() {
  const calls = {save: 0, read: 0};
  return {calls, handler: createOwnerRequestHandler({async save(owner, input) { assert.equal(owner, OWNER); calls.save++; return {input}; }, async read() { calls.read++; return {request: null}; }})};
}
const noBindings = () => { let accesses = 0; return {env: new Proxy({}, {get() { accesses++; throw Error('binding forbidden'); }}), count: () => accesses}; };
async function assertResponse(response, status, code) {
  assert.equal(response.status, status); assert.equal((await response.json()).error, code);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
}
test('Owner early path/method/Origin/intent/fetch-site/query/type refusals never acquire a reader', async () => {
  const cases = [
    ['/other', {}, 404, 'not_found'], ['/api/owner-setup', {method: 'PUT'}, 404, 'not_found'],
    ...[{'Origin': 'https://foreign.invalid'}, {'X-Demo-Intent': ''}, {'Sec-Fetch-Site': 'cross-site'}].map(headers => ['/api/owner-setup', {headers}, 403, 'same_origin_required']),
    ['/api/owner-setup?x=y', {}, 400, 'malformed_request'], ['/api/owner-setup', {headers: {'Content-Type': 'text/plain'}}, 400, 'malformed_request'],
    ['/api/owner-setup?x=y', {method: 'GET'}, 400, 'malformed_request'],
  ];
  for (const [path, options, status, code] of cases) {
    const f = streamFixture({acquireError: Error('must not acquire')}), {handler, calls} = serviceFixture();
    await assertResponse(await handler(request(path, f.stream, options), OWNER), status, code);
    assert.deepEqual(calls, {save: 0, read: 0}); assert.equal(f.counts.readers, 0); forbiddenDisposal(f);
  }
});
test('Worker early identity/Origin/metadata/query/type/path refusals never acquire a reader or storage', async () => {
  const cases = [
    ['/api/upload?sample=sample.one', {auth: false}, 401, 'sign_in_required'],
    ['/api/upload?a=1&b=2', {auth: false}, 400, 'malformed_request'],
    ...[{'Origin': 'https://foreign.invalid'}, {'X-Demo-Intent': ''}, {'Sec-Fetch-Site': 'cross-site'}].map(headers => ['/api/upload?sample=sample.one', {headers}, 403, 'same_origin_required']),
    ['/api/upload?sample=sample.one', {}, 400, 'malformed_request'], ['/api/preview?x=y', {}, 400, 'malformed_request'],
    ['/api/decision', {headers: {'Content-Type': 'text/plain'}}, 400, 'malformed_request'], ['/missing', {}, 404, 'not_found'],
    ['/api/decision', {method: 'PUT'}, 404, 'not_found'],
  ];
  for (const [path, options, status, code] of cases) {
    const f = streamFixture({acquireError: Error('must not acquire')}), bindings = noBindings();
    await assertResponse(await demo.fetch(request(path, f.stream, options), bindings.env), status, code);
    assert.equal(bindings.count(), 0); assert.equal(f.counts.readers, 0); forbiddenDisposal(f);
  }
});
test('Owner 20000-byte body, overflow, null, invalid UTF-8 and JSON retain their contracts', async () => {
  const {handler, calls} = serviceFixture();
  const exact = streamFixture({parts: [bytes('{}' + ' '.repeat(19998))]});
  assert.equal((await handler(request('/api/owner-setup', exact.stream), OWNER)).status, 200); assert.equal(calls.save, 1);
  for (const body of [null, streamFixture({parts: [new Uint8Array(20001)]}).stream,
    streamFixture({parts: [new Uint8Array([255])]}).stream, streamFixture({parts: [bytes('{')]}).stream])
    await assertResponse(await handler(request('/api/owner-setup', body), OWNER), 400, 'malformed_request');
  assert.equal(calls.save, 1); assert.equal(calls.read, 0); forbiddenDisposal(exact);
});
for (const [path, cap, headers, code, status] of [
  ['/api/upload?sample=sample.one', 200000, {'Content-Type': 'application/octet-stream'}, 'limit_exceeded', 413],
  ['/api/preview', 4096, {}, 'malformed_request', 400], ['/api/decision', 4096, {}, 'malformed_request', 400],
]) test('incoming route cap and no-write failure: ' + path, async () => {
  const bindings = noBindings(), f = streamFixture({parts: [new Uint8Array(cap), new Uint8Array(1)]});
  await assertResponse(await demo.fetch(request(path, f.stream, {headers}), bindings.env), status, code);
  assert.equal(bindings.count(), 0); assert.equal(f.counts.reads, 2); forbiddenDisposal(f);
});
for (const route of ['owner', 'upload', 'preview', 'decision']) test('deadline and late valid JSON never invoke services/storage: ' + route, async t => {
  const c = clock(), waiting = deferred(), f = streamFixture({read: () => waiting.promise});
  t.mock.method(globalThis, 'setTimeout', c.setTimer); t.mock.method(globalThis, 'clearTimeout', c.clearTimer); t.mock.method(performance, 'now', c.now);
  const {handler, calls} = serviceFixture(), bindings = noBindings();
  const path = route === 'owner' ? '/api/owner-setup' : route === 'upload' ? '/api/upload?sample=sample.one' : '/api/' + route;
  const req = request(path, f.stream, {headers: route === 'upload' ? {'Content-Type': 'application/octet-stream'} : {}});
  const response = route === 'owner' ? handler(req, OWNER) : demo.fetch(req, bindings.env);
  await f.acquired; await tick(); c.advance(5000);
  const status = ['preview', 'decision'].includes(route) ? 400 : 503;
  const code = route === 'owner' ? 'owner_request_outcome_unknown' : route === 'upload' ? 'temporarily_unavailable' : 'malformed_request';
  await assertResponse(await response, status, code);
  waiting.resolve({done: false, value: bytes('{}')}); await tick();
  assert.deepEqual(calls, {save: 0, read: 0}); assert.equal(bindings.count(), 0); assert.equal(f.counts.reads, 1);
  assert.equal(f.counts.releases, 1); assert.equal(c.timerCount, 0); forbiddenDisposal(f);
});
for (const route of ['owner', 'upload', 'preview', 'decision']) test('read failure retains route-local errors without storage: ' + route, async () => {
  const f = streamFixture({read: () => Promise.reject(Error('incoming read failed'))}), {handler, calls} = serviceFixture(), bindings = noBindings();
  const path = route === 'owner' ? '/api/owner-setup' : route === 'upload' ? '/api/upload?sample=sample.one' : '/api/' + route;
  const req = request(path, f.stream, {headers: route === 'upload' ? {'Content-Type': 'application/octet-stream'} : {}});
  const response = route === 'owner' ? await handler(req, OWNER) : await demo.fetch(req, bindings.env);
  await assertResponse(response, ['preview', 'decision'].includes(route) ? 400 : 503,
    route === 'owner' ? 'owner_request_outcome_unknown' : route === 'upload' ? 'temporarily_unavailable' : 'malformed_request');
  assert.deepEqual(calls, {save: 0, read: 0}); assert.equal(bindings.count(), 0); forbiddenDisposal(f);
});
test('default Owner remains denied before database access after a complete valid JSON body', async () => {
  const bindings = noBindings(), f = streamFixture({parts: [bytes('{}')]});
  await assertResponse(await demo.fetch(request('/api/owner-setup', f.stream), bindings.env), 403, 'owner_request_denied');
  assert.equal(bindings.count(), 0); forbiddenDisposal(f);
});
test('source boundaries keep incoming reads distinct from unchanged R2 readers', () => {
  const source = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
  const preview = readFileSync(new URL('../worker/hosted-preview.mjs', import.meta.url), 'utf8');
  assert.equal((source.match(/readIncomingBytes\(request\.body/g) || []).length, 3);
  assert.equal((source.match(/boundedBytes\(request\.body/g) || []).length, 0);
  assert.match(source, /const bytes=await boundedBytes\(object\.body\)/);
  assert.match(preview, /await boundedBytes\(source\.body\)/);
  assert.match(source, /await reader\.cancel\(\); fail\('limit_exceeded',413\)/);
  assert.doesNotMatch(readFileSync(new URL('../worker/incoming-body.mjs', import.meta.url), 'utf8'), /\.cancel\(|\.tee\(|\.clone\(|waitUntil/);
});
