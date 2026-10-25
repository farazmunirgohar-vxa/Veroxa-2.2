// Inert injected transport seam. No network, timer, controller or authority defaults.
function insist(value, reason) { if (!value) throw new TypeError(reason); }
function record(value, keys) {
  insist(value !== null && typeof value === 'object' && [Object.prototype,null].includes(Object.getPrototypeOf(value)), 'closed_object');
  const d=Object.getOwnPropertyDescriptors(value);
  insist(Reflect.ownKeys(d).length===keys.length && keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],'value')&&d[k].enumerable),'closed_object');
  return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
function validOrigin(value) { return typeof value==='string' && /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(value) && Number(value.split(':').at(-1))<=65535; }
function validId(value) { return typeof value==='string' && /^[a-z][a-z0-9_.-]{0,63}$/.test(value); }
function validPath(value) { return typeof value==='string' && value.length<=2048 && /^\/[A-Za-z0-9_/?=&.%+-]*$/.test(value) && !value.startsWith('//') && !value.includes('..') && !/%(?:2e|2f|5c)/i.test(value); }
function observed(promise) { promise.then(()=>{},()=>{}); return promise; }
const intrinsicByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
function synchronous(value, reason) {
  if(value!==null&&['object','function'].includes(typeof value)&&typeof value.then==='function') {
    observed(Promise.resolve(value));throw new TypeError(reason);
  }
  return value;
}
export function createHttpBridge(options) {
  const o=record(options,['origin','cases','fetchImpl','makeController']);
  insist(validOrigin(o.origin),'invalid_origin');
  insist(typeof o.fetchImpl==='function'&&typeof o.makeController==='function','missing_injection');
  insist(Array.isArray(o.cases)&&o.cases.length>0&&o.cases.length<=160&&Reflect.ownKeys(o.cases).length===o.cases.length+1,'invalid_cases');
  let bodyBytes=0,headerChars=0;
  const cases=new Map();
  for(let i=0;i<o.cases.length;i++) {
    const slot=Object.getOwnPropertyDescriptor(o.cases,String(i));insist(slot&&Object.hasOwn(slot,'value'),'invalid_case_slot');
    const c=record(slot.value,['id','path','method','headers','body']);
    insist(validId(c.id)&&!cases.has(c.id),'invalid_case_id');insist(validPath(c.path),'invalid_path');
    insist(['GET','POST'].includes(c.method),'invalid_method');
    insist(c.body===null||(c.method==='POST'&&c.body instanceof Uint8Array),'invalid_body');
    const length=c.body===null?0:intrinsicByteLength.call(c.body);insist(length<=524288-bodyBytes,'body_limit');
    const body=c.body===null?null:new Uint8Array(length);if(body)Uint8Array.prototype.set.call(body,c.body);bodyBytes+=length;
    insist(c.headers!==null&&typeof c.headers==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(c.headers)),'invalid_headers');
    const descriptors=Object.getOwnPropertyDescriptors(c.headers),headers={};
    for(const key of Reflect.ownKeys(descriptors)) {
      const d=descriptors[key];insist(typeof key==='string'&&['accept','content-type'].includes(key)&&Object.hasOwn(d,'value')&&d.enumerable,'invalid_header');
      insist(typeof d.value==='string'&&d.value.length<=1024&&/^[\x20-\x7e]*$/.test(d.value),'invalid_header_value');
      headerChars+=key.length+d.value.length;insist(headerChars<=8192,'header_limit');headers[key]=d.value;
    }
    // URL parsing is pure; require that parsing does not normalize a path into another request.
    insist(new URL(o.origin+c.path).href===o.origin+c.path,'url_normalization');
    cases.set(c.id,Object.freeze({...c,headers:Object.freeze(headers),body}));
  }
  const used=new Set(),errors=[];let terminal=false,active=null,last=null;
  function problem(reason) { terminal=true;if(errors.length<32)errors.push(reason); }
  function snapshot() {
    const r=active||last;
    return Object.freeze({kind:'UNQUALIFIED_BRIDGE_OBSERVATION',nativeCleanup:'NOT_QUALIFIED',terminal,active:active!==null,
      caseId:r?.id??null,consumed:used.size,pending:Object.freeze({fetch:r?.fetchPending??false,read:r?.readPending??false,cancel:r?.cancelPending??false}),
      abortAttempted:r?.abortAttempted??false,bodyDone:r?.done??false,released:r?.released??false,errors:Object.freeze([...errors])});
  }
  function release(r) {
    if(!r.reader||r.readPending||r.releaseAttempted)return;
    const alreadyTerminal=terminal;r.releaseAttempted=true;
    try { synchronous(r.reader.releaseLock.call(r.reader),'async_release');insist(alreadyTerminal||!terminal,'closed_during_release');r.released=true; }
    catch { problem('release_failed'); }
  }
  function cancel(r) {
    if(r.readerAcquiring||r.cancelAttempted||!r.body)return r.cancelPromise;
    r.cancelAttempted=true;r.cancelPending=true;
    try {
      const owner=r.reader||r.body,method=owner.cancel;
      insist(typeof method==='function','invalid_cancel');
      r.cancelPromise=observed(Promise.resolve(method.call(owner)).then(()=>{r.cancelPending=false;r.cancelSettled=true;release(r);},()=>{r.cancelPending=false;r.cancelSettled=true;problem('cancel_failed');release(r);}));
    } catch {r.cancelPending=false;r.cancelSettled=true;problem('cancel_failed');r.cancelPromise=Promise.resolve();release(r);}
    return r.cancelPromise;
  }
  function cleanup(r) {
    if(!r)return;
    // Cancellation closes a readable stream synchronously; aborting first can error it.
    // Start cancellation without awaiting it, retaining the immediate abort fence.
    if(!r.done||!r.released)cancel(r);
    if(r.controller&&!r.abortAttempted) {
      r.abortAttempted=true;
      try {synchronous(r.controller.abort.call(r.controller),'async_abort');}catch {problem('abort_failed');}
    }
  }
  function fail(reason) {problem(reason);cleanup(active);throw new TypeError(reason);}
  function wrap(r,response) {
    insist(response!==null&&(typeof response==='object'||typeof response==='function'),'invalid_response');
    // Capture an unread body before validating status so rejection still owns cancellation.
    r.body=response.body;
    const status=response.status,redirected=response.redirected;
    if(terminal) {cleanup(r);throw new TypeError('closed');}
    insist(Number.isSafeInteger(status)&&status>=100&&status<=599&&typeof redirected==='boolean','invalid_response');
    insist(!redirected&&(status<300||status>=400),'redirect');
    insist(r.body===null||(typeof r.body==='object'&&typeof r.body.getReader==='function'&&typeof r.body.cancel==='function'),'invalid_body');
    const projectedBody=Object.freeze({getReader(){
      if(terminal||r!==active||r.readerAcquired) return fail('reader_not_available');
      r.readerAcquired=true;
      try {
        r.readerAcquiring=true;
        r.reader=r.body===null?{read(){return Promise.resolve({done:true,value:undefined});},cancel(){return Promise.resolve();},releaseLock(){}}:synchronous(r.body.getReader.call(r.body),'async_reader');
        r.readerAcquiring=false;
        insist(r.reader&&['read','cancel','releaseLock'].every(k=>typeof r.reader[k]==='function'),'invalid_reader');
        insist(!terminal,'closed_during_acquire');
      } catch {r.readerAcquiring=false;return fail('invalid_reader');}
      return Object.freeze({
        read(){
          if(terminal||r!==active||r.readPending||r.done||r.releaseAttempted)return fail('read_not_available');
          r.readPending=true;
          let pending;try {pending=r.reader.read.call(r.reader);}catch {r.readPending=false;return fail('read_failed');}
          return observed(Promise.resolve(pending).then(part=>{
            r.readPending=false;
            if(terminal){if(r.cancelSettled)release(r);throw new TypeError('closed');}
            const p=record(part,['done','value']);
            insist(typeof p.done==='boolean'&&(p.done?p.value===undefined:p.value instanceof Uint8Array),'invalid_chunk');
            if(p.done)r.done=true;
            return Object.freeze(p);
          }).catch(error=>{r.readPending=false;problem(error instanceof TypeError?error.message:'read_failed');if(r.cancelSettled)release(r);cleanup(r);throw error;}));
        },
        cancel(){problem('reader_cancelled');cleanup(r);return cancel(r)||Promise.resolve();},
        releaseLock(){
          if(terminal)return fail('closed');
          if(r.readPending)return fail('release_while_reading');
          release(r);if(terminal||!r.released)return fail('release_failed');
        }
      });
    }});
    return Object.freeze({status,redirected,body:projectedBody});
  }
  return Object.freeze({
    request(input) {
      if(terminal)return fail('closed');
      if(active)return fail('concurrent_request');
      let q;
      try {q=record(input,['origin','id','path','method','expectedStatus','expectedError']);}catch{return fail('invalid_request');}
      const c=cases.get(q.id);
      if(!c||q.origin!==o.origin||q.path!==c.path||q.method!==c.method)return fail('request_mismatch');
      if(used.has(q.id))return fail('repeated_case');
      if(!Number.isSafeInteger(q.expectedStatus)||q.expectedStatus<100||q.expectedStatus>599||(q.expectedStatus>=300&&q.expectedStatus<400)
        ||!(q.expectedError===null||(typeof q.expectedError==='string'&&/^[a-z][a-z0-9_]{0,95}$/.test(q.expectedError))))return fail('invalid_expectation');
      const r={id:q.id,fetchPending:true,readPending:false,cancelPending:false,done:false,released:false};
      used.add(q.id);active=r;last=r;
      let pending;
      try {
        r.controller=synchronous(o.makeController(),'async_controller');
        insist(r.controller&&typeof r.controller.abort==='function'&&r.controller.signal!==null&&typeof r.controller.signal==='object','invalid_controller');
        if(terminal)throw new TypeError('closed');
        pending=o.fetchImpl(o.origin+c.path,{method:c.method,headers:{...c.headers},...(c.body===null?{}:{body:new Uint8Array(c.body)}),redirect:'error',credentials:'omit',signal:r.controller.signal});
      }catch(error){r.fetchPending=false;problem(error instanceof TypeError?error.message:'request_failed');cleanup(r);throw error;}
      return observed(Promise.resolve(pending).then(response=>{r.fetchPending=false;return wrap(r,response);}).catch(error=>{
        r.fetchPending=false;problem(error instanceof TypeError?error.message:'request_failed');cleanup(r);throw error;
      }));
    },
    finish(id) {
      if(!active||id!==active.id) {problem('finish_mismatch');cleanup(active);return snapshot();}
      const r=active;
      if(!terminal&&r.done&&r.released&&!r.fetchPending&&!r.readPending&&!r.cancelPending&&!r.cancelAttempted)active=null;
      else {problem('unfinished_case');cleanup(r);}
      return snapshot();
    },
    close(){terminal=true;cleanup(active);return snapshot();},
    state:snapshot
  });
}
