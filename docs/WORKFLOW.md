# Current build and release workflow

## Current boundary

The usable source merged in [PR162](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/162) onto `Veroxa` at `45347a4ba9cea55db2f97f86cae4fa2e83b79f82`, tree `23f7be5e46f764a75a4f28c9684d7bd5780aa2b4`. Workflow preparation is preserved in unmerged draft PR163, remote head `745732f14291d23f840390278c46bfc90023af0c`, tree `d90c8fe4395b6236897e85154c054d7f3dcac4a4`. This restricted continuation starts from that exact tree without changing the default branch.

The corrected Owner request contract is independently accepted and preserved in private draft PR170 at head `4b9a0e6a9dc89c4b0d8e2dfd7815a4ca7a0b08cc`, tree `f624ed8c366d986b9fb187b70064098bff60ab55`. Its sole remote parent is PR169 head `524d6beb575a4051dbf84840ebf1b4fe83b6b328`, on the safe PR166 lineage. The rejected original candidate `1f88e65c573b8b6d527712650406e62898a5d613` and its failed review remain preserved. PR170 closes R1 complete-history validation and R2 immutable client snapshot reconciliation. None of that evidence establishes Owner HTTP/runtime saving.

**Current admitted task: `incoming-body-application-bounds`, SOURCE / CHECK / FREEZE only.** Dispatch identity: `incoming-body-application-bounds-20261011T2111Z`. The existing parent `01a12123-0cfc-7299-bf9f-4bb4993690f7` coordinates; `/root/design_bounded_request_handling` is the sole source owner under PR170's exact ACTIVE admission. The source base is accepted private draft [PR173](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/173), head `8c275a3875b57e2dd495aec813e2cecec25d7168`, tree `de8e92fd883e6b1e0c01ab43b262e9e255d1e1b2`. A verified complete-tree local snapshot may represent this base with an explicit remote mapping; it is not raw remote commit ancestry.

The predecessor Owner proof is COMPLETE for its bounded Worker-layer scope. [PR174](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/174), head `7250204ff0c37114afd23e4faa54c6265f4c04c4`, tree `ea510af9120eb3fbb85eb841303ae9cd20f4ed1c`, preserves its 70 evidence files over unchanged PR173 source. Independent acceptance covers eleven ordinary local save/replay/update/restart requests and the separately revised snapshot audit. Full integrity/UNIQUE/index consistency, browser/framework/hosted behavior, the historical 503 cause and whole-workflow reliability remain unverified. Prior failures remain preserved. Default Owner saving is still disabled; no production membership or activation flag is wired.

Outcome: bound application waiting/retention for the four incoming-body paths and prevent late body results from reaching parsing, service calls or storage. One fixed 5,000 ms application scheduling deadline, unchanged 20,000/200,000/4,096-byte caps, one reader/outstanding read, cap-sized copying buffer, and at most 1,024 empty chunks. Early refusals remain body-untouched. No application cancellation, draining, clone, tee or background lifetime extension is added. Unread bodies and unresolved reads/cleanup remain native-owned and unconfirmed. The incoming-only helper must not change the shared R2 reader or storage call sites.

Exact mutable paths: `AGENTS.md`, this workflow, `scripts/check.mjs`, `sites/private-technical-demo/OWNER-SETUP-REQUESTS.md`, and under that Site `worker/incoming-body.mjs` (new), `worker/owner-request-handler.mjs`, `worker/index.js`, and `ci/incoming-body-tests.mjs` (new). Handler/Worker changes are limited to the import, incoming reader replacement and existing route-local error mappings. All services, clients, contracts, surfaces, schema/migrations/journal, framework adapters, fixtures, dependency inputs, hosting, rights/media decisions and R2 reader bytes remain excluded. Local generated evidence/build outputs stay outside frozen source. No installation or dependency substitution.

Limits: verify complete base bytes/modes/tree and all reused dependencies before edits/checks; one implementation batch; at most two focused imported-helper/handler/SQLite/VM aggregate attempts, with the second only after one explained regression-backed correction; then `node scripts/check.mjs full` once including one official build. Stop at the first failed full step and preserve later stages as unrun. Freeze source, permitted patch, complete build, logs, dependencies and integrity receipts; no post-freeze edits. Release ownership for a fresh independent read-only review before acceptance. Source publication, runtime and successors require separate parent release.

Source acceptance requires fixed total deadlines (not idle resets), observed byte caps and defensive empty-chunk bounds, strict byte validation/copying, one reader/release attempt, observed read rejections, late-result fencing, timer cleanup, immutable honest cleanup snapshots and independent per-call state. Existing status/error/security headers and auth/Origin/default-deny/history/idempotency semantics must remain unchanged; early refusals never acquire a reader, and body failure cannot reach service/storage writes. Existing Owner and media success/history suites must remain passing.

No HTTP listener/application request, Wrangler runtime/D1 command, negative transport sequence, browser, denied diagnostic, hosted operation, credentials/security change, provider/model call, cost, merge or deployment is admitted. This is application-level hardening, not transport recovery. The exact official framework/application-adapter transport release gate remains unresolved; no source-only claim or Worker-fixture result may close it. Facts remain UNCONFIRMED and readiness stays 4/32.

