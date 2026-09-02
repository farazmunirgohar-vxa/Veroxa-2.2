# Build OS Governance Record Policy

| Control field | Value |
|---|---|
| Record ID | RECORD-POLICY-001 |
| Record type | Record identity, versioning, and supersession policy |
| Version | 1.0.1 |
| Status | CURRENT |
| Owner | Veroxa Architecture |
| Created at | 2026-09-01T03:40:27Z |
| Updated at | 2026-09-01T04:35:11Z |
| Supersedes | RECORD-POLICY-001@1.0.0 |
| Superseded by | None |

## Required control fields

Every governance record must contain:

- a stable record_id and record_type;
- an immutable semantic version;
- an explicit status from the record’s defined vocabulary;
- a human or service-role owner;
- UTC created_at and updated_at timestamps;
- supersedes and superseded_by fields, even when empty;
- source and evidence references plus limitations appropriate to its claim;
- an explicit authority and environment boundary when the record can influence actions.

## Version and correction rules

- Stable IDs do not change when a record is corrected or extended.
- A material correction creates a new immutable version. The new version points to the prior version through supersedes, and the prior bytes remain unchanged.
- A prior immutable version is never edited merely to populate superseded_by. A forward relationship is represented by the successor's supersedes field, an append-only supersession edge, or an index over immutable versions. superseded_by is populated only when known at the version's creation.
- Evidence, authorization decisions, founder decisions, failed attempts, and supersession history are append-only or immutably superseded. They are never silently overwritten.
- A file edit is not evidence of adoption, authorization, execution, verification, release, deployment, or runtime behavior.
- An executor cannot assign PASS to its own work. PASS requires independent verification of the exact candidate bytes and every task acceptance criterion.
- Unknown and conflicting states are valid. Missing evidence is never filled from old narrative.

## Admission rules

These records must not contain:

- passwords, API keys, access tokens, refresh tokens, signing material, private keys, connection strings, or secret values;
- customer, restaurant, tenant, media, rights, or production-row data;
- transient leases or tokens that belong in a runtime control store;
- mutable labels presented as exact source identity;
- old Veroxa code or copied legacy execution state.

Aliases, stable resource identifiers, aggregate counts, hashes, versions, scopes, owners, and documented evidence limitations are permitted when necessary for governance.

## Status and deletion rules

Retired and superseded records are preserved. Deletion requires separate exact authority and cannot be inferred from retirement. Any ambiguity in identity, authorization, environment, or evidence fails closed.
