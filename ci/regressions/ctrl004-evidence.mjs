import * as fs from 'node:fs';
import {join,dirname,resolve,relative,isAbsolute} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {verifyCaptureTree} from '../../scripts/test-ctrl003-r1-runtime.mjs';
import {PHASES,SQL_PHASES,verifyPhaseOrder,selectAuthority,canonical,sha,parseCtrl004Fingerprint,parseCtrl004FingerprintEvidence,compareCtrl004FingerprintEvidence,readCtrl004FingerprintJSON,FINGERPRINT_LIMITS,validateSourceManifestReservation} from './ctrl004-runtime-contract.mjs';
import {verifyBootstrapCapture,BOOTSTRAP_DENIALS,DENIAL_CASES,DENIAL_DATABASE,DENIAL_FIXTURE,denialVariables,parseDenialState} from './ctrl004-source-contract.mjs';
export function verifyBootstrapEvidence(r,id){return verifyBootstrapCapture(r,id);}
import {verifyRequiredOperations,orderRecords,operationCounts} from './ctrl004-operations.mjs';
export const AUTHORITY_TRANSPORT_LIMITS=Object.freeze({response_bytes:8*1024*1024,receipt_bytes:1024*1024,raw_response_bytes:512*1024*1024,authority_bytes:16*1024*1024,overall_bytes:32*1024*1024});
const authorityBodyReference=r=>typeof r?.response_body_path==='string'&&/^authority-bodies\/[a-f0-9]{64}\.json$/.test(r.response_body_path)&&r.response_body_path===`authority-bodies/${r.response_sha256}.json`?r.response_body_path:null;
function boundedAuthorityBody(path){
 const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>AUTHORITY_TRANSPORT_LIMITS.response_bytes)throw Error('authority response exceeds bounded transport reservation');const bytes=Buffer.alloc(stat.size);let size=0,n;while(size<bytes.length&&(n=fs.readSync(fd,bytes,size,bytes.length-size,null))>0)size+=n;if(size!==bytes.length)throw Error('partial authority response body');return bytes;}finally{fs.closeSync(fd);}
}
export function persistAuthorityResponseBody(evidence,body){
 if(typeof evidence!=='string'||!isAbsolute(evidence)||typeof body!=='string'||Buffer.byteLength(body)>AUTHORITY_TRANSPORT_LIMITS.response_bytes)throw Error('authority response exceeds bounded transport reservation');
 const bytes=Buffer.from(body,'utf8');if(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)!==body)throw Error('authority response body is not lossless UTF-8');
 const digest=sha(bytes),reference=`authority-bodies/${digest}.json`,path=join(evidence,reference),bodyDirectory=dirname(path);fs.mkdirSync(bodyDirectory,{recursive:true});
 if(fs.lstatSync(bodyDirectory).isSymbolicLink())throw Error('symlink authority response body directory');
 try{const fd=fs.openSync(path,'wx',0o600);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 catch(error){if(error.code!=='EEXIST')throw error;const saved=boundedAuthorityBody(path);if(saved.length!==bytes.length||sha(saved)!==digest||!saved.equals(bytes))throw Error('existing authority response body identity mismatch');}
 return reference;
}
export function readAuthorityResponseBody(receipt,{root}={}){
 const inline=typeof receipt?.response_body==='string',hasReference=receipt?.response_body_path!==undefined;
 if(inline&&hasReference)throw Error('ambiguous authority response body');
 if(inline)return receipt.response_body;
 const reference=authorityBodyReference(receipt);if(!reference||typeof root!=='string')throw Error('missing authority response body reference');
 const bytes=boundedAuthorityBody(join(resolve(root),reference));
 if(bytes.length!==receipt.response_bytes||sha(bytes)!==receipt.response_sha256)throw Error('authority response body identity mismatch');
 // Fatal decoding preserves byte identity; ignoreBOM keeps a literal leading U+FEFF.
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
export function validateAuthorityTransportReservation(receipts,{root}={}){
 if(!Array.isArray(receipts))throw Error('authority transport receipts must be an array');
 let responseBytes=0,evidenceBytes=0;const bodies=new Map();
 for(const r of receipts){
  const body=readAuthorityResponseBody(r,{root});
  if(r?.status!=='COMPLETE'||!Number.isSafeInteger(r.response_bytes)||r.response_bytes<0||Buffer.byteLength(body)!==r.response_bytes||sha(body)!==r.response_sha256)throw Error('incomplete authority transport receipt');
  if(r.response_bytes>AUTHORITY_TRANSPORT_LIMITS.response_bytes)throw Error('authority response exceeds bounded transport reservation');
  const receiptBytes=Buffer.byteLength(canonical(r));if(receiptBytes>AUTHORITY_TRANSPORT_LIMITS.receipt_bytes)throw Error('authority receipt exceeds per-file transport reservation');
  responseBytes+=r.response_bytes;evidenceBytes+=receiptBytes;
  if(authorityBodyReference(r)){const prior=bodies.get(r.response_sha256);if(prior!==undefined&&prior!==body)throw Error('authority response body hash collision');if(prior===undefined){bodies.set(r.response_sha256,body);evidenceBytes+=r.response_bytes;}}
  if(!Number.isSafeInteger(responseBytes)||!Number.isSafeInteger(evidenceBytes)||responseBytes>AUTHORITY_TRANSPORT_LIMITS.raw_response_bytes||evidenceBytes>AUTHORITY_TRANSPORT_LIMITS.authority_bytes)throw Error('authority evidence exceeds bounded cumulative transport reservation');
 }
 return {reads:receipts.length,response_bytes:responseBytes,evidence_bytes:evidenceBytes,remaining_evidence_bytes:AUTHORITY_TRANSPORT_LIMITS.authority_bytes-evidenceBytes};
}
const listFiles=directory=>{const out=[];if(fs.lstatSync(directory).isSymbolicLink())throw Error('symlink evidence');for(const e of fs.readdirSync(directory,{withFileTypes:true})){const p=join(directory,e.name);if(e.isSymbolicLink())throw Error('symlink evidence');if(e.isDirectory())out.push(...listFiles(p));else if(e.isFile())out.push(p);else throw Error('non-file evidence');}return out.sort();};
const safeRelative=p=>typeof p==='string'&&/^[A-Za-z0-9._/-]+$/.test(p)&&!isAbsolute(p)&&!p.split('/').some(x=>!x||x==='.'||x==='..');
const strictJSON=b=>{const s=Buffer.isBuffer(b)?b.toString():b,v=JSON.parse(s);if(JSON.stringify(v)!==s)throw Error('noncanonical transport manifest');return v;};
const read=p=>JSON.parse(fs.readFileSync(p));
function fingerprintBytes(path,maxBytes){
 const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>maxBytes)throw Error('fingerprint evidence raw-byte bound');const bytes=Buffer.alloc(maxBytes+1);let size=0,n;while(size<bytes.length&&(n=fs.readSync(fd,bytes,size,bytes.length-size,null))>0)size+=n;if(size>maxBytes)throw Error('fingerprint evidence raw-byte bound');return bytes.subarray(0,size);}finally{fs.closeSync(fd);}
}
const fingerprintJSON=(path,maxBytes)=>readCtrl004FingerprintJSON(fingerprintBytes(path,maxBytes),{maxBytes});
function fingerprintPayloadEvidence(directory,phases,name){
 const matches=phases.filter(p=>p.name===name),phase=matches[0];if(matches.length!==1||!Array.isArray(phase.capture_paths)||phase.capture_paths.some(p=>!safeRelative(p))||new Set(phase.capture_paths).size!==phase.capture_paths.length)throw Error('fingerprint phase missing or ambiguous '+name);
 const records=phase.capture_paths.map(p=>join(directory,p)).filter(p=>p.endsWith('/metadata.json')).map(p=>({...read(p),path:p})).filter(m=>m.command==='psql');
 if(records.length!==1)throw Error('fingerprint psql capture missing or ambiguous '+name);const record=records[0];
 const parsed=parseCtrl004FingerprintEvidence(fingerprintBytes(join(dirname(record.path),'stdout.bin'),FINGERPRINT_LIMITS.stdout_bytes)),saved=fingerprintJSON(join(directory,name+'.json'),FINGERPRINT_LIMITS.payload_record_bytes),expected={schema:'CTRL004-CANONICAL-FINGERPRINT/v1',phase:name,digest:parsed.digest,payload:parsed.payload,payload_utf8_bytes:parsed.bytes,task_state_claim:'NONE'};
 if(canonical(saved)!==canonical(expected))throw Error('canonical fingerprint payload evidence mismatch '+name);
 return parsed;
}
export function verifyFingerprintComparisonEvidence(directory,phases,name){
 const pair=name==='noop'?['fingerprint-before-noop','fingerprint-after-noop']:name==='restore'?['fingerprint-before-backup','fingerprint-after-restore']:null;
 if(!pair)throw Error('invalid fingerprint comparison name');
 const before=fingerprintPayloadEvidence(directory,phases,pair[0]),after=fingerprintPayloadEvidence(directory,phases,pair[1]),expected={...compareCtrl004FingerprintEvidence(before,after),task_state_claim:'NONE'},saved=fingerprintJSON(join(directory,'fingerprint-comparison-'+name+'.json'),FINGERPRINT_LIMITS.comparison_bytes);
 if(canonical(saved)!==canonical(expected))throw Error('fingerprint comparison evidence mismatch '+name);
 return expected;
}
export function validateTransportReservation({source,authority,other}){
 if(![source,authority,other].every(n=>Number.isSafeInteger(n)&&n>=0)||source>8388608||authority>AUTHORITY_TRANSPORT_LIMITS.authority_bytes||other>8388608||source+authority+other>AUTHORITY_TRANSPORT_LIMITS.overall_bytes)throw Error('complete proof exceeds source/authority/other transport reservation');
 return true;
}
// Complete evidence admission uses the same digest/shape/resource contract as
// the live source phase. Inventory size is derived from the bound manifest;
// path closure is then proved by the exact captured git and validator calls.
export function validateEvidenceSourceManifest(source,grant){return validateSourceManifestReservation(source,grant?.source_manifest_sha256);}
export function verifyFailureCaptureLinkage(phases,metadataPaths){
 const modern=phases.some(p=>p.schema==='CTRL004_PHASE_CAPTURE/v2'),seen=new Set(),actual=new Set(metadataPaths);
 if(actual.size!==metadataPaths.length)throw Error('duplicate raw failure capture');
 for(const p of phases){
  if(modern&&(p.schema!=='CTRL004_PHASE_CAPTURE/v2'||!['COMPLETE','FAILED'].includes(p.status)||!Number.isFinite(Date.parse(p.finished_at))||p.status==='FAILED'&&(typeof p.error!=='string'||!p.error)))throw Error('failed phase not closed with precise error');
  if(!Array.isArray(p.capture_paths))throw Error('missing phase capture list');
  for(const path of p.capture_paths){if(!safeRelative(path)||seen.has(path)||!actual.has(path))throw Error('duplicate or nonexistent failure phase capture');seen.add(path);}
 }
 const unclaimed=metadataPaths.filter(p=>!seen.has(p));if(modern&&unclaimed.length)throw Error('new failed phase omitted capture ownership');
 return {status:unclaimed.length?'INCOMPLETE_LEGACY':'COMPLETE',unclaimed,modern};
}
function inspectFailedEvidence(directory,all){
 const paths=all.filter(p=>p.endsWith('/metadata.json')).map(p=>relative(directory,p)),phases=read(join(directory,'phases.json'));
 const linkage=verifyFailureCaptureLinkage(phases,paths),registries=all.filter(p=>p.endsWith('/capture-inventory.json'));let captureIntegrity=registries.length?'COMPLETE':'NOT_STARTED',captureError=null;
 try{for(const p of registries)verifyCaptureTree(dirname(p));}catch(error){captureIntegrity='INCOMPLETE';captureError=error.message;}
 let fingerprintDiagnostics='NOT_APPLICABLE',fingerprintDiagnosticError=null;
 try{const identity=read(join(directory,'identity.json')),failed=phases.find(p=>p.status==='FAILED');if(identity.receipt?.grant?.schema==='CTRL004-RUNTIME-GRANT/v2'&&['fingerprint-after-noop','fingerprint-after-restore'].includes(failed?.name)){const comparison=verifyFingerprintComparisonEvidence(directory,phases,failed.name==='fingerprint-after-noop'?'noop':'restore');if(comparison.equal)throw Error('failed fingerprint phase has equal comparison');if(!comparison.complete)throw Error('verified bounded fingerprint prefix: '+comparison.truncation.reason);fingerprintDiagnostics='COMPLETE';}}
 catch(error){fingerprintDiagnostics='INCOMPLETE';fingerprintDiagnosticError=error.message;}
 return {status:'PRESERVED_FAILURE_NOT_COMPLETE_PROOF',runtime_complete:false,capture_integrity:captureIntegrity,capture_error:captureError,phase_linkage:linkage,fingerprint_diagnostics:fingerprintDiagnostics,fingerprint_diagnostic_error:fingerprintDiagnosticError};
}
export function verifyCtrl004Evidence(directory,{allowFailure=false}={}){
 const all=listFiles(directory),result=read(join(directory,'result.json'));
 if(allowFailure&&result.status==='RUNTIME_FAILED')return inspectFailedEvidence(directory,all);
 const identity=read(join(directory,'identity.json')),grant=identity.receipt.grant;
 if(identity.task_state_claim!=='NONE')throw Error('task claim in runtime evidence');
 if(result.task_state_claim!=='NONE'||result.status!=='RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION'){if(allowFailure&&result.status==='RUNTIME_FAILED')return inspectFailedEvidence(directory,all);throw Error('runtime failure or missing complete result');}
 verifyPhaseOrder(read(join(directory,'phases.json')));
 for(const sub of ['commands','test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'])verifyCaptureTree(join(directory,sub));
 const phases=read(join(directory,'phases.json')),metadata=all.filter(p=>p.endsWith('/metadata.json')).map(p=>({...read(p),path:p}));
 const phaseRecords=p=>orderRecords(metadata.filter(m=>p.capture_paths.includes(relative(directory,m.path))));
 const readStream=(m,s)=>fs.readFileSync(join(dirname(m.path),s+'.bin'),'utf8');
 const payload=p=>phaseRecords(p).filter(m=>!m.args.includes('--authority-read'));
 const startRecords=payload(phases.find(p=>p.name==='start')),container=readStream(startRecords[1],'stdout').trim();
 if(!/^[a-f0-9]{64}$/.test(container))throw Error('container identity absent');
 const source=read(join(directory,'source-manifest.json'));validateEvidenceSourceManifest(source,grant);
 const migrationNames=['001_build_control_ctrl001.sql','002_build_control_program_dag.sql','003_build_control_coordinator_safety.sql','004_build_control_action_authority.sql'];
 const bindings={root:identity.root,run_id:identity.run_id,container,hashes:migrationNames.map(n=>source.find(f=>f.path==='db/migrations/'+n)?.sha256)};
 if(bindings.hashes.some(h=>!h))throw Error('migration hashes missing');
 for(const p of phases)if(!['source','admission'].includes(p.name))verifyRequiredOperations(p.name,bindings,payload(p),readStream);
 const sourceOps=payload(phases.find(p=>p.name==='source')),names=source.map(f=>f.path);
 const expectedSource=[['git',['rev-parse','HEAD'],grant.head],['git',['rev-parse','HEAD^{tree}'],grant.tree],['git',['rev-list','--parents','-n','1','HEAD'],grant.head+' '+grant.activation_parent],['git',['status','--porcelain'],''],['git',['merge-base','--is-ancestor',grant.source_commit,grant.head],''],['git',['rev-parse',grant.source_commit+'^{tree}'],grant.source_tree],['git',['ls-tree','-r','--name-only',grant.source_commit],names.join('\n')],...source.map(f=>['git',['show',grant.source_commit+':'+f.path],null,f]),['git',['ls-tree','-r','--name-only','HEAD'],[...names,'.github/workflows/ctrl004.yml'].sort().join('\n')],['node',['scripts/validate-ctrl004.mjs','--allow-activated-workflow','--expected-source-commit',grant.source_commit],null]];
 if(sourceOps.length!==expectedSource.length)throw Error('source operation inventory');
 for(let i=0;i<sourceOps.length;i++){const m=sourceOps[i],[command,args,value,file]=expectedSource[i],raw=fs.readFileSync(join(dirname(m.path),'stdout.bin'));if(m.command!==command||canonical(m.args)!==canonical(args)||m.exit_status!==0||m.cwd!==identity.root||value!==null&&raw.toString().trim()!==value||file&&(sha(raw)!==file.sha256||raw.length!==file.bytes))throw Error('source operation identity/output');}
 if(JSON.parse(readStream(sourceOps.at(-1),'stdout')).status!=='CTRL004_SOURCE_CHECKS_COMPLETE_AWAITING_AUDIT')throw Error('source validation evidence');
 if(payload(phases[0]).length!==0||phaseRecords(phases[0]).length!==1)throw Error('admission operation inventory');

 const seen=new Set();
 for(const p of phases){if(!Array.isArray(p.capture_paths)||!p.capture_paths.length)throw Error('phase capture omission');for(const path of p.capture_paths){if(!safeRelative(path)||seen.has(path))throw Error('duplicate phase capture');seen.add(path);}}
 if(seen.size!==metadata.length||metadata.some(m=>!seen.has(relative(directory,m.path))))throw Error('unclaimed command evidence');
 for(const p of phases){const core=phaseRecords(p).filter(m=>m.command==='psql');if(SQL_PHASES[p.name]&&p.name!=='checksum-conflict'){
  if(core.length!==1||core[0].args.at(-1)!==join(identity.root,p.name==='failure'||p.name==='install'||p.name==='noop'||p.name==='checksum-conflict'?'db/bootstrap':'db/tests',SQL_PHASES[p.name]))throw Error('required SQL operation missing '+p.name);
  const m=core[0],out=fs.readFileSync(join(dirname(m.path),'stdout.bin'),'utf8'),err=fs.readFileSync(join(dirname(m.path),'stderr.bin'),'utf8');
  if(m.exit_status!==(p.name==='failure'?3:p.name==='checksum-conflict'?3:0))throw Error('required SQL status '+p.name);
  if(p.name==='failure'&&(!err.includes('22012')||!err.includes('division by zero')))throw Error('rollback counterexample missing');
  if(['install','noop','checksum-conflict'].includes(p.name))verifyBootstrapEvidence({status:m.exit_status,captureComplete:m.capture_complete,signal:m.signal,error:m.error,stdout:out,stderr:err},p.name==='checksum-conflict'?'wrong-checksum-004':p.name);
  if(p.name==='adversarial'&&!out.includes('ctrl004-adversarial-sql-ok'))throw Error('adversarial completion missing');
 }
 if(['budget-race','consent-race','revocation-race'].includes(p.name)){if(core.length!==2||core.some(m=>m.exit_status!==0)||Math.max(...core.map(m=>Date.parse(m.started_at)))>=Math.min(...core.map(m=>Date.parse(m.finished_at))))throw Error('race overlap or result missing');}
 }
 // Reconstruct every native case from exact closed operations, not summary rows.
 const denialPhase=phases.find(p=>p.name==='checksum-conflict'),denialCore=phaseRecords(denialPhase).filter(m=>m.command==='psql');
 const boots=denialCore.filter(m=>m.args.at(-1)===join(identity.root,'db/bootstrap/bootstrap_ctrl004.psql'));
 if(boots.length!==DENIAL_CASES.length)throw Error('native bootstrap denial case omission');
 for(const [i,id]of DENIAL_CASES.entries()){const m=boots[i];verifyBootstrapEvidence({status:m.exit_status,captureComplete:m.capture_complete,signal:m.signal,error:m.error,stdout:readStream(m,'stdout'),stderr:readStream(m,'stderr')},id);}
 const denialSummary=read(join(directory,'bootstrap-denials.json'));
 if(denialSummary.status!=='COMPLETE'||denialSummary.database!==DENIAL_DATABASE||denialSummary.positive_install_phase!=='install'||denialSummary.clone_absent!==true||denialSummary.primary_unchanged!==true||denialSummary.task_state_claim!=='NONE'||canonical(denialSummary.cases.map(x=>x.id))!==canonical(DENIAL_CASES)||denialSummary.cases.some(x=>x.status!=='COMPLETE'||x.baseline!==x.after))throw Error('native denial suite summary incomplete');
 const fp=name=>{const m=phaseRecords(phases.find(p=>p.name===name)).find(m=>m.command==='psql');return parseCtrl004Fingerprint(fs.readFileSync(join(dirname(m.path),'stdout.bin'),'utf8'));};
 for(const name of ['noop','restore']){const expected=verifyFingerprintComparisonEvidence(directory,phases,name);if(!expected.equal||!expected.complete||expected.differences.length)throw Error(name+' fingerprint changed or comparison evidence mismatch');}
 const receipts=all.filter(p=>relative(directory,p).startsWith('authority-reads/')).map(read),batches=new Map(),authorityTransport=validateAuthorityTransportReservation(receipts,{root:directory});
 const actualAuthorityBodies=all.map(p=>relative(directory,p)).filter(p=>p.startsWith('authority-bodies/')).sort(),expectedAuthorityBodies=[...new Set(receipts.map(authorityBodyReference).filter(Boolean))].sort();
 if(canonical(actualAuthorityBodies)!==canonical(expectedAuthorityBodies))throw Error('authority response body inventory mismatch');
 if(!receipts.length||receipts.length>grant.max_github_reads||receipts.length>operationCounts().github_get_max||grant.max_github_reads<operationCounts().github_required_reserve)throw Error('authority request allocation');
 for(const r of receipts){const body=readAuthorityResponseBody(r,{root:directory});if(r.status!=='COMPLETE'||!Number.isInteger(r.page)||sha(body)!==r.response_sha256||Buffer.byteLength(body)!==r.response_bytes)throw Error('incomplete authority read');const b=batches.get(r.batch_id)??[];b.push(r);batches.set(r.batch_id,b);}
 const event=read(join(directory,'event.json')),env={GITHUB_REPOSITORY:grant.repository,GITHUB_EVENT_NAME:'pull_request',GITHUB_RUN_ATTEMPT:'1',EXPECTED_HEAD_SHA:grant.head,CTRL004_AUTHORIZATION_ID:grant.authorization_id};
 const batchEnds=new Map();
 for(const [id,batch] of batches){
  batch.sort((a,b)=>a.page-b.page);const live=batch[0];
  if(live.kind!=='pull'||live.page!==0||live.url!==`https://api.github.com/repos/${grant.repository}/pulls/${grant.pr}`||batch.length!==2||batch.some((p,i)=>p.page!==i||p.http_status!==200))throw Error('authority PR/pagination gap');
  for(const r of batch.slice(1))if(r.kind!=='comments'||r.url!==`https://api.github.com/repos/${grant.repository}/issues/${grant.pr}/comments?per_page=100&page=${r.page}`)throw Error('authority target mismatch');
  const at=Date.parse(batch.at(-1).finished_at),pages=batch.slice(1).map(p=>JSON.parse(readAuthorityResponseBody(p,{root:directory})));
  const selected=selectAuthority(pages,{...event,pull_request:JSON.parse(readAuthorityResponseBody(live,{root:directory}))},env,at);selectAuthority(pages,event,env,at);
  if(sha(selected.comment.body)!==identity.receipt.body_sha256||selected.review_comment.id!==identity.receipt.activation_review.comment_id||sha(selected.review_comment.body)!==identity.receipt.activation_review.body_sha256||canonical(selected.review)!==canonical(identity.receipt.activation_review.review))throw Error('runtime authority or activation review drift');batchEnds.set(id,at);
 }
 const authorities=metadata.filter(m=>m.args.includes('--authority-read'));
 if(authorities.length!==batches.size||batches.size>operationCounts().authority_batches_max)throw Error('authority process/read inventory mismatch');
 const usedBatches=new Set();
 for(const m of authorities){const r=JSON.parse(readStream(m,'stdout'));if(!/^\/.*\/node$/.test(m.command)||m.exit_status!==0||m.args.length!==2||m.args[0]!==join(identity.root,'scripts/test-ctrl004-postgres.mjs')||m.args[1]!=='--authority-read'||!batchEnds.has(r.batch_id)||usedBatches.has(r.batch_id)||r.body_sha256!==identity.receipt.body_sha256||canonical(r.grant)!==canonical(grant)||canonical(r.activation_review)!==canonical(identity.receipt.activation_review)||batchEnds.get(r.batch_id)>Date.parse(m.finished_at))throw Error('authority capture mismatch');usedBatches.add(r.batch_id);}
 const spent=new Set();
 for(const p of phases.filter(p=>p.name!=='cleanup'))for(const m of payload(p).filter(m=>['psql','docker'].includes(m.command))){
  const a=phaseRecords(p).filter(a=>(!spent.has(a.path)||['budget-race','consent-race','revocation-race'].includes(p.name))&&a.args.includes('--authority-read')&&Date.parse(a.finished_at)<=Date.parse(m.finished_at)&&Date.parse(a.started_at)<=Date.parse(m.finished_at)&&Date.parse(a.finished_at)>=Date.parse(m.started_at)-5000).at(-1);
  if(!a||spent.has(a.path)&&!['budget-race','consent-race','revocation-race'].includes(p.name))throw Error('fresh authority boundary absent');spent.add(a.path);
 }
 if(read(join(directory,'cleanup.json')).status!=='COMPLETE'||read(join(directory,'cleanup.json')).containers_remaining!==0)throw Error('cleanup incomplete');
 const sourceStdout=new Set(expectedSource.flatMap((e,i)=>e[3]?[join(dirname(sourceOps[i].path),'stdout.bin')]:[]));
 const bytePartition={source:0,authority:0,other:0};
 for(const path of all)bytePartition[sourceStdout.has(path)?'source':/^authority-(?:reads|bodies)\//.test(relative(directory,path))?'authority':'other']+=fs.statSync(path).size;
 validateTransportReservation(bytePartition);
 return {status:'RUNTIME_EVIDENCE_COMPLETE_NOT_TASK_PASS',api_reads:receipts.length,captures:metadata.length,authority_transport:authorityTransport,transport_partition:bytePartition};
}

export function decodeCtrl004Evidence(log, destination) {
  const lines=log.split(/\r?\n/).filter(l=>l.includes('VXA_EVIDENCE_')).map(l=>l.slice(l.indexOf('VXA_EVIDENCE_')));
  if(!/^VXA_EVIDENCE_BEGIN [a-f0-9]{64} [1-9][0-9]*$/.test(lines[0]??''))throw new Error('Missing transport begin');
  const [,nonce,length]=lines[0].split(' ');
  if(lines.at(-1)!==`VXA_EVIDENCE_END ${nonce}`)throw new Error('Missing transport completion');
  let index=1,offset=0;const pieces=[];
  while(lines[index]?.startsWith('VXA_EVIDENCE_MANIFEST ')){
    const fields=lines[index++].split(' ');const [tag,n,o,data]=fields,b=Buffer.from(data??'','base64');
    if(fields.length!==4||n!==nonce||o!==String(offset)||!b.length||b.toString('base64')!==data)throw new Error('Invalid manifest chunk');
    offset+=b.length;pieces.push(b);
  }
  const manifestBytes=Buffer.concat(pieces);
  if(String(manifestBytes.length)!==length||sha(manifestBytes)!==nonce)throw new Error('Manifest identity mismatch');
  const manifest=strictJSON(manifestBytes),seen=new Set();let total=0,last='';
  if(!Array.isArray(manifest)||!manifest.length)throw new Error('Empty manifest');
  for(const m of manifest){
    if(Object.keys(m).join(',')!=='path,bytes,sha256,encoding,encoded_bytes,encoded_sha256'||!safeRelative(m.path)||seen.has(m.path)||m.path<=last
      ||!Number.isSafeInteger(m.bytes)||m.bytes<0||!/^[a-f0-9]{64}$/.test(m.sha256)||m.encoding!=='gzip'||!Number.isSafeInteger(m.encoded_bytes)||m.encoded_bytes<1||m.encoded_bytes>32*1024*1024||!/^[a-f0-9]{64}$/.test(m.encoded_sha256))throw new Error('Unsafe, duplicate or noncanonical manifest');
    seen.add(m.path);last=m.path;total+=m.bytes;
  }
  if(total>32*1024*1024)throw new Error('Transport exceeds bound');
  const decoded=[];
  for(const m of manifest){
    const chunks=[];let count=0;
    while(count<m.encoded_bytes){
      const f=(lines[index++]??'').split(' ');const [tag,n,p,o,data]=f,b=Buffer.from(data??'','base64');
      if(f.length!==5||tag!=='VXA_EVIDENCE_CHUNK'||n!==nonce||Buffer.from(p??'','base64').toString()!==m.path
        ||Buffer.from(m.path).toString('base64')!==p||o!==String(count)||!b.length||b.toString('base64')!==data)throw new Error('Missing, reordered or corrupt chunk');
      count+=b.length;chunks.push(b);
    }
    const compressed=Buffer.concat(chunks);if(compressed.length!==m.encoded_bytes||sha(compressed)!==m.encoded_sha256)throw new Error('Encoded transport bytes mismatch');
    const b=gunzipSync(compressed,{maxOutputLength:Math.max(1,m.bytes)});if(b.length!==m.bytes||sha(b)!==m.sha256)throw new Error('Transport bytes mismatch');decoded.push([m.path,b]);
  }
  if(index!==lines.length-1)throw new Error('Unexpected or duplicate transport record');
  // Destination must be empty, concrete and free of symlink ancestors. Never trust saved runner paths.
  let parent=resolve(destination);while(true){if(fs.existsSync(parent)&&fs.lstatSync(parent).isSymbolicLink())throw new Error('Symlink destination');const next=dirname(parent);if(next===parent)break;parent=next;}
  fs.mkdirSync(destination,{recursive:true});if(fs.readdirSync(destination).length)throw new Error('Destination is not empty');
  for(const [name,b] of decoded){const p=join(destination,name);fs.mkdirSync(dirname(p),{recursive:true});fs.writeFileSync(p,b,{flag:'wx'});}
  verifyCtrl004Evidence(resolve(destination),{allowFailure:true});
  return manifest;
}
