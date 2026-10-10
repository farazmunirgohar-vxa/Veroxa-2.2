# Receipt-bound local image assessment

Additive to PR151 c4dccbda674d387f40e90fd52da5d5584fa2e36f. This module does not reinterpret or replace technical byte decisions. A historical technical-byte clearance can coexist with MALFORMED here. Neither is content approval.

## API and trust boundary

`createImageAssessmentService({filename, originalRoot, intakeStore, intakeService})` returns `assess(processingRequest)` and `close()`. The request shape is the existing local verification request. Composition, clock/time value, SQLite path, original root, and authority/rights resolvers are trusted server dependencies, never client-selected. Use the existing concrete intake store/service and the same application-owned local database/root. The additive tables are `local_image_assessments` and `local_image_assessment_audit`.

Each call authenticates the exact current intake:process actor, tenant, purpose and receipt. It verifies the committed event against the same database, compares every original observation and original reference to the receipt, reads the actual stored bytes, and hashes the assembled decoder input. Authority and rights are checked again after decoding. Denied, expired or changed rights block both new writes and replay; no historical success grants current rights.

Full decoding uses Pillow's maintained JPEG/PNG plugins: verify, reopen, load every pixel. It preserves originals and generates no derivative. Dimensions are encoded dimensions before EXIF orientation. PNG animation and multipage input are rejected. Known other raster formats are identified only and rejected before decoding; unidentified data is MALFORMED. No filename-based detection or custom image parser is present. Empty input is MALFORMED at the decoder boundary; the existing intake correctly refuses an empty original before a receipt can exist.

Records preserve tenant, exact receipt/event/object/original IDs, original hash and length, declared type, detected format, dimensions where known, decoder name/version, complete rules, ruleset digest, per-object outcome, aggregate outcome, and explicit limitations. Outcomes: DECODED, MALFORMED, UNSUPPORTED, MISMATCH, LIMIT_EXCEEDED. Aggregate DECODED requires every object to decode; it makes no visual-quality, content-truth, AI, Ready, approval or publication claim.

Identity includes the complete fixed ruleset digest. A future rules/decoder change must use its distinct digest and creates a distinct assessment; existing history is never migrated or reinterpreted. Retrying recomputes technical evidence under fresh rights and compares the exact prior record. A different result under the same identity is an immutable conflict. Single local SQLite writer transactions atomically insert result and audit; duplicate connections/reopened processes converge. Update/delete triggers protect supported history. Privileged file/DB tampering remains outside the trusted root boundary and fails closed when detected.

## Dependency and controls

Python 3.10+ with `Pillow==12.3.0` from official PyPI, pinned in image-requirements.txt, and Node 24 are required. `python3 -I` uses the selected runtime's system/virtual-environment site packages while ignoring PYTHONPATH/user site. The adapter refuses unexpected Pillow versions. No install was needed in the implementation environment. A clean environment can install the pinned requirements from https://pypi.org/project/pillow/12.3.0/.

Decode input is at most 2 MiB/image, 4,000,000 pixels/image and four objects/receipt. Storage admission remains unchanged; over-limit receipts receive a limit result rather than altering intake. Each decoder subprocess has a 5-second best-effort timeout, SIGKILL termination and 16 KiB output cap. The adapter bounds its own stdin read. Pillow decompression-bomb warnings are errors; truncated-image loading is disabled. Codec parsing is performed only by Pillow, not a custom parser. These controls are not a hard OS memory/CPU sandbox, and sync execution blocks its Node caller. Use is confined to local synthetic fixtures. No production concurrency, crash/power-loss durability, adversarial resource isolation or distributed-worker acceptance is claimed.

Unavailable decoder, version/protocol mismatch, timeout and operational storage errors throw and roll back, rather than persist a false image verdict. Postcommit acknowledgement failure reports unknown_effect; replay reconciles the committed record. Decoder tolerance of trailing bytes or unusual metadata is not canonical-file validation or sanitization.

## Verification

Run only these ordinary component tests from this candidate root:

    node --test ci/regressions/image-assessment-tests.mjs ci/regressions/local-verification-tests.mjs ci/regressions/intake-sqlite-tests.mjs ci/regressions/intake-outbox-tests.mjs ci/regressions/technical-decisions-tests.mjs ci/regressions/local-original-tests.mjs

The former specialized G3 runner is not used. No hosted Site, allowlist, existing source, record, workflow, customer data, credentials or provider was changed.

Primary references checked 2026-10-10:
- https://pillow.readthedocs.io/en/stable/reference/Image.html (open is lazy; verify is not full decoding; load and decompression warnings)
- https://pillow.readthedocs.io/en/stable/handbook/image-file-formats.html (JPEG truncation and PNG/APNG frame behavior)
- https://pillow.readthedocs.io/en/stable/releasenotes/12.3.0.html
- https://pypi.org/project/pillow/12.3.0/
