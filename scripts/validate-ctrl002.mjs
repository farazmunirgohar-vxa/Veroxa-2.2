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
  'ci/drafts/ctrl001.github-actions.yml': 'e34b1cd07b8fc39efdb8c4489b842af94972ef20696fbfbca35559f938da8dfd'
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
pass(program.authority?.authorization_id === 'VXA-AUTH-G1A-2026-09-02-007'
  && program.irreversible_wave_freeze?.terminal_supersession_reopens_graph === false
  && JSON.stringify(program.irreversible_wave_freeze?.later_compilation_requires)
    === JSON.stringify(['new wave identity', 'strictly newer control epoch'])
  && program.dependency_integrity?.task_version_one_status === 'planned only'
  && program.dependency_integrity?.dependency_admission_requires_current_heads === true
  && program.dependency_integrity?.coverage_admission_requires_current_head === true
  && program.dependency_integrity?.activation_requires_current_head_for_every_task === true
  && program.dependency_integrity?.missing_predecessor_head_is_satisfied === false
  && program.dependency_integrity?.atomic_closeout_rejects_incomplete_wave_graph === true
  && program.dependency_integrity?.bootstrap_pass_exception === null,
  'PROGRAM-A must bind the authorized irreversible freeze and dependency integrity');

pass(ctrl002.task_id === 'CTRL-002' && ctrl002.program_id === 'PROGRAM-A'
  && ctrl002.gate_id === 'GATE-001', 'CTRL-002 task identity is inconsistent');
pass(ctrl002.authorization?.authorization_id === 'VXA-AUTH-G1A-2026-09-02-007'
  && ctrl002.authorization?.maximum_external_spend === 0
  && ctrl002.authorization?.maximum_job_minutes_per_run === 12
  && ctrl002.authorization?.correction_strategy === 'dependency-integrity-and-evidence-bound-pass'
  && ctrl002.authorization?.maximum_workflow_executions === 2
  && ctrl002.authorization?.workflow_executions_used === 1
  && ctrl002.authorization?.same_strategy_repair_executions_remaining === 0
  && ctrl002.authorization?.final_independent_verifier_count === 1
  && ctrl002.authorization?.preferred_verifier_comment_to_reuse === dependencyBlockedCtrl002.verifierCommentId
  && ctrl002.authorization?.replacement_verifier_permitted_only_if_preferred_unavailable === true,
  'CTRL-002 must bind the exact zero-cost dependency-integrity correction authorization');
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
pass(gate.active_task === 'CTRL-002' && /CTRL.?001.*PASS/i.test(gate.status)
  && gate.authority?.authorization_id === 'VXA-AUTH-G1A-2026-09-02-007',
  'Gate 1 must show CTRL-001 PASS and CTRL-002 active');
pass(currentState.authorization?.authorization_id === 'VXA-AUTH-G1A-2026-09-02-007'
  && currentState.authorization?.dependency_integrity_strategies_authorized === 1
  && currentState.authorization?.dependency_integrity_strategies_used === 1
  && currentState.authorization?.maximum_workflow_executions === 2
  && currentState.authorization?.workflow_executions_used === 1
  && currentState.authorization?.final_independent_verifier_count === 1
  && currentState.authorization?.preferred_verifier_comment_to_reuse === dependencyBlockedCtrl002.verifierCommentId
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
    .includes(String(failedCandidate.failureCommentId))
  && ciObservation?.observed_identity?.authorization_007_workflow_executions_used === 1,
  'Current State lacks exact authorization -007 execution-1 failure evidence');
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
    && entry.version === '1.0.1'
    && entry.status === 'ACTIVE_FINAL_SAME_STRATEGY_FIXTURE_CORRECTION_EXECUTION_PENDING'
    && entry.budget?.maximum_paid_spend === 0
    && entry.budget?.maximum_workflow_executions === 2
    && entry.budget?.workflow_executions_used === 1
    && entry.budget?.dependency_integrity_strategies_authorized === 1
    && entry.budget?.dependency_integrity_strategies_used === 1
    && entry.budget?.same_strategy_fixture_repairs_authorized === 1
    && entry.budget?.same_strategy_fixture_repairs_used === 1
    && entry.budget?.final_independent_verifier_count === 1
    && entry.budget?.additional_simultaneous_verifier_agents === 0
    && entry.frozen_execution_1_evidence?.commit === failedCandidate.commit
    && entry.frozen_execution_1_evidence?.tree === failedCandidate.tree
    && entry.frozen_execution_1_evidence?.workflow_run_id === failedCandidate.workflowRunId
    && entry.frozen_execution_1_evidence?.workflow_job_id === failedCandidate.workflowJobId
    && entry.frozen_execution_1_evidence?.source_bundle_sha256 === failedCandidate.sourceBundleSha256
    && entry.frozen_execution_1_evidence?.failure_checkpoint_comment_id === failedCandidate.failureCommentId),
  'Authorization Register lacks the active exact final-execution envelope');
