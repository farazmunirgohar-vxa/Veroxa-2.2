import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const PREDECESSOR_COMMIT = '632f9d585b3f19493dd1f37a2de434e760796c00';
export const PREDECESSOR_TREE = '3077dca499f2ee1b2abf349abcb7bffa08628e2e';
export const PREDECESSOR_MANIFEST = 'b67a5152a044171bddde62fe79eecc3fdf609c61f7ad453a7cd3085aa117da3e';
export const ADMITTED = Object.freeze([
  'ci/regressions/g3-002-source-contract.mjs',
  'ci/regressions/g3-002-tests.mjs',
  'docs/contracts/ARCH-OUTBOX.md',
  'docs/tasks/G3-002.json',
  'product-os/outbox/README.md',
  'product-os/outbox/event.mjs',
  'product-os/outbox/index.mjs',
  'product-os/outbox/outbox.mjs',
  'product-os/outbox/schema.mjs',
  'scripts/validate-g3-002.mjs'
]);
export const CASE_IDS = Object.freeze([
  'O-01', 'O-02', 'O-03', 'O-04',
  'D-01', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06', 'D-07', 'D-08', 'D-09', 'D-10',
  'R-01', 'R-02', 'R-03', 'R-04', 'R-05', 'R-06',
  'C-01', 'C-02', 'C-03', 'C-04',
  'V-01', 'V-02', 'V-03',
  'A-01', 'A-02', 'A-03', 'A-04', 'I-01'
]);

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const gitObject = (kind, bytes) => crypto.createHash('sha1')
  .update(Buffer.from(`${kind} ${bytes.length}\0`)).update(bytes).digest();

function inventory(root, excluded = new Set()) {
  const rows = [];
  const special = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, {withFileTypes: true})
      .sort((a, b) => Buffer.from(a.name).compare(Buffer.from(b.name)))) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      const stat = fs.lstatSync(absolute);
      if (entry.isDirectory() && !entry.isSymbolicLink()) visit(absolute);
      else if (!entry.isFile() || entry.isSymbolicLink()) special.push(relative);
      else if (!excluded.has(relative)) {
        const bytes = fs.readFileSync(absolute);
        rows.push({path: relative, mode: (stat.mode & 0o777).toString(8), bytes: bytes.length,
          sha256: sha256(bytes), blob: gitObject('blob', bytes).toString('hex'), links: stat.nlink});
      }
    }
  }
  visit(root);
  rows.sort((a, b) => Buffer.from(a.path).compare(Buffer.from(b.path)));
  return {rows, special};
}

function manifestBytes(rows) {
  return Buffer.from(rows.map(({path: itemPath, mode, bytes, sha256: hash, blob}) =>
    `${JSON.stringify({path: itemPath, mode, bytes, sha256: hash, blob})}\n`).join(''));
}

function treeId(rows) {
  const blobs = new Map(rows.map(row => [row.path, Buffer.from(row.blob, 'hex')]));
  function build(prefix = '') {
    const direct = [];
    const directories = new Set();
    for (const [itemPath, oid] of blobs) {
      if (!itemPath.startsWith(prefix)) continue;
      const rest = itemPath.slice(prefix.length);
      if (rest.includes('/')) directories.add(rest.split('/', 1)[0]);
      else direct.push({name: rest, mode: '100644', oid});
    }
    for (const name of directories) direct.push({name, mode: '40000', oid: build(`${prefix}${name}/`)});
    direct.sort((a, b) => Buffer.from(`${a.name}${a.mode === '40000' ? '/' : ''}`)
      .compare(Buffer.from(`${b.name}${b.mode === '40000' ? '/' : ''}`)));
    const pieces = [];
    for (const item of direct) pieces.push(Buffer.from(`${item.mode} ${item.name}\0`), item.oid);
    return gitObject('tree', Buffer.concat(pieces));
  }
  return build().toString('hex');
}

