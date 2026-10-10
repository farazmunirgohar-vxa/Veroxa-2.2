# Local immutable original bytes: ordinary component increment

This additive component builds on commit `8bec836e557d4c38296811d772f105448422d439`.
Existing media, intake and SQLite contracts are unchanged. No archived runner, old
acceptance record, A2 hold or formal G3 acceptance is changed or superseded.

## What is implemented

`createLocalOriginalStore({root, intakeStore, maxObjectBytes?, checkpoint?})`
provides synchronous internal storage dependencies for `createIntakeService`:
`observeObject` and `resolveMediaOriginal`. Wire those functions into the unchanged
service alongside the existing SQLite intake store and trusted authority/rights
implementations. The tests explicitly use synthetic authority and rights fixtures;
they are not real authentication or rights clearance.

After issuing a session, construct `binding` from its `tenant_id`, `session_id`, and
one slot's `slot`, `object_id`, `storage_locator_sha256`. Call
`putOriginal({binding, bytes: Buffer, media_type, now})`, then the unchanged
`verifyObject` and `acceptSession` methods. The adapter reads the stored session
before writing and checks exact tenant/slot/object/locator ownership. It only
creates for PENDING, unexpired sessions. ACCEPTED sessions can replay an existing
identical original but cannot recreate a missing one. Aborted/failed sessions
cannot create. Direct adapter methods are trusted internal dependencies, not a
public authorization API; an authenticated application boundary is still required.

The original payload is preserved byte-for-byte. Its SHA-256 and byte length are
computed from a snapshot of the supplied Buffer, then checked by reading the file.
The on-disk `.original` file is a STORAGE CONTAINER, not a raw PNG/JPEG/etc:
a 4-byte big-endian header length, a bounded JSON header, and the unchanged original
payload. Header bytes are excluded from payload digest, payload length and reads.
The header binds the original record to the intake observation. MIME type is a
validated caller declaration, not a decoded or sniffed media assessment.

Files are addressed by SHA-256(tenant ID)/SHA-256(object ID), and opened using `wx`.
There is no overwrite, append, update or deletion method. Existing keys require a
verified file with matching binding, content hash, byte length and MIME type.
An identical retry returns the original stored timestamps and references even if
`now` changes; a changed payload returns `immutable_conflict` without overwriting.
A duplicate opener encountering a partial file fails closed and can retry later;
multi-process scheduling and crash recovery have not been tested.

`readRange({binding, offset=0, length=65536})` returns only payload bytes, at most
64 KiB, after verifying the entire payload using 64 KiB scratch space. Ranges at
or beyond EOF return an empty Buffer. No unverified bytes are returned. A write
accepts a caller Buffer plus one private copy bounded by `maxObjectBytes` (default
10 MiB; configurable from 1 byte through the existing 100 MiB contract ceiling)
and the session's smaller limit. The header is at most 8 KiB. Reads validate total
file size before allocating bounded header/scratch/range buffers. This is bounded
memory, not a streaming upload implementation or measured performance claim.
Each range currently rereads/hashes the full payload.

## Interruption and receipt reconciliation

Filesystem creation and the SQLite receipt are DIFFERENT resources. There is no
atomic transaction across them. The adapter never removes originals when SQLite
or the service fails. `reconcileOriginal(binding)` verifies current bytes and
returns `STORED_UNRECEIPTED` or `RECEIPTED` with the matching receipt ID. It is a
per-object reconciliation operation, not an automatic orphan-directory sweeper.
The committed receipt's original reference and storage/content bindings must
match. An exception or missing/corrupt file is not a successful reconciliation.

- Before create: no payload file; retry is safe.
- After header/partial write: the partial file remains. Reads, verify and retry
  fail; there is no automatic in-place repair. The smallest safe application route
  is a NEW issued session/idempotency key/object ID with the original upload bytes,
  preserving the old partial file. Choosing that route is an application/user
  decision; this adapter does not create sessions automatically. Same-key repair,
  forensic inspection or deletion would need a separately designed operator flow.
- After full write but before response: close/reopen and identical retry verify and
  return the stored original; it remains unreceipted until intake completes.
- Before/inside receipt commit: preserve the file; retry the existing intake
  request after the failure clears. SQLite transaction rollback leaves no receipt.
- Lost receipt response after COMMIT: unchanged intake reconciliation returns the
  durable receipt. Storage readback confirms its original reference and bytes.

The existing intake service intentionally replays an already accepted receipt as
historical evidence without rerunning all current storage/rights dependencies.
Later corruption does not rewrite that history. Call `reconcileOriginal` or
`readRange` for current storage verification; these fail on missing/corrupt files.

## Evidence and limits

Run only this ordinary component proof (no historical aggregate runner):

```sh
node --test --test-isolation=none ci/regressions/local-original-tests.mjs ci/regressions/intake-sqlite-tests.mjs
```

25 tests pass: 14 new storage/integration tests and 11 unchanged SQLite tests.
Observed environment: Node v24.19.0, SQLite 3.53.3, Linux x64. Tests use temporary
local files, real SQLite and explicit in-process exceptions/statement failures.
They include close/reopen, payload equality, immutable retries, tenant/session
refusals, corruption, partial files, bounded reads, missing accepted files,
expired/aborted sessions, receipt rollback and lost receipt responses.
Test-only file corruption/deletion and temporary-directory cleanup are outside the
production adapter API. The image-like fixture is only a byte/signature fixture.

Assumptions: an application-owned local filesystem and directory hierarchy,
trusted internal dependencies, no competing writer outside this create-only API,
and cryptographic hash collision resistance. This is application-level immutable
storage, not WORM hardware, a tamper-proof store or an OS permission boundary.
The reader requests O_NOFOLLOW for the leaf on the tested Linux platform; untrusted
parent-directory/symlink races and network filesystems are not supported.

File fsync is requested, but directory fsync and storage-stack failure semantics
are not proven. No process kill, power failure, browser, provider, production,
throughput, concurrent-writer or full media-decoding/quality validation is claimed.
No backend UI, AI, outbox, deployment, real customer data, credentials or spend.
A2 holds and previous historical acceptance evidence remain untouched.

## Research informing the design (not implementation proof)

- Lee et al., SOSP 2015, [Implementing Linearizability at Large Scale and Low Latency](https://web.stanford.edu/~ouster/cgi-bin/papers/rifl.pdf): durable completion records allow retries to return prior results. This motivates preserving original records and matching receipt replay. This adapter is not RIFL and does not claim distributed exactly-once or linearizability.
- Pillai et al., OSDI 2014, [All File Systems Are Not Created Equal](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/pillai): crash consistency depends on filesystem persistence behavior. Therefore ordinary reopen and injected exceptions are kept separate from crash/power-loss proof.
- [Official Node 24 filesystem documentation](https://nodejs.org/docs/latest-v24.x/api/fs.html): `wx` fails if the path exists; exclusive flags can be unreliable on network filesystems. `readSync`/`writeSync` return byte counts; loops handle partial transfers. `fsyncSync` requests file synchronization. These API details support the local implementation, not a cross-resource atomicity claim.
