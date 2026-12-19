# Explicit synthetic Team media assignment

## Source-only capability

This contract separates the actual Team reader from the original source Owner. It is a proposed product boundary implemented and checked only with explicit deterministic synthetic test resolvers. The default Worker and framework routes install no Team-media adapter. No role selector, environment switch, production membership, persistent grant, request-to-media association or saved human decision is introduced. Readiness remains 4/32; official-adapter transport is still a RELEASE gate.

`createTeamMediaReadAccess` captures principal, current assignment, independent source-object and clock resolvers exactly once. Only complete captured function sets receive a private Team-comparison brand. Missing/partial/malformed/throwing construction grants no capability and performs no application DB/R2 lookup. A separate brand keeps legacy same-owner media adapters and Team request-read grants out of this service. Resolvers explicitly allowlist synthetic readers; they must not echo arbitrary callers into authority.

`createTeamMediaComparisonService({mediaReadAccess, environment})` exposes only frozen `read`, `readOriginal` and `readPreview` methods. Only deterministic tests inject it via the existing Worker `mediaComparisonServiceFactory(environment)`. The service resolves an assignment for the actual reader and requested session before application data lookup. Storage, existing image permissions and source/preview audit records remain scoped to the original Owner. A private read context carries both identities; the old Owner adapter's equality rule and public `current`/`readPreview` contracts are unchanged.

## Assignment and source records

The exact immutable record contains:

- `schema_version: veroxa.synthetic-team-media-assignment/v1`, `kind: synthetic_team_media_reader`, and `action: media-comparison:read`.
- Fixed `tenant_id: synthetic.restaurant`, distinct `reader_ref_sha256` and `source_owner_ref_sha256`.
- The unchanged seven-field media binding, `original_ref_sha256`, and `preview_id` (exact hash or explicit null).
- Positive `assignment_version` and `assignment_ref_sha256`, the SHA-256 of canonical JSON of every other record field.

The current resolver returns exactly `{record, status, current_version, expires_at}`. Status must be active, version must match the immutable assignment, and expiry must be after the server clock following all awaited resolution. The hash commits consistency; only the trusted current resolver supplies authority. Resolvers return records, never methods or client claims. Own data properties are strictly validated, copied and frozen.

The independent object resolver returns exactly `{tenant_id, owner_ref_sha256, binding, original_ref_sha256, preview_id}` and must match the assignment. Immutable application source/preview records are then independently verified through the existing complete validator. No same-owner shortcut or request-read grant can substitute for this assignment. Null preview authority cannot silently acquire a later derivative.

Each ordinary admission rereads and compares copied/frozen principal, assignment and source-object observations around asynchronous resolution. The final decision boundary is separately defined below. All original locator commitments, exact-key rereads, hashes, storage version, byte bounds, rights, assessment/rules and audit checks remain in place. These checks do not create a simultaneous snapshot.

## T1 correction and explicitly narrowed decision contract

The original candidate `42f247e43893a032a5cfbe42553d337303b0c3f0` remains HOLD. Its last Team authority check preceded the last locator await. Independent tests demonstrated metadata and bytes returning, or an avoidable R2 read beginning, after authority invalidation during that await. Passing earlier tests did not close this defect.

For this correction the parent explicitly adopted **sequential-observation semantics**, replacing the unachievable claim of detecting every change at every await. At metadata return, original/preview R2 invocation and original/preview byte-result return, the service first completes its application-data reads and F2 validations. It then awaits one bounded final `authorize` pass comparing each observation with the original request's frozen observations. In the actual `read`/`image` caller continuation, synchronous `checkExpiry` reads the captured server clock and tests the locally validated observation's expiry. R2 is then invoked with the captured validated locator, or the result is returned, with no intervening await. A clock check only inside an awaited helper does not satisfy this boundary.

The local observation identity accepted by `checkExpiry` is only proof that this adapter validated that object. It is not a current authority epoch, cached revocation fence or persistent grant. The synchronous check tests expiry, not unseen changes in other providers.

Principal, assignment and object observations are separate and need not coexist at one instant. Changes after one domain's last observation, including during later resolver awaits, may remain unobserved. A locator change during final authorization may likewise remain unobserved, but cannot redirect the already captured commitment-validated R2 key. Explicit counterexample tests retain these limitations. Future live-Team use requires a separately admitted, conforming coherent authority provider or revision/invalidation fence; independent resolvers alone do not provide it.

A pre-fetch invalidation observed by the final pass denies with zero R2 calls. A post-fetch invalidation observed by that pass withholds bytes without undoing the admitted read. Service-result return is not HTTP delivery, browser display, or retraction of previously delivered pixels. No atomic, coherent, linearizable or distributed instant-revocation guarantee is made.

## Wire and page

The unchanged same-owner `veroxa.synthetic-media-comparison/v1` remains strict. The separate Team outer schema is `veroxa.synthetic-team-media-comparison/v1` with exactly `schema_version`, `synthetic`, `team_ref`, `assignment`, and `comparison`. The assignment is the checked immutable record. The nested comparison retains its original Owner and complete source evidence. Wire metadata describes a granted read, never authority supplied back by a client. Browser validation checks the shape and binding; cryptographic assignment verification remains server-side.

Existing GET-only comparison URLs, evidence pins, private/no-store headers and denied-page CSP remain unchanged. The page selects its description from the server-validated envelope only, shows read-only assigned media, and fences changes to assignment identity or scope as well as source/preview evidence. The normal framework wiring remains denied. There is no new Team-request navigation or data relation.

## Deferred prerequisites

Real/persistent assignment issuance requires an authorized issuer, authoritative membership provider, immutable version/revocation/audit persistence and separately admitted security/runtime integration. An Owner-request/media association needs an explicit canonical same-tenant source relation, not labels, names, pixels or a shared account. Saved retain/reject requires separately reviewed additive persistence on the current Owner-request migration lineage; the competing historical human-review migration is not imported. No legal rights, confirmed truth, content approval, Ready, publication, deployment, browser/CSP or hosted durability claim follows from these source checks.
