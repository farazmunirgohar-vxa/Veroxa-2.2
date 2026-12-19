# Veroxa 2.2

## Try the restaurant workflow

Use Node.js 24 with npm in a clean checkout. Run this command from the repository root.

```sh
node scripts/restaurant.mjs
```

The launcher installs locked dependencies on first use, builds the app and starts a loopback server. If the lockfile changes, run `npm run install:ci` in `sites/private-technical-demo` before restarting. Use fictional inputs on a trusted computer. Keep the terminal and its one-use invitation private.

1. Open [the local pilot](http://127.0.0.1:8787/pilot) and use the local sign-in. Follow the nine setup steps, including a website, a sample photo and confirmation.
2. Prepare a caption. The real adapter runs with a **simulated response**. It sends no data to an AI service.
3. Open the Team invitation from the terminal in a **separate private browser window**. Request changes or approve the current revision. Refresh the Owner view to see the result. After a revision, Team must review again.
4. Download the private Ready package after approval. The package contains a prepared image and a review record. Nothing is posted. Restart with the same local state to check persistence. Use the new Team invitation after restart.

The local sign-in and roles simulate the experience for development. Keep the server on loopback. Hosted authentication, AI use, real restaurant uploads and publication each need separate verification.

## Keep work together

`Veroxa` is the default branch. PR #204 combines the work from #202 and Bruno's #203 with fixes and the restaurant pilot. Keep the private hosted source separate from this public repository. Use one direct PR per independently testable change. Update the matching open PR if one exists. Finish any upstream dependency first.

```sh
git fetch origin Veroxa
node ci/review-target.mjs Veroxa Veroxa
node ci/source-manifest.mjs --check
```

Before review, inspect the diff and regenerate the inventory with `node ci/source-manifest.mjs --write` if source changed. The preflight rejects an already integrated branch or an empty change. CI also checks the proposed merge against its target and exercises the built Owner and Team journey with fictional data. Record local results, CI, merged revision and private availability separately. Older evidence documents describe their original revisions. Preserve them without treating dated task assignments as current work. See [AGENTS.md](AGENTS.md) for release restrictions.

## Source history

- `sites/private-technical-demo/`: originally the 200-file Site checkpoint from PR161, commit `d2c15fd7313a1f9855304e7252afd557d5e2b70f`. This includes image previews, required technical-decision reasons and history, the pinned sample-response reader, and the reviewed test-harness lint cleanup.
- `product-os/transport/` and the three `ci/regressions/` files: the exact five-file standalone helper/test/provenance transfer from PR153. No third-party dependency is needed for these utility tests.
- `CURATED-SOURCE.json`: unchanged archival source blob identities and modes for the original 205 carried files.
- `PR203-SOURCE.json`: successor inventory for the repaired PR203 source, with SHA-256, file size and mode for every source file except the manifest itself. This archived copy records the PR204 input.
- `INTEGRATION-SOURCE.json` identifies the combined source. Verify from the repository root with `node ci/source-manifest.mjs --check`.

The original bootstrap `AGENTS.md` is preserved verbatim in `docs/history/AGENTS-bootstrap-2026-09-01.md`. Current operating instructions replace its stale active routing without deleting historical evidence. The carried Site checkpoint manifests remain provenance records; they are not today's operating authority.

The Site's immutable `ci/baseline/product-os/` files are retained solely as its test comparison fixtures. No unrelated root Product OS, historical engine, archived G3 evidence, Supabase migration or human-media-review HOLD feature is imported. Existing source branches and PRs remain preserved.

## Reproduce local checks

The full Linux security tests use the fixed path `/workspace/scratch` and require permission to create temporary directories there. Hosted CI prepares an empty directory on its disposable Linux machine before checkout. This prerequisite applies to the filesystem tests only. The restaurant launcher needs no privileged setup.

The consolidated, fail-closed entrypoints are `node scripts/check.mjs fast` and `node scripts/check.mjs full`; see WORKFLOW.md for publication safeguards. The detailed component commands below remain available. Use Node 24.19.0 or the reviewed Node 24 environment. From repository root:

```sh
node --test ci/regressions/bounded-response-donor-tests.mjs ci/regressions/bounded-response-hardening-tests.mjs
cd sites/private-technical-demo
npm run install:ci
node scripts/package-response-reader.mjs --check
node --test ci/local-contract-tests.mjs ci/reviewer-regressions.mjs ci/reviewer-extra-regressions.mjs ci/hosted-preview-tests.mjs ci/reason-entry-tests.mjs ci/bounded-sample-tests.mjs ci/synthetic-codec-tests.mjs ci/regressions/bounded-response-donor-tests.mjs ci/regressions/bounded-response-hardening-tests.mjs
```

The Site suite includes 92 internal codec checks. With its locked dependencies installed through the supported official Site environment, also run:

```sh
npm run lint
node node_modules/typescript/bin/tsc --noEmit
npm run build
```

Historical integration review results (before PR203): 14 standalone helper tests; 162 Site tests plus 92 internal codec checks; full lint with zero errors and 41 inherited warnings; TypeScript and official build passing. Exact-candidate checks are recorded in the integration PR. Local results are not hosted CI or a fresh browser acceptance claim.

## Run the demo

See `sites/private-technical-demo/README.md`, "Run it locally": `npm run install:ci`, `npm run build`, `npm start`, then open http://127.0.0.1:8787 and sign in with the local stand-in. `.github/workflows/ci.yml` runs the checks above plus an end-to-end test of that path on every pull request, plus authentication regressions, source-mode startup, original raw Worker smoke and persisted readback after restart, and the successor manifest check. No secrets or deployment.

## Important boundaries

This remains an owner-private, synthetic-only technical demonstration, not first-restaurant or production readiness. Existing hosted access and storage bindings are not changed by merging source. Source-controlled migration files are build/test inputs; merging them does not authorize applying migrations.

The bounded reader caps retained response payload; callers still own authorization, status/content-type checks, timeouts, cancellation and retries. It provides no overall memory or network-deadline guarantee. D1 and R2 are not one distributed transaction. Technical approval does not grant content, legal or publication approval.

PR157's human-media-review functionality remains on HOLD and is excluded; PR158's ancestry is excluded. PR161 carries only the independently reviewed four-line test cleanup onto the usable PR160 line. General oversized/slow-request hosting limits remain unresolved. No provider call, automatic deployment, spending, credential change or hosted security activation is part of this source repair. Local authentication safeguards and startup checks are synthetic-only.
