import {DatabaseSync} from 'node:sqlite';
import {createLocalOriginalStore} from '../media/local-original-store.mjs';
import {validateDerivative, derivativeDigest, derivativeIdentity, sha256} from '../media/schema.mjs';
import {validateLineage} from '../media/lineage.mjs';
import {createRightsAuthority} from '../rights/authority.mjs';
import {validateLedger, USE_REQUEST_SCHEMA} from '../rights/schema.mjs';
import {canonical, digest, freeze, snapshot} from '../intake/schema.mjs';
import {exact} from '../outbox/schema.mjs';
import {safeHash, safeId, safeInteger} from '../tenant/schema.mjs';
import {IMAGE_RULES, IMAGE_RULESET_ID, IMAGE_LIMITATIONS} from './image-decoder.mjs';
import {encodePreview, inspectPreviewPNG, parsePreviewProtocol, previewRules, PREVIEW_LIMITATIONS} from './image-preview-encoder.mjs';

export class ImagePreviewError extends Error {
  constructor(code) {super(code); this.name = 'ImagePreviewError'; this.code = code;}
}
const fail = code => {throw new ImagePreviewError(code);};
const same = (a, b) => canonical(a) === canonical(b);
// Trusted local composition only. No HTTP handler, user-selectable resolver, provider or hosted consumer.
export function createImagePreviewService({filename, originalRoot, intakeStore, intakeService, rights,
  clock = () => Math.floor(Date.now() / 1000), longestEdge = 512, checkpoint = () => {}}) {
  if (typeof filename !== 'string' || !filename || filename.includes('\0')
    || typeof intakeService?.authorizeReceiptAccess !== 'function'
    || typeof intakeService?.assessReceiptProcessing !== 'function'
    || typeof intakeStore?.outboxStore?.reconcileEvent !== 'function'
    || typeof rights?.resolveRightsLedger !== 'function' || typeof clock !== 'function'
    || typeof checkpoint !== 'function') fail('invalid_configuration');
  const rules = previewRules(longestEdge), rulesetId = digest(rules);
  const authority = createRightsAuthority(rights);
  let db, media, closed = false, active = false;
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function transaction(fn) {
    if (closed || active) fail('component_unavailable'); active = true;
    try {db.exec('BEGIN IMMEDIATE'); try {const value = fn(); db.exec('COMMIT'); return value;}
      catch (error) {if (db.isTransaction) db.exec('ROLLBACK'); throw error;}}
    finally {active = false;}
  }
  try {
    db = new DatabaseSync(filename, {enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false, allowExtension: false, timeout: 100});
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
    transaction(() => db.exec(`
      CREATE TABLE IF NOT EXISTS local_image_previews (
        preview_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL,
        receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id),
        assessment_id TEXT NOT NULL REFERENCES local_image_assessments(assessment_id),
        object_id TEXT NOT NULL, ruleset_id TEXT NOT NULL,
        record TEXT NOT NULL CHECK(json_valid(record)),
        png BLOB NOT NULL CHECK(length(png) BETWEEN 1 AND 2097152),
        UNIQUE(tenant_id, receipt_id, assessment_id, object_id, ruleset_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS local_image_preview_audit (
        preview_id TEXT PRIMARY KEY REFERENCES local_image_previews(preview_id),
        recorded_at INTEGER NOT NULL, record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS previews_no_update BEFORE UPDATE ON local_image_previews
        BEGIN SELECT RAISE(ABORT, 'immutable preview'); END;
      CREATE TRIGGER IF NOT EXISTS previews_no_delete BEFORE DELETE ON local_image_previews
        BEGIN SELECT RAISE(ABORT, 'immutable preview'); END;
      CREATE TRIGGER IF NOT EXISTS preview_audit_no_update BEFORE UPDATE ON local_image_preview_audit
        BEGIN SELECT RAISE(ABORT, 'immutable preview audit'); END;
      CREATE TRIGGER IF NOT EXISTS preview_audit_no_delete BEFORE DELETE ON local_image_preview_audit
        BEGIN SELECT RAISE(ABORT, 'immutable preview audit'); END;
    `));
    media = createLocalOriginalStore({root: originalRoot, intakeStore, maxObjectBytes: 104857600});
  } catch (error) {try {db?.close();} catch {} throw error;}
  function parse(raw) {
    const request = exact(snapshot(raw), ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'event_id', 'object_id', 'assessment_id', 'assessment_result_sha256']);
    for (const key of ['event_id','assessment_id','assessment_result_sha256']) safeHash(request[key], 'malformed_request');
    safeId(request.object_id, 'malformed_request');
    return freeze(request);
  }
  function context(request) {
    const now = clock(); safeInteger(now, 'invalid_clock');
    const {event_id, object_id, assessment_id, assessment_result_sha256, ...requestAccess} = request;
    const access = {...requestAccess, now};
    const receipt = intakeService.authorizeReceiptAccess(access);
    const eligibility = intakeService.assessReceiptProcessing(access);
    if (eligibility.decision !== 'eligible' || !same(eligibility.receipt, receipt)) fail('receipt_or_rights_changed');
    const state = intakeStore.readProcessingIntent({tenant_id: request.tenant_id, receipt_id: receipt.receipt_id});
    if (!state.event || state.event.event_id !== event_id) fail('event_unavailable');
    const reconciled = intakeStore.outboxStore.reconcileEvent({event: state.event});
    const eventRow = get('SELECT record FROM intake_outbox_events WHERE tenant_id=? AND event_id=?', request.tenant_id, event_id);
    if (reconciled.state !== 'COMMITTED' || !same(reconciled.event, state.event) || !eventRow
      || !same(JSON.parse(eventRow.record), state.event) || state.event.receipt_id !== receipt.receipt_id) fail('event_unavailable');
    const object = receipt.object_records.find(o => o.object_id === object_id);
    if (!object || receipt.object_records.filter(o => o.object_id === object_id).length !== 1) fail('object_unavailable');
    const row = get('SELECT * FROM local_image_assessments WHERE assessment_id=? AND tenant_id=?', assessment_id, request.tenant_id);
    const audit = get('SELECT * FROM local_image_assessment_audit WHERE assessment_id=?', assessment_id);
    if (!row || !audit) fail('assessment_unavailable');
    let record; try {record = JSON.parse(row.record);} catch {fail('assessment_invalid');}
    exact(record, ['schema_version','tenant_id','receipt_id','event_id','ruleset_id','rules','objects','outcome','limitations','assessment_id','result_sha256']);
    const {assessment_id: storedId, result_sha256, ...basis} = record;
    const expectedId = digest({tenant_id: request.tenant_id, receipt_id: receipt.receipt_id, event_id, ruleset_id: IMAGE_RULESET_ID});
    if (record.schema_version !== 'product.processing/image-assessment/v1' || storedId !== assessment_id || storedId !== expectedId
      || record.tenant_id !== receipt.tenant_id || record.receipt_id !== receipt.receipt_id || record.event_id !== event_id
      || row.receipt_id !== receipt.receipt_id || row.event_id !== event_id || row.ruleset_id !== IMAGE_RULESET_ID
      || record.ruleset_id !== IMAGE_RULESET_ID || !same(record.rules, IMAGE_RULES) || !same(record.limitations, IMAGE_LIMITATIONS)
      || record.outcome !== 'DECODED' || digest(basis) !== result_sha256 || result_sha256 !== assessment_result_sha256
      || row.record !== canonical(record) || audit.record !== canonical({assessment_id, result_sha256})
      || !Number.isSafeInteger(audit.recorded_at) || audit.recorded_at > now
      || !Array.isArray(record.objects) || record.objects.length !== receipt.object_records.length) fail('assessment_invalid');
    for (let i = 0; i < record.objects.length; i++) {
      const a = record.objects[i], source = receipt.object_records[i];
      exact(a, ['object_id','original_ref_sha256','original_content_sha256','byte_length','declared_media_type',
        'decoder','decoder_version','detected_format','width','height','outcome','code']);
      if (a.object_id !== source.object_id || a.original_ref_sha256 !== source.original_ref_sha256
        || a.original_content_sha256 !== source.content_sha256 || a.byte_length !== source.byte_length
        || a.declared_media_type !== source.media_type || a.outcome !== 'DECODED' || a.code !== null
        || a.decoder !== IMAGE_RULES.decoder || a.decoder_version !== IMAGE_RULES.decoder_version
        || !['JPEG','PNG'].includes(a.detected_format) || (a.detected_format === 'JPEG' ? 'image/jpeg' : 'image/png') !== source.media_type
        || !Number.isSafeInteger(a.width) || !Number.isSafeInteger(a.height) || a.width < 1 || a.height < 1
        || a.width * a.height > IMAGE_RULES.max_pixels) fail('assessment_invalid');
    }
    const technical = record.objects.find(o => o.object_id === object_id);
    const binding = {tenant_id: receipt.tenant_id, session_id: receipt.session_id,
      slot: object.slot, object_id, storage_locator_sha256: object.storage_locator_sha256};
    const observation = media.observeObject(binding);
    for (const key of ['content_sha256','byte_length','media_type','storage_provider_id','storage_object_id','storage_version']) {
      if (observation[key] !== object[key]) fail('original_changed');
    }
    const original = media.resolveMediaOriginal({tenant_id: receipt.tenant_id, object_id,
      content_sha256: object.content_sha256, byte_length: object.byte_length, media_type: object.media_type});
    if (original.original_ref_sha256 !== object.original_ref_sha256) fail('original_changed');
    const asset = sha256(`${receipt.tenant_id}/data/${object_id}`);
    const ledger = validateLedger(rights.resolveRightsLedger(freeze({tenant_id: receipt.tenant_id, asset_ref_sha256: asset})));
    const subjects = new Map();
    for (const grant of ledger.grants) {
      const kind = subjects.get(grant.subject_ref_sha256);
      if (kind && kind !== grant.subject_kind) fail('ambiguous_rights_component');
      subjects.set(grant.subject_ref_sha256, grant.subject_kind);
    }
    const use = {schema_version: USE_REQUEST_SCHEMA, tenant_id: receipt.tenant_id, asset_ref_sha256: asset,
      purpose: 'internal_review', platform: 'internal', audience: 'internal', territory: 'worldwide', use_at: now,
      paid: false, modifications: ['crop_resize'], attribution_text: null,
      endorsement: false, resale: false, sensitive_inference: false, sublicense: false, components: [...new Map(ledger.grants
        .filter(grant => grant.subject_kind !== 'asset')
        .map(grant => [grant.subject_ref_sha256, {subject_ref_sha256: grant.subject_ref_sha256, subject_kind: grant.subject_kind}])).values()]
        .sort((a, b) => a.subject_ref_sha256.localeCompare(b.subject_ref_sha256))};
    const permission = authority.assessUsage({identityEvidence: request.identityEvidence,
      target: {tenant_id: receipt.tenant_id, object_id}, use, expectedRevision: ledger.revision});
    if (permission.decision !== 'eligible') fail('modification_rights_denied');
    return {receipt, object, original, technical, binding, assessment_id, assessment_result_sha256,
      permission, now, event_id};
  }
  const contextIdentity = ctx => ({receipt: ctx.receipt, object: ctx.object, original: ctx.original,
    technical: ctx.technical, assessment_id: ctx.assessment_id, assessment_result_sha256: ctx.assessment_result_sha256,
    permission: Object.fromEntries(Object.entries(ctx.permission).filter(([key]) => !['use_at','decision_ref_sha256'].includes(key)))});
  function readSource(ctx) {
    if (ctx.object.byte_length > rules.max_input_bytes) fail('input_limit');
    const chunks = [];
    for (let offset = 0; offset < ctx.object.byte_length; offset += 65536) {
      chunks.push(media.readRange({binding: ctx.binding, offset, length: Math.min(65536, ctx.object.byte_length - offset)}));
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== ctx.object.byte_length || sha256(bytes) !== ctx.object.content_sha256) fail('original_changed');
    return bytes;
  }
  function identity(ctx) {return {schema_version: 'product.processing/image-preview-identity/v1',
    tenant_id: ctx.receipt.tenant_id, receipt_id: ctx.receipt.receipt_id, event_id: ctx.event_id,
    object_id: ctx.object.object_id, original_ref_sha256: ctx.original.original_ref_sha256,
    original_version: ctx.original.version, assessment_id: ctx.assessment_id,
    assessment_result_sha256: ctx.assessment_result_sha256, ruleset_id: rulesetId};}
  function buildRecord(ctx, encoded, id, createdAt, rightsEvidence) {
    if (encoded.info.source_width !== ctx.technical.width || encoded.info.source_height !== ctx.technical.height
      || encoded.info.source_format !== ctx.technical.detected_format) fail('assessment_mismatch');
    const evidence = {schema_version: 'product.processing/image-preview-evidence/v1', identity: identity(ctx),
      rules, encoding: encoded.info, source_content_sha256: ctx.object.content_sha256,
      output_sha256: sha256(encoded.bytes), rights_at_creation: rightsEvidence, limitations: PREVIEW_LIMITATIONS};
    const evidenceHash = digest(evidence);
    const derivativeBasis = {schema_version: 'product.media/derivative/v1', tenant_id: ctx.receipt.tenant_id,
      derivative_id: `p${BigInt(`0x${id}`).toString(36)}`, parent_ref_sha256: ctx.original.original_ref_sha256,
      parent_kind: 'original', parent_version: ctx.original.version, transform_id: 'local.pixel-preview',
      transform_parameters: {longest_edge: rules.longest_edge, ruleset_id: rulesetId},
      tool_name: 'Pillow', tool_version: rules.decoder_version, tool_evidence_ref_sha256: evidenceHash,
      output_sha256: evidence.output_sha256, byte_length: encoded.bytes.length, media_type: 'image/png',
      actor_kind: 'product_service', actor_ref_sha256: digest({service: 'local.image-preview', ruleset_id: rulesetId}),
      version: 1, created_at: createdAt};
    const derivative = {...derivativeBasis, derivative_ref_sha256: derivativeIdentity(derivativeBasis)};
    derivative.derivative_record_digest = derivativeDigest(derivative);
    validateDerivative(derivative); validateLineage({tenant_id: ctx.receipt.tenant_id, originals: [ctx.original], derivatives: [derivative]});
    const basis = {schema_version: 'product.processing/image-preview/v1', preview_id: id,
      evidence, evidence_sha256: evidenceHash, derivative};
    return freeze({...basis, record_sha256: digest(basis)});
  }
  function existing(ctx, id) {
    const row = get('SELECT * FROM local_image_previews WHERE preview_id=?', id);
    const audit = get('SELECT * FROM local_image_preview_audit WHERE preview_id=?', id);
    if (!row && !audit) return null;
    if (!row || !audit || row.tenant_id !== ctx.receipt.tenant_id || row.receipt_id !== ctx.receipt.receipt_id
      || row.assessment_id !== ctx.assessment_id || row.object_id !== ctx.object.object_id || row.ruleset_id !== rulesetId) fail('immutable_conflict');
    let record; try {record = JSON.parse(row.record);} catch {fail('immutable_conflict');}
    const bytes = Buffer.from(row.png); const png = inspectPreviewPNG(bytes, rules);
    const info = record?.evidence?.encoding;
    if (!info || png.width !== info.width || png.height !== info.height || png.mode !== info.mode
      || info.byte_length !== bytes.length || !Number.isSafeInteger(audit.recorded_at)
      || audit.recorded_at > ctx.now) fail('immutable_conflict');
    const header = Buffer.from(canonical(info)); const length = Buffer.alloc(4); length.writeUInt32BE(header.length);
    parsePreviewProtocol(Buffer.concat([length, header, bytes]), rules);
    const expected = buildRecord(ctx, {info, bytes}, id, audit.recorded_at, record.evidence.rights_at_creation);
    if (row.record !== canonical(expected) || audit.record !== canonical({preview_id: id, record_sha256: expected.record_sha256,
      output_sha256: expected.derivative.output_sha256})) fail('immutable_conflict');
    return {record: expected, bytes};
  }
  function operation(raw, create) {
    const request = parse(raw);
    const result = transaction(() => {
      const ctx = context(request); readSource(ctx); // Reauthorize and rehash even replay/read.
      const id = digest(identity(ctx));
      const prior = existing(ctx, id);
      if (prior) {
        checkpoint('before_return'); const refreshed = context(request); readSource(refreshed);
        if (!same(contextIdentity(ctx), contextIdentity(refreshed))) fail('binding_changed');
        return {...prior, idempotent: true};
      }
      if (!create) fail('preview_unavailable');
      checkpoint('before_decode');
      const beforeDecode = context(request); // Fresh modification rights immediately before decoding.
      if (!same(contextIdentity(ctx), contextIdentity(beforeDecode))) fail('binding_changed');
      const encoded = encodePreview(readSource(beforeDecode), ctx.object.media_type, rules);
      checkpoint('after_decode');
      const refreshed = context(request); readSource(refreshed);
      if (!same(contextIdentity(ctx), contextIdentity(refreshed))) fail('binding_changed');
      const record = buildRecord(refreshed, encoded, id, refreshed.now, refreshed.permission);
      checkpoint('before_result');
      run('INSERT INTO local_image_previews VALUES (?,?,?,?,?,?,?,?)', id, ctx.receipt.tenant_id,
        ctx.receipt.receipt_id, ctx.assessment_id, ctx.object.object_id, rulesetId, canonical(record), encoded.bytes);
      checkpoint('after_result');
      run('INSERT INTO local_image_preview_audit VALUES (?,?,?)', id, refreshed.now,
        canonical({preview_id: id, record_sha256: record.record_sha256, output_sha256: record.derivative.output_sha256}));
      checkpoint('after_audit');
      const final = context(request); readSource(final);
      if (!same(contextIdentity(refreshed), contextIdentity(final))) fail('binding_changed');
      const stored = existing(final, id);
      if (!stored || !same(stored.record, record) || !stored.bytes.equals(encoded.bytes)) fail('immutable_conflict');
      return {record, bytes: Buffer.from(encoded.bytes), idempotent: false};
    });
    try {checkpoint('after_commit');} catch {fail('unknown_effect');}
    // A synchronous trusted callback can revoke rights after COMMIT; preserve history, deny bytes.
    transaction(() => {const ctx = context(request); readSource(ctx);
      const stored = existing(ctx, result.record.preview_id);
      if (!stored || !same(stored.record, result.record) || !stored.bytes.equals(result.bytes)) fail('immutable_conflict');});
    return result;
  }
  return Object.freeze({create: raw => operation(raw, true), read: raw => operation(raw, false),
    rules, ruleset_id: rulesetId, close() {if (!closed) {media.close(); db.close(); closed = true;}}});
}
