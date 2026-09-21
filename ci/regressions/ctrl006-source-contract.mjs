import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ADMITTED_PATHS=Object.freeze([
  'ci/regressions/ctrl006-source-contract.mjs',
  'ci/regressions/ctrl006-tests.mjs',
  'db/bootstrap/bootstrap_ctrl006.psql',
  'db/migrations/006_build_control_recovery_reconciliation.sql',
  'db/tests/006_ctrl006.sql',
  'db/tests/ctrl006_absent.sql',
  'db/tests/ctrl006_catalog_readback.sql',
  'db/tests/ctrl006_fingerprint.sql',
  'db/tests/ctrl006_recovery_contender.sql',
  'db/tests/ctrl006_recovery_setup.sql',
  'db/tests/ctrl006_recovery_verify.sql',
  'docs/contracts/CTRL-006-recovery-reconciliation.md',
  'docs/tasks/CTRL-006.json',
  'scripts/test-ctrl006-postgres.mjs',
  'scripts/validate-ctrl006.mjs'
].sort());

export const BASELINE={
  files:367,bytes:8009911,
  manifest_sha256:'830c5d805c7f616813496f940b3df45909bf00e4ec2bf9ac5fccfb54088f6895',
  identity_sha256:'7d6639d8cfe72a6deb5d8852fcacbd1b92e285e426038d3f2677ea0416bef9ea'
};
export const sha=b=>crypto.createHash('sha256').update(b).digest('hex');

export function inventory(root){
  const rows=[];
  function visit(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      const full=path.join(dir,entry.name),rel=path.relative(root,full).split(path.sep).join('/');
      if(entry.isSymbolicLink())throw Error('symlink forbidden: '+rel);
      if(entry.isDirectory())visit(full);
      else if(entry.isFile()){
        const bytes=fs.readFileSync(full),mode=(fs.statSync(full).mode&0o777).toString(8).padStart(3,'0');
        rows.push({path:rel,mode,bytes:bytes.length,sha256:sha(bytes)});
      }else throw Error('unsupported entry: '+rel);
    }
  }
  visit(root); return rows.sort((a,b)=>a.path.localeCompare(b.path));
}

const manifest=rows=>sha(rows.map(x=>`${x.sha256}  ./${x.path}\n`).join(''));
const identities=rows=>sha(rows.map(x=>`${x.mode} ${x.bytes} ${x.sha256}  ./${x.path}\n`).join(''));
const lexSql=source=>{
  const commentsBlanked=source.split(''),codeOnly=source.split('');
  const blank=(projection,index)=>{if(projection[index]!=='\n'&&projection[index]!=='\r')projection[index]=' ';};
  const blankRange=(projection,from,to)=>{for(let j=from;j<to;j++)blank(projection,j);};
  const identifierContinuation=character=>character!==undefined&&/[A-Za-z0-9_$\u0080-\uFFFF]/.test(character);
  for(let i=0;i<source.length;){
    const c=source[i],n=source[i+1];
    const escapeString=(c==='E'||c==='e')&&n==="'"&&!identifierContinuation(source[i-1]);
    if(c==="'"||c==='"'||escapeString){
      const start=i,quote=escapeString?"'":c,backslashEscapes=escapeString;
      i+=escapeString?2:1;
      while(i<source.length){
        if(source[i]===quote&&source[i+1]===quote){i+=2;continue;}
        if(backslashEscapes&&source[i]==='\\'&&i+1<source.length){i+=2;continue;}
        if(source[i++]===quote)break;
      }
      blankRange(codeOnly,start,i);
      continue;
    }
    if(c==='$'){
      const tag=source.slice(i).match(/^\$(?:[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\u0080-\uFFFF]*)?\$/)?.[0];
      if(tag&&tag!=='$function$'&&!identifierContinuation(source[i-1])){
        const start=i;
        const end=source.indexOf(tag,i+tag.length);
        i=end<0?source.length:end+tag.length;blankRange(codeOnly,start,i);continue;
      }
      if(tag){i+=tag.length;continue;}
    }
    if(c==='-'&&n==='-'){
      while(i<source.length&&source[i]!=='\n'&&source[i]!=='\r'){
        blank(commentsBlanked,i);blank(codeOnly,i++);
      }
      continue;
    }
    if(c==='/'&&n==='*'){
      let depth=0;
      while(i<source.length){
        if(source[i]==='/'&&source[i+1]==='*'){
          depth++;blank(commentsBlanked,i);blank(codeOnly,i++);blank(commentsBlanked,i);blank(codeOnly,i++);continue;
        }
        if(source[i]==='*'&&source[i+1]==='/'){
          depth--;blank(commentsBlanked,i);blank(codeOnly,i++);blank(commentsBlanked,i);blank(codeOnly,i++);if(depth===0)break;continue;
        }
        blank(commentsBlanked,i);blank(codeOnly,i++);
      }
      continue;
    }
    i++;
  }
  return {commentsBlanked:commentsBlanked.join(''),codeOnly:codeOnly.join('')};
};
const uncomment=source=>lexSql(source).commentsBlanked;
const uncommentJs=s=>{
  let out='',quote='',line=false,block=false,escaped=false;
  for(let i=0;i<s.length;i++){
    const c=s[i],n=s[i+1];
    if(line){if(c==='\n'){line=false;out+='\n';}continue;}
    if(block){if(c==='*'&&n==='/'){block=false;i++;}continue;}
    if(quote){out+=c;if(escaped){escaped=false;continue;}if(c==='\\'){escaped=true;continue;}if(c===quote)quote='';continue;}
    if(c==='\''||c==='"'||c==='`'){quote=c;out+=c;continue;}
    if(c==='/'&&n==='/'){line=true;i++;continue;}
    if(c==='/'&&n==='*'){block=true;i++;continue;}
    out+=c;
  }
  return out;
};
const required=(source,fragments,label)=>{
  for(const fragment of fragments)if(!source.includes(fragment))throw Error(`${label} missing: ${fragment}`);
};

