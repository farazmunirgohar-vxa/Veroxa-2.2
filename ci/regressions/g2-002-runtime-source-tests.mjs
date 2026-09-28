import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {HUMAN_PERMISSIONS,SERVICE_PERMISSIONS} from '../../product-os/tenant/schema.mjs';
import {CONTEXT_SCHEMA,OWNERSHIP_SCHEMA,FEATURE_FLAGS} from '../../product-os/tenant/schema.mjs';
import {createTenantApiGuard,createPostgresTenantApiGuard} from '../../product-os/tenant/api-guard.mjs';
import {createPostgresScopeAdapter,SOURCE_ONLY_SERVER_IDENTITY_REQUIRED,requireIndependentServerIdentity} from '../../product-os/tenant/postgres-resolvers.mjs';
import {SCHEMA_VERSIONS,FEATURE_FLAGS as IDENTITY_FLAGS,computeEvidenceDigest,createAuthorityDeriver} from '../../product-os/identity/index.mjs';
import {parseBackendFrames} from '../../scripts/test-g2-002-postgres.mjs';
import {canonicalSqlHash,validateSemanticFiles,validateRuntimeSource,FUTURE_PROOF_ROUTE,FUTURE_PROOF_REF,
  FUTURE_PROOF_CONCURRENCY,CONSUMED_PROOF_ROUTES} from './g2-002-runtime-source-contract.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const liveRunnerPath=path.join(root,'scripts/test-g2-002-postgres-live.mjs');
const liveRunner=fs.existsSync(liveRunnerPath)?await import(`${pathToFileURL(liveRunnerPath).href}?image-guard-tests=1`):null;
const original=Object.freeze({
  migration:read('supabase/migrations/20260926235500_g2_002_tenant_isolation.sql'),
  proof:read('supabase/tests/g2_002_tenant_isolation.sql'),
  api:read('product-os/tenant/api-guard.mjs'),
  resolvers:read('product-os/tenant/postgres-resolvers.mjs'),
  postgres_harness:read('scripts/test-g2-002-postgres.mjs'),
  contract:read('docs/contracts/ARCH-TENANT-RUNTIME.md')
});
const reject=(key,mutate)=>assert.throws(()=>validateSemanticFiles({...original,[key]:mutate(original[key])}));
const NOW=2_000_000_000;

function identityEvidence(tenant='restaurant.alpha') {
  const subject=`person.${tenant}`,membership=`member.${tenant}`;
  const core={
    humanIdentity:{schema_version:SCHEMA_VERSIONS.humanIdentity,kind:'human',identity_id:subject,status:'active',identity_version:1},
    serviceIdentity:null,
    membership:{schema_version:SCHEMA_VERSIONS.membership,kind:'membership',membership_id:membership,identity_id:subject,status:'active',membership_version:1,feature_flags:{...IDENTITY_FLAGS}},
    roleEvidence:{schema_version:SCHEMA_VERSIONS.roleEvidence,kind:'role_evidence',membership_id:membership,role:'restaurant_owner',status:'active',role_evidence_version:1},
    session:{schema_version:SCHEMA_VERSIONS.sessionEvidence,kind:'session_evidence',issuer:'issuer.synthetic',subject,audience:'product.identity',issued_at:NOW-10,expires_at:NOW+300,session_id:`session.${tenant}`,session_version:1,authentication_class:'owner_login',revocation_state:'active',role_evidence_version:1,nonce:`nonce.${tenant}`}
  };
  return {...core,session:{...core.session,evidence_digest:computeEvidenceDigest(core)}};
}

