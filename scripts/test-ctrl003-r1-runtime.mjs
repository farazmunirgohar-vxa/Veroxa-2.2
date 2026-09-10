// Task-local instrumentation only. Original runners and SQL remain byte-preserved.
import {readGrant,validateLiveGrant,createDeadline,EXPECTED_GRANT_SHA256} from '../ci/regressions/ctrl003-completion-contract.mjs';
import {OPERATION_CONTRACT,PINNED_IMAGE,runtimeBindings,verifyPhaseOperations} from '../ci/regressions/ctrl003-completion-phase-contract.mjs';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { gzipSync, gunzipSync } from 'node:zlib';
const self = fileURLToPath(import.meta.url);
const root = resolve(dirname(self), '..');
const nativeSync = cp.spawnSync;
const nativeSpawn = cp.spawn;
const sha = b => createHash('sha256').update(b).digest('hex');
const canonical = x => JSON.stringify(x);
let fatalCapture = false;
const killTree=pid=>{if(pid&&process.platform!=='win32'){try{process.kill(-pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}}};
const captureFailure = error => { fatalCapture = true; process.exitCode = 86; return error; };

export function createBoundaryCapture(directory, {fatalOnIncomplete=true,directOutput=false}={}) {
  fs.mkdirSync(directory, { recursive: true });
  const registryPath=join(directory,'capture-inventory.json');
  const inventory=fs.existsSync(registryPath)?JSON.parse(fs.readFileSync(registryPath,'utf8')):{schema:'CTRL003_CAPTURE_INVENTORY/v1',captures:[]};
  if(inventory.schema!=='CTRL003_CAPTURE_INVENTORY/v1'||!Array.isArray(inventory.captures))throw new Error('Invalid capture inventory');
  const begin = (command, args, options) => {
    if(process.env.CTRL003_CAPTURE_HOOK==='YES'&&process.env.CTRL003_WORK_DEADLINE_EPOCH_MS){
      const remaining=Number(process.env.CTRL003_WORK_DEADLINE_EPOCH_MS)-Date.now();
      if(!Number.isFinite(remaining)||remaining<=0)throw new Error('Inherited work deadline exhausted');
      options.timeout=Math.min(options.timeout??30000,remaining);
    }
    const dir = fs.mkdtempSync(join(directory, 'boundary-'));
    const paths = ['stdout.bin', 'stderr.bin'].map(p => join(dir, p));
    const metaPath = join(dir, 'metadata.json');
    inventory.captures.push({path:relative(directory,dir),command,args});
    fs.writeFileSync(registryPath,canonical(inventory));
    const meta = { schema: 'CTRL003_BOUNDARY_CAPTURE/v1', command, args,
      cwd: options.cwd ?? process.cwd(), started_at: new Date().toISOString(),
      timeout_ms: options.timeout ?? null, kill_signal: options.killSignal ?? 'SIGTERM',
      environment_sha256: sha(canonical(Object.entries(options.env ?? process.env).sort())),
      input_bytes: options.input == null ? 0 : Buffer.byteLength(options.input),
      input_sha256: options.input == null ? null : sha(options.input),
      stdout_path: paths[0], stderr_path: paths[1], stdout_file:'stdout.bin', stderr_file:'stderr.bin', capture_complete: false, state: 'STARTING' };
    const save = () => fs.writeFileSync(metaPath, canonical(meta));
    save();
    let fds = [];
    try { fds = paths.map(p => fs.openSync(p, 'wx', 0o600)); }
    catch(e) { fds.forEach(fd => fs.closeSync(fd)); throw captureFailure(e); }
    let streamError;
    return {
      fds,
      write(index, bytes) { try { fs.writeFileSync(fds[index], bytes); } catch(e) { streamError ??= e; captureFailure(e); } },
      finish(result) {
        let problem = streamError;
        fds.forEach(fd => { try { fs.fsyncSync(fd); fs.closeSync(fd); } catch(e) { problem ??= e; } });
        let streams;
        try { streams = paths.map(p => fs.readFileSync(p)); } catch(e) { problem ??= e; streams = [Buffer.alloc(0), Buffer.alloc(0)]; }
        Object.assign(meta, { state: 'CLOSED', finished_at: new Date().toISOString(),
          pid: result.pid ?? null, exit_status: result.status ?? null, signal: result.signal ?? null,
          error: result.error ? { code: result.error.code ?? null, message: result.error.message } : null,
          capture_error: problem ? { code: problem.code ?? null, message: problem.message } : null,
          capture_complete: !problem && !result.error && !result.signal,
          stdout_bytes: streams[0].length, stderr_bytes: streams[1].length,
          stdout_sha256: sha(streams[0]), stderr_sha256: sha(streams[1]) });
        try { save(); } catch(e) { throw captureFailure(e); }
        if (!meta.capture_complete && fatalOnIncomplete) captureFailure(problem ?? result.error ?? new Error('signaled child'));
        if(problem) throw problem;
        return { streams, metadata: metaPath, complete: meta.capture_complete };
      }
    };
  };
  const pipeStdio = options => {
    const s = options.stdio ?? ['pipe', 'pipe', 'pipe'];
    const a = typeof s === 'string' ? [s,s,s] : [...s];
    if (!['pipe',undefined,null].includes(a[1]) || !['pipe',undefined,null].includes(a[2]))
      throw captureFailure(new Error('Boundary interceptor requires output pipes; direct-fd runner has its own capture'));
    return a;
  };
  return {
    spawnSync(command, args = [], options = {}) {
      const stdio = pipeStdio(options);
      const cap = begin(command,args,options);
      let result;
      try { result = nativeSync(command,args,{...options, detached:process.platform!=='win32'&&process.env.CTRL003_CAPTURE_HOOK!=='YES', stdio:[stdio[0] ?? 'pipe',...cap.fds]}); }
      catch(error) { result={error,status:null,signal:null}; }
      killTree(result.pid);
      const done = cap.finish(result);
      const decoded = done.streams.map(b => options.encoding && options.encoding !== 'buffer' ? b.toString(options.encoding) : b);
      return {...result, stdout:decoded[0],stderr:decoded[1],output:[null,...decoded], evidence:done.metadata,captureComplete:done.complete};
    },
    spawn(command, args = [], options = {}) {
      pipeStdio(options);
      const cap = begin(command,args,options);
      let child;
      try { child = nativeSpawn(command,args,{...options,timeout:undefined,detached:process.platform!=='win32'&&process.env.CTRL003_CAPTURE_HOOK!=='YES',...(directOutput?{stdio:['ignore',...cap.fds]}:{})}); }
      catch(error) { cap.finish({error}); throw error; }
      let processError;
      const timer=options.timeout?setTimeout(()=>{processError=Object.assign(new Error('Process-tree deadline exceeded'),{code:'ETIMEDOUT'});killTree(child.pid);child.kill('SIGKILL');},options.timeout):null;
      child.stdout?.on('data',b=>cap.write(0,b));
      child.stderr?.on('data',b=>cap.write(1,b));
      child.on('error',e=>{processError=e;});
      child.prependListener('close',(status,signal)=>{
        clearTimeout(timer);killTree(child.pid);
        try { const done=cap.finish({status,signal,error:processError,pid:child.pid}); child.captureEvidence=done.metadata; }
        catch(e) { captureFailure(e); }
      });
      return child;
    }
  };
}

export function installBoundaryCapture(directory) {
  const boundary=createBoundaryCapture(directory);
  const isTarget=c=>['psql','docker'].includes(c);
  const directFD=o=>Array.isArray(o?.stdio) && typeof o.stdio[1]==='number' && typeof o.stdio[2]==='number';
  cp.spawnSync=(c,a,o)=>isTarget(c)&&!directFD(o)?boundary.spawnSync(c,a,o):nativeSync(c,a,o);
  cp.spawn=(c,a,o)=>isTarget(c)&&!directFD(o)?boundary.spawn(c,a,o):nativeSpawn(c,a,o);
  syncBuiltinESMExports();
  process.on('exit',()=>{if(fatalCapture) process.exitCode=86;});
  return boundary;
}

const strictJSON = bytes => {
  const raw=Buffer.isBuffer(bytes)?bytes.toString('utf8'):bytes;
  const value=JSON.parse(raw);
  if(canonical(value)!==raw)throw new Error('Noncanonical or duplicate-key JSON');
  return value;
};
const safeRelative = p => typeof p==='string' && /^[A-Za-z0-9._/-]+$/.test(p) && !isAbsolute(p)
  && !p.split('/').some(x=>!x||x==='.'||x==='..');
const listFiles=directory=>{
  const entries=[];
  if(fs.lstatSync(directory).isSymbolicLink())throw new Error('Symlink evidence root');
  const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){
    const p=join(d,e.name);if(e.isSymbolicLink())throw new Error('Symlink evidence entry');
    if(e.isDirectory())walk(p);else if(e.isFile())entries.push(p);else throw new Error('Non-file evidence entry');
  }};walk(directory);return entries.sort();
};
export function verifyCaptureTree(directory) {
  const entries=listFiles(directory), observed=new Set(entries), covered=new Set();
  const inventories=entries.filter(p=>p.endsWith('/capture-inventory.json'));
  if(!inventories.length)throw new Error('No closed capture inventory');
  for(const registry of inventories){
    const plan=strictJSON(fs.readFileSync(registry));
    if(Object.keys(plan).join(',')!=='schema,captures'||plan.schema!=='CTRL003_CAPTURE_INVENTORY/v1'||!plan.captures.length)throw new Error('Invalid capture inventory');
    covered.add(registry);const seen=new Set();
    for(const item of plan.captures){
      if(Object.keys(item).join(',')!=='path,command,args'||!safeRelative(item.path)||item.path.includes('/')||seen.has(item.path)||!Array.isArray(item.args))throw new Error('Invalid or duplicate capture identity');
      seen.add(item.path);const dir=join(dirname(registry),item.path),metaPath=join(dir,'metadata.json');
      const m=strictJSON(fs.readFileSync(metaPath));
      const keys=['schema','command','args','cwd','started_at','timeout_ms','kill_signal','environment_sha256','input_bytes','input_sha256','stdout_path','stderr_path','stdout_file','stderr_file','capture_complete','state','finished_at','pid','exit_status','signal','error','capture_error','stdout_bytes','stderr_bytes','stdout_sha256','stderr_sha256'];
      if(Object.keys(m).sort().join(',')!==keys.sort().join(',')||m.schema!=='CTRL003_BOUNDARY_CAPTURE/v1'
        ||m.command!==item.command||canonical(m.args)!==canonical(item.args)||!m.args.every(a=>typeof a==='string')
        ||typeof m.cwd!=='string'||!isAbsolute(m.cwd)||!Number.isFinite(Date.parse(m.started_at))||!Number.isFinite(Date.parse(m.finished_at))
        ||Date.parse(m.finished_at)<Date.parse(m.started_at)||!Number.isSafeInteger(m.pid)||m.pid<1
        ||!Number.isSafeInteger(m.exit_status)||m.exit_status<0||m.signal!==null||m.error!==null||m.capture_error!==null
        ||m.capture_complete!==true||m.state!=='CLOSED'||!/^SIG[A-Z0-9]+$/.test(m.kill_signal)
        ||!(m.timeout_ms===null||Number.isSafeInteger(m.timeout_ms)&&m.timeout_ms>0)
        ||!Number.isSafeInteger(m.input_bytes)||m.input_bytes<0||!(/^[a-f0-9]{64}$/.test(m.input_sha256??'')||m.input_bytes===0&&m.input_sha256===null)
        ||!/^[a-f0-9]{64}$/.test(m.environment_sha256))throw new Error('Invalid or incomplete process metadata');
      if(covered.has(metaPath))throw new Error('Duplicate capture metadata');covered.add(metaPath);
      for(const stream of ['stdout','stderr']){
        if(m[stream+'_file']!==stream+'.bin'||typeof m[stream+'_path']!=='string'||!isAbsolute(m[stream+'_path']))throw new Error('Invalid capture provenance');
        // Original absolute path is provenance only. Verified bytes resolve beside their metadata.
        const target=join(dir,m[stream+'_file']);
        if(!observed.has(target)||covered.has(target))throw new Error('Missing or duplicate stream');
        const b=fs.readFileSync(target);
        if(!Number.isSafeInteger(m[stream+'_bytes'])||m[stream+'_bytes']!==b.length||!/^[a-f0-9]{64}$/.test(m[stream+'_sha256'])||sha(b)!==m[stream+'_sha256'])throw new Error('Raw evidence mismatch');
        covered.add(target);
      }
    }
  }
  const allowedTop=new Set(['identity.json','original-r1.json','runtime-result.json','runtime-failure.json','runtime-plan.json','runtime-phases.json','cleanup.json']);
  for(const file of entries)if(!covered.has(file)&&!(dirname(file)===resolve(directory)&&allowedTop.has(relative(directory,file))))throw new Error('Unexpected capture or evidence file: '+file);
  return entries;
}

