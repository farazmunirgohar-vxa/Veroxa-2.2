import {createComparisonTools} from './media-comparison.mjs';

// A synthetic, exact-source read contract. It issues no membership or assignment.
// Only trusted construction may supply resolvers; their records are not client input.
export function createTeamMediaReadAccess(h, resolvers = {}) {
 const {snapshot,freeze,canonical,hashBytes,fail}=h,tools=createComparisonTools();
 const {resolvePrincipal,resolveAssignment,resolveObject,now}=resolvers;
 const denied=()=>fail('comparison_denied',403);
 const eligible=[resolvePrincipal,resolveAssignment,resolveObject,now].every(f=>typeof f==='function');
 const observations=new WeakSet();
 // Synchronous: the service invokes this again in its decision-making continuation.
 // This tests time only. It is not a coherent provider snapshot or revocation fence.
 function checkExpiry(observed){
  try{
   if(!observations.has(observed))denied();
   const at=now();
   if(!Number.isSafeInteger(at)||at<1||observed.assignment.expires_at<=at)denied();
  }catch{denied();}
 }
 async function resolve(context,id,previous=null) {
  try{
   if(!eligible)denied();
   const reader=tools.hash(context.reader_ref_sha256);tools.session(id);
   const target=Object.freeze({reader_ref_sha256:reader,session_id:id});
   async function readAuthority(){
    const principal=freeze(snapshot(await resolvePrincipal(target)));
    tools.exact(principal,['kind','ref_sha256']);
    if(principal.kind!=='human'||principal.ref_sha256!==reader)denied();
    const assignment=freeze(snapshot(await resolveAssignment(target)));
    tools.exact(assignment,['record','status','current_version','expires_at']);
    const record=tools.assignment(assignment.record,reader,id);
    const {assignment_ref_sha256,...payload}=record;
    if(await hashBytes(canonical(payload))!==assignment_ref_sha256||assignment.status!=='active'
     ||assignment.current_version!==record.assignment_version||!Number.isSafeInteger(assignment.expires_at)||assignment.expires_at<1)denied();
    return {principal,assignment};
   }
   const authority=await readAuthority(),record=authority.assignment.record;
   const objectTarget=freeze({...target,source_owner_ref_sha256:record.source_owner_ref_sha256,binding:record.binding});
   async function readObject(){
    const object=freeze(snapshot(await resolveObject(objectTarget)));
    tools.exact(object,['tenant_id','owner_ref_sha256','binding','original_ref_sha256','preview_id']);
    if(object.tenant_id!==record.tenant_id||object.owner_ref_sha256!==record.source_owner_ref_sha256
     ||canonical(object.binding)!==canonical(record.binding)||object.original_ref_sha256!==record.original_ref_sha256
     ||object.preview_id!==record.preview_id)denied();
    return object;
   }
   const object=await readObject();
   if(canonical(await readAuthority())!==canonical(authority))denied();
   if(canonical(await readObject())!==canonical(object))denied();
   // The final authority read follows the last awaited ownership resolution.
   if(canonical(await readAuthority())!==canonical(authority))denied();
   const at=now();if(!Number.isSafeInteger(at)||at<1||authority.assignment.expires_at<=at)denied();
   const result=freeze({...authority,object});
   if(previous!==null&&canonical(previous)!==canonical(result))denied();
   observations.add(result);
   return result;
  }catch{denied();}
 }
 return Object.freeze({resolve,checkExpiry,async authorize(context,binding,action,previous=null){
  try{
   // This private context is never accepted by public current/readPreview exports.
   if(context?.kind!=='synthetic_team_media_read'||action!=='preview:read')denied();
   const result=await resolve(context,binding.session_id,previous),record=result.assignment.record;
   if(context.source_owner_ref_sha256!==record.source_owner_ref_sha256
    ||context.assignment_ref_sha256!==record.assignment_ref_sha256||canonical(binding)!==canonical(record.binding))denied();
   return result;
  }catch{denied();}
 }});
}
