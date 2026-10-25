// SYNTHETIC NATIVE-I/O PROOF ONLY. Fake platform base; never actual Workerd authentication.
// Inert on import and deliberately absent from ordinary checks and deployment configuration.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {runNativePackageProof} from './retained-owner-team-package-native-http.mjs';
import {CAPABILITY_SCHEMA, createCapabilityEntrypoint} from './retained-package-capability-core.mjs';

export async function runNativeCapabilityProof() {
  const capability = {factoryCalls: 0, classFetches: 0, roles: {owner: 0, team: 0, unknown: 0},
    bindingReads: 0, unknownBindingReads: 0, teamGrantSnapshots: 0};
  class FakeBase {constructor(ctx, env) {this.ctx = ctx; this.env = env;}}
  const native = await runNativePackageProof({createEntryFactory(config) {
    assert.equal(++capability.factoryCalls, 1);
    assert.equal(typeof config.now, 'function');
    const Capability = createCapabilityEntrypoint(FakeBase, config.now);
    return Object.freeze({async fetch(request, trustedContext) {
      assert.ok(Object.isFrozen(trustedContext));
      assert.deepEqual(Reflect.ownKeys(trustedContext), ['principal']);
      // This context is the existing driver's immutable host plan, never an HTTP field.
      const principal = config.resolvePrincipal(trustedContext);
      assert.ok(['owner', 'team', 'unknown'].includes(principal));
      assert.ok(++capability.classFetches <= 12); capability.roles[principal]++;
      const props = {schema_version: CAPABILITY_SCHEMA, principal, expiresAt: config.expiresAt,
        teamAssignment: null, teamObject: null};
      if (principal === 'team') {
        // Independent host serialization preserves values without shared aliases between grants.
        // The fixture assignment and object intentionally share their canonical binding object.
        props.teamAssignment = JSON.parse(JSON.stringify(config.resolveTeamAssignment(trustedContext)));
        props.teamObject = JSON.parse(JSON.stringify(config.resolveTeamObject(trustedContext)));
        capability.teamGrantSnapshots++;
      }
      const env = new Proxy({}, {get(_target, key) {
        assert.ok(['PACKAGE_TEST_DB', 'PACKAGE_TEST_BUCKET'].includes(key));
        assert.ok(++capability.bindingReads <= 24);
        if (principal === 'unknown') capability.unknownBindingReads++;
        return key === 'PACKAGE_TEST_DB' ? config.database : config.bucket;
      }});
      const response = await new Capability({props}, env).fetch(request);
      if (principal === 'unknown') {
        assert.equal(response.status, 403); assert.equal(capability.unknownBindingReads, 0);
      }
      return response;
    }});
  }});
  let capabilityFailure = null;
  try {
    assert.equal(capability.factoryCalls, 1); assert.equal(capability.classFetches, 12);
    assert.deepEqual(capability.roles, {owner: 8, team: 3, unknown: 1});
    assert.equal(capability.bindingReads, 22); assert.equal(capability.unknownBindingReads, 0);
    assert.equal(capability.teamGrantSnapshots, 3);
    assert.deepEqual(native.cases.filter(item => item.name.startsWith('team_')).map(item => item.status), [200, 200, 200]);
  } catch (error) {capabilityFailure = {name: error.name, message: error.message};}
  return {...native, kind: 'veroxa.capability-native-http-proof/v1',
    accepted: native.accepted && capabilityFailure === null, platformBase: 'FAKE', capability, capabilityFailure,
    limitations: [...native.limitations, 'Same class method with trusted host props and actual SQLite/HTTP; platform base is FakeBase.',
      'No real WorkerEntrypoint, service bindings, platform authentication or Workerd compatibility qualification.']};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runNativeCapabilityProof(); console.log(JSON.stringify(result)); process.exitCode = result.accepted ? 0 : 1;
}
