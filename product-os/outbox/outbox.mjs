import {
  boundedText, canonical, deny, digest, exact, freeze, safeHash, safeId, safeInteger, snapshot
} from './schema.mjs';
import {validateLogicalEvent} from './event.mjs';

const copy = value => snapshot(value, 'component_failure');
const input = (value, keys) => exact(copy(value), keys, 'component_failure');
export const STORE_INPUT_KEYS = Object.freeze({
  appendEvent: Object.freeze(['event']),
  reconcileEvent: Object.freeze(['event']),
  readEvent: Object.freeze(['tenant_id', 'event_id']),
  claimEvent: Object.freeze(['tenant_id', 'event_id', 'owner_ref_sha256', 'claim_id',
    'claimed_at']),
  markClaimUnknownEffect: Object.freeze(['tenant_id', 'event_id', 'owner_ref_sha256',
    'claim_id', 'evidence_ref_sha256', 'observed_at']),
  reconcileClaim: Object.freeze(['tenant_id', 'event_id', 'resolution',
    'evidence_ref_sha256', 'reconciled_at']),
  deadLetterEvent: Object.freeze(['tenant_id', 'event_id', 'owner_ref_sha256',
    'reason_code', 'evidence_ref_sha256', 'dead_lettered_at']),
  snapshotEvent: Object.freeze(['tenant_id', 'event_id'])
});
const operationIdentity = event => digest({
  schema_version: 'product.outbox/operation-identity/v1',
  tenant_id: event.tenant_id,
  idempotency_key: event.idempotency_key
});
const replayDigest = event => digest({
  schema_version: 'product.outbox/replay-identity/v1',
  event_id: event.event_id,
  tenant_id: event.tenant_id,
  idempotency_key: event.idempotency_key
});

