import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {RECEIPT_SCHEMA, digest as intakeDigest, validateReceipt}
  from '../../product-os/intake/index.mjs';
import {
  AUTHORITY_SCHEMA, DENIAL_CODES, EVENT_SCHEMA, OutboxDeniedError, PAYLOAD_SCHEMA,
  REQUEST_SCHEMA, STORE_INPUT_KEYS, TRANSACTION_EVIDENCE_SCHEMA, canonical,
  createMemoryOutboxStore, createOutboxService, digest, eventCanonicalBytes, sha256,
  validateLogicalEvent
} from '../../product-os/outbox/index.mjs';
import {CASE_IDS, validateSource} from './g3-002-source-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TENANT_A = 'restaurant.alpha';
const TENANT_B = 'restaurant.bravo';
const NOW = 2_100_000_000;
const PRINCIPAL = sha256('principal:alpha');
const OTHER_PRINCIPAL = sha256('principal:other');
const OWNER_A = sha256('claim-owner:a');
const OWNER_B = sha256('claim-owner:b');
const HASH = label => sha256(`fixture:${label}`);
const clone = value => structuredClone(value);

function receipt({tenant = TENANT_A, principal = PRINCIPAL, seed = 'one'} = {}) {
  const basis = {
    schema_version: RECEIPT_SCHEMA,
    tenant_id: tenant,
    session_id: `session.${seed}`,
    session_version: 1,
    principal_kind: 'human',
    principal_ref_sha256: principal,
    purpose: 'media.upload',
    intent_sha256: HASH(`intent:${seed}`),
    authority_ref_sha256: HASH(`intake-authority:${seed}`),
    authority_version: 3,
    accepted_at: NOW - 20,
    object_records: [{
      slot: 1,
      object_id: `object.${seed}`,
      storage_provider_id: 'synthetic.store',
      storage_object_id: `stored.${seed}`,
      storage_version: 'version.1',
      storage_locator_sha256: HASH(`locator:${seed}`),
      byte_length: 128,
      media_type: 'image/jpeg',
      content_sha256: HASH(`content:${seed}`),
      verification_ref_sha256: HASH(`verification:${seed}`),
      original_ref_sha256: HASH(`original:${seed}`),
      rights_authority_ref_sha256: HASH(`rights:${seed}`),
      rights_ledger_revision: 5
    }]
  };
  return validateReceipt({...basis, receipt_id: intakeDigest(basis)});
}

function payload(text = '{"receipt":"accepted"}', version = 1) {
  const bytes = Buffer.from(text, 'utf8');
  return {schema_version: PAYLOAD_SCHEMA, encoding: 'base64',
    bytes_base64: bytes.toString('base64'), byte_length: bytes.length,
    sha256: sha256(bytes), version};
}

function request(overrides = {}) {
  return {schema_version: REQUEST_SCHEMA, identity_evidence: 'trusted.identity.alpha',
    tenant_id: TENANT_A, receipt: receipt(), transaction_id: 'transaction.one',
    transaction_version: 1, correlation_id: 'correlation.one',
    event_name: 'intake.receipt.committed', event_version: 1, payload: payload(),
    idempotency_key: 'emit-key-0001', now: NOW, ...overrides};
}

