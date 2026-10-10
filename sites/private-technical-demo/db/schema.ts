import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, check, primaryKey, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const guards = sqliteTable('demo_guards', {
 token: text('token').primaryKey(),
 ok: integer('ok').notNull(),
}, t => [check('guard_must_pass', sql`${t.ok} = 1`)]);
export const sessions = sqliteTable('demo_sessions', {
 session_id: text('session_id').primaryKey(),
 owner_ref: text('owner_ref').notNull(),
 operation_id: text('operation_id').notNull(),
 payload_digest: text('payload_digest').notNull(),
 fixture_id: text('fixture_id').notNull(),
 r2_key: text('r2_key').notNull(),
 state: text('state').notNull(),
 version: integer('version').notNull(),
 created_at: integer('created_at').notNull(),
 session_record: text('session_record').notNull(),
 binding: text('binding'),
 result: text('result'),
}, t => [
 uniqueIndex('sessions_owner_operation').on(t.owner_ref,t.operation_id),
 uniqueIndex('sessions_r2_key').on(t.r2_key),
 check('sessions_state',sql`${t.state} IN ('PENDING','ACCEPTED')`),
 check('sessions_version',sql`${t.version} > 0`),
 check('sessions_record_json',sql`json_valid(${t.session_record})`),
 check('sessions_binding_json',sql`${t.binding} IS NULL OR json_valid(${t.binding})`),
 check('sessions_result_json',sql`${t.result} IS NULL OR json_valid(${t.result})`),
]);
export const records = sqliteTable('demo_records', {
 kind: text('kind').notNull(),
 record_id: text('record_id').notNull(),
 session_id: text('session_id').notNull().references(()=>sessions.session_id),
 record: text('record').notNull(),
}, t => [primaryKey({columns:[t.kind,t.record_id]}),uniqueIndex('records_kind_session').on(t.kind,t.session_id),check('records_json',sql`json_valid(${t.record})`)]);
export const decisions = sqliteTable('demo_decisions', {
 decision_id: text('decision_id').primaryKey(),
 owner_ref: text('owner_ref').notNull(),
 session_id: text('session_id').notNull().references(()=>sessions.session_id),
 review_id: text('review_id').notNull(),
 version: integer('version').notNull(),
 record: text('record').notNull(),
}, t => [uniqueIndex('decisions_owner_review_version').on(t.owner_ref,t.review_id,t.version),check('decisions_version',sql`${t.version} > 0`),check('decisions_json',sql`json_valid(${t.record})`)]);
export const decisionOperations = sqliteTable('demo_decision_operations', {
 owner_ref: text('owner_ref').notNull(),
 operation_id: text('operation_id').notNull(),
 payload_digest: text('payload_digest').notNull(),
 decision_id: text('decision_id').notNull().references(()=>decisions.decision_id),
}, t => [primaryKey({columns:[t.owner_ref,t.operation_id]})]);
