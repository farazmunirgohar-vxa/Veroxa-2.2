# Stored synthetic media comparison

## Scope and availability

This source-only slice provides one read-only comparison of the existing synthetic media owner's persisted original and existing deterministic resized preview. `createDemoWorker()` installs a deny-only comparison factory by default, including the normal framework route. No deployment, production activation, request/media association or saved human preparation decision is supplied. A separately default-denied synthetic Team assignment source contract is described in [TEAM-MEDIA-READ-ACCESS.md](TEAM-MEDIA-READ-ACCESS.md); its grants exist only in deterministic tests. Business truth remains UNCONFIRMED, legal rights undetermined, content review not performed, Ready not created and publication approval not granted. Readiness remains 4/32.

The original same-owner implementation base was PR176 `f454e1ec2c0511c9462afa83562693dfdf06519c`, tree `222571e12bbf0c68d75e27fbd23dcad2d338d292`. The completed Owner–Team–Owner local request proof is preserved separately in evidence-only PR177; this feature does not rerun or extend its runtime claims. Official-framework/application-adapter transport qualification remains an unresolved release gate.

## Construction and reads

- The trusted Worker factory accepts `mediaComparisonServiceFactory(environment)`. It receives server environment only. An explicit service may be created with `createStoredMediaComparisonService({environment, mediaReadAccess})`, where the adapter was constructed by the existing validated `createMediaReadAccess` factory. Missing, throwing, partial, unrecognized or malformed construction grants no capability and performs no database or bucket lookup. No client field, environment string, role flag or Team request envelope activates it.
- The service exposes only frozen `read`, `readOriginal`, and `readPreview` methods. The same authenticated media-owner reference is used for owner-scoped accepted sessions, source records and the existing adapter. The fixed media tenant remains `synthetic.restaurant`; the reader must equal object owner. This is not real authentication or Team membership proof.
- `GET /media/compare?session=…` renders the page; `GET /api/media-comparison?session=…` returns checked metadata. `GET /api/media-original?session=…&evidence=…` and `GET /api/media-preview?session=…&evidence=…` require the exact original-reference or preview ID returned by that metadata. Missing/duplicate/unknown selectors and unsupported methods reject. The two-parameter allowance is confined to these new image routes; old route query semantics stay unchanged.
- The default or denied page exposes no target session, owner, metadata or image URL. Its CSP denies connection/image loads. An admitted page has same-origin connection/image policy, nonce script and existing private/no-store/security headers. Images identify their returned immutable evidence in `X-Evidence-Id`, use same-origin resource policy and sandboxed image CSP. No CORS grant is added.

## Evidence and freshness

The internal metadata path reuses the original complete stored-record validation. It does not perform R2 reads and explicitly reports `byte_verification: NOT_PERFORMED`; it cannot create fresh VERIFIED status. Existing public `current()` and `readPreview()` continue mandatory byte verification and cannot select the metadata-only path through extra caller arguments.

Stored session, source records, image permissions, preview/assessment/rules/audit evidence and current adapter checks precede original R2 admission. Missing preview and byte-only samples remain explicit metadata states, without processing, grant creation or backfill. Malformed or absent accepted sessions do not become an invented empty comparison.

Each image read pins exact evidence, rechecks the same metadata/access/rights snapshot, reads the persisted R2 original, and verifies its content SHA-256, byte length, media type and storage version. An original response returns those actual bytes, never bundled replacement bytes. A preview response returns the immutable stored PNG after its own hash/binding validation and current original verification. A final complete metadata/access/rights comparison withholds a response after a detected in-flight change; the separate Team decision-boundary limits are specified below. Comparison performs no D1 write/batch or R2 put.

These sequential operations are not a distributed transaction. Revocation can withhold a response but cannot undo an admitted R2 read or retract pixels already delivered. Existing R2/native resource limits, hosted membership and official-adapter transport remain unqualified.

## Page behavior

Stored original and Synthetic resized preview are labeled independently. The page displays checked evidence IDs, synthetic limits and one manual Refresh control. It distinguishes metadata loading, image loading, both images loaded, no preview, unsupported byte-only sample, absent session, denied and unavailable states. It neither stores local data nor polls, uploads, processes, saves, decides, or confirms business truth.

Refresh clears the old image pair before reading current metadata. Both URLs contain the exact validated pins. Image errors, zero dimensions, changed sources, srcset substitution, replaced/detached images or containers, and ancestor detachment clear the pair. A DOM observer complements load/error callbacks; lack of observer support disables the view. Generation checks fence stale responses/callbacks and repeated clicks. Pagehide clears evidence and images, and restored history reloads through server admission. Labels use text nodes; bootstrap JSON escapes script terminators. Metadata with changed immutable source/binding/preview evidence cannot replace the previously checked pair.

## Selective reference provenance

