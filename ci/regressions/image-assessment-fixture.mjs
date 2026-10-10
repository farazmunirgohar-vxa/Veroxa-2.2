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
  max_object_bytes: 4000000, allowed_media_types: ['image/jpeg', 'image/png'], session_ttl_seconds: 600, version: 1};
export function fixture(t, {checkpoint, commitMode, bytes = PNG, mediaType = "image/png", directory, objectCount = 1} = {}) {
  const dir = directory ?? mkdtempSync(path.join(tmpdir(), 'veroxa-images-'));
  const root = path.join(dir, 'originals');
  const filename = path.join(dir, 'intake.sqlite');
  const handles = []; let ids = 0;
  const state = {authority: 'allow', rights: 'allow', actions: []};
  t.after(() => {for (const handle of handles) {try {handle.close();} catch {}}
    rmSync(dir, {recursive: true, force: true});});
  function open(options = {}) {
    const db = createSqliteIntakeStore({filename}); handles.push(db);
    const media = createLocalOriginalStore({root, intakeStore: db, maxObjectBytes: 4000000,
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
      intent: {...intent, object_count: objectCount}, idempotency_key: key, now: NOW}).session;
  }
  function request(session, key = 'accept-key-0001') {return {identityEvidence: 'synthetic-login',
    tenant_id: session.tenant_id, actor: ACTOR, purpose: session.purpose, session_id: session.session_id,
    expected_session_version: 1, idempotency_key: key, now: NOW + 2};}
  const binding = session => ({tenant_id: session.tenant_id, session_id: session.session_id, ...session.slots[0]});
  const put = (h, session, input = bytes) => h.media.putOriginal({binding: binding(session), bytes: input, media_type: mediaType, now: NOW + 1});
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
    originalRoot: root, intakeStore: h.db, intakeService: h.service, maxObjectBytes: 4000000, checkpoint});
    handles.push(handle); return handle;}
  function inspect() {const raw = new DatabaseSync(filename); handles.push(raw); return raw;}
  function prepare() {const h = open(); const session = issue(h);
    for(const slot of session.slots) {
      h.media.putOriginal({binding: {tenant_id:session.tenant_id,session_id:session.session_id,...slot}, bytes, media_type:mediaType, now:NOW+1});
      h.service.verifyObject({...request(session, `verify-key-000${slot.slot}`),slot:slot.slot});
    }
    const receipt = accept(h, session).receipt; const emitted = event(h, session);
    return {h, session, receipt, emitted, request: processing(session, emitted)};}
  return {open, issue, request, binding, put, verify, accept, file, root, filename, state,
    processing, event, worker, inspect, prepare};
}
