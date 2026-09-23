import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ADMITTED_PATHS=Object.freeze([
  'ci/regressions/ctrl008-source-contract.mjs',
  'ci/regressions/ctrl008-tests.mjs',
  'db/bootstrap/bootstrap_ctrl008.psql',
  'db/migrations/008_build_control_terminal_control.sql',
  'db/tests/008_ctrl008.sql',
  'db/tests/ctrl008_absent.sql',
  'db/tests/ctrl008_catalog_readback.sql',
  'db/tests/ctrl008_fingerprint.sql',
  'db/tests/ctrl008_terminal_contender.sql',
  'db/tests/ctrl008_terminal_setup.sql',
  'db/tests/ctrl008_terminal_verify.sql',
  'docs/contracts/CTRL-008-terminal-control.md',
  'docs/tasks/CTRL-008.json',
  'scripts/test-ctrl008-postgres.mjs',
  'scripts/validate-ctrl008.mjs'
].sort());

export const BASELINE=Object.freeze({
  files:397,bytes:8427165,
  manifest_sha256:'b9e07fa7f63cbd91fe4400659f7a44bdf3ae913ceefabb8d2c2f74ce6527c8f9',
  identity_sha256:'79bbf53e0adc187eba4bfaa9d601bb57985a7435f47738f829b01cd74df498d8'
});
export const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
export function inventory(root){
  const rows=[];const visit=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
    const full=path.join(dir,entry.name),rel=path.relative(root,full).split(path.sep).join('/');
    if(entry.isSymbolicLink())throw Error('symlink forbidden: '+rel);
    if(entry.isDirectory())visit(full);else if(entry.isFile()){
      const content=fs.readFileSync(full),mode=(fs.statSync(full).mode&0o777).toString(8).padStart(3,'0');
      rows.push({path:rel,mode,bytes:content.length,sha256:sha(content)});
    }else throw Error('unsupported entry: '+rel);
  }};visit(root);return rows.sort((a,b)=>a.path.localeCompare(b.path));
}
export const summarize=rows=>({files:rows.length,bytes:rows.reduce((n,r)=>n+r.bytes,0),
  manifest_sha256:sha(rows.map(r=>`${r.sha256}  ./${r.path}\n`).join('')),
  identity_sha256:sha(rows.map(r=>`${r.mode} ${r.bytes} ${r.sha256}  ./${r.path}\n`).join(''))});

// PostgreSQL's scanner accepts high-bit identifier characters. Dollar tags
// use the same grammar as unquoted identifiers except that '$' cannot occur
// inside the tag. A delimiter also cannot start in the middle of an unquoted
// identifier (for example, before$x$ or before$$).
const identifierStart=ch=>ch!==undefined&&(/[A-Za-z_]/.test(ch)||ch.codePointAt(0)>=0x80);
const identifierContinue=ch=>identifierStart(ch)||(ch!==undefined&&/[0-9$]/.test(ch));
const dollarDelimiterAt=(source,index)=>{
  if(source[index]!=='$'||(index>0&&identifierContinue(source[index-1])))return null;
  if(source[index+1]==='$')return '$$';
  if(!identifierStart(source[index+1]))return null;
  let cursor=index+2;
  while(cursor<source.length&&source[cursor]!=='$'){
    if(!identifierContinue(source[cursor]))return null;
    cursor++;
  }
  return source[cursor]==='$'?source.slice(index,cursor+1):null;
};
const eStringPrefixAt=(source,index)=>{
  const prefix=source[index-1];
  return (prefix==='e'||prefix==='E')&&(index===1||!identifierContinue(source[index-2]));
};
const psqlGexecAt=(source,index)=>{
  if(source[index]!=="\\"||source.slice(index+1,index+6)!=='gexec')return false;
  const following=source[index+6];
  return following===undefined||!/^[A-Za-z0-9_]$/.test(following);
};
const settingValue=value=>['off','false','no','0'].includes(value.toLowerCase())?false:true;
const exactProceduralSealingBlock=`DO $seal$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['terminal_requests','terminal_revocations','terminal_records','terminal_events',
    'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities'] LOOP
    EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_terminal_guardian',t);
    EXECUTE format('ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE ON build_execution.%I FOR EACH ROW EXECUTE FUNCTION build_execution.reject_mutation()',t);
    EXECUTE format('CREATE TRIGGER immutable_ctrl008_truncate BEFORE TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',t);
  END LOOP;
END $seal$`;
const exactProceduralSealingContext=`LEFT JOIN build_execution.terminal_shutdown_receipts x USING(outbox_id);

${exactProceduralSealingBlock};

ALTER TYPE build_execution.ctrl008_terminal_mode OWNER TO veroxa_terminal_guardian;`;
const exactAdapterAclReadback=`  IF (SELECT p.proowner FROM pg_proc p
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)
      IS DISTINCT FROM 'veroxa_terminal_guardian'::regrole
    OR (SELECT count(*) FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>3
    OR EXISTS(SELECT FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure
        AND (acl.grantor<>p.proowner OR acl.privilege_type<>'EXECUTE' OR NOT (
          (acl.grantee='veroxa_terminal_guardian'::regrole AND NOT acl.is_grantable)
          OR (acl.grantee='veroxa_coordinator_guardian'::regrole AND NOT acl.is_grantable)
          OR (acl.grantee='veroxa_execution_guardian'::regrole AND NOT acl.is_grantable)))) THEN
    SELECT left(coalesce(string_agg(format('grantor=%s,grantee=%s,privilege=%s,is_grantable=%s',
        CASE WHEN acl.grantor=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantor) END,
        CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,
        acl.privilege_type,acl.is_grantable),';' ORDER BY acl.grantor,acl.grantee,acl.privilege_type,acl.is_grantable),'<none>'),2048)
      INTO adapter_acl_detail
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure;
    RAISE EXCEPTION 'CTRL008 terminal program adapter ACL is not the exact three-role effective set'
      USING DETAIL=format('owner=%s;acl_rows=%s',coalesce((SELECT pg_get_userbyid(p.proowner) FROM pg_proc p
        WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure),'<missing>'),adapter_acl_detail);
  END IF;`;
const exactAdapterMembershipReadback=`  IF EXISTS(SELECT FROM pg_catalog.pg_auth_members membership
      JOIN pg_catalog.pg_roles granted ON granted.oid=membership.roleid
      JOIN pg_catalog.pg_roles member ON member.oid=membership.member
      WHERE granted.rolname IN ('veroxa_coordinator_guardian','veroxa_terminal_guardian','veroxa_execution_guardian')) THEN
    RAISE EXCEPTION 'CTRL008 adapter-authorized guardian has a role-membership SET ROLE bridge';
  END IF;`;
const exactCatalogReadbackSha256='412ca1da8dc4cb299d06e43395b51dee880b374f00f5012dd645367c53ce22ba';
const exactRoleResetAssertion=label=>`DO $ctrl008_role_reset$
BEGIN
  IF current_user IS DISTINCT FROM session_user
    OR current_user IN ('veroxa_terminal_guardian','veroxa_execution_guardian') THEN
    RAISE EXCEPTION '${label} guardian wave readback did not restore the session role';
  END IF;
END $ctrl008_role_reset$;`;
export const TERMINAL_GUARDIAN_WAVE_READBACK=`SET ROLE veroxa_terminal_guardian;
DO $$
DECLARE ctrl008_task_mapping_count bigint; ctrl008_exact_mapping_count bigint;
BEGIN
  SELECT count(*),count(*) FILTER (WHERE
      s.program_id IS NOT DISTINCT FROM 'VEROXA-2.2'
      AND s.coordinator_program_id IS NOT DISTINCT FROM 'PROGRAM-A'
      AND s.gate_id IS NOT DISTINCT FROM 'GATE-001'
      AND s.task_id IS NOT DISTINCT FROM 'CTRL-008')
    INTO ctrl008_task_mapping_count,ctrl008_exact_mapping_count
    FROM build_control.ctrl008_wave_source s WHERE s.task_id='CTRL-008';
  IF ctrl008_task_mapping_count IS DISTINCT FROM 1
    OR ctrl008_exact_mapping_count IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'terminal guardian must observe exactly one exact CTRL008 wave mapping';
  END IF;
END $$;
RESET ROLE;
${exactRoleResetAssertion('terminal')}`;
export const EXECUTION_GUARDIAN_WAVE_READBACK=`SET ROLE veroxa_execution_guardian;
DO $$
DECLARE ctrl008_task_mapping_count bigint; ctrl008_exact_mapping_count bigint;
BEGIN
  SELECT count(*),count(*) FILTER (WHERE
      s.program_id IS NOT DISTINCT FROM 'VEROXA-2.2'
      AND s.coordinator_program_id IS NOT DISTINCT FROM 'PROGRAM-A'
      AND s.gate_id IS NOT DISTINCT FROM 'GATE-001'
      AND s.task_id IS NOT DISTINCT FROM 'CTRL-008')
    INTO ctrl008_task_mapping_count,ctrl008_exact_mapping_count
    FROM build_control.ctrl008_wave_source s WHERE s.task_id='CTRL-008';
  IF ctrl008_task_mapping_count IS DISTINCT FROM 1
    OR ctrl008_exact_mapping_count IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'execution guardian must observe exactly one exact CTRL008 wave mapping';
  END IF;
END $$;
RESET ROLE;
${exactRoleResetAssertion('execution')}`;
const exactSelfContainedGuardPolicyInsert=`INSERT INTO build_execution.guard_policies(
  policy_id,project_id,task_id,task_version,attempt_id,lease_id,runtime_generation,
  fence_token,lock_set_sha256,worker_principal_id,successor_task_id,
  successor_task_version,planned_successor_head_sha256,handoff_outbox_id,
  capacity_revision_id,capacity_units,heartbeat_expected_seconds,
  heartbeat_missing_seconds,successor_start_seconds,recovery_seconds,
  no_progress_seconds,source_evidence_sha256,idempotency_key,request_sha256)
VALUES(
  'GUARD-POLICY-'||repeat('9',64),'VEROXA-2.2','CTRL-008',1,
  'ATTEMPT-CTRL008-TERMINAL',:'ctrl008_sealed_lease_id',1,1,repeat('0',64),
  'PRINCIPAL-CTRL008-STALE','CTRL-008',1,repeat('1',64),'NONE',
  'CAPACITY-REVISION-'||repeat('2',64),1,60,180,60,300,1800,repeat('3',64),
  'guard-policy:ctrl008-stale',repeat('9',64));`;
const exactGuardPolicyFixtureCount=`SELECT pg_temp.assert_true((SELECT count(*) FROM build_execution.guard_policies
    WHERE policy_id='GUARD-POLICY-'||repeat('9',64))=1,
  'stale guard-policy fixture must insert exactly one self-contained row');`;
const exactGuardPolicyRollbackCount=`SELECT pg_temp.assert_true((SELECT count(*) FROM build_execution.guard_policies)
    =:'ctrl008_guard_policy_count_before'::bigint,
  'stale guard-policy fixture rollback must leave no durable mutation');`;
const exactGuardPolicyBaselineCount='SELECT count(*) ctrl008_guard_policy_count_before FROM build_execution.guard_policies \\gset';
const exactGuardPolicyOwnerBooleanAssertion=`SELECT pg_temp.assert_true(build_execution.ctrl008_guard_policy_terminal_denied(
    'GUARD-POLICY-'||repeat('9',64)),
  'terminal guardian owner-backed Boolean must observe the sealed guard-policy scope');`;
const exactGuardPolicyRawSelectDenialAssertion=`SELECT pg_temp.assert_true(NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT'),
  'terminal guardian must retain no raw guard-policy visibility');`;
