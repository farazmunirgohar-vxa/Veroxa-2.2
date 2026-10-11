import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {PAGE} from '../worker/index.js';

// Local JavaScript/DOM state-machine tests only. No browser, layout, pixel,
// accessibility, gateway authentication, or hosted D1/R2 claim is made here.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const response=(data,ok=true)=>({ok,json:async()=>data});
const hash=letter=>letter.repeat(64);
const binding=id=>({tenant_id:'synthetic.demo',session_id:id,receipt_id:hash('a'),event_id:hash('b'),job_id:hash('c'),verification_result_id:hash('d'),review_id:hash('e')});
const technical=id=>({binding:binding(id),current_eligibility:{state:'VERIFIED',code:null},technical_status:'AWAITING_TECHNICAL_DECISION',decision_version:0,verification_attempt:1,history:[],synthetic_image_available:true,synthetic_preview_exists:true});
const humanView=(id,overrides={})=>({binding:binding(id),technical_status:'AWAITING_TECHNICAL_DECISION',technical_verification:{state:'VERIFIED',code:null},current_eligibility:{state:'ELIGIBLE',code:null},human_status:'AWAITING_REVIEW',current_acceptance:overrides.human_status==='RETAINED_FOR_PREPARATION',review_version:0,latest_decision:null,history:[],preview:{preview_id:hash('f'),content_sha256:hash('1'),source_sha256:hash('2'),assessment_id:hash('3'),rules_sha256:hash('4')},original:{original_ref_sha256:hash('5'),content_sha256:hash('2')},authority:{actor_ref:'synthetic.reviewer.demo',revision:1,kind:'synthetic_reviewer'},restaurant_truth:'NOT_CONFIRMED',ready:'NOT_CREATED',publication_approval:'NOT_GRANTED',...overrides});
const decision=(version=1,kind='RETAIN_FOR_PREPARATION',reason='')=>({version,decision:kind,reason,decision_id:hash('6'),decided_at:1780000000});
export function humanDomHarness(handler,initialStorage=[]){
 class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.disabled=false;this.hidden=false;this._text='';this.naturalWidth=16;this.naturalHeight=16;this.className='';}
  get textContent(){return this._text+this.children.map(child=>child.textContent).join('')}
  set textContent(value){this._text=String(value);this.children=[];}
  replaceChildren(...children){this._text='';this.children=[...children];if(this.tag==='select')this.value='';}
  append(...children){this.children.push(...children);if(this.tag==='select'&&!this.value&&children.length)this.value=children[0].value;}
  set innerHTML(value){throw Error('Unsafe HTML assignment: '+value)}
 }
 const ids=[...PAGE.matchAll(/<(\w+)\b[^>]*\bid="([^"]+)"/g)];
 const elements=Object.fromEntries(ids.map(([,tag,id])=>[id,new Element(tag)]));elements.sample.value='sample.one';
 const store=new Map(initialStorage);
 const context=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new Element(tag)},sessionStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},fetch:handler,crypto,console,Date,JSON,encodeURIComponent});
 vm.runInContext(PAGE.match(/<script nonce="__NONCE__">([\s\S]+)<\/script>/)[1],context);
 return {elements,context,store,get:source=>vm.runInContext(source,context)};
}
function standardHandler(overrides={}){
 return async(path,options={})=>{
  if(overrides.request){const result=await overrides.request(path,options);if(result!==undefined)return result;}
  if(path==='/api/sessions')return response({sessions:overrides.empty?[]:[{session_id:'A',fixture_label:'Synthetic image',created_at:1780000000}]});
  const id=new URL(path,'https://test.invalid').searchParams.get('session');
  if(path.startsWith('/api/review?'))return response(technical(id));
  if(path.startsWith('/api/human-review?'))return response(overrides.view?.(id)||humanView(id));
  throw Error('Unexpected request '+path);
 };
}
async function start(overrides={},storage=[]){const h=humanDomHarness(standardHandler(overrides),storage);await tick();await tick();return h;}
function images(h){return {original:h.elements.originalImage.children[0],preview:h.elements.imagePreview.children[0]};}
function loadBoth(h){const current=images(h);assert.ok(current.original);assert.ok(current.preview);current.original.onload();current.preview.onload();reason(h,'Synthetic composition retained');return current;}
function checkDisabled(h){assert.equal(h.elements.retainHuman.disabled,true);assert.equal(h.elements.rejectHuman.disabled,true);}
function reason(h,value){h.elements.humanReason.value=value;h.elements.humanReason.oninput();}

