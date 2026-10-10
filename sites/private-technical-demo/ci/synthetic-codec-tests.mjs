import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decode as decodePng} from 'fast-png';
import jpeg from 'jpeg-js';
import {IMAGE_FIXTURES} from '../worker/synthetic-image-fixtures.mjs';
import {decodePreview,fixtureBytes,sha256,auditPng,PREVIEW_RULES,PREVIEW_RULES_SHA256} from '../worker/synthetic-image-codec.mjs';

let checks=0;
assert.equal(await sha256(new TextEncoder().encode(JSON.stringify(PREVIEW_RULES))),PREVIEW_RULES_SHA256);checks++;
async function rejects(fn,pattern) { await assert.rejects(fn,pattern); checks++; }
// Test-only instrumentation is a private module copy. Production has no injection API.
const source=readFileSync(new URL('../worker/synthetic-image-codec.mjs',import.meta.url),'utf8');
const fixturesURL=new URL('../worker/synthetic-image-fixtures.mjs',import.meta.url).href;
let invocations=0;
globalThis.__veroxaCodecTestInvoke=()=>{invocations++;throw new Error('TEST_CODEC_REACHED');};
const instrumented=source.replace("import jpeg from 'jpeg-js';","const jpeg={decode:globalThis.__veroxaCodecTestInvoke};")
.replace("import { decode as decodePng, encode as encodePng } from 'fast-png';","const decodePng=globalThis.__veroxaCodecTestInvoke,encodePng=globalThis.__veroxaCodecTestInvoke;")
.replace("'./synthetic-image-fixtures.mjs'",JSON.stringify(fixturesURL));
const gated=await import(`data:text/javascript;base64,${Buffer.from(instrumented).toString('base64')}`);
for(const f of IMAGE_FIXTURES) {
  const bytes=fixtureBytes(f);assert.equal(await sha256(bytes),f.sha256);assert.equal(bytes.length,f.byte_length);checks+=2;
  const changed=bytes.slice(); changed[Math.floor(changed.length/2)]^=1;
  for(const [input,contract,pattern] of [[changed,f,/source hash/],[bytes.slice(1),f,/source length/],[bytes,{...f,id:'unknown'},/unknown fixture/],[bytes,{...f,media_type:'image/gif'},/unknown fixture/],[changed,{...f,sha256:await sha256(changed),hex:Buffer.from(changed).toString('hex')},/unknown fixture/]]) {
    await rejects(()=>gated.decodePreview(input,contract),pattern);assert.equal(invocations,0);checks++;
  }
}
await rejects(()=>gated.decodePreview(new Uint8Array(200001),IMAGE_FIXTURES[0]),/input bound/);
await rejects(()=>gated.decodePreview(fixtureBytes(IMAGE_FIXTURES[0]),IMAGE_FIXTURES[0]),/TEST_CODEC_REACHED/);assert.equal(invocations,1);checks++;
delete globalThis.__veroxaCodecTestInvoke;
// Bad decoder return contracts fail before resizing/encoding.
globalThis.__veroxaBadDecode=()=>globalThis.__veroxaBadDecoded;
const badSource=source.replace("import jpeg from 'jpeg-js';","const jpeg={decode:globalThis.__veroxaBadDecode};")
.replace("import { decode as decodePng, encode as encodePng } from 'fast-png';","const decodePng=globalThis.__veroxaBadDecode,encodePng=()=>{throw new Error('ENCODE_MUST_NOT_RUN');};")
.replace("'./synthetic-image-fixtures.mjs'",JSON.stringify(fixturesURL));
const bad=await import(`data:text/javascript;base64,${Buffer.from(badSource).toString('base64')}`);
const jf=IMAGE_FIXTURES[0],pf=IMAGE_FIXTURES[1];
for(const [f,value] of [[jf,{width:jf.width+1,height:jf.height,data:new Uint8Array(jf.width*jf.height*4)}],[jf,{width:jf.width,height:jf.height,data:new Uint8Array(1)}],[jf,{width:jf.width,height:jf.height,data:new Uint16Array(jf.width*jf.height*4)}],[pf,{width:pf.width,height:pf.height,depth:16,channels:4,data:new Uint8Array(pf.width*pf.height*4)}],[pf,{width:pf.width,height:pf.height,depth:8,channels:1,data:new Uint8Array(pf.width*pf.height)}]]) {
 globalThis.__veroxaBadDecoded=value;await rejects(()=>bad.decodePreview(fixtureBytes(f),f),/decoded/);
}
delete globalThis.__veroxaBadDecode;delete globalThis.__veroxaBadDecoded;

