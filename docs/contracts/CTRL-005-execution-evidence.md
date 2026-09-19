# CTRL-005 execution/evidence input validation

This first source slice is an inert validator, not an executor, control store, or atomic-PASS implementation. It preserves all accepted CTRL-001–004 files. [Issue #12](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/issues/12) is the task record; the [September 13 amendment](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/issues/9) governs process. The Operations Manual v2.0 sections “Atomic PASS”, “Build Action journal”, “Verifier independence”, and CTRL-005 govern the remaining capability.

## API and freeze order

```js
validateExecutionEvidence({
  contractBytes, expectedContractSha256, attempt,
  candidateManifest, expectedCandidateManifestSha256, candidateFiles,
  review, evidenceFiles
}, { executorPrincipalId, verifierPrincipalId })
```

1. Before implementation, the controller freezes requirements, mandatory test and criterion IDs, source scope and execution context in `contractBytes`, retaining its SHA-256 independently.
2. After implementation, before independent review, it freezes the complete candidate manifest and independently retains its SHA-256. Candidate files remain immutable throughout review. The manifest describes the entire submitted candidate scope, not just files an executor chooses to show.
3. An independent verifier retrieves the requirements, exact source and actual execution evidence. Its review binds the complete evidence descriptors, requirements and candidate. The trusted adapter supplies the executor/verifier IDs from authenticated principals; they must differ.
4. This function checks supplied bytes and relationships only. It neither runs tests nor establishes that a claimed PASS was observed. Authenticated review provenance and actual test execution remain caller/adapter obligations. Tests in this source use explicitly synthetic receipts, not database proof.

All object fields below are required and exclusive; unknown fields fail closed. `contractBytes`, `candidateManifest`, and `review` are Buffers containing canonical JSON: UTF-8 without BOM, whitespace or trailing newline; recursively sorted object keys; ordinary JSON arrays retain their order. Re-encoding must match the raw bytes exactly, rejecting duplicate keys and alternate numeric encodings. IDs use 1–128 ASCII characters matching `[A-Za-z0-9][A-Za-z0-9_.:@/-]*`. Git OIDs are 40 lowercase hex characters; SHA-256 is 64 lowercase hex characters. Byte counts are integers, not strings.

`context` fields: `taskId`, `taskVersion`, `attemptId`, `baseCommit`, `environment`, `wave`, `epoch`, `leaseId`, `fence`, `authorizationId`, `authorizationVersion`, `locks`. Version/wave/epoch/fence fields are positive safe integers. `locks` is a nonempty unique ID set. `attempt` contains those same fields plus `candidateCommit` and `candidateTree`. All context copies must agree. The frozen manifest hash binds the exact candidate references; this function does not fetch Git objects or authenticate a commit-to-tree relation.

Schemas:

| Payload | Exact fields |
| --- | --- |
| Contract | `schema: "VXA-EXECUTION-CONTRACT/v1"`, `context`, `sourceScope` (path set), `requiredTests` (ID set), `requiredCriteria` (ID set) |
| Candidate manifest | `schema: "VXA-CANDIDATE-MANIFEST/v1"`, `contractSha256`, `attempt`, `files` (descriptors) |
| Review | `schema: "VXA-INDEPENDENT-REVIEW/v1"`, `verdict: "PASS"`, `executorPrincipalId`, `verifierPrincipalId`, `attempt`, `contractSha256`, `candidateManifestSha256`, `evidenceManifest` (descriptors) |
| Evidence receipt | `schema: "VXA-EXECUTION-RECEIPT/v1"`, `kind: "test"` or `"criterion"`, `id`, `outcome: "PASS"`, `attempt`, `contractSha256`, `candidateManifestSha256` |
| Descriptor | `path`, `mode`, `size`, `sha256` |
| Supplied file | `path`, `mode`, `bytes` (actual Buffer) |

Each required test and criterion has exactly one JSON evidence receipt. No omitted, duplicate, skipped, unknown, non-PASS or extra receipt is admitted. A review cannot bind one receipt and submit different bytes. This bounded receipt schema is a closeout-input format, not a format for arbitrary raw runner logs; the later adapter must derive receipts from actual captured test outputs and preserve those full outputs and independent verification provenance. Passing labels alone must never authorize database closeout.

Candidate source bytes may be binary, including empty files. JSON evidence cannot be empty. Regular Git modes `100644` and `100755` are permitted; symlinks and submodules are not. Paths are relative ASCII `/`-separated components, containing letters, digits, `_`, `-`, `.`; no empty components, `.`, `..`, `.git`, trailing dots, Windows device names, case-fold collisions or file/directory collisions. Paths are at most 512 characters, 32 components, 128 characters per component. An ingestion adapter must reject actual symlinks before supplying bytes; a plain mode label cannot establish filesystem provenance.

Limits: 1 MiB per JSON payload; 8 MiB per candidate/evidence file; 32 MiB total separately for candidate files and evidence files; 1,024 files per set; 512 tests, criteria or locks per set; JSON depth 20, 20,000 values/keys and 8,192 characters per string. Budgets are checked before file snapshot allocation. SharedArrayBuffer-backed bytes are denied. Supported in-process inputs are ordinary data objects/arrays/Buffers, not executable hostile proxies or realm intrinsics modified by arbitrary code. Accessors and unexpected properties in input records are rejected.

Transport file arrays and semantic sets are order-independent; output is deterministic for semantically equivalent transports. Changing the frozen canonical contract/manifest bytes requires its independently retained hash to change and a new applicable review, even when only array order changes. Returned data is a deep-frozen copy, with no caller Buffer references.

## Result and remaining authority boundary

Success returns `status: "CLOSEOUT_INPUTS_VALIDATED"`, `atomicPass: false`, `authorityGranted: false`, `identityAuthenticated: false`, normalized `attempt`, contract/candidate/evidence-manifest hashes, principal labels and sorted validated test/criterion IDs. Failure throws `ERR_EXECUTION_EVIDENCE`, without returning any proposed closeout. No filesystem/process/network/database/state/dispatch effects occur; the only import is Node's built-in cryptographic hashing.

Supplied principal strings are not authentication. Frozen-hash provenance, live authorization/revocation/budget checks, current epoch/fences, database-time lease expiry, verified-candidate state, immutable evidence storage and authentic independent review must be enforced by the trusted integration. A successful return must not set task state, release ownership, consume grants, publish an event or be relabeled atomic PASS.

CTRL-002 already supplies the atomic evidence/PASS/task-lock release/Current State invalidation/event/outbox transaction and replay checks. CTRL-003 coordinator leases have a separate release lifecycle and planned-task version checks. CTRL-004 supplies action authority. The next SQL bridge must reconcile that live-coordinator-lease seam without rebuilding these accepted controls; enforce the six-stage action journal; prove a single transaction's all-or-nothing evidence/PASS/coordinator-lease and lock release/invalidation/outbox; and test idempotent correct-successor consumption, false claims, interrupted transactions, stale/wrong successors and verifier mutation. No such PostgreSQL proof is claimed here.

## Reproduction

Node 24, no dependency installation:

```sh
node --check build-os/execution-evidence.mjs
node --test tests/build-os/execution-evidence.test.mjs
```

The suite covers exact byte/hash and context bindings, independent labels, full required receipt coverage, invalid/corrupt/noncanonical JSON, contradictions, unsafe paths/modes, scalar/size limits, post-freeze mutation, deterministic ordering, and immutable outputs. It is synthetic source evidence only; independent exact-source review remains required before publication, and full CTRL-005 acceptance remains pending SQL integration and runtime proof.