if(liveRunner){
  const {IMAGE,validateRuntimeImageIdentity,snapshotProcessResult,validateSqlGroupOutput,executeSqlPlan,SQL_GROUP_LABELS}=liveRunner;
  const digest=IMAGE.split('@')[1],containerId='a'.repeat(64),imageId=`sha256:${'b'.repeat(64)}`;
  const container=()=>({Id:containerId,Config:{Image:IMAGE},State:{Running:true,Health:{Status:'healthy'}},Image:imageId});
  const images=repoDigests=>[{Id:imageId,RepoDigests:repoDigests}];
  const copy=value=>structuredClone(value);

  test('Repair13/14 image guard accepts official JSON forms and bounds transparent proxies',()=>{
    const aliases=['postgres','library/postgres','docker.io/library/postgres','index.docker.io/library/postgres'];
    for(const alias of aliases)assert.equal(validateRuntimeImageIdentity(containerId,container(),images([`${alias}@${digest}`])),true);
    assert.equal(validateRuntimeImageIdentity(containerId,container(),images(aliases.map(alias=>`${alias}@${digest}`))),true);
    const nullRecord=value=>Object.assign(Object.create(null),value);
    const nullContainer=nullRecord({Id:containerId,Config:nullRecord({Image:IMAGE}),State:nullRecord({Running:true,Health:nullRecord({Status:'healthy'})}),Image:imageId});
    assert.equal(validateRuntimeImageIdentity(containerId,nullContainer,[nullRecord({Id:imageId,RepoDigests:[`postgres@${digest}`]})]),true);
    // A transparent Proxy can mirror all prototype/descriptor operations. This is an
    // explicit JavaScript limitation, not evidence or a claim that proxies are rejected.
    assert.equal(validateRuntimeImageIdentity(containerId,new Proxy(container(),{}),[new Proxy(images([`postgres@${digest}`])[0],{})]),true);
  });

  test('Repair16 terminal evidence rejects stale PASS marker normalization and pseudo-signals',()=>{
    const expected='G2_002_DB_MARKER/v1|group=fresh-instance|db=postgres|user=postgres|server=170011';
    assert.equal(validateSqlGroupOutput('fresh-instance',Buffer.from(`${expected}\n`)),expected);
    for(const value of [` ${expected}\n`,`${expected} \n`,`\t${expected}\t\n`,`${expected}\r\n`,
      `${expected}\n${expected}\n`,`prefix${expected}\n`,`${expected}suffix\n`,`${expected}\nextra\n`,`${expected}\n\n`,expected]){
      assert.throws(()=>validateSqlGroupOutput('fresh-instance',Buffer.from(value)));
    }
    const processResult={status:0,signal:null,stdout:Buffer.from(`${expected}\n`),stderr:Buffer.alloc(0)};
    for(const signal of ['','SIG','sigterm','SIGTHISISNOTAREALSIGNAL','SIG1',`SIG${'A'.repeat(100000)}`]){
      assert.throws(()=>snapshotProcessResult({...processResult,signal},'REPAIR16',256*1024));
    }
    for(const signal of ['SIGTERM','SIGKILL','SIGCHLD'])assert.equal(snapshotProcessResult({...processResult,status:null,signal},'REPAIR16',256*1024).signal,signal);

    const sources={bootstrap:Buffer.from('select 1;\n'),migration:Buffer.from('select 2;\n'),proof:Buffer.from('select 3;\n')};
    const marker=label=>`G2_002_DB_MARKER/v1|group=${label}|db=postgres|user=postgres|server=170011`;
    const executor=(_container,_args,options)=>{const label=options.input.toString('utf8').match(/group=([^|']+)/)?.[1];
      return {status:0,signal:null,stdout:Buffer.from(`${marker(label)}\n`),stderr:Buffer.alloc(0)};};
    const clean=()=>({schema:'test',outcome:'FAILED_BEFORE_SQL',sql_started:false,groups:[],cleanup:'NOT_ATTEMPTED'});
    const passed=executeSqlPlan(clean(),'b'.repeat(64),sources,executor);
    assert.equal(passed.outcome,'PASS');assert.deepEqual(passed.groups.map(group=>group.label),SQL_GROUP_LABELS);
    for(const field of ['failed_group','cleanup_failed_group','error','cleanup_error'])assert.equal(Object.hasOwn(passed,field),false);
    for(const field of ['failed_group','cleanup_failed_group','error','cleanup_error']){
      const stale=clean();stale[field]={label:'proof'};assert.throws(()=>executeSqlPlan(stale,'b'.repeat(64),sources,executor),/G2_002_SQL_PLAN_ENTRY_STALE/);
    }
    for(const mutate of [value=>{value.outcome='PASS_BEFORE_CLEANUP';},value=>{value.cleanup='COMPLETE';},value=>{value.groups.push({label:'proof'});}]){
      const stale=clean();mutate(stale);assert.throws(()=>executeSqlPlan(stale,'b'.repeat(64),sources,executor),/G2_002_SQL_PLAN_ENTRY/);
    }
  });

  test('Repair13/14 image guard rejects malformed, ambiguous, wrong or weakened RepoDigests',()=>{
    const wrongDigest=`sha256:${'0'.repeat(64)}`;
    const rejected=[
      undefined,null,{},'',[],['postgres'],['postgres@'],[`postgres@sha256:${'a'.repeat(63)}`],
      [`postgres@sha256:${'A'.repeat(64)}`],[`postgres@sha512:${'a'.repeat(64)}`],
      [`postgres:17.11-alpine3.24@${digest}`],[`postgres@@${digest}`],[`postgres@${digest}@extra`],
      [`evil/postgres@${digest}`],[`postgres.evil@${digest}`],[`evilpostgres@${digest}`],
      [`docker.io/library/postgres.evil@${digest}`],[`docker.io/library/postgres/extra@${digest}`],
      [`postgres@${wrongDigest}`],[`postgres@${digest}`,`evil/postgres@${digest}`],
      [`postgres@${digest}`,`library/postgres@${wrongDigest}`]
    ];
    for(const repoDigests of rejected)assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),images(repoDigests)));
    for(const expected of [
      'postgres:17.11-alpine3.24',`postgres@${digest}`,`evil/postgres:17.11-alpine3.24@${digest}`,
      `postgres:17.11-alpine3.24@@${digest}`,`postgres:17.11-alpine3.24@sha256:${'A'.repeat(64)}`,
      `postgres:17.11-alpine3.24@sha256:${'a'.repeat(63)}`
    ]){
      const value=container();value.Config.Image=expected;
      assert.throws(()=>validateRuntimeImageIdentity(containerId,value,images([`postgres@${digest}`])));
    }
  });

  test('Repair13/14 image guard binds own plain container, nested state and image data',()=>{
    const valid=()=>images([`postgres@${digest}`]);
    assert.throws(()=>validateRuntimeImageIdentity('c'.repeat(64),container(),valid()));
    for(const mutate of [
      value=>{value.Id='c'.repeat(64);},value=>{value.Config.Image=`postgres:other@${digest}`;},
      value=>{value.State.Running=false;},value=>{value.State.Health.Status='starting';},
      value=>{value.Image=`sha256:${'c'.repeat(64)}`;},value=>{value.Image='b'.repeat(64);}
    ]){
      const value=container();mutate(value);assert.throws(()=>validateRuntimeImageIdentity(containerId,value,valid()));
    }
    for(const mutate of [
      value=>{value[0].Id=`sha256:${'c'.repeat(64)}`;},value=>value.push(copy(value[0])),
      value=>{value[0].Id='b'.repeat(64);}
    ]){
      const value=valid();mutate(value);assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),value));
    }
    for(const value of [undefined,null,{},[]])assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),value));

    const inherited=[
      ()=>Object.create(container()),
      ()=>{const value=container();value.Config=Object.create(value.Config);return value;},
      ()=>{const value=container();value.State=Object.create(value.State);return value;},
      ()=>{const value=container();value.State.Health=Object.create(value.State.Health);return value;}
    ];
    for(const make of inherited)assert.throws(()=>validateRuntimeImageIdentity(containerId,make(),valid()));
    const inheritedImage=Object.create(valid()[0]);
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),[inheritedImage]));

    class ContainerRecord {constructor(){Object.assign(this,container());}}
    class ImageRecord {constructor(){Object.assign(this,valid()[0]);}}
    assert.throws(()=>validateRuntimeImageIdentity(containerId,new ContainerRecord(),valid()));
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),[new ImageRecord()]));

    for(const make of [
      ()=>{const value=container();Object.setPrototypeOf(value.Config,{custom:true});return [value,valid()];},
      ()=>{const value=container();Object.setPrototypeOf(value.State,{custom:true});return [value,valid()];},
      ()=>{const value=container();Object.setPrototypeOf(value.State.Health,{custom:true});return [value,valid()];},
      ()=>{const value=valid();Object.setPrototypeOf(value[0],{custom:true});return [container(),value];}
    ]){const [record,image]=make();assert.throws(()=>validateRuntimeImageIdentity(containerId,record,image));}

    const accessorCases=[
      [()=>container(),value=>value,'Id'],[()=>container(),value=>value,'Config'],
      [()=>container(),value=>value,'State'],[()=>container(),value=>value.State,'Health'],
      [()=>container(),value=>value.State,'Running'],[()=>container(),value=>value.State.Health,'Status'],
      [()=>container(),value=>value.Config,'Image'],[()=>container(),value=>value,'Image']
    ];
    for(const [make,select,key] of accessorCases){
      const value=make(),target=select(value),prior=Object.getOwnPropertyDescriptor(target,key).value;let calls=0;
      Object.defineProperty(target,key,{configurable:true,enumerable:true,get(){calls++;return prior;},set(){calls++;}});
      assert.throws(()=>validateRuntimeImageIdentity(containerId,value,valid()));assert.equal(calls,0);
    }
    for(const key of ['Id','RepoDigests']){
      const value=valid(),target=value[0],prior=Object.getOwnPropertyDescriptor(target,key).value;let calls=0;
      Object.defineProperty(target,key,{configurable:true,enumerable:true,get(){calls++;return prior;},set(){calls++;}});
      assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),value));assert.equal(calls,0);
    }

    class DigestArray extends Array {}
    class ImageArray extends Array {}
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),[{
      Id:imageId,RepoDigests:DigestArray.from([`postgres@${digest}`])
    }]));
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),ImageArray.from(valid())));
    const customImages=valid();Object.setPrototypeOf(customImages,{custom:true});
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),customImages));
    const customDigests=[`postgres@${digest}`];Object.setPrototypeOf(customDigests,{custom:true});
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),images(customDigests)));
    const accessorDigests=[`postgres@${digest}`];let digestCalls=0;
    Object.defineProperty(accessorDigests,'0',{configurable:true,enumerable:true,get(){digestCalls++;return `postgres@${digest}`;},set(){digestCalls++;}});
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),images(accessorDigests)));assert.equal(digestCalls,0);
    const accessorImages=valid();const first=accessorImages[0];let imageCalls=0;
    Object.defineProperty(accessorImages,'0',{configurable:true,enumerable:true,get(){imageCalls++;return first;},set(){imageCalls++;}});
    assert.throws(()=>validateRuntimeImageIdentity(containerId,container(),accessorImages));assert.equal(imageCalls,0);
  });
}

