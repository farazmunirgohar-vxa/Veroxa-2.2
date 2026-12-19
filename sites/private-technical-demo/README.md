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

The archival checkpoint itself remains unchanged as historical evidence. Current source includes later reviewed integration and PR203 usability and local-auth hardening; the old checkpoint hashes are not claims about current source bytes. The archived `PR203-SOURCE.json` covers the PR204 input. See `INTEGRATION-SOURCE.json` for this local experiment. Generated output, historical execution logs, original candidate SQL, unused D1 examples, and stale pre-deployment narrative documents are excluded. Drizzle migration SQL and metadata are retained as required build/test inputs. The official starter shell and its licensed sources are retained for reproducibility. The logical hosting configuration contains only the existing project ID and DB/BUCKET binding names; it is not a credential or permission grant. No deployment automation is added. (A later change added a local-only CI workflow; see Checks below.)

## Run it locally

Use Node 24. From this directory:

```sh
npm run install:ci     # install the locked dependencies
npm run build          # build the Worker
npm start              # set up the local database, then serve http://127.0.0.1:8787
```

Open http://127.0.0.1:8787. Signed out, you get a short page with a **Sign in** action. Locally that action uses a sign-in stand-in (`seedy@sites.test`) that runs in the Node start wrapper on this machine only; it is not part of the Worker and is absent from the built output. After signing in you can upload a bundled synthetic sample, review it, record a technical decision and create a preview.

- `npm run db:setup` applies the source-controlled migrations to the **local** D1 emulator under `.wrangler/state`. It is repeatable. `npm start` and `npm run dev` run it for you. It never touches a hosted database.
- `npm run dev` serves the same demo from source on http://127.0.0.1:5173 with the same sign-in stand-in.
- `npm start -- --port 9000` picks another port. `npm run start:worker` runs the bare built Worker with no sign-in stand-in, for scripts that inject their own local identity. Run `npm run db:setup` first. Both local launch modes are restricted to loopback and disabled in the managed Sites profile. The raw test worker intentionally trusts fixture headers from other processes on this machine; do not expose it through a tunnel or reverse proxy. It is not a production authentication endpoint. `SITES_LOCAL_STATE` can select a disposable local emulator directory for either startup mode and source-mode dev.
- If an API call returns `database_not_initialised`, the local database has no tables: run `npm run db:setup`. If setup reports tables that already exist, stop the server and back up the entire state directory privately. It may contain pilot uploads and revision history. Keep the original intact and set `SITES_LOCAL_STATE` to a new empty directory to retry.
- Unexpected Worker errors return a generic `temporarily_unavailable`; a fixed sanitized marker (not the exception, message, stack or cause) is printed in the terminal running the server.

Signed-out requests are always `401`. A browser page request to `/` gets the HTML sign-in page as the body; every other signed-out request gets `{"error":"sign_in_required"}`.

## Checks

```sh
npm test               # 162 Site tests plus 92 internal codec checks
npm run lint
node node_modules/typescript/bin/tsc --noEmit
npm run build
npm run test:auth      # local redirect, forged authority, cookie and identity error regressions
npm run test:dev       # source-mode startup with isolated emulator
npm run test:e2e       # built Worker in local workerd: signed-out page, sign-in, empty-database setup, upload, review, decision, preview
npm run test:runtime   # raw Worker fixture smoke and durable review after restart
```

`.github/workflows/ci.yml` at the repository root runs all of these on every pull request. It also checks the root successor source manifest. It uses no secrets and performs no deployment. New checks are acceptance requirements, not an assertion of a successful hosted run.

## Original checkpoint checks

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

The original historical local review established 57 contract/regression tests, TypeScript/build and local workerd smoke coverage. A deployment receipt establishes a deployed artifact, not successful hosted end-to-end interaction. This checkpoint makes no additional claim about hosted sign-in, browser/iOS visual QA, hosted workflow completion, crash/power-loss durability, marketing generation or publishing.
