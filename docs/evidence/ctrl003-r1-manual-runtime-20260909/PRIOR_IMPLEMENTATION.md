# CTRL-003 R1 subprocess evidence capture — implementation result

Disposition: IMPLEMENTED FOR INDEPENDENT LOCAL REVIEW. Task acceptance is unchanged: IMPLEMENTED_AWAITING_ACCEPTANCE. No PostgreSQL execution or task PASS is claimed.

The exact executor packet, helper-generated input/dedupe records, canonical byte counts and all seven source hashes were validated before mutation. Founder retirement affects future launcher routing; it does not prove deletion or settlement of historical automation effects. No launcher, network, remote, SQL, workflow, predecessor, skill or acceptance mutation was performed.

## What changed

Only `candidate/scripts/test-ctrl003-postgres.mjs` differs from the original packaged candidate. The complete comparison retains all 66 unchanged source paths in `source-comparison.json`. The original runner is preserved in `original-test-ctrl003-postgres.mjs`; the exact change is `implementation.patch`.

Every current-runner psql and Docker invocation now writes directly to exclusive per-child `stdout.bin` and `stderr.bin` file descriptors. This removes the former 4 MiB maxBuffer failure and avoids asynchronous stream accumulation during execution. Per-child metadata records command/arguments, working directory, start/finish times, timeout, PID, exit status, signal/error, raw byte counts and SHA-256 hashes. Initial metadata is incomplete; completed metadata is written only after process close, descriptor sync/close and raw-file readback. Nonzero exits retain complete emitted bytes. Spawn errors, signals and timeouts remain incomplete and cannot satisfy expected SQL failure assertions.

Evidence defaults to `artifacts/ctrl003-process-output` beneath the runner root. `CTRL003_PROCESS_EVIDENCE_DIR` can choose the local destination. It must be retained by an independently reviewed future runtime route; this task does not configure hosted log transport or artifact upload. Console diagnostics may remain bounded because full raw streams are retained separately. Importing the runner exposes the helper for offline tests and does not execute database checks; runtime entry preserves all original target/version/source checks.

## Verification and preserved failures

- Reproduced old capture failure using a synthetic child with 5,243,017 bytes per stream: ENOBUFS, stdout stopped at 4,259,840 bytes, stderr empty. Full reproduction command, result and partial raw bytes are retained.
- Final offline regression suite: 13/13 pass. Covers >5 MiB on each stdout/stderr, nonzero exit with binary bytes, ENOENT, synchronous/asynchronous timeout with partial evidence, split UTF-8, concurrent/repeated distinct captures, invalid spawn option, destination setup failure, and import without database effects.
- Final CTRL-003 static validator and target-safety guard: pass. No assertion or validator/workflow allowlist weakened.
- Both predecessor target-safety guards: pass.
- Preserved initial implementation in `attempt-01-helper-paths/`: separate helper/tests caused CTRL-003 static rejection of two paths outside its frozen allowlist. Strategy revised to inline the helper in the already-authorized runner and keep tests in task-local evidence. The final check passes; the initial failure remains preserved.
- Predecessor static validators were also attempted and failed against the current CTRL-003-stage records: CTRL-001 expected CTRL-001 active state and prior digests; CTRL-002 expected its historical execution-2 repair state. Their complete outputs remain in checks 04/05. They were not edited or represented as passing. Final CTRL-003 validation independently checks the frozen predecessor source hashes.

## Limits

No actual PostgreSQL client/server, backup/restore, SQL regression, original R1 counterexample or database acceptance execution occurred. Independent source/test review is still required. The runtime route must retain raw files and bind their metadata alongside overall runner exit. Byte capture is exact for these directly invoked child processes; it is not arbitrary descendant-process containment. Timeouts kill the direct child with SIGKILL and retain incomplete evidence. Future process-tree support is outside this task. Raw output remains on disk, but existing SQL marker/fingerprint checks decode entire files after closure; memory use still scales with completed output size. Disk/read/metadata errors fail the run and must not be promoted to complete evidence. Unexpected process/host death leaves initial incomplete metadata rather than a complete receipt.
