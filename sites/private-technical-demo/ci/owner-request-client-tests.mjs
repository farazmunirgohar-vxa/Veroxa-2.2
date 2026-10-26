import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {LocalD1} from './synthetic-storage.mjs';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createOwnerRequestHandler} from '../worker/owner-request-handler.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {renderOnboardingPage} from '../worker/onboarding-page.mjs';
const tools = createOwnerRequestTools(draftTools), OWNER = 'a'.repeat(64);
const ids = ['restaurantLabel', 'priority', 'category', 'wording', 'valid_from', 'valid_to', 'source_note',
  'factEditor', 'factHeading', 'factError', 'draftState', 'factState', 'storageStatus', 'missing', 'reviewSummary',
  'facts', 'addFact', 'checkDraft', 'resetDraft', 'factCount', 'notice', 'resetPrompt', 'keepFact', 'cancelFact', 'confirmReset', 'cancelReset',
  'serverState', 'serverMessage', 'saveRequest', 'loadRequest', 'reconcileRequest', 'retryRequest', 'savedRequest'];
function backend(t) {
  const db = new LocalD1(); t.after(() => db.db.close());
  const service = createOwnerRequestService({database: () => db, resolveOwnerScope: ({owner_ref}) => ({kind: 'synthetic_owner', owner_ref, tenant_id: 'synthetic.owner.' + owner_ref})});
  return {db, service, handler: createOwnerRequestHandler(service)};
}
function harness({handler, enabled = true, store = new Map(), failures = {}, owner = OWNER} = {}) {
  class Element {
    constructor() { this.children = []; this.value = ''; this.textContent = ''; this.disabled = false; this.hidden = false; }
    append(...items) { this.children.push(...items); } replaceChildren(...items) { this.children = items; } focus() {}
  }
  const elements = Object.fromEntries(ids.map(id => [id, new Element()])), events = {}, calls = [];
  elements.factEditor.hidden = true; elements.resetPrompt.hidden = true;
  const transport = {async run(path, options) {
    const headers = {...options?.headers, ...(options?.method === 'POST' ? {Origin: 'https://synthetic.invalid'} : {})};
    return handler(new Request('https://synthetic.invalid' + path, {...options, headers}), owner);
  }};
  const context = vm.createContext({document: {getElementById: id => elements[id], createElement: () => new Element()},
    window: {addEventListener: (name, fn) => { events[name] = fn; }, location: {reload() {}}}, crypto: {randomUUID},
    sessionStorage: {getItem(key) { if (failures.read) throw Error('read denied'); return store.get(key) ?? null; },
      setItem(key, value) { if (failures.write || (failures.pendingWrite && key === tools.pendingKey(owner))) throw Error('quota'); store.set(key, value); },
      removeItem(key) { if (failures.remove) throw Error('remove denied'); store.delete(key); }},
    fetch: async (path, options) => { calls.push({path, options}); const response = await transport.run(path, options);
      return {ok: response.ok, status: response.status, json: async () => vm.runInContext('JSON.parse(' + JSON.stringify(await response.text()) + ')', context)}; }});
  const page = renderOnboardingPage(owner, 'nonce-test', enabled);
  vm.runInContext(page.match(/<script nonce="nonce-test">([\s\S]+)<\/script>/)[1], context);
  return {elements, events, calls, store, failures, transport};
}
const text = node => [node.textContent, ...node.children.map(text)].join(' ');
const click = (h, id) => h.elements[id].onclick();
const input = (h, id, value) => { h.elements[id].value = value; h.elements[id].oninput(); };
function complete(h) {
  input(h, 'restaurantLabel', '  Fictional café  '); input(h, 'priority', 'lunch'); click(h, 'addFact');
  for (const [id, value] of Object.entries({category: 'hours', wording: '  Synthetic only </script>  ', valid_from: '2026-10-11', valid_to: '2026-10-12', source_note: '  Unverified note  '})) input(h, id, value);
  click(h, 'keepFact'); click(h, 'checkDraft');
}
const prepare = async h => { complete(h); await click(h, 'loadRequest'); click(h, 'checkDraft'); };
const posts = h => h.calls.filter(call => call.options.method === 'POST');
const count = db => db.db.prepare('SELECT COUNT(*) AS n FROM owner_setup_versions').get().n;

