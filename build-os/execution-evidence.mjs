import { createHash } from 'node:crypto';

// Pure input checking only. A successful return is NOT a PASS or authenticated receipt.
const MAX_JSON = 1024 * 1024;
const MAX_FILE = 8 * 1024 * 1024;
const MAX_TOTAL = 32 * 1024 * 1024;
const MAX_FILES = 1024;
const MAX_ITEMS = 512;
const CONTEXT = ['taskId','taskVersion','attemptId','baseCommit','environment','wave','epoch','leaseId','fence','authorizationId','authorizationVersion','locks'];
const ATTEMPT = [...CONTEXT,'candidateCommit','candidateTree'];
const DIGEST = /^[0-9a-f]{64}$/;
const OID = /^[0-9a-f]{40}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,127}$/;

function fail(reason) {
  const error = new Error(`Execution evidence denied: ${reason}`);
  error.code = 'ERR_EXECUTION_EVIDENCE';
  throw error;
}
function check(ok, reason) { if (!ok) fail(reason); }
function shape(o, fields) {
  check(o !== null && typeof o === 'object' && !Array.isArray(o), 'object required');
  const proto = Object.getPrototypeOf(o);
  check(proto === Object.prototype || proto === null, 'plain object required');
  const keys = Reflect.ownKeys(o);
  check(keys.length === fields.length && keys.every(k => typeof k === 'string' && fields.includes(k)), 'unexpected or missing fields');
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(o, key);
    check(d && 'value' in d && d.enumerable, 'data properties required');
  }
}
function list(value, max, allowEmpty = false) {
  check(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype, 'array required');
  check(value.length <= max && (allowEmpty || value.length > 0), 'array count limit');
  check(Reflect.ownKeys(value).length === value.length + 1, 'array holes or extra properties');
  for (let i=0;i<value.length;i++) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    check(d && 'value' in d && d.enumerable, 'array data required');
  }
  return value;
}
function id(value) { check(typeof value === 'string' && ID.test(value), 'invalid identity'); return value; }
function integer(value) { check(Number.isSafeInteger(value) && value > 0, 'positive safe integer required'); return value; }
function digest(value) { check(typeof value === 'string' && DIGEST.test(value), 'invalid SHA-256'); return value; }
function oid(value) { check(typeof value === 'string' && OID.test(value), 'invalid Git OID'); return value; }
function path(value) {
  check(typeof value === 'string' && value.length <= 512 && value.length > 0, 'path size');
  const parts = value.split('/');
  check(parts.length <= 32 && parts.every(p => p.length > 0 && p.length <= 128 && /^[A-Za-z0-9_.-]+$/.test(p) && p !== '.' && p !== '..' && p.toLowerCase() !== '.git' && !p.endsWith('.') && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p)), 'unsafe path');
  return value;
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function raw(value, max) {
  check(Buffer.isBuffer(value), 'Buffer bytes required');
  check(!(value.buffer instanceof SharedArrayBuffer), 'shared byte storage denied');
  check(value.length > 0 && value.length <= max, 'byte size limit');
  return Buffer.from(value);
}
function canonical(value, depth=0, budget={nodes:0}) {
  check(depth <= 20 && ++budget.nodes <= 20000, 'JSON structural limit');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') { check(Number.isSafeInteger(value) && !Object.is(value,-0), 'JSON integer required'); return value; }
  if (typeof value === 'string') { check(value.length <= 8192 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value), 'invalid JSON string'); return value; }
  if (Array.isArray(value)) return value.map(v => canonical(v,depth+1,budget));
  check(value !== null && typeof value === 'object', 'invalid JSON value');
  const out = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    check(!['__proto__','constructor','prototype'].includes(key), 'reserved JSON key');
    canonical(key,depth+1,budget);
    out[key]=canonical(value[key],depth+1,budget);
  }
  return out;
}
const encode = value => Buffer.from(JSON.stringify(canonical(value)));
function json(value) {
  const b = raw(value,MAX_JSON);
  let text, parsed;
  try { text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b); parsed=JSON.parse(text); }
  catch { fail('invalid UTF-8 JSON'); }
  check(encode(parsed).equals(b), 'noncanonical JSON or duplicate keys');
  return parsed;
}
function uniqueStrings(values, validator, max) {
  const result = list(values,max).map(validator);
  check(new Set(result).size === result.length, 'duplicate identifier');
  return [...result].sort();
}
function paths(values) {
  const result=uniqueStrings(values,path,MAX_FILES);
  check(new Set(result.map(p=>p.toLowerCase())).size===result.length,'case-ambiguous paths');
  const folded=new Set(result.map(p=>p.toLowerCase()));
  for(const p of folded) {
    const parts=p.split('/');
    for(let n=1;n<parts.length;n++)check(!folded.has(parts.slice(0,n).join('/')),'file/directory collision');
  }
  return result;
}
function context(value, candidate=false) {
  shape(value,candidate?ATTEMPT:CONTEXT);
  const out={};
  for(const key of candidate?ATTEMPT:CONTEXT) {
    out[key]=key==='locks'?uniqueStrings(value[key],id,MAX_ITEMS):['taskVersion','wave','epoch','fence','authorizationVersion'].includes(key)?integer(value[key]):['baseCommit','candidateCommit','candidateTree'].includes(key)?oid(value[key]):id(value[key]);
  }
  return out;
}
function same(a,b,reason) { check(encode(a).equals(encode(b)),reason); }
function descriptors(value) {
  const rows=list(value,MAX_FILES).map(f=>{
    shape(f,['path','mode','size','sha256']);
    path(f.path);check(f.mode==='100644'||f.mode==='100755','regular file mode required');
    check(Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=MAX_FILE,'file size limit');digest(f.sha256);
    return {...f};
  });
  paths(rows.map(f=>f.path));
  check(rows.reduce((n,f)=>n+f.size,0)<=MAX_TOTAL,'total byte limit');
  return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
function files(value, expected) {
  const rows=list(value,MAX_FILES).map(f=>{
    shape(f,['path','mode','bytes']);path(f.path);check(f.mode==='100644'||f.mode==='100755','regular file mode required');
    check(Buffer.isBuffer(f.bytes),'Buffer file bytes required');
    check(!(f.bytes.buffer instanceof SharedArrayBuffer),'shared file byte storage denied');
    check(f.bytes.length<=MAX_FILE,'file byte limit');
    return {path:f.path,mode:f.mode,bytes:f.bytes};
  });
  paths(rows.map(f=>f.path));
  check(rows.reduce((n,f)=>n+f.bytes.length,0)<=MAX_TOTAL,'total file byte limit');
  // Preflight the complete byte budget before allocating any file snapshots.
  for(const row of rows)row.bytes=Buffer.from(row.bytes);
  const actual=descriptors(rows.map(f=>({path:f.path,mode:f.mode,size:f.bytes.length,sha256:sha(f.bytes)})));
  same(actual,expected,'actual file bytes do not match frozen manifest');
  return rows;
}
function freeze(value) { for(const v of Object.values(value)) if(v&&typeof v==='object')freeze(v);return Object.freeze(value); }

export function validateExecutionEvidence(input, trustedPrincipals) {
  shape(input,['contractBytes','expectedContractSha256','attempt','candidateManifest','expectedCandidateManifestSha256','candidateFiles','review','evidenceFiles']);
  shape(trustedPrincipals,['executorPrincipalId','verifierPrincipalId']);
  const executor=id(trustedPrincipals.executorPrincipalId), verifier=id(trustedPrincipals.verifierPrincipalId);
  check(executor!==verifier,'executor and verifier must differ');
  const contractBytes=raw(input.contractBytes,MAX_JSON), contractHash=digest(input.expectedContractSha256);
  check(sha(contractBytes)===contractHash,'contract hash mismatch');
  const contract=json(contractBytes);
  shape(contract,['schema','context','sourceScope','requiredTests','requiredCriteria']);
  check(contract.schema==='VXA-EXECUTION-CONTRACT/v1','contract schema');
  const requiredContext=context(contract.context), sourceScope=paths(contract.sourceScope);
  const requiredTests=uniqueStrings(contract.requiredTests,id,MAX_ITEMS), requiredCriteria=uniqueStrings(contract.requiredCriteria,id,MAX_ITEMS);
  const attempt=context(input.attempt,true), attemptBase=Object.fromEntries(CONTEXT.map(k=>[k,attempt[k]]));
  same(attemptBase,requiredContext,'attempt differs from frozen contract');
  const candidateBytes=raw(input.candidateManifest,MAX_JSON), candidateHash=digest(input.expectedCandidateManifestSha256);
  check(sha(candidateBytes)===candidateHash,'candidate manifest hash mismatch');
  const candidate=json(candidateBytes);
  shape(candidate,['schema','contractSha256','attempt','files']);
  check(candidate.schema==='VXA-CANDIDATE-MANIFEST/v1'&&candidate.contractSha256===contractHash,'candidate contract binding');
  same(context(candidate.attempt,true),attempt,'candidate attempt binding');
  const candidateDescriptors=descriptors(candidate.files);
  same(candidateDescriptors.map(f=>f.path),sourceScope,'candidate source scope');
  files(input.candidateFiles,candidateDescriptors);
  const review=json(input.review);
  shape(review,['schema','verdict','executorPrincipalId','verifierPrincipalId','attempt','contractSha256','candidateManifestSha256','evidenceManifest']);
  check(review.schema==='VXA-INDEPENDENT-REVIEW/v1'&&review.verdict==='PASS','review must be PASS');
  check(review.executorPrincipalId===executor&&review.verifierPrincipalId===verifier,'review principal binding');
  check(review.contractSha256===contractHash&&review.candidateManifestSha256===candidateHash,'review hash binding');
  same(context(review.attempt,true),attempt,'review attempt binding');
  const evidenceDescriptors=descriptors(review.evidenceManifest);
  check(evidenceDescriptors.length===requiredTests.length+requiredCriteria.length,'evidence count differs from requirements');
  const receipts=files(input.evidenceFiles,evidenceDescriptors), seen={test:new Set(),criterion:new Set()};
  for(const file of receipts) {
    const receipt=json(file.bytes);
    shape(receipt,['schema','kind','id','outcome','attempt','contractSha256','candidateManifestSha256']);
    check(receipt.schema==='VXA-EXECUTION-RECEIPT/v1'&&receipt.outcome==='PASS','non-PASS receipt');
    check(receipt.kind==='test'||receipt.kind==='criterion','receipt kind');id(receipt.id);
    const required=receipt.kind==='test'?requiredTests:requiredCriteria;
    check(required.includes(receipt.id)&&!seen[receipt.kind].has(receipt.id),'unexpected or duplicate receipt identity');
    check(receipt.contractSha256===contractHash&&receipt.candidateManifestSha256===candidateHash,'receipt hash binding');
    same(context(receipt.attempt,true),attempt,'receipt attempt binding');seen[receipt.kind].add(receipt.id);
  }
  check(seen.test.size===requiredTests.length&&seen.criterion.size===requiredCriteria.length,'missing required proof');
  return freeze({status:'CLOSEOUT_INPUTS_VALIDATED',atomicPass:false,authorityGranted:false,identityAuthenticated:false,attempt,contractSha256:contractHash,candidateManifestSha256:candidateHash,evidenceManifestSha256:sha(encode(evidenceDescriptors)),executorPrincipalId:executor,verifierPrincipalId:verifier,validatedTests:requiredTests,validatedCriteria:requiredCriteria});
}
