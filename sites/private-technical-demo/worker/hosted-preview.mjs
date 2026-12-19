import {decodePreview, PREVIEW_RULES_SHA256} from './synthetic-image-codec.mjs';
// This module deliberately accepts only persisted, server-owned demo fixture permissions.
// It is not production Team/Rights infrastructure or a general upload decoder.
export function createHostedPreview(h) {
 const {current,hashBytes,canonical,digest,exact,sourceBound,fail,fixture,boundedBytes,checkSigned,signedRecord,snapshot}=h;
 const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
 const first=(db,sql,...args)=>statement(db,sql,...args).first();
 const epoch=()=>Math.floor(Date.now()/1000);
 async function permission(db,owner,sessionId) {
  const p=await first(db,'SELECT * FROM demo_image_permissions WHERE session_id=? AND owner_ref=?',sessionId,owner);
  if(!p||p.processing!==1)fail('processing_authority_denied',403);
  if(p.internal_review!==1||p.crop_resize!==1)fail('derivative_rights_denied',403);
  if(!Number.isSafeInteger(p.revision)||p.revision<1||p.expires_at<=epoch())fail('image_authority_expired',403);
  return p;
 }
 async function gate(env,owner,binding,access,action,readOriginal=true,readContext) {
  sourceBound(binding);
  let admittedPermission;
  const c=await current(env,owner,binding,access,action,async ({db,row,f})=>{
   // Byte-only samples retain their existing verification/unsupported-format ordering.
   if(f.width)admittedPermission=canonical(await permission(db,owner,row.session_id));
  },readOriginal,readContext);
  if(readOriginal&&c.view.current_eligibility.state!=='VERIFIED')fail('current_verification_required');
  const f=fixture(c.row.fixture_id);if(!f.width)fail('byte_only_sample_not_decodable',400);
  const p=await permission(c.db,owner,c.row.session_id),freshPermission=canonical(p);
  // Fresh rights cannot silently replace the snapshot that admitted the original fetch.
  if(freshPermission!==admittedPermission)fail('image_authority_changed',409);
  return {...c,f,p,permission:freshPermission};
 }
 function same(a,b){if(a.permission!==b.permission||a.row.result!==b.row.result||a.row.binding!==b.row.binding||a.row.session_record!==b.row.session_record)fail('image_authority_changed',409);}
 function guard(c,token) {
  return statement(c.db,`INSERT INTO demo_guards(token,ok) SELECT ?,CASE WHEN (
   EXISTS(SELECT 1 FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED' AND version=2 AND binding=? AND result=? AND session_record=?)
   AND EXISTS(SELECT 1 FROM demo_image_permissions WHERE session_id=? AND owner_ref=? AND revision=? AND processing=1 AND internal_review=1 AND crop_resize=1 AND expires_at=? AND expires_at>unixepoch())
   AND (SELECT count(*) FROM demo_records WHERE session_id=?)=7
   ${Object.keys(c.records).map(()=>`AND EXISTS(SELECT 1 FROM demo_records WHERE session_id=? AND kind=? AND record=?)`).join('\n')}
   ) THEN 1 ELSE 0 END`,token,c.row.session_id,c.row.owner_ref,c.row.binding,c.row.result,c.row.session_record,
   c.row.session_id,c.row.owner_ref,c.p.revision,c.p.expires_at,c.row.session_id,
   ...Object.entries(c.records).flatMap(([kind,record])=>[c.row.session_id,kind,canonical(record)]));
 }
 const clear=(db,token)=>statement(db,'DELETE FROM demo_guards WHERE token=?',token);
 async function assessmentBasis(c,rules) {
  return {schema_version:'product.processing/hosted-synthetic-assessment/v1',...JSON.parse(c.row.binding),
   source_sha256:c.records.original.content_sha256,original_ref_sha256:c.records.original.original_ref_sha256,
   storage_version:JSON.parse(c.row.result).r2_version,verified_ref_sha256:c.records.verified.verification_ref_sha256,
   fixture_id:c.f.id,width:c.f.width,height:c.f.height,format_validation:'DECODED_SYNTHETIC_IMAGE',
   rules_sha256:rules,authority_revision:c.p.revision,content_review:'NOT_PERFORMED'};
 }
 async function validateAssessment(c) {
  const a=await first(c.db,'SELECT * FROM demo_image_assessments WHERE session_id=? AND owner_ref=?',c.row.session_id,c.row.owner_ref);
  if(!a)fail('image_assessment_required');
  const record=JSON.parse(a.record);await checkSigned(record,'assessment_id');
  if(a.assessment_id!==record.assessment_id||a.record!==canonical(await signedRecord(await assessmentBasis(c,await PREVIEW_RULES_SHA256),'assessment_id')))fail('stale_image_assessment');
  return a;
 }
 async function readPreviewInternal(env,owner,binding,access,readOriginal=true,readContext) {
  const c=await gate(env,owner,binding,access,'preview:read',readOriginal,readContext);
  if(!readOriginal){
   exact(c.p,['session_id','owner_ref','revision','processing','internal_review','crop_resize','expires_at']);
   if(c.p.session_id!==binding.session_id||c.p.owner_ref!==owner||!Number.isSafeInteger(c.p.expires_at)||c.p.expires_at<=epoch())fail('image_authority_expired',403);
  }
  if(!readOriginal&&!await first(c.db,'SELECT preview_id FROM demo_image_previews WHERE session_id=? AND owner_ref=?',binding.session_id,owner))fail('preview_unavailable',404);
  const a=await validateAssessment(c);
  const row=await first(c.db,'SELECT * FROM demo_image_previews WHERE session_id=? AND owner_ref=?',binding.session_id,owner);
  if(!row)fail('preview_unavailable',404);
  const record=JSON.parse(row.record);await checkSigned(record,'preview_id');
  const expected={schema_version:'product.media/hosted-synthetic-preview/v1',...binding,assessment_id:a.assessment_id,
   source_sha256:c.records.original.content_sha256,storage_version:JSON.parse(c.row.result).r2_version,
   rules_sha256:await PREVIEW_RULES_SHA256,authority_revision:c.p.revision,version:1,width:Math.max(1,Math.floor(c.f.width*Math.min(1,128/Math.max(c.f.width,c.f.height)))),
   height:Math.max(1,Math.floor(c.f.height*Math.min(1,128/Math.max(c.f.width,c.f.height)))),
   media_type:'image/png',content_sha256:record.content_sha256,byte_length:record.byte_length,
   content_review:'NOT_PERFORMED',ai_enhancement:'NOT_PERFORMED',publication_approval:'NOT_GRANTED'};
  if(row.preview_id!==record.preview_id||row.record!==canonical(await signedRecord(expected,'preview_id')))fail('preview_binding_mismatch');
  const png=new Uint8Array(row.png);if(png.length<1||png.length>131072||png.length!==record.byte_length||await hashBytes(png)!==record.content_sha256)fail('preview_blob_mismatch');
  const audit=await first(c.db,'SELECT record FROM demo_image_audit WHERE preview_id=?',record.preview_id);
  if(!audit||audit.record!==canonical({preview_id:record.preview_id,assessment_id:a.assessment_id,owner_ref:owner,action:'synthetic_preview_created',authority_revision:c.p.revision}))fail('preview_audit_mismatch');
  const fresh=await gate(env,owner,binding,access,'preview:read',readOriginal,readContext);same(c,fresh);const after=await validateAssessment(fresh);if(after.record!==a.record)fail('stale_image_assessment');
  await c.recheckAccess();
  // Final permission query follows the last awaited access/assessment check.
  const final=await first(c.db,'SELECT * FROM demo_image_permissions WHERE session_id=? AND owner_ref=?',binding.session_id,owner);
  if(canonical(final)!==c.permission||final.expires_at<=epoch())fail('image_authority_changed');
  return readOriginal?{png,record}:{png,record,evidence:{permission:c.permission,assessment:a.record,audit:audit.record,access:c.accessEvidence}};
 }
 // Public preview reads keep mandatory original verification. The metadata path is server-private.
 const readPreview=(env,owner,binding,access)=>readPreviewInternal(env,owner,binding,access);
 async function processPreview(env,owner,raw) {
  const input=snapshot(raw);
  exact(input,['binding','operation_id','expected_preview_version']);sourceBound(input.binding);
  if(typeof input.operation_id!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(input.operation_id))fail('malformed_request',400);
  if(input.expected_preview_version!==0)fail('stale_preview_version');
  const c=await gate(env,owner,input.binding),payload=await digest({owner,...input,rules_sha256:await PREVIEW_RULES_SHA256});
  async function replay(){
   const op=await first(c.db,'SELECT * FROM demo_preview_operations WHERE owner_ref=? AND operation_id=?',owner,input.operation_id);
   if(!op)return null;if(op.payload_digest!==payload)fail('replay_conflict');
   const {record}=await readPreview(env,owner,input.binding);if(op.preview_id!==record.preview_id)fail('preview_binding_mismatch');
   return {...record,idempotent:true};
  }
  const prior=await replay();if(prior)return prior;
  if(await first(c.db,'SELECT 1 FROM demo_image_previews WHERE session_id=?',c.row.session_id))fail('preview_already_exists');
  const source=await env.BUCKET.get(c.row.r2_key);
  if(!source?.body||source.version!==JSON.parse(c.row.result).r2_version||source.size>200000||source.httpMetadata?.contentType!==c.f.media_type)fail('storage_version_changed');
  const bytes=await boundedBytes(source.body);if(bytes.length!==source.size)fail('object_mismatch');
  const decoded=await decodePreview(bytes,c.f);
  const after=await gate(env,owner,input.binding);same(c,after);
  const assessment=await signedRecord(await assessmentBasis(after,decoded.rules_sha256),'assessment_id');
  let a=await first(c.db,'SELECT * FROM demo_image_assessments WHERE session_id=?',c.row.session_id);
  if(!a){const token=crypto.randomUUID();try{await c.db.batch([guard(after,token),statement(c.db,'INSERT INTO demo_image_assessments(session_id,owner_ref,assessment_id,record) VALUES(?,?,?,?)',c.row.session_id,owner,assessment.assessment_id,canonical(assessment)),clear(c.db,token)]);}catch{}
   a=await validateAssessment(await gate(env,owner,input.binding));
  }
  if(a.record!==canonical(assessment))fail('stale_image_assessment');
  const ready=await gate(env,owner,input.binding);same(c,ready);await validateAssessment(ready);
  const record=await signedRecord({schema_version:'product.media/hosted-synthetic-preview/v1',...input.binding,assessment_id:assessment.assessment_id,
   source_sha256:decoded.source_sha256,storage_version:source.version,rules_sha256:decoded.rules_sha256,authority_revision:c.p.revision,
   version:1,width:decoded.width,height:decoded.height,media_type:'image/png',content_sha256:await hashBytes(decoded.png),byte_length:decoded.png.length,
   content_review:'NOT_PERFORMED',ai_enhancement:'NOT_PERFORMED',publication_approval:'NOT_GRANTED'},'preview_id');
  const final=await gate(env,owner,input.binding);same(c,final);
  const token=crypto.randomUUID();
  try{await c.db.batch([guard(final,token),
   statement(c.db,`INSERT INTO demo_guards(token,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM demo_image_assessments WHERE session_id=? AND owner_ref=? AND assessment_id=? AND record=?) THEN 1 ELSE 0 END`,token+'.assessment',c.row.session_id,owner,a.assessment_id,a.record),
   statement(c.db,'INSERT INTO demo_image_previews(session_id,owner_ref,preview_id,record,png) VALUES(?,?,?,?,?)',c.row.session_id,owner,record.preview_id,canonical(record),Array.from(decoded.png)),
   statement(c.db,'INSERT INTO demo_image_audit(preview_id,record) VALUES(?,?)',record.preview_id,canonical({preview_id:record.preview_id,assessment_id:a.assessment_id,owner_ref:owner,action:'synthetic_preview_created',authority_revision:c.p.revision})),
   statement(c.db,'INSERT INTO demo_preview_operations(owner_ref,operation_id,payload_digest,preview_id) VALUES(?,?,?,?)',owner,input.operation_id,payload,record.preview_id),clear(c.db,token),clear(c.db,token+'.assessment')]);
  }catch{const recovered=await replay();if(recovered)return recovered;await gate(env,owner,input.binding);fail('preview_outcome_unconfirmed_retry_same_operation',503);}
  const persisted=await readPreview(env,owner,input.binding);return {...persisted.record,idempotent:false};
 }
 return {processPreview,readPreview,readPreviewEvidence:(env,owner,binding,access,readContext)=>readPreviewInternal(env,owner,binding,access,false,readContext)};
}
