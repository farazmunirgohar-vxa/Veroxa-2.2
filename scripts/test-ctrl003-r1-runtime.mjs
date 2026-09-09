// Task-local instrumentation only. Original runners and SQL remain byte-preserved.
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
const self = fileURLToPath(import.meta.url);
const root = resolve(dirname(self), '..');
const nativeSync = cp.spawnSync;
const nativeSpawn = cp.spawn;
const sha = b => createHash('sha256').update(b).digest('hex');
const canonical = x => JSON.stringify(x);
let fatalCapture = false;
const captureFailure = error => { fatalCapture = true; process.exitCode = 86; return error; };

export function createBoundaryCapture(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const begin = (command, args, options) => {
    const dir = fs.mkdtempSync(join(directory, 'boundary-'));
    const paths = ['stdout.bin', 'stderr.bin'].map(p => join(dir, p));
    const metaPath = join(dir, 'metadata.json');
    const meta = { schema: 'CTRL003_BOUNDARY_CAPTURE/v1', command, args,
      cwd: options.cwd ?? process.cwd(), started_at: new Date().toISOString(),
      timeout_ms: options.timeout ?? null, kill_signal: options.killSignal ?? 'SIGTERM',
      environment_sha256: sha(canonical(Object.entries(options.env ?? process.env).sort())),
      input_bytes: options.input == null ? 0 : Buffer.byteLength(options.input),
      input_sha256: options.input == null ? null : sha(options.input),
      stdout_path: paths[0], stderr_path: paths[1], capture_complete: false, state: 'STARTING' };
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
        if (!meta.capture_complete) captureFailure(problem ?? result.error ?? new Error('signaled child'));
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
      try { result = nativeSync(command,args,{...options, stdio:[stdio[0] ?? 'pipe',...cap.fds]}); }
      catch(error) { cap.finish({error}); throw error; }
      const done = cap.finish(result);
      const decoded = done.streams.map(b => options.encoding && options.encoding !== 'buffer' ? b.toString(options.encoding) : b);
      return {...result, stdout:decoded[0],stderr:decoded[1],output:[null,...decoded], evidence:done.metadata,captureComplete:done.complete};
    },
    spawn(command, args = [], options = {}) {
      pipeStdio(options);
      const cap = begin(command,args,options);
      let child;
      try { child = nativeSpawn(command,args,options); }
      catch(error) { cap.finish({error}); throw error; }
      let processError;
      child.stdout.on('data',b=>cap.write(0,b));
      child.stderr.on('data',b=>cap.write(1,b));
      child.on('error',e=>{processError=e;});
      child.prependListener('close',(status,signal)=>{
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

export function verifyCaptureTree(directory) {
  const entries=[];
  const walk=d=>{ for(const e of fs.readdirSync(d,{withFileTypes:true})) {
    const p=join(d,e.name); if(e.isDirectory()) walk(p); else if(e.isFile()) entries.push(p); else throw new Error('Non-file evidence entry');
  }};
  walk(directory);
  const metas=entries.filter(p=>p.endsWith('/metadata.json'));
  if(!metas.length) throw new Error('No process capture metadata');
  for(const p of metas) {
    const m=JSON.parse(fs.readFileSync(p,'utf8'));
    if(!m.capture_complete || m.state!=='CLOSED') throw new Error(`Incomplete process evidence: ${p}`);
    for(const stream of ['stdout','stderr']) {
      const target=m[`${stream}_path`];
      if(!resolve(target).startsWith(resolve(directory)+'/')) throw new Error('Capture path outside evidence');
      const b=fs.readFileSync(target);
      if(b.length!==m[`${stream}_bytes`] || sha(b)!==m[`${stream}_sha256`]) throw new Error('Raw evidence mismatch');
    }
  }
  return entries.sort();
}

export function transportEvidence(directory, write = line=>fs.writeSync(1,line+'\n')) {
  const entries=[];
  const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory())walk(p);else if(e.isFile())entries.push(p);else throw new Error('Invalid evidence entry');}};
  walk(directory);
  const manifest=entries.sort().map(p=>{const b=fs.readFileSync(p);return {path:relative(directory,p),bytes:b.length,sha256:sha(b)};});
  const nonce=sha(canonical(manifest));
  const manifestBytes=Buffer.from(canonical(manifest));
  write(`VXA_EVIDENCE_BEGIN ${nonce} ${manifestBytes.length}`);
  for(let off=0;off<manifestBytes.length;off+=3072)write(`VXA_EVIDENCE_MANIFEST ${nonce} ${off} ${manifestBytes.subarray(off,off+3072).toString('base64')}`);
  for(const item of manifest) {
    const b=fs.readFileSync(join(directory,item.path));
    for(let off=0;off<b.length;off+=3072) write(`VXA_EVIDENCE_CHUNK ${nonce} ${Buffer.from(item.path).toString('base64')} ${off} ${b.subarray(off,off+3072).toString('base64')}`);
  }
  write(`VXA_EVIDENCE_END ${nonce}`);
  return manifest;
}

export function decodeEvidence(log, destination) {
  const lines=log.split(/\r?\n/).map(l=>l.slice(l.indexOf('VXA_EVIDENCE_'))).filter(l=>l.startsWith('VXA_EVIDENCE_'));
  const starts=lines.filter(l=>l.startsWith('VXA_EVIDENCE_BEGIN '));
  if(starts.length!==1) throw new Error('Expected exactly one evidence transport');
  const [,nonce,manifestLength]=starts[0].split(' ');
  const pieces=lines.filter(l=>l.startsWith('VXA_EVIDENCE_MANIFEST '));let expectedOffset=0;
  const buffers=pieces.map(l=>{const [,n,o,data]=l.split(' ');const b=Buffer.from(data,'base64');
    if(n!==nonce||String(expectedOffset)!==o||b.toString('base64')!==data)throw new Error('Invalid manifest chunk');expectedOffset+=b.length;return b;});
  const manifestBytes=Buffer.concat(buffers);
  if(String(manifestBytes.length)!==manifestLength||sha(manifestBytes)!==nonce)throw new Error('Manifest identity mismatch');
  const manifest=JSON.parse(manifestBytes.toString());
  if(canonical(manifest)!==manifestBytes.toString())throw new Error('Noncanonical manifest');
  if(lines.filter(l=>l===`VXA_EVIDENCE_END ${nonce}`).length!==1) throw new Error('Missing transport completion');
  const chunks=new Map(manifest.map(m=>[m.path,[]]));
  for(const line of lines.filter(l=>l.startsWith('VXA_EVIDENCE_CHUNK '))) {
    const [,n,p,o,data]=line.split(' '); const path=Buffer.from(p,'base64').toString();
    if(n!==nonce || !chunks.has(path)) throw new Error('Unknown evidence chunk');
    if(Buffer.from(data,'base64').toString('base64')!==data || !/^(0|[1-9][0-9]*)$/.test(o))throw new Error('Invalid chunk encoding');
    chunks.get(path).push({offset:Number(o),bytes:Buffer.from(data,'base64')});
  }
  fs.mkdirSync(destination,{recursive:true});
  for(const item of manifest) {
    if(item.path.startsWith('/')||item.path.split('/').includes('..'))throw new Error('Unsafe transport path');
    const parts=chunks.get(item.path);let count=0;
    for(const p of parts){if(p.offset!==count)throw new Error('Missing/reordered/duplicate chunk');count+=p.bytes.length;}
    const b=Buffer.concat(parts.map(p=>p.bytes));
    if(b.length!==item.bytes||sha(b)!==item.sha256)throw new Error('Transport bytes mismatch');
    const p=join(destination,item.path);fs.mkdirSync(dirname(p),{recursive:true});fs.writeFileSync(p,b,{flag:'wx'});
  }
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

async function main() {
  const evidence=process.env.CTRL003_RUNTIME_EVIDENCE_DIR;
  if(!evidence)throw new Error('Explicit evidence directory required');
  fs.mkdirSync(evidence,{recursive:true});
  const overall=createBoundaryCapture(join(evidence,'commands'));
  let container;
  try {
  const image='postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
  const exactHead=process.env.EXPECTED_HEAD_SHA;
  if(!/^[a-f0-9]{40}$/.test(exactHead??''))throw new Error('Exact source head required');
  validateRuntimeEvent(JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')), {pr:Number(process.env.RUNTIME_PR_NUMBER),head:exactHead,repository:process.env.GITHUB_REPOSITORY,runAttempt:process.env.GITHUB_RUN_ATTEMPT});
  const identity={head:exactHead,run_id:process.env.GITHUB_RUN_ID,run_attempt:process.env.GITHUB_RUN_ATTEMPT,job:process.env.GITHUB_JOB,repository:process.env.GITHUB_REPOSITORY};
  fs.writeFileSync(join(evidence,'identity.json'),canonical(identity));
  const grant=JSON.parse(fs.readFileSync(join(root,'docs/evidence/ctrl003-r1-manual-runtime-20260909/GRANT.json'),'utf8'));
  const boundary=()=>{if(Date.now()<Date.parse(grant.admitted_at)||Date.now()>=Date.parse(grant.expires_at))throw new Error('Manual grant expired');if(process.env.GITHUB_REPOSITORY!==grant.repository)throw new Error('Repository identity mismatch');};
  const checked=(cmd,args,options={})=>{
    boundary();
    const r=overall.spawnSync(cmd,args,{cwd:root,encoding:'utf8',...options,timeout:Math.max(1,Math.min(options.timeout??30000,Date.parse(grant.expires_at)-Date.now()))});
    if(!r.captureComplete||r.status!==0)throw new Error(`Command failed ${cmd}; status ${r.status}; ${r.stderr.slice(-3000)}`);return r;
  };
  if(checked('git',['rev-parse','HEAD']).stdout.trim()!==exactHead)throw new Error('Checked-out head mismatch');
  if(checked('git',['rev-parse','d3b85935878bb884185bc01234ed92aeaf8f9621^{tree}']).stdout.trim()!=='ba643a877e39d909b75cc912c395911bca735075')throw new Error('Original tree mismatch');
  const baseline=fs.mkdtempSync(join(tmpdir(),'ctrl003-original-'));
  checked('git',['archive','d3b85935878bb884185bc01234ed92aeaf8f9621','-o',join(baseline,'original.tar')]);
  checked('tar',['-xf',join(baseline,'original.tar'),'-C',baseline]);
  checked('git',['apply',join(root,'ci/regressions/ctrl003-r1-original.patch')],{cwd:baseline});
    checked('node',['ci/regressions/test-ctrl003-process-evidence.mjs']);
    checked('node',['--test','--test-timeout=20000','ci/regressions/test-ctrl003-r1-boundary.mjs']);
    checked('node',['scripts/validate-ctrl003.mjs']);
    for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs']) checked('node',[`scripts/${script}`,'--self-test-target-safety']);
    for(const phase of ['original','repaired']) {
      container=checked('docker',['run','--detach','--rm','--publish','127.0.0.1:5432:5432','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_DB=ctrl003_ci',image]).stdout.trim();
      if(!/^[a-f0-9]{64}$/.test(container))throw new Error('Invalid disposable container identity');
      let ready=false;
      for(let i=0;i<30;i++) {
        const r=overall.spawnSync('docker',['exec',container,'pg_isready','-U','postgres','-d','ctrl003_ci'],{encoding:'utf8',timeout:5000});
        if(!r.captureComplete)throw new Error('Readiness capture failed');
        if(r.status===0){ready=true;break;}await new Promise(r=>setTimeout(r,500));
      }
      if(!ready)throw new Error('Disposable PostgreSQL did not start');
      const cwd=phase==='original'?baseline:root;
      const env={...process.env,TEST_DATABASE_URL:'postgresql://postgres@127.0.0.1:5432/ctrl003_ci',
        CTRL001_DISPOSABLE_DATABASE:'YES',CTRL001_ISOLATED_CLUSTER:'YES',CTRL002_DISPOSABLE_DATABASE:'YES',CTRL002_ISOLATED_CLUSTER:'YES',CTRL003_DISPOSABLE_DATABASE:'YES',CTRL003_ISOLATED_CLUSTER:'YES',
        CTRL001_POSTGRES_SERVICE_CONTAINER_ID:container,CTRL003_POSTGRES_SERVICE_CONTAINER_ID:container,
        CTRL003_CAPTURE_HOOK:'YES',CTRL003_BOUNDARY_DIR:join(evidence,phase,'boundary'),CTRL003_PROCESS_EVIDENCE_DIR:join(evidence,phase,'repaired-helper')};
      for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs']) {
        boundary();
        const r=overall.spawnSync('node',['--import',self,join(cwd,'scripts',script)],{cwd,env,encoding:'utf8',timeout:Math.max(1,Math.min(180000,Date.parse(grant.expires_at)-Date.now())),killSignal:'SIGKILL'});
        const expected=phase==='original'&&script==='test-ctrl003-postgres.mjs';
        if(!r.captureComplete)throw new Error('Runner capture incomplete');
        if(expected) {
          const targets=[];const gather=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory())gather(p);else if(e.name==='metadata.json'){const m=JSON.parse(fs.readFileSync(p,'utf8'));if(m.command==='psql'&&m.args.includes(join(baseline,'db/tests/003_ctrl003.sql')))targets.push(m);}}};gather(env.CTRL003_BOUNDARY_DIR);
          const exact='statement unexpectedly succeeded; expected /23514:.*contradictory/';
          if(r.status===0 || targets.length!==1 || targets[0].exit_status!==3 || !targets[0].capture_complete)throw new Error('Original R1 false acknowledgement was not reproduced');
          const counterexample=assertOriginalCounterexample(fs.readFileSync(join(baseline,'db/tests/003_ctrl003.sql'),'utf8'),fs.readFileSync(targets[0].stderr_path,'utf8'),join(baseline,'db/tests/003_ctrl003.sql'),targets[0].exit_status);
          fs.writeFileSync(join(evidence,'original-r1.json'),canonical({counterexample,expected_failure:exact,runner_status:r.status,original_head:'d3b85935878bb884185bc01234ed92aeaf8f9621',instrumentation:'node --import subprocess boundary hook; original SQL plus bound regression patch'}));
        } else if(r.status!==0)throw new Error(`Suite failed ${phase}/${script}: ${r.stderr.slice(-4000)}`);
      }
      checked('docker',['rm','--force',container]);container=null;
    }
    verifyCaptureTree(evidence);
    fs.writeFileSync(join(evidence,'runtime-result.json'),canonical({status:'RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION',task_state_claim:'NONE',...identity}));
  } catch(error) {
    fs.writeFileSync(join(evidence,'runtime-failure.json'),canonical({status:'RUNTIME_FAILED',message:error.message,stack:error.stack,task_state_claim:'NONE'}));
    throw error;
  } finally {
    try {
      if(container) {
        const result=overall.spawnSync('docker',['rm','--force',container],{encoding:'utf8',timeout:30000});
        if(!result.captureComplete||result.status!==0)throw new Error('Disposable container cleanup failed');
      }
    } finally { transportEvidence(evidence); }
  }
}
if(process.env.CTRL003_CAPTURE_HOOK==='YES')installBoundaryCapture(process.env.CTRL003_BOUNDARY_DIR);
if(process.argv[1] && resolve(process.argv[1])===self) {
  if(process.argv[2]==='--decode')decodeEvidence(fs.readFileSync(process.argv[3],'utf8'),process.argv[4]);
  else await main();
}
