// PROPOSAL ONLY. Fixed synthetic Team test entry; never production activation.
// The sole Worker export must remain default. This is not authentication.
import {createDemoWorker, hashBytes} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/worker/index.js';
import {createTeamRequestReadService} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/worker/owner-requests.mjs';
import {LOCAL_IDENTITY, LOCAL_TENANT, LOCAL_ORIGIN} from '../team-canonical-request-readback-20261011T2137Z/candidate/sites/private-technical-demo/ci/owner-local-fixture-constants.mjs';
import {TEAM_IDENTITY} from './team-fixture-constants.mjs';

const demo = createDemoWorker({
  teamRequestServiceFactory: env => createTeamRequestReadService({
    async resolveTeamScope({team_ref}) {
      const fixedTeam = await hashBytes(TEAM_IDENTITY);
      const fixedOwner = await hashBytes(LOCAL_IDENTITY);
      if (team_ref !== fixedTeam || fixedTeam === fixedOwner)
        throw new Error('Distinct fixed synthetic Team reader required.');
      return {kind: 'synthetic_team_reader', team_ref: fixedTeam,
        tenant_id: LOCAL_TENANT, owner_ref: fixedOwner};
    },
    database: () => env?.OWNER_TEST_DB,
  }),
});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = {'Cache-Control': 'private, no-store'};
    if (url.origin !== LOCAL_ORIGIN) return new Response('Local fixture only.', {status: 403, headers});
    if (!['/team/request', '/api/team-owner-request'].includes(url.pathname))
      return new Response('Not found.', {status: 404, headers});
    const fixedHeaders = new Headers(request.headers);
    for (const name of [...fixedHeaders.keys()])
      if (name.startsWith('oai-authenticated-user-')) fixedHeaders.delete(name);
    fixedHeaders.set('oai-authenticated-user-id', TEAM_IDENTITY);
    return demo.fetch(new Request(request, {headers: fixedHeaders}), env);
  },
};