export function validateTerminalGuardPolicyFixture(source){
  // These are runtime assertions, not marker strings. Require each complete
  // assertion as one unconditional top-level SQL statement. This rejects
  // constant short circuits (including reordered/equivalent spellings),
  // predicate substitution/removal, and assertions preserved only in a
  // comment, string, procedural body, or psql conditional.
  const executable=psqlTopLevelExecutableSource(source);
  const normalizedStatements=scanSql(executable).statements
    .map(statement=>statement.replace(/\s+/g,' ').trim()).filter(Boolean);
  const requireExactAssertion=(assertion,label)=>{
    const normalized=assertion.replace(/\s+/g,' ').trim();
    if(normalizedStatements.filter(statement=>statement===normalized).length!==1)
      throw Error(`CTRL008 stale guard-policy ${label} must be the single exact executable predicate assertion`);
  };
  requireExactAssertion(exactGuardPolicyOwnerBooleanAssertion,'owner-backed Boolean');
  requireExactAssertion(exactGuardPolicyRawSelectDenialAssertion,'raw SELECT denial');
  const candidateInsert=source.indexOf('INSERT INTO build_execution.guard_policies');
  const candidateEnd=source.indexOf(';',candidateInsert);
  if(candidateInsert<0||candidateEnd<0)throw Error('CTRL008 stale guard-policy fixture is missing');
  const candidateInsertion=source.slice(candidateInsert,candidateEnd+1);
  if(/\bSELECT\b[\s\S]*\bFROM\s+build_execution\.guard_policies\b/i.test(candidateInsertion)
    ||/jsonb_populate_record[\s\S]*guard_policies/i.test(candidateInsertion))
    throw Error('CTRL008 stale guard-policy fixture must not depend on ambient guard-policy rows');
  for(const exact of [exactGuardPolicyBaselineCount,exactSelfContainedGuardPolicyInsert,exactGuardPolicyFixtureCount,
    exactGuardPolicyRollbackCount])
    if(source.split(exact).length!==2)
      throw Error('CTRL008 stale guard-policy fixture must retain the exact self-contained row and rollback proof');
  const before=source.indexOf(exactGuardPolicyBaselineCount);
  const begin=source.indexOf('BEGIN;',before);
  const savepoint=source.indexOf('SAVEPOINT ctrl008_guard_stale_fixture;',begin);
  const insert=source.indexOf(exactSelfContainedGuardPolicyInsert,savepoint);
  const count=source.indexOf(exactGuardPolicyFixtureCount,insert);
  const setRole=source.indexOf('SET ROLE veroxa_terminal_guardian;',count);
  const ownerBoolean=source.indexOf(exactGuardPolicyOwnerBooleanAssertion,setRole);
  const rawSelectDenied=source.indexOf(exactGuardPolicyRawSelectDenialAssertion,ownerBoolean);
  const resetRole=source.indexOf('RESET ROLE;',rawSelectDenied);
  const realIncident=source.indexOf("pg_temp.ctrl008_expect_stale_writer('guard incident'",resetRole);
  const rollback=source.indexOf('ROLLBACK TO SAVEPOINT ctrl008_guard_stale_fixture;',realIncident);
  const rollbackCount=source.indexOf(exactGuardPolicyRollbackCount,rollback);
  const commit=source.indexOf('COMMIT;',rollbackCount);
  const ordered=[before,begin,savepoint,insert,count,setRole,ownerBoolean,rawSelectDenied,
    resetRole,realIncident,rollback,rollbackCount,commit];
  if(ordered.some(index=>index<0)||ordered.some((index,position)=>position&&index<=ordered[position-1]))
    throw Error('CTRL008 stale guard-policy fixture ordering or containment mismatch');
  const insertion=source.slice(insert,count);
  if(/\bSELECT\b[\s\S]*\bFROM\s+build_execution\.guard_policies\b/i.test(insertion)
    ||/jsonb_populate_record[\s\S]*guard_policies/i.test(insertion))
    throw Error('CTRL008 stale guard-policy fixture must not depend on ambient guard-policy rows');
  return true;
}
const requireExactProceduralSealingContext=source=>{
  if(source.split(exactProceduralSealingBlock).length!==2
    ||source.split(exactProceduralSealingContext).length!==2)
    throw Error('CTRL008 procedural sealing block must be the single exact original block and authorized relation array');
};
const proceduralBodies=statement=>{
  const bodies=[];
  for(let index=0;index<statement.length;index++){
    const delimiter=dollarDelimiterAt(statement,index);
    if(!delimiter)continue;
    const end=statement.indexOf(delimiter,index+delimiter.length);
    if(end<0)throw Error('unterminated PostgreSQL procedural body');
    bodies.push(statement.slice(index+delimiter.length,end));
    index=end+delimiter.length-1;
  }
  if(bodies.length)return bodies;
  // PostgreSQL also permits DO and CREATE FUNCTION/PROCEDURE bodies as
  // ordinary or E-prefixed string constants. When no dollar body exists,
  // decode those constants and inspect their executable contents too.
  for(let index=0;index<statement.length;index++){
    if(statement[index]!=="'")continue;
    const escape=eStringPrefixAt(statement,index);let value='';index++;
    for(;index<statement.length;index++){
      const ch=statement[index],next=statement[index+1];
      if(ch==="'"&&next==="'"){value+="'";index++;continue;}
      if(ch==="'")break;
      if(escape&&ch==='\\'&&next!==undefined){value+=next;index++;continue;}
      value+=ch;
    }
    if(index>=statement.length)throw Error('unterminated procedural string body');
    bodies.push(value);
  }
  return bodies;
};
const proceduralExecutableCode=body=>{
  let result='',state='normal',blockDepth=0,dollar=null,escapeString=false;
  const blank=ch=>ch==='\n'||ch==='\r'?ch:' ';
  for(let index=0;index<body.length;index++){
    const ch=body[index],next=body[index+1];
    if(state==='line-comment'){
      if(ch==='\n'||ch==='\r'){result+=ch;state='normal';}else result+=' ';
      continue;
    }
    if(state==='block-comment'){
      if(ch==='/'&&next==='*'){result+='  ';index++;blockDepth++;continue;}
      if(ch==='*'&&next==='/'){result+='  ';index++;if(--blockDepth===0)state='normal';continue;}
      result+=blank(ch);continue;
    }
    if(state==='single'){
      result+=blank(ch);
      if(escapeString&&ch==='\\'&&index+1<body.length){result+=blank(body[++index]);continue;}
      if(ch==="'"){
        if(next==="'"){result+=' ';index++;}else state='normal';
      }
      continue;
    }
    if(state==='double'){
      result+=blank(ch);
      if(ch==='"'){
        if(next==='"'){result+=' ';index++;}else state='normal';
      }
      continue;
    }
    if(state==='dollar'){
      if(body.startsWith(dollar,index)){
        result+=' '.repeat(dollar.length);index+=dollar.length-1;state='normal';dollar=null;
      }else result+=blank(ch);
      continue;
    }
    if(ch==='-'&&next==='-'){result+='  ';index++;state='line-comment';continue;}
    if(ch==='/'&&next==='*'){result+='  ';index++;state='block-comment';blockDepth=1;continue;}
    if(ch==="'"){escapeString=eStringPrefixAt(body,index);result+=' ';state='single';continue;}
    if(ch==='"'){
      if(body[index-1]==='&'&&(body[index-2]==='u'||body[index-2]==='U'))
        throw Error('unsupported procedural Unicode-escaped identifier');
      result+=' ';state='double';continue;
    }
    if(ch==='$'){
      const delimiter=dollarDelimiterAt(body,index);
      if(delimiter){dollar=delimiter;result+=' '.repeat(delimiter.length);index+=delimiter.length-1;state='dollar';continue;}
    }
    result+=ch;
  }
  if(state!=='normal')throw Error('unterminated procedural lexical construct');
  return result;
};
const rejectUnsupportedProceduralConfiguration=(normalized)=>{
  if(!/^(?:DO\b|CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\b)/i.test(normalized))return;
  const bodies=proceduralBodies(normalized);
  const code=(bodies.length?bodies:[normalized]).map(proceduralExecutableCode).join('\n');
  // Inspect executable procedural tokens, not inert string/comment text.
  // Dynamic SQL remains fail-closed outside the migration's single exact
  // sealing block, while static GRANTs (including role membership) are never
  // admitted in a CTRL008 procedure/function body.
  if(/U&"/i.test(code)||/\b(?:standard_conforming_strings|set_config|pg_settings)\b/i.test(code))
    throw Error('unsupported procedural configuration construct');
  if(/\bGRANT\b/i.test(code))
    throw Error('procedural grant or role-membership statement is forbidden');
  if(/\bCREATE\s+(?:ROLE|USER|GROUP)\b/i.test(code))
    rejectProceduralCreateRoleMembership(code);
  if(/\bEXECUTE\b/i.test(code)&&normalized!==exactProceduralSealingBlock)
    throw Error('unsupported procedural dynamic SQL outside exact CTRL008 sealing block');
};

// One scanner drives both comment stripping and top-level statement splitting.
// It also follows the effective standard_conforming_strings setting, including
// transaction-local SET and RESET behavior, so ordinary strings are scanned as
// the server will scan them.
const scanSql=(source,{enforceConfiguration=false}={})=>{
  let result='',statement='',state='normal',dollar=null,blockDepth=0,escapeString=false;
  let sessionConforming=true,localConforming=null,inTransaction=false,transactionBase=null;
  const savepoints=[];
  const metaCommands=[];
  const statements=[];
  const effectiveConforming=()=>localConforming??sessionConforming;
  const append=value=>{result+=value;statement+=value;};
  const transactionSnapshot=()=>({sessionConforming,localConforming});
  const restoreSnapshot=snapshot=>{
    sessionConforming=snapshot.sessionConforming;localConforming=snapshot.localConforming;
  };
  const savepointName=value=>{
    const match=value.match(/^"((?:[^"]|"")+)"$|^([A-Za-z_][A-Za-z0-9_$]*)$/);
    if(!match)throw Error('unsupported savepoint identifier');
    return match[1]===undefined?match[2].toLowerCase():match[1].replace(/""/g,'"');
  };
  const applySetting=value=>{
    const normalized=value.trim().replace(/;\s*$/,'').trim();
    if(enforceConfiguration)rejectUnsupportedProceduralConfiguration(normalized);
    if(/^(?:BEGIN|START\s+TRANSACTION)(?:\s+[^;]+)?$/i.test(normalized)){
      if(inTransaction)throw Error('nested transaction statement is unsupported');
      transactionBase=transactionSnapshot();inTransaction=true;localConforming=null;savepoints.length=0;return;
    }
    const rollbackTo=normalized.match(/^ROLLBACK(?:\s+(?:WORK|TRANSACTION))?\s+TO(?:\s+SAVEPOINT)?\s+(.+)$/i);
    if(rollbackTo){
      if(!inTransaction)throw Error('ROLLBACK TO outside transaction');
      const name=savepointName(rollbackTo[1].trim());
      const index=savepoints.map(item=>item.name).lastIndexOf(name);
      if(index<0)throw Error('unknown savepoint');
      restoreSnapshot(savepoints[index].snapshot);savepoints.length=index+1;return;
    }
    const savepoint=normalized.match(/^SAVEPOINT\s+(.+)$/i);
    if(savepoint){
      // psql meta-commands do not end in semicolons, so a preceding generated
      // statement can make the textual BEGIN part of a larger scanner chunk.
      // SAVEPOINT itself still proves that the server is in a transaction.
      if(!inTransaction){transactionBase=transactionSnapshot();inTransaction=true;localConforming=null;}
      savepoints.push({name:savepointName(savepoint[1].trim()),snapshot:transactionSnapshot()});return;
    }
    const release=normalized.match(/^RELEASE(?:\s+SAVEPOINT)?\s+(.+)$/i);
    if(release){
      if(!inTransaction)throw Error('RELEASE outside transaction');
      const name=savepointName(release[1].trim());
      const index=savepoints.map(item=>item.name).lastIndexOf(name);
      if(index<0)throw Error('unknown savepoint');
      savepoints.length=index;return;
    }
    const transactionEnd=normalized.match(/^(COMMIT|END|ROLLBACK|ABORT)(?:\s+(?:WORK|TRANSACTION))?(?:\s+AND\s+(NO\s+)?CHAIN)?$/i);
    if(transactionEnd){
      if(inTransaction&&/^(?:ROLLBACK|ABORT)$/i.test(transactionEnd[1]))restoreSnapshot(transactionBase);
      localConforming=null;savepoints.length=0;
      const chain=/\sAND\s+CHAIN$/i.test(normalized);
      inTransaction=chain;transactionBase=chain?transactionSnapshot():null;return;
    }
    const set=normalized.match(/^SET\s+(?:(LOCAL|SESSION)\s+)?standard_conforming_strings\s*(?:=|TO)\s*'?((?:on|off|true|false|yes|no|1|0|default))'?$/i);
    if(set){
      const conforming=set[2].toLowerCase()==='default'?true:settingValue(set[2]);
      if(set[1]?.toLowerCase()==='local'){
        // PostgreSQL ignores SET LOCAL outside a transaction block.
        if(inTransaction)localConforming=conforming;
      }else{
        sessionConforming=conforming;localConforming=null;
      }
      return;
    }
    if(/^RESET\s+(?:standard_conforming_strings|ALL)$/i.test(normalized)){
      sessionConforming=true;localConforming=null;return;
    }
    const staticSearchPathSetConfig=/^SELECT\s+(?:(?:pg_catalog|"pg_catalog")\s*\.\s*)?(?:set_config|"set_config")\s*\(\s*'search_path'\s*,\s*'((?:[^']|'')*)'\s*,\s*(?:true|false)\s*\)$/i;
    if(/"?set_config"?\s*\(/i.test(normalized)&&!staticSearchPathSetConfig.test(normalized))
      throw Error('unsupported standard_conforming_strings set_config mutation');
    if(/\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM|MERGE\s+INTO)\b/i.test(normalized)
      &&/"?pg_settings"?/i.test(normalized))
      throw Error('unsupported writable pg_settings standard_conforming_strings mutation');
    if(/^(?:BEGIN|START\s+TRANSACTION|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE)\b/i.test(normalized))
      throw Error('unsupported transaction control statement');
    if(/^SET\s+(?:(?:LOCAL|SESSION)\s+)?standard_conforming_strings\b/i.test(normalized)
      ||/^RESET\s+standard_conforming_strings\b/i.test(normalized))
      throw Error('unsupported standard_conforming_strings statement');
  };
  const finish=()=>{statements.push(statement);applySetting(statement);statement='';};
  const blank=ch=>ch==='\n'||ch==='\r'?ch:' ';
  for(let i=0;i<source.length;i++){
    const ch=source[i],next=source[i+1];
    if(state==='line-comment'){
      if(ch==='\n'||ch==='\r'){append(ch);state='normal';}else append(' ');
      continue;
    }
    if(state==='block-comment'){
      if(ch==='/'&&next==='*'){append('  ');i++;blockDepth++;continue;}
      if(ch==='*'&&next==='/'){append('  ');i++;if(--blockDepth===0)state='normal';continue;}
      append(blank(ch));continue;
    }
    if(state==='dollar'){
      if(source.startsWith(dollar,i)){append(dollar);i+=dollar.length-1;state='normal';dollar=null;}
      else append(ch);
      continue;
    }
    if(state==='single'){
      append(ch);
      if(escapeString&&ch==='\\'&&i+1<source.length){append(source[++i]);continue;}
      if(ch==="'"){
        if(next==="'"){append(next);i++;}else state='normal';
      }
      continue;
    }
    if(state==='double'){
      append(ch);
      if(ch==='"'){
        if(next==='"'){append(next);i++;}else state='normal';
      }
      continue;
    }
    if(ch==='-'&&next==='-'){append('  ');i++;state='line-comment';continue;}
    if(ch==='/'&&next==='*'){append('  ');i++;state='block-comment';blockDepth=1;continue;}
    // PostgreSQL resolves U&"..." to an identifier before lookup. This
    // bounded migration contract does not interpret those escapes, so any
    // executable occurrence is rejected rather than compared as ASCII text.
    if(enforceConfiguration&&(ch==='u'||ch==='U')&&next==='&'&&source[i+2]==='"')
      throw Error('unsupported Unicode-escaped PostgreSQL identifier');
    if(ch==="'"){
      escapeString=eStringPrefixAt(source,i)||!effectiveConforming();append(ch);state='single';continue;
    }
    if(ch==='"'){append(ch);state='double';continue;}
    if(ch==='$'){
      const delimiter=dollarDelimiterAt(source,i);
      if(delimiter){dollar=delimiter;append(dollar);i+=dollar.length-1;state='dollar';continue;}
    }
    if(psqlGexecAt(source,i)){
      // psql ends the current query buffer at an executable \gexec command.
      // Preserve that boundary as a semicolon and keep scanning the remaining
      // input so SQL after the meta-command remains visible to every bounded
      // DDL and search_path check. Quoted/commented occurrences never reach
      // this normal-state branch.
      metaCommands.push({command:'gexec',index:i});append(';     ');i+=5;finish();continue;
    }
    append(ch);
    if(ch===';')finish();
  }
  if(state==='block-comment'||state==='dollar'||state==='single'||state==='double')
    throw Error('unterminated PostgreSQL lexical construct');
  if(statement.trim())statements.push(statement);
  return {source:result,statements,metaCommands};
};
const stripComments=(source,enforceConfiguration=false)=>scanSql(source,{enforceConfiguration}).source;
const required=(source,parts,label)=>{for(const part of parts)if(!source.includes(part))throw Error(`${label} missing: ${part}`);};

