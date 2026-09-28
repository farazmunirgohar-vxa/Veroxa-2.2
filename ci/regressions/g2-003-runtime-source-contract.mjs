import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory, treeFor, manifestJsonl} from './g2-003-source-contract.mjs';
export {inventory, treeFor, manifestJsonl} from './g2-003-source-contract.mjs';

export const PREDECESSOR_TREE = 'f958367c48b1b5e509ff395b05c7f6db1ed03923';
export const PREDECESSOR_MANIFEST = '5d7b0c658b967167ed77f1645903cb8492fe09d13db8a01f7eb19ea7328f1938';
export const ADMITTED = Object.freeze([
  'docs/contracts/ARCH-TRUTH-runtime.md', 'product-os/truth/postgres-resolvers.mjs',
  'product-os/truth/api-guard.mjs', 'supabase/migrations/20260928190000_g2_003_truth_ledger.sql',
  'supabase/tests/g2_003_truth_ledger.sql', 'ci/regressions/g2-003-runtime-source-contract.mjs',
  'ci/regressions/g2-003-runtime-source-tests.mjs', 'scripts/validate-g2-003-runtime.mjs',
  'scripts/test-g2-003-postgres.mjs', 'scripts/test-g2-003-api.mjs'
].sort());
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

export function validateInventory(rows) {
  if (rows.length !== 467 || new Set(rows.map(row => row.path)).size !== rows.length) throw Error('G2_003_RUNTIME_SCOPE');
  const additions = rows.filter(row => ADMITTED.includes(row.path));
  if (additions.length !== 10 || additions.some(row => row.mode !== '644')) throw Error('G2_003_RUNTIME_MODE');
  const predecessor = rows.filter(row => !ADMITTED.includes(row.path));
  if (predecessor.length !== 457 || treeFor(predecessor) !== PREDECESSOR_TREE
      || digest(manifestJsonl(predecessor)) !== PREDECESSOR_MANIFEST) throw Error('G2_003_RUNTIME_PREDECESSOR');
  return Object.freeze({predecessor:{files:457,tree:PREDECESSOR_TREE,manifest_sha256:PREDECESSOR_MANIFEST},
    candidate:{files:467,tree:treeFor(rows),manifest_sha256:digest(manifestJsonl(rows))},additions});
}
export function validateSource(root) {
  const result = validateInventory(inventory(root));
  const sql = fs.readFileSync(path.join(root,'supabase/migrations/20260928190000_g2_003_truth_ledger.sql'),'utf8');
  const spec = fs.readFileSync(path.join(root,'docs/contracts/ARCH-TRUTH-runtime.md'),'utf8');
  for (const term of ['force row level security','security definer','requested_revision','requested_source_digest',
    'jwt_subject','human_access_private','for update','revoke all']) if (!sql.includes(term)) throw Error(`G2_003_RUNTIME_SQL:${term}`);
  for (const term of ['SOURCE_ONLY','single-use','conditional append','qualified source','457'])
    if (!spec.includes(term)) throw Error(`G2_003_RUNTIME_SPEC:${term}`);
  return result;
}
