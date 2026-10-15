import {draftTools} from './onboarding-draft.mjs';
import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {createTeamRequestTools} from './team-request-contract.mjs';
const tools = createOwnerRequestTools(draftTools);
const fail = (code, status) => { const error = new Error(code); error.code = code; error.status = status; throw error; };
const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);

async function history(db, scope) {
    try {
      // One statement observes a consistent chain, including absence. LEFT JOINs retain
      // incomplete evidence instead of silently filtering it into an empty/successful read.
      const response = await statement(db, `SELECT tally.operation_count,
        r.request_id AS binding_id, r.tenant_id AS binding_tenant, r.owner_ref AS binding_owner, r.created_at,
        v.request_id AS version_request_id, v.version, v.operation_id AS version_operation_id, v.saved_at, v.record,
        o.tenant_id AS operation_tenant, o.owner_ref AS operation_owner, o.operation_id, o.input_json,
        o.request_id AS operation_request_id, o.version AS operation_version
        FROM (SELECT COUNT(*) AS operation_count FROM owner_setup_operations WHERE tenant_id=? AND owner_ref=?) tally
        LEFT JOIN owner_setup_requests r ON r.tenant_id=? AND r.owner_ref=?
        LEFT JOIN owner_setup_versions v ON v.request_id=r.request_id
        LEFT JOIN owner_setup_operations o ON o.request_id=v.request_id AND o.version=v.version
        ORDER BY v.version`, scope.tenant_id, scope.owner_ref, scope.tenant_id, scope.owner_ref).all();
      const rows = response.results;
      return validateOwnerAttachmentHistory(rows, scope);
    } catch { fail('owner_request_unavailable', 503); }
  }

// Pure validation of complete rows captured by the attachment's single SQL read.
// This returns data only, never an authority capability or a reusable admission.
export function validateOwnerAttachmentHistory(rows, scope) {
 try {
      if (!Array.isArray(rows) || !rows.length) fail('owner_request_unavailable', 503);
      if (rows[0].binding_id === null) {
        if (rows.length !== 1 || rows[0].operation_count !== 0) fail('owner_request_unavailable', 503);
        return {current: null, operations: new Map()};
      }
      const binding = rows[0], operations = new Map();
      tools.uuid(binding.binding_id);
      if (binding.binding_tenant !== scope.tenant_id || binding.binding_owner !== scope.owner_ref)
        fail('owner_request_unavailable', 503);
      let latest = null;
      for (const [index, row] of rows.entries()) {
        const record = tools.record(JSON.parse(row.record), scope.owner_ref);
        if (row.operation_count !== rows.length || row.binding_id !== binding.binding_id
          || row.binding_tenant !== scope.tenant_id || row.binding_owner !== scope.owner_ref
          || row.created_at !== binding.created_at || row.version_request_id !== binding.binding_id
          || row.version !== index + 1 || record.version !== row.version || record.request_id !== binding.binding_id
          || record.tenant_id !== scope.tenant_id || record.created_at !== binding.created_at
          || record.saved_at !== row.saved_at || record.operation_id !== row.version_operation_id
          || (latest && record.saved_at < latest.saved_at)
          || row.operation_request_id !== binding.binding_id || row.operation_version !== row.version
          || row.operation_tenant !== scope.tenant_id || row.operation_owner !== scope.owner_ref
          || row.operation_id !== record.operation_id || operations.has(row.operation_id))
          fail('owner_request_unavailable', 503);
        const input = tools.command(JSON.parse(row.input_json));
        if (!tools.matches(record, input)) fail('owner_request_unavailable', 503);
        operations.set(record.operation_id, {input, saved: record}); latest = record;
      }
      return {current: latest, operations};
 } catch { fail('owner_request_unavailable',503); }
}