Reference-only donor is PR168 head `5e0839f660778d7dd4970638122ca93f02300490`, tree `ab0a7e36494fdea27a8c2ccfbee95464d87d525c`. Its PR171 ordinary retain/reject evidence is separate. This slice adapts only metadata-only validation, evidence pins, unchanged-snapshot checks and image-generation fencing concepts:

- `worker/index.js`: blob `bc4ea8ea3aa659f4e9d1c3820291080c3d6e8be3`, SHA-256 `a671ac06432e14b9ce6bc569465e18d57cbca7f18700c3bb32715b9112af9c0f`.
- `worker/hosted-preview.mjs`: blob `02a6c905bd8cce7cacb4cafca387a1c88fd85257`, SHA-256 `d6eb664137a365cd9b07bb16460014de95e5aa5e31ebfeae76f839968e23cefe`.
- `worker/human-review.mjs`: blob `1d4b071e82434e77562b7ea5647efb9346bd0ab2`, SHA-256 `ded9b3d1b3068f393ffaf4fe8826de6382d79d7ca06f08f8d29b01d86a4d4838`.

No donor whole file, source ancestry, schema, migration, human grant/decision/history, runtime recorder, hosting input or request-drain workaround is imported. Current Owner-request 0004 and all earlier migrations remain unchanged. New UI and wire contract are specific to this read-only capability. Persisted retain/reject would require a separate additive migration design on this lineage; distinct Team images require separately admitted reader/assignment authority. Neither follows from this feature.

## Verification and hold

New service/handler tests use only the existing disposable SQLite/R2 emulator and imported Worker. New page tests use VM/DOM doubles. They cover all supported bundled image pairs, original corruption, strict pins, cross-owner/tenant denial, malformed wiring/records, current rights and in-flight changes, zero comparison writes, page freshness and text safety. Existing media, Owner/Team, body, technical reason/history and marker tests remain required.

The source admission permits one implementation batch, at most one explained regression-backed correction and a second focused aggregate, then one full check with one official build. Full checking stops at the first failure. Exact frozen source, diff, logs, dependencies and build are retained outside source for a fresh independent review. Author checks alone are not acceptance. No application listener/HTTP/browser/Wrangler/D1 CLI/runtime, hosted operation, source publication, merge or deployment is admitted here. Local results do not establish deployed behavior, browser CSP enforcement or readiness credit.

## Separate assigned-Team source extension

Current source task `team-media-read-boundary-20261012T0047Z` starts from accepted PR178 head `933a9094e36d21798097640337621e302b5ae9d3`, tree `fd3785d386415770771312bea311df4fd3b18458`. Its independently accepted same-owner local evidence is preserved separately in PR179. Existing same-owner `createStoredMediaComparisonService`, v1 envelope, adapter equality and default denial remain unchanged.

The separate `createTeamMediaReadAccess` and `createTeamMediaComparisonService` contracts distinguish actual Team reader from stored source Owner. A strict immutable assignment pins the complete source binding, original and existing preview; current status/version/expiry and independent object resolution are rechecked. The existing comparison factory is the only test injection seam. A separately versioned Team outer envelope wraps the unchanged source-owner comparison. The page validates either admitted server schema and fences assignment changes. Neither client mode fields nor Team request grants can enable this capability. No assignment is persisted or minted by reads. Shared private validation retains every F1/F2, rights, byte and source invariant. The current thirteen-path scope and finite source/check/freeze limits are in WORKFLOW.md; earlier source/runtime evidence is not rerun or broadened.

## T1 correction: final Team decision observations

Original Team candidate `42f247e43893a032a5cfbe42553d337303b0c3f0` remains HOLD for independently reproduced final-locator-await invalidation. Task `team-media-final-authority-20261012T0118Z` is a separately admitted seven-path correction, not retrospective acceptance of that result. No old regression assertion is weakened.

The parent explicitly adopted the narrower sequential-observation contract in TEAM-MEDIA-READ-ACCESS.md. Metadata return, R2 invocation and byte-result return finish storage/F2 checks before one final bounded Team authority pass against the original frozen observations. The actual decision caller then checks expiry synchronously and immediately invokes the captured key or returns the result without an intervening await. The stored locator is never replaced by a later fetched key. Existing same-owner v1 and public-reader semantics stay unchanged.

Independent resolver observations need not coexist at one instant. Later cross-resolver mutations, and locator changes during final authority, may remain unseen; a coherent authority provider/fence is required before live-Team admission. The captured commitment-validated key still controls the fetch. A service-result return is not HTTP delivery or pixel revocation. Source regressions distinguish observed pre-fetch denial (zero reads), observed post-fetch denial (no released bytes), caller-continuation expiry and documented non-atomic counterexamples. Default/framework wiring stays denied, and release/readiness limitations remain unchanged.
