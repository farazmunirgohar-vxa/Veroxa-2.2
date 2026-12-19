// HELD in the source/check/freeze phase. This finite client never starts a server,
// applies migrations, retries a failed request, or authorizes its own execution.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {appendFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {hashBytes} from '../worker/index.js';
import {LOCAL_IDENTITY, LOCAL_TENANT, LOCAL_ORIGIN} from './owner-local-fixture-constants.mjs';

const tools = createOwnerRequestTools(draftTools);
export const PROOF_LIMITS = Object.freeze({first: 7, after_restart: 4, request_ms: 10000, phase_ms: 120000});
export function fixtureDraft(priority = 'lunch') {
  return {schema_version: draftTools.SCHEMA, restaurant_label: '  Synthetic local cafe  ', priority,
    facts: [{category: 'hours', wording: '  Fictional hours proposal only.  ', valid_from: '2026-10-11',
      valid_to: '2026-10-12', source_note: '  Synthetic unverified source note.  ', status: 'UNCONFIRMED'}]};
}
export async function runOwnerProofPhase(phase, {call, previous} = {}) {
  assert.ok(['first', 'after_restart'].includes(phase), 'Unknown proof phase.');
  assert.equal(typeof call, 'function', 'An explicitly supplied transport is required.');
  const owner = await hashBytes(LOCAL_IDENTITY), deadline = Date.now() + PROOF_LIMITS.phase_ms;
  let requests = 0;
  async function request(route, command) {
    assert.ok(Date.now() < deadline, 'Phase deadline exhausted.');
    assert.ok(++requests <= PROOF_LIMITS[phase], 'Request limit exceeded.');
    const result = await call(route, command);
    assert.equal(result.status, 200, 'Unexpected HTTP status; stop without retry.');
    assert.equal(result.headers['cache-control'], 'private, no-store');
    if (route === '/onboarding') {
      assert.match(result.headers['content-security-policy'], /connect-src 'self';/);
      assert.match(result.headers['content-security-policy'], /default-src 'none';/);
      const nonce = result.body.match(/<script nonce="([a-zA-Z0-9-]+)">/)?.[1];
      assert.ok(nonce); assert.ok(result.headers['content-security-policy'].includes("script-src 'nonce-" + nonce + "'"));
      assert.match(result.body, /id="loadRequest">/);
      assert.match(result.body, /id="saveRequest" disabled/);
      assert.match(result.body, /UNCONFIRMED/);
      return null;
    }
    const value = tools.envelope(JSON.parse(result.body), owner);
    for (const record of [value.request, value.operation]) if (record) assert.equal(record.tenant_id, LOCAL_TENANT);
    return value;
  }
  if (phase === 'first') {
    await request('/onboarding');
    const empty = await request('/api/owner-setup');
    assert.equal(empty.request, null); assert.equal(empty.operation, null);
    const operationA = tools.command({operation_id: randomUUID(), request_id: null, expected_version: 0, draft: fixtureDraft()});
    const created = await request('/api/owner-setup', operationA);
    assert.ok(tools.matches(created.operation, operationA)); assert.deepEqual(created.request, created.operation);
    const readA = await request('/api/owner-setup?operation_id=' + operationA.operation_id);
    assert.deepEqual(readA, created);
    const replayA = await request('/api/owner-setup', operationA);
    assert.deepEqual(replayA, created);
    const operationB = tools.command({operation_id: randomUUID(), request_id: created.request.request_id,
      expected_version: 1, draft: fixtureDraft('dinner')});
    const edited = await request('/api/owner-setup', operationB);
    assert.ok(tools.matches(edited.operation, operationB)); assert.deepEqual(edited.request, edited.operation);
    assert.ok(tools.sameBinding(created.request, edited.request));
    const readB = await request('/api/owner-setup?request_id=' + edited.request.request_id);
    assert.deepEqual(readB.request, edited.request); assert.equal(readB.operation, null);
    return {schema: 'veroxa.owner-local-proof/v1', phase, requests, operationA, operationB,
      recordA: created.request, recordB: edited.request};
  }
  assert.equal(previous?.schema, 'veroxa.owner-local-proof/v1');
  assert.equal(previous.phase, 'first'); assert.equal(previous.requests, 7);
  const recordA = tools.record(previous.recordA, owner), recordB = tools.record(previous.recordB, owner);
  assert.equal(recordA.version, 1); assert.equal(recordB.version, 2); assert.ok(tools.sameBinding(recordA, recordB));
  assert.ok(tools.matches(recordA, previous.operationA)); assert.ok(tools.matches(recordB, previous.operationB));
  await request('/onboarding');
  const current = await request('/api/owner-setup');
  assert.deepEqual(current.request, recordB); assert.equal(current.operation, null);
  const readA = await request('/api/owner-setup?operation_id=' + previous.operationA.operation_id);
  assert.deepEqual(readA.request, recordB); assert.deepEqual(readA.operation, recordA);
  const readB = await request('/api/owner-setup?operation_id=' + previous.operationB.operation_id);
  assert.deepEqual(readB.request, recordB); assert.deepEqual(readB.operation, recordB);
  return {schema: previous.schema, phase, requests, total_requests: previous.requests + requests,
    request_id: recordB.request_id, version: 2, request_sequence: 'passed',
    server_teardown: 'requires separate verified teardown', database_audit: 'requires separate read-only audit',
    scope: 'Worker-layer local integration only; no browser/framework/hosted claim'};
}

