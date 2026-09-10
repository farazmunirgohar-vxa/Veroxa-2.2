# Source handoff and finding-to-regression record

CTRL004 remains IMPLEMENTED_AWAITING_ACCEPTANCE; runtime NOT YET EXECUTED; Gate 1 3/8; task_state_claim NONE. The sole implementation worker prepares this source and reports test evidence. The worker does not audit or approve its own candidate. Controller owns detached publication, separate candidate audit, evidence saving/readback and the separately reviewed runtime successor.

The accepted source is f6ef6f09f76fc6a519ac30f6d774043c0887d4de, tree c44ccc3680b362242c66ac32e81deacf5c7f0b21, parent 0a59d3386000fedf0380e2ea3ec46f04ec9fb4fa. `PREDECESSOR_INVENTORY.json` binds all 143 accepted blobs. All predecessor database files, validators, runtime tests, CI modules, workflows, dependencies, lockfile, historical evidence and task PASS records remain byte-identical. The nine allowed forward routing files were copied exactly to history/ before changing their current projection; their hashes are in HISTORY_MANIFEST. The only package change registers four dependency-free CTRL004 scripts and preserves every existing script/field/dependency. No runnable CTRL004 YAML exists in this candidate.

The accepted CTRL003 comment is 5611762607 on PR5; its exact API/readback manifests are adjacent. It reconciles stale 2/8 source routing to accepted CTRL001/002/003 and 3/8. This is the explicitly authorized manual bootstrap record, not deployed control-store adoption or CTRL005 acceptance. New routes retire Prompt Launcher and retain founder manual return. Supabase project metadata verification is distinct from unverified schema/provider adoption; free preference does not authorize capacity changes.

## Inherited workflow audit

Every active workflow is inventoried and preserved byte-for-byte. All use only pull_request triggers; none uses push, workflow_dispatch, repository_dispatch, schedule or pull_request_target.

| Workflow | Allowed PR event/base | Fixed job identity |
|---|---|---|
| ctrl001.yml | opened/synchronize/reopened; base Veroxa | PR1, draft, same repo, head build/gate1-ctrl-001 |
| ctrl002.yml | opened/synchronize/reopened; base build/gate1-ctrl-001 | PR2, draft, same repo, head build/gate1-ctrl-002, exact base |
| ctrl003.yml | opened/synchronize/reopened; base build/gate1-ctrl-002 | PR3, draft, same repo, head build/gate1-ctrl-003, exact base |
| ctrl003-r1.yml | synchronize; base build/gate1-ctrl-003 | PR5, draft/open, attempt1, same exact repo, head fix/ctrl003-r1-manual-runtime-20260909, base SHA d3b85935878bb884185bc01234ed92aeaf8f9621, after=head |

Their path filters are directly inspected source, not a claim that a docs-only push is harmless: PR filtering uses cumulative diffs. Detached blob/tree/commit creation updates no ref and generates no pull-request event; therefore it cannot satisfy any inherited trigger. This source grant permits detached objects only and no branch/PR/ref/workflow activation. The proposed later PR base fix/ctrl003-r1-manual-runtime-20260909 matches none of the inherited base filters, and its number >5 matches none of their fixed jobs. PR3/4/5 remain frozen as required. The only future workflow is complete inert text with impossible PR0 and absent runtime authority; its three allowed activation substitutions are specified in RUNTIME_CONTRACT.md.

## Findings, fixes and detecting regressions

