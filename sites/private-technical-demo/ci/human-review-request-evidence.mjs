import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// Test-harness observation only. No imports of the Worker, runtime, database,
// network client, or retry/readback logic. The caller supplies one fetch function.
const ROUTES = new Set(['/', '/api/sample', '/api/upload', '/api/decision', '/api/review',
  '/api/preview', '/api/human-review', '/api/human-original', '/api/human-preview', '/api/human-decision']);
const BINDING_KEYS = ['tenant_id', 'session_id', 'receipt_id', 'event_id', 'job_id', 'verification_result_id', 'review_id'];
const REASONS = new Set(['Bundled bytes match', 'Retain synthetic composition', 'Changed payload',
  'Synthetic crop not selected', 'Synthetic demo rejection']);
const DECISIONS = new Set(['APPROVE_TECHNICAL', 'RETAIN_FOR_PREPARATION', 'REJECT_FOR_PREPARATION']);
const HASH = /^[a-f0-9]{64}$/;
const SESSION = /^session\.[a-f0-9]{48}$/;
const OPERATION = /^human\.runtime\.[a-z.]+\.[a-f0-9-]{36}$/;
const SAMPLE = /^(?:sample\.(?:one|two)|jpeg8-landscape|png8-alpha|png8-portrait)$/;
const copy = value => JSON.parse(JSON.stringify(value));
const matching = (value, expression) => typeof value === 'string' && expression.test(value) ? value : null;
const errorKind = error => error instanceof assert.AssertionError ? 'assertion' :
  error instanceof SyntaxError ? 'parse' : error instanceof TypeError ? 'type' : 'error';

function safeBinding(value) {
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(BINDING_KEYS.map(key => [key, key === 'tenant_id' ?
    (value[key] === 'synthetic.restaurant' ? value[key] : null) : matching(value[key], key === 'session_id' ? SESSION : HASH)]));
}

