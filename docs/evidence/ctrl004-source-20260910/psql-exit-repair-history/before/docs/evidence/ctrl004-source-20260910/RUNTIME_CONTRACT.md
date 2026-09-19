# Separately authorized CTRL004 runtime interface

Source-only status: NOT YET EXECUTED. No current SQL authority. `scripts/test-ctrl004-postgres.mjs` and the adjacent `.yml.txt` are complete candidates for a later founder-returned release. Do not activate them under the source grant. PR5 stays unchanged, draft/open/unmerged at f6ef6f09f76fc6a519ac30f6d774043c0887d4de. Supabase/database schema adoption remains unverified and no provider action is introduced.

## Exact future activation

The successor first binds the independently audited source commit/tree and complete sorted source-file manifest. A new draft PR numbered greater than 5 must have base `fix/ctrl003-r1-manual-runtime-20260909` at accepted f6ef6f09f76fc6a519ac30f6d774043c0887d4de, same repository on both sides, and a separately named exact head branch. Do not edit an existing PR or accepted base. Create the PR against the frozen source before the activation update; its `opened` event cannot run this synchronize-only job.

The sole activation file is `.github/workflows/ctrl004.yml`, copied byte-for-byte from `ctrl004-workflow.yml.txt` except these three unique substitutions:

| Inert text | Future replacement |
|---|---|
| `github.event.pull_request.number == 0` | the admitted new PR number, integer > 5 |
| `CTRL004_AUTHORIZATION_ID: 'NO_RUNTIME_AUTHORITY'` | exact separate VXA-AUTH-CTRL004-RUNTIME-* ID |
| `CTRL004_MAX_GITHUB_READS: '0'` | exact decimal allocation 1..2000 matching grant |

No other audited source file may change. Preserve LF, UTF-8, whitespace and final newline outside those substitutions. The future activation commit descends from the audited source. Its complete tree, parent, sole-file diff and workflow bytes must be read back before the permitted head ref update. No mutable approval JSON, source-only grant-file shortcut, clock override, dispatch trigger, broad event filter, remote provider, artifact service, cache or service container is added.

The unique founder grant comment is created/read back on that future PR after the detached activation head/tree and workflow hash are known and before the one permitted synchronize. It binds the external immutable comment to final source identities without a commit-hash self-reference. A matching revocation comment can deny the next affected operation. Source code never writes comments or remote consumption state.

The returned successor must authorize exactly one synchronize of that PR/head, no re-run, no subsequent ref update, no repeated advance back to the same head, no automatic repair run, and no cancellation while cleanup evidence is required. `hosted_invocations:1` is the Controller's explicit one-run budget; the read-only runner rejects run_attempt > 1 but has no remote single-use consumption write. The Controller must reconcile the exact run/job identity before any further action and preserve failed consumption. This limitation must remain explicit in the successor.

## Runtime-grant comment schema

The complete comment body is one canonical JSON object: recursively sorted object keys, compact separators, UTF-8, no code fence, prefix, suffix or trailing newline. Duplicate keys and noncanonical bytes reject. The closed key set is exported as GRANT_KEYS in `ctrl004-runtime-contract.mjs`; every field is required:

| Fields | Required values/meaning |
|---|---|
| schema | CTRL004-RUNTIME-GRANT/v1 |
| authorization_id, version | exact workflow authorization ID matching `^VXA-AUTH-CTRL004-RUNTIME-[A-Z0-9-]+$`; integer 1 |
| command_id | `^VXA-CMD-CTRL004-RUNTIME-[A-Z0-9-]+$` |
| repository, repository_id | farazmunirgohar-vxa/Veroxa-2.2; integer 1353041974 |
| pr | exact future integer > 5 |
| head, tree | exact 40-hex activation commit and tree |
| source_commit, source_tree | exact 40-hex independently audited CTRL004 source commit and tree |
| source_manifest_sha256 | SHA256 of canonical sorted array of `{path,bytes,sha256}` for every audited source file, no final newline |
| workflow_sha256 | SHA256 of exact activated YAML bytes |
| base_ref, base_sha | fix/ctrl003-r1-manual-runtime-20260909; f6ef6f09f76fc6a519ac30f6d774043c0887d4de |
| head_ref | exact new runtime PR head branch |
| event, run_attempt | synchronize; integer 1 |
| admitted_at, expires_at | strict UTC strings YYYY-MM-DDTHH:mm:ssZ or YYYY-MM-DDTHH:mm:ss.SSSZ; years 0001–9999, valid calendar dates, seconds or exact milliseconds; admitted_at <= current time < expires_at; no extension |
| max_job_ms | integer 180000..1200000; actual job/deadline can be tighter |
| max_command_ms | integer 1000..180000; individual commands have lower fixed maxima |
| max_github_reads | integer 1..2000 equal to workflow allocation; allocate the documented worst case to permit a full run |
| sql_allowed, status | Boolean true; active |
| hosted_invocations, external_spend_usd | integer 1; number 0 |
| postgres_image | postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4 |
| node_version | 24.19.0 |

