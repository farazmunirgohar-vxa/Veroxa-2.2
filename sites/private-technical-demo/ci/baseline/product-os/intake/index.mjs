import {validateOriginal} from '../media/schema.mjs';
import {
  ACTOR_KINDS, AUTHORITY_SCHEMA, DENIAL_CODES, EFFECT_STATES, INTENT_SCHEMA,
  IntakeDeniedError, OBSERVATION_SCHEMA, RECEIPT_SCHEMA, RIGHTS_ELIGIBILITY_SCHEMA,
  SESSION_SCHEMA, SESSION_STATES, VERIFIED_OBJECT_SCHEMA, canonical, deny, digest, freeze,
  publicResult, safeHash, safeId, safeInteger, sha256, snapshot, validateActor,
  validateAuthority, validateIntent, validateObservation, validateRightsEligibility,
  validateSession, validateVerifiedObject
} from './schema.mjs';
import {createMemoryIntakeStore, makeSession, makeVerifiedObject} from './session.mjs';
import {buildReceipt, receiptCanonical, validateReceipt} from './receipt.mjs';

export {
  ACTOR_KINDS, AUTHORITY_SCHEMA, DENIAL_CODES, EFFECT_STATES, INTENT_SCHEMA,
  IntakeDeniedError, OBSERVATION_SCHEMA, RECEIPT_SCHEMA, RIGHTS_ELIGIBILITY_SCHEMA,
  SESSION_SCHEMA, SESSION_STATES, VERIFIED_OBJECT_SCHEMA, buildReceipt, canonical,
  createMemoryIntakeStore, digest, receiptCanonical, sha256, validateAuthority,
  validateIntent, validateObservation, validateReceipt, validateRightsEligibility,
  validateSession, validateVerifiedObject
};

const DEPENDENCIES = Object.freeze([
  'deriveAuthority', 'idFactory', 'observeObject', 'resolveMediaOriginal',
  'resolveRightsEligibility', 'store'
]);

function exactObject(value, keys, code = 'malformed_request') {
  const row = snapshot(value, code);
  if (!row || typeof row !== 'object' || Array.isArray(row)) deny(code);
  const actual = Reflect.ownKeys(row);
  if (actual.length !== keys.length || actual.some(key => typeof key !== 'string' || !keys.includes(key))) {
    deny(code);
  }
  return row;
}

function validateIdempotencyKey(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._:-]{7,127}$/u.test(value)) deny('malformed_request');
  return value;
}

function requireNow(value) { safeInteger(value, 'malformed_request'); return value; }

function checkSessionAccess(session, {tenantId, actor, purpose, expectedVersion, now}) {
  if (!session || session.tenant_id !== tenantId) deny('cross_tenant_reference');
  if (session.principal_kind !== actor.kind || session.principal_ref_sha256 !== actor.ref_sha256) {
    deny('principal_mismatch');
  }
  if (session.purpose !== purpose) deny('wrong_purpose');
  const committedRetryVersion = session.state === 'ACCEPTED'
    && session.version === expectedVersion + 1;
  if (session.version !== expectedVersion && !committedRetryVersion) deny('version_mismatch');
  if (session.state === 'ABORTED') deny('session_aborted');
  if (session.state === 'FAILED') deny('session_failed');
  if (session.state === 'UNKNOWN_EFFECT') deny('unknown_effect');
  if (session.expires_at <= now) deny('session_expired');
}

