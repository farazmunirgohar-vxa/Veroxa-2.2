import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {renderMediaComparisonPage} from '../worker/media-comparison-page.mjs';
const OWNER='a'.repeat(64),ID='synthetic.comparison-page';
const initial=()=>({schema_version:'veroxa.synthetic-media-comparison/v1',synthetic:true,owner_ref:OWNER,
 binding:{tenant_id:'synthetic.restaurant',session_id:ID,receipt_id:'1'.repeat(64),event_id:'2'.repeat(64),job_id:'3'.repeat(64),verification_result_id:'4'.repeat(64),review_id:'5'.repeat(64)},
 status:'AVAILABLE',label:'Bundled synthetic sample',original:{evidence_id:'6'.repeat(64),content_sha256:'7'.repeat(64),storage_version:'version.1',media_type:'image/png',byte_length:200,width:240,height:120},
 preview:{evidence_id:'8'.repeat(64),content_sha256:'9'.repeat(64),source_sha256:'7'.repeat(64),assessment_id:'b'.repeat(64),rules_sha256:'c'.repeat(64),media_type:'image/png',byte_length:100,width:128,height:64},
 byte_verification:'NOT_PERFORMED',business_truth:'UNCONFIRMED',legal_rights:'UNDETERMINED',content_review:'NOT_PERFORMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED'});
