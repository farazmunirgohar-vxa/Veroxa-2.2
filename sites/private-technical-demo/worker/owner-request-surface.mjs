import {createOwnerRequestService} from './owner-requests.mjs';
import {createOwnerRequestHandler} from './owner-request-handler.mjs';
import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {draftTools} from './onboarding-draft.mjs';
import {renderOnboardingPage} from './onboarding-page.mjs';

const tools = createOwnerRequestTools(draftTools);
const HEADERS = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'};

// The server constructs this surface. There is no request-selected activation,
// database, identity or membership. Page admission is read-only and rechecked.
export function createOwnerRequestSurface(candidate) {
  let service = createOwnerRequestService();
  try {
    if (typeof candidate?.read === 'function' && typeof candidate?.save === 'function') service = candidate;
  } catch { /* Malformed server wiring retains default deny. */ }
  const checked = Object.freeze({
    async read(owner, query) { return tools.envelope(await service.read(owner, query), owner); },
    async save(owner, command) { return tools.envelope(await service.save(owner, command), owner); },
  });
  const handle = createOwnerRequestHandler(checked);
  return Object.freeze({
    async fetch(request, owner) {
      const url = new URL(request.url);
      if (url.pathname === '/api/owner-setup') return handle(request, owner);
      if (url.pathname !== '/onboarding' || request.method !== 'GET')
        return Response.json({error: 'not_found', synthetic: true}, {status: 404, headers: HEADERS});
      if (url.search)
        return Response.json({error: 'malformed_request', synthetic: true}, {status: 400, headers: HEADERS});
      let enabled = false;
      try {
        const current = await checked.read(owner);
        enabled = current.operation === null;
      } catch { /* Keep the independent tab draft available when saving is denied or unavailable. */ }
      const nonce = crypto.randomUUID();
      return new Response(renderOnboardingPage(owner, nonce, enabled), {headers: {...HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src '${enabled ? 'self' : 'none'}'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://chatgpt.com`,
      }});
    },
  });
}
