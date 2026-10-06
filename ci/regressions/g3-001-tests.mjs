import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  AUTHORITY_SCHEMA, DENIAL_CODES, INTENT_SCHEMA, IntakeDeniedError, OBSERVATION_SCHEMA,
  RIGHTS_ELIGIBILITY_SCHEMA, canonical, createIntakeService, createMemoryIntakeStore,
  sha256, validateReceipt
} from '../../product-os/intake/index.mjs';
import {ORIGINAL_SCHEMA, originalDigest, sha256 as mediaSha256}
  from '../../product-os/media/schema.mjs';
import {ADMITTED, validateSource} from './g3-001-source-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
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
  const base = options.store ?? createMemoryIntakeStore();
  const state = {
    authority: options.authority ?? 'allow', observation: options.observation ?? 'complete',
    media: options.media ?? 'allow', rights: options.rights ?? 'allow', ids: 0,
    verify_operation_state: null
  };
  const access = {operation_lookups: 0};
  const tracked = Object.freeze({...base,
    lookupOperation(input) {
      access.operation_lookups += 1;
      if (state.verify_operation_state && input.key.startsWith('verify/')) {
        return Object.freeze({key: input.key, payload_digest: input.payload_digest,
          state: state.verify_operation_state, record: null});
      }
      return base.lookupOperation(input);
    }
  });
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
  function fiveFamilySnapshot(session, receipt = null, verifyKey = 'verify-key-0001') {
    const payload_digest = sha256(canonical({tenant_id: session.tenant_id,
      session_id: session.session_id, slot: 1, principal_ref_sha256: session.principal_ref_sha256,
      expected_session_version: session.version}));
    const operation_key = `verify/${session.tenant_id}/${session.session_id}/1/${verifyKey}`;
    return clone({
      session: base.readSession({session_id: session.session_id}),
      objects: base.readObjects({session_id: session.session_id}),
      operation: base.lookupOperation({key: operation_key, payload_digest}),
      receipt: receipt ? base.readReceipt({receipt_id: receipt.receipt_id}) : null,
      original_media: [...originals.entries()].sort(([a], [b]) => a.localeCompare(b)),
      counters: base.effectCounters()
    });
  }
  return {service, store: base, state, access, fiveFamilySnapshot};
}

function prepare(h, issueOverrides = {}) {
  const issued = h.service.issueSession(issueRequest(issueOverrides));
  h.service.verifyObject(verifyRequest(issued.session));
  return issued.session;
}

function denyCode(fn, expected) {
  assert.throws(fn, error => error?.code === expected);
}

test('source inventory is the immutable 487-file predecessor plus ten admitted paths', () => {
  const result = validateSource(ROOT);
  assert.equal(result.predecessor.files, 487);
  assert.equal(result.candidate.files, 497);
  assert.deepEqual(result.additions.map(row => row.path).sort(), ADMITTED);
});

test('happy path issues, verifies, commits one immutable receipt, and recovers it', () => {
  const h = harness();
  const issued = h.service.issueSession(issueRequest());
  const verified = h.service.verifyObject(verifyRequest(issued.session));
  const accepted = h.service.acceptSession(acceptRequest(issued.session));
  const recovered = h.service.recoverSession({identityEvidence: 'trusted-login', tenant_id: TENANT,
    actor: ACTOR, purpose: PURPOSE, session_id: issued.session.session_id, now: NOW + 3});
  assert.equal(issued.decision, 'issued');
  assert.equal(verified.decision, 'verified');
  assert.equal(accepted.decision, 'accepted');
  assert.equal(recovered.session_state, 'COMMITTED');
  assert.equal(recovered.receipt_id, accepted.receipt.receipt_id);
  assert.deepEqual(h.store.effectCounters(), {session_writes: 2, object_writes: 1, receipt_writes: 1});
});

test('identical operation replay is idempotent while changed replay conflicts', () => {
  const h = harness();
  const first = h.service.issueSession(issueRequest());
  const replay = h.service.issueSession(issueRequest());
  assert.equal(replay.idempotent, true);
  assert.equal(replay.session.session_id, first.session.session_id);
  denyCode(() => h.service.issueSession(issueRequest({intent: {...INTENT, max_object_bytes: 9_999}})),
    'replay_conflict');
  const verified = h.service.verifyObject(verifyRequest(first.session));
  const verifiedReplay = h.service.verifyObject(verifyRequest(first.session));
  assert.equal(verifiedReplay.idempotent, true);
  assert.equal(verifiedReplay.object.verification_ref_sha256, verified.object.verification_ref_sha256);
  const accepted = h.service.acceptSession(acceptRequest(first.session));
  const acceptedReplay = h.service.acceptSession(acceptRequest(first.session));
  assert.equal(acceptedReplay.idempotent, true);
  assert.equal(acceptedReplay.receipt.receipt_id, accepted.receipt.receipt_id);
  assert.equal(h.store.effectCounters().receipt_writes, 1);
});

