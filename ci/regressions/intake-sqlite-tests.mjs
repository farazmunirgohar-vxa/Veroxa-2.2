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
    verify_operation_state: null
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
      if (state.authority === 'throw') throw Error('authority unavailable');
      const tenant = state.authority === 'cross-tenant' ? 'restaurant.foreign' : input.tenant_id;
      const principal = state.authority === 'wrong-principal' ? sha256('actor:other')
        : input.actor.ref_sha256;
      return {schema_version: AUTHORITY_SCHEMA, decision: state.authority === 'deny' ? 'deny' : 'allow',
        tenant_id: tenant, principal_kind: input.actor.kind, principal_ref_sha256: principal,
        purpose: input.purpose, authority_version: 7, source_ref_sha256: sha256('authority:7'),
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
        ledger_revision: 11, authority_ref_sha256: sha256('rights:11'),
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

test('unchanged service persists exact records across reopen at every stage', t => {
  const f = fixture(t);
  let store = f.open(); let h = harness({store});
  const issued = h.service.issueSession(issueRequest());
  store.close(); store = f.open(); h = harness({store});
  assert.deepEqual(store.readSession({session_id: issued.session.session_id}), issued.session);
  assert.equal(h.service.issueSession(issueRequest()).idempotent, true);
  const verified = h.service.verifyObject(verifyRequest(issued.session));
  store.close(); store = f.open(); h = harness({store});
  assert.deepEqual(store.readObjects({session_id: issued.session.session_id}), [verified.object]);
  assert.equal(h.service.verifyObject(verifyRequest(issued.session)).idempotent, true);
  const accepted = h.service.acceptSession(acceptRequest(issued.session));
  store.close(); store = f.open(); h = harness({store});
  assert.deepEqual(store.readReceipt({receipt_id: accepted.receipt.receipt_id}), accepted.receipt);
  const replay = h.service.acceptSession(acceptRequest(issued.session));
  assert.equal(replay.idempotent, true); assert.deepEqual(replay.receipt, accepted.receipt);
  assert.equal(h.service.recoverSession(recoverRequest(issued.session)).receipt_id, accepted.receipt.receipt_id);
  assert.equal(store.readSession({session_id: issued.session.session_id}).state, 'ACCEPTED');
  assert.deepEqual(counts(f.inspect()), {sessions: 1, slots: 1, objects: 1, receipts: 1, operations: 3});
  assert.throws(() => { accepted.receipt.object_records[0].content_sha256 = sha256('mutated'); }, TypeError);
  const copy = clone(accepted.receipt); copy.object_records[0].byte_length = 1;
  assert.deepEqual(store.readReceipt({receipt_id: accepted.receipt.receipt_id}), accepted.receipt);
  assert.equal(Object.hasOwn(accepted, 'posted'), false);
  assert.equal(Object.hasOwn(accepted, 'ready'), false);
});

test('changed retries conflict without overwriting durable records', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store});
  const session = prepare(h); const accepted = h.service.acceptSession(acceptRequest(session));
  const before = counts(f.inspect());
  denyCode(() => h.service.issueSession(issueRequest({intent: {...INTENT, max_object_bytes: 9999}})), 'replay_conflict');
  denyCode(() => store.lookupOperation({key: `accept/${TENANT}/${session.session_id}/accept-key-0001`, payload_digest: sha256('changed')}), 'replay_conflict');
  denyCode(() => h.service.verifyObject(verifyRequest(session, {idempotency_key: 'verify-other-key'})), 'replay_conflict');
  assert.deepEqual(counts(f.inspect()), before);
  assert.deepEqual(store.readReceipt({receipt_id: accepted.receipt.receipt_id}), accepted.receipt);
});

