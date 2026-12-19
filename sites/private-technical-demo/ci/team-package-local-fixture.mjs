// TEST ONLY. Independent policy names one Owner, one Team, one upload and one bundled image.
// Request/receipt existence does not issue assignment authority. No grant endpoint exists.
import {createDemoWorker,createOwnerMediaAttachmentService,createStoredMediaComparisonService,createTeamOwnerPackageService,
 createTeamMediaReadAccess,createMediaReadAccess,hashBytes,FIXTURES,bytesOf} from '../worker/index.js';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {LOCAL_ORIGIN,LOCAL_OWNER,LOCAL_TEAM,LOCAL_TENANT,LOCAL_IMAGE,UPLOAD_OPERATION,ROUTES} from './team-package-local-constants.mjs';
const t=createAttachmentTools();
export function createLocalPackageFixture({observe=value=>console.log('VXA_LOCAL_PROOF '+JSON.stringify(value))}={}){
 return {async fetch(request,bindings){
  const url=new URL(request.url),route=ROUTES[url.pathname],headers={'Cache-Control':'private, no-store'};
  if(url.origin!==LOCAL_ORIGIN||(request.headers.has('host')&&request.headers.get('host')!==new URL(LOCAL_ORIGIN).host)
   ||(request.headers.has('origin')&&request.headers.get('origin')!==LOCAL_ORIGIN))return new Response('Loopback fixture only.',{status:403,headers});
  if(!route)return new Response('Not found.',{status:404,headers});
  if(!route.methods.includes(request.method))return new Response('Method not allowed.',{status:405,headers});
  if(url.pathname==='/owner/upload'&&([...url.searchParams.keys()].join(',')!=='sample'||url.searchParams.get('sample')!==LOCAL_IMAGE
   ||request.headers.get('X-Demo-Operation')!==UPLOAD_OPERATION))return new Response('Outside named upload policy.',{status:403,headers});
  const expires=Number(bindings.FIXTURE_EXPIRES_AT),at=()=>Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(expires)||expires<=at())return new Response('Fixture expired.',{status:403,headers});
  const owner=await hashBytes(LOCAL_OWNER),team=await hashBytes(LOCAL_TEAM),fixed=FIXTURES.find(f=>f.id===LOCAL_IMAGE);
  const counts={d1_prepares:0,d1_mutation_queries:0,d1_batches:0,r2_get:0,r2_put:0,r2_delete:0};
  const wrap=db=>({prepare(sql){counts.d1_prepares++;if(!/^\s*SELECT\b/i.test(sql))counts.d1_mutation_queries++;return db.prepare(sql);},
   batch(statements){counts.d1_batches++;return db.batch(statements);},withSession(mode){return wrap(db.withSession?db.withSession(mode):db);}});
  const bucket={get(...args){counts.r2_get++;return bindings.PACKAGE_TEST_BUCKET.get(...args);},put(...args){counts.r2_put++;return bindings.PACKAGE_TEST_BUCKET.put(...args);},delete(...args){counts.r2_delete++;return bindings.PACKAGE_TEST_BUCKET.delete(...args);}};
  const env={DB:wrap(bindings.PACKAGE_TEST_DB),BUCKET:bucket};
  async function source(id){
   const expected='session.'+(await hashBytes(t.canonical({owner,operation:UPLOAD_OPERATION}))).slice(0,48);
   if(id!==expected)throw Error('Outside independently named fixture policy.');
   const row=await env.DB.prepare("SELECT * FROM demo_sessions WHERE session_id=? AND owner_ref=? AND operation_id=? AND fixture_id=? AND state='ACCEPTED'").bind(id,owner,UPLOAD_OPERATION,LOCAL_IMAGE).first();
   if(!row)throw Error('Missing named fixture source.');const binding=t.binding(JSON.parse(row.binding));
   if(binding.tenant_id!==LOCAL_TENANT||binding.session_id!==expected)throw Error('Foreign fixture binding.');
   const originalRow=await env.DB.prepare("SELECT record FROM demo_records WHERE session_id=? AND kind='original'").bind(id).first();
   const previewRow=await env.DB.prepare('SELECT preview_id,record FROM demo_image_previews WHERE session_id=? AND owner_ref=?').bind(id,owner).first();
   const original=JSON.parse(originalRow?.record??'null'),preview=JSON.parse(previewRow?.record??'null');
   if(!original||!preview||original.content_sha256!==await hashBytes(bytesOf(fixed))||original.byte_length!==bytesOf(fixed).length
    ||preview.source_sha256!==original.content_sha256||previewRow.preview_id!==preview.preview_id)throw Error('Fixture pins disagree.');
   return {binding,original_ref_sha256:t.hash(original.original_ref_sha256),preview_id:t.hash(preview.preview_id)};
  }
  const ownerAccess=createMediaReadAccess({resolvePrincipal:()=>({kind:'human',ref_sha256:owner}),resolveMembership:()=>({tenant_id:LOCAL_TENANT,principal_ref_sha256:owner,membership_id:'synthetic.package.local.owner',role:'restaurant_owner',actions:['technical-review:read','preview:read'],status:'active',grant_revision:1,current_revision:1,expires_at:expires}),
   resolveObject:async target=>{const value=await source(target.binding.session_id);return {tenant_id:LOCAL_TENANT,owner_ref_sha256:owner,binding:value.binding};}});
  // Owner comparison precedes attachment; source() expects the already-created preview.
  const teamAccess=createTeamMediaReadAccess({resolvePrincipal:()=>({kind:'human',ref_sha256:team}),resolveAssignment:async target=>{
   if(target.reader_ref_sha256!==team)throw Error('Wrong fixture Team.');const pins=await source(target.session_id);
   const payload={schema_version:'veroxa.synthetic-team-media-assignment/v1',kind:'synthetic_team_media_reader',tenant_id:LOCAL_TENANT,reader_ref_sha256:team,source_owner_ref_sha256:owner,...pins,assignment_version:1,action:'media-comparison:read'};
   return {record:{...payload,assignment_ref_sha256:await hashBytes(t.canonical(payload))},status:'active',current_version:1,expires_at:expires};},
   resolveObject:async target=>{const pins=await source(target.session_id);return {tenant_id:LOCAL_TENANT,owner_ref_sha256:owner,...pins};},now:at});
  const worker=createDemoWorker({ownerRequestServiceFactory:()=>createOwnerRequestService({database:()=>env.DB,resolveOwnerScope:({owner_ref})=>{if(owner_ref!==owner)throw Error('Wrong Owner.');return {kind:'synthetic_owner',owner_ref:owner,tenant_id:LOCAL_TENANT};}}),
   mediaComparisonServiceFactory:()=>createStoredMediaComparisonService({environment:env,mediaReadAccess:ownerAccess}),
   ownerMediaAttachmentServiceFactory:()=>createOwnerMediaAttachmentService({environment:env,mediaReadAccess:ownerAccess,resolveAttachmentScope:({owner_ref})=>{if(owner_ref!==owner)throw Error('Wrong Owner.');return {kind:'synthetic_owner_attachment',owner_ref:owner,tenant_id:LOCAL_TENANT,actions:['owner-media:read','owner-media:attach'],expires_at:expires};}}),
   teamOwnerPackageServiceFactory:()=>createTeamOwnerPackageService({environment:env,mediaReadAccess:teamAccess,resolveTeamScope:({team_ref})=>{if(team_ref!==team)throw Error('Wrong Team.');return {kind:'synthetic_team_reader',team_ref:team,tenant_id:LOCAL_TENANT,owner_ref:owner};}})});
  // Copy only this narrow non-auth header allowlist; every caller auth header is discarded.
  const fixedHeaders=new Headers();for(const name of ['content-type','origin','x-demo-intent','sec-fetch-site','x-demo-operation'])if(request.headers.has(name))fixedHeaders.set(name,request.headers.get(name));
  fixedHeaders.set('oai-authenticated-user-id',route.actor);
  const forwarded=new URL(route.path+url.search,LOCAL_ORIGIN);let response;
  try{response=await worker.fetch(new Request(forwarded,{method:request.method,headers:fixedHeaders,body:request.body,duplex:request.body?'half':undefined}),env);return response;}
  finally{observe({route:url.pathname,method:request.method,actor:route.actor,status:response?.status??null,counts});}
 }};
}
