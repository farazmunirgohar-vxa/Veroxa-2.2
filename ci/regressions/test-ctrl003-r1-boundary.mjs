import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createBoundaryCapture, verifyCaptureTree, transportEvidence, decodeEvidence } from '../../scripts/test-ctrl003-r1-runtime.mjs';
const temp=()=>fs.mkdtempSync(join(tmpdir(),'ctrl003-boundary-test-'));
const read=r=>JSON.parse(fs.readFileSync(r.evidence??r.captureEvidence,'utf8'));
const done=c=>new Promise((resolve,reject)=>{c.on('error',reject);c.on('close',()=>resolve(c));});
for(const kind of ['sync','async']) test(`${kind}: exact raw binary streams beyond old buffer limits, stdin and environment`,async()=>{
 const d=temp(),capture=createBoundaryCapture(d), size=5*1024*1024+137;
 const code=`const fs=require('fs'); const input=fs.readFileSync(0); process.stdout.write(Buffer.concat([input,Buffer.from(process.env.BOUNDARY_LABEL),Buffer.alloc(${size},255)]));process.stderr.write(Buffer.alloc(${size},128));`;
 const opts={env:{...process.env,BOUNDARY_LABEL:'label'},encoding:'utf8',timeout:5000,maxBuffer:32};
 let r;
 if(kind==='sync')r=capture.spawnSync(process.execPath,['-e',code],{...opts,input:Buffer.from([0,254])});
 else {r=capture.spawn(process.execPath,['-e',code],opts);r.stdin.end(Buffer.from([0,254]));await done(r);}
 const m=read(r);assert.equal(m.capture_complete,true);assert.equal(m.stdout_bytes,size+7);assert.deepEqual(fs.readFileSync(m.stdout_path).subarray(0,7),Buffer.from([0,254,...Buffer.from('label')]));assert.equal(fs.readFileSync(m.stderr_path).length,size);assert.equal(fs.readFileSync(m.stderr_path).every(b=>b===128),true);verifyCaptureTree(d);
});
test('nonzero expected SQL-style exit retains complete streams and status',()=>{const c=createBoundaryCapture(temp());const r=c.spawnSync(process.execPath,['-e',"process.stderr.write('statement unexpectedly succeeded');process.exitCode=3"],{encoding:'utf8'});assert.equal(r.status,3);assert.equal(r.stderr,'statement unexpectedly succeeded');assert.equal(read(r).capture_complete,true);});
test('transport preserves binary, empty streams and metadata with timestamped logs',()=>{const d=temp(),c=createBoundaryCapture(d);c.spawnSync(process.execPath,['-e',"require('fs').writeFileSync(1,Buffer.from([0,255,128,13,10]))"]);const lines=[];const manifest=transportEvidence(d,l=>lines.push('2026-09-09T03:00:00Z '+l));const recovered=temp();assert.deepEqual(decodeEvidence(lines.join('\n'),recovered),manifest);for(const m of manifest)assert.deepEqual(fs.readFileSync(join(d,m.path)),fs.readFileSync(join(recovered,m.path)));});
test('transport rejects missing completion, missing/duplicate/corrupt chunks',()=>{const d=temp(),c=createBoundaryCapture(d);c.spawnSync(process.execPath,['-e',"process.stdout.write('evidence')"]);const lines=[];transportEvidence(d,l=>lines.push(l));const i=lines.findIndex(l=>l.startsWith('VXA_EVIDENCE_CHUNK'));for(const bad of [lines.slice(0,-1),lines.filter((_,n)=>n!==i),[...lines.slice(0,i),lines[i],...lines.slice(i)],lines.map((l,n)=>n===i?l+'AAAA':l)])assert.throws(()=>decodeEvidence(bad.join('\n'),temp()));});
// Fail-closed cases execute in separate processes, because the boundary's fatal latch must
// force the process exit even when an old runner might treat matching stderr as expected.
for(const scenario of ['spawn','timeout','signal','missing','metadata'])test(`${scenario}: incomplete evidence cannot leave process successful`,()=>{
 const d=temp();const module=new URL('../../scripts/test-ctrl003-r1-runtime.mjs',import.meta.url).href;
 const cases={spawn:"c.spawnSync('/definitely-missing-ctrl003',[])",timeout:"c.spawnSync(process.execPath,['-e',`process.stderr.write('expected SQL text');setInterval(()=>{},1000)`],{timeout:100,killSignal:'SIGTERM'})",signal:"c.spawnSync(process.execPath,['-e',`process.kill(process.pid,'SIGTERM')`])",missing:"const r=c.spawnSync(process.execPath,['-e',`process.stdout.write('x')`]);fs.unlinkSync(JSON.parse(fs.readFileSync(r.evidence)).stdout_path);verifyCaptureTree(d)",metadata:"const r=c.spawnSync(process.execPath,['-e',`process.stdout.write('x')`]);fs.writeFileSync(r.evidence,'{}');verifyCaptureTree(d)"};
 const code=`import * as fs from 'node:fs';import {createBoundaryCapture,installBoundaryCapture,verifyCaptureTree} from ${JSON.stringify(module)};const d=${JSON.stringify(d)};installBoundaryCapture(d);const c=createBoundaryCapture(d);${cases[scenario]}`;
 const native=process.getBuiltinModule('child_process');const r=native.spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8'});assert.notEqual(r.status,0);assert.throws(()=>verifyCaptureTree(d));
});
test('sync child timeout preserves caller SIGTERM semantics',()=>{const d=temp();const module=new URL('../../scripts/test-ctrl003-r1-runtime.mjs',import.meta.url).href;const code=`import {createBoundaryCapture} from ${JSON.stringify(module)};const r=createBoundaryCapture(${JSON.stringify(d)}).spawnSync(process.execPath,['-e','setInterval(()=>{},1000)'],{timeout:100,killSignal:'SIGTERM'});console.log(r.signal)`;const r=process.getBuiltinModule('child_process').spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8'});assert.equal(r.stdout.trim(),'SIGTERM');});
for(const scenario of ['async-spawn','async-timeout','async-unlinked'])test(`${scenario}: async incomplete capture forces nonzero exit`,()=>{
 const d=temp(),module=new URL('../../scripts/test-ctrl003-r1-runtime.mjs',import.meta.url).href;
 const launch=scenario==='async-spawn'?"c.spawn('/definitely-missing-ctrl003',[])":"c.spawn(process.execPath,['-e',`process.stdout.write('partial');setTimeout(()=>{},500)`],{timeout:"+(scenario==='async-timeout'?50:2000)+"})";
 const unlink=scenario==='async-unlinked'?"setTimeout(()=>{for(const n of fs.readdirSync(d))if(fs.statSync(d+'/'+n).isDirectory())fs.unlinkSync(d+'/'+n+'/stdout.bin')},20);":"";
 const code=`import * as fs from 'node:fs';import {createBoundaryCapture,installBoundaryCapture} from ${JSON.stringify(module)};const d=${JSON.stringify(d)};installBoundaryCapture(d);const c=createBoundaryCapture(d);const r=${launch};r.on('error',()=>{});${unlink}`;
 const r=process.getBuiltinModule('child_process').spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:5000});assert.equal(r.status,86);assert.throws(()=>verifyCaptureTree(d));
});
test('preload intercepts both named ESM spawn bindings and suppressed psql/Docker output',()=>{
 const d=temp(),bin=join(d,'bin');fs.mkdirSync(bin);for(const name of ['psql','docker'])fs.writeFileSync(join(bin,name),'#!/bin/sh\nprintf "raw-'+name+'"\nprintf "stderr-'+name+'" >&2\n',{mode:0o700});
 const module=new URL('../../scripts/test-ctrl003-r1-runtime.mjs',import.meta.url).pathname;
 const code="import {spawn,spawnSync} from 'node:child_process';spawnSync('docker',['exec','synthetic']);spawnSync('psql',['--version']);const c=spawn('psql',['synthetic'],{stdio:['ignore','pipe','pipe']});c.on('error',()=>{});";
 const captures=join(d,'captures');const r=process.getBuiltinModule('child_process').spawnSync(process.execPath,['--import',module,'--input-type=module','-e',code],{env:{...process.env,PATH:bin+':'+process.env.PATH,CTRL003_CAPTURE_HOOK:'YES',CTRL003_BOUNDARY_DIR:captures},encoding:'utf8'});
 assert.equal(r.status,0);assert.equal(r.stdout,'');const paths=verifyCaptureTree(captures).filter(p=>p.endsWith('/metadata.json'));assert.equal(paths.length,3);for(const p of paths){const m=JSON.parse(fs.readFileSync(p));assert.equal(fs.readFileSync(m.stdout_path,'utf8'),'raw-'+m.command);assert.equal(fs.readFileSync(m.stderr_path,'utf8'),'stderr-'+m.command);}
});
test('event guard rejects creation/reopen, wrong repo/PR/head/base, and reruns',async()=>{
 const {validateRuntimeEvent}=await import('../../scripts/test-ctrl003-r1-runtime.mjs');
 const expected={pr:5,repository:'farazmunirgohar-vxa/Veroxa-2.2',head:'a'.repeat(40),runAttempt:'1'};
 const event={action:'synchronize',after:expected.head,pull_request:{number:5,draft:true,state:'open',head:{ref:'fix/ctrl003-r1-manual-runtime-20260909',sha:expected.head,repo:{id:1353041974,full_name:expected.repository}},base:{ref:'build/gate1-ctrl-003',sha:'d3b85935878bb884185bc01234ed92aeaf8f9621',repo:{id:1353041974,full_name:expected.repository}}}};
 assert.equal(validateRuntimeEvent(event,expected),true);
 for(const alter of [e=>e.action='opened',e=>e.action='reopened',e=>e.after='b'.repeat(40),e=>e.pull_request.number++,e=>e.pull_request.draft=false,e=>e.pull_request.head.repo.id++,e=>e.pull_request.head.ref='other',e=>e.pull_request.base.sha='b'.repeat(40),e=>e.pull_request.base.ref='main']){const e=structuredClone(event);alter(e);assert.throws(()=>validateRuntimeEvent(e,expected));}
 assert.throws(()=>validateRuntimeEvent(event,{...expected,runAttempt:'2'}));
});
test('original R1 predicate requires exact changed-budget source line, not an earlier matching diagnostic',async()=>{
 const {assertOriginalCounterexample}=await import('../../scripts/test-ctrl003-r1-runtime.mjs');
 const sql="prior\n-- R1 baseline-portable regression: only original public API and original fixture.\nSELECT\n'BOUNDARY-AFTER-WRITE', repeat('7',64), 6, false,\n'coord-event:checkpoint-commit'\n'23514:.*contradictory');\n";
 const marker='statement unexpectedly succeeded; expected /23514:.*contradictory/';const path='/tmp/original/db/tests/003_ctrl003.sql';const good=`psql:${path}:6: ERROR: ${marker}`;
 assert.equal(assertOriginalCounterexample(sql,good,path,3).line,6);
 for(const [err,status]of [[good.replace(':6:',':3:'),3],[good.replace(marker,'column missing'),3],[good,0],[good.replace('003_ctrl003.sql','002_ctrl002.sql'),3]])assert.throws(()=>assertOriginalCounterexample(sql,err,path,status));
});
