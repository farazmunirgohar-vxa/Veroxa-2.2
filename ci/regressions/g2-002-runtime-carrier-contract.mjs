import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory,treeFor} from './g2-002-source-contract.mjs';
import {candidateManifestJsonl} from './g2-002-runtime-source-contract.mjs';

export const BASE_FILES = 440;
export const BASE_TREE = '5e5bf96f6a8fd037f914e9af301a97442d6a083f';
export const BASE_MANIFEST = 'c93344dd04e55c48666ce275564811823040cc0f909db2b10b1c43aeef8edd2f';
export const EXPECTED_FILES = 446;
export const ACTIVATION_PATH = '.g2-002-runtime-activation.json';
export const CARRIER_PATHS = Object.freeze([
  '.github/workflows/g2-002-runtime.yml',
  'ci/regressions/g2-002-runtime-carrier-contract.mjs',
  'ci/regressions/g2-002-runtime-carrier-tests.mjs',
  'docs/contracts/G2-002-RUNTIME-CARRIER.md',
  'scripts/test-g2-002-postgres-live.mjs',
  'supabase/bootstrap/g2_002_disposable_bootstrap.sql'
].sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))));

const EXACT_FILE_SHA256 = Object.freeze({
  '.github/workflows/g2-002-runtime.yml':'7264153e83be6271e7f620b8d603582dc407e413acb8820452b4c651306dc99f',
  'ci/regressions/g2-002-runtime-carrier-tests.mjs':'921b0973a8e86019369ac1a12840d416a9a9de9edad04815f82c88a15251e106',
  'docs/contracts/G2-002-RUNTIME-CARRIER.md':'edc339a4cff6dc411675d124d228cec2c18b42267400ac11cd87a3ab6d2a1943',
  'scripts/test-g2-002-postgres-live.mjs':'80aad0b8576273f681772ad0a84d5f6b4d2997de0154a6bc8d84f678587c0699',
  'supabase/bootstrap/g2_002_disposable_bootstrap.sql':'be2215b0338d8fe8dc14fa5c86cc7c490a40c183ba534eec3efbc32ac15ac6cd'
});
export const SELF_CANONICAL_SHA256 = 'f68bcf2a7062af5ee66d60a2b582b661d3131407d7a18587cab2955f70c540fb';

const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonicalSelf=source=>source
  .replace(/const EXACT_FILE_SHA256 = Object\.freeze\(\{[\s\S]*?\n\}\);/,"const EXACT_FILE_SHA256 = Object.freeze({NORMALIZED:true});")
  .replace(/export const SELF_CANONICAL_SHA256 = '[0-9a-f]{64}';/,"export const SELF_CANONICAL_SHA256 = 'NORMALIZED';");
const requireText=(value,need,code)=>{for(const item of need)if(!value.includes(item))throw Error(`${code}:${item}`);};
const rejectText=(value,bad,code)=>{for(const item of bad)if(value.includes(item))throw Error(`${code}:${item}`);};

function validateWorkflow(source){
  requireText(source,[
    "branches:\n      - runtime/g2-002-disposable-proof5-20260928",
    "paths:\n      - .g2-002-runtime-activation.json",
    "permissions:\n  contents: read",
    'group: g2-002-disposable-runtime-proof5-20260928','cancel-in-progress: false',
    "github.repository == 'farazmunirgohar-vxa/Veroxa-2.2'","github.event_name == 'push'",
    "github.ref == 'refs/heads/runtime/g2-002-disposable-proof5-20260928'","github.run_attempt == 1",
    'runs-on: ubuntu-24.04','timeout-minutes: 12',
    'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4',
    'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683','persist-credentials: false','fetch-depth: 2',
    'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020','node-version: 24.19.0',
    'G2_002_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}',
    'run: node scripts/test-g2-002-postgres-live.mjs'
  ],'G2_002_WORKFLOW_REQUIRED');
  rejectText(source,['runtime/g2-002-disposable-proof-20260927','refs/heads/runtime/g2-002-disposable-proof-20260927',
    'runtime/g2-002-disposable-proof2-20260928','refs/heads/runtime/g2-002-disposable-proof2-20260928',
    'runtime/g2-002-disposable-proof3-20260928','refs/heads/runtime/g2-002-disposable-proof3-20260928',
    'runtime/g2-002-disposable-proof4-20260928','refs/heads/runtime/g2-002-disposable-proof4-20260928',
    'workflow_dispatch:','pull_request:','schedule:','workflow_call:','issues:','actions:','GITHUB_TOKEN','GH_TOKEN','secrets.','write',
    'upload-artifact','continue-on-error: true'],'G2_002_WORKFLOW_FORBIDDEN');
  if((source.match(/^  push:$/gm)||[]).length!==1||(source.match(/^jobs:$/gm)||[]).length!==1)throw Error('G2_002_WORKFLOW_SHAPE');
}

