// INERT, UNREGISTERED synthetic named entrypoint. No service binding is created here.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {createCapabilityEntrypoint, denyCapabilityRequest} from './retained-package-capability-core.mjs';
export const RetainedPackageCapability = createCapabilityEntrypoint(WorkerEntrypoint);
export default Object.freeze({fetch: denyCapabilityRequest});