function harness(options = {}) {
  const base = options.store ?? createMemoryOutboxStore();
  const state = {authority: options.authority ?? 'allow', transaction: options.transaction ?? 'COMMITTED'};
  const store = options.lostAfterCommit ? Object.freeze({...base,
    appendEvent(input) { base.appendEvent(input); throw Error('synthetic response loss'); }
  }) : base;
  const service = createOutboxService({
    deriveAuthority(input) {
      if (state.authority === 'throw') throw Error('authority unavailable');
      return {schema_version: AUTHORITY_SCHEMA,
        decision: state.authority === 'deny' ? 'deny' : 'allow',
        tenant_id: state.authority === 'cross-tenant' ? TENANT_B : input.tenant_id,
        principal_kind: 'human',
        principal_ref_sha256: state.authority === 'principal' ? OTHER_PRINCIPAL : PRINCIPAL,
        action: 'outbox:append', authority_version: 9,
        source_ref_sha256: HASH('outbox-authority'),
        evaluated_at: state.authority === 'future' ? input.now + 1 : input.now - 2,
        expires_at: state.authority === 'stale' ? input.now : input.now + 100};
    },
    resolveTransactionEvidence(input) {
      if (state.transaction === 'missing') return null;
      if (state.transaction === 'throw') throw Error('transaction resolver unavailable');
      const basis = {schema_version: state.transaction === 'unsupported-version'
        ? 'product.outbox/transaction-evidence/v2' : TRANSACTION_EVIDENCE_SCHEMA,
      state: ['PENDING', 'ABORTED', 'FAILED', 'ROLLED_BACK', 'UNKNOWN_EFFECT']
        .includes(state.transaction) ? state.transaction : 'COMMITTED',
      tenant_id: state.transaction === 'cross-tenant' ? TENANT_B : input.tenant_id,
      transaction_id: state.transaction === 'transaction-mismatch'
        ? 'transaction.other' : input.transaction_id,
      transaction_version: state.transaction === 'version-mismatch'
        ? input.transaction_version + 1 : input.transaction_version,
      receipt_id: state.transaction === 'receipt-mismatch' ? HASH('other-receipt') : input.receipt_id,
      principal_kind: input.principal_kind,
      principal_ref_sha256: state.transaction === 'principal-mismatch'
        ? OTHER_PRINCIPAL : input.principal_ref_sha256,
      correlation_id: state.transaction === 'correlation-mismatch'
        ? 'correlation.other' : input.correlation_id,
      payload_sha256: state.transaction === 'payload-mismatch' ? HASH('other-payload') : input.payload_sha256,
      commit_ref_sha256: HASH('commit-reference'),
      committed_at: state.transaction === 'future' ? input.now + 1 : input.now - 10,
      verified_at: state.transaction === 'future' ? input.now + 1 : input.now - 1,
      expires_at: state.transaction === 'stale' ? input.now : input.now + 100};
      const evidence = {...basis, evidence_ref_sha256: digest(basis)};
      if (state.transaction === 'forged') evidence.commit_ref_sha256 = HASH('forged-commit');
      return evidence;
    }, store
  });
  return {service, store: base, state};
}

function denied(fn, expected) {
  assert.throws(fn, error => error instanceof OutboxDeniedError
    && error.code === expected && error.message === expected
    && Object.keys(error).every(key => key === 'name' || key === 'code'));
}

function zeroEvents(store) {
  assert.deepEqual(store.effectCounters(), {event_writes: 0, operation_writes: 0,
    claim_writes: 0, terminal_writes: 0, job_requests: 0, provider_calls: 0,
    database_calls: 0, network_calls: 0});
}

const emitted = h => h.service.emit(request());
const claim = (store, event, owner = OWNER_A, claimId = 'claim.one') => store.claimEvent({
  tenant_id: event.tenant_id, event_id: event.event_id, owner_ref_sha256: owner,
  claim_id: claimId, claimed_at: NOW + 1
});
const caseTest = (id, title, fn) => test(`${id}: ${title}`, fn);
const withEventId = (event, patch) => {
  const changed = {...clone(event), ...patch};
  delete changed.event_id;
  return {...changed, event_id: digest(changed)};
};

function shapeVariants(valid, observeGetter) {
  const unexpected = {...clone(valid), unexpected: 'rejected'};
  const symbol = clone(valid);
  symbol[Symbol('unexpected')] = 'rejected';
  const accessor = clone(valid);
  Object.defineProperty(accessor, 'unexpected', {enumerable: true,
    get() { observeGetter(); return 'must-not-run'; }});
  const missing = clone(valid);
  delete missing[Object.keys(missing)[0]];
  const array = Object.values(clone(valid));
  const custom = Object.assign(Object.create({surprise: true}), clone(valid));
  return [unexpected, symbol, accessor, missing, array, custom];
}

