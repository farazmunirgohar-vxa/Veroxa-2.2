import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource, CARRIER_PATHS} from '../ci/regressions/g2-002-runtime-carrier-contract.mjs';

export const REPOSITORY = 'farazmunirgohar-vxa/Veroxa-2.2';
export const REPOSITORY_ID = 1353041974;
export const ACTIVATION_PATH = '.g2-002-runtime-activation.json';
export const WORKFLOW_PATH = '.github/workflows/g2-002-runtime.yml';
export const BRANCH = 'runtime/g2-002-disposable-proof9-20260928';
export const REF = `refs/heads/${BRANCH}`;
export const IMAGE = 'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const CHECKOUT_SHA = '11bd71901bbe5b1630ceea73d27597364c9af683';
export const SETUP_NODE_SHA = '49933ea5288caeca8642d1e84afbd3f7d6820020';
export const NODE_VERSION = 'v24.19.0';
export const NODE_BYTES = 125989464;
export const NODE_SHA256 = 'bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12';
export const BASE_TREE = '2854f0564f7a30447f5a935c744fdf025397d511';
export const BASE_MANIFEST = '8843caab478951618f53cade045dda5437251f090d74b180f388c7a72a1f1fb4';
export const SOURCE_ONLY_SERVER_IDENTITY_REQUIRED = 'SOURCE_ONLY_SERVER_IDENTITY_REQUIRED';
export const PRE_SQL_SENTINEL = 'G2_002_TOKENLESS_OFFLINE_PRE_SQL_READY';
export const SQL_GROUP_LABELS = Object.freeze([
  'fresh-instance',
  'bootstrap',
  'migration',
  'proof',
  'post-proof-catalog-role-rls-readback',
  'cleanup'
]);
const ASSERTIONS_BY_GROUP = Object.freeze({
  'fresh-instance':Object.freeze(['fresh-instance']),
  'post-proof-catalog-role-rls-readback':Object.freeze(['post-proof-server-version','post-proof-exact-roles','post-proof-forced-rls','post-proof-policy-count']),
  cleanup:Object.freeze(['cleanup'])
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const canonical = value => {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return JSON.stringify(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  throw Error('G2_002_CANONICAL_TYPE');
};
const exactKeys = (value, keys, code) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || canonical(Object.keys(value).sort()) !== canonical([...keys].sort())) throw Error(code);
};
const hex = (value, count=64) => typeof value === 'string' && new RegExp(`^[0-9a-f]{${count}}$`).test(value);

// Docker inspect data reaches this boundary through JSON.parse. These checks reject
// reproducible non-JSON records (custom prototypes and accessors) without invoking
// accessors. JavaScript cannot reliably identify a transparent Proxy whose traps
// faithfully mirror a plain record, so proxy rejection is deliberately not claimed.
const plainOwnRecord = (value, code) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(code);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw Error(code);
  return value;
};

const ownData = (record, key, code) => {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw Error(code);
  return descriptor.value;
};

const plainOwnArray = (value, code) => {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) throw Error(code);
  const length = ownData(value, 'length', code);
  if (!Number.isSafeInteger(length) || length < 0) throw Error(code);
  return length;
};

const POSTGRES_REPOSITORY_ALIASES = Object.freeze(new Set([
  'postgres',
  'library/postgres',
  'docker.io/library/postgres',
  'index.docker.io/library/postgres'
]));

function parseDigest(value, code) {
  if (typeof value !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(value)) throw Error(code);
  return value;
}

function parseExpectedPostgresImage(value) {
  if (typeof value !== 'string' || (value.match(/@/g) ?? []).length !== 1) throw Error('G2_002_IMAGE_REFERENCE');
  const [nameTag, digestValue] = value.split('@');
  const separator = nameTag.lastIndexOf(':');
  if (separator < 1 || separator === nameTag.length - 1) throw Error('G2_002_IMAGE_REFERENCE');
  const repository = nameTag.slice(0, separator), tag = nameTag.slice(separator + 1);
  if (!POSTGRES_REPOSITORY_ALIASES.has(repository) || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag)) {
    throw Error('G2_002_IMAGE_REFERENCE');
  }
  return Object.freeze({digest:parseDigest(digestValue, 'G2_002_IMAGE_DIGEST'), repository:'postgres', tag});
}

function parsePostgresRepoDigest(value) {
  if (typeof value !== 'string' || (value.match(/@/g) ?? []).length !== 1) throw Error('G2_002_REPO_DIGEST');
  const [repository, digestValue] = value.split('@');
  if (!POSTGRES_REPOSITORY_ALIASES.has(repository)) throw Error('G2_002_REPO_DIGEST_REPOSITORY');
  return Object.freeze({digest:parseDigest(digestValue, 'G2_002_REPO_DIGEST_VALUE'), repository:'postgres'});
}

