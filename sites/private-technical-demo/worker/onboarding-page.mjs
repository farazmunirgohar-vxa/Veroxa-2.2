import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {ownerRequestClient} from './owner-request-client.mjs';
import {createDraftTools, draftTools} from './onboarding-draft.mjs';

// Tab editing remains independent of the explicitly gated canonical request client.
function ownerDraftClient(tools, owner, requestTools, requestClientFactory, enabled) {
  let requestClient;
  const $ = id => document.getElementById(id);
  const key = tools.storageKey(owner);
  let draft = tools.emptyDraft(), editing = null, checked = false, suspended = false;
  let storageMessage = 'Nothing saved yet. This draft starts empty.';
  const factFields = ['category', 'wording', 'valid_from', 'valid_to', 'source_note'];
  function line(parent, tag, content) {
    const node = document.createElement(tag); node.textContent = content; parent.append(node); return node;
  }
  function writeStorage() {
    try {
      sessionStorage.setItem(key, tools.encode(owner, draft));
      storageMessage = 'Saved in this tab for this signed-in owner only. This is a convenience copy.';
    } catch {
      storageMessage = 'Not saved in this tab. The editor still works; changes may be lost when you leave. An older copy may remain.';
    }
  }
  function closeEditor() {
    editing = null; $('factEditor').hidden = true; $('factError').textContent = '';
    for (const field of factFields) $(field).value = '';
  }
  function invalidate() {
    checked = false; $('resetPrompt').hidden = true; $('notice').textContent = '';
  }
  function render() {
    const result = tools.completeness(draft);
    const complete = checked && result.complete && !editing;
    $('draftState').textContent = complete ? 'Draft complete' : 'Draft incomplete';
    $('factState').textContent = 'All facts are UNCONFIRMED.';
    $('storageStatus').textContent = storageMessage + (editing ? ' Fact editor changes are not saved until you choose Keep fact proposal.' : '');
    $('missing').replaceChildren();
    for (const message of result.missing) line($('missing'), 'li', message);
    if (editing) line($('missing'), 'li', 'Keep or cancel the open fact editor.');
    else if (result.complete && !checked) line($('missing'), 'li', 'Review the current draft.');
    else if (complete) line($('missing'), 'li', 'No required fields are missing. Facts still need a separate confirmation process.');
    $('reviewSummary').replaceChildren();
    line($('reviewSummary'), 'p', 'Synthetic restaurant: ' + (draft.restaurant_label || 'Not entered'));
    line($('reviewSummary'), 'p', 'One priority: ' + (draft.priority || 'Not selected'));
    $('facts').replaceChildren();
    draft.facts.forEach((fact, index) => {
      const item = line($('facts'), 'li', '');
      line(item, 'h3', 'Fact ' + (index + 1) + ' · UNCONFIRMED');
      line(item, 'p', 'Category: ' + (fact.category.replaceAll('_', ' ') || 'Missing'));
      line(item, 'p', 'Exact wording: ' + (fact.wording || 'Missing'));
      line(item, 'p', 'Applies from ' + (fact.valid_from || 'Missing') + ' (inclusive) to ' + (fact.valid_to || 'Missing') + ' (exclusive), UTC.');
      line(item, 'p', 'Supplied source note: ' + (fact.source_note || 'None') + '. This is supplied text, not verified evidence.');
      const actions = line(item, 'div', ''); actions.className = 'actions';
      const edit = line(actions, 'button', 'Edit fact ' + (index + 1)); edit.type = 'button'; edit.disabled = Boolean(editing);
      edit.onclick = () => { if (!suspended && draft.facts[index] === fact) openEditor(index); };
      const remove = line(actions, 'button', 'Remove fact ' + (index + 1)); remove.type = 'button'; remove.className = 'secondary'; remove.disabled = Boolean(editing);
      remove.onclick = () => {
        if (suspended || editing || draft.facts[index] !== fact) return;
        invalidate(); draft.facts.splice(index, 1); writeStorage(); render();
      };
    });
    if (!draft.facts.length) line($('facts'), 'li', 'No fact proposals yet.');
    $('addFact').disabled = Boolean(editing) || draft.facts.length >= tools.MAX_FACTS;
    $('checkDraft').disabled = Boolean(editing);
    $('resetDraft').disabled = Boolean(editing);
    $('factCount').textContent = draft.facts.length + ' of ' + tools.MAX_FACTS + ' fact proposals';
    requestClient?.render();
  }
  function openEditor(index) {
    if (editing || suspended || (index === null && draft.facts.length >= tools.MAX_FACTS)) return;
    invalidate(); editing = {index};
    const fact = index === null ? tools.emptyFact() : draft.facts[index];
    for (const field of factFields) $(field).value = fact[field];
    $('factHeading').textContent = index === null ? 'Add a fact proposal' : 'Edit fact ' + (index + 1);
    $('factEditor').hidden = false; render(); $('category').focus();
  }
  for (const [id, field] of [['restaurantLabel', 'restaurant_label'], ['priority', 'priority']]) {
    $(id).oninput = $(id).onchange = () => {
      if (suspended) return;
      invalidate(); draft[field] = $(id).value; writeStorage(); render();
    };
  }
  for (const field of factFields) $(field).oninput = $(field).onchange = () => {
    if (suspended || !editing) return;
    invalidate(); $('factError').textContent = ''; render();
  };
  $('addFact').onclick = () => openEditor(null);
  $('keepFact').onclick = () => {
    if (suspended || !editing) return;
    let fact;
    try { fact = tools.validateFact({...Object.fromEntries(factFields.map(field => [field, $(field).value])), status: 'UNCONFIRMED'}); }
    catch (error) { $('factError').textContent = error.message; return; }
    invalidate();
    if (editing.index === null) draft.facts.push(fact); else draft.facts[editing.index] = fact;
    closeEditor(); writeStorage(); render(); $('addFact').focus();
  };
  $('cancelFact').onclick = () => {
    if (suspended || !editing) return;
    closeEditor(); invalidate(); render(); $('addFact').focus();
    $('notice').textContent = 'Fact editor changes discarded. No fact proposal was added or changed.';
  };
  $('checkDraft').onclick = () => {
    if (suspended || editing) return;
    checked = true; $('resetPrompt').hidden = true; render();
    $('notice').textContent = tools.completeness(draft).complete
      ? 'Required draft fields are complete. All facts remain unconfirmed; nothing was submitted.'
      : 'Complete the missing or invalid fields listed below.';
  };
  $('resetDraft').onclick = () => { if (!suspended && !editing) { $('resetPrompt').hidden = false; $('confirmReset').focus(); } };
  $('cancelReset').onclick = () => { $('resetPrompt').hidden = true; $('resetDraft').focus(); };
  $('confirmReset').onclick = () => {
    if (suspended || editing || $('resetPrompt').hidden) return;
    draft = tools.emptyDraft(); closeEditor(); invalidate(); $('restaurantLabel').value = ''; $('priority').value = '';
    try { sessionStorage.removeItem(key); storageMessage = 'Draft cleared from this tab for this owner. Nothing saved yet.'; }
    catch { storageMessage = 'Editor cleared, but the old tab copy could not be removed. Not saved; an older draft may return after reload.'; }
    render(); $('restaurantLabel').focus();
  };
  try {
    const raw = sessionStorage.getItem(key);
    if (raw !== null) {
      draft = tools.decode(owner, raw);
      storageMessage = 'Restored a convenience copy from this tab for this signed-in owner. Review it again.';
    }
  } catch { storageMessage = 'No saved draft was loaded. Storage is unavailable or the saved copy is invalid. The editor still works.'; }
  $('restaurantLabel').value = draft.restaurant_label; $('priority').value = draft.priority; render();
  requestClient = requestClientFactory(requestTools, owner, {enabled, getDraft: () => draft,
    isReviewed: () => checked && tools.completeness(draft).complete, isEditing: () => Boolean(editing),
    requireReview: () => { checked = false; render(); }});
  // A restored history document must obtain fresh server identity before displaying drafts.
  // This is navigation only, not a draft submission. It is tested with local event/location stubs.
  window.addEventListener('pagehide', () => {
    requestClient.suspend(); suspended = true; draft = tools.emptyDraft(); checked = false; closeEditor();
    $('restaurantLabel').value = ''; $('priority').value = ''; $('notice').textContent = '';
    storageMessage = 'Return through sign-in to restore this tab draft.'; render();
  });
  window.addEventListener('pageshow', event => { if (event.persisted || suspended) window.location.reload(); });
}

