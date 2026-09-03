# Veroxa 2.2 Active Documents Index

| Control field | Value |
|---|---|
| Record ID | ACTIVE-DOCS-INDEX |
| Record type | Active-document router |
| Version | 1.0.28 |
| Status | CURRENT_CTRL001_CTRL002_PASS_AUTH010_CTRL003_REPAIR4_LOCAL_AUDIT_CLEAR_RUN5_CANDIDATE |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-03T08:43:00Z |
| Supersedes | ACTIVE-DOCS-INDEX@1.0.27 |
| Superseded by | None |
| Repository | farazmunirgohar-vxa/Veroxa-2.2 (github_repository_id 1353041974) |
| Default branch baseline | Veroxa at 3d1a45dc6801b4344a248e6a6f7d88692d725871 |
| Active work branch | build/gate1-ctrl-003, created at frozen CTRL-002 PASS head 20a8647a942d6a02aa2b99e506374f27da1b6d37 |
| Stacked base | build/gate1-ctrl-002 at verified CTRL-002 head 20a8647a942d6a02aa2b99e506374f27da1b6d37 |
| Stacked draft PR | #3, read back open, draft, unmerged, same-repository head on build/gate1-ctrl-003 at substantive commit d80294100278f047e4b2674d8d778bb95c7635e1 before paired activation |

This file routes readers to the one active record for each governance question. It does not replace the records it points to and does not independently authorize work. Its status is branch-scoped until these exact bytes are committed and independently reviewed.

## Active records

| Question | Active record | Stable ID | Version | Status |
|---|---|---|---|---|
| What repository-wide operating policy applies? | [../AGENTS.md](../AGENTS.md) | REPO-POLICY-001 | 1.0.14 | Current controlled CTRL-003 candidate on this branch |
| What governs Veroxa 2.2? | [governance/MASTER_ADOPTION.md](governance/MASTER_ADOPTION.md) | MASTER-ADOPTION-001 | 2.0.0 | Operations Manual v2.0 adopted; recorded |
| Which source artifacts and repositories are authoritative? | [governance/SOURCE_MANIFEST.json](governance/SOURCE_MANIFEST.json) | SOURCE-MANIFEST-001 | 2.0.0 | Current |
| How are governance records versioned and superseded? | [governance/RECORD_POLICY.md](governance/RECORD_POLICY.md) | RECORD-POLICY-001 | 1.0.1 | Current |
| What did Gate 0/current-control refresh actually observe? | [current-state/CS-20260901-001.json](current-state/CS-20260901-001.json) | CS-20260901-001 | 1.0.23 | CTRL-001 and CTRL-002 verified PASS; CTRL-003 run 4 reached concurrency races and repair 4 cleared the complete local audit required for Run 5 |
| What founder decisions currently apply? | [governance/FOUNDER_DECISIONS.json](governance/FOUNDER_DECISIONS.json) | DECISION-REGISTER-001 | 1.0.1 | Current |
| What actions are authorized now? | [governance/AUTHORIZATION_REGISTER.json](governance/AUTHORIZATION_REGISTER.json) | AUTHORIZATION-REGISTER-001 | 1.0.19 | Authorization -010 remains active on PR #3 after four measurable-progress failures; 4 of 6 executions are used and run 5 requires a clear complete local audit |
| What evidence supports the current records? | [governance/EVIDENCE_REGISTER.json](governance/EVIDENCE_REGISTER.json) | EVIDENCE-REGISTER-001 | 1.0.28 | CTRL-003 runs 1-4, zero artifacts, distinct fingerprints, measurable progress, and ordinary repairs are preserved without PASS |
| What finite build program and DAG apply? | [programs/PROGRAM-A.json](programs/PROGRAM-A.json) | PROGRAM-A | 1.0.15 | Frozen WAVE-G1-001/control_epoch 1; CTRL-001 and CTRL-002 PASS; CTRL-003 ordinary repair 4 remains primary-next |
| What is Gate 1 and what is its current state? | [programs/GATE-001.json](programs/GATE-001.json) | GATE-001 | 1.0.21 | CTRL-003 run 4 failed on the task-lease history index; ordinary repair 4 awaits the complete audited-run precondition |
| What is the exact predecessor task state? | [tasks/CTRL-001.json](tasks/CTRL-001.json) | CTRL-001 | 1.0.9 | PASS on exact workflow and independent-verifier evidence |
| What is the exact second predecessor task state? | [tasks/CTRL-002.json](tasks/CTRL-002.json) | CTRL-002 | 1.0.12 | Verified PASS frozen at the exact terminal source/run/verifier binding |
| What is the active task contract? | [tasks/CTRL-003.json](tasks/CTRL-003.json) | CTRL-003 | 1.0.5 | Run 4 failed on conflicting task-lease history uniqueness; repair 4 preserves same-attempt takeover, adds exact regressions, and is audit-clear for Run 5; no PASS claimed |
| What immutable artifact binds CTRL-001 PASS? | [evidence/CTRL-001-PASS.json](evidence/CTRL-001-PASS.json) | CTRL-001-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, workflow, verifier, and candidate digest bound |
| What immutable artifact binds CTRL-002 PASS? | [evidence/CTRL-002-PASS.json](evidence/CTRL-002-PASS.json) | CTRL-002-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, parent, source bundle, workflow, verifier, and terminal checkpoint bound |

## Authority boundaries

- VEROXA-OPERATIONS-MANUAL-2.0, identified by its exact SHA-256 in the source manifest, is the adopted canonical human-readable specification. VEROXA-MASTER-2.2 v1.0 is preserved as a superseded historical reference.
- This repository is the sole source authority for the new Veroxa 2.2 implementation.
- The old farazmunirgohar-vxa/Veroxa repository, its code, releases, tasks, PASS claims, deployments, runners, and automations are historical and unbound. They may be referenced as evidence but must not be imported, resumed, or treated as current authority.
- The Veroxa Complete Source Archive v1.0 and earlier planning documents are historical source evidence. They do not override the adopted Operations Manual, current records, or verified Current State.
- Authorizations through `VXA-AUTH-G1A-2026-09-03-009` are closed at their recorded terminal outcomes. Authorization `VXA-AUTH-G1A-2026-09-03-010@1.0.0` permits only the bounded CTRL-003 branch, draft PR, mutable-manifest source, six-or-fewer zero-cost PR-bound jobs, bounded comments, and one independent GPT-5.6-sol Ultra verifier after a successful frozen head. Merge, predecessor mutation, workflow dispatch, repository-setting change, paid use, retained artifact/database, persistent coordinator activation, production, Product OS, external delivery, deletion, and destructive action remain excluded.
- CTRL-001 and CTRL-002 are exact-head verified PASS. No record listed here claims that CTRL-003, Gate 1, merge, release, deployment, or Product capability has passed.

## Update rule

When an active record changes, create a new immutable version, preserve the prior bytes unchanged, and point backward through supersedes. Use an append-only supersession edge or current-version index for forward lookup; populate superseded_by only when it was known at that version's creation. Then update this router. A branch name, chat message, successful tool call, green check, or executor statement cannot silently replace an active record or create PASS.
