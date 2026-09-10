import { validateRuntimeViewSource } from '../ci/regressions/ctrl003-completion-view-contract.mjs';
import { validateCompletionSource, validateWorkflowSource } from '../ci/regressions/ctrl003-completion-contract.mjs';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const pass = (condition, message) => {
  if (!condition) failures.push(message);
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const governing = Object.freeze({
  historicalSourceSha256: '9f5d7294b856f71a9770eea7ef9a1c0b911f8ac4902d96fcda00f31f496b608e',
  canonicalSpecSha256: 'd23ab17e2b8cb4e70ecbd9bc02d29f9d90fa631b07ea700145c21e09f84eebaa',
  manualSha256: '09f712cda4e8886da05777f76507a8460cf0c8af9e88bf40b6e4532a821ca97c',
  authorizationId: 'VXA-AUTH-G1A-2026-09-03-016',
  authorizationVersion: '1.0.0',
  commandId: 'CMD-G1A-CTRL003-PORTABLE-PROVENANCE-RECOVERY-2026-09-03-016',
  activationNonce: '9793f5c7c7dc54223ff9d133249034e4',
  portableReleaseId: 'VXA-PROMPT-RELEASE-G1A-CTRL003-2026-09-04-018',
  innerPromptUtf8Bytes: 34377,
  innerPromptSha256: '376bdcea9de209b295d7ca8b5912d9eb3bf3beb867517b12a52c853ae19cfd4d',
  stewardAttestationSha256: 'b989a559a49c6730fd7f0eca3355ca4d66572c92c012af9ef70c78303b2919d7',
  methodCommit: '2fedeac322b6bafa9927d1c443f52c9635847641',
  methodBindingsSha256: '7c62500a479444dc9accf4d02095397214ce0d4b299a4d3a2dfa9e6792f62fb9',
  admissionCommentId: 5534690762,
  admissionCommentBodyUtf8Bytes: 44414,
  staffPacketId: 'VXA-STAFF-CTRL003-EXECUTOR-016-01',
  staffDispatchNonce: '4ac964cb22f977838137ea83989d5525',
  staffInputManifestSha256: '66f735648889663d84cc7ca4e6ed47034805708797678c6cde1e93570c2cfef7',
  staffDedupeKey: 'be22ebf6c51431538b4dddb484fa71a058ef0d1658ffd19a8a2db389454de8a2',
  staffRolePath: '/root/ctrl003_executor_016',
  repositoryId: 1353041974,
  defaultHead: '3d1a45dc6801b4344a248e6a6f7d88692d725871',
  startingHead: '506c4fa4bb5a11e50c1226be4325ace08f21c0f2',
  startingTree: 'a6b0bfcb1f2a08b646b8b798e5045de30c0e8c0c',
  startingParent: 'ec7ae4fdd960d7939c92c1f195b04802f2b103de',
  startingBundle: '8c80cebb3ea805bb2218d9cdedb0c972b5a30e49673f96bb9e2d79e012542be4',
  quarantinedRun: 33779565719,
  quarantinedJob: 100729607494,
  ctrl001Commit: '4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f',
  ctrl001Tree: 'fcb77bd2d32a22935201c9f3f27aec4017dbe532',
  ctrl002Commit: '20a8647a942d6a02aa2b99e506374f27da1b6d37',
  ctrl002Tree: 'ff485db6272507fba89ab452bde9102d23fa0b4d',
  ctrl002Parent: 'd14c55b5709827d812ca8c05f6ff41d7fdf1c455',
  ctrl002Bundle: 'dc262db6d69b47f54c74e1be71586081d5b8b95053caf183119053aa3e6307ae',
  ctrl002Run: 33717824464,
  ctrl002Job: 100530612835,
  ctrl002SourceComment: 5520824629,
  ctrl002SuccessComment: 5520840508,
  ctrl002VerifierComment: 5520921387,
  ctrl002TerminalComment: 5520931677
});

const synchronizedMethodBindings = Object.freeze({
  continuity_reviewer_sha256: '852310335963ace11490a5b48addad039b4d507a3295bad5924a10566d938e27',
  method_commit_oid: governing.methodCommit,
  prompt_steward_metadata_sha256: '1de4d6b8942bc390ece2a3335493baa3506b2df33e04676cda41d62f8ea38ae1',
  prompt_steward_skill_sha256: '8490ae84d5754ea8c4a1004ec23838e2e72738dbeb74936e6f7f1451c16ad4f9',
  staff_network_metadata_sha256: '9265ce864db54f270b6513c545b247dfffe6af69a557aad5a498e5493ef0fd69',
  staff_network_skill_sha256: '1cfd06d5d6572015df2e5e2cc1ee22151c95bcff30b4a4944e4d41ad131ddfd4',
  staff_protocol_sha256: '594b4750c3f6ee3a5fff58cf765b974adf26c603ea5ea23fd06bef02614ae3b2',
  workflow_control_metadata_sha256: '41ad5c83f0fa66b30b8e17f070f29fb25afacc06201f31eb2767262ea1c0615c',
  workflow_control_skill_sha256: 'f6a67657b916592a51626b325c5386ee50b075c6b4fef087e17d47cb83e6dfa0'
});

const requiredStaffResultFields = Object.freeze([
  'protocol_version', 'packet_id', 'dispatch_nonce', 'dedupe_key', 'input_manifest_hash',
  'role_receipt', 'evidence_read', 'observations', 'inferences', 'findings',
  'adapter_disposition', 'role_verdict', 'task_state_claim', 'verification_disposition',
  'recommendations', 'changes_made', 'validation_performed',
  'failed_attempts_and_strategy_revision', 'uncertainties_and_limits',
  'budget_used_and_remaining', 'rollback_or_containment', 'next_handoff',
  'result_hash_and_supersedes'
]);

// Authorization -010 section 12, frozen before the first source update.
const mutableManifest = Object.freeze([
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
  'docs/tasks/CTRL-002.json',
  'docs/tasks/CTRL-003.json',
  'docs/evidence/CTRL-002-PASS.json',
  'db/migrations/003_build_control_coordinator_safety.sql',
  'db/bootstrap/bootstrap_ctrl003.psql',
  'db/tests/pre_ctrl003_absent.sql',
  'db/tests/post_ctrl003_failure_absent.sql',
  'db/tests/ctrl003_bootstrap_readback.sql',
  'db/tests/ctrl003_catalog_fingerprint.sql',
  'db/tests/003_ctrl003.sql',
  'db/tests/ctrl003_race_setup.sql',
  'db/tests/ctrl003_leader_contender_a.sql',
  'db/tests/ctrl003_leader_contender_b.sql',
  'db/tests/ctrl003_overlap_contender.sql',
  'db/tests/ctrl003_disjoint_contender_a.sql',
  'db/tests/ctrl003_disjoint_contender_b.sql',
  'db/tests/ctrl003_stale_fence_contender.sql',
  'db/tests/ctrl003_pause_contender.sql',
  'db/tests/ctrl003_race_verify.sql',
  'scripts/validate-ctrl003.mjs',
  'scripts/test-ctrl003-postgres.mjs',
  'ci/drafts/ctrl003.github-actions.yml',
  '.github/workflows/ctrl003.yml'
]);

// Every parent-tree path outside the mutable manifest is byte-frozen.
const frozenParentFiles = Object.freeze({
  '.github/workflows/ctrl001.yml': 'dc99786f0d157e75efa5ed674f39089281fa62e6b0b6ea8806e326f7f6aad46e',
  '.github/workflows/ctrl002.yml': '5c5fdf40758b7f7efe4c9b9a88638073a57b799eea9b00141a0a984b063a7657',
  'ci/drafts/ctrl001.github-actions.yml': 'e34b1cd07b8fc39efdb8c4489b842af94972ef20696fbfbca35559f938da8dfd',
  'ci/drafts/ctrl002.github-actions.yml': '5c5fdf40758b7f7efe4c9b9a88638073a57b799eea9b00141a0a984b063a7657',
  'db/bootstrap/bootstrap_ctrl001.psql': '4e5a2f7ff9e3ab2e54b9e896c787c49ea35a78a99d56740ea4e3f5616aea015b',
  'db/bootstrap/bootstrap_ctrl002.psql': 'cbac71c170226dd54a19e2e46b94d37a54af5a23a5f2cf3aa1f4aa71eb69e4f5',
  'db/migrations/001_build_control_ctrl001.sql': 'd85c51fff246884524ab4249cecb66155b26d9731f24a140042d441c4dee9ce3',
  'db/migrations/002_build_control_program_dag.sql': '41097dff6ada0866c91f3fe81f46b02bb7d5865e8a9cc65d535cb46e715cc3e4',
  'db/tests/001_ctrl001.sql': '3145e23f3633fe9f40348f137f7c58f0a0fa7fa1431d36cf17f043f05e86faac',
  'db/tests/002_ctrl002.sql': '910a768a96f1fd0c1ada4e0fa2284b2614fbe3c8a1825100d179395a9553615e',
  'db/tests/backup_restore_readback.sql': 'f038b334fff3e877ac1b297b00ba9eb576b767b9dd76738a21f43ac8c7226263',
  'db/tests/bootstrap_readback.sql': 'f01437929d2c5d5574b6546ab7693c90cf9e1727252d4bbc02f14e0214b24322',
  'db/tests/catalog_fingerprint.sql': '859dc0ee333b7dfb52c90e8e6132b44eebb6edf191480e9bc503b57a84824a4e',
  'db/tests/concurrency_contender.sql': 'd370206692d0f4289b9901b2bccec6cb73afca2fb04c7b83ff6f4e8b212eefac',
  'db/tests/concurrency_contender_a.sql': '87efca2bbb4c3e4bde7f4365d3fcf8a439934550cd7a1248bc4805d78932e319',
  'db/tests/concurrency_contender_b.sql': 'd0ddb7ae6d9207e5c33b761e79a5acae755638c368c9149dd0e762ffa06d2e7b',
  'db/tests/concurrency_setup.sql': '1fce18cfc1e99b52390cf5bf58fb90500aa0179f5754902a78bae203332d6c92',
  'db/tests/concurrency_verify.sql': 'b67094936a6789ba9d8c30805411d836f7dab080b8709d3813a26cdbe72f63be',
  'db/tests/ctrl002_bootstrap_readback.sql': '6dd26bfc6d15bf16580eea129ee6ed244b594924b8882cde05ed6fc807619bd4',
  'db/tests/ctrl002_catalog_fingerprint.sql': '52008343e133845fcbb1b641e93ae04d0cd8d6b3780bd3f133b54ae0d0a66367',
  'db/tests/post_ctrl002_failure_absent.sql': '580ff62d2602efc7eda86457c86bb2286aa65cd52d46b729f694276c74b5bb75',
  'db/tests/post_failure_absent.sql': '196f5cf4516cd95ff7ed336f37f7f0f12e45ca89db3a78c970fe2329deba3bc5',
  'db/tests/pre_bootstrap_absent.sql': '711ad4202674afbf024e61620874c4d78b308ad06718d15e7d0e7c6295475ef6',
  'db/tests/pre_ctrl002_absent.sql': '545cc9ce090591e4c5128321ec3cbcb18013ab1a727afb4eaa71844a8de4ec6e',
  'docs/evidence/CTRL-001-PASS.json': 'e9b4ff383c0ca97f1e52bc32bc220bf8bbd04d0ff0dbb3eb6387a24becc9186c',
  'docs/governance/FOUNDER_DECISIONS.json': '6ea94a6729a242f701a9d330a26e8b19e8150d613b72faf43bbf52b9930a6af0',
  'docs/governance/MASTER_ADOPTION.md': 'cfcd213b9d85f65bda62a1dda364c1fc542c26227cccd0a31209d782e516e1c5',
  'docs/governance/RECORD_POLICY.md': '8e53bc7337bfaddbeb1946b92fc58d1f3e8e5670b5a6e122766c18a55a3d1a39',
  'docs/governance/SOURCE_MANIFEST.json': '63c8a0606552e6a31930860913eaa9614b5c39d256800c8d60d6301728e7845a',
  'docs/tasks/CTRL-001.json': 'f8177cd32b73eaa3e7c35d3d4ab2f8089b784f1ab88dc2c0df6019572dca48e9',
  'scripts/test-ctrl002-postgres.mjs': '42c8fb4a2fa0a1e3cdfa8285a8e22e8dcbdad84bee2a3213d0514da5d16b0abd',
  'scripts/test-postgres.mjs': 'd4df5d42d23ea9d323e2373b25b18dba19ede426d98662548d4a13ce4c46b471',
  'scripts/validate-ctrl002.mjs': '293084822f833cf1f56c513b96fc558799321b9ef353664c5865428d8eb2e88b',
  'scripts/validate.mjs': '5cf859a4c657c2a04a3cd05e00ba0e94614f88a864a4b09110f1ff4d99ce643a'
});

const inheritedValidatorPaths = Object.freeze([
  ...Object.keys(frozenParentFiles),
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
  'docs/tasks/CTRL-002.json'
]);

const sourceBundlePaths = Object.freeze([...new Set([
  ...mutableManifest,
  ...inheritedValidatorPaths
])].sort());
const exactAuthorizedSourcePaths = Object.freeze([...new Set([
  ...mutableManifest,
  ...Object.keys(frozenParentFiles)
])].sort());

const walk = async (directory) => {
  const paths = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) paths.push(...await walk(absolute));
    else if (entry.isFile()) paths.push(relative(root, absolute).replaceAll('\\', '/'));
    else failures.push(`unexpected non-file source entry: ${relative(root, absolute)}`);
  }
  return paths;
};


