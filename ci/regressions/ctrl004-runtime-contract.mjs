import {createHash} from 'node:crypto';
export const SOURCE_COMMIT='f6ef6f09f76fc6a519ac30f6d774043c0887d4de';
export const IMAGE='postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const REPOSITORY='farazmunirgohar-vxa/Veroxa-2.2';
export const REPOSITORY_ID=1353041974;
export const FOUNDER_ID=287048686;
export const CONNECTOR_APP_ID=1144995;
export const CONNECTOR_APP_SLUG='chatgpt-codex-connector';
export const CONSUMED_AUTHORIZATION_ID='VXA-AUTH-CTRL004-RUNTIME-20260913-004';
export const CONSUMED_COMMAND_ID='VXA-CMD-CTRL004-RUNTIME-20260913-004';
export const MAX_PAGES=10;
export const MAX_READS=2000;
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
// Parse aligned psql output without changing saved bytes or digest identity.
export function parseCtrl004Fingerprint(stdout){
 if(typeof stdout!=='string'||/\r(?!\n)/.test(stdout))throw Error('fingerprint output requires text with LF or CRLF lines');
 // Denial-only scan: fragmented marker names cannot hide beside a valid line.
 // Whitespace removal never supplies an accepted value or alters captured stdout.
 const fragments=stdout.replace(/\s/g,'').toLowerCase().match(/ctrl004-fingerprint/g);
 if(fragments?.length!==1)throw Error('one exact fingerprint required');
 const candidates=stdout.split(/\r?\n/).filter(line=>line.toLowerCase().includes('ctrl004-fingerprint'));
 if(candidates.length!==1)throw Error('one exact fingerprint required');
 const line=candidates[0],match=/^[ \t]*(ctrl004-fingerprint:[a-f0-9]{64})[ \t]*$/.exec(line);
 if(!match||match[0]!==line)throw Error('one exact fingerprint required');
 return match[1];
}
export function parseCtrl004FingerprintEvidence(stdout){
 const marker=parseCtrl004Fingerprint(stdout);
 const lines=stdout.split(/\r?\n/),componentLines=lines.filter(line=>line.includes('ctrl004-components:'));
 if(componentLines.length!==1)throw Error('one exact canonical component payload required');
 const match=/^[ \t]*ctrl004-components:(\{.*\})[ \t]*$/.exec(componentLines[0]);
 if(!match||match[0]!==componentLines[0]||Buffer.byteLength(match[1])>262144)throw Error('invalid or oversized canonical component payload');
 let payload;try{payload=JSON.parse(match[1]);}catch{throw Error('canonical component payload JSON');}
 if(!payload||Array.isArray(payload)||typeof payload!=='object'||sha(match[1])!==marker.slice('ctrl004-fingerprint:'.length))throw Error('canonical component payload digest mismatch');
 return {marker,digest:marker.slice('ctrl004-fingerprint:'.length),payload,payload_text:match[1],bytes:Buffer.byteLength(match[1])};
}
export function compareCtrl004FingerprintEvidence(before,after,maxDifferences=512){
 if(!Number.isSafeInteger(maxDifferences)||maxDifferences<1||maxDifferences>4096)throw Error('invalid fingerprint difference bound');
 const differences=[],escape=x=>String(x).replaceAll('~','~0').replaceAll('/','~1');
 const walk=(a,b,path,aPresent=true,bPresent=true)=>{
  if(differences.length>maxDifferences)return;
  if(aPresent&&bPresent&&canonical(a)===canonical(b))return;
  if(aPresent&&bPresent&&a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)){
   const keys=Array.isArray(a)?Array.from({length:Math.max(a.length,b.length)},(_,i)=>i):[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
   for(const key of keys)walk(a[key],b[key],path+'/'+escape(key),Object.hasOwn(a,key),Object.hasOwn(b,key));
   return;
  }
  differences.push({path,old:{present:aPresent,...(aPresent?{value:a}:{})},new:{present:bPresent,...(bPresent?{value:b}:{})}});
 };
 walk(before.payload,after.payload,'');
 const overflow=differences.length>maxDifferences;
 return {schema:'CTRL004-FINGERPRINT-COMPARISON/v2',before_digest:before.digest,after_digest:after.digest,equal:before.digest===after.digest,complete:!overflow,overflow,overflow_at_least:overflow?maxDifferences+1:0,differences:differences.slice(0,maxDifferences)};
}
export function strictJSON(raw){const x=JSON.parse(raw);if(canonical(x)!==raw)throw Error('noncanonical or duplicate-key JSON');return x;}
export function exact(x,keys){if(!x||Array.isArray(x)||typeof x!=='object'||Object.keys(x).sort().join('\0')!==[...keys].sort().join('\0'))throw Error('closed schema mismatch');}
export const GRANT_KEYS=['schema','authorization_id','version','command_id','predecessor_authorization_id','predecessor_command_id','repository','repository_id','pr','head','tree','activation_parent','source_commit','source_tree','source_manifest_sha256','workflow_sha256','activation_review_id','activation_review_comment_id','activation_review_body_sha256','base_ref','base_sha','head_ref','event','run_attempt','admitted_at','expires_at','max_job_ms','max_command_ms','max_github_reads','sql_allowed','hosted_invocations','external_spend_usd','postgres_image','node_version','status'];
export const ACTIVATION_REVIEW_KEYS=['schema','review_id','reviewer_context_id','reviewer_role','implementation_owner_state','runtime_state','authorization_id','command_id','predecessor_authorization_id','predecessor_command_id','repository','repository_id','pr','activation_commit','activation_tree','activation_parent','workflow_sha256','source_commit','source_tree','source_manifest_sha256','scope','verdict','status','task_state_claim'];
// Runtime grants use whole seconds or exact milliseconds, never Date.parse coercion.
// UTC years 0001..9999 are finite, exactly representable Date milliseconds.
export function parseGrantUtcTimestamp(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)||value.startsWith('0000-'))throw Error('runtime grant timestamp requires UTC seconds or exactly three fractional digits, years 0001..9999');
 const milliseconds=Date.parse(value),roundTrip=value.length===20?value.slice(0,-1)+'.000Z':value;
 if(!Number.isSafeInteger(milliseconds)||new Date(milliseconds).toISOString()!==roundTrip)throw Error('runtime grant timestamp has invalid calendar or range');
 return milliseconds;
}
export function validateGrant(g,event,env,now=Date.now()){
 exact(g,GRANT_KEYS);
 if(g.schema!=='CTRL004-RUNTIME-GRANT/v2'||g.sql_allowed!==true||g.status!=='active'||g.authorization_id!==env.CTRL004_AUTHORIZATION_ID||!/^VXA-AUTH-CTRL004-RUNTIME-[A-Z0-9-]+$/.test(g.authorization_id)||g.version!==2||!/^VXA-CMD-CTRL004-RUNTIME-[A-Z0-9-]+$/.test(g.command_id))throw Error('no exact runtime authority');
 if(g.predecessor_authorization_id!==CONSUMED_AUTHORIZATION_ID||g.predecessor_command_id!==CONSUMED_COMMAND_ID||g.authorization_id===CONSUMED_AUTHORIZATION_ID||g.command_id===CONSUMED_COMMAND_ID)throw Error('consumed runtime authority or predecessor binding');
 const pr=event?.pull_request;
 if(g.repository!==REPOSITORY||g.repository_id!==REPOSITORY_ID||env.GITHUB_REPOSITORY!==REPOSITORY||event.repository?.id!==REPOSITORY_ID||event.repository?.full_name!==REPOSITORY||!pr||pr.number!==g.pr||!Number.isSafeInteger(g.pr)||g.pr<=5||pr.state!=='open'||pr.draft!==true||pr.head?.repo?.id!==REPOSITORY_ID||pr.base?.repo?.id!==REPOSITORY_ID||pr.head.repo.full_name!==REPOSITORY||pr.base.repo.full_name!==REPOSITORY)throw Error('repository/PR identity mismatch');
 if(g.event!=='synchronize'||event.action!=='synchronize'||env.GITHUB_EVENT_NAME!=='pull_request'||g.run_attempt!==1||env.GITHUB_RUN_ATTEMPT!=='1'||pr.head.sha!==g.head||event.after!==g.head||env.EXPECTED_HEAD_SHA!==g.head||pr.base.sha!==g.base_sha||pr.base.ref!==g.base_ref||pr.head.ref!==g.head_ref||g.base_ref!=='fix/ctrl003-r1-manual-runtime-20260909'||g.base_sha!==SOURCE_COMMIT)throw Error('event/source identity mismatch');
 for(const k of ['head','tree','activation_parent','source_commit','source_tree'])if(!/^[0-9a-f]{40}$/.test(g[k]))throw Error('invalid source identity');
 if(g.activation_parent!==g.source_commit)throw Error('activation parent must be exact audited source');
 for(const k of ['source_manifest_sha256','workflow_sha256','activation_review_body_sha256'])if(!/^[0-9a-f]{64}$/.test(g[k]))throw Error('invalid source or review digest');
 if(!/^VXA-REVIEW-CTRL004-ACTIVATION-[A-Z0-9-]+$/.test(g.activation_review_id)||!Number.isSafeInteger(g.activation_review_comment_id)||g.activation_review_comment_id<=0)throw Error('invalid activation review binding');
 const start=parseGrantUtcTimestamp(g.admitted_at),end=parseGrantUtcTimestamp(g.expires_at);
 if(!Number.isSafeInteger(now))throw Error('runtime comparison clock must be finite integer milliseconds');
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||now<start||now>=end)throw Error('runtime grant expired or not yet active');
 if(g.hosted_invocations!==1||g.external_spend_usd!==0||g.postgres_image!==IMAGE||g.node_version!=='24.19.0'||!Number.isSafeInteger(g.max_job_ms)||g.max_job_ms<180000||g.max_job_ms>1200000||!Number.isSafeInteger(g.max_command_ms)||g.max_command_ms<1000||g.max_command_ms>180000||!Number.isSafeInteger(g.max_github_reads)||g.max_github_reads<1||g.max_github_reads>MAX_READS)throw Error('runtime resource/pin mismatch');
 return g;
}
function validateCommentEnvelope(c,event,now,label){
 if(!Number.isSafeInteger(c.id)||c.id<=0||c.user?.id!==FOUNDER_ID||c.user?.login!=='farazmunirgohar-vxa'||c.author_association!=='OWNER'||c.performed_via_github_app?.id!==CONNECTOR_APP_ID||c.performed_via_github_app?.slug!==CONNECTOR_APP_SLUG)throw Error(label+' author/connector mismatch');
 const created=parseGrantUtcTimestamp(c.created_at);
 if(c.created_at!==c.updated_at||created>now)throw Error(label+' comment edited or future-dated');
 if(c.html_url!==`https://github.com/${REPOSITORY}/issues/${event.pull_request.number}#issuecomment-${c.id}`&&c.html_url!==`https://github.com/${REPOSITORY}/pull/${event.pull_request.number}#issuecomment-${c.id}`)throw Error(label+' comment target mismatch');
 return created;
}
export function validateActivationReview(review,comment,grant,event,now=Date.now()){
 exact(review,ACTIVATION_REVIEW_KEYS);
 const created=validateCommentEnvelope(comment,event,now,'activation review');
 if(review.schema!=='CTRL004-ACTIVATION-REVIEW/v1'||review.review_id!==grant.activation_review_id||!/^root\/ctrl004_[a-z0-9_]+_review$/.test(review.reviewer_context_id)||review.reviewer_role!=='FRESH_INDEPENDENT_ACTIVATION_REVIEWER'||review.implementation_owner_state!=='RELEASED'||review.runtime_state!=='NOT_DISPATCHED'||review.authorization_id!==grant.authorization_id||review.command_id!==grant.command_id||review.predecessor_authorization_id!==CONSUMED_AUTHORIZATION_ID||review.predecessor_command_id!==CONSUMED_COMMAND_ID||review.predecessor_authorization_id!==grant.predecessor_authorization_id||review.predecessor_command_id!==grant.predecessor_command_id||comment.id!==grant.activation_review_comment_id||sha(comment.body)!==grant.activation_review_body_sha256||review.repository!==REPOSITORY||review.repository_id!==REPOSITORY_ID||review.pr!==grant.pr||review.activation_commit!==grant.head||review.activation_tree!==grant.tree||review.activation_parent!==grant.activation_parent||review.workflow_sha256!==grant.workflow_sha256||review.source_commit!==grant.source_commit||review.source_tree!==grant.source_tree||review.source_manifest_sha256!==grant.source_manifest_sha256||review.scope!=='EXACT_ACTIVATION'||review.verdict!=='PASS'||review.status!=='FINAL'||review.task_state_claim!=='NONE')throw Error('activation review is not an exact final independent PASS');
 return created;
}
export function selectAuthority(pages,event,env,now=Date.now()){
 if(!Array.isArray(pages)||pages.length<1||pages.length>MAX_PAGES||pages.some(p=>!Array.isArray(p)||p.length>100)||pages.slice(0,-1).some(p=>p.length!==100)||pages.at(-1).length===100)throw Error('incomplete bounded comment pagination');
 const ids=new Set(),records=[],malformed=[];
 for(const c of pages.flat()){
  if(!Number.isSafeInteger(c.id)||ids.has(c.id))throw Error('invalid/duplicate comment identity');ids.add(c.id);
  if(c.user?.id!==FOUNDER_ID||c.user?.login!=='farazmunirgohar-vxa')continue;
  let p;try{p=strictJSON(c.body);}catch{if(typeof c.body==='string'&&c.body.includes(env.CTRL004_AUTHORIZATION_ID))throw Error('malformed authority record');malformed.push(c);continue;}
  records.push({comment:c,body:p});
 }
 const grants=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&x.body.schema==='CTRL004-RUNTIME-GRANT/v2').map(x=>({comment:x.comment,grant:x.body}));
 const revocations=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&x.body.schema==='CTRL004-RUNTIME-REVOCATION/v2');
 const activationReviews=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&x.body.schema==='CTRL004-ACTIVATION-REVIEW/v1');
 const unknown=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&!['CTRL004-RUNTIME-GRANT/v2','CTRL004-RUNTIME-REVOCATION/v2','CTRL004-ACTIVATION-REVIEW/v1'].includes(x.body.schema));
 if(unknown.length)throw Error('unknown authority record');
 if(grants.length!==1||revocations.length)throw Error('missing, duplicate, or revoked runtime grant');
 const selected=grants[0],grantCreated=validateCommentEnvelope(selected.comment,event,now,'runtime grant');
 validateGrant(selected.grant,event,env,now);
 if(malformed.some(c=>typeof c.body==='string'&&c.body.includes(selected.grant.activation_review_id)))throw Error('malformed bound activation review record');
 for(const x of revocations){validateCommentEnvelope(x.comment,event,now,'runtime revocation');exact(x.body,['schema','authorization_id','version','head','reason_sha256']);if(x.body.version!==2||x.body.head!==event.pull_request.head.sha||!/^[0-9a-f]{64}$/.test(x.body.reason_sha256))throw Error('ambiguous revocation');}
 const reviews=records.filter(x=>x.body.review_id===selected.grant.activation_review_id);
 if(reviews.length!==1||activationReviews.length!==1||activationReviews[0]!==reviews[0])throw Error('missing, duplicate, or unbound activation review');
 const reviewCreated=validateActivationReview(reviews[0].body,reviews[0].comment,selected.grant,event,now);
 const refUpdated=parseGrantUtcTimestamp(event.pull_request.updated_at);
 if(reviewCreated>=grantCreated||grantCreated>=refUpdated)throw Error('activation review and grant must strictly precede ref update');
 return {...selected,review_comment:reviews[0].comment,review:reviews[0].body};
}
export const PHASES=Object.freeze(['admission','source','start','predecessor-001','predecessor-002','predecessor-003','absence','failure','failure-absence','install','fingerprint-before-noop','noop','fingerprint-after-noop','checksum-conflict','setup','role-forgery','adversarial','race-setup','budget-race','consent-race','revocation-race','race-verify','fingerprint-before-backup','backup','restore','restore-catalog','fingerprint-after-restore','cleanup']);
export const SQL_PHASES=Object.freeze({absence:'ctrl004_absent.sql',failure:'bootstrap_ctrl004.psql','failure-absence':'ctrl004_absent.sql',install:'bootstrap_ctrl004.psql','fingerprint-before-noop':'ctrl004_fingerprint.sql',noop:'bootstrap_ctrl004.psql','fingerprint-after-noop':'ctrl004_fingerprint.sql','checksum-conflict':'bootstrap_ctrl004.psql',setup:'ctrl004_setup.sql','role-forgery':'ctrl004_principal_forgery.sql',adversarial:'004_ctrl004.sql','race-setup':'ctrl004_race_setup.sql','race-verify':'ctrl004_race_verify.sql','fingerprint-before-backup':'ctrl004_fingerprint.sql','restore-catalog':'ctrl004_catalog_readback.sql','fingerprint-after-restore':'ctrl004_fingerprint.sql'});
export function verifyPhaseOrder(phases){if(canonical(phases.map(p=>p.name))!==canonical(PHASES)||phases.some(p=>p.status!=='COMPLETE'))throw Error('runtime phase omitted, reordered, duplicated or failed');return true;}
export function validateSourceTree(files,sourceFiles,workflowHash,grant){
 if(sha(canonical(sourceFiles))!==grant.source_manifest_sha256)throw Error('audited manifest digest mismatch');
 const names=new Set(sourceFiles.map(x=>x.path));if(names.size!==sourceFiles.length)throw Error('duplicate audited path');
 for(const f of sourceFiles)if(!files.has(f.path)||sha(files.get(f.path))!==f.sha256||files.get(f.path).length!==f.bytes)throw Error('audited source changed: '+f.path);
 const extra=[...files.keys()].filter(x=>!names.has(x));
 if(canonical(extra.sort())!==canonical(['.github/workflows/ctrl004.yml'])||workflowHash!==grant.workflow_sha256)throw Error('activation must add exact workflow only');
 return true;
}
