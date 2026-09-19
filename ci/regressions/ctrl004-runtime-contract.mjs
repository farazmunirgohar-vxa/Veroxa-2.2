import {createHash} from 'node:crypto';
export const SOURCE_COMMIT='f6ef6f09f76fc6a519ac30f6d774043c0887d4de';
export const IMAGE='postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const REPOSITORY='farazmunirgohar-vxa/Veroxa-2.2';
export const REPOSITORY_ID=1353041974;
export const FOUNDER_ID=287048686;
export const CONNECTOR_APP_ID=1144995;
export const CONNECTOR_APP_SLUG='chatgpt-codex-connector';
export const LATEST_PREDECESSOR_AUTHORIZATION_ID='VXA-AUTH-CTRL004-RUNTIME-20260914-007';
export const LATEST_PREDECESSOR_COMMAND_ID='VXA-CMD-CTRL004-RUNTIME-20260914-007';
export const CONSUMED_RUNTIME_IDENTIFIERS=Object.freeze([
 Object.freeze({authorization_id:'VXA-AUTH-CTRL004-RUNTIME-20260913-004',command_id:'VXA-CMD-CTRL004-RUNTIME-20260913-004'}),
 Object.freeze({authorization_id:'VXA-AUTH-CTRL004-RUNTIME-20260914-005',command_id:'VXA-CMD-CTRL004-RUNTIME-20260914-005'}),
 Object.freeze({authorization_id:LATEST_PREDECESSOR_AUTHORIZATION_ID,command_id:LATEST_PREDECESSOR_COMMAND_ID})
]);
export const CONSUMED_AUTHORIZATION_ID=LATEST_PREDECESSOR_AUTHORIZATION_ID;
export const CONSUMED_COMMAND_ID=LATEST_PREDECESSOR_COMMAND_ID;
const consumedAuthorizationIds=new Set(CONSUMED_RUNTIME_IDENTIFIERS.map(x=>x.authorization_id));
const consumedCommandIds=new Set(CONSUMED_RUNTIME_IDENTIFIERS.map(x=>x.command_id));
export const MAX_PAGES=10;
export const MAX_READS=2000;
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export const SOURCE_MANIFEST_LIMITS=Object.freeze({source_bytes:8388608,manifest_bytes:1048576,path_bytes:4096});
// Activation preparation and the live runtime caller must consume this same
// canonical binding. Object insertion order is never a manifest identity.
export function establishSourceManifestBinding(source){
 if(!Array.isArray(source)||!source.length)throw Error('source manifest binding');
 const encoded=canonical(source);
 if(Buffer.byteLength(encoded)>SOURCE_MANIFEST_LIMITS.manifest_bytes)throw Error('source manifest resource bound');
 let total=0,last='';
 for(const row of source){
  exact(row,['path','bytes','sha256']);
  if(typeof row.path!=='string'||Buffer.byteLength(row.path)>SOURCE_MANIFEST_LIMITS.path_bytes||!/^[A-Za-z0-9._/-]+$/.test(row.path)||row.path.startsWith('/')||row.path.split('/').some(x=>!x||x==='.'||x==='..')||row.path<=last||!Number.isSafeInteger(row.bytes)||row.bytes<0||row.bytes>SOURCE_MANIFEST_LIMITS.source_bytes||!/^[a-f0-9]{64}$/.test(row.sha256))throw Error('source manifest inventory');
  total+=row.bytes;if(!Number.isSafeInteger(total)||total>SOURCE_MANIFEST_LIMITS.source_bytes)throw Error('source bytes exceed 8 MiB transport reserve');last=row.path;
 }
 return {manifest_sha256:sha(encoded),files:source.length,bytes:total,manifest_bytes:Buffer.byteLength(encoded)};
}
export function validateSourceManifestReservation(source,expectedManifestSha256){
 if(!/^[a-f0-9]{64}$/.test(expectedManifestSha256??''))throw Error('source manifest binding');
 const binding=establishSourceManifestBinding(source);
 if(binding.manifest_sha256!==expectedManifestSha256)throw Error('source manifest binding');
 return binding;
}
export const FINGERPRINT_LIMITS=Object.freeze({payload_bytes:262144,payload_record_bytes:263168,stdout_bytes:1048576,comparison_bytes:524288,differences:512,path_bytes:1024,path_depth:32,json_depth:128});
const utf8=raw=>{
 const bytes=Buffer.isBuffer(raw)?raw:typeof raw==='string'&&raw.isWellFormed()?Buffer.from(raw):null;
 if(!bytes)throw Error('fingerprint evidence requires exact UTF-8');
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
};
// One duplicate-aware reader for captured SQL JSON and canonical saved evidence.
// SQL jsonb::text retains its original spacing/order and digest; saved records
// must use canonical(). No byte normalization precedes duplicate/size checks.
export function readCtrl004FingerprintJSON(raw,{maxBytes=FINGERPRINT_LIMITS.payload_record_bytes,canonicalRequired=true}={}){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>FINGERPRINT_LIMITS.stdout_bytes||!(Buffer.isBuffer(raw)||typeof raw==='string')||Buffer.byteLength(raw)>maxBytes)throw Error('fingerprint JSON raw-byte bound');
 const s=utf8(raw);let i=0;
 const ws=()=>{while(/[ \t\r\n]/.test(s[i]??'!'))i++;};
 const string=()=>{
  const start=i++;while(i<s.length){const ch=s[i++];if(ch==='\\'){i++;continue;}if(ch==='"'){const value=JSON.parse(s.slice(start,i));if(!value.isWellFormed())throw Error('fingerprint JSON invalid Unicode');return value;}}
  throw Error('fingerprint JSON unterminated string');
 };
 const decimal=s=>{const m=/^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);let digits=(m[2]+(m[3]??'')).replace(/^0+/,'');if(!digits)return '0';let exponent=Number(m[4]??0)-(m[3]?.length??0);while(digits.endsWith('0')){digits=digits.slice(0,-1);exponent++;}return m[1]+digits+'e'+exponent;};
 const value=depth=>{
  if(depth>FINGERPRINT_LIMITS.json_depth)throw Error('fingerprint JSON depth bound');ws();const ch=s[i];
  if(ch==='{'||ch==='['){i++;const object=ch==='{',end=object?'}':']',keys=new Set();ws();if(s[i]===end){i++;return;}
   for(;;){if(object){if(s[i]!=='"')throw Error('fingerprint JSON object key');const key=string();if(keys.has(key))throw Error('duplicate fingerprint JSON key');keys.add(key);ws();if(s[i++]!==':')throw Error('fingerprint JSON colon');}value(depth+1);ws();if(s[i]===end){i++;return;}if(s[i++]!==',')throw Error('fingerprint JSON separator');ws();}
  }
  if(ch==='"'){string();return;}
  const token=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(s.slice(i))?.[0];
  if(!token)throw Error('fingerprint JSON value');i+=token.length;
  if(!['true','false','null'].includes(token)){const number=Number(token);if(!Number.isFinite(number)||decimal(token)!==decimal(JSON.stringify(number)))throw Error('fingerprint JSON lossy number');}
 };
 value(0);ws();if(i!==s.length)throw Error('fingerprint JSON trailing bytes');
 const parsed=JSON.parse(s);if(canonicalRequired&&canonical(parsed)!==s)throw Error('noncanonical fingerprint JSON');return parsed;
}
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
 if(!(Buffer.isBuffer(stdout)||typeof stdout==='string')||Buffer.byteLength(stdout)>FINGERPRINT_LIMITS.stdout_bytes)throw Error('fingerprint stdout raw-byte bound');stdout=utf8(stdout);
 const marker=parseCtrl004Fingerprint(stdout);
 const lines=stdout.split(/\r?\n/),componentLines=lines.filter(line=>line.includes('ctrl004-components:'));
 if(componentLines.length!==1)throw Error('one exact canonical component payload required');
 const match=/^[ \t]*ctrl004-components:(\{.*\})[ \t]*$/.exec(componentLines[0]);
 if(!match||match[0]!==componentLines[0]||Buffer.byteLength(match[1])>FINGERPRINT_LIMITS.payload_bytes)throw Error('invalid or oversized canonical component payload');
 const payload=readCtrl004FingerprintJSON(match[1],{maxBytes:FINGERPRINT_LIMITS.payload_bytes,canonicalRequired:false});
 if(!payload||Array.isArray(payload)||typeof payload!=='object'||sha(match[1])!==marker.slice('ctrl004-fingerprint:'.length))throw Error('canonical component payload digest mismatch');
 return {marker,digest:marker.slice('ctrl004-fingerprint:'.length),payload,payload_text:match[1],bytes:Buffer.byteLength(match[1])};
}
export function compareCtrl004FingerprintEvidence(before,after,maxDifferences=512){
 if(!Number.isSafeInteger(maxDifferences)||maxDifferences<1||maxDifferences>FINGERPRINT_LIMITS.differences)throw Error('invalid fingerprint difference bound');
 const differences=[],escape=x=>String(x).replaceAll('~','~0').replaceAll('/','~1');let rowsBytes=0;
 const result={schema:'CTRL004-FINGERPRINT-COMPARISON/v3',before_digest:before.digest,after_digest:after.digest,equal:before.digest===after.digest,complete:true,overflow:false,overflow_at_least:0,limits:{differences:maxDifferences,serialized_bytes:FINGERPRINT_LIMITS.comparison_bytes,path_utf8_bytes:FINGERPRINT_LIMITS.path_bytes,path_depth:FINGERPRINT_LIMITS.path_depth},truncation:{reason:null,byte_overflow:false,path_overflow:false,next_path_sha256:null,next_path_utf8_bytes:null,next_path_depth:null},serialized_bytes:0,differences};
 // Include the saved task-state field in the exact byte accounting. The empty
 // array contributes two bytes already; rowsBytes includes its inner commas.
 const size=()=>{let bytes=0;do{result.serialized_bytes=bytes;bytes=Buffer.byteLength(canonical({...result,differences:[],task_state_claim:'NONE'}))+rowsBytes;}while(bytes!==result.serialized_bytes);return bytes;};
 const stop=(reason,path,depth)=>{result.complete=false;result.overflow=true;result.overflow_at_least=differences.length+1;result.truncation={reason,byte_overflow:reason==='BYTE_LIMIT',path_overflow:reason==='PATH_BYTES'||reason==='PATH_DEPTH',next_path_sha256:sha(path),next_path_utf8_bytes:Buffer.byteLength(path),next_path_depth:depth};};
 const walk=(a,b,path,aPresent=true,bPresent=true,depth=0)=>{
  if(result.overflow)return;
  if(aPresent&&bPresent&&canonical(a)===canonical(b))return;
  if(depth>FINGERPRINT_LIMITS.path_depth){stop('PATH_DEPTH',path,depth);return;}
  if(Buffer.byteLength(path)>FINGERPRINT_LIMITS.path_bytes){stop('PATH_BYTES',path,depth);return;}
  if(aPresent&&bPresent&&a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)){
   const keys=Array.isArray(a)?Array.from({length:Math.max(a.length,b.length)},(_,i)=>i):[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
   for(const key of keys){walk(a[key],b[key],path+'/'+escape(key),Object.hasOwn(a,key),Object.hasOwn(b,key),depth+1);if(result.overflow)break;}
   return;
  }
  if(differences.length===maxDifferences){stop('ROW_LIMIT',path,depth);return;}
  const row={path,old:{present:aPresent,...(aPresent?{value:a}:{})},new:{present:bPresent,...(bPresent?{value:b}:{})}},add=Buffer.byteLength(canonical(row))+(differences.length?1:0);
  // Reserve 512 bytes for the worst-case truncation metadata before accepting
  // a row, so even an incomplete record can always be saved within the bound.
  if(size()+add+512>FINGERPRINT_LIMITS.comparison_bytes){stop('BYTE_LIMIT',path,depth);return;}
  differences.push(row);rowsBytes+=add;
 };
 walk(before.payload,after.payload,'');
 if(size()>FINGERPRINT_LIMITS.comparison_bytes)throw Error('fingerprint comparison serialized-byte bound');
 return result;
}
export function strictJSON(raw){const x=JSON.parse(raw);if(canonical(x)!==raw)throw Error('noncanonical or duplicate-key JSON');return x;}
export function exact(x,keys){if(!x||Array.isArray(x)||typeof x!=='object'||Object.keys(x).sort().join('\0')!==[...keys].sort().join('\0'))throw Error('closed schema mismatch');}
export const GRANT_KEYS=['schema','authorization_id','version','command_id','predecessor_authorization_id','predecessor_command_id','repository','repository_id','pr','head','tree','activation_parent','source_commit','source_tree','source_manifest_sha256','workflow_sha256','activation_review_id','activation_review_comment_id','activation_review_body_sha256','base_ref','base_sha','head_ref','event','run_attempt','admitted_at','expires_at','max_job_ms','max_command_ms','max_github_reads','sql_allowed','hosted_invocations','external_spend_usd','postgres_image','node_version','status'];
export const ACTIVATION_REVIEW_KEYS=['schema','review_id','reviewer_context_id','reviewer_role','implementation_owner_state','runtime_state','authorization_id','command_id','predecessor_authorization_id','predecessor_command_id','repository','repository_id','pr','activation_commit','activation_tree','activation_parent','workflow_sha256','source_commit','source_tree','source_manifest_sha256','scope','verdict','status','task_state_claim'];
const AUTHORITY_SCHEMAS=new Set(['CTRL004-RUNTIME-GRANT/v2','CTRL004-RUNTIME-REVOCATION/v2','CTRL004-ACTIVATION-REVIEW/v1']);
function malformedAuthorityAttempt(raw,authorizationId){
 if(typeof raw!=='string')return false;
 const trimmed=raw.trimStart(),jsonLike=trimmed.startsWith('{')||trimmed.startsWith('['),mentionsCurrent=raw.includes(authorizationId);
 const claimsSchema=[...AUTHORITY_SCHEMAS].some(schema=>raw.includes(schema));
 return mentionsCurrent&&(jsonLike||claimsSchema);
}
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
 if(g.predecessor_authorization_id!==LATEST_PREDECESSOR_AUTHORIZATION_ID||g.predecessor_command_id!==LATEST_PREDECESSOR_COMMAND_ID)throw Error('consumed runtime authority or predecessor binding');
 validateRuntimeSuccessorIdentifiers(g.authorization_id,g.command_id);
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
export function validateRuntimeIdentifiers(authorizationId,commandId){
 const a=/^VXA-AUTH-CTRL004-RUNTIME-(\d{8})-(\d{3})$/.exec(authorizationId),c=/^VXA-CMD-CTRL004-RUNTIME-(\d{8})-(\d{3})$/.exec(commandId);
 if(!a||!c||a[1]!==c[1]||a[2]!==c[2]||Number(a[2])<6)throw Error('runtime identifiers require matching calendar date and suffix >=006');
 parseGrantUtcTimestamp(`${a[1].slice(0,4)}-${a[1].slice(4,6)}-${a[1].slice(6,8)}T00:00:00Z`);
 return {date:a[1],suffix:a[2]};
}
export function validateRuntimeSuccessorIdentifiers(authorizationId,commandId){
 if(consumedAuthorizationIds.has(authorizationId)||consumedCommandIds.has(commandId))throw Error('consumed runtime authority or predecessor binding');
 const current=validateRuntimeIdentifiers(authorizationId,commandId),predecessor=validateRuntimeIdentifiers(LATEST_PREDECESSOR_AUTHORIZATION_ID,LATEST_PREDECESSOR_COMMAND_ID);
 if(current.date<predecessor.date||current.date===predecessor.date&&Number(current.suffix)<=Number(predecessor.suffix))throw Error('runtime authority must advance beyond latest predecessor');
 return current;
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
 if(review.schema!=='CTRL004-ACTIVATION-REVIEW/v1'||review.review_id!==grant.activation_review_id||!/^root\/ctrl004_[a-z0-9_]+_review$/.test(review.reviewer_context_id)||review.reviewer_role!=='FRESH_INDEPENDENT_ACTIVATION_REVIEWER'||review.implementation_owner_state!=='RELEASED'||review.runtime_state!=='NOT_DISPATCHED'||review.authorization_id!==grant.authorization_id||review.command_id!==grant.command_id||review.predecessor_authorization_id!==LATEST_PREDECESSOR_AUTHORIZATION_ID||review.predecessor_command_id!==LATEST_PREDECESSOR_COMMAND_ID||review.predecessor_authorization_id!==grant.predecessor_authorization_id||review.predecessor_command_id!==grant.predecessor_command_id||comment.id!==grant.activation_review_comment_id||sha(comment.body)!==grant.activation_review_body_sha256||review.repository!==REPOSITORY||review.repository_id!==REPOSITORY_ID||review.pr!==grant.pr||review.activation_commit!==grant.head||review.activation_tree!==grant.tree||review.activation_parent!==grant.activation_parent||review.workflow_sha256!==grant.workflow_sha256||review.source_commit!==grant.source_commit||review.source_tree!==grant.source_tree||review.source_manifest_sha256!==grant.source_manifest_sha256||review.scope!=='EXACT_ACTIVATION'||review.verdict!=='PASS'||review.status!=='FINAL'||review.task_state_claim!=='NONE')throw Error('activation review is not an exact final independent PASS');
 return created;
}
export function selectAuthority(pages,event,env,now=Date.now()){
 if(!Array.isArray(pages)||pages.length<1||pages.length>MAX_PAGES||pages.some(p=>!Array.isArray(p)||p.length>100)||pages.slice(0,-1).some(p=>p.length!==100)||pages.at(-1).length===100)throw Error('incomplete bounded comment pagination');
 const ids=new Set(),records=[];
 for(const c of pages.flat()){
  if(!Number.isSafeInteger(c.id)||ids.has(c.id))throw Error('invalid/duplicate comment identity');ids.add(c.id);
  if(c.user?.id!==FOUNDER_ID||c.user?.login!=='farazmunirgohar-vxa')continue;
  let p;try{p=strictJSON(c.body);}catch{if(malformedAuthorityAttempt(c.body,env.CTRL004_AUTHORIZATION_ID))throw Error('malformed authority record');continue;}
  if(p&&typeof p==='object'&&!Array.isArray(p)&&AUTHORITY_SCHEMAS.has(p.schema))records.push({comment:c,body:p});
 }
 const grants=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&x.body.schema==='CTRL004-RUNTIME-GRANT/v2').map(x=>({comment:x.comment,grant:x.body}));
 const revocations=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&x.body.schema==='CTRL004-RUNTIME-REVOCATION/v2');
 const activationReviews=records.filter(x=>x.body.authorization_id===env.CTRL004_AUTHORIZATION_ID&&x.body.schema==='CTRL004-ACTIVATION-REVIEW/v1');
 if(grants.length!==1||revocations.length)throw Error('missing, duplicate, or revoked runtime grant');
 const selected=grants[0],grantCreated=validateCommentEnvelope(selected.comment,event,now,'runtime grant');
 validateGrant(selected.grant,event,env,now);
 for(const x of revocations){validateCommentEnvelope(x.comment,event,now,'runtime revocation');exact(x.body,['schema','authorization_id','version','head','reason_sha256']);if(x.body.version!==2||x.body.head!==event.pull_request.head.sha||!/^[0-9a-f]{64}$/.test(x.body.reason_sha256))throw Error('ambiguous revocation');}
 const reviews=activationReviews.filter(x=>x.body.review_id===selected.grant.activation_review_id);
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
 if(establishSourceManifestBinding(sourceFiles).manifest_sha256!==grant.source_manifest_sha256)throw Error('audited manifest digest mismatch');
 const names=new Set(sourceFiles.map(x=>x.path));if(names.size!==sourceFiles.length)throw Error('duplicate audited path');
 for(const f of sourceFiles)if(!files.has(f.path)||sha(files.get(f.path))!==f.sha256||files.get(f.path).length!==f.bytes)throw Error('audited source changed: '+f.path);
 const extra=[...files.keys()].filter(x=>!names.has(x));
 if(canonical(extra.sort())!==canonical(['.github/workflows/ctrl004.yml'])||workflowHash!==grant.workflow_sha256)throw Error('activation must add exact workflow only');
 return true;
}
