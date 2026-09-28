import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory,treeFor,manifestJsonl} from './g2-003-source-contract.mjs';
export {inventory,treeFor,manifestJsonl} from './g2-003-source-contract.mjs';
export const BASE_FILES=467;
export const BASE_TREE='7699392d96cc62a0690a27f5b4a315c69f100e9b';
export const BASE_MANIFEST='feae4b052f13bd5e984266c55149fa2d71147c47500bd4531a620fb9caa8e8b0';
export const ACTIVATION_PATH='.g2-003-runtime-activation.json';
export const CARRIER_PATHS=Object.freeze([
 '.github/workflows/g2-003-runtime.yml',
 'scripts/test-g2-003-postgres-live.mjs',
 'scripts/test-g2-003-api-live.mjs',
 'ci/regressions/g2-003-runtime-carrier-contract.mjs',
 'ci/regressions/g2-003-runtime-carrier-tests.mjs',
 'scripts/validate-g2-003-carrier.mjs',
 'docs/contracts/ARCH-TRUTH-execution.md'
].sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))));
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function requireText(text,strings,code){for(const value of strings)if(!text.includes(value))throw Error(`${code}:${value}`);}
function rejectText(text,strings,code){for(const value of strings)if(text.includes(value))throw Error(`${code}:${value}`);}
export function validateCarrierInventory(all,{activation=false}={}){
 const marker=all.find(row=>row.path===ACTIVATION_PATH);
 if(Boolean(marker)!==activation || (marker&&marker.mode!=='644'))throw Error('G2_003_ACTIVATION_PRESENCE');
 const rows=all.filter(row=>row.path!==ACTIVATION_PATH);
 if(rows.length!==474||new Set(rows.map(x=>x.path)).size!==474)throw Error('G2_003_CARRIER_COUNT');
 const additions=rows.filter(row=>CARRIER_PATHS.includes(row.path));
 if(additions.length!==7||additions.some(row=>row.mode!=='644'))throw Error('G2_003_CARRIER_ADMISSION');
 const base=rows.filter(row=>!CARRIER_PATHS.includes(row.path));
 if(base.length!==BASE_FILES||treeFor(base)!==BASE_TREE||hash(manifestJsonl(base))!==BASE_MANIFEST)
   throw Error('G2_003_CARRIER_PREDECESSOR');
 const jsonl=manifestJsonl(rows);
 return Object.freeze({base:{files:BASE_FILES,tree:BASE_TREE,manifest_sha256:BASE_MANIFEST},
   candidate:{files:474,tree:treeFor(rows),manifest_sha256:hash(jsonl),manifest_jsonl:jsonl},
   additions:additions.map(({path,mode,bytes,sha256,blob})=>({path,mode,bytes,sha256,blob}))});
}
export function validateWorkflowText(workflow){
 requireText(workflow,[
   'runtime/g2-003-disposable-proof1-20260928','.g2-003-runtime-activation.json',
   "github.repository == 'farazmunirgohar-vxa/Veroxa-2.2'",'github.run_attempt == 1',
   'github.event_name == \'push\'','permissions:\n  contents: read',
   'cancel-in-progress: false','runs-on: ubuntu-24.04','timeout-minutes: 12',
   'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4',
   'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683','persist-credentials: false',
   'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020','node-version: 24.19.0',
   'G2_003_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}',
   'run: node scripts/test-g2-003-postgres-live.mjs'],'G2_003_WORKFLOW_REQUIRED');
 rejectText(workflow,['workflow_dispatch:','pull_request:','schedule:','workflow_call:','upload-artifact',
   'continue-on-error: true','secrets.','GITHUB_TOKEN','GH_TOKEN'],'G2_003_WORKFLOW_FORBIDDEN');
 if((workflow.match(/^  push:$/gm)||[]).length!==1||(workflow.match(/^jobs:$/gm)||[]).length!==1)
   throw Error('G2_003_WORKFLOW_SHAPE');
 if(!workflow.includes('on:\n  push:\n    branches:\n      - runtime/g2-003-disposable-proof1-20260928\n    paths:\n      - .g2-003-runtime-activation.json\n\n')
   ||(workflow.match(/^      - runtime\//gm)||[]).length!==1
   ||(workflow.match(/^      - \.g2-003-runtime-activation\.json$/gm)||[]).length!==1)
   throw Error('G2_003_WORKFLOW_ROUTE');
 return true;
}
export function validateCarrierSource(root,{activation=false}={}){
 const result=validateCarrierInventory(inventory(root),{activation});
 const read=name=>fs.readFileSync(path.join(root,name),'utf8');
 const workflow=read('.github/workflows/g2-003-runtime.yml');
 validateWorkflowText(workflow);
 const runner=read('scripts/test-g2-003-postgres-live.mjs');
 requireText(runner,['validateActivation','validateNativeRunContext','validateRuntimeImageIdentity',
   'validateCarrierSource','executeSqlGroup','executeApiLiveProof','cleanup',
   'supabase/bootstrap/g2_002_disposable_bootstrap.sql',
   'supabase/migrations/20260926235500_g2_002_tenant_isolation.sql',
   'supabase/migrations/20260928190000_g2_003_truth_ledger.sql',
   'supabase/tests/g2_003_truth_ledger.sql','--interactive','--no-psqlrc',
   'G2_003_DB_MARKER/v1'],'G2_003_RUNNER_REQUIRED');
 rejectText(runner,['node:https','node:http','node:net','node:tls','fetch(','shell:true',
   'process.env.GITHUB_TOKEN','process.env.PGPASSWORD'],'G2_003_RUNNER_FORBIDDEN');
 const child=read('scripts/test-g2-003-api-live.mjs');
 requireText(child,['createPostgresTruthApiGuard','createAuthorityDeriver','evidenceDigest',
   'g2_003_ledger_v1','g2_003_confirm_v1','g2_002_context_v1','g2_002_ownership_v1',
   'stateDigest','tenant.alpha','tenant.beta','service','disputed','future','injected'],
 'G2_003_API_REQUIRED');
 rejectText(child,['node:https','node:http','node:net','node:tls','fetch(','shell:true',
   'GITHUB_TOKEN','GH_TOKEN','PGPASSWORD'],'G2_003_API_FORBIDDEN');
 return result;
}