function timestampRecord(at) {
 return {schema_version:tools.SCHEMA,request_id:randomUUID(),tenant_id:'synthetic.owner.'+OWNER,owner_ref:OWNER,
  created_at:at,version:1,saved_at:at,operation_id:randomUUID(),expected_version:0,state:'UNCONFIRMED',
  draft:{schema_version:draftTools.SCHEMA,restaurant_label:'Fictional timestamp café',priority:'lunch',
   facts:[{category:'hours',wording:'Fictional only',valid_from:'2026-10-11',valid_to:'2026-10-12',source_note:'',status:'UNCONFIRMED'}]}};
}
test('canonical extreme timestamps load and remain editable without Date range errors',async()=>{
 const at=Number.MAX_SAFE_INTEGER-1,record=timestampRecord(at);
 assert.equal(tools.record(record,OWNER).created_at,at);
 const h=harness({handler:async()=>Response.json({schema_version:tools.SCHEMA,synthetic:true,request:record,operation:null})});
 complete(h);await click(h,'loadRequest');
 assert.equal(h.elements.serverState.textContent,'Server save: confirmed');
 assert.ok(text(h.elements.savedRequest).includes('Created: '+at+' milliseconds since Unix epoch · saved: '+at+' milliseconds since Unix epoch'));
 input(h,'priority','dinner');click(h,'checkDraft');
 assert.equal(h.elements.priority.value,'dinner');assert.equal(h.elements.saveRequest.disabled,false);
 assert.match(text(h.elements.savedRequest),/UNCONFIRMED/);assert.match(text(h.elements.savedRequest),/tab edits differ/);
 assert.equal(posts(h).length,0);
});
test('ordinary saved timestamps retain ISO rendering',async()=>{
 const at=1791696000000,record=timestampRecord(at),iso=new Date(at).toISOString();
 const h=harness({handler:async()=>Response.json({schema_version:tools.SCHEMA,synthetic:true,request:record,operation:null})});
 await click(h,'loadRequest');assert.ok(text(h.elements.savedRequest).includes('Created: '+iso+' · saved: '+iso));
});
test('invalid saved timestamps stay rejected before canonical rendering',async()=>{
 for(const at of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER]){
  const record=timestampRecord(at),h=harness({handler:async()=>Response.json({schema_version:tools.SCHEMA,synthetic:true,request:record,operation:null})});
  await click(h,'loadRequest');assert.equal(h.elements.serverState.textContent,'Server save: unknown');
  assert.doesNotMatch(text(h.elements.savedRequest),/Canonical synthetic request/);assert.equal(posts(h).length,0);
 }
});