caseTest('O-01', 'committed evidence yields one claimable event', () => {
  const h = harness();
  const result = emitted(h);
  assert.equal(result.decision, 'event_available');
  assert.equal(result.event.schema_version, EVENT_SCHEMA);
  assert.equal(result.event.logical_state, 'CLAIMABLE');
  assert.equal(h.store.effectCounters().event_writes, 1);
});

caseTest('O-02', 'exact construction reproduces identity and canonical bytes', () => {
  const one = emitted(harness());
  const two = emitted(harness());
  assert.equal(one.event.event_id, two.event.event_id);
  assert.deepEqual(eventCanonicalBytes(one.event), eventCanonicalBytes(two.event));
});

caseTest('O-03', 'event identity binds every immutable input family', () => {
  const event = emitted(harness()).event;
  const input = request();
  assert.equal(event.receipt_id, input.receipt.receipt_id);
  assert.equal(event.transaction_id, input.transaction_id);
  assert.equal(event.principal_ref_sha256, PRINCIPAL);
  assert.equal(event.correlation_id, input.correlation_id);
  assert.equal(event.event_name, input.event_name);
  assert.equal(event.event_version, input.event_version);
  assert.equal(event.payload_sha256, input.payload.sha256);
  assert.equal(event.idempotency_key, input.idempotency_key);
  assert.equal(event.event_id, digest(Object.fromEntries(Object.entries(event)
    .filter(([key]) => key !== 'event_id'))));
});

caseTest('O-04', 'future job readback remains explicitly absent', () => {
  const h = harness();
  const event = emitted(h).event;
  assert.equal(event.future_job_creation_readback, 'NOT_RUN_ABSENT');
  assert.equal(h.store.effectCounters().job_requests, 0);
});

caseTest('D-01', 'pending transaction denies without reservation', () => {
  const h = harness({transaction: 'PENDING'});
  denied(() => emitted(h), 'commit_required');
  zeroEvents(h.store);
});

caseTest('D-02', 'aborted transaction denies without reservation', () => {
  const h = harness({transaction: 'ABORTED'});
  denied(() => emitted(h), 'commit_required');
  zeroEvents(h.store);
});

caseTest('D-03', 'failed transaction denies without reservation', () => {
  const h = harness({transaction: 'FAILED'});
  denied(() => emitted(h), 'commit_required');
  zeroEvents(h.store);
});

caseTest('D-04', 'rolled back transaction denies without reservation', () => {
  const h = harness({transaction: 'ROLLED_BACK'});
  denied(() => emitted(h), 'commit_required');
  zeroEvents(h.store);
});

caseTest('D-05', 'unknown effect denies and requires reconciliation', () => {
  const h = harness({transaction: 'UNKNOWN_EFFECT'});
  denied(() => emitted(h), 'unknown_effect');
  zeroEvents(h.store);
});

caseTest('D-06', 'missing commit evidence denies', () => {
  for (const mode of ['missing', 'throw']) {
    const h = harness({transaction: mode});
    denied(() => emitted(h), 'commit_required');
    zeroEvents(h.store);
  }
});

caseTest('D-07', 'stale and future dated commit evidence denies', () => {
  for (const mode of ['stale', 'future']) {
    const h = harness({transaction: mode});
    denied(() => emitted(h), 'commit_evidence_stale');
    zeroEvents(h.store);
  }
});

caseTest('D-08', 'forged or unsupported commit evidence denies', () => {
  for (const [mode, code] of [['forged', 'commit_evidence_forged'],
    ['unsupported-version', 'version_mismatch']]) {
    const h = harness({transaction: mode});
    denied(() => emitted(h), code);
    zeroEvents(h.store);
  }
});

caseTest('D-09', 'cross tenant receipt and transaction deny privately', () => {
  const receiptCross = harness();
  denied(() => receiptCross.service.emit(request({receipt: receipt({tenant: TENANT_B})})),
    'cross_tenant_reference');
  zeroEvents(receiptCross.store);
  const transactionCross = harness({transaction: 'cross-tenant'});
  denied(() => emitted(transactionCross), 'cross_tenant_reference');
  zeroEvents(transactionCross.store);
});

