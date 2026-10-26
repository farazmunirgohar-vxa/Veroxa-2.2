import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
const a=createAttachmentTools();
export const DECISION_LIMITS=Object.freeze({reason_points:2000,reason_bytes:4000,body_bytes:8192,history_records:64,history_bytes:524288});
export const DECISION_SCHEMA='veroxa.synthetic-team-technical-review/v1';
export const REVIEW_KIND='CANONICAL_EVIDENCE_LINKS';
export const ACTIONS=Object.freeze(['TECHNICAL_REVIEW_ACCEPT','TECHNICAL_REVIEW_REJECT']);
export const LABELS=Object.freeze({business_truth:'UNCONFIRMED',content_review:'NOT_PERFORMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'});
export const canonical=a.canonical;
export const same=a.same;
export function target(value){
 a.exact(value,['request_id','request_version','request_record_sha256','receipt_id','receipt_record_sha256','original_ref_sha256','preview_id']);
 return {request_id:a.uuid(value.request_id),request_version:a.integer(value.request_version),request_record_sha256:a.hash(value.request_record_sha256),
  receipt_id:a.uuid(value.receipt_id),receipt_record_sha256:a.hash(value.receipt_record_sha256),original_ref_sha256:a.hash(value.original_ref_sha256),preview_id:a.hash(value.preview_id)};
}
export function command(value){
 a.exact(value,['operation_id','expected_version','target','review_kind','action','reason']);
 if(!Number.isSafeInteger(value.expected_version)||value.expected_version<0||value.expected_version>=DECISION_LIMITS.history_records
  ||value.review_kind!==REVIEW_KIND||!ACTIONS.includes(value.action)||typeof value.reason!=='string')throw Error('Invalid technical review command');
 const reason=value.reason.trim();
 if(!reason||reason!==value.reason||[...reason].length>DECISION_LIMITS.reason_points||new TextEncoder().encode(reason).length>DECISION_LIMITS.reason_bytes
  ||/[\u0000-\u001f\u007f]/u.test(reason))throw Error('Invalid technical review reason');
 const result={operation_id:a.uuid(value.operation_id),expected_version:value.expected_version,target:target(value.target),review_kind:REVIEW_KIND,action:value.action,reason};
 if(new TextEncoder().encode(canonical(result)).length>DECISION_LIMITS.body_bytes)throw Error('Oversized technical review command');
 return result;
}
export function query(value){
 a.exact(value,['request_id','receipt_id','operation_id']);
 return {request_id:a.uuid(value.request_id),receipt_id:a.uuid(value.receipt_id),operation_id:value.operation_id===null?null:a.uuid(value.operation_id)};
}
export function decision(value){
 a.exact(value,['schema_version','decision_id','tenant_id','owner_ref','team_ref','target_sha256','version','previous_decision_id','saved_at','command',...Object.keys(LABELS)]);
 if(value.schema_version!==DECISION_SCHEMA||Object.entries(LABELS).some(([k,v])=>value[k]!==v))throw Error('Invalid technical review record');
 const c=command(value.command),version=a.integer(value.version);
 if(version!==c.expected_version+1||version>DECISION_LIMITS.history_records||(version===1)!==(value.previous_decision_id===null))throw Error('Invalid technical review sequence');
 return {schema_version:DECISION_SCHEMA,decision_id:a.uuid(value.decision_id),tenant_id:a.tenant(value.tenant_id),owner_ref:a.hash(value.owner_ref),team_ref:a.hash(value.team_ref),
  target_sha256:a.hash(value.target_sha256),version,previous_decision_id:value.previous_decision_id===null?null:a.uuid(value.previous_decision_id),saved_at:a.integer(value.saved_at),command:c,...LABELS};
}
