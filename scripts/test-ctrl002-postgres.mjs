import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allowedHosts = new Set(['127.0.0.1', '[::1]']);

const assertSafeTarget = ({ databaseUrl, disposableFlag, isolatedFlag }) => {
  if (!databaseUrl || disposableFlag !== 'YES' || isolatedFlag !== 'YES') {
    throw new Error('Set TEST_DATABASE_URL plus CTRL002_DISPOSABLE_DATABASE=YES and CTRL002_ISOLATED_CLUSTER=YES.');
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
    throw new Error('Refusing a non-loopback database host.');
  }
  if (parsedUrl.port !== '5432') {
    throw new Error('Refusing a database URL without explicit port 5432.');
  }
  if (parsedUrl.username !== 'postgres' || parsedUrl.password) {
    throw new Error('Refusing unexpected or password-bearing database credentials.');
  }
  if (parsedUrl.search || parsedUrl.hash) {
    throw new Error('Refusing database URL query parameters or fragments.');
  }
  let databaseName;
  try {
    databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Refusing invalid database-name encoding.');
  }
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(databaseName)
    || !/(^|[-_])(ctrl002|test|ci|scratch|disposable)([-_]|$)/i.test(databaseName)) {
    throw new Error('Refusing a database name outside the bounded disposable CTRL-002 format.');
  }
  return { parsedUrl, databaseName };
};

const stdoutHasExactMarker = (stdout, marker) => stdout
  .split(/\r?\n/)
  .some((line) => line.trim() === marker);

const extractFingerprint = (stdout) => {
  const matches = stdout.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^ctrl002-catalog-fingerprint:[0-9a-f]{64}$/.test(line));
  if (matches.length !== 1) {
    throw new Error(`Expected one exact CTRL-002 fingerprint; observed ${matches.length}.`);
  }
  return matches[0].slice('ctrl002-catalog-fingerprint:'.length);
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

