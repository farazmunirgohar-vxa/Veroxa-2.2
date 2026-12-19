import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {validateOwnerAttachmentHistory} from './owner-requests.mjs';
const services=new WeakSet();
export const isAttachmentService=value=>services.has(value);
const t=createAttachmentTools(),bytes=s=>new TextEncoder().encode(s).length;
const fail=(code,status=503)=>{throw Object.assign(Error('attachment_'+code),{code:'attachment_'+code,status});};
export const ATTACHMENT_LIMITS=Object.freeze({observation:262144,parameters:64,sql:32768});
export function checkAttachmentBounds(observation,sql,params){
 if(typeof observation!=='string'||typeof sql!=='string'||!Array.isArray(params)||bytes(observation)>ATTACHMENT_LIMITS.observation
  ||bytes(sql)>ATTACHMENT_LIMITS.sql||params.length>ATTACHMENT_LIMITS.parameters)fail('unavailable');
}
const req="SELECT request_id FROM owner_setup_requests WHERE tenant_id=?1 AND owner_ref=?2";
// Ordered JSON arrays retain cardinality and raw TEXT; BLOBs have both type and hex.
// Every query and the guarded INSERT use this same expression and captured session.
const sets=[
 ['requests','owner_setup_requests','request_id,tenant_id,owner_ref,created_at','tenant_id=?1 AND owner_ref=?2','request_id'],
 ['versions','owner_setup_versions','request_id,version,operation_id,saved_at,record',`request_id IN (${req})`,'request_id,version'],
 ['operations','owner_setup_operations','tenant_id,owner_ref,operation_id,input_json,request_id,version',`(tenant_id=?1 AND owner_ref=?2) OR request_id IN (${req})`,'tenant_id,owner_ref,operation_id'],
 ['sessions','demo_sessions','session_id,owner_ref,operation_id,payload_digest,fixture_id,r2_key,state,version,created_at,session_record,binding,result','session_id=?3','session_id'],
 ['records','demo_records','kind,record_id,session_id,record','session_id=?3','kind,record_id'],
 ['permissions','demo_image_permissions','session_id,owner_ref,revision,processing,internal_review,crop_resize,expires_at','session_id=?3','session_id'],
 ['assessments','demo_image_assessments','session_id,owner_ref,assessment_id,record','session_id=?3','session_id'],
 ['previews','demo_image_previews','session_id,owner_ref,preview_id,record,png','session_id=?3','session_id'],
 ['audit','demo_image_audit','preview_id,record','preview_id IN (SELECT preview_id FROM demo_image_previews WHERE session_id=?3)','preview_id'],
 ['preview_operations','demo_preview_operations','owner_ref,operation_id,payload_digest,preview_id','preview_id IN (SELECT preview_id FROM demo_image_previews WHERE session_id=?3)','owner_ref,operation_id'],
 ['decisions','demo_decisions','decision_id,owner_ref,session_id,review_id,version,record','session_id=?3','version,decision_id'],
 ['attachments','owner_media_attachments','receipt_id,tenant_id,owner_ref,operation_id,request_id,request_version,association,record',`(tenant_id=?1 AND owner_ref=?2) OR request_id IN (${req})`,'receipt_id'],
];
// A scalar subquery can lose SQLite's JSON subtype. Mark its aggregate as JSON
// at the object boundary so a nested array never becomes quoted text.
const expression='json_object('+sets.map(([key,table,columns,where,order])=>{
 const fields=columns.split(',').flatMap(c=>c==='png'?["'png'",'hex(png)',"'png_type'",'typeof(png)']:["'"+c+"'",c]);
 return `'${key}',json((SELECT json_group_array(json_object(${fields.join(',')})) FROM (SELECT * FROM ${table} WHERE ${where} ORDER BY ${order})))`;
}).join(',')+')';
const select=`SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=262144 THEN snapshot ELSE NULL END AS snapshot FROM (SELECT ${expression} AS snapshot)`;
const insert=`INSERT INTO owner_media_attachments(receipt_id,tenant_id,owner_ref,operation_id,request_id,request_version,association,record)
 SELECT ?5,?1,?2,?6,?7,?8,?9,?10 WHERE (${expression})=?4
 AND ?11>unixepoch() AND ?12>unixepoch() AND ?13>unixepoch()`;
