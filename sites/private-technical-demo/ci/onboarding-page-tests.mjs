import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import demo, {hashBytes, PAGE} from '../worker/index.js';
import {renderOnboardingPage} from '../worker/onboarding-page.mjs';
import {draftTools as tools} from '../worker/onboarding-draft.mjs';

const owner = 'a'.repeat(64), other = 'b'.repeat(64);
const IDs = ['restaurantLabel', 'priority', 'category', 'wording', 'valid_from', 'valid_to', 'source_note',
  'factEditor', 'factHeading', 'factError', 'draftState', 'factState', 'storageStatus', 'missing', 'reviewSummary',
  'serverState', 'serverMessage', 'saveRequest', 'loadRequest', 'reconcileRequest', 'retryRequest', 'savedRequest',
  'facts', 'addFact', 'checkDraft', 'resetDraft', 'factCount', 'notice', 'resetPrompt', 'keepFact', 'cancelFact', 'confirmReset', 'cancelReset'];
function harness({ref = owner, store = new Map(), failures = {}} = {}) {
  let reloads = 0, network = 0;
  const focusState = {current: null};
  class Element {
    constructor(tag = 'div') { this.tag = tag; this.children = []; this.value = ''; this.textContent = ''; this.disabled = false; this.hidden = false; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    focus() { focusState.current = this; }
  }
  const elements = Object.fromEntries(IDs.map(id => [id, new Element()]));
  elements.factEditor.hidden = true; elements.resetPrompt.hidden = true;
  const events = {};
  const context = vm.createContext({document: {getElementById: id => elements[id], createElement: tag => new Element(tag)},
    window: {addEventListener: (name, fn) => { events[name] = fn; }, location: {reload: () => reloads++}},
    sessionStorage: {getItem: key => { if (failures.read) throw Error('denied'); return store.get(key) ?? null; },
      setItem: (key, value) => { if (failures.write) throw Error('quota'); store.set(key, value); },
      removeItem: key => { if (failures.remove) throw Error('denied'); store.delete(key); }},
    fetch: () => { network++; throw Error('Network forbidden'); },
    XMLHttpRequest: () => { network++; throw Error('Network forbidden'); }});
  const page = renderOnboardingPage(ref, 'nonce-test');
  vm.runInContext(page.match(/<script nonce="nonce-test">([\s\S]+)<\/script>/)[1], context);
  return {elements, events, store, context, failures, reloads: () => reloads, network: () => network, focused: () => focusState.current};
}
const text = element => [element.textContent, ...element.children.map(text)].join(' ');
const click = (h, id) => h.elements[id].onclick();
function input(h, id, value) { h.elements[id].value = value; h.elements[id].oninput(); }
function enterFact(h, overrides = {}) {
  click(h, 'addFact');
  for (const [id, value] of Object.entries({category: 'hours', wording: 'Synthetic demonstration only.', valid_from: '2026-10-11', valid_to: '2026-10-12', source_note: '', ...overrides})) input(h, id, value);
  click(h, 'keepFact');
}
function complete(h) { input(h, 'restaurantLabel', 'Synthetic cafe'); input(h, 'priority', 'lunch'); enterFact(h); click(h, 'checkDraft'); }
const factButtons = h => h.elements.facts.children[0].children.at(-1).children;

test('empty and partial first render is honest and makes no request', () => {
  const h = harness(); assert.equal(h.elements.restaurantLabel.value, ''); assert.equal(h.elements.priority.value, '');
  assert.equal(h.elements.draftState.textContent, 'Draft incomplete'); assert.equal(h.store.size, 0);
  assert.match(text(h.elements.missing), /label.*priority.*fact proposal/); assert.equal(h.network(), 0);
  input(h, 'restaurantLabel', 'Synthetic cafe'); assert.equal(h.elements.draftState.textContent, 'Draft incomplete');
});
test('completion requires a current review; every fact is still unconfirmed', () => {
  const h = harness(); complete(h);
  assert.equal(h.elements.draftState.textContent, 'Draft complete'); assert.match(text(h.elements.facts), /UNCONFIRMED/);
  assert.match(h.elements.notice.textContent, /nothing was submitted/); assert.equal(h.network(), 0);
  input(h, 'restaurantLabel', 'Synthetic revised cafe');
  assert.equal(h.elements.draftState.textContent, 'Draft incomplete'); assert.equal(h.elements.notice.textContent, '');
  assert.match(text(h.elements.missing), /Review the current draft/);
  click(h, 'checkDraft'); assert.equal(h.elements.draftState.textContent, 'Draft complete');
});
test('edits immediately clear stale validation and summaries use the current values', () => {
  const h = harness(); complete(h); input(h, 'priority', '');
  assert.match(text(h.elements.missing), /Choose one priority/); assert.doesNotMatch(text(h.elements.reviewSummary), /lunch/);
  input(h, 'priority', 'catering'); click(h, 'checkDraft'); assert.match(text(h.elements.reviewSummary), /catering/);
  input(h, 'restaurantLabel', 'x'.repeat(81)); assert.match(h.elements.storageStatus.textContent, /Not saved/);
  assert.equal(h.elements.draftState.textContent, 'Draft incomplete');
  input(h, 'restaurantLabel', 'Synthetic fixed'); click(h, 'checkDraft'); assert.equal(h.elements.draftState.textContent, 'Draft complete');
});
test('fact editing and cancel do not persist staged fields or stale validation', () => {
  const h = harness(); complete(h); const before = h.store.get(tools.storageKey(owner));
  factButtons(h)[0].onclick(); input(h, 'wording', 'A staged change');
  assert.equal(h.store.get(tools.storageKey(owner)), before); assert.equal(h.elements.checkDraft.disabled, true);
  assert.match(h.elements.storageStatus.textContent, /Fact editor changes are not saved/);
  click(h, 'cancelFact'); assert.equal(h.store.get(tools.storageKey(owner)), before);
  assert.match(text(h.elements.facts), /Synthetic demonstration only/); assert.doesNotMatch(text(h.elements.facts), /staged/);
  assert.equal(h.elements.draftState.textContent, 'Draft incomplete'); assert.equal(h.elements.wording.value, '');
  assert.equal(h.focused(), h.elements.addFact);
});
test('add cancel, edit keep and repeated keep clicks affect only the intended fact', () => {
  const h = harness(); click(h, 'addFact'); input(h, 'wording', 'Cancelled proposal'); click(h, 'cancelFact');
  assert.equal(h.store.size, 0); assert.match(text(h.elements.facts), /No fact/);
  complete(h); factButtons(h)[0].onclick(); input(h, 'wording', 'Updated synthetic wording'); click(h, 'keepFact'); click(h, 'keepFact');
  const saved = tools.decode(owner, h.store.get(tools.storageKey(owner)));
  assert.equal(saved.facts.length, 1); assert.equal(saved.facts[0].wording, 'Updated synthetic wording');
  assert.equal(h.elements.draftState.textContent, 'Draft incomplete');
});
test('partial proposals list missing fields; invalid proposals remain editable without saving', () => {
  const h = harness(); click(h, 'addFact'); click(h, 'keepFact');
  assert.match(text(h.elements.missing), /Fact 1: add category/);
  factButtons(h)[0].onclick(); input(h, 'valid_from', '2026-10-12'); input(h, 'valid_to', '2026-10-11'); click(h, 'keepFact');
  assert.equal(h.elements.factEditor.hidden, false); assert.match(h.elements.factError.textContent, /later/);
  input(h, 'valid_to', '2026-10-13'); assert.equal(h.elements.factError.textContent, ''); click(h, 'keepFact');
  assert.equal(h.elements.factEditor.hidden, true); assert.match(text(h.elements.missing), /exact wording/);
});
for (const [field, value] of [['category', 'unknown'], ['wording', 'x'.repeat(129)], ['wording', 'bad\ntext'],
  ['source_note', '\u0000'], ['valid_from', '2026-02-30'], ['valid_to', 'no date']]) test('invalid editor ' + field + ' cannot enter stored draft', () => {
    const h = harness(); enterFact(h, {[field]: value});
    assert.equal(h.store.size, 0); assert.equal(h.elements.factEditor.hidden, false); assert.ok(h.elements.factError.textContent);
    click(h, 'cancelFact'); assert.equal(h.elements.factEditor.hidden, true);
  });
test('double add/remove and repeated review cannot duplicate or silently remove a later fact', () => {
  const h = harness(); enterFact(h); enterFact(h, {wording: 'Second synthetic fact'});
  const remove = factButtons(h)[1]; remove.onclick(); remove.onclick();
  assert.equal(tools.decode(owner, h.store.get(tools.storageKey(owner))).facts.length, 1);
  assert.match(text(h.elements.facts), /Second synthetic fact/);
  click(h, 'addFact'); input(h, 'wording', 'Current editor'); click(h, 'addFact'); assert.equal(h.elements.wording.value, 'Current editor');
  click(h, 'cancelFact'); click(h, 'checkDraft'); click(h, 'checkDraft'); assert.equal(h.network(), 0);
});
test('eight fact bound remains enforced even if a disabled add callback is invoked', () => {
  const h = harness(); for (let i = 0; i < 8; i++) enterFact(h);
  assert.equal(h.elements.addFact.disabled, true); click(h, 'addFact'); assert.equal(h.elements.factEditor.hidden, true);
  assert.equal(tools.decode(owner, h.store.get(tools.storageKey(owner))).facts.length, 8);
});
test('HTML and script-like supplied text stays inert everywhere', () => {
  const h = harness(); const payload = '</script><img src=x onerror="globalThis.executed=true">';
  input(h, 'restaurantLabel', payload); enterFact(h, {wording: payload, source_note: payload});
  assert.ok(text(h.elements.reviewSummary).includes(payload)); assert.ok(text(h.elements.facts).includes(payload));
  assert.equal(vm.runInContext('globalThis.executed', h.context), undefined); assert.equal(h.network(), 0);
  const page = renderOnboardingPage(owner, 'nonce-test');
  assert.doesNotMatch(page, /innerHTML|insertAdjacentHTML|document\.write|sendBeacon|XMLHttpRequest|<form/);
  assert.match(text(h.elements.facts), /supplied text, not verified evidence/);
});
test('reload restores only this owner and requires fresh review', () => {
  const h = harness(); complete(h); const again = harness({store: h.store});
  assert.equal(again.elements.restaurantLabel.value, 'Synthetic cafe'); assert.equal(again.elements.draftState.textContent, 'Draft incomplete');
  assert.match(text(again.elements.missing), /Review the current draft/);
  const b = harness({ref: other, store: h.store}); assert.equal(b.elements.restaurantLabel.value, '');
  h.store.set(tools.storageKey(other), h.store.get(tools.storageKey(owner)));
  const copied = harness({ref: other, store: h.store}); assert.equal(copied.elements.restaurantLabel.value, '');
  assert.match(copied.elements.storageStatus.textContent, /saved copy is invalid/);
});
for (const raw of ['bad JSON', 'null', '{}', 'x'.repeat(16001)]) test('corrupt storage safely starts empty without deleting existing bytes: ' + raw.slice(0, 12), () => {
  const store = new Map([[tools.storageKey(owner), raw]]), h = harness({store});
  assert.equal(h.elements.restaurantLabel.value, ''); assert.equal(store.get(tools.storageKey(owner)), raw);
  assert.equal(h.elements.addFact.disabled, false); enterFact(h); assert.equal(h.elements.factEditor.hidden, true);
});
test('storage read and write failures keep all editing usable and honestly unsaved', () => {
  const h = harness({failures: {read: true, write: true}}); complete(h);
  assert.equal(h.elements.draftState.textContent, 'Draft complete'); assert.match(h.elements.storageStatus.textContent, /Not saved/);
  assert.equal(h.store.size, 0); assert.match(text(h.elements.facts), /Synthetic demonstration/);
  h.failures.write = false; input(h, 'priority', 'dinner'); assert.match(h.elements.storageStatus.textContent, /Saved in this tab/);
});
test('reset cancel, confirm, repeated reset and remove failure keep exact current state', () => {
  const h = harness(); complete(h); const before = h.store.get(tools.storageKey(owner));
  click(h, 'resetDraft'); click(h, 'cancelReset'); click(h, 'confirmReset'); assert.equal(h.store.get(tools.storageKey(owner)), before);
  click(h, 'resetDraft'); input(h, 'priority', 'weekend'); click(h, 'confirmReset'); assert.equal(h.elements.restaurantLabel.value, 'Synthetic cafe');
  click(h, 'resetDraft'); click(h, 'confirmReset'); click(h, 'confirmReset'); assert.equal(h.store.size, 0);
  assert.equal(h.elements.restaurantLabel.value, ''); assert.equal(h.elements.draftState.textContent, 'Draft incomplete');
  complete(h); h.failures.remove = true; click(h, 'resetDraft'); click(h, 'confirmReset');
  assert.match(h.elements.storageStatus.textContent, /old tab copy could not be removed/); assert.equal(h.elements.restaurantLabel.value, '');
  assert.ok(h.store.has(tools.storageKey(owner))); assert.equal(h.elements.addFact.disabled, false);
});
test('navigation clears the visible draft and stale controls; history restoration requests fresh server identity', () => {
  const h = harness(); complete(h); const saved = h.store.get(tools.storageKey(owner));
  h.events.pagehide(); assert.equal(h.elements.restaurantLabel.value, ''); assert.doesNotMatch(text(h.elements.facts), /Synthetic demonstration/);
  input(h, 'priority', 'catering'); click(h, 'addFact'); click(h, 'confirmReset'); click(h, 'checkDraft');
  assert.equal(h.store.get(tools.storageKey(owner)), saved); assert.equal(h.elements.factEditor.hidden, true);
  h.events.pageshow({persisted: true}); assert.equal(h.reloads(), 1); assert.equal(h.network(), 0);
  const b = harness({ref: other, store: h.store}); assert.equal(b.elements.restaurantLabel.value, '');
});
test('a fresh page does not reload; source markup contains labels, non-submit controls and responsive layout', () => {
  const h = harness(); h.events.pageshow({persisted: false}); assert.equal(h.reloads(), 0);
  const html = renderOnboardingPage(owner, 'nonce-test');
  for (const id of ['restaurantLabel', 'priority', 'category', 'wording', 'valid_from', 'valid_to', 'source_note']) assert.ok(html.includes('for="' + id + '"'));
  assert.match(html, /@media\(max-width:720px\)/); assert.match(html, /:focus-visible/);
  assert.match(html, /not durable, canonical, or synced/); assert.match(html, /copied draft/);
  assert.doesNotMatch(html, /Momo|value="Synthetic|\bReady\b|pilot complete/);
  assert.match(PAGE, /href="\/onboarding"/);
});
test('authenticated GET only preserves security headers and never touches D1/R2/providers', async () => {
  const env = new Proxy({}, {get() { throw Error('No bindings may be accessed'); }});
  const request = (path, headers = {}, method = 'GET') => new Request('https://private.invalid' + path, {method, headers});
  const absent = await demo.fetch(request('/onboarding'), env); assert.equal(absent.status, 401);
  const response = await demo.fetch(request('/onboarding', {'oai-authenticated-user-id': 'synthetic-owner-A'}), env);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff'); assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('permissions-policy'), /camera=\(\)/);
  const html = await response.text(), nonce = html.match(/<script nonce="([^"]+)"/)[1];
  assert.match(response.headers.get('content-security-policy'), /connect-src 'none'; img-src 'none'/);
  assert.ok(response.headers.get('content-security-policy').includes("script-src 'nonce-" + nonce + "'"));
  assert.ok(html.includes(await hashBytes('synthetic-owner-A'))); assert.ok(!html.includes('synthetic-owner-A'));
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await demo.fetch(request('/onboarding', {'oai-authenticated-user-id': 'A'}, method), env)).status, 404);
  assert.equal((await demo.fetch(request('/onboarding?owner=B', {'oai-authenticated-user-id': 'A'}), env)).status, 400);
  const b = await demo.fetch(request('/onboarding', {'oai-authenticated-user-id': 'synthetic-owner-B'}), env);
  assert.ok((await b.text()).includes(await hashBytes('synthetic-owner-B')));
});
test('thin application GET route delegates only to the existing Worker', () => {
  const route = readFileSync(new URL('../app/onboarding/route.ts', import.meta.url), 'utf8');
  assert.match(route, /demo.fetch\(request, env\)/); assert.doesNotMatch(route, /POST|supabase|database/);
});

test('root navigation is after the intro, clear of the revision block negative margin', () => {
  assert.match(PAGE, /Every step is tied to the same stored sample\.<\/p><nav aria-label="Demo navigation"><a href="\/onboarding">Owner setup draft<\/a><\/nav><div class="notice">/);
  assert.doesNotMatch(PAGE, /<\/nav><details class="revision">/);
});
