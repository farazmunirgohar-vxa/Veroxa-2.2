// Response metadata describes an independently admitted reader, never new authority.
// The request remains the unchanged canonical Owner record and wire schema.
export function createTeamRequestTools(owners) {
  const SCHEMA = 'veroxa.synthetic-team-request-read/v1';
  const fail = () => { throw new Error('Invalid synthetic Team read contract.'); };
  function scope(value, team) {
    owners.ownerRef(team); owners.exact(value, ['tenant_id', 'owner_ref']);
    const result = {tenant_id: owners.tenant(value.tenant_id), owner_ref: owners.ownerRef(value.owner_ref)};
    if (result.owner_ref === team) fail();
    return result;
  }
  function envelope(value, team, expectedScope = null) {
    owners.exact(value, ['schema_version', 'synthetic', 'team_ref', 'scope', 'request']);
    if (value.schema_version !== SCHEMA || value.synthetic !== true || value.team_ref !== owners.ownerRef(team)) fail();
    const accepted = scope(value.scope, team);
    if (expectedScope) {
      const expected = scope(expectedScope, team);
      if (accepted.tenant_id !== expected.tenant_id || accepted.owner_ref !== expected.owner_ref) fail();
    }
    const request = value.request === null ? null : owners.record(value.request, accepted.owner_ref);
    if (request && request.tenant_id !== accepted.tenant_id) fail();
    return {schema_version: SCHEMA, synthetic: true, team_ref: team, scope: accepted, request};
  }
  return Object.freeze({SCHEMA, scope, envelope});
}
