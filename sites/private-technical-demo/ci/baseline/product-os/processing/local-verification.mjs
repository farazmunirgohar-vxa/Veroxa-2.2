import {DatabaseSync} from 'node:sqlite';
import {createLocalOriginalStore} from '../media/local-original-store.mjs';
import {canonical, digest, freeze, snapshot, safeHash, IntakeDeniedError,
  DENIAL_CODES} from '../intake/schema.mjs';
import {exact} from '../outbox/schema.mjs';

export class VerificationError extends Error {
  constructor(code) { super(code); this.name = 'VerificationError'; this.code = code; }
}
const fail = code => { throw new VerificationError(code); };
const KIND = 'original-bytes-sha256/v1';
const jobId = event => digest({event_id: event.event_id, kind: KIND});

// Trusted server composition only. Same application-owned SQLite file/root as intake.
// No timers, external effects, worker leases, content decoding, or AI inference.
export function createLocalVerificationWorker({filename, originalRoot, intakeStore, intakeService,
  maxObjectBytes = 10485760, checkpoint = () => {}}) {
  if (typeof filename !== 'string' || !filename || filename.includes('\0')
    || typeof intakeStore?.readProcessingIntent !== 'function'
    || typeof intakeStore?.outboxStore?.reconcileEvent !== 'function'
    || typeof intakeService?.authorizeReceiptAccess !== 'function'
    || typeof intakeService?.assessReceiptProcessing !== 'function'
    || typeof checkpoint !== 'function') fail('component_failure');
  let db, media, closed = false;
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const decode = row => row ? freeze(JSON.parse(row.record)) : null;
  function transaction(fn) {
    if (closed) fail('component_failure');
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    } catch (error) {
      if (db.isTransaction) { closed = true; try {db.close();} catch {} }
      if (error instanceof VerificationError || error instanceof IntakeDeniedError) throw error;
      fail('component_failure');
    }
  }
  try {
    db = new DatabaseSync(filename, {enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false, allowExtension: false, timeout: 100});
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
    transaction(() => db.exec(`
      CREATE TABLE IF NOT EXISTS local_verification_jobs (
        job_id TEXT PRIMARY KEY, event_id TEXT NOT NULL UNIQUE REFERENCES intake_outbox_events(event_id),
        tenant_id TEXT NOT NULL, receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id),
        state TEXT NOT NULL CHECK(state IN ('PENDING','VERIFIED','HOLD','DENIED','FAILED')),
        attempts INTEGER NOT NULL CHECK(attempts >= 0), last_code TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS local_verification_attempts (
        job_id TEXT NOT NULL REFERENCES local_verification_jobs(job_id),
        attempt INTEGER NOT NULL, state TEXT NOT NULL, code TEXT, checked_at INTEGER NOT NULL,
        PRIMARY KEY(job_id, attempt)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS local_verification_results (
        job_id TEXT PRIMARY KEY REFERENCES local_verification_jobs(job_id),
        record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS local_technical_review_items (
        job_id TEXT PRIMARY KEY REFERENCES local_verification_results(job_id),
        record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
    `));
    media = createLocalOriginalStore({root: originalRoot, intakeStore, maxObjectBytes});
  } catch (error) {
    try {db?.close();} catch {}
    throw new VerificationError('component_failure');
  }
  function context(raw) {
    if (closed) fail('component_failure');
    const request = exact(snapshot(raw), ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'now', 'event_id']);
    safeHash(request.event_id, 'malformed_request');
    const {event_id, ...access} = request;
    // Authenticate/authorize the exact actor, tenant, purpose, session and current
    // intake:process grant before any job read or mutation. Credentials are not saved.
    const receipt = intakeService.authorizeReceiptAccess(access);
    const status = intakeStore.readProcessingIntent({tenant_id: request.tenant_id,
      receipt_id: receipt.receipt_id});
    if (!status.event || status.event.event_id !== event_id) fail('event_unavailable');
    const confirmed = intakeStore.outboxStore.reconcileEvent({event: status.event});
    if (confirmed.state !== 'COMMITTED' || canonical(confirmed.event) !== canonical(status.event)) {
      fail('event_unavailable');
    }
    const persisted = decode(get('SELECT record FROM intake_outbox_events WHERE event_id = ? AND tenant_id = ?',
      event_id, request.tenant_id));
    if (!persisted || canonical(persisted) !== canonical(status.event)
      || persisted.receipt_id !== receipt.receipt_id) fail('event_unavailable');
    return {access, receipt, event: status.event, id: jobId(status.event)};
  }
  function row(ctx) {
    const found = get('SELECT * FROM local_verification_jobs WHERE job_id = ?', ctx.id);
    if (found && (found.event_id !== ctx.event.event_id || found.tenant_id !== ctx.receipt.tenant_id
      || found.receipt_id !== ctx.receipt.receipt_id)) fail('binding_mismatch');
    return found ? {...found} : null;
  }
  function assess(ctx) {
    const assessed = intakeService.assessReceiptProcessing(ctx.access);
    if (assessed.decision === 'rights_changed') return {state: 'HOLD', code: 'rights_changed'};
    if (assessed.decision !== 'eligible' || canonical(assessed.receipt) !== canonical(ctx.receipt)) {
      fail('binding_mismatch');
    }
    // These calls use the concrete local adapter, which reads and hashes every byte.
    // Caller-declared MIME is reported only as such; it is not format validation.
    const objects = ctx.receipt.object_records.map(object => {
      const observation = media.observeObject({tenant_id: ctx.receipt.tenant_id,
        session_id: ctx.receipt.session_id, slot: object.slot, object_id: object.object_id,
        storage_locator_sha256: object.storage_locator_sha256});
      for (const key of ['content_sha256', 'byte_length', 'media_type', 'storage_provider_id',
        'storage_object_id', 'storage_version']) if (observation[key] !== object[key]) fail('binding_mismatch');
      const original = media.resolveMediaOriginal({tenant_id: ctx.receipt.tenant_id,
        object_id: object.object_id, content_sha256: object.content_sha256,
        byte_length: object.byte_length, media_type: object.media_type});
      if (original.original_ref_sha256 !== object.original_ref_sha256) fail('binding_mismatch');
      return {object_id: object.object_id, original_ref_sha256: object.original_ref_sha256,
        content_sha256: observation.content_sha256, byte_length: observation.byte_length,
        declared_media_type: observation.media_type};
    });
    const basis = {schema_version: 'product.processing/byte-verification/v1', kind: KIND,
      job_id: ctx.id, event_id: ctx.event.event_id, receipt_id: ctx.receipt.receipt_id,
      tenant_id: ctx.receipt.tenant_id, byte_integrity: 'VERIFIED',
      format_validation: 'NOT_PERFORMED', content_review: 'NOT_PERFORMED', objects};
    return {state: 'VERIFIED', code: null, result: {...basis, result_id: digest(basis)}};
  }
  function output(job, result = null, review = null, idempotent = false) {
    return freeze({job: {...job}, result, review, idempotent});
  }
  function enqueue(raw) {
    return transaction(() => {
      const ctx = context(raw);
      const assessment = intakeService.assessReceiptProcessing(ctx.access);
      if (assessment.decision !== 'eligible') fail('rights_changed');
      const prior = row(ctx);
      if (prior) return output(prior, null, null, true);
      run('INSERT INTO local_verification_jobs VALUES (?, ?, ?, ?, ?, 0, NULL)',
        ctx.id, ctx.event.event_id, ctx.receipt.tenant_id, ctx.receipt.receipt_id, 'PENDING');
      return output(row(ctx));
    });
  }
  function step(raw) {
    const response = transaction(() => {
      const ctx = context(raw);
      const prior = row(ctx);
      if (!prior) fail('job_absent');
      let assessment;
      try { assessment = assess(ctx); }
      catch (error) {
        const code = error instanceof IntakeDeniedError && DENIAL_CODES.includes(error.code)
          ? error.code : 'verification_unavailable';
        assessment = {state: ['object_incomplete', 'object_mismatch', 'verification_unavailable'].includes(code)
          ? 'FAILED' : 'DENIED', code};
      }
      if (assessment.state === 'VERIFIED') {
        const result = assessment.result;
        const reviewBasis = {schema_version: 'product.team/technical-review/v1',
          tenant_id: ctx.receipt.tenant_id, job_id: ctx.id, event_id: ctx.event.event_id,
          receipt_id: ctx.receipt.receipt_id, verification_result_id: result.result_id,
          status: 'AWAITING_HUMAN_CONTENT_REVIEW', kind: 'TECHNICAL_BYTE_VERIFICATION',
          label: 'Original bytes verified; human and content review still required',
          marketing_content: 'NOT_CREATED', publication_approval: 'NOT_GRANTED'};
        const review = {...reviewBasis, review_id: digest(reviewBasis)};
        const oldResult = decode(get('SELECT record FROM local_verification_results WHERE job_id = ?', ctx.id));
        const oldReview = decode(get('SELECT record FROM local_technical_review_items WHERE job_id = ?', ctx.id));
        if (oldResult || oldReview) {
          if (canonical(oldResult) !== canonical(result) || canonical(oldReview) !== canonical(review)) fail('binding_mismatch');
          if (prior.state === 'VERIFIED') return output(prior, oldResult, oldReview, true);
        } else {
          checkpoint('before_result');
          run('INSERT INTO local_verification_results VALUES (?, ?)', ctx.id, canonical(result));
          checkpoint('after_result');
          run('INSERT INTO local_technical_review_items VALUES (?, ?)', ctx.id, canonical(review));
        }
        assessment.review = review;
      }
      const attempt = prior.attempts + 1;
      run('INSERT INTO local_verification_attempts VALUES (?, ?, ?, ?, ?)', ctx.id,
        attempt, assessment.state, assessment.code, ctx.access.now);
      run('UPDATE local_verification_jobs SET state = ?, attempts = ?, last_code = ? WHERE job_id = ?',
        assessment.state, attempt, assessment.code, ctx.id);
      return output(row(ctx), assessment.result ?? null, assessment.review ?? null);
    });
    try {checkpoint('after_commit');} catch {fail('unknown_effect');}
    return response;
  }
  // Read-only fresh observation for trusted decision composition. The decision
  // service holds the shared SQLite writer lock while calling this method.
  // Historical result/review are explicitly separated from current eligibility.
  function readCurrentReview(raw) {
    const ctx = context(raw);
    const job = row(ctx);
    if (!job) fail('job_absent');
    const result = decode(get('SELECT record FROM local_verification_results WHERE job_id = ?', ctx.id));
    const review = decode(get('SELECT record FROM local_technical_review_items WHERE job_id = ?', ctx.id));
    if (!result || !review) fail('review_absent');
    const {result_id, ...resultBasis} = result;
    const {review_id, ...reviewBasis} = review;
    if (digest(resultBasis) !== result_id || digest(reviewBasis) !== review_id
      || result.job_id !== ctx.id || review.job_id !== ctx.id
      || result.tenant_id !== ctx.receipt.tenant_id || review.tenant_id !== ctx.receipt.tenant_id
      || result.receipt_id !== ctx.receipt.receipt_id || review.receipt_id !== ctx.receipt.receipt_id
      || result.event_id !== ctx.event.event_id || review.event_id !== ctx.event.event_id
      || review.verification_result_id !== result_id) fail('binding_mismatch');
    let eligibility;
    try {
      const assessed = assess(ctx);
      if (assessed.state === 'VERIFIED' && canonical(assessed.result) !== canonical(result)) fail('binding_mismatch');
      eligibility = {state: assessed.state, code: assessed.code};
      if (assessed.state === 'VERIFIED' && job.state !== 'VERIFIED') {
        eligibility = {state: 'HOLD', code: 'verification_required'};
      }
    } catch (error) {
      eligibility = {state: 'BLOCKED', code: error instanceof IntakeDeniedError
        && DENIAL_CODES.includes(error.code) ? error.code : 'verification_unavailable'};
    }
    return freeze({job, historical_result: result, historical_review: review, eligibility});
  }
  return Object.freeze({enqueue, step, readCurrentReview,
    close() { if (!closed) {media.close(); db.close(); closed = true;} }});
}
