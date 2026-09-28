# G2-002 disposable-runtime carrier contract

Status: inert source candidate awaiting independent review.

This additive carrier describes one later, separately reviewed, one-run GitHub
Actions proof against a job-local PostgreSQL 17.11 service. The carrier branch
is inert because its only trigger also requires a changed
`.g2-002-runtime-activation.json`, and that marker is deliberately absent from
this candidate. Publication of these seven carrier files therefore cannot start
the workflow.

The only eligible carrier route is branch
`runtime/g2-002-disposable-proof9-20260928`, full ref
`refs/heads/runtime/g2-002-disposable-proof9-20260928`, and concurrency group
`g2-002-disposable-runtime-proof9-20260928`. The earlier proof1 route
`runtime/g2-002-disposable-proof-20260927`, the consumed proof2 route
`runtime/g2-002-disposable-proof2-20260928`, proof3, the consumed proof4 route
`runtime/g2-002-disposable-proof4-20260928`, and the consumed proof5 route
`runtime/g2-002-disposable-proof5-20260928`, and the consumed proof6 route
`runtime/g2-002-disposable-proof6-20260928`, and the consumed proof7 route
`runtime/g2-002-disposable-proof7-20260928`, and the consumed proof8 route
`runtime/g2-002-disposable-proof8-20260928`, alternate routes, and wildcards are
consumed and forbidden. Proof5 failed before governed product SQL when its six
constant `1/0` CASE failure arms were planned. Proof6 and proof7 are also consumed. Their
authorities, refs and runs remain immutable consumed history and cannot be
rerun, edited or replayed. None of the earlier routes can be revived by this
source. Proof8 executed SQL and storage checks, but did not exercise the live
identity-to-Postgres-to-API path; it does not establish G2-002 acceptance.

This proof9 source writer has not run SQL, published a branch, activated a workflow,
contacted a database or provider, used a credential, or accepted G2-002. Static
and source-only checks are not the new API execution proof. Hosted Supabase compatibility
is not claimed; the bootstrap is a minimum disposable PostgreSQL fixture.

## Frozen source and additive boundary

- Repaired base: 440 files, Git tree
  `2854f0564f7a30447f5a935c744fdf025397d511`, manifest SHA-256
  `8843caab478951618f53cade045dda5437251f090d74b180f388c7a72a1f1fb4`.
- Stored candidate paths reject every literal percent sign, closing case,
  location, and repeated-encoding ambiguity while preserving the existing
  backslash, dot-segment, doubled-slash, tenant, object, owner, and RLS rules.
- Exactly seven regular mode-0644 carrier additions are permitted.
- Existing source and package metadata outside this proof repair and exact route
  update remain byte-for-byte and mode-for-mode frozen.
- The workflow permits only `contents: read`, one fixed concurrency group,
  attempt 1, and the dedicated branch/path. The proof step receives no
  `GITHUB_TOKEN`, `GH_TOKEN`, API endpoint, secret, or credential input.

## Later activation envelope

A later Controller must first publish and independently review the exact sealed
447-file carrier. It must then create one dedicated issue #128 authority comment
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
That preflight must also reconfirm available included GitHub Actions capacity,
an account budget that stops billable Actions usage at $0, and no billable spend;
any loss of that boundary blocks activation.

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

Before any of the six governed groups, the exact PostgreSQL 17.11 service must
execute an isolated assertion-semantics preflight through the same
`docker exec --interactive`, pinned `psql --file -`, bounded-input path. The
true/pass probe must have process status `0`, null signal, exact UTF-8 stdout
`G2_002_ASSERTION_SEMANTICS/v1|probe=pass|result=pass\n`, and zero stderr bytes.
The false/fail probe must have psql script-error status `3`, null signal, zero
stdout bytes, and one exact UTF-8 stderr line:
`psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:semantics-fail\n`. Both scripts
set `VERBOSITY terse`; with `-X --no-psqlrc -Atq`, `ON_ERROR_STOP=1`, and
`--file -`, this fixes the PostgreSQL 17.11 diagnostic to the terminating DO
statement line while deliberately suppressing DETAIL, HINT and CONTEXT. Every
stream is a Buffer bounded to 4,096 bytes before decoding. Invalid UTF-8,
alternate exits, signals, duplicate/prefixed/suffixed errors, extra NOTICE or
CONTEXT lines, CRLF substitution, arbitrary output, success/database markers,
and pass/fail contradictions reject. These probes exercise the mechanism only;
they do not substitute for any governed group or prove product SQL.

