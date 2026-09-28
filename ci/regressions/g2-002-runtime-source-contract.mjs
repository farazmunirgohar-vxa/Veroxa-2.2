import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory, treeFor, validateInventory} from './g2-002-source-contract.mjs';

export const SOURCE_TREE = '821cec47eea32412a650d19d43ada2f20492808f';
export const SOURCE_MANIFEST = '14a31016b927b0fd39e55af58b989709641e7fc0c26209105eb34146e0c48a89';
export const PERMISSION_SOURCE_SHA256 = '4774975654cf3ce9972e97f799a0a8c38bfe7fc9ae9f174f62c97441b6e9cfca';
export const RUNTIME_ADDITIONS = Object.freeze([
  'supabase/migrations/20260926235500_g2_002_tenant_isolation.sql',
  'supabase/tests/g2_002_tenant_isolation.sql',
  'product-os/tenant/postgres-resolvers.mjs',
  'product-os/tenant/api-guard.mjs',
  'ci/regressions/g2-002-runtime-source-contract.mjs',
  'ci/regressions/g2-002-runtime-source-tests.mjs',
  'scripts/test-g2-002-postgres.mjs',
  'scripts/test-g2-002-api.mjs',
  'scripts/validate-g2-002-runtime.mjs',
  'docs/contracts/ARCH-TENANT-RUNTIME.md'
].sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))));

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const EXACT = Object.freeze({
  migration_tokens: 'b082ce3b7642d6b68ef6f32042ab1942e94f185a6dd34e1b516a8d3cc3fbd7b0',
  proof_tokens: '2806cb27f7b9d635c64ef38d3380426715814b8f67c653cd245bcc57a42d7860',
  api: 'ebc6a01063b1ccbc61336a9698e255c8c611d0a149c08f0984b745e477b02d80',
  resolvers: 'ac91c5afa78d835ffb9cc028940ef1fa2dab622ff74dd552e7fab302e7971280',
  postgres_harness: 'dd7f93e27bff2e53aa39cf8153639a2246ede4f2bcfcf0e3ccdb45703643b5eb',
  contract: 'ee133b8c76ddbddab23142fe41d4e59092509afcaf1a701dc31b208ba3f1a951'
});

function readQuoted(source, start, quote, prefix = '') {
  let out = prefix + quote;
  let index = start + 1;
  while (index < source.length) {
    const char = source[index++]; out += char;
    if (char === quote) {
      if (source[index] === quote) { out += source[index++]; continue; }
      return [out, index];
    }
    if (prefix && (prefix === 'E' || prefix === 'e') && char === '\\' && index < source.length) out += source[index++];
  }
  throw Error('G2_002_SQL_UNTERMINATED_QUOTE');
}

export function canonicalSql(source) {
  if (typeof source !== 'string' || source.includes('\0')) throw Error('G2_002_SQL_BYTES');
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) { index++; continue; }
    if (source.startsWith('--', index)) {
      index = source.indexOf('\n', index + 2); if (index < 0) break; continue;
    }
    if (source.startsWith('/*', index)) {
      let depth = 1; index += 2;
      while (index < source.length && depth) {
        if (source.startsWith('/*', index)) { depth++; index += 2; }
        else if (source.startsWith('*/', index)) { depth--; index += 2; }
        else index++;
      }
      if (depth) throw Error('G2_002_SQL_UNTERMINATED_COMMENT');
      continue;
    }
    if ((char === 'E' || char === 'e') && source[index + 1] === "'") {
      const [token, next] = readQuoted(source, index + 1, "'", char); tokens.push(token); index = next; continue;
    }
    if (char === "'" || char === '"') {
      const [token, next] = readQuoted(source, index, char); tokens.push(token); index = next; continue;
    }
    if (char === '$') {
      const match = source.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        const tag = match[0], end = source.indexOf(tag, index + tag.length);
        if (end < 0) throw Error('G2_002_SQL_UNTERMINATED_DOLLAR');
        tokens.push(source.slice(index, end + tag.length)); index = end + tag.length; continue;
      }
    }
    const word = source.slice(index).match(/^[A-Za-z_][A-Za-z0-9_$]*/);
    if (word) { tokens.push(word[0].toLowerCase()); index += word[0].length; continue; }
    const number = source.slice(index).match(/^\d+(?:\.\d+)?/);
    if (number) { tokens.push(number[0]); index += number[0].length; continue; }
    const operator = ['::','<=','>=','<>','!=',':=','||','->>','->'].find(item => source.startsWith(item,index));
    if (operator) { tokens.push(operator); index += operator.length; continue; }
    tokens.push(char); index++;
  }
  return tokens.join('\x1f');
}

