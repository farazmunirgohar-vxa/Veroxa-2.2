import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequestEvidence} from './human-review-request-evidence.mjs';

// Pure recorder tests. Fetch is always an injected function returning synthetic
// Response objects or throwing. Never import or execute human-review-runtime.mjs.
const binding = {
  tenant_id: 'synthetic.restaurant', session_id: 'session.' + 'a'.repeat(48),
  receipt_id: 'b'.repeat(64), event_id: 'c'.repeat(64), job_id: 'd'.repeat(64),
  verification_result_id: 'e'.repeat(64), review_id: 'f'.repeat(64),
};
const input = {
  binding, preview_id: '1'.repeat(64), expected_review_version: 0,
  operation_id: 'human.runtime.retain.12345678-1234-1234-1234-123456789abc',
  decision: 'RETAIN_FOR_PREPARATION', reason: 'Retain synthetic composition',
};
const options = body => ({method: 'POST', type: 'application/json', body: JSON.stringify(body)});
const clone = value => JSON.parse(JSON.stringify(value));
const latest = h => h.saved.at(-1);
const request = h => latest(h).requests.at(-1);
function setup(fetchImpl, prepareRequest = value => value) {
  const saved = [], calls = [], timings = [];
  let tick = 0;
  const evidence = createRequestEvidence({persist: value => saved.push(clone(value)), now: () => tick++});
  const client = evidence.client({origin: 'https://synthetic.invalid', prepareRequest, timings,
    fetchImpl: (...args) => { calls.push(args); return fetchImpl(...args); }});
  return {saved, calls, timings, evidence, ...client};
}
async function fails(h, operation) {
  try { await operation(); assert.fail('synthetic failure required'); }
  catch (error) { h.evidence.fail(error); return error; }
}

test('intent is persisted before request preparation throws; fetch is never called', async () => {
  const h = setup(() => assert.fail('fetch must not run'), () => { throw Error('secret pre-fetch details'); });
  h.evidence.setFixture('jpeg8-landscape');
  await fails(h, () => h.json('/api/human-decision', options(input)));
  assert.equal(h.calls.length, 0);
  assert.deepEqual(h.saved[1].requests[0].intent.payload, input);
  assert.equal(h.saved[1].requests[0].phase, 'intent_recorded');
  assert.equal(request(h).fixture, 'jpeg8-landscape');
  assert.equal(request(h).commit_outcome, 'NOT_SUBMITTED');
  assert.equal(request(h).submission, 'not_attempted');
  assert.deepEqual(request(h).failure, {phase: 'preparing_request', kind: 'error'});
  assert.equal(latest(h).failure.request_sequence, 1);
  assert.doesNotMatch(JSON.stringify(h.saved), /secret pre-fetch details/);
});

test('503 plain text preserves exact intent and safe response headers before status assertion', async () => {
  let h;
  h = setup(() => {
    assert.equal(request(h).phase, 'awaiting_response');
    assert.deepEqual(request(h).intent.payload, input);
    return new Response('synthetic unavailable; PRIVATE BODY', {status: 503, headers: {
      'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '3',
      'Authorization': 'Bearer RESPONSE_SECRET', 'Set-Cookie': 'session=COOKIE_SECRET',
    }});
  });
  const error = await fails(h, () => h.json('/api/human-decision', options(input)));
  const result = request(h);
  assert.equal(h.calls.length, 1);
  assert.equal(result.intent.operation_id, input.operation_id);
  assert.equal(result.intent.payload_capture, 'complete');
  assert.equal(result.response.status, 503);
  assert.equal(result.response.safe_headers['content-type'], 'text/plain; charset=utf-8');
  assert.equal(result.response.safe_headers['retry-after'], '3');
  assert.equal(result.response.body_bytes, 35);
  assert.equal(result.failure.phase, 'checking_status');
  assert.equal(result.commit_outcome, 'UNKNOWN');
  assert.ok(h.saved.some(s => s.requests[0]?.phase === 'response_headers' && s.requests[0].response.status === 503));
  assert.doesNotMatch(JSON.stringify(h.saved) + error.message, /PRIVATE BODY|RESPONSE_SECRET|COOKIE_SECRET|Set-Cookie|Authorization/i);
});

test('successful JSON response followed by an external assertion failure preserves both phases', async () => {
  const h = setup(() => Response.json({idempotent: false, decision: {version: 1}}));
  await fails(h, async () => {
    const result = await h.json('/api/human-decision', options(input));
    assert.equal(result.decision.version, 2, 'synthetic downstream assertion');
  });
  assert.equal(h.calls.length, 1);
  assert.equal(request(h).response.status, 200);
  assert.equal(request(h).phase, 'json_returned');
  assert.equal(request(h).failure, null);
  assert.equal(request(h).commit_outcome, 'UNKNOWN');
  assert.deepEqual(latest(h).failure, {kind: 'assertion', phase: 'assertion_outside_request', request_sequence: null, last_request_sequence: 1});
});

