import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import demo,{createDemoWorker,createTeamOwnerPackageService,createTeamMediaReadAccess,createMediaReadAccess,
 createOwnerMediaAttachmentService,FIXTURES,bytesOf,hashBytes,upload,processPreview} from '../worker/index.js';
import {createOwnerRequestService,createTeamRequestReadService} from '../worker/owner-requests.mjs';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {createTeamPackageTools} from '../worker/team-package-contract.mjs';
import {createOwnerRequestTools} from '../worker/owner-request-contract.mjs';
import {createComparisonTools} from '../worker/media-comparison.mjs';
import {createTeamPackageSurface} from '../worker/team-package-surface.mjs';
import {renderTeamPackagePage} from '../worker/team-package-page.mjs';
import {TEAM_PACKAGE_LIMITS} from '../worker/team-package.mjs';
import {draftTools} from '../worker/onboarding-draft.mjs';
import {environment} from './synthetic-storage.mjs';
const a=createAttachmentTools(),owners=createOwnerRequestTools(draftTools),tools=createTeamPackageTools(owners,a,createComparisonTools());
const identity='synthetic.package.team',owner=await hashBytes('synthetic.package.owner'),team=await hashBytes(identity),other=await hashBytes('synthetic.package.other');
const draft=()=>({schema_version:draftTools.SCHEMA,restaurant_label:'  Synthetic cafe </script>  ',priority:'lunch',facts:[{category:'hours',wording:'  Synthetic hours </script>  ',valid_from:'2026-10-18',valid_to:'2026-10-19',source_note:'Supplied only',status:'UNCONFIRMED'}]});
const http=(path,method='GET',actor=identity)=>new Request('https://synthetic.invalid'+path,{method,headers:{'oai-authenticated-user-id':actor}});
async function setup(t,{attach=true}={}){
 const env=environment(t),state={at:Math.floor(Date.now()/1000),assignments:new Map(),objects:new Map(),requestScope:{kind:'synthetic_team_reader',team_ref:team,tenant_id:'synthetic.restaurant',owner_ref:owner},principal:{kind:'human',ref_sha256:team},mediaCalls:0,hook:null};
 const ownerService=createOwnerRequestService({database:()=>env.DB,resolveOwnerScope:()=>({kind:'synthetic_owner',owner_ref:owner,tenant_id:'synthetic.restaurant'})});
 const saved=(await ownerService.save(owner,{operation_id:randomUUID(),request_id:null,expected_version:0,draft:draft()})).request;
 const sourceAccess=binding=>createMediaReadAccess({resolvePrincipal:()=>({kind:'human',ref_sha256:owner}),resolveMembership:()=>({tenant_id:binding.tenant_id,principal_ref_sha256:owner,membership_id:'synthetic.package.owner',role:'restaurant_owner',actions:['technical-review:read','preview:read'],status:'active',grant_revision:1,current_revision:1,expires_at:state.at+3000}),resolveObject:()=>({tenant_id:binding.tenant_id,owner_ref_sha256:owner,binding})});
 async function add(operation='package.upload.0001'){
  const image=FIXTURES.find(f=>f.width),{binding}=await upload(env,owner,operation,image.id,bytesOf(image));
  await processPreview(env,owner,{binding,operation_id:operation+'.preview',expected_preview_version:0});
  const attachment=createOwnerMediaAttachmentService({environment:env,mediaReadAccess:sourceAccess(binding),resolveAttachmentScope:()=>({kind:'synthetic_owner_attachment',owner_ref:owner,tenant_id:binding.tenant_id,actions:['owner-media:read','owner-media:attach'],expires_at:state.at+3000})});
  const command=(await attachment.select(owner,binding.session_id)).command,receipt=(await attachment.attach(owner,command)).receipt;
  const payload={schema_version:'veroxa.synthetic-team-media-assignment/v1',kind:'synthetic_team_media_reader',tenant_id:binding.tenant_id,reader_ref_sha256:team,source_owner_ref_sha256:owner,binding,original_ref_sha256:command.original_ref_sha256,preview_id:command.preview_id,assignment_version:1,action:'media-comparison:read'};
  state.assignments.set(binding.session_id,{record:{...payload,assignment_ref_sha256:await hashBytes(a.canonical(payload))},status:'active',current_version:1,expires_at:state.at+3000});
  state.objects.set(binding.session_id,{tenant_id:binding.tenant_id,owner_ref_sha256:owner,binding,original_ref_sha256:command.original_ref_sha256,preview_id:command.preview_id});
  return {binding,receipt,command};
 }
 const entry=attach?await add():null;
 const access=createTeamMediaReadAccess({resolvePrincipal:target=>{state.mediaCalls++;state.hook?.('principal',target);return state.principal;},resolveAssignment:target=>{state.mediaCalls++;state.hook?.('assignment',target);return state.assignments.get(target.session_id);},resolveObject:target=>{state.mediaCalls++;state.hook?.('object',target);return state.objects.get(target.session_id);},now:()=>{const at=state.at;state.clockHook?.();return at;}});
 const options={environment:env,mediaReadAccess:access,resolveTeamScope:()=>state.requestScope,now:()=>state.at};
 const service=createTeamOwnerPackageService(options),worker=createDemoWorker({teamOwnerPackageServiceFactory:environment=>createTeamOwnerPackageService({...options,environment})});
 return {env,state,ownerService,saved,entry,add,access,options,service,worker,query:{request_id:saved.request_id}};
}
const rows=env=>a.canonical(env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,env.DB.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));
async function unchanged(env,fn){const before=rows(env),changes=env.DB.db.prepare('SELECT total_changes() n').get().n,reads=env.BUCKET.reads,puts=env.BUCKET.puts;const result=await fn();assert.equal(rows(env),before);assert.equal(env.DB.db.prepare('SELECT total_changes() n').get().n,changes);assert.equal(env.BUCKET.reads,reads);assert.equal(env.BUCKET.puts,puts);return result;}
test('distinct Team reads exact canonical request, immutable receipt and original/preview provenance with zero writes or R2 reads',async t=>{
 const s=await setup(t),value=await unchanged(s.env,()=>s.service.read(team,s.query));
 assert.deepEqual(value.request,s.saved);assert.deepEqual(value.attachments[0].receipt,s.entry.receipt);
 assert.equal(value.request_record_sha256,await hashBytes(a.canonical(s.saved)));assert.equal(value.current_attachment_state,'ATTACHED_TO_CURRENT_VERSION');
 assert.equal(value.attachments[0].state,'CURRENT_VERSION');assert.equal(value.attachments[0].media.team_ref,team);assert.equal(value.attachments[0].media.comparison.owner_ref,owner);
 assert.equal(value.attachments[0].media.comparison.byte_verification,'NOT_PERFORMED');assert.equal(value.metadata_only,true);
 assert.deepEqual(Object.keys(s.service),['read']);assert.ok(Object.isFrozen(s.service));
 const ownerRead=await s.ownerService.read(owner,s.query),teamRead=await createTeamRequestReadService({database:()=>s.env.DB,resolveTeamScope:()=>s.state.requestScope}).read(team,s.query);
 assert.deepEqual(value.request,ownerRead.request);assert.deepEqual(value.request,teamRead.request);
 const api=await unchanged(s.env,()=>s.worker.fetch(http('/api/team-owner-package?request_id='+s.saved.request_id),s.env));assert.equal(api.status,200);assert.deepEqual(await api.json(),value);
 assert.equal(api.headers.get('Cache-Control'),'private, no-store');
});
test('new Owner version preserves exact historical attachment without inventing a current association; new receipt is separate',async t=>{
 const s=await setup(t),first=await s.service.read(team,s.query);
 const next=(await s.ownerService.save(owner,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:{...draft(),priority:'dinner'}})).request;
 const historical=await unchanged(s.env,()=>s.service.read(team,s.query));assert.deepEqual(historical.request,next);assert.equal(historical.current_attachment_state,'NONE_FOR_CURRENT_VERSION');
 assert.equal(historical.attachments[0].state,'HISTORICAL_VERSION');assert.deepEqual(historical.attachments[0].request_version_record,s.saved);assert.deepEqual(historical.attachments[0].receipt,first.attachments[0].receipt);
 await s.add('package.upload.0002');const both=await s.service.read(team,s.query);assert.equal(both.attachments.length,2);assert.equal(both.current_attachment_state,'ATTACHED_TO_CURRENT_VERSION');
 assert.deepEqual(both.attachments.map(item=>item.state).sort(),['CURRENT_VERSION','HISTORICAL_VERSION']);
});
test('no receipt is explicit and does not resolve any media assignment',async t=>{
 const s=await setup(t,{attach:false}),value=await unchanged(s.env,()=>s.service.read(team,s.query));assert.equal(value.current_attachment_state,'NONE_FOR_CURRENT_VERSION');assert.deepEqual(value.attachments,[]);assert.equal(s.state.mediaCalls,0);
});
for(const kind of ['default','plain','owner'])test(kind+' media wiring denies before storage',async()=>{
 let touched=0;const env=new Proxy({},{get(){touched++;throw Error('Storage touched');}});
 const access=kind==='plain'?{resolve(){},authorize(){}}:kind==='owner'?createMediaReadAccess():undefined;
 const service=createTeamOwnerPackageService({environment:env,mediaReadAccess:access,resolveTeamScope:()=>({kind:'synthetic_team_reader',team_ref:team,tenant_id:'synthetic.restaurant',owner_ref:owner})});
 await assert.rejects(()=>service.read(team,{request_id:randomUUID()}),/denied/);assert.equal(touched,0);
});
for(const mode of ['owner_identity','other_team','request_scope_missing','request_owner_equal','request_tenant','request_kind','media_missing','media_revoked','media_expired','media_stale','principal','object_owner','object_tenant','rights','rights_expired'])test('fail closed '+mode,async t=>{
 const s=await setup(t),assignment=s.state.assignments.get(s.entry.binding.session_id);let reader=team;
 if(mode==='owner_identity')reader=owner;if(mode==='other_team')reader=other;if(mode==='request_scope_missing')s.state.requestScope=null;
 if(mode==='request_owner_equal')s.state.requestScope.owner_ref=team;if(mode==='request_tenant')s.state.requestScope.tenant_id='synthetic.foreign';if(mode==='request_kind')s.state.requestScope.kind='synthetic_owner';
 if(mode==='media_missing')s.state.assignments.clear();if(mode==='media_revoked')assignment.status='revoked';if(mode==='media_expired')assignment.expires_at=s.state.at;if(mode==='media_stale')assignment.current_version=2;
 if(mode==='principal')s.state.principal.kind='service';if(mode==='object_owner')s.state.objects.get(s.entry.binding.session_id).owner_ref_sha256=other;if(mode==='object_tenant')s.state.objects.get(s.entry.binding.session_id).tenant_id='synthetic.foreign';
 if(mode==='rights')s.env.DB.db.exec('UPDATE demo_image_permissions SET internal_review=0');if(mode==='rights_expired')s.env.DB.db.exec('UPDATE demo_image_permissions SET expires_at=1');
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(reader,s.query)));
});
for(const mode of ['record_digest','row_owner','row_operation','row_association','request_history','orphan_operation','preview_blob','preview_audit','original_record','receipt_extra'])test('corrupt '+mode+' is unavailable without media bytes',async t=>{
 const s=await setup(t),db=s.env.DB.db;
 if(mode.startsWith('row_')||mode.startsWith('record_')||mode==='receipt_extra')db.exec('DROP TRIGGER owner_media_attachment_no_update');
 if(mode==='record_digest')db.exec("UPDATE owner_media_attachments SET record=json_set(record,'$.command.request_record_sha256','"+'0'.repeat(64)+"')");
 if(mode==='row_owner')db.exec("UPDATE owner_media_attachments SET owner_ref='"+other+"'");
 if(mode==='row_operation')db.prepare('UPDATE owner_media_attachments SET operation_id=?').run(randomUUID());
 if(mode==='row_association')db.exec("UPDATE owner_media_attachments SET association='{}'");
 if(mode==='request_history')db.exec("DROP TRIGGER owner_setup_versions_no_update; UPDATE owner_setup_versions SET record=json_set(record,'$.draft.priority','invalid')");
 if(mode==='orphan_operation'){db.exec('PRAGMA foreign_keys=OFF; DROP TRIGGER owner_setup_operations_binding');db.prepare('INSERT INTO owner_setup_operations VALUES(?,?,?,?,?,?)').run('synthetic.restaurant',owner,randomUUID(),'{}',randomUUID(),1);}
 if(mode==='preview_blob')db.exec('DROP TRIGGER image_preview_no_update; UPDATE demo_image_previews SET png=zeroblob(length(png))');
 if(mode==='preview_audit')db.exec("DROP TRIGGER image_audit_no_update; UPDATE demo_image_audit SET record='{}'");
 if(mode==='original_record')db.exec("DROP TRIGGER demo_records_no_update; UPDATE demo_records SET record='{}' WHERE kind='original'");
 if(mode==='receipt_extra')db.exec("UPDATE owner_media_attachments SET record=json_set(record,'$.unexpected',1)");
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.query),/unavailable/));
});
test('request change between observations is a conflict; immutable receipt survives',async t=>{
 const s=await setup(t),prepare=s.env.DB.prepare.bind(s.env.DB);let snapshots=0;
 s.env.DB.prepare=sql=>{const statement=prepare(sql);if(sql.startsWith('SELECT CASE WHEN length(CAST(snapshot')){const bind=statement.bind.bind(statement);statement.bind=(...args)=>{const bound=bind(...args),first=bound.first.bind(bound);bound.first=async()=>{snapshots++;if(snapshots===2)await s.ownerService.save(owner,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:draft()});return first();};return bound;};}return statement;};
 await assert.rejects(()=>s.service.read(team,s.query),/changed/);assert.equal(s.env.DB.db.prepare('SELECT count(*) n FROM owner_media_attachments').get().n,1);
});
test('final authority rejects a request-scope revocation after all storage reads',async t=>{
 const s=await setup(t),prepare=s.env.DB.prepare.bind(s.env.DB);let snapshots=0;
 s.env.DB.prepare=sql=>{const st=prepare(sql);if(sql.startsWith('SELECT CASE WHEN length(CAST(snapshot')){const bind=st.bind.bind(st);st.bind=(...args)=>{const b=bind(...args),first=b.first.bind(b);b.first=async()=>{const result=await first();if(++snapshots===2)s.state.requestScope=null;return result;};return b;};}return st;};
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.query),/denied/));
});
test('earlier media assignment revoked while collecting a second session is denied in re-observation',async t=>{
 const s=await setup(t);const second=await s.add('package.upload.0002');
 s.state.hook=(kind,target)=>{if(kind==='object'&&target.session_id===second.binding.session_id)s.state.assignments.get(s.entry.binding.session_id).status='revoked';};
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.query),/denied/));
});
test('synchronous expiry after resolved final authority withholds the package in its actual caller continuation',async t=>{
 const s=await setup(t),prepare=s.env.DB.prepare.bind(s.env.DB);let snapshots=0,final=false;
 s.env.DB.prepare=sql=>{const st=prepare(sql);if(sql.startsWith('SELECT CASE WHEN length(CAST(snapshot')){const bind=st.bind.bind(st);st.bind=(...args)=>{const b=bind(...args),first=b.first.bind(b);b.first=async()=>{const result=await first();if(++snapshots===2)final=true;return result;};return b;};}return st;};
 s.state.clockHook=()=>{if(final)queueMicrotask(()=>{s.state.at=s.state.assignments.get(s.entry.binding.session_id).expires_at;});};
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.query),/denied/));
});
test('LIMITATION: later session authority can revoke an already observed assignment',async t=>{
 const s=await setup(t);await s.add('package.upload.0002');const prepare=s.env.DB.prepare.bind(s.env.DB);let snapshots=0,final=false,firstId=null;
 s.env.DB.prepare=sql=>{const st=prepare(sql);if(sql.startsWith('SELECT CASE WHEN length(CAST(snapshot')){const bind=st.bind.bind(st);st.bind=(...args)=>{const b=bind(...args),first=b.first.bind(b);b.first=async()=>{const result=await first();if(++snapshots===2)final=true;return result;};return b;};}return st;};
 s.state.hook=(kind,target)=>{if(!final)return;if(firstId===null)firstId=target.session_id;if(kind==='object'&&target.session_id!==firstId)s.state.assignments.get(firstId).status='revoked';};
 const value=await unchanged(s.env,()=>s.service.read(team,s.query));assert.equal(value.attachments.length,2);assert.equal(s.state.assignments.get(firstId).status,'revoked');
 t.diagnostic('Documented sequential-observation counterexample across sessions. No atomic authority, coherent revocation fence, live admission, or instantaneous HTTP revocation is claimed.');
});
test('malformed, duplicate and guessed request selectors do not broaden the query',async t=>{
 const s=await setup(t);let evaluated=0;const accessor={};Object.defineProperty(accessor,'request_id',{enumerable:true,get(){evaluated++;return s.saved.request_id;}});
 for(const query of [{},{request_id:'bad'},{...s.query,version:1},{...s.query,[Symbol('extra')]:1},accessor])await assert.rejects(()=>s.service.read(team,query),/malformed/);
 assert.equal(evaluated,0);await assert.rejects(()=>s.service.read(team,{request_id:randomUUID()}),/not_found/);
 for(const path of ['/api/team-owner-package?request_id='+s.saved.request_id+'&request_id='+s.saved.request_id,'/api/team-owner-package?version=1','/team/package'])assert.equal((await s.worker.fetch(http(path),s.env)).status,400);
});
test('HTTP default/unknown service denies; wrong methods never construct services or acquire a body',async t=>{
 const s=await setup(t),path='/api/team-owner-package?request_id='+s.saved.request_id;
 assert.equal((await demo.fetch(http(path),s.env)).status,403);assert.equal((await createTeamPackageSurface({read(){throw Error('No');}}).fetch(http(path),team)).status,403);
 let factories=0;const worker=createDemoWorker({teamOwnerPackageServiceFactory:()=>{factories++;throw Error('No');}});
 const response=await worker.fetch(http(path,'POST'),s.env);assert.equal(response.status,405);assert.equal(response.headers.get('Allow'),'GET');assert.equal(factories,0);
 assert.equal((await worker.fetch(http('/unrelated'),s.env)).status,404);
});
test('finite availability bounds reject excess complete history and observation without truncation',async t=>{
 assert.deepEqual(TEAM_PACKAGE_LIMITS,{observation_bytes:262144,request_versions:32,receipts:16});
 const s=await setup(t,{attach:false});for(let version=1;version<32;version++)await s.ownerService.save(owner,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:version,draft:draft()});
 assert.equal((await s.service.read(team,s.query)).request.version,32);await s.ownerService.save(owner,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:32,draft:draft()});
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.query),/unavailable/));
 const b=await setup(t);b.env.DB.db.exec('DROP TRIGGER owner_setup_versions_no_update');b.env.DB.db.prepare('UPDATE owner_setup_versions SET record=record||?').run(' '.repeat(262144));await unchanged(b.env,()=>assert.rejects(()=>b.service.read(team,b.query),/unavailable/));
});
test('receipt availability overflow rejects the complete set before any media observation',async t=>{
 const s=await setup(t),receipt=s.entry.receipt;
 for(let index=1;index<=16;index++){
  const command={...receipt.command,operation_id:randomUUID(),preview_id:index.toString(16).padStart(64,'0')},record={...receipt,receipt_id:randomUUID(),command};
  s.env.DB.db.prepare('INSERT INTO owner_media_attachments VALUES(?,?,?,?,?,?,?,?)').run(record.receipt_id,record.tenant_id,owner,command.operation_id,command.request_id,command.request_version,a.association(command),JSON.stringify(record));
 }
 await unchanged(s.env,()=>assert.rejects(()=>s.service.read(team,s.query),/unavailable/));assert.equal(s.state.mediaCalls,0);
});