function harness(value=initial(),unavailable='denied',{observer=true,reader=OWNER}={}){
 class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.textContent='';this.disabled=false;this.parent=null;this.attrs={};this.complete=false;this.naturalWidth=0;this.naturalHeight=0;}
  get isConnected(){return this.root===true||Boolean(this.parent?.isConnected);}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const old of this.children)old.parent=null;this.children=[];this.append(...nodes);}
  setAttribute(key,value){this.attrs[key]=value;}getAttribute(key){return this.attrs[key]??null;}
 }
 const root=new Element();root.root=true;
 const ids=['compareOriginal','comparePreview','comparisonState','comparisonNote','comparisonEvidence','refreshComparison'];
 const elements=Object.fromEntries(ids.map(id=>[id,new Element()]));root.append(...Object.values(elements));
 const events={},calls=[],observations=[];let observerCallback,reloads=0;
 const transport={run:async()=>({status:200,value})};
 const context=vm.createContext({document:{documentElement:root,getElementById:id=>elements[id],createElement:tag=>new Element(tag)},
  window:{addEventListener:(name,fn)=>{events[name]=fn;},location:{reload(){reloads++;}}},
  MutationObserver:observer?class{constructor(fn){observerCallback=fn;}observe(target,options){observations.push({target,options});}}:undefined,
  sessionStorage:new Proxy({},{get(){throw Error('No storage');}}),localStorage:new Proxy({},{get(){throw Error('No storage');}}),
  fetch:async(path,options)=>{calls.push({path,options});const r=await transport.run(path,options);return {ok:r.status>=200&&r.status<300,status:r.status,
   json:async()=>{const data=r.json?await r.json():r.value;return vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(data))+')',context);}};}});
 const html=renderMediaComparisonPage(reader,ID,'test-nonce',value,unavailable);
 vm.runInContext(html.match(/<script nonce="test-nonce">([\s\S]+)<\/script>/)[1],context);
 const image=kind=>elements[kind==='original'?'compareOriginal':'comparePreview'].children[0];
 const load=kind=>{const img=image(kind);img.complete=true;img.naturalWidth=100;img.naturalHeight=80;img.onload();};
 return {elements,events,calls,transport,html,context,image,load,root,Element,observations,mutate:()=>observerCallback(),reloads:()=>reloads};
}
const state=h=>h.elements.comparisonState.textContent;
const refresh=h=>h.elements.refreshComparison.onclick();
const empty=h=>{assert.equal(h.elements.compareOriginal.children.length,0);assert.equal(h.elements.comparePreview.children.length,0);};
const text=node=>[node.textContent,...node.children.map(text)].join(' ');
test('default denied page has no target data, image requests, storage or enabled refresh',async()=>{
 const h=harness(null);assert.equal(state(h),'Access unavailable');empty(h);assert.ok(!h.html.includes(OWNER)&&!h.html.includes(ID));
 assert.equal(h.elements.refreshComparison.disabled,true);await refresh(h);assert.equal(h.calls.length,0);assert.doesNotMatch(h.html,/<img|<form/);
});
for(const reason of ['empty','unavailable'])test('server '+reason+' is explicit and creates no active image capability',async()=>{
 const h=harness(null,reason);assert.equal(state(h),reason==='empty'?'No sample session':'Read unavailable');empty(h);await refresh(h);assert.equal(h.calls.length,0);
});
for(const mode of ['NO_PREVIEW','UNSUPPORTED'])test(mode+' displays no images or processing controls',()=>{
 const value=initial();value.status=mode;value.preview=null;if(mode==='UNSUPPORTED'){value.original.width=null;value.original.height=null;}
 const h=harness(value);empty(h);assert.equal(h.calls.length,0);assert.equal(h.elements.refreshComparison.disabled,false);
 assert.equal(state(h),mode==='NO_PREVIEW'?'No preview yet':'Unsupported byte-only sample');assert.match(h.elements.comparisonNote.textContent,/does not process/);
});
test('each image has exact pins; either load order requires both nonzero images',()=>{
 for(const order of [['original','preview'],['preview','original']]){
  const value=initial(),h=harness(value);assert.equal(state(h),'Loading both images');assert.equal(h.calls.length,0);
  for(const kind of order)assert.equal(h.image(kind).getAttribute('src'),'/api/media-'+kind+'?session='+ID+'&evidence='+value[kind].evidence_id);
  h.load(order[0]);assert.equal(state(h),'Loading both images');h.load(order[1]);assert.equal(state(h),'Both images loaded');
  assert.match(h.elements.comparisonNote.textContent,/not a human preparation decision/);
 }
});
test('one explicit refresh clears old pair, is GET-only and suppresses repeated clicks',async()=>{
 const h=harness();h.load('original');h.load('preview');let finish;
 h.transport.run=()=>new Promise(resolve=>{finish=resolve;});const pending=refresh(h);empty(h);assert.equal(state(h),'Loading');
 await refresh(h);assert.equal(h.calls.length,1);assert.equal(h.elements.refreshComparison.disabled,true);
 assert.equal(h.calls[0].path,'/api/media-comparison?session='+ID);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].options)),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error'});
 finish({status:200,value:initial()});await pending;assert.equal(state(h),'Loading both images');assert.equal(h.elements.refreshComparison.disabled,false);
});
test('an admitted no-preview snapshot can later display the first immutable preview',async()=>{
 const value=initial();value.status='NO_PREVIEW';value.preview=null;const h=harness(value);
 h.transport.run=async()=>({status:200,value:initial()});await refresh(h);assert.equal(state(h),'Loading both images');
});
for(const mode of ['network','503','404','JSON'])test('refresh '+mode+' clears pair and recoverable retry remains manual',async()=>{
 const h=harness();h.transport.run=async()=>{
  if(mode==='network')throw Error('Unavailable');if(mode==='JSON')return {status:200,json:()=>{throw Error('Invalid');}};
  return {status:Number(mode)};
 };
 await refresh(h);empty(h);assert.equal(state(h),'Comparison unavailable');assert.equal(h.elements.refreshComparison.disabled,false);
 h.transport.run=async()=>({status:200,value:initial()});await refresh(h);assert.equal(state(h),'Loading both images');assert.equal(h.calls.length,2);
});
for(const code of [401,403])test('lost access '+code+' clears images and blocks new requests until page admission',async()=>{
 const h=harness();h.transport.run=async()=>({status:code});await refresh(h);empty(h);assert.equal(state(h),'Access unavailable');
 assert.equal(h.elements.refreshComparison.disabled,true);await refresh(h);assert.equal(h.calls.length,1);
});
for(const mode of ['original_pin','original_hash','storage','preview_pin','preview_hash','binding','owner','tenant','truth','extra','disappeared'])test('changed '+mode+' cannot replace immutable comparison',async()=>{
 const h=harness(),value=initial();
 if(mode==='original_pin')value.original.evidence_id='d'.repeat(64);
 if(mode==='original_hash')value.original.content_sha256='d'.repeat(64);
 if(mode==='storage')value.original.storage_version='version.2';
 if(mode==='preview_pin')value.preview.evidence_id='d'.repeat(64);
 if(mode==='preview_hash')value.preview.content_sha256='d'.repeat(64);
 if(mode==='binding')value.binding.receipt_id='d'.repeat(64);
 if(mode==='owner')value.owner_ref='d'.repeat(64);
 if(mode==='tenant')value.binding.tenant_id='synthetic.other';
 if(mode==='truth')value.business_truth='CONFIRMED';
 if(mode==='extra')value.role='team';
 if(mode==='disappeared'){value.preview=null;value.status='NO_PREVIEW';}
 h.transport.run=async()=>({status:200,value});await refresh(h);empty(h);assert.equal(state(h),'Comparison unavailable');
});
for(const mode of ['error','zero_width','zero_height','not_complete','source_changed','srcset','detached','replaced','ancestor_detached','container_replaced'])test('image '+mode+' fences and clears the entire pair',()=>{
 const h=harness(),img=h.image('original'),oldPreview=h.image('preview');
 if(mode==='error')img.onerror();
 else if(['zero_width','zero_height','not_complete'].includes(mode)){
  img.complete=mode!=='not_complete';img.naturalWidth=mode==='zero_width'?0:100;img.naturalHeight=mode==='zero_height'?0:100;img.onload();
 }else{
  if(mode==='source_changed')img.setAttribute('src','/wrong');
  if(mode==='srcset')img.setAttribute('srcset','/wrong 2x');
  if(mode==='detached')h.elements.compareOriginal.replaceChildren();
  if(mode==='replaced')h.elements.compareOriginal.replaceChildren(new h.Element('img'));
  if(mode==='ancestor_detached')h.elements.compareOriginal.parent=null;
  if(mode==='container_replaced')h.elements.compareOriginal=new h.Element();
  h.mutate();
 }
 assert.equal(state(h),'Comparison unavailable');
 // A replaced external container is outside our captured subtree; still no valid pair remains.
 assert.equal(h.elements.comparePreview.children.length,0);
 if(mode!=='container_replaced')empty(h);
 oldPreview.complete=true;oldPreview.naturalWidth=10;oldPreview.naturalHeight=10;oldPreview.onload();assert.equal(state(h),'Comparison unavailable');
});
test('stale load/error callbacks from prior pair cannot touch newer checked images',async()=>{
 const h=harness(),old=h.image('original');await refresh(h);h.load('original');h.load('preview');
 old.complete=true;old.naturalWidth=100;old.naturalHeight=100;old.onload();old.onerror();assert.equal(state(h),'Both images loaded');
 assert.notEqual(h.image('original'),old);
});
for(const phase of ['fetch','json'])test('pagehide during '+phase+' fences responses and history restore reloads',async()=>{
 const h=harness(),old=h.image('original');let finish;
 h.transport.run=phase==='fetch'?()=>new Promise(resolve=>{finish=resolve;}):async()=>({status:200,json:()=>new Promise(resolve=>{finish=resolve;})});
 const pending=refresh(h);if(phase==='json')for(let i=0;i<10&&!finish;i++)await Promise.resolve();
 assert.equal(typeof finish,'function');h.events.pagehide();empty(h);assert.equal(state(h),'Page inactive');
 finish(phase==='fetch'?{status:200,value:initial()}:initial());await pending;old.onerror();empty(h);assert.equal(state(h),'Page inactive');
 await refresh(h);assert.equal(h.calls.length,1);h.events.pageshow({persisted:true});assert.equal(h.reloads(),1);h.events.pageshow({persisted:false});assert.equal(h.reloads(),1);
});
test('missing mutation tracking fails closed; observer watches source and ancestor changes',()=>{
 const denied=harness(initial(),'denied',{observer:false});empty(denied);assert.equal(denied.elements.refreshComparison.disabled,true);
 const h=harness();assert.equal(h.observations[0].target,h.root);
 assert.deepEqual(JSON.parse(JSON.stringify(h.observations[0].options)),{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
});
test('labels and script terminators are inert exact text; page adds only one manual control',()=>{
 const value=initial(),payload='</script><img src=x onerror="globalThis.executed=true">';value.label=payload;
 const h=harness(value);assert.ok(text(h.elements.comparisonEvidence).includes(payload));assert.equal(vm.runInContext('globalThis.executed',h.context),undefined);
 assert.equal((h.html.match(/<script nonce=/g)||[]).length,1);assert.equal((h.html.match(/<\/script>/g)||[]).length,1);assert.equal((h.html.match(/<button /g)||[]).length,1);
 assert.ok(!h.html.includes(payload));assert.doesNotMatch(h.html,/innerHTML|insertAdjacentHTML|document\.write|<input|<form|setInterval|sendBeacon/);
 assert.match(h.html,/aria-live="polite"/);assert.match(h.html,/Business truth: UNCONFIRMED/);assert.match(h.html,/Legal rights: undetermined/);
});
test('renderer rejects malformed bootstrap or nonce',()=>{
 assert.throws(()=>renderMediaComparisonPage(OWNER,ID,'"><script>'));
 assert.throws(()=>renderMediaComparisonPage('bad',ID,'nonce'));
 assert.throws(()=>renderMediaComparisonPage(OWNER,ID,'nonce',{status:'AVAILABLE'}));
});

const TEAM='d'.repeat(64);
function assigned(){const comparison=initial();return {schema_version:'veroxa.synthetic-team-media-comparison/v1',synthetic:true,team_ref:TEAM,
 assignment:{schema_version:'veroxa.synthetic-team-media-assignment/v1',kind:'synthetic_team_media_reader',tenant_id:'synthetic.restaurant',
  reader_ref_sha256:TEAM,source_owner_ref_sha256:OWNER,binding:comparison.binding,original_ref_sha256:comparison.original.evidence_id,
  preview_id:comparison.preview.evidence_id,assignment_version:1,action:'media-comparison:read',assignment_ref_sha256:'e'.repeat(64)},comparison};}
const teamHarness=(value=assigned(),options={})=>harness(value,'denied',{reader:TEAM,...options});
for(const order of [['original','preview'],['preview','original']])test('Team page retains distinct identity and both-image order '+order.join('/'),async()=>{
 const v=assigned(),h=teamHarness(v);assert.match(h.html,/Explicitly assigned synthetic Team reader/);assert.match(h.html,/does not associate media with an Owner request/);
 for(const k of order)assert.equal(h.image(k).getAttribute('src'),'/api/media-'+k+'?session='+ID+'&evidence='+v.comparison[k].evidence_id);
 h.load(order[0]);assert.equal(state(h),'Loading both images');h.load(order[1]);assert.equal(state(h),'Both images loaded');
 await refresh(h);assert.equal(state(h),'Loading both images');assert.equal(h.calls.length,1);
});
for(const mode of ['assignment_id','assignment_version','reader','source_owner','original','preview','grant_extra','legacy'])test('Team page rejects changed '+mode,async()=>{
 const h=teamHarness();let v=assigned();
 if(mode==='assignment_id')v.assignment.assignment_ref_sha256='f'.repeat(64);
 if(mode==='assignment_version')v.assignment.assignment_version=2;
 if(mode==='reader')v.assignment.reader_ref_sha256=OWNER;if(mode==='source_owner')v.assignment.source_owner_ref_sha256=TEAM;
 if(mode==='original')v.comparison.original.evidence_id='f'.repeat(64);if(mode==='preview')v.comparison.preview.evidence_id='f'.repeat(64);
 if(mode==='grant_extra')v.assignment.role='team';if(mode==='legacy')v=initial();
 h.transport.run=async()=>({status:200,value:v});await refresh(h);empty(h);assert.equal(state(h),'Comparison unavailable');
});
test('Team null preview assignment cannot silently acquire a first preview',async()=>{
 const value=assigned();value.assignment.preview_id=null;value.comparison.preview=null;value.comparison.status='NO_PREVIEW';
 const h=teamHarness(value);h.transport.run=async()=>({status:200,value:assigned()});await refresh(h);empty(h);assert.equal(state(h),'Comparison unavailable');
});
for(const mode of ['error','source_changed','detached','replaced','ancestor_detached'])test('Team image '+mode+' clears both images',()=>{
 const h=teamHarness();const img=h.image('original');
 if(mode==='error')img.onerror();else{
  if(mode==='source_changed')img.setAttribute('src','/wrong');if(mode==='detached')h.elements.compareOriginal.replaceChildren();
  if(mode==='replaced')h.elements.compareOriginal.replaceChildren(new h.Element('img'));if(mode==='ancestor_detached')h.elements.compareOriginal.parent=null;
  h.mutate();
 }
 empty(h);assert.equal(state(h),'Comparison unavailable');
});
test('Team page with absent observer, lost access and pagehide fails closed',async()=>{
 const unavailable=teamHarness(assigned(),{observer:false});empty(unavailable);assert.equal(unavailable.elements.refreshComparison.disabled,true);
 const denied=teamHarness();denied.transport.run=async()=>({status:403});await refresh(denied);empty(denied);assert.equal(state(denied),'Access unavailable');
 assert.equal(denied.elements.refreshComparison.disabled,true);
 const h=teamHarness();let finish;h.transport.run=()=>new Promise(resolve=>{finish=resolve;});const pending=refresh(h);h.events.pagehide();
 finish({status:200,value:assigned()});await pending;empty(h);assert.equal(state(h),'Page inactive');h.events.pageshow({persisted:true});assert.equal(h.reloads(),1);
});
test('Team labels remain inert text inside the assigned view',()=>{
 const v=assigned();v.comparison.label='</script><img src=x onerror="globalThis.executed=true">';const h=teamHarness(v);
 assert.ok(text(h.elements.comparisonEvidence).includes(v.comparison.label));assert.equal(vm.runInContext('globalThis.executed',h.context),undefined);
 assert.equal((h.html.match(/<script nonce=/g)||[]).length,1);assert.equal((h.html.match(/<\/script>/g)||[]).length,1);
});