test('default page clearly disables server save/load without any automatic network access', () => {
  const h = harness({enabled: false}); complete(h);
  assert.equal(h.elements.saveRequest.disabled, true); assert.equal(h.elements.loadRequest.disabled, true);
  assert.match(h.elements.serverMessage.textContent, /Server saving is disabled/);
  click(h, 'saveRequest'); click(h, 'loadRequest'); assert.equal(h.calls.length, 0);
  assert.equal(h.elements.draftState.textContent, 'Draft complete');
});
test('one explicit save reads back the same canonical record; edit/update keeps creation and history', async t => {
  const b = backend(t), h = harness(b); await prepare(h); await click(h, 'saveRequest');
  assert.equal(posts(h).length, 1); assert.equal(count(b.db), 1); assert.equal(h.elements.serverState.textContent, 'Server save: confirmed');
  assert.match(text(h.elements.savedRequest), /version 1/); assert.match(text(h.elements.savedRequest), /  Synthetic only <\/script>  /);
  assert.match(text(h.elements.savedRequest), /UNCONFIRMED/); assert.equal(h.store.has(tools.pendingKey(OWNER)), false);
  const first = (await b.service.read(OWNER)).request;
  input(h, 'priority', 'dinner'); assert.match(text(h.elements.savedRequest), /tab edits differ/);
  click(h, 'checkDraft'); await click(h, 'saveRequest');
  const second = (await b.service.read(OWNER)).request;
  assert.equal(second.version, 2); assert.equal(second.request_id, first.request_id); assert.equal(second.created_at, first.created_at);
  assert.equal(second.draft.priority, 'dinner'); assert.equal(count(b.db), 2);
});
test('first Save only loads existing state; another review is required before sending', async t => {
  const b = backend(t), h = harness(b); complete(h); await click(h, 'saveRequest');
  assert.equal(posts(h).length, 0); assert.equal(h.elements.saveRequest.disabled, true);
  assert.match(h.elements.serverMessage.textContent, /Review your draft once more/);
  click(h, 'checkDraft'); await click(h, 'saveRequest'); assert.equal(posts(h).length, 1);
});
test('repeated clicks while pending send once; later edits are kept rather than overwritten by acknowledgement', async t => {
  const b = backend(t), h = harness(b); await prepare(h);
  const transport = h.transport.run; let release;
  h.transport.run = async (path, options) => { if (options.method === 'POST') await new Promise(resolve => { release = resolve; }); return transport(path, options); };
  const saving = click(h, 'saveRequest'); await click(h, 'saveRequest');
  assert.equal(posts(h).length, 1); assert.equal(h.elements.serverState.textContent, 'Server save: pending');
  input(h, 'priority', 'weekend'); release(); await saving;
  assert.equal(h.elements.priority.value, 'weekend'); assert.equal((await b.service.read(OWNER)).request.draft.priority, 'lunch');
  assert.match(text(h.elements.savedRequest), /tab edits differ/); assert.equal(h.elements.saveRequest.disabled, true);
});
test('lost HTTP acknowledgement reconciles matching operation and never posts another', async t => {
  const b = backend(t), h = harness(b); await prepare(h);
  const transport = h.transport.run;
  h.transport.run = async (path, options) => { const response = await transport(path, options); if (options.method === 'POST') throw Error('ack lost'); return response; };
  await click(h, 'saveRequest'); assert.equal(posts(h).length, 1); assert.equal(count(b.db), 1);
  assert.equal(h.elements.serverState.textContent, 'Server save: confirmed'); assert.match(h.calls.at(-1).path, /operation_id=/);
});
test('inaccessible reconciliation remains unknown across reload; exact pending operation recovers without duplicate', async t => {
  const b = backend(t), h = harness(b); await prepare(h); const transport = h.transport.run;
  h.transport.run = async (path, options) => { if (options.method === 'POST') await transport(path, options); throw Error('inaccessible'); };
  await click(h, 'saveRequest'); assert.equal(h.elements.serverState.textContent, 'Server save: unknown');
  assert.equal(h.elements.saveRequest.disabled, true); const pendingRaw = h.store.get(tools.pendingKey(OWNER)); assert.ok(pendingRaw);
  input(h, 'priority', 'catering'); const next = harness({...b, store: h.store});
  assert.equal(next.elements.priority.value, 'catering'); assert.equal(next.elements.serverState.textContent, 'Server save: unknown');
  assert.equal(next.calls.length, 0); await click(next, 'reconcileRequest');
  assert.equal(next.elements.serverState.textContent, 'Server save: confirmed'); assert.equal(posts(next).length, 0); assert.equal(count(b.db), 1);
  assert.match(text(next.elements.savedRequest), /tab edits differ/);
});
test('precommit failure retains exact body and operation for explicit retry; local edits are never folded into it', async t => {
  const b = backend(t), h = harness(b); await prepare(h); b.db.failAt = 1;
  await click(h, 'saveRequest'); assert.equal(h.elements.serverState.textContent, 'Server save: unknown'); assert.equal(count(b.db), 0);
  const firstBody = posts(h)[0].options.body; input(h, 'priority', 'weekday'); await click(h, 'retryRequest');
  assert.equal(posts(h)[1].options.body, firstBody); assert.equal(count(b.db), 1); assert.equal(h.elements.priority.value, 'weekday');
  assert.equal((await b.service.read(OWNER)).request.draft.priority, 'lunch');
});
test('stale tabs conflict with one winning update; loser retains edits and must reload/review', async t => {
  const b = backend(t), a = harness(b), loser = harness(b); await prepare(a); await click(a, 'saveRequest');
  await prepare(loser); input(a, 'priority', 'dinner'); click(a, 'checkDraft'); await click(a, 'saveRequest');
  input(loser, 'priority', 'weekend'); click(loser, 'checkDraft'); await click(loser, 'saveRequest');
  assert.equal(loser.elements.serverState.textContent, 'Server save: conflict'); assert.equal(loser.elements.priority.value, 'weekend');
  assert.equal(count(b.db), 2); assert.equal(loser.elements.saveRequest.disabled, true);
  await click(loser, 'loadRequest'); assert.match(text(loser.elements.savedRequest), /priority: dinner/);
  assert.equal(loser.elements.priority.value, 'weekend'); click(loser, 'checkDraft'); await click(loser, 'saveRequest'); assert.equal(count(b.db), 3);
});
test('bad acknowledgement never displays canonical data or invents a successful save', async t => {
  const b = backend(t), h = harness(b); await prepare(h); const transport = h.transport.run;
  h.transport.run = async (path, options) => {
    const response = await transport(path, options), value = await response.json();
    if (value.operation) value.operation.draft.priority = 'catering';
    return Response.json(value);
  };
  await click(h, 'saveRequest'); assert.equal(h.elements.serverState.textContent, 'Server save: unknown');
  assert.doesNotMatch(text(h.elements.savedRequest), /Canonical synthetic request/); assert.equal(count(b.db), 1);
  h.transport.run = transport; await click(h, 'reconcileRequest'); assert.equal(h.elements.serverState.textContent, 'Server save: confirmed');
});
test('pending token storage failure prevents sending while the tab editor remains usable', async t => {
  const b = backend(t), h = harness({...b, failures: {pendingWrite: true}}); await prepare(h); await click(h, 'saveRequest');
  assert.equal(posts(h).length, 0); assert.equal(count(b.db), 0); assert.match(h.elements.serverMessage.textContent, /nothing was sent/);
  input(h, 'priority', 'weekday'); click(h, 'checkDraft'); assert.equal(h.elements.draftState.textContent, 'Draft complete');
});
test('corrupt or wrong-owner pending bytes are retained and cannot be submitted', async t => {
  const b = backend(t);
  for (const raw of ['{', JSON.stringify({schema_version: tools.SCHEMA, owner_ref: 'b'.repeat(64), command: {}})]) {
    const store = new Map([[tools.pendingKey(OWNER), raw]]), h = harness({...b, store});
    complete(h); await click(h, 'saveRequest'); assert.equal(posts(h).length, 0); assert.equal(store.get(tools.pendingKey(OWNER)), raw);
    assert.equal(h.elements.serverState.textContent, 'Server save: unknown');
  }
});
test('tab reset/cancel never deletes server history; removal failure only leaves a reconcilable retry copy', async t => {
  const b = backend(t), h = harness(b); await prepare(h); h.failures.remove = true; await click(h, 'saveRequest');
  assert.equal(h.elements.serverState.textContent, 'Server save: confirmed'); assert.match(h.elements.serverMessage.textContent, /could not be removed/);
  click(h, 'resetDraft'); click(h, 'cancelReset'); click(h, 'confirmReset'); assert.equal(h.elements.restaurantLabel.value, '  Fictional café  ');
  click(h, 'resetDraft'); click(h, 'confirmReset'); assert.equal(h.elements.restaurantLabel.value, ''); assert.equal(count(b.db), 1);
  assert.match(text(h.elements.savedRequest), /Canonical synthetic request/);
  const again = harness({...b, store: h.store}); await click(again, 'reconcileRequest'); assert.equal(count(b.db), 1); assert.equal(posts(again).length, 0);
});
test('pagehide fences late responses and mutation controls; pending token survives for fresh owner page', async t => {
  const b = backend(t), h = harness(b); await prepare(h); const transport = h.transport.run; let release;
  h.transport.run = async (path, options) => { if (options.method === 'POST') await new Promise(resolve => { release = resolve; }); return transport(path, options); };
  const saving = click(h, 'saveRequest'); h.events.pagehide(); release(); await saving;
  assert.equal(h.elements.restaurantLabel.value, ''); assert.doesNotMatch(text(h.elements.savedRequest), /Canonical synthetic request/);
  await click(h, 'retryRequest'); assert.equal(posts(h).length, 1); assert.ok(h.store.has(tools.pendingKey(OWNER)));
  const again = harness({...b, store: h.store}); await click(again, 'reconcileRequest'); assert.equal(again.elements.serverState.textContent, 'Server save: confirmed');
});
test('denied adapter leaves draft intact and never claims saved', async t => {
  const b = backend(t), h = harness(b); await prepare(h); h.transport.run = async () => Response.json({error: 'owner_request_denied'}, {status: 403});
  await click(h, 'saveRequest'); assert.equal(h.elements.restaurantLabel.value, '  Fictional café  ');
  assert.equal(h.elements.serverState.textContent, 'Server save: unknown'); assert.equal(count(b.db), 0);
});

