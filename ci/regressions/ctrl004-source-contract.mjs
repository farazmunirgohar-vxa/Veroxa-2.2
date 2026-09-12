import {readFileSync} from 'node:fs';
export const ACTIONS=Object.freeze({'synthetic.inspect':{actionClass:'A',cost:1,consent:false},'synthetic.prepare':{actionClass:'B',cost:2,consent:true},'synthetic.checkpoint':{actionClass:'C',cost:3,consent:true}});
export function validateSql(sql){
 const fail=m=>{throw Error('CTRL004 SQL contract: '+m);};
 const functions=[...sql.matchAll(/CREATE FUNCTION build_action\.(\w+)\([^]*?\nAS \$\$([^]*?)\$\$;/g)];
 const map=Object.fromEntries(functions.map(m=>[m[1],m[0]]));
 for(const n of ['exact_keys','valid_parameters','valid_coordinator','valid_at','principal','lock_grant','context_live','issue_grant','record_conditions','record_consent','revoke_grant','denied','check_request','decide','settle','reject_mutation']){
  if(!map[n])fail('missing function '+n);
  if(!map[n].includes('SECURITY DEFINER')||!map[n].includes('SET search_path=pg_catalog,build_action'))fail('function context '+n);
 }
 const required={
 principal:["r.oid=p.role_oid AND r.rolname=p.role_name","r.rolname=session_user","p.enabled","NOT r.rolsuper","NOT r.rolcreaterole","NOT r.rolbypassrls","pg_has_role(session_user","transaction_isolation","read committed"],
 lock_grant:["hashtextextended(g.program_id,0)","ORDER BY t.task_id","hashtextextended(task_lock,0)","g.program_id||':'||g.wave_id","'ctrl004:'||p_id","ORDER BY version DESC"],
 context_live:['build_control.coordinator_runtime_live(l.lease_id)','l.task_version=g.task_version','gi.program_id=g.program_id','l.leader_fence_token=','l.fence_token=','l.attempt_id=','a.source_commit=','a.source_tree='],
 decide:["who:=build_action.principal('actor')","g:=build_action.lock_grant","error:=build_action.check_request","old.request IS DISTINCT FROM p","RETURN old.response","EXISTS(SELECT FROM build_action.settlements WHERE request_id=old.request_id)","FOR UPDATE","b.limit_units-b.reserved_units-b.consumed_units<r.units","clock_timestamp()","c.parameters IS DISTINCT FROM p->'parameters'","EXISTS(SELECT FROM build_action.decisions WHERE consent_id=c.consent_id)","reserved_units=reserved_units+r.units"],
 check_request:["build_action.exact_keys","g.actor_id<>p_actor","g.issuer_id<>p->>'issuer_id'","clock_timestamp()>=g.expires_at","clock_timestamp()<g.valid_from","g.coordinator IS DISTINCT FROM p->'coordinator'","c.version<>(p->>'condition_version')::integer","c.gates<>","build_action.revocations"],
 settle:["who:=build_action.principal('actor')","d.actor_id<>who","g:=build_action.lock_grant","p_outcome='consumed'","build_action.check_request(d.request,who)","old.receipt_sha256<>p_receipt","reserved_units=reserved_units-d.cost_units"],
 record_conditions:["principal('attestor')","who=g.issuer_id OR who=g.actor_id","old.attestor_id<>who"],
 issue_grant:["who:=build_action.principal('issuer')","prior.actor_id<>","revoked authorization cannot resume","prior.version+1","ON CONFLICT(authorization_id) DO UPDATE SET limit_units=excluded.limit_units"],
 valid_at:['p_from<=p_now AND p_now<p_expiry'],
 };
 for(const[n,parts]of Object.entries(required))for(const part of parts)if(!map[n].includes(part))fail('safety predicate missing '+n+': '+part);
 if(map.decide.indexOf('RETURN old.response')>map.decide.indexOf('UPDATE build_action.budgets'))fail('replay after budget mutation');
 if(map.decide.indexOf('error:=build_action.check_request')>map.decide.indexOf('RETURN old.response'))fail('replay before authority revalidation');
 if(map.lock_grant.indexOf("g.program_id||':'||g.wave_id")>map.lock_grant.indexOf("'ctrl004:'||p_id"))fail('lock order');
 if(/CREATE OR REPLACE FUNCTION build_control\.|ALTER FUNCTION build_control\.|CREATE (?:OR REPLACE )?VIEW|COPY[^;]*PROGRAM|dblink|http_|plpython|EXECUTE p_|GRANT[^;]*coordinator_assert_mutation_context[^;]*TO veroxa_action/s.test(sql))fail('excluded predecessor mutation or capability');
 if(!sql.includes('ENABLE ROW LEVEL SECURITY')||!sql.includes('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_action FROM PUBLIC'))fail('role/RLS seal');
 for(const[n,a]of Object.entries(ACTIONS))if(!sql.includes(`('${n}','${a.actionClass}',${a.cost},${a.consent},`))fail('closed registry cost '+n);
 return {functions:Object.keys(map).length,syntheticActions:Object.keys(ACTIONS).length,sqlExecuted:false};
}
// Independent finite-state reference model. It models admission, reservation and
// settlement, not PostgreSQL execution or an external action. Adversarial tests
// assert state conservation and all permutations of concurrent arrival order.
export class ReferenceAuthority{
 constructor({budget=5,from=10,expiry=20}={}){this.budget=budget;this.reserved=0;this.consumed=0;this.from=from;this.expiry=expiry;this.revoked=false;this.version=1;this.conditionVersion=1;this.gates=true;this.decisions=new Map();this.consents=new Set(['C1','C2']);this.used=new Set();this.settlements=new Map();}
 snapshot(){return JSON.stringify({budget:this.budget,reserved:this.reserved,consumed:this.consumed,decisions:[...this.decisions],used:[...this.used],settlements:[...this.settlements]});}
 decide(p,{actor='actor',now=15}={}){
  const a=ACTIONS[p.action];if(!a||p.actor!==actor||p.issuer!=='issuer'||p.version!==this.version||p.scope!=='fixture:test'||p.class!==a.actionClass||p.fixture!=='a'.repeat(64))return 'out_of_scope';
  if(this.revoked)return 'revoked';if(now>=this.expiry)return 'expired';if(now<this.from||!this.gates||p.conditionVersion!==this.conditionVersion||p.coordinator!=='live')return 'condition_failed';if(p.environment!=='disposable')return 'environment_mismatch';
  const old=this.decisions.get(p.id);if(old&&this.settlements.has(p.id))return 'condition_failed';if(old)return JSON.stringify(p)===old?'active':'out_of_scope';
  if(a.consent&&(!this.consents.has(p.consent)||this.used.has(p.consent)))return 'condition_failed';if(!a.consent&&p.consent!=='NONE')return 'out_of_scope';
  if(!Number.isSafeInteger(this.budget)||this.budget-this.reserved-this.consumed<a.cost)return 'budget_exceeded';
  this.decisions.set(p.id,JSON.stringify(p));this.reserved+=a.cost;if(a.consent)this.used.add(p.consent);return 'active';
 }
 settle(id,outcome,receipt){const old=this.settlements.get(id),p=JSON.parse(this.decisions.get(id));if(old)return old.outcome===outcome&&old.receipt===receipt?'settled':'out_of_scope';if(!['consumed','cancelled'].includes(outcome))return 'out_of_scope';if(outcome==='consumed'&&(this.revoked||p.version!==this.version||!this.gates))return 'revoked';const a=ACTIONS[p.action];this.reserved-=a.cost;if(outcome==='consumed')this.consumed+=a.cost;this.settlements.set(id,{outcome,receipt});return 'settled';}
}
export const request=(overrides={})=>({id:'R1',actor:'actor',issuer:'issuer',version:1,scope:'fixture:test',class:'A',fixture:'a'.repeat(64),conditionVersion:1,coordinator:'live',environment:'disposable',action:'synthetic.inspect',consent:'NONE',...overrides});

// Closed bootstrap denial protocol. SQLSTATEs are deliberate PostgreSQL errors;
// psql ON_ERROR_STOP exits 3. This is not an authority or fingerprint parser.
export const BOOTSTRAP_DENIALS=Object.freeze([
 ...['001','002','003','004'].map((n,i)=>({id:'missing-checksum-'+n,sqlstate:'V4'+String(i+1).padStart(3,'0'),variable:'ctrl'+n+'_migration_sha256',kind:'missing-checksum',rollback:false})),
 ...[['001',5,6],['002',7,8],['003',9,10]].flatMap(([n,c,p])=>[
  {id:'wrong-checksum-'+n,sqlstate:'V4'+String(c).padStart(3,'0'),variable:'ctrl'+n+'_migration_sha256',kind:'wrong-checksum',rollback:true},
  {id:'missing-predecessor-'+n,sqlstate:'V4'+String(p).padStart(3,'0'),variable:'ctrl'+n+'_migration_sha256',kind:'missing-predecessor',rollback:true}]),
 {id:'wrong-checksum-004',sqlstate:'V4011',variable:'ctrl004_migration_sha256',kind:'wrong-checksum',rollback:true}
].map(x=>Object.freeze({...x,message:'CTRL004_DENIED '+x.id})));
export const DENIAL_CASES=Object.freeze([...BOOTSTRAP_DENIALS.map(x=>x.id),'positive-noop']);
export const DENIAL_DATABASE='ctrl004_ci_denials';
export const DENIAL_FIXTURE='ctrl004_bootstrap_denials.sql';
export function denialVariables(vars,id){
 const v={...vars},spec=BOOTSTRAP_DENIALS.find(x=>x.id===id);
 if(id!=='positive-noop'&&!spec)throw Error('unknown closed bootstrap case');
 if(spec?.kind==='missing-checksum')delete v[spec.variable];
 if(spec?.kind==='wrong-checksum')v[spec.variable]='0'.repeat(64);
 return v;
}
export function verifyBootstrapCapture(r,id){
 const spec=BOOTSTRAP_DENIALS.find(x=>x.id===id),positive=id==='install'||id==='noop'||id==='positive-noop';
 if(!spec&&!positive)throw Error('unknown bootstrap result identity');
 if(!r||r.captureComplete!==true||r.signal!=null||r.error!=null||typeof r.stdout!=='string'||typeof r.stderr!=='string'||/\0|\r(?!\n)/.test(r.stdout+r.stderr))throw Error('incomplete bootstrap process capture');
 const lines=r.stdout.split(/\r?\n/).map(x=>x.trim()),count=m=>lines.filter(x=>x===m).length;
 if(!r.stdout.endsWith('\n'))throw Error('empty or truncated bootstrap stdout');
 if(positive){
  const noop=id!=='install';
  if(r.status!==0||r.stderr!==''||count('COMMIT')!==1||count('ctrl004-catalog-readback-ok')!==1||count('ctrl004-bootstrap-ok')!==1||count('ctrl004-matching-checksum-noop')!==(noop?1:0)||count('ctrl004-install-applied')!==(noop?0:1)||count('ROLLBACK')||/CTRL004_DENIED/.test(r.stdout))throw Error('missing positive bootstrap evidence');
  return true;
 }
 const diagnostic=spec.kind==='missing-checksum'?'missing CTRL'+id.slice(-3)+' checksum':spec.kind==='wrong-checksum'?'checksum conflict':'missing exact predecessor';
 if(count(diagnostic)!==1||count('BEGIN')!==(spec.rollback?1:0))throw Error('missing exact denial stdout and transaction evidence');
 if(r.status!==3||count('ROLLBACK')!==(spec.rollback?1:0)||count('COMMIT')||/ctrl004-(?:bootstrap-ok|install-applied|matching-checksum-noop|catalog-readback-ok)/.test(r.stdout))throw Error('denial requires script-error exit and rollback without success');
 const err=r.stderr.replaceAll('\r\n','\n');
 const expected=new RegExp('^psql:[^\\n]+/bootstrap_ctrl004\\.psql:[1-9][0-9]*: ERROR:  '+spec.sqlstate+': '+spec.message+'\\nCONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE\\nLOCATION:  exec_stmt_raise, pl_exec\\.c:[1-9][0-9]*\\n$');
 if(!expected.test(err))throw Error('exact bootstrap SQLSTATE/message or complete verbose diagnostic missing');
 return true;
}
export function parseDenialState(stdout){
 if(typeof stdout!=='string'||/\r(?!\n)|\0/.test(stdout))throw Error('invalid denial state stream');
 const hits=stdout.split(/\r?\n/).filter(x=>x.includes('ctrl004-denial-state'));
 if(hits.length!==1||!/^[ \t]*ctrl004-denial-state:[a-f0-9]{64}[ \t]*$/.test(hits[0]))throw Error('one exact denial state required');
 return hits[0].trim();
}