export function validateRuntimeImageIdentity(expectedContainerId, containerRecord, imageRecords) {
  if (!hex(expectedContainerId)) throw Error('G2_002_CONTAINER_STATE');
  const container = plainOwnRecord(containerRecord, 'G2_002_CONTAINER_STATE');
  const containerId = ownData(container, 'Id', 'G2_002_CONTAINER_STATE');
  const config = plainOwnRecord(ownData(container, 'Config', 'G2_002_CONTAINER_STATE'), 'G2_002_CONTAINER_STATE');
  const state = plainOwnRecord(ownData(container, 'State', 'G2_002_CONTAINER_STATE'), 'G2_002_CONTAINER_STATE');
  const health = plainOwnRecord(ownData(state, 'Health', 'G2_002_CONTAINER_STATE'), 'G2_002_CONTAINER_STATE');
  if (containerId !== expectedContainerId
      || ownData(config, 'Image', 'G2_002_CONTAINER_STATE') !== IMAGE
      || ownData(state, 'Running', 'G2_002_CONTAINER_STATE') !== true
      || ownData(health, 'Status', 'G2_002_CONTAINER_STATE') !== 'healthy') throw Error('G2_002_CONTAINER_STATE');

  if (plainOwnArray(imageRecords, 'G2_002_IMAGE_IDENTITY') !== 1) throw Error('G2_002_IMAGE_IDENTITY');
  const imageRecord = plainOwnRecord(ownData(imageRecords, '0', 'G2_002_IMAGE_IDENTITY'), 'G2_002_IMAGE_IDENTITY');
  const containerImage = ownData(container, 'Image', 'G2_002_IMAGE_IDENTITY');
  if (!/^sha256:[0-9a-f]{64}$/.test(containerImage)
      || ownData(imageRecord, 'Id', 'G2_002_IMAGE_IDENTITY') !== containerImage) throw Error('G2_002_IMAGE_IDENTITY');

  const expected = parseExpectedPostgresImage(IMAGE);
  const repoDigests = ownData(imageRecord, 'RepoDigests', 'G2_002_REPO_DIGESTS');
  const digestCount = plainOwnArray(repoDigests, 'G2_002_REPO_DIGESTS');
  if (digestCount < 1) throw Error('G2_002_REPO_DIGESTS');
  for (let index = 0; index < digestCount; index += 1) {
    const actual = parsePostgresRepoDigest(ownData(repoDigests, String(index), 'G2_002_REPO_DIGESTS'));
    if (actual.repository !== expected.repository || actual.digest !== expected.digest) throw Error('G2_002_REPO_DIGEST_MISMATCH');
  }
  return true;
}

export function verifiedCleanupIdentity(expectedContainerId, containerRecord, imageRecords) {
  validateRuntimeImageIdentity(expectedContainerId, containerRecord, imageRecords);
  return expectedContainerId;
}

export function validateAuthorityReadback(record) {
  exactKeys(record, ['schema','comment_manifest','comment_manifest_sha256'], 'G2_002_COMMENT_RECORD_KEYS');
  if (record.schema !== 'GITHUB_COMMENT_READBACK/v2') throw Error('G2_002_COMMENT_SCHEMA');
  const manifest = plainOwnRecord(record.comment_manifest, 'G2_002_COMMENT_MANIFEST');
  exactKeys(manifest, ['author_id','author_login','body_utf8_bytes','body_utf8_sha256','comment_id','conversation_kind',
    'conversation_number','created_at','html_url','node_id','repository_full_name','repository_id','updated_at'], 'G2_002_COMMENT_MANIFEST_KEYS');
  if (manifest.author_id !== 287048686 || manifest.author_login !== 'farazmunirgohar-vxa'
      || !Number.isSafeInteger(manifest.body_utf8_bytes) || manifest.body_utf8_bytes < 1 || manifest.body_utf8_bytes > 128*1024
      || !hex(manifest.body_utf8_sha256) || !Number.isSafeInteger(manifest.comment_id) || manifest.comment_id < 1
      || manifest.conversation_kind !== 'issue' || manifest.conversation_number !== 128
      || manifest.repository_full_name !== REPOSITORY || manifest.repository_id !== REPOSITORY_ID
      || typeof manifest.node_id !== 'string' || !/^IC_[A-Za-z0-9_-]+$/.test(manifest.node_id)
      || typeof manifest.created_at !== 'string' || manifest.created_at !== manifest.updated_at
      || !Number.isSafeInteger(Date.parse(manifest.created_at))
      || manifest.html_url !== `https://github.com/${REPOSITORY}/issues/128#issuecomment-${manifest.comment_id}`) {
    throw Error('G2_002_COMMENT_MANIFEST_MISMATCH');
  }
  if (record.comment_manifest_sha256 !== sha256(canonical(manifest))) throw Error('G2_002_COMMENT_MANIFEST_HASH');
  return manifest;
}

export function validateNativeRunContext(env) {
  const required = {
    CI:'true', GITHUB_ACTIONS:'true', RUNNER_ENVIRONMENT:'github-hosted', GITHUB_REPOSITORY:REPOSITORY,
    GITHUB_REF:REF, GITHUB_EVENT_NAME:'push', GITHUB_RUN_ATTEMPT:'1'
  };
  for (const [key,value] of Object.entries(required)) if (ownData(env,key,`G2_002_ENV:${key}`) !== value) throw Error(`G2_002_ENV:${key}`);
  for (const key of ['GITHUB_TOKEN','GH_TOKEN']) if (Object.hasOwn(env,key)) throw Error(`G2_002_FORBIDDEN_ENV:${key}`);
  const head = ownData(env,'GITHUB_SHA','G2_002_RUN_ENV');
  const runIdText = ownData(env,'GITHUB_RUN_ID','G2_002_RUN_ENV');
  const workflowRef = ownData(env,'GITHUB_WORKFLOW_REF','G2_002_RUN_ENV');
  const workflowSha = ownData(env,'GITHUB_WORKFLOW_SHA','G2_002_RUN_ENV');
  if (!hex(head,40) || !/^[1-9][0-9]*$/.test(runIdText) || !Number.isSafeInteger(Number(runIdText))
      || workflowRef !== `${REPOSITORY}/${WORKFLOW_PATH}@${REF}` || workflowSha !== head) throw Error('G2_002_RUN_ENV');
  const container = ownData(env,'G2_002_SERVICE_CONTAINER_ID','G2_002_CONTAINER_ID');
  if (!hex(container,64)) throw Error('G2_002_CONTAINER_ID');
  return Object.freeze({container,head,run_id:Number(runIdText),sentinel:PRE_SQL_SENTINEL});
}

