// SYNTHETIC TEST ONLY. Trusted host case context is not HTTP authentication.
// No effect on import; this file is deliberately excluded from the full check plan.
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createRetainedOwnerTeamEntry, REQUEST_PROFILE as P} from './retained-owner-team-entry.mjs';

export async function runNativeRequestProof() {
  const began = performance.now(), events = [], cases = [], readers = [], connections = [];
  const sockets = new Set(), handlers = new Set(), controllers = new Set();
  let sql, server, entry, active, failure, cleanupFailure, databaseClosed = false;
  let fetches = 0, observations = 0, binds = 0, schemaApplications = 0, sqlOperations = 0;
  let serverCloseAck = false, serverCloseEvent = false, incomingPending = 0, clientPending = 0;
  const event = (kind, data = {}) => {
    assert.ok(events.length < 2048, 'event cap');
    events.push({kind, ...data});
  };
  const within = async (promise, milliseconds, label) => {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(label + '_deadline')), milliseconds);
      })]);
    } finally {clearTimeout(timer);}
  };
  const readBody = async body => {
    assert.ok(body, 'response body required');
    const reader = body.getReader(), record = {pending: false, cancelPending: false, released: false};
    readers.push(record);
    const chunks = []; let size = 0, completed = false;
    try {
      while (true) {
        record.pending = true;
        let part;
        try {part = await reader.read();} finally {record.pending = false;}
        if (part.done) {completed = true; break;}
        size += part.value.byteLength;
        assert.ok(size <= 32768, 'response byte cap');
        chunks.push(Buffer.from(part.value));
      }
      return Buffer.concat(chunks, size);
    } finally {
      if (!completed) {
        record.cancelPending = true;
        try {await reader.cancel('synthetic proof stopping');} finally {record.cancelPending = false;}
      }
      reader.releaseLock(); record.released = true;
    }
  };
  const deadline = setTimeout(() => {
    for (const controller of controllers) controller.abort();
    for (const socket of sockets) socket.destroy();
  }, 15000);
  try {
    // One fresh in-memory schema, never the held LocalD1/all-migrations fixture.
    sql = new DatabaseSync(':memory:');
    sql.exec('PRAGMA foreign_keys=ON');
    sql.exec(readFileSync(new URL('../drizzle/0004_synthetic_owner_requests.sql', import.meta.url), 'utf8'));
    schemaApplications++; assert.equal(schemaApplications, 1);
    const db = {
      withSession(mode) {sqlOperations++; assert.equal(mode, 'first-primary'); return this;},
      prepare(text) {
        sqlOperations++; const statement = {
          sql: text, args: [],
          bind(...args) {sqlOperations++; return {...this, args};},
          async all() {sqlOperations++; return {results: sql.prepare(this.sql).all(...this.args)};},
        };
        return statement;
      },
      async batch(statements) {
        sqlOperations++; sql.exec('BEGIN IMMEDIATE');
        try {
          const results = statements.map(s => sql.prepare(s.sql).run(...s.args));
          sql.exec('COMMIT'); return results;
        } catch (error) {if (sql.isTransaction) sql.exec('ROLLBACK'); throw error;}
      },
    };
    entry = createRetainedOwnerTeamEntry({database: db, now: () => 1000, expiresAt: 2000,
      resolvePrincipal: context => context?.principal});
    server = http.createServer({maxHeaderSize: 8192}, (request, response) => {
      const handle = async () => {
        incomingPending++;
        try {
          assert.ok(++observations <= 8, 'HTTP observation cap');
          const expected = active;
          assert.ok(expected && expected.index === observations, 'unexpected HTTP/case');
          assert.equal(request.headers.host, '127.0.0.1:8794');
          assert.ok(request.rawHeaders.length / 2 <= 64, 'header count');
          assert.ok(request.rawHeaders.reduce((n, value) => n + Buffer.byteLength(value), 0) <= 8192);
          assert.ok(Buffer.byteLength(request.url) <= 2048);
          assert.ok(/^[A-Z]{1,16}$/.test(request.method));
          assert.equal(request.url, expected.path); assert.equal(request.method, expected.method);
          const chunks = []; let size = 0;
          for await (const chunk of request) {
            size += chunk.byteLength; assert.ok(size <= 8192, 'request byte cap'); chunks.push(chunk);
          }
          assert.ok(request.complete, 'incoming request incomplete');
          const body = Buffer.concat(chunks, size).toString('utf8');
          assert.equal(body, expected.body);
          event('http', {index: observations, method: request.method, path: request.url});
          // Context is taken solely from the owned test plan, outside caller Request.
          const headers = new Headers();
          for (let i = 0; i < request.rawHeaders.length; i += 2)
            headers.append(request.rawHeaders[i], request.rawHeaders[i + 1]);
          const projected = new Request(P.origin + request.url, {method: request.method, headers,
            ...(request.method === 'POST' ? {body} : {})});
          const result = await entry.fetch(projected, expected.context);
          const bytes = await readBody(result.body);
          assert.equal(result.status, expected.status);
          response.writeHead(result.status, {'Content-Type': 'application/json', 'Connection': 'close'});
          response.end(bytes);
        } catch (error) {
          failure ??= {name: error.name, message: error.message};
          if (!response.headersSent) response.writeHead(500, {'Connection': 'close'});
          response.end('{"error":"synthetic_fixture_failure"}');
        } finally {incomingPending--;}
      };
      const pending = handle(); handlers.add(pending);
      pending.finally(() => handlers.delete(pending));
    });
    server.maxHeadersCount = 64; server.headersTimeout = 5000;
    server.requestTimeout = 5000; server.timeout = 5000; server.keepAliveTimeout = 1;
    server.on('close', () => {serverCloseEvent = true; event('server_close');});
    server.on('connection', socket => {
      const record = {closed: false}; connections.push(record); sockets.add(socket);
      record.promise = new Promise(resolve => socket.once('close', () => {
        record.closed = true; sockets.delete(socket); resolve();
      }));
      socket.setTimeout(5000, () => socket.destroy());
      if (connections.length > 16) {failure ??= {name: 'Error', message: 'TCP cap'}; socket.destroy();}
    });
    binds++;
    await within(new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(8794, '127.0.0.1', resolve);
    }), 5000, 'bind');
    const owner = Object.freeze({principal: 'owner'}), team = Object.freeze({principal: 'team'});
    const draft = {schema_version: 'veroxa.synthetic-owner-draft/v1', restaurant_label: 'Fictional cafe',
      priority: 'lunch', facts: [{category: 'hours', wording: 'Fictional supplied wording',
        valid_from: '2026-10-11', valid_to: '2026-10-12', source_note: 'Synthetic unverified', status: 'UNCONFIRMED'}]};
    const command = (number, prior) => ({operation_id: '00000000-0000-4000-8000-' + String(number).padStart(12, '0'),
      request_id: prior?.request_id ?? null, expected_version: prior?.version ?? 0, draft});
    const call = async (name, path, context, input, status = 200, spoof = false) => {
      assert.ok(performance.now() - began < 15000, 'main proof deadline');
      assert.ok(++fetches <= 8, 'native fetch cap');
      const body = input === undefined ? '' : JSON.stringify(input), method = input === undefined ? 'GET' : 'POST';
      active = Object.freeze({index: fetches, path, context, method, body, status});
      const before = sqlOperations, controller = new AbortController(); controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 5000); clientPending++;
      try {
        const headers = {'Accept': 'application/json', 'Origin': P.origin, 'X-Demo-Intent': 'synthetic-demo'};
        if (input !== undefined) headers['Content-Type'] = 'application/json';
        if (spoof) headers['oai-authenticated-user-id'] = P.owner;
        const response = await fetch(P.origin + path, {method, headers, ...(input === undefined ? {} : {body}),
          redirect: 'error', credentials: 'omit', signal: controller.signal});
        const bytes = await readBody(response.body);
        assert.equal(response.status, status); assert.equal(failure, undefined);
        if (status === 403) assert.equal(sqlOperations, before, 'denial touched SQL');
        const value = JSON.parse(bytes.toString('utf8'));
        cases.push({name, status, version: value.request?.version ?? null, responseBytes: bytes.length,
          deniedBeforeSQL: status === 403 ? sqlOperations === before : null});
        return value;
      } finally {clearTimeout(timer); controllers.delete(controller); clientPending--; active = undefined;}
    };
    const firstInput = command(1), first = await call('owner_save_v1', '/api/owner-setup', owner, firstInput);
    assert.equal(first.request.version, 1);
    const teamPath = '/api/team-owner-request?request_id=' + first.request.request_id;
    assert.deepEqual((await call('team_read_v1', teamPath, team)).request, first.request);
    assert.deepEqual((await call('team_reload_v1', teamPath, team)).request, first.request);
    const second = await call('owner_update_v2', '/api/owner-setup', owner, command(2, first.request));
    assert.equal(second.request.version, 2); assert.equal(second.request.request_id, first.request.request_id);
    assert.deepEqual((await call('team_current_v2', teamPath, team)).request, second.request);
    const replay = await call('owner_old_operation', '/api/owner-setup?operation_id=' + firstInput.operation_id, owner);
    assert.deepEqual(replay.operation, first.operation); assert.deepEqual(replay.request, second.request);
    await call('unknown_context_spoof_denied', '/api/owner-setup', Object.freeze({principal: 'foreign'}),
      command(3, second.request), 403, true);
    await call('owner_as_team_denied', teamPath, owner, undefined, 403);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM owner_setup_versions').get().n, 2);
    assert.equal(fetches, 8); assert.equal(observations, 8); assert.equal(cases.length, 8);
  } catch (error) {failure ??= {name: error.name, message: error.message};}
  finally {
    clearTimeout(deadline); const cleanupBegan = performance.now();
    try {
      for (const controller of controllers) controller.abort();
      const closeAck = server ? new Promise((resolve, reject) => {
        server.close(error => {if (error) reject(error); else {serverCloseAck = true; resolve();}});
      }) : Promise.resolve();
      if (server) {server.closeIdleConnections(); server.closeAllConnections();}
      for (const socket of sockets) socket.destroy();
      await within(Promise.all([closeAck, ...connections.map(r => r.promise), ...handlers]), 5000, 'cleanup');
      assert.ok(performance.now() - cleanupBegan <= 5000, 'cleanup elapsed');
      assert.equal(incomingPending, 0); assert.equal(clientPending, 0); assert.equal(handlers.size, 0);
      assert.ok(readers.every(r => !r.pending && !r.cancelPending && r.released), 'readers unsettled');
      assert.equal(sockets.size, 0);
      assert.ok(serverCloseAck && serverCloseEvent && !server.listening, 'server closure incomplete');
    } catch (error) {cleanupFailure = {name: error.name, message: error.message};}
    if (sql) {
      try {sql.close(); databaseClosed = true;} catch (error) {cleanupFailure ??= {name: error.name, message: error.message};}
    }
  }
  const elapsedMilliseconds = performance.now() - began;
  const accepted = !failure && !cleanupFailure && elapsedMilliseconds <= 20000 && fetches === 8
    && observations === 8 && binds === 1 && schemaApplications === 1 && databaseClosed
    && cases.length === 8 && connections.length <= 16 && serverCloseAck && serverCloseEvent
    && !server.listening && sockets.size === 0 && incomingPending === 0 && clientPending === 0;
  return {kind: 'veroxa.request-only-native-proof/v1', accepted, cases, fetches, observations, binds,
    memoryDatabases: sql ? 1 : 0, schemaApplications, databaseClosed, elapsedMilliseconds,
    tcpConnections: connections.length, socketsRemaining: sockets.size, serverCloseAck, serverCloseEvent,
    serverListening: server?.listening ?? false, incomingPending, clientPending, handlersPending: handlers.size,
    readers, failure: failure ?? null, cleanupFailure: cleanupFailure ?? null, events,
    limitations: ['Synthetic trusted-host request transport only; not HTTP authentication.',
      'No bridge composite, Workerd/D1, held package, migration, default activation or readiness qualification.']};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runNativeRequestProof();
  console.log(JSON.stringify(result));
  process.exitCode = result.accepted ? 0 : 1;
}