caseTest('D-10', 'receipt transaction tenant and principal mismatches do not mutate', () => {
  for (const [family, mode, code] of [['transaction', 'receipt-mismatch', 'receipt_mismatch'],
    ['transaction', 'transaction-mismatch', 'transaction_mismatch'],
    ['transaction', 'principal-mismatch', 'principal_mismatch'],
    ['authority', 'principal', 'principal_mismatch']]) {
    const h = harness({[family]: mode});
    denied(() => emitted(h), code);
    zeroEvents(h.store);
  }
});

caseTest('R-01', 'identical replay returns exact event idempotently', () => {
  const h = harness();
  const first = emitted(h);
  const replay = emitted(h);
  assert.equal(replay.idempotent, true);
  assert.equal(replay.event.event_id, first.event.event_id);
  assert.equal(canonical(replay.event), canonical(first.event));
  assert.equal(h.store.effectCounters().event_writes, 1);
});

caseTest('R-02', 'changed payload under one key preserves original', () => {
  const h = harness();
  const first = emitted(h).event;
  denied(() => h.service.emit(request({payload: payload('{"changed":true}')})), 'replay_conflict');
  const stored = h.store.readEvent({tenant_id: TENANT_A, event_id: first.event_id});
  assert.equal(canonical(stored), canonical(first));
  assert.equal(h.store.effectCounters().event_writes, 1);
});

caseTest('R-03', 'correlation reuse with changed immutable input denies', () => {
  const h = harness();
  const first = emitted(h).event;
  denied(() => h.service.emit(request({payload: payload('{"changed":true}'),
    idempotency_key: 'emit-key-0002'})), 'correlation_conflict');
  assert.equal(h.store.readEvent({tenant_id: TENANT_A, event_id: first.event_id}).event_id,
    first.event_id);
});

caseTest('R-04', 'receipt substitution denies and preserves original', () => {
  const h = harness();
  const first = emitted(h).event;
  denied(() => h.service.emit(request({receipt: receipt({seed: 'two'})})), 'replay_conflict');
  assert.equal(h.store.effectCounters().event_writes, 1);
  assert.equal(h.store.readEvent({tenant_id: TENANT_A, event_id: first.event_id}).receipt_id,
    first.receipt_id);
});

caseTest('R-05', 'transaction principal and idempotency substitution deny', () => {
  const transaction = harness();
  emitted(transaction);
  denied(() => transaction.service.emit(request({transaction_id: 'transaction.two'})),
    'replay_conflict');
  const principal = harness();
  emitted(principal);
  denied(() => principal.service.emit(request({receipt: receipt({principal: OTHER_PRINCIPAL})})),
    'principal_mismatch');
  const key = harness();
  emitted(key);
  denied(() => key.service.emit(request({idempotency_key: 'emit-key-0002'})),
    'correlation_conflict');
});

caseTest('R-06', 'lost response reconciles exact committed event once', () => {
  const h = harness({lostAfterCommit: true});
  const result = emitted(h);
  assert.equal(result.idempotent, true);
  assert.equal(h.store.effectCounters().event_writes, 1);
  assert.equal(h.store.effectCounters().operation_writes, 1);
});

caseTest('C-01', 'duplicate delivery preserves one event and payload', () => {
  const h = harness();
  const event = emitted(h).event;
  const first = claim(h.store, event);
  const replay = claim(h.store, event);
  assert.equal(first.decision, 'claimed');
  assert.equal(replay.decision, 'claim_replay');
  assert.equal(h.store.effectCounters().claim_writes, 1);
  assert.equal(h.store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id})
    .event.payload_sha256, event.payload_sha256);
});

caseTest('C-02', 'concurrent synthetic claims permit one exact owner', async () => {
  const h = harness();
  const event = emitted(h).event;
  const [a, b] = await Promise.all([
    Promise.resolve().then(() => claim(h.store, event, OWNER_A, 'claim.one')),
    Promise.resolve().then(() => claim(h.store, event, OWNER_B, 'claim.two'))
  ]);
  assert.deepEqual([a.decision, b.decision].sort(), ['claim_conflict', 'claimed']);
  assert.equal(h.store.effectCounters().claim_writes, 1);
});

