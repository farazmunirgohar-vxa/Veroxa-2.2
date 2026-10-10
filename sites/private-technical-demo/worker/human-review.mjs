// Synthetic-only human judgment. No restaurant truth, production Team, Ready or publication authority.
export function createHumanReview(h) {
 const {current,readPreview,hashBytes,canonical,digest,exact,sourceBound,fail,fixture,boundedBytes,checkSigned,signedRecord,snapshot}=h;
 const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
 const first=(db,sql,...args)=>stmt(db,sql,...args).first();
 const all=async(db,sql,...args)=>(await stmt(db,sql,...args).all()).results;
 const now=()=>Math.floor(Date.now()/1000);
 const actorFor=(owner,tenant)=>hashBytes('synthetic-human-reviewer/v1:'+owner+':'+tenant);
 const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
 const parseInput=raw=>{
  const i=snapshot(raw);exact(i,['binding','preview_id','expected_review_version','operation_id','decision','reason']);sourceBound(i.binding);
  if(typeof i.preview_id!=='string'||! /^[0-9a-f]{64}$/.test(i.preview_id)||typeof i.operation_id!=='string'||! /^[A-Za-z0-9._:-]{8,128}$/.test(i.operation_id)
   ||!Number.isSafeInteger(i.expected_review_version)||i.expected_review_version<0||i.expected_review_version>=Number.MAX_SAFE_INTEGER
   ||!['RETAIN_FOR_PREPARATION','REJECT_FOR_PREPARATION'].includes(i.decision))fail('malformed_request',400);
  if(typeof i.reason!=='string'||i.reason.length>128||/[\u0000-\u001f\u007f]/u.test(i.reason)||(i.decision==='REJECT_FOR_PREPARATION'&&!i.reason.trim()))fail('reason_required',400);
  return i;
 };
 function checkGrant(g,owner,binding,actor,at) {
  if(!g||g.owner_ref!==owner||g.tenant_id!==binding.tenant_id||g.session_id!==binding.session_id||g.actor_ref!==actor||g.actor_ref===owner
   ||!Number.isSafeInteger(g.revision)||g.revision<1||g.can_read!==1||g.can_retain!==1||g.can_reject!==1)fail('human_review_authority_denied',403);
  if(!Number.isSafeInteger(g.expires_at)||g.expires_at<=at)fail('human_review_authority_expired',403);
 }
 function checkRights(p,owner,binding,at) {
  if(!p||p.session_id!==binding.session_id||p.owner_ref!==owner||p.processing!==1||p.internal_review!==1||p.crop_resize!==1
   ||!Number.isSafeInteger(p.revision)||p.revision<1)fail('human_review_rights_denied',403);
  if(!Number.isSafeInteger(p.expires_at)||p.expires_at<=at)fail('human_review_rights_expired',403);
 }
 async function authorities(c,owner,binding) {
  const g=await first(c.db,'SELECT * FROM demo_human_review_grants WHERE session_id=? AND owner_ref=?',binding.session_id,owner);
  const p=await first(c.db,'SELECT * FROM demo_image_permissions WHERE session_id=? AND owner_ref=?',binding.session_id,owner);
  checkGrant(g,owner,binding,await actorFor(owner,binding.tenant_id),now());checkRights(p,owner,binding,now());return {g,p};
 }
 async function gate(env,owner,binding) {
  const c=await current(env,owner,binding);
  if(c.view.current_eligibility.state!=='VERIFIED')fail('current_verification_required');
  const {g,p}=await authorities(c,owner,binding),preview=await readPreview(env,owner,binding);
  const assessment=await first(c.db,'SELECT * FROM demo_image_assessments WHERE session_id=? AND owner_ref=?',binding.session_id,owner);
  const audit=await first(c.db,'SELECT * FROM demo_image_audit WHERE preview_id=?',preview.record.preview_id);
  const fresh=await authorities(c,owner,binding);
  if(canonical(g)!==canonical(fresh.g)||canonical(p)!==canonical(fresh.p))fail('human_review_authority_changed');
  if(!assessment||assessment.assessment_id!==preview.record.assessment_id||!audit)fail('human_review_evidence_changed');
  return {...c,g,p,preview,assessment,audit};
 }
 function stable(a,b) {
  if(a.row.binding!==b.row.binding||a.row.result!==b.row.result||a.row.session_record!==b.row.session_record
   ||canonical(a.records)!==canonical(b.records)||canonical(a.g)!==canonical(b.g)||canonical(a.p)!==canonical(b.p)
   ||canonical(a.preview.record)!==canonical(b.preview.record)||hex(a.preview.png)!==hex(b.preview.png)
   ||a.assessment.record!==b.assessment.record||a.audit.record!==b.audit.record)fail('human_review_evidence_changed');
 }
 const payloadFor=(owner,input)=>digest({owner,...input});
 function basis(c,input,payload,previous,at) {
  return {schema_version:'product.media/synthetic-human-review/v1',...input.binding,owner_ref:c.row.owner_ref,
   actor_kind:'synthetic_reviewer',actor_ref:c.g.actor_ref,action_grant_revision:c.g.revision,action_grant:c.g,
   object_id:c.records.original.object_id,original_ref_sha256:c.records.original.original_ref_sha256,
   original_sha256:c.records.original.content_sha256,storage_version:JSON.parse(c.row.result).r2_version,
   preview_id:c.preview.record.preview_id,preview_sha256:c.preview.record.content_sha256,preview_record:c.preview.record,
   assessment_id:c.preview.record.assessment_id,rules_sha256:c.preview.record.rules_sha256,
   rights_revision:c.p.revision,rights_evidence:c.p,expected_review_version:input.expected_review_version,version:input.expected_review_version+1,
   supersedes_decision_id:previous?.decision_id??null,operation_id:input.operation_id,payload_digest:payload,
   decision:input.decision,reason:input.reason,decided_at:at,intended_use:'synthetic_internal_preparation',
   restaurant_truth:'NOT_CONFIRMED',legal_rights:'NOT_DETERMINED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'};
 }
 const auditFor=d=>({schema_version:'product.media/synthetic-human-review-audit/v1',decision_id:d.decision_id,tenant_id:d.tenant_id,
  actor_ref:d.actor_ref,action_grant_revision:d.action_grant_revision,action:d.decision,payload_digest:d.payload_digest,
  preview_id:d.preview_id,original_ref_sha256:d.original_ref_sha256,version:d.version,supersedes_decision_id:d.supersedes_decision_id,at:d.decided_at});
 async function history(c,owner,binding) {
  const rows=await all(c.db,'SELECT * FROM demo_human_decisions WHERE session_id=? AND owner_ref=? ORDER BY version',binding.session_id,owner);
  const result=[];
  for(const row of rows) {
   const d=JSON.parse(row.record);await checkSigned(d,'decision_id');
   const i=parseInput({binding,preview_id:d.preview_id,expected_review_version:result.length,operation_id:d.operation_id,decision:d.decision,reason:d.reason});
   const actor=await actorFor(owner,binding.tenant_id);checkGrant(d.action_grant,owner,binding,actor,d.decided_at);checkRights(d.rights_evidence,owner,binding,d.decided_at);
   await checkSigned(d.preview_record,'preview_id');
   if(d.preview_record.preview_id!==d.preview_id||d.preview_record.source_sha256!==c.records.original.content_sha256
    ||Object.keys(binding).some(k=>d.preview_record[k]!==binding[k])||!Number.isSafeInteger(d.decided_at)||d.decided_at>now()
    ||row.version!==d.version||row.decision_id!==d.decision_id)fail('human_review_history_mismatch');
   const historical={...c,g:d.action_grant,p:d.rights_evidence,preview:{record:d.preview_record}};
   if(canonical(await signedRecord(basis(historical,i,await payloadFor(owner,i),result.at(-1),d.decided_at),'decision_id'))!==row.record)fail('human_review_history_mismatch');
   const audit=await first(c.db,'SELECT record FROM demo_human_audit WHERE decision_id=?',d.decision_id);
   const op=await first(c.db,'SELECT * FROM demo_human_operations WHERE owner_ref=? AND operation_id=?',owner,d.operation_id);
   if(!audit||audit.record!==canonical(auditFor(d))||!op||op.decision_id!==d.decision_id||op.payload_digest!==d.payload_digest||op.result!==canonical({decision:d}))fail('human_review_history_mismatch');
   result.push(d);
  }
  return result;
 }
 async function humanReview(env,owner,binding) {
  sourceBound(binding);const c=await current(env,owner,binding);
  let live=null,eligibility={state:'ELIGIBLE',code:null};
  try{live=await gate(env,owner,binding)}catch(error){eligibility={state:'BLOCKED',code:error.code??'human_review_unavailable'}}
  // Read the decision chain after slow object checks so a superseding rejection is not hidden.
  const decisions=await history(c,owner,binding),latest=decisions.at(-1)??null;
  if(live)try{
   const final=await authorities(live,owner,binding);
   if(canonical(final.g)!==canonical(live.g)||canonical(final.p)!==canonical(live.p))fail('human_review_authority_changed');
  }catch(error){live=null;eligibility={state:'BLOCKED',code:error.code??'human_review_unavailable'}}
  const matches=live&&latest?.preview_id===live.preview.record.preview_id&&latest?.preview_sha256===live.preview.record.content_sha256
   &&latest?.original_sha256===live.records.original.content_sha256&&canonical(latest?.action_grant)===canonical(live.g)&&canonical(latest?.rights_evidence)===canonical(live.p);
  const human_status=latest?(!live||!matches?'REVIEW_INVALIDATED':latest.decision==='RETAIN_FOR_PREPARATION'?'RETAINED_FOR_PREPARATION':'REJECTED_FOR_PREPARATION')
   :live?'AWAITING_REVIEW':'REVIEW_BLOCKED';
  return {binding,technical_status:c.view.technical_status,technical_verification:c.view.current_eligibility,current_eligibility:eligibility,
   human_status,current_acceptance:human_status==='RETAINED_FOR_PREPARATION',review_version:latest?.version??0,latest_decision:latest,history:decisions,preview:live?.preview.record??null,original:c.records.original,
   authority:live?{actor_ref:live.g.actor_ref,revision:live.g.revision,kind:'synthetic_reviewer'}:null,
   restaurant_truth:'NOT_CONFIRMED',legal_rights:'NOT_DETERMINED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'};
 }
 function commitGuard(c,input,decisions,token) {
  const previous=decisions.at(-1)??null;
  const conditions=[`EXISTS(SELECT 1 FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED' AND version=2 AND binding=? AND result=? AND session_record=?)`,
   `EXISTS(SELECT 1 FROM demo_image_permissions WHERE session_id=? AND owner_ref=? AND revision=? AND processing=1 AND internal_review=1 AND crop_resize=1 AND expires_at=? AND expires_at>unixepoch())`,
   `EXISTS(SELECT 1 FROM demo_human_review_grants WHERE session_id=? AND owner_ref=? AND tenant_id=? AND actor_ref=? AND revision=? AND can_read=1 AND can_retain=1 AND can_reject=1 AND expires_at=? AND expires_at>unixepoch())`,
   `(SELECT count(*) FROM demo_records WHERE session_id=?)=7`,
   ...Object.keys(c.records).map(()=>`EXISTS(SELECT 1 FROM demo_records WHERE session_id=? AND kind=? AND record=?)`),
   `EXISTS(SELECT 1 FROM demo_image_previews WHERE session_id=? AND owner_ref=? AND preview_id=? AND record=? AND hex(png)=?)`,
   `EXISTS(SELECT 1 FROM demo_image_assessments WHERE session_id=? AND owner_ref=? AND assessment_id=? AND record=?)`,
   `EXISTS(SELECT 1 FROM demo_image_audit WHERE preview_id=? AND record=?)`,
   `(SELECT count(*) FROM demo_human_decisions WHERE session_id=?)=?`,
   `COALESCE((SELECT max(version) FROM demo_human_decisions WHERE session_id=?),0)=?`,
   `NOT EXISTS(SELECT 1 FROM demo_human_operations WHERE owner_ref=? AND operation_id=?)`];
  const args=[c.row.session_id,c.row.owner_ref,c.row.binding,c.row.result,c.row.session_record,
   c.p.session_id,c.p.owner_ref,c.p.revision,c.p.expires_at,
   c.g.session_id,c.g.owner_ref,c.g.tenant_id,c.g.actor_ref,c.g.revision,c.g.expires_at,c.row.session_id,
   ...Object.entries(c.records).flatMap(([kind,record])=>[c.row.session_id,kind,canonical(record)]),
   c.row.session_id,c.row.owner_ref,c.preview.record.preview_id,canonical(c.preview.record),hex(c.preview.png),
   c.row.session_id,c.row.owner_ref,c.assessment.assessment_id,c.assessment.record,c.preview.record.preview_id,c.audit.record,
   c.row.session_id,input.expected_review_version,c.row.session_id,input.expected_review_version,c.row.owner_ref,input.operation_id];
  if(previous){conditions.push('EXISTS(SELECT 1 FROM demo_human_decisions WHERE decision_id=? AND session_id=? AND version=? AND record=?)');args.push(previous.decision_id,c.row.session_id,previous.version,canonical(previous));}
  // Bind the complete validated history, including each audit and exact retry result.
  // One JSON parameter avoids an unbounded number of SQLite bind variables.
  conditions.push(`NOT EXISTS(SELECT 1 FROM json_each(?) e WHERE NOT EXISTS(
   SELECT 1 FROM demo_human_decisions d JOIN demo_human_audit a ON a.decision_id=d.decision_id
   JOIN demo_human_operations o ON o.decision_id=d.decision_id
   WHERE d.session_id=? AND d.owner_ref=? AND d.decision_id=json_extract(e.value,'$.id')
   AND d.record=json_extract(e.value,'$.record') AND a.record=json_extract(e.value,'$.audit')
   AND o.owner_ref=d.owner_ref AND o.operation_id=json_extract(e.value,'$.operation')
   AND o.payload_digest=json_extract(e.value,'$.payload') AND o.result=json_extract(e.value,'$.result')))`);
  args.push(JSON.stringify(decisions.map(d=>({id:d.decision_id,record:canonical(d),audit:canonical(auditFor(d)),operation:d.operation_id,payload:d.payload_digest,result:canonical({decision:d})}))),c.row.session_id,c.row.owner_ref);
  return stmt(c.db,`INSERT INTO demo_guards(token,ok) SELECT ?,CASE WHEN (${conditions.join(' AND ')}) THEN 1 ELSE 0 END`,token,...args);
 }
 async function decideHuman(env,owner,raw) {
  const input=parseInput(raw),c=await current(env,owner,input.binding),payload=await payloadFor(owner,input);
  async function replay(){
   const op=await first(c.db,'SELECT * FROM demo_human_operations WHERE owner_ref=? AND operation_id=?',owner,input.operation_id);
   if(!op)return null;if(op.payload_digest!==payload)fail('replay_conflict');
   const fresh=await current(env,owner,input.binding),records=await history(fresh,owner,input.binding),d=records.find(x=>x.decision_id===op.decision_id);
   if(!d)fail('human_review_history_mismatch');
   // This is the original historical result, never a promise of current eligibility.
   return {...JSON.parse(op.result),idempotent:true};
  }
  const prior=await replay();if(prior)return prior;
  const before=await gate(env,owner,input.binding),decisions=await history(before,owner,input.binding),previous=decisions.at(-1)??null;
  if(input.expected_review_version!==decisions.length)fail('stale_human_review');
  if(input.preview_id!==before.preview.record.preview_id)fail('stale_human_preview');
  const fresh=await gate(env,owner,input.binding);stable(before,fresh);
  const decision=await signedRecord(basis(fresh,input,payload,previous,now()),'decision_id');
  // Re-read actual R2 bytes and every D1 evidence/authority immediately before the guarded commit.
  const final=await gate(env,owner,input.binding);stable(fresh,final);
  const token=crypto.randomUUID();
  try{await c.db.batch([commitGuard(final,input,decisions,token),
   stmt(c.db,'INSERT INTO demo_human_decisions(decision_id,owner_ref,session_id,version,record) VALUES(?,?,?,?,?)',decision.decision_id,owner,input.binding.session_id,decision.version,canonical(decision)),
   stmt(c.db,'INSERT INTO demo_human_audit(decision_id,record) VALUES(?,?)',decision.decision_id,canonical(auditFor(decision))),
   stmt(c.db,'INSERT INTO demo_human_operations(owner_ref,operation_id,payload_digest,decision_id,result) VALUES(?,?,?,?,?)',owner,input.operation_id,payload,decision.decision_id,canonical({decision})),
   stmt(c.db,'DELETE FROM demo_guards WHERE token=?',token)]);
  }catch{
   const recovered=await replay();if(recovered)return recovered;
   const after=await gate(env,owner,input.binding);stable(final,after);
   if((await history(after,owner,input.binding)).length!==input.expected_review_version)fail('stale_human_review');
   fail('human_review_outcome_unconfirmed_retry_same_operation',503);
  }
  // Return only immutable historical judgment. UI obtains fresh eligibility separately.
  return {decision,idempotent:false};
 }
 async function readOriginal(env,owner,binding) {
  const c=await gate(env,owner,binding),f=fixture(c.row.fixture_id),source=await env.BUCKET.get(c.row.r2_key);
  if(!source?.body||source.size!==c.records.original.byte_length||source.version!==JSON.parse(c.row.result).r2_version||source.httpMetadata?.contentType!==f.media_type)fail('original_unavailable');
  const bytes=await boundedBytes(source.body);
  if(bytes.length!==c.records.original.byte_length||await hashBytes(bytes)!==c.records.original.content_sha256)fail('original_unavailable');
  const after=await gate(env,owner,binding);stable(c,after);return {bytes,media_type:f.media_type,record:c.records.original};
 }
 return {humanReview,decideHuman,readOriginal,actorFor};
}