test('lost acknowledgement remains unknown even when mock server says it committed; no retry/readback', async () => {
  let syntheticCommitted = false;
  const h = setup(() => { syntheticCommitted = true; throw Error('lost acknowledgement AUTH_SECRET'); });
  await fails(h, () => h.json('/api/human-decision', options(input)));
  assert.equal(syntheticCommitted, true);
  assert.equal(h.calls.length, 1);
  assert.equal(request(h).submission, 'attempted');
  assert.equal(request(h).commit_outcome, 'UNKNOWN');
  assert.equal(request(h).failure.phase, 'awaiting_response');
  assert.deepEqual(request(h).response, {status: null, safe_headers: null, body_bytes: null});
  assert.deepEqual(request(h).intent.payload, input);
  assert.doesNotMatch(JSON.stringify(h.saved), /AUTH_SECRET|lost acknowledgement/);
});

test('body-read failure keeps status and headers already persisted', async () => {
  const h = setup(() => ({status: 200, headers: new Headers({'content-type': 'application/json'}),
    arrayBuffer() { throw Error('body stream failed SECRET'); }}));
  await fails(h, () => h.json('/api/human-decision', options(input)));
  assert.equal(request(h).failure.phase, 'reading_body');
  assert.equal(request(h).response.status, 200);
  assert.equal(request(h).response.safe_headers['content-type'], 'application/json');
  assert.equal(request(h).response.body_bytes, null);
  assert.equal(request(h).commit_outcome, 'UNKNOWN');
  assert.equal(h.calls.length, 1);
});


test('response status survives a header inspection failure', async () => {
  const h = setup(() => ({status: 503, headers: {get() { throw Error('synthetic header failure SECRET'); }},
    arrayBuffer() { assert.fail('body must not be read'); }}));
  await fails(h, () => h.json('/api/human-decision', options(input)));
  assert.equal(h.calls.length, 1);
  assert.equal(request(h).response.status, 503);
  assert.equal(request(h).response.safe_headers, null);
  assert.deepEqual(request(h).failure, {phase: 'response_headers', kind: 'error'});
  assert.equal(request(h).commit_outcome, 'UNKNOWN');
});

test('JSON parse failure retains transport observations without raw response content', async () => {
  const h = setup(() => new Response('PRIVATE invalid JSON', {headers: {'content-type': 'application/json'}}));
  const error = await fails(h, () => h.json('/api/human-decision', options(input)));
  assert.deepEqual(request(h).failure, {phase: 'parsing_json', kind: 'parse'});
  assert.equal(request(h).response.status, 200);
  assert.equal(request(h).response.body_bytes, 20);
  assert.equal(request(h).commit_outcome, 'UNKNOWN');
  assert.doesNotMatch(JSON.stringify(h.saved) + error.message, /PRIVATE invalid JSON/);
});

test('normal flow returns unchanged response/JSON and stable artifact shape without success inference', async () => {
  async function run() {
    const h = setup((url, init) => init.method === 'POST' ? Response.json({idempotent: false, decision: {version: 1}}) :
      new Response(new Uint8Array([1, 2, 3]), {headers: {'content-type': 'image/png', 'x-evidence-id': '1'.repeat(64)}}));
    const sent = options(input);
    const result = await h.json('/api/human-decision', sent);
    assert.deepEqual(result, {idempotent: false, decision: {version: 1}});
    assert.deepEqual(h.calls[0], ['https://synthetic.invalid/api/human-decision', sent]);
    const response = await h.call('/api/human-original?session=' + binding.session_id + '&evidence=' + '1'.repeat(64), {method: 'GET'});
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([1, 2, 3]));
    assert.equal(response.headers.get('x-evidence-id'), '1'.repeat(64));
    assert.equal(latest(h).failure, null);
    assert.equal(latest(h).requests[0].commit_outcome, 'UNKNOWN');
    assert.equal(latest(h).requests[1].commit_outcome, 'NOT_APPLICABLE');
    assert.equal(request(h).phase, 'response_returned');
    assert.deepEqual(request(h).intent.query, {sample: null, session: binding.session_id, evidence: '1'.repeat(64)});
    assert.equal(h.timings.length, 2);
    return latest(h);
  }
  const first = await run(), second = await run();
  assert.deepEqual(first, second);
  assert.deepEqual(Object.keys(first), ['schema_version', 'scope', 'requests', 'failure']);
  assert.deepEqual(Object.keys(first.requests[0]), ['sequence', 'fixture', 'intent', 'phase', 'submission', 'commit_outcome', 'response', 'wall_ms', 'failure']);
});

