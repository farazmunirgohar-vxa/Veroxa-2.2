# CTRL004 action-authority source contract

Status: IMPLEMENTED_AWAITING_ACCEPTANCE. Runtime proof: NOT YET EXECUTED. Gate 1: 3/8. Task-state claim: NONE. This document specifies a candidate primitive and synthetic proof. It grants no SQL, hosted execution, provider operation, external action, spend, deployment, or task PASS.

The adopted manual's Master BUILD-AUTHORIZATION and Gate 1 CTRL004 requirements govern this work. The exact returned release, admission, acceptance comment and immutable source inventory are adjacent files. `ACCEPTANCE_MATRIX.json` was compiled at 2026-09-10T03:14:50.858117+00:00 before implementation; it remains unchanged. Every runtime criterion remains unexecuted. Independent source audit and a separately returned runtime grant are later boundaries.

## Closed actions and exact input

| Action | Class | Reserved units | Consent | Parameters |
|---|---|---:|---|---|
| synthetic.inspect | A | 1 | none; consent_id must be NONE | exactly fixture_sha256, a lowercase 64-hex string |
| synthetic.prepare | B | 2 | one matching unused consent | same closed object |
| synthetic.checkpoint | C | 3 | one matching unused consent | same closed object |

Every action has system `disposable-build-test`, environment `disposable`, and a grant-bound scope matching `^fixture:[a-z0-9-]{1,40}$`. There is no production system, provider adapter, parameter SQL, external executor, or monetary cost. Classes D/E, unknown names, ambiguous casing/whitespace, extra keys, NULLs, malformed values and excluded actions deny. Old-repository import, Momo data, restaurant truth, secrets, outreach, credentials and spend are absent from the registry and explicitly exercised as denied names.

`build_action.issue_grant(jsonb)` accepts exactly these keys, all non-NULL:

```
authorization_id version issuer_id actor_id program_id gate_id task_id
task_version wave_id control_epoch environment system scope allowed_actions
excluded_actions budget_limit valid_from expires_at coordinator rollback
```

IDs and positive numeric versions use the closed SQL constraints in migration 004. Authorization IDs match `^AUTH-[A-Z0-9-]{3,80}$`; principal IDs match `^PRINCIPAL-[A-Z0-9-]{3,80}$`. `allowed_actions` is a nonempty duplicate-free array of registry names; `excluded_actions` is a duplicate-free array of registry names. `budget_limit` is an integer from 0 to 1,000,000. Times are finite timestamps with valid_from < expires_at. Rollback is exactly `cancel-reservation-no-external-effect`. Version 1 creates the identity; subsequent versions must be latest+1 and retain issuer/actor/program/wave. A revoked identity cannot resume. Version changes preserve existing reserved and consumed units and cannot lower the limit below their sum. Issuance returns authorization_id/version/state `recorded`; it does not approve an action.

`build_action.decide(jsonb)` accepts exactly these non-NULL keys:

```
request_id authorization_id version issuer_id program_id gate_id task_id
 task_version wave_id control_epoch environment system scope action_name
 action_class parameters condition_version consent_id coordinator
```

Request IDs match `^REQUEST-[A-Z0-9-]{3,80}$`. Numeric JSON versions must be integers, not strings or fractional/overflow numbers. `coordinator` is exactly:

```
lease_id attempt_id runtime_generation leader_fence_token fence_token
 authorization_id authorization_version action_class lock_set_sha256
 source_commit source_tree
```

Runtime generation and fence tokens are positive integers; source commit/tree are lowercase 40-hex and lock digest is lowercase 64-hex. The request must match the grant's full coordinator object. The stored lease/admission must match the requested program, gate, task/version, wave/epoch, attempt, fences, authorization and source, and the accepted CTRL003 live predicate must remain true.

An active response contains state, authorization_id, version, request_id, reserved_units, decision_time and external_effect:false. A denial contains state, error, authorization_id and version. States are active, expired, revoked or denied; errors are out_of_scope, expired, revoked, condition_failed, budget_exceeded and environment_mismatch. Malformed enrollment/issuance/consent/settlement and unauthenticated principals raise typed SQL errors before committing effects. SQL NULL or malformed action requests return a denial when the session principal is valid.

## Trust, conditions, consent and privilege

Four NOLOGIN, non-superuser groups are created: guardian, issuer, actor and attestor. The isolated `veroxa_action_guardian` owns `build_action`, its nine tables and sixteen fixed-context SECURITY DEFINER functions. It has no role memberships, no bypass-RLS, role-creation or database-creation capability. Tables have RLS enabled, FORCE RLS disabled and no policies; the isolated owner is the trusted function execution boundary. Runtime roles have no direct table privileges. Immutable tables reject update/delete/truncate; budgets change only through owner functions. Default function privileges revoke PUBLIC execute.

The principals table starts empty. Only separately trusted database administration may bind an actual LOGIN role's OID and name to an enabled principal and issuer/actor/attestor kind, with the required group membership. The function checks `session_user`, the stored OID/name, LOGIN flag, safe role attributes and inherited membership; `current_user`, SET ROLE and a supplied issuer string cannot substitute. A dropped/recreated login with the same name has a different OID and loses the binding. An enabled flag and membership are trusted administrative state; there is no caller enrollment API. Superusers and the trusted provisioning administrator remain outside the protected threat boundary.

