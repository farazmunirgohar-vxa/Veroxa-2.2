# Focused lexical maintenance — source only

The independent focused Review2 released exactly one child-maintenance pass
following D3-04-AUDIT-002. D3-04 remains strategy2, cumulative used2/remaining0.
This is not a third structural strategy, new defect identity or restored budget.
The previous source task was closed before this new source-only admission.
Any subsequent independent semantic audit failure ends repair in this task.

Only two lexical implementation details change. SQL/PL line comments now stop
at either raw CR or LF, matching PostgreSQL17.11 backend and psql SQL scanners;
EOF still terminates the comment, while form feed and vertical tab do not.
Supported psql interpolation atoms require raw adjacency before existing token
normalization: `:name`, `:'name'`, `:"name"`, and `:{?name}` use the existing finite
ASCII-name subset. Whitespace or comments within a required atom reject.
SQL casts `::` and PL assignments `:=` are distinct operators. Quoted strings,
quoted identifiers and dollar bodies are not globally normalized or evaluated.

The complete finite ordered SQL/psql/PL structural model and its exact existing
revision2 reference are unchanged. All prior target, guard, payload, sensitivity,
side-effect and order predicates still apply. Unsupported forms fail closed;
this does not claim arbitrary SQL equivalence or PostgreSQL grammar/runtime proof.
The oracle remains pure: no dynamic evaluation, environment, filesystem call,
subprocess, network or authority interfaces were added.

The complete 285-file input is preserved by `BASELINE_MANIFEST.json`; only the
oracle, tests and source validator differ, with all three exact prior files in
`before/`. Every other existing path, including fixture SQL, the 83,917-byte
structural reference, original history, workflows and protected consumers, is
unchanged. The exact 52,459-byte 44-test file remains the active prefix, including
the 37-test prefix. Earlier original 30-test history and the reviewed obsolete
bare-CASE assertion replacement remain intact. All 215 existing generated source
cases are reproduced byte-for-byte; the eight prior audit cases remain in their
old prefix, and the six newest exact cases are added here.

Full new regressions cover CR/LF/CRLF/EOF boundaries, nonterminating comment
whitespace, visible preguard SQL, early payload return, disabled guards, every
required interpolation occurrence with internal whitespace/comment variants,
outside-atom safe spacing and exact quoted-content retention. All specimens are
source text only. Native execution, source audit approval, publication and task
acceptance are not claimed by this implementation.

Primary basis is the exact preserved PostgreSQL REL_17_11 `scan.l`, `psqlscan.l`,
`psqlscanslash.l` and official psql documentation read by the independent auditor.
Their full cached readbacks and focused review/admission identities are bound by
the worker result. No new dependency, scanner runtime or native invocation was
used. Controller owns durable transport and a separately dispatched independent
audit of the frozen source, not this worker.