// Forward manual-runtime admission is separate from the unchanged historical -016 assertions.
// Historical records are never execution authority for the current candidate.
const manualEvidence = "docs/evidence/ctrl003-r1-manual-runtime-20260909";
const expectedManualGrant = {"acceptance_authorized":"INDEPENDENT_PASS_THEN_CANONICAL_APPEND_ONLY_PR5_COMMENT_WITH_HELPER_VERIFIED_READBACK","admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"admitted_at":"2026-09-09T23:45:04.569367+00:00","allowed_paths":["db/migrations/003_build_control_coordinator_safety.sql","db/bootstrap/bootstrap_ctrl003.psql","db/tests/003_ctrl003.sql","db/tests/pre_ctrl003_absent.sql","db/tests/post_ctrl003_failure_absent.sql","db/tests/ctrl003_*.sql","db/tests/ctrl003_completion_*.sql","scripts/validate-ctrl003.mjs","scripts/test-ctrl003-postgres.mjs","scripts/test-ctrl003-r1-runtime.mjs",".github/workflows/ctrl003-r1.yml","ci/regressions/test-ctrl003-process-evidence.mjs","ci/regressions/test-ctrl003-r1-boundary.mjs","ci/regressions/ctrl003-completion-*","package.json","package-lock.json","AGENTS.md","README.md","docs/ACTIVE_DOCS_INDEX.md","docs/current-state/CS-20260901-001.json","docs/governance/AUTHORIZATION_REGISTER.json","docs/governance/EVIDENCE_REGISTER.json","docs/governance/FOUNDER_DECISIONS.json","docs/programs/PROGRAM-A.json","docs/programs/GATE-001.json","docs/tasks/CTRL-003.json","docs/evidence/ctrl003-completion-20260909/**"],"authorization_id":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","base":"d3b85935878bb884185bc01234ed92aeaf8f9621","base_branch":"build/gate1-ctrl-003","base_tree":"ba643a877e39d909b75cc912c395911bca735075","billing_evidence":{"age_hours":20.30182482416667,"comment_id":5595319616,"observed_statement":"September 2026 account-bound included-capacity and Stop usage Yes","residual_limit":"Current account-global usage is not exposed; no global nonconsumption or enforcement guarantee claimed; reassess concrete invalidation before activation"},"branch":"fix/ctrl003-r1-manual-runtime-20260909","budgets":{"auditor_turns_each":2,"auditors":3,"branch_updates":3,"file_bytes":104857600,"file_creations":20,"file_requests":60,"final_verifier_turns":4,"github_reads":250,"hosted_invocations":3,"implementer_turns":8,"job_minutes_each":20,"job_minutes_total":60,"pr5_comments":18,"replacement_contexts_total":1,"steward_turns":6,"task_minutes":240},"command_id":"VXA-CMD-CTRL003-COMPLETION-20260909-001","concurrency":1,"control_epoch":1,"environment":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY","expires_at":"2026-09-10T03:45:04.569367+00:00","forbidden":["Supabase changes","Sites changes","merge","default branch writes","paid capacity","manual workflow dispatch","Actions artifacts","CTRL004 implementation","Product OS","retained database"],"launcher":"RETIRED","prior_grants":"CLOSED_NO_CAPACITY_TRANSFER","pull_request":5,"repository":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"revoked":false,"schema":"CTRL003_COMPLETION_GRANT/v1","source_release":{"inner_prompt_sha256":"dd65079cadc31f7c008590da2ace6bced87bd9c082fedeb4f7ef69d358d3bf14","inner_prompt_utf8_bytes":25047,"method_bindings":{"continuity_reviewer_sha256":"bda0970b582d7b425448728f3eb362a2870fd8acb8e18792ae0e916866c77007","integrity_tool_sha256":"58759b1967a920ddfdfdf4a9c1c500b9f93b8ee54a82051a3f3fa86a33753370","method_commit_oid":"a1b35410df2c3371d56d35e7a7734bf07d73bcc6","prompt_steward_metadata_sha256":"5c9d374fa891c74990fc1f1c22d79fb08d0fe1db778c2385337d6e3befdc3267","prompt_steward_skill_sha256":"200e64986ba6ad5c7f284acc4337115f8b2790dbf3414efb281532743b21a1e6","staff_network_metadata_sha256":"5e24e933fc2ed6bd36a0e5cf622bb6ddf80c80a738f91f56bf8b1086f815f67c","staff_network_skill_sha256":"3c45881ac80799511bc4fb84a51f481fafe47f72c7bd6b2c753839170652500f","staff_protocol_sha256":"6fcef3602b603cecef84a87e4c0b5182f313c01044188d0724efebabb3e9e4f4","workflow_control_metadata_sha256":"cec6fb9abd64414ecfd81a067c5d86c01674434e43bcc39f33fac8c6d5aabb13","workflow_control_skill_sha256":"601a4565491ceae6e7db8e194329ce0d948e47445f46163e32246cd174f86280"},"method_bindings_sha256":"9af28673790b8b1bac1207d8389625d65c9808cd1e047f708f9acd928f46bc30","release_packet_id":"VXA-CTRL003-COMPLETION-20260909-001","release_version":1,"schema":"VEROXA 2.2 PORTABLE PROMPT RELEASE/v2","steward_attestation_sha256":"81b99009618d001ffa6b0156690cfe2683863cda960b3fbec5c58d8316c5dccc","validation":"VALID_V2"},"source_release_raw_sha256":"afa03cba4c623c563b7f67b0af9e8c38265b31705a9e8f82b70258b1066c983d","spend_usd_max":0,"starting_head":"8e35dfb65f8ee4c38843bae61151f5f4843b3bc2","starting_tree":"ffb4394333799e9de20741f18d9ea3e8b255f129","terminal_route":"PR5_COMMENTS_ONLY_AFTER_ACTIVATION_SUCCESS_HEAD_FROZEN","wave":"WAVE-G1-001"};
const expectedHistory = {"AGENTS.md":"08f3dc0a506b5e2430957e1c25e53dc70a7af32515f7282d9c747e3c7398b36f","README.md":"dc2e10a439e9247da07c345597b007f69ca48acdb290f4f5b485e5b86d03475e","docs/ACTIVE_DOCS_INDEX.md":"b9999f8ed91b92fcb75805f76992d2a56af1726aba6bf6d993181eec0227d947","docs/current-state/CS-20260901-001.json":"150d8460216c9eea7589f5219d9866cf4b93e9a3fe725058f9123452190c6a73","docs/governance/AUTHORIZATION_REGISTER.json":"68bfdff4f60f8ebadaf12b9de8e224be735d162727f11708b0bc0a3c9de81662","docs/governance/EVIDENCE_REGISTER.json":"7e8ed33cedaaf84a539450d02fa2767fc90159cc3f38fe8e9bc74a973576479f","docs/governance/FOUNDER_DECISIONS.json":"6ea94a6729a242f701a9d330a26e8b19e8150d613b72faf43bbf52b9930a6af0","docs/programs/GATE-001.json":"1a4d2cb53e511dc0a508592aebda7143d304606fa5648c28daeae5cfb0378560","docs/programs/PROGRAM-A.json":"2a97f5669b88cf901166346386eeed11835bba81e3a581b0f13955b73a4d3e68","docs/tasks/CTRL-003.json":"32ab01cae800d904e429847aedc3332ca6acb5b54f85f1e68f49942f946d8a91"};
const expectedForwardRecords = {"docs/current-state/CS-20260901-001.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-01T03:40:27Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/current-state/CS-20260901-001.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Veroxa Architecture","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","record_id":"CS-20260901-001","record_type":"gate_0_current_state","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE","status_vocabulary":["COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/current-state/CS-20260901-001.json","sha256":"19dfea0f361f79d6c8ebb6ab0611739b77133e95f68ee4406bffaf09e36b08f9","version":"1.0.27"},"task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.28"},"docs/governance/AUTHORIZATION_REGISTER.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-01T03:40:27Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/governance/AUTHORIZATION_REGISTER.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Veroxa Governance","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","record_id":"AUTHORIZATION-REGISTER-001","record_type":"authorization_register","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE","status_vocabulary":["COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/governance/AUTHORIZATION_REGISTER.json","sha256":"a6002172624333085d6ab9185f73ecb0fb329fa7f83016cbcf898b97220d81e1","version":"1.0.23"},"task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.24"},"docs/governance/EVIDENCE_REGISTER.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-01T03:40:27Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/governance/EVIDENCE_REGISTER.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Veroxa Verification","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","record_id":"EVIDENCE-REGISTER-001","record_type":"evidence_register","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE","status_vocabulary":["COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/governance/EVIDENCE_REGISTER.json","sha256":"a3032ce71395e2609cf7193b073081d10265fc79837a8e93e44f855ff51c9b2f","version":"1.0.32"},"task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.33"},"docs/governance/FOUNDER_DECISIONS.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-01T03:40:27Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/governance/FOUNDER_DECISIONS.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Faraz Gohar","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","record_id":"DECISION-REGISTER-001","record_type":"founder_decision_register","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE","status_vocabulary":["COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/governance/FOUNDER_DECISIONS.json","sha256":"ff4b981184313c25625663d305d4573efc8b1a6218bb3d0802b85ed7d3200f2b","version":"1.0.2"},"task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.3"},"docs/programs/GATE-001.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-01T03:40:27Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/programs/GATE-001.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Veroxa Build Program","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","record_id":"GATE-001","record_type":"build_gate","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE","status_vocabulary":["COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/programs/GATE-001.json","sha256":"9c114abd8ba8da7700078f761adb11f2c6d9d670c702d8b245835999172555b6","version":"1.0.25"},"task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.26"},"docs/programs/PROGRAM-A.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-02T03:03:02Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/programs/PROGRAM-A.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Veroxa Architecture","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","record_id":"PROGRAM-A","record_type":"build_program","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE","status_vocabulary":["COMPLETION_GRANTED_AWAITING_INDEPENDENT_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/programs/PROGRAM-A.json","sha256":"fd3ecfea4d9b4ec73180e5ee1e0531ada16735af584b83c2a08602dc62d84a20","version":"1.0.19"},"task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.20"},"docs/tasks/CTRL-003.json":{"acceptance_included_in_current_grant":true,"acceptance_requires_separate_exact_reviewed_grant":false,"admission_comment":{"comment_manifest":{"author_id":287048686,"author_login":"farazmunirgohar-vxa","body_utf8_bytes":4083,"body_utf8_sha256":"1e4917c4ded93771c07d1078934d8365ed4df407f75a94739d9a87887d733d36","comment_id":5610344815,"created_at":"2026-09-09T23:45:10Z","html_url":"https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/5#issuecomment-5610344815","node_id":"IC_kwDOUKXINs8AAAABTmcRbw","pull_request_number":5,"repository_full_name":"farazmunirgohar-vxa/Veroxa-2.2","repository_id":1353041974,"updated_at":"2026-09-09T23:45:10Z"},"comment_manifest_sha256":"73e472a1ccbbda038c8daa07a5df25041f408ba39ae17d83a547b88324c40e26","schema":"GITHUB_COMMENT_READBACK/v1"},"created_at":"2026-09-03T05:20:00Z","current_authority":"VXA-AUTH-CTRL003-COMPLETION-20260909-001@1","current_command":"VXA-CMD-CTRL003-COMPLETION-20260909-001","environment_boundary":"DISPOSABLE_SYNTHETIC_POSTGRESQL_17_11_ONLY_NO_RETAINED_DATABASE","evidence_refs":[{"path":"docs/evidence/ctrl003-completion-20260909/ADMISSION.JSON"},{"path":"docs/evidence/CTRL-001-PASS.json"},{"path":"docs/evidence/CTRL-002-PASS.json"}],"gate_accepted_controls":["CTRL-001","CTRL-002"],"gate_count":{"accepted":2,"total":8},"gate_id":"GATE-001","grant_record":"docs/evidence/ctrl003-completion-20260909/GRANT.json","grant_sha256":"e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303","historical_authority_is_current":false,"inherited_contracts_and_historical_evidence":"docs/evidence/ctrl003-completion-20260909/history/docs/tasks/CTRL-003.json","limitations":["NO_RUNTIME_PROOF_YET","INDEPENDENT_VERIFICATION_AND_TERMINAL_READBACK_REQUIRED","INSTALLED_METHOD_UNCHANGED"],"manual_routing":"MANUAL_FOUNDER_COPY_PASTE_NEW_CHAT","owner":"Veroxa Build Operator","primary_next":"CTRL-003","prior_global_consumption":"UNRECONCILED_WHERE_EVIDENCE_MISSING","program_id":"PROGRAM-A","record_id":"CTRL-003","record_type":"build_task","source_refs":[{"path":"docs/governance/SOURCE_MANIFEST.json"},{"path":"docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt"}],"status":"IMPLEMENTED_AWAITING_ACCEPTANCE","status_vocabulary":["IMPLEMENTED_AWAITING_ACCEPTANCE"],"superseded_by":null,"supersedes":{"path":"docs/evidence/ctrl003-completion-20260909/history/docs/tasks/CTRL-003.json","sha256":"85682cd314909966120c8ab854966e8bd5ee9f8b2883bbb01f6e9267ca9d50f7","version":"1.0.9"},"task_id":"CTRL-003","task_pass_claim":false,"task_state":"IMPLEMENTED_AWAITING_ACCEPTANCE","terminal_state_route":"Read canonical helper-validated terminal comments on PR5 after activation; source projection remains frozen on first success.","updated_at":"2026-09-09T23:45:04.569367+00:00","version":"1.0.10"}};
const forwardPaths = ["db/migrations/003_build_control_coordinator_safety.sql","db/tests/003_ctrl003.sql","scripts/validate-ctrl003.mjs","scripts/test-ctrl003-postgres.mjs","scripts/test-ctrl003-r1-runtime.mjs",".github/workflows/ctrl003-r1.yml","ci/regressions/ctrl003-r1-original.patch","ci/regressions/test-ctrl003-process-evidence.mjs","ci/regressions/test-ctrl003-r1-boundary.mjs"];
const evidencePaths = ["docs/evidence/ctrl003-r1-manual-runtime-20260909/PRIOR_IMPLEMENTATION.md","docs/evidence/ctrl003-r1-manual-runtime-20260909/HISTORICAL_CI_VALIDATION_PLAN.md","docs/evidence/ctrl003-r1-manual-runtime-20260909/PRIOR_SOURCE_REVIEW.md","docs/evidence/ctrl003-r1-manual-runtime-20260909/RETURNED_RELEASE.txt","docs/evidence/ctrl003-r1-manual-runtime-20260909/ADMISSION.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/GRANT.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/README.md","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/AGENTS.md","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/ACTIVE_DOCS_INDEX.md","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/programs/GATE-001.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/programs/PROGRAM-A.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/tasks/CTRL-003.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/current-state/CS-20260901-001.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/governance/FOUNDER_DECISIONS.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/governance/AUTHORIZATION_REGISTER.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/history/docs/governance/EVIDENCE_REGISTER.json","docs/evidence/ctrl003-r1-manual-runtime-20260909/HISTORY_MANIFEST.json"];

const observedPaths = (await walk(root)).sort();
const allowedPaths = new Set([...Object.keys(frozenParentFiles), ...mutableManifest, ...forwardPaths, ...evidencePaths]);
for (const path of observedPaths) pass(allowedPaths.has(path) || path.startsWith('docs/evidence/ctrl003-completion-20260909/') || /^ci\/regressions\/ctrl003-completion-[A-Za-z0-9._-]+$/.test(path) || /^db\/tests\/ctrl003_[A-Za-z0-9._-]+\.sql$/.test(path), `path outside mutable manifest: ${path}`);
for (const path of Object.keys(frozenParentFiles)) {
  pass(observedPaths.includes(path), `frozen parent path is missing: ${path}`);
}
for (const path of mutableManifest) {
  if (path !== '.github/workflows/ctrl003.yml') {
    pass(observedPaths.includes(path), `required substantive mutable path is missing: ${path}`);
  }
}

const files = new Map();
for (const path of observedPaths) {
  try {
    files.set(path, await readFile(resolve(root, path)));
  } catch (error) {
    failures.push(`unreadable ${path}: ${error.message}`);
  }
}
const actualFiles = new Map(files);
for (const [path, expected] of Object.entries(expectedHistory)) {
  const historicalPath = `${manualEvidence}/history/${path}`;
  pass(sha256(actualFiles.get(historicalPath) ?? '') === expected, `historical bytes changed: ${path}`);
  files.set(path, actualFiles.get(historicalPath));
}
const completionEvidence="docs/evidence/ctrl003-completion-20260909";
const manualRaw = actualFiles.get(`${completionEvidence}/GRANT.json`);
pass(manualRaw?.toString('utf8') === JSON.stringify(expectedManualGrant), 'current grant differs from exact admitted authority');
pass(sha256(actualFiles.get(`${completionEvidence}/RETURNED_RELEASE.txt`) ?? '') === expectedManualGrant.source_release_raw_sha256, 'exact founder return mismatch');
// Deterministic inspection never activates authority and remains valid after expiry.
try { await validateCompletionSource(root); validateWorkflowSource(actualFiles.get('.github/workflows/ctrl003-r1.yml').toString()); } catch(error) { failures.push(error.message); }
for (const [path, record] of Object.entries(expectedForwardRecords)) {
  pass(actualFiles.get(path)?.toString('utf8') === JSON.stringify(record), `current forward authority/status differs: ${path}`);
}
const expectedForwardMarkdown = {"AGENTS.md":"804ed53cafe952cdee86cd3fb975c9c106357bc71f8d5d79f4c3eae65ac5d16c","README.md":"d523bd9fc1317c8b9bf8852a03e42e5091f747ff97a88b3fc65eb2d213b2f4e7","docs/ACTIVE_DOCS_INDEX.md":"58093632ac4f9f9536065264f0c58eba40b3f33085322f402febf66f1fb7c314"};
for (const path of ['AGENTS.md', 'README.md', 'docs/ACTIVE_DOCS_INDEX.md']) {
  pass(sha256(actualFiles.get(path) ?? '') === expectedForwardMarkdown[path], `current routing exact bytes mismatch: ${path}`);
  const current = actualFiles.get(path)?.toString('utf8') ?? '';
  pass(current.includes(expectedManualGrant.authorization_id) && current.includes('Prompt Launcher is retired') && current.includes(expectedManualGrant.expires_at), `current routing mismatch: ${path}`);
}
const text = (path) => files.get(path)?.toString('utf8') ?? '';
const parseJson = (path) => {
  try {
    return JSON.parse(text(path));
  } catch (error) {
    failures.push(`invalid JSON in ${path}: ${error.message}`);
    return {};
  }
};

pass(Number.parseInt(process.versions.node.split('.')[0], 10) === 24,
  `Node 24 is required; observed ${process.versions.node}`);
pass(mutableManifest.length === 33 && new Set(mutableManifest).size === 33,
  'CTRL-003 mutable manifest must contain exactly 33 unique authorized paths');
for (const [path, expected] of Object.entries(frozenParentFiles)) {
  pass(sha256(files.get(path) ?? '') === expected, `frozen parent path changed: ${path}`);
}
pass(sha256(files.get('.github/workflows/ctrl001.yml') ?? '')
  === 'dc99786f0d157e75efa5ed674f39089281fa62e6b0b6ea8806e326f7f6aad46e',
  'frozen CTRL-001 workflow hash changed');
pass(sha256(files.get('.github/workflows/ctrl002.yml') ?? '')
  === '5c5fdf40758b7f7efe4c9b9a88638073a57b799eea9b00141a0a984b063a7657'
  && sha256(files.get('ci/drafts/ctrl002.github-actions.yml') ?? '')
  === '5c5fdf40758b7f7efe4c9b9a88638073a57b799eea9b00141a0a984b063a7657',
  'frozen CTRL-002 active/inactive workflow hashes changed');

const ctrl002 = parseJson('docs/tasks/CTRL-002.json');
const ctrl003 = parseJson('docs/tasks/CTRL-003.json');
const ctrl002Evidence = parseJson('docs/evidence/CTRL-002-PASS.json');
const program = parseJson('docs/programs/PROGRAM-A.json');
const gate = parseJson('docs/programs/GATE-001.json');
const currentState = parseJson('docs/current-state/CS-20260901-001.json');
const authorizationRegister = parseJson('docs/governance/AUTHORIZATION_REGISTER.json');
const evidenceRegister = parseJson('docs/governance/EVIDENCE_REGISTER.json');
const packageJson = parseJson('package.json');
const packageLock = parseJson('package-lock.json');

for (const [path, record] of [
  ['docs/tasks/CTRL-002.json', ctrl002],
  ['docs/tasks/CTRL-003.json', ctrl003],
  ['docs/evidence/CTRL-002-PASS.json', ctrl002Evidence],
  ['docs/programs/PROGRAM-A.json', program],
  ['docs/programs/GATE-001.json', gate],
  ['docs/current-state/CS-20260901-001.json', currentState],
  ['docs/governance/AUTHORIZATION_REGISTER.json', authorizationRegister],
  ['docs/governance/EVIDENCE_REGISTER.json', evidenceRegister]
]) {
  for (const field of [
    'record_id', 'record_type', 'version', 'status', 'owner', 'created_at',
    'updated_at', 'supersedes', 'superseded_by'
  ]) pass(Object.hasOwn(record, field), `${path} lacks ${field}`);
}

pass(ctrl002.version === '1.0.12' && ctrl002.status === 'VERIFIED_PASS_FROZEN'
  && ctrl002.pass_claim === true
  && JSON.stringify(ctrl002.supersedes) === JSON.stringify(['CTRL-002@1.0.11'])
  && ctrl002.source_binding?.candidate_commit === governing.ctrl002Commit
  && ctrl002.source_binding?.candidate_tree === governing.ctrl002Tree
  && ctrl002.source_binding?.candidate_parent === governing.ctrl002Parent
  && ctrl002.source_binding?.candidate_source_bundle_sha256 === governing.ctrl002Bundle
  && ctrl002.verification?.workflow_state
    === `SUCCESS_RUN_${governing.ctrl002Run}_JOB_${governing.ctrl002Job}_ATTEMPT_1`
  && String(ctrl002.verification?.independent_verifier_state)
    .includes(String(governing.ctrl002VerifierComment))
  && String(ctrl002.verification?.independent_verifier_state)
    .includes(String(governing.ctrl002TerminalComment)),
  'CTRL-002 successor must bind the exact terminal verified PASS without relabeling history');

pass(ctrl002Evidence.record_id === 'CTRL-002-PASS-EVIDENCE'
  && ctrl002Evidence.version === '1.0.0'
  && ctrl002Evidence.status === 'VERIFIED_PASS'
  && ctrl002Evidence.source?.commit === governing.ctrl002Commit
  && ctrl002Evidence.source?.tree === governing.ctrl002Tree
  && ctrl002Evidence.source?.parent === governing.ctrl002Parent
  && ctrl002Evidence.source?.source_bundle_sha256 === governing.ctrl002Bundle
  && ctrl002Evidence.execution?.workflow_run_id === governing.ctrl002Run
  && ctrl002Evidence.execution?.workflow_job_id === governing.ctrl002Job
  && ctrl002Evidence.execution?.workflow_attempt === 1
  && ctrl002Evidence.execution?.artifact_count === 0
  && ctrl002Evidence.execution?.source_checkpoint_comment_id === governing.ctrl002SourceComment
  && ctrl002Evidence.execution?.successful_workflow_checkpoint_comment_id
    === governing.ctrl002SuccessComment
  && ctrl002Evidence.independent_verification?.verifier_comment_id
    === governing.ctrl002VerifierComment
  && ctrl002Evidence.independent_verification?.terminal_verified_pass_comment_id
    === governing.ctrl002TerminalComment
  && ctrl002Evidence.governing_source?.sha256 === governing.manualSha256,
  'CTRL-002 PASS artifact lacks an exact terminal source/run/verifier/manual binding');

pass(ctrl003.record_id === 'CTRL-003' && ctrl003.task_id === 'CTRL-003'
  && ctrl003.program_id === 'PROGRAM-A' && ctrl003.gate_id === 'GATE-001'
  && ctrl003.version === '1.0.8'
  && ctrl003.status === 'AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && ctrl003.pass_claim === false
  && ctrl003.gate_completion_claim === false
  && ctrl003.authorization?.authorization_id === governing.authorizationId
  && ctrl003.authorization?.authorization_version === governing.authorizationVersion
  && ctrl003.authorization?.command_id === governing.commandId
  && ctrl003.authorization?.activation_nonce === governing.activationNonce
  && ctrl003.authorization?.maximum_external_spend_usd === 0
  && ctrl003.authorization?.maximum_workflow_executions === 2
  && ctrl003.authorization?.maximum_job_minutes_per_execution === 12
  && ctrl003.authorization?.maximum_hosted_job_minutes === 24
  && ctrl003.authorization?.hosted_workflow_executions_used === 0
  && ctrl003.authorization?.hosted_workflow_executions_remaining === 2
  && ctrl003.authorization?.hosted_job_minutes_used === 0
  && ctrl003.authorization?.hosted_job_minutes_remaining === 24
  && ctrl003.authorization?.candidate_bound_audit_required_before_each_execution === true
  && ctrl003.authorization?.candidate_bound_audits_completed === 0
  && ctrl003.authorization?.candidate_bound_audits_remaining === 2
  && ctrl003.authorization?.fresh_execution_role_contexts_used === 1
  && ctrl003.authorization?.fresh_execution_role_contexts_remaining === 3
  && ctrl003.authorization?.execution_role_model_turns_used === 1
  && ctrl003.authorization?.execution_role_model_turns_remaining === 5
  && ctrl003.authorization?.executor_turns_used === 1
  && ctrl003.authorization?.executor_turns_remaining === 2
  && ctrl003.authorization?.final_verifier_count === 1
  && ctrl003.authorization?.final_verifier_model === 'GPT-5.6-sol'
  && ctrl003.authorization?.final_verifier_reasoning === 'Ultra'
  && ctrl003.authorization?.final_verifier_subagents === 0
  && ctrl003.source_binding?.pull_request_number === 3
  && ctrl003.source_binding?.pull_request_state === 'open draft unmerged'
  && ctrl003.source_binding?.head_repository === 'farazmunirgohar-vxa/Veroxa-2.2'
  && ctrl003.source_binding?.head_repository_id === 1353041974
  && ctrl003.source_binding?.substantive_commit
    === 'd80294100278f047e4b2674d8d778bb95c7635e1'
  && ctrl003.source_binding?.substantive_tree
    === 'bd907ae5af326fb331407241c2bbbc0684917774'
  && ctrl003.source_binding?.preactivation_source_bundle_sha256
    === 'c710539d85cb4874a4ec90815e210c3aaaae7d2115e560f6ca500e54106ffbf4'
  && ctrl003.source_binding?.authorization_016_starting_head === governing.startingHead
  && ctrl003.source_binding?.authorization_016_starting_tree === governing.startingTree
  && ctrl003.source_binding?.authorization_016_candidate_sole_parent === governing.startingHead
  && ctrl003.source_binding?.authorization_016_starting_parent === governing.startingParent
  && ctrl003.source_binding?.authorization_016_starting_source_bundle_sha256
    === governing.startingBundle
  && ctrl003.source_binding?.authorization_016_admission_comment_id
    === governing.admissionCommentId
  && ctrl003.source_binding?.authorization_016_post_admission_comment_count === 18
  && ctrl003.source_binding?.workflow_copies_byte_identical === true
  && ctrl003.verification?.workflow_state
    === 'AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && ctrl003.verification?.authorization_id === governing.authorizationId
  && ctrl003.verification?.historical_workflow_executions_under_superseded_authorization_010 === 6
  && ctrl003.verification?.workflow_executions_used === 0
  && ctrl003.verification?.workflow_executions_remaining === 2
  && ctrl003.verification?.hosted_job_minutes_used === 0
  && ctrl003.verification?.hosted_job_minutes_remaining === 24
  && ctrl003.verification?.candidate_bound_audit_required_before_each_execution === true
  && ctrl003.verification?.candidate_bound_audits_completed === 0
  && ctrl003.verification?.candidate_audit_state
    === 'REQUIRED_BEFORE_ANY_AUTH016_ACTIVATION_OR_RUN'
  && ctrl003.verification?.fresh_execution_role_contexts_used === 1
  && ctrl003.verification?.execution_role_model_turns_used === 1
  && ctrl003.verification?.executor_turns_used === 1
  && ctrl003.execution_history?.[0]?.workflow_run_id === 33729175132
  && ctrl003.execution_history?.[0]?.workflow_job_id === 100564965675
  && ctrl003.execution_history?.[0]?.artifact_count === 0
  && ctrl003.execution_history?.[0]?.failure_checkpoint_comment_id === 5522318309
  && ctrl003.execution_history?.[0]?.measurable_progress === true
  && ctrl003.execution_history?.[1]?.workflow_run_id === 33730012470
  && ctrl003.execution_history?.[1]?.workflow_job_id === 100567549563
  && ctrl003.execution_history?.[1]?.artifact_count === 0
  && ctrl003.execution_history?.[1]?.failure_checkpoint_comment_id === 5522426768
  && ctrl003.execution_history?.[1]?.failure_fingerprint?.sqlstate === '42601'
  && ctrl003.execution_history?.[1]?.prior_fingerprint_absent === true
  && ctrl003.execution_history?.[1]?.measurable_progress === true
  && ctrl003.execution_history?.[2]?.workflow_run_id === 33731229847
  && ctrl003.execution_history?.[2]?.workflow_job_id === 100571400518
  && ctrl003.execution_history?.[2]?.artifact_count === 0
  && ctrl003.execution_history?.[2]?.failure_checkpoint_comment_id === 5522584188
  && ctrl003.execution_history?.[2]?.failure_fingerprint?.sqlstate === '42702'
  && ctrl003.execution_history?.[2]?.prior_fingerprints_absent === true
  && ctrl003.execution_history?.[2]?.measurable_progress === true
  && ctrl003.execution_history?.[3]?.workflow_run_id === 33733447003
  && ctrl003.execution_history?.[3]?.workflow_job_id === 100578437456
  && ctrl003.execution_history?.[3]?.commit
    === '4120d85a4fc79b86a7b991ecc5ea5ee75e88368a'
  && ctrl003.execution_history?.[3]?.tree
    === 'a4d93fbff56527d364e538948458725f84d35e27'
  && ctrl003.execution_history?.[3]?.source_bundle_sha256
    === 'aca8607626e540e59dc7e1b9aa1e4bce0b34e2824e918df17929374918423cae'
  && ctrl003.execution_history?.[3]?.artifact_count === 0
  && ctrl003.execution_history?.[3]?.source_checkpoint_comment_id === 5522866251
  && ctrl003.execution_history?.[3]?.failure_checkpoint_comment_id === 5522882670
  && ctrl003.execution_history?.[3]?.failure_fingerprint?.sqlstate === '23505'
  && ctrl003.execution_history?.[3]?.prior_fingerprints_absent === true
  && ctrl003.execution_history?.[3]?.measurable_progress === true
  && ctrl003.execution_history?.[4]?.workflow_run_id === 33735298452
  && ctrl003.execution_history?.[4]?.workflow_job_id === 100584319558
  && ctrl003.execution_history?.[4]?.commit
    === '18d67223059b88204bd7e7be59b973175f200ca2'
  && ctrl003.execution_history?.[4]?.tree
    === '1c2808aa5b8671b1b3d4567d395a9cc0cfeec56c'
  && ctrl003.execution_history?.[4]?.source_bundle_sha256
    === 'd486a1d0fc4d46d9db982ae7837b9db157eeccc2189f3662ebd142e46f031a23'
  && ctrl003.execution_history?.[4]?.artifact_count === 0
  && ctrl003.execution_history?.[4]?.source_checkpoint_comment_id === 5523115658
  && ctrl003.execution_history?.[4]?.failure_checkpoint_comment_id === 5523226376
  && ctrl003.execution_history?.[4]?.failure_fingerprint?.sqlstate === null
  && ctrl003.execution_history?.[4]?.prior_fingerprints_absent === true
  && ctrl003.execution_history?.[4]?.measurable_progress === true
  && ctrl003.execution_history?.[5]?.commit
    === 'ec7ae4fdd960d7939c92c1f195b04802f2b103de'
  && ctrl003.execution_history?.[5]?.tree
    === 'bef27fc5bfd54482346b96b353d3114e3838652b'
  && ctrl003.execution_history?.[5]?.parent
    === '18d67223059b88204bd7e7be59b973175f200ca2'
  && ctrl003.execution_history?.[5]?.source_bundle_sha256
    === 'b88997c33bde8e3af022ffe59dfde3214ff48d87c999b6072d71b67e76d38970'
  && ctrl003.execution_history?.[5]?.workflow_run_id === 33739818093
  && ctrl003.execution_history?.[5]?.workflow_job_id === 100598845832
  && ctrl003.execution_history?.[5]?.artifact_count === 0
  && ctrl003.execution_history?.[5]?.source_checkpoint_comment_id === 5523712379
  && ctrl003.execution_history?.[5]?.failure_checkpoint_comment_id === 5523743861
  && ctrl003.execution_history?.[5]?.failure_fingerprint?.actual_relkind === 'i'
  && JSON.stringify(ctrl003.execution_history?.[5]?.failure_fingerprint
    ?.actual_build_control_relkinds) === JSON.stringify(['S', 'i', 'r', 'v'])
  && ctrl003.execution_history?.[5]?.prior_fingerprints_absent === true
  && ctrl003.execution_history?.[5]?.measurable_progress === true
  && ctrl003.execution_history?.[5]?.complete_log_characters === 75750
  && ctrl003.execution_history?.[5]?.complete_log_lines === 964,
  'CTRL-003 task identity, no-PASS posture, or authorization budget is inconsistent');
pass(ctrl003.provenance_recovery?.authorization_011?.status
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT'
  && ctrl003.provenance_recovery?.authorization_011?.authority_capacity === 0
  && ctrl003.provenance_recovery?.authorization_011?.execution_role_capacity === 0
  && ctrl003.provenance_recovery?.authorization_011?.technical_evidence_preserved === true
  && ctrl003.provenance_recovery?.authorization_011?.source_run_checkpoint_comment_id
    === 5528905267
  && ctrl003.provenance_recovery?.authorization_011?.success_freeze_comment_id === 5528926271
  && ctrl003.provenance_recovery?.authorization_011?.self_described_verifier_pass_comment_id
    === 5529123012
  && ctrl003.provenance_recovery?.authorization_011?.terminal_closeout_pass_comment_id
    === 5529140092
  && ctrl003.provenance_recovery?.authorization_011?.audit_verification_and_pass_claims_current
    === false
  && ctrl003.provenance_recovery?.authorization_012?.status
    === 'NON_OPERATIVE_COMPARISON_DRAFT'
  && ctrl003.provenance_recovery?.authorization_013?.status
    === 'NON_OPERATIVE_COMPARISON_DRAFT'
  && ctrl003.provenance_recovery?.authorization_014?.status === 'RELEASED_BUT_UNRETURNED'
  && ctrl003.provenance_recovery?.authorization_015?.status === 'TERMINAL_READ_ONLY_HOLD'
  && ctrl003.provenance_recovery?.authorization_015?.mutations === 0
  && ctrl003.provenance_recovery?.authorization_015?.execution_role_capacity_consumed === 0
  && ctrl003.provenance_recovery?.authorization_016?.status
    === 'SOLE_CURRENT_EXECUTION_AUTHORITY'
  && ctrl003.provenance_recovery?.authorization_016?.admission_comment_id
    === governing.admissionCommentId
  && ctrl003.provenance_recovery?.authorization_016?.canonical_inner_prompt_sha256
    === governing.innerPromptSha256
  && ctrl003.provenance_recovery?.authorization_016?.canonical_inner_prompt_utf8_bytes
    === governing.innerPromptUtf8Bytes
  && ctrl003.provenance_recovery?.authorization_016?.activation_nonce
    === governing.activationNonce
  && ctrl003.provenance_recovery?.founder_chat_handoff?.one_action_prompt_per_new_chat
    === true
  && ctrl003.provenance_recovery?.founder_chat_handoff?.mandatory_terminal_next_prompt
    === true
  && ctrl003.provenance_recovery?.founder_chat_handoff?.successor_executes_in_closing_chat
    === false
  && ctrl003.provenance_recovery?.founder_chat_handoff?.second_controller === false
  && ctrl003.provenance_recovery?.founder_chat_handoff?.second_tracker === false
  && ctrl003.provenance_recovery?.founder_chat_handoff?.additional_next_task_pointer === false
  && ctrl003.provenance_recovery?.founder_chat_handoff?.persistent_process === false
  && ctrl003.provenance_recovery?.founder_chat_handoff?.peer_network === false,
  'CTRL-003 provenance dispositions or founder next-chat handoff are incomplete');
const taskDispatch = ctrl003.staff_receipts?.executor_dispatch;
pass(taskDispatch?.protocol_version === 'STAFF-DISPATCH/v1'
  && taskDispatch?.packet_id === governing.staffPacketId
  && taskDispatch?.dispatch_nonce === governing.staffDispatchNonce
  && taskDispatch?.parent_command_id === governing.commandId
  && taskDispatch?.authorization_id === governing.authorizationId
  && taskDispatch?.control_epoch === 1
  && taskDispatch?.controller === '/root'
  && taskDispatch?.role_path === governing.staffRolePath
  && taskDispatch?.platform_agent_id === 'NOT EXPOSED'
  && taskDispatch?.role === 'EXECUTOR'
  && taskDispatch?.requested_model === 'GPT-5.6-sol'
  && taskDispatch?.requested_reasoning === 'Ultra'
  && taskDispatch?.input_manifest_sha256 === governing.staffInputManifestSha256
  && taskDispatch?.dedupe_key === governing.staffDedupeKey
  && taskDispatch?.may_delegate === false
  && taskDispatch?.no_subagents_observed === true
  && taskDispatch?.candidate_audit_eligible === false
  && taskDispatch?.final_verifier_eligible === false
  && taskDispatch?.task_pass_claim_permitted === false
  && JSON.stringify(ctrl003.staff_receipts?.later_staff_result_required_fields)
    === JSON.stringify(requiredStaffResultFields)
  && ctrl003.staff_receipts?.future_result_state === 'NOT_YET_RETURNED_DO_NOT_INVENT',
  'CTRL-003 lacks the exact executor dispatch receipt or future STAFF-RESULT manifest');
pass(ctrl003.predecessor?.commit === governing.ctrl002Commit
  && ctrl003.predecessor?.tree === governing.ctrl002Tree
  && ctrl003.predecessor?.parent === governing.ctrl002Parent
  && ctrl003.predecessor?.source_bundle_sha256 === governing.ctrl002Bundle
  && ctrl003.predecessor?.workflow_run_id === governing.ctrl002Run
  && ctrl003.predecessor?.workflow_job_id === governing.ctrl002Job
  && ctrl003.predecessor?.verifier_comment_id === governing.ctrl002VerifierComment
  && ctrl003.predecessor?.terminal_comment_id === governing.ctrl002TerminalComment,
  'CTRL-003 predecessor binding differs from terminal CTRL-002 evidence');
pass(ctrl003.immutable_compilation_identity?.wave_id === 'WAVE-G1-001'
  && ctrl003.immutable_compilation_identity?.control_epoch === 1
  && ctrl003.immutable_compilation_identity?.must_not_increment_reopen_reactivate_or_modify === true
  && ctrl003.immutable_compilation_identity?.real_wave_concurrency_budget_raised === false
  && ctrl003.immutable_compilation_identity?.runtime_generation_is_separate_and_monotonic === true,
  'CTRL-003 must preserve the frozen wave/epoch and separate runtime generation');
pass(ctrl003.coordinator_contract?.database_time_is_authoritative === true
  && ctrl003.coordinator_contract?.expiry_rule === 'database_now >= expires_at'
  && ctrl003.coordinator_contract?.default_concurrency === 1
  && ctrl003.coordinator_contract?.parallel_proof_wave === 'isolated synthetic only'
  && ctrl003.coordinator_contract?.pause?.revocation_reversible === false
  && String(ctrl003.coordinator_contract?.crash_orphan_scope).includes('CTRL-006'),
  'CTRL-003 coordinator contract lacks database-time, concurrency, pause, or scope controls');
pass(ctrl003.proof_matrix?.length >= 17 && ctrl003.acceptance_criteria?.length >= 9,
  'CTRL-003 proof matrix or acceptance criteria is incomplete');
pass(JSON.stringify(ctrl003.mutable_surfaces) === JSON.stringify(mutableManifest),
  'CTRL-003 task mutable-surfaces list must equal the exact frozen manifest');
pass(ctrl003.explicit_exclusions?.some((value) => String(value).includes('CTRL-004'))
  && ctrl003.explicit_exclusions?.some((value) => String(value).includes('persistent coordinator'))
  && ctrl003.explicit_exclusions?.some((value) => String(value).includes('Product OS')),
  'CTRL-003 exclusions must retain successor, persistent-runtime, and Product OS boundaries');

pass(program.version === '1.0.18'
  && program.status
    === 'ACTIVE_FINITE_GATE1_FROZEN_WAVE_CTRL001_CTRL002_PASS_CTRL003_AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && program.pass_claim === false
  && program.deterministic_order?.authoritative_primary_next === 'CTRL-003'
  && program.active_wave?.wave_id === 'WAVE-G1-001'
  && program.active_wave?.control_epoch === 1
  && program.active_wave?.branch === 'build/gate1-ctrl-002'
  && program.active_wave?.stacked_base === 'build/gate1-ctrl-001'
  && program.active_wave?.stacked_pull_request === 2
  && program.active_wave?.concurrency_budget === 1
  && program.active_source_packet?.task_id === 'CTRL-003'
  && program.active_source_packet?.branch === 'build/gate1-ctrl-003'
  && program.active_source_packet?.stacked_base === 'build/gate1-ctrl-002'
  && program.active_source_packet?.stacked_pull_request === 3
  && program.active_source_packet?.pull_request_state
    === 'open draft unmerged same-repository head'
  && program.active_source_packet?.workflow_state
    === 'AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && program.active_source_packet?.authorization_016_starting_head === governing.startingHead
  && program.active_source_packet?.authorization_016_starting_tree === governing.startingTree
  && program.active_source_packet?.authorization_016_candidate_sole_parent
    === governing.startingHead
  && program.active_source_packet?.authorization_016_starting_source_bundle_sha256
    === governing.startingBundle
  && program.active_source_packet?.separate_from_frozen_wave_identity === true
  && program.authority?.authorization_id === governing.authorizationId
  && program.authority?.command_id === governing.commandId
  && program.authority?.activation_nonce === governing.activationNonce
  && program.authority?.maximum_workflow_executions === 2
  && program.authority?.workflow_executions_used === 0
  && program.authority?.workflow_executions_remaining === 2
  && program.authority?.maximum_job_minutes_per_run === 12
  && program.authority?.maximum_hosted_job_minutes === 24
  && program.authority?.hosted_job_minutes_used === 0
  && program.authority?.hosted_job_minutes_remaining === 24
  && program.authority?.candidate_bound_audit_required_before_each_execution === true
  && program.authority?.candidate_bound_audits_completed === 0
  && program.authority?.candidate_bound_audits_remaining === 2
  && program.authority?.fresh_execution_role_contexts_used === 1
  && program.authority?.fresh_execution_role_contexts_remaining === 3
  && program.authority?.execution_role_model_turns_used === 1
  && program.authority?.execution_role_model_turns_remaining === 5
  && program.authority?.executor_turns_used === 1
  && program.authority?.executor_turns_remaining === 2
  && program.prior_authorization_010_closeout?.workflow_executions_used === 6
  && program.prior_authorization_010_closeout?.workflow_executions_remaining === 0
  && program.ctrl003_run_1_failure?.workflow_run_id === 33729175132
  && program.ctrl003_run_1_failure?.measurable_progress === true
  && program.ctrl003_run_2_failure?.workflow_run_id === 33730012470
  && program.ctrl003_run_2_failure?.workflow_job_id === 100567549563
  && program.ctrl003_run_2_failure?.failure_checkpoint_comment_id === 5522426768
  && program.ctrl003_run_2_failure?.measurable_progress === true
  && program.ctrl003_run_3_failure?.workflow_run_id === 33731229847
  && program.ctrl003_run_3_failure?.workflow_job_id === 100571400518
  && program.ctrl003_run_3_failure?.failure_checkpoint_comment_id === 5522584188
  && program.ctrl003_run_3_failure?.measurable_progress === true
  && program.ctrl003_run_4_failure?.workflow_run_id === 33733447003
  && program.ctrl003_run_4_failure?.workflow_job_id === 100578437456
  && program.ctrl003_run_4_failure?.source_checkpoint_comment_id === 5522866251
  && program.ctrl003_run_4_failure?.failure_checkpoint_comment_id === 5522882670
  && program.ctrl003_run_4_failure?.artifact_count === 0
  && program.ctrl003_run_4_failure?.prior_failure_fingerprints_absent === true
  && program.ctrl003_run_4_failure?.measurable_progress === true
  && program.ctrl003_run_5_failure?.workflow_run_id === 33735298452
  && program.ctrl003_run_5_failure?.workflow_job_id === 100584319558
  && program.ctrl003_run_5_failure?.source_checkpoint_comment_id === 5523115658
  && program.ctrl003_run_5_failure?.failure_checkpoint_comment_id === 5523226376
  && program.ctrl003_run_5_failure?.artifact_count === 0
  && program.ctrl003_run_5_failure?.prior_failure_fingerprints_absent === true
  && program.ctrl003_run_5_failure?.measurable_progress === true
  && program.ctrl003_run_6_failure?.commit
    === 'ec7ae4fdd960d7939c92c1f195b04802f2b103de'
  && program.ctrl003_run_6_failure?.tree
    === 'bef27fc5bfd54482346b96b353d3114e3838652b'
  && program.ctrl003_run_6_failure?.source_bundle_sha256
    === 'b88997c33bde8e3af022ffe59dfde3214ff48d87c999b6072d71b67e76d38970'
  && program.ctrl003_run_6_failure?.workflow_run_id === 33739818093
  && program.ctrl003_run_6_failure?.workflow_job_id === 100598845832
  && program.ctrl003_run_6_failure?.artifact_count === 0
  && program.ctrl003_run_6_failure?.actual_acl_inapplicable_relkind === 'i'
  && program.ctrl003_run_6_failure?.source_checkpoint_comment_id === 5523712379
  && program.ctrl003_run_6_failure?.failure_checkpoint_comment_id === 5523743861
  && program.ctrl003_run_6_failure?.measurable_progress === true,
  'PROGRAM-A must preserve frozen wave identity and route primary-next to bounded CTRL-003');
pass(program.provenance_recovery?.authorization_011?.status
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT'
  && program.provenance_recovery?.authorization_011?.authority_capacity === 0
  && program.provenance_recovery?.authorization_011?.technical_evidence_preserved === true
  && program.provenance_recovery?.authorization_011?.source_run_checkpoint_comment_id
    === 5528905267
  && program.provenance_recovery?.authorization_011?.success_freeze_comment_id === 5528926271
  && program.provenance_recovery?.authorization_011?.self_described_verifier_pass_comment_id
    === 5529123012
  && program.provenance_recovery?.authorization_011?.terminal_closeout_pass_comment_id
    === 5529140092
  && program.provenance_recovery?.authorization_011?.audit_verification_and_pass_claims_current
    === false
  && program.provenance_recovery?.authorization_012?.status
    === 'NON_OPERATIVE_COMPARISON_DRAFT'
  && program.provenance_recovery?.authorization_013?.status
    === 'NON_OPERATIVE_COMPARISON_DRAFT'
  && program.provenance_recovery?.authorization_014?.status === 'RELEASED_BUT_UNRETURNED'
  && program.provenance_recovery?.authorization_015?.status === 'TERMINAL_READ_ONLY_HOLD'
  && program.provenance_recovery?.authorization_015?.mutations === 0
  && program.provenance_recovery?.authorization_015?.execution_role_capacity_consumed === 0
  && program.provenance_recovery?.authorization_016?.status
    === 'SOLE_CURRENT_EXECUTION_AUTHORITY'
  && program.provenance_recovery?.authorization_016?.admission_comment_id
    === governing.admissionCommentId
  && program.provenance_recovery?.authorization_016?.executor_dispatch_packet
    === governing.staffPacketId
  && program.provenance_recovery?.founder_chat_handoff?.one_action_prompt_per_new_chat
    === true
  && program.provenance_recovery?.founder_chat_handoff?.mandatory_terminal_next_prompt
    === true
  && program.provenance_recovery?.founder_chat_handoff?.second_controller === false
  && program.provenance_recovery?.founder_chat_handoff?.second_tracker === false
  && program.provenance_recovery?.founder_chat_handoff?.additional_next_task_pointer === false
  && program.provenance_recovery?.founder_chat_handoff?.persistent_process === false
  && program.provenance_recovery?.founder_chat_handoff?.peer_network === false,
  'PROGRAM-A lacks exact provenance recovery or founder handoff controls');
const finiteTasks = Array.from({ length: 8 }, (_, index) =>
  `CTRL-${String(index + 1).padStart(3, '0')}`);
pass(JSON.stringify(program.active_wave?.task_ids) === JSON.stringify(finiteTasks)
  && JSON.stringify((program.dependency_dag ?? []).map((edge) => edge.task_id))
    === JSON.stringify(finiteTasks)
  && (program.dependency_dag ?? []).every((edge, index) =>
    JSON.stringify(edge.depends_on) === JSON.stringify(index === 0 ? [] : [finiteTasks[index - 1]]))
  && (program.gate_exit_coverage ?? []).length === 8,
  'frozen Gate 1 graph or exit coverage changed');

pass(gate.version === '1.0.24'
  && gate.status
    === 'ACTIVE_CTRL001_CTRL002_PASS_CTRL003_AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && gate.pass_claim === false && gate.completion_claim === false
  && gate.active_task === 'CTRL-003' && gate.next_task_pointer === 'CTRL-003'
  && gate.tasks?.find((task) => task.task_id === 'CTRL-001')?.status === 'PASSED'
  && gate.tasks?.find((task) => task.task_id === 'CTRL-002')?.status === 'PASSED'
  && gate.tasks?.find((task) => task.task_id === 'CTRL-003')?.status
    === 'AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && gate.physical_architecture?.stacked_pull_request === 3
  && gate.budget?.active_ctrl003_workflows === 1
  && gate.authority?.authorization_id === governing.authorizationId
  && gate.authority?.command_id === governing.commandId
  && gate.authority?.activation_nonce === governing.activationNonce
  && gate.budget?.maximum_ctrl003_workflow_executions_this_authorization === 2
  && gate.budget?.ctrl003_workflow_executions_used_this_authorization === 0
  && gate.budget?.ctrl003_workflow_executions_remaining_this_authorization === 2
  && gate.budget?.maximum_ctrl003_hosted_job_minutes === 24
  && gate.budget?.ctrl003_hosted_job_minutes_used_this_authorization === 0
  && gate.budget?.ctrl003_hosted_job_minutes_remaining_this_authorization === 24
  && gate.budget?.candidate_bound_audit_required_before_each_execution === true
  && gate.budget?.candidate_bound_audits_completed_this_authorization === 0
  && gate.budget?.candidate_bound_audits_remaining_this_authorization === 2
  && gate.budget?.candidate_auditors_used_this_authorization === 0
  && gate.budget?.candidate_auditors_remaining_this_authorization === 2
  && gate.budget?.final_verifiers_used_this_authorization === 0
  && gate.budget?.final_verifiers_remaining_this_authorization === 1
  && gate.budget?.fresh_execution_role_contexts_used_this_authorization === 1
  && gate.budget?.fresh_execution_role_contexts_remaining_this_authorization === 3
  && gate.budget?.execution_role_model_turns_used_this_authorization === 1
  && gate.budget?.execution_role_model_turns_remaining_this_authorization === 5
  && gate.budget?.executor_turns_used_this_authorization === 1
  && gate.budget?.executor_turns_remaining_this_authorization === 2
  && gate.prior_authorization_010_closeout?.workflow_executions_used === 6
  && gate.prior_authorization_010_closeout?.workflow_executions_remaining === 0
  && gate.physical_architecture?.authorization_016_starting_head === governing.startingHead
  && gate.physical_architecture?.authorization_016_starting_tree === governing.startingTree
  && gate.physical_architecture?.authorization_016_candidate_sole_parent === governing.startingHead
  && gate.physical_architecture?.authorization_016_starting_source_bundle_sha256
    === governing.startingBundle
  && gate.budget?.real_wave_concurrency_budget === 1
  && gate.budget?.real_wave_concurrency_budget_raised === false
  && gate.ctrl003_run_1_failure?.workflow_job_id === 100564965675
  && gate.ctrl003_run_1_failure?.artifact_count === 0
  && gate.ctrl003_run_2_failure?.workflow_job_id === 100567549563
  && gate.ctrl003_run_2_failure?.artifact_count === 0
  && gate.ctrl003_run_3_failure?.workflow_job_id === 100571400518
  && gate.ctrl003_run_3_failure?.artifact_count === 0
  && gate.ctrl003_run_4_failure?.workflow_run_id === 33733447003
  && gate.ctrl003_run_4_failure?.workflow_job_id === 100578437456
  && gate.ctrl003_run_4_failure?.artifact_count === 0
  && gate.ctrl003_run_4_failure?.prior_failure_fingerprints_absent === true
  && gate.ctrl003_run_4_failure?.measurable_progress === true
  && gate.ctrl003_run_5_failure?.workflow_run_id === 33735298452
  && gate.ctrl003_run_5_failure?.workflow_job_id === 100584319558
  && gate.ctrl003_run_5_failure?.artifact_count === 0
  && gate.ctrl003_run_5_failure?.source_checkpoint_comment_id === 5523115658
  && gate.ctrl003_run_5_failure?.failure_checkpoint_comment_id === 5523226376
  && gate.ctrl003_run_5_failure?.prior_failure_fingerprints_absent === true
  && gate.ctrl003_run_5_failure?.measurable_progress === true
  && gate.ctrl003_run_6_failure?.commit
    === 'ec7ae4fdd960d7939c92c1f195b04802f2b103de'
  && gate.ctrl003_run_6_failure?.tree
    === 'bef27fc5bfd54482346b96b353d3114e3838652b'
  && gate.ctrl003_run_6_failure?.source_bundle_sha256
    === 'b88997c33bde8e3af022ffe59dfde3214ff48d87c999b6072d71b67e76d38970'
  && gate.ctrl003_run_6_failure?.workflow_run_id === 33739818093
  && gate.ctrl003_run_6_failure?.workflow_job_id === 100598845832
  && gate.ctrl003_run_6_failure?.artifact_count === 0
  && gate.ctrl003_run_6_failure?.actual_acl_inapplicable_relkind === 'i'
  && gate.ctrl003_run_6_failure?.source_checkpoint_comment_id === 5523712379
  && gate.ctrl003_run_6_failure?.failure_checkpoint_comment_id === 5523743861
  && gate.ctrl003_run_6_failure?.measurable_progress === true,
  'GATE-001 must route CTRL-003 without claiming completion or changing the real wave budget');
pass(gate.provenance_recovery?.portable_release_id === governing.portableReleaseId
  && gate.provenance_recovery?.admission_comment_id === governing.admissionCommentId
  && gate.provenance_recovery?.canonical_inner_prompt_utf8_bytes
    === governing.innerPromptUtf8Bytes
  && gate.provenance_recovery?.canonical_inner_prompt_sha256
    === governing.innerPromptSha256
  && gate.provenance_recovery?.method_commit_oid === governing.methodCommit
  && gate.provenance_recovery?.method_bindings_sha256 === governing.methodBindingsSha256
  && gate.provenance_recovery?.staff_dispatch_packet_id === governing.staffPacketId
  && gate.provenance_recovery?.staff_dispatch_nonce === governing.staffDispatchNonce
  && gate.provenance_recovery?.staff_dispatch_input_manifest_sha256
    === governing.staffInputManifestSha256
  && gate.provenance_recovery?.staff_dispatch_dedupe_key === governing.staffDedupeKey
  && gate.provenance_recovery?.staff_role_path === governing.staffRolePath
  && gate.provenance_recovery?.no_staff_result_invented === true
  && gate.provenance_recovery?.prior_authorization_dispositions
    ?.['VXA-AUTH-G1A-2026-09-03-011']
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && gate.provenance_recovery?.prior_authorization_dispositions
    ?.['VXA-AUTH-G1A-2026-09-03-015']
    === 'TERMINAL_READ_ONLY_HOLD_ZERO_MUTATIONS_ZERO_EXECUTION_ROLE_CAPACITY'
  && gate.provenance_recovery?.authorization_011_quarantined_comments
    ?.source_run_checkpoint_comment_id === 5528905267
  && gate.provenance_recovery?.authorization_011_quarantined_comments
    ?.success_freeze_comment_id === 5528926271
  && gate.provenance_recovery?.authorization_011_quarantined_comments
    ?.self_described_verifier_pass_comment_id === 5529123012
  && gate.provenance_recovery?.authorization_011_quarantined_comments
    ?.terminal_closeout_pass_comment_id === 5529140092
  && gate.provenance_recovery?.authorization_011_quarantined_comments
    ?.audit_verification_and_pass_claims_current === false
  && gate.provenance_recovery
    ?.handoff_creates_second_controller_tracker_pointer_persistent_process_or_peer_network === false,
  'GATE-001 lacks exact portable, admission, staff, provenance, or handoff receipts');

const closed009 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-009' && entry.version === '1.0.3');
const closed010 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-010' && entry.version === '1.0.7');
const active011 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-011' && entry.version === '1.0.0');
const quarantined011 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-011' && entry.version === '1.0.1');
const draft012 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-012');
const draft013 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-013');
const unreturned014 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-014');
const held015 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === 'VXA-AUTH-G1A-2026-09-03-015');
const active016 = authorizationRegister.authorizations?.find((entry) =>
  entry.authorization_id === governing.authorizationId && entry.version === '1.0.0');
pass(authorizationRegister.version === '1.0.22'
  && closed009?.status === 'CLOSED_AT_VERIFIED_CTRL002_PASS'
  && closed009?.closed_at
  && closed009?.terminal_condition === 'VERIFIED_CTRL002_PASS_COMMENT_5520931677'
  && closed009?.terminal_evidence?.commit === governing.ctrl002Commit
  && closed009?.terminal_evidence?.workflow_run_id === governing.ctrl002Run
  && closed009?.terminal_evidence?.independent_verifier_comment_id === governing.ctrl002VerifierComment
  && closed009?.budget?.workflow_executions_used === 3
  && closed009?.budget?.workflow_executions_unused_expired === 3
  && closed010?.status === 'CLOSED_WORKFLOW_BUDGET_EXHAUSTED_RUN6_FAILURE_NO_PASS'
  && closed010?.budget?.workflow_executions_used === 6
  && closed010?.budget?.workflow_executions_remaining === 0
  && closed010?.systems?.[0]?.terminal_candidate_commit
    === 'ec7ae4fdd960d7939c92c1f195b04802f2b103de'
  && closed010?.systems?.[0]?.terminal_candidate_tree
    === 'bef27fc5bfd54482346b96b353d3114e3838652b'
  && closed010?.systems?.[0]?.terminal_candidate_source_bundle_sha256
    === 'b88997c33bde8e3af022ffe59dfde3214ff48d87c999b6072d71b67e76d38970'
  && closed010?.systems?.[0]?.workflow_run_id === 33739818093
  && closed010?.systems?.[0]?.workflow_job_id === 100598845832
  && closed010?.systems?.[0]?.artifact_count === 0
  && closed010?.failure_control?.actual_acl_inapplicable_relkind === 'i'
  && closed010?.failure_control?.source_checkpoint_comment_id === 5523712379
  && closed010?.failure_control?.failure_checkpoint_comment_id === 5523743861
  && closed010?.failure_control?.measurable_progress === true
  && active011?.authorization_version === '1.0.0'
  && active011?.status === 'ACTIVE_REPAIR6_LOCAL_CLEAR_CANDIDATE_AUDIT_REQUIRED_RUN1'
  && active011?.command_id === 'CMD-G1A-CTRL003-2026-09-03-011'
  && active011?.systems?.[0]?.authorized_pull_request === 3
  && active011?.budget?.maximum_workflow_executions === 3
  && active011?.budget?.workflow_executions_used === 0
  && active011?.budget?.workflow_executions_remaining === 3
  && active011?.budget?.maximum_job_minutes_per_execution === 12
  && active011?.budget?.maximum_hosted_job_minutes === 36
  && active011?.budget?.maximum_paid_spend === 0
  && active011?.candidate_audit?.required_before_each_hosted_execution === true
  && active011?.candidate_audit?.completed_for_current_candidate === 0
  && active011?.final_verifier?.model === 'GPT-5.6-sol'
  && active011?.final_verifier?.reasoning === 'Ultra'
  && active011?.final_verifier?.subagents_permitted === 0
  && quarantined011?.status
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && quarantined011?.current_authority === false
  && quarantined011?.pass_authority === false
  && quarantined011?.capacity_used_or_transferable === 0
  && quarantined011?.preserved_observations?.head === governing.startingHead
  && quarantined011?.preserved_observations?.tree === governing.startingTree
  && quarantined011?.preserved_observations?.parent === governing.startingParent
  && quarantined011?.preserved_observations?.source_bundle_sha256 === governing.startingBundle
  && quarantined011?.preserved_observations?.workflow_run_id === governing.quarantinedRun
  && quarantined011?.preserved_observations?.workflow_job_id === governing.quarantinedJob
  && quarantined011?.preserved_observations?.complete_log_characters === 57749
  && quarantined011?.preserved_observations?.complete_log_lines === 706
  && quarantined011?.preserved_observations?.source_run_checkpoint_comment?.id === 5528905267
  && quarantined011?.preserved_observations?.success_freeze_comment?.id === 5528926271
  && quarantined011?.preserved_observations?.self_described_verifier_pass_comment?.id
    === 5529123012
  && quarantined011?.preserved_observations?.terminal_closeout_pass_comment?.id
    === 5529140092
  && quarantined011?.preserved_observations?.audit_verification_and_pass_claims_current
    === false
  && draft012?.status === 'NON_OPERATIVE_COMPARISON_DRAFT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && draft013?.status === 'NON_OPERATIVE_COMPARISON_DRAFT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && unreturned014?.status === 'RELEASED_BUT_UNRETURNED_ZERO_AUTHORITY_ZERO_CAPACITY'
  && held015?.status === 'TERMINAL_READ_ONLY_HOLD_ZERO_MUTATIONS_ZERO_EXECUTION_ROLE_CAPACITY'
  && held015?.mutations === 0
  && held015?.execution_role_contexts_consumed === 0
  && active016?.authorization_version === governing.authorizationVersion
  && active016?.command_id === governing.commandId
  && active016?.activation_nonce === governing.activationNonce
  && active016?.status === 'ACTIVE_DETACHED_INITIAL_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && active016?.current_authority === true,
  'Authorization Register must preserve prior history, quarantine -011 through -015, and bind active -016');
const portableReceipt = active016?.portable_release_receipt;
const founderReceipt = active016?.founder_command_receipt;
const admissionReceipt = active016?.admission_receipt;
const authDispatch = active016?.executor_dispatch_receipt;
pass(portableReceipt?.release_packet_id === governing.portableReleaseId
  && portableReceipt?.release_version === 1
  && portableReceipt?.inner_prompt_utf8_bytes === governing.innerPromptUtf8Bytes
  && portableReceipt?.inner_prompt_sha256 === governing.innerPromptSha256
  && portableReceipt?.steward_attestation_sha256 === governing.stewardAttestationSha256
  && portableReceipt?.method_bindings_sha256 === governing.methodBindingsSha256
  && JSON.stringify(portableReceipt?.method_bindings)
    === JSON.stringify(synchronizedMethodBindings)
  && portableReceipt?.steward_attestation?.decision === 'RELEASE_FINAL'
  && portableReceipt?.steward_attestation?.role_receipt
    === '/root/terminal_prompt_steward_018'
  && portableReceipt?.steward_attestation?.steward_turn === 2
  && portableReceipt?.steward_attestation?.dispatch_nonce
    === 'd6736f892cb64a6b8b57f48383f7133e'
  && portableReceipt?.steward_attestation?.model === 'GPT-5.6-sol'
  && portableReceipt?.steward_attestation?.reasoning === 'Ultra'
  && portableReceipt?.steward_attestation?.inner_prompt_sha256
    === governing.innerPromptSha256
  && portableReceipt?.steward_attestation?.method_bindings_sha256
    === governing.methodBindingsSha256
  && portableReceipt?.receipt_complete === true,
  'Authorization -016 lacks the complete exact portable release and Prompt Steward receipt');
pass(founderReceipt?.receipt_type === 'VXA-COMMAND-ADMISSION/v1'
  && founderReceipt?.admission_disposition === 'PROSPECTIVE_COMMAND_ADMISSION_ONLY'
  && founderReceipt?.authenticated_founder_login === 'farazmunirgohar-vxa'
  && founderReceipt?.authenticated_founder_user_id === 287048686
  && founderReceipt?.controller_handle === '/root'
  && founderReceipt?.controller_agent_id === 'NOT EXPOSED'
  && founderReceipt?.founder_message_id === 'NOT EXPOSED'
  && founderReceipt?.platform_signature === 'NOT EXPOSED'
  && admissionReceipt?.comment_id === governing.admissionCommentId
  && admissionReceipt?.comment_author === 'farazmunirgohar-vxa'
  && admissionReceipt?.comment_author_user_id === 287048686
  && admissionReceipt?.comment_body_utf8_bytes === governing.admissionCommentBodyUtf8Bytes
  && admissionReceipt?.embedded_inner_prompt_utf8_bytes === governing.innerPromptUtf8Bytes
  && admissionReceipt?.embedded_inner_prompt_sha256 === governing.innerPromptSha256
  && admissionReceipt?.post_admission_comment_count === 18
  && admissionReceipt?.reviews === 0
  && admissionReceipt?.review_threads === 0
  && admissionReceipt?.settled === true,
  'Authorization -016 founder-command or settled admission receipt is incomplete');
pass(active016?.baseline?.head === governing.startingHead
  && active016?.baseline?.tree === governing.startingTree
  && active016?.baseline?.sole_parent === governing.startingParent
  && active016?.baseline?.source_bundle_path_count === 67
  && active016?.baseline?.source_bundle_sha256 === governing.startingBundle
  && active016?.baseline?.mutable_manifest_path_count === 33
  && active016?.baseline?.frozen_parent_path_count === 34
  && JSON.stringify(active016?.baseline?.exact_head_workflow_runs)
    === JSON.stringify([governing.quarantinedRun])
  && active016?.authorized_initial_candidate?.sole_parent === governing.startingHead
  && JSON.stringify(active016?.authorized_initial_candidate?.allowed_changed_paths)
    === JSON.stringify([
      'AGENTS.md', 'README.md', 'docs/ACTIVE_DOCS_INDEX.md',
      'docs/current-state/CS-20260901-001.json',
      'docs/governance/AUTHORIZATION_REGISTER.json',
      'docs/governance/EVIDENCE_REGISTER.json', 'docs/programs/GATE-001.json',
      'docs/programs/PROGRAM-A.json', 'docs/tasks/CTRL-003.json',
      'scripts/validate-ctrl003.mjs'
    ])
  && active016?.authorized_initial_candidate?.activation_permitted_before_independent_audit
    === false
  && active016?.authorized_initial_candidate
    ?.ref_branch_comment_workflow_pr_state_or_setting_mutation_permitted === false,
  'Authorization -016 lacks the exact baseline or bounded detached-candidate surface');
pass(authDispatch?.protocol === 'STAFF-DISPATCH/v1'
  && authDispatch?.packet_id === governing.staffPacketId
  && authDispatch?.dispatch_nonce === governing.staffDispatchNonce
  && authDispatch?.parent_command_id === governing.commandId
  && authDispatch?.parent_authorization_id === governing.authorizationId
  && authDispatch?.activation_nonce === governing.activationNonce
  && authDispatch?.control_epoch === 1
  && authDispatch?.controller === '/root'
  && authDispatch?.role_path === governing.staffRolePath
  && authDispatch?.platform_agent_id === 'NOT EXPOSED'
  && authDispatch?.role === 'EXECUTOR'
  && authDispatch?.requested_model === 'GPT-5.6-sol'
  && authDispatch?.requested_reasoning === 'Ultra'
  && authDispatch?.input_manifest_sha256 === governing.staffInputManifestSha256
  && authDispatch?.dedupe_key === governing.staffDedupeKey
  && authDispatch?.may_delegate === false
  && authDispatch?.no_subagents_observed === true
  && authDispatch?.future_result_invented === false
  && JSON.stringify(authDispatch?.later_staff_result_required_fields)
    === JSON.stringify(requiredStaffResultFields),
  'Authorization -016 lacks the exact executor dispatch or future result-field manifest');
pass(active016?.budget?.hosted_workflow_executions_used === 0
  && active016?.budget?.hosted_workflow_executions_ceiling === 2
  && active016?.budget?.hosted_workflow_executions_remaining === 2
  && active016?.budget?.hosted_job_minutes_used === 0
  && active016?.budget?.hosted_job_minutes_ceiling === 24
  && active016?.budget?.hosted_job_minutes_remaining === 24
  && active016?.budget?.candidate_auditors_used === 0
  && active016?.budget?.candidate_auditors_ceiling === 2
  && active016?.budget?.candidate_auditors_remaining === 2
  && active016?.budget?.final_verifiers_used === 0
  && active016?.budget?.final_verifiers_ceiling === 1
  && active016?.budget?.final_verifiers_remaining === 1
  && active016?.budget?.fresh_execution_role_contexts_used === 1
  && active016?.budget?.fresh_execution_role_contexts_ceiling === 4
  && active016?.budget?.fresh_execution_role_contexts_remaining === 3
  && active016?.budget?.execution_role_model_turns_used === 1
  && active016?.budget?.execution_role_model_turns_ceiling === 6
  && active016?.budget?.execution_role_model_turns_remaining === 5
  && active016?.budget?.executor_turns_used === 1
  && active016?.budget?.executor_turns_ceiling === 3
  && active016?.budget?.executor_turns_remaining === 2
  && active016?.budget?.external_incremental_paid_spend_usd === 0
  && active016?.budget
    ?.counters_must_be_recorded_on_every_later_candidate_comment_validation_and_closeout
    === true,
  'Authorization -016 actual used/ceiling/remaining counters are inconsistent');
pass(active016?.founder_handoff_decision?.one_action_prompt_per_new_chat === true
  && active016?.founder_handoff_decision
    ?.terminal_next_prompt_required_unless_explicit_stop_or_revoke === true
  && active016?.founder_handoff_decision?.independent_prompt_steward_review_required
    === true
  && active016?.founder_handoff_decision?.successor_executed_in_closing_chat === false
  && active016?.founder_handoff_decision?.second_controller_created === false
  && active016?.founder_handoff_decision?.tracker_created === false
  && active016?.founder_handoff_decision?.additional_next_task_pointer_created === false
  && active016?.founder_handoff_decision?.persistent_process_created === false
  && active016?.founder_handoff_decision?.peer_network_created === false,
  'Authorization -016 founder next-chat handoff would create unauthorized coordination state');

const evidenceById = new Map((evidenceRegister.entries ?? []).map((entry) => [entry.evidence_id, entry]));
pass(evidenceRegister.version === '1.0.31' && evidenceRegister.pass_claim === false
  && evidenceRegister.task_pass_claims?.['CTRL-001'] === true
  && evidenceRegister.task_pass_claims?.['CTRL-002'] === true
  && evidenceRegister.task_pass_claims?.['CTRL-003'] === false
  && String(evidenceById.get('EVD-CTRL002-CI-011')?.identity).includes(String(governing.ctrl002Run))
  && String(evidenceById.get('EVD-CTRL002-VERIFIER-004')?.identity)
    .includes(String(governing.ctrl002VerifierComment))
  && String(evidenceById.get('EVD-CTRL002-PASS-001')?.identity)
    .includes(String(governing.ctrl002TerminalComment))
  && evidenceById.get('EVD-AUTH-G1A-010')?.identity
    === 'authorization:VXA-AUTH-G1A-2026-09-03-010@1.0.0'
  && evidenceById.get('EVD-CTRL003-PREFLIGHT-001')?.identity
    === `github:branch/build/gate1-ctrl-003@${governing.ctrl002Commit}`
  && evidenceById.get('EVD-CTRL003-SOURCE-001')?.identity
    === 'computed-at-validation:CTRL003_SOURCE_BUNDLE_SHA256'
  && String(evidenceById.get('EVD-CTRL003-TOPOLOGY-001')?.identity)
    .includes('github:pull-request/3:substantive-head/d80294100278f047e4b2674d8d778bb95c7635e1')
  && String(evidenceById.get('EVD-CTRL003-CI-001')?.identity).includes('run/33729175132')
  && evidenceById.get('EVD-CTRL003-CI-001')?.artifact_count === 0
  && evidenceById.get('EVD-CTRL003-CI-001')?.measurable_progress === true
  && evidenceById.get('EVD-CTRL003-REPAIR-001')?.identity
    === 'computed-at-validation:CTRL003_REPAIR1_SOURCE_BUNDLE_SHA256'
  && String(evidenceById.get('EVD-CTRL003-CI-002')?.identity).includes('run/33730012470')
  && evidenceById.get('EVD-CTRL003-CI-002')?.artifact_count === 0
  && evidenceById.get('EVD-CTRL003-CI-002')?.failure_fingerprint?.sqlstate === '42601'
  && evidenceById.get('EVD-CTRL003-CI-002')?.measurable_progress === true
  && evidenceById.get('EVD-CTRL003-REPAIR-002')?.identity
    === 'computed-at-validation:CTRL003_REPAIR2_SOURCE_BUNDLE_SHA256'
  && String(evidenceById.get('EVD-CTRL003-CI-003')?.identity).includes('run/33731229847')
  && evidenceById.get('EVD-CTRL003-CI-003')?.artifact_count === 0
  && evidenceById.get('EVD-CTRL003-CI-003')?.failure_fingerprint?.sqlstate === '42702'
  && evidenceById.get('EVD-CTRL003-CI-003')?.measurable_progress === true
  && evidenceById.get('EVD-CTRL003-REPAIR-003')?.identity
    === 'computed-at-validation:CTRL003_REPAIR3_SOURCE_BUNDLE_SHA256'
  && evidenceById.get('EVD-CTRL003-REPAIR-003')?.status
    === 'PLPGSQL_LOCK_ALIAS_REPAIR_COMPLETE_LOCAL_AUDIT_CLEAR_READY_RUN4'
  && String(evidenceById.get('EVD-CTRL003-CI-004')?.identity).includes('run/33733447003')
  && evidenceById.get('EVD-CTRL003-CI-004')?.artifact_count === 0
  && evidenceById.get('EVD-CTRL003-CI-004')?.failure_fingerprint?.sqlstate === '23505'
  && evidenceById.get('EVD-CTRL003-CI-004')?.prior_fingerprints_absent === true
  && evidenceById.get('EVD-CTRL003-CI-004')?.measurable_progress === true
  && evidenceById.get('EVD-CTRL003-CI-004')?.source_checkpoint_comment_id === 5522866251
  && evidenceById.get('EVD-CTRL003-CI-004')?.failure_checkpoint_comment_id === 5522882670
  && evidenceById.get('EVD-CTRL003-REPAIR-004')?.identity
    === 'computed-at-validation:CTRL003_REPAIR4_SOURCE_BUNDLE_SHA256'
  && evidenceById.get('EVD-CTRL003-REPAIR-004')?.status
    === 'TASK_ATTEMPT_HISTORY_INDEX_REPAIR_COMPLETE_LOCAL_AUDIT_CLEAR_READY_RUN5'
  && String(evidenceById.get('EVD-CTRL003-CI-005')?.identity).includes('run/33735298452')
  && evidenceById.get('EVD-CTRL003-CI-005')?.artifact_count === 0
  && evidenceById.get('EVD-CTRL003-CI-005')?.failure_fingerprint?.sqlstate === null
  && evidenceById.get('EVD-CTRL003-CI-005')?.prior_fingerprints_absent === true
  && evidenceById.get('EVD-CTRL003-CI-005')?.measurable_progress === true
  && evidenceById.get('EVD-CTRL003-CI-005')?.source_checkpoint_comment_id === 5523115658
  && evidenceById.get('EVD-CTRL003-CI-005')?.failure_checkpoint_comment_id === 5523226376
  && evidenceById.get('EVD-CTRL003-REPAIR-005')?.identity
    === 'computed-at-validation:CTRL003_REPAIR5_SOURCE_BUNDLE_SHA256'
  && evidenceById.get('EVD-CTRL003-REPAIR-005')?.status
    === 'ACL_FINGERPRINT_CANONICALIZATION_COMPLETE_LOCAL_AUDIT_CLEAR_READY_RESERVED_RUN6'
  && String(evidenceById.get('EVD-CTRL003-CI-006')?.identity)
    .includes('run/33739818093:job/100598845832')
  && evidenceById.get('EVD-CTRL003-CI-006')?.artifact_count === 0
  && evidenceById.get('EVD-CTRL003-CI-006')?.failure_fingerprint
    ?.actual_acl_inapplicable_relkind === 'i'
  && evidenceById.get('EVD-CTRL003-CI-006')?.source_checkpoint_comment_id === 5523712379
  && evidenceById.get('EVD-CTRL003-CI-006')?.failure_checkpoint_comment_id === 5523743861
  && evidenceById.get('EVD-CTRL003-CI-006')?.measurable_progress === true
  && evidenceById.get('EVD-AUTH-G1A-011')?.identity
    === 'authorization:VXA-AUTH-G1A-2026-09-03-011@1.0.0:command/CMD-G1A-CTRL003-2026-09-03-011'
  && evidenceById.get('EVD-AUTH-G1A-011')?.workflow_budget?.maximum_executions === 3
  && evidenceById.get('EVD-AUTH-G1A-011')?.candidate_audit?.completed === 0
  && evidenceById.get('EVD-CTRL003-REPAIR-006')?.identity
    === 'computed-at-validation:CTRL003_REPAIR6_SOURCE_BUNDLE_SHA256'
  && evidenceById.get('EVD-CTRL003-REPAIR-006')?.status
    === 'INDEX_ACL_INAPPLICABILITY_REPAIR_LOCAL_CLEAR_CANDIDATE_AUDIT_REQUIRED_RUN1'
  && JSON.stringify(evidenceById.get('EVD-CTRL003-REPAIR-006')
    ?.actual_relkind_inventory?.kinds) === JSON.stringify(['S', 'i', 'r', 'v'])
  && evidenceById.get('EVD-CTRL003-REPAIR-006')?.actual_relkind_inventory
    ?.demonstrated_acl_inapplicable_route === 'i'
  && evidenceById.get('EVD-GITHUB-PROTECTION-002')?.observed_state?.protected === false
  && evidenceById.get('EVD-GITHUB-PROTECTION-002')?.observed_state
    ?.protection_enabled === false
  && JSON.stringify(evidenceById.get('EVD-GITHUB-PROTECTION-002')
    ?.observed_state?.required_status_checks) === JSON.stringify([]),
  'Evidence Register lacks terminal predecessors, Run 6, historical authorization -011, repair 6, or protection readback');
const quarantineEvidence = evidenceById.get('EVD-AUTH-G1A-011-QUARANTINE');
const auth016Evidence = evidenceById.get('EVD-AUTH-G1A-016');
const dispatchEvidence = evidenceById.get('EVD-STAFF-CTRL003-EXECUTOR-016');
const reconciliationEvidence = evidenceById.get('EVD-CTRL003-RECONCILIATION-016');
pass(quarantineEvidence?.status
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && quarantineEvidence?.technical_observation?.commit === governing.startingHead
  && quarantineEvidence?.technical_observation?.tree === governing.startingTree
  && quarantineEvidence?.technical_observation?.parent === governing.startingParent
  && quarantineEvidence?.technical_observation?.source_bundle_path_count === 67
  && quarantineEvidence?.technical_observation?.source_bundle_sha256 === governing.startingBundle
  && quarantineEvidence?.technical_observation?.workflow_run_id === governing.quarantinedRun
  && quarantineEvidence?.technical_observation?.workflow_job_id === governing.quarantinedJob
  && quarantineEvidence?.technical_observation?.workflow_result === 'success'
  && quarantineEvidence?.technical_observation?.catalog_data_sha256
    === 'c9522815d39c0c5b49a51710f47f5ed7bc2862773523d1aed043ecc9a1f094a2'
  && JSON.stringify(quarantineEvidence?.technical_observation?.source_relkind_counts)
    === JSON.stringify({ S: 1, i: 85, r: 31, v: 11 })
  && JSON.stringify(quarantineEvidence?.technical_observation?.restored_relkind_counts)
    === JSON.stringify({ S: 1, i: 85, r: 31, v: 11 })
  && quarantineEvidence?.technical_observation?.backup_bytes === 497401
  && quarantineEvidence?.technical_observation?.backup_sha256
    === '50f0e37e4b96c9c5fbc1d93f8e9c955ef5641c3b35a1d6e4913ebb0ec3bedd45'
  && quarantineEvidence?.technical_observation?.artifact_count === 0
  && quarantineEvidence?.technical_observation?.complete_log_characters === 57749
  && quarantineEvidence?.technical_observation?.complete_log_lines === 706
  && quarantineEvidence?.technical_observation?.source_run_checkpoint_comment?.id
    === 5528905267
  && quarantineEvidence?.technical_observation?.success_freeze_comment?.id === 5528926271
  && quarantineEvidence?.technical_observation?.self_described_verifier_pass_comment?.id
    === 5529123012
  && quarantineEvidence?.technical_observation?.terminal_closeout_pass_comment?.id
    === 5529140092
  && quarantineEvidence?.technical_observation?.audit_verification_and_pass_claims_current
    === false
  && quarantineEvidence?.technical_observation?.retained_backup === false
  && evidenceById.get('EVD-AUTH-G1A-012')?.status
    === 'NON_OPERATIVE_COMPARISON_DRAFT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && evidenceById.get('EVD-AUTH-G1A-013')?.status
    === 'NON_OPERATIVE_COMPARISON_DRAFT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && evidenceById.get('EVD-AUTH-G1A-014')?.status
    === 'RELEASED_BUT_UNRETURNED_ZERO_AUTHORITY_ZERO_CAPACITY'
  && evidenceById.get('EVD-AUTH-G1A-015')?.status
    === 'TERMINAL_READ_ONLY_HOLD_ZERO_MUTATIONS_ZERO_EXECUTION_ROLE_CAPACITY'
  && evidenceById.get('EVD-AUTH-G1A-015')?.observed_counters?.mutations === 0
  && evidenceById.get('EVD-AUTH-G1A-015')?.observed_counters
    ?.execution_role_contexts === 0,
  'Evidence Register lacks exact -011 quarantine or -012 through -015 dispositions');
pass(auth016Evidence?.status
    === 'PORTABLE_FOUNDER_COMMAND_AND_SETTLED_ADMISSION_CAPTURED_NO_PASS'
  && auth016Evidence?.portable_release?.release_packet_id === governing.portableReleaseId
  && auth016Evidence?.portable_release?.inner_prompt_utf8_bytes
    === governing.innerPromptUtf8Bytes
  && auth016Evidence?.portable_release?.inner_prompt_sha256 === governing.innerPromptSha256
  && auth016Evidence?.portable_release?.steward_attestation_sha256
    === governing.stewardAttestationSha256
  && auth016Evidence?.portable_release?.method_bindings_sha256
    === governing.methodBindingsSha256
  && auth016Evidence?.portable_release?.method_commit_oid === governing.methodCommit
  && auth016Evidence?.portable_release?.prompt_steward_decision === 'RELEASE_FINAL'
  && auth016Evidence?.admission?.activation_nonce === governing.activationNonce
  && auth016Evidence?.admission?.comment_id === governing.admissionCommentId
  && auth016Evidence?.admission?.comment_body_utf8_bytes
    === governing.admissionCommentBodyUtf8Bytes
  && auth016Evidence?.admission?.post_admission_comment_count === 18
  && auth016Evidence?.admission?.reviews === 0
  && auth016Evidence?.admission?.review_threads === 0
  && auth016Evidence?.admission?.settled === true
  && auth016Evidence?.baseline?.commit === governing.startingHead
  && auth016Evidence?.baseline?.tree === governing.startingTree
  && auth016Evidence?.baseline?.parent === governing.startingParent
  && auth016Evidence?.baseline?.source_bundle_sha256 === governing.startingBundle,
  'Evidence Register lacks exact -016 portable, founder-command, admission, or baseline receipt');
pass(dispatchEvidence?.status === 'EXECUTOR_DISPATCH_RECEIPT_CAPTURED_RESULT_PENDING_NO_PASS'
  && dispatchEvidence?.dispatch?.packet_id === governing.staffPacketId
  && dispatchEvidence?.dispatch?.dispatch_nonce === governing.staffDispatchNonce
  && dispatchEvidence?.dispatch?.input_manifest_sha256 === governing.staffInputManifestSha256
  && dispatchEvidence?.dispatch?.dedupe_key === governing.staffDedupeKey
  && dispatchEvidence?.dispatch?.parent_command_id === governing.commandId
  && dispatchEvidence?.dispatch?.parent_authorization_id === governing.authorizationId
  && dispatchEvidence?.dispatch?.activation_nonce === governing.activationNonce
  && dispatchEvidence?.dispatch?.control_epoch === 1
  && dispatchEvidence?.dispatch?.role_path === governing.staffRolePath
  && dispatchEvidence?.dispatch?.platform_agent_id === 'NOT EXPOSED'
  && dispatchEvidence?.dispatch?.may_delegate === false
  && dispatchEvidence?.dispatch?.no_subagents_observed === true
  && dispatchEvidence?.dispatch?.future_staff_result_invented === false
  && JSON.stringify(dispatchEvidence?.required_future_staff_result_fields)
    === JSON.stringify(requiredStaffResultFields)
  && dispatchEvidence?.counters?.hosted_runs_used === 0
  && dispatchEvidence?.counters?.hosted_runs_ceiling === 2
  && dispatchEvidence?.counters?.hosted_job_minutes_used === 0
  && dispatchEvidence?.counters?.hosted_job_minutes_ceiling === 24
  && dispatchEvidence?.counters?.candidate_auditors_used === 0
  && dispatchEvidence?.counters?.candidate_auditors_ceiling === 2
  && dispatchEvidence?.counters?.final_verifiers_used === 0
  && dispatchEvidence?.counters?.final_verifiers_ceiling === 1
  && dispatchEvidence?.counters?.fresh_execution_role_contexts_used === 1
  && dispatchEvidence?.counters?.fresh_execution_role_contexts_ceiling === 4
  && dispatchEvidence?.counters?.execution_role_model_turns_used === 1
  && dispatchEvidence?.counters?.execution_role_model_turns_ceiling === 6
  && dispatchEvidence?.counters?.executor_turns_used === 1
  && dispatchEvidence?.counters?.executor_turns_ceiling === 3
  && reconciliationEvidence?.status
    === 'DETACHED_INITIAL_PROVENANCE_RECONCILIATION_CANDIDATE_CONSTRUCTED_AUDIT_REQUIRED_NO_PASS'
  && reconciliationEvidence?.required_parent === governing.startingHead
  && reconciliationEvidence?.readme_byte_identical === true
  && reconciliationEvidence?.technical_surface_byte_identical === true
  && reconciliationEvidence?.pass_claim === false,
  'Evidence Register lacks exact executor dispatch counters or detached reconciliation evidence');

const repoObservation = currentState.systems?.find((entry) =>
  entry.observation_id === 'OBS-GITHUB-REPO-001');
const ciObservation = currentState.systems?.find((entry) =>
  entry.observation_id === 'OBS-GITHUB-CI-001');
const protectionObservation = currentState.systems?.find((entry) =>
  entry.observation_id === 'OBS-GITHUB-PROTECTION-001');
pass(currentState.version === '1.0.26'
  && currentState.status
    === 'OBSERVED_CTRL001_CTRL002_PASS_CTRL003_AUTH016_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED'
  && currentState.pass_claim === false
  && currentState.task_pass_claims?.['CTRL-001'] === true
  && currentState.task_pass_claims?.['CTRL-002'] === true
  && currentState.task_pass_claims?.['CTRL-003'] === false
  && currentState.active_execution_authority === governing.authorizationId
  && currentState.authorization?.authorization_id === governing.authorizationId
  && currentState.authorization?.command_id === governing.commandId
  && currentState.authorization?.activation_nonce === governing.activationNonce
  && currentState.authorization?.maximum_workflow_executions === 2
  && currentState.authorization?.workflow_executions_used === 0
  && currentState.authorization?.workflow_executions_remaining === 2
  && currentState.authorization?.maximum_total_job_minutes === 24
  && currentState.authorization?.hosted_job_minutes_used === 0
  && currentState.authorization?.hosted_job_minutes_remaining === 24
  && currentState.authorization?.candidate_bound_audit_required_before_each_execution === true
  && currentState.authorization?.candidate_bound_audits_completed === 0
  && currentState.authorization?.candidate_bound_audits_remaining === 2
  && currentState.authorization?.candidate_auditors_used === 0
  && currentState.authorization?.candidate_auditors_remaining === 2
  && currentState.authorization?.final_independent_verifier_invocations === 0
  && currentState.authorization?.final_independent_verifiers_remaining === 1
  && currentState.authorization?.fresh_execution_role_contexts_used === 1
  && currentState.authorization?.fresh_execution_role_contexts_remaining === 3
  && currentState.authorization?.execution_role_model_turns_used === 1
  && currentState.authorization?.execution_role_model_turns_remaining === 5
  && currentState.authorization?.executor_turns_used === 1
  && currentState.authorization?.executor_turns_remaining === 2
  && currentState.authorization?.authorization_010_workflow_executions_used_at_close === 6
  && currentState.authorization?.authorization_010_workflow_executions_remaining_at_close === 0
  && currentState.authorization?.active_ctrl003_workflow_count === 1
  && repoObservation?.version === '1.21.0'
  && repoObservation?.observed_identity?.ctrl003_branch?.start_sha === governing.ctrl002Commit
  && repoObservation?.observed_identity?.ctrl003_branch?.pull_request === 3
  && repoObservation?.observed_identity?.ctrl003_branch?.active_workflow_present === true
  && repoObservation?.observed_identity?.ctrl003_branch?.workflow_copies_byte_identical === true
  && repoObservation?.observed_identity?.ctrl003_branch?.last_completed_candidate?.workflow_run_id
    === 33739818093
  && repoObservation?.observed_identity?.ctrl003_branch?.last_completed_candidate
    ?.actual_relkind === 'i'
  && repoObservation?.observed_identity?.ctrl003_branch?.last_completed_candidate
    ?.artifact_count === 0
  && repoObservation?.observed_identity?.ctrl003_branch?.authorization_011_provenance_disposition
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation?.commit === governing.startingHead
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation?.tree === governing.startingTree
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation?.workflow_run_id
    === governing.quarantinedRun
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation?.source_run_checkpoint_comment_id
    === 5528905267
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation?.success_freeze_comment_id
    === 5528926271
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation
    ?.self_described_verifier_pass_comment_id === 5529123012
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation?.terminal_closeout_pass_comment_id
    === 5529140092
  && repoObservation?.observed_identity?.ctrl003_branch
    ?.authorization_011_successful_historical_observation
    ?.audit_verification_and_pass_claims_current === false
  && repoObservation?.observed_identity?.ctrl003_branch?.current_head === governing.startingHead
  && repoObservation?.observed_identity?.ctrl003_branch?.current_tree === governing.startingTree
  && repoObservation?.observed_identity?.ctrl003_branch?.current_parent === governing.startingParent
  && repoObservation?.observed_identity?.ctrl003_branch?.current_source_bundle_sha256
    === governing.startingBundle
  && protectionObservation?.version === '1.0.1'
  && protectionObservation?.status === 'RECORDED_DISABLED'
  && protectionObservation?.observed_identity?.protected === false
  && protectionObservation?.observed_identity?.protection_enabled === false
  && JSON.stringify(protectionObservation?.observed_identity?.required_status_checks)
    === JSON.stringify([])
  && ciObservation?.version === '1.24.0'
  && ciObservation?.observed_identity?.authorized_ctrl003_pull_request === 3
  && ciObservation?.observed_identity?.ctrl003_run_1_job_id === 100564965675
  && ciObservation?.observed_identity?.ctrl003_run_1_artifact_count === 0
  && ciObservation?.observed_identity?.ctrl003_run_2_job_id === 100567549563
  && ciObservation?.observed_identity?.ctrl003_run_2_artifact_count === 0
  && ciObservation?.observed_identity?.ctrl003_run_3_job_id === 100571400518
  && ciObservation?.observed_identity?.ctrl003_run_3_artifact_count === 0
  && ciObservation?.observed_identity?.ctrl003_run_4_job_id === 100578437456
  && ciObservation?.observed_identity?.ctrl003_run_4_artifact_count === 0
  && ciObservation?.observed_identity?.ctrl003_run_4_source_checkpoint === 'comment_5522866251'
  && ciObservation?.observed_identity?.ctrl003_run_4_failure_checkpoint === 'comment_5522882670'
  && ciObservation?.observed_identity?.ctrl003_run_4_prior_fingerprints_absent === true
  && ciObservation?.observed_identity?.ctrl003_run_4_measurable_progress === true
  && ciObservation?.observed_identity?.ctrl003_run_5_job_id === 100584319558
  && ciObservation?.observed_identity?.ctrl003_run_5_artifact_count === 0
  && ciObservation?.observed_identity?.ctrl003_run_5_source_checkpoint === 'comment_5523115658'
  && ciObservation?.observed_identity?.ctrl003_run_5_failure_checkpoint === 'comment_5523226376'
  && ciObservation?.observed_identity?.ctrl003_run_5_prior_fingerprints_absent === true
  && ciObservation?.observed_identity?.ctrl003_run_5_measurable_progress === true
  && ciObservation?.observed_identity?.ctrl003_run_6_id === 33739818093
  && ciObservation?.observed_identity?.ctrl003_run_6_job_id === 100598845832
  && ciObservation?.observed_identity?.ctrl003_run_6_head
    === 'ec7ae4fdd960d7939c92c1f195b04802f2b103de'
  && ciObservation?.observed_identity?.ctrl003_run_6_tree
    === 'bef27fc5bfd54482346b96b353d3114e3838652b'
  && ciObservation?.observed_identity?.ctrl003_run_6_source_bundle_sha256
    === 'b88997c33bde8e3af022ffe59dfde3214ff48d87c999b6072d71b67e76d38970'
  && ciObservation?.observed_identity?.ctrl003_run_6_actual_relkind === 'i'
  && ciObservation?.observed_identity?.ctrl003_run_6_artifact_count === 0
  && ciObservation?.observed_identity?.ctrl003_run_6_source_checkpoint
    === 'comment_5523712379'
  && ciObservation?.observed_identity?.ctrl003_run_6_terminal_failure_checkpoint
    === 'comment_5523743861'
  && ciObservation?.observed_identity?.ctrl003_workflow_executions_used === 0
  && ciObservation?.observed_identity?.ctrl003_workflow_executions_remaining === 2
  && ciObservation?.observed_identity?.authorization_011_provenance_disposition
    === 'provenance_unverified_quarantined_non_current_zero_authority_zero_capacity'
  && ciObservation?.observed_identity?.authorization_011_successful_historical_run_id
    === governing.quarantinedRun
  && ciObservation?.observed_identity?.authorization_011_successful_historical_job_id
    === governing.quarantinedJob
  && ciObservation?.observed_identity?.authorization_011_successful_historical_head
    === governing.startingHead
  && ciObservation?.observed_identity?.authorization_011_successful_historical_tree
    === governing.startingTree
  && ciObservation?.observed_identity?.authorization_011_successful_historical_source_bundle_sha256
    === governing.startingBundle
  && ciObservation?.observed_identity?.authorization_016_maximum_workflow_executions === 2
  && ciObservation?.observed_identity?.authorization_016_workflow_executions_used === 0
  && ciObservation?.observed_identity?.authorization_016_workflow_executions_remaining === 2
  && ciObservation?.observed_identity?.authorization_016_maximum_total_job_minutes === 24
  && ciObservation?.observed_identity?.authorization_016_hosted_job_minutes_used === 0
  && ciObservation?.observed_identity?.authorization_016_hosted_job_minutes_remaining === 24
  && ciObservation?.observed_identity?.authorization_016_candidate_bound_audits_completed === 0
  && ciObservation?.observed_identity?.authorization_016_candidate_bound_audits_remaining === 2
  && ciObservation?.observed_identity?.authorization_016_final_verifier_invocations === 0
  && ciObservation?.observed_identity?.authorization_016_final_verifiers_remaining === 1
  && ciObservation?.observed_identity?.authorization_016_fresh_execution_role_contexts_used === 1
  && ciObservation?.observed_identity?.authorization_016_execution_role_model_turns_used === 1
  && ciObservation?.observed_identity?.authorization_016_executor_turns_used === 1,
  'Current State must preserve runs 1-6 and quarantined success, bind active -016 counters, and retain disabled protection without PASS');
pass(repoObservation?.active_authority === governing.authorizationId
  && ciObservation?.active_authority === governing.authorizationId
  && protectionObservation?.active_authority === governing.authorizationId
  && currentState.provenance_recovery?.portable_release_id === governing.portableReleaseId
  && currentState.provenance_recovery?.canonical_inner_prompt_utf8_bytes
    === governing.innerPromptUtf8Bytes
  && currentState.provenance_recovery?.canonical_inner_prompt_sha256
    === governing.innerPromptSha256
  && currentState.provenance_recovery?.method_commit_oid === governing.methodCommit
  && currentState.provenance_recovery?.method_bindings_sha256
    === governing.methodBindingsSha256
  && currentState.provenance_recovery?.admission_comment_id === governing.admissionCommentId
  && currentState.provenance_recovery?.admission_status === 'SETTLED'
  && currentState.provenance_recovery?.post_admission_comment_count === 18
  && currentState.provenance_recovery?.staff_dispatch_packet_id === governing.staffPacketId
  && currentState.provenance_recovery?.staff_dispatch_nonce === governing.staffDispatchNonce
  && currentState.provenance_recovery?.staff_dispatch_input_manifest_sha256
    === governing.staffInputManifestSha256
  && currentState.provenance_recovery?.staff_dispatch_dedupe_key
    === governing.staffDedupeKey
  && currentState.provenance_recovery?.staff_role_path === governing.staffRolePath
  && currentState.provenance_recovery?.starting_head === governing.startingHead
  && currentState.provenance_recovery?.starting_tree === governing.startingTree
  && currentState.provenance_recovery?.candidate_sole_parent === governing.startingHead
  && currentState.provenance_recovery?.starting_source_bundle_sha256
    === governing.startingBundle
  && currentState.provenance_recovery?.prior_authorization_dispositions
    ?.['VXA-AUTH-G1A-2026-09-03-011']
    === 'PROVENANCE_UNVERIFIED_QUARANTINED_NON_CURRENT_ZERO_AUTHORITY_ZERO_CAPACITY'
  && currentState.provenance_recovery?.prior_authorization_dispositions
    ?.['VXA-AUTH-G1A-2026-09-03-015']
    === 'TERMINAL_READ_ONLY_HOLD_ZERO_MUTATIONS_ZERO_EXECUTION_ROLE_CAPACITY'
  && JSON.stringify(currentState.provenance_recovery?.authorization_011_quarantined_comment_ids)
    === JSON.stringify([5528905267, 5528926271, 5529123012, 5529140092])
  && currentState.provenance_recovery
    ?.second_controller_tracker_next_task_pointer_persistent_process_or_peer_network_created
    === false
  && currentState.provenance_recovery?.future_staff_result_invented === false,
  'Current State lacks live -016 authority pointers, provenance receipts, or handoff limits');

const migration = text('db/migrations/003_build_control_coordinator_safety.sql');
validateRuntimeViewSource(migration);
pass(sha256(migration) === '17655a447f633554153003af98104c18ff65990c6a2d14872fd8ab436e65198e',
  'Migration 003 must match the bounded completion candidate; source integrity is not runtime acceptance');
// R1 local candidate guard: SQL behavior still requires independent PostgreSQL proof.
const replayHelper = migration.split('CREATE FUNCTION build_control.coordinator_find_event_replay(')[1]
  .split('CREATE FUNCTION build_control.coordinator_assert_mutation_context(')[0];
pass(!replayHelper.includes('\nSTRICT\n'),
  'R1 replay helper must validate nullable inputs explicitly rather than bypass its body');
for (const field of ['checkpoint_boundary', 'checkpoint_payload_sha256', 'remaining_budget',
  'ambiguous_effect', 'pause_mode', 'heartbeat_extend_seconds']) {
  pass(replayHelper.includes(`existing.${field} IS DISTINCT FROM p_${field}`),
    `R1 replay identity omits ${field}`);
}
pass(migration.includes('CONSTRAINT coordinator_lease_events_heartbeat_shape')
  && migration.includes('heartbeat_extend_seconds IS NOT NULL AND heartbeat_extend_seconds > 0')
  && migration.includes('expires_value, NULL, NULL, NULL, NULL, NULL, p_extend_seconds'),
  'R1 heartbeat must persist a positive original duration; legacy absent identity fails closed');
pass(text('db/tests/003_ctrl003.sql').includes('$r1_semantic_replay$')
  && text('db/tests/003_ctrl003.sql').includes('R1 identical heartbeat/checkpoint receipt survives expiry')
  && text('db/tests/003_ctrl003.sql').includes('R1 valid and rejected replays leave no event residue'),
  'R1 direct-owner contradictory, expired receipt, and no-residue regressions are required');
for (const fragment of [
  'CREATE ROLE veroxa_coordinator_guardian',
  'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  'CREATE SEQUENCE build_control.coordinator_fence_tokens',
  'CREATE TABLE build_control.coordinator_wave_policies',
  'CREATE TABLE build_control.coordinator_authority_admissions',
  'CREATE TABLE build_control.coordinator_authority_revocations',
  'CREATE TABLE build_control.coordinator_leases',
  'CREATE TABLE build_control.coordinator_lock_claims',
  'CREATE TABLE build_control.coordinator_lease_events',
  'CREATE VIEW build_control.coordinator_runtime_state',
  'CREATE FUNCTION build_control.canonical_lock_set',
  'CREATE FUNCTION build_control.acquire_coordinator_leader',
  'CREATE FUNCTION build_control.acquire_coordinator_task_lease',
  'CREATE FUNCTION build_control.heartbeat_coordinator_lease',
  'CREATE FUNCTION build_control.checkpoint_coordinator_lease',
  'CREATE FUNCTION build_control.pause_coordinator',
  'CREATE FUNCTION build_control.release_coordinator_lease',
  'CREATE FUNCTION build_control.resume_coordinator',
  'SET search_path = pg_catalog, build_control',
  'SET row_security = off',
  'clock_timestamp()',
  'database_now >= state.expires_at',
  'pg_advisory_xact_lock',
  'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM PUBLIC',
  'REVOKE ALL ON TYPE\n  build_control.coordinator_event_kind,',
  'OWNER TO veroxa_coordinator_guardian'
]) pass(migration.includes(fragment), `migration 003 lacks ${fragment}`);
pass(migration.includes(
  'ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_coordinator_guardian\nREVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;')
  && migration.includes(
    'ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_coordinator_guardian\nREVOKE USAGE ON TYPES FROM PUBLIC;')
  && !migration.includes(
    'ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_coordinator_guardian\nIN SCHEMA build_control'),
  'coordinator guardian defaults must globally remove built-in PUBLIC function and type privileges');
pass(!/\b(?:tenant|restaurant|menu|customer|momo|media)[_-](?:id|record|data)\b/i.test(migration),
  'migration 003 contains a Product OS identifier');
pass(!/\b(?:CREATE|ALTER)\s+(?:POLICY|PUBLICATION|SUBSCRIPTION)\b/i.test(migration),
  'migration 003 must not create Product/RLS publication authority');
pass(!/\b(?:dblink|http_|net\.|pg_cron|cron\.|listen\s|notify\s)/i.test(migration),
  'migration 003 must not add external, scheduler, or persistent-worker effects');
const qualifiedLockAliases = migration.match(/AS lock_value\(lock_identity\)/g) ?? [];
pass(qualifiedLockAliases.length === 2
  && !migration.includes('AS lock_value(claim)')
  && migration.includes("lock_value.lock_identity LIKE 'migration:%'")
  && text('db/tests/003_ctrl003.sql').includes('plpgsql_claim_alias_collision'),
  'task-lease serialization must qualify lock aliases outside the PL/pgSQL claim variable');
pass(migration.includes('CREATE INDEX coordinator_task_attempt_generation_history')
  && !migration.includes('CREATE UNIQUE INDEX coordinator_one_task_attempt_per_generation')
  && text('db/tests/ctrl003_race_verify.sql')
    .includes('task_attempt_reacquisition_history'),
  'expired task-lease takeover must preserve append-only same-attempt history with a newer fence');
pass(text('db/tests/003_ctrl003.sql').includes(
  'coordinator global default ACL is not exact default-deny')
  && text('db/tests/ctrl003_bootstrap_readback.sql').includes(
    'CTRL-003 global default ACL mismatch')
  && text('db/tests/003_ctrl003.sql').includes(
    "default_acl.defaclobjtype NOT IN ('f', 'T')")
  && text('db/tests/ctrl003_bootstrap_readback.sql').includes(
    "default_acl.defaclobjtype NOT IN ('f', 'T')"),
  'CTRL-003 SQL and restored readback must prove exact global default-deny ACLs');

const bootstrap = text('db/bootstrap/bootstrap_ctrl003.psql');
for (const fragment of [
  'BEGIN;', 'ON_ERROR_STOP', 'pg_advisory_xact_lock',
  '003_build_control_coordinator_safety.sql', 'ctrl003_test_fail_after_migration',
  'schema_migrations', 'COMMIT;', 'ctrl003-bootstrap-ok'
]) pass(bootstrap.includes(fragment), `CTRL-003 bootstrap lacks ${fragment}`);

const bootstrapReadback = text('db/tests/ctrl003_bootstrap_readback.sql');
const readbackDoBodies = [...bootstrapReadback.matchAll(
  /DO \$([A-Za-z_][A-Za-z0-9_]*)\$([\s\S]*?)\$\1\$;/g
)].map((match) => match[2]);
pass(bootstrapReadback.includes("checksum_sha256 = :'ctrl003_migration_sha256'")
  && bootstrapReadback.includes('\\gset')
  && readbackDoBodies.length === 1
  && readbackDoBodies.every((body) => !/:['\"]?[A-Za-z_][A-Za-z0-9_]*/.test(body)),
  'CTRL-003 bootstrap readback must resolve psql variables outside dollar-quoted DO bodies');

