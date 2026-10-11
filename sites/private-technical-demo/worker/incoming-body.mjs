// Incoming request bodies only. Native request teardown owns unread bytes;
// application deadlines do not certify native cleanup or following requests.
export const BODY_READ_MS = 5000;
export const MAX_EMPTY_CHUNKS = 1024;

export class IncomingBodyError extends Error {
  constructor(reason, cleanup) {
    super('Incoming body unavailable: ' + reason);
    this.name = 'IncomingBodyError';
    Object.defineProperties(this, {
      reason: {value: reason, enumerable: true},
      cleanup: {value: Object.freeze(cleanup), enumerable: true},
    });
  }
}

// Clock injection is a server/test construction dependency, never request data.
export function createIncomingBodyReader({
  now = () => performance.now(),
  setTimer = (callback, milliseconds) => setTimeout(callback, milliseconds),
  clearTimer = timer => clearTimeout(timer),
} = {}) {
  if (![now, setTimer, clearTimer].every(value => typeof value === 'function'))
    throw new TypeError('Invalid incoming-body clock');
  return async function readIncomingBytes(stream, maxBytes) {
    let reader, timer, buffer, interruptRead;
    let pendingRead = false, terminal = false, releaseAttempted = false, readerReleased = false;
    let expired = false, size = 0, emptyChunks = 0;
    const release = () => {
      if (!reader || pendingRead || releaseAttempted) return;
      releaseAttempted = true;
      try { reader.releaseLock(); readerReleased = true; }
      catch { /* An attempted release is not evidence of native cleanup. */ }
    };
    const stop = () => {
      terminal = true;
      if (timer !== undefined) { clearTimer(timer); timer = undefined; }
      buffer = undefined;
      release();
    };
    const fail = reason => {
      stop();
      throw new IncomingBodyError(reason, {pendingRead, releaseAttempted, readerReleased,
        unreadBody: 'runtime_owned_unconfirmed'});
    };
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 200000) fail('invalid_cap');
    if (!stream) return new Uint8Array();
    try {
      const deadline = now() + BODY_READ_MS;
      timer = setTimer(() => {
        expired = true;
        stop();
        interruptRead?.({kind: 'deadline'});
        interruptRead = undefined;
      }, BODY_READ_MS);
      try { reader = stream.getReader(); } catch { fail('reader_unavailable'); }
      buffer = new Uint8Array(maxBytes);
      for (;;) {
        if (expired || now() >= deadline) fail('deadline');
        pendingRead = true;
        let reading;
        try { reading = reader.read(); }
        catch { pendingRead = false; fail('read_failed'); }
        // Observe both outcomes immediately. This continuation never reads or
        // consumes data: after termination its only effect is one caught release.
        const observed = Promise.resolve(reading).then(part => {
          pendingRead = false;
          if (terminal) release();
          return {kind: 'part', part};
        }, () => {
          pendingRead = false;
          if (terminal) release();
          return {kind: 'read_failed'};
        });
        // Only the current read subscribes to the deadline. Repeated races on
        // one unresolved timeout promise would retain one reaction per chunk.
        const outcome = await new Promise(resolve => {
          interruptRead = resolve;
          observed.then(resolve);
        });
        interruptRead = undefined;
        if (expired || now() >= deadline || outcome.kind === 'deadline') fail('deadline');
        if (outcome.kind === 'read_failed') fail('read_failed');
        const part = outcome.part;
        if (!part || typeof part.done !== 'boolean') fail('invalid_chunk');
        if (part.done) {
          const result = buffer.slice(0, size);
          stop();
          if (!readerReleased) fail('release_failed');
          return result;
        }
        const value = part.value;
        if (!(value instanceof Uint8Array)) fail('invalid_chunk');
        if (value.byteLength > maxBytes - size) fail('max_bytes');
        if (value.byteLength === 0) {
          if (++emptyChunks > MAX_EMPTY_CHUNKS) fail('empty_chunk_limit');
        } else {
          buffer.set(value, size);
          size += value.byteLength;
        }
      }
    } catch (error) {
      if (error instanceof IncomingBodyError) throw error;
      fail('read_failed');
    }
  };
}

export const readIncomingBytes = createIncomingBodyReader();
