import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {hashBytes,FIXTURES,bytesOf} from '../worker/index.js';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {createComparisonTools} from '../worker/media-comparison.mjs';
import {createTeamPackageTools} from '../worker/team-package-contract.mjs';
import {LOCAL_OWNER,LOCAL_TEAM,LOCAL_IMAGE,UPLOAD_OPERATION,PREVIEW_OPERATION,PROOF_LIMITS,DOMAIN_TABLES} from './team-package-local-constants.mjs';
import {createDeadline} from './team-package-local-isolation.mjs';
const a=createAttachmentTools(),o=createOwnerRequestTools(draftTools),c=createComparisonTools(),p=createTeamPackageTools(o,a,c);
export const fixtureDraft=(priority='lunch')=>({schema_version:draftTools.SCHEMA,restaurant_label:'  Fictional local package cafe  ',priority,facts:[{category:'hours',wording:'Fictional hours only.',valid_from:'2026-10-18',valid_to:'2026-10-19',source_note:'Synthetic unverified note',status:'UNCONFIRMED'}]});
// This proof never starts a listener or retries. Transport and audits must be supplied explicitly.
export async function runPackageProofPhase(phase,{call,previous,audit,onDeadline=()=>{},clock={}}={}){
 assert.ok(['first','after_restart'].includes(phase));assert.equal(typeof call,'function');assert.equal(typeof audit,'function','A bound domain-state auditor is required.');
 const now=clock.now??Date.now,deadline=now()+PROOF_LIMITS.phase_ms,budget=createDeadline(deadline,{...clock,label:'Proof phase '+phase,onExpire:onDeadline}),steps=[];
 try{
 const owner=await hashBytes(LOCAL_OWNER),team=await hashBytes(LOCAL_TEAM);budget.check();
 async function request(route,{method='GET',json,binary,operation,status=200}={}){
  budget.check();assert.ok(steps.length<PROOF_LIMITS[phase]);
  const step={index:steps.length+1,route,method,json:json??null,operation:operation??null,expected_status:status};steps.push(step);
  const watched=/^\/(team|wrong)\//.test(route)||route.startsWith('/owner/team-package');
  const before=watched?await audit():null;budget.check();
  if(watched){assert.match(before?.sha256??'',/^[a-f0-9]{64}$/);assert.ok(before.counts&&Object.keys(before.counts).length===14);
   assert.deepEqual(before.tables?.map(table=>table.name),DOMAIN_TABLES);for(const table of before.tables)assert.ok(Array.isArray(table.rows));
   assert.equal(await hashBytes(JSON.stringify(before.tables)),before.sha256);budget.check();}
  budget.check();const result=await call({...step,binary,phase_deadline:deadline,phase_signal:budget.signal});budget.check();
  assert.equal(result.status,status,'Unexpected status; no retry.');assert.equal(result.headers['cache-control'],'private, no-store');
  if(watched){const after=await audit();budget.check();assert.deepEqual(after,before,'Package read changed audited domain state.');step.domain_audit={before,after};budget.check();}
  const bytes=result.bytes instanceof Uint8Array?result.bytes:new TextEncoder().encode(result.body);
  assert.ok(bytes.length<=PROOF_LIMITS.response_bytes);step.response_sha256=await hashBytes(bytes);step.response_bytes=bytes.length;budget.check();
  if(result.headers['content-type']?.includes('application/json'))return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  return {bytes,text:()=>new TextDecoder('utf-8',{fatal:true}).decode(bytes),headers:result.headers};
 }
 const requestQuery=id=>'?request_id='+id;
 const page=(response,record,receipt)=>{const html=response.text();assert.match(html,/id="packageRecord"/);assert.ok(html.includes(record.request_id));assert.ok(html.includes(receipt.receipt_id));assert.match(response.headers['content-security-policy'],/img-src 'none'/);};
 if(phase==='first'){
  const ownerPage=await request('/owner/page');assert.match(ownerPage.text(),/UNCONFIRMED/);
  const firstCommand={operation_id:randomUUID(),request_id:null,expected_version:0,draft:fixtureDraft()};
  const first=o.envelope(await request('/owner/request',{method:'POST',json:firstCommand}),owner);assert.ok(o.matches(first.request,firstCommand));
  const fixture=FIXTURES.find(f=>f.id===LOCAL_IMAGE),upload=await request('/owner/upload?sample='+LOCAL_IMAGE,{method:'POST',binary:bytesOf(fixture),operation:UPLOAD_OPERATION});
  const binding=a.binding(upload.binding);
  await request('/owner/preview',{method:'POST',json:{binding,operation_id:PREVIEW_OPERATION,expected_preview_version:0}});
  const comparison=c.envelope(await request('/owner/comparison?session='+binding.session_id),owner,binding.session_id);assert.equal(comparison.status,'AVAILABLE');
  const bytePins={};for(const kind of ['original','preview']){
   const result=await request('/owner/'+(kind==='original'?'original':'image-preview')+'?session='+binding.session_id+'&evidence='+comparison[kind].evidence_id);
   assert.equal(await hashBytes(result.bytes),comparison[kind].content_sha256);assert.equal(result.bytes.length,comparison[kind].byte_length);
   bytePins[kind]={sha256:await hashBytes(result.bytes),bytes:result.bytes.length,evidence_id:comparison[kind].evidence_id};
  }
  const command=a.command({operation_id:randomUUID(),request_id:first.request.request_id,request_version:1,request_record_sha256:await hashBytes(a.canonical(first.request)),binding,original_ref_sha256:comparison.original.evidence_id,preview_id:comparison.preview.evidence_id});
  const attached=a.envelope(await request('/owner/attachment',{method:'POST',json:command}),owner);assert.equal(attached.outcome,'attached');assert.deepEqual(attached.receipt.command,command);
  assert.deepEqual(a.envelope(await request('/owner/attachment?operation_id='+command.operation_id),owner),attached);
  const canonical=p.envelope(await request('/team/package'+requestQuery(first.request.request_id)),team);assert.deepEqual(canonical.request,first.request);assert.deepEqual(canonical.attachments[0].receipt,attached.receipt);assert.equal(canonical.current_attachment_state,'ATTACHED_TO_CURRENT_VERSION');
  page(await request('/team/page'+requestQuery(first.request.request_id)),first.request,attached.receipt);
  assert.deepEqual(p.envelope(await request('/team/package'+requestQuery(first.request.request_id)),team),canonical);
  await request('/wrong/package'+requestQuery(first.request.request_id),{status:403});await request('/owner/team-package'+requestQuery(first.request.request_id),{status:403});
  await request('/team/package'+requestQuery(first.request.request_id),{method:'POST',json:{},status:405});
  const nextCommand={operation_id:randomUUID(),request_id:first.request.request_id,expected_version:1,draft:fixtureDraft('dinner')};
  const next=o.envelope(await request('/owner/request',{method:'POST',json:nextCommand}),owner);assert.ok(o.matches(next.request,nextCommand));
  const historical=p.envelope(await request('/team/package'+requestQuery(first.request.request_id)),team);assert.deepEqual(historical.request,next.request);assert.equal(historical.current_attachment_state,'NONE_FOR_CURRENT_VERSION');assert.equal(historical.attachments.length,1);assert.equal(historical.attachments[0].state,'HISTORICAL_VERSION');assert.deepEqual(historical.attachments[0].receipt,attached.receipt);assert.deepEqual(historical.attachments[0].request_version_record,first.request);
  page(await request('/team/page'+requestQuery(first.request.request_id)),next.request,attached.receipt);assert.equal(steps.length,18);
  budget.check();return {schema:'veroxa.team-package-local-proof/v1',phase,requests:steps.length,steps,first:first.request,current:next.request,receipt:attached.receipt,canonical,historical,bytePins};
 }
 assert.equal(previous?.schema,'veroxa.team-package-local-proof/v1');assert.equal(previous.phase,'first');assert.equal(previous.requests,18);
 const record=o.record(previous.current,owner),receipt=a.receipt(previous.receipt,owner);
 const current=o.envelope(await request('/owner/request'+requestQuery(record.request_id)),owner);assert.deepEqual(current.request,record);
 assert.deepEqual(a.envelope(await request('/owner/attachment?operation_id='+receipt.command.operation_id),owner).receipt,receipt);
 const restored=p.envelope(await request('/team/package'+requestQuery(record.request_id)),team);assert.deepEqual(restored,previous.historical);
 page(await request('/team/page'+requestQuery(record.request_id)),record,receipt);assert.equal(steps.length,4);
 budget.check();return {schema:previous.schema,phase,requests:steps.length,total_requests:22,steps,request_id:record.request_id,receipt_id:receipt.receipt_id,historical:restored,scope:'Ordinary synthetic Worker HTTP flow only; no browser/framework/hosted or full database-integrity qualification.'};
 }finally{budget.close();}
}
