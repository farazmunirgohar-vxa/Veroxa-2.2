import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {createSqliteIntakeStore} from '../intake/sqlite-store.mjs';
import {createLocalOriginalStore} from '../media/local-original-store.mjs';
import {createIntakeService, AUTHORITY_SCHEMA, INTENT_SCHEMA, RIGHTS_ELIGIBILITY_SCHEMA, sha256} from '../intake/index.mjs';
import {createIntakeOutboxReconciler} from '../outbox/intake-reconciler.mjs';
import {AUTHORITY_SCHEMA as OUTBOX_AUTHORITY, exact} from '../outbox/schema.mjs';
import {createLocalVerificationWorker} from './local-verification.mjs';
import {createTechnicalDecisionService, TEAM_AUTHORITY_SCHEMA} from './technical-decisions.mjs';

export const DEMO_BANNER = 'TRUSTED SYNTHETIC FIXTURE MODE: no real login, Team identity, legal rights clearance, content approval or publishing.';
export const DEMO_BYTES = Buffer.from('89504e470d0a1a0a00010203040506070809', 'hex');
const TENANT = 'synthetic.restaurant';
const OWNER = Object.freeze({kind: 'human', ref_sha256: sha256('synthetic-owner')});
const TEAM = sha256('synthetic-team-reviewer');
const OWNER_EVIDENCE = 'synthetic-owner-fixture';
const TEAM_EVIDENCE = 'synthetic-team-fixture';
const SOURCE = sha256('synthetic-intake-authority');
const intent = Object.freeze({schema_version: INTENT_SCHEMA, purpose: 'media.upload', object_count: 1,
  max_object_bytes: 200000, allowed_media_types: ['image/png'], session_ttl_seconds: 600, version: 1});

