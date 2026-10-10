# Veroxa private synthetic demo: local port boundary

## Status

This is a **local implementation candidate**, not a deployed Site. The official Sites Vinext starter builds the existing Worker handler through two thin routes and its supported D1 migration integration. Fifty-seven local contract/regression tests and TypeScript checks pass. One new owner-private Site was registered after explicit approval. Its source credential is held only in session memory. No deployment, hosted data, paid commitment or public sharing has occurred.

The source baseline is private PR151, commit `c4dccbda674d387f40e90fd52da5d5584fa2e36f`. Relevant baseline source hashes are recorded in `evidence/baseline-manifest.json`. Unchanged baseline modules under `ci/baseline/product-os/` exist only for cross-validation; they are not in the Worker artifact.

## Narrow port boundaries

1. **Hashing and record validators.** The strict tenant/intake/receipt/outbox validators are retained inside isolated namespaces. Node `crypto` becomes Web Crypto SHA-256, Buffer base64 becomes browser-standard base64, and dependent digest validators are asynchronous. Canonical JSON stays byte-identical. The port's receipt, verified-object, original and logical-event outputs pass the original PR151 validators. Original receipt, intake-intent and event builders reproduce the same records from the port's inputs.
2. **SQLite to D1.** Request code uses async `prepare().bind().first()/all()` and `batch()`. It never uses `node:sqlite`, filesystem access, request-time schema creation, manual D1 `BEGIN`, or an in-memory production fallback. Database tables are schema-only migration candidates in `db/0000_private_demo.sql`.
3. **Filesystem to R2.** Every original is written with `If-None-Match: *` and a SHA-256 checksum. A real bounded object-body read, hash, byte count, declared media type and R2 object version are checked before acceptance and for every current technical review/decision. The application exposes no overwrite or delete route.
4. **Identity.** The intended deployment MUST be confirmed native owner-private Sites. Sites dispatch owns sign-in and owner-only admission; the Worker requires its documented `oai-authenticated-user-id` on every page/API route. Only a SHA-256 reference is persisted. A service bypass token without visitor identity is insufficient. Local test headers are fixtures and do not establish hosted authentication. Do not expose the Worker behind a different proxy that trusts arbitrary client headers.
5. **Synthetic roles and rights.** Tenant remains `synthetic.restaurant`. Role/purpose/authority are fixed server-owned fixtures. Identity establishes visitor ownership, not production Team membership. Clients cannot supply tenant, role, database, authority, timestamps, media type, object locator, or failure-injection controls. Both new technical decisions require a user-entered, bounded reason about the synthetic sample. The UI prohibits personal, customer, or sensitive information; validation checks shape and length, not the semantic content of the text. Legacy fixed-reason rejection and blank approval records remain readable. See `TECHNICAL-DECISION-REASONS.md` for the reason-entry candidate and its verification limits.
6. **Phone UI.** One responsive page selects bundled sample bytes, sends those exact bytes to the server, lists persisted sessions, performs fresh current-byte checks, and submits approve/reject technical decisions. UI state is never accepted as current authority or eligibility. Session storage holds only a pending client operation for safe retry; authoritative records remain server-side.

## Exact identity and non-equivalence map

- Baseline fixture owner `sha256('synthetic-owner')` is replaced by `sha256(Sites site-scoped user ID)`. Receipt principal and operation ownership bind to that value. Baseline technical reviewer `sha256('synthetic-team-reviewer')` is replaced by the same signed-in owner reference exercising a synthetic reviewer role.
- Tenant, record schema names, canonical hashes and receipt/event/review/decision binding keys are preserved. This does not migrate existing SQLite data or reuse old record IDs.
- Session and object IDs are deterministic hashes of owner + upload operation, shortened to the baseline's 64-character identifier limit; database uniqueness plus exact payload reconciliation protect operation reuse.
- Storage provider is `sites.r2`, instead of `local.original`. Storage object identity remains the server-derived object ID. The schema-compatible storage version is `version.` plus the first 48 hex characters of SHA-256(R2 version). The full R2 version is retained in the session result and checked on every read. Storage locator binds to the deterministic private bucket key.
- The receipt-derived intent retains the reviewed `product.intake/local-commit/v1` digest basis for compatibility. This names a stored commit fact, not a distributed transaction guarantee.
- Receipt + intent + event + original + verification result + technical-review record + accepted session/result commit in **one** guarded D1 batch. PR151 separated several of these local stages. This bounded demo uses one immutable successful verification attempt (`1`) per accepted sample; it does not expose background job queues, leases, rerun scheduling, or production worker claims.
- The demo admits only two bundled 18-byte synthetic PNG-signature samples. They are byte fixtures, not claimed decodable images. Format validation is NOT_PERFORMED. Maximum accepted upload size is 200,000 bytes, but only exact catalog hash/size passes. Up to 30 sessions per owner, including pending sessions, are admitted using an atomic SQL count guard.
- Pending sessions retain the original 600-second expiry. Stored-but-unreceipted bytes can be reconciled only using the same owner, operation and bytes within that window. Expired orphan bytes remain private and unreceipted; no automatic deletion or fake recovery is claimed.

## Transaction and recovery guarantees being tested