export function transportEvidence(directory, write = line=>fs.writeSync(1,line+'\n')) {
  const entries=listFiles(directory);
  const total=entries.reduce((n,p)=>n+fs.statSync(p).size,0);
  if(total>32*1024*1024)throw new Error('Evidence exceeds bounded lossless transport size');
  const encoded=new Map();
  const manifest=entries.sort().map(p=>{const b=fs.readFileSync(p),compressed=gzipSync(b,{level:9});const name=relative(directory,p);encoded.set(name,compressed);return {path:name,bytes:b.length,sha256:sha(b),encoding:'gzip',encoded_bytes:compressed.length,encoded_sha256:sha(compressed)};});
  const nonce=sha(canonical(manifest));
  const manifestBytes=Buffer.from(canonical(manifest));
  write(`VXA_EVIDENCE_BEGIN ${nonce} ${manifestBytes.length}`);
  for(let off=0;off<manifestBytes.length;off+=3072)write(`VXA_EVIDENCE_MANIFEST ${nonce} ${off} ${manifestBytes.subarray(off,off+3072).toString('base64')}`);
  for(const item of manifest) {
    const b=encoded.get(item.path);
    for(let off=0;off<b.length;off+=3072) write(`VXA_EVIDENCE_CHUNK ${nonce} ${Buffer.from(item.path).toString('base64')} ${off} ${b.subarray(off,off+3072).toString('base64')}`);
  }
  write(`VXA_EVIDENCE_END ${nonce}`);
  return manifest;
}

