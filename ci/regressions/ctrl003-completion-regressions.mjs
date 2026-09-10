import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createBoundaryCapture,verifyCaptureTree,transportEvidence,decodeEvidence,verifyRuntimePhases,EXPECTED_PHASES,EXPECTED_SQL_INVENTORY,verifySuiteInventory,validateCleanup,pollReadiness,cleanupDisposable} from '../../scripts/test-ctrl003-r1-runtime.mjs';
import {readGrant,validateLiveGrant,createDeadline,validateWorkflowSource,validateCompletionSource} from './ctrl003-completion-contract.mjs';
const root=resolve(import.meta.dirname,'../..'),temp=()=>fs.mkdtempSync(join(tmpdir(),'ctrl003-completion-'));
const save=(p,x)=>fs.writeFileSync(p,JSON.stringify(x));
function evidence(){const d=temp(),c=createBoundaryCapture(d);for(const label of ['first','second'])c.spawnSync(process.execPath,['-e',`process.stdout.write('${label}')`]);return d;}
const clone=d=>{const n=temp();fs.cpSync(d,n,{recursive:true});return n;};
const metas=d=>fs.readdirSync(d,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>join(d,e.name,'metadata.json'));
test('deleted metadata counterexample with another good capture is rejected',()=>{const d=evidence();fs.unlinkSync(metas(d)[0]);assert.throws(()=>verifyCaptureTree(d));});
for(const scenario of ['missing-stream','unexpected-capture','missing-inventory','duplicate-identity','wrong-command','missing-field','wrong-status','wrong-schema','bad-bytes','bad-hash','bad-complete','symlink','unknown-file'])test('closed inventory rejects '+scenario,()=>{
 const d=evidence(),mPath=metas(d)[0],m=JSON.parse(fs.readFileSync(mPath)),registry=join(d,'capture-inventory.json'),inventory=JSON.parse(fs.readFileSync(registry));
 switch(scenario){
 case 'missing-stream':fs.unlinkSync(join(mPath,'../stdout.bin'));break;
 case 'unexpected-capture':fs.cpSync(join(mPath,'..'),join(d,'boundary-unregistered'),{recursive:true});break;
 case 'missing-inventory':fs.unlinkSync(registry);break;
 case 'duplicate-identity':inventory.captures.push(inventory.captures[0]);save(registry,inventory);break;
 case 'wrong-command':m.command='forged';save(mPath,m);break;
 case 'missing-field':delete m.exit_status;save(mPath,m);break;
 case 'wrong-status':m.exit_status=null;save(mPath,m);break;
 case 'wrong-schema':m.schema='other';save(mPath,m);break;
 case 'bad-bytes':m.stdout_bytes++;save(mPath,m);break;
 case 'bad-hash':m.stdout_sha256='a'.repeat(64);save(mPath,m);break;
 case 'bad-complete':m.capture_complete=false;save(mPath,m);break;
 case 'symlink':fs.unlinkSync(join(mPath,'../stdout.bin'));fs.symlinkSync('/etc/hosts',join(mPath,'../stdout.bin'));break;
 case 'unknown-file':fs.writeFileSync(join(d,'unbound.txt'),'unknown');break;
 }
 assert.throws(()=>verifyCaptureTree(d));
});
test('full roundtrip verifies relocated paths with unchanged absolute provenance',()=>{const d=evidence(),lines=[];transportEvidence(d,l=>lines.push(l));const n=temp();const manifest=decodeEvidence(lines.join('\n'),n);verifyCaptureTree(n);for(const item of manifest)assert.deepEqual(fs.readFileSync(join(d,item.path)),fs.readFileSync(join(n,item.path)));fs.rmSync(d,{recursive:true});verifyCaptureTree(n);});
test('compressed transport rejects corruption, truncation, duplicates and symlink destination',()=>{const d=evidence(),lines=[];transportEvidence(d,l=>lines.push(l));const chunk=lines.findIndex(l=>l.startsWith('VXA_EVIDENCE_CHUNK'));for(const bad of [lines.slice(0,-1),[...lines.slice(0,chunk),lines[chunk],...lines.slice(chunk)],lines.map((l,i)=>{if(i!==chunk)return l;const f=l.split(' '),b=Buffer.from(f[4],'base64');b[0]^=1;f[4]=b.toString('base64');return f.join(' ');}),[...lines,'VXA_EVIDENCE_GARBAGE x']])assert.throws(()=>decodeEvidence(bad.join('\n'),temp()));const symlink=join(temp(),'dest');fs.symlinkSync(temp(),symlink);assert.throws(()=>decodeEvidence(lines.join('\n'),symlink));});
test('transport manifest rejects traversal, duplicates, noncanonical order and unknown entries before write',()=>{
 const sha=b=>createHash('sha256').update(b).digest('hex');
 for(const manifest of [[{path:'../escape',bytes:0,sha256:'a'.repeat(64)}],[{path:'a',bytes:0,sha256:'a'.repeat(64)},{path:'a',bytes:0,sha256:'a'.repeat(64)}],[],[{path:'/absolute',bytes:0,sha256:'a'.repeat(64)}]]){
   const raw=Buffer.from(JSON.stringify(manifest)),nonce=sha(raw),log=`VXA_EVIDENCE_BEGIN ${nonce} ${raw.length}\nVXA_EVIDENCE_MANIFEST ${nonce} 0 ${raw.toString('base64')}\nVXA_EVIDENCE_END ${nonce}`;const dest=temp();assert.throws(()=>decodeEvidence(log,dest));assert.deepEqual(fs.readdirSync(dest),[]);
 }
});
test('strict metadata JSON rejects duplicate keys even if last value matches',()=>{const d=evidence(),p=metas(d)[0];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('{','{"schema":"evil",'));assert.throws(()=>verifyCaptureTree(d));});
test('workflow exact parsed contract rejects original runner.env and broadened event/head/base',()=>{const source=fs.readFileSync(join(root,'.github/workflows/ctrl003-r1.yml'),'utf8');assert.equal(validateWorkflowSource(source),true);for(const bad of [source.replace("    steps:","      BAD: ${{ runner.temp }}\n    steps:"),source.replace('types: [synchronize]','types: [opened, synchronize]'),source.replace('pull_request.number == 5','pull_request.number == 4'),source.replace("github.event.after == github.event.pull_request.head.sha","true"),source.replace('branches: [build/gate1-ctrl-003]','branches: [main]'),source.replace('contents: read','contents: write'),source.replace('timeout-minutes: 20','timeout-minutes: 21')])assert.throws(()=>validateWorkflowSource(bad));});
test('deterministic source integrity is independent of live clock and grant enforcement remains fail-closed',async()=>{
 await validateCompletionSource(root);const grant=readGrant(root),identity={repository:grant.repository,repositoryId:grant.repository_id,pr:5,base:grant.base,descendsFromStartingHead:true};
 const active={...grant,admitted_at:new Date(Date.now()-1000).toISOString(),expires_at:new Date(Date.now()+60000).toISOString()};assert.equal(validateLiveGrant(active,identity),true);
 for(const g of [{...active,expires_at:new Date(Date.now()-1).toISOString()},{...active,admitted_at:new Date(Date.now()+60000).toISOString()},{...active,revoked:true}])assert.throws(()=>validateLiveGrant(g,identity));
 for(const i of [{...identity,repository:'wrong'},{...identity,base:'a'.repeat(40)},{...identity,descendsFromStartingHead:false}])assert.throws(()=>validateLiveGrant(active,i));
});
test('monotonic deadline expires during readiness and reserves cleanup/transport independently of wall reversal',()=>{
 let wall=1000000,mono=0;const deadline=createDeadline({expiresAt:new Date(wall+200000).toISOString(),jobDeadline:wall+180000,wall:()=>wall,monotonic:()=>mono});
 assert.equal(deadline.timeout(90000),60000);mono=60001;wall-=50000;assert.throws(()=>deadline.check());assert.doesNotThrow(()=>deadline.check(true));mono=180001;assert.throws(()=>deadline.check(true));
 let now=1000000;const expired=createDeadline({expiresAt:new Date(now+200000).toISOString(),jobDeadline:now+300000,wall:()=>now,monotonic:()=>0});now+=200001;assert.throws(()=>expired.check());
});
test('missing phase, failed cleanup and success marker alone cannot authorize evidence completeness',()=>{
 const d=evidence();save(join(d,'runtime-plan.json'),{phases:EXPECTED_PHASES,expected_sql_inventory:EXPECTED_SQL_INVENTORY});save(join(d,'runtime-phases.json'),[]);save(join(d,'cleanup.json'),{status:'COMPLETE',containers_remaining:0,process_tree_policy:'KILL_PROCESS_GROUPS'});assert.throws(()=>verifyRuntimePhases(d));
 save(join(d,'runtime-phases.json'),EXPECTED_PHASES.map(name=>({name,status:'COMPLETE',capture_paths:[]})));save(join(d,'cleanup.json'),{status:'FAILED',containers_remaining:1,process_tree_policy:'KILL_PROCESS_GROUPS'});assert.throws(()=>verifyRuntimePhases(d));
});
test('process timeout cleans a child process group and retains incomplete status',()=>{
 const d=temp(),module=new URL('../../scripts/test-ctrl003-r1-runtime.mjs',import.meta.url).href;
 const code=`import {createBoundaryCapture} from ${JSON.stringify(module)};const c=createBoundaryCapture(${JSON.stringify(d)});c.spawnSync(process.execPath,['-e',"const cp=require('child_process');let c=cp.spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});process.stdout.write(String(c.pid));setInterval(()=>{},1000)"],{encoding:'utf8',timeout:200,killSignal:'SIGKILL'});`;
 const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:5000});assert.equal(r.status,86);const m=JSON.parse(fs.readFileSync(metas(d)[0]));assert.equal(m.capture_complete,false);const pid=Number(fs.readFileSync(m.stdout_path));assert.ok(pid>0);let alive=false;try{process.kill(pid,0);alive=true;}catch(e){assert.equal(e.code,'ESRCH');}if(alive){const stat=fs.readFileSync('/proc/'+pid+'/stat','utf8');assert.match(stat,/\) Z /,'any retained orphan must be dead, never running');}
});

