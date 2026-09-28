import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory,treeFor,manifestJsonl} from './g2-003-source-contract.mjs';
export {inventory,treeFor,manifestJsonl} from './g2-003-source-contract.mjs';
export const BASE_FILES=482;
export const BASE_TREE='7fc5a068d4a8019a5be949ef6f504d8ebabeef9c';
export const BASE_MANIFEST='60f8728299f0891014537e5c5c402d21eab2095cc7ac22df0f79237f66221cf9';
export const ACTIVATION_PATH='.g2-003-proof3-runtime-activation.json';
export const CARRIER_PATHS=Object.freeze([
 '.github/workflows/g2-003-runtime-proof3.yml',
 'scripts/test-g2-003-postgres-live-proof3.mjs',
 'scripts/test-g2-003-api-live-proof3.mjs',
 'ci/regressions/g2-003-proof3-source-contract.mjs',
 'ci/regressions/g2-003-proof3-tests.mjs',
 'scripts/validate-g2-003-proof3.mjs',
 'docs/contracts/ARCH-TRUTH-proof3-recovery.md'
].sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))));
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
export const CRITICAL_SHA256=Object.freeze({
 workflow:'c3b47d43b99dfbc8af4c13b1e44d000abe90d167163c7eb436cdce801be9b3db',
 runner:'823a1692a3575727a7a44afa88cb6660a576969412f2b4d3585fe0bc1df20686',
 child:'46f6de01c18c12fd8b1dfaadab1a36ab50678a8ff65a1b6366563467dd228049'
});
const containsOnce=(source,needle)=>source.split(needle).length===2;
export function validateProof3Inventory(all,{activation=false}={}){
 const marker=all.find(x=>x.path===ACTIVATION_PATH);
 if(Boolean(marker)!==activation||(marker&&marker.mode!=='644'))throw Error('G2_003_PROOF3_MARKER');
 const rows=all.filter(x=>x.path!==ACTIVATION_PATH);
 if(rows.length!==489||new Set(rows.map(x=>x.path)).size!==489)throw Error('G2_003_PROOF3_COUNT');
 const added=rows.filter(x=>CARRIER_PATHS.includes(x.path));
 if(added.length!==7||added.some(x=>x.mode!=='644'))throw Error('G2_003_PROOF3_ADMISSION');
 const base=rows.filter(x=>!CARRIER_PATHS.includes(x.path));
 if(base.length!==BASE_FILES||treeFor(base)!==BASE_TREE||hash(manifestJsonl(base))!==BASE_MANIFEST)
  throw Error('G2_003_PROOF3_PREDECESSOR');
 return Object.freeze({base:{files:BASE_FILES,tree:BASE_TREE,manifest_sha256:BASE_MANIFEST},
  candidate:{files:489,tree:treeFor(rows),manifest_sha256:hash(manifestJsonl(rows)),manifest_jsonl:manifestJsonl(rows)},
  additions:added.map(({path,mode,bytes,sha256,blob})=>({path,mode,bytes,sha256,blob}))});
}
export function validateProof3Workflow(source){
 const route='on:\n  push:\n    branches:\n      - runtime/g2-003-disposable-proof3-20260928\n    paths:\n      - .g2-003-proof3-runtime-activation.json\n\n';
 for(const required of [route,"github.ref == 'refs/heads/runtime/g2-003-disposable-proof3-20260928'",
  "github.repository == 'farazmunirgohar-vxa/Veroxa-2.2'",'github.run_attempt == 1',
  'permissions:\n  contents: read','persist-credentials: false','fetch-depth: 2',
  'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
  'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
  'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4',
  'G2_003_PROOF3_SERVICE_CONTAINER_ID: ${{ job.services.postgres.id }}',
  'run: node scripts/test-g2-003-postgres-live-proof3.mjs'])
  if(!source.includes(required))throw Error(`G2_003_PROOF3_WORKFLOW:${required}`);
 for(const forbidden of ['workflow_dispatch:','pull_request:','schedule:','workflow_call:',
  'upload-artifact','continue-on-error: true','secrets.','GITHUB_TOKEN','GH_TOKEN'])
  if(source.includes(forbidden))throw Error(`G2_003_PROOF3_WORKFLOW_FORBIDDEN:${forbidden}`);
 if((source.match(/^  push:$/gm)||[]).length!==1||(source.match(/^jobs:$/gm)||[]).length!==1)
  throw Error('G2_003_PROOF3_WORKFLOW_SHAPE');
 return true;
}
export function validateProof3Controls({runner,child}){
 for(const required of ["ACTIVATION_PATH",'validateCarrierSource(root,{activation:true})',
  'validateRuntimeImageIdentity','executeApiLiveProof','classifyApiFailure',
  'if(result.error||result.status!==0||result.signal!==null||result.stderr.length!==0){',
  'supabase/tests/g2_003_truth_temporal_boundary.sql','cleanup',
  'G2_003_API_LIVE_PROOF_PROOF3/v1'])
  if(!runner.includes(required))throw Error(`G2_003_PROOF3_RUNNER:${required}`);
 for(const required of ['proveServiceReadAfterConfirmation','expectedRevision:3',
  "{kind:'error',code:'stale'}",'assert.equal(result.revision,3)',
  "assert.equal(result.evidence?.[0]?.source_kind,'owner_confirmed')",
  'verifyDeniedWithoutMutation','const after=digest();','assert.equal(after,before',
  "{kind:'error',code:'scope_denied'}",'denial_state_checks:denialStateChecks'])
  if(!child.includes(required))throw Error(`G2_003_PROOF3_CHILD:${required}`);
 if(!containsOnce(child,'export async function proveServiceReadAfterConfirmation(')
  ||!containsOnce(child,'const after=digest();')
  ||!containsOnce(runner,'if(result.error||result.status!==0||result.signal!==null||result.stderr.length!==0){'))
  throw Error('G2_003_PROOF3_CONTROL_SHAPE');
 return true;
}
export function validateCriticalSources({workflow,runner,child}){
 validateProof3Workflow(workflow);
 validateProof3Controls({runner,child});
 for(const [name,expected]of Object.entries(CRITICAL_SHA256))
  if(hash({workflow,runner,child}[name])!==expected)throw Error(`G2_003_PROOF3_CRITICAL_IDENTITY:${name}`);
 return true;
}
export function validateCarrierSource(root,options={}){
 const result=validateProof3Inventory(inventory(root),options);
 const read=name=>fs.readFileSync(path.join(root,name),'utf8');
 const workflow=read('.github/workflows/g2-003-runtime-proof3.yml');
 const runner=read('scripts/test-g2-003-postgres-live-proof3.mjs');
 const child=read('scripts/test-g2-003-api-live-proof3.mjs');
 validateCriticalSources({workflow,runner,child});
 return result;
}
