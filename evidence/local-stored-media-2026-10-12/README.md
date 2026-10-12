# Local stored-media comparison evidence

This is a prepared evidence-only publication package for the independently accepted, bounded synthetic Worker-layer proof recorded on 2026-10-12. It has not yet been independently accepted for publication or written remotely. It changes no application source. A future evidence commit must use PR178 head `933a9094e36d21798097640337621e302b5ae9d3` as its sole parent and add only `evidence/local-stored-media-2026-10-12/`.

## What the retained evidence establishes

- Seven ordinary requests, all HTTP 200: sample GET, upload POST, preview-creation POST; after teardown and exact-byte restart, comparison-metadata GET, comparison-page GET, evidence-pinned stored-original GET and stored-preview GET. There were two POSTs and five GETs, without readiness polling, automatic retries or extra requests.
- One fixed server-owned synthetic media owner, tenant `synthetic.restaurant`, and the existing `jpeg8-landscape` fixture. No caller-selected identity, tenant or grant. Default comparison remains denied; this does not grant Team media access or associate media with Owner requests.
- Five unchanged accepted-lineage migrations, two application starts, one fixture compilation, one exact-byte restart, two closed-state copies and two 16-result audits. Both complete sets of 13 application-table results and 22 trigger definitions match. Foreign-key checks are empty and quick checks return `ok`.
- The original is an 8,876-byte JPEG, SHA-256 `76246833e5d50e70ee313d713b18fcfe937e5c21e03e3c8cb06720db0919144d`. The stored and returned resized preview is a 2,746-byte, 128 x 64 PNG, SHA-256 `c49df26f892913c6282aacbbceb8e06a49bfa219682f6e750af9581984f97bd1`.
- The first and restarted executable and source-map identities match. These generated files remain excluded from this package; their hashes and source mapping records are retained. There was no official application rebuild.
- The finite Node lifetime and launcher child exit are zero. Both teardowns resolved, with no recorded fatal event, cleanup signal or owned-process leftover. This is evidence for this finite attempt only.

The application source is PR178 tree `fd3785d386415770771312bea311df4fd3b18458`. Its accepted local commit is `bf958fd99185a5ffd560728b7e06c5114439e0fe`; local and remote raw ancestry are different. Packaging rechecked all 259 source files, modes, blob IDs, complete tracked path set and the independently derived tree without edits. The earlier source-preservation receipt used 12 fresh remote file fetches plus 247 files verified against an immutable PR176 baseline; it did not freshly fetch all 259 files.

## Evidence navigation and provenance

- `runtime/http/`: original safe synthetic request records, response headers, JSON responses and inspected HTML response. The page body was retained as evidence, not rendered or executed by this packaging task.
- `runtime/*audit*`, state-copy receipts and migration command/output/exit records: the exact synthetic audit output and finite command evidence. Audit copies can change their WAL/SHM bytes when opened; equality of all application rows and trigger definitions does not imply identical physical metadata across restart. The closed original state was checked against the final pre-audit copy receipt and was not opened by the reviewer or packager.
- `runtime/media-*` and `launcher/`: resolved local settings, captured-artifact identities, teardown and lifetime evidence. Hashes refer to original runtime bytes even where a published path has been redacted.
- `harness/original/` and `harness/revision-2/`: the finite fixture, configuration, client, supervisor and audit SQL. The original held plan was never invoked. The revised launcher adds a name-only `NODE_OPTIONS` guard before Node can start; the Node-side guard remains. The mistaken `NODE_USE_ENV_PROXY` rejection was removed while preserving platform routing unchanged. No values, dispatcher, agent or bypass were added. These files are historical evidence, not a runnable portable tool or permission to rerun.
- `summaries/`: deliberately written technical summaries of independent acceptance, original hold/corrections, source binding and limitations. Raw internal reports, controller checkpoints and working notes are not published. All their relevant original hashes remain in the provenance catalog.
- `provenance/original-freeze-catalog.json`: the original 142-member, 7,685,837-byte runtime freeze, excluding its own manifest. The manifest is separately hashed. This is not a claim that the outer-tool supplement was originally frozen.
- `PUBLICATION-MANIFEST.json`: every published member except the manifest itself, its original references, exact hashes and transformation status; every original input is included or explicitly omitted with a reason and hash. The external preparation freeze binds this manifest and the complete final package.

`BYTE_EXACT` members preserve the original bytes. `WORKSPACE_PREFIX_REPLACEMENT` members replace only the private absolute workspace prefix with the literal `<WORKSPACE>` token. Their original and published hashes differ and are both recorded. No path-derived source/configuration is represented as the exact executable used at runtime. `GENERATED_TECHNICAL_SUMMARY` members are labeled derivatives with original-source identities. All originals remain untouched and retained locally.

Standalone JPEG/PNG bodies, raw databases/state, generated executable bundles/maps, build/dependency contents, vendor telemetry logs, credential material and unrelated files are excluded. Safe raw synthetic request records retain their existing base64 fixture bytes, and raw audit JSON retains its existing PNG hex; these are synthetic evidence already present in the original records, not extra media files or real customer data.

## Corrections and outer-tool exit provenance

The original plan was held for startup-guard ordering and a routing-flag classification conflict. Revision 2 passed the targeted independent review before the one runtime invocation. Eight isolated mocked startup-guard cases, fifteen lifetime cases and thirty-three path/audit cases were verified during that earlier plan review. Packaging did not rerun them.

The runtime reviewer corrected two trigger-parser false positives: a regexp stopping at `CASE END`, then a regexp requiring `END` on its own line. Final parsing used immutable migration statement-breakpoint boundaries and matched all 22 full trigger definitions. Earlier reviewer outputs remain retained and hashed. These were review-method corrections, not application failures or runtime reruns.

The original frozen postflight script hardcoded its outer-tool-exit assertion, so that field was not accepted as independent proof. `supplements/outer-exec-transcript.json` is an executor-supplied extract of the already existing `write_stdin` call/result for session 55624, terminal chunk `b2c7bb`, exit 0. It was created after the freeze. It is not an originally frozen platform log, not a reviewer-retrieved original tool record and not a regenerated result. Its original SHA-256 is `95e55131abe194a4184fbf6050383c64e551c6ab15e78afdffb8d31ea773a8a9`. No polling or invocation was performed to create that extract.

## Scope that remains unverified

No browser rendering, scripts, actual CSP enforcement, mobile interaction, framework route or official-build runtime was exercised. Hosted authentication, membership, identity and durability remain unverified. Quick checks are not full `integrity_check`, UNIQUE validation or index-content/table-content consistency proof. Actual direct-versus-proxied physical routing remains unverified; the retained proxy notice is not route proof. Official-adapter transport RELEASE qualification and whole-workflow recovery/reliability remain unresolved. This finite proof does not claim continuous operation or crash-proof locking.

Business truth is `UNCONFIRMED`, legal rights `UNDETERMINED`, content review `NOT_PERFORMED`, Ready `NOT_CREATED`, and publication approval `NOT_GRANTED`. Readiness remains 4/32. Separate PR171 human-review evidence and its competing migration lineage are not combined here. No default-branch update, merge, deployment, live-provider action, hosted database mutation, credentials, security change or readiness expansion is included.
