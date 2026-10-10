# Local durable intake-to-outbox intent

This forward increment closes the accepted-receipt-to-work-intent gap in the SQLite
adapter. It does not execute media processing. Existing receipt, event and formal
A2/G3 history remain unchanged.

## Contract

`createSqliteIntakeStore` now commits receipt, accepted-session transition,
payload-bound completion result and deterministic pending intent in one SQLite
transaction. No outbox append runs inside the acceptance transaction. Pending
intent is an immutable receipt-derived description, not a published post, job,
caption, AI result or completed processing.

After commit, compose `createIntakeOutboxReconciler` from
`product-os/outbox/intake-reconciler.mjs` with `{intakeService, store,
deriveAuthority}`. Call `reconcile` with the same exact request shape as intake
`recoverSession`: identityEvidence, tenant_id, actor, purpose, session_id, now.
Supply a fresh trusted outbox authority resolver. Identity evidence is never
persisted. The embedding application invokes this method on restart/retry; there
is no background scheduler or automatic job execution.

The additive read-only intake `authorizeReceiptProcessing` method checks access,
accepted session state/version, current authority identity/version, actual observed objects,
original-media identity and current rights identity/revision against the accepted
receipt. Denied, unavailable or changed evidence blocks creation of new work.
The processing resolver receives `intake:process`; upload paths continue to request
`storage:write`. The existing `recoverSession` and receipt retry behavior are unchanged.

The reconciler uses the existing `createOutboxService`, logical-event schema and
receipt/payload/transaction evidence validators. SQLite implements only its
appendEvent/reconcileEvent/readEvent subset and accepts only the deterministic
intake intent's exact event. Arbitrary outbox payloads, claims, leases and jobs
are unsupported. The stable tenant/idempotency and tenant/correlation identities
are unique; changed payloads conflict. Event plus fulfilled-intent pointer commit
atomically in a separate transaction. Lost append responses reconcile by exact
identity. A known committed event returns idempotently on an authorized retry.

Denied grants and changed authority or rights evidence each fail closed. A changed
ledger revision is an eligibility HOLD, not a claim that rights were revoked.
After either change, reconciliation fails closed, including event
replay through that dispatch-facing method. Existing receipt/event rows are not
deleted or recreated. Trusted internal readProcessingIntent/readReceipt/readEvent
methods preserve historical evidence; they are not client authorization APIs.
All store handles, database files and dependency resolvers are trusted service-side
infrastructure. Authority snapshots are not a distributed revocation fence.

## Legacy and expiry

Opening a database written by the prior adapter adds empty intent/event tables.
Old accepted receipts are explicitly reported as `LEGACY_INTENT_ABSENT` by
readProcessingIntent; an otherwise authorized reconciliation returns
`legacy_intent_absent`. No silent backfill or claim of coverage occurs. Older
receipt retries remain historical recovery, not creation of new processing intent.
A separately reviewed migration would be needed to enqueue old receipts.

Accepted work may reconcile after the original upload session expires. Each attempt
requires fresh allowed processing and outbox authority and unexpired current rights
evidence, with identity/version/revision matching the accepted basis. This does not
renew upload-write permission; upload/accept retries retain their original expiry.
Changed eligibility is held for a separate future reauthorization workflow.

The trusted transaction resolver freshly re-reads the exact persisted receipt,
accepted session and intent bindings on every emit. Local transaction evidence
binds that immutable committed fact; its digest is not external commit attestation.
The existing numeric transaction-evidence schema requires an expiry value, so
`Number.MAX_SAFE_INTEGER` is the explicit nonexpiring local-commit-fact sentinel.
It is not a grant, a cache lifetime or an extension of user permission. Its
`verified_at=accepted_at` records historical verification, while the resolver's
fresh database read confirms the currently persisted fact. Missing or mismatched
persisted bindings deny even after an earlier valid snapshot. Both current
`intake:process` and `outbox:append` grants expire normally. Keeping this immutable
fact representation stable preserves existing event identity without rewriting
historical event content or changing the outbox event schema.

## Tests and limits

On Node v24.19.0, run each bounded test file directly (no test subprocess runner):

- `node ci/regressions/intake-outbox-tests.mjs` (11 new tests)
- `node ci/regressions/intake-sqlite-tests.mjs` (11 existing tests)
- `node ci/regressions/local-original-tests.mjs` (14 existing tests)

Fixtures use temporary SQLite files and deterministic synthetic authorities. New
coverage includes rollback after intent insertion, rollback after event insertion,
close/reopen with pending intent and exact committed replay, two live connections,
bounded writer contention, lost replies, unavailable append, changed payloads,
revocation/changed rights and authority, tenant/principal/current-grant expiry checks, recovery after upload TTL, preserved
history and detectable legacy receipts. Existing original-media tests retain real
local-byte coverage. Tests create no provider effects and make no network calls.

Clean close/reopen and statement exceptions are the tested failure model. There
are no process-kill, power-loss, hardware, distributed exactly-once, cross-filesystem
transaction, deployment or production-readiness claims. Two connections here are
bounded in-process interleavings, not multiprocess race testing. Old engine runners,
security scans, customer data, credentials and external providers are excluded.

## Provenance and research

Baseline: private `farazmunirgohar-vxa/Veroxa-2.2` commit
`1ced2c9fce5311ec0f074b48004a4290b82dae1c` (PR148). Required files were retrieved
through authenticated GitHub. `ci/regressions/intake-outbox-baseline.json` records
remote Git blob identities; the manifest records this candidate's exact bytes.
Only two existing implementation files change. Existing tests and historical
source remain byte-identical. No prior source or test inventory is rewritten.

Design references (not implementation proof):
- [SQLite transactions](https://www.sqlite.org/lang_transaction.html): BEGIN IMMEDIATE,
  single-writer serialization, busy handling and explicit rollback.
- [Node 24 SQLite](https://nodejs.org/download/release/v24.0.0/docs/api/sqlite.html):
  DatabaseSync and bound statements; the documented API is in active development.
- [RIFL, SOSP 2015](https://web.stanford.edu/~ouster/cgi-bin/papers/rifl.pdf):
  local mutation/completion-result atomicity and stable retry identity.
- [Pillai et al., OSDI 2014](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/pillai):
  failure-model limits; tested clean reopen does not prove crash/power-loss behavior.


## R2 correction

Independent R1 review identified that coupling processing recovery to upload TTL
stranded valid accepted work after an outage. R2 separates those lifetimes and adds
late-accept/close/reopen/post-TTL recovery, expired-current-grant rejection, stable
retry identity, fresh durable resolver read and action-specific authorization tests.
R1 source/evidence remains preserved separately; it was not published as accepted.