// CTRL008's post-fixture proofs and catalog handoff are unconditional runtime
// phases.  Text inside any psql conditional is not acceptable evidence for
// those phases: even a currently true variable could be rebound by a future
// caller.  A psql meta-command is also executable only while PostgreSQL's
// lexer is outside comments, identifiers, and every string form.  Preserve
// byte positions while masking inert backslashes and conditional branches.
const postgresqlExecutableMask=source=>{
  let result='',state='normal',dollar=null,blockDepth=0,escapeString=false;
  const blank=ch=>ch==='\n'||ch==='\r'?ch:' ';
  for(let index=0;index<source.length;index++){
    const ch=source[index],next=source[index+1];
    if(state==='line-comment'){
      if(ch==='\n'||ch==='\r'){result+=ch;state='normal';}else result+=' ';
      continue;
    }
    if(state==='block-comment'){
      if(ch==='/'&&next==='*'){result+='  ';index++;blockDepth++;continue;}
      if(ch==='*'&&next==='/'){result+='  ';index++;if(--blockDepth===0)state='normal';continue;}
      result+=blank(ch);continue;
    }
    if(state==='dollar'){
      if(source.startsWith(dollar,index)){
        result+=' '.repeat(dollar.length);index+=dollar.length-1;state='normal';dollar=null;
      }else result+=blank(ch);
      continue;
    }
    if(state==='single'){
      result+=blank(ch);
      if(escapeString&&ch==='\\'&&next!==undefined){result+=blank(next);index++;continue;}
      if(ch==="'"){
        if(next==="'"){result+=' ';index++;}else state='normal';
      }
      continue;
    }
    if(state==='double'){
      result+=blank(ch);
      if(ch==='"'){
        if(next==='"'){result+=' ';index++;}else state='normal';
      }
      continue;
    }
    if(ch==='-'&&next==='-'){result+='  ';index++;state='line-comment';continue;}
    if(ch==='/'&&next==='*'){result+='  ';index++;state='block-comment';blockDepth=1;continue;}
    if(ch==="'"){escapeString=eStringPrefixAt(source,index);result+=' ';state='single';continue;}
    if(ch==='"'){result+=' ';state='double';continue;}
    if(ch==='$'){
      const delimiter=dollarDelimiterAt(source,index);
      if(delimiter){result+=' '.repeat(delimiter.length);index+=delimiter.length-1;state='dollar';dollar=delimiter;continue;}
    }
    result+=ch;
  }
  if(state==='block-comment'||state==='dollar'||state==='single'||state==='double')
    throw Error('unterminated PostgreSQL lexical construct');
  return result;
};
const psqlTopLevelExecutableSource=source=>{
  if(/\b(?:standard_conforming_strings|set_config|pg_settings)\b/i.test(source))
    throw Error('CTRL008 psql handoff requires fixed standard string configuration');
  const live=stripComments(source),mask=postgresqlExecutableMask(source);
  const executable=[...live].map((ch,index)=>ch==='\\'&&mask[index]!=='\\'?' ':ch).join('');
  let depth=0,result='';
  for(const line of executable.match(/.*(?:\r\n|\n|\r|$)/g)??[]){
    if(line===''&&result.length===live.length)continue;
    const command=line.trimStart();
    if(/^\\if(?:\s|$)/i.test(command)){depth++;result+=line.replace(/[^\r\n]/g,' ');continue;}
    if(/^\\(?:elif|else)(?:\s|$)/i.test(command)){
      if(depth===0)throw Error('psql conditional branch without opening \\if');
      result+=line.replace(/[^\r\n]/g,' ');continue;
    }
    if(/^\\endif(?:\s|$)/i.test(command)){
      if(depth===0)throw Error('psql \\endif without opening \\if');
      depth--;result+=line.replace(/[^\r\n]/g,' ');continue;
    }
    result+=depth===0?line:line.replace(/[^\r\n]/g,' ');
  }
  if(depth!==0)throw Error('unterminated psql conditional');
  return result;
};

// The terminal verification file is itself the final runtime oracle.  psql
// continues after SQL failures unless ON_ERROR_STOP is enabled, so an
// unchanged assertion can otherwise fail while the final success marker is
// still printed.  Inspect only backslash commands that PostgreSQL's lexer
// leaves executable; comment, string, identifier, and dollar-body text is
// deliberately masked by postgresqlExecutableMask().
export function validateTerminalPsqlFailFast(source){
  const mask=postgresqlExecutableMask(source);
  const first=mask.search(/\S/);
  if(first<0)throw Error('CTRL008 terminal verification is empty');
  const firstLineEnd=mask.indexOf('\n',first);
  const firstLine=mask.slice(first,firstLineEnd<0?mask.length:firstLineEnd).trim();
  if(!/^\\set\s+ON_ERROR_STOP\s+on\s*$/i.test(firstLine))
    throw Error('CTRL008 terminal verification must enable ON_ERROR_STOP before executable proof');

  const command=/\\(set|unset)\b/ig;
  for(let match;(match=command.exec(mask));){
    const end=mask.slice(match.index).search(/[\r\n]/);
    const raw=source.slice(match.index,end<0?source.length:match.index+end).trim();
    const executable=mask.slice(match.index,end<0?mask.length:match.index+end).trim();
    const parsed=executable.match(/^\\(set|unset)\s+(\S+)(?:\s+([\s\S]*?))?\s*$/i);
    if(!parsed)throw Error('CTRL008 terminal verification has an unparseable psql setting command');
    const [,operation,variable,value='']=parsed;
    // A computed first argument can resolve to ON_ERROR_STOP even when its
    // source spelling does not.  Fail closed rather than evaluate psql's
    // interpolation and shell-expansion language.
    if(variable.includes(':')||variable.includes('`'))
      throw Error('CTRL008 terminal verification cannot compute a psql setting name');
    const targetsFailFast=variable.toLowerCase()==='on_error_stop';
    if(!targetsFailFast){
      if(/on_error_stop/i.test(raw))
        throw Error('CTRL008 terminal verification cannot indirectly mutate ON_ERROR_STOP');
      continue;
    }
    if(operation.toLowerCase()==='unset')
      throw Error('CTRL008 terminal verification cannot unset ON_ERROR_STOP');
    if(!/^(?:on|true|yes|1)$/i.test(value.trim()))
      throw Error('CTRL008 terminal verification must keep ON_ERROR_STOP enabled');
  }

  const success="SELECT 'ctrl008-terminal-verify-ok';";
  const topLevel=psqlTopLevelExecutableSource(source);
  if(topLevel.split(success).length!==2)
    throw Error('CTRL008 terminal success must be one unconditional executable statement');
  const successAt=source.indexOf(success);
  if(stripComments(source.slice(successAt+success.length)).trim())
    throw Error('CTRL008 terminal success must be the final executable proof');
  return true;
}

// The PostgreSQL runner is frozen, so its required phases must remain complete,
// unconditional statements in main().  Preserve offsets while distinguishing
// executable JavaScript from strings/templates, and reject a phase wrapped in
// a short circuit, ternary, comma expression, label, return path, or block.
const stripJavaScriptComments=source=>{
  let result='',state='normal',blockDepth=0;
  const blank=ch=>ch==='\n'||ch==='\r'?ch:' ';
  for(let index=0;index<source.length;index++){
    const ch=source[index],next=source[index+1];
    if(state==='line'){
      if(ch==='\n'||ch==='\r'){result+=ch;state='normal';}else result+=' ';
      continue;
    }
    if(state==='block'){
      if(ch==='/'&&next==='*'){result+='  ';index++;blockDepth++;continue;}
      if(ch==='*'&&next==='/'){result+='  ';index++;if(--blockDepth===0)state='normal';continue;}
      result+=blank(ch);continue;
    }
    if(state==='single'||state==='double'||state==='template'){
      result+=ch;
      if(ch==='\\'&&next!==undefined){result+=next;index++;continue;}
      if((state==='single'&&ch==="'")||(state==='double'&&ch==='"')||(state==='template'&&ch==='`'))state='normal';
      continue;
    }
    if(ch==='/'&&next==='/'){result+='  ';index++;state='line';continue;}
    if(ch==='/'&&next==='*'){result+='  ';index++;state='block';blockDepth=1;continue;}
    if(ch==="'"){result+=ch;state='single';continue;}
    if(ch==='"'){result+=ch;state='double';continue;}
    if(ch==='`'){result+=ch;state='template';continue;}
    result+=ch;
  }
  if(state==='block'||state==='single'||state==='double'||state==='template')
    throw Error('unterminated JavaScript lexical construct');
  return result;
};
const javascriptBraceDepthAt=(source,end)=>{
  let depth=0,state='normal';
  for(let index=0;index<end;index++){
    const ch=source[index],next=source[index+1];
    if(state!=='normal'){
      if(ch==='\\'&&next!==undefined){index++;continue;}
      if((state==='single'&&ch==="'")||(state==='double'&&ch==='"')||(state==='template'&&ch==='`'))state='normal';
      continue;
    }
    if(ch==="'"){state='single';continue;}
    if(ch==='"'){state='double';continue;}
    if(ch==='`'){state='template';continue;}
    if(ch==='{')depth++;else if(ch==='}')depth--;
  }
  return depth;
};
const javascriptExecutableMask=source=>{
  let result='',state='normal';
  const blank=ch=>ch==='\n'||ch==='\r'?ch:' ';
  for(let index=0;index<source.length;index++){
    const ch=source[index],next=source[index+1];
    if(state!=='normal'){
      result+=blank(ch);
      if(ch==='\\'&&next!==undefined){result+=blank(next);index++;continue;}
      if((state==='single'&&ch==="'")||(state==='double'&&ch==='"')||(state==='template'&&ch==='`'))state='normal';
      continue;
    }
    if(ch==="'"){result+=' ';state='single';continue;}
    if(ch==='"'){result+=' ';state='double';continue;}
    if(ch==='`'){result+=' ';state='template';continue;}
    result+=ch;
  }
  if(state!=='normal')throw Error('unterminated JavaScript lexical construct');
  return result;
};
const directMainStatementStart=(mask,opening,end)=>{
  const mainDepth=javascriptBraceDepthAt(mask,opening)+1;
  let braces=mainDepth,parens=0,brackets=0,start=opening+1;
  for(let index=opening+1;index<end;index++){
    const ch=mask[index];
    if(ch==='{'){braces++;continue;}
    if(ch==='}'){
      braces--;
      if(braces===mainDepth&&parens===0&&brackets===0)start=index+1;
      continue;
    }
    if(ch==='('){parens++;continue;}
    if(ch===')'){parens--;continue;}
    if(ch==='['){brackets++;continue;}
    if(ch===']'){brackets--;continue;}
    if(ch===';'&&braces===mainDepth&&parens===0&&brackets===0)start=index+1;
  }
  return start;
};
const requireDirectMainStep=(source,step)=>{
  const main='export async function main(){',opening=source.indexOf(main)+main.length-1,mask=javascriptExecutableMask(source);
  const occurrences=[];let cursor=0;
  while((cursor=source.indexOf(step,cursor))>=0){
    if(mask[cursor]===source[cursor])occurrences.push(cursor);
    cursor+=step.length;
  }
  if(occurrences.length!==1)throw Error('CTRL008 runner phase must occur exactly once as executable JavaScript: '+step);
  const index=occurrences[0],start=directMainStatementStart(mask,opening,index);
  if(opening<main.length-1||index<=opening
    ||javascriptBraceDepthAt(mask,index)!==javascriptBraceDepthAt(mask,opening)+1
    ||source.slice(start,index+step.length).trim()!==step)
    throw Error('CTRL008 runner phase must be a direct executable main statement: '+step);
  return index;
};
const rejectMainReturnBefore=(source,end)=>{
  const main='export async function main(){',opening=source.indexOf(main)+main.length-1;
  const mask=javascriptExecutableMask(source);
  if(opening<main.length-1||end<=opening||/\breturn\b/.test(mask.slice(opening+1,end)))
    throw Error('CTRL008 runner mandatory phases must be reachable before final success');
};
const javascriptSpace=(source,index,end)=>{while(index<end&&/\s/.test(source[index]))index++;return index;};
const javascriptBalancedEnd=(source,index,open,close,end)=>{
  if(source[index]!==open)return -1;
  let depth=1;
  for(index++;index<end;index++){
    if(source[index]===open)depth++;
    else if(source[index]===close&&--depth===0)return index;
  }
  return -1;
};
const javascriptKeywordAt=(source,index,word)=>source.startsWith(word,index)
  &&!/[$\w]/.test(source[index-1]??'')&&!/[$\w]/.test(source[index+word.length]??'');
