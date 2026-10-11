// Shared pure wire validation. Authored text is never trimmed or promoted to truth.
export function createOwnerRequestTools(drafts) {
  const SCHEMA = 'veroxa.synthetic-owner-request/v1';
  const fail = () => { throw new Error('Invalid synthetic request contract.'); };
  function exact(value, keys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail();
    if (Reflect.ownKeys(value).length !== keys.length) fail();
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!keys.includes(key) || !descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) fail();
    }
  }
  const uuid = value => { if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) fail(); return value; };
  const ownerRef = value => { drafts.storageKey(value); return value; };
  const tenant = value => { if (typeof value !== 'string' || !/^synthetic\.[a-z0-9._-]{1,100}$/.test(value)) fail(); return value; };
  const integer = (value, min = 1) => { if (!Number.isSafeInteger(value) || value < min || value >= Number.MAX_SAFE_INTEGER) fail(); return value; };
  function complete(value) {
    const draft = drafts.validateDraft(value);
    if (!drafts.completeness(draft).complete) fail();
    return draft;
  }
  function command(value) {
    exact(value, ['operation_id', 'request_id', 'expected_version', 'draft']);
    const expected = integer(value.expected_version, 0);
    if ((value.request_id === null) !== (expected === 0)) fail();
    return {operation_id: uuid(value.operation_id), request_id: value.request_id === null ? null : uuid(value.request_id),
      expected_version: expected, draft: complete(value.draft)};
  }
  function record(value, owner) {
    exact(value, ['schema_version', 'request_id', 'tenant_id', 'owner_ref', 'created_at', 'version',
      'saved_at', 'operation_id', 'expected_version', 'draft', 'state']);
    if (value.schema_version !== SCHEMA || value.state !== 'UNCONFIRMED' || value.owner_ref !== ownerRef(owner)) fail();
    const result = {schema_version: SCHEMA, request_id: uuid(value.request_id), tenant_id: tenant(value.tenant_id),
      owner_ref: ownerRef(value.owner_ref), created_at: integer(value.created_at), version: integer(value.version),
      saved_at: integer(value.saved_at), operation_id: uuid(value.operation_id), expected_version: integer(value.expected_version, 0),
      draft: complete(value.draft), state: 'UNCONFIRMED'};
    if (result.version !== result.expected_version + 1 || result.saved_at < result.created_at
      || (result.version === 1 && result.saved_at !== result.created_at)) fail();
    return result;
  }
  function sameBinding(a, b) {
    return ['request_id', 'tenant_id', 'owner_ref', 'created_at'].every(key => a[key] === b[key]);
  }
  function envelope(value, owner) {
    exact(value, ['schema_version', 'synthetic', 'request', 'operation']);
    if (value.schema_version !== SCHEMA || value.synthetic !== true) fail();
    const current = value.request === null ? null : record(value.request, owner);
    const operation = value.operation === null ? null : record(value.operation, owner);
    if (operation && (!current || !sameBinding(current, operation) || current.version < operation.version
      || (current.version === operation.version && JSON.stringify(current) !== JSON.stringify(operation)))) fail();
    return {schema_version: SCHEMA, synthetic: true, request: current, operation};
  }
  function matches(operation, submitted) {
    const input = command(submitted);
    return Boolean(operation && operation.operation_id === input.operation_id
      && operation.expected_version === input.expected_version && operation.version === input.expected_version + 1
      && (input.request_id === null || operation.request_id === input.request_id)
      && JSON.stringify(operation.draft) === JSON.stringify(input.draft));
  }
  const pendingKey = owner => drafts.storageKey(owner) + ':pending-request/v1';
  function encodePending(owner, value) {
    return JSON.stringify({schema_version: SCHEMA, owner_ref: ownerRef(owner), command: command(value)});
  }
  function decodePending(owner, raw) {
    if (typeof raw !== 'string' || raw.length > 20000) fail();
    const value = JSON.parse(raw); exact(value, ['schema_version', 'owner_ref', 'command']);
    if (value.schema_version !== SCHEMA || value.owner_ref !== ownerRef(owner)) fail();
    return command(value.command);
  }
  return Object.freeze({SCHEMA, exact, uuid, tenant, ownerRef, command, record, envelope, matches, sameBinding, pendingKey, encodePending, decodePending});
}
