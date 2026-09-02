import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allowedHosts = new Set(['127.0.0.1', '[::1]']);

const assertSafeTarget = ({ databaseUrl, disposableFlag, isolatedFlag }) => {
  if (!databaseUrl || disposableFlag !== 'YES' || isolatedFlag !== 'YES') {
    throw new Error('Set TEST_DATABASE_URL plus both CTRL001_DISPOSABLE_DATABASE=YES and CTRL001_ISOLATED_CLUSTER=YES.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) {
    throw new Error('Refusing a non-PostgreSQL TEST_DATABASE_URL.');
  }
  if (!allowedHosts.has(parsedUrl.hostname)) {
    throw new Error('Refusing a non-loopback database host; use numeric 127.0.0.1 or ::1 only.');
  }
  if (parsedUrl.port !== '5432') {
    throw new Error('Refusing a database URL without the explicit allowed port 5432.');
  }
  if (parsedUrl.password) {
    throw new Error('Refusing a password-bearing database URL because process arguments are observable.');
  }
  if (parsedUrl.username !== 'postgres') {
    throw new Error('Refusing a database URL whose explicit username is not postgres.');
  }
  if (parsedUrl.search) {
    throw new Error('Refusing database URL query parameters because they can change connection behavior.');
  }
  if (parsedUrl.hash) {
    throw new Error('Refusing a database URL fragment.');
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Refusing a database name with invalid percent encoding.');
  }
  if (!databaseName || databaseName.includes('/') || databaseName.includes('\0')) {
    throw new Error('Refusing an empty or multi-segment database name.');
  }
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(databaseName)) {
    throw new Error('Refusing a database name outside the bounded lowercase identifier format.');
  }
  if (!/(^|[-_])(ctrl001|test|ci|scratch|disposable)([-_]|$)/i.test(databaseName)) {
    throw new Error('Refusing database name without a delimited disposable/test marker.');
  }

  return { parsedUrl, databaseName };
};

const assertSafeServiceContainerId = (containerId) => {
  if (!/^[0-9a-f]{64}$/.test(containerId ?? '')) {
    throw new Error('CTRL001_POSTGRES_SERVICE_CONTAINER_ID must be one exact 64-hex service container ID.');
  }
  return containerId;
};

const stdoutHasExactMarker = (stdout, marker) => stdout
  .split(/\r?\n/)
  .some((line) => line.trim() === marker);

