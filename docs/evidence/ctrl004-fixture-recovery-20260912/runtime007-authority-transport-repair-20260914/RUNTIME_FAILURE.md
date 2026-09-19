# CTRL-004 runtime007 authority-transport failure

- Run/job/attempt: `34813903296` / `103880500693` / `1`
- Activation head: `3b5d033a3516bce409aad2530eeb745ee8bc05b3`
- Observed result: both GitHub authority reads returned HTTP 200 and authority selection passed, then admission failed because the exact canonical two-read batch was 82,956 bytes and the duplicated local reserve was 65,536 bytes.
- Runtime boundary: source validation, Docker, SQL, and PostgreSQL were not reached. Grant007 is consumed and must not be reused.
- Independent evidence verdict: [PASS_EVIDENCE_CLASSIFICATION](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/pull/11#issuecomment-5660094583).
- Regression fixture: `authority-reads/00001.json` and `authority-reads/00002.json` are the exact decoded runtime receipts used to reproduce the failure without network, database, Docker, workflow, or GitHub mutation.

This forward repair changes only the shared authority response/aggregate transport reservation and its tests. It does not claim PostgreSQL proof or CTRL-004 acceptance.