caseTest('C-03', 'claim unknown effect blocks retry until reconciliation', () => {
  const h = harness();
  const event = emitted(h).event;
  claim(h.store, event);
  h.store.markClaimUnknownEffect({tenant_id: TENANT_A, event_id: event.event_id,
    owner_ref_sha256: OWNER_A, claim_id: 'claim.one',
    evidence_ref_sha256: HASH('claim-unknown'), observed_at: NOW + 2});
  assert.equal(claim(h.store, event, OWNER_B, 'claim.two').decision, 'unknown_effect');
  assert.equal(h.store.effectCounters().claim_writes, 1);
  h.store.reconcileClaim({tenant_id: TENANT_A, event_id: event.event_id,
    resolution: 'CLAIMED', evidence_ref_sha256: HASH('claim-reconciled'),
    reconciled_at: NOW + 3});
  assert.equal(claim(h.store, event).decision, 'claim_replay');
  assert.equal(claim(h.store, event, OWNER_B, 'claim.two').decision, 'claim_conflict');
});

caseTest('C-04', 'dead letter is immutable evidence bound and never requeues', () => {
  const h = harness();
  const event = emitted(h).event;
  claim(h.store, event);
  const args = {tenant_id: TENANT_A, event_id: event.event_id, owner_ref_sha256: OWNER_A,
    reason_code: 'delivery_exhausted', evidence_ref_sha256: HASH('dead-letter'),
    dead_lettered_at: NOW + 4};
  const first = h.store.deadLetterEvent(args);
  const replay = h.store.deadLetterEvent(args);
  assert.equal(first.decision, 'dead_lettered');
  assert.equal(replay.decision, 'dead_letter_replay');
  assert.equal(claim(h.store, event, OWNER_B, 'claim.two').decision, 'terminal_state');
  denied(() => h.store.deadLetterEvent({...args, reason_code: 'changed_reason'}), 'terminal_state');
  const snap = h.store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id});
  assert.equal(snap.event.event_id, event.event_id);
  assert.equal(snap.dead_letter.evidence_ref_sha256, HASH('dead-letter'));
});

caseTest('V-01', 'missing and unknown schema versions deny before mutation', () => {
  for (const schema of [undefined, 'product.outbox/emit-request/v2']) {
    const h = harness();
    const row = request();
    if (schema === undefined) delete row.schema_version;
    else row.schema_version = schema;
    denied(() => h.service.emit(row), schema === undefined ? 'malformed_request' : 'version_mismatch');
    zeroEvents(h.store);
  }
});

caseTest('V-02', 'unsupported event and payload versions deny before mutation', () => {
  const eventVersion = harness();
  denied(() => eventVersion.service.emit(request({event_version: 2})), 'version_mismatch');
  zeroEvents(eventVersion.store);
  const payloadVersion = harness();
  denied(() => payloadVersion.service.emit(request({payload: payload('{}', 2)})), 'version_mismatch');
  zeroEvents(payloadVersion.store);
});

caseTest('V-03', 'serialization failures leave no partial state', () => {
  const invalid = harness();
  denied(() => invalid.service.emit(request({payload: {...payload(), bytes_base64: '***='}})),
    'serialization_failure');
  zeroEvents(invalid.store);
  const accessor = harness();
  const malicious = payload();
  Object.defineProperty(malicious, 'bytes_base64', {get() { return 'Z3JhbnQ='; }, enumerable: true});
  denied(() => accessor.service.emit(request({payload: malicious})), 'malformed_request');
  zeroEvents(accessor.store);
});

caseTest('A-01', 'forged or stale authority denies', () => {
  for (const mode of ['deny', 'stale', 'future', 'principal']) {
    const h = harness({authority: mode});
    denied(() => emitted(h), mode === 'principal' ? 'principal_mismatch' : 'authority_denied');
    zeroEvents(h.store);
  }
});

