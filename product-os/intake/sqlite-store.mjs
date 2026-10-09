import {DatabaseSync} from 'node:sqlite';
import {IntakeDeniedError, canonical, deny, freeze, safeHash, safeId, safeInteger,
  validateSession, validateVerifiedObject} from './schema.mjs';
import {validateReceipt} from './receipt.mjs';
import {intakeIntent} from '../outbox/intake-intent.mjs';
import {buildLogicalEvent, validateLogicalEvent} from '../outbox/event.mjs';
import {OutboxDeniedError, deny as outboxDeny, exact, snapshot} from '../outbox/schema.mjs';

// Trusted service-side adapter: authorization and live dependency checks remain in
// createIntakeService. Never expose this handle directly to an untrusted caller.
export function createSqliteIntakeStore({filename}) {
  if (typeof filename !== 'string' || !filename || filename.includes('\0')) deny('component_failure');
  let db;
  let closed = false;
  function guarded(fn) {
    if (closed) deny('component_failure');
    try { return fn(); } catch (error) {
      if (error instanceof IntakeDeniedError || error instanceof OutboxDeniedError) throw error;
      deny('component_failure');
    }
  }
  function transaction(fn) {
    return guarded(() => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        try { if (db.isTransaction) db.exec('ROLLBACK'); }
        catch { closed = true; try { db.close(); } catch {} }
        throw error;
      }
    });
  }
  try {
    db = new DatabaseSync(filename, {enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false, allowExtension: false, timeout: 100});
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
    transaction(() => db.exec(`
      CREATE TABLE IF NOT EXISTS intake_sessions (
        session_id TEXT PRIMARY KEY, version INTEGER NOT NULL,
        state TEXT NOT NULL, record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_slots (
        session_id TEXT NOT NULL REFERENCES intake_sessions(session_id),
        slot INTEGER NOT NULL, object_id TEXT NOT NULL UNIQUE,
        PRIMARY KEY(session_id, slot)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_objects (
        session_id TEXT NOT NULL, slot INTEGER NOT NULL,
        record TEXT NOT NULL CHECK(json_valid(record)), PRIMARY KEY(session_id, slot),
        FOREIGN KEY(session_id, slot) REFERENCES intake_slots(session_id, slot)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_receipts (
        receipt_id TEXT PRIMARY KEY, session_id TEXT NOT NULL UNIQUE
          REFERENCES intake_sessions(session_id),
        record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_processing_intents (
        receipt_id TEXT PRIMARY KEY REFERENCES intake_receipts(receipt_id),
        record TEXT NOT NULL CHECK(json_valid(record)), event_id TEXT UNIQUE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_outbox_events (
        event_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, idempotency_key TEXT NOT NULL,
        correlation_id TEXT NOT NULL, record TEXT NOT NULL CHECK(json_valid(record)),
        UNIQUE(tenant_id, idempotency_key), UNIQUE(tenant_id, correlation_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_operations (
        key TEXT PRIMARY KEY, payload_digest TEXT NOT NULL,
        record TEXT NOT NULL CHECK(json_valid(record))
      ) STRICT;
    `));
  } catch {
    try { db?.close(); } catch {}
    deny('component_failure');
  }
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const decode = row => row ? freeze(JSON.parse(row.record)) : null;
  const committed = record => freeze({state: 'COMMITTED', record});
  function operation(key, payloadDigest) {
    if (typeof key !== 'string' || key.length < 1 || key.length > 1024
      || /[\u0000-\u001f\u007f]/u.test(key)) deny('malformed_request');
    safeHash(payloadDigest, 'malformed_request');
    const row = get('SELECT payload_digest, record FROM intake_operations WHERE key = ?', key);
    if (!row) return null;
    if (row.payload_digest !== payloadDigest) deny('replay_conflict');
    return freeze({key, payload_digest: payloadDigest, state: 'COMMITTED', record: decode(row)});
  }
  function recordOperation(key, payloadDigest, record) {
    run('INSERT INTO intake_operations VALUES (?, ?, ?)', key, payloadDigest, canonical(record));
    return freeze({key, payload_digest: payloadDigest, state: 'COMMITTED', record});
  }
  function sessionById(id) {
    const row = decode(get('SELECT record FROM intake_sessions WHERE session_id = ?', id));
    return row && validateSession(row);
  }
  function objectsBySession(id) {
    return freeze(db.prepare('SELECT record FROM intake_objects WHERE session_id = ? ORDER BY slot')
      .all(id).map(row => validateVerifiedObject(decode(row))));
  }
  function receiptBySession(id) {
    const row = decode(get('SELECT record FROM intake_receipts WHERE session_id = ?', id));
    return row && validateReceipt(row);
  }
  function updateSession(session, expectedVersion) {
    const result = run('UPDATE intake_sessions SET version = ?, state = ?, record = ? WHERE session_id = ? AND version = ?',
      session.version, session.state, canonical(session), session.session_id, expectedVersion);
    if (result.changes !== 1) deny('version_mismatch');
  }
  function processingIntent(tenantId, receiptId) {
    safeId(tenantId, 'cross_tenant_reference'); safeHash(receiptId, 'malformed_request');
    const receipt = decode(get('SELECT record FROM intake_receipts WHERE receipt_id = ?', receiptId));
    if (!receipt || receipt.tenant_id !== tenantId) outboxDeny('receipt_mismatch');
    const row = get('SELECT record, event_id FROM intake_processing_intents WHERE receipt_id = ?', receiptId);
    // Old receipts are deliberately visible as legacy, not silently backfilled.
    if (!row) return freeze({state: 'LEGACY_INTENT_ABSENT', intent: null, event: null});
    validateReceipt(receipt);
    const intent = decode(row);
    const session = sessionById(receipt.session_id);
    if (!session || session.state !== 'ACCEPTED' || session.version !== receipt.session_version + 1
      || ['tenant_id', 'principal_kind', 'principal_ref_sha256', 'purpose', 'intent_sha256',
        'authority_ref_sha256', 'authority_version'].some(key => session[key] !== receipt[key])
      || canonical(intent) !== canonical(intakeIntent(receipt))) outboxDeny('receipt_mismatch');
    const event = row.event_id ? decode(get('SELECT record FROM intake_outbox_events WHERE event_id = ?', row.event_id)) : null;
    if (row.event_id && !event) outboxDeny('unknown_effect');
    return freeze({state: event ? 'COMMITTED' : 'PENDING', intent, event});
  }
  function checkedEvent(raw) {
    const event = validateLogicalEvent(exact(snapshot(raw), ['event']).event);
    const status = processingIntent(event.tenant_id, event.receipt_id);
    if (!status.intent) outboxDeny('commit_required');
    const {receipt, transaction, request} = status.intent;
    const expected = buildLogicalEvent({receipt, transaction, request,
      authority: {principal_kind: receipt.principal_kind, principal_ref_sha256: receipt.principal_ref_sha256,
        source_ref_sha256: receipt.authority_ref_sha256, authority_version: receipt.authority_version}});
    if (canonical(expected) !== canonical(event)) outboxDeny('replay_conflict');
    return {event, status};
  }
  // append/reconcile/read compatibility only. No claims, jobs, or external effects.
  const outboxStore = Object.freeze({
    appendEvent(raw) {
      return transaction(() => {
        const {event, status} = checkedEvent(raw);
        const prior = decode(get('SELECT record FROM intake_outbox_events WHERE tenant_id = ? AND idempotency_key = ?',
          event.tenant_id, event.idempotency_key));
        if (prior) {
          if (canonical(prior) !== canonical(event)) outboxDeny('replay_conflict');
          if (status.event?.event_id !== event.event_id) outboxDeny('unknown_effect');
          return freeze({state: 'COMMITTED', event: prior, idempotent: true});
        }
        if (get('SELECT event_id FROM intake_outbox_events WHERE tenant_id = ? AND correlation_id = ?',
          event.tenant_id, event.correlation_id)) outboxDeny('correlation_conflict');
        run('INSERT INTO intake_outbox_events VALUES (?, ?, ?, ?, ?)', event.event_id,
          event.tenant_id, event.idempotency_key, event.correlation_id, canonical(event));
        run('UPDATE intake_processing_intents SET event_id = ? WHERE receipt_id = ? AND event_id IS NULL',
          event.event_id, event.receipt_id);
        return freeze({state: 'COMMITTED', event, idempotent: false});
      });
    },
    reconcileEvent(raw) {
      return guarded(() => {
        const {status} = checkedEvent(raw);
        return freeze({state: status.state, event: status.event});
      });
    },
    readEvent(raw) {
      return guarded(() => {
        const row = exact(snapshot(raw), ['tenant_id', 'event_id']);
        safeId(row.tenant_id, 'cross_tenant_reference'); safeHash(row.event_id, 'cross_tenant_reference');
        const event = decode(get('SELECT record FROM intake_outbox_events WHERE tenant_id = ? AND event_id = ?',
          row.tenant_id, row.event_id));
        return event && validateLogicalEvent(event);
      });
    }
  });
  return Object.freeze({
    outboxStore,
    readProcessingIntent({tenant_id, receipt_id}) {
      return guarded(() => processingIntent(tenant_id, receipt_id));
    },
    lookupOperation({key, payload_digest}) { return guarded(() => operation(key, payload_digest)); },
    reserveSession({operation_key, payload_digest, session}) {
      return transaction(() => {
        const prior = operation(operation_key, payload_digest);
        if (prior) return prior;
        const checked = validateSession(session);
        if (checked.version !== 1 || checked.state !== 'PENDING') deny('version_mismatch');
        if (sessionById(checked.session_id)) deny('replay_conflict');
        for (const slot of checked.slots) {
          if (get('SELECT object_id FROM intake_slots WHERE object_id = ?', slot.object_id)) deny('replay_conflict');
        }
        run('INSERT INTO intake_sessions VALUES (?, ?, ?, ?)', checked.session_id,
          checked.version, checked.state, canonical(checked));
        for (const slot of checked.slots) run('INSERT INTO intake_slots VALUES (?, ?, ?)',
          checked.session_id, slot.slot, slot.object_id);
        return recordOperation(operation_key, payload_digest, checked);
      });
    },
    readSession({session_id}) {
      return guarded(() => { safeId(session_id, 'malformed_request'); return sessionById(session_id); });
    },
    replaceSession({session, expected_version}) {
      return transaction(() => {
        const checked = validateSession(session);
        safeInteger(expected_version, 'version_mismatch');
        const prior = sessionById(checked.session_id);
        if (!prior) deny('version_mismatch');
        // commitReceipt already advanced this exact state atomically. The unchanged
        // service's subsequent replace is an idempotent acknowledgement.
        if (prior.state === 'ACCEPTED' && prior.version === expected_version + 1
          && canonical(prior) === canonical(checked)) return committed(prior);
        if (prior.version !== expected_version || checked.version !== expected_version + 1) deny('version_mismatch');
        if (prior.state !== 'PENDING' || !['ABORTED', 'FAILED', 'UNKNOWN_EFFECT'].includes(checked.state)) deny('session_failed');
        if (canonical({...checked, state: prior.state, version: prior.version}) !== canonical(prior)) deny('replay_conflict');
        updateSession(checked, expected_version);
        return committed(checked);
      });
    },
    reserveObject({operation_key, payload_digest, verified_object}) {
      return transaction(() => {
        const prior = operation(operation_key, payload_digest);
        if (prior) return prior;
        const checked = validateVerifiedObject(verified_object);
        const session = sessionById(checked.session_id);
        if (!session || checked.tenant_id !== session.tenant_id) deny('cross_tenant_reference');
        if (session.state !== 'PENDING') deny('session_failed');
        if (checked.session_version !== session.version) deny('version_mismatch');
        const slot = session.slots.find(row => row.slot === checked.slot);
        if (!slot || slot.object_id !== checked.object_id
          || slot.storage_locator_sha256 !== checked.storage_locator_sha256) deny('object_mismatch');
        if (checked.byte_length > session.intent.max_object_bytes
          || !session.intent.allowed_media_types.includes(checked.media_type)) deny('limit_exceeded');
        const existing = decode(get('SELECT record FROM intake_objects WHERE session_id = ? AND slot = ?', checked.session_id, checked.slot));
        if (existing && canonical(existing) !== canonical(checked)) deny('replay_conflict');
        if (!existing) run('INSERT INTO intake_objects VALUES (?, ?, ?)', checked.session_id, checked.slot, canonical(checked));
        return recordOperation(operation_key, payload_digest, checked);
      });
    },
    readObjects({session_id}) {
      return guarded(() => { safeId(session_id, 'malformed_request'); return objectsBySession(session_id); });
    },
    commitReceipt({operation_key, payload_digest, receipt}) {
      return transaction(() => {
        const prior = operation(operation_key, payload_digest);
        if (prior) return prior;
        const checked = validateReceipt(receipt);
        const session = sessionById(checked.session_id);
        if (!session || checked.tenant_id !== session.tenant_id) deny('cross_tenant_reference');
        const existing = receiptBySession(checked.session_id);
        if (existing) {
          if (canonical(existing) !== canonical(checked)) deny('replay_conflict');
          return recordOperation(operation_key, payload_digest, existing);
        }
        if (session.state !== 'PENDING') deny('session_failed');
        if (session.version !== checked.session_version) deny('version_mismatch');
        for (const key of ['principal_kind', 'principal_ref_sha256', 'purpose', 'intent_sha256', 'authority_ref_sha256', 'authority_version']) {
          if (checked[key] !== session[key]) deny('dependency_denied');
        }
        if (checked.accepted_at < session.issued_at || checked.accepted_at >= session.expires_at) deny('session_expired');
        const objects = objectsBySession(session.session_id);
        if (objects.length !== session.intent.object_count || objects.length !== checked.object_records.length) deny('object_incomplete');
        objects.forEach((object, index) => {
          if (object.session_version !== session.version) deny('version_mismatch');
          for (const key of ['slot', 'object_id', 'storage_provider_id', 'storage_object_id', 'storage_version',
            'storage_locator_sha256', 'byte_length', 'media_type', 'content_sha256', 'verification_ref_sha256']) {
            if (checked.object_records[index][key] !== object[key]) deny('object_mismatch');
          }
        });
        if (get('SELECT receipt_id FROM intake_receipts WHERE receipt_id = ?', checked.receipt_id)) deny('replay_conflict');
        run('INSERT INTO intake_receipts VALUES (?, ?, ?)', checked.receipt_id, checked.session_id, canonical(checked));
        run('INSERT INTO intake_processing_intents VALUES (?, ?, NULL)', checked.receipt_id,
          canonical(intakeIntent(checked)));
        updateSession(validateSession({...session, state: 'ACCEPTED', version: session.version + 1}), session.version);
        return recordOperation(operation_key, payload_digest, checked);
      });
    },
    reconcileReceipt({session_id}) {
      return guarded(() => {
        safeId(session_id, 'malformed_request');
        const row = receiptBySession(session_id);
        return row ? committed(row) : freeze({state: 'PENDING', record: null});
      });
    },
    readReceipt({receipt_id}) {
      return guarded(() => {
        safeHash(receipt_id, 'malformed_request');
        const row = decode(get('SELECT record FROM intake_receipts WHERE receipt_id = ?', receipt_id));
        return row && validateReceipt(row);
      });
    },
    close() { if (!closed) { guarded(() => db.close()); closed = true; } }
  });
}

