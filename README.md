# Veroxa 2.2 Gate 1 — CTRL-001 and CTRL-002 PASS / CTRL-003 authorization -011 recovery candidate

This stacked packet preserves the exact independently verified CTRL-001
control-store foundation and CTRL-002 finite Program-and-DAG control plane,
then adds the bounded CTRL-003 Coordinator Safety packet. It is intentionally
limited to Build-control source, disposable PostgreSQL 17.11 databases, tests,
and one new narrowly authorized PR-bound CI workflow. It does not create
Product OS tables, import old Veroxa code, connect providers, touch production,
deploy, publish, authorize paid spend, or admit restaurant/tenant data.

CTRL-001 is frozen PASS at commit `4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f`
and tree `fcb77bd2d32a22935201c9f3f27aec4017dbe532`, with successful workflow
run/job `33583027916 / 100101183541` and independent PASS comment `5503472695`.
PR #1 remains open, draft, unmerged, and source-unchanged.

CTRL-002 is frozen verified PASS at commit
`20a8647a942d6a02aa2b99e506374f27da1b6d37`, tree
`ff485db6272507fba89ab452bde9102d23fa0b4d`, and parent
`d14c55b5709827d812ca8c05f6ff41d7fdf1c455`, with source bundle
`dc262db6d69b47f54c74e1be71586081d5b8b95053caf183119053aa3e6307ae`,
successful run/job `33717824464 / 100530612835`, independent-verifier PASS
comment `5520921387`, and terminal checkpoint `5520931677`. PR #2 remains
open, draft, unmerged, and source-frozen.

CTRL-003 substantive source is read-back-bound to commit
`d80294100278f047e4b2674d8d778bb95c7635e1`, tree
`bd907ae5af326fb331407241c2bbbc0684917774`, parent
`20a8647a942d6a02aa2b99e506374f27da1b6d37`, and preactivation source bundle
`c710539d85cb4874a4ec90815e210c3aaaae7d2115e560f6ca500e54106ffbf4`.
Draft PR #3 was read back open, draft, unmerged, same-repository, and stacked
onto `build/gate1-ctrl-002`. Run/job `33729175132 / 100564965675` passed every
static, guard, CTRL-001, and CTRL-002 stage, then failed before migration 003
because the new runner falsely required a major-17 host `psql` client. Ordinary
repair 1 removed that fingerprint. Run/job `33730012470 / 100567549563` then
proved exact PostgreSQL 17.11 and advanced through rollback and migration
application before failing with SQLSTATE `42601` at the bootstrap readback:
psql cannot substitute a variable inside a dollar-quoted `DO` body. Ordinary
repair 2 resolves the checksum through top-level psql flow and adds a static
regression forbidding that construct. Run/job `33731229847 / 100571400518`
removed both earlier fingerprints, passed bootstrap, and entered coordinator
behavior before failing with SQLSTATE `42702`: the task-lease function's local
`claim` variable collided with two unqualified lock-query aliases. Ordinary
repair 3 qualifies both aliases and adds positive behavioral plus static
collision regressions without changing serialization semantics. The required
full local audit also made every expected-failure race session emit
SQLSTATE-qualified diagnostics and added a static guard for that contract. No
CTRL-003 PASS is claimed.

Audited run 4 removed every earlier fingerprint and completed the full
single-session coordinator proof plus the leader, task-lease, and overlap
races. It then exposed an append-only lease-history conflict: the implementation
correctly preserved an expired task attempt and issued a newer fence, but a
unique task/attempt/generation index rejected the replacement lease with
SQLSTATE `23505`. Ordinary repair 4 replaced that incompatible uniqueness rule
with a non-unique history index and proved same-attempt supersession plus the
strictly newer fence. Run 5 removed every earlier fingerprint and then passed
the complete behavior, concurrency, pause/resume, ACL, dump, restore, and
restored-readback proof. Only the final source-versus-restored catalog/data
fingerprint differed because ACL semantic sets were serialized as
order-sensitive raw arrays. Ordinary repair 5 canonicalized complete effective
privilege tuples and directly related set-valued catalog inputs, emitted bounded
per-section mismatch diagnostics, added exact global default-deny and
schema/fence coverage, and round-tripped database-local defaults through a full
disposable-database archive while leaving coordinator runtime semantics
unchanged.

