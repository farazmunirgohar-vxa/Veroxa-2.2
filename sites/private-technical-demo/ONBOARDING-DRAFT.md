> Successor note: this file describes the accepted tab-local predecessor. The current additive [request persistence contract](OWNER-SETUP-REQUESTS.md) adds tested save/readback source with default Save/Load disabled. Its narrower current availability and activation limits control.

# Synthetic Owner setup draft

## Outcome and strict boundary

`GET /onboarding` is a separate Owner setup screen linked from the existing technical demo. It uses the existing owner-private Sites identity header contract. Directly invoking the imported Worker in tests does **not** prove hosted sign-in, restaurant ownership, Team membership, or production tenant isolation.

The editor starts empty. A synthetic restaurant label (maximum 80 characters), one priority (`lunch`, `dinner`, `weekend`, `weekday`, or `catering`), and one to eight fact proposals make up a draft. No Momo address, menu, price, hours, rights, or permission is supplied or inferred. Real restaurant and personal information are outside this slice.

Each fact contains a category from the existing truth vocabulary, exact wording (maximum 128 characters), applicable start and end dates, an optional source note (maximum 128 characters), and the fixed status `UNCONFIRMED`. Dates are UTC calendar dates; start is inclusive and end exclusive, strictly later than start. A one-day interval ends the following day. Malformed dates, C0/DEL controls, oversized strings, unknown keys, invalid categories and unsupported schema versions are rejected.

Partial proposals can be kept. The summary explains missing or invalid fields. The only draft states are **Draft incomplete** and **Draft complete**. Complete means that required fields in the current draft have passed a field-completeness review. Any edit clears that review; reload requires review again. It is not truth confirmation, evidence eligibility, a restaurant readiness decision, publication approval, or pilot completion. Source notes are supplied text only. URLs are never visited or elevated into evidence.

## UI and recovery semantics

- Restaurant label and priority edits update the live summary and attempt a tab-local save.
- A fact editor is staged separately. Keep adds/replaces a proposal; Cancel discards staged changes. Open fact edits are explicitly unsaved and block review/reset until kept or cancelled.
- Keeping an incomplete but well-shaped proposal is allowed; malformed values remain in the usable editor for correction.
- Repeated add, keep, review, remove, reset and cancel callbacks cannot produce duplicate proposal commits or apply a stale remove to a newer row.
- Reset asks inline before clearing the current owner's tab copy. Cancel and edits dismiss that reset request. Failed removal leaves an empty editor with an explicit warning that an older saved copy may return.
- History navigation clears the visible draft and fences old callbacks. A restored page requests a normal page reload for fresh server-derived identity before displaying stored content. This source behavior has only been exercised with event and location stubs.
- Entered text is assigned through DOM `textContent`/`value`. There is no HTML insertion, form submission, remote source fetch, or client-side API call.
- Responsive CSS, labels, focus-visible styles, status announcements and basic focus handling are present in source. Visual, keyboard, screen-reader, phone, browser and hosted acceptance remain **unverified**.

## Convenience storage, not business truth

The only draft persistence is `sessionStorage`. The key contains the draft schema version and the server-derived SHA-256 signed-in Sites owner reference. The envelope must match both that reference and the schema; owner A's envelope copied into owner B's key is rejected. Raw account IDs are not embedded. The owner reference is a storage namespace, not a credential or proof of restaurant membership. Same-origin scripts and a person using browser developer tools can modify tab storage, so none of its content is authority.

Storage is tab-local convenience, **not durable, canonical, or synced**. A browser-duplicated tab may receive a copy at creation; those copies do not subsequently sync. Closing a tab or browser behavior may discard it. Storage reads, writes and removals are guarded; a failure does not disable editing, invent a successful save, or silently delete a corrupt copy. The editor indicates when a stale previous copy could remain. It does not synchronize or migrate any existing technical-demo pending operation.

## Reuse and server integration

`worker/onboarding-draft.mjs` is a self-contained pure constraint factory used by source tests and embedded as the identical factory in the page. The limited truth-category, text-bound and interval semantics are pinned in `ONBOARDING-REUSE-PROVENANCE.json`. Baseline `claims.mjs` and `authority.mjs` explain why exact words and source evidence are distinct; they are not imported into the Worker or copied as authority endpoints. No ledger, confirmation call, append operation, receipt, evidence rank or claim eligibility exists in this editor.

The only application additions are the existing-pattern thin GET route, authenticated Worker GET branch and navigation link. The branch retains no-store/nosniff/referrer/permissions protections and a nonce-bound script CSP. This page is stricter than the original: `connect-src 'none'`, `img-src 'none'`, and `form-action 'none'`. Existing technical-demo auth, API behavior, media rights, schemas, dependencies, hosting configuration and migrations are unchanged.

No D1, R2, Supabase, media or provider binding is read or written by the new GET or client editor. There is no POST draft endpoint, backend submission, AI/model call or hosted operation. Imported-handler tests deliberately supply bindings that throw if accessed.

## Candidate checks and limits

New local suites: `ci/onboarding-draft-tests.mjs` and `ci/onboarding-page-tests.mjs`, routed through the existing `scripts/check.mjs` fast/full plans. Tests include donor parity and byte provenance, partial and complete drafts, bad types/shape/bounds/dates, inert script-like strings, tampered and corrupted storage, owner separation, storage exceptions, staged edits/cancel/reset, repeated actions, stale validation, navigation and route headers. Full checks retain all predecessor regressions, lint, TypeScript and an official build. The initial successful build is preserved but superseded: source review identified potential overlap between the inserted root navigation and the existing revision block negative margin. A source regression now places navigation after the intro, away from that margin. The parent explicitly authorized one additional build to bind this actual layout correction. No runtime or browser was used.

Tests are imported-source and VM/DOM stubs only; no HTTP server, runtime harness, browser, hosted test, deploy, PR publication or default-branch change is part of this slice. Build success is a packaging result, not runtime or product acceptance. The frozen source, patch, build manifest and complete logs live in the separate candidate evidence bundle. Failed attempts, if any, remain there. Independent review is required before any further disposition.

First-restaurant readiness remains **4/32 (12.5%)**. No complete-checkpoint artifact or readiness credit is claimed for this draft editor.
