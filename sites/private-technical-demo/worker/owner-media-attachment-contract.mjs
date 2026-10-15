// Pure shared wire checks. A command or receipt never grants authority.
export function createAttachmentTools() {
 const SCHEMA='veroxa.synthetic-owner-media-attachment/v1';
 const fail=()=>{throw Error('Invalid attachment contract');};
 function exact(v,keys){
  if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))fail();
  const own=Reflect.ownKeys(v);if(own.length!==keys.length||own.some(k=>!keys.includes(k)))fail();
  for(const k of own){const d=Object.getOwnPropertyDescriptor(v,k);if(!d.enumerable||!Object.hasOwn(d,'value'))fail();}
 }
 const hash=v=>{if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))fail();return v;};
 const uuid=v=>{if(typeof v!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v))fail();return v;};
 const integer=v=>{if(!Number.isSafeInteger(v)||v<1||v>=Number.MAX_SAFE_INTEGER)fail();return v;};
 const tenant=v=>{if(typeof v!=='string'||!/^synthetic\.[a-z0-9._-]{1,100}$/.test(v))fail();return v;};
 const session=v=>{if(typeof v!=='string'||!/^[a-z][a-z0-9._:-]{2,63}$/.test(v))fail();return v;};
 const keys=['tenant_id','session_id','receipt_id','event_id','job_id','verification_result_id','review_id'];
 function binding(v){exact(v,keys);return Object.fromEntries(keys.map(k=>[k,k==='tenant_id'?tenant(v[k]):k==='session_id'?session(v[k]):hash(v[k])]));}
 function command(v){
  exact(v,['operation_id','request_id','request_version','request_record_sha256','binding','original_ref_sha256','preview_id']);
  return {operation_id:uuid(v.operation_id),request_id:uuid(v.request_id),request_version:integer(v.request_version),
   request_record_sha256:hash(v.request_record_sha256),binding:binding(v.binding),original_ref_sha256:hash(v.original_ref_sha256),preview_id:hash(v.preview_id)};
 }
 // Sorted object keys, exact strings and number values, no authored normalization.
 function canonical(v){return JSON.stringify(v,(_,value)=>value&&typeof value==='object'&&!Array.isArray(value)
  ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);}
 const same=(a,b)=>canonical(a)===canonical(b);
 function association(v){const c=command(v);delete c.operation_id;return canonical(c);}
 function receipt(v,owner){
  exact(v,['schema_version','receipt_id','tenant_id','owner_ref','recorded_at','command']);
  if(v.schema_version!==SCHEMA||v.owner_ref!==hash(owner))fail();
  const c=command(v.command);if(c.binding.tenant_id!==tenant(v.tenant_id))fail();
  return {schema_version:SCHEMA,receipt_id:uuid(v.receipt_id),tenant_id:v.tenant_id,owner_ref:owner,recorded_at:integer(v.recorded_at),command:c};
 }
 function envelope(v,owner){
  exact(v,['schema_version','synthetic','outcome','receipt']);
  if(v.schema_version!==SCHEMA||v.synthetic!==true||!['attached','already_attached','absent'].includes(v.outcome))fail();
  if((v.receipt===null)!==(v.outcome==='absent'))fail();
  return {schema_version:SCHEMA,synthetic:true,outcome:v.outcome,receipt:v.receipt===null?null:receipt(v.receipt,owner)};
 }
 const pendingKey=owner=>'veroxa:owner-attachment:'+hash(owner)+':v1';
 function pending(owner,raw){const v=JSON.parse(raw);exact(v,['owner_ref','command']);if(v.owner_ref!==hash(owner))fail();return command(v.command);}
 return Object.freeze({SCHEMA,exact,hash,uuid,integer,tenant,session,binding,command,canonical,same,association,receipt,envelope,pendingKey,pending});
}
