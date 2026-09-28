import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource, CARRIER_PATHS} from '../ci/regressions/g2-002-runtime-carrier-contract.mjs';

export const REPOSITORY = 'farazmunirgohar-vxa/Veroxa-2.2';
export const REPOSITORY_ID = 1353041974;
export const ACTIVATION_PATH = '.g2-002-runtime-activation.json';
export const WORKFLOW_PATH = '.github/workflows/g2-002-runtime.yml';
export const BRANCH = 'runtime/g2-002-disposable-proof2-20260928';
export const REF = `refs/heads/${BRANCH}`;
export const IMAGE = 'postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const CHECKOUT_SHA = '11bd71901bbe5b1630ceea73d27597364c9af683';
export const SETUP_NODE_SHA = '49933ea5288caeca8642d1e84afbd3f7d6820020';
export const NODE_VERSION = 'v24.19.0';
export const NODE_BYTES = 125989464;
export const NODE_SHA256 = 'bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12';
export const BASE_TREE = '9ffc1b3dc5eb2fc7d9d657e91cfaa583ccc6418c';
export const BASE_MANIFEST = '82856e09151e91f985f022d548a981880ef6682508a67004eba828d9d6af7c0a';
export const SOURCE_ONLY_SERVER_IDENTITY_REQUIRED = 'SOURCE_ONLY_SERVER_IDENTITY_REQUIRED';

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

export function validateCommentReadback(record, comment) {
  exactKeys(record, ['schema','comment_manifest','comment_manifest_sha256'], 'G2_002_COMMENT_RECORD_KEYS');
  if (record.schema !== 'GITHUB_COMMENT_READBACK/v2') throw Error('G2_002_COMMENT_SCHEMA');
  const manifest = {
    author_id: comment?.user?.id,
    author_login: comment?.user?.login,
    body_utf8_bytes: Buffer.byteLength(comment?.body ?? ''),
    body_utf8_sha256: sha256(comment?.body ?? ''),
    comment_id: comment?.id,
    conversation_kind: 'issue',
    conversation_number: 128,
    created_at: comment?.created_at,
    html_url: comment?.html_url,
    node_id: comment?.node_id,
    repository_full_name: REPOSITORY,
    repository_id: REPOSITORY_ID,
    updated_at: comment?.updated_at
  };
  exactKeys(record.comment_manifest, Object.keys(manifest), 'G2_002_COMMENT_MANIFEST_KEYS');
  if (canonical(record.comment_manifest) !== canonical(manifest)) throw Error('G2_002_COMMENT_MANIFEST_MISMATCH');
  if (record.comment_manifest_sha256 !== sha256(canonical(manifest))) throw Error('G2_002_COMMENT_MANIFEST_HASH');
  return manifest;
}

export function validateRunList(payload, expectedRunId, expectedHead) {
  if (!payload || !Number.isInteger(payload.total_count) || payload.total_count !== 1
      || !Array.isArray(payload.workflow_runs) || payload.workflow_runs.length !== 1) throw Error('G2_002_RUN_COUNT');
  const run = payload.workflow_runs[0];
  if (run.id !== expectedRunId || run.head_sha !== expectedHead || run.event !== 'push'
      || run.run_attempt !== 1 || run.status !== 'in_progress' || run.conclusion !== null
      || run.path !== WORKFLOW_PATH) throw Error('G2_002_RUN_IDENTITY');
  return true;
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
      || value.carrier.files !== 446 || !hex(value.carrier.base_tree,40)
      || !hex(value.carrier.base_manifest_sha256) || value.carrier.base_files !== 440
      || !Array.isArray(value.carrier.additions) || value.carrier.additions.length !== 6) throw Error('G2_002_CARRIER_BINDING');
  if (canonical(value.carrier.additions.map(item=>item.path).sort()) !== canonical([...CARRIER_PATHS].sort())) throw Error('G2_002_CARRIER_PATHS');
  for (const item of value.carrier.additions) {
    exactKeys(item, ['path','mode','bytes','sha256','blob'], 'G2_002_ADDITION_KEYS');
    if (item.mode !== '644' || !Number.isInteger(item.bytes) || item.bytes < 1 || !hex(item.sha256) || !hex(item.blob,40)) throw Error('G2_002_ADDITION_IDENTITY');
  }
  exactKeys(value.authority, ['issue','comment_readback'], 'G2_002_AUTHORITY_KEYS');
  if (value.authority.issue !== 128 || value.authority.comment_readback?.schema !== 'GITHUB_COMMENT_READBACK/v2') throw Error('G2_002_AUTHORITY');
  const forbidden = ['marker_sha256','canonical_sha256','activation_head','envelope_sha256','external_envelope_sha256'];
  const visit = (v, key='') => {
    if (forbidden.includes(key)) throw Error('G2_002_SELF_IDENTITY');
    if (Array.isArray(v)) v.forEach(item=>visit(item));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k,item])=>visit(item,k));
  };
  visit(value);
  return true;
}

