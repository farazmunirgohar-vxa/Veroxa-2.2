// SYNTHETIC TEST ONLY: trusted host context is not HTTP authentication.
// Inert on import; deliberately unregistered in ordinary checks and application routes.
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createRetainedOwnerTeamPackageEntry, PACKAGE_PROFILE as P} from './retained-owner-team-package-entry.mjs';
import {FIXTURES, bytesOf, hashBytes} from '../worker/index.js';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
const SCHEMAS = [
  ['0000_many_mentor.sql', 'ebe35fa8bb171e2a7299f520974deb8cd7e6c86e8f668095946ae2bfe39304ac'],
  ['0001_immutable_records.sql', 'bd317b68bf7dc4b35ec770e9bd59c4f749ca8aa356a55b008771727b8e18f782'],
  ['0002_synthetic_image_previews.sql', 'ad5d89021c67c1dc1c92128c0a368da3fb8ea564f36a24d100a42a13c464149a'],
  ['0003_immutable_image_evidence.sql', '2e7048405c6a27337d3d82f74073090050463352b66c10d11d43b72728b349e2'],
  ['0004_synthetic_owner_requests.sql', '51f7809f5640c3bff086feb3ff04d7a5ec4613f102f1dd26da0878440aba2a29'],
  ['0005_owner_media_attachments.sql', 'b86e92daf2000973f1b8c64cdba69c65e2f27f4cca6e81a7902033cbc7b54abd'],
];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export async function runNativePackageProof(options = {}) {
  assert.ok(options !== null && typeof options === 'object' && Object.getPrototypeOf(options) === Object.prototype, 'closed_factory_options');
  const descriptors = Object.getOwnPropertyDescriptors(options);
  assert.ok(Reflect.ownKeys(descriptors).every(key => key === 'createEntryFactory'), 'closed_factory_options');
  const factory = descriptors.createEntryFactory;
  assert.ok(!factory || (Object.hasOwn(factory, 'value') && typeof factory.value === 'function'), 'factory_function_required');
  const createEntryFactory = factory ? factory.value : createRetainedOwnerTeamPackageEntry;
  const began = performance.now(), events = [], cases = [], readers = [], connections = [];
  const sockets = new Set(), handlers = new Set(), controllers = new Set(), incomingReaders = [];
  const secondaryRollbackFailures = [], counters = {prepare: 0, batch: 0, write: 0, get: 0, put: 0, delete: 0};
  const assignmentState = {assignment: null, object: null};
  let sql, raw, server, entry, active, failure, cleanupFailure, databaseClosed = false;
  let fetches = 0, observations = 0, binds = 0, schemaApplications = 0, sqliteApiCalls = 0;
  let serverCloseAck = false, serverCloseEvent = false, incomingPending = 0, clientPending = 0;
  let objectCount = 0, objectBytes = 0;
  const event = (kind, data = {}) => {
    assert.ok(events.length < 4096, 'event cap'); events.push({kind, ...data});
  };
  const within = async (promise, milliseconds, label) => {
    let timer;
    try {return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + '_deadline')), milliseconds);
    })]);} finally {clearTimeout(timer);}
  };
  // Every dispatched raw exec/prepare/get/all/run, including throws, is charged BEFORE effect.
  const invoke = (target, name, args) => {
    assert.ok(sqliteApiCalls < 2000, 'sqlite_api_budget_exhausted'); sqliteApiCalls++;
    return target[name](...args);
  };
  const rollbackPreserving = original => {
    try {if (raw.isTransaction) sql.exec('ROLLBACK');}
    catch (error) {assert.ok(secondaryRollbackFailures.length < 32); secondaryRollbackFailures.push({name: error.name, message: error.message});}
    return original;
  };
  const readBody = async body => {
    assert.ok(body, 'response body required');
    const reader = body.getReader(), record = {pending: false, cancelPending: false, released: false}; readers.push(record);
    const chunks = []; let size = 0, completed = false;
    try {
      while (true) {
        record.pending = true; let part;
        try {part = await reader.read();} finally {record.pending = false;}
        if (part.done) {completed = true; break;}
        size += part.value.byteLength; assert.ok(size <= 262144, 'response byte cap'); chunks.push(Buffer.from(part.value));
      }
      return Buffer.concat(chunks, size);
    } finally {
      if (!completed) {record.cancelPending = true;
        try {await reader.cancel('synthetic proof stopping');} finally {record.cancelPending = false;}}
      reader.releaseLock(); record.released = true;
    }
  };
  const deadline = setTimeout(() => {
    for (const controller of controllers) controller.abort();
    for (const socket of sockets) socket.destroy();
  }, 15000);
  try {
    const schemas = SCHEMAS.map(([name, pin]) => {
      const bytes = readFileSync(new URL('../drizzle/' + name, import.meta.url)); assert.equal(sha(bytes), pin); return bytes.toString('utf8');
    });
    assert.equal(sha(readFileSync(new URL('../worker/synthetic-image-fixtures.mjs', import.meta.url))), 'eca5d940903ebe9769347f8c7003f93b6960bbee7f0641b4dcab60410c86bbf2');
    const imageBytes = bytesOf(FIXTURES.find(f => f.id === P.image));
    assert.equal(imageBytes.length, 1441); assert.equal(sha(imageBytes), 'f77f8a5eddf6c04b468b70a0635666890c9914026ccfd470d54462ce016248f6');
    raw = new DatabaseSync(':memory:');
    sql = Object.freeze({exec(...args) {return invoke(raw, 'exec', args);}, prepare(...args) {
      const statement = invoke(raw, 'prepare', args);
      return Object.freeze({get(...values) {return invoke(statement, 'get', values);},
        all(...values) {return invoke(statement, 'all', values);}, run(...values) {return invoke(statement, 'run', values);}});
    }});
    sql.exec('PRAGMA foreign_keys=ON');
    for (const schema of schemas) {sql.exec(schema); schemaApplications++;}
    assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n, 14);
    const a = createAttachmentTools(), ownerHash = await hashBytes(P.owner), teamHash = await hashBytes(P.team), map = new Map();
    const at = Math.floor(Date.now() / 1000), expiresAt = at + 300;
    const database = {
      withSession(mode) {assert.equal(mode, 'first-primary'); event('session'); return this;},
      prepare(text) {
        counters.prepare++; const verb = text.trim().split(/\s/)[0]; event('prepare', {verb}); if (!/^\s*SELECT\b/i.test(text)) counters.write++;
        return {sql: text, args: [], bind(...args) {return {...this, args: args.map(value => Array.isArray(value) ? new Uint8Array(value) : value)};},
          async first() {return sql.prepare(this.sql).get(...this.args) ?? null;},
          async all() {return {results: sql.prepare(this.sql).all(...this.args)};}};
      },
      async batch(items) {
        counters.batch++; assert.ok(items.length <= 32); event('batch', {count: items.length}); sql.exec('BEGIN IMMEDIATE');
        try {const result = items.map(item => sql.prepare(item.sql).run(...item.args)); sql.exec('COMMIT'); return result;}
        catch (error) {throw rollbackPreserving(error);}
      },
    };
    const bucket = {
      async put(key, value, options) {
        counters.put++; event('bucket_put'); assert.equal(options.onlyIf.get('If-None-Match'), '*');
        const copy = new Uint8Array(value); assert.equal(options.sha256, sha(copy)); assert.ok(copy.length <= 262144);
        if (map.has(key)) return null;
        assert.ok(objectCount < 16 && objectBytes + copy.length <= 1048576); objectCount++; objectBytes += copy.length;
        const item = {bytes: copy, version: 'memory-' + objectCount, etag: 'etag-' + objectCount, httpMetadata: options.httpMetadata};
        map.set(key, item); return item;
      },
      async get(key) {counters.get++; event('bucket_get'); const item = map.get(key);
        return item ? {...item, size: item.bytes.length, body: new Blob([item.bytes]).stream()} : null;},
      async delete() {counters.delete++; throw Error('delete_denied');},
    };
    entry = createEntryFactory({database, bucket, now: () => at, expiresAt,
      resolvePrincipal: context => context?.principal, resolveTeamAssignment: () => assignmentState.assignment,
      resolveTeamObject: () => assignmentState.object});
    const rows = () => JSON.stringify(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map(({name}) => [name, sql.prepare('SELECT * FROM "' + name + '" ORDER BY rowid').all()]));
    server = http.createServer({maxHeaderSize: 8192}, (request, response) => {
      const handle = async () => {
        incomingPending++; const readRecord = {completed: false, settled: false}; incomingReaders.push(readRecord);
        try {
          assert.ok(++observations <= 12, 'HTTP cap'); const expected = active;
          assert.ok(expected && expected.index === observations, 'unexpected HTTP/case');
          assert.equal(request.headers.host, '127.0.0.1:8794'); assert.equal(request.headers.origin, P.origin);
          assert.ok(request.rawHeaders.length / 2 <= 64); assert.ok(request.rawHeaders.reduce((n, value) => n + Buffer.byteLength(value), 0) <= 8192);
          assert.ok(Buffer.byteLength(request.url) <= 2048); assert.ok(/^[A-Z]{1,16}$/.test(request.method));
          assert.equal(request.url, expected.path); assert.equal(request.method, expected.method);
          const chunks = []; let size = 0;
          for await (const chunk of request) {size += chunk.byteLength; assert.ok(size <= 65536); chunks.push(Buffer.from(chunk));}
          assert.ok(request.complete); readRecord.completed = true;
          const bytes = Buffer.concat(chunks, size); assert.equal(size, expected.body.length); assert.equal(sha(bytes), expected.bodyHash);
          assert.deepEqual(bytes, expected.body); event('http', {index: observations, method: request.method, path: request.url, bytes: size, sha256: sha(bytes)});
          // Exact binary bytes and principal selected only by this owned case plan, outside Request.
          const headers = new Headers(); for (let i = 0; i < request.rawHeaders.length; i += 2) headers.append(request.rawHeaders[i], request.rawHeaders[i + 1]);
          const projected = new Request(P.origin + request.url, {method: request.method, headers,
            ...(request.method === 'POST' ? {body: new Uint8Array(bytes)} : {})});
          const result = await entry.fetch(projected, expected.context), output = await readBody(result.body);
          assert.equal(result.status, expected.status); response.writeHead(result.status, {'Content-Type': 'application/json', 'Connection': 'close'}); response.end(output);
        } catch (error) {
          failure ??= {name: error.name, message: error.message};
          if (!response.headersSent) response.writeHead(500, {'Connection': 'close'}); response.end('{"error":"synthetic_fixture_failure"}');
        } finally {if (!request.complete) request.destroy(); readRecord.settled = true; incomingPending--;}
      };
      const pending = handle(); handlers.add(pending); pending.finally(() => handlers.delete(pending));
    });
    server.maxHeadersCount = 64; server.headersTimeout = 5000; server.requestTimeout = 5000; server.timeout = 5000; server.keepAliveTimeout = 1;
    server.on('close', () => {serverCloseEvent = true; event('server_close');});
    server.on('connection', socket => {
      const record = {closed: false}; connections.push(record); sockets.add(socket);
      record.promise = new Promise(resolve => socket.once('close', () => {record.closed = true; sockets.delete(socket); resolve();}));
      socket.setTimeout(5000, () => socket.destroy()); if (connections.length > 24) {failure ??= {name: 'Error', message: 'TCP cap'}; socket.destroy();}
    });
    binds++; await within(new Promise((resolve, reject) => {server.once('error', reject); server.listen(8794, '127.0.0.1', resolve);}), 5000, 'bind');
    const owner = Object.freeze({principal: 'owner'}), team = Object.freeze({principal: 'team'}), unknown = Object.freeze({principal: 'unknown'});
    const call = async (name, path, context, input, {status = 200, binary = false, headers: extra = {}} = {}) => {
      assert.ok(performance.now() - began < 15000); assert.ok(++fetches <= 12);
      const body = input === undefined ? Buffer.alloc(0) : binary ? Buffer.from(input) : Buffer.from(JSON.stringify(input));
      assert.ok(body.length <= 65536); const method = input === undefined ? 'GET' : 'POST';
      active = Object.freeze({index: fetches, path, context, method, body, bodyHash: sha(body), status});
      const before = sqliteApiCalls, controller = new AbortController(); controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 5000); clientPending++;
      try {
        const headers = {Accept: 'application/json', Origin: P.origin, 'X-Demo-Intent': 'synthetic-demo', ...extra};
        if (input !== undefined) headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
        const result = await fetch(P.origin + path, {method, headers, ...(input === undefined ? {} : {body: new Uint8Array(body)}),
          redirect: 'error', credentials: 'omit', signal: controller.signal});
        const bytes = await readBody(result.body); assert.equal(result.status, status, bytes.toString('utf8')); assert.equal(failure, undefined);
        if (status === 403) assert.equal(sqliteApiCalls, before, 'denial touched SQL');
        const value = JSON.parse(bytes.toString('utf8')); cases.push({name, status, responseBytes: bytes.length, requestBytes: body.length,
          requestBodySha256: sha(body), deniedBeforeSQL: status === 403 ? sqliteApiCalls === before : null}); return value;
      } finally {clearTimeout(timer); controllers.delete(controller); clientPending--; active = undefined;}
    };
    const draft = priority => ({schema_version: 'veroxa.synthetic-owner-draft/v1', restaurant_label: 'Fictional package cafe', priority,
      facts: [{category: 'hours', wording: 'Fictional supplied hours', valid_from: '2026-10-25', valid_to: '2026-10-26', source_note: 'Synthetic unverified', status: 'UNCONFIRMED'}]});
    const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
    const first = await call('owner_save_v1', '/api/owner-setup', owner, {operation_id: uuid(1), request_id: null, expected_version: 0, draft: draft('lunch')});
    assert.equal(first.request.version, 1);
    const uploaded = await call('owner_binary_upload', '/api/upload?sample=' + P.image, owner, imageBytes, {binary: true, headers: {'X-Demo-Operation': P.upload}});
    const binding = a.binding(uploaded.binding);
    await call('owner_preview', '/api/preview', owner, {binding, operation_id: P.preview, expected_preview_version: 0});
    const comparison = await call('owner_comparison', '/api/media-comparison?session=' + binding.session_id, owner);
    assert.equal(comparison.status, 'AVAILABLE');
    const command = a.command({operation_id: uuid(3), request_id: first.request.request_id, request_version: 1,
      request_record_sha256: await hashBytes(a.canonical(first.request)), binding,
      original_ref_sha256: comparison.original.evidence_id, preview_id: comparison.preview.evidence_id});
    const attached = await call('owner_attach', '/api/owner-media-attachment', owner, command);
    assert.equal(attached.outcome, 'attached'); assert.deepEqual(attached.receipt.command, command);
    const receiptRows = sql.prepare('SELECT * FROM owner_media_attachments').all();
    assert.deepEqual((await call('owner_attachment_replay', '/api/owner-media-attachment', owner, command)).receipt, attached.receipt);
    // Explicit assignment by the trusted fixture host, never inferred from request existence.
    const payload = {schema_version: 'veroxa.synthetic-team-media-assignment/v1', kind: 'synthetic_team_media_reader', tenant_id: P.tenant,
      reader_ref_sha256: teamHash, source_owner_ref_sha256: ownerHash, binding, original_ref_sha256: command.original_ref_sha256,
      preview_id: command.preview_id, assignment_version: 1, action: 'media-comparison:read'};
    assignmentState.assignment = {record: {...payload, assignment_ref_sha256: await hashBytes(a.canonical(payload))}, status: 'active', current_version: 1, expires_at: expiresAt};
    assignmentState.object = {tenant_id: P.tenant, owner_ref_sha256: ownerHash, binding, original_ref_sha256: command.original_ref_sha256, preview_id: command.preview_id};
    const teamPath = '/api/team-owner-package?request_id=' + first.request.request_id;
    const teamRead = async name => {
      const before = rows(), counts = {...counters}, eventAt = events.length; const value = await call(name, teamPath, team);
      assert.equal(rows(), before); for (const key of ['batch', 'write', 'get', 'put', 'delete']) assert.equal(counters[key], counts[key], key);
      assert.ok(events.slice(eventAt).every(item => item.kind !== 'batch' && (item.kind !== 'prepare' || item.verb === 'SELECT')));
      assert.equal(value.metadata_only, true); assert.equal(value.attachments.length, 1); return value;
    };
    const current = await teamRead('team_current_package');
    assert.deepEqual(current.request, first.request); assert.equal(current.current_attachment_state, 'ATTACHED_TO_CURRENT_VERSION');
    assert.deepEqual(current.attachments[0].receipt, attached.receipt); assert.equal(current.attachments[0].state, 'CURRENT_VERSION');
    assert.equal(current.attachments[0].media.team_ref, teamHash); assert.equal(current.attachments[0].media.comparison.owner_ref, ownerHash);
    assert.equal(current.attachments[0].media.comparison.original.evidence_id, command.original_ref_sha256);
    assert.equal(current.attachments[0].media.comparison.preview.evidence_id, command.preview_id);
    assert.equal(current.attachments[0].media.comparison.byte_verification, 'NOT_PERFORMED');
    assert.deepEqual(await teamRead('team_reload_package'), current);
    const next = await call('owner_save_v2', '/api/owner-setup', owner, {operation_id: uuid(2), request_id: first.request.request_id, expected_version: 1, draft: draft('dinner')});
    assert.equal(next.request.version, 2); assert.equal(next.request.request_id, first.request.request_id);
    const historical = await teamRead('team_historical_receipt');
    assert.deepEqual(historical.request, next.request); assert.equal(historical.current_attachment_state, 'NONE_FOR_CURRENT_VERSION');
    assert.equal(historical.attachments[0].state, 'HISTORICAL_VERSION'); assert.deepEqual(historical.attachments[0].receipt, attached.receipt);
    assert.deepEqual(historical.attachments[0].request_version_record, first.request); assert.deepEqual(sql.prepare('SELECT * FROM owner_media_attachments').all(), receiptRows);
    await call('owner_as_team_denied', teamPath, owner, undefined, {status: 403});
    await call('unknown_context_spoof_denied', teamPath, unknown, undefined, {status: 403, headers: {'oai-authenticated-user-id': P.team}});
    assert.equal(sql.prepare('SELECT count(*) n FROM owner_setup_versions').get().n, 2);
    assert.equal(fetches, 12); assert.equal(observations, 12); assert.equal(cases.length, 12);
  } catch (error) {failure ??= {name: error.name, message: error.message};}
  finally {
    clearTimeout(deadline); const cleanupBegan = performance.now();
    try {
      for (const controller of controllers) controller.abort();
      const closeAck = server ? new Promise((resolve, reject) => {server.close(error => {if (error) reject(error); else {serverCloseAck = true; resolve();}});}) : Promise.resolve();
      if (server) {server.closeIdleConnections(); server.closeAllConnections();}
      for (const socket of sockets) socket.destroy();
      await within(Promise.all([closeAck, ...connections.map(record => record.promise), ...handlers]), 5000, 'cleanup');
      assert.ok(performance.now() - cleanupBegan <= 5000); assert.equal(incomingPending, 0); assert.equal(clientPending, 0); assert.equal(handlers.size, 0);
      assert.ok(incomingReaders.every(record => record.completed && record.settled));
      assert.ok(readers.every(record => !record.pending && !record.cancelPending && record.released));
      assert.equal(sockets.size, 0); assert.ok(serverCloseAck && serverCloseEvent && !server.listening);
    } catch (error) {cleanupFailure = {name: error.name, message: error.message};}
    if (raw) {try {raw.close(); databaseClosed = raw.isOpen === false;} catch (error) {cleanupFailure ??= {name: error.name, message: error.message};}}
  }
  const elapsedMilliseconds = performance.now() - began;
  const accepted = !failure && !cleanupFailure && elapsedMilliseconds <= 20000 && fetches === 12 && observations === 12 && binds === 1
    && schemaApplications === 6 && databaseClosed && cases.length === 12 && sqliteApiCalls <= 2000 && objectCount <= 16 && objectBytes <= 1048576
    && connections.length <= 24 && serverCloseAck && serverCloseEvent && !server.listening && sockets.size === 0 && incomingPending === 0 && clientPending === 0;
  return {kind: 'veroxa.package-native-http-proof/v1', accepted, cases, fetches, observations, binds, memoryDatabases: raw ? 1 : 0,
    schemaApplications, tables: schemaApplications === 6 ? 14 : null, sqliteApiCalls, objectCount, objectBytes, databaseClosed,
    tcpConnections: connections.length, socketsRemaining: sockets.size, serverCloseAck, serverCloseEvent, serverListening: server?.listening ?? false,
    incomingPending, clientPending, handlersPending: handlers.size, readers, incomingReaders, elapsedMilliseconds,
    secondaryRollbackFailures, failure: failure ?? null, cleanupFailure: cleanupFailure ?? null, events,
    limitations: ['Synthetic trusted-host binary HTTP only; not HTTP authentication or actual D1/R2.',
      'No Workerd, held22 fixture, custody, official adapter, browser, artifact publication, deployment or readiness qualification.']};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runNativePackageProof(); console.log(JSON.stringify(result)); process.exitCode = result.accepted ? 0 : 1;
}
