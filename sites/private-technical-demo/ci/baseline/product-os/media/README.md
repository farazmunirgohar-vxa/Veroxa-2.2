# ARCH-MEDIA source reference

This directory is a source-only, synthetic reference for G2-005. It does not ingest media,
connect to storage or providers, grant rights, publish content, or establish a live Product OS.

The reference keeps upload occurrence outside the canonical media identity, while preserving
immutable original bytes by digest, exact derivative lineage, typed assessment provenance,
canonical manifests, and current `ARCH-RIGHTS` eligibility references. A content hash,
filename, upload, metadata field, prompt, Team assertion, model output, public URL, or mere
possession is never provenance or usage authority.

`createMediaAuthority` consumes authenticated tenant scope plus trusted immutable resolvers.
It verifies observed byte digest/length/type, the complete acyclic derivative graph, current
pass assessments, canonical manifest closure, and one current rights eligibility reference for
every component. It returns an immutable eligibility record or a stable privacy-bounded denial.
Eligibility is internal evidence only: Ready approval and every provider write, schedule,
website change, or publication remain separately authorized actions.
