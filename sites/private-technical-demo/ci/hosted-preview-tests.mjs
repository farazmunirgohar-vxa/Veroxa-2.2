import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import worker, {FIXTURES, bytesOf, hashBytes, upload, current, processPreview, readPreview} from '../worker/index.js';

// Explicit local contract emulators. These do not establish hosted D1/R2 behavior.
class LocalD1 {
 constructor() {
  this.db = new DatabaseSync(':memory:');
  this.db.function('unixepoch', () => Math.floor(Date.now()/1000));
  this.db.exec('PRAGMA foreign_keys = ON');
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
  for (const entry of journal.entries) this.db.exec(readFileSync(new URL('../drizzle/'+entry.tag+'.sql', import.meta.url), 'utf8'));
  this.failAt = null; this.loseAck = false; this.beforeBatch = null; this.lastBatch = [];
 }
 prepare(sql) {
  const prepare = () => this.db.prepare(sql);
  return {sql, args: [], bind(...args) { return {...this, args: args.map(a => Array.isArray(a) ? new Uint8Array(a) : a)}; },
   async first() { return prepare().get(...this.args) ?? null; },
   async all() { return {results: prepare().all(...this.args)}; }};
 }
 withSession(mode) { assert.equal(mode, 'first-primary'); return this; }
 async batch(statements) {
  if (this.beforeBatch) { const hook = this.beforeBatch; this.beforeBatch = null; await hook(statements); }
  this.lastBatch = statements;
  this.db.exec('BEGIN IMMEDIATE');
  try {
   const result = statements.map((s, i) => {
    if (this.failAt === i) { this.failAt = null; throw Error('injected SQL failure'); }
    return this.db.prepare(s.sql).run(...s.args);
   });
   this.db.exec('COMMIT');
   if (this.loseAck) { this.loseAck = false; throw Error('lost acknowledgement'); }
   return result;
  } catch (error) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw error; }
 }
}
class LocalR2 {
 constructor() { this.objects = new Map(); this.puts = 0; this.reads = 0; this.afterGet = null; }
 async put(key, bytes, options) {
  this.puts++;
  assert.equal(options.onlyIf.get('If-None-Match'), '*');
  assert.equal(options.sha256, createHash('sha256').update(bytes).digest('hex'));
  if (this.objects.has(key)) return null;
  const result = {bytes: new Uint8Array(bytes), version: 'local-'+this.puts, etag: 'etag-'+this.puts, httpMetadata: options.httpMetadata};
  this.objects.set(key, result); return result;
 }
 async get(key) {
  this.reads++;
  const value = this.objects.get(key);
  const result = value ? {...value, size: value.bytes.length, body: new Blob([value.bytes]).stream()} : null;
  if (this.afterGet) { const hook = this.afterGet; this.afterGet = null; await hook(); }
  return result;
 }
}
const owner = await hashBytes('preview-owner');
const otherOwner = await hashBytes('preview-other-owner');
const outputTables = ['demo_image_assessments', 'demo_image_previews', 'demo_preview_operations', 'demo_image_audit'];
const count = (env, table) => env.DB.db.prepare('SELECT count(*) AS n FROM '+table).get().n;
function environment(t) { const env = {DB: new LocalD1(), BUCKET: new LocalR2()}; t.after(() => env.DB.db.close()); return env; }
function imageFixtures() { const images = FIXTURES.filter(f => f.width); assert.ok(images.length >= 2, 'JPEG and alpha PNG fixtures must be bundled'); return images; }
async function setup(t, selected = imageFixtures()[0]) {
 const env = environment(t);
 const uploaded = await upload(env, owner, 'preview.upload.0001', selected.id, bytesOf(selected));
 return {env, selected, binding: uploaded.binding, input: {binding: uploaded.binding, operation_id: 'preview.operation.0001', expected_preview_version: 0}};
}
function noOutputs(env) { for (const table of outputTables) assert.equal(count(env, table), 0, table+' must be empty'); }
function noDerivatives(env) { for (const table of outputTables.slice(1)) assert.equal(count(env, table), 0, table+' must be empty'); }
function oneOutput(env) { for (const table of outputTables) assert.equal(count(env, table), 1, table+' must contain exactly one row'); }
function permissions(env, sql, binding) { env.DB.db.prepare('UPDATE demo_image_permissions SET '+sql+' WHERE session_id=?').run(binding.session_id); }
function corruptRecord(env, table, mutate) {
 // Fault injection only: remove UPDATE triggers to simulate compromised persisted bytes.
 // No production caller gets this ability, and tests separately verify append-only triggers.
 const triggers = env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name=?").all(table);
 for (const {name} of triggers) env.DB.db.exec('DROP TRIGGER "'+name.replaceAll('"', '""')+'"');
 const stored = env.DB.db.prepare('SELECT record FROM '+table).get();
 const record = JSON.parse(stored.record); mutate(record);
 env.DB.db.prepare('UPDATE '+table+' SET record=?').run(JSON.stringify(record));
}
const send = (env, path, {auth=true, user='preview-owner', method='GET', body, headers={}}={}) => worker.fetch(new Request('https://private.example'+path, {method, headers: {...(auth ? {'oai-authenticated-user-id':user} : {}), ...(method==='POST' ? {Origin:'https://private.example','X-Demo-Intent':'synthetic-demo','Content-Type':'application/json'} : {}), ...headers}, body}), env);