function safePayload(body, type) {
  if (typeof body !== 'string' || type !== 'application/json') return null;
  let value;
  try { value = JSON.parse(body); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const output = {};
  for (const key of Object.keys(value).sort()) {
    let safe;
    if (key === 'binding') safe = safeBinding(value[key]);
    else if (key === 'operation_id') safe = matching(value[key], OPERATION);
    else if (key === 'preview_id' || key === 'actor_ref') safe = matching(value[key], HASH);
    else if (['expected_review_version', 'expected_preview_version', 'expected_decision_version', 'expected_verification_attempt'].includes(key))
      safe = Number.isSafeInteger(value[key]) && value[key] >= 0 ? value[key] : null;
    else if (key === 'decision') safe = DECISIONS.has(value[key]) ? value[key] : null;
    else if (key === 'reason') safe = REASONS.has(value[key]) ? value[key] : null;
    else if (key === 'role') safe = value[key] === 'restaurant_owner' ? value[key] : null;
    else if (key === 'publication_approval') safe = value[key] === 'GRANTED' ? value[key] : null;
    else continue;
    output[key] = safe;
  }
  return {value: output, complete: isDeepStrictEqual(value, output)};
}

function intent(path, options) {
  // Never retain raw URLs, arbitrary body text, request headers, or identities.
  const url = new URL(path, 'https://synthetic.invalid');
  const payload = safePayload(options.body, options.type);
  return {
    path: ROUTES.has(url.pathname) ? url.pathname : null,
    method: ['GET', 'POST', 'HEAD'].includes(options.method ?? 'GET') ? options.method ?? 'GET' : null,
    query: {
      sample: matching(url.searchParams.get('sample'), SAMPLE),
      session: matching(url.searchParams.get('session'), SESSION),
      evidence: matching(url.searchParams.get('evidence'), HASH),
    },
    operation_id: matching(options.op, OPERATION) ?? payload?.value.operation_id ?? null,
    payload: payload?.value ?? null,
    payload_capture: payload ? (payload.complete ? 'complete' : 'redacted') : 'not_captured',
  };
}

function safeHeaders(headers) {
  const allowed = {
    'content-type': /^(?:application\/(?:json|octet-stream)|text\/(?:plain|html)|image\/(?:png|jpeg))(?:;\s*charset=utf-8)?$/i,
    'content-length': /^\d{1,12}$/,
    'cache-control': /^(?:(?:private|no-store|no-cache|must-revalidate|max-age=0)(?:,\s*)?)+$/i,
    'retry-after': /^\d{1,8}$/,
    'x-evidence-id': HASH,
    'x-content-type-options': /^nosniff$/i,
    'cross-origin-resource-policy': /^same-origin$/i,
  };
  return Object.fromEntries(Object.entries(allowed).map(([name, rule]) => [name, matching(headers.get(name), rule)]));
}

export function createRequestEvidence({persist, now = () => performance.now()}) {
  assert.equal(typeof persist, 'function', 'a synchronous evidence writer is required');
  const state = {schema_version: 'human-runtime-request-evidence/v1', scope: 'synthetic-only', requests: [], failure: null};
  const failureRequests = new WeakMap();
  let fixture = null;
  const save = () => {
    const result = persist(copy(state));
    assert.ok(!result || typeof result.then !== 'function', 'the evidence writer must be synchronous');
  };
  const phase = (entry, value) => { entry.phase = value; save(); };
  save();
  return {
    snapshot: () => copy(state),
    setFixture(value) { fixture = matching(value, SAMPLE); },
    fail(error) {
      const entry = error && typeof error === 'object' ? failureRequests.get(error) : null;
      state.failure = {
        kind: entry?.failure.kind ?? errorKind(error),
        phase: entry ? entry.failure.phase : errorKind(error) === 'assertion' ? 'assertion_outside_request' : 'outside_request',
        request_sequence: entry?.sequence ?? null,
        // Context only: an outside assertion/SQL failure is not attributed to it.
        last_request_sequence: state.requests.at(-1)?.sequence ?? null,
      };
      save();
    },
    client({origin, fetchImpl, prepareRequest, timings = []}) {
      assert.equal(typeof fetchImpl, 'function', 'fetch must be explicitly supplied');
      assert.equal(typeof prepareRequest, 'function', 'request preparation must be explicitly supplied');
      async function perform(path, options = {}, json = false) {
        const started = now();
        const entry = {
          sequence: state.requests.length + 1, fixture, intent: intent(path, options),
          phase: 'intent_recorded', submission: 'not_attempted',
          commit_outcome: (options.method ?? 'GET') === 'POST' ? 'NOT_SUBMITTED' : 'NOT_APPLICABLE',
          response: {status: null, safe_headers: null, body_bytes: null},
          wall_ms: null, failure: null,
        };
        state.requests.push(entry);
        // A failed durable intent write stops before request preparation or fetch.
        save();
        try {
          phase(entry, 'preparing_request');
          const init = prepareRequest(options);
          entry.submission = 'attempted';
          if (entry.commit_outcome === 'NOT_SUBMITTED') entry.commit_outcome = 'UNKNOWN';
          // Conservative boundary: saved before invoking fetch, not proof of send.
          phase(entry, 'awaiting_response');
          const response = await fetchImpl(origin + path, init);
          entry.response.status = response.status;
          phase(entry, 'response_headers');
          entry.response.safe_headers = safeHeaders(response.headers);
          phase(entry, 'reading_body');
          const bytes = await response.arrayBuffer();
          entry.response.body_bytes = bytes.byteLength;
          entry.wall_ms = Math.round((now() - started) * 100) / 100;
          timings.push({path: entry.intent.path, method: entry.intent.method, status: response.status, wall_ms: entry.wall_ms});
          phase(entry, 'body_received');
          const restored = new Response(bytes, {status: response.status, statusText: response.statusText, headers: response.headers});
          if (!json) { phase(entry, 'response_returned'); return restored; }
          phase(entry, 'checking_status');
          assert.equal(response.status, 200, 'synthetic request returned an unexpected HTTP status');
          phase(entry, 'parsing_json');
          const result = JSON.parse(await restored.text());
          phase(entry, 'json_returned');
          // An HTTP/JSON success is not evidence that a write committed.
          return result;
        } catch (error) {
          entry.failure = {phase: entry.phase, kind: errorKind(error)};
          entry.phase = 'failed';
          entry.wall_ms = Math.round((now() - started) * 100) / 100;
          // Do not retain response text, exception messages/stacks, or causes.
          const safeError = new Error(`Synthetic request ${entry.sequence} failed during ${entry.failure.phase} (${entry.failure.kind})`);
          failureRequests.set(safeError, entry);
          save();
          throw safeError;
        }
      }
      return {call: (path, options) => perform(path, options), json: (path, options) => perform(path, options, true)};
    },
  };
}
