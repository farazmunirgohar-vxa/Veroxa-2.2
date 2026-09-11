import * as fs from 'node:fs';
import {join,dirname,resolve,relative,isAbsolute} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {verifyCaptureTree} from '../../scripts/test-ctrl003-r1-runtime.mjs';
import {PHASES,SQL_PHASES,verifyPhaseOrder,selectAuthority,canonical,sha} from './ctrl004-runtime-contract.mjs';
import {verifyRequiredOperations,orderRecords} from './ctrl004-operations.mjs';
const listFiles=directory=>{const out=[];if(fs.lstatSync(directory).isSymbolicLink())throw Error('symlink evidence');for(const e of fs.readdirSync(directory,{withFileTypes:true})){const p=join(directory,e.name);if(e.isSymbolicLink())throw Error('symlink evidence');if(e.isDirectory())out.push(...listFiles(p));else if(e.isFile())out.push(p);else throw Error('non-file evidence');}return out.sort();};
const safeRelative=p=>typeof p==='string'&&/^[A-Za-z0-9._/-]+$/.test(p)&&!isAbsolute(p)&&!p.split('/').some(x=>!x||x==='.'||x==='..');
const strictJSON=b=>{const s=Buffer.isBuffer(b)?b.toString():b,v=JSON.parse(s);if(JSON.stringify(v)!==s)throw Error('noncanonical transport manifest');return v;};
const read=p=>JSON.parse(fs.readFileSync(p));
export function verifyCtrl004Evidence(directory,{allowFailure=false}={}){
 const all=listFiles(directory),result=read(join(directory,'result.json'));
 if(allowFailure&&result.status==='RUNTIME_FAILED')return {status:'PRESERVED_FAILURE_NOT_COMPLETE_PROOF'};
 const identity=read(join(directory,'identity.json')),grant=identity.receipt.grant;
 if(identity.task_state_claim!=='NONE')throw Error('task claim in runtime evidence');
 if(result.task_state_claim!=='NONE'||result.status!=='RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION'){if(allowFailure&&result.status==='RUNTIME_FAILED')return {status:'PRESERVED_FAILURE_NOT_COMPLETE_PROOF'};throw Error('runtime failure or missing complete result');}
 verifyPhaseOrder(read(join(directory,'phases.json')));
 for(const sub of ['commands','test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'])verifyCaptureTree(join(directory,sub));
 const phases=read(join(directory,'phases.json')),metadata=all.filter(p=>p.endsWith('/metadata.json')).map(p=>({...read(p),path:p}));
 const phaseRecords=p=>orderRecords(metadata.filter(m=>p.capture_paths.includes(relative(directory,m.path))));
 const readStream=(m,s)=>fs.readFileSync(join(dirname(m.path),s+'.bin'),'utf8');
 const payload=p=>phaseRecords(p).filter(m=>!m.args.includes('--authority-read'));
 const startRecords=payload(phases.find(p=>p.name==='start')),container=readStream(startRecords[1],'stdout').trim();
 if(!/^[a-f0-9]{64}$/.test(container))throw Error('container identity absent');
 const source=read(join(directory,'source-manifest.json'));if(sha(canonical(source))!==grant.source_manifest_sha256)throw Error('source manifest binding');
 const migrationNames=['001_build_control_ctrl001.sql','002_build_control_program_dag.sql','003_build_control_coordinator_safety.sql','004_build_control_action_authority.sql'];
 const bindings={root:identity.root,run_id:identity.run_id,container,hashes:migrationNames.map(n=>source.find(f=>f.path==='db/migrations/'+n)?.sha256)};
 if(bindings.hashes.some(h=>!h))throw Error('migration hashes missing');
 for(const p of phases)if(!['source','admission'].includes(p.name))verifyRequiredOperations(p.name,bindings,payload(p),readStream);
 const sourceOps=payload(phases.find(p=>p.name==='source')),names=source.map(f=>f.path);
 const expectedSource=[['git',['rev-parse','HEAD'],grant.head],['git',['rev-parse','HEAD^{tree}'],grant.tree],['git',['status','--porcelain'],''],['git',['merge-base','--is-ancestor',grant.source_commit,grant.head],''],['git',['rev-parse',grant.source_commit+'^{tree}'],grant.source_tree],['git',['ls-tree','-r','--name-only',grant.source_commit],names.join('\n')],...source.map(f=>['git',['show',grant.source_commit+':'+f.path],null,f]),['git',['ls-tree','-r','--name-only','HEAD'],[...names,'.github/workflows/ctrl004.yml'].sort().join('\n')],['node',['scripts/validate-ctrl004.mjs','--allow-activated-workflow'],null]];
 if(sourceOps.length!==expectedSource.length)throw Error('source operation inventory');
 for(let i=0;i<sourceOps.length;i++){const m=sourceOps[i],[command,args,value,file]=expectedSource[i],raw=fs.readFileSync(join(dirname(m.path),'stdout.bin'));if(m.command!==command||canonical(m.args)!==canonical(args)||m.exit_status!==0||m.cwd!==identity.root||value!==null&&raw.toString().trim()!==value||file&&(sha(raw)!==file.sha256||raw.length!==file.bytes))throw Error('source operation identity/output');}
 if(JSON.parse(readStream(sourceOps.at(-1),'stdout')).status!=='CTRL004_SOURCE_CHECKS_COMPLETE_AWAITING_AUDIT')throw Error('source validation evidence');
 if(payload(phases[0]).length!==0||phaseRecords(phases[0]).length!==1)throw Error('admission operation inventory');

 const seen=new Set();
 for(const p of phases){if(!Array.isArray(p.capture_paths)||!p.capture_paths.length)throw Error('phase capture omission');for(const path of p.capture_paths){if(!safeRelative(path)||seen.has(path))throw Error('duplicate phase capture');seen.add(path);}}
 if(seen.size!==metadata.length||metadata.some(m=>!seen.has(relative(directory,m.path))))throw Error('unclaimed command evidence');
 for(const p of phases){const core=phaseRecords(p).filter(m=>m.command==='psql');if(SQL_PHASES[p.name]){
  if(core.length!==1||core[0].args.at(-1)!==join(identity.root,p.name==='failure'||p.name==='install'||p.name==='noop'||p.name==='checksum-conflict'?'db/bootstrap':'db/tests',SQL_PHASES[p.name]))throw Error('required SQL operation missing '+p.name);
  const m=core[0],out=fs.readFileSync(join(dirname(m.path),'stdout.bin'),'utf8'),err=fs.readFileSync(join(dirname(m.path),'stderr.bin'),'utf8');
  if(m.exit_status!==(p.name==='failure'?3:p.name==='checksum-conflict'?4:0))throw Error('required SQL status '+p.name);
  if(p.name==='failure'&&(!err.includes('22012')||!err.includes('division by zero')))throw Error('rollback counterexample missing');
  if(p.name==='checksum-conflict'&&!out.includes('checksum conflict'))throw Error('checksum conflict missing');
  if(p.name==='adversarial'&&!out.includes('ctrl004-adversarial-sql-ok'))throw Error('adversarial completion missing');
 }
 if(['budget-race','consent-race','revocation-race'].includes(p.name)){if(core.length!==2||core.some(m=>m.exit_status!==0)||Math.max(...core.map(m=>Date.parse(m.started_at)))>=Math.min(...core.map(m=>Date.parse(m.finished_at))))throw Error('race overlap or result missing');}
 }
 const fp=name=>{const m=phaseRecords(phases.find(p=>p.name===name)).find(m=>m.command==='psql'),text=fs.readFileSync(join(dirname(m.path),'stdout.bin'),'utf8'),hits=text.match(/^ctrl004-fingerprint:([a-f0-9]{64})\s*$/gm);if(hits?.length!==1)throw Error('fingerprint missing');return hits[0].trim();};
 if(fp('fingerprint-before-noop')!==fp('fingerprint-after-noop')||fp('fingerprint-before-backup')!==fp('fingerprint-after-restore'))throw Error('no-op or restore fingerprint changed');
 const receipts=all.filter(p=>relative(directory,p).startsWith('authority-reads/')).map(read),batches=new Map();
 if(!receipts.length||receipts.length>grant.max_github_reads)throw Error('authority request allocation');
 for(const r of receipts){if(r.status!=='COMPLETE'||!Number.isInteger(r.page)||typeof r.response_body!=='string'||sha(r.response_body)!==r.response_sha256||Buffer.byteLength(r.response_body)!==r.response_bytes)throw Error('incomplete authority read');const b=batches.get(r.batch_id)??[];b.push(r);batches.set(r.batch_id,b);}
 const event=read(join(directory,'event.json')),env={GITHUB_REPOSITORY:grant.repository,GITHUB_EVENT_NAME:'pull_request',GITHUB_RUN_ATTEMPT:'1',EXPECTED_HEAD_SHA:grant.head,CTRL004_AUTHORIZATION_ID:grant.authorization_id};
 const batchEnds=new Map();
 for(const [id,batch] of batches){
  batch.sort((a,b)=>a.page-b.page);const live=batch[0];
  if(live.kind!=='pull'||live.page!==0||live.url!==`https://api.github.com/repos/${grant.repository}/pulls/${grant.pr}`||batch.length<2||batch.some((p,i)=>p.page!==i||p.http_status!==200))throw Error('authority PR/pagination gap');
  for(const r of batch.slice(1))if(r.kind!=='comments'||r.url!==`https://api.github.com/repos/${grant.repository}/issues/${grant.pr}/comments?per_page=100&page=${r.page}`)throw Error('authority target mismatch');
  const at=Date.parse(batch.at(-1).finished_at),pages=batch.slice(1).map(p=>JSON.parse(p.response_body));
  const selected=selectAuthority(pages,{...event,pull_request:JSON.parse(live.response_body)},env,at);selectAuthority(pages,event,env,at);
  if(sha(selected.comment.body)!==identity.receipt.body_sha256)throw Error('runtime authority drift');batchEnds.set(id,at);
 }
 const authorities=metadata.filter(m=>m.args.includes('--authority-read'));
 if(authorities.length!==batches.size)throw Error('authority process/read inventory mismatch');
 const usedBatches=new Set();
 for(const m of authorities){const r=JSON.parse(readStream(m,'stdout'));if(!/^\/.*\/node$/.test(m.command)||m.exit_status!==0||m.args.length!==2||m.args[0]!==join(identity.root,'scripts/test-ctrl004-postgres.mjs')||m.args[1]!=='--authority-read'||!batchEnds.has(r.batch_id)||usedBatches.has(r.batch_id)||r.body_sha256!==identity.receipt.body_sha256||canonical(r.grant)!==canonical(grant)||batchEnds.get(r.batch_id)>Date.parse(m.finished_at))throw Error('authority capture mismatch');usedBatches.add(r.batch_id);}
 const spent=new Set();
 for(const p of phases.filter(p=>p.name!=='cleanup'))for(const m of payload(p).filter(m=>['psql','docker'].includes(m.command))){
  const a=phaseRecords(p).filter(a=>(!spent.has(a.path)||['budget-race','consent-race','revocation-race'].includes(p.name))&&a.args.includes('--authority-read')&&Date.parse(a.finished_at)<=Date.parse(m.finished_at)&&Date.parse(a.started_at)<=Date.parse(m.finished_at)&&Date.parse(a.finished_at)>=Date.parse(m.started_at)-5000).at(-1);
  if(!a||spent.has(a.path)&&!['budget-race','consent-race','revocation-race'].includes(p.name))throw Error('fresh authority boundary absent');spent.add(a.path);
 }
 if(read(join(directory,'cleanup.json')).status!=='COMPLETE'||read(join(directory,'cleanup.json')).containers_remaining!==0)throw Error('cleanup incomplete');
 return {status:'RUNTIME_EVIDENCE_COMPLETE_NOT_TASK_PASS',api_reads:receipts.length,captures:metadata.length};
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