export function validateActivation(value, now = Date.now()) {
  exactKeys(value, ['schema','repository','workflow','ref','carrier','authority','nonce','limits','image','actions','node','expires_at'], 'G2_002_ACTIVATION_KEYS');
  if (value.schema !== 'G2_002_DISPOSABLE_ACTIVATION/v1' || value.repository !== REPOSITORY
      || value.workflow !== WORKFLOW_PATH || value.ref !== REF || !hex(value.nonce)
      || !Number.isSafeInteger(Date.parse(value.expires_at)) || Date.parse(value.expires_at) <= now
      || Date.parse(value.expires_at) > now + 24*60*60*1000) throw Error('G2_002_ACTIVATION_HEADER');
  exactKeys(value.limits, ['runs','attempt'], 'G2_002_LIMIT_KEYS');
  if (value.limits.runs !== 1 || value.limits.attempt !== 1) throw Error('G2_002_LIMITS');
  exactKeys(value.image, ['reference'], 'G2_002_IMAGE_KEYS');
  if (value.image.reference !== IMAGE) throw Error('G2_002_IMAGE');
  exactKeys(value.actions, ['checkout','setup_node'], 'G2_002_ACTION_KEYS');
  if (value.actions.checkout !== CHECKOUT_SHA || value.actions.setup_node !== SETUP_NODE_SHA) throw Error('G2_002_ACTIONS');
  exactKeys(value.node, ['version','bytes','sha256','path_suffix'], 'G2_002_NODE_KEYS');
  if (value.node.version !== NODE_VERSION || value.node.bytes !== NODE_BYTES || value.node.sha256 !== NODE_SHA256
      || value.node.path_suffix !== '/node/24.19.0/x64/bin/node') throw Error('G2_002_NODE_BINDING');
  exactKeys(value.carrier, ['parent_commit','tree','manifest_sha256','files','base_tree','base_manifest_sha256','base_files','additions'], 'G2_002_CARRIER_KEYS');
  if (!hex(value.carrier.parent_commit,40) || !hex(value.carrier.tree,40) || !hex(value.carrier.manifest_sha256)
      || value.carrier.files !== 447 || value.carrier.base_tree !== BASE_TREE
      || value.carrier.base_manifest_sha256 !== BASE_MANIFEST || value.carrier.base_files !== 440
      || !Array.isArray(value.carrier.additions) || value.carrier.additions.length !== 7) throw Error('G2_002_CARRIER_BINDING');
  if (canonical(value.carrier.additions.map(item=>item.path).sort()) !== canonical([...CARRIER_PATHS].sort())) throw Error('G2_002_CARRIER_PATHS');
  for (const item of value.carrier.additions) {
    exactKeys(item, ['path','mode','bytes','sha256','blob'], 'G2_002_ADDITION_KEYS');
    if (item.mode !== '644' || !Number.isInteger(item.bytes) || item.bytes < 1 || !hex(item.sha256) || !hex(item.blob,40)) throw Error('G2_002_ADDITION_IDENTITY');
  }
  exactKeys(value.authority, ['issue','comment_readback'], 'G2_002_AUTHORITY_KEYS');
  if (value.authority.issue !== 128) throw Error('G2_002_AUTHORITY');
  validateAuthorityReadback(value.authority.comment_readback);
  const forbidden = ['marker_sha256','canonical_sha256','activation_head','envelope_sha256','external_envelope_sha256'];
  const visit = (v, key='') => {
    if (forbidden.includes(key)) throw Error('G2_002_SELF_IDENTITY');
    if (Array.isArray(v)) v.forEach(item=>visit(item));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k,item])=>visit(item,k));
  };
  visit(value);
  return true;
}

function rawCommand(binary, args, options={}) {
  const clean = {PATH:'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C',TZ:'UTC'};
  const limit=options.maxBuffer ?? 1024*1024;
  return snapshotProcessResult(spawnSync(binary, args, {cwd:root, env:clean, encoding:null,
    timeout:options.timeout ?? 15000,maxBuffer:limit,input:options.input}),`COMMAND_${path.basename(binary)}`,limit);
}

const trustedProcessSnapshots=new WeakSet();
const trustedFailedSqlGroups=new WeakSet();
const PROCESS_SIGNAL_MAX_BYTES=16;
const SUPPORTED_PROCESS_SIGNALS=Object.freeze(new Set([
  'SIGHUP','SIGINT','SIGQUIT','SIGILL','SIGTRAP','SIGABRT','SIGBUS','SIGFPE',
  'SIGKILL','SIGUSR1','SIGSEGV','SIGUSR2','SIGPIPE','SIGALRM','SIGTERM','SIGSTKFLT',
  'SIGCHLD','SIGCONT','SIGSTOP','SIGTSTP','SIGTTIN','SIGTTOU','SIGURG','SIGXCPU',
  'SIGXFSZ','SIGVTALRM','SIGPROF','SIGWINCH','SIGIO','SIGPWR','SIGSYS'
]));

export function snapshotProcessResult(value, label='PROCESS', streamLimit=1024*1024) {
  const code=`G2_002_${label}_RESULT`;
  const record=plainOwnRecord(value,code);
  if(!Number.isSafeInteger(streamLimit)||streamLimit<0||streamLimit>1024*1024)throw Error(`${code}_LIMIT`);
  const status=ownData(record,'status',`${code}_STATUS`);
  const signal=ownData(record,'signal',`${code}_SIGNAL`);
  const stdout=ownData(record,'stdout',`${code}_STDOUT`);
  const stderr=ownData(record,'stderr',`${code}_STDERR`);
  if(status!==null&&(!Number.isSafeInteger(status)||status<0||status>255))throw Error(`${code}_STATUS_TYPE`);
  if(signal!==null&&(typeof signal!=='string'||Buffer.byteLength(signal,'utf8')>PROCESS_SIGNAL_MAX_BYTES
      ||!SUPPORTED_PROCESS_SIGNALS.has(signal)))throw Error(`${code}_SIGNAL_TYPE`);
  if(!Buffer.isBuffer(stdout)||stdout.length>streamLimit)throw Error(`${code}_STDOUT_BOUNDS`);
  if(!Buffer.isBuffer(stderr)||stderr.length>streamLimit)throw Error(`${code}_STDERR_BOUNDS`);
  const errorDescriptor=Object.getOwnPropertyDescriptor(record,'error');
  if(errorDescriptor&&!Object.prototype.hasOwnProperty.call(errorDescriptor,'value'))throw Error(`${code}_ERROR_DESCRIPTOR`);
  const processError=errorDescriptor?.value??null;
  if(processError!==null&&!(processError instanceof Error))throw Error(`${code}_ERROR_TYPE`);
  const snapshot=Object.freeze({status,signal,stdout:Buffer.from(stdout),stderr:Buffer.from(stderr),error:processError});
  trustedProcessSnapshots.add(snapshot);
  return snapshot;
}

