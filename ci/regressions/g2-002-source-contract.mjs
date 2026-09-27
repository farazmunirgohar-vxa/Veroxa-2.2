import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const PREDECESSOR_TREE = 'c8aec1e059a9fd61bec9a59ab9d6bbeb69624be5';
export const ADMITTED = Object.freeze([
  'docs/contracts/ARCH-TENANT.md', 'docs/tasks/G2-002.json',
  'product-os/tenant/schema.mjs', 'product-os/tenant/authority.mjs',
  'product-os/tenant/index.mjs', 'product-os/tenant/README.md',
  'ci/regressions/g2-002-source-contract.mjs', 'ci/regressions/g2-002-tests.mjs',
  'scripts/validate-g2-002.mjs'
].sort());
const sha1 = value => crypto.createHash('sha1').update(value).digest('hex');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

export function inventory(root) {
  const rows = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
      if (directory === root && entry.name === '.git') continue;
      const absolute = path.join(directory, entry.name);
      const name = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isSymbolicLink()) throw Error(`G2_002_SYMLINK:${name}`);
      if (entry.isDirectory()) visit(absolute);
      else if (entry.isFile()) {
        const bytes = fs.readFileSync(absolute);
        rows.push({path: name, mode: (fs.statSync(absolute).mode & 0o777).toString(8), bytes: bytes.length,
          sha256: sha256(bytes), blob: sha1(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))});
      } else throw Error(`G2_002_ENTRY:${name}`);
    }
  };
  visit(root);
  return rows.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}

export function treeFor(rows) {
  const children = new Map();
  for (const row of rows) {
    if (!/^[0-9a-f]{40}$/.test(row.blob) || !['644', '755'].includes(row.mode)) throw Error('G2_002_TREE_ROW');
    const parts = row.path.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || part.includes('\0'))) throw Error('G2_002_TREE_PATH');
    for (let n = 0; n < parts.length; n++) {
      const parent = parts.slice(0, n).join('/');
      if (!children.has(parent)) children.set(parent, new Map());
      const leaf = parts[n];
      const child = n === parts.length - 1 ? {type: 'blob', mode: row.mode, blob: row.blob}
        : {type: 'tree', path: parts.slice(0, n + 1).join('/')};
      const old = children.get(parent).get(leaf);
      if (old && (old.type !== child.type || old.type === 'blob')) throw Error('G2_002_TREE_DUPLICATE');
      children.get(parent).set(leaf, child);
    }
  }
  const tree = directory => {
    const entries = [...(children.get(directory)?.entries() ?? [])]
      .sort(([a, x], [b, y]) => Buffer.compare(Buffer.from(a + (x.type === 'tree' ? '/' : '')),
        Buffer.from(b + (y.type === 'tree' ? '/' : ''))));
    const body = Buffer.concat(entries.map(([name, entry]) => Buffer.concat([
      Buffer.from(`${entry.type === 'tree' ? '40000' : entry.mode === '755' ? '100755' : '100644'} ${name}\0`),
      Buffer.from(entry.type === 'tree' ? tree(entry.path) : entry.blob, 'hex')
    ])));
    return sha1(Buffer.concat([Buffer.from(`tree ${body.length}\0`), body]));
  };
  return tree('');
}

export function validateInventory(rows) {
  const names = new Set(rows.map(row => row.path));
  if (names.size !== rows.length) throw Error('G2_002_DUPLICATE');
  if (rows.length !== 430 || ADMITTED.some(name => !names.has(name))) throw Error('G2_002_SCOPE');
  if (ADMITTED.some(name => rows.find(row => row.path === name).mode !== '644')) throw Error('G2_002_MODE');
  const predecessor = rows.filter(row => !ADMITTED.includes(row.path));
  if (predecessor.length !== 421 || treeFor(predecessor) !== PREDECESSOR_TREE) throw Error('G2_002_PREDECESSOR');
  return {predecessor: {files: predecessor.length, tree: treeFor(predecessor)},
    candidate: {files: rows.length, tree: treeFor(rows),
      sha256: sha256(rows.map(row => `${row.mode} ${row.bytes} ${row.sha256} ${row.path}\n`).join(''))}};
}

export function validateSource(root) {
  const result = validateInventory(inventory(root));
  const record = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-002.json'), 'utf8'));
  if (record.task !== 'G2-002' || record.contract !== 'ARCH-TENANT' || record.predecessor_tree !== PREDECESSOR_TREE
    || record.authoritative_issue !== 128 || record.phase !== 'SOURCE_REFERENCE'
    || record.external_effects !== 'NONE' || record.acceptance !== 'SOURCE_ONLY_NOT_RUNTIME') throw Error('G2_002_TASK');
  const contract = fs.readFileSync(path.join(root, 'docs/contracts/ARCH-TENANT.md'), 'utf8');
  for (const term of ['unknown_tenant', 'no_membership', 'role_denied', 'service_scope_denied',
    'cross_tenant_reference', 'RLS', 'storage', 'prompts', 'reports', 'work']) {
    if (!contract.includes(term)) throw Error(`G2_002_CONTRACT:${term}`);
  }
  return result;
}
