// Explicitly synthetic protocol bytes. This module never executes SQL or Docker.
import * as fs from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {readGrant,EXPECTED_GRANT_SHA256} from './ctrl003-completion-contract.mjs';
import {SOURCE_ROOT,OPERATION_CONTRACT,runtimeBindings,fixedOperations,startOperations,cleanupOperations,suiteOperations} from './ctrl003-completion-phase-contract.mjs';
import {EXPECTED_PHASES,EXPECTED_SQL_INVENTORY} from '../../scripts/test-ctrl003-r1-runtime.mjs';
export const save=(p,x)=>fs.writeFileSync(p,JSON.stringify(x));
export const sha=b=>createHash('sha256').update(b).digest('hex');
export function syntheticOutput(e,context={},raceWinner=true){
 let stdout='',stderr='',status=e.status==='race'?(raceWinner?0:3):e.status;
 switch(e.output){
 case 'empty':break;
 case 'text':case 'marker':stdout=e.value+'\n'+(e.value==='ctrl003-sql-tests-ok'?'ctrl003-completion-view-roles-ok\n':'');break;
 case 'psql-version':stdout='psql (PostgreSQL) 16.15\n';break;
 case 'server-version':stdout='17.11\n';break;
 case 'tool-version':stdout=e.value+' (PostgreSQL) 17.11\n';break;
 case 'image-digest':stdout='Digest: sha256:5d61573b31c206ae538c85893edeb6e320e1a9ffd838c0f9dca927fb6f765fa4\n';break;
 case 'docker-version':stdout=JSON.stringify({Client:{Version:'29.0.0'},Server:{Version:'29.0.0'}});break;
 case 'json-status':stdout=JSON.stringify({status:e.value});break;
 case 'tests':stdout=`ℹ tests ${e.value}\nℹ pass ${e.value}\nℹ fail 0\n`;break;
 case 'readiness':stdout='/var/run/postgresql:5432 - '+(['accepting connections','rejecting connections','no response'][e.value])+'\n';break;
 case 'sql-error':stderr='ERROR: '+e.value[0]+': '+e.value[1]+'\n';break;
 case 'original-runner':stderr='Error: statement unexpectedly succeeded; expected /23514:.*contradictory/\n';break;
 case 'original-counterexample':stderr=`psql:${e.value}:513: ERROR: P0001: statement unexpectedly succeeded; expected /23514:.*contradictory/\n`;break;
 case 'fingerprint':stdout=e.value+'a'.repeat(64)+'\n';if(e.value==='ctrl003-catalog-fingerprint:'){const sections=['columns','constraints','data_state','default_acls','functions',...(context.generation==='original'?[]:['policies']),'relations','roles','triggers','types'];stdout=sections.map(k=>'ctrl003-catalog-section:'+k+':'+'a'.repeat(64)).join('\n')+'\nctrl003-catalog-relkinds:S=1,i=1,r=1,v=1\n'+stdout;}break;
 case 'race':if(raceWinner)stdout=e.value.marker+'\n';else stderr='ERROR: '+e.value.sqlstate+': '+e.value.message+'\n';break;
 case 'tamper':stdout=Array.from({length:9},(_,i)=>'ctrl003-catalog-fingerprint:'+(i%2?'b':'a').repeat(64)).join('\n')+'\nctrl003-completion-catalog-tamper-ok\n';break;
 case 'positive-integer':stdout='4096\n';break;
 case 'backup-hash':stdout='a'.repeat(64)+'  '+e.value+'\n';break;
 default:throw new Error('Synthetic output missing '+e.output);
 }
 return {stdout,stderr,status};
}
export function makeRuntimeFixture({directory,readinessStatuses=[0]}={}){
 const d=directory??fs.mkdtempSync(join(tmpdir(),'ctrl003-operation-fixture-')),grant=readGrant(SOURCE_ROOT),origin=Date.parse(grant.admitted_at)+60000;
 const identity={node_version:'24.19.0',source_root:'/synthetic/source',original_root:'/tmp/ctrl003-original-synthetic',head:'c'.repeat(40),run_id:'123456789',run_attempt:'1',job:'runtime',repository:grant.repository,grant_sha256:EXPECTED_GRANT_SHA256,job_deadline_epoch_ms:origin+18*60000,work_deadline_epoch_ms:origin+16*60000,cleanup_transport_reserve_ms:120000};
 const b=runtimeBindings(identity),registry={schema:'CTRL003_CAPTURE_INVENTORY/v1',captures:[]},phases=[],specs=[];let seq=0,time=origin;
 for(const name of EXPECTED_PHASES){
  const generation=name.split(/[/-]/)[0];let expected;
  if(name.endsWith('-start')){const id=(generation==='original'?'1':'2').repeat(64);expected=startOperations(generation,b,readinessStatuses,id);b.containers[generation]=id;}
  else if(name.endsWith('-cleanup'))expected=cleanupOperations(b.containers[generation],b);
  else if(name.includes('/test-'))expected=suiteOperations(name,b);else expected=fixedOperations(name,b);
  const phase={name,status:'COMPLETE',capture_paths:[]};phases.push(phase);const startTime=time,records=[];let group,groupStart,groupEnd;const races={};
  for(const e of expected){
   const label='boundary-'+String(++seq).padStart(4,'0'),dir=join(d,label);fs.mkdirSync(dir,{recursive:true});let start,end;
   if(e.group==='parent'){start=startTime;end=startTime;}
   else if(e.group&&e.group===group){start=groupStart+1;end=groupEnd+1;time=end+1;}
   else{start=time;end=time+(e.group?10:1);time=end+1;group=e.group;groupStart=start;groupEnd=end;}
   const winner=e.output!=='race'||!races[e.value.group];if(e.output==='race')races[e.value.group]=(races[e.value.group]??0)+1;
   const output=syntheticOutput(e,{generation},winner);
   const m={schema:'CTRL003_BOUNDARY_CAPTURE/v1',command:e.command,args:e.args,cwd:e.cwd,started_at:new Date(start).toISOString(),timeout_ms:e.timeoutMaximum,kill_signal:e.killSignal,environment_sha256:sha('EXPLICIT SYNTHETIC FIXTURE'),input_bytes:0,input_sha256:null,stdout_path:join(dir,'stdout.bin'),stderr_path:join(dir,'stderr.bin'),stdout_file:'stdout.bin',stderr_file:'stderr.bin',capture_complete:true,state:'CLOSED',finished_at:new Date(end).toISOString(),pid:100000+seq,exit_status:output.status,signal:null,error:null,capture_error:null};
   for(const stream of ['stdout','stderr']){const raw=Buffer.from(output[stream]);fs.writeFileSync(join(dir,stream+'.bin'),raw);m[stream+'_bytes']=raw.length;m[stream+'_sha256']=sha(raw);}
   save(join(dir,'metadata.json'),m);records.push(m);phase.capture_paths.push(label+'/metadata.json');registry.captures.push({path:label,command:e.command,args:e.args});specs.push({phase:name,path:label+'/metadata.json',spec:e});
  }
  if(expected[0]?.group==='parent'){records[0].finished_at=new Date(time).toISOString();save(join(d,phase.capture_paths[0]),records[0]);}
  time+=2;
 }
 save(join(d,'capture-inventory.json'),registry);save(join(d,'identity.json'),identity);save(join(d,'runtime-plan.json'),{schema:'CTRL003_RUNTIME_PLAN/v1',phases:EXPECTED_PHASES,expected_sql_inventory:EXPECTED_SQL_INVENTORY,required_operations:OPERATION_CONTRACT});save(join(d,'runtime-phases.json'),phases);save(join(d,'cleanup.json'),{status:'COMPLETE',containers_remaining:0,process_tree_policy:'KILL_PROCESS_GROUPS'});save(join(d,'runtime-result.json'),{status:'RUNTIME_COMPLETE_AWAITING_INDEPENDENT_VERIFICATION',task_state_claim:'NONE',...identity});save(join(d,'original-r1.json'),{original_head:grant.base,runner_status:1,counterexample:{line:513,diagnostic:`psql:${identity.original_root}/db/tests/003_ctrl003.sql:513: ERROR: P0001: statement unexpectedly succeeded; expected /23514:.*contradictory/`,marker:'statement unexpectedly succeeded; expected /23514:.*contradictory/'},instrumentation:'EXPLICIT SYNTHETIC FIXTURE ONLY'});return {directory:d,specs,identity};
}