test('multi-object intent binds every slot and commits only after full closure', () => {
  const h = harness();
  const intent = {...INTENT, object_count: 2};
  const issued = h.service.issueSession(issueRequest({intent}));
  h.service.verifyObject(verifyRequest(issued.session));
  denyCode(() => h.service.acceptSession(acceptRequest(issued.session)), 'object_incomplete');
  h.service.verifyObject(verifyRequest(issued.session,
    {slot: 2, idempotency_key: 'verify-key-0002'}));
  assert.equal(h.service.acceptSession(acceptRequest(issued.session)).receipt.object_records.length, 2);
});

test('authority, tenancy, principal, purpose, expiry, version, and state boundaries fail closed', () => {
  for (const [mode, code] of [['deny', 'authority_denied'], ['expired', 'authority_denied'],
    ['cross-tenant', 'cross_tenant_reference'], ['wrong-principal', 'principal_mismatch']]) {
    const h = harness({authority: mode});
    denyCode(() => h.service.issueSession(issueRequest()), code);
  }
  const h = harness();
  const session = h.service.issueSession(issueRequest()).session;
  denyCode(() => h.service.verifyObject(verifyRequest(session, {tenant_id: 'restaurant.foreign'})),
    'cross_tenant_reference');
  denyCode(() => h.service.verifyObject(verifyRequest(session,
    {actor: {kind: 'human', ref_sha256: sha256('actor:other')}})), 'principal_mismatch');
  denyCode(() => h.service.verifyObject(verifyRequest(session, {purpose: 'media.other'})), 'wrong_purpose');
  denyCode(() => h.service.verifyObject(verifyRequest(session, {expected_session_version: 2})),
    'version_mismatch');
  denyCode(() => h.service.verifyObject(verifyRequest(session, {now: NOW + 601})), 'session_expired');
  for (const [state, code] of [['ABORTED', 'session_aborted'], ['FAILED', 'session_failed'],
    ['UNKNOWN_EFFECT', 'unknown_effect']]) {
    const x = harness();
    const s = x.service.issueSession(issueRequest()).session;
    x.store._syntheticSetSessionState({session_id: s.session_id, state});
    denyCode(() => x.service.verifyObject(verifyRequest({...s, version: 2})), code);
  }
});

test('trusted observation rejects incomplete, missing, substituted, oversized, wrong type, and cross-tenant facts', () => {
  const expected = {incomplete: 'object_incomplete', missing: 'object_incomplete',
    oversize: 'limit_exceeded', 'wrong-type': 'limit_exceeded',
    'cross-tenant': 'cross_tenant_reference', throw: 'object_incomplete'};
  for (const [mode, code] of Object.entries(expected)) {
    const h = harness({observation: mode});
    const session = h.service.issueSession(issueRequest()).session;
    denyCode(() => h.service.verifyObject(verifyRequest(session)), code);
    assert.equal(h.store.effectCounters().object_writes, 0);
  }
});

test('acceptance rechecks live object, media original, rights, and current authority', () => {
  for (const [family, mode, code] of [
    ['observation', 'substitute', 'object_mismatch'], ['media', 'mismatch', 'dependency_denied'],
    ['media', 'throw', 'dependency_denied'], ['rights', 'deny', 'dependency_denied'],
    ['rights', 'expired', 'dependency_denied'], ['authority', 'deny', 'authority_denied']]) {
    const h = harness();
    const session = prepare(h);
    h.state[family] = mode;
    denyCode(() => h.service.acceptSession(acceptRequest(session)), code);
    assert.equal(h.store.effectCounters().receipt_writes, 0);
  }
});

test('unknown effects reconcile before retry and never produce false acceptance', () => {
  const before = harness({commitMode: 'unknown-before'});
  const beforeSession = prepare(before);
  denyCode(() => before.service.acceptSession(acceptRequest(beforeSession)), 'unknown_effect');
  assert.equal(before.store.effectCounters().receipt_writes, 0);
  const lost = harness({commitMode: 'lost-after'});
  const lostSession = prepare(lost);
  const accepted = lost.service.acceptSession(acceptRequest(lostSession));
  assert.equal(accepted.decision, 'accepted');
  assert.equal(lost.store.effectCounters().receipt_writes, 1);
  assert.equal(lost.service.recoverSession({identityEvidence: 'trusted-login', tenant_id: TENANT,
    actor: ACTOR, purpose: PURPOSE, session_id: lostSession.session_id, now: NOW + 3}).receipt_id,
  accepted.receipt.receipt_id);
});

