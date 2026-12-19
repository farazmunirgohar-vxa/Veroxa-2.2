import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {renderMediaComparisonPage} from '../worker/media-comparison-page.mjs';
const tools=createAttachmentTools(),owner='a'.repeat(64),id='synthetic.attachment-page';
const binding={tenant_id:'synthetic.restaurant',session_id:id,receipt_id:'1'.repeat(64),event_id:'2'.repeat(64),job_id:'3'.repeat(64),verification_result_id:'4'.repeat(64),review_id:'5'.repeat(64)};
const view={schema_version:'veroxa.synthetic-media-comparison/v1',synthetic:true,owner_ref:owner,binding,status:'AVAILABLE',label:'Synthetic sample',
 original:{evidence_id:'6'.repeat(64),content_sha256:'7'.repeat(64),storage_version:'version.1',media_type:'image/png',byte_length:200,width:240,height:120},
 preview:{evidence_id:'8'.repeat(64),content_sha256:'9'.repeat(64),source_sha256:'7'.repeat(64),assessment_id:'b'.repeat(64),rules_sha256:'c'.repeat(64),media_type:'image/png',byte_length:100,width:128,height:64},
 byte_verification:'NOT_PERFORMED',business_truth:'UNCONFIRMED',legal_rights:'UNDETERMINED',content_review:'NOT_PERFORMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'};