export const canonicalSqlHash = source => sha256(canonicalSql(source));

export function validateSemanticFiles(files) {
  const required = ['migration','proof','api','resolvers','postgres_harness','contract'];
  if (required.some(key => typeof files?.[key] !== 'string')) throw Error('G2_002_SEMANTIC_INPUT');
  if (canonicalSqlHash(files.migration) !== EXACT.migration_tokens) throw Error('G2_002_MIGRATION_SEMANTICS');
  if (canonicalSqlHash(files.proof) !== EXACT.proof_tokens) throw Error('G2_002_PROOF_SEMANTICS');
  if (sha256(files.api) !== EXACT.api) throw Error('G2_002_API_SEMANTICS');
  if (sha256(files.resolvers) !== EXACT.resolvers) throw Error('G2_002_RESOLVER_SEMANTICS');
  if (sha256(files.postgres_harness) !== EXACT.postgres_harness) throw Error('G2_002_POSTGRES_HARNESS_SEMANTICS');
  if (sha256(files.contract) !== EXACT.contract) throw Error('G2_002_RUNTIME_CONTRACT_SEMANTICS');
  return true;
}

function sourceManifest(rows) {
  return sha256(rows.map(row => `${row.mode} ${row.bytes} ${row.sha256} ${row.path}\n`).join(''));
}

export function candidateManifestJsonl(rows) {
  return rows.map(row => JSON.stringify({path:row.path,mode:row.mode,bytes:row.bytes,sha256:row.sha256,blob:row.blob}) + '\n').join('');
}

export function validateRuntimeSource(root) {
  const rows = inventory(root);
  if (rows.length !== 440) throw Error('G2_002_RUNTIME_FILE_COUNT');
  const names = new Set(rows.map(row=>row.path));
  if (names.size !== 440 || RUNTIME_ADDITIONS.some(name=>!names.has(name))) throw Error('G2_002_RUNTIME_SCOPE');
  if (RUNTIME_ADDITIONS.some(name=>rows.find(row=>row.path===name).mode !== '644')) throw Error('G2_002_RUNTIME_MODE');
  const sourceRows = rows.filter(row=>!RUNTIME_ADDITIONS.includes(row.path));
  const source = validateInventory(sourceRows);
  if (source.candidate.tree !== SOURCE_TREE || source.candidate.sha256 !== SOURCE_MANIFEST) throw Error('G2_002_RUNTIME_SOURCE_DRIFT');
  const schema = rows.find(row=>row.path==='product-os/tenant/schema.mjs');
  if (schema.sha256 !== PERMISSION_SOURCE_SHA256) throw Error('G2_002_PERMISSION_SOURCE_DRIFT');
  const read = name => fs.readFileSync(path.join(root,name),'utf8');
  validateSemanticFiles({
    migration:read('supabase/migrations/20260926235500_g2_002_tenant_isolation.sql'),
    proof:read('supabase/tests/g2_002_tenant_isolation.sql'),
    api:read('product-os/tenant/api-guard.mjs'),
    resolvers:read('product-os/tenant/postgres-resolvers.mjs'),
    postgres_harness:read('scripts/test-g2-002-postgres.mjs'),
    contract:read('docs/contracts/ARCH-TENANT-RUNTIME.md')
  });
  const jsonl = candidateManifestJsonl(rows);
  return Object.freeze({source:{files:sourceRows.length,tree:source.candidate.tree,manifest:sourceManifest(sourceRows)},
    candidate:{files:rows.length,tree:treeFor(rows),manifest_sha256:sha256(jsonl),manifest_jsonl:jsonl}});
}
