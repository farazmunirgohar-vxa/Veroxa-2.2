// Finite source checks, NOT a PostgreSQL parser, executor, or native verdict.
// No I/O, environment, authority, subprocess, eval, or network interfaces.
export function tokens(source) {
 if(typeof source!=='string')throw Error('fixture source must be text');
 const out=[];let i=0;
 while(i<source.length){
  if(/\s/.test(source[i])){i++;continue;}
  if(source.startsWith('--',i)){const n=source.indexOf('\n',i);i=n<0?source.length:n;continue;}
  if(source.startsWith('/*',i)){let depth=1;i+=2;while(i<source.length&&depth){if(source.startsWith('/*',i)){depth++;i+=2;}else if(source.startsWith('*/',i)){depth--;i+=2;}else i++;}if(depth)throw Error('unterminated comment');continue;}
  const start=i,ch=source[i],dollar=source.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/)?.[0];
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
export function fixtureFindings(source){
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
 for(const part of ["ALTER SEQUENCE build_control.coordinator_fence_tokens CACHE 2;","ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO PUBLIC;","v_expected:=jsonb_set(v_baseline,ARRAY['sequence_config',v_index::text,'seqcache'],'2'::jsonb);","v_expected:=jsonb_set(v_expected,ARRAY['data:build_control.coordinator_fence_tokens','0','log_cnt'],'0'::jsonb);","IF v_mutated IS DISTINCT FROM v_expected","IF v_restored IS DISTINCT FROM v_baseline","v_mutated->'postgres_global_table_acl' IS DISTINCT FROM v_expected_acl","'defaclnamespace'","'is_called'","'last_value'","'ctrl004-sensitivity-sequence-ok'","'ctrl004-sensitivity-default-acl-ok'"])need(has(init,part),'SENSITIVITY_'+part);
 need((init.match(/^ROLLBACK;$/gm)??[]).length===2,'REAL_ROLLBACKS');
 for(const part of ["IF v_mutated IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'sequence sensitivity unexpected logical delta'; END IF;","IF v_restored IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'sequence rollback full logical mismatch'; END IF;","IF v_restored IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'default ACL rollback full logical mismatch'; END IF;","IF v_mutated->'postgres_global_table_acl' IS DISTINCT FROM v_expected_acl THEN RAISE EXCEPTION 'global ACL exact PUBLIC SELECT delta required'; END IF;","IF v_added->'defaclnamespace' IS DISTINCT FROM '0'::jsonb THEN RAISE EXCEPTION 'global namespace zero required'; END IF;"])need(has(init,part),'ASSERT_'+part);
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
export function validateFixtureSource(source){const findings=fixtureFindings(source);if(findings.length)throw Error(findings.join('\n'));return {status:'FINITE_FIXTURE_SOURCE_CHECKS_COMPLETE',sql_executed:false,postgresql_grammar_proven:false};}
