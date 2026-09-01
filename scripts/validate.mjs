import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const requiredFiles = [
  'db/migrations/001_build_control_ctrl001.sql',
  'db/bootstrap/bootstrap_ctrl001.psql',
  'db/tests/001_ctrl001.sql',
  'db/tests/pre_bootstrap_absent.sql',
  'db/tests/post_failure_absent.sql',
  'db/tests/bootstrap_readback.sql',
  'db/tests/catalog_fingerprint.sql',
  'db/tests/concurrency_setup.sql',
  'db/tests/concurrency_contender.sql',
  'db/tests/concurrency_contender_a.sql',
  'db/tests/concurrency_contender_b.sql',
  'db/tests/concurrency_verify.sql',
  'ci/drafts/ctrl001.github-actions.yml',
  'package.json',
  'package-lock.json',
  'README.md'
];

const failures = [];
const warnings = [];
const pass = (condition, message) => {
  if (!condition) failures.push(message);
};

const major = Number.parseInt(process.versions.node.split('.')[0], 10);
pass(major === 24, `Node 24 is required; observed ${process.versions.node}`);

const files = new Map();
for (const relativePath of requiredFiles) {
  try {
    files.set(relativePath, await readFile(resolve(root, relativePath), 'utf8'));
  } catch (error) {
    failures.push(`missing or unreadable ${relativePath}: ${error.message}`);
  }
}

const migration = files.get('db/migrations/001_build_control_ctrl001.sql') ?? '';
const bootstrap = files.get('db/bootstrap/bootstrap_ctrl001.psql') ?? '';
const tests = files.get('db/tests/001_ctrl001.sql') ?? '';
const workflow = files.get('ci/drafts/ctrl001.github-actions.yml') ?? '';
const packageJson = JSON.parse(files.get('package.json') ?? '{}');
const packageLock = JSON.parse(files.get('package-lock.json') ?? '{}');

for (const fragment of [
  'CREATE TYPE build_control.owner_kind',
  'CREATE TYPE build_control.record_kind',
  'CREATE TYPE build_control.record_status',
  'CREATE TABLE build_control.control_owners',
  'CREATE TABLE build_control.record_identities',
  'CREATE TABLE build_control.record_versions',
  'CREATE VIEW build_control.record_heads',
  'CREATE FUNCTION build_control.append_record',
  'CREATE FUNCTION build_control.register_owner',
  'SECURITY DEFINER',
  'SET search_path = pg_catalog, build_control',
  'pg_advisory_xact_lock',
  'supersedes_version = version - 1',
  'payload_has_forbidden_key',
  'payload_has_secret_value',
  'previous_record_sha256',
  'record_sha256',
  'assert_exact_record_ref',
  'validate_rfc3339_timestamp',
  'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM PUBLIC',
  'ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_build_owner',
  'BEFORE UPDATE OR DELETE OR TRUNCATE'
]) {
  pass(migration.includes(fragment), `migration is missing required control: ${fragment}`);
}

for (const kind of [
  'program',
  'gate',
  'requirement',
  'architecture_contract',
  'current_state',
  'evidence',
  'authorization',
  'decision'
]) {
  pass(migration.includes(`'${kind}'`), `record kind is missing: ${kind}`);
  pass(tests.includes(`'${kind}'`), `SQL fixture is missing record kind: ${kind}`);
}