const command=()=>({operation_id:randomUUID(),request_id:randomUUID(),request_version:1,request_record_sha256:'d'.repeat(64),binding,original_ref_sha256:view.original.evidence_id,preview_id:view.preview.evidence_id});
function harness({selected=command(),store=new Map(),failures={}}={}){
 class Element{
  constructor(){this.children=[];this.textContent='';this.disabled=false;this.hidden=false;this.parent=null;this.attrs={};this.complete=false;this.naturalWidth=0;this.naturalHeight=0;}
  get isConnected(){return this.root||Boolean(this.parent?.isConnected);}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k]??null;}
 }
 const root=new Element();root.root=true;const ids=['compareOriginal','comparePreview','comparisonState','comparisonNote','comparisonEvidence','refreshComparison','addPhoto','retryPhoto','attachmentState','attachmentRequest'];
 const elements=Object.fromEntries(ids.map(id=>[id,new Element()]));root.append(...Object.values(elements));
 const events={},calls=[];let mutate;
 const transport={run:async(path,options)=>({ok:true,value:path.startsWith('/api/media-comparison')?view:receipt(JSON.parse(options.body))})};
 const context=vm.createContext({document:{documentElement:root,getElementById:id=>elements[id],createElement:()=>new Element()},
  window:{addEventListener:(name,fn)=>{events[name]=fn;},location:{reload(){}}},crypto:{randomUUID},
  MutationObserver:class{constructor(fn){mutate=fn;}observe(){}},
  sessionStorage:{getItem(k){if(failures.read)throw Error('Storage read');return store.get(k)??null;},setItem(k,v){if(failures.write)throw Error('Storage write');store.set(k,v);},removeItem(k){if(failures.remove)throw Error('Storage removal');store.delete(k);}},
  fetch:async(path,options)=>{calls.push({path,options,persisted:store.get(tools.pendingKey(owner))});const r=await transport.run(path,options);
   return {ok:r.ok,status:r.ok?200:503,json:async()=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(r.value))+')',context)};}});
 const html=renderMediaComparisonPage(owner,id,'nonce-test',view,'denied',{command:selected,label:'  Fictional cafe </script><img onerror=evil()>  '});
 vm.runInContext(html.match(/<script nonce="nonce-test">([\s\S]+)<\/script>/)[1],context);
 const image=kind=>elements[kind==='original'?'compareOriginal':'comparePreview'].children[0];
 const load=()=>{for(const kind of ['original','preview']){const i=image(kind);i.complete=true;i.naturalWidth=100;i.naturalHeight=80;i.onload();}};
 return {elements,events,calls,store,failures,transport,html,selected,load,image,mutate:()=>mutate()};
}
const receipt=(c,outcome='attached')=>({schema_version:tools.SCHEMA,synthetic:true,outcome,receipt:{schema_version:tools.SCHEMA,receipt_id:randomUUID(),tenant_id:binding.tenant_id,owner_ref:owner,recorded_at:1791936000,command:c}});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const state=h=>h.elements.attachmentState.textContent;
test('loaded intact pair gates write; frozen pending is stored before send; label is text',async()=>{
 const h=harness();assert.equal(h.elements.addPhoto.disabled,true);await h.elements.addPhoto.onclick();assert.equal(h.calls.length,0);
 h.load();assert.equal(h.elements.addPhoto.disabled,false);await h.elements.addPhoto.onclick();assert.equal(state(h),'Added');assert.equal(h.calls.length,1);
 assert.deepEqual(JSON.parse(h.calls[0].persisted).command,JSON.parse(h.calls[0].options.body));assert.equal(h.store.size,0);assert.equal(h.elements.addPhoto.disabled,true);
 assert.equal(h.elements.attachmentRequest.textContent,'  Fictional cafe </script><img onerror=evil()>  ');assert.ok(!h.html.includes('</script><img onerror=evil()>'));
});
test('double click has exactly one POST and immutable token',async()=>{
 const h=harness();h.load();let finish;h.transport.run=()=>new Promise(resolve=>{finish=resolve;});
 const first=h.elements.addPhoto.onclick();await h.elements.addPhoto.onclick();assert.equal(h.calls.length,1);
 finish({ok:true,value:receipt(JSON.parse(h.calls[0].options.body))});await first;assert.equal(state(h),'Added');
});
for(const failure of ['read','write'])test('storage '+failure+' failure sends nothing',async()=>{
 const h=harness({failures:{[failure]:true}});h.load();await h.elements.addPhoto.onclick();assert.equal(h.calls.length,0);
});
test('lost response uses one GET; unresolved retry retains same command and token',async()=>{
 const h=harness();h.load();h.transport.run=async()=>{throw Error('Lost response');};await h.elements.addPhoto.onclick();
 assert.deepEqual(h.calls.map(c=>c.options.method),['POST','GET']);assert.match(state(h),/Could not confirm/);const sent=h.calls[0].options.body;
 h.transport.run=async(path,options)=>({ok:true,value:receipt(JSON.parse(options.body))});await h.elements.retryPhoto.onclick();assert.equal(h.calls[2].options.body,sent);assert.equal(state(h),'Added');
});
test('reload restores pending only for reconciliation, never automatic POST',async()=>{
 const c=command(),store=new Map([[tools.pendingKey(owner),JSON.stringify({owner_ref:owner,command:c})]]),h=harness({selected:c,store});
 h.transport.run=async()=>({ok:true,value:receipt(c)});h.load();await settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].options.method,'GET');assert.equal(state(h),'Added');
});
for(const change of ['command','owner','schema','extra'])test('untrusted '+change+' acknowledgement cannot report success',async()=>{
 const h=harness();h.load();h.transport.run=async(path,options)=>{
  if(options.method==='GET')return {ok:false};const r=receipt(JSON.parse(options.body));
  if(change==='command')r.receipt.command.request_record_sha256='f'.repeat(64);if(change==='owner')r.receipt.owner_ref='f'.repeat(64);
  if(change==='schema')r.schema_version='wrong';if(change==='extra')r.extra=true;return {ok:true,value:r};
 };await h.elements.addPhoto.onclick();assert.match(state(h),/Could not confirm/);assert.equal(h.store.size,1);assert.equal(h.calls.length,2);
});
test('same association different operation is clearly already added',async()=>{
 const h=harness();h.load();h.transport.run=async(path,options)=>({ok:true,value:receipt({...JSON.parse(options.body),operation_id:randomUUID()},'already_attached')});
 await h.elements.addPhoto.onclick();assert.equal(state(h),'Already added');assert.equal(h.store.size,0);
});
for(const invalidate of ['pagehide','image_error','replacement','refresh'])test(invalidate+' fences late acknowledgement and retains pending',async()=>{
 const h=harness();h.load();let finish;h.transport.run=(path)=>path.startsWith('/api/media-comparison')?Promise.resolve({ok:true,value:view}):new Promise(resolve=>{finish=resolve;});
 const pending=h.elements.addPhoto.onclick();const c=JSON.parse(h.calls[0].options.body);
 if(invalidate==='pagehide')h.events.pagehide();if(invalidate==='image_error')h.image('original').onerror();
 if(invalidate==='replacement'){h.image('preview').setAttribute('src','/other');h.mutate();}
 if(invalidate==='refresh')await h.elements.refreshComparison.onclick();
 finish({ok:true,value:receipt(c)});await pending;assert.notEqual(state(h),'Added');assert.equal(h.store.size,1);assert.equal(h.elements.addPhoto.disabled,true);
});
test('reload with changed same-version request snapshot cannot retry stale selection',async()=>{
 const c=command(),store=new Map([[tools.pendingKey(owner),JSON.stringify({owner_ref:owner,command:c})]]);
 const h=harness({selected:{...c,request_record_sha256:'f'.repeat(64)},store});h.transport.run=async()=>({ok:false});h.load();await settle();
 await h.elements.retryPhoto.onclick();assert.equal(h.calls.length,1);assert.equal(h.calls[0].options.method,'GET');assert.equal(h.store.size,1);
});
test('synchronous click after DOM replacement cannot race the mutation observer',async()=>{
 const h=harness();h.load();h.image('original').setAttribute('src','/replaced');await h.elements.addPhoto.onclick();assert.equal(h.calls.length,0);
});
test('receipt for different same-version snapshot never replaces selected snapshot',async()=>{
 const c=command(),store=new Map([[tools.pendingKey(owner),JSON.stringify({owner_ref:owner,command:c})]]);
 const h=harness({selected:{...c,request_record_sha256:'f'.repeat(64)},store});h.transport.run=async()=>({ok:true,value:receipt(c)});h.load();await settle();
 assert.match(state(h),/Could not confirm/);assert.equal(store.size,1);
});
for(const scenario of ['different photo, unchanged request','older request version'])test('historical recovery: '+scenario+' allows explicit current save',async()=>{
 const selected=command(),prior=scenario==='different photo, unchanged request'
  ?{...selected,operation_id:randomUUID(),binding:{...selected.binding,session_id:'synthetic.previous-photo'},original_ref_sha256:'e'.repeat(64),preview_id:'f'.repeat(64)}
  :{...selected,operation_id:randomUUID()};
 if(scenario==='older request version'){selected.request_version=2;selected.request_record_sha256='f'.repeat(64);}
 const store=new Map([[tools.pendingKey(owner),JSON.stringify({owner_ref:owner,command:prior})]]),h=harness({selected,store});
 h.transport.run=async(path,options)=>({ok:true,value:receipt(options.method==='GET'?prior:JSON.parse(options.body))});
 h.load();await settle();assert.deepEqual(h.calls.map(c=>c.options.method),['GET']);
 assert.equal(state(h),'Previous photo save confirmed');assert.equal(store.size,0);assert.equal(h.elements.addPhoto.disabled,false);
 await h.elements.addPhoto.onclick();assert.deepEqual(h.calls.map(c=>c.options.method),['GET','POST']);
 const sent=JSON.parse(h.calls[1].options.body);assert.equal(tools.association(sent),tools.association(selected));assert.notEqual(sent.operation_id,prior.operation_id);
 assert.deepEqual(JSON.parse(h.calls[1].persisted).command,sent);assert.equal(state(h),'Added');assert.equal(h.elements.addPhoto.disabled,true);assert.equal(store.size,0);
});
for(const removal of ['throws','silent'])test('historical recovery retains pending when storage removal '+removal,async()=>{
 const selected=command(),prior={...selected,operation_id:randomUUID(),request_version:2,request_record_sha256:'f'.repeat(64)};
 const store=new Map([[tools.pendingKey(owner),JSON.stringify({owner_ref:owner,command:prior})]]);
 if(removal==='silent')store.delete=()=>false;
 const h=harness({selected,store,failures:{remove:removal==='throws'}});h.transport.run=async()=>({ok:true,value:receipt(prior)});
 h.load();await settle();assert.equal(store.size,1);assert.equal(h.elements.addPhoto.disabled,true);
 await h.elements.addPhoto.onclick();await h.elements.retryPhoto.onclick();assert.deepEqual(h.calls.map(c=>c.options.method),['GET']);
});