function harness(initial=null,unavailable='denied'){
 class Element{constructor(){this.children=[];this.textContent='';this.disabled=false;}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}}
 const elements=Object.fromEntries(['packageState','packageMessage','packageRecord','refreshPackage'].map(id=>[id,new Element()])),events={},calls=[],transport={run:async()=>({status:200,value:initial})};let reloads=0;
 const context=vm.createContext({document:{getElementById:id=>elements[id],createElement:()=>new Element()},window:{addEventListener:(name,fn)=>{events[name]=fn;},location:{reload(){reloads++;}}},
  sessionStorage:new Proxy({},{get(){throw Error('No browser storage');}}),localStorage:new Proxy({},{get(){throw Error('No browser storage');}}),
  fetch:async(path,options)=>{calls.push({path,options});const response=await transport.run();return {ok:response.status>=200&&response.status<300,status:response.status,json:async()=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(response.value))+')',context)};}});
 const html=renderTeamPackagePage(team,'nonce-test',initial,unavailable);vm.runInContext(html.match(/<script nonce="nonce-test">([\s\S]+)<\/script>/)[1],context);
 return {elements,events,calls,transport,html,reloads:()=>reloads};
}
const visible=node=>[node.textContent,...node.children.map(visible)].join(' ');
test('page shows exact current request, receipt, original and preview provenance; unsafe text remains text',async t=>{
 const s=await setup(t),value=await s.service.read(team,s.query),h=harness(value),text=visible(h.elements.packageRecord);
 for(const needle of [s.saved.request_id,s.saved.draft.restaurant_label,s.saved.draft.facts[0].wording,s.entry.receipt.receipt_id,s.entry.command.original_ref_sha256,s.entry.command.preview_id,'Source SHA-256','Metadata only','UNCONFIRMED'])assert.ok(text.includes(needle),needle);
 assert.equal(h.calls.length,0);assert.ok(!h.html.includes(s.saved.draft.facts[0].wording));
 const response=await s.worker.fetch(http('/team/package?request_id='+s.saved.request_id),s.env);assert.equal(response.status,200);assert.match(response.headers.get('Content-Security-Policy'),/img-src 'none'/);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});
