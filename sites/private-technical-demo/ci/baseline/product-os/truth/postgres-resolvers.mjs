import {snapshot, exact, freeze, safeId, safeHash, safeInteger} from '../tenant/schema.mjs';
import {evidenceDigest, validateLedger, validateEvidence, TruthDeniedError} from './schema.mjs';

const fail = code => { throw new TruthDeniedError(code); };
const trustedRecord = value => {
  try { return validateEvidence(value); } catch { fail('unavailable'); }
};
const number = value => {
  if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value) && String(Number(value)) === value) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 1) fail('unavailable');
  return value;
};

export const LEDGER_QUERY = 'select * from veroxa_truth.resolve_ledger($1::text,$2::text,$3::text,$4::bigint,$5::bigint,$6::text,$7::text)';
export const APPEND_QUERY = 'select * from veroxa_truth.confirm_owner($1::text,$2::text,$3::text,$4::bigint,$5::bigint,$6::bigint,$7::text,$8::text,$9::text,$10::text,$11::text,$12::text,$13::bigint,$14::bigint)';

export function createPostgresTruthResolvers({query}) {
  if (typeof query !== 'function') fail('unavailable');
  return Object.freeze({
    async resolveEvidenceLedger(scope, target) {
      const s = snapshot(scope, 'scope_denied');
      const t = snapshot(target, 'scope_denied');
      safeId(t.object_id, 'scope_denied');
      if (s.decision !== 'allow' || s.target?.family !== 'data' || s.target?.action !== t.action
        || s.target.object_ref_sha256 !== t.object_ref_sha256 || s.tenant_id !== t.tenant_id) fail('scope_denied');
      const result = await query(Object.freeze({name:'g2_003_ledger_v1', text:LEDGER_QUERY,
        values:Object.freeze([s.tenant_id, t.object_id, s.target.object_ref_sha256,
          s.context_version, s.ownership_version, s.principal_ref_sha256,
          s.identity_evidence_digest])}));
      if (!result || !Array.isArray(result.rows) || result.rows.length !== 1) fail('unavailable');
      const row = snapshot(result.rows[0], 'unavailable');
      exact(row, ['tenant_id','object_ref_sha256','revision','events'], 'unavailable');
      if (row.tenant_id !== s.tenant_id || row.object_ref_sha256 !== s.target.object_ref_sha256
        || !Array.isArray(row.events) || row.events.length > 256) fail('unavailable');
      const revision = number(row.revision);
      const latest = new Map();
      const confirmations = [];
      let lastRevision = 0;
      for (const raw of row.events) {
        const event = snapshot(raw, 'unavailable');
        exact(event, ['revision','evidence_id','kind','record','source_evidence_id','source_digest',
          'principal_ref_sha256','identity_evidence_digest','context_version','confirmed_at',
          'claim_valid_from','claim_valid_to'], 'unavailable');
        const eventRevision = number(event.revision);
        if (eventRevision !== (lastRevision === 0 ? 2 : lastRevision + 1)
          || eventRevision > revision) fail('unavailable');
        lastRevision = eventRevision;
        safeId(event.evidence_id, 'unavailable');
        if (event.kind === 'source') {
          if (event.source_evidence_id !== null || event.source_digest !== null
            || event.principal_ref_sha256 !== null || event.identity_evidence_digest !== null
            || event.context_version !== null || event.confirmed_at !== null
            || event.claim_valid_from !== null || event.claim_valid_to !== null) fail('unavailable');
          const record = trustedRecord(event.record);
          if (record.evidence_id !== event.evidence_id || record.source_kind === 'owner_confirmed'
            || confirmations.some(item => item.evidence_id === event.evidence_id)) fail('unavailable');
          latest.set(record.evidence_id, record);
        } else if (event.kind === 'owner_confirmation') {
          safeId(event.source_evidence_id, 'unavailable');
          safeHash(event.source_digest, 'unavailable');
          safeHash(event.principal_ref_sha256, 'unavailable');
          safeHash(event.identity_evidence_digest, 'unavailable');
          const contextVersion = number(event.context_version);
          const confirmedAt = number(event.confirmed_at);
          const validFrom = number(event.claim_valid_from);
          const validTo = number(event.claim_valid_to);
          const source = trustedRecord(event.record);
          if (source.evidence_id !== event.source_evidence_id || source.digest !== event.source_digest
            || source.source_kind === 'owner_confirmed' || source.status !== 'current'
            || confirmedAt < source.observed_at || confirmedAt >= source.expires_at
            || validFrom < source.valid_from || validTo > source.valid_to || validFrom >= validTo
            || latest.has(event.evidence_id)) fail('unavailable');
          const body = {...source, evidence_id:event.evidence_id, source_kind:'owner_confirmed',
            source_ref_sha256:source.digest, provenance:'owner-confirmed ledger append',
            verified_at:confirmedAt, confirmation_principal_sha256:event.principal_ref_sha256,
            confirmation_identity_digest:event.identity_evidence_digest,
            confirmation_context_version:contextVersion,
            valid_from:validFrom, valid_to:validTo};
          delete body.digest;
          latest.set(event.evidence_id, trustedRecord({...body, digest:evidenceDigest(body)}));
          confirmations.push({evidence_id:event.evidence_id,
            source_evidence_id:event.source_evidence_id,source_digest:event.source_digest});
        } else fail('unavailable');
      }
      if (lastRevision !== (revision === 1 ? 0 : revision)) fail('unavailable');
      // A newer source revision cannot leave an older confirmation eligible.
      for (const confirmation of confirmations) {
        const source = latest.get(confirmation.source_evidence_id);
        if (!source || source.digest !== confirmation.source_digest || source.status !== 'current') {
          const prior = latest.get(confirmation.evidence_id);
          if (!prior) fail('unavailable');
          const changed = {...prior, status:'disputed'};
          delete changed.digest;
          latest.set(confirmation.evidence_id,
            trustedRecord({...changed,digest:evidenceDigest(changed)}));
        }
      }
      const records = [...latest.values()];
      if (records.some(record => record.tenant_id !== s.tenant_id || record.object_ref_sha256 !== s.target.object_ref_sha256)) fail('scope_denied');
      return validateLedger({tenant_id:s.tenant_id, object_ref_sha256:s.target.object_ref_sha256,
        revision, records});
    },
    async appendOwnerConfirmation(scope, target, command) {
      const s = snapshot(scope, 'scope_denied');
      const t = snapshot(target, 'scope_denied');
      const c = snapshot(command, 'unavailable');
      exact(c, ['tenant_id','object_ref_sha256','expected_revision','source_evidence_id','source_digest',
        'category','wording','valid_from','valid_to','principal_ref_sha256',
        'identity_evidence_digest','context_version','confirmed_at'], 'unavailable');
      if (s.principal_kind !== 'human' || s.target?.action !== 'write' || s.target?.family !== 'data'
        || s.tenant_id !== c.tenant_id || s.target.object_ref_sha256 !== c.object_ref_sha256
        || s.principal_ref_sha256 !== c.principal_ref_sha256
        || s.identity_evidence_digest !== c.identity_evidence_digest || s.context_version !== c.context_version
        || t.tenant_id !== c.tenant_id || t.object_ref_sha256 !== c.object_ref_sha256) fail('scope_denied');
      const result = await query(Object.freeze({name:'g2_003_confirm_v1', text:APPEND_QUERY,
        values:Object.freeze([c.tenant_id, t.object_id, c.object_ref_sha256, s.context_version,
          s.ownership_version, c.expected_revision, c.source_evidence_id, c.source_digest,
          c.category, c.wording, c.principal_ref_sha256, c.identity_evidence_digest,
          c.valid_from, c.valid_to])}));
      if (!result || !Array.isArray(result.rows) || result.rows.length !== 1) fail('stale');
      const ack = snapshot(result.rows[0], 'unavailable');
      exact(ack, ['tenant_id','object_ref_sha256','expected_revision','new_revision','source_digest'], 'unavailable');
      ack.expected_revision = number(ack.expected_revision);
      ack.new_revision = number(ack.new_revision);
      if (ack.tenant_id !== c.tenant_id || ack.object_ref_sha256 !== c.object_ref_sha256
        || ack.expected_revision !== c.expected_revision || ack.new_revision !== c.expected_revision + 1
        || ack.source_digest !== c.source_digest) fail('unavailable');
      return freeze(ack);
    }
  });
}
