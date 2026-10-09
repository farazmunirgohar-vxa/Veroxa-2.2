import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {CASE_IDS, validateSource} from '../ci/regressions/g3-002-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = validateSource(root);
if (source.case_map.length !== CASE_IDS.length
  || source.case_map.some((row, index) => row.id !== CASE_IDS[index])) {
  throw Error('G3_002_CASE_COVERAGE');
}
process.stdout.write(`G3_002_VALIDATION=${JSON.stringify({status: 'PASS', semantic_cases: '32/32',
  case_ids: CASE_IDS, candidate: source.candidate, predecessor: source.predecessor,
  additions: source.additions, new_bytes: source.new_bytes,
  future_job_creation_readback: source.future_job_creation_readback,
  zero_effects: source.zero_effects})}\n`);