Run 6 used commit `ec7ae4fdd960d7939c92c1f195b04802f2b103de`, tree
`bef27fc5bfd54482346b96b353d3114e3838652b`, parent
`18d67223059b88204bd7e7be59b973175f200ca2`, source bundle
`b88997c33bde8e3af022ffe59dfde3214ff48d87c999b6072d71b67e76d38970`, and
run/job `33739818093 / 100598845832`. It passed exact checkout, dependency
installation, static and frozen-surface validation, target safeguards, and the
complete CTRL-001 and CTRL-002 PostgreSQL proofs, then failed in the CTRL-003
catalog-fingerprint proof with `ACL arrays must be one-dimensional`. It retained
zero artifacts. Exact source review proved that index relkind `i` reached the
invalid ACL fallback; the terminal note's view diagnosis was incorrect because
view and materialized-view relkinds were already mapped to the table/view ACL
default. Authorization -010 is therefore closed with all six executions used.

Under authorization -011, forward-only repair 6 enumerates all relation kinds
encountered by the synthetic proof, applies exact effective defaults only to
ACL-bearing kinds, returns a deterministic empty JSON privilege set for
ACL-inapplicable kinds, and statically rejects a zero-dimensional ACL fallback
at any `aclexplode` boundary. This source is locally clear only. The next exact
detached candidate requires a fresh independent candidate-bound read-only audit
before the branch can advance and the first of at most three new PR #3-bound
executions may begin. No CTRL-003 PASS or verifier decision is claimed.

## CTRL-003 outcome

Migration 003 adds guardian-owned coordinator admissions, runtime generations,
database-time leases, canonical lock claims, monotonic fencing tokens,
heartbeats, durable checkpoints, and DRAIN/FENCE pause state. Acquisition and
every later mutation bind the exact Program, frozen wave, task head, attempt,
dependency state, admitted authorization version, lock-set digest, runtime
generation, lease, fence, idempotency identity, and database time. Equality at
expiry is expired, and late or contradictory mutations fail closed.

Default concurrency remains one. Concurrency above one requires an explicit
frozen-wave budget and pairwise-disjoint canonical locks; the real
`WAVE-G1-001` budget is unchanged, so the parallel regression uses a separate
synthetic wave. Shared migrations, release paths, external idempotency domains,
overlapping mutable files, and Build OS self-change remain serialized.

DRAIN stops new claims and permits only the already-running safe step to reach
a durable checkpoint. FENCE blocks before the next mutation or external side
effect and preserves the last safe checkpoint. RESUME is a new acquisition,
not in-memory continuation: it requires reconciled effects and fresh baseline,
authorization, revocation, dependency, compatibility, task-head, and budget
checks, then mints a newer runtime generation, lease, and fence. Crash/orphan
handling is limited to these coordinator primitives; generalized recovery and
external-effect reconciliation remain CTRL-006 scope.

## Outcome

The migration creates eight governing record kinds: Program, Gate,
Requirement, Architecture Contract, Current State, Evidence, Authorization,
and Decision. A stable logical identity points to immutable, exactly ordered
versions. Every governing version carries a typed owner, two timestamps,
constrained status, explicit supersession, a kind-allowlisted payload, and a
database-computed SHA-256 digest over the full stored record. Version 2 and
later also bind the predecessor's full-record digest. A separate payload digest
supports payload-only comparison. The read-only `record_history` view derives
the forward `superseded_by_version` edge without rewriting prior rows.

Every admitted record version also creates, in the same database transaction,
one deterministic immutable row in `control_events` and one one-to-one pending
row in `outbox_events`. The event binds the exact record hash, aggregate
sequence, predecessor event and hash, correlation ID, and idempotency key. The
outbox binds that event without copying the governing payload. CTRL-001 grants
no delivery, claim, retry, dispatcher, provider, or Product OS authority; the
outbox is read-only evidence until a later contract explicitly authorizes more.

