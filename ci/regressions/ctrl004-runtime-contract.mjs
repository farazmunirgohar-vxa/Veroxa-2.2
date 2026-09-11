import {createHash} from 'node:crypto';
export const SOURCE_COMMIT='f6ef6f09f76fc6a519ac30f6d774043c0887d4de';
export const IMAGE='postgres:17.11-alpine3.24@sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4';
export const REPOSITORY='farazmunirgohar-vxa/Veroxa-2.2';
export const REPOSITORY_ID=1353041974;
export const FOUNDER_ID=287048686;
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
export function strictJSON(raw){const x=JSON.parse(raw);if(canonical(x)!==raw)throw Error('noncanonical or duplicate-key JSON');return x;}
export function exact(x,keys){if(!x||Array.isArray(x)||typeof x!=='object'||Object.keys(x).sort().join('\0')!==[...keys].sort().join('\0'))throw Error('closed schema mismatch');}
export const GRANT_KEYS=['schema','authorization_id','version','command_id','repository','repository_id','pr','head','tree','source_commit','source_tree','source_manifest_sha256','workflow_sha256','base_ref','base_sha','head_ref','event','run_attempt','admitted_at','expires_at','max_job_ms','max_command_ms','max_github_reads','sql_allowed','hosted_invocations','external_spend_usd','postgres_image','node_version','status'];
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
 if(g.schema!=='CTRL004-RUNTIME-GRANT/v1'||g.sql_allowed!==true||g.status!=='active'||g.authorization_id!==env.CTRL004_AUTHORIZATION_ID||!/^VXA-AUTH-CTRL004-RUNTIME-[A-Z0-9-]+$/.test(g.authorization_id)||g.version!==1||!/^VXA-CMD-CTRL004-RUNTIME-[A-Z0-9-]+$/.test(g.command_id))throw Error('no exact runtime authority');
 const pr=event?.pull_request;
 if(g.repository!==REPOSITORY||g.repository_id!==REPOSITORY_ID||env.GITHUB_REPOSITORY!==REPOSITORY||event.repository?.id!==REPOSITORY_ID||event.repository?.full_name!==REPOSITORY||!pr||pr.number!==g.pr||!Number.isSafeInteger(g.pr)||g.pr<=5||pr.state!=='open'||pr.draft!==true||pr.head?.repo?.id!==REPOSITORY_ID||pr.base?.repo?.id!==REPOSITORY_ID||pr.head.repo.full_name!==REPOSITORY||pr.base.repo.full_name!==REPOSITORY)throw Error('repository/PR identity mismatch');
 if(g.event!=='synchronize'||event.action!=='synchronize'||env.GITHUB_EVENT_NAME!=='pull_request'||g.run_attempt!==1||env.GITHUB_RUN_ATTEMPT!=='1'||pr.head.sha!==g.head||event.after!==g.head||env.EXPECTED_HEAD_SHA!==g.head||pr.base.sha!==g.base_sha||pr.base.ref!==g.base_ref||pr.head.ref!==g.head_ref||g.base_ref!=='fix/ctrl003-r1-manual-runtime-20260909'||g.base_sha!==SOURCE_COMMIT)throw Error('event/source identity mismatch');
 for(const k of ['head','tree','source_commit','source_tree'])if(!/^[0-9a-f]{40}$/.test(g[k]))throw Error('invalid source identity');
 for(const k of ['source_manifest_sha256','workflow_sha256'])if(!/^[0-9a-f]{64}$/.test(g[k]))throw Error('invalid source digest');
 const start=parseGrantUtcTimestamp(g.admitted_at),end=parseGrantUtcTimestamp(g.expires_at);
 if(!Number.isSafeInteger(now))throw Error('runtime comparison clock must be finite integer milliseconds');
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||now<start||now>=end)throw Error('runtime grant expired or not yet active');
 if(g.hosted_invocations!==1||g.external_spend_usd!==0||g.postgres_image!==IMAGE||g.node_version!=='24.19.0'||!Number.isSafeInteger(g.max_job_ms)||g.max_job_ms<180000||g.max_job_ms>1200000||!Number.isSafeInteger(g.max_command_ms)||g.max_command_ms<1000||g.max_command_ms>180000||!Number.isSafeInteger(g.max_github_reads)||g.max_github_reads<1||g.max_github_reads>MAX_READS)throw Error('runtime resource/pin mismatch');
 return g;
}
export function selectAuthority(pages,event,env,now=Date.now()){
 if(!Array.isArray(pages)||pages.length<1||pages.length>MAX_PAGES||pages.some(p=>!Array.isArray(p)||p.length>100)||pages.slice(0,-1).some(p=>p.length!==100)||pages.at(-1).length===100)throw Error('incomplete bounded comment pagination');
 const ids=new Set(),grants=[],revocations=[];
 for(const c of pages.flat()){
  if(!Number.isSafeInteger(c.id)||ids.has(c.id))throw Error('invalid/duplicate comment identity');ids.add(c.id);
  if(c.user?.id!==FOUNDER_ID||c.user?.login!=='farazmunirgohar-vxa')continue;
  let p;try{p=strictJSON(c.body);}catch{if(typeof c.body==='string'&&c.body.includes(env.CTRL004_AUTHORIZATION_ID))throw Error('malformed authority record');continue;}
  if(p.authorization_id!==env.CTRL004_AUTHORIZATION_ID)continue;
  if(c.created_at!==c.updated_at||!Number.isFinite(Date.parse(c.created_at))||Date.parse(c.created_at)>now)throw Error('authority comment edited or future-dated');
  if(c.html_url!==`https://github.com/${REPOSITORY}/issues/${event.pull_request.number}#issuecomment-${c.id}`&&c.html_url!==`https://github.com/${REPOSITORY}/pull/${event.pull_request.number}#issuecomment-${c.id}`)throw Error('comment target mismatch');
  if(p.schema==='CTRL004-RUNTIME-GRANT/v1')grants.push({comment:c,grant:p});
  else if(p.schema==='CTRL004-RUNTIME-REVOCATION/v1'){
   exact(p,['schema','authorization_id','version','head','reason_sha256']);
   if(p.version!==1||p.head!==event.pull_request.head.sha||!/^[0-9a-f]{64}$/.test(p.reason_sha256))throw Error('ambiguous revocation');revocations.push(c);
  }else throw Error('unknown authority record');
 }
 if(grants.length!==1||revocations.length)throw Error('missing, duplicate, or revoked runtime grant');
 validateGrant(grants[0].grant,event,env,now);return grants[0];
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
