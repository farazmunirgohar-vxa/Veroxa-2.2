// Independent closed command protocol; runner journals cannot define expectations.
import {join,dirname} from 'node:path';
import * as fs from 'node:fs';
import {operation,suiteOperations,cleanupOperations,verifyOperations} from './ctrl003-completion-phase-contract.mjs';
import {SQL_PHASES,IMAGE,canonical} from './ctrl004-runtime-contract.mjs';
export function expectedOperations(name,b,records,read){
 const {root,hashes,container,run_id}=b;
 const op=(c,a,o={})=>operation(c,a,{cwd:root,timeoutMaximum:60000,...o});
 const vars=Object.fromEntries(hashes.map((h,i)=>['ctrl00'+(i+1)+'_migration_sha256',h]));
 const sql=(file,v={},db='ctrl003_ci',user='postgres',o={})=>op('psql',['-X','--set','ON_ERROR_STOP=1','--dbname',`postgresql://${user}@127.0.0.1:5432/${db}`,...Object.entries(v).flatMap(([k,v])=>['--set',`${k}=${v}`]),'--file',join(root,file.endsWith('.psql')?'db/bootstrap':'db/tests',file)],o);
 const bootstrap={failure:{status:3,output:'sql-error',value:['22012','division by zero']},install:{output:'marker',value:'ctrl004-bootstrap-ok'},noop:{output:'marker',value:'ctrl004-bootstrap-ok'},'checksum-conflict':{status:4,output:'marker',value:'checksum conflict'}};
 const markers={absence:'ctrl004-absent-ok','failure-absence':'ctrl004-absent-ok',setup:'ctrl004-setup-ok','role-forgery':'ctrl004-principal-forgery-ok',adversarial:'ctrl004-adversarial-sql-ok','race-setup':'ctrl004-race-setup-ok','race-verify':'ctrl004-races-ok','restore-catalog':'ctrl004-catalog-readback-ok'};
 if(name.startsWith('predecessor-')){
  const script=['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs'][Number(name.at(-1))-1];
  const expected=suiteOperations('repaired/'+script,{root,hashes:{repaired:hashes},containers:{repaired:container}});
  expected[0].args=['--import',join(root,'ci/regressions/ctrl004-preload.mjs'),join(root,'scripts',script)];return expected;
 }
 if(name==='start'){
  const readiness=records.slice(2,-1);if(readiness.length<1||readiness.length>30||readiness.at(-1).exit_status!==0||readiness.slice(0,-1).some(x=>![1,2].includes(x.exit_status)))throw Error('bounded readiness inventory');
  return [op('docker',['pull',IMAGE],{output:'image-digest',timeoutMaximum:90000}),op('docker',['run','--name',`ctrl004-${run_id}`,'--detach','--rm','--publish','127.0.0.1:5432:5432','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_DB=ctrl003_ci',IMAGE],{output:'text',value:container}),...readiness.map(m=>op('docker',['exec',container,'pg_isready','-U','postgres','-d','ctrl003_ci'],{status:m.exit_status,output:'readiness',value:m.exit_status,timeoutMaximum:5000})),op('docker',['exec',container,'psql','-U','postgres','-d','ctrl003_ci','-X','-Atc','SHOW server_version'],{output:'server-version'})];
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
export function verifyRequiredOperations(name,b,records,read){return verifyOperations(expectedOperations(name,b,records,read),records,read);}
export function operationCounts(){
 const b={root:'/source',hashes:['a','b','c','d'],container:'a'.repeat(64),run_id:'1'},counts={};
 for(const script of ['test-postgres.mjs','test-ctrl002-postgres.mjs','test-ctrl003-postgres.mjs']){const ops=suiteOperations('repaired/'+script,{root:b.root,hashes:{repaired:b.hashes},containers:{repaired:b.container}});counts[script]={node:ops.filter(x=>x.command==='node').length,psql:ops.filter(x=>x.command==='psql').length,docker:ops.filter(x=>x.command==='docker').length,total:ops.length};}
 // Admission 1; predecessor SQL/Docker 83; start 4..33; own SQL16;
 // three pair boundaries; backup/restore5. Cleanup uses reserved containment.
 return {predecessors:counts,new_psql:22,new_docker_min:12,new_docker_max:41,authority_batches_min:112,authority_batches_max:141,github_get_min:224,github_get_max:1551,github_cap:2000,phases:28};
}

export function orderRecords(records){
 const rank=m=>{const path=m.path??m.record_path,registry=join(dirname(dirname(path)),'capture-inventory.json');const list=JSON.parse(fs.readFileSync(registry)).captures;return list.findIndex(x=>join(dirname(registry),x.path,'metadata.json')===path);};
 return [...records].sort((a,b)=>Date.parse(a.started_at)-Date.parse(b.started_at)||(dirname(dirname(a.path??a.record_path))===dirname(dirname(b.path??b.record_path))?rank(a)-rank(b):Date.parse(b.finished_at)-Date.parse(a.finished_at)));
}