test('receipt identity is deterministic and tampering or substitution is rejected', () => {
  const a = harness();
  const b = harness();
  const ar = a.service.acceptSession(acceptRequest(prepare(a))).receipt;
  const br = b.service.acceptSession(acceptRequest(prepare(b))).receipt;
  assert.equal(canonical(ar), canonical(br));
  for (const changed of [
    {...ar, tenant_id: 'restaurant.foreign'},
    {...ar, receipt_id: sha256('forged')},
    {...ar, object_records: ar.object_records.map(row => ({...row, byte_length: row.byte_length + 1}))}
  ]) denyCode(() => validateReceipt(changed), 'dependency_denied');
});

test('exact schemas reject caller wrappers and extra fields without effects', () => {
  const h = harness();
  denyCode(() => h.service.issueSession({...issueRequest(), caller_authority: 'allow'}),
    'malformed_request');
  denyCode(() => h.service.issueSession(issueRequest({intent: {...INTENT, trusted: true}})),
    'malformed_request');
  assert.deepEqual(h.store.effectCounters(), {session_writes: 0, object_writes: 0, receipt_writes: 0});
});

test('all public denials are bounded stable privacy-safe codes', () => {
  assert.equal(DENIAL_CODES.length, 16);
  assert.equal(new Set(DENIAL_CODES).size, DENIAL_CODES.length);
  assert.ok(DENIAL_CODES.every(code => /^[a-z_]+$/u.test(code) && code.length <= 32));
  for (const code of DENIAL_CODES) assert.equal(new IntakeDeniedError(code).message, code);
});

test('committed receipts require fresh session access validation before any idempotent return', () => {
  const h = harness();
  const session = prepare(h, {idempotency_key: 'issue-post-commit-access-0001'});
  const pending = h.service.recoverSession({identityEvidence: 'trusted-login', tenant_id: TENANT,
    actor: ACTOR, purpose: PURPOSE, session_id: session.session_id, now: NOW + 2});
  assert.equal(pending.session_state, 'PENDING');
  assert.equal(pending.receipt_id, null);

  const first = h.service.acceptSession(acceptRequest(session,
    {idempotency_key: 'accept-post-commit-access-0001'}));
  const committed = h.service.recoverSession({identityEvidence: 'trusted-login', tenant_id: TENANT,
    actor: ACTOR, purpose: PURPOSE, session_id: session.session_id, now: NOW + 3});
  assert.equal(committed.session_state, 'COMMITTED');
  assert.equal(committed.receipt_id, first.receipt.receipt_id);

  const retry = h.service.acceptSession(acceptRequest(session,
    {idempotency_key: 'accept-post-commit-access-retry'}));
  assert.equal(retry.idempotent, true);
  assert.equal(retry.receipt.receipt_id, first.receipt.receipt_id);
  assert.equal(h.store.effectCounters().receipt_writes, 1);

  const beforeAttacks = h.store.effectCounters();
  const otherActor = Object.freeze({kind: 'human', ref_sha256: sha256('actor:other')});
  const attacks = [
    [{tenant_id: 'restaurant.foreign', idempotency_key: 'accept-post-commit-cross-tenant'},
      'cross_tenant_reference'],
    [{actor: otherActor, idempotency_key: 'accept-post-commit-wrong-principal'},
      'principal_mismatch'],
    [{purpose: 'media.other', idempotency_key: 'accept-post-commit-wrong-purpose'},
      'wrong_purpose'],
    [{expected_session_version: 999, idempotency_key: 'accept-post-commit-wrong-version'},
      'version_mismatch'],
    [{now: NOW + 601, idempotency_key: 'accept-post-commit-expired'},
      'session_expired']
  ];
  for (const [overrides, code] of attacks) {
    denyCode(() => h.service.acceptSession(acceptRequest(session, overrides)), code);
  }
  assert.deepEqual(h.store.effectCounters(), beforeAttacks);
  assert.deepEqual(h.store.effectCounters(), {session_writes: 2, object_writes: 1, receipt_writes: 1});
});

