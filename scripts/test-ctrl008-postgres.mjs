import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
export function assertSafeTarget(raw,env=process.env){
  if(env.CTRL008_DISPOSABLE_DATABASE!=='YES'||env.CTRL008_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  const u=new URL(raw);
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('CTRL008 target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl008_ci')throw Error('CTRL008 target must be postgres on exact disposable ctrl008_ci database');
  if(u.search||u.hash)throw Error('CTRL008 target options forbidden');
  return u.toString();
}
export function assertSafeAuxiliaryTarget(raw,primaryRaw,env=process.env){
  const u=new URL(raw),primary=new URL(assertSafeTarget(primaryRaw,env));
  if(env.CTRL008_DISPOSABLE_DATABASE!=='YES'||env.CTRL008_ISOLATED_CLUSTER!=='YES')throw Error('explicit disposable isolated target required');
  if(u.protocol!=='postgresql:'||!['127.0.0.1','localhost','::1'].includes(u.hostname))throw Error('predecessor target must be loopback PostgreSQL');
  if(u.username!=='postgres'||u.password||u.pathname!=='/ctrl008_ci')throw Error('predecessor target must use exact disposable ctrl008_ci database');
  if(u.search||u.hash||u.hostname!==primary.hostname||!u.port||!primary.port||u.port===primary.port)throw Error('predecessor target must be a distinct isolated cluster');
  return u.toString();
}
export function safetySelfTest(){
  const ok={CTRL008_DISPOSABLE_DATABASE:'YES',CTRL008_ISOLATED_CLUSTER:'YES'};
  const cases=[
    ['postgresql://postgres@127.0.0.1:5432/ctrl008_ci',ok,true],
    ['postgresql://postgres@localhost/ctrl008_ci',ok,true],
    ['postgresql://postgres@db.example/ctrl008_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/postgres',ok,false],
    ['postgresql://user@127.0.0.1/ctrl008_ci',ok,false],
    ['postgresql://postgres:secret@127.0.0.1/ctrl008_ci',ok,false],
    ['postgresql://postgres@127.0.0.1/ctrl008_ci',{},false],
    ['postgresql://postgres@127.0.0.1/ctrl008_ci?sslmode=require',ok,false]
  ];
  for(const [url,env,expected] of cases){let accepted=true;try{assertSafeTarget(url,env);}catch{accepted=false;}if(accepted!==expected)throw Error('target safety self-test mismatch');}
  const primary='postgresql://postgres@127.0.0.1:5432/ctrl008_ci';
  const aux=[
    ['postgresql://postgres@127.0.0.1:5433/ctrl008_ci',primary,ok,true],
    ['postgresql://postgres@localhost:5433/ctrl008_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5432/ctrl008_ci',primary,ok,false],
    ['postgresql://postgres@127.0.0.1:5433/other',primary,ok,false]
  ];
  for(const [url,main,env,expected] of aux){let accepted=true;try{assertSafeAuxiliaryTarget(url,main,env);}catch{accepted=false;}if(accepted!==expected)throw Error('auxiliary target safety self-test mismatch');}
  process.stdout.write('ctrl008-runner-guard-ok 12/12\n');
}

const processEnv=()=>({...process.env,PSQLRC:'/dev/null',PGOPTIONS:'-c statement_timeout=45000 -c lock_timeout=15000'});
const run=(cmd,args,options={})=>{const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:180000,env:processEnv(),...options});if(result.status!==0)throw Error(`${cmd} failed ${result.status}: ${result.stdout}\n${result.stderr}`);return result;};
const psql=(url,file,vars={})=>run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,...Object.entries(vars).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',path.join(root,file)]);
const psqlCommand=(url,sql)=>run('psql',['-X','--set','ON_ERROR_STOP=1','--tuples-only','--no-align','--dbname',url,'--command',sql]);
const marker=(result,value)=>{if(!result.stdout.split(/\r?\n/).map(x=>x.trim()).includes(value))throw Error('missing marker '+value);};
export function assertSessionHelperImports(){
  for(const file of ['db/tests/ctrl008_terminal_setup.sql','db/tests/ctrl008_terminal_contender.sql',
    'db/tests/ctrl008_terminal_verify.sql']){
    const source=fs.readFileSync(path.join(root,file),'utf8');
    if(source.split('\\ir ctrl004_helpers.sql').length!==2)
      throw Error('CTRL008 separate psql session must import helpers exactly once: '+file);
  }
  return true;
}
export function assertInjectedBootstrapFailure(result){
  const detail=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.status===0)throw Error('missing transactional CTRL008 bootstrap failure');
  if(!detail.includes('division by zero'))throw Error(`unexpected CTRL008 bootstrap error before injected sentinel:\n${detail}`);
}
export function assertUnknownContenderFailure(result){
  const detail=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.status===0)throw Error('unknown CTRL008 contender kind was accepted');
  if(!/ERROR:\s+unknown CTRL008 contender kind(?:\r?\n|$)/.test(detail)
    ||/syntax error/i.test(detail))
    throw Error(`unknown CTRL008 contender did not reach the deliberate rejection:\n${detail}`);
  return true;
}
const contender=(url,kind)=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--set',`contender_kind=${kind}`,'--dbname',url,'--file',path.join(root,'db/tests/ctrl008_terminal_contender.sql')],{cwd:root,env:processEnv(),stdio:['ignore','pipe','pipe']});
  let output='',error='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>error+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(Error(`contender ${kind} ${code}: ${output}\n${error}`));});
});
const unknownContender=url=>new Promise((resolve,reject)=>{
  const child=spawn('psql',['-X','--set','ON_ERROR_STOP=1','--set','contender_kind=unknown',
    '--dbname',url,'--file',path.join(root,'db/tests/ctrl008_terminal_contender.sql')],
  {cwd:root,env:processEnv(),stdio:['ignore','pipe','pipe']});
  let output='',error='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>error+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);try{
    assertUnknownContenderFailure({status:code,stdout:output,stderr:error});resolve();
  }catch(failure){reject(failure);}});
});
export const SEMANTIC_FINGERPRINT_COMPONENTS=Object.freeze([
  'schemas','tables','sequences','columns','constraints','routines','views','triggers','migration'
]);

