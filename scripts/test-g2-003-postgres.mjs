import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SOURCE_ONLY_SERVER_IDENTITY_REQUIRED, requireIndependentServerIdentity} from '../product-os/tenant/postgres-resolvers.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sql=fs.readFileSync(path.join(root,'supabase/tests/g2_003_truth_ledger.sql'),'utf8');
for(const term of ['set local role authenticated','alpha_cross_read','beta_cross_read',
  'alpha_cross_append','beta_cross_append','direct_dml_allowed','replay_allowed',
  'source_digest_mismatch_allowed','history_or_revision_lost','rollback;']) {
  if(!sql.includes(term)) throw Error(`SQL_PROOF_MISSING:${term}`);
}
if(process.argv.length>2 || ['PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','DATABASE_URL','SUPABASE_URL']
  .some(key=>Object.hasOwn(process.env,key))) throw Error(SOURCE_ONLY_SERVER_IDENTITY_REQUIRED);
try {requireIndependentServerIdentity();} catch(error) {
  if(error.code!==SOURCE_ONLY_SERVER_IDENTITY_REQUIRED) throw error;
  process.stdout.write(`${JSON.stringify({source_only:true,sql_test_ready:true,postgres_executed:false})}\n`);
  process.exit(0);
}
throw Error('UNEXPECTED_RUNTIME_AUTHORITY');
