import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const child=spawnSync(process.execPath,['--test','ci/regressions/g2-003-runtime-source-tests.mjs'],
  {cwd:root,encoding:'utf8',env:{...process.env,NODE_OPTIONS:''}});
process.stdout.write(child.stdout);
process.stderr.write(child.stderr);
process.exit(child.status??1);
