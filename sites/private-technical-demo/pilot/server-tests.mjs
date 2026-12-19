import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {createServer,get} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import {localAuthMiddleware} from '../build/local-auth.mjs';
import {createPilot} from './server.mjs';

const profile = {name:'Fictional Café',website:'https://fictional.example',contact:'Rae',
  email:'rae@fictional.example',identity:'A fictional bistro.',voice:'Warm and friendly.',confirmed:true};

async function fixture(t,state,listenPort = 0) {
  const auth = localAuthMiddleware({secure:false});
  let pilot,token;
  const server = createServer((req,res) => {
    // No pooled socket may survive a same-port stop and start.
    res.setHeader('Connection','close');
    auth(req,res,() => pilot(req,res));
  });
  await new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(listenPort,'127.0.0.1',resolve);
  });
  const port = server.address().port, origin = 'http://127.0.0.1:' + port;
  async function close() {
    if (!server.listening) return;
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    pilot?.close();
  }
  t.after(close);
  // Capture the disposable invitation without writing it to the test output.
  const log = t.mock.method(console,'log',line => { token = line.split('/pilot#team=')[1]; });
  const ci = process.env.CI;
  try {
    delete process.env.CI;
    pilot = createPilot({state,port});
  } finally {
    if (ci !== undefined) process.env.CI = ci;
    log.mock.restore();
  }
  assert.ok(token);
  const signedIn = await fetch(origin + '/signin-with-chatgpt?return_to=%2Fpilot',{redirect:'manual'});
  const owner = signedIn.headers.get('set-cookie').split(';')[0];
  function call(route,data,headers = {}) {
    const post = data !== undefined;
    return fetch(origin + '/pilot' + route,{method:post ? 'POST' : 'GET',redirect:'manual',
      headers:{Cookie:owner,...(post ? {Origin:origin,'X-Pilot-Intent':'synthetic','Content-Type':'application/json'} : {}),...headers},
      body:post ? (Buffer.isBuffer(data) ? data : JSON.stringify(data)) : undefined});
  }
  return {call,owner,token,port,close};
}

test('a stale Team cookie on the same port never silently becomes an Owner session', async t => {
  const state = mkdtempSync(join(tmpdir(),'local-restaurant-restart-'));
  try {
    const initial = await fixture(t,state);
    const {owner,port} = initial;
    const exchange = await initial.call('/team',{token:initial.token});
    const teamCookie = exchange.headers.get('set-cookie').split(';')[0];
    const teamName = teamCookie.split('=')[0];
    const asTeam = {Cookie:owner + '; ' + teamCookie};
    assert.equal((await (await initial.call('/state',undefined,asTeam)).json()).role,'team');
    for (const value of [teamName,teamName + '=',teamName + ' =wrong',teamName + '=invalid',teamCookie + '; ' + teamCookie]) {
      const denied = await initial.call('/state',undefined,{Cookie:owner + '; ' + value});
      assert.equal(denied.status,403);
      assert.ok(denied.headers.getSetCookie().some(c => c.startsWith(teamName + '=;') && c.includes('Max-Age=0')));
    }
    await initial.close();
    const restarted = await fixture(t,state,port);
    assert.equal(restarted.port,port);
    const denied = await restarted.call('/state',undefined,asTeam);
    assert.equal(denied.status,403);
    assert.deepEqual(Object.keys(await denied.json()),['error']);
    const [expired,block] = denied.headers.getSetCookie();
    assert.ok(expired.startsWith(teamName + '=;') && expired.includes('Max-Age=0') && expired.includes('Path=/pilot'));
    const blocked = {Cookie:owner + '; ' + block.split(';')[0]};
    for (const context of [asTeam,blocked]) {
      assert.equal((await restarted.call('/profile',{profile,revision:0},context)).status,403);
      assert.equal((await restarted.call('/state',undefined,context)).status,403);
    }
    const independent = await (await restarted.call('/state',undefined,{Cookie:owner})).json();
    assert.equal(independent.role,'owner');
    assert.equal(independent.revision,0);
    assert.equal((await restarted.call('',undefined,blocked)).status,403);
    const reentry = await new Promise((resolve,reject) => {
      get('http://127.0.0.1:' + port + '/pilot',{headers:{...blocked,'Sec-Fetch-Mode':'navigate'}},
        response => { response.resume(); resolve(response); }).on('error',reject);
    });
    assert.equal(reentry.statusCode,200);
    assert.ok(reentry.headers['set-cookie'][0].includes('Max-Age=0'));
    assert.equal((await restarted.call('/team',{token:initial.token},blocked)).status,403);
    const fresh = await restarted.call('/team',{token:restarted.token},blocked);
    assert.equal(fresh.status,200);
    assert.equal((await fresh.json()).role,'team');
    assert.ok(fresh.headers.getSetCookie().some(c => c.startsWith(teamName + '=') && !c.includes('Max-Age=0')));
  } finally {
    t.after(() => rmSync(state,{recursive:true,force:true}));
  }
});

