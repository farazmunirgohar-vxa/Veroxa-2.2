import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {LocalD1} from './synthetic-storage.mjs';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createTeamPackageReadService} from '../worker/team-package.mjs';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {createTeamPackageDecisionService} from '../worker/team-package-decisions.mjs';
import {createTeamPackageDecisionSurface} from '../worker/team-package-decision-surface.mjs';
import {command as validateCommand,DECISION_LIMITS as L,REVIEW_KIND,LABELS,canonical} from '../worker/team-package-decision-contract.mjs';
const a=createAttachmentTools(),hash=value=>createHash('sha256').update(typeof value==='string'?value:canonical(value)).digest('hex');
const OWNER='a'.repeat(64),TEAM='b'.repeat(64),OTHER='c'.repeat(64),TENANT='synthetic.restaurant';
const draft=()=>({schema_version:'veroxa.synthetic-owner-draft/v1',restaurant_label:'Fictional review cafe',priority:'lunch',facts:[{category:'hours',wording:'Fictional hours',valid_from:'2030-01-01',valid_to:'2030-01-02',source_note:'Synthetic only',status:'UNCONFIRMED'}]});
async function setup(t){
 const db=new LocalD1();t.after(()=>db.db.close());const env={DB:db,BUCKET:new Proxy({},{get(){throw Error('No R2 access permitted');}})};
 const state={at:1893456000000,policy:null,mediaActive:true,policyHook:null};
 const ownerService=createOwnerRequestService({database:()=>db,resolveOwnerScope:()=>({kind:'synthetic_owner',tenant_id:TENANT,owner_ref:OWNER}),now:()=>state.at});
 const saved=(await ownerService.save(OWNER,{operation_id:randomUUID(),request_id:null,expected_version:0,draft:draft()})).request;
 const binding={tenant_id:TENANT,session_id:'synthetic.review.session',receipt_id:'1'.repeat(64),event_id:'2'.repeat(64),job_id:'3'.repeat(64),verification_result_id:'4'.repeat(64),review_id:'5'.repeat(64)};
 const receipt=a.receipt({schema_version:a.SCHEMA,receipt_id:randomUUID(),tenant_id:TENANT,owner_ref:OWNER,recorded_at:state.at,
  command:{operation_id:randomUUID(),request_id:saved.request_id,request_version:1,request_record_sha256:hash(saved),binding,original_ref_sha256:'6'.repeat(64),preview_id:'7'.repeat(64)}},OWNER);
 db.db.prepare('INSERT INTO owner_media_attachments VALUES(?,?,?,?,?,?,?,?)').run(receipt.receipt_id,TENANT,OWNER,receipt.command.operation_id,saved.request_id,1,a.association(receipt.command),canonical(receipt));
 const assignment={schema_version:'veroxa.synthetic-team-media-assignment/v1',kind:'synthetic_team_media_reader',tenant_id:TENANT,reader_ref_sha256:TEAM,source_owner_ref_sha256:OWNER,
  binding,original_ref_sha256:'6'.repeat(64),preview_id:'7'.repeat(64),assignment_version:1,action:'media-comparison:read',assignment_ref_sha256:'8'.repeat(64)};
 const comparison={schema_version:'veroxa.synthetic-media-comparison/v1',synthetic:true,owner_ref:OWNER,binding,status:'AVAILABLE',label:'Fictional metadata',
  original:{evidence_id:'6'.repeat(64),content_sha256:'9'.repeat(64),storage_version:'fictional-v1',media_type:'image/png',byte_length:100,width:10,height:10},
  preview:{evidence_id:'7'.repeat(64),content_sha256:'0'.repeat(64),source_sha256:'9'.repeat(64),assessment_id:'d'.repeat(64),rules_sha256:'e'.repeat(64),media_type:'image/png',byte_length:50,width:5,height:5},
  byte_verification:'NOT_PERFORMED',business_truth:'UNCONFIRMED',legal_rights:'UNDETERMINED',content_review:'NOT_PERFORMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'};
 // Explicit fictional capture/authority hooks. Actual branded package reader and canonical SQL history run; no image bytes or live authority are claimed.
 const reader=createTeamPackageReadService({environment:env,resolveTeamScope:()=>({kind:'synthetic_team_reader',team_ref:TEAM,tenant_id:TENANT,owner_ref:OWNER}),
  capture:async(_env,_team,_id,session)=>({db:session,scope:{assignment:{record:assignment}},row:{id:'fictional'},records:{id:'fictional'},view:comparison,
   response:{schema_version:'veroxa.synthetic-team-media-comparison/v1',synthetic:true,team_ref:TEAM,assignment,comparison},accessEvidence:{fictional:true},preview:{evidence:{permission:null}}}),
  authorize:async()=>{if(!state.mediaActive)throw Object.assign(Error(),{status:403});return {expires:state.at+1000};},checkExpiry:v=>assert.ok(v.expires>state.at),hashBytes:async bytes=>hash(bytes),now:()=>Math.floor(state.at/1000)});
 const target={request_id:saved.request_id,request_version:1,request_record_sha256:hash(saved),receipt_id:receipt.receipt_id,receipt_record_sha256:hash(receipt),original_ref_sha256:'6'.repeat(64),preview_id:'7'.repeat(64)};
 state.policy={kind:'synthetic_team_technical_reviewer',team_ref:TEAM,tenant_id:TENANT,owner_ref:OWNER,request_id:saved.request_id,receipt_id:receipt.receipt_id,
  target_sha256:hash({tenant_id:TENANT,owner_ref:OWNER,target}),actions:['technical-review:read','technical-review:write'],status:'active',expires_at:Math.floor(state.at/1000)+300};
 const service=createTeamPackageDecisionService({environment:env,packageReader:reader,resolveDecisionScope:async()=>{state.policyHook?.();return state.policy;},now:()=>state.at});
 const query={request_id:saved.request_id,receipt_id:receipt.receipt_id,operation_id:null};
 const command=(expected_version=0,changes={})=>({operation_id:randomUUID(),expected_version,target:structuredClone(target),review_kind:REVIEW_KIND,action:'TECHNICAL_REVIEW_ACCEPT',reason:'Canonical evidence links reviewed; no byte or content approval.',...changes});
 const ownerRows=()=>canonical(db.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='team_package_decisions' ORDER BY name").all().map(({name})=>[name,db.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));
 return {db,env,state,ownerService,saved,receipt,reader,service,query,command,target,ownerRows,surface:createTeamPackageDecisionSurface(service)};
}
test('actual append-only persistence and exact readback retain technical-only meaning and unchanged Owner/media rows',async t=>{
 const s=await setup(t),before=s.ownerRows(),c=s.command(),r=await s.service.save(TEAM,c);assert.equal(r.outcome,'recorded');assert.equal(r.history.length,1);assert.deepEqual(r.operation.command,c);
 assert.equal(r.target_state,'CURRENT_VERSION');for(const[k,v]of Object.entries(LABELS)){assert.equal(r[k],v);assert.equal(r.operation[k],v);}
 assert.deepEqual(await s.service.read(TEAM,{...s.query,operation_id:c.operation_id}),Object.fromEntries(Object.entries(r).filter(([k])=>k!=='outcome')));
 assert.equal(s.ownerRows(),before);assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,1);
 assert.throws(()=>s.db.db.exec("UPDATE team_package_decisions SET saved_at=saved_at+1"),/immutable/);assert.throws(()=>s.db.db.exec('DELETE FROM team_package_decisions'),/immutable/);
});
test('exact retry is idempotent; conflicting replay rejects; required rejection reason appends immutable sequence',async t=>{
 const s=await setup(t),c=s.command(),first=await s.service.save(TEAM,c);assert.equal((await s.service.save(TEAM,c)).outcome,'already_recorded');
 await assert.rejects(()=>s.service.save(TEAM,{...c,reason:'Changed reason'}),e=>e.status===409);
 const next=await s.service.save(TEAM,s.command(1,{action:'TECHNICAL_REVIEW_REJECT',reason:'Missing technical evidence link.'}));assert.equal(next.history.length,2);
 assert.equal(next.operation.previous_decision_id,first.operation.decision_id);assert.deepEqual(next.history[0],first.operation);assert.equal(next.operation.command.action,'TECHNICAL_REVIEW_REJECT');
});
test('same expected version has one winning concurrent operation',async t=>{
 const s=await setup(t),result=await Promise.allSettled([s.service.save(TEAM,s.command()),s.service.save(TEAM,s.command())]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.equal(result.find(x=>x.status==='rejected').reason.status,409);assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,1);
});
test('Owner advancement permits exact historical replay/readback but never a new historical write',async t=>{
 const s=await setup(t),c=s.command(),first=await s.service.save(TEAM,c);await s.ownerService.save(OWNER,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:{...draft(),priority:'dinner'}});
 const retry=await s.service.save(TEAM,c);assert.equal(retry.target_state,'HISTORICAL_VERSION');assert.deepEqual(retry.operation,first.operation);
 await assert.rejects(()=>s.service.save(TEAM,s.command(1)),e=>e.status===409);assert.equal((await s.service.read(TEAM,s.query)).history.length,1);
});
test('Owner version change at commit fences insertion atomically',async t=>{
 const s=await setup(t);s.db.beforeBatch=()=>s.ownerService.save(OWNER,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:draft()});
 await assert.rejects(()=>s.service.save(TEAM,s.command()),e=>e.status===409);assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,0);
});
test('rolled-back batch stays unknown then exact operation may safely retry',async t=>{
 const s=await setup(t),c=s.command();s.db.failAt=0;await assert.rejects(()=>s.service.save(TEAM,c),e=>e.code==='team_decision_unconfirmed');
 assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,0);assert.equal((await s.service.save(TEAM,c)).operation.command.operation_id,c.operation_id);
});
test('lost acknowledgement reconciles same operation without another insert',async t=>{
 const s=await setup(t),c=s.command();s.db.loseAck=true;const r=await s.service.save(TEAM,c);assert.equal(r.outcome,'reconciled');assert.equal((await s.service.save(TEAM,c)).outcome,'already_recorded');assert.equal(r.history.length,1);
});
test('inaccessible post-commit readback remains unknown and later same operation recovers',async t=>{
 const s=await setup(t),c=s.command(),batch=s.db.batch.bind(s.db);s.db.batch=async args=>{await batch(args);s.state.policy.status='revoked';throw Error('lost acknowledgement');};
 await assert.rejects(()=>s.service.save(TEAM,c),e=>e.code==='team_decision_unconfirmed');assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,1);
 s.state.policy.status='active';s.db.batch=batch;assert.equal((await s.service.save(TEAM,c)).outcome,'already_recorded');
});
for(const mode of ['owner','other_team','tenant','owner_scope','receipt','request','target','read_only','write_only','revoked','expired','kind','extra'])test('policy denial before storage: '+mode,async t=>{
 const s=await setup(t),g=s.state.policy;let actor=TEAM;if(mode==='owner')actor=OWNER;if(mode==='other_team')actor=OTHER;if(mode==='tenant')g.tenant_id='invalid';if(mode==='owner_scope')g.owner_ref=TEAM;
 if(mode==='receipt')g.receipt_id=randomUUID();if(mode==='request')g.request_id=randomUUID();if(mode==='target')g.target_sha256='invalid';if(mode==='read_only')g.actions=['technical-review:read'];if(mode==='write_only')g.actions=['technical-review:write'];if(mode==='revoked')g.status='revoked';if(mode==='expired')g.expires_at=Math.floor(s.state.at/1000);if(mode==='kind')g.kind='synthetic_team_reader';if(mode==='extra')g.ignored=true;
 let touched=0;const original=s.db.withSession;s.db.withSession=()=>{touched++;throw Error();};await assert.rejects(()=>s.service.save(actor,s.command()),e=>e.status===403);assert.equal(touched,0);s.db.withSession=original;
});
test('missing and duck-typed reader wiring deny before any environment access',async()=>{
 for(const reader of [undefined,{read:async()=>({})}]){let touched=0;const service=createTeamPackageDecisionService({environment:new Proxy({},{get(){touched++;throw Error();}}),packageReader:reader,resolveDecisionScope:()=>({})});
 await assert.rejects(()=>service.read(TEAM,{request_id:randomUUID(),receipt_id:randomUUID(),operation_id:null}),e=>e.status===403);assert.equal(touched,0);}
});
test('valid-looking foreign target hash or altered evidence cannot bypass canonical package binding',async t=>{
 const s=await setup(t),c=s.command();c.target.preview_id='f'.repeat(64);s.state.policy.target_sha256=hash({tenant_id:TENANT,owner_ref:OWNER,target:c.target});
 await assert.rejects(()=>s.service.save(TEAM,c),e=>e.status===403);assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,0);
});
for(const reason of ['', ' ', 'a'.repeat(2001),'😀'.repeat(1001),'new\nline'])test('reason rejects invalid bounded value length '+reason.length,()=>{
 assert.throws(()=>validateCommand({operation_id:randomUUID(),expected_version:0,target:{request_id:randomUUID(),request_version:1,request_record_sha256:'a'.repeat(64),receipt_id:randomUUID(),receipt_record_sha256:'b'.repeat(64),original_ref_sha256:'c'.repeat(64),preview_id:'d'.repeat(64)},review_kind:REVIEW_KIND,action:'TECHNICAL_REVIEW_ACCEPT',reason}));
});
test('reason exact codepoint and UTF8 boundaries persist without truncation',async t=>{
 const s=await setup(t);for(const reason of ['a'.repeat(2000),'😀'.repeat(1000)]){const current=(await s.service.read(TEAM,s.query)).history.length;const r=await s.service.save(TEAM,s.command(current,{reason}));assert.equal(r.operation.command.reason,reason);}
});
for(const mode of ['reason','sequence','labels','command','partial','canonical'])test('corrupt/incomplete decision evidence fails closed: '+mode,async t=>{
 const s=await setup(t);await s.service.save(TEAM,s.command());s.db.db.exec('DROP TRIGGER team_decision_no_update; DROP TRIGGER team_decision_no_delete');
 if(mode==='reason')s.db.db.exec("UPDATE team_package_decisions SET record=json_set(record,'$.command.reason','')");
 if(mode==='sequence')s.db.db.exec("UPDATE team_package_decisions SET version=2");if(mode==='labels')s.db.db.exec("UPDATE team_package_decisions SET record=json_set(record,'$.ready','READY')");
 if(mode==='command')s.db.db.exec("UPDATE team_package_decisions SET command_json=json_set(command_json,'$.reason','Different')");
 if(mode==='partial'){await s.service.save(TEAM,s.command(1));s.db.db.exec('PRAGMA foreign_keys=OFF; DELETE FROM team_package_decisions WHERE version=1');}
 if(mode==='canonical')s.db.db.exec("UPDATE team_package_decisions SET record=' '||record");
 await assert.rejects(()=>s.service.read(TEAM,s.query),e=>e.status===503);
});
test('history allows64 complete entries and rejects a new65th command without mutation',async t=>{
 const s=await setup(t);for(let i=0;i<64;i++)await s.service.save(TEAM,s.command(i,{reason:'Evidence links reviewed '+i}));
 assert.equal((await s.service.read(TEAM,s.query)).history.length,64);await assert.rejects(()=>s.service.save(TEAM,s.command(64)),e=>e.status===400);assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,64);
});
test('history serialized-byte exact cap is accepted; one-over overflow rejects without truncation',async t=>{
 const s=await setup(t);await s.service.save(TEAM,s.command());const prepare=s.db.prepare.bind(s.db);
 for(const size of [L.history_bytes,L.history_bytes+1]){
  s.db.prepare=sql=>{const statement=prepare(sql);if(!sql.includes('FROM team_package_decisions WHERE tenant_id=?1'))return statement;const bind=statement.bind.bind(statement);statement.bind=(...args)=>{const bound=bind(...args),first=bound.first.bind(bound);bound.first=async()=>{const row=await first();return {snapshot:row.snapshot.padEnd(size,' ')};};return bound;};return statement;};
  if(size===L.history_bytes)assert.equal((await s.service.read(TEAM,s.query)).history.length,1);
  else await assert.rejects(()=>s.service.read(TEAM,s.query),e=>e.status===503);
 }s.db.prepare=prepare;
});
test('imported POST/GET surface persists server-derived identity and exact operation readback with no-store',async t=>{
 const s=await setup(t),c=s.command(),url='https://synthetic.invalid/api/team-package-decision';const response=await s.surface.fetch(new Request(url,{method:'POST',headers:{Origin:'https://synthetic.invalid','X-Demo-Intent':'synthetic-demo','Content-Type':'application/json'},body:JSON.stringify(c)}),TEAM);
 assert.equal(response.status,200,await response.clone().text());assert.equal(response.headers.get('Cache-Control'),'private, no-store');const r=await response.json();
 const get=await s.surface.fetch(new Request(url+'?request_id='+s.query.request_id+'&receipt_id='+s.query.receipt_id+'&operation_id='+c.operation_id),TEAM);assert.equal(get.status,200);assert.deepEqual((await get.json()).operation,r.operation);
});
test('surface rejects forged authority, cross-site intent, duplicate query, invalid UTF8, body overflow and unsupported methods',async t=>{
 const s=await setup(t),url='https://synthetic.invalid/api/team-package-decision',headers={Origin:'https://synthetic.invalid','X-Demo-Intent':'synthetic-demo','Content-Type':'application/json'};
 for(const [body,status,extra]of [[JSON.stringify({...s.command(),team_ref:TEAM}),400,{}],[JSON.stringify(s.command()),400,{'Sec-Fetch-Site':'cross-site'}],['x'.repeat(8193),413,{}],[new Uint8Array([255]),400,{}]]){
  const r=await s.surface.fetch(new Request(url,{method:'POST',headers:{...headers,...extra},body}),TEAM);assert.equal(r.status,status,await r.text());}
 assert.equal((await s.surface.fetch(new Request(url+'?request_id=a&request_id=b'),TEAM)).status,400);
 assert.equal((await s.surface.fetch(new Request(url,{method:'DELETE'}),TEAM)).status,405);
 assert.equal((await createTeamPackageDecisionSurface().fetch(new Request(url),TEAM)).status,403);
 assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,0);
});
test('additive source migration preserves all existing rows and old migration bytes',()=>{
 const db=new DatabaseSync(':memory:');try{
  const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url)));for(const e of journal.entries.slice(0,-1))db.exec(readFileSync(new URL('../drizzle/'+e.tag+'.sql',import.meta.url),'utf8'));
  db.prepare('INSERT INTO owner_setup_requests VALUES(?,?,?,?)').run(randomUUID(),'synthetic.upgrade',OWNER,1);
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name),before=canonical(names.map(n=>[n,db.prepare('SELECT * FROM '+n).all()]));
  db.exec(readFileSync(new URL('../drizzle/0006_team_package_decisions.sql',import.meta.url),'utf8'));assert.equal(canonical(names.map(n=>[n,db.prepare('SELECT * FROM '+n).all()])),before);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n,names.length+1);
 }finally{db.close();}
});

