import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource} from '../ci/regressions/g2-003-runtime-carrier-contract.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.stdout.write(`${JSON.stringify(validateCarrierSource(root))}\n`);
