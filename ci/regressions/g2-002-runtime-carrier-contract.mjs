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
  '.github/workflows/g2-002-runtime.yml':'4809380e11f7b5eec1bb7e2c22ad3cfea232cf2c18ec0665dad7b2dd120f61d4',
  'ci/regressions/g2-002-runtime-carrier-tests.mjs':'f6fb3d91a41de146be74afe2e0eabf04d40289493e50b56888b73b64947cf4f3',
  'docs/contracts/G2-002-RUNTIME-CARRIER.md':'fc0bbed8b5a92709909ec2d709eef07622691991665a8104ec5e75f5d48f2ceb',
  'scripts/test-g2-002-postgres-live.mjs':'eb766928b8e4174951f6430241f5ceefaea1ee2f2c43554b52f845fcb5c7a838',
  'supabase/bootstrap/g2_002_disposable_bootstrap.sql':'be2215b0338d8fe8dc14fa5c86cc7c490a40c183ba534eec3efbc32ac15ac6cd'
});
export const SELF_CANONICAL_SHA256 = '0b0e2c840a60cd5f92cd340d7d9e8122aabdc8a40bfbccf7cfe817a1e0a6930b';

const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const ASSERTION_CARRIER_SHA256='933627416a757dbf179ac29ae3235f09ad68d6d3b9905f0b01d471003808fb7e';
const canonicalSelf=source=>source
  .replace(/const EXACT_FILE_SHA256 = Object\.freeze\(\{[\s\S]*?\n\}\);/,"const EXACT_FILE_SHA256 = Object.freeze({NORMALIZED:true});")
  .replace(/export const SELF_CANONICAL_SHA256 = '[0-9a-f]{64}';/,"export const SELF_CANONICAL_SHA256 = 'NORMALIZED';");
const requireText=(value,need,code)=>{for(const item of need)if(!value.includes(item))throw Error(`${code}:${item}`);};
const rejectText=(value,bad,code)=>{for(const item of bad)if(value.includes(item))throw Error(`${code}:${item}`);};

