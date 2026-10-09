import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  AUTHORITY_SCHEMA, DENIAL_CODES, INTENT_SCHEMA, IntakeDeniedError, OBSERVATION_SCHEMA,
  RIGHTS_ELIGIBILITY_SCHEMA, canonical, createIntakeService,
  sha256, validateReceipt
} from '../../product-os/intake/index.mjs';
import {ORIGINAL_SCHEMA, originalDigest, sha256 as mediaSha256}
  from '../../product-os/media/schema.mjs';
import {createSqliteIntakeStore} from '../../product-os/intake/sqlite-store.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';

const TENANT = 'restaurant.alpha';
const PURPOSE = 'media.upload';
const NOW = 2_000_000_000;
const ACTOR = Object.freeze({kind: 'human', ref_sha256: sha256('actor:alpha')});
const INTENT = Object.freeze({
  schema_version: INTENT_SCHEMA,
  purpose: PURPOSE,
  object_count: 1,
  max_object_bytes: 10_000,
  allowed_media_types: ['image/jpeg', 'image/png'],
  session_ttl_seconds: 600,
  version: 1
});

const clone = value => structuredClone(value);
const issueRequest = (overrides = {}) => ({identityEvidence: 'trusted-login', tenant_id: TENANT,
  actor: ACTOR, intent: INTENT, idempotency_key: 'issue-key-0001', now: NOW, ...overrides});
const verifyRequest = (session, overrides = {}) => ({identityEvidence: 'trusted-login',
  tenant_id: TENANT, actor: ACTOR, purpose: PURPOSE, session_id: session.session_id, slot: 1,
  expected_session_version: session.version, idempotency_key: 'verify-key-0001', now: NOW + 1,
  ...overrides});
const acceptRequest = (session, overrides = {}) => ({identityEvidence: 'trusted-login',
  tenant_id: TENANT, actor: ACTOR, purpose: PURPOSE, session_id: session.session_id,
  expected_session_version: session.version, idempotency_key: 'accept-key-0001', now: NOW + 2,
  ...overrides});