// Test/manual harness only. The controls are deliberate trusted failure injection,
// never request fields. Fixtures are fixed here; input cannot choose tenant or role.
export function createSyntheticReviewDemo({directory, checkpoint = () => {}}) {
  mkdirSync(directory, {recursive: true});
  const filename = path.join(directory, 'intake.sqlite'), originalRoot = path.join(directory, 'originals');
  const controls = {now: 2000000000, owner: 'allow', team: 'allow', rights: 'allow'};
  const handles = [];
  try {
    const store = createSqliteIntakeStore({filename}); handles.push(store);
    const media = createLocalOriginalStore({root: originalRoot, intakeStore: store, maxObjectBytes: 200000}); handles.push(media);
    function owner(input) {
      if (input.identityEvidence !== OWNER_EVIDENCE || input.tenant_id !== TENANT
        || input.actor.kind !== OWNER.kind || input.actor.ref_sha256 !== OWNER.ref_sha256
        || input.purpose !== 'media.upload' || !['storage:write', 'intake:process'].includes(input.action)
        || controls.owner === 'deny') throw Error('synthetic owner authority denied');
      return {schema_version: AUTHORITY_SCHEMA, decision: 'allow', tenant_id: TENANT,
        principal_kind: OWNER.kind, principal_ref_sha256: OWNER.ref_sha256, purpose: 'media.upload',
        authority_version: controls.owner === 'changed' ? 2 : 1, source_ref_sha256: SOURCE,
        evaluated_at: controls.now, expires_at: controls.owner === 'expired' ? controls.now : controls.now + 100};
    }
    const intake = createIntakeService({store, observeObject: media.observeObject,
      resolveMediaOriginal: media.resolveMediaOriginal, deriveAuthority: owner,
      idFactory: {next(kind) {return `${kind}.${randomUUID()}`;}},
      resolveRightsEligibility(input) {
        if (input.tenant_id !== TENANT || input.purpose !== 'media.upload') throw Error('synthetic rights denied');
        return {schema_version: RIGHTS_ELIGIBILITY_SCHEMA, contract: 'ARCH-RIGHTS',
          decision: controls.rights === 'deny' ? 'denied' : 'eligible', tenant_id: TENANT,
          component_ref_sha256: input.component_ref_sha256, purpose: 'media.upload',
          ledger_revision: controls.rights === 'changed' ? 2 : 1,
          authority_ref_sha256: sha256('synthetic-rights'), evaluated_at: controls.now,
          expires_at: controls.rights === 'expired' ? controls.now : controls.now + 100};
      }});
    const reconciler = createIntakeOutboxReconciler({intakeService: intake, store,
      deriveAuthority(input) {
        if (input.identity_evidence !== OWNER_EVIDENCE || input.tenant_id !== TENANT
          || controls.owner !== 'allow') throw Error('synthetic outbox authority denied');
        return {schema_version: OUTBOX_AUTHORITY, decision: 'allow', tenant_id: TENANT,
          principal_kind: OWNER.kind, principal_ref_sha256: OWNER.ref_sha256, action: input.action,
          authority_version: 1, source_ref_sha256: SOURCE, evaluated_at: controls.now, expires_at: controls.now + 100};
      }});
    const worker = createLocalVerificationWorker({filename, originalRoot, intakeStore: store,
      intakeService: intake, maxObjectBytes: 200000}); handles.push(worker);
    const processing = binding => ({identityEvidence: OWNER_EVIDENCE, tenant_id: TENANT, actor: OWNER,
      purpose: 'media.upload', session_id: binding.session_id, event_id: binding.event_id, now: controls.now});
    const decisions = createTechnicalDecisionService({filename, originalRoot, intakeStore: store,
      intakeService: intake, maxObjectBytes: 200000, checkpoint, clock: () => controls.now,
      resolveProcessingRequest: ({binding}) => processing(binding),
      resolveTeamAuthority(input) {
        if (input.teamEvidence !== TEAM_EVIDENCE || input.tenant_id !== TENANT || controls.team === 'deny'
          || !['technical-review:read', 'technical-review:approve', 'technical-review:reject'].includes(input.action)
          || (controls.team === 'read-only' && input.action !== 'technical-review:read')) throw Error('synthetic Team denied');
        return {schema_version: TEAM_AUTHORITY_SCHEMA, decision: 'allow', tenant_id: TENANT,
          principal_kind: 'human', principal_ref_sha256: TEAM, role: 'technical_reviewer', action: input.action,
          authority_version: 1, source_ref_sha256: sha256('synthetic-team-authority'), evaluated_at: controls.now,
          expires_at: controls.team === 'expired' ? controls.now : controls.now + 100};
      }}); handles.push(decisions);
    function upload(input) {
      exact(input, ['operation_id', 'bytes']);
      const session = intake.issueSession({identityEvidence: OWNER_EVIDENCE, tenant_id: TENANT,
        actor: OWNER, intent, idempotency_key: input.operation_id, now: controls.now}).session;
      media.putOriginal({binding: {tenant_id: TENANT, session_id: session.session_id, ...session.slots[0]},
        bytes: input.bytes, media_type: 'image/png', now: controls.now});
      const request = {identityEvidence: OWNER_EVIDENCE, tenant_id: TENANT, actor: OWNER, purpose: 'media.upload',
        session_id: session.session_id, now: controls.now, expected_session_version: 1, idempotency_key: input.operation_id};
      intake.verifyObject({...request, slot: 1});
      const receipt = intake.acceptSession(request).receipt;
      const {expected_session_version, idempotency_key, ...access} = request;
      const event = reconciler.reconcile(access).event;
      const work = processing({session_id: session.session_id, event_id: event.event_id});
      worker.enqueue(work); const verified = worker.step(work);
      if (verified.job.state !== 'VERIFIED') throw Error('synthetic verification failed');
      const binding = {tenant_id: TENANT, session_id: session.session_id, receipt_id: receipt.receipt_id,
        event_id: event.event_id, job_id: verified.job.job_id,
        verification_result_id: verified.result.result_id, review_id: verified.review.review_id};
      return {binding, verification_attempt: verified.job.attempts, receipt, event,
        original_path: path.join(originalRoot, sha256(TENANT), `${sha256(session.slots[0].object_id)}.original`)};
    }
    return Object.freeze({banner: DEMO_BANNER, upload,
      read(binding) {return decisions.read({teamEvidence: TEAM_EVIDENCE, binding});},
      decide(request) {return decisions.decide({...request, teamEvidence: TEAM_EVIDENCE});},
      // Direct handles only for in-process regression testing; never expose over HTTP.
      testOnly: {controls, decisions, worker, processing, filename, store, media, intake},
      close() {for (const handle of [...handles].reverse()) handle.close();}});
  } catch (error) {for (const handle of [...handles].reverse()) {try {handle.close();} catch {}} throw error;}
}