// Catalog ACL arrays have no semantic ordering guarantee across dump/restore.
// Expand every protected object ACL into role-name-based tuples, sort those
// tuples by their complete meaning, and hash only the effective normalized ACL.
// A NULL ACL and the same explicit default ACL are therefore equivalent, while
// an explicit empty ACL remains distinct because its effective tuple set is empty.
export const SEMANTIC_FINGERPRINT_SQL=String.raw`
WITH
schemas AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'identity',format('%I',n.nspname),'owner',pg_get_userbyid(n.nspowner),
    'acl_tuples',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'object',format('%I',n.nspname),'grantor',pg_get_userbyid(a.grantor),
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)
      ORDER BY pg_get_userbyid(a.grantor),
        CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        a.privilege_type,a.is_grantable)
      FROM aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a),'[]'::jsonb)
    ) ORDER BY n.nspname),'[]'::jsonb) value
  FROM pg_namespace n WHERE n.nspname='build_execution'
),
tables AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'identity',format('%I.%I',n.nspname,c.relname),'kind',c.relkind,
    'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,
    'acl_tuples',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'object',format('%I.%I',n.nspname,c.relname),'grantor',pg_get_userbyid(a.grantor),
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)
      ORDER BY pg_get_userbyid(a.grantor),
        CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        a.privilege_type,a.is_grantable)
      FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a),'[]'::jsonb)
    ) ORDER BY n.nspname,c.relname),'[]'::jsonb) value
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='build_execution' AND c.relname LIKE 'terminal_%' AND c.relkind IN ('r','p')
),
sequences AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'identity',format('%I.%I',n.nspname,c.relname),'owner',pg_get_userbyid(c.relowner),
    'acl_tuples',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'object',format('%I.%I',n.nspname,c.relname),'grantor',pg_get_userbyid(a.grantor),
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)
      ORDER BY pg_get_userbyid(a.grantor),
        CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        a.privilege_type,a.is_grantable)
      FROM aclexplode(coalesce(c.relacl,acldefault('s',c.relowner))) a),'[]'::jsonb)
    ) ORDER BY n.nspname,c.relname),'[]'::jsonb) value
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='build_execution' AND c.relkind='S'
),
columns AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('table',format('%I.%I',n.nspname,c.relname),
    'ordinal',a.attnum,'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
    'not_null',a.attnotnull,'default',coalesce(pg_get_expr(d.adbin,d.adrelid),''))
    ORDER BY n.nspname,c.relname,a.attnum),'[]'::jsonb) value
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
  WHERE n.nspname='build_execution' AND c.relname LIKE 'terminal_%'
),
constraints AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('table',format('%I.%I',n.nspname,c.relname),
    'name',k.conname,'definition',pg_get_constraintdef(k.oid,true))
    ORDER BY n.nspname,c.relname,k.conname),'[]'::jsonb) value
  FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='build_execution' AND c.relname LIKE 'terminal_%'
),
routines AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'identity',format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),
    'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,
    'acl_tuples',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'object',format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),
      'grantor',pg_get_userbyid(a.grantor),
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)
      ORDER BY pg_get_userbyid(a.grantor),
        CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        a.privilege_type,a.is_grantable)
      FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),'[]'::jsonb),
    'definition',pg_get_functiondef(p.oid))
    ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'[]'::jsonb) value
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='build_execution' AND (p.proname LIKE '%terminal%' OR p.proname LIKE 'ctrl008%')
),
views AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'identity',format('%I.%I',n.nspname,c.relname),'owner',pg_get_userbyid(c.relowner),
    'acl_tuples',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'object',format('%I.%I',n.nspname,c.relname),'grantor',pg_get_userbyid(a.grantor),
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)
      ORDER BY pg_get_userbyid(a.grantor),
        CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        a.privilege_type,a.is_grantable)
      FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a),'[]'::jsonb),
    'definition',pg_get_viewdef(c.oid,true)) ORDER BY n.nspname,c.relname),'[]'::jsonb) value
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='build_execution' AND c.relkind='v' AND c.relname LIKE 'terminal_%'
),
triggers AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'table',c.relname,
    'name',t.tgname,'definition',pg_get_triggerdef(t.oid,true))
    ORDER BY n.nspname,c.relname,t.tgname),'[]'::jsonb) value
  FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE NOT t.tgisinternal AND (t.tgname LIKE 'ctrl008%' OR
    (n.nspname='build_execution' AND c.relname LIKE 'terminal_%'))
),
migration AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('migration_id',migration_id,
    'checksum_sha256',checksum_sha256) ORDER BY migration_id),'[]'::jsonb) value
  FROM build_control.schema_migrations WHERE migration_id='008_build_control_terminal_control'
),
payload AS (
  SELECT jsonb_build_object('schemas',schemas.value,'tables',tables.value,'sequences',sequences.value,
    'columns',columns.value,'constraints',constraints.value,'routines',routines.value,
    'views',views.value,'triggers',triggers.value,'migration',migration.value) value
  FROM schemas,tables,sequences,columns,constraints,routines,views,triggers,migration
),
component_stats AS (
  SELECT jsonb_object_agg(component.key,jsonb_build_object(
    'sha256',encode(sha256(convert_to(component.component_value::text,'UTF8')),'hex'),
    'items',jsonb_array_length(component.component_value),
    'bytes',octet_length(component.component_value::text)) ||
    CASE WHEN component.key IN ('tables','views') THEN jsonb_build_object(
      'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
        'identity',row.value->>'identity',
        'sha256',encode(sha256(convert_to(row.value::text,'UTF8')),'hex'),
        'fields',(SELECT jsonb_object_agg(field.key,
          encode(sha256(convert_to(field.value::text,'UTF8')),'hex') ORDER BY field.key)
          FROM jsonb_each(row.value) field(key,value)))
        ORDER BY row.value->>'identity')
        FROM jsonb_array_elements(component.component_value) row(value)),'[]'::jsonb))
    ELSE '{}'::jsonb END ORDER BY component.key) value
  FROM payload CROSS JOIN LATERAL jsonb_each(payload.value) component(key,component_value)
)
SELECT 'CTRL008_FINGERPRINT_V2 '||jsonb_build_object(
  'version',2,'aggregate',encode(sha256(convert_to(payload.value::text,'UTF8')),'hex'),
  'components',component_stats.value)::text
FROM payload,component_stats;`;

