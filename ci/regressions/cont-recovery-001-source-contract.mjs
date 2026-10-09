import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import * as core from '../../build-os/pre-review-packet-validator.mjs';

const ALLOWED = [
  'build-os/pre-review-packet-validator-cli.mjs',
  'build-os/pre-review-packet-validator.mjs',
  'ci/regressions/cont-recovery-001-source-contract.mjs',
  'ci/regressions/pre-review-packet-validator-tests.mjs',
];

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function files(root, directory = root) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await files(root, path));
    else if (entry.isFile()) result.push(relative(root, path).split('\\').join('/'));
    else throw new Error(`non-regular source entry: ${path}`);
  }
  return result.sort((left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)));
}

const args = process.argv.slice(2);
const value = flag => {
  const index = args.indexOf(flag);
  assert.notEqual(index, -1, `missing ${flag}`);
  return args[index + 1];
};
const root = value('--source-root');
const manifestPath = value('--base-manifest');

const manifest = (await readFile(manifestPath, 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
assert.equal(manifest.length, 497);
const manifestByPath = new Map(manifest.map(row => [row.path, row]));
const actualPaths = await files(root);
assert.deepEqual(actualPaths.filter(path => !manifestByPath.has(path)), ALLOWED);
assert.equal(actualPaths.length, 501);

for (const row of manifest) {
  const path = join(root, row.path);
  const bytes = await readFile(path);
  const metadata = await stat(path);
  assert.equal(bytes.length, row.bytes, row.path);
  assert.equal(sha256(bytes), row.sha256, row.path);
  assert.equal((metadata.mode & 0o777).toString(8), row.mode, row.path);
}
for (const path of ALLOWED) {
  const metadata = await stat(join(root, path));
  assert.equal((metadata.mode & 0o777).toString(8), '644', path);
}

assert.deepEqual(Object.keys(core).sort(), ['planRecoveryWake', 'validatePreReviewPacket']);
const coreSource = await readFile(join(root, 'build-os/pre-review-packet-validator.mjs'), 'utf8');
const cliSource = await readFile(join(root, 'build-os/pre-review-packet-validator-cli.mjs'), 'utf8');
const testSource = await readFile(join(root, 'ci/regressions/pre-review-packet-validator-tests.mjs'), 'utf8');
assert.equal((coreSource.match(/\bexport\s+function\s+/g) ?? []).length, 2);
assert.equal(/\bexport\s/.test(cliSource), false);
assert.equal(/\bexport\s/.test(testSource), false);
assert.equal(/(?:writeFile|appendFile|createWriteStream|fetch\s*\(|https?:|child_process|\beval\s*\(|\bimport\s*\(|process\.env|Date\.now|Math\.random)/.test(cliSource), false);
assert.match(coreSource, /function closedSchemaFailure\(packet\)/);
assert.match(coreSource, /function isSha\(value\)/);
assert.match(testSource, /wrong-type candidate SHA/);
assert.match(testSource, /wrong-type root-entry SHA/);
assert.match(testSource, /synthetic\.bin/);
assert.match(testSource, /wrong-type runtime SHA/);
assert.match(coreSource, /UNKNOWN_OR_MISSING_NESTED_KEY/);
assert.match(coreSource, /INVALID_FINAL_TASK_STATE/);
assert.match(coreSource, /INCOMPLETE_FINAL_ARTIFACT_LIFECYCLE/);
assert.match(coreSource, /INCOMPLETE_RECORDED_SUCCESSOR/);
assert.match(coreSource, /INVALID_BUDGET_SCALAR/);
assert.match(coreSource, /MAX_WAKE_NO_ADVANCEMENT = 1000000/);
assert.match(coreSource, /MAX_COLLECTION_ITEMS = 4096/);
assert.match(coreSource, /MAX_STRING_BYTES = 4096/);
assert.match(coreSource, /MAX_CANONICAL_BYTES = 1048576/);
assert.match(coreSource, /MAX_BOUND_BYTES = 1073741824/);
assert.match(testSource, /nested missing key/);
assert.match(testSource, /nested unknown key/);
assert.match(testSource, /9223372036855188965n/);
assert.match(testSource, /repair_regressions_executed/);

process.stdout.write(JSON.stringify({
  schema: 'CONT-RECOVERY-001-SOURCE-CONTRACT/v1',
  base_files_verified: 497,
  admitted_new_paths: ALLOWED,
  exports: Object.keys(core).sort(),
  result: 'PASS',
}));