export function createMemoryOutboxStore() {
  const events = new Map();
  const operations = new Map();
  const correlations = new Map();
  const claims = new Map();
  const deadLetters = new Map();
  const counters = {
    event_writes: 0, operation_writes: 0, claim_writes: 0, terminal_writes: 0,
    job_requests: 0, provider_calls: 0, database_calls: 0, network_calls: 0
  };

  function visibleEvent(tenantId, eventId) {
    const event = events.get(eventId);
    if (!event || event.tenant_id !== tenantId) deny('cross_tenant_reference');
    return event;
  }

  function appendEvent(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.appendEvent);
    const event = validateLogicalEvent(accepted.event);
    const operationKey = operationIdentity(event);
    const eventReplayDigest = replayDigest(event);
    const prior = operations.get(operationKey);
    if (prior) {
      if (prior.replay_digest !== eventReplayDigest) deny('replay_conflict');
      return freeze({state: 'COMMITTED', event: copy(events.get(prior.event_id)), idempotent: true});
    }
    const correlationKey = `${event.tenant_id}/${event.correlation_id}`;
    const correlationEvent = correlations.get(correlationKey);
    if (correlationEvent && correlationEvent !== event.event_id) deny('correlation_conflict');
    const existing = events.get(event.event_id);
    if (existing && canonical(existing) !== canonical(event)) deny('replay_conflict');
    if (!existing) {
      events.set(event.event_id, copy(event));
      counters.event_writes += 1;
    }
    operations.set(operationKey, {
      replay_digest: eventReplayDigest, event_id: event.event_id
    });
    correlations.set(correlationKey, event.event_id);
    counters.operation_writes += 1;
    return freeze({state: 'COMMITTED', event: copy(event), idempotent: false});
  }

  function reconcileEvent(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.reconcileEvent);
    const event = validateLogicalEvent(accepted.event);
    const operationKey = operationIdentity(event);
    const eventReplayDigest = replayDigest(event);
    const prior = operations.get(operationKey);
    if (!prior) return freeze({state: 'PENDING', event: null});
    if (prior.replay_digest !== eventReplayDigest) deny('replay_conflict');
    return freeze({state: 'COMMITTED', event: copy(events.get(prior.event_id))});
  }

  function readEvent(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.readEvent);
    safeId(accepted.tenant_id, 'cross_tenant_reference');
    safeHash(accepted.event_id, 'cross_tenant_reference');
    const event = events.get(accepted.event_id);
    return event?.tenant_id === accepted.tenant_id ? freeze(copy(event)) : null;
  }

  function claimEvent(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.claimEvent);
    safeId(accepted.tenant_id, 'cross_tenant_reference');
    safeHash(accepted.event_id, 'cross_tenant_reference');
    safeHash(accepted.owner_ref_sha256, 'claim_conflict');
    safeId(accepted.claim_id, 'claim_conflict');
    safeInteger(accepted.claimed_at, 'claim_conflict');
    const event = visibleEvent(accepted.tenant_id, accepted.event_id);
    if (deadLetters.has(event.event_id)) return freeze({decision: 'terminal_state'});
    const prior = claims.get(event.event_id);
    if (prior?.state === 'UNKNOWN_EFFECT') return freeze({decision: 'unknown_effect'});
    if (prior) {
      if (prior.owner_ref_sha256 === accepted.owner_ref_sha256
        && prior.claim_id === accepted.claim_id) {
        return freeze({decision: 'claim_replay', claim: copy(prior)});
      }
      return freeze({decision: 'claim_conflict'});
    }
    const claim = freeze({state: 'CLAIMED', event_id: event.event_id,
      owner_ref_sha256: accepted.owner_ref_sha256, claim_id: accepted.claim_id,
      claimed_at: accepted.claimed_at});
    claims.set(event.event_id, copy(claim));
    counters.claim_writes += 1;
    return freeze({decision: 'claimed', claim: copy(claim)});
  }

  function markClaimUnknownEffect(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.markClaimUnknownEffect);
    safeId(accepted.tenant_id, 'cross_tenant_reference');
    safeHash(accepted.event_id, 'cross_tenant_reference');
    safeHash(accepted.owner_ref_sha256, 'claim_conflict');
    safeId(accepted.claim_id, 'claim_conflict');
    safeHash(accepted.evidence_ref_sha256, 'unknown_effect');
    safeInteger(accepted.observed_at, 'unknown_effect');
    visibleEvent(accepted.tenant_id, accepted.event_id);
    const prior = claims.get(accepted.event_id);
    if (!prior || prior.owner_ref_sha256 !== accepted.owner_ref_sha256
      || prior.claim_id !== accepted.claim_id) deny('claim_conflict');
    if (prior.state === 'UNKNOWN_EFFECT') return freeze(copy(prior));
    if (prior.state !== 'CLAIMED') deny('terminal_state');
    const changed = freeze({...prior, state: 'UNKNOWN_EFFECT',
      unknown_effect_evidence_ref_sha256: accepted.evidence_ref_sha256,
      unknown_effect_observed_at: accepted.observed_at});
    claims.set(accepted.event_id, copy(changed));
    counters.terminal_writes += 1;
    return freeze(copy(changed));
  }

  function reconcileClaim(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.reconcileClaim);
    safeId(accepted.tenant_id, 'cross_tenant_reference');
    safeHash(accepted.event_id, 'cross_tenant_reference');
    safeHash(accepted.evidence_ref_sha256, 'unknown_effect');
    safeInteger(accepted.reconciled_at, 'unknown_effect');
    if (!['CLAIMED', 'RELEASED'].includes(accepted.resolution)) deny('unknown_effect');
    visibleEvent(accepted.tenant_id, accepted.event_id);
    const prior = claims.get(accepted.event_id);
    if (!prior || prior.state !== 'UNKNOWN_EFFECT') deny('unknown_effect');
    if (accepted.resolution === 'RELEASED') {
      claims.delete(accepted.event_id);
      return freeze({decision: 'released'});
    }
    const changed = freeze({state: 'CLAIMED', event_id: prior.event_id,
      owner_ref_sha256: prior.owner_ref_sha256, claim_id: prior.claim_id,
      claimed_at: prior.claimed_at,
      reconciliation_evidence_ref_sha256: accepted.evidence_ref_sha256,
      reconciled_at: accepted.reconciled_at});
    claims.set(accepted.event_id, copy(changed));
    return freeze({decision: 'reconciled_claimed', claim: copy(changed)});
  }

  function deadLetterEvent(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.deadLetterEvent);
    safeId(accepted.tenant_id, 'cross_tenant_reference');
    safeHash(accepted.event_id, 'cross_tenant_reference');
    safeHash(accepted.owner_ref_sha256, 'claim_conflict');
    boundedText(accepted.reason_code, 'terminal_state', 64);
    if (!/^[a-z][a-z0-9_]{2,63}$/u.test(accepted.reason_code)) deny('terminal_state');
    safeHash(accepted.evidence_ref_sha256, 'terminal_state');
    safeInteger(accepted.dead_lettered_at, 'terminal_state');
    const event = visibleEvent(accepted.tenant_id, accepted.event_id);
    const priorTerminal = deadLetters.get(event.event_id);
    const proposed = freeze({state: 'DEAD_LETTERED', event_id: event.event_id,
      owner_ref_sha256: accepted.owner_ref_sha256, reason_code: accepted.reason_code,
      evidence_ref_sha256: accepted.evidence_ref_sha256,
      dead_lettered_at: accepted.dead_lettered_at});
    if (priorTerminal) {
      if (canonical(priorTerminal) !== canonical(proposed)) deny('terminal_state');
      return freeze({decision: 'dead_letter_replay', dead_letter: copy(priorTerminal)});
    }
    const claim = claims.get(event.event_id);
    if (!claim || claim.state !== 'CLAIMED'
      || claim.owner_ref_sha256 !== accepted.owner_ref_sha256) deny('claim_conflict');
    deadLetters.set(event.event_id, copy(proposed));
    claims.set(event.event_id, {...claim, state: 'DEAD_LETTERED'});
    counters.terminal_writes += 1;
    return freeze({decision: 'dead_lettered', dead_letter: copy(proposed)});
  }

  function snapshotEvent(raw) {
    const accepted = input(raw, STORE_INPUT_KEYS.snapshotEvent);
    safeId(accepted.tenant_id, 'cross_tenant_reference');
    safeHash(accepted.event_id, 'cross_tenant_reference');
    const event = visibleEvent(accepted.tenant_id, accepted.event_id);
    return freeze({event: copy(event), claim: claims.has(event.event_id)
      ? copy(claims.get(event.event_id)) : null, dead_letter: deadLetters.has(event.event_id)
      ? copy(deadLetters.get(event.event_id)) : null});
  }

  function effectCounters() { return freeze({...counters}); }

  return freeze({appendEvent, reconcileEvent, readEvent, claimEvent,
    markClaimUnknownEffect, reconcileClaim, deadLetterEvent, snapshotEvent, effectCounters});
}
