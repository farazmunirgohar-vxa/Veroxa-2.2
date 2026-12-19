import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpenAIDraftProvider } from '../../product-os/ai/openai-draft-provider.mjs';
import { checkPlan } from '../../scripts/check.mjs';

// Entirely fictional input. APPROVED models a fixture state, never production approval.
const request = () => ({ schema: 'VEROXA_DRAFT_REQUEST/v1', tenantId: 'synthetic.tenant',
  requestId: 'synthetic.request', inputRevision: 1,
  provenance: { sourceId: 'synthetic.snapshot', sourceRevision: 3, sourceDigest: 'a'.repeat(64) },
  facts: [{ claimId: 'fixture.claim', text: 'The fictional sample is served warm.',
    authority: 'APPROVED', approvalRef: 'synthetic.approval' }], brief: 'Draft a short caption.' });
const response = (value, content) => ({ status: 'completed', error: null,
  output: [{ type: 'message', role: 'assistant', status: 'completed', content: content ??
    [{ type: 'output_text', text: JSON.stringify(value) }] }] });
const payload = descriptor => {
  const input = JSON.parse(descriptor.body.input[0].content[0].text);
  return { binding: input.binding, draft: 'A warm fictional sample.', claimIds: ['fixture.claim'] };
};
const provider = (transport, options = {}) => createOpenAIDraftProvider({ model: 'synthetic-model', transport, ...options });
function untrusted(value) {
  assert.equal(value.schema, 'VEROXA_DRAFT_RESULT/v1');
  assert.equal(value.trust, 'UNTRUSTED'); assert.equal(value.requiresReview, true);
  assert.equal(value.grounding, 'NOT_VERIFIED'); assert.equal(value.factAuthority, 'CALLER_ASSERTED_ONLY');
}
function error(value, code) {
  untrusted(value); assert.equal(value.status, 'ERROR'); assert.equal(value.code, code);
  assert.equal(Object.hasOwn(value, 'draft'), false);
}

test('one fake Responses request returns a bound untrusted draft', async () => {
  let calls = 0;
  const result = await provider(descriptor => {
    calls++; assert.equal(descriptor.method, 'POST'); assert.equal(descriptor.path, '/v1/responses');
    assert.equal(descriptor.body.model, 'synthetic-model'); assert.equal(descriptor.body.store, false);
    assert.equal(descriptor.body.stream, false); assert.equal(descriptor.body.max_output_tokens, 1_500);
    assert.deepEqual(descriptor.body.tools, []); assert.equal(descriptor.signal.aborted, false);
    assert.equal(descriptor.body.text.format.type, 'json_schema');
    assert.equal(descriptor.body.text.format.strict, true);
    assert.equal(descriptor.body.text.format.schema.additionalProperties, false);
    return response(payload(descriptor));
  }).draft(request());
  untrusted(result); assert.equal(result.status, 'DRAFT'); assert.equal(calls, 1);
  assert.equal(result.binding.inputRevision, 1); assert.equal(result.binding.provenance.sourceRevision, 3);
  assert.match(result.binding.inputDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.claimIds, ['fixture.claim']);
});

test('configuration requires an explicit model, injected transport and finite bounded timeout', () => {
  for (const options of [{}, { model: '' }, { model: 'synthetic-model' },
    { model: 'synthetic-model', transport: () => {}, timeoutMs: 0 },
    { model: 'synthetic-model', transport: () => {}, timeoutMs: 30_001 },
    { model: 'synthetic-model', transport: () => {}, timeoutMs: 1.5 },
    { model: 'synthetic-model', transport: () => {}, timeoutMs: NaN }]) {
    assert.throws(() => createOpenAIDraftProvider(options), /configuration/);
  }
});

test('UNCONFIRMED Owner submissions cannot supply authoritative draft facts', async () => {
  let calls = 0; const input = request(); input.facts[0].authority = 'UNCONFIRMED';
  const result = await provider(() => calls++).draft(input);
  error(result, 'INVALID_INPUT'); assert.equal(result.binding, null); assert.equal(calls, 0);
  assert.equal(input.facts[0].authority, 'UNCONFIRMED');
});

test('missing, malformed, excessive, duplicate and extra input fields fail before transport', async () => {
  const samples = [null, [], {}, { ...request(), inputRevision: 0 }, { ...request(), inputRevision: Infinity },
    { ...request(), extra: true }, { ...request(), tenantId: '' }, { ...request(), brief: 'x'.repeat(2_001) },
    { ...request(), facts: [] }, { ...request(), facts: Array.from({ length: 21 }, () => request().facts[0]) },
    { ...request(), facts: [request().facts[0], request().facts[0]] },
    { ...request(), provenance: { ...request().provenance, sourceDigest: 'bad' } },
    { ...request(), provenance: { ...request().provenance, sourceRevision: 1.2 } }];
  let calls = 0;
  for (const input of samples) error(await provider(() => calls++).draft(input), 'INVALID_INPUT');
  assert.equal(calls, 0);
});

test('input accessors are rejected without executing getter code', async () => {
  let reads = 0; const input = request();
  Object.defineProperty(input, 'brief', { get() { reads++; return 'brief'; }, enumerable: true });
  error(await provider(() => assert.fail('unexpected transport')).draft(input), 'INVALID_INPUT');
  assert.equal(reads, 0);
});

test('complete input snapshot binds brief/fact changes and is independent of object key order', async () => {
  const run = input => provider(descriptor => response(payload(descriptor))).draft(input);
  const a = request(); const b = Object.fromEntries(Object.entries(a).reverse());
  const first = await run(a); assert.equal((await run(b)).binding.inputDigest, first.binding.inputDigest);
  a.facts[0].text = 'Changed synthetic fact.';
  assert.notEqual((await run(a)).binding.inputDigest, first.binding.inputDigest);
  const c = request(); c.brief = 'A different fictional instruction.';
  assert.notEqual((await run(c)).binding.inputDigest, first.binding.inputDigest);
});