export function validateSql(source){
  const live=uncomment(source);
  const compact=live.replace(/\s+/g,' ');
  const functionNames=[...live.matchAll(/CREATE\s+FUNCTION\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)/gi)].map(x=>x[1].toLowerCase()).sort();
  const allowedFunctions=[
    'build_action.ctrl006_unsettled_request_binding','build_action.ctrl006_unsettled_request_target_sha',
    'build_control.ctrl006_authority_reissue_snapshot','build_control.ctrl006_recovery_snapshot',
    'build_execution.append_recovery_event',
    'build_execution.complete_recovered_successor_handoff','build_execution.ctrl006_case_request_sha',
    'build_execution.ctrl006_chain_sha','build_execution.ctrl006_event_sha',
    'build_execution.ctrl006_failure_fingerprint','build_execution.open_recovery_case',
    'build_execution.record_action_target_readback',
    'build_execution.reconcile_uncertain_action','build_execution.recovery_case_ready',
    'build_execution.resume_recovery_case'
  ].sort();
  required(live,[
    'CREATE VIEW build_control.ctrl006_recovery_snapshot_source',
    'CREATE VIEW build_control.ctrl006_authority_reissue_source',
    'CREATE VIEW build_control.ctrl006_forward_revision_source',
    'CREATE VIEW build_action.ctrl006_unsettled_request_source',
    'CREATE TABLE build_execution.recovery_cases',
    'CREATE TABLE build_execution.recovery_events',
    'CREATE TABLE build_execution.action_reconciliations',
    'CREATE TABLE build_execution.recovery_handoff_links',
    'CREATE FUNCTION build_control.ctrl006_recovery_snapshot',
    'CREATE FUNCTION build_control.ctrl006_authority_reissue_snapshot',
    'CREATE FUNCTION build_action.ctrl006_unsettled_request_binding',
    'CREATE FUNCTION build_action.ctrl006_unsettled_request_target_sha',
    'CREATE FUNCTION build_execution.ctrl006_failure_fingerprint',
    'CREATE FUNCTION build_execution.open_recovery_case',
    'CREATE FUNCTION build_execution.append_recovery_event',
    'CREATE FUNCTION build_execution.record_action_target_readback',
    'CREATE FUNCTION build_execution.reconcile_uncertain_action',
    'CREATE FUNCTION build_execution.resume_recovery_case',
    'CREATE FUNCTION build_execution.complete_recovered_successor_handoff',
    "'TRANSIENT','DETERMINISTIC_DEFECT','CONFIGURATION_ENVIRONMENT'",
    "'PROVIDER_CHANGE','AI_QUALITY','TRUTH_RIGHTS','BUDGET_USAGE'",
    "'AUTHORITY','SECURITY'",
    "p->>'strategy_revision')::integer<>prior.strategy_revision+1",
    "p->>'strategy_sha256'=prior.strategy_sha256",
    "p->>'reproduction_sha256'=prior.reproduction_sha256",
    "p->>'research_sha256'=prior.research_sha256",
    "build_action.ctrl006_unsettled_request_binding(",
    "build_action.settle(p->>'action_request_id',outcome_value,p->>'settlement_receipt_sha256')",
    "p_readback_class NOT IN ('APPLIED','NOT_APPLIED','CONFLICT')",
    "RAISE EXCEPTION 'changed action reconciliation replay'",
    "event_kind='OWNER_RELEASED'",
    "event_kind='BASELINE_CONFIRMED'",
    "event_kind='CHILD_REVIEW_ACCEPTED'",
    "who:=build_execution.principal('attestor')",
    "c.actor_principal_id=who",
    'child review must bind authenticated reviewer, exact repair, regression and candidate',
    "snapshot->>'current_dependency_sha256' IS DISTINCT FROM c.dependency_sha256",
    "snapshot->>'task_head_version')::integer IS DISTINCT FROM c.original_task_version+2",
    "c.disposition<>'COMPLETE_SUCCESSOR_HANDOFF'",
    "snapshot->>'event_kind' IS DISTINCT FROM 'released'",
    "coalesce((snapshot->>'revoked')::boolean,true)",
    "coalesce(snapshot->>'event_kind' NOT IN ('drain','fence'),true)",
    "build_execution.recovery_case_ready(p_case_id) IS DISTINCT FROM true",
    'build_control.lock_set_sha256(locks) IS DISTINCT FROM c.prior_lock_set_sha256',
    "p->>'failure_fingerprint_sha256' IS DISTINCT FROM build_execution.ctrl006_failure_fingerprint(p)",
    "settlement->>'outcome' IS DISTINCT FROM outcome_value",
    'readback does not bind exact target and authenticated independent observation',
    'attempt.task_id<>c.original_task_id',
    'attempt.coordinator_attempt_id<>c.original_attempt_id',
    'request_sha256=c.request_sha256 AND evidence_sha256=c.resume_condition_sha256',
    "chain:=build_execution.ctrl006_chain_sha(p_case_id)",
    'build_control.resume_coordinator(',
    'build_control.forward_recover_coordinator(p)',
    "forward_result->>'successor_lease_id' IS NULL",
    "forward_result->>'successor_lease_id'=c.prior_lease_id",
    "jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'",
    "jsonb_typeof(forward_result->'new_fence_token') IS DISTINCT FROM 'number'",
    "forward_result->>'new_runtime_generation'!~'^[1-9][0-9]{0,14}$'",
    "forward_result->>'new_fence_token'!~'^[1-9][0-9]{0,18}$'",
    "forward_result->>'new_runtime_generation')::bigint<=c.prior_runtime_generation",
    "forward_result->>'new_runtime_generation')::bigint<>(p->>'new_runtime_generation')::bigint",
    "forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric",
    "forward_result->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256",
    "forward_result->>'result_sha256' IS DISTINCT FROM build_execution.sha256_json(forward_result-'result_sha256')",
    'build_execution.consume_successor_outbox(',
    'terminal recovery chain is sealed',
    'forward recovery proof must bind exact authenticated successor authority and included zero-cost revision',
    'forward recovery request is not bound to the attested recovery chain',
    'forward CTRL-003 recovery did not atomically supersede stale writer',
    'attempt.planned_task_version<>c.original_task_version',
    "WHEN 'APPLIED' THEN 'consumed' ELSE 'cancelled'",
    "readback_class='CONFLICT'",
    'contract_sha256','gate_sha256','quality_sha256','security_sha256','failure_domain_sha256',
    'changed recovery case replay','changed recovery event replay',
    'changed action reconciliation replay','changed recovery resume replay','changed successor handoff replay',
    "'idempotency_key','recovery-event:action-reconciled:'||p_case_id",
    'bounded child repair must be unique and bind deterministic defect',
    'child review must bind authenticated reviewer, exact repair, regression and candidate',
    'action event must bind atomic reconciliation',
    'typed resolution does not match recovery hold',
    "c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') AND NOT EXISTS(",
    "authority_event.event_kind='AUTHORITY_RESOLVED'",
    "capacity_event.event_kind='CAPACITY_RESTORED'",
    "repair.event_kind='CHILD_REPAIR_RECORDED'",
    'ENABLE ROW LEVEL SECURITY',
    'REVOKE ALL ON TABLE build_execution.recovery_cases',
    'SET search_path=pg_catalog,build_execution',
    'SET row_security=off',
    'ALTER FUNCTION build_execution.record_action_target_readback(text,text,text,text)',
    'OWNER TO veroxa_execution_guardian',
    'GRANT SELECT ON TABLE build_control.ctrl006_recovery_snapshot_source'
  ],'migration');
  if(JSON.stringify(functionNames)!==JSON.stringify(allowedFunctions))throw Error('CTRL006 function surface must be exact; aliases and parallel engines forbidden');
  if((compact.match(/authority_event\.event_kind='AUTHORITY_RESOLVED'/g)||[]).length<2
    ||(compact.match(/capacity_event\.event_kind='CAPACITY_RESTORED'/g)||[]).length<2)
    throw Error('forward recovery must bind both attested event kinds at readiness and execution');
  const readyBody=compact.slice(compact.indexOf('CREATE FUNCTION build_execution.recovery_case_ready'),compact.indexOf('CREATE FUNCTION build_execution.resume_recovery_case'));
  if(!/OR \(c\.disposition<>'COMPLETE_SUCCESSOR_HANDOFF' AND \(snapshot->>'remaining_budget'\)::integer IS DISTINCT FROM c\.remaining_included_budget\)/.test(readyBody))
    throw Error('live-head remaining budget must remain exact for every non-successor recovery route');
  if(!/IF c\.disposition='COMPLETE_SUCCESSOR_HANDOFF' THEN IF snapshot->>'event_kind' IS DISTINCT FROM 'released' OR coalesce\(\(snapshot->>'execution_journal_complete'\)::boolean,false\) IS DISTINCT FROM true/.test(readyBody))
    throw Error('successor recovery must bind the accepted released head and immutable closeout bundle');
  const resumeBody=compact.slice(compact.indexOf('CREATE FUNCTION build_execution.resume_recovery_case'),compact.indexOf('CREATE FUNCTION build_execution.complete_recovered_successor_handoff'));
  if(/FROM build_control\.coordinator_leases/i.test(resumeBody))
    throw Error('CTRL006 resume must verify the accepted CTRL003F result, not read the private coordinator lease table');
  const shapeParts=[
    "forward_result->>'successor_lease_id' IS NULL",
    "forward_result->>'successor_lease_id'=c.prior_lease_id",
    "forward_result->>'successor_lease_id'!~'^COORD-LEASE-[0-9a-f]{64}$'",
    "jsonb_typeof(forward_result->'new_runtime_generation') IS DISTINCT FROM 'number'",
    "jsonb_typeof(forward_result->'new_fence_token') IS DISTINCT FROM 'number'",
    "forward_result->>'new_runtime_generation'!~'^[1-9][0-9]{0,14}$'",
    "forward_result->>'new_fence_token'!~'^[1-9][0-9]{0,18}$'",
    "forward_result->>'lock_set_sha256' IS DISTINCT FROM c.prior_lock_set_sha256",
    "forward_result->>'result_sha256' IS DISTINCT FROM build_execution.sha256_json(forward_result-'result_sha256')"
  ];
  const numericParts=[
    "(forward_result->>'new_runtime_generation')::bigint<=c.prior_runtime_generation",
    "(forward_result->>'new_runtime_generation')::bigint<>(p->>'new_runtime_generation')::bigint",
    "(forward_result->>'new_fence_token')::numeric<=c.prior_fence_token::numeric"
  ];
  const maskSqlLiterals=source=>lexSql(source).codeOnly;
  const bodyDelimiter='$function$';
  const bodyStart=resumeBody.indexOf(`AS ${bodyDelimiter}`),bodyEnd=resumeBody.lastIndexOf(`${bodyDelimiter};`);
  if(bodyStart<0||bodyEnd<=bodyStart)throw Error('resume function body delimiter missing');
  const plpgsqlBody=resumeBody.slice(bodyStart+`AS ${bodyDelimiter}`.length,bodyEnd);
  const activeBody=maskSqlLiterals(plpgsqlBody);
  if(/\bCASE\b|\bLOOP\b|\bEXCEPTION\s+WHEN\b/i.test(activeBody))
    throw Error('the CTRL003F receipt path forbids alternate CASE, loop, or exception-handler control flow');
  const forwardCall='forward_result:=build_control.forward_recover_coordinator(p);';
  const activeCalls=[...activeBody.matchAll(/forward_result:=build_control\.forward_recover_coordinator\(p\);/g)]
    .filter(match=>((plpgsqlBody.slice(0,match.index).match(/\$\$/g)||[]).length%2)===0);
  const exactGuardSequence=`${forwardCall} IF ${shapeParts.join(' OR ')} THEN RAISE EXCEPTION 'forward CTRL-003 recovery did not atomically supersede stale writer' USING ERRCODE='23514'; END IF; IF ${numericParts.join(' OR ')} THEN RAISE EXCEPTION 'forward CTRL-003 recovery did not return a strictly newer exact generation and fence' USING ERRCODE='23514'; END IF;`;
  if(activeCalls.length!==1||!plpgsqlBody.startsWith(exactGuardSequence,activeCalls[0]?.index))
    throw Error('the unique active CTRL003F call must be immediately followed by both exact rejecting receipt guards');
  const exactHandoffSequence="INSERT INTO build_execution.recovery_handoff_links VALUES(p_case_id,'RESUME_ORIGINAL_TASK',forward_result->>'successor_lease_id',NULL,NULL,chain,p->>'request_sha256',clock_timestamp()); RETURN forward_result->>'successor_lease_id';";
  const activeHandoffPositions=[...activeBody.matchAll(/INSERT INTO build_execution\.recovery_handoff_links VALUES\(/g)].map(match=>match.index);
  const handoffPositions=activeHandoffPositions.filter(index=>plpgsqlBody.startsWith(exactHandoffSequence,index));
  if(handoffPositions.length!==1)
    throw Error('the exact CTRL003F durable handoff and return must be unique');
  const branchHeader="IF c.disposition IN ('HOLD_AUTHORITY','HOLD_CAPACITY') THEN";
  const branchPositions=[...activeBody.matchAll(/\bIF c\.disposition IN \(/g)]
    .map(match=>match.index).filter(index=>plpgsqlBody.startsWith(branchHeader,index));
  const callIndex=activeCalls[0].index;
  const branchIndex=branchPositions.filter(index=>index<callIndex).at(-1);
  const readinessGuard="IF c.actor_principal_id<>who OR c.disposition NOT IN ('RESUME_ORIGINAL_TASK','HOLD_TRUTH_RIGHTS','HOLD_SECURITY','HOLD_AUTHORITY','HOLD_CAPACITY') OR build_execution.recovery_case_ready(p_case_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'recovery case is not ready for original-task resume' USING ERRCODE='55000'; END IF;";
  const readinessIndex=plpgsqlBody.indexOf(readinessGuard);
  if(readinessIndex<0||readinessIndex!==plpgsqlBody.lastIndexOf(readinessGuard)
    ||branchIndex===undefined||plpgsqlBody.slice(readinessIndex+readinessGuard.length,branchIndex).trim()!=='')
    throw Error('the authority/capacity branch must immediately follow the exact readiness guard');
  const ifDepthAt=index=>{
    let depth=0;
    for(const token of activeBody.slice(0,index).matchAll(/\bEND IF\b|\bIF\b/gi))depth+=token[0].toUpperCase()==='IF'?1:-1;
    return depth;
  };
  if(branchIndex===undefined||ifDepthAt(branchIndex)!==0||ifDepthAt(callIndex)!==1)
    throw Error('the active CTRL003F call and guards must remain in the reachable top-level authority/capacity branch');
  const handoffIndex=handoffPositions[0];
  if(handoffIndex<=callIndex||ifDepthAt(handoffIndex)!==1)
    throw Error('the CTRL003F durable handoff and return must remain in the same authority/capacity branch');
  const guardEnd=callIndex+exactGuardSequence.length;
  if(activeBody.slice(guardEnd,handoffIndex).trim()!=='')
    throw Error('no executable statement may intervene between the CTRL003F receipt guards and durable handoff');
  let preBranchDepth=0;
  for(const token of activeBody.slice(0,branchIndex).matchAll(/\bEND IF\b|\bIF\b|\bRETURN\b|\bRAISE\b|\bEXIT\b|\bCONTINUE\b/gi)){
    const keyword=token[0].toUpperCase();
    if(keyword==='IF')preBranchDepth++;
    else if(keyword==='END IF')preBranchDepth--;
    else if(preBranchDepth===0)throw Error('top-level transfer before the authority/capacity branch is forbidden');
  }
  let branchDepth=0;
  for(const token of activeBody.slice(branchIndex,callIndex).matchAll(/\bEND IF\b|\bIF\b|\bRETURN\b|\bRAISE\b|\bEXIT\b|\bCONTINUE\b/gi)){
    const keyword=token[0].toUpperCase();
    if(keyword==='IF')branchDepth++;
    else if(keyword==='END IF')branchDepth--;
    else if(branchDepth===1)throw Error('unconditional transfer before the active CTRL003F call is forbidden');
  }
  let fullBranchDepth=0,branchEnd=-1;
  for(const token of activeBody.slice(branchIndex).matchAll(/\bEND IF\b|\bELSIF\b|\bELSE\b|\bIF\b/gi)){
    const keyword=token[0].toUpperCase();
    if(keyword==='IF')fullBranchDepth++;
    else if(keyword==='END IF'){
      fullBranchDepth--;
      if(fullBranchDepth===0){branchEnd=branchIndex+token.index+token[0].length;break;}
    }else if(fullBranchDepth===1)throw Error('alternate branch transition in the CTRL003F receipt and handoff path is forbidden');
  }
  if(branchEnd<0||branchEnd<=callIndex)throw Error('authority/capacity branch terminator missing');
  if((live.match(/CREATE TABLE build_execution\./g)||[]).length!==4)throw Error('exactly four CTRL006 tables required');
  const viewNames=[...live.matchAll(/CREATE\s+VIEW\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)/gi)].map(x=>x[1].toLowerCase()).sort();
  const allowedViews=['build_action.ctrl006_unsettled_request_source','build_control.ctrl006_authority_reissue_source','build_control.ctrl006_forward_revision_source','build_control.ctrl006_recovery_snapshot_source','build_execution.recovery_case_state'].sort();
  if(JSON.stringify(viewNames)!==JSON.stringify(allowedViews))throw Error('CTRL006 view surface must be exact and read-only');
  const failureEnum=live.match(/CREATE TYPE build_execution\.recovery_failure_class AS ENUM \(([\s\S]*?)\);/)?.[1];
  const failureValues=[...(failureEnum??'').matchAll(/'([A-Z_]+)'/g)].map(x=>x[1]);
  if(failureValues.join(',')!=='TRANSIENT,DETERMINISTIC_DEFECT,CONFIGURATION_ENVIRONMENT,PROVIDER_CHANGE,AI_QUALITY,TRUTH_RIGHTS,BUDGET_USAGE,AUTHORITY,SECURITY')throw Error('failure class enum must remain closed');
  if((live.match(/ENABLE ROW LEVEL SECURITY/g)||[]).length!==1)throw Error('single exhaustive CTRL006 RLS loop required');
  if(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+build_control\.resume_coordinator/i.test(live))throw Error('CTRL003 resume API must remain unchanged');
  if(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+build_(?:action|execution)\.(?:settle|consume_successor_outbox)/i.test(live))throw Error('accepted action or outbox API duplicated');
  if(/\b(?:UPDATE|DELETE)\s+build_execution\.recovery_/i.test(live)||/\bstatus\s+text\b/i.test(live))throw Error('mutable recovery status forbidden');
  if(/\bALTER\s+TABLE\s+build_execution\.recovery_/i.test(live))throw Error('post-definition recovery columns forbidden');
  if(/\b(?:status|state)\s+(?:text|varchar|character\s+varying)\b/i.test(live))throw Error('mutable recovery status alias forbidden');
  if(/SET\s+search_path\s*=\s*(?:public|pg_temp)/i.test(live))throw Error('unsafe function search path forbidden');
  if(/\b(?:COMMIT|ROLLBACK)\s*;/i.test(live))throw Error('migration owns no transaction boundary');
  if(/\bIF\s+false\b|\bAND\s+false\b|\bOR\s+true\b|\bAND\s+1\s*=\s*0\b|\bIF\s*\(\s*false\s*\)/i.test(live))throw Error('unreachable or always-true security predicate forbidden');
  if(/CREATE\s+(?:SCHEMA|ROLE)\s+(?:recovery|ctrl006)/i.test(live)||/(?:shadow|parallel)[_a-z]*/i.test(live))throw Error('parallel recovery engine forbidden');
  if(/\b(?:retry|reexecute|replay_effect|apply_effect|dispatch_effect|execute_action)[_a-z]*\b|ambiguous_effect_reconciled|caller_reconciled|build_action\.decide\s*\(/i.test(live))throw Error('blind retry or caller-supplied reconciliation forbidden');
  if(/\baccess_material\b|\brecovery_phase\b/i.test(live))throw Error('dynamic or alias recovery version forbidden');
  if(/EXECUTE\s+(?:format\s*\([^;\n]*|['"][^;\n]*)build_action\.(?:decide|settle)/i.test(live))throw Error('dynamic action execution forbidden');
  if(/(?:password|secret|credential|token_material|api[_ -]?key|customer[_ -]?data|product[_ -]?data|raw[_ -]?payload)/i.test(live))throw Error('sensitive or Product-data field forbidden');
  if(/ctrl-?00[78]/i.test(live)||/['"]CTRL['"]\s*\|\|/i.test(live))throw Error('CTRL007/008 or dynamically spelled future scope forbidden');
  const openBody=compact.slice(compact.indexOf('CREATE FUNCTION build_execution.open_recovery_case'),compact.indexOf('CREATE FUNCTION build_execution.append_recovery_event'));
  if(openBody.indexOf("RAISE EXCEPTION 'changed recovery case replay'")>openBody.indexOf('RETURN old.recovery_case_id'))throw Error('case replay guard must precede replay return');
  const bindingBody=compact.slice(compact.indexOf('CREATE FUNCTION build_action.ctrl006_unsettled_request_binding'),compact.indexOf('CREATE FUNCTION build_action.ctrl006_unsettled_request_target_sha'));
  if(!/AND d\.request_sha256=p_request_sha256 AND d\.settled IS DISTINCT FROM true\),false\)/.test(bindingBody))throw Error('unsettled request binding must be exact and fail closed');
  const introducedFunctions=[
    'build_control.ctrl006_recovery_snapshot(text)','build_control.ctrl006_authority_reissue_snapshot(text)',
    'build_action.ctrl006_unsettled_request_binding(text,text,integer,text,text,text,text)',
    'build_action.ctrl006_unsettled_request_target_sha(text,text,integer,text,text,text,text)',
    'build_execution.ctrl006_event_sha(text,integer,text,text,text,text,text,text,text,timestamptz)',
    'build_execution.ctrl006_case_request_sha(jsonb)','build_execution.ctrl006_failure_fingerprint(jsonb)',
    'build_execution.open_recovery_case(jsonb)','build_execution.append_recovery_event(text,jsonb)',
    'build_execution.record_action_target_readback(text,text,text,text)',
    'build_execution.reconcile_uncertain_action(text,jsonb)','build_execution.ctrl006_chain_sha(text)',
    'build_execution.recovery_case_ready(text)','build_execution.resume_recovery_case(text,jsonb)',
    'build_execution.complete_recovered_successor_handoff(text,jsonb)'
  ];
  for(const signature of introducedFunctions){
    const owner=`ALTER FUNCTION ${signature} OWNER TO veroxa_execution_guardian`;
    const ownerSplit=`ALTER FUNCTION ${signature}  OWNER TO veroxa_execution_guardian`;
    if(!compact.includes(owner)&&!compact.includes(ownerSplit))throw Error('explicit execution-guardian owner missing: '+signature);
  }
  if(!/GRANT EXECUTE ON FUNCTION build_control\.coordinator_dependency_sha256\(text\), build_control\.canonical_lock_set\(text\[\]\), build_control\.lock_set_sha256\(text\[\]\) TO veroxa_execution_guardian;/.test(compact))
    throw Error('recovery requires exact read-only CTRL003 digest helper grants');
  if(/coalesce\(\(snapshot->>'revoked'\)::boolean,true\) AND false/.test(compact))throw Error('revocation denial cannot be disabled');
  const fingerprintBody=compact.slice(compact.indexOf('CREATE FUNCTION build_execution.ctrl006_failure_fingerprint'),compact.indexOf('CREATE FUNCTION build_execution.open_recovery_case'));
  for(const forbidden of ['failure_class','failure_evidence_sha256','strategy_sha256','research_sha256','failure_domain_sha256','disposition','resume_condition_sha256'])if(fingerprintBody.includes(forbidden))throw Error('failure fingerprint includes strategy-controlled material: '+forbidden);
  return true;
}

export function validateBootstrap(source){
  required(uncomment(source),[
    'BEGIN;','ROLLBACK;','006_build_control_recovery_reconciliation.sql',
    "migration_id='006_build_control_recovery_reconciliation'",
    'ctrl006_test_fail_after_migration','ctrl006_catalog_readback.sql','COMMIT;',"SELECT 'ctrl006-bootstrap-ok'"
  ],'bootstrap');
  for(let n=1;n<=6;n++)required(source,[`ctrl00${n}_migration_sha256`],'bootstrap');
  return true;
}

export function validateDbTests(source){
  const live=uncomment(source);
  const compact=live.replace(/\s+/g,' ');
  if(/assert_true\s*\(\s*true\b/i.test(live))throw Error('database tests contain placeholder assertion');
  if(/\bAND\s+1\s*=\s*0\b|\bIF\s*\(\s*false\s*\)/i.test(live))throw Error('database tests contain disabled path');
  required(live,[
    'open_recovery_case','reconcile_uncertain_action','append_recovery_event',
    "'OWNER_RELEASED'","'BASELINE_CONFIRMED'","'CHILD_REVIEW_ACCEPTED'",
    'changed recovery case replay','changed action reconciliation replay',
    'stale lease','old owner release',
    'uncertain action blocks resume','reviewer self-PASS','transaction rollback',
    "'APPLIED'","'NOT_APPLIED'","'CONFLICT'",
    'APPLIED consumed settlement is exact and atomic','APPLIED denial cannot create phantom consumed settlement','CONFLICT readback never settles or retries',
    'concurrent identical reconciliation did not leave one settlement/row/event',
    'complete_recovered_successor_handoff','successor handoff exact replay',
    'crash before recovered successor receipt','accepted passed head makes exact successor recovery reachable','terminal recovery chain is sealed','typed authority hold remains blocked',
    'typed truth/rights hold remains blocked','typed security hold remains blocked',
    'typed capacity hold remains blocked','authenticated child review required',
    'record_action_target_readback','APPLIED denial cannot create phantom consumed settlement','lock-set drift blocks recovery resume',
    'accepted live CTRL005 recovery input requires an observed non-null checkpoint budget',
    'first recovery payload is fully non-null and canonically bound before open',
    'harness identity owns direct private outbox inspection',
    'actor identity restored before recovery mutations',
    'harness identity owns post-crash successor evidence inspection',
    'actor identity restored after post-crash successor evidence inspection',
    'harness identity owns lock-drift private evidence inspection',
    'actor identity restored after lock-drift private evidence inspection',
    'harness identity owns wrong-route crash private evidence inspection',
    'actor identity restored after wrong-route crash private evidence inspection',
    'harness identity owns self-review denial evidence inspection',
    'harness identity owns typed-hold private evidence inspection',
    'actor identity restored after typed-hold private evidence inspection',
    'harness identity owns event-rollback private evidence inspection',
    'actor identity restored after event-rollback private evidence inspection',
    'harness identity owns deterministic fingerprint derivation',
    'actor identity restored before deterministic recovery mutations',
    'harness identity owns deterministic review binding hash',
    'attestor identity restored before deterministic review event',
    'harness identity owns changed reconciliation hash',
    'actor identity restored before changed reconciliation denial',
    'harness identity owns drift resume hash',
    'actor identity restored before drift denial',
    'harness identity owns wrong-route handoff hash',
    'harness identity owns concurrent reconciliation hash',
    'actor identity restored before concurrent reconciliation mutation',
    'accepted closeout exposes terminal released head with no checkpoint-only budget',
    "'coord-event:ctrl006-freeze-recovery-input'",
    "build_control.checkpoint_coordinator_lease(",
    'actual remaining_budget=0 becomes ready only after exact accepted CTRL003F attestation pair',
    'actually revoked old authority becomes ready only after exact accepted CTRL003F attestation pair',
    "revoke_coordinator_authority(",
    "'{remaining_included_budget}',to_jsonb(0)",
    'accepted CTRL003F atomically restores exhausted included capacity and exact locks',
    'accepted CTRL003F preserves old revocation and installs authenticated successor authority',
    'ctrl006-capacity-forward-recovery-ok','ctrl006-authority-forward-recovery-ok',
    'ctrl006-integration-sql-ok'
  ],'database tests');
  if(!/assert_true\(build_execution\.recovery_case_ready\(:'capacity_zero_case'\), 'actual remaining_budget=0 becomes ready only after exact accepted CTRL003F attestation pair'\)/.test(compact))
    throw Error('zero-capacity forward recovery requires executable readiness proof');
  if(!/assert_true\(build_execution\.recovery_case_ready\(:'authority_revoked_case'\), 'actually revoked old authority becomes ready only after exact accepted CTRL003F attestation pair'\)/.test(compact))
    throw Error('revoked-authority forward recovery requires executable readiness proof');
  if(!compact.includes("build_execution.resume_recovery_case(:'capacity_zero_case',:'capacity_zero_resume'::jsonb)")
    || !compact.includes("build_execution.resume_recovery_case(:'authority_revoked_case',:'authority_structural_resume'::jsonb)"))
    throw Error('both structural holds require end-to-end accepted CTRL003F recovery');
  if(!compact.includes("'{disposition}',to_jsonb('HOLD_CAPACITY'::text)) capacity_zero_seed_a \\gset SELECT jsonb_set(jsonb_set(jsonb_set(:'capacity_zero_seed_a'::jsonb, '{next_action}',to_jsonb('WAIT_FOR_EXACT_RESOLUTION'::text)),"))
    throw Error('capacity hold fixture requires canonical exact-resolution next action');
  if(!compact.includes("'{disposition}',to_jsonb('HOLD_AUTHORITY'::text)) authority_revoked_seed_a \\gset SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(:'authority_revoked_seed_a'::jsonb, '{remaining_included_budget}',to_jsonb(0)), '{next_action}',to_jsonb('WAIT_FOR_EXACT_RESOLUTION'::text)),"))
    throw Error('authority hold fixture requires canonical exact-resolution next action');
  const successorClose=compact.indexOf("close_execution_pass_atomic((:'live_snapshot'::jsonb)->>'execution_attempt_id') successor_pass_event \\gset");
  const harnessReset=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns direct private outbox inspection')",successorClose);
  const privateOutboxRead=compact.indexOf("FROM build_control.task_outbox_events o JOIN build_control.task_transition_events e USING(event_id) WHERE e.task_id='CTRL-850' \\gset recovered_",harnessReset);
  const terminalHeadProof=compact.indexOf("build_control.ctrl006_recovery_snapshot(:'old_lease_id')->>'event_kind'='released' AND build_control.ctrl006_recovery_snapshot(:'old_lease_id')->'remaining_budget'='null'::jsonb, 'accepted closeout exposes terminal released head with no checkpoint-only budget'",privateOutboxRead);
  const handoffHash=compact.indexOf("to_jsonb(build_execution.sha256_json(:'successor_handoff_draft'::jsonb-'request_sha256'))) successor_handoff \\gset",terminalHeadProof);
  const actorRestore=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored before recovery mutations')",handoffHash);
  const recoveryMutation=compact.indexOf("append_recovery_event(:'successor_case_id'",actorRestore);
  if(successorClose<0 || harnessReset<successorClose || privateOutboxRead<harnessReset || terminalHeadProof<privateOutboxRead || handoffHash<terminalHeadProof || actorRestore<handoffHash || recoveryMutation<actorRestore)
    throw Error('successor proof must keep private outbox, terminal-head and handoff hashing under harness identity, then restore actor for recovery mutations');
  const crashRollback=compact.indexOf('ROLLBACK TO SAVEPOINT successor_receipt_crash;',recoveryMutation);
  const crashHarness=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns post-crash successor evidence inspection')",crashRollback);
  const crashPrivateRead=compact.indexOf("NOT EXISTS(SELECT FROM build_execution.successor_outbox_receipts WHERE outbox_id=:'recovered_outbox_id') AND NOT EXISTS(SELECT FROM build_execution.recovery_handoff_links WHERE recovery_case_id=:'successor_case_id')",crashHarness);
  const crashActorRestore=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored after post-crash successor evidence inspection')",crashPrivateRead);
  const successorReceiptMutation=compact.indexOf("complete_recovered_successor_handoff(:'successor_case_id',:'successor_handoff'::jsonb) successor_receipt \\gset",crashActorRestore);
  if(crashRollback<0 || crashHarness<crashRollback || crashPrivateRead<crashHarness || crashActorRestore<crashPrivateRead || successorReceiptMutation<crashActorRestore)
    throw Error('post-crash successor evidence must be inspected by the harness before actor recovery mutations resume');
  const driftHarness=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns lock-drift private evidence inspection')",successorReceiptMutation);
  const driftPrivateRead=compact.indexOf("NOT EXISTS(SELECT FROM build_execution.recovery_handoff_links WHERE recovery_case_id=:'case_id'),'lock-set drift blocks recovery resume'",driftHarness);
  const driftActorRestore=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored after lock-drift private evidence inspection')",driftPrivateRead);
  const wrongRouteRollback=compact.indexOf('ROLLBACK TO SAVEPOINT successor_crash;',driftActorRestore);
  const wrongRouteHarness=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns wrong-route crash private evidence inspection')",wrongRouteRollback);
  const wrongRoutePrivateRead=compact.indexOf("NOT EXISTS(SELECT FROM build_execution.successor_outbox_receipts WHERE outbox_id='OUTBOX-NONE'),'wrong-route successor crash creates no receipt'",wrongRouteHarness);
  const wrongRouteActorRestore=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored after wrong-route crash private evidence inspection')",wrongRoutePrivateRead);
  const recoveryResume=compact.indexOf("build_execution.resume_recovery_case(:'case_id',:'resume_payload'::jsonb) resumed_lease_id \\gset",wrongRouteActorRestore);
  if(driftHarness<successorReceiptMutation || driftPrivateRead<driftHarness || driftActorRestore<driftPrivateRead || wrongRouteRollback<driftActorRestore || wrongRouteHarness<wrongRouteRollback || wrongRoutePrivateRead<wrongRouteHarness || wrongRouteActorRestore<wrongRoutePrivateRead || recoveryResume<wrongRouteActorRestore)
    throw Error('lock-drift and wrong-route private evidence must remain harness-only before actor recovery resume');
  const deterministicHarness=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns deterministic fingerprint derivation')");
  const deterministicFingerprint=compact.indexOf("build_execution.ctrl006_failure_fingerprint(:'deterministic_seed'::jsonb)",deterministicHarness);
  const deterministicRequest=compact.indexOf("build_execution.ctrl006_case_request_sha(:'deterministic_fingerprinted'::jsonb)",deterministicFingerprint);
  const deterministicActor=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored before deterministic recovery mutations')",deterministicRequest);
  const deterministicMutation=compact.indexOf("build_execution.open_recovery_case(:'deterministic_payload'::jsonb) deterministic_case \\gset",deterministicActor);
  if(deterministicHarness<0 || deterministicFingerprint<deterministicHarness || deterministicRequest<deterministicFingerprint || deterministicActor<deterministicRequest || deterministicMutation<deterministicActor)
    throw Error('deterministic fingerprint derivation must run under harness identity before actor recovery mutations resume');
  const deterministicRepairEvent=compact.indexOf("'event_kind','CHILD_REPAIR_RECORDED','idempotency_key','recovery-event:ctrl006-deterministic-repair'",deterministicMutation);
  const deterministicReviewHarness=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_attestor', 'harness identity owns deterministic review binding hash')",deterministicRepairEvent);
  const deterministicReviewHash=compact.indexOf("build_execution.sha256_json(jsonb_build_object( 'recovery_case_id',:'deterministic_case','reviewer_principal_id','PRINCIPAL-TEST-ATTESTOR'",deterministicReviewHarness);
  const deterministicReviewAttestor=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_attestor; SELECT pg_temp.assert_true(current_user='ctrl004_test_attestor', 'attestor identity restored before deterministic review event')",deterministicReviewHash);
  const deterministicReviewEvent=compact.indexOf("build_execution.append_recovery_event(:'deterministic_case',jsonb_build_object( 'event_kind','CHILD_REVIEW_ACCEPTED'",deterministicReviewAttestor);
  if(deterministicRepairEvent<deterministicMutation || deterministicReviewHarness<deterministicRepairEvent || deterministicReviewHash<deterministicReviewHarness || deterministicReviewAttestor<deterministicReviewHash || deterministicReviewEvent<deterministicReviewAttestor)
    throw Error('deterministic review binding hash must run under harness identity before authenticated attestor submission');
  const exactReconciliationReplay=compact.indexOf("build_execution.reconcile_uncertain_action(:'case_id',:'reconciliation_payload'::jsonb)=:'reconciliation_sha','exact reconciliation replay'",deterministicReviewEvent);
  const changedReconciliationHarness=compact.indexOf("RESET SESSION AUTHORIZATION; SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns changed reconciliation hash')",exactReconciliationReplay);
  const changedReconciliationHash=compact.indexOf("build_execution.sha256_json(jsonb_set(:'reconciliation_payload'::jsonb, '{settlement_receipt_sha256}',to_jsonb(repeat('f',64)))-'callback_request_sha256')",changedReconciliationHarness);
  const changedReconciliationActor=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored before changed reconciliation denial')",changedReconciliationHash);
  const changedReconciliationDenial=compact.indexOf("'case_id',:'changed_reconciliation'),'changed action reconciliation replay'",changedReconciliationActor);
  if(exactReconciliationReplay<deterministicReviewEvent || changedReconciliationHarness<exactReconciliationReplay || changedReconciliationHash<changedReconciliationHarness || changedReconciliationActor<changedReconciliationHash || changedReconciliationDenial<changedReconciliationActor)
    throw Error('changed reconciliation hash must run under harness identity before actor denial proof');
  const baseResumeHash=compact.indexOf("build_execution.sha256_json(:'resume_draft'::jsonb-'request_sha256')",changedReconciliationDenial);
  const driftResumeHarness=compact.indexOf("SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns drift resume hash')",baseResumeHash);
  const driftResumeHash=compact.indexOf("build_execution.sha256_json(jsonb_set(:'resume_payload'::jsonb,'{new_lock_claims}'",driftResumeHarness);
  const driftDenialActor=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored before drift denial')",driftResumeHash);
  const driftDenial=compact.indexOf("'case_id',:'drift_resume'),'new lock claims do not equal frozen recovery lock set'",driftDenialActor);
  if(baseResumeHash<changedReconciliationDenial || driftResumeHarness<baseResumeHash || driftResumeHash<driftResumeHarness || driftDenialActor<driftResumeHash || driftDenial<driftDenialActor)
    throw Error('drift resume hash must run under harness identity before actor denial proof');
  const lockDriftPrivateRead=compact.indexOf("NOT EXISTS(SELECT FROM build_execution.recovery_handoff_links WHERE recovery_case_id=:'case_id'),'lock-set drift blocks recovery resume'",driftDenial);
  const wrongRouteHandoffDraft=compact.indexOf("'successor_task_version',1,'receipt_sha256',repeat('2',64),'request_sha256','PENDING') wrong_route_handoff_draft",lockDriftPrivateRead);
  const wrongRouteHandoffHash=compact.indexOf("build_execution.sha256_json(:'wrong_route_handoff_draft'::jsonb-'request_sha256')",wrongRouteHandoffDraft);
  const wrongRouteHashHarness=compact.indexOf("SELECT pg_temp.assert_true(current_user<>'ctrl004_test_actor', 'harness identity owns wrong-route handoff hash')",wrongRouteHandoffHash);
  const wrongRouteHandoffActor=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; SELECT pg_temp.assert_true(current_user='ctrl004_test_actor', 'actor identity restored after lock-drift private evidence inspection')",wrongRouteHashHarness);
  const wrongRouteHandoffCall=compact.indexOf("'case_id',:'wrong_route_handoff'::jsonb),'recovery case is not ready for successor handoff'",wrongRouteHandoffActor);
  if(lockDriftPrivateRead<driftDenial || wrongRouteHandoffDraft<lockDriftPrivateRead || wrongRouteHandoffHash<wrongRouteHandoffDraft || wrongRouteHashHarness<wrongRouteHandoffHash || wrongRouteHandoffActor<wrongRouteHashHarness || wrongRouteHandoffCall<wrongRouteHandoffActor)
    throw Error('wrong-route handoff hash must run under harness identity before actor handoff denial proof');
  const concurrentReadback=compact.indexOf("record_action_target_readback(:'case_id','NOT_APPLIED',repeat('7',64), 'recovery-event:ctrl006-concurrent-readback')");
  const concurrentHashHarness=compact.indexOf("RESET SESSION AUTHORIZATION; DO $identity$ BEGIN IF current_user='ctrl004_test_actor' THEN RAISE EXCEPTION 'harness identity owns concurrent reconciliation hash' USING ERRCODE='42501'; END IF; END $identity$",concurrentReadback);
  const concurrentHash=compact.indexOf("build_execution.sha256_json(:'reconciliation_draft'::jsonb-'callback_request_sha256')",concurrentHashHarness);
  const concurrentActor=compact.indexOf("SET SESSION AUTHORIZATION ctrl004_test_actor; DO $identity$ BEGIN IF current_user<>'ctrl004_test_actor' THEN RAISE EXCEPTION 'actor identity restored before concurrent reconciliation mutation' USING ERRCODE='42501'; END IF; END $identity$",concurrentHash);
  const concurrentMutation=compact.indexOf("build_execution.reconcile_uncertain_action(:'case_id',:'reconciliation_payload'::jsonb) reconciliation_sha",concurrentActor);
  if(concurrentReadback<0 || concurrentHashHarness<concurrentReadback || concurrentHash<concurrentHashHarness || concurrentActor<concurrentHash || concurrentMutation<concurrentActor)
    throw Error('concurrent reconciliation hash must run under harness identity before actor mutation');
  let sessionIdentity='harness';
  for(const raw of live.replace(/\\gset\b/g,';').split(';')){
    const statement=raw.trim();
    const setAuthorization=statement.match(/^SET\s+SESSION\s+AUTHORIZATION\s+([a-z_][a-z0-9_]*)$/i);
    if(setAuthorization){sessionIdentity=setAuthorization[1].toLowerCase();continue;}
    if(/^RESET\s+SESSION\s+AUTHORIZATION$/i.test(statement)){sessionIdentity='harness';continue;}
    if(sessionIdentity!=='harness' && /\bbuild_execution\.(?:ctrl006_failure_fingerprint|ctrl006_case_request_sha|sha256_json)\s*\(/i.test(statement))
      throw Error(`private recovery identity derivation under restricted session identity: ${sessionIdentity}`);
    if(sessionIdentity!=='harness' && /\bFROM\s+build_execution\.(?:recovery_cases|recovery_events|action_reconciliations|recovery_handoff_links|successor_outbox_receipts)\b/i.test(statement))
      throw Error(`private recovery evidence read under restricted session identity: ${sessionIdentity}`);
  }
  if(/\bWHEN\s+OTHERS\b/i.test(live))throw Error('database tests cannot swallow unexpected failures');
  return true;
}

export function validateCatalogReadback(source){
  const live=uncomment(source);
  required(live,[
    "ns.nspname='build_execution'","relname IN ('recovery_cases','recovery_events','action_reconciliations','recovery_handoff_links')",
    "rolname='veroxa_execution_guardian'","relrowsecurity",
    "tgname='immutable_ctrl006_row'","has_schema_privilege('public','build_execution','USAGE')",
    "has_function_privilege('public','build_execution.open_recovery_case(jsonb)','EXECUTE')",
    "has_function_privilege('public','build_action.ctrl006_unsettled_request_target_sha(text,text,integer,text,text,text,text)','EXECUTE')",
    "has_function_privilege('public','build_execution.ctrl006_failure_fingerprint(jsonb)','EXECUTE')",
    "has_function_privilege('veroxa_action_actor','build_execution.recovery_case_ready(text)','EXECUTE')",
    "has_function_privilege('veroxa_action_attestor','build_execution.append_recovery_event(text,jsonb)','EXECUTE')",
    "has_function_privilege('veroxa_action_attestor','build_execution.record_action_target_readback(text,text,text,text)','EXECUTE')",
    "has_function_privilege('veroxa_execution_guardian','build_control.coordinator_dependency_sha256(text)','EXECUTE')",
    "has_function_privilege('veroxa_execution_guardian','build_control.canonical_lock_set(text[])','EXECUTE')",
    "has_function_privilege('veroxa_execution_guardian','build_control.lock_set_sha256(text[])','EXECUTE')",
    "('build_execution','record_action_target_readback')",
    "owner_name IS DISTINCT FROM 'veroxa_execution_guardian'",
    "expected exact 15 CTRL006 functions",
    "ctrl006_recovery_snapshot_source","ctrl006_forward_revision_source","ctrl006_unsettled_request_source",
    "security_barrier=true","prosecdef","proconfig","ctrl006-catalog-readback-ok"
  ],'catalog readback');
  return true;
}

export function validateRunner(source){
  const live=uncommentJs(source);
  required(live,[
    "CTRL006_DISPOSABLE_DATABASE!=='YES'","CTRL006_ISOLATED_CLUSTER!=='YES'",
    "u.pathname!=='/ctrl006_ci'","!['127.0.0.1','localhost','::1'].includes(u.hostname)",
    "assertSafeAuxiliaryTarget","process.env.PREDECESSOR_TEST_DATABASE_URL??''",
    "u.username!=='postgres'||u.password||u.pathname!=='/ctrl006_ci')throw Error('predecessor proof target",
    "u.hostname!==primary.hostname||!u.port||!primary.port||u.port===primary.port",
    "PSQLRC:'/dev/null'","statement_timeout=45000","lock_timeout=15000",
    "db/tests/ctrl006_absent.sql","db/bootstrap/bootstrap_ctrl006.psql",
    "db/tests/006_ctrl006.sql","db/tests/ctrl006_recovery_setup.sql",
    "db/tests/ctrl006_recovery_contender.sql","db/tests/ctrl006_recovery_verify.sql",
    "db/tests/ctrl006_catalog_readback.sql","db/tests/ctrl006_fingerprint.sql",
    "db/tests/001_ctrl001.sql","db/tests/002_ctrl002.sql","db/tests/003_ctrl003.sql","db/tests/004_ctrl004.sql","db/tests/005_ctrl005.sql",
    'successor-handoff','crash-boundaries','typed-holds','child-review','predecessor-runtime',
    "marker(ctrl006,'ctrl006-applied-settlement-ok')",
    "marker(ctrl006,'ctrl006-successor-handoff-ok')",
    "marker(ctrl006,'ctrl006-capacity-forward-recovery-ok')",
    "marker(ctrl006,'ctrl006-authority-forward-recovery-ok')",
    "marker(ctrl006,'ctrl006-child-review-ok')",
    "marker(psql(predecessorUrl,'db/tests/001_ctrl001.sql'),'ctrl001-sql-tests-ok')",
    "marker(psql(predecessorUrl,'db/tests/002_ctrl002.sql'),'ctrl002-sql-tests-ok')",
    "marker(psql(predecessorUrl,'db/tests/003_ctrl003.sql'),'ctrl003-sql-tests-ok')",
    "marker(psql(predecessorUrl,'db/tests/004_ctrl004.sql'),'ctrl004-adversarial-sql-ok')",
    "marker(psql(url,'db/tests/ctrl004_setup.sql'),'ctrl004-setup-ok')",
    "marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok')",
    "marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok')",
    "const ctrl006=psql(url,'db/tests/006_ctrl006.sql')",
    'ctrl006-runner-guard-ok','ctrl006-postgres-ok'
  ],'runner');
  const ordered=[
    "const predecessorUrl=assertSafeAuxiliaryTarget(process.env.PREDECESSOR_TEST_DATABASE_URL??'',url,process.env)",
    "psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl001.psql'","db/tests/001_ctrl001.sql",
    "psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl002.psql'","db/tests/002_ctrl002.sql",
    "psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl003.psql'","db/tests/003_ctrl003.sql",
    "psql(predecessorUrl,'db/bootstrap/bootstrap_ctrl004.psql'","marker(psql(predecessorUrl,'db/tests/ctrl004_setup.sql')","db/tests/004_ctrl004.sql",
    "psql(url,'db/bootstrap/bootstrap_ctrl001.psql'","psql(url,'db/bootstrap/bootstrap_ctrl002.psql'",
    "psql(url,'db/bootstrap/bootstrap_ctrl003.psql'","psql(url,'db/bootstrap/bootstrap_ctrl004.psql'",
    "psql(url,'db/bootstrap/bootstrap_ctrl005.psql'","marker(psql(url,'db/tests/ctrl004_setup.sql')",
    "marker(psql(url,'db/tests/005_ctrl005.sql'),'ctrl005-integration-sql-ok')",
    "marker(psql(url,'db/tests/005_ctrl005.sql',{ctrl005_race_fixture_only:'1'}),'ctrl005-race-fixture-ok')",
    "db/bootstrap/bootstrap_ctrl003_forward_recovery.psql","db/tests/ctrl006_absent.sql",
    "const failure=spawnSync","const ctrl006=psql(url,'db/tests/006_ctrl006.sql')"
  ];
  let prior=-1;
  for(const token of ordered){const at=live.indexOf(token);if(at<=prior)throw Error('runner predecessor/bootstrap order mismatch: '+token);prior=at;}
  if(/(?:docker|createdb|dropdb|pg_ctl|initdb)/i.test(live))throw Error('runner must not provision or destroy targets');
  if(/\bif\s*\(\s*(?:false|0)\s*\)|\b&&\s*false\b|\bAND\s+1\s*=\s*0\b/i.test(live))throw Error('runner contains disabled execution path');
  return true;
}

export function validateSource(root){
  const rows=inventory(root),admitted=new Set(ADMITTED_PATHS);
  if(admitted.size!==15)throw Error('admitted path set must contain exactly 15 unique paths');
  const additions=rows.filter(x=>admitted.has(x.path));
  const baseline=rows.filter(x=>!admitted.has(x.path));
  if(additions.length!==15||ADMITTED_PATHS.some(p=>!additions.some(x=>x.path===p)))throw Error('exact 15 additions required');
  if(rows.some(x=>x.path.startsWith('.github/workflows/')&&!baseline.some(b=>b.path===x.path&&b.sha256===x.sha256)))throw Error('workflow mutation forbidden');
  if(baseline.length!==BASELINE.files||baseline.reduce((n,x)=>n+x.bytes,0)!==BASELINE.bytes||manifest(baseline)!==BASELINE.manifest_sha256||identities(baseline)!==BASELINE.identity_sha256)
    throw Error('accepted CTRL003F baseline identity mismatch');
  if(additions.some(x=>x.mode!=='644'))throw Error('admitted source modes must be 0644');
  validateSql(fs.readFileSync(path.join(root,'db/migrations/006_build_control_recovery_reconciliation.sql'),'utf8'));
  validateBootstrap(fs.readFileSync(path.join(root,'db/bootstrap/bootstrap_ctrl006.psql'),'utf8'));
  validateDbTests([
    '006_ctrl006.sql','ctrl006_recovery_setup.sql','ctrl006_recovery_contender.sql','ctrl006_recovery_verify.sql'
  ].map(name=>fs.readFileSync(path.join(root,'db/tests',name),'utf8')).join('\n'));
  validateCatalogReadback(fs.readFileSync(path.join(root,'db/tests/ctrl006_catalog_readback.sql'),'utf8'));
  validateRunner(fs.readFileSync(path.join(root,'scripts/test-ctrl006-postgres.mjs'),'utf8'));
  const docs=fs.readFileSync(path.join(root,'docs/contracts/CTRL-006-recovery-reconciliation.md'),'utf8');
  required(docs,['RESUME_ORIGINAL_TASK','COMPLETE_SUCCESSOR_HANDOFF','typed hold','PostgreSQL 17'],'contract');
  const task=JSON.parse(fs.readFileSync(path.join(root,'docs/tasks/CTRL-006.json'),'utf8'));
  if(task.task_id!=='CTRL-006'||task.baseline?.commit!=='5a83ddb1587b2a8ab8233bff08eb4212413f8a89'||task.acceptance?.criteria_count!==16)throw Error('task record mismatch');
  return {rows,baseline,additions,candidate:{files:rows.length,bytes:rows.reduce((n,x)=>n+x.bytes,0),manifest_sha256:manifest(rows),identity_sha256:identities(rows)}};
}

export const validateMigration=validateSql;
export const validateFixture=fixtures=>validateDbTests(
  typeof fixtures==='string'?fixtures:Object.values(fixtures).join('\n')
);