for(const f of IMAGE_FIXTURES) {
  const bytes=fixtureBytes(f), result=await decodePreview(bytes,f),again=await decodePreview(bytes,f);
  const scale=Math.min(1,128/Math.max(f.width,f.height));
  assert.equal(result.width,Math.max(1,Math.floor(f.width*scale))); assert.equal(result.height,Math.max(1,Math.floor(f.height*scale)));
  assert.equal(result.source_sha256,f.sha256);assert.equal(result.rules_sha256,await PREVIEW_RULES_SHA256);
  assert.deepEqual(result.png,again.png);assert.ok(result.png.length<=131072);checks+=6;
  const audit=auditPng(result.png,{width:result.width,height:result.height,channels:4});
  assert.deepEqual([...new Set(audit.chunks)],['IHDR','IDAT','IEND']);checks++;
  const output=decodePng(result.png,{checkCrc:true});
  const original=f.media_type==='image/png'?decodePng(bytes,{checkCrc:true}):jpeg.decode(bytes,{useTArray:true,formatAsRGBA:true,tolerantDecoding:false,maxResolutionInMP:0.066,maxMemoryUsageInMB:8});
  const channels=f.media_type==='image/png'?f.channels:4;
  for(let y=0;y<result.height;y++)for(let x=0;x<result.width;x++) {
    const p=(Math.floor(y*f.height/result.height)*f.width+Math.floor(x*f.width/result.width))*channels,o=(y*result.width+x)*4;
    assert.deepEqual([...output.data.slice(o,o+4)],[...original.data.slice(p,p+3),channels===4?original.data[p+3]:255]);
  }
  checks++;
  const corrupt=result.png.slice();corrupt[corrupt.length-1]^=1;assert.throws(()=>auditPng(corrupt),/CRC/);checks++;
  if(f.channels===4){assert.equal(output.data[3],0);assert.equal(output.data[(f.width-1)*4+3],255);checks+=2;}
}
// Input metadata/color/animation variants have different bytes and are rejected at the gate.
const pngFixture=IMAGE_FIXTURES[1], raw=fixtureBytes(pngFixture);
for(const [name,offset,value] of [['16-bit',24,16],['palette',25,3],['grayscale',25,0],['interlaced',28,1]]) {
 const candidate=raw.slice();candidate[offset]=value;await rejects(()=>decodePreview(candidate,pngFixture),/source hash/);
}
for(const name of ['EXIF','ICC','orientation','APNG','CMYK','GIF','WebP','AVIF']) await rejects(()=>decodePreview(raw,{...pngFixture,id:name}),/unknown fixture/);
const lock=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url)));
for(const [name,version,integrity] of [['jpeg-js','0.4.4','sha512-WZzeDOEtTOBK4Mdsar0IqEU5sMr3vSV2RqkAIzUEV2BHnUfKGyswWFPFwK5EeDo93K3FohSHbLAjj0s1Wzd+dg=='],['fast-png','8.0.0','sha512-gCysNasJ8KEMgfdYIKd/wTDo6ENK1PWT0RJO7O+0pgmuHPw2O6tA1WvdxFRJoLf9V8yFYpG0FA1YgI8X97OhJA==']]) {const entry=lock.packages['node_modules/'+name];assert.equal(entry.version,version);assert.equal(entry.integrity,integrity);assert.ok(entry.resolved.startsWith('https://registry.npmjs.org/'));checks+=3;}
console.log(`Synthetic codec: ${checks} contract checks passed, plus complete nearest-neighbor RGBA pixel comparisons for all three fixtures.`);
