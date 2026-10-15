import {isAttachmentService} from './owner-media-attachments.mjs';
import {createComparisonTools} from './media-comparison.mjs';
import {renderMediaComparisonPage} from './media-comparison-page.mjs';
const tools=createComparisonTools();
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
export function createMediaComparisonSurface(candidate,attachment) {
 let service=null;
 try{tools.exact(candidate,['read','readOriginal','readPreview']);if(Object.values(candidate).every(x=>typeof x==='function'))service=candidate;}catch{/* Missing or partial construction cannot grant read capability. */}
 return Object.freeze({async fetch(request,owner){
  const json=(data,status,extra={})=>Response.json(data,{status,headers:{...HEADERS,...extra}});
  const reject=(error,status,extra)=>json({error,synthetic:true},status,extra);
  const url=new URL(request.url),page=url.pathname==='/media/compare',original=url.pathname==='/api/media-original',preview=url.pathname==='/api/media-preview';
  if(!page&&!original&&!preview&&url.pathname!=='/api/media-comparison')return reject('not_found',404);
  if(request.method!=='GET')return reject('method_not_allowed',405,{'Allow':'GET'});
  const expected=original||preview?['session','evidence']:['session'],keys=[...url.searchParams.keys()];
  if(keys.length!==expected.length||new Set(keys).size!==keys.length||keys.some(k=>!expected.includes(k)))return reject('malformed_request',400);
  const id=url.searchParams.get('session'),pin=url.searchParams.get('evidence');
  try{tools.session(id);if(original||preview)tools.hash(pin);}catch{return reject('malformed_request',400);}
  let initial=null,unavailable='denied';
  try{
   if(!service){const e=Error('Disabled');e.code='comparison_denied';e.status=403;throw e;}
   if(original||preview){
    const image=await service[original?'readOriginal':'readPreview'](owner,id,pin);
    tools.exact(image,['bytes','media_type','evidence_id']);
    if(image.evidence_id!==pin||!(image.bytes instanceof Uint8Array)||image.bytes.length<1||image.bytes.length>200000
     ||!['image/png','image/jpeg'].includes(image.media_type)||(!original&&image.media_type!=='image/png'))throw Error('Invalid image');
    return new Response(image.bytes,{headers:{...HEADERS,'Content-Type':image.media_type,'X-Evidence-Id':pin,
     'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'}});
   }
   initial=tools.readerEnvelope(await service.read(owner,id),owner,id);
   if(!page)return json(initial,200);
  }catch(error){
   const status=[400,403,404,409].includes(error?.status)?error.status:503;
   const code=status===403?'comparison_denied':status===404?'comparison_not_found':status===400?'malformed_request':status===409?'comparison_changed':'comparison_unavailable';
   if(!page)return reject(code,status);
   unavailable=status===403?'denied':status===404?'empty':'unavailable';
  }
  let selection=null;
  if(initial?.schema_version==='veroxa.synthetic-media-comparison/v1'&&initial.status==='AVAILABLE'&&isAttachmentService(attachment)){
   try{selection=await attachment.select(owner,id);}catch{/* Saving is an independently admitted optional capability. */}
  }
  const nonce=crypto.randomUUID();
  return new Response(renderMediaComparisonPage(owner,id,nonce,initial,unavailable,selection),{headers:{...HEADERS,'Content-Type':'text/html; charset=utf-8',
   'Content-Security-Policy':`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src '${initial?'self':'none'}'; img-src '${initial?'self':'none'}'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://chatgpt.com`}});
 }});
}