test('credentials, unknown payload keys/values and unsafe headers are never retained', async () => {
  const h = setup(() => new Response('ok', {headers: {
    'Authorization': 'Bearer RESPONSE_SECRET', 'Set-Cookie': 'session=COOKIE_SECRET',
    'Content-Type': 'text/plain; TOKEN_SECRET', 'Location': 'https://x.invalid/?token=REDIRECT_SECRET',
    'Cache-Control': 'private, no-store', 'X-Evidence-Id': '1'.repeat(64),
  }}));
  await h.call('/api/human-decision?token=QUERY_SECRET', {
    ...options({...input, password: 'PAYLOAD_SECRET', reason: 'REASON_SECRET', binding: {...binding, credential: 'BINDING_SECRET'}}),
    owner: 'OWNER_SECRET', headers: {'Authorization': 'Bearer REQUEST_SECRET', 'oai-authenticated-user-id': 'IDENTITY_SECRET'},
  });
  assert.equal(request(h).intent.payload_capture, 'redacted');
  assert.equal(request(h).intent.payload.reason, null);
  assert.deepEqual(request(h).intent.payload.binding, binding);
  assert.equal(request(h).response.safe_headers['content-type'], null);
  assert.equal(request(h).response.safe_headers['cache-control'], 'private, no-store');
  assert.doesNotMatch(JSON.stringify(h.saved), /SECRET|password|credential|Authorization|Set-Cookie|authenticated-user/i);
});

test('upload operation and all fixed request variants retain their known synthetic intent', async () => {
  const h = setup(() => Response.json({ok: true}));
  const variants = [input, {...input, reason: 'Changed payload'}, {...input, role: 'restaurant_owner'},
    {...input, actor_ref: 'a'.repeat(64)}, {...input, publication_approval: 'GRANTED'},
    {...input, expected_review_version: 1, operation_id: input.operation_id.replace('retain', 'reject'), decision: 'REJECT_FOR_PREPARATION', reason: 'Synthetic crop not selected'},
    {binding, operation_id: input.operation_id.replace('retain', 'preview'), expected_preview_version: 0},
    {binding, operation_id: input.operation_id.replace('retain', 'legacydecision'), expected_decision_version: 0, expected_verification_attempt: 1, decision: 'APPROVE_TECHNICAL', reason: 'Bundled bytes match'}];
  for (const payload of variants) {
    await h.json('/api/human-decision', options(payload));
    assert.deepEqual(request(h).intent.payload, payload);
    assert.equal(request(h).intent.payload_capture, 'complete');
  }
  const op = input.operation_id.replace('retain', 'upload');
  await h.json('/api/upload?sample=png8-alpha', {method: 'POST', op, type: 'application/octet-stream', body: new Uint8Array([1, 2, 3])});
  assert.equal(request(h).intent.operation_id, op);
  assert.equal(request(h).intent.query.sample, 'png8-alpha');
  assert.equal(request(h).intent.payload, null);
});

test('failed initial intent persistence prevents even request preparation', async () => {
  let saves = 0, prepared = 0, calls = 0;
  const evidence = createRequestEvidence({persist() { if (++saves === 2) throw Error('synthetic write failure'); }});
  const client = evidence.client({origin: 'https://synthetic.invalid',
    prepareRequest() { prepared++; }, fetchImpl() { calls++; }});
  await assert.rejects(client.json('/api/human-decision', options(input)), /synthetic write failure/);
  assert.equal(prepared, 0);
  assert.equal(calls, 0);
});

test('snapshots are detached; concurrent synthetic requests retain distinct sequence and operation IDs', async () => {
  const pending = [];
  const h = setup(() => new Promise(resolve => pending.push(resolve)));
  const first = h.json('/api/human-decision', options(input));
  const other = {...input, operation_id: input.operation_id.replace('retain', 'race.b')};
  const second = h.json('/api/human-decision', options(other));
  assert.deepEqual(latest(h).requests.map(r => r.sequence), [1, 2]);
  const detached = h.evidence.snapshot();
  detached.requests[0].intent.payload.binding.session_id = 'changed';
  pending[1](Response.json({id: 2})); pending[0](Response.json({id: 1}));
  assert.deepEqual(await Promise.all([first, second]), [{id: 1}, {id: 2}]);
  assert.equal(latest(h).requests[0].intent.payload.binding.session_id, binding.session_id);
  assert.deepEqual(latest(h).requests.map(r => r.intent.operation_id), [input.operation_id, other.operation_id]);
});

test('runtime harness integrates incremental evidence and does not remove existing source assertions', () => {
  const source = readFileSync(new URL('./human-review-runtime.mjs', import.meta.url), 'utf8');
  assert.match(source, /requestEvidence\.client\(\{origin,fetchImpl:fetch,timings/);
  assert.match(source, /writeFileSync\(path\+'\.tmp',[\s\S]*?renameSync\(path\+'\.tmp',path\)/);
  assert.match(source, /requestEvidence\.fail\(error\)/);
  assert.equal(source.match(/request_evidence:requestEvidence\.snapshot\(\)/g)?.length, 2);
  assert.match(source, /const retained=await postJson\('\/api\/human-decision',input\);assert\.equal\(retained\.idempotent,false\)/);
  assert.match(source, /const replay=await postJson\('\/api\/human-decision',input\);assert\.equal\(replay\.idempotent,true\)/);
});
