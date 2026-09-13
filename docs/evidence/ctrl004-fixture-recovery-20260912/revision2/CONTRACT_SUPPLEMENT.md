# Revision 2: finite executable structure

This supplement describes the current source-only correction. Every earlier
record under the parent evidence prefix remains historical and byte-immutable.
The SQL fixture is identical to the rejected first source specimen. The prior
source rejection concerned its JavaScript source discriminator, not a newly
observed SQL failure. Nothing here grants source approval, native acceptance,
authority, publication, activation, or a task/Gate transition.

## Structural contract

`STRUCTURAL_CONTRACT.json` is a readable tree generated from the unchanged SQL
fixture. It is not a fixture hash used as a behavioral oracle. The checker builds
the same finite model from the proposed input, then compares complete ordered
nodes and complete expressions. The tree records psql condition parents and
branches, SQL statement boundaries and terminators, SQL-language function bodies,
PL declarations, direct statements, IF branches, FOR bodies, and RETURN nodes.
Every required guard, query, mutation, assertion, rollback and witness therefore
has its own actual parent and position. Extra statements, extra wrappers, dead
branches, early returns, altered queries, removed assertions, swapped witnesses,
disabled psql settings and relocated transactions change that model and reject.
The full statement contract is intentionally conservative: an unmodeled change
is not eligible merely because it appears harmless.

No arbitrary SQL equivalence, PostgreSQL grammar implementation or runtime
reachability theorem is claimed. The finite parser recognizes only the control
forms needed by this fixture; other forms reject. The old token-fragment checks
remain only as historical diagnostic labels after a structural rejection. They
cannot grant eligibility. The pure oracle has no environment, filesystem call,
subprocess, authority, network, eval, or SQL execution interface; its only input
is source text and its static readable contract.

Explicit safe equivalents include SQL keyword/unquoted-identifier case,
whitespace and nested SQL comments, independent dollar delimiters, redundant
whole-predicate parentheses, either safe grouped placement of the closed CASE
target expression, and an immediately preceding assignment of that same complete
map to a fresh text local used only by the declaration/assignment/target guard.
Supported ON_ERROR_STOP values are on/true/1, with case-insensitive Boolean value
spelling but case-sensitive psql command and variable names. No source change to
the actual fixture is needed for these positive examples. Psql raw argument bytes
are accounted for separately: SQL comment stripping cannot hide extra psql
arguments. Non-ASCII executable whitespace is outside the finite contract.

## Preservation and current binding

`BASELINE_MANIFEST.json` preserves the complete 267-file rejected specimen.
Only the oracle, regression file and source validator may differ; their complete
old bytes are retained in `before/`. Every other previous source file, including
the entire old evidence prefix and the SQL fixture, is checked by exact length,
SHA-256, Git blob identity and Git executable mode. The previous 37-test source is
an exact prefix of the new test source. The current source validator binds the
new readable contract and baseline and prohibits additions outside `revision2/`.

The eight exact independent specimens are in `counterexamples/`. Added tests
also systematically move or disable guards, payload queries, assertions and
transactions, and exercise the supported positive forms. Test specimen bytes,
results and complete raw Node command streams are preserved in the worker-owned
external evidence directory. Those synthetic checks do not execute SQL.

## Strategy and runtime boundary

D3-04 strategy 1 was token-subsequence discrimination and was independently
rejected by D3-04-AUDIT-001. This structural strategy is number 2 of the cumulative
maximum 2: after implementation, remaining materially different strategies are
zero. This task/context does not reset any earlier episode. D3-01/02/03 and the
separate older psql exit-handling and fingerprint episodes retain their recorded
consumption. Tooling and test-generator corrections, with failed raw evidence
preserved, are not a third source strategy.

The two init-only native sensitivity probes, shared complete payload, actual
sequence/global-ACL component witnesses and real ROLLBACK remain byte-identical.
Native deferred SQL analysis, complete state sensitivity and transactional effects
remain unproven until an independently reviewed, authorized native run with full
evidence preservation. The hosted evidence capability hold remains fail-closed.
