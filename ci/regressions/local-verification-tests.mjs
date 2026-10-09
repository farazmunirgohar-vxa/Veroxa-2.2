import assert from 'node:assert/strict';
import test from 'node:test';
import {createLocalVerificationWorker} from '../../product-os/processing/local-verification.mjs';
import {createIntakeOutboxReconciler} from '../../product-os/outbox/intake-reconciler.mjs';
import {AUTHORITY_SCHEMA as OUTBOX_AUTHORITY} from '../../product-os/outbox/schema.mjs';
import {mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createLocalOriginalStore} from '../../product-os/media/local-original-store.mjs';
import {createSqliteIntakeStore} from '../../product-os/intake/sqlite-store.mjs';
import {AUTHORITY_SCHEMA, INTENT_SCHEMA, RIGHTS_ELIGIBILITY_SCHEMA, sha256,
  createIntakeService} from '../../product-os/intake/index.mjs';

const NOW = 2000000000;
const ACTOR = {kind: 'human', ref_sha256: sha256('synthetic-owner')};
const PNG = Buffer.from('89504e470d0a1a0a00010203040506070809', 'hex'); // Signature fixture, not a decoded image.
const intent = {schema_version: INTENT_SCHEMA, purpose: 'media.upload', object_count: 1,
  max_object_bytes: 200000, allowed_media_types: ['image/png'], session_ttl_seconds: 600, version: 1};
function fixture(t, {checkpoint, commitMode} = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'veroxa-originals-'));
  const root = path.join(dir, 'originals');
  const filename = path.join(dir, 'intake.sqlite');
  const handles = []; let ids = 0;
  const state = {authority: 'allow', rights: 'allow', actions: []};
  t.after(() => {for (const handle of handles) {try {handle.close();} catch {}}
    rmSync(dir, {recursive: true, force: true});});
  function open(options = {}) {
    const db = createSqliteIntakeStore({filename}); handles.push(db);
    const media = createLocalOriginalStore({root, intakeStore: db, maxObjectBytes: 200000,
      checkpoint: options.checkpoint ?? checkpoint}); handles.push(media);
    const store = (options.commitMode ?? commitMode) ? {...db, commitReceipt(input) {
      if ((options.commitMode ?? commitMode) === 'before') throw Error('synthetic pre-receipt failure');
      db.commitReceipt(input); throw Error('synthetic lost response');
    }} : db;
    const service = createIntakeService({store, observeObject: media.observeObject,
      resolveMediaOriginal: media.resolveMediaOriginal,
      idFactory: {next(kind) {return `${kind}.${++ids}`;}},
      // Explicit trusted synthetic authority/rights, not real authentication or legal clearance.
      deriveAuthority(input) {state.actions.push(input.action);
        if (state.authority === 'deny') throw Error('synthetic revoked');
        return {schema_version: AUTHORITY_SCHEMA, decision: 'allow',
        tenant_id: input.tenant_id, principal_kind: input.actor.kind,
        principal_ref_sha256: input.actor.ref_sha256, purpose: input.purpose, authority_version: state.authority === 'changed' ? 2 : 1,
        source_ref_sha256: sha256('synthetic-authority'), evaluated_at: input.now, expires_at: state.authority === 'expired' ? input.now : input.now + 100};},
      resolveRightsEligibility(input) {return {schema_version: RIGHTS_ELIGIBILITY_SCHEMA,
        contract: 'ARCH-RIGHTS', decision: state.rights === 'deny' ? 'denied' : 'eligible', tenant_id: input.tenant_id,
        component_ref_sha256: input.component_ref_sha256, purpose: input.purpose,
        ledger_revision: state.rights === 'changed' ? 2 : 1, authority_ref_sha256: sha256('synthetic-rights'),
        evaluated_at: input.now, expires_at: state.rights === 'expired' ? input.now : input.now + 100};}
    });
    return {db, media, service};
  }
  function issue(h, tenant_id = 'tenant.alpha', key = 'issue-key-0001') {
    return h.service.issueSession({identityEvidence: 'synthetic-login', tenant_id, actor: ACTOR,
      intent, idempotency_key: key, now: NOW}).session;
  }
  function request(session, key = 'accept-key-0001') {return {identityEvidence: 'synthetic-login',
    tenant_id: session.tenant_id, actor: ACTOR, purpose: session.purpose, session_id: session.session_id,
    expected_session_version: 1, idempotency_key: key, now: NOW + 2};}
  const binding = session => ({tenant_id: session.tenant_id, session_id: session.session_id, ...session.slots[0]});
  const put = (h, session, bytes = PNG) => h.media.putOriginal({binding: binding(session), bytes, media_type: 'image/png', now: NOW + 1});
  const verify = (h, session) => h.service.verifyObject({...request(session, 'verify-key-0001'), slot: 1});
  const accept = (h, session) => h.service.acceptSession(request(session));
  const file = session => path.join(root, sha256(session.tenant_id), `${sha256(session.slots[0].object_id)}.original`);
  function processing(session, event) {return {identityEvidence: 'synthetic-login', tenant_id: session.tenant_id,
    actor: ACTOR, purpose: session.purpose, session_id: session.session_id, now: NOW + 1000,
    event_id: event.event_id};}
  function event(h, session) {
    const reconcile = createIntakeOutboxReconciler({intakeService: h.service, store: h.db,
      deriveAuthority(input) {return {schema_version: OUTBOX_AUTHORITY, decision: 'allow',
        tenant_id: input.tenant_id, principal_kind: ACTOR.kind, principal_ref_sha256: ACTOR.ref_sha256,
        action: input.action, authority_version: 1, source_ref_sha256: sha256('synthetic-authority'),
        evaluated_at: input.now, expires_at: input.now + 100};}});
    const {event_id, ...request} = processing(session, {event_id: 'unused'});
    return reconcile.reconcile(request).event;
  }
  function worker(h, checkpoint) {const handle = createLocalVerificationWorker({filename,
    originalRoot: root, intakeStore: h.db, intakeService: h.service, maxObjectBytes: 200000, checkpoint});
    handles.push(handle); return handle;}
  function inspect() {const raw = new DatabaseSync(filename); handles.push(raw); return raw;}
  function prepare() {const h = open(); const session = issue(h); put(h, session); verify(h, session);
    const receipt = accept(h, session).receipt; const emitted = event(h, session);
    return {h, session, receipt, emitted, request: processing(session, emitted)};}
  return {open, issue, request, binding, put, verify, accept, file, root, filename, state,
    processing, event, worker, inspect, prepare};
}
const code = (fn, expected) => assert.throws(fn, error => error.code === expected);