// The persistent fixture is created only in the disposable source database and
// is carried through the same pg_dump/pg_restore as the CTRL-008 candidate.
// It proves that a NULL/default ACL and an explicit copy of that default are
// semantically equal, while an explicit empty ACL remains different.
export const ACL_SEMANTICS_FIXTURE_SETUP_SQL=String.raw`
DROP SCHEMA IF EXISTS ctrl008_acl_fixture CASCADE;
CREATE SCHEMA ctrl008_acl_fixture;
CREATE TABLE ctrl008_acl_fixture.null_default(id integer);
CREATE TABLE ctrl008_acl_fixture.explicit_default(id integer);
REVOKE SELECT ON ctrl008_acl_fixture.explicit_default FROM CURRENT_USER;
GRANT SELECT ON ctrl008_acl_fixture.explicit_default TO CURRENT_USER;
CREATE TABLE ctrl008_acl_fixture.explicit_empty(id integer);
REVOKE ALL ON ctrl008_acl_fixture.explicit_empty FROM CURRENT_USER;
REVOKE ALL ON ctrl008_acl_fixture.explicit_empty FROM PUBLIC;`;

export const ACL_SEMANTICS_FIXTURE_SQL=String.raw`
WITH owner AS (SELECT oid FROM pg_roles WHERE rolname=current_user),
catalog_inputs AS (
  SELECT c.relname label,c.relacl acl,c.relowner owner_oid
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='ctrl008_acl_fixture'
    AND c.relname IN ('null_default','explicit_default','explicit_empty')
),
catalog_shape AS (
  SELECT bool_and(CASE label
    WHEN 'null_default' THEN acl IS NULL
    WHEN 'explicit_default' THEN acl IS NOT NULL
    WHEN 'explicit_empty' THEN acl IS NOT NULL AND cardinality(acl)=0 END) valid
  FROM catalog_inputs
),
forward_acl AS (SELECT ARRAY[
  makeaclitem(0::oid,owner.oid,'SELECT',false),
  makeaclitem(owner.oid,owner.oid,'UPDATE',true)] acl FROM owner),
reverse_acl AS (SELECT ARRAY[
  makeaclitem(owner.oid,owner.oid,'UPDATE',true),
  makeaclitem(0::oid,owner.oid,'SELECT',false)] acl FROM owner),
inputs AS (
  SELECT label,acl,owner_oid FROM catalog_inputs
  UNION ALL SELECT 'forward',acl,(SELECT oid FROM owner) FROM forward_acl
  UNION ALL SELECT 'reverse',acl,(SELECT oid FROM owner) FROM reverse_acl
),
normalized AS (
  SELECT label,coalesce(jsonb_agg(jsonb_build_object(
    'object','fixture.object','grantor',pg_get_userbyid(a.grantor),
    'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
    'privilege',a.privilege_type,'grantable',a.is_grantable)
    ORDER BY pg_get_userbyid(a.grantor),
      CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      a.privilege_type,a.is_grantable) FILTER (WHERE a.grantor IS NOT NULL),'[]'::jsonb) value
  FROM inputs LEFT JOIN LATERAL
    aclexplode(coalesce(inputs.acl,acldefault('r',inputs.owner_oid))) a ON true
  GROUP BY label
),
checks AS (
  SELECT (SELECT valid FROM catalog_shape) catalog_shape,
    (SELECT value FROM normalized WHERE label='null_default')
      =(SELECT value FROM normalized WHERE label='explicit_default') default_equivalent,
    (SELECT value FROM normalized WHERE label='null_default')
      <>(SELECT value FROM normalized WHERE label='explicit_empty') empty_distinct,
    (SELECT acl::text FROM forward_acl)<>(SELECT acl::text FROM reverse_acl) raw_order_differs,
    (SELECT value FROM normalized WHERE label='forward')
      =(SELECT value FROM normalized WHERE label='reverse') order_normalized
),
evidence AS (
  SELECT jsonb_build_object('default_equivalent',default_equivalent,'empty_distinct',empty_distinct,
    'raw_order_differs',raw_order_differs,'order_normalized',order_normalized,
    'normalized',(SELECT jsonb_object_agg(label,
      encode(sha256(convert_to(value::text,'UTF8')),'hex') ORDER BY label)
      FROM normalized WHERE label IN ('null_default','explicit_default','explicit_empty','forward','reverse'))) value
  FROM checks
)
SELECT 'CTRL008_ACL_SEMANTICS_V1 '||jsonb_build_object(
  'version',1,'digest',encode(sha256(convert_to(evidence.value::text,'UTF8')),'hex'),
  'checks',evidence.value||jsonb_build_object('catalog_shape',(SELECT catalog_shape FROM checks)))::text
FROM evidence;`;