const sqlProof = text('db/tests/003_ctrl003.sql');
const proofFragments = [
  'database_time_expiry_equality', 'application_clock_spoof_resistance',
  'heartbeat_before_expiry', 'heartbeat_at_expiry', 'heartbeat_after_expiry',
  'monotonic_fence_release_reacquire', 'monotonic_fence_expiry_reacquire',
  'crash_before_boundary', 'crash_after_boundary', 'orphan_lease_reconciliation',
  'drain_before_boundary', 'drain_during_boundary', 'fence_before_boundary',
  'fence_during_boundary', 'pause_heartbeat_expiry_takeover',
  'resume_stale_baseline', 'resume_stale_authorization', 'resume_revocation',
  'resume_stale_dependency', 'resume_stale_task_head', 'resume_stale_compatibility',
  'resume_stale_budget', 'resume_ambiguous_effect', 'malformed_lock',
  'duplicate_lock', 'alias_collision', 'incomplete_lock', 'hierarchical_overlap',
  'valid_idempotent_replay', 'contradictory_replay', 'rollback_without_residue',
  'direct_owner_forgery', 'supporting_row_forgery', 'ctrl003-sql-tests-ok'
];
for (const fragment of proofFragments) {
  pass(sqlProof.includes(fragment), `CTRL-003 SQL proof lacks marker ${fragment}`);
}
for (const path of [
  'db/tests/ctrl003_race_setup.sql',
  'db/tests/ctrl003_leader_contender_a.sql',
  'db/tests/ctrl003_leader_contender_b.sql',
  'db/tests/ctrl003_overlap_contender.sql',
  'db/tests/ctrl003_disjoint_contender_a.sql',
  'db/tests/ctrl003_disjoint_contender_b.sql',
  'db/tests/ctrl003_stale_fence_contender.sql',
  'db/tests/ctrl003_pause_contender.sql',
  'db/tests/ctrl003_race_verify.sql'
]) pass(text(path).includes('ctrl003-'), `${path} lacks a deterministic CTRL-003 marker`);
for (const path of [
  'db/tests/ctrl003_leader_contender_a.sql',
  'db/tests/ctrl003_leader_contender_b.sql',
  'db/tests/ctrl003_overlap_contender.sql',
  'db/tests/ctrl003_disjoint_contender_a.sql',
  'db/tests/ctrl003_disjoint_contender_b.sql',
  'db/tests/ctrl003_stale_fence_contender.sql'
]) pass(text(path).includes('\\set VERBOSITY verbose'),
  `${path} must expose SQLSTATE-qualified loser evidence`);

