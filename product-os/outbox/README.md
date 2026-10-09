# Transactional outbox source contract

This directory is a source-only, tenant-scoped reference for `ARCH-OUTBOX`. It accepts an
exact validated `product.intake/receipt/v1` receipt only when a trusted resolver supplies
matching, fresh `COMMITTED` transaction evidence and current actor/service authority. It
then constructs one canonical immutable logical event. Pending, aborted, failed,
rolled-back, unknown-effect, stale, forged, mismatched, cross-tenant, unsupported-version,
and serialization cases fail closed before event visibility.

Logical idempotency is not physical exactly-once delivery. The memory adapter exists only
for deterministic synthetic source tests. It is not a database, queue, provider adapter,
worker, scheduler, job system, deployment, or production capability. Claims, conflicts,
unknown effects, reconciliation, and dead-letter evidence are explicit source states; a
dead letter never erases or silently requeues the original event.

Payload bytes are supplied as canonical base64 plus an exact byte length and SHA-256.
Payload text, prompts, filenames, metadata, possession, Team assertions, and prior outputs
never grant authority, tenant scope, commit status, or delivery permission. Denials expose
only stable bounded codes. All public records are defensive snapshots and deeply frozen.

`future_job_creation_readback: NOT_RUN_ABSENT`

No job was created or executed, and no database, provider, queue, network, customer,
production, staging, publication, deployment, credential, or billing resource was used.
