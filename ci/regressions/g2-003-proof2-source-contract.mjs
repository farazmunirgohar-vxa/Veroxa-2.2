import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory,treeFor,manifestJsonl} from './g2-003-source-contract.mjs';
export {inventory,treeFor,manifestJsonl} from './g2-003-source-contract.mjs';
export const BASE_FILES=474;
export const BASE_TREE='c740bfcf3d7e7f66fa652e0c63affec735f01d9b';
export const BASE_MANIFEST='3f136466ffee89b4e5f043cd229324e7570d369856b42ec5b71e9ef04af0109b';
export const FROZEN_OTHER_FILES=473;
export const FROZEN_OTHER_TREE='f4865c21709ec4ee82c9b9afea5667a1e590b95e';
export const FROZEN_OTHER_MANIFEST='db3b81948497855c7df63c61dec732aeb85aba4b5ea28e0cd6653c2348534beb';
export const MIGRATION_PATH='supabase/migrations/20260928190000_g2_003_truth_ledger.sql';
export const OLD_MIGRATION_SHA256='93bb1f08e938b12ceb117222e706541be91a2c88f03b415952ef4ab96f1e52d5';
export const ACTIVATION_PATH='.g2-003-proof2-runtime-activation.json';
export const CARRIER_PATHS=Object.freeze([
 '.github/workflows/g2-003-runtime-proof2.yml',
 'scripts/test-g2-003-postgres-live-proof2.mjs',
 'scripts/test-g2-003-api-live-proof2.mjs',
 'supabase/tests/g2_003_truth_temporal_boundary.sql',
 'ci/regressions/g2-003-proof2-source-contract.mjs',
 'ci/regressions/g2-003-proof2-tests.mjs',
 'scripts/validate-g2-003-proof2.mjs',
 'docs/contracts/ARCH-TRUTH-proof2-recovery.md'
].sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))));
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const previous='v_now := extract(epoch from statement_timestamp())::bigint;';
const repaired='v_now := floor(extract(epoch from statement_timestamp()))::bigint;';
const containsOnce=(text,fragment)=>text.split(fragment).length===2;
export const CRITICAL_SHA256=Object.freeze({
 temporal:'d971003e872bf9d695b62851944e0b90be0c291faa00780e2d6a32b3f3d32078',
 child:'198b4087d10940b64f25caa45afebbf99946ab5049aa11c3126f999e7c80223f',
 runner:'a88ed880dba0d5c00b062dc4d12f2247482d754fd0b129b8c59dd3fc604ef887'
});
export function validateCriticalSources({temporal,child,runner}){
 for(const [name,source]of Object.entries({temporal,child,runner}))
  if(typeof source!=='string'||hash(source)!==CRITICAL_SHA256[name])
   throw Error(`G2_003_PROOF2_CRITICAL_IDENTITY:${name}`);
 return true;
}
export function validateMigrationRepair(source){
 if(!containsOnce(source,repaired)||source.includes(previous))throw Error('G2_003_PROOF2_CLOCK_REPAIR');
 const reconstructed=source.replace(repaired,previous);
 if(hash(reconstructed)!==OLD_MIGRATION_SHA256)throw Error('G2_003_PROOF2_MIGRATION_DRIFT');
 return true;
}
export function validateProof2Inventory(all,{activation=false}={}){
 const marker=all.find(x=>x.path===ACTIVATION_PATH);
 if(Boolean(marker)!==activation||(marker&&marker.mode!=='644'))throw Error('G2_003_PROOF2_MARKER');
 const rows=all.filter(x=>x.path!==ACTIVATION_PATH);
 if(rows.length!==482||new Set(rows.map(x=>x.path)).size!==482)throw Error('G2_003_PROOF2_COUNT');
 const added=rows.filter(x=>CARRIER_PATHS.includes(x.path));
 if(added.length!==8||added.some(x=>x.mode!=='644'))throw Error('G2_003_PROOF2_ADMISSION');
 const migration=rows.find(x=>x.path===MIGRATION_PATH);
 if(!migration||migration.mode!=='644')throw Error('G2_003_PROOF2_MIGRATION');
 const other=rows.filter(x=>!CARRIER_PATHS.includes(x.path)&&x.path!==MIGRATION_PATH);
 if(other.length!==FROZEN_OTHER_FILES||treeFor(other)!==FROZEN_OTHER_TREE
  ||hash(manifestJsonl(other))!==FROZEN_OTHER_MANIFEST)throw Error('G2_003_PROOF2_FROZEN_DRIFT');
 const predecessor=rows.filter(x=>!CARRIER_PATHS.includes(x.path));
 return Object.freeze({base:{files:BASE_FILES,tree:BASE_TREE,manifest_sha256:BASE_MANIFEST},
  frozen:{files:FROZEN_OTHER_FILES,tree:FROZEN_OTHER_TREE,manifest_sha256:FROZEN_OTHER_MANIFEST},
  candidate:{files:482,tree:treeFor(rows),manifest_sha256:hash(manifestJsonl(rows)),manifest_jsonl:manifestJsonl(rows)},
  migration:{path:migration.path,mode:migration.mode,bytes:migration.bytes,sha256:migration.sha256,blob:migration.blob},
  additions:added.map(({path,mode,bytes,sha256,blob})=>({path,mode,bytes,sha256,blob}))});
}
export function validateCarrierSource(root,options={}){
 const result=validateProof2Inventory(inventory(root),options);
 const read=name=>fs.readFileSync(path.join(root,name),'utf8');
 validateMigrationRepair(read(MIGRATION_PATH));
 const workflow=read('.github/workflows/g2-003-runtime-proof2.yml');
 for(const required of ['on:\n  push:\n    branches:\n      - runtime/g2-003-disposable-proof2-20260928\n    paths:\n      - .g2-003-proof2-runtime-activation.json',
  "github.ref == 'refs/heads/runtime/g2-003-disposable-proof2-20260928'",
  "github.run_attempt == 1",'persist-credentials: false','permissions:\n  contents: read',
  'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
  'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
  'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4',
  'run: node scripts/test-g2-003-postgres-live-proof2.mjs'])
   if(!workflow.includes(required))throw Error(`G2_003_PROOF2_WORKFLOW:${required}`);
 for(const forbidden of ['workflow_dispatch:','pull_request:','schedule:','upload-artifact',
  'continue-on-error: true','secrets.','GITHUB_TOKEN','GH_TOKEN'])
   if(workflow.includes(forbidden))throw Error(`G2_003_PROOF2_WORKFLOW_FORBIDDEN:${forbidden}`);
 const runner=read('scripts/test-g2-003-postgres-live-proof2.mjs');
 for(const required of ['validateActivation','validateNativeRunContext','validateRuntimeImageIdentity',
  'supabase/tests/g2_003_truth_temporal_boundary.sql','scripts/test-g2-003-api-live-proof2.mjs',
  'executeSqlGroup','executeApiLiveProof','classifyApiFailure','api_failure',
  "class:'PROTOCOL'",'cleanup','G2_003_DB_MARKER/v1'])
   if(!runner.includes(required))throw Error(`G2_003_PROOF2_RUNNER:${required}`);
 const child=read('scripts/test-g2-003-api-live-proof2.mjs');
 for(const required of ['createPostgresTruthApiGuard','verifyDeniedWithoutMutation',
  'denial_state_checks','stateDigest','boundedFailureClass','runProof2Child',
  'G2_003_API_LIVE_PROOF_PROOF2/v1'])
   if(!child.includes(required))throw Error(`G2_003_PROOF2_CHILD:${required}`);
 const temporal=read('supabase/tests/g2_003_truth_temporal_boundary.sql');
 for(const required of ['0.75 seconds','floor(v_fraction)::bigint','v_cast <> 2000000001',
  'g2_003_confirm_clock_not_floor'])
   if(!temporal.includes(required))throw Error(`G2_003_PROOF2_TEMPORAL:${required}`);
 validateCriticalSources({temporal,child,runner});
 return result;
}