test('caller mutations after dispatch cannot change bound request, facts or revision', async () => {
  const input = request(); let release; let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const pending = provider(descriptor => {
    const value = payload(descriptor); entered();
    return new Promise(resolve => { release = () => resolve(response(value)); });
  }).draft(input);
  await started;
  input.tenantId = 'changed.tenant'; input.inputRevision = 2;
  input.provenance.sourceRevision = 9; input.facts[0].text = 'Changed after dispatch.';
  release(); const result = await pending;
  assert.equal(result.status, 'DRAFT'); assert.equal(result.binding.tenantId, 'synthetic.tenant');
  assert.equal(result.binding.inputRevision, 1); assert.equal(result.binding.provenance.sourceRevision, 3);
});

for (const field of ['tenantId', 'requestId', 'inputRevision', 'inputDigest', 'sourceId', 'sourceRevision', 'sourceDigest']) {
  test(`returned ${field} mismatch rejects a plausible draft`, async () => {
    const result = await provider(descriptor => {
      const value = payload(descriptor);
      if (field.startsWith('source')) value.binding.provenance[field] = field === 'sourceRevision' ? 4 : 'different';
      else value.binding[field] = field === 'inputRevision' ? 2 : 'different';
      return response(value);
    }).draft(request());
    error(result, 'PROVENANCE_MISMATCH'); assert.equal(result.binding.tenantId, 'synthetic.tenant');
  });
}

test('unknown claim references and missing provenance fail closed', async () => {
  for (const transform of [value => { value.claimIds = ['foreign.claim']; }, value => { delete value.binding.provenance; }]) {
    error(await provider(descriptor => { const value = payload(descriptor); transform(value); return response(value); }).draft(request()), 'PROVENANCE_MISMATCH');
  }
});

test('duplicate claims, invalid JSON, unexpected properties and empty draft are malformed', async () => {
  for (const transform of [value => { value.claimIds = ['fixture.claim', 'fixture.claim']; },
    value => { value.extra = 'not allowed'; }, value => { value.draft = ''; },
    value => { value.draft = 'x'.repeat(4_001); }]) {
    error(await provider(descriptor => { const value = payload(descriptor); transform(value); return response(value); }).draft(request()), 'MALFORMED_OUTPUT');
  }
  error(await provider(() => response(null, [{ type: 'output_text', text: '{invalid' }])).draft(request()), 'MALFORMED_OUTPUT');
});

test('refusal is explicit and never returned as a usable draft', async () => {
  error(await provider(() => response(null, [{ type: 'refusal', refusal: 'Synthetic refusal.' }])).draft(request()), 'REFUSAL');
});

test('incomplete response is separate from malformed output', async () => {
  error(await provider(() => ({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })).draft(request()), 'INCOMPLETE_OUTPUT');
});

test('missing, oversized, multiple, tool and noncompleted outputs are rejected', async () => {
  const normal = response({});
  for (const value of [undefined, null, {}, { status: 'failed', error: { code: 'synthetic' } },
    { ...normal, output_text: 'SDK convenience only', output: [] },
    { ...normal, output: [normal.output[0], normal.output[0]] },
    { ...normal, output: [{ type: 'function_call', name: 'not allowed' }] },
    { ...normal, output: [{ ...normal.output[0], status: 'in_progress' }] },
    { ...normal, oversized: 'x'.repeat(65_537) }]) {
    error(await provider(() => value).draft(request()), 'MALFORMED_OUTPUT');
  }
});

test('reasoning metadata may precede the single completed message', async () => {
  const result = await provider(descriptor => {
    const value = response(payload(descriptor)); value.output.unshift({ type: 'reasoning', summary: [] }); return value;
  }).draft(request());
  assert.equal(result.status, 'DRAFT');
});

test('sync and async transport errors are bounded, redacted and never retried', async () => {
  for (const asyncError of [false, true]) {
    let calls = 0;
    const result = await provider(() => {
      calls++; if (asyncError) return Promise.reject(new Error('synthetic private error detail'));
      throw new Error('synthetic private error detail');
    }).draft(request());
    error(result, 'TRANSPORT_ERROR'); assert.equal(calls, 1);
    assert.doesNotMatch(JSON.stringify(result), /private error detail/);
  }
});

test('timeout requests abort once and ignores a late successful fake response', async () => {
  let calls = 0; let signal; let finish; let descriptor;
  const result = await provider(value => {
    calls++; descriptor = value; signal = value.signal;
    return new Promise(resolve => { finish = resolve; });
  }, { timeoutMs: 5 }).draft(request());
  error(result, 'TIMEOUT'); assert.equal(signal.aborted, true); assert.equal(calls, 1);
  const frozenResult = JSON.stringify(result); finish(response(payload(descriptor)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(JSON.stringify(result), frozenResult); assert.equal(calls, 1);
});

test('claim references do not establish factual grounding, even for unsupported prose', async () => {
  const result = await provider(descriptor => {
    const value = payload(descriptor); value.draft = 'An unsupported fictional claim.'; return response(value);
  }).draft(request());
  assert.equal(result.status, 'DRAFT'); untrusted(result);
});

test('new unit suite is registered only in the root stage; reading plans executes nothing', () => {
  for (const mode of ['fast', 'full']) {
    const plan = checkPlan(mode);
    assert.equal(plan[0].args.filter(arg => arg === 'ci/ai/openai-draft-provider-tests.mjs').length, 1);
    assert.equal(plan.slice(1).some(step => step.args.includes('ci/ai/openai-draft-provider-tests.mjs')), false);
  }
});
