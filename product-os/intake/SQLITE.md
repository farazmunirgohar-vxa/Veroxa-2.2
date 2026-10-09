# SQLite intake records

Additive, trusted server-side storage adapter for the unchanged `createIntakeService`.
Use Node 24 with its built-in `node:sqlite`; verified here on Node v24.19.0. No npm
packages are required. Node's SQLite API was experimental in the Node 24.0 documentation;
this is a bounded component implementation, not a production deployment approval.

```js
import {createIntakeService} from './index.mjs';
import {createSqliteIntakeStore} from './sqlite-store.mjs';
const store = createSqliteIntakeStore({filename: '/private/path/intake.sqlite'});
// Supply the same trusted authority, observation, original-media, rights and ID
// dependencies required by createIntakeService, plus this store.
// Close the store when the owning application shuts down.
```

The filename must identify a dedicated local database owned by this adapter. Its
parent directory must already exist. The embedding application owns filesystem
access, backups, lifecycle and unique ID generation. This is not an HTTP/API route,
tenant authorization endpoint, untrusted database-file reader or migration tool.
The store handle is trusted infrastructure; never give it to client callers.

## Atomicity and boundaries

- Separate SQLite rows persist full validated session, verified-object and receipt
  records, plus exact payload-bound operation results. Values use prepared bindings.
- `BEGIN IMMEDIATE` serializes writes. Session/slot reservation and its operation
  result commit together; so do verified-object reservation and its operation result.
- Receipt, accepted-session transition and completion result commit in one transaction.
  The unchanged service's later identical session replacement is an acknowledgement.
- Primary/unique/foreign-key constraints, immutable record comparisons and version
  conditions prevent ID collisions, changed retry replacement and stale transitions.
- Current authority, tenant/principal access, observed storage, immutable originals
  and live rights checks remain in the unchanged service. The adapter does not invent
  authority. Returning an already accepted immutable receipt is recovery evidence,
  not a new rights grant. Read methods are internal and do not authorize callers.
- Rollback-journal mode and FULL synchronization are requested. Busy writers fail
  after a bounded 100 ms wait. Database exceptions become bounded component failures;
  the service reconciles acceptance uncertainty through persisted receipt state.

These are durable intake **records**, not stored/uploaded media bytes. No external
provider action or outbox participates in this transaction. No claim of end-to-end
exactly-once execution, power-loss safety, production readiness, posting, publication,
Ready status, formal G3 acceptance or overall product completion is made.

## Reproduce

From the repository root:

```sh
node ci/regressions/intake-sqlite-tests.mjs
```

This invokes ordinary Node tests in the current process, using temporary SQLite
files and synthetic dependencies. It does not invoke the historical archive/engine
runners, source inventory validators, subprocesses, process-kill tests, services,
providers, customer data or network databases.

Coverage: close/reopen after issue, verify and accept; exact retry results; changed
payload conflicts; current authority/tenant/principal/purpose/version/expiry denials;
rights/original/object substitution denials; a SQLite trigger raising an exception
before the operation insert to verify rollback of earlier writes; response loss after
COMMIT; two-connection reservation/CAS conflicts and busy locking; multi-object order;
immutable returned data; and receipt/session forgery rejection.

Failure injection proves statement-exception rollback and reopen recovery. A clean
close/reopen is not a simulated process crash or hardware/power failure. Tests of
those distinct failure models remain outside this proof.

## Sources and provenance

Exact unchanged dependencies were freshly retrieved through authenticated GitHub at
`3590acca4849892fbe6c34b5b83ad1a1be4357c3`; their Git blob IDs are listed in
`ci/regressions/intake-sqlite-baseline.json`. Existing test setup informed the synthetic
fixtures, but the new test file runs independently. No lost local source is claimed
recovered. The component manifest records fresh source and test SHA-256 hashes.

- [Node 24.0 SQLite API](https://nodejs.org/download/release/v24.0.0/docs/api/sqlite.html):
  synchronous DatabaseSync, bound statements, foreign-key options and busy timeout.
- [SQLite transaction documentation](https://www.sqlite.org/lang_transaction.html):
  write serialization, BEGIN IMMEDIATE, commit failures and explicit rollback.
- [RIFL, SOSP 2015](https://web.stanford.edu/~ouster/cgi-bin/papers/rifl.pdf),
  DOI 10.1145/2815400.2815416: atomic completion records and retry identity informed
  operation-result persistence. Operation records are retained; no GC policy is added.
- [Pillai et al., OSDI 2014](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/pillai):
  distinct storage failure models motivate limiting our evidence to cases actually tested.

Research informs design; it does not prove this implementation.