function postgresIntegration() {
  const real=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',expectedAudience:'product.identity',clock:()=>NOW,
    verifyAuthenticatedEvidence:value=>({authenticated:true,evidence_digest:value.evidence_digest})});
  let identityCalls=0,contextVersion='7',ownershipVersion='3',contextSchema=CONTEXT_SCHEMA,ownershipSchema=OWNERSHIP_SCHEMA;
  let contextStatus='active',queryFailure=false,queryGate=null,queryEntered=null,queryCalls=0,reads=0,commits=0;
  const identityDeriver=Object.freeze({deriveAuthority(value){identityCalls++;return real.deriveAuthority(value);}});
  const query=async request=>{
    queryCalls++;
    if(queryEntered)queryEntered();
    if(queryGate)await queryGate;
    if(queryFailure)throw Error('synthetic-query-failure');
    if(request.name==='g2_002_context_v1'){
      if(contextStatus==='missing')return {rows:[]};
      return {rows:[{schema_version:contextSchema,principal_kind:'human',principal_ref_sha256:request.values[0],identity_evidence_digest:request.values[1],tenant_id:'restaurant.alpha',tenant_status:contextStatus,
        context_version:contextVersion,membership_id:'member.restaurant.alpha',membership_version:'1',role:'restaurant_owner',service_class:null,
        permissions:['data:read','data:write','storage:read','storage:write','prompts:read','reports:read','work:read'],feature_flags:{...FEATURE_FLAGS},expires_at:String(NOW+120)}]};
    }
    return {rows:[{schema_version:ownershipSchema,tenant_id:request.values[0],family:request.values[1],object_id:request.values[2],status:'active',ownership_version:ownershipVersion,context_version:String(request.values[3]),expires_at:String(NOW+120)}]};
  };
  const rows=new Map([['restaurant.alpha/data/object.main',{tenant_id:'restaurant.alpha',family:'data',object_id:'object.main',version:1,content:{ok:true}}]]);
  const guard=createPostgresTenantApiGuard({identityDeriver,query,clock:()=>NOW,
    readObject:async({target})=>{reads++;return rows.get(`${target.tenant_id}/${target.family}/${target.object_id}`);},
    commitCreate:async()=>{commits++;throw Error('unexpected');},commitUpdate:async()=>{commits++;throw Error('unexpected');}});
  const evidence=identityEvidence(),target={tenant_id:'restaurant.alpha',family:'data',action:'read',object_id:'object.main'};
  return {guard,identityDeriver,query,evidence,target,get counts(){return {identityCalls,queryCalls,reads,commits};},
    setContextVersion:value=>{contextVersion=value;},setOwnershipVersion:value=>{ownershipVersion=value;},setContextSchema:value=>{contextSchema=value;},setOwnershipSchema:value=>{ownershipSchema=value;},setStatus:value=>{contextStatus=value;},
    failQuery:value=>{queryFailure=value;},gate(value,entered){queryGate=value;queryEntered=entered;}};
}