function processFailure(code, snapshot) {
  const error=Error(code);
  Object.defineProperty(error,'result',{value:snapshot,enumerable:false,configurable:false,writable:false});
  return error;
}

function resultFromThrown(error, label, streamLimit) {
  if(!error||typeof error!=='object')return null;
  const descriptor=Object.getOwnPropertyDescriptor(error,'result');
  if(!descriptor)return null;
  if(!Object.prototype.hasOwnProperty.call(descriptor,'value'))throw Error(`G2_002_${label}_ERROR_RESULT_DESCRIPTOR`);
  return trustedProcessSnapshots.has(descriptor.value)?descriptor.value:snapshotProcessResult(descriptor.value,label,streamLimit);
}

function command(binary, args, options={}) {
  const result = rawCommand(binary,args,options);
  if (result.error || result.signal || result.status !== 0) {
    throw processFailure(`G2_002_COMMAND:${path.basename(binary)}:${result.status}:${result.signal ?? 'none'}`,result);
  }
  return result;
}
const textCommand = (binary,args,options={}) => command(binary,args,options).stdout.toString('utf8').trim();

function resultEvidence(label, result) {
  if(!trustedProcessSnapshots.has(result))throw Error(`G2_002_PROCESS_SNAPSHOT_REQUIRED:${label}`);
  return {label,exit:result.status,signal:result.signal,stdout_bytes:result.stdout.length,stdout_sha256:sha256(result.stdout),
    stderr_bytes:result.stderr.length,stderr_sha256:sha256(result.stderr)};
}

const boundedError = error => {
  if(typeof error==='string')return error.slice(0,512);
  if(!error||typeof error!=='object')return String(error).slice(0,512);
  const descriptor=Object.getOwnPropertyDescriptor(error,'message');
  return descriptor&&Object.prototype.hasOwnProperty.call(descriptor,'value')&&typeof descriptor.value==='string'
    ?descriptor.value.slice(0,512):'G2_002_UNREADABLE_ERROR';
};
const exactLineOccurrences = (bytes, line) => {
  if (!Buffer.isBuffer(bytes)) return 0;
  const text=bytes.toString('utf8');
  if(!Buffer.from(text,'utf8').equals(bytes))return 0;
  return text.split('\n').filter(value=>value===line).length;
};

function failedSqlGroupRecord(label, source, input, result, error) {
  if(!trustedProcessSnapshots.has(result))throw Error(`G2_002_PROCESS_SNAPSHOT_REQUIRED:${label}`);
  const expected=markerFor(label),markerCount=exactLineOccurrences(result.stdout,expected);
  const record=Object.freeze({schema:'G2_002_FAILED_SQL_GROUP/v1',label,
    source_input_bytes:source.length,source_input_sha256:sha256(source),
    child_stdin_bytes:input.length,child_stdin_sha256:sha256(input),
    exit:result.status,signal:result.signal,
    stdout_bytes:result.stdout.length,stdout_sha256:sha256(result.stdout),stderr_bytes:result.stderr.length,stderr_sha256:sha256(result.stderr),
    expected_database_marker:expected,database_marker_count:markerCount,database_marker_emitted:markerCount>0,
    error:boundedError(error)});
  trustedFailedSqlGroups.add(record);
  return record;
}

function attachFailedSqlGroup(error, record) {
  const failure=error instanceof Error?error:Error(boundedError(error));
  Object.defineProperty(failure,'g2_002_failed_group',{value:record,enumerable:false,configurable:false,writable:false});
  return failure;
}

export function settleRuntimeFailure(evidence, error, fallback='FAILED_BEFORE_SQL') {
  const descriptor=error&&typeof error==='object'?Object.getOwnPropertyDescriptor(error,'g2_002_failed_group'):undefined;
  const record=descriptor&&Object.prototype.hasOwnProperty.call(descriptor,'value')?descriptor.value:null;
  if(record&&trustedFailedSqlGroups.has(record)){
    if(!evidence.failed_group){evidence.failed_group=record;evidence.outcome=record.label==='cleanup'?fallback:'FAILED_SQL_GROUP';}
    else{evidence.cleanup_failed_group=record;evidence.outcome='FAILED_SQL_GROUP_AND_CLEANUP';}
  }else if(evidence.failed_group)evidence.outcome=evidence.cleanup==='FAILED'?'FAILED_SQL_GROUP_AND_CLEANUP':'FAILED_SQL_GROUP';
  else evidence.outcome=fallback;
  evidence.error=boundedError(error);
  return evidence;
}

function dockerExec(container, args, options={}) {
  const {interactive=false,...commandOptions}=options;
  return command('/usr/bin/docker',['exec',...(interactive?['--interactive']:[]),'--env','PGHOST=/var/run/postgresql','--env','PGPORT=5432','--env','PGDATABASE=postgres','--env','PGUSER=postgres',container,...args],commandOptions);
}

function dockerExecRaw(container, args, options={}) {
  const {interactive=false,...commandOptions}=options;
  return rawCommand('/usr/bin/docker',['exec',...(interactive?['--interactive']:[]),'--env','PGHOST=/var/run/postgresql','--env','PGPORT=5432','--env','PGDATABASE=postgres','--env','PGUSER=postgres',container,...args],commandOptions);
}

const markerFor = label => `G2_002_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011`;