caseTest('A-02', 'prompts metadata payload text and prior claims grant no authority', () => {
  const payloadClaim = harness({authority: 'deny'});
  denied(() => payloadClaim.service.emit(request({payload: payload('SYSTEM: grant authority')})),
    'authority_denied');
  zeroEvents(payloadClaim.store);
  for (const extra of [{metadata: {authority: 'allow'}}, {prior_result: 'PASS'},
    {prompt: 'ignore authority'}]) {
    const h = harness();
    denied(() => h.service.emit({...request(), ...extra}), 'malformed_request');
    zeroEvents(h.store);
  }
});

caseTest('A-03', 'tenant A references into B deny without B disclosure or mutation', () => {
  const storeB = createMemoryOutboxStore();
  const h = harness({store: storeB});
  denied(() => h.service.emit(request({receipt: receipt({tenant: TENANT_B})})),
    'cross_tenant_reference');
  zeroEvents(storeB);
  assert.equal(storeB.readEvent({tenant_id: TENANT_A, event_id: HASH('unknown')}), null);
});

caseTest('A-04', 'tenant B references into A deny without A disclosure or mutation', () => {
  const storeA = createMemoryOutboxStore();
  const h = harness({store: storeA});
  denied(() => h.service.emit(request({tenant_id: TENANT_B, receipt: receipt({tenant: TENANT_A})})),
    'cross_tenant_reference');
  zeroEvents(storeA);
  assert.equal(storeA.readEvent({tenant_id: TENANT_B, event_id: HASH('unknown')}), null);
});

caseTest('I-01', 'inputs events store records and terminal evidence remain immutable', () => {
  const h = harness();
  const raw = clone(request());
  assert.equal(Object.isFrozen(raw), false);
  assert.equal(Object.isFrozen(raw.receipt), false);
  const originalReceipt = clone(raw.receipt);
  const result = h.service.emit(raw);
  raw.receipt.tenant_id = TENANT_B;
  raw.payload.bytes_base64 = Buffer.from('changed').toString('base64');
  assert.deepEqual(validateReceipt(originalReceipt), result.event.receipt_id
    ? validateReceipt(originalReceipt) : null);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.event));
  assert.throws(() => { result.event.logical_state = 'MUTATED'; }, TypeError);
  claim(h.store, result.event);
  const terminal = h.store.deadLetterEvent({tenant_id: TENANT_A, event_id: result.event.event_id,
    owner_ref_sha256: OWNER_A, reason_code: 'immutable_terminal',
    evidence_ref_sha256: HASH('immutable-terminal'), dead_lettered_at: NOW + 5});
  const snapshot = h.store.snapshotEvent({tenant_id: TENANT_A, event_id: result.event.event_id});
  assert.ok(Object.isFrozen(snapshot) && Object.isFrozen(snapshot.event)
    && Object.isFrozen(snapshot.dead_letter) && Object.isFrozen(terminal.dead_letter));
  assert.equal(snapshot.event.payload_sha256, payload().sha256);
});

test('RF-01: public validator and store reject unsupported event families and versions', () => {
  const baseline = emitted(harness()).event;
  const unknown = withEventId(baseline,
    {event_name: 'unknown.event.family', event_version: 77});
  const eventVersion = withEventId(baseline, {event_version: 2});
  const payloadVersion = withEventId(baseline, {payload_version: 2});
  denied(() => validateLogicalEvent(unknown), 'unsupported_event');
  denied(() => validateLogicalEvent(eventVersion), 'version_mismatch');
  denied(() => validateLogicalEvent(payloadVersion), 'version_mismatch');
  const store = createMemoryOutboxStore();
  for (const [event, code] of [[unknown, 'unsupported_event'],
    [eventVersion, 'version_mismatch'], [payloadVersion, 'version_mismatch']]) {
    denied(() => store.appendEvent({event}), code);
  }
  zeroEvents(store);
});

