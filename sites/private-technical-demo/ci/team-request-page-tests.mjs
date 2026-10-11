import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {renderTeamRequestPage} from '../worker/team-request-page.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {createTeamRequestTools} from '../worker/team-request-contract.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';

const OWNER = 'a'.repeat(64), TEAM = 'b'.repeat(64), TENANT = 'synthetic.team-page';
const owners = createOwnerRequestTools(draftTools), tools = createTeamRequestTools(owners);
const scope = {tenant_id: TENANT, owner_ref: OWNER};
const record = () => ({schema_version: owners.SCHEMA, request_id: randomUUID(), tenant_id: TENANT, owner_ref: OWNER,
  created_at: 1791696000000, version: 1, saved_at: 1791696000000, operation_id: randomUUID(), expected_version: 0,
  draft: {schema_version: draftTools.SCHEMA, restaurant_label: '  Fictional cafe  ', priority: 'lunch',
    facts: [{category: 'hours', wording: '  Synthetic text </script>  ', valid_from: '2026-10-11', valid_to: '2026-10-12',
      source_note: '  Supplied note  ', status: 'UNCONFIRMED'}]}, state: 'UNCONFIRMED'});
const envelope = request => ({schema_version: tools.SCHEMA, synthetic: true, team_ref: TEAM, scope: {...scope}, request});
const later = current => ({...structuredClone(current), version: current.version + 1, expected_version: current.version,
  saved_at: current.saved_at + 100, operation_id: randomUUID(), draft: {...current.draft, priority: 'dinner'}});
function harness(initial = null, unavailable = 'denied') {
  class Element {
    constructor() { this.children = []; this.textContent = ''; this.disabled = false; }
    append(...items) { this.children.push(...items); } replaceChildren(...items) { this.children = items; }
  }
  const elements = Object.fromEntries(['teamState', 'teamMessage', 'teamRequest', 'refreshTeamRequest'].map(id => [id, new Element()]));
  const events = {}, calls = []; let reloads = 0;
  const transport = {run: async () => ({status: 200, value: initial})};
  const context = vm.createContext({document: {getElementById: id => elements[id], createElement: () => new Element()},
    window: {addEventListener: (event, callback) => { events[event] = callback; }, location: {reload() { reloads++; }}},
    sessionStorage: new Proxy({}, {get() { throw Error('Team must not use storage'); }}),
    localStorage: new Proxy({}, {get() { throw Error('Team must not use storage'); }}),
    fetch: async (path, options) => {
      calls.push({path, options}); const response = await transport.run(path, options);
      return {ok: response.status >= 200 && response.status < 300, status: response.status, json: async () => {
        const value = response.json ? await response.json() : response.value;
        return vm.runInContext('JSON.parse(' + JSON.stringify(JSON.stringify(value)) + ')', context);
      }};
    }});
  const html = renderTeamRequestPage(TEAM, 'nonce-test', initial, unavailable);
  vm.runInContext(html.match(/<script nonce="nonce-test">([\s\S]+)<\/script>/)[1], context);
  return {elements, events, calls, transport, html, context, reloads: () => reloads};
}
const text = node => [node.textContent, ...node.children.map(text)].join(' ');
const refresh = h => h.elements.refreshTeamRequest.onclick();
const status = h => h.elements.teamState.textContent;