Both time fields reject numbers, NULL, coercible objects, natural language, missing zones, offsets (including +00:00), whitespace, lowercase t/z, invalid calendar dates/times, year 0000/expanded years and fractional precision other than exactly three digits. Microseconds are rejected instead of truncated. The parsed UTC value must round-trip to the same supplied fields; leap days follow the actual Gregorian calendar. Equality at admission is allowed and equality at expiry denies. Comparison clocks must be finite integer milliseconds. Generate future grant timestamps with Date.toISOString() or an equivalent exact millisecond UTC serializer.

A revocation is exactly canonical `{"schema":"CTRL004-RUNTIME-REVOCATION/v1","authorization_id":<same ID>,"version":1,"head":<same head>,"reason_sha256":<64 lowercase hex>}`, with keys sorted before posting. Any matching authenticated revocation denies. Duplicate grants, ambiguous/malformed matching authority, changed comment bytes, edited comments, unknown matching schemas, invalid identities, insufficient time, stale source, missing pages or exhausted reads fail closed. Authorization comment author must be GitHub user ID 287048686 and login farazmunirgohar-vxa. The immutable comment ID must target exactly that repository/PR; created_at must equal updated_at and not be future-dated. The entire active grant is unique, not merely the first matching comment.

At each boundary the adapter performs GET `/repos/farazmunirgohar-vxa/Veroxa-2.2/pulls/<pr>` followed by all issue-comment pages at 100/page. It compares both the original synchronize event and the current live PR: same repository IDs/names, exact head/ref/base/ref, open, draft, after=head, event type and attempt. Comment pagination allows at most ten pages and requires a final short page, so at most 999 total comments can be admitted. A full tenth page denies; no partial grant search is sufficient. Each request reserves a unique local receipt slot before the call, including failed or incomplete requests. No retry hides a consumed slot.

## Environment, deadlines and permissions

Only the live CLI path imports the HTTPS adapter. `--self-test-target-safety` imports a pure local synthetic contract; neither clock injection nor fixture data can authorize SQL/Docker. There is no local grant-file option.

The live runner requires exact Node 24.19.0 and `CTRL004_LIVE_RUNTIME=YES`; `CTRL004_AUTHORIZATION_ID`; `CTRL004_MAX_GITHUB_READS`; `EXPECTED_HEAD_SHA`; absolute fresh `CTRL004_RUNTIME_EVIDENCE_DIR`; GitHub's GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT; a read-only GITHUB_TOKEN; and `CTRL004_JOB_DEADLINE_EPOCH_MS` established by the first workflow step. Internal child fields are derived only after admission: admitted body SHA and work deadline. PG* and NODE_OPTIONS are cleared before the fixed loopback configuration is installed. Token material is never an argument or evidence field.

Workflow permissions are exactly `contents: read`, `issues: read`, `pull-requests: read`; no write scopes. Hosted runner is standard ubuntu-24.04; checkout/setup-node actions retain their exact inherited commits, checkout disables persisted credentials and fetches full history. The sole PostgreSQL container uses the pinned image, loopback 127.0.0.1:5432, synthetic database ctrl003_ci and trust authentication only inside this disposable proof. It starts only after live admission and source checks. No self-hosted runner, Supabase connection or production connection is accepted by this fixed runner.

Workflow timeout is 20 minutes. The first step establishes an 18-minute absolute deadline; runner hard end is the minimum of that deadline, grant expiry and admission plus max_job_ms. Work stops 120 seconds before hard end, with a monotonic timer as an additional bound. Authority is re-read before each protected SQL/Docker command; each simultaneous pair has one immediately preceding fresh batch. Inherited runners are wrapped before their native subprocess references are captured, including their direct-file-descriptor paths. Cleanup removal/absence is explicitly reserved containment after revocation/expiry of work and must finish before hard end. It grants no new work. Transport must also finish before hard end.

## Closed operations and read budget

`ctrl004-operations.mjs` independently reconstructs exact command paths/arguments, source hashes, statuses, markers, SQLSTATE, output meanings, race overlap, cleanup and command counts; the runner's phase journal cannot define what counts as success. All 28 phases in PHASES are mandatory and ordered. Source verification additionally requires N+8 exact Git/Node operations for N audited source files.

| Operation family | Node payloads | psql | Docker | Payload total |
|---|---:|---:|---:|---:|
| unchanged CTRL001 suite | 1 | 21 | 8 | 30 |
| unchanged CTRL002 suite | 1 | 12 | 0 | 13 |
| unchanged CTRL003 suite | 1 | 33 | 9 | 43 |
| new CTRL004 SQL, including three two-session pairs | 0 | 22 | 0 | 22 |
| new startup, backup/restore and cleanup | 0 | 0 | 12..41 | 12..41 |
| source verification | N+8 Git/Node operations | 0 | 0 | N+8 |