function command(binary, args, options={}) {
  const clean = {PATH:'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C',TZ:'UTC'};
  const result = spawnSync(binary, args, {cwd:root, env:clean, encoding:null, timeout:options.timeout ?? 15000,
    maxBuffer:options.maxBuffer ?? 1024*1024, input:options.input});
  if (result.error || result.signal || result.status !== 0) {
    const error = Error(`G2_002_COMMAND:${path.basename(binary)}:${result.status}:${result.signal ?? 'none'}`);
    error.result = result; throw error;
  }
  return result;
}
const textCommand = (binary,args,options={}) => command(binary,args,options).stdout.toString('utf8').trim();

function httpsJson(url, token) {
  return new Promise((resolve,reject)=>{
    const request=https.get(url,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',Authorization:`Bearer ${token}`},
      timeout:10000,agent:false},response=>{
      if(response.statusCode!==200){response.resume();reject(Error(`G2_002_GITHUB_STATUS:${response.statusCode}`));return;}
      const chunks=[];let count=0;
      response.on('data',chunk=>{count+=chunk.length;if(count>2*1024*1024){response.destroy(Error('G2_002_GITHUB_BOUNDS'));return;}chunks.push(chunk);});
      response.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('G2_002_GITHUB_JSON'));}});
    });
    request.on('timeout',()=>request.destroy(Error('G2_002_GITHUB_TIMEOUT')));request.on('error',reject);
  });
}

function resultEvidence(label, result) {
  const out=result.stdout ?? Buffer.alloc(0), err=result.stderr ?? Buffer.alloc(0);
  return {label,exit:result.status,signal:result.signal ?? null,stdout_bytes:out.length,stdout_sha256:sha256(out),
    stderr_bytes:err.length,stderr_sha256:sha256(err)};
}

function dockerExec(container, args, options={}) {
  return command('/usr/bin/docker',['exec','--env','PGHOST=/var/run/postgresql','--env','PGPORT=5432','--env','PGDATABASE=postgres','--env','PGUSER=postgres',container,...args],options);
}

function sql(container, label, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > 1024*1024) throw Error(`G2_002_SQL_BOUNDS:${label}`);
  const result=dockerExec(container,['/usr/local/bin/psql','-X','--no-psqlrc','--set','ON_ERROR_STOP=1','--username','postgres','--dbname','postgres','--file','-'],
    {input:bytes,timeout:90000,maxBuffer:256*1024});
  return {...resultEvidence(label,result),input_bytes:bytes.length,input_sha256:sha256(bytes)};
}

const freshGuard = Buffer.from("\\set ON_ERROR_STOP on\nselect case when to_regnamespace('storage') is null and to_regnamespace('veroxa_tenant') is null and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime')) then 1 else 1/0 end as fresh;\n");
const postProof = Buffer.from("\\set ON_ERROR_STOP on\nselect case when current_setting('server_version') like '17.11%' then 1 else 1/0 end;\nselect case when (select count(*) from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))=3 then 1 else 1/0 end;\nselect case when (select relrowsecurity and relforcerowsecurity from pg_class where oid='storage.objects'::regclass) then 1 else 1/0 end;\nselect case when (select count(*) from pg_policies where schemaname in ('storage','veroxa_tenant'))>=9 then 1 else 1/0 end;\n");
const cleanup = Buffer.from("\\set ON_ERROR_STOP on\ndrop schema if exists veroxa_tenant cascade;\ndrop schema if exists storage cascade;\ndrop role if exists veroxa_product_runtime;\ndrop role if exists authenticated;\ndrop role if exists anon;\nselect case when to_regnamespace('storage') is null and to_regnamespace('veroxa_tenant') is null and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime')) then 1 else 1/0 end as cleaned;\n");