The published [owner-private Site](https://veroxa-private-technical-demo.fgohar1.chatgpt.site) is version 4, native source `9a48f58bf4692b735c799b4825719e58a3b697c8`. This does not mean these workflow changes are deployed. The merge includes a reviewed test-only lint cleanup. User-confirmed mobile reason entry and saved history are acceptance evidence, not a complete accessibility/authentication audit.

## One ordered queue

This is the only active task projection in this curated codebase. Historical checkpoints, PRs, and branches retain evidence but do not create active tasks. Update this queue when ownership/disposition changes; do not create another active queue.

| Order | Task | State / owner |
| --- | --- | --- |
| 0 | Independently review and preserve this workflow preparation; reconcile existing Supabase post-merge activity | Preparation independently reviewed and preserved in draft PR163; Supabase remains unresolved. No next default-branch write until integration effects are understood. |
| 1 | Preserve and publish the independently reviewed interface marker | Source independently reviewed and preserved in draft PR164, exact tree above. Publication is separately owned and verified; this successor does not claim it deployed. |
| 1a | Establish the tenant-scoped media-read boundary | Corrected source independently accepted and preserved in private draft PR165, exact tree above. No claim of deployment or production authorization. |
| 1b | Admit existing image rights before original-byte reads | Accepted safe source base preserved in private draft PR166, exact base above. No deployment or production-authorization claim. |
| 1c | Build one synthetic Owner setup draft | Independently accepted source/test slice and preserved in private draft PR169, exact predecessor above. Default branch/deployment unchanged. |
| 1d | Persist and read back one canonical synthetic Owner setup request | Corrected contract independently accepted and preserved in private PR170. Original rejected evidence retained. Default saving remains disabled; no Owner runtime/readiness claim. |
| 1e | Prove the local synthetic Owner save/reload flow | COMPLETE for bounded Worker-layer ordinary local flow and revised snapshot audit; independently accepted evidence preserved in PR173/174. Browser/framework/hosted and full integrity qualification remain excluded. |
| 2 | Resolve the held request-lifecycle reliability gap against the current baseline | ACTIVE source-only portion: incoming-body-application-bounds, sole owner above. Bound application waiting and late effects; transport qualification stays unresolved. Preserve PR157 evidence; no drain/cancel workaround import, denied diagnostics or held-ancestry merge. |
| 3 | Complete one synthetic restaurant-to-Team request and media-review slice end to end | PROPOSED; refine after task 2. Unassigned. Shared canonical IDs, rights/truth confirmation, read-after-write, retries, tenant isolation, reason/history, and phone UX. No real Momo/customer data. |
| 4 | Establish the Momo pilot entry checklist and close its next verified gap | PROPOSED; refine with results. Unassigned. Demonstrate restaurant/Team authentication, isolation, authorized media/truth, recovery, and reporting before a real pilot. Provider publishing remains locked. |

At admission, put a concise task ID, outcome, exact base/head, owner, paths, dependencies, acceptance checks, authority/exclusions, attempt limit, and stop condition in the task's PR description. The PR is the work/evidence record; this table is the queue. Default to one writer. Independent read-only review/research or truly disjoint implementation may run in parallel with separately owned outputs. Check existing work before dispatch so nothing is duplicated.

## Supported execution and continuation

The 2026-10-10 environment lookup returned no connected desktop, registered remote, or saved coding configuration. The current cloud workspace supports Node 24/Python checks and existing Sites tools. Recheck availability next task; this temporary workspace is not a durable unattended runner.

Use supported repository/Sites tools and the available cloud workspace. A future user-selected computer or saved environment must use its supported task route. Do not revive the retired launcher or Build OS stack. Continuous build/fix/check/deploy means sequential authorized slices with evidence and stop boundaries, not indefinite background execution.

Site readback returned no attached schedules. Account-wide private task lookup was unavailable, so broader scheduler state is **unverified**. Nothing was activated, paused, or removed. No GitHub Actions workflow or durable runner is introduced.

## Checks

Requirements: Node 24 (reviewed runtime 24.19.0), Python 3, Git. Install the locked Site dependencies through its supported environment using `npm run install:ci` in the Site directory when needed. Do not silently alter the lockfile or download an alternate toolchain for green results.

From repository root:

```sh
node scripts/check.mjs fast
node scripts/check.mjs full
```

Fast runs helper, publication-gate and check-runner regressions, vendored-reader parity, and all local Site suites. Full repeats those, then lint, TypeScript, and **one** official build. Each stops at the first nonzero result, signal, timeout, or launch error. Later steps are not reported as passed. No check publishes or changes hosted state.

The merged baseline had 14 helper tests, 162 Site tests, 92 internal codec checks, and lint with zero errors/41 inherited warnings. Counts describe that candidate; they are not hardcoded success criteria. Require zero lint errors and review new warnings; avoid unrelated warning cleanup. Full local success does not prove hosted CI, browser/mobile acceptance, auth, durability, or deployed parity. Separately exercise affected ordinary synthetic runtime/UI flows when changing runtime/UI.

## Exact-artifact publication

Publication is a separate authorized action after independent review, not a side effect of these scripts.

1. Freeze and preserve the reviewed source commit; verify remote readback. Confirm project, owner-private access, synthetic scope, and integration side effects. No default-branch write while integration activity is unexplained.
2. Run full checks and retain the successful `dist/` once. Exercise affected ordinary disposable Worker/D1/R2 fixtures. No denied network/connection experiments.
3. Snapshot committed Site source and complete build into a receipt outside the Site:

   ```sh
   python3 -B scripts/verify-publication.py snapshot --root sites/private-technical-demo --manifest /tmp/veroxa-release.json
   ```

4. Package through the supported Sites helper. If packaging rebuilds, the returned bytes are a new candidate: stop, test, independently review, and snapshot that artifact before publication. Generated-ID differences are not proof of equivalence.
5. Immediately before publication, verify the unchanged receipt, source/build, and full archive:

   ```sh
   python3 -B scripts/verify-publication.py verify --root sites/private-technical-demo --manifest /tmp/veroxa-release.json --archive /tmp/veroxa-release.tar.gz
   ```

   The gate checks committed source paths/content/executable modes, complete build paths/content/executable modes, and exact archive paths/content/executable modes. It rejects links, unsafe/duplicate paths, missing/extra files, and malformed/empty receipts. It never extracts or publishes. Preserve the receipt hash with independent review; do not regenerate it just to bless changed bytes.
6. Inspect the actual exit status: only zero allows proceeding. A later successful shell command cannot erase failure. For shell sequences use `set -euo pipefail`; keep publication in a separate explicit action, never after unchecked tests.
7. Publish the verified saved version with the existing private flow; read back native source SHA, archive identity, version/deployment IDs, result, URL, and access revision. Reconcile uncertain completion read-only instead of repeating writes. Verify affected user-visible behavior on the actual release where supported; retain the prior version for authorized rollback.

This gate proves integrity, not that tests ran or authority exists. The reviewer binds the receipt to successful checks/runtime evidence. Native Sites and GitHub commits/layouts differ: explicitly compare intended file mappings; never substitute one identity for the other.

## Retry and stop rules

- Deterministic failure: preserve output, identify cause, make a justified repair plus regression, then rerun affected checks. No identical failed reruns hoping for success.
- Transient reads or local tool-start failures: at most one safe, permitted retry. New failure or strategy requires diagnosis; access/security denials are not transient.
- Uncertain external write: reconcile read-only, do not duplicate or assign a second concurrent repair writer.
- Stop at approval boundary, access denial, unclear effects, non-synthetic data, security risk, cost, unsupported execution, or task limits. Distinguish passed, failed, and unrun work.
- Preserve exact candidate, logs, manifest, review, PR/commit, applicable deployment receipt, and limitations. Do not maintain duplicate historical current-state projections.

## Remaining limits

- Existing Supabase GitHub integration for the newer project `deahvxuvootrnqjgggvu` reacted to the merge despite no imported root workflows or Supabase migrations. Its job failed on PostgreSQL connection timeout before migration pull completed; no applied migration was observed. This is separate from source build success and the old VeroxaDev project. The proposed minimal remedy is turn off only the per-project GitHub “Deploy to production” option, preserving project/data/repository link. [Official Supabase docs](https://supabase.com/docs/guides/deployment/branching/github-integration) describe the option; actual setting readback/change is blocked on dashboard sign-in, and the cloud browser transport disconnected before a secure handoff could be generated. Keep default-branch writes on hold until that boundary is resolved. Do not reset/delete databases, change access, or disconnect unrelated resources.
- Held PR157 runtime defect and general oversized/slow-request hosting limits remain. Incoming application reads now have finite scheduling/retention/work bounds, but unresolved reads and unread-body cleanup remain native-owned/unconfirmed. This is not a connection-recovery or exact official-adapter transport proof, nor an overall CPU/memory/network deadline. D1/R2 are not one transaction.
- Image-rights read admission is the accepted safe PR166 source base. The accepted [synthetic Owner draft](../sites/private-technical-demo/ONBOARDING-DRAFT.md) is the predecessor of the current [canonical request source/test slice](../sites/private-technical-demo/OWNER-SETUP-REQUESTS.md). See its [contract and activation limits](../sites/private-technical-demo/MEDIA-READ-ACCESS.md). The unchanged [interface revision contract](../sites/private-technical-demo/INTERFACE-REVISION.md) still applies; a visible interface hash alone does not identify every server-side authorization change.
- Installed historical project skills may still describe Gate 1/launcher machinery. Current explicit founder instructions and this repository route supersede that project routing; platform safety/confirmation rules remain mandatory. Do not copy historical task state into this queue or rewrite unrelated installed skills silently.
- First-restaurant readiness stays 4/32 explicit checklist items (12.5%). This is not production readiness or a live Momo tenant.
