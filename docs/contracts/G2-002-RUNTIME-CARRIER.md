# G2-002 disposable-runtime carrier contract

Status: inert reviewed source only.

This additive carrier describes one later, separately reviewed, one-run GitHub
Actions proof against a job-local PostgreSQL 17.11 service. The carrier branch
is inert because its only trigger also requires a changed
`.g2-002-runtime-activation.json`, and that marker is deliberately absent from
this candidate. Publication of these six carrier files therefore cannot start
the workflow.

The source writer has not run SQL, published a branch, activated a workflow,
contacted a database or provider, used a credential, or accepted G2-002. Static
and source-only checks are not SQL execution proof. Hosted Supabase compatibility
is not claimed; the bootstrap is a minimum disposable PostgreSQL fixture.

## Frozen source and additive boundary

- Repaired base: 440 files, Git tree
  `80ca54847b0c5869d0ecb749388eb1c243947358`, manifest SHA-256
  `07eef8d7d4da3373c517f28c839cd4ecf24e59ad82f34f36e9ad5275910531da`.
- Stored candidate paths reject every literal percent sign, closing case,
  location, and repeated-encoding ambiguity while preserving the existing
  backslash, dot-segment, doubled-slash, tenant, object, owner, and RLS rules.
- Exactly six regular mode-0644 carrier additions are permitted.
- Existing source, migrations, proofs, package metadata, records and workflows
  outside the focused seven-path repair remain byte-for-byte and mode-for-mode
  frozen.
- The workflow permits only `contents: read`, `issues: read`, and `actions:
  read`, one fixed concurrency group, attempt 1, and the dedicated branch/path.

## Later activation envelope

A later Controller must first publish and independently review the exact sealed
446-file carrier. It must then create one dedicated issue #128 authority comment
that binds the carrier parent/tree/manifest, unique nonce, exact image/action/
Node identities, expiry, and one-run/attempt-1 limit. That comment must not
predict marker bytes, marker digest, blob, tree, activation head, or external
envelope digest.

Only after immutable-ID readback and independent run-envelope review may a
separate activation commit add the sole marker path. The marker embeds the
complete helper-generated `GITHUB_COMMENT_READBACK/v2` record and the same
bindings. It must not contain any digest of its own raw/canonical bytes, its Git
blob/tree/head, or an external envelope. The reviewed run envelope binds those
values off-marker.

At runtime the runner independently validates the repository, exact ref/event/
attempt/head/sole parent, one-path activation delta, marker schema and expiry,
frozen 440-file projection, exact carrier identities, Node binary, service
container/image/process/socket/client/server, and checkout cleanliness. Before
SQL it makes exactly two read-only GitHub calls: immutable authority-comment
readback and this exact workflow/head run-history readback. An edited comment or
absent, prior, duplicate, queued, other, completed, or rerun head is denied.

## Disposable SQL and evidence boundary

The runner uses only `docker exec` and the container-pinned `psql` with `-X`,
`ON_ERROR_STOP`, explicit database/user, sanitized environment, bounded input,
output, and time. It performs fresh-instance guard, bootstrap, frozen migration,
frozen proof, catalog/session/RLS/readback checks, and cleanup in order. Outcomes
remain grouped; `NOT RUN`, failure and pass are never conflated. Passwords,
tokens, connection strings and arbitrary environment are excluded from logs.

No artifacts, repository writes, GitHub API writes, comments, statuses,
provider resources, deployment, retained database, production/staging/customer
data, legacy Veroxa, GPT Trade, acceptance, or spending are authorized by this
carrier. Disposal is attempted on every terminal path; GitHub Actions alone is
not evidence of cleanup or G2-002 acceptance.
