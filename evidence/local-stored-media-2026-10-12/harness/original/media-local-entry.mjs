// PROPOSAL ONLY. External test fixture, never a production/default entry.
import {createDemoWorker,createMediaReadAccess,createStoredMediaComparisonService,hashBytes} from '../stored-media-comparison-f1f2-20261011T2314Z/candidate/sites/private-technical-demo/worker/index.js';
import {LOCAL_IDENTITY,LOCAL_TENANT,LOCAL_ORIGIN,FIXTURE_ID} from './media-fixture-constants.mjs';
const owner=await hashBytes(LOCAL_IDENTITY);
const membership=Object.freeze({tenant_id:LOCAL_TENANT,principal_ref_sha256:owner,
 membership_id:'synthetic.comparison.local-proof-20261011',role:'synthetic_fixture_reviewer',
 actions:Object.freeze(['technical-review:read','preview:read']),status:'active',
 grant_revision:1,current_revision:1,expires_at:2147483647});
const access=createMediaReadAccess({
 resolvePrincipal:({owner:reader})=>reader===owner?{kind:'human',ref_sha256:owner}:null,
 resolveMembership:({context,principal,tenantId})=>context.owner===owner&&principal.ref_sha256===owner&&tenantId===LOCAL_TENANT?membership:null,
 async resolveObject({context,principal,binding}){
  if(context.owner!==owner||principal.ref_sha256!==owner||binding.tenant_id!==LOCAL_TENANT)return null;
  const row=await context.env.DB.prepare("SELECT binding FROM demo_sessions WHERE session_id=? AND owner_ref=? AND state='ACCEPTED' AND fixture_id=?").bind(binding.session_id,owner,FIXTURE_ID).first();
  return row?.binding?{tenant_id:LOCAL_TENANT,owner_ref_sha256:owner,binding:JSON.parse(row.binding)}:null;
 }
});
const demo=createDemoWorker({mediaComparisonServiceFactory:environment=>createStoredMediaComparisonService({mediaReadAccess:access,environment})});
export default {
 async fetch(request,env){
  const url=new URL(request.url),headers={'Cache-Control':'private, no-store'};
  if(url.origin!==LOCAL_ORIGIN)return new Response('Local fixture only.',{status:403,headers});
  const allowed={
   '/api/sample':'GET','/api/upload':'POST','/api/preview':'POST',
   '/api/media-comparison':'GET','/media/compare':'GET','/api/media-original':'GET','/api/media-preview':'GET'
  };
  if(allowed[url.pathname]!==request.method)return new Response('Outside local fixture.',{status:404,headers});
  if(['/api/sample','/api/upload'].includes(url.pathname)&&url.searchParams.get('sample')!==FIXTURE_ID)
   return new Response('Outside local fixture.',{status:404,headers});
  const fixed=new Headers(request.headers);
  for(const name of [...fixed.keys()])if(name.startsWith('oai-authenticated-user-'))fixed.delete(name);
  fixed.set('oai-authenticated-user-id',LOCAL_IDENTITY);
  return demo.fetch(new Request(request,{headers:fixed}),env);
 }
};
