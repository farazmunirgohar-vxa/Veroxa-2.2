// TEST ONLY: never imported by app/, build/, or the shipped default Worker.
// This loopback fixture deliberately supplies a fictional identity; it is not authentication.
import {createDemoWorker, hashBytes} from '../worker/index.js';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';

export const LOCAL_IDENTITY = 'veroxa-owner-local-fixture-20261011';
export const LOCAL_TENANT = 'synthetic.owner.local-proof-20261011';
export const LOCAL_ORIGIN = 'http://127.0.0.1:8792';

const demo = createDemoWorker({
  ownerRequestServiceFactory: env => createOwnerRequestService({
    async resolveOwnerScope({owner_ref}) {
      if (owner_ref !== await hashBytes(LOCAL_IDENTITY)) throw new Error('Synthetic fixture identity required.');
      return {kind: 'synthetic_owner', owner_ref, tenant_id: LOCAL_TENANT};
    },
    database: () => env?.OWNER_TEST_DB,
  }),
});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = {'Cache-Control': 'private, no-store'};
    // Host checks are an additional restriction, never hosted identity/membership authority.
    if (url.origin !== LOCAL_ORIGIN) return new Response('Local fixture only.', {status: 403, headers});
    if (!['/onboarding', '/api/owner-setup'].includes(url.pathname))
      return new Response('Not found.', {status: 404, headers});
    const fixedHeaders = new Headers(request.headers);
    for (const name of [...fixedHeaders.keys()])
      if (name.startsWith('oai-authenticated-user-')) fixedHeaders.delete(name);
    fixedHeaders.set('oai-authenticated-user-id', LOCAL_IDENTITY);
    return demo.fetch(new Request(request, {headers: fixedHeaders}), env);
  },
};