function harness(options = {}) {
  const base = options.store;
  const state = {
    authority: options.authority ?? 'allow', observation: options.observation ?? 'complete',
    media: options.media ?? 'allow', rights: options.rights ?? 'allow', ids: 0,
    verify_operation_state: null, actions: []
  };
  const tracked = base;
  const store = options.commitMode ? Object.freeze({...tracked,
    commitReceipt(input) {
      if (options.commitMode === 'unknown-before') throw Error('synthetic unknown before commit');
      if (options.commitMode === 'lost-after') {
        base.commitReceipt(input);
        throw Error('synthetic lost response');
      }
      return base.commitReceipt(input);
    }
  }) : tracked;
  const observations = new Map();
  const originals = new Map();
  function normalObservation(input) {
    const row = {
      schema_version: OBSERVATION_SCHEMA,
      tenant_id: input.tenant_id,
      session_id: input.session_id,
      slot: input.slot,
      object_id: input.object_id,
      storage_provider_id: 'synthetic.store',
      storage_object_id: `stored.object.${input.slot}`,
      storage_version: 'version.1',
      storage_locator_sha256: input.storage_locator_sha256,
      completion_state: 'complete',
      byte_length: 2048,
      media_type: 'image/jpeg',
      content_sha256: sha256(`content:${input.session_id}:${input.slot}`),
      observed_at: NOW
    };
    observations.set(input.object_id, row);
    return row;
  }
  function observeObject(input) {
    if (state.observation === 'throw') throw Error('observer unavailable');
    const normal = observations.get(input.object_id) ?? normalObservation(input);
    const row = clone(normal);
    if (state.observation === 'incomplete') row.completion_state = 'incomplete';
    if (state.observation === 'missing') row.completion_state = 'missing';
    if (state.observation === 'oversize') row.byte_length = 10_001;
    if (state.observation === 'wrong-type') row.media_type = 'audio/mpeg';
    if (state.observation === 'cross-tenant') row.tenant_id = 'restaurant.foreign';
    if (state.observation === 'substitute') row.storage_object_id = 'stored.object.substitute';
    return row;
  }
  const service = createIntakeService({
    deriveAuthority(input) {
      state.actions.push(input.action);
      if (state.authority === 'process-deny' && input.action === 'intake:process') throw Error('processing denied');
      if (state.authority === 'throw') throw Error('authority unavailable');
      const tenant = state.authority === 'cross-tenant' ? 'restaurant.foreign' : input.tenant_id;
      const principal = state.authority === 'wrong-principal' ? sha256('actor:other')
        : input.actor.ref_sha256;
      return {schema_version: AUTHORITY_SCHEMA, decision: state.authority === 'deny' ? 'deny' : 'allow',
        tenant_id: tenant, principal_kind: input.actor.kind, principal_ref_sha256: principal,
        purpose: input.purpose, authority_version: state.authority === 'changed' ? 8 : 7, source_ref_sha256: sha256(state.authority === 'changed' ? 'authority:8' : 'authority:7'),
        evaluated_at: input.now, expires_at: state.authority === 'expired' ? input.now : input.now + 100};
    },
    idFactory: {next(kind) { state.ids += 1; return `${kind}.${state.ids}`; }},
    observeObject,
    resolveMediaOriginal(input) {
      if (state.media === 'throw') throw Error('media unavailable');
      const basis = {schema_version: ORIGINAL_SCHEMA,
        tenant_id: state.media === 'cross-tenant' ? 'restaurant.foreign' : input.tenant_id,
        object_id: input.object_id,
        object_ref_sha256: mediaSha256(`${input.tenant_id}/media/${input.object_id}`),
        content_sha256: state.media === 'mismatch' ? sha256('different-content') : input.content_sha256,
        byte_length: input.byte_length, media_type: input.media_type,
        ingestion_evidence_ref_sha256: sha256(`ingestion:${input.object_id}`), version: 1,
        recorded_at: NOW};
      const original = {...basis, original_ref_sha256: originalDigest(basis)};
      originals.set(input.object_id, clone(original));
      return original;
    },
    resolveRightsEligibility(input) {
      if (state.rights === 'throw') throw Error('rights unavailable');
      return {schema_version: RIGHTS_ELIGIBILITY_SCHEMA, contract: 'ARCH-RIGHTS',
        decision: state.rights === 'deny' ? 'denied' : 'eligible', tenant_id: input.tenant_id,
        component_ref_sha256: input.component_ref_sha256, purpose: input.purpose,
        ledger_revision: state.rights === 'changed' ? 12 : 11, authority_ref_sha256: sha256(state.rights === 'changed' ? 'rights:12' : 'rights:11'),
        evaluated_at: input.now, expires_at: state.rights === 'expired' ? input.now : input.now + 100};
    }, store
  });
  return {service, store: base, state};
}

function prepare(h, issueOverrides = {}) {
  const issued = h.service.issueSession(issueRequest(issueOverrides));
  h.service.verifyObject(verifyRequest(issued.session));
  return issued.session;
}

function denyCode(fn, expected) {
  assert.throws(fn, error => error?.code === expected);
}

// Ordinary additive component tests. No historical source validator or runner.
function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'veroxa-intake-sqlite-'));
  const filename = path.join(directory, 'intake.sqlite');
  const handles = [];
  t.after(() => { for (const handle of handles) { try { handle.close(); } catch {} }
    rmSync(directory, {recursive: true, force: true}); });
  return {
    open() { const store = createSqliteIntakeStore({filename}); handles.push(store); return store; },
    inspect() { const db = new DatabaseSync(filename); handles.push(db); return db; }
  };
}
const counts = db => Object.fromEntries(['sessions', 'slots', 'objects', 'receipts', 'operations']
  .map(name => [name, db.prepare(`SELECT COUNT(*) AS n FROM intake_${name}`).get().n]));
const recoverRequest = session => ({identityEvidence: 'trusted-login', tenant_id: TENANT,
  actor: ACTOR, purpose: PURPOSE, session_id: session.session_id, now: NOW + 3});


import {createIntakeOutboxReconciler} from '../../product-os/outbox/intake-reconciler.mjs';
import {AUTHORITY_SCHEMA as OUTBOX_AUTHORITY, digest as eventDigest, canonical as outboxCanonical,
  createMemoryOutboxStore} from '../../product-os/outbox/index.mjs';
