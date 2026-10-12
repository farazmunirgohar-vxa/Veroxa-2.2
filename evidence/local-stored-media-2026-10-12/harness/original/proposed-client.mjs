// PROPOSAL ONLY. Seven ordinary requests split across two owned Worker starts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {LOCAL_IDENTITY,LOCAL_TENANT,LOCAL_ORIGIN,FIXTURE_ID,UPLOAD_OPERATION,PREVIEW_OPERATION} from './media-fixture-constants.mjs';
const [phase,out]=process.argv.slice(2);
assert.ok(['setup','comparison'].includes(phase));assert.equal(out,'<WORKSPACE>/stored-media-local-proof-20261011-bf958fd/http');
const put=(name,value)=>fs.writeFileSync(out+'/'+name,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const save=(name,value)=>fs.writeFileSync(out+'/'+name,value,{flag:'wx'});
const sha=b=>createHash('sha256').update(b).digest('hex');
const OWNER=sha(LOCAL_IDENTITY),SAMPLE_HASH='76246833e5d50e70ee313d713b18fcfe937e5c21e03e3c8cb06720db0919144d';
let calls=0;
put(phase+'.started.json',{at:new Date().toISOString(),phase,pid:process.pid});
async function call(name,path,{body,type,operation,cap=200000}={}){
 const method=body===undefined?'GET':'POST';assert.ok(++calls<=(phase==='setup'?3:4));
 const headers={...(body===undefined?{}:{Origin:LOCAL_ORIGIN,'X-Demo-Intent':'synthetic-demo','Content-Type':type}),...(operation?{'X-Demo-Operation':operation}:{})};
 const started=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(Error('Ordinary request deadline')),10000);
 const requestBody=body===undefined?null:Buffer.from(body);let response,bytes;
 const record={index:calls,name,url:LOCAL_ORIGIN+path,method,headers,request_body_base64:requestBody?.toString('base64')??null,started_at:new Date(started).toISOString()};
 fs.appendFileSync(out+'/'+phase+'.requests.jsonl',JSON.stringify({...record,state:'STARTED'})+'\n');
 try{
  response=await fetch(LOCAL_ORIGIN+path,{method,headers,body,redirect:'error',signal:controller.signal});
  assert.ok(response.body);const reader=response.body.getReader(),parts=[];let total=0;
  while(true){const part=await reader.read();if(part.done)break;total+=part.value.length;assert.ok(total<=cap,'Unexpected response size');parts.push(Buffer.from(part.value));}
  bytes=Buffer.concat(parts);save(name+'.body',bytes);
  const result={...record,state:'COMPLETED',status:response.status,response_headers:Object.fromEntries(response.headers),response_file:name+'.body',response_bytes:bytes.length,response_sha256:sha(bytes),elapsed_ms:Date.now()-started};
  fs.appendFileSync(out+'/'+phase+'.requests.jsonl',JSON.stringify(result)+'\n');
  assert.equal(response.status,200,bytes.toString());assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  assert.equal(response.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=()');
  return {response,bytes,data:()=>JSON.parse(bytes.toString('utf8'))};
 }catch(error){fs.appendFileSync(out+'/'+phase+'.requests.jsonl',JSON.stringify({...record,state:'FAILED',error:error.stack??String(error),elapsed_ms:Date.now()-started})+'\n');throw error;}
 finally{clearTimeout(timer);}
}
if(phase==='setup'){
 const sample=await call('sample','/api/sample?sample='+FIXTURE_ID);
 assert.equal(sample.bytes.length,8876);assert.equal(sha(sample.bytes),SAMPLE_HASH);
 const uploaded=(await call('upload','/api/upload?sample='+FIXTURE_ID,{body:sample.bytes,type:'application/octet-stream',operation:UPLOAD_OPERATION})).data();
 assert.equal(uploaded.idempotent,false);assert.equal(uploaded.binding.tenant_id,LOCAL_TENANT);assert.match(uploaded.binding.session_id,/^[a-z][a-z0-9._:-]{2,63}$/);
 assert.equal(uploaded.receipt.object_records[0].content_sha256,SAMPLE_HASH);assert.equal(uploaded.receipt.object_records[0].byte_length,8876);
 const command={binding:uploaded.binding,operation_id:PREVIEW_OPERATION,expected_preview_version:0};
 const preview=(await call('preview-create','/api/preview',{body:JSON.stringify(command),type:'application/json'})).data();
 assert.equal(preview.idempotent,false);assert.equal(preview.source_sha256,SAMPLE_HASH);assert.equal(preview.media_type,'image/png');
 assert.equal(preview.width,128);assert.equal(preview.height,64);assert.equal(preview.storage_version,uploaded.r2_version);
 assert.equal(calls,3);put('setup.result.json',{requests:calls,owner:OWNER,fixture:FIXTURE_ID,uploaded,preview,preview_command:command});
}else{
 const setup=JSON.parse(fs.readFileSync(out+'/setup.result.json','utf8')),id=setup.uploaded.binding.session_id;
 const metadata=(await call('comparison-metadata','/api/media-comparison?session='+encodeURIComponent(id))).data();
 assert.equal(metadata.schema_version,'veroxa.synthetic-media-comparison/v1');assert.equal(metadata.synthetic,true);assert.equal(metadata.owner_ref,OWNER);
 assert.deepEqual(metadata.binding,setup.uploaded.binding);assert.equal(metadata.status,'AVAILABLE');
 for(const [key,value] of Object.entries({byte_verification:'NOT_PERFORMED',business_truth:'UNCONFIRMED',legal_rights:'UNDETERMINED',content_review:'NOT_PERFORMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'}))assert.equal(metadata[key],value);
 assert.deepEqual(metadata.original,{byte_length:8876,content_sha256:SAMPLE_HASH,evidence_id:setup.uploaded.receipt.object_records[0].original_ref_sha256,height:96,media_type:'image/jpeg',storage_version:setup.uploaded.r2_version,width:192});
 assert.deepEqual(metadata.preview,{assessment_id:setup.preview.assessment_id,byte_length:setup.preview.byte_length,content_sha256:setup.preview.content_sha256,evidence_id:setup.preview.preview_id,height:64,media_type:'image/png',rules_sha256:setup.preview.rules_sha256,source_sha256:SAMPLE_HASH,width:128});
 const page=await call('comparison-page','/media/compare?session='+encodeURIComponent(id),{cap:50000});
 const html=page.bytes.toString('utf8'),csp=page.response.headers.get('content-security-policy'),nonce=html.match(/<script nonce="([a-zA-Z0-9-]+)">/)[1];
 assert.equal(csp,`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://chatgpt.com`);
 const encode=v=>JSON.stringify(v).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
 assert.ok(html.includes(','+encode(OWNER)+','+encode(id)+','+encode(metadata)+',"denied");'));
 assert.match(html,/<figcaption>Stored original<\/figcaption>/);assert.match(html,/<figcaption>Synthetic resized preview<\/figcaption>/);
 assert.equal((html.match(/<button\b/g)??[]).length,1);assert.match(html,/<button id="refreshComparison" type="button">Refresh<\/button>/);
 assert.doesNotMatch(html,/<form\b/);
 for(const kind of ['original','preview']){
  const expected=metadata[kind],r=await call('comparison-'+kind,'/api/media-'+kind+'?session='+encodeURIComponent(id)+'&evidence='+expected.evidence_id);
  assert.equal(r.response.headers.get('content-type'),expected.media_type);assert.equal(r.response.headers.get('x-evidence-id'),expected.evidence_id);
  assert.equal(r.response.headers.get('cross-origin-resource-policy'),'same-origin');assert.equal(r.response.headers.get('content-security-policy'),"default-src 'none'; sandbox");
  assert.equal(r.response.headers.get('access-control-allow-origin'),null);assert.equal(r.bytes.length,expected.byte_length);assert.equal(sha(r.bytes),expected.content_sha256);
  if(kind==='original')assert.deepEqual(r.bytes,fs.readFileSync(out+'/sample.body'));
  else{assert.equal(r.bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(r.bytes.readUInt32BE(16),128);assert.equal(r.bytes.readUInt32BE(20),64);}
 }
 assert.equal(calls,4);put('comparison.result.json',{requests:calls,total_requests:7,owner:OWNER,metadata,ordinary_pinned_image_reads:2,browser_script_executed:false,official_build_runtime_exercised:false});
}
