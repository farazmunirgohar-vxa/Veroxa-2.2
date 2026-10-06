import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/g3-001-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = validateSource(root);
process.stdout.write(`G3_001_VALIDATION=${JSON.stringify(result)}\n`);
