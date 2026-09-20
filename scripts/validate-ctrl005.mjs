import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {auditCtrl005Source, EXPECTED_CTRL005_MIGRATION_SHA256} from '../ci/regressions/ctrl005-source-contract.mjs';

const preserved = {
  'db/migrations/001_build_control_ctrl001.sql':'d85c51fff246884524ab4249cecb66155b26d9731f24a140042d441c4dee9ce3',
  'db/migrations/002_build_control_program_dag.sql':'41097dff6ada0866c91f3fe81f46b02bb7d5865e8a9cc65d535cb46e715cc3e4',
  'db/migrations/003_build_control_coordinator_safety.sql':'17655a447f633554153003af98104c18ff65990c6a2d14872fd8ab436e65198e',
  'db/migrations/004_build_control_action_authority.sql':'fbb4dedf8b833e2b99935216b94ad90afd4045535411343feb6f40135e6eaa23',
  'db/bootstrap/bootstrap_ctrl001.psql':'4e5a2f7ff9e3ab2e54b9e896c787c49ea35a78a99d56740ea4e3f5616aea015b',
  'db/bootstrap/bootstrap_ctrl002.psql':'cbac71c170226dd54a19e2e46b94d37a54af5a23a5f2cf3aa1f4aa71eb69e4f5',
  'db/bootstrap/bootstrap_ctrl003.psql':'174faba1f4b86523092d06c14343dd3336afa37e77849aa550a5dfb7a35c96d3',
  'db/bootstrap/bootstrap_ctrl004.psql':'26a64d5208cfb7955bbd7c5bf0bb02dd041543f1672336af5a839ea646d9ce67',
  'scripts/validate-ctrl004.mjs':'52dfb1754e52d195f3d171b5c8e5519eb0c9d1d5a679bbe1d061601ca11c1bc0',
  'scripts/test-ctrl004-postgres.mjs':'46421f42fd25231a4ed7623930ef1aada0df4e8fa59d105732033f4a3761424d',
};
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const [path, expected] of Object.entries(preserved)) {
  const actual = sha(readFileSync(path));
  if (actual !== expected) throw new Error(`accepted predecessor changed: ${path}: ${actual}`);
}
for (const path of [
  'db/migrations/005_build_control_execution_atomic_pass.sql',
  'db/bootstrap/bootstrap_ctrl005.psql',
  'db/tests/005_ctrl005.sql',
  'db/tests/ctrl005_rollback.psql',
  'ci/regressions/ctrl005-source-contract.mjs',
  'scripts/test-ctrl005-postgres.mjs',
  'scripts/ctrl005-manifest.mjs',
]) if (!existsSync(path) || readFileSync(path).length === 0) throw new Error(`missing CTRL005 source: ${path}`);

const migrationBytes = readFileSync('db/migrations/005_build_control_execution_atomic_pass.sql');
const migrationSha = sha(migrationBytes);
if (migrationSha !== EXPECTED_CTRL005_MIGRATION_SHA256) throw new Error(`exact CTRL005 migration binding failed: ${migrationSha}`);
const audit = auditCtrl005Source(migrationBytes);
if (!audit.ok) throw new Error(`CTRL005 source audit failed: ${JSON.stringify(audit)}`);
const bootstrap = readFileSync('db/bootstrap/bootstrap_ctrl005.psql','utf8');
for (const token of ['ctrl001_migration_sha256','ctrl002_migration_sha256','ctrl003_migration_sha256','ctrl004_migration_sha256','ctrl005_migration_sha256','matching-checksum-noop','intentional_ctrl005_failure','CTRL005 catalog incomplete']) {
  if (!bootstrap.includes(token)) throw new Error(`CTRL005 bootstrap omission: ${token}`);
}
const runner=readFileSync('scripts/test-ctrl005-postgres.mjs','utf8');
for(const scenario of ['positive_atomic_pass','executor_false_claim','missing_evidence','candidate_mutation','contradictory_or_corrupt_evidence','incomplete_or_ambiguous_journal','wrong_successor','verifier_mutation','release_verify_close_order','interrupted_transaction_rollback','idempotent_exact_replay','backup_restore','restored_state_equality'])if(!runner.includes(`'${scenario}'`))throw new Error(`CTRL005 runtime matrix omission: ${scenario}`);
if (existsSync('.github/workflows/ctrl004.yml') || existsSync('.github/workflows/ctrl005.yml')) throw new Error('active workflow prohibited in inert CTRL005 source');
console.log(JSON.stringify({status:'PASS',claim:'exact-byte-bound-and-closed-structural-source-verified-not-native-sql-parse',predecessors:Object.keys(preserved).length,ctrl005_sha256:migrationSha}));