const catalogFingerprint = text('db/tests/ctrl003_catalog_fingerprint.sql');
for (const rawAcl of [
  'class.relacl::text', 'attribute.attacl::text',
  'function_record.proacl::text', 'type_record.typacl::text',
  'default_acl.defaclacl::text'
]) pass(!catalogFingerprint.includes(rawAcl),
  `CTRL-003 catalog fingerprint retains order-sensitive ${rawAcl}`);
pass(!/(?:'\{\}'|ARRAY\s*\[\s*\])\s*::\s*(?:pg_catalog\.)?aclitem\s*\[\s*\]/i
  .test(catalogFingerprint),
  'CTRL-003 catalog fingerprint must never pass a zero-dimensional ACL array fallback to aclexplode');
pass((catalogFingerprint.match(/pg_catalog\.aclexplode/g) ?? []).length === 6
  && catalogFingerprint.includes("pg_catalog.acldefault('n', namespace.nspowner)")
  && catalogFingerprint.includes("pg_catalog.acldefault('r', class.relowner)")
  && catalogFingerprint.includes("pg_catalog.acldefault('s', class.relowner)")
  && catalogFingerprint.includes("pg_catalog.acldefault('c', class.relowner)")
  && catalogFingerprint.includes("pg_catalog.acldefault('f', function_record.proowner)")
  && catalogFingerprint.includes("pg_catalog.acldefault('T', type_record.typowner)")
  && (catalogFingerprint.match(/acl\.grantee = 0 THEN 'PUBLIC'/g) ?? []).length === 12
  && (catalogFingerprint.match(/'privilege_type', acl\.privilege_type/g) ?? []).length === 6
  && (catalogFingerprint.match(/'is_grantable', acl\.is_grantable/g) ?? []).length === 6,
  'CTRL-003 ACL fingerprint must canonicalize all effective privilege tuples');