export function renderOnboardingPage(owner, nonce, serverSavingEnabled = false) {
  if (typeof serverSavingEnabled !== 'boolean') throw new Error('Invalid server capability.');
  draftTools.storageKey(owner);
  if (typeof nonce !== 'string' || !/^[a-zA-Z0-9-]+$/.test(nonce)) throw new Error('Invalid page nonce.');
  const options = values => values.map(value => `<option value="${value}">${value.replaceAll('_', ' ')}</option>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Owner setup draft · Veroxa</title><style>
:root{color-scheme:light;--ink:#163b2d;--muted:#53685b;--line:#d6e2d7;--paper:#f4f7ef;--green:#1b6248}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,sans-serif}main{max-width:1080px;margin:auto;padding:24px 20px 64px}header{display:flex;gap:18px;align-items:center;justify-content:space-between;margin-bottom:36px}.brand{font-size:25px;font-weight:750;letter-spacing:-1px}a{color:var(--green)}h1{font-size:clamp(32px,5vw,48px);line-height:1.1;letter-spacing:-1.5px;margin:12px 0 18px}h2{font-size:23px;margin:0 0 12px}h3{font-size:17px}.intro{max-width:720px}.notice{border:1px solid #decd9f;background:#fff5dc;padding:16px;border-radius:14px}.grid{display:grid;grid-template-columns:1.05fr 1fr;gap:22px;margin-top:24px}.card{background:white;border:1px solid var(--line);border-radius:18px;padding:24px;min-width:0}.step{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}label{display:block;font-size:14px;font-weight:600;margin-top:18px}input,select,button{font:inherit;min-height:48px;border:1px solid var(--line);border-radius:9px;padding:10px 12px}input,select{width:100%;background:white;color:var(--ink);margin-top:6px}button{background:var(--green);color:white;font-weight:600;cursor:pointer}button.secondary{color:var(--ink);background:white}button:disabled{opacity:.5;cursor:default}.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}.actions button{flex:1}small,.muted{color:var(--muted)}small{display:block;margin-top:8px}.status{font-size:24px;font-weight:750}#facts{padding:0;list-style:none}#facts>li{border-top:1px solid var(--line);padding:16px 0;overflow-wrap:anywhere}#factEditor{border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:18px}#factError{color:#8c3025}#missing,#reviewSummary,#storageStatus{overflow-wrap:anywhere}#notice{min-height:24px}#resetPrompt{border:1px solid #c99970;border-radius:12px;padding:14px;margin-top:14px}:focus-visible{outline:3px solid #be7e23;outline-offset:3px}[hidden]{display:none!important}footer{margin-top:24px;font-size:13px;color:var(--muted)}@media(max-width:720px){main{padding:20px 16px 44px}.grid{grid-template-columns:1fr}.card{padding:20px}.actions button{flex-basis:100%}header{align-items:flex-start}}
</style></head><body><main><header><div class="brand">veroxa.</div><nav aria-label="Demo navigation"><a href="/">Technical demo</a> · <span aria-current="page">Owner setup</span></nav></header><div class="step">Owner setup · synthetic draft</div><h1>Start with what you know.</h1><p class="intro">Give a synthetic restaurant a label, choose one priority, and collect exact fact proposals for later review. Start with empty fields. Use invented demonstration information only; no customer, personal, or real restaurant details.</p><p class="notice">This is a draft editor. All facts remain UNCONFIRMED. Completing fields does not confirm business truth, grant permissions, publish anything, or complete a restaurant pilot. Your real address, menu, prices, hours, and permissions are unknown here.</p><div class="grid"><section class="card" aria-labelledby="setupHeading"><div class="step">01 / Your draft</div><h2 id="setupHeading">A small, clear starting point</h2><label for="restaurantLabel">Synthetic restaurant label</label><input id="restaurantLabel" maxlength="80" autocomplete="off" aria-describedby="labelHelp"><small id="labelHelp">Use a fictional label, up to 80 characters.</small><label for="priority">Choose one priority</label><select id="priority"><option value="">Select a priority</option>${options(draftTools.PRIORITIES)}</select><p id="factCount" class="muted">0 of 8 fact proposals</p><button type="button" id="addFact">Add fact proposal</button><div id="factEditor" hidden><h3 id="factHeading">Add a fact proposal</h3><label for="category">Fact category</label><select id="category"><option value="">Select a category</option>${options(draftTools.CATEGORIES)}</select><label for="wording">Exact proposed wording</label><input id="wording" maxlength="128" autocomplete="off" aria-describedby="wordingHelp"><small id="wordingHelp">Up to 128 characters, preserved exactly. This is an unconfirmed proposal.</small><label for="valid_from">Applies from (inclusive)</label><input id="valid_from" type="date" min="1970-01-02" max="9999-12-30"><label for="valid_to">Applies until (exclusive)</label><input id="valid_to" type="date" min="1970-01-03" max="9999-12-31" aria-describedby="dateHelp"><small id="dateHelp">UTC calendar dates. The end must be later than the start. For one day, use the following day as the end.</small><label for="source_note">Optional source note</label><input id="source_note" maxlength="128" autocomplete="off" aria-describedby="sourceHelp"><small id="sourceHelp">Supplied text only, up to 128 characters. We do not visit links or treat this as verified evidence.</small><p id="factError" role="status" aria-live="polite"></p><div class="actions"><button type="button" id="keepFact">Keep fact proposal</button><button type="button" id="cancelFact" class="secondary">Cancel edit</button></div><small>Incomplete proposals can be kept. Invalid values must be corrected. Open editor changes are not saved.</small></div><div class="actions"><button type="button" id="checkDraft">Review draft</button><button type="button" id="resetDraft" class="secondary">Reset draft</button></div><div id="resetPrompt" hidden><p>Clear this owner's draft from this tab?</p><div class="actions"><button type="button" id="confirmReset">Clear draft</button><button type="button" id="cancelReset" class="secondary">Keep draft</button></div></div><p id="notice" role="status" aria-live="polite"></p><p id="storageStatus" role="status" aria-live="polite"></p><small>Tab-local session storage is a convenience, not durable, canonical, or synced storage. It may disappear when this tab closes. A browser-duplicated tab can start with a copied draft. Separate tabs do not sync. This does not establish restaurant membership or a tenant boundary.</small></section><section class="card" aria-labelledby="summaryHeading"><div class="step">02 / Review summary</div><h2 id="summaryHeading">Your current proposals</h2><div id="draftState" class="status" role="status" aria-live="polite">Draft incomplete</div><p id="factState">All facts are UNCONFIRMED.</p><h3>What needs attention</h3><ul id="missing"></ul><div id="reviewSummary"></div><ul id="facts"></ul></section></div><section class="card" aria-labelledby="serverHeading"><h2 id="serverHeading">Saved synthetic setup request</h2><p id="serverState" role="status" aria-live="polite">Server save: ${serverSavingEnabled ? 'not loaded' : 'unavailable'}</p><p id="serverMessage" role="status" aria-live="polite">${serverSavingEnabled ? 'Load the saved request before saving reviewed proposals.' : 'Server saving is disabled in this source-only candidate. The tab draft still works.'}</p><div class="actions"><button type="button" id="loadRequest"${serverSavingEnabled ? '' : ' disabled'}>Load saved request</button><button type="button" id="saveRequest" disabled>Save reviewed proposals</button><button type="button" id="reconcileRequest" hidden>Check same operation</button><button type="button" id="retryRequest" hidden>Retry same operation</button></div><div id="savedRequest"></div><small>Server save confirms persistence only. Every version retains the exact authored proposals and source notes as UNCONFIRMED. Reset draft clears only this tab copy; it never deletes server history.</small></section><footer>No truth confirmation, media upload, AI request, or provider publishing is available on this screen. This source-only candidate has not been verified in a browser or on a phone.</footer></main><script nonce="${nonce}">const draftTools = (${createDraftTools.toString()})(); (${ownerDraftClient.toString()})(draftTools, ${JSON.stringify(owner)}, (${createOwnerRequestTools.toString()})(draftTools), (${ownerRequestClient.toString()}), ${serverSavingEnabled});</script></body></html>`;
}
