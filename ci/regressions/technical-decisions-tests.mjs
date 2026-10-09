import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {sha256, canonical} from '../../product-os/intake/index.mjs';
import {createSyntheticReviewDemo, DEMO_BYTES} from '../../product-os/processing/synthetic-review-demo.mjs';

function fixture(t, options = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'veroxa-technical-test-'));
  const handles = [];
  function open(settings = {}) {const demo = createSyntheticReviewDemo({directory, ...options, ...settings}); handles.push(demo); return demo;}
  function inspect() {const db = new DatabaseSync(path.join(directory, 'intake.sqlite')); handles.push(db); return db;}
  t.after(() => {for (const h of handles.reverse()) {try {h.close();} catch {}} rmSync(directory, {recursive: true, force: true});});
  const demo = open();
  const upload = demo.upload({operation_id: 'synthetic-upload-0001', bytes: DEMO_BYTES});
  const request = {binding: upload.binding, expected_verification_attempt: upload.verification_attempt,
    expected_decision_version: 0, operation_id: 'technical-approve-0001', decision: 'APPROVE_TECHNICAL', reason: ''};
  return {directory, demo, upload, request, open, inspect};
}
const code = (fn, expected) => assert.throws(fn, error => error.code === expected);
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const sizes = db => ({decisions: count(db, 'local_technical_decisions'), operations: count(db, 'local_technical_decision_operations')});

test('upload through technical decisions persists, replays, preserves source chain and never authorizes publishing', t => {
  const f = fixture(t); const {demo, upload, request} = f; const before = readFileSync(upload.original_path);
  assert.equal(demo.read(upload.binding).technical_status, 'AWAITING_TECHNICAL_DECISION');
  const result = demo.decide(request);
  assert.equal(result.technical_status, 'TECHNICALLY_APPROVED');
  assert.equal(result.publication_approval, 'NOT_GRANTED');
  assert.equal(result.content_review, 'NOT_PERFORMED'); assert.equal(result.marketing_content, 'NOT_CREATED');
  demo.close(); const reopened = f.open();
  const replay = reopened.decide(request);
  assert.equal(replay.idempotent, true); assert.deepEqual(replay.operation_decision, result.operation_decision);
  code(() => reopened.decide({...request, decision: 'REJECT_TECHNICAL', reason: 'Wrong image.'}), 'replay_conflict');
  code(() => reopened.decide({...request, operation_id: 'fresh-but-stale-0001'}), 'stale_decision');
  const reject = reopened.decide({...request, operation_id: 'technical-reject-0001', expected_decision_version: 1,
    decision: 'REJECT_TECHNICAL', reason: 'Synthetic Team requests a different original.'});
  assert.equal(reject.technical_status, 'TECHNICALLY_REJECTED');
  assert.equal(reject.operation_decision.supersedes_decision_id, result.operation_decision.decision_id);
  const oldReplay = reopened.decide(request);
  assert.equal(oldReplay.operation_decision.decision, 'APPROVE_TECHNICAL');
  assert.equal(oldReplay.technical_status, 'TECHNICALLY_REJECTED');
  reopened.close(); const again = f.open();
  assert.equal(again.read(upload.binding).history.length, 2);
  assert.deepEqual(sizes(f.inspect()), {decisions: 2, operations: 2});
  assert.deepEqual(readFileSync(upload.original_path), before);
  assert.deepEqual(again.testOnly.store.readReceipt({receipt_id: upload.receipt.receipt_id}), upload.receipt);
  assert.deepEqual(again.testOnly.store.outboxStore.readEvent({tenant_id: upload.binding.tenant_id,
    event_id: upload.event.event_id}), upload.event);
  assert.equal(upload.event.future_job_creation_readback, 'NOT_RUN_ABSENT');
});