pass(catalogFingerprint.includes("WHEN class.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') THEN (")
  && catalogFingerprint.includes("ELSE '[]'::jsonb\n    END AS value")
  && catalogFingerprint.includes('relation_kinds AS (')
  && catalogFingerprint.includes('GROUP BY class.relkind')
  && catalogFingerprint.includes('ORDER BY observed.kind COLLATE "C"')
  && catalogFingerprint.includes("'ctrl003-catalog-relkinds:' || value"),
  'CTRL-003 relation ACL proof must enumerate actual relkinds and route ACL-inapplicable kinds directly to deterministic empty JSON');
pass(catalogFingerprint.includes("'kind', 'schema'")
  && catalogFingerprint.includes("namespace.nspname = 'build_control'")
  && catalogFingerprint.includes("'fence_sequence'")
  && catalogFingerprint.includes('sequence_state.last_value')
  && catalogFingerprint.includes('sequence_state.is_called')
  && catalogFingerprint.includes('pg_catalog.pg_sequence AS sequence_catalog')
  && catalogFingerprint.includes('sequence_catalog.seqincrement')
  && catalogFingerprint.includes('sequence_catalog.seqcycle'),
  'CTRL-003 fingerprint must bind schema ACL/owner and logical fence-sequence state/configuration');
pass(catalogFingerprint.includes('pg_catalog.unnest(function_record.proconfig)')
  && catalogFingerprint.includes('jsonb_agg(config.setting ORDER BY config.setting)')
  && catalogFingerprint.includes(
    'ORDER BY policy.program_id, policy.wave_id, policy.control_epoch'),
  'CTRL-003 fingerprint must canonically order function config and policy rows');