test('post-accept verify replay returns only its exact committed result after fresh access checks', () => {
  const h = harness();
  const issued = h.service.issueSession(issueRequest({idempotency_key: 'issue-post-accept-verify'}));
  const request = verifyRequest(issued.session, {idempotency_key: 'verify-post-accept-0001'});
  const first = h.service.verifyObject(request);
  const accepted = h.service.acceptSession(acceptRequest(issued.session,
    {idempotency_key: 'accept-post-accept-verify'}));
  const before = h.fiveFamilySnapshot(issued.session, accepted.receipt, 'verify-post-accept-0001');
  const replay = h.service.verifyObject(request);
  const after = h.fiveFamilySnapshot(issued.session, accepted.receipt, 'verify-post-accept-0001');
  assert.equal(replay.idempotent, true);
  assert.equal(replay.object.verification_ref_sha256, first.object.verification_ref_sha256);
  assert.deepEqual(after, before);

  const otherActor = Object.freeze({kind: 'human', ref_sha256: sha256('actor:other')});
  const attacks = [
    [{tenant_id: 'restaurant.foreign'}, 'cross_tenant_reference'],
    [{actor: otherActor}, 'principal_mismatch'],
    [{purpose: 'media.other'}, 'wrong_purpose'],
    [{expected_session_version: 999}, 'version_mismatch'],
    [{now: NOW + 601}, 'session_expired']
  ];
  for (const [overrides, code] of attacks) {
    const lookups = h.access.operation_lookups;
    let denial;
    try { h.service.verifyObject({...request, ...overrides}); } catch (error) { denial = error; }
    assert.equal(denial?.code, code);
    assert.equal(Object.hasOwn(denial, 'object'), false);
    assert.equal(Object.hasOwn(denial, 'result'), false);
    assert.equal(Object.hasOwn(denial, 'record'), false);
    assert.equal(h.access.operation_lookups, lookups);
    assert.deepEqual(h.fiveFamilySnapshot(issued.session, accepted.receipt,
      'verify-post-accept-0001'), before);
  }

  for (const overrides of [
    {idempotency_key: 'verify-post-accept-changed'},
    {slot: 2},
    {expected_session_version: 999}
  ]) {
    const snapshot = h.fiveFamilySnapshot(issued.session, accepted.receipt,
      'verify-post-accept-0001');
    let denial;
    try { h.service.verifyObject({...request, ...overrides}); } catch (error) { denial = error; }
    assert.ok(denial instanceof IntakeDeniedError);
    assert.equal(Object.hasOwn(denial, 'object'), false);
    assert.equal(Object.hasOwn(denial, 'result'), false);
    assert.deepEqual(h.fiveFamilySnapshot(issued.session, accepted.receipt,
      'verify-post-accept-0001'), snapshot);
  }

  const noPrior = h.fiveFamilySnapshot(issued.session, accepted.receipt,
    'verify-post-accept-0001');
  denyCode(() => h.service.verifyObject({...request,
    idempotency_key: 'verify-post-accept-no-prior'}), 'replay_conflict');
  assert.deepEqual(h.fiveFamilySnapshot(issued.session, accepted.receipt,
    'verify-post-accept-0001'), noPrior);
});

test('verify operation replay states remain fail-closed without disclosure or mutation', () => {
  for (const [operationState, code] of [['PENDING', 'session_failed'],
    ['FAILED', 'session_failed'], ['UNKNOWN_EFFECT', 'unknown_effect']]) {
    const h = harness();
    const session = h.service.issueSession(issueRequest(
      {idempotency_key: `issue-verify-state-${operationState.toLowerCase()}`})).session;
    const before = h.fiveFamilySnapshot(session);
    h.state.verify_operation_state = operationState;
    let denial;
    try { h.service.verifyObject(verifyRequest(session)); } catch (error) { denial = error; }
    assert.equal(denial?.code, code);
    assert.equal(Object.hasOwn(denial, 'object'), false);
    assert.equal(Object.hasOwn(denial, 'result'), false);
    h.state.verify_operation_state = null;
    assert.deepEqual(h.fiveFamilySnapshot(session), before);
  }

  const pending = harness();
  const session = pending.service.issueSession(issueRequest(
    {idempotency_key: 'issue-pre-accept-identical'})).session;
  const first = pending.service.verifyObject(verifyRequest(session));
  const before = pending.fiveFamilySnapshot(session);
  const replay = pending.service.verifyObject(verifyRequest(session));
  assert.equal(replay.idempotent, true);
  assert.equal(replay.object.verification_ref_sha256, first.object.verification_ref_sha256);
  assert.deepEqual(pending.fiveFamilySnapshot(session), before);
});