for (const index of imageFixtures().keys()) test('bundled image '+imageFixtures()[index].id+' produces a real, hashed private PNG with one atomic record chain', async t => {
 const {env, selected, binding, input} = await setup(t, imageFixtures()[index]);
 const beforePuts = env.BUCKET.puts;
 const result = await processPreview(env, owner, input);
 assert.equal(result.version, 1); assert.equal(result.idempotent, false);
 assert.match(result.preview_id, /^[0-9a-f]{64}$/); assert.match(result.assessment_id, /^[0-9a-f]{64}$/);
 assert.ok(result.width > 0 && result.height > 0);
 assert.ok(result.width <= selected.width && result.height <= selected.height);
 const read = await readPreview(env, owner, binding);
 const png = new Uint8Array(read.png);
 assert.deepEqual([...png.slice(0, 8)], [137,80,78,71,13,10,26,10]);
 const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
 assert.equal(view.getUint32(16), result.width); assert.equal(view.getUint32(20), result.height);
 assert.equal(await hashBytes(png), result.content_sha256);
 assert.ok(read.record); oneOutput(env);
 assert.equal(env.BUCKET.puts, beforePuts, 'private preview must not create a public object');
 assert.equal((await current(env, owner, binding)).view.publication_approval, 'NOT_GRANTED');
});