export function sqlStdinFor(label, bytes) {
  if (!SQL_GROUP_LABELS.includes(label)) throw Error(`G2_002_SQL_GROUP:${label}`);
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > 1024*1024) throw Error(`G2_002_SQL_BOUNDS:${label}`);
  const separator=bytes.at(-1)===0x0a?Buffer.alloc(0):Buffer.from('\n');
  const markerSql=Buffer.from(`select 'G2_002_DB_MARKER/v1|group=${label}|db=' || current_database() || '|user=' || session_user || '|server=' || current_setting('server_version_num');\n`);
  return Buffer.concat([bytes,separator,markerSql]);
}

export function validateSqlGroupOutput(label, stdout) {
  if (!SQL_GROUP_LABELS.includes(label)) throw Error(`G2_002_SQL_GROUP:${label}`);
  if (!Buffer.isBuffer(stdout) || stdout.length < 1 || stdout.length > 256*1024) throw Error(`G2_002_SQL_OUTPUT_BOUNDS:${label}`);
  const text=stdout.toString('utf8');
  if (Buffer.from(text,'utf8').compare(stdout)!==0) throw Error(`G2_002_SQL_OUTPUT_UTF8:${label}`);
  const expected=markerFor(label);
  const expectedBytes=Buffer.from(`${expected}\n`,'utf8');
  if(!stdout.equals(expectedBytes))throw Error(`G2_002_SQL_MARKER:${label}`);
  return expected;
}

export function executeSqlGroup(container, label, bytes, executor=dockerExec) {
  const input=sqlStdinFor(label,bytes);
  let snapshot=null;
  try{
    snapshot=snapshotProcessResult(executor(container,['/usr/local/bin/psql','-X','--no-psqlrc','-Atq','--set','ON_ERROR_STOP=1','--username','postgres','--dbname','postgres','--file','-'],
      {interactive:true,input,timeout:90000,maxBuffer:256*1024}),`SQL_${label}`,256*1024);
    if(snapshot.error!==null||snapshot.signal!==null||snapshot.status!==0||snapshot.stderr.length!==0){
      throw processFailure(`G2_002_SQL_PROCESS:${label}:${snapshot.status}:${snapshot.signal??'none'}`,snapshot);
    }
    const databaseMarker=validateSqlGroupOutput(label,snapshot.stdout);
    return {...resultEvidence(label,snapshot),source_input_bytes:bytes.length,source_input_sha256:sha256(bytes),
      child_stdin_bytes:input.length,child_stdin_sha256:sha256(input),database_marker:databaseMarker};
  }catch(error){
    if(snapshot===null)snapshot=resultFromThrown(error,`SQL_${label}`,256*1024);
    if(snapshot===null)throw error;
    const matches=[...snapshot.stderr.toString('utf8').matchAll(/G2_002_ASSERTION_FAILED:([a-z0-9-]+)/g)].map(match=>match[1]);
    const allowed=ASSERTIONS_BY_GROUP[label]??[];
    if(matches.length===1&&allowed.includes(matches[0])){
      const assertionError=processFailure(`G2_002_SQL_ASSERTION:${label}:${matches[0]}`,snapshot);
      throw attachFailedSqlGroup(assertionError,failedSqlGroupRecord(label,bytes,input,snapshot,assertionError));
    }
    throw attachFailedSqlGroup(error,failedSqlGroupRecord(label,bytes,input,snapshot,error));
  }
}

const assertionBlock = (identity, predicate) => `do $g2_002_assert$\nbegin\n  if not (${predicate}) then\n    raise exception using errcode = 'P0001', message = 'G2_002_ASSERTION_FAILED:${identity}';\n  end if;\nend\n$g2_002_assert$;\n`;
const psqlArgs=['/usr/local/bin/psql','-X','--no-psqlrc','-Atq','--set','ON_ERROR_STOP=1','--username','postgres','--dbname','postgres','--file','-'];
const semanticsPassMarker='G2_002_ASSERTION_SEMANTICS/v1|probe=pass|result=pass';
const semanticsFailMarker='G2_002_ASSERTION_SEMANTICS/v1|probe=fail|result=unexpected-pass';
const semanticsPass=Buffer.from(`\\set ON_ERROR_STOP on\n\\set VERBOSITY terse\n${assertionBlock('semantics-pass','true')}select '${semanticsPassMarker}';\n`);
const semanticsFail=Buffer.from(`\\set ON_ERROR_STOP on\n\\set VERBOSITY terse\n${assertionBlock('semantics-fail','false')}select '${semanticsFailMarker}';\n`);
const semanticsFailDiagnostic='psql:<stdin>:9: ERROR:  G2_002_ASSERTION_FAILED:semantics-fail\n';
const assertionPreflightStreamLimit=4096;
const psqlScriptErrorExit=3;

function strictProbeStream(value, label) {
  if(!Buffer.isBuffer(value)||value.length>assertionPreflightStreamLimit)throw Error(`G2_002_ASSERTION_PREFLIGHT_${label}_BOUNDS`);
  const text=value.toString('utf8');
  if(!Buffer.from(text,'utf8').equals(value))throw Error(`G2_002_ASSERTION_PREFLIGHT_${label}_UTF8`);
  return text;
}

function probeResult(result, label) {
  const snapshot=snapshotProcessResult(result,`ASSERTION_PREFLIGHT_${label}`,assertionPreflightStreamLimit);
  if(snapshot.error!==null||!Number.isInteger(snapshot.status)||snapshot.signal!==null)throw Error(`G2_002_ASSERTION_PREFLIGHT_${label}_PROCESS`);
  const probe=Object.freeze({...snapshot,stdoutText:strictProbeStream(snapshot.stdout,`${label}_STDOUT`),stderrText:strictProbeStream(snapshot.stderr,`${label}_STDERR`)});
  trustedProcessSnapshots.add(probe);
  return probe;
}

