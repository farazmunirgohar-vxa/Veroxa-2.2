import assert from 'node:assert/strict';
import test from 'node:test';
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
      deriveAuthority(input) {return {schema_version: AUTHORITY_SCHEMA, decision: 'allow',
        tenant_id: input.tenant_id, principal_kind: input.actor.kind,
        principal_ref_sha256: input.actor.ref_sha256, purpose: input.purpose, authority_version: 1,
        source_ref_sha256: sha256('synthetic-authority'), evaluated_at: input.now, expires_at: input.now + 100};},
      resolveRightsEligibility(input) {return {schema_version: RIGHTS_ELIGIBILITY_SCHEMA,
        contract: 'ARCH-RIGHTS', decision: 'eligible', tenant_id: input.tenant_id,
        component_ref_sha256: input.component_ref_sha256, purpose: input.purpose,
        ledger_revision: 1, authority_ref_sha256: sha256('synthetic-rights'),
        evaluated_at: input.now, expires_at: input.now + 100};}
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
  return {open, issue, request, binding, put, verify, accept, file, root, filename};
}
const code = (fn, expected) => assert.throws(fn, error => error.code === expected);

test('actual original bytes bind to unchanged intake receipt and survive close/reopen', t => {
  const f = fixture(t); let h = f.open(); const session = f.issue(h);
  const stored = f.put(h, session);
  assert.equal(stored.original.content_sha256, sha256(PNG));
  assert.equal(stored.original.byte_length, PNG.length);
  assert.deepEqual(h.media.readRange({binding: f.binding(session)}), PNG);
  assert.equal(h.media.reconcileOriginal(f.binding(session)).state, 'STORED_UNRECEIPTED');
  h.media.close(); h.db.close(); h = f.open();
  assert.deepEqual(f.put(h, session).original, stored.original);
  assert.equal(f.put(h, session).idempotent, true);
  f.verify(h, session); const result = f.accept(h, session);
  assert.equal(result.receipt.object_records[0].content_sha256, sha256(PNG));
  assert.equal(result.receipt.object_records[0].byte_length, PNG.length);
  assert.equal(result.receipt.object_records[0].original_ref_sha256, stored.original.original_ref_sha256);
  h.media.close(); h.db.close(); h = f.open();
  assert.deepEqual(h.media.readRange({binding: f.binding(session)}), PNG);
  assert.deepEqual(f.accept(h, session).receipt, result.receipt);
  assert.deepEqual(h.media.reconcileOriginal(f.binding(session)), {state: 'RECEIPTED',
    observation: stored.observation, receipt_id: result.receipt.receipt_id});
});

test('same-key changed bytes or media metadata cannot overwrite original', t => {
  const f = fixture(t); const h = f.open(); const session = f.issue(h); f.put(h, session);
  const before = readFileSync(f.file(session));
  code(() => f.put(h, session, Buffer.from('different')), 'immutable_conflict');
  code(() => h.media.putOriginal({binding: f.binding(session), bytes: PNG,
    media_type: 'image/jpeg', now: NOW + 1}), 'limit_exceeded');
  assert.deepEqual(readFileSync(f.file(session)), before);
  assert.equal(h.media.putOriginal({binding: f.binding(session), bytes: PNG,
    media_type: 'image/png', now: NOW + 5}).idempotent, true);
});

test('wrong tenant, session, object and locator bindings refuse storage and retrieval', t => {
  const f = fixture(t); const h = f.open(); const a = f.issue(h); const b = f.issue(h, 'tenant.beta');
  f.put(h, a); f.put(h, b, Buffer.from('tenant beta bytes'));
  for (const wrong of [{tenant_id: b.tenant_id}, {session_id: b.session_id},
    {object_id: b.slots[0].object_id}, {storage_locator_sha256: sha256('wrong')}, {slot: 2}]) {
    const binding = {...f.binding(a), ...wrong};
    code(() => h.media.putOriginal({binding, bytes: PNG, media_type: 'image/png', now: NOW + 1}), 'binding_mismatch');
    code(() => h.media.readRange({binding}), 'binding_mismatch');
    code(() => h.media.observeObject(binding), 'binding_mismatch');
  }
  assert.deepEqual(h.media.readRange({binding: f.binding(a)}), PNG);
  assert.deepEqual(h.media.readRange({binding: f.binding(b)}), Buffer.from('tenant beta bytes'));
  assert.equal(readdirSync(f.root).length, 2);
});

