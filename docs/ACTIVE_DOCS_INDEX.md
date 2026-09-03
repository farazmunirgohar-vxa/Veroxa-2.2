# Veroxa 2.2 Active Documents Index

| Control field | Value |
|---|---|
| Record ID | ACTIVE-DOCS-INDEX |
| Record type | Active-document router |
| Version | 1.0.30 |
| Status | CURRENT_CTRL001_CTRL002_PASS_AUTH011_CTRL003_REPAIR6_LOCAL_CLEAR_CANDIDATE_AUDIT_REQUIRED_RUN1 |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-03T15:57:02Z |
| Supersedes | ACTIVE-DOCS-INDEX@1.0.29 |
| Superseded by | None |
| Repository | farazmunirgohar-vxa/Veroxa-2.2 (github_repository_id 1353041974) |
| Default branch baseline | Veroxa at 3d1a45dc6801b4344a248e6a6f7d88692d725871 |
| Active work branch | build/gate1-ctrl-003, created at frozen CTRL-002 PASS head 20a8647a942d6a02aa2b99e506374f27da1b6d37 |
| Stacked base | build/gate1-ctrl-002 at verified CTRL-002 head 20a8647a942d6a02aa2b99e506374f27da1b6d37 |
| Stacked draft PR | #3, read back open, draft, unmerged, same-repository head on build/gate1-ctrl-003 at failed Run 6 commit ec7ae4fdd960d7939c92c1f195b04802f2b103de; next detached repair candidate requires an independent candidate-bound audit before branch update |

This file routes readers to the one active record for each governance question. It does not replace the records it points to and does not independently authorize work. Its status is branch-scoped until these exact bytes are committed and independently reviewed.

## Active records

| Question | Active record | Stable ID | Version | Status |
|---|---|---|---|---|
| What repository-wide operating policy applies? | [../AGENTS.md](../AGENTS.md) | REPO-POLICY-001 | 1.0.15 | Current controlled CTRL-003 authorization -011 recovery candidate on this branch |
| What governs Veroxa 2.2? | [governance/MASTER_ADOPTION.md](governance/MASTER_ADOPTION.md) | MASTER-ADOPTION-001 | 2.0.0 | Operations Manual v2.0 adopted; recorded |
| Which source artifacts and repositories are authoritative? | [governance/SOURCE_MANIFEST.json](governance/SOURCE_MANIFEST.json) | SOURCE-MANIFEST-001 | 2.0.0 | Current |
| How are governance records versioned and superseded? | [governance/RECORD_POLICY.md](governance/RECORD_POLICY.md) | RECORD-POLICY-001 | 1.0.1 | Current |
| What did Gate 0/current-control refresh actually observe? | [current-state/CS-20260901-001.json](current-state/CS-20260901-001.json) | CS-20260901-001 | 1.0.25 | CTRL-001 and CTRL-002 verified PASS; CTRL-003 Run 6 failed at catalog fingerprinting on the index relkind ACL fallback; authorization -011 repair 6 is locally clear but candidate audit remains required |
| What founder decisions currently apply? | [governance/FOUNDER_DECISIONS.json](governance/FOUNDER_DECISIONS.json) | DECISION-REGISTER-001 | 1.0.1 | Current |
| What actions are authorized now? | [governance/AUTHORIZATION_REGISTER.json](governance/AUTHORIZATION_REGISTER.json) | AUTHORIZATION-REGISTER-001 | 1.0.21 | Authorization -010 is closed at 6 of 6 executions; authorization -011 permits up to three new PR #3-bound executions, each preceded by a fresh exact-candidate audit, and one final verifier only after success |
| What evidence supports the current records? | [governance/EVIDENCE_REGISTER.json](governance/EVIDENCE_REGISTER.json) | EVIDENCE-REGISTER-001 | 1.0.30 | CTRL-003 Runs 1-6 and zero-artifact failures are preserved; Run 6 binds the exact ACL-array failure and index relkind diagnosis; no PASS is claimed |
| What finite build program and DAG apply? | [programs/PROGRAM-A.json](programs/PROGRAM-A.json) | PROGRAM-A | 1.0.17 | Frozen WAVE-G1-001/control_epoch 1; CTRL-001 and CTRL-002 PASS; CTRL-003 authorization -011 repair 6 remains primary-next |
| What is Gate 1 and what is its current state? | [programs/GATE-001.json](programs/GATE-001.json) | GATE-001 | 1.0.23 | CTRL-003 Run 6 failed on the ACL-inapplicable index route; repair 6 is locally clear and exact-candidate audit is still required before Run 1 under authorization -011 |
| What is the exact predecessor task state? | [tasks/CTRL-001.json](tasks/CTRL-001.json) | CTRL-001 | 1.0.9 | PASS on exact workflow and independent-verifier evidence |
| What is the exact second predecessor task state? | [tasks/CTRL-002.json](tasks/CTRL-002.json) | CTRL-002 | 1.0.12 | Verified PASS frozen at the exact terminal source/run/verifier binding |
| What is the active task contract? | [tasks/CTRL-003.json](tasks/CTRL-003.json) | CTRL-003 | 1.0.7 | Run 6 failed with `ACL arrays must be one-dimensional`; index relkind `i`, not a view, reached the invalid fallback; repair 6 is locally clear, exact-candidate audit remains required, and no PASS is claimed |
| What immutable artifact binds CTRL-001 PASS? | [evidence/CTRL-001-PASS.json](evidence/CTRL-001-PASS.json) | CTRL-001-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, workflow, verifier, and candidate digest bound |
| What immutable artifact binds CTRL-002 PASS? | [evidence/CTRL-002-PASS.json](evidence/CTRL-002-PASS.json) | CTRL-002-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, parent, source bundle, workflow, verifier, and terminal checkpoint bound |

