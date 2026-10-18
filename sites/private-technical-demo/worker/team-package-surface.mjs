import {isTeamPackageService} from './team-package.mjs';
import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {renderTeamPackagePage} from './team-package-page.mjs';
const t=createAttachmentTools();
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
export function createTeamPackageSurface(service){
 return Object.freeze({async fetch(request,team){
  const json=(error,status,extra={})=>Response.json({error,synthetic:true},{status,headers:{...HEADERS,...extra}});
  const url=new URL(request.url),page=url.pathname==='/team/package';
  if(!page&&url.pathname!=='/api/team-owner-package')return json('not_found',404);
  if(request.method!=='GET')return json('method_not_allowed',405,{'Allow':'GET'});
  const keys=[...url.searchParams.keys()],query=Object.fromEntries(url.searchParams);
  try{if(keys.length!==1||keys[0]!=='request_id')throw Error();t.uuid(query.request_id);}catch{return json('malformed_request',400);}
  let initial=null,unavailable='denied',status=403;
  try{
   if(!isTeamPackageService(service))throw Object.assign(Error(),{code:'team_package_denied',status:403});
   initial=await service.read(team,query);
   if(!page)return Response.json(initial,{headers:HEADERS});
  }catch(error){
   const known=/^team_package_(denied|not_found|changed|unavailable)$/.test(error?.code);
   status=known?error.status:503;unavailable=status===403?'denied':'unavailable';
   if(!page)return json(known?error.code:'team_package_unavailable',status);
  }
  const nonce=crypto.randomUUID();
  return new Response(renderTeamPackagePage(team,nonce,initial,unavailable),{status:initial?200:status,headers:{...HEADERS,
   'Content-Type':'text/html; charset=utf-8',
   'Content-Security-Policy':`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src '${initial?'self':'none'}'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://chatgpt.com`}});
 }});
}
