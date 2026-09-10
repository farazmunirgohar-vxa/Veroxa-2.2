import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validateSql,ReferenceAuthority,request,ACTIONS} from './ctrl004-source-contract.mjs';
import {runBoundaryTests} from './ctrl004-boundary-tests.mjs';
const sql=fs.readFileSync(new URL('../../db/migrations/004_build_control_action_authority.sql',import.meta.url),'utf8');
test('closed SQL structure and protected source predicates',()=>assert.deepEqual(validateSql(sql),{functions:16,syntheticActions:3,sqlExecuted:false}));
test('each security-relevant SQL counterexample is detected',()=>{
 const mutations=[['r.oid=p.role_oid AND r.rolname=p.role_name','r.oid=p.role_oid'],['r.rolname=session_user','r.rolname=current_user'],['NOT r.rolsuper','true'],['RETURN old.response','RETURN NULL'],['old.request IS DISTINCT FROM p','false'],['clock_timestamp()>=g.expires_at','clock_timestamp()>g.expires_at'],['p_from<=p_now AND p_now<p_expiry','p_from<=p_now AND p_now<=p_expiry'],['b.limit_units-b.reserved_units-b.consumed_units<r.units','false'],['g.coordinator IS DISTINCT FROM p->\'coordinator\'','false'],['c.gates<>','c.gates='],['old.receipt_sha256<>p_receipt','false'],['ENABLE ROW LEVEL SECURITY','DISABLE ROW LEVEL SECURITY']];
 for(const [from,to]of mutations){assert.ok(sql.includes(from));assert.throws(()=>validateSql(sql.replaceAll(from,to)),undefined,from);}
});
test('synthetic A-C controls reserve exact known cost',()=>{for(const[action,a]of Object.entries(ACTIONS)){const m=new ReferenceAuthority({budget:10});assert.equal(m.decide(request({action,class:a.actionClass,consent:a.consent?'C1':'NONE'})),'active');assert.equal(m.reserved,a.cost);}});
test('every adversarial input denial conserves synthetic state',()=>{
 const mutations=[{issuer:'forged'},{actor:'other'},{version:2},{scope:'fixture:wrong'},{class:'D'},{environment:'production'},{fixture:'bad'},{conditionVersion:2},{coordinator:'stale'},{action:'spend'},{action:'outreach'},{action:'momo-data'},{action:'restaurant-truth'},{action:'old-repository-import'},{action:'secret'},{action:'credentials'},{class:'E'}];
 for(const mutation of mutations){const m=new ReferenceAuthority(),before=m.snapshot();assert.notEqual(m.decide(request(mutation)),'active');assert.equal(m.snapshot(),before);}
});
test('revocation, database-time equality, condition and version invalidate read-only replay',()=>{
 for(const change of [m=>m.revoked=true,m=>m.version++,m=>m.gates=false,m=>m.conditionVersion++]){const m=new ReferenceAuthority();assert.equal(m.decide(request()),'active');change(m);const before=m.snapshot();assert.notEqual(m.decide(request()),'active');assert.equal(before,m.snapshot());}
 const m=new ReferenceAuthority();assert.equal(m.decide(request(),{now:20}),'expired');assert.equal(m.decide(request(),{now:9}),'condition_failed');assert.equal(m.snapshot(),new ReferenceAuthority().snapshot());
});
test('replay binds all request inputs and makes no duplicate reservation',()=>{const m=new ReferenceAuthority();assert.equal(m.decide(request()),'active');const before=m.snapshot();assert.equal(m.decide(request()),'active');assert.equal(before,m.snapshot());assert.equal(m.decide(request({fixture:'b'.repeat(64)})),'out_of_scope');assert.equal(before,m.snapshot());});
test('all two-caller arrival orders conserve budget and consent',()=>{for(const order of [[0,1],[1,0]]){const m=new ReferenceAuthority({budget:1});const outcomes=order.map(i=>m.decide(request({id:'R'+i})));assert.equal(outcomes.filter(x=>x==='active').length,1);assert.equal(m.reserved,1);const c=new ReferenceAuthority({budget:10});const cs=order.map(i=>c.decide(request({id:'R'+i,action:'synthetic.prepare',class:'B',consent:'C1'})));assert.equal(cs.filter(x=>x==='active').length,1);assert.equal(c.reserved,2);}});
test('cancellation releases budget without resurrecting consent; settlement replay is exact',()=>{const m=new ReferenceAuthority({budget:2}),p=request({action:'synthetic.prepare',class:'B',consent:'C1'});assert.equal(m.decide(p),'active');assert.equal(m.settle(p.id,'cancelled','receipt'),'settled');assert.equal(m.reserved,0);const before=m.snapshot();assert.equal(m.settle(p.id,'cancelled','receipt'),'settled');assert.equal(before,m.snapshot());assert.equal(m.settle(p.id,'consumed','receipt'),'out_of_scope');assert.equal(m.decide({...p,id:'R2'}),'condition_failed');assert.equal(before,m.snapshot());});
test('unknown and exhausted budgets fail closed',()=>{for(const budget of [0,undefined,NaN,Infinity]){const m=new ReferenceAuthority({budget:0});m.budget=budget;const before=m.snapshot();assert.equal(m.decide(request()),'budget_exceeded');assert.equal(m.snapshot(),before);}});
test('future runtime boundary adversarial suite is inert',()=>assert.ok(runBoundaryTests()>60));
test('a settled request cannot be presented as a currently active reservation',()=>{const m=new ReferenceAuthority(),p=request();assert.equal(m.decide(p),'active');assert.equal(m.settle(p.id,'cancelled','receipt'),'settled');const before=m.snapshot();assert.equal(m.decide(p),'condition_failed');assert.equal(m.snapshot(),before);});