test('page refresh advances Owner version truthfully, preserves historical receipt and labels failed refresh stale',async t=>{
 const s=await setup(t),value=await s.service.read(team,s.query),h=harness(value);
 await s.ownerService.save(owner,{operation_id:randomUUID(),request_id:s.saved.request_id,expected_version:1,draft:draft()});
 const next=await s.service.read(team,s.query);h.transport.run=async()=>({status:200,value:next});await h.elements.refreshPackage.onclick();
 assert.match(visible(h.elements.packageRecord),/Historical attachment · request version 1/);assert.match(visible(h.elements.packageRecord),/No attachment receipt belongs to the current/);
 assert.equal(h.calls[0].path,'/api/team-owner-package?request_id='+s.saved.request_id);assert.equal(h.calls[0].options.cache,'no-store');
 h.transport.run=async()=>({status:503});await h.elements.refreshPackage.onclick();assert.equal(h.elements.packageState.textContent,'Stale copy');assert.match(h.elements.packageMessage.textContent,/freshness unverified/);
 h.transport.run=async()=>({status:200,value:next});await h.elements.refreshPackage.onclick();assert.equal(h.elements.packageState.textContent,'Saved package');
});
test('page rejects malformed or inconsistent refresh and clears data on denied access and pagehide',async t=>{
 const s=await setup(t),value=await s.service.read(team,s.query),h=harness(value),bad=structuredClone(value);bad.attachments=[];bad.current_attachment_state='NONE_FOR_CURRENT_VERSION';
 h.transport.run=async()=>({status:200,value:bad});await h.elements.refreshPackage.onclick();assert.equal(h.elements.packageState.textContent,'Stale copy');assert.ok(visible(h.elements.packageRecord).includes(s.entry.receipt.receipt_id));
 h.transport.run=async()=>({status:403});await h.elements.refreshPackage.onclick();assert.equal(visible(h.elements.packageRecord).trim(),'');assert.equal(h.elements.refreshPackage.disabled,true);
 const again=harness(value);again.events.pagehide();assert.equal(visible(again.elements.packageRecord).trim(),'');again.events.pageshow({persisted:true});assert.equal(again.reloads(),1);
});
test('denied/unavailable page does not invent empty state or perform network calls',async()=>{
 for(const reason of ['denied','unavailable']){const h=harness(null,reason);await h.elements.refreshPackage.onclick();assert.equal(h.calls.length,0);assert.equal(visible(h.elements.packageRecord).trim(),'');assert.equal(h.elements.refreshPackage.disabled,true);}
});
test('valid canonical timestamps beyond Date display range retain their exact numeric values',async t=>{
 const s=await setup(t,{attach:false}),value=await s.service.read(team,s.query);
 value.request.created_at=Number.MAX_SAFE_INTEGER-1;value.request.saved_at=Number.MAX_SAFE_INTEGER-1;
 const h=harness(value);assert.match(visible(h.elements.packageRecord),/9007199254740990 milliseconds since Unix epoch/);
});
test('strict wire contract rejects extra fields and cross-version receipt pin mismatch',async t=>{
 const s=await setup(t),value=await s.service.read(team,s.query);assert.throws(()=>tools.envelope({...value,grant:true},team));
 const bad=structuredClone(value);bad.attachments[0].receipt.command.preview_id='0'.repeat(64);assert.throws(()=>tools.envelope(bad,team));
});