test('reset while unknown does not discard pending operation or accidentally send a replacement', async t => {
  const b = backend(t), h = harness(b); await prepare(h); const transport = h.transport.run;
  h.transport.run = async () => { throw Error('inaccessible'); }; await click(h, 'saveRequest');
  const pending = h.store.get(tools.pendingKey(OWNER)); click(h, 'resetDraft'); click(h, 'confirmReset');
  assert.equal(h.store.get(tools.pendingKey(OWNER)), pending); assert.equal(h.elements.restaurantLabel.value, '');
  h.transport.run = transport; await click(h, 'retryRequest'); assert.equal(count(b.db), 1);
  assert.equal(h.elements.restaurantLabel.value, ''); assert.match(text(h.elements.savedRequest), /tab edits differ/);
});
test('operation readback after a later update reports conflict without replacing local edits', async t => {
  const b = backend(t), h = harness(b); await prepare(h); const transport = h.transport.run;
  h.transport.run = async (path, options) => { if (options.method === 'POST') await transport(path, options); throw Error('inaccessible'); };
  await click(h, 'saveRequest'); const first = (await b.service.read(OWNER)).request;
  await b.service.save(OWNER, {operation_id: randomUUID(), request_id: first.request_id, expected_version: 1, draft: {...first.draft, priority: 'dinner'}});
  h.transport.run = transport; await click(h, 'reconcileRequest');
  assert.equal(h.elements.serverState.textContent, 'Server save: conflict'); assert.match(h.elements.serverMessage.textContent, /saved as version 1/);
  assert.match(text(h.elements.savedRequest), /version 2/); assert.equal(h.elements.priority.value, 'lunch'); assert.equal(h.elements.saveRequest.disabled, true);
});
test('loaded binding remains stable even after a conflict; a different binding cannot silently replace it', async t => {
  const b = backend(t), h = harness(b); await prepare(h); await click(h, 'saveRequest');
  const first = (await b.service.read(OWNER)).request;
  await b.service.save(OWNER, {operation_id: randomUUID(), request_id: first.request_id, expected_version: 1, draft: {...first.draft, priority: 'dinner'}});
  input(h, 'priority', 'weekend'); click(h, 'checkDraft'); await click(h, 'saveRequest');
  assert.equal(h.elements.serverState.textContent, 'Server save: conflict');
  const transport = h.transport.run;
  h.transport.run = async (path, options) => { const value = await (await transport(path, options)).json(); value.request.request_id = randomUUID(); return Response.json(value); };
  await click(h, 'loadRequest'); assert.equal(h.elements.serverState.textContent, 'Server save: unknown');
  assert.match(text(h.elements.savedRequest), new RegExp(first.request_id)); assert.equal(h.elements.priority.value, 'weekend');
});