The runtime writer has no direct table mutation privilege. The control plane
defines two narrow `SECURITY DEFINER` functions with fixed search paths:

- `build_control.register_owner(...)` — identity-administrator only
- `build_control.append_record(...)` — defined for disposable tests, but not
  granted to a runtime role in CTRL-001

The owner, identity administrator, reader, and writer are separate hardened
`NOLOGIN NOINHERIT` roles with no role memberships. The owner owns the schema
and tables but is not a runtime identity. The identity administrator alone may
register a typed owner and bind it to an existing database principal. The
writer receives read access only; it cannot append a governing record or
register a founder or other owner identity. `PUBLIC` and, when
present, `anon`, `authenticated`, and `service_role` receive no schema, table,
sequence, or function access.

## Important boundaries

- The tables are append-only. `UPDATE`, `DELETE`, and `TRUNCATE` are rejected.
- Event and outbox identities are database-derived and unique; a rejected,
  duplicate, losing-concurrency, or rolled-back record append cannot leave an
  event or outbox row.
- A governing CTRL-001 record begins at version 1. Every CTRL-002 task begins
  at version 1 in `planned` state only; PASSED, other terminal, or
  evidence-admission states require an authorized later atomic transition.
  Every later version must be exactly `n + 1` and explicitly supersede `n`
  under a per-record transaction advisory lock.
- Foreign keys use `RESTRICT`; there are no cascade deletes.
- Payload keys are allowlisted by record kind. Nested permissions are
  non-empty string maps; Current State observed identities and authorization
  limits/conditions are non-empty scalar maps; Evidence source references have
  one exact bounded shape; and Decision alternatives/impacts are string arrays.
  Nested secret-field and Product identifier names are rejected after
  case/punctuation normalization.
- Common live-token, private-key, bearer-token, credential-in-URL, and secret
  assignment patterns are rejected.
- The schema has no tenant, restaurant, customer, menu, media, password, token,
  key, or secret-value columns.
- Action-time authorization enforcement is deliberately not claimed here; that
  belongs to CTRL-004. CTRL-001 stores the immutable authorization foundation.
- No runtime role can append records yet. The append function additionally
  requires the session's database principal to match the registered typed
  owner and rejects authoritative terminal states. This prevents a generic
  writer from forging owner attribution, PASS/verified state, or active
  authority before later verifier and action-time contracts exist.

CTRL-002 adds immutable finite Program, Gate, active wave/control epoch, Task,
dependency, and gate-exit coverage records. Any historical active/frozen wave
version is a permanent freeze fact: the same wave can never return to draft or
unfrozen state, and its task, dependency, gate, exit-criterion, and coverage
graph cannot reopen after terminal supersession. Later compilation requires a
new wave identity and strictly newer control epoch. One deterministic total
order projects the eligible set and primary next task. Dependency and coverage
admission, wave activation, eligibility, and closeout all require complete
current task-version heads; a missing predecessor is unsatisfied rather than
silently removed by a join. There is no bootstrap PASS exception. A hardened
`NOLOGIN NOINHERIT` guardian owns every PASS-bearing table, invariant, view,
and closeout function, plus the inherited owner, identity, record-version,
control-event, outbox, enum, validator, and trusted-projection chain; the
ordinary build owner cannot assume that role,
disable its triggers, hide or erase a later authorization or Current State
version, or insert a PASS seal or supporting row. Identity-admin
must first admit one exact, one-use authorization binding covering the
authorization identity and semantic version, immutable candidate and successor
versions, commit/tree/run/job/verifier evidence, candidate digest, and exact
Current State identity/version/hash. Mutual deferred foreign keys and deferred
whole-bundle constraint triggers make PASSED unrepresentable without the same
canonical closeout, evidence, complete nonempty lock release set, Current State
invalidation, neutral transition event/outbox, and an immutable exact
successor-eligibility-at-closeout result. That result may be false for fan-in or
a future `eligible_after`; live eligibility still consumes only complete bundles.
Direct owner writes, malformed or legacy PASS rows, component omissions,
ordinary and `BOOT-*` routes, contradictory replay, and stale epochs fail closed;
exact replay preserves its historical result and remains idempotent.

