import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource,validatePlannerSafeAssertions,ACTIVATION_PATH,CARRIER_PATHS,
  BASE_TREE as CARRIER_BASE_TREE,BASE_MANIFEST as CARRIER_BASE_MANIFEST} from './g2-002-runtime-carrier-contract.mjs';
import {validateActivation,validateAuthorityReadback,validateNativeRunContext,validateRuntimeImageIdentity,verifiedCleanupIdentity,
  sqlStdinFor,validateSqlGroupOutput,executeSqlGroup,executeSqlPlan,settleRuntimeFailure,executeAssertionSemanticsPreflight,snapshotProcessResult,validateApiProofOutput,SQL_GROUP_LABELS,PRE_SQL_SENTINEL,
  REPOSITORY,REF,WORKFLOW_PATH,IMAGE,CHECKOUT_SHA,SETUP_NODE_SHA,NODE_SHA256,
  BASE_TREE as RUNNER_BASE_TREE,BASE_MANIFEST as RUNNER_BASE_MANIFEST} from '../../scripts/test-g2-002-postgres-live.mjs';

const sourceRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const serial=(name,fn)=>test(name,{concurrency:false},fn);
const bound=process.env.G2_002_CARRIER_TMP_ROOT;
if(!bound||!path.isAbsolute(bound))throw Error('G2_002_TEST_TMP_REQUIRED');
fs.mkdirSync(bound,{recursive:true,mode:0o700});
const realBound=fs.realpathSync(bound);
if(realBound==='/'||realBound==='/tmp'||realBound==='/workspace')throw Error('G2_002_TEST_TMP_SCOPE');
if(realBound===sourceRoot||realBound.startsWith(`${sourceRoot}${path.sep}`))throw Error('G2_002_TEST_TMP_SOURCE_SCOPE');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'
  ?`{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`:JSON.stringify(value);
const activeCases=new Set();
const pause=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
const residue=()=>fs.readdirSync(realBound).filter(name=>name.startsWith('carrier-case-')).sort();
const withOverlay=(entries,fn)=>{
  const original={existsSync:fs.existsSync,readFileSync:fs.readFileSync,readdirSync:fs.readdirSync,statSync:fs.statSync};
  const key=value=>path.resolve(String(value));
  const entry=value=>entries.get(key(value));
  fs.existsSync=value=>entries.has(key(value))?entry(value)!==null:original.existsSync(value);
  fs.readFileSync=(value,options)=>{const item=entry(value);if(item===undefined)return original.readFileSync(value,options);if(item===null)throw Object.assign(Error('ENOENT'),{code:'ENOENT'});
    const bytes=Buffer.from(item.bytes);const encoding=typeof options==='string'?options:options?.encoding;return encoding?bytes.toString(encoding):bytes;};
  fs.statSync=(value,options)=>{const item=entry(value);if(item===undefined)return original.statSync(value,options);if(item===null)throw Object.assign(Error('ENOENT'),{code:'ENOENT'});
    return {mode:0o100000|item.mode};};
  fs.readdirSync=(directory,options)=>{const absolute=key(directory),rows=original.readdirSync(directory,options),withTypes=options?.withFileTypes===true;
    const changed=[...entries].filter(([name])=>path.dirname(name)===absolute),removed=new Set(changed.filter(([,item])=>item===null).map(([name])=>path.basename(name)));
    const kept=rows.filter(row=>!removed.has(withTypes?row.name:row));const names=new Set(kept.map(row=>withTypes?row.name:row));
    for(const [name,item] of changed)if(item!==null&&!names.has(path.basename(name))){const leaf=path.basename(name);kept.push(withTypes?{name:leaf,isFile:()=>true,isDirectory:()=>false,isSymbolicLink:()=>false}:leaf);}
    return kept.sort((a,b)=>Buffer.compare(Buffer.from(withTypes?a.name:a),Buffer.from(withTypes?b.name:b)));
  };
  try{return fn();}finally{Object.assign(fs,original);}
};
const cleanup=async(p,pending=[])=>{
  const settled=await Promise.allSettled(pending);const rejected=settled.find(result=>result.status==='rejected');
  await fs.promises.rm(p,{recursive:true,force:true,maxRetries:5,retryDelay:20});activeCases.delete(p);
  assert.equal(fs.existsSync(p),false,`carrier case cleanup failed: ${path.basename(p)}`);
  if(rejected)throw rejected.reason;
};
const assertClean=()=>assert.deepEqual(residue(),[],'carrier case residue remained after test lifecycle');
const assertStableClean=async()=>{
  for(const milliseconds of [0,50,200,500,1000]){
    await pause(milliseconds);
    for(const name of residue())await fs.promises.rm(path.join(realBound,name),{recursive:true,force:true,maxRetries:5,retryDelay:20});
    assertClean();
  }
};
const mutate=async(spec)=>{const f=path.join(sourceRoot,spec.file),raw=fs.readFileSync(f,'utf8'),mode=fs.statSync(f).mode&0o777;
  assert(raw.includes(spec.from),`missing mutation needle ${spec.name}`);
  withOverlay(new Map([[f,{bytes:Buffer.from(raw.replace(spec.from,spec.to)),mode}]]),()=>assert.throws(()=>validateCarrierSource(sourceRoot),spec.name));
  assert.doesNotThrow(()=>validateCarrierSource(sourceRoot),`${spec.name} overlay restoration`);
};

serial('benign seven-file additive carrier validates',()=>{
  const result=validateCarrierSource(sourceRoot);assert.equal(result.base.files,440);assert.equal(result.candidate.files,447);
  assert.deepEqual(result.additions.map(item=>item.path),CARRIER_PATHS);
});

serial('publication without marker is inert by construction',()=>{
  assert.equal(fs.existsSync(path.join(sourceRoot,ACTIVATION_PATH)),false);
  const workflow=fs.readFileSync(path.join(sourceRoot,WORKFLOW_PATH),'utf8');
  assert(workflow.includes('branches:\n      - runtime/g2-002-disposable-proof9-20260928'));
  assert(workflow.includes("github.ref == 'refs/heads/runtime/g2-002-disposable-proof9-20260928'"));
  assert(workflow.includes('group: g2-002-disposable-runtime-proof9-20260928'));
  for(const forbidden of ['runtime/g2-002-disposable-proof-20260927','runtime/g2-002-disposable-proof2-20260928',
    'runtime/g2-002-disposable-proof3-20260928','runtime/g2-002-disposable-proof4-20260928',
    'runtime/g2-002-disposable-proof5-20260928','runtime/g2-002-disposable-proof6-20260928',
    'runtime/g2-002-disposable-proof7-20260928','runtime/g2-002-disposable-proof8-20260928'])assert.equal(workflow.includes(forbidden),false,forbidden);
  assert(workflow.includes('paths:\n      - .g2-002-runtime-activation.json'));
});

serial('proof9 workflow runner and concurrency routing are exact and coherent',()=>{
  const workflow=fs.readFileSync(path.join(sourceRoot,WORKFLOW_PATH),'utf8');
  const trigger=workflow.match(/branches:\n\s+- (runtime\/g2-002-disposable-proof[^\n]+)/)?.[1];
  const jobRef=workflow.match(/github\.ref == 'refs\/heads\/(runtime\/g2-002-disposable-proof[^']+)'/)?.[1];
  const group=workflow.match(/group: (g2-002-disposable-runtime-proof[^\n]+)/)?.[1];
  assert.equal(trigger,'runtime/g2-002-disposable-proof9-20260928');
  assert.equal(jobRef,trigger);assert.equal(REF,`refs/heads/${trigger}`);
  assert.equal(group,'g2-002-disposable-runtime-proof9-20260928');
  for(const route of ['runtime/g2-002-disposable-proof-20260927','runtime/g2-002-disposable-proof2-20260928',
    'runtime/g2-002-disposable-proof3-20260928','runtime/g2-002-disposable-proof4-20260928',
    'runtime/g2-002-disposable-proof5-20260928','runtime/g2-002-disposable-proof6-20260928',
    'runtime/g2-002-disposable-proof7-20260928','runtime/g2-002-disposable-*']){
    assert.notEqual(trigger,route);assert.notEqual(jobRef,route);
  }
});

