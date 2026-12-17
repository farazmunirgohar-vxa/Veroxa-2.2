// End-to-end entry path against the BUILT Worker in local workerd, driven the
// way a person drives it: open the page signed out, sign in, upload, review,
// decide, preview. Nothing here calls Worker internals or injects identity.
// Requires `npm run build`. Uses its own throwaway local state directory.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const built=existsSync(path.join(root,'dist/server/wrangler.json'));
// Locally a missing build skips with a message; in CI it is a failure, never a silent skip.
if(!built&&process.env.CI)throw Error('entry-path tests need a build: run `npm run build` first.');
if(!built)console.error('entry-path tests need a build: run `npm run build` first.');
const state=mkdtempSync(path.join(os.tmpdir(),'veroxa-entry-path-'));
const env={...process.env,SITES_LOCAL_STATE:state};
let child,origin,cookie='';

const freePort=()=>new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port))})});
async function launch(...extra){
 const port=await freePort();origin='http://127.0.0.1:'+port;
 child=spawn(process.execPath,['scripts/start-local.mjs','--port',String(port),...extra],{cwd:root,env,stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let seen='';const timer=setTimeout(()=>reject(Error('start timeout\n'+seen)),90000);
  const output=chunk=>{seen+=chunk;if(seen.includes('Ready on '+origin)){clearTimeout(timer);resolve()}};
  child.stdout.on('data',output);child.stderr.on('data',output);child.once('exit',code=>{clearTimeout(timer);reject(Error('start exited '+code+'\n'+seen))})});
}
async function halt(){
 if(!child||child.exitCode!==null)return;
 await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM')});
}
// A browser-like client: sends the sign-in cookie it was given and nothing else.
async function call(pathname,{method='GET',body,type,op,accept,headers={},signedIn=true}={}){
 return fetch(origin+pathname,{method,body,redirect:'manual',headers:{
  ...(signedIn&&cookie?{Cookie:cookie}:{}),...(accept?{Accept:accept}:{}),
  ...(method==='POST'?{Origin:origin,'X-Demo-Intent':'synthetic-demo'}:{}),
  ...(type?{'Content-Type':type}:{}),...(op?{'X-Demo-Operation':op}:{}),...headers}});
}
async function ok(pathname,options){const response=await call(pathname,options),data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;}
async function signIn(){
 const response=await call('/signin-with-chatgpt?return_to=%2F',{signedIn:false});
 assert.equal(response.status,302);assert.equal(response.headers.get('location'),'/');
 cookie=response.headers.get('set-cookie').split(';')[0];assert.ok(cookie.includes('='));
}

test.after(async()=>{await halt();rmSync(state,{recursive:true,force:true})});

test('signed-out visitor gets a page with a sign-in action; the API stays 401',{skip:!built},async()=>{
 await launch('--skip-db-setup');
 const page=await call('/',{accept:'text/html,application/xhtml+xml',signedIn:false});
 assert.equal(page.status,401);assert.match(page.headers.get('content-type'),/^text\/html/);
 const html=await page.text();
 assert.match(html,/href="\/signin-with-chatgpt\?return_to=%2F"/);assert.match(html,/not signed in/i);
 assert.doesNotMatch(html,/<script/i);
 assert.match(page.headers.get('content-security-policy'),/default-src 'none'/);
 for(const target of ['/','/api/sessions','/api/review?session=session.unknown']){
  const response=await call(target,{signedIn:false});
  assert.equal(response.status,401);assert.deepEqual(await response.json(),{error:'sign_in_required',synthetic:true});
 }
});

test('an identity header supplied by the client is not trusted',{skip:!built},async()=>{
 const response=await call('/api/sessions',{signedIn:false,headers:{'oai-authenticated-user-id':'attacker'}});
 assert.equal(response.status,401);
});

test('sign-in works on the built Worker and returns to the demo',{skip:!built},async()=>{
 await signIn();
 const page=await call('/',{accept:'text/html'});
 assert.equal(page.status,200);const html=await page.text();
 assert.match(html,/Follow the bytes/);assert.match(html,/href="\/signout-with-chatgpt\?return_to=%2F"/);
});

