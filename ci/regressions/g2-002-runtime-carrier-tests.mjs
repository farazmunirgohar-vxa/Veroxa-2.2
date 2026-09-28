import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource,ACTIVATION_PATH,CARRIER_PATHS} from './g2-002-runtime-carrier-contract.mjs';
import {validateActivation,validateCommentReadback,validateRunList,REPOSITORY,REF,WORKFLOW_PATH,IMAGE,CHECKOUT_SHA,SETUP_NODE_SHA,NODE_SHA256} from '../../scripts/test-g2-002-postgres-live.mjs';

const sourceRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const bound=process.env.G2_002_CARRIER_TMP_ROOT;
if(!bound||!path.isAbsolute(bound))throw Error('G2_002_TEST_TMP_REQUIRED');
fs.mkdirSync(bound,{recursive:true,mode:0o700});
const realBound=fs.realpathSync(bound);
if(realBound==='/'||realBound==='/tmp'||realBound==='/workspace')throw Error('G2_002_TEST_TMP_SCOPE');
if(realBound===sourceRoot||realBound.startsWith(`${sourceRoot}${path.sep}`))throw Error('G2_002_TEST_TMP_SOURCE_SCOPE');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'
  ?`{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`:JSON.stringify(value);
const copy=()=>{const p=fs.mkdtempSync(path.join(realBound,'carrier-case-'));fs.chmodSync(p,0o700);fs.cpSync(sourceRoot,p,{recursive:true,filter:name=>!name.includes(`${path.sep}.git${path.sep}`)});return p;};
const residue=()=>fs.readdirSync(realBound).filter(name=>name.startsWith('carrier-case-')).sort();
const cleanup=p=>{fs.rmSync(p,{recursive:true,force:true});assert.equal(fs.existsSync(p),false,`carrier case cleanup failed: ${path.basename(p)}`);};
const assertClean=()=>assert.deepEqual(residue(),[],'carrier case residue remained after test lifecycle');
const mutate=(spec)=>{const p=copy();try{const f=path.join(p,spec.file);const raw=fs.readFileSync(f,'utf8');assert(raw.includes(spec.from),`missing mutation needle ${spec.name}`);fs.writeFileSync(f,raw.replace(spec.from,spec.to));assert.throws(()=>validateCarrierSource(p),spec.name);}finally{cleanup(p);}};

test('benign six-file additive carrier validates',()=>{
  const result=validateCarrierSource(sourceRoot);assert.equal(result.base.files,440);assert.equal(result.candidate.files,446);
  assert.deepEqual(result.additions.map(item=>item.path),CARRIER_PATHS);
});

test('publication without marker is inert by construction',()=>{
  assert.equal(fs.existsSync(path.join(sourceRoot,ACTIVATION_PATH)),false);
  const workflow=fs.readFileSync(path.join(sourceRoot,WORKFLOW_PATH),'utf8');
  assert(workflow.includes('branches:\n      - runtime/g2-002-disposable-proof2-20260928'));
  assert(workflow.includes("github.ref == 'refs/heads/runtime/g2-002-disposable-proof2-20260928'"));
  assert(workflow.includes('group: g2-002-disposable-runtime-proof2-20260928'));
  assert.equal(workflow.includes('runtime/g2-002-disposable-proof-20260927'),false);
  assert(workflow.includes('paths:\n      - .g2-002-runtime-activation.json'));
});

test('later exact marker is necessary but not sufficient',()=>{
  const p=copy();try{fs.writeFileSync(path.join(p,ACTIVATION_PATH),'{}');assert.doesNotThrow(()=>validateCarrierSource(p,{activation:true}));assert.throws(()=>validateActivation({}));}
  finally{cleanup(p);}
});

