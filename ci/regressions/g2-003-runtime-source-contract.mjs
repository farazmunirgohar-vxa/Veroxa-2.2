import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inventory, treeFor, manifestJsonl} from './g2-003-source-contract.mjs';
export {inventory, treeFor, manifestJsonl} from './g2-003-source-contract.mjs';

export const RECONSTRUCTION = 'G2-003_REPAIR14_TEMPORAL_FLOOR';
export const PUBLISHED_PREDECESSOR_COMMIT = 'd45d25a2478439d27656b7f3565239bc763657eb';
export const PUBLISHED_PREDECESSOR_TREE = 'e0329727a485da4857d9989950e79b918d7a387b';
export const FROZEN_FILES = 461;
export const FROZEN_TREE = 'e172a849a44cf60d7a5d178ba7ea6ac872fdce38';
export const FROZEN_MANIFEST = '2220d1c34e6d801fdf84ba0195b389f2b38de708be02ee023c2a1b22ca2755e5';
export const MUTABLE = Object.freeze([
  'ci/regressions/g2-003-tests.mjs',
  'ci/regressions/g2-003-runtime-source-contract.mjs',
  'ci/regressions/g2-003-runtime-source-tests.mjs',
  'scripts/test-g2-003-api.mjs',
  'scripts/test-g2-003-postgres.mjs',
  'supabase/migrations/20260928190000_g2_003_truth_ledger.sql'
].sort());

const MIGRATION = Object.freeze({path:'supabase/migrations/20260928190000_g2_003_truth_ledger.sql',
  bytes:11432, sha256:'297196d3603cb304079c2e45fdbc683025fbc26608c291982757c18f6bba2fa2'});
const PROOF = Object.freeze({path:'supabase/tests/g2_003_truth_ledger.sql',
  bytes:8652, sha256:'e56818dcd8f081a36ff25c2e6911002cd103dbd88a32a59296e08be826fafe28'});
const BINDING_CONTRACT_NORMALIZED_SHA = '097aad570436a0798d16ddf825500dc321f2fa7eabb48888cef36cfa6bc90d51';
const BINDING_CORE_AUTHORITY_RAW_SHA = 'debf3dabf9e490ad91b93943c0684de6e41590dde7210849fadeb2f38e689d2a';
const BINDING_CORE_TEST_RAW_SHA = '066e18e6f92c5d948a513a8bc6669e5ab5bd918d8f563af0a9786f888ba1a06a';
const BINDING_SOURCE_TEST_RAW_SHA = 'de9c4c3895bbbce56b516714d969812c14b30e73684aca426882379b9f5ada13';
const BINDING_DIRECT_RAW_SHA = '23540e785f3e87a977d33bebbc540a7bc846e6e720819430583e960324217361';
const BINDING_API_RAW_SHA = '7300982b531391041ee5c6cd7fb0e990a5eb449829bef7e264d04578daee0ca3';
const BINDING_CORE_AUTHORITY_BYTES = 11375;
const BINDING_CORE_TEST_BYTES = 27549;
const BINDING_SOURCE_TEST_BYTES = 29073;
const BINDING_DIRECT_BYTES = 7367;
const BINDING_API_BYTES = 3931;

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const sha1 = value => crypto.createHash('sha1').update(value).digest('hex');
const sameStat = (a,b) => a.dev===b.dev && a.ino===b.ino && a.mode===b.mode && a.size===b.size
  && a.mtimeNs===b.mtimeNs && a.ctimeNs===b.ctimeNs;
const modeFor = stat => Number(stat.mode & 0o777n).toString(8);
const normalizeBindings = source => source
  .replace(/^(const BINDING_[A-Z0-9_]+_SHA = ')[0-9a-f]{64}(';)$/gm,'$1'+'0'.repeat(64)+'$2')
  .replace(/^(const BINDING_[A-Z0-9_]+_BYTES = )\d+(;)$/gm,'$10$2');
