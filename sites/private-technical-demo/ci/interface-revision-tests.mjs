import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import demo, {PAGE} from '../worker/index.js';

const digest=value=>createHash('sha256').update(value,'utf8').digest('hex');
const request=()=>new Request('https://synthetic.example/',{headers:{'oai-authenticated-user-id':'synthetic-revision-reader'}});

test('served interface marker matches the exact template SHA-256',async()=>{
 const response=await demo.fetch(request(),{});assert.equal(response.status,200);
 const html=await response.text(),revision=digest(PAGE);
 assert.match(html,new RegExp(`<summary>Interface revision: <code>sha256:${revision.slice(0,12)}</code></summary>`));
 assert.ok(html.includes(`Interface template SHA-256: <code>${revision}</code>`));
 assert.doesNotMatch(html,/__INTERFACE_SHORT__|__INTERFACE_FULL__|__NONCE__/);
 assert.equal(html.indexOf('Interface revision:')<html.indexOf('<h1>'),true);
});
test('marker survives repeat reads while request nonces remain distinct',async()=>{
 const first=await demo.fetch(request(),{}),second=await demo.fetch(request(),{});
 const a=await first.text(),b=await second.text();
 assert.notEqual(first.headers.get('Content-Security-Policy'),second.headers.get('Content-Security-Policy'));
 assert.equal(a.match(/<details class="revision">[\s\S]*?<\/details>/)[0],b.match(/<details class="revision">[\s\S]*?<\/details>/)[0]);
 assert.equal(first.headers.get('Cache-Control'),'private, no-store');
});
test('full revision is keyboard-discoverable text; explanatory steps stay a list',()=>{
 assert.match(PAGE,/<details class="revision"><summary>Interface revision:/);
 assert.match(PAGE,/<p>Interface template SHA-256: <code>__INTERFACE_FULL__<\/code><\/p><\/details>/);
 assert.match(PAGE,/\.revision\{[^}]*overflow-wrap:anywhere/);
 assert.match(PAGE,/What happens after upload \(explanatory steps\):/);
 const list=PAGE.match(/<ol class="flow" aria-describedby="flowHelp">([\s\S]*?)<\/ol>/)[1];
 assert.equal((list.match(/<li>/g)||[]).length,4);assert.doesNotMatch(list,/<button|<a |onclick|tabindex/);
});
test('template changes affect identity; marker does not bypass identity or introduce reloads',async()=>{
 assert.notEqual(digest(PAGE),digest(PAGE.replace('Follow the bytes.','Changed synthetic heading.')));
 assert.notEqual(digest(PAGE),digest(PAGE.replace('list().then','/* synthetic client change */list().then')));
 assert.equal((await demo.fetch(new Request('https://synthetic.example/'),{})).status,401);
 assert.doesNotMatch(PAGE,/location\.reload|http-equiv=["']refresh|serviceWorker/);
});

// A build can transform functions interpolated into PAGE. Verify the actual served
// template independently instead of assuming its digest equals direct-source PAGE.
test('served template identity is reconstructible without source/build equivalence assumptions',async()=>{
 const response=await demo.fetch(request(),{}),html=await response.text();
 const full=html.match(/Interface template SHA-256: <code>([a-f0-9]{64})<\/code>/)[1];
 const template=html.replace(`sha256:${full.slice(0,12)}`,'sha256:__INTERFACE_SHORT__').replace(full,'__INTERFACE_FULL__').replace(/<script nonce="[^"]+">/,'<script nonce="__NONCE__">');
 assert.equal(digest(template),full);
 assert.notEqual(digest(template.replace('Follow the bytes.','Different interface.')),full);
});
