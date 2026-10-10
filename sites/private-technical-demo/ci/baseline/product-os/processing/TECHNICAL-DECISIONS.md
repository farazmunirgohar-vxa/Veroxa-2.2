# Local technical decisions and manual demonstration

Additive product checkpoint based on `fa7babcdc5fd8360ff511b48048c1ffdce760d7e`.
Historical build-engine/A2 code and authority are unchanged. This checkpoint has no
HTTP server, UI, background runner or production login. HTTP/UI is a later step.

## Run the concrete path

Use Node 24, no installation or network needed:

```
node scripts/demo-technical-review.mjs
```

The bounded command creates a temporary directory and prints its location. It keeps
the local SQLite database and synthetic original after completion for inspection.
Optionally supply an application-owned directory as its single argument. Reusing
that directory replays the same manual operations rather than adding decisions.
Do not use a real customer directory. The fixture bytes have a PNG signature only;
they are not claimed to be a valid decoded image.

The demonstration uploads fixed synthetic bytes through the existing concrete
original store and intake services, commits the receipt and outbox event, manually
runs byte verification, approves technical review, closes/reopens all handles,
replays that operation, demonstrates a conflicting retry, and records a rejection
with a reason. Printed history contains two immutable decisions. This is a manual
test harness; nobody is represented as having actually reviewed content.

`TRUSTED SYNTHETIC FIXTURE MODE` is printed prominently. The fixtures are server-owned
constants, not request-selected roles or tenants. The Team fixture is a demonstration
adapter, not implemented production Team authentication. Existing identity contracts
support the restaurant owner only; this checkpoint does not silently expand them.
The exported `testOnly` handles and failure controls must never be exposed over HTTP.

## API and authority boundary

`createTechnicalDecisionService` is a trusted synchronous composition API. Configure
the same SQLite filename and original root used by intake, its intake store/service,
a server clock, `resolveTeamAuthority` and `resolveProcessingRequest`.

- `read({teamEvidence, binding})` checks `technical-review:read`.
- `decide({teamEvidence, binding, expected_verification_attempt,
  expected_decision_version, operation_id, decision, reason})` checks the separate
  `technical-review:approve` or `technical-review:reject` action.
- Decision values are `APPROVE_TECHNICAL` and `REJECT_TECHNICAL`. Rejection requires
  a nonblank reason. Reasons are at most 128 characters without control characters.
  Approval may use an empty reason. Operation IDs are 8–128 lowercase identifier
  characters. Exact request shapes reject extra tenant/role/eligibility flags.
- `binding` contains exact `tenant_id`, `session_id`, `receipt_id`, `event_id`,
  `job_id`, `verification_result_id`, and `review_id` from server-owned records.
- The Team resolver must authenticate opaque evidence independently and return a
  fresh grant for that exact tenant/action, human technical-reviewer principal,
  authority version/source and validity interval. Identity evidence is never saved.
  A resolver must not simply echo request tenant/role claims. The synthetic adapter
  compares fixed evidence and tenant values; owner evidence cannot act as Team.
- The processing resolver supplies fresh server-owned owner-bound processing
  evidence. It cannot change tenant/session/event/time. The existing intake service
  still validates receipt ownership, purpose, current processing grant, original
  references and rights. This intentionally means an unavailable/revoked owner
  processing grant also blocks Team reads/decisions in this demonstration.

The service creates a concrete local verifier internally. Its new read-only
`readCurrentReview` method separates historical result/review from freshly assessed
eligibility. It reads and hashes actual bytes again, uses existing rights checks,
and checks the current job state. Restoring bytes after a failed verification does
not clear the job: an explicit successful verification step is required first.
Neither this read nor a decision rewrites the original verifier's immutable records
or its attempt history. When directly calling `readCurrentReview`, its caller must
provide the shared writer transaction if it needs a decision consistency boundary.

## Durable decisions, retries and current status

`BEGIN IMMEDIATE` is held through Team authorization, current validation and commit.
Other SQLite writers cannot change the verification attempt between its check and
the decision. The read path also uses that bounded writer lock for a coherent view.
Another connection may receive `component_failure` after the 100 ms busy timeout;
retry the same operation later with fresh authority.

One transaction inserts the append-only decision and its operation-completion row.
Each decision records the exact binding, verification attempt, reviewer and authority,
version, predecessor decision ID, reason, timestamp and eligibility observation.
SQLite triggers prevent ordinary UPDATE/DELETE of decisions and operation rows.
This is application history protection, not protection against a database administrator
who can replace the database or drop triggers.

An operation key is scoped to tenant and reviewer; it binds the exact request payload.
An exact replay returns the original `operation_decision` with `idempotent: true`.
Reuse for a changed payload returns `replay_conflict`. A new operation with an old
decision version returns `stale_decision`; an old verification attempt returns
`stale_verification`. A deliberate revision appends version N+1 using a fresh operation
ID and current versions. Neither decision nor operation history is garbage-collected.

`operation_decision` is historical evidence. Always display `technical_status` and
`latest_decision` for the current state. A replay after a newer rejection still returns
the original operation but reports `TECHNICALLY_REJECTED`. Rights changes, denial,
expiry, missing bytes or corruption block a fresh approval and make a historical
approval report `TECHNICAL_REVIEW_BLOCKED`. After a failed and recovered verification,
the old approval does not apply to the new attempt; a new technical decision is needed.
Rejection remains possible against a historically valid review with currently blocked
eligibility, after current Team and owner access checks, and records that observation.

Every result says `marketing_content: NOT_CREATED`, `content_review: NOT_PERFORMED`
and `publication_approval: NOT_GRANTED`. Technical approval is only acceptance of the
byte-verification record for its checked attempt. It is not content or legal approval,
AI enhancement, Ready, scheduling, platform publishing, or a claim about artistic quality.

## Tests and evidence limits

```
node --test --experimental-test-isolation=none ci/regressions/technical-decisions-tests.mjs ci/regressions/local-verification-tests.mjs ci/regressions/intake-outbox-tests.mjs ci/regressions/local-original-tests.mjs ci/regressions/intake-sqlite-tests.mjs
```

Tests run in one process with real local files/SQLite, synthetic identities and no
child processes. They cover close/reopen, exact/conflicting retries, supersession,
Team action denial, owner impersonation attempts, tenant/identity binding, stale versions,
revocation/expiry, rights changes, corrupt/missing bytes, required rejection reasons,
rollback on injected exceptions and SQL statement failures, lost postcommit response,
two-connection write contention and immutable history. They are not crash/power-loss,
distributed durability, production authentication, live-provider or browser/visual proof.

Rights/identity resolvers and the filesystem are trusted local synchronous dependencies;
SQLite does not fence external identity/rights systems or hostile concurrent file writes.
An eligibility response describes an observation, not a promise that dependencies cannot
change afterward. There is no network listener or exposed mutation endpoint in this slice.

### Research applied narrowly

[RIFL, SOSP 2015](https://web.stanford.edu/~ouster/cgi-bin/papers/rifl.pdf) motivates stable
operation identities and atomic persistence of a mutation and its completion record.
This local implementation borrows that design principle; it does not implement RIFL's
distributed leases, migration or failure guarantees.

[Yuan et al., OSDI 2014](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/yuan)
motivates testing error-handling paths and input sequences. Injected exceptions, SQLite
statement rollback, response loss and orderly reopen are reported distinctly here;
none is mislabeled a process crash or power-loss test.