function reconciler(h, overrides = {}) {
  return createIntakeOutboxReconciler({intakeService: h.service, store: h.store,
    deriveAuthority(input) {
      return {schema_version: OUTBOX_AUTHORITY, decision: 'allow', tenant_id: input.tenant_id,
        principal_kind: ACTOR.kind, principal_ref_sha256: ACTOR.ref_sha256,
        action: 'outbox:append', authority_version: 7, source_ref_sha256: sha256('authority:7'),
        evaluated_at: input.now, expires_at: input.now + 100};
    }, ...overrides});
}
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const intent = (store, receipt) => store.readProcessingIntent({tenant_id: TENANT, receipt_id: receipt.receipt_id});

test('receipt commits pending intent; reopen reconciles one exact event across two connections', t => {
  const f = fixture(t); let store = f.open(); let h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt;
  assert.equal(intent(store, receipt).state, 'PENDING');
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 0);
  store.close(); store = f.open(); h = harness({store});
  const result = reconciler(h).reconcile(recoverRequest(session));
  assert.equal(result.decision, 'event_available'); assert.equal(result.idempotent, false);
  assert.equal(result.event.future_job_creation_readback, 'NOT_RUN_ABSENT');
  const other = harness({store: f.open()});
  assert.equal(reconciler(other).reconcile({...recoverRequest(session), now: NOW + 4}).idempotent, true);
  store.close(); store = f.open(); h = harness({store});
  assert.deepEqual(reconciler(h).reconcile({...recoverRequest(session), now: NOW + 5}).event, result.event);
  assert.equal(count(f.inspect(), 'intake_processing_intents'), 1);
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 1);
  assert.equal(h.service.acceptSession(acceptRequest(session)).idempotent, true);
  const memory = createMemoryOutboxStore();
  assert.deepEqual(memory.appendEvent({event: result.event}), {state: 'COMMITTED', event: result.event, idempotent: false});
  assert.equal(memory.appendEvent({event: result.event}).idempotent, true);
});

test('receipt transaction rollback leaves neither receipt nor intent or accepted session', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  const db = f.inspect();
  db.exec("CREATE TRIGGER fail_result BEFORE INSERT ON intake_operations BEGIN SELECT RAISE(ABORT, 'synthetic'); END");
  denyCode(() => h.service.acceptSession(acceptRequest(session)), 'unknown_effect');
  assert.equal(count(db, 'intake_receipts'), 0); assert.equal(count(db, 'intake_processing_intents'), 0);
  assert.equal(store.readSession({session_id: session.session_id}).state, 'PENDING');
  assert.equal(count(db, 'intake_operations'), 2);
  db.exec('DROP TRIGGER fail_result');
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt;
  assert.equal(intent(store, receipt).state, 'PENDING');
});

test('outbox transaction rollback preserves pending intent; response-loss replay is exact', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt; const db = f.inspect();
  db.exec("CREATE TRIGGER fail_ack BEFORE UPDATE ON intake_processing_intents BEGIN SELECT RAISE(ABORT, 'synthetic'); END");
  denyCode(() => reconciler(h).reconcile(recoverRequest(session)), 'unknown_effect');
  assert.equal(count(db, 'intake_outbox_events'), 0); assert.equal(intent(store, receipt).state, 'PENDING');
  db.exec('DROP TRIGGER fail_ack');
  const lossy = {...store, outboxStore: {...store.outboxStore, appendEvent(input) {
    store.outboxStore.appendEvent(input); throw Error('synthetic lost response');
  }}};
  const result = reconciler(h, {store: lossy}).reconcile(recoverRequest(session));
  assert.equal(result.idempotent, true); assert.equal(count(db, 'intake_outbox_events'), 1);
  assert.deepEqual(reconciler(h).reconcile(recoverRequest(session)).event, result.event);
});

test('current authority, rights, originals, tenancy and principal block new dispatch', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt;
  for (const [family, mode] of [['authority', 'deny'], ['authority', 'changed'], ['rights', 'deny'],
    ['rights', 'changed'], ['rights', 'throw'], ['media', 'mismatch'], ['observation', 'substitute']]) {
    const saved = h.state[family]; h.state[family] = mode;
    assert.throws(() => reconciler(h).reconcile(recoverRequest(session))); h.state[family] = saved;
    assert.equal(count(f.inspect(), 'intake_outbox_events'), 0);
  }
  for (const patch of [{tenant_id: 'restaurant.foreign'}, {actor: {kind: 'human', ref_sha256: sha256('other')}},
    {purpose: 'media.other'}]) {
    assert.throws(() => reconciler(h).reconcile({...recoverRequest(session), ...patch}));
  }
  assert.equal(intent(store, receipt).state, 'PENDING');
  const event = reconciler(h).reconcile(recoverRequest(session)).event;
  h.state.rights = 'deny'; assert.throws(() => reconciler(h).reconcile(recoverRequest(session)));
  assert.deepEqual(store.outboxStore.readEvent({tenant_id: TENANT, event_id: event.event_id}), event);
  assert.deepEqual(store.readReceipt({receipt_id: receipt.receipt_id}), receipt);
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 1);
});

