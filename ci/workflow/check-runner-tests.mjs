import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan, runChecks } from '../../scripts/check.mjs';
const plan = ['one', 'two', 'three'].map(name => ({ name, command: 'fixture', args: [], cwd: '.' }));
test('runs requested checks exactly once in order', () => {
  let calls = 0; const logs = [];
  assert.equal(runChecks(plan, () => { calls++; return { status: 0 }; }, text => logs.push(text)), 0);
  assert.equal(calls, 3); assert.match(logs.at(-1), /All requested local checks passed/);
});
for (const [name, result] of [['nonzero', { status: 7 }], ['signal', { status: null, signal: 'SIGTERM' }],
  ['launch error', { status: null, error: new Error('ENOENT') }], ['unknown', { status: null }],
  ['timeout', { status: null, error: new Error('ETIMEDOUT') }]]) {
  test(`${name} stops before later checks and cannot be masked by success`, () => {
    let calls = 0; const logs = [];
    assert.notEqual(runChecks(plan, () => (++calls === 2 ? result : { status: 0 }), text => logs.push(text)), 0);
    assert.equal(calls, 2); assert.doesNotMatch(logs.join('\n'), /All requested local checks passed|CHECK: three/);
  });
}
test('full is fast checks followed by lint, types, and one build', () => {
  const fast = checkPlan('fast'); const full = checkPlan('full');
  assert.deepEqual(full.slice(0, fast.length), fast);
  assert.equal(full.filter(step => step.args.includes('build')).length, 1);
  assert.deepEqual(full.slice(-3).map(step => step.name), ['Full lint', 'TypeScript', 'One official build']);
  assert.throws(() => checkPlan('deploy'), /Usage/);
});
test('commands use explicit working directories, no shell or automatic retries', () => {
  runChecks(plan, (_command, _args, options) => {
    assert.equal(options.shell, false); assert.equal(options.timeout, 300_000);
    assert.equal(options.cwd, '.'); return { status: 0 };
  }, () => {});
});