- A failing SQL precondition inserts `0` into a `CHECK(ok = 1)` guard. It aborts the entire batch. This is not a zero-row update followed by unguarded inserts.
- Upload acceptance checks exact pending session version, owner, payload digest and session record. All accepted records and result are inserted together. Failure leaves the reservation and any R2 bytes but no partial accepted chain.
- Decision mutation checks exact accepted session binding/result, current version and expected decision version inside the same batch as decision + idempotency operation. History and operations have no-update/no-delete triggers.
- Retry/commit races reread persisted operation state. Matching payload reconciles the original result; changed payload conflicts. A lost acknowledgement is never silently treated as a new action.
- Current review rebuilds receipt, intent, event, original, result and review from their source-bound inputs, verifies hashes, reads current R2 bytes, then derives current technical status. Historical approval does not override currently failed verification.
- **No cross-D1/R2 transaction exists.** R2 readback is a point-in-time observation. External administrative mutation after a byte read is outside the database transaction. The Worker cannot delete or overwrite originals, and every later view or decision rereads them. No power-loss, multi-region, hosted durability or full distributed-exactly-once acceptance is claimed.

## Verification evidence and limits

`ci/local-contract-tests.mjs` uses Node24's actual SQLite engine for the adapter's exact SQL statements and parameter binds. Constraints, triggers and rollback execute in SQLite, not in a JS approximation. The R2 harness is an explicit in-memory binding contract emulator whose bodies are real byte streams. Faults inject SQL statement failure, acknowledgement loss, contention and byte/version corruption. Tests additionally cover HTTP routes, origin rejection, owner isolation, source/hash validation, pending expiry, operation replay, cap enforcement, mobile markup and embedded-script parsing.

An additional smoke test ran the built official Vinext Worker in local Wrangler/workerd with local D1/R2 persistence and the generated migrations: upload, readback, review, decision, idempotent replay and persisted reread passed. This still is NOT deployed D1/R2 acceptance, browser visual QA, accessibility certification, iOS layout verification, or a tested iOS ChatGPT sign-in flow. No browser process was launched; the prior browser permission denial was respected.

## Supported build and deployment gate

This R2 candidate uses the official supplied Vinext starter. The core handler lives in `worker/index.js`; `app/route.ts` and `app/api/[...path]/route.ts` delegate existing requests through `env` from `cloudflare:workers`. The UI and backend contracts have not been migrated into a separate framework implementation. The official Vite configuration, Sites plugin, Worker wrapper, package declarations, lockfile, and install/build helpers are retained.

`npm run db:generate` produced the five-table schema migration. `npm run db:generate -- --custom --name immutable_records` produced the custom migration slot and metadata; its SQL contains the six append-only triggers. Migrations are schema-only. The unchanged official build copies SQL, snapshots and journal into `dist/.openai/drizzle`. The actual generated SQL runs in the real-SQLite tests. No journal or snapshot was manually fabricated.

The documented migration-packaging gate is resolved locally. Local build succeeds without a project ID. Site `appgprj_6ac9803e69f88191b401acfa86903a0b` is registered with native owner-only access (custom allowlist containing only the owner, no groups, editors or external visitors). Approved logical bindings are `DB` and `BUCKET`. The deployment is pending independent review; stop on quota, upgrade or new-charge requirements. Stop for any paid commitment or upgrade. Preserve the returned Site identity, credentials via stdin only, owner-private audience, and exact pushed-source/archive relationship using the official Sites workflow. The binding-declared official build passes. Review the exact candidate before any deployment.

## Focused R1 repair record

R1 remains intact in the separate original candidate. The independent reviewer found five issues: session expiry during awaited R2 work, backdated acceptance/verification timestamps, stale/out-of-order review selection and enabled stale actions, terminal expiry retaining an impossible retry, and incorrectly displayed fixture sizes.

R2 rechecks expiry after readback, timestamps acceptance/verification at that boundary, and additionally requires `expires_at > unixepoch()` inside the same aborting SQL acceptance guard. The database-time guard fences expiry during network/batch delay. Current review rebuilds from the persisted accepted timestamp and verifies it is inside the original session lifetime. Local clock-control tests register SQLite `unixepoch()` against their test clock; production code has no injected-clock path.

The UI clears active review immediately on selection change, disables decision controls while loading, and accepts a response only if both request generation and session selection still match. Terminal expiry clears only the client retry operation, explicitly preserves server history, and lets the user start a new upload. Display sizes are derived from fixture bytes: both are 18 bytes. The fixtures remain intentionally synthetic PNG-signature byte samples; no decodable-image or format-validation claim is made.

The 57 passing tests comprise 32 executor contract tests, the reviewer's 18 R1 reproductions, five additional reviewer boundaries, and two truthful-refresh-status regressions. Those copied tests are not a substitute for an independent final review. The duplicate-click regression now awaits the first click's returned promise rather than a timing-sensitive loop of 100 event ticks.

## Primary implementation references

- D1 batch transactions and rollback: https://developers.cloudflare.com/d1/worker-api/d1-database/
- R2 conditional writes, checksum and object-body API: https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
- Sites public-beta included plan limits: https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites

## R3 truthful refresh repair

R2 review identified a remaining swallowed-error path in the UI. The small R3 correction propagates review-loading success/failure through list loading, clears the checking label on failure, and distinguishes saved mutations from failed subsequent reads. The same result check is applied after stale/conflicting decisions. A committed operation never recreates an obsolete retry solely because its follow-up read failed. All core storage/record logic is unchanged from R2.

Local runtime setup encountered an unavailable inherited Wrangler config directory, corrected using the tool-supported XDG_CONFIG_HOME pointing at ignored writable local state. A server running in a separate execution call could not be reached from another call; the reproducible runner starts the official preview and performs its checks in one process environment, then terminates its owned process group. No browser was launched and no external error report was sent.
