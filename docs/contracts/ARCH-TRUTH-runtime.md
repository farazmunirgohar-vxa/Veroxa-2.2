# ARCH-TRUTH executable boundary source — G2-003

Status: SOURCE_ONLY. The authoritative admission is issue #129 comment 5876507495.
The 457-file SOURCE_REFERENCE predecessor is frozen at commit
`21215f0debb85dff130dd86ee393009b756a33e0`, tree
`f958367c48b1b5e509ff395b05c7f6db1ed03923`, manifest SHA-256
`5d7b0c658b967167ed77f1645903cb8492fe09d13db8a01f7eb19ea7328f1938`.

The database stores source revisions, owner confirmations and disputes as append-only
versioned events. Application roles have no direct table privileges. The read function
checks the actual JWT subject, active tenant membership or service binding and exact
current data ACL; the conditional append also requires active owner membership,
identity digest, current context/ownership, expected revision, current source digest,
category, wording and claim window. It locks the ledger head and advances by one
revision. Each owner confirmation is minted by PostgreSQL; callers cannot submit
an `owner_confirmed` row. The confirmation event stores its exact claim validity
window, so it cannot widen a source's or owner's stated interval. Earlier revisions
remain in the event history.

The async API first runs the accepted tenant scope adapter on real identity evidence,
then reads the ledger with a fixed parameterized query. Each frozen truth evaluator
invocation receives single-use prefetched scope and ledger callbacks. Confirmation
captures the validated command through a callback that throws before any receipt;
the API reports pending only after the conditional append returns a bound revision
and source digest acknowledgement. Failed or replayed callbacks never yield pending.

The qualified source classification and provenance must be verified by a separately
trusted ingestion process before writing a source event. This phase does not provide
that ingestion authority; a caller's self-declared label is never sufficient. The
later disposable runtime proof must exercise independent source verification.
The SQL test and scripts are source artifacts, with no database execution or Actions
activation assigned here. No provider/customer/production/public truth is changed.