test('independent local handlers preserve revisions, photo privacy and Team isolation', async t => {
  const state = mkdtempSync(join(tmpdir(),'local-restaurant-'));
  try {
    const {call,owner,token} = await fixture(t,state);
    const other = await fixture(t,state);
    const anonymous = {Cookie:'','oai-authenticated-user-id':'untrusted'};
    assert.equal((await call('',undefined,anonymous)).status,302);
    assert.equal((await call('/state',undefined,anonymous)).status,401);
    assert.equal((await call('/profile',{profile,revision:0},{Origin:'https://other.invalid'})).status,403);
    assert.equal((await call('/profile',{profile,revision:0},{'X-Pilot-Intent':''})).status,403);
    assert.equal((await call('/profile',{profile:{...profile,voice:'a'.repeat(1001)},revision:0})).status,400);
    const race = await Promise.all([call,other.call].map(send => send('/profile',{profile,revision:0})));
    assert.deepEqual(race.map(response => response.status).sort(),[200,409]);
    const png = await sharp({create:{width:32,height:24,channels:3,background:'#2875ad'}})
      .withMetadata().png().toBuffer();
    assert.ok((await sharp(png).metadata()).exif);
    const headers = {'X-Pilot-Revision':'1','Content-Type':'image/png'};
    assert.equal((await call('/photo',png,{...headers,'Content-Type':'image/webp'})).status,422);
    assert.equal((await call('/photo',png.subarray(0,20),headers)).status,422);
    assert.equal((await call('/photo',Buffer.alloc(5*1024*1024+1),headers)).status,413);
    const uploaded = await (await call('/photo',png,headers)).json();
    assert.equal(uploaded.photo.sha256,createHash('sha256').update(png).digest('hex'));
    assert.equal(uploaded.revision,2);
    const preview = Buffer.from(await (await other.call('/photo')).arrayBuffer());
    const metadata = await sharp(preview).metadata();
    assert.equal(metadata.format,'jpeg');
    assert.equal(metadata.exif,undefined);
    assert.equal(metadata.icc,undefined);
    assert.equal((await call('/prepare',{revision:2})).status,200);
    assert.equal((await call('/package')).status,409);
    const approve = {decision:'approve',feedback:'Looks good.',revision:3};
    assert.equal((await call('/review',approve,{'X-Team-Role':'team'})).status,403);
    const exchange = await call('/team',{token});
    assert.equal(exchange.status,200);
    assert.equal((await call('/team',{token})).status,403);
    const cookie = exchange.headers.get('set-cookie');
    assert.ok(cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict') && cookie.includes('Path=/pilot'));
    const team = {Cookie:owner + '; ' + cookie.split(';')[0]};
    assert.equal((await other.call('/review',approve,team)).status,403);
    assert.equal((await call('/review',approve,{Cookie:cookie.split(';')[0]})).status,401);
    assert.equal((await call('/review',approve,team)).status,200);
    assert.equal((await call('/package',undefined,team)).status,403);
    const ready = await (await other.call('/package')).json();
    assert.equal(ready.publication,false);
    assert.deepEqual(Buffer.from(ready.asset.base64,'base64'),preview);
    assert.equal((await other.call('/profile',{profile:{...profile,name:'Edited'},revision:4})).status,200);
    assert.equal((await call('/package')).status,409);
    assert.equal((await call('/review',approve,team)).status,409);
    assert.equal((await (await call('/state')).json()).draft,null);
    let revision = 5;
    for (const format of ['jpeg','webp']) {
      const bytes = await sharp(png).toFormat(format).toBuffer();
      const replacement = await call('/photo',bytes,{'Content-Type':'image/' + format,'X-Pilot-Revision':String(revision)});
      assert.equal(replacement.status,200);
      const next = await replacement.json();
      assert.equal(next.photo.type,'image/' + format);
      assert.equal(next.revision,++revision);
    }
  } finally {
    t.after(() => rmSync(state,{recursive:true,force:true}));
  }
});
