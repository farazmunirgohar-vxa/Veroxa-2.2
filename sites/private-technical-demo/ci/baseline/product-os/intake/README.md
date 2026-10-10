# Product OS intake reference

`createIntakeService` is a deterministic, dependency-injected ARCH-INTAKE source boundary.
It issues bounded tenant/principal sessions, verifies trusted storage observations, requires
current ARCH-MEDIA and ARCH-RIGHTS evidence, commits an immutable receipt, and reconciles
unknown effects before retry.

The included memory store and tests are synthetic evidence only. They do not upload media,
contact a provider, use credentials, access a database or customer, deploy, publish, make a
package Ready, or prove runtime activation. Production adapters require separate contracts,
authority, implementation, proof, and independent acceptance.

