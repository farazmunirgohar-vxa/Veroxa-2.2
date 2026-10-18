import {createDraftTools,draftTools} from './onboarding-draft.mjs';
import {createOwnerRequestTools} from './owner-request-contract.mjs';
import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {createComparisonTools} from './media-comparison.mjs';
import {createTeamPackageTools} from './team-package-contract.mjs';

function teamPackageClient(owners,a,tools,team,initial,unavailable){
 const $=id=>document.getElementById(id);
 let last=initial,scope=initial?.scope??null,id=initial?.request.request_id??null,busy=false,suspended=false,epoch=0;
 let state=last?'Saved package':unavailable==='denied'?'Access unavailable':'Read unavailable';
 let message=last?'Read when this page loaded. Refresh to check changes.':'The package could not be verified. Reload through an authorized page to check access.';
 initial=null;
 function line(parent,tag,text){const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;}
 function timestamp(value,seconds=false){
  const date=new Date(seconds?value*1000:value);
  return Number.isNaN(date.getTime())?String(value)+(seconds?' seconds':' milliseconds')+' since Unix epoch':date.toISOString();
 }
 function render(){
  $('packageState').textContent=state;$('packageMessage').textContent=message;$('refreshPackage').disabled=!last||busy||suspended;
  const root=$('packageRecord');root.replaceChildren();if(!last)return;
  const r=last.request;
  line(root,'h2','Owner request · version '+r.version);
  line(root,'p','Request ID: '+r.request_id+' · tenant '+r.tenant_id);
  line(root,'p','Original Owner: '+r.owner_ref);
  line(root,'p','Exact record SHA-256: '+last.request_record_sha256);
  line(root,'p','Created '+timestamp(r.created_at)+' · saved '+timestamp(r.saved_at));
  line(root,'h3',r.draft.restaurant_label+' · UNCONFIRMED');line(root,'p','Priority: '+r.draft.priority);
  const facts=line(root,'ol','');
  for(const fact of r.draft.facts){
   const item=line(facts,'li','');line(item,'p',fact.category+': '+fact.wording);
   line(item,'p','Applies '+fact.valid_from+' (inclusive) to '+fact.valid_to+' (exclusive), UTC.');
   line(item,'p','Supplied source note: '+(fact.source_note||'None')+' · not verified evidence.');
  }
  line(root,'h2','Saved photo associations');
  line(root,'p',last.current_attachment_state==='ATTACHED_TO_CURRENT_VERSION'
   ?'The current request version has an exact saved attachment receipt.'
   :'No attachment receipt belongs to the current request version. Historical receipts remain historical.');
  if(!last.attachments.length)line(root,'p','No saved attachment receipts were present at the last verified read.');
  for(const item of last.attachments){
   const box=line(root,'article',''),receipt=item.receipt,command=receipt.command,view=item.media.comparison;box.className='attachment';
   line(box,'h3',item.state==='CURRENT_VERSION'?'Attached to current version '+command.request_version:'Historical attachment · request version '+command.request_version);
   line(box,'p','Receipt: '+receipt.receipt_id+' · operation '+command.operation_id);
   line(box,'p','Recorded '+timestamp(receipt.recorded_at,true));
   line(box,'p','Exact associated request SHA-256: '+item.request_record_sha256);
   line(box,'p','Associated saved label: '+item.request_version_record.draft.restaurant_label+' · UNCONFIRMED');
   line(box,'p','Session: '+command.binding.session_id+' · technical review '+command.binding.review_id);
   line(box,'p','Independent Team assignment: '+item.media.assignment.assignment_ref_sha256+' · version '+item.media.assignment.assignment_version);
   for(const kind of ['original','preview']){
    const media=view[kind];line(box,'h4',kind==='original'?'Immutable original identity':'Resized preview provenance');
    line(box,'p','Evidence: '+media.evidence_id);line(box,'p','Content SHA-256: '+media.content_sha256);
    line(box,'p',media.media_type+' · '+media.width+' × '+media.height+' · '+media.byte_length+' bytes');
    if(kind==='original')line(box,'p','Storage version: '+media.storage_version);
    else{line(box,'p','Source SHA-256: '+media.source_sha256);line(box,'p','Assessment: '+media.assessment_id+' · resize rules '+media.rules_sha256);}
   }
   const link=line(box,'a','Open separately authorized media comparison');link.href='/media/compare?session='+encodeURIComponent(command.binding.session_id);
   line(box,'p','Metadata only. Original bytes were not fetched or reverified by this package read. Business truth UNCONFIRMED; legal rights UNDETERMINED; content review NOT_PERFORMED; Ready NOT_CREATED; publication NOT_GRANTED.');
  }
 }
 $('refreshPackage').onclick=async()=>{
  if(!last||busy||suspended)return;busy=true;const ticket=++epoch;
  state='Loading';message='Checking changes. The displayed copy was checked earlier.';render();
  try{
   const response=await fetch('/api/team-owner-package?request_id='+encodeURIComponent(id),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error'});
   if(suspended||ticket!==epoch)return;
   if(response.status===401||response.status===403){last=null;scope=null;id=null;state='Access unavailable';message='Access could not be confirmed. The previous copy was cleared. Reload to check access.';return;}
   if(!response.ok)throw Error('Unavailable');
   const next=tools.envelope(await response.json(),team,scope,id);
   if(suspended||ticket!==epoch)return;
   if(!owners.sameBinding(last.request,next.request)||next.request.version<last.request.version||next.request.saved_at<last.request.saved_at
    ||(next.request.version===last.request.version&&(!a.same(next.request,last.request)||next.request_record_sha256!==last.request_record_sha256)))throw Error('Regressed request');
   for(const old of last.attachments){
    const found=next.attachments.find(item=>item.receipt.receipt_id===old.receipt.receipt_id);
    if(!found||!a.same(found.receipt,old.receipt)||!a.same(found.request_version_record,old.request_version_record)
     ||found.request_record_sha256!==old.request_record_sha256||!a.same(found.media,old.media))throw Error('Changed immutable receipt');
   }
   last=next;state='Saved package';message='Read received at '+new Date().toISOString()+'. Refresh to check changes.';
  }catch{
   if(suspended||ticket!==epoch)return;state='Stale copy';message='Last checked copy; freshness unverified. The latest read failed or could not be validated. Refresh to try again.';
  }finally{if(!suspended&&ticket===epoch){busy=false;render();}}
 };
 window.addEventListener('pagehide',()=>{suspended=true;epoch++;busy=false;last=null;scope=null;id=null;state='Page inactive';message='Return through a fresh server-authorized page.';render();});
 window.addEventListener('pageshow',event=>{if(event.persisted)window.location.reload();});render();
}
export function renderTeamPackagePage(team,nonce,initial=null,unavailable='denied'){
 const owners=createOwnerRequestTools(draftTools),a=createAttachmentTools(),tools=createTeamPackageTools(owners,a,createComparisonTools());
 owners.ownerRef(team);if(typeof nonce!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(nonce))throw Error('Invalid nonce');
 if(initial)initial=tools.envelope(initial,team);
 const encode=value=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Owner package · Synthetic Team</title><style>
*{box-sizing:border-box}body{margin:0;background:#f5f4f0;color:#182b28;font:16px/1.6 system-ui,sans-serif}main{max-width:900px;margin:auto;padding:28px 20px 64px}header{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.brand{font-size:26px;font-weight:750}h1{font-size:clamp(30px,6vw,46px);line-height:1.15}h2{font-size:24px}h3{font-size:19px}h4{margin:22px 0 4px}.notice{padding:18px;border-left:4px solid #55736a;background:#e6ede8;margin:24px 0}.card,.attachment{background:white;border:1px solid #cddbd3;border-radius:14px;padding:24px;margin:20px 0}.attachment{padding:20px}p{white-space:pre-wrap;overflow-wrap:anywhere}button{font:inherit;font-weight:650;background:#174d3c;color:white;border:0;border-radius:9px;padding:12px 22px;min-height:48px;cursor:pointer}button:disabled{opacity:.5;cursor:default}button:focus-visible,a:focus-visible{outline:3px solid #b86d24;outline-offset:4px}a{color:#174d3c}footer{font-size:13px}#packageState{font-weight:700}
</style></head><body><main><header><span class="brand">veroxa.</span><span>Synthetic Team · read only</span></header><h1>The Owner request.<br>Its exact saved media receipt.</h1><div class="notice">Private synthetic metadata only. The restaurant owns its business truth. This view cannot edit facts, attach media, save Team decisions, approve Ready, or publish.</div><section class="card" aria-label="Package read status"><div id="packageState" role="status" aria-live="polite">Loading saved view…</div><p id="packageMessage">Checking the server-provided view.</p><button id="refreshPackage" type="button"${initial?'':' disabled'}>Refresh</button></section><section id="packageRecord" class="card" aria-label="Canonical Owner request and saved attachments"></section><footer>Sequential authority observations are not atomic authorization or instant revocation. Local source and emulator checks do not qualify hosted authentication, durability, browser acceptance or a live Momo pilot.</footer></main><script nonce="${nonce}">
const owners=(${createOwnerRequestTools.toString()})((${createDraftTools.toString()})());const attachments=(${createAttachmentTools.toString()})();
(${teamPackageClient.toString()})(owners,attachments,(${createTeamPackageTools.toString()})(owners,attachments,(${createComparisonTools.toString()})()),${encode(team)},${encode(initial)},${encode(unavailable==='unavailable'?'unavailable':'denied')});
</script></body></html>`;
}
