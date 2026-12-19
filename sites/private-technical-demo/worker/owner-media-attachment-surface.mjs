import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {isAttachmentService} from './owner-media-attachments.mjs';
import {IncomingBodyError,readIncomingBytes} from './incoming-body.mjs';
const t=createAttachmentTools();
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export function createOwnerMediaAttachmentSurface(candidate){
 const service=isAttachmentService(candidate)?candidate:null;
 return Object.freeze({async fetch(request,owner){
  const json=(v,status=200)=>Response.json(v,{status,headers:HEADERS});
  const deny=(error,status)=>json({error,synthetic:true},status);
  try{
   const url=new URL(request.url);t.hash(owner);
   if(url.pathname!=='/api/owner-media-attachment')return deny('not_found',404);
   if(!['GET','POST'].includes(request.method))return deny('method_not_allowed',405);
   if(request.method==='GET'){
    const keys=[...url.searchParams.keys()];
    if(keys.length!==1||keys[0]!=='operation_id')return deny('malformed_request',400);
    try{t.uuid(url.searchParams.get('operation_id'));}catch{return deny('malformed_request',400);}
    if(!service)return deny('attachment_denied',403);
    return json(t.envelope(await service.read(owner,Object.fromEntries(url.searchParams)),owner));
   }
   if(request.headers.get('Origin')!==url.origin||request.headers.get('X-Demo-Intent')!=='synthetic-demo'
    ||(request.headers.get('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin'))return deny('same_origin_required',403);
   if(url.search||request.headers.get('Content-Type')!=='application/json')return deny('malformed_request',400);
   if(!service)return deny('attachment_denied',403);
   await service.admit(owner); // Explicit action admission precedes even accessing request.body.
   if(!request.body)return deny('malformed_request',400);
   let input;
   try{const bytes=await readIncomingBytes(request.body,20000);input=t.command(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));}
   catch(error){if(error instanceof IncomingBodyError&&error.reason!=='max_bytes')throw error;return deny('malformed_request',400);}
   return json(t.envelope(await service.attach(owner,input),owner));
  }catch(error){return deny(/^attachment_[a-z_]+$/.test(error?.code)?error.code:'attachment_unavailable',[400,403,404,409].includes(error?.status)?error.status:503);}
 }});
}
