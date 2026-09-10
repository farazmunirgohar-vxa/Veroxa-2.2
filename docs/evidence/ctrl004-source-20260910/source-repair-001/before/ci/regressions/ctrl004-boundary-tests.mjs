import assert from 'node:assert/strict';
import {validateGrant,selectAuthority,validateSourceTree,verifyPhaseOrder,PHASES,GRANT_KEYS,canonical,sha,IMAGE} from './ctrl004-runtime-contract.mjs';
export function fixture(){
 const head='a'.repeat(40),base='f6ef6f09f76fc6a519ac30f6d774043c0887d4de',now=Date.parse('2026-10-01T00:01:00Z');
 const env={CTRL004_AUTHORIZATION_ID:'VXA-AUTH-CTRL004-RUNTIME-SYNTHETIC-001',GITHUB_REPOSITORY:'farazmunirgohar-vxa/Veroxa-2.2',GITHUB_EVENT_NAME:'pull_request',GITHUB_RUN_ATTEMPT:'1',EXPECTED_HEAD_SHA:head};
 const repo={id:1353041974,full_name:env.GITHUB_REPOSITORY};
 const event={repository:repo,action:'synchronize',after:head,pull_request:{number:6,state:'open',draft:true,head:{sha:head,ref:'proof/ctrl004',repo},base:{sha:base,ref:'fix/ctrl003-r1-manual-runtime-20260909',repo}}};
 const grant={schema:'CTRL004-RUNTIME-GRANT/v1',authorization_id:env.CTRL004_AUTHORIZATION_ID,version:1,command_id:'VXA-CMD-CTRL004-RUNTIME-SYNTHETIC-001',repository:env.GITHUB_REPOSITORY,repository_id:1353041974,pr:6,head,tree:'b'.repeat(40),source_commit:'c'.repeat(40),source_tree:'d'.repeat(40),source_manifest_sha256:'e'.repeat(64),workflow_sha256:'f'.repeat(64),base_ref:event.pull_request.base.ref,base_sha:base,head_ref:'proof/ctrl004',event:'synchronize',run_attempt:1,admitted_at:'2026-10-01T00:00:00Z',expires_at:'2026-10-01T00:20:00Z',max_job_ms:1200000,max_command_ms:180000,max_github_reads:2000,sql_allowed:true,hosted_invocations:1,external_spend_usd:0,postgres_image:IMAGE,node_version:'24.19.0',status:'active'};
 const comment={id:12345,user:{id:287048686,login:'farazmunirgohar-vxa'},created_at:'2026-10-01T00:00:01Z',updated_at:'2026-10-01T00:00:01Z',html_url:`https://github.com/${env.GITHUB_REPOSITORY}/pull/6#issuecomment-12345`,body:canonical(grant)};
 return {grant,env,event,comment,now};
}
export function runBoundaryTests(){
 const {grant:g,event:e,env,comment,now}=fixture();let checks=0;
 assert.equal(validateGrant(g,e,env,now),g);checks++;
 for(const key of GRANT_KEYS){const copy={...g};delete copy[key];assert.throws(()=>validateGrant(copy,e,env,now),undefined,key);checks++;}
 for(const [key,value]of Object.entries({schema:'CTRL004-SOURCE-GRANT/v1',sql_allowed:false,status:'revoked',repository:'wrong/repo',repository_id:1,pr:5,head:'0'.repeat(40),base_sha:'0'.repeat(40),event:'opened',run_attempt:2,hosted_invocations:2,external_spend_usd:1,postgres_image:'postgres:latest',node_version:'24',max_job_ms:Infinity,max_github_reads:2001})){assert.throws(()=>validateGrant({...g,[key]:value},e,env,now),undefined,key);checks++;}
 assert.throws(()=>validateGrant(g,e,env,Date.parse(g.expires_at)));checks++;
 assert.throws(()=>validateGrant(g,e,env,Date.parse(g.admitted_at)-1));checks++;
 assert.equal(selectAuthority([[comment]],e,env,now).grant.head,g.head);checks++;
 assert.throws(()=>selectAuthority([[comment,comment]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[{...comment,user:{id:1,login:'farazmunirgohar-vxa'}}]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[{...comment,updated_at:'2026-10-01T00:00:02Z'}]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[comment,{...comment,id:12347,body:' '+comment.body}]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[comment,{...comment,id:12348,body:'malformed '+g.authorization_id}]],e,env,now));checks++;
 const revoke={...comment,id:12346,html_url:comment.html_url.replace('12345','12346'),body:canonical({schema:'CTRL004-RUNTIME-REVOCATION/v1',authorization_id:g.authorization_id,version:1,head:g.head,reason_sha256:'0'.repeat(64)})};
 assert.throws(()=>selectAuthority([[comment,revoke]],e,env,now));checks++;
 assert.throws(()=>selectAuthority([Array.from({length:100},(_,i)=>({...comment,id:i+1,user:{id:0}}))],e,env,now));checks++;
 assert.throws(()=>selectAuthority([[comment],[]],e,env,now));checks++;
 const expected=PHASES.map(name=>({name,status:'COMPLETE'}));assert.equal(verifyPhaseOrder(expected),true);checks++;
 for(let i=0;i<expected.length;i++){assert.throws(()=>verifyPhaseOrder(expected.filter((_,j)=>j!==i)));checks++;}
 const source=[{path:'safe.txt',bytes:4,sha256:sha('safe')}],bytes=new Map([['safe.txt',Buffer.from('safe')],['.github/workflows/ctrl004.yml',Buffer.from('workflow')]]),sg={...g,source_manifest_sha256:sha(canonical(source)),workflow_sha256:sha('workflow')};
 assert.equal(validateSourceTree(bytes,source,sha('workflow'),sg),true);checks++;
 const changed=new Map(bytes);changed.set('safe.txt',Buffer.from('evil'));assert.throws(()=>validateSourceTree(changed,source,sha('workflow'),sg));checks++;
 const extra=new Map(bytes);extra.set('extra.txt',Buffer.from('new'));assert.throws(()=>validateSourceTree(extra,source,sha('workflow'),sg));checks++;
 console.log(JSON.stringify({status:'CTRL004_BOUNDARY_SYNTHETIC_CHECKS_COMPLETE',checks,sql_executed:false,docker_executed:false,task_state_claim:'NONE'}));return checks;
}
