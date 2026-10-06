import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inventory, treeFor, manifestJsonl} from './g2-005-source-contract.mjs';
export {inventory, treeFor, manifestJsonl} from './g2-005-source-contract.mjs';

export const PREDECESSOR_COMMIT = '0bb260fba8069a16119dfaf1eb09916ef13756b9';
export const PREDECESSOR_TREE = '4f0876b0dccb60b3ec3211c6e93cae657c66a877';
export const PREDECESSOR_MANIFEST = '81ca05c9557f973477784bb8d0820bc08e629951cd3944fbab6b437d85c71db9';
export const ADMITTED = Object.freeze([
  'docs/contracts/ARCH-INTAKE.md', 'docs/tasks/G3-001.json',
  'product-os/intake/schema.mjs', 'product-os/intake/session.mjs',
  'product-os/intake/receipt.mjs', 'product-os/intake/index.mjs',
  'product-os/intake/README.md', 'ci/regressions/g3-001-source-contract.mjs',
  'ci/regressions/g3-001-tests.mjs', 'scripts/validate-g3-001.mjs'
].sort());
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export function validateInventory(rows) {
  if (rows.length !== 497 || new Set(rows.map(row => row.path)).size !== rows.length) {
    throw Error('G3_001_SCOPE');
  }
  const additions = rows.filter(row => ADMITTED.includes(row.path));
  if (additions.length !== 10 || additions.some(row => row.mode !== '644')) {
    throw Error('G3_001_MODE_SCOPE');
  }
  const predecessor = rows.filter(row => !ADMITTED.includes(row.path));
  if (predecessor.length !== 487 || treeFor(predecessor) !== PREDECESSOR_TREE
    || sha256(manifestJsonl(predecessor)) !== PREDECESSOR_MANIFEST) {
    throw Error('G3_001_PREDECESSOR');
  }
  return Object.freeze({
    predecessor: {commit: PREDECESSOR_COMMIT, files: predecessor.length,
      tree: treeFor(predecessor), manifest_sha256: sha256(manifestJsonl(predecessor))},
    candidate: {files: rows.length, tree: treeFor(rows),
      manifest_sha256: sha256(manifestJsonl(rows))},
    additions: additions.map(row => ({...row}))
  });
}

export function validateSource(root) {
  const result = validateInventory(inventory(root));
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G3-001.json'), 'utf8'));
  if (task.task !== 'G3-001' || task.contract !== 'ARCH-INTAKE' || task.authoritative_issue !== 140
    || task.predecessor_commit !== PREDECESSOR_COMMIT || task.predecessor_tree !== PREDECESSOR_TREE
    || task.predecessor_manifest_sha256 !== PREDECESSOR_MANIFEST || task.predecessor_files !== 487
    || task.phase !== 'SOURCE_REFERENCE' || task.external_effects !== 'NONE'
    || task.acceptance !== 'SOURCE_ONLY_NOT_RUNTIME' || task.customer_data !== 'FORBIDDEN'
    || task.provider_contact !== 'FORBIDDEN') throw Error('G3_001_TASK');
  const docs = fs.readFileSync(path.join(root, 'docs/contracts/ARCH-INTAKE.md'), 'utf8');
  for (const term of ['tenant-bound upload sessions', 'trusted object', 'durable receipts',
    'ARCH-MEDIA', 'ARCH-RIGHTS', 'PENDING', 'COMMITTED', 'FAILED', 'UNKNOWN_EFFECT',
    'idempotency', 'cross_tenant_reference', 'Ready', 'source reference']) {
    if (!docs.includes(term)) throw Error(`G3_001_CONTRACT:${term}`);
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const result = validateSource(root);
  process.stdout.write(`G3_001_SOURCE_CONTRACT=${JSON.stringify(result)}\n`);
}