pass((authorizationRegister.authorizations ?? []).some((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-02-003'
    && /CLOSED.*CTRL.?001.*PASS/i.test(entry.status)),
  'prior CTRL-001 authorization must be superseded closed at PASS');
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
const correctionEvidence = (evidenceRegister.entries ?? []).find((entry) =>
  entry.evidence_id === 'EVD-CTRL002-REPAIR-003');
pass(correctionEvidence?.status === 'SAME_STRATEGY_FIXTURE_SOURCE_VALIDATED_PENDING_FINAL_EXECUTION',
  'Evidence Register lacks the source-validated same-strategy final fixture correction');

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
  'CREATE TABLE build_control.task_dependencies',
  'CREATE TABLE build_control.gate_exit_criteria',
  'CREATE TABLE build_control.gate_exit_coverage',
  'CREATE VIEW build_control.eligible_tasks',
  'CREATE VIEW build_control.primary_next',
  'CREATE FUNCTION build_control.validate_wave_identity_insert',
  'CREATE FUNCTION build_control.activate_wave',
  'CREATE FUNCTION build_control.project_eligible_set',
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
  'LEFT JOIN build_control.task_heads AS predecessor',
  'predecessor.task_id IS NULL OR predecessor.status <> \'passed\'',
  'task or successor lacks a current task version',
  'task_transition_events_event_hash_unique',
  'task_transition_events_require_outbox',
  "'CTRL-EVT-'",
  "'CTRL-OUT-'",
  'FOR EACH ROW EXECUTE FUNCTION build_control.reject_sensitive_row()',
  'SET search_path = pg_catalog, build_control',
  'pg_advisory_xact_lock',
  'ON UPDATE RESTRICT ON DELETE RESTRICT'
]) {
  pass(migration.includes(fragment), `CTRL-002 migration lacks ${fragment}`);
}
pass(!/\bON\s+DELETE\s+CASCADE\b/i.test(migration), 'CTRL-002 migration must not cascade delete');
pass(!/\bUPDATE\s+build_control\./i.test(migration), 'CTRL-002 migration must be forward-only append/supersession');
pass(!migration.includes("'TASK-EVT-'"), 'CTRL-002 event identity must not collide with the inherited sk- secret detector');
pass(!migration.includes("'TASK-OUT-'"), 'CTRL-002 outbox identity must not collide with the inherited sk- secret detector');

const bootstrap = text('db/bootstrap/bootstrap_ctrl002.psql');
const bootstrapReadback = text('db/tests/ctrl002_bootstrap_readback.sql');
for (const fragment of [
  'build_control.validate_task_version_insert()',
  'build_control.validate_dependency_insert()',
  'build_control.validate_coverage_insert()'
]) {
  pass(bootstrap.includes(fragment), `CTRL-002 bootstrap lacks ${fragment} postcondition`);
  pass(bootstrapReadback.includes(fragment), `CTRL-002 bootstrap readback lacks ${fragment}`);
}
for (const trigger of [
  'task_versions_validate_insert',
  'task_dependencies_validate_insert',
  'gate_exit_coverage_validate_insert'
]) {
  pass(bootstrapReadback.includes(trigger), `CTRL-002 bootstrap readback lacks ${trigger}`);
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
  'active wave WAVE-INTEGRITY-001 epoch 1 has an incomplete task head',
  'headless dependency, coverage, activation, eligibility, and PASS attempts must roll back completely without changing primary-next',
  'require no bootstrap exception',
  "'CTRL-103', 1, 'planned'",
  "activate_wave('WAVE-G1-001', 3, 1)",
  'without changing primary-next',
  'terminal supersession must remain frozen',
  'must be strictly newer than program',
  'WAVE-G1-003',
  "'CTRL-201', 1, 'planned'",
  'interrupted atomic PASS',
  'contradictory evidence',
  '["CTRL-002", "CTRL-101", "CTRL-102"]',
  'finite contiguous starvation rank',
  'idempotent replay',
  'role % received atomic PASS authority'
]) {
  pass(sqlTests.includes(fragment), `CTRL-002 adversarial proof lacks ${fragment}`);
}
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
pass(activeDocs.includes('| Version | 1.0.17 |')
  && activeDocs.includes('VXA-AUTH-G1A-2026-09-02-007')
  && activeDocs.includes('5505664649'),
  'Active Documents Index must route the dependency-integrity correction authority');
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
pass(correctionEvidence?.identity === `sha256:${sourceBundleSha256}`,
  'Correction evidence does not bind the exact recomputed CTRL-002 source bundle');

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
