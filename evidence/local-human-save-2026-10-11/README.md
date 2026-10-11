# Local human-save evidence, 2026-10-11

This evidence-only private draft preserves reviewed ordinary-flow observations on PR168 source `5e0839f660778d7dd4970638122ca93f02300490`, tree `ab0a7e36494fdea27a8c2ccfbee95464d87d525c`. It changes no application, test, dependency, migration, build, or configuration file outside this evidence directory. Packaging did not execute the application, make requests, rebuild, or open a database.

## Accepted observations

- `clean-first-save/`: eight successful local requests on one synthetic `jpeg8-landscape` fixture: sample, upload, preview, initial review, original/preview bytes, one retain, and exact immediate readback. Archived-row readback contains one decision, audit, and operation, with no guard.
- `independent-first-save/`: a separate clean eight-request reproduction on the same retained build, plus independent artifact and archived-row checks. Its own synthetic operation differs from the first run. The harness exited zero and observed CLI termination; that CLI's exit code was not separately recorded.
- `save-history/`: twelve successful local requests, adding a deliberate exact replay after acknowledged retain and matching readback, one reasoned reject, immutable two-decision history, and identical history after one graceful official process restart. Both recorded lifecycles exited zero with closed streams.
- `independent-history/`: offline independent review of the twelve-request artifacts, not another execution. It checked all 17 new and 24 prior manifest members, all 234 source file bytes/modes, the retained build integrity, log/request agreement, and a read-only extracted archive copy. Counts are two decisions, two audits, two operations, and zero guards. The replay added no extra decision or operation.

The actual serialized pre/post-restart history SHA-256 is `aa1d7bac6e8d7c5bd5ed8725a39f1baf583cb0e6800b123d39f683dab6a19585`. Retain is version 1; reject is version 2 and supersedes it. Exact readback and stored rows support `COMMITTED_READBACK` for these new operations. The conservative recorder itself leaves POST commit outcome `UNKNOWN`.

All records remain synthetic. Restaurant truth is `NOT_CONFIRMED`, legal rights `NOT_DETERMINED`, Ready `NOT_CREATED`, and publication approval `NOT_GRANTED`.

## Artifact identity and provenance

The runtime used the recent portable local build made for these clean-flow checks. Its receipt is `clean-first-save/source-build-receipt.json`, SHA-256 `3387b843cb91056f83e80d772c4b6c6b7fa26f4544a6b4146398dd4daa9e1ff8`, describing 219 Site source and 71 build files. The local reconstruction commit `d4502c8efde9649a781eae0cd751e51697349c6e` has the same complete source tree as PR168; it is not an application fix commit.

The locally retained build archive has SHA-256 `089828fc4ccaee67dd7151094c573e7fd4b09fdcbfc583944798d739f3663356`; the source archive has SHA-256 `cfe762c584db774e46911a100e013f66e015312d7fcb44ef6073f8fccb9b9941`. These archives are not included here. The unavailable historical failed-run build and logs were not recovered or reconstructed. Exact source recovery does not establish historical runtime-artifact identity.

The retained full-check log records 22 root/helper/runner tests, 19 publication-gate regressions, reader parity, 373 Site tests with internal codec checks, zero lint errors/40 warnings, TypeScript, and one official build. The separate recorder log records 13 passing tests. These are retained results; publication packaging did not rerun them.

## Reading this package

`PUBLICATION-MANIFEST.json` binds every published evidence member to its original source-set filename, byte count, original hash, published hash, and treatment. `SHA256SUMS` covers all package files except itself. The two `original-artifact-manifest.json` files preserve their original bytes and freeze-time wording; they also list omitted local archives/reports. They are provenance inventories, not a claim that every original member is published. Earlier first-save-only gap lists are historical; the later accepted history review supplies the additional bounded observations above.

The two finite harness sources are byte-exact, including their original relative import/output layout. They are historical test source, not a self-contained runner in this relocated directory. Their literal local identities are fabricated fixtures whose SHA-256 values match the synthetic owner references. They are not account credentials or proof of real authentication. No raw private authentication material is included.

Three files are explicitly named `.redacted`: the full-check log and the two command inventories. Only the original absolute workspace prefix is replaced with `<LOCAL_WORKSPACE>`; commands, arguments, results, and all other bytes are retained. Their original-to-published hashes and replacement counts are in the publication manifest. Original files remain local. Request/result/checked-record JSON and lifecycle logs are byte-exact.

Dependencies, executable build archives, SQLite/R2 stores, raw media, credentials, and internal working reports are excluded. The independent review-report hashes are retained as provenance references; concise safe audit results and synthetic reconciliations are included.

## Limits

The historical request-32 HTTP 503 cause and original operation outcome remain unknown. No permanent application fix or fix commit was established.

This one-fixture ordinary subset does not qualify other fixtures, migration upgrades, lost-acknowledgement recovery, altered operation reuse, negative/unauthorized sequences, revocation/current-versus-historical authority, races, rollback, or crash/power-loss durability. Only the history GET was exercised after the graceful restart, not post-restart image fetches. Browser/mobile behavior, real authentication, hosted storage, deployed parity, and production readiness remain unqualified.

This package neither accepts the entire human-review release nor qualifies or activates a scheduler. It authorizes no further execution, merge, deployment, settings change, hosted database action, or default-branch write.
