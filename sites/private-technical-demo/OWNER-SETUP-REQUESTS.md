# Canonical synthetic Owner setup requests: source/test contract

## Current availability and limits

The accepted persistence contract remains **default-disabled**, with no production membership provider or deployment activation flag. The shipped Worker uses `createDemoWorker()` with its default deny-only Owner service factory. Its API denies before database lookup. The shared Owner surface renders disabled Save/Load and `connect-src 'none'` unless an explicitly injected server service completes a valid scoped current-record read. A caller cannot enable it through request fields or environment strings.

Current task `owner-local-save-reload-proof` prepares source and imported-handler/SQLite/VM tests only. Its source/check/freeze admission does not permit an HTTP listener, application request, Wrangler local D1 command, browser, hosted database or external write. The finite runtime client is not executed against HTTP in this phase. An independent exact-candidate review and separate parent release are required before any real local runtime proof.

There is no Team endpoint or Team membership provider in this slice. The internal scoped query is shared by Owner current-record and operation-readback paths. A future Team surface must receive a separately admitted server-owned policy before it may use a tenant-scoped read. There are no grants, backfills or fabricated Team roles.

Readiness remains **4/32**. Source/build/local test evidence earns no additional checklist credit. No real Momo facts, restaurant/customer data, business-truth confirmation, Ready status, media workflow, publishing or reporting is supplied.

## Explicit server wiring and held local proof

`createDemoWorker({ownerRequestServiceFactory})` accepts only a trusted server construction-time factory. It receives server environment, never a request, actor selector, tenant selector or page boolean. Missing, throwing or malformed factory/service wiring falls back to denial. The new `createOwnerRequestSurface` uses the same service for the page's scoped read and API dispatch, validates returned wire envelopes, and admits `connect-src 'self'` only with the enabled page. Unavailable/corrupt reads leave the independent tab editor usable and saving disabled. Every API request still repeats service access/history checks; an enabled page is not a reusable authorization grant.

The test-only `ci/owner-local-runtime-entry.mjs` imports that same Worker factory. It exposes only `/onboarding` and `/api/owner-setup`, on the fixed `http://127.0.0.1:8792` fixture origin. It strips all caller-supplied Sites identity headers, supplies one fictional identity from server source and accepts only its exact hash and one fixed synthetic tenant. It resolves only disposable `OWNER_TEST_DB`; it never uses hosted membership, grants or a production database binding. The fixture deliberately does not authenticate a human. Origin restriction is additional containment, not real identity authority.

The test-only entry/config/client is outside the shipped production import graph and must be absent from executable official build output. The normal framework routes still use the unchanged default Worker construction. Full checks build that normal application separately. A later test-only Wrangler entry would exercise the shared Worker/service/handler/renderer/client modules, but not `app/onboarding/route.ts`, `app/api/owner-setup/route.ts`, `build/sites-worker.ts` or `vinext/server/fetch-handler`.

The prepared client has two explicit phases: seven requests (page, empty read, create A, read A, intentional exact A replay, update B, read by request ID), then four reads after a separately controlled graceful restart (page, current, A, B). It does not start servers, migrate databases, restart, retry failed requests or certify teardown/database audit. Fixed limits are 10 seconds per request, 120 seconds per client phase and no redirect/retry. Phase markers preserve failures and prevent silently repeating a phase. The surrounding future admission must bind two starts, one deliberate restart, five unchanged local migrations once each, exact executable artifacts, five-minute total HTTP proof, final 1/2/2 database audit and verified teardown. These are held requirements, not current authority or completed proof.

Imported sequence tests use the Worker with disposable SQLite and stub transport. VM tests exercise the rendered page and client with that imported transport. Neither is actual HTTP, D1/workerd, browser CSP enforcement, browser reload/history, mobile, hosted authentication or production durability evidence.

## Identity and one canonical request

