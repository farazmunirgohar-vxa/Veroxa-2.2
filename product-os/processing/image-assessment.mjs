import {DatabaseSync} from 'node:sqlite';
import {createLocalOriginalStore} from '../media/local-original-store.mjs';
import {canonical, digest, freeze, snapshot, safeHash} from '../intake/schema.mjs';
import {exact} from '../outbox/schema.mjs';
import {sha256} from '../media/schema.mjs';
import {decodeImage, IMAGE_RULES, IMAGE_RULESET_ID, IMAGE_LIMITATIONS} from './image-decoder.mjs';

export class ImageAssessmentError extends Error {
  constructor(code) {super(code); this.name = 'ImageAssessmentError'; this.code = code;}
}
const fail = code => {throw new ImageAssessmentError(code);};
// Internal trusted composition. No HTTP handler, worker lease, provider, or status promotion.
export function createImageAssessmentService({filename, originalRoot, intakeStore, intakeService,
  checkpoint = () => {}}) {
  if (typeof filename !== 'string' || !filename || filename.includes('\0')
    || typeof intakeStore?.readProcessingIntent !== 'function'
    || typeof intakeStore?.outboxStore?.reconcileEvent !== 'function'
    || typeof intakeService?.authorizeReceiptAccess !== 'function'
    || typeof intakeService?.assessReceiptProcessing !== 'function'
    || typeof checkpoint !== 'function') fail('invalid_configuration');
  let db, media, closed = false, active = false;
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function transaction(fn) {
    if (closed || active) fail('component_unavailable');
    active = true;
    try {
      db.exec('BEGIN IMMEDIATE');
      try {const value = fn(); db.exec('COMMIT'); return value;}
      catch (error) {if (db.isTransaction) db.exec('ROLLBACK'); throw error;}
    } finally {active = false;}
  }
  try {
    db = new DatabaseSync(filename, {enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false, allowExtension: false, timeout: 100});
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
    transaction(() => db.exec(`
      CREATE TABLE IF NOT EXISTS local_image_assessments (
        assessment_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id),
        event_id TEXT NOT NULL REFERENCES intake_outbox_events(event_id),
        ruleset_id TEXT NOT NULL,
        record TEXT NOT NULL CHECK(json_valid(record)),
        UNIQUE(tenant_id, receipt_id, event_id, ruleset_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS local_image_assessment_audit (
        assessment_id TEXT PRIMARY KEY REFERENCES local_image_assessments(assessment_id),
        recorded_at INTEGER NOT NULL, record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS image_assessments_no_update BEFORE UPDATE ON local_image_assessments
        BEGIN SELECT RAISE(ABORT, 'immutable image assessment'); END;
      CREATE TRIGGER IF NOT EXISTS image_assessments_no_delete BEFORE DELETE ON local_image_assessments
        BEGIN SELECT RAISE(ABORT, 'immutable image assessment'); END;
      CREATE TRIGGER IF NOT EXISTS image_audit_no_update BEFORE UPDATE ON local_image_assessment_audit
        BEGIN SELECT RAISE(ABORT, 'immutable image assessment audit'); END;
      CREATE TRIGGER IF NOT EXISTS image_audit_no_delete BEFORE DELETE ON local_image_assessment_audit
        BEGIN SELECT RAISE(ABORT, 'immutable image assessment audit'); END;
    `));
    // Storage admission limit stays unchanged; assessment applies its smaller independent bound.
    media = createLocalOriginalStore({root: originalRoot, intakeStore, maxObjectBytes: 104857600});
  } catch (error) {try {db?.close();} catch {} throw error;}
  function context(raw) {
    const request = exact(snapshot(raw), ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'now', 'event_id']);
    safeHash(request.event_id, 'malformed_request');
    const {event_id, ...access} = request;
    const receipt = intakeService.authorizeReceiptAccess(access);
    const assessed = intakeService.assessReceiptProcessing(access);
    if (assessed.decision !== 'eligible') fail('rights_changed');
    if (canonical(assessed.receipt) !== canonical(receipt)) fail('binding_mismatch');
    const status = intakeStore.readProcessingIntent({tenant_id: request.tenant_id, receipt_id: receipt.receipt_id});
    if (!status.event || status.event.event_id !== event_id) fail('event_unavailable');
    const reconciled = intakeStore.outboxStore.reconcileEvent({event: status.event});
    const persisted = get('SELECT record FROM intake_outbox_events WHERE event_id = ? AND tenant_id = ?', event_id, request.tenant_id);
    if (reconciled.state !== 'COMMITTED' || canonical(reconciled.event) !== canonical(status.event)
      || !persisted || canonical(JSON.parse(persisted.record)) !== canonical(status.event)
      || status.event.receipt_id !== receipt.receipt_id) fail('event_unavailable');
    return {access, receipt, event_id};
  }
  function assess(raw) {
    const result = transaction(() => {
      const ctx = context(raw);
      const objects = ctx.receipt.object_records.map(object => {
        const binding = {tenant_id: ctx.receipt.tenant_id, session_id: ctx.receipt.session_id,
          slot: object.slot, object_id: object.object_id, storage_locator_sha256: object.storage_locator_sha256};
        const observation = media.observeObject(binding);
        for (const key of ['content_sha256', 'byte_length', 'media_type', 'storage_provider_id',
          'storage_object_id', 'storage_version']) if (observation[key] !== object[key]) fail('binding_mismatch');
        const original = media.resolveMediaOriginal({tenant_id: ctx.receipt.tenant_id,
          object_id: object.object_id, content_sha256: object.content_sha256,
          byte_length: object.byte_length, media_type: object.media_type});
        if (original.original_ref_sha256 !== object.original_ref_sha256) fail('binding_mismatch');
        let technical;
        if (object.byte_length > IMAGE_RULES.max_input_bytes || ctx.receipt.object_records.length > IMAGE_RULES.max_objects) {
          technical = {decoder: IMAGE_RULES.decoder, decoder_version: IMAGE_RULES.decoder_version,
            detected_format: null, width: null, height: null, outcome: 'LIMIT_EXCEEDED',
            code: object.byte_length > IMAGE_RULES.max_input_bytes ? 'input_bytes' : 'object_count'};
        } else {
          const chunks = [];
          for (let offset = 0; offset < object.byte_length; offset += 65536) {
            chunks.push(media.readRange({binding, offset, length: Math.min(65536, object.byte_length - offset)}));
          }
          const bytes = Buffer.concat(chunks);
          // Re-hash the exact assembled buffer sent to decoder, not just individual reads.
          if (bytes.length !== object.byte_length || sha256(bytes) !== object.content_sha256) fail('binding_mismatch');
          technical = decodeImage(bytes, object.media_type);
        }
        return {object_id: object.object_id, original_ref_sha256: object.original_ref_sha256,
          original_content_sha256: object.content_sha256, byte_length: object.byte_length,
          declared_media_type: object.media_type, ...technical};
      });
      checkpoint('after_decode');
      const refreshed = context(raw);
      if (canonical(refreshed) !== canonical(ctx)) fail('binding_mismatch');
      const basis = {schema_version: 'product.processing/image-assessment/v1',
        tenant_id: ctx.receipt.tenant_id, receipt_id: ctx.receipt.receipt_id, event_id: ctx.event_id,
        ruleset_id: IMAGE_RULESET_ID, rules: IMAGE_RULES, objects,
        outcome: objects.every(o => o.outcome === 'DECODED') ? 'DECODED' : 'NOT_DECODED',
        limitations: IMAGE_LIMITATIONS};
      const id = digest({tenant_id: basis.tenant_id, receipt_id: basis.receipt_id,
        event_id: basis.event_id, ruleset_id: basis.ruleset_id});
      const record = {...basis, assessment_id: id, result_sha256: digest(basis)};
      const prior = get('SELECT * FROM local_image_assessments WHERE assessment_id = ?', id);
      const audit = get('SELECT * FROM local_image_assessment_audit WHERE assessment_id = ?', id);
      if (prior || audit) {
        if (!prior || !audit || prior.tenant_id !== basis.tenant_id || prior.receipt_id !== basis.receipt_id
          || prior.event_id !== basis.event_id || prior.ruleset_id !== basis.ruleset_id
          || prior.record !== canonical(record)
          || audit.record !== canonical({assessment_id: id, result_sha256: record.result_sha256})) fail('immutable_conflict');
        return freeze({record, idempotent: true});
      }
      checkpoint('before_result');
      run('INSERT INTO local_image_assessments VALUES (?, ?, ?, ?, ?, ?)', id,
        basis.tenant_id, basis.receipt_id, basis.event_id, basis.ruleset_id, canonical(record));
      checkpoint('after_result');
      run('INSERT INTO local_image_assessment_audit VALUES (?, ?, ?)', id, ctx.access.now,
        canonical({assessment_id: id, result_sha256: record.result_sha256}));
      checkpoint('after_audit');
      return freeze({record, idempotent: false});
    });
    try {checkpoint('after_commit');} catch {fail('unknown_effect');}
    return result;
  }
  return Object.freeze({assess, close() {if (!closed) {media.close(); db.close(); closed = true;}}});
}
