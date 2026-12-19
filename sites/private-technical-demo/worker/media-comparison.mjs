// Shared wire validator. Browser metadata describes evidence, never authority.
export function createComparisonTools() {
 const fail=()=>{throw Error('Invalid synthetic comparison');};
 const exact=(v,keys)=>{
  if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))fail();
  const own=Reflect.ownKeys(v);if(own.length!==keys.length||own.some(k=>!keys.includes(k)))fail();
  for(const k of own){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!Object.hasOwn(d,'value')||!d.enumerable)fail();}
 };
 const hash=v=>{if(typeof v!=='string'||!/^[0-9a-f]{64}$/.test(v))fail();return v;};
 const session=v=>{if(typeof v!=='string'||!/^[a-z][a-z0-9._:-]{2,63}$/.test(v))fail();return v;};
 const text=(v,max)=>{if(typeof v!=='string'||v.length<1||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))fail();return v;};
 const positive=(v,max=Number.MAX_SAFE_INTEGER)=>{if(!Number.isSafeInteger(v)||v<1||v>max)fail();return v;};
 const bindingKeys=['tenant_id','session_id','receipt_id','event_id','job_id','verification_result_id','review_id'];
 function envelope(value,owner,id) {
  exact(value,['schema_version','synthetic','owner_ref','binding','status','label','original','preview','byte_verification',
   'business_truth','legal_rights','content_review','ready','publication_approval']);
  if(value.schema_version!=='veroxa.synthetic-media-comparison/v1'||value.synthetic!==true||value.owner_ref!==hash(owner)
   ||!['AVAILABLE','NO_PREVIEW','UNSUPPORTED'].includes(value.status)||value.byte_verification!=='NOT_PERFORMED'
   ||value.business_truth!=='UNCONFIRMED'||value.legal_rights!=='UNDETERMINED'||value.content_review!=='NOT_PERFORMED'
   ||value.ready!=='NOT_CREATED'||value.publication_approval!=='NOT_GRANTED')fail();
  exact(value.binding,bindingKeys);
  if(value.binding.tenant_id!=='synthetic.restaurant'||session(value.binding.session_id)!==session(id))fail();
  for(const key of bindingKeys.slice(2))hash(value.binding[key]);text(value.label,128);
  const o=value.original;
  exact(o,['evidence_id','content_sha256','storage_version','media_type','byte_length','width','height']);
  hash(o.evidence_id);hash(o.content_sha256);text(o.storage_version,128);text(o.media_type,64);positive(o.byte_length,200000);
  if(value.status==='UNSUPPORTED'){
   if(o.width!==null||o.height!==null||value.preview!==null)fail();
  }else{
   if(!['image/png','image/jpeg'].includes(o.media_type))fail();positive(o.width,4096);positive(o.height,4096);
  }
  const p=value.preview;
  if(value.status==='AVAILABLE'){
   exact(p,['evidence_id','content_sha256','source_sha256','assessment_id','rules_sha256','media_type','byte_length','width','height']);
   for(const key of ['evidence_id','content_sha256','source_sha256','assessment_id','rules_sha256'])hash(p[key]);
   if(p.media_type!=='image/png'||p.source_sha256!==o.content_sha256)fail();positive(p.byte_length,131072);positive(p.width,128);positive(p.height,128);
  }else if(p!==null)fail();
  // Copy validated data properties only; never retain the caller's mutable object.
  const copy=v=>v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,copy(v[k])])):v;
  return copy(value);
 }
 function assignment(value,reader,id) {
  exact(value,['schema_version','kind','tenant_id','reader_ref_sha256','source_owner_ref_sha256','binding',
   'original_ref_sha256','preview_id','assignment_version','action','assignment_ref_sha256']);
  if(value.schema_version!=='veroxa.synthetic-team-media-assignment/v1'||value.kind!=='synthetic_team_media_reader'
   ||value.tenant_id!=='synthetic.restaurant'||value.reader_ref_sha256!==hash(reader)
   ||hash(value.source_owner_ref_sha256)===reader||value.action!=='media-comparison:read')fail();
  positive(value.assignment_version);hash(value.assignment_ref_sha256);hash(value.original_ref_sha256);
  if(value.preview_id!==null)hash(value.preview_id);
  exact(value.binding,bindingKeys);
  if(value.binding.tenant_id!==value.tenant_id||session(value.binding.session_id)!==session(id))fail();
  for(const key of bindingKeys.slice(2))hash(value.binding[key]);
  return {...value,binding:Object.fromEntries(bindingKeys.map(k=>[k,value.binding[k]]))};
 }
 function readerEnvelope(value,reader,id) {
  const schema=value&&Object.getOwnPropertyDescriptor(value,'schema_version');
  if(!schema||!Object.hasOwn(schema,'value'))fail();
  if(schema.value==='veroxa.synthetic-media-comparison/v1')return envelope(value,reader,id);
  exact(value,['schema_version','synthetic','team_ref','assignment','comparison']);
  if(schema.value!=='veroxa.synthetic-team-media-comparison/v1'||value.synthetic!==true||value.team_ref!==hash(reader))fail();
  const a=assignment(value.assignment,reader,id),c=envelope(value.comparison,a.source_owner_ref_sha256,id);
  if(bindingKeys.some(k=>a.binding[k]!==c.binding[k])
   ||a.original_ref_sha256!==c.original.evidence_id||a.preview_id!==(c.preview?.evidence_id??null))fail();
  return {schema_version:value.schema_version,synthetic:true,team_ref:reader,assignment:a,comparison:c};
 }
 const view=value=>value.schema_version==='veroxa.synthetic-team-media-comparison/v1'?value.comparison:value;
 const sameAssignment=(a,b)=>a.schema_version===b.schema_version
  &&JSON.stringify(a.assignment??null)===JSON.stringify(b.assignment??null);
 return Object.freeze({exact,hash,session,envelope,assignment,readerEnvelope,view,sameAssignment});
}

