import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource,validatePlannerSafeAssertions,ACTIVATION_PATH,CARRIER_PATHS} from './g2-002-runtime-carrier-contract.mjs';
import {validateActivation,validateAuthorityReadback,validateNativeRunContext,validateRuntimeImageIdentity,verifiedCleanupIdentity,
  sqlStdinFor,validateSqlGroupOutput,executeSqlGroup,executeAssertionSemanticsPreflight,SQL_GROUP_LABELS,PRE_SQL_SENTINEL,
  REPOSITORY,REF,WORKFLOW_PATH,IMAGE,CHECKOUT_SHA,SETUP_NODE_SHA,NODE_SHA256} from '../../scripts/test-g2-002-postgres-live.mjs';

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

serial('benign six-file additive carrier validates',()=>{
  const result=validateCarrierSource(sourceRoot);assert.equal(result.base.files,440);assert.equal(result.candidate.files,446);
  assert.deepEqual(result.additions.map(item=>item.path),CARRIER_PATHS);
});

serial('publication without marker is inert by construction',()=>{
  assert.equal(fs.existsSync(path.join(sourceRoot,ACTIVATION_PATH)),false);
  const workflow=fs.readFileSync(path.join(sourceRoot,WORKFLOW_PATH),'utf8');
  assert(workflow.includes('branches:\n      - runtime/g2-002-disposable-proof6-20260928'));
  assert(workflow.includes("github.ref == 'refs/heads/runtime/g2-002-disposable-proof6-20260928'"));
  assert(workflow.includes('group: g2-002-disposable-runtime-proof6-20260928'));
  for(const forbidden of ['runtime/g2-002-disposable-proof-20260927','runtime/g2-002-disposable-proof2-20260928',
    'runtime/g2-002-disposable-proof3-20260928','runtime/g2-002-disposable-proof4-20260928',
    'runtime/g2-002-disposable-proof5-20260928'])assert.equal(workflow.includes(forbidden),false,forbidden);
  assert(workflow.includes('paths:\n      - .g2-002-runtime-activation.json'));
});

serial('later exact marker is necessary but not sufficient',async()=>{
  const markerPath=path.join(sourceRoot,ACTIVATION_PATH);
  withOverlay(new Map([[markerPath,{bytes:Buffer.from('{}'),mode:0o644}]]),()=>{assert.doesNotThrow(()=>validateCarrierSource(sourceRoot,{activation:true}));assert.throws(()=>validateActivation({}));});
  assert.doesNotThrow(()=>validateCarrierSource(sourceRoot));
});