const javascriptStatementEnd=(mask,index,end)=>{
  index=javascriptSpace(mask,index,end);
  if(index>=end)return index;
  if(mask[index]==='{'){
    const close=javascriptBalancedEnd(mask,index,'{','}',end);
    return close<0?end:close+1;
  }
  const control=mask.slice(index).match(/^(?:if|while|for|with|switch|catch)\b/)?.[0];
  if(control){
    const open=javascriptSpace(mask,index+control.length,end);
    if(mask[open]!=='(')return end;
    const close=javascriptBalancedEnd(mask,open,'(',')',end);
    if(close<0)return end;
    let tail=javascriptStatementEnd(mask,close+1,end);
    if(control==='if'){
      const otherwise=javascriptSpace(mask,tail,end);
      if(javascriptKeywordAt(mask,otherwise,'else'))tail=javascriptStatementEnd(mask,otherwise+4,end);
    }
    return tail;
  }
  if(javascriptKeywordAt(mask,index,'do')){
    let tail=javascriptStatementEnd(mask,index+2,end);
    const repeat=javascriptSpace(mask,tail,end);
    if(javascriptKeywordAt(mask,repeat,'while')){
      const open=javascriptSpace(mask,repeat+5,end),close=javascriptBalancedEnd(mask,open,'(',')',end);
      if(close>=0)tail=javascriptSpace(mask,close+1,end)+(mask[javascriptSpace(mask,close+1,end)]===';'?1:0);
    }
    return tail;
  }
  const label=mask.slice(index,end).match(/^[$A-Za-z_][$\w]*\s*:/)?.[0];
  if(label)return javascriptStatementEnd(mask,index+label.length,end);
  let parens=0,brackets=0,braces=0;
  for(let cursor=index;cursor<end;cursor++){
    const ch=mask[cursor];
    if(ch==='(')parens++;else if(ch===')')parens--;
    else if(ch==='[')brackets++;else if(ch===']')brackets--;
    else if(ch==='{')braces++;else if(ch==='}'&&braces>0)braces--;
    else if(ch===';'&&parens===0&&brackets===0&&braces===0)return cursor+1;
  }
  return end;
};
const stripOuterJavaScriptParens=value=>{
  for(;;){
    value=value.trim();
    if(value[0]!=='(')return value;
    const close=javascriptBalancedEnd(value,0,'(',')',value.length);
    if(close!==value.length-1)return value;
    value=value.slice(1,-1);
  }
};
const simpleJavaScriptStringValue=value=>{
  const quote=value[0];
  if((quote!=="'"&&quote!=='"'&&quote!=='`')||value.at(-1)!==quote
    ||(quote==='`'&&value.includes('${')))return null;
  let result='';
  for(let index=1;index<value.length-1;index++){
    const ch=value[index];
    if(ch!=='\\'){result+=ch;continue;}
    if(++index>=value.length-1)return null;
    const escaped=value[index];
    if(escaped==='\n')continue;
    if(escaped==='\r'){
      if(value[index+1]==='\n')index++;
      continue;
    }
    const simple={b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v','0':'\0'}[escaped];
    if(simple!==undefined){result+=simple;continue;}
    if(escaped==='x'&&/^[\da-fA-F]{2}/.test(value.slice(index+1))){
      result+=String.fromCodePoint(Number.parseInt(value.slice(index+1,index+3),16));index+=2;continue;
    }
    if(escaped==='u'){
      const braced=value.slice(index+1).match(/^\{([\da-fA-F]{1,6})\}/);
      if(braced){result+=String.fromCodePoint(Number.parseInt(braced[1],16));index+=braced[0].length;continue;}
      if(/^[\da-fA-F]{4}/.test(value.slice(index+1))){
        result+=String.fromCodePoint(Number.parseInt(value.slice(index+1,index+5),16));index+=4;continue;
      }
    }
    result+=escaped;
  }
  return result;
};
const simpleConstantValue=input=>{
  const value=stripOuterJavaScriptParens(input);
  if(value==='true'||value==='false')return {abrupt:false,kind:'boolean',value:value==='true',truthy:value==='true'};
  if(value==='null')return {abrupt:false,kind:'null',value:null,truthy:false};
  if(value==='undefined')return {abrupt:false,kind:'undefined',value:undefined,truthy:false};
  if(value==='NaN')return {abrupt:false,kind:'number',value:Number.NaN,truthy:false};
  if(value==='Infinity')return {abrupt:false,kind:'number',value:Infinity,truthy:true};
  if(value[0]==='!'||value[0]==='+'||value[0]==='-'){
    const inner=simpleConstantValue(value.slice(1));
    if(!inner)return null;
    if(inner.abrupt)return inner;
    if(value[0]==='!')return {abrupt:false,kind:'boolean',value:!inner.truthy,truthy:!inner.truthy};
    if(value[0]==='+'&&inner.kind==='bigint')return {abrupt:true};
    if(inner.kind!=='number'&&inner.kind!=='bigint')return null;
    const parsed=value[0]==='-'?-inner.value:+inner.value;
    return {abrupt:false,kind:inner.kind,value:parsed,truthy:parsed!==0&&parsed!==0n&&!Number.isNaN(parsed)};
  }
  const bigint=value.match(/^(?:(?:\d(?:_?\d)*)|(?:0[xX][\da-fA-F](?:_?[\da-fA-F])*)|(?:0[bB][01](?:_?[01])*)|(?:0[oO][0-7](?:_?[0-7])*))n$/);
  if(bigint){
    const parsed=BigInt(value.replaceAll('_','').slice(0,-1));
    return {abrupt:false,kind:'bigint',value:parsed,truthy:parsed!==0n};
  }
  if(/^(?:(?:(?:\d(?:_?\d)*)?\.\d(?:_?\d)*|\d(?:_?\d)*\.?)(?:[eE][+-]?\d(?:_?\d)*)?|0[xX][\da-fA-F](?:_?[\da-fA-F])*|0[bB][01](?:_?[01])*|0[oO][0-7](?:_?[0-7])*)$/.test(value)){
    const parsed=Number(value.replaceAll('_',''));
    return {abrupt:false,kind:'number',value:parsed,truthy:parsed!==0&&!Number.isNaN(parsed)};
  }
  const string=simpleJavaScriptStringValue(value);
  if(string!==null)return {abrupt:false,kind:'string',value:string,truthy:string.length>0};
  if((value[0]==='['&&javascriptBalancedEnd(javascriptExecutableMask(value),0,'[',']',value.length)===value.length-1)
    ||(value[0]==='{'&&javascriptBalancedEnd(javascriptExecutableMask(value),0,'{','}',value.length)===value.length-1))
    return {abrupt:false,kind:'object',value:null,truthy:true};
  return null;
};
const ABRUPT_CONSTANT=Symbol('abrupt constant completion');
const simpleConstantTruthiness=value=>{
  const evaluated=simpleConstantValue(value);
  return evaluated?.abrupt?ABRUPT_CONSTANT:evaluated?.truthy??null;
};
const javascriptForTest=(source,mask,open,close)=>{
  const separators=[];let parens=0,brackets=0,braces=0;
  for(let index=open+1;index<close;index++){
    const ch=mask[index];
    if(ch==='(')parens++;else if(ch===')')parens--;
    else if(ch==='[')brackets++;else if(ch===']')brackets--;
    else if(ch==='{')braces++;else if(ch==='}')braces--;
    else if(ch===';'&&parens===0&&brackets===0&&braces===0)separators.push(index);
  }
  if(separators.length!==2)return null;
  const test=source.slice(separators[0]+1,separators[1]).trim();
  return test===''?true:simpleConstantTruthiness(test);
};
const reachableLoopExitBreak=(source,mask,start,end,unlabeledTargetsCurrent,currentLabels)=>{
  const outcome=(normal=false,outer=false,unlabeled=false,labels=new Set(),continuing=false,continueLabels=new Set())=>
    ({normal,outer,unlabeled,labels,continuing,continueLabels});
  const merge=results=>outcome(results.some(result=>result.normal),results.some(result=>result.outer),
    results.some(result=>result.unlabeled),new Set(results.flatMap(result=>[...result.labels])),
    results.some(result=>result.continuing),new Set(results.flatMap(result=>[...result.continueLabels])));
  const withEnd=(result,end)=>({...result,end});
  const caseHeaderEnd=(index,limit)=>{
    let parens=0,brackets=0,braces=0;
    for(let cursor=index;cursor<limit;cursor++){
      const ch=mask[cursor];
      if(ch==='(')parens++;else if(ch===')')parens--;
      else if(ch==='[')brackets++;else if(ch===']')brackets--;
      else if(ch==='{')braces++;else if(ch==='}')braces--;
      else if(ch===':'&&parens===0&&brackets===0&&braces===0)return cursor+1;
    }
    return limit;
  };
  const scanSequence=(from,to,unlabeled)=>{
    let cursor=javascriptSpace(mask,from,to),result=outcome(true);
    while(cursor<to&&result.normal){
      const statement=scanStatement(cursor,to,unlabeled);
      if(statement.end<=cursor)break;
      result=outcome(statement.normal,result.outer||statement.outer,result.unlabeled||statement.unlabeled,
        new Set([...result.labels,...statement.labels]),result.continuing||statement.continuing,
        new Set([...result.continueLabels,...statement.continueLabels]));
      cursor=javascriptSpace(mask,statement.end,to);
    }
    return result;
  };
  const scanSwitch=(index,open,close,limit)=>{
    const bodyOpen=javascriptSpace(mask,close+1,limit);
    if(mask[bodyOpen]!=='{')return withEnd(outcome(true),javascriptStatementEnd(mask,index,limit));
    const bodyClose=javascriptBalancedEnd(mask,bodyOpen,'{','}',limit);
    if(bodyClose<0)return withEnd(outcome(true),limit);
    const clauses=[];
    let braces=0,parens=0,brackets=0;
    for(let cursor=bodyOpen+1;cursor<bodyClose;cursor++){
      const ch=mask[cursor];
      if(ch==='{'){braces++;continue;}if(ch==='}'){braces--;continue;}
      if(ch==='('){parens++;continue;}if(ch===')'){parens--;continue;}
      if(ch==='['){brackets++;continue;}if(ch===']'){brackets--;continue;}
      if(braces||parens||brackets)continue;
      const kind=javascriptKeywordAt(mask,cursor,'case')?'case':javascriptKeywordAt(mask,cursor,'default')?'default':null;
      if(!kind)continue;
      const headerEnd=caseHeaderEnd(cursor+(kind==='case'?4:7),bodyClose);
      const value=kind==='case'?simpleConstantValue(source.slice(cursor+4,headerEnd-1)):null;
      clauses.push({kind,start:headerEnd,value});cursor=headerEnd-1;
    }
    const discriminant=simpleConstantValue(source.slice(open+1,close));
    if(discriminant?.abrupt)return withEnd(outcome(),bodyClose+1);
    let starts=[];
    if(discriminant){
      let completed=true;
      for(const clause of clauses){
        if(clause.kind!=='case')continue;
        if(clause.value?.abrupt){completed=false;break;}
        if(!clause.value){starts.push(clause.start);continue;}
        if(clause.value.kind===discriminant.kind&&clause.value.kind!=='object'
          &&clause.value.value===discriminant.value){starts.push(clause.start);completed=false;break;}
      }
      if(completed){
        const selected=clauses.find(clause=>clause.kind==='default');
        if(selected)starts.push(selected.start);else starts.push(null);
      }
    }else{
      let completed=true;
      for(const clause of clauses){
        if(clause.kind!=='case')continue;
        if(clause.value?.abrupt){completed=false;break;}
        starts.push(clause.start);
      }
      if(completed){
        const selected=clauses.find(clause=>clause.kind==='default');
        if(selected)starts.push(selected.start);else starts.push(null);
      }
    }
    const results=starts.map(from=>{
      if(from===null)return outcome(true);
      const result=scanSequence(from,bodyClose,true);
      return outcome(result.normal||result.unlabeled,result.outer,false,result.labels,
        result.continuing,result.continueLabels);
    });
    return withEnd(results.length?merge(results):outcome(),bodyClose+1);
  };
  const scanStatement=(index,limit,unlabeled,statementLabels=new Set())=>{
    index=javascriptSpace(mask,index,limit);
    if(mask[index]==='{'){
      const close=javascriptBalancedEnd(mask,index,'{','}',limit);
      const result=scanSequence(index+1,close<0?limit:close,unlabeled);
      return withEnd(result,close<0?limit:close+1);
    }
    if(javascriptKeywordAt(mask,index,'case')||javascriptKeywordAt(mask,index,'default'))
      return withEnd(outcome(true),caseHeaderEnd(index,limit));
    if(javascriptKeywordAt(mask,index,'if')){
      const open=javascriptSpace(mask,index+2,limit),close=javascriptBalancedEnd(mask,open,'(',')',limit);
      if(close<0)return withEnd(outcome(true),limit);
      const truth=simpleConstantTruthiness(source.slice(open+1,close));
      const consequent=scanStatement(close+1,limit,unlabeled);
      const otherwise=javascriptSpace(mask,consequent.end,limit);
      const alternate=javascriptKeywordAt(mask,otherwise,'else')
        ?scanStatement(otherwise+4,limit,unlabeled):withEnd(outcome(true),consequent.end);
      const selected=truth===true?consequent:truth===false?alternate:merge([consequent,alternate]);
      return withEnd(truth===ABRUPT_CONSTANT?outcome():selected,alternate.end);
    }
    const nested=mask.slice(index).match(/^(?:while|for|switch)\b/)?.[0];
    if(nested){
      const open=javascriptSpace(mask,index+nested.length,limit),close=javascriptBalancedEnd(mask,open,'(',')',limit);
      if(close<0)return withEnd(outcome(true),limit);
      if(nested==='switch')return scanSwitch(index,open,close,limit);
      const truth=nested==='while'?simpleConstantTruthiness(source.slice(open+1,close))
        :javascriptForTest(source,mask,open,close);
      const body=scanStatement(close+1,limit,true);
      if(truth===ABRUPT_CONSTANT)return withEnd(outcome(),body.end);
      if(truth===false)return withEnd(outcome(true),body.end);
      const continueLabels=new Set(body.continueLabels);
      for(const label of statementLabels)continueLabels.delete(label);
      const result=outcome(truth===null||body.unlabeled,body.outer,false,body.labels,false,continueLabels);
      return withEnd(result,body.end);
    }
    if(javascriptKeywordAt(mask,index,'do')){
      const body=scanStatement(index+2,limit,true),end=javascriptStatementEnd(mask,index,limit);
      const repeat=javascriptSpace(mask,body.end,limit),open=javascriptSpace(mask,repeat+5,limit);
      const close=javascriptBalancedEnd(mask,open,'(',')',limit);
      const truth=javascriptKeywordAt(mask,repeat,'while')&&close>=0
        ?simpleConstantTruthiness(source.slice(open+1,close)):null;
      const continueLabels=new Set(body.continueLabels);
      const labeledContinue=[...statementLabels].some(label=>continueLabels.delete(label));
      const reachesTest=body.normal||body.continuing||labeledContinue;
      const normal=body.unlabeled||(reachesTest&&truth!==true&&truth!==ABRUPT_CONSTANT);
      return withEnd(outcome(normal,body.outer,false,body.labels,false,continueLabels),end);
    }
    const label=mask.slice(index,limit).match(/^([$A-Za-z_][$\w]*)\s*:/);
    if(label){
      const body=scanStatement(index+label[0].length,limit,unlabeled,new Set([...statementLabels,label[1]]));
      const labels=new Set(body.labels),exits=labels.delete(label[1]);
      return withEnd(outcome(body.normal||exits,body.outer,body.unlabeled,labels,body.continuing,
        body.continueLabels),body.end);
    }
    if(javascriptKeywordAt(mask,index,'break')){
      const tail=mask.slice(index+5,javascriptStatementEnd(mask,index,limit));
      const target=tail.match(/^\s+([$A-Za-z_][$\w]*)/)?.[1];
      const result=target?(currentLabels.has(target)?outcome(false,true):outcome(false,false,false,new Set([target])))
        :outcome(false,false,unlabeled);
      return withEnd(result,javascriptStatementEnd(mask,index,limit));
    }
    if(javascriptKeywordAt(mask,index,'continue')){
      const tail=mask.slice(index+8,javascriptStatementEnd(mask,index,limit));
      const target=tail.match(/^\s+([$A-Za-z_][$\w]*)/)?.[1];
      return withEnd(target?outcome(false,false,false,new Set(),false,new Set([target]))
        :outcome(false,false,false,new Set(),true),javascriptStatementEnd(mask,index,limit));
    }
    for(const abrupt of ['throw','return'])if(javascriptKeywordAt(mask,index,abrupt))
      return withEnd(outcome(),javascriptStatementEnd(mask,index,limit));
    return withEnd(outcome(true),javascriptStatementEnd(mask,index,limit));
  };
  const result=scanStatement(start,end,unlabeledTargetsCurrent);
  return result.outer||result.unlabeled;
};
const rejectUnreachableMainPredecessors=(source,end)=>{
  const main='export async function main(){',opening=source.indexOf(main)+main.length-1;
  const mask=javascriptExecutableMask(source),mainDepth=javascriptBraceDepthAt(mask,opening)+1;
  if(opening<main.length-1||end<=opening)throw Error('CTRL008 runner mandatory phase boundary is invalid');
  const tokens=/\b(?:throw|while|for)\b/g;
  tokens.lastIndex=opening+1;
  for(let match;((match=tokens.exec(mask))&&match.index<end);){
    const index=match.index;
    if(javascriptBraceDepthAt(mask,index)!==mainDepth)continue;
    const prefix=mask.slice(directMainStatementStart(mask,opening,index),index).trim();
    const labels=[...prefix.matchAll(/([$A-Za-z_][$\w]*)\s*:/g)].map(label=>label[1]);
    if(prefix&&labels.join(':')+':'!==prefix.replace(/\s/g,''))continue;
    if(match[0]==='throw')throw Error('CTRL008 runner mandatory phases must be reachable before mandatory phase');
    const open=javascriptSpace(mask,index+match[0].length,end),close=javascriptBalancedEnd(mask,open,'(',')',end);
    if(close<0)continue;
    const truth=match[0]==='while'?simpleConstantTruthiness(source.slice(open+1,close))
      :javascriptForTest(source,mask,open,close);
    if(truth===ABRUPT_CONSTANT)throw Error('CTRL008 runner mandatory phases must be reachable before mandatory phase');
    if(truth!==true)continue;
    const bodyStart=javascriptSpace(mask,close+1,end),bodyEnd=javascriptStatementEnd(mask,bodyStart,end);
    if(!reachableLoopExitBreak(source,mask,bodyStart,bodyEnd,true,new Set(labels)))
      throw Error('CTRL008 runner mandatory phases must be reachable before mandatory phase');
  }
};

// Tokenize only executable SQL structure. Quoted values and dollar bodies are
// deliberately opaque here: text in them is inert unless psql is explicitly
// asked to execute generated rows with \gexec. Quoted identifiers remain
// identifiers so equivalent spellings of the protected predecessor objects do
// not evade the bounded DDL check.
const executableStructureTokens=source=>{
  const tokens=[];
  for(let i=0;i<source.length;){
    const ch=source[i];
    if(/\s/.test(ch)){i++;continue;}
    if(ch==="'"){
      i++;
      while(i<source.length){
        if(source[i]==="'"&&source[i+1]==="'"){i+=2;continue;}
        if(source[i++]==="'")break;
      }
      continue;
    }
    if(ch==='$'){
      const delimiter=dollarDelimiterAt(source,i);
      if(delimiter){
        const end=source.indexOf(delimiter,i+delimiter.length);
        if(end<0)throw Error('unterminated PostgreSQL dollar body');
        i=end+delimiter.length;continue;
      }
    }
    if(ch==='"'){
      let value='';i++;
      while(i<source.length){
        if(source[i]==='"'){
          if(source[i+1]==='"'){value+='"';i+=2;continue;}
          i++;break;
        }
        value+=source[i++];
      }
      tokens.push(value);continue;
    }
    if(ch==='\\'){
      const command=source.slice(i+1).match(/^[A-Za-z]+/)?.[0];
      if(command){tokens.push('\\'+command.toLowerCase());i+=command.length+1;continue;}
    }
    const word=source.slice(i).match(/^[A-Za-z_][A-Za-z0-9_$]*/)?.[0];
    if(word){tokens.push(word.toLowerCase());i+=word.length;continue;}
    i++;
  }
  return tokens;
};
const sequenceAt=(tokens,index,values)=>values.every((value,offset)=>tokens[index+offset]===value);
const protectedName=(tokens,index,name,unqualifiedProtected)=>{
  if(sequenceAt(tokens,index,['build_execution',name]))return {matches:true,width:2};
  if(tokens[index]===name&&unqualifiedProtected)return {matches:true,width:1};
  return {matches:false,width:0};
};
const directProtectedPredecessorDdl=(tokens,unqualifiedProtected=false)=>{
  if(tokens[0]==='alter'&&tokens[1]==='table'){
    let table=2;
    if(sequenceAt(tokens,table,['if','exists']))table+=2;
    if(tokens[table]==='only')table++;
    const target=protectedName(tokens,table,'execution_attempts',unqualifiedProtected);
    if(!target.matches)return false;
    const tail=tokens.slice(table+target.width);
    return tail.some((_,index)=>sequenceAt(tail,index,['owner','to','veroxa_terminal_guardian']))
      ||tail.some((_,index)=>sequenceAt(tail,index,['enable','row','level','security']));
  }
  let cursor=0;
  if(tokens[cursor++]!=='create')return false;
  if(sequenceAt(tokens,cursor,['or','replace']))cursor+=2;
  if(tokens[cursor]==='constraint')cursor++;
  if(tokens[cursor]!=='trigger')return false;
  const on=tokens.indexOf('on',cursor+1);
  if(on<0)return false;
  let table=on+1;if(tokens[table]==='only')table++;
  if(!protectedName(tokens,table,'execution_attempts',unqualifiedProtected).matches)return false;
  return tokens.some((_,index)=>{
    if(!['function','procedure'].includes(tokens[index+1])||tokens[index]!=='execute')return false;
    return protectedName(tokens,index+2,'reject_mutation',unqualifiedProtected).matches;
  });
};

const rejectProtectedPredecessorSealingRoutes=source=>{
  let sessionPath=['$user','public'],localPath=null,inTransaction=false,transactionBase=null;
  const savepoints=[];
  const snapshot=()=>({sessionPath:[...sessionPath],localPath:localPath&&[...localPath]});
  const restore=value=>{sessionPath=[...value.sessionPath];localPath=value.localPath&&[...value.localPath];};
  const effectivePath=()=>localPath??sessionPath;
  const unqualifiedProtected=()=>{
    for(const schema of effectivePath()){
      if(schema==='build_execution')return true;
      if(!['pg_catalog','pg_temp'].includes(schema))return false;
    }
    return false;
  };
  const pathValue=value=>{
    let input=value.trim();
    if(input.startsWith("'")&&input.endsWith("'"))input=input.slice(1,-1).replaceAll("''", "'");
    const result=[];
    for(const part of input.split(',')){
      const item=part.trim();
      if(/^"(?:[^"]|"")+"$/.test(item))result.push(item.slice(1,-1).replaceAll('""','"'));
      else if(/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(item))result.push(item.toLowerCase());
      else return null;
    }
    return result.length?result:null;
  };
  const savepointName=value=>{
    const match=value.match(/^"((?:[^"]|"")+?)"$|^([A-Za-z_][A-Za-z0-9_$]*)$/);
    return match?(match[1]===undefined?match[2].toLowerCase():match[1].replaceAll('""','"')):null;
  };
  for(const statement of scanSql(source).statements){
    const normalized=statement.trim().replace(/;\s*$/,'').trim();
    if(/^(?:BEGIN|START\s+TRANSACTION)(?:\s+[^;]+)?$/i.test(normalized)){
      transactionBase=snapshot();inTransaction=true;localPath=null;savepoints.length=0;continue;
    }
    const rollbackTo=normalized.match(/^ROLLBACK(?:\s+(?:WORK|TRANSACTION))?\s+TO(?:\s+SAVEPOINT)?\s+(.+)$/i);
    if(rollbackTo){
      const name=savepointName(rollbackTo[1].trim());
      const position=name===null?-1:savepoints.map(item=>item.name).lastIndexOf(name);
      if(position>=0){restore(savepoints[position].snapshot);savepoints.length=position+1;}continue;
    }
    const savepoint=normalized.match(/^SAVEPOINT\s+(.+)$/i);
    if(savepoint){
      if(!inTransaction){transactionBase=snapshot();inTransaction=true;localPath=null;}
      const name=savepointName(savepoint[1].trim());if(name!==null)savepoints.push({name,snapshot:snapshot()});continue;
    }
    const release=normalized.match(/^RELEASE(?:\s+SAVEPOINT)?\s+(.+)$/i);
    if(release){
      const name=savepointName(release[1].trim());
      const position=name===null?-1:savepoints.map(item=>item.name).lastIndexOf(name);
      if(position>=0)savepoints.length=position;continue;
    }
    const transactionEnd=normalized.match(/^(COMMIT|END|ROLLBACK|ABORT)(?:\s+(?:WORK|TRANSACTION))?(?:\s+AND\s+(NO\s+)?CHAIN)?$/i);
    if(transactionEnd){
      if(inTransaction&&/^(?:ROLLBACK|ABORT)$/i.test(transactionEnd[1]))restore(transactionBase);
      localPath=null;savepoints.length=0;
      const chain=/\sAND\s+CHAIN$/i.test(normalized);inTransaction=chain;transactionBase=chain?snapshot():null;continue;
    }
    const set=normalized.match(/^SET\s+(?:(LOCAL|SESSION)\s+)?search_path\s*(?:=|TO)\s*(.+)$/i);
    if(set){
      const next=/^default$/i.test(set[2].trim())?['$user','public']:pathValue(set[2]);
      if(next){
        if(set[1]?.toLowerCase()==='local'){if(inTransaction)localPath=next;}
        else{sessionPath=next;localPath=null;}
      }
      continue;
    }
    const setConfig=normalized.match(/^SELECT\s+(?:(?:pg_catalog|"pg_catalog")\s*\.\s*)?(?:set_config|"set_config")\s*\(\s*'search_path'\s*,\s*'((?:[^']|'')*)'\s*,\s*(true|false)\s*\)$/i);
    if(setConfig){
      const next=pathValue(setConfig[1].replaceAll("''", "'"));
      if(next){
        if(setConfig[2].toLowerCase()==='true'){if(inTransaction)localPath=next;}
        else{sessionPath=next;localPath=null;}
      }
      continue;
    }
    if(/^RESET\s+(?:search_path|ALL)$/i.test(normalized)){sessionPath=['$user','public'];localPath=null;continue;}
    const protectedHere=unqualifiedProtected();
    if(directProtectedPredecessorDdl(executableStructureTokens(statement),protectedHere))
      throw Error('protected predecessor sealing DDL outside exact CTRL008 sealing context');
  }
};