const cases=[
  ['trigger widening',WORKFLOW_PATH,'  push:','  pull_request:\n  push:'],
  ['branch weakening',WORKFLOW_PATH,'runtime/g2-002-disposable-proof2-20260928','**'],
  ['consumed trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof2-20260928','runtime/g2-002-disposable-proof-20260927'],
  ['alternate trigger ref',WORKFLOW_PATH,'runtime/g2-002-disposable-proof2-20260928','runtime/g2-002-disposable-proof3-20260928'],
  ['consumed job ref',WORKFLOW_PATH,"refs/heads/runtime/g2-002-disposable-proof2-20260928","refs/heads/runtime/g2-002-disposable-proof-20260927"],
  ['wildcard job ref',WORKFLOW_PATH,"github.ref == 'refs/heads/runtime/g2-002-disposable-proof2-20260928'","github.ref.startsWith('refs/heads/runtime/g2-002-')"],
  ['path weakening',WORKFLOW_PATH,'.g2-002-runtime-activation.json','**'],
  ['permissions widening',WORKFLOW_PATH,'contents: read','contents: write'],
  ['missing issues permission',WORKFLOW_PATH,'issues: read','issues: none'],
  ['missing actions permission',WORKFLOW_PATH,'actions: read','actions: none'],
  ['concurrency weakening',WORKFLOW_PATH,'cancel-in-progress: false','cancel-in-progress: true'],
  ['wrong concurrency group',WORKFLOW_PATH,'group: g2-002-disposable-runtime-proof2-20260928','group: g2-002-disposable-runtime-proof-20260927'],
  ['attempt weakening',WORKFLOW_PATH,'github.run_attempt == 1','github.run_attempt >= 1'],
  ['unpinned checkout',WORKFLOW_PATH,'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683','actions/checkout@v4'],
  ['unpinned setup node',WORKFLOW_PATH,'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020','actions/setup-node@v4'],
  ['unpinned image',WORKFLOW_PATH,'postgres:17.11-alpine3.24@sha256:','postgres:17.11-alpine3.24 #'],
  ['node version substitution',WORKFLOW_PATH,'node-version: 24.19.0','node-version: 24'],
  ['container identity omission',WORKFLOW_PATH,'${{ job.services.postgres.id }}','container-name'],
  ['credential persistence',WORKFLOW_PATH,'persist-credentials: false','persist-credentials: true'],
  ['secret introduction',WORKFLOW_PATH,'GITHUB_TOKEN: ${{ github.token }}','GITHUB_TOKEN: ${{ secrets.TOKEN }}'],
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
  ['self digest allowance','scripts/test-g2-002-postgres-live.mjs',"'marker_sha256'","'allowed_marker_sha256'"],
  ['comment helper record bypass','scripts/test-g2-002-postgres-live.mjs','validateCommentReadback(activation.authority.comment_readback,comment);','true;'],
  ['missing GitHub call','scripts/test-g2-002-postgres-live.mjs','const runs=await httpsJson','const runs=await Promise.resolve'],
  ['run replay allowance','scripts/test-g2-002-postgres-live.mjs','payload.total_count !== 1','payload.total_count < 1'],
  ['completed run allowance','scripts/test-g2-002-postgres-live.mjs',"run.status !== 'in_progress'","run.status !== 'completed'"],
  ['parent bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PARENT')","void 0"],
  ['tree bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PARENT_TREE')","void 0"],
  ['container state bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_CONTAINER_STATE')","void 0"],
  ['socket bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_SOCKET')","void 0"],
  ['client bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_PSQL_VERSION')","void 0"],
  ['server bypass','scripts/test-g2-002-postgres-live.mjs',"throw Error('G2_002_SERVER_VERSION')","void 0"],
  ['arbitrary endpoint','scripts/test-g2-002-postgres-live.mjs','https://api.github.com','${process.env.GITHUB_API_URL}'],
  ['shell interpolation','scripts/test-g2-002-postgres-live.mjs','spawnSync(binary, args, {cwd:root','spawnSync(binary, args, {shell:true,cwd:root'],
  ['SQL order omission','scripts/test-g2-002-postgres-live.mjs',"evidence.groups.push(sql(container,'migration'","// omitted migration\nevidence.groups.push(sql(container,'migration-omitted'"],
  ['cleanup omission','scripts/test-g2-002-postgres-live.mjs',"sql(container,'cleanup'","sql(container,'cleanup-removed'"],
  ['output bound widening','scripts/test-g2-002-postgres-live.mjs','maxBuffer:256*1024','maxBuffer:256*1024*1024'],
  ['documentation activation claim','docs/contracts/G2-002-RUNTIME-CARRIER.md','has not run SQL','has run SQL'],
  ['test mutation', 'ci/regressions/g2-002-runtime-carrier-tests.mjs','mutation cases','mutation coverage removed']
].map(([name,file,from,to])=>({name,file,from,to}));

test('mutation cases reject all governed weakening',()=>{for(const spec of cases)mutate(spec);});

test('accepted-base drift, extra path, missing path and mode drift reject',()=>{
  for(const action of [
    p=>fs.appendFileSync(path.join(p,'README.md'),'drift'),
    p=>fs.writeFileSync(path.join(p,'unexpected.txt'),'x'),
    p=>fs.rmSync(path.join(p,CARRIER_PATHS[0])),
    p=>fs.chmodSync(path.join(p,CARRIER_PATHS[0]),0o755)
  ]){const p=copy();try{action(p);assert.throws(()=>validateCarrierSource(p));}finally{cleanup(p);}}
});

