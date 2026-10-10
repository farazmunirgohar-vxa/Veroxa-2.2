# Human media review: local synthetic candidate

## Outcome and scope

The existing media/session screen now compares the exact stored original and derived preview, then records an explicit human judgment: **retain for preparation** or **reject for preparation**. Rejection requires 1–128 characters and rejects control characters. Reasons render as inert text. Nothing is deleted. Historical technical and preview `NOT_PERFORMED` records remain unchanged; human review is a distinct later record.

This candidate extends `sites/private-technical-demo` from private PR156 commit `54cf63d9af0477017eadc2839d2eeb105a431a5b`. It is local source and synthetic verification only. It creates no other app and makes no remote Site, GitHub, customer-data, credential or spending changes. Deployment, authenticated hosted acceptance and restaurant readiness require separate approval/evidence.

The existing exact-hash JPEG/PNG allowlist, codec, image rules and production identity adapter are unchanged. No arbitrary image intake, AI enhancement, dish/ingredient inference, restaurant-truth confirmation, legal-rights determination, Ready package, scheduling or publishing is added.

## Authority and current status

- Site authentication continues to scope an owner-private session. It never grants real Team membership.
- A new fixed-image upload atomically provisions a separate, explicitly synthetic reviewer grant with its own deterministic actor digest, session, tenant, owner, revision, expiry and read/retain/reject permissions. The actor differs from the login owner digest. There is no client role selector or grant-writing API.
- Existing sessions receive no backfilled human-review authority. Their technical evidence remains readable, but human decisions fail closed until a new synthetic sample workflow supplies the explicit fixture grant. A login alone cannot create a missing grant.
- The existing current processing/internal-review/crop-resize permissions are a second required synthetic rights gate. Neither fixture ledger establishes real legal ownership.
- `current_eligibility` means that a new judgment can be submitted with fresh current evidence and grants. `human_status` and `current_acceptance` separately describe whether the latest historical judgment still applies. A grant revision change can invalidate a prior retain while allowing a new judgment under the current grant. Revocation, expiry and changed evidence deny current acceptance without erasing history.
- Technical verification, human judgment, restaurant truth, legal rights, Ready and publication approval remain separate fields.

## Evidence and persistence

Each immutable decision includes the complete tenant/session/receipt/event/job/verification binding; owner and distinct synthetic actor; action grant and revision; object identity, original reference/hash and storage version; exact preview ID/hash/record, assessment and rules identity; rights snapshot/revision; expected version, new version and predecessor; operation ID, payload digest, judgment, reason, server timestamp and bounded intended use. Audit evidence and the exact retry result are stored separately and validated on history reads.

`demo_human_decisions`, `demo_human_audit` and `demo_human_operations` are append-only through SQL triggers. `demo_human_review_grants` is server-owned current fixture authority. Migrations 0004 and 0005 are additive; migrations 0000–0003 are byte-for-byte preserved. No old technical record is relabeled as human-reviewed.

A D1 batch atomically:

1. Checks exact current session and all seven original receipt/verification records, current permissions and reviewer grant including database-clock expiry, preview record and BLOB, assessment/audit, expected version and the entire validated predecessor chain including audit and retry mappings.
2. Inserts the decision, audit and original operation result.
3. Clears the temporary guard.

Competing expected versions have one winner. Exact retry returns the original historical result even if subsequently superseded or revoked; it is not a claim of current acceptance. Changed payload with the same operation conflicts. Lost acknowledgements reconcile against the immutable chain/result. Reads independently reevaluate current eligibility. Historical reads remain owner-scoped and preserve revoked judgments for audit.

Actual original bytes, storage version and hashes are re-read immediately before committing and on current evidence reads. D1 and R2 are **not one distributed transaction**. The application uses create-only originals and never overwrites them; a privileged out-of-band R2 mutation cannot be made atomic with a D1 commit. Later reads fail closed and invalidate acceptance when such a mutation is observed. No cross-service atomicity guarantee is claimed.

## UI and HTTP

The same screen displays original and preview side by side, exact evidence, distinct statuses and append-only histories. Human image URLs pin the exact original reference or preview ID; a changed identity returns an error rather than substitute pixels. Both current images must load before either human action enables. Selection, request generation, image generation and current DOM element are checked on callbacks. Failed refreshes, stale responses and image errors disable human decisions. Pending requests persist the exact operation/payload for reconciliation; double clicks do not create a second operation. All responses/images remain private and no-store.

New endpoints:

