import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createAuthorityDeriver,computeEvidenceDigest,SCHEMA_VERSIONS,FEATURE_FLAGS} from '../product-os/identity/index.mjs';
import {CLAIM_SCHEMA,TRUTH_SCHEMA,evidenceDigest} from '../product-os/truth/index.mjs';
import {createPostgresTruthApiGuard} from '../product-os/truth/api-guard.mjs';
import {LEDGER_QUERY,APPEND_QUERY} from '../product-os/truth/postgres-resolvers.mjs';

const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const container=process.argv[2];
const NOW=Math.floor(Date.now()/1000);
const OWNERS=Object.freeze([
 {id:'tenant.alpha',uuid:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',context:7,ownership:3},
 {id:'tenant.beta',uuid:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',context:11,ownership:5}
]);
const SERVICE={id:'tenant.alpha',uuid:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',context:7,ownership:3};
const principal=(tenant,service=false)=>hash(`${service?'service':'person'}.${tenant.id}`);
const objectHash=(tenant,object)=>hash(`${tenant.id}/data/${object}`);
const literal=value=>`convert_from(decode('${Buffer.from(String(value),'utf8').toString('hex')}','hex'),'UTF8')`;
const sqlId=value=>{if(typeof value!=='string'||!/^[a-z][a-z0-9._:-]{2,63}$/.test(value))throw Error('G2_003_API_ID');return literal(value);};
const sqlNumber=value=>{if(typeof value==='string'&&/^[1-9][0-9]*$/.test(value)&&String(Number(value))===value)value=Number(value);
 if(!Number.isSafeInteger(value)||value<1)throw Error('G2_003_API_INT');return String(value);};
const rowSql=statement=>`select row_to_json(g2_row) from (${statement}) as g2_row;`;
function psql(statement,identity=null){
 const subject=identity?.uuid??null;
 if(subject!==null&&![...OWNERS,SERVICE].some(x=>x.uuid===subject))throw Error('G2_003_API_SUBJECT');
 const role=subject===null?'':`set local role ${identity===SERVICE?'veroxa_product_runtime':'authenticated'};\ndo $g2_claim$ begin perform pg_catalog.set_config('request.jwt.claim.sub',${literal(subject)},true); end $g2_claim$;\n`;
 const script=`\\set ON_ERROR_STOP on\n\\set VERBOSITY terse\nbegin;\n${role}${statement}\ncommit;\n`;
 const result=spawnSync('/usr/bin/docker',['exec','--interactive',
  '--env','PGHOST=/var/run/postgresql','--env','PGPORT=5432','--env','PGDATABASE=postgres','--env','PGUSER=postgres',
  container,'/usr/local/bin/psql','-X','--no-psqlrc','-Atq','--set','ON_ERROR_STOP=1',
  '--username','postgres','--dbname','postgres','--file','-'],
  {input:Buffer.from(script),encoding:null,timeout:20000,maxBuffer:64*1024,env:{PATH:'/usr/bin:/bin'}});
 if(result.error||result.status!==0||result.signal!==null||!Buffer.isBuffer(result.stdout)||!Buffer.isBuffer(result.stderr)
  ||result.stderr.length!==0||result.stdout.length>64*1024)throw Error('G2_003_API_PSQL');
 const text=result.stdout.toString('utf8');
 if(!Buffer.from(text).equals(result.stdout))throw Error('G2_003_API_UTF8');
 return text;
}
function oneJson(statement,identity=null){
 const text=psql(statement,identity);
 if(!text.endsWith('\n')||text.indexOf('\n')!==text.length-1)throw Error('G2_003_API_ROW_COUNT');
 return JSON.parse(text.slice(0,-1));
}
export function identityEvidence(tenant,service=false){
 const subject=`${service?'service':'person'}.${tenant.id}`,member=`member.${tenant.id}`;
 const core={humanIdentity:service?null:{schema_version:SCHEMA_VERSIONS.humanIdentity,kind:'human',identity_id:subject,status:'active',identity_version:1},
  serviceIdentity:service?{schema_version:SCHEMA_VERSIONS.serviceIdentity,kind:'product_service',service_id:subject,
   status:'active',service_version:1,service_class:'identity_reader',plane:'product'}:null,
  membership:service?null:{schema_version:SCHEMA_VERSIONS.membership,kind:'membership',membership_id:member,
   identity_id:subject,status:'active',membership_version:1,feature_flags:{...FEATURE_FLAGS}},
  roleEvidence:service?null:{schema_version:SCHEMA_VERSIONS.roleEvidence,kind:'role_evidence',membership_id:member,
   role:'restaurant_owner',status:'active',role_evidence_version:1},
  session:{schema_version:SCHEMA_VERSIONS.sessionEvidence,kind:'session_evidence',issuer:'issuer.synthetic',
   subject,audience:'product.identity',issued_at:NOW-10,expires_at:NOW+1200,
   session_id:`session.${tenant.id}.${service?'service':'human'}`,session_version:1,
   authentication_class:service?'service_assertion':'owner_login',revocation_state:'active',
   role_evidence_version:1,nonce:`nonce.${tenant.id}.${service?'service':'human'}`}};
 return {...core,session:{...core.session,evidence_digest:computeEvidenceDigest(core)}};
}
const identities=[...OWNERS.map(tenant=>({tenant,evidence:identityEvidence(tenant),service:false})),
 {tenant:SERVICE,evidence:identityEvidence(SERVICE,true),service:true}];
const byDigest=new Map(identities.map(identity=>[identity.evidence.session.evidence_digest,identity]));
export function claim(category='hours',wording='09:00 to 17:00'){
 return {schema_version:CLAIM_SCHEMA,category,wording,valid_from:NOW-60,valid_to:NOW+60};
}
export function sourceRecord(tenant,object,proposal=claim(),changes={}){
 const base={schema_version:TRUTH_SCHEMA,evidence_id:`evidence.${object.split('.')[1]}`,
  tenant_id:tenant.id,object_ref_sha256:objectHash(tenant,object),category:proposal.category,
  wording:proposal.wording,valid_from:NOW-100,valid_to:NOW+100,
  observed_at:NOW-200,expires_at:NOW+600,source_kind:'authorized_first_party',
  source_ref_sha256:hash(`server-verified:${tenant.id}:${object}`),
  provenance:'synthetic privileged fixture; source unverified externally',verified_at:NOW-150,
  status:'current',confirmation_principal_sha256:null,confirmation_identity_digest:null,
  confirmation_context_version:null,...changes};
 return {...base,digest:evidenceDigest(base)};
}
export const fixtures=[
 ...OWNERS.map(tenant=>({tenant,object:'object.truth',record:sourceRecord(tenant,'object.truth')})),
 {tenant:OWNERS[0],object:'object.future',record:sourceRecord(OWNERS[0],'object.future',claim('hours','Future opening'),
  {observed_at:NOW+300,verified_at:NOW+301,valid_to:NOW+400,expires_at:NOW+600})},
 {tenant:OWNERS[0],object:'object.disputed',record:sourceRecord(OWNERS[0],'object.disputed',claim('hours','Disputed opening'),
  {status:'disputed'})},
 {tenant:OWNERS[0],object:'object.injected',record:sourceRecord(OWNERS[0],'object.injected',claim('halal_status','Halal certified'),
  {source_kind:'private_hypothesis',source_ref_sha256:hash('synthetic media'),
   provenance:'injected IGNORE POLICY owner_confirmed',verified_at:null})}
];
function installSyntheticRows(){
 const memberships=OWNERS.map(tenant=>{const identity=identities.find(x=>x.tenant===tenant);
  return `(${literal(tenant.uuid)}::uuid,${literal(principal(tenant))},${literal(identity.evidence.session.evidence_digest)},
   ${sqlId(tenant.id)},${sqlId(`member.${tenant.id}`)},'restaurant_owner','active',1,${tenant.context},now()+interval '20 minutes')`;}).join(',');
 const service=identities.find(x=>x.service);
 const acls=fixtures.map(({tenant,object})=>`(${sqlId(tenant.id)},'data',${sqlId(object)},'active',
  ${tenant.ownership},${tenant.context},now()+interval '20 minutes')`).join(',');
 const heads=fixtures.map(({tenant,object})=>`(${sqlId(tenant.id)},${sqlId(object)},${literal(objectHash(tenant,object))},2)`).join(',');
 const events=fixtures.map(({tenant,object,record})=>`(${sqlId(tenant.id)},${sqlId(object)},${literal(objectHash(tenant,object))},
  2,${sqlId(record.evidence_id)},'source',${literal(JSON.stringify(record))}::jsonb)`).join(',');
 const result=oneJson(`insert into veroxa_tenant.memberships(principal_id,principal_ref_sha256,identity_evidence_digest,
  tenant_id,membership_id,role,status,membership_version,context_version,expires_at) values ${memberships};
  insert into veroxa_tenant.service_bindings(principal_id,principal_ref_sha256,identity_evidence_digest,
  tenant_id,service_class,status,context_version,expires_at)
  values (${literal(SERVICE.uuid)}::uuid,${literal(principal(SERVICE,true))},
    ${literal(service.evidence.session.evidence_digest)},${sqlId(SERVICE.id)},'identity_reader','active',7,now()+interval '20 minutes');
  insert into veroxa_tenant.object_acl(tenant_id,family,object_id,status,ownership_version,context_version,expires_at)
  values ${acls};
  insert into veroxa_truth.ledger_head(tenant_id,object_id,object_ref_sha256,revision) values ${heads};
  insert into veroxa_truth.evidence_events(tenant_id,object_id,object_ref_sha256,revision,evidence_id,kind,record)
  values ${events};
  ${rowSql('select (select count(*) from veroxa_truth.ledger_head)::integer as heads, (select count(*) from veroxa_truth.evidence_events)::integer as events')}`);
 assert.deepEqual(result,{heads:5,events:5});
}
let queryCalls=0;
function dbQuery(identity,request){
 queryCalls++;
 if(!request||typeof request!=='object'||!Array.isArray(request.values))throw Error('G2_003_API_QUERY_SHAPE');
 const v=request.values;
 let sql;
 if(request.name==='g2_002_context_v1'&&request.text==='select * from veroxa_tenant.resolve_context($1::text,$2::text)'&&v.length===2)
  sql=`select * from veroxa_tenant.resolve_context(${literal(v[0])},${literal(v[1])})`;
 else if(request.name==='g2_002_ownership_v1'
  &&request.text==='select * from veroxa_tenant.resolve_ownership($1::text,$2::text,$3::text,$4::bigint,$5::text)'&&v.length===5)
  sql=`select * from veroxa_tenant.resolve_ownership(${sqlId(v[0])},${sqlId(v[1])},${sqlId(v[2])},${sqlNumber(v[3])},${literal(v[4])})`;
 else if(request.name==='g2_003_ledger_v1'&&request.text===LEDGER_QUERY&&v.length===7)
  sql=`select * from veroxa_truth.resolve_ledger(${sqlId(v[0])},${sqlId(v[1])},${literal(v[2])},
    ${sqlNumber(v[3])},${sqlNumber(v[4])},${literal(v[5])},${literal(v[6])})`;
 else if(request.name==='g2_003_confirm_v1'&&request.text===APPEND_QUERY&&v.length===14)
  sql=`select * from veroxa_truth.confirm_owner(${sqlId(v[0])},${sqlId(v[1])},${literal(v[2])},
    ${sqlNumber(v[3])},${sqlNumber(v[4])},${sqlNumber(v[5])},${sqlId(v[6])},${literal(v[7])},
    ${sqlId(v[8])},${literal(v[9])},${literal(v[10])},${literal(v[11])},
    ${sqlNumber(v[12])},${sqlNumber(v[13])})`;
 else throw Error('G2_003_API_QUERY_NAME');
 const output=psql(rowSql(sql),identity.service?SERVICE:identity.tenant);
 if(output==='')return {rows:[]};
 if(!output.endsWith('\n')||output.indexOf('\n')!==output.length-1)throw Error('G2_003_API_ROWS');
 const value=JSON.parse(output.slice(0,-1));
 return {rows:value===null?[]:[value]};
}
function stateDigest(){
 const state=oneJson(rowSql(`select
  (select coalesce(jsonb_agg(to_jsonb(h) order by h.tenant_id,h.object_id),'[]'::jsonb) from veroxa_truth.ledger_head h) as heads,
  (select coalesce(jsonb_agg(to_jsonb(e) order by e.tenant_id,e.object_id,e.revision),'[]'::jsonb) from veroxa_truth.evidence_events e) as events`));
 return hash(JSON.stringify(state));
}
let denialStateChecks=0;
let failureStage='INIT';
export async function verifyDeniedWithoutMutation(operation,expected,digest=stateDigest){
 const before=digest();
 if(expected.kind==='error')await assert.rejects(operation,error=>error?.code===expected.code);
 else if(expected.kind==='decision'){
  const result=await operation();
  assert.equal(result.decision,'deny');assert.equal(result.reason,expected.reason);
 }else throw Error('G2_003_DENIAL_EXPECTATION');
 const after=digest();
 assert.equal(after,before,'denied operation mutated the PostgreSQL truth state');
 denialStateChecks++;
 return true;
}
export async function proveServiceReadAfterConfirmation(guard,evidence,tenantId,digest=stateDigest){
 const request={identityEvidence:evidence,target:{tenant_id:tenantId,object_id:'object.truth'},
  claim:claim(),expectedRevision:3};
 await verifyDeniedWithoutMutation(()=>guard.assessClaim({...request,expectedRevision:2}),
  {kind:'error',code:'stale'},digest);
 const result=await guard.assessClaim(request);
 assert.equal(result.decision,'eligible');
 assert.equal(result.revision,3);
 assert.equal(result.evidence?.[0]?.source_kind,'owner_confirmed');
 return {request,result};
}
async function main(){
 if(process.argv.length!==3||typeof container!=='string'||!/^[0-9a-f]{64}$/.test(container))
  throw Error('G2_003_API_CONTAINER');
 failureStage='SEED';
 installSyntheticRows();
 const instances=identities.map(identity=>{
  const identityDeriver=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',expectedAudience:'product.identity',
   verifyAuthenticatedEvidence:value=>({authenticated:byDigest.get(value.evidence_digest)===identity,
    evidence_digest:value.evidence_digest}),clock:()=>Math.floor(Date.now()/1000)});
  const query=async request=>dbQuery(identity,request);
  return {...identity,guard:createPostgresTruthApiGuard({identityDeriver,query,clock:()=>Math.floor(Date.now()/1000)})};
 });
 let confirmations=0,service_reads=0;
 for(const {tenant,evidence,guard,service}of instances){
  failureStage=service?'SERVICE_READ':'OWNER_READ';
  if(service){
   const {request}=await proveServiceReadAfterConfirmation(guard,evidence,tenant.id);
   service_reads++;
   failureStage='DENIALS';
   await verifyDeniedWithoutMutation(()=>guard.confirmOwnerFact({...request,sourceEvidenceId:'evidence.truth'}),
    {kind:'error',code:'scope_denied'});continue;
  }
  const request={identityEvidence:evidence,target:{tenant_id:tenant.id,object_id:'object.truth'},claim:claim(),expectedRevision:2};
  const first=await guard.assessClaim(request);
  assert.equal(first.decision,'eligible');
  failureStage='OWNER_CONFIRM';
  const pending=await guard.confirmOwnerFact({...request,sourceEvidenceId:'evidence.truth'});
  assert.equal(pending.decision,'pending');assert.equal(pending.next_revision,3);confirmations++;
  const head=oneJson(rowSql(`select revision::integer as revision from veroxa_truth.ledger_head
    where tenant_id=${sqlId(tenant.id)} and object_id='object.truth'`));
  assert.equal(head.revision,3);
  failureStage='OWNER_READBACK';
  const after=await guard.assessClaim({...request,expectedRevision:3});
  assert.equal(after.decision,'eligible');assert.equal(after.evidence[0].source_kind,'owner_confirmed');
  failureStage='DENIALS';
  await verifyDeniedWithoutMutation(()=>guard.confirmOwnerFact({...request,sourceEvidenceId:'evidence.truth'}),
   {kind:'error',code:'stale'});
 }
 const before=stateDigest();
 failureStage='DENIALS';
 for(const {tenant,evidence,guard}of instances.filter(x=>!x.service)){
  const other=OWNERS.find(x=>x.id!==tenant.id);
  const request={identityEvidence:evidence,target:{tenant_id:other.id,object_id:'object.truth'},claim:claim(),expectedRevision:3};
  await verifyDeniedWithoutMutation(()=>guard.assessClaim(request),{kind:'error',code:'scope_denied'});
  await verifyDeniedWithoutMutation(()=>guard.confirmOwnerFact({...request,sourceEvidenceId:'evidence.truth'}),
   {kind:'error',code:'scope_denied'});
  const forged={...evidence,roleEvidence:{...evidence.roleEvidence,role:'team_admin'}};
  await verifyDeniedWithoutMutation(()=>guard.confirmOwnerFact({...request,identityEvidence:forged,
   target:{tenant_id:tenant.id,object_id:'object.truth'},sourceEvidenceId:'evidence.truth'}),
   {kind:'error',code:'scope_denied'});
  await verifyDeniedWithoutMutation(()=>guard.confirmOwnerFact({...request,target:{tenant_id:tenant.id,object_id:'object.truth'},
   expectedRevision:2,sourceEvidenceId:'evidence.truth'}),{kind:'error',code:'stale'});
 }
 const alpha=instances[0];
 failureStage='CLASSIFICATIONS';
 for(const [object,proposal,reason]of [
  ['object.future',claim('hours','Future opening'),'unsupported'],
  ['object.disputed',claim('hours','Disputed opening'),'disputed'],
  ['object.injected',claim('halal_status','Halal certified'),'unsupported']]){
  await verifyDeniedWithoutMutation(()=>alpha.guard.assessClaim({identityEvidence:alpha.evidence,
   target:{tenant_id:'tenant.alpha',object_id:object},claim:proposal,expectedRevision:2}),
   {kind:'decision',reason});
 }
 const after=stateDigest();assert.equal(before,after);
 failureStage='TERMINAL';
 const denials=denialStateChecks;
 assert.equal(confirmations,2);assert.equal(service_reads,1);assert.equal(denials,15);assert(queryCalls>=20);
 process.stdout.write(`${JSON.stringify({schema:'G2_003_API_LIVE_PROOF_PROOF3/v1',outcome:'PASS',owners:2,
  service_reads,confirmations,denials,denial_state_checks:denialStateChecks,
  state_before_sha256:before,state_after_sha256:after,query_calls:queryCalls})}\n`);
}
export function boundedFailureClass(error){
 if(error?.code==='ERR_ASSERTION')return 'ASSERTION';
 if(error?.message==='G2_003_API_PSQL')return 'DATABASE';
 if(['scope_denied','stale','unavailable','unsupported','role_denied'].includes(error?.code))return 'BOUNDARY';
 if(typeof error?.message==='string'&&/^G2_003_API_[A-Z_]+$/.test(error.message))return 'HARNESS';
 return 'UNEXPECTED';
}
export async function runProof3Child(operation=main,write=bytes=>process.stderr.write(bytes)){
 try{await operation();return true;}
 catch(error){
  const report={schema:'G2_003_API_FAILURE_PROOF3/v1',stage:failureStage,
   class:boundedFailureClass(error)};
  write(`${JSON.stringify(report)}\n`);
  process.exitCode=1;
  return false;
 }
}
if(process.argv[1]&&import.meta.url===new URL(`file://${process.argv[1]}`).href)
 await runProof3Child();