test('actual readiness polling stops before another child when the work deadline expires',async()=>{
 let mono=0,runs=0;const wall=1000000,deadline=createDeadline({expiresAt:new Date(wall+130000).toISOString(),jobDeadline:wall+180000,wall:()=>wall,monotonic:()=>mono});
 await assert.rejects(()=>pollReadiness({check:()=>deadline.check(),run:()=>{runs++;return {captureComplete:true,status:1};},pause:async()=>{mono=10001;}}),/deadline/);assert.equal(runs,1);
});
test('cleanup failure independently rejects otherwise complete termination',()=>{assert.equal(validateCleanup({status:'COMPLETE',containers_remaining:0,process_tree_policy:'KILL_PROCESS_GROUPS'}),true);for(const c of [{status:'FAILED',containers_remaining:0,process_tree_policy:'KILL_PROCESS_GROUPS'},{status:'COMPLETE',containers_remaining:1,process_tree_policy:'KILL_PROCESS_GROUPS'},{status:'COMPLETE',containers_remaining:0}])assert.throws(()=>validateCleanup(c));});
test('closed per-suite subprocess inventory rejects omitted or extra SQL stages',()=>{
 const name='original/test-ctrl002-postgres.mjs',script='test-ctrl002-postgres.mjs',metadata=[{command:'node',args:['/scripts/'+script]},{command:'psql',args:['--version']}];
 for(const [file,count]of Object.entries(EXPECTED_SQL_INVENTORY[script]))for(let i=0;i<count;i++)metadata.push({command:'psql',args:['--file','/source/db/'+file]});
 assert.equal(verifySuiteInventory(name,metadata),true);assert.throws(()=>verifySuiteInventory(name,metadata.slice(0,-1)));assert.throws(()=>verifySuiteInventory(name,[...metadata,metadata.at(-1)]));
});
test('readGrant rejects altered exact bytes before any live check',()=>{const d=temp(),p=join(d,'docs/evidence/ctrl003-completion-20260909');fs.mkdirSync(p,{recursive:true});const grant=readGrant(root);save(join(p,'GRANT.json'),{...grant,revoked:true});assert.throws(()=>readGrant(d),/Altered/);});
test('original metadata-deletion acceptance counterexample is reproduced from exact admitted Git blob',async()=>{
 const original=spawnSync('git',['show','8e35dfb65f8ee4c38843bae61151f5f4843b3bc2:scripts/test-ctrl003-r1-runtime.mjs'],{cwd:root,encoding:'utf8'});assert.equal(original.status,0);
 const d=temp(),module=join(d,'original-runtime.mjs');fs.writeFileSync(module,original.stdout);const old=await import('file://'+module),captures=join(d,'captures'),c=old.createBoundaryCapture(captures);
 c.spawnSync(process.execPath,['-e',"process.stdout.write('first')"]);c.spawnSync(process.execPath,['-e',"process.stdout.write('second')"]);fs.unlinkSync(metas(captures)[0]);
 assert.doesNotThrow(()=>old.verifyCaptureTree(captures),'preserved baseline wrongly accepts an omitted metadata file while another remains');
});

