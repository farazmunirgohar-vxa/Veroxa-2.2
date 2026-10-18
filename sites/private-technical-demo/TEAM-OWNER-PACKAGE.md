# Synthetic Team read of one Owner package

Task: `synthetic-team-owner-package-20261018`. Controller: `01a12123-0cfc-7299-bf9f-4bb4993690f7`. Admission: [PR170 exact current record](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/170#issuecomment-6253021579). Source baseline: PR181 remote head `319b116f39febfaf3502f4cf8dce379c880cefe7`, tree `7935e8c7dded090e9d1a6a51abb99fbecf3ff3c2`. Local reconstructed ancestry differs. This is implemented source pending independent review, not a live pilot.

## User-visible outcome

A distinctly identified synthetic Team reader can open `/team/package?request_id=<canonical UUID>` from the existing Team request page. It shows the exact canonical saved Owner request, UNCONFIRMED supplied facts, immutable saved attachment receipt(s), exact associated request version/digest, original evidence/content/storage identity and resized-preview provenance. `/api/team-owner-package` uses the same required request ID and GET-only read service. Historical versions are carried by exact validated receipts; there is no client-selectable version or inferred association.

The current request is always the latest validated canonical version. A receipt for an older version is `HISTORICAL_VERSION` and includes its original exact saved request record/digest. It never becomes an attachment to a newer request merely because its media exists. `NONE_FOR_CURRENT_VERSION` explicitly describes an empty current association even when historical receipts remain. No receipts is also explicit; absent/malformed/unavailable data never becomes successful empty state.

Refresh re-reads the same request ID through the server service. Failed refresh labels the previous view stale; access denial or page departure clears it. Exact historical receipt/version/media evidence cannot disappear, change or regress silently during refresh. Browser storage is unused. The page uses text nodes for authored strings, nonce-bound script, no-store responses, no images and no external requests. A comparison link opens the existing separately authorized media route; it grants no access.

## Independent authority and validation

Trusted construction supplies `createTeamOwnerPackageService` with a server-owned `synthetic_team_reader` request scope, an independently branded Team media adapter, storage and clock. The scope binds the human Team identity to a different Owner and one synthetic tenant. Each receipt's session additionally needs the existing independently committed exact Team assignment, principal/object ownership, active version/expiry and stored processing/review/resize permissions. An Owner adapter, request grant, fabricated adapter, foreign identity/tenant, revoked/stale/expired assignment, mismatched pins or corrupted history/receipt/media evidence fails closed.

The service never invokes an Owner service as its Owner, creates an assignment, or reuses request access as media access. With no receipts, independently admitted request access suffices; no media resolver is called. Missing/default/invalid constructor wiring denies before database access. The shipped default remains denied. Synthetic resolver injection is not live membership or authentication qualification.

One primary database session captures complete Owner request/version/operation and attachment sets in one bounded SQL observation. The existing complete-history validator checks every version and operation. Receipt row columns, canonical association, immutable receipt contract and exact saved-version SHA-256 must agree. Each receipt then passes the existing strict Team comparison metadata/provenance validator with exact binding/original/preview pins. The same session is used throughout; every attached media source is re-observed before the final request/receipt snapshot is compared byte-for-byte.

Final storage observations precede one bounded sequential re-read of request scope and each attached session's Team authority, compared with the original observations. The actual result-return continuation then synchronously checks captured rights expiry and Team assignment expiry without another await. Observed loss of authority, changed data, malformed/corrupt evidence or scope mismatch withholds the entire package; there are no partially returned successful attachments.

## Explicit limits

This is metadata-only. It performs zero R2 gets/puts and zero database mutations. Existing metadata validation reads and hashes the stored preview BLOB; original object bytes are not fetched or reverified. `byte_verification` remains `NOT_PERFORMED`. Metadata is not business truth, legal-rights review, content assessment, a saved Team decision, Ready creation, publication approval or provider activation.

Availability is bounded to 32 complete request versions, 16 attachment receipts and 262,144 UTF-8 bytes per complete request/receipt observation. Excess sets fail unavailable, without truncation or selecting only convenient rows. These are private synthetic availability limits, not a new global product/history-retention policy.

Authority observations and D1/R2 are not one transaction. A change after its domain's last observation can remain unseen during another resolver's await, including an earlier session assignment revoked by a later session's final authority resolver. A database change after its last observation may also remain unseen. The explicit cross-session counterexample is retained as a limitation test; no coherent/atomic authorization, universal every-await detection, distributed instant revocation or revocation of already delivered HTTP content is claimed. A conforming coherent authority provider/fence is required before live-Team admission.

No schema, migration, dependency/toolchain, schedule, credential, external provider, real Momo data or paid-call change is included. No merge, deployment or live activation is authorized by this source result. The rejected historical six-file evidence upload remains isolated and blocked; this source does not retry, transport, depend on or resolve it. Additional external spend remains US$0.

## Review and next handoff

Mutable source is confined to the new Team package contract/service/page/surface, its single framework page adapter, narrow Worker wiring and existing Team request navigation, the focused test suite, check registration and current AGENTS/WORKFLOW projection. Existing Owner contracts/attachments, Team comparison, history validators, migrations and all previous assertions are unchanged.

Focused Node/SQLite/VM coverage includes canonical cross-role equality and reload, immutable current/historical receipts, explicit empty current association, zero writes/R2 reads, default denial, role/tenant/assignment/rights/expiry boundaries, corrupted history/receipt columns/digests/preview provenance, observation changes, malformed selectors and unsupported methods, availability overflow, safe authored text, stale/denied/pagehide behavior, synchronous final caller expiry and the retained sequential-observation counterexample. Run these with unchanged Owner attachment and Team request/comparison regressions. The controller runs the full repository checks and one official build against the frozen source; an independent reviewer binds findings to that exact candidate.

After independent source review and authorized private draft preservation/readback, the next proposed task is a separately bounded deterministic ordinary local Worker proof: Owner saves the request and receipt; a distinct Team reads/reloads that same ID and exact historical/current association. Saved Team decisions and real pilot qualification remain separate gates. No runtime/hosted/browser qualification is claimed by these imported Node/SQLite/VM checks.