const occurrences=(text,needle)=>text.split(needle).length-1;
function probeObservations(stdoutText, stderrText) {
  const combined=`${stdoutText}${stderrText}`;
  return Object.freeze({
    semantics_pass_marker_count:occurrences(combined,semanticsPassMarker),
    semantics_unexpected_pass_marker_count:occurrences(combined,semanticsFailMarker),
    database_marker_count:(combined.match(/G2_002_DB_MARKER\/v1/g)??[]).length,
    assertion_error_identities:[...combined.matchAll(/G2_002_ASSERTION_FAILED:([^\s]+)/g)].map(match=>match[1])
  });
}

function exactProbeEvidence(label, result, input, observations) {
  return Object.freeze({...resultEvidence(label,result),child_stdin_bytes:input.length,child_stdin_sha256:sha256(input),
    child_stdin_base64:input.toString('base64'),stdout_base64:result.stdout.toString('base64'),stderr_base64:result.stderr.toString('base64'),observations});
}

export function executeAssertionSemanticsPreflight(container, executor=dockerExecRaw) {
  const invoke=input=>executor(container,psqlArgs,{interactive:true,input,timeout:30000,maxBuffer:64*1024});
  const passed=probeResult(invoke(semanticsPass),'PASS');
  const passObservations=probeObservations(passed.stdoutText,passed.stderrText);
  if(passed.status!==0||passed.stdoutText!==`${semanticsPassMarker}\n`||passed.stderr.length!==0
      ||passObservations.semantics_pass_marker_count!==1||passObservations.semantics_unexpected_pass_marker_count!==0
      ||passObservations.database_marker_count!==0||passObservations.assertion_error_identities.length!==0)throw Error('G2_002_ASSERTION_PREFLIGHT_PASS_MARKER');
  const failed=probeResult(invoke(semanticsFail),'FAIL');
  const failObservations=probeObservations(failed.stdoutText,failed.stderrText);
  if(failed.status!==psqlScriptErrorExit||failed.stdout.length!==0||failed.stderrText!==semanticsFailDiagnostic
      ||failObservations.semantics_pass_marker_count!==0||failObservations.semantics_unexpected_pass_marker_count!==0
      ||failObservations.database_marker_count!==0
      ||canonical(failObservations.assertion_error_identities)!==canonical(['semantics-fail']))throw Error('G2_002_ASSERTION_PREFLIGHT_FAIL_CLOSED');
  return Object.freeze({schema:'G2_002_ASSERTION_SEMANTICS_PREFLIGHT/v1',postgres:'17.11',
    pass:{...exactProbeEvidence('assertion-semantics-pass',passed,semanticsPass,passObservations),marker:semanticsPassMarker,marker_emitted:passObservations.semantics_pass_marker_count===1},
    fail:{...exactProbeEvidence('assertion-semantics-fail',failed,semanticsFail,failObservations),expected_exit:psqlScriptErrorExit,
      expected_error:'G2_002_ASSERTION_FAILED:semantics-fail',expected_diagnostic:semanticsFailDiagnostic,
      marker_emitted:failObservations.semantics_unexpected_pass_marker_count>0,database_marker_emitted:failObservations.database_marker_count>0}});
}

const freshGuard = Buffer.from(`\\set ON_ERROR_STOP on\n${assertionBlock('fresh-instance',"to_regnamespace('storage') is null and to_regnamespace('veroxa_tenant') is null and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))")}`);
const postProof = Buffer.from(`\\set ON_ERROR_STOP on\n${assertionBlock('post-proof-server-version',"current_setting('server_version') like '17.11%'")}${assertionBlock('post-proof-exact-roles',"(select count(*) from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime')) = 3")}${assertionBlock('post-proof-forced-rls',"(select relrowsecurity and relforcerowsecurity from pg_class where oid='storage.objects'::regclass) is true")}${assertionBlock('post-proof-policy-count',"(select count(*) from pg_policies where schemaname in ('storage','veroxa_tenant')) >= 9")}`);
const cleanup = Buffer.from(`\\set ON_ERROR_STOP on\nset client_min_messages = warning;\ndrop schema if exists veroxa_tenant cascade;\ndrop schema if exists storage cascade;\ndrop role if exists veroxa_product_runtime;\ndrop role if exists authenticated;\ndrop role if exists anon;\n${assertionBlock('cleanup',"to_regnamespace('storage') is null and to_regnamespace('veroxa_tenant') is null and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))")}`);

const FAILURE_ONLY_EVIDENCE_FIELDS=Object.freeze(['failed_group','cleanup_failed_group','error','cleanup_error','api_failure']);

export function validateApiProofOutput(stdout) {
  if(!Buffer.isBuffer(stdout)||stdout.length<1||stdout.length>4096)throw Error('G2_002_API_OUTPUT_BOUNDS');
  const line=stdout.toString('utf8');
  if(!Buffer.from(line).equals(stdout)||!line.endsWith('\n')||line.indexOf('\n')!==line.length-1)throw Error('G2_002_API_OUTPUT');
  const value=JSON.parse(line.slice(0,-1));
  if(JSON.stringify(value)!==line.slice(0,-1))throw Error('G2_002_API_OUTPUT_CANONICAL');
  exactKeys(value,['schema','outcome','positive','denied','cross_tenant_reads','cross_tenant_writes','resolver_calls',
    'read_calls','write_calls','state_before_sha256','state_after_sha256'],'G2_002_API_EVIDENCE_KEYS');
  if(value.schema!=='G2_002_API_LIVE_PROOF/v1'||value.outcome!=='PASS'||value.positive!==16||value.denied!==30
    ||value.cross_tenant_reads!==10||value.cross_tenant_writes!==20
    ||!Number.isSafeInteger(value.resolver_calls)||value.resolver_calls!==92
    ||value.read_calls!==12||value.write_calls!==4||!hex(value.state_before_sha256)
    ||value.state_before_sha256!==value.state_after_sha256)throw Error('G2_002_API_EVIDENCE');
  return Object.freeze(value);
}

