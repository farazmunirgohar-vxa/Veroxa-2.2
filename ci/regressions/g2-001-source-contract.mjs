import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ADMITTED_PATHS = Object.freeze([
  'docs/contracts/ARCH-IDENTITY.md',
  'docs/tasks/G2-001.json',
  'product-os/identity/authority.mjs',
  'product-os/identity/schema.mjs',
  'product-os/identity/index.mjs',
  'product-os/identity/README.md',
  'ci/regressions/g2-001-source-contract.mjs',
  'ci/regressions/g2-001-tests.mjs',
  'scripts/validate-g2-001.mjs'
].sort());

export const PREDECESSOR = Object.freeze({
  files: 412,
  bytes: 8842080,
  manifest_sha256: '83c07982f53ee923d6b2d10ad01eea47f16a8f4f76614fdeb7ceddbc6ce3a845',
  identity_sha256: 'ad66acfa96388f08abfde98d144101ac9a7ecfdad41a20c378b60aed421ff507'
});

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const gitBlob = value => crypto.createHash('sha1').update(`blob ${value.length}\0`).update(value).digest('hex');

export function inventory(root) {
  const rows = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      const relative = path.relative(root, full).split(path.sep).join('/');
      if (entry.isSymbolicLink()) throw Error(`G2_SCOPE_SYMLINK:${relative}`);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const content = fs.readFileSync(full);
        rows.push({
          path: relative,
          mode: (fs.statSync(full).mode & 0o777).toString(8).padStart(3, '0'),
          bytes: content.length,
          sha256: sha256(content),
          git_blob: gitBlob(content)
        });
      } else throw Error(`G2_SCOPE_ENTRY:${relative}`);
    }
  };
  visit(root);
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}

export const summarize = rows => ({
  files: rows.length,
  bytes: rows.reduce((total, row) => total + row.bytes, 0),
  manifest_sha256: sha256(rows.map(row => `${row.sha256}  ./${row.path}\n`).join('')),
  identity_sha256: sha256(rows.map(row => `${row.mode} ${row.bytes} ${row.sha256}  ./${row.path}\n`).join(''))
});

const equalSummary = (actual, expected) => Object.keys(expected).every(key => actual[key] === expected[key]);

export function validateInventory(rows) {
  const byPath = new Map(rows.map(row => [row.path, row]));
  if (byPath.size !== rows.length) throw Error('G2_SCOPE_DUPLICATE_PATH');
  const missing = ADMITTED_PATHS.filter(item => !byPath.has(item));
  if (missing.length) throw Error(`G2_SCOPE_MISSING:${missing.join(',')}`);
  if (rows.length !== PREDECESSOR.files + ADMITTED_PATHS.length) throw Error('G2_SCOPE_UNAUTHORIZED_PATH');
  for (const admitted of ADMITTED_PATHS) {
    if (byPath.get(admitted).mode !== '644') throw Error(`G2_SCOPE_MODE:${admitted}`);
  }
  const baseRows = rows.filter(row => !ADMITTED_PATHS.includes(row.path));
  const base = summarize(baseRows);
  if (!equalSummary(base, PREDECESSOR)) throw Error('G2_PREDECESSOR_IDENTITY_MISMATCH');
  return {base, candidate: summarize(rows), additions: ADMITTED_PATHS.map(item => byPath.get(item))};
}

function executableCode(source) {
  let output = '';
  let state = 'code';
  let quote = '';
  for (let index = 0; index < source.length; index++) {
    const current = source[index];
    const next = source[index + 1];
    if (state === 'line') {
      if (current === '\n') { output += '\n'; state = 'code'; } else output += ' ';
      continue;
    }
    if (state === 'block') {
      if (current === '*' && next === '/') { output += '  '; index++; state = 'code'; }
      else output += current === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'string') {
      if (current === '\\' && next !== undefined) { output += '  '; index++; continue; }
      if (current === quote) { output += ' '; state = 'code'; quote = ''; }
      else output += current === '\n' ? '\n' : ' ';
      continue;
    }
    if (current === '/' && next === '/') { output += '  '; index++; state = 'line'; continue; }
    if (current === '/' && next === '*') { output += '  '; index++; state = 'block'; continue; }
    if (current === "'" || current === '"' || current === '`') { output += ' '; state = 'string'; quote = current; continue; }
    output += current;
  }
  if (state === 'block' || state === 'string') throw Error('G2_SOURCE_UNTERMINATED_LEXEME');
  return output;
}

export function validateExecutableSurface(sources) {
  const required = {
    'product-os/identity/schema.mjs': [
      /export\s+const\s+SCHEMA_VERSIONS\b/,
      /export\s+function\s+validateHumanIdentity\b/,
      /export\s+function\s+validateServiceIdentity\b/,
      /export\s+function\s+validateMembership\b/,
      /export\s+function\s+validateRoleEvidence\b/,
      /export\s+function\s+validateSessionEvidence\b/
    ],
    'product-os/identity/authority.mjs': [
      /export\s+class\s+AuthorityDeniedError\b/,
      /export\s+function\s+computeEvidenceDigest\b/,
      /export\s+function\s+createAuthorityDeriver\b/
    ],
    'product-os/identity/index.mjs': [/export\s*\{/]
  };
  for (const [file, patterns] of Object.entries(required)) {
    const source = sources[file];
    if (typeof source !== 'string') throw Error(`G2_SOURCE_MISSING:${file}`);
    const code = executableCode(source);
    if (/\bif\s*\(\s*false\s*\)/.test(code)) throw Error(`G2_SOURCE_DEAD_LOOKALIKE:${file}`);
    for (const pattern of patterns) if (!pattern.test(code)) throw Error(`G2_SOURCE_COMMENT_LOOKALIKE:${file}`);
  }
  const runtime = Object.entries(sources).filter(([file]) => file.startsWith('product-os/identity/') && file.endsWith('.mjs'));
  for (const [file, source] of runtime) {
    const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
    if (imports.some(item => item !== 'node:crypto' && !item.startsWith('./'))) throw Error(`G2_DEPENDENCY:${file}`);
    if (/node:(?:fs|child_process|http|https|net|tls)|\bfetch\s*\(|\bprocess\.env\b/.test(source)) throw Error(`G2_EXTERNAL_EFFECT_SURFACE:${file}`);
  }
  return true;
}

const excludedLabels = Object.freeze([
  ['mo', 'mo'].join(''),
  ['leg', 'acy'].join(''),
  ['pro', 'vider'].join(''),
  ['cus', 'tomer'].join('')
]);

export function validateGenericity(sources) {
  for (const [file, source] of Object.entries(sources)) {
    const lowered = source.toLowerCase();
    for (const label of excludedLabels) if (lowered.includes(label)) throw Error(`G2_GENERICITY:${file}`);
  }
  return true;
}

export function validateSource(root) {
  const rows = inventory(root);
  const result = validateInventory(rows);
  const sources = Object.fromEntries(ADMITTED_PATHS.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  validateExecutableSurface(sources);
  validateGenericity(sources);
  const task = JSON.parse(sources['docs/tasks/G2-001.json']);
  if (task.task !== 'G2-001' || task.status !== 'SOURCE_CANDIDATE_AWAITING_INDEPENDENT_REVIEW'
    || task.publication !== 'LOCKED' || task.acceptance !== 'PENDING_FRESH_INDEPENDENT_REVIEW') throw Error('G2_TASK_RECORD');
  return result;
}
