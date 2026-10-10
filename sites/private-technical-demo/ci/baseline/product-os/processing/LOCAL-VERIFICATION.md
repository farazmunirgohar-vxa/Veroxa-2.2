# Local original-byte verification and technical review

Ordinary additive local product slice based on commit
`7ff928f746dd5be8c7e5dcd3556fdb1ca64640de`. This does not admit a formal G3 gate,
change the historical build engine, or amend earlier source-only evidence.

## Concrete operation

Compose `createLocalVerificationWorker` with the existing application-owned intake
SQLite filename, original root, intake store and intake service. `enqueue(request)`
consumes one already committed, exactly receipt-bound intake event into one durable
`original-bytes-sha256/v1` job. `step(request)` manually runs that exact queued job.
Both requests have the existing processing request fields (`identityEvidence`,
`tenant_id`, `actor`, `purpose`, `session_id`, `now`) plus `event_id`. Supply server
identity/time, never caller assertions of permission. These are synchronous trusted
server adapters, not public unauthenticated endpoints. Credentials are not persisted.

Every invocation checks the current `intake:process` grant and receipt owner, tenant,
purpose and authority version. The step then rechecks live original and rights
eligibility, reads all original bytes with the concrete local-original adapter, and
verifies content SHA-256, size, storage identity and immutable original identity.
Caller-declared MIME is explicitly labeled `declared_media_type`; even the synthetic
PNG-signature fixture is not claimed to be a valid decoded image. No metadata
extraction, media decoding, content safety, artistic quality, AI enhancement, captions,
marketing content, human approval, Ready, scheduling or publishing is performed.

On success a deterministic verification result and one technical review item are
persisted together. The review is `TECHNICAL_BYTE_VERIFICATION` with status
`AWAITING_HUMAN_CONTENT_REVIEW`, `marketing_content: NOT_CREATED` and
`publication_approval: NOT_GRANTED`. This is a local Team-review record, not a Team UI,
content approval workflow or integration with a remote Team platform.

The old event remains byte-for-byte unchanged, including its historical
`future_job_creation_readback: NOT_RUN_ABSENT`. Actual execution is evidenced only by
the new job/attempt/result/review tables, not by rewriting history.

## State and retry boundary

- Queue insertion is its own transaction. One event uniquely owns one deterministic
  job. Re-enqueue is idempotent; it does not manufacture a verification result.
- The synchronous step holds `BEGIN IMMEDIATE` through checks and completion. This
  deliberately serializes local writes; there are no durable running claims or leases
  to recover. A second connection gets a bounded busy failure and retries later.
- `VERIFIED` means bytes matched during that authorized step. The job state, numbered
  attempt, result and review commit atomically. Result/review identifiers exclude time
  and attempt count, so an exact successful replay returns the same immutable objects.
- Eligible rights whose authority reference or ledger revision changed produce `HOLD`
  with `rights_changed`. Rejected or expired rights produce `DENIED` with
  `dependency_denied`. Neither silently adopts a new ledger nor counts as clearance.
  A trusted resolver's outage is also fail-closed; this adapter does not infer legal
  revocation from an unavailable dependency. No automatic rights reauthorization exists.
- Missing/corrupt bytes produce `FAILED`, with no result or review in that response.
  Failed/denied/held attempts persist and can be explicitly retried. Repeating a
  failure is a new checked attempt; repeating an unchanged success is idempotent.
- Revoked, expired or changed processing grants fail before job access/mutation. A
  previously persisted success is not returned under a denied current grant.
- Later failure/denial preserves old immutable result/review evidence but returns null
  result/review and updates current job status. Raw table existence is historical
  evidence, not current eligibility. Future Team readers must honor this boundary.
- SQL/checkpoint failure before commit rolls back the entire attempt and leaves the
  previous job state intact; it is not an audited committed attempt. A lost response
  after commit reports `unknown_effect`; invoke the same step with fresh authorization
  to reconcile. There is no external effect to resend.

The intake API adds `authorizeReceiptAccess` (current actor/receipt access only, not
processing eligibility) and `assessReceiptProcessing` (eligible or rights-changed,
otherwise the existing denial). Existing `authorizeReceiptProcessing` still rejects
rights changes with `dependency_denied`, preserving the outbox contract. The access
method alone must never be treated as byte verification or rights clearance.

## Verification and limits

Run Node 24 directly, without historical engine runners:

```
node --test ci/regressions/local-verification-tests.mjs ci/regressions/intake-outbox-tests.mjs ci/regressions/local-original-tests.mjs ci/regressions/intake-sqlite-tests.mjs
```

Fixtures use synthetic identities and byte buffers, real temporary SQLite databases
and original files. Tests cover reopening, duplicates, current grants, rights changes
versus denial, corruption/missing files, statement rollback, injected exceptions,
lost post-commit response and two in-process connections. No child process, kill test,
container, customer data, credentials, provider, hosted run, spend or deployment.
This is not distributed exactly-once delivery, power-loss/crash durability proof,
concurrent external rights-ledger fencing, production authentication or a worker fleet.
The original store assumes an application-owned directory; arbitrary concurrent
filesystem tampering is outside its trusted-directory model. Verification records an
observation, not a promise that files or rights cannot change afterward.

SQLite's official [transaction documentation](https://www.sqlite.org/lang_transaction.html)
explains its single-writer behavior, `BEGIN IMMEDIATE` conflict and explicit rollback
requirements. The design uses that local transaction boundary, not a lease framework.