function marker(additions){return {schema:'G2_002_DISPOSABLE_ACTIVATION/v1',repository:REPOSITORY,workflow:WORKFLOW_PATH,ref:REF,
  carrier:{parent_commit:'1'.repeat(40),tree:'2'.repeat(40),manifest_sha256:'3'.repeat(64),files:446,base_tree:'c4b78e55aae69109ddda744502882efa8918285f',base_manifest_sha256:'64928ebc094f5adc84ce157846b620233c504b3f754c74ebe025c54c24c40679',base_files:440,additions},
  authority:{issue:128,comment_readback:{schema:'GITHUB_COMMENT_READBACK/v2',comment_manifest:{comment_id:1},comment_manifest_sha256:'4'.repeat(64)}},nonce:'5'.repeat(64),limits:{runs:1,attempt:1},image:{reference:IMAGE},actions:{checkout:CHECKOUT_SHA,setup_node:SETUP_NODE_SHA},
  node:{version:'v24.19.0',bytes:125989464,sha256:NODE_SHA256,path_suffix:'/node/24.19.0/x64/bin/node'},expires_at:new Date(Date.now()+3600000).toISOString()};}

test('activation schema rejects self identities, widened limits and substituted runtime',()=>{
  const additions=validateCarrierSource(sourceRoot).additions;const good=marker(additions);assert.equal(validateActivation(good),true);
  for(const change of [
    v=>v.limits.runs=2,v=>v.limits.attempt=2,v=>v.marker_sha256='0'.repeat(64),v=>v.node.bytes=1,v=>v.image.reference='postgres:latest',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof-20260927',
    v=>v.ref='refs/heads/runtime/g2-002-disposable-proof3-20260928',
    v=>v.ref='refs/heads/runtime/g2-002-*',
    v=>v.actions.checkout='v4',v=>v.expires_at=new Date(Date.now()-1).toISOString(),v=>v.carrier.additions[0].mode='755'
  ]){const value=structuredClone(good);change(value);assert.throws(()=>validateActivation(value));}
});

test('comment record requires exact body, author, node, time and URL',()=>{
  const comment={id:7,node_id:'IC_test',created_at:'2026-09-27T00:00:00Z',updated_at:'2026-09-27T00:00:00Z',html_url:`https://github.com/${REPOSITORY}/issues/128#issuecomment-7`,body:'authority',user:{id:9,login:'founder'}};
  const manifest={author_id:9,author_login:'founder',body_utf8_bytes:9,body_utf8_sha256:sha('authority'),comment_id:7,conversation_kind:'issue',conversation_number:128,created_at:comment.created_at,html_url:comment.html_url,node_id:'IC_test',repository_full_name:REPOSITORY,repository_id:1353041974,updated_at:comment.updated_at};
  const record={schema:'GITHUB_COMMENT_READBACK/v2',comment_manifest:manifest,comment_manifest_sha256:sha(canonical(manifest))};
  assert.doesNotThrow(()=>validateCommentReadback(record,comment));
  for(const key of ['body','created_at','updated_at','html_url','node_id']){const bad=structuredClone(comment);bad[key]+='x';assert.throws(()=>validateCommentReadback(record,bad));}
  const bad=structuredClone(comment);bad.user.login='other';assert.throws(()=>validateCommentReadback(record,bad));
});

test('run-history fence denies absent, prior, duplicate, queued, other, completed and rerun heads',()=>{
  const run={id:42,head_sha:'a'.repeat(40),event:'push',run_attempt:1,status:'in_progress',conclusion:null,path:WORKFLOW_PATH};
  assert.equal(validateRunList({total_count:1,workflow_runs:[run]},42,run.head_sha),true);
  for(const payload of [
    {total_count:0,workflow_runs:[]},{total_count:2,workflow_runs:[run,{...run,id:43}]},
    {total_count:1,workflow_runs:[{...run,status:'queued'}]},{total_count:1,workflow_runs:[{...run,id:43}]},
    {total_count:1,workflow_runs:[{...run,status:'completed',conclusion:'success'}]},
    {total_count:1,workflow_runs:[{...run,run_attempt:2}]},{total_count:1,workflow_runs:[{...run,head_sha:'b'.repeat(40)}]}
  ])assert.throws(()=>validateRunList(payload,42,run.head_sha));
});

test('carrier test lifecycle cleanup leaves zero residue',()=>assertClean());

test.after(async()=>{
  assertClean();
  await new Promise(resolve=>setTimeout(resolve,500));
  assertClean();
});

process.on('exit',()=>{try{if(fs.readdirSync(realBound).some(name=>name.startsWith('carrier-case-')))process.exitCode=1;}catch{process.exitCode=1;}});
process.stdout.write(`g2-002-carrier mutation cases=${cases.length} temp=${realBound}\n`);