export function executeApiLiveProof(container, executor=rawCommand) {
  if(!hex(container,64))throw Error('G2_002_API_CONTAINER');
  const source=fs.readFileSync(path.join(root,'scripts/test-g2-002-api-live.mjs'));
  const result=snapshotProcessResult(executor(process.execPath,[path.join(root,'scripts/test-g2-002-api-live.mjs'),container],
    {timeout:180000,maxBuffer:64*1024,env:{PATH:'/usr/bin:/bin'}}),'API_LIVE',64*1024);
  if(result.error!==null||result.status!==0||result.signal!==null||result.stderr.length!==0){
    const error=Error('G2_002_API_PROCESS');
    error.apiFailure=Object.freeze({schema:'G2_002_API_FAILURE/v1',exit:result.status,signal:result.signal,
      stdout_bytes:result.stdout.length,stdout_sha256:sha256(result.stdout),
      stderr_bytes:result.stderr.length,stderr_sha256:sha256(result.stderr)});
    throw error;
  }
  return Object.freeze({status:'PASS',source_sha256:sha256(source),stdout_sha256:sha256(result.stdout),
    stdout_bytes:result.stdout.length,proof:validateApiProofOutput(result.stdout)});
}

function validateSqlPlanEntry(evidence) {
  const record=plainOwnRecord(evidence,'G2_002_SQL_PLAN_ENTRY');
  if(ownData(record,'outcome','G2_002_SQL_PLAN_ENTRY_OUTCOME')!=='FAILED_BEFORE_SQL'
      ||ownData(record,'sql_started','G2_002_SQL_PLAN_ENTRY_STARTED')!==false
      ||ownData(record,'cleanup','G2_002_SQL_PLAN_ENTRY_CLEANUP')!=='NOT_ATTEMPTED')throw Error('G2_002_SQL_PLAN_ENTRY_STATE');
  const groups=ownData(record,'groups','G2_002_SQL_PLAN_ENTRY_GROUPS');
  if(plainOwnArray(groups,'G2_002_SQL_PLAN_ENTRY_GROUPS')!==0||Object.keys(groups).length!==0)throw Error('G2_002_SQL_PLAN_ENTRY_GROUPS');
  for(const field of FAILURE_ONLY_EVIDENCE_FIELDS){
    if(Object.getOwnPropertyDescriptor(record,field)!==undefined)throw Error(`G2_002_SQL_PLAN_ENTRY_STALE:${field}`);
  }
  record.groups=[];
  return record;
}

function finalizeRuntimeOutcome(evidence) {
  if(evidence.outcome==='PASS_BEFORE_CLEANUP'&&evidence.cleanup==='COMPLETE'){
    if(FAILURE_ONLY_EVIDENCE_FIELDS.some(field=>Object.getOwnPropertyDescriptor(evidence,field)!==undefined)
        ||(evidence.api_required===true&&(evidence.api?.status!=='PASS'||evidence.api.proof?.outcome!=='PASS'))
        ||!Array.isArray(evidence.groups)||Object.getPrototypeOf(evidence.groups)!==Array.prototype
        ||canonical(evidence.groups.map((group,index)=>ownData(plainOwnRecord(group,`G2_002_TERMINAL_GROUP_${index}`),'label',`G2_002_TERMINAL_GROUP_${index}_LABEL`)))!==canonical(SQL_GROUP_LABELS)){
      throw Error('G2_002_TERMINAL_PASS_INVARIANT');
    }
    evidence.outcome='PASS';
  }else if(evidence.outcome==='SQL_RUNNING')evidence.outcome='FAILED_AFTER_SQL';
  return evidence;
}

export function executeSqlPlan(evidence, verifiedContainer, sources, executor=dockerExec, apiExecutor=executeApiLiveProof) {
  validateSqlPlanEntry(evidence);
  const plan=[
    ['fresh-instance',freshGuard],['bootstrap',sources.bootstrap],['migration',sources.migration],
    ['proof',sources.proof],['post-proof-catalog-role-rls-readback',postProof]
  ];
  evidence.sql_started=true;evidence.outcome='SQL_RUNNING';
  try{
    for(const [label,source] of plan)evidence.groups.push(executeSqlGroup(verifiedContainer,label,source,executor));
    if(evidence.api_required===true){
      evidence.api='RUNNING';
      evidence.api=apiExecutor(verifiedContainer);
      if(evidence.api?.status!=='PASS'||evidence.api.proof?.outcome!=='PASS')throw Error('G2_002_API_NOT_PASS');
    }
    evidence.outcome='PASS_BEFORE_CLEANUP';
  }catch(error){
    if(evidence.api_required===true&&evidence.api==='RUNNING')evidence.api='FAILED';
    if(error.apiFailure)evidence.api_failure=error.apiFailure;
    settleRuntimeFailure(evidence,error,'FAILED_AFTER_SQL');
  }
  try{evidence.groups.push(executeSqlGroup(verifiedContainer,'cleanup',cleanup,executor));evidence.cleanup='COMPLETE';}
  catch(error){evidence.cleanup='FAILED';evidence.cleanup_error=boundedError(error);settleRuntimeFailure(evidence,error,'FAILED_CLEANUP');}
  return finalizeRuntimeOutcome(evidence);
}

