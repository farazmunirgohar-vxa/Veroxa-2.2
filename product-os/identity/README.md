# Product identity reference implementation

This directory implements the dependency-free `ARCH-IDENTITY` seam. It keeps human identity, membership, role evidence, Product service identity, session evidence, and derived authority as separate typed records.

The module does not assign organization or location scope. A later architecture layer may bind that scope only after independently validating the minimized identity evidence. The current activation flags permit one owner membership and one future location, while multi-membership and multi-location remain disabled.

`createAuthorityDeriver` receives a trusted authentication verifier, exact issuer and audience, and a clock when it is constructed. Callers cannot supply those controls per derivation. Evidence is strict, versioned, privacy-bounded, digest-bound, and rejected on unknown fields. An exact replay returns the same frozen result; a changed replay, revocation, expired evidence, a future issue time, or a stale session/role version is denied with a bounded code.

The returned capabilities are closed Product read capabilities. They contain no Build control mutation authority. A separate minimized bridge-evidence schema exists for a future explicitly authorized connection, but this task does not consume it.

Run the synthetic regression and exact source validator:

```sh
node --test ci/regressions/g2-001-tests.mjs
node scripts/validate-g2-001.mjs
```