const runGuardSelfTest = () => {
  const accepted = [
    'postgresql://postgres@127.0.0.1:5432/ctrl002_ci',
    'postgres://postgres@[::1]:5432/disposable_ctrl002'
  ];
  for (const databaseUrl of accepted) {
    assertSafeTarget({ databaseUrl, disposableFlag: 'YES', isolatedFlag: 'YES' });
  }
  const passwordUrl = new URL(accepted[0]);
  passwordUrl.password = 'not-admitted';
  const rejected = [
    {},
    { databaseUrl: accepted[0], disposableFlag: 'NO', isolatedFlag: 'YES' },
    { databaseUrl: accepted[0], disposableFlag: 'YES', isolatedFlag: 'NO' },
    { databaseUrl: 'https://127.0.0.1:5432/ctrl002_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@localhost:5432/ctrl002_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@192.0.2.1:5432/ctrl002_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://operator@127.0.0.1:5432/ctrl002_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: passwordUrl.href, disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1/ctrl002_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5433/ctrl002_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/veroxa', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl002_ci?sslmode=disable', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl002_ci#fragment', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl002_ci%2Fother', disposableFlag: 'YES', isolatedFlag: 'YES' }
  ];
  for (const candidate of rejected) {
    let refused = false;
    try {
      assertSafeTarget(candidate);
    } catch {
      refused = true;
    }
    if (!refused) throw new Error(`CTRL-002 runner guard accepted ${candidate.databaseUrl ?? '(missing URL)'}`);
  }
  if (!stdoutHasExactMarker(' ctrl002-bootstrap-ok \n', 'ctrl002-bootstrap-ok')
    || stdoutHasExactMarker('not-ctrl002-bootstrap-ok\n', 'ctrl002-bootstrap-ok')) {
    throw new Error('Exact CTRL-002 marker guard failed.');
  }
  const fingerprint = 'a'.repeat(64);
  if (extractFingerprint(`ctrl002-catalog-fingerprint:${fingerprint}\n`) !== fingerprint) {
    throw new Error('Exact CTRL-002 fingerprint parser failed.');
  }
  const sanitized = buildChildEnv({ PATH: '/test/bin', PGPASSWORD: 'not-admitted' });
  if (sanitized.PGPASSWORD || sanitized.PSQLRC !== '/dev/null'
    || sanitized.PGCONNECT_TIMEOUT !== '5' || sanitized.PATH !== '/test/bin') {
    throw new Error('CTRL-002 PostgreSQL environment sanitization failed.');
  }
  console.log(JSON.stringify({
    status: 'CTRL002_RUNNER_GUARD_PASS',
    accepted_cases: accepted.length,
    rejected_cases: rejected.length,
    exact_output_cases: 4,
    environment_sanitization_cases: 1
  }, null, 2));
};

if (Number.parseInt(process.versions.node.split('.')[0], 10) !== 24) {
  throw new Error(`Node 24 is required; observed ${process.versions.node}`);
}
if (process.argv.includes('--self-test-target-safety')) {
  runGuardSelfTest();
  process.exit(0);
}

const databaseUrl = process.env.TEST_DATABASE_URL;
assertSafeTarget({
  databaseUrl,
  disposableFlag: process.env.CTRL002_DISPOSABLE_DATABASE,
  isolatedFlag: process.env.CTRL002_ISOLATED_CLUSTER
});
const childEnv = buildChildEnv(process.env);
const psqlVersion = spawnSync('psql', ['--version'], {
  encoding: 'utf8', env: childEnv, timeout: 5000
});
if (psqlVersion.error || psqlVersion.status !== 0) {
  throw new Error('psql is required for CTRL-002 PostgreSQL integration tests.');
}

const ctrl001MigrationPath = resolve(root, 'db/migrations/001_build_control_ctrl001.sql');
const ctrl002MigrationPath = resolve(root, 'db/migrations/002_build_control_program_dag.sql');
const bootstrapPath = resolve(root, 'db/bootstrap/bootstrap_ctrl002.psql');
const ctrl001MigrationSha256 = createHash('sha256')
  .update(await readFile(ctrl001MigrationPath)).digest('hex');
const ctrl002MigrationSha256 = createHash('sha256')
  .update(await readFile(ctrl002MigrationPath)).digest('hex');

const psqlArgs = (file, variables = {}) => {
  const args = ['-X', '--set', 'ON_ERROR_STOP=1', '--dbname', databaseUrl];
  for (const [name, value] of Object.entries(variables)) {
    args.push('--set', `${name}=${value}`);
  }
  args.push('--file', file);
  return args;
};

const runSync = (file, { variables = {}, marker, expectFailure } = {}) => {
  const result = spawnSync('psql', psqlArgs(file, variables), {
    cwd: root,
    encoding: 'utf8',
    env: childEnv,
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.error?.code === 'ETIMEDOUT') throw new Error(`psql timed out: ${file}`);
  const succeeded = !result.error && result.status === 0;
  if (expectFailure) {
    if (succeeded || !expectFailure.test(result.stderr ?? '')) {
      throw new Error(`Expected failure ${expectFailure} from ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-2000)}`);
    }
  } else if (!succeeded || (marker && !stdoutHasExactMarker(result.stdout, marker))) {
    throw new Error(`CTRL-002 phase failed or omitted ${marker ?? '(marker)'}: ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-3000)}`);
  }
  return result;
};

const fingerprint = () => extractFingerprint(
  runSync(resolve(root, 'db/tests/ctrl002_catalog_fingerprint.sql')).stdout
);

runSync(resolve(root, 'db/tests/pre_ctrl002_absent.sql'), {
  marker: 'ctrl002-clean'
});
const beforeFailure = fingerprint();
runSync(bootstrapPath, {
  variables: {
    ctrl001_migration_sha256: ctrl001MigrationSha256,
    ctrl002_migration_sha256: ctrl002MigrationSha256,
    ctrl002_test_fail_after_migration: '1'
  },
  expectFailure: /22012.*division by zero|division by zero.*22012/is
});
runSync(resolve(root, 'db/tests/post_ctrl002_failure_absent.sql'), {
  marker: 'ctrl002-rollback-clean'
});
const afterFailure = fingerprint();
if (beforeFailure !== afterFailure) {
  throw new Error('Injected CTRL-002 failure changed the catalog fingerprint.');
}

const bootstrapVariables = {
  ctrl001_migration_sha256: ctrl001MigrationSha256,
  ctrl002_migration_sha256: ctrl002MigrationSha256,
  ctrl002_test_fail_after_migration: '0'
};
runSync(bootstrapPath, {
  variables: bootstrapVariables,
  marker: 'ctrl002-bootstrap-ok'
});
const beforeRerun = fingerprint();
runSync(bootstrapPath, {
  variables: bootstrapVariables,
  marker: 'ctrl002-bootstrap-ok'
});
const afterRerun = fingerprint();
if (beforeRerun !== afterRerun) {
  throw new Error('Matching-checksum CTRL-002 rerun changed the catalog fingerprint.');
}

runSync(resolve(root, 'db/tests/ctrl002_bootstrap_readback.sql'), {
  variables: { ctrl002_migration_sha256: ctrl002MigrationSha256 },
  marker: 'ctrl002-bootstrap-readback-ok'
});
runSync(resolve(root, 'db/tests/002_ctrl002.sql'), {
  marker: 'ctrl002-sql-tests-ok'
});

console.log(JSON.stringify({
  status: 'CTRL002_POSTGRES_TESTS_PASS_CANDIDATE_ONLY',
  postgres_client: psqlVersion.stdout.trim(),
  ctrl001_migration_sha256: ctrl001MigrationSha256,
  ctrl002_migration_sha256: ctrl002MigrationSha256,
  ctrl001_regression_precondition: 'test-verified-by-prior-workflow-step',
  migration_failure_rollback: 'test-verified',
  matching_checksum_rerun: 'test-verified',
  finite_program_gate_task_records: 'test-verified',
  active_wave_control_epoch: 'test-verified',
  dependency_dag_and_cycle_rejection: 'test-verified',
  missing_dependency_rejection: 'test-verified',
  headless_task_activation_rejection: 'test-verified',
  headless_dependency_admission_rejection: 'test-verified',
  versionless_gate_exit_coverage_rejection: 'test-verified',
  version_one_nonplanned_task_rejection: 'test-verified',
  missing_predecessor_head_fail_closed: 'test-verified',
  incomplete_graph_closeout_rejection: 'test-verified',
  deterministic_primary_next_rollback_preservation: 'test-verified',
  bootstrap_pass_exception: 'absent-test-verified',
  duplicate_intent_rejection: 'test-verified',
  complete_gate_exit_coverage: 'test-verified',
  stale_wave_rejection: 'test-verified',
  immutable_supersession: 'test-verified',
  irreversible_historical_wave_freeze: 'test-verified',
  owner_role_priority_zero_bypass_rejection: 'test-verified',
  owner_dependency_delete_rejection: 'test-verified',
  owner_priority_injection_rejection: 'test-verified',
  owner_coverage_ddl_rejection: 'test-verified',
  terminal_supersession_graph_non_reopening: 'test-verified',
  strictly_newer_successor_wave_epoch: 'test-verified',
  deterministic_starvation_safe_ordering: 'test-verified',
  guardian_atomic_pass_boundary: 'test-verified',
  owner_role_postgresql17_fk_key_share_path: 'test-verified',
  owner_direct_evidence_pass_rejection: 'test-verified',
  owner_support_row_forgery_rejection: 'test-verified',
  owner_record_ledger_monotonicity_rejection: 'test-verified',
  owner_revocation_path_foundation_rejection: 'test-verified',
  owner_forged_authorization_rejection: 'test-verified',
  malformed_pass_dependency_rejection: 'test-verified',
  authorization_omission_rollback: 'test-verified',
  evidence_omission_rollback: 'test-verified',
  lock_release_omission_rollback: 'test-verified',
  current_state_invalidation_omission_rollback: 'test-verified',
  transition_event_omission_rollback: 'test-verified',
  outbox_omission_rollback: 'test-verified',
  exact_authorization_binding: 'test-verified',
  canonical_pass_bundle: 'test-verified',
  exact_successor_projection: 'test-verified',
  fanin_successor_projection: 'test-verified',
  future_eligible_after_projection: 'test-verified',
  historical_false_projection_replay: 'test-verified',
  interrupted_atomic_closeout_rollback: 'test-verified',
  idempotent_replay_after_successor_advance: 'test-verified',
  boot_route_bypass_rejection: 'test-verified',
  late_lock_rejection: 'test-verified',
  ctrl001_atomic_closeout_and_ctrl002_eligibility: 'test-verified',
  ctrl002_acceptance: 'CANDIDATE ONLY: independent exact-head verification remains required'
}, null, 2));
