# Selective legacy response-reader transfer

This is a source-only, opt-in utility. It is not connected to the private demo,
an upload endpoint, a provider, or production. It does not grant upload, tenant,
rights, publication, retry, or network authority.

## Useful donor and exact provenance

Repository: `farazmunirgohar-vxa/Veroxa` (private).
Source commit: `889759ac373eebe5faca31ecebdc515377e2417c`.
Source tree: `d511df7b7fd8db228f0fccc7b4f6f08009d83ffa`.

- [Response reader](https://github.com/farazmunirgohar-vxa/Veroxa/blob/889759ac373eebe5faca31ecebdc515377e2417c/artifacts/veroxa-sites/app/bounded-response.ts), blob `c11289566aecc7b0c18a8cf5e4f02f3729e22a5c`: adapted into `bounded-response.mjs`.
- [Five donor tests](https://github.com/farazmunirgohar-vxa/Veroxa/blob/889759ac373eebe5faca31ecebdc515377e2417c/artifacts/veroxa-sites/tests/bounded-response.test.mjs), blob `5edcfca28b2a7c189398f83c318ff5553b976160`: retained, changing only the import path.

Both donor blob identities were recomputed from GitHub-returned source bytes.
The utility incrementally caps retained response bytes, validates declared
length, preserves compressed-response semantics, and strictly decodes UTF-8.
It fills a transport-layer gap: PR147–151 cover durable local product operations;
PR152 preserves a demo with direct response readers. Neither has this standalone
bounded response reader. No existing retry or authorization implementation is replaced.

## Adaptation versus rebuilding

Transferred logic: byte-limited streaming, early oversized-header rejection,
stream-size enforcement, minimum length, content-encoding-aware length checks,
strict text decode, and the five donor regressions.

Rebuilt/hardened: TypeScript annotations removed for the current dependency-free
ES-module convention; strict decimal Content-Length parsing; normalization of
locked-stream errors; cancellation after an invalid chunk; copying retained
chunks so a producer cannot mutate earlier bytes; skipping empty retained chunks.
Nine additional regressions cover these and boundary cases. Independent review
found that Buffer.slice() aliases its input; retention now uses an owned
Uint8Array copy, with a specific Buffer mutation regression. This correction is
new work, not a claim about the original donor's behavior. No package dependency
was imported. The helper and tests are adaptations, not byte-identical file copies.

## Use and limits

Import `readBoundedResponseBytes` or `readBoundedResponseText` from this module.
Pass a Fetch `Response` and `{ maxBytes, minBytes: 0, errorMessage }`.
`maxBytes` must be a positive safe integer; `minBytes` a nonnegative safe integer
no larger than the maximum. Errors expose the supplied generic error message.

The caller owns status/content-type/schema validation, request authorization,
fetch timeout/AbortSignal, and retry decisions. This helper does not fetch or
retry. It is not an overall network deadline: a stream that never settles, emits
empty chunks indefinitely, or never completes cancellation requires the caller's
transport cancellation/deadline. `maxBytes` caps accumulated payload, not upstream
chunk allocation or total process memory; concatenation temporarily allocates a
second payload-sized buffer. Browser/runtime integration remains unverified.

Run manually with Node 24:

`node --test ci/regressions/bounded-response-donor-tests.mjs ci/regressions/bounded-response-hardening-tests.mjs`

## Reviewed exclusions

- `momo-media-finalize-client.ts`: rejected. It couples requests to legacy Momo
  schemas/endpoints, buffers before enforcing the response cap, and duplicates
  the new intake/receipt retry responsibilities.
- `globals.css` portal tokens: not transferred. The 2.2 demo already owns its
  visual system. Importing global selectors or unused alternate tokens would
  add conflicting, unintegrated styling rather than a useful working feature.
- Legacy portal components, auth/tenant/session helpers, workflow engine,
  migrations, configuration, dependencies, credentials, and customer data:
  excluded. No legacy runtime or evidence status is adopted.

Candidate base: PR151 head `c4dccbda674d387f40e90fd52da5d5584fa2e36f`.
Comparison also checked PR152 head `022276eb276ba01b4d571b78fbe5c88f70e1b733`.
All prior product source, original-media protections, rights/isolation/atomicity,
and the private demo are unchanged. This checkpoint needs independent review
and remote readback; no merge, deployment, or product integration is implied.