pass(!/ON\s+DELETE\s+CASCADE/i.test(migration), 'cascade deletes are forbidden');
pass(!/GRANT EXECUTE ON FUNCTION build_control\.append_record\([\s\S]*?TO veroxa_build_writer;/i.test(migration),
  'runtime writer must not receive append authority in CTRL-001');
pass(!/^\s*(password|passwd|secret|api_?key|access_?token|refresh_?token|client_?secret|tenant_?id|restaurant_?id)\s+/gim.test(migration),
  'migration defines a forbidden secret or Product tenant column');

const functionBlocks = [...migration.matchAll(
  /CREATE FUNCTION\s+build_control\.([a-z0-9_]+)\([\s\S]*?\n\$function\$;/gi
)];
for (const match of functionBlocks) {
  pass(match[0].includes('SET search_path = pg_catalog, build_control'),
    `function ${match[1]} lacks a fixed search_path`);
}

for (const fragment of [
  '\\set ON_ERROR_STOP on',
  'BEGIN;',
  'pg_advisory_xact_lock',
  "migration_id = '001_build_control_ctrl001'",
  "checksum_sha256 = :'migration_sha256'",
  '\\ir ../migrations/001_build_control_ctrl001.sql',
  'intentional_ctrl001_bootstrap_failure',
  'COMMIT;'
]) {
  pass(bootstrap.includes(fragment), `bootstrap is missing required control: ${fragment}`);
}

for (const fragment of [
  'append-only',
  'forbidden secret or Product identifier',
  'permission denied',
  'veroxa_build_owner',
  'confdeltype',
  'aclexplode',
  'payload_sha256',
  'ROLLBACK;'
]) {
  pass(tests.includes(fragment), `SQL tests are missing required abuse/readback proof: ${fragment}`);
}

const usesLines = workflow.match(/^\s*-?\s*uses:\s*\S+/gm) ?? [];
pass(usesLines.length >= 2, 'workflow must use pinned checkout and setup-node actions');
for (const line of usesLines) {
  pass(/@[0-9a-f]{40}(?:\s|$)/i.test(line), `workflow action is not pinned to a full SHA: ${line.trim()}`);
}
pass(/image:\s*postgres:17\.\d+-alpine[^\s]*@sha256:[0-9a-f]{64}/i.test(workflow),
  'workflow PostgreSQL service must pin the PostgreSQL 17 minor tag and immutable manifest digest');
pass(workflow.includes('permissions:\n  contents: read'), 'workflow permissions must be read-only');
pass(!/pull_request_target\s*:/i.test(workflow), 'pull_request_target is forbidden');
pass(workflow.includes('persist-credentials: false'), 'checkout must not persist repository credentials');
pass(workflow.includes('CTRL001_ISOLATED_CLUSTER: "YES"'), 'workflow must mark its database cluster isolated');

pass(packageJson.private === true, 'package must remain private/non-publishable');
pass(packageJson.engines?.node === '>=24 <25', 'package must pin the Node 24 major');
pass(!packageJson.dependencies && !packageJson.devDependencies, 'validation layer must have no dependencies');
pass(Object.keys(packageLock.packages ?? {}).length === 1, 'lockfile must contain only the root package');

for (const relativePath of ['scripts/validate.mjs', 'scripts/test-postgres.mjs']) {
  let source = '';
  try {
    source = await readFile(resolve(root, relativePath), 'utf8');
  } catch (error) {
    failures.push(`missing or unreadable ${relativePath}: ${error.message}`);
    continue;
  }
  const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
  pass(imports.every((specifier) => specifier.startsWith('node:')),
    `${relativePath} imports a non-built-in dependency`);
  pass(!/\bexec(?:Sync)?\s*\(/.test(source),
    `${relativePath} must not invoke a shell through exec/execSync`);
}

for (const [relativePath, contents] of files) {
  const tags = contents.match(/\$[A-Za-z_][A-Za-z0-9_]*\$/g) ?? [];
  const counts = new Map();
  for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  for (const [tag, count] of counts) {
    pass(count % 2 === 0, `${relativePath} has an unbalanced SQL dollar tag ${tag}`);
  }
}

const migrationSha256 = createHash('sha256').update(migration).digest('hex');
if (failures.length > 0) {
  console.error(JSON.stringify({ status: 'FAIL', failures, warnings }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'STATIC_LINT_PASS_NOT_CTRL001_PASS',
  node: process.versions.node,
  files_checked: requiredFiles.length,
  migration_sha256: migrationSha256,
  warnings,
  ctrl001_acceptance: 'NO-PASS: PostgreSQL execution and semantic no-secret/no-Product-data proof remain unverified'
}, null, 2));