test('actual cleanup handles creation failure and proves absence after removal',()=>{
 for(const present of [false,true]){
  const calls=[],container=present?'a'.repeat(64):'ctrl003-123-original';let inspected=0;
  assert.equal(cleanupDisposable({container,check:()=>{},run:args=>{calls.push(args);return {captureComplete:true,status:0,stdout:args[0]==='ps'&&inspected++===0&&present?'a'.repeat(64):''};}}),true);
  assert.deepEqual(calls.map(a=>a[0]),present?['ps','rm','ps']:['ps','ps']);
  assert.equal(calls[0].at(-1),present?'id='+container:'name=^/'+container+'$');
 }
 for(const failure of ['inspection','removal','remaining','capture']){
  let step=0;assert.throws(()=>cleanupDisposable({container:'a'.repeat(64),check:()=>{},run:args=>{step++;return {captureComplete:failure!=='capture',status:failure==='inspection'||failure==='removal'&&args[0]==='rm'?1:0,stdout:step===1||failure==='remaining'?'a'.repeat(64):''};}}),/cleanup/);
 }
});
test('immutable CTRL-001 suite inventory requires its actual eight Docker calls and rejects invented cleanup',()=>{
 const metadata=[{command:'node',args:['/source/scripts/test-postgres.mjs']},{command:'psql',args:['--version']}];
 for(const [file,count]of Object.entries(EXPECTED_SQL_INVENTORY['test-postgres.mjs']))for(let i=0;i<count;i++)metadata.push({command:'psql',args:['--file','/source/db/'+file]});
 for(const tool of ['pg_dump','pg_restore','createdb'])metadata.push({command:'docker',args:['exec','a'.repeat(64),tool,'--version']});
 for(const tool of ['pg_dump','stat','sha256sum','createdb','pg_restore'])metadata.push({command:'docker',args:['exec','a'.repeat(64),tool]});
 assert.equal(verifySuiteInventory('original/test-postgres.mjs',metadata),true);assert.equal(verifySuiteInventory('repaired/test-postgres.mjs',metadata),true);
 assert.throws(()=>verifySuiteInventory('original/test-postgres.mjs',[...metadata,{command:'docker',args:['exec','a'.repeat(64),'rm']}]),/inventory/);
});

