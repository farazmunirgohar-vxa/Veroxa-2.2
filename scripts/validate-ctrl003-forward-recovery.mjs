import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/ctrl003-forward-recovery-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const run=(args,label)=>{
  const result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:120000});
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
  if(result.status!==0)throw Error(`${label} failed with status ${result.status}`);
};
const result=validateSource(root);
for(const file of ['ci/regressions/ctrl003-forward-recovery-source-contract.mjs',
  'ci/regressions/ctrl003-forward-recovery-tests.mjs','scripts/validate-ctrl003-forward-recovery.mjs',
  'scripts/test-ctrl003-forward-recovery-postgres.mjs'])run(['--check',file],`syntax ${file}`);
run(['--test','ci/regressions/ctrl003-forward-recovery-tests.mjs'],'CTRL003F adversarial source suite');
run(['--test','tests/build-os/execution-evidence.test.mjs'],'accepted execution-evidence regressions');
run(['scripts/test-ctrl003-forward-recovery-postgres.mjs','--self-test-target-safety'],'CTRL003F runner guard');
process.stdout.write(`ctrl003f-static-ok candidate=${result.candidate.files} files bytes=${result.candidate.bytes} manifest=${result.candidate.manifest_sha256} identity=${result.candidate.identity_sha256}\n`);
