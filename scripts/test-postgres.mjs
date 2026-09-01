import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const databaseUrl = process.env.TEST_DATABASE_URL;

if (Number.parseInt(process.versions.node.split('.')[0], 10) !== 24) {
  throw new Error(`Node 24 is required; observed ${process.versions.node}`);
}
if (!databaseUrl
  || process.env.CTRL001_DISPOSABLE_DATABASE !== 'YES'
  || process.env.CTRL001_ISOLATED_CLUSTER !== 'YES') {
  throw new Error('Set TEST_DATABASE_URL plus both CTRL001_DISPOSABLE_DATABASE=YES and CTRL001_ISOLATED_CLUSTER=YES.');
}

const parsedUrl = new URL(databaseUrl);
const databaseName = parsedUrl.pathname.replace(/^\//, '');
if (!/(^|[-_])(ctrl001|test|ci|scratch|disposable)([-_]|$)/i.test(databaseName)) {
  throw new Error('Refusing database name without a delimited disposable/test marker.');
}
if (parsedUrl.password) {
  throw new Error('Refusing a password-bearing database URL because process arguments are observable.');
}

const childEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('PG'))
);
childEnv.PSQLRC = '/dev/null';
childEnv.PGCONNECT_TIMEOUT = '5';
childEnv.PGOPTIONS = '-c statement_timeout=20000 -c lock_timeout=10000';

const psqlVersion = spawnSync('psql', ['--version'], {
  encoding: 'utf8', env: childEnv, timeout: 5000
});
if (psqlVersion.error || psqlVersion.status !== 0) {
  throw new Error('psql is required for PostgreSQL integration tests.');
}

const migrationPath = resolve(root, 'db/migrations/001_build_control_ctrl001.sql');
const bootstrapPath = resolve(root, 'db/bootstrap/bootstrap_ctrl001.psql');
const migrationSha256 = createHash('sha256').update(await readFile(migrationPath)).digest('hex');

const psqlArgs = (file, variables = {}) => {
  const args = ['-X', '--set', 'ON_ERROR_STOP=1', '--dbname', databaseUrl];
  for (const [name, value] of Object.entries(variables)) args.push('--set', `${name}=${value}`);
  args.push('--file', file);
  return args;
};

const runSync = (file, { variables = {}, marker, expectFailure } = {}) => {
  const result = spawnSync('psql', psqlArgs(file, variables), {
    cwd: root, encoding: 'utf8', env: childEnv, timeout: 30000
  });
  if (result.error?.code === 'ETIMEDOUT') throw new Error(`psql timed out: ${file}`);
  const succeeded = !result.error && result.status === 0;
  if (expectFailure) {
    if (succeeded || !expectFailure.test(result.stderr ?? '')) {
      throw new Error(`Expected exact failure ${expectFailure} from ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-2000)}`);
    }
  } else if (!succeeded || (marker && !result.stdout.includes(marker))) {
    throw new Error(`Phase failed or omitted marker ${marker ?? '(none)'}: ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-2000)}`);
  }
  return result;
};

const runAsync = (file, variables = {}) => new Promise((resolvePromise, rejectPromise) => {
  const child = spawn('psql', psqlArgs(file, variables), {
    cwd: root, env: childEnv, stdio: ['ignore', 'pipe', 'pipe']
  });
  const stdout = [];
  const stderr = [];
  const timeout = setTimeout(() => {
    child.kill('SIGTERM');
    rejectPromise(new Error(`psql timed out: ${file}`));
  }, 30000);
  child.stdout.on('data', (chunk) => stdout.push(chunk));
  child.stderr.on('data', (chunk) => stderr.push(chunk));
  child.on('error', (error) => {
    clearTimeout(timeout);
    rejectPromise(error);
  });
  child.on('close', (code) => {
    clearTimeout(timeout);
    resolvePromise({
      code,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8')
    });
  });
});

