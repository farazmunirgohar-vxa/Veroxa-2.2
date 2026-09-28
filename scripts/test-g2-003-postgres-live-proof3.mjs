import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateCarrierSource,CARRIER_PATHS,BASE_TREE,BASE_MANIFEST,ACTIVATION_PATH} from '../ci/regressions/g2-003-proof3-source-contract.mjs';
import {validateRuntimeImageIdentity} from './test-g2-002-postgres-live.mjs';

export const REPOSITORY='farazmunirgohar-vxa/Veroxa-2.2';
export const REPOSITORY_ID='1353041974';
export const WORKFLOW_PATH='.github/workflows/g2-003-runtime-proof3.yml';
export const BRANCH='runtime/g2-003-disposable-proof3-20260928';
export const REF=`refs/heads/${BRANCH}`;
export const IMAGE='postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const NODE_SHA256='bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12';
export const NODE_BYTES=125989464;
export const SQL_GROUPS=Object.freeze(['fresh-instance','bootstrap','tenant-migration','truth-migration',
 'truth-sql-proof','temporal-boundary','post-proof-readback','cleanup']);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const hex=(value,count=64)=>typeof value==='string'&&new RegExp(`^[0-9a-f]{${count}}$`).test(value);
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)
 ?`[${value.map(canonical).join(',')}]`
 :`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const exact=(value,keys,code)=>{if(!value||typeof value!=='object'||Array.isArray(value)
 ||canonical(Object.keys(value).sort())!==canonical([...keys].sort()))throw Error(code);};
const cleanEnv={PATH:'/usr/bin:/bin',LANG:'C',LC_ALL:'C',TZ:'UTC'};
const read=name=>fs.readFileSync(path.join(root,name));

export function validateActivation(value,now=Date.now()){
 exact(value,['schema','repository','workflow','ref','predecessor','carrier','authority','limits',
  'image','actions','node','nonce','expires_at'],'G2_003_ACTIVATION_KEYS');
 if(value.schema!=='G2_003_DISPOSABLE_ACTIVATION_PROOF3/v1'||value.repository!==REPOSITORY
   ||value.workflow!==WORKFLOW_PATH||value.ref!==REF||!hex(value.nonce)
   ||!Number.isSafeInteger(Date.parse(value.expires_at))||Date.parse(value.expires_at)<=now
   ||Date.parse(value.expires_at)>now+24*60*60*1000)throw Error('G2_003_ACTIVATION_HEADER');
 exact(value.predecessor,['commit','tree','manifest_sha256','files'],'G2_003_PREDECESSOR_KEYS');
 if(value.predecessor.commit!=='14293199fb1770e7da533124fc0216011f2e9706'
   ||value.predecessor.tree!==BASE_TREE||value.predecessor.manifest_sha256!==BASE_MANIFEST
   ||value.predecessor.files!==482)throw Error('G2_003_PREDECESSOR');
 exact(value.carrier,['parent_commit','tree','manifest_sha256','files','additions'],'G2_003_CARRIER_KEYS');
 if(!hex(value.carrier.parent_commit,40)||!hex(value.carrier.tree,40)||!hex(value.carrier.manifest_sha256)
   ||value.carrier.files!==489||!Array.isArray(value.carrier.additions)
   ||value.carrier.additions.length!==7)throw Error('G2_003_CARRIER_HEADER');
 if(canonical(value.carrier.additions.map(x=>x.path).sort())!==canonical([...CARRIER_PATHS].sort()))
   throw Error('G2_003_CARRIER_ADDITIONS');
 for(const item of value.carrier.additions){exact(item,['path','mode','bytes','sha256','blob'],'G2_003_ADDITION_KEYS');
   if(item.mode!=='644'||!Number.isSafeInteger(item.bytes)||item.bytes<1||!hex(item.sha256)||!hex(item.blob,40))
     throw Error('G2_003_ADDITION_IDENTITY');}
 exact(value.authority,['issue','admission_comment','comment_readback'],'G2_003_AUTHORITY_KEYS');
 if(value.authority.issue!==129||value.authority.admission_comment!==5877793841)throw Error('G2_003_AUTHORITY');
 validateAuthorityReadback(value.authority.comment_readback,now);
 exact(value.limits,['runs','attempt'],'G2_003_LIMIT_KEYS');
 if(value.limits.runs!==1||value.limits.attempt!==1)throw Error('G2_003_LIMIT');
 exact(value.image,['reference'],'G2_003_IMAGE_KEYS');
 if(value.image.reference!==IMAGE)throw Error('G2_003_IMAGE');
 exact(value.actions,['checkout','setup_node'],'G2_003_ACTION_KEYS');
 if(value.actions.checkout!=='11bd71901bbe5b1630ceea73d27597364c9af683'
   ||value.actions.setup_node!=='49933ea5288caeca8642d1e84afbd3f7d6820020')throw Error('G2_003_ACTION');
 exact(value.node,['version','bytes','sha256','path_suffix'],'G2_003_NODE_KEYS');
 if(value.node.version!=='v24.19.0'||value.node.bytes!==NODE_BYTES||value.node.sha256!==NODE_SHA256
   ||value.node.path_suffix!=='/node/24.19.0/x64/bin/node')throw Error('G2_003_NODE');
 return true;
}
export function validateAuthorityReadback(value,now=Date.now()){
 exact(value,['schema','comment_manifest','comment_manifest_sha256'],'G2_003_COMMENT_RECORD_KEYS');
 if(value.schema!=='GITHUB_COMMENT_READBACK/v2')throw Error('G2_003_COMMENT_SCHEMA');
 const m=value.comment_manifest;
 exact(m,['author_id','author_login','body_utf8_bytes','body_utf8_sha256','comment_id',
  'conversation_kind','conversation_number','created_at','html_url','node_id',
  'repository_full_name','repository_id','updated_at'],'G2_003_COMMENT_MANIFEST_KEYS');
 if(m.author_id!==287048686||m.author_login!=='farazmunirgohar-vxa'
  ||m.repository_full_name!==REPOSITORY||String(m.repository_id)!==REPOSITORY_ID
  ||m.conversation_kind!=='issue'||m.conversation_number!==129
  ||!Number.isSafeInteger(m.comment_id)||m.comment_id<=5877793841
  ||typeof m.node_id!=='string'||!/^IC_[A-Za-z0-9_-]+$/.test(m.node_id)
  ||m.html_url!==`https://github.com/${REPOSITORY}/issues/129#issuecomment-${m.comment_id}`
  ||!Number.isSafeInteger(m.body_utf8_bytes)||m.body_utf8_bytes<1||m.body_utf8_bytes>128*1024
  ||!hex(m.body_utf8_sha256)||typeof m.created_at!=='string'||m.created_at!==m.updated_at
  ||!Number.isSafeInteger(Date.parse(m.created_at))
  ||Date.parse(m.created_at)<=Date.parse('2026-09-28T20:22:03Z')
  ||Date.parse(m.created_at)>now
  ||value.comment_manifest_sha256!==hash(canonical(m)))throw Error('G2_003_COMMENT_READBACK');
 return m;
}
export function validateNativeRunContext(env){
 const required={CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_REPOSITORY:REPOSITORY,GITHUB_REPOSITORY_ID:REPOSITORY_ID,
  GITHUB_REF:REF,GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1'};
 for(const [key,expected]of Object.entries(required))if(env[key]!==expected)throw Error(`G2_003_ENV:${key}`);
 for(const key of ['GITHUB_TOKEN','GH_TOKEN','NODE_OPTIONS','NODE_PATH','LD_PRELOAD','DYLD_INSERT_LIBRARIES',
  'PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSERVICE','DATABASE_URL','SUPABASE_URL'])
   if(Object.hasOwn(env,key))throw Error(`G2_003_FORBIDDEN_ENV:${key}`);
 const head=env.GITHUB_SHA,run_id=env.GITHUB_RUN_ID,container=env.G2_003_PROOF3_SERVICE_CONTAINER_ID;
 if(!hex(head,40)||!hex(container)||!(/^[1-9][0-9]*$/.test(run_id))
  ||!Number.isSafeInteger(Number(run_id))
  ||env.GITHUB_WORKFLOW_REF!==`${REPOSITORY}/${WORKFLOW_PATH}@${REF}`
  ||env.GITHUB_WORKFLOW_SHA!==head)throw Error('G2_003_RUN_IDENTITY');
 return Object.freeze({head,container,run_id:Number(run_id)});
}
function processResult(binary,args,options={}){
 const result=spawnSync(binary,args,{cwd:root,env:cleanEnv,encoding:null,timeout:options.timeout??20000,
  maxBuffer:options.limit??256*1024,input:options.input});
 if(result.error||result.signal||result.status!==0||!Buffer.isBuffer(result.stdout)||!Buffer.isBuffer(result.stderr)
  ||result.stdout.length>(options.limit??256*1024)||result.stderr.length>(options.limit??256*1024))
  throw Error(`G2_003_PROCESS:${path.basename(binary)}:${result.status}:${result.signal??'none'}`);
 return result;
}
const cmd=(bin,args)=>{const r=processResult(bin,args);if(r.stderr.length)throw Error('G2_003_COMMAND_STDERR');return r.stdout.toString('utf8').trim();};
const docker=(args,opts={})=>processResult('/usr/bin/docker',args,opts);
const marker=label=>`G2_003_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011`;
export function sqlStdinFor(label,bytes){
 if(!SQL_GROUPS.includes(label)||!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>1024*1024)
   throw Error('G2_003_SQL_INPUT');
 return Buffer.concat([bytes,bytes.at(-1)===10?Buffer.alloc(0):Buffer.from('\n'),
  Buffer.from(`select 'G2_003_DB_MARKER/v1|group=${label}|db=' || current_database() || '|user=' || session_user || '|server=' || current_setting('server_version_num');\n`)]);
}
export function validateSqlGroupOutput(label,result){
 if(result.status!==0||result.signal!==null||result.stderr.length!==0
  ||!result.stdout.equals(Buffer.from(`${marker(label)}\n`)))throw Error(`G2_003_SQL_OUTPUT:${label}`);
 return marker(label);
}
export function executeSqlGroup(container,label,source,executor=docker){
 if(!hex(container))throw Error('G2_003_SQL_CONTAINER');
 const input=sqlStdinFor(label,source);
 const args=['exec','--interactive','--env','PGHOST=/var/run/postgresql','--env','PGPORT=5432',
  '--env','PGDATABASE=postgres','--env','PGUSER=postgres',container,
  '/usr/local/bin/psql','-X','--no-psqlrc','-Atq','--set','ON_ERROR_STOP=1',
  '--username','postgres','--dbname','postgres','--file','-'];
 const result=executor(args,{input,timeout:90000,limit:256*1024});
 const proof=validateSqlGroupOutput(label,result);
 return Object.freeze({label,exit:0,source_input_sha256:hash(source),child_stdin_sha256:hash(input),
  stdout_sha256:hash(result.stdout),stderr_bytes:0,database_marker:proof});
}
export function classifyApiFailure(result){
 const failure={schema:'G2_003_API_FAILURE_PROOF3/v1',exit:result.status,
  signal:result.signal,stdout_bytes:result.stdout.length,stdout_sha256:hash(result.stdout),
  stderr_bytes:result.stderr.length,stderr_sha256:hash(result.stderr),
  stage:'UNCLASSIFIED',class:'UNCLASSIFIED'};
 if(result.stdout.length===0&&result.stderr.length>0&&result.stderr.length<=512){
  try{
   const line=result.stderr.toString('utf8');
   if(Buffer.from(line).equals(result.stderr)&&line.endsWith('\n')&&line.indexOf('\n')===line.length-1){
    const report=JSON.parse(line.slice(0,-1));
    exact(report,['schema','stage','class'],'G2_003_API_FAILURE_KEYS');
    if(report.schema==='G2_003_API_FAILURE_PROOF3/v1'
      &&['INIT','SEED','OWNER_READ','OWNER_CONFIRM','OWNER_READBACK','SERVICE_READ',
        'DENIALS','CLASSIFICATIONS','TERMINAL'].includes(report.stage)
      &&['ASSERTION','DATABASE','BOUNDARY','HARNESS','UNEXPECTED'].includes(report.class)){
      failure.stage=report.stage;failure.class=report.class;
    }
   }
  }catch{} // Preserve a stable UNCLASSIFIED result without printing child bytes.
 }
 return Object.freeze(failure);
}
export function executeApiLiveProof(container,executor=(binary,args,options)=>spawnSync(binary,args,
 {cwd:root,env:cleanEnv,encoding:null,timeout:options.timeout,maxBuffer:options.limit})){
 if(!hex(container))throw Error('G2_003_API_CONTAINER');
 const file=path.join(root,'scripts/test-g2-003-api-live-proof3.mjs');
 const result=executor(process.execPath,[file,container],{timeout:180000,limit:64*1024});
 const protocolFailure=code=>{
  const error=Error(code);
  const bounded={status:Number.isSafeInteger(result?.status)?result.status:null,
   signal:typeof result?.signal==='string'&&result.signal.length<=16?result.signal:null,
   stdout:Buffer.isBuffer(result?.stdout)?result.stdout.subarray(0,64*1024):Buffer.alloc(0),
   stderr:Buffer.isBuffer(result?.stderr)?result.stderr.subarray(0,64*1024):Buffer.alloc(0)};
  error.apiFailure=Object.freeze({...classifyApiFailure(bounded),stage:'UNCLASSIFIED',class:'PROTOCOL'});
  throw error;
 };
 if(!result||!Buffer.isBuffer(result.stdout)||!Buffer.isBuffer(result.stderr)
  ||result.stdout.length>64*1024||result.stderr.length>64*1024)protocolFailure('G2_003_API_PROCESS_SHAPE');
 if(result.error||result.status!==0||result.signal!==null||result.stderr.length!==0){
  const error=Error('G2_003_API_PROCESS');
  error.apiFailure=classifyApiFailure(result);
  throw error;
 }
 const line=result.stdout.toString('utf8');
 if(!Buffer.from(line).equals(result.stdout)||line.indexOf('\n')!==line.length-1)
  protocolFailure('G2_003_API_OUTPUT');
 let value;
 try{value=JSON.parse(line.slice(0,-1));
  exact(value,['schema','outcome','owners','service_reads','confirmations','denials','denial_state_checks','state_before_sha256',
   'state_after_sha256','query_calls'],'G2_003_API_KEYS');
  if(value.schema!=='G2_003_API_LIVE_PROOF_PROOF3/v1'||value.outcome!=='PASS'||value.owners!==2
   ||value.service_reads!==1||value.confirmations!==2||value.denials!==15
   ||value.denial_state_checks!==value.denials
   ||!hex(value.state_before_sha256)||value.state_before_sha256!==value.state_after_sha256
   ||!Number.isSafeInteger(value.query_calls)||value.query_calls<20)throw Error('G2_003_API_PROOF');
 }catch{protocolFailure('G2_003_API_PROOF_PROTOCOL');}
 return Object.freeze({status:'PASS',source_sha256:hash(read('scripts/test-g2-003-api-live-proof3.mjs')),
  stdout_sha256:hash(result.stdout),proof:value});
}
const assertion=(identity,predicate)=>Buffer.from(`\\set ON_ERROR_STOP on\ndo $g2_003_assert$ begin\n if not (${predicate}) then raise exception 'G2_003_ASSERTION_FAILED:${identity}'; end if;\nend $g2_003_assert$;\n`);
const fresh=assertion('fresh',"to_regnamespace('storage') is null and to_regnamespace('veroxa_tenant') is null and to_regnamespace('veroxa_truth') is null and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))");
const post=assertion('post-proof',"(select count(*) from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))=3 and (select relrowsecurity and relforcerowsecurity from pg_class where oid='veroxa_truth.evidence_events'::regclass) is true");
const cleanup=Buffer.concat([Buffer.from('\\set ON_ERROR_STOP on\nset client_min_messages = warning;\ndrop schema if exists veroxa_truth cascade;\ndrop schema if exists veroxa_tenant cascade;\ndrop schema if exists storage cascade;\ndrop role if exists veroxa_product_runtime;\ndrop role if exists authenticated;\ndrop role if exists anon;\n'),
 assertion('cleanup',"to_regnamespace('veroxa_truth') is null and to_regnamespace('veroxa_tenant') is null and to_regnamespace('storage') is null and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))")]);

async function main(){
 const evidence={schema:'G2_003_DISPOSABLE_RUNTIME_EVIDENCE_PROOF3/v1',outcome:'FAILED_BEFORE_SQL',
  sql_started:false,repository:REPOSITORY,ref:REF,groups:[],api:'NOT_RUN',cleanup:'NOT_ATTEMPTED',
  in_job_github_api_reads:0,network_authority:'NONE'};
 let verifiedContainer=null;
 try{
  const run=validateNativeRunContext(process.env);
  if(process.version!=='v24.19.0'||!fs.realpathSync(process.execPath).endsWith('/node/24.19.0/x64/bin/node')
   ||fs.statSync(process.execPath).size!==NODE_BYTES||hash(fs.readFileSync(process.execPath))!==NODE_SHA256)
   throw Error('G2_003_NODE_IDENTITY');
  const bytes=read(ACTIVATION_PATH);
  if(bytes.length>128*1024)throw Error('G2_003_MARKER_BOUNDS');
  const activation=JSON.parse(bytes.toString('utf8'));
  validateActivation(activation);
  if(bytes.toString('utf8')!==canonical(activation))throw Error('G2_003_MARKER_CANONICAL');
  const head=cmd('/usr/bin/git',['rev-parse','HEAD']);
  if(head!==run.head||cmd('/usr/bin/git',['status','--porcelain=v1'])!=='')throw Error('G2_003_HEAD');
  const parents=cmd('/usr/bin/git',['show','-s','--format=%P','HEAD']).split(' ').filter(Boolean);
  if(parents.length!==1||parents[0]!==activation.carrier.parent_commit)throw Error('G2_003_PARENT');
  if(cmd('/usr/bin/git',['rev-parse',`${parents[0]}^{tree}`])!==activation.carrier.tree)
   throw Error('G2_003_PARENT_TREE');
  if(cmd('/usr/bin/git',['diff-tree','--no-commit-id','--name-status','-r',parents[0],head])!==`A\t${ACTIVATION_PATH}`)
   throw Error('G2_003_ACTIVATION_DELTA');
  const carrier=validateCarrierSource(root,{activation:true});
  if(carrier.candidate.tree!==activation.carrier.tree
   ||carrier.candidate.manifest_sha256!==activation.carrier.manifest_sha256
   ||canonical(carrier.additions)!==canonical([...activation.carrier.additions].sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path)))))
   throw Error('G2_003_CARRIER_IDENTITY');
  const inspected=JSON.parse(cmd('/usr/bin/docker',['inspect',run.container]));
  const images=JSON.parse(cmd('/usr/bin/docker',['image','inspect',IMAGE]));
  if(!Array.isArray(inspected)||inspected.length!==1)throw Error('G2_003_CONTAINER_INSPECT');
  validateRuntimeImageIdentity(run.container,inspected[0],images);
  verifiedContainer=run.container;
  if(!cmd('/usr/bin/docker',['top',verifiedContainer,'-eo','pid,args']).includes('postgres')
   ||cmd('/usr/bin/docker',['exec',verifiedContainer,'readlink','-f','/usr/local/bin/psql'])!=='/usr/local/bin/psql'
   ||!cmd('/usr/bin/docker',['exec',verifiedContainer,'/usr/local/bin/pg_isready','-h','/var/run/postgresql','-U','postgres']).includes('accepting connections')
   ||!cmd('/usr/bin/docker',['exec',verifiedContainer,'/usr/local/bin/psql','--version']).includes('17.11'))
   throw Error('G2_003_SERVER_IDENTITY');
  evidence.sql_started=true;evidence.outcome='SQL_RUNNING';
  const plan=[['fresh-instance',fresh],
   ['bootstrap',read('supabase/bootstrap/g2_002_disposable_bootstrap.sql')],
   ['tenant-migration',read('supabase/migrations/20260926235500_g2_002_tenant_isolation.sql')],
   ['truth-migration',read('supabase/migrations/20260928190000_g2_003_truth_ledger.sql')],
   ['truth-sql-proof',read('supabase/tests/g2_003_truth_ledger.sql')],
   ['temporal-boundary',read('supabase/tests/g2_003_truth_temporal_boundary.sql')],
   ['post-proof-readback',post]];
  for(const [label,source]of plan)evidence.groups.push(executeSqlGroup(verifiedContainer,label,source));
  evidence.api=executeApiLiveProof(verifiedContainer);
  if(evidence.api.status!=='PASS')throw Error('G2_003_API_NOT_PASS');
  evidence.outcome='PASS_BEFORE_CLEANUP';
 }catch(error){evidence.outcome=evidence.sql_started?'FAILED_AFTER_SQL':'FAILED_BEFORE_SQL';
  if(error.apiFailure)evidence.api_failure=error.apiFailure;
  evidence.error=String(error?.message??error).slice(0,512);}
 finally{
  if(verifiedContainer!==null){
   try{evidence.groups.push(executeSqlGroup(verifiedContainer,'cleanup',cleanup));evidence.cleanup='COMPLETE';}
   catch(error){evidence.cleanup='FAILED';evidence.cleanup_error=String(error?.message??error).slice(0,512);
    evidence.outcome='FAILED_CLEANUP';}
  }
  if(evidence.outcome==='PASS_BEFORE_CLEANUP'&&evidence.cleanup==='COMPLETE'
    &&evidence.groups.length===SQL_GROUPS.length&&evidence.api?.status==='PASS')evidence.outcome='PASS';
  process.stdout.write(`${canonical(evidence)}\n`);
  if(evidence.outcome!=='PASS')process.exitCode=1;
 }
}
if(process.argv[1]&&import.meta.url===new URL(`file://${path.resolve(process.argv[1])}`).href)await main();
