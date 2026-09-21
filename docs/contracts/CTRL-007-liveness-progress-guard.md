# CTRL-007 liveness, useful-progress, successor and included-cost guard

CTRL-007 is one authenticated, read-only guard over accepted immutable Build OS facts. It records observations, evaluates deterministic policy, and synthesizes a privacy-safe incident. It never controls work: it cannot schedule, dispatch, run, recover, retry, consume an outbox, write PASS, publish, send an external alert, or change authority.

## Fact boundaries

A heartbeat is not useful progress. Useful progress is limited to a saved patch, completed test stage, diagnosed failure, or accepted dependency, each with an immutable digest and a strictly increasing observation sequence. Repeating status text or a heartbeat cannot advance progress. An unchanged branch is never, by itself, a stall; an authenticated expected-operation fact can extend the useful-progress window for a known long operation.

A completion or outbox receipt is not successor execution. Successor execution requires the exact accepted handoff receipt, the compatible successor task/version, an authenticated observed successor fact, and the exact planned successor head digest.

Included-resource use is append-only and unit typed. It is bound to an immutable accepted zero-cost capacity revision. A capacity record without any matching usage observation is `RESOURCE_UNKNOWN`, not inferred zero. Exact consumed-equals-capacity is exhausted, and contradictory units or negative usage fail closed. The guard cannot buy, top up, infer, or transfer capacity; zero additional spend remains mandatory.

## Timing policy

The immutable policy records the initial targets: heartbeat expectation 60 seconds, missing-heartbeat investigation 180 seconds, successor start 60 seconds, recovery 300 seconds, and no useful progress 1,800 seconds. Observation and evaluation requests use one canonical UTC representation whose exact text is digest-bound to the stored instant. Relative wall-clock text, future instants, facts before the trusted policy epoch, negative intervals, reordered facts, and facts backdated behind an existing evaluation fail closed. An expected-operation deadline is a declared bound rather than an observed fact instant. Evaluation derives exactly one state with fixed precedence:

1. `RESOURCE_UNKNOWN`
2. `RESOURCE_EXHAUSTED`
3. `RECOVERY_OVERDUE`
4. `HEARTBEAT_MISSING`
5. `SUCCESSOR_START_LATE`
6. `NO_USEFUL_PROGRESS`
7. `HEALTHY`

## Incident record

The projection includes the project, exact task/attempt/lease/generation/fence and state, last useful evidence and timestamp, a closed reason, recovery result, other eligible work, Faraz action, and an exact retry condition. It accepts no free-form failure or status prose and stores no secret, credential, customer, provider, or Product OS content.

Identical callbacks return the original immutable result. A callback idempotency key cannot be reused with changed facts or evidence. Incident creation serializes on the authenticated policy's material stream, never on a caller-selected callback key. A database uniqueness invariant protects each policy/version pair. Distinct-key identical callbacks suppress to one incident, while concurrent material state/evidence transitions receive consecutive immutable versions. Unchanged material is suppressed while retaining both the original incident and every callback receipt. No external alert is sent by CTRL-007.

## Security and rollback

All CTRL-007 tables are guardian-owned, RLS enabled, append-only, and PUBLIC denied. Security-definer functions use fixed search paths and authenticate through accepted principal APIs. Installation is transactional, checksum-bound and idempotent. Rollback means rolling back the whole uncommitted migration; accepted immutable history is never rewritten.
