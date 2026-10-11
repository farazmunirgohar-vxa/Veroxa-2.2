// PROPOSAL ONLY. Three ordinary GETs. No server start, retry, role selection or writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createOwnerRequestTools} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/worker/owner-request-contract.mjs';
import {createTeamRequestTools} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/worker/team-request-contract.mjs';
import {draftTools} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/worker/onboarding-draft.mjs';
import {hashBytes} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/worker/index.js';
import {LOCAL_IDENTITY, LOCAL_TENANT, LOCAL_ORIGIN} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/ci/owner-local-fixture-constants.mjs';
import {TEAM_IDENTITY} from './team-fixture-constants.mjs';

const [output, ...extra] = process.argv.slice(2);
assert.ok(output && !extra.length, 'Exactly one existing HTTP evidence directory required.');
const directory = path.resolve(output);
const put = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});
put('team.started.json', {at: new Date().toISOString()});
const owners = createOwnerRequestTools(draftTools), teams = createTeamRequestTools(owners);
const deadline = Date.now() + 60000;
let requests = 0;
try {
  const previous = JSON.parse(fs.readFileSync(path.join(directory, 'first.result.json')));
  assert.equal(previous.schema, 'veroxa.owner-local-proof/v1');
  assert.equal(previous.phase, 'first'); assert.equal(previous.requests, 7);
  const owner = await hashBytes(LOCAL_IDENTITY), team = await hashBytes(TEAM_IDENTITY);
  assert.notEqual(team, owner);
  const a = owners.record(previous.recordA, owner), b = owners.record(previous.recordB, owner);
  assert.equal(a.version, 1); assert.equal(b.version, 2); assert.ok(owners.sameBinding(a, b));
  assert.equal(b.tenant_id, LOCAL_TENANT);
  const scope = {tenant_id: LOCAL_TENANT, owner_ref: owner};
  const expected = teams.envelope({schema_version: teams.SCHEMA, synthetic: true,
    team_ref: team, scope, request: b}, team, scope);
  const encode = value => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
  for (const route of ['/team/request', '/api/team-owner-request', '/api/team-owner-request?request_id=' + b.request_id]) {
    assert.ok(Date.now() < deadline, 'Team phase deadline exhausted.');
    assert.ok(++requests <= 3, 'Team request ceiling exceeded.');
    const url = new URL(route, LOCAL_ORIGIN); assert.equal(url.origin, LOCAL_ORIGIN);
    const row = {at: new Date().toISOString(), method: 'GET', url: url.href, command: null};
    try {
      const response = await fetch(url, {method: 'GET', redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(10000)});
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
      fs.appendFileSync(path.join(directory, 'team.requests.jsonl'), JSON.stringify({...row, response: result}) + '\n');
      assert.equal(result.status, 200); assert.equal(result.headers['cache-control'], 'private, no-store');
      assert.equal(result.headers['x-content-type-options'], 'nosniff');
      assert.equal(result.headers['referrer-policy'], 'no-referrer');
      if (route === '/team/request') {
        assert.match(result.headers['content-security-policy'], /connect-src 'self';/);
        assert.match(result.headers['content-security-policy'], /default-src 'none';/);
        const nonce = result.body.match(/<script nonce="([a-zA-Z0-9-]+)">/)?.[1];
        assert.ok(nonce); assert.ok(result.headers['content-security-policy'].includes("script-src 'nonce-" + nonce + "'"));
        assert.match(result.body, /id="refreshTeamRequest">Refresh/);
        assert.match(result.body, /Synthetic Team · read only/);
        assert.match(result.body, /UNCONFIRMED/);
        assert.ok(result.body.includes(encode(expected)), 'Exact canonical B missing from server page payload.');
      } else {
        assert.deepEqual(teams.envelope(JSON.parse(result.body), team, scope), expected);
      }
    } catch (error) {
      fs.appendFileSync(path.join(directory, 'team.requests.jsonl'), JSON.stringify({...row, error: String(error), retry: false}) + '\n');
      throw error;
    }
  }
  assert.equal(requests, 3);
  put('team.result.json', {schema: 'veroxa.cross-role-local-team-proof/v1', requests,
    owner_ref: owner, team_ref: team, scope, recordB: b, exact_canonical_B: true,
    distinct_fixed_team: true, owner_identity_impersonation: false,
    browser_execution: false, writes_or_non_GET_requests: 0});
} catch (error) {
  put('team.failed.json', {error: String(error), requests, retry: false});
  throw error;
}