`record_identities` are immutable logical handles, not mutable governing
versions. The acceptance fields (version, owner, timestamps, status, and
supersession) live on every row in `record_versions`.

## Files

- `db/migrations/001_build_control_ctrl001.sql` — PostgreSQL 17 schema,
  validation, append APIs, grants, ownership, and immutability controls.
- `db/bootstrap/bootstrap_ctrl001.psql` — checksum-bound, advisory-locked,
  transactional first apply and same-checksum no-op rerun.
- `db/tests/001_ctrl001.sql` — eight-kind schema/unit/permission/abuse/readback
  tests in a rolled-back transaction, including independent record/event/outbox
  hash recomputation, idempotency, atomic rollback, rejection, ACL, mutation,
  and forward-supersession readback.
- `db/tests/concurrency_*.sql` — fixed SQL for the two-session one-winner proof.
- `db/tests/backup_restore_readback.sql` — restored PostgreSQL 17 ownership,
  ACL, trigger, record/event/outbox, and hash proof.
- `scripts/validate.mjs` — Node 24, no-dependency source/supply-chain validator.
- `scripts/test-postgres.mjs` — shell-free argument-array orchestration for
  failed first apply, rollback, concurrent bootstrap, rerun, SQL tests,
  concurrent append, and an in-service PostgreSQL 17 dump/restore proof.
- `ci/drafts/ctrl001.github-actions.yml` — preserved inactive precursor.
- `.github/workflows/ctrl001.yml` — frozen byte-identical CTRL-001 workflow,
  gated only to draft PR #1 and `build/gate1-ctrl-001`.
- `db/migrations/002_build_control_program_dag.sql` and
  `db/bootstrap/bootstrap_ctrl002.psql` — forward-only finite Program-and-DAG
  schema plus checksum-bound transactional bootstrap.
- `db/tests/002_ctrl002.sql` — deterministic and adversarial PostgreSQL 17
  proof for cycles, missing dependencies, duplicate intent, uncovered exits,
  stale waves, invalid supersession, historical frozen-graph mutation, the
  verifier's owner-role draft/unfreeze and priority-0 injection bypass,
  headless dependency and wave activation, versionless gate-exit coverage,
  forbidden version-1 terminal states, terminal non-reopening, monotonic
  successor epochs, owner-forged authorization/evidence/PASS and support-row
  attempts, malformed predecessor PASS, authorization/evidence/release/state/
  event/outbox omission, reusable `BOOT-*` bypass, complete atomic rollback,
  late-lock rejection, successor advancement, strict idempotency, eligibility,
  deterministic primary-next preservation, and starvation-safe ordering.
- `scripts/validate-ctrl002.mjs` and `scripts/test-ctrl002-postgres.mjs` —
  dependency-free source and disposable-database validation.
- `ci/drafts/ctrl002.github-actions.yml` and
  `.github/workflows/ctrl002.yml` — identical, full-SHA/digest-pinned copies
  bound to separately read-back stacked draft PR #2.
- `db/migrations/003_build_control_coordinator_safety.sql` and
  `db/bootstrap/bootstrap_ctrl003.psql` — guardian-owned coordinator safety and
  checksum-bound transactional migration 003.
- `db/tests/003_ctrl003.sql` plus `db/tests/ctrl003_*.sql` — functional,
  privilege, failure-injection, equality-at-expiry, replay, pause/resume,
  two-runner race, stale-fence, overlap, disjoint-lock, crash/orphan, and
  backup/restore proof.
- `scripts/validate-ctrl003.mjs` and `scripts/test-ctrl003-postgres.mjs` — the
  dependency-free mutable-manifest/frozen-surface validator and guarded
  disposable PostgreSQL 17.11 orchestrator.
