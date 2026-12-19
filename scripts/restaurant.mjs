#!/usr/bin/env node
// One entry point for a fresh clone. Work only in the local demo directory.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const cwd=fileURLToPath(new URL('../sites/private-technical-demo/',import.meta.url));
if (Number(process.versions.node.split('.')[0]) !== 24) {
  console.error('Use Node 24 and npm for this checkout.');
  process.exit(1);
}
function run(command,args) {
  const child = spawnSync(command,args,{cwd,
    // Windows .cmd requires a shell. Only the fixed npm commands below use it.
    shell:process.platform === 'win32' && command === 'npm.cmd',stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false',NEXT_TELEMETRY_DISABLED:'1'}});
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
if (!existsSync(cwd+'node_modules/.package-lock.json')) run(npm,['run','install:ci']);
run(npm,['run','build']);
run(process.execPath,['scripts/start-local.mjs',...process.argv.slice(2)]);