for (const section of [
  'relations', 'columns', 'constraints', 'triggers', 'functions', 'types',
  'roles', 'default_acls', 'data_state'
]) pass(catalogFingerprint.includes(`'${section}'`),
  `CTRL-003 catalog fingerprint lacks deterministic ${section} section evidence`);
pass(catalogFingerprint.includes("'ctrl003-catalog-section:'")
  && catalogFingerprint.includes("'ctrl003-catalog-fingerprint:'"),
  'CTRL-003 fingerprint must emit section diagnostics and one aggregate identity');
pass(catalogFingerprint.includes('expected_sections(section) AS')
  && catalogFingerprint.includes('FROM expected_sections')
  && catalogFingerprint.includes(
    'LEFT JOIN combined ON combined.section = expected_sections.section')
  && catalogFingerprint.includes('FILTER (WHERE combined.value IS NOT NULL)'),
  'CTRL-003 fingerprint must emit a deterministic identity for every empty section');

const runner = text('scripts/test-ctrl003-postgres.mjs');
for (const fragment of [
  "const allowedHosts = new Set(['127.0.0.1', '[::1]'])",
  "parsedUrl.port !== '5432'", "parsedUrl.username !== 'postgres'",
  'CTRL003_DISPOSABLE_DATABASE', 'CTRL003_ISOLATED_CLUSTER',
  'CTRL003_POSTGRES_SERVICE_CONTAINER_ID', 'pre_ctrl003_absent.sql',
  'requireAvailablePsqlClient', 'client_version_compatibility_cases: 3',
  "'--command', 'SHOW server_version;'", 'postgres_server: postgresServerVersion',
  'post_ctrl003_failure_absent.sql', 'ctrl003_catalog_fingerprint.sql',
  '003_ctrl003.sql', 'ctrl003_leader_contender_a.sql',
  'ctrl003_leader_contender_b.sql', 'ctrl003_overlap_contender.sql',
  'ctrl003_disjoint_contender_a.sql', 'ctrl003_disjoint_contender_b.sql',
  'ctrl003_stale_fence_contender.sql', 'ctrl003_pause_contender.sql',
  'postgres_client', 'PostgreSQL 17.11', 'pg_dump', 'pg_restore',
  'synthetic_backup_restore', 'retained_backup: false',
  'extractSectionFingerprints', 'differingSections',
  "const expectedRelationKinds = Object.freeze(['S', 'i', 'r', 'v'])",
  'extractRelationKinds', 'relkinds.i < 1',
  'sourceFingerprintDetails.relkinds', 'restoredFingerprintDetails.relkinds',
  'source_catalog_relkinds', 'restored_catalog_relkinds',
  'CTRL003_POSTGRES_TESTS_PASS_CANDIDATE_ONLY'
]) pass(runner.includes(fragment), `CTRL-003 runner lacks ${fragment}`);
pass(runner.includes("'--format', 'custom', '--file', backupPath")
  && !runner.includes("'--schema', 'build_control'"),
  'CTRL-003 backup must cover the full disposable database so global default ACLs round-trip');
