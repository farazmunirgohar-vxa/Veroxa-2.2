# CTRL-005 execution and atomic PASS integration

Status: `SOURCE_REPAIR_3_COMPLETE_AWAITING_INDEPENDENT_REVIEW`. This source is inert until separately reviewed, published, activated and executed against disposable PostgreSQL 17. It does not itself establish database acceptance or unattended operation.

The migration composes the accepted controls instead of replacing them: CTRL-002 remains the only canonical evidence/PASS/task-lock/invalidation/event/outbox closeout, CTRL-003 remains the coordinator lease and fence authority, and CTRL-004 remains the action grant/reservation/settlement authority.

## Authenticated lifecycle

Only a CTRL-004 authenticated actor can create an execution attempt, append its journal, close it, or consume its successor outbox. Only a different authenticated CTRL-004 attestor can record PASS. Caller-supplied identity strings never authenticate a principal.

An attempt binds the exact planned task and successor versions, live coordinator lease/generation/fences/authority/locks, active CTRL-004 authorization and request, candidate commit/tree/digest, frozen evidence manifest, canonical CTRL-002 PASS authorization, current-state record and workflow identity. Exact replay is read-only; changed replay fails.

The append-only journal contains exactly six ordered stages:

1. `INTENT_RECORDED`
2. `AUTHORITY_AND_FENCE_RECHECKED`
3. `ACTION_ATTEMPTED`
4. `RESULT_RECORDED`
5. `TARGET_READ_BACK`
6. `SETTLED`

Every stage stores the exact JSON payload and its SHA-256, the prior entry SHA-256 and a recomputable entry SHA-256. Stage-specific validation binds authority data to the attempt, action data to the exact request, `RESULT_RECORDED` to a PASS result and complete zero-failure test manifest, `TARGET_READ_BACK` to that same result plus exact candidate/evidence, and `SETTLED` to CTRL-004's immutable consumed receipt. Completeness recomputes all payload hashes, entry hashes, order, outcomes and cross-stage semantics; a six-row count alone is insufficient.

The independent attestor authenticates the exact candidate, evidence manifest, result, readback, test manifest/counts and review. Its attestation stores a digest of the recomputed journal binding. The attempt explicitly binds planned version N and adjacent candidate version N+1. Atomic closeout recomputes that binding, verifies the attestation, takes canonical closeout locks, releases the coordinator lease, inserts exact `verified_candidate` N+1 through a pass-guardian adapter, admits the existing CTRL-002 PASS authorization, calls the unchanged canonical closeout, and writes the execution link in one outer transaction. Any boundary failure rolls all effects back.

Successor consumption requires the exact execution closeout link, outbox ID, PASS event ID/hash, contract topic/version, successor planned head and authenticated original actor. It inserts one immutable receipt under an advisory lock; exact concurrent replay returns the same receipt and any mutation fails.

## Security and recovery

All five execution tables are guardian-owned, RLS-enabled and protected from update, delete and truncate. Application roles have no direct table rights. Public function/table access is revoked; only the five bounded actor/attestor APIs are granted. The bootstrap validates exact predecessor checksums, installs in one transaction, proves failure rollback and makes exact-checksum replay a no-op.

Static adversarial tests reject weakening journal semantics, current-head successor checks, decision/authority bindings, authenticated consumption, closeout/outbox linkage, canonical closeout calls, table revocation or RLS. The SQL suite exercises changed replay, stale successor heads at admission/closeout/receipt, skipped stages, failed tests, corrupt bindings, ACL denial, in-function principal rejection and rollback boundaries. The runner launches two independent full-closeout contenders and then two independent exact-receipt contenders, requiring exactly one complete candidate/PASS/release/invalidation/event/outbox/link bundle and one durable receipt.

## Reproduction

Source-only checks, requiring Node 24 and no dependency installation:

```sh
node scripts/validate-ctrl005.mjs
node scripts/test-ctrl005-postgres.mjs --self-test-target-safety
```

The database runner additionally requires an already disposable, isolated PostgreSQL 17 database at the exact loopback database `ctrl005_ci`, `psql`, and both explicit disposable flags. It neither provisions nor contacts any hosted database. Until that run and a fresh independent evidence review succeed, CTRL-005 remains unaccepted.
