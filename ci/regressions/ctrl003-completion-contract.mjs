// Task-local integrity and execution boundaries. Offline fixture clocks never reach main().
import * as fs from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const GRANT_PATH='docs/evidence/ctrl003-completion-20260909/GRANT.json';
export const EXPECTED_GRANT_SHA256='e3735639b44907fc08268de2d9fb514f16642e254458a1d86d7e055fd1db0303';
const EXPECTED_WORKFLOW_SHA256='037b4716ea74a70b6c1288158554d1e8c83948521d11b95bd193b1f68849684c';
export function readGrant(root){const raw=fs.readFileSync(join(root,GRANT_PATH));if(sha(raw)!==EXPECTED_GRANT_SHA256)throw new Error('Altered completion grant');return JSON.parse(raw);}
export function validateLiveGrant(grant,identity){
  // Real wall clock only. Tests change their isolated grant intervals, not the clock here.
  const now=Date.now();
  if(grant.revoked!==false||now<Date.parse(grant.admitted_at)||now>=Date.parse(grant.expires_at))throw new Error('Completion grant early, expired or revoked');
  if(identity.repository!==grant.repository||identity.repositoryId!==grant.repository_id||identity.pr!==grant.pull_request||identity.base!==grant.base||!identity.descendsFromStartingHead)throw new Error('Wrong source or repository authority');
  return true;
}
export function createDeadline({expiresAt,jobDeadline,wall=Date.now,monotonic=()=>performance.now(),reserveMs=120000}){
  const start=monotonic(), wallStart=wall();
  const end=start+Math.min(Date.parse(expiresAt)-wallStart,jobDeadline-wallStart);
  if(!Number.isFinite(end)||reserveMs<60000||reserveMs>180000)throw new Error('Invalid execution deadline');
  const remaining=cleanup=>Math.floor(end-monotonic()-(cleanup?0:reserveMs));
  return {remaining,check(cleanup=false){if(wall()>=Date.parse(expiresAt)||remaining(cleanup)<=0)throw new Error('Monotonic work deadline exhausted');},timeout(requested,cleanup=false){this.check(cleanup);return Math.max(1,Math.min(requested,remaining(cleanup)));}};
}
export function validateWorkflowSource(source){
  const jobsEnv=source.match(/    env:\n([\s\S]*?)    steps:/)?.[1];
  if(!jobsEnv||jobsEnv.includes('runner.'))throw new Error('runner context is unavailable in job env');
  if(!source.includes('        env:\n          CTRL003_RUNTIME_EVIDENCE_DIR: ${{ runner.temp }}/ctrl003-completion-evidence'))throw new Error('Evidence path must use runtime step env');
  if(sha(source)!==EXPECTED_WORKFLOW_SHA256)throw new Error('Workflow differs from exact parsed and audited trigger/action/context contract');
  return true;
}
const matches=(p,pattern)=>pattern.endsWith('/**')?p.startsWith(pattern.slice(0,-2)):
  new RegExp('^'+pattern.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*')+'$').test(p);
export async function validateCompletionSource(root){
  const grant=readGrant(root),base=JSON.parse(fs.readFileSync(join(root,'docs/evidence/ctrl003-completion-20260909/SOURCE_INVENTORY.json')));
  const names=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='.git')continue;const p=join(d,e.name);if(e.isSymbolicLink())throw new Error('Source symlink');if(e.isDirectory())walk(p);else if(e.isFile())names.push(relative(root,p));}};walk(root);
  const originals=new Map(base.files.map(f=>[f.path,f]));
  for(const p of names)if(!originals.has(p)&&!grant.allowed_paths.some(g=>matches(p,g)))throw new Error('Unadmitted source path '+p);
  for(const [p,f] of originals){if(!names.includes(p))throw new Error('Deleted original source '+p);if(!grant.allowed_paths.some(g=>matches(p,g))&&sha(fs.readFileSync(join(root,p)))!==f.sha256)throw new Error('Immutable predecessor changed '+p);}
  const history=JSON.parse(fs.readFileSync(join(root,'docs/evidence/ctrl003-completion-20260909/HISTORY_MANIFEST.json')));
  for(const item of Object.values(history))if(sha(fs.readFileSync(join(root,item.path)))!==item.sha256)throw new Error('Forward history changed');
  const repairHistory=JSON.parse(fs.readFileSync(join(root,'docs/evidence/ctrl003-completion-20260909/AUDIT_001_REPAIR_HISTORY.json')));
  for(const item of Object.values(repairHistory))if(sha(fs.readFileSync(join(root,item.path)))!==item.sha256)throw new Error('Rejected candidate evidence history changed');
  const runtimeHistory=JSON.parse(fs.readFileSync(join(root,'docs/evidence/ctrl003-completion-20260909/RUNTIME_001_REPAIR_HISTORY.json')));
  for(const item of Object.values(runtimeHistory))if(sha(fs.readFileSync(join(root,item.path)))!==item.sha256)throw new Error('Failed runtime evidence history changed');
  if(sha(fs.readFileSync(join(root,'docs/evidence/ctrl003-completion-20260909/RETURNED_RELEASE.txt')))!==grant.source_release_raw_sha256)throw new Error('Founder return mismatch');
  return grant;
}