pass(!/exec(?:Sync)?\s*\(/.test(runner), 'CTRL-003 runner must not invoke a shell');
pass(!runner.includes('PostgreSQL 17 psql is required')
  && runner.includes('Exact PostgreSQL 17.11 server is required'),
  'CTRL-003 runner must gate the exact server version without falsely requiring a major-17 host client');

const draftWorkflow = text('ci/drafts/ctrl003.github-actions.yml');
const activeWorkflow = text('.github/workflows/ctrl003.yml');
const active = Boolean(activeWorkflow);
const workflow = active ? activeWorkflow : draftWorkflow;
const numberMatch = workflow.match(/github\.event\.pull_request\.number == ([0-9]+)/);
const boundPrNumber = Number(numberMatch?.[1] ?? Number.NaN);
pass(!active || activeWorkflow === draftWorkflow,
  'active and inactive CTRL-003 workflow copies must be byte-identical');
pass(sha256(activeWorkflow) === '5a25f5d81f203e5a9e8263cbd32c6a3ca967ec7883a03cbc5f46df4438ef3584'
  && sha256(draftWorkflow) === '5a25f5d81f203e5a9e8263cbd32c6a3ca967ec7883a03cbc5f46df4438ef3584',
  'both CTRL-003 workflow copies must remain byte-identical to the Run 6 source');
pass(active ? boundPrNumber === 3 : boundPrNumber === 0,
  active ? 'active workflow must bind the read-back CTRL-003 PR number'
    : 'inactive workflow must retain the fail-closed PR number 0 sentinel');
pass(workflow.includes(`group: ctrl003-pr-${boundPrNumber}`),
  'workflow concurrency group must bind the exact PR number');
pass(workflow.includes('pull_request:')
  && workflow.includes('types: [opened, synchronize, reopened]')
  && workflow.includes('branches:\n      - build/gate1-ctrl-002')
  && !/\b(?:workflow_dispatch|push|schedule|repository_dispatch):/.test(workflow),
  'CTRL-003 workflow event contract must be pull-request-only on the exact base');
const workflowPathBlock = workflow.match(/    paths:\n([\s\S]*?)\n\npermissions:/)?.[1] ?? '';
const workflowPaths = [...workflowPathBlock.matchAll(/^      - "([^"]+)"$/gm)]
  .map((match) => match[1]);
pass(JSON.stringify(workflowPaths) === JSON.stringify(mutableManifest),
  'CTRL-003 workflow path allowlist must equal the exact mutable manifest');
pass(workflow.includes('permissions:\n  contents: read')
  && !workflow.includes('id-token:') && !workflow.includes('pull-requests: write'),
  'CTRL-003 workflow permissions must be contents:read only');
for (const fragment of [
  "github.event.pull_request.draft == true",
  'github.event.pull_request.head.repo.full_name == github.repository',
  "github.head_ref == 'build/gate1-ctrl-003'",
  "github.base_ref == 'build/gate1-ctrl-002'",
  'runs-on: ubuntu-24.04', 'timeout-minutes: 12',
  'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
  'persist-credentials: false', 'ref: ${{ github.event.pull_request.head.sha }}',
  'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
  'node-version: 24.19.0',
  'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4',
  'POSTGRES_DB: ctrl003_ci',
  'npm ci --ignore-scripts --offline --no-audit --no-fund',
  'npm run test:ctrl003-static', 'npm run test:ctrl003-runner-guard',
  'npm run test:postgres', 'npm run test:ctrl002-postgres',
  'npm run test:ctrl003-postgres'
]) pass(workflow.includes(fragment), `CTRL-003 workflow lacks ${fragment}`);
pass(!/(?:secrets\.|id-token:|environment:|deployment|actions\/(?:cache|upload-artifact|download-artifact)@)/i.test(workflow),
  'CTRL-003 workflow references a secret, OIDC, environment, deployment, cache, or artifact action');
const actionUses = [...workflow.matchAll(/uses:\s*([^\s#]+)/g)].map((match) => match[1]);
pass(JSON.stringify(actionUses) === JSON.stringify([
  'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
  'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020'
]), 'CTRL-003 workflow must use only the two exact pinned actions');

pass(packageJson.version === '0.3.0' && packageLock.version === '0.3.0'
  && packageJson.scripts?.['test:ctrl003-static'] === 'node scripts/validate-ctrl003.mjs'
  && packageJson.scripts?.['test:ctrl003-runner-guard']
    === 'node scripts/test-ctrl003-postgres.mjs --self-test-target-safety'
  && packageJson.scripts?.['test:ctrl003-postgres'] === 'node scripts/test-ctrl003-postgres.mjs'
  && Object.keys(packageJson.dependencies ?? {}).length === 0
  && Object.keys(packageJson.devDependencies ?? {}).length === 0
  && Object.keys(packageLock.packages?.['']?.dependencies ?? {}).length === 0
  && Object.keys(packageLock.packages?.['']?.devDependencies ?? {}).length === 0,
  'CTRL-003 package metadata must remain dependency-free and expose exact scripts');

const activeDocs = text('docs/ACTIVE_DOCS_INDEX.md');
for (const fragment of [
  '| Version | 1.0.31 |', governing.authorizationId, governing.ctrl002Commit,
  'tasks/CTRL-003.json', 'evidence/CTRL-002-PASS.json',
  'No record listed here claims that CTRL-003',
  'default-branch protection disabled', 'candidate-bound audit',
  String(governing.admissionCommentId), governing.activationNonce,
  governing.innerPromptSha256, governing.portableReleaseId,
  'one-action-prompt-per-new-chat', 'no second controller'
]) pass(activeDocs.includes(fragment), `Active Documents Index lacks ${fragment}`);
pass(text('AGENTS.md').includes('Version: 1.0.16')
  && text('AGENTS.md').includes(governing.authorizationId)
  && text('AGENTS.md').includes('Current CTRL-003 build authority')
  && text('AGENTS.md').includes('default-branch protection is disabled')
  && text('AGENTS.md').includes('candidate-bound read-only audit')
  && text('AGENTS.md').includes(governing.portableReleaseId)
  && text('AGENTS.md').includes(governing.innerPromptSha256)
  && text('AGENTS.md').includes(governing.activationNonce)
  && text('AGENTS.md').includes(governing.staffPacketId)
  && text('AGENTS.md').includes(governing.staffDispatchNonce)
  && text('AGENTS.md').includes(governing.staffInputManifestSha256)
  && text('AGENTS.md').includes(governing.staffDedupeKey)
  && text('AGENTS.md').includes('5528905267')
  && text('AGENTS.md').includes('5528926271')
  && text('AGENTS.md').includes('5529123012')
  && text('AGENTS.md').includes('5529140092')
  && text('AGENTS.md').includes('hosted workflows `0/2`')
  && text('AGENTS.md').includes('fresh execution-role contexts `1/4`')
  && text('AGENTS.md').includes('one Veroxa action prompt per new chat')
  && text('AGENTS.md').includes('creates no second controller')
  && text('README.md').includes('authorization -011 recovery candidate')
  && text('README.md').includes('index relkind `i`')
  && text('README.md').includes('CTRL-003 outcome')
  && sha256(files.get('README.md') ?? '')
    === 'dc2e10a439e9247da07c345597b007f69ca48acdb290f4f5b485e5b86d03475e',
  'repository policy or README does not route the current CTRL-003 authority');

const highConfidenceSecretPatterns = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['OpenAI-style secret', /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['credential-bearing PostgreSQL URL', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/]
];
for (const [path, contents] of actualFiles) {
  const source = contents.toString('utf8');
  for (const [label, pattern] of highConfidenceSecretPatterns) {
    pass(!pattern.test(source), `${path} contains a high-confidence ${label} pattern`);
  }
}

const bundleRows = sourceBundlePaths
  .filter((path) => files.has(path))
  .map((path) => `${path}\0${sha256(files.get(path))}`)
  .sort();
const sourceBundleSha256 = sha256(bundleRows.join('\n'));
pass(sourceBundlePaths.length === 67
  && JSON.stringify(sourceBundlePaths) === JSON.stringify(exactAuthorizedSourcePaths),
  'CTRL-003 source bundle must include all 33 mutable and 34 frozen parent paths');
pass(bundleRows.length === sourceBundlePaths.filter((path) => observedPaths.includes(path)).length,
  'CTRL-003 source bundle path set was not read completely');

if (failures.length > 0) {
  console.error(JSON.stringify({
    status: 'CTRL003_STATIC_VALIDATION_FAILED',
    workflow_state: active ? 'ACTIVE' : 'INACTIVE_PRE_PR',
    historical_mutable_manifest_paths: mutableManifest.length,
    historical_frozen_parent_paths: Object.keys(frozenParentFiles).length,
    historical_source_bundle_paths: bundleRows.length,
    historical_projection_technical_candidate_bundle_sha256: sourceBundleSha256,
    failures
  }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'CTRL003_STATIC_VALIDATION_PASS_CANDIDATE_ONLY',
  workflow_state: actualFiles.has('.github/workflows/ctrl003-r1.yml') ? 'MANUAL_RUNTIME_WORKFLOW_PRESENT_AUDIT_AND_AUTHORITY_REQUIRED' : 'MANUAL_RUNTIME_WORKFLOW_ABSENT',
  historical_workflow_state: active ? `HISTORICAL_PR_${boundPrNumber}_BOUND` : 'HISTORICAL_INACTIVE',
  current_authority: expectedManualGrant.authorization_id,
  current_full_source_paths: actualFiles.size,
  current_source_manifest: [...actualFiles].map(([path,bytes])=>({path,bytes:bytes.length,sha256:sha256(bytes)})).sort((a,b)=>a.path.localeCompare(b.path)),
  current_full_source_sha256: sha256([...actualFiles].map(([path,bytes]) => `${path}\0${sha256(bytes)}`).sort().join('\n')),
  governing_manual_sha256: governing.manualSha256,
  frozen_ctrl001_commit: governing.ctrl001Commit,
  frozen_ctrl001_tree: governing.ctrl001Tree,
  frozen_ctrl002_commit: governing.ctrl002Commit,
  frozen_ctrl002_tree: governing.ctrl002Tree,
  historical_mutable_manifest_paths: mutableManifest.length,
  historical_frozen_parent_paths: Object.keys(frozenParentFiles).length,
  historical_source_bundle_paths: bundleRows.length,
  historical_projection_technical_candidate_bundle_sha256: sourceBundleSha256,
  ctrl003_acceptance: 'CANDIDATE ONLY: independent candidate audit, guarded activation, hosted PostgreSQL 17.11 proof, and one independent exact-head verifier remain required'
}, null, 2));
