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
  '.github/workflows/g2-002-runtime.yml':'07644e707c56e5fd8b1c3847d216d397bce2c8d2dd16b4345a93c8b275b50743',
  'ci/regressions/g2-002-runtime-carrier-tests.mjs':'08c975495da8b4a5fe76684261aebcbaf98be4414846fdbc64b7842feee95d9b',
  'docs/contracts/G2-002-RUNTIME-CARRIER.md':'6fac9727b74e0d4a8caff8276b3e69a666db51415e5b31a3a85714cfeb2d3dba',
  'scripts/test-g2-002-postgres-live.mjs':'8e46f10df23701966f8d1239952216890733b24d44d83e850d21c45c15aeebe3',
  'supabase/bootstrap/g2_002_disposable_bootstrap.sql':'be2215b0338d8fe8dc14fa5c86cc7c490a40c183ba534eec3efbc32ac15ac6cd'
});
export const SELF_CANONICAL_SHA256 = 'efb1bf362cad11f633c20868de52a0fe752592592dd03f6a4ea5a6bccec94cad';

const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonicalSelf=source=>source
  .replace(/const EXACT_FILE_SHA256 = Object\.freeze\(\{[\s\S]*?\n\}\);/,"const EXACT_FILE_SHA256 = Object.freeze({NORMALIZED:true});")
  .replace(/export const SELF_CANONICAL_SHA256 = '[0-9a-f]{64}';/,"export const SELF_CANONICAL_SHA256 = 'NORMALIZED';");
const requireText=(value,need,code)=>{for(const item of need)if(!value.includes(item))throw Error(`${code}:${item}`);};
const rejectText=(value,bad,code)=>{for(const item of bad)if(value.includes(item))throw Error(`${code}:${item}`);};

function validateWorkflow(source){
  requireText(source,[
    "branches:\n      - runtime/g2-002-disposable-proof2-20260928",
    "paths:\n      - .g2-002-runtime-activation.json",
    "contents: read\n  issues: read\n  actions: read",
    'group: g2-002-disposable-runtime-proof2-20260928','cancel-in-progress: false',
    "github.repository == 'farazmunirgohar-vxa/Veroxa-2.2'","github.event_name == 'push'",
    "github.ref == 'refs/heads/runtime/g2-002-disposable-proof2-20260928'","github.run_attempt == 1",
    'runs-on: ubuntu-24.04','timeout-minutes: 12',
    'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4',
    'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683','persist-credentials: false','fetch-depth: 2',
    'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020','node-version: 24.19.0',
    'G2_002_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}','GITHUB_TOKEN: ${{ github.token }}',
    'run: node scripts/test-g2-002-postgres-live.mjs'
  ],'G2_002_WORKFLOW_REQUIRED');
  rejectText(source,['runtime/g2-002-disposable-proof-20260927','refs/heads/runtime/g2-002-disposable-proof-20260927',
    'workflow_dispatch:','pull_request:','schedule:','workflow_call:','secrets.','write','upload-artifact','continue-on-error: true'],'G2_002_WORKFLOW_FORBIDDEN');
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
    "ACTIVATION_PATH = '.g2-002-runtime-activation.json'",'GITHUB_RUN_ATTEMPT',
    "'/node/24.19.0/x64/bin/node'",'NODE_BYTES = 125989464','NODE_SHA256 =',
    'validateCommentReadback','validateRunList','total_count !== 1',"run.status !== 'in_progress'",'run.run_attempt !== 1',
    '/issues/comments/${commentId}','/actions/workflows/g2-002-runtime.yml/runs?head_sha=${head}&per_page=100',
    "evidence.github_reads!==2",'/usr/bin/docker',"'/usr/local/bin/psql'","'--no-psqlrc'","'ON_ERROR_STOP=1'",
    "sql(container,'fresh-instance'", "sql(container,'bootstrap'", "sql(container,'migration'", "sql(container,'proof'",
    "sql(container,'post-proof-catalog-role-rls-readback'", "sql(container,'cleanup'",'SOURCE_ONLY_SERVER_IDENTITY_REQUIRED'
  ],'G2_002_RUNNER_REQUIRED');
  rejectText(source,['process.env.PGHOST','console.log(process.env)','execSync(','shell:true','curl ','fetch('],'G2_002_RUNNER_FORBIDDEN');
  if((source.match(/await httpsJson\(/g)||[]).length!==2)throw Error('G2_002_RUNNER_NETWORK_CALLS');
}

function validateDocumentation(source){
  requireText(source,['Status: inert reviewed source only','SQL execution proof','has not run SQL','published a branch','activated a workflow',
    'helper-generated `GITHUB_COMMENT_READBACK/v2`','must not contain any digest of its own','No artifacts','G2-002 acceptance'],'G2_002_DOC_REQUIRED');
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
  requireText(read('ci/regressions/g2-002-runtime-carrier-tests.mjs'),['mutation cases','publication without marker is inert','marker is necessary but not sufficient'],'G2_002_TEST_REQUIRED');
  const jsonl=candidateManifestJsonl(rows);
  return Object.freeze({base:{files:base.length,tree:treeFor(base),manifest_sha256:sha256(baseJsonl)},
    candidate:{files:rows.length,tree:treeFor(rows),manifest_sha256:sha256(jsonl),manifest_jsonl:jsonl},
    additions:additions.map(({path,mode,bytes,sha256,blob})=>({path,mode,bytes,sha256,blob}))});
}