export function decodeEvidence(log, destination) {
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
  verifyCaptureTree(resolve(destination));
  if(fs.existsSync(join(destination,'runtime-result.json')))verifyRuntimePhases(destination);
  else if(fs.existsSync(join(destination,'runtime-plan.json'))&&!fs.existsSync(join(destination,'runtime-failure.json')))throw new Error('Missing terminal runtime record');
  return manifest;
}

export function assertOriginalCounterexample(sql, stderr, sqlPath, status) {
  const anchor='-- R1 baseline-portable regression: only original public API and original fixture.';
  if(sql.split(anchor).length!==2)throw new Error('Original regression anchor missing or ambiguous');
  const start=sql.indexOf(anchor);
  const end=sql.indexOf("'23514:.*contradictory');",start);
  const injected=sql.slice(start,end);
  if(end<0||!injected.includes("'BOUNDARY-AFTER-WRITE', repeat('7',64), 6, false")||!injected.includes("'coord-event:checkpoint-commit'"))throw new Error('Original changed-budget regression differs');
  const line=sql.slice(0,end).split('\n').length;
  const marker='statement unexpectedly succeeded; expected /23514:.*contradictory/';
  const diagnostic=stderr.split(/\r?\n/).find(l=>l.startsWith(`psql:${sqlPath}:${line}:`) && l.includes('ERROR:') && l.includes(marker));
  if(status!==3||!diagnostic)throw new Error('Exact injected changed-budget false acknowledgement was not reproduced');
  return {line,diagnostic,marker};
}

