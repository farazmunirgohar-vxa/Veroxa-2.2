import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const origin=process.env.VEROXA_RUNTIME_ORIGIN||'http://127.0.0.1:8791';const identity='local-runtime-synthetic-user';const operation='runtime.upload.'+crypto.randomUUID();
const call=async(path,{method='GET',body,type,auth=true,op}={})=>{
 const headers={...(auth?{'oai-authenticated-user-id':identity}:{}),...(method==='POST'?{'Origin':origin,'X-Demo-Intent':'synthetic-demo'}:{}),...(type?{'Content-Type':type}:{}),...(op?{'X-Demo-Operation':op}:{})};
 const response=await fetch(origin+path,{method,headers,body});return response;
};
assert.equal((await call('/',{auth:false})).status,401);
let response=await call('/');assert.equal(response.status,200);assert.match(await response.text(),/18 bytes/);
response=await call('/api/sample?sample=sample.one');assert.equal(response.status,200);const bytes=await response.arrayBuffer();assert.equal(bytes.byteLength,18);
response=await call('/api/upload?sample=sample.one',{method:'POST',body:bytes,type:'application/octet-stream',op:operation});const uploaded=await response.json();assert.equal(response.status,200,JSON.stringify(uploaded));
response=await call('/api/review?session='+uploaded.binding.session_id);let view=await response.json();assert.equal(response.status,200,JSON.stringify(view));assert.equal(view.current_eligibility.state,'VERIFIED');
const input={binding:uploaded.binding,expected_verification_attempt:1,expected_decision_version:0,operation_id:'runtime.decision.'+crypto.randomUUID(),decision:'APPROVE_TECHNICAL',reason:'Synthetic bytes match the fixture'};
response=await call('/api/decision',{method:'POST',body:JSON.stringify(input),type:'application/json'});let decision=await response.json();assert.equal(response.status,200,JSON.stringify(decision));assert.equal(decision.technical_status,'TECHNICALLY_APPROVED');
response=await call('/api/decision',{method:'POST',body:JSON.stringify(input),type:'application/json'});decision=await response.json();assert.equal(response.status,200,JSON.stringify(decision));assert.equal(decision.idempotent,true);assert.equal(decision.history.length,1);
response=await call('/api/upload?sample=sample.one',{method:'POST',body:bytes,type:'application/octet-stream',op:operation});const retry=await response.json();assert.equal(response.status,200,JSON.stringify(retry));assert.equal(retry.idempotent,true);assert.deepEqual(retry.binding,uploaded.binding);
response=await call('/api/review?session='+uploaded.binding.session_id);view=await response.json();assert.equal(view.history.length,1);assert.equal(view.publication_approval,'NOT_GRANTED');
const result={status:'pass',runtime:'official Vinext built Worker through local Wrangler/workerd and local D1/R2 persistence; no hosted acceptance',browser:false,identity:'injected local fixture only; platform sign-in unverified',sample_bytes:18,binding:uploaded.binding,decision_version:view.decision_version,technical_status:view.technical_status,checks:['anonymous 401','authenticated local page','exact fixture bytes','actual local R2 upload/readback','generated local D1 migrations','technical review','technical decision','idempotent upload/decision replay','persisted reread']};
writeFileSync('evidence/r3-local-runtime-smoke.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