- `/api/owner-setup` is a thin route to the existing authenticated Worker. The Worker derives the owner SHA-256 from its existing Sites identity header before dispatch. Authenticity of that hosted header boundary remains unverified here.
- The service accepts only an explicit trusted `resolveOwnerScope` function, returning exactly `kind: synthetic_owner`, matching `owner_ref`, and a synthetic-prefixed tenant. It also requires a trusted database resolver supporting primary-first sessions and atomic `batch`. Missing, malformed, real-tenant or mismatched wiring denies. No request parameter, header, body field, flag or environment string chooses a tenant, actor or role.
- Each `(tenant_id, owner_ref)` has exactly one canonical request. Creation issues a server UUID v4. An update must name that existing request and expected current version. A forged ID or stale version conflicts; a different Owner or tenant cannot query or mutate it. This singleton is a minimal synthetic setup foundation, not a multi-restaurant tenancy design.
- Request ID, tenant, Owner and creation time are immutable. Each accepted operation appends a whole version, authored draft, operation ID, expected previous version and save time. Versions and operation rows cannot be updated or deleted. All drafts and facts are exactly `UNCONFIRMED`; source notes are supplied text, not evidence or truth authority.

## Small write and read contract

POST accepts exactly `{operation_id, request_id, expected_version, draft}`. A create uses `request_id: null` and `expected_version: 0`; updates use the canonical ID and latest version. Operation IDs are client-generated UUID v4 retry tokens, never authority or request identity. Drafts reuse the existing strict schema, exact wording/source-note preservation, category/priority bounds, eight-fact limit and UTC date semantics. Complete fields are required for server save; partial tab drafts remain supported.

The operation equality comparison covers the **complete validated command**, including request ID, expected version and every exact authored string. Object key ordering and JSON whitespace/escape spelling are serialization details; semantic field values are not trimmed or otherwise normalized. Unknown fields, client authority fields, wrong states and invalid values reject. The body is bounded to 20,000 bytes and decoded as strict UTF-8.

GET with no query returns the Owner's current request or explicit null. GET `?request_id=<uuid>` reads that same Owner/tenant-scoped ID, returning 404 if absent or inaccessible. GET `?operation_id=<uuid>` returns the exact immutable version produced by that operation (or null) plus the latest current version. At most one allowed parameter is accepted. Unsupported methods or paths do not mutate anything. POST requires matching Origin, the existing synthetic intent header and, when provided, same-origin fetch metadata. All responses are private/no-store.

A successful response has exactly `{schema_version, synthetic: true, request, operation}`. Both record variants share the same binding and immutable version schema. The client validates all fields, Owner, unconfirmed state, exact submitted draft, operation ID, expected version, binding continuity and version monotonicity before displaying a saved operation. JSON parse success alone is insufficient.

## Atomicity, retries and conflicts

Creation binding, version and operation evidence are written in one D1-style atomic batch. Updates append version and operation in one batch. Uniqueness plus a sequential-version trigger admit one winner under concurrent create/update contention. An operation row is bound to the same request/Owner/tenant/version and exact draft. Failures injected at every batch position roll back all newly attempted evidence while preserving previous records.

Exact operation replay returns its original immutable version, even if the current request has subsequently advanced. Reusing the same operation ID with different valid command fields returns an operation conflict. Concurrent identical operations converge on the same result. No generic framework, outbox, cross-service transaction or external dispatcher is added.

After a batch error the service first rereads the same operation. A committed operation with a lost acknowledgement can be confirmed without another write. When no matching operation exists and the expected version has advanced, the service returns a version conflict. Otherwise the outcome is unknown; inaccessible readback never becomes success or definite failure. A successful batch is also reread before returning success. Primary-first database sessions are required, but real D1 transactional/replication semantics are not established by SQLite tests.

## Editor state and interruption behavior

Tab-local draft storage remains separate and unchanged in schema. The saved section never overwrites it, including on readback, error, stale update or conflict. Editing/cancel/Keep, repeated callbacks, reset, navigation fencing and storage-failure behavior remain covered by the predecessor suites.

When explicitly enabled in a trusted test wiring:

