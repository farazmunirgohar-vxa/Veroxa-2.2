# Local candidate: synthetic image previews in the existing Sites Worker

## Status and identity

This candidate is local and undeployed. It changes the existing application under `sites/private-technical-demo`; it does not introduce another product backend, service, account, credential or paid dependency. Site `appgprj_6ac9803e69f88191b401acfa86903a0b` and its owner-private configuration remain unchanged. No source synchronization, GitHub publication, Site mutation, deployment or hosted write was performed.

Authenticated base: private draft PR155, commit `b5405daf475d7166c7babdfb7e1e100f79ff9f88`, tree `e23c5b6337ad1ca2c7eee864c5565596c8667516`. The materialized PR155 prerequisite/addition files were verified against authenticated blob readbacks. The 175 inherited Site files were matched against the authenticated parent tree; PR155 publication evidence establishes preservation of all 727 baseline entries. This is a scoped reconstruction, not a full repository checkout. Historical records and documents retain their original dates/claims; this document describes the new candidate.

## End-to-end behavior

The original two 18-byte signature-only samples remain available and retain `format_validation: NOT_PERFORMED` in original byte-verification records. They cannot produce an image assessment or preview. Three separately identified, valid synthetic fixtures are added: baseline JPEG8, PNG RGB8 and transparent PNG RGBA8. The existing phone page offers a synthetic preview button and renders the authenticated PNG after successful persistence. It explicitly disclaims AI enhancement, color accuracy, security sanitization and content review.

Admission uses the server-owned audited fixture ID, exact SHA256, byte count and MIME before invoking codecs. The adapter uses jpeg-js 0.4.4 and fast-png 8.0.0, locked with registry integrity. Dependency provenance, options and fixture hashes are in `worker/SYNTHETIC-CODEC.md`. These are existing pure-JavaScript libraries; jpeg-js's old release date is not evidence of active recent maintenance. No arbitrary image uploads are supported.

Input is one object, at most 200,000 bytes and 256×256 pixels. PNG RGB/RGBA8 is nonanimated and noninterlaced; JPEG is baseline 8-bit three-component JFIF. EXIF/orientation, ICC, palette/grayscale/16-bit PNG, APNG, CMYK and unlisted bytes are excluded before decoding. Dimensions alone are not decompression protection. Returned dimensions/channels/depth/pixel-buffer length are validated. PNG CRC checking is enabled. Output is freshly encoded RGBA8 PNG with only IHDR/IDAT/IEND chunks and verified CRCs, at most 128 KiB, longest edge 128, no upscaling. Floor geometry and nearest-neighbor sampling are explicit. There is no Pillow/LANCZOS pixel-equivalence or color-management claim.

## Authority, evidence and persistence

Each new image session receives a server-owned **synthetic demo fixture** permission row as part of the original acceptance transaction: separate processing, internal_review and crop_resize fields, a revision and a one-hour expiry. There is no client permission input or permission-editing route. This is not a production rights ledger or legal clearance. Old sessions have no such grant.

Preview processing requires exact persisted receipt/event/verification/original binding, current owner, R2 version/hash, successful byte verification and all fresh permission fields. It rechecks after asynchronous source/codec work, before commits, and on reads/replays. Permission changes, expired grants, stale assessments and replaced source versions fail closed. Unknown input fields and mutable input references are rejected/snapshotted.

A successful decoded assessment is persisted first in its own guarded D1 transaction. Its hash binds source, dimensions, exact fixture, rules identity, receipt/event/verification references, storage version and authority revision. The derivative requires this exact persisted assessment. PNG BLOB, immutable derivative record, operation mapping and audit are committed together in a separate guarded D1 batch. A false CHECK guard aborts the batch; statement failures leave no partial derivative. An assessment may legitimately remain after a failed derivative transaction. Lost acknowledgement reconciles the exact operation; a different payload cannot reuse its key. Only one preview/version is admitted per session; different operation IDs do not create another derivative.

