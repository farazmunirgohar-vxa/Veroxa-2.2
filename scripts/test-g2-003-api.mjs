import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateSource} from '../ci/regressions/g2-003-runtime-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const BINDING_CONTRACT_NORMALIZED_SHA = '4af1043185d67041e05f173f255e3244286249f70820f6f17313c626feac924d';
const BINDING_SOURCE_TEST_RAW_SHA = '897ddb10369c8e6861d81be6552e87dfb2f72ccf1f819bb70eb41dc15d34afa6';
const BINDING_SOURCE_TEST_BYTES = 28306;
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const normalizeBindings=source=>source
  .replace(/^(const BINDING_[A-Z0-9_]+_SHA = ')[0-9a-f]{64}(';)$/gm,'$1'+'0'.repeat(64)+'$2')
  .replace(/^(const BINDING_[A-Z0-9_]+_BYTES = )\d+(;)$/gm,'$10$2');
const sameStat=(a,b)=>a.dev===b.dev && a.ino===b.ino && a.mode===b.mode && a.size===b.size
  && a.mtimeNs===b.mtimeNs && a.ctimeNs===b.ctimeNs;
function openExact(name,{bytes,sha256:expected,normalized=false}) {
  const absolute=path.join(root,name), before=fs.lstatSync(absolute,{bigint:true});
  if(!before.isFile() || before.isSymbolicLink() || Number(before.mode&0o777n)!==0o644
    || fs.realpathSync.native(absolute)!==absolute) throw Error(`G2_003_API_PATH:${name}`);
  const fd=fs.openSync(absolute,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  const first=fs.fstatSync(fd,{bigint:true}), data=fs.readFileSync(fd), second=fs.fstatSync(fd,{bigint:true});
  if(!sameStat(before,first) || !sameStat(first,second)
    || (bytes!==undefined && data.length!==bytes)
    || sha256(normalized?normalizeBindings(data.toString('utf8')):data)!==expected) {
    fs.closeSync(fd); throw Error(`G2_003_API_BINDING:${name}`);
  }
  return {fd,absolute,stat:first,data};
}
function recheck(item) {
  const now=fs.lstatSync(item.absolute,{bigint:true}), fd=fs.fstatSync(item.fd,{bigint:true});
  if(now.isSymbolicLink() || !now.isFile() || !sameStat(item.stat,now) || !sameStat(item.stat,fd)
    || fs.realpathSync.native(item.absolute)!==item.absolute
    || sha256(fs.readFileSync(item.absolute))!==sha256(item.data)) throw Error('G2_003_API_TOCTOU');
}
if(process.argv.length!==2) throw Error('G2_003_API_ARGS');
const argv=path.resolve(process.argv[1]);
if(fs.lstatSync(argv).isSymbolicLink() || argv!==fileURLToPath(import.meta.url)
  || fs.realpathSync.native(argv)!==argv) throw Error('G2_003_API_SYMLINK');
validateSource(root);
const tests=openExact('ci/regressions/g2-003-runtime-source-tests.mjs',
  {bytes:BINDING_SOURCE_TEST_BYTES,sha256:BINDING_SOURCE_TEST_RAW_SHA});
const contract=openExact('ci/regressions/g2-003-runtime-source-contract.mjs',
  {sha256:BINDING_CONTRACT_NORMALIZED_SHA,normalized:true});
try {
  validateSource(root); recheck(tests); recheck(contract);
  const childEnv={...process.env,NODE_OPTIONS:'',G2_003_API_CHILD:'1'};
  delete childEnv.NODE_TEST_CONTEXT;
  const child=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-timeout=30000',
    'ci/regressions/g2-003-runtime-source-tests.mjs'],
    {cwd:root,encoding:'utf8',env:childEnv,timeout:180000});
  recheck(tests); recheck(contract);
  if(child.error) throw child.error;
  if(child.status!==0) {
    process.stdout.write(child.stdout); process.stderr.write(child.stderr);
    process.exit(child.status??1);
  }
  const summary=Object.fromEntries([...child.stdout.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$/gm)]
    .map(match=>[match[1],Number(match[2])]));
  if(summary.tests!==27 || summary.pass!==27 || summary.fail!==0 || summary.cancelled!==0
    || summary.skipped!==0 || summary.todo!==0) throw Error('G2_003_API_SUBSTANTIVE_TAP');
  validateSource(root); recheck(tests); recheck(contract);
  process.stdout.write(child.stdout); process.stderr.write(child.stderr);
} finally { fs.closeSync(tests.fd); fs.closeSync(contract.fd); }
