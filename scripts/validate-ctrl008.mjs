import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/ctrl008-source-contract.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const result=validateSource(root);
process.stdout.write(`ctrl008-source-ok files=${result.candidate.files} bytes=${result.candidate.bytes} manifest=${result.candidate.manifest_sha256} identity=${result.candidate.identity_sha256} baseline=${result.baseline.files}/${result.baseline.files}\n`);