test('old arbitrary-byte fixtures cannot enter image preview processing', async t => {
 for (const selected of FIXTURES.filter(f => !f.width)) {
  const env = environment(t), uploaded = await upload(env, owner, 'legacy.upload.0001', selected.id, bytesOf(selected));
  await assert.rejects(processPreview(env, owner, {binding: uploaded.binding, operation_id:'legacy.preview.0001', expected_preview_version:0}));
  noOutputs(env);
 }
});
test('owner and full source binding gate both creation and private reads', async t => {
 const {env, binding, input} = await setup(t);
 await assert.rejects(processPreview(env, otherOwner, input)); noOutputs(env);
 await assert.rejects(processPreview(env, owner, {...input, binding:{...binding, review_id:'0'.repeat(64)}})); noOutputs(env);
 await processPreview(env, owner, input);
 await assert.rejects(readPreview(env, otherOwner, binding));
 await assert.rejects(readPreview(env, owner, {...binding, review_id:'0'.repeat(64)}));
});
for (const flag of ['processing', 'internal_review', 'crop_resize']) test('revoked '+flag+' permission blocks processing and existing preview reads', async t => {
 const {env, binding, input} = await setup(t);
 permissions(env, flag+'=0', binding);
 await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
 permissions(env, flag+'=1', binding);
 await processPreview(env, owner, input);
 permissions(env, flag+'=0, revision=revision+1', binding);
 await assert.rejects(readPreview(env, owner, binding));
 await assert.rejects(processPreview(env, owner, input)); oneOutput(env);
});
test('expired permissions fail before materializing a preview', async t => {
 const {env, binding, input} = await setup(t);
 permissions(env, 'expires_at=unixepoch()-1', binding);
 await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
});
test('rights revocation while awaiting R2 read is observed before commit', async t => {
 const {env, binding, input} = await setup(t);
 env.BUCKET.afterGet = async () => permissions(env, 'processing=0, revision=revision+1', binding);
 await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
});
for (const change of ['processing=0, revision=revision+1', 'revision=revision+1', 'expires_at=unixepoch()-1']) test('atomic SQL guard prevents late rights change: '+change, async t => {
 const {env, binding, input} = await setup(t);
 env.DB.beforeBatch = async () => permissions(env, change, binding);
 await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
 assert.equal(count(env, 'demo_guards'), 0);
});
test('R2 replacement with identical bytes blocks processing and delivery', async t => {
 const {env, binding, input} = await setup(t);
 const object = env.BUCKET.objects.values().next().value;
 const version = object.version; object.version = 'replaced-object';
 await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
 object.version = version; await processPreview(env, owner, input);
 object.version = 'replaced-after-preview';
 await assert.rejects(readPreview(env, owner, binding));
});
test('R2 replacement during awaited work cannot produce a valid preview', async t => {
 const {env, input} = await setup(t);
 env.BUCKET.afterGet = async () => { env.BUCKET.objects.values().next().value.version='replaced-during-read'; };
 await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
});
test('assessment bound to an older rights revision cannot be served or replayed', async t => {
 const {env, binding, input} = await setup(t);
 await processPreview(env, owner, input);
 permissions(env, 'revision=revision+1', binding);
 await assert.rejects(readPreview(env, owner, binding));
 await assert.rejects(processPreview(env, owner, input)); oneOutput(env);
});
test('modified persisted assessment fails closed on read and exact operation replay', async t => {
 const {env, binding, input} = await setup(t);
 await processPreview(env, owner, input);
 corruptRecord(env, 'demo_image_assessments', record => { record.untrusted_extra='tampered'; });
 await assert.rejects(readPreview(env, owner, binding));
 await assert.rejects(processPreview(env, owner, input));
});
test('same-key exact replay returns the stored output; changed payload conflicts', async t => {
 const {env, input} = await setup(t);
 const first = await processPreview(env, owner, input), replay = await processPreview(env, owner, input);
 assert.equal(replay.idempotent, true); assert.equal(replay.preview_id, first.preview_id); assert.equal(replay.assessment_id, first.assessment_id);
 await assert.rejects(processPreview(env, owner, {...input, expected_preview_version:1}));
 await assert.rejects(processPreview(env, owner, {...input, operation_id:'preview.operation.0002'})); oneOutput(env);
});
test('client permission or transformation authority is rejected by exact input schema', async t => {
 const {env, input} = await setup(t);
 for (const extra of [{processing:true}, {rights:{processing:true}}, {width:1}, {assessment_id:'0'.repeat(64)}]) {
  await assert.rejects(processPreview(env, owner, {...input, ...extra})); noOutputs(env);
 }
});
test('committed preview survives lost acknowledgement with exact replay reconciliation', async t => {
 const {env, input} = await setup(t);
 const losePreviewAck = async statements => { if (statements.some(s => /INSERT INTO demo_image_previews/.test(s.sql))) env.DB.loseAck=true; else env.DB.beforeBatch=losePreviewAck; };
 env.DB.beforeBatch=losePreviewAck;
 const result = await processPreview(env, owner, input);
 assert.equal(result.idempotent, true); oneOutput(env);
 assert.equal((await processPreview(env, owner, input)).preview_id, result.preview_id);
});
test('each assessment SQL fault leaves no partial assessment or derivative', async t => {
 for (let index=0; index<3; index++) {
  const {env, input} = await setup(t); env.DB.failAt=index;
  await assert.rejects(processPreview(env, owner, input)); noOutputs(env);
  assert.equal(count(env, 'demo_guards'), 0);
  await processPreview(env, owner, input); oneOutput(env);
 }
});
test('every derivative SQL fault rolls back preview, operation and audit atomically', async t => {
 const baseline = await setup(t); await processPreview(baseline.env, owner, baseline.input);
 const statementCount = baseline.env.DB.lastBatch.length;
 assert.ok(statementCount >= 4);
 for (let index=0; index<statementCount; index++) {
  const {env, input} = await setup(t);
  const armPreviewFault=async statements => {
   if (statements.some(s => /INSERT INTO demo_image_previews/.test(s.sql))) env.DB.failAt=index;
   else env.DB.beforeBatch=armPreviewFault;
  };
  env.DB.beforeBatch=armPreviewFault;
  await assert.rejects(processPreview(env, owner, input), undefined, 'fault '+index);
  noDerivatives(env); assert.equal(count(env, 'demo_image_assessments'), 1);
  assert.equal(count(env, 'demo_guards'), 0);
  await processPreview(env, owner, input); oneOutput(env);
 }
});
test('assessment, preview, operation and audit records are append-only', async t => {
 const {env, input} = await setup(t); await processPreview(env, owner, input);
 for (const table of outputTables) {
  assert.throws(() => env.DB.db.exec('DELETE FROM '+table), /immutable|append|denied/i);
  const column = table==='demo_preview_operations' ? 'payload_digest' : 'record';
  assert.throws(() => env.DB.db.exec('UPDATE '+table+' SET '+column+'='+column), /immutable|append|denied/i);
 }
 oneOutput(env);
});

