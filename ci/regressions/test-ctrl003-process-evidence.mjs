import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProcessEvidence } from '../../scripts/test-ctrl003-postgres.mjs';

const directory = process.env.CTRL003_PROCESS_EVIDENCE_TEST_DIR
  ?? mkdtempSync(join(tmpdir(), 'ctrl003-output-tests-'));
const capture = createProcessEvidence(directory);
console.log(`Retained subprocess regression evidence: ${capture.root}`);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const checkEvidence = (result, out, err, complete = true) => {
  const meta = JSON.parse(readFileSync(result.evidence, 'utf8'));
  assert.deepEqual(readFileSync(meta.stdout_path), out);
  assert.deepEqual(readFileSync(meta.stderr_path), err);
  assert.equal(meta.stdout_bytes, out.length);
  assert.equal(meta.stderr_bytes, err.length);
  assert.equal(meta.stdout_sha256, digest(out));
  assert.equal(meta.stderr_sha256, digest(err));
  assert.equal(meta.capture_complete, complete);
  assert.equal(result.captureComplete, complete);
  assert.equal(meta.state, 'CLOSED');
  assert.equal(meta.exit_status, result.status);
  return meta;
};
for (const method of ['runSync', 'runAsync']) {
  test(`${method}: more than 4 MiB on each stream stays byte-exact`, async () => {
    const size = 5 * 1024 * 1024 + 137;
    const result = await capture[method](process.execPath, ['-e', `
      const fs = require('node:fs');
      fs.writeFileSync(1, Buffer.alloc(${size}, 0x61));
      fs.writeFileSync(2, Buffer.alloc(${size}, 0x62));
    `], { timeout: 5000 });
    assert.equal(result.status, 0);
    checkEvidence(result, Buffer.alloc(size, 0x61), Buffer.alloc(size, 0x62));
  });
  test(`${method}: failed child retains both streams and exact exit`, async () => {
    const result = await capture[method](process.execPath, ['-e', `
      require('node:fs').writeFileSync(1, Buffer.from([0,255,10]));
      require('node:fs').writeFileSync(2, 'SQL failure detail');
      process.exitCode = 7;
    `]);
    assert.equal(result.status, 7);
    checkEvidence(result, Buffer.from([0,255,10]), Buffer.from('SQL failure detail'));
  });
  test(`${method}: missing executable yields retained failure metadata`, async () => {
    const result = await capture[method](join(directory, 'executable-does-not-exist'), []);
    assert.equal(result.error.code, 'ENOENT');
    const meta = checkEvidence(result, Buffer.alloc(0), Buffer.alloc(0), false);
    assert.equal(meta.error.code, 'ENOENT');
  });
  test(`${method}: timeout retains partial bytes and never claims complete`, async () => {
    const result = await capture[method](process.execPath, ['-e', `
      require('node:fs').writeFileSync(1, 'before timeout');
      require('node:fs').writeFileSync(2, 'partial error');
      setInterval(() => {}, 1000);
    `], { timeout: 500 });
    assert.equal(result.error.code, 'ETIMEDOUT');
    assert.equal(result.signal, 'SIGKILL');
    checkEvidence(result, Buffer.from('before timeout'), Buffer.from('partial error'), false);
  });
}
test('split UTF-8 bytes survive individual writes and decode after closure', async () => {
  const result = await capture.runAsync(process.execPath, ['-e', `
    const fs = require('node:fs');
    const bytes = Buffer.from('é🧪終\\n');
    let i = 0;
    const timer = setInterval(() => {
      fs.writeSync(1, bytes.subarray(i, ++i));
      if (i === bytes.length) clearInterval(timer);
    }, 5);
  `]);
  checkEvidence(result, Buffer.from('é🧪終\n'), Buffer.alloc(0));
  assert.equal(result.stdout, 'é🧪終\n');
});
test('concurrent identical command labels and repeated calls have distinct evidence', async () => {
  const args = ['-e', "require('node:fs').writeFileSync(1, process.env.CASE_LABEL)"];
  const results = await Promise.all(['alpha', 'beta'].map((label) =>
    capture.runAsync(process.execPath, args, { env: { ...process.env, CASE_LABEL: label } })));
  const again = capture.runSync(process.execPath, args, { env: { ...process.env, CASE_LABEL: 'gamma' } });
  assert.equal(new Set([...results, again].map((r) => r.evidence)).size, 3);
  for (const [i, label] of ['alpha', 'beta', 'gamma'].entries()) {
    checkEvidence([...results, again][i], Buffer.from(label), Buffer.alloc(0));
  }
});
test('invalid spawn option is recorded without leaking an open capture', () => {
  const result = capture.runSync(process.execPath, [], { timeout: -1 });
  assert.equal(result.error.code, 'ERR_OUT_OF_RANGE');
  checkEvidence(result, Buffer.alloc(0), Buffer.alloc(0), false);
});
test('capture setup failure does not run the child', () => {
  assert.throws(() => createProcessEvidence(join(directory, readdirSync(directory)[0], 'metadata.json')));
});

test('importing the runner exposes capture only without database execution', () => {
  const runnerUrl = new URL('../../scripts/test-ctrl003-postgres.mjs', import.meta.url).href;
  const result = capture.runSync(process.execPath, ['--input-type=module', '-e',
    `const m = await import(${JSON.stringify(runnerUrl)}); if (typeof m.createProcessEvidence !== 'function') throw Error('missing helper'); console.log('IMPORT_ONLY_OK');`
  ], { env: { PATH: '/nonexistent', TEST_DATABASE_URL: 'invalid-database-url' } });
  assert.equal(result.status, 0);
  checkEvidence(result, Buffer.from('IMPORT_ONLY_OK\n'), Buffer.alloc(0));
});
