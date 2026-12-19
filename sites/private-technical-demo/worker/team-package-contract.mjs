// Strict metadata contract. A saved receipt or request is never a media grant.
export function createTeamPackageTools(owners, attachments, comparisons) {
 const SCHEMA='veroxa.synthetic-team-owner-package/v1';
 const fail=()=>{throw Error('Invalid synthetic Team package');};
 function envelope(value,team,expectedScope=null,expectedId=null){
  owners.exact(value,['schema_version','synthetic','team_ref','scope','request','request_record_sha256','attachments','current_attachment_state','metadata_only']);
  if(value.schema_version!==SCHEMA||value.synthetic!==true||value.metadata_only!==true||value.team_ref!==owners.ownerRef(team))fail();
  owners.exact(value.scope,['tenant_id','owner_ref']);
  const scope={tenant_id:owners.tenant(value.scope.tenant_id),owner_ref:owners.ownerRef(value.scope.owner_ref)};
  if(scope.owner_ref===team||(expectedScope&&!attachments.same(scope,expectedScope)))fail();
  const request=owners.record(value.request,scope.owner_ref),digest=attachments.hash(value.request_record_sha256);
  if(request.tenant_id!==scope.tenant_id||(expectedId&&request.request_id!==expectedId))fail();
  if(!Array.isArray(value.attachments)||value.attachments.length>16)fail();
  const ids=new Set(),operations=new Set(),associations=new Set();
  const items=value.attachments.map(item=>{
   owners.exact(item,['receipt','request_version_record','request_record_sha256','state','media']);
   const receipt=attachments.receipt(item.receipt,scope.owner_ref),version=owners.record(item.request_version_record,scope.owner_ref);
   const hash=attachments.hash(item.request_record_sha256),command=receipt.command;
   const media=comparisons.readerEnvelope(item.media,team,command.binding.session_id),view=comparisons.view(media);
   if(media.schema_version!=='veroxa.synthetic-team-media-comparison/v1'||receipt.tenant_id!==scope.tenant_id
    ||version.tenant_id!==scope.tenant_id||!owners.sameBinding(request,version)||version.version>request.version
    ||command.request_id!==request.request_id||command.request_version!==version.version||command.request_record_sha256!==hash
    ||!attachments.same(command.binding,view.binding)||command.original_ref_sha256!==view.original.evidence_id
    ||command.preview_id!==view.preview?.evidence_id||view.status!=='AVAILABLE'||view.owner_ref!==scope.owner_ref
    ||(version.version===request.version&&(!attachments.same(version,request)||hash!==digest))
    ||item.state!==(version.version===request.version?'CURRENT_VERSION':'HISTORICAL_VERSION')
    ||ids.has(receipt.receipt_id)||operations.has(command.operation_id)||associations.has(attachments.association(command)))fail();
   ids.add(receipt.receipt_id);operations.add(command.operation_id);associations.add(attachments.association(command));
   return {receipt,request_version_record:version,request_record_sha256:hash,state:item.state,media};
  });
  const state=items.some(item=>item.state==='CURRENT_VERSION')?'ATTACHED_TO_CURRENT_VERSION':'NONE_FOR_CURRENT_VERSION';
  if(value.current_attachment_state!==state)fail();
  return {schema_version:SCHEMA,synthetic:true,team_ref:team,scope,request,request_record_sha256:digest,
   attachments:items,current_attachment_state:state,metadata_only:true};
 }
 return Object.freeze({SCHEMA,envelope});
}
