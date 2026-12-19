import {draftTools} from './onboarding-draft.mjs';
import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {validateOwnerAttachmentHistory} from './owner-requests.mjs';
import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {createComparisonTools} from './media-comparison.mjs';
import {createTeamPackageTools} from './team-package-contract.mjs';
const owners=createOwnerRequestTools(draftTools),a=createAttachmentTools(),c=createComparisonTools(),t=createTeamPackageTools(owners,a,c);
const services=new WeakSet();
export const isTeamPackageService=value=>services.has(value);
export const TEAM_PACKAGE_LIMITS=Object.freeze({observation_bytes:262144,request_versions:32,receipts:16});
const fail=(code,status=503)=>{throw Object.assign(Error('team_package_'+code),{code:'team_package_'+code,status});};
const requests='SELECT request_id FROM owner_setup_requests WHERE tenant_id=?1 AND owner_ref=?2';
const sets=[
 ['requests','owner_setup_requests','request_id,tenant_id,owner_ref,created_at','tenant_id=?1 AND owner_ref=?2','request_id'],
 ['versions','owner_setup_versions','request_id,version,operation_id,saved_at,record',`request_id IN (${requests})`,'request_id,version'],
 ['operations','owner_setup_operations','tenant_id,owner_ref,operation_id,input_json,request_id,version',`(tenant_id=?1 AND owner_ref=?2) OR request_id IN (${requests})`,'tenant_id,owner_ref,operation_id'],
 ['attachments','owner_media_attachments','receipt_id,tenant_id,owner_ref,operation_id,request_id,request_version,association,record',`(tenant_id=?1 AND owner_ref=?2) OR request_id IN (${requests})`,'receipt_id'],
];
// A scalar subquery can lose SQLite's JSON subtype. Mark its aggregate as JSON
// at the object boundary so a nested array never becomes quoted text.
const expression='json_object('+sets.map(([key,table,cols,where,order])=>`'${key}',json((SELECT json_group_array(json_object(${cols.split(',').flatMap(col=>["'"+col+"'",col]).join(',')})) FROM (SELECT * FROM ${table} WHERE ${where} ORDER BY ${order})))`).join(',')+')';
const sql=`SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=262144 THEN snapshot ELSE NULL END AS snapshot FROM (SELECT ${expression} AS snapshot)`;
// Trusted construction supplies the private Team-only capture and final authority hooks.
// Public methods expose no Owner mutation, media bytes, authority, or reusable admission.
export function createTeamPackageReadService({environment,resolveTeamScope,capture,authorize,checkExpiry,hashBytes,now=()=>Math.floor(Date.now()/1000)}={}){
 async function scope(team,previous=null){
  try{
   owners.ownerRef(team);
   if(![resolveTeamScope,capture,authorize,checkExpiry,hashBytes,now].every(fn=>typeof fn==='function'))fail('denied',403);
   const grant=await resolveTeamScope(Object.freeze({team_ref:team}));
   owners.exact(grant,['kind','team_ref','tenant_id','owner_ref']);
   if(grant.kind!=='synthetic_team_reader'||grant.team_ref!==team||owners.ownerRef(grant.owner_ref)===team)fail('denied',403);
   const result=Object.freeze({tenant_id:owners.tenant(grant.tenant_id),owner_ref:grant.owner_ref});
   if(previous&&!a.same(result,previous))fail('denied',403);return result;
  }catch{fail('denied',403);}
 }
 async function snapshot(db,bound){
  const row=await db.prepare(sql).bind(bound.tenant_id,bound.owner_ref).first();
  if(typeof row?.snapshot!=='string'||new TextEncoder().encode(row.snapshot).length>TEAM_PACKAGE_LIMITS.observation_bytes)fail('unavailable');
  const data=JSON.parse(row.snapshot);a.exact(data,['requests','versions','operations','attachments']);
  if(sets.some(([key])=>!Array.isArray(data[key]))||data.requests.length>1
   ||data.versions.length>TEAM_PACKAGE_LIMITS.request_versions||data.attachments.length>TEAM_PACKAGE_LIMITS.receipts)fail('unavailable');
  if(!data.requests.length){
   if(data.versions.length||data.operations.length||data.attachments.length)fail('unavailable');
   return {raw:row.snapshot,data,history:{current:null,operations:new Map()}};
  }
  const r=data.requests[0];
  if(!data.versions.length||data.operations.length!==data.versions.length)fail('unavailable');
  const rows=data.versions.map(v=>{
   const matching=data.operations.filter(o=>o.request_id===v.request_id&&o.version===v.version);
   if(matching.length!==1)fail('unavailable');const o=matching[0];
   return {operation_count:data.operations.length,binding_id:r.request_id,binding_tenant:r.tenant_id,binding_owner:r.owner_ref,created_at:r.created_at,
    version_request_id:v.request_id,version:v.version,version_operation_id:v.operation_id,saved_at:v.saved_at,record:v.record,
    operation_tenant:o.tenant_id,operation_owner:o.owner_ref,operation_id:o.operation_id,input_json:o.input_json,operation_request_id:o.request_id,operation_version:o.version};
  });
  return {raw:row.snapshot,data,history:validateOwnerAttachmentHistory(rows,bound)};
 }
 async function read(team,query){
  try{a.exact(query,['request_id']);a.uuid(query.request_id);}catch{fail('malformed',400);}
  const bound=await scope(team);let db;
  try{
   if(typeof environment?.DB?.withSession!=='function')fail('denied',403);
   db=environment.DB.withSession('first-primary');if(typeof db?.prepare!=='function')fail('denied',403);
  }catch{fail('denied',403);}
  try{
   const before=await snapshot(db,bound),request=before.history.current;
   if(!request||request.request_id!==query.request_id)fail('not_found',404);
   const versions=new Map();
   for(const {saved} of before.history.operations.values())versions.set(saved.version,{record:saved,hash:await hashBytes(a.canonical(saved))});
   const captures=new Map(),items=[];
   for(const row of before.data.attachments){
    const receipt=a.receipt(JSON.parse(row.record),bound.owner_ref),command=receipt.command,version=versions.get(command.request_version);
    if(!version||receipt.tenant_id!==bound.tenant_id||command.request_id!==request.request_id||command.request_record_sha256!==version.hash
     ||row.receipt_id!==receipt.receipt_id||row.tenant_id!==bound.tenant_id||row.owner_ref!==bound.owner_ref||row.operation_id!==command.operation_id
     ||row.request_id!==command.request_id||row.request_version!==command.request_version||row.association!==a.association(command))fail('unavailable');
    let media=captures.get(command.binding.session_id);
    if(!media){media=await capture(environment,team,command.binding.session_id,db);captures.set(command.binding.session_id,media);}
    if(media.db!==db||!media.scope||media.scope.assignment.record.source_owner_ref_sha256!==bound.owner_ref)fail('denied',403);
    items.push({receipt,request_version_record:version.record,request_record_sha256:version.hash,
     state:command.request_version===request.version?'CURRENT_VERSION':'HISTORICAL_VERSION',media:media.response});
   }
   const result=t.envelope({schema_version:t.SCHEMA,synthetic:true,team_ref:team,scope:bound,request,request_record_sha256:versions.get(request.version).hash,
    attachments:items,current_attachment_state:items.some(item=>item.state==='CURRENT_VERSION')?'ATTACHED_TO_CURRENT_VERSION':'NONE_FOR_CURRENT_VERSION',metadata_only:true},team,bound,query.request_id);
   // Re-observe every media source, retaining the original immutable receipt pins.
   // A later session or permission mutation must not return earlier provenance.
   const fingerprint=media=>a.canonical({row:media.row,records:media.records,view:media.view,response:media.response,
    access:media.accessEvidence,preview:media.preview?.evidence});
   for(const [id,media] of captures){
    const fresh=await capture(environment,team,id,db);
    if(fresh.db!==db||fingerprint(fresh)!==fingerprint(media))fail('changed',409);
   }
   // Complete all storage observations before the final sequential authority pass.
   if((await snapshot(db,bound)).raw!==before.raw)fail('changed',409);
   await scope(team,bound);
   const observations=[];
   for(const media of captures.values())observations.push(await authorize(media));
   // Synchronous expiry occurs in this decision-making continuation, immediately before return.
   const at=now();a.integer(at);
   for(const media of captures.values())if(media.preview.evidence.permission&&JSON.parse(media.preview.evidence.permission).expires_at<=at)fail('denied',403);
   for(const observed of observations)checkExpiry(observed);
   return result;
  }catch(error){
   if(/^team_package_(denied|not_found|changed)$/.test(error?.code))throw error;
   if(error?.code==='comparison_denied'||error?.status===403)fail('denied',403);
   fail('unavailable');
  }
 }
 const service=Object.freeze({read});services.add(service);return service;
}
