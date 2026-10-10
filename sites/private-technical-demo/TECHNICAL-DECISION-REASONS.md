# Technical decision reason entry (local candidate, not published)

## Scope and provenance

This supersedes the display-only clarification candidate. The user clarified that the actual missing step was being asked for a reason before either approval or rejection.

Baseline: GitHub PR156 head `54cf63d9af0477017eadc2839d2eeb105a431a5b`, native Site version 2 commit `ff3dc33fe877b13abb7c170c517d44245f1c3145`. The baseline Worker Git blob is `2ebf17e88092fe76cbccf3e78b81660ef68fdb31` in both. A separate candidate was extracted from that native commit. The source checkout and display-only frozen candidate were left unchanged.

The existing Site was re-read on 2026-10-10 and remains version 2, owner-private with no external visitors. Nothing in this candidate was pushed, saved as a Site version, deployed, or shared. PR157 human-content review, its runtime HOLD, and content/Ready claims remain outside scope.

## Behavior

- Approve technical bytes and Reject technical bytes open an explicit reason step; neither sends a decision immediately.
- Submit technical decision sends the exact entered reason. Cancel clears the draft and sends nothing.
- Client and server require 3–128 UTF-16 code units, at least three non-edge-whitespace characters, at least one Unicode letter or number, and no C0/DEL control characters. This rejects empty/whitespace-only and punctuation-only input; it does not evaluate the quality or truth of the explanation.
- The UI explicitly restricts comments to the synthetic sample and says not to enter personal, customer, or sensitive information. The server validates structure, not whether the text contains personal information. Free-form synthetic comments are an intentional change from the previous fixed-string restriction.
- The existing signed immutable decision `reason` field stores the exact text. No schema or migration is added. Current status and history show it via `textContent`; no HTML parsing is used.
- All available reasons, including `Synthetic demo rejection`, use the neutral label “Recorded technical reason”. Text equality never establishes historical provenance. Blank or missing values use an honest unavailable-reason message, not an invented diagnosis.
- Exact already-committed legacy approval retries with blank reasons reconcile the existing record. A new operation with an empty reason is rejected. No history is changed or backfilled.
- Changing sessions or refreshing discards an unsubmitted draft. Repeated action clicks do not replace the chosen decision. A pending submission keeps its original operation ID and reason for recovery, including across reload.
- Stale version/verification errors still refresh the current view and require a fresh decision. The existing byte-check authority, ownership, append-only SQL guards, and publication/content-review fields remain intact.
- VERIFIED still describes current matching bytes; it can coexist with a user's rejection. Neither decision constitutes AI/content assessment or publication approval.

## Changes

- Worker: reason validator, removal of the route's fixed-string restriction, guarded Submit/Cancel UI, safe reason rendering and explanatory copy.
- Original test files: valid approval-reason fixtures and new DOM IDs; one stale-decision UI test now explicitly fills and submits the reason. The old fixed-reason restriction test now tests blank-reason rejection. No unrelated original assertions were removed.
- Added backend reason/replay/immutability tests and focused UI tests.
- Existing local runtime smoke fixture now supplies a valid synthetic approval reason; the runner was not executed.
- Updated the port-boundary text to avoid falsely claiming arbitrary personal notes are automatically detected and rejected.

## Checks performed

Command: `node --test ci/local-contract-tests.mjs ci/reviewer-regressions.mjs ci/reviewer-extra-regressions.mjs ci/hosted-preview-tests.mjs ci/synthetic-codec-tests.mjs ci/reason-entry-tests.mjs`

Result: 129/129 passing, no skips. This comprises the existing 99 tests adapted to the new reason contract, six added backend tests, and 24 focused reason display/entry tests. The codec suite still reports 92 internal checks plus complete nearest-neighbor pixel comparisons.

TypeScript: `node node_modules/typescript/bin/tsc --noEmit` passed.

Official Sites `build-site.mjs`: passed.

SQLite exercises real SQL, guards, transaction rollback and immutability in memory; R2 is an emulator. UI tests run the embedded script against a minimal VM DOM. These are ordinary no-network contract tests, not actual browser or Cloudflare persistence verification.

## Remaining verification and release hold

Independent review is required. This backend-changing patch is not claimed safe to deploy from build/unit results alone. Before deployment, obtain ordinary built-Worker verification of the existing supported synthetic D1/R2 flow with the new reason (submit, persisted reload, invalid reason, idempotent retry, and unchanged legacy history), and actual owner-browser checks of Submit/Cancel, reason entry, mobile layout, and session changes.

No runtime/network/protocol diagnostic experiment was attempted. Such diagnostics remain stopped. Ordinary runtime smoke coverage is distinct from those experiments; it was not run under this assignment's static/unit/build scope. If the supported runtime route cannot complete, report its precise blocker and keep deployment held instead of trying connection/protocol variations. No unsupported route or new runtime was introduced.

## R2 wording correction

Independent review found that the phrase “Synthetic demo rejection” can also be newly entered by the user. R2 removes the inferred legacy label and makes the unavailable-reason fallback neutral. A new regression checks current status and history. No behavior, backend or validation change was made relative to R1.

The controller subsequently reported that the ordinary supported runtime runner failed on its initial 18-byte upload with HTTP 503, before the new reason workflow. This does not attribute the failure to this patch and does not verify reason persistence. No diagnostic retry or connection experiment was performed by this worker. The controller is coordinating ordinary runtime verification separately; the release hold remains pending that evidence.