const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const sizes = db => Object.fromEntries(['jobs', 'attempts', 'results'].map(s => [s,
  count(db, `local_verification_${s}`)]).concat([['reviews', count(db, 'local_technical_review_items')]]));

test('one durable job verifies actual bytes and creates honest technical review across reopen and duplicate connections', t => {
  const f = fixture(t); let {h, session, receipt, emitted, request} = f.prepare();
  const before = readFileSync(f.file(session)); let worker = f.worker(h);
  assert.equal(worker.enqueue(request).job.state, 'PENDING');
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 0, results: 0, reviews: 0});
  worker.close(); h.media.close(); h.db.close(); h = f.open(); worker = f.worker(h);
  const other = f.worker(f.open()); assert.equal(other.enqueue(request).idempotent, true);
  f.state.actions.length = 0;
  const result = worker.step(request);
  assert.equal(result.job.state, 'VERIFIED');
  assert.equal(result.result.objects[0].content_sha256, sha256(PNG));
  assert.equal(result.result.objects[0].byte_length, PNG.length);
  assert.equal(result.result.objects[0].declared_media_type, 'image/png');
  assert.equal(result.result.format_validation, 'NOT_PERFORMED');
  assert.equal(result.review.status, 'AWAITING_HUMAN_CONTENT_REVIEW');
  assert.equal(result.review.publication_approval, 'NOT_GRANTED');
  assert.equal(result.review.marketing_content, 'NOT_CREATED');
  assert.ok(f.state.actions.every(action => action === 'intake:process'));
  const replay = other.step({...request, now: NOW + 2000});
  assert.equal(replay.idempotent, true); assert.deepEqual(replay.result, result.result);
  assert.deepEqual(replay.review, result.review);
  worker.close(); worker = f.worker(h);
  assert.deepEqual(worker.step(request).result, result.result);
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 1, results: 1, reviews: 1});
  assert.deepEqual(readFileSync(f.file(session)), before);
  assert.deepEqual(h.db.readReceipt({receipt_id: receipt.receipt_id}), receipt);
  assert.deepEqual(h.db.outboxStore.readEvent({tenant_id: request.tenant_id, event_id: emitted.event_id}), emitted);
  assert.equal(emitted.future_job_creation_readback, 'NOT_RUN_ABSENT');
});