- `ci/drafts/ctrl003.github-actions.yml` and
  `.github/workflows/ctrl003.yml` — byte-identical workflow copies bound to the
  exact read-back stacked draft PR #3 in the required paired activation commit.

No canonical Program, Gate 0 Current State, founder authorization, Evidence,
or Decision rows are seeded. Those records must be compiled from the adopted
Operations Manual v2.0, exact Gate 0 evidence, physical-placement decision, and FD-004
authority. The tests use clearly synthetic `TEST-*` records and roll back the
main fixture transaction.

## Local static verification

Use the workspace-provided Node 24 runtime:

```bash
npm ci --ignore-scripts
npm test
npm run test:ctrl003-static
```

The CTRL-003 validator rehashes every frozen CTRL-001 and CTRL-002 surface,
enforces the exact mutable manifest, checks predecessor evidence and current
governance records, scans high-confidence secret patterns, validates the
coordinator contract and proof matrix, and enforces inactive-before-PR or
byte-identical exact-PR-bound workflow states. The offline runner guard rejects
unsafe targets before database contact. Successful local status is
`CTRL003_STATIC_VALIDATION_PASS_CANDIDATE_ONLY`, not task or gate acceptance.

## Disposable PostgreSQL verification

The integration runner refuses to proceed unless all of these are true:

- Node major is 24;
- `psql` is installed;
- `CTRL001_DISPOSABLE_DATABASE=YES` is explicit;
- `CTRL001_ISOLATED_CLUSTER=YES` is explicit;
- the URL protocol is PostgreSQL and its host is numeric loopback
  `127.0.0.1` or `::1` (hostnames, including `localhost`, are rejected);
- port `5432` is explicitly present;
- the URL contains no password, query parameters, or fragment;
- the database name contains `ctrl001`, `test`, `ci`, `scratch`, or
  `disposable` as a delimited marker;
- the decoded database name is a bounded lowercase PostgreSQL identifier
  (`[a-z][a-z0-9_]{0,62}`), so it cannot be reinterpreted as libpq conninfo;
- the `build_control` schema does not already exist.
- the workflow supplies one exact 64-hex PostgreSQL service-container ID for
  the backup tools; arbitrary container discovery is rejected.

Example for a genuinely disposable, empty database:

```bash
export TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:5432/ctrl001_test'
export CTRL001_DISPOSABLE_DATABASE='YES'
export CTRL001_ISOLATED_CLUSTER='YES'
export CTRL001_POSTGRES_SERVICE_CONTAINER_ID='<exact 64-hex ID of the runner-hosted disposable PostgreSQL 17 service>'
npm run test:postgres
```

The runner passes the migration checksum through `psql` arguments, never shell
interpolation. SQL is loaded only from fixed files with `-X` and
`ON_ERROR_STOP=1`. Inherited `PG*` variables are removed, and success markers
must occupy an exact trimmed output line; `not_clean` cannot satisfy `clean`.
It proves:

1. an injected first-apply failure rolls back the schema;
2. two concurrent bootstrap processes produce one checksum-ledger row;
3. a specified same-checksum rerun is a verified no-op;
4. the rerun preserves a SHA-256 fingerprint over governed catalog definitions,
   ownership, ACLs, functions, triggers, constraints, roles, and table rows;
5. schema, unit, permission, mutation-abuse, grants, defaults, functions,
   triggers, ownership, hash, negative exposed-role, and catalog readback
   assertions pass;
6. two concurrent attempts to append the same next version produce exactly one
   winner and exactly one committed event/outbox pair for that version;
7. every admitted governing version has one deterministic integrity-chained
   event and one pending outbox row, while unsafe, unauthorized, duplicate, and
   rolled-back attempts leave none; and
8. The inherited CTRL-001 proof uses PostgreSQL 17 `pg_dump`, `createdb`, and
   `pg_restore` inside the already pinned disposable service to create a
   schema-scoped custom archive in temporary
   storage inside that runner-hosted service, restore it into
   `ctrl001_ci_restore` with one transaction,
   pass restored security/integrity readback, and match the exact source
   catalog-plus-data fingerprint.

