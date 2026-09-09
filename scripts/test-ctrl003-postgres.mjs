import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, openSync, closeSync, fsyncSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Direct file descriptors avoid child_process maxBuffer and pipe buffering limits.
// Each call owns an exclusive directory, including concurrent calls and retries.
export const createProcessEvidence = (directory) => {
  const root = resolve(directory);
  mkdirSync(root, { recursive: true });
  const prepare = (command, args, options) => {
    const dir = mkdtempSync(join(root, 'process-'));
    const stdoutPath = join(dir, 'stdout.bin');
    const stderrPath = join(dir, 'stderr.bin');
    const metadataPath = join(dir, 'metadata.json');
    const metadata = {
      schema: 'CTRL003_PROCESS_EVIDENCE/v1', command, args,
      cwd: options.cwd ?? process.cwd(), started_at: new Date().toISOString(),
      timeout_ms: options.timeout ?? null,
      capture_complete: false, state: 'STARTING', stdout_path: stdoutPath,
      stderr_path: stderrPath
    };
    const save = () => writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
    save();
    const descriptors = [];
    try {
      descriptors.push(openSync(stdoutPath, 'wx', 0o600));
      descriptors.push(openSync(stderrPath, 'wx', 0o600));
    } catch (error) {
      for (const fd of descriptors) closeSync(fd);
      metadata.state = 'CAPTURE_SETUP_FAILED';
      metadata.capture_error = { code: error.code ?? null, message: error.message };
      save();
      throw error;
    }
    const finish = (result) => {
      let captureError;
      for (const fd of descriptors) {
        try { fsyncSync(fd); } catch (error) { captureError ??= error; }
        try { closeSync(fd); } catch (error) { captureError ??= error; }
      }
      let stdout = Buffer.alloc(0);
      let stderr = Buffer.alloc(0);
      try {
        stdout = readFileSync(stdoutPath);
        stderr = readFileSync(stderrPath);
      } catch (error) { captureError ??= error; }
      Object.assign(metadata, {
        state: 'CLOSED', finished_at: new Date().toISOString(),
        pid: result.pid ?? null, exit_status: result.status ?? null,
        signal: result.signal ?? null,
        error: result.error ? { code: result.error.code ?? null, message: result.error.message } : null,
        capture_error: captureError ? { code: captureError.code ?? null, message: captureError.message } : null,
        capture_complete: !captureError && !result.error && !result.signal,
        stdout_bytes: stdout.length, stderr_bytes: stderr.length,
        stdout_sha256: createHash('sha256').update(stdout).digest('hex'),
        stderr_sha256: createHash('sha256').update(stderr).digest('hex')
      });
      save();
      if (captureError) throw new Error(`Child output capture failed; evidence=${metadataPath}`, { cause: captureError });
      return {
        ...result, stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8'),
        evidence: metadataPath, captureComplete: metadata.capture_complete
      };
    };
    return { descriptors, finish };
  };
  return {
    root,
    runSync(command, args, options = {}) {
      const capture = prepare(command, args, options);
      let result;
      try {
        result = spawnSync(command, args, {
          ...options, stdio: ['ignore', ...capture.descriptors], killSignal: 'SIGKILL'
        });
      } catch (error) { result = { error, status: null, signal: null }; }
      return capture.finish(result);
    },
    runAsync(command, args, options = {}) {
      const capture = prepare(command, args, options);
      return new Promise((resolvePromise, rejectPromise) => {
        let child;
        let timer;
        let processError;
        try {
          const { timeout, ...spawnOptions } = options;
          child = spawn(command, args, {
            ...spawnOptions, stdio: ['ignore', ...capture.descriptors]
          });
          if (timeout) timer = setTimeout(() => {
            processError = Object.assign(new Error(`Child timed out after ${timeout}ms`), { code: 'ETIMEDOUT' });
            child.kill('SIGKILL');
          }, timeout);
        } catch (error) {
          try { resolvePromise(capture.finish({ error, status: null, signal: null })); }
          catch (captureError) { rejectPromise(captureError); }
          return;
        }
        child.on('error', (error) => { processError ??= error; });
        // Wait for close even on timeout/spawn failure, so evidence precedes rejection.
        child.on('close', (status, signal) => {
          clearTimeout(timer);
          try {
            resolvePromise(capture.finish({ status, signal, error: processError, pid: child.pid }));
          } catch (error) { rejectPromise(error); }
        });
      });
    }
  };
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allowedHosts = new Set(['127.0.0.1', '[::1]']);

const assertSafeTarget = ({ databaseUrl, disposableFlag, isolatedFlag }) => {
  if (!databaseUrl || disposableFlag !== 'YES' || isolatedFlag !== 'YES') {
    throw new Error('Set TEST_DATABASE_URL plus CTRL003_DISPOSABLE_DATABASE=YES and CTRL003_ISOLATED_CLUSTER=YES.');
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
  if (!allowedHosts.has(parsedUrl.hostname) || parsedUrl.port !== '5432') {
    throw new Error('Refusing a non-loopback or non-5432 database target.');
  }
  if (parsedUrl.username !== 'postgres' || parsedUrl.password
    || parsedUrl.search || parsedUrl.hash) {
    throw new Error('Refusing unexpected credentials, query, or fragment.');
  }
  let databaseName;
  try {
    databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Refusing invalid database-name encoding.');
  }
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(databaseName)
    || !/(^|_)(ctrl003|test|ci|scratch|disposable)(_|$)/i.test(databaseName)) {
    throw new Error('Refusing a database name outside the bounded disposable CTRL-003 format.');
  }
  return { parsedUrl, databaseName };
};

const assertServiceContainerId = (containerId) => {
  if (!/^[0-9a-f]{64}$/.test(containerId ?? '')) {
    throw new Error('CTRL003_POSTGRES_SERVICE_CONTAINER_ID must be one exact 64-hex ID.');
  }
  return containerId;
};

const stdoutHasExactMarker = (stdout, marker) => stdout
  .split(/\r?\n/).some((line) => line.trim() === marker);

const extractFingerprint = (stdout, prefix) => {
  const matches = stdout.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => new RegExp(`^${prefix}[0-9a-f]{64}$`).test(line));
  if (matches.length !== 1) {
    throw new Error(`Expected one exact ${prefix} fingerprint; observed ${matches.length}.`);
  }
  return matches[0].slice(prefix.length);
};