const fingerprint = () => {
  const result = runSync(resolve(root, 'db/tests/catalog_fingerprint.sql'), {
    marker: 'catalog-fingerprint:'
  });
  return result.stdout.match(/catalog-fingerprint:([0-9a-f]{32})/)?.[1];
};

runSync(resolve(root, 'db/tests/pre_bootstrap_absent.sql'), { marker: 'clean' });
const beforeFailure = fingerprint();
runSync(bootstrapPath, {
  variables: { migration_sha256: migrationSha256, ctrl001_test_fail_after_migration: '1' },
  expectFailure: /22012.*division by zero|division by zero.*22012/is
});
runSync(resolve(root, 'db/tests/post_failure_absent.sql'), { marker: 'rollback-clean' });
const afterFailure = fingerprint();
if (!beforeFailure || beforeFailure !== afterFailure) {
  throw new Error('Injected failure changed the schema/role catalog fingerprint.');
}

const baseBootstrapVars = { migration_sha256: migrationSha256, ctrl001_test_fail_after_migration: '0' };
const firstBootstrap = runAsync(bootstrapPath, {
  ...baseBootstrapVars, ctrl001_test_hold_lock_seconds: '1'
});
await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
const secondBootstrap = runAsync(bootstrapPath, {
  ...baseBootstrapVars, ctrl001_test_hold_lock_seconds: '0'
});
const bootstrapResults = await Promise.all([firstBootstrap, secondBootstrap]);
if (bootstrapResults.some((result) => result.code !== 0 || !result.stdout.includes('ctrl001-bootstrap-ok'))) {
  throw new Error(`Concurrent bootstrap failed: ${bootstrapResults.map((result) => result.stderr.slice(-1000)).join('\n')}`);
}

const beforeRerun = fingerprint();
runSync(bootstrapPath, { variables: baseBootstrapVars, marker: 'ctrl001-bootstrap-ok' });
const afterRerun = fingerprint();
if (beforeRerun !== afterRerun) throw new Error('Same-checksum rerun changed the catalog fingerprint.');

runSync(resolve(root, 'db/tests/bootstrap_readback.sql'), {
  variables: { migration_sha256: migrationSha256 }, marker: 'bootstrap-readback-ok'
});
runSync(resolve(root, 'db/tests/001_ctrl001.sql'), { marker: 'ctrl001-sql-tests-ok' });
runSync(resolve(root, 'db/tests/concurrency_setup.sql'), { marker: 'concurrency-setup-ok' });

const contenders = await Promise.all([
  runAsync(resolve(root, 'db/tests/concurrency_contender_a.sql')),
  runAsync(resolve(root, 'db/tests/concurrency_contender_b.sql'))
]);
const winners = contenders.filter((result) => result.code === 0 && /concurrency-contender-[ab]-ok/i.test(result.stdout));
const losers = contenders.filter((result) => result.code !== 0 && /40001.*must supersede head|must supersede head.*40001/is.test(result.stderr));
if (winners.length !== 1 || losers.length !== 1) {
  throw new Error(`Expected exact one-winner/40001-loser proof; exits=${contenders.map((result) => result.code).join(',')}`);
}
runSync(resolve(root, 'db/tests/concurrency_verify.sql'), { marker: 'concurrency-one-winner-ok' });

console.log(JSON.stringify({
  status: 'POSTGRES_TESTS_PASS_NOT_CTRL001_PASS',
  postgres_client: psqlVersion.stdout.trim(),
  migration_sha256: migrationSha256,
  failure_rollback: 'test-verified',
  concurrent_bootstrap: 'test-verified',
  specified_rerun: 'test-verified',
  schema_unit_permission_abuse_readback: 'test-verified',
  concurrent_append_one_winner: 'test-verified',
  ctrl001_acceptance: 'NO-PASS: semantic no-secret/no-Product-data proof and governing Gate 0/FD-004 records remain unverified'
}, null, 2));
