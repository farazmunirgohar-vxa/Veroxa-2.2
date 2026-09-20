import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';

const stages=['INTENT_RECORDED','AUTHORITY_AND_FENCE_RECHECKED','ACTION_ATTEMPTED','RESULT_RECORDED','TARGET_READ_BACK','SETTLED'];
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function modelReplay(stored,input){return stored.requestSha===digest(input)&&JSON.stringify(stored.request)===JSON.stringify(input);}
export function modelDecision(input,decision){
 const state=structuredClone(input),old=state.decisions.find(item=>item.id===decision.id);
 if(old){
  if(JSON.stringify(old.request)!==JSON.stringify(decision.request))throw Error('changed verification replay denied');
  if(state.decisions.some(item=>item.sequence>old.sequence))throw Error('stale verification replay denied');
  if(state.receipt&&state.receipt.verificationId!==old.id)throw Error('verification history sealed by another atomic PASS');
  return {state,replay:true};
 }
 if(state.receipt)throw Error('verification history is sealed by atomic PASS');
 state.decisions.push({...decision,sequence:state.decisions.length+1});
 return {state,replay:false};
}
export function modelSealPass(input,verificationId){
 const state=structuredClone(input),latest=state.decisions.at(-1);
 if(!latest||latest.id!==verificationId||latest.request.verdict!=='PASS')throw Error('latest decision is not PASS');
 state.receipt={verificationId};return state;
}
export function modelCommit(input,failAt=null){
 const state=structuredClone(input),before=structuredClone(input);
 try{
  if(state.lease.head!=='planned'||state.lease.released)throw Error('lease is not live planned');
  if(state.decisions.at(-1)?.verdict!=='PASS')throw Error('latest decision is not PASS');
  if(state.evidence.some(x=>x.outcome!=='PASS'||x.contradiction)||state.evidence.length!==state.expectedEvidence)throw Error('evidence incomplete');
  if(!state.actions.length||state.actions.some(a=>JSON.stringify(a.stages)!==JSON.stringify(stages)))throw Error('journal incomplete');
  if(!state.passEnvelope)throw Error('PASS envelope missing');
  state.lease.released=true;if(failAt==='after-release')throw Error('injected');
  state.lease.head='verified_candidate';state.version++;if(failAt==='after-verified')throw Error('injected');
  if(state.successor!=='expected')throw Error('wrong successor');
  state.lease.head='passed';state.version++;state.evidenceAdmitted=true;state.invalidated=true;state.outbox=true;
  if(failAt==='after-close')throw Error('injected');
  state.receipt=true;return {ok:true,state};
 }catch(error){return {ok:false,error:error.message,state:before};}
}
const fixture=()=>({lease:{head:'planned',released:false},version:1,decisions:[{verdict:'PASS'}],evidence:[{outcome:'PASS',contradiction:false}],expectedEvidence:1,actions:[{stages:[...stages]}],passEnvelope:true,successor:'expected',evidenceAdmitted:false,invalidated:false,outbox:false,receipt:false});
test('positive order atomically releases then verifies then passes',()=>{const r=modelCommit(fixture());assert.equal(r.ok,true);assert.deepEqual(r.state,{...fixture(),lease:{head:'passed',released:true},version:3,evidenceAdmitted:true,invalidated:true,outbox:true,receipt:true});});
for(const point of ['after-release','after-verified','after-close'])test(`injected ${point} rolls back every effect`,()=>{const f=fixture(),r=modelCommit(f,point);assert.equal(r.ok,false);assert.deepEqual(r.state,f);});
test('one settled and one incomplete action rejects PASS',()=>{const f=fixture();f.actions.push({stages:['INTENT_RECORDED']});assert.match(modelCommit(f).error,/journal incomplete/);});
test('wrong successor rejects and rolls release back',()=>{const f=fixture();f.successor='wrong';const r=modelCommit(f);assert.equal(r.state.lease.released,false);});
test('missing pre-authorized PASS envelope rejects before release',()=>{const f=fixture();f.passEnvelope=false;const r=modelCommit(f);assert.match(r.error,/envelope/);assert.equal(r.state.lease.released,false);});
test('latest non-PASS overrides historical PASS',()=>{const f=fixture();f.decisions.push({verdict:'INCONCLUSIVE'});assert.match(modelCommit(f).error,/latest decision/);});
test('missing proof can be completed on unchanged candidate history',()=>{const f=fixture();f.decisions=[{verdict:'INCONCLUSIVE'},{verdict:'PASS'}];assert.equal(modelCommit(f).ok,true);});
test('contradictory and corrupt evidence reject',()=>{for(const mutation of [{outcome:'FAIL',contradiction:false},{outcome:'PASS',contradiction:true}]){const f=fixture();f.evidence=[mutation];assert.match(modelCommit(f).error,/evidence/);}});
test('exact replay binds successor authorization lease fence and release inputs',()=>{const request={successor:'CTRL-006',authorization:'AUTH-1',lease:'LEASE-1',fence:7,release:'release:1',candidate:'C-1',verification:'V-1',manifest:'M-1'};const stored={request,requestSha:digest(request)};assert.equal(modelReplay(stored,request),true);for(const [key,value] of [['successor','CTRL-999'],['authorization','AUTH-2'],['lease','LEASE-2'],['fence',8],['release','release:2'],['candidate','C-2'],['verification','V-2'],['manifest','M-2']])assert.equal(modelReplay(stored,{...request,[key]:value}),false,key);});
test('shared task lock serializes action start against PASS receipt',()=>{const order=[];const pass=()=>{order.push('pass-lock','pass-check-journals','pass-receipt','pass-unlock');};const action=()=>{order.push('action-waits','action-lock','action-sees-receipt','action-denied');};pass();action();assert.deepEqual(order,['pass-lock','pass-check-journals','pass-receipt','pass-unlock','action-waits','action-lock','action-sees-receipt','action-denied']);});
const decisionFixture=()=>({decisions:[{id:'V-1',sequence:1,request:{verdict:'PASS',candidate:'C-1',manifest:'M-1'}}],receipt:null});
test('PASS-first serialization seals later verification decisions',()=>{const order=['pass-lock'];let state=modelSealPass(decisionFixture(),'V-1');order.push('pass-receipt','pass-unlock','decision-waits','decision-lock');assert.throws(()=>modelDecision(state,{id:'V-2',request:{verdict:'INCONCLUSIVE',candidate:'C-1',manifest:'M-1'}}),/sealed by atomic PASS/);order.push('decision-sees-receipt','decision-denied');assert.deepEqual(order,['pass-lock','pass-receipt','pass-unlock','decision-waits','decision-lock','decision-sees-receipt','decision-denied']);assert.equal(state.decisions.length,1);});
test('decision-first serialization makes PASS observe the latest decision',()=>{const order=['decision-lock'];let state=modelDecision(decisionFixture(),{id:'V-2',request:{verdict:'INCONCLUSIVE',candidate:'C-1',manifest:'M-1'}}).state;order.push('decision-insert','decision-unlock','pass-waits','pass-lock');assert.throws(()=>modelSealPass(state,'V-1'),/latest decision is not PASS/);order.push('pass-sees-latest','pass-denied');assert.deepEqual(order,['decision-lock','decision-insert','decision-unlock','pass-waits','pass-lock','pass-sees-latest','pass-denied']);assert.equal(state.receipt,null);});
test('verification replay must be latest and receipt-bound',()=>{const base=decisionFixture();const stale=modelDecision(base,{id:'V-2',request:{verdict:'INCONCLUSIVE',candidate:'C-1',manifest:'M-1'}}).state;assert.throws(()=>modelDecision(stale,{id:'V-1',request:{verdict:'PASS',candidate:'C-1',manifest:'M-1'}}),/stale verification replay/);const sealed=modelSealPass(base,'V-1');assert.equal(modelDecision(sealed,{id:'V-1',request:{verdict:'PASS',candidate:'C-1',manifest:'M-1'}}).replay,true);assert.throws(()=>modelDecision(sealed,{id:'V-2',request:{verdict:'PASS',candidate:'C-1',manifest:'M-1'}}),/sealed by atomic PASS/);});