test('exact 430-file source plus ten admitted runtime files',()=>{
  const result=validateRuntimeSource(root);assert.equal(result.source.files,430);assert.equal(result.candidate.files,440);
  assert.equal(result.source.tree,'821cec47eea32412a650d19d43ada2f20492808f');
  assert.equal(result.source.manifest,'14a31016b927b0fd39e55af58b989709641e7fc0c26209105eb34146e0c48a89');
});

test('proof8 route is singular and all earlier proof routes remain consumed',()=>{
  const workflow=read('.github/workflows/g2-002-runtime.yml');
  const runner=read('scripts/test-g2-002-postgres-live.mjs');
  assert(workflow.includes(`branches:\n      - ${FUTURE_PROOF_ROUTE}`));
  assert(workflow.includes(`github.ref == '${FUTURE_PROOF_REF}'`));
  assert(workflow.includes(`group: ${FUTURE_PROOF_CONCURRENCY}`));
  assert(runner.includes(`BRANCH = '${FUTURE_PROOF_ROUTE}'`));
  for(const route of CONSUMED_PROOF_ROUTES)assert.equal(workflow.includes(route),false,route);
  assert.equal(workflow.includes('runtime/g2-002-disposable-*'),false);
  assert.doesNotThrow(()=>validateRuntimeSource(root));
});