export function assertSemanticFingerprintQuery(source=SEMANTIC_FINGERPRINT_SQL){
  for(const forbidden of [/relacl\s*::\s*text/i,/proacl\s*::\s*text/i,/acl_source/i])
    if(forbidden.test(source))throw Error('raw order-sensitive ACL text is forbidden');
  if(source.includes("acldefault('S'"))
    throw Error('uppercase S means FOREIGN SERVER, not SEQUENCE');
  for(const marker of ["acldefault('n'","acldefault('r'","acldefault('s'","acldefault('f'",
    'aclexplode',"component.key IN ('tables','views')",'jsonb_array_elements','jsonb_each(row.value)',
    "'schemas'","'tables'","'sequences'","'routines'",'component_stats',
    'octet_length(component.component_value::text)'])
    if(!source.includes(marker))throw Error('semantic fingerprint marker absent: '+marker);
  for(const key of ["'object'","'grantor'","'grantee'","'privilege'","'grantable'"])
    if((source.split(key).length-1)<5)throw Error('semantic ACL tuple key incomplete: '+key);
  if((source.match(/FROM aclexplode\(/g)??[]).length<5)
    throw Error('semantic fingerprint must explode schema/table/sequence/routine/view ACLs');
  if((source.match(/ORDER BY pg_get_userbyid\(a\.grantor\)/g)??[]).length<5)
    throw Error('semantic ACL tuples must be sorted by complete privilege identity');
  return true;
}

export function assertAclSemanticsFixtureQuery(source=ACL_SEMANTICS_FIXTURE_SQL){
  for(const marker of ['catalog_inputs','null_default','explicit_default','explicit_empty',
    "acldefault('r'",'forward_acl','reverse_acl','aclexplode','ORDER BY pg_get_userbyid(a.grantor)',
    'default_equivalent','empty_distinct','raw_order_differs','order_normalized',
    'CTRL008_ACL_SEMANTICS_V1'])
    if(!source.includes(marker))throw Error('ACL-semantics fixture marker absent: '+marker);
  if(!/SELECT acl::text FROM forward_acl\)<>\(SELECT acl::text FROM reverse_acl/.test(source))
    throw Error('ACL-semantics fixture must prove opposite raw ordering');
  if(!/acl IS NOT NULL AND cardinality\(acl\)=0/.test(source))
    throw Error('ACL-semantics fixture must prove explicit-empty catalog shape');
  return true;
}

export function parseAclSemanticsFixture(output,{requireCatalogShape=true}={}){
  const line=output.split(/\r?\n/).map(value=>value.trim())
    .find(value=>value.startsWith('CTRL008_ACL_SEMANTICS_V1 '));
  if(!line)throw Error('CTRL008 ACL-semantics fixture absent');
  let parsed;try{parsed=JSON.parse(line.slice('CTRL008_ACL_SEMANTICS_V1 '.length));}
  catch{throw Error('CTRL008 ACL-semantics fixture malformed');}
  if(parsed?.version!==1||!/^[0-9a-f]{64}$/.test(parsed.digest??''))
    throw Error('CTRL008 ACL-semantics fixture identity invalid');
  const expected=['catalog_shape','default_equivalent','empty_distinct','raw_order_differs','order_normalized','normalized'];
  const booleans=expected.filter(name=>!['normalized','catalog_shape'].includes(name));
  const normalized=parsed.checks?.normalized;
  if(JSON.stringify(Object.keys(parsed.checks??{}).sort())!==JSON.stringify(expected.sort())
    ||booleans.some(name=>parsed.checks[name]!==true)
    ||typeof parsed.checks.catalog_shape!=='boolean'
    ||(requireCatalogShape&&parsed.checks.catalog_shape!==true)
    ||JSON.stringify(Object.keys(normalized??{}).sort())!==JSON.stringify(
      ['explicit_default','explicit_empty','forward','null_default','reverse'])
    ||Object.values(normalized??{}).some(digest=>!/^[0-9a-f]{64}$/.test(digest)))
    throw Error('CTRL008 ACL-semantics fixture failed');
  return parsed;
}

export function parseSemanticFingerprint(output){
  const line=output.split(/\r?\n/).map(value=>value.trim())
    .find(value=>value.startsWith('CTRL008_FINGERPRINT_V2 '));
  if(!line)throw Error('CTRL008 semantic fingerprint absent');
  let parsed;try{parsed=JSON.parse(line.slice('CTRL008_FINGERPRINT_V2 '.length));}
  catch{throw Error('CTRL008 semantic fingerprint malformed');}
  if(parsed?.version!==2||!/^[0-9a-f]{64}$/.test(parsed.aggregate??''))
    throw Error('CTRL008 semantic fingerprint identity invalid');
  const names=Object.keys(parsed.components??{}).sort();
  if(JSON.stringify(names)!==JSON.stringify([...SEMANTIC_FINGERPRINT_COMPONENTS].sort()))
    throw Error('CTRL008 semantic fingerprint component set mismatch');
  for(const name of names){
    const item=parsed.components[name];
    if(!/^[0-9a-f]{64}$/.test(item?.sha256??'')||!Number.isSafeInteger(item?.items)||item.items<0
      ||!Number.isSafeInteger(item?.bytes)||item.bytes<2)
      throw Error('CTRL008 semantic fingerprint component invalid: '+name);
    if(name==='tables'||name==='views'){
      if(!Array.isArray(item.rows)||item.rows.length!==item.items)
        throw Error('CTRL008 semantic fingerprint row evidence invalid: '+name);
      const identities=new Set();
      for(const row of item.rows){
        if(typeof row?.identity!=='string'||row.identity.length<1||row.identity.length>256
          ||identities.has(row.identity)||!/^[0-9a-f]{64}$/.test(row.sha256??'')
          ||!row.fields||Array.isArray(row.fields)||typeof row.fields!=='object')
          throw Error('CTRL008 semantic fingerprint row invalid: '+name);
        identities.add(row.identity);
        const fields=Object.entries(row.fields);
        if(fields.length<1||fields.length>32||fields.some(([field,digest])=>
          !/^[a-z_]{1,32}$/.test(field)||!/^[0-9a-f]{64}$/.test(digest)))
          throw Error('CTRL008 semantic fingerprint field invalid: '+name);
      }
    }else if('rows' in item)throw Error('CTRL008 semantic fingerprint unexpected row evidence: '+name);
  }
  return parsed;
}

const fingerprintEvidence=new Map();
const aclFixtureEvidence=new Map();
const fingerprint=(url)=>{
  assertSemanticFingerprintQuery();
  const parsed=parseSemanticFingerprint(psqlCommand(url,SEMANTIC_FINGERPRINT_SQL).stdout);
  fingerprintEvidence.set(url,parsed);
  return parsed.aggregate;
};

const verifyAclSemanticsFixture=(url,{requireCatalogShape=true}={})=>{
  assertAclSemanticsFixtureQuery();
  const parsed=parseAclSemanticsFixture(psqlCommand(url,ACL_SEMANTICS_FIXTURE_SQL).stdout,{requireCatalogShape});
  aclFixtureEvidence.set(url,parsed);
  return parsed.digest;
};

export function fingerprintMismatchDiagnostic(sourceEvidence,restoredEvidence){
  const missing={sha256:'missing',items:-1,bytes:-1};
  const differences=SEMANTIC_FINGERPRINT_COMPONENTS.filter(name=>
    sourceEvidence?.components?.[name]?.sha256!==restoredEvidence?.components?.[name]?.sha256);
  const bounded=differences.slice(0,SEMANTIC_FINGERPRINT_COMPONENTS.length).map(name=>{
    const before=sourceEvidence?.components?.[name]??missing;
    const after=restoredEvidence?.components?.[name]??missing;
    let detail=`${name}:${before.sha256.slice(0,12)}/${before.items}/${before.bytes}->${after.sha256.slice(0,12)}/${after.items}/${after.bytes}`;
    if(name==='tables'||name==='views'){
      const sourceRows=new Map((before.rows??[]).map(row=>[row.identity,row]));
      const restoredRows=new Map((after.rows??[]).map(row=>[row.identity,row]));
      const identities=[...new Set([...sourceRows.keys(),...restoredRows.keys()])].sort();
      const rows=[];
      for(const identity of identities){
        const sourceRow=sourceRows.get(identity),restoredRow=restoredRows.get(identity);
        if(sourceRow?.sha256===restoredRow?.sha256)continue;
        const safeIdentity=identity.replace(/[^A-Za-z0-9_.]/g,'?').slice(0,256);
        const fieldNames=[...new Set([
          ...Object.keys(sourceRow?.fields??{}),...Object.keys(restoredRow?.fields??{})])].sort();
        const fields=fieldNames.filter(field=>sourceRow?.fields?.[field]!==restoredRow?.fields?.[field])
          .slice(0,32).map(field=>`${field}:${(sourceRow?.fields?.[field]??'missing').slice(0,12)}->${(restoredRow?.fields?.[field]??'missing').slice(0,12)}`);
        rows.push(`${safeIdentity}{${fields.join('|')}}`);
        if(rows.length>=16)break;
      }
      if(rows.length)detail+=` rows=${rows.join(';')}`;
    }
    return detail;
  }).join(',');
  return `CTRL008_FINGERPRINT_COMPONENT_MISMATCH count=${differences.length} ${bounded}`.slice(0,2048);
}
const restoreFingerprint=(sourceUrl,restoreUrl)=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ctrl008-restore-'));
  const dump=path.join(dir,'ctrl008.dump');
  try{
    const roleOutput=run('psql',['-X','--tuples-only','--no-align','--dbname',sourceUrl,'--command',
      "SELECT rolname FROM pg_roles WHERE rolname ~ '^(veroxa_|ctrl004_test_)' ORDER BY rolname"]).stdout;
    const roles=roleOutput.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const target=new URL(restoreUrl),database=target.pathname.slice(1),maintenance=new URL(restoreUrl);
    maintenance.pathname='/postgres';
    for(const role of roles){
      if(!/^[a-z][a-z0-9_]{2,62}$/.test(role))throw Error('unsafe restore role name');
      const literal=`'${role.replaceAll("'","''")}'`;
      run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',maintenance.toString(),'--command',
        `DO $role$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname=${literal}) THEN EXECUTE format('CREATE ROLE %I',${literal}); END IF; END $role$;`]);
    }
    run('pg_dump',['--format=custom','--dbname',sourceUrl,'--file',dump]);
    run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',maintenance.toString(),'--command',
      `DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`]);
    run('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',maintenance.toString(),'--command',
      `CREATE DATABASE "${database}"`]);
    run('pg_restore',['--exit-on-error','--dbname',restoreUrl,dump]);
    const restoredAclFixture=verifyAclSemanticsFixture(restoreUrl,{requireCatalogShape:false});
    const sourceAclFixture=aclFixtureEvidence.get(sourceUrl)?.digest;
    if(!sourceAclFixture||restoredAclFixture!==sourceAclFixture)
      throw Error(`CTRL008 ACL-semantics dump/restore mismatch ${sourceAclFixture??'missing'} ${restoredAclFixture}`);
    return fingerprint(restoreUrl);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
};

