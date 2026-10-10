import {
  EFFECT_STATES, SESSION_SCHEMA, VERIFIED_OBJECT_SCHEMA, canonical, deny, digest,
  freeze, safeHash, safeId, safeInteger, snapshot, validateSession, validateVerifiedObject
} from './schema.mjs';

const copy = value => snapshot(value, 'component_failure');
const committed = record => freeze({state: 'COMMITTED', record: copy(record)});

export function createMemoryIntakeStore() {
  const sessions = new Map();
  const operations = new Map();
  const objects = new Map();
  const receipts = new Map();
  const sessionReceipt = new Map();
  const counters = {session_writes: 0, object_writes: 0, receipt_writes: 0};

  function operation(key, payloadDigest) {
    const prior = operations.get(key);
    if (!prior) return null;
    if (prior.payload_digest !== payloadDigest) deny('replay_conflict');
    if (!EFFECT_STATES.includes(prior.state)) deny('component_failure');
    return freeze(copy(prior));
  }

  function recordOperation(key, payloadDigest, state, record) {
    const row = {key, payload_digest: payloadDigest, state, record: copy(record)};
    operations.set(key, row);
    return freeze(copy(row));
  }

  return Object.freeze({
    lookupOperation({key, payload_digest}) {
      safeHash(payload_digest, 'malformed_request');
      return operation(key, payload_digest);
    },
    reserveSession({operation_key, payload_digest, session}) {
      const prior = operation(operation_key, payload_digest);
      if (prior) return prior;
      const checked = validateSession(session);
      if (sessions.has(checked.session_id)) deny('replay_conflict');
      sessions.set(checked.session_id, copy(checked));
      counters.session_writes += 1;
      return recordOperation(operation_key, payload_digest, 'COMMITTED', checked);
    },
    readSession({session_id}) {
      safeId(session_id, 'malformed_request');
      const row = sessions.get(session_id);
      return row ? freeze(copy(row)) : null;
    },
    replaceSession({session, expected_version}) {
      const checked = validateSession(session);
      safeInteger(expected_version, 'version_mismatch');
      const prior = sessions.get(checked.session_id);
      if (!prior || prior.version !== expected_version) deny('version_mismatch');
      sessions.set(checked.session_id, copy(checked));
      counters.session_writes += 1;
      return committed(checked);
    },
    reserveObject({operation_key, payload_digest, verified_object}) {
      const prior = operation(operation_key, payload_digest);
      if (prior) return prior;
      const checked = validateVerifiedObject(verified_object);
      const key = `${checked.session_id}/${checked.slot}`;
      const existing = objects.get(key);
      if (existing && canonical(existing) !== canonical(checked)) deny('replay_conflict');
      if (!existing) {
        objects.set(key, copy(checked));
        counters.object_writes += 1;
      }
      return recordOperation(operation_key, payload_digest, 'COMMITTED', checked);
    },
    readObjects({session_id}) {
      safeId(session_id, 'malformed_request');
      return freeze([...objects.values()].filter(row => row.session_id === session_id)
        .sort((a, b) => a.slot - b.slot).map(copy));
    },
    commitReceipt({operation_key, payload_digest, receipt}) {
      const prior = operation(operation_key, payload_digest);
      if (prior) return prior;
      if (receipts.has(receipt.receipt_id)) deny('replay_conflict');
      receipts.set(receipt.receipt_id, copy(receipt));
      sessionReceipt.set(receipt.session_id, receipt.receipt_id);
      counters.receipt_writes += 1;
      return recordOperation(operation_key, payload_digest, 'COMMITTED', receipt);
    },
    reconcileReceipt({session_id}) {
      safeId(session_id, 'malformed_request');
      const id = sessionReceipt.get(session_id);
      return id ? committed(receipts.get(id)) : freeze({state: 'PENDING', record: null});
    },
    readReceipt({receipt_id}) {
      safeHash(receipt_id, 'malformed_request');
      const row = receipts.get(receipt_id);
      return row ? freeze(copy(row)) : null;
    },
    effectCounters() { return freeze({...counters}); },
    _syntheticSetSessionState({session_id, state}) {
      if (!['PENDING', 'ABORTED', 'FAILED', 'UNKNOWN_EFFECT'].includes(state)) deny('component_failure');
      const row = sessions.get(session_id);
      if (!row) deny('cross_tenant_reference');
      sessions.set(session_id, {...row, state, version: row.version + 1});
    }
  });
}

export function makeSession({sessionId, tenantId, actor, intent, authority, issuedAt, slots}) {
  const row = {
    schema_version: SESSION_SCHEMA,
    session_id: sessionId,
    tenant_id: tenantId,
    principal_kind: actor.kind,
    principal_ref_sha256: actor.ref_sha256,
    purpose: intent.purpose,
    intent,
    intent_sha256: digest(intent),
    authority_ref_sha256: authority.source_ref_sha256,
    authority_version: authority.authority_version,
    issued_at: issuedAt,
    expires_at: issuedAt + intent.session_ttl_seconds,
    version: 1,
    state: 'PENDING',
    slots
  };
  return validateSession(row);
}

export function makeVerifiedObject({session, slot, observation, verifiedAt}) {
  const basis = {
    schema_version: VERIFIED_OBJECT_SCHEMA,
    tenant_id: session.tenant_id,
    session_id: session.session_id,
    slot: slot.slot,
    object_id: slot.object_id,
    storage_provider_id: observation.storage_provider_id,
    storage_object_id: observation.storage_object_id,
    storage_version: observation.storage_version,
    storage_locator_sha256: observation.storage_locator_sha256,
    byte_length: observation.byte_length,
    media_type: observation.media_type,
    content_sha256: observation.content_sha256,
    verified_at: verifiedAt,
    session_version: session.version
  };
  return validateVerifiedObject({...basis, verification_ref_sha256: digest(basis)});
}