1. Load the current server request. Loading does not replace tab edits and requires another current draft review before saving. A first Save without a loaded base only performs that read and asks for review; it does not silently rebase and write.
2. Save captures one complete reviewed command and persists its retry token and exact payload under a separate owner-scoped tab key **before** POST. If that write fails, nothing is sent and the editor remains usable. Busy/double-click guards permit only one in-flight operation.
3. Display `pending` until a structurally and semantically verified acknowledgement/readback. New edits made while waiting remain unsaved local edits; they are never folded into the pending operation or overwritten by its response.
4. A missing or invalid acknowledgement triggers one read-only lookup of the same operation. If still inaccessible or absent, keep `unknown`, retain the pending bytes and disable new saves. The user may check again or explicitly retry the same exact command. Reload restores that pending command for reconciliation, never automatically sends it.
5. A definite version conflict retains edits, requires a fresh read and review, and preserves the previously verified binding. No automatic last-writer-wins update is performed. A successful old operation followed by a newer saved version is also labeled conflict and requires review.
6. Draft reset/cancel affect only the draft. They never clear pending retry state or remove canonical history. Pending-key removal failures are reported; a stale retry copy safely reconciles again on reload. Corrupt/unreadable pending state blocks new saves without deleting its bytes.
7. Pagehide clears visible data and fences late acknowledgements/stale controls; durable server state and the pending tab token are untouched. Fresh server identity is requested on history restoration.

Tab storage can disappear when a tab closes, and duplicated tabs may begin with copied data. If a retry token is lost, the server singleton and required current read prevent duplicate request creation; exact attribution to the lost operation cannot be claimed from equal draft text alone. There is no general network deadline guarantee, real browser-history proof, phone/keyboard/accessibility acceptance or hosted sign-in proof.

## Migration and verification scope

`0004_synthetic_owner_requests.sql` appends to the exact safe four-entry migration journal; it does not edit existing migration bytes. It introduces three empty synthetic tables plus constraints and immutable-history triggers. The schema source mirrors its tables, indexes and foreign keys; custom trigger logic remains in the migration. Disposable upgrade tests preserve preexisting session/evidence bytes and old immutability triggers. No hosted migration was run or authorized.

The full local runner includes the new imported-service/handler/SQLite suite and VM client suite alongside all existing media, rights, reason/history, marker, transport, publication-gate and codec checks. Freeze evidence distinguishes source, complete built output, build log and emulated acceptance from deployment/runtime proof. Independent exact-candidate review is required; author test success is not self-approval.

## Reviewed correction: complete evidence and immutable readback

Independent review rejected predecessor candidate `1f88e65c573b8b6d527712650406e62898a5d613` for two evidence-consistency gaps. The original candidate, successful build and reject report remain preserved. This correction is confined to the service, client, focused regressions and task/contract documentation. No migration, schema, route, authorization, default capability or media behavior changes.

Before any current read, exact-operation read/replay or append, the service now reads the complete scoped binding/version/operation chain in one SQL statement. LEFT JOINs preserve incomplete rows for rejection. A scoped operation tally distinguishes true absence from orphan evidence. Every version must be contiguous, use the same validated immutable binding, have non-regressing timestamps and exactly one matching Owner/tenant operation, and match that operation's strictly validated complete command. Older malformed evidence cannot hide beneath a valid latest version. Missing, malformed, mismatched or discontinuous evidence makes the state unavailable and cannot become an append base. After an attempted batch, an inaccessible or invalid audit remains an unknown outcome; it never becomes a successful acknowledgement.

The client retains validated snapshots of versions it has seen. Both current-load and save/reconciliation replacement paths require exact validated-record equality for any known version, alongside the existing binding and monotonic-current-version checks. Changed payload or metadata at an already verified version stays unknown, preserves the previous verified snapshot and tab edits, and requires a successful fresh load/review before another write. Identical reads remain valid, and genuinely later valid versions retain the existing compare/review flow.

The regression fixtures include all eight migration triggers and foreign keys intact while inserting incomplete/malformed history, including older corrupt evidence beneath valid newer rows. A separate read-result fault fixture exercises a discontinuous snapshot. VM tests prove missing operation evidence never displays confirmed, and changed priority, operation metadata or timestamp at a known version cannot replace its snapshot or allow a new write.
