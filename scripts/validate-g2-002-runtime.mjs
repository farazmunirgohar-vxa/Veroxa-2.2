import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateRuntimeSource} from '../ci/regressions/g2-002-runtime-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = validateRuntimeSource(root);
process.stdout.write(`g2-002-runtime-source-ok source=${result.source.files} tree=${result.source.tree} manifest=${result.source.manifest} candidate=${result.candidate.files} tree=${result.candidate.tree} manifest=${result.candidate.manifest_sha256}\n`);