test('current authority, tenant, principal, purpose and event binding deny before job access or mutation', t => {
  const f = fixture(t); const {h, request} = f.prepare(); const worker = f.worker(h); const db = f.inspect();
  for (const state of ['deny', 'expired', 'changed']) {
    f.state.authority = state; code(() => worker.enqueue(request), 'authority_denied');
    assert.equal(count(db, 'local_verification_jobs'), 0);
  }
  f.state.authority = 'allow'; worker.enqueue(request);
  for (const patch of [{tenant_id: 'tenant.foreign'}, {actor: {kind: 'human', ref_sha256: sha256('other')}},
    {purpose: 'other.purpose'}, {session_id: 'missing.session'}, {event_id: sha256('other.event')},
    {extra: 'untrusted'}]) assert.throws(() => worker.step({...request, ...patch}));
  assert.deepEqual(sizes(db), {jobs: 1, attempts: 0, results: 0, reviews: 0});
  worker.step(request); f.state.authority = 'deny';
  code(() => worker.step(request), 'authority_denied');
  assert.deepEqual(sizes(db), {jobs: 1, attempts: 1, results: 1, reviews: 1});
});

test('changed eligible rights HOLD differs from denial and expiry; existing outbox denial stays unchanged', t => {
  const f = fixture(t); const {h, request, session} = f.prepare(); let worker = f.worker(h);
  worker.enqueue(request);
  f.state.rights = 'changed';
  const held = worker.step(request);
  assert.equal(held.job.state, 'HOLD'); assert.equal(held.job.last_code, 'rights_changed');
  assert.equal(held.result, null); assert.equal(held.review, null);
  code(() => f.event(h, session), 'dependency_denied');
  worker.close(); worker = f.worker(h);
  assert.equal(worker.step(request).job.state, 'HOLD');
  for (const denied of ['deny', 'expired']) {
    f.state.rights = denied; const result = worker.step(request);
    assert.equal(result.job.state, 'DENIED'); assert.equal(result.job.last_code, 'dependency_denied');
    assert.equal(result.result, null); assert.equal(result.review, null);
  }
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 4, results: 0, reviews: 0});
  f.state.rights = 'allow'; assert.equal(worker.step(request).job.state, 'VERIFIED');
  f.state.rights = 'deny'; const later = worker.step(request);
  assert.equal(later.job.state, 'DENIED'); assert.equal(later.result, null); assert.equal(later.review, null);
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 6, results: 1, reviews: 1});
  f.state.rights = 'allow'; assert.equal(worker.step(request).job.state, 'VERIFIED');
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 7, results: 1, reviews: 1});
});

test('missing and corrupt source cannot yield result or review, retry history survives reopen', t => {
  const f = fixture(t); let {h, request, session} = f.prepare(); let worker = f.worker(h); worker.enqueue(request);
  const original = readFileSync(f.file(session)); const bad = Buffer.from(original); bad[bad.length - 1] ^= 1;
  writeFileSync(f.file(session), bad);
  let result = worker.step(request); assert.equal(result.job.state, 'FAILED'); assert.equal(result.result, null);
  worker.close(); h.media.close(); h.db.close(); h = f.open(); worker = f.worker(h);
  rmSync(f.file(session)); result = worker.step(request); assert.equal(result.job.state, 'FAILED');
  assert.equal(result.job.attempts, 2); assert.equal(result.review, null);
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 2, results: 0, reviews: 0});
  // Test-only restoration, never automatic production repair or overwriting an original.
  writeFileSync(f.file(session), original); const success = worker.step(request);
  assert.equal(success.job.state, 'VERIFIED'); assert.equal(success.job.attempts, 3);
  writeFileSync(f.file(session), bad); const later = worker.step(request);
  assert.equal(later.job.state, 'FAILED'); assert.equal(later.result, null); assert.equal(later.review, null);
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 4, results: 1, reviews: 1});
});

test('statement failure atomically rolls back result, review, attempt and completion state', t => {
  const f = fixture(t); const {h, request} = f.prepare(); const worker = f.worker(h); worker.enqueue(request);
  const db = f.inspect();
  db.exec("CREATE TRIGGER fail_review BEFORE INSERT ON local_technical_review_items BEGIN SELECT RAISE(ABORT, 'synthetic'); END");
  code(() => worker.step(request), 'component_failure');
  assert.deepEqual(sizes(db), {jobs: 1, attempts: 0, results: 0, reviews: 0});
  assert.equal(db.prepare('SELECT state FROM local_verification_jobs').get().state, 'PENDING');
  db.exec('DROP TRIGGER fail_review'); assert.equal(worker.step(request).job.state, 'VERIFIED');
});