async function main() {
  const evidence={schema:'G2_002_DISPOSABLE_RUNTIME_EVIDENCE/v1',outcome:'FAILED_BEFORE_SQL',sql_started:false,
    repository:REPOSITORY,ref:REF,groups:[],github_reads:0,cleanup:'NOT_ATTEMPTED'};
  let container=null, token=null;
  try {
    const required={GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:REF,GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1'};
    for(const [key,value] of Object.entries(required)) if(process.env[key]!==value) throw Error(`G2_002_ENV:${key}`);
    const head=process.env.GITHUB_SHA,runId=Number(process.env.GITHUB_RUN_ID);
    if(!hex(head,40)||!Number.isSafeInteger(runId)||runId<1)throw Error('G2_002_RUN_ENV');
    if(process.version!==NODE_VERSION)throw Error('G2_002_NODE_VERSION');
    const nodeReal=fs.realpathSync(process.execPath),nodeStat=fs.statSync(nodeReal),nodeHash=sha256(fs.readFileSync(nodeReal));
    if(!nodeReal.endsWith('/node/24.19.0/x64/bin/node')||nodeStat.size!==NODE_BYTES||nodeHash!==NODE_SHA256)throw Error('G2_002_NODE_IDENTITY');
    for(const key of ['NODE_OPTIONS','NODE_PATH','LD_PRELOAD','DYLD_INSERT_LIBRARIES','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSERVICE','DATABASE_URL','SUPABASE_URL'])
      if(Object.hasOwn(process.env,key))throw Error(`G2_002_FORBIDDEN_ENV:${key}`);
    token=process.env.GITHUB_TOKEN;delete process.env.GITHUB_TOKEN;
    if(typeof token!=='string'||token.length<20)throw Error('G2_002_TOKEN');
    container=process.env.G2_002_SERVICE_CONTAINER_ID;delete process.env.G2_002_SERVICE_CONTAINER_ID;
    if(!hex(container,64))throw Error('G2_002_CONTAINER_ID');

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
    validateRuntimeImageIdentity(container,c,image);
    if(!textCommand('/usr/bin/docker',['top',container,'-eo','pid,args']).includes('postgres'))throw Error('G2_002_PROCESS');
    const psqlReal=textCommand('/usr/bin/docker',['exec',container,'readlink','-f','/usr/local/bin/psql']);
    if(psqlReal!=='/usr/local/bin/psql')throw Error('G2_002_PSQL_PATH');
    if(!dockerExec(container,['/usr/local/bin/pg_isready','-h','/var/run/postgresql','-p','5432','-U','postgres']).stdout.toString().includes('accepting connections'))throw Error('G2_002_SOCKET');
    if(!dockerExec(container,['/usr/local/bin/psql','--version']).stdout.toString().includes('17.11'))throw Error('G2_002_PSQL_VERSION');
    const server=dockerExec(container,['/usr/local/bin/psql','-X','--no-psqlrc','-At','-c','show server_version;']).stdout.toString().trim();
    if(!server.startsWith('17.11'))throw Error('G2_002_SERVER_VERSION');

    const commentId=activation.authority.comment_readback.comment_manifest.comment_id;
    if(!Number.isSafeInteger(commentId)||commentId<1)throw Error('G2_002_COMMENT_ID');
    const comment=await httpsJson(`https://api.github.com/repos/${REPOSITORY}/issues/comments/${commentId}`,token);evidence.github_reads++;
    validateCommentReadback(activation.authority.comment_readback,comment);
    for(const binding of [activation.carrier.parent_commit,activation.carrier.tree,activation.carrier.manifest_sha256,activation.nonce,IMAGE,CHECKOUT_SHA,SETUP_NODE_SHA,NODE_SHA256,activation.expires_at])
      if(!comment.body.includes(binding))throw Error('G2_002_AUTHORITY_BODY_BINDING');
    const runs=await httpsJson(`https://api.github.com/repos/${REPOSITORY}/actions/workflows/g2-002-runtime.yml/runs?head_sha=${head}&per_page=100`,token);evidence.github_reads++;
    validateRunList(runs,runId,head);token=null;
    if(evidence.github_reads!==2)throw Error('G2_002_GITHUB_READ_COUNT');

    evidence.groups.push(sql(container,'fresh-instance',freshGuard));evidence.sql_started=true;
    evidence.outcome='SQL_RUNNING';
    evidence.groups.push(sql(container,'bootstrap',fs.readFileSync(path.join(root,'supabase/bootstrap/g2_002_disposable_bootstrap.sql'))));
    evidence.groups.push(sql(container,'migration',fs.readFileSync(path.join(root,'supabase/migrations/20260926235500_g2_002_tenant_isolation.sql'))));
    evidence.groups.push(sql(container,'proof',fs.readFileSync(path.join(root,'supabase/tests/g2_002_tenant_isolation.sql'))));
    evidence.groups.push(sql(container,'post-proof-catalog-role-rls-readback',postProof));
    evidence.outcome='PASS_BEFORE_CLEANUP';
  } catch(error) {
    evidence.error=String(error?.message ?? error).slice(0,512);
  } finally {
    token=null;
    if(container&&hex(container,64)){
      try{evidence.groups.push(sql(container,'cleanup',cleanup));evidence.cleanup='COMPLETE';}
      catch(error){evidence.cleanup='FAILED';evidence.cleanup_error=String(error?.message??error).slice(0,256);}
    }
    if(evidence.outcome==='PASS_BEFORE_CLEANUP'&&evidence.cleanup==='COMPLETE')evidence.outcome='PASS';
    process.stdout.write(`${canonical(evidence)}\n`);
    if(evidence.outcome!=='PASS')process.exitCode=1;
  }
}

if(process.argv[1]&&import.meta.url===new URL(`file://${path.resolve(process.argv[1])}`).href)await main();
