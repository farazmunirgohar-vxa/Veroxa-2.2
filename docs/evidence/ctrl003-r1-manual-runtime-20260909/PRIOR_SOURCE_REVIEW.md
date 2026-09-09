# Independent local source review — CTRL-003 R1

Verdict: SOURCE_REVIEW_PASS_WITH_LIMITS. This is a review of the frozen output-capture change, not PostgreSQL verification or task acceptance. CTRL-003 R1 remains IMPLEMENTED_AWAITING_ACCEPTANCE; task_state_claim is NONE.

Candidate: scripts/test-ctrl003-postgres.mjs, 30,715 bytes, SHA-256 644925fd4a57c52ee25a0f785c2c90f87e52298eb562764d179801200d2d243e. Auditor context: /root/r1_independent_auditor, separate from the implementation worker and Prompt Steward.

The committed integrity helper validated the dispatch input and dedupe records. All 308 bound source files matched exact bytes and SHA-256. An independent complete comparison found 67 candidate files, exactly one changed runner, 66 byte-identical files and no added/removed candidate paths. Original repaired SQL, expiry-replay assertion, predecessor sources and workflow files remain unchanged. The runner diff changes process capture, failure handling, import behavior and evidence reporting; it does not alter SQL, expected markers, fingerprint requirements, credentials/target guards or server-version constraints.

Direct file descriptors remove the former in-memory 4 MiB capture limit. Each child owns exclusive files. Completion reads raw streams after the direct child closes; metadata records exact byte counts, hashes, status, signal and error. Expected nonzero SQL exits can retain complete capture, while signals, spawn errors and timeouts remain incomplete and are rejected by the SQL wrappers. File readback failures reject the capture. All existing psql and Docker launch sites use the capture helper. Importing the module does not start database work; direct entry retains the original guards.

Independent checks (full stdout/stderr and command identities are in checks.json and check-*.stdout/stderr):

- Existing capture regression suite: 13/13 passed, including >5 MiB on each stream for both sync and async calls, nonzero/binary output, missing executable, timeouts, split UTF-8, unique concurrent capture, setup error and import isolation.
- Additional auditor checks: direct SIGTERM for sync and async retains emitted bytes but marks incomplete; a deliberately unlinked stdout file causes readback rejection while an independent concurrent capture remains correct. Synthetic child bytes and metadata are retained under suite-output/ and adversarial-output/. One intentionally unlinked raw file is absent by construction and its metadata records capture_error/false completeness.
- CTRL-003 static validator and CTRL-003, CTRL-002 and CTRL-001 target-safety guards passed.
- One auditor command used the nonexistent name test-ctrl001-postgres.mjs and returned MODULE_NOT_FOUND. The failure is preserved as check-05. File listing established the correct existing name test-postgres.mjs; check-07 passed. This was a review invocation mistake, not a source defect. No files were changed to make it pass.

No blocking source defect was found for the bounded direct-child output-capture purpose.

Limits and required carry-forward:

1. Raw local files must be retained and independently bound in the future runtime evidence route. Current workflow files are unchanged and do not themselves transport these new raw outputs. Ephemeral disk presence or bounded console tails cannot establish complete durable CI evidence. A future hosted route must losslessly transport and verify raw streams and metadata within its exact authority.
2. This helper captures direct child output; it is not arbitrary process-tree containment. SIGKILL targets the direct child. Completed streams are loaded and UTF-8 decoded for existing assertions, so memory usage still scales with completed output. These are disclosed scope limits, not evidence of PostgreSQL success.
3. No PostgreSQL execution, original-schema failure reproduction, backup/restore, hosted execution, remote changes or acceptance admission occurred. The original CI plan's full technical proof remains outstanding.
4. Actual saved skill evidence shows both normal push attempts failed with HTTP 422. Read-back records retain the active launcher at committed method a1b35410df2c3371d56d35e7a7734bf07d73bcc6. Independent local HEAD/origin and tree inspection agree. Workflow Control, Staff Network and Prompt Steward still contain the old routing text. Durable skill retirement or a new adopted method must not be claimed. Current explicit founder retirement governs this task; no automation disabled/deleted/settled state is established by the skill attempt.

Recommendations: carry the exact runner and this independent source review into the manually reviewed runtime proposal; retain full original evidence and the failed skill save facts; require action-time admission and an exact future candidate audit after any runtime integration changes. Preserve Review #1, actual Controller revision and exact Review #2. This review is not a successor release and cannot approve an unexamined future workflow or runtime candidate.
