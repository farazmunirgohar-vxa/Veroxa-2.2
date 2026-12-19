// Embedded source-only client; network tests use an imported handler with disposable SQLite.
export function ownerRequestClient(tools, owner, config) {
  const $ = id => document.getElementById(id);
  const key = tools.pendingKey(owner);
  const verifiedVersions = new Map();
  let saved, pending = null, busy = false, stopped = false, damaged = false, mustLoad = true;
  let state = config.enabled ? 'not loaded' : 'unavailable';
  let message = config.enabled ? 'No server record loaded. Loading will not replace your tab draft.'
    : 'Server saving is disabled in this source-only candidate. The tab draft still works. No restaurant membership is configured.';
  const line = (parent, value) => { const node = document.createElement('p'); node.textContent = value; parent.append(node); };
  function timestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) + ' milliseconds since Unix epoch' : date.toISOString();
  }
  function render() {
    $('serverState').textContent = 'Server save: ' + state;
    $('serverMessage').textContent = message;
    $('saveRequest').disabled = !config.enabled || busy || Boolean(pending) || damaged || !config.isReviewed() || config.isEditing();
    $('loadRequest').disabled = !config.enabled || busy || Boolean(pending);
    $('reconcileRequest').hidden = !pending; $('reconcileRequest').disabled = busy || !config.enabled;
    $('retryRequest').hidden = !pending; $('retryRequest').disabled = busy || !config.enabled;
    $('savedRequest').replaceChildren();
    if (saved) {
      line($('savedRequest'), 'Canonical synthetic request: ' + saved.request_id + ' · version ' + saved.version);
      line($('savedRequest'), 'Created: ' + timestamp(saved.created_at) + ' · saved: ' + timestamp(saved.saved_at));
      line($('savedRequest'), 'All saved proposals are UNCONFIRMED. This is a verified server readback, not verified business truth.');
      line($('savedRequest'), 'Synthetic restaurant: ' + saved.draft.restaurant_label + ' · priority: ' + saved.draft.priority);
      for (const fact of saved.draft.facts) line($('savedRequest'), fact.category + ': ' + fact.wording + ' · ' + fact.valid_from
        + ' to ' + fact.valid_to + ' · supplied, unverified source note: ' + fact.source_note);
      if (JSON.stringify(saved.draft) !== JSON.stringify(config.getDraft())) line($('savedRequest'), 'Your tab edits differ from this saved version and have not been saved to the server.');
    } else line($('savedRequest'), saved === null ? 'No saved synthetic request was found in the last successful read.' : 'No canonical record has been verified.');
  }
  const removePending = () => {
    pending = null;
    try { sessionStorage.removeItem(key); }
    catch { message += ' The tab retry copy could not be removed; a reload may reconcile that same operation again.'; }
  };
  async function call(path, input) {
    const response = await fetch('/api/owner-setup' + path, input ? {method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: {'Content-Type': 'application/json', 'X-Demo-Intent': 'synthetic-demo'}, body: JSON.stringify(input)}
      : {credentials: 'same-origin', cache: 'no-store'});
    if (!response.ok) { const error = new Error('Server request failed'); error.status = response.status;
      try { error.code = (await response.json()).error; } catch { /* An unreadable response proves no result. */ }
      throw error;
    }
    return tools.envelope(await response.json(), owner);
  }
  function checkSnapshot(value, current = false) {
    const known = verifiedVersions.get(value.version);
    if ((saved && (!tools.sameBinding(saved, value) || (current && value.version < saved.version)))
      || (known && JSON.stringify(known) !== JSON.stringify(value))) throw new Error('Changed immutable server snapshot.');
  }
  function accept(value, operation) {
    if (!tools.matches(value.operation, operation)) throw new Error('Save acknowledgement does not match the exact operation.');
    checkSnapshot(value.request, true); checkSnapshot(value.operation);
    verifiedVersions.set(value.request.version, value.request); verifiedVersions.set(value.operation.version, value.operation);
    saved = value.request; mustLoad = false;
    state = saved.version === value.operation.version ? 'confirmed' : 'conflict';
    message = 'Operation saved as version ' + value.operation.version + '. All proposals remain unconfirmed.';
    if (state === 'conflict') { message += ' A newer version is shown. Review it before saving more changes.'; config.requireReview(); }
    removePending();
  }
  async function reconcile() {
    if (!pending) return;
    const operation = pending;
    try {
      const value = await call('?operation_id=' + operation.operation_id);
      if (stopped) return;
      if (value.operation) accept(value, operation);
      else { state = 'unknown'; message = 'No matching operation was found in this read. The outcome is still unknown; retry only this same operation.'; }
    } catch {
      if (!stopped) { state = 'unknown'; message = 'The save outcome could not be verified. Your edits and exact retry operation are retained. Check again or retry the same operation.'; }
    }
  }
  async function sendPending() {
    const operation = pending;
    try {
      const value = await call('', operation);
      if (!stopped) accept(value, operation);
    } catch (error) {
      if (stopped) return;
      if (error.code === 'owner_request_version_conflict' && error.status === 409) {
        state = 'conflict'; message = 'Another version won. Your tab edits are retained. Load the saved request, compare it, and review before saving again.';
        removePending(); config.requireReview();
        // Force a fresh read before any new edit may target a version.
        mustLoad = true;
      } else {
        state = error.status === 403 ? 'unavailable' : 'unknown';
        message = 'No save has been confirmed. Your exact operation and tab edits are retained.';
        await reconcile();
      }
    }
  }
  async function run(action) {
    if (!config.enabled || busy || stopped) return;
    busy = true; state = 'pending'; message = 'Waiting for verified server readback. Your tab edits remain separate.'; render();
    try { await action(); }
    catch { if (!stopped) { state = 'unknown'; mustLoad = true; config.requireReview();
      message = 'Server state is unknown. No new canonical save has been verified; your tab edits and prior verified snapshot are retained.'; } }
    finally { busy = false; if (!stopped) render(); }
  }
  async function load() {
    const value = await call('');
    if (stopped) return;
    if (value.operation !== null || (saved && !value.request)) throw new Error('Invalid current readback.');
    if (value.request) { checkSnapshot(value.request, true); verifiedVersions.set(value.request.version, value.request); }
    saved = value.request; mustLoad = false;
    state = saved ? 'confirmed' : 'not saved';
    message = saved ? 'Saved request loaded. Compare it with your tab edits, then review the draft before an update.' : 'No server request exists for this synthetic owner. Your tab draft has not been submitted.';
    config.requireReview();
  }
  $('loadRequest').onclick = () => { if (!pending) return run(load); };
  $('reconcileRequest').onclick = () => { if (pending) return run(reconcile); };
  $('retryRequest').onclick = () => { if (pending) return run(sendPending); };
  $('saveRequest').onclick = () => {
    if (pending || damaged || !config.isReviewed() || config.isEditing()) return;
    return run(async () => {
      // Require an explicit current-record load before a create/update. Never silently rebase edits.
      if (mustLoad) { await load(); message += ' Review your draft once more before Save.'; return; }
      const operation = tools.command({operation_id: crypto.randomUUID(), request_id: saved?.request_id ?? null,
        expected_version: saved?.version ?? 0, draft: config.getDraft()});
      try { sessionStorage.setItem(key, tools.encodePending(owner, operation)); }
      catch { state = 'not saved'; message = 'The retry key could not be saved in this tab, so nothing was sent. Your draft is still editable.'; return; }
      pending = operation; await sendPending();
    });
  };
  if (config.enabled) {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw !== null) { pending = tools.decodePending(owner, raw); state = 'unknown'; message = 'An earlier operation needs reconciliation. Check its saved result before starting another save.'; }
    } catch { damaged = true; state = 'unknown'; message = 'The tab retry state is unavailable or invalid. Saving is blocked to avoid an uncertain duplicate; the draft editor still works.'; }
  }
  render();
  return {render, suspend() { stopped = true; saved = undefined; pending = null; verifiedVersions.clear(); state = 'unknown'; message = 'Return through sign-in to load saved requests.'; render(); }};
}