const expectedCatalogSections = Object.freeze([
  'columns', 'constraints', 'data_state', 'default_acls', 'functions',
  'relations', 'roles', 'triggers', 'types'
]);
const expectedRelationKinds = Object.freeze(['S', 'i', 'r', 'v']);

const extractRelationKinds = (stdout) => {
  const prefix = 'ctrl003-catalog-relkinds:';
  const matches = stdout.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line.startsWith(prefix));
  if (matches.length !== 1) {
    throw new Error(`Expected one exact CTRL-003 relkind inventory; observed ${matches.length}.`);
  }
  const entries = matches[0].slice(prefix.length).split(',').map((entry) =>
    entry.match(/^([A-Za-z])=([1-9][0-9]*)$/));
  if (entries.some((entry) => entry === null)) {
    throw new Error(`Malformed CTRL-003 relkind inventory: ${matches[0].slice(prefix.length) || '(none)'}.`);
  }
  const relkinds = Object.fromEntries(entries.map((match) => [
    match[1], Number(match[2])
  ]));
  if (entries.length !== expectedRelationKinds.length
    || JSON.stringify(Object.keys(relkinds).sort())
      !== JSON.stringify([...expectedRelationKinds].sort())
    || relkinds.i < 1) {
    throw new Error(`Unexpected CTRL-003 relkind inventory: ${matches[0].slice(prefix.length) || '(none)'}.`);
  }
  return relkinds;
};