export function validateSource(root) {
  const all = inventory(root);
  if (all.special.length) throw Error(`G3_002_SPECIAL:${all.special.join(',')}`);
  if (all.rows.some(row => row.mode !== '644' || row.links !== 1)) throw Error('G3_002_MODE_OR_LINK');
  if (all.rows.length !== 507) throw Error(`G3_002_FILE_COUNT:${all.rows.length}`);
  const actualPaths = new Set(all.rows.map(row => row.path));
  if (ADMITTED.some(item => !actualPaths.has(item))) throw Error('G3_002_ADDITION_MISSING');

  const predecessor = inventory(root, new Set(ADMITTED));
  const predecessorManifest = manifestBytes(predecessor.rows);
  if (predecessor.rows.length !== 497
    || sha256(predecessorManifest) !== PREDECESSOR_MANIFEST
    || treeId(predecessor.rows) !== PREDECESSOR_TREE) throw Error('G3_002_PREDECESSOR_DRIFT');

  const additions = all.rows.filter(row => ADMITTED.includes(row.path));
  if (additions.length !== ADMITTED.length
    || additions.some(row => !ADMITTED.includes(row.path))) throw Error('G3_002_SCOPE');
  let newBytes = 0;
  for (const row of additions) {
    newBytes += row.bytes;
    const bytes = fs.readFileSync(path.join(root, row.path));
    try { new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
    catch { throw Error(`G3_002_UTF8:${row.path}`); }
    if (bytes.includes(0)) throw Error(`G3_002_NUL:${row.path}`);
  }
  if (newBytes > 500000) throw Error(`G3_002_BYTES:${newBytes}`);

  const testsText = fs.readFileSync(path.join(root, 'ci/regressions/g3-002-tests.mjs'), 'utf8');
  const mapped = [...testsText.matchAll(/caseTest\('([A-Z]-\d{2})',\s*'([^']+)'/gu)]
    .map(([, id, title]) => ({id, title}));
  if (mapped.length !== 32 || JSON.stringify(mapped.map(row => row.id)) !== JSON.stringify(CASE_IDS)) {
    throw Error('G3_002_CASE_MAP');
  }

  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G3-002.json'), 'utf8'));
  if (task.task !== 'G3-002' || task.contract !== 'ARCH-OUTBOX' || task.authoritative_issue !== 142
    || task.predecessor_commit !== PREDECESSOR_COMMIT || task.predecessor_tree !== PREDECESSOR_TREE
    || task.predecessor_manifest_sha256 !== PREDECESSOR_MANIFEST || task.predecessor_files !== 497
    || task.phase !== 'SOURCE_REFERENCE' || task.external_effects !== 'NONE'
    || task.acceptance !== 'SOURCE_ONLY_NOT_RUNTIME' || task.customer_data !== 'FORBIDDEN'
    || task.provider_contact !== 'FORBIDDEN'
    || task.future_job_creation_readback !== 'NOT_RUN_ABSENT') throw Error('G3_002_TASK');
  const docs = fs.readFileSync(path.join(root, 'docs/contracts/ARCH-OUTBOX.md'), 'utf8');
  for (const term of ['product.intake/receipt/v1', 'COMMITTED', 'UNKNOWN_EFFECT',
    'DEAD_LETTERED', 'privacy-bounded', 'Logical idempotency', 'physical exactly-once',
    'future_job_creation_readback: NOT_RUN_ABSENT', 'SOURCE_ONLY_NOT_RUNTIME']) {
    if (!docs.includes(term)) throw Error(`G3_002_CONTRACT:${term}`);
  }
  const candidateManifest = manifestBytes(all.rows);
  return Object.freeze({
    predecessor: {files: 497, manifest_bytes: predecessorManifest.length,
      manifest_sha256: sha256(predecessorManifest), tree: treeId(predecessor.rows)},
    candidate: {files: 507, manifest_bytes: candidateManifest.length,
      manifest_sha256: sha256(candidateManifest), tree: treeId(all.rows)},
    additions, new_bytes: newBytes, case_map: mapped,
    zero_effects: {job_requests: 0, provider_calls: 0, database_calls: 0, network_calls: 0},
    future_job_creation_readback: 'NOT_RUN_ABSENT'
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  process.stdout.write(`G3_002_SOURCE_CONTRACT=${JSON.stringify(validateSource(root))}\n`);
}
