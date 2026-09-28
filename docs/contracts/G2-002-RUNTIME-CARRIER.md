# G2-002 disposable-runtime carrier contract

Status: inert reviewed source only.

This additive carrier describes one later, separately reviewed, one-run GitHub
Actions proof against a job-local PostgreSQL 17.11 service. The carrier branch
is inert because its only trigger also requires a changed
`.g2-002-runtime-activation.json`, and that marker is deliberately absent from
this candidate. Publication of these six carrier files therefore cannot start
the workflow.

The only eligible carrier route is branch
`runtime/g2-002-disposable-proof5-20260928`, full ref
`refs/heads/runtime/g2-002-disposable-proof5-20260928`, and concurrency group
`g2-002-disposable-runtime-proof5-20260928`. The earlier proof1 route
`runtime/g2-002-disposable-proof-20260927`, the consumed proof2 route
`runtime/g2-002-disposable-proof2-20260928`, proof3, the consumed proof4 route
`runtime/g2-002-disposable-proof4-20260928`, alternate routes, and wildcards are
consumed and forbidden. They cannot be revived by this source.

The source writer has not run SQL, published a branch, activated a workflow,
contacted a database or provider, used a credential, or accepted G2-002. Static
and source-only checks are not SQL execution proof. Hosted Supabase compatibility
is not claimed; the bootstrap is a minimum disposable PostgreSQL fixture.

## Frozen source and additive boundary

- Repaired base: 440 files, Git tree
  `5e5bf96f6a8fd037f914e9af301a97442d6a083f`, manifest SHA-256
  `c93344dd04e55c48666ce275564811823040cc0f909db2b10b1c43aeef8edd2f`.
- Stored candidate paths reject every literal percent sign, closing case,
  location, and repeated-encoding ambiguity while preserving the existing
  backslash, dot-segment, doubled-slash, tenant, object, owner, and RLS rules.
- Exactly six regular mode-0644 carrier additions are permitted.
- Existing source, migrations, proofs, bootstrap, package metadata and records
  outside the focused five-path repair remain byte-for-byte and mode-for-mode
  frozen.
- The workflow permits only `contents: read`, one fixed concurrency group,
  attempt 1, and the dedicated branch/path. The proof step receives no
  `GITHUB_TOKEN`, `GH_TOKEN`, API endpoint, secret, or credential input.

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
values off-marker. The same external preflight must prove the exact authority
comment, still-absent ref, zero prior runs, exact carrier, singular ownership,
and unexpired once-only authority immediately before the sole ref write.

At runtime the tokenless runner independently validates native GitHub-hosted
context, repository, exact ref/event/attempt/head/workflow-ref/workflow-SHA/sole
parent, one-path activation delta, marker schema and expiry, the complete
helper-generated authority readback record, frozen 440-file projection, exact
carrier identities, Node binary, service container/image/process/socket/client/
server, and checkout cleanliness. It rejects any injected job token and has no
HTTP(S), fetch, DNS, socket, GitHub REST, or endpoint-dependent code path. After
those checks it records the offline pre-SQL sentinel
`G2_002_TOKENLESS_OFFLINE_PRE_SQL_READY` before starting the fresh-instance
guard. API endpoint environment values supplied by GitHub are ignored and
cannot shape proof.

One-run semantics are split deliberately: the external preflight proves zero
prior target-ref runs before the once-only ref creation; the job locally
requires the exact ref/head/workflow SHA and run attempt 1; and a fresh external
post-run readback must prove the exact single run, complete logs, zero artifacts,
and final cleanup before runtime evidence can be reviewed. Neither external
readback is performed by or delegated to the SQL runner.

## Disposable SQL and evidence boundary

The runner uses only `docker exec --interactive` and the container-pinned `psql`
with `--file -`, `-X`, `ON_ERROR_STOP`, explicit database/user, sanitized
environment, bounded input, output, and time. Each ordered SQL group appends one
group-specific `SELECT` that derives a terminal marker from PostgreSQL's current
database, session user, and server-version setting. The runner requires exactly
one expected marker as the final nonempty output line; exit zero with empty,
missing, duplicate, spoofed, or out-of-order marker output is failure. Local fake-
Docker regressions require the interactive flag and exact child-stdin bytes, and
reproduce the consumed proof4 defect where `psql --file -` read EOF and returned
zero output. It performs fresh-instance guard, bootstrap, frozen migration,
frozen proof, catalog/session/RLS/readback checks, and cleanup in order. Outcomes
remain grouped; `NOT RUN`, failure and pass are never conflated. Passwords,
tokens, connection strings, API endpoints and arbitrary environment are excluded
from proof and logs.

No artifacts, repository writes, GitHub API writes, comments, statuses,
provider resources, deployment, retained database, production/staging/customer
data, legacy Veroxa, GPT Trade, acceptance, or spending are authorized by this
carrier. Disposal is attempted on every terminal path; GitHub Actions alone is
not evidence of cleanup or G2-002 acceptance.