test('changed payload replay is rejected, and bounded busy write retains pending work', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt; const db = f.inspect();
  db.exec('BEGIN IMMEDIATE');
  try { denyCode(() => reconciler(h).reconcile(recoverRequest(session)), 'unknown_effect'); }
  finally { db.exec('ROLLBACK'); }
  assert.equal(intent(store, receipt).state, 'PENDING');
  const event = reconciler(h).reconcile(recoverRequest(session)).event;
  const bytes = Buffer.from('changed');
  const {event_id, ...basis} = {...event, payload_bytes_base64: bytes.toString('base64'),
    payload_byte_length: bytes.length, payload_sha256: sha256(bytes)};
  const altered = {...basis, event_id: eventDigest(basis)};
  denyCode(() => store.outboxStore.appendEvent({event: altered}), 'replay_conflict');
  denyCode(() => store.outboxStore.reconcileEvent({event: altered}), 'replay_conflict');
  assert.equal(count(db, 'intake_outbox_events'), 1);
  assert.equal(store.outboxStore.readEvent({tenant_id: 'restaurant.foreign', event_id: event.event_id}), null);
});

test('legacy receipt with no intent is explicitly detected without invented backfill', t => {
  const f = fixture(t); let store = f.open(); let h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt;
  // Emulate the prior adapter schema: it had no processing-intent or outbox tables.
  store.close(); const db = f.inspect(); db.exec('DROP TABLE intake_processing_intents; DROP TABLE intake_outbox_events');
  store = f.open(); h = harness({store});
  assert.equal(intent(store, receipt).state, 'LEGACY_INTENT_ABSENT');
  assert.equal(reconciler(h).reconcile(recoverRequest(session)).decision, 'legacy_intent_absent');
  assert.equal(h.service.acceptSession(acceptRequest(session)).idempotent, true);
  assert.equal(count(db, 'intake_processing_intents'), 0); assert.equal(count(db, 'intake_outbox_events'), 0);
});

test('outbox authority cannot change intake authority; unavailable append stays explicitly uncertain', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session)).receipt;
  const changed = input => ({schema_version: OUTBOX_AUTHORITY, decision: 'allow', tenant_id: input.tenant_id,
    principal_kind: ACTOR.kind, principal_ref_sha256: ACTOR.ref_sha256, action: 'outbox:append',
    authority_version: 8, source_ref_sha256: sha256('authority:8'), evaluated_at: input.now,
    expires_at: input.now + 100});
  denyCode(() => reconciler(h, {deriveAuthority: changed}).reconcile(recoverRequest(session)), 'authority_denied');
  denyCode(() => reconciler(h, {deriveAuthority() { throw Error('unavailable'); }}).reconcile(recoverRequest(session)), 'authority_denied');
  const unavailable = {...store, outboxStore: {...store.outboxStore,
    appendEvent() { throw Error('unavailable'); }}};
  denyCode(() => reconciler(h, {store: unavailable}).reconcile(recoverRequest(session)), 'unknown_effect');
  assert.equal(intent(store, receipt).state, 'PENDING');
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 0);
  assert.equal(reconciler(h).reconcile(recoverRequest(session)).decision, 'event_available');
});


