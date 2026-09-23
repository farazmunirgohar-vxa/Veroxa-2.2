import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/g2-001-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = validateSource(root);
process.stdout.write(`g2-001-source-ok base=${result.base.files}/${result.base.bytes} base_manifest=${result.base.manifest_sha256} base_identity=${result.base.identity_sha256} candidate=${result.candidate.files}/${result.candidate.bytes} candidate_manifest=${result.candidate.manifest_sha256} candidate_identity=${result.candidate.identity_sha256} additions=${result.additions.length}\n`);

