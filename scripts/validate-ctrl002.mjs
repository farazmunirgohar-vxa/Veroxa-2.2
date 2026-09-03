import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const pass = (condition, message) => {
  if (!condition) failures.push(message);
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const predecessor = Object.freeze({
  commit: '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
  tree: 'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
  workflowRunId: 33583027916,
  workflowJobId: 100101183541,
  verifierCommentId: 5503472695,
  candidateSha256: '5779b2a1f7defda62dd963d3040d42ce0117d73280bebd2283941efe2f618cff',
  manualSha256: '09f712cda4e8886da05777f76507a8460cf0c8af9e88bf40b6e4532a821ca97c'
});

const blockedCtrl002 = Object.freeze({
  commit: 'b0b82424c84c6c1f27a337296fcc8f2660307919',
  tree: '826591ab39847ddf59f428611cdc846d0a35c981',
  workflowRunId: 33588479463,
  workflowJobId: 100117437631,
  sourceBundleSha256: '59cd0a0672cab841054356113dc4e16e66935bc061976a837e5718f5d2f889b0',
  verifierCommentId: 5504163174
});

const dependencyBlockedCtrl002 = Object.freeze({
  commit: 'b37e330f352c99cf0e22b4f2215bbd4407fb8de0',
  tree: 'ab50699b3c633c8c2f143e964ae1038e1e6c963f',
  parent: 'b0b82424c84c6c1f27a337296fcc8f2660307919',
  workflowRunId: 33596833080,
  workflowJobId: 100141870698,
  sourceBundleSha256: 'b1110f541222611a001416b85b72aa5ea01e788c9fe8f79b1752a01dffc54cdf',
  verifierCommentId: 5505664649,
  blockingCommentId: 5505684305
});

const failedCandidate = Object.freeze({
  commit: 'be8a36a4f0278890d246c3372269f5c049ddd6ca',
  tree: 'b53035a46237126aee78ca93c9908788487bf095',
  parent: 'b37e330f352c99cf0e22b4f2215bbd4407fb8de0',
  workflowRunId: 33696236524,
  workflowJobId: 100465590531,
  sourceBundleSha256: '35cd4ccdecb93491e6376aae1ddb10c6a0ecc1f1ed727b8b949852175cc9348d',
  correctionCommentId: 5518055409,
  failureCommentId: 5518062690
});

const atomicPassDeniedCtrl002 = Object.freeze({
  commit: '577e7cdb5adc05321e7f37ec15b259265563a05f',
  tree: '368cb562c15baa99a0eb8454ccb56f23933072d2',
  parent: 'be8a36a4f0278890d246c3372269f5c049ddd6ca',
  workflowRunId: 33697035388,
  workflowJobId: 100468032950,
  sourceBundleSha256: '74e32a5e4f03061ebaa968502ac019ecb60446ef574cc690aba70c379a047208',
  workflowCheckpointCommentId: 5518167795,
  verifierCommentId: 5518235862,
  blockingCommentId: 5518241743
});

const authorization008Execution1 = Object.freeze({
  commit: '5f2c08cabdc61b6735b5af9a716d2cc6ec775a2b',
  tree: '2966890e631c0f5caeb8d29b05e3a2f07296d31a',
  parent: '577e7cdb5adc05321e7f37ec15b259265563a05f',
  sourceBundleSha256: '096815f1cc975ea5cc442a15da35caf5874afcd0aab63fa04efec5eaa8e7fab1',
  workflowRunId: 33709834323,
  workflowJobId: 100506751513,
  workflowResult: 'FAILURE_SQLSTATE_42601_BEFORE_CTRL002_MIGRATION_OR_TESTS',
  sourceCheckpointCommentId: 5519683950,
  failureCheckpointCommentId: 5519698337,
  artifactCount: 0,
  sqlstate: '42601'
});

const authorization008Execution2 = Object.freeze({
  commit: '0504919d967472ec52fb43dffe42ab4e2d375e4f',
  tree: '7952c72360994a6b44b8fc5c4ac7181bcce67493',
  parent: '5f2c08cabdc61b6735b5af9a716d2cc6ec775a2b',
  sourceBundleSha256: 'c918a43b77f2faeda3badfce231d63d1467b9c00ca47b0d597d541db73b004e0',
  workflowRunId: 33711255320,
  workflowJobId: 100511023348,
  workflowResult: 'FAILURE_SQLSTATE_42501_OWNER_FK_FOR_KEY_SHARE',
  sourceCheckpointCommentId: 5519866878,
  terminalBlockingCommentId: 5519890361,
  artifactCount: 0,
  sqlstate: '42501'
});

const authorization009Execution1 = Object.freeze({
  commit: 'ce347134440690a1c036c0c5d458ac1fcf8c7b0d',
  tree: '909eae54060d4f8d1ca6d7df95f7977358807791',
  parent: '0504919d967472ec52fb43dffe42ab4e2d375e4f',
  sourceBundleSha256: '1a33bccc2b1c94a9e011d3ac2c0c967878eba22dfcb3799fc3c45c348b1e38a2',
  workflowRunId: 33715294580,
  workflowJobId: 100523089025,
  workflowResult: 'FAILURE_INVALID_OWNER_STATUS_ENUM_FIXTURE_BEFORE_ACL_PROOF',
  sourceCheckpointCommentId: 5520374348,
  failureCheckpointCommentId: 5520384468,
  artifactCount: 0
});

const authorization009Execution2 = Object.freeze({
  commit: 'd14c55b5709827d812ca8c05f6ff41d7fdf1c455',
  tree: '47548266dafb3573451ade34489bae5764b99421',
  parent: 'ce347134440690a1c036c0c5d458ac1fcf8c7b0d',
  sourceBundleSha256: 'a8c2bc19f85e11792d6b1ec9d48d5e2ebf9684e456b33e3cedb7379cb54d71a4',
  workflowRunId: 33716507923,
  workflowJobId: 100526708378,
  workflowResult: 'FAILURE_PENDING_TRIGGER_EVENTS_BEFORE_LEGACY_MALFORMED_PASS_PROOF',
  sourceCheckpointCommentId: 5520595048,
  failureCheckpointCommentId: 5520609999,
  artifactCount: 0
});

const preAuthorization009WorkflowRunIds = Object.freeze([
  33587751894,
  33588112124,
  33588479463,
  33596833080,
  33696236524,
  33697035388,
  33709834323,
  33711255320
]);
const historicalCtrl002WorkflowRunIds = Object.freeze([
  ...preAuthorization009WorkflowRunIds,
  authorization009Execution1.workflowRunId,
  authorization009Execution2.workflowRunId
]);

const frozenCtrl002WorkflowSha256 =
  '5c5fdf40758b7f7efe4c9b9a88638073a57b799eea9b00141a0a984b063a7657';

const protectedCtrl001 = Object.freeze({
  '.github/workflows/ctrl001.yml': 'dc99786f0d157e75efa5ed674f39089281fa62e6b0b6ea8806e326f7f6aad46e',
  'db/migrations/001_build_control_ctrl001.sql': 'd85c51fff246884524ab4249cecb66155b26d9731f24a140042d441c4dee9ce3',
  'db/bootstrap/bootstrap_ctrl001.psql': '4e5a2f7ff9e3ab2e54b9e896c787c49ea35a78a99d56740ea4e3f5616aea015b',
  'db/tests/001_ctrl001.sql': '3145e23f3633fe9f40348f137f7c58f0a0fa7fa1431d36cf17f043f05e86faac',
  'db/tests/pre_bootstrap_absent.sql': '711ad4202674afbf024e61620874c4d78b308ad06718d15e7d0e7c6295475ef6',
  'db/tests/post_failure_absent.sql': '196f5cf4516cd95ff7ed336f37f7f0f12e45ca89db3a78c970fe2329deba3bc5',
  'db/tests/bootstrap_readback.sql': 'f01437929d2c5d5574b6546ab7693c90cf9e1727252d4bbc02f14e0214b24322',
  'db/tests/backup_restore_readback.sql': 'f038b334fff3e877ac1b297b00ba9eb576b767b9dd76738a21f43ac8c7226263',
  'db/tests/catalog_fingerprint.sql': '859dc0ee333b7dfb52c90e8e6132b44eebb6edf191480e9bc503b57a84824a4e',
  'db/tests/concurrency_setup.sql': '1fce18cfc1e99b52390cf5bf58fb90500aa0179f5754902a78bae203332d6c92',
  'db/tests/concurrency_contender.sql': 'd370206692d0f4289b9901b2bccec6cb73afca2fb04c7b83ff6f4e8b212eefac',
  'db/tests/concurrency_contender_a.sql': '87efca2bbb4c3e4bde7f4365d3fcf8a439934550cd7a1248bc4805d78932e319',
  'db/tests/concurrency_contender_b.sql': 'd0ddb7ae6d9207e5c33b761e79a5acae755638c368c9149dd0e762ffa06d2e7b',
  'db/tests/concurrency_verify.sql': 'b67094936a6789ba9d8c30805411d836f7dab080b8709d3813a26cdbe72f63be',
  'scripts/test-postgres.mjs': 'd4df5d42d23ea9d323e2373b25b18dba19ede426d98662548d4a13ce4c46b471',
  'scripts/validate.mjs': '5cf859a4c657c2a04a3cd05e00ba0e94614f88a864a4b09110f1ff4d99ce643a',
  'ci/drafts/ctrl001.github-actions.yml': 'e34b1cd07b8fc39efdb8c4489b842af94972ef20696fbfbca35559f938da8dfd',
  'docs/tasks/CTRL-001.json': 'f8177cd32b73eaa3e7c35d3d4ab2f8089b784f1ab88dc2c0df6019572dca48e9',
  'docs/evidence/CTRL-001-PASS.json': 'e9b4ff383c0ca97f1e52bc32bc220bf8bbd04d0ff0dbb3eb6387a24becc9186c'
});

const ctrl002Files = [
  'AGENTS.md',
  'README.md',
  'package.json',
  'package-lock.json',
  'docs/ACTIVE_DOCS_INDEX.md',
  'docs/current-state/CS-20260901-001.json',
  'docs/governance/AUTHORIZATION_REGISTER.json',
  'docs/governance/EVIDENCE_REGISTER.json',
  'docs/programs/PROGRAM-A.json',
  'docs/programs/GATE-001.json',
  'docs/tasks/CTRL-001.json',
  'docs/tasks/CTRL-002.json',
  'docs/evidence/CTRL-001-PASS.json',
  'db/migrations/002_build_control_program_dag.sql',
  'db/bootstrap/bootstrap_ctrl002.psql',
  'db/tests/pre_ctrl002_absent.sql',
  'db/tests/post_ctrl002_failure_absent.sql',
  'db/tests/ctrl002_bootstrap_readback.sql',
  'db/tests/ctrl002_catalog_fingerprint.sql',
  'db/tests/002_ctrl002.sql',
  'scripts/validate-ctrl002.mjs',
  'scripts/test-ctrl002-postgres.mjs',
  'ci/drafts/ctrl002.github-actions.yml'
];
const requiredFiles = [...new Set([...Object.keys(protectedCtrl001), ...ctrl002Files])];
const files = new Map();
for (const relativePath of requiredFiles) {
  try {
    files.set(relativePath, await readFile(resolve(root, relativePath)));
  } catch (error) {
    failures.push(`missing or unreadable ${relativePath}: ${error.message}`);
  }
}

pass(Number.parseInt(process.versions.node.split('.')[0], 10) === 24,
  `Node 24 is required; observed ${process.versions.node}`);
for (const [relativePath, expectedHash] of Object.entries(protectedCtrl001)) {
  pass(sha256(files.get(relativePath) ?? '') === expectedHash,
    `protected CTRL-001 file changed: ${relativePath}`);
}

const text = (relativePath) => files.get(relativePath)?.toString('utf8') ?? '';
const parseJson = (relativePath) => {
  try {
    return JSON.parse(text(relativePath));
  } catch (error) {
    failures.push(`invalid JSON in ${relativePath}: ${error.message}`);
    return {};
  }
};
const program = parseJson('docs/programs/PROGRAM-A.json');
const gate = parseJson('docs/programs/GATE-001.json');
const ctrl001 = parseJson('docs/tasks/CTRL-001.json');
const ctrl002 = parseJson('docs/tasks/CTRL-002.json');
const ctrl001Evidence = parseJson('docs/evidence/CTRL-001-PASS.json');
const currentState = parseJson('docs/current-state/CS-20260901-001.json');
const authorizationRegister = parseJson('docs/governance/AUTHORIZATION_REGISTER.json');
const evidenceRegister = parseJson('docs/governance/EVIDENCE_REGISTER.json');
const packageJson = parseJson('package.json');
const packageLock = parseJson('package-lock.json');
const matchesAuthorization008Execution1 = (record) =>
  record?.commit === authorization008Execution1.commit
  && record?.tree === authorization008Execution1.tree
  && record?.parent === authorization008Execution1.parent
  && record?.source_bundle_sha256 === authorization008Execution1.sourceBundleSha256
  && record?.workflow_run_id === authorization008Execution1.workflowRunId
  && record?.workflow_job_id === authorization008Execution1.workflowJobId
  && record?.workflow_result === authorization008Execution1.workflowResult
  && record?.source_checkpoint_comment_id === authorization008Execution1.sourceCheckpointCommentId
  && record?.failure_checkpoint_comment_id === authorization008Execution1.failureCheckpointCommentId
  && record?.artifact_count === authorization008Execution1.artifactCount;
const matchesAuthorization008Execution2 = (record) =>
  record?.commit === authorization008Execution2.commit
  && record?.tree === authorization008Execution2.tree
  && record?.parent === authorization008Execution2.parent
  && record?.source_bundle_sha256 === authorization008Execution2.sourceBundleSha256
  && record?.workflow_run_id === authorization008Execution2.workflowRunId
  && record?.workflow_job_id === authorization008Execution2.workflowJobId
  && record?.workflow_result === authorization008Execution2.workflowResult
  && record?.source_checkpoint_comment_id === authorization008Execution2.sourceCheckpointCommentId
  && record?.terminal_blocking_comment_id === authorization008Execution2.terminalBlockingCommentId
  && record?.artifact_count === authorization008Execution2.artifactCount;
const matchesAuthorization009Execution1 = (record) =>
  record?.commit === authorization009Execution1.commit
  && record?.tree === authorization009Execution1.tree
  && record?.parent === authorization009Execution1.parent
  && record?.source_bundle_sha256 === authorization009Execution1.sourceBundleSha256
  && record?.workflow_run_id === authorization009Execution1.workflowRunId
  && record?.workflow_job_id === authorization009Execution1.workflowJobId
  && record?.workflow_result === authorization009Execution1.workflowResult
  && record?.source_checkpoint_comment_id === authorization009Execution1.sourceCheckpointCommentId
  && record?.failure_checkpoint_comment_id === authorization009Execution1.failureCheckpointCommentId
  && record?.artifact_count === authorization009Execution1.artifactCount;
const matchesAuthorization009Execution2 = (record) =>
  record?.commit === authorization009Execution2.commit
  && record?.tree === authorization009Execution2.tree
  && record?.parent === authorization009Execution2.parent
  && record?.source_bundle_sha256 === authorization009Execution2.sourceBundleSha256
  && record?.workflow_run_id === authorization009Execution2.workflowRunId
  && record?.workflow_job_id === authorization009Execution2.workflowJobId
  && record?.workflow_result === authorization009Execution2.workflowResult
  && record?.source_checkpoint_comment_id === authorization009Execution2.sourceCheckpointCommentId
  && record?.failure_checkpoint_comment_id === authorization009Execution2.failureCheckpointCommentId
  && record?.artifact_count === authorization009Execution2.artifactCount;

for (const [relativePath, record] of [
  ['docs/programs/PROGRAM-A.json', program],
  ['docs/programs/GATE-001.json', gate],
  ['docs/tasks/CTRL-001.json', ctrl001],
  ['docs/tasks/CTRL-002.json', ctrl002],
  ['docs/evidence/CTRL-001-PASS.json', ctrl001Evidence],
  ['docs/current-state/CS-20260901-001.json', currentState],
  ['docs/governance/AUTHORIZATION_REGISTER.json', authorizationRegister],
  ['docs/governance/EVIDENCE_REGISTER.json', evidenceRegister]
]) {
  for (const field of ['record_id', 'record_type', 'version', 'status', 'owner', 'created_at', 'updated_at', 'supersedes', 'superseded_by']) {
    pass(Object.hasOwn(record, field), `${relativePath} lacks ${field}`);
  }
}

pass(program.record_id === 'PROGRAM-A' && program.finite === true,
  'PROGRAM-A must be a finite controlled program');
pass(program.version === '1.0.9'
  && program.status
    === 'ACTIVE_FINITE_GATE1_WAVE_CTRL002_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3'
  && JSON.stringify(program.supersedes) === JSON.stringify(['PROGRAM-A@1.0.8'])
  && program.superseded_by === null,
  'PROGRAM-A must be the append-only authorization -009 execution-2 fixture-repair successor');
pass(matchesAuthorization008Execution1(program.authorization_008_execution_1_failure)
  && program.authorization_008_execution_1_failure?.classification
    === 'INCIDENTAL_SAME_STRATEGY_IMPLEMENTATION_DEFECT'
  && String(program.authorization_008_execution_1_failure?.repair).includes('authorization_row'),
  'PROGRAM-A must bind the exact authorization -008 execution-1 failure and bounded repair');
pass(matchesAuthorization008Execution2(program.authorization_008_execution_2_failure)
  && program.authorization_008_execution_2_failure?.classification
    === 'ORDINARY_IN_SCOPE_POSTGRESQL_FOREIGN_KEY_ACL_DEFECT'
  && String(program.authorization_008_execution_2_failure?.repair)
    .includes('four exact column-level UPDATE privileges'),
  'PROGRAM-A must bind the exact authorization -008 execution-2 FK failure and -009 repair');
pass(matchesAuthorization009Execution1(program.authorization_009_execution_1_failure)
  && program.authorization_009_execution_1_failure?.classification
    === 'ORDINARY_IN_SCOPE_TEST_FIXTURE_DEFECT'
  && program.authorization_009_execution_1_failure?.prior_failure_fingerprint_absent === true
  && program.authorization_009_execution_1_failure?.measurable_progress === true
  && program.authorization_009_execution_1_failure?.consecutive_no_progress_cycles === 0
  && String(program.authorization_009_execution_1_failure?.repair).includes('retired'),
  'PROGRAM-A must bind the exact authorization -009 execution-1 failure, progress, and valid-enum repair');
pass(matchesAuthorization009Execution2(program.authorization_009_execution_2_failure)
  && program.authorization_009_execution_2_failure?.classification
    === 'ORDINARY_IN_SCOPE_TEST_FIXTURE_SEQUENCING_DEFECT'
  && program.authorization_009_execution_2_failure?.failure_sqlstate_asserted === false
  && program.authorization_009_execution_2_failure?.prior_failure_fingerprint_absent === true
  && program.authorization_009_execution_2_failure?.measurable_progress === true
  && program.authorization_009_execution_2_failure?.consecutive_no_progress_cycles === 0
  && program.authorization_009_execution_2_failure?.complete_log_fetch_count === 1
  && String(program.authorization_009_execution_2_failure?.repair).includes('ALL IMMEDIATE')
  && String(program.authorization_009_execution_2_failure?.repair).includes('ALL DEFERRED'),
  'PROGRAM-A must bind the exact authorization -009 execution-2 failure, progress, and pending-trigger repair');
pass(program.active_wave?.wave_id === 'WAVE-G1-001'
  && program.active_wave?.control_epoch === 1
  && program.active_wave?.branch === 'build/gate1-ctrl-002'
  && program.active_wave?.stacked_base === 'build/gate1-ctrl-001',
  'PROGRAM-A must bind the exact active wave, epoch, head, and stacked base');
const finiteTaskIds = Array.from({ length: 8 }, (_, index) => `CTRL-${String(index + 1).padStart(3, '0')}`);
pass(JSON.stringify(program.active_wave?.task_ids) === JSON.stringify(finiteTaskIds),
  'PROGRAM-A finite task set must be CTRL-001 through CTRL-008');
pass(JSON.stringify((program.dependency_dag ?? []).map((edge) => edge.task_id)) === JSON.stringify(finiteTaskIds),
  'PROGRAM-A dependency DAG must cover the entire finite task set exactly once');
pass((program.dependency_dag ?? []).every((edge, index) =>
  JSON.stringify(edge.depends_on) === JSON.stringify(index === 0 ? [] : [finiteTaskIds[index - 1]])),
  'PROGRAM-A dependency DAG must be the approved finite Gate 1 chain');
pass((program.gate_exit_coverage ?? []).length === 8
  && new Set((program.gate_exit_coverage ?? []).flatMap((entry) => entry.covered_by)).size === 8,
  'PROGRAM-A must provide complete one-to-one Gate 1 exit coverage');
pass(program.authority?.authorization_id === 'VXA-AUTH-G1A-2026-09-03-009'
  && program.authority?.authorization_version === '1.0.0'
  && program.authority?.correction_strategy === 'guardian-owned-canonical-atomic-pass-integrity'
  && program.authority?.correction_strategies_authorized === 1
  && program.authority?.correction_strategies_used === 1
  && program.authority?.maximum_workflow_executions === 6
  && program.authority?.workflow_executions_used === 2
  && program.authority?.workflow_executions_remaining === 4
  && program.authority?.normal_workflow_executions === 3
  && program.authority?.normal_workflow_executions_used === 2
  && program.authority?.normal_workflow_executions_remaining === 1
  && program.authority?.audited_workflow_executions === 2
  && program.authority?.reserved_final_workflow_executions === 1
  && program.authority?.final_independent_verifier_count === 1
  && program.authority?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && program.irreversible_wave_freeze?.terminal_supersession_reopens_graph === false
  && JSON.stringify(program.irreversible_wave_freeze?.later_compilation_requires)
    === JSON.stringify(['new wave identity', 'strictly newer control epoch'])
  && program.dependency_integrity?.task_version_one_status === 'planned only'
  && program.dependency_integrity?.dependency_admission_requires_current_heads === true
  && program.dependency_integrity?.coverage_admission_requires_current_head === true
  && program.dependency_integrity?.activation_requires_current_head_for_every_task === true
  && program.dependency_integrity?.missing_predecessor_head_is_satisfied === false
  && program.dependency_integrity?.atomic_closeout_rejects_incomplete_wave_graph === true
  && program.dependency_integrity?.authoritative_pass_requires_complete_canonical_atomic_bundle === true
  && program.dependency_integrity?.eligibility_requires_complete_canonical_atomic_pass_bundle === true
  && program.dependency_integrity?.ordinary_owner_role_may_construct_authoritative_pass === false
  && program.dependency_integrity?.legacy_malformed_incomplete_or_headless_pass_is_satisfied === false
  && program.dependency_integrity?.bootstrap_pass_exception === null,
  'PROGRAM-A must bind the authorized irreversible freeze, dependency, and atomic-PASS integrity');

pass(ctrl002.task_id === 'CTRL-002' && ctrl002.program_id === 'PROGRAM-A'
  && ctrl002.gate_id === 'GATE-001', 'CTRL-002 task identity is inconsistent');
pass(ctrl002.version === '1.0.11'
  && ctrl002.status === 'AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3'
  && JSON.stringify(ctrl002.supersedes) === JSON.stringify(['CTRL-002@1.0.10'])
  && ctrl002.superseded_by === null
  && ctrl002.pass_claim === false,
  'CTRL-002 must be the append-only authorization -009 execution-2 fixture-repair successor without PASS');
pass(matchesAuthorization008Execution1(ctrl002.authorization_008_execution_1_failure)
  && ctrl002.authorization_008_execution_1_failure?.classification
    === 'INCIDENTAL_SAME_STRATEGY_IMPLEMENTATION_DEFECT'
  && String(ctrl002.authorization_008_execution_1_failure?.repair).includes('authorization_row')
  && ctrl002.source_binding?.execution_1_commit === authorization008Execution1.commit
  && ctrl002.source_binding?.execution_1_tree === authorization008Execution1.tree
  && ctrl002.source_binding?.execution_1_parent === authorization008Execution1.parent
  && ctrl002.source_binding?.execution_1_source_bundle_sha256
    === authorization008Execution1.sourceBundleSha256,
  'CTRL-002 must bind the exact authorization -008 execution-1 failure and bounded repair');
pass(matchesAuthorization008Execution2(ctrl002.authorization_008_execution_2_failure)
  && ctrl002.authorization_008_execution_2_failure?.classification
    === 'ORDINARY_IN_SCOPE_POSTGRESQL_FOREIGN_KEY_ACL_DEFECT'
  && String(ctrl002.authorization_008_execution_2_failure?.failure_fingerprint)
    .includes('SQLSTATE 42501')
  && ctrl002.source_binding?.execution_2_commit === authorization008Execution2.commit
  && ctrl002.source_binding?.execution_2_tree === authorization008Execution2.tree
  && ctrl002.source_binding?.execution_2_parent === authorization008Execution2.parent
  && ctrl002.source_binding?.execution_2_source_bundle_sha256
    === authorization008Execution2.sourceBundleSha256,
  'CTRL-002 must bind the exact authorization -008 execution-2 FK failure and repair');
pass(matchesAuthorization009Execution1(ctrl002.authorization_009_execution_1_failure)
  && ctrl002.authorization_009_execution_1_failure?.classification
    === 'ORDINARY_IN_SCOPE_TEST_FIXTURE_DEFECT'
  && ctrl002.authorization_009_execution_1_failure?.prior_failure_fingerprint_absent === true
  && ctrl002.authorization_009_execution_1_failure?.measurable_progress === true
  && ctrl002.authorization_009_execution_1_failure?.consecutive_no_progress_cycles === 0
  && String(ctrl002.authorization_009_execution_1_failure?.repair).includes('retired')
  && ctrl002.source_binding?.authorization_009_execution_1_commit
    === authorization009Execution1.commit
  && ctrl002.source_binding?.authorization_009_execution_1_tree
    === authorization009Execution1.tree
  && ctrl002.source_binding?.authorization_009_execution_1_parent
    === authorization009Execution1.parent
  && ctrl002.source_binding?.authorization_009_execution_1_source_bundle_sha256
    === authorization009Execution1.sourceBundleSha256
  && matchesAuthorization009Execution2(ctrl002.authorization_009_execution_2_failure)
  && ctrl002.authorization_009_execution_2_failure?.classification
    === 'ORDINARY_IN_SCOPE_TEST_FIXTURE_SEQUENCING_DEFECT'
  && ctrl002.authorization_009_execution_2_failure?.failure_sqlstate_asserted === false
  && ctrl002.authorization_009_execution_2_failure?.prior_failure_fingerprint_absent === true
  && ctrl002.authorization_009_execution_2_failure?.measurable_progress === true
  && ctrl002.authorization_009_execution_2_failure?.consecutive_no_progress_cycles === 0
  && ctrl002.authorization_009_execution_2_failure?.complete_log_fetch_count === 1
  && ctrl002.source_binding?.authorization_009_execution_2_commit
    === authorization009Execution2.commit
  && ctrl002.source_binding?.authorization_009_execution_2_tree
    === authorization009Execution2.tree
  && ctrl002.source_binding?.authorization_009_execution_2_parent
    === authorization009Execution2.parent
  && ctrl002.source_binding?.authorization_009_execution_2_source_bundle_sha256
    === authorization009Execution2.sourceBundleSha256
  && ctrl002.source_binding?.candidate_commit
    === 'PENDING_AUTH009_EXECUTION3_REPAIRED_EXACT_HEAD'
  && ctrl002.source_binding?.candidate_tree
    === 'PENDING_AUTH009_EXECUTION3_REPAIRED_EXACT_TREE',
  'CTRL-002 must bind exact authorization -009 executions 1 and 2 and claim no future candidate identity');
pass(ctrl002.authorization?.authorization_id === 'VXA-AUTH-G1A-2026-09-03-009'
  && ctrl002.authorization?.authorization_version === '1.0.0'
  && ctrl002.authorization?.maximum_external_spend === 0
  && ctrl002.authorization?.maximum_job_minutes_per_run === 12
  && ctrl002.authorization?.correction_strategy === 'guardian-owned-canonical-atomic-pass-integrity'
  && ctrl002.authorization?.maximum_workflow_executions === 6
  && ctrl002.authorization?.workflow_executions_used === 2
  && ctrl002.authorization?.workflow_executions_remaining === 4
  && ctrl002.authorization?.normal_workflow_executions === 3
  && ctrl002.authorization?.normal_workflow_executions_used === 2
  && ctrl002.authorization?.normal_workflow_executions_remaining === 1
  && ctrl002.authorization?.audited_workflow_executions === 2
  && ctrl002.authorization?.reserved_final_workflow_executions === 1
  && ctrl002.authorization?.final_independent_verifier_count === 1
  && ctrl002.authorization?.preferred_verifier_model === 'GPT-5.6-sol'
  && ctrl002.authorization?.preferred_verifier_reasoning === 'Ultra'
  && ctrl002.authorization?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && ctrl002.authorization?.replacement_verifier_permitted_only_if_preferred_unavailable === true
  && ctrl002.authorization?.verifier_subagents_permitted === 0
  && ctrl002.verification?.workflow_state
    === 'AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3',
  'CTRL-002 must bind the exact zero-cost atomic-PASS-integrity correction authorization');
const currentPendingAcceptanceCriteria = new Set([
  'CTRL-002-AC-003', 'CTRL-002-AC-006', 'CTRL-002-AC-007'
]);
pass((ctrl002.acceptance_criteria ?? []).filter((criterion) =>
  currentPendingAcceptanceCriteria.has(criterion.criterion_id)).length === 3
  && (ctrl002.acceptance_criteria ?? []).filter((criterion) =>
    currentPendingAcceptanceCriteria.has(criterion.criterion_id)).every((criterion) =>
    criterion.state === 'AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3'),
  'CTRL-002 active atomic-PASS acceptance criteria must route to the exact execution-3 repair state');
const declaredByteIdenticalSurfaces = ctrl002.byte_identical_surfaces ?? [];
const expectedByteIdenticalSurfaces = [
  ...Object.keys(protectedCtrl001),
  '.github/workflows/ctrl002.yml',
  'ci/drafts/ctrl002.github-actions.yml'
].sort();
pass(declaredByteIdenticalSurfaces.length
    === new Set(declaredByteIdenticalSurfaces).size
  && JSON.stringify([...declaredByteIdenticalSurfaces].sort())
    === JSON.stringify(expectedByteIdenticalSurfaces),
  'CTRL-002 byte-identical surface declaration must match every protected file');
pass(ctrl002.predecessor?.commit === predecessor.commit
  && ctrl002.predecessor?.tree === predecessor.tree
  && ctrl002.predecessor?.workflow_run_id === predecessor.workflowRunId
  && ctrl002.predecessor?.workflow_job_id === predecessor.workflowJobId
  && ctrl002.predecessor?.verifier_comment_id === predecessor.verifierCommentId
  && ctrl002.predecessor?.candidate_sha256 === predecessor.candidateSha256,
  'CTRL-002 predecessor binding differs from the exact verified CTRL-001 evidence');
pass(ctrl002.governing_source?.sha256 === predecessor.manualSha256,
  'CTRL-002 governing manual hash is incorrect');
pass(ctrl002.blocked_predecessor?.commit === blockedCtrl002.commit
  && ctrl002.blocked_predecessor?.tree === blockedCtrl002.tree
  && ctrl002.blocked_predecessor?.workflow_run_id === blockedCtrl002.workflowRunId
  && ctrl002.blocked_predecessor?.workflow_job_id === blockedCtrl002.workflowJobId
  && ctrl002.blocked_predecessor?.source_bundle_sha256 === blockedCtrl002.sourceBundleSha256
  && ctrl002.blocked_predecessor?.independent_verifier_decision === 'DENY'
  && ctrl002.blocked_predecessor?.independent_verifier_comment_id === blockedCtrl002.verifierCommentId,
  'CTRL-002 task lacks the exact successful-but-denied predecessor binding');
pass(ctrl002.dependency_blocked_predecessor?.commit === dependencyBlockedCtrl002.commit
  && ctrl002.dependency_blocked_predecessor?.tree === dependencyBlockedCtrl002.tree
  && ctrl002.dependency_blocked_predecessor?.parent === dependencyBlockedCtrl002.parent
  && ctrl002.dependency_blocked_predecessor?.workflow_run_id === dependencyBlockedCtrl002.workflowRunId
  && ctrl002.dependency_blocked_predecessor?.workflow_job_id === dependencyBlockedCtrl002.workflowJobId
  && ctrl002.dependency_blocked_predecessor?.source_bundle_sha256 === dependencyBlockedCtrl002.sourceBundleSha256
  && ctrl002.dependency_blocked_predecessor?.independent_verifier_decision === 'DENY'
  && ctrl002.dependency_blocked_predecessor?.independent_verifier_comment_id === dependencyBlockedCtrl002.verifierCommentId
  && ctrl002.dependency_blocked_predecessor?.terminal_blocking_comment_id === dependencyBlockedCtrl002.blockingCommentId,
  'CTRL-002 task lacks the exact dependency-integrity DENY predecessor binding');
pass(ctrl002.atomic_pass_integrity_blocked_predecessor?.commit === atomicPassDeniedCtrl002.commit
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.tree === atomicPassDeniedCtrl002.tree
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.parent === atomicPassDeniedCtrl002.parent
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.workflow_run_id
    === atomicPassDeniedCtrl002.workflowRunId
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.workflow_job_id
    === atomicPassDeniedCtrl002.workflowJobId
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.source_bundle_sha256
    === atomicPassDeniedCtrl002.sourceBundleSha256
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.workflow_checkpoint_comment_id
    === atomicPassDeniedCtrl002.workflowCheckpointCommentId
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.independent_verifier_decision === 'DENY'
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.independent_verifier_comment_id
    === atomicPassDeniedCtrl002.verifierCommentId
  && ctrl002.atomic_pass_integrity_blocked_predecessor?.terminal_blocking_comment_id
    === atomicPassDeniedCtrl002.blockingCommentId,
  'CTRL-002 task lacks the exact atomic-PASS-integrity DENY predecessor binding');
pass(ctrl001Evidence.source?.commit === predecessor.commit
  && ctrl001Evidence.source?.tree === predecessor.tree
  && ctrl001Evidence.source?.candidate_sha256 === predecessor.candidateSha256
  && ctrl001Evidence.workflow?.run_id === predecessor.workflowRunId
  && ctrl001Evidence.workflow?.job_id === predecessor.workflowJobId
  && ctrl001Evidence.verifier?.pull_request_comment_id === predecessor.verifierCommentId
  && ctrl001Evidence.verifier?.decision === 'PASS',
  'durable CTRL-001 PASS evidence is incomplete or contradictory');
pass(ctrl001Evidence.governing_manual_sha256 === predecessor.manualSha256,
  'CTRL-001 PASS evidence must bind the governing manual');
pass(ctrl001.status === 'PASSED' && ctrl001.pass_claim === true,
  'CTRL-001 task record must be immutably superseded to PASSED');
pass(gate.version === '1.0.15'
  && gate.status
    === 'ACTIVE_CTRL001_PASS_CTRL002_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3'
  && JSON.stringify(gate.supersedes) === JSON.stringify(['GATE-001@1.0.14'])
  && gate.superseded_by === null
  && matchesAuthorization008Execution1(gate.authorization_008_execution_1_failure)
  && gate.authorization_008_execution_1_failure?.classification
    === 'INCIDENTAL_SAME_STRATEGY_IMPLEMENTATION_DEFECT',
  'GATE-001 must be the append-only authorization -009 recovery successor');
pass(matchesAuthorization008Execution2(gate.authorization_008_execution_2_failure)
  && gate.authorization_008_execution_2_failure?.classification
    === 'ORDINARY_IN_SCOPE_POSTGRESQL_FOREIGN_KEY_ACL_DEFECT',
  'GATE-001 must preserve the exact authorization -008 execution-2 FK failure');
pass(matchesAuthorization009Execution1(gate.authorization_009_execution_1_failure)
  && gate.authorization_009_execution_1_failure?.classification
    === 'ORDINARY_IN_SCOPE_TEST_FIXTURE_DEFECT'
  && gate.authorization_009_execution_1_failure?.prior_failure_fingerprint_absent === true
  && gate.authorization_009_execution_1_failure?.measurable_progress === true
  && gate.authorization_009_execution_1_failure?.consecutive_no_progress_cycles === 0,
  'GATE-001 must preserve exact authorization -009 execution-1 failure and progress evidence');
pass(matchesAuthorization009Execution2(gate.authorization_009_execution_2_failure)
  && gate.authorization_009_execution_2_failure?.classification
    === 'ORDINARY_IN_SCOPE_TEST_FIXTURE_SEQUENCING_DEFECT'
  && gate.authorization_009_execution_2_failure?.failure_sqlstate_asserted === false
  && gate.authorization_009_execution_2_failure?.prior_failure_fingerprint_absent === true
  && gate.authorization_009_execution_2_failure?.measurable_progress === true
  && gate.authorization_009_execution_2_failure?.consecutive_no_progress_cycles === 0
  && gate.authorization_009_execution_2_failure?.complete_log_fetch_count === 1,
  'GATE-001 must preserve exact authorization -009 execution-2 failure and progress evidence');
pass(gate.active_task === 'CTRL-002' && /CTRL.?001.*PASS/i.test(gate.status)
  && gate.authority?.authorization_id === 'VXA-AUTH-G1A-2026-09-03-009'
  && gate.authority?.authorization_version === '1.0.0'
  && gate.authority?.correction_strategy === 'guardian-owned-canonical-atomic-pass-integrity'
  && gate.authority?.maximum_workflow_executions === 6
  && gate.authority?.workflow_executions_used === 2
  && gate.authority?.workflow_executions_remaining === 4
  && gate.authority?.normal_workflow_executions === 3
  && gate.authority?.normal_workflow_executions_used === 2
  && gate.authority?.normal_workflow_executions_remaining === 1
  && gate.authority?.audited_workflow_executions === 2
  && gate.authority?.reserved_final_workflow_executions === 1
  && gate.authority?.final_independent_verifier_count === 1
  && gate.authority?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && gate.budget?.maximum_ctrl002_workflow_executions_this_authorization === 6
  && gate.budget?.observed_ctrl002_workflow_executions_before_this_authorization
    === preAuthorization009WorkflowRunIds.length
  && gate.budget?.observed_ctrl002_workflow_executions_total
    === historicalCtrl002WorkflowRunIds.length
  && gate.budget?.ctrl002_workflow_executions_used_this_authorization === 2
  && gate.budget?.ctrl002_workflow_executions_remaining_this_authorization === 4
  && gate.budget?.normal_workflow_executions === 3
  && gate.budget?.normal_workflow_executions_used === 2
  && gate.budget?.normal_workflow_executions_remaining === 1
  && gate.budget?.audited_workflow_executions === 2
  && gate.budget?.reserved_final_workflow_executions === 1,
  'Gate 1 must show CTRL-001 PASS and CTRL-002 active');
pass(JSON.stringify((ctrl002.failure_and_repair?.attempts ?? []).map((attempt) => attempt.run_id))
    === JSON.stringify(historicalCtrl002WorkflowRunIds),
  'CTRL-002 history and Gate 1 workflow counts must bind all eight pre-authorization runs and authorization -009 executions 1 and 2');
const authorization009Execution2Attempt = ctrl002.failure_and_repair?.attempts?.at(-1);
pass(ctrl002.failure_and_repair?.maximum_workflow_executions_this_authorization === 6
  && ctrl002.failure_and_repair?.workflow_executions_used_this_authorization === 2
  && ctrl002.failure_and_repair?.workflow_executions_remaining_this_authorization === 4
  && ctrl002.failure_and_repair?.normal_workflow_executions === 3
  && ctrl002.failure_and_repair?.normal_workflow_executions_used === 2
  && ctrl002.failure_and_repair?.normal_workflow_executions_remaining === 1
  && authorization009Execution2Attempt?.run_id === authorization009Execution2.workflowRunId
  && authorization009Execution2Attempt?.job_id === authorization009Execution2.workflowJobId
  && authorization009Execution2Attempt?.head === authorization009Execution2.commit
  && authorization009Execution2Attempt?.tree === authorization009Execution2.tree
  && authorization009Execution2Attempt?.parent === authorization009Execution2.parent
  && authorization009Execution2Attempt?.source_bundle_sha256
    === authorization009Execution2.sourceBundleSha256
  && authorization009Execution2Attempt?.result
    === 'FAILED_PENDING_TRIGGER_EVENTS_BEFORE_LEGACY_MALFORMED_PASS_PROOF'
  && authorization009Execution2Attempt?.source_checkpoint_comment_id
    === authorization009Execution2.sourceCheckpointCommentId
  && authorization009Execution2Attempt?.failure_checkpoint_comment_id
    === authorization009Execution2.failureCheckpointCommentId
  && authorization009Execution2Attempt?.artifact_count === authorization009Execution2.artifactCount
  && authorization009Execution2Attempt?.failure_sqlstate_asserted === false
  && authorization009Execution2Attempt?.prior_failure_fingerprint_absent === true
  && authorization009Execution2Attempt?.measurable_progress === true
  && authorization009Execution2Attempt?.consecutive_no_progress_cycles === 0
  && authorization009Execution2Attempt?.complete_log_fetch_count === 1,
  'CTRL-002 task must bind execution-2 attempt evidence and exact remaining workflow budget');
pass(ctrl002.evidence_refs?.slice(-4).join(':')
    === 'EVD-CTRL002-CI-009:EVD-CTRL002-REPAIR-006:EVD-CTRL002-CI-010:EVD-CTRL002-REPAIR-007'
  && program.pass_claim === false
  && gate.pass_claim === false
  && gate.completion_claim === false
  && currentState.task_pass_claims?.['CTRL-002'] === false
  && evidenceRegister.pass_claim === false
  && evidenceRegister.task_pass_claims?.['CTRL-002'] === false,
  'execution-2 repair routing must preserve explicit no-PASS state across controlled records');
pass(currentState.version === '1.0.17'
  && currentState.status
    === 'OBSERVED_CTRL001_PASS_CTRL002_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_FAILURE_REPAIR_PENDING_EXECUTION3'
  && JSON.stringify(currentState.supersedes) === JSON.stringify(['CS-20260901-001@1.0.16'])
  && currentState.superseded_by === null,
  'Current State must be the append-only authorization -009 execution-2 fixture-repair successor');
pass(currentState.authorization?.authorization_id === 'VXA-AUTH-G1A-2026-09-03-009'
  && currentState.authorization?.authorization_version === '1.0.0'
  && currentState.authorization?.atomic_pass_integrity_strategies_authorized === 1
  && currentState.authorization?.atomic_pass_integrity_strategies_used === 1
  && currentState.authorization?.maximum_workflow_executions === 6
  && currentState.authorization?.workflow_executions_used === 2
  && currentState.authorization?.workflow_executions_remaining === 4
  && currentState.authorization?.normal_workflow_executions === 3
  && currentState.authorization?.normal_workflow_executions_used === 2
  && currentState.authorization?.normal_workflow_executions_remaining === 1
  && currentState.authorization?.audited_workflow_executions === 2
  && currentState.authorization?.reserved_final_workflow_executions === 1
  && currentState.authorization?.final_independent_verifier_count === 1
  && currentState.authorization?.final_independent_verifier_model === 'GPT-5.6-sol'
  && currentState.authorization?.final_independent_verifier_reasoning === 'Ultra'
  && currentState.authorization?.preferred_verifier_comment_to_reuse === atomicPassDeniedCtrl002.verifierCommentId
  && currentState.authorization?.replacement_verifier_only_if_preferred_unavailable === true,
  'Current State must bind the active CTRL-002 authorization');
const githubObservation = (currentState.systems ?? []).find((entry) =>
  entry.observation_id === 'OBS-GITHUB-REPO-001');
const ciObservation = (currentState.systems ?? []).find((entry) =>
  entry.observation_id === 'OBS-GITHUB-CI-001');
pass(githubObservation?.observed_identity?.successor_pull_request?.frozen_dependency_blocked_head_sha
    === dependencyBlockedCtrl002.commit
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_dependency_blocked_tree_sha
    === dependencyBlockedCtrl002.tree
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_dependency_blocked_parent_sha
    === dependencyBlockedCtrl002.parent
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_007_execution_1_head_sha
    === failedCandidate.commit
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_007_execution_1_tree_sha
    === failedCandidate.tree
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_007_execution_1_parent_sha
    === failedCandidate.parent,
  'Current State lacks the frozen predecessor or exact authorization -007 execution-1 PR #2 head');
pass(ciObservation?.observed_identity?.ctrl002_run_4_id === String(dependencyBlockedCtrl002.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_4_job_id === String(dependencyBlockedCtrl002.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_4_head === dependencyBlockedCtrl002.commit
  && ciObservation?.observed_identity?.ctrl002_run_4_tree === dependencyBlockedCtrl002.tree
  && ciObservation?.observed_identity?.ctrl002_run_4_source_bundle_sha256 === dependencyBlockedCtrl002.sourceBundleSha256
  && String(ciObservation?.observed_identity?.ctrl002_run_4_independent_verifier_result)
    .includes(String(dependencyBlockedCtrl002.verifierCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_4_terminal_blocker)
    .includes(String(dependencyBlockedCtrl002.blockingCommentId)),
  'Current State lacks exact run 4, replacement-verifier DENY, or terminal blocker evidence');
pass(ciObservation?.observed_identity?.ctrl002_run_5_id === String(failedCandidate.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_5_job_id === String(failedCandidate.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_5_head === failedCandidate.commit
  && ciObservation?.observed_identity?.ctrl002_run_5_tree === failedCandidate.tree
  && ciObservation?.observed_identity?.ctrl002_run_5_parent === failedCandidate.parent
  && ciObservation?.observed_identity?.ctrl002_run_5_source_bundle_sha256 === failedCandidate.sourceBundleSha256
  && String(ciObservation?.observed_identity?.ctrl002_run_5_correction_checkpoint)
    .includes(String(failedCandidate.correctionCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_5_failure_checkpoint)
    .includes(String(failedCandidate.failureCommentId)),
  'Current State lacks exact authorization -007 execution-1 failure evidence');
pass(githubObservation?.observed_identity?.successor_pull_request?.frozen_atomic_pass_denied_head_sha
    === atomicPassDeniedCtrl002.commit
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_atomic_pass_denied_tree_sha
    === atomicPassDeniedCtrl002.tree
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_atomic_pass_denied_parent_sha
    === atomicPassDeniedCtrl002.parent
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_atomic_pass_denied_source_bundle_sha256
    === atomicPassDeniedCtrl002.sourceBundleSha256
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_atomic_pass_successful_workflow_run_id
    === String(atomicPassDeniedCtrl002.workflowRunId)
  && githubObservation?.observed_identity?.successor_pull_request?.frozen_atomic_pass_successful_workflow_job_id
    === String(atomicPassDeniedCtrl002.workflowJobId),
  'Current State lacks the exact frozen atomic-PASS-integrity denied PR #2 head');
pass(githubObservation?.observed_identity?.successor_pull_request?.authorization_008_execution_1_head_sha
    === authorization008Execution1.commit
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_008_execution_1_tree_sha
    === authorization008Execution1.tree
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_008_execution_1_parent_sha
    === authorization008Execution1.parent
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_1_source_bundle_sha256
    === authorization008Execution1.sourceBundleSha256
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_1_workflow_run_id
    === String(authorization008Execution1.workflowRunId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_1_workflow_job_id
    === String(authorization008Execution1.workflowJobId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_1_source_checkpoint_comment_id
    === String(authorization008Execution1.sourceCheckpointCommentId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_1_failure_checkpoint_comment_id
    === String(authorization008Execution1.failureCheckpointCommentId),
  'Current State lacks the exact authorization -008 execution-1 PR #2 evidence');
pass(githubObservation?.observed_identity?.successor_pull_request?.authorization_008_execution_2_head_sha
    === authorization008Execution2.commit
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_008_execution_2_tree_sha
    === authorization008Execution2.tree
  && githubObservation?.observed_identity?.successor_pull_request?.authorization_008_execution_2_parent_sha
    === authorization008Execution2.parent
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_2_source_bundle_sha256
    === authorization008Execution2.sourceBundleSha256
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_2_workflow_run_id
    === String(authorization008Execution2.workflowRunId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_2_workflow_job_id
    === String(authorization008Execution2.workflowJobId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_2_source_checkpoint_comment_id
    === String(authorization008Execution2.sourceCheckpointCommentId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_008_execution_2_terminal_blocking_comment_id
    === String(authorization008Execution2.terminalBlockingCommentId),
  'Current State lacks the exact authorization -008 execution-2 PR #2 evidence');
pass(githubObservation?.version === '1.12.0'
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_head_sha === authorization009Execution1.commit
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_tree_sha === authorization009Execution1.tree
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_parent_sha === authorization009Execution1.parent
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_source_bundle_sha256
    === authorization009Execution1.sourceBundleSha256
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_workflow_run_id
    === String(authorization009Execution1.workflowRunId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_workflow_job_id
    === String(authorization009Execution1.workflowJobId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_source_checkpoint_comment_id
    === String(authorization009Execution1.sourceCheckpointCommentId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_1_failure_checkpoint_comment_id
    === String(authorization009Execution1.failureCheckpointCommentId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_head_sha === authorization009Execution2.commit
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_tree_sha === authorization009Execution2.tree
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_parent_sha === authorization009Execution2.parent
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_source_bundle_sha256
    === authorization009Execution2.sourceBundleSha256
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_workflow_run_id
    === String(authorization009Execution2.workflowRunId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_workflow_job_id
    === String(authorization009Execution2.workflowJobId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_source_checkpoint_comment_id
    === String(authorization009Execution2.sourceCheckpointCommentId)
  && githubObservation?.observed_identity?.successor_pull_request
    ?.authorization_009_execution_2_failure_checkpoint_comment_id
    === String(authorization009Execution2.failureCheckpointCommentId)
  && githubObservation?.observed_identity?.successor_pull_request?.current_head_sha
    === authorization009Execution2.commit
  && githubObservation?.observed_identity?.successor_pull_request?.current_tree_sha
    === authorization009Execution2.tree
  && githubObservation?.observed_identity?.successor_pull_request?.atomic_pass_correction_source_state
    === 'authorization_009_execution2_pending_trigger_fixture_repair_pending_execution3',
  'Current State lacks exact authorization -009 execution-2 PR #2 evidence or pending-repair state');
pass(ciObservation?.observed_identity?.ctrl002_run_6_id === String(atomicPassDeniedCtrl002.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_6_job_id === String(atomicPassDeniedCtrl002.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_6_head === atomicPassDeniedCtrl002.commit
  && ciObservation?.observed_identity?.ctrl002_run_6_tree === atomicPassDeniedCtrl002.tree
  && ciObservation?.observed_identity?.ctrl002_run_6_parent === atomicPassDeniedCtrl002.parent
  && ciObservation?.observed_identity?.ctrl002_run_6_source_bundle_sha256
    === atomicPassDeniedCtrl002.sourceBundleSha256
  && String(ciObservation?.observed_identity?.ctrl002_run_6_workflow_checkpoint)
    .includes(String(atomicPassDeniedCtrl002.workflowCheckpointCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_6_independent_verifier_result)
    .includes(String(atomicPassDeniedCtrl002.verifierCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_6_terminal_blocker)
    .includes(String(atomicPassDeniedCtrl002.blockingCommentId))
  && ciObservation?.observed_identity?.authorization_007_workflow_executions_used === 2
  && ciObservation?.observed_identity?.authorization_008_workflow_executions_used === 2
  && ciObservation?.observed_identity?.authorization_008_same_strategy_repairs_authorized === 1
  && ciObservation?.observed_identity?.authorization_008_same_strategy_repairs_used === 1
  && ciObservation?.observed_identity?.authorization_008_same_strategy_repair_executions_remaining === 0,
  'Current State lacks exact run 6, atomic-PASS DENY, blocker, closed -007 budget, or -008 repair budget evidence');
pass(ciObservation?.observed_identity?.ctrl002_run_7_id
    === String(authorization008Execution1.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_7_job_id
    === String(authorization008Execution1.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_7_head === authorization008Execution1.commit
  && ciObservation?.observed_identity?.ctrl002_run_7_tree === authorization008Execution1.tree
  && ciObservation?.observed_identity?.ctrl002_run_7_parent === authorization008Execution1.parent
  && ciObservation?.observed_identity?.ctrl002_run_7_source_bundle_sha256
    === authorization008Execution1.sourceBundleSha256
  && String(ciObservation?.observed_identity?.ctrl002_run_7_result)
    .includes(authorization008Execution1.sqlstate)
  && String(ciObservation?.observed_identity?.ctrl002_run_7_source_checkpoint)
    .includes(String(authorization008Execution1.sourceCheckpointCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_7_failure_checkpoint)
    .includes(String(authorization008Execution1.failureCheckpointCommentId))
  && ciObservation?.observed_identity?.ctrl002_run_7_artifact_count
    === authorization008Execution1.artifactCount,
  'Current State lacks exact authorization -008 execution-1 workflow failure evidence');
pass(ciObservation?.observed_identity?.ctrl002_run_8_id
    === String(authorization008Execution2.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_8_job_id
    === String(authorization008Execution2.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_8_head === authorization008Execution2.commit
  && ciObservation?.observed_identity?.ctrl002_run_8_tree === authorization008Execution2.tree
  && ciObservation?.observed_identity?.ctrl002_run_8_parent === authorization008Execution2.parent
  && ciObservation?.observed_identity?.ctrl002_run_8_source_bundle_sha256
    === authorization008Execution2.sourceBundleSha256
  && String(ciObservation?.observed_identity?.ctrl002_run_8_result)
    .includes(authorization008Execution2.sqlstate)
  && String(ciObservation?.observed_identity?.ctrl002_run_8_source_checkpoint)
    .includes(String(authorization008Execution2.sourceCheckpointCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_8_terminal_blocking_checkpoint)
    .includes(String(authorization008Execution2.terminalBlockingCommentId))
  && ciObservation?.observed_identity?.ctrl002_run_8_artifact_count
    === authorization008Execution2.artifactCount,
  'Current State lacks exact authorization -008 execution-2 failure evidence');
pass(ciObservation?.version === '1.15.0'
  && ciObservation?.status
    === 'RECORDED_CTRL001_PASS_CTRL002_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_FAILURE_REPAIR_PENDING_EXECUTION3'
  && JSON.stringify(ciObservation?.supersedes)
    === JSON.stringify(['OBS-GITHUB-CI-001@1.14.0'])
  && ciObservation?.observed_identity?.ctrl002_workflow_state
    === 'authorization_009_execution2_pending_trigger_fixture_repair_pending_execution3'
  && ciObservation?.observed_identity?.ctrl002_run_9_id
    === String(authorization009Execution1.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_9_job_id
    === String(authorization009Execution1.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_9_head === authorization009Execution1.commit
  && ciObservation?.observed_identity?.ctrl002_run_9_tree === authorization009Execution1.tree
  && ciObservation?.observed_identity?.ctrl002_run_9_parent === authorization009Execution1.parent
  && ciObservation?.observed_identity?.ctrl002_run_9_source_bundle_sha256
    === authorization009Execution1.sourceBundleSha256
  && ciObservation?.observed_identity?.ctrl002_run_9_result
    === 'failed_invalid_owner_status_enum_fixture_before_acl_proof'
  && String(ciObservation?.observed_identity?.ctrl002_run_9_source_checkpoint)
    .includes(String(authorization009Execution1.sourceCheckpointCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_9_failure_checkpoint)
    .includes(String(authorization009Execution1.failureCheckpointCommentId))
  && ciObservation?.observed_identity?.ctrl002_run_9_artifact_count
    === authorization009Execution1.artifactCount
  && ciObservation?.observed_identity?.ctrl002_run_9_prior_failure_fingerprint_absent === true
  && ciObservation?.observed_identity?.ctrl002_run_9_measurable_progress === true
  && ciObservation?.observed_identity?.ctrl002_run_9_consecutive_no_progress_cycles === 0
  && ciObservation?.observed_identity?.ctrl002_run_10_id
    === String(authorization009Execution2.workflowRunId)
  && ciObservation?.observed_identity?.ctrl002_run_10_job_id
    === String(authorization009Execution2.workflowJobId)
  && ciObservation?.observed_identity?.ctrl002_run_10_head === authorization009Execution2.commit
  && ciObservation?.observed_identity?.ctrl002_run_10_tree === authorization009Execution2.tree
  && ciObservation?.observed_identity?.ctrl002_run_10_parent === authorization009Execution2.parent
  && ciObservation?.observed_identity?.ctrl002_run_10_source_bundle_sha256
    === authorization009Execution2.sourceBundleSha256
  && ciObservation?.observed_identity?.ctrl002_run_10_result
    === 'failed_pending_trigger_events_before_legacy_malformed_pass_proof'
  && String(ciObservation?.observed_identity?.ctrl002_run_10_source_checkpoint)
    .includes(String(authorization009Execution2.sourceCheckpointCommentId))
  && String(ciObservation?.observed_identity?.ctrl002_run_10_failure_checkpoint)
    .includes(String(authorization009Execution2.failureCheckpointCommentId))
  && ciObservation?.observed_identity?.ctrl002_run_10_artifact_count
    === authorization009Execution2.artifactCount
  && ciObservation?.observed_identity?.ctrl002_run_10_sqlstate_asserted === false
  && ciObservation?.observed_identity?.ctrl002_run_10_prior_failure_fingerprint_absent === true
  && ciObservation?.observed_identity?.ctrl002_run_10_measurable_progress === true
  && ciObservation?.observed_identity?.ctrl002_run_10_consecutive_no_progress_cycles === 0
  && ciObservation?.observed_identity?.ctrl002_run_10_complete_log_fetch_count === 1
  && ciObservation?.observed_identity?.authorization_009_maximum_workflow_executions === 6
  && ciObservation?.observed_identity?.authorization_009_workflow_executions_used === 2
  && ciObservation?.observed_identity?.authorization_009_workflow_executions_remaining === 4
  && ciObservation?.observed_identity?.authorization_009_normal_workflow_executions_used === 2
  && ciObservation?.observed_identity?.authorization_009_normal_workflow_executions_remaining === 1
  && ciObservation?.observed_identity?.authorization_009_correction_source_state
    === 'pending_trigger_fixture_drain_restore_repair_pending_execution3',
  'Current State lacks exact authorization -009 execution-2 failure, measurable progress, or remaining budget');
pass(currentState.current_state_invalidation_required.includes('CS-20260901-001@1.0.17')
  && !currentState.current_state_invalidation_required.includes('CS-20260901-001@1.0.16'),
  'Current State invalidation boundary must name the exact current version');
pass((authorizationRegister.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-004'
    && entry.version === '1.0.1'
    && entry.status === 'CLOSED_AT_CTRL002_INDEPENDENT_VERIFIER_DENY'
    && entry.terminal_evidence?.commit === blockedCtrl002.commit
    && entry.terminal_evidence?.workflow_run_id === blockedCtrl002.workflowRunId
    && entry.terminal_evidence?.verifier_comment_id === blockedCtrl002.verifierCommentId),
  'Authorization Register lacks immutable closure of authorization -004 at verifier DENY');
pass((authorizationRegister.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-005'
    && entry.version === '1.0.1'
    && entry.status === 'CLOSED_AT_VERIFIER_CONTINUITY_BLOCKER'
    && entry.terminal_evidence?.commit === dependencyBlockedCtrl002.commit
    && entry.terminal_evidence?.workflow_run_id === dependencyBlockedCtrl002.workflowRunId
    && entry.terminal_evidence?.verifier_continuity_blocker_comment_id === 5505211056),
  'Authorization Register lacks immutable closure of authorization -005');
pass((authorizationRegister.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-006'
    && entry.status === 'CLOSED_AT_REPLACEMENT_VERIFIER_DENY'
    && entry.terminal_evidence?.commit === dependencyBlockedCtrl002.commit
    && entry.terminal_evidence?.verifier_comment_id === dependencyBlockedCtrl002.verifierCommentId
    && entry.terminal_evidence?.terminal_blocking_comment_id === dependencyBlockedCtrl002.blockingCommentId),
  'Authorization Register lacks immutable closure of authorization -006');
pass((authorizationRegister.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-007'
    && entry.version === '1.0.2'
    && entry.status === 'CLOSED_AT_FINAL_INDEPENDENT_VERIFIER_DENY'
    && entry.terminal_evidence?.commit === atomicPassDeniedCtrl002.commit
    && entry.terminal_evidence?.tree === atomicPassDeniedCtrl002.tree
    && entry.terminal_evidence?.parent === atomicPassDeniedCtrl002.parent
    && entry.terminal_evidence?.workflow_run_id === atomicPassDeniedCtrl002.workflowRunId
    && entry.terminal_evidence?.workflow_job_id === atomicPassDeniedCtrl002.workflowJobId
    && entry.terminal_evidence?.source_bundle_sha256 === atomicPassDeniedCtrl002.sourceBundleSha256
    && entry.terminal_evidence?.independent_verifier_comment_id === atomicPassDeniedCtrl002.verifierCommentId
    && entry.terminal_evidence?.terminal_blocking_comment_id === atomicPassDeniedCtrl002.blockingCommentId),
  'Authorization Register lacks immutable closure of authorization -007 at final verifier DENY');
const authorization008Entries = (authorizationRegister.authorizations ?? []).filter((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-008');
const authorization008V100 = authorization008Entries.find((entry) => entry.version === '1.0.0');
const authorization008V101 = authorization008Entries.find((entry) => entry.version === '1.0.1');
const authorization008V102 = authorization008Entries.find((entry) => entry.version === '1.0.2');
const authorization009Entries = (authorizationRegister.authorizations ?? []).filter((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-009');
const authorization009V100 = authorization009Entries.find((entry) => entry.version === '1.0.0');
const authorization009V101 = authorization009Entries.find((entry) => entry.version === '1.0.1');
const authorization009V102 = authorization009Entries.find((entry) => entry.version === '1.0.2');
pass(authorizationRegister.version === '1.0.13'
  && authorizationRegister.status
    === 'CURRENT_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3'
  && JSON.stringify(authorizationRegister.supersedes)
    === JSON.stringify(['AUTHORIZATION-REGISTER-001@1.0.12'])
  && authorizationRegister.superseded_by === null
  && JSON.stringify(authorization008Entries.map((entry) => entry.version))
    === JSON.stringify(['1.0.0', '1.0.1', '1.0.2'])
  && JSON.stringify(authorization009Entries.map((entry) => entry.version))
    === JSON.stringify(['1.0.0', '1.0.1', '1.0.2']),
  'Authorization Register must preserve -009 issuance and execution-1 state, append execution-2 state, and preserve all earlier versions');
pass(authorization008V100?.status === 'ACTIVE_ONE_ATOMIC_PASS_INTEGRITY_CORRECTION'
  && authorization008V100?.budget?.maximum_paid_spend === 0
  && authorization008V100?.budget?.maximum_workflow_executions === 2
  && authorization008V100?.budget?.workflow_executions_used === 0
  && authorization008V100?.budget?.atomic_pass_integrity_strategies_authorized === 1
  && authorization008V100?.budget?.atomic_pass_integrity_strategies_used === 1
  && authorization008V100?.budget?.same_strategy_repair_executions_remaining === 1
  && authorization008V100?.budget?.final_independent_verifier_count === 1
  && authorization008V100?.budget?.final_independent_verifiers_used === 0
  && authorization008V100?.final_verifier?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && authorization008V100?.frozen_predecessor_evidence?.commit === atomicPassDeniedCtrl002.commit
  && authorization008V100?.frozen_predecessor_evidence?.tree === atomicPassDeniedCtrl002.tree
  && authorization008V100?.frozen_predecessor_evidence?.workflow_run_id
    === atomicPassDeniedCtrl002.workflowRunId,
  'Authorization Register must preserve the exact original -008 v1.0.0 envelope');
pass(authorization008V101?.status
    === 'ACTIVE_FINAL_SAME_STRATEGY_IMPLEMENTATION_REPAIR_EXECUTION_PENDING'
  && matchesAuthorization008Execution1(authorization008V101?.frozen_execution_1_evidence)
  && authorization008V101?.budget?.maximum_paid_spend === 0
  && authorization008V101?.budget?.maximum_workflow_executions === 2
  && authorization008V101?.budget?.workflow_executions_used === 1
  && authorization008V101?.budget?.atomic_pass_integrity_strategies_authorized === 1
  && authorization008V101?.budget?.atomic_pass_integrity_strategies_used === 1
  && authorization008V101?.budget?.same_strategy_repairs_authorized === 1
  && authorization008V101?.budget?.same_strategy_repairs_used === 1
  && authorization008V101?.budget?.same_strategy_repair_executions_remaining === 0
  && authorization008V101?.budget?.final_independent_verifier_count === 1
  && authorization008V101?.budget?.final_independent_verifiers_used === 0
  && authorization008V101?.budget?.additional_simultaneous_verifier_agents === 0
  && authorization008V101?.final_verifier?.model === 'GPT-5.6-sol'
  && authorization008V101?.final_verifier?.reasoning === 'Ultra'
  && authorization008V101?.final_verifier?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && authorization008V101?.final_verifier?.replacement_permitted_only_if_preferred_unavailable === true
  && authorization008V101?.final_verifier?.subagents_permitted === 0
  && JSON.stringify(authorization008V101?.evidence_refs)
    === JSON.stringify(['EVD-CTRL002-CI-007', 'EVD-CTRL002-REPAIR-004'])
  && JSON.stringify(authorization008V101?.supersedes)
    === JSON.stringify([
      'VXA-AUTH-G1A-2026-09-03-008@1.0.0 after execution 1 incidental same-strategy implementation failure'
    ])
  && authorization008V101?.superseded_by === null,
  'Authorization Register must preserve the exact -008 v1.0.1 final-repair envelope');
pass(authorization008V102?.status
    === 'CLOSED_AT_FINAL_WORKFLOW_OWNER_FK_PERMISSION_FAILURE'
  && matchesAuthorization008Execution2(authorization008V102?.terminal_evidence)
  && authorization008V102?.budget?.maximum_workflow_executions === 2
  && authorization008V102?.budget?.workflow_executions_used === 2
  && authorization008V102?.pass_authority === false
  && authorization008V102?.superseded_by
    === 'VXA-AUTH-G1A-2026-09-03-009@1.0.0 only for the separately authorized bounded CTRL-002 recovery envelope',
  'Authorization Register lacks exact -008 closure at execution-2 FK failure');
pass(authorization009V100?.status
    === 'ACTIVE_BOUNDED_CTRL002_RECOVERY_FK_ACL_REPAIR_PENDING_WORKFLOW'
  && matchesAuthorization008Execution2(authorization009V100?.starting_evidence)
  && authorization009V100?.budget?.maximum_paid_spend === 0
  && authorization009V100?.budget?.maximum_workflow_executions === 6
  && authorization009V100?.budget?.workflow_executions_used === 0
  && authorization009V100?.budget?.normal_workflow_executions === 3
  && authorization009V100?.budget?.audited_workflow_executions === 2
  && authorization009V100?.budget?.reserved_final_workflow_executions === 1
  && authorization009V100?.final_verifier?.model === 'GPT-5.6-sol'
  && authorization009V100?.final_verifier?.reasoning === 'Ultra'
  && authorization009V100?.final_verifier?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && authorization009V100?.final_verifier?.subagents_permitted === 0
  && authorization009V100?.anti_loop_controls?.consecutive_no_progress_cycles_before_stop === 2
  && JSON.stringify(authorization009V100?.evidence_refs)
    === JSON.stringify([
      'EVD-CTRL002-CI-008', 'EVD-CTRL002-BLOCK-004',
      'EVD-AUTH-G1A-009', 'EVD-CTRL002-REPAIR-005'
    ])
  && authorization009V100?.superseded_by === null,
  'Authorization Register must preserve the exact -009 v1.0.0 issuance envelope');
pass(authorization009V101?.status
    === 'ACTIVE_BOUNDED_CTRL002_RECOVERY_EXECUTION1_ENUM_FIXTURE_REPAIR_PENDING_EXECUTION2'
  && matchesAuthorization008Execution2(authorization009V101?.starting_evidence)
  && matchesAuthorization009Execution1(authorization009V101?.execution_state)
  && authorization009V101?.execution_state?.prior_failure_fingerprint_absent === true
  && authorization009V101?.execution_state?.measurable_progress === true
  && authorization009V101?.execution_state?.consecutive_no_progress_cycles === 0
  && String(authorization009V101?.execution_state?.repair_state).includes('retired')
  && authorization009V101?.budget?.maximum_paid_spend === 0
  && authorization009V101?.budget?.maximum_workflow_executions === 6
  && authorization009V101?.budget?.workflow_executions_used === 1
  && authorization009V101?.budget?.workflow_executions_remaining === 5
  && authorization009V101?.budget?.normal_workflow_executions === 3
  && authorization009V101?.budget?.normal_workflow_executions_used === 1
  && authorization009V101?.budget?.normal_workflow_executions_remaining === 2
  && authorization009V101?.budget?.audited_workflow_executions === 2
  && authorization009V101?.budget?.reserved_final_workflow_executions === 1
  && authorization009V101?.budget?.final_independent_verifiers_used === 0
  && authorization009V101?.final_verifier?.model === 'GPT-5.6-sol'
  && authorization009V101?.final_verifier?.reasoning === 'Ultra'
  && authorization009V101?.final_verifier?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && authorization009V101?.final_verifier?.subagents_permitted === 0
  && authorization009V101?.anti_loop_controls?.execution_1_complete_log_fetches === 1
  && authorization009V101?.anti_loop_controls?.execution_1_measurable_progress === true
  && authorization009V101?.anti_loop_controls?.current_consecutive_no_progress_cycles === 0
  && JSON.stringify(authorization009V101?.evidence_refs)
    === JSON.stringify([
      'EVD-CTRL002-CI-008', 'EVD-CTRL002-BLOCK-004',
      'EVD-AUTH-G1A-009', 'EVD-CTRL002-REPAIR-005',
      'EVD-CTRL002-CI-009', 'EVD-CTRL002-REPAIR-006'
    ])
  && JSON.stringify(authorization009V101?.supersedes)
    === JSON.stringify([
      'VXA-AUTH-G1A-2026-09-03-009@1.0.0 operational state only; no authority expansion'
    ])
  && authorization009V101?.superseded_by === null,
  'Authorization Register lacks exact -009 execution-1 progress, valid-enum repair, or remaining-budget state');
pass(authorization009V102?.status
    === 'ACTIVE_BOUNDED_CTRL002_RECOVERY_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3'
  && authorization009V102?.starting_evidence?.commit === authorization008Execution2.commit
  && authorization009V102?.starting_evidence?.tree === authorization008Execution2.tree
  && authorization009V102?.starting_evidence?.parent === authorization008Execution2.parent
  && authorization009V102?.starting_evidence?.source_bundle_sha256
    === authorization008Execution2.sourceBundleSha256
  && authorization009V102?.starting_evidence?.workflow_run_id
    === authorization008Execution2.workflowRunId
  && authorization009V102?.starting_evidence?.workflow_job_id
    === authorization008Execution2.workflowJobId
  && authorization009V102?.starting_evidence?.source_checkpoint_comment_id
    === authorization008Execution2.sourceCheckpointCommentId
  && authorization009V102?.starting_evidence?.terminal_blocking_comment_id
    === authorization008Execution2.terminalBlockingCommentId
  && matchesAuthorization009Execution2(authorization009V102?.execution_state)
  && authorization009V102?.execution_state?.failure_sqlstate_asserted === false
  && authorization009V102?.execution_state?.prior_failure_fingerprint_absent === true
  && authorization009V102?.execution_state?.measurable_progress === true
  && authorization009V102?.execution_state?.consecutive_no_progress_cycles === 0
  && authorization009V102?.execution_state?.complete_log_fetch_count === 1
  && String(authorization009V102?.execution_state?.repair_state).includes('ALL IMMEDIATE')
  && String(authorization009V102?.execution_state?.repair_state).includes('ALL DEFERRED')
  && authorization009V102?.budget?.maximum_paid_spend === 0
  && authorization009V102?.budget?.maximum_workflow_executions === 6
  && authorization009V102?.budget?.workflow_executions_used === 2
  && authorization009V102?.budget?.workflow_executions_remaining === 4
  && authorization009V102?.budget?.normal_workflow_executions === 3
  && authorization009V102?.budget?.normal_workflow_executions_used === 2
  && authorization009V102?.budget?.normal_workflow_executions_remaining === 1
  && authorization009V102?.budget?.audited_workflow_executions === 2
  && authorization009V102?.budget?.reserved_final_workflow_executions === 1
  && authorization009V102?.budget?.final_independent_verifiers_used === 0
  && authorization009V102?.final_verifier?.model === 'GPT-5.6-sol'
  && authorization009V102?.final_verifier?.reasoning === 'Ultra'
  && authorization009V102?.final_verifier?.preferred_verifier_comment_to_reuse
    === atomicPassDeniedCtrl002.verifierCommentId
  && authorization009V102?.final_verifier?.subagents_permitted === 0
  && authorization009V102?.anti_loop_controls?.execution_1_complete_log_fetches === 1
  && authorization009V102?.anti_loop_controls?.execution_2_complete_log_fetches === 1
  && authorization009V102?.anti_loop_controls?.execution_2_measurable_progress === true
  && authorization009V102?.anti_loop_controls?.current_consecutive_no_progress_cycles === 0
  && JSON.stringify(authorization009V102?.evidence_refs)
    === JSON.stringify([
      'EVD-CTRL002-CI-008', 'EVD-CTRL002-BLOCK-004',
      'EVD-AUTH-G1A-009', 'EVD-CTRL002-REPAIR-005',
      'EVD-CTRL002-CI-009', 'EVD-CTRL002-REPAIR-006',
      'EVD-CTRL002-CI-010', 'EVD-CTRL002-REPAIR-007'
    ])
  && JSON.stringify(authorization009V102?.supersedes)
    === JSON.stringify([
      'VXA-AUTH-G1A-2026-09-03-009@1.0.1 operational state only; no authority expansion'
    ])
  && authorization009V102?.superseded_by === null,
  'Authorization Register lacks exact -009 execution-2 progress, pending-trigger repair, or remaining-budget state');
pass((authorizationRegister.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-003'
    && /CLOSED.*CTRL.?001.*PASS/i.test(entry.status)),
  'prior CTRL-001 authorization must be superseded closed at PASS');
pass(evidenceRegister.version === '1.0.22'
  && evidenceRegister.status
    === 'CTRL001_PASS_CTRL002_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_SOURCE_VALIDATED_PENDING_EXECUTION3'
  && JSON.stringify(evidenceRegister.supersedes)
    === JSON.stringify(['EVIDENCE-REGISTER-001@1.0.21'])
  && evidenceRegister.superseded_by === null,
  'Evidence Register must be the append-only authorization -009 execution-2 fixture-repair successor');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL001-CI-005'
    && String(entry.identity).includes(String(predecessor.workflowRunId))),
  'Evidence Register lacks the exact successful CTRL-001 workflow evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL001-VERIFIER-002'
    && /PASS/.test(entry.status)
    && String(entry.identity).includes(String(predecessor.verifierCommentId))),
  'Evidence Register lacks the independent CTRL-001 PASS decision');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-AUTH-G1A-004'),
  'Evidence Register lacks the CTRL-002 authorization checkpoint');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-003'
    && /PASSED/.test(entry.status)
    && String(entry.identity).includes(String(blockedCtrl002.workflowRunId))
    && String(entry.identity).includes(blockedCtrl002.commit)),
  'Evidence Register lacks the exact successful CTRL-002 run 3 evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-VERIFIER-001'
    && /DENY/.test(entry.status)
    && String(entry.identity).includes(String(blockedCtrl002.verifierCommentId))
    && String(entry.identity).includes(blockedCtrl002.commit)),
  'Evidence Register lacks the exact independent CTRL-002 DENY');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-AUTH-G1A-005'
    && String(entry.identity).includes('VXA-AUTH-G1A-2026-09-02-005')),
  'Evidence Register lacks the one-correction authorization checkpoint');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-004'
    && /PASSED/.test(entry.status)
    && String(entry.identity).includes(String(dependencyBlockedCtrl002.workflowRunId))
    && String(entry.identity).includes(dependencyBlockedCtrl002.commit)
    && String(entry.identity).includes(dependencyBlockedCtrl002.sourceBundleSha256)),
  'Evidence Register lacks the exact successful CTRL-002 run 4 evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-VERIFIER-002'
    && /DENY/.test(entry.status)
    && String(entry.identity).includes(String(dependencyBlockedCtrl002.verifierCommentId))
    && String(entry.identity).includes(dependencyBlockedCtrl002.commit)),
  'Evidence Register lacks the exact replacement-verifier CTRL-002 DENY');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-BLOCK-002'
    && String(entry.identity).includes(String(dependencyBlockedCtrl002.blockingCommentId))),
  'Evidence Register lacks the exact dependency-integrity blocking checkpoint');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-AUTH-G1A-006'
    && String(entry.identity).includes(String(dependencyBlockedCtrl002.blockingCommentId))),
  'Evidence Register lacks authorization -006 closure evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-AUTH-G1A-007'
    && String(entry.identity).includes('VXA-AUTH-G1A-2026-09-02-007')),
  'Evidence Register lacks authorization -007 evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-005'
    && entry.status === 'EXACT_HEAD_WORKFLOW_FAILED_INCIDENTAL_FIXTURE_EXPECTATION_NO_PASS'
    && String(entry.identity).includes(String(failedCandidate.workflowRunId))
    && String(entry.identity).includes(String(failedCandidate.workflowJobId))
    && String(entry.identity).includes(failedCandidate.commit)
    && String(entry.identity).includes(failedCandidate.tree)
    && String(entry.identity).includes(failedCandidate.sourceBundleSha256)
    && entry.correction_checkpoint_comment_id === failedCandidate.correctionCommentId
    && entry.failure_checkpoint_comment_id === failedCandidate.failureCommentId),
  'Evidence Register lacks exact authorization -007 execution-1 failure evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-006'
    && /PASSED_CANDIDATE_ONLY_VERIFIER_DENIED/.test(entry.status)
    && String(entry.identity).includes(String(atomicPassDeniedCtrl002.workflowRunId))
    && String(entry.identity).includes(atomicPassDeniedCtrl002.commit)
    && String(entry.identity).includes(atomicPassDeniedCtrl002.sourceBundleSha256)
    && entry.workflow_checkpoint_comment_id
      === atomicPassDeniedCtrl002.workflowCheckpointCommentId),
  'Evidence Register lacks exact successful-but-denied CTRL-002 run 6 evidence');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-VERIFIER-003'
    && /DENY/.test(entry.status)
    && String(entry.identity).includes(String(atomicPassDeniedCtrl002.verifierCommentId))
    && String(entry.identity).includes(atomicPassDeniedCtrl002.commit)),
  'Evidence Register lacks the exact atomic-PASS-integrity verifier DENY');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-CTRL002-BLOCK-003'
    && String(entry.identity).includes(String(atomicPassDeniedCtrl002.blockingCommentId))),
  'Evidence Register lacks the exact atomic-PASS terminal blocking checkpoint');
pass((evidenceRegister.entries ?? []).some((entry) =>
  entry.evidence_id === 'EVD-AUTH-G1A-008'
    && entry.version === '1.0.0'
    && entry.status === 'FOUNDER_ATOMIC_PASS_INTEGRITY_CORRECTION_AUTHORIZATION_CAPTURED'
    && entry.identity === 'authorization:VXA-AUTH-G1A-2026-09-03-008@1.0.0'),
  'Evidence Register must preserve the original authorization -008 evidence');
const correctionEvidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CORRECTION-003');
pass(correctionEvidence?.version === '1.0.0'
  && correctionEvidence?.status === 'ATOMIC_PASS_INTEGRITY_SOURCE_VALIDATED_PENDING_CANDIDATE_RUN'
  && correctionEvidence?.identity === `sha256:${authorization008Execution1.sourceBundleSha256}`,
  'Evidence Register must preserve the execution-1 source identity');
const execution1Evidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-007');
const execution1Identity = [
  `github-actions:run/${authorization008Execution1.workflowRunId}`,
  `job/${authorization008Execution1.workflowJobId}@${authorization008Execution1.commit}`,
  `tree/${authorization008Execution1.tree}`,
  `parent/${authorization008Execution1.parent}`,
  `source-bundle/${authorization008Execution1.sourceBundleSha256}`,
  `sqlstate/${authorization008Execution1.sqlstate}`
].join(':');
pass(execution1Evidence?.version === '1.0.0'
  && execution1Evidence?.status
    === 'EXACT_HEAD_WORKFLOW_FAILED_INCIDENTAL_SQL_PARSE_BEFORE_CTRL002_MIGRATION_NO_PASS'
  && execution1Evidence?.identity === execution1Identity
  && execution1Evidence?.source_checkpoint_comment_id
    === authorization008Execution1.sourceCheckpointCommentId
  && execution1Evidence?.failure_checkpoint_comment_id
    === authorization008Execution1.failureCheckpointCommentId
  && execution1Evidence?.artifact_count === authorization008Execution1.artifactCount,
  'Evidence Register lacks exact EVD-CTRL002-CI-007 execution-1 bindings');
const repairEvidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-REPAIR-004');
const execution2Evidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-008');
const execution2Blocker = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-BLOCK-004');
const authorization009Evidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-AUTH-G1A-009');
const authorization009RepairEvidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-REPAIR-005');
const authorization009Execution1Evidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-009');
const authorization009FixtureRepairEvidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-REPAIR-006');
const authorization009Execution2Evidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-CI-010');
const authorization009TriggerRepairEvidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-REPAIR-007');
const currentSourceEvidence = (evidenceRegister.entries ?? []).filter((entry) =>
  entry.status === 'AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_SOURCE_VALIDATED_PENDING_EXECUTION3');
pass(repairEvidence?.version === '1.0.0'
  && String(repairEvidence?.claim).includes('authorization_row')
  && JSON.stringify(repairEvidence?.supersedes)
    === JSON.stringify([
      'EVD-CTRL002-CI-007@1.0.0 only as the latest source-repair state; the failed run remains preserved'
    ])
  && repairEvidence?.superseded_by === null,
  'Evidence Register must preserve EVD-CTRL002-REPAIR-004 exactly');
const execution2Identity = [
  `github-actions:run/${authorization008Execution2.workflowRunId}`,
  `job/${authorization008Execution2.workflowJobId}@${authorization008Execution2.commit}`,
  `tree/${authorization008Execution2.tree}`,
  `parent/${authorization008Execution2.parent}`,
  `source-bundle/${authorization008Execution2.sourceBundleSha256}`,
  `sqlstate/${authorization008Execution2.sqlstate}`
].join(':');
pass(execution2Evidence?.version === '1.0.0'
  && execution2Evidence?.status
    === 'EXACT_HEAD_WORKFLOW_FAILED_OWNER_FK_KEY_SHARE_SQLSTATE_42501_NO_PASS'
  && execution2Evidence?.identity === execution2Identity
  && execution2Evidence?.source_checkpoint_comment_id
    === authorization008Execution2.sourceCheckpointCommentId
  && execution2Evidence?.terminal_blocking_comment_id
    === authorization008Execution2.terminalBlockingCommentId
  && execution2Evidence?.artifact_count === authorization008Execution2.artifactCount,
  'Evidence Register lacks exact authorization -008 execution-2 FK failure');
pass(execution2Blocker?.status
    === 'AUTHORIZATION_008_TERMINAL_BLOCKING_CHECKPOINT_RECORDED'
  && String(execution2Blocker?.identity)
    .includes(String(authorization008Execution2.terminalBlockingCommentId))
  && String(execution2Blocker?.identity).includes(authorization008Execution2.commit),
  'Evidence Register lacks authorization -008 terminal checkpoint');
pass(authorization009Evidence?.status
    === 'FOUNDER_BOUNDED_CTRL002_RECOVERY_AUTHORIZATION_CAPTURED'
  && authorization009Evidence?.identity
    === 'authorization:VXA-AUTH-G1A-2026-09-03-009@1.0.0',
  'Evidence Register lacks authorization -009 evidence');
pass(authorization009RepairEvidence?.version === '1.0.0'
  && String(authorization009RepairEvidence?.claim)
    .includes('control_owners.created_at')
  && JSON.stringify(authorization009RepairEvidence?.supersedes)
    === JSON.stringify([
      'EVD-AUTH-G1A-009@1.0.0 only as the latest source-repair state; all prior failures, blockers, and verifier decisions remain preserved'
    ])
  && authorization009RepairEvidence?.superseded_by === null,
  'Evidence Register must preserve EVD-CTRL002-REPAIR-005 exactly');
const authorization009Execution1Identity = [
  `github-actions:run/${authorization009Execution1.workflowRunId}`,
  `job/${authorization009Execution1.workflowJobId}@${authorization009Execution1.commit}`,
  `tree/${authorization009Execution1.tree}`,
  `parent/${authorization009Execution1.parent}`,
  `source-bundle/${authorization009Execution1.sourceBundleSha256}`,
  'error-class/invalid-owner-status-enum-fixture'
].join(':');
pass(authorization009Execution1Evidence?.version === '1.0.0'
  && authorization009Execution1Evidence?.status
    === 'EXACT_HEAD_WORKFLOW_FAILED_INVALID_OWNER_STATUS_ENUM_FIXTURE_AFTER_MEASURABLE_PROGRESS_NO_PASS'
  && authorization009Execution1Evidence?.identity === authorization009Execution1Identity
  && authorization009Execution1Evidence?.source_checkpoint_comment_id
    === authorization009Execution1.sourceCheckpointCommentId
  && authorization009Execution1Evidence?.failure_checkpoint_comment_id
    === authorization009Execution1.failureCheckpointCommentId
  && authorization009Execution1Evidence?.artifact_count === authorization009Execution1.artifactCount
  && authorization009Execution1Evidence?.prior_failure_fingerprint_absent === true
  && authorization009Execution1Evidence?.measurable_progress === true
  && authorization009Execution1Evidence?.consecutive_no_progress_cycles === 0
  && authorization009Execution1Evidence?.complete_log_fetch_count === 1
  && !(authorization009Execution1Evidence?.limitations ?? []).some((limitation) =>
    /SQLSTATE\s+[0-9A-Z]{5}/.test(limitation)),
  'Evidence Register lacks exact authorization -009 execution-1 no-PASS and measurable-progress evidence');
pass(authorization009FixtureRepairEvidence?.version === '1.0.0'
  && String(authorization009FixtureRepairEvidence?.claim).includes('retired')
  && String(authorization009FixtureRepairEvidence?.claim).includes('immediately before')
  && String(authorization009FixtureRepairEvidence?.claim).includes('immediately afterward')
  && String(authorization009FixtureRepairEvidence?.claim).includes('does not change migration')
  && JSON.stringify(authorization009FixtureRepairEvidence?.supersedes)
    === JSON.stringify([
      'EVD-CTRL002-CI-009@1.0.0 only as the latest source-repair state; the failed run remains preserved'
    ])
  && authorization009FixtureRepairEvidence?.superseded_by === null,
  'Evidence Register must preserve EVD-CTRL002-REPAIR-006 exactly');
const authorization009Execution2Identity = [
  `github-actions:run/${authorization009Execution2.workflowRunId}`,
  `job/${authorization009Execution2.workflowJobId}@${authorization009Execution2.commit}`,
  `tree/${authorization009Execution2.tree}`,
  `parent/${authorization009Execution2.parent}`,
  `source-bundle/${authorization009Execution2.sourceBundleSha256}`,
  'error-class/pending-trigger-events-before-legacy-malformed-pass-proof'
].join(':');
pass(authorization009Execution2Evidence?.version === '1.0.0'
  && authorization009Execution2Evidence?.status
    === 'EXACT_HEAD_WORKFLOW_FAILED_PENDING_TRIGGER_EVENTS_AFTER_MEASURABLE_PROGRESS_NO_PASS'
  && authorization009Execution2Evidence?.identity === authorization009Execution2Identity
  && authorization009Execution2Evidence?.source_checkpoint_comment_id
    === authorization009Execution2.sourceCheckpointCommentId
  && authorization009Execution2Evidence?.failure_checkpoint_comment_id
    === authorization009Execution2.failureCheckpointCommentId
  && authorization009Execution2Evidence?.artifact_count === authorization009Execution2.artifactCount
  && authorization009Execution2Evidence?.failure_sqlstate_asserted === false
  && authorization009Execution2Evidence?.prior_failure_fingerprint_absent === true
  && authorization009Execution2Evidence?.measurable_progress === true
  && authorization009Execution2Evidence?.consecutive_no_progress_cycles === 0
  && authorization009Execution2Evidence?.complete_log_fetch_count === 1
  && !(authorization009Execution2Evidence?.limitations ?? []).some((limitation) =>
    /SQLSTATE\s+[0-9A-Z]{5}/.test(limitation)),
  'Evidence Register lacks exact authorization -009 execution-2 no-PASS and measurable-progress evidence');
pass(authorization009TriggerRepairEvidence?.version === '1.0.0'
  && currentSourceEvidence.length === 1
  && currentSourceEvidence[0] === authorization009TriggerRepairEvidence
  && String(authorization009TriggerRepairEvidence?.claim).includes('SET CONSTRAINTS ALL IMMEDIATE')
  && String(authorization009TriggerRepairEvidence?.claim).includes('restores ALL DEFERRED')
  && String(authorization009TriggerRepairEvidence?.claim).includes('location-sensitive static regression')
  && String(authorization009TriggerRepairEvidence?.claim).includes('changes no migration')
  && JSON.stringify(authorization009TriggerRepairEvidence?.supersedes)
    === JSON.stringify([
      'EVD-CTRL002-CI-010@1.0.0 only as the latest source-repair state; the failed run remains preserved'
    ])
  && authorization009TriggerRepairEvidence?.superseded_by === null,
  'Evidence Register must make EVD-CTRL002-REPAIR-007 the sole current repair identity');

const migration = text('db/migrations/002_build_control_program_dag.sql');
for (const fragment of [
  'CREATE TABLE build_control.program_identities',
  'CREATE TABLE build_control.program_versions',
  'CREATE TABLE build_control.gate_identities',
  'CREATE TABLE build_control.gate_versions',
  'CREATE TABLE build_control.wave_identities',
  'CREATE TABLE build_control.wave_versions',
  'CREATE TABLE build_control.task_identities',
  'CREATE TABLE build_control.task_versions',
  'pass_closeout_id text',
  'CREATE TABLE build_control.task_dependencies',
  'CREATE TABLE build_control.gate_exit_criteria',
  'CREATE TABLE build_control.gate_exit_coverage',
  'CREATE TABLE build_control.task_pass_authorization_bindings',
  'CREATE TABLE build_control.task_pass_closeouts',
  'CREATE VIEW build_control.eligible_tasks',
  'CREATE VIEW build_control.primary_next',
  'CREATE ROLE veroxa_pass_guardian',
  'unexpected pre-existing veroxa_pass_guardian role',
  'CREATE FUNCTION build_control.validate_wave_identity_insert',
  'CREATE FUNCTION build_control.activate_wave',
  'CREATE FUNCTION build_control.project_eligible_set',
  'CREATE FUNCTION build_control.admit_task_pass_authorization',
  'authorization_row build_control.record_versions;',
  'JOIN build_control.record_versions AS authorization_row',
  'CREATE FUNCTION build_control.authorization_allows_task_pass',
  'CREATE FUNCTION build_control.current_state_record_is_exact',
  'CREATE FUNCTION build_control.task_pass_bundle_is_complete',
  'CREATE FUNCTION build_control.successor_is_eligible_at',
  'CREATE FUNCTION build_control.ensure_task_pass_bundle_complete',
  'CREATE FUNCTION build_control.close_task_pass_atomic',
  'dependency cycle rejected',
  'missing dependency endpoint',
  'uncovered mandatory gate exits',
  'wave_versions_freeze_shape',
  'historically activated wave',
  'historically activated program',
  'cannot return to draft or unfrozen state',
  'cannot be reactivated; use a new wave identity and strictly newer control epoch',
  'cannot compile after program',
  'must be strictly newer than program',
  'other_identity.control_epoch >=',
  'wave_identities_validate_insert',
  'invalid task supersession',
  'must begin as planned version 1',
  'dependency endpoint lacks a current task version',
  'coverage task % lacks a current task version',
  'task identity without a current task version',
  'active wave % epoch % has an incomplete task head',
  'malformed or incomplete PASS head',
  'LEFT JOIN build_control.task_heads AS predecessor',
  "predecessor.status <> 'passed'",
  'task_pass_bundle_is_complete',
  'successor_eligible_at_closeout boolean NOT NULL',
  "'build.task.passed.successor_projection'",
  "'build_control.task.passed.successor_projection.v1'",
  'actual_successor_eligible IS DISTINCT FROM successor_eligible_value',
  'successor lacks a current task version',
  'only the guarded atomic closeout capability may insert PASS',
  'task_versions_pass_closeout_shape',
  'task_versions_pass_closeout_fk',
  'task_pass_closeouts_passed_fk',
  'task_pass_closeouts_authorization_fk',
  'task_lock_releases_closeout_fk',
  'task_versions_require_complete_pass',
  'task_pass_closeouts_require_complete_bundle',
  'task_evidence_require_complete_bundle',
  'current_state_invalidations_require_complete_bundle',
  'task_transition_events_require_complete_bundle',
  'task_outbox_events_require_complete_bundle',
  'task_transition_events_event_hash_unique',
  'task_transition_events_require_outbox',
  "'CTRL-EVT-'",
  "'CTRL-OUT-'",
  'FOR EACH ROW EXECUTE FUNCTION build_control.reject_sensitive_row()',
  'SET search_path = pg_catalog, build_control',
  'SET row_security = off',
  'pg_advisory_xact_lock',
  'ALTER SCHEMA build_control OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.program_runtime_status OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.gate_runtime_status OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.wave_runtime_status OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.task_runtime_status OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.owner_kind OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.owner_status OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.record_kind OWNER TO veroxa_pass_guardian',
  'ALTER TYPE build_control.record_status OWNER TO veroxa_pass_guardian',
  "'program_versions', 'gate_versions', 'wave_versions'",
  'ALTER TABLE build_control.%I OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.validate_program_version_insert() OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.validate_record_version_insert() OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.emit_record_version_event() OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.validate_gate_version_insert() OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.validate_wave_version_insert() OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.activate_wave(text, integer, bigint) OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.reject_mutation() OWNER TO veroxa_pass_guardian',
  'ALTER FUNCTION build_control.reject_sensitive_row() OWNER TO veroxa_pass_guardian',
  'REVOKE CREATE ON SCHEMA build_control FROM veroxa_build_owner',
  'TO veroxa_build_identity_admin',
  'TO veroxa_build_owner',
  'ON UPDATE RESTRICT ON DELETE RESTRICT'
]) {
  pass(migration.includes(fragment), `CTRL-002 migration lacks ${fragment}`);
}
const guardianOwnershipBlock = migration.match(
  /DO \$pass_guardian_ownership\$[\s\S]*?\$pass_guardian_ownership\$;/
)?.[0] ?? '';
pass(Boolean(guardianOwnershipBlock),
  'CTRL-002 migration lacks the guardian relation-ownership block');
for (const relationName of [
  'control_owners', 'record_identities', 'record_versions',
  'control_events', 'outbox_events', 'record_history', 'record_heads',
  'program_identities', 'program_versions',
  'gate_identities', 'gate_versions',
  'wave_identities', 'wave_versions',
  'task_identities', 'task_versions', 'task_dependencies',
  'gate_exit_criteria', 'gate_exit_coverage', 'task_locks',
  'task_pass_authorization_bindings', 'task_lock_releases',
  'task_evidence_admissions', 'current_state_invalidations',
  'task_transition_events', 'task_outbox_events', 'task_pass_closeouts',
  'program_heads', 'gate_heads', 'wave_heads', 'task_heads',
  'gate_exit_coverage_status', 'eligible_tasks', 'primary_next'
]) {
  pass(guardianOwnershipBlock.includes(`'${relationName}'`),
    `CTRL-002 guardian ownership lacks ${relationName}`);
}
const guardianFunctionOwners = new Set(migration.split(';')
  .filter((statement) => statement.includes('ALTER FUNCTION build_control.')
    && statement.includes('OWNER TO veroxa_pass_guardian'))
  .map((statement) => statement.match(/ALTER FUNCTION build_control\.([a-z0-9_]+)/)?.[1])
  .filter(Boolean));
for (const functionName of [
  'reject_mutation', 'reject_sensitive_row',
  'jsonb_has_only_keys', 'jsonb_has_required_keys',
  'jsonb_is_string_array', 'jsonb_is_nonempty_string_array',
  'jsonb_is_nonempty_string_map', 'jsonb_is_nonempty_scalar_map',
  'jsonb_is_source_ref_array',
  'payload_has_forbidden_key', 'payload_has_secret_value',
  'validate_ref', 'validate_rfc3339_timestamp',
  'assert_exact_record_ref', 'assert_owner_exists',
  'validate_current_state_observations', 'validate_record_payload',
  'status_allowed',
  'validate_record_version_insert', 'emit_record_version_event',
  'ensure_identity_has_version', 'ensure_event_has_outbox',
  'validate_program_version_insert', 'validate_gate_identity_insert',
  'validate_gate_version_insert', 'validate_wave_identity_insert',
  'validate_wave_version_insert', 'validate_task_identity_insert',
  'validate_task_version_insert', 'validate_task_lock_insert',
  'validate_dependency_insert', 'validate_exit_criterion_insert',
  'validate_coverage_insert', 'ensure_task_event_has_outbox',
  'activate_wave', 'task_lock_manifest', 'admit_task_pass_authorization',
  'authorization_allows_task_pass', 'current_state_record_is_exact',
  'task_pass_bundle_is_complete', 'successor_is_eligible_at',
  'ensure_task_pass_bundle_complete',
  'project_eligible_set', 'close_task_pass_atomic'
]) {
  pass(guardianFunctionOwners.has(functionName),
    `CTRL-002 guardian function ownership lacks ${functionName}`);
}
const finalGuardianOwnerTransfer = migration.lastIndexOf(
  'OWNER TO veroxa_pass_guardian'
);
const guardianRelationOwnershipTransfer = migration.lastIndexOf(
  '$pass_guardian_ownership$;'
);
const guardianFkLockGrants = [
  'GRANT UPDATE (created_at) ON build_control.control_owners\nTO veroxa_pass_guardian;',
  'GRANT UPDATE (created_at) ON build_control.record_identities\nTO veroxa_pass_guardian;',
  'GRANT UPDATE (effective_at) ON build_control.record_versions\nTO veroxa_pass_guardian;',
  'GRANT UPDATE (event_type) ON build_control.control_events\nTO veroxa_pass_guardian;'
];
for (const grant of guardianFkLockGrants) {
  pass(migration.includes(grant), `CTRL-002 migration lacks exact guardian FK lock grant: ${grant}`);
  pass(migration.indexOf(grant) > guardianRelationOwnershipTransfer,
    'guardian FK lock grants must follow relation ownership transfer');
}
pass((migration.match(/GRANT UPDATE \([^)]*\) ON build_control\.[a-z_]+/g) ?? []).length === 4,
  'CTRL-002 migration must contain exactly four column-level guardian UPDATE grants');
const updateGrantStatements = migration.split(';').filter((statement) =>
  /\bGRANT\s+UPDATE\b/i.test(statement));
pass(updateGrantStatements.every((statement) =>
  !/\bTO\s+veroxa_build_owner\s*$/i.test(statement)),
  'ordinary build owner must receive no table- or column-level UPDATE grant');
pass(!/GRANT\s+UPDATE\s+ON\s+build_control\./i.test(migration),
  'CTRL-002 migration must not grant table-level UPDATE');
pass(!/GRANT\s+UPDATE[\s\S]*?WITH\s+GRANT\s+OPTION/i.test(migration),
  'guardian FK lock grants must not include GRANT OPTION');
for (const fragment of [
  'GRANT EXECUTE ON FUNCTION build_control.activate_wave(text, integer, bigint)',
  'GRANT EXECUTE ON FUNCTION build_control.project_eligible_set(text, bigint)',
  'build_control.task_pass_bundle_is_complete(text, integer)',
  'GRANT EXECUTE ON FUNCTION build_control.close_task_pass_atomic('
]) {
  pass(migration.lastIndexOf(fragment) > finalGuardianOwnerTransfer,
    `CTRL-002 owner EXECUTE grant must follow guardian ownership transfer: ${fragment}`);
}
pass(!migration.includes('OWNER TO veroxa_build_owner'),
  'ordinary build owner must not own any CTRL-002 structural object');
pass(!/\bauthorization\s+build_control\.record_versions\b/.test(migration)
  && !/\bAS\s+authorization(?=[\s,;)])/i.test(migration),
  'CTRL-002 migration must not reuse reserved authorization as a variable or relation alias');
pass(!migration.includes("'build.task.passed.successor_eligible'"),
  'task PASS event must report a neutral successor projection');
pass(!migration.includes("'build_control.task.passed.successor_eligible.v1'"),
  'task PASS outbox must report a neutral successor projection');
pass(!/ALTER TYPE build_control\.(?:program|gate|wave|task)_runtime_status OWNER TO veroxa_build_owner/.test(migration),
  'CTRL-002 runtime enum ownership must not remain with the ordinary build owner');
pass(!/ALTER FUNCTION build_control\.(?:validate_program_version_insert|validate_gate_version_insert|validate_wave_version_insert|activate_wave)\([^;]*OWNER TO veroxa_build_owner/.test(migration),
  'CTRL-002 protected transition function ownership must not remain with the ordinary build owner');
pass(!/\bON\s+DELETE\s+CASCADE\b/i.test(migration), 'CTRL-002 migration must not cascade delete');
pass(!/\bUPDATE\s+build_control\./i.test(migration), 'CTRL-002 migration must be forward-only append/supersession');
pass(!migration.includes("'TASK-EVT-'"), 'CTRL-002 event identity must not collide with the inherited sk- secret detector');
pass(!migration.includes("'TASK-OUT-'"), 'CTRL-002 outbox identity must not collide with the inherited sk- secret detector');
pass(!/(?:current_setting|set_config)\s*\(\s*['"][^'"]*(?:pass|closeout|authorization)/i.test(migration),
  'CTRL-002 PASS authority must not depend on an application-set session flag');
const securityDefinerCount = (migration.match(/\bSECURITY DEFINER\b/g) ?? []).length;
const failClosedRowSecurityCount = (migration.match(/\bSET row_security = off\b/g) ?? []).length;
pass(securityDefinerCount > 0 && failClosedRowSecurityCount === securityDefinerCount,
  'every CTRL-002 SECURITY DEFINER function must set fail-closed row_security=off');
pass(migration.includes(
  'ALTER FUNCTION build_control.validate_record_version_insert() SECURITY DEFINER;'),
  'owner record-version append trigger must cross the guardian table-lock boundary safely');

const bootstrap = text('db/bootstrap/bootstrap_ctrl002.psql');
const bootstrapReadback = text('db/tests/ctrl002_bootstrap_readback.sql');
const catalogFingerprint = text('db/tests/ctrl002_catalog_fingerprint.sql');
for (const fragment of [
  'build_control.validate_record_version_insert()',
  'build_control.emit_record_version_event()',
  'build_control.ensure_identity_has_version()',
  'build_control.ensure_event_has_outbox()',
  'build_control.validate_program_version_insert()',
  'build_control.validate_gate_identity_insert()',
  'build_control.validate_gate_version_insert()',
  'build_control.validate_wave_identity_insert()',
  'build_control.validate_wave_version_insert()',
  'build_control.validate_task_identity_insert()',
  'build_control.validate_task_version_insert()',
  'build_control.validate_dependency_insert()',
  'build_control.validate_exit_criterion_insert()',
  'build_control.validate_coverage_insert()',
  'build_control.admit_task_pass_authorization(',
  'build_control.task_pass_bundle_is_complete(',
  'build_control.successor_is_eligible_at(',
  'build_control.close_task_pass_atomic(',
  'build_control.activate_wave(',
  'veroxa_pass_guardian',
  'task_pass_authorization_bindings',
  'task_pass_closeouts'
]) {
  pass(bootstrap.includes(fragment), `CTRL-002 bootstrap lacks ${fragment} postcondition`);
  pass(bootstrapReadback.includes(fragment), `CTRL-002 bootstrap readback lacks ${fragment}`);
}
for (const fragment of [
  'owner-writable CTRL-002 relation % has unsafe ACLs',
  'owner-read-only CTRL-002 relation % has unsafe ACLs',
  'protected CTRL-002 relation % has wrong owner',
  'guardian foreign-key lock ACL for %.% is not exact or leaked to owner',
  "('control_owners', 'created_at')",
  "('record_identities', 'created_at')",
  "('record_versions', 'effective_at')",
  "('control_events', 'event_type')",
  'has_any_column_privilege('
]) {
  pass(bootstrapReadback.includes(fragment), `CTRL-002 bootstrap readback lacks ${fragment}`);
}
for (const trigger of [
  'record_versions_validate_insert',
  'record_versions_emit_event',
  'program_versions_validate_insert',
  'gate_versions_validate_insert',
  'wave_versions_validate_insert',
  'gate_identities_validate_insert',
  'task_identities_validate_insert',
  'task_versions_validate_insert',
  'task_dependencies_validate_insert',
  'gate_exit_criteria_validate_insert',
  'gate_exit_coverage_validate_insert'
  , 'task_versions_require_complete_pass'
  , 'task_pass_closeouts_require_complete_bundle'
  , 'task_evidence_require_complete_bundle'
  , 'task_lock_releases_require_complete_bundle'
  , 'current_state_invalidations_require_complete_bundle'
  , 'task_transition_events_require_complete_bundle'
  , 'task_outbox_events_require_complete_bundle'
]) {
  pass(bootstrapReadback.includes(trigger), `CTRL-002 bootstrap readback lacks ${trigger}`);
}
for (const fragment of [
  'search_path=pg_catalog, build_control',
  'row_security=off',
  'cardinality(procedure.proconfig) <> 2'
]) {
  pass(bootstrapReadback.includes(fragment),
    `CTRL-002 bootstrap readback lacks hardened function config ${fragment}`);
}
for (const fragment of [
  'ctrl002_types AS',
  'pg_catalog.pg_enum',
  "'program_runtime_status', 'gate_runtime_status'",
  "'wave_runtime_status', 'task_runtime_status'",
  "'function_owner'",
  "'owner_is_guardian'",
  "'reject_mutation'",
  "'reject_sensitive_row'",
  "'validate_record_version_insert'",
  "'emit_record_version_event'",
  "'validate_record_payload'",
  "'status_allowed'",
  "'ensure_identity_has_version'",
  "'ensure_event_has_outbox'",
  "'owner_kind', 'owner_status', 'record_kind', 'record_status'",
  "'record_versions'"
  , "'acl', coalesce(attribute.attacl::text, '')"
]) {
  pass(catalogFingerprint.includes(fragment),
    `CTRL-002 catalog fingerprint lacks ${fragment}`);
}

const sqlTests = text('db/tests/002_ctrl002.sql');
for (const fragment of [
  'duplicate key',
  'missing dependency endpoint',
  'dependency cycle rejected',
  'dependency endpoints must share one wave and epoch',
  'invalid task supersession',
  'uncovered mandatory gate exits',
  'stale or missing wave|stale or inactive wave',
  'historically activated wave',
  'historically activated program',
  'Verifier bypass: reopen the active frozen wave',
  'verifier-priority-zero-injection',
  'PROGRAM-INTEGRITY',
  "('GATE-000', 1, 'held'",
  'identity-only-predecessor-a',
  "VALUES ('CTRL-901', 'CTRL-900')",
  "VALUES ('CTRL-900', 1, 'passed')",
  "VALUES ('CTRL-900', 1, 'verified_candidate')",
  "VALUES ('CTRL-900', 1, 'cancelled')",
  'coverage task CTRL-900 lacks a current task version',
  "activate_wave('WAVE-INTEGRITY-001', 1, 1)",
  'legacy_headless_eligibility',
  'Legacy malformed graph eligibility defense-in-depth proof',
  'legacy_headless_closeout',
  'Legacy malformed graph closeout defense-in-depth proof',
  'lacks a current task version|incomplete task head',
  'headless dependency, coverage, activation, eligibility, and PASS attempts must roll back completely without changing primary-next',
  'require no bootstrap exception',
  "'CTRL-103', 1, 'planned'",
  "activate_wave('WAVE-G1-001', 3, 1)",
  'without changing primary-next',
  'terminal supersession must remain frozen',
  'must be strictly newer than program',
  'WAVE-G1-003',
  "'CTRL-201', 1, 'planned'",
  'direct self-hashed evidence and PASSED-version attempt',
  'direct supporting-row construction attempt',
  'ALTER TABLE build_control.program_versions',
  'DISABLE TRIGGER program_versions_validate_insert',
  'ALTER TABLE build_control.gate_versions',
  'DISABLE TRIGGER gate_versions_validate_insert',
  'ALTER TABLE build_control.wave_versions',
  'DISABLE TRIGGER wave_versions_validate_insert',
  'DROP TRIGGER wave_versions_validate_insert ON build_control.wave_versions',
  'DROP FUNCTION build_control.validate_program_version_insert() CASCADE',
  'DROP FUNCTION build_control.validate_gate_version_insert() CASCADE',
  'DROP FUNCTION build_control.validate_wave_version_insert() CASCADE',
  'DROP FUNCTION build_control.activate_wave(text, integer, bigint) CASCADE',
  'ALTER TYPE build_control.program_runtime_status',
  'ALTER TYPE build_control.gate_runtime_status',
  'ALTER TYPE build_control.wave_runtime_status',
  "ALTER TYPE build_control.task_runtime_status",
  "DROP FUNCTION build_control.reject_mutation() CASCADE",
  'ALTER TABLE build_control.task_dependencies',
  'DISABLE TRIGGER task_dependencies_reject_mutation',
  "DELETE FROM build_control.task_dependencies",
  'DROP FUNCTION build_control.validate_dependency_insert() CASCADE',
  'ALTER TABLE build_control.task_identities',
  'DISABLE TRIGGER task_identities_validate_insert',
  'owner-ddl-priority-zero-injection',
  'DROP FUNCTION build_control.validate_task_identity_insert() CASCADE',
  'ALTER TABLE build_control.gate_exit_coverage',
  'DISABLE TRIGGER gate_exit_coverage_reject_mutation',
  'DELETE FROM build_control.gate_exit_coverage',
  'DROP FUNCTION build_control.validate_coverage_insert() CASCADE',
  'ALTER TABLE build_control.gate_exit_criteria',
  'DISABLE TRIGGER gate_exit_criteria_validate_insert',
  'DROP FUNCTION build_control.validate_exit_criterion_insert() CASCADE',
  'owner graph DDL, dependency-delete, coverage-delete, and priority-injection attempts must leave zero residue and primary-next unchanged',
  'owner record-version authoring must be append/read only under guardian ownership',
  'guardian PostgreSQL 17 foreign-key lock columns must be exact and must not leak UPDATE to the ordinary owner',
  'owner-role PostgreSQL 17 foreign-key FOR KEY SHARE path must append the complete inherited ledger chain',
  'owner inherited-ledger foundation authoring must be append/read only',
  'DISABLE TRIGGER control_owners_reject_mutation',
  "UPDATE build_control.control_owners SET status = 'retired'",
  'owner mutation fixture must begin at the exact active owner_status',
  'valid-enum owner mutation fixture must leave the owner active',
  'DISABLE TRIGGER record_identities_require_version',
  'DROP FUNCTION build_control.ensure_identity_has_version() CASCADE',
  'DISABLE TRIGGER control_events_require_outbox',
  'DROP FUNCTION build_control.ensure_event_has_outbox() CASCADE',
  'DISABLE TRIGGER outbox_events_reject_mutation',
  'DROP VIEW build_control.record_heads',
  'ALTER TYPE build_control.record_status',
  'owner foundation DDL and mutation attempts must leave the revocation path intact',
  'ALTER TABLE build_control.record_versions',
  'DISABLE TRIGGER record_versions_reject_mutation',
  'DROP TRIGGER record_versions_validate_insert',
  'ALTER FUNCTION build_control.validate_record_version_insert()',
  'DROP FUNCTION build_control.emit_record_version_event() CASCADE',
  'DROP FUNCTION build_control.validate_record_payload(',
  'DROP FUNCTION build_control.status_allowed(',
  'CREATE POLICY test_hide_pass_authorization_from_guardian',
  'owner cannot install an inherited-ledger RLS hiding policy',
  'Authorization revoked after exact admission',
  'later authorization revocation must remain visible and keep the admitted binding inactive',
  'Current State refreshed after exact admission',
  'later Current State must remain visible and keep the admitted state binding stale',
  'savepoint cleanup must restore the exact admitted authorization and Current State fixture heads',
  'owner-forged generic authorization attempt',
  'malformed predecessor PASS',
  'authorization omission',
  'evidence omission',
  'lock-release omission',
  'Current State invalidation omission',
  'transition-event omission',
  'outbox omission',
  'interrupted atomic closeout',
  'contradictory or incomplete bundle',
  'VXA-AUTH-G1A-2026-09-03-008',
  'BOOT-900',
  'CTRL-105',
  'Successor advanced after predecessor canonical PASS',
  'late:retroactive:lock',
  '["CTRL-002", "CTRL-101", "CTRL-102"]',
  'finite contiguous starvation rank',
  'idempotent replay',
  'first fan-in predecessor PASS must commit a complete false successor projection',
  'final fan-in predecessor PASS must commit a complete true successor projection',
  'first fan-in replay after the second PASS must remain idempotent and historically false',
  'future eligible_after must preserve predecessor PASS with a false projection',
  'fan-in and future closeouts must emit neutral projection events and outbox rows',
  'AS authorization_fixture(auth_id);',
  'AS authorization_fixture(auth_id, task_id, successor_task_id);',
  'role % received atomic PASS authority'
]) {
  pass(sqlTests.includes(fragment), `CTRL-002 adversarial proof lacks ${fragment}`);
}
for (const fragment of [
  'FROM build_control.control_events AS event',
  'JOIN build_control.outbox_events AS outbox',
  'ON outbox.event_id = event.event_id',
  'AND outbox.event_sha256 = event.event_sha256',
  'AND outbox.correlation_id = event.correlation_id',
  'AND outbox.created_at = event.occurred_at',
  'WHERE event.aggregate_record_id IN ('
]) {
  pass(sqlTests.includes(fragment),
    `owner-role PostgreSQL 17 FK regression lacks exact event/outbox binding: ${fragment}`);
}
pass(!/\bAS\s+authorization(?=\s*\()/i.test(sqlTests),
  'CTRL-002 adversarial fixtures must not reuse reserved authorization as an alias');
pass(!sqlTests.includes("UPDATE build_control.control_owners SET status = 'inactive'"),
  'owner mutation regression must not fail during invalid enum-literal coercion');
const legacyMalformedPassFixtureBoundary = [
  'RESET ROLE;',
  'SET CONSTRAINTS ALL IMMEDIATE;',
  'SET CONSTRAINTS ALL DEFERRED;',
  'SAVEPOINT legacy_malformed_pass_setup;',
  'ALTER TABLE build_control.task_versions'
].join('\n');
pass(sqlTests.includes(legacyMalformedPassFixtureBoundary),
  'legacy malformed-PASS fixture must drain valid pending events, restore deferred mode, and only then enter rollback-isolated DDL');
pass(!sqlTests.includes("('GATE-000', 1, 'passed'"),
  'CTRL-002 synthetic Gate 0 fixture must not create a PASS claim');

const runner = text('scripts/test-ctrl002-postgres.mjs');
for (const fragment of [
  "const allowedHosts = new Set(['127.0.0.1', '[::1]'])",
  "parsedUrl.port !== '5432'",
  'parsedUrl.username !== \'postgres\'',
  'CTRL002_DISPOSABLE_DATABASE',
  'CTRL002_ISOLATED_CLUSTER',
  'post_ctrl002_failure_absent.sql',
  'ctrl002_catalog_fingerprint.sql',
  'CTRL002_POSTGRES_TESTS_PASS_CANDIDATE_ONLY',
  'irreversible_historical_wave_freeze',
  'owner_role_priority_zero_bypass_rejection',
  'terminal_supersession_graph_non_reopening',
  'strictly_newer_successor_wave_epoch',
  'headless_task_activation_rejection',
  'headless_dependency_admission_rejection',
  'versionless_gate_exit_coverage_rejection',
  'version_one_nonplanned_task_rejection',
  'missing_predecessor_head_fail_closed',
  'incomplete_graph_closeout_rejection',
  'deterministic_primary_next_rollback_preservation',
  'bootstrap_pass_exception'
  , 'guardian_atomic_pass_boundary'
  , 'owner_role_postgresql17_fk_key_share_path'
  , 'owner_direct_evidence_pass_rejection'
  , 'owner_support_row_forgery_rejection'
  , 'owner_dependency_delete_rejection'
  , 'owner_priority_injection_rejection'
  , 'owner_coverage_ddl_rejection'
  , 'owner_record_ledger_monotonicity_rejection'
  , 'owner_revocation_path_foundation_rejection'
  , 'owner_forged_authorization_rejection'
  , 'malformed_pass_dependency_rejection'
  , 'authorization_omission_rollback'
  , 'evidence_omission_rollback'
  , 'lock_release_omission_rollback'
  , 'current_state_invalidation_omission_rollback'
  , 'transition_event_omission_rollback'
  , 'outbox_omission_rollback'
  , 'exact_authorization_binding'
  , 'canonical_pass_bundle'
  , 'fanin_successor_projection'
  , 'future_eligible_after_projection'
  , 'historical_false_projection_replay'
  , 'idempotent_replay_after_successor_advance'
  , 'boot_route_bypass_rejection'
  , 'late_lock_rejection'
]) {
  pass(runner.includes(fragment), `CTRL-002 runner lacks ${fragment}`);
}
pass(!/exec(?:Sync)?\s*\(/.test(runner), 'CTRL-002 runner must not invoke a shell');

const highConfidenceSecretPatterns = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['OpenAI-style secret', /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['credential-bearing PostgreSQL URL', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/]
];
for (const [relativePath, contents] of files) {
  const source = contents.toString('utf8');
  for (const [label, pattern] of highConfidenceSecretPatterns) {
    pass(!pattern.test(source), `${relativePath} contains a high-confidence ${label} pattern`);
  }
}

const draftWorkflow = text('ci/drafts/ctrl002.github-actions.yml');
let activeWorkflow = '';
try {
  activeWorkflow = await readFile(resolve(root, '.github/workflows/ctrl002.yml'), 'utf8');
} catch {
  // The inactive first commit is required before the stacked PR identity exists.
}
pass(sha256(draftWorkflow) === frozenCtrl002WorkflowSha256,
  'inactive CTRL-002 workflow changed from the frozen predecessor');
pass(Boolean(activeWorkflow), 'active CTRL-002 workflow is missing');
if (activeWorkflow) {
  pass(sha256(activeWorkflow) === frozenCtrl002WorkflowSha256,
    'active CTRL-002 workflow changed from the frozen predecessor');
}
const validateWorkflow = (workflow, active) => {
  pass(workflow.includes('pull_request:') && !workflow.includes('workflow_dispatch'),
    'CTRL-002 workflow must be pull-request-only');
  pass(workflow.includes('contents: read'), 'CTRL-002 workflow permissions must be contents:read');
  pass(workflow.includes('runs-on: ubuntu-24.04') && workflow.includes('timeout-minutes: 12'),
    'CTRL-002 workflow must use one standard Ubuntu job with a 12-minute limit');
  pass(workflow.includes("github.head_ref == 'build/gate1-ctrl-002'")
    && workflow.includes("github.base_ref == 'build/gate1-ctrl-001'")
    && workflow.includes('github.event.pull_request.draft == true'),
    'CTRL-002 workflow must bind the exact draft stacked branch relationship');
  pass(workflow.includes('postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4'),
    'CTRL-002 workflow must pin the approved PostgreSQL 17 identity');
  pass(!/actions\/(?:cache|upload-artifact|download-artifact)@/i.test(workflow),
    'CTRL-002 workflow must not cache or upload/download artifacts');
  const actionPins = [...workflow.matchAll(/uses:\s*[^\s@]+@([^\s#]+)/g)].map((match) => match[1]);
  pass(actionPins.length === 2 && actionPins.every((pin) => /^[0-9a-f]{40}$/.test(pin)),
    'every CTRL-002 GitHub Action must use one full commit SHA');
  pass((workflow.match(/^  [a-zA-Z0-9_-]+:\s*$/gm) ?? []).filter((line) =>
    !/^  (pull_request|contents):/.test(line)).length === 1,
    'CTRL-002 workflow must define exactly one job');
  if (active) {
    pass(!workflow.includes('__STACKED_PR_NUMBER__'), 'active CTRL-002 workflow has an unresolved PR identity');
    pass(/github\.event\.pull_request\.number == [1-9][0-9]*/.test(workflow),
      'active CTRL-002 workflow must bind the read-back PR number');
  } else {
    pass(workflow.includes('__STACKED_PR_NUMBER__'),
      'inactive CTRL-002 workflow must retain its pre-PR identity placeholder');
  }
};
validateWorkflow(draftWorkflow, Boolean(activeWorkflow));
if (activeWorkflow) {
  validateWorkflow(activeWorkflow, true);
  pass(activeWorkflow === draftWorkflow,
    'active CTRL-002 workflow must be the exact read-back-bound draft copy');
}

pass(packageJson.scripts?.['test:ctrl002-static'] === 'node scripts/validate-ctrl002.mjs'
  && packageJson.scripts?.['test:ctrl002-postgres'] === 'node scripts/test-ctrl002-postgres.mjs',
  'package scripts must expose deterministic CTRL-002 validation');
pass(Object.keys(packageJson.dependencies ?? {}).length === 0
  && Object.keys(packageJson.devDependencies ?? {}).length === 0
  && Object.keys(packageLock.packages?.['']?.dependencies ?? {}).length === 0
  && Object.keys(packageLock.packages?.['']?.devDependencies ?? {}).length === 0,
  'CTRL-002 must remain dependency-free');

const activeDocs = text('docs/ACTIVE_DOCS_INDEX.md');
pass(activeDocs.includes('| Version | 1.0.22 |')
  && activeDocs.includes('VXA-AUTH-G1A-2026-09-03-009')
  && activeDocs.includes(String(atomicPassDeniedCtrl002.verifierCommentId))
  && activeDocs.includes(authorization009Execution2.commit)
  && activeDocs.includes(`| Stacked draft PR | #2, open, draft, unmerged; authorization -009 execution-2 exact failed head ${authorization009Execution2.commit} |`)
  && !activeDocs.includes('| Stacked draft PR | #2, open, draft, unmerged; authorization -009 execution-1 exact failed head')
  && activeDocs.includes('two runs are used')
  && activeDocs.includes('four remain')
  && activeDocs.includes('drains valid deferred events'),
  'Active Documents Index must route execution-2 failure, remaining budget, and pending-trigger repair authority');
for (const reference of [
  'programs/PROGRAM-A.json',
  'programs/GATE-001.json',
  'tasks/CTRL-001.json',
  'tasks/CTRL-002.json',
  'evidence/CTRL-001-PASS.json',
  'governance/AUTHORIZATION_REGISTER.json',
  'governance/EVIDENCE_REGISTER.json',
  'current-state/CS-20260901-001.json'
]) {
  pass(activeDocs.includes(reference), `Active Documents Index omits ${reference}`);
}

const bundleRows = [...files.entries()]
  .filter(([relativePath]) => relativePath !== 'docs/governance/EVIDENCE_REGISTER.json')
  .map(([relativePath, contents]) => `${relativePath}\0${sha256(contents)}`)
  .sort();
const sourceBundleSha256 = sha256(bundleRows.join('\n'));
pass(authorization009TriggerRepairEvidence?.identity === `sha256:${sourceBundleSha256}`,
  'Authorization -009 execution-2 fixture-repair evidence does not bind the exact recomputed CTRL-002 source bundle');

if (failures.length > 0) {
  console.error(JSON.stringify({
    status: 'CTRL002_STATIC_VALIDATION_FAILED',
    ctrl002_source_bundle_sha256: sourceBundleSha256,
    failures
  }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'CTRL002_STATIC_VALIDATION_PASS_CANDIDATE_ONLY',
  workflow_state: activeWorkflow ? 'ACTIVE_EXACT_PR_BOUND' : 'INACTIVE_PENDING_STACKED_PR_IDENTITY',
  governing_manual_sha256: predecessor.manualSha256,
  frozen_ctrl001_commit: predecessor.commit,
  frozen_ctrl001_tree: predecessor.tree,
  frozen_ctrl001_files: Object.keys(protectedCtrl001).length,
  ctrl002_source_bundle_sha256: sourceBundleSha256,
  ctrl002_acceptance: 'CANDIDATE ONLY: hosted PostgreSQL 17 proof and independent exact-head verification remain required'
}, null, 2));
