# Veroxa 2.2 Gate 1 CTRL-001 — controlled verification candidate

This packet defines the first Build OS control-store foundation for a fresh
Veroxa 2.2 repository. It is intentionally limited to source, a disposable or
Build-test PostgreSQL 17 database, tests, and one narrowly authorized CI workflow. It does not create
Product OS tables, import old Veroxa code, connect providers, touch production,
deploy, publish, authorize paid spend, or admit restaurant/tenant data.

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
- A record begins at version 1. Every later version must be exactly `n + 1`
  and explicitly supersede `n` under a per-record transaction advisory lock.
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
- `.github/workflows/ctrl001.yml` — the sole active workflow authorized by
  `VXA-AUTH-G1A-2026-09-01-002` plus the bounded correction authorization
  `VXA-AUTH-G1A-2026-09-02-003`, gated to draft PR #1 and
  `build/gate1-ctrl-001`, with pinned actions/image, `contents: read`, no
  credential persistence, cache, or artifact upload, and a 12-minute limit.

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
```

The validator checks required files and controls, eight-kind coverage,
atomic events/outbox, backup/restore guards, append-only and secret/Product guards, fixed function search paths, lack of
cascade deletes, a dependency-free lockfile, full-SHA pinning for every GitHub
Action, and the PostgreSQL service image digest. The offline runner-guard test
also proves that unsafe target URLs and false-positive output markers are
rejected without opening a database connection. The validator prints the
migration SHA-256 used by the database bootstrap. Successful statuses are
`STATIC_LINT_PASS_NOT_CTRL001_PASS` and
`RUNNER_GUARD_SELF_TEST_PASS_NOT_CTRL001_PASS`, not Gate acceptance.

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
8. PostgreSQL 17 `pg_dump`, `createdb`, and `pg_restore` inside the already
   pinned disposable service create a schema-scoped custom archive in temporary
   storage inside that runner-hosted service, restore it into
   `ctrl001_ci_restore` with one transaction,
   pass restored security/integrity readback, and match the exact source
   catalog-plus-data fingerprint.

## Evidence and limitations

- Overall CTRL-001 acceptance: **NO-PASS**. Prior run 33577305042 passed every
  test then present at exact head `4cb8595fe530455e0893ac4fe05447d8ef5e738e`,
  but the independent verifier denied canonical completeness because events/outbox
  and synthetic backup/restore were absent. The corrected workflow must pass on
  its new exact PR head and the same separate verifier must review it.
- Evidence level after static validation: source checks only. Do not promote it
  to `test-verified` without the isolated database run and independent review.
- PostgreSQL behavior is `unverified` until `npm run test:postgres` passes on an
  isolated PostgreSQL 17 database. PostgreSQL 17 is an implementation boundary
  selected for this packet; the Operations Manual does not itself prove this exact minor.
- Trigger/privilege controls are not superuser-proof and are not claimed to be;
  a database superuser or object owner can disable triggers or alter DDL.
- AC-003 (no secrets and no Product/tenant data in Build OS) remains
  **unverified**. Root allowlists, bounded nested shapes, normalized forbidden
  keys, and high-confidence credential patterns reduce the admission surface
  but cannot establish semantic absence from arbitrary prose. CTRL-001
  therefore keeps runtime append authority ungranted. Before AC-003 can pass,
  an independent verifier must inspect the frozen candidate and the complete
  synthetic row set, confirm that only declared Build-control fixtures were
  admitted, and preserve a bounded scan report with its limitations. Generic
  or external record ingestion remains locked for later classification and
  action-authority gates.
- A failed first migration is preserved by the test/CI execution log while its
  database transaction is fully rolled back. A durable external Evidence record
  for failed attempts must be added by the later Build OS evidence pipeline.
- Owner registration is immutable in this foundation. Owner lifecycle/rotation
  beyond registering a new owner identity requires a later versioned contract.
- The CI PostgreSQL service is pinned to the read-back Docker Hub index digest
  for `postgres:17.11-alpine3.24`. The action SHAs are source-pinned; execution
  evidence is recorded separately from source identity.
- The schema-scoped archive deliberately reuses the already-verified global
  NOLOGIN roles in a second database inside the same disposable cluster. It
  proves schema/data, ownership, ACL, trigger, and hash restoration, not an
  independent cluster-global role disaster recovery. The archive and both
  databases remain only in the ephemeral service and are not uploaded.
- Authorization `VXA-AUTH-G1A-2026-09-01-002` historically activated this one
  workflow and closed at the prior blocking report. Current authorization
  `VXA-AUTH-G1A-2026-09-02-003` permits the same workflow and one additional
  correction strategy only.
  It does not permit manual dispatch, another branch or PR, paid overage,
  artifacts, cache storage, repository settings, merge, or deployment.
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