test('precommit injected exceptions roll back; lost postcommit response replays exact durable completion', t => {
  for (const stage of ['before_result', 'after_result', 'after_commit']) {
    const f = fixture(t); const {h, request} = f.prepare();
    let active = true; let worker = f.worker(h, current => {if (active && stage === current) throw Error('synthetic');});
    worker.enqueue(request); code(() => worker.step(request), stage === 'after_commit' ? 'unknown_effect' : 'component_failure');
    const committed = stage === 'after_commit';
    assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: +committed, results: +committed, reviews: +committed});
    worker.close(); active = false; worker = f.worker(h);
    const result = worker.step(request); assert.equal(result.idempotent, committed);
    assert.equal(result.job.state, 'VERIFIED');
    assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 1, results: 1, reviews: 1});
  }
});

test('two in-process connections cannot both perform completion while write transaction owns SQLite', t => {
  const f = fixture(t); const {h, request} = f.prepare(); const other = f.worker(f.open()); let conflicts = 0;
  const worker = f.worker(h, stage => {if (stage === 'before_result') {
    code(() => other.step(request), 'component_failure'); conflicts++;
  }});
  worker.enqueue(request); assert.equal(worker.step(request).job.state, 'VERIFIED');
  assert.equal(conflicts, 1); assert.equal(other.step(request).idempotent, true);
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 1, results: 1, reviews: 1});
});

test('work without enqueue or durable event refuses; pending queue survives bounded busy transaction', t => {
  const f = fixture(t); const {h, request} = f.prepare(); const worker = f.worker(h); const db = f.inspect();
  code(() => worker.step(request), 'job_absent');
  code(() => worker.enqueue({...request, event_id: sha256('fabricated')}), 'event_unavailable');
  db.exec('BEGIN IMMEDIATE');
  try {code(() => worker.enqueue(request), 'component_failure');} finally {db.exec('ROLLBACK');}
  assert.equal(count(db, 'local_verification_jobs'), 0); worker.enqueue(request);
  db.exec('BEGIN IMMEDIATE');
  try {code(() => worker.step(request), 'component_failure');} finally {db.exec('ROLLBACK');}
  assert.equal(db.prepare('SELECT state FROM local_verification_jobs').get().state, 'PENDING');
  assert.equal(worker.step(request).job.state, 'VERIFIED');
});

test('concrete worker scans actual original bytes even if another trusted dependency wrongly reports eligibility', t => {
  const f = fixture(t); const {h, request, session, receipt} = f.prepare();
  const worker = createLocalVerificationWorker({filename: f.filename, originalRoot: f.root,
    intakeStore: h.db, intakeService: {
      authorizeReceiptAccess: h.service.authorizeReceiptAccess,
      assessReceiptProcessing() {return {decision: 'eligible', receipt};}
    }});
  t.after(() => worker.close()); worker.enqueue(request);
  const bad = readFileSync(f.file(session)); bad[bad.length - 1] ^= 8; writeFileSync(f.file(session), bad);
  const result = worker.step(request); assert.equal(result.job.state, 'FAILED');
  assert.equal(result.result, null); assert.equal(result.review, null);
  assert.deepEqual(sizes(f.inspect()), {jobs: 1, attempts: 1, results: 0, reviews: 0});
});

test('event tampering cannot create a job and changed rights cannot enqueue new work', t => {
  const f = fixture(t); const {h, request, emitted} = f.prepare(); const worker = f.worker(h); const db = f.inspect();
  for (const mode of ['changed', 'deny', 'expired']) {
    f.state.rights = mode; assert.throws(() => worker.enqueue(request));
    assert.equal(count(db, 'local_verification_jobs'), 0);
  }
  f.state.rights = 'allow';
  db.prepare('UPDATE intake_outbox_events SET record = ? WHERE event_id = ?')
    .run(JSON.stringify({...emitted, payload_sha256: sha256('tampered')}), emitted.event_id);
  assert.throws(() => worker.enqueue(request));
  assert.equal(count(db, 'local_verification_jobs'), 0);
});