test('current corruption blocks initial acceptance, retrieval and retries without a receipt', t => {
  const f = fixture(t); const h = f.open(); const session = f.issue(h); f.put(h, session); f.verify(h, session);
  const damaged = readFileSync(f.file(session)); damaged[damaged.length - 1] ^= 255;
  writeFileSync(f.file(session), damaged); // Test-only corruption outside adapter API.
  code(() => h.media.readRange({binding: f.binding(session)}), 'incomplete_or_corrupt');
  code(() => f.put(h, session), 'incomplete_or_corrupt');
  code(() => f.accept(h, session), 'object_incomplete');
  assert.equal(h.db.reconcileReceipt({session_id: session.session_id}).record, null);
});

test('later corruption does not rewrite accepted history but current verification fails', t => {
  const f = fixture(t); const h = f.open(); const session = f.issue(h); f.put(h, session); f.verify(h, session);
  const receipt = f.accept(h, session).receipt;
  const damaged = readFileSync(f.file(session)); damaged[damaged.length - 1] ^= 1; writeFileSync(f.file(session), damaged);
  assert.deepEqual(f.accept(h, session).receipt, receipt); // Existing baseline replay is historical.
  code(() => h.media.reconcileOriginal(f.binding(session)), 'incomplete_or_corrupt');
  code(() => h.media.readRange({binding: f.binding(session)}), 'incomplete_or_corrupt');
});

test('exception before create leaves no file and an ordinary retry succeeds', t => {
  let interrupted = true;
  const f = fixture(t, {checkpoint(stage) {if (interrupted && stage === 'before_create') throw Error('injected');}});
  const h = f.open(); const session = f.issue(h);
  assert.throws(() => f.put(h, session), /injected/);
  assert.throws(() => readFileSync(f.file(session)), {code: 'ENOENT'});
  code(() => f.verify(h, session), 'object_incomplete');
  interrupted = false; f.put(h, session); f.verify(h, session); assert.equal(f.accept(h, session).decision, 'accepted');
});

test('partial file remains incomplete across reopen: no false retry success and no overwrite', t => {
  const f = fixture(t); let h = f.open({checkpoint(stage) {if (stage === 'after_header') throw Error('injected');}});
  const session = f.issue(h); assert.throws(() => f.put(h, session), /injected/);
  const partial = readFileSync(f.file(session)); h.media.close(); h.db.close(); h = f.open();
  code(() => f.put(h, session), 'incomplete_or_corrupt');
  code(() => f.verify(h, session), 'object_incomplete');
  code(() => h.media.reconcileOriginal(f.binding(session)), 'incomplete_or_corrupt');
  assert.deepEqual(readFileSync(f.file(session)), partial);
  assert.equal(h.db.reconcileReceipt({session_id: session.session_id}).record, null);
  // Smallest automatic safe route: new intake session/key, leaving partial original untouched.
  const replacement = f.issue(h, 'tenant.alpha', 'issue-key-0002');
  f.put(h, replacement); f.verify(h, replacement); assert.equal(f.accept(h, replacement).decision, 'accepted');
  assert.deepEqual(readFileSync(f.file(session)), partial);
});

test('exception after complete filesystem write reopens and reconciles by identical retry', t => {
  const f = fixture(t); let h = f.open({checkpoint(stage) {if (stage === 'after_write') throw Error('injected');}});
  const session = f.issue(h); assert.throws(() => f.put(h, session), /injected/);
  h.media.close(); h.db.close(); h = f.open();
  assert.equal(h.media.reconcileOriginal(f.binding(session)).state, 'STORED_UNRECEIPTED');
  assert.equal(f.put(h, session).idempotent, true); f.verify(h, session);
  assert.equal(f.accept(h, session).decision, 'accepted');
});

