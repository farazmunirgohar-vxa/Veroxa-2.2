# Tenant-scoped truth reference

Import `createTruthAuthority` from `index.mjs` and wire an accepted ARCH-TENANT deriver plus trusted atomic evidence store. `assessClaim` returns an eligibility decision and exact supporting reference; `confirmOwnerFact` returns a pending append request; `flagSuspectedError` returns an advisory request. See `docs/contracts/ARCH-TRUTH.md` for the trust and runtime boundaries. Run `node scripts/validate-g2-003.mjs` and `node --test ci/regressions/g2-003-tests.mjs` on the isolated candidate.
