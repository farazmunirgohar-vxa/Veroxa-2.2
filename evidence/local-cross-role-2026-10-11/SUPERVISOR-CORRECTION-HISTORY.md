# Preserved supervisor finding and correction

Revision 1 was held before runtime. Its plan review found two related blocking defects:

- The driver observed only DevEnv's external error event. Pinned ConfigController parse errors and BundlerController errors could be logged without re-emitting that event, so a post-readiness failure could miss the failure latch and allow further client activity.
- The failure path did not force nonzero process exit or durably retain a lifetime fatal marker. A late error or second reload after the final stage assertion could leave a provisional pass artifact and exit 0.

Revision 2 observes ControllerBus dispatch before vendor filtering, forwards the exact event/receiver once and preserves vendor return/throw behavior. Failure immediately forces exitCode 1, synchronously records each observation and preserves the first fatal before cancellation. Observers remain after teardown; beforeExit/exit enforce fatal/incomplete/active-runtime failure. A clean process-lifetime receipt, actual child exit and clean launcher result are required in addition to provisional stage output.

The targeted revision-2 review closed both components. Fifteen isolated mocked/static supervisor regressions passed and were independently reproduced byte-for-byte. These covered logged-only controller errors, late errors/second reload, failures during serialization, evidence-write failure and exit-code reset. The checks did not import or execute the runtime driver, application or Wrangler. The raw historical test result and exact regression source are included; packaging did not rerun them.

The launcher changed only its proposal-directory reference. No application source, request sequence, migration, audit, runtime count or ceiling expanded. The original proposal's eight files and held review remain untouched locally; revision 2 contains fourteen frozen proposal files. Only revision 2 was subsequently admitted for the single runtime invocation.

## Exact historical identities

- Original proposal manifest: `72b9140449a557bee5524abbb11d30b01c8af4bec2b9f37d0911780f5a0b343d`
- Original driver: `814a02513968cad837f9b6a410c2a8e95f68fcd2577e8f656a46c5165b6c2ef4`
- Original held review: `4487e4114958331d7ed7e3db54dd74e14f6d6af0f1c9d055777c4739f4931216`
- Revision-2 proposal manifest: `69b4ca41d0ab10d4ddbe1cd5090305c8e40b06e18439e52c052f1bdf48aa09e6`
- Revision-2 driver: `6b801877937cd68b124f8b4ef2324d59dccfc20178ee70cc47718e935909ceb3`
- Revision-2 targeted PASS review: `369303359011d381e1cdc4f7c0ff7a0836c61113617f31689bf57140c5a3c336`
- Author and independent regression-result SHA-256: `f6cf38954a212eeb874c2b6dbfd2cbc031dfd7d364f8f11a3ed5ff6098f262a9`
- Exact revision diff, retained but not published: `e629d119f11622a944b0f6d4bc4a54e946ee3f9544746b16dda24f60e1945781`

This preserves a held plan and correction, not a failed application-runtime attempt. Raw internal review reports, planning text and working notes are excluded from publication. Plan review and mocked tests alone do not establish whole-workflow reliability or release readiness.
