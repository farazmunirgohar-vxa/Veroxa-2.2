# Bounded local Owner save, reload and restart evidence

This evidence package preserves the independently accepted local Worker-layer synthetic proof on corrected source tree `de8e92fd883e6b1e0c01ab43b262e9e255d1e1b2`. The identical 244-file source is preserved in private draft [PR173](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/173), head `8c275a3875b57e2dd495aec813e2cecec25d7168`, stacked on PR172. It is evidence only: no source change, merge, deployment, new runtime operation or readiness increase.

## Accepted scope

One finite sequence made eleven ordinary loopback HTTP requests against the explicit synthetic Worker fixture: seven before and four after one deliberate identical-byte restart. It created A/version 1, read current A, deliberately replayed exactly A, updated to B/version 2 and read the request. After restart it read the page, latest B, immutable operation A/version 1 and operation B/version 2. No post-restart POST occurred. Five local migrations ran once; two application starts became ready and both API teardowns resolved. The fixture uses a fixed fictional server-owned identity and tenant. All restaurant facts remain UNCONFIRMED.

A separately admitted final audit queried one byte-verified copy of the closed runtime3 state. It returned 19 result sets: one request binding, two versions, two operations, ten empty unrelated tables, exact full records/history/commands, eight exact triggers, an empty foreign-key check and quick_check = ok. All nine copied state files matched before opening. D1 WAL/SHM bookkeeping changed only in the opened copy; original evidence remained unchanged. Audit2 and its launcher exited 0 with no signals or owned leftovers.

Independent final acceptance is the bounded disposition in `review/FINAL-BOUNDED-REVIEW.redacted.json`. Original retained report SHA-256: `c463d35b367629335efa5161b6622e10a31b32861dc59ca9b83e79662dfd9eb4`. Its original bytes are not claimed for the redacted derivative. Source independent review SHA-256: `2b519ef0edc72838df66870c656fc7efbdd2fbd3b21b32bf5be4eb6b3cbeb5ef`; source review remains separately retained rather than included here.

## Retained failures and changed approach

1. Runtime1: five migrations, then workerd rejected the named LOCAL_IDENTITY string export before readiness; zero HTTP/restart/audit. API cleanup failed with ERR_RUNTIME_FAILURE, but owned-process cleanup left no processes. A separately accepted four-path test-only correction made the entry default-only.
2. Runtime2: five migrations and one ready start, then a relative/absolute source-map path assertion failed before HTTP. No source defect was inferred. A separately reviewed driver correction resolved and checked containment of the metadata path.
3. Runtime3: all eleven requests and the same-byte restart passed, then the original final 13-term UNION ALL count query failed with SQLITE_ERROR. The original overall report and launcher exit 1 remain preserved. There is no claim about an undocumented numeric backend limit.
4. Audit1: a fresh state copy and one 19-statement local D1 batch failed with SQLITE_AUTH, exit 1 and zero result sets. No individual failing statement was identified. The pinned authorizer excludes integrity_check. No bypass or automatic retry occurred.
5. Audit2: acceptance was expressly revised before a fresh reviewed one-shot audit to exact records/history/commands/triggers/FK and supported quick_check. That revised audit succeeded. The earlier stronger integrity criterion remains unsatisfied.

## Important exclusions

- PRAGMA integrity_check remains UNVERIFIED. UNIQUE-constraint integrity and index-content versus table-content consistency remain UNVERIFIED. quick_check is not equivalent.
- No broad durability, crash recovery, power loss, multi-process concurrency or hosted D1 durability qualification.
- No actual browser execution, event behavior, visual/layout/accessibility acceptance or browser CSP enforcement proof. Raw HTML/CSP and VM checks are not browser proof.
- The executed entry was the admitted Worker fixture, not the official application build or framework adapter. Retained build identity does not establish official-build runtime qualification.
- No hosted authentication, real Owner/Team membership, production tenant authority or provider operation.
- No diagnosis or resolution of unrelated historical 503/proxy behavior; no claim that the entire workflow is reliable or that failed attempts passed.
- Default Save and Load remain disabled. No merge, deployment, activation, default-branch/settings change or new readiness credit; readiness stays 4/32.

## Package integrity and privacy

PUBLICATION-MANIFEST.json binds every package file except itself, with bytes/SHA-256, original evidence identity and representation. EXACT_ORIGINAL_BYTES means no transformation. REDACTED_DERIVATIVE means only replacement of the absolute workspace prefix with [LOCAL_WORKSPACE], an internal executor label with [EXECUTOR_ROLE], and removal of ANSI color sequences; the original and derivative hashes are separate. Derived summaries are labeled separately. The private workspace path is never included. Original failed reports retain their historical dispositions, even where final independent reconciliation supersedes a pending-audit claim.

Raw HTTP request/response transcripts and audit2 output contain only the fixed fictional fixture, generated synthetic IDs and UNCONFIRMED proposals. Full response bodies are preserved unchanged. No raw database/WAL/SHM file, runtime state directory, dependencies, generated executable/source map, official build archive, private working note, credential or secret is included. Original attempt manifests bind the omitted artifacts by relative name, byte count and hash; those references do not imply the artifacts are included.

The accepted executable was identical across restart: entry SHA-256 `fbbd67af0b9d3a5a88e890ef5a3eae1a9155f00eddd102f156331ad0d7cc8071`, map SHA-256 `7328f565648cc7f3146b29677bdf3ffbe04b660cf739e24b4510e915047d0637`, executable plus original absolute sourceURL SHA-256 `ea1085f5defb6feb51e0c7ba1c9d7011758df872003a8986f33945368b15918b`. Because that sourceURL contained the original absolute path, the final digest is a retained identity claim, not independently reconstructable from the redacted path or this package alone. Both original artifacts remain separately retained and were checked by the independent reviewer.

Preparation rehashed all 224 files across the five frozen attempt manifests without opening a database, rerunning tests/builds or starting runtime. Source remote readback is separately bound in `source/`. GitHub's skipped Supabase Preview is not a hosted CI pass.
