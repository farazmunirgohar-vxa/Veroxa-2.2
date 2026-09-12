// Independent non-SQL oracle. Every process-shaped specimen is SYNTHETIC.
// Expected status 3 is fixed from PostgreSQL ON_ERROR_STOP documentation,
// not computed from either implementation's command inventory.
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]),read=p=>fs.readFileSync(join(root,p),'utf8');
const runner=read('scripts/test-ctrl004-postgres.mjs'),evidence=read('ci/regressions/ctrl004-evidence.mjs'),bootstrap=read('db/bootstrap/bootstrap_ctrl004.psql');
const op=await import(pathToFileURL(join(root,'ci/regressions/ctrl004-operations.mjs'))),base=await import(pathToFileURL(join(root,'ci/regressions/ctrl003-completion-phase-contract.mjs')));
const rows=[],check=(label,fn)=>{try{fn();rows.push({label,status:'PASS',simulation:'SYNTHETIC'});}catch(e){rows.push({label,status:'FAIL',error:e.message,simulation:'SYNTHETIC'});}};
const ids=['missing-checksum-001','missing-checksum-002','missing-checksum-003','missing-checksum-004','wrong-checksum-001','missing-predecessor-001','wrong-checksum-002','missing-predecessor-002','wrong-checksum-003','missing-predecessor-003','wrong-checksum-004'];
for(const [i,id]of ids.entries())check('supported denial guard '+id,()=>{assert.ok(bootstrap.includes(`RAISE EXCEPTION USING ERRCODE='V4${String(i+1).padStart(3,'0')}', MESSAGE='CTRL004_DENIED ${id}'`),'guard must raise its exact deliberate SQL error');});
const binding={root,hashes:['a','b','c','d'].map(x=>x.repeat(64)),container:'a'.repeat(64),run_id:'1'};
const specimen={status:3,captureComplete:true,signal:null,error:null,stdout:'BEGIN\nchecksum conflict\nROLLBACK\n',stderr:`psql:${join(root,'db/bootstrap/bootstrap_ctrl004.psql')}:66: ERROR:  V4011: CTRL004_DENIED wrong-checksum-004\nCONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE\nLOCATION:  exec_stmt_raise, pl_exec.c:3905\n`};
const runnerNew=runner.includes('export function verifyBootstrapResult');
let live;
if(runnerNew)live=(await import(pathToFileURL(join(root,'scripts/test-ctrl004-postgres.mjs')))).verifyBootstrapResult;
else{const line=runner.split('\n').find(l=>l.includes("else if(name==='checksum-conflict')"));assert.ok(line,'old diagnosed runner consumer is present');live=(r,id)=>vm.runInNewContext(line.trim().replace(/^else /,''),{name:'checksum-conflict',r});}
let saved;
if(evidence.includes('export function verifyBootstrapEvidence'))saved=(await import(pathToFileURL(join(root,'ci/regressions/ctrl004-evidence.mjs')))).verifyBootstrapEvidence;
else{const lines=evidence.split('\n').filter(l=>l.includes('if(m.exit_status!==')||l.includes("if(p.name==='checksum-conflict'"));assert.equal(lines.length,2);saved=(r,id)=>vm.runInNewContext(lines.join('\n'),{p:{name:'checksum-conflict'},m:{exit_status:r.status},out:r.stdout,err:r.stderr});}
let operations;
if(op.verifyBootstrapOperation)operations=op.verifyBootstrapOperation;
else operations=(r,id)=>{const e=op.expectedOperations('checksum-conflict',binding,[],()=>''),m=e.map(x=>({...x,exit_status:r.status,capture_complete:r.captureComplete,signal:r.signal,error:r.error,capture_error:null,started_at:'2026-01-01T00:00:00.000Z',finished_at:'2026-01-01T00:00:00.001Z',timeout_ms:1000,kill_signal:x.killSignal}));return base.verifyOperations(e,m,(_,s)=>s==='stdout'?r.stdout:r.stderr);};
for(const [name,consume]of [['runner',live],['operations',operations],['evidence',saved]]){
 check(name+' accepts documented nonzero exact identity',()=>consume(specimen,'wrong-checksum-004'));
 check(name+' rejects observed exit0 warning rollback',()=>assert.throws(()=>consume({...specimen,status:0,stderr:'psql:bootstrap_ctrl004.psql:66: warning: \\quit: extra argument "4" ignored\n',stdout:'BEGIN\nchecksum conflict\nROLLBACK\n'},'wrong-checksum-004')));
}
const phaseLine=runner.split('\n').find(l=>l.startsWith(' const phase='));assert.ok(phaseLine,'actual phase closure declaration required');
const all=[],phases=[],snapshots=[];
const phase=vm.runInNewContext(phaseLine+'\nphase',{files:()=>all,evidence:'/evidence',relative:(_,p)=>p.slice(10),phases,save:(_,v)=>snapshots.push(JSON.parse(JSON.stringify(v))),Set,Date});
try{await phase('checksum-conflict',()=>{all.push('/evidence/authority/metadata.json','/evidence/psql/metadata.json');throw Error('SYNTHETIC denial assertion mismatch');});}catch{}
check('throwing phase retains all captures and closes FAILED',()=>{assert.equal(phases[0].status,'FAILED');assert.deepEqual(Array.from(phases[0].capture_paths),['authority/metadata.json','psql/metadata.json']);assert.equal(phases[0].error,'SYNTHETIC denial assertion mismatch');assert.ok(phases[0].finished_at);});
console.log(JSON.stringify({schema:'CTRL004-INDEPENDENT-DEFECT-ORACLE/v1',source_root:root,sql_executed:false,expected_denial_exit_status:3,rows},null,2));
process.exitCode=rows.some(r=>r.status==='FAIL')?1:0;