// This is deliberately a bounded GRANT parser, not a general SQL parser. It
// splits top-level statements without treating semicolons inside quoted or
// dollar-quoted function bodies as boundaries, then tokenizes enough of the
// PostgreSQL object-GRANT grammar to reason about FUNCTION/ROUTINE targets,
// quoted identifiers, grantee lists, and trailing grant options.
const sqlStatements=source=>scanSql(source).statements;
const grantTokens=statement=>{
  const tokens=[];
  for(let i=0;i<statement.length;){
    const ch=statement[i];
    if(/\s/.test(ch)){i++;continue;}
    if(ch==='"'){
      let value='';i++;
      while(i<statement.length){
        if(statement[i]==='"'){
          if(statement[i+1]==='"'){value+='"';i+=2;continue;}
          i++;break;
        }
        value+=statement[i++];
      }
      tokens.push({kind:'identifier',value,quoted:true});continue;
    }
    if(ch==="'"){
      let value='';i++;
      while(i<statement.length){
        if(statement[i]==="'"){
          if(statement[i+1]==="'"){value+="'";i+=2;continue;}
          i++;break;
        }
        value+=statement[i++];
      }
      tokens.push({kind:'string',value});continue;
    }
    const word=statement.slice(i).match(/^[A-Za-z_][A-Za-z0-9_$]*/)?.[0];
    if(word){tokens.push({kind:'identifier',value:word.toLowerCase(),quoted:false});i+=word.length;continue;}
    tokens.push({kind:'symbol',value:ch});i++;
  }
  return tokens;
};
const keyword=(token,value)=>token?.kind==='identifier'&&!token.quoted&&token.value===value;
const topLevelToken=(tokens,value,start=0)=>{
  let depth=0;
  for(let i=start;i<tokens.length;i++){
    if(tokens[i].value==='('||tokens[i].value==='[')depth++;
    else if(tokens[i].value===')'||tokens[i].value===']')depth--;
    else if(depth===0&&keyword(tokens[i],value))return i;
  }
  return -1;
};
const schemaWideGrantTouchesBuildExecution=object=>{
  for(let index=0;index+3<object.length;index++){
    if(object[index]?.value!=='all'||!['functions','routines'].includes(object[index+1]?.value)
      ||object[index+2]?.value!=='in'||object[index+3]?.value!=='schema')continue;
    // PostgreSQL accepts a comma-separated schema list. Inspect the complete
    // object slice up to TO rather than only the first schema name.
    for(let cursor=index+4;cursor<object.length;cursor++){
      if(object[cursor]?.kind==='identifier'&&object[cursor].value==='build_execution')return true;
    }
  }
  return false;
};
const adapterAuthorizedGuardians=new Set([
  'veroxa_coordinator_guardian','veroxa_terminal_guardian','veroxa_execution_guardian'
]);
const createRoleList=(tokens,start)=>{
  const roles=[];
  // PostgreSQL's CREATE ROLE membership options require one role identifier,
  // followed only by comma-plus-identifier pairs.  A required identifier may
  // itself be an unquoted keyword (for example a role named `login`), so option
  // keywords are meaningful only after a complete list item, never where the
  // grammar requires the first or a post-comma identifier.
  let index=start,needsIdentifier=true;
  while(index<tokens.length){
    const token=tokens[index];
    if(needsIdentifier){
      if(token?.kind!=='identifier')break;
      roles.push(token.value);index++;needsIdentifier=false;continue;
    }
    if(token?.kind==='symbol'&&token.value===','){
      index++;needsIdentifier=true;continue;
    }
    // The role list is complete.  The caller's outer scan will recognize any
    // following CREATE option (ROLE, ADMIN, IN ROLE, and so on).
    break;
  }
  return roles;
};
const createRoleMembershipEdges=tokens=>{
  if(!keyword(tokens[0],'create')
    ||!['role','user','group'].some(value=>keyword(tokens[1],value))
    ||tokens[2]?.kind!=='identifier')return [];
  const created=tokens[2].value,edges=[];
  for(let index=3;index<tokens.length;index++){
    if(keyword(tokens[index],'in')
      &&(keyword(tokens[index+1],'role')||keyword(tokens[index+1],'group'))){
      for(const granted of createRoleList(tokens,index+2))edges.push({member:created,granted});
      continue;
    }
    // ROLE, USER, and ADMIN are the converse CREATE ROLE spellings: the
    // listed existing roles become members of the newly created role.
    if(['role','user','admin'].some(value=>keyword(tokens[index],value))
      &&!keyword(tokens[index-1],'in'))
      for(const member of createRoleList(tokens,index+1))edges.push({member,granted:created});
  }
  return edges;
};
const rejectProceduralCreateRoleMembership=source=>{
  const tokens=grantTokens(source),edges=[];
  for(let index=0;index<tokens.length;index++){
    if(!keyword(tokens[index],'create'))continue;
    let end=index;
    while(end<tokens.length&&tokens[end].value!==';')end++;
    edges.push(...createRoleMembershipEdges(tokens.slice(index,end)));
  }
  if(edges.some(edge=>adapterAuthorizedGuardians.has(edge.granted)))
    throw Error('CTRL008 adapter-authorized guardian role-membership bridge is forbidden');
};
const rejectRoleMembershipBridges=source=>{
  const edges=[];
  for(const statement of sqlStatements(source)){
    const tokens=grantTokens(statement);
    if(keyword(tokens[0],'grant')){
      const to=topLevelToken(tokens,'to',1),on=topLevelToken(tokens,'on',1);
      if(to>1&&on<0){
        const granted=tokens.slice(1,to).filter(token=>token.kind==='identifier').map(token=>token.value);
        const end=[topLevelToken(tokens,'with',to+1),topLevelToken(tokens,'granted',to+1)]
          .filter(index=>index>=0).reduce((lowest,index)=>Math.min(lowest,index),tokens.length);
        const members=tokens.slice(to+1,end).filter(token=>token.kind==='identifier').map(token=>token.value);
        for(const member of members)for(const role of granted)edges.push({member,granted:role});
      }
    }
    // ALTER GROUP role ADD USER is PostgreSQL's legacy membership spelling.
    if(keyword(tokens[0],'alter')&&keyword(tokens[1],'group')
      &&tokens[2]?.kind==='identifier'&&keyword(tokens[3],'add')&&keyword(tokens[4],'user'))
      for(const member of tokens.slice(5).filter(token=>token.kind==='identifier').map(token=>token.value))
        edges.push({member,granted:tokens[2].value});
    // A procedural body may prefix a utility statement with BEGIN/THEN/ELSE.
    // Inspect each executable CREATE keyword rather than assuming it is the
    // first token in the scanner chunk.
    for(let index=0;index<tokens.length;index++)
      if(keyword(tokens[index],'create'))edges.push(...createRoleMembershipEdges(tokens.slice(index)));
  }
  // An edge is member -> granted role, which is the direction in which SET
  // ROLE authority flows. Reject every direct or chained route into an
  // adapter-authorized guardian while leaving unrelated role relationships
  // available to accepted predecessor setup.
  const reachable=new Set(adapterAuthorizedGuardians);
  for(let changed=true;changed;){
    changed=false;
    for(const edge of edges)if(reachable.has(edge.granted)&&!reachable.has(edge.member)){
      reachable.add(edge.member);changed=true;
    }
  }
  if(edges.some(edge=>adapterAuthorizedGuardians.has(edge.granted))
    ||edges.some(edge=>reachable.has(edge.member)&&reachable.has(edge.granted)))
    throw Error('CTRL008 adapter-authorized guardian role-membership bridge is forbidden');
};
const statementTargetsWaveProgramAdapter=tokens=>{
  const on=topLevelToken(tokens,'on',1),to=on<0?-1:topLevelToken(tokens,'to',on+1);
  if(tokens[0]?.value!=='grant'||on<0||to<0)return false;
  const privilege=tokens.slice(1,on).filter(token=>token.kind==='identifier').map(token=>token.value);
  if(!privilege.includes('execute')&&!privilege.includes('all'))return false;
  const object=tokens.slice(on+1,to);
  const kind=object.findIndex(token=>token.kind==='identifier'&&['function','routine'].includes(token.value));
  if(kind>=0){
    for(let i=kind+1;i<object.length;i++){
      if(object[i]?.kind!=='identifier'||object[i].value!=='ctrl008_terminal_program')continue;
      if(object[i-1]?.value==='.'&&object[i-2]?.kind==='identifier'){
        if(object[i-2].value==='build_execution')return true;
        continue;
      }
      // An unqualified routine name can resolve through search_path. Treat it
      // as targeting the only CTRL008 adapter rather than accepting an
      // authority-sensitive spelling.
      return true;
    }
  }
  return schemaWideGrantTouchesBuildExecution(object);
};
const exactWaveProgramGrantBoundary=source=>{
  const canonical='GRANT EXECUTE ON FUNCTION build_execution.ctrl008_terminal_program(text,text) TO veroxa_coordinator_guardian,veroxa_terminal_guardian,veroxa_execution_guardian;';
  const grants=[];
  for(const statement of sqlStatements(source)){
    const tokens=grantTokens(statement);
    if(statementTargetsWaveProgramAdapter(tokens))grants.push(statement.replace(/\s+/g,' ').trim());
  }
  if(grants.length!==1||grants[0]!==canonical)
    throw Error('CTRL008 terminal program adapter grant is not the exact single three-role grant');
};
const statementTargetsWaveView=tokens=>{
  const on=topLevelToken(tokens,'on',1),to=on<0?-1:topLevelToken(tokens,'to',on+1);
  if(tokens[0]?.value!=='grant'||on<0||to<0)return false;
  const privileges=tokens.slice(1,on).filter(token=>token.kind==='identifier').map(token=>token.value);
  if(!privileges.includes('select')&&!privileges.includes('all'))return false;
  const object=tokens.slice(on+1,to);
  for(let index=0;index<object.length;index++){
    if(object[index]?.kind!=='identifier'||object[index].value!=='ctrl008_wave_source')continue;
    if(index>=2&&object[index-1]?.value==='.'&&object[index-2]?.kind==='identifier')
      return object[index-2].value==='build_control';
    // An unqualified name is search_path-sensitive and therefore cannot be
    // accepted as an additional grant on the protected CTRL008 projection.
    return true;
  }
  return false;
};
const exactWaveViewGrantBoundary=source=>{
  const expected=[
    'GRANT SELECT ON build_control.ctrl008_wave_source TO veroxa_execution_guardian;',
    'GRANT SELECT ON build_control.ctrl008_wave_source TO veroxa_terminal_guardian;'
  ].sort();
  const grants=[];
  for(const statement of sqlStatements(source)){
    const tokens=grantTokens(statement);
    if(statementTargetsWaveView(tokens))grants.push(statement.replace(/\s+/g,' ').trim());
  }
  grants.sort();
  if(JSON.stringify(grants)!==JSON.stringify(expected))
    throw Error('CTRL008 wave projection SELECT grant is not the exact two-guardian set');
};
const terminalGuardianGrantBoundary=source=>{
  const allowed=new Set(['exact_keys','sha256_json','execution_journal_complete']);
  const forbidden=new Set(['entry_sha','stage_payload_valid','execution_journal_binding_sha256']);
  const canonical=new Set([
    'GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian;',
    'GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian;',
    'GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian;'
  ]);
  for(const statement of sqlStatements(source)){
    const tokens=grantTokens(statement);
    if(tokens[0]?.value!=='grant')continue;
    const on=topLevelToken(tokens,'on',1),to=on<0?-1:topLevelToken(tokens,'to',on+1);
    if(on<0||to<0)continue;
    const option=topLevelToken(tokens,'with',to+1),granted=topLevelToken(tokens,'granted',to+1);
    const granteeEnd=Math.min(option<0?tokens.length:option,granted<0?tokens.length:granted);
    const terminalGrantee=tokens.slice(to+1,granteeEnd)
      .some(token=>token.kind==='identifier'&&token.value==='veroxa_terminal_guardian');
    const targets=[];let depth=0;
    for(let i=on+1;i<to;i++){
      const token=tokens[i];
      if(token.value==='('||token.value==='['){depth++;continue;}
      if(token.value===')'||token.value===']'){depth--;continue;}
      if(depth!==0||token.kind!=='identifier'||tokens[i+1]?.value!=='(')continue;
      const qualified=i>=2&&tokens[i-1]?.value==='.'&&tokens[i-2]?.kind==='identifier';
      targets.push({schema:qualified?tokens[i-2].value:null,name:token.value});
    }
    const protectedTargets=targets.filter(target=>target.schema===null||target.schema==='build_execution');
    const protectedAllowed=protectedTargets.filter(target=>allowed.has(target.name));
    if(protectedAllowed.length){
      const normalized=statement.replace(/\s+/g,' ').trim();
      if(!canonical.has(normalized))
        throw Error('terminal guardian predecessor helper grant is broader than exact call graph');
    }
    if(!terminalGrantee)continue;
    const objectTokens=tokens.slice(on+1,to);
    const allFunctionsOrRoutines=schemaWideGrantTouchesBuildExecution(objectTokens);
    if(allFunctionsOrRoutines||protectedTargets.some(target=>forbidden.has(target.name)))
      throw Error('terminal guardian predecessor helper grant is broader than exact call graph');
  }
};

