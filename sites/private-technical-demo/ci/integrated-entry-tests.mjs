import test from 'node:test';
import assert from 'node:assert/strict';
import demo, {createDemoWorker, createMediaReadAccess, SIGNED_OUT_PAGE} from '../worker/index.js';

const get = (path, signedIn = false) => new Request('https://fixture.invalid' + path, {
  headers: {Accept: 'text/html', ...(signedIn ? {'oai-authenticated-user-id': 'fictional-owner'} : {})},
});

test('sign-in page is limited to the anonymous root and no service is constructed before identity', async () => {
  const calls = [];
  const factory = () => { calls.push('service'); throw Error('unexpected'); };
  const worker = createDemoWorker({
    ownerRequestServiceFactory: factory, teamRequestServiceFactory: factory, teamOwnerPackageServiceFactory: factory,
    mediaComparisonServiceFactory: factory, ownerMediaAttachmentServiceFactory: factory,
  });
  const result = await worker.fetch(get('/'), {});
  assert.equal(result.status, 401);
  assert.equal(await result.text(), SIGNED_OUT_PAGE);
  assert.doesNotMatch(SIGNED_OUT_PAGE, /<script|Interface revision/);
  for (const route of ['/onboarding','/api/owner-setup','/team/package','/team/request','/api/owner-media-attachment',
    '/api/media-comparison?session=fixture&version=1','/media/compare?session=fixture&version=1']) {
    const reply = await worker.fetch(get(route), {});
    assert.equal(reply.status, 401, route);
    assert.equal((await reply.json()).error, 'sign_in_required');
  }
  assert.deepEqual(calls, []);
});

test('signed-in root still identifies the interface and exposes sign-out while denied Owner routes stay closed', async () => {
  assert.equal(typeof createMediaReadAccess, 'function');
  const page = await demo.fetch(get('/', true), {});
  assert.equal(page.status, 200);
  const body = await page.text();
  assert.match(body, /Interface revision: <code>sha256:[a-f0-9]{12}/);
  assert.ok(body.includes('href="/signout-with-chatgpt?return_to=%2F"'));
  assert.equal((await demo.fetch(get('/onboarding', true), {})).status, 200);
  assert.equal((await demo.fetch(get('/api/owner-setup', true), {})).status, 403);
});