async function commandLine() {
  const [phase, output, ...extra] = process.argv.slice(2);
  assert.ok(['first', 'after_restart'].includes(phase) && output && !extra.length,
    'Usage after explicit runtime release: node ci/owner-local-runtime-proof.mjs first|after_restart <evidence-directory>');
  const directory = path.resolve(output);
  mkdirSync(directory, {recursive: true});
  // Preserve failures and prevent an identical phase from being silently repeated.
  writeFileSync(path.join(directory, phase + '.started'), new Date().toISOString() + '\n', {flag: 'wx'});
  const log = path.join(directory, phase + '.requests.jsonl');
  const previous = phase === 'after_restart' ? JSON.parse(readFileSync(path.join(directory, 'first.result.json'), 'utf8')) : undefined;
  const call = async (route, command) => {
    const url = new URL(route, LOCAL_ORIGIN);
    assert.equal(url.origin, LOCAL_ORIGIN);
    const row = {at: new Date().toISOString(), url: url.href, method: command ? 'POST' : 'GET', command: command ?? null};
    try {
      const response = await fetch(url, {method: row.method, redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(PROOF_LIMITS.request_ms),
        headers: command ? {'Origin': LOCAL_ORIGIN, 'X-Demo-Intent': 'synthetic-demo',
          'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json'} : {},
        body: command ? JSON.stringify(command) : undefined});
      const reader = response.body?.getReader(), chunks = []; let size = 0;
      assert.ok(reader, 'Missing response body.');
      try {
        while (true) {
          const {done, value} = await reader.read(); if (done) break;
          size += value.length; assert.ok(size <= 100000, 'Response exceeds proof bound.'); chunks.push(value);
        }
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const result = {status: response.status, headers: Object.fromEntries(response.headers),
        body: new TextDecoder('utf-8', {fatal: true}).decode(bytes)};
      appendFileSync(log, JSON.stringify({...row, response: result}) + '\n');
      return result;
    } catch (error) {
      appendFileSync(log, JSON.stringify({...row, error: String(error), retry: false}) + '\n'); throw error;
    }
  };
  try {
    const result = await runOwnerProofPhase(phase, {call, previous});
    writeFileSync(path.join(directory, phase + '.result.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
    console.log(JSON.stringify(result));
  } catch (error) {
    writeFileSync(path.join(directory, phase + '.failed.json'), JSON.stringify({error: String(error), retry: false}) + '\n', {flag: 'wx'});
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  commandLine().catch(error => { console.error(error.message); process.exitCode = 1; });
