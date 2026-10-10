# HOLD / WIP: human media-review source checkpoint

This private draft preserves reviewed ordinary finite-synthetic functionality. It is **not deployment-ready** and is not a release acceptance. No merge, deployment, hosted mutation or change to the existing live version 2 is included. The base is PR #156 at `54cf63d9af0477017eadc2839d2eeb105a431a5b`.

## Passing scoped evidence

Independent review accepted the ordinary finite-synthetic feature scope without a newly identified defect. The frozen implementation passed 224 Site tests, 92 codec internal checks, 118 unchanged Node/shared-reference tests, three additional independent adversarial tests, and 119 actual local workerd HTTP checks using synthetic identity and local D1/R2. The existing preview runtime, official build, TypeScript noEmit and focused lint passed. DOM/VM checks are not browser or phone visual acceptance. These counts describe the independent review; the three independent tests are separately included in this checkpoint.

## Blocking runtime issue

The inherited official-assets / `no_bundle: true` local workerd refused-POST body lifecycle remains unsafe for oversized or delayed input. A bounded discard helper mitigates small finite inputs but does not fully repair the underlying stream lifecycle:

- 600-byte finite bodies: 24/24 expected 403 responses, zero stream errors.
- 400,000-byte bodies: 12/12 trigger requests return 403, but all 12 immediately following tiny POSTs return false 503; 24 stream errors.
- Tails delayed 150 ms: 24/24 responses return 403, but 12 stream errors.

The helper stops after 200,000 bytes or 50 ms. Preserve those resource limits and denial policy; unbounded draining and retries around failed mutation requests are not acceptable fixes. No supported complete fix was established. Hosted behavior has not been tested and must not be inferred from these local results.

Full lint also fails with two inherited `no-this-alias` errors in unchanged `ci/local-contract-tests.mjs` and `ci/hosted-preview-tests.mjs`. This checkpoint is not all-green.

## Evidence provenance incident

During review, a runtime invocation accidentally ran in the frozen candidate and overwrote two generated runtime evidence files. Application source and build bytes did not change. The original runtime summary survives as `final-human-review-runtime.log`; the original commands evidence is lost and was not reconstructed. The original freeze remains preserved locally. An explicit evidence-only successor replaces the summary and commands together from the completed independent separate-copy run. The publication manifest binds both freeze identities and the two old/new evidence identities. Those manifests describe local evidence, not a GitHub or deployment acceptance. Raw logs and generated build artifacts are deliberately excluded from this source checkpoint.

## Reproduce locally

Use Node 24 and the exact committed lockfile. From `sites/private-technical-demo`, install through the existing `node scripts/install-ci.mjs` workflow, then run:

```sh
node --test ci/*tests.mjs ci/*regressions.mjs
npx tsc --noEmit
npx eslint worker/human-review.mjs ci/human-review-tests.mjs ci/human-review-ui-tests.mjs ci/request-refusal-tests.mjs ci/human-review-runtime.mjs db/schema.ts
npm run build
mkdir -p evidence
node ci/hosted-preview-runtime.mjs
node ci/human-review-runtime.mjs
node ci/human-review-body-repro.mjs > evidence/body-repro-results.jsonl
```

The body reproducer creates a disposable directory under the operating system temporary directory, uses localhost port 8797, official local assets and `no_bundle: true`, reads the exact helper from the committed worker, and performs 12 trigger/following-request pairs per mode. It prints observations; a zero process exit does not mean the runtime issue passed. The preserved independent results are `review-evidence/bounded-body-results.jsonl`. Runtime scripts write generated local evidence: run them in a working copy, never over a frozen evidence directory. No Cloudflare deployment or hosted call is needed.

## Remaining limits

Only exact-hash synthetic fixtures are supported. Arbitrary/customer uploads, hosted identity, hosted CPU/memory, real browser/phone acceptance, real Team/legal-rights authority, restaurant truth, Ready generation and publication approval remain unverified. D1 and R2 are not one distributed transaction; privileged out-of-band original mutation cannot be atomically prevented by a D1 batch, and later reads fail closed. Historical baseline documentation retains its original claims and dates; this HOLD notice governs this checkpoint's readiness claim.
