import {createAttachmentTools} from './owner-media-attachment-contract.mjs';
import {createComparisonTools} from './media-comparison.mjs';


export function attachmentClient(tools,owner,selection){
 if(!selection)return null;
 const $=id=>document.getElementById(id),button=$('addPhoto'),retry=$('retryPhoto'),state=$('attachmentState');
 let command=tools.command(selection.command),pending=null,known=null,busy=false,loaded=false,generation=0,checked=false,storage=true,intact=()=>false;
 const key=tools.pendingKey(owner),label=$('attachmentRequest');label.textContent=selection.label;
 const message=text=>{state.textContent=text;};
 const controls=()=>{button.disabled=!loaded||busy||!!pending||!!known||!storage;retry.hidden=!pending;retry.disabled=!loaded||busy||!storage;};
 try{const raw=sessionStorage.getItem(key);if(raw)pending=tools.pending(owner,raw);}catch{storage=false;message('Could not restore save. Reload before adding.');}
 function accept(value,sent){
  const v=tools.envelope(value,owner);if(!v.receipt)throw Error('Not confirmed');
  if(v.outcome==='attached'?!tools.same(v.receipt.command,sent):tools.association(v.receipt.command)!==tools.association(sent))throw Error('Changed receipt');
  if(sent.request_id===command.request_id&&sent.request_version===command.request_version&&sent.request_record_sha256!==command.request_record_sha256)throw Error('Changed selected request');
  const current=tools.association(sent)===tools.association(command);
  if(current&&known&&!tools.same(known,v.receipt))throw Error('Changed receipt');
  // Historical reconciliation accounts for the old operation, not this selection.
  if(current)known=v.receipt;
  try{sessionStorage.removeItem(key);if(sessionStorage.getItem(key)!==null)throw Error('Pending removal failed');pending=null;}catch{/* Keep immutable pending bytes; no new operation. */}
  message(tools.association(sent)!==tools.association(command)?'Previous photo save confirmed':v.outcome==='already_attached'?'Already added':'Added');
 }
 async function reconcile(ticket,sent){
  message('Checking save');
  const response=await fetch('/api/owner-media-attachment?operation_id='+encodeURIComponent(sent.operation_id),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error'});
  if(ticket!==generation||!loaded||!intact())return;
  if(!response.ok)throw Error('Unconfirmed');const value=await response.json();
  if(ticket!==generation||!loaded||!intact())return;accept(value,sent);
 }
 async function check(){
  if(busy||!pending||!loaded||!storage)return;busy=true;const ticket=generation,sent=pending;controls();
  try{await reconcile(ticket,sent);}catch{if(ticket===generation&&loaded)message('Could not confirm. Retry the same save when ready.');}
  finally{busy=false;controls();}
 }
 async function send(retrying){
  if(!loaded||!intact()||busy||known||!storage||(!retrying&&pending))return;
  // Restored operations for a different selection are reconciliation-only.
  if(pending&&tools.association(pending)!==tools.association(command)){message('Could not confirm. Return to the original saved request.');return;}
  busy=true;const ticket=generation;controls();
  try{
   if(!pending){command=tools.command({...command,operation_id:crypto.randomUUID()});
    const raw=JSON.stringify({owner_ref:owner,command});sessionStorage.setItem(key,raw);
    if(sessionStorage.getItem(key)!==raw)throw Error('Pending save not persisted');pending=command;}
   const sent=pending;message('Adding');
   try{
    const response=await fetch('/api/owner-media-attachment',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
     headers:{'Content-Type':'application/json','X-Demo-Intent':'synthetic-demo'},body:JSON.stringify(sent)});
    if(ticket!==generation||!loaded||!intact())return;
    if(!response.ok)throw Error('Unconfirmed');const value=await response.json();
    if(ticket!==generation||!loaded||!intact())return;accept(value,sent);
   }catch{
    if(ticket!==generation||!loaded||!intact())return;
    await reconcile(ticket,sent); // One read; no automatic second POST.
   }
  }catch{if(ticket===generation&&loaded)message(pending?'Could not confirm. Retry the same save when ready.':'Could not save safely. Nothing was sent.');}
  finally{busy=false;controls();}
 }
 button.onclick=()=>send(false);retry.onclick=()=>send(true);controls();
 return Object.freeze({invalidate(){generation++;loaded=false;controls();},loaded(value,checkPair){
  if(!tools.same(value.binding,command.binding)||value.original.evidence_id!==command.original_ref_sha256||value.preview?.evidence_id!==command.preview_id){loaded=false;controls();return;}
  intact=checkPair;loaded=true;controls();if(pending&&!checked){checked=true;void check();}
 }});
}

