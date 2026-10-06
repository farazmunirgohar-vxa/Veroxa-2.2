# ARCH-INTAKE — durable media intake

## Boundary

This G3-001 source reference defines private, tenant-bound upload sessions, trusted object
verification, durable receipts, idempotent recovery, and fail-closed acceptance. It is a
storage-provider-neutral synthetic contract. It performs no real upload, database call,
provider action, deployment, customer action, production or staging access, credential use,
publication, or Ready transition.

An upload session binds one exact authenticated human or product-service principal, tenant,
purpose, bounded object count, maximum bytes, allowed media types, version, expiry, and
server-generated session/object identities. A caller may request an operation but cannot
assert its own authority, storage completion, object identity, digest, size, media type,
rights eligibility, media-original evidence, durable state, or receipt.

## Verification and dependency closure

Expected upload intent remains separate from trusted observed object facts. Verification
uses an injected trusted observer and binds the exact storage provider, object identity,
storage version, locator digest, byte length, media type, content SHA-256, tenant, session,
slot, and verification time. Missing, incomplete, substituted, stale, oversized, wrong-type,
cross-tenant, cross-principal, wrong-purpose, and version-mismatched objects fail closed.

Acceptance re-observes every object and requires:

- one current accepted `ARCH-MEDIA` immutable-original record matching the exact observed
  object bytes, type, tenant, and server object identity; and
- one live `ARCH-RIGHTS` eligibility result for that original and the session purpose.

These records come only from trusted injected resolvers. Self-described wrappers, role
borrowing, stale evidence, revocation, aliases, missing dependencies, and post-session
authority changes deny acceptance. Source validation never makes a package Ready and never
authorizes an external action.

## Durability and recovery

Session issue, object verification, and receipt commit use payload-bound idempotency keys.
Identical replay returns the immutable prior result. Changed replay conflicts without
overwriting prior facts. The effect states `PENDING`, `COMMITTED`, `FAILED`, and
`UNKNOWN_EFFECT` remain distinct. After interruption or lost response, receipt/session/object
state is reconciled before retry; an unreconciled unknown effect never becomes acceptance.

An immutable deterministic receipt exists only after all objects, current authority,
`ARCH-MEDIA`, `ARCH-RIGHTS`, and durable-write conditions succeed. The receipt binds the exact
session, intent, principal, authority version, observed storage objects, verified bytes,
original-media identities, rights authority identities, and ledger revisions. It is evidence
of durable private intake only—not business truth, approval, Ready, scheduling, posting,
publication, provider activation, deployment, or overall product completion.

## Privacy-safe denials

Structured denials are bounded to stable codes: `malformed_request`, `authority_denied`,
`cross_tenant_reference`, `principal_mismatch`, `wrong_purpose`, `limit_exceeded`,
`version_mismatch`, `session_expired`, `session_aborted`, `session_failed`,
`object_incomplete`, `object_mismatch`, `dependency_denied`, `replay_conflict`,
`unknown_effect`, and `component_failure`. They disclose no foreign-object existence,
credentials, secrets, raw provider response, or unbounded caller value.

