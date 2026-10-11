import {createOwnerRequestService} from './owner-requests.mjs';
const HEADERS = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'};
// owner is supplied only by the authenticated Worker wrapper, never a request field.
export function createOwnerRequestHandler(service = createOwnerRequestService()) {
  return async (request, owner) => {
    const json = (data, status = 200) => Response.json(data, {status, headers: HEADERS});
    const reject = (error, status) => json({error, synthetic: true}, status);
    try {
      const url = new URL(request.url);
      if (url.pathname !== '/api/owner-setup') return reject('not_found', 404);
      if (request.method === 'GET') {
        const keys = [...url.searchParams.keys()];
        if (keys.length > 1 || keys.some(key => !['request_id', 'operation_id'].includes(key))) return reject('malformed_request', 400);
        return json(await service.read(owner, Object.fromEntries(url.searchParams)));
      }
      if (request.method !== 'POST') return reject('not_found', 404);
      if (request.headers.get('Origin') !== url.origin || request.headers.get('X-Demo-Intent') !== 'synthetic-demo'
        || (request.headers.get('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')) return reject('same_origin_required', 403);
      if (url.search || request.headers.get('Content-Type') !== 'application/json') return reject('malformed_request', 400);
      // Small bounded streaming JSON body, no unbounded request.json() allocation.
      const reader = request.body?.getReader();
      if (!reader) return reject('malformed_request', 400);
      const chunks = []; let size = 0;
      try {
        while (true) {
          const {done, value} = await reader.read(); if (done) break;
          size += value.length;
          if (size > 20000) { await reader.cancel(); return reject('malformed_request', 400); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      let input;
      try { input = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)); }
      catch { return reject('malformed_request', 400); }
      return json(await service.save(owner, input));
    } catch (error) {
      const known = /^(owner_request_(denied|not_found|version_conflict|operation_conflict|outcome_unknown|unavailable)|malformed_request)$/.test(error?.code);
      return reject(known ? error.code : 'owner_request_outcome_unknown', known ? error.status : 503);
    }
  };
}
