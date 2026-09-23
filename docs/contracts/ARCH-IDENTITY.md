# ARCH-IDENTITY — canonical Product identity

Status: source candidate; independent acceptance pending.

## Contract

`ARCH-IDENTITY` is dependency-free and restaurant-generic. It defines six non-interchangeable records: human identity, membership, role evidence, Product service identity, authenticated session evidence, and derived authority. A caller string, role label, scope label, or capability list is never authority evidence.

All record kinds and schema versions are closed. Records reject absent, blank, malformed, unknown, inactive, revoked, expired, future-issued, wrong-audience, stale, or digest-inconsistent evidence. Unknown fields fail closed. The trusted verifier is fixed when an authority deriver is constructed and must authenticate the same canonical evidence digest that the session binds.

Human and Product service principals use different schemas and authentication classes. Product authority contains only closed Product read capabilities. It has no Build control mutation capability. Build principals are not Product principals. A minimized typed bridge-evidence record is reserved for a future separately authorized seam and is not consumed during authority derivation.

The MVP feature flags are fixed to one owner membership and one future location. Multi-membership and multi-location are structurally present but false and cannot be enabled by evidence or caller input. This layer assigns no organization, restaurant, or location identifier.

Session evidence binds issuer, subject, audience, issue and expiry times, session identifier/version, authentication class, revocation state, role-evidence version, nonce, and immutable evidence digest. Exact replay is idempotent. Reusing its replay identity with changed evidence is denied. Revocation and raised session/role version floors deny subsequent derivation while preserving the original frozen authority value as history.

Errors expose only stable bounded codes. Authority projections contain hashed principal, session, and replay references; closed enums; fixed flags; versions; capabilities; and the evidence digest. Input schemas reject sensitive or unbounded fields. The runtime modules expose no filesystem, network, process, deployment, publication, migration, or credential path.

## Source boundary

The implementation uses only the Node.js cryptographic hash primitive. Authentication proof is delegated to the constructor-injected trusted verifier so this layer does not hold signing material or connect to an external system. Tests use synthetic identifiers and a deterministic verifier.