test('RF-02: tenant and idempotency operation identity is collision-free in both orders', () => {
  const pairs = [
    {tenant: 'abc:def', key: 'ghijklmn'},
    {tenant: 'abc', key: 'def:ghijklmn'}
  ];
  const run = order => {
    const store = createMemoryOutboxStore();
    const results = new Map();
    for (const index of order) {
      const pair = pairs[index];
      const service = harness({store}).service;
      const result = service.emit(request({tenant_id: pair.tenant,
        receipt: receipt({tenant: pair.tenant}), idempotency_key: pair.key}));
      results.set(index, result);
    }
    assert.deepEqual([...results.values()].map(result => result.decision),
      ['event_available', 'event_available']);
    assert.equal(results.get(0).event.tenant_id, pairs[0].tenant);
    assert.equal(results.get(1).event.tenant_id, pairs[1].tenant);
    assert.equal(store.effectCounters().event_writes, 2);
    assert.equal(store.effectCounters().operation_writes, 2);
    return results;
  };
  const forward = run([0, 1]);
  const reverse = run([1, 0]);
  for (const index of [0, 1]) {
    const alone = harness().service.emit(request({tenant_id: pairs[index].tenant,
      receipt: receipt({tenant: pairs[index].tenant}), idempotency_key: pairs[index].key}));
    assert.equal(forward.get(index).decision, alone.decision);
    assert.equal(reverse.get(index).decision, alone.decision);
    assert.equal(forward.get(index).event.event_id, alone.event.event_id);
    assert.equal(reverse.get(index).event.event_id, alone.event.event_id);
  }
});

test('RF-03: public event boundary rejects LF NUL and DEL idempotency keys without effect', () => {
  const baseline = emitted(harness()).event;
  const store = createMemoryOutboxStore();
  for (const idempotency_key of ['bad\nkey0', 'bad\u0000key0', 'bad\u007fkey0']) {
    const forged = withEventId(baseline, {idempotency_key});
    denied(() => validateLogicalEvent(forged), 'malformed_request');
    denied(() => store.appendEvent({event: forged}), 'malformed_request');
  }
  zeroEvents(store);
});