test('default denied view exposes no target/data, has no network/persistence and stays disabled under stale clicks', async () => {
  const h = harness(); assert.equal(status(h), 'Access unavailable'); assert.equal(h.elements.refreshTeamRequest.disabled, true);
  assert.ok(!h.html.includes(OWNER) && !h.html.includes(TENANT)); assert.equal(text(h.elements.teamRequest).trim(), '');
  await refresh(h); assert.equal(h.calls.length, 0); assert.match(h.elements.teamMessage.textContent, /disabled or this identity is not admitted/);
});
test('unavailable page never invents empty data or networking capability', async () => {
  const h = harness(null, 'unavailable'); assert.equal(status(h), 'Read unavailable'); await refresh(h);
  assert.equal(h.calls.length, 0); assert.doesNotMatch(text(h.elements.teamRequest), /No canonical request/);
  assert.match(h.elements.teamMessage.textContent, /could not be verified/);
});
test('validated empty and exact saved views are distinct and never fetch automatically', () => {
  const empty = harness(envelope(null)); assert.equal(status(empty), 'No saved request');
  assert.match(text(empty.elements.teamRequest), /last verified read/); assert.equal(empty.calls.length, 0);
  const saved = record(), h = harness(envelope(saved)); assert.equal(status(h), 'Saved request'); assert.equal(h.calls.length, 0);
  const visible = text(h.elements.teamRequest);
  for (const value of [saved.request_id, OWNER, TENANT, saved.operation_id, saved.draft.restaurant_label,
    saved.draft.facts[0].wording, saved.draft.facts[0].source_note, 'UNCONFIRMED', 'version 1', '2026-10-11']) assert.ok(visible.includes(value));
  assert.match(visible, /supplied text, not verified evidence/);
});
test('explicit refresh shows loading, issues only one contained GET, then displays exact later Owner version', async () => {
  const a = record(), b = later(a), h = harness(envelope(a)); let finish;
  h.transport.run = () => new Promise(resolve => { finish = resolve; });
  const pending = refresh(h); assert.equal(status(h), 'Loading'); assert.equal(h.elements.refreshTeamRequest.disabled, true);
  assert.match(h.elements.teamMessage.textContent, /last checked copy/); await refresh(h); assert.equal(h.calls.length, 1);
  const call = h.calls[0]; assert.equal(call.path, '/api/team-owner-request');
  assert.deepEqual(JSON.parse(JSON.stringify(call.options)), {method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error'});
  finish({status: 200, value: envelope(b)}); await pending;
  assert.equal(status(h), 'Saved request'); assert.match(text(h.elements.teamRequest), /version 2/); assert.match(text(h.elements.teamRequest), /Priority: dinner/);
  assert.equal(h.elements.refreshTeamRequest.disabled, false); assert.match(h.elements.teamMessage.textContent, /Read received at/);
});
test('an initially empty scope can display its first saved canonical request', async () => {
  const h = harness(envelope(null)), first = record(); h.transport.run = async () => ({status: 200, value: envelope(first)});
  await refresh(h); assert.equal(status(h), 'Saved request'); assert.ok(text(h.elements.teamRequest).includes(first.request_id));
});
for (const mode of ['network', '503', '404', 'JSON']) {
  test('failed refresh ' + mode + ' retains labeled stale copy and a later valid refresh recovers', async () => {
    const a = record(), h = harness(envelope(a));
    h.transport.run = async () => {
      if (mode === 'network') throw Error('Offline');
      if (mode === 'JSON') return {status: 200, json: async () => { throw Error('Malformed JSON'); }};
      return {status: Number(mode), value: {error: 'Unavailable'}};
    };
    await refresh(h); assert.equal(status(h), 'Stale copy'); assert.match(h.elements.teamMessage.textContent, /Last checked copy; freshness unverified/);
    assert.ok(text(h.elements.teamRequest).includes(a.request_id)); assert.equal(h.elements.refreshTeamRequest.disabled, false);
    h.transport.run = async () => ({status: 200, value: envelope(a)}); await refresh(h); assert.equal(status(h), 'Saved request');
  });
}
test('failed read after an earlier empty response is unavailable, not newly verified empty', async () => {
  const h = harness(envelope(null)); h.transport.run = async () => { throw Error('Offline'); }; await refresh(h);
  assert.equal(status(h), 'Read unavailable'); assert.match(h.elements.teamMessage.textContent, /does not establish an empty request/);
});
for (const code of [401, 403]) test('lost access ' + code + ' clears prior data and requires fresh page admission', async () => {
  const h = harness(envelope(record())); h.transport.run = async () => ({status: code}); await refresh(h);
  assert.equal(status(h), 'Access unavailable'); assert.equal(text(h.elements.teamRequest).trim(), '');
  assert.equal(h.elements.refreshTeamRequest.disabled, true); await refresh(h); assert.equal(h.calls.length, 1);
});
for (const mode of ['wrong_reader', 'wrong_scope', 'wrong_owner', 'wrong_tenant', 'extra_field', 'truth', 'same_version_text',
  'same_version_operation', 'same_version_timestamp', 'replaced_binding', 'disappeared', 'older_version', 'later_regressed_time']) {
  test('invalid or inconsistent response ' + mode + ' cannot replace the verified snapshot', async () => {
    const a = record(), b = later(a), original = ['older_version', 'later_regressed_time', 'same_version_timestamp'].includes(mode) ? b : a;
    const value = envelope(structuredClone(original)), h = harness(envelope(original));
    if (mode === 'wrong_reader') value.team_ref = OWNER;
    if (mode === 'wrong_scope') value.scope.owner_ref = 'c'.repeat(64);
    if (mode === 'wrong_owner') value.request.owner_ref = TEAM;
    if (mode === 'wrong_tenant') value.request.tenant_id = 'synthetic.other';
    if (mode === 'extra_field') value.role = 'team';
    if (mode === 'truth') value.request.state = 'CONFIRMED';
    if (mode === 'same_version_text') value.request.draft.facts[0].wording = 'Changed at same version';
    if (mode === 'same_version_operation') value.request.operation_id = randomUUID();
    if (mode === 'same_version_timestamp') value.request.saved_at++;
    if (mode === 'replaced_binding') value.request.request_id = randomUUID();
    if (mode === 'disappeared') value.request = null;
    if (mode === 'older_version') value.request = a;
    if (mode === 'later_regressed_time') value.request = {...later(b), saved_at: a.saved_at};
    h.transport.run = async () => ({status: 200, value}); await refresh(h);
    assert.equal(status(h), 'Stale copy'); assert.ok(text(h.elements.teamRequest).includes(original.request_id));
    assert.doesNotMatch(text(h.elements.teamRequest), /Changed at same version/);
  });
}
test('changed scope cannot replace even an empty previously admitted scope', async () => {
  const h = harness(envelope(null)), value = envelope(null); value.scope.tenant_id = 'synthetic.other';
  h.transport.run = async () => ({status: 200, value}); await refresh(h); assert.equal(status(h), 'Read unavailable');
});
for (const phase of ['fetch', 'json']) test('pagehide during ' + phase + ' clears data and fences all late callbacks; restored history reloads', async () => {
  const h = harness(envelope(record())); let finish;
  h.transport.run = phase === 'fetch' ? () => new Promise(resolve => { finish = resolve; })
    : async () => ({status: 200, json: () => new Promise(resolve => { finish = resolve; })});
  const pending = refresh(h);
  if (phase === 'json') { for (let i = 0; i < 10 && !finish; i++) await Promise.resolve(); }
  assert.equal(typeof finish, 'function');
  h.events.pagehide(); assert.equal(status(h), 'Page inactive'); assert.equal(text(h.elements.teamRequest).trim(), '');
  finish(phase === 'fetch' ? {status: 200, value: envelope(record())} : envelope(record())); await pending;
  assert.equal(status(h), 'Page inactive'); assert.equal(text(h.elements.teamRequest).trim(), '');
  await refresh(h); assert.equal(h.calls.length, 1); h.events.pageshow({persisted: true}); assert.equal(h.reloads(), 1);
  h.events.pageshow({persisted: false}); assert.equal(h.reloads(), 1);
});
test('authored markup and script terminators render as inert exact text with safe bootstrap escaping', () => {
  const value = record(), payload = '</script><img src=x onerror="globalThis.executed=true">';
  value.draft.restaurant_label = payload; value.draft.facts[0].wording = payload; value.draft.facts[0].source_note = payload;
  const h = harness(envelope(value)); assert.ok(text(h.elements.teamRequest).includes(payload));
  assert.equal(vm.runInContext('globalThis.executed', h.context), undefined); assert.equal(h.calls.length, 0);
  assert.equal((h.html.match(/<script nonce=/g) || []).length, 1); assert.equal((h.html.match(/<\/script>/g) || []).length, 1);
  assert.ok(!h.html.includes(payload)); assert.doesNotMatch(h.html, /innerHTML|insertAdjacentHTML|document\.write|sendBeacon|XMLHttpRequest|<form|setInterval/);
  assert.match(h.html, /white-space:pre-wrap/); assert.match(h.html, /role="status" aria-live="polite"/);
});
test('renderer rejects malformed bootstrap, invalid nonce and truth promotion', () => {
  assert.throws(() => renderTeamRequestPage(TEAM, '\"><script>'));
  assert.throws(() => renderTeamRequestPage('bad', 'nonce'));
  assert.throws(() => renderTeamRequestPage(TEAM, 'nonce', {request: null}));
  const value = envelope(record()); value.request.state = 'CONFIRMED'; assert.throws(() => renderTeamRequestPage(TEAM, 'nonce', value));
});

test('valid canonical integer timestamps outside Date display range retain exact numeric representation', () => {
  const value = record(); value.created_at = value.saved_at = Number.MAX_SAFE_INTEGER - 1;
  const h = harness(envelope(value)); assert.equal(status(h), 'Saved request');
  assert.ok(text(h.elements.teamRequest).includes(String(value.created_at) + ' milliseconds since Unix epoch'));
});
