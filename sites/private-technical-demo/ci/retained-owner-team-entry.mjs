// TEST ONLY. The host, not an HTTP caller, supplies context and resolvePrincipal.
// This is an inert in-process fixture, not authentication or a shipped entry.
import {createDemoWorker, hashBytes} from '../worker/index.js';
import {createOwnerRequestService, createTeamRequestReadService} from '../worker/owner-requests.mjs';

export const REQUEST_PROFILE = Object.freeze({origin: 'http://127.0.0.1:8794',
  tenant: 'synthetic.retained-request', owner: 'synthetic-retained-owner', team: 'synthetic-retained-team'});
const denial = (reason, status = 403) => Response.json({error: reason, synthetic: true},
  {status, headers: {'Cache-Control': 'private, no-store'}});
export function createRetainedOwnerTeamEntry(options) {
  if (!options || Object.getPrototypeOf(options) !== Object.prototype
    || Object.keys(options).sort().join(',') !== 'database,expiresAt,now,resolvePrincipal') throw Error('closed_configuration');
  const {database, now, expiresAt, resolvePrincipal} = options;
  if (!database || typeof database.withSession !== 'function' || typeof now !== 'function'
    || typeof resolvePrincipal !== 'function' || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) throw Error('invalid_configuration');
  let last = -1;
  const check = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 0 || value < last || value >= expiresAt) throw Error('expired_or_invalid_clock');
    last = value; return value;
  };
  check();
  function guardedBinding(role) {
    const owned = new WeakMap();
    return Object.freeze({withSession(mode) {
      check(); if (mode !== 'first-primary') throw Error('session_denied');
      const session = database.withSession(mode);
      function wrap(statement) {
        const projected = Object.freeze({bind(...args) {check(); return wrap(statement.bind(...args));},
          all(...args) {check(); return Promise.resolve(statement.all(...args)).then(value => {check(); return value;});}});
        owned.set(projected, statement); return projected;
      }
      const read = {prepare(sql) {
        check(); if (typeof sql !== 'string' || !(role === 'team' ? /^\s*SELECT\b/i : /^\s*(SELECT|INSERT)\b/i).test(sql)) throw Error('statement_denied');
        return wrap(session.prepare(sql));
      }};
      if (role === 'owner') read.batch = statements => {
        check(); if (!Array.isArray(statements) || !statements.length || statements.length > 3
          || statements.some(value => !owned.has(value))) throw Error('batch_denied');
        return Promise.resolve(session.batch(statements.map(value => owned.get(value)))).then(value => {check(); return value;});
      };
      return Object.freeze(read);
    }});
  }
  return Object.freeze({async fetch(request, trustedContext) {
    try {
      check(); const url = new URL(request.url);
      if (url.origin !== REQUEST_PROFILE.origin) return denial('origin_denied');
      const ownerRoute = ['/onboarding', '/api/owner-setup'].includes(url.pathname);
      const teamRoute = ['/team/request', '/api/team-owner-request'].includes(url.pathname);
      if (!ownerRoute && !teamRoute) return denial('not_found', 404);
      if (!(request.method === 'GET' || (url.pathname === '/api/owner-setup' && request.method === 'POST'))) return denial('method_not_allowed', 405);
      const origin = request.headers.get('Origin');
      if (origin !== null && origin !== REQUEST_PROFILE.origin) return denial('origin_denied');
      // A primitive is captured per invocation; concurrent awaits cannot swap roles.
      const role = await resolvePrincipal(trustedContext); check();
      if ((ownerRoute && role !== 'owner') || (teamRoute && role !== 'team')) return denial('principal_denied');
      const identity = role === 'owner' ? REQUEST_PROFILE.owner : REQUEST_PROFILE.team;
      const ownerRef = await hashBytes(REQUEST_PROFILE.owner); check();
      const principalRef = role === 'owner' ? ownerRef : await hashBytes(REQUEST_PROFILE.team); check();
      const binding = guardedBinding(role);
      const worker = createDemoWorker({
        ownerRequestServiceFactory: () => {
          check(); if (role !== 'owner') throw Error('principal_denied');
          return createOwnerRequestService({database: () => {check(); return binding;}, now: check,
            resolveOwnerScope: ({owner_ref}) => {check(); if (owner_ref !== ownerRef) throw Error('principal_denied');
              return {kind: 'synthetic_owner', owner_ref, tenant_id: REQUEST_PROFILE.tenant};}});
        },
        teamRequestServiceFactory: () => {
          check(); if (role !== 'team') throw Error('principal_denied');
          return createTeamRequestReadService({database: () => {check(); return binding;},
            resolveTeamScope: ({team_ref}) => {check(); if (team_ref !== principalRef) throw Error('principal_denied');
              return {kind: 'synthetic_team_reader', team_ref, tenant_id: REQUEST_PROFILE.tenant, owner_ref: ownerRef};}});
        },
      });
      const headers = new Headers(request.headers);
      for (const name of [...headers.keys()]) if (name.startsWith('oai-authenticated-user-')) headers.delete(name);
      headers.set('oai-authenticated-user-id', identity);
      check(); return await worker.fetch(new Request(request, {headers}), Object.freeze({}));
    } catch {return denial('entry_unavailable');}
  }});
}
