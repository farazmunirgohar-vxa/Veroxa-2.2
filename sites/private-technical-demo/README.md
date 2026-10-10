# Private synthetic Sites demo

This directory is now the maintained Site source on the repository default branch. Read [the root workflow](../../docs/WORKFLOW.md) for current commands, queue, authority, and published-version evidence. The checkpoint description below is preserved history from the original import; its old commit, test counts, fixture limits, and deployment details are not current status.

## Historical checkpoint description

This isolated directory preserves the runtime, build shell, dependency lock and local tests of the already deployed private technical demo. It is an archival GitHub checkpoint, not a new deployment or a replacement for the repository's Node/SQLite `product-os/` implementation.

## Provenance and scope

- Native deployed source commit: `76b245444551e63a6148991e63cf908378ac5b10`.
- Product comparison baseline: PR151, `c4dccbda674d387f40e90fd52da5d5584fa2e36f`.
- Existing owner-private Site: https://veroxa-private-technical-demo.fgohar1.chatgpt.site
- Existing successful deployment: `appgdep_6ac9819a2bc481919cfbff3b5b16f2ec`.
- `CHECKPOINT.json` lists every preserved source blob and deliberate omission. This is a curated snapshot, not an identical 203-file native repository mirror. This README and CHECKPOINT.json are archival additions and were not deployed.

Source bytes are unchanged. Generated output, historical execution logs, original candidate SQL, unused D1 examples, and stale pre-deployment narrative documents are excluded. Drizzle migration SQL and metadata are retained as required build/test inputs. The official starter shell and its licensed sources are retained for reproducibility. The logical hosting configuration contains only the existing project ID and DB/BUCKET binding names; it is not a credential or permission grant. No workflows or deployment automation are added.

## Local checks

Use Node 24. From this directory:

```sh
node --test ci/local-contract-tests.mjs ci/reviewer-regressions.mjs ci/reviewer-extra-regressions.mjs
npm run install:ci
node node_modules/typescript/bin/tsc --noEmit
npm run build
```

The 57 local tests need no dependency installation or network. For an official Sites environment, use its supported install/build helpers with the supplied lockfile. Build/typecheck require the locked dependency set. Existing local runtime smoke scripts additionally require a built Worker and local Wrangler D1 migrations, and write into an `evidence/` directory; create that ignored directory before explicitly invoking them. No hosted operation is necessary for the basic tests.

## Runtime boundaries

The thin route adapters call `worker/index.js`. Its D1/R2 implementation is a separate asynchronous port of the PR151 local SQLite/filesystem contracts, not runtime-equivalent storage or a migration of existing records. `ci/baseline/product-os/` is immutable comparison code used only by tests.

The Site admits only two bundled synthetic 18-byte PNG-signature fixtures. These are not decoded images or customer media. Visitor access is owned by the native owner-private Sites gateway; synthetic Team roles remain server-owned fixtures, not production Team membership. Do not deploy behind another proxy that trusts arbitrary authentication headers.

An accepted record chain commits in one guarded D1 batch. R2 checks are point-in-time observations; there is no cross-D1/R2 transaction or distributed exactly-once guarantee. Original bytes are conditionally written, reread and hashed. Technical decision history is append-only and retries reconcile exact operations. Technical approval does not mean content, legal or publication approval.

The original local review established 57 contract/regression tests, TypeScript/build and local workerd smoke coverage. A deployment receipt establishes a deployed artifact, not successful hosted end-to-end interaction. This checkpoint makes no additional claim about hosted sign-in, browser/iOS visual QA, hosted workflow completion, crash/power-loss durability, marketing generation or publishing.