function validateBootstrap(source){
  requireText(source,[
    'g2_002_disposable_destination_occupied','create role anon','create role authenticated',
    'nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls',
    'create schema storage authorization postgres','create table storage.buckets','create table storage.objects',
    'alter table storage.objects owner to postgres','enable row level security','force row level security',
    'revoke all on storage.objects from public, anon','grant select, insert, update, delete on storage.objects to authenticated'
  ],'G2_002_BOOTSTRAP_REQUIRED');
  rejectText(source,[' superuser',' createrole',' createdb',' login ','grant all','authorization authenticated'],'G2_002_BOOTSTRAP_FORBIDDEN');
  if(!source.startsWith('\\set ON_ERROR_STOP on\nbegin;')||!source.trimEnd().endsWith('commit;'))throw Error('G2_002_BOOTSTRAP_TRANSACTION');
}

function validateRunner(source){
  requireText(source,[
    "ACTIVATION_PATH = '.g2-002-runtime-activation.json'","BRANCH = 'runtime/g2-002-disposable-proof5-20260928'",
    'REF = `refs/heads/${BRANCH}`','GITHUB_RUN_ATTEMPT',
    "'/node/24.19.0/x64/bin/node'",'NODE_BYTES = 125989464','NODE_SHA256 =',
    'validateAuthorityReadback','validateNativeRunContext',"RUNNER_ENVIRONMENT:'github-hosted'",'GITHUB_WORKFLOW_REF','GITHUB_WORKFLOW_SHA',
    "['GITHUB_TOKEN','GH_TOKEN']",'G2_002_TOKENLESS_OFFLINE_PRE_SQL_READY','in_job_github_api_reads:0',"network_authority:'NONE'",
    '/usr/bin/docker',"'--interactive'","'/usr/local/bin/psql'","'--no-psqlrc'","'--file','-'","'ON_ERROR_STOP=1'",
    'sqlStdinFor','validateSqlGroupOutput','executeSqlGroup','G2_002_DB_MARKER/v1','current_database()','session_user',"current_setting('server_version_num')",
    'verifiedCleanupIdentity','let container=null,cleanupEligible=null;',
    'cleanupEligible=verifiedCleanupIdentity(container,c,image);','if(cleanupEligible!==null){',"executeSqlGroup(cleanupEligible,'cleanup'",
    "executeSqlGroup(container,'fresh-instance'", "executeSqlGroup(container,'bootstrap'", "executeSqlGroup(container,'migration'", "executeSqlGroup(container,'proof'",
    "executeSqlGroup(container,'post-proof-catalog-role-rls-readback'",'SOURCE_ONLY_SERVER_IDENTITY_REQUIRED'
  ],'G2_002_RUNNER_REQUIRED');
  rejectText(source,['process.env.PGHOST','process.env.GITHUB_TOKEN','process.env.GH_TOKEN','process.env.GITHUB_API_URL',
    'process.env.GITHUB_GRAPHQL_URL','console.log(process.env)','execSync(','shell:true','curl ','fetch(','node:https','node:http',
    'node:net','node:tls','node:dns','api.github.com','Authorization:','httpsJson(','/issues/comments/','/actions/workflows/'],
  'G2_002_RUNNER_FORBIDDEN');
  rejectText(source,["executeSqlGroup(container,'cleanup'",'if(container&&hex(container,64)){'],'G2_002_CLEANUP_IDENTITY_FORBIDDEN');
}

