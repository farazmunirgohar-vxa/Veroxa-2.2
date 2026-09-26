# ARCH-IDENTITY — canonical Product identity

Artifact status: implemented source contract. Live publication, review, acceptance, and successor state are deliberately not projected into this file; [GitHub issue #126](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/issues/126) is the authoritative lifecycle record.

## Contract

`ARCH-IDENTITY` is dependency-free and restaurant-generic. It defines six non-interchangeable records: human identity, membership, role evidence, Product service identity, authenticated session evidence, and derived authority. A caller string, role label, scope label, or capability list is never authority evidence.

All record kinds and schema versions are closed. Records reject absent, blank, malformed, unknown, inactive, revoked, expired, future-issued, wrong-audience, stale, or digest-inconsistent evidence. Unknown fields fail closed. The trusted verifier is fixed when an authority deriver is constructed and must authenticate the same canonical evidence digest that the session binds.

Human and Product service principals use different schemas and authentication classes. Product authority contains only closed Product read capabilities. It has no Build control mutation capability. Build principals are not Product principals. A minimized typed bridge-evidence record is reserved for a future separately authorized seam and is not consumed during authority derivation.

The MVP feature flags are fixed to one owner membership and one future location. Multi-membership and multi-location are structurally present but false and cannot be enabled by evidence or caller input. This layer assigns no organization, restaurant, or location identifier.

Session evidence binds issuer, subject, audience, issue and expiry times, session identifier/version, authentication class, revocation state, role-evidence version, nonce, and immutable evidence digest. Exact replay is idempotent. Reusing its replay identity with changed evidence is denied. Revocation and raised session/role version floors deny subsequent derivation while preserving the original frozen authority value as history.

Errors expose only stable bounded codes. Authority projections contain hashed principal, session, and replay references; closed enums; fixed flags; versions; capabilities; and the evidence digest. Input schemas reject sensitive or unbounded fields. The runtime modules expose no filesystem, network, process, deployment, publication, migration, or credential path.

## Source boundary

The implementation uses only the Node.js cryptographic hash primitive. Authentication proof is delegated to the constructor-injected trusted verifier so this layer does not hold signing material or connect to an external system. Tests use synthetic identifiers and a deterministic verifier.

## Publication evidence and effect fence

Draft PR #127 published the reviewed source at commit `1a32e332b01acaac462ccfd95fc4808b23b3493d` and tree `593587b9b6764398fa7f83342c4c0c35a5b2e52e`. That pull-request event created installed-app check run `107371517666` (`Supabase Preview`), completed with conclusion `skipped`; its summary records that preview branch creation is disabled. Actions runs and commit statuses were both zero. The skipped check is an external metadata write, not evidence that a database or preview runtime ran. It is preserved as consumed evidence.

The narrow transport fence for a reviewed metadata repair is one new private branch-only child commit of `c7fad6486e432b64251bdc5bc76526fd3fbcb491` on `source/g2-001-repair35-20260926`, with no pull-request event and no installed-app configuration change. Readback must cover the Checks API, Actions, commit statuses, branch, commit, tree, parent, every file identity, and Supabase branches. Any provider check or any uncertain effect blocks acceptance, except the already observed `Supabase Preview` check run `108470246511` on Repair35 commit `c7fad6486e432b64251bdc5bc76526fd3fbcb491` when exact GitHub and Supabase readback and fresh independent review confirm its `completed/skipped` conclusion, zero Actions/statuses, and no observed associated preview branch, runtime, or migration. Issue #126 comment `5850153264` also conditionally permits at most one new `Supabase Preview` check on that single child commit only if its exact readback is `completed/skipped` with the no-associated-branch summary, zero Actions/statuses, no observed preview branch, runtime, or migration, and no uncertain effect; fresh independent review must verify those facts before acceptance. A pending, successful, failed, unknown, different, or additional provider check blocks. Each skipped check remains an external metadata write; readback does not prove absence of every internal provider effect. Any preview branch, runtime, migration, or uncertain effect blocks. This fence addresses the observed PR #127 effect and does not broaden publication, database, deployment, merge, credential, customer, production, spending, or configuration authority.