const extractExactFingerprint = (stdout) => {
  const matches = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^catalog-fingerprint:[0-9a-f]{64}$/.test(line));
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one canonical catalog fingerprint; observed ${matches.length}.`);
  }
  return matches[0].slice('catalog-fingerprint:'.length);
};

const buildChildEnv = (environment) => {
  const sanitized = Object.fromEntries(
    Object.entries(environment).filter(([name]) => !name.startsWith('PG'))
  );
  sanitized.PSQLRC = '/dev/null';
  sanitized.PGCONNECT_TIMEOUT = '5';
  sanitized.PGOPTIONS = '-c statement_timeout=20000 -c lock_timeout=10000';
  return sanitized;
};

const runTargetSafetySelfTest = () => {
  const accepted = [
    'postgresql://postgres@127.0.0.1:5432/ctrl001_test',
    'postgres://postgres@[::1]:5432/disposable_ctrl001'
  ];
  const passwordBearingUrl = new URL(accepted[0]);
  passwordBearingUrl.password = 'secret';
  for (const databaseUrl of accepted) {
    assertSafeTarget({ databaseUrl, disposableFlag: 'YES', isolatedFlag: 'YES' });
  }

  const rejected = [
    {},
    { databaseUrl: accepted[0], disposableFlag: 'NO', isolatedFlag: 'YES' },
    { databaseUrl: accepted[0], disposableFlag: 'YES', isolatedFlag: 'NO' },
    { databaseUrl: 'https://127.0.0.1:5432/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@db.example.com:5432/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@localhost:5432/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://127.0.0.1:5432/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://operator@127.0.0.1:5432/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:6543/ctrl001_test', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: passwordBearingUrl.href, disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl001_test?sslmode=disable', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl001_test#fragment', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/veroxa', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl001_test%2Fother', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl001_test%3Dhost%3Ddb.example.com', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl001_test%20host%3Ddb.example.com', disposableFlag: 'YES', isolatedFlag: 'YES' }
  ];
  for (const candidate of rejected) {
    let refused = false;
    try {
      assertSafeTarget(candidate);
    } catch {
      refused = true;
    }
    if (!refused) throw new Error(`Runner guard accepted unsafe target: ${candidate.databaseUrl ?? '(missing URL)'}`);
  }
  const acceptedContainerId = 'a'.repeat(64);
  assertSafeServiceContainerId(acceptedContainerId);
  const rejectedContainerIds = [
    undefined,
    '',
    'a'.repeat(63),
    'a'.repeat(65),
    'g'.repeat(64),
    `${'a'.repeat(64)} --privileged`
  ];
  for (const containerId of rejectedContainerIds) {
    let refused = false;
    try {
      assertSafeServiceContainerId(containerId);
    } catch {
      refused = true;
    }
    if (!refused) throw new Error(`Runner guard accepted unsafe service container ID: ${containerId}`);
  }
  if (!stdoutHasExactMarker(' clean \n', 'clean')
    || stdoutHasExactMarker('not_clean\n', 'clean')
    || stdoutHasExactMarker('prefix-clean-suffix\n', 'clean')) {
    throw new Error('Exact marker matching self-test failed.');
  }
  const expectedFingerprint = 'a'.repeat(64);
  if (extractExactFingerprint(`catalog-fingerprint:${expectedFingerprint}\n`) !== expectedFingerprint) {
    throw new Error('Canonical fingerprint extraction self-test failed.');
  }
  for (const unsafeOutput of [
    `prefix-catalog-fingerprint:${expectedFingerprint}\n`,
    `catalog-fingerprint:${'a'.repeat(32)}\n`,
    `catalog-fingerprint:${expectedFingerprint}\ncatalog-fingerprint:${expectedFingerprint}\n`
  ]) {
    let refused = false;
    try {
      extractExactFingerprint(unsafeOutput);
    } catch {
      refused = true;
    }
    if (!refused) throw new Error('Fingerprint parser accepted ambiguous or inexact output.');
  }
  const sanitized = buildChildEnv({
    PATH: '/test/bin',
    PGPASSWORD: 'must-not-survive',
    PGSERVICE: 'must-not-survive',
    PSQLRC: 'must-not-survive'
  });
  if (sanitized.PGPASSWORD || sanitized.PGSERVICE
    || sanitized.PSQLRC !== '/dev/null'
    || sanitized.PGCONNECT_TIMEOUT !== '5'
    || sanitized.PGOPTIONS !== '-c statement_timeout=20000 -c lock_timeout=10000'
    || sanitized.PATH !== '/test/bin') {
    throw new Error('Inherited PostgreSQL environment sanitization self-test failed.');
  }

  console.log(JSON.stringify({
    status: 'RUNNER_GUARD_SELF_TEST_PASS_NOT_CTRL001_PASS',
    accepted_cases: accepted.length,
    rejected_cases: rejected.length,
    accepted_service_container_ids: 1,
    rejected_service_container_ids: rejectedContainerIds.length,
    exact_marker_cases: 7,
    environment_sanitization_cases: 1,
    ctrl001_acceptance: 'NO-PASS: this offline guard test does not execute PostgreSQL'
  }, null, 2));
};

if (Number.parseInt(process.versions.node.split('.')[0], 10) !== 24) {
  throw new Error(`Node 24 is required; observed ${process.versions.node}`);
}
if (process.argv.includes('--self-test-target-safety')) {
  runTargetSafetySelfTest();
  process.exit(0);
}

const databaseUrl = process.env.TEST_DATABASE_URL;
const { parsedUrl, databaseName } = assertSafeTarget({
  databaseUrl,
  disposableFlag: process.env.CTRL001_DISPOSABLE_DATABASE,
  isolatedFlag: process.env.CTRL001_ISOLATED_CLUSTER
});
const serviceContainerId = assertSafeServiceContainerId(
  process.env.CTRL001_POSTGRES_SERVICE_CONTAINER_ID
);
const restoreDatabaseName = 'ctrl001_ci_restore';
const restoreUrlObject = new URL(parsedUrl.href);
restoreUrlObject.pathname = `/${restoreDatabaseName}`;
const restoreDatabaseUrl = restoreUrlObject.href;
assertSafeTarget({
  databaseUrl: restoreDatabaseUrl,
  disposableFlag: process.env.CTRL001_DISPOSABLE_DATABASE,
  isolatedFlag: process.env.CTRL001_ISOLATED_CLUSTER
});

const childEnv = buildChildEnv(process.env);

const psqlVersion = spawnSync('psql', ['--version'], {
  encoding: 'utf8', env: childEnv, timeout: 5000
});
if (psqlVersion.error || psqlVersion.status !== 0) {
  throw new Error('psql is required for PostgreSQL integration tests.');
}

const runDockerSync = (commandArgs, { timeout = 30000 } = {}) => {
  const result = spawnSync('docker', ['exec', serviceContainerId, ...commandArgs], {
    cwd: root,
    encoding: 'utf8',
    env: childEnv,
    timeout,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.error?.code === 'ETIMEDOUT') {
    throw new Error(`PostgreSQL 17 service command timed out: ${commandArgs[0]}`);
  }
  if (result.error || result.status !== 0) {
    throw new Error(`PostgreSQL 17 service command failed: ${commandArgs[0]}; exit=${result.status}; stderr=${result.stderr?.slice(-2000)}`);
  }
  return result;
};

const postgres17Tools = {};
for (const tool of ['pg_dump', 'pg_restore', 'createdb']) {
  const versionResult = runDockerSync([tool, '--version'], { timeout: 5000 });
  const version = versionResult.stdout.trim();
  if (!/\(PostgreSQL\) 17\.\d+(?:\.\d+)?\b/.test(version)) {
    throw new Error(`Exact PostgreSQL 17 ${tool} is required; observed ${version}`);
  }
  postgres17Tools[tool] = version;
}

const migrationPath = resolve(root, 'db/migrations/001_build_control_ctrl001.sql');
const bootstrapPath = resolve(root, 'db/bootstrap/bootstrap_ctrl001.psql');
const migrationSha256 = createHash('sha256').update(await readFile(migrationPath)).digest('hex');

const psqlArgs = (file, variables = {}, targetDatabaseUrl = databaseUrl) => {
  const args = ['-X', '--set', 'ON_ERROR_STOP=1', '--dbname', targetDatabaseUrl];
  for (const [name, value] of Object.entries(variables)) args.push('--set', `${name}=${value}`);
  args.push('--file', file);
  return args;
};

const runSync = (file, {
  variables = {}, marker, expectFailure, targetDatabaseUrl = databaseUrl
} = {}) => {
  const result = spawnSync('psql', psqlArgs(file, variables, targetDatabaseUrl), {
    cwd: root, encoding: 'utf8', env: childEnv, timeout: 30000
  });
  if (result.error?.code === 'ETIMEDOUT') throw new Error(`psql timed out: ${file}`);
  const succeeded = !result.error && result.status === 0;
  if (expectFailure) {
    if (succeeded || !expectFailure.test(result.stderr ?? '')) {
      throw new Error(`Expected exact failure ${expectFailure} from ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-2000)}`);
    }
  } else if (!succeeded || (marker && !stdoutHasExactMarker(result.stdout, marker))) {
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

const fingerprint = (includeBuildControlData = false, targetDatabaseUrl = databaseUrl) => {
  const result = runSync(resolve(root, 'db/tests/catalog_fingerprint.sql'), {
    variables: { include_build_control_data: includeBuildControlData ? '1' : '0' },
    targetDatabaseUrl
  });
  return extractExactFingerprint(result.stdout);
};

runSync(resolve(root, 'db/tests/pre_bootstrap_absent.sql'), { marker: 'clean' });
const beforeFailure = fingerprint(false);
runSync(bootstrapPath, {
  variables: { migration_sha256: migrationSha256, ctrl001_test_fail_after_migration: '1' },
  expectFailure: /22012.*division by zero|division by zero.*22012/is
});
runSync(resolve(root, 'db/tests/post_failure_absent.sql'), { marker: 'rollback-clean' });
const afterFailure = fingerprint(false);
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
if (bootstrapResults.some((result) => result.code !== 0 || !stdoutHasExactMarker(result.stdout, 'ctrl001-bootstrap-ok'))) {
  throw new Error(`Concurrent bootstrap failed: ${bootstrapResults.map((result) => result.stderr.slice(-1000)).join('\n')}`);
}

const beforeRerun = fingerprint(true);
runSync(bootstrapPath, { variables: baseBootstrapVars, marker: 'ctrl001-bootstrap-ok' });
const afterRerun = fingerprint(true);
if (beforeRerun !== afterRerun) throw new Error('Same-checksum rerun changed the catalog or governed data fingerprint.');

runSync(resolve(root, 'db/tests/bootstrap_readback.sql'), {
  variables: { migration_sha256: migrationSha256 }, marker: 'bootstrap-readback-ok'
});
runSync(resolve(root, 'db/tests/001_ctrl001.sql'), { marker: 'ctrl001-sql-tests-ok' });
runSync(resolve(root, 'db/tests/concurrency_setup.sql'), { marker: 'concurrency-setup-ok' });

const contenders = await Promise.all([
  runAsync(resolve(root, 'db/tests/concurrency_contender_a.sql')),
  runAsync(resolve(root, 'db/tests/concurrency_contender_b.sql'))
]);
const winners = contenders.filter((result) => result.code === 0 && (
  stdoutHasExactMarker(result.stdout, 'concurrency-contender-a-ok')
  || stdoutHasExactMarker(result.stdout, 'concurrency-contender-b-ok')
));
const losers = contenders.filter((result) => result.code !== 0 && /40001.*must supersede head|must supersede head.*40001/is.test(result.stderr));
if (winners.length !== 1 || losers.length !== 1) {
  throw new Error(`Expected exact one-winner/40001-loser proof; exits=${contenders.map((result) => result.code).join(',')}`);
}
runSync(resolve(root, 'db/tests/concurrency_verify.sql'), { marker: 'concurrency-one-winner-ok' });

const sourceBackupFingerprint = fingerprint(true);
const backupPath = '/tmp/ctrl001-build-control.dump';
runDockerSync([
  'pg_dump',
  '--host', '127.0.0.1',
  '--port', '5432',
  '--username', 'postgres',
  '--no-password',
  '--dbname', databaseName,
  '--format', 'custom',
  '--schema', 'build_control',
  '--file', backupPath
], { timeout: 30000 });

const archiveSizeResult = runDockerSync(['stat', '-c', '%s', backupPath], { timeout: 5000 });
const archiveSizeText = archiveSizeResult.stdout.trim();
if (!/^[1-9][0-9]*$/.test(archiveSizeText)) {
  throw new Error(`Backup archive size output was malformed: ${archiveSizeText}`);
}
const archiveBytes = Number(archiveSizeText);
if (!Number.isSafeInteger(archiveBytes) || archiveBytes < 1 || archiveBytes > 8 * 1024 * 1024) {
  throw new Error(`Backup archive size is outside the bounded proof limit: ${archiveSizeText}`);
}
const archiveHashResult = runDockerSync(['sha256sum', backupPath], { timeout: 5000 });
const archiveSha256 = archiveHashResult.stdout.trim()
  .match(/^([0-9a-f]{64})[ \t]+\/tmp\/ctrl001-build-control\.dump$/)?.[1];
if (!archiveSha256) throw new Error('Backup archive SHA-256 output was missing or malformed.');

runDockerSync([
  'createdb',
  '--host', '127.0.0.1',
  '--port', '5432',
  '--username', 'postgres',
  '--no-password',
  '--maintenance-db', 'postgres',
  '--template', 'template0',
  restoreDatabaseName
], { timeout: 10000 });
runDockerSync([
  'pg_restore',
  '--host', '127.0.0.1',
  '--port', '5432',
  '--username', 'postgres',
  '--no-password',
  '--dbname', restoreDatabaseName,
  '--exit-on-error',
  '--single-transaction',
  backupPath
], { timeout: 30000 });

runSync(resolve(root, 'db/tests/bootstrap_readback.sql'), {
  variables: {
    migration_sha256: migrationSha256,
    expect_empty_event_stream: '0'
  },
  marker: 'bootstrap-readback-ok',
  targetDatabaseUrl: restoreDatabaseUrl
});
runSync(resolve(root, 'db/tests/backup_restore_readback.sql'), {
  variables: { migration_sha256: migrationSha256 },
  marker: 'backup-restore-readback-ok',
  targetDatabaseUrl: restoreDatabaseUrl
});
const restoredBackupFingerprint = fingerprint(true, restoreDatabaseUrl);
if (sourceBackupFingerprint !== restoredBackupFingerprint) {
  throw new Error('Restored Build OS catalog/data fingerprint differs from the source database.');
}

console.log(JSON.stringify({
  status: 'POSTGRES_TESTS_PASS_NOT_CTRL001_PASS',
  postgres_client: psqlVersion.stdout.trim(),
  migration_sha256: migrationSha256,
  failure_rollback: 'test-verified',
  concurrent_bootstrap: 'test-verified',
  specified_rerun: 'test-verified',
  schema_unit_permission_abuse_readback: 'test-verified',
  concurrent_append_one_winner: 'test-verified',
  build_event_outbox: 'test-verified',
  synthetic_backup_restore: 'test-verified',
  postgres17_backup_tools: postgres17Tools,
  backup_archive_bytes: archiveBytes,
  backup_archive_sha256: archiveSha256,
  source_catalog_data_sha256: sourceBackupFingerprint,
  restored_catalog_data_sha256: restoredBackupFingerprint,
  ctrl001_acceptance: 'NO-PASS: semantic no-secret/no-Product-data proof and governing Gate 0/FD-004 records remain unverified'
}, null, 2));