const cases=[
  ['trigger widening',WORKFLOW_PATH,'  push:','  pull_request:\n  push:'],
  ['branch weakening',WORKFLOW_PATH,'runtime/g2-002-disposable-proof6-20260928','**'],
  ['proof1 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof6-20260928','runtime/g2-002-disposable-proof-20260927'],
  ['proof2 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof6-20260928','runtime/g2-002-disposable-proof2-20260928'],
  ['proof3 forbidden trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof6-20260928','runtime/g2-002-disposable-proof3-20260928'],
  ['proof4 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof6-20260928','runtime/g2-002-disposable-proof4-20260928'],
  ['proof5 consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof6-20260928','runtime/g2-002-disposable-proof5-20260928'],
  ['proof1 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof6-20260928","refs/heads/runtime/g2-002-disposable-proof-20260927"],
  ['proof2 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof6-20260928","refs/heads/runtime/g2-002-disposable-proof2-20260928"],
  ['proof3 forbidden job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof6-20260928","refs/heads/runtime/g2-002-disposable-proof3-20260928"],
  ['proof4 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof6-20260928","refs/heads/runtime/g2-002-disposable-proof4-20260928"],
  ['proof5 consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof6-20260928","refs/heads/runtime/g2-002-disposable-proof5-20260928"],
  ['wildcard job ref',WORKFLOW_PATH,"github.ref == 'refs/heads/runtime/g2-002-disposable-proof6-20260928'","github.ref.startsWith('refs/heads/runtime/g2-002-')"],
  ['path weakening',WORKFLOW_PATH,'.g2-002-runtime-activation.json','**'],
  ['permissions widening',WORKFLOW_PATH,'contents: read','contents: write'],
  ['issues permission reintroduced',WORKFLOW_PATH,'permissions:\n  contents: read','permissions:\n  contents: read\n  issues: read'],
  ['actions permission reintroduced',WORKFLOW_PATH,'permissions:\n  contents: read','permissions:\n  contents: read\n  actions: read'],
  ['concurrency weakening',WORKFLOW_PATH,'cancel-in-progress: false','cancel-in-progress: true'],
  ['proof1 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof6-20260928','group: g2-002-disposable-runtime-proof-20260927'],
  ['proof2 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof6-20260928','group: g2-002-disposable-runtime-proof2-20260928'],
  ['proof3 forbidden concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof6-20260928','group: g2-002-disposable-runtime-proof3-20260928'],
  ['proof4 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof6-20260928','group: g2-002-disposable-runtime-proof4-20260928'],
  ['proof5 consumed concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof6-20260928','group: g2-002-disposable-runtime-proof5-20260928'],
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
  ['runner proof1 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof6-20260928'","BRANCH = 'runtime/g2-002-disposable-proof-20260927'"],
  ['runner proof2 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof6-20260928'","BRANCH = 'runtime/g2-002-disposable-proof2-20260928'"],
  ['runner proof3 forbidden branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof6-20260928'","BRANCH = 'runtime/g2-002-disposable-proof3-20260928'"],
  ['runner proof4 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof6-20260928'","BRANCH = 'runtime/g2-002-disposable-proof4-20260928'"],
  ['runner proof5 consumed branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof6-20260928'","BRANCH = 'runtime/g2-002-disposable-proof5-20260928'"],
  ['runner wildcard branch','scripts/test-g2-002-postgres-live.mjs',"BRANCH = 'runtime/g2-002-disposable-proof6-20260928'","BRANCH = 'runtime/g2-002-disposable-*'"],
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
  ['SQL order omission','scripts/test-g2-002-postgres-live.mjs',"evidence.groups.push(executeSqlGroup(container,'migration'","// omitted migration\nevidence.groups.push(executeSqlGroup(container,'migration-omitted'"],
  ['cleanup omission','scripts/test-g2-002-postgres-live.mjs',"executeSqlGroup(cleanupEligible,'cleanup'","executeSqlGroup(cleanupEligible,'cleanup-removed'"],
  ['remove interactive stdin','scripts/test-g2-002-postgres-live.mjs','{interactive:true,input,timeout:90000','{interactive:false,input,timeout:90000'],
  ['drop child stdin','scripts/test-g2-002-postgres-live.mjs','{interactive:true,input,timeout:90000','{interactive:true,input:Buffer.alloc(0),timeout:90000'],
  ['bypass database marker','scripts/test-g2-002-postgres-live.mjs','const databaseMarker=validateSqlGroupOutput(label,result.stdout);',"const databaseMarker='spoofed';"],
  ['accept marker out of order','scripts/test-g2-002-postgres-live.mjs',"lines.at(-1)!==expected","false"],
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
function marker(additions){return {schema:'G2_002_DISPOSABLE_ACTIVATION/v1',repository:REPOSITORY,workflow:WORKFLOW_PATH,ref:REF,
  carrier:{parent_commit:'1'.repeat(40),tree:'2'.repeat(40),manifest_sha256:'3'.repeat(64),files:446,base_tree:'c4b78e55aae69109ddda744502882efa8918285f',base_manifest_sha256:'64928ebc094f5adc84ce157846b620233c504b3f754c74ebe025c54c24c40679',base_files:440,additions},
  authority:{issue:128,comment_readback:authorityReadback()},nonce:'5'.repeat(64),limits:{runs:1,attempt:1},image:{reference:IMAGE},actions:{checkout:CHECKOUT_SHA,setup_node:SETUP_NODE_SHA},
  node:{version:'v24.19.0',bytes:125989464,sha256:NODE_SHA256,path_suffix:'/node/24.19.0/x64/bin/node'},expires_at:new Date(Date.now()+3600000).toISOString()};}

serial('activation schema rejects self identities, widened limits and substituted runtime',()=>{
  const additions=validateCarrierSource(sourceRoot).additions;const good=marker(additions);assert.equal(validateActivation(good),true);
  for(const change of [
    v=>v.limits.runs=2,v=>v.limits.attempt=2,v=>v.marker_sha256='0'.repeat(64),v=>v.node.bytes=1,v=>v.image.reference='postgres:latest',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof-20260927',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof2-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof3-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof4-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof5-20260928',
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
  assert.throws(()=>run(accessorPass,validFail),error=>error.message==='G2_002_ASSERTION_PREFLIGHT_PASS_STDOUT');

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
  assert.throws(()=>run(validPass,accessorFail),error=>error.message==='G2_002_ASSERTION_PREFLIGHT_FAIL_STDERR');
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

serial('interactive SQL transport proves exact child stdin and ordered database markers',()=>{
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
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}\ntrailing-spoof\n`)));
    assert.throws(()=>validateSqlGroupOutput(label,Buffer.from(`${marker(label)}\n${marker(label)}\n`)));
  }
});

serial('tokenless offline pre-SQL harness preserves local marker commit ref and run fences',()=>{
  const head='a'.repeat(40),container='b'.repeat(64);
  const env={CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:REF,
    GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:head,GITHUB_RUN_ID:'42',
    GITHUB_WORKFLOW_REF:`${REPOSITORY}/${WORKFLOW_PATH}@${REF}`,GITHUB_WORKFLOW_SHA:head,G2_002_SERVICE_CONTAINER_ID:container,
    GITHUB_API_URL:'https://attacker.invalid',GITHUB_GRAPHQL_URL:'https://attacker.invalid/graphql'};
  const context=validateNativeRunContext(env);assert.equal(context.sentinel,PRE_SQL_SENTINEL);assert.equal(context.run_id,42);
  const activation=marker(validateCarrierSource(sourceRoot).additions);assert.equal(validateActivation(activation),true);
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