Original R2 bytes are never overwritten by processing. R2 and D1 do not share a cross-service transaction: every delivery reobserves the original, but no claim of cross-service atomicity is made. The owned application exposes no route that replaces originals. Immutable SQL triggers protect assessment/preview/audit/operation records. Permissions remain mutable server-owned state so revocation can deny future deliveries. Previously displayed or copied pixels cannot be recalled.

GET `/api/preview?session=...` requires the existing Sites visitor identity boundary and fresh owner/rights/source validation. It returns image/png with private, no-store, nosniff and same-origin resource policy. No public original/derivative URL is produced. Real platform identity and owner-private audience enforcement still require separately authorized hosted acceptance.

## Verification

- Original 57 native regression assertions remain passing; the two DOM harnesses only gained IDs for the new UI elements, without weakened assertions.
- Combined Site suites: 99/99 Node tests. Includes 33 new persistence/authorization tests, eight preview UI lifecycle tests and a codec suite with 92 internal checks plus full nearest-neighbor pixel comparisons.
- Existing Node reference: 115 tests pass unchanged. Three new shared-fixture tests pass, consuming the same runtime-neutral manifest in Node/Pillow and Worker adapters. They verify shared dimensions/no-upscale/fresh PNG contracts and distinct rules digests, never JPEG pixel equality.
- Official Sites build passes using the preserved Sites/Vinext integration. TypeScript noEmit passes. Drizzle generated the additive table migration and the custom immutable-trigger migration slot/snapshots; schema-only migrations are packaged by the official build.
- Official built Worker passes local Wrangler/workerd tests with real local D1/R2: all three fixtures, upload/readback, PNG bytes and hash, exact replay, cross-owner denial, anonymous denial, byte-only rejection, revocation/expiry denial and persistence after Worker restart. Local identity is explicitly injected test identity, not real phone sign-in.
- Generated JPEG and alpha-PNG previews were visually inspected; geometric patterns and alpha ramp are present. Browser/phone rendering and accessibility acceptance are not established.

The evidence manifest freezes exact source and validation logs. Local runtime first-create HTTP wall times are recorded per fixture. They include D1/R2/network/runtime overhead and are **not CPU measurements**. Workers' documented 128 MiB isolate memory allowance is not a measurement of this candidate's peak memory. Actual Sites CPU allowance and account-wide usage/quotas remain unknown. No timer or Promise race can preempt synchronous decoding. The strict known-byte catalog and small dimensions are essential bounds, not a hostile-input security sandbox. Stop rather than add a paid service, credentials or weaken these tests if a runtime/resource/quota requirement cannot be met.

## Reproduce locally

From the Site directory after the supported installer:

1. `node --test ci/local-contract-tests.mjs ci/reviewer-regressions.mjs ci/reviewer-extra-regressions.mjs ci/hosted-preview-tests.mjs ci/synthetic-codec-tests.mjs`
2. `node node_modules/typescript/bin/tsc --noEmit`
3. `node <official-sites-plugin>/scripts/build-site.mjs`
4. `node ci/hosted-preview-runtime.mjs`

The runtime test provisions only new isolated local Wrangler persistence, applies generated migrations through `d1 execute --local`, starts the built Worker, validates it, and stops its owned process group. From the repository root, `node --test ci/regressions/hosted-synthetic-shared-contract-tests.mjs` checks the shared contract against installed Pillow 12.3.0. No old G3 runner is involved.


## R2 independent-review repair

R1 remains frozen separately at manifest SHA256 `5f89cd3d328b2e92d4893b25a3a71868f378aeb6bc69860f6538cbb501a257d0`. Independent review reproduced one UI defect: a delayed error callback from a detached session-A image could replace the current session-B image. R2 adds a distinct preview generation counter and checks generation, active session, selected session and exact current image-element identity before writing an image error. Three regressions cover switching sessions, rerendering the same session and clearing selection; the current image's genuine error remains visible. All prior assertions remain intact. No backend or codec behavior changed in R2.