## Evidence and limitations

- Overall CTRL-001 acceptance: **PASS** on the exact commit, tree, workflow,
  verifier comment, and candidate digest recorded above. This is source/test
  acceptance only and is not merge, deployment, Product OS, or Gate 1 exit.
- Overall CTRL-002 acceptance: **VERIFIED PASS** only at exact head
  `20a8647a942d6a02aa2b99e506374f27da1b6d37`, tree
  `ff485db6272507fba89ab452bde9102d23fa0b4d`, parent
  `d14c55b5709827d812ca8c05f6ff41d7fdf1c455`, source bundle
  `dc262db6d69b47f54c74e1be71586081d5b8b95053caf183119053aa3e6307ae`,
  run/job `33717824464 / 100530612835`, verifier comment `5520921387`, and
  terminal checkpoint `5520931677`. The following earlier candidates remain
  preserved as failure and DENY history: workflow run/job
  `33697035388 / 100468032950` succeeded on exact denied head
  `577e7cdb5adc05321e7f37ec15b259265563a05f`, tree
  `368cb562c15baa99a0eb8454ccb56f23933072d2`, parent
  `be8a36a4f0278890d246c3372269f5c049ddd6ca`, and source bundle
  `74e32a5e4f03061ebaa968502ac019ecb60446ef574cc690aba70c379a047208`.
  Workflow checkpoint `5518167795`, independent-verifier DENY comment
  `5518235862`, and terminal blocker `5518241743` preserve that result.
  Authorization `VXA-AUTH-G1A-2026-09-03-008` execution 2, run/job
  `33711255320 / 100511023348`, used exact head
  `0504919d967472ec52fb43dffe42ab4e2d375e4f`, tree
  `7952c72360994a6b44b8fc5c4ac7181bcce67493`, parent
  `5f2c08cabdc61b6735b5af9a716d2cc6ec775a2b`, and source bundle
  `c918a43b77f2faeda3badfce231d63d1467b9c00ca47b0d597d541db73b004e0`.
  It passed every earlier stage and bootstrap readback, then failed at the
  owner-role PostgreSQL 17 regression with SQLSTATE `42501`: foreign-key
  validation executed `FOR KEY SHARE` as referenced-table owner
  `veroxa_pass_guardian`, whose transferred ACL on inherited `control_owners`
  lacked the required UPDATE privilege. Source checkpoint `5519866878` and
  terminal checkpoint `5519890361` bind the zero-artifact, no-PASS result.
  Authorization `VXA-AUTH-G1A-2026-09-03-009@1.0.0` then continued the same
  architecture. Its first repair granted only the unassumable guardian one
  exact column privilege on each of four inherited referenced relations,
  granted no UPDATE to `veroxa_build_owner`, preserved append-only triggers,
  fingerprinted column ACLs, and added the exact owner-role regression.
  Execution 1, run/job `33715294580 / 100523089025`, removed the prior
  SQLSTATE `42501` fingerprint and reached the invalid-enum fixture. Execution
  2, run/job `33716507923 / 100526708378`, used exact head
  `d14c55b5709827d812ca8c05f6ff41d7fdf1c455`, tree
  `47548266dafb3573451ade34489bae5764b99421`, parent
  `ce347134440690a1c036c0c5d458ac1fcf8c7b0d`, and source bundle
  `a8c2bc19f85e11792d6b1ec9d48d5e2ebf9684e456b33e3cedb7379cb54d71a4`.
  The prior invalid-enum fingerprint was absent and the valid-enum owner
  mutation defense passed. The run then failed later at test line 1408 because
  `ALTER TABLE task_versions` encountered valid earlier deferred
  constraint-trigger events before the legacy malformed-PASS fixture.
  Checkpoints `5520595048` and `5520609999` bind the no-PASS, zero-artifact
  result and measurable progress; the complete log exposed no SQLSTATE, so none
  is asserted. The consolidated next repair drained those valid events with
  `SET CONSTRAINTS ALL IMMEDIATE`, restored `ALL DEFERRED`, and only then entered
  the malformed-PASS rollback savepoint. A location-sensitive static regression
  binds that exact order. It changed no migration, bootstrap, workflow, runner,
  ACL, ownership, or atomic-PASS invariant. Execution 3 then produced the exact
  frozen CTRL-002 PASS identity above; three executions were used,
  three expired at PASS, and the independent verifier issued comment
  `5520921387` before terminal comment `5520931677`.
