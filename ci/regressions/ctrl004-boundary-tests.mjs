import assert from 'node:assert/strict';
import {validateGrant,selectAuthority,validateSourceTree,verifyPhaseOrder,PHASES,GRANT_KEYS,canonical,sha,IMAGE,CONSUMED_AUTHORIZATION_ID,CONSUMED_COMMAND_ID} from './ctrl004-runtime-contract.mjs';
export function fixture(){
 const head='a'.repeat(40),base='f6ef6f09f76fc6a519ac30f6d774043c0887d4de',now=Date.parse('2026-10-01T00:01:00Z');
 const env={CTRL004_AUTHORIZATION_ID:'VXA-AUTH-CTRL004-RUNTIME-20261001-006',GITHUB_REPOSITORY:'farazmunirgohar-vxa/Veroxa-2.2',GITHUB_EVENT_NAME:'pull_request',GITHUB_RUN_ATTEMPT:'1',EXPECTED_HEAD_SHA:head};
 const repo={id:1353041974,full_name:env.GITHUB_REPOSITORY};
 const event={repository:repo,action:'synchronize',after:head,pull_request:{number:6,state:'open',draft:true,updated_at:'2026-10-01T00:00:03Z',head:{sha:head,ref:'proof/ctrl004',repo},base:{sha:base,ref:'fix/ctrl003-r1-manual-runtime-20260909',repo}}};
 const review_id='VXA-REVIEW-CTRL004-ACTIVATION-SYNTHETIC-001',review_comment_id=12344;
 const review={schema:'CTRL004-ACTIVATION-REVIEW/v1',review_id,reviewer_context_id:'root/ctrl004_synthetic_activation_review',reviewer_role:'FRESH_INDEPENDENT_ACTIVATION_REVIEWER',implementation_owner_state:'RELEASED',runtime_state:'NOT_DISPATCHED',authorization_id:env.CTRL004_AUTHORIZATION_ID,command_id:'VXA-CMD-CTRL004-RUNTIME-20261001-006',predecessor_authorization_id:CONSUMED_AUTHORIZATION_ID,predecessor_command_id:CONSUMED_COMMAND_ID,repository:env.GITHUB_REPOSITORY,repository_id:1353041974,pr:6,activation_commit:head,activation_tree:'b'.repeat(40),activation_parent:'c'.repeat(40),workflow_sha256:'f'.repeat(64),source_commit:'c'.repeat(40),source_tree:'d'.repeat(40),source_manifest_sha256:'e'.repeat(64),scope:'EXACT_ACTIVATION',verdict:'PASS',status:'FINAL',task_state_claim:'NONE'};
 const app={id:1144995,slug:'chatgpt-codex-connector'};
 const common={user:{id:287048686,login:'farazmunirgohar-vxa'},author_association:'OWNER',performed_via_github_app:app};
 const reviewComment={...common,id:review_comment_id,created_at:'2026-10-01T00:00:01Z',updated_at:'2026-10-01T00:00:01Z',html_url:`https://github.com/${env.GITHUB_REPOSITORY}/pull/6#issuecomment-${review_comment_id}`,body:canonical(review)};
 const grant={schema:'CTRL004-RUNTIME-GRANT/v2',authorization_id:env.CTRL004_AUTHORIZATION_ID,version:2,command_id:'VXA-CMD-CTRL004-RUNTIME-20261001-006',predecessor_authorization_id:CONSUMED_AUTHORIZATION_ID,predecessor_command_id:CONSUMED_COMMAND_ID,repository:env.GITHUB_REPOSITORY,repository_id:1353041974,pr:6,head,tree:'b'.repeat(40),activation_parent:'c'.repeat(40),source_commit:'c'.repeat(40),source_tree:'d'.repeat(40),source_manifest_sha256:'e'.repeat(64),workflow_sha256:'f'.repeat(64),activation_review_id:review_id,activation_review_comment_id:review_comment_id,activation_review_body_sha256:sha(reviewComment.body),base_ref:event.pull_request.base.ref,base_sha:base,head_ref:'proof/ctrl004',event:'synchronize',run_attempt:1,admitted_at:'2026-10-01T00:00:00Z',expires_at:'2026-10-01T00:20:00Z',max_job_ms:1200000,max_command_ms:180000,max_github_reads:2000,sql_allowed:true,hosted_invocations:1,external_spend_usd:0,postgres_image:IMAGE,node_version:'24.19.0',status:'active'};
 const comment={...common,id:12345,created_at:'2026-10-01T00:00:02Z',updated_at:'2026-10-01T00:00:02Z',html_url:`https://github.com/${env.GITHUB_REPOSITORY}/pull/6#issuecomment-12345`,body:canonical(grant)};
 return {grant,review,env,event,reviewComment,comment,now};
}
// Every malformed value is exercised independently in both grant time fields.
export const INVALID_GRANT_TIMES=Object.freeze([
 2000,3000,null,true,[],{},'',
 'October 1, 2026 00:00:00 UTC','2026-10-01T00:00:00','2026-10-01T00:00:00+01:00',
 '2026-10-01T00:00:00+00:00','2026-02-30T00:00:00Z','2027-02-30T00:00:00Z',
 '2025-02-29T00:00:00Z','1900-02-29T00:00:00Z','2026-04-31T00:00:00Z',
 '2026-13-01T00:00:00Z','2026-10-00T00:00:00Z','2026-10-01T24:00:00Z',
 '2026-10-01T00:60:00Z','2026-10-01T00:00:60Z','0000-01-01T00:00:00Z',
 '+010000-01-01T00:00:00Z','2026-1-01T00:00:00Z','2026-10-01t00:00:00z',
 ' 2026-10-01T00:00:00Z','2026-10-01T00:00:00Z\n','2026-10-01 00:00:00Z',
 '2026-10-01T00:00:00.Z','2026-10-01T00:00:00.1Z','2026-10-01T00:00:00.12Z',
 '2026-10-01T00:00:00.0000Z','2026-10-01T00:00:00.000001Z','2026-10-01T00:00:00.999999Z'
]);
export function runTimeBoundaryTests(){
 const {grant,event,env,now}=fixture();let checks=0;
 for(const field of ['admitted_at','expires_at'])for(const value of INVALID_GRANT_TIMES){
  assert.throws(()=>validateGrant({...grant,[field]:value},event,env,now),/runtime grant timestamp/,field+' '+JSON.stringify(value));checks++;
 }
 for(const [start,end]of [['2026-10-01T00:00:00Z','2026-10-01T00:00:01Z'],['2026-10-01T00:00:00.001Z','2026-10-01T00:00:00.003Z'],['2000-02-29T00:00:00Z','2000-03-01T00:00:00Z'],['0001-01-01T00:00:00Z','0001-01-01T00:00:01Z'],['9999-12-31T23:59:59.998Z','9999-12-31T23:59:59.999Z']]){
  const g={...grant,admitted_at:start,expires_at:end},a=Date.parse(start),b=Date.parse(end);
  assert.equal(validateGrant(g,event,env,a),g);checks++;
  assert.equal(validateGrant(g,event,env,b-1),g);checks++;
  assert.throws(()=>validateGrant(g,event,env,a-1),/expired or not yet active/);checks++;
  assert.throws(()=>validateGrant(g,event,env,b),/expired or not yet active/);checks++;
 }
 assert.throws(()=>validateGrant({...grant,expires_at:grant.admitted_at},event,env,now),/expired or not yet active/);checks++;
 for(const badNow of [NaN,Infinity,null,'0',now+0.5]){assert.throws(()=>validateGrant(grant,event,env,badNow),/runtime comparison clock/);checks++;}
 return checks;
}
export function runBoundaryTests(){
 const {grant:g,review,event:e,env,reviewComment,comment,now}=fixture();let checks=runTimeBoundaryTests();
 assert.equal(validateGrant(g,e,env,now),g);checks++;
 for(const key of GRANT_KEYS.filter(key=>!['activation_parent','activation_review_id','activation_review_comment_id','activation_review_body_sha256','predecessor_authorization_id','predecessor_command_id'].includes(key))){const copy={...g};delete copy[key];assert.throws(()=>validateGrant(copy,e,env,now),undefined,key);checks++;}
 for(const [key,value]of Object.entries({schema:'CTRL004-SOURCE-GRANT/v1',sql_allowed:false,status:'revoked',repository:'wrong/repo',repository_id:1,pr:5,head:'0'.repeat(40),base_sha:'0'.repeat(40),event:'opened',run_attempt:2,hosted_invocations:2,external_spend_usd:1,postgres_image:'postgres:latest',node_version:'24',max_job_ms:Infinity,max_github_reads:2001})){assert.throws(()=>validateGrant({...g,[key]:value},e,env,now),undefined,key);checks++;}
 assert.throws(()=>validateGrant(g,e,env,Date.parse(g.expires_at)));checks++;
 assert.throws(()=>validateGrant(g,e,env,Date.parse(g.admitted_at)-1));checks++;
 assert.equal(selectAuthority([[reviewComment,comment]],e,env,now).grant.head,g.head);checks++;
 assert.throws(()=>selectAuthority([[reviewComment,comment,comment]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[reviewComment,{...comment,user:{id:1,login:'farazmunirgohar-vxa'}}]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[reviewComment,{...comment,updated_at:'2026-10-01T00:00:03Z'}]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[reviewComment,comment,{...comment,id:12347,body:' '+comment.body}]],e,env,now));checks++;
 assert.equal(selectAuthority([[reviewComment,comment,{...comment,id:12348,body:'prose mentions '+g.authorization_id}]],e,env,now).grant.head,g.head);checks++;
 assert.throws(()=>selectAuthority([[reviewComment,comment,{...comment,id:12349,body:'{"schema":"CTRL004-RUNTIME-GRANT/v2","authorization_id":"'+g.authorization_id+'"'}]],e,env,now),/malformed authority record/);checks++;
 const revoke={...comment,id:12346,html_url:comment.html_url.replace('12345','12346'),body:canonical({schema:'CTRL004-RUNTIME-REVOCATION/v2',authorization_id:g.authorization_id,version:2,head:g.head,reason_sha256:'0'.repeat(64)})};
 assert.throws(()=>selectAuthority([[reviewComment,comment,revoke]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([Array.from({length:100},(_,i)=>({...comment,id:i+1,user:{id:0}}))],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[reviewComment,comment],[]],e,env,now));checks++;
 const expected=PHASES.map(name=>({name,status:'COMPLETE'}));assert.equal(verifyPhaseOrder(expected),true);checks++;
 for(let i=0;i<expected.length;i++){assert.throws(()=>verifyPhaseOrder(expected.filter((_,j)=>j!==i)));checks++;}
 const source=[{path:'safe.txt',bytes:4,sha256:sha('safe')}],bytes=new Map([['safe.txt',Buffer.from('safe')],['.github/workflows/ctrl004.yml',Buffer.from('workflow')]]),sg={...g,source_manifest_sha256:sha(canonical(source)),workflow_sha256:sha('workflow')};
 assert.equal(validateSourceTree(bytes,source,sha('workflow'),sg),true);checks++;
 const changed=new Map(bytes);changed.set('safe.txt',Buffer.from('evil'));assert.throws(()=>validateSourceTree(changed,source,sha('workflow'),sg));checks++;
 const extra=new Map(bytes);extra.set('extra.txt',Buffer.from('new'));assert.throws(()=>validateSourceTree(extra,source,sha('workflow'),sg));checks++;
 console.log(JSON.stringify({status:'CTRL004_BOUNDARY_SYNTHETIC_CHECKS_COMPLETE',checks,sql_executed:false,docker_executed:false,task_state_claim:'NONE'}));return checks;
}
