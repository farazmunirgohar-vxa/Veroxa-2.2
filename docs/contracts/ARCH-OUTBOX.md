# ARCH-OUTBOX — transactional event emission after committed state

## Boundary

This G3-002 source reference consumes one exact accepted G3-001
`product.intake/receipt/v1` receipt, current actor/service authority, trusted transaction
evidence, a supported versioned event name, exact immutable payload bytes/digest, one
correlation identity, and one bounded idempotency key. It returns either one canonical
claimable logical event or a stable privacy-bounded denial. It performs no database write,
job creation or execution, provider/queue contact, network request, publication, schedule,
deployment, customer action, production or staging access, credential use, or billing.

## Commit, authority, and tenant closure

Only explicit fresh `COMMITTED` evidence from the injected trusted resolver is eligible.
`PENDING`, `ABORTED`, `FAILED`, `ROLLED_BACK`, `UNKNOWN_EFFECT`, missing, stale,
future-dated, forged, mismatched, unsupported-version, and cross-tenant evidence fails
closed before visibility or reservation. A matching hash alone never establishes authority
or commit. Receipt, tenant, transaction ID/version, principal, authority, commit reference,
correlation, event name/version, payload bytes/digest, and idempotency remain bound in the
event identity.

Prompts, filenames, metadata, payload content, possession, Team assertions, and prior
outputs cannot grant authority, commit evidence, tenant scope, or delivery permission.
Privacy-safe errors reveal only stable denial codes and no foreign record or event existence.

## Idempotency, claim, and terminal states

Exact replay returns only the same immutable event with `idempotent: true`. Changed reuse
denies without overwrite. Synthetic duplicate/concurrent claims preserve one owner and one
payload. Claim conflict, `UNKNOWN_EFFECT`, reconciliation, and `DEAD_LETTERED` are explicit.
Dead-letter evidence is immutable and preserves the original event; it cannot silently
requeue or erase it.

Logical idempotency is not physical exactly-once delivery. The in-memory adapter is solely
deterministic source-test machinery, not production infrastructure. A later executable
transaction/database proof requires separate authority and independent acceptance.

`future_job_creation_readback: NOT_RUN_ABSENT`

## Source identity

G3-001 predecessor commit `632f9d585b3f19493dd1f37a2de434e760796c00`, tree
`3077dca499f2ee1b2abf349abcb7bffa08628e2e`, 497 files, manifest SHA-256
`b67a5152a044171bddde62fe79eecc3fdf609c61f7ad453a7cd3085aa117da3e`.
Authoritative task: issue #142. Source acceptance remains `SOURCE_ONLY_NOT_RUNTIME`.