test('both exact current images must load before human decisions; rejection also needs reason',async()=>{
 const h=await start();checkDisabled(h);const current=images(h);
 assert.equal(current.original.src,'/api/human-original?session=A&evidence='+hash('5'));assert.equal(current.preview.src,'/api/human-preview?session=A&evidence='+hash('f'));
 current.original.onload();checkDisabled(h);current.preview.onload();checkDisabled(h);
 reason(h,'Synthetic crop hides the corner');assert.equal(h.elements.rejectHuman.disabled,false);
 assert.match(h.elements.review.textContent,/Technical bytes:/);assert.match(h.elements.humanStatus.textContent,/Human review: AWAITING REVIEW/);
 assert.match(h.elements.reviewerIdentity.textContent,/Synthetic reviewer: synthetic.reviewer.demo/);assert.match(h.elements.reviewerIdentity.textContent,/not real Team membership/);
 for(const value of [hash('f'),hash('1'),hash('2'),hash('3'),hash('4'),hash('5')])assert.ok(h.elements.humanEvidence.textContent.includes(value));
 assert.match(PAGE,/Restaurant truth: NOT CONFIRMED/);assert.match(PAGE,/Ready: NOT CREATED · Publication approval: NOT GRANTED/);
});
test('preview-first load is insufficient until current original also loads',async()=>{const h=await start();const current=images(h);current.preview.onload();checkDisabled(h);current.original.onload();checkDisabled(h);reason(h,'Synthetic composition retained');assert.equal(h.elements.retainHuman.disabled,false)});
test('zero-width decode completion fails closed for both actions',async()=>{const h=await start();const current=images(h);current.original.naturalWidth=0;current.original.onload();current.preview.onload();checkDisabled(h);assert.equal(h.get('human'),null);assert.match(h.elements.humanStatus.textContent,/unavailable/)});
test('bounded rejection reason rejects blank, overlong, and control characters',async()=>{
 let posts=0;const h=await start({request:async path=>{if(path==='/api/human-decision'){posts++;return response({})}}});loadBoth(h);
 for(const bad of ['', 'a', 'ab', '!!!', '   ', 'x'.repeat(129),'line\nbreak','null\0byte','del\x7f']){reason(h,bad);assert.equal(h.elements.rejectHuman.disabled,true);await h.elements.rejectHuman.onclick();}
 assert.equal(posts,0);reason(h,'x'.repeat(128));assert.equal(h.elements.rejectHuman.disabled,false);
});
test('retain posts only exact allowed fields and never claims truth, Ready, or publishing',async()=>{
 let post,latest=null;const h=await start({view:id=>humanView(id,latest?{review_version:1,human_status:'RETAINED_FOR_PREPARATION',latest_decision:latest,history:[latest]}:{}),request:async(path,options)=>{if(path==='/api/human-decision'){post=options;latest=decision();return response({decision:latest,idempotent:false})}}});
 loadBoth(h);reason(h,'irrelevant for retention');await h.elements.retainHuman.onclick();
 const body=JSON.parse(post.body);assert.equal(post.method,'POST');assert.equal(post.headers['X-Demo-Intent'],'synthetic-demo');
 assert.deepEqual(Object.keys(body).sort(),['binding','decision','expected_review_version','operation_id','preview_id','reason']);
 assert.deepEqual(body.binding,binding('A'));assert.equal(body.preview_id,hash('f'));assert.equal(body.expected_review_version,0);assert.equal(body.decision,'RETAIN_FOR_PREPARATION');assert.equal(body.reason,'irrelevant for retention');
 assert.equal(h.get('pending'),null);checkDisabled(h);assert.match(h.elements.humanStatus.textContent,/RETAINED FOR PREPARATION/);assert.match(h.elements.status.textContent,/truth is not confirmed; Ready is not created; publication approval is not granted/);
});
test('rejection reason is literal text in append-only history, never HTML',async()=>{
 const malicious='<img src=x onerror=alert(1)>';let latest=null,posted;
 const h=await start({view:id=>humanView(id,latest?{human_status:'REJECTED_FOR_PREPARATION',review_version:1,latest_decision:latest,history:[latest]}:{}),request:async(path,options)=>{if(path==='/api/human-decision'){posted=JSON.parse(options.body);latest=decision(1,'REJECT_FOR_PREPARATION',posted.reason);return response({decision:latest,idempotent:false})}}});
 loadBoth(h);reason(h,malicious);await h.elements.rejectHuman.onclick();assert.equal(posted.reason,malicious);assert.equal(posted.decision,'REJECT_FOR_PREPARATION');assert.equal(h.elements.humanHistory.children.length,1);assert.equal(h.elements.humanHistory.children[0].children.length,0);assert.ok(h.elements.humanHistory.children[0].textContent.includes(malicious));
});
test('rapid repeated decision clicks issue one operation and preserve its ID',async()=>{
 let release,posts=0;const h=await start({request:async path=>{if(path==='/api/human-decision'){posts++;return new Promise(resolve=>release=()=>resolve(response({decision:decision(),idempotent:false})))}}});loadBoth(h);
 const first=h.elements.retainHuman.onclick();await tick();const op=h.get('pending.body.operation_id');h.elements.retainHuman.onclick();reason(h,'Reason');h.elements.rejectHuman.onclick();assert.equal(posts,1);assert.equal(h.get('pending.body.operation_id'),op);checkDisabled(h);release();await first;
});
test('lost acknowledgement invalidates acceptance and exact retry reconciles same operation',async()=>{
 const bodies=[];const h=await start({request:async(path,options)=>{if(path==='/api/human-decision'){bodies.push(options.body);if(bodies.length===1)throw Error('lost acknowledgement');return response({decision:decision(),idempotent:true})}}});loadBoth(h);await h.elements.retainHuman.onclick();
 assert.equal(h.get('human'),null);checkDisabled(h);assert.equal(h.elements.retry.hidden,false);assert.match(h.elements.status.textContent,/retry the same operation/);
 await h.elements.retry.onclick();assert.equal(bodies.length,2);assert.equal(bodies[0],bodies[1]);assert.equal(h.get('pending'),null);assert.match(h.elements.status.textContent,/Existing human decision reconciled/);checkDisabled(h);
});
test('persisted human retry reload keeps exact operation, preview, reason, and version',async()=>{
 const body={binding:binding('A'),preview_id:hash('f'),expected_review_version:4,operation_id:'persisted.human.0001',decision:'REJECT_FOR_PREPARATION',reason:'Synthetic sample rejection'};let posted;
 const h=await start({request:async(path,options)=>{if(path==='/api/human-decision'){posted=JSON.parse(options.body);return response({decision:decision(),idempotent:true})}}},[['veroxa.pending',JSON.stringify({kind:'human',body})]]);
 loadBoth(h);checkDisabled(h);await h.elements.retry.onclick();assert.deepEqual(posted,body);assert.equal(h.store.has('veroxa.pending'),false);
});
test('session switch removes old images and stale human response cannot restore them',async()=>{
 let release;const h=await start({empty:true,request:async path=>{if(path==='/api/human-review?session=A')return new Promise(resolve=>release=()=>resolve(response(humanView('A'))))}});
 h.elements.sessions.value='A';const oldRead=h.elements.sessions.onchange();await tick();h.elements.sessions.value='B';await h.elements.sessions.onchange();loadBoth(h);assert.equal(h.get('human.binding.session_id'),'B');const current=images(h);release();await oldRead;
 assert.equal(h.get('human.binding.session_id'),'B');assert.equal(images(h).original,current.original);assert.equal(images(h).preview,current.preview);assert.equal(h.elements.retainHuman.disabled,false);
});
test('clearing selection invalidates in-flight human response and all action state',async()=>{
 let release;const h=await start({empty:true,request:async path=>{if(path.startsWith('/api/human-review'))return new Promise(resolve=>release=()=>resolve(response(humanView('A'))))}});h.elements.sessions.value='A';const oldRead=h.elements.sessions.onchange();await tick();h.elements.sessions.value='';await h.elements.sessions.onchange();release();await oldRead;
 assert.equal(h.get('active'),null);assert.equal(h.get('human'),null);assert.equal(h.get('loadingReview'),false);assert.equal(h.elements.originalImage.children.length,0);assert.equal(h.elements.imagePreview.children.length,0);checkDisabled(h);
});
test('same-session refresh rejects both detached image load and error callbacks',async()=>{
 const h=await start();const old=images(h);await h.elements.refresh.onclick();const current=images(h);old.original.onload();old.preview.onload();old.original.onerror();old.preview.onerror();checkDisabled(h);assert.equal(images(h).original,current.original);assert.equal(images(h).preview,current.preview);loadBoth(h);assert.equal(h.elements.retainHuman.disabled,false);
});
test('detached images from prior session cannot disable or enable new session decisions',async()=>{
 const h=await start();const old=loadBoth(h);h.elements.sessions.value='B';await h.elements.sessions.onchange();const current=loadBoth(h);old.original.onerror();old.preview.onerror();old.original.onload();old.preview.onload();assert.equal(h.get('human.binding.session_id'),'B');assert.equal(images(h).original,current.original);assert.equal(h.elements.retainHuman.disabled,false);
});
test('current-element replacement invalidates callbacks even with same session and generation',async()=>{
 const h=await start();const old=images(h);h.elements.originalImage.replaceChildren();old.original.onload();old.preview.onload();checkDisabled(h);old.original.onerror();assert.equal(h.get('human.binding.session_id'),'A');
});
test('current image error after a retained view clears acceptance and refuses subsequent stale load',async()=>{
 const latest=decision();const h=await start({view:id=>humanView(id,{human_status:'RETAINED_FOR_PREPARATION',review_version:1,latest_decision:latest,history:[latest]})});const old=loadBoth(h);assert.equal(h.elements.retainHuman.disabled,false);old.original.onerror();old.original.onload();old.preview.onload();assert.equal(h.get('human'),null);checkDisabled(h);assert.doesNotMatch(h.elements.humanStatus.textContent,/RETAINED/);assert.equal(h.elements.originalImage.children.length,0);assert.equal(h.elements.imagePreview.children.length,0);
});
test('blocked rights preserve immutable history, show invalidation, and never fetch images',async()=>{
 const latest=decision();const h=await start({view:id=>humanView(id,{current_eligibility:{state:'BLOCKED',code:'human_review_rights_denied'},human_status:'REVIEW_INVALIDATED',preview:null,authority:null,review_version:1,latest_decision:latest,history:[latest]})});
 assert.match(h.elements.humanStatus.textContent,/REVIEW INVALIDATED/);assert.match(h.elements.humanStatus.textContent,/human_review_rights_denied/);assert.equal(h.elements.humanHistory.children.length,1);assert.match(h.elements.humanHistory.textContent,/RETAIN FOR PREPARATION/);checkDisabled(h);assert.equal(h.elements.originalImage.children.length,0);assert.equal(h.elements.imagePreview.children.length,0);
});
test('current human API error invalidates previously retained status and actions',async()=>{
 let fail=false;const h=await start({request:async path=>{if(fail&&path.startsWith('/api/human-review'))return response({error:'human_review_unavailable'},false)}});loadBoth(h);fail=true;await h.elements.refresh.onclick();assert.equal(h.get('human'),null);checkDisabled(h);assert.equal(h.elements.originalImage.children.length,0);assert.match(h.elements.status.textContent,/human_review_unavailable/);assert.doesNotMatch(h.elements.humanStatus.textContent,/RETAINED/);
});
test('technical read error clears prior human evidence and never loads another human review',async()=>{
 let fail=false;const h=await start({request:async path=>{if(fail&&path.startsWith('/api/review?'))return response({error:'review_unavailable'},false)}});loadBoth(h);fail=true;await h.elements.refresh.onclick();assert.equal(h.get('human'),null);assert.equal(h.get('active'),null);checkDisabled(h);assert.equal(h.elements.imagePreview.children.length,0);
});
test('human binding, source hash, authority kind, or truth boundary mismatch fails closed',async()=>{
 for(const change of [{binding:binding('B')},{preview:{...humanView('A').preview,source_sha256:hash('7')}},{authority:{actor_ref:'owner',revision:1,kind:'restaurant_owner'}},{restaurant_truth:'CONFIRMED'},{ready:'CREATED'},{publication_approval:'GRANTED'},{technical_verification:{state:'BLOCKED'}},{current_acceptance:true}]){
  const h=await start({view:id=>humanView(id,change)});assert.equal(h.get('human'),null);checkDisabled(h);assert.match(h.elements.status.textContent,/Human review evidence mismatch/);
 }
});
test('successful decision followed by failed refresh reports saved history without current acceptance',async()=>{
 let fail=false;const h=await start({request:async path=>{if(path==='/api/human-decision'){fail=true;return response({decision:decision(),idempotent:false})}if(fail&&path.startsWith('/api/human-review?'))return response({error:'human_review_unavailable'},false)}});loadBoth(h);await h.elements.retainHuman.onclick();assert.equal(h.get('pending'),null);assert.equal(h.get('human'),null);checkDisabled(h);assert.match(h.elements.status.textContent,/Human decision saved/);assert.match(h.elements.status.textContent,/could not be refreshed/);assert.doesNotMatch(h.elements.status.textContent,/Current review evidence loaded/);
});
test('same-session newer review response wins over older request sequence',async()=>{
 let readCount=0,release;const h=await start({empty:true,request:async path=>{if(path==='/api/human-review?session=A'&&++readCount===1)return new Promise(resolve=>release=()=>resolve(response(humanView('A',{review_version:1,human_status:'RETAINED_FOR_PREPARATION',latest_decision:decision(),history:[decision()]}))))}});
 h.elements.sessions.value='A';const oldRead=h.elements.sessions.onchange();await tick();await h.elements.refresh.onclick();loadBoth(h);const current=images(h);release();await oldRead;
 assert.equal(h.get('human.review_version'),0);assert.equal(images(h).original,current.original);assert.equal(images(h).preview,current.preview);assert.match(h.elements.humanStatus.textContent,/AWAITING REVIEW/);assert.equal(h.elements.retainHuman.disabled,false);
});
test('eligible revised authority allows fresh judgment without inheriting old retention',async()=>{
 const latest=decision();const h=await start({view:id=>humanView(id,{human_status:'REVIEW_INVALIDATED',review_version:1,latest_decision:latest,history:[latest],authority:{actor_ref:'synthetic.reviewer.demo',revision:2,kind:'synthetic_reviewer'},current_acceptance:false})});
 loadBoth(h);assert.equal(h.get('human.current_acceptance'),false);assert.match(h.elements.humanStatus.textContent,/REVIEW INVALIDATED/);assert.doesNotMatch(h.elements.humanStatus.textContent,/RETAINED/);assert.equal(h.elements.retainHuman.disabled,false);assert.match(h.elements.humanHistory.textContent,/RETAIN FOR PREPARATION/);
});
test('terminal rights denial clears pending decision and refreshes into blocked history',async()=>{
 let denied=false;const h=await start({view:id=>humanView(id,denied?{current_eligibility:{state:'BLOCKED',code:'human_review_rights_denied'},human_status:'REVIEW_BLOCKED',preview:null,authority:null}:{}),request:async path=>{if(path==='/api/human-decision'){denied=true;return response({error:'human_review_rights_denied'},false)}}});
 loadBoth(h);await h.elements.retainHuman.onclick();assert.equal(h.get('pending'),null);assert.equal(h.elements.retry.hidden,true);checkDisabled(h);assert.match(h.elements.humanStatus.textContent,/Blocked: human_review_rights_denied/);assert.match(h.elements.status.textContent,/current review has been refreshed/);
});
test('direct click invocation cannot send before both image loads',async()=>{
 let posts=0;const h=await start({request:async path=>{if(path==='/api/human-decision'){posts++;return response({})}}});reason(h,'Synthetic reason');await h.elements.retainHuman.onclick();await h.elements.rejectHuman.onclick();images(h).original.onload();await h.elements.retainHuman.onclick();await h.elements.rejectHuman.onclick();assert.equal(posts,0);assert.equal(h.get('pending'),null);
});

test('wrong image URL cannot enable an exact-evidence decision',async()=>{
 const h=await start();const current=images(h);reason(h,'Synthetic image reviewed');current.original.src='/api/human-original?session=A&evidence='+hash('9');current.original.onload();current.preview.onload();checkDisabled(h);await h.elements.retainHuman.onclick();assert.equal(h.get('pending'),null);
});
test('both preparation actions require a meaningful current reason after image load',async()=>{
 const h=await start();loadBoth(h);for(const bad of ['', 'ab', '!!!','   ','line\nbreak']){reason(h,bad);checkDisabled(h);await h.elements.retainHuman.onclick();await h.elements.rejectHuman.onclick();assert.equal(h.get('pending'),null);}reason(h,'保留此图');assert.equal(h.elements.retainHuman.disabled,false);assert.equal(h.elements.rejectHuman.disabled,false);
});

test('changing an already loaded image URL disables direct decision submission',async()=>{
 const h=await start();const current=loadBoth(h);current.preview.src='/api/human-preview?session=A&evidence='+hash('9');await h.elements.retainHuman.onclick();await h.elements.rejectHuman.onclick();assert.equal(h.get('pending'),null);reason(h,'Synthetic reason updated');checkDisabled(h);
});