export async function main(){
  assertSessionHelperImports();
  const url=assertSafeTarget(process.env.TEST_DATABASE_URL??'',process.env);
  const restoreUrl=assertSafeAuxiliaryTarget(process.env.PREDECESSOR_TEST_DATABASE_URL??'',url,process.env);
  assertAclSemanticsFixtureQuery();
  psqlCommand(url,ACL_SEMANTICS_FIXTURE_SETUP_SQL);
  verifyAclSemanticsFixture(url);
  const files={
    ctrl001:'db/migrations/001_build_control_ctrl001.sql',ctrl002:'db/migrations/002_build_control_program_dag.sql',
    ctrl003:'db/migrations/003_build_control_coordinator_safety.sql',ctrl004:'db/migrations/004_build_control_action_authority.sql',
    ctrl005:'db/migrations/005_build_control_execution_atomic_pass.sql',ctrl003f:'db/migrations/005a_build_control_forward_coordinator_recovery.sql',
    ctrl006:'db/migrations/006_build_control_recovery_reconciliation.sql',ctrl007:'db/migrations/007_build_control_liveness_progress_guard.sql',
    ctrl008:'db/migrations/008_build_control_terminal_control.sql'};
  const vars=Object.fromEntries(Object.entries(files).map(([k,v])=>[`${k}_migration_sha256`,sha(v)]));
  psql(url,'db/bootstrap/bootstrap_ctrl001.psql',{migration_sha256:vars.ctrl001_migration_sha256});
  psql(url,'db/bootstrap/bootstrap_ctrl002.psql',vars);psql(url,'db/bootstrap/bootstrap_ctrl003.psql',vars);
  psql(url,'db/bootstrap/bootstrap_ctrl004.psql',vars);marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl005.psql',vars);
  marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');
  marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl006.psql',vars);marker(psql(url,'db/tests/006_ctrl006.sql'),'ctrl006-integration-sql-ok');
  psql(url,'db/bootstrap/bootstrap_ctrl007.psql',vars);marker(psql(url,'db/tests/007_ctrl007.sql'),'ctrl007-integration-sql-ok');
  marker(psql(url,'db/tests/ctrl008_absent.sql'),'ctrl008-absent-ok');
  const failure=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',url,
    ...Object.entries({...vars,ctrl008_test_fail_after_migration:'1'}).flatMap(([k,v])=>['--set',`${k}=${v}`]),
    '--file',path.join(root,'db/bootstrap/bootstrap_ctrl008.psql')],{cwd:root,encoding:'utf8',timeout:60000,env:processEnv()});
  assertInjectedBootstrapFailure(failure);marker(psql(url,'db/tests/ctrl008_absent.sql'),'ctrl008-absent-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl008.psql',vars),'ctrl008-bootstrap-ok');
  marker(psql(url,'db/bootstrap/bootstrap_ctrl008.psql',vars),'ctrl008-bootstrap-ok');
  marker(psql(url,'db/tests/008_ctrl008.sql'),'ctrl008-integration-sql-ok');
  marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');
  await unknownContender(url);
  const cross=await Promise.all([contender(url,'terminal'),contender(url,'action')]);
  if(!cross[0].includes('ctrl008-cross-terminal-ok')||!cross[1].includes('ctrl008-cross-action-ok'))
    throw Error('terminal-vs-action serialization marker absent');
  if(cross.some(x=>/deadlock detected|40P01/i.test(x)))throw Error('terminal-vs-action deadlock');
  const settled=await contender(url,'settle');
  if(!settled.includes('ctrl008-cross-settle-ok'))throw Error('cross-API settlement marker absent');
  const terminals=await Promise.all([contender(url,'terminal'),contender(url,'terminal')]);
  if(terminals.some(x=>!x.includes('ctrl008-cross-terminal-ok')||/deadlock detected|40P01/i.test(x)))
    throw Error('terminal-vs-terminal serialization failed');
  marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');
  marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');
  const originalFingerprint=fingerprint(url);
  const restoredFingerprint=restoreFingerprint(url,restoreUrl);
  if(restoredFingerprint!==originalFingerprint)process.stderr.write(
    fingerprintMismatchDiagnostic(fingerprintEvidence.get(url),fingerprintEvidence.get(restoreUrl))+'\n');
  if(restoredFingerprint!==originalFingerprint)throw Error(`CTRL008 backup/restore fingerprint mismatch ${originalFingerprint} ${restoredFingerprint}`);
  process.stdout.write('ctrl008-matrix-ok revoke,drain,hold,seal,replay,terminal-vs-action,terminal-vs-terminal,stale-writers,crash,predecessors,backup-restore\nctrl008-concurrency-ok no-deadlock\nctrl008-restore-ok fingerprint='+originalFingerprint+'\nctrl008-cleanup-ok processes=0\nctrl008-postgres-ok\n');
}

if(process.argv[2]==='--self-test-target-safety')safetySelfTest();
else if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