function comparisonClient(tools,owner,id,initial,unavailable,attachment=null) {
 const $=key=>document.getElementById(key);
 const containers={original:$('compareOriginal'),preview:$('comparePreview')};
 let admitted=Boolean(initial),busy=false,suspended=false,epoch=0,pair=null,last=null;
 const status=(title,note)=>{$('comparisonState').textContent=title;$('comparisonNote').textContent=note;};
 const controls=()=>{$('refreshComparison').disabled=!admitted||busy||suspended;};
 function clearImages(){attachment?.invalidate();pair=null;containers.original.replaceChildren();containers.preview.replaceChildren();$('comparisonEvidence').replaceChildren();}
 function matches(p){
  return p===pair&&p.epoch===epoch&&!suspended&&['original','preview'].every(kind=>
   $('compare'+(kind==='original'?'Original':'Preview'))===containers[kind]
   &&containers[kind].children.length===1&&containers[kind].children[0]===p[kind].image
   &&p[kind].image.isConnected&&p[kind].image.getAttribute('src')===p[kind].url&&!p[kind].image.getAttribute('srcset'));
 }
 function imageFailure(){epoch++;busy=false;clearImages();status('Comparison unavailable','Both images were cleared. Refresh to verify the complete pair again.');controls();}
 function render(value){
  clearImages();last=value;value=tools.view(value);
  if(value.status!=='AVAILABLE'){
   status(value.status==='UNSUPPORTED'?'Unsupported byte-only sample':'No preview yet',
    'This read-only view does not process images. No image pair is shown.');return;
  }
  const p={epoch};pair=p;
  status('Loading both images','Metadata was checked; current original bytes are checked separately by each image read.');
  const label=document.createElement('p');label.textContent=value.label;$('comparisonEvidence').append(label);
  for(const kind of ['original','preview']){
   const pin=value[kind].evidence_id,url='/api/media-'+kind+'?session='+encodeURIComponent(id)+'&evidence='+encodeURIComponent(pin);
   const image=document.createElement('img');p[kind]={image,url,loaded:false};
   image.alt=kind==='original'?'Stored synthetic original':'Deterministic resized synthetic preview';
   image.referrerPolicy='no-referrer';
   image.onload=()=>{
    if(p!==pair||p.epoch!==epoch||suspended)return;
    if(!matches(p)||!image.complete||image.naturalWidth<1||image.naturalHeight<1){imageFailure();return;}
    p[kind].loaded=true;
    if(p.original.loaded&&p.preview.loaded){status('Both images loaded','Exact checked evidence pair. This is not a human preparation decision or a live permission guarantee.');attachment?.loaded(value,()=>matches(p)&&p.original.loaded&&p.preview.loaded);}
   };
   image.onerror=()=>{if(p===pair&&p.epoch===epoch&&!suspended)imageFailure();};
   image.setAttribute('src',url);containers[kind].append(image);
   const evidence=document.createElement('p');evidence.textContent=(kind==='original'?'Original':'Preview')+' evidence: '+pin;$('comparisonEvidence').append(evidence);
  }
 }
 $('refreshComparison').onclick=async()=>{
  if(!admitted||busy||suspended)return;
  busy=true;const ticket=++epoch;clearImages();controls();status('Loading','Checking metadata before requesting either image.');
  try{
   const response=await fetch('/api/media-comparison?session='+encodeURIComponent(id),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error'});
   if(ticket!==epoch||suspended)return;
   if(response.status===401||response.status===403){admitted=false;last=null;status('Access unavailable','Reload through the server to check access.');return;}
   if(!response.ok)throw Error('Read unavailable');
   const value=tools.readerEnvelope(await response.json(),owner,id);
   if(ticket!==epoch||suspended)return;
   const next=tools.view(value),prior=last?tools.view(last):null;
   if(last&&(!tools.sameAssignment(last,value)||JSON.stringify(next.binding)!==JSON.stringify(prior.binding)
    ||JSON.stringify(next.original)!==JSON.stringify(prior.original)
    ||(prior.preview&&JSON.stringify(next.preview)!==JSON.stringify(prior.preview))))throw Error('Changed immutable evidence');
   render(value);
  }catch{
   if(ticket!==epoch||suspended)return;
   clearImages();status('Comparison unavailable','The current pair could not be verified. No stale images are shown. Refresh to try again.');
  }finally{if(ticket===epoch&&!suspended){busy=false;controls();}}
 };
 window.addEventListener('pagehide',()=>{epoch++;admitted=false;busy=false;suspended=true;last=null;clearImages();status('Page inactive','Return through a fresh server-authorized page.');controls();});
 window.addEventListener('pageshow',event=>{if(event.persisted)window.location.reload();});
 // Observe image replacement/source changes and ancestor detachment, not only load callbacks.
 if(typeof MutationObserver==='function'){
  new MutationObserver(()=>{if(pair&&!matches(pair))imageFailure();}).observe(document.documentElement,
   {subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
  if(initial)render(initial);
  else status(unavailable==='empty'?'No sample session':unavailable==='unavailable'?'Read unavailable':'Access unavailable',
   'No media is displayed. Reload through the server to check this read-only capability.');
 }else{admitted=false;clearImages();status('Comparison unavailable','This browser cannot safely track the displayed evidence pair.');}
 initial=null;controls();
}

export function renderMediaComparisonPage(owner,id,nonce,initial=null,unavailable='denied',selection=null) {
 const tools=createComparisonTools();tools.hash(owner);tools.session(id);
 if(typeof nonce!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(nonce))throw Error('Invalid nonce');
 if(initial)initial=tools.readerEnvelope(initial,owner,id);
 if(selection){
  const a=createAttachmentTools();a.exact(selection,['command','label']);const c=a.command(selection.command);
  if(!initial||initial.schema_version!=='veroxa.synthetic-media-comparison/v1'||initial.status!=='AVAILABLE'
   ||!a.same(c.binding,initial.binding)||c.original_ref_sha256!==initial.original.evidence_id||c.preview_id!==initial.preview.evidence_id
   ||typeof selection.label!=='string'||selection.label.length>120)throw Error('Invalid attachment selection');
  selection={command:c,label:selection.label};
 }
 const encode=value=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')
  .replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
 // Denied pages retain neither the target session nor owner in their client bootstrap.
 const clientOwner=initial?owner:null,clientId=initial?id:null;
 const team=initial?.schema_version==='veroxa.synthetic-team-media-comparison/v1';
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Compare stored synthetic media</title><style>
*{box-sizing:border-box}body{margin:0;background:#f5f7f2;color:#153326;font:16px/1.55 system-ui,sans-serif}main{max-width:1000px;margin:auto;padding:30px 20px 64px}.brand{font-size:26px;font-weight:750}h1{font-size:clamp(30px,6vw,46px);line-height:1.15;margin:32px 0 16px}.notice{padding:18px;background:#f9f2de;border-left:4px solid #9d7836;margin:24px 0}.comparison{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0;background:white;border:1px solid #d9e4dc;border-radius:14px;padding:20px;min-width:0}figcaption{font-weight:700;margin-bottom:16px}img{display:block;max-width:100%;height:auto}button{font:inherit;font-weight:650;background:#175c43;color:white;border:0;border-radius:9px;padding:12px 22px;min-height:48px;margin:12px 0 24px;cursor:pointer}button:disabled{opacity:.5;cursor:default}:focus-visible{outline:3px solid #cc8830;outline-offset:3px}#comparisonState{font-weight:700}#comparisonEvidence{font-size:12px;overflow-wrap:anywhere;white-space:pre-wrap}footer{font-size:13px;color:#55685d;margin-top:24px}@media(max-width:700px){.comparison{grid-template-columns:1fr}}
</style></head><body><main><header class="brand">veroxa.</header><h1>Compare the stored original<br>and its resized preview.</h1><p>${team?'Explicitly assigned synthetic Team reader':'Private synthetic media owner'} · read only</p><div class="notice"><strong>Business truth: UNCONFIRMED.</strong><br>Legal rights: undetermined. Content review: not performed.<br>Ready: not created. Publication approval: not granted.<p>Bundled synthetic media only. ${team?'This explicit assignment permits only reading the exact source and preview. It does not associate media with an Owner request, record a preparation judgment, or publish anything.':'Viewing images does not record a human preparation judgment, authorize Team access, associate media with an Owner request, or publish anything.'}</p></div><p id="comparisonState" role="status" aria-live="polite">Loading comparison…</p><p id="comparisonNote"></p><button id="refreshComparison" type="button"${initial?'':' disabled'}>Refresh</button><div class="comparison"><figure><figcaption>Stored original</figcaption><div id="compareOriginal"></div></figure><figure><figcaption>Synthetic resized preview</figcaption><div id="comparePreview"></div></figure></div><div id="comparisonEvidence"></div>${selection?'<section aria-label="Add photo to saved request"><h2>Add this photo</h2><p id="attachmentRequest"></p><p id="attachmentState" role="status" aria-live="polite">Load both images to continue.</p><button id="addPhoto" type="button" disabled>Add photo</button><button id="retryPhoto" type="button" hidden disabled>Retry save</button></section>':''}<footer>Resizing is deterministic, not AI enhancement. Permissions are checked on each read; already delivered pixels cannot be retracted. D1, R2 and membership checks are not one atomic transaction. Local source tests do not establish browser, hosted membership or release qualification.</footer></main><script nonce="${nonce}">
(${comparisonClient.toString()})((${createComparisonTools.toString()})(),${encode(clientOwner)},${encode(clientId)},${encode(initial)},${encode(['denied','empty','unavailable'].includes(unavailable)?unavailable:'denied')},(${attachmentClient.toString()})((${createAttachmentTools.toString()})(),${encode(clientOwner)},${encode(selection)}));
</script></body></html>`;
}