export function createIntakeService(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) deny('component_failure');
  const dependencyKeys = Reflect.ownKeys(input);
  if (dependencyKeys.length !== DEPENDENCIES.length
    || dependencyKeys.some(key => typeof key !== 'string' || !DEPENDENCIES.includes(key))) {
    deny('component_failure');
  }
  const descriptors = Object.getOwnPropertyDescriptors(input);
  if (Object.values(descriptors).some(row => !Object.hasOwn(row, 'value') || !row.enumerable
    || typeof row.get === 'function' || typeof row.set === 'function')) deny('component_failure');
  const dependencies = input;
  const {deriveAuthority, idFactory, observeObject, resolveMediaOriginal,
    resolveRightsEligibility, store} = dependencies;
  if (typeof deriveAuthority !== 'function' || typeof observeObject !== 'function'
    || typeof resolveMediaOriginal !== 'function' || typeof resolveRightsEligibility !== 'function'
    || typeof idFactory?.next !== 'function') deny('component_failure');
  for (const method of ['lookupOperation', 'reserveSession', 'readSession', 'replaceSession',
    'reserveObject', 'readObjects', 'commitReceipt', 'reconcileReceipt']) {
    if (typeof store?.[method] !== 'function') deny('component_failure');
  }

  function authority({identityEvidence, tenantId, actor, purpose, now, action = 'storage:write'}) {
    let result;
    try {
      result = deriveAuthority(freeze({identityEvidence, tenant_id: tenantId, actor,
        purpose, action, now}));
    } catch { deny('authority_denied'); }
    return validateAuthority(result, {tenantId, actor, purpose, now});
  }

  function nextId(kind, context) {
    let id;
    try { id = idFactory.next(kind, freeze({...context})); } catch { deny('component_failure'); }
    safeId(id, 'component_failure');
    return id;
  }

  function issueSession(raw) {
    const request = exactObject(raw,
      ['identityEvidence', 'tenant_id', 'actor', 'intent', 'idempotency_key', 'now']);
    safeId(request.tenant_id, 'cross_tenant_reference');
    const actor = validateActor(request.actor);
    const intent = validateIntent(request.intent);
    validateIdempotencyKey(request.idempotency_key);
    requireNow(request.now);
    const grant = authority({identityEvidence: request.identityEvidence, tenantId: request.tenant_id,
      actor, purpose: intent.purpose, now: request.now});
    const payload = {tenant_id: request.tenant_id, actor, intent};
    const payload_digest = digest(payload);
    const operation_key = `issue/${request.tenant_id}/${actor.ref_sha256}/${request.idempotency_key}`;
    const prior = store.lookupOperation({key: operation_key, payload_digest});
    if (prior) {
      if (prior.state !== 'COMMITTED') deny(prior.state === 'UNKNOWN_EFFECT' ? 'unknown_effect' : 'session_failed');
      return publicResult({decision: 'issued', session: validateSession(prior.record), idempotent: true});
    }
    const sessionId = nextId('session', {tenant_id: request.tenant_id,
      principal_ref_sha256: actor.ref_sha256, idempotency_key: request.idempotency_key});
    const slots = [];
    for (let index = 1; index <= intent.object_count; index += 1) {
      const object_id = nextId('object', {tenant_id: request.tenant_id, session_id: sessionId, slot: index});
      slots.push(freeze({slot: index, object_id,
        storage_locator_sha256: digest({tenant_id: request.tenant_id, session_id: sessionId,
          slot: index, object_id})}));
    }
    const session = makeSession({sessionId, tenantId: request.tenant_id, actor, intent,
      authority: grant, issuedAt: request.now, slots});
    const result = store.reserveSession({operation_key, payload_digest, session});
    if (result.state !== 'COMMITTED') deny(result.state === 'UNKNOWN_EFFECT' ? 'unknown_effect' : 'session_failed');
    return publicResult({decision: 'issued', session: validateSession(result.record), idempotent: false});
  }

  function verifyObject(raw) {
    const request = exactObject(raw, ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'slot', 'expected_session_version', 'idempotency_key', 'now']);
    safeId(request.tenant_id, 'cross_tenant_reference');
    safeId(request.purpose, 'wrong_purpose');
    safeId(request.session_id, 'malformed_request');
    safeInteger(request.slot, 'object_mismatch');
    safeInteger(request.expected_session_version, 'version_mismatch');
    validateIdempotencyKey(request.idempotency_key);
    requireNow(request.now);
    const actor = validateActor(request.actor);
    authority({identityEvidence: request.identityEvidence, tenantId: request.tenant_id,
      actor, purpose: request.purpose, now: request.now});
    const session = validateSession(store.readSession({session_id: request.session_id}));
    checkSessionAccess(session, {tenantId: request.tenant_id, actor, purpose: request.purpose,
      expectedVersion: request.expected_session_version, now: request.now});
    const slot = session.slots.find(item => item.slot === request.slot);
    if (!slot) deny('object_mismatch');
    const payload_digest = digest({tenant_id: request.tenant_id, session_id: request.session_id,
      slot: request.slot, principal_ref_sha256: actor.ref_sha256,
      expected_session_version: request.expected_session_version});
    const operation_key = `verify/${request.tenant_id}/${request.session_id}/${request.slot}/${request.idempotency_key}`;
    const prior = store.lookupOperation({key: operation_key, payload_digest});
    if (prior) {
      if (prior.state !== 'COMMITTED') deny(prior.state === 'UNKNOWN_EFFECT' ? 'unknown_effect' : 'session_failed');
      return publicResult({decision: 'verified', object: validateVerifiedObject(prior.record), idempotent: true});
    }
    if (session.state !== 'PENDING') deny(session.state === 'ACCEPTED' ? 'replay_conflict' : 'session_failed');
    let observation;
    try {
      observation = validateObservation(observeObject(freeze({tenant_id: session.tenant_id,
        session_id: session.session_id, slot: slot.slot, object_id: slot.object_id,
        storage_locator_sha256: slot.storage_locator_sha256})));
    } catch (error) {
      if (error instanceof IntakeDeniedError) throw error;
      deny('object_incomplete');
    }
    if (observation.tenant_id !== session.tenant_id || observation.session_id !== session.session_id) {
      deny('cross_tenant_reference');
    }
    if (observation.slot !== slot.slot || observation.object_id !== slot.object_id
      || observation.storage_locator_sha256 !== slot.storage_locator_sha256) deny('object_mismatch');
    if (observation.completion_state !== 'complete') deny('object_incomplete');
    if (observation.byte_length > session.intent.max_object_bytes
      || !session.intent.allowed_media_types.includes(observation.media_type)) deny('limit_exceeded');
    if (observation.observed_at > request.now) deny('object_mismatch');
    const object = makeVerifiedObject({session, slot, observation, verifiedAt: request.now});
    const result = store.reserveObject({operation_key, payload_digest, verified_object: object});
    if (result.state !== 'COMMITTED') deny(result.state === 'UNKNOWN_EFFECT' ? 'unknown_effect' : 'session_failed');
    return publicResult({decision: 'verified', object: validateVerifiedObject(result.record), idempotent: false});
  }

  function dependencyClosure(session, objects, now) {
    const media = [];
    const rights = [];
    for (const object of objects) {
      let current;
      try {
        current = validateObservation(observeObject(freeze({tenant_id: session.tenant_id,
          session_id: session.session_id, slot: object.slot, object_id: object.object_id,
          storage_locator_sha256: object.storage_locator_sha256})));
      } catch { deny('object_incomplete'); }
      if (current.completion_state !== 'complete' || current.tenant_id !== object.tenant_id
        || current.session_id !== object.session_id || current.slot !== object.slot
        || current.object_id !== object.object_id || current.storage_provider_id !== object.storage_provider_id
        || current.storage_object_id !== object.storage_object_id
        || current.storage_version !== object.storage_version
        || current.storage_locator_sha256 !== object.storage_locator_sha256
        || current.byte_length !== object.byte_length || current.media_type !== object.media_type
        || current.content_sha256 !== object.content_sha256) deny('object_mismatch');
      let original;
      try { original = validateOriginal(resolveMediaOriginal(freeze({tenant_id: session.tenant_id,
        object_id: object.object_id, content_sha256: object.content_sha256,
        byte_length: object.byte_length, media_type: object.media_type})));
      } catch { deny('dependency_denied'); }
      if (original.tenant_id !== session.tenant_id) deny('cross_tenant_reference');
      if (original.object_id !== object.object_id || original.content_sha256 !== object.content_sha256
        || original.byte_length !== object.byte_length || original.media_type !== object.media_type) {
        deny('dependency_denied');
      }
      let eligibility;
      try { eligibility = validateRightsEligibility(resolveRightsEligibility(freeze({
        tenant_id: session.tenant_id, component_ref_sha256: original.original_ref_sha256,
        purpose: session.purpose, now})), {tenantId: session.tenant_id,
        componentRef: original.original_ref_sha256, purpose: session.purpose, now});
      } catch (error) {
        if (error instanceof IntakeDeniedError) throw error;
        deny('dependency_denied');
      }
      media.push(original);
      rights.push(eligibility);
    }
    return freeze({media, rights});
  }

  function validatedReturnedReceipt(record, session, request, actor) {
    const receipt = validateReceipt(record);
    if (receipt.tenant_id !== session.tenant_id || receipt.tenant_id !== request.tenant_id
      || receipt.session_id !== session.session_id || receipt.session_id !== request.session_id) {
      deny('dependency_denied');
    }
    if (receipt.principal_kind !== session.principal_kind || receipt.principal_kind !== actor.kind
      || receipt.principal_ref_sha256 !== session.principal_ref_sha256
      || receipt.principal_ref_sha256 !== actor.ref_sha256) deny('dependency_denied');
    if (receipt.purpose !== session.purpose || receipt.purpose !== request.purpose
      || receipt.session_version !== request.expected_session_version
      || receipt.intent_sha256 !== session.intent_sha256
      || receipt.authority_ref_sha256 !== session.authority_ref_sha256
      || receipt.authority_version !== session.authority_version) deny('dependency_denied');
    if (session.state === 'ACCEPTED' && session.version !== receipt.session_version + 1) {
      deny('dependency_denied');
    }
    if (session.state !== 'ACCEPTED' && session.version !== receipt.session_version) {
      deny('dependency_denied');
    }
    const objects = store.readObjects({session_id: session.session_id}).map(validateVerifiedObject);
    if (objects.length !== receipt.object_records.length) deny('dependency_denied');
    for (let index = 0; index < objects.length; index += 1) {
      const object = objects[index];
      const returned = receipt.object_records[index];
      for (const key of ['slot', 'object_id', 'storage_provider_id', 'storage_object_id',
        'storage_version', 'storage_locator_sha256', 'byte_length', 'media_type',
        'content_sha256', 'verification_ref_sha256']) {
        if (returned[key] !== object[key]) deny('dependency_denied');
      }
    }
    return receipt;
  }

  function acceptSession(raw) {
    const request = exactObject(raw, ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'expected_session_version', 'idempotency_key', 'now']);
    safeId(request.tenant_id, 'cross_tenant_reference');
    safeId(request.purpose, 'wrong_purpose');
    safeId(request.session_id, 'malformed_request');
    safeInteger(request.expected_session_version, 'version_mismatch');
    validateIdempotencyKey(request.idempotency_key);
    requireNow(request.now);
    const actor = validateActor(request.actor);
    authority({identityEvidence: request.identityEvidence, tenantId: request.tenant_id,
      actor, purpose: request.purpose, now: request.now});
    const session = validateSession(store.readSession({session_id: request.session_id}));
    checkSessionAccess(session, {tenantId: request.tenant_id, actor, purpose: request.purpose,
      expectedVersion: request.expected_session_version, now: request.now});
    const payload_digest = digest({tenant_id: request.tenant_id, session_id: request.session_id,
      principal_ref_sha256: actor.ref_sha256, purpose: request.purpose,
      expected_session_version: request.expected_session_version});
    const operation_key = `accept/${request.tenant_id}/${request.session_id}/${request.idempotency_key}`;
    const prior = store.lookupOperation({key: operation_key, payload_digest});
    if (prior?.state === 'COMMITTED') {
      return publicResult({decision: 'accepted',
        receipt: validatedReturnedReceipt(prior.record, session, request, actor), idempotent: true});
    }
    if (prior?.state === 'FAILED') deny('session_failed');
    const existing = store.reconcileReceipt({session_id: request.session_id});
    if (existing.state === 'COMMITTED') {
      return publicResult({decision: 'accepted',
        receipt: validatedReturnedReceipt(existing.record, session, request, actor), idempotent: true});
    }
    if (session.state !== 'PENDING') deny(session.state === 'UNKNOWN_EFFECT'
      || session.state === 'ACCEPTED' ? 'unknown_effect' : 'session_failed');
    const objects = store.readObjects({session_id: session.session_id}).map(validateVerifiedObject);
    if (objects.length !== session.intent.object_count
      || objects.some((object, index) => object.slot !== index + 1
        || object.session_version !== session.version)) deny('object_incomplete');
    const closure = dependencyClosure(session, objects, request.now);
    const receipt = buildReceipt({session, objects, mediaEvidence: closure.media,
      rightsEvidence: closure.rights, acceptedAt: request.now});
    let result;
    try {
      result = store.commitReceipt({operation_key, payload_digest, receipt});
    } catch {
      result = freeze({state: 'UNKNOWN_EFFECT', record: null});
    }
    if (result.state !== 'COMMITTED') {
      const reconciled = store.reconcileReceipt({session_id: session.session_id});
      if (reconciled.state !== 'COMMITTED'
        || canonical(validateReceipt(reconciled.record)) !== canonical(receipt)) deny('unknown_effect');
      result = reconciled;
    }
    const acceptedSession = validateSession({...session, state: 'ACCEPTED', version: session.version + 1});
    try { store.replaceSession({session: acceptedSession, expected_version: session.version}); }
    catch {
      const reconciled = store.reconcileReceipt({session_id: session.session_id});
      if (reconciled.state !== 'COMMITTED') deny('unknown_effect');
    }
    return publicResult({decision: 'accepted', receipt: validateReceipt(result.record), idempotent: false});
  }

  function recoverSession(raw) {
    const request = exactObject(raw, ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'now']);
    safeId(request.tenant_id, 'cross_tenant_reference');
    safeId(request.purpose, 'wrong_purpose');
    safeId(request.session_id, 'malformed_request');
    requireNow(request.now);
    const actor = validateActor(request.actor);
    authority({identityEvidence: request.identityEvidence, tenantId: request.tenant_id,
      actor, purpose: request.purpose, now: request.now});
    const session = validateSession(store.readSession({session_id: request.session_id}));
    if (session.tenant_id !== request.tenant_id) deny('cross_tenant_reference');
    if (session.principal_ref_sha256 !== actor.ref_sha256 || session.principal_kind !== actor.kind) {
      deny('principal_mismatch');
    }
    if (session.purpose !== request.purpose) deny('wrong_purpose');
    const objects = store.readObjects({session_id: session.session_id});
    const receipt = store.reconcileReceipt({session_id: session.session_id});
    return publicResult({decision: 'recovered', session_state: receipt.state === 'COMMITTED'
      ? 'COMMITTED' : session.state, session_version: session.version,
    verified_objects: objects.length, required_objects: session.intent.object_count,
    receipt_id: receipt.state === 'COMMITTED' ? validateReceipt(receipt.record).receipt_id : null});
  }

  // New work needs fresh dependency checks; historical receipt recovery above does not.
  function authorizeReceiptAccess(raw) {
    const request = exactObject(raw, ['identityEvidence', 'tenant_id', 'actor', 'purpose',
      'session_id', 'now']);
    requireNow(request.now);
    const actor = validateActor(request.actor);
    const grant = authority({identityEvidence: request.identityEvidence, tenantId: request.tenant_id,
      actor, purpose: request.purpose, now: request.now, action: 'intake:process'});
    const session = validateSession(store.readSession({session_id: request.session_id}));
    // Upload expiry does not revoke an already committed receipt.
    if (session.tenant_id !== request.tenant_id) deny('cross_tenant_reference');
    if (session.principal_kind !== actor.kind || session.principal_ref_sha256 !== actor.ref_sha256) {
      deny('principal_mismatch');
    }
    if (session.purpose !== request.purpose) deny('wrong_purpose');
    if (session.state !== 'ACCEPTED') deny('dependency_denied');
    if (grant.source_ref_sha256 !== session.authority_ref_sha256
      || grant.authority_version !== session.authority_version) deny('authority_denied');
    const result = store.reconcileReceipt({session_id: session.session_id});
    if (result.state !== 'COMMITTED') deny('unknown_effect');
    const receipt = validatedReturnedReceipt(result.record, session,
      {...request, expected_session_version: session.version - 1}, actor);
    return receipt;
  }

  // Read-only fresh assessment: changed but eligible rights require human reconciliation;
  // rejected/expired rights still throw dependency_denied, never become eligibility.
  function assessReceiptProcessing(raw) {
    const request = snapshot(raw);
    const receipt = authorizeReceiptAccess(request);
    const session = validateSession(store.readSession({session_id: request.session_id}));
    const objects = store.readObjects({session_id: session.session_id}).map(validateVerifiedObject);
    const closure = dependencyClosure(session, objects, request.now);
    if (closure.rights.some((rights, index) =>
      rights.ledger_revision !== receipt.object_records[index].rights_ledger_revision
      || rights.authority_ref_sha256 !== receipt.object_records[index].rights_authority_ref_sha256)) {
      return freeze({decision: 'rights_changed', receipt: null});
    }
    const current = buildReceipt({session: {...session, version: receipt.session_version}, objects,
      mediaEvidence: closure.media, rightsEvidence: closure.rights, acceptedAt: receipt.accepted_at});
    if (canonical(current) !== canonical(receipt)) deny('dependency_denied');
    return freeze({decision: 'eligible', receipt});
  }

  function authorizeReceiptProcessing(raw) {
    const assessed = assessReceiptProcessing(raw);
    if (assessed.decision !== 'eligible') deny('dependency_denied');
    return assessed.receipt;
  }

  return freeze({issueSession, verifyObject, acceptSession, recoverSession, authorizeReceiptAccess,
    assessReceiptProcessing, authorizeReceiptProcessing});
}