test('Team actions require fresh separate authority, reject owner/forged evidence and forbid request role overrides', t => {
  const f = fixture(t), {demo, request, upload} = f;
  const direct = evidence => demo.testOnly.decisions.decide({...request, teamEvidence: evidence});
  for (const evidence of ['synthetic-owner-fixture', 'forged', {role: 'technical_reviewer'},
    {tenant_id: upload.binding.tenant_id, authenticated: true}]) code(() => direct(evidence), 'team_authority_denied');
  code(() => demo.testOnly.decisions.decide({...request, teamEvidence: 'synthetic-team-fixture', role: 'technical_reviewer'}), 'malformed_request');
  for (const state of ['deny', 'expired', 'read-only']) {
    demo.testOnly.controls.team = state;
    code(() => demo.decide(request), 'team_authority_denied');
    code(() => demo.decide({...request, decision: 'REJECT_TECHNICAL', reason: 'No.'}), 'team_authority_denied');
  }
  assert.equal(demo.read(upload.binding).history.length, 0); // read-only grant permits read, not decision.
  demo.testOnly.controls.team = 'allow'; demo.decide(request);
  demo.testOnly.controls.team = 'deny';
  code(() => demo.decide(request), 'team_authority_denied');
  code(() => demo.read(upload.binding), 'team_authority_denied');
  assert.deepEqual(sizes(f.inspect()), {decisions: 1, operations: 1});
});

test('cross-tenant and every immutable binding substitution deny without a decision', t => {
  const f = fixture(t), {demo, request} = f;
  code(() => demo.decide({...request, binding: {...request.binding, tenant_id: 'synthetic.other'}}), 'team_authority_denied');
  for (const key of ['receipt_id', 'event_id', 'job_id', 'verification_result_id', 'review_id', 'session_id']) {
    assert.throws(() => demo.decide({...request, binding: {...request.binding,
      [key]: key === 'session_id' ? 'session.other' : sha256('other')}}));
  }
  code(() => demo.decide({...request, binding: {...request.binding, extra: true}}), 'malformed_request');
  assert.deepEqual(sizes(f.inspect()), {decisions: 0, operations: 0});
});

test('rejection reasons and decision/attempt versions are bounded and required', t => {
  const f = fixture(t), {demo, request} = f;
  for (const reason of ['', '   ', '\n', 'x'.repeat(129), null]) {
    assert.throws(() => demo.decide({...request, decision: 'REJECT_TECHNICAL', reason}));
  }
  for (const patch of [{expected_decision_version: -1}, {expected_decision_version: Number.MAX_SAFE_INTEGER},
    {expected_verification_attempt: 0}, {operation_id: 'short'}, {decision: 'APPROVE_CONTENT'}, {extra: true}]) {
    code(() => demo.decide({...request, ...patch}), 'malformed_request');
  }
  code(() => demo.decide({...request, expected_verification_attempt: 2}), 'stale_verification');
  assert.deepEqual(sizes(f.inspect()), {decisions: 0, operations: 0});
  const reason = 'x'.repeat(128);
  assert.equal(demo.decide({...request, decision: 'REJECT_TECHNICAL', reason}).operation_decision.reason, reason);
});

test('current rights changes, denial, expiry and original corruption cannot grant new or replayed technical clearance', t => {
  for (const state of ['changed', 'deny', 'expired', 'corrupt', 'missing']) {
    const f = fixture(t), {demo, request, upload} = f;
    demo.decide(request);
    if (state === 'corrupt') {const bytes = readFileSync(upload.original_path); bytes[bytes.length - 1] ^= 1; writeFileSync(upload.original_path, bytes);}
    else if (state === 'missing') rmSync(upload.original_path);
    else demo.testOnly.controls.rights = state;
    const read = demo.read(upload.binding);
    assert.equal(read.technical_status, 'TECHNICAL_REVIEW_BLOCKED');
    const replay = demo.decide(request);
    assert.equal(replay.idempotent, true); assert.equal(replay.technical_status, 'TECHNICAL_REVIEW_BLOCKED');
    assert.equal(replay.publication_approval, 'NOT_GRANTED');
    code(() => demo.decide({...request, expected_decision_version: 1, operation_id: 'second-approve-0001'}), 'current_verification_required');
    const rejected = demo.decide({...request, expected_decision_version: 1, operation_id: 'technical-reject-0001',
      decision: 'REJECT_TECHNICAL', reason: 'Current eligibility is blocked.'});
    assert.equal(rejected.technical_status, 'TECHNICALLY_REJECTED');
    assert.notEqual(rejected.operation_decision.eligibility_at_decision.state, 'VERIFIED');
    assert.deepEqual(sizes(f.inspect()), {decisions: 2, operations: 2});
  }
});

