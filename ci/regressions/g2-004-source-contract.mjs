import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory, treeFor, manifestJsonl} from './g2-003-source-contract.mjs';
export {inventory, treeFor, manifestJsonl} from './g2-003-source-contract.mjs';

export const PREDECESSOR_COMMIT = '8596fb55b95d56dbd2bf3b5b2256f31b4ae43f83';
export const PREDECESSOR_TREE = '66695ff34ebe5b5c0ee9ec366446134f6d0d115a';
export const PREDECESSOR_MANIFEST = '30684093e8b2451e1967493245b35c0bc8b5d47aa50849cb342239a2b7abd501';
export const ADMITTED = Object.freeze([
  'docs/contracts/ARCH-RIGHTS.md', 'docs/tasks/G2-004.json',
  'product-os/rights/schema.mjs', 'product-os/rights/authority.mjs',
  'product-os/rights/eligibility.mjs', 'product-os/rights/index.mjs',
  'product-os/rights/README.md', 'ci/regressions/g2-004-source-contract.mjs',
  'ci/regressions/g2-004-tests.mjs', 'scripts/validate-g2-004.mjs'
].sort());
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export function validateInventory(rows) {
  if (rows.length !== 477 || new Set(rows.map(row => row.path)).size !== rows.length) throw Error('G2_004_SCOPE');
  const added = rows.filter(row => ADMITTED.includes(row.path));
  if (added.length !== 10 || added.some(row => row.mode !== '644')) throw Error('G2_004_MODE_SCOPE');
  const base = rows.filter(row => !ADMITTED.includes(row.path));
  if (base.length !== 467 || treeFor(base) !== PREDECESSOR_TREE
    || sha256(manifestJsonl(base)) !== PREDECESSOR_MANIFEST) throw Error('G2_004_PREDECESSOR');
  return Object.freeze({
    predecessor: {commit: PREDECESSOR_COMMIT, files: base.length, tree: treeFor(base),
      manifest_sha256: sha256(manifestJsonl(base))},
    candidate: {files: rows.length, tree: treeFor(rows), manifest_sha256: sha256(manifestJsonl(rows))},
    additions: added.map(row => ({...row}))
  });
}

export function validateSource(root) {
  const result = validateInventory(inventory(root));
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-004.json'), 'utf8'));
  if (task.task !== 'G2-004' || task.contract !== 'ARCH-RIGHTS' || task.authoritative_issue !== 136
    || task.predecessor_commit !== PREDECESSOR_COMMIT || task.predecessor_tree !== PREDECESSOR_TREE
    || task.predecessor_manifest_sha256 !== PREDECESSOR_MANIFEST || task.predecessor_files !== 467
    || task.phase !== 'SOURCE_REFERENCE' || task.external_effects !== 'NONE'
    || task.acceptance !== 'SOURCE_ONLY_NOT_RUNTIME' || task.customer_data !== 'FORBIDDEN'
    || task.provider_contact !== 'FORBIDDEN') throw Error('G2_004_TASK');
  const docs = fs.readFileSync(path.join(root, 'docs/contracts/ARCH-RIGHTS.md'), 'utf8');
  for (const term of ['owner_created', 'documented_third_party_permission', 'licensed_material',
    'unknown_unverified', 'music/audio', 'faces/likeness', 'Team', 'ARCH-TRUTH',
    'cross_tenant_reference', 'rights_revoked', 'trusted current grantor-authority',
    'endorsement', 'resale', 'sensitive inference', 'sublicense', 'source-only']) {
    if (!docs.includes(term)) throw Error(`G2_004_CONTRACT:${term}`);
  }
  return result;
}
