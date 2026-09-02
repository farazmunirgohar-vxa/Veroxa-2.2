import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const governanceJsonFiles = [
  'docs/current-state/CS-20260901-001.json',
  'docs/governance/AUTHORIZATION_REGISTER.json',
  'docs/governance/EVIDENCE_REGISTER.json',
  'docs/governance/FOUNDER_DECISIONS.json',
  'docs/governance/SOURCE_MANIFEST.json',
  'docs/programs/GATE-001.json',
  'docs/tasks/CTRL-001.json'
];
const requiredFiles = [
  'AGENTS.md',
  'db/migrations/001_build_control_ctrl001.sql',
  'db/bootstrap/bootstrap_ctrl001.psql',
  'db/tests/001_ctrl001.sql',
  'db/tests/pre_bootstrap_absent.sql',
  'db/tests/post_failure_absent.sql',
  'db/tests/bootstrap_readback.sql',
  'db/tests/backup_restore_readback.sql',
  'db/tests/catalog_fingerprint.sql',
  'db/tests/concurrency_setup.sql',
  'db/tests/concurrency_contender.sql',
  'db/tests/concurrency_contender_a.sql',
  'db/tests/concurrency_contender_b.sql',
  'db/tests/concurrency_verify.sql',
  'ci/drafts/ctrl001.github-actions.yml',
  '.github/workflows/ctrl001.yml',
  'package.json',
  'package-lock.json',
  'README.md',
  'scripts/test-postgres.mjs',
  'scripts/validate.mjs',
  'docs/ACTIVE_DOCS_INDEX.md',
  ...governanceJsonFiles,
  'docs/governance/MASTER_ADOPTION.md',
  'docs/governance/RECORD_POLICY.md'
];

const failures = [];
const warnings = [];
const pass = (condition, message) => {
  if (!condition) failures.push(message);
};

const major = Number.parseInt(process.versions.node.split('.')[0], 10);
pass(major === 24, `Node 24 is required; observed ${process.versions.node}`);

