import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/g2-004-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = validateSource(root);
process.stdout.write(`g2-004-source-ok predecessor=${result.predecessor.files} tree=${result.predecessor.tree} manifest=${result.predecessor.manifest_sha256} candidate=${result.candidate.files} tree=${result.candidate.tree} manifest=${result.candidate.manifest_sha256}\n`);

