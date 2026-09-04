# Veroxa 2.2 Active Documents Index

| Control field | Value |
|---|---|
| Record ID | ACTIVE-DOCS-INDEX |
| Record type | Active-document router |
| Version | 1.0.31 |
| Status | CURRENT_CTRL001_CTRL002_PASS_AUTH016_CTRL003_DETACHED_RECONCILIATION_CANDIDATE_AUDIT_REQUIRED |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-04T02:20:39Z |
| Supersedes | ACTIVE-DOCS-INDEX@1.0.30 |
| Superseded by | None |
| Repository | farazmunirgohar-vxa/Veroxa-2.2 (github_repository_id 1353041974) |
| Default branch baseline | Veroxa at 3d1a45dc6801b4344a248e6a6f7d88692d725871 |
| Active work branch | build/gate1-ctrl-003, created at frozen CTRL-002 PASS head 20a8647a942d6a02aa2b99e506374f27da1b6d37 |
| Stacked base | build/gate1-ctrl-002 at verified CTRL-002 head 20a8647a942d6a02aa2b99e506374f27da1b6d37 |
| Stacked draft PR | #3, read back open, draft, unmerged, same-repository head on build/gate1-ctrl-003 at 506c4fa4bb5a11e50c1226be4325ace08f21c0f2; authorization -016 permits one detached initial provenance-reconciliation candidate from that exact parent and requires an independent candidate-bound audit before any branch update |

This file routes readers to the one active record for each governance question. It does not replace the records it points to and does not independently authorize work. Its status is branch-scoped until these exact bytes are committed and independently reviewed.

## Active records

| Question | Active record | Stable ID | Version | Status |
|---|---|---|---|---|
| What repository-wide operating policy applies? | [../AGENTS.md](../AGENTS.md) | REPO-POLICY-001 | 1.0.16 | Current controlled CTRL-003 authorization -016 detached reconciliation candidate on this branch |
| What governs Veroxa 2.2? | [governance/MASTER_ADOPTION.md](governance/MASTER_ADOPTION.md) | MASTER-ADOPTION-001 | 2.0.0 | Operations Manual v2.0 adopted; recorded |
| Which source artifacts and repositories are authoritative? | [governance/SOURCE_MANIFEST.json](governance/SOURCE_MANIFEST.json) | SOURCE-MANIFEST-001 | 2.0.0 | Current |
| How are governance records versioned and superseded? | [governance/RECORD_POLICY.md](governance/RECORD_POLICY.md) | RECORD-POLICY-001 | 1.0.1 | Current |
| What did Gate 0/current-control refresh actually observe? | [current-state/CS-20260901-001.json](current-state/CS-20260901-001.json) | CS-20260901-001 | 1.0.26 | CTRL-001 and CTRL-002 verified PASS; authorization -011 evidence is provenance-quarantined; settled -016 admission and one detached reconciliation candidate preserve the proven CTRL-003 technical surface; candidate audit remains required |
| What founder decisions currently apply? | [governance/FOUNDER_DECISIONS.json](governance/FOUNDER_DECISIONS.json) | DECISION-REGISTER-001 | 1.0.1 | Current |
| What actions are authorized now? | [governance/AUTHORIZATION_REGISTER.json](governance/AUTHORIZATION_REGISTER.json) | AUTHORIZATION-REGISTER-001 | 1.0.22 | Authorization -016 is the sole current execution authority; it permits the detached reconciliation candidate, at most two PR #3-bound executions after fresh exact-candidate audits, and one final verifier only after success |
| What evidence supports the current records? | [governance/EVIDENCE_REGISTER.json](governance/EVIDENCE_REGISTER.json) | EVIDENCE-REGISTER-001 | 1.0.31 | All CTRL-003 technical evidence is preserved; -011 is provenance-quarantined; -012/-013 are drafts, -014 unreturned, -015 terminal HOLD, and -016 portable/admission/executor-dispatch receipts are recorded; no PASS is claimed |
| What finite build program and DAG apply? | [programs/PROGRAM-A.json](programs/PROGRAM-A.json) | PROGRAM-A | 1.0.18 | Frozen WAVE-G1-001/control_epoch 1; CTRL-001 and CTRL-002 PASS; CTRL-003 authorization -016 remains the sole primary-next execution authority without a second tracker or pointer |
| What is Gate 1 and what is its current state? | [programs/GATE-001.json](programs/GATE-001.json) | GATE-001 | 1.0.24 | CTRL-003 authorization -016 initial detached reconciliation candidate is constructed; exact-candidate audit is required before any activation or hosted run |
| What is the exact predecessor task state? | [tasks/CTRL-001.json](tasks/CTRL-001.json) | CTRL-001 | 1.0.9 | PASS on exact workflow and independent-verifier evidence |
| What is the exact second predecessor task state? | [tasks/CTRL-002.json](tasks/CTRL-002.json) | CTRL-002 | 1.0.12 | Verified PASS frozen at the exact terminal source/run/verifier binding |
| What is the active task contract? | [tasks/CTRL-003.json](tasks/CTRL-003.json) | CTRL-003 | 1.0.8 | Authorization -016 provenance reconciliation preserves the index-relkind repair and all technical assertions; one detached candidate exists only for audit, and no PASS is claimed |
| What immutable artifact binds CTRL-001 PASS? | [evidence/CTRL-001-PASS.json](evidence/CTRL-001-PASS.json) | CTRL-001-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, workflow, verifier, and candidate digest bound |
| What immutable artifact binds CTRL-002 PASS? | [evidence/CTRL-002-PASS.json](evidence/CTRL-002-PASS.json) | CTRL-002-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, parent, source bundle, workflow, verifier, and terminal checkpoint bound |