test('Owner changes during final read observation reject stale current-state release',async t=>{
 const s=await setup(t),prepare=s.db.prepare.bind(s.db);let changed=false;
 s.db.prepare=sql=>{const statement=prepare(sql);if(!sql.includes('FROM team_package_decisions WHERE tenant_id=?1'))return statement;const bind=statement.bind.bind(statement);statement.bind=(...args)=>{const b=bind(...args),first=b.first.bind(b);b.first=async()=>{if(!changed){changed=true;await s.ownerService.save(OWNER,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:draft()});}return first();};return b;};return statement;};
 await assert.rejects(()=>s.service.read(TEAM,s.query),e=>e.status===409);
});
test('post-commit Owner change during readback is unconfirmed, then historical same-operation recovery succeeds',async t=>{
 const s=await setup(t),prepare=s.db.prepare.bind(s.db),c=s.command();let changed=false;
 s.db.prepare=sql=>{const statement=prepare(sql);if(!sql.includes('FROM team_package_decisions WHERE tenant_id=?1'))return statement;const bind=statement.bind.bind(statement);statement.bind=(...args)=>{const b=bind(...args),first=b.first.bind(b);b.first=async()=>{if(!changed&&s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n){changed=true;await s.ownerService.save(OWNER,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:draft()});}return first();};return b;};return statement;};
 await assert.rejects(()=>s.service.save(TEAM,c),e=>e.code==='team_decision_unconfirmed');s.db.prepare=prepare;
 const r=await s.service.save(TEAM,c);assert.equal(r.outcome,'already_recorded');assert.equal(r.target_state,'HISTORICAL_VERSION');assert.equal(r.history.length,1);
});
test('media-read revocation and valid foreign tenant never create a decision',async t=>{
 const s=await setup(t);s.state.mediaActive=false;await assert.rejects(()=>s.service.save(TEAM,s.command()));s.state.mediaActive=true;
 s.state.policy.tenant_id='synthetic.foreign';await assert.rejects(()=>s.service.save(TEAM,s.command()),e=>e.status===403);
 assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,0);
});
test('expiry after awaited decision-policy resolution denies before database access',async t=>{
 const s=await setup(t);let touches=0;const withSession=s.db.withSession;s.db.withSession=()=>{touches++;throw Error('DB must remain untouched');};
 const service=createTeamPackageDecisionService({environment:s.env,packageReader:s.reader,now:()=>s.state.at,
  resolveDecisionScope:async()=>{await Promise.resolve();s.state.at=s.state.policy.expires_at*1000;return s.state.policy;}});
 await assert.rejects(()=>service.save(TEAM,s.command()),e=>e.status===403);assert.equal(touches,0);s.db.withSession=withSession;
});
test('externally oversized65-row history rejects before any partial history is returned',async t=>{
 const s=await setup(t);await s.service.save(TEAM,s.command());const prepare=s.db.prepare.bind(s.db);
 s.db.prepare=sql=>{const st=prepare(sql);if(!sql.includes('FROM team_package_decisions WHERE tenant_id=?1'))return st;const bind=st.bind.bind(st);st.bind=(...args)=>{const b=bind(...args),first=b.first.bind(b);b.first=async()=>{const row=await first(),item=JSON.parse(row.snapshot)[0];return {snapshot:JSON.stringify(Array.from({length:65},()=>item))};};return b;};return st;};
 await assert.rejects(()=>s.service.read(TEAM,s.query),e=>e.status===503);s.db.prepare=prepare;
});
test('SQL history-byte trigger rolls back an overflowing append and retains complete prior history',async t=>{
 const s=await setup(t);let rejected=false;
 for(let i=0;i<64;i++){
  const before=s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n;
  try{await s.service.save(TEAM,s.command(i,{reason:'é'.repeat(2000)}));}
  catch(e){assert.equal(e.code,'team_decision_unconfirmed');assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,before);assert.equal((await s.service.read(TEAM,s.query)).history.length,before);rejected=true;break;}
 }
 assert.equal(rejected,true);
});

test('exact8192-byte imported body is accepted; one-over rejects without an extra decision',async t=>{
 const s=await setup(t),c=s.command(),url='https://synthetic.invalid/api/team-package-decision',headers={Origin:'https://synthetic.invalid','X-Demo-Intent':'synthetic-demo','Content-Type':'application/json'};
 const body=JSON.stringify(c).padEnd(8192,' ');assert.equal(new TextEncoder().encode(body).length,8192);
 const ok=await s.surface.fetch(new Request(url,{method:'POST',headers,body}),TEAM);assert.equal(ok.status,200,await ok.text());
 const bad=await s.surface.fetch(new Request(url,{method:'POST',headers,body:body+' '}),TEAM);assert.equal(bad.status,413);assert.equal(s.db.db.prepare('SELECT count(*) n FROM team_package_decisions').get().n,1);
});
