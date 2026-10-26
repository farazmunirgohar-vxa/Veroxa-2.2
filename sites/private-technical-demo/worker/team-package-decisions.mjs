import {isTeamPackageService} from './team-package.mjs';
import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {DECISION_LIMITS as L,DECISION_SCHEMA,REVIEW_KIND,LABELS,command,query,target,decision,canonical,same} from './team-package-decision-contract.mjs';
const a=createAttachmentTools(),services=new WeakSet();
export const isTeamPackageDecisionService=value=>services.has(value);
const fail=(kind,status=503)=>{throw Object.assign(Error('team_decision_'+kind),{code:'team_decision_'+kind,status});};
const conflict=()=>{throw Object.assign(Error('team_decision_conflict'),{code:'team_decision_conflict',status:409,proven:true});};
const fields=['decision_id','tenant_id','owner_ref','team_ref','target_sha256','request_id','request_version','receipt_id','version','operation_id','command_json','record','saved_at','previous_decision_id'];
const historySQL=`SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=524288 THEN snapshot ELSE NULL END snapshot FROM (SELECT json_group_array(json_object(${fields.flatMap(k=>["'"+k+"'",k]).join(',')})) snapshot FROM (SELECT * FROM team_package_decisions WHERE tenant_id=?1 AND owner_ref=?2 AND target_sha256=?3 ORDER BY version LIMIT 65))`;
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value)))),n=>n.toString(16).padStart(2,'0')).join('');
export function createTeamPackageDecisionService({environment,packageReader,resolveDecisionScope,now=Date.now}={}){
 function expiry(grant){const at=now();a.integer(at);if(grant.expires_at*1000<=at)fail('denied',403);}
 async function scope(team,q,action,previous=null){
  try{
   a.hash(team);
   if(!isTeamPackageService(packageReader)||typeof resolveDecisionScope!=='function'||typeof now!=='function')fail('denied',403);
   const g=await resolveDecisionScope(Object.freeze({team_ref:team,request_id:q.request_id,receipt_id:q.receipt_id}));
   a.exact(g,['kind','team_ref','tenant_id','owner_ref','request_id','receipt_id','target_sha256','actions','status','expires_at']);
   if(g.kind!=='synthetic_team_technical_reviewer'||g.status!=='active'||g.team_ref!==team||a.hash(g.owner_ref)===team
    ||g.request_id!==q.request_id||g.receipt_id!==q.receipt_id||!Array.isArray(g.actions)||new Set(g.actions).size!==g.actions.length
    ||g.actions.some(x=>!['technical-review:read','technical-review:write'].includes(x))||!g.actions.includes(action)||(action==='technical-review:write'&&!g.actions.includes('technical-review:read')))fail('denied',403);
   a.tenant(g.tenant_id);a.hash(g.target_sha256);a.integer(g.expires_at);
   const result=JSON.parse(canonical(g));if(previous&&!same(result,previous))fail('denied',403);expiry(result);return result;
  }catch{fail('denied',403);}
 }
 function database(){try{const db=environment.DB.withSession('first-primary');if(typeof db.prepare!=='function'||typeof db.batch!=='function')fail('denied',403);return db;}catch{fail('denied',403);}}
 async function observed(team,q,g){
  const p=await packageReader.read(team,{request_id:q.request_id});
  if(p.scope.tenant_id!==g.tenant_id||p.scope.owner_ref!==g.owner_ref)fail('denied',403);
  const item=p.attachments.find(x=>x.receipt.receipt_id===q.receipt_id);if(!item)fail('not_found',404);
  const t=target({request_id:q.request_id,request_version:item.receipt.command.request_version,request_record_sha256:item.request_record_sha256,
   receipt_id:q.receipt_id,receipt_record_sha256:await digest(item.receipt),original_ref_sha256:item.receipt.command.original_ref_sha256,preview_id:item.receipt.command.preview_id});
  const hash=await digest({tenant_id:g.tenant_id,owner_ref:g.owner_ref,target:t});if(hash!==g.target_sha256)fail('denied',403);
  return {p,item,target:t,hash};
 }
 async function history(db,g,t){
  const row=await db.prepare(historySQL).bind(g.tenant_id,g.owner_ref,g.target_sha256).first();
  if(typeof row?.snapshot!=='string'||new TextEncoder().encode(row.snapshot).length>L.history_bytes)fail('unavailable');
  const rows=JSON.parse(row.snapshot);if(!Array.isArray(rows)||rows.length>L.history_records)fail('unavailable');
  let previous=null;const ids=new Set(),ops=new Set(),result=[];
  for(const raw of rows){
   a.exact(raw,fields);const r=decision(JSON.parse(raw.record)),c=command(JSON.parse(raw.command_json));
   if(raw.record!==canonical(r)||raw.command_json!==canonical(c)||!same(r.command,c)||!same(c.target,t)||r.target_sha256!==g.target_sha256
    ||r.tenant_id!==g.tenant_id||r.owner_ref!==g.owner_ref||r.team_ref===g.owner_ref||r.version!==result.length+1
    ||r.previous_decision_id!==(previous?.decision_id??null)||r.saved_at<(previous?.saved_at??0)
    ||ids.has(r.decision_id)||ops.has(r.team_ref+':'+c.operation_id)
    ||['decision_id','tenant_id','owner_ref','team_ref','target_sha256','version','saved_at','previous_decision_id'].some(k=>raw[k]!==r[k])
    ||raw.request_id!==t.request_id||raw.request_version!==t.request_version||raw.receipt_id!==t.receipt_id||raw.operation_id!==c.operation_id)fail('unavailable');
   ids.add(r.decision_id);ops.add(r.team_ref+':'+c.operation_id);result.push(r);previous=r;
  }
  return result;
 }
 async function read(team,input){
  let q;try{q=query(input);}catch{fail('malformed',400);}
  const g=await scope(team,q,'technical-review:read'),db=database();
  try{
   const o=await observed(team,q,g),items=await history(db,g,o.target);
   const fresh=await observed(team,q,g);if(!same(fresh.p,o.p))fail('conflict',409);
   await scope(team,q,'technical-review:read',g);
   return {schema_version:DECISION_SCHEMA,synthetic:true,review_kind:REVIEW_KIND,scope:{tenant_id:g.tenant_id,owner_ref:g.owner_ref},target:o.target,target_sha256:o.hash,
    target_state:o.item.state,history:items,operation:q.operation_id===null?null:items.find(r=>r.team_ref===team&&r.command.operation_id===q.operation_id)??null,...LABELS};
  }catch(e){if(/^team_decision_(denied|not_found|unavailable|conflict)$/.test(e?.code))throw e;fail('unavailable');}
 }
 async function save(team,input){
  let c;try{c=command(input);}catch{fail('malformed',400);}
  const q={request_id:c.target.request_id,receipt_id:c.target.receipt_id,operation_id:c.operation_id};
  const g=await scope(team,q,'technical-review:write'),db=database();let attempted=false;
  try{
   const o=await observed(team,q,g);if(!same(c.target,o.target))fail('conflict',409);
   const items=await history(db,g,o.target),found=items.find(r=>r.team_ref===team&&r.command.operation_id===c.operation_id);
   const operation=await db.prepare('SELECT target_sha256,command_json FROM team_package_decisions WHERE tenant_id=? AND owner_ref=? AND team_ref=? AND operation_id=?').bind(g.tenant_id,g.owner_ref,team,c.operation_id).first();
   if(operation&&(!found||operation.target_sha256!==g.target_sha256||operation.command_json!==canonical(c)))fail('conflict',409);
   if(found){if(!same(found.command,c))fail('conflict',409);await scope(team,q,'technical-review:write',g);return {...await read(team,q),outcome:'already_recorded'};}
   if(o.item.state!=='CURRENT_VERSION'||c.expected_version!==items.length)fail('conflict',409);
   if(items.length>=L.history_records)fail('limit',409);
   const versionRow=await db.prepare('SELECT record FROM owner_setup_versions WHERE request_id=? AND version=?').bind(q.request_id,c.target.request_version).first();
   const receiptRow=await db.prepare('SELECT record FROM owner_media_attachments WHERE receipt_id=? AND tenant_id=? AND owner_ref=?').bind(q.receipt_id,g.tenant_id,g.owner_ref).first();
   if(!versionRow||!receiptRow||!same(JSON.parse(versionRow.record),o.item.request_version_record)||!same(JSON.parse(receiptRow.record),o.item.receipt))fail('conflict',409);
   const record=decision({schema_version:DECISION_SCHEMA,decision_id:crypto.randomUUID(),tenant_id:g.tenant_id,owner_ref:g.owner_ref,team_ref:team,target_sha256:g.target_sha256,
    version:items.length+1,previous_decision_id:items.at(-1)?.decision_id??null,saved_at:now(),command:c,...LABELS});
   const values=[record.decision_id,g.tenant_id,g.owner_ref,team,g.target_sha256,q.request_id,c.target.request_version,q.receipt_id,record.version,c.operation_id,canonical(c),canonical(record),record.saved_at,record.previous_decision_id];
   const stmt=db.prepare(`INSERT INTO team_package_decisions (${fields.join(',')}) SELECT ${fields.map(()=>'?').join(',')} WHERE EXISTS(SELECT 1 FROM owner_setup_versions WHERE request_id=? AND version=? AND record=?) AND EXISTS(SELECT 1 FROM owner_media_attachments WHERE receipt_id=? AND record=?)`)
    .bind(...values,q.request_id,c.target.request_version,versionRow.record,q.receipt_id,receiptRow.record);
   await scope(team,q,'technical-review:write',g);expiry(g);attempted=true;
   let batchError=null;try{await db.batch([stmt]);}catch(error){batchError=error;}
   await scope(team,q,'technical-review:write',g);
   const result=await read(team,q);
   if(result.operation){if(!same(result.operation.command,c))conflict();return {...result,outcome:batchError?'reconciled':'recorded'};}
   if(result.history.length!==c.expected_version||result.target_state!=='CURRENT_VERSION')conflict();
   if(batchError)fail('unconfirmed');fail('conflict',409);
  }catch(e){
   if((!attempted&&/^team_decision_(conflict|limit|malformed)$/.test(e?.code))||(attempted&&e?.proven===true))throw e;
   if(!attempted&&/^team_decision_(denied|not_found)$/.test(e?.code))throw e;
   fail(attempted?'unconfirmed':'unavailable');
  }
 }
 const service=Object.freeze({read,save});services.add(service);return service;
}