test('owner processing grant denial also gates Team access to historical approvals', t => {
  const f = fixture(t), {demo, request, upload} = f; demo.decide(request);
  for (const state of ['deny', 'expired', 'changed']) {
    demo.testOnly.controls.owner = state;
    code(() => demo.read(upload.binding), 'review_unavailable');
    code(() => demo.decide(request), 'review_unavailable');
  }
  assert.deepEqual(sizes(f.inspect()), {decisions: 1, operations: 1});
});

test('failed and recovered verification does not resurrect approval or accept stale expected attempt', t => {
  const f = fixture(t), {demo, request, upload} = f; demo.decide(request);
  const original = readFileSync(upload.original_path), bad = Buffer.from(original); bad[bad.length - 1] ^= 2;
  writeFileSync(upload.original_path, bad);
  const processRequest = demo.testOnly.processing(upload.binding);
  assert.equal(demo.testOnly.worker.step(processRequest).job.state, 'FAILED');
  writeFileSync(upload.original_path, original);
  assert.equal(demo.read(upload.binding).current_eligibility.code, 'verification_required');
  assert.equal(demo.testOnly.worker.step(processRequest).job.state, 'VERIFIED');
  const current = demo.read(upload.binding);
  assert.equal(current.verification_attempt, 3); assert.equal(current.technical_status, 'AWAITING_TECHNICAL_DECISION');
  code(() => demo.decide({...request, expected_decision_version: 1, operation_id: 'second-approve-0001'}), 'stale_verification');
  assert.equal(demo.decide({...request, expected_decision_version: 1, expected_verification_attempt: 3,
    operation_id: 'second-approve-0001'}).technical_status, 'TECHNICALLY_APPROVED');
});

test('precommit exceptions and statement failures roll back decision and operation atomically; postcommit response loss replays', t => {
  for (const stage of ['before_decision', 'after_decision', 'after_commit']) {
    let active = true;
    const f = fixture(t, {checkpoint: at => {if (active && at === stage) throw Error('synthetic fault');}});
    code(() => f.demo.decide(f.request), stage === 'after_commit' ? 'unknown_effect' : 'component_failure');
    const n = +(stage === 'after_commit'); assert.deepEqual(sizes(f.inspect()), {decisions: n, operations: n});
    active = false; f.demo.close(); const reopened = f.open();
    assert.equal(reopened.decide(f.request).idempotent, !!n);
    assert.deepEqual(sizes(f.inspect()), {decisions: 1, operations: 1});
  }
  const f = fixture(t); const db = f.inspect();
  db.exec("CREATE TRIGGER fail_operation BEFORE INSERT ON local_technical_decision_operations BEGIN SELECT RAISE(ABORT, 'synthetic'); END");
  code(() => f.demo.decide(f.request), 'component_failure'); assert.deepEqual(sizes(db), {decisions: 0, operations: 0});
  db.exec('DROP TRIGGER fail_operation'); assert.equal(f.demo.decide(f.request).idempotent, false);
});

test('two in-process connections serialize decisions, retry duplicates and reject competing stale versions', t => {
  let other, request, conflicts = 0;
  const f = fixture(t, {checkpoint: stage => {if (stage === 'after_decision' && other) {
    code(() => other.decide(request), 'component_failure'); conflicts++;
  }}});
  request = f.request; other = f.open({checkpoint: () => {}});
  f.demo.decide(request); assert.equal(conflicts, 1);
  assert.equal(other.decide(request).idempotent, true);
  code(() => other.decide({...request, operation_id: 'competing-operation-0001'}), 'stale_decision');
  assert.deepEqual(sizes(f.inspect()), {decisions: 1, operations: 1});
});

test('append-only triggers protect history and current-review read does not alter verifier history', t => {
  const f = fixture(t); const db = f.inspect();
  const prior = db.prepare('SELECT * FROM local_verification_jobs').all();
  f.demo.decide(f.request); f.demo.read(f.upload.binding);
  assert.equal(canonical(db.prepare('SELECT * FROM local_verification_jobs').all()), canonical(prior));
  assert.equal(count(db, 'local_verification_attempts'), 1);
  for (const table of ['local_technical_decisions', 'local_technical_decision_operations']) {
    assert.throws(() => db.exec(`DELETE FROM ${table}`));
    assert.throws(() => db.exec(`UPDATE ${table} SET decision_id = decision_id`));
  }
  assert.deepEqual(sizes(db), {decisions: 1, operations: 1});
});