export function assertNoPsqlVariablesInDollarQuotedBodies(source){
  const variable=/(^|[^:]):(?:'[^'\r\n]+'|"[^"\r\n]+"|\{\??[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/m;
  let cursor=0;
  while(cursor<source.length){
    const open=source.slice(cursor).match(/\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
    if(!open)break;
    const start=cursor+open.index,delimiter=open[0];
    const end=source.indexOf(delimiter,start+delimiter.length);
    if(end<0)throw Error('unterminated dollar-quoted contender body: '+delimiter);
    if(variable.test(source.slice(start+delimiter.length,end)))
      throw Error('psql contender variable is dead inside dollar-quoted body: '+delimiter);
    cursor=end+delimiter.length;
  }
  return true;
}

export function validateRunner(source){
  const live=stripJavaScriptComments(source);
  const integration="marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok');";
  const race="marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok');";
  const recovery="marker(psql(url,'db/bootstrap/bootstrap_ctrl003_forward_recovery.psql',vars),'ctrl003f-bootstrap-ok');";
  const ctrl006="psql(url,'db/bootstrap/bootstrap_ctrl006.psql',vars);marker(psql(url,'db/tests/006_ctrl006.sql'),'ctrl006-integration-sql-ok');";
  const ctrl007="psql(url,'db/bootstrap/bootstrap_ctrl007.psql',vars);marker(psql(url,'db/tests/007_ctrl007.sql'),'ctrl007-integration-sql-ok');";
  const positions=[integration,race,recovery,ctrl006,ctrl007].map(step=>requireDirectMainStep(live,step));
  if(positions.some((position,index)=>index>0&&position<=positions[index-1]))
    throw Error('CTRL008 runner predecessor order mismatch');
  const unknown="await unknownContender(url);";
  const setup="marker(psql(url,'db/tests/ctrl008_terminal_setup.sql'),'ctrl008-terminal-setup-ok');";
  const verify="marker(psql(url,'db/tests/ctrl008_terminal_verify.sql'),'ctrl008-terminal-verify-ok');";
  const catalog="marker(psql(url,'db/tests/ctrl008_catalog_readback.sql'),'ctrl008-catalog-readback-ok');";
  const setupPosition=requireDirectMainStep(live,setup);
  const verifyPosition=requireDirectMainStep(live,verify);
  const catalogPosition=requireDirectMainStep(live,catalog);
  const fingerprint="const originalFingerprint=fingerprint(url);";
  const restore="const restoredFingerprint=restoreFingerprint(url,restoreUrl);";
  const comparison="if(restoredFingerprint!==originalFingerprint)throw Error(`CTRL008 backup/restore fingerprint mismatch ${originalFingerprint} ${restoredFingerprint}`);";
  const success="process.stdout.write('ctrl008-matrix-ok revoke,drain,hold,seal,replay,terminal-vs-action,terminal-vs-terminal,stale-writers,crash,predecessors,backup-restore\\nctrl008-concurrency-ok no-deadlock\\nctrl008-restore-ok fingerprint='+originalFingerprint+'\\nctrl008-cleanup-ok processes=0\\nctrl008-postgres-ok\\n');";
  const finalPositions=[fingerprint,restore,comparison,success].map(step=>requireDirectMainStep(live,step));
  const mandatoryPositions=[setupPosition,verifyPosition,catalogPosition,...finalPositions];
  if(mandatoryPositions.some((position,index)=>index>0&&position<=mandatoryPositions[index-1]))
    throw Error('CTRL008 positive wave mapping proof must run after terminal fixture setup and before shared catalog readback');
  rejectUnreachableMainPredecessors(live,finalPositions.at(-1));
  rejectMainReturnBefore(live,finalPositions.at(-1));
  const unknownPosition=requireDirectMainStep(live,unknown);
  if(unknownPosition<=setupPosition||unknownPosition>=live.indexOf("contender(url,'terminal')"))
    throw Error('CTRL008 runner must deliberately reject one unknown contender before known contender actions');
  required(live,['assertSessionHelperImports();',"contender(url,'action')",
    "contender(url,'settle')","contender(url,'terminal')",'assertUnknownContenderFailure'],'CTRL008 runner session composition');
  return true;
}

export function validateTerminalWaveReadback(source){
  const live=psqlTopLevelExecutableSource(source);
  if(live.split(TERMINAL_GUARDIAN_WAVE_READBACK).length!==2)
    throw Error('CTRL008 terminal guardian exact post-fixture wave mapping readback must occur once');
  if(live.split(EXECUTION_GUARDIAN_WAVE_READBACK).length!==2)
    throw Error('CTRL008 execution guardian exact post-fixture wave mapping readback must occur once');
  const fixtureProof=live.indexOf("RAISE EXCEPTION 'accepted predecessor revocations are missing'");
  const terminal=live.indexOf(TERMINAL_GUARDIAN_WAVE_READBACK);
  const execution=live.indexOf(EXECUTION_GUARDIAN_WAVE_READBACK);
  const stale=live.indexOf('CREATE FUNCTION pg_temp.ctrl008_fenced_counts()');
  const catalog=live.indexOf('\\ir ctrl008_catalog_readback.sql');
  if(fixtureProof<0||terminal<=fixtureProof||execution<=terminal||stale<=execution||catalog<=stale
    ||live.split('\\ir ctrl008_catalog_readback.sql').length!==2)
    throw Error('CTRL008 wave mapping readback phase order or catalog handoff mismatch');
  if(live.slice(terminal+TERMINAL_GUARDIAN_WAVE_READBACK.length,execution).trim()!=='')
    throw Error('CTRL008 terminal guardian role reset must flow directly to the execution guardian proof');
  if(/\bSET\s+ROLE\s+veroxa_(?:terminal|execution)_guardian\s*;/i.test(
    live.slice(execution+EXECUTION_GUARDIAN_WAVE_READBACK.length,stale)))
    throw Error('CTRL008 guardian role re-entry after wave readback RESET ROLE is forbidden');
  return true;
}

export function validateTerminalIdentityFixture(source){
  const live=stripComments(source),compact=live.replace(/\s+/g,' ');
  const owner='SET ROLE veroxa_build_owner;';
  if(compact.split(owner).length!==2)
    throw Error('CTRL008 terminal fixture must enter the accepted build owner exactly once');
  const start=compact.indexOf(owner),end=compact.indexOf('RESET ROLE;',start+owner.length);
  if(end<0)throw Error('CTRL008 terminal fixture build-owner role is not reset');
  const block=compact.slice(start,end);
  const relations=[...block.matchAll(/INSERT INTO build_control\.([a-z_]+)\s*\(/g)].map(match=>match[1]);
  const expected=['program_identities','program_versions','gate_identities','gate_versions',
    'wave_identities','wave_versions','task_identities','task_versions'];
  if(JSON.stringify(relations)!==JSON.stringify(expected))
    throw Error('CTRL008 terminal fixture finite identity chain is absent, duplicated, or out of order');
  required(block,[
    "VALUES ( 'PROGRAM-A','ctrl008-terminal-gate1-fixture',1,",
    "VALUES ('PROGRAM-A',1,'active',",
    "VALUES ( 'GATE-001','PROGRAM-A',1,'ctrl008-terminal-control',",
    "VALUES ('GATE-001',1,'active',",
    "VALUES ( 'WAVE-G1-001','PROGRAM-A',1,",
    "VALUES ('WAVE-G1-001',1,'draft',false,",
    "VALUES ( 'CTRL-008','GATE-001','WAVE-G1-001',1,'release-revocation-and-terminal-shutdown',",
    "VALUES ('CTRL-008',1,'planned',",
    "SELECT (build_control.activate_wave('WAVE-G1-001',1,1)).status;"
  ],'CTRL008 terminal finite identity chain');
  const assertion='complete active Gate-1 identity chain must precede coordinator policy admission';
  const dependency="SELECT build_control.coordinator_dependency_sha256('CTRL-008')";
  const policy='SELECT build_control.admit_coordinator_wave_policy(';
  if(compact.indexOf(assertion,end)<=end
    ||compact.indexOf(dependency,end)<=compact.indexOf(assertion,end)
    ||compact.indexOf(policy,end)<=compact.indexOf(dependency,end))
    throw Error('CTRL008 terminal identity readback must precede coordinator policy admission');
  return true;
}

export function validateMigration(source){
  const scanned=scanSql(source,{enforceConfiguration:true});
  const live=scanned.source,compact=live.replace(/\s+/g,' ');
  requireExactProceduralSealingContext(live);
  rejectProtectedPredecessorSealingRoutes(live);
  if(scanned.metaCommands.some(item=>item.command==='gexec'))
    throw Error('executable psql \\gexec is forbidden in the CTRL008 migration');
  required(live,[
    "'REVOKE_NEW_WORK','DRAIN_AND_SEAL','EMERGENCY_HOLD'",
    'CREATE FUNCTION build_execution.ctrl008_caller_payload_safe',
    'CREATE FUNCTION build_action.ctrl008_action_authority_revoked',
    'CREATE FUNCTION build_execution.ctrl008_wave_terminal_revoked',
    'CREATE FUNCTION build_execution.ctrl008_guard_policy_terminal_denied',
    'JOIN build_control.task_identities t ON t.task_id=l.task_id',
    'CREATE TABLE build_execution.terminal_requests',
    'CREATE FUNCTION build_execution.ctrl008_terminal_program',
    'CREATE TABLE build_execution.terminal_authorities',
    'CREATE FUNCTION build_execution.admit_terminal_authority',
    'CREATE FUNCTION build_execution.ctrl008_lock_transition',
    'CREATE TABLE build_execution.terminal_revocations',
    'CREATE TABLE build_execution.terminal_records',
    'CREATE TABLE build_execution.terminal_events',
    'CREATE TABLE build_execution.terminal_shutdown_outbox',
    'CREATE TABLE build_execution.terminal_shutdown_receipts',
    'CREATE FUNCTION build_execution.admit_terminal_request',
    'CREATE FUNCTION build_execution.ctrl008_accepted_pass_evidence',
    'CREATE FUNCTION build_execution.apply_terminal_control',
    'CREATE FUNCTION build_execution.record_terminal_shutdown_receipt',
    'CREATE FUNCTION build_execution.ctrl008_deny_after_terminal',
    'build_control.revoke_coordinator_authority',
    'build_action.revoke_grant',
    "jsonb_object_keys(p))=7",
    "format('CTRL-%s',lpad(n::text,3,'0'))",
    "p->>'program_id'<>'VEROXA-2.2' OR p->>'gate_id'<>'GATE-001'",
    "p->'accepted_pass_evidence' IS DISTINCT FROM accepted",
    'build_action.ctrl008_terminal_authority_source',
    'terminal authority is absent, expired, or incompatible',
    'terminal authority has no authenticated compatible action authority',
    'action_authority.program_id IS DISTINCT FROM authority.action_program_id',
    'action_authority.gate_id IS DISTINCT FROM authority.action_gate_id',
    'action_authority.program_id IS DISTINCT FROM coordinator_program',
    "s.program_id=p->>'program_id'",
    "s.gate_id=p->>'gate_id'",
    'coordinator_program_id',
    'terminal authority compatibility digest mismatch',
    "prior.callback_request_sha256<>p->>'request_sha256'",
    "terminal request has stale wave authority, epoch, or lock set",
    "changed terminal request replay",
    "changed terminal callback replay",
    "changed terminal receipt replay",
    "terminal drain is not ready; live, unresolved, incomplete, retry, or unknown work remains",
    "caller terminal truth does not match derived projection",
    "terminal revocation denies new same-wave or same-epoch work",
    "'ctrl008:'||p_terminal_program||':'||p_terminal_gate||':'||p_wave",
    "tr.program_id=program_value AND tr.gate_id=gate_value",
    "CTRL008_TEST_CRASH_BEFORE_REVOCATION",
    "CTRL008_TEST_CRASH_AFTER_REVOCATION",
    "CTRL008_TEST_CRASH_AFTER_DRAIN_DECISION",
    "CTRL008_TEST_CRASH_AFTER_TERMINAL_RECORD",
    "CTRL008_TEST_CRASH_AFTER_OUTBOX",
    "ALTER TABLE build_execution.%I ENABLE ROW LEVEL SECURITY",
    "CREATE TRIGGER immutable_ctrl008_row BEFORE UPDATE OR DELETE",
    "SET search_path=pg_catalog,build_control,build_action,build_execution",
    "FROM PUBLIC",
    "TO veroxa_action_issuer",
    "TO veroxa_action_attestor"
  ],'migration');
  required(live,[
    'GRANT EXECUTE ON FUNCTION build_execution.sha256_json(jsonb) TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_execution.exact_keys(jsonb,text[]) TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_execution.execution_journal_complete(text) TO veroxa_terminal_guardian',
    'GRANT SELECT (task_id,gate_id) ON build_control.task_identities TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_action.ctrl008_action_authority_revoked(text)',
    'build_execution.ctrl008_guard_policy_terminal_denied(text) TO veroxa_terminal_guardian',
    'GRANT EXECUTE ON FUNCTION build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)',
    'GRANT USAGE ON SCHEMA build_execution TO veroxa_action_issuer,veroxa_action_attestor',
    'SET search_path=pg_catalog SET row_security=off',
    'NOT EXISTS(SELECT FROM nodes WHERE depth>16)',
    'octet_length(p::text)<=16384',
    'customer|provider|restaurant|campaign|credential|secret|password',
    'terminal caller payload contains forbidden data'
  ],'owner-backed/privacy repair');
  required(live,["terminal_authorization_id ~ '^TERMINAL-AUTH-[0-9a-f]{64}$'",
    "idempotency_key ~ '^terminal-request:[0-9a-f]{64}$'"],'digest-only caller identifiers');
  const forbidden=[
    /CREATE\s+(?:TABLE|FUNCTION|VIEW)\s+[^\s(]*(?:scheduler|runner|dispatcher|publisher|notifier|parallel_controller)/i,
    /\bpg_cron\b|\bdblink\b|\bhttp_(?:get|post)\b/i,
    /\bUPDATE\s+(?:build_control|build_action|build_execution)\./i,
    /\bDELETE\s+FROM\s+(?:build_control|build_action|build_execution)\./i,
    /\bclose_execution_pass_atomic\s*\(/i,
    /\bcomplete_recovered_successor_handoff\s*\(/i,
    /\brecord_guard_incident\s*\(/i,
    /\bIF\s+(?:false|1\s*=\s*0)\s+THEN/i
  ];
  for(const re of forbidden)if(re.test(live))throw Error('forbidden CTRL008 scope or dead code: '+re);
  const createdFunctions=new Set([...live.matchAll(/CREATE FUNCTION build_execution\.([a-z0-9_]+)\s*\(/gi)].map(match=>match[1]));
  const terminalOwnedFunctions=new Set([...live.matchAll(/ALTER FUNCTION build_execution\.([a-z0-9_]+)\([^;]*\) OWNER TO veroxa_terminal_guardian;/gi)].map(match=>match[1]));
  const relationTargets=new Set([...live.matchAll(/(?:CREATE TABLE|CREATE VIEW|INSERT INTO) build_execution\.([a-z0-9_]+)/gi)].map(match=>match[1]));
  const predecessorCalls=new Set();
  for(const definition of live.matchAll(/CREATE FUNCTION build_execution\.([a-z0-9_]+)\s*\([\s\S]*?\$f\$;/gi)){
    if(!terminalOwnedFunctions.has(definition[1]))continue;
    for(const call of definition[0].matchAll(/build_execution\.([a-z0-9_]+)\s*\(/gi)){
      if(!createdFunctions.has(call[1])&&!relationTargets.has(call[1]))predecessorCalls.add(call[1]);
    }
  }
  const executionProjection=live.match(/CREATE VIEW build_execution\.ctrl008_execution_source[\s\S]*?;/i)?.[0]??'';
  for(const call of executionProjection.matchAll(/build_execution\.([a-z0-9_]+)\s*\(/gi)){
    if(!createdFunctions.has(call[1])&&!relationTargets.has(call[1]))predecessorCalls.add(call[1]);
  }
  const predecessorSignatures=new Map([
    ['exact_keys','jsonb,text[]'],
    ['sha256_json','jsonb'],
    ['execution_journal_complete','text']
  ]);
  if([...predecessorCalls].some(name=>!predecessorSignatures.has(name))
    ||[...predecessorSignatures].some(([name])=>!predecessorCalls.has(name)))
    throw Error(`terminal guardian predecessor helper call graph mismatch: ${[...predecessorCalls].sort().join(',')}`);
  for(const [name,signature] of predecessorSignatures){
    const exactGrant=`GRANT EXECUTE ON FUNCTION build_execution.${name}(${signature}) TO veroxa_terminal_guardian;`;
    if(compact.split(exactGrant).length!==2)throw Error(`terminal guardian predecessor helper exact grant mismatch: ${name}`);
  }
  // Functions referenced by a PostgreSQL view execute with the invoking
  // role's function privileges.  Bind the full, finite selector set here so
  // a newly admitted view caller cannot fail later at runtime one role at a
  // time.  These are the view owner, its direct terminal selector, and the
  // execution-owner predicate that selects the same projection.
  // Preserve the established predecessor-helper diagnostic for grants that
  // already violate the terminal-guardian boundary, then apply the stricter
  // adapter-specific exact-set check to every equivalent spelling.
  terminalGuardianGrantBoundary(live);
  exactWaveProgramGrantBoundary(live);
  exactWaveViewGrantBoundary(live);
  rejectRoleMembershipBridges(live);
  for(const marker of [
    'ALTER VIEW build_control.ctrl008_wave_source OWNER TO veroxa_coordinator_guardian;',
    'GRANT SELECT ON build_control.ctrl008_wave_source TO veroxa_terminal_guardian;',
    'GRANT SELECT ON build_control.ctrl008_wave_source TO veroxa_execution_guardian;',
    'GRANT EXECUTE ON FUNCTION build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint) TO veroxa_execution_guardian;',
    'build_execution.ctrl008_guard_policy_terminal_denied(text) TO veroxa_terminal_guardian;'
  ])if(compact.split(marker).length!==2)
    throw Error('CTRL008 wave projection and owner-backed predicate call graph mismatch');
  const callerSchemaGrant='GRANT USAGE ON SCHEMA build_execution TO veroxa_action_issuer,veroxa_action_attestor;';
  const callerSchemaGrants=[...compact.matchAll(/GRANT (?:ALL|USAGE|CREATE) ON SCHEMA build_execution TO ([^;]+);/gi)]
    .map(match=>match[0]).filter(grant=>/veroxa_action_(?:issuer|attestor)/i.test(grant));
  if(compact.split(callerSchemaGrant).length!==2
    ||callerSchemaGrants.length!==1||callerSchemaGrants[0]!==callerSchemaGrant)
    throw Error('CTRL008 API caller schema privilege is not the exact least-privilege grant');
  if(/GRANT SELECT \([^)]*\) ON (?:build_action\.revocations|build_execution\.guard_policies) TO veroxa_terminal_guardian/.test(compact)
    ||/GRANT SELECT ON (?:build_action\.revocations|build_execution\.guard_policies) TO veroxa_terminal_guardian/.test(compact))
    throw Error('terminal guardian raw RLS predecessor read forbidden');
  const authorityBody=compact.match(/CREATE FUNCTION build_execution\.admit_terminal_authority[\s\S]*?END \$f\$/)?.[0]??'';
  const requestBody=compact.match(/CREATE FUNCTION build_execution\.admit_terminal_request[\s\S]*?END \$f\$/)?.[0]??'';
  const fenceBody=compact.match(/CREATE FUNCTION build_execution\.ctrl008_deny_after_terminal[\s\S]*?END \$f\$/)?.[0]??'';
  const evidenceValidatorShape=[
    "CREATE FUNCTION build_execution.ctrl008_evidence_valid(p jsonb) RETURNS boolean LANGUAGE sql STABLE STRICT SECURITY DEFINER",
    "SET search_path=pg_catalog,build_control,build_execution SET row_security=off AS $f$",
    "SELECT jsonb_typeof(p)='object' AND (SELECT count(*) FROM jsonb_object_keys(p))=7",
    "AND NOT EXISTS(SELECT FROM generate_series(1,7) n",
    "WHERE NOT (p ? format('CTRL-%s',lpad(n::text,3,'0')))",
    "OR (p -> format('CTRL-%s',lpad(n::text,3,'0')))->>'verdict'<>'PASS'",
    "OR (p -> format('CTRL-%s',lpad(n::text,3,'0')))->>'evidence_sha256' !~ '^[0-9a-f]{64}$'",
    "OR (SELECT count(*) FROM jsonb_object_keys(p -> format('CTRL-%s',lpad(n::text,3,'0'))))<>2)",
    "AND p IS NOT DISTINCT FROM build_execution.ctrl008_accepted_pass_evidence() $f$;"
  ].join(' ');
  if(!compact.includes(evidenceValidatorShape))
    throw Error('complete balanced CTRL008 evidence validator shape required');
  if(/FROM build_action\.revocations/.test(authorityBody+requestBody)
    ||/FROM build_execution\.guard_policies/.test(fenceBody))
    throw Error('terminal guardian function bypasses owner-backed predecessor predicate');
  const requesterIdentity=requestBody.indexOf("p->>'terminal_request_id'<>expected");
  const replayLookup=requestBody.indexOf('SELECT * INTO old FROM build_execution.terminal_requests');
  const authorityLookup=requestBody.indexOf('SELECT * INTO authority FROM build_execution.terminal_authorities');
  if(requesterIdentity<0||replayLookup<=requesterIdentity||authorityLookup<=replayLookup)
    throw Error('authenticated idempotency conflict must precede compatibility lookup');
  if((live.match(/CREATE TRIGGER ctrl008_terminal_fence/g)??[]).length!==5)throw Error('exactly five post-revocation admission fences required');
  if((live.match(/ctrl008_caller_payload_safe\(/g)??[]).length<6)throw Error('every public terminal payload boundary must enforce recursive privacy safety');
  if(!/coordinator_at:=build_control\.revoke_coordinator_authority[\s\S]*action_at:=build_action\.revoke_grant[\s\S]*counts:=build_execution\.ctrl008_wave_counts/.test(live))throw Error('revocation must precede drain decision');
  if(!/terminal_state<>'SEALED'[\s\S]*live_lease_count\+unresolved_action_count/.test(compact))throw Error('clean seal must require zero pending work');
  if(!/terminal_mode='DRAIN_AND_SEAL'[\s\S]*<>0/.test(compact))throw Error('caller Boolean cannot establish drain readiness');
  if(!/ctrl008_accepted_pass_evidence\(\)[\s\S]*repo:1353041974\/comment:5503472695[\s\S]*repo:1353041974\/comment:5762158595/.test(live))throw Error('all seven immutable acceptance identities required');
  if(!/terminal_authorities a[\s\S]*action_authorization_id[\s\S]*ctrl008_terminal_authority_source/.test(live))throw Error('authenticated terminal authority compatibility boundary required');
  if(!/ctrl008_lock_transition[\s\S]*build_action\.lock_grant[\s\S]*'ctrl008:'\|\|p_terminal_program/.test(live))throw Error('global action-before-terminal lock order required');
  if(!/locked_action:=build_execution\.ctrl008_lock_transition[\s\S]*coordinator_at:=build_control\.revoke_coordinator_authority/.test(live))throw Error('terminal callback must hold canonical action locks before revocation');
  if(!/IF FOUND THEN[\s\S]*prior\.callback_request_sha256<>p->>'request_sha256'[\s\S]*changed terminal callback replay/.test(live))throw Error('full canonical callback digest must define replay identity');
  if(!/test_crash_at/.test(live)||!/(BEFORE_REVOCATION|AFTER_OUTBOX)/.test(live))throw Error('crash injection boundaries missing');
  if(/schedule|provider|customer/i.test(compact.match(/CREATE FUNCTION build_execution\.apply_terminal_control[\s\S]*?END \$f\$/)?.[0]??'') && /http_|pg_cron|dblink/i.test(live))throw Error('external terminal effect forbidden');
  return true;
}

export function validateSource(root){
  const rows=inventory(root),byPath=new Map(rows.map(r=>[r.path,r]));
  for(const p of ADMITTED_PATHS){const row=byPath.get(p);if(!row)throw Error('missing admitted CTRL008 path: '+p);if(row.mode!=='644')throw Error('CTRL008 path must be mode 0644: '+p);}
  const baselineRows=rows.filter(r=>!ADMITTED_PATHS.includes(r.path)),baseline=summarize(baselineRows);
  for(const key of Object.keys(BASELINE))if(baseline[key]!==BASELINE[key])throw Error(`baseline ${key} mismatch`);
  if(rows.length!==BASELINE.files+ADMITTED_PATHS.length)throw Error('unadmitted CTRL008 path');
  validateMigration(fs.readFileSync(path.join(root,'db/migrations/008_build_control_terminal_control.sql'),'utf8'));
  const task=JSON.parse(fs.readFileSync(path.join(root,'docs/tasks/CTRL-008.json'),'utf8'));
  if(task.task_id!=='CTRL-008'||task.status!=='SOURCE_CANDIDATE'||task.acceptance_criteria?.length!==16)throw Error('CTRL008 task shape mismatch');
  const contract=fs.readFileSync(path.join(root,'docs/contracts/CTRL-008-terminal-control.md'),'utf8');
  required(contract,['`REVOKE_NEW_WORK`','`DRAIN_AND_SEAL`','`EMERGENCY_HOLD`','does not disable a schedule','later wave'],'contract');
  const setup=fs.readFileSync(path.join(root,'db/tests/ctrl008_terminal_setup.sql'),'utf8');
  validateTerminalIdentityFixture(setup);
  required(setup,['build_action.issue_grant','build_execution.admit_terminal_authority','authentic predecessor authority',
    'ctrl008_expect_forbidden_authority','ctrl008_expect_forbidden_request','nested-json-key','nested-json-value',
    'nested-over-depth','over-16kib','AUTH-CTRL008-REVOKED',
    'build_action.ctrl008_action_authority_revoked','changed request replay left durable terminal/current-state/outbox mutation',
    'forbidden terminal request left durable state','action_grant_input',
    'terminal_authority_input','SECURITY INVOKER','SET SESSION AUTHORIZATION %I',
    '\\gexec','\\ir ctrl004_helpers.sql'],'terminal setup');
  if(/INSERT INTO build_action\.(?:grants|budgets)/.test(setup)||/INSERT INTO build_execution\.terminal_authorities/.test(setup))
    throw Error('positive CTRL008 authority fixture bypasses accepted API');
  if(/issue_grant\s*\(\s*pg_temp\./.test(setup)
    ||/admit_terminal_authority\s*\(\s*pg_temp\./.test(setup)
    ||/apply_terminal_control\([^;]*pg_temp\.ctrl008_callback/.test(setup))
    throw Error('restricted CTRL008 API must not construct protected fixture input as its invoker');
  const contender=fs.readFileSync(path.join(root,'db/tests/ctrl008_terminal_contender.sql'),'utf8');
  required(contender,['build_action.decide','ctrl008-cross-action-ok','ctrl008-cross-settle-ok',
    'ctrl008-cross-terminal-ok',"IN ('action','settle','terminal') contender_kind_valid",
    'contender_is_action','contender_is_settle','contender_is_terminal',
    "RAISE EXCEPTION 'unknown CTRL008 contender kind';",'ctrl008_contender_action_request',
    'ctrl008_contender_decision_exists','ctrl008_contender_terminal_input',
    'ctrl008_apply_terminal_contender','LANGUAGE plpgsql SECURITY INVOKER',
    'build_execution.apply_terminal_control(p_request_id,p_callback)',
    ":'contender_terminal_request_id',:'contender_terminal_callback'::jsonb",
    '\\ir ctrl004_helpers.sql'],'cross-API contender');
  if(/\\(?:if|elif)\s+:'contender_kind'\s*=/.test(contender))
    throw Error('psql contender branch compares SQL text instead of a bound Boolean');
  assertNoPsqlVariablesInDollarQuotedBodies(contender);
  const verify=fs.readFileSync(path.join(root,'db/tests/ctrl008_terminal_verify.sql'),'utf8');
  validateTerminalPsqlFailFast(verify);
  validateTerminalWaveReadback(verify);
  validateTerminalGuardPolicyFixture(verify);
  required(verify,['ctrl008-stale-writers-ok all-five','build_control.coordinator_leases','build_action.decisions',
    'build_execution.execution_attempts','build_execution.recovery_cases','build_execution.guard_incidents',
    'SET ROLE veroxa_terminal_guardian','build_execution.ctrl008_guard_policy_terminal_denied',
    "NOT has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT')",
    'stale guard-policy fixture must insert exactly one self-contained row',
    'stale guard-policy fixture rollback must leave no durable mutation',
    "message<>'terminal revocation denies new same-wave or same-epoch work'",
    'before_state IS DISTINCT FROM pg_temp.ctrl008_fenced_counts()',
    'ctrl008_expect_forbidden_callback','ctrl008_expect_forbidden_receipt',
    'forbidden callback left durable mutation','forbidden receipt left durable mutation',
    '\\ir ctrl004_helpers.sql','ctrl008_verify_expect_api','ctrl008_verify_case',
    'SECURITY INVOKER','SET SESSION AUTHORIZATION %I','\\gexec',
    'terminal guardian must observe exactly one exact CTRL008 wave mapping',
    'execution guardian must observe exactly one exact CTRL008 wave mapping'],'stale-writer/privacy proof');
  const catalog=fs.readFileSync(path.join(root,'db/tests/ctrl008_catalog_readback.sql'),'utf8');
  // The ACL assertion lives inside a procedural readback. Binding the complete
  // readback prevents an unchanged inner IF from being wrapped by false control
  // flow, bypassed by RETURN, or otherwise short-circuited outside its text.
  if(sha(catalog)!==exactCatalogReadbackSha256)
    throw Error('CTRL008 catalog readback exact control-flow identity mismatch');
  if(catalog.split(exactAdapterAclReadback).length!==2)
    throw Error('CTRL008 exact adapter ACL catalog assertion must be structurally unchanged and occur once');
  if(catalog.split(exactAdapterMembershipReadback).length!==2)
    throw Error('CTRL008 exact adapter role-membership catalog assertion must be structurally unchanged and occur once');
  if(/\bFROM\s+build_control\.ctrl008_wave_source\b/i.test(catalog))
    throw Error('CTRL008 shared catalog readback must not depend on post-setup wave fixture rows');
  required(catalog,['SET ROLE veroxa_terminal_guardian',
    "build_execution.sha256_json('{\"repair\":\"CTRL008\"}'::jsonb)",
    "build_execution.exact_keys('{\"alpha\":1,\"beta\":2}'::jsonb,ARRAY['alpha','beta'])",
    "build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL008-NOT-PRESENT')",
    'terminal guardian exact predecessor helpers execute without raw predecessor access',
    "has_function_privilege('veroxa_terminal_guardian','build_execution.sha256_json(jsonb)','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.exact_keys(jsonb,text[])','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.execution_journal_complete(text)','EXECUTE')",
    "has_function_privilege('veroxa_coordinator_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')",
    "has_function_privilege('veroxa_execution_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')",
    "IS DISTINCT FROM 'veroxa_terminal_guardian'::regrole",
    "p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>3",
    "acl.grantee='veroxa_terminal_guardian'::regrole AND NOT acl.is_grantable",
    "acl.grantee='veroxa_coordinator_guardian'::regrole AND NOT acl.is_grantable",
    "acl.grantee='veroxa_execution_guardian'::regrole AND NOT acl.is_grantable",
    "USING DETAIL=format('owner=%s;acl_rows=%s'",
    'CTRL008 terminal program adapter ACL is not the exact three-role effective set',
    'pg_catalog.pg_auth_members membership',
    'CTRL008 adapter-authorized guardian has a role-membership SET ROLE bridge',
    "has_table_privilege('veroxa_terminal_guardian','build_control.ctrl008_wave_source','SELECT')",
    "has_table_privilege('veroxa_execution_guardian','build_control.ctrl008_wave_source','SELECT')",
    "n.nspname='build_control' AND c.relname='ctrl008_wave_source'",
    "acl.grantee=0 AND acl.privilege_type='SELECT'",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.entry_sha(text,integer,text,text,text,text,text,timestamp with time zone)','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.stage_payload_valid(build_execution.execution_attempts,build_execution.journal_stage,jsonb)','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.execution_journal_binding_sha256(text)','EXECUTE')",
    'execution journal helper ownership or security boundary mismatch',
    "has_column_privilege('veroxa_terminal_guardian','build_control.task_identities','task_id','SELECT')",
    "has_any_column_privilege('veroxa_terminal_guardian','build_action.revocations','SELECT')",
    "has_any_column_privilege('veroxa_terminal_guardian','build_execution.guard_policies','SELECT')",
    "has_function_privilege('veroxa_terminal_guardian','build_action.ctrl008_action_authority_revoked(text)','EXECUTE')",
    "has_function_privilege('veroxa_terminal_guardian','build_execution.ctrl008_guard_policy_terminal_denied(text)','EXECUTE')",
    "has_schema_privilege('veroxa_action_issuer','build_execution','USAGE')",
    "has_schema_privilege('veroxa_action_attestor','build_execution','USAGE')",
    "has_any_column_privilege('veroxa_action_issuer','build_control.coordinator_leases','SELECT')",
    "has_any_column_privilege('veroxa_action_attestor','build_execution.terminal_shutdown_outbox','SELECT')",
    'CTRL008 API callers require schema usage without raw predecessor access',
    'owner-backed predecessor Boolean projection boundary mismatch',
    'terminal guardian predecessor privilege is broader than admitted'],'terminal guardian privilege readback');
  const fingerprint=fs.readFileSync(path.join(root,'db/tests/ctrl008_fingerprint.sql'),'utf8');
  required(fingerprint,['pg_attribute','pg_get_constraintdef','pg_get_functiondef','pg_get_viewdef',
    'pg_get_triggerdef',"'acl'",'checksum_sha256'],'normalized catalog fingerprint');
  const runner=fs.readFileSync(path.join(root,'scripts/test-ctrl008-postgres.mjs'),'utf8');
  required(runner,['pg_dump','pg_restore','restoreFingerprint','terminal-vs-action','stale-writers',
    'CTRL008 backup/restore fingerprint mismatch','assertSessionHelperImports',
    'CTRL008 separate psql session must import helpers exactly once','assertUnknownContenderFailure',
    'await unknownContender(url);'],'runtime runner');
  validateRunner(runner);
  return {candidate:summarize(rows),baseline,rows};
}
