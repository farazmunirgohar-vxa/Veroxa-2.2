import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fixture,INVALID_GRANT_TIMES,runTimeBoundaryTests} from './ctrl004-boundary-tests.mjs';
import {canonical,sha} from './ctrl004-runtime-contract.mjs';
import {readLiveAuthority} from './ctrl004-authority-adapter.mjs';
import {readAuthorityResponseBody} from './ctrl004-evidence.mjs';

test('both runtime timestamps have strict type, UTC grammar, calendar and precision boundaries',()=>assert.equal(runTimeBoundaryTests(),94));
test('actual authority adapter rejects malformed times with complete mocked PR/comments and zero network',async()=>{
 const parent=process.env.CTRL004_TIME_TEST_EVIDENCE_DIR??tmpdir();fs.mkdirSync(parent,{recursive:true});
 const root=fs.mkdtempSync(join(parent,'ctrl004-time-')),rows=[],originalFetch=globalThis.fetch,originalNow=Date.now;
 const f=fixture();Date.now=()=>f.now;
 try{
  const cases=[...['admitted_at','expires_at'].flatMap(field=>INVALID_GRANT_TIMES.map(value=>({label:field+' '+JSON.stringify(value),change:{[field]:value},accepted:false}))),
   {label:'valid seconds',change:{},accepted:true},
   {label:'valid milliseconds',change:{admitted_at:'2026-10-01T00:00:00.001Z',expires_at:'2026-10-01T00:20:00.999Z'},accepted:true},
   {label:'admission equality',change:{admitted_at:'2026-10-01T00:01:00.000Z'},accepted:true},
   {label:'expiry equality',change:{expires_at:'2026-10-01T00:01:00.000Z'},accepted:false},
   {label:'one millisecond before admission',change:{admitted_at:'2026-10-01T00:01:00.001Z'},accepted:false}];
  for(const [index,c]of cases.entries()){
   const evidence=join(root,String(index).padStart(3,'0'));fs.mkdirSync(evidence);
   const grant={...f.grant,...c.change},comment={...f.comment,body:canonical(grant)},eventPath=join(evidence,'event.json');fs.writeFileSync(eventPath,canonical(f.event));
   const urls=[`https://api.github.com/repos/${grant.repository}/pulls/${grant.pr}`,`https://api.github.com/repos/${grant.repository}/issues/${grant.pr}/comments?per_page=100&page=1`],requests=[];
   globalThis.fetch=async(url,options)=>{
    assert.equal(url,urls[requests.length]);assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer SYNTHETIC-NONCREDENTIAL');requests.push(url);
    return new Response(canonical(requests.length===1?f.event.pull_request:[f.reviewComment,comment]),{status:200,headers:{'Content-Type':'application/json'}});
   };
   let accepted=false,error=null;
   try{const result=await readLiveAuthority({...f.env,GITHUB_TOKEN:'SYNTHETIC-NONCREDENTIAL',CTRL004_RUNTIME_EVIDENCE_DIR:evidence,CTRL004_MAX_GITHUB_READS:'2000',GITHUB_EVENT_PATH:eventPath});accepted=true;assert.equal(result.body_sha256,sha(comment.body));}
   catch(e){error=e.message;}
   if(index<INVALID_GRANT_TIMES.length*2&&!accepted)assert.match(error,/runtime grant timestamp/,'malformed time must reject at timestamp validation');
   assert.deepEqual(requests,urls,'complete mocked responses consumed');
   const receipts=fs.readdirSync(join(evidence,'authority-reads')).sort().map(p=>JSON.parse(fs.readFileSync(join(evidence,'authority-reads',p))));
   assert.equal(receipts.length,2);assert.ok(receipts.every(r=>{const body=readAuthorityResponseBody(r,{root:evidence});return r.status==='COMPLETE'&&r.http_status===200&&sha(body)===r.response_sha256;}));
   rows.push({...c,accepted_observed:accepted,error,requests,receipts,network_calls:0,sql_executed:false});
  }
 }finally{globalThis.fetch=originalFetch;Date.now=originalNow;}
 const report={schema:'CTRL004-TIME-ADAPTER-REGRESSIONS/v1',evidence_root:root,rows,network_calls:0,sql_executed:false,task_state_claim:'NONE'};
 fs.writeFileSync(join(root,'results.json'),canonical(report));
 console.log(canonical({status:'TIME_ADAPTER_OBSERVATIONS_RECORDED',evidence_root:root,cases:rows.length,network_calls:0,sql_executed:false}));
 assert.deepEqual(rows.filter(r=>r.accepted!==r.accepted_observed).map(r=>r.label),[],'exact live adapter must reject every malformed grant timestamp');
});
