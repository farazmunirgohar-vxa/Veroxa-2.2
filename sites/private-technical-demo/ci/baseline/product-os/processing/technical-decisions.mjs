import {DatabaseSync} from 'node:sqlite';
import {createLocalVerificationWorker} from './local-verification.mjs';
import {canonical, digest, freeze, snapshot, safeHash, safeId, safeInteger} from '../intake/schema.mjs';
import {exact} from '../outbox/schema.mjs';

export const TEAM_AUTHORITY_SCHEMA = 'product.team/technical-review-authority/v1';
export class TechnicalDecisionError extends Error {
  constructor(code) { super(code); this.name = 'TechnicalDecisionError'; this.code = code; }
}
const fail = code => { throw new TechnicalDecisionError(code); };
const bindingKeys = ['tenant_id', 'session_id', 'receipt_id', 'event_id', 'job_id',
  'verification_result_id', 'review_id'];

// Trusted synchronous server composition, NOT a login or public authorization API.
// Both resolvers must be server-owned. Team evidence is opaque and never persisted.
export function createTechnicalDecisionService({filename, originalRoot, intakeStore, intakeService,
  resolveTeamAuthority, resolveProcessingRequest, clock, maxObjectBytes = 10485760,
  checkpoint = () => {}}) {
  if (typeof resolveTeamAuthority !== 'function' || typeof resolveProcessingRequest !== 'function'
    || typeof clock !== 'function' || typeof checkpoint !== 'function') fail('component_failure');
  let db, verifier, closed = false, active = false;
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const decode = row => row ? freeze(JSON.parse(row.record)) : null;
  function transaction(fn) {
    if (closed || active) fail('component_failure');
    active = true;
    try {
      db.exec('BEGIN IMMEDIATE');
      try { const result = fn(); db.exec('COMMIT'); return result; }
      catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
    } catch (error) {
      if (db.isTransaction) {closed = true; try {db.close();} catch {}}
      if (error instanceof TechnicalDecisionError) throw error;
      fail('component_failure');
    } finally {active = false;}
  }
  try {
    verifier = createLocalVerificationWorker({filename, originalRoot, intakeStore, intakeService, maxObjectBytes});
    db = new DatabaseSync(filename, {enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false, allowExtension: false, timeout: 100});
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
    transaction(() => db.exec(`
      CREATE TABLE IF NOT EXISTS local_technical_decisions (
        decision_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, review_id TEXT NOT NULL,
        job_id TEXT NOT NULL REFERENCES local_technical_review_items(job_id),
        version INTEGER NOT NULL CHECK(version > 0), record TEXT NOT NULL CHECK(json_valid(record)),
        UNIQUE(tenant_id, review_id, version)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS local_technical_decision_operations (
        tenant_id TEXT NOT NULL, reviewer_ref_sha256 TEXT NOT NULL, operation_id TEXT NOT NULL,
        payload_digest TEXT NOT NULL, decision_id TEXT NOT NULL REFERENCES local_technical_decisions(decision_id),
        PRIMARY KEY(tenant_id, reviewer_ref_sha256, operation_id)
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS technical_decisions_no_update BEFORE UPDATE ON local_technical_decisions
        BEGIN SELECT RAISE(ABORT, 'immutable technical decision'); END;
      CREATE TRIGGER IF NOT EXISTS technical_decisions_no_delete BEFORE DELETE ON local_technical_decisions
        BEGIN SELECT RAISE(ABORT, 'immutable technical decision'); END;
      CREATE TRIGGER IF NOT EXISTS technical_operations_no_update BEFORE UPDATE ON local_technical_decision_operations
        BEGIN SELECT RAISE(ABORT, 'immutable technical operation'); END;
      CREATE TRIGGER IF NOT EXISTS technical_operations_no_delete BEFORE DELETE ON local_technical_decision_operations
        BEGIN SELECT RAISE(ABORT, 'immutable technical operation'); END;
    `));
  } catch {try {db?.close();} catch {} try {verifier?.close();} catch {} fail('component_failure');}

  function request(raw, mutation) {
    let value;
    try {
      value = exact(snapshot(raw), mutation ? ['teamEvidence', 'binding', 'expected_verification_attempt',
        'expected_decision_version', 'operation_id', 'decision', 'reason'] : ['teamEvidence', 'binding']);
      exact(value.binding, bindingKeys);
      for (const key of ['tenant_id', 'session_id']) safeId(value.binding[key], 'malformed_request');
      for (const key of bindingKeys.filter(key => !['tenant_id', 'session_id'].includes(key))) {
        safeHash(value.binding[key], 'malformed_request');
      }
      if (mutation) {
        safeInteger(value.expected_verification_attempt, 'malformed_request');
        if (!Number.isSafeInteger(value.expected_decision_version) || value.expected_decision_version < 0
          || value.expected_decision_version >= Number.MAX_SAFE_INTEGER) fail('malformed_request');
        if (typeof value.operation_id !== 'string' || !/^[a-z0-9][a-z0-9._:-]{7,127}$/u.test(value.operation_id)
          || !['APPROVE_TECHNICAL', 'REJECT_TECHNICAL'].includes(value.decision)) fail('malformed_request');
        if (typeof value.reason !== 'string' || value.reason.length > 128
          || /[\u0000-\u001f\u007f]/u.test(value.reason)
          || (value.decision === 'REJECT_TECHNICAL' && !value.reason.trim())) fail('reason_required');
      }
    } catch (error) {if (error instanceof TechnicalDecisionError) throw error; fail('malformed_request');}
    return value;
  }
  function team(value, action, now) {
    try {
      const grant = exact(snapshot(resolveTeamAuthority(freeze({teamEvidence: value.teamEvidence,
        tenant_id: value.binding.tenant_id, action, now}))), ['schema_version', 'decision', 'tenant_id',
        'principal_kind', 'principal_ref_sha256', 'role', 'action', 'authority_version',
        'source_ref_sha256', 'evaluated_at', 'expires_at']);
      if (grant.schema_version !== TEAM_AUTHORITY_SCHEMA || grant.decision !== 'allow'
        || grant.tenant_id !== value.binding.tenant_id || grant.principal_kind !== 'human'
        || grant.role !== 'technical_reviewer' || grant.action !== action
        || grant.evaluated_at > now || grant.expires_at <= now) fail('team_authority_denied');
      safeHash(grant.principal_ref_sha256); safeHash(grant.source_ref_sha256);
      safeInteger(grant.authority_version); safeInteger(grant.evaluated_at); safeInteger(grant.expires_at);
      return freeze(grant);
    } catch {fail('team_authority_denied');}
  }
  function current(value, now) {
    let observation;
    try {
      const ownerRequest = snapshot(resolveProcessingRequest(freeze({binding: value.binding, now})));
      if (ownerRequest.tenant_id !== value.binding.tenant_id || ownerRequest.session_id !== value.binding.session_id
        || ownerRequest.event_id !== value.binding.event_id || ownerRequest.now !== now) fail('binding_mismatch');
      observation = verifier.readCurrentReview(ownerRequest);
    } catch {fail('review_unavailable');}
    const {job, historical_result: result, historical_review: review} = observation;
    const actual = {tenant_id: job.tenant_id, session_id: value.binding.session_id,
      receipt_id: job.receipt_id, event_id: job.event_id, job_id: job.job_id,
      verification_result_id: result.result_id, review_id: review.review_id};
    if (canonical(actual) !== canonical(value.binding)) fail('binding_mismatch');
    // Bind to this database too, not just the independently opened verifier.
    if (canonical(decode(get('SELECT record FROM local_technical_review_items WHERE job_id = ?', job.job_id)))
      !== canonical(review)) fail('binding_mismatch');
    return observation;
  }
  function history(binding) {
    return db.prepare('SELECT record FROM local_technical_decisions WHERE tenant_id = ? AND review_id = ? ORDER BY version')
      .all(binding.tenant_id, binding.review_id).map(decode);
  }
  function view(observation, decisions) {
    const latest = decisions.at(-1) ?? null;
    // An approval applies only to the exact checked verification attempt, never to
    // a later failed/recovered attempt or a currently ineligible original.
    const validApproval = latest?.decision === 'APPROVE_TECHNICAL'
      && latest.verification_attempt === observation.job.attempts
      && observation.eligibility.state === 'VERIFIED';
    return freeze({current_eligibility: observation.eligibility,
      verification_attempt: observation.job.attempts, decision_version: latest?.version ?? 0,
      latest_decision: latest,
      technical_status: latest?.decision === 'REJECT_TECHNICAL' ? 'TECHNICALLY_REJECTED'
        : validApproval ? 'TECHNICALLY_APPROVED' : observation.eligibility.state !== 'VERIFIED'
          ? 'TECHNICAL_REVIEW_BLOCKED' : 'AWAITING_TECHNICAL_DECISION',
      marketing_content: 'NOT_CREATED', content_review: 'NOT_PERFORMED', publication_approval: 'NOT_GRANTED'});
  }
  function now() {let value; try {value = clock(); safeInteger(value);} catch {fail('component_failure');} return value;}
  function read(raw) {
    const value = request(raw, false);
    return transaction(() => {
      const at = now(); team(value, 'technical-review:read', at);
      const observation = current(value, at), decisions = history(value.binding);
      return freeze({binding: value.binding, ...view(observation, decisions), history: decisions});
    });
  }
  function decide(raw) {
    const value = request(raw, true);
    const response = transaction(() => {
      const at = now();
      const grant = team(value, value.decision === 'APPROVE_TECHNICAL'
        ? 'technical-review:approve' : 'technical-review:reject', at);
      const observation = current(value, at);
      const payload = {binding: value.binding, reviewer_ref_sha256: grant.principal_ref_sha256,
        expected_verification_attempt: value.expected_verification_attempt,
        expected_decision_version: value.expected_decision_version,
        decision: value.decision, reason: value.reason};
      const payloadHash = digest(payload);
      const prior = get(`SELECT payload_digest, decision_id FROM local_technical_decision_operations
        WHERE tenant_id = ? AND reviewer_ref_sha256 = ? AND operation_id = ?`,
      value.binding.tenant_id, grant.principal_ref_sha256, value.operation_id);
      if (prior && prior.payload_digest !== payloadHash) fail('replay_conflict');
      const decisions = history(value.binding);
      if (prior) {
        // Reconcile the original operation, but never present an old approval as
        // current clearance after revocation, corruption or a newer decision.
        const decision = decisions.find(item => item.decision_id === prior.decision_id);
        if (!decision) fail('component_failure');
        return freeze({operation_decision: decision, idempotent: true, ...view(observation, decisions)});
      }
      if (observation.job.attempts !== value.expected_verification_attempt) fail('stale_verification');
      if ((decisions.at(-1)?.version ?? 0) !== value.expected_decision_version) fail('stale_decision');
      if (value.decision === 'APPROVE_TECHNICAL' && observation.eligibility.state !== 'VERIFIED') {
        fail('current_verification_required');
      }
      const basis = {schema_version: 'product.team/technical-decision/v1', ...value.binding,
        verification_attempt: value.expected_verification_attempt, version: value.expected_decision_version + 1,
        supersedes_decision_id: decisions.at(-1)?.decision_id ?? null,
        operation_id: value.operation_id, reviewer_ref_sha256: grant.principal_ref_sha256,
        team_authority_version: grant.authority_version, team_authority_ref_sha256: grant.source_ref_sha256,
        decision: value.decision, reason: value.reason, decided_at: at,
        eligibility_at_decision: observation.eligibility,
        content_review: 'NOT_PERFORMED', marketing_content: 'NOT_CREATED', publication_approval: 'NOT_GRANTED'};
      const decision = freeze({...basis, decision_id: digest(basis)});
      checkpoint('before_decision');
      run('INSERT INTO local_technical_decisions VALUES (?, ?, ?, ?, ?, ?)', decision.decision_id,
        decision.tenant_id, decision.review_id, decision.job_id, decision.version, canonical(decision));
      checkpoint('after_decision');
      run('INSERT INTO local_technical_decision_operations VALUES (?, ?, ?, ?, ?)', decision.tenant_id,
        grant.principal_ref_sha256, value.operation_id, payloadHash, decision.decision_id);
      return freeze({operation_decision: decision, idempotent: false, ...view(observation, [...decisions, decision])});
    });
    try {checkpoint('after_commit');} catch {fail('unknown_effect');}
    return response;
  }
  return Object.freeze({read, decide, close() {
    if (active) fail('component_failure');
    if (!closed) {verifier.close(); db.close(); closed = true;}
  }});
}
