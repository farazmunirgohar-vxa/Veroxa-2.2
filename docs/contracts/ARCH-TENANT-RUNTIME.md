# ARCH-TENANT runtime-source contract

Status: source proof only. This contract does not establish PostgreSQL execution, provider activation, deployment, publication, or G2-002 acceptance.

## Authority and permissions

Authenticated human owners have exactly `data:read`, `data:write`, `storage:read`, `storage:write`, `prompts:read`, `reports:read`, and `work:read`. Product services have exactly `data:read`. Anonymous, Build, unknown, stale, revoked, relabeled, ownerless, mixed-tenant, and cross-tenant requests fail closed. Product roles cannot widen roles, session authorization, schema access, grants, RLS, function ownership, or security mode.

Server-derived membership, context version, object ownership, ownership version, current session identity, and expiry must agree. The request may select a tenant, family, action, and object only for comparison; it never grants authority. Storage requires the trusted owner and a nonempty canonical `tenant_id/object_id/suffix` path. Empty, doubled, encoded or literal traversal, mixed-tenant, stale, relabeled, and old/new UPDATE variants deny without state change.

SQL policy authorization has exactly two role-specific `SECURITY DEFINER` entry points: the human entry is executable only by `authenticated`, and the product-service entry is executable only by `veroxa_product_runtime`. Each delegates to private owner-only logic with its role capability fixed by the entry definition. Policy roles are split. No branch may infer a caller from `current_user`, `current_role`, `session_user`, role GUCs, JWT role claims, search path, or caller-supplied role/class/capability selectors. Cross-role entry calls and direct private-function calls deny.

## API boundary

All untrusted request data is copied into immutable plain data before any await. Accessors, proxies, symbols, cycles, exotic prototypes, aliases, receipts, secrets, credentials, nested cross-tenant labels, and effect-capable values deny. Reads validate and return the same immutable plain row. Writes use only the guard's side-effect-free internal `prepareCreate` or `prepareUpdate`, validate one immutable proposal, and invoke one trusted atomic commit exactly once. Callers cannot supply a response factory, proposal builder, commit function, or effect-capable preparation stage. Invalid proposals invoke no commit and change no state.

The PostgreSQL integration uses one persistent frozen `createTenantScopeDeriver` so context and ownership floors survive across requests. One nonreentrant async adapter copies an immutable request, invokes the real ARCH-IDENTITY deriver exactly once, awaits context and ownership queries in order, and only then installs one immutable request-bound single-use prefetch slot. Trusted synchronous adapters consume each prefetched authority/context/ownership record exactly once for the matching frozen derivation. Concurrent and recursive calls deny; every success and failure clears the slot in `finally`. PostgreSQL rows include exact context/ownership schema discriminators. Canonical positive bigint strings are accepted only within `Number.isSafeInteger`; leading zeroes, signs, fractions, exponent forms, zero, negative, lossy, or hostile values deny. Database rows remain evidence and never become client authority.

## SQL and carrier integrity

The migration is forward-only and transactional, refuses occupied destinations, fixes SECURITY DEFINER search paths, and expresses both `USING` and `WITH CHECK`. Final-state policy/function/RLS/role/grant/schema privileges are authoritative. Replacement, `OR TRUE`, tautology, SECURITY INVOKER, BYPASSRLS, INHERIT, LOGIN, dynamic role selection, role/session resets, schema-USAGE revocation, grant widening, proof-oracle replacement, semicolon smuggling, owner removal, or server-prefix removal is a failure.

The disposable SQL proof must assert positive Storage SELECT and execute real `storage.objects` SELECT/INSERT/UPDATE/DELETE under both alpha and beta authenticated sessions. It covers both cross-tenant directions, old-row `USING` and new-row `WITH CHECK` UPDATE paths, owner mismatch, canonical-path failures, and complete privileged `to_jsonb` row-set equality after every denied mutation. Helper calls are not substitutes for RLS DML, and a missing or hidden allowed row fails.

The exact migration and SQL proof bytes validated are the bytes later eligible for an independently authorized runtime. A caller cannot select or replace an executable, path, digest, runtime image, host, port, socket, connection string, server binary, server image, server digest, server authority, carrier, loader, preload, inspector, or options. Credentials remain memory-only and never appear in argv, logs, result artifacts, or success markers.

## Source-only database boundary

No independently controlled PostgreSQL server identity is available in this phase. Every database target, including a coherent valid-protocol fake server that echoes a nonce and fabricates database, PID, version, count, or command-completion rows, is refused before socket creation or database start with exactly `SOURCE_ONLY_SERVER_IDENTITY_REQUIRED`. The source harness may parse synthetic PostgreSQL protocol/authentication frames, including cleartext, MD5, and SCRAM-SHA-256 cases, but it can never emit `EXECUTED_DISPOSABLE_ONLY` or any database-success marker. A later separately authorized disposable-runtime packet must bind the process/image/socket identity before executable SQL proof can exist.

Static validation, synthetic protocol parsing, and green source tests are not SQL execution proof. Runtime evidence must separately bind artifact identity, provenance, authorization, execution observation, database-derived results, and fresh independent acceptance.