// Owner policy never admits a Team role. No production membership provider or activation flag.
// A trusted server caller must supply both policy and database wiring explicitly.
export function createOwnerRequestService({resolveOwnerScope, database, now = () => Date.now(), issueId = () => crypto.randomUUID()} = {}) {
  async function access(owner) {
    try {
      tools.ownerRef(owner);
      if (typeof resolveOwnerScope !== 'function' || typeof database !== 'function') fail('owner_request_denied', 403);
      const scope = await resolveOwnerScope(Object.freeze({owner_ref: owner}));
      tools.exact(scope, ['kind', 'owner_ref', 'tenant_id']);
      if (scope.kind !== 'synthetic_owner' || scope.owner_ref !== owner) fail('owner_request_denied', 403);
      const accepted = Object.freeze({kind: scope.kind, owner_ref: tools.ownerRef(scope.owner_ref), tenant_id: tools.tenant(scope.tenant_id)});
      const binding = database();
      // Primary-first sessions avoid stale acknowledgement reconciliation on a replica.
      if (!binding || typeof binding.withSession !== 'function') fail('owner_request_denied', 403);
      const db = binding.withSession('first-primary');
      if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') fail('owner_request_denied', 403);
      return {scope: accepted, db};
    } catch { fail('owner_request_denied', 403); }
  }
  const result = (scope, request, saved = null) => tools.envelope({schema_version: tools.SCHEMA, synthetic: true, request, operation: saved}, scope.owner_ref);
  async function read(owner, query = {}) {
    const {scope, db} = await access(owner);
    const keys = Object.keys(query);
    if (keys.length > 1 || keys.some(key => !['request_id', 'operation_id'].includes(key))) fail('malformed_request', 400);
    for (const key of keys) { try { tools.uuid(query[key]); } catch { fail('malformed_request', 400); } }
    const snapshot = await history(db, scope);
    if (query.request_id && snapshot.current?.request_id !== query.request_id) fail('owner_request_not_found', 404);
    return result(scope, snapshot.current, snapshot.operations.get(query.operation_id)?.saved ?? null);
  }
  async function save(owner, raw) {
    const {scope, db} = await access(owner);
    let input;
    try { input = tools.command(raw); } catch { fail('malformed_request', 400); }
    const inputJSON = JSON.stringify(input);
    const replay = async (snapshot = null) => {
      const verified = snapshot ?? await history(db, scope);
      const found = verified.operations.get(input.operation_id);
      if (!found) return null;
      if (JSON.stringify(found.input) !== inputJSON) fail('owner_request_operation_conflict', 409);
      return result(scope, verified.current, found.saved);
    };
    const initial = await history(db, scope);
    const previous = await replay(initial);
    if (previous) return previous;
    const latest = initial.current;
    if (latest ? (latest.request_id !== input.request_id || latest.version !== input.expected_version) : input.request_id !== null)
      fail('owner_request_version_conflict', 409);
    const timestamp = now(), requestId = latest?.request_id ?? issueId();
    const record = tools.record({schema_version: tools.SCHEMA, request_id: requestId, tenant_id: scope.tenant_id,
      owner_ref: scope.owner_ref, created_at: latest?.created_at ?? timestamp, version: input.expected_version + 1,
      saved_at: Math.max(timestamp, latest?.saved_at ?? timestamp), operation_id: input.operation_id,
      expected_version: input.expected_version, draft: input.draft, state: 'UNCONFIRMED'}, owner);
    const statements = [];
    if (!latest) statements.push(statement(db, 'INSERT INTO owner_setup_requests(request_id,tenant_id,owner_ref,created_at) VALUES(?,?,?,?)',
      record.request_id, scope.tenant_id, scope.owner_ref, record.created_at));
    statements.push(statement(db, 'INSERT INTO owner_setup_versions(request_id,version,operation_id,saved_at,record) VALUES(?,?,?,?,?)',
      record.request_id, record.version, record.operation_id, record.saved_at, JSON.stringify(record)));
    statements.push(statement(db, 'INSERT INTO owner_setup_operations(tenant_id,owner_ref,operation_id,input_json,request_id,version) VALUES(?,?,?,?,?,?)',
      scope.tenant_id, scope.owner_ref, input.operation_id, inputJSON, record.request_id, record.version));
    const afterAttempt = async () => {
      try { return await history(db, scope); }
      catch { fail('owner_request_outcome_unknown', 503); }
    };
    try { await db.batch(statements); }
    catch {
      // A batch may have committed before its acknowledgement was lost. Never create a new operation here.
      const snapshot = await afterAttempt();
      const reconciled = await replay(snapshot);
      if (reconciled) return reconciled;
      const observed = snapshot.current;
      if (observed ? (observed.request_id !== input.request_id || observed.version !== input.expected_version) : input.request_id !== null)
        fail('owner_request_version_conflict', 409);
      fail('owner_request_outcome_unknown', 503);
    }
    const confirmed = await replay(await afterAttempt());
    if (!confirmed) fail('owner_request_outcome_unknown', 503);
    return confirmed;
  }
  return Object.freeze({read, save});
}

// Distinct server-owned Team read authority. Never call the Owner service as its Owner.
export function createTeamRequestReadService({resolveTeamScope, database} = {}) {
  const teamTools = createTeamRequestTools(tools);
  async function read(team, query = {}) {
    try {
      const keys = Object.keys(query);
      tools.exact(query, keys.length ? ['request_id'] : []);
      if (keys.length) tools.uuid(query.request_id);
    } catch { fail('malformed_request', 400); }
    let scope, db;
    try {
      tools.ownerRef(team);
      if (typeof resolveTeamScope !== 'function' || typeof database !== 'function') fail('team_request_denied', 403);
      const grant = await resolveTeamScope(Object.freeze({team_ref: team}));
      tools.exact(grant, ['kind', 'team_ref', 'tenant_id', 'owner_ref']);
      if (grant.kind !== 'synthetic_team_reader' || grant.team_ref !== team) fail('team_request_denied', 403);
      scope = Object.freeze(teamTools.scope({tenant_id: grant.tenant_id, owner_ref: grant.owner_ref}, team));
      const binding = database();
      if (!binding || typeof binding.withSession !== 'function') fail('team_request_denied', 403);
      db = binding.withSession('first-primary');
      if (!db || typeof db.prepare !== 'function') fail('team_request_denied', 403);
    } catch { fail('team_request_denied', 403); }
    let snapshot;
    try { snapshot = await history(db, scope); }
    catch { fail('team_request_unavailable', 503); }
    if (query.request_id && snapshot.current?.request_id !== query.request_id) fail('team_request_not_found', 404);
    return teamTools.envelope({schema_version: teamTools.SCHEMA, synthetic: true, team_ref: team,
      scope, request: snapshot.current}, team, scope);
  }
  return Object.freeze({read});
}
