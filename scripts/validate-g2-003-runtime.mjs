import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/g2-003-runtime-source-contract.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.stdout.write(`${JSON.stringify(validateSource(root))}\n`);