const extractSectionFingerprints = (stdout) => {
  const observed = stdout.split(/\r?\n/).map((line) => line.trim())
    .map((line) => line.match(
      /^ctrl003-catalog-section:([a-z_]+):([0-9a-f]{64})$/
    ))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]);
  const sections = new Map(observed);
  if (observed.length !== expectedCatalogSections.length
    || sections.size !== expectedCatalogSections.length
    || JSON.stringify([...sections.keys()].sort())
      !== JSON.stringify(expectedCatalogSections)) {
    throw new Error(`Expected one exact hash for each CTRL-003 catalog section; observed ${observed.map(([section]) => section).join(',') || '(none)'}.`);
  }
  return Object.fromEntries(expectedCatalogSections.map((section) => [
    section, sections.get(section)
  ]));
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

const requireAvailablePsqlClient = (result) => {
  const observed = result.stdout?.trim() ?? '';
  if (result.error || result.status !== 0
    || !/^psql \(PostgreSQL\) [0-9]+(?:\.[0-9]+){1,2}(?:\s|$)/.test(observed)) {
    throw new Error(`A working PostgreSQL psql client is required; observed ${observed || '(unavailable)'}`);
  }
  return observed;
};

const runGuardSelfTest = () => {
  const accepted = [
    'postgresql://postgres@127.0.0.1:5432/ctrl003_ci',
    'postgres://postgres@[::1]:5432/disposable_ctrl003'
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
    { databaseUrl: 'https://127.0.0.1:5432/ctrl003_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@localhost:5432/ctrl003_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@192.0.2.1:5432/ctrl003_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://operator@127.0.0.1:5432/ctrl003_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: passwordUrl.href, disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1/ctrl003_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5433/ctrl003_ci', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/veroxa', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl003_ci?sslmode=disable', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl003_ci#fragment', disposableFlag: 'YES', isolatedFlag: 'YES' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:5432/ctrl003_ci%2Fother', disposableFlag: 'YES', isolatedFlag: 'YES' }
  ];
  for (const candidate of rejected) {
    let refused = false;
    try { assertSafeTarget(candidate); } catch { refused = true; }
    if (!refused) throw new Error(`Guard accepted ${candidate.databaseUrl ?? '(missing URL)'}`);
  }
  assertServiceContainerId('a'.repeat(64));
  for (const candidate of ['', 'a'.repeat(63), 'g'.repeat(64), `${'a'.repeat(64)} --privileged`]) {
    let refused = false;
    try { assertServiceContainerId(candidate); } catch { refused = true; }
    if (!refused) throw new Error('Guard accepted unsafe service container ID.');
  }
  if (!stdoutHasExactMarker(' ctrl003-bootstrap-ok \n', 'ctrl003-bootstrap-ok')
    || stdoutHasExactMarker('not-ctrl003-bootstrap-ok\n', 'ctrl003-bootstrap-ok')) {
    throw new Error('Exact CTRL-003 marker guard failed.');
  }
  const fp = 'a'.repeat(64);
  const relationKindOutput = 'ctrl003-catalog-relkinds:S=1,i=61,r=30,v=11';
  const sectionOutput = expectedCatalogSections.map((section) =>
    `ctrl003-catalog-section:${section}:${fp}`).join('\n');
  if (extractFingerprint(`${sectionOutput}\nctrl003-catalog-fingerprint:${fp}\n`,
    'ctrl003-catalog-fingerprint:') !== fp) {
    throw new Error('CTRL-003 fingerprint parser failed.');
  }
  const parsedSections = extractSectionFingerprints(sectionOutput);
  if (Object.keys(parsedSections).length !== expectedCatalogSections.length
    || Object.values(parsedSections).some((value) => value !== fp)) {
    throw new Error('CTRL-003 section-fingerprint parser failed.');
  }
  if (extractRelationKinds(relationKindOutput).i !== 61) {
    throw new Error('CTRL-003 relation-kind parser failed.');
  }
  for (const invalidInventory of [
    'ctrl003-catalog-relkinds:S=1,r=30,v=11',
    'ctrl003-catalog-relkinds:S=1,i=0,r=30,v=11',
    'ctrl003-catalog-relkinds:S=1,i=61,q=1,r=30,v=11'
  ]) {
    let refused = false;
    try { extractRelationKinds(invalidInventory); } catch { refused = true; }
    if (!refused) throw new Error(`Invalid relation-kind inventory was accepted: ${invalidInventory}`);
  }
  const sanitized = buildChildEnv({ PATH: '/test/bin', PGPASSWORD: 'not-admitted' });
  if (sanitized.PGPASSWORD || sanitized.PSQLRC !== '/dev/null'
    || sanitized.PGCONNECT_TIMEOUT !== '5' || sanitized.PATH !== '/test/bin') {
    throw new Error('CTRL-003 PostgreSQL environment sanitization failed.');
  }
  for (const compatibleVersion of [
    'psql (PostgreSQL) 16.15 (Ubuntu 16.15-1.pgdg24.04+2)',
    'psql (PostgreSQL) 17.11'
  ]) {
    if (requireAvailablePsqlClient({ status: 0, stdout: compatibleVersion })
      !== compatibleVersion) {
      throw new Error('Compatible psql client regression failed.');
    }
  }
  let missingClientRefused = false;
  try { requireAvailablePsqlClient({ status: 1, stdout: '' }); } catch { missingClientRefused = true; }
  if (!missingClientRefused) throw new Error('Unavailable psql client was accepted.');
  console.log(JSON.stringify({
    status: 'CTRL003_RUNNER_GUARD_PASS',
    accepted_cases: accepted.length,
    rejected_cases: rejected.length,
    service_container_cases: 5,
    exact_output_cases: 4,
    relation_kind_inventory_cases: 4,
    environment_sanitization_cases: 1,
    client_version_compatibility_cases: 3
  }, null, 2));
};

// Importing the capture helper never starts database checks or child processes.
// The original runtime and safety guards execute only when this is the entrypoint.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
if (Number.parseInt(process.versions.node.split('.')[0], 10) !== 24) {
  throw new Error(`Node 24 is required; observed ${process.versions.node}`);
}
if (process.argv.includes('--self-test-target-safety')) {
  runGuardSelfTest();
  process.exit(0);
}

const databaseUrl = process.env.TEST_DATABASE_URL;
const { parsedUrl, databaseName } = assertSafeTarget({
  databaseUrl,
  disposableFlag: process.env.CTRL003_DISPOSABLE_DATABASE,
  isolatedFlag: process.env.CTRL003_ISOLATED_CLUSTER
});
const serviceContainerId = assertServiceContainerId(
  process.env.CTRL003_POSTGRES_SERVICE_CONTAINER_ID
);
const restoreDatabaseName = 'ctrl003_ci_restore';
const restoreUrl = new URL(parsedUrl.href);
restoreUrl.pathname = `/${restoreDatabaseName}`;
assertSafeTarget({
  databaseUrl: restoreUrl.href,
  disposableFlag: process.env.CTRL003_DISPOSABLE_DATABASE,
  isolatedFlag: process.env.CTRL003_ISOLATED_CLUSTER
});
const childEnv = buildChildEnv(process.env);

const processEvidence = createProcessEvidence(
  process.env.CTRL003_PROCESS_EVIDENCE_DIR ?? resolve(root, 'artifacts/ctrl003-process-output')
);
console.error(`CTRL-003 raw child output: ${processEvidence.root}`);

const psqlVersion = processEvidence.runSync('psql', ['--version'], {
  encoding: 'utf8', env: childEnv, timeout: 5000
});
const psqlClientVersion = requireAvailablePsqlClient(psqlVersion);

const serverVersionResult = processEvidence.runSync('psql', [
  '-X', '--dbname', databaseUrl, '--tuples-only', '--no-align',
  '--command', 'SHOW server_version;'
], {
  encoding: 'utf8', env: childEnv, timeout: 5000
});
const postgresServerVersion = serverVersionResult.stdout?.trim() ?? '';
if (serverVersionResult.error || serverVersionResult.status !== 0
  || !/^17\.11(?:\s|$)/.test(postgresServerVersion)) {
  throw new Error(`Exact PostgreSQL 17.11 server is required; observed ${postgresServerVersion || '(unavailable)'}`);
}

const ctrl001MigrationPath = resolve(root, 'db/migrations/001_build_control_ctrl001.sql');
const ctrl002MigrationPath = resolve(root, 'db/migrations/002_build_control_program_dag.sql');
const ctrl003MigrationPath = resolve(root, 'db/migrations/003_build_control_coordinator_safety.sql');
const bootstrapPath = resolve(root, 'db/bootstrap/bootstrap_ctrl003.psql');
const migrationHashes = {
  ctrl001_migration_sha256: createHash('sha256').update(await readFile(ctrl001MigrationPath)).digest('hex'),
  ctrl002_migration_sha256: createHash('sha256').update(await readFile(ctrl002MigrationPath)).digest('hex'),
  ctrl003_migration_sha256: createHash('sha256').update(await readFile(ctrl003MigrationPath)).digest('hex')
};

const psqlArgs = (file, variables = {}, targetUrl = databaseUrl) => {
  const args = ['-X', '--set', 'ON_ERROR_STOP=1', '--dbname', targetUrl];
  for (const [name, value] of Object.entries(variables)) args.push('--set', `${name}=${value}`);
  args.push('--file', file);
  return args;
};

const runSync = (file, {
  variables = {}, marker, expectFailure, targetUrl = databaseUrl, timeout = 30000
} = {}) => {
  const result = processEvidence.runSync('psql', psqlArgs(file, variables, targetUrl), {
    cwd: root, env: childEnv, timeout
  });
  if (result.error || !result.captureComplete) {
    throw new Error(`psql process/capture failed: ${file}; evidence=${result.evidence}; error=${result.error?.code ?? result.signal ?? 'incomplete'}`);
  }
  const succeeded = !result.error && result.status === 0;
  if (expectFailure) {
    if (succeeded || !expectFailure.test(result.stderr ?? '')) {
      throw new Error(`Expected ${expectFailure} from ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-2500)}`);
    }
  } else if (!succeeded || (marker && !stdoutHasExactMarker(result.stdout, marker))) {
    throw new Error(`CTRL-003 phase failed or omitted ${marker ?? '(marker)'}: ${file}; exit=${result.status}; stderr=${result.stderr?.slice(-3500)}`);
  }
  return result;
};

const runAsync = async (file, variables = {}) => {
  const result = await processEvidence.runAsync('psql', psqlArgs(file, variables), {
    cwd: root, env: childEnv, timeout: 30000
  });
  if (result.error || !result.captureComplete) {
    throw new Error(`psql process/capture failed: ${file}; evidence=${result.evidence}; error=${result.error?.code ?? result.signal ?? 'incomplete'}`);
  }
  return { ...result, code: result.status };
};

const dockerExec = (args, timeout = 30000) => {
  const result = processEvidence.runSync('docker', ['exec', serviceContainerId, ...args], {
    cwd: root, env: childEnv, timeout
  });
  if (result.error || !result.captureComplete || result.status !== 0) {
    throw new Error(`PostgreSQL service command failed: ${args[0]}; exit=${result.status}; stderr=${result.stderr?.slice(-2500)}`);
  }
  return result;
};

for (const tool of ['pg_dump', 'pg_restore', 'createdb']) {
  const observed = dockerExec([tool, '--version'], 5000).stdout.trim();
  if (!/\(PostgreSQL\) 17\.11\b/.test(observed)) {
    throw new Error(`Exact PostgreSQL 17.11 ${tool} is required; observed ${observed}`);
  }
}

const ctrl002Fingerprint = () => extractFingerprint(
  runSync(resolve(root, 'db/tests/ctrl002_catalog_fingerprint.sql')).stdout,
  'ctrl002-catalog-fingerprint:'
);
const ctrl003FingerprintDetails = (targetUrl = databaseUrl) => {
  const stdout = runSync(resolve(root,
    'db/tests/ctrl003_catalog_fingerprint.sql'), { targetUrl }).stdout;
  return {
    fingerprint: extractFingerprint(stdout, 'ctrl003-catalog-fingerprint:'),
    sections: extractSectionFingerprints(stdout),
    relkinds: extractRelationKinds(stdout)
  };
};
const ctrl003Fingerprint = (targetUrl = databaseUrl) =>
  ctrl003FingerprintDetails(targetUrl).fingerprint;

runSync(resolve(root, 'db/tests/pre_ctrl003_absent.sql'), { marker: 'ctrl003-clean' });
const beforeFailure = ctrl002Fingerprint();
runSync(bootstrapPath, {
  variables: { ...migrationHashes, ctrl003_test_fail_after_migration: '1' },
  expectFailure: /22012.*division by zero|division by zero.*22012/is
});
runSync(resolve(root, 'db/tests/post_ctrl003_failure_absent.sql'), {
  marker: 'ctrl003-rollback-clean'
});
const afterFailure = ctrl002Fingerprint();
if (beforeFailure !== afterFailure) {
  throw new Error('Injected CTRL-003 rollback changed predecessor catalog state.');
}

const bootstrapVariables = { ...migrationHashes, ctrl003_test_fail_after_migration: '0' };
runSync(bootstrapPath, { variables: bootstrapVariables, marker: 'ctrl003-bootstrap-ok' });
const beforeRerun = ctrl003Fingerprint();
runSync(bootstrapPath, { variables: bootstrapVariables, marker: 'ctrl003-bootstrap-ok' });
const afterRerun = ctrl003Fingerprint();
if (beforeRerun !== afterRerun) {
  throw new Error('Matching-checksum CTRL-003 rerun changed exact catalog or data state.');
}
runSync(resolve(root, 'db/tests/ctrl003_bootstrap_readback.sql'), {
  variables: migrationHashes, marker: 'ctrl003-bootstrap-readback-ok'
});
runSync(resolve(root, 'db/tests/003_ctrl003.sql'), {
  marker: 'ctrl003-sql-tests-ok', timeout: 45000
});

runSync(resolve(root, 'db/tests/ctrl003_race_setup.sql'), {
  marker: 'ctrl003-race-setup-ok'
});
const leaderResults = await Promise.all([
  runAsync(resolve(root, 'db/tests/ctrl003_leader_contender_a.sql')),
  runAsync(resolve(root, 'db/tests/ctrl003_leader_contender_b.sql'))
]);
const leaderWinners = leaderResults.filter((result) => result.code === 0 && (
  stdoutHasExactMarker(result.stdout, 'ctrl003-leader-contender-a-ok')
  || stdoutHasExactMarker(result.stdout, 'ctrl003-leader-contender-b-ok')
));
const leaderLosers = leaderResults.filter((result) => result.code !== 0
  && /55P03.*already active|already active.*55P03/is.test(result.stderr));
if (leaderWinners.length !== 1 || leaderLosers.length !== 1) {
  throw new Error(`Two-runner leader race lacked exactly one winner: ${leaderResults.map((r) => r.code).join(',')}`);
}
const leaseRaceResults = await Promise.all([
  runAsync(resolve(root, 'db/tests/ctrl003_disjoint_contender_a.sql'), { lease_race: '1' }),
  runAsync(resolve(root, 'db/tests/ctrl003_disjoint_contender_b.sql'), { lease_race: '1' })
]);
const leaseRaceWinners = leaseRaceResults.filter((result) => result.code === 0
  && /ctrl003-lease-race-contender-[ab]-ok/.test(result.stdout));
const leaseRaceLosers = leaseRaceResults.filter((result) => result.code !== 0
  && /23P01.*overlap|overlap.*23P01/is.test(result.stderr));
if (leaseRaceWinners.length !== 1 || leaseRaceLosers.length !== 1) {
  throw new Error(`Two-runner task-lease race lacked exactly one winner: ${leaseRaceResults.map((r) => `${r.code}:${r.stderr.slice(-400)}`).join('\n')}`);
}
await new Promise((resolvePromise) => setTimeout(resolvePromise, 800));
runSync(resolve(root, 'db/tests/ctrl003_overlap_contender.sql'), {
  expectFailure: /23P01.*overlap|overlap.*23P01/is
});
const disjointResults = await Promise.all([
  runAsync(resolve(root, 'db/tests/ctrl003_disjoint_contender_a.sql')),
  runAsync(resolve(root, 'db/tests/ctrl003_disjoint_contender_b.sql'))
]);
if (disjointResults.some((result, index) => result.code !== 0
  || !stdoutHasExactMarker(result.stdout, `ctrl003-disjoint-contender-${index === 0 ? 'a' : 'b'}-ok`))) {
  throw new Error(`Disjoint contenders failed: ${disjointResults.map((r) => `${r.code}:${r.stderr.slice(-500)}`).join('\n')}`);
}
runSync(resolve(root, 'db/tests/ctrl003_stale_fence_contender.sql'), {
  expectFailure: /55000.*wrong-fence|wrong-fence.*55000/is
});

const boundaryReplay = runAsync(resolve(root, 'db/tests/ctrl003_disjoint_contender_a.sql'), {
  boundary_mutation: '1',
  boundary_idempotency_key: 'coord-event:race-drain-heartbeat',
  boundary_request_sha256: '3'.repeat(64),
  boundary_success_marker: 'ctrl003-boundary-mutation-drain-ok'
});
await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
const pauseResultPromise = runAsync(resolve(root, 'db/tests/ctrl003_pause_contender.sql'));
const [boundaryResult, pauseResult] = await Promise.all([boundaryReplay, pauseResultPromise]);
if (boundaryResult.code !== 0
  || !stdoutHasExactMarker(boundaryResult.stdout, 'ctrl003-boundary-mutation-drain-ok')
  || pauseResult.code !== 0
  || !stdoutHasExactMarker(pauseResult.stdout, 'ctrl003-pause-contender-ok')) {
  throw new Error(`DRAIN boundary race failed: boundary=${boundaryResult.code}; pause=${pauseResult.code}; ${boundaryResult.stderr.slice(-600)} ${pauseResult.stderr.slice(-600)}`);
}
runSync(resolve(root, 'db/tests/ctrl003_pause_contender.sql'), {
  variables: { resume_phase: '1' }, marker: 'ctrl003-race-resume-ok'
});
const fenceBoundaryPromise = runAsync(
  resolve(root, 'db/tests/ctrl003_disjoint_contender_a.sql'), {
    boundary_mutation: '1',
    boundary_idempotency_key: 'coord-event:race-fence-heartbeat',
    boundary_request_sha256: '5'.repeat(64),
    boundary_success_marker: 'ctrl003-boundary-mutation-fence-ok'
  }
);
await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
const fencePausePromise = runAsync(resolve(root, 'db/tests/ctrl003_pause_contender.sql'), {
  fence_phase: '1'
});
const [fenceBoundaryResult, fencePauseResult] = await Promise.all([
  fenceBoundaryPromise, fencePausePromise
]);
if (fenceBoundaryResult.code !== 0
  || !stdoutHasExactMarker(
    fenceBoundaryResult.stdout, 'ctrl003-boundary-mutation-fence-ok'
  )
  || fencePauseResult.code !== 0
  || !stdoutHasExactMarker(fencePauseResult.stdout, 'ctrl003-fence-contender-ok')) {
  throw new Error(`FENCE boundary race failed: boundary=${fenceBoundaryResult.code}; pause=${fencePauseResult.code}; ${fenceBoundaryResult.stderr.slice(-600)} ${fencePauseResult.stderr.slice(-600)}`);
}
runSync(resolve(root, 'db/tests/ctrl003_race_verify.sql'), {
  marker: 'ctrl003-race-verify-ok'
});

const sourceFingerprintDetails = ctrl003FingerprintDetails();
const backupPath = '/tmp/ctrl003-build-control.dump';
dockerExec([
  'pg_dump', '--host', '127.0.0.1', '--port', '5432',
  '--username', 'postgres', '--no-password', '--dbname', databaseName,
  '--format', 'custom', '--file', backupPath
]);
const archiveSizeText = dockerExec(['stat', '-c', '%s', backupPath], 5000).stdout.trim();
if (!/^[1-9][0-9]*$/.test(archiveSizeText)
  || Number(archiveSizeText) > 16 * 1024 * 1024) {
  throw new Error(`CTRL-003 backup size is invalid: ${archiveSizeText}`);
}
const archiveHash = dockerExec(['sha256sum', backupPath], 5000).stdout.trim()
  .match(/^([0-9a-f]{64})[ \t]+\/tmp\/ctrl003-build-control\.dump$/)?.[1];
if (!archiveHash) throw new Error('CTRL-003 backup hash output was malformed.');
dockerExec([
  'createdb', '--host', '127.0.0.1', '--port', '5432',
  '--username', 'postgres', '--no-password', '--maintenance-db', 'postgres',
  '--template', 'template0', restoreDatabaseName
], 10000);
dockerExec([
  'pg_restore', '--host', '127.0.0.1', '--port', '5432',
  '--username', 'postgres', '--no-password', '--dbname', restoreDatabaseName,
  '--exit-on-error', '--single-transaction', backupPath
]);
runSync(resolve(root, 'db/tests/ctrl003_bootstrap_readback.sql'), {
  variables: migrationHashes,
  marker: 'ctrl003-bootstrap-readback-ok',
  targetUrl: restoreUrl.href
});
const restoredFingerprintDetails = ctrl003FingerprintDetails(restoreUrl.href);
if (sourceFingerprintDetails.fingerprint !== restoredFingerprintDetails.fingerprint) {
  const differingSections = expectedCatalogSections.filter((section) =>
    sourceFingerprintDetails.sections[section]
      !== restoredFingerprintDetails.sections[section]);
  throw new Error(`CTRL-003 restored exact catalog/data fingerprint differs; sections: ${differingSections.join(',') || '(aggregate only)'}.`);
}
if (JSON.stringify(sourceFingerprintDetails.relkinds)
  !== JSON.stringify(restoredFingerprintDetails.relkinds)) {
  throw new Error('CTRL-003 restored relation-kind inventory differs.');
}
dockerExec(['rm', '-f', backupPath], 5000);

console.log(JSON.stringify({
  status: 'CTRL003_POSTGRES_TESTS_PASS_CANDIDATE_ONLY',
  process_evidence_directory: processEvidence.root,
  postgres_client: psqlClientVersion,
  postgres_server: postgresServerVersion,
  migrations: migrationHashes,
  pristine_install: 'test-verified',
  injected_rollback: 'test-verified',
  exact_checksum_catalog_data_noop_rerun: 'test-verified',
  leader_race_exactly_one_winner: 'test-verified',
  task_lease_race_exactly_one_winner: 'test-verified',
  disjoint_parallel_budget: 'test-verified',
  overlapping_locks_denied: 'test-verified',
  database_time_expiry_and_heartbeats: 'test-verified',
  monotonic_generation_and_fences: 'test-verified',
  durable_checkpoint_crash_orphan_pause_resume: 'test-verified',
  drain_boundary_race: 'test-verified',
  fence_boundary_race: 'test-verified',
  stale_fence_denied: 'test-verified',
  ownership_acl_direct_forgery_denied: 'test-verified',
  ctrl001_ctrl002_regressions: 'test-verified-by-prior-workflow-steps',
  synthetic_backup_restore: 'test-verified',
  backup_archive_bytes: Number(archiveSizeText),
  backup_archive_sha256: archiveHash,
  retained_backup: false,
  source_catalog_data_sha256: sourceFingerprintDetails.fingerprint,
  restored_catalog_data_sha256: restoredFingerprintDetails.fingerprint,
  source_catalog_section_sha256: sourceFingerprintDetails.sections,
  restored_catalog_section_sha256: restoredFingerprintDetails.sections,
  source_catalog_relkinds: sourceFingerprintDetails.relkinds,
  restored_catalog_relkinds: restoredFingerprintDetails.relkinds,
  ctrl003_acceptance: 'CANDIDATE ONLY: independent exact-head verification remains required'
}, null, 2));

}
