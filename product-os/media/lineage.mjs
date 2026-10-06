import {MediaDeniedError, deny, validateOriginal, validateDerivative, freeze} from './schema.mjs';

export function validateLineage({tenant_id, originals, derivatives}) {
  let sourceOriginals;
  let sourceDerivatives;
  try {
    sourceOriginals = originals.map(validateOriginal);
    sourceDerivatives = derivatives.map(validateDerivative);
  } catch (error) {
    if (error instanceof MediaDeniedError) throw error;
    deny('missing_lineage');
  }
  const all = [...sourceOriginals.map(row => ({kind: 'original', row, ref: row.original_ref_sha256,
    version: row.version, digest: row.content_sha256, logical: `${row.object_id}/${row.version}`})),
  ...sourceDerivatives.map(row => ({kind: 'derivative', row, ref: row.derivative_ref_sha256,
    version: row.version, digest: row.output_sha256, logical: `${row.derivative_id}/${row.version}`}))];
  if (all.some(item => item.row.tenant_id !== tenant_id)) deny('cross_tenant_reference');
  if (new Set(all.map(item => item.ref)).size !== all.length) deny('ambiguous_reference');
  const logical = new Map();
  for (const item of all) {
    const existing = logical.get(item.logical);
    if (existing && existing !== item.ref) deny('ambiguous_reference');
    logical.set(item.logical, item.ref);
  }
  const byRef = new Map(all.map(item => [item.ref, item]));
  for (const item of all.filter(entry => entry.kind === 'derivative')) {
    const parent = byRef.get(item.row.parent_ref_sha256);
    if (!parent || parent.kind !== item.row.parent_kind) deny('missing_lineage');
    if (parent.row.tenant_id !== item.row.tenant_id) deny('cross_tenant_reference');
    if (parent.version !== item.row.parent_version) deny('stale_derivative');
  }
  const state = new Map();
  const visit = item => {
    if (state.get(item.ref) === 1) deny('lineage_cycle');
    if (state.get(item.ref) === 2) return;
    state.set(item.ref, 1);
    if (item.kind === 'derivative') visit(byRef.get(item.row.parent_ref_sha256));
    state.set(item.ref, 2);
  };
  for (const item of all) visit(item);
  return freeze({
    originals: sourceOriginals,
    derivatives: sourceDerivatives,
    components: all.map(item => ({kind: item.kind, ref: item.ref, version: item.version,
      content_digest: item.digest})).sort((a, b) => a.ref.localeCompare(b.ref))
  });
}
