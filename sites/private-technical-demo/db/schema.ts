import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, blob, check, primaryKey, uniqueIndex } from 'drizzle-orm/sqlite-core';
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

export const imagePermissions = sqliteTable('demo_image_permissions', {
 session_id: text('session_id').primaryKey().references(()=>sessions.session_id), owner_ref: text('owner_ref').notNull(),
 revision: integer('revision').notNull(), processing: integer('processing').notNull(),
 internal_review: integer('internal_review').notNull(), crop_resize: integer('crop_resize').notNull(),expires_at:integer('expires_at').notNull(),
},t=>[check('image_revision',sql`${t.revision}>0`),check('image_processing',sql`${t.processing} IN (0,1)`),check('image_review',sql`${t.internal_review} IN (0,1)`),check('image_crop',sql`${t.crop_resize} IN (0,1)`),check('image_expiry',sql`${t.expires_at}>0`)]);
export const imageAssessments=sqliteTable('demo_image_assessments',{
 session_id:text('session_id').primaryKey().references(()=>sessions.session_id),owner_ref:text('owner_ref').notNull(),assessment_id:text('assessment_id').notNull().unique(),record:text('record').notNull(),
},t=>[check('assessment_json',sql`json_valid(${t.record})`)]);
export const imagePreviews=sqliteTable('demo_image_previews',{
 session_id:text('session_id').primaryKey().references(()=>sessions.session_id),owner_ref:text('owner_ref').notNull(),preview_id:text('preview_id').notNull().unique(),record:text('record').notNull(),png:blob('png',{mode:'buffer'}).notNull(),
},t=>[check('preview_json',sql`json_valid(${t.record})`),check('preview_png_bound',sql`typeof(${t.png})='blob' AND length(${t.png})>0 AND length(${t.png})<=131072`)]);
export const imageAudit=sqliteTable('demo_image_audit',{
 preview_id:text('preview_id').primaryKey().references(()=>imagePreviews.preview_id),record:text('record').notNull(),
},t=>[check('image_audit_json',sql`json_valid(${t.record})`)]);
export const previewOperations=sqliteTable('demo_preview_operations',{
 owner_ref:text('owner_ref').notNull(),operation_id:text('operation_id').notNull(),payload_digest:text('payload_digest').notNull(),preview_id:text('preview_id').notNull().references(()=>imagePreviews.preview_id),
},t=>[primaryKey({columns:[t.owner_ref,t.operation_id]})]);

// Fixed synthetic reviewer grants are distinct from Site login and real Team authority.
export const humanReviewGrants=sqliteTable('demo_human_review_grants',{
 session_id:text('session_id').primaryKey().references(()=>sessions.session_id),owner_ref:text('owner_ref').notNull(),
 tenant_id:text('tenant_id').notNull(),actor_ref:text('actor_ref').notNull(),revision:integer('revision').notNull(),
 can_read:integer('can_read').notNull(),can_retain:integer('can_retain').notNull(),can_reject:integer('can_reject').notNull(),expires_at:integer('expires_at').notNull(),
},t=>[check('human_grant_revision',sql`${t.revision}>0`),check('human_grant_read',sql`${t.can_read} IN (0,1)`),check('human_grant_retain',sql`${t.can_retain} IN (0,1)`),check('human_grant_reject',sql`${t.can_reject} IN (0,1)`),check('human_grant_expiry',sql`${t.expires_at}>0`)]);
export const humanDecisions=sqliteTable('demo_human_decisions',{
 decision_id:text('decision_id').primaryKey(),owner_ref:text('owner_ref').notNull(),session_id:text('session_id').notNull().references(()=>sessions.session_id),version:integer('version').notNull(),record:text('record').notNull(),
},t=>[uniqueIndex('human_decision_session_version').on(t.session_id,t.version),check('human_decision_version',sql`${t.version}>0`),check('human_decision_json',sql`json_valid(${t.record})`)]);
export const humanAudit=sqliteTable('demo_human_audit',{
 decision_id:text('decision_id').primaryKey().references(()=>humanDecisions.decision_id),record:text('record').notNull(),
},t=>[check('human_audit_json',sql`json_valid(${t.record})`)]);
export const humanOperations=sqliteTable('demo_human_operations',{
 owner_ref:text('owner_ref').notNull(),operation_id:text('operation_id').notNull(),payload_digest:text('payload_digest').notNull(),decision_id:text('decision_id').notNull().references(()=>humanDecisions.decision_id),result:text('result').notNull(),
},t=>[primaryKey({columns:[t.owner_ref,t.operation_id]}),check('human_operation_json',sql`json_valid(${t.result})`)]);