test('immutable permission matrix is exact',()=>{
  assert.deepEqual(HUMAN_PERMISSIONS,['data:read','data:write','storage:read','storage:write','prompts:read','reports:read','work:read']);
  assert.deepEqual(SERVICE_PERMISSIONS,['data:read']);
});

test('benign SQL comments preserve canonical semantics',()=>{
  assert.equal(canonicalSqlHash(original.migration),canonicalSqlHash(`-- benign reviewer note\n${original.migration}\n/* benign */\n`));
  validateSemanticFiles({...original,migration:`-- benign reviewer note\n${original.migration}`});
});

test('Repair1 action and output row are snapshotted around awaits',async()=>{
  let release; const wait=new Promise(resolve=>{release=resolve;}); let reads=0,writes=0;
  const guard=createTenantApiGuard({deriveScope:async({target})=>{await wait;return {decision:'allow',tenant_id:target.tenant_id,target:{...target},allowed:[{tenant_id:target.tenant_id,family:target.family,action:target.action}]}},
    readObject:async({target})=>{reads++;return {tenant_id:target.tenant_id,family:target.family,object_id:target.object_id,version:1,content:{ok:true}}},
    commitCreate:async()=>{writes++;throw Error('unexpected');},commitUpdate:async()=>{writes++;throw Error('unexpected');}});
  const request={identityEvidence:{tenant_id:'tenant.alpha'},target:{tenant_id:'tenant.alpha',family:'data',action:'read',object_id:'object.main'}};
  const pending=guard.read(request);request.target.action='write';release();const row=await pending;
  assert.equal(row.tenant_id,'tenant.alpha');assert.equal(reads,1);assert.equal(writes,0);assert(Object.isFrozen(row));
});

test('Repair1/2 accessors, response factories and effectful proposals deny before commit',async()=>{
  let commits=0;const scope=target=>({decision:'allow',tenant_id:target.tenant_id,target:{...target},allowed:[{tenant_id:target.tenant_id,family:target.family,action:target.action}]});
  const guard=createTenantApiGuard({deriveScope:async({target})=>scope(target),readObject:async({target})=>({tenant_id:target.tenant_id,family:target.family,object_id:target.object_id,version:1,content:{ok:true}}),commitCreate:async()=>{commits++;},commitUpdate:async()=>{commits++;}});
  const request={identityEvidence:{ok:true},target:{tenant_id:'tenant.alpha',family:'data',action:'write',object_id:'object.main'},body:{ok:true},expected_version:1};
  Object.defineProperty(request.body,'trap',{enumerable:true,get(){commits++;return true;}});
  await assert.rejects(()=>guard.update(request));assert.equal(commits,0);
  await assert.rejects(()=>guard.update({identityEvidence:{},target:{tenant_id:'tenant.alpha',family:'data',action:'write',object_id:'object.main'},body:{nested:{tenant_id:'tenant.beta'}},expected_version:1}));assert.equal(commits,0);
});

test('Repair2/3 nested aliases, receipts and secrets deny',()=>{
  for(const key of ['tenantId','restaurant_id','receipt','api_token']) reject('api',source=>source.replace("const content = capture(body, 'cross_tenant_reference');",`const content = capture(body, 'cross_tenant_reference'); // remove ${key}`));
});