## Authority boundaries

- VEROXA-OPERATIONS-MANUAL-2.0, identified by its exact SHA-256 in the source manifest, is the adopted canonical human-readable specification. VEROXA-MASTER-2.2 v1.0 is preserved as a superseded historical reference.
- This repository is the sole source authority for the new Veroxa 2.2 implementation.
- The old farazmunirgohar-vxa/Veroxa repository, its code, releases, tasks, PASS claims, deployments, runners, and automations are historical and unbound. They may be referenced as evidence but must not be imported, resumed, or treated as current authority.
- The Veroxa Complete Source Archive v1.0 and earlier planning documents are historical source evidence. They do not override the adopted Operations Manual, current records, or verified Current State.
- Authorizations through `VXA-AUTH-G1A-2026-09-03-010` are closed at their recorded terminal outcomes. Authorization -011 is provenance-unverified, quarantined, non-current, and zero-capacity; -012/-013 are non-operative comparison drafts; -014 was released but unreturned; and -015 ended in read-only terminal HOLD with zero mutations and zero execution-role capacity. Authorization `VXA-AUTH-G1A-2026-09-03-016@1.0.0` is the sole current execution authority and permits only the bounded CTRL-003 provenance recovery on the existing draft PR #3, one detached reconciliation candidate, up to two zero-cost PR-bound jobs after fresh exact-candidate audits, bounded comments, and one independent GPT-5.6-sol Ultra verifier after a successful frozen head. Merge, predecessor mutation, workflow dispatch, repository-setting or protection change, paid use, retained artifact/database, persistent coordinator activation, production, Product OS, external delivery, deletion, and destructive action remain excluded.
- Settled admission comment `5534690762` binds activation nonce `9793f5c7c7dc54223ff9d133249034e4`, canonical inner-prompt SHA-256 `376bdcea9de209b295d7ca8b5912d9eb3bf3beb867517b12a52c853ae19cfd4d`, portable release `VXA-PROMPT-RELEASE-G1A-CTRL003-2026-09-04-018`, and the synchronized method hashes before any candidate object was created.
- The founder's one-action-prompt-per-new-chat and mandatory terminal next-prompt handoff decision is recorded as a bounded handoff rule only. It creates no second controller, tracker, new next-task pointer, persistent process, or peer network.
- Read-only inspection observed default-branch protection disabled. No setting was changed, and the observation does not authorize a protection change.
- CTRL-001 and CTRL-002 are exact-head verified PASS. No record listed here claims that CTRL-003, Gate 1, merge, release, deployment, or Product capability has passed.

## Update rule

When an active record changes, create a new immutable version, preserve the prior bytes unchanged, and point backward through supersedes. Use an append-only supersession edge or current-version index for forward lookup; populate superseded_by only when it was known at that version's creation. Then update this router. A branch name, chat message, successful tool call, green check, or executor statement cannot silently replace an active record or create PASS.