export const normalizedGuardDigest = source => sha256(normalizeBindings(source));

function openSnapshot(root, name) {
  const absolute=path.join(root,name);
  const canonicalRoot=fs.realpathSync.native(root);
  const parent=fs.realpathSync.native(path.dirname(absolute));
  if(parent!==path.dirname(path.join(canonicalRoot,name))) throw Error(`G2_003_PATH_PARENT:${name}`);
  const before=fs.lstatSync(absolute,{bigint:true});
  if(!before.isFile() || before.isSymbolicLink() || modeFor(before)!=='644') throw Error(`G2_003_PATH_MODE:${name}`);
  const fd=fs.openSync(absolute,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try {
    const first=fs.fstatSync(fd,{bigint:true});
    if(!first.isFile() || !sameStat(before,first)) throw Error(`G2_003_PATH_IDENTITY:${name}`);
    const bytes=fs.readFileSync(fd);
    const second=fs.fstatSync(fd,{bigint:true});
    if(!sameStat(first,second) || BigInt(bytes.length)!==first.size) throw Error(`G2_003_PATH_RACE:${name}`);
    if(fs.realpathSync.native(absolute)!==path.join(canonicalRoot,name)) throw Error(`G2_003_REALPATH:${name}`);
    return {name,absolute,fd,stat:first,bytes,row:{path:name,mode:'644',bytes:bytes.length,
      sha256:sha256(bytes),blob:sha1(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`),bytes]))}};
  } catch(error) { fs.closeSync(fd); throw error; }
}

function stableInventory(root) {
  const preliminary=inventory(root);
  const snapshots=[];
  try {
    for(const row of preliminary) snapshots.push(openSnapshot(root,row.path));
    const rows=snapshots.map(item=>item.row).sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path)));
    if(JSON.stringify(rows)!==JSON.stringify(preliminary)) throw Error('G2_003_INVENTORY_SNAPSHOT_RACE');
    return {rows,snapshots,byPath:new Map(snapshots.map(item=>[item.name,item]))};
  } catch(error) {
    for(const item of snapshots) try { fs.closeSync(item.fd); } catch {}
    throw error;
  }
}
function verifyExact(item, expected, code) {
  if(item.bytes.length!==expected.bytes || sha256(item.bytes)!==expected.sha256) throw Error(code);
}
function verifyBundle(byPath) {
  const coreAuthority=byPath.get('product-os/truth/authority.mjs');
  const coreTests=byPath.get('ci/regressions/g2-003-tests.mjs');
  const contract=byPath.get('ci/regressions/g2-003-runtime-source-contract.mjs');
  const tests=byPath.get('ci/regressions/g2-003-runtime-source-tests.mjs');
  const api=byPath.get('scripts/test-g2-003-api.mjs');
  const direct=byPath.get('scripts/test-g2-003-postgres.mjs');
  if(!coreAuthority || !coreTests || !contract || !tests || !api || !direct) throw Error('G2_003_BINDING_PATH');
  if(normalizedGuardDigest(contract.bytes.toString('utf8'))!==BINDING_CONTRACT_NORMALIZED_SHA)
    throw Error('G2_003_CONTRACT_NORMALIZED_DIGEST');
  for(const [item,bytes,digest,code] of [
    [coreAuthority,BINDING_CORE_AUTHORITY_BYTES,BINDING_CORE_AUTHORITY_RAW_SHA,'G2_003_CORE_AUTHORITY_BINDING'],
    [coreTests,BINDING_CORE_TEST_BYTES,BINDING_CORE_TEST_RAW_SHA,'G2_003_CORE_TEST_BINDING'],
    [tests,BINDING_SOURCE_TEST_BYTES,BINDING_SOURCE_TEST_RAW_SHA,'G2_003_SOURCE_TEST_BINDING'],
    [direct,BINDING_DIRECT_BYTES,BINDING_DIRECT_RAW_SHA,'G2_003_DIRECT_BINDING'],
    [api,BINDING_API_BYTES,BINDING_API_RAW_SHA,'G2_003_API_BINDING']])
    if(item.bytes.length!==bytes || sha256(item.bytes)!==digest) throw Error(code);
}

export function validateInventory(rows) {
  if(rows.length!==467 || new Set(rows.map(row=>row.path)).size!==467) throw Error('G2_003_RUNTIME_SCOPE');
  if(MUTABLE.some(name=>!rows.some(row=>row.path===name && row.mode==='644'))) throw Error('G2_003_RUNTIME_MODE');
  const frozen=rows.filter(row=>!MUTABLE.includes(row.path));
  if(frozen.length!==FROZEN_FILES || treeFor(frozen)!==FROZEN_TREE
    || sha256(manifestJsonl(frozen))!==FROZEN_MANIFEST) throw Error('G2_003_FROZEN_461');
  return Object.freeze({reconstruction:RECONSTRUCTION,
    published_predecessor:{commit:PUBLISHED_PREDECESSOR_COMMIT,files:467,tree:PUBLISHED_PREDECESSOR_TREE},
    frozen:{files:FROZEN_FILES,tree:FROZEN_TREE,manifest_sha256:FROZEN_MANIFEST},
    candidate:{files:467,tree:treeFor(rows),manifest_sha256:sha256(manifestJsonl(rows))}});
}
function finalRecheck(root,state) {
  const finalRows=inventory(root);
  if(JSON.stringify(finalRows)!==JSON.stringify(state.rows)) throw Error('G2_003_FINAL_INVENTORY_RACE');
  for(const item of state.snapshots) {
    const pathStat=fs.lstatSync(item.absolute,{bigint:true}), fdStat=fs.fstatSync(item.fd,{bigint:true});
    if(pathStat.isSymbolicLink() || !pathStat.isFile() || !sameStat(item.stat,pathStat)
      || !sameStat(item.stat,fdStat)) throw Error(`G2_003_FINAL_PATH_RACE:${item.name}`);
  }
}
function validateStable(root,beforeFinalCheck) {
  const state=stableInventory(root);
  try {
    verifyExact(state.byPath.get(MIGRATION.path),MIGRATION,'G2_003_MIGRATION_IMMUTABLE_ORACLE');
    verifyExact(state.byPath.get(PROOF.path),PROOF,'G2_003_PROOF_IMMUTABLE_ORACLE');
    const result=validateInventory(state.rows);
    verifyBundle(state.byPath);
    const migration=state.byPath.get(MIGRATION.path).bytes.toString('utf8');
    const proof=state.byPath.get(PROOF.path).bytes.toString('utf8');
    for(const term of ['force row level security','security definer','requested_revision','requested_source_digest',
      'jwt_subject','human_access_private','for update','revoke all',
      'v_now := floor(extract(epoch from statement_timestamp()))::bigint;'])
      if(!migration.includes(term)) throw Error(`G2_003_RUNTIME_SQL:${term}`);
    for(const term of ['set local role authenticated','alpha_cross_read','beta_cross_read','alpha_cross_append',
      'beta_cross_append','direct_dml_allowed','replay_allowed','source_digest_mismatch_allowed',
      'history_or_revision_lost','rollback;'])
      if(!proof.includes(term)) throw Error(`G2_003_RUNTIME_PROOF:${term}`);
    if(beforeFinalCheck) beforeFinalCheck();
    finalRecheck(root,state);
    return result;
  } finally { for(const item of state.snapshots) try { fs.closeSync(item.fd); } catch {} }
}
export function validateSource(root) { return validateStable(root,null); }
export function validateSourceRaceTest(root,beforeFinalCheck) {
  if(typeof beforeFinalCheck!=='function') throw Error('G2_003_RACE_TEST_HOOK');
  return validateStable(root,beforeFinalCheck);
}
