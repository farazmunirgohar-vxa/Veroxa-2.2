# Veroxa 2.2 Active Documents Index

| Control field | Value |
|---|---|
| Record ID | ACTIVE-DOCS-INDEX |
| Record type | Active-document router |
| Version | 1.0.9 |
| Status | CURRENT_ON_BUILD_BRANCH |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-02T01:40:10Z |
| Supersedes | ACTIVE-DOCS-INDEX@1.0.8 |
| Superseded by | None |
| Repository | farazmunirgohar-vxa/Veroxa-2.2 (github_repository_id 1353041974) |
| Default branch baseline | Veroxa at 3d1a45dc6801b4344a248e6a6f7d88692d725871 |
| Active work branch | build/gate1-ctrl-001 |

This file routes readers to the one active record for each governance question. It does not replace the records it points to and does not independently authorize work. Its status is branch-scoped until these exact bytes are committed and independently reviewed.

## Active records

| Question | Active record | Stable ID | Version | Status |
|---|---|---|---|---|
| What repository-wide operating policy applies? | [../AGENTS.md](../AGENTS.md) | REPO-POLICY-001 | 1.0.3 | Current controlled candidate on this branch |
| What governs Veroxa 2.2? | [governance/MASTER_ADOPTION.md](governance/MASTER_ADOPTION.md) | MASTER-ADOPTION-001 | 2.0.0 | Operations Manual v2.0 adopted; recorded |
| Which source artifacts and repositories are authoritative? | [governance/SOURCE_MANIFEST.json](governance/SOURCE_MANIFEST.json) | SOURCE-MANIFEST-001 | 2.0.0 | Current |
| How are governance records versioned and superseded? | [governance/RECORD_POLICY.md](governance/RECORD_POLICY.md) | RECORD-POLICY-001 | 1.0.1 | Current |
| What did Gate 0/current-control refresh actually observe? | [current-state/CS-20260901-001.json](current-state/CS-20260901-001.json) | CS-20260901-001 | 1.0.4 | Prior green run, verifier denial, and correction authority recorded; no PASS claim |
| What founder decisions currently apply? | [governance/FOUNDER_DECISIONS.json](governance/FOUNDER_DECISIONS.json) | DECISION-REGISTER-001 | 1.0.1 | Current |
| What actions are authorized now? | [governance/AUTHORIZATION_REGISTER.json](governance/AUTHORIZATION_REGISTER.json) | AUTHORIZATION-REGISTER-001 | 1.0.3 | One additional bounded CTRL-001 canonical correction strategy active |
| What evidence supports the current records? | [governance/EVIDENCE_REGISTER.json](governance/EVIDENCE_REGISTER.json) | EVIDENCE-REGISTER-001 | 1.0.9 | Run 3 success, verifier denial, new authority, and corrected source captured; no task PASS |
| What is Gate 1 and what is its current state? | [programs/GATE-001.json](programs/GATE-001.json) | GATE-001 | 1.0.3 | Active, bounded CTRL-001 canonical correction authorized, unverified |
| What is the exact first task? | [tasks/CTRL-001.json](tasks/CTRL-001.json) | CTRL-001 | 1.0.7 | Implementing canonical correction, not verified |

## Authority boundaries

- VEROXA-OPERATIONS-MANUAL-2.0, identified by its exact SHA-256 in the source manifest, is the adopted canonical human-readable specification. VEROXA-MASTER-2.2 v1.0 is preserved as a superseded historical reference.
- This repository is the sole source authority for the new Veroxa 2.2 implementation.
- The old farazmunirgohar-vxa/Veroxa repository, its code, releases, tasks, PASS claims, deployments, runners, and automations are historical and unbound. They may be referenced as evidence but must not be imported, resumed, or treated as current authority.
- The Veroxa Complete Source Archive v1.0 and earlier planning documents are historical source evidence. They do not override the adopted Operations Manual, current records, or verified Current State.
- The current authorization remains narrower than the Operations Manual’s proposed Levels A-C charter: it permits exactly one additional CTRL-001 events/outbox plus disposable PostgreSQL 17 backup/restore correction strategy and exactly one draft-PR workflow with `contents: read`, a 12-minute limit, and zero paid spend. It does not authorize merge, repository settings, persistent database mutation, deployment, provider or delivery action, Product OS work, retained artifacts/databases, or any Level E consequence.
- No record listed here claims that Gate 0, Gate 1, or CTRL-001 has passed.

## Update rule

When an active record changes, create a new immutable version, preserve the prior bytes unchanged, and point backward through supersedes. Use an append-only supersession edge or current-version index for forward lookup; populate superseded_by only when it was known at that version's creation. Then update this router. A branch name, chat message, successful tool call, green check, or executor statement cannot silently replace an active record or create PASS.
