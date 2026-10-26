# Explicit secure task roots

The prior source contract allowed task roots only below `/workspace/scratch`, while realization required every absolute ancestor to be owned by the current user and not writable by other users. On the observed host `/workspace` is `0777`; all permitted paths therefore failed that policy. `/root` already existed with `0700`. This was a source-contract contradiction, not proof that secure directories were unavailable.

Fresh explicit task configuration now accepts exactly either form:

- `/workspace/scratch/<context>/<task>`
- `/root/veroxa-runtime/<context>/<task>`

The context uses the existing ASCII letters/digits/underscore/hyphen grammar. The task must equal the separately supplied task ID, beginning with a lowercase letter or digit and containing 8–96 lowercase letters/digits/hyphens. JS preparation and Python review-pin validation enforce the same grammar and unchanged finite lifetime. No environment variable, default root selection or automatic relocation is introduced.

Realization also handles archive, evidence and parent paths. Those general paths must be normalized descendants of one of the two exact anchors. They do not all have task-root shape and do not gain authority merely by passing lexical validation. Traversal, duplicate separators, trailing separators, control characters and lookalike prefixes are rejected. Actual filesystem access still walks every absolute ancestor through directory descriptors with nofollow, checking ownership and group/world write permissions. Existing unsafe scratch paths remain unsafe.

Preparation manifests, output/module roots and review pins retain exact original paths. An old archive cannot be rebound to the new anchor. Existing v2 pins, expired fixtures, one-shot journals, no-overwrite behavior and finite expiry/reserve are unchanged. This correction grants no actual fixture preparation, sealing, restoration, Workerd launch, database operation or host-capability activation.

Focused tests use new fictional data only. A real directory-only test under the secure anchor runs without mocking ancestor policy and checks symlink and unsafe-child rejection. The older toy realization tests still explicitly simulate the insecure workspace prefix. Neither establishes actual runtime, cross-context custody or a supported execution handoff.

The same source slice fixes Owner saved-request display for contract-valid timestamps beyond JavaScript Date range: it preserves the exact integer with a milliseconds label, matching the existing Team views. Normal timestamps retain ISO output, and invalid wire timestamps remain rejected. Default saving and all unconfirmed business-truth labels are unchanged.

Full checks and a fresh build are not part of this slice. Missing locked `fast-png@8.0.0`, `fflate@0.8.3`, `iobuffer@6.0.1` and `jpeg-js@0.4.4`, unavailable historical artifacts, actual trusted-host delivery and runtime qualification remain separate dependencies. All release, provider, default-branch and first-restaurant readiness holds remain; readiness is still `4/32`.
