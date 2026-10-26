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

test('both check modes schedule pure retained-demo suites once at the root and exclude native HTTP', () => {
  const pureSuites = ['ci/release/retained-demo-runtime-tests.mjs',
    'ci/release/retained-demo-http-bridge-tests.mjs'];
  for (const mode of ['fast', 'full']) {
    const scheduled = checkPlan(mode);
    const rootStep = scheduled.find(step => step.name === 'Standalone helper and runner regressions');
    assert.ok(rootStep, `${mode}: root regressions remain scheduled`);
    assert.equal(rootStep.args[0], '--test');
    const calls = [];
    assert.equal(runChecks(scheduled, (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd }); return { status: 0 };
    }, () => {}), 0);
    assert.equal(calls.length, scheduled.length);
    for (const suite of pureSuites) {
      const occurrences = calls.flatMap(call => call.args.filter(arg => arg === suite)
        .map(() => call));
      assert.equal(occurrences.length, 1, `${mode}: ${suite} exactly once`);
      assert.equal(occurrences[0].cwd, rootStep.cwd, `${mode}: ${suite} uses the root cwd`);
      assert.ok(rootStep.args.includes(suite));
    }
    assert.ok(calls.every(call => call.args.every(arg =>
      !arg.includes('retained-demo-native-http-tests'))), `${mode}: native listener suite is separately admitted`);
    const siteStep = scheduled.find(step => step.name === 'Site suites and internal codec checks');
    assert.ok(siteStep);
    assert.notEqual(siteStep.cwd, rootStep.cwd);
    assert.ok(siteStep.args.every(arg => !arg.startsWith('ci/release/')),
      `${mode}: root-only suites never enter Site-relative helper paths`);
    const packageSuite = 'ci/retained-owner-team-package-entry-tests.mjs';
    const packageCalls = calls.flatMap(call => call.args.filter(arg => arg === packageSuite)
      .map(() => call));
    assert.equal(packageCalls.length, 1, `${mode}: pure package suite exactly once`);
    assert.equal(packageCalls[0].cwd, siteStep.cwd, `${mode}: package suite uses Site cwd`);
    assert.ok(siteStep.args.includes(packageSuite));
    const capabilitySuite = 'ci/retained-package-capability-tests.mjs';
    const capabilityCalls = calls.flatMap(call => call.args.filter(arg => arg === capabilitySuite)
      .map(() => call));
    assert.equal(capabilityCalls.length, 1, `${mode}: pure capability suite exactly once`);
    assert.equal(capabilityCalls[0].cwd, siteStep.cwd, `${mode}: capability suite uses Site cwd`);
    assert.ok(siteStep.args.includes(capabilitySuite));
    const profileSuite = 'ci/retained-package-capability-platform-profile-tests.mjs';
    const profileCalls = calls.flatMap(call => call.args.filter(arg => arg === profileSuite).map(() => call));
    assert.equal(profileCalls.length, 1, `${mode}: pure profile suite exactly once`);
    assert.equal(profileCalls[0].cwd, siteStep.cwd, `${mode}: profile suite uses Site cwd`);
    assert.ok(siteStep.args.includes(profileSuite));
    for (const excluded of ['retained-package-capability-worker.mjs', 'retained-demo-native-http',
      'retained-owner-team-native-http', 'retained-owner-team-package-native-http']) {
      assert.ok(calls.every(call => call.args.every(arg => !arg.includes(excluded))),
        `${mode}: ${excluded} stays separately admitted`);
    }
    assert.ok(calls.every(call => call.args.every(arg =>
      !arg.includes('retained-owner-team-native-http'))), `${mode}: native Owner/Team HTTP stays separately admitted`);
  }
});

test('failure in the root step containing pure retained-demo suites blocks every later check', () => {
  for (const mode of ['fast', 'full']) {
    const calls = [], logs = [];
    const result = runChecks(checkPlan(mode), (_command, args, options) => {
      calls.push({ args, cwd: options.cwd });
      assert.ok(args.includes('ci/release/retained-demo-runtime-tests.mjs'));
      assert.ok(args.includes('ci/release/retained-demo-http-bridge-tests.mjs'));
      return { status: 23 };
    }, line => logs.push(line));
    assert.equal(result, 23);
    assert.equal(calls.length, 1, `${mode}: no later suite, lint, type check or build after failure`);
    assert.match(logs.at(-1), /BLOCKED: Standalone helper and runner regressions; exit 23/);
    assert.doesNotMatch(logs.join('\n'), /All requested local checks passed|CHECK: Publication-gate|CHECK: One official build/);
  }
});

test('both modes register technical decision persistence once without activating its API',()=>{
 for(const mode of ['fast','full']){
  const plan=checkPlan(mode),site=plan.find(x=>x.name==='Site suites and internal codec checks');
  assert.equal(plan.flatMap(x=>x.args).filter(x=>x==='ci/team-package-decision-tests.mjs').length,1);
  assert.ok(site.args.includes('ci/team-package-decision-tests.mjs'));
  assert.ok(plan.every(x=>x.args.every(arg=>!arg.includes('team-package-decision-surface.mjs'))));
 }
});
