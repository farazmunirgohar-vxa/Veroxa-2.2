import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createAuthorityDeriver, computeEvidenceDigest, SCHEMA_VERSIONS, FEATURE_FLAGS} from '../product-os/identity/index.mjs';
import {createPostgresTenantApiGuard} from '../product-os/tenant/api-guard.mjs';

// This script is run once by the verified carrier, after its SQL proof and
// before its cleanup. No network client, credentials, or provider is involved.
const FAMILIES=Object.freeze(['data','storage','prompts','reports','work']);
const TENANTS=Object.freeze([
  Object.freeze({id:'tenant.alpha',uuid:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',context:7}),
  Object.freeze({id:'tenant.beta',uuid:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',context:11})
]);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const literal=value=>`convert_from(decode('${Buffer.from(String(value),'utf8').toString('hex')}','hex'),'UTF8')`;
const sqlId=value=>{if(typeof value!=='string'||!/^[a-z][a-z0-9._:-]{2,63}$/.test(value))throw Error('G2_002_API_VALUE');return literal(value);};
const sqlInt=value=>{if(!Number.isSafeInteger(value)||value<1)throw Error('G2_002_API_VERSION');return String(value);};
const container=process.argv[2];
if(process.argv.length!==3||typeof container!=='string'||!/^[a-f0-9]{64}$/.test(container))throw Error('G2_002_API_CONTAINER');

function psql(statement,subject=null) {
  if(subject!==null&&!TENANTS.some(tenant=>tenant.uuid===subject))throw Error('G2_002_API_SUBJECT');
  const role=subject===null?'':`set local role authenticated;\ndo $g2_claim$ begin perform pg_catalog.set_config('request.jwt.claim.sub',${literal(subject)},true); end $g2_claim$;\n`;
  const script=`\\set ON_ERROR_STOP on\n\\set VERBOSITY terse\nbegin;\n${role}${statement}\ncommit;\n`;
  const result=spawnSync('/usr/bin/docker',['exec','-i',
    '--env','PGHOST=/var/run/postgresql','--env','PGPORT=5432','--env','PGDATABASE=postgres','--env','PGUSER=postgres',
    container,'/usr/local/bin/psql','-X','--no-psqlrc','-q','-At','-U','postgres','-d','postgres'],
    {input:Buffer.from(script),encoding:'buffer',timeout:15000,maxBuffer:64*1024,env:{PATH:'/usr/bin:/bin'}});
  if(result.error||result.status!==0||result.signal!==null||!Buffer.isBuffer(result.stdout)||!Buffer.isBuffer(result.stderr)
    ||result.stderr.length!==0||result.stdout.length>64*1024)throw Error('G2_002_API_PSQL');
  const output=result.stdout.toString('utf8');
  if(!Buffer.from(output,'utf8').equals(result.stdout))throw Error('G2_002_API_UTF8');
  return output;
}
function oneJson(statement,subject=null) {
  const text=psql(statement,subject);
  if(!text.endsWith('\n')||text.indexOf('\n')!==text.length-1)throw Error('G2_002_API_RESULT_COUNT');
  return JSON.parse(text.slice(0,-1));
}
const rowSql=statement=>`select row_to_json(g2_row) from (${statement}) as g2_row;`;
const evidenceFor=tenant=>{
  const subject=`person.${tenant.id}`,membership=`member.${tenant.id}`,now=Math.floor(Date.now()/1000);
  const core={
    humanIdentity:{schema_version:SCHEMA_VERSIONS.humanIdentity,kind:'human',identity_id:subject,status:'active',identity_version:1},
    serviceIdentity:null,
    membership:{schema_version:SCHEMA_VERSIONS.membership,kind:'membership',membership_id:membership,identity_id:subject,status:'active',membership_version:1,feature_flags:{...FEATURE_FLAGS}},
    roleEvidence:{schema_version:SCHEMA_VERSIONS.roleEvidence,kind:'role_evidence',membership_id:membership,role:'restaurant_owner',status:'active',role_evidence_version:1},
    session:{schema_version:SCHEMA_VERSIONS.sessionEvidence,kind:'session_evidence',issuer:'issuer.synthetic',subject,audience:'product.identity',issued_at:now-10,expires_at:now+1200,
      session_id:`session.${tenant.id}`,session_version:1,authentication_class:'owner_login',revocation_state:'active',role_evidence_version:1,nonce:`nonce.${tenant.id}`}
  };
  return {...core,session:{...core.session,evidence_digest:computeEvidenceDigest(core)}};
};
const identities=TENANTS.map(tenant=>({tenant,evidence:evidenceFor(tenant)}));
const byDigest=new Map(identities.map(({tenant,evidence})=>[evidence.session.evidence_digest,tenant]));
const principal=tenant=>hash(`person.${tenant.id}`);

function installSyntheticRows() {
  const memberships=identities.map(({tenant,evidence})=>`(${literal(tenant.uuid)}::uuid,${literal(principal(tenant))},${literal(evidence.session.evidence_digest)},${sqlId(tenant.id)},${sqlId(`member.${tenant.id}`)},'restaurant_owner','active',1,${tenant.context},now()+interval '20 minutes')`).join(',');
  const acls=TENANTS.flatMap(tenant=>FAMILIES.map(family=>`(${sqlId(tenant.id)},${sqlId(family)},'object.main','active',3,${tenant.context},now()+interval '20 minutes')`)
    .concat([`(${sqlId(tenant.id)},'data','object.new','active',3,${tenant.context},now()+interval '20 minutes')`])).join(',');
  const objects=TENANTS.flatMap(tenant=>FAMILIES.map(family=>`(${sqlId(tenant.id)},${sqlId(family)},'object.main',${tenant.context},3,jsonb_build_object('version',1,'content',jsonb_build_object('value',${literal(`${tenant.id}:${family}`)})))`)).join(',');
  const marker=oneJson(`insert into veroxa_tenant.memberships(principal_id,principal_ref_sha256,identity_evidence_digest,tenant_id,membership_id,role,status,membership_version,context_version,expires_at)
      values ${memberships};
    insert into veroxa_tenant.object_acl(tenant_id,family,object_id,status,ownership_version,context_version,expires_at)
      values ${acls};
    insert into veroxa_tenant.objects(tenant_id,family,object_id,context_version,ownership_version,payload)
      values ${objects};
    ${rowSql(`select (select count(*) from veroxa_tenant.memberships)::integer as memberships,
    (select count(*) from veroxa_tenant.object_acl)::integer as acl,
    (select count(*) from veroxa_tenant.objects)::integer as objects`)}`);
  assert.deepEqual(marker,{memberships:2,acl:12,objects:10});
}

function dbQuery(tenant,request) {
  if(request===null||typeof request!=='object'||!Array.isArray(request.values))throw Error('G2_002_API_QUERY_SHAPE');
  const v=request.values;
  let statement,mutation=false;
  if(request.name==='g2_002_context_v1'&&request.text==='select * from veroxa_tenant.resolve_context($1::text,$2::text)'&&v.length===2){
    statement=`select * from veroxa_tenant.resolve_context(${literal(v[0])},${literal(v[1])})`;
  }else if(request.name==='g2_002_ownership_v1'&&request.text==='select * from veroxa_tenant.resolve_ownership($1::text,$2::text,$3::text,$4::bigint,$5::text)'&&v.length===5){
    statement=`select * from veroxa_tenant.resolve_ownership(${sqlId(v[0])},${sqlId(v[1])},${sqlId(v[2])},${sqlInt(v[3])},${literal(v[4])})`;
  }else if(request.name==='g2_002_api_read_v1'&&v.length===3){
    statement=`select tenant_id,family,object_id,(payload->>'version')::integer as version,payload->'content' as content from veroxa_tenant.objects where tenant_id=${sqlId(v[0])} and family=${sqlId(v[1])} and object_id=${sqlId(v[2])}`;
  }else if(request.name==='g2_002_api_create_v1'&&v.length===6){
    mutation=true;
    statement=`with changed as (insert into veroxa_tenant.objects(tenant_id,family,object_id,context_version,ownership_version,payload)
      values (${sqlId(v[0])},${sqlId(v[1])},${sqlId(v[2])},${sqlInt(v[3])},${sqlInt(v[4])},jsonb_build_object('version',1,'content',${literal(JSON.stringify(v[5]))}::jsonb))
      returning tenant_id,family,object_id,payload) select row_to_json(g2_row) from
      (select tenant_id,family,object_id,(payload->>'version')::integer as version,payload->'content' as content from changed) as g2_row`;
  }else if(request.name==='g2_002_api_update_v1'&&v.length===5){
    mutation=true;
    statement=`with changed as (update veroxa_tenant.objects set payload=jsonb_build_object('version',${sqlInt(v[3])}+1,'content',${literal(JSON.stringify(v[4]))}::jsonb)
      where tenant_id=${sqlId(v[0])} and family=${sqlId(v[1])} and object_id=${sqlId(v[2])} and (payload->>'version')::integer=${sqlInt(v[3])}
      returning tenant_id,family,object_id,payload) select row_to_json(g2_row) from
      (select tenant_id,family,object_id,(payload->>'version')::integer as version,payload->'content' as content from changed) as g2_row`;
  }else throw Error('G2_002_API_QUERY_NAME');
  const output=psql(mutation?`${statement};`:rowSql(statement),tenant.uuid);
  if(output==='')return {rows:[]};
  if(!output.endsWith('\n')||output.indexOf('\n')!==output.length-1)throw Error('G2_002_API_ROWS');
  return {rows:[JSON.parse(output.slice(0,-1))]};
}

function stateDigest() {
  const state=oneJson(rowSql(`select coalesce(jsonb_agg(jsonb_build_object('tenant',tenant_id,'family',family,'object',object_id,
    'context',context_version,'ownership',ownership_version,'payload',payload) order by tenant_id,family,object_id),'[]'::jsonb) as objects
    from veroxa_tenant.objects`));
  if(!Array.isArray(state.objects))throw Error('G2_002_API_STATE');
  return hash(JSON.stringify(state.objects));
}

async function main() {
  installSyntheticRows();
  let resolverCalls=0,readCalls=0,writeCalls=0,positive=0,denied=0;
  const guards=identities.map(({tenant,evidence})=>{
    const identityDeriver=createAuthorityDeriver({expectedIssuer:'issuer.synthetic',expectedAudience:'product.identity',clock:()=>Math.floor(Date.now()/1000),
      verifyAuthenticatedEvidence:record=>({authenticated:byDigest.get(record.evidence_digest)===tenant,evidence_digest:record.evidence_digest})});
    const query=async request=>{resolverCalls++;return dbQuery(tenant,request);};
    const readObject=async({target})=>{readCalls++;const rows=dbQuery(tenant,{name:'g2_002_api_read_v1',values:[target.tenant_id,target.family,target.object_id]}).rows;
      if(rows.length!==1)throw Error('G2_002_API_READ_ROW');return rows[0];};
    const commitCreate=async({scope,proposal})=>{writeCalls++;const rows=dbQuery(tenant,{name:'g2_002_api_create_v1',values:[proposal.tenant_id,proposal.family,proposal.object_id,scope.context_version,scope.ownership_version,proposal.content]}).rows;
      if(rows.length!==1)throw Error('G2_002_API_CREATE_ROW');return rows[0];};
    const commitUpdate=async({proposal})=>{writeCalls++;const rows=dbQuery(tenant,{name:'g2_002_api_update_v1',values:[proposal.tenant_id,proposal.family,proposal.object_id,proposal.expected_version,proposal.content]}).rows;
      if(rows.length!==1)throw Error('G2_002_API_UPDATE_ROW');return rows[0];};
    return {tenant,evidence,guard:createPostgresTenantApiGuard({identityDeriver,query,clock:()=>Math.floor(Date.now()/1000),readObject,commitCreate,commitUpdate})};
  });
  for(const {tenant,evidence,guard} of guards){
    for(const family of FAMILIES){
      const own=await guard.read({identityEvidence:evidence,target:{tenant_id:tenant.id,family,action:'read',object_id:'object.main'}});
      assert.equal(own.content.value,`${tenant.id}:${family}`);positive++;
    }
    const target={tenant_id:tenant.id,family:'data',action:'write',object_id:'object.new'};
    const created=await guard.create({identityEvidence:evidence,target,body:{value:`${tenant.id}:created`}});
    assert.equal(created.version,1);positive++;
    const updated=await guard.update({identityEvidence:evidence,target,body:{value:`${tenant.id}:updated`},expected_version:1});
    assert.equal(updated.version,2);positive++;
    const reread=await guard.read({identityEvidence:evidence,target:{...target,action:'read'}});
    assert.equal(reread.content.value,`${tenant.id}:updated`);positive++;
  }
  const before=stateDigest(),readsBefore=readCalls,writesBefore=writeCalls;
  for(const {tenant,evidence,guard} of guards){
    const other=TENANTS.find(item=>item.id!==tenant.id);
    for(const family of FAMILIES){
      for(const action of ['read','create','update']){
        const target={tenant_id:other.id,family,action:action==='read'?'read':'write',object_id:'object.main'};
        const request={identityEvidence:evidence,target};
        if(action==='create')request.body={value:'forbidden'};
        if(action==='update'){request.body={value:'forbidden'};request.expected_version=1;}
        await assert.rejects(()=>guard[action](request),error=>error?.code==='cross_tenant_reference');denied++;
      }
    }
  }
  const after=stateDigest();
  assert.equal(before,after);assert.equal(readCalls,readsBefore);assert.equal(writeCalls,writesBefore);
  assert.equal(positive,16);assert.equal(denied,30);assert.equal(resolverCalls,92);
  const result={schema:'G2_002_API_LIVE_PROOF/v1',outcome:'PASS',positive,denied,cross_tenant_reads:10,cross_tenant_writes:20,
    resolver_calls:resolverCalls,read_calls:readCalls,write_calls:writeCalls,state_before_sha256:before,state_after_sha256:after};
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

await main();