function validateWorkflow(source){
  requireText(source,[
    "branches:\n      - runtime/g2-002-disposable-proof6-20260928",
    "paths:\n      - .g2-002-runtime-activation.json",
    "permissions:\n  contents: read",
    'group: g2-002-disposable-runtime-proof6-20260928','cancel-in-progress: false',
    "github.repository == 'farazmunirgohar-vxa/Veroxa-2.2'","github.event_name == 'push'",
    "github.ref == 'refs/heads/runtime/g2-002-disposable-proof6-20260928'","github.run_attempt == 1",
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
    'runtime/g2-002-disposable-proof5-20260928','refs/heads/runtime/g2-002-disposable-proof5-20260928',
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

export function validatePlannerSafeAssertions(source){
  requireText(source,[
    "const assertionBlock = (identity, predicate) => `do $g2_002_assert$",
    "if not (${predicate}) then","raise exception using errcode = 'P0001', message = 'G2_002_ASSERTION_FAILED:${identity}'",
    "assertionBlock('semantics-pass','true')","assertionBlock('semantics-fail','false')",
    "assertionBlock('fresh-instance'","assertionBlock('post-proof-server-version'","assertionBlock('post-proof-exact-roles'",
    "assertionBlock('post-proof-forced-rls'","assertionBlock('post-proof-policy-count'","assertionBlock('cleanup'",
    'executeAssertionSemanticsPreflight(container)','G2_002_ASSERTION_SEMANTICS_PREFLIGHT/v1',
    'G2_002_ASSERTION_PREFLIGHT_PASS_MARKER','G2_002_ASSERTION_PREFLIGHT_FAIL_CLOSED',
    '\\set VERBOSITY terse','psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:semantics-fail\\n',
    'const assertionPreflightStreamLimit=4096;','const psqlScriptErrorExit=3;',
    'child_stdin_base64','stdout_base64','stderr_base64','probeObservations',
    'failed.stdout.length!==0','failed.stderrText!==semanticsFailDiagnostic',
    "canonical(failObservations.assertion_error_identities)!==canonical(['semantics-fail'])",
    'marker_emitted:failObservations.semantics_unexpected_pass_marker_count>0'
  ],'G2_002_ASSERTION_REQUIRED');
  const constantFaults=[
    /\b(?:0|[1-9][0-9]*)(?:\.0+)?\s*\/\s*(?:0|0\.0+)\b/i,
    /\bcase\s+when\b/i,
    /\b(?:sqrt|ln|log)\s*\(\s*(?:-\s*[0-9]+|0)\s*\)/i,
    /\bpower\s*\(\s*0\s*,\s*-\s*[0-9]+\s*\)/i,
    /'(?:x|invalid|not-a-[^']*)'\s*::\s*(?:int|integer|numeric|uuid|date|timestamp)/i,
    /\bcast\s*\(\s*'(?:x|invalid|not-a-[^']*)'\s+as\s+(?:int|integer|numeric|uuid|date|timestamp)/i
  ];
  for(const pattern of constantFaults)if(pattern.test(source))throw Error(`G2_002_CONSTANT_FOLDABLE_ASSERTION:${pattern.source}`);
  if((source.match(/assertionBlock\('/g)||[]).length!==8)throw Error('G2_002_ASSERTION_COUNT');
  const start=source.indexOf('const assertionBlock'),end=source.indexOf('\nasync function main()');
  if(start<0||end<=start||sha256(source.slice(start,end))!==ASSERTION_CARRIER_SHA256)throw Error('G2_002_ASSERTION_CARRIER_IDENTITY');
}

function validateRunner(source){
  requireText(source,[
    "ACTIVATION_PATH = '.g2-002-runtime-activation.json'","BRANCH = 'runtime/g2-002-disposable-proof6-20260928'",
    'REF = `refs/heads/${BRANCH}`','GITHUB_RUN_ATTEMPT',
    "'/node/24.19.0/x64/bin/node'",'NODE_BYTES = 125989464','NODE_SHA256 =',
    'validateAuthorityReadback','validateNativeRunContext',"RUNNER_ENVIRONMENT:'github-hosted'",'GITHUB_WORKFLOW_REF','GITHUB_WORKFLOW_SHA',
    "['GITHUB_TOKEN','GH_TOKEN']",'G2_002_TOKENLESS_OFFLINE_PRE_SQL_READY','in_job_github_api_reads:0',"network_authority:'NONE'",
    '/usr/bin/docker',"'--interactive'","'/usr/local/bin/psql'","'--no-psqlrc'","'--file','-'","'ON_ERROR_STOP=1'",
    'sqlStdinFor','validateSqlGroupOutput','executeSqlGroup','executeAssertionSemanticsPreflight','G2_002_SQL_ASSERTION','G2_002_DB_MARKER/v1','current_database()','session_user',"current_setting('server_version_num')",
    'strictProbeStream','probeResult','probeObservations','exactProbeEvidence','psqlScriptErrorExit=3','assertionPreflightStreamLimit=4096',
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
  validatePlannerSafeAssertions(source);
}

function validateDocumentation(source){
  requireText(source,['Status: inert reviewed source only','SQL execution proof','has not run SQL','published a branch','activated a workflow',
    '`runtime/g2-002-disposable-proof6-20260928`','`refs/heads/runtime/g2-002-disposable-proof6-20260928`',
    '`g2-002-disposable-runtime-proof6-20260928`','`runtime/g2-002-disposable-proof4-20260928`','`runtime/g2-002-disposable-proof5-20260928`','consumed and forbidden',
    'helper-generated `GITHUB_COMMENT_READBACK/v2`','must not contain any digest of its own','tokenless','offline pre-SQL sentinel',
    'external preflight','post-run readback','docker exec --interactive','planner-safe','true/pass','false/fail','group-specific `SELECT`','zero output',
    '`VERBOSITY terse`','`psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:semantics-fail\\n`','4,096 bytes','as base64','hard-coded claim',
    'No artifacts','G2-002 acceptance'],'G2_002_DOC_REQUIRED');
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
    'interactive SQL transport proves exact child stdin and ordered database markers','PostgreSQL assertion semantics preflight preserves exact interactive stdin','FAKE_DOCKER_INTERACTIVE_REQUIRED','FAKE_DOCKER_STDIN_MISMATCH','Published proof4 behavior',
    'expectedFailDiagnostic','passFaults','failFaults','arbitrary output','semantics-fail-spoof','CONTEXT: extra',
    'planner-safe assertion source rejects constant-foldable failure expressions','all six governed assertion identities fail closed with bounded evidence',
    'const serial=(name,fn)=>test(name,{concurrency:false},fn)','Object.assign(fs,original)','overlay restoration',
    'await cleanup(p,[lateRecreation])','await assertStableClean()','for(const p of [...activeCases])await cleanup(p)',
    "process.on('exit',()=>{try{for(const name of residue())fs.rmSync("],'G2_002_TEST_REQUIRED');
  const jsonl=candidateManifestJsonl(rows);
  return Object.freeze({base:{files:base.length,tree:treeFor(base),manifest_sha256:sha256(baseJsonl)},
    candidate:{files:rows.length,tree:treeFor(rows),manifest_sha256:sha256(jsonl),manifest_jsonl:jsonl},
    additions:additions.map(({path,mode,bytes,sha256,blob})=>({path,mode,bytes,sha256,blob}))});
}