// Access and environment are captured exclusively by trusted server construction.
// No method changes records or creates a preview, grant or human judgment.
export function createMediaComparison(h,access,environment) {
 const {storedCurrent,readPreviewEvidence,database,first,hashBytes,canonical,fixture,boundedBytes,sourceBound,fail}=h;
 const tools=createComparisonTools();
 const denied=()=>fail('comparison_denied',403);
 async function collect(reader,id) {
  if(!access)denied();
  try{tools.hash(reader);tools.session(id);}catch{fail('malformed_request',400);}
  const scope=h.resolveReadScope?await h.resolveReadScope(reader,id):null;
  const owner=scope?scope.assignment.record.source_owner_ref_sha256:reader;
  const context=scope?Object.freeze({kind:'synthetic_team_media_read',env:environment,reader_ref_sha256:reader,
   source_owner_ref_sha256:owner,assignment_ref_sha256:scope.assignment.record.assignment_ref_sha256}):undefined;
  const db=database(environment);
  const row=await first(db,"SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED'",id,owner);
  if(!row?.binding)fail('comparison_not_found',404);
  const binding=JSON.parse(row.binding);sourceBound(binding);
  if(scope&&canonical(scope.assignment.record.binding)!==canonical(binding))denied();
  const c=await storedCurrent(environment,owner,binding,access,context),f=fixture(c.row.fixture_id);
  if(scope&&canonical(scope)!==canonical(c.accessEvidence))denied();
  // storedCurrent validated this exact session and verified-object evidence.
  // Bind the actual mutable storage key to both immutable locator commitments.
  const locator=c.row.r2_key,slot=JSON.parse(c.row.session_record).slots[0],verified=c.records.verified;
  if(typeof locator!=='string'||locator.length===0)fail('comparison_locator_mismatch',409);
  const locatorHash=await hashBytes(locator);
  if(locatorHash!==slot.storage_locator_sha256||locatorHash!==verified.storage_locator_sha256
   ||slot.object_id!==verified.object_id||slot.object_id!==c.records.original.object_id)fail('comparison_locator_mismatch',409);
  let preview=null,status=f.width?'NO_PREVIEW':'UNSUPPORTED';
  if(f.width){
   try{preview=await readPreviewEvidence(environment,owner,binding,access,context);status='AVAILABLE';}
   catch(error){if(error?.code!=='preview_unavailable')throw error;}
  }
  if(!preview)await c.recheckAccess();
  if(preview&&(preview.record.source_sha256!==c.records.original.content_sha256
   ||canonical(preview.evidence.access)!==canonical(c.accessEvidence)
   ||preview.record.storage_version!==JSON.parse(c.row.result).r2_version
   ||canonical(Object.fromEntries(Object.keys(binding).map(k=>[k,preview.record[k]])))!==canonical(binding)))fail('comparison_evidence_changed',409);
  const original=c.records.original;
  const view=tools.envelope({schema_version:'veroxa.synthetic-media-comparison/v1',synthetic:true,owner_ref:owner,binding,status,label:f.label,
   original:{evidence_id:original.original_ref_sha256,content_sha256:original.content_sha256,storage_version:JSON.parse(c.row.result).r2_version,
    media_type:f.media_type,byte_length:original.byte_length,width:f.width??null,height:f.height??null},
   preview:preview?{evidence_id:preview.record.preview_id,content_sha256:preview.record.content_sha256,source_sha256:preview.record.source_sha256,
    assessment_id:preview.record.assessment_id,rules_sha256:preview.record.rules_sha256,media_type:preview.record.media_type,
    byte_length:preview.record.byte_length,width:preview.record.width,height:preview.record.height}:null,
   byte_verification:'NOT_PERFORMED',business_truth:'UNCONFIRMED',legal_rights:'UNDETERMINED',content_review:'NOT_PERFORMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'},owner,id);
  let response=view;
  if(scope){
   const a=scope.assignment.record;
   if(a.original_ref_sha256!==view.original.evidence_id||a.preview_id!==(view.preview?.evidence_id??null))denied();
   await access.authorize(context,binding,'preview:read',scope);
   response=tools.readerEnvelope({schema_version:'veroxa.synthetic-team-media-comparison/v1',synthetic:true,
    team_ref:reader,assignment:a,comparison:view},reader,id);
  }
  // Metadata checks above await several reads. Recheck the actual locator last,
  // against the same accepted source snapshot, including after an image fetch.
  const finalLocator=await first(c.db,"SELECT r2_key FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED' AND version=2 AND binding=? AND result=? AND session_record=?",
   id,owner,c.row.binding,c.row.result,c.row.session_record);
  if(typeof finalLocator?.r2_key!=='string'||finalLocator.r2_key!==locator)fail('comparison_locator_mismatch',409);
  if(scope){
   // Recheck Team authority after source reads, then retain the existing final-key fence.
   // These sequential snapshots cannot make external authority and D1 one transaction.
   await access.authorize(context,binding,'preview:read',scope);
   const key=await first(c.db,"SELECT r2_key FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED' AND version=2 AND binding=? AND result=? AND session_record=?",
    id,owner,c.row.binding,c.row.result,c.row.session_record);
   if(typeof key?.r2_key!=='string'||key.r2_key!==locator)fail('comparison_locator_mismatch',409);
  }
  return {...c,sourceView:c.view,locator,preview,view,response,scope,context};
 }
 function stable(a,b) {
  if(a.locator!==b.locator||a.row.r2_key!==a.locator||b.row.r2_key!==b.locator
   ||canonical(a.view)!==canonical(b.view)||a.row.result!==b.row.result||a.row.session_record!==b.row.session_record
   ||canonical(a.records)!==canonical(b.records)||canonical(a.accessEvidence)!==canonical(b.accessEvidence)
   ||canonical(a.preview?.evidence??null)!==canonical(b.preview?.evidence??null))fail('comparison_evidence_changed',409);
 }
 async function image(owner,id,pin,kind) {
  if(!access)denied();
  try{tools.hash(pin);}catch{fail('malformed_request',400);}
  const c=await collect(owner,id);
  if(c.view.status!=='AVAILABLE')fail(c.view.status==='UNSUPPORTED'?'comparison_unsupported':'comparison_no_preview',404);
  if(pin!==c.view[kind].evidence_id)fail('comparison_pin_mismatch',409);
  // Pins and every knowable permission/evidence failure precede original-byte admission.
  const admitted=await collect(owner,id);stable(c,admitted);
  const locator=admitted.locator,expected=c.view.original;
  if(c.scope){
   // Storage/F2 observations are complete. Compare final sequential authority
   // observations with the original request, then check time in THIS continuation.
   const observed=await access.authorize(c.context,c.view.binding,'preview:read',c.scope);
   access.checkExpiry(observed);
  }
  // No await between that synchronous expiry check and invoking this captured key.
  const object=await environment.BUCKET.get(locator);
  if(!object?.body||object.size!==expected.byte_length||object.version!==expected.storage_version||object.httpMetadata?.contentType!==expected.media_type)fail('comparison_original_unavailable',409);
  const bytes=await boundedBytes(object.body);
  if(bytes.length!==expected.byte_length||await hashBytes(bytes)!==expected.content_sha256)fail('comparison_original_unavailable',409);
  const after=await collect(owner,id);stable(c,after);
  const result={bytes:kind==='original'?bytes:after.preview.png,media_type:c.view[kind].media_type,evidence_id:pin};
  if(c.scope){
   const observed=await access.authorize(c.context,c.view.binding,'preview:read',c.scope);
   access.checkExpiry(observed);
  }
  // Service-result release, not HTTP delivery or revocation of delivered pixels.
  return result;
 }
 async function read(owner,id){
  const c=await collect(owner,id);
  if(c.scope){
   const observed=await access.authorize(c.context,c.view.binding,'preview:read',c.scope);
   access.checkExpiry(observed);
  }
  if(h.captureAttachment)h.captureAttachment(c);
  return c.response;
 }
 return Object.freeze({read,
  readOriginal:(owner,id,pin)=>image(owner,id,pin,'original'),readPreview:(owner,id,pin)=>image(owner,id,pin,'preview')});
}