test('pre-receipt failure preserves orphan; fresh retry links it to one durable receipt', t => {
  const f = fixture(t); let h = f.open({commitMode: 'before'}); const session = f.issue(h);
  f.put(h, session); f.verify(h, session); code(() => f.accept(h, session), 'unknown_effect');
  const before = readFileSync(f.file(session));
  assert.equal(h.media.reconcileOriginal(f.binding(session)).state, 'STORED_UNRECEIPTED');
  h.media.close(); h.db.close(); h = f.open();
  assert.equal(f.put(h, session).idempotent, true); const accepted = f.accept(h, session);
  assert.equal(h.media.reconcileOriginal(f.binding(session)).receipt_id, accepted.receipt.receipt_id);
  assert.deepEqual(readFileSync(f.file(session)), before);
});

test('real SQLite rollback and lost post-COMMIT response retain original and reconcile', t => {
  const f = fixture(t); let h = f.open(); const session = f.issue(h); f.put(h, session); f.verify(h, session);
  const raw = new DatabaseSync(f.filename);
  try {
    raw.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON intake_receipts BEGIN SELECT RAISE(ABORT, 'synthetic'); END");
    code(() => f.accept(h, session), 'unknown_effect');
    assert.equal(h.media.reconcileOriginal(f.binding(session)).state, 'STORED_UNRECEIPTED');
    raw.exec('DROP TRIGGER fail_receipt');
  } finally {raw.close();}
  h.media.close(); h.db.close(); h = f.open({commitMode: 'after'});
  assert.equal(f.accept(h, session).decision, 'accepted');
  assert.equal(h.media.reconcileOriginal(f.binding(session)).state, 'RECEIPTED');
});

test('bounded reads preserve exact payload, reject excessive ranges and oversized inputs', t => {
  const f = fixture(t); const h = f.open(); const session = f.issue(h);
  const bytes = Buffer.alloc(150000); for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  f.put(h, session, bytes);
  for (const offset of [0, 65530, 131072, 150000]) {
    assert.deepEqual(h.media.readRange({binding: f.binding(session), offset, length: 65536}), bytes.subarray(offset, offset + 65536));
  }
  for (const range of [{length: 65537}, {length: 0}, {offset: -1}, {offset: 1.5}])
    code(() => h.media.readRange({binding: f.binding(session), ...range}), 'invalid_range');
  const other = f.issue(h, 'tenant.alpha', 'issue-key-0002');
  code(() => f.put(h, other, Buffer.alloc(200001)), 'limit_exceeded');
  assert.throws(() => readFileSync(f.file(other)), {code: 'ENOENT'});
  h.media.close(); code(() => h.media.readRange({binding: f.binding(session)}), 'store_closed');
});

test('truncated, oversized and invalid header files cannot verify', t => {
  const f = fixture(t); const h = f.open();
  for (const [i, mutate] of [b => b.subarray(0, b.length - 1), b => Buffer.concat([b, Buffer.from('x')]),
    b => {b.writeUInt32BE(8193); return b;}, b => {b[4] = 255; return b;}].entries()) {
    const session = f.issue(h, 'tenant.alpha', `issue-key-000${i + 1}`); f.put(h, session);
    writeFileSync(f.file(session), mutate(readFileSync(f.file(session))));
    code(() => f.verify(h, session), 'object_incomplete');
    code(() => f.put(h, session), 'incomplete_or_corrupt');
  }
});

test('accepted session cannot silently recreate a missing original', t => {
  const f = fixture(t); const h = f.open(); const session = f.issue(h); f.put(h, session); f.verify(h, session);
  const receipt = f.accept(h, session).receipt;
  rmSync(f.file(session)); // Test-only missing-file simulation.
  assert.throws(() => f.put(h, session), {code: 'ENOENT'});
  assert.throws(() => readFileSync(f.file(session)), {code: 'ENOENT'});
  assert.deepEqual(f.accept(h, session).receipt, receipt);
});

test('aborted and expired sessions cannot create originals', t => {
  const f = fixture(t); const h = f.open(); const session = f.issue(h);
  code(() => h.media.putOriginal({binding: f.binding(session), bytes: PNG,
    media_type: 'image/png', now: NOW + 600}), 'session_expired');
  h.db.replaceSession({session: {...session, state: 'ABORTED', version: 2}, expected_version: 1});
  code(() => f.put(h, session), 'session_not_writable');
  assert.throws(() => readFileSync(f.file(session)), {code: 'ENOENT'});
});
