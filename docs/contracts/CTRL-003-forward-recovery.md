# CTRL-003F — Forward coordinator recovery supersession

This additive dependency exists only for the CTRL-006 structural gap recorded in issue #36. It does not change accepted CTRL-003 functions or history.

The API admits an immutable included-resource capacity revision from an authenticated issuer and consumes it only for an authenticated successor actor. The old coordinator must be a paused leader with an exact zero remaining-budget checkpoint and a genuinely revoked historical authority. The successor admission must be distinct, active, compatible, and bind the same task, dependency, action class, and canonical lock set.

All numeric request values are exact positive JSON integers. The recovery API recomputes the request digest from the complete canonical request, including lease duration, and immutable receipts bind that duration so changed replay cannot reuse a caller-selected digest. RLS remains enabled on the guardian-owned append-only tables without FORCE, allowing only the security-definer guardian API to bypass the deny-by-default policy state; authenticated API roles receive schema usage and only their designated function execution grant. The guardian receives only schema usage plus execution on its two authenticated helper functions in `build_action` and `build_execution`.

The forward API derives a separate deterministic `coord-acquire:forward:<canonical-request-sha256>` key for the inherited coordinator lease record. The immutable recovery receipt binds that key; the external recovery idempotency key remains in its distinct `coord-forward-recover:` namespace.

The capacity record uses its foreign key only to bind an existing principal identifier; the coordinator guardian receives no direct read path through the accepted action-principal table's RLS. At consumption, the action guardian authenticates the live session as an enabled actor through `build_action.principal('actor')`, and recovery requires that identity to equal the immutable successor principal.

Both capacity admission and first-time recovery delegate the successor authority to accepted CTRL-003's `coordinator_assert_admission` under canonical program/wave and lease locks. This preserves half-open expiry, current dependency digest, wave policy source/tree/baseline compatibility, planned task head, active frozen wave, project eligibility, and revocation checks. Forward-only checks remain additive; exact successful replay is resolved before revalidation so later expiry cannot erase its immutable result.

Capacity-revision replay is field-compared and returned under the same locks before the mutable predecessor head or live successor admission is revalidated. Thus the immutable revision remains exactly replayable after successful supersession or later authority expiry, while any changed field is denied.

Both APIs require PostgreSQL `READ COMMITTED` isolation before reading request or durable state. This prevents an older transaction snapshot from surviving advisory-lock acquisition and missing a concurrently committed immutable revision or successor.

One transaction appends supersession to the old lease, creates one consecutive generation with a new fence, copies the exact canonical locks, appends the resumed event, and records an immutable recovery receipt. Old revocation and zero-budget evidence remain unchanged. Exact replay returns the original result; changed replay, a second successor, lock drift, nonconsecutive generation, live/unpaused ownership, nonzero historical budget, or incompatible authority fails closed.

No scheduler, parallel coordinator, budget top-up, paid capacity, customer data, provider action, credential path, merge, deployment, or production action is created.

Source eligibility requires the exact PR #33 baseline plus only the fourteen admitted CTRL-003F paths, two clean local/static rounds, and fresh independent review. Final acceptance separately requires a reviewed disposable PostgreSQL 17 proof of successful supersession, injected mid-recovery rollback, two distinct concurrent successor requests with exactly one winner, canonical replay, stale-writer exclusion, ACL/RLS/append-only properties, and unchanged predecessor behavior.