test('tenant, principal, purpose, version and current authority deny without a receipt', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  for (const [overrides, code] of [
    [{tenant_id: 'restaurant.foreign'}, 'cross_tenant_reference'],
    [{actor: {kind: 'human', ref_sha256: sha256('other')}}, 'principal_mismatch'],
    [{purpose: 'media.other'}, 'wrong_purpose'],
    [{expected_session_version: 999}, 'version_mismatch'],
    [{now: NOW + 601}, 'session_expired']]) {
    denyCode(() => h.service.acceptSession(acceptRequest(session, overrides)), code);
  }
  h.state.authority = 'deny';
  denyCode(() => h.service.acceptSession(acceptRequest(session)), 'authority_denied');
  assert.equal(store.reconcileReceipt({session_id: session.session_id}).record, null);
  assert.equal(counts(f.inspect()).receipts, 0);
  store.close(); assert.equal(f.open().readSession({session_id: session.session_id}).state, 'PENDING');
});

test('live rights, original and observed object failures cannot persist acceptance', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  for (const [family, mode, code] of [
    ['rights', 'deny', 'dependency_denied'], ['rights', 'expired', 'dependency_denied'],
    ['media', 'mismatch', 'dependency_denied'], ['media', 'cross-tenant', 'dependency_denied'],
    ['observation', 'substitute', 'object_mismatch']]) {
    const saved = h.state[family]; h.state[family] = mode;
    denyCode(() => h.service.acceptSession(acceptRequest(session)), code);
    h.state[family] = saved;
    assert.equal(store.reconcileReceipt({session_id: session.session_id}).record, null);
  }
  assert.deepEqual(counts(f.inspect()), {sessions: 1, slots: 1, objects: 1, receipts: 0, operations: 2});
});

test('statement failure after record writes rolls back session, object and receipt operations', t => {
  const f = fixture(t); let store = f.open(); let h = harness({store}); const db = f.inspect();
  const block = () => db.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON intake_operations BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
  const unblock = () => db.exec('DROP TRIGGER synthetic_failure');
  block(); denyCode(() => h.service.issueSession(issueRequest()), 'component_failure');
  assert.deepEqual(counts(db), {sessions: 0, slots: 0, objects: 0, receipts: 0, operations: 0});
  unblock(); store.close(); store = f.open(); h = harness({store});
  const session = h.service.issueSession(issueRequest()).session;
  block(); denyCode(() => h.service.verifyObject(verifyRequest(session)), 'component_failure');
  assert.deepEqual(counts(db), {sessions: 1, slots: 1, objects: 0, receipts: 0, operations: 1});
  unblock(); store.close(); store = f.open(); h = harness({store});
  h.service.verifyObject(verifyRequest(session));
  block(); denyCode(() => h.service.acceptSession(acceptRequest(session)), 'unknown_effect');
  assert.equal(store.readSession({session_id: session.session_id}).state, 'PENDING');
  assert.deepEqual(counts(db), {sessions: 1, slots: 1, objects: 1, receipts: 0, operations: 2});
  unblock(); store.close(); store = f.open(); h = harness({store});
  assert.equal(h.service.acceptSession(acceptRequest(session)).decision, 'accepted');
  assert.deepEqual(counts(db), {sessions: 1, slots: 1, objects: 1, receipts: 1, operations: 3});
});

test('lost response after real COMMIT reconciles and replays after reopen', t => {
  const f = fixture(t); let store = f.open(); const h = harness({store, commitMode: 'lost-after'});
  const session = prepare(h); const accepted = h.service.acceptSession(acceptRequest(session));
  store.close(); store = f.open(); const fresh = harness({store});
  assert.deepEqual(fresh.service.acceptSession(acceptRequest(session)).receipt, accepted.receipt);
  assert.equal(counts(f.inspect()).receipts, 1);
});