const bind=(db,sql,args)=>db.prepare(sql).bind(...args);
function historyRows(s,scope){
 if(s.requests.length!==1)fail('unavailable');
 const r=s.requests[0],ops=s.operations;
 return s.versions.map(v=>{
  const matches=ops.filter(o=>o.request_id===v.request_id&&o.version===v.version);
  if(matches.length!==1)fail('unavailable');const o=matches[0];
  return {operation_count:ops.filter(o=>o.tenant_id===scope.tenant_id&&o.owner_ref===scope.owner_ref).length,
   binding_id:r.request_id,binding_tenant:r.tenant_id,binding_owner:r.owner_ref,created_at:r.created_at,
   version_request_id:v.request_id,version:v.version,version_operation_id:v.operation_id,saved_at:v.saved_at,record:v.record,
   operation_tenant:o.tenant_id,operation_owner:o.owner_ref,operation_id:o.operation_id,input_json:o.input_json,
   operation_request_id:o.request_id,operation_version:o.version};
 });
}
// Internal factory gets private, invocation-local media capture from index.js.
// It is never a client-selected adapter and emits no reusable grant.
export function createAttachmentService({environment,resolveAttachmentScope,capture,hashBytes,now=()=>Math.floor(Date.now()/1000),issueId=()=>crypto.randomUUID()}={}){
 async function policy(owner,action,previous=null){
  try{
   t.hash(owner);if(typeof resolveAttachmentScope!=='function'||typeof capture!=='function')fail('denied',403);
   const v=await resolveAttachmentScope(Object.freeze({owner_ref:owner}));
   t.exact(v,['kind','owner_ref','tenant_id','actions','expires_at']);
   if(v.kind!=='synthetic_owner_attachment'||v.owner_ref!==owner||!Array.isArray(v.actions)
    ||v.actions.length!==2||v.actions[0]!=='owner-media:read'||v.actions[1]!=='owner-media:attach'||!v.actions.includes(action))fail('denied',403);
   const p={kind:v.kind,owner_ref:owner,tenant_id:t.tenant(v.tenant_id),actions:[...v.actions],expires_at:t.integer(v.expires_at)};
   if(p.expires_at<=now()||(previous&&!t.same(p,previous)))fail('denied',403);return Object.freeze(p);
  }catch{fail('denied',403);}
 }
 async function open(owner,action){
  const p=await policy(owner,action);
  const binding=environment?.DB;
  if(!binding||typeof binding.withSession!=='function')fail('denied',403);
  const db=binding.withSession('first-primary');if(!db?.prepare||!db?.batch)fail('denied',403);
  // Capture the underlying binding once, then make all validators use this session.
  const env={DB:db,BUCKET:environment.BUCKET};
  return {p,db,env,owner};
 }
 async function snapshot(a,id){
  const args=[a.p.tenant_id,a.owner,id];checkAttachmentBounds('',select,args);
  const row=await bind(a.db,select,args).first();if(typeof row?.snapshot!=='string')fail('unavailable');
  checkAttachmentBounds(row.snapshot,select,args);return {raw:row.snapshot,s:JSON.parse(row.snapshot)};
 }
 async function observe(a,id){
  const o=await snapshot(a,id),s=o.s;
  const history=validateOwnerAttachmentHistory(historyRows(s,a.p),a.p);
  if(!history.current||s.operations.length!==s.versions.length)fail('unavailable');
  const c=await capture(a.env,a.owner,id,a.db);
  if(c.db!==a.db||c.scope||c.view.status!=='AVAILABLE'||c.view.binding.tenant_id!==a.p.tenant_id
   ||c.accessEvidence.membership.role==='team_reviewer')fail('denied',403);
  const one=(name)=>{if(s[name].length!==1)fail('unavailable');return s[name][0];};
  if(!t.same(one('sessions'),c.row)||s.records.length!==7)fail('changed',409);
  const sourceSession=JSON.parse(c.row.session_record);
  const operationHash=await hashBytes(t.canonical({owner:a.owner,operation:c.row.operation_id}));
  if(c.row.created_at!==sourceSession.issued_at||c.row.session_id!=='session.'+operationHash.slice(0,48)
   ||c.row.payload_digest!==await hashBytes(t.canonical({sample_id:c.row.fixture_id,content_sha256:c.records.original.content_sha256,byte_length:c.records.original.byte_length})))fail('unavailable');
  const ids={receipt:'receipt_id',intent:null,event:'event_id',result:'result_id',review:'review_id',original:'original_ref_sha256',verified:'verification_ref_sha256'};
  for(const r of s.records){if(!Object.hasOwn(ids,r.kind)||r.session_id!==id||!t.same(JSON.parse(r.record),c.records[r.kind])
    ||r.record_id!==(r.kind==='intent'?c.records.receipt.receipt_id:c.records[r.kind][ids[r.kind]]))fail('changed',409);}
  const p=one('permissions'),pv=one('previews'),assessment=one('assessments'),audit=one('audit');
  if(!t.same(p,JSON.parse(c.preview.evidence.permission))||pv.owner_ref!==a.owner||pv.session_id!==id||pv.preview_id!==c.preview.record.preview_id
   ||!t.same(JSON.parse(pv.record),c.preview.record)||pv.png_type!=='blob'
   ||pv.png!==Array.from(c.preview.png,b=>b.toString(16).padStart(2,'0')).join('').toUpperCase()
   ||assessment.owner_ref!==a.owner||assessment.session_id!==id||assessment.assessment_id!==c.preview.record.assessment_id
   ||assessment.record!==c.preview.evidence.assessment||audit.preview_id!==pv.preview_id||audit.record!==c.preview.evidence.audit)fail('changed',409);
  if(s.decisions.length!==c.sourceView.history.length)fail('changed',409);
  for(const [i,d] of s.decisions.entries())if(d.owner_ref!==a.owner||d.session_id!==id||d.review_id!==c.view.binding.review_id
   ||d.version!==i+1||d.decision_id!==c.sourceView.history[i].decision_id||!t.same(JSON.parse(d.record),c.sourceView.history[i]))fail('changed',409);
  if(s.preview_operations.length!==1)fail('unavailable');
  const op=s.preview_operations[0];
  if(op.owner_ref!==a.owner||op.preview_id!==pv.preview_id||typeof op.operation_id!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(op.operation_id)
   ||op.payload_digest!==await hashBytes(t.canonical({owner:a.owner,binding:c.view.binding,operation_id:op.operation_id,expected_preview_version:0,rules_sha256:c.preview.record.rules_sha256})))fail('unavailable');
  const versions=new Map();for(const {saved} of history.operations.values())versions.set(saved.version,{record:saved,hash:await hashBytes(t.canonical(saved))});
  const receipts=[];
  for(const row of s.attachments){
   const r=t.receipt(JSON.parse(row.record),a.owner),v=versions.get(r.command.request_version);
   if(!v||r.tenant_id!==a.p.tenant_id||r.command.request_id!==v.record.request_id||r.command.request_record_sha256!==v.hash
    ||row.receipt_id!==r.receipt_id||row.tenant_id!==r.tenant_id||row.owner_ref!==a.owner||row.operation_id!==r.command.operation_id
    ||row.request_id!==r.command.request_id||row.request_version!==r.command.request_version||row.association!==t.association(r.command))fail('unavailable');
   if(r.command.binding.session_id===id)checkPins(r.command,c);
   receipts.push(r);
  }
  return {...o,c,p,history,versions,receipts};
 }
 function checkPins(command,c){if(!t.same(command.binding,c.view.binding)||command.original_ref_sha256!==c.view.original.evidence_id||command.preview_id!==c.view.preview.evidence_id)fail('changed',409);}
 function expiry(a,o){const at=now();t.integer(at);if([a.p.expires_at,o.p.expires_at,o.c.accessEvidence.membership.expires_at].some(v=>!Number.isSafeInteger(v)||v<=at))fail('denied',403);}
 async function finalAuthority(a,o,forWrite=false){
  const fresh=await snapshot(a,o.c.view.binding.session_id);if(fresh.raw!==o.raw&&!forWrite)fail('changed',409);
  await policy(a.owner,'owner-media:read',a.p);
  await o.c.recheckAccess();
 }
 const envelope=(owner,receipt,outcome=receipt?'attached':'absent')=>t.envelope({schema_version:t.SCHEMA,synthetic:true,outcome,receipt},owner);
 function find(o,command){
  const prior=o.receipts.find(r=>r.command.operation_id===command.operation_id);
  if(prior){if(!t.same(prior.command,command))fail('operation_conflict',409);return {receipt:prior,outcome:'attached'};}
  const same=o.receipts.find(r=>t.association(r.command)===t.association(command));
  return same?{receipt:same,outcome:'already_attached'}:null;
 }
 async function selectRequest(owner,id){
  t.session(id);const a=await open(owner,'owner-media:read'),o=await observe(a,id),v=o.history.current;
  const command=t.command({operation_id:issueId(),request_id:v.request_id,request_version:v.version,request_record_sha256:o.versions.get(v.version).hash,
   binding:o.c.view.binding,original_ref_sha256:o.c.view.original.evidence_id,preview_id:o.c.view.preview.evidence_id});
  const result={command,label:v.draft.restaurant_label};
  await finalAuthority(a,o);expiry(a,o);return result;
 }
 async function read(owner,query){
  let operation;
  try{t.exact(query,['operation_id']);operation=t.uuid(query.operation_id);}catch{fail('malformed',400);}
  const a=await open(owner,'owner-media:read');
  // Lookup only discovers the session to validate. It is never returned as authority.
  const row=await bind(a.db,'SELECT record FROM owner_media_attachments WHERE tenant_id=? AND owner_ref=? AND operation_id=?',[a.p.tenant_id,owner,operation]).first();
  // Absence cannot establish comparison rights without the selection. Preserve unknown.
  if(!row)fail('unconfirmed',404);
  let command;try{command=t.receipt(JSON.parse(row.record),owner).command;}catch{fail('unavailable');}
  const o=await observe(a,command.binding.session_id),found=find(o,command);
  if(!found||found.outcome!=='attached')fail('unavailable');
  const result=envelope(owner,found.receipt);await finalAuthority(a,o);expiry(a,o);return result;
 }
 async function attach(owner,raw){
  let command;try{command=t.command(raw);}catch{fail('malformed',400);}
  const a=await open(owner,'owner-media:attach');if(command.binding.tenant_id!==a.p.tenant_id)fail('denied',403);
  const o=await observe(a,command.binding.session_id);checkPins(command,o.c);
  const version=o.versions.get(command.request_version);
  if(!version||version.record.request_id!==command.request_id||version.hash!==command.request_record_sha256)fail('changed',409);
  const prior=find(o,command);
  if(prior){const result=envelope(owner,prior.receipt,prior.outcome);await finalAuthority(a,o);expiry(a,o);return result;}
  if(o.history.current.version!==command.request_version)fail('version_conflict',409);
  const receipt=t.receipt({schema_version:t.SCHEMA,receipt_id:issueId(),tenant_id:a.p.tenant_id,owner_ref:owner,recorded_at:now(),command},owner);
  const params=[a.p.tenant_id,owner,command.binding.session_id,o.raw,receipt.receipt_id,command.operation_id,command.request_id,
   command.request_version,t.association(command),t.canonical(receipt),a.p.expires_at,o.c.accessEvidence.membership.expires_at,o.p.expires_at];
  checkAttachmentBounds(o.raw,insert,params);
  await finalAuthority(a,o,true);expiry(a,o);
  // Changed SQL sets cannot insert; a concurrent exact commit is reconciled below.
  // Expiry is evaluated again in this INSERT, never merely in an earlier guard.
  try{await a.db.batch([bind(a.db,insert,params)]);}catch{/* Acknowledgement may be lost: read once, never repeat mutation. */}
  try{
   const after=await observe(a,command.binding.session_id),found=find(after,command);
   if(!found)fail('outcome_unknown');const result=envelope(owner,found.receipt,found.outcome);
   await finalAuthority(a,after);expiry(a,after);return result;
  }catch(error){if(error?.code==='attachment_operation_conflict')throw error;fail('outcome_unknown');}
 }
 const service=Object.freeze({admit:(owner)=>policy(owner,'owner-media:attach'),select:selectRequest,read,attach});
 services.add(service);return service;
}
