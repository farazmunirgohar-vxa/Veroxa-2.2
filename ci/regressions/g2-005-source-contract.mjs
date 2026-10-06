import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory, treeFor, manifestJsonl} from './g2-004-source-contract.mjs';
export {inventory, treeFor, manifestJsonl} from './g2-004-source-contract.mjs';

export const PREDECESSOR_COMMIT = '3a53d5423ed45d94bd26d357b278f2d8146c0bcb';
export const PREDECESSOR_TREE = 'a8fb16c483da051207b9d153d95c62c0184af472';
export const PREDECESSOR_MANIFEST = '5ccba3803db654d4c96ac8e16a09da387cbd360b41684de7ddd376a8fe784411';
export const ADMITTED = Object.freeze([
  'docs/contracts/ARCH-MEDIA.md', 'docs/tasks/G2-005.json',
  'product-os/media/schema.mjs', 'product-os/media/lineage.mjs',
  'product-os/media/manifest.mjs', 'product-os/media/index.mjs',
  'product-os/media/README.md', 'ci/regressions/g2-005-source-contract.mjs',
  'ci/regressions/g2-005-tests.mjs', 'scripts/validate-g2-005.mjs'
].sort());
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export function validateInventory(rows) {
  if (rows.length !== 487 || new Set(rows.map(row => row.path)).size !== rows.length) throw Error('G2_005_SCOPE');
  const added = rows.filter(row => ADMITTED.includes(row.path));
  if (added.length !== 10 || added.some(row => row.mode !== '644')) throw Error('G2_005_MODE_SCOPE');
  const base = rows.filter(row => !ADMITTED.includes(row.path));
  if (base.length !== 477 || treeFor(base) !== PREDECESSOR_TREE
    || sha256(manifestJsonl(base)) !== PREDECESSOR_MANIFEST) throw Error('G2_005_PREDECESSOR');
  return Object.freeze({
    predecessor: {commit: PREDECESSOR_COMMIT, files: base.length, tree: treeFor(base),
      manifest_sha256: sha256(manifestJsonl(base))},
    candidate: {files: rows.length, tree: treeFor(rows), manifest_sha256: sha256(manifestJsonl(rows))},
    additions: added.map(row => ({...row}))
  });
}

export function validateSource(root) {
  const result = validateInventory(inventory(root));
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-005.json'), 'utf8'));
  if (task.task !== 'G2-005' || task.contract !== 'ARCH-MEDIA' || task.authoritative_issue !== 138
    || task.predecessor_commit !== PREDECESSOR_COMMIT || task.predecessor_tree !== PREDECESSOR_TREE
    || task.predecessor_manifest_sha256 !== PREDECESSOR_MANIFEST || task.predecessor_files !== 477
    || task.phase !== 'SOURCE_REFERENCE' || task.external_effects !== 'NONE'
    || task.acceptance !== 'SOURCE_ONLY_NOT_RUNTIME' || task.customer_data !== 'FORBIDDEN'
    || task.provider_contact !== 'FORBIDDEN') throw Error('G2_005_TASK');
  const docs = fs.readFileSync(path.join(root, 'docs/contracts/ARCH-MEDIA.md'), 'utf8');
  for (const term of ['immutable media', 'content SHA-256', 'derivative', 'assessment', 'manifest',
    'ARCH-RIGHTS', 'Team', 'AI', 'service', 'cross_tenant_reference', 'rights_ineligible',
    'Ready', 'source-only']) if (!docs.includes(term)) throw Error(`G2_005_CONTRACT:${term}`);
  return result;
}