export function validateRuntimeEvent(event, expected) {
  const p=event?.pull_request;
  if(event?.action!=='synchronize' || !p || p.number!==expected.pr || p.draft!==true || p.state!=='open'
    || p.head?.repo?.full_name!==expected.repository || p.base?.repo?.full_name!==expected.repository
    || p.head?.repo?.id!==1353041974 || p.base?.repo?.id!==1353041974
    || p.head?.ref!=='fix/ctrl003-r1-manual-runtime-20260909' || p.base?.ref!=='build/gate1-ctrl-003'
    || p.base?.sha!=='d3b85935878bb884185bc01234ed92aeaf8f9621'
    || p.head?.sha!==expected.head || event.after!==expected.head || !/^[a-f0-9]{40}$/.test(expected.head)
    || expected.runAttempt!=='1')throw new Error('Event is outside exact manual runtime binding');
  return true;
}

export const EXPECTED_SQL_INVENTORY=Object.freeze({
  'test-postgres.mjs':{'pre_bootstrap_absent.sql':1,'catalog_fingerprint.sql':6,'bootstrap_ctrl001.psql':4,'post_failure_absent.sql':1,'bootstrap_readback.sql':2,'001_ctrl001.sql':1,'concurrency_setup.sql':1,'concurrency_contender_a.sql':1,'concurrency_contender_b.sql':1,'concurrency_verify.sql':1,'backup_restore_readback.sql':1},
  'test-ctrl002-postgres.mjs':{'pre_ctrl002_absent.sql':1,'ctrl002_catalog_fingerprint.sql':4,'bootstrap_ctrl002.psql':3,'post_ctrl002_failure_absent.sql':1,'ctrl002_bootstrap_readback.sql':1,'002_ctrl002.sql':1},
  'original/test-ctrl003-postgres.mjs':{'pre_ctrl003_absent.sql':1,'ctrl002_catalog_fingerprint.sql':2,'bootstrap_ctrl003.psql':3,'post_ctrl003_failure_absent.sql':1,'ctrl003_catalog_fingerprint.sql':2,'ctrl003_bootstrap_readback.sql':1,'003_ctrl003.sql':1},
  'repaired/test-ctrl003-postgres.mjs':{'pre_ctrl003_absent.sql':1,'ctrl002_catalog_fingerprint.sql':2,'bootstrap_ctrl003.psql':3,'post_ctrl003_failure_absent.sql':1,'ctrl003_catalog_fingerprint.sql':4,'ctrl003_bootstrap_readback.sql':2,'003_ctrl003.sql':1,'ctrl003_completion_isolation.sql':1,'ctrl003_completion_catalog_tamper.sql':1,'ctrl003_race_setup.sql':1,'ctrl003_leader_contender_a.sql':1,'ctrl003_leader_contender_b.sql':1,'ctrl003_disjoint_contender_a.sql':4,'ctrl003_disjoint_contender_b.sql':2,'ctrl003_overlap_contender.sql':1,'ctrl003_stale_fence_contender.sql':1,'ctrl003_pause_contender.sql':3,'ctrl003_race_verify.sql':1}
});
export function verifySuiteInventory(name,metadata){
  const script=name.split('/')[1],expected=EXPECTED_SQL_INVENTORY[name]??EXPECTED_SQL_INVENTORY[script];
  if(!expected)throw new Error('Unknown suite inventory');const counts={},toolCounts={};let version=0,server=0,nodes=0;
  for(const m of metadata){
    if(m.command==='node'){nodes++;continue;}
    if(m.command==='docker'){
      if(m.args[0]!=='exec')throw new Error('Unexpected suite Docker command');const tool=m.args[2]+(m.args[3]==='--version'?':version':'');toolCounts[tool]=(toolCounts[tool]??0)+1;continue;
    }
    if(m.command!=='psql')throw new Error('Unexpected suite subprocess');
    if(canonical(m.args)==='["--version"]'){version++;continue;}
    if(m.args.includes('SHOW server_version;')){server++;continue;}
    const index=m.args.indexOf('--file');if(index<0)throw new Error('Unexpected psql command');const file=m.args[index+1]?.split('/').at(-1);counts[file]=(counts[file]??0)+1;
  }
  const sort=x=>canonical(Object.fromEntries(Object.entries(x).sort()));
  const expectTools=script==='test-ctrl002-postgres.mjs'?{}:name==='original/test-ctrl003-postgres.mjs'?{'pg_dump:version':1,'pg_restore:version':1,'createdb:version':1}:{'pg_dump:version':1,'pg_restore:version':1,'createdb:version':1,'pg_dump':1,'pg_restore':1,'createdb':1,'stat':1,'sha256sum':1,...(script==='test-ctrl003-postgres.mjs'?{'rm':1}:{})};
  if(nodes!==1||version!==1||server!==(script==='test-ctrl003-postgres.mjs'?1:0)||sort(counts)!==sort(expected)||sort(toolCounts)!==sort(expectTools))throw new Error('Closed subprocess inventory mismatch '+name+' '+sort(counts)+' '+sort(toolCounts));
  return true;
}
export const EXPECTED_PHASES=Object.freeze(['preflight','original-source','deterministic','original-start','original/test-postgres.mjs','original/test-ctrl002-postgres.mjs','original/test-ctrl003-postgres.mjs','original-cleanup','repaired-start','repaired/test-postgres.mjs','repaired/test-ctrl002-postgres.mjs','repaired/test-ctrl003-postgres.mjs','repaired-cleanup']);
export function validateCleanup(cleanup){
  if(cleanup.status!=='COMPLETE'||cleanup.containers_remaining!==0||cleanup.process_tree_policy!=='KILL_PROCESS_GROUPS')throw new Error('Incomplete cleanup proof');
  return true;
}
export function cleanupDisposable({container,run,check,requirePresent=false}){
  check();
  const filter=/^[a-f0-9]{64}$/.test(container)?'id='+container:'name=^/'+container+'$';
  const inspect=()=>{check();return run(['ps','--all','--quiet','--no-trunc','--filter',filter]);};
  const present=inspect();if(!present.captureComplete||present.status!==0)throw new Error('Disposable container cleanup inspection failed');
  if(requirePresent&&present.stdout.trim()!==container)throw new Error('Expected running container missing before successful cleanup');
  if(present.stdout.trim()){
    check();const removed=run(['rm','--force',container]);
    if(!removed.captureComplete||removed.status!==0)throw new Error('Disposable container cleanup failed');
  }
  const absent=inspect();if(!absent.captureComplete||absent.status!==0||absent.stdout.trim())throw new Error('Container remains after cleanup');
  return true;
}
export async function pollReadiness({check,run,pause=()=>new Promise(r=>setTimeout(r,500)),attempts=30}){
  for(let i=0;i<attempts;i++){
    check();const result=run();if(!result.captureComplete)throw new Error('Readiness capture failed');
    if(result.status===0){check();return true;}await pause();
  }
  check();throw new Error('Disposable PostgreSQL did not start');
}
export function verifyRuntimePhases(directory,{allowPendingResult=false}={}){
  const plan=strictJSON(fs.readFileSync(join(directory,'runtime-plan.json'))),phases=strictJSON(fs.readFileSync(join(directory,'runtime-phases.json')));
  if(plan.schema!=='CTRL003_RUNTIME_PLAN/v1'||canonical(plan.phases)!==canonical(EXPECTED_PHASES)||canonical(plan.expected_sql_inventory)!==canonical(EXPECTED_SQL_INVENTORY)||phases.length!==EXPECTED_PHASES.length)throw new Error('Incomplete expected runtime stages');
  const identity=strictJSON(fs.readFileSync(join(directory,'identity.json'))),bindings=runtimeBindings(identity);
  if(canonical(plan.required_operations)!==canonical(OPERATION_CONTRACT))throw new Error('Missing exact required operation contract');
  const all=listFiles(directory),claimed=new Set();let precedingEnd=Date.parse(bindings.grant.admitted_at);
  const read=(m,stream)=>fs.readFileSync(join(dirname(m.evidence_path),stream+'.bin'),'utf8');
  for(let i=0;i<phases.length;i++){
    const phase=phases[i];if(Object.keys(phase).sort().join(',')!=='capture_paths,name,status'||phase.name!==EXPECTED_PHASES[i]||phase.status!=='COMPLETE'||!phase.capture_paths.length||new Set(phase.capture_paths).size!==phase.capture_paths.length)throw new Error('Missing, duplicate or failed runtime phase');
    for(const p of phase.capture_paths){if(!safeRelative(p)||!p.endsWith('/metadata.json')||!all.includes(join(directory,p))||claimed.has(p))throw new Error('Missing or duplicate phase subprocess evidence');claimed.add(p);}
    const ordered=phase.capture_paths.map(p=>({...strictJSON(fs.readFileSync(join(directory,p))),evidence_path:join(directory,p)}));
    const first=Math.min(...ordered.map(m=>Date.parse(m.started_at))),last=Math.max(...ordered.map(m=>Date.parse(m.finished_at)));
    if(i===0&&identity.job_deadline_epoch_ms>first+18*60000)throw new Error('Job allowance exceeds its conservative bound');
    if(first<precedingEnd||last>Math.min(Date.parse(bindings.grant.expires_at),phase.name.endsWith('-cleanup')?identity.job_deadline_epoch_ms:identity.work_deadline_epoch_ms))throw new Error('Phase order or admitted deadline mismatch');
    precedingEnd=last;verifyPhaseOperations(phase.name,ordered,read,bindings);
    if(phase.name==='original/test-ctrl003-postgres.mjs'){
      const receipt=strictJSON(fs.readFileSync(join(directory,'original-r1.json'))),sql=ordered.at(-1),diagnostic=read(sql,'stderr').split(/\r?\n/).find(l=>l.startsWith('psql:'+join(identity.original_root,'db/tests/003_ctrl003.sql')+':513:')&&l.includes('statement unexpectedly succeeded; expected /23514:.*contradictory/'));
      if(receipt.original_head!==bindings.grant.base||receipt.runner_status!==1||receipt.counterexample?.line!==513||receipt.counterexample?.diagnostic!==diagnostic||receipt.counterexample?.marker!=='statement unexpectedly succeeded; expected /23514:.*contradictory/')throw new Error('Original counterexample receipt mismatch');
    }
    if(phase.name.includes('/test-')){
      const [generation,script]=phase.name.split('/');
      const metadata=phase.capture_paths.map(p=>strictJSON(fs.readFileSync(join(directory,p))));
      if(metadata.filter(m=>m.command==='node'&&m.args.some(a=>a.endsWith('/scripts/'+script))).length!==1)throw new Error('Missing suite invocation');
      verifySuiteInventory(phase.name,metadata);
      const control=script==='test-postgres.mjs'?'001':script==='test-ctrl002-postgres.mjs'?'002':'003';
      const required=['/db/tests/'+control+'_ctrl'+control+'.sql','/db/bootstrap/bootstrap_ctrl'+control+'.psql'];
      for(const target of required)if(!metadata.some(m=>m.command==='psql'&&m.args.some(a=>a.endsWith(target))))throw new Error('Missing mandatory SQL subprocess '+generation+target);
      for(const m of metadata)if(!['psql','docker','node'].includes(m.command))throw new Error('Unexpected suite capture');
    }
  }
  if(claimed.size!==all.filter(p=>p.endsWith('/metadata.json')).length||all.filter(p=>p.endsWith('/metadata.json')).some(p=>!claimed.has(relative(directory,p))))throw new Error('Unexpected subprocess outside phase inventory');
  const cleanup=strictJSON(fs.readFileSync(join(directory,'cleanup.json')));
  validateCleanup(cleanup);
  if(fs.existsSync(join(directory,'runtime-failure.json')))throw new Error('Runtime failure cannot coexist with complete proof');
  if(!allowPendingResult&&!fs.existsSync(join(directory,'runtime-result.json')))throw new Error('Missing terminal runtime result');
  if(fs.existsSync(join(directory,'runtime-result.json'))){const result=strictJSON(fs.readFileSync(join(directory,'runtime-result.json')));if(result.status!=='RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION'||result.task_state_claim!=='NONE'||Object.entries(identity).some(([k,v])=>canonical(result[k])!==canonical(v)))throw new Error('Runtime result identity mismatch');}
  return true;
}
async function main() {
  const evidence=process.env.CTRL003_RUNTIME_EVIDENCE_DIR;
  if(!evidence||!isAbsolute(evidence))throw new Error('Explicit absolute evidence directory required');
  fs.mkdirSync(evidence,{recursive:true});if(fs.readdirSync(evidence).length)throw new Error('Evidence directory must be pristine');
  const overall=createBoundaryCapture(join(evidence,'commands')), phases=[];
  let container,baseline,deadline,identity;let failure;
  const grant=readGrant(root);
  const exactHead=process.env.EXPECTED_HEAD_SHA;
  const image=PINNED_IMAGE;
  const capturePaths=()=>listFiles(evidence).filter(p=>p.endsWith('/capture-inventory.json')).flatMap(registry=>strictJSON(fs.readFileSync(registry)).captures.map((c,i)=>({path:join(dirname(registry),c.path,'metadata.json'),registry,index:i}))).map(v=>({...v,time:Date.parse(strictJSON(fs.readFileSync(v.path)).started_at)})).sort((a,b)=>a.time-b.time||(a.registry===b.registry?a.index-b.index:a.registry.localeCompare(b.registry))).map(v=>relative(evidence,v.path));
  const phase=async(name,action)=>{const before=new Set(capturePaths());const record={name,status:'STARTED',capture_paths:[]};phases.push(record);fs.writeFileSync(join(evidence,'runtime-phases.json'),canonical(phases));await action();record.capture_paths=capturePaths().filter(p=>!before.has(p));record.status='COMPLETE';fs.writeFileSync(join(evidence,'runtime-phases.json'),canonical(phases));};
  let sourceIdentity;
  const boundary=()=>{deadline.check();readGrant(root);validateLiveGrant(grant,sourceIdentity);};
  const checked=(cmd,args,options={})=>{boundary();const r=overall.spawnSync(cmd,args,{cwd:root,encoding:'utf8',...options,timeout:deadline.timeout(options.timeout??30000),killSignal:'SIGKILL'});if(!r.captureComplete||r.status!==0)throw new Error(`Command failed ${cmd}; status ${r.status}; ${r.stderr.slice(-3000)}`);return r;};
  const cleanup=(requirePresent=false)=>{
    if(!container)return;
    cleanupDisposable({container,requirePresent,check:()=>deadline.check(true),run:args=>overall.spawnSync('docker',args,{encoding:'utf8',timeout:deadline.timeout(args[0]==='rm'?30000:10000,true),killSignal:'SIGKILL'})});
    container=null;
  };
  try {
    if(process.versions.node!=='24.19.0')throw new Error('Exact Node24.19.0 required');
    if(!/^[a-f0-9]{40}$/.test(exactHead??''))throw new Error('Exact source head required');
    validateRuntimeEvent(JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')), {pr:Number(process.env.RUNTIME_PR_NUMBER),head:exactHead,repository:process.env.GITHUB_REPOSITORY,runAttempt:process.env.GITHUB_RUN_ATTEMPT});
    const jobDeadline=Number(process.env.CTRL003_JOB_DEADLINE_EPOCH_MS);
    if(!Number.isSafeInteger(jobDeadline)||jobDeadline>Date.now()+18*60000)throw new Error('Missing or invalid conservative job deadline');
    deadline=createDeadline({expiresAt:grant.expires_at,jobDeadline});
    // Monotonic origin is fixed once, bounded by grant and conservative job allowance, with 120s cleanup/transport reserve.
    const inheritedWorkEnd=Math.floor(Math.min(Date.parse(grant.expires_at),jobDeadline)-120000);
    sourceIdentity={repository:process.env.GITHUB_REPOSITORY,repositoryId:1353041974,pr:Number(process.env.RUNTIME_PR_NUMBER),base:grant.base,descendsFromStartingHead:true};
    baseline=fs.mkdtempSync(join(tmpdir(),'ctrl003-original-'));
    identity={source_root:root,original_root:baseline,node_version:process.versions.node,head:exactHead,run_id:process.env.GITHUB_RUN_ID,run_attempt:process.env.GITHUB_RUN_ATTEMPT,job:process.env.GITHUB_JOB,repository:process.env.GITHUB_REPOSITORY,grant_sha256:EXPECTED_GRANT_SHA256,job_deadline_epoch_ms:jobDeadline,work_deadline_epoch_ms:inheritedWorkEnd,cleanup_transport_reserve_ms:120000};
    fs.writeFileSync(join(evidence,'identity.json'),canonical(identity));
    fs.writeFileSync(join(evidence,'runtime-plan.json'),canonical({schema:'CTRL003_RUNTIME_PLAN/v1',phases:EXPECTED_PHASES,expected_sql_inventory:EXPECTED_SQL_INVENTORY,required_operations:OPERATION_CONTRACT,capture_inventory:'Every attempted subprocess registered before spawn; mandatory SQL suite stages required; direct-child output only; process groups killed after close/timeout.'}));
    await phase('preflight',()=>{
      if(checked('git',['rev-parse','HEAD']).stdout.trim()!==exactHead||checked('git',['status','--porcelain']).stdout.trim())throw new Error('Checked-out source mismatch or dirty tree');
      checked('git',['merge-base','--is-ancestor',grant.starting_head,exactHead]);
      if(checked('git',['rev-parse',grant.base+'^{tree}']).stdout.trim()!==grant.base_tree)throw new Error('Original tree mismatch');
      checked('docker',['version','--format','{{json .}}']);checked('docker',['pull',image],{timeout:90000});
      checked('psql',['--version']);
    });
    await phase('original-source',()=>{checked('git',['archive',grant.base,'-o',join(baseline,'original.tar')]);checked('tar',['-xf',join(baseline,'original.tar'),'-C',baseline]);checked('git',['apply',join(root,'ci/regressions/ctrl003-r1-original.patch')],{cwd:baseline});});
    await phase('deterministic',()=>{
      checked('node',['scripts/validate-ctrl003.mjs']);
      checked('node',['--test','--test-timeout=20000','ci/regressions/test-ctrl003-r1-boundary.mjs','ci/regressions/ctrl003-completion-regressions.mjs','ci/regressions/ctrl003-completion-phase-regressions.mjs']);
      checked('node',['ci/regressions/test-ctrl003-process-evidence.mjs']);
      for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'])checked('node',[`scripts/${script}`,'--self-test-target-safety']);
    });
    for(const generation of ['original','repaired']){
      await phase(generation+'-start',async()=>{
        // Known deterministic name ensures a timed-out docker run can still be cleaned.
        container=`ctrl003-${process.env.GITHUB_RUN_ID}-${generation}`;
        const started=checked('docker',['run','--name',container,'--detach','--rm','--publish','127.0.0.1:5432:5432','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_DB=ctrl003_ci',image]);
        if(!/^[a-f0-9]{64}$/.test(started.stdout.trim()))throw new Error('Invalid disposable container identity');container=started.stdout.trim();
        await pollReadiness({check:boundary,run:()=>overall.spawnSync('docker',['exec',container,'pg_isready','-U','postgres','-d','ctrl003_ci'],{encoding:'utf8',timeout:deadline.timeout(5000),killSignal:'SIGKILL'})});
        const version=checked('docker',['exec',container,'psql','-U','postgres','-d','ctrl003_ci','-X','-Atc','SHOW server_version']).stdout.trim();if(!/^17\.11(?:\s|$)/.test(version))throw new Error('Wrong exact PostgreSQL server');
      });
      const cwd=generation==='original'?baseline:root;
      for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'])await phase(generation+'/'+script,()=>{
        const suite=script.replace('.mjs',''),env={...process.env,TEST_DATABASE_URL:'postgresql://postgres@127.0.0.1:5432/ctrl003_ci',CTRL001_DISPOSABLE_DATABASE:'YES',CTRL001_ISOLATED_CLUSTER:'YES',CTRL002_DISPOSABLE_DATABASE:'YES',CTRL002_ISOLATED_CLUSTER:'YES',CTRL003_DISPOSABLE_DATABASE:'YES',CTRL003_ISOLATED_CLUSTER:'YES',CTRL001_POSTGRES_SERVICE_CONTAINER_ID:container,CTRL003_POSTGRES_SERVICE_CONTAINER_ID:container,CTRL003_CAPTURE_HOOK:'YES',CTRL003_WORK_DEADLINE_EPOCH_MS:String(inheritedWorkEnd),CTRL003_BOUNDARY_DIR:join(evidence,generation,suite,'boundary'),CTRL003_PROCESS_EVIDENCE_DIR:join(evidence,generation,suite,'repaired-helper')};
        boundary();const r=overall.spawnSync('node',['--import',self,join(cwd,'scripts',script)],{cwd,env,encoding:'utf8',timeout:deadline.timeout(180000),killSignal:'SIGKILL'});
        if(!r.captureComplete)throw new Error('Runner capture incomplete');
        if(generation==='original'&&script==='test-ctrl003-postgres.mjs'){
          const targets=capturePaths().map(p=>strictJSON(fs.readFileSync(join(evidence,p)))).filter(m=>m.command==='psql'&&m.args.includes(join(baseline,'db/tests/003_ctrl003.sql')));
          if(r.status===0||targets.length!==1||targets[0].exit_status!==3)throw new Error('Original R1 false acknowledgement was not reproduced');
          const counterexample=assertOriginalCounterexample(fs.readFileSync(join(baseline,'db/tests/003_ctrl003.sql'),'utf8'),fs.readFileSync(targets[0].stderr_path,'utf8'),join(baseline,'db/tests/003_ctrl003.sql'),targets[0].exit_status);
          fs.writeFileSync(join(evidence,'original-r1.json'),canonical({counterexample,runner_status:r.status,original_head:grant.base,instrumentation:'Original immutable SQL plus exact immutable changed-budget patch; subprocess hook only.'}));
        }else if(r.status!==0)throw new Error(`Suite failed ${generation}/${script}: ${r.stderr.slice(-4000)}`);
      });
      await phase(generation+'-cleanup',()=>cleanup(true));
    }
    boundary();verifyCaptureTree(evidence);
  }catch(error){failure=error;}
  finally{
    try{if(container)cleanup();fs.writeFileSync(join(evidence,'cleanup.json'),canonical({status:'COMPLETE',containers_remaining:0,process_tree_policy:'KILL_PROCESS_GROUPS'}));}
    catch(error){failure??=error;fs.writeFileSync(join(evidence,'cleanup.json'),canonical({status:'FAILED',message:error.message,containers_remaining:container?1:0,process_tree_policy:'KILL_PROCESS_GROUPS'}));}
    if(!failure){try{boundary();verifyRuntimePhases(evidence,{allowPendingResult:true});verifyCaptureTree(evidence);}catch(error){failure=error;}}
    if(failure)fs.writeFileSync(join(evidence,'runtime-failure.json'),canonical({status:'RUNTIME_FAILED',message:failure.message,stack:failure.stack,task_state_claim:'NONE'}));
    else fs.writeFileSync(join(evidence,'runtime-result.json'),canonical({status:'RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION',task_state_claim:'NONE',...identity}));
    if(deadline)deadline.check(true);transportEvidence(evidence,line=>{if(deadline)deadline.check(true);fs.writeSync(1,line+'\n');});
  }
  if(failure)throw failure;
}
if(process.env.CTRL003_CAPTURE_HOOK==='YES')installBoundaryCapture(process.env.CTRL003_BOUNDARY_DIR);
if(process.argv[1] && resolve(process.argv[1])===self) {
  if(process.argv[2]==='--decode')decodeEvidence(fs.readFileSync(process.argv[3],'utf8'),process.argv[4]);
  else await main();
}
