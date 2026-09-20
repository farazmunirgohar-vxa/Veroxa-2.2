import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/ctrl005-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const run=(args,label)=>{
  const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:120000});
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  if(r.status!==0)throw Error(`${label} failed with status ${r.status}`);
};

const result=validateSource(root);
for(const file of [
  'ci/regressions/ctrl005-source-contract.mjs','ci/regressions/ctrl005-tests.mjs',
  'scripts/test-ctrl005-postgres.mjs','scripts/validate-ctrl005.mjs'
])run(['--check',file],`syntax ${file}`);
run(['--test','ci/regressions/ctrl005-tests.mjs'],'CTRL005 adversarial source suite');
run(['--test','tests/build-os/execution-evidence.test.mjs'],'accepted execution-evidence regression');
run(['scripts/test-ctrl005-postgres.mjs','--self-test-target-safety'],'CTRL005 runner guard');
process.stdout.write(`ctrl005-static-ok candidate=${result.candidate.count} files bytes=${result.candidate.bytes} manifest=${result.candidate.manifest_sha256} immutable=${result.aggregate.count}/${result.aggregate.sha256}\n`);
