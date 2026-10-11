# Local synthetic cross-role proof, 11 October 2026

The frozen local proof was independently accepted for a bounded Worker-layer flow: an Owner saved a synthetic request, a distinct read-only Team principal read the exact same canonical version, and an Owner restart recovered the immutable request history. This package preserves evidence of that historical run. It is locally prepared, pending independent package review and separate private draft preservation authorization.

## Exact source and outcome

- Source: [PR176](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/176), head `f454e1ec2c0511c9462afa83562693dfdf06519c`, tree `222571e12bbf0c68d75e27fbd23dcad2d338d292`. This source commit is the only intended parent of any later evidence-only preservation. All 252 source files, bytes, modes and complete tree were rechecked without changes while packaging.
- One run: 14 successful requests (7 Owner, 3 distinct-Team GETs, then 4 restarted-Owner reads); three application starts; two fixture compilations; five unchanged migrations; one same-byte Owner restart; zero official application rebuilds.
- One copied-state audit returned 19 successful result sets: one request binding, two versions, two distinct operations, ten other tables empty, eight exact triggers, empty foreign-key check and quick_check `ok`.
- Team reads preserve the original Owner binding and exact canonical B, including authored text and UNCONFIRMED states. A and B remain immutable. Team made no write request.
- Three API teardowns, process-lifetime evidence, actual child exit 0 and a launcher receipt with no owned leftovers support clean termination of this run. Provisional stage success alone was not accepted.

## Read the evidence

- `runtime/http/`: exact synthetic request/response JSONL and phase results. These contain returned HTML for inspection, not browser-execution evidence.
- `runtime/`: migration/audit command results, startup/options/identity records, closed-state copy receipt and lifecycle logs. `launcher/` contains raw server stdout and actual child/cleanup results.
- `harness/`: reviewed historical orchestration, finite clients, fixed synthetic fixtures, audit SQL and isolated supervisor regression source. Files marked `.path-redacted` are explicitly identified derivatives; other harness files retain exact original bytes.
- `TECHNICAL-REVIEW-SUMMARY.md` and `SUPERVISOR-CORRECTION-HISTORY.md`: technical conclusions and the original held finding/correction, with original report hashes.
- `PUBLICATION-MANIFEST.json`: every payload file's original input path(s), original and published SHA-256/size, treatment and any literal path replacement. It also identifies omitted runtime artifacts by hash. The manifest excludes itself to avoid a circular digest; the external package freeze binds it.
- `provenance/`: exact historical inventories. Their freeze-time statuses intentionally remain unchanged; current acceptance is described here and in the identity record.

Only the internal absolute workspace-root prefix is replaced with `[LOCAL_WORKSPACE]` in clearly named derivatives. No commands, request data, SQL, timestamps or results are otherwise rewritten. Originals are untouched and their exact hashes remain recorded. Original relative harness import paths and toolchain paths are retained as historical evidence. This is not a portable executable or a request to rerun the proof.

Raw SQLite/state, generated executable bundles/maps, build archives, dependencies, credentials and raw internal reports are excluded. Their relevant identities remain available in the provenance inventories. The original review reports are represented by technical summaries and hashes only. PR171's human-media evidence and migration lineage remain separate and uncombined.

## Limits

Full integrity_check, UNIQUE-constraint integrity and index-content consistency remain unverified. Browser JavaScript/CSP enforcement, interactive UI, framework/official-build runtime, hosted authentication and real membership, hosted durability/replication, crash/power-loss, multi-process concurrency and whole-workflow reliability are not established. The exact official-adapter transport release gate remains unresolved. First-restaurant readiness remains 4/32.

This package changes no application source, default behavior, live demo or production state. Package preparation performed only read-only inspection, opaque file hashing and new evidence-file writes. It did not execute the harness, open a database through any engine, send application HTTP, migrate, compile, build or write remotely.
