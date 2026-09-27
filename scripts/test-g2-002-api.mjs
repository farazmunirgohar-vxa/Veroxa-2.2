import assert from 'node:assert/strict';
import {createTenantApiGuard} from '../product-os/tenant/api-guard.mjs';

const families = ['data','storage','prompts','reports','work'];
const human = new Set(['data:read','data:write','storage:read','storage:write','prompts:read','reports:read','work:read']);
const rows = new Map();
for (const tenant of ['tenant.alpha','tenant.beta']) for (const family of families) {
  rows.set(`${tenant}/${family}/object.main`, {tenant_id:tenant,family,object_id:'object.main',version:1,content:{label:`${tenant}/${family}`}});
}
let commits = 0;
const key = target => `${target.tenant_id}/${target.family}/${target.object_id}`;
const deriveScope = async ({identityEvidence,target}) => {
  const permissions = identityEvidence.kind === 'service' ? new Set(['data:read']) : human;
  if (identityEvidence.tenant_id !== target.tenant_id || !permissions.has(`${target.family}:${target.action}`)) throw Error('denied');
  return {decision:'allow',tenant_id:target.tenant_id,target:{tenant_id:target.tenant_id,family:target.family,action:target.action},
    allowed:[{tenant_id:target.tenant_id,family:target.family,action:target.action}]};
};
const guard = createTenantApiGuard({deriveScope,
  readObject:async ({target})=>rows.get(key(target)),
  commitCreate:async ({proposal})=>{ commits++; const row={tenant_id:proposal.tenant_id,family:proposal.family,object_id:proposal.object_id,version:1,content:proposal.content}; rows.set(key(proposal),row); return row; },
  commitUpdate:async ({proposal})=>{ commits++; const current=rows.get(key(proposal)); if(!current||current.version!==proposal.expected_version) throw Error('conflict'); const row={...current,version:current.version+1,content:proposal.content}; rows.set(key(proposal),row); return row; }
});
const evidence = tenant_id => ({kind:'human',tenant_id});
const service = tenant_id => ({kind:'service',tenant_id});
const target = (tenant_id,family,action,object_id='object.main') => ({tenant_id,family,action,object_id});
const denied = async action => { const before=JSON.stringify([...rows]); const count=commits; await assert.rejects(action); assert.equal(JSON.stringify([...rows]),before); assert.equal(commits,count); };

let negatives=0, positives=0;
for (const source of ['tenant.alpha','tenant.beta']) {
  const other=source==='tenant.alpha'?'tenant.beta':'tenant.alpha';
  for (const family of families) for (const action of ['read','write']) {
    const req={identityEvidence:evidence(source),target:target(other,family,action)};
    if(action==='read') await denied(()=>guard.read(req)); else await denied(()=>guard.update({...req,body:{ok:true},expected_version:1}));
    negatives++;
  }
}
for (const family of families) {
  const row=await guard.read({identityEvidence:evidence('tenant.alpha'),target:target('tenant.alpha',family,'read')});
  assert.equal(row.tenant_id,'tenant.alpha'); assert(Object.isFrozen(row)); positives++;
}
for (const family of ['data','storage']) {
  const old=rows.get(`tenant.alpha/${family}/object.main`);
  const row=await guard.update({identityEvidence:evidence('tenant.alpha'),target:target('tenant.alpha',family,'write'),body:{ok:true},expected_version:old.version});
  assert.equal(row.version,old.version+1); positives++;
}
for (const family of ['prompts','reports','work']) await denied(()=>guard.update({identityEvidence:evidence('tenant.alpha'),target:target('tenant.alpha',family,'write'),body:{ok:true},expected_version:1}));
await guard.read({identityEvidence:service('tenant.alpha'),target:target('tenant.alpha','data','read')}); positives++;
for (const spec of ['data:write','storage:read','storage:write','prompts:read','reports:read','work:read']) {
  const [family,action]=spec.split(':');
  const req={identityEvidence:service('tenant.alpha'),target:target('tenant.alpha',family,action)};
  await denied(()=>action==='read'?guard.read(req):guard.update({...req,body:{ok:true},expected_version:1}));
}

const accessor={identityEvidence:evidence('tenant.alpha'),target:target('tenant.alpha','data','read')};
Object.defineProperty(accessor,'extra',{enumerable:true,get(){throw Error('effect')}});
await denied(()=>guard.read(accessor));
const nested={identityEvidence:evidence('tenant.alpha'),target:target('tenant.alpha','data','write'),body:{child:{tenant_id:'tenant.beta'}},expected_version:rows.get('tenant.alpha/data/object.main').version};
await denied(()=>guard.update(nested));
await denied(()=>guard.update({identityEvidence:evidence('tenant.alpha'),target:target('tenant.alpha','data','write'),body:{api_token:'secret'},expected_version:rows.get('tenant.alpha/data/object.main').version}));

process.stdout.write(`g2-002-api-ok negatives=${negatives} positives=${positives} forbidden_same_tenant=3 service_denials=6 commits=${commits}\n`);