Preflight evidence records the exact stdin, stdout and stderr bytes as base64,
their byte counts and SHA-256 digests, exact exit/signal, and marker/error
observations derived from the observed streams. `marker_emitted` is never a
hard-coded claim. The valid fail stream observes exactly one assertion identity
`semantics-fail`, while observing no semantics success marker, unexpected-pass
marker, or governed database marker.

One-run semantics are split deliberately: the external preflight proves zero
prior target-ref runs before the once-only ref creation; the job locally
requires the exact ref/head/workflow SHA and run attempt 1; and a fresh external
post-run readback must prove the exact single run, complete logs, zero artifacts,
and final cleanup before runtime evidence can be reviewed. Neither external
readback is performed by or delegated to the SQL runner.

Every process boundary requires a plain record whose `status`, `signal`,
`stdout`, and `stderr` are own data properties. Status is a bounded integer or
null, signal is null or a signal name, and both streams are bounded Buffers.
The boundary copies those fields exactly once; marker validation, success
evidence, failure evidence and cleanup decisions use only that immutable
snapshot. Inherited fields, accessors (including changing getters), missing
fields, non-Buffer or oversized streams, invalid error properties, stale
outcomes and spoofed failure records reject without invoking getters; they
cannot produce PASS.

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

The consumed proof7 run exposed five top-level `select set_config(...)` rows in
the proof group and expected `DROP ... CASCADE` notices in cleanup. This local
repair uses five `DO` blocks with `PERFORM set_config(...)` to keep the same
transaction-local claims without result rows. The cleanup session sets
`client_min_messages = warning` before its drops, suppressing expected notices
while retaining warnings and errors. Exit, stderr, and byte-exact terminal
database marker validation remain strict for every group. This source repair
alone is not a new runtime proof.

The fresh-instance, four post-proof and cleanup predicates use planner-safe
server-side PL/pgSQL conditional `RAISE EXCEPTION` blocks. Each successful
predicate completes before its group-specific database-derived marker is
appended; each false predicate fails closed with its own unambiguous assertion
identity and cannot emit that marker. The carrier contract rejects literal
division-by-zero, CASE-deliberate-fault, constant math-domain fault and invalid
constant-cast patterns. Static mutations cover those equivalent
constant-foldable error families. Proof8 has already supplied a disposable SQL/storage run. The proof9 source adds
an API phase after the rolled-back SQL proof and before cleanup. It commits only
synthetic alpha/beta fixture rows in that disposable service. A tokenless child
uses the verified container ID and fixed `docker exec`/`psql` transport under
the authenticated database role. The actual identity deriver, PostgreSQL
context/ownership resolvers and API guard perform 16 own-tenant operations and
30 cross-tenant read/create/update denials across all five families in both
directions. It checks that rejected calls never reach read/write callbacks and
that database state hashes before and after the denials match. The runner
requires exact child evidence and still executes cleanup on API failure.
The local environment has no PostgreSQL engine, so this new composed API path
still requires a separate reviewed one-run proof9 activation and readback.

No artifacts, repository writes, GitHub API writes, comments, statuses,
provider resources, deployment, retained database, production/staging/customer
data, legacy Veroxa, GPT Trade, acceptance, or spending are authorized by this
carrier. Disposal is attempted on every terminal path; GitHub Actions alone is
not evidence of cleanup or G2-002 acceptance.
