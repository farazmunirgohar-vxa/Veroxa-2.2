// Inert simulation core. Input pins are compared, never observed or authorized.
const MAX = Object.freeze({cases:160, requestMs:10000, totalMs:480000, bodyBytes:524288, emptyChunks:1024});
const runners = new WeakSet();
function requireValue(ok, reason) { if (!ok) throw new TypeError(reason); }
function object(value, keys) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'invalid_object');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  requireValue(Reflect.ownKeys(descriptors).length === keys.length && keys.every(key =>
    Object.hasOwn(descriptors,key) && Object.hasOwn(descriptors[key],'value') && descriptors[key].enumerable), 'closed_object_required');
  return Object.fromEntries(keys.map(key => [key,descriptors[key].value]));
}
function integer(value, minimum, maximum) { requireValue(Number.isSafeInteger(value) && value >= minimum && value <= maximum, 'invalid_limit'); return value; }
function pins(value) {
  const result = object(value,['head','tree','buildInventory']);
  for (const [key,length] of [['head',40],['tree',40],['buildInventory',64]])
    requireValue(typeof result[key] === 'string' && new RegExp('^[0-9a-f]{'+length+'}$').test(result[key]), 'invalid_pin');
  return Object.freeze(result);
}
export function validatePlan(input, expectedPins, now) {
  integer(now,0,Number.MAX_SAFE_INTEGER);
  const p = object(input,['schema','pins','origin','cases','limits','expiresAt']);
  requireValue(p.schema === 'veroxa.retained-demo-plan/v1','invalid_schema');
  const supplied = pins(p.pins), expected = pins(expectedPins);
  requireValue(Object.keys(expected).every(key => supplied[key] === expected[key]),'pin_mismatch');
  requireValue(typeof p.origin === 'string' && /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(p.origin)
    && Number(p.origin.split(':').at(-1)) <= 65535,'invalid_origin');
  const limits = object(p.limits,['cases','requestMs','totalMs','bodyBytes','emptyChunks']);
  for (const key of Object.keys(MAX)) integer(limits[key],key === 'emptyChunks' ? 0 : 1,MAX[key]);
  integer(p.expiresAt,now+1,Number.MAX_SAFE_INTEGER);
  requireValue(Number.isSafeInteger(now+limits.totalMs),'invalid_total_deadline');
  requireValue(Array.isArray(p.cases) && p.cases.length > 0 && p.cases.length <= limits.cases
    && Reflect.ownKeys(p.cases).length === p.cases.length+1,'invalid_cases');
  const ids = new Set();
  const cases = Array.from({length:p.cases.length},(_,index) => {
    const descriptor = Object.getOwnPropertyDescriptor(p.cases,String(index));
    requireValue(descriptor && Object.hasOwn(descriptor,'value'),'invalid_case_slot');
    const c = object(descriptor.value,['id','path','method','expectedStatus','expectedError']);
    requireValue(typeof c.id === 'string' && /^[a-z][a-z0-9_.-]{0,63}$/.test(c.id) && !ids.has(c.id),'invalid_case_id'); ids.add(c.id);
    requireValue(typeof c.path === 'string' && /^\/[A-Za-z0-9_/?=&.%+-]*$/.test(c.path) && c.path.length <= 2048
      && !c.path.startsWith('//') && !c.path.includes('..') && !/%(?:2e|2f|5c)/i.test(c.path),'invalid_path');
    requireValue(['GET','POST'].includes(c.method),'invalid_method');
    integer(c.expectedStatus,100,599);
    requireValue(c.expectedStatus < 300 || c.expectedStatus >= 400,'redirect_expectation');
    requireValue(c.expectedError === null || (typeof c.expectedError === 'string' && /^[a-z][a-z0-9_]{0,95}$/.test(c.expectedError)),'invalid_expected_error');
    return Object.freeze(c);
  });
  return Object.freeze({...p,pins:supplied,limits:Object.freeze(limits),cases:Object.freeze(cases),pinState:'INPUT_PINS_VALIDATED_NOT_OBSERVED'});
}
export function createCaseRunner(input, expectedPins, dependencies) {
  const deps = object(dependencies,['request','now','setTimer','clearTimer']);
  requireValue(Object.values(deps).every(fn => typeof fn === 'function'),'missing_adapter');
  const started = deps.now();
  const plan = validatePlan(input,expectedPins,started);
  let lastNow = started, terminal = false, terminalReason = null, active = false, interrupt;
  const used = new Set(), end = Math.min(plan.expiresAt,started+plan.limits.totalMs);
  const clock = () => { const n = deps.now(); requireValue(Number.isSafeInteger(n) && n >= lastNow,'invalid_clock'); lastNow=n; return n; };
  const halt = reason => { terminal=true; terminalReason=reason; interrupt?.({kind:'halt'}); };
  function observation(id,outcome,reason,status,bytes,cleanup) {
    return Object.freeze({kind:'SIMULATED',pinState:plan.pinState,caseId:typeof id==='string' ? id.slice(0,64) : '',
      outcome,reason,status,bytes,consumed:used.size,cleanup:Object.freeze(cleanup)});
  }
  const runner = Object.freeze({
    state:() => Object.freeze({kind:'SIMULATED',consumed:used.size,active,terminal,reason:terminalReason}),
    async runCase(id) {
      const reject = reason => { halt(reason); return observation(id,'FAIL',reason,null,0,{requestPending:false,readPending:false,cancelPending:false,releaseAttempted:false,released:false,pendingCleanup:active}); };
      if (terminal) return reject('post_terminal');
      if (active) return reject('concurrent_case');
      const c = plan.cases.find(candidate => candidate.id === id);
      if (!c) return reject('unknown_case');
      if (used.has(id)) return reject('repeated_case');
      let timer, reader, requestPending=false, readPending=false, cancelPending=false, releaseAttempted=false, released=false;
      let done=false, expired=false, status=null, size=0, empty=0, buffer;
      const release = () => { if (!reader || readPending || releaseAttempted) return; releaseAttempted=true; try { reader.releaseLock(); released=true; } catch { /* Unconfirmed cleanup remains explicit. */ } };
      const stop = () => { done=true; interrupt=undefined; if (timer !== undefined) { try { deps.clearTimer(timer); } catch { halt('timer_cleanup_failed'); } timer=undefined; } buffer=undefined; release(); };
      const finish = (ok,reason) => {
        if (!ok) halt(reason);
        if (!ok && reader) {
          cancelPending=true;
          try { Promise.resolve(reader.cancel()).then(() => { cancelPending=false; release(); },() => { cancelPending=false; release(); }); }
          catch { cancelPending=false; }
        }
        stop(); active=false;
        if (ok && terminal) { ok=false; reason=terminalReason; }
        if (ok && !released) { ok=false; reason='release_failed'; halt(reason); }
        if (ok && used.size === plan.cases.length) halt('complete');
        return observation(id,ok?'PASS':'FAIL',reason,status,size,{requestPending,readPending,cancelPending,releaseAttempted,released,
          pendingCleanup:requestPending || readPending || cancelPending || (Boolean(reader) && !released)});
      };
      let deadline;
      const check = () => { if (terminal || expired || clock() >= deadline) throw new Error(terminalReason || 'deadline'); };
      const wait = (promise,stage) => {
        if (stage === 'response') requestPending=true; else readPending=true;
        const observed = Promise.resolve(promise).then(value => {
          if (stage === 'response') requestPending=false; else readPending=false;
          if (done || terminal) { release(); return {kind:'late'}; }
          return {kind:'value',value};
        },() => {
          if (stage === 'response') requestPending=false; else readPending=false;
          if (done || terminal) release();
          return {kind:'io_failure'};
        });
        return new Promise(resolve => {
          if (done || terminal || expired) { resolve({kind:'halt'}); return; }
          interrupt=resolve; observed.then(resolve);
        });
      };
      try {
        const n=clock();
        if (n >= end) return reject('total_deadline');
        deadline=Math.min(end,n+plan.limits.requestMs);
        used.add(id); active=true; // Reservation precedes timer and sole request callback, including throws.
        timer=deps.setTimer(() => { expired=true; halt('deadline'); },deadline-n);
        check();
        const pending=deps.request(Object.freeze({origin:plan.origin,...c}));
        let outcome=await wait(pending,'response'); interrupt=undefined; check();
        if (outcome.kind !== 'value') return finish(false,'request_failed');
        const response=object(outcome.value,['status','redirected','body']);
        status=integer(response.status,100,599);
        if (response.redirected !== false || (status >= 300 && status < 400)) return finish(false,'redirect');
        if (status !== c.expectedStatus) return finish(false,'unexpected_status');
        const body=object(response.body,['getReader']); requireValue(typeof body.getReader === 'function','invalid_body');
        reader=object(body.getReader(),['read','cancel','releaseLock']);
        requireValue(Object.values(reader).every(fn => typeof fn === 'function'),'invalid_reader');
        buffer=new Uint8Array(plan.limits.bodyBytes);
        for (;;) {
          check();
          const reading=reader.read();
          outcome=await wait(reading,'body'); interrupt=undefined; check();
          if (outcome.kind !== 'value') return finish(false,'read_failed');
          const part=object(outcome.value,['done','value']);
          requireValue(typeof part.done === 'boolean','invalid_chunk');
          if (part.done) {
            requireValue(part.value === undefined,'invalid_done_chunk');
            let parsed, validJson=false;
            try { parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,size))); validJson=true; }
            catch { /* Opaque/binary responses have no declared JSON error contract. */ }
            const jsonObject=validJson && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
            if (c.expectedError !== null) {
              if (!jsonObject) return finish(false,'invalid_error_body');
              if (parsed.error !== c.expectedError) return finish(false,'unexpected_error');
            } else if (jsonObject && Object.hasOwn(parsed,'error') && parsed.error !== null) {
              return finish(false,'unexpected_error');
            }
            check(); return finish(true,'expected_response');
          }
          requireValue(part.value instanceof Uint8Array,'invalid_chunk');
          if (part.value.byteLength > plan.limits.bodyBytes-size) return finish(false,'body_overflow');
          if (!part.value.byteLength) { if (++empty > plan.limits.emptyChunks) return finish(false,'empty_chunk_limit'); }
          else { buffer.set(part.value,size); size+=part.value.byteLength; }
        }
      } catch (error) {
        return finish(false, terminalReason || (error instanceof TypeError ? 'malformed_input_or_response' : 'io_failure'));
      }
    }
  });
  runners.add(runner); return runner;
}
export function runCase(runner,id) { requireValue(runners.has(runner),'invalid_runner'); return runner.runCase(id); }