- `GET /api/human-review?session=…`: history plus separately evaluated current status.
- `GET /api/original?session=…&evidence=…`: exact freshly verified source image.
- `GET /api/preview?session=…&evidence=…`: exact freshly verified preview; old technical one-parameter reads remain supported.
- `POST /api/human-decision`: exact binding, preview ID, expected review version, operation ID, judgment and bounded reason. Actor, owner, role, grant and eligibility assertions are not accepted from the request.

## Verification and limits

Run all Site regressions with:

    node --test ci/*tests.mjs ci/*regressions.mjs
    npx tsc --noEmit
    npm run build
    mkdir -p evidence
    node ci/hosted-preview-runtime.mjs
    node ci/human-review-runtime.mjs

The new backend tests cover authority/rights expiry, revocation and revision; cross-owner and forged roles/actors; source/preview/binding corruption; replay, concurrency, dropped acknowledgement and failure at every batch step; predecessor audit/operation corruption; immutable history; fresh preview noninheritance; and no truth/Ready/publish effects. New DOM/VM tests cover both image loads, stale callbacks, detached nodes, same-session rereads, selection changes, duplicate clicks, pending reload, errors, bounded rejection and inert reasons. They are executable DOM-contract checks, not browser rendering or phone acceptance.

The local workerd runner uses injected synthetic identity, actual local D1/R2, migration upgrade, immutable evidence, concurrent requests, SQL-trigger-injected rollback at all five batch steps, rights changes and process restart. Passing local runtime checks do not prove the hosted identity boundary, hosted CPU/memory limits, real browser/phone visuals or production integration.

The final frozen manifest and accompanying test outputs identify the exact candidate for independent review. The executor does not self-approve publication or deployment.

### Refusal stream lifecycle: inherited runtime limitation remains

The exact untouched PR156-equivalent native build also exhibits local forwarded-body failures: 36 legacy technical-decision refusals produced 42 stream errors and eight false 503s. The official generated `no_bundle: true` configuration omits Wrangler's normally injected body-consumption middleware. Assets forwarding exposes this path. A bundled minimal worker is not an equivalent control.

The candidate discards refused input without retaining it, for at most 200,000 bytes and 50 ms, then cancels excess or stalled input. It preserves the original refusal status and JSON error; authentication and origin checks are not weakened. Controlled candidate runs of 36 legacy and 36 human refusals now return all expected statuses with zero body errors. Six direct tests prove finite-body completion, byte bounds and timeout behavior.

This is **not a complete upstream repair**. Independent actual-workerd tests of the same bounded helper show that 400,000-byte refused requests still trigger upstream stream errors and false 503s on subsequent small requests; delayed input exceeding the cleanup deadline still triggers stream errors. Those paths remain failed/unresolved, despite bounded application resource use and denial semantics. The finite synthetic workflow's runtime result must not be generalized to arbitrary, oversized or slow incoming bodies, hosted robustness or production readiness.

The unchanged original Sites entry, assets configuration, identity adapter, dependency lock and hosting metadata remain in place. Diagnostic asset removal, connection changes, worker-first routing and direct-POST dispatch were not retained. The runtime harness consumes its response bodies, never retries around assertions, checks the stream-error signature, and separately preserves failed attempts and boundary evidence.

Related primary upstream reports: [workerd #918](https://github.com/cloudflare/workerd/issues/918), [workerd #7634](https://github.com/cloudflare/workerd/issues/7634), and [workers-sdk #15709](https://github.com/cloudflare/workers-sdk/issues/15709). No supported released fix for all overflow/slow POST cases was established in this task.

### Lint boundary

Focused lint on the new implementation/tests and changed schema passes. The full repository lint command still reports two preexisting `no-this-alias` errors in unchanged `ci/local-contract-tests.mjs` and `ci/hosted-preview-tests.mjs`, plus existing warnings. Those predecessor test files remain byte-for-byte preserved. A full lint pass is not claimed.

### Final local evidence

- 224 Site tests pass: 99 predecessor tests, 95 new adversarial backend cases, 24 DOM/VM cases and six bounded refusal-body cases. The codec also reports 92 internal checks.
- 118 unchanged Node/shared reference tests pass against 70 source/test files verified byte-for-byte against the exact PR156 remote tree.
- Official build, TypeScript noEmit, focused lint and source-versus-packaged migration comparison pass.
- Existing preview workerd suite passes. The new finite synthetic workflow passes all 119 HTTP checks, with zero stream-error signatures, actual five-position D1 rollback injections, version concurrency, migration preservation and restart persistence.
- Separate oversized/slow cleanup tests remain failed upstream cases as described above. Full lint has two inherited test-harness errors. Real browser/phone visuals, hosted identity, hosted CPU/memory and production readiness remain unverified.

These are executor-observed results for independent review, not self-approval to publish or deploy.
