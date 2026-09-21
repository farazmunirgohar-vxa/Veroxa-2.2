import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BASELINE,validateSource} from '../ci/regressions/ctrl006-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const run=(args,label)=>{
  const result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:120000});
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
  if(result.status!==0)throw Error(`${label} failed with status ${result.status}`);
};
const result=validateSource(root);
for(const file of ['ci/regressions/ctrl006-source-contract.mjs','ci/regressions/ctrl006-tests.mjs',
  'scripts/test-ctrl006-postgres.mjs','scripts/validate-ctrl006.mjs'])run(['--check',file],`syntax ${file}`);
run(['--test','ci/regressions/ctrl006-tests.mjs'],'CTRL006 adversarial source suite');
run(['--test','tests/build-os/execution-evidence.test.mjs'],'accepted execution-evidence regression');
run(['scripts/test-ctrl006-postgres.mjs','--self-test-target-safety'],'CTRL006 runner guard');
process.stdout.write(`ctrl006-static-ok candidate=${result.candidate.files} files bytes=${result.candidate.bytes} manifest=${result.candidate.manifest_sha256} identity=${result.candidate.identity_sha256} baseline=${result.baseline.length}/${BASELINE.files}\n`);