test('an un-set-up database is reported as such, not as a generic failure',{skip:!built},async()=>{
 const response=await call('/api/sessions');
 assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'database_not_initialised',synthetic:true});
});

test('the documented start path sets up an empty database and the whole flow works',{skip:!built},async()=>{
 await halt();await launch(); // default start: applies migrations to the empty state first
 assert.deepEqual(await ok('/api/sessions'),{sessions:[],synthetic:true});
 // Byte-only sample: upload, review, technical decision.
 let bytes=await (await call('/api/sample?sample=sample.one')).arrayBuffer();assert.equal(bytes.byteLength,18);
 const uploaded=await ok('/api/upload?sample=sample.one',{method:'POST',body:bytes,type:'application/octet-stream',op:'entry.upload.'+crypto.randomUUID()});
 let view=await ok('/api/review?session='+uploaded.binding.session_id);assert.equal(view.current_eligibility.state,'VERIFIED');
 const decision=await ok('/api/decision',{method:'POST',type:'application/json',body:JSON.stringify({binding:uploaded.binding,expected_verification_attempt:1,
  expected_decision_version:0,operation_id:'entry.decision.'+crypto.randomUUID(),decision:'APPROVE_TECHNICAL',reason:'Synthetic bytes match the fixture'})});
 assert.equal(decision.technical_status,'TECHNICALLY_APPROVED');
 view=await ok('/api/review?session='+uploaded.binding.session_id);assert.equal(view.history.length,1);assert.equal(view.publication_approval,'NOT_GRANTED');
 // Image sample: upload and preview.
 const {IMAGE_FIXTURES}=await import('../worker/synthetic-image-fixtures.mjs');const image=IMAGE_FIXTURES[0];
 bytes=await (await call('/api/sample?sample='+image.id)).arrayBuffer();assert.equal(bytes.byteLength,image.byte_length);
 const picture=await ok('/api/upload?sample='+image.id,{method:'POST',body:bytes,type:'application/octet-stream',op:'entry.upload.'+crypto.randomUUID()});
 const created=await ok('/api/preview',{method:'POST',type:'application/json',body:JSON.stringify({binding:picture.binding,operation_id:'entry.preview.'+crypto.randomUUID(),expected_preview_version:0})});
 const preview=await call('/api/preview?session='+picture.binding.session_id);
 assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type'),'image/png');
 const png=new Uint8Array(await preview.arrayBuffer());assert.deepEqual([...png.slice(0,4)],[0x89,0x50,0x4e,0x47]);assert.ok(created.width>0);
 assert.equal((await ok('/api/sessions')).sessions.length,2);
 // Sign out ends access.
 const out=await call('/signout-with-chatgpt?return_to=%2F');assert.equal(out.status,302);
 cookie=out.headers.get('set-cookie').split(';')[0];
 assert.equal((await call('/api/sessions')).status,401);
});

test('the built output contains no local sign-in stand-in',{skip:!built},()=>{
 const markers=['__sites_local_auth','local_seedy','seedy@sites.test'];
 const walk=dir=>readdirSync(dir).flatMap(name=>{const file=path.join(dir,name);return statSync(file).isDirectory()?walk(file):[file]});
 const files=walk(path.join(root,'dist')).filter(file=>/\.(m?js|json|html|css|map)$/.test(file));
 assert.ok(files.length>5);
 for(const file of files){const text=readFileSync(file,'utf8');for(const marker of markers)assert.ok(!text.includes(marker),marker+' found in '+path.relative(root,file));}
});

test('database setup is repeatable',{skip:!built},()=>{
 const again=spawnSync(process.execPath,['scripts/db-setup.mjs'],{cwd:root,env,encoding:'utf8'});
 assert.equal(again.status,0,again.stderr);assert.match(again.stdout,/up to date/);
});
