# ARCH-MEDIA — immutable media, lineage, assessments, manifests and usage

## Boundary

This G2-005 source reference is tenant-scoped, deterministic, fail-closed, and synthetic. It
does not ingest real media, resolve real-world ownership, activate a provider, mark a package
Ready, or authorize publication. `ARCH-RIGHTS` is an independent prerequisite: every original
or derivative component requires a current exact eligibility reference for the same intended
use. A pending assessment invokes the accepted `ARCH-RIGHTS` authority again, validates the
exact `product.rights/decision/v1` result, and binds its tenant, data-object asset, current
ledger revision, intended use, component subjects, grant evidence, and decision identity.
Rights changes invalidate pending use without erasing historical eligibility evidence.
The media composition boundary constructs that authority itself with accepted
`createRightsAuthority`, the trusted tenant-scope deriver, and the exact rights-ledger and
grantor-authority resolvers. Callers cannot provide an authority object, `assessUsage` alias,
or additional dependency key; missing, malformed, aliased, or unexpected dependencies fail
closed before use.

## Records

- An original binds tenant, object, content SHA-256, byte length, media type, immutable
  ingestion-evidence reference, version, and a content-addressed original reference.
- A derivative binds one exact original or derivative parent, parent version, deterministic
  transform ID and canonical parameters, tool/version evidence, output digest, creation actor,
  and an immutable derivative reference. Broken links, ambiguity, cycles, cross-tenant parents,
  and stale parent versions deny.
- An assessment is a typed observation, never business truth or rights. It binds assessor
  identity/class, model or ruleset version, exact input digest/version, bounded result,
  confidence, limitations, expiry, and immutable evidence. Missing, stale, equivocated,
  abstaining, or failed required assessments deny the component.
- A manifest canonically orders exact original, derivative, assessment, and `ARCH-RIGHTS`
  historical eligibility references with one bounded intended use. Each component reference
  records its non-asset `ARCH-RIGHTS` subject kind and the exact grant digest, evidence digest,
  and source reference. Duplicate, missing, reordered, conflicting, broader-than-granted, or
  stale entries deny. These media-local records are selectors and audit evidence; they cannot
  authorize use without a fresh accepted `ARCH-RIGHTS` authority decision.

## Authority and privacy

Restaurant-owner, Team, AI, and service metadata cannot invent originals, hashes, lineage,
assessments, manifests, provenance, or rights. AI never invokes the authority path. Because
the accepted tenant scope proves only `human` versus `product_service`, media proposals use
that non-privilege-bearing `human` class; caller-provided owner or Team labels deny rather than
borrowing authority. An authenticated human or service may propose a bounded record only for
validation against trusted immutable evidence within its tenant. Bidirectional A→B and B→A references deny as
`cross_tenant_reference` without disclosing the foreign object.

Stable privacy-bounded denials include `malformed_media_identity`, `digest_mismatch`,
`missing_lineage`, `lineage_cycle`, `stale_derivative`, `assessment_missing`,
`assessment_stale`, `assessment_equivocated`, `manifest_mismatch`, `component_failure`,
`rights_ineligible`, `cross_tenant_reference`, `role_limit`, and `ambiguous_reference`.

This is source-only evidence. Passing tests establish neither runtime deployment nor external
usage authority, customer activation, Ready approval, scheduling, posting, or publication.