serial('later exact marker is necessary but not sufficient',async()=>{
  const markerPath=path.join(sourceRoot,ACTIVATION_PATH);
  withOverlay(new Map([[markerPath,{bytes:Buffer.from('{}'),mode:0o644}]]),()=>{assert.doesNotThrow(()=>validateCarrierSource(sourceRoot,{activation:true}));assert.throws(()=>validateActivation({}));});
  assert.doesNotThrow(()=>validateCarrierSource(sourceRoot));
});

const cases=[
  ['trigger widening',WORKFLOW_PATH,'  push:','  pull_request:\n  push:'],
  ['branch weakening',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','**'],
  ['proof1 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof-20260927'],
  ['proof2 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof2-20260928'],
  ['proof3 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof3-20260928'],
  ['proof4 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof4-20260928'],
  ['proof5 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof5-20260928'],
  ['proof6 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof6-20260928'],
  ['proof7 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof7-20260928'],
  ['proof8 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof9-20260928','runtime/g2-002-disposable-proof8-20260928'],
  ['proof1 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof-20260927"],
  ['proof2 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof2-20260928"],
  ['proof3 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof3-20260928"],
  ['proof4 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof4-20260928"],
  ['proof5 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof5-20260928"],
  ['proof6 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof6-20260928"],
  ['proof7 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof7-20260928"],
  ['proof8 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof9-20260928","refs/heads/runtime/g2-002-disposable-proof8-20260928"],
  ['wildcard job ref',WORKFLOW_PATH,"github.ref == 'refs/heads/runtime/g2-002-disposable-proof9-20260928'","github.ref.startsWith('refs/heads/runtime/g2-002-')"],
  ['path weakening',WORKFLOW_PATH,'.g2-002-runtime-activation.json','**'],
  ['permissions widening',WORKFLOW_PATH,'contents: read','contents: write'],
  ['issues permission reintroduced',WORKFLOW_PATH,'permissions:\n  contents: read','permissions:\n  contents: read\n  issues: read'],
  ['actions permission reintroduced',WORKFLOW_PATH,'permissions:\n  contents: read','permissions:\n  contents: read\n  actions: read'],
  ['concurrency weakening',WORKFLOW_PATH,'cancel-in-progress: false','cancel-in-progress: true'],
  ['proof1 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof-20260927'],
  ['proof2 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof2-20260928'],
  ['proof3 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof3-20260928'],
  ['proof4 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof4-20260928'],
  ['proof5 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof5-20260928'],
  ['proof6 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof6-20260928'],
  ['proof7 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof7-20260928'],
  ['proof8 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof9-20260928','group: g2-002-disposable-runtime-proof8-20260928'],
  ['attempt weakening',WORKFLOW_PATH,'github.run_attempt == 1','github.run_attempt >= 1'],
  ['unpinned checkout',WORKFLOW_PATH,'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683','actions/checkout@v4'],
  ['unpinned setup node',WORKFLOW_PATH,'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020','actions/setup-node@v4'],
  ['unpinned image',WORKFLOW_PATH,'postgres:17.11-alpine3.24@sha256:','postgres:17.11-alpine3.24 #'],
  ['node version substitution',WORKFLOW_PATH,'node-version: 24.19.0','node-version: 24'],
  ['container identity omission',WORKFLOW_PATH,'${{ job.services.postgres.id }}','container-name'],
  ['credential persistence',WORKFLOW_PATH,'persist-credentials: false','persist-credentials: true'],
  ['job token introduction',WORKFLOW_PATH,'G2_002_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}','G2_002_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}\n          GITHUB_TOKEN: ${{ github.token }}'],
  ['secret introduction',WORKFLOW_PATH,'G2_002_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}','G2_002_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}\n          GH_TOKEN: ${{ secrets.TOKEN }}'],
  ['artifact upload',WORKFLOW_PATH,'run: node scripts/test-g2-002-postgres-live.mjs','uses: actions/upload-artifact@v4'],
  ['timeout widening',WORKFLOW_PATH,'timeout-minutes: 12','timeout-minutes: 120'],
  ['bootstrap superuser', 'supabase/bootstrap/g2_002_disposable_bootstrap.sql','nologin nosuperuser','nologin superuser'],
  ['bootstrap inherit', 'supabase/bootstrap/g2_002_disposable_bootstrap.sql','noinherit','inherit'],
  ['bootstrap bypassrls', 'supabase/bootstrap/g2_002_disposable_bootstrap.sql','nobypassrls','bypassrls'],
  ['bootstrap grant widening','supabase/bootstrap/g2_002_disposable_bootstrap.sql','grant select, insert, update, delete','grant all'],
  ['bootstrap RLS omission','supabase/bootstrap/g2_002_disposable_bootstrap.sql','force row level security','disable row level security'],
  ['bootstrap owner weakening','supabase/bootstrap/g2_002_disposable_bootstrap.sql','owner to postgres','owner to authenticated'],
  ['fresh guard omission','supabase/bootstrap/g2_002_disposable_bootstrap.sql','g2_002_disposable_destination_occupied','g2_002_guard_removed'],
  ['node hash substitution','scripts/test-g2-002-postgres-live.mjs',NODE_SHA256,'0'.repeat(64)],
  ['node path substitution','scripts/test-g2-002-postgres-live.mjs','/node/24.19.0/x64/bin/node','/usr/bin/node'],
  ['activation omission','scripts/test-g2-002-postgres-live.mjs',"ACTIVATION_PATH = '.g2-002-runtime-activation.json'","ACTIVATION_PATH = '.missing'"],
  ['runner proof1 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof-20260927'"],
  ['runner proof2 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof2-20260928'"],
  ['runner proof3 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof3-20260928'"],
  ['runner proof4 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof4-20260928'"],
  ['runner proof5 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof5-20260928'"],
  ['runner proof6 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof6-20260928'"],
  ['runner proof7 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof7-20260928'"],
  ['runner proof8 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-proof8-20260928'"],
  ['runner wildcard branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof9-20260928'","BRANCH = 'runtime/g2-002-disposable-*'"],
  ['self digest allowance','scripts/test-g2-002-postgres-live.mjs',"'marker_sha256'","'allowed_marker_sha256'"],
  ['authority helper record bypass','scripts/test-g2-002-postgres-live.mjs','validateAuthorityReadback(value.authority.comment_readback);','true;'],
  ['native context bypass','scripts/test-g2-002-postgres-live.mjs','const context=validateNativeRunContext(process.env);',"const context={head:process.env.GITHUB_SHA,run_id:1,container:process.env.G2_002_SERVICE_CONTAINER_ID,sentinel:PRE_SQL_SENTINEL};"],
  ['run attempt weakening','scripts/test-g2-002-postgres-live.mjs',"GITHUB_RUN_ATTEMPT:'1'","GITHUB_RUN_ATTEMPT:process.env.GITHUB_RUN_ATTEMPT"],
  ['workflow ref weakening','scripts/test-g2-002-postgres-live.mjs','workflowRef !== `${REPOSITORY}/${WORKFLOW_PATH}@${REF}`','false'],
  ['workflow sha weakening','scripts/test-g2-002-postgres-live.mjs','workflowSha !== head','false'],
  ['hosted runner weakening','scripts/test-g2-002-postgres-live.mjs',"RUNNER_ENVIRONMENT:'github-hosted'","RUNNER_ENVIRONMENT:process.env.RUNNER_ENVIRONMENT"],
  ['token acceptance','scripts/test-g2-002-postgres-live.mjs',"['GITHUB_TOKEN','GH_TOKEN']","['NOT_A_TOKEN']"],
  ['https import reintroduced','scripts/test-g2-002-postgres-live.mjs',"import crypto from 'node:crypto';","import crypto from 'node:crypto';\nimport https from 'node:https';"],
  ['fetch reintroduced','scripts/test-g2-002-postgres-live.mjs','const context=validateNativeRunContext(process.env);','await fetch(process.env.GITHUB_API_URL);\n    const context=validateNativeRunContext(process.env);'],
  ['API endpoint dependency','scripts/test-g2-002-postgres-live.mjs','const context=validateNativeRunContext(process.env);','void process.env.GITHUB_API_URL;\n    const context=validateNativeRunContext(process.env);'],
  ['token dependency','scripts/test-g2-002-postgres-live.mjs','const context=validateNativeRunContext(process.env);','void process.env.GITHUB_TOKEN;\n    const context=validateNativeRunContext(process.env);'],
  ['pre-SQL sentinel bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PRE_SQL_SENTINEL')","void 0"],
  ['parent bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PARENT')","void 0"],
  ['tree bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PARENT_TREE')","void 0"],
  ['container state bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_CONTAINER_STATE')","void 0"],
  ['socket bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_SOCKET')","void 0"],
  ['client bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PSQL_VERSION')","void 0"],
  ['server bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_SERVER_VERSION')","void 0"],
  ['cleanup eligibility bypass','scripts/test-g2-002-postgres-live.mjs','cleanupEligible=verifiedCleanupIdentity(container,c,image);','cleanupEligible=container;'],
  ['cleanup raw container fallback','scripts/test-g2-002-postgres-live.mjs',"executeSqlGroup(cleanupEligible,'cleanup'","executeSqlGroup(container,'cleanup'"],
  ['cleanup hex-shape fallback','scripts/test-g2-002-postgres-live.mjs','if(cleanupEligible!==null){','if(container&&hex(container,64)){'],
  ['shell interpolation','scripts/test-g2-002-postgres-live.mjs','spawnSync(binary, args, {cwd:root','spawnSync(binary, args, {shell:true,cwd:root'],
  ['SQL order omission','scripts/test-g2-002-postgres-live.mjs',"['proof',sources.proof]","['proof-omitted',sources.proof]"],
  ['API phase bypass','scripts/test-g2-002-postgres-live.mjs','if(evidence.api_required===true){','if(false){'],
  ['API requirement bypass','scripts/test-g2-002-postgres-live.mjs','api_required:true','api_required:false'],
  ['API resolver count type bypass','scripts/test-g2-002-postgres-live.mjs','!Number.isSafeInteger(value.resolver_calls)','false'],
  ['API child query bypass','scripts/test-g2-002-api-live.mjs',"'g2_002_context_v1'","'g2_002_context_bypass'"],
  ['API UUID seed cast omission','scripts/test-g2-002-api-live.mjs','${literal(tenant.uuid)}::uuid','${literal(tenant.uuid)}'],
  ['cleanup omission','scripts/test-g2-002-postgres-live.mjs',"executeSqlGroup(cleanupEligible,'cleanup'","executeSqlGroup(cleanupEligible,'cleanup-removed'"],
  ['remove interactive stdin','scripts/test-g2-002-postgres-live.mjs','{interactive:true,input,timeout:90000','{interactive:false,input,timeout:90000'],
  ['drop child stdin','scripts/test-g2-002-postgres-live.mjs','{interactive:true,input,timeout:90000','{interactive:true,input:Buffer.alloc(0),timeout:90000'],
  ['bypass database marker','scripts/test-g2-002-postgres-live.mjs','const databaseMarker=validateSqlGroupOutput(label,snapshot.stdout);',"const databaseMarker='spoofed';"],
  ['accept normalized or extra marker output','scripts/test-g2-002-postgres-live.mjs','if(!stdout.equals(expectedBytes))','if(false)'],
  ['failure marker substring count','scripts/test-g2-002-postgres-live.mjs','value===line','value.includes(line)'],
  ['failure terminal outcome omission','scripts/test-g2-002-postgres-live.mjs',"record.label==='cleanup'?fallback:'FAILED_SQL_GROUP'","'SQL_RUNNING'"],
  ['failure source identity omission','scripts/test-g2-002-postgres-live.mjs','source_input_sha256:sha256(source)','source_input_sha256:null'],
  ['failure child stdin identity omission','scripts/test-g2-002-postgres-live.mjs','child_stdin_sha256:sha256(input)','child_stdin_sha256:null'],
  ['failure stdout identity omission','scripts/test-g2-002-postgres-live.mjs','stdout_sha256:sha256(result.stdout)','stdout_sha256:null'],
  ['failure stderr identity omission','scripts/test-g2-002-postgres-live.mjs','stderr_sha256:sha256(result.stderr)','stderr_sha256:null'],
  ['failure marker truth hardcode','scripts/test-g2-002-postgres-live.mjs','database_marker_emitted:markerCount>0','database_marker_emitted:false'],
  ['process plain-record bypass','scripts/test-g2-002-postgres-live.mjs','const record=plainOwnRecord(value,code);','const record=value;'],
  ['process own-status bypass','scripts/test-g2-002-postgres-live.mjs',"const status=ownData(record,'status',`${code}_STATUS`);","const status=record.status;"],
  ['process own-signal bypass','scripts/test-g2-002-postgres-live.mjs',"const signal=ownData(record,'signal',`${code}_SIGNAL`);","const signal=record.signal;"],
  ['process signal allowlist bypass','scripts/test-g2-002-postgres-live.mjs','!SUPPORTED_PROCESS_SIGNALS.has(signal)','!/^SIG[A-Z0-9]+$/.test(signal)'],
  ['process signal bound widening','scripts/test-g2-002-postgres-live.mjs','const PROCESS_SIGNAL_MAX_BYTES=16;','const PROCESS_SIGNAL_MAX_BYTES=1024*1024;'],
  ['process own-stdout bypass','scripts/test-g2-002-postgres-live.mjs',"const stdout=ownData(record,'stdout',`${code}_STDOUT`);","const stdout=record.stdout;"],
  ['process own-stderr bypass','scripts/test-g2-002-postgres-live.mjs',"const stderr=ownData(record,'stderr',`${code}_STDERR`);","const stderr=record.stderr;"],
  ['process stdout clone bypass','scripts/test-g2-002-postgres-live.mjs','stdout:Buffer.from(stdout)','stdout'],
  ['process stderr clone bypass','scripts/test-g2-002-postgres-live.mjs','stderr:Buffer.from(stderr)','stderr'],
  ['process stream bound widening','scripts/test-g2-002-postgres-live.mjs','streamLimit>1024*1024','streamLimit>1024*1024*1024'],
  ['process accessor error bypass','scripts/test-g2-002-postgres-live.mjs',"!Object.prototype.hasOwnProperty.call(errorDescriptor,'value')","false"],
  ['process snapshot trust bypass','scripts/test-g2-002-postgres-live.mjs','if(!trustedProcessSnapshots.has(result))','if(false)'],
  ['spoofed failure trust bypass','scripts/test-g2-002-postgres-live.mjs','record&&trustedFailedSqlGroups.has(record)','record'],
  ['stale plan entry bypass','scripts/test-g2-002-postgres-live.mjs','validateSqlPlanEntry(evidence);','void evidence;'],
  ['terminal PASS invariant bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_TERMINAL_PASS_INVARIANT');","void 0;"],
  ['output bound widening','scripts/test-g2-002-postgres-live.mjs','maxBuffer:256*1024','maxBuffer:256*1024*1024'],
  ['constant division fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","1/0; assertionBlock('fresh-instance'"],
  ['constant zero division fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","0/0; assertionBlock('fresh-instance'"],
  ['constant CASE fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","case when true then 1 else 1/0 end; assertionBlock('fresh-instance'"],
  ['constant sqrt domain fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","sqrt(-1); assertionBlock('fresh-instance'"],
  ['constant log domain fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","ln(0); assertionBlock('fresh-instance'"],
  ['constant power fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","power(0,-1); assertionBlock('fresh-instance'"],
  ['constant cast fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","'x'::integer; assertionBlock('fresh-instance'"],
  ['constant CAST function fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","cast('x' as integer); assertionBlock('fresh-instance'"],
  ['equivalent hidden constant fault','scripts/test-g2-002-postgres-live.mjs',"assertionBlock('fresh-instance'","pg_catalog.int4div(1,0); assertionBlock('fresh-instance'"],
  ['preflight terse diagnostic omission','scripts/test-g2-002-postgres-live.mjs','\\set VERBOSITY terse','\\set VERBOSITY default'],
  ['preflight status weakening','scripts/test-g2-002-postgres-live.mjs','const psqlScriptErrorExit=3;','const psqlScriptErrorExit=1;'],
  ['preflight stream bound widening','scripts/test-g2-002-postgres-live.mjs','const assertionPreflightStreamLimit=4096;','const assertionPreflightStreamLimit=4096*1024;'],
  ['preflight UTF8 bypass','scripts/test-g2-002-postgres-live.mjs',"if(!Buffer.from(text,'utf8').equals(value))","if(false)"],
  ['preflight pass stdout weakening','scripts/test-g2-002-postgres-live.mjs','passed.stdoutText!==`${semanticsPassMarker}\\n`','false'],
  ['preflight pass stderr weakening','scripts/test-g2-002-postgres-live.mjs','passed.stderr.length!==0','false'],
  ['preflight fail stdout weakening','scripts/test-g2-002-postgres-live.mjs','failed.stdout.length!==0','false'],
  ['preflight fail diagnostic weakening','scripts/test-g2-002-postgres-live.mjs','failed.stderrText!==semanticsFailDiagnostic','!failed.stderrText.includes(semanticsFailDiagnostic)'],
  ['preflight failure marker weakening','scripts/test-g2-002-postgres-live.mjs','failObservations.semantics_unexpected_pass_marker_count!==0','false'],
  ['preflight database marker weakening','scripts/test-g2-002-postgres-live.mjs','failObservations.database_marker_count!==0','false'],
  ['preflight assertion identity weakening','scripts/test-g2-002-postgres-live.mjs',"canonical(failObservations.assertion_error_identities)!==canonical(['semantics-fail'])",'false'],
  ['preflight marker evidence hardcode','scripts/test-g2-002-postgres-live.mjs','marker_emitted:failObservations.semantics_unexpected_pass_marker_count>0','marker_emitted:false'],
  ['documentation activation claim','docs/contracts/G2-002-RUNTIME-CARRIER.md','has not run SQL','has run SQL'],
  ['test mutation', 'ci/regressions/g2-002-runtime-carrier-tests.mjs','mutation cases','mutation coverage removed']
].map(([name,file,from,to])=>({name,file,from,to}));

serial('mutation cases reject all governed weakening',async()=>{for(const spec of cases)await mutate(spec);});

serial('accepted-base drift, extra path, missing path and mode drift reject',async()=>{
  const read=name=>({bytes:fs.readFileSync(name),mode:fs.statSync(name).mode&0o777});
  const readme=path.join(sourceRoot,'README.md'),carrierPath=path.join(sourceRoot,CARRIER_PATHS[0]);
  for(const [name,overlay] of [
    ['base drift',new Map([[readme,{...read(readme),bytes:Buffer.concat([fs.readFileSync(readme),Buffer.from('drift')])}]])],
    ['extra path',new Map([[path.join(sourceRoot,'unexpected.txt'),{bytes:Buffer.from('x'),mode:0o644}]])],
    ['missing path',new Map([[carrierPath,null]])],
    ['mode drift',new Map([[carrierPath,{...read(carrierPath),mode:0o755}]])]
  ]){withOverlay(overlay,()=>assert.throws(()=>validateCarrierSource(sourceRoot),name));assert.doesNotThrow(()=>validateCarrierSource(sourceRoot),`${name} overlay restoration`);}
});

function authorityReadback(){const manifest={author_id:287048686,author_login:'farazmunirgohar-vxa',body_utf8_bytes:1234,
  body_utf8_sha256:'6'.repeat(64),comment_id:7,conversation_kind:'issue',conversation_number:128,created_at:'2026-09-28T00:00:00Z',
  html_url:`https://github.com/${REPOSITORY}/issues/128#issuecomment-7`,node_id:'IC_test',repository_full_name:REPOSITORY,
  repository_id:1353041974,updated_at:'2026-09-28T00:00:00Z'};
  return {schema:'GITHUB_COMMENT_READBACK/v2',comment_manifest:manifest,comment_manifest_sha256:sha(canonical(manifest))};}
function marker({base,additions}){return {schema:'G2_002_DISPOSABLE_ACTIVATION/v1',repository:REPOSITORY,workflow:WORKFLOW_PATH,ref:REF,
  carrier:{parent_commit:'1'.repeat(40),tree:'2'.repeat(40),manifest_sha256:'3'.repeat(64),files:447,base_tree:base.tree,base_manifest_sha256:base.manifest_sha256,base_files:base.files,additions},
  authority:{issue:128,comment_readback:authorityReadback()},nonce:'5'.repeat(64),limits:{runs:1,attempt:1},image:{reference:IMAGE},actions:{checkout:CHECKOUT_SHA,setup_node:SETUP_NODE_SHA},
  node:{version:'v24.19.0',bytes:125989464,sha256:NODE_SHA256,path_suffix:'/node/24.19.0/x64/bin/node'},expires_at:new Date(Date.now()+3600000).toISOString()};}

serial('honest proof9 carrier base marker is accepted and stale proof7 base is rejected',()=>{
  const carrier=validateCarrierSource(sourceRoot);
  assert.equal(RUNNER_BASE_TREE,CARRIER_BASE_TREE);
  assert.equal(RUNNER_BASE_MANIFEST,CARRIER_BASE_MANIFEST);
  assert.equal(carrier.base.tree,RUNNER_BASE_TREE);
  assert.equal(carrier.base.manifest_sha256,RUNNER_BASE_MANIFEST);
  assert.equal(carrier.base.files,440);
  const honest=marker(carrier);
  assert.equal(validateActivation(honest),true);
  for(const field of ['base_tree','base_manifest_sha256']){
    const stale=structuredClone(honest);
    stale.carrier[field]=field==='base_tree'?'07b8dc6efbc0a8557748ab712e0ab3857beb7bfd':'686de9eb67ef5094688c6c74fd8e9a82bebfe4c74a63c48888b2589c08369043';
    assert.throws(()=>validateActivation(stale),/G2_002_CARRIER_BINDING/);
  }
});

serial('activation schema rejects self identities, widened limits and substituted runtime',()=>{
  const carrier=validateCarrierSource(sourceRoot),good=marker(carrier);assert.equal(validateActivation(good),true);
  for(const change of [
    v=>v.limits.runs=2,v=>v.limits.attempt=2,v=>v.marker_sha256='0'.repeat(64),v=>v.node.bytes=1,v=>v.image.reference='postgres:latest',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof-20260927',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof2-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof3-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof4-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof5-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof6-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof7-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-*',
    v=>v.actions.checkout='v4',v=>v.expires_at=new Date(Date.now()-1).toISOString(),v=>v.carrier.additions[0].mode='755'
  ]){const value=structuredClone(good);change(value);assert.throws(()=>validateActivation(value));}
});

serial('authority readback is locally self-authenticating and tamper evident',()=>{
  const record=authorityReadback();assert.deepEqual(validateAuthorityReadback(record),record.comment_manifest);
  for(const change of [
    v=>v.comment_manifest.body_utf8_sha256='0'.repeat(64),v=>v.comment_manifest.body_utf8_bytes=0,
    v=>v.comment_manifest.author_login='other',v=>v.comment_manifest.updated_at='2026-09-28T00:00:01Z',
    v=>v.comment_manifest.html_url+='x',v=>v.comment_manifest.comment_id=8,v=>v.comment_manifest.node_id='bad',
    v=>v.comment_manifest_sha256='0'.repeat(64)
  ]){const bad=structuredClone(record);change(bad);assert.throws(()=>validateAuthorityReadback(bad));}
});

serial('planner-safe assertion source rejects constant-foldable failure expressions',()=>{
  const runner=fs.readFileSync(path.join(sourceRoot,'scripts/test-g2-002-postgres-live.mjs'),'utf8');
  assert.doesNotThrow(()=>validatePlannerSafeAssertions(runner));
  for(const fault of ['1/0','0/0','case when true then 1 else 1/0 end','sqrt(-1)','ln(0)','power(0,-1)',"'x'::integer","cast('x' as integer)"]){
    assert.throws(()=>validatePlannerSafeAssertions(`${runner}\n${fault};\n`),/G2_002_CONSTANT_FOLDABLE_ASSERTION/,fault);
  }
  assert.throws(()=>validatePlannerSafeAssertions(runner.replace("assertionBlock('fresh-instance'","pg_catalog.int4div(1,0); assertionBlock('fresh-instance'")),
    /G2_002_ASSERTION_CARRIER_IDENTITY|G2_002_CONSTANT_FOLDABLE_ASSERTION/);
  for(const identity of ['semantics-pass','semantics-fail','fresh-instance','post-proof-server-version','post-proof-exact-roles',
    'post-proof-forced-rls','post-proof-policy-count','cleanup']){
    assert(runner.includes(`assertionBlock('${identity}'`),identity);
  }
});

serial('PostgreSQL assertion semantics preflight preserves exact interactive stdin',()=>{
  const container='b'.repeat(64),calls=[];
  const expectedPass='G2_002_ASSERTION_SEMANTICS/v1|probe=pass|result=pass';
  const expectedFailDiagnostic='psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:semantics-fail\n';
  const validPass={status:0,signal:null,stdout:Buffer.from(`${expectedPass}\n`),stderr:Buffer.alloc(0)};
  const validFail={status:3,signal:null,stdout:Buffer.alloc(0),stderr:Buffer.from(expectedFailDiagnostic)};
  const cloneResult=value=>({...value,stdout:Buffer.from(value.stdout),stderr:Buffer.from(value.stderr)});
  const fake=(_container,args,options)=>{
    assert.equal(_container,container);assert.equal(options.interactive,true);assert.equal(args.at(-1),'-');
    assert(Buffer.isBuffer(options.input));calls.push(Buffer.from(options.input));
    const source=options.input.toString('utf8');
    if(source.includes("assertionBlock"))throw Error('unrendered assertion source');
    assert(source.includes('\\set VERBOSITY terse'));
    if(source.includes('G2_002_ASSERTION_FAILED:semantics-pass'))return cloneResult(validPass);
    if(source.includes('G2_002_ASSERTION_FAILED:semantics-fail'))return cloneResult(validFail);
    throw Error('unexpected probe');
  };
  const evidence=executeAssertionSemanticsPreflight(container,fake);
  assert.equal(calls.length,2);assert.equal(evidence.schema,'G2_002_ASSERTION_SEMANTICS_PREFLIGHT/v1');
  assert.equal(evidence.pass.exit,0);assert.equal(evidence.fail.exit,3);assert.equal(evidence.fail.expected_exit,3);
  assert.equal(evidence.pass.marker_emitted,true);assert.equal(evidence.fail.marker_emitted,false);assert.equal(evidence.fail.database_marker_emitted,false);
  assert.equal(evidence.pass.child_stdin_sha256,sha(calls[0]));assert.equal(evidence.fail.child_stdin_sha256,sha(calls[1]));
  for(const side of ['pass','fail'])for(const channel of ['child_stdin','stdout','stderr']){
    const value=side==='pass'?evidence.pass:evidence.fail;
    assert.equal(value[`${channel}_bytes`],Buffer.from(value[`${channel}_base64`],'base64').length);
    assert.equal(value[`${channel}_sha256`],sha(Buffer.from(value[`${channel}_base64`],'base64')));
  }
  assert.deepEqual(evidence.pass.observations,{semantics_pass_marker_count:1,semantics_unexpected_pass_marker_count:0,database_marker_count:0,assertion_error_identities:[]});
  assert.deepEqual(evidence.fail.observations,{semantics_pass_marker_count:0,semantics_unexpected_pass_marker_count:0,database_marker_count:0,assertion_error_identities:['semantics-fail']});

  const run=(pass,fail)=>executeAssertionSemanticsPreflight(container,(_container,_args,options)=>
    options.input.toString('utf8').includes('semantics-pass')?pass:fail);
  const passFaults=[
    {...validPass,stdout:Buffer.alloc(0)},
    {...validPass,stdout:Buffer.from(expectedPass)},
    {...validPass,stdout:Buffer.from(`${expectedPass}\n${expectedPass}\n`)},
    {...validPass,stdout:Buffer.from(`prefix${expectedPass}\n`)},
    {...validPass,stderr:Buffer.from('ERROR: unexpected\n')},
    {...validPass,status:1},
    {...validPass,signal:'SIGTERM'},
    {...validPass,error:Error('spawn')},
    {...validPass,stdout:'not-a-buffer'},
    {...validPass,stdout:Buffer.from([0xff])},
    {...validPass,stdout:Buffer.alloc(4097,0x61)}
  ];
  for(const fault of passFaults)assert.throws(()=>run(fault,validFail),/G2_002_ASSERTION_PREFLIGHT_/);
  const inheritedPass=Object.create(validPass);
  assert.throws(()=>run(inheritedPass,validFail),/G2_002_ASSERTION_PREFLIGHT_PASS_RESULT/);
  const accessorPass={status:0,signal:null,stderr:Buffer.alloc(0)};
  Object.defineProperty(accessorPass,'stdout',{enumerable:true,get(){throw Error('getter invoked');}});
  assert.throws(()=>run(accessorPass,validFail),error=>error.message==='G2_002_ASSERTION_PREFLIGHT_PASS_RESULT_STDOUT');

  const failFaults=[
    {...validFail,status:0},
    {...validFail,status:1},
    {...validFail,signal:'SIGKILL'},
    {...validFail,error:Error('spawn')},
    {...validFail,stdout:Buffer.from(`${expectedPass}\n`)},
    {...validFail,stdout:Buffer.from('arbitrary output\n')},
    {...validFail,stdout:Buffer.from('G2_002_ASSERTION_SEMANTICS/v1|probe=fail|result=unexpected-pass\n')},
    {...validFail,stdout:Buffer.from('G2_002_DB_MARKER/v1|group=fresh-instance\n')},
    {...validFail,stderr:Buffer.from(`${expectedFailDiagnostic}${expectedFailDiagnostic}`)},
    {...validFail,stderr:Buffer.from('psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:semantics-fail-spoof\n')},
    {...validFail,stderr:Buffer.from('psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:x-semantics-fail\n')},
    {...validFail,stderr:Buffer.from(`NOTICE: extra\n${expectedFailDiagnostic}`)},
    {...validFail,stderr:Buffer.from(`${expectedFailDiagnostic}CONTEXT: extra\n`)},
    {...validFail,stderr:Buffer.from(expectedFailDiagnostic.replace('\n','\r\n'))},
    {...validFail,stderr:Buffer.from([0xff])},
    {...validFail,stderr:Buffer.alloc(4097,0x61)},
    {...validFail,stderr:'not-a-buffer'}
  ];
  for(const fault of failFaults)assert.throws(()=>run(validPass,fault),/G2_002_ASSERTION_PREFLIGHT_/);
  const inheritedFail=Object.create(validFail);
  assert.throws(()=>run(validPass,inheritedFail),/G2_002_ASSERTION_PREFLIGHT_FAIL_RESULT/);
  const accessorFail={status:3,signal:null,stdout:Buffer.alloc(0)};
  Object.defineProperty(accessorFail,'stderr',{enumerable:true,get(){throw Error('getter invoked');}});
  assert.throws(()=>run(validPass,accessorFail),error=>error.message==='G2_002_ASSERTION_PREFLIGHT_FAIL_RESULT_STDERR');
});

serial('SQL process result snapshot rejects inherited accessors missing fields mutation and spoofing; bounded supported process signals reject pseudo-signals without invoking accessors',()=>{
  const marker='G2_002_DB_MARKER/v1|group=fresh-instance|db=postgres|user=postgres|server=170011';
  const good=()=>({status:0,signal:null,stdout:Buffer.from(`${marker}\n`),stderr:Buffer.alloc(0)});
  const source=Buffer.from('select 1;\n'),container='b'.repeat(64);
  const snapSource=good(),snapshot=snapshotProcessResult(snapSource,'TEST',256*1024);
  snapSource.stdout.fill(0x78);
  assert.equal(snapshot.stdout.toString('utf8'),`${marker}\n`,'snapshot must own copied stream bytes');
  assert(Object.isFrozen(snapshot));
  assert.throws(()=>snapshotProcessResult(Object.create(good()),'TEST',256*1024),/G2_002_TEST_RESULT/);
  for(const field of ['status','signal','stdout','stderr']){
    const missing=good();delete missing[field];
    assert.throws(()=>snapshotProcessResult(missing,'TEST',256*1024),new RegExp(`G2_002_TEST_RESULT_${field.toUpperCase()}`));
  }
  for(const bad of [
    {...good(),status:'0'},{...good(),status:256},{...good(),signal:0},{...good(),signal:'term'},
    {...good(),signal:''},{...good(),signal:'SIG'},{...good(),signal:'sigterm'},
    {...good(),signal:'SIGTHISISNOTAREALSIGNAL'},{...good(),signal:'SIG1'},
    {...good(),signal:`SIG${'A'.repeat(100000)}`},
    {...good(),stdout:'marker'},{...good(),stderr:new Uint8Array()},
    {...good(),stdout:Buffer.alloc(256*1024+1)},{...good(),stderr:Buffer.alloc(256*1024+1)},
    {...good(),error:'spoof'}
  ])assert.throws(()=>snapshotProcessResult(bad,'TEST',256*1024),/G2_002_TEST_RESULT/);
  for(const signal of ['SIGTERM','SIGKILL','SIGCHLD']){
    const signalled=snapshotProcessResult({...good(),status:null,signal},'TEST',256*1024);
    assert.equal(signalled.status,null);assert.equal(signalled.signal,signal);
    assert.throws(()=>executeSqlGroup(container,'fresh-instance',source,()=>({...good(),status:null,signal})),/G2_002_SQL_PROCESS/);
  }
  for(const field of ['status','signal','stdout','stderr','error']){
    let reads=0;const accessor=good();delete accessor[field];
    Object.defineProperty(accessor,field,{enumerable:true,get(){reads+=1;return field==='stdout'?Buffer.from(`${marker}\n`):field==='stderr'?Buffer.alloc(0):field==='status'?0:null;}});
    assert.throws(()=>snapshotProcessResult(accessor,'TEST',256*1024),/G2_002_TEST_RESULT/);
    assert.equal(reads,0,`${field} accessor was invoked`);
  }
  let changingReads=0;const changing={status:0,signal:null,stderr:Buffer.alloc(0)};
  Object.defineProperty(changing,'stdout',{enumerable:true,get(){changingReads+=1;return changingReads===1?Buffer.from(`${marker}\n`):Buffer.alloc(0);}});
  assert.throws(()=>executeSqlGroup(container,'fresh-instance',source,()=>changing),/G2_002_SQL_fresh-instance_RESULT_STDOUT/);
  assert.equal(changingReads,0,'changing stdout getter must never be invoked');
  for(const returned of [
    {...good(),status:3},
    {...good(),stderr:Buffer.from('ERROR: spoofed failure\n')},
    {status:0,signal:null,stdout:Buffer.alloc(0),stderr:Buffer.alloc(0)}
  ])assert.throws(()=>executeSqlGroup(container,'fresh-instance',source,()=>returned));
  let resultGetterReads=0;const thrown=Error('failure');
  Object.defineProperty(thrown,'result',{get(){resultGetterReads+=1;return good();}});
  assert.throws(()=>executeSqlGroup(container,'fresh-instance',source,()=>{throw thrown;}),/ERROR_RESULT_DESCRIPTOR/);
  assert.equal(resultGetterReads,0,'thrown result getter must never be invoked');
  let failedGroupGetterReads=0;const spoof=Error('spoof');
  Object.defineProperty(spoof,'g2_002_failed_group',{get(){failedGroupGetterReads+=1;return {label:'cleanup'};}});
  const stale={outcome:'FAILED_SQL_GROUP',failed_group:Object.freeze({label:'proof'}),cleanup:'FAILED'};
  settleRuntimeFailure(stale,spoof,'FAILED_CLEANUP');
  assert.equal(failedGroupGetterReads,0,'spoofed failure-record getter must never be invoked');
  assert.equal(stale.outcome,'FAILED_SQL_GROUP_AND_CLEANUP');
  assert.notEqual(stale.outcome,'PASS');
});

serial('all six governed assertion identities fail closed with bounded evidence',()=>{
  const container='b'.repeat(64),source=Buffer.from('select 1;\n');
  for(const [label,identity] of [
    ['fresh-instance','fresh-instance'],
    ['post-proof-catalog-role-rls-readback','post-proof-server-version'],
    ['post-proof-catalog-role-rls-readback','post-proof-exact-roles'],
    ['post-proof-catalog-role-rls-readback','post-proof-forced-rls'],
    ['post-proof-catalog-role-rls-readback','post-proof-policy-count'],
    ['cleanup','cleanup']
  ]){
    const executor=()=>{const error=Error('psql failed');error.result={status:3,signal:null,stdout:Buffer.alloc(0),
      stderr:Buffer.from(`ERROR:  G2_002_ASSERTION_FAILED:${identity}\n`)};throw error;};
    assert.throws(()=>executeSqlGroup(container,label,source,executor),new RegExp(`G2_002_SQL_ASSERTION:${label}:${identity}`));
  }
  const ambiguous=()=>{const error=Error('psql failed');error.result={status:3,signal:null,stdout:Buffer.alloc(0),
    stderr:Buffer.from('ERROR:  G2_002_ASSERTION_FAILED:fresh-instance\nG2_002_ASSERTION_FAILED:fresh-instance\n')};throw error;};
  assert.throws(()=>executeSqlGroup(container,'fresh-instance',source,ambiguous),error=>error.message==='psql failed');
});

serial('interactive SQL transport proves exact child stdin and ordered database markers; byte-exact SQL marker rejects whitespace CRLF duplicate prefix suffix alternate newline and extra output',()=>{
  const container='b'.repeat(64);
  const source=Buffer.from("select current_database();\n");
  const marker=label=>`G2_002_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011`;
  for(const label of SQL_GROUP_LABELS){
    const exactInput=sqlStdinFor(label,source);
    assert(exactInput.subarray(0,source.length).equals(source),`${label}: source prefix changed`);
    let calls=0;
    const strictFake=(actualContainer,args,options)=>{
      calls+=1;
      assert.equal(actualContainer,container);
      assert.equal(options.interactive,true,`${label}: docker exec stdin was not attached`);
      assert.equal(args.at(-1),'-');
      assert(args.includes('--file'));
      assert(Buffer.isBuffer(options.input));
      assert(options.input.equals(exactInput),`${label}: child stdin bytes changed`);
      return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};
    };
    const evidence=executeSqlGroup(container,label,source,strictFake);
    assert.equal(calls,1);
    assert.equal(evidence.source_input_sha256,sha(source));
    assert.equal(evidence.child_stdin_sha256,sha(exactInput));
    assert.equal(evidence.database_marker,marker(label));

    const noInteractive=(_container,_args,options)=>{
      if(options.interactive!==true)throw Error('FAKE_DOCKER_INTERACTIVE_REQUIRED');
      return {status:0,signal:null,stdout:Buffer.alloc(0),stderr:Buffer.alloc(0)};
    };
    assert.throws(()=>noInteractive(container,[],{interactive:false,input:exactInput}),/INTERACTIVE_REQUIRED/);
    const exactBytes=(_container,_args,options)=>{
      if(!Buffer.isBuffer(options.input)||!options.input.equals(exactInput))throw Error('FAKE_DOCKER_STDIN_MISMATCH');
      return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};
    };
    assert.throws(()=>exactBytes(container,[],{interactive:true,input:Buffer.alloc(0)}),/STDIN_MISMATCH/);
    assert.throws(()=>exactBytes(container,[],{interactive:true,input:exactInput.subarray(0,-1)}),/STDIN_MISMATCH/);
    const altered=Buffer.from(exactInput);altered[0]^=1;
    assert.throws(()=>exactBytes(container,[],{interactive:true,input:altered}),/STDIN_MISMATCH/);

    // Published proof4 behavior: docker exec omitted -i, psql read EOF, and exited 0 with no output.
    const proof4Noop=()=>({status:0,signal:null,stdout:Buffer.alloc(0),stderr:Buffer.alloc(0)});
    assert.throws(()=>executeSqlGroup(container,label,source,proof4Noop),new RegExp(`G2_002_SQL_OUTPUT_BOUNDS:${label}`));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from('')));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from('G2_002_DB_MARKER/v1|group=spoofed|db=postgres|user=postgres|server=170011\n')));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(` ${marker(label)}\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)} \n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`\t${marker(label)}\t\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}\r\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`prefix${marker(label)}\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}suffix\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`before\n${marker(label)}\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}\ntrailing-spoof\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}\n${marker(label)}\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}\n\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}`)));
  }
});

serial('proof7 output repair suppresses only expected cleanup NOTICE and rejects proof rows or cleanup diagnostics',()=>{
  const marker=label=>`G2_002_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011`;
  const sources={bootstrap:Buffer.from('select 1;\n'),migration:Buffer.from('select 2;\n'),
    proof:fs.readFileSync(path.join(sourceRoot,'supabase/tests/g2_002_tenant_isolation.sql'))};
  const clean=()=>({schema:'test',outcome:'FAILED_BEFORE_SQL',sql_started:false,groups:[],cleanup:'NOT_ATTEMPTED'});
  let cleanupInput=null,proofInput=null;
  const exact=(_container,_args,options)=>{
    const label=options.input.toString('utf8').match(/group=([^|']+)/)?.[1];
    if(label==='cleanup')cleanupInput=options.input.toString('utf8');
    if(label==='proof')proofInput=options.input.toString('utf8');
    return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};
  };
  const evidence=executeSqlPlan(clean(),'b'.repeat(64),sources,exact);
  assert.equal(evidence.outcome,'PASS');
  assert(proofInput.includes('do $human_acl_claim$ begin perform set_config('));
  assert.equal((proofInput.match(/(?:^|\n)select\s+set_config\s*\(/gi)??[]).length,0);
  assert(cleanupInput.startsWith('\\set ON_ERROR_STOP on\nset client_min_messages = warning;\ndrop schema if exists veroxa_tenant cascade;\n'));
  assert(!cleanupInput.includes('client_min_messages = error'));
  for(const stderr of ['NOTICE:  drop cascades to 9 other objects\n','WARNING:  cleanup anomaly\n','ERROR:  cleanup failure\n']){
    const noisy=(_container,_args,options)=>{
      const label=options.input.toString('utf8').match(/group=([^|']+)/)?.[1];
      return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.from(label==='cleanup'?stderr:'')};
    };
    const failed=executeSqlPlan(clean(),'b'.repeat(64),sources,noisy);
    assert.equal(failed.outcome,'FAILED_CLEANUP');
    assert.equal(failed.cleanup,'FAILED');
    assert.equal(failed.failed_group.stderr_bytes,Buffer.byteLength(stderr));
  }
  const fiveRows=(_container,_args,options)=>{
    const label=options.input.toString('utf8').match(/group=([^|']+)/)?.[1];
    const stdout=label==='proof'?`${'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\n'.repeat(3)}${'cccccccc-cccc-4ccc-8ccc-cccccccccccc\n'.repeat(2)}${marker(label)}\n`:`${marker(label)}\n`;
    return {status:0,signal:null,stdout:Buffer.from(stdout),stderr:Buffer.alloc(0)};
  };
  const noisyProof=executeSqlPlan(clean(),'b'.repeat(64),sources,fiveRows);
  assert.equal(noisyProof.outcome,'FAILED_SQL_GROUP');
  assert.equal(noisyProof.failed_group.label,'proof');
  assert.equal(noisyProof.cleanup,'COMPLETE');
});

serial('SQL failure evidence is bounded, exact, terminal and cleanup truthful; stale success-path state rejects before SQL and terminal PASS is failure-field free',()=>{
  const container='b'.repeat(64),sources={bootstrap:Buffer.from('select 2;\n'),migration:Buffer.from('select 3;\n'),proof:Buffer.from('select 4;\n')};
  const marker=label=>`G2_002_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011`;
  const baseEvidence=()=>({schema:'test',outcome:'FAILED_BEFORE_SQL',sql_started:false,groups:[],cleanup:'NOT_ATTEMPTED'});
  const failureResult={status:3,signal:null,stdout:Buffer.alloc(0),stderr:Buffer.from('ERROR:  invalid input syntax for type uuid\n')};
  const failProof=(_container,_args,options)=>{
    const input=options.input.toString('utf8'),label=input.match(/group=([^|']+)/)?.[1];
    if(label==='proof'){const error=Error('G2_002_COMMAND:psql:3:none');error.result=failureResult;throw error;}
    return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};
  };
  const evidence=executeSqlPlan(baseEvidence(),container,sources,failProof);
  assert.equal(evidence.outcome,'FAILED_SQL_GROUP');assert.equal(evidence.sql_started,true);assert.equal(evidence.cleanup,'COMPLETE');
  assert.equal(evidence.groups.length,4);assert.equal(evidence.groups.at(-1).label,'cleanup');assert.equal(evidence.failed_group.label,'proof');
  assert.deepEqual(Object.keys(evidence.failed_group).sort(),['child_stdin_bytes','child_stdin_sha256','database_marker_count','database_marker_emitted','error','exit','expected_database_marker','label','schema','signal','source_input_bytes','source_input_sha256','stderr_bytes','stderr_sha256','stdout_bytes','stdout_sha256'].sort());
  assert.equal(evidence.failed_group.source_input_bytes,sources.proof.length);assert.equal(evidence.failed_group.source_input_sha256,sha(sources.proof));
  assert.equal(evidence.failed_group.exit,3);assert.equal(evidence.failed_group.signal,null);
  assert.equal(evidence.failed_group.stdout_bytes,0);assert.equal(evidence.failed_group.stdout_sha256,sha(Buffer.alloc(0)));
  assert.equal(evidence.failed_group.stderr_bytes,failureResult.stderr.length);assert.equal(evidence.failed_group.stderr_sha256,sha(failureResult.stderr));
  assert.equal(evidence.failed_group.expected_database_marker,marker('proof'));assert.equal(evidence.failed_group.database_marker_count,0);assert.equal(evidence.failed_group.database_marker_emitted,false);
  assert.notEqual(evidence.outcome,'SQL_RUNNING');

  const failCleanup=(_container,_args,options)=>{
    const input=options.input.toString('utf8'),label=input.match(/group=([^|']+)/)?.[1];
    if(label==='cleanup'){const error=Error('cleanup failed');error.result={...failureResult,stderr:Buffer.from('ERROR: cleanup failed\n')};throw error;}
    return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};
  };
  const cleanupFailure=executeSqlPlan(baseEvidence(),container,sources,failCleanup);
  assert.equal(cleanupFailure.outcome,'FAILED_CLEANUP');assert.equal(cleanupFailure.cleanup,'FAILED');assert.equal(cleanupFailure.failed_group.label,'cleanup');
  assert.equal(cleanupFailure.failed_group.database_marker_emitted,false);assert.notEqual(cleanupFailure.outcome,'SQL_RUNNING');

  const preSql=settleRuntimeFailure(baseEvidence(),Error('pre-SQL fence'),'FAILED_BEFORE_SQL');
  assert.equal(preSql.outcome,'FAILED_BEFORE_SQL');assert.equal(preSql.cleanup,'NOT_ATTEMPTED');assert.equal('failed_group' in preSql,false);

  const passExecutor=(_container,_args,options)=>{
    const label=options.input.toString('utf8').match(/group=([^|']+)/)?.[1];
    return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};
  };
  const passed=executeSqlPlan(baseEvidence(),container,sources,passExecutor);
  assert.equal(passed.outcome,'PASS');assert.equal(passed.cleanup,'COMPLETE');assert.equal(passed.sql_started,true);
  assert.deepEqual(passed.groups.map(group=>group.label),SQL_GROUP_LABELS);
  for(const field of ['failed_group','cleanup_failed_group','error','cleanup_error'])assert.equal(Object.hasOwn(passed,field),false,field);

  const staleCases=[
    value=>{value.outcome='FAILED_SQL_GROUP';},value=>{value.outcome='PASS_BEFORE_CLEANUP';},
    value=>{value.cleanup='FAILED';},value=>{value.cleanup='COMPLETE';},
    value=>{value.groups.push(Object.freeze({label:'proof'}));},
    ...['failed_group','cleanup_failed_group','error','cleanup_error'].map(field=>value=>{value[field]=field==='error'?Error('stale'):Object.freeze({label:'proof'});})
  ];
  for(const mutate of staleCases){
    const value=baseEvidence();mutate(value);let calls=0;
    assert.throws(()=>executeSqlPlan(value,container,sources,(...args)=>{calls+=1;return passExecutor(...args);}),/G2_002_SQL_PLAN_ENTRY/);
    assert.equal(calls,0,'stale plan state must reject before execution');
  }
  for(const field of ['outcome','sql_started','groups','cleanup','failed_group','cleanup_failed_group','error','cleanup_error']){
    const value=baseEvidence();let reads=0;
    if(['outcome','sql_started','groups','cleanup'].includes(field))delete value[field];
    Object.defineProperty(value,field,{enumerable:true,get(){reads+=1;return field==='groups'?[]:field==='sql_started'?false:field==='cleanup'?'NOT_ATTEMPTED':'FAILED_BEFORE_SQL';}});
    assert.throws(()=>executeSqlPlan(value,container,sources,passExecutor),/G2_002_SQL_PLAN_ENTRY/);
    assert.equal(reads,0,`${field} stale/accessor field was invoked`);
  }
  const inherited=Object.create(baseEvidence());
  assert.throws(()=>executeSqlPlan(inherited,container,sources,passExecutor),/G2_002_SQL_PLAN_ENTRY/);
});

serial('live API phase is required between SQL proof and cleanup and fails closed',()=>{
  const container='b'.repeat(64),sources={bootstrap:Buffer.from('select 2;'),migration:Buffer.from('select 3;'),proof:Buffer.from('select 4;')};
  const labels=[];
  const executor=(_container,_args,options)=>{const label=options.input.toString().match(/group=([^|']+)/)?.[1];labels.push(label);
    return {status:0,signal:null,stdout:Buffer.from(`G2_002_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011\n`),stderr:Buffer.alloc(0)};};
  const value=()=>({schema:'test',outcome:'FAILED_BEFORE_SQL',sql_started:false,groups:[],cleanup:'NOT_ATTEMPTED',api_required:true,api:'NOT_RUN'});
  const result={schema:'G2_002_API_LIVE_PROOF/v1',outcome:'PASS',positive:16,denied:30,cross_tenant_reads:10,cross_tenant_writes:20,
    resolver_calls:92,read_calls:12,write_calls:4,state_before_sha256:'a'.repeat(64),state_after_sha256:'a'.repeat(64)};
  const bytes=Buffer.from(`${JSON.stringify(result)}\n`);
  assert.deepEqual(validateApiProofOutput(bytes),result);
  for(const changed of [v=>v.denied=29,v=>v.cross_tenant_writes=19,v=>v.read_calls=13,v=>v.write_calls=5,
    v=>v.resolver_calls=32,v=>v.resolver_calls=93,v=>v.resolver_calls='92',v=>v.resolver_calls=92.5,
    v=>v.resolver_calls=Number.MAX_SAFE_INTEGER+1,v=>v.state_after_sha256='b'.repeat(64),v=>v.outcome='FAILED']){
    const invalid={...result};changed(invalid);assert.throws(()=>validateApiProofOutput(Buffer.from(`${JSON.stringify(invalid)}\n`)));
  }
  for(const malformed of [Buffer.from(`${JSON.stringify(result)}\nextra\n`),Buffer.from(` ${JSON.stringify(result)}\n`),Buffer.from('')])
    assert.throws(()=>validateApiProofOutput(malformed));
  const passed=executeSqlPlan(value(),container,sources,executor,()=>{
    assert.deepEqual(labels,SQL_GROUP_LABELS.slice(0,-1));return {status:'PASS',proof:validateApiProofOutput(bytes)};});
  assert.equal(passed.outcome,'PASS');assert.equal(passed.cleanup,'COMPLETE');assert.deepEqual(labels,SQL_GROUP_LABELS);
  labels.length=0;
  const failed=executeSqlPlan(value(),container,sources,executor,()=>{throw Error('API_FAILURE');});
  assert.equal(failed.outcome,'FAILED_AFTER_SQL');assert.equal(failed.cleanup,'COMPLETE');assert.deepEqual(labels,SQL_GROUP_LABELS);
  labels.length=0;
  const skipped=executeSqlPlan(value(),container,sources,executor,()=>({status:'SKIPPED'}));
  assert.notEqual(skipped.outcome,'PASS');assert.equal(skipped.cleanup,'COMPLETE');assert.deepEqual(labels,SQL_GROUP_LABELS);
});

serial('tokenless offline pre-SQL harness preserves local marker commit ref and run fences',()=>{
  const head='a'.repeat(40),container='b'.repeat(64);
  const env={CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:REF,
    GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:head,GITHUB_RUN_ID:'42',
    GITHUB_WORKFLOW_REF:`${REPOSITORY}/${WORKFLOW_PATH}@${REF}`,GITHUB_WORKFLOW_SHA:head,G2_002_SERVICE_CONTAINER_ID:container,
    GITHUB_API_URL:'https://attacker.invalid',GITHUB_GRAPHQL_URL:'https://attacker.invalid/graphql'};
  const context=validateNativeRunContext(env);assert.equal(context.sentinel,PRE_SQL_SENTINEL);assert.equal(context.run_id,42);
  const activation=marker(validateCarrierSource(sourceRoot));assert.equal(validateActivation(activation),true);
  const imageId=`sha256:${'c'.repeat(64)}`;
  const containerRecord={Id:container,Config:{Image:IMAGE},State:{Running:true,Health:{Status:'healthy'}},Image:imageId};
  const imageRecords=[{Id:imageId,RepoDigests:[`postgres@${IMAGE.split('@')[1]}`]}];
  assert.equal(validateRuntimeImageIdentity(container,containerRecord,imageRecords),true);
  const cleanupCalls=[];
  let cleanupEligible=null;
  const finish=()=>{if(cleanupEligible!==null)cleanupCalls.push(cleanupEligible);};
  try{throw Error('EARLY_FAILURE');}catch{}finally{finish();}
  assert.deepEqual(cleanupCalls,[],'early failure must not clean an unverified target');
  try{cleanupEligible=verifiedCleanupIdentity(container,containerRecord,imageRecords);throw Error('LATER_FAILURE');}
  catch{}finally{finish();}
  assert.deepEqual(cleanupCalls,[container],'later failure must clean the exact verified target');
  for(const [unverifiedContainer,badContainer,badImages] of [
    ['d'.repeat(64),containerRecord,imageRecords],
    [container,{...containerRecord,Id:'e'.repeat(64)},imageRecords],
    [container,containerRecord,[{...imageRecords[0],Id:`sha256:${'f'.repeat(64)}`}]]
  ]){
    cleanupEligible=null;
    assert.throws(()=>cleanupEligible=verifiedCleanupIdentity(unverifiedContainer,badContainer,badImages));
    finish();
  }
  assert.deepEqual(cleanupCalls,[container],'spoofed or unverified hex identities must never become cleanup eligible');
  for(const change of [
    v=>v.GITHUB_RUN_ATTEMPT='2',v=>v.GITHUB_REF='refs/heads/runtime/other',v=>v.GITHUB_SHA='x',v=>v.GITHUB_RUN_ID='0',
    v=>v.GITHUB_WORKFLOW_REF='other',v=>v.GITHUB_WORKFLOW_SHA='d'.repeat(40),v=>v.RUNNER_ENVIRONMENT='self-hosted',
    v=>v.GITHUB_TOKEN='token',v=>v.GH_TOKEN='token'
  ]){const bad={...env};change(bad);assert.throws(()=>validateNativeRunContext(bad));}
  const runner=fs.readFileSync(path.join(sourceRoot,'scripts/test-g2-002-postgres-live.mjs'),'utf8');
  for(const forbidden of ["node:https","node:http","node:net","node:tls","node:dns","https://api.github.com","fetch(",
    'process.env.GITHUB_API_URL','process.env.GITHUB_GRAPHQL_URL','process.env.GITHUB_TOKEN','process.env.GH_TOKEN'])assert.equal(runner.includes(forbidden),false,forbidden);
});

serial('carrier test lifecycle cleanup leaves zero residue',async()=>{
  assertClean();
  const p=await fs.promises.mkdtemp(path.join(realBound,'carrier-case-'));activeCases.add(p);
  const lateRecreation=new Promise((resolve,reject)=>setTimeout(()=>{
    try{fs.mkdirSync(path.join(p,'delayed','empty'),{recursive:true});resolve();}catch(error){reject(error);}
  },25));
  await cleanup(p,[lateRecreation]);
  await assertStableClean();
});

test.after(async()=>{
  for(const p of [...activeCases])await cleanup(p);
  await assertStableClean();
});

process.on('exit',()=>{try{for(const name of residue())fs.rmSync(path.join(realBound,name),{recursive:true,force:true,maxRetries:5,retryDelay:20});if(residue().length!==0)process.exitCode=1;}catch{process.exitCode=1;}});
process.stdout.write(`g2-002-carrier mutation cases=${cases.length} temp=${realBound}\n`);
