# Bounded sample response integration

Local-only successor of the frozen technical-reason R2 candidate. Independent
review is required before publication. Nothing was pushed or deployed.

## Actual working reuse

The browser's `/api/sample` download now calls `readBoundedResponseBytes` before
`/api/upload`, using the existing server CAP (200000 bytes) interpolated into the
page and a one-byte minimum. It no longer calls `sample.arrayBuffer()`.
The server's separate `boundedBytes` reader and exact-fixture hash/size checks
are unchanged. This does not impose a new cap on JSON review/history responses.

The adopted files were fetched at exact private Veroxa-2.2 commit
`9be3469041426df81293075afdabf4845cce0b25` (PR153):

- `product-os/transport/bounded-response.mjs`
- `product-os/transport/README.md`
- `ci/regressions/bounded-response-donor-tests.mjs`
- `ci/regressions/bounded-response-hardening-tests.mjs`

All four are byte-identical to that commit; both SHA256 and Git blob IDs were
recomputed against the fetched PR153 transfer manifest. The original README and
manifest remain historical source records: their original “source-only” status
describes PR153, not this new local integration. Their provenance points onward
to the authenticated legacy Veroxa donor. No other legacy runtime was imported.

Exact source: https://github.com/farazmunirgohar-vxa/Veroxa-2.2/blob/9be3469041426df81293075afdabf4845cce0b25/product-os/transport/bounded-response.mjs

## Single-source nonce packaging

`scripts/package-response-reader.mjs` reads the exact pinned helper source,
verifies its SHA256, strips only line-leading ESM `export ` keywords, rejects
unsafe inline-script delimiters, and generates `worker/bounded-response-inline.mjs`.
The generated module exports a literal source string, which `worker/index.js`
embeds in its existing nonce-protected script. No eval, additional script tag,
external script, CSP relaxation, dependency, or handwritten duplicate is used.
The normal dev/build entry regenerates this module. The test suite runs its
`--check` mode to detect drift. Changing the pinned source requires explicit
provenance review and updating the source hash.

## Verification and limits

- 162 local tests pass: inherited 129, original helper regressions 14, new tests 19.
- Five sample fixtures pass through the real sample route and the embedded client
  script with byte-for-byte identical upload bodies.
- Missing/empty bodies, malformed lengths/chunks, oversized declarations/streams,
  truncated streams, read/fetch failure and HTTP failure stop before upload.
- Exact 200000-byte chunks succeed with and without Content-Length. This tests the
  transport limit, not acceptance as a catalog fixture by the real server.
- Failures release busy state, restore explicit retry, retain the original
  operation/sample in session storage, prevent a new operation, and never retry
  automatically. Successful explicit retry uses the same ID and restores intake.
- Double-clicks while reading cannot create a second request chain.
- TypeScript and the existing framework build pass. Full lint remains blocked by
  two inherited no-this-alias errors in unchanged test files; 41 existing warnings.
  The changed/new implementation and test files have no lint errors.

These are local unit/DOM-emulation/build checks, not real-browser, mobile,
accessibility, hosted durability, or workerd evidence. No new network experiment
or stopped diagnostic was retried. No caller AbortController/deadline was added:
never-ending streams, endless empty chunks, or stalled cancellation may still
wait indefinitely. The cap bounds accumulated payload, not upstream allocation
or total memory. Exact fixture content is still validated by the server.

Held PR157 human-review code is not included. This is a useful transport hardening
step, not first-Momo readiness or publication approval by itself.

## Reproduce

    node scripts/package-response-reader.mjs --check
    node --test ci/*tests.mjs ci/reviewer-regressions.mjs ci/reviewer-extra-regressions.mjs ci/regressions/*tests.mjs
    node node_modules/typescript/bin/tsc --noEmit
    npm run build
    npm run lint