Readiness is 1..30 checks, the only variable payload count. There are 112..141 authority batches: admission 1, predecessors 83, startup 4..33, individual new SQL 16, paired new SQL boundaries 3, backup/restore 5. Cleanup has three containment commands without renewed work authority. Each batch is 1 live PR GET plus 1..10 comment GETs, giving 224..1551 GitHub GETs for a successful full proof. Hard cap is 2000, but a lower grant allocation always wins and may make completion infeasible. Request failures are retained and terminate affected execution; there is no automatic retry loop. Total full subprocess captures are N+240..N+298, including captured authority child processes. Git read operations, local process calls and log reads do not consume this adapter's GitHub REST-read allocation; future Controller reads require their own successor budget.

## Expected evidence inventory and handoff

The pristine evidence directory contains identity.json (grant receipt, exact run/attempt/root and deadlines), event.json, plan.json, phases.json, source-manifest.json, budget-race.json, consent-race.json, revocation-race.json, cleanup.json and result.json. `authority-reads/00001.json` onward contains every reserved request's URL, page/kind/batch ID, timestamps, HTTP status, complete raw response, byte count and SHA256, including failures. COMPLETE requires no empty/incomplete slots and exact per-batch PR/comment pagination.

`commands/` and each of `test-postgres.mjs/`, `test-ctrl002-postgres.mjs/`, `test-ctrl003-postgres.mjs/` contain closed capture inventories and a unique subdirectory per invocation. Every capture has metadata.json, stdout.bin and stderr.bin; metadata binds command, exact arguments, cwd, environment digest, input identity, start/end, timeout/kill signal, exit/signal/errors, byte lengths and hashes. Full failed assertions and expected failing commands are retained; terminal markers alone never substitute. Phase capture_paths must cover all metadata exactly once. Authority child captures bind every raw request batch and precede or enclose each guarded native boundary.

Mandatory operation output includes exact source identities and clean status; pinned image digest/server version; all three unchanged predecessor suite semantics; failed-install SQLSTATE 22012/division by zero; rollback absence; successful install; equal no-op fingerprints; checksum conflict; synthetic setup and actual-login forgery; adversarial completion; all three race overlaps/assertions; bounded dump byte count (<=16 MiB)/SHA; restore and catalog readback; equal backup/restore fingerprints; exact container-present ID, forced removal ID, and empty final ID inspection. No dump binary is exported; the ephemeral dump remains within the disposable container until removal. Same-cluster recovery is the bounded proof.

Fingerprint consumers use one shared pure parser on complete stdout, splitting only LF/CRLF lines. Every line containing `ctrl004-fingerprint` anywhere, including mixed-case, embedded, prefixed, suffixed or Unicode-padded forms, is a candidate; exactly one candidate is permitted. Its entire line must consist of only optional ASCII space/tab alignment padding, the exact lowercase `ctrl004-fingerprint:` prefix, exactly 64 lowercase hexadecimal digest characters, and optional ASCII space/tab padding. Bare CR, nontext input, missing, malformed, wrong-length, nonhex/uppercase, split, duplicate and ambiguous markers reject, including a valid marker accompanied by any malformed marker-bearing line. A separate denial-only scan removes ECMAScript whitespace from a temporary string and counts case-insensitive marker names. Exactly one must remain, so marker-name fragments separated by LF/CRLF, ASCII-aligned continuation, multiple line breaks, or other whitespace cannot hide alongside one valid marker. This scan never supplies an accepted value: acceptance still requires the original complete single line and exact ASCII-only padding rule. Saved stdout is never rewritten or normalized. The SQL digest computation, operation inventory and exact no-op/backup-restore equality remain unchanged. The preserved failed runtime remains FAILED; this parser repair is only an unexecuted source candidate.

Transport uses the inherited lossless VXA_EVIDENCE_BEGIN/MANIFEST/CHUNK/END framing, per-file gzip/base64 with exact raw/encoded lengths and hashes, sorted manifest, complete offsets and 32 MiB aggregate raw bound. No ZIP, Actions artifact, cache or public URL is used. Capture stdout/stderr remain lossless within that bound; overflow is a retained failure, never truncation presented as success. `node scripts/test-ctrl004-postgres.mjs --decode <full-log-file> <fresh-destination>` verifies framing, safe paths, hashes, inventories, closed operations and proof completeness. Failed runs decode only as PRESERVED_FAILURE_NOT_COMPLETE_PROOF. The final live result is RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION with task_state_claim NONE. It cannot assert CTRL004 PASS; a separate independent verifier and authorized acceptance are later work.