for (const change of ['processing=0, revision=revision+1', 'revision=revision+1', 'expires_at=unixepoch()-1']) test('derivative commit guard observes late rights change: '+change, async t => {
 const {env, binding, input} = await setup(t);
 const mutateAtPreview = async statements => {
  if (statements.some(s => /INSERT INTO demo_image_previews/.test(s.sql))) permissions(env, change, binding);
  else env.DB.beforeBatch=mutateAtPreview;
 };
 env.DB.beforeBatch=mutateAtPreview;
 await assert.rejects(processPreview(env, owner, input)); noDerivatives(env);
 assert.equal(count(env, 'demo_image_assessments'), 1); assert.equal(count(env, 'demo_guards'), 0);
});
test('HTTP preview creation and GET enforce visitor identity and private no-store delivery', async t => {
 const {env, binding, input} = await setup(t);
 const path='/api/preview?session='+binding.session_id;
 let response=await send(env, '/api/preview', {method:'POST', body:JSON.stringify(input)});
 assert.equal(response.status, 200); const result=await response.json();
 response=await send(env, path);
 assert.equal(response.status, 200); assert.match(response.headers.get('Content-Type'), /^image\/png/);
 assert.match(response.headers.get('Cache-Control'), /no-store/);
 assert.equal(await hashBytes(new Uint8Array(await response.arrayBuffer())), result.content_sha256);
 for (const options of [{auth:false}, {auth:false, headers:{'OAI-Sites-Authorization':'Bearer service-token'}}, {user:'preview-other-owner'}]) {
  response=await send(env, path, options); assert.ok(response.status>=400);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.doesNotMatch(response.headers.get('Content-Type')??'', /^image\/png/);
 }
 permissions(env, 'processing=0, revision=revision+1', binding);
 response=await send(env, path); assert.ok(response.status>=400);
 assert.match(response.headers.get('Cache-Control'), /no-store/);
});
test('HTTP preview rejects absent visitor identity and cross-origin creation', async t => {
 const {env, input} = await setup(t);
 for (const options of [{auth:false}, {headers:{Origin:'https://attacker.example'}}]) {
  const response=await send(env, '/api/preview', {...options, method:'POST', body:JSON.stringify(input)});
  assert.ok(response.status>=400); noOutputs(env);
 }
});

test('same operation key with a different valid source binding conflicts', async t => {
 const {env, input} = await setup(t);
 await processPreview(env, owner, input);
 const second = imageFixtures()[1];
 const uploaded = await upload(env, owner, 'preview.upload.0002', second.id, bytesOf(second));
 await assert.rejects(processPreview(env, owner, {...input, binding:uploaded.binding}), /replay_conflict/);
 oneOutput(env);
});
test('concurrent exact preview retries converge to one immutable derivative', async t => {
 const {env, input} = await setup(t);
 const results=await Promise.all([processPreview(env, owner, input), processPreview(env, owner, input)]);
 assert.equal(results[0].preview_id, results[1].preview_id); oneOutput(env);
});
test('assessment mutation at derivative transaction boundary prevents derivative commit', async t => {
 const {env, input} = await setup(t);
 const mutateAtPreview=async statements => {
  if (statements.some(s => /INSERT INTO demo_image_previews/.test(s.sql))) {
   corruptRecord(env, 'demo_image_assessments', record => { record.width++; });
  } else env.DB.beforeBatch=mutateAtPreview;
 };
 env.DB.beforeBatch=mutateAtPreview;
 await assert.rejects(processPreview(env, owner, input)); noDerivatives(env);
 assert.equal(count(env, 'demo_image_assessments'), 1); assert.equal(count(env, 'demo_guards'), 0);
});
test('persisted PNG byte corruption prevents read and idempotent replay', async t => {
 const {env, binding, input} = await setup(t);
 await processPreview(env, owner, input);
 // Deliberately corrupt storage below the append-only API for read-integrity testing.
 const triggers=env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='demo_image_previews'").all();
 for (const {name} of triggers) env.DB.db.exec('DROP TRIGGER "'+name.replaceAll('"', '""')+'"');
 const row=env.DB.db.prepare('SELECT png FROM demo_image_previews').get();
 const png=new Uint8Array(row.png); png[png.length-1]^=1;
 env.DB.db.prepare('UPDATE demo_image_previews SET png=?').run(png);
 await assert.rejects(readPreview(env, owner, binding), /preview_blob_mismatch/);
 await assert.rejects(processPreview(env, owner, input), /preview_blob_mismatch/);
});
test('rights revoked during private GET cannot escape its final authority recheck', async t => {
 const {env, binding, input} = await setup(t);
 await processPreview(env, owner, input);
 env.BUCKET.afterGet=async () => permissions(env, 'internal_review=0, revision=revision+1', binding);
 await assert.rejects(readPreview(env, owner, binding)); oneOutput(env);
});