const files = new Map();
const readCandidateFile = async (relativePath) => {
  const candidatePaths = [resolve(root, relativePath)];
  if (relativePath.startsWith('docs/')) {
    candidatePaths.push(resolve(root, '..', 'ctrl001_records_work', relativePath));
  }

  let lastError;
  for (const candidatePath of candidatePaths) {
    try {
      return await readFile(candidatePath, 'utf8');
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
};

for (const relativePath of requiredFiles) {
  try {
    files.set(relativePath, await readCandidateFile(relativePath));
  } catch (error) {
    failures.push(`missing or unreadable ${relativePath}: ${error.message}`);
  }
}

const migration = files.get('db/migrations/001_build_control_ctrl001.sql') ?? '';
const bootstrap = files.get('db/bootstrap/bootstrap_ctrl001.psql') ?? '';
const tests = files.get('db/tests/001_ctrl001.sql') ?? '';
const preBootstrap = files.get('db/tests/pre_bootstrap_absent.sql') ?? '';
const postFailure = files.get('db/tests/post_failure_absent.sql') ?? '';
const bootstrapReadback = files.get('db/tests/bootstrap_readback.sql') ?? '';
const backupRestoreReadback = files.get('db/tests/backup_restore_readback.sql') ?? '';
const catalogFingerprint = files.get('db/tests/catalog_fingerprint.sql') ?? '';
const workflow = files.get('.github/workflows/ctrl001.yml') ?? '';
const postgresRunner = files.get('scripts/test-postgres.mjs') ?? '';
const parseJson = (relativePath) => {
  try {
    return JSON.parse(files.get(relativePath) ?? '{}');
  } catch (error) {
    failures.push(`invalid JSON in ${relativePath}: ${error.message}`);
    return {};
  }
};
const packageJson = parseJson('package.json');
const packageLock = parseJson('package-lock.json');
const governance = new Map(governanceJsonFiles.map((relativePath) => [relativePath, parseJson(relativePath)]));

const task = governance.get('docs/tasks/CTRL-001.json') ?? {};
const gate = governance.get('docs/programs/GATE-001.json') ?? {};
const currentState = governance.get('docs/current-state/CS-20260901-001.json') ?? {};
const authorizations = governance.get('docs/governance/AUTHORIZATION_REGISTER.json') ?? {};
const evidence = governance.get('docs/governance/EVIDENCE_REGISTER.json') ?? {};
const decisions = governance.get('docs/governance/FOUNDER_DECISIONS.json') ?? {};
const sourceManifest = governance.get('docs/governance/SOURCE_MANIFEST.json') ?? {};
const activeDocs = files.get('docs/ACTIVE_DOCS_INDEX.md') ?? '';

for (const [relativePath, record] of governance) {
  for (const field of ['record_id', 'record_type', 'version', 'status', 'owner', 'created_at', 'updated_at', 'supersedes', 'superseded_by']) {
    pass(Object.hasOwn(record, field), `${relativePath} lacks governing field ${field}`);
  }
}

pass(task.task_id === 'CTRL-001', 'task record must identify CTRL-001');
pass(task.gate_id === gate.record_id, 'task gate_id must resolve to GATE-001');
pass(gate.active_task === task.task_id, 'Gate 1 active_task must resolve to CTRL-001');
pass(currentState.snapshot_id === task.fresh_baseline?.current_state_id,
  'task fresh-baseline Current State must resolve to the active snapshot');
pass((authorizations.authorizations ?? []).some((entry) => entry.authorization_id === task.authorization?.authorization_id),
  'task authorization must resolve to the authorization register');
pass(task.authorization?.authorization_id === 'VXA-AUTH-G1A-2026-09-02-003',
  'task must bind the founder-authorized additional CTRL-001 correction strategy');
pass((task.acceptance_criteria ?? []).some((criterion) =>
  criterion.criterion_id === 'CTRL-001-AC-007'
    && /event.*outbox/i.test(criterion.condition)),
  'task must bind the atomic Build OS event/outbox acceptance criterion');
pass((task.acceptance_criteria ?? []).some((criterion) =>
  criterion.criterion_id === 'CTRL-001-AC-008'
    && /backup/i.test(criterion.condition)
    && /restore/i.test(criterion.condition)),
  'task must bind the PostgreSQL 17 synthetic backup/restore acceptance criterion');
pass((authorizations.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-003'
    && entry.budget?.maximum_paid_spend === 0
    && entry.budget?.additional_correction_strategies === 1),
  'authorization register must bind one additional correction strategy and zero paid spend');
pass((authorizations.authorizations ?? [])
  .filter((entry) => entry.authorization_id === 'VXA-AUTH-G1A-2026-09-01-002')
  .at(-1)?.status === 'CLOSED_AT_NEXT_BLOCKING_REPORT',
  'prior CTRL-001 workflow authorization must close at its recorded blocking report');
pass((decisions.decisions ?? []).some((entry) => entry.decision_id === 'FD-004'),
  'founder decision register must contain FD-004');
pass((evidence.entries ?? []).some((entry) =>
  entry.evidence_id.startsWith('EVD-CTRL001-STATIC-') &&
  entry.status === 'COMBINED_SOURCE_CHECK_PASSED_NOT_CTRL001_PASS'),
  'evidence register must contain bounded combined CTRL-001 source-check evidence');
pass((evidence.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL001-CI-003'
    && entry.identity?.includes('33577305042')),
  'evidence register must preserve the prior exact-head green workflow result');
pass((evidence.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL001-VERIFIER-001'
    && /DENIED/.test(entry.status)),
  'evidence register must preserve the independent canonical-completeness denial');
pass((sourceManifest.documents ?? []).some((entry) =>
  entry.document_id === 'VEROXA-OPERATIONS-MANUAL-2.0' &&
  entry.governance_status === 'ADOPTED_BY_VXA-AUTH-G1A-2026-09-01-002' &&
  entry.sha256 === '09f712cda4e8886da05777f76507a8460cf0c8af9e88bf40b6e4532a821ca97c'),
  'source manifest must bind the exact adopted Operations Manual v2.0 SHA-256');
pass((sourceManifest.repositories ?? []).some((entry) =>
  entry.full_name === 'farazmunirgohar-vxa/Veroxa-2.2' &&
  String(entry.repository_id) === '1353041974'),
  'source manifest must bind the canonical Veroxa-2.2 repository identity');

for (const relativePath of [
  'docs/governance/MASTER_ADOPTION.md',
  'docs/governance/SOURCE_MANIFEST.json',
  'docs/governance/AUTHORIZATION_REGISTER.json',
  'docs/governance/EVIDENCE_REGISTER.json',
  'docs/current-state/CS-20260901-001.json',
  'docs/programs/GATE-001.json',
  'docs/tasks/CTRL-001.json'
]) {
  pass(activeDocs.includes(relativePath.replace('docs/', '')), `active-docs router does not reference ${relativePath}`);
}
for (const record of governance.values()) {
  pass(activeDocs.includes(`| ${record.record_id} | ${record.version} |`),
    `active-docs router version is stale for ${record.record_id}`);
}
const markdownRecordFields = (relativePath) => {
  const contents = files.get(relativePath) ?? '';
  const recordId = contents.match(/\| Record ID \|\s*`?([^|`]+)`?\s*\|/i)?.[1]?.trim();
  const version = contents.match(/\| Version \|\s*([^|]+)\|/i)?.[1]?.trim();
  return { recordId, version };
};
for (const relativePath of ['docs/governance/MASTER_ADOPTION.md', 'docs/governance/RECORD_POLICY.md']) {
  const { recordId, version } = markdownRecordFields(relativePath);
  pass(Boolean(recordId && version), `${relativePath} lacks a parseable Record ID or Version`);
  pass(activeDocs.includes(`| ${recordId} | ${version} |`),
    `active-docs router version is stale for ${recordId ?? relativePath}`);
}
pass(activeDocs.includes('| REPO-POLICY-001 | 1.0.3 |'),
  'active-docs router version is stale for REPO-POLICY-001');

const mutableSurfaces = new Set(task.mutable_surfaces ?? []);
for (const relativePath of requiredFiles) {
  pass(mutableSurfaces.has(relativePath), `CTRL-001 mutable surfaces omit ${relativePath}`);
}
const activeWorkflowSurfaces = [...mutableSurfaces]
  .filter((relativePath) => relativePath.startsWith('.github/workflows/'));
pass(activeWorkflowSurfaces.length === 1 && activeWorkflowSurfaces[0] === '.github/workflows/ctrl001.yml',
  'current authority permits exactly one active CTRL-001 workflow');
pass((files.get('AGENTS.md') ?? '').includes('the narrower authorization controls the action'),
  'repository policy must make narrower action authorization controlling');
pass((files.get('AGENTS.md') ?? '').includes('VXA-AUTH-G1A-2026-09-02-003'),
  'repository policy must record the exact additional correction authorization');
pass((task.explicit_exclusions ?? []).some((entry) => /additional workflow|outside draft PR #1/i.test(entry)),
  'CTRL-001 must exclude any additional or out-of-scope workflow');

const highConfidenceSecretPatterns = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['OpenAI-style secret', /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['credential-bearing PostgreSQL URL', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/]
];
for (const [relativePath, contents] of files) {
  for (const [label, pattern] of highConfidenceSecretPatterns) {
    pass(!pattern.test(contents), `${relativePath} contains a high-confidence ${label} pattern`);
  }
}

for (const fragment of [
  'CREATE TYPE build_control.owner_kind',
  'CREATE TYPE build_control.record_kind',
  'CREATE TYPE build_control.record_status',
  'CREATE TABLE build_control.control_owners',
  'CREATE TABLE build_control.record_identities',
  'CREATE TABLE build_control.record_versions',
  'CREATE TABLE build_control.control_events',
  'CREATE TABLE build_control.outbox_events',
  'CREATE VIEW build_control.record_history',
  'CREATE VIEW build_control.record_heads',
  'CREATE FUNCTION build_control.jsonb_is_nonempty_string_array',
  'CREATE FUNCTION build_control.jsonb_is_nonempty_string_map',
  'CREATE FUNCTION build_control.jsonb_is_nonempty_scalar_map',
  'CREATE FUNCTION build_control.jsonb_is_source_ref_array',
  'CREATE FUNCTION build_control.append_record',
  'CREATE FUNCTION build_control.register_owner',
  'CREATE FUNCTION build_control.emit_record_version_event',
  'CREATE FUNCTION build_control.ensure_event_has_outbox',
  'SECURITY DEFINER',
  'SET search_path = pg_catalog, build_control',
  'pg_advisory_xact_lock',
  'supersedes_version = version - 1',
  'supersedes_version IS NOT NULL',
  'NEW.supersedes_version IS DISTINCT FROM head_version',
  'payload_has_forbidden_key',
  'payload_has_secret_value',
  'previous_record_sha256',
  'record_sha256',
  'causation_sequence',
  'superseded_by_version',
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
  'independent recomputation',
  'record_history',
  'architecture_contract payload field type is invalid',
  'current_state observation field type is invalid',
  'evidence payload field type is invalid',
  'authorization payload field type is invalid',
  'decision payload field type is invalid',
  'record-event-outbox rollback',
  'duplicate append must not duplicate',
  'every emitted event must match independent identity, idempotency, and hash recomputation',
  'SET CONSTRAINTS build_control.control_events_require_outbox IMMEDIATE',
  'event/outbox ACLs must expose read-only evidence',
  'ROLLBACK;'
]) {
  pass(tests.includes(fragment), `SQL tests are missing required abuse/readback proof: ${fragment}`);
}

for (const fragment of [
  "ARRAY['anon', 'authenticated', 'service_role']",
  'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS'
]) {
  pass(preBootstrap.includes(fragment), `pre-bootstrap role fixture is missing: ${fragment}`);
}
for (const fragment of [
  'failed bootstrap left build-control roles behind',
  'exposed-role test fixture is not hardened',
  'failed bootstrap left an exposed-role membership behind'
]) {
  pass(postFailure.includes(fragment), `failure rollback proof is missing: ${fragment}`);
}
for (const fragment of [
  'exact SECURITY DEFINER signature set/search_path mismatch',
  'has_schema_privilege',
  'has_table_privilege',
  'has_sequence_privilege',
  'has_function_privilege',
  'exposed role has effective build_control access'
]) {
  pass(bootstrapReadback.includes(fragment), `bootstrap privilege readback is missing: ${fragment}`);
}
for (const fragment of [
  'build_control.control_events',
  'build_control.outbox_events',
  'clean bootstrap must not invent events or outbox rows'
]) {
  pass(bootstrapReadback.includes(fragment), `bootstrap event/outbox readback is missing: ${fragment}`);
}
for (const fragment of [
  'include_build_control_data',
  'pg_get_functiondef',
  'pg_get_triggerdef',
  'AND NOT trigger_row.tgisinternal',
  'pg_get_constraintdef',
  'to_jsonb(row_data)',
  'sha256'
]) {
  pass(catalogFingerprint.includes(fragment), `catalog/data fingerprint is missing: ${fragment}`);
}
pass(catalogFingerprint.includes('data:control_events:')
    && catalogFingerprint.includes('data:outbox_events:'),
  'catalog/data fingerprint must include Build OS events and outbox rows');
for (const fragment of [
  "current_database() <> 'ctrl001_ci_restore'",
  'restored record/event/outbox cardinality mismatch',
  'restored event identity or integrity mismatch',
  'restored outbox integrity or pending-state mismatch',
  'backup-restore-readback-ok'
]) {
  pass(backupRestoreReadback.includes(fragment), `backup/restore readback is missing: ${fragment}`);
}
const restoreProofBody = backupRestoreReadback.match(
  /DO \$restore_proof\$[\s\S]*?\$restore_proof\$;/
)?.[0] ?? '';
pass(!restoreProofBody.includes(":'migration_sha256'"),
  'backup/restore readback must resolve psql variables outside its dollar-quoted DO body');

const usesLines = workflow.match(/^\s*-?\s*uses:\s*\S+/gm) ?? [];
pass(usesLines.length >= 2, 'workflow must use pinned checkout and setup-node actions');
for (const line of usesLines) {
  pass(/@[0-9a-f]{40}(?:\s|$)/i.test(line), `workflow action is not pinned to a full SHA: ${line.trim()}`);
}
pass(/image:\s*postgres:17\.\d+-alpine[^\s]*@sha256:[0-9a-f]{64}/i.test(workflow),
  'workflow PostgreSQL service must pin the PostgreSQL 17 minor tag and immutable manifest digest');
pass(workflow.includes('postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4'),
  'workflow PostgreSQL image must match the current independently read-back 17.11 index digest');
pass(workflow.includes('permissions:\n  contents: read'), 'workflow permissions must be read-only');
pass(workflow.includes('timeout-minutes: 12'), 'workflow job must enforce the 12-minute limit');
pass(workflow.includes('runs-on: ubuntu-24.04'), 'workflow must use one standard Ubuntu runner');
pass(workflow.includes('github.event.pull_request.number == 1'), 'workflow must be limited to PR #1');
pass(workflow.includes('github.event.pull_request.draft == true'), 'workflow must be limited to the draft PR');
pass(workflow.includes("github.head_ref == 'build/gate1-ctrl-001'"),
  'workflow must be limited to the existing CTRL-001 branch');
pass(!/workflow_dispatch\s*:/i.test(workflow), 'manual workflow dispatch is outside the authorization');
pass(!/pull_request_target\s*:/i.test(workflow), 'pull_request_target is forbidden');
pass(workflow.includes('persist-credentials: false'), 'checkout must not persist repository credentials');
pass(workflow.includes('CTRL001_ISOLATED_CLUSTER: "YES"'), 'workflow must mark its database cluster isolated');
pass(workflow.includes('ref: ${{ github.event.pull_request.head.sha }}'),
  'workflow checkout must bind the pull-request head rather than a synthetic merge ref');
pass(!workflow.includes('cache:'), 'workflow must not create a dependency cache under the zero-paid-spend envelope');
pass(!/upload-artifact/i.test(workflow), 'workflow must not upload artifacts under the zero-paid-spend envelope');
pass(workflow.includes('test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD_SHA"'),
  'workflow must read back the exact checked-out head');
pass(workflow.includes('- "docs/**"') && workflow.includes('- "AGENTS.md"'),
  'workflow paths must include governance records and repository policy');
pass(workflow.includes('npm run test:runner-guard'),
  'workflow must execute the offline runner-target guard before PostgreSQL');
pass(workflow.includes('CTRL001_POSTGRES_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}'),
  'workflow must pass only the exact pinned PostgreSQL service container ID to the proof runner');

pass(packageJson.private === true, 'package must remain private/non-publishable');
pass(packageJson.engines?.node === '>=24 <25', 'package must pin the Node 24 major');
pass(!packageJson.dependencies && !packageJson.devDependencies, 'validation layer must have no dependencies');
pass(Object.keys(packageLock.packages ?? {}).length === 1, 'lockfile must contain only the root package');
pass(packageJson.scripts?.['test:runner-guard'] === 'node scripts/test-postgres.mjs --self-test-target-safety',
  'package must expose the offline runner-target safety self-test');

for (const fragment of [
  "new Set(['127.0.0.1', '[::1]'])",
  "parsedUrl.port !== '5432'",
  "^[a-z][a-z0-9_]{0,62}$",
  'parsedUrl.password',
  'parsedUrl.search',
  'parsedUrl.hash',
  'stdoutHasExactMarker',
  'extractExactFingerprint',
  'buildChildEnv',
  'assertSafeServiceContainerId',
  "for (const tool of ['pg_dump', 'pg_restore', 'createdb'])",
  "'--format', 'custom'",
  "'--schema', 'build_control'",
  "'--host', '127.0.0.1'",
  "'--no-password'",
  "'--single-transaction'",
  'backup-restore-readback-ok',
  'sourceBackupFingerprint !== restoredBackupFingerprint',
  '--self-test-target-safety'
]) {
  pass(postgresRunner.includes(fragment), `PostgreSQL runner safety guard is missing: ${fragment}`);
}
pass(!/\bdropdb\b|--clean\b|docker\s+cp\b|\brm\s+-/i.test(postgresRunner),
  'PostgreSQL runner must not author cleanup, destructive restore, or archive-copy operations');
pass(!/upload-artifact/i.test(postgresRunner),
  'PostgreSQL runner must not upload the synthetic backup archive');
pass((postgresRunner.match(/'--host', '127\.0\.0\.1'/g) ?? []).length === 3
    && (postgresRunner.match(/'--port', '5432'/g) ?? []).length === 3
    && (postgresRunner.match(/'--no-password'/g) ?? []).length === 3,
  'all three PostgreSQL 17 backup/restore tools must bind loopback:5432 with no password prompt');

for (const relativePath of ['scripts/validate.mjs', 'scripts/test-postgres.mjs']) {
  const source = files.get(relativePath) ?? '';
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
const materialHash = createHash('sha256');
for (const relativePath of requiredFiles
  .filter((entry) => ![
    'docs/ACTIVE_DOCS_INDEX.md',
    'docs/governance/EVIDENCE_REGISTER.json'
  ].includes(entry))
  .sort()) {
  materialHash.update(relativePath);
  materialHash.update('\0');
  materialHash.update(files.get(relativePath) ?? '');
  materialHash.update('\0');
}
const candidateMaterialSha256 = materialHash.digest('hex');
const evidenceRegisterSha256 = createHash('sha256')
  .update(files.get('docs/governance/EVIDENCE_REGISTER.json') ?? '')
  .digest('hex');
const latestStaticEvidence = (evidence.entries ?? [])
  .filter((entry) => entry.evidence_id.startsWith('EVD-CTRL001-STATIC-'))
  .at(-1);
pass(latestStaticEvidence?.identity === `sha256:${candidateMaterialSha256}`,
  'latest combined source-check evidence must match the computed candidate material digest');
if (failures.length > 0) {
  console.error(JSON.stringify({
    status: 'FAIL',
    node: process.versions.node,
    files_checked: requiredFiles.length,
    migration_sha256: migrationSha256,
    candidate_material_sha256: candidateMaterialSha256,
    evidence_register_sha256: evidenceRegisterSha256,
    failures,
    warnings
  }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'STATIC_LINT_PASS_NOT_CTRL001_PASS',
  node: process.versions.node,
  files_checked: requiredFiles.length,
  migration_sha256: migrationSha256,
  candidate_material_sha256: candidateMaterialSha256,
  evidence_register_sha256: evidenceRegisterSha256,
  warnings,
  ctrl001_acceptance: 'NO-PASS: PostgreSQL execution and semantic no-secret/no-Product-data proof remain unverified'
}, null, 2));