## Authority boundaries

- VEROXA-OPERATIONS-MANUAL-2.0, identified by its exact SHA-256 in the source manifest, is the adopted canonical human-readable specification. VEROXA-MASTER-2.2 v1.0 is preserved as a superseded historical reference.
- This repository is the sole source authority for the new Veroxa 2.2 implementation.
- The old farazmunirgohar-vxa/Veroxa repository, its code, releases, tasks, PASS claims, deployments, runners, and automations are historical and unbound. They may be referenced as evidence but must not be imported, resumed, or treated as current authority.
- The Veroxa Complete Source Archive v1.0 and earlier planning documents are historical source evidence. They do not override the adopted Operations Manual, current records, or verified Current State.
- Authorizations through `VXA-AUTH-G1A-2026-09-03-010` are closed at their recorded terminal outcomes. Authorization `VXA-AUTH-G1A-2026-09-03-011@1.0.0` permits only the bounded CTRL-003 recovery on the existing branch and draft PR #3, mutable-manifest source, up to three zero-cost PR-bound jobs after fresh exact-candidate audits, bounded comments, and one independent GPT-5.6-sol Ultra verifier after a successful frozen head. Merge, predecessor mutation, workflow dispatch, repository-setting or protection change, paid use, retained artifact/database, persistent coordinator activation, production, Product OS, external delivery, deletion, and destructive action remain excluded.
- Read-only inspection observed default-branch protection disabled. No setting was changed, and the observation does not authorize a protection change.
- CTRL-001 and CTRL-002 are exact-head verified PASS. No record listed here claims that CTRL-003, Gate 1, merge, release, deployment, or Product capability has passed.

## Update rule

When an active record changes, create a new immutable version, preserve the prior bytes unchanged, and point backward through supersedes. Use an append-only supersession edge or current-version index for forward lookup; populate superseded_by only when it was known at that version's creation. Then update this router. A branch name, chat message, successful tool call, green check, or executor statement cannot silently replace an active record or create PASS.
