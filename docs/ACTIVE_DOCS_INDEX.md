# Veroxa 2.2 Active Documents Index

| Control field | Value |
|---|---|
| Record ID | ACTIVE-DOCS-INDEX |
| Record type | Active-document router |
| Version | 1.0.16 |
| Status | CURRENT_ON_BUILD_BRANCH |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-02T23:31:20Z |
| Supersedes | ACTIVE-DOCS-INDEX@1.0.15 |
| Superseded by | None |
| Repository | farazmunirgohar-vxa/Veroxa-2.2 (github_repository_id 1353041974) |
| Default branch baseline | Veroxa at 3d1a45dc6801b4344a248e6a6f7d88692d725871 |
| Active work branch | build/gate1-ctrl-002 |
| Stacked base | build/gate1-ctrl-001 at verified CTRL-001 head 4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f |
| Stacked draft PR | #2, open, draft, unmerged; read back before workflow activation |

This file routes readers to the one active record for each governance question. It does not replace the records it points to and does not independently authorize work. Its status is branch-scoped until these exact bytes are committed and independently reviewed.

## Active records

| Question | Active record | Stable ID | Version | Status |
|---|---|---|---|---|
| What repository-wide operating policy applies? | [../AGENTS.md](../AGENTS.md) | REPO-POLICY-001 | 1.0.7 | Current controlled candidate on this branch |
| What governs Veroxa 2.2? | [governance/MASTER_ADOPTION.md](governance/MASTER_ADOPTION.md) | MASTER-ADOPTION-001 | 2.0.0 | Operations Manual v2.0 adopted; recorded |
| Which source artifacts and repositories are authoritative? | [governance/SOURCE_MANIFEST.json](governance/SOURCE_MANIFEST.json) | SOURCE-MANIFEST-001 | 2.0.0 | Current |
| How are governance records versioned and superseded? | [governance/RECORD_POLICY.md](governance/RECORD_POLICY.md) | RECORD-POLICY-001 | 1.0.1 | Current |
| What did Gate 0/current-control refresh actually observe? | [current-state/CS-20260901-001.json](current-state/CS-20260901-001.json) | CS-20260901-001 | 1.0.11 | CTRL-001 PASS; CTRL-002 run 4 success, replacement-verifier DENY, and dependency-integrity correction pending |
| What founder decisions currently apply? | [governance/FOUNDER_DECISIONS.json](governance/FOUNDER_DECISIONS.json) | DECISION-REGISTER-001 | 1.0.1 | Current |
| What actions are authorized now? | [governance/AUTHORIZATION_REGISTER.json](governance/AUTHORIZATION_REGISTER.json) | AUTHORIZATION-REGISTER-001 | 1.0.7 | Authorizations -005 and -006 closed at blockers; -007 permits one dependency-integrity correction, at most two bound runs, and one final verifier |
| What evidence supports the current records? | [governance/EVIDENCE_REGISTER.json](governance/EVIDENCE_REGISTER.json) | EVIDENCE-REGISTER-001 | 1.0.16 | CTRL-002 run 4, replacement-verifier DENY, blocker, authorization -007, and corrected source evidence captured |
| What finite build program and DAG apply? | [programs/PROGRAM-A.json](programs/PROGRAM-A.json) | PROGRAM-A | 1.0.3 | Finite Gate 1 wave; complete task-head integrity and evidence-bound PASS correction; CTRL-002 primary next |
| What is Gate 1 and what is its current state? | [programs/GATE-001.json](programs/GATE-001.json) | GATE-001 | 1.0.9 | CTRL-001 PASS; CTRL-002 run 4 succeeded, replacement verifier denied, dependency-integrity correction pending |
| What is the exact predecessor task state? | [tasks/CTRL-001.json](tasks/CTRL-001.json) | CTRL-001 | 1.0.9 | PASS on exact workflow and independent-verifier evidence |
| What is the active task contract? | [tasks/CTRL-002.json](tasks/CTRL-002.json) | CTRL-002 | 1.0.5 | Run 4 succeeded but replacement verifier denied; dependency-integrity and evidence-bound-PASS correction pending candidate run |
| What immutable artifact binds CTRL-001 PASS? | [evidence/CTRL-001-PASS.json](evidence/CTRL-001-PASS.json) | CTRL-001-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, workflow, verifier, and candidate digest bound |

## Authority boundaries

- VEROXA-OPERATIONS-MANUAL-2.0, identified by its exact SHA-256 in the source manifest, is the adopted canonical human-readable specification. VEROXA-MASTER-2.2 v1.0 is preserved as a superseded historical reference.
- This repository is the sole source authority for the new Veroxa 2.2 implementation.
- The old farazmunirgohar-vxa/Veroxa repository, its code, releases, tasks, PASS claims, deployments, runners, and automations are historical and unbound. They may be referenced as evidence but must not be imported, resumed, or treated as current authority.
- The Veroxa Complete Source Archive v1.0 and earlier planning documents are historical source evidence. They do not override the adopted Operations Manual, current records, or verified Current State.
- Authorizations `VXA-AUTH-G1A-2026-09-02-004` through `-006` closed at their recorded CTRL-002 DENY or verifier-continuity blockers. Current authorization `VXA-AUTH-G1A-2026-09-02-007` permits one dependency-integrity and evidence-bound-PASS correction, at most two automatic executions of the unchanged PR #2-bound PostgreSQL 17 workflow with `contents: read` and a 12-minute limit, and exactly one final GPT-5.6-sol Ultra verifier, preferring the verifier that issued comment `5505664649`. It permits no further material strategy, multiple final verifiers, merge, workflow/default-branch/repository-setting change, persistent database mutation, deployment, provider or delivery action, Product OS work, retained artifact/database, spending, or Level E consequence.
- CTRL-001 is exact-head PASS. No record listed here claims that CTRL-002, Gate 1, merge, release, deployment, or Product capability has passed.

## Update rule

When an active record changes, create a new immutable version, preserve the prior bytes unchanged, and point backward through supersedes. Use an append-only supersession edge or current-version index for forward lookup; populate superseded_by only when it was known at that version's creation. Then update this router. A branch name, chat message, successful tool call, green check, or executor statement cannot silently replace an active record or create PASS.