test('Repair3/4 owner, prefix, OR TRUE, RLS and policy overrides reject',()=>{
  reject('migration',s=>s.replace("and owner_id::text = veroxa_tenant.jwt_subject()::text","and true"));
  reject('migration',s=>s.replace("and split_part(name, '/', 1) = veroxa_tenant.current_tenant_id()","or true"));
  reject('migration',s=>s.replace('force row level security','disable row level security'));
  reject('migration',s=>s.replace('create policy g2_002_objects_select','create policy g2_002_objects_select_old'));
});

test('Repair4/5 function security, role attributes, grants and schema usage reject',()=>{
  reject('migration',s=>s.replace('security definer','security invoker'));
  reject('migration',s=>s.replace('nobypassrls','bypassrls'));
  reject('migration',s=>s.replace('noinherit','inherit'));
  reject('migration',s=>s.replace('nologin','login'));
  reject('migration',s=>s.replace('grant usage on schema veroxa_tenant to authenticated, veroxa_product_runtime;','revoke usage on schema veroxa_tenant from veroxa_product_runtime;'));
  reject('migration',s=>s.replace('grant select on veroxa_tenant.objects to veroxa_product_runtime;','grant all on veroxa_tenant.objects to veroxa_product_runtime;'));
});

test('Repair5 role/session resets and standard-string semicolon smuggling reject',()=>{
  reject('migration',s=>s.replace('commit;',"select 'safe; alter role veroxa_product_runtime bypassrls';\ncommit;"));
  reject('migration',s=>s.replace('revoke set on parameter role','grant set on parameter role'));
  reject('migration',s=>s.replace('session_authorization','session_authorization_changed'));
});

test('Repair5/6 proof oracle and prepareCreate contract weakening reject',()=>{
  reject('proof',s=>s.replace('if allowed then raise exception','if false and allowed then raise exception'));
  reject('contract',s=>s.replace('side-effect-free internal `prepareCreate`','caller-supplied effect-capable `prepareCreate`'));
  reject('contract',s=>s.replace('Callers cannot supply a response factory','Callers may supply a response factory'));
});

test('Repair6/7 exact carrier contract rejects path, environment, symlink and reopen weakening',()=>{
  reject('postgres_harness',s=>s.replace("const FORBIDDEN_ENV = ['PGHOST'","const FORBIDDEN_ENV = ['IGNORED'"));
  reject('resolvers',s=>s.replace('fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW','fs.constants.O_RDONLY'));
  reject('resolvers',s=>s.replace('fst.nlink !== 1','false'));
  reject('resolvers',s=>s.replace('fst.dev !== lst.dev || fst.ino !== lst.ino','false'));
});

test('Repair8 caller-selected executable/digest/runtime identity is absent',()=>{
  assert(!original.postgres_harness.includes('PSQL_PATH'));assert(!original.postgres_harness.includes('PSQL_SHA256'));
  assert(!original.postgres_harness.includes('spawn'));assert(!original.postgres_harness.includes("from 'node:net'"));
  assert(original.resolvers.includes('const pathname = ADMITTED_NODE.path'));
});

test('Repair9 PostgreSQL protocol parser is bounded and fail closed',()=>{
  const auth=Buffer.alloc(9);auth[0]='R'.charCodeAt(0);auth.writeUInt32BE(8,1);auth.writeUInt32BE(0,5);
  assert.deepEqual(parseBackendFrames(auth),[{type:'R',auth:0}]);
  assert.throws(()=>parseBackendFrames(Buffer.from([82,0,0,0,3])));
  assert.throws(()=>parseBackendFrames(Buffer.from([88,0,0,0,4])));
});

test('Repair9 coherent fake server refuses before any socket/database start',()=>{
  assert.throws(()=>requireIndependentServerIdentity({host:'127.0.0.1',port:5432,nonce:'fake',rows:[['postgres','16','1','1']]}),
    error=>error.code===SOURCE_ONLY_SERVER_IDENTITY_REQUIRED);
  assert(!original.postgres_harness.includes('EXECUTED_DISPOSABLE_ONLY'));
});

