import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
// Explicit local contract emulators. These do not establish hosted D1/R2 behavior.
export class LocalD1 {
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
export class LocalR2 {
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
export function environment(t) { const env = {DB: new LocalD1(), BUCKET: new LocalR2()}; t.after(() => env.DB.db.close()); return env; }
