# G2-003 proof3 source recovery

Status: inert source. Issue #129 comment 5877793841 admits only this seven-path
proof3 carrier. Proof2 run 36478363157 is frozen FAILED at API stage
`SERVICE_READ/BOUNDARY`; its runtime ref cannot be reused or rerun. The exact
482-file predecessor is commit `14293199fb1770e7da533124fc0216011f2e9706`,
tree `7fc5a068d4a8019a5be949ef6f504d8ebabeef9c`, manifest SHA-256
`60f8728299f0891014537e5c5c402d21eab2095cc7ac22df0f79237f66221cf9`.
All predecessor files remain byte-for-byte and mode-for-mode unchanged.

The proof2 service request held revision 2 after alpha's owner confirmation
advanced `object.truth` to revision 3. This is a code-backed explanation of
the observed failure stage, not a direct readback of its hidden error code.
Proof3 makes the service explicitly test that revision 2 is stale, then reads
revision 3 and requires owner-confirmed evidence. The service write denial,
per-denial database state comparisons, bounded stage/class diagnostics, exact
SQL markers, pinned runtime identities and cleanup remain governed.

The new workflow is dormant except for a first exact marker push on
`runtime/g2-003-disposable-proof3-20260928` adding only
`.g2-003-proof3-runtime-activation.json`. A later owner issue comment,
independent review, exact ref/runs absence and $0 billing checks must precede
that single activation. No workflow dispatch, rerun, artifact, PR, default
merge, provider, Supabase project, customer, production or public content is
admitted. Source tests cannot accept ARCH-TRUTH; ingestion and Team identity
remain separate gaps. Founder progress remains 3/20.
