# Veroxa 2.2 usable-source integration

This branch integrates the tested private synthetic demo and the selectively reviewed bounded-response utility. It does not merge the historical Build OS stack, activate automation, or deploy anything.

## Included source

- `sites/private-technical-demo/`: the complete, self-contained 200-file Site checkpoint from PR161, commit `d2c15fd7313a1f9855304e7252afd557d5e2b70f`. This includes image previews, required technical-decision reasons and history, the pinned sample-response reader, and the reviewed test-harness lint cleanup.
- `product-os/transport/` and the three `ci/regressions/` files: the exact five-file standalone helper/test/provenance transfer from PR153. No third-party dependency is needed for these utility tests.
- `CURATED-SOURCE.json`: unchanged archival source blob identities and modes for the original 205 carried files.
- `PR203-SOURCE.json`: successor inventory for the repaired PR203 source, with SHA-256, file size and mode for every source file except the manifest itself. It records source provenance, not a test or release verdict. Verify from the repository root with `node ci/source-manifest.mjs --check`.

The original default-branch `AGENTS.md` remains byte-for-byte unchanged. Its bootstrap routing and the carried checkpoint README/manifests are historical records, not a fresh description of today's product state or permission to run their old workflows. This README is the entrypoint for this curated integration; no protected record has been rewritten. The founder's current explicit instructions control the present work.

The Site's immutable `ci/baseline/product-os/` files are retained solely as its test comparison fixtures. No unrelated root Product OS, historical engine, archived G3 evidence, `.github` workflow, Supabase migration or human-media-review HOLD feature is imported. Existing source branches and PRs remain preserved.

## Reproduce local checks

Use Node 24.19.0 or the reviewed Node 24 environment. From repository root:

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