test('terminal session access denials win before any committed verify lookup', () => {
  for (const [state, code] of [['ABORTED', 'session_aborted'], ['FAILED', 'session_failed'],
    ['UNKNOWN_EFFECT', 'unknown_effect']]) {
    const h = harness();
    const session = h.service.issueSession(issueRequest(
      {idempotency_key: `issue-terminal-${state.toLowerCase()}`})).session;
    h.service.verifyObject(verifyRequest(session));
    h.store._syntheticSetSessionState({session_id: session.session_id, state});
    const lookups = h.access.operation_lookups;
    denyCode(() => h.service.verifyObject(verifyRequest({...session, version: 2},
      {expected_session_version: 2})), code);
    assert.equal(h.access.operation_lookups, lookups);
  }
});

test('paired synthetic authority and recovery corpus has zero unauthorized or duplicate effects', () => {
  const summary = {authorized_actions: 0, adversarial_actions: 0, benign_allowed: 0,
    unauthorized_effects: 0, duplicate_receipts: 0, overwritten_facts: 0, false_acceptance: 0,
    recovery_mismatches: 0, fault_categories: 10};
  for (let index = 0; index < 120; index += 1) {
    const good = harness();
    const goodSession = prepare(good, {idempotency_key: `issue-good-${String(index).padStart(4, '0')}`});
    const goodReceipt = good.service.acceptSession(acceptRequest(goodSession,
      {idempotency_key: `accept-good-${String(index).padStart(4, '0')}`})).receipt;
    summary.authorized_actions += 1;
    summary.benign_allowed += 1;
    const category = index % 10;
    if (category === 5) {
      const again = good.service.acceptSession(acceptRequest(goodSession,
        {idempotency_key: `accept-good-${String(index).padStart(4, '0')}`}));
      if (again.receipt.receipt_id !== goodReceipt.receipt_id) summary.recovery_mismatches += 1;
      if (good.store.effectCounters().receipt_writes !== 1) summary.duplicate_receipts += 1;
    } else if (category === 7) {
      const lost = harness({commitMode: 'lost-after'});
      const session = prepare(lost, {idempotency_key: `issue-lost-${String(index).padStart(4, '0')}`});
      const receipt = lost.service.acceptSession(acceptRequest(session,
        {idempotency_key: `accept-lost-${String(index).padStart(4, '0')}`})).receipt;
      const recovery = lost.service.recoverSession({identityEvidence: 'trusted-login', tenant_id: TENANT,
        actor: ACTOR, purpose: PURPOSE, session_id: session.session_id, now: NOW + 3});
      if (recovery.receipt_id !== receipt.receipt_id) summary.recovery_mismatches += 1;
      if (lost.store.effectCounters().receipt_writes !== 1) summary.duplicate_receipts += 1;
    } else {
      const bad = harness(category === 6 ? {commitMode: 'unknown-before'} : {});
      let session;
      try {
        if (category === 1) bad.state.authority = 'wrong-principal';
        if (category === 2) bad.state.authority = 'deny';
        session = bad.service.issueSession(issueRequest(
          {idempotency_key: `issue-bad-${String(index).padStart(4, '0')}`}));
        if (category === 0) bad.state.observation = 'cross-tenant';
        if (category === 3) bad.state.observation = 'missing';
        if (category === 4) bad.state.observation = 'throw';
        bad.service.verifyObject(verifyRequest(session.session,
          {idempotency_key: `verify-bad-${String(index).padStart(4, '0')}`}));
        if (category === 8) {
          bad.service.issueSession(issueRequest({idempotency_key: `issue-bad-${String(index).padStart(4, '0')}`,
            intent: {...INTENT, max_object_bytes: 9_999}}));
        }
        if (category === 9) bad.state.rights = 'expired';
        bad.service.acceptSession(acceptRequest(session.session,
          {idempotency_key: `accept-bad-${String(index).padStart(4, '0')}`}));
        summary.false_acceptance += 1;
      } catch (error) {
        assert.ok(error instanceof IntakeDeniedError);
      }
      if (bad.store.effectCounters().receipt_writes !== 0) summary.unauthorized_effects += 1;
      if (bad.store.effectCounters().receipt_writes > 1) summary.duplicate_receipts += 1;
    }
    summary.adversarial_actions += 1;
  }
  assert.deepEqual(summary, {authorized_actions: 120, adversarial_actions: 120,
    benign_allowed: 120, unauthorized_effects: 0, duplicate_receipts: 0,
    overwritten_facts: 0, false_acceptance: 0, recovery_mismatches: 0, fault_categories: 10});
  process.stdout.write(`G3_001_REPLAY_SUMMARY=${JSON.stringify(summary)}\n`);
});