test('Repair11 async adapter composes the real identity deriver, resolvers and API guard once',async()=>{
  const h=postgresIntegration();
  const row=await h.guard.read({identityEvidence:h.evidence,target:h.target});
  assert.equal(row.tenant_id,'restaurant.alpha');assert(Object.isFrozen(row)&&Object.isFrozen(row.content));
  assert.deepEqual(h.counts,{identityCalls:1,queryCalls:2,reads:1,commits:0});
  assert.equal(Object.values(row).some(value=>value instanceof Promise),false);
  h.guard.requireContextVersion(crypto.createHash('sha256').update('person.restaurant.alpha').digest('hex'),8);
  await assert.rejects(()=>h.guard.read({identityEvidence:h.evidence,target:h.target}),error=>error.code==='role_denied');
  assert.deepEqual(h.counts,{identityCalls:2,queryCalls:4,reads:1,commits:0});
  h.setContextVersion('8');h.guard.requireObjectVersion('data','object.main',4);
  await assert.rejects(()=>h.guard.read({identityEvidence:h.evidence,target:h.target}),error=>error.code==='cross_tenant_reference');
  assert.deepEqual(h.counts,{identityCalls:3,queryCalls:6,reads:1,commits:0});
  h.setOwnershipVersion('4');await h.guard.read({identityEvidence:h.evidence,target:h.target});
  assert.deepEqual(h.counts,{identityCalls:4,queryCalls:8,reads:2,commits:0});
});

test('Repair11 adapter denies concurrency, recursion, query failure and stale-slot reuse',async()=>{
  const h=postgresIntegration();let release,entered;const gate=new Promise(resolve=>{release=resolve}),started=new Promise(resolve=>{entered=resolve});h.gate(gate,entered);
  const first=h.guard.read({identityEvidence:h.evidence,target:h.target});await started;
  await assert.rejects(()=>h.guard.read({identityEvidence:h.evidence,target:h.target}),error=>error.code==='role_denied');
  release();h.gate(null,null);await first;assert.equal(h.counts.reads,1);
  h.failQuery(true);await assert.rejects(()=>h.guard.read({identityEvidence:h.evidence,target:h.target}));h.failQuery(false);
  await h.guard.read({identityEvidence:h.evidence,target:h.target});assert.equal(h.counts.reads,2);

  let adapter;let recurse=true;const query=async request=>{
    if(recurse){recurse=false;await assert.rejects(()=>adapter.deriveScope({identityEvidence:h.evidence,target:h.target}),error=>error.code==='role_denied');}
    return h.query(request);
  };
  adapter=createPostgresScopeAdapter({identityDeriver:h.identityDeriver,query,clock:()=>NOW});
  const scope=await adapter.deriveScope({identityEvidence:h.evidence,target:h.target});
  assert.equal(scope.decision,'allow');assert(Object.isFrozen(scope));
});

test('Repair11 rows require schemas and canonical safe PostgreSQL bigints',async()=>{
  for(const mutate of [
    h=>h.setContextSchema('wrong'),h=>h.setOwnershipSchema('wrong'),h=>h.setContextVersion('01'),
    h=>h.setContextVersion('9007199254740992'),h=>h.setOwnershipVersion('-1'),h=>h.setOwnershipVersion('1.0')
  ]){
    const h=postgresIntegration();mutate(h);await assert.rejects(()=>h.guard.read({identityEvidence:h.evidence,target:h.target}));
    assert.equal(h.counts.reads,0);assert.equal(h.counts.commits,0);
  }
  for(const status of ['missing','revoked']){
    const h=postgresIntegration();h.setStatus(status);await assert.rejects(()=>h.guard.read({identityEvidence:h.evidence,target:h.target}));
    assert.equal(h.counts.reads,0);assert.equal(h.counts.commits,0);
  }
  const cross=postgresIntegration();await assert.rejects(()=>cross.guard.read({identityEvidence:cross.evidence,target:{...cross.target,tenant_id:'restaurant.beta'}}),error=>error.code==='cross_tenant_reference');
  assert.equal(cross.counts.reads,0);assert.equal(cross.counts.commits,0);
});

test('Repair11 semantic validator rejects all four defect regressions and accepts benign comments',()=>{
  reject('migration',s=>s.replace("'product.tenant/server-context/v1'", "'missing-context-schema'"));
  reject('migration',s=>s.replace('can_access_human','can_access'));
  reject('migration',s=>s.replace("a.family = 'data'",'a.family = requested_family'));
  reject('proof',s=>s.replace('g2_002_storage_positive_select','g2_002_storage_positive_select_deleted'));
  reject('proof',s=>s.replace('g2_002_storage_alpha_to_beta_select','g2_002_storage_alpha_to_beta_select_deleted'));
  reject('resolvers',s=>s.replace('await resolvers.resolveServerContext(authority)','resolvers.resolveServerContext(authority)'));
  reject('resolvers',s=>s.replace("exact(copy, ['schema_version'","exact(copy, ['schema_missing'"));
  assert.doesNotThrow(()=>validateSemanticFiles({...original,proof:`-- benign Repair11 note\n${original.proof}\n/* benign */\n`}));
});

