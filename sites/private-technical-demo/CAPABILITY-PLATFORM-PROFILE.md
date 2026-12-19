# Synthetic capability platform profile

This source-only contract represents two local service bindings for a future trusted host named `veroxa-synthetic-package-host`. It creates no bindings, host, configuration file or public request handler. It is unregistered and does not activate the inert named Worker entry.

`buildCapabilityPlatformProfile({ownerProps, teamProps}, at)` returns a deeply frozen JSON-only array for Wrangler's `services` field:

| Binding | Service | Named entrypoint | Local intent |
| --- | --- | --- | --- |
| `OWNER_PACKAGE` | `veroxa-synthetic-package` | `RetainedPackageCapability` | `remote: false` |
| `TEAM_PACKAGE` | `veroxa-synthetic-package` | `RetainedPackageCapability` | `remote: false` |

Every descriptor contains exactly `binding`, `service`, `entrypoint`, `props` and `remote`. Callers cannot supply configuration paths, service names or endpoints. This representation follows the installed Wrangler 4.92.0 services schema. Miniflare 4.20260515.0 declarations also describe named entrypoints and props; this module does not emit Miniflare configuration or prove either platform's execution semantics.

## Trusted construction and lifetime

The future synthetic host control program supplies both capability envelopes and an explicit trusted integer construction time in seconds. No default clock, expiry, principal or grant exists. The outer object has exactly two enumerable own data properties. The unchanged `snapshotCapabilityProps` validates and snapshots each envelope, preserving its existing descriptor and JSON-value semantics: nested nonenumerable data values become enumerable snapshot values. It rejects getters, non-JSON values and within-envelope aliases rather than invoking serializers.

`ownerProps.principal` must be `owner`, with both grants null. `teamProps.principal` must be `team`, with independently supplied assignment and object records. Both envelopes must have the same fixed `expiresAt`, strictly after `at` and at most 300 seconds later. Caller mutation cannot change the output.

The trusted host plan must explicitly provide its complete existing Team assignment and object records. The profile preserves opaque records; it does not mint, infer, activate, renew or approve them. Existing Team media validators and the capability entry remain responsible for assignment/object semantics at use. A supplied revoked record remains revoked; successful profile construction is never grant acceptance. No values derive from HTTP requests, headers, routes, arrival ordinals, saved receipts or the mere existence of stored data.

The future host chooses its already distinct Owner or Team binding outside Request, according to a separately admitted immutable synthetic proof plan. There is no public role selector here. Actual dispatch is neither implemented nor proven. At expiry, stop; do not refresh or silently reconstruct an equivalent-looking authority snapshot. Future reconstruction, configuration application or rotation needs fresh admitted scope and freshness checks. Existing per-use expiry and business checks remain unchanged.

## Acceptance boundaries

Focused tests cover descriptor shape, role separation, finite common lifetime, explicit value preservation, deep immutability, rejection and alignment with the installed schema. They execute no Worker, FakeBase, database, bucket, SQL, listener, HTTP, compiler or build. They are initially absent from ordinary full-check registration; registration, full checks, one official build and private source preservation require separate admissions.

`remote: false` is configuration intent, not evidence of local binding creation. Actual trusted-host consumption, platform props delivery, Workerd compatibility, D1/R2 and authentication remain unproven. Previous native SQL/HTTP and full results belong to their exact predecessor source.

Actual Workerd remains `RUNNER_CAPABILITY_BLOCKED`: `/workspace` mode0777 fails the unchanged every-absolute-ancestor policy, and no supported secure execution handoff with fresh custody/preparation is demonstrated. This profile changes no policy, permissions, paths, custody or old harness/migration boundary. The old 22-request/default-entry harness cannot be silently repointed. Historical F2, official-adapter transport, package runtime, browser, artifact publication, migration, live AI, deployment, default-branch and restaurant-readiness holds remain. The restaurant owns business truth.
