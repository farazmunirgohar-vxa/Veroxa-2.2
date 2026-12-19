// SOURCE-ONLY local configuration representation. Importing this file starts nothing.
import {snapshotCapabilityProps} from './retained-package-capability-core.mjs';

// Trusted host input outside Request; this neither creates bindings nor accepts grants.
export function buildCapabilityPlatformProfile(input, at) {
  if (!Number.isSafeInteger(at) || at < 1 || !input || Object.getPrototypeOf(input) !== Object.prototype) {
    throw Error('closed_profile_input');
  }
  const descriptors = Object.getOwnPropertyDescriptors(input), keys = Reflect.ownKeys(descriptors);
  if (keys.length !== 2 || !keys.includes('ownerProps') || !keys.includes('teamProps')
      || keys.some(key => !Object.hasOwn(descriptors[key], 'value') || !descriptors[key].enumerable)) {
    throw Error('closed_profile_input');
  }
  const owner = snapshotCapabilityProps(descriptors.ownerProps.value, at);
  const team = snapshotCapabilityProps(descriptors.teamProps.value, at);
  if (owner.principal !== 'owner' || team.principal !== 'team' || owner.expiresAt !== team.expiresAt) {
    throw Error('profile_role_or_expiry');
  }
  const service = 'veroxa-synthetic-package', entrypoint = 'RetainedPackageCapability';
  return Object.freeze([
    Object.freeze({binding: 'OWNER_PACKAGE', service, entrypoint, props: owner, remote: false}),
    Object.freeze({binding: 'TEAM_PACKAGE', service, entrypoint, props: team, remote: false}),
  ]);
}