- The final CTRL-002 PostgreSQL 17 suites validated the corrected exact source
  on the unchanged PR #2-bound workflow with `npm run test:postgres` and
  `npm run test:ctrl002-postgres`; only the exact frozen identity above is PASS.
- The protected boundary is not database-superuser-proof and is not claimed to
  be; the ordinary build owner is deliberately not the protected object or
  schema owner and cannot disable or replace the PASS invariants.
- Secret/Product-data guards and source scans are defense in depth; CTRL-002's
  final verifier independently inspected the exact candidate and synthetic rows.
  Generic and external ingestion remain locked.
- A failed first migration is preserved by the test/CI execution log while its
  database transaction is fully rolled back. A durable external Evidence record
  for failed attempts must be added by the later Build OS evidence pipeline.
- Owner registration is immutable in this foundation. Owner lifecycle/rotation
  beyond registering a new owner identity requires a later versioned contract.
- The CI PostgreSQL service is pinned to the read-back Docker Hub index digest
  for `postgres:17.11-alpine3.24`. The action SHAs are source-pinned; execution
  evidence is recorded separately from source identity.
- The CTRL-003 full-database archive deliberately reuses the already-verified
  global NOLOGIN roles in a second database inside the same disposable cluster.
  It proves database-local default ACL, schema/data, ownership, ACL, trigger,
  and hash restoration, not independent cluster-global role disaster recovery.
  The archive and both databases remain only in the ephemeral service and are
  not uploaded.
- Authorizations `VXA-AUTH-G1A-2026-09-02-003` through
  `VXA-AUTH-G1A-2026-09-03-010` closed at their recorded PASS or blocking
  conditions. Current authorization `VXA-AUTH-G1A-2026-09-03-011` permits only
  the bounded CTRL-003 recovery on the existing branch and draft PR, the exact
  mutable-path manifest, at most three new PR-bound zero-cost executions after
  a fresh audit of each exact candidate, bounded checkpoint comments, and one
  GPT-5.6-sol Ultra final verifier after a successful head is frozen. It permits
  no multiple final verifiers, manual dispatch, paid use, artifacts, cache
  storage, repository settings, merge, deployment, persistent runtime,
  production, or external delivery.
- Read-only inspection observed default-branch protection disabled. No setting
  was changed, and authorization -011 does not permit changing protection or
  any other repository setting.
- Overall CTRL-003 acceptance: **CANDIDATE ONLY**. Runs 1 through 6 failed with
  zero artifacts, distinct fingerprints, and measurable progress. Run 6
  removed every earlier fingerprint and exposed the index-relkind ACL fallback
  only after the CTRL-001 and CTRL-002 suites passed. Repair 6 is locally clear,
  but no exact candidate-bound independent audit, hosted result, frozen success,
  or verifier decision is claimed yet.
- No production, provider, external, Product, tenant, or restaurant behavior is
  verified or authorized by this packet.

Authorized incremental paid spend: **US$0 maximum**. The connected readback does
not expose the account's actual billed-spend ledger.

Source-specification evidence used for this candidate:

- Canonical Operations Manual v2.0 SHA-256:
  `09f712cda4e8886da05777f76507a8460cf0c8af9e88bf40b6e4532a821ca97c`
- Superseded Canonical Master v1.0 SHA-256:
  `d23ab17e2b8cb4e70ecbd9bc02d29f9d90fa631b07ea700145c21e09f84eebaa`
- Complete Source archive SHA-256:
  `9f5d7294b856f71a9770eea7ef9a1c0b911f8ac4902d96fcda00f31f496b608e`
