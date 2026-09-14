// Live read-only GitHub adapter. Synthetic fixtures never import this module.
// Tokens are headers only and are excluded from arguments and evidence.
import * as fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join,isAbsolute} from 'node:path';
import {selectAuthority,MAX_PAGES,MAX_READS,REPOSITORY,canonical,sha} from './ctrl004-runtime-contract.mjs';
import {persistAuthorityResponseBody} from './ctrl004-evidence.mjs';
export async function readLiveAuthority(env=process.env){
 const evidence=env.CTRL004_RUNTIME_EVIDENCE_DIR,cap=Number(env.CTRL004_MAX_GITHUB_READS);
 if(!evidence||!isAbsolute(evidence)||!Number.isSafeInteger(cap)||cap<1||cap>MAX_READS||!env.GITHUB_TOKEN)throw Error('missing live authority adapter inputs');
 const event=JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
 if(!Number.isSafeInteger(event.pull_request?.number)||event.pull_request.number<=5)throw Error('invalid future runtime PR');
 const dir=join(evidence,'authority-reads');fs.mkdirSync(dir,{recursive:true});
 const reserve=()=>{for(let i=1;i<=cap;i++){const p=join(dir,String(i).padStart(5,'0')+'.json');try{const fd=fs.openSync(p,'wx',0o600);fs.closeSync(fd);return p;}catch(e){if(e.code!=='EEXIST')throw e;}}throw Error('GitHub read budget exhausted');};
 const batch_id=randomUUID();
 async function get(kind,page,url){
  const path=reserve(),record={batch_id,kind,page,url,started_at:new Date().toISOString(),status:'STARTED'};fs.writeFileSync(path,canonical(record));
  try{
   const response=await fetch(url,{headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${env.GITHUB_TOKEN}`,'X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(10000),redirect:'error'});
   const raw=await response.text(),response_bytes=Buffer.byteLength(raw),response_sha256=sha(raw);Object.assign(record,{http_status:response.status,response_bytes,response_sha256});
   if(response_bytes<=8*1024*1024)record.response_body_path=persistAuthorityResponseBody(evidence,raw);
   else throw Error('authority response exceeds bounded transport reservation');
   if(!response.ok)throw Error('GitHub authority read failed');const data=JSON.parse(raw);record.status='COMPLETE';return data;
  }catch(e){record.status='FAILED';record.error=e.message;throw e;}
  finally{record.finished_at=new Date().toISOString();fs.writeFileSync(path,canonical(record));}
 }
 const live=await get('pull',0,`https://api.github.com/repos/${REPOSITORY}/pulls/${event.pull_request.number}`),pages=[];
 for(let page=1;page<=MAX_PAGES;page++){
  const comments=await get('comments',page,`https://api.github.com/repos/${REPOSITORY}/issues/${event.pull_request.number}/comments?per_page=100&page=${page}`);
  if(!Array.isArray(comments))throw Error('invalid comments response');pages.push(comments);if(comments.length<100)break;
 }
 const selected=selectAuthority(pages,{...event,pull_request:live},env);
 // Also validate the immutable triggering event, not just the current PR response.
 const original=selectAuthority(pages,event,env);
 if(original.comment.id!==selected.comment.id||selected.grant.max_github_reads!==cap)throw Error('event or read allocation differs from grant');
 const result={batch_id,grant:selected.grant,comment_id:selected.comment.id,body_sha256:sha(selected.comment.body),activation_review:{review:selected.review,comment_id:selected.review_comment.id,body_sha256:sha(selected.review_comment.body),created_at:selected.review_comment.created_at},read_at:new Date().toISOString()};
 if(env.CTRL004_ADMITTED_GRANT_SHA256&&result.body_sha256!==env.CTRL004_ADMITTED_GRANT_SHA256)throw Error('admitted grant bytes changed');
 return result;
}
