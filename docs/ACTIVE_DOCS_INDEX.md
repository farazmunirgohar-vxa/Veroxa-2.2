# Veroxa 2.2 Active Documents Index

| Control field | Value |
|---|---|
| Record ID | ACTIVE-DOCS-INDEX |
| Record type | Active-document router |
| Version | 1.0.22 |
| Status | CURRENT_AUTH009_EXECUTION2_PENDING_TRIGGER_FIXTURE_REPAIR_PENDING_EXECUTION3 |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-03T04:55:00Z |
| Supersedes | ACTIVE-DOCS-INDEX@1.0.21 |
| Superseded by | None |
| Repository | farazmunirgohar-vxa/Veroxa-2.2 (github_repository_id 1353041974) |
| Default branch baseline | Veroxa at 3d1a45dc6801b4344a248e6a6f7d88692d725871 |
| Active work branch | build/gate1-ctrl-002 |
| Stacked base | build/gate1-ctrl-001 at verified CTRL-001 head 4cedeace7ce9cf7e6bd92bab35c9ba30da0e558f |
| Stacked draft PR | #2, open, draft, unmerged; authorization -009 execution-2 exact failed head d14c55b5709827d812ca8c05f6ff41d7fdf1c455 |

This file routes readers to the one active record for each governance question. It does not replace the records it points to and does not independently authorize work. Its status is branch-scoped until these exact bytes are committed and independently reviewed.

## Active records

| Question | Active record | Stable ID | Version | Status |
|---|---|---|---|---|
| What repository-wide operating policy applies? | [../AGENTS.md](../AGENTS.md) | REPO-POLICY-001 | 1.0.13 | Current controlled candidate on this branch |
| What governs Veroxa 2.2? | [governance/MASTER_ADOPTION.md](governance/MASTER_ADOPTION.md) | MASTER-ADOPTION-001 | 2.0.0 | Operations Manual v2.0 adopted; recorded |
| Which source artifacts and repositories are authoritative? | [governance/SOURCE_MANIFEST.json](governance/SOURCE_MANIFEST.json) | SOURCE-MANIFEST-001 | 2.0.0 | Current |
| How are governance records versioned and superseded? | [governance/RECORD_POLICY.md](governance/RECORD_POLICY.md) | RECORD-POLICY-001 | 1.0.1 | Current |
| What did Gate 0/current-control refresh actually observe? | [current-state/CS-20260901-001.json](current-state/CS-20260901-001.json) | CS-20260901-001 | 1.0.17 | CTRL-001 PASS; authorization -009 execution 2 removed the invalid-enum fingerprint, then failed on pending trigger events before the malformed-PASS fixture; repair pending execution 3 |
| What founder decisions currently apply? | [governance/FOUNDER_DECISIONS.json](governance/FOUNDER_DECISIONS.json) | DECISION-REGISTER-001 | 1.0.1 | Current |
| What actions are authorized now? | [governance/AUTHORIZATION_REGISTER.json](governance/AUTHORIZATION_REGISTER.json) | AUTHORIZATION-REGISTER-001 | 1.0.13 | Authorization -009: execution 2 made measurable progress; 2 of at most 6 additional runs used, 4 remain |
| What evidence supports the current records? | [governance/EVIDENCE_REGISTER.json](governance/EVIDENCE_REGISTER.json) | EVIDENCE-REGISTER-001 | 1.0.22 | Exact execution-2 pending-trigger failure and consolidated drain-and-restore repair are bound |
| What finite build program and DAG apply? | [programs/PROGRAM-A.json](programs/PROGRAM-A.json) | PROGRAM-A | 1.0.9 | Finite Gate 1 wave; authorization -009 execution-2 pending-trigger fixture repair pending execution 3 |
| What is Gate 1 and what is its current state? | [programs/GATE-001.json](programs/GATE-001.json) | GATE-001 | 1.0.15 | CTRL-001 PASS; CTRL-002 authorization -009 execution-2 pending-trigger fixture repair pending execution 3 |
| What is the exact predecessor task state? | [tasks/CTRL-001.json](tasks/CTRL-001.json) | CTRL-001 | 1.0.9 | PASS on exact workflow and independent-verifier evidence |
| What is the active task contract? | [tasks/CTRL-002.json](tasks/CTRL-002.json) | CTRL-002 | 1.0.11 | Pending-trigger malformed-PASS fixture repair pending execution 3 and, on workflow success, one verifier |
| What immutable artifact binds CTRL-001 PASS? | [evidence/CTRL-001-PASS.json](evidence/CTRL-001-PASS.json) | CTRL-001-PASS-EVIDENCE | 1.0.0 | Exact commit, tree, workflow, verifier, and candidate digest bound |

## Authority boundaries

- VEROXA-OPERATIONS-MANUAL-2.0, identified by its exact SHA-256 in the source manifest, is the adopted canonical human-readable specification. VEROXA-MASTER-2.2 v1.0 is preserved as a superseded historical reference.
- This repository is the sole source authority for the new Veroxa 2.2 implementation.
- The old farazmunirgohar-vxa/Veroxa repository, its code, releases, tasks, PASS claims, deployments, runners, and automations are historical and unbound. They may be referenced as evidence but must not be imported, resumed, or treated as current authority.
- The Veroxa Complete Source Archive v1.0 and earlier planning documents are historical source evidence. They do not override the adopted Operations Manual, current records, or verified Current State.
- Authorizations `VXA-AUTH-G1A-2026-09-02-004` through `-008` closed at their recorded CTRL-002 blockers. Current authorization `VXA-AUTH-G1A-2026-09-03-009@1.0.0` permits bounded recovery of the existing guardian-owned atomic-PASS design and at most six additional automatic executions of the unchanged PR #2-bound PostgreSQL 17 workflow under failure-fingerprint and measurable-progress controls. Execution 2 on exact head `d14c55b5709827d812ca8c05f6ff41d7fdf1c455` removed the invalid-enum fingerprint and failed later when valid earlier deferred constraint-trigger events blocked the legacy malformed-PASS fixture DDL; its complete log was read once, measurable progress is true, two runs are used, and four remain. The consolidated repair drains valid deferred events, restores deferred mode, and only then enters the rollback-isolated malformed-PASS fixture, with exact static ordering and no migration, ACL, workflow, runner, ownership, architecture, or protected-invariant change. After a successful frozen exact-head workflow, exactly one GPT-5.6-sol Ultra verifier is permitted, preferring the verifier behind comment `5518235862` and otherwise exactly one replacement. Merge, workflow/default-branch/repository-setting change, paid use, retained artifact/database, production, Product OS, external delivery, deletion, and destructive action remain excluded.
- CTRL-001 is exact-head PASS. No record listed here claims that CTRL-002, Gate 1, merge, release, deployment, or Product capability has passed.

## Update rule

When an active record changes, create a new immutable version, preserve the prior bytes unchanged, and point backward through supersedes. Use an append-only supersession edge or current-version index for forward lookup; populate superseded_by only when it was known at that version's creation. Then update this router. A branch name, chat message, successful tool call, green check, or executor statement cannot silently replace an active record or create PASS.
