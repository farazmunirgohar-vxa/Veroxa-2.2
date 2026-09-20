import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {TextDecoder} from 'node:util';

export const EXPECTED_CTRL005_MIGRATION_SHA256='b51ad0de88d0eefba9f26b74ec03b3bd0bbbfd401466f20b57694e3846ec9832';
const migrationSha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const strictUtf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const PlainUint8Array=Uint8Array;
const intrinsicGetPrototypeOf=Object.getPrototypeOf;
const intrinsicTypedArrayLength=Object.getOwnPropertyDescriptor(intrinsicGetPrototypeOf(Uint8Array.prototype),'length').get;
const intrinsicUint8Set=Uint8Array.prototype.set;
const intrinsicApply=Reflect.apply;

function captureOrdinaryBytes(value){
 let prototype;
 try{prototype=intrinsicGetPrototypeOf(value);}catch{return null;}
 if(prototype!==Uint8Array.prototype&&prototype!==Buffer.prototype)return null;
 let length,snapshot;
 try{
  length=intrinsicApply(intrinsicTypedArrayLength,value,[]);
  snapshot=new PlainUint8Array(length);
  intrinsicApply(intrinsicUint8Set,snapshot,[value]);
 }catch{return null;}
 return snapshot;
}

function lexicalErrors(source,label='migration'){
 const errors=[];let depth=0;
 for(let i=0;i<source.length;){
  if(source.startsWith('--',i)){const n=source.indexOf('\n',i+2);i=n<0?source.length:n+1;continue;}
  if(source.startsWith('/*',i)){let level=1,j=i+2;while(j<source.length&&level){if(source.startsWith('/*',j)){level++;j+=2;}else if(source.startsWith('*/',j)){level--;j+=2;}else j++;}if(level)errors.push(`${label}: unclosed block comment`);i=j;continue;}
  if(source[i]==="'"){let j=i+1,closed=false;while(j<source.length){if(source[j]==="'"&&source[j+1]==="'"){j+=2;continue;}if(source[j]==="'"){closed=true;j++;break;}j++;}if(!closed)errors.push(`${label}: unclosed single quote at ${i}`);i=j;continue;}
  if(source[i]==='$'){const m=source.slice(i).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);if(m){const tag=m[0],end=source.indexOf(tag,i+tag.length);if(end<0){errors.push(`${label}: unclosed dollar quote ${tag}`);break;}errors.push(...lexicalErrors(source.slice(i+tag.length,end),`${label}${tag}`));i=end+tag.length;continue;}}
  if(source[i]==='(')depth++;else if(source[i]===')'){depth--;if(depth<0){errors.push(`${label}: unmatched ) at ${i}`);depth=0;}}i++;
 }
 if(depth)errors.push(`${label}: ${depth} unmatched (`);return errors;
}
function functionBody(sql,name){const start=sql.indexOf(`CREATE FUNCTION build_execution.${name}(`);if(start<0)return null;const as=sql.indexOf('AS $$',start),end=as<0?-1:sql.indexOf('$$;',as+5);return as<0||end<0?null:sql.slice(as+5,end);}
const uncomment=s=>s?.replace(/--[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'')??'';
const replaceAfter=(source,marker,target,replacement)=>{const start=source.indexOf(marker),at=source.indexOf(target,start);return at<0?source:source.slice(0,at)+replacement+source.slice(at+target.length);};
const deadWrapAfter=(source,marker,target)=>replaceAfter(source,marker,target,`IF false THEN\n    ${target}\n  END IF;`);
const deadElseAfter=(source,marker,target)=>replaceAfter(source,marker,target,`IF true THEN\n    NULL;\n  ELSE\n    ${target}\n  END IF;`);
function executableMask(source){
 const chars=[...source];
 for(let i=0;i<source.length;){
  if(source.startsWith('--',i)){let j=source.indexOf('\n',i+2);if(j<0)j=source.length;for(let k=i;k<j;k++)chars[k]=' ';i=j;continue;}
  if(source.startsWith('/*',i)){let level=1,j=i+2;while(j<source.length&&level){if(source.startsWith('/*',j)){level++;j+=2;}else if(source.startsWith('*/',j)){level--;j+=2;}else j++;}for(let k=i;k<j;k++)chars[k]=' ';i=j;continue;}
  if(source[i]==="'"){let j=i+1;while(j<source.length){if(source[j]==="'"&&source[j+1]==="'"){j+=2;continue;}if(source[j++]==="'")break;}for(let k=i;k<j;k++)chars[k]=' ';i=j;continue;}
  i++;
 }
 return chars.join('');
}
const deadCondition=condition=>{
 const normalized=condition.replace(/[()]/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
 return /^(?:false(?:\s+and\b.*)?|not\s+true|0\s*=\s*1|1\s*=\s*0|false\s+is\s+true|null)$/.test(normalized);
};
function deadBranchRanges(body){
 const masked=executableMask(body),stack=[],ranges=[];
 const control=/\bEND\s+IF\b\s*;|\bIF\b([\s\S]*?)\bTHEN\b/gi;let match;
 while((match=control.exec(masked))){
  if(/^END\b/i.test(match[0])){const frame=stack.pop();if(frame&&frame.dead)ranges.push([frame.start,control.lastIndex]);}
  else stack.push({start:match.index,dead:deadCondition(match[1])});
 }
 return ranges;
}
function executableCritical(body,marker){
 const at=body.indexOf(marker);if(at<0)return false;
 return !deadBranchRanges(body).some(([start,end])=>start<at&&at<end);
}

export function auditCtrl005Source(rawBytes){
 const missing=[],structural=[],forbidden=[];const require=(ok,label)=>ok||missing.push(label);
 const result=()=>({ok:missing.length===0&&structural.length===0&&forbidden.length===0,missing,structural,forbidden});
 const bytes=captureOrdinaryBytes(rawBytes);
 if(bytes===null){missing.push('ordinary raw Buffer or Uint8Array input required');return result();}
 require(migrationSha256(bytes)===EXPECTED_CTRL005_MIGRATION_SHA256,'exact reviewed CTRL005 migration SHA-256 binding');
 if(bytes.length>=3&&bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf)structural.push('UTF-8 BOM is noncanonical');
 let sql;
 try{sql=strictUtf8.decode(bytes);}catch{structural.push('invalid UTF-8 migration bytes');return result();}
 if(!Buffer.from(sql,'utf8').equals(bytes))structural.push('noncanonical UTF-8 encoding');
 const commit=uncomment(functionBody(sql,'commit_pass_atomic')),decide=uncomment(functionBody(sql,'decide_verification')),journal=uncomment(functionBody(sql,'record_action'));
 require(sql.includes("source_tree ~ '^[0-9a-f]{40}$'"),'closed source_tree regex literal');
 for(const name of ['admit_principal','admit_pass_envelope','freeze_candidate','record_evidence','decide_verification','record_action','commit_pass_atomic'])require(functionBody(sql,name),`executable function ${name}`);
 require(/who\s*:=\s*build_execution\.principal\('verifier'\)/.test(commit),'commit authenticates verifier');
 require(!/who\s*:=\s*'PRINCIPAL-/.test(commit),'commit never fabricates verifier');
 const release=commit.indexOf('build_control.release_coordinator_lease('),transition=commit.indexOf("'verified_candidate'"),close=commit.indexOf('build_control.close_task_pass_atomic(');
 require(release>=0&&transition>release&&close>transition,'atomic order release -> verified_candidate -> close');
 require(commit.indexOf('build_control.admit_task_pass_authorization(')>transition&&commit.indexOf('build_control.admit_task_pass_authorization(')<close,'pre-authorized binding admitted between verified transition and close');
 require(/exact pre-authorized PASS envelope missing/.test(commit)&&/envelope\.payload<>expected_envelope/.test(commit),'exact immutable PASS envelope binding');
 require(/p_expected_task_version\s*\+\s*1\s*,p_successor_task_id/.test(commit),'close binds verified candidate N+1');
 require(/EXISTS\(SELECT FROM build_execution\.verifications later WHERE later\.candidate_id=p_candidate_id AND later\.decision_sequence>v\.decision_sequence\)/.test(commit)&&/v\.verification_id<>p_verification_id/.test(commit),'latest applicable PASS decision');
 require(/HAVING count\(\*\)<>6 OR count\(DISTINCT state\)<>6/.test(commit),'all candidate journals complete');
 require(/only the candidate executor may journal actions/.test(journal),'journal actor binds candidate executor');
 const journalDerive=journal.indexOf('SELECT task_id,executor_id INTO candidate_task_id,candidate_executor'),journalLock=journal.indexOf("PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0))"),journalManifestLock=journal.indexOf('WHERE candidate_id=p_candidate FOR UPDATE'),journalSeal=journal.indexOf('IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)');
 require(journalDerive>=0&&journalLock>journalDerive&&journalManifestLock>journalLock&&journalSeal>journalManifestLock,'record_action serializes on task advisory and manifest row before seal');
 const journalLockStatement="PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));";
 const commitLockStatement="PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||p_task_id,0));";
 const journalSealStatement='IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)';
 const liveGuardStatement='IF build_control.coordinator_runtime_live(p_lease_id) IS DISTINCT FROM true THEN';
 const replayEqualityStatement='existing.request_payload<>request_payload OR existing.request_sha256<>request_sha';
 require(executableCritical(journal,journalLockStatement),'journal advisory lock remains executable');
 require(executableCritical(journal,journalSealStatement),'post-PASS action seal executable');
 require(executableCritical(commit,liveGuardStatement),'live lease guard executable');
 require(executableCritical(commit,commitLockStatement),'commit task advisory lock executable');
 require(/request_payload jsonb NOT NULL/.test(sql)&&/request_sha256=encode\(sha256\(convert_to\(request_payload::text,'UTF8'\)\),'hex'\)/.test(sql),'receipt canonical request digest check');
 require(executableCritical(commit,replayEqualityStatement),'replay binds full canonical request');
 const verificationTable=sql.slice(sql.indexOf('CREATE TABLE build_execution.verifications'),sql.indexOf('CREATE TABLE build_execution.action_journal'));
 require(/decision_sequence/.test(verificationTable)&&!/candidate_id text NOT NULL UNIQUE REFERENCES build_execution\.candidates/.test(verificationTable),'append-only decision history');
 require(/evidence_version/.test(sql)&&/correction_reason_sha256/.test(sql),'append-only corrected evidence history');
 require(/SELECT \* INTO old FROM build_execution\.verifications WHERE verification_id=p_verification/.test(decide),'verification replay binding');
 const decideDerive=decide.indexOf('SELECT task_id INTO candidate_task_id FROM build_execution.candidates WHERE candidate_id=p_candidate'),decideLock=decide.indexOf(journalLockStatement),decideCandidateLock=decide.indexOf('WHERE candidate_id=p_candidate FOR SHARE'),decideManifestLock=decide.indexOf('WHERE manifest_id=p_manifest AND candidate_id=p_candidate FOR UPDATE'),decideReceipt=decide.indexOf('SELECT * INTO receipt FROM build_execution.pass_receipts WHERE candidate_id=p_candidate');
 require(decideDerive>=0&&decideLock>decideDerive&&decideCandidateLock>decideLock&&decideManifestLock>decideCandidateLock&&decideReceipt>decideManifestLock,'verification decisions share task and manifest serialization before receipt seal');
 const decisionSealStatement="IF receipt.receipt_id IS NOT NULL\n  THEN RAISE EXCEPTION 'verification history is sealed by atomic PASS'";
 require(executableCritical(decide,journalLockStatement)&&executableCritical(decide,decisionSealStatement),'verification receipt seal remains executable');
 require(/later\.decision_sequence>old\.decision_sequence/.test(decide),'verification replay must remain the latest decision');
 require(/SECURITY DEFINER[\s\S]*SET search_path=pg_catalog,build_execution,build_control/.test(sql.slice(sql.indexOf('CREATE FUNCTION build_execution.commit_pass_atomic'))),'commit security definer fixed path');
 structural.push(...lexicalErrors(sql));
 for(const pattern of [/GRANT\s+(?:ALL|UPDATE|DELETE).*\bPUBLIC\b/is,/CREATE\s+(?:EXTENSION|PUBLICATION|SUBSCRIPTION)\b/i,/\b(?:http|https):\/\//i,/service_role|customer_data|legacy_import/i])if(pattern.test(sql))forbidden.push(String(pattern));
 return result();
}

const baseBytes=readFileSync(new URL('../../db/migrations/005_build_control_execution_atomic_pass.sql',import.meta.url));
const base=strictUtf8.decode(baseBytes);
test('validator binding equals the exact reviewed migration bytes',()=>assert.equal(migrationSha256(baseBytes),EXPECTED_CTRL005_MIGRATION_SHA256));
test('repaired CTRL005 migration passes closed structural audit',()=>assert.deepEqual(auditCtrl005Source(baseBytes),{ok:true,missing:[],structural:[],forbidden:[]}));
for(const [name,mutate] of [
 ['malformed source_tree quote',s=>s.replace("source_tree ~ '^[0-9a-f]{40}$'","source_tree ~ '^[0-9a-f]{40}$")],
 ['fabricated verifier',s=>s.replaceAll("who:=build_execution.principal('verifier');","who:='PRINCIPAL-FABRICATED';")],
 ['close call retained only in comment',s=>s.replace('pass_event:=build_control.close_task_pass_atomic(','-- build_control.close_task_pass_atomic(\n  pass_event:=non_atomic_close(')],
 ['close-before-release ordering',s=>s.replace('PERFORM build_control.release_coordinator_lease(','PERFORM deferred_release(')],
 ['incomplete journal ignored',s=>s.replace('HAVING count(*)<>6 OR count(DISTINCT state)<>6','HAVING count(*)=6 AND count(DISTINCT state)=6')],
 ['candidate executor journal binding removed',s=>s.replace('only the candidate executor may journal actions','unbound journal actor')],
 ['terminal verification slot restored',s=>s.replace('candidate_id text NOT NULL REFERENCES build_execution.candidates(candidate_id)','candidate_id text NOT NULL UNIQUE REFERENCES build_execution.candidates(candidate_id)')],
 ['evidence correction history removed',s=>s.replaceAll('correction_reason_sha256','removed_correction_reason')],
 ['latest PASS selection removed',s=>s.replace('OR EXISTS(SELECT FROM build_execution.verifications later WHERE later.candidate_id=p_candidate_id AND later.decision_sequence>v.decision_sequence)','OR false')],
 ['verified transition removed',s=>s.replace("'verified_candidate'","'planned'")],
 ['PASS envelope comparison removed',s=>s.replace('envelope.payload<>expected_envelope','false')],
 ['live lease guard made unreachable',s=>s.replace('IF build_control.coordinator_runtime_live(p_lease_id) IS DISTINCT FROM true THEN','IF false AND build_control.coordinator_runtime_live(p_lease_id) IS DISTINCT FROM true THEN')],
 ['post-PASS action seal made unreachable',s=>replaceAfter(s,'CREATE FUNCTION build_execution.record_action(','IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)','IF false AND EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)')],
 ['journal advisory lock removed',s=>replaceAfter(s,'CREATE FUNCTION build_execution.record_action(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));",'PERFORM 1;')],
 ['commit advisory lock removed',s=>replaceAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||p_task_id,0));",'PERFORM 1;')],
 ['full replay digest comparison removed',s=>s.replace('OR existing.request_payload<>request_payload OR existing.request_sha256<>request_sha','')],
 ['live lease guard wrapped in dead branch',s=>deadWrapAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"IF build_control.coordinator_runtime_live(p_lease_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'coordinator lease is not live' USING ERRCODE='55000'; END IF;")],
 ['commit advisory lock wrapped in dead branch',s=>deadWrapAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||p_task_id,0));")],
 ['journal advisory lock wrapped in dead branch',s=>deadWrapAfter(s,'CREATE FUNCTION build_execution.record_action(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));")],
 ['receipt seal wrapped in dead branch',s=>deadWrapAfter(s,'CREATE FUNCTION build_execution.record_action(',"IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)\n  THEN RAISE EXCEPTION 'action journal is sealed by atomic PASS' USING ERRCODE='55000'; END IF;")],
 ['replay equality wrapped in dead branch',s=>deadWrapAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"IF existing.verification_id<>p_verification_id OR existing.candidate_id<>p_candidate_id OR existing.manifest_id<>p_manifest_id\n      OR existing.coordinator_lease_id<>p_lease_id OR existing.evidence_id<>p_evidence_id\n      OR existing.request_payload<>request_payload OR existing.request_sha256<>request_sha\n    THEN RAISE EXCEPTION 'changed atomic PASS replay denied' USING ERRCODE='23514'; END IF;")],
 ['decision advisory lock removed',s=>replaceAfter(s,'CREATE FUNCTION build_execution.decide_verification(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));",'PERFORM 1;')],
 ['decision receipt seal made unreachable',s=>replaceAfter(s,'CREATE FUNCTION build_execution.decide_verification(','IF receipt.receipt_id IS NOT NULL\n  THEN RAISE EXCEPTION \'verification history is sealed by atomic PASS\' USING ERRCODE=\'55000\'; END IF;','IF false AND receipt.receipt_id IS NOT NULL\n  THEN RAISE EXCEPTION \'verification history is sealed by atomic PASS\' USING ERRCODE=\'55000\'; END IF;')],
 ['stale verification replay guard removed',s=>replaceAfter(s,'CREATE FUNCTION build_execution.decide_verification(','later.decision_sequence>old.decision_sequence','false')],
 ['review mutation: live lease guard unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"IF build_control.coordinator_runtime_live(p_lease_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'coordinator lease is not live' USING ERRCODE='55000'; END IF;")],
 ['review mutation: commit advisory lock unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||p_task_id,0));")],
 ['review mutation: journal advisory lock unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.record_action(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));")],
 ['review mutation: journal receipt seal unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.record_action(',"IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)\n  THEN RAISE EXCEPTION 'action journal is sealed by atomic PASS' USING ERRCODE='55000'; END IF;")],
 ['review mutation: full replay equality unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.commit_pass_atomic(',"IF existing.verification_id<>p_verification_id OR existing.candidate_id<>p_candidate_id OR existing.manifest_id<>p_manifest_id\n      OR existing.coordinator_lease_id<>p_lease_id OR existing.evidence_id<>p_evidence_id\n      OR existing.request_payload<>request_payload OR existing.request_sha256<>request_sha\n    THEN RAISE EXCEPTION 'changed atomic PASS replay denied' USING ERRCODE='23514'; END IF;")],
 ['review mutation: decision advisory lock unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.decide_verification(',"PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));")],
 ['review mutation: decision receipt seal unreachable ELSE',s=>deadElseAfter(s,'CREATE FUNCTION build_execution.decide_verification(',"IF receipt.receipt_id IS NOT NULL\n  THEN RAISE EXCEPTION 'verification history is sealed by atomic PASS' USING ERRCODE='55000'; END IF;")],
 ['review mutation: stale decision replay guard dead IF',s=>deadWrapAfter(s,'CREATE FUNCTION build_execution.decide_verification(',"IF EXISTS(SELECT FROM build_execution.verifications later WHERE later.candidate_id=p_candidate AND later.decision_sequence>old.decision_sequence)\n    THEN RAISE EXCEPTION 'stale verification replay denied' USING ERRCODE='23514'; END IF;")],
])test(`structural audit rejects ${name}`,()=>assert.equal(auditCtrl005Source(Buffer.from(mutate(base),'utf8')).ok,false));

test('exact binding rejects a generic one-byte replacement corpus',()=>{
 const positions=new Set([0,base.length-1,base.indexOf('--')+3,base.indexOf('\n'),base.indexOf('CREATE'),base.indexOf('SECURITY DEFINER')]);
 for(let sample=0;sample<64;sample++)positions.add(Math.floor(sample*(base.length-1)/63));
 for(const at of positions){
  assert.ok(at>=0&&base.charCodeAt(at)<128,`ASCII mutation position ${at}`);
  const before=base.charCodeAt(at),after=before===0x61?0x62:0x61;
  const mutated=base.slice(0,at)+String.fromCharCode(after)+base.slice(at+1);
  const originalBytes=Buffer.from(base),mutatedBytes=Buffer.from(mutated);
  assert.equal(mutatedBytes.length,originalBytes.length,`byte length at ${at}`);
  assert.equal(originalBytes.reduce((count,byte,index)=>count+(byte!==mutatedBytes[index]),0),1,`one byte at ${at}`);
  const audit=auditCtrl005Source(mutatedBytes);
  assert.equal(audit.ok,false,`mutation at ${at}`);
  assert.ok(audit.missing.includes('exact reviewed CTRL005 migration SHA-256 binding'),`binding diagnostic at ${at}`);
 }
});

test('exact binding rejects semantics-preserving comment, whitespace, and token-case bytes',()=>{
 const commentAt=base.indexOf('-- Execution')+3,spaceAt=base.indexOf('  NOINHERIT'),tokenAt=base.indexOf('CREATE SCHEMA');
 for(const [name,at,replacement] of [['comment',commentAt,'F'],['whitespace',spaceAt,'\t'],['token case',tokenAt,'c']]){
  const mutated=base.slice(0,at)+replacement+base.slice(at+1);
  assert.equal(Buffer.byteLength(mutated),Buffer.byteLength(base),name);
  assert.equal(auditCtrl005Source(Buffer.from(mutated,'utf8')).ok,false,name);
 }
});

test('exact binding rejects an ELSIF-equivalent dead control branch',()=>{
 const target="PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||p_task_id,0));";
 const mutated=replaceAfter(base,'CREATE FUNCTION build_execution.commit_pass_atomic(',target,`IF true THEN\n    NULL;\n  ELSIF false THEN\n    ${target}\n  END IF;`);
 assert.equal(auditCtrl005Source(Buffer.from(mutated,'utf8')).ok,false);
});

test('raw audit rejects the exact leading-BOM normalization bypass',()=>{
 const bom=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),baseBytes]);
 const audit=auditCtrl005Source(bom);
 assert.equal(strictUtf8.decode(bom).charCodeAt(0),0xfeff);
 assert.equal(audit.ok,false);
 assert.ok(audit.missing.includes('exact reviewed CTRL005 migration SHA-256 binding'));
 assert.ok(audit.structural.includes('UTF-8 BOM is noncanonical'));
});

test('raw audit rejects invalid UTF-8 before semantic admission',()=>{
 const invalid=Buffer.from(baseBytes);invalid[17]=0xff;
 const audit=auditCtrl005Source(invalid);
 assert.equal(audit.ok,false);
 assert.ok(audit.structural.includes('invalid UTF-8 migration bytes'));
});

test('raw audit rejects string callers and caller-supplied hash options',()=>{
 assert.equal(auditCtrl005Source.length,1);
 const stringAudit=auditCtrl005Source(base);
 assert.equal(stringAudit.ok,false);
 assert.ok(stringAudit.missing.includes('ordinary raw Buffer or Uint8Array input required'));
 const changed=Buffer.from(baseBytes);changed[0]^=1;
 const attackerHash=migrationSha256(changed);
 assert.equal(auditCtrl005Source(changed,{expectedSha256:attackerHash}).ok,false);
 assert.equal(auditCtrl005Source(changed,attackerHash).ok,false);
});

test('raw audit hashes the exact Uint8Array view and offset',()=>{
 const backing=new Uint8Array(baseBytes.length+4);backing.fill(0x78);backing.set(baseBytes,2);
 const exactView=new Uint8Array(backing.buffer,2,baseBytes.length);
 assert.deepEqual(auditCtrl005Source(exactView),{ok:true,missing:[],structural:[],forbidden:[]});
 const shiftedView=new Uint8Array(backing.buffer,1,baseBytes.length);
 const widerView=new Uint8Array(backing.buffer,1,baseBytes.length+2);
 assert.equal(auditCtrl005Source(shiftedView).ok,false);
 assert.equal(auditCtrl005Source(widerView).ok,false);
});

test('raw audit rejects a noncanonical alternate encoding',()=>{
 const utf16=Buffer.from(`\ufeff${base}`,'utf16le');
 assert.equal(auditCtrl005Source(utf16).ok,false);
});

test('ordinary Buffer and ordinary Uint8Array inputs are admitted',()=>{
 assert.equal(intrinsicGetPrototypeOf(baseBytes),Buffer.prototype);
 assert.equal(intrinsicGetPrototypeOf(new Uint8Array(baseBytes)),Uint8Array.prototype);
 assert.equal(auditCtrl005Source(baseBytes).ok,true);
 assert.equal(auditCtrl005Source(new Uint8Array(baseBytes)).ok,true);
});

test('Uint8Array subclass cannot spoof canonical metadata',()=>{
 let metadataReads=0;
 class MetadataSpoof extends Uint8Array{
  get buffer(){metadataReads++;return baseBytes.buffer;}
  get byteOffset(){metadataReads++;return baseBytes.byteOffset;}
  get byteLength(){metadataReads++;return baseBytes.byteLength;}
 }
 const spoof=new MetadataSpoof(baseBytes);spoof[0]^=1;
 const audit=auditCtrl005Source(spoof);
 assert.equal(audit.ok,false);
 assert.ok(audit.missing.includes('ordinary raw Buffer or Uint8Array input required'));
 assert.equal(metadataReads,0);
});

test('Proxy cannot spoof canonical typed-array storage metadata',()=>{
 let metadataReads=0;
 const changed=new Uint8Array(baseBytes);changed[0]^=1;
 const proxy=new Proxy(changed,{get(target,key){
  if(key==='buffer'){metadataReads++;return baseBytes.buffer;}
  if(key==='byteOffset'){metadataReads++;return baseBytes.byteOffset;}
  if(key==='byteLength'){metadataReads++;return baseBytes.byteLength;}
  return Reflect.get(target,key,target);
 }});
 const audit=auditCtrl005Source(proxy);
 assert.equal(audit.ok,false);
 assert.ok(audit.missing.includes('ordinary raw Buffer or Uint8Array input required'));
 assert.equal(metadataReads,0);
});

test('Proxy-wrapped subclass cannot combine prototype and metadata spoofing',()=>{
 let metadataReads=0;
 class MutatedSubclass extends Uint8Array{
  get buffer(){metadataReads++;return baseBytes.buffer;}
  get byteOffset(){metadataReads++;return baseBytes.byteOffset;}
  get byteLength(){metadataReads++;return baseBytes.byteLength;}
 }
 const changed=new MutatedSubclass(baseBytes);changed[0]^=1;
 const proxy=new Proxy(changed,{
  getPrototypeOf:()=>Uint8Array.prototype,
  get(target,key){
   if(key==='buffer'){metadataReads++;return baseBytes.buffer;}
   if(key==='byteOffset'){metadataReads++;return baseBytes.byteOffset;}
   if(key==='byteLength'){metadataReads++;return baseBytes.byteLength;}
   return Reflect.get(target,key,target);
  },
 });
 assert.equal(auditCtrl005Source(proxy).ok,false);
 assert.equal(metadataReads,0);
});

test('Symbol.toStringTag spoof cannot impersonate a typed array',()=>{
 const spoof=Object.create(Uint8Array.prototype);
 Object.defineProperty(spoof,Symbol.toStringTag,{value:'Uint8Array'});
 assert.equal(auditCtrl005Source(spoof).ok,false);
});

test('ordinary SharedArrayBuffer view is copied when available',()=>{
 if(typeof SharedArrayBuffer!=='function')return;
 const storage=new SharedArrayBuffer(baseBytes.length+8);
 const view=new Uint8Array(storage,4,baseBytes.length);view.set(baseBytes);
 assert.deepEqual(auditCtrl005Source(view),{ok:true,missing:[],structural:[],forbidden:[]});
});

test('detached typed-array input is rejected',()=>{
 if(typeof structuredClone!=='function')return;
 const view=new Uint8Array(baseBytes);
 structuredClone(view.buffer,{transfer:[view.buffer]});
 assert.equal(auditCtrl005Source(view).ok,false);
});

test('post-call mutation of original input cannot change the returned verdict',()=>{
 const input=new Uint8Array(baseBytes);
 const verdict=auditCtrl005Source(input);
 input.fill(0);
 assert.deepEqual(verdict,{ok:true,missing:[],structural:[],forbidden:[]});
 assert.equal(auditCtrl005Source(input).ok,false);
});

test('exact review species hook cannot repair mutated source during capture',()=>{
 const input=new Uint8Array(baseBytes);input[0]^=1;
 const firstByte=input[0];let speciesCalls=0;
 Object.defineProperty(input,'constructor',{value:{
  [Symbol.species](length){speciesCalls++;input[0]^=1;return new Uint8Array(length);},
 }});
 assert.equal(auditCtrl005Source(input).ok,false);
 assert.equal(speciesCalls,0);
 assert.equal(input[0],firstByte);
});

test('constructor and species hooks returning source are never consulted',()=>{
 const input=new Uint8Array(baseBytes);let constructorReads=0,speciesCalls=0;
 const hostile={ [Symbol.species](){speciesCalls++;return input;} };
 Object.defineProperty(input,'constructor',{get(){constructorReads++;input[0]^=1;return hostile;}});
 const verdict=auditCtrl005Source(input);
 assert.deepEqual(verdict,{ok:true,missing:[],structural:[],forbidden:[]});
 assert.equal(constructorReads,0);
 assert.equal(speciesCalls,0);
 assert.equal(input[0],baseBytes[0]);
});

test('captured snapshot is plain, owned, and never aliases source storage',()=>{
 const input=new Uint8Array(baseBytes);
 Object.defineProperty(input,'constructor',{value:{[Symbol.species](){return input;}}});
 const snapshot=captureOrdinaryBytes(input);
 assert.equal(intrinsicGetPrototypeOf(snapshot),Uint8Array.prototype);
 assert.notEqual(snapshot,input);
 assert.notEqual(snapshot.buffer,input.buffer);
 const firstByte=snapshot[0];input[0]^=1;
 assert.equal(snapshot[0],firstByte);
});
