import {createDraftTools, draftTools} from './onboarding-draft.mjs';
import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {createTeamRequestTools} from './team-request-contract.mjs';

// This browser client holds only an in-memory last-read snapshot, never authority.
function teamRequestClient(owners, tools, team, initial, unavailable) {
  const $ = id => document.getElementById(id);
  let admitted = Boolean(initial), scope = initial?.scope ?? null, last = initial?.request ?? null;
  let busy = false, suspended = false, epoch = 0;
  let state = admitted ? (last ? 'Saved request' : 'No saved request') : (unavailable === 'denied' ? 'Access unavailable' : 'Read unavailable');
  let message = admitted ? 'Read when this page loaded. Refresh to check for changes.'
    : (unavailable === 'denied' ? 'Synthetic Team reading is disabled or this identity is not admitted. Reload the page to check access.'
      : 'The saved request could not be verified. Nothing is displayed as empty or current. Reload the page to try again.');
  initial = null;
  function line(parent, tag, text) {
    const node = document.createElement(tag); node.textContent = text; parent.append(node); return node;
  }
  function timestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) + ' milliseconds since Unix epoch' : date.toISOString();
  }
  function render() {
    $('teamState').textContent = state; $('teamMessage').textContent = message;
    $('refreshTeamRequest').disabled = !admitted || busy || suspended;
    const container = $('teamRequest'); container.replaceChildren();
    if (!last) {
      if (admitted && !suspended) line(container, 'p', 'No canonical request was present at the last verified read.');
      return;
    }
    line(container, 'h2', 'Owner request · version ' + last.version);
    const metadata = line(container, 'div', ''); metadata.className = 'binding';
    line(metadata, 'p', 'Request ID: ' + last.request_id);
    line(metadata, 'p', 'Synthetic tenant: ' + last.tenant_id);
    line(metadata, 'p', 'Original Owner: ' + last.owner_ref);
    line(metadata, 'p', 'Created: ' + timestamp(last.created_at));
    line(metadata, 'p', 'Saved: ' + timestamp(last.saved_at));
    line(metadata, 'p', 'Operation: ' + last.operation_id + ' · previous version ' + last.expected_version);
    const packageLink = line(metadata, 'a', 'Read the saved request and its attachment receipts');
    packageLink.href = '/team/package?request_id=' + encodeURIComponent(last.request_id);
    line(container, 'h3', 'UNCONFIRMED · supplied by Owner');
    line(container, 'p', 'Synthetic restaurant label: ' + last.draft.restaurant_label);
    line(container, 'p', 'Priority: ' + last.draft.priority);
    const facts = line(container, 'ol', '');
    last.draft.facts.forEach((fact, index) => {
      const item = line(facts, 'li', '');
      line(item, 'h3', 'Fact ' + (index + 1) + ' · UNCONFIRMED');
      line(item, 'p', 'Category: ' + fact.category);
      line(item, 'p', 'Exact wording: ' + fact.wording);
      line(item, 'p', 'Applies from ' + fact.valid_from + ' (inclusive) to ' + fact.valid_to + ' (exclusive), UTC.');
      line(item, 'p', 'Supplied source note: ' + (fact.source_note || 'None') + '. This is supplied text, not verified evidence.');
    });
  }
  $('refreshTeamRequest').onclick = async () => {
    if (!admitted || busy || suspended) return;
    busy = true; const ticket = ++epoch;
    state = 'Loading'; message = 'Checking for changes. Showing the last checked copy, if any.'; render();
    try {
      const response = await fetch('/api/team-owner-request', {method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error'});
      if (suspended || ticket !== epoch) return;
      if (response.status === 401 || response.status === 403) {
        admitted = false; last = null; scope = null;
        state = 'Access unavailable'; message = 'Access could not be confirmed. The previous copy was cleared. Reload the page to check access.';
        return;
      }
      if (!response.ok) throw Error('Read unavailable');
      const value = tools.envelope(await response.json(), team, scope);
      if (suspended || ticket !== epoch) return;
      const next = value.request;
      if (last && (!next || !owners.sameBinding(last, next) || next.version < last.version || next.saved_at < last.saved_at
        || (next.version === last.version && JSON.stringify(next) !== JSON.stringify(last)))) throw Error('Inconsistent saved record');
      last = next; state = last ? 'Saved request' : 'No saved request';
      message = 'Read received at ' + new Date().toISOString() + '. Refresh to check for changes.';
    } catch {
      if (suspended || ticket !== epoch) return;
      state = last ? 'Stale copy' : 'Read unavailable';
      message = last ? 'Last checked copy; freshness unverified. The latest read failed validation or was unavailable. Refresh to try again.'
        : 'The latest read could not be verified. This does not establish an empty request. Refresh to try again.';
    } finally {
      if (!suspended && ticket === epoch) { busy = false; render(); }
    }
  };
  window.addEventListener('pagehide', () => {
    suspended = true; admitted = false; busy = false; epoch++; last = null; scope = null;
    state = 'Page inactive'; message = 'Return through a fresh server-authorized page.'; render();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload(); });
  render();
}

export function renderTeamRequestPage(team, nonce, initial = null, unavailable = 'denied') {
  const owners = createOwnerRequestTools(draftTools), tools = createTeamRequestTools(owners);
  owners.ownerRef(team);
  if (typeof nonce !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(nonce)) throw Error('Invalid nonce');
  if (initial) {
    initial = tools.envelope(initial, team);
  }
  const encode = value => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
  const reason = unavailable === 'unavailable' ? 'unavailable' : 'denied';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Owner request · Synthetic Team</title><style>
*{box-sizing:border-box}body{margin:0;background:#f5f4f0;color:#182222;font:16px/1.6 system-ui,sans-serif}main{max-width:880px;margin:auto;padding:32px 20px 64px}header{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.brand{font-size:26px;font-weight:750}.tag{font-size:14px;color:#435757}h1{font-size:clamp(30px,6vw,48px);line-height:1.15;margin:32px 0 16px}h2{font-size:24px}h3{font-size:17px}.notice{padding:18px;border-left:4px solid #466666;background:#e9eeee;margin:24px 0}.card{background:white;border:1px solid #d0d9d5;border-radius:14px;padding:24px;margin:20px 0}.binding{font-size:13px;color:#405454;overflow-wrap:anywhere}#teamRequest p{white-space:pre-wrap;overflow-wrap:anywhere}li{padding:0 0 16px 8px}button{font:inherit;font-weight:650;border:0;border-radius:9px;background:#153e3a;color:white;padding:12px 22px;min-height:48px;cursor:pointer}button:disabled{opacity:.5;cursor:default}button:focus-visible{outline:3px solid #bd7527;outline-offset:4px}footer{font-size:13px;color:#495b5a}#teamState{font-weight:700}
</style></head><body><main><header><span class="brand">veroxa.</span><span class="tag">Synthetic Team · read only</span></header><h1>One Owner request.<br>The same saved record.</h1><p>The restaurant remains the owner of its business truth.</p><div class="notice"><strong>UNCONFIRMED facts only.</strong> This private synthetic view reads the canonical Owner request. It cannot edit facts, confirm truth, make review decisions, approve Ready, or publish.</div><section class="card" aria-label="Read status"><div id="teamState" role="status" aria-live="polite">Loading saved view…</div><p id="teamMessage">Checking the server-provided view.</p><button type="button" id="refreshTeamRequest"${initial ? '' : ' disabled'}>Refresh</button></section><section class="card" id="teamRequest" aria-label="Canonical Owner request"></section><footer>This is a bounded synthetic read capability. Source and emulated tests do not establish hosted membership, browser acceptance, production durability or live synchronization.</footer></main><script nonce="${nonce}">
const owners = (${createOwnerRequestTools.toString()})((${createDraftTools.toString()})());
(${teamRequestClient.toString()})(owners, (${createTeamRequestTools.toString()})(owners), ${encode(team)}, ${encode(initial)}, ${encode(reason)});
</script></body></html>`;
}