function validateDocumentation(source){
  requireText(source,['Status: inert reviewed source only','SQL execution proof','has not run SQL','published a branch','activated a workflow',
    '`runtime/g2-002-disposable-proof5-20260928`','`refs/heads/runtime/g2-002-disposable-proof5-20260928`',
    '`g2-002-disposable-runtime-proof5-20260928`','`runtime/g2-002-disposable-proof4-20260928`','consumed and forbidden',
    'helper-generated `GITHUB_COMMENT_READBACK/v2`','must not contain any digest of its own','tokenless','offline pre-SQL sentinel',
    'external preflight','post-run readback','docker exec --interactive','group-specific `SELECT`','zero output','No artifacts','G2-002 acceptance'],'G2_002_DOC_REQUIRED');
}

export function validateCarrierSource(root,options={}){
  const all=inventory(root);
  const activation=all.find(row=>row.path===ACTIVATION_PATH);
  if(Boolean(activation)!==Boolean(options.activation))throw Error('G2_002_ACTIVATION_PRESENCE');
  if(activation&&activation.mode!=='644')throw Error('G2_002_ACTIVATION_MODE');
  const rows=all.filter(row=>row.path!==ACTIVATION_PATH);
  if(rows.length!==EXPECTED_FILES||new Set(rows.map(row=>row.path)).size!==EXPECTED_FILES)throw Error('G2_002_CARRIER_FILE_COUNT');
  const additions=rows.filter(row=>CARRIER_PATHS.includes(row.path));
  if(additions.length!==CARRIER_PATHS.length||additions.some(row=>row.mode!=='644'))throw Error('G2_002_CARRIER_SCOPE');
  const base=rows.filter(row=>!CARRIER_PATHS.includes(row.path));
  const baseJsonl=candidateManifestJsonl(base);
  if(base.length!==BASE_FILES||treeFor(base)!==BASE_TREE||sha256(baseJsonl)!==BASE_MANIFEST)throw Error('G2_002_BASE_DRIFT');
  for(const [name,digest] of Object.entries(EXACT_FILE_SHA256)){
    const row=additions.find(item=>item.path===name);if(!row||row.sha256!==digest)throw Error(`G2_002_CARRIER_IDENTITY:${name}`);
  }
  const contractPath=path.join(root,'ci/regressions/g2-002-runtime-carrier-contract.mjs');
  const contract=fs.readFileSync(contractPath,'utf8');
  if(sha256(canonicalSelf(contract))!==SELF_CANONICAL_SHA256)throw Error('G2_002_CARRIER_CONTRACT_IDENTITY');
  const read=name=>fs.readFileSync(path.join(root,name),'utf8');
  validateWorkflow(read('.github/workflows/g2-002-runtime.yml'));
  validateBootstrap(read('supabase/bootstrap/g2_002_disposable_bootstrap.sql'));
  validateRunner(read('scripts/test-g2-002-postgres-live.mjs'));
  validateDocumentation(read('docs/contracts/G2-002-RUNTIME-CARRIER.md'));
  requireText(read('ci/regressions/g2-002-runtime-carrier-tests.mjs'),['mutation cases','publication without marker is inert','marker is necessary but not sufficient',
    'early failure must not clean an unverified target','later failure must clean the exact verified target',
    'spoofed or unverified hex identities must never become cleanup eligible','const activeCases=new Set()','const withOverlay=(entries,fn)=>',
    'interactive SQL transport proves exact child stdin and ordered database markers','FAKE_DOCKER_INTERACTIVE_REQUIRED','FAKE_DOCKER_STDIN_MISMATCH','Published proof4 behavior',
    'const serial=(name,fn)=>test(name,{concurrency:false},fn)','Object.assign(fs,original)','overlay restoration',
    'await cleanup(p,[lateRecreation])','await assertStableClean()','for(const p of [...activeCases])await cleanup(p)',
    "process.on('exit',()=>{try{for(const name of residue())fs.rmSync("],'G2_002_TEST_REQUIRED');
  const jsonl=candidateManifestJsonl(rows);
  return Object.freeze({base:{files:base.length,tree:treeFor(base),manifest_sha256:sha256(baseJsonl)},
    candidate:{files:rows.length,tree:treeFor(rows),manifest_sha256:sha256(jsonl),manifest_jsonl:jsonl},
    additions:additions.map(({path,mode,bytes,sha256,blob})=>({path,mode,bytes,sha256,blob}))});
}
