// Independent closed command protocol; runner journals cannot define expectations.
import {join,dirname} from 'node:path';
import * as fs from 'node:fs';
import {operation,suiteOperations,cleanupOperations,verifyOperations} from './ctrl003-completion-phase-contract.mjs';
import {verifyBootstrapCapture,BOOTSTRAP_DENIALS,DENIAL_CASES,DENIAL_DATABASE,DENIAL_FIXTURE,denialVariables,parseDenialState} from './ctrl004-source-contract.mjs';
export function verifyBootstrapOperation(r,id){return verifyBootstrapCapture(r,id);}
import {SQL_PHASES,IMAGE,canonical} from './ctrl004-runtime-contract.mjs';
export function expectedOperations(name,b,records,read){
 const {root,hashes,container,run_id}=b;
 const op=(c,a,o={})=>operation(c,a,{cwd:root,timeoutMaximum:60000,...o});
 const vars=Object.fromEntries(hashes.map((h,i)=>['ctrl00'+(i+1)+'_migration_sha256',h]));
 const sql=(file,v={},db='ctrl003_ci',user='postgres',o={})=>op('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',`postgresql://${user}@127.0.0.1:5432/${db}`,...Object.entries(v).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',join(root,file.endsWith('.psql')?'db/bootstrap':'db/tests',file)],o);
 const bootstrap={failure:{status:3,output:'sql-error',value:['22012','division by zero']},install:{output:'marker',value:'ctrl004-bootstrap-ok'},noop:{output:'marker',value:'ctrl004-bootstrap-ok'},'checksum-conflict':{status:3,output:'sql-error',value:['V4011','CTRL004_DENIED wrong-checksum-004']}};
 const markers={absence:'ctrl004-absent-ok','failure-absence':'ctrl004-absent-ok',setup:'ctrl004-setup-ok','role-forgery':'ctrl004-principal-forgery-ok',adversarial:'ctrl004-adversarial-sql-ok','race-setup':'ctrl004-race-setup-ok','race-verify':'ctrl004-races-ok','restore-catalog':'ctrl004-catalog-readback-ok'};
 if(name.startsWith('predecessor-')){
  const script=['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'][Number(name.at(-1))-1];
  const expected=suiteOperations('repaired/'+script,{root,hashes:{repaired:hashes},containers:{repaired:container}});
  // CTRL004 executes the Runtime011 lease harness with a fixed ten-second
  // lease. Keep the historical CTRL003 completion protocol unchanged; update
  // both named lease contenders here, without deriving expectations from captures.
  if(name==='predecessor-003')for(const e of expected){
   if(e.group==='lease')e.args=['-X','--set','ON_ERROR_STOP=1','--dbname','postgresql://postgres@127.0.0.1:5432/ctrl003_ci','--set','lease_race=1','--set','lease_race_seconds=10','--file',join(root,'db/tests',e.value.marker==='ctrl003-lease-race-contender-a-ok'?'ctrl003_disjoint_contender_a.sql':'ctrl003_disjoint_contender_b.sql')];
  }
  expected[0].args=['--import',join(root,'ci/regressions/ctrl004-preload.mjs'),join(root,'scripts',script)];return expected;
 }
 if(name==='start'){
  const readiness=records.slice(2,-1);if(readiness.length<1||readiness.length>30||readiness.at(-1).exit_status!==0||readiness.slice(0,-1).some(x=>![1,2].includes(x.exit_status)))throw Error('bounded readiness inventory');
  return [op('docker',['pull',IMAGE],{output:'image-digest',timeoutMaximum:90000}),op('docker',['run','--name',`ctrl004-${run_id}`,'--detach','--rm','--publish','127.0.0.1:5432:5432','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_DB=ctrl003_ci',IMAGE],{output:'text',value:container}),...readiness.map(m=>op('docker',['exec',container,'pg_isready','-U','postgres','-d','ctrl003_ci'],{status:m.exit_status,output:'readiness',value:m.exit_status,timeoutMaximum:5000})),op('docker',['exec',container,'psql','-U','postgres','-d','ctrl003_ci','-X','-Atc','SHOW server_version'],{output:'server-version'})];
 }
 if(name==='checksum-conflict'){
  const result=[],fixture=(action,id='NONE',target=DENIAL_DATABASE,opts={})=>sql(DENIAL_FIXTURE,{denial_action:action,denial_case:id},target,'postgres',{output:'marker',value:'ctrl004-denial-'+action+'-ok',...opts});
  const state=(target,opts)=>fixture(target==='ctrl003_ci'?'primary-state':'state','NONE',target,{output:'fingerprint',value:'ctrl004-denial-state:',...opts});
  result.push(state('ctrl003_ci',{bind:'denial-primary'}));
  result.push(op('docker',['exec',container,'createdb','--host','127.0.0.1','--port','5432','--username','postgres','--no-password','--maintenance-db','postgres','--template','ctrl003_ci',DENIAL_DATABASE]));
  result.push(fixture('init'),state(DENIAL_DATABASE,{bind:'denial-restored'}));
  for(const id of DENIAL_CASES){
   const spec=BOOTSTRAP_DENIALS.find(x=>x.id===id),key='denial-before:'+id;
   const boot=sql('bootstrap_ctrl004.psql',denialVariables(vars,id),DENIAL_DATABASE,'postgres',spec?{status:3,output:'sql-error',value:[spec.sqlstate,spec.message]}:{output:'marker',value:'ctrl004-bootstrap-ok'});boot.bootstrap_case=id;
   result.push(fixture('setup',id),state(DENIAL_DATABASE,{bind:key}),boot,state(DENIAL_DATABASE,{equals:key}),fixture('release'),fixture('restore',id),state(DENIAL_DATABASE,{equals:'denial-restored'}));
  }
  result.push(op('docker',['exec',container,'dropdb','--host','127.0.0.1','--port','5432','--username','postgres','--no-password','--maintenance-db','postgres',DENIAL_DATABASE]));
  result.push(fixture('absent','NONE','postgres'),state('ctrl003_ci',{equals:'denial-primary'}));
  return result;
 }
 if(SQL_PHASES[name]){
  const early=['absence','failure','failure-absence','install','fingerprint-before-noop','noop','fingerprint-after-noop','checksum-conflict','setup','role-forgery','adversarial','race-setup'].includes(name);
  const v=early?{...vars,...(name==='failure'?{ctrl004_test_fail_after_migration:'1'}:{}),...(name==='checksum-conflict'?{ctrl004_migration_sha256:'0'.repeat(64)}:{})}:{};
  const opts=bootstrap[name]??(name.startsWith('fingerprint-')?{output:'fingerprint',value:'ctrl004-fingerprint:'}:{output:'marker',value:markers[name]});
  return [sql(SQL_PHASES[name],v,['restore-catalog','fingerprint-after-restore'].includes(name)?'ctrl004_ci_restore':'ctrl003_ci',name==='role-forgery'?'ctrl004_test_actor':'postgres',opts)];
 }
 const pairs={'budget-race':['AUTH-RACE-BUDGET','synthetic.inspect','NONE'],'consent-race':['AUTH-RACE-CONSENT','synthetic.prepare','CONSENT-RACE-001']};
 if(pairs[name]){const [id,action,consent]=pairs[name];return ['A','B'].map(w=>sql('ctrl004_race_decide.sql',{authorization_id:id,request_id:'REQUEST-'+name.toUpperCase()+'-'+w,action_name:action,consent_id:consent},'ctrl003_ci','postgres',{group:name,output:'marker',value:'ctrl004-race-decision-finished',timeoutMaximum:30000}));}
 if(name==='revocation-race')return [sql('ctrl004_race_revoke.sql',{},'ctrl003_ci','postgres',{group:name,output:'marker',value:'ctrl004-race-revocation-finished',timeoutMaximum:30000}),sql('ctrl004_race_decide.sql',{authorization_id:'AUTH-RACE-REVOKE',request_id:'REQUEST-REVOKE-RACE',action_name:'synthetic.inspect',consent_id:'NONE'},'ctrl003_ci','postgres',{group:name,output:'marker',value:'ctrl004-race-decision-finished',timeoutMaximum:30000})];
 const conn=['--host','127.0.0.1','--port','5432','--username','postgres','--no-password'],docker=(a,o)=>op('docker',['exec',container,...a],o);
 if(name==='backup')return [docker(['pg_dump',...conn,'--dbname','ctrl003_ci','--format','custom','--file','/tmp/ctrl004.dump'],{output:'empty'}),docker(['stat','-c','%s','/tmp/ctrl004.dump'],{output:'positive-integer',maximum:16777216}),docker(['sha256sum','/tmp/ctrl004.dump'],{output:'backup-hash',value:'/tmp/ctrl004.dump'})];
 if(name==='restore')return [docker(['createdb',...conn,'--maintenance-db','postgres','--template','template0','ctrl004_ci_restore'],{output:'empty'}),docker(['pg_restore',...conn,'--dbname','ctrl004_ci_restore','--exit-on-error','--single-transaction','/tmp/ctrl004.dump'],{output:'empty'})];
 if(name==='cleanup')return cleanupOperations(container,{root});
 throw Error('no closed operation phase '+name);
}
export function verifyRequiredOperations(name,b,records,read){
 const expected=expectedOperations(name,b,records,read);verifyOperations(expected,records,read);
 for(const [i,e]of expected.entries()){
  const m=records[i],id=e.bootstrap_case??(['install','noop'].includes(name)?name:null);
  if(id)verifyBootstrapOperation({status:m.exit_status,captureComplete:m.capture_complete,signal:m.signal,error:m.error,stdout:read(m,'stdout'),stderr:read(m,'stderr')},id);
  if(e.output==='fingerprint'&&e.value==='ctrl004-denial-state:')parseDenialState(read(m,'stdout'));
 }
 return true;
}
export function operationCounts(){
 const b={root:'/source',hashes:['a','b','c','d'],container:'a'.repeat(64),run_id:'1'},counts={};
 for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs']){const ops=suiteOperations('repaired/'+script,{root:b.root,hashes:{repaired:b.hashes},containers:{repaired:b.container}});counts[script]={node:ops.filter(x=>x.command==='node').length,psql:ops.filter(x=>x.command==='psql').length,docker:ops.filter(x=>x.command==='docker').length,total:ops.length};}
 // Original inventory slots are retained separately from actual expanded calls.
 // The fixed denial phase replaces one SQL call; cleanup remains containment.
 const denial=expectedOperations('checksum-conflict',b,[],()=>''),denialPsql=denial.filter(x=>x.command==='psql').length,denialDocker=denial.filter(x=>x.command==='docker').length;
 const totalPsql=22-1+denialPsql,minBatches=112-1+denialPsql+denialDocker,maxBatches=minBatches+29;
 // new_psql retains the original 16 SQL-phase slots + 6 pair members for the
 // original unchanged regression. Actual expanded invocation totals are explicit.
 return {predecessors:counts,new_psql:22,new_psql_total:totalPsql,denial_cases:DENIAL_CASES.length,denial_psql:denialPsql,denial_docker:denialDocker,denial_payload:denial.length,new_docker_min:12+denialDocker,new_docker_max:41+denialDocker,authority_batches_min:minBatches,authority_batches_max:maxBatches,github_get_min:minBatches*2,github_get_max:maxBatches*2,github_failure_page_reserve:9,github_required_reserve:maxBatches*2+9,github_cap:2000,phases:28,source_operation_addend:9,capture_addend_min:86+totalPsql+12+denialDocker+9+minBatches,capture_addend_max:86+totalPsql+41+denialDocker+9+maxBatches};
}

export function orderRecords(records){
 const rank=m=>{const path=m.path??m.record_path,registry=join(dirname(dirname(path)),'capture-inventory.json');const list=JSON.parse(fs.readFileSync(registry)).captures;return list.findIndex(x=>join(dirname(registry),x.path,'metadata.json')===path);};
 return [...records].sort((a,b)=>Date.parse(a.started_at)-Date.parse(b.started_at)||(dirname(dirname(a.path??a.record_path))===dirname(dirname(b.path??b.record_path))?rank(a)-rank(b):Date.parse(b.finished_at)-Date.parse(a.finished_at)));
}
