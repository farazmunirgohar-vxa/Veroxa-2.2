// Finite source checks, NOT a PostgreSQL parser, executor, or native verdict.
// No I/O, environment, authority, subprocess, eval, or network interfaces.
import structuralContract from '../../docs/evidence/ctrl004-fixture-recovery-20260912/revision2/STRUCTURAL_CONTRACT.json' with {type:'json'};
export function tokens(source) {
 if(typeof source!=='string')throw Error('fixture source must be text');
 const out=[];let i=0;
 while(i<source.length){
  if(/\s/.test(source[i])){if(source.charCodeAt(i)>127)throw Error('non-ASCII executable whitespace outside finite contract');i++;continue;}
  // PostgreSQL backend/psql SQL scanners: a line comment ends at CR or LF.
  // Keep raw offsets and every body byte; never normalize the input string.
  if(source.startsWith('--',i)){i+=2;while(i<source.length&&source[i]!=='\r'&&source[i]!=='\n')i++;continue;}
  if(source.startsWith('/*',i)){let depth=1;i+=2;while(i<source.length&&depth){if(source.startsWith('/*',i)){depth++;i+=2;}else if(source.startsWith('*/',i)){depth--;i+=2;}else i++;}if(depth)throw Error('unterminated comment');continue;}
  const start=i,ch=source[i],dollar=source.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/)?.[0];
  // Required psql interpolation is a contiguous lexical atom. Validate its raw
  // spelling before term normalization can erase significant gaps. Casts and
  // PL assignment operators are not interpolation; quoted/dollar contents are
  // consumed as a whole below and are not rewritten or evaluated.
  if(ch===':'&&!source.startsWith('::',i)&&!source.startsWith(':=',i)){
   if(!/^:(?:[A-Za-z_0-9]+|'[A-Za-z_0-9]+'|"[A-Za-z_0-9]+"|\{\?[A-Za-z_0-9]+\})/.test(source.slice(i)))throw Error('unsupported or noncontiguous psql interpolation atom');
  }
  if(dollar){const end=source.indexOf(dollar,i+dollar.length);if(end<0)throw Error('unterminated dollar quote');i=end+dollar.length;out.push({kind:'dollar',v:source.slice(start+dollar.length,end),raw:source.slice(start,i),start,end:i});continue;}
  if(ch==="'"||ch==='"'){i++;let closed=false;while(i<source.length){if(source[i]===ch){if(source[i+1]===ch){i+=2;continue;}i++;closed=true;break;}if(source[i]==='\\'&&source[start-1]?.toLowerCase()==='e'){i+=2;continue;}i++;}if(!closed)throw Error('unterminated quote');const raw=source.slice(start,i);out.push({kind:ch==="'"?'string':'identifier',v:raw,raw,start,end:i});continue;}
  const word=source.slice(i).match(/^[A-Za-z_][A-Za-z_0-9$]*/)?.[0];
  const op=source.slice(i).match(/^(?:::|:=|<>|!=|<=|>=|\|\||->>|->|#>>|#>|[0-9]+)/)?.[0];
  const raw=word??op??ch;i+=raw.length;out.push({kind:word?'word':'punct',v:word?raw.toLowerCase():raw,raw,start,end:i});
 }
 return out;
}
const values=t=>t.map(x=>x.v);
const canon=s=>tokens(s).map(t=>t.kind==='dollar'?canon(t.v):t.v).join(' ');
const has=(s,part)=>canon(s).includes(canon(part));
export function syntaxFindings(source){
 const findings=[],outer=tokens(source),bodies=outer.filter((t,i)=>t.kind==='dollar'&&['do','as'].includes(outer[i-1]?.v));
 // Callers may also supply a bare PL/pgSQL body for focused grammar tests.
 for(const body of bodies.length?bodies:[{v:source}]){
  const ts=tokens(body.v),v=values(ts);
  for(let i=0;i<v.length;i++)if(v[i]==='if'&&v[i-1]!=='end'&&v[i-1]!=='\\'){
   let depth=0;
   for(let j=i+1;j<v.length;j++){
    if(v[j]==='('||v[j]==='[')depth++;
    if(v[j]===')'||v[j]===']')depth--;
    if(depth<0){findings.push('UNBALANCED_IF');break;}
    if(v[j]==='case'&&depth===0)findings.push('BARE_CASE_IF');
    if((v[j]==='then'&&depth===0)||v[j]===';')break;
   }
  }
  const begin=v.indexOf('begin'),decl=v.indexOf('declare'),records=new Set();
  if(decl>=0&&begin>decl)for(let i=decl;i<begin;i++)if(v[i+1]==='record')records.add(v[i]);
  for(let i=0;i<v.length;i++)if(v[i]==='select'){
   const end=v.indexOf(';',i),query=ts.slice(i,end<0?v.length:end),q=values(query);
   for(let j=0;j<q.length;j++)if(q[j]==='from'||q[j]==='join'){
    let k=j+1;if(query[k]?.kind!=='word')continue;k++;
    if(q[k]==='.')k+=2;if(q[k]==='as')k++;
    const alias=q[k];if(!records.has(alias))continue;
    if(q.some((name,pos)=>name===alias&&pos!==k&&q[pos-1]!=='.'))findings.push('RECORD_ALIAS_COLLISION');
   }
  }
  if(has(body.v,'#variable_conflict use_variable')||has(body.v,'#variable_conflict use_column'))findings.push('CONFLICT_POLICY_WEAKENED');
 }
 return [...new Set(findings)];
}
function legacyDiagnosticFindings(source){
 const findings=syntaxFindings(source),need=(condition,id)=>{if(!condition)findings.push(id);};
 const outer=tokens(source),guard=outer.find(t=>t.kind==='dollar'&&has(t.v,"a text:=current_setting('ctrl004.denial_action')"));
 need(Boolean(guard),'CLOSED_GUARD_ABSENT');
 if(guard){
  const compact=canon(guard.v),map=canon("CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END");
  const noParens=compact.replaceAll('( ','').replaceAll(' )','');
  const inline=noParens.includes(canon("IF current_database <>")+' '+map+' '+canon("THEN RAISE EXCEPTION 'denial fixture target containment'; END IF;"));
  const assigned=has(guard.v,"target text")&&has(guard.v,"target:="+"CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END;")&&has(guard.v,"IF current_database()<>target THEN RAISE EXCEPTION 'denial fixture target containment'; END IF;");
  need(inline||assigned,'CLOSED_TARGET_MAP');
  for(const [fragment,id]of [["IF a NOT IN('init','setup','state','release','restore','absent','primary-state') THEN RAISE EXCEPTION 'unknown closed denial action'; END IF;",'ACTION_GUARD'],["IF (a IN('setup','restore') AND c='NONE') OR (a NOT IN('setup','restore') AND c<>'NONE') THEN RAISE EXCEPTION 'case/action mismatch'; END IF;",'CASE_ACTION_GUARD'],["IF session_user<>'postgres' OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'denial fixture execution context'; END IF;",'CONTEXT_GUARD']])need(has(guard.v,fragment),id);
  const before=source.slice(0,guard.start);
  need(!/\b(?:ALTER|DELETE|UPDATE|INSERT|CREATE|TRUNCATE|DROP)\b/i.test(tokens(before).filter(t=>t.kind==='word').map(t=>t.v).join(' ')),'UNGUARDED_SQL');
  need(!tokens(guard.v).some(t=>['return','exception'].includes(t.v)&&t.kind==='word'&&t.v==='return'),'EARLY_GUARD_RETURN');
 }
 const payload=outer.find(t=>t.kind==='dollar'&&has(t.v,"payload jsonb:='{}'"));
 need(Boolean(payload),'COMPLETE_PAYLOAD');
 if(payload){
  for(const name of ['pg_namespace','pg_class','pg_attribute','pg_attrdef','pg_proc','pg_constraint','pg_index','pg_policy','pg_trigger','pg_default_acl','pg_roles','pg_auth_members','pg_sequence','pg_depend','pg_shdepend','pg_type','pg_enum','pg_range','pg_rewrite','pg_inherits','pg_partitioned_table','pg_db_role_setting'])need(tokens(payload.v).some(t=>t.kind==='word'&&t.v===name),'CATALOG_'+name);
  for(const part of ["d.defaclnamespace=0","'sequence_config'","'global_default_acls'","'postgres_global_table_acl'","RETURN payload;","role_row","c.relkind IN('r','p','S')"])need(has(payload.v,part),'PAYLOAD_'+part);
  need(!tokens(payload.v).some(t=>t.v==='pg_authid'),'PASSWORD_CATALOG_FORBIDDEN');
 }
 for(const part of ["RETURN encode(sha256(convert_to(pg_temp.ctrl004_denial_payload()::text,'UTF8')),'hex');","BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;","SELECT 'ctrl004-denial-state:'||pg_temp.ctrl004_denial_state();"])need(has(source,part),'DIGEST_'+part);
 if(guard)need(has(guard.v,"IF c NOT IN('NONE','missing-checksum-001','missing-checksum-002','missing-checksum-003','missing-checksum-004','wrong-checksum-001','wrong-checksum-002','wrong-checksum-003','wrong-checksum-004','missing-predecessor-001','missing-predecessor-002','missing-predecessor-003','positive-noop') THEN RAISE EXCEPTION 'unknown closed denial case'; END IF;"),'CASE_WHITELIST');
 const init=source.split('\\if :do_init\n')[1]?.split('\\endif')[0]??'';
 for(const part of ["ALTER SEQUENCE build_control.coordinator_fence_tokens CACHE 2;","ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO PUBLIC;","v_expected:=jsonb_set(v_baseline,ARRAY['sequence_config',v_index::text,'seqcache'],'2'::jsonb);","v_expected:=jsonb_set(v_expected,ARRAY['data:build_control.coordinator_fence_tokens','0','log_cnt'],'0'::jsonb);","IF v_mutated IS DISTINCT FROM v_expected","IF v_restored IS DISTINCT FROM v_baseline","v_public_acl jsonb:=jsonb_build_object('grantor','postgres'::regrole::oid,'grantee',0::oid,'privilege_type','SELECT','is_grantable',false)","jsonb_array_length(v_mutated->'postgres_global_table_acl')<>jsonb_array_length(v_baseline->'postgres_global_table_acl')+1","(SELECT count(*) FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') a(value) WHERE a.value=v_public_acl)<>1","(SELECT count(*) FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') m(value) WHERE m.value=b.value)<>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') x(value) WHERE x.value=b.value)","m.value IS DISTINCT FROM v_public_acl AND NOT EXISTS","jsonb_array_length(v_mutated->'global_default_acls')<>jsonb_array_length(v_baseline->'global_default_acls')+1","(v_mutated-ARRAY['global_default_acls','postgres_global_table_acl']) IS DISTINCT FROM (v_baseline-ARRAY['global_default_acls','postgres_global_table_acl'])","'defaclnamespace'","'is_called'","'last_value'","'ctrl004-sensitivity-sequence-ok'","'ctrl004-sensitivity-default-acl-ok'"])need(has(init,part),'SENSITIVITY_'+part);
 need((init.match(/^ROLLBACK;$/gm)??[]).length===2,'REAL_ROLLBACKS');
 for(const part of ["IF v_mutated IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'sequence sensitivity unexpected logical delta'; END IF;","IF v_restored IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'sequence rollback full logical mismatch'; END IF;","IF v_restored IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'default ACL rollback full logical mismatch'; END IF;","THEN RAISE EXCEPTION 'global ACL exact PUBLIC SELECT delta required'; END IF;","THEN RAISE EXCEPTION 'default ACL altered protected existing state'; END IF;","IF v_added->'defaclnamespace' IS DISTINCT FROM to_jsonb(0::oid) THEN RAISE EXCEPTION 'global namespace zero required'; END IF;"])need(has(init,part),'ASSERT_'+part);
 if(payload)for(const part of ["jsonb_build_object('sequence_config',coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.seqrelid),'[]')) INTO payload FROM pg_sequence s WHERE s.seqrelid=ANY(v_rel);","jsonb_build_object('global_default_acls',coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.oid),'[]')) INTO payload FROM pg_default_acl d WHERE d.defaclnamespace=0;","EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',v_relation.nspname,v_relation.relname) INTO rows;"])need(has(payload.v,part),'QUERY_'+part);
 const selectors=source.split('\n').filter(l=>l.startsWith('SELECT :'));
 need(selectors.length===2&&has(selectors[1],"SELECT :'denial_action' IN('init','state','primary-state') AS do_snapshot \\gset"),'SNAPSHOT_ACTIONS');
 need(selectors.length===2&&canon(selectors[0])===canon("SELECT :'denial_action'='init' AS do_init, :'denial_action'='setup' AS do_setup, :'denial_action' IN('state','primary-state') AS do_state, :'denial_action'='release' AS do_release, :'denial_action'='restore' AS do_restore, :'denial_action'='absent' AS do_absent \\gset"),'CLOSED_ACTION_SELECTORS');
 if(payload){
  const unsupported=[['pg_operator','o.oprnamespace=ANY(v_ns)'],['pg_opclass','o.opcnamespace=ANY(v_ns)'],['pg_opfamily','o.opfnamespace=ANY(v_ns)'],['pg_collation','o.collnamespace=ANY(v_ns)'],['pg_conversion','o.connamespace=ANY(v_ns)'],['pg_ts_config','o.cfgnamespace=ANY(v_ns)'],['pg_ts_dict','o.dictnamespace=ANY(v_ns)'],['pg_ts_parser','o.prsnamespace=ANY(v_ns)'],['pg_ts_template','o.tmplnamespace=ANY(v_ns)'],['pg_statistic_ext','o.stxnamespace=ANY(v_ns) OR o.stxrelid=ANY(v_rel)'],['pg_cast','o.castsource=ANY(v_types) OR o.casttarget=ANY(v_types)'],['pg_transform','o.trftype=ANY(v_types)'],['pg_extension','o.extnamespace=ANY(v_ns)']];
  for(const [catalog,condition]of unsupported)need(has(payload.v,`OR EXISTS(SELECT FROM ${catalog} o WHERE ${condition})`),'CLOSED_ABSENCE_'+catalog);
  need(has(payload.v,"THEN RAISE EXCEPTION 'unsupported protected logical catalog class'; END IF;"),'CLOSED_ABSENCE_REJECTION');
 }
 const state=source.split('\\if :do_state\n')[1]?.split('\\endif')[0]??'';
 need(canon(state)===canon("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT 'ctrl004-denial-state:'||pg_temp.ctrl004_denial_state(); ROLLBACK;"),'READ_ONLY_STATE_BRANCH');
 need(init.lastIndexOf('ctrl004-denial-init-ok')>init.lastIndexOf('ctrl004-sensitivity-default-acl-ok'),'INIT_SUCCESS_AFTER_SENSITIVITY');
 need(!/\b(?:nextval|setval|restart)\b/i.test(tokens(source).filter(t=>t.kind==='word').map(t=>t.v).join(' ')),'SEQUENCE_POSITION_MUTATION');
 need(!/\\(?:i|ir|!|copy)\b|COPY[^;]*PROGRAM/i.test(source),'EXTERNAL_SQL');
 return [...new Set(findings)];
}
// Strategy 2: bounded executable structure, not token-subsequence eligibility.
// Every statement is owned by one SQL/psql/PL parent and has an exact position.
// Required expressions are complete token sequences, never substring witnesses.
// The readable reference tree is derived from the unchanged reviewed specimen;
// safe forms below are explicit, deliberately not arbitrary SQL equivalence.
const term=t=>[t.kind==='word'?'word':t.kind,t.v];
const terms=ts=>ts.map(term);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function stripGroup(ts){
 while(ts[0]?.v==='('&&ts.at(-1)?.v===')'){
  let depth=0,whole=true;
  for(let i=0;i<ts.length-1;i++){if(ts[i].v==='(')depth++;if(ts[i].v===')')depth--;if(depth===0){whole=false;break;}}
  if(!whole)break;ts=ts.slice(1,-1);
 }
 return ts;
}
function plModel(source){
 const ts=tokens(source);let i=0;
 const v=()=>ts[i]?.v,expect=s=>{if(v()!==s)throw Error('PL expected '+s+' at token '+i);i++;};
 const begin=ts.findIndex(t=>t.kind==='word'&&t.v==='begin');
 if(begin<0)throw Error('PL body lacks BEGIN');
 let declarations=ts.slice(0,begin);i=begin+1;
 function until(delimiter){
  const start=i;let parens=0,brackets=0,cases=0;
  while(i<ts.length){const x=v();
   if(x===delimiter&&parens===0&&brackets===0&&cases===0)return ts.slice(start,i++);
   if(x==='(')parens++;else if(x===')')parens--;else if(x==='[')brackets++;else if(x===']')brackets--;
   else if(ts[i].kind==='word'&&x==='case')cases++;else if(ts[i].kind==='word'&&x==='end'&&cases)cases--;
   if(parens<0||brackets<0||x==='\\')throw Error('unsupported PL delimiter');i++;
  }
  throw Error('unterminated PL statement '+delimiter);
 }
 function block(){
  const nodes=[];
  while(i<ts.length&&!['end','else','elsif'].includes(v())){
   if(v()==='if'){
    i++;const condition=terms(stripGroup(until('then'))),yes=block();let no=[];
    if(v()==='else'){i++;no=block();}
    expect('end');expect('if');expect(';');nodes.push({kind:'if',condition,then:yes,else:no});
   }else if(v()==='for'){
    i++;const iteration=terms(until('loop')),body=block();expect('end');expect('loop');expect(';');nodes.push({kind:'for',iteration,body});
   }else{
    if(['begin','loop','while','case','exception','elsif'].includes(v()))throw Error('PL control form outside finite contract: '+v());
    const statement=until(';');if(!statement.length)throw Error('empty PL statement');
    nodes.push({kind:statement[0].v==='return'?'return':'statement',terms:terms(statement)});
   }
  }
  return nodes;
 }
 const body=block();expect('end');if(v()===';')i++;if(i!==ts.length)throw Error('trailing PL body terms');
 // Fold only the complete closed target map, either grouped in the guard or
 // assigned immediately before it to a fresh text local used exactly 3 times.
 const mapping=tokens("CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END");
 const prefix=terms(tokens('current_database()<>'));
 const isMap=x=>same(terms(stripGroup(x)),terms(mapping));
 const fromTerms=x=>x.map(([kind,v])=>({kind,v}));
 for(let n=0;n<body.length;n++){
  const node=body[n];if(node.kind!=='if')continue;
  const condition=stripGroup(fromTerms(node.condition));
  if(!same(terms(condition.slice(0,prefix.length)),prefix))continue;
  const right=stripGroup(condition.slice(prefix.length));
  if(isMap(right)){node.condition=[['contract','closed-target-map']];continue;}
  const name=right.length===1&&right[0].kind==='word'?right[0].v:null,prior=body[n-1];
  if(!name||prior?.kind!=='statement')continue;
  const assignment=fromTerms(prior.terms);
  if(assignment[0]?.v!==name||assignment[1]?.v!==':='||!isMap(assignment.slice(2)))continue;
  const decl=declarations.findIndex((t,k)=>t.kind==='word'&&t.v===name&&declarations[k+1]?.v==='text'&&declarations[k+2]?.v===';');
  if(decl<0||ts.filter(t=>t.kind==='word'&&t.v===name).length!==3)continue;
  declarations=[...declarations.slice(0,decl),...declarations.slice(decl+3)];body.splice(n-1,1);n--;
  node.condition=[['contract','closed-target-map']];
 }
 return {kind:'pl-body',declarations:terms(declarations),body};
}
export function structuralModel(source){
 const ts=tokens(source);let i=0;
 const v=()=>ts[i]?.v;
 function meta(){
  if(v()!=='\\')throw Error('expected psql command');
  const start=ts[i].start,end=source.indexOf('\n',start),limit=end<0?source.length:end,parts=[];
  while(i<ts.length&&ts[i].start<limit)parts.push(ts[i++]);
  // REL_17_11 xslashcmd reads the command name from the byte immediately
  // after the backslash through the first scanner whitespace, backslash, or
  // EOF boundary. SQL tokenization must not skip a leading delimiter or split
  // punctuation away from a longer raw command name.
  const commandStart=start+1;
  const command=source.slice(commandStart).match(/^[^ \t\n\r\f\v\\]*/u)?.[0]??'';
  const commandEnd=commandStart+command.length;
  if(!['set','if','else','endif','gset'].includes(command))throw Error(command?'unsupported raw psql command '+command:'empty psql command');
  if(parts[1]?.start!==commandStart||parts[1]?.end!==commandEnd||parts[1]?.raw!==command)throw Error('raw psql command span mismatch');
  // SQL comments are not psql argument syntax. Account for every raw byte in
  // a meta-command line, so SQL lexing cannot silently discard its arguments.
  let cursor=start;
  for(const part of parts){if(!/^[ \t\r\f\v]*$/.test(source.slice(cursor,part.start)))throw Error('unsupported raw psql argument gap');cursor=part.end;}
  if(!/^[ \t\r\f\v]*$/.test(source.slice(cursor,limit)))throw Error('unsupported raw psql trailing arguments');
  let args=parts.slice(2).map(t=>[t.kind,t.raw]);
  if(args.length&&!/^[ \t\r\f\v]+$/.test(source.slice(commandEnd,parts[2].start)))throw Error('psql command argument separator required');
  if(command==='set'&&args[0]?.[1]==='ON_ERROR_STOP'&&['on','true','1'].includes(args[1]?.[1]?.toLowerCase())&&args.length===2)args=[args[0],['word','on']];
  return {kind:'meta',command,arguments:args};
 }
 function sql(){
  const parts=[];let terminator;
  while(i<ts.length){
   if(v()===';'){i++;terminator=';';break;}
   if(v()==='\\'){const m=meta();if(m.command!=='gset'||m.arguments.length)throw Error('unsupported SQL psql terminator');terminator='gset';break;}
   parts.push(ts[i++]);
  }
  if(!parts.length||!terminator)throw Error('incomplete top-level SQL');
  const pl=parts[0]?.v==='do'||parts.some((t,k)=>t.v==='language'&&parts[k+1]?.v==='plpgsql');
  const bodies=parts.filter(t=>t.kind==='dollar');
  if(bodies.length>1)throw Error('multiple SQL body literals outside finite contract');
  const content=parts.map(t=>t.kind==='dollar'?(pl?plModel(t.v):{kind:'sql-body',terms:terms(tokens(t.v))}):term(t));
  return {kind:'sql',terminator,content};
 }
 function list(nested=false){
  const nodes=[];
  while(i<ts.length){
   if(v()!=='\\'){nodes.push(sql());continue;}
   const command=ts[i+1]?.v;
   if(['else','endif','elif'].includes(command)){if(!nested)throw Error('orphan psql branch');break;}
   const m=meta();
   if(m.command==='if'){
    const yes=list(true);let no=[];
    if(ts[i+1]?.v==='else'){const e=meta();if(e.arguments.length)throw Error('psql else arguments');no=list(true);}
    const end=meta();if(end.command!=='endif'||end.arguments.length)throw Error('unclosed psql conditional');
    nodes.push({kind:'psql-if',condition:m.arguments,then:yes,else:no});
   }else nodes.push(m);
  }
  return nodes;
 }
 return {schema:'CTRL004-FINITE-EXECUTABLE-STRUCTURE/v2',body:list()};
}
function differences(actual,expected,location='root',out=[]){
 if(out.length>=12)return out;
 if(actual===expected)return out;
 if(typeof actual!==typeof expected||actual===null||expected===null||typeof actual!=='object'){out.push('STRUCTURE '+location);return out;}
 if(Array.isArray(actual)!==Array.isArray(expected)){out.push('STRUCTURE '+location);return out;}
 if(Array.isArray(actual)&&actual.length!==expected.length)out.push('STRUCTURE '+location+'.length');
 const keys=new Set([...Object.keys(actual),...Object.keys(expected)]);
 for(const key of keys)differences(actual[key],expected[key],location+'.'+key,out);
 return out;
}
const legacyRelationSnapshot="  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',v_relation.nspname,v_relation.relname) INTO rows;";
const sequenceSafeRelationSnapshot="  IF v_relation.relkind='S' THEN\n   EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(''last_value'',last_value,''log_cnt'',log_cnt,''is_called'',is_called) ORDER BY last_value,log_cnt,is_called),''[]''::jsonb) FROM %I.%I',v_relation.nspname,v_relation.relname) INTO rows;\n  ELSE\n   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',v_relation.nspname,v_relation.relname) INTO rows;\n  END IF;";
const legacyDefaultAclDelta=`DECLARE v_baseline jsonb; v_mutated jsonb; v_expected_acl jsonb; v_added jsonb; v_existing jsonb;
BEGIN
 SELECT payload INTO STRICT v_baseline FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='default-acl';
 IF pg_temp.ctrl004_denial_payload() IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'default ACL baseline changed'; END IF;
 -- Stronger baseline: no postgres global table-class override exists at all.
 IF EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') d(value) WHERE (d.value->>'defaclrole')::oid='postgres'::regrole AND d.value->>'defaclobjtype'='r') OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') a(value) WHERE (a.value->>'grantee')::oid=0) THEN RAISE EXCEPTION 'postgres global table PUBLIC grant absence required'; END IF;
 SELECT jsonb_agg(a.value ORDER BY (a.value->>'grantor')::oid,(a.value->>'grantee')::oid,a.value->>'privilege_type',(a.value->>'is_grantable')::boolean) INTO v_expected_acl FROM (SELECT value FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') UNION ALL SELECT jsonb_build_object('grantor','postgres'::regrole::oid,'grantee',0,'privilege_type','SELECT','is_grantable',false)) a;
 ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO PUBLIC;
 v_mutated:=pg_temp.ctrl004_denial_payload();
 IF v_mutated->'postgres_global_table_acl' IS DISTINCT FROM v_expected_acl THEN RAISE EXCEPTION 'global ACL exact PUBLIC SELECT delta required'; END IF;
 SELECT d.value INTO STRICT v_added FROM jsonb_array_elements(v_mutated->'global_default_acls') d(value) WHERE (d.value->>'defaclrole')::oid='postgres'::regrole AND d.value->>'defaclobjtype'='r';
 IF v_added->'defaclnamespace' IS DISTINCT FROM '0'::jsonb THEN RAISE EXCEPTION 'global namespace zero required'; END IF;
 SELECT coalesce(jsonb_agg(d.value ORDER BY (d.value->>'oid')::oid),'[]'::jsonb) INTO v_existing FROM jsonb_array_elements(v_mutated->'global_default_acls') d(value) WHERE d.value IS DISTINCT FROM v_added;
 IF v_existing IS DISTINCT FROM v_baseline->'global_default_acls' OR (v_mutated-ARRAY['global_default_acls','postgres_global_table_acl']) IS DISTINCT FROM (v_baseline-ARRAY['global_default_acls','postgres_global_table_acl']) THEN RAISE EXCEPTION 'default ACL altered protected existing state'; END IF;`;
const rowSetDefaultAclDelta=`DECLARE v_baseline jsonb; v_mutated jsonb; v_added jsonb; v_public_acl jsonb:=jsonb_build_object('grantor','postgres'::regrole::oid,'grantee',0::oid,'privilege_type','SELECT','is_grantable',false);
BEGIN
 SELECT payload INTO STRICT v_baseline FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='default-acl';
 IF pg_temp.ctrl004_denial_payload() IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'default ACL baseline changed'; END IF;
 -- Stronger baseline: no postgres global table-class override exists at all.
 IF EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') d(value) WHERE (d.value->>'defaclrole')::oid='postgres'::regrole AND d.value->>'defaclobjtype'='r') OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') a(value) WHERE (a.value->>'grantee')::oid=0) THEN RAISE EXCEPTION 'postgres global table PUBLIC grant absence required'; END IF;
 ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO PUBLIC;
 v_mutated:=pg_temp.ctrl004_denial_payload();
 IF jsonb_array_length(v_mutated->'postgres_global_table_acl')<>jsonb_array_length(v_baseline->'postgres_global_table_acl')+1 OR (SELECT count(*) FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') a(value) WHERE a.value=v_public_acl)<>1 OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') b(value) WHERE (SELECT count(*) FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') m(value) WHERE m.value=b.value)<>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') x(value) WHERE x.value=b.value)) OR EXISTS(SELECT FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') m(value) WHERE m.value IS DISTINCT FROM v_public_acl AND NOT EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') b(value) WHERE b.value=m.value)) THEN RAISE EXCEPTION 'global ACL exact PUBLIC SELECT delta required'; END IF;
 SELECT d.value INTO STRICT v_added FROM jsonb_array_elements(v_mutated->'global_default_acls') d(value) WHERE (d.value->>'defaclrole')::oid='postgres'::regrole AND d.value->>'defaclobjtype'='r';
 IF v_added->'defaclnamespace' IS DISTINCT FROM to_jsonb(0::oid) THEN RAISE EXCEPTION 'global namespace zero required'; END IF;
 IF jsonb_array_length(v_mutated->'global_default_acls')<>jsonb_array_length(v_baseline->'global_default_acls')+1 OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') b(value) WHERE (SELECT count(*) FROM jsonb_array_elements(v_mutated->'global_default_acls') m(value) WHERE m.value=b.value)<>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'global_default_acls') x(value) WHERE x.value=b.value)) OR EXISTS(SELECT FROM jsonb_array_elements(v_mutated->'global_default_acls') m(value) WHERE m.value IS DISTINCT FROM v_added AND NOT EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') b(value) WHERE b.value=m.value)) OR (v_mutated-ARRAY['global_default_acls','postgres_global_table_acl']) IS DISTINCT FROM (v_baseline-ARRAY['global_default_acls','postgres_global_table_acl']) THEN RAISE EXCEPTION 'default ACL altered protected existing state'; END IF;`;
function normalizeReviewedRuntimeRepair(source){
 const normalizedLineEndings=source.replaceAll('\r\n','\n');
 const folded=normalizedLineEndings.toLowerCase(),needle=sequenceSafeRelationSnapshot.toLowerCase(),offset=folded.indexOf(needle);
 if(offset<0)return source;
 if(folded.indexOf(needle,offset+1)>=0)throw Error('sequence-safe relation snapshot must occur exactly once');
 const actual=tokens(normalizedLineEndings.slice(offset,offset+sequenceSafeRelationSnapshot.length)),expected=tokens(sequenceSafeRelationSnapshot);
 if(actual.length!==expected.length||actual.some((t,i)=>t.kind!==expected[i].kind||(t.kind==='word'?t.v!==expected[i].v:t.raw!==expected[i].raw)))throw Error('sequence-safe relation snapshot differs outside SQL identifier case');
 const sequenceFolded=normalizedLineEndings.slice(0,offset)+legacyRelationSnapshot+normalizedLineEndings.slice(offset+sequenceSafeRelationSnapshot.length);
 const aclFolded=sequenceFolded.toLowerCase(),aclNeedle=rowSetDefaultAclDelta.toLowerCase(),aclOffset=aclFolded.indexOf(aclNeedle);
 if(aclOffset<0)throw Error('row-set default ACL repair must occur exactly once');
 if(aclFolded.indexOf(aclNeedle,aclOffset+1)>=0)throw Error('row-set default ACL repair must occur exactly once');
 const aclActual=tokens(sequenceFolded.slice(aclOffset,aclOffset+rowSetDefaultAclDelta.length)),aclExpected=tokens(rowSetDefaultAclDelta);
 if(aclActual.length!==aclExpected.length||aclActual.some((t,i)=>t.kind!==aclExpected[i].kind||(t.kind==='word'?t.v!==aclExpected[i].v:t.raw!==aclExpected[i].raw)))throw Error('row-set default ACL repair differs outside SQL identifier case');
 return sequenceFolded.slice(0,aclOffset)+legacyDefaultAclDelta+sequenceFolded.slice(aclOffset+rowSetDefaultAclDelta.length);
}
export function fixtureFindings(source){
 let findings;
 try{findings=[...syntaxFindings(source),...differences(structuralModel(normalizeReviewedRuntimeRepair(source)),structuralContract.structure)];}
 catch(e){return ['STRUCTURE_PARSE '+e.message];}
 // Historical diagnostics do not grant eligibility and are not consulted on
 // accepted safe-equivalent forms. They preserve original failed-fixture IDs.
 if(findings.length){try{findings.push(...legacyDiagnosticFindings(source));}catch{/* structural rejection already established */}}
 return [...new Set(findings)];
}
export function validateFixtureSource(source){const findings=fixtureFindings(source);if(findings.length)throw Error(findings.join('\n'));return {status:'FINITE_FIXTURE_SOURCE_CHECKS_COMPLETE',sql_executed:false,postgresql_grammar_proven:false};}
