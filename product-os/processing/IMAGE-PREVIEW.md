# Local receipt-bound image preview

This is an additive local synthetic component, based on the exact PR #154 source at
`dee8be081d60f338897d017a85dbd75948f5d342`. It is not an active hosted feature, AI
analysis, content review, legal clearance, Ready package, approval or publication.
The historical AGENTS/CTRL routing is unchanged; this component does not run its
specialized build engine, alter its history or claim a gate acceptance.

## Outcome and boundaries

`createImagePreviewService` creates one PNG for one selected receipt object. It
requires the exact persisted current `DECODED` image assessment and audit, matching
assessment result digest, receipt, committed outbox event, original reference,
original version and rehashed source bytes. A receipt whose complete assessment
is not `DECODED` is rejected even if the selected object alone decoded. Assessment
age alone does not invalidate unchanged bytes: the existing assessment contract
has no expiry. Old rules, changed source or mismatched evidence do invalidate it.
No pixels imply restaurant, dish, person, ownership, safety or business truth.

The default longest edge is 512 pixels. A trusted constructor may choose 1–512,
which creates a distinct ruleset and preview history. EXIF orientation 1–8 is
applied before geometry. Integer dimensions use floor with a one-pixel minimum,
so aspect ratio is preserved within unavoidable pixel rounding; there is no crop
or upscale. Pillow 12.3.0 uses LANCZOS and PNG compression level 6. Explicitly
supported source color modes are L, LA, RGB and RGBA, with PNG source samples
restricted to 8 bits by checking the verified IHDR. Pillow mode alone cannot
establish sample depth: it can expose 16-bit RGB/RGBA as 8-bit modes. PNG
verification runs immediately after open, before EXIF access can load pixels.
A second open handles metadata, orientation and full loading. Palette, CMYK, 16-bit, floating
point, keyed transparency and invalid orientation are rejected. Alpha-bearing
modes are retained. ICC profiles are not interpreted or copied; this is not a
color-managed rendering or a fidelity guarantee.

A fresh image is constructed from decoded pixel bytes. Output contains only
IHDR, IDAT and IEND chunks, with CRC/framing validation. EXIF, text, ICC and other
source metadata are not copied. Visible text, faces or private content already
in the pixels remain visible: this is NOT comprehensive privacy sanitization.
Original bytes, source metadata and all prior evidence remain immutable.

## Authorization and trust

Every operation reauthorizes receipt access and intake processing rights. Separately,
it uses the existing ARCH-RIGHTS authority and vocabulary for `internal_review`,
`internal` platform/audience, worldwide, organic, `crop_resize`, with no attribution,
endorsement, resale, sensitive inference or sublicense. Intake purpose alone is
insufficient. All non-asset subjects declared in the current ledger become
required components; ambiguous subject kinds fail closed. Undeclared embedded
content is not discovered or cleared by this technical component.

Constructor dependencies are trusted in-process composition, not request fields.
Tenant scope, the latest rights ledger, grantor authority and clock must be supplied
by trusted implementations. The demo/tests supply explicitly synthetic grants and
identity fixtures, never real login or legal clearance. ARCH-RIGHTS tracks ledger
monotonicity within its authority instance; this local module is not a persistent
rights ledger, identity provider or revocation distribution system. The application
must supply fresh authoritative rights after reopen too. A complete privileged
replacement of the database, original store and trusted resolvers is outside this
component's integrity boundary; hashes are integrity checks, not signatures.

The caller cannot supply a time. Fresh rights checks occur before source decoding,
again before commit, before replay/read return and after commit. Revocation or
expiry prevents returning bytes, while committed history is retained. A valid new
grant can authorize a historical read without rewriting creation evidence. Rights
changes within an operation fail closed. Independent changes occurring after the
final synchronous check require a stronger transactional authorization system;
this prototype makes no production concurrency claim.

## Persistence and identity

PNG BLOB, derivative/evidence record and audit are committed in one SQLite
transaction; there is no preview filesystem/database dual write. Append-only
triggers reject supported updates/deletes. The immutable derivative uses the
existing `validateDerivative` and `validateLineage` with exact original parent
reference/version. Identity hashes include tenant, receipt, event, selected object,
original reference/version, exact source assessment/result and transform rules.
Rules include hashes of the exact Python encoder and JavaScript adapter source,
so changing that implementation also creates a distinct ruleset identity.
The full identity digest is reversibly represented in base36 with an alphabetic
prefix to fit the existing derivative ID grammar; no digest bits are truncated.

Replays and reads rehash originals, validate stored PNG framing/hash, rebuild the
exact evidence/derivative record, validate the audit and reauthorize. Same inputs
return the original bytes and creation evidence. New rules have distinct history;
conflicting rows fail closed. Simulated failures before commit roll back both
records and bytes. A lost post-commit acknowledgement reports `unknown_effect`;
retry reconciles the exact stored result. The synthetic evidence snapshot export
is separate, after an authorized read, and is not a persisted runtime dependency.

## Runtime bounds and limits

Requires Node 24 and Python 3.10+ with `image-requirements.txt` (Pillow 12.3.0).
JPEG/PNG only, no APNG or multipage input. Input limit 2 MiB, decoded pixel limit
4 million, output PNG limit 2 MiB. The private subprocess protocol is a four-byte
big-endian canonical JSON-header length, bounded header, then PNG bytes. The
parent validates exact fields, dimensions, supported mode, format, byte count,
PNG chunks/CRCs and no trailing data. Timeout is 5 seconds, killed with SIGKILL;
stdout/stderr buffer size is bounded. Invalid output, unavailable decoder, timeout,
nonzero exit or excess output returns no preview.

These checks are not a hard OS CPU/memory sandbox. The process is synchronous,
uses trusted local filesystem/database paths and resolvers, has no network or
provider integration, and has no production-scale concurrency or crash/power-loss
qualification. SQLite FULL synchronous mode does not establish complete hardware
power-loss guarantees. No real customer media is used or authorized here.

## Verify and inspect

Run the complete inherited six-suite set plus the new suite:

    node --test ci/regressions/intake-sqlite-tests.mjs ci/regressions/intake-outbox-tests.mjs ci/regressions/local-original-tests.mjs ci/regressions/local-verification-tests.mjs ci/regressions/technical-decisions-tests.mjs ci/regressions/image-assessment-tests.mjs ci/regressions/image-preview-tests.mjs

Generate a new local synthetic export directory:

    node scripts/demo-image-preview.mjs /tmp/veroxa-preview-demo-new

The script creates an asymmetric transparent source with orientation metadata,
uses intake → assessment → preview → fresh authorized read, and exports the
actual PNG, untouched source, hash/dimension evidence and a static HTML snapshot.
It refuses to overwrite existing export files. Open the HTML locally; its checker
background makes transparency visible. Source browsers may apply EXIF orientation.
The snapshot has no authentication or runtime rights gate and is exclusively for
synthetic inspection. Exported copies cannot be recalled when rights later change.

All prerequisite source files remain byte-identical to authenticated GitHub blobs.
This small reconstruction does not include or run the unrelated full repository,
hosted CI, specialized G3 runner, production services or browser deployment.
Independent review of the frozen manifest is required before draft preservation.
