# CTRL-006 recovery and reconciliation contract

Status: source candidate only. PostgreSQL 17 proof and an independent final verdict are required before acceptance.

## Outcome

CTRL-006 is a fail-closed recovery bridge over the accepted CTRL-003 coordinator, accepted forward CTRL-003F recovery API, CTRL-004 action-authority, and CTRL-005 execution/PASS APIs. It records enough immutable evidence for an authenticated fresh context to choose exactly one of:

- `RESUME_ORIGINAL_TASK`;
- `COMPLETE_SUCCESSOR_HANDOFF`; or
- a typed hold with exact evidence and an exact resume condition.

It is not a coordinator, executor, verifier, PASS store, scheduler, liveness monitor, status reporter, outbox, or retry engine. It never changes the original task identity and never reissues an uncertain action.

## Immutable case

Each recovery case binds the original task/version/attempt, lease and fence tuple, last safe checkpoint, valid-work and failure-evidence manifests, dependency/compatibility/candidate hashes, exact action request when one is unresolved, remaining included budget and capacity revision, authority version, failure class/fingerprint, strategy revision and digests, exact next action, and request identity. Exact replay returns the same case. Any changed replay fails.

Failure classes are closed: `TRANSIENT`, `DETERMINISTIC_DEFECT`, `CONFIGURATION_ENVIRONMENT`, `PROVIDER_CHANGE`, `AI_QUALITY`, `TRUTH_RIGHTS`, `BUDGET_USAGE`, `AUTHORITY`, and `SECURITY`. The fingerprint is computed inside the guardian solely from immutable coordinator/execution identity: original task/version/attempt, lease generation/fences, checkpoint identity, candidate, dependency, and compatibility. Failure labels, evidence labels, strategy, research, disposition, and other caller-controlled recovery choices are excluded, so they cannot reset history. A caller-selected fingerprint is rejected. Evidence fields are lowercase SHA-256 values. Secrets, customer/Product data, free-form payloads, and raw provider output are rejected.

Repeated deterministic defects must advance the strategy revision and bind materially different strategy, reproduction, and research digests. Rejected strategies stay in the event chain.

## Action reconciliation

An unresolved CTRL-004 request after `ACTION_ATTEMPTED` blocks readiness. A separate authenticated attestor calls the narrow readback API; the guardian computes the exact target identity from the accepted immutable CTRL-004 request (`request_id`, action, scope, parameters, coordinator) and seals the observation class and evidence to that target. The actor's reconciliation callback carries only the frozen request identity, receipt, and callback hash; it cannot construct the target, class, or readback evidence. Readback classifies `APPLIED`, `NOT_APPLIED`, or `CONFLICT`.

- `APPLIED` calls the unchanged `build_action.settle` API with `consumed`.
- `NOT_APPLIED` calls that API with `cancelled`; a later attempt requires a separately authorized request.
- `CONFLICT` records a typed hold and never settles or retries.

Settlement response checks are null-safe and require exact request, outcome and receipt readback before CTRL-006 records reconciliation. A denied CTRL-004 response therefore cannot create a phantom consumed/cancelled record; the transaction leaves neither record. Identical callback replay returns the first result. Changed identity, evidence, disposition, or receipt fails.

## Recovery evidence and resume

Events are append-only and hash chained. Owner release, action reconciliation, independent child review, capacity restoration, baseline confirmation, and handoff are immutable event kinds. After a resume or successor handoff link is recorded, exact terminal replay remains idempotent but every later event append is rejected. The derived view is the only case-state projection; there is no mutable status field.

`resume_recovery_case` derives the resolved-hold hash and ambiguity result from the immutable chain. Ordinary paused cases call unchanged `build_control.resume_coordinator`. Authority-revoked or zero-capacity cases call accepted `build_control.forward_recover_coordinator` only after an authenticated capacity revision is independently attested into both the authority and capacity event chain. The prior lease must be paused, not a live unpaused writer; either route must produce a newer generation/fence with the exact frozen canonical lock set. Changed task head, dependency, compatibility, lease/fence, lock set, candidate/evidence, pending action, capacity revision, successor authority, or request identity blocks resume without deleting the case.

Accepted CTRL-003F supplies the previously missing forward-only path. Its immutable capacity revision binds the paused lease, authenticated compatible successor admission and principal, exact checkpoint, positive included zero-cost capacity, and exact canonical lock-set digest while leaving the old revocation and exhausted checkpoint unchanged. CTRL-006 never creates or edits that proof. An independent attestor must bind the exact accepted revision ID and attestation hash as both `AUTHORITY_RESOLVED` and `CAPACITY_RESTORED`; only then can the actor present the canonical CTRL-003F request. The forward API atomically supersedes the historical lease and returns the successor generation/fence; CTRL-006 validates that result before sealing its handoff link. Exact replay returns the original link, changed revision/request fails, and the stale writer remains fenced.

A bounded child repair remains linked to the failure fingerprint and original task. Review acceptance can only be appended by an authenticated `attestor` principal different from the case actor, and its deterministic attestation binds the exact repair event, repair/regression hash, candidate hash, review request and reviewer principal. A caller-supplied reviewer label cannot establish independence. Contract, gate, quality, security, and failure-domain hashes remain unchanged.

## Successor recovery

`complete_recovered_successor_handoff` retrieves the accepted CTRL-005 closeout/outbox binding and its execution attempt. The recovery case binds the attempt's original `planned_task_version`, immutable journal checkpoint and evidence manifest before closeout. Readiness then admits only the exact accepted passed head (`original + 2`) and matching closeout. The attempt must exactly match the recovery case's original task/version/attempt/candidate and requested successor before it invokes unchanged `build_execution.consume_successor_outbox` and atomically records one recovery handoff link. Exact replay is idempotent; unrelated closeout evidence, a different successor, receipt, disposition, or second route fails.

## Typed holds and capacity

`AUTHORITY`, `TRUTH_RIGHTS`, `SECURITY`, `CONFLICT`, and `CAPACITY` holds require their matching immutable evidence to bind the exact case request and frozen `resume_condition_sha256`. Authority and capacity recovery are attestor-only and must point to the same accepted CTRL-003F `CAPACITY-REVISION-<sha256>` row and its stored attestation hash. That row proves a different compatible successor authority plus positive included zero-cost capacity without mutating predecessor history. Truth/rights and security bind their frozen evidence hashes. All readiness branches are mandatory and mutation-tested. A generic continue request, schedule tick, caller prose, arbitrary event hash, or naked boolean cannot release a hold.

CTRL-007 owns timing/liveness/cost/alert/status synthesis. CTRL-008 owns revoke/drain/shutdown/terminal seal. Neither is implemented here.

## Security and proof

All CTRL-006 tables and all 15 SECURITY DEFINER functions are explicitly owned by `veroxa_execution_guardian`, RLS enabled where state is stored, append-only, PUBLIC denied, and fixed-search-path. Four security-barrier predecessor projections remain owned by their accepted domain guardians and grant only narrow read access to the non-login execution guardian; direct predecessor-table access remains denied. Actor identity is authenticated through the accepted principal API. Transaction failures leave no partial recovery/action/handoff state.

Local/static validation is source eligibility only. The runner matrix executes accepted CTRL-003/004/005 runtime regressions plus successor handoff/replay/contention, crash boundaries, all typed holds, authenticated child review, target/readback settlement, canonical lock equality, catalog/ACL/RLS/fingerprint/migration-no-op and cleanup. Acceptance still requires that fresh disposable PostgreSQL 17 run on the exact independently reviewed candidate, followed by a fresh independent final PASS.