| Finding or risk | Source strategy | Detecting evidence | Disposition |
|---|---|---|---|
| Dispatch001 bound a live budget journal that Controller subsequently updated | Stopped source writes; Controller issued dispatch002 bound to immutable budget-snapshot.json; helper recomputed input/dedupe and all file digests | analysis/implementer-001/binding-mismatch-001.json and implementer-002/binding-validation.json | Initial rejection preserved; same authority/expiry/context, no scope extension |
| Caller issuer strings or SET ROLE could be mistaken for authentication | Actual session_user + protected LOGIN OID/name mapping; separate issuer/actor/attestor APIs; isolated guardian | SQL predicate mutations; real-login principal forgery and invoker support-row SQL fixtures | Source implemented; SQL not executed |
| Issuer self-attestation could waive mandatory gates | Independent attestor principal, four exact Boolean gates, immutable versions | Mutation replacing attestor with issuer is detected; issuer denied attestation, stale/false conditions SQL | Source implemented; SQL not executed |
| Settled decision replay could return the old active reservation response | Before replay return, reject any existing settlement; preserve exact unsettled read-only replay | Command007 intentionally exposed active vs condition_failed failure; command008 and final suites pass; pre-fix source/test preserved in implementation-history/settled-replay | One repair strategy; failure not relabeled |
| Predecessor task/dependency versions could change during an action boundary | Existing program then coordinator-wave then sorted task locks precede action authorization lock; fresh READ COMMITTED checks | Removal/change of program/task lock predicates is detected; all predecessor sources remain exact | Source implemented; runtime concurrency remains unexecuted |
| Incomplete or malformed authority search could admit a stale grant | Complete bounded comment pages, live PR and original-event checks, unique canonical founder grant, revocation on each protected boundary | 89 pure boundary checks include missing fields, wrong source/author/event, expiry equality, duplicate/edited/revoked/malformed grant, page omission and phase omission | No live API/SQL calls in synthetic path |
| Runtime journal could claim completion after a skipped/changed command or cleanup | Independent closed operation code verifies exact invocations, outputs, statuses, overlap, raw streams and cleanup | New operation tests delete commands, alter args/status/completeness/output across every new SQL/race/backup/restore/cleanup phase | Synthetic checks pass; runtime unexecuted |
| Command006 historical tests lacked original Git objects locally | Controller restored exact read-only historical objects and original commit metadata; no test/source changed | Command006 retained: 59/63 pass, 4 environment failures; command011 unchanged suite:63/63 pass; restoration-receipt.json binds recovered Git objects | Environment repaired by exact evidence recovery |
| Command013's negative operation fixture changed stdout although a SQL error predicate reads stderr | Correct the adversarial fixture to corrupt both streams; preserve the pre-correction fixture | Command013 failure and implementation-history/operation-fixture-before-fix.mjs; command014:12/12 pass | Test-fixture correction, acceptance semantics unchanged |

No unsupported claim is promoted to PASS. The final command ledger contains full command/cwd/start/end/stdout/stderr/status/byte counts/hashes. Evidence commands 001..005 are initial source/synthetic/guard/historical checks; 006 and 007 retain failures; 008 settled-replay repair; 009 exact Node; 010 unchanged lossless output tests (13/13); 011 unchanged predecessor offline suite (63/63); 012 intermediate synthetic; 013 negative-fixture failure; 014 corrected synthetic (12/12, including 89 boundary assertions); 015 intermediate static validation. Later final check records are appended rather than replacing these. The complete ledger and raw output are delivered in the worker STAFF result evidence bundle, not rewritten into historical files.

## Acceptance mapping and handoff

| Frozen criterion | Prepared implementation/proof |
|---|---|
| AC01, AC11 | closed registry and exact schemas; SQL denied-name/field corpus; source/model mutation tests |
| AC02, AC10 | principal isolation, least privilege, catalog flags/ACL/policy checks, actual-login and support-row forgery |
| AC03, AC04 | exact coordinator/epoch/source binding, program/wave/task lock order, real database clock and revocation race |
| AC05 | separate attestor and four mandatory current-version gates |
| AC06, AC07 | shared version budget, fixed cost, one-use exact consent, separate-session contention |
| AC08, AC09 | unsettled replay conservation, explicit settlement/cancellation, per-denial complete ordinary-table snapshot |
| AC12 | failure rollback/absence, install, no-op fingerprints, checksum conflict, same-cluster dump/restore |
| AC13 | 143-file immutable source comparison; historical validator on accepted snapshot; unchanged 63-test suite and13 output tests; unchanged future predecessor SQL suites |
| AC14 | inert workflow, inherited-trigger analysis, source/grant/pagination guards, exact closed operation/evidence protocol |
| AC15 | preserved forward history, accepted3/8, awaiting acceptance and no task claim |
| AC16 | source-only command record and no provider/action adapter; separate future admission required |

All AC01..AC16 runtime_status values remain NOT_YET_EXECUTED in the original matrix. The worker's evidence is an implementation handoff, not independent audit. A separate auditor must read the exact final detached commit/tree, full source diff, governing contracts and complete failures. Any changed source needs a distinct repair dispatch and renewed audit. A later runtime release must bind the accepted source audit, actual activation source, exact grant/PR/event/head/pins/expiry, read budget, lossless evidence, cleanup and independent final verification. No CTRL005 work is started here.
