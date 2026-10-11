# Human runtime request evidence: source-only repair

This repair changes test-harness evidence capture only. The preparation-review
runtime, deployment, and general source-release holds are unchanged. Unit proof
of this recorder does not qualify Worker/workerd, D1, R2, HTTP, browser, or hosted
behavior. No runtime invocation, migration, build, retry, readback, network/proxy/
socket diagnosis, credential change, or remote write is part of this repair.

## Why this exists

The accepted-held preparation candidate was local commit
`40883eb0862478410a5a2bc0f7af887cde22f4e7`, tree
`e4c1900aa95eed06cb3b3bf36b00298e5ebbbb1a`. Its first valid synthetic human-retain
request returned HTTP 503. The old harness recorded a fixture only after retain,
replay, and rejection all succeeded, so the random operation ID and exact
request body were absent from the failed artifact. That historical operation
cannot be reconstructed by this repair. Its commit outcome remains unknown.
The historical freeze, failed run, author failures, and review evidence remain
preserved in their original locations; none is rewritten or replaced here.

## Evidence contract

`human-review-request-evidence.mjs` is a side-effect-free harness helper until a
caller explicitly supplies both synchronous persistence and a fetch function.
The runtime harness is still an execution entrypoint, not a unit-test import.

- Before request preparation or fetch, a monotonic request sequence, known
  synthetic fixture, endpoint, allowlisted query fields, operation ID, and
  allowlisted synthetic JSON payload are synchronously saved.
- All existing fixed human-decision inputs, including the full seven-field
  binding, preview ID, expected version, operation ID, decision, and reason,
  are retained exactly. `payload_capture: complete` denotes exact safe JSON
  capture. `redacted` or `not_captured` must never be treated as complete input.
  Binary upload bytes are not duplicated; the fixed sample and operation ID
  are retained. Request identity/authentication headers are never captured.
- The runtime writer atomically replaces
  `evidence/human-review-request-evidence.json` via a same-directory temporary
  file. This is ordinary process-failure evidence preservation, not an fsync or
  power-loss durability guarantee. A failed initial evidence write prevents
  request preparation and fetch. If later storage fails, only the last
  successfully persisted snapshot is established.
- State advances through intent, preparation, awaiting response, response
  headers, body read, returned response or status check/JSON parse/returned
  JSON. The numeric response status is saved before header inspection; safe
  headers are saved before consuming the body. Response byte count and elapsed
  wall time follow when available. No raw body is retained.
- Header names and values are narrowly allowlisted: recognized content type,
  numeric length/retry interval, known cache controls, evidence digest,
  nosniff, and same-origin resource policy. Other header values, cookies,
  authorization, arbitrary URLs, exception messages/stacks/causes, and unknown
  payload keys/values are omitted. Reasons are limited to this harness's fixed
  synthetic literals; future fixture edits must extend tests and this policy
  deliberately instead of logging arbitrary content.
- Request failures retain the exact phase and a safe error kind. Assertions
  outside the client are recorded separately with `request_sequence: null`;
  the last request sequence is context, not a causal attribution. This avoids
  falsely blaming a request for a later SQL or concurrent-request assertion.
- POST is `NOT_SUBMITTED` before preparation completes and conservatively
  `UNKNOWN` once the pre-fetch attempted marker is saved. This marker does not
  prove transmission; a crash between its write and fetch is also unknown.
  Status 200, parsed JSON, 503, body/parse failure, and lost acknowledgement
  never imply commit or rollback. GET/HEAD use `NOT_APPLICABLE`.
- There is no automatic retry, readback, recovery, or commit-success inference.
  Every snapshot has a versioned, stable JSON shape with explicit nulls.
  The existing runtime summary embeds the same request evidence on pass/fail.

## Bounded checks

From the repository root, the standalone test command is:

```sh
node --test sites/private-technical-demo/ci/human-review-request-evidence-tests.mjs
```

All fetch functions in these tests are explicit synthetic mocks. The tests do
not import or execute the runtime entrypoint or application, start a server,
use a database, or use a real network connection. They cover pre-fetch failure,
503 plain text, post-response assertion failure, a simulated committed write
with lost acknowledgement, response-body and JSON failures, normal response
passthrough, safe capture, persistence failure, and concurrent request identity.
A source-read integration assertion checks the runtime wiring without running
it. This command is deliberately not added to build/tool configuration in this
bounded repair. Existing application/Worker/UI, migration, dependencies,
configuration, fixture inputs, and retained build bytes stay unchanged.

The exact candidate, source-only checks, patch, and manifest must be frozen for
independent read-only review. An accepted recorder patch still cannot remove
any runtime HOLD, qualify historical evidence, authorize a new runtime attempt,
or claim first-restaurant readiness progress.
