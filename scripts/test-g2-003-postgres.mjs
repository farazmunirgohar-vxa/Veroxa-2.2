import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {SOURCE_ONLY_SERVER_IDENTITY_REQUIRED,requireIndependentServerIdentity} from '../product-os/tenant/postgres-resolvers.mjs';
import {validateSource} from '../ci/regressions/g2-003-runtime-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const MIGRATION={path:'supabase/migrations/20260928190000_g2_003_truth_ledger.sql',bytes:11425,
  sha256:'93bb1f08e938b12ceb117222e706541be91a2c88f03b415952ef4ab96f1e52d5'};
const PROOF={path:'supabase/tests/g2_003_truth_ledger.sql',bytes:8652,
  sha256:'e56818dcd8f081a36ff25c2e6911002cd103dbd88a32a59296e08be826fafe28'};
const BINDING_CONTRACT_NORMALIZED_SHA = '4af1043185d67041e05f173f255e3244286249f70820f6f17313c626feac924d';
const BINDING_SOURCE_TEST_RAW_SHA = '897ddb10369c8e6861d81be6552e87dfb2f72ccf1f819bb70eb41dc15d34afa6';
const BINDING_API_RAW_SHA = '87dd0813bb1227923dbbe3bcef4a0ad9eda561ddd0cd4bc2402f1bd21067793e';
const BINDING_SOURCE_TEST_BYTES = 28306;
const BINDING_API_BYTES = 3931;
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const normalizeBindings=source=>source
  .replace(/^(const BINDING_[A-Z0-9_]+_SHA = ')[0-9a-f]{64}(';)$/gm,'$1'+'0'.repeat(64)+'$2')
  .replace(/^(const BINDING_[A-Z0-9_]+_BYTES = )\d+(;)$/gm,'$10$2');
const sameStat=(a,b)=>a.dev===b.dev && a.ino===b.ino && a.mode===b.mode && a.size===b.size
  && a.mtimeNs===b.mtimeNs && a.ctimeNs===b.ctimeNs;
function readSnapshot(fd,size,name) {
  if(size>BigInt(Number.MAX_SAFE_INTEGER)) throw Error(`G2_003_ENTRY_SIZE:${name}`);
  const data=Buffer.alloc(Number(size));
  const read=fs.readSync(fd,data,0,data.length,0);
  if(read!==data.length) throw Error(`G2_003_ENTRY_RACE:${name}`);
  return data;
}

