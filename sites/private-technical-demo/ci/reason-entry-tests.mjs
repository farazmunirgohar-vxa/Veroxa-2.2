import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {PAGE} from '../worker/index.js';

// Minimal DOM stub only exercises the unchanged embedded JavaScript state machine.
// This is not browser, layout, accessibility, mobile, or visual QA.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function domHarness(handler,initialStorage=[]){
 class Element {constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.disabled=false;this.hidden=false;this.textContent='';this.className='';}replaceChildren(...children){this.children=[...children];if(this.tag==='select')this.value='';}append(...children){this.children.push(...children);if(this.tag==='select'&&!this.value&&children.length)this.value=children[0].value;}}
 const ids=['sample','upload','refresh','sessions','approve','reject','retry','status','review','binding','history','preview','imagePreview','decisionForm','decisionHeading','decisionReason','submitDecision','cancelDecision'];
 const elements=Object.fromEntries(ids.map(id=>[id,new Element(['sample','sessions'].includes(id)?'select':'div')]));elements.sample.value='sample.one';
 const store=new Map(initialStorage);const context=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new Element(tag)},sessionStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},fetch:handler,crypto,console,Date,JSON,encodeURIComponent});
 vm.runInContext(PAGE.match(/<script nonce="__NONCE__">([\s\S]+)<\/script>/)[1],context);
 return {elements,context,store,get:value=>vm.runInContext(value,context)};
}
const response=data=>({ok:true,json:async()=>data,arrayBuffer:async()=>new ArrayBuffer(0)});
const view=id=>({binding:{session_id:id},current_eligibility:{state:'VERIFIED'},technical_status:'AWAITING_TECHNICAL_DECISION',decision_version:0,verification_attempt:1,history:[]});
const decision=reason=>({version:1,decision:'REJECT_TECHNICAL',decided_at:1700000000,reason});
const rejected=(id,reason)=>({...view(id),technical_status:'TECHNICALLY_REJECTED',decision_version:1,latest_decision:decision(reason),history:[decision(reason)]});
const text=element=>[element.textContent,...element.children.map(text)].join(' ');
async function display(v){const h=domHarness(async path=>response(path==='/api/sessions'?{sessions:[]}:v));await tick();h.elements.sessions.value=v.binding.session_id;await h.elements.sessions.onchange();return h;}
test('stored fixed rejection reason is visible in both current status and history',async()=>{
 const h=await display(rejected('A','Synthetic demo rejection'));
 for(const id of ['review','history'])assert.match(text(h.elements[id]),/Recorded technical reason: Synthetic demo rejection/);
 assert.match(text(h.elements.review),/not an AI or content assessment/);
 assert.match(text(h.elements.review),/stored bytes still match the bundled sample/);
 assert.match(text(h.elements.review),/byte check and your rejection choice can both be true/);
 assert.match(PAGE,/Both technical decisions require your reason/);assert.doesNotMatch(text(h.elements.review),/legacy synthetic demonstration reason/);
 assert.equal(h.elements.reject.disabled,false);assert.equal(h.elements.approve.disabled,false);
});
for(const [label,reason] of [['absent',undefined],['null',null],['empty',''],['whitespace','   '],['non-string',{}],['over-bound','x'.repeat(129)],['control-character','bad\nreason']])test(label+' reason uses an honest fallback without inventing an assessment',async()=>{
 const h=await display(rejected('A',reason));
 for(const id of ['review','history']){assert.match(text(h.elements[id]),/No reason is available in this record/);assert.match(text(h.elements[id]),/No image diagnosis can be inferred/);assert.doesNotMatch(text(h.elements[id]),/Recorded technical reason:/);}
});
test('bounded HTML-like reason is inserted only as inert text',async()=>{
 const reason='<img src=x onerror="globalThis.reasonExecuted=true">',h=await display(rejected('A',reason));
 for(const id of ['review','history'])assert.ok(text(h.elements[id]).includes(reason));
 assert.equal(h.elements.history.children[0].children.length,0);
 assert.equal(h.elements.review.children[2].children.length,0);
 assert.equal(h.get('globalThis.reasonExecuted'),undefined);
 assert.doesNotMatch(h.elements.review.children[2].innerHTML??'',/img/);
 const script=PAGE.match(/<script nonce="__NONCE__">([\s\S]+)<\/script>/)[1];assert.doesNotMatch(script,/innerHTML|insertAdjacentHTML|document\.write/);
});
test('latest reason cannot be confused with an older rejection history entry',async()=>{
 const v=rejected('A','Synthetic demo rejection');v.latest_decision={...decision(''),version:2,decision:'APPROVE_TECHNICAL'};v.history.push(v.latest_decision);v.technical_status='TECHNICALLY_APPROVED';v.decision_version=2;
 const h=await display(v);assert.doesNotMatch(text(h.elements.review),/Synthetic demo rejection|This technical rejection/);assert.match(text(h.elements.history),/Synthetic demo rejection/);assert.match(text(h.elements.review),/No reason is available/);
});
test('missing legacy latest-decision field does not borrow a historical reason',async()=>{
 const v=rejected('A','Synthetic demo rejection');delete v.latest_decision;const h=await display(v);
 assert.match(text(h.elements.review),/No reason is available/);assert.match(text(h.elements.history),/Recorded technical reason: Synthetic demo rejection/);
});
test('selection change clears old reasons and stale response cannot restore them',async()=>{
 let releaseA;const h=domHarness(async path=>{if(path==='/api/sessions')return response({sessions:[]});if(path.endsWith('session=A'))return new Promise(resolve=>releaseA=()=>resolve(response(rejected('A','Old reason'))));return response(rejected('B','Current reason'));});await tick();
 h.elements.sessions.value='A';const reading=h.elements.sessions.onchange();await tick();h.elements.sessions.value='B';await h.elements.sessions.onchange();releaseA();await reading;
 for(const id of ['review','history']){assert.match(text(h.elements[id]),/Current reason/);assert.doesNotMatch(text(h.elements[id]),/Old reason/);}
 h.elements.sessions.value='';await h.elements.sessions.onchange();assert.equal(h.elements.history.children.length,0);assert.equal(h.get('active'),null);assert.equal(h.elements.reject.disabled,true);
});
test('blocked byte check never claims bytes are currently verified',async()=>{
 const v=rejected('A','Synthetic demo rejection');v.current_eligibility.state='BLOCKED';const h=await display(v);
 assert.match(text(h.elements.review),/Fresh byte observation: BLOCKED/);assert.doesNotMatch(text(h.elements.review),/still match the bundled sample|can both be true/);assert.equal(h.elements.approve.disabled,true);
});

