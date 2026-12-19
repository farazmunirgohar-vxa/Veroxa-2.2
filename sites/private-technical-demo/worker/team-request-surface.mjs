import {createTeamRequestReadService} from './owner-requests.mjs';
import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {createTeamRequestTools} from './team-request-contract.mjs';
import {draftTools} from './onboarding-draft.mjs';
import {renderTeamRequestPage} from './team-request-page.mjs';

const owners = createOwnerRequestTools(draftTools), tools = createTeamRequestTools(owners);
const HEADERS = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'};
export function createTeamRequestSurface(candidate) {
  let service = createTeamRequestReadService();
  try {
    owners.exact(candidate, ['read']);
    if (typeof candidate.read === 'function') service = candidate;
  } catch { /* No writable, malformed or absent service becomes a Team capability. */ }
  return Object.freeze({
    async fetch(request, team) {
      const json = (data, status, extra = {}) => Response.json(data, {status, headers: {...HEADERS, ...extra}});
      const reject = (error, status, extra) => json({error, synthetic: true}, status, extra);
      const url = new URL(request.url), page = url.pathname === '/team/request';
      if (!page && url.pathname !== '/api/team-owner-request') return reject('not_found', 404);
      if (request.method !== 'GET') return reject('method_not_allowed', 405, {'Allow': 'GET'});
      const keys = [...url.searchParams.keys()];
      if ((page && url.search) || keys.length > 1 || keys.some(key => key !== 'request_id')) return reject('malformed_request', 400);
      const query = Object.fromEntries(url.searchParams);
      try { if (keys.length) owners.uuid(query.request_id); }
      catch { return reject('malformed_request', 400); }
      let initial = null, unavailable = 'denied';
      try {
        initial = tools.envelope(await service.read(team, query), team);
        if (!page) return json(initial, 200);
      } catch (error) {
        const known = /^(team_request_(denied|not_found|unavailable)|malformed_request)$/.test(error?.code);
        const status = known ? error.status : 503;
        if (!page) return reject(known ? error.code : 'team_request_unavailable', status);
        unavailable = status === 403 ? 'denied' : 'unavailable';
      }
      const nonce = crypto.randomUUID();
      return new Response(renderTeamRequestPage(team, nonce, initial, unavailable), {headers: {...HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src '${initial ? 'self' : 'none'}'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://chatgpt.com`,
      }});
    },
  });
}
