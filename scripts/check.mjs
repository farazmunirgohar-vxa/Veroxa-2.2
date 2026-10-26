#!/usr/bin/env node
// Local-only fail-closed checks. No deployment, installation, migration, or retry.
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = path.join(root, 'sites/private-technical-demo');
const node = process.execPath;
const python = process.env.PYTHON || 'python3';
const siteTests = ['team-package-local-wiring-tests', 'team-package-tests', 'owner-media-attachment-tests', 'owner-media-attachment-page-tests', 'local-contract-tests', 'reviewer-regressions', 'reviewer-extra-regressions',
  'hosted-preview-tests', 'media-access-tests', 'media-rights-tests', 'onboarding-draft-tests', 'onboarding-page-tests', 'owner-request-tests', 'owner-request-client-tests', 'owner-local-wiring-tests', 'incoming-body-tests', 'team-request-tests', 'team-request-page-tests', 'media-comparison-tests', 'team-media-comparison-tests', 'media-comparison-page-tests', 'reason-entry-tests', 'interface-revision-tests', 'bounded-sample-tests', 'synthetic-codec-tests', 'retained-owner-team-entry-tests']
  .concat('team-package-decision-tests', 'retained-owner-team-package-entry-tests', 'retained-package-capability-tests', 'retained-package-capability-platform-profile-tests')
  .map(name => `ci/${name}.mjs`);
const helperTests = ['ci/regressions/bounded-response-donor-tests.mjs',
  'ci/regressions/bounded-response-hardening-tests.mjs'];
const retainedDemoTests = ['ci/release/retained-demo-runtime-tests.mjs',
  'ci/release/retained-demo-http-bridge-tests.mjs'];

export function checkPlan(mode) {
  if (!['fast', 'full'].includes(mode)) throw new Error('Usage: node scripts/check.mjs fast|full');
  const plan = [
    { name: 'Standalone helper and runner regressions', command: node,
      args: ['--test', ...helperTests, 'ci/ai/openai-draft-provider-tests.mjs', 'ci/workflow/check-runner-tests.mjs', ...retainedDemoTests], cwd: root },
    { name: 'Publication-gate regressions', command: python,
      args: ['-B', '-m', 'unittest', 'discover', '-s', 'ci/workflow', '-p', 'test_*.py'], cwd: root },
    { name: 'Pinned response-reader parity', command: node,
      args: ['scripts/package-response-reader.mjs', '--check'], cwd: site },
    { name: 'Site suites and internal codec checks', command: node,
      args: ['--test', ...siteTests, ...helperTests], cwd: site },
  ];
  if (mode === 'full') plan.push(
    { name: 'Full lint', command: node, args: ['node_modules/eslint/bin/eslint.js', '.',
      '--ignore-pattern', 'dist', '--ignore-pattern', '.next'], cwd: site },
    { name: 'TypeScript', command: node, args: ['node_modules/typescript/bin/tsc', '--noEmit'], cwd: site },
    { name: 'One official build', command: node, args: ['scripts/run-framework.mjs', 'build'], cwd: site },
  );
  return plan;
}

export function runChecks(plan, runner = spawnSync, report = console.log) {
  for (const step of plan) {
    report(`CHECK: ${step.name}`);
    const result = runner(step.command, step.args, { cwd: step.cwd, stdio: 'inherit',
      shell: false, timeout: 300_000, killSignal: 'SIGTERM' });
    if (result.error || result.signal || result.status !== 0) {
      report(`BLOCKED: ${step.name}; ${result.error?.message || result.signal || `exit ${result.status}`}. Later steps were not run.`);
      return Number.isInteger(result.status) && result.status > 0 ? result.status : 1;
    }
    report(`PASS: ${step.name}`);
  }
  report('All requested local checks passed. No publication or hosted operation was performed.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node scripts/check.mjs fast|full');
    process.exitCode = runChecks(checkPlan(process.argv[2]));
  } catch (error) {
    console.error(`BLOCKED: ${error.message}`);
    process.exitCode = 1;
  }
}