for(const action of ['approve','reject'])test(action+' opens a reason step; only explicit submit sends the exact reason',async()=>{
 let posts=0,body;const h=domHarness(async(path,options)=>{if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic',created_at:1700000000}]});if(path.startsWith('/api/review'))return response(view('A'));posts++;body=JSON.parse(options.body);const v=rejected('A',body.reason);v.technical_status=action==='approve'?'TECHNICALLY_APPROVED':'TECHNICALLY_REJECTED';return response(v);});await tick();await tick();
 await h.elements[action].onclick();assert.equal(posts,0);assert.equal(h.elements.decisionForm.hidden,false);assert.equal(h.elements.approve.disabled,true);assert.equal(h.elements.reject.disabled,true);
 await h.elements.submitDecision.onclick();assert.equal(posts,0);assert.match(h.elements.status.textContent,/Enter a technical reason/);
 h.elements.decisionReason.value='Synthetic fixture checks explained';await h.elements.submitDecision.onclick();assert.equal(posts,1);assert.equal(body.reason,'Synthetic fixture checks explained');assert.equal(body.decision,action==='approve'?'APPROVE_TECHNICAL':'REJECT_TECHNICAL');assert.equal(body.binding.session_id,'A');assert.equal(h.elements.decisionForm.hidden,true);assert.equal(h.get('pending'),null);
});
test('cancel discards the draft without a request, storage entry or decision',async()=>{
 const h=await display(view('A'));await h.elements.reject.onclick();h.elements.decisionReason.value='Unsubmitted explanation';await h.elements.cancelDecision.onclick();
 assert.equal(h.get('decisionDraft'),null);assert.equal(h.get('pending'),null);assert.equal(h.store.size,0);assert.equal(h.elements.decisionReason.value,'');assert.equal(h.elements.decisionForm.hidden,true);assert.match(h.elements.status.textContent,/No decision was submitted/);
 await h.elements.approve.onclick();assert.equal(h.elements.decisionReason.value,'');assert.equal(h.get('decisionDraft.decision'),'APPROVE_TECHNICAL');
});
test('repeated buttons and double submit produce one operation with the first entered reason',async()=>{
 let release,posts=0,body;const h=domHarness(async(path,options)=>{if(path==='/api/sessions')return response({sessions:[]});if(path.startsWith('/api/review'))return response(view('A'));posts++;body=JSON.parse(options.body);return new Promise(resolve=>release=()=>resolve(response(rejected('A',body.reason))));});await tick();h.elements.sessions.value='A';await h.elements.sessions.onchange();
 await h.elements.reject.onclick();await h.elements.approve.onclick();assert.equal(h.get('decisionDraft.decision'),'REJECT_TECHNICAL');h.elements.decisionReason.value='First synthetic explanation';const first=h.elements.submitDecision.onclick();await tick();const op=h.get('pending.body.operation_id');await h.elements.submitDecision.onclick();await h.elements.reject.onclick();assert.equal(posts,1);assert.equal(h.get('pending.body.operation_id'),op);assert.equal(body.reason,'First synthetic explanation');release();await first;assert.equal(h.get('pending'),null);
});
test('session change discards an unsubmitted reason and cannot submit the previous binding',async()=>{
 let posts=0;const h=domHarness(async(path)=>{if(path==='/api/sessions')return response({sessions:[]});if(path.startsWith('/api/review'))return response(view(path.endsWith('A')?'A':'B'));posts++;throw Error('unexpected post');});await tick();h.elements.sessions.value='A';await h.elements.sessions.onchange();await h.elements.reject.onclick();h.elements.decisionReason.value='Reason for A';h.elements.sessions.value='B';await h.elements.sessions.onchange();await h.elements.submitDecision.onclick();
 assert.equal(posts,0);assert.equal(h.get('decisionDraft'),null);assert.equal(h.elements.decisionReason.value,'');assert.equal(h.get('active.binding.session_id'),'B');
});
test('refresh cancels an unsubmitted reason instead of binding it to a newer version',async()=>{
 const h=await display(view('A'));await h.elements.approve.onclick();h.elements.decisionReason.value='Draft on old version';await h.elements.refresh.onclick();assert.equal(h.get('decisionDraft'),null);assert.equal(h.elements.decisionForm.hidden,true);assert.equal(h.elements.decisionReason.value,'');
});
test('stale version response clears pending submission and requires a fresh decision',async()=>{
 let reads=0,posts=0;const h=domHarness(async path=>{if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic',created_at:1700000000}]});if(path.startsWith('/api/review'))return response({...view('A'),decision_version:reads++});posts++;return {ok:false,json:async()=>({error:'stale_decision'})};});await tick();await tick();await h.elements.reject.onclick();h.elements.decisionReason.value='Synthetic observation';await h.elements.submitDecision.onclick();
 assert.equal(posts,1);assert.equal(h.get('pending'),null);assert.equal(h.get('decisionDraft'),null);assert.equal(h.get('active.decision_version'),1);assert.match(h.elements.status.textContent,/stale_decision/);await h.elements.submitDecision.onclick();assert.equal(posts,1);
});
test('uncertain result preserves exact reason and operation ID through retry',async()=>{
 const bodies=[];const h=domHarness(async(path,options)=>{if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic',created_at:1700000000}]});if(path.startsWith('/api/review'))return response(view('A'));bodies.push(options.body);if(bodies.length===1)throw Error('lost acknowledgement');return response({...rejected('A','Synthetic custom reason'),idempotent:true});});await tick();await tick();await h.elements.reject.onclick();h.elements.decisionReason.value='Synthetic custom reason';await h.elements.submitDecision.onclick();
 assert.equal(h.elements.retry.hidden,false);assert.equal(h.get('pending.body.reason'),'Synthetic custom reason');const stored=JSON.parse(h.store.get('veroxa.pending'));assert.equal(stored.body.reason,'Synthetic custom reason');await h.elements.retry.onclick();assert.equal(bodies.length,2);assert.equal(bodies[0],bodies[1]);assert.equal(h.get('pending'),null);
});
test('reload retries a saved custom reason without silently replacing it',async()=>{
 const pending={kind:'decision',body:{binding:{session_id:'A'},expected_verification_attempt:1,expected_decision_version:0,operation_id:'reload.reason.operation',decision:'REJECT_TECHNICAL',reason:'Synthetic reason saved before reload'}};let submitted;
 const h=domHarness(async(path,options)=>{if(path==='/api/sessions')return response({sessions:[{session_id:'A',fixture_label:'Synthetic',created_at:1700000000}]});if(path.startsWith('/api/review'))return response(view('A'));submitted=JSON.parse(options.body);return response({...rejected('A',pending.body.reason),idempotent:true});},[['veroxa.pending',JSON.stringify(pending)]]);await tick();await tick();assert.equal(h.elements.approve.disabled,true);await h.elements.retry.onclick();assert.deepEqual(submitted,pending.body);assert.equal(h.get('pending'),null);
});
test('client validator rejects punctuation-only and over-bound input without creating pending state',async()=>{
 const h=await display(view('A'));await h.elements.approve.onclick();for(const reason of ['ab','!!!','x'.repeat(129),'bad\nreason']){h.elements.decisionReason.value=reason;await h.elements.submitDecision.onclick();assert.equal(h.get('pending'),null);assert.ok(h.get('decisionDraft'));assert.match(h.elements.status.textContent,/Enter a technical reason/);}
});

test('reason equal to the former demo default is not assigned historical provenance',async()=>{
 const h=await display(rejected('A','Synthetic demo rejection'));
 for(const id of ['review','history']){assert.match(text(h.elements[id]),/Recorded technical reason: Synthetic demo rejection/);assert.doesNotMatch(text(h.elements[id]),/legacy|historical|default reason/);}
});