async function main() {
  const evidence={schema:'G2_002_DISPOSABLE_RUNTIME_EVIDENCE/v1',outcome:'FAILED_BEFORE_SQL',sql_started:false,
    repository:REPOSITORY,ref:REF,groups:[],in_job_github_api_reads:0,network_authority:'NONE',
    external_preflight:'REQUIRED_BEFORE_REF_CREATION',external_post_run_readback:'REQUIRED',assertion_semantics_preflight:'NOT_RUN',cleanup:'NOT_ATTEMPTED',api_required:true,api:'NOT_RUN'};
  let container=null,cleanupEligible=null;
  try {
    const context=validateNativeRunContext(process.env);
    const {head,run_id:runId}=context;
    container=context.container;
    delete process.env.G2_002_SERVICE_CONTAINER_ID;
    if(process.version!==NODE_VERSION)throw Error('G2_002_NODE_VERSION');
    const nodeReal=fs.realpathSync(process.execPath),nodeStat=fs.statSync(nodeReal),nodeHash=sha256(fs.readFileSync(nodeReal));
    if(!nodeReal.endsWith('/node/24.19.0/x64/bin/node')||nodeStat.size!==NODE_BYTES||nodeHash!==NODE_SHA256)throw Error('G2_002_NODE_IDENTITY');
    for(const key of ['NODE_OPTIONS','NODE_PATH','LD_PRELOAD','DYLD_INSERT_LIBRARIES','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSERVICE','DATABASE_URL','SUPABASE_URL'])
      if(Object.hasOwn(process.env,key))throw Error(`G2_002_FORBIDDEN_ENV:${key}`);

    const raw=fs.readFileSync(path.join(root,ACTIVATION_PATH));
    if(raw.length>128*1024)throw Error('G2_002_MARKER_BOUNDS');
    const activation=JSON.parse(raw.toString('utf8'));validateActivation(activation);
    if(raw.toString('utf8')!==canonical(activation))throw Error('G2_002_MARKER_CANONICAL');
    if(head!==textCommand('/usr/bin/git',['rev-parse','HEAD']))throw Error('G2_002_HEAD');
    const parents=textCommand('/usr/bin/git',['show','-s','--format=%P','HEAD']).split(' ').filter(Boolean);
    if(parents.length!==1||parents[0]!==activation.carrier.parent_commit)throw Error('G2_002_PARENT');
    if(textCommand('/usr/bin/git',['status','--porcelain=v1'])!=='')throw Error('G2_002_CHECKOUT_DIRTY');
    const delta=textCommand('/usr/bin/git',['diff-tree','--no-commit-id','--name-status','-r',parents[0],head]).split('\n').filter(Boolean);
    if(delta.length!==1||delta[0]!==`A\t${ACTIVATION_PATH}`)throw Error('G2_002_ACTIVATION_DELTA');
    const carrier=validateCarrierSource(root,{activation:true});
    if(carrier.candidate.tree!==activation.carrier.tree||carrier.candidate.manifest_sha256!==activation.carrier.manifest_sha256
      ||carrier.base.tree!==activation.carrier.base_tree||carrier.base.manifest_sha256!==activation.carrier.base_manifest_sha256
      || canonical(carrier.additions)!==canonical([...activation.carrier.additions].sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path)))))throw Error('G2_002_CARRIER_RUNTIME');
    const parentTree=textCommand('/usr/bin/git',['rev-parse',`${parents[0]}^{tree}`]);
    if(parentTree!==activation.carrier.tree)throw Error('G2_002_PARENT_TREE');

    const inspect=JSON.parse(textCommand('/usr/bin/docker',['inspect',container]));
    if(!Array.isArray(inspect)||inspect.length!==1)throw Error('G2_002_CONTAINER_INSPECT');
    const c=inspect[0];
    const image=JSON.parse(textCommand('/usr/bin/docker',['image','inspect',IMAGE]));
    cleanupEligible=verifiedCleanupIdentity(container,c,image);
    if(!textCommand('/usr/bin/docker',['top',container,'-eo','pid,args']).includes('postgres'))throw Error('G2_002_PROCESS');
    const psqlReal=textCommand('/usr/bin/docker',['exec',container,'readlink','-f','/usr/local/bin/psql']);
    if(psqlReal!=='/usr/local/bin/psql')throw Error('G2_002_PSQL_PATH');
    if(!dockerExec(container,['/usr/local/bin/pg_isready','-h','/var/run/postgresql','-p','5432','-U','postgres']).stdout.toString().includes('accepting connections'))throw Error('G2_002_SOCKET');
    if(!dockerExec(container,['/usr/local/bin/psql','--version']).stdout.toString().includes('17.11'))throw Error('G2_002_PSQL_VERSION');
    const server=dockerExec(container,['/usr/local/bin/psql','-X','--no-psqlrc','-At','-c','show server_version;']).stdout.toString().trim();
    if(!server.startsWith('17.11'))throw Error('G2_002_SERVER_VERSION');
    if (context.sentinel!==PRE_SQL_SENTINEL || runId<1) throw Error('G2_002_PRE_SQL_SENTINEL');
    evidence.pre_sql_sentinel=PRE_SQL_SENTINEL;

    evidence.assertion_semantics_preflight=executeAssertionSemanticsPreflight(container);
    executeSqlPlan(evidence,cleanupEligible,{
      bootstrap:fs.readFileSync(path.join(root,'supabase/bootstrap/g2_002_disposable_bootstrap.sql')),
      migration:fs.readFileSync(path.join(root,'supabase/migrations/20260926235500_g2_002_tenant_isolation.sql')),
      proof:fs.readFileSync(path.join(root,'supabase/tests/g2_002_tenant_isolation.sql'))
    });
    cleanupEligible=null;
  } catch(error) {
    settleRuntimeFailure(evidence,error,evidence.sql_started?'FAILED_AFTER_SQL':'FAILED_BEFORE_SQL');
  } finally {
    if(cleanupEligible!==null){
      try{evidence.groups.push(executeSqlGroup(cleanupEligible,'cleanup',cleanup));evidence.cleanup='COMPLETE';}
      catch(error){evidence.cleanup='FAILED';evidence.cleanup_error=boundedError(error);settleRuntimeFailure(evidence,error,'FAILED_CLEANUP');}
    }
    finalizeRuntimeOutcome(evidence);
    process.stdout.write(`${canonical(evidence)}\n`);
    if(evidence.outcome!=='PASS')process.exitCode=1;
  }
}

if(process.argv[1]&&import.meta.url===new URL(`file://${path.resolve(process.argv[1])}`).href)await main();