Issuer callers can issue grants, record consent and revoke only their own current grant. Actors can decide and settle only their own decisions. A separate authenticated attestor calls `record_conditions(text,integer,integer,jsonb,text)` with authorization ID/version, condition version, exactly four Boolean keys security/quality/truth/evidence, and a lowercase 64-hex evidence digest. All four must be true at action time. Condition records are immutable and versioned. The attestor must differ from the issuer and actor. The issuer cannot waive a failed gate or call attestation as an issuer principal. The attestor's factual assessment is a trusted input, not an automated truth engine.

`record_consent(text,integer,text,text,text,jsonb,timestamptz,text)` binds authorization/version, consent ID, actor, action, exact parameters, scope, expiry and evidence digest. The issuer's grant must be current/live; consent expiry cannot outlast it. A UNIQUE decision-consent constraint and the common authorization lock enforce one use. Cancellation and grant supersession never make an old consent reusable. `revoke_grant(text,integer,text)` records the actual database timestamp and immutable reason hash for the issuer's current identity; exact replay is read-only, changed replay rejects.

Only the existing CTRL003 `coordinator_runtime_live(text)` read capability and necessary coordinator/admission/task/gate SELECT privileges are granted to the new guardian. Internal coordinator mutation/assertion functions and private action helpers remain inaccessible to callers. No predecessor function, schema ownership, source validator or runtime suite is changed.

## Linearization, replay and settlement

Action calls require READ COMMITTED so snapshots taken after waiting for locks see newly committed state. Lock order is CTRL002 program, CTRL003 program:wave, all task identities in that program sorted by task ID, then the namespaced action authorization lock. This serializes supported predecessor graph/wave/task mutations, lease/revocation boundaries, action grant versions, conditions, consent and budget changes without modifying the predecessors. The budget row is additionally locked FOR UPDATE. Direct arbitrary lock-taking by hostile database sessions may cause denial of service; it does not create authority.

All actual authorization times use PostgreSQL `clock_timestamp()`, sampled after blocking locks and again before reservation. `valid_at` implements valid_from <= now < expires_at. Its explicit-time argument is a private pure predicate used for microsecond equality fixtures; callers cannot supply the actual decision clock. Revocation, current version, mandatory conditions and live coordinator state are rechecked before each affected decision/consumption. The database decision linearization is inside the transaction; an uncommitted response is not evidence of a durable reservation.

A successful decision atomically inserts its immutable request/response and reserves fixed registry units. Same-request replay first revalidates current authority and every behavior argument, then returns the original response without changing rows or budget. A settled request cannot be presented as active. Changed input, actor, version, condition, expiry or revocation denies replay.

`settle(request_id,outcome,receipt_sha256)` accepts only `consumed` or `cancelled`, the actual actor and an exact lowercase 64-hex receipt. Consumption revalidates the original request, moves reserved units to consumed and does not perform an external effect. Cancellation may release an existing reservation after expiry/revocation/version change; it creates no authority and never restores consent. Exact settlement replay is read-only; changed outcome/receipt rejects. A request cannot reserve twice or settle twice. This primitive is separate from CTRL005 executor/atomic PASS and CTRL007 guard/cost orchestration.

## Prepared SQL proof and limits

`004_ctrl004.sql` snapshots every ordinary table in build_control and build_action before/after each denied request or expected exception, excluding normal sequence allocation gaps. It covers exact A-C, missing/NULL/extra/malformed fields, forged issuer and context, wrong scope/environment/version/conditions, four-gate enforcement, exhausted/missing budget, missing/reused/expired/parameter-mismatched consent, changed replay, version sharing, cancellation, revoked/expired/not-yet-valid grants, exact expiry equality and role/support-row denial. The separate `ctrl004_principal_forgery.sql` connects as an actual unprivileged actor login to test session/role escalation, enrollment, budget writes, internal reads and condition attestation denial. The latter has no administrator SECURITY DEFINER test wrapper.

Three pairs of separate sessions contend for one budget unit, one consent, and revocation versus decision; assertions require overlap, one reservation/consent winner and no decision linearized after effective revocation. Install fixtures require exact predecessor ledger checksums, inject SQLSTATE 22012 then prove schema/role/ledger absence, verify no-op full catalog/data fingerprint equality, reject a checksum conflict, and verify disposable same-cluster database backup/restore. Fingerprints cover rows, columns, types/defaults, ownership/ACLs, RLS flags, policies, functions and triggers. Principal OIDs remain stable because restore is in the same disposable cluster; cross-cluster principal reenrollment and production recovery are not proven.

No SQL parser, PostgreSQL executable, database, Docker or hosted workflow was used in this source task. Synthetic model/counterexample checks detect specified source regressions but cannot establish PostgreSQL execution correctness, actual concurrency or restore success. Runtime evidence must be independently inspected before any later acceptance.

PostgreSQL 17 primary references used for the fixed SECURITY DEFINER context, role boundary and fresh statement snapshots: [CREATE FUNCTION](https://www.postgresql.org/docs/17/sql-createfunction.html), [transaction isolation](https://www.postgresql.org/docs/17/transaction-iso.html), [session information](https://www.postgresql.org/docs/17/functions-info.html).
