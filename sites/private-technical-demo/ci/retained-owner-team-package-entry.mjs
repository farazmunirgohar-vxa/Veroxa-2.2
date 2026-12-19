// TEST ONLY: inert, explicitly trusted-host wiring; this is not HTTP authentication.
import {createDemoWorker,createMediaReadAccess,createTeamMediaReadAccess,createStoredMediaComparisonService,
 createOwnerMediaAttachmentService,createTeamOwnerPackageService,hashBytes,FIXTURES,bytesOf} from '../worker/index.js';
import {createOwnerRequestService} from '../worker/owner-requests.mjs';
import {createAttachmentTools} from '../worker/owner-media-attachment-contract.mjs';
import {readIncomingBytes} from '../worker/incoming-body.mjs';
export const PACKAGE_PROFILE=Object.freeze({origin:'http://127.0.0.1:8794',tenant:'synthetic.restaurant',
 owner:'synthetic.retained-package.owner',team:'synthetic.retained-package.team',image:'png8-alpha',
 upload:'retained.package.upload.0001',preview:'retained.package.preview.0001'});
const a=createAttachmentTools(),deny=()=>Response.json({error:'package_entry_denied',synthetic:true},
 {status:403,headers:{'Cache-Control':'private, no-store'}});
export function createRetainedOwnerTeamPackageEntry(options){
 if(!options||Object.getPrototypeOf(options)!==Object.prototype||Object.keys(options).sort().join(',')!==
 'bucket,database,expiresAt,now,resolvePrincipal,resolveTeamAssignment,resolveTeamObject')throw Error('closed_configuration');
 const {database,bucket,expiresAt,now,resolvePrincipal,resolveTeamAssignment,resolveTeamObject}=options;
 if(!database||typeof database.withSession!=='function'||!bucket||![now,resolvePrincipal,resolveTeamAssignment,resolveTeamObject].every(f=>typeof f==='function')
 ||!Number.isSafeInteger(expiresAt)||expiresAt<1)throw Error('invalid_configuration');
 let last=0;const started=performance.now();
 function check(){const at=now();if(!Number.isSafeInteger(at)||at<1||at<last||at>=expiresAt||performance.now()-started>=60000)throw Error('expired_or_invalid_clock');last=at;return at;}
 check();async function checked(fn){check();const value=await fn();check();return value;}
 function binding(role){const statements=new WeakMap();
  function project(db){function wrap(s){const out=Object.freeze({bind(...args){check();return wrap(s.bind(...args));},
   first:(...args)=>checked(()=>s.first(...args)),all:(...args)=>checked(()=>s.all(...args))});statements.set(out,s);return out;}
   return Object.freeze({withSession(mode){check();if(mode!=='first-primary')throw Error('session_denied');return project(db.withSession(mode));},
    prepare(sql){check();if(typeof sql!=='string'||!(role==='team'?/^\s*SELECT\b/i:/^\s*(SELECT|INSERT|UPDATE|DELETE)\b/i).test(sql))throw Error('statement_denied');return wrap(db.prepare(sql));},
    batch(items){check();if(role!=='owner'||!Array.isArray(items)||!items.length||items.length>32||items.some(s=>!statements.has(s)))throw Error('batch_denied');
     return checked(()=>db.batch(items.map(s=>statements.get(s))));}});}
  return project(database);
 }
 return Object.freeze({async fetch(request,trustedContext){try{
  check();const p=PACKAGE_PROFILE,url=new URL(request.url),teamRoute=url.pathname==='/api/team-owner-package';
  if(url.origin!==p.origin||(request.headers.has('Origin')&&request.headers.get('Origin')!==p.origin))return deny();
  const methods={'/api/owner-setup':['GET','POST'],'/api/upload':['POST'],'/api/preview':['POST'],
   '/api/media-comparison':['GET'],'/api/owner-media-attachment':['GET','POST']};
  if(!(teamRoute?request.method==='GET':methods[url.pathname]?.includes(request.method)))return deny();
  const role=await checked(()=>resolvePrincipal(trustedContext));if(role!==(teamRoute?'team':'owner'))return deny();
  if(url.pathname==='/api/upload'&&(url.search!=='?sample='+p.image||request.headers.get('X-Demo-Operation')!==p.upload))return deny();
  const owner=await checked(()=>hashBytes(p.owner)),team=await checked(()=>hashBytes(p.team)),db=binding(role);
  const guardedBucket=Object.freeze(Object.fromEntries(['get','put','delete'].map(method=>[method,(...args)=>{
   check();if(role!=='owner'||method==='delete')throw Error('bucket_denied');return checked(()=>bucket[method](...args));}])));
  const env=Object.freeze({DB:db,BUCKET:guardedBucket});
  async function source(id){check();const expected='session.'+(await checked(()=>hashBytes(a.canonical({owner,operation:p.upload})))).slice(0,48);
   if(id!==expected)throw Error('source_denied');
   const row=await db.prepare("SELECT * FROM demo_sessions WHERE session_id=? AND owner_ref=? AND operation_id=? AND fixture_id=? AND state='ACCEPTED'").bind(id,owner,p.upload,p.image).first();
   if(!row)throw Error('source_missing');const bound=a.binding(JSON.parse(row.binding));
   if(bound.tenant_id!==p.tenant||bound.session_id!==expected)throw Error('source_denied');
   const originalRow=await db.prepare("SELECT record FROM demo_records WHERE session_id=? AND kind='original'").bind(id).first();
   const previewRow=await db.prepare('SELECT preview_id,record FROM demo_image_previews WHERE session_id=? AND owner_ref=?').bind(id,owner).first();
   const original=JSON.parse(originalRow?.record??'null'),preview=JSON.parse(previewRow?.record??'null'),bytes=bytesOf(FIXTURES.find(f=>f.id===p.image));
   if(!original||!preview||original.content_sha256!==await checked(()=>hashBytes(bytes))||original.byte_length!==bytes.length
    ||preview.source_sha256!==original.content_sha256||preview.preview_id!==previewRow.preview_id)throw Error('source_pins');
   return {binding:bound,original_ref_sha256:a.hash(original.original_ref_sha256),preview_id:a.hash(preview.preview_id)};
  }
  const ownerAccess=createMediaReadAccess({now:check,resolvePrincipal:()=>{check();return {kind:'human',ref_sha256:owner};},
   resolveMembership:()=>{check();return {tenant_id:p.tenant,principal_ref_sha256:owner,membership_id:'synthetic.retained-package.owner',role:'restaurant_owner',
    actions:['technical-review:read','preview:read'],status:'active',grant_revision:1,current_revision:1,expires_at:expiresAt};},
   resolveObject:async target=>{const pins=await source(target.binding.session_id);check();return {tenant_id:p.tenant,owner_ref_sha256:owner,binding:pins.binding};}});
  const teamAccess=createTeamMediaReadAccess({now:check,resolvePrincipal:()=>{check();return {kind:'human',ref_sha256:team};},
   resolveAssignment:target=>checked(()=>resolveTeamAssignment(target)),resolveObject:target=>checked(()=>resolveTeamObject(target))});
  const worker=createDemoWorker({ownerRequestServiceFactory:()=>createOwnerRequestService({database:()=>{check();return db;},now:check,
   resolveOwnerScope:({owner_ref})=>{check();if(role!=='owner'||owner_ref!==owner)throw Error('owner_denied');return {kind:'synthetic_owner',owner_ref:owner,tenant_id:p.tenant};}}),
   mediaComparisonServiceFactory:()=>{check();if(role!=='owner')throw Error('owner_denied');return createStoredMediaComparisonService({environment:env,mediaReadAccess:ownerAccess});},
   ownerMediaAttachmentServiceFactory:()=>createOwnerMediaAttachmentService({environment:env,mediaReadAccess:ownerAccess,now:check,
    resolveAttachmentScope:({owner_ref})=>{check();if(role!=='owner'||owner_ref!==owner)throw Error('owner_denied');return {kind:'synthetic_owner_attachment',owner_ref:owner,tenant_id:p.tenant,actions:['owner-media:read','owner-media:attach'],expires_at:expiresAt};}}),
   teamOwnerPackageServiceFactory:()=>createTeamOwnerPackageService({environment:env,mediaReadAccess:teamAccess,now:check,
    resolveTeamScope:({team_ref})=>{check();if(role!=='team'||team_ref!==team)throw Error('team_denied');return {kind:'synthetic_team_reader',team_ref:team,tenant_id:p.tenant,owner_ref:owner};}})});
  const headers=new Headers();for(const name of ['content-type','origin','x-demo-intent','sec-fetch-site','x-demo-operation'])if(request.headers.has(name))headers.set(name,request.headers.get(name));
  headers.set('oai-authenticated-user-id',role==='owner'?p.owner:p.team);
  const body=request.body?await checked(()=>readIncomingBytes(request.body,65536)):undefined;
  return await checked(()=>worker.fetch(new Request(request.url,{method:request.method,headers,body}),env));
 }catch{return deny();}}});
}