test('Repair15 UUID owner assignments stay typed while session GUC casts remain text',()=>{
  const ownerAssignments=[
    "values('veroxa-media',source_tenant||'/object.main/new.jpg',principal,'{}')",
    "values('veroxa-media',target_tenant||'/object.main/cross.jpg',principal,'{}')",
    "values('veroxa-media',source_tenant||'/object.main/owner-mismatch.jpg',other_principal,'{}')",
    "values('veroxa-media',bad,principal,'{}')"
  ];
  for(const assignment of ownerAssignments)assert(original.proof.includes(assignment),assignment);
  assert.equal((original.proof.match(/set_config\('request\.jwt\.claim\.sub',principal::text,true\)/g)??[]).length,2);
  for(const [typed,textual] of [
    [ownerAssignments[0],ownerAssignments[0].replace("principal,'{}'","principal::text,'{}'")],
    [ownerAssignments[1],ownerAssignments[1].replace("principal,'{}'","principal::text,'{}'")],
    [ownerAssignments[2],ownerAssignments[2].replace("other_principal,'{}'","other_principal::text,'{}'")],
    [ownerAssignments[3],ownerAssignments[3].replace("principal,'{}'","principal::text,'{}'")]
  ])reject('proof',source=>source.replace(typed,textual));
  reject('proof',source=>source.replace("set_config('request.jwt.claim.sub',principal::text,true)","set_config('request.jwt.claim.sub',principal,true)"));
  for(const needle of ['g2_002_storage_cross_insert_changed_state','g2_002_storage_owner_mismatch_changed_state','g2_002_storage_path_changed_state'])
    reject('proof',source=>source.replace(needle,`${needle}_weakened`));
});

test('proof7 output repair keeps all five transaction-local claims while emitting no SELECT result rows',()=>{
  assert.equal((original.proof.match(/(?:^|\n)select\s+set_config\s*\(/gi)??[]).length,0);
  const claims=[
    ['human_acl_claim','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    ['service_acl_claim','cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
    ['human_claim','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    ['service_claim','cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
    ['stale_claim','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']
  ];
  for(const [label,principal] of claims){
    const exact=`do $${label}$ begin perform set_config('request.jwt.claim.sub','${principal}',true); end $${label}$;`;
    assert(original.proof.includes(exact),label);
    reject('proof',source=>source.replace(exact,`select set_config('request.jwt.claim.sub','${principal}',true);`));
    reject('proof',source=>source.replace(exact,exact.replace(',true)',',false)')));
  }
  assert.equal((original.proof.match(/do \$[^$]+\$ begin perform set_config\('request\.jwt\.claim\.sub'/g)??[]).length,5);
  assert.equal((original.proof.match(/perform set_config\('request\.jwt\.claim\.sub',principal::text,true\)/g)??[]).length,2);
});

test('Repair12 encoded traversal variants are denied by real RLS DML without state change',()=>{
  assert(original.migration.includes("and candidate !~ '%'"));
  assert(!original.migration.includes("and candidate !~ '(^|/)(%2e|%2f|%5c)' collate \"C\""));
  const specimens=[
    "/object.main/%2e%2e/x.jpg","/object.main/%2E%2E/x.jpg","/object.main/.%2e/x.jpg",
    "/object.main/x%2f../secret.jpg","/object.main/x%5C../secret.jpg","/object.main/%252e%252e/secret.jpg"
  ];
  for(const specimen of specimens)assert(original.proof.includes(`source_tenant||'${specimen}'`),specimen);
  const proof=original.proof.match(/foreach bad in array array[\s\S]*?end loop;/)?.[0] ?? '';
  assert.equal((proof.match(/insert into storage\.objects/g)??[]).length,1);
  assert.equal((proof.match(/jsonb_agg\(to_jsonb\(o\)/g)??[]).length,2);
  assert.equal(proof.includes("from storage.objects o where bucket_id='veroxa-media'"),false);
  assert(proof.includes("execute 'set local role authenticated'"));
  assert(proof.includes('after_state<>before_state'));
  reject('migration',s=>s.replace("and candidate !~ '%'","and candidate ~ '%'"));
  for(const specimen of specimens)reject('proof',s=>s.replace(`source_tenant||'${specimen}'`,'source_tenant'));
});

test('source-only marker and no credential disclosure are normative',()=>{
  assert(original.postgres_harness.includes('SOURCE_ONLY_SERVER_IDENTITY_REQUIRED'));
  assert(original.contract.includes('Credentials remain memory-only'));
  assert(!original.postgres_harness.includes('console.log(process.env'));
});

test('all protected semantic bytes validate',()=>assert.equal(validateSemanticFiles(original),true));
