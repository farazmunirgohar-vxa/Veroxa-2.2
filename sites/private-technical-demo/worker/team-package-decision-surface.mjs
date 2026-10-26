import {isTeamPackageDecisionService} from './team-package-decisions.mjs';
import {IncomingBodyError,readIncomingBytes} from './incoming-body.mjs';
import {DECISION_LIMITS} from './team-package-decision-contract.mjs';
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
// Identity is supplied outside Request by a future trusted host. This is unregistered.
export function createTeamPackageDecisionSurface(service){return Object.freeze({async fetch(request,team){
 const response=(value,status=200,extra={})=>Response.json(value,{status,headers:{...HEADERS,...extra}});
 const error=(code,status)=>response({error:code,synthetic:true},status);
 const url=new URL(request.url);if(url.pathname!=='/api/team-package-decision')return error('not_found',404);
 if(!['GET','POST'].includes(request.method))return response({error:'method_not_allowed',synthetic:true},405,{Allow:'GET, POST'});
 if(!isTeamPackageDecisionService(service))return error('team_decision_denied',403);
 try{
  let result;
  if(request.method==='GET'){
   const keys=[...url.searchParams.keys()];if(keys.some(k=>!['request_id','receipt_id','operation_id'].includes(k))||new Set(keys).size!==keys.length)throw Object.assign(Error(),{status:400});
   result=await service.read(team,{request_id:url.searchParams.get('request_id'),receipt_id:url.searchParams.get('receipt_id'),operation_id:url.searchParams.get('operation_id')});
  }else{
   if(url.search||request.headers.get('Origin')!==url.origin||request.headers.get('X-Demo-Intent')!=='synthetic-demo'
    ||(request.headers.get('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin')
    ||request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return error('malformed_request',400);
   if(!request.body)return error('malformed_request',400);
   let bytes;try{bytes=await readIncomingBytes(request.body,DECISION_LIMITS.body_bytes);}
   catch(e){if(e instanceof IncomingBodyError&&e.reason==='max_bytes')return error('request_too_large',413);throw e;}
   let input;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Object.assign(Error(),{status:400});}
   result=await service.save(team,input);
  }
  return response(result);
 }catch(e){const known=/^team_decision_(malformed|denied|not_found|conflict|limit|unavailable|unconfirmed)$/.test(e?.code);
  return error(known?e.code:e?.status===413?'request_too_large':e?.status===400?'malformed_request':'team_decision_unconfirmed',known?e.status:e?.status===413?413:e?.status===400?400:503);}
}});}
