import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory, treeFor} from './g2-002-source-contract.mjs';
export {inventory, treeFor} from './g2-002-source-contract.mjs';

export const PREDECESSOR_TREE = '49b7be2cbf79cda178682df679e584714cf1309c';
export const PREDECESSOR_MANIFEST = 'a93b3fd7235d94ac0c4854033809c36a05c4faf51332dd05ca85f22824dd7ed9';
export const ADMITTED = Object.freeze([
  'docs/contracts/ARCH-TRUTH.md', 'docs/tasks/G2-003.json',
  'product-os/truth/schema.mjs', 'product-os/truth/authority.mjs',
  'product-os/truth/claims.mjs', 'product-os/truth/index.mjs',
  'product-os/truth/README.md', 'ci/regressions/g2-003-source-contract.mjs',
  'ci/regressions/g2-003-tests.mjs', 'scripts/validate-g2-003.mjs'
].sort());
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
export const manifestJsonl = rows => rows.map(row => JSON.stringify({path: row.path, mode: row.mode,
  bytes: row.bytes, sha256: row.sha256, blob: row.blob}) + '\n').join('');

export function validateInventory(rows) {
  if (rows.length !== 457 || new Set(rows.map(row => row.path)).size !== rows.length) throw Error('G2_003_SCOPE');
  const added = rows.filter(row => ADMITTED.includes(row.path));
  if (added.length !== 10 || added.some(row => row.mode !== '644')) throw Error('G2_003_MODE_SCOPE');
  const base = rows.filter(row => !ADMITTED.includes(row.path));
  if (base.length !== 447 || treeFor(base) !== PREDECESSOR_TREE
    || sha256(manifestJsonl(base)) !== PREDECESSOR_MANIFEST) throw Error('G2_003_PREDECESSOR');
  return Object.freeze({predecessor: {files: base.length, tree: treeFor(base), manifest_sha256: sha256(manifestJsonl(base))},
    candidate: {files: rows.length, tree: treeFor(rows), manifest_sha256: sha256(manifestJsonl(rows))},
    additions: added.map(row => ({...row}))});
}

export function validateSource(root) {
  const result = validateInventory(inventory(root));
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-003.json'), 'utf8'));
  if (task.task !== 'G2-003' || task.contract !== 'ARCH-TRUTH' || task.authoritative_issue !== 129
    || task.predecessor_commit !== 'b0dc882236d5b1e70f743952dda73515e7425d15'
    || task.predecessor_tree !== PREDECESSOR_TREE || task.predecessor_manifest_sha256 !== PREDECESSOR_MANIFEST
    || task.predecessor_files !== 447 || task.phase !== 'SOURCE_REFERENCE'
    || task.external_effects !== 'NONE' || task.acceptance !== 'SOURCE_ONLY_NOT_RUNTIME') throw Error('G2_003_TASK');
  const docs = fs.readFileSync(path.join(root, 'docs/contracts/ARCH-TRUTH.md'), 'utf8');
  for (const term of ['private_hypothesis', 'disputed', 'historical', 'qualified_public',
    'owner_confirmed', 'atomic', 'source', 'claim reference', 'tenant']) {
    if (!docs.includes(term)) throw Error(`G2_003_CONTRACT:${term}`);
  }
  return result;
}