test('accepted work recovers beyond upload TTL with fresh grants and stable event identity', t => {
  const f = fixture(t); let store = f.open(); let h = harness({store}); const session = prepare(h);
  const receipt = h.service.acceptSession(acceptRequest(session, {now: NOW + 599})).receipt;
  store.close(); store = f.open(); h = harness({store});
  const request = {...recoverRequest(session), now: NOW + 1000};
  h.state.authority = 'expired';
  denyCode(() => reconciler(h).reconcile(request), 'authority_denied');
  h.state.authority = 'allow'; h.state.rights = 'expired';
  denyCode(() => reconciler(h).reconcile(request), 'dependency_denied');
  h.state.rights = 'allow';
  const result = reconciler(h).reconcile(request);
  assert.equal(result.idempotent, false);
  assert.deepEqual(reconciler(h).reconcile({...request, now: NOW + 2000}).event, result.event);
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 1);
  assert.deepEqual(store.readReceipt({receipt_id: receipt.receipt_id}), receipt);
  // Accepted processing recovery does not renew upload/acceptance retries.
  denyCode(() => h.service.acceptSession(acceptRequest(session, {now: NOW + 1000})), 'session_expired');
});

test('commit resolver freshly reads binding and expired current outbox grant still denies', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  h.service.acceptSession(acceptRequest(session)); let reads = 0;
  const observed = {...store, readProcessingIntent(input) { reads++; return store.readProcessingIntent(input); }};
  reconciler(h, {store: observed}).reconcile({...recoverRequest(session), now: NOW + 1000});
  assert.equal(reads, 2);
  const expired = input => ({schema_version: OUTBOX_AUTHORITY, decision: 'allow', tenant_id: input.tenant_id,
    principal_kind: ACTOR.kind, principal_ref_sha256: ACTOR.ref_sha256, action: 'outbox:append',
    authority_version: 7, source_ref_sha256: sha256('authority:7'), evaluated_at: input.now,
    expires_at: input.now});
  denyCode(() => reconciler(h, {deriveAuthority: expired}).reconcile({...recoverRequest(session), now: NOW + 1000}), 'authority_denied');
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 1);
});


test('processing recovery requests separate processing and outbox actions, never renewed upload write', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  h.service.acceptSession(acceptRequest(session));
  assert.deepEqual(h.state.actions, ['storage:write', 'storage:write', 'storage:write']);
  h.state.actions.length = 0; h.state.authority = 'process-deny';
  const request = {...recoverRequest(session), now: NOW + 1000};
  denyCode(() => reconciler(h).reconcile(request), 'authority_denied');
  assert.deepEqual(h.state.actions, ['intake:process']);
  assert.equal(count(f.inspect(), 'intake_outbox_events'), 0);
  h.state.authority = 'allow'; h.state.actions.length = 0;
  const outboxActions = [];
  const deriveAuthority = input => { outboxActions.push(input.action); return {
    schema_version: OUTBOX_AUTHORITY, decision: 'allow', tenant_id: input.tenant_id,
    principal_kind: ACTOR.kind, principal_ref_sha256: ACTOR.ref_sha256, action: input.action,
    authority_version: 7, source_ref_sha256: sha256('authority:7'), evaluated_at: input.now,
    expires_at: input.now + 10}; };
  reconciler(h, {deriveAuthority}).reconcile(request);
  assert.deepEqual(h.state.actions, ['intake:process']); assert.deepEqual(outboxActions, ['outbox:append']);
  denyCode(() => h.service.verifyObject(verifyRequest(session, {now: NOW + 1000})), 'session_expired');
  denyCode(() => h.service.acceptSession(acceptRequest(session, {now: NOW + 1000})), 'session_expired');
});

test('fresh confirmation rejects missing or mismatched persisted fact despite earlier valid snapshot', t => {
  for (const mode of ['missing', 'mismatched']) {
    const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
    const receipt = h.service.acceptSession(acceptRequest(session)).receipt;
    const db = f.inspect(); let reads = 0;
    const raced = {...store, readProcessingIntent(input) {
      reads++;
      if (reads === 2) {
        if (mode === 'missing') db.prepare('DELETE FROM intake_processing_intents WHERE receipt_id = ?').run(receipt.receipt_id);
        else db.prepare("UPDATE intake_processing_intents SET record = json_set(record, '$.transaction.commit_ref_sha256', ?) WHERE receipt_id = ?")
          .run(sha256('mismatched persisted fact'), receipt.receipt_id);
      }
      return store.readProcessingIntent(input);
    }};
    denyCode(() => reconciler(h, {store: raced}).reconcile({...recoverRequest(session), now: NOW + 1000}), 'commit_required');
    assert.equal(reads, 2); assert.equal(count(db, 'intake_outbox_events'), 0);
    assert.deepEqual(store.readReceipt({receipt_id: receipt.receipt_id}), receipt);
  }
});