function exactRegular(name,expected,{normalized=false}={}) {
  const absolute=path.join(root,name), before=fs.lstatSync(absolute,{bigint:true});
  if(!before.isFile() || before.isSymbolicLink() || Number(before.mode&0o777n)!==0o644
    || fs.realpathSync.native(absolute)!==absolute) throw Error(`G2_003_ENTRY_PATH:${name}`);
  const fd=fs.openSync(absolute,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try {
    const first=fs.fstatSync(fd,{bigint:true}), bytes=readSnapshot(fd,first.size,name);
    const second=fs.fstatSync(fd,{bigint:true});
    if(!sameStat(before,first) || !sameStat(first,second) || BigInt(bytes.length)!==first.size)
      throw Error(`G2_003_ENTRY_RACE:${name}`);
    const digest=sha256(normalized?normalizeBindings(bytes.toString('utf8')):bytes);
    if(expected.bytes!==undefined && bytes.length!==expected.bytes) throw Error(`G2_003_ENTRY_SIZE:${name}`);
    if(digest!==expected.sha256) throw Error(`G2_003_ENTRY_DIGEST:${name}`);
    const after=fs.lstatSync(absolute,{bigint:true});
    if(!sameStat(first,after)) throw Error(`G2_003_ENTRY_SWAP:${name}`);
    return {name,absolute,fd,stat:first,bytes};
  } catch(error) { fs.closeSync(fd); throw error; }
}
function recheckEntry(item) {
  const pathStat=fs.lstatSync(item.absolute,{bigint:true});
  const fdStat=fs.fstatSync(item.fd,{bigint:true});
  if(pathStat.isSymbolicLink() || !pathStat.isFile() || !sameStat(item.stat,pathStat)
    || !sameStat(item.stat,fdStat) || fs.realpathSync.native(item.absolute)!==item.absolute
    || sha256(readSnapshot(item.fd,item.stat.size,item.name))!==sha256(item.bytes))
    throw Error(`G2_003_ENTRY_FINAL_RACE:${item.name}`);
}
export function validateMigrationSemanticsForMutant(source) {
  if(typeof source!=='string') throw Error('G2_003_MIGRATION_TYPE');
  for(const term of ['create schema veroxa_truth','create table veroxa_truth.ledger_head',
    'create table veroxa_truth.evidence_events','force row level security','security definer',
    'set search_path = pg_catalog, veroxa_truth, veroxa_tenant','owner to postgres','revoke all'])
    if(!source.toLowerCase().includes(term)) throw Error(`G2_003_MIGRATION_SEMANTIC:${term}`);
  return true;
}
export function validateProofSemanticsForMutant(source) {
  if(typeof source!=='string' || !source.startsWith('\\set ON_ERROR_STOP on\nbegin;')
    || !source.endsWith('rollback;\n')) throw Error('G2_003_PROOF_TRANSACTION');
  for(const term of ['alpha_cross_read','beta_cross_read','alpha_cross_append','beta_cross_append',
    'direct_dml_allowed','replay_allowed','source_digest_mismatch_allowed','history_or_revision_lost'])
    if(!source.includes(term)) throw Error(`G2_003_PROOF_SEMANTIC:${term}`);
  return true;
}
export function validateMigrationSource(source) {
  const bytes=Buffer.from(source,'utf8');
  if(bytes.length!==MIGRATION.bytes || sha256(bytes)!==MIGRATION.sha256)
    throw Error('G2_003_MIGRATION_IMMUTABLE_ORACLE');
  return validateMigrationSemanticsForMutant(source);
}
export function validateProofSource(source) {
  const bytes=Buffer.from(source,'utf8');
  if(bytes.length!==PROOF.bytes || sha256(bytes)!==PROOF.sha256)
    throw Error('G2_003_PROOF_IMMUTABLE_ORACLE');
  return validateProofSemanticsForMutant(source);
}
function verifyEntryBundle() {
  const entries=[];
  try {
    const migration=exactRegular(MIGRATION.path,MIGRATION); entries.push(migration);
    const proof=exactRegular(PROOF.path,PROOF); entries.push(proof);
    entries.push(exactRegular('ci/regressions/g2-003-runtime-source-contract.mjs',
      {sha256:BINDING_CONTRACT_NORMALIZED_SHA},{normalized:true}));
    entries.push(exactRegular('ci/regressions/g2-003-runtime-source-tests.mjs',
      {bytes:BINDING_SOURCE_TEST_BYTES,sha256:BINDING_SOURCE_TEST_RAW_SHA}));
    entries.push(exactRegular('scripts/test-g2-003-api.mjs',
      {bytes:BINDING_API_BYTES,sha256:BINDING_API_RAW_SHA}));
    validateMigrationSource(migration.bytes.toString('utf8'));
    validateProofSource(proof.bytes.toString('utf8'));
    return entries;
  } catch(error) {
    for(const entry of entries) try { fs.closeSync(entry.fd); } catch {}
    throw error;
  }
}
export function main() {
  if(process.argv.length>2 || ['PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','DATABASE_URL','SUPABASE_URL']
    .some(key=>Object.hasOwn(process.env,key))) throw Error(SOURCE_ONLY_SERVER_IDENTITY_REQUIRED);
  const entries=verifyEntryBundle();
  try {
    validateSource(root);
    try { requireIndependentServerIdentity(); } catch(error) {
      if(error.code!==SOURCE_ONLY_SERVER_IDENTITY_REQUIRED) throw error;
      for(const entry of entries) recheckEntry(entry);
      validateSource(root);
      process.stdout.write('{"source_only":true,"sql_test_ready":true,"postgres_executed":false}\n');
      return;
    }
    throw Error('UNEXPECTED_RUNTIME_AUTHORITY');
  } finally { for(const entry of entries) try { fs.closeSync(entry.fd); } catch {} }
}
const argv=process.argv[1]&&path.resolve(process.argv[1]);
if(argv && fs.realpathSync.native(argv)===fs.realpathSync.native(fileURLToPath(import.meta.url))) {
  if(fs.lstatSync(argv).isSymbolicLink() || argv!==fileURLToPath(import.meta.url)) throw Error('G2_003_DIRECT_SYMLINK');
  main();
}
