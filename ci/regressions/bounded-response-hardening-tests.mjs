import assert from 'node:assert/strict';
import test from 'node:test';
import { readBoundedResponseBytes, readBoundedResponseText } from '../../product-os/transport/bounded-response.mjs';

const options = { maxBytes: 8, errorMessage: 'bounded' };

test('invalid limits and missing body fail closed', async () => {
  for (const change of [{maxBytes:0},{maxBytes:NaN},{maxBytes:1.5},{minBytes:-1},{minBytes:9}]) {
    await assert.rejects(readBoundedResponseBytes(new Response('a'), {...options,...change}), /^Error: bounded$/);
  }
  await assert.rejects(readBoundedResponseBytes(new Response(null), options), /^Error: bounded$/);
});

test('non-decimal Content-Length syntax is rejected', async () => {
  for (const length of ['+1','1.0','1e0','0x1','1, 1','-1','no','9007199254740992']) {
    await assert.rejects(readBoundedResponseBytes(new Response('a', {headers:{'Content-Length':length}}), options), /^Error: bounded$/);
  }
});

test('empty body, minimum size and exact upper bound are enforced', async () => {
  assert.deepEqual(await readBoundedResponseBytes(new Response(''), options), new Uint8Array());
  await assert.rejects(readBoundedResponseBytes(new Response(''), {...options,minBytes:1}), /^Error: bounded$/);
  assert.equal(await readBoundedResponseText(new Response('12345678'), options), '12345678');
  await assert.rejects(readBoundedResponseBytes(new Response('123456789'), options), /^Error: bounded$/);
});

test('locked or failed streams do not leak their underlying error', async () => {
  const response = new Response('a');
  const lock = response.body.getReader();
  await assert.rejects(readBoundedResponseBytes(response, options), /^Error: bounded$/);
  lock.releaseLock();
  const failed = new Response(new ReadableStream({start(c){c.error(new Error('private-upstream-detail'));}}));
  await assert.rejects(readBoundedResponseBytes(failed, options), /^Error: bounded$/);
  assert.equal(failed.body.locked, false);
});

test('invalid stream chunk is cancelled and its reader released', async () => {
  let cancelled;
  const response = new Response(new ReadableStream({pull(c){c.enqueue('not bytes');},cancel(reason){cancelled=reason;}}));
  await assert.rejects(readBoundedResponseBytes(response, options), /^Error: bounded$/);
  assert.equal(cancelled,'response_invalid');
  assert.equal(response.body.locked,false);
});

test('retained chunks cannot be changed by a producer reusing its buffer', async () => {
  const shared = Uint8Array.of(1,2); let pulls = 0;
  const response = new Response(new ReadableStream({pull(c){
    if (pulls++ === 0) c.enqueue(shared);
    else { shared.fill(9); c.enqueue(Uint8Array.of(3)); c.close(); }
  }}, {highWaterMark:0}));
  assert.deepEqual(await readBoundedResponseBytes(response, options), Uint8Array.of(1,2,3));
});

test('UTF-8 code points may straddle stream chunks', async () => {
  const response = new Response(new ReadableStream({start(c){c.enqueue(Uint8Array.of(0xe2));c.enqueue(Uint8Array.of(0x82,0xac));c.close();}}));
  assert.equal(await readBoundedResponseText(response, options),'€');
});

test('Buffer chunks are copied rather than retaining Buffer.slice aliases', async () => {
  const shared = Buffer.from([1,2]); let pulls = 0;
  const response = new Response(new ReadableStream({pull(c){
    if (pulls++ === 0) c.enqueue(shared);
    else { shared.fill(9); c.enqueue(Uint8Array.of(3)); c.close(); }
  }}, {highWaterMark:0}));
  assert.deepEqual(await readBoundedResponseBytes(response, options), Uint8Array.of(1,2,3));
});

test('compressed bodies still enforce the decoded stream cap', async () => {
  await assert.rejects(readBoundedResponseBytes(new Response('123456789', {headers:{'content-length':'2','content-encoding':'gzip'}}), options), /^Error: bounded$/);
});
