import {freeze} from '../tenant/schema.mjs';
import {SOURCE_RANK, sha256} from './schema.mjs';

// A first-party website may support hours, cuisine and availability. Other
// sensitive categories need an owner's confirmation or an authorized source.
export const MIN_RANK = Object.freeze({ingredients: 4, prices: 4, hours: 3, offers: 4,
  halal_status: 4, cuisine: 3, ownership: 4, popularity: 4, freshness: 4,
  health: 4, availability: 3});
const overlaps = (a, b) => a.valid_from < b.valid_to && b.valid_from < a.valid_to;
const denial = reason => freeze({schema_version: 'product.truth/decision/v1', decision: 'deny', reason});

export function decideClaim({scope, claim, ledger, now}) {
  const relevant = ledger.records.filter(record => record.category === claim.category && overlaps(record, claim));
  if (relevant.some(record => record.status === 'disputed')) return denial('disputed');
  const authoritative = relevant.filter(record => record.source_kind !== 'private_hypothesis'
    && record.status === 'current');
  if (authoritative.some(record => authoritative.some(other => other.wording !== record.wording
    && overlaps(record, other)))) return denial('conflict');
  const exact = relevant.filter(record => record.wording === claim.wording);
  const admissible = exact.filter(record => record.status === 'current'
    && record.valid_from <= claim.valid_from && record.valid_to >= claim.valid_to
    && record.observed_at <= now && record.verified_at !== null && record.verified_at <= now
    && record.expires_at > now && SOURCE_RANK[record.source_kind] >= MIN_RANK[claim.category]);
  if (admissible.length === 0) {
    if (exact.some(record => record.status === 'historical')) return denial('historical');
    if (exact.some(record => record.status === 'current' && record.source_kind !== 'private_hypothesis'
      && (record.expires_at <= now || record.valid_to < claim.valid_to))) return denial('stale');
    return denial('unsupported');
  }
  admissible.sort((a, b) => SOURCE_RANK[b.source_kind] - SOURCE_RANK[a.source_kind]
    || b.verified_at - a.verified_at || a.evidence_id.localeCompare(b.evidence_id));
  const best = admissible[0];
  const reference = sha256(JSON.stringify([scope.tenant_id, scope.target.object_ref_sha256,
    ledger.revision, claim.category, claim.wording, claim.valid_from, claim.valid_to, best.evidence_id, best.digest]));
  return freeze({schema_version: 'product.truth/decision/v1', decision: 'eligible',
    claim_ref_sha256: reference, tenant_id: scope.tenant_id,
    object_ref_sha256: scope.target.object_ref_sha256, revision: ledger.revision,
    evidence: [{evidence_id: best.evidence_id, digest: best.digest, source_kind: best.source_kind,
      source_ref_sha256: best.source_ref_sha256, verified_at: best.verified_at}],
    valid_from: claim.valid_from, valid_to: claim.valid_to});
}