test('public live view closes its function privilege chain without granting protected helper execution',async()=>{
 const {validateRuntimeViewSource}=await import('./ctrl003-completion-view-contract.mjs');
 const source=fs.readFileSync(join(root,'db/migrations/003_build_control_coordinator_safety.sql'),'utf8');
 assert.deepEqual(validateRuntimeViewSource(source).execute_roles,['veroxa_build_owner','veroxa_build_reader','veroxa_build_writer']);
 const prior=spawnSync('git',['show','0a59d3386000fedf0380e2ea3ec46f04ec9fb4fa:db/migrations/003_build_control_coordinator_safety.sql'],{cwd:root,encoding:'utf8'});assert.equal(prior.status,0);assert.throws(()=>validateRuntimeViewSource(prior.stdout));
 const variants=[source.replace('build_control.coordinator_runtime_live(lease.lease_id) AS live','build_control.coordinator_dependency_sha256(lease.task_id) AS live'),source.replace('LANGUAGE sql\nVOLATILE\nSTRICT\nSECURITY DEFINER','LANGUAGE sql\nVOLATILE\nSTRICT\nSECURITY INVOKER'),source.replace('LANGUAGE sql\nVOLATILE\nSTRICT','LANGUAGE sql\nSTABLE\nSTRICT'),source.replace('SET row_security = off\nAS $function$\nSELECT\n','AS $function$\nSELECT\n'),source.replace('SET search_path = pg_catalog, build_control\nSET row_security = off\nAS $function$\nSELECT\n','SET search_path = public\nSET row_security = off\nAS $function$\nSELECT\n'),source.replace('WHERE lease.lease_id = p_lease_id;','WHERE true;'),source+'\nGRANT EXECUTE ON FUNCTION build_control.coordinator_dependency_sha256(text) TO veroxa_build_owner;',source+'\nGRANT EXECUTE ON FUNCTION build_control.coordinator_runtime_live(text) TO PUBLIC;',source+'\nGRANT EXECUTE ON FUNCTION build_control.coordinator_runtime_live(text) TO veroxa_build_identity_admin;',source.replace('ALTER FUNCTION build_control.coordinator_runtime_live(text)\n  OWNER TO veroxa_coordinator_guardian;','ALTER FUNCTION build_control.coordinator_runtime_live(text)\n  OWNER TO veroxa_build_owner;')];
 for(const variant of variants)assert.throws(()=>validateRuntimeViewSource(variant));
});
test('new read capability preserves every prior live predicate byte and the original owner assertion',async()=>{
 const {runtimeViewSource,runtimeReadSource}=await import('./ctrl003-completion-view-contract.mjs');
 const prior=spawnSync('git',['show','0a59d3386000fedf0380e2ea3ec46f04ec9fb4fa:db/migrations/003_build_control_coordinator_safety.sql'],{cwd:root,encoding:'utf8'});assert.equal(prior.status,0);
 const view=runtimeViewSource(prior.stdout),predicate=view.slice(view.indexOf("  head.event_kind NOT IN ("),view.indexOf(' AS live\nFROM'));
 const current=fs.readFileSync(join(root,'db/migrations/003_build_control_coordinator_safety.sql'),'utf8'),body=runtimeReadSource(current)[2];assert.equal(body.slice('SELECT\n'.length,body.indexOf('\nFROM build_control.coordinator_leases')),predicate);
 const sql=fs.readFileSync(join(root,'db/tests/003_ctrl003.sql'),'utf8');assert.ok(sql.includes("AND (SELECT count(*) FROM build_control.coordinator_runtime_state\n       WHERE program_id = 'PROGRAM-COORD-A' AND runtime_generation = 1\n         AND live) = 3"));assert.ok(sql.includes('\\ir ctrl003_completion_view_roles.sql'));
});
test('role fixture exercises actual populated reads, hidden-helper and mutator denials, NULL/unknown identity and revocation',()=>{
 const sql=fs.readFileSync(join(root,'db/tests/ctrl003_completion_view_roles.sql'),'utf8');
 for(const role of ['veroxa_build_owner','veroxa_build_reader','veroxa_build_writer']){assert.ok(sql.includes('SET ROLE '+role+';'));assert.ok(sql.includes(role+' reads actual live leader and children'));assert.ok(sql.includes(role+' sees CTRL-810 revocation immediately'));assert.ok(sql.includes(role+' sees CTRL-811 revocation immediately'));}
 assert.equal((sql.match(/permission denied for function coordinator_dependency_sha256/g)??[]).length,3);assert.equal((sql.match(/DO \$mutator_denial\$/g)??[]).length,2);assert.ok(sql.includes("capability.provolatile <> 'v'"));assert.ok(sql.includes('capability.proconfig IS DISTINCT FROM'));assert.ok(sql.includes('coordinator_runtime_live(NULL::text) IS NOT TRUE'));assert.ok(sql.includes('WITH RECURSIVE exposed_views'));assert.ok(sql.includes('read capability and denied calls leave no persisted coordinator changes'));
});
