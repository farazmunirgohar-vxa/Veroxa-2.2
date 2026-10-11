# Synthetic comparison and preparation review

## Bounded outcome and provenance

This source-only slice lets the private demo owner compare a bundled original and its deterministic resized preview, enter a meaningful reason for either human preparation decision, reload, append the opposite decision, and retain the complete immutable history. It selectively adapts PR157 source onto the accepted PR166 image-rights boundary. `PREPARATION-REUSE-PROVENANCE.json` pins every directly reused donor file, the base identities, and unchanged migration bytes. No old Worker, engine, migration/journal, hosting configuration, dependency, or request-draining workaround is imported. The old PR157 runtime/hosting issue remains held; neither this source port nor local checks claim it fixed.

No real restaurant/customer media, production Team membership, AI enhancement, content/QC/business truth, legal-rights determination, Ready, scheduling, posting, provider action or deployment is included. Default-branch and hosted-database writes remain prohibited. Readiness stays 4/32 (12.5%) without a separately verified checklist checkpoint.

## Routes and authority

- `GET /api/human-review?session=…` returns validated history, current eligibility, exact evidence and synthetic reviewer identity. It accepts exactly one session parameter.
- `GET /api/human-original?session=…&evidence=…` and `GET /api/human-preview?session=…&evidence=…` require exactly one session and one 64-character SHA-256 evidence ID. Duplicates, missing pins, extra authority fields, malformed pins and mismatched IDs deny. Successful responses identify the exact returned evidence in `X-Evidence-Id`, are owner-private/no-store, carry same-origin resource policy and a sandboxed image response policy.
- `POST /api/human-decision` accepts exactly binding, preview ID, expected review version, operation ID, decision and reason. Both `RETAIN_FOR_PREPARATION` and `REJECT_FOR_PREPARATION` require the same current meaningful reason contract as new technical decisions: trimmed length at least 3, total length at most 128, at least one Unicode letter/number and no C0/DEL control characters. No client actor, role, grant, rights, approval, or business-truth field is accepted.

The trusted owner comes from the existing Sites visitor integration. Direct local header injection is a fixture, not authentication qualification. `createWorker({mediaReadAccess})` captures server wiring only; adapters must come from `createMediaReadAccess`. Missing/invalid wiring denies. The default export explicitly selects the single-tenant synthetic adapter. Production membership is not configured and cannot be selected in a request.

Only a NEW successfully committed bundled-image upload provisions its separate per-session synthetic human reviewer grant, atomically with the accepted receipt/records and fixture rights. Byte-only samples and existing uploaded images receive no backfill. There is no grant-writing HTTP endpoint or client role selector. The distinct actor reference is deterministically bound to owner and synthetic tenant; it is not real Team authority.

## Admission, history and concurrency

Validated stored metadata checks trusted owner/tenant/object authority, the exact accepted session and all seven immutable records without R2 reads. Historical decisions additionally reconstruct the deterministic preview/assessment from bundled fixture bytes and stored source identity, validate the historical rights/grant/access snapshot at decision time, verify the predecessor/version chain and require exact corresponding audit and operation records.

Historical reads and exact operation reconciliation remain distinguishable from current eligibility. If current human grants or image rights are absent, revoked, expired, or inconsistent, authorized history remains available and exact retry returns the original immutable historical result. It never returns a current-acceptance claim. No original R2 read or write is performed for those knowable denials. Loss of current trusted owner/tenant/object read authorization denies even history.

Fresh eligibility, either image, and new decisions first validate stored source/preview/assessment/audit evidence, image rights and the separate human grant. They pass the trusted adapter through every path, check requested image pins before original R2 admission, and recheck the same snapshots before/after byte verification and image return. A changed valid grant or newer preview cannot inherit an old retain decision. Revocation produces an invalidated/blocked view while preserving the old judgment.

Each decision binds complete source, preview, assessment, rules, rights, human grant and trusted media-access identity, actor, reason, version, predecessor, exact operation and payload digest. One guarded D1 batch inserts decision, audit and exact retry result. Its guard binds current D1 rights/grant/session/evidence plus the entire validated history; insert/delete guard cleanup is in the same batch. Duplicate/lost acknowledgements reconcile the original result; altered reuse conflicts; concurrent equal expected-version writes have one winner. Append-only triggers forbid updates/deletes of the three human evidence tables. Grants remain revocable fixture records.

D1, R2 and an external membership resolver do not share one transaction. An admitted R2 fetch cannot be undone if permission changes while it is in flight. Rechecks withhold the response and guarded writes but cannot guarantee against changes after the last external check. Production authorization leases, deadlines, CPU/memory qualification, real auth and hosted durability remain unqualified.

## UI behavior

The original and preview occupy labeled side-by-side panels within the existing single-column phone layout. Decision controls require current matching metadata, both exact image elements loaded with nonzero dimensions, the original source URLs still attached, a meaningful current reason, and no pending operation or technical reason draft. Session changes, refreshes, wrong evidence, stale responses/callbacks, detached/replaced images, image errors and failed refreshes disable human decisions. Reasons are rendered as text, not HTML. Pending retries preserve the original operation ID, reason, version and preview identity.

Technical decision reasons/history, synthetic upload bounds, immutable source checks, bounded sample response reader and visible interface-template revision remain intact. Human preparation decisions do not turn technical approval into content approval.

## Schema and verification

Migration `0004_synthetic_preparation_review.sql` is generated against the current 0003 snapshot/journal, adds four tables and evidence triggers, and performs no updates/backfill. Migrations 0000–0003 and the prior snapshots stay byte-identical. The extra schema is SOURCE only until a separately authorized environment applies it. This task permits disposable local synthetic D1 upgrades, not hosted migrations.

`node ../../scripts/check.mjs full` from this Site runs all base and new suites, lint, TypeScript and one official build per candidate. New suites cover selective donor behavior, stale/image/reason UI state, zero-R2 denial, trusted wiring, exact pins, current-vs-historical authority and additive upgrade. `node ci/human-review-runtime.mjs` exercises the exact retained official build with finite requests in a disposable local Wrangler/workerd D1/R2 store, including upgrade, every bundled image, retain/reload/reject/reload, fault rollback, races, triggers, revoked authority and restart history. Runtime failure is preserved and that layer held without restricted network/proxy/hosting diagnostics or the old request-drain workaround.

Tests are implementation evidence, not independent acceptance. No browser visual/mobile interaction, hosted auth/deployment or production database claim is made here. Freeze source, build and evidence for a distinct read-only reviewer before any next action.