test('two connections reject ID collisions and stale compare-and-swap', t => {
  const f = fixture(t); const a = f.open(); const b = f.open(); const h = harness({store: a});
  const session = h.service.issueSession(issueRequest()).session;
  const other = harness({store: b});
  denyCode(() => other.service.issueSession(issueRequest({idempotency_key: 'issue-key-0002'})), 'replay_conflict');
  assert.equal(other.service.issueSession(issueRequest()).idempotent, true);
  a.replaceSession({session: {...session, state: 'ABORTED', version: 2}, expected_version: 1});
  denyCode(() => b.replaceSession({session: {...session, state: 'FAILED', version: 2}, expected_version: 1}), 'version_mismatch');
  assert.equal(b.readSession({session_id: session.session_id}).state, 'ABORTED');
  assert.deepEqual(counts(f.inspect()), {sessions: 1, slots: 1, objects: 0, receipts: 0, operations: 1});
});

test('busy writer is bounded and leaves no partial operation', t => {
  const f = fixture(t); const store = f.open(); const db = f.inspect(); const h = harness({store});
  db.exec('BEGIN IMMEDIATE');
  try { denyCode(() => h.service.issueSession(issueRequest()), 'component_failure'); }
  finally { db.exec('ROLLBACK'); }
  assert.deepEqual(counts(db), {sessions: 0, slots: 0, objects: 0, receipts: 0, operations: 0});
  assert.equal(h.service.issueSession(issueRequest()).decision, 'issued');
});

test('receipt cannot be fabricated by changing durable session or object bindings', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store}); const session = prepare(h);
  let captured;
  const capture = harness({store: {...store, commitReceipt(input) { captured = input; throw Error('capture only'); }}});
  denyCode(() => capture.service.acceptSession(acceptRequest(session)), 'unknown_effect');
  for (const altered of [
    {...captured.receipt, principal_ref_sha256: sha256('other')},
    {...captured.receipt, object_records: captured.receipt.object_records.map(row => ({...row, byte_length: 9}))}
  ]) {
    const {receipt_id, ...basis} = altered;
    const receipt = {...basis, receipt_id: sha256(canonical(basis))};
    assert.throws(() => store.commitReceipt({...captured, receipt}), IntakeDeniedError);
  }
  assert.equal(store.reconcileReceipt({session_id: session.session_id}).state, 'PENDING');
  assert.equal(h.service.acceptSession(acceptRequest(session)).decision, 'accepted');
  denyCode(() => store.replaceSession({session: {...session, state: 'PENDING', version: 3}, expected_version: 2}), 'session_failed');
});

test('multi-object acceptance waits for every slot and preserves stable order on reopen', t => {
  const f = fixture(t); let store = f.open(); let h = harness({store});
  const session = h.service.issueSession(issueRequest({intent: {...INTENT, object_count: 2}})).session;
  h.service.verifyObject(verifyRequest(session, {slot: 2, idempotency_key: 'verify-slot-two'}));
  denyCode(() => h.service.acceptSession(acceptRequest(session)), 'object_incomplete');
  store.close(); store = f.open(); h = harness({store});
  h.service.verifyObject(verifyRequest(session));
  const accepted = h.service.acceptSession(acceptRequest(session));
  assert.deepEqual(accepted.receipt.object_records.map(row => row.slot), [1, 2]);
  assert.deepEqual(counts(f.inspect()), {sessions: 1, slots: 2, objects: 2, receipts: 1, operations: 4});
});

test('reserved object IDs cannot collide across sessions and accepted state cannot be forged', t => {
  const f = fixture(t); const store = f.open(); const h = harness({store});
  const session = h.service.issueSession(issueRequest()).session;
  denyCode(() => store.reserveSession({operation_key: 'issue/second', payload_digest: sha256('second'),
    session: {...session, session_id: 'session.other'}}), 'replay_conflict');
  denyCode(() => store.replaceSession({session: {...session, version: 2, state: 'ACCEPTED'}, expected_version: 1}), 'session_failed');
  denyCode(() => store.replaceSession({session: {...session, version: 2, state: 'ABORTED', tenant_id: 'restaurant.foreign'}, expected_version: 1}), 'replay_conflict');
  assert.deepEqual(counts(f.inspect()), {sessions: 1, slots: 1, objects: 0, receipts: 0, operations: 1});
  assert.deepEqual(store.readSession({session_id: session.session_id}), session);
});