test('R1: missing operation evidence never displays confirmed canonical state', async t => {
  const b = backend(t), h = harness(b), id = randomUUID(), op = randomUUID(), at = 1791696000000;
  const draft = {schema_version: draftTools.SCHEMA, restaurant_label: 'Synthetic incomplete record', priority: 'lunch',
    facts: [{category: 'hours', wording: 'Synthetic only', valid_from: '2026-10-11', valid_to: '2026-10-12', source_note: '', status: 'UNCONFIRMED'}]};
  const record = {schema_version: tools.SCHEMA, request_id: id, tenant_id: 'synthetic.owner.' + OWNER, owner_ref: OWNER,
    created_at: at, version: 1, saved_at: at, operation_id: op, expected_version: 0, draft, state: 'UNCONFIRMED'};
  b.db.db.prepare('INSERT INTO owner_setup_requests VALUES(?,?,?,?)').run(id, record.tenant_id, OWNER, at);
  b.db.db.prepare('INSERT INTO owner_setup_versions VALUES(?,?,?,?,?)').run(id, 1, op, at, JSON.stringify(record));
  await prepare(h); assert.equal(h.elements.serverState.textContent, 'Server save: unknown');
  assert.doesNotMatch(text(h.elements.savedRequest), /Canonical synthetic request/);
  assert.equal(h.elements.restaurantLabel.value, '  Fictional café  ');
});
for (const field of ['priority', 'operation_id', 'saved_at']) test('R2: known immutable version rejects changed ' + field + ' and preserves exact prior snapshot', async t => {
  const b = backend(t), h = harness(b); await prepare(h); await click(h, 'saveRequest');
  input(h, 'priority', 'dinner'); click(h, 'checkDraft'); await click(h, 'saveRequest');
  const before = text(h.elements.savedRequest), original = h.transport.run;
  input(h, 'priority', 'weekend');
  h.transport.run = async (path, options) => {
    const value = await (await original(path, options)).json();
    if (field === 'priority') value.request.draft.priority = 'catering';
    else if (field === 'operation_id') value.request.operation_id = randomUUID();
    else value.request.saved_at += 100;
    return Response.json(value);
  };
  await click(h, 'loadRequest'); assert.equal(h.elements.serverState.textContent, 'Server save: unknown');
  assert.ok(text(h.elements.savedRequest).startsWith(before)); assert.match(text(h.elements.savedRequest), /priority: dinner/);
  assert.equal(h.elements.priority.value, 'weekend'); assert.equal(h.elements.saveRequest.disabled, true);
  const sent = posts(h).length; click(h, 'checkDraft'); await click(h, 'saveRequest');
  assert.equal(posts(h).length, sent, 'failed consistency read must fence new writes');
  h.transport.run = original; await click(h, 'loadRequest');
  assert.equal(h.elements.serverState.textContent, 'Server save: confirmed'); assert.match(text(h.elements.savedRequest), /priority: dinner/);
});
