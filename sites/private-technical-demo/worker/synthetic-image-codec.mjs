import jpeg from 'jpeg-js';
import { decode as decodePng, encode as encodePng } from 'fast-png';
import { IMAGE_FIXTURES } from './synthetic-image-fixtures.mjs';

// This adapter accepts only the exact embedded audited fixtures, never general uploads.
export const PREVIEW_RULES = Object.freeze({ version: 'synthetic-codec-v1', sourceMaxBytes: 200000, sourceMaxEdge: 256, outputMaxBytes: 131072, outputMaxEdge: 128, resize: 'contain-no-upscale-floor-nearest-neighbor', output: 'PNG-RGBA8-IHDR-IDAT-IEND', jpeg: 'jpeg-js@0.4.4-strict', png: 'fast-png@8.0.0-checkCrc' });
const fail = (message) => { throw new Error(`SYNTHETIC_IMAGE_REJECTED: ${message}`); };
const same = (a,b) => a.length === b.length && a.every((x,i) => x === b[i]);
const hex = (bytes) => Array.from(bytes, x=>x.toString(16).padStart(2,'0')).join('');
export async function sha256(bytes) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))); }
// Fixed canonical rules digest avoids async work during Worker module initialization.
export const PREVIEW_RULES_SHA256 = 'ca1f580f685dd9e041de066114d811e6a816872ffd35c3d37452cf47d928824a';
export function fixtureBytes(fixture) { return Uint8Array.from(fixture.hex.match(/../g), x=>parseInt(x,16)); }
const u32 = (b,p) => new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(p);
function crc32(bytes) { let crc=0xffffffff; for (const b of bytes) { crc ^= b; for(let n=0;n<8;n++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); } return (crc^0xffffffff)>>>0; }
export function auditPng(bytes, expected) {
  if(!same(bytes.subarray(0,8),new Uint8Array([137,80,78,71,13,10,26,10]))) fail('PNG signature');
  let pos=8, chunks=[], width, height, channels, ended=false;
  while(pos<bytes.length) {
    if(pos+12>bytes.length) fail('PNG chunk truncation');
    const length=u32(bytes,pos), end=pos+12+length;
    if(end>bytes.length) fail('PNG chunk bounds');
    const type=String.fromCharCode(...bytes.subarray(pos+4,pos+8));
    if(!['IHDR','IDAT','IEND'].includes(type)) fail('PNG excluded chunk');
    if(crc32(bytes.subarray(pos+4,end-4))!==u32(bytes,end-4)) fail('PNG CRC');
    if(type==='IHDR') {
      if(chunks.length || length!==13) fail('PNG IHDR');
      width=u32(bytes,pos+8); height=u32(bytes,pos+12);
      const depth=bytes[pos+16],color=bytes[pos+17]; channels=color===2?3:color===6?4:0;
      if(depth!==8 || !channels || bytes[pos+18]!==0 || bytes[pos+19]!==0 || bytes[pos+20]!==0) fail('PNG excluded encoding');
    } else if(type==='IDAT') { if(!chunks.length || ended) fail('PNG IDAT ordering'); }
    else { if(length!==0 || !chunks.includes('IDAT') || end!==bytes.length) fail('PNG IEND'); ended=true; }
    chunks.push(type); pos=end;
  }
  if(!ended || !width || !height || width>256 || height>256) fail('PNG dimensions/termination');
  if(expected && (width!==expected.width || height!==expected.height || channels!==expected.channels)) fail('PNG manifest mismatch');
  return {width,height,channels,chunks};
}
function auditJpeg(bytes, expected) {
  if(bytes[0]!==255 || bytes[1]!==216 || bytes.at(-2)!==255 || bytes.at(-1)!==217) fail('JPEG signature');
  let pos=2, frame=false, scan=false;
  while(pos<bytes.length-2) {
    if(bytes[pos++]!==255) fail('JPEG marker');
    const marker=bytes[pos++];
    if(![0xe0,0xdb,0xc0,0xc4,0xda].includes(marker)) fail('JPEG excluded marker');
    const length=(bytes[pos]<<8)|bytes[pos+1], end=pos+length;
    if(length<2 || end>bytes.length-2) fail('JPEG segment bounds');
    if(marker===0xe0 && (length!==16 || !same(bytes.subarray(pos+2,pos+7),new Uint8Array([74,70,73,70,0])) || bytes[pos+14]!==0 || bytes[pos+15]!==0)) fail('JPEG noncanonical JFIF');
    if(marker===0xc0) {
      const height=(bytes[pos+3]<<8)|bytes[pos+4], width=(bytes[pos+5]<<8)|bytes[pos+6];
      if(frame || length!==17 || bytes[pos+2]!==8 || bytes[pos+7]!==3 || width!==expected.width || height!==expected.height || width>256 || height>256) fail('JPEG frame');
      frame=true;
    }
    if(marker===0xda) {
      if(!frame || scan || length!==12 || bytes[pos+2]!==3 || bytes[end-3]!==0 || bytes[end-2]!==63 || bytes[end-1]!==0) fail('JPEG scan');
      scan=true; pos=end;
      while(pos<bytes.length-2) { if(bytes[pos++]===255 && bytes[pos++]!==0) fail('JPEG entropy marker'); }
      break;
    }
    pos=end;
  }
  if(!frame || !scan || pos!==bytes.length-2) fail('JPEG termination');
}
export async function decodePreview(input, suppliedFixture) {
  if(!(input instanceof Uint8Array) || input.byteLength<1 || input.byteLength>PREVIEW_RULES.sourceMaxBytes) fail('input bound/type');
  // Own immutable snapshot prevents mutation while asynchronous hashing yields.
  const bytes=new Uint8Array(input);
  const fixture=IMAGE_FIXTURES.find(x=>x.id===suppliedFixture?.id);
  if(!fixture || ['sha256','media_type','width','height','channels','hex','byte_length'].some(k=>suppliedFixture[k]!==fixture[k])) fail('unknown fixture contract');
  if(bytes.length!==fixture.byte_length) fail('source length');
  const source_sha256=await sha256(bytes);
  if(source_sha256!==fixture.sha256) fail('source hash');
  // No decoder or encoder is invoked until exact length + MIME + SHA-256 match.
  let decoded, channels;
  if(fixture.media_type==='image/jpeg') {
    auditJpeg(bytes,fixture);
    decoded=jpeg.decode(bytes,{useTArray:true,formatAsRGBA:true,tolerantDecoding:false,maxResolutionInMP:0.066,maxMemoryUsageInMB:8}); channels=4;
  } else if(fixture.media_type==='image/png') {
    auditPng(bytes,fixture); decoded=decodePng(bytes,{checkCrc:true}); channels=decoded.channels;
    if(decoded.depth!==8 || channels!==fixture.channels) fail('decoded PNG format');
  } else fail('source MIME');
  const {width:sw,height:sh,data}=decoded;
  if(sw!==fixture.width || sh!==fixture.height || !(data instanceof Uint8Array) || ![3,4].includes(channels) || data.length!==sw*sh*channels) fail('decoded image contract');
  const scale=Math.min(1,128/Math.max(sw,sh));
  const width=Math.max(1,Math.floor(sw*scale)),height=Math.max(1,Math.floor(sh*scale));
  const pixels=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const source=(Math.floor(y*sh/height)*sw+Math.floor(x*sw/width))*channels, target=(y*width+x)*4;
    pixels[target]=data[source]; pixels[target+1]=data[source+1]; pixels[target+2]=data[source+2]; pixels[target+3]=channels===4?data[source+3]:255;
  }
  const png=new Uint8Array(encodePng({width,height,data:pixels,depth:8,channels:4}));
  if(png.length>PREVIEW_RULES.outputMaxBytes) fail('output bound');
  auditPng(png,{width,height,channels:4});
  const rules_sha256=await PREVIEW_RULES_SHA256;
  return {png,width,height,source_width:sw,source_height:sh,source_sha256,rules_sha256,media_type:'image/png',channels:4,resize:PREVIEW_RULES.resize,fixture_id:fixture.id};
}
