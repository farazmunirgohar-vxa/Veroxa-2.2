# Restaurant rights and usage authority reference

This source-only module evaluates whether one exact tenant-scoped asset use has sufficient immutable rights evidence. It does not decide real-world ownership, create a legal grant, publish content, or contact a provider.

The trusted server supplies an accepted ARCH-TENANT scope, a revisioned immutable rights ledger, and a separate current grantor-authority resolver. The resolver must independently bind tenant, subject, grantor kind, principal, identity-evidence digest, exact authority version and active status; a grant's own digest is never authority proof. `assessUsage` then returns either a privacy-bounded stable denial or an eligibility result that carries the exact evidence references, scope, restrictions and attribution condition. Any tenant, object, grantor, evidence, revision, component or scope ambiguity fails closed.

Every proposed use explicitly represents endorsement, resale, sensitive-inference and sublicense intent as booleans. Missing or non-boolean facts fail closed, and a true fact conflicts with its corresponding `no_*` restriction. All simultaneously active grants with matching non-restriction scope are considered for each primary or component subject, so an unrestricted row cannot hide a conflicting restrictive row.

Owner upload, possession, a public URL, metadata, AI analysis, Team assertion and ARCH-TRUTH evidence do not create rights. Team, AI and service identities cannot mint, widen, renew or override grants. Composite media is eligible only when the asset and every listed component have sufficient independent authority.