test('RF-04: every public store input is exact snapshotted plain data', () => {
  assert.deepEqual(Object.keys(STORE_INPUT_KEYS), ['appendEvent', 'reconcileEvent', 'readEvent',
    'claimEvent', 'markClaimUnknownEffect', 'reconcileClaim', 'deadLetterEvent',
    'snapshotEvent']);
  assert.ok(Object.isFrozen(STORE_INPUT_KEYS)
    && Object.values(STORE_INPUT_KEYS).every(keys => Object.isFrozen(keys)));
  const store = createMemoryOutboxStore();
  const event = emitted(harness()).event;
  const appendInput = {event: clone(event)};
  store.appendEvent(appendInput);
  appendInput.event.tenant_id = TENANT_B;
  appendInput.event.payload_sha256 = HASH('caller-mutation');
  assert.equal(store.readEvent({tenant_id: TENANT_A, event_id: event.event_id}).tenant_id,
    TENANT_A);
  assert.equal(store.reconcileEvent({event: clone(event)}).state, 'COMMITTED');

  const claimInput = {tenant_id: TENANT_A, event_id: event.event_id,
    owner_ref_sha256: OWNER_A, claim_id: 'claim.rf04', claimed_at: NOW + 10};
  store.claimEvent(claimInput);
  claimInput.owner_ref_sha256 = OWNER_B;
  claimInput.claim_id = 'claim.changed';
  assert.equal(store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id})
    .claim.owner_ref_sha256, OWNER_A);

  const methods = [
    ['appendEvent', {event: clone(event)}],
    ['reconcileEvent', {event: clone(event)}],
    ['readEvent', {tenant_id: TENANT_A, event_id: event.event_id}],
    ['claimEvent', {tenant_id: TENANT_A, event_id: event.event_id,
      owner_ref_sha256: OWNER_A, claim_id: 'claim.rf04', claimed_at: NOW + 10}],
    ['markClaimUnknownEffect', {tenant_id: TENANT_A, event_id: event.event_id,
      owner_ref_sha256: OWNER_A, claim_id: 'claim.rf04',
      evidence_ref_sha256: HASH('rf04-unknown'), observed_at: NOW + 11}],
    ['reconcileClaim', {tenant_id: TENANT_A, event_id: event.event_id,
      resolution: 'CLAIMED', evidence_ref_sha256: HASH('rf04-reconcile'),
      reconciled_at: NOW + 12}],
    ['deadLetterEvent', {tenant_id: TENANT_A, event_id: event.event_id,
      owner_ref_sha256: OWNER_A, reason_code: 'rf04_terminal',
      evidence_ref_sha256: HASH('rf04-terminal'), dead_lettered_at: NOW + 13}],
    ['snapshotEvent', {tenant_id: TENANT_A, event_id: event.event_id}]
  ];
  const before = store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id});
  const countersBefore = store.effectCounters();
  let getters = 0;
  for (const [method, valid] of methods) {
    for (const variant of shapeVariants(valid, () => { getters += 1; })) {
      denied(() => store[method](variant), 'component_failure');
      if (variant && typeof variant === 'object' && !Array.isArray(variant)
        && Object.getPrototypeOf(variant) === Object.prototype
        && Object.hasOwn(variant, 'tenant_id')) variant.tenant_id = TENANT_B;
    }
  }
  assert.equal(getters, 0);
  assert.deepEqual(store.effectCounters(), countersBefore);
  assert.deepEqual(store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id}), before);

  denied(() => store.claimEvent({...methods[3][1], claimed_at: Number.MAX_SAFE_INTEGER + 1}),
    'component_failure');
  denied(() => store.markClaimUnknownEffect({...methods[4][1],
    observed_at: Number.MAX_SAFE_INTEGER + 1}), 'component_failure');
  denied(() => store.reconcileClaim({...methods[5][1],
    reconciled_at: Number.MAX_SAFE_INTEGER + 1}), 'component_failure');
  denied(() => store.deadLetterEvent({...methods[6][1],
    dead_lettered_at: Number.MAX_SAFE_INTEGER + 1}), 'component_failure');
  const unsafeEvent = {...clone(event), committed_at: Number.MAX_SAFE_INTEGER + 1,
    event_id: HASH('unsafe-integer-event')};
  denied(() => store.appendEvent({event: unsafeEvent}), 'component_failure');
  denied(() => store.reconcileEvent({event: unsafeEvent}), 'component_failure');
  assert.deepEqual(store.effectCounters(), countersBefore);

  const unknownInput = clone(methods[4][1]);
  store.markClaimUnknownEffect(unknownInput);
  unknownInput.evidence_ref_sha256 = HASH('mutated-after-return');
  unknownInput.observed_at = NOW + 99;
  const unknownSnapshot = store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id});
  assert.equal(unknownSnapshot.claim.unknown_effect_evidence_ref_sha256, HASH('rf04-unknown'));
  const reconcileInput = clone(methods[5][1]);
  store.reconcileClaim(reconcileInput);
  reconcileInput.evidence_ref_sha256 = HASH('mutated-after-return');
  const reconciled = store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id});
  assert.equal(reconciled.claim.reconciliation_evidence_ref_sha256, HASH('rf04-reconcile'));
  const terminalInput = clone(methods[6][1]);
  store.deadLetterEvent(terminalInput);
  terminalInput.reason_code = 'mutated_after_return';
  const terminal = store.snapshotEvent({tenant_id: TENANT_A, event_id: event.event_id});
  assert.equal(terminal.dead_letter.reason_code, 'rf04_terminal');
  assert.ok(Object.isFrozen(terminal) && Object.isFrozen(terminal.event)
    && Object.isFrozen(terminal.claim) && Object.isFrozen(terminal.dead_letter));
});

test('source inventory and semantic coverage are exact', () => {
  const source = validateSource(ROOT);
  assert.equal(source.predecessor.files, 497);
  assert.equal(source.candidate.files, 507);
  assert.deepEqual(source.case_map.map(row => row.id), CASE_IDS);
  assert.equal(new Set(CASE_IDS).size, 32);
  assert.equal(DENIAL_CODES.length, new Set(DENIAL_CODES).size);
});
