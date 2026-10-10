import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync, chmodSync} from 'node:fs';
import path from 'node:path';
import {previewFixture, syntheticImage} from './image-preview-fixture.mjs';
import {encodePreview, inspectPreviewPNG, parsePreviewProtocol, PREVIEW_RULES, previewRules} from '../../product-os/processing/image-preview-encoder.mjs';
import {validateLineage} from '../../product-os/media/lineage.mjs';
import {canonical, digest, sha256} from '../../product-os/intake/schema.mjs';

const count = (f, table) => f.inspect().prepare(`SELECT count(*) n FROM ${table}`).get().n;
const empty = f => {assert.equal(count(f, 'local_image_previews'), 0); assert.equal(count(f, 'local_image_preview_audit'), 0);};
function pixels(bytes) {
  const child = spawnSync('python3', ['-I','-c', `from PIL import Image;import io,sys,json
im=Image.open(io.BytesIO(sys.stdin.buffer.read()));im.load()
print(json.dumps({'mode':im.mode,'size':im.size,'info':list(im.info.keys()),'exif':dict(im.getexif()),'corners':[im.getpixel(p) for p in [(0,0),(im.width-1,0),(0,im.height-1),(im.width-1,im.height-1)]]}))`], {input:bytes,encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);return JSON.parse(child.stdout);
}
for (const [width,height,w,h] of [[960,640,512,341],[641,961,341,512],[91,47,91,47],[1,1000,1,512],[512,512,512,512]]) {
  test(`geometry ${width}x${height}: aspect contained, no crop/upscale`, () => {
    const result=encodePreview(syntheticImage({width,height}), 'image/png');
    assert.deepEqual([result.info.width,result.info.height],[w,h]);
    assert.deepEqual(pixels(result.bytes).size,[w,h]);
  });
}
for (const mode of ['L','LA','RGB','RGBA']) test(`${mode}: fresh pixels preserve mode and omit EXIF/text/ICC`,()=>{
  const source=syntheticImage({width:91,height:47,mode});const result=encodePreview(source,'image/png');
  const decoded=pixels(result.bytes);assert.equal(decoded.mode,mode);assert.deepEqual(decoded.info,[]);assert.deepEqual(decoded.exif,{});
  assert.deepEqual(decoded.corners,pixels(source).corners);
  assert.equal(result.bytes.includes(Buffer.from('synthetic-private')),false);
  if(mode==='RGBA')assert.deepEqual(decoded.corners.map(p=>p[3]),[255,0,0,128]);
});
for(const orientation of [2,3,4,5,6,7,8]) test(`EXIF orientation ${orientation} is applied before geometry`,()=>{
 const source=syntheticImage({width:80,height:40,orientation});const result=encodePreview(source,'image/png');
 const child=spawnSync('python3',['-I','-c',`from PIL import Image,ImageOps;import io,sys,json
im=ImageOps.exif_transpose(Image.open(io.BytesIO(sys.stdin.buffer.read())));print(json.dumps({'size':im.size,'corners':[im.getpixel(p) for p in [(0,0),(im.width-1,0),(0,im.height-1),(im.width-1,im.height-1)]]}))`],{input:source,encoding:'utf8'});
 assert.equal(child.status,0,child.stderr);const expected=JSON.parse(child.stdout),actual=pixels(result.bytes);
 assert.deepEqual(actual.size,expected.size);assert.deepEqual(actual.corners,expected.corners);assert.equal(result.info.orientation,orientation);
});
test('JPEG source is fully decoded to PNG, retains exact original lineage and history',t=>{
 const f=previewFixture(t,{bytes:syntheticImage({mode:'RGB',format:'JPEG',orientation:6}),mediaType:'image/jpeg'});
 const worker=f.worker(f.h);worker.enqueue(f.request);worker.step(f.request);
 const db=f.inspect(), history=db.prepare('SELECT * FROM local_verification_results').all();
 const before=readFileSync(f.file(f.session));const assessment=db.prepare('SELECT * FROM local_image_assessments').all();
 const service=f.open(), result=service.create(f.input), original=f.h.media.resolveMediaOriginal({tenant_id:f.input.tenant_id,
 object_id:f.input.object_id,content_sha256:f.receipt.object_records[0].content_sha256,byte_length:f.receipt.object_records[0].byte_length,media_type:'image/jpeg'});
 assert.equal(result.record.derivative.parent_ref_sha256,original.original_ref_sha256);assert.equal(result.record.derivative.parent_version,original.version);
 validateLineage({tenant_id:f.input.tenant_id,originals:[original],derivatives:[result.record.derivative]});
 assert.equal(result.record.evidence.identity.assessment_id,f.assessment.assessment_id);
 assert.equal(result.record.evidence.identity.assessment_result_sha256,f.assessment.result_sha256);
 assert.equal(result.record.evidence.identity.event_id,f.emitted.event_id);
 assert.equal(result.record.evidence.output_sha256,sha256(result.bytes));assert.deepEqual(pixels(result.bytes).size,[341,512]);
 assert.deepEqual(readFileSync(f.file(f.session)),before);assert.deepEqual(f.h.db.readReceipt({receipt_id:f.receipt.receipt_id}),f.receipt);
 assert.deepEqual(db.prepare('SELECT * FROM local_image_assessments').all(),assessment);
 assert.deepEqual(db.prepare('SELECT * FROM local_verification_results').all(),history);
 for(const table of ['local_image_previews','local_image_preview_audit']) {
  assert.throws(()=>db.exec(`DELETE FROM ${table}`));assert.throws(()=>db.exec(`UPDATE ${table} SET record=record`));
 }
});
test('unsupported color modes, keyed transparency and invalid orientation fail closed',()=>{
 for(const [mode,format] of [['P','PNG'],['I;16','PNG'],['CMYK','JPEG']])assert.throws(()=>encodePreview(syntheticImage({mode,format}),`image/${format==='JPEG'?'jpeg':'png'}`),/preview_decoder_failed/);
 for(const mode of ['L','RGB'])assert.throws(()=>encodePreview(syntheticImage({mode,transparency:true}),'image/png'),/preview_decoder_failed/);
 assert.throws(()=>encodePreview(syntheticImage({orientation:9}),'image/png'),/preview_decoder_failed/);
});
test('retry, reopened service and changed rules retain distinct immutable history',t=>{
 const f=previewFixture(t);let service=f.open();const first=service.create(f.input);service.close();
 service=f.open();f.control.now++;assert.deepEqual(service.create(f.input),{...first,idempotent:true});assert.deepEqual(service.read(f.input),{...first,idempotent:true});
 const next=f.open({longestEdge:256}).create(f.input);assert.notEqual(next.record.preview_id,first.record.preview_id);
 assert.notEqual(next.record.derivative.derivative_ref_sha256,first.record.derivative.derivative_ref_sha256);
 assert.equal(next.record.evidence.encoding.width,256);assert.equal(count(f,'local_image_previews'),2);
 assert.deepEqual(service.read(f.input).record,first.record);
});
test('read never creates a missing preview',t=>{const f=previewFixture(t);assert.throws(()=>f.open().read(f.input),/preview_unavailable/);empty(f);});
test('tenant, object, actor, event, session, exact assessment digest and request shape are checked',t=>{
 const f=previewFixture(t),service=f.open();
 for(const patch of [{tenant_id:'tenant.foreign'},{object_id:'object.other'},{event_id:sha256('event')},{session_id:'session.other'},
 {actor:{kind:'human',ref_sha256:sha256('other')}},{assessment_id:sha256('other')},{assessment_result_sha256:sha256('other')},
 {purpose:'other'},{now:f.control.now-10},{extra:true},{identityEvidence:'forged-login'}])assert.throws(()=>service.create({...f.input,...patch}));
 empty(f);
});
test('fresh intake authority and intake rights still gate create, replay and read',t=>{
 const f=previewFixture(t),service=f.open();service.create(f.input);
 for(const kind of ['authority','rights'])for(const state of ['deny','expired','changed']){
  f.state[kind]=state;assert.throws(()=>service.create(f.input));assert.throws(()=>service.read(f.input));f.state[kind]='allow';
 }
 assert.equal(count(f,'local_image_previews'),1);
});
test('actual ARCH-RIGHTS crop_resize permission, grantor, tenant, expiry and purpose are required',t=>{
 const cases=[{modifications:['none']},{status:'revoked'},{status:'disputed'},{grantorStatus:'revoked'},
 {crossTenant:true},{purpose:'website'},{scope:'deny'},{validTo:2000001000}];
 for(const patch of cases){const f=previewFixture(t);Object.assign(f.control,patch);assert.throws(()=>f.open().create(f.input));empty(f);}
});
test('revocation and expiration deny stored bytes while immutable history persists',t=>{
 for(const patch of [{status:'revoked',revision:2},{validTo:2000001000,revision:2},{modifications:['none'],revision:2}]){
  const f=previewFixture(t),service=f.open();const saved=service.create(f.input);Object.assign(f.control,patch);
  assert.throws(()=>service.read(f.input));assert.throws(()=>service.create(f.input));
  assert.equal(count(f,'local_image_previews'),1);assert.equal(count(f,'local_image_preview_audit'),1);
  assert.equal(f.inspect().prepare('SELECT record FROM local_image_previews').get().record,canonical(saved.record));
 }
});
test('rights are fresh before decode, commit, replay return and after commit',t=>{
 for(const stage of ['before_decode','after_decode','before_result','after_result','after_audit']){
  const f=previewFixture(t);const service=f.open({checkpoint:at=>{if(at===stage){f.control.status='revoked';f.control.revision++;}}});
  assert.throws(()=>service.create(f.input));empty(f);
 }
 const f=previewFixture(t);f.open().create(f.input);
 assert.throws(()=>f.open({checkpoint:at=>{if(at==='before_return'){f.control.status='revoked';f.control.revision++;}}}).read(f.input));
 assert.equal(count(f,'local_image_previews'),1);
 const g=previewFixture(t);assert.throws(()=>g.open({checkpoint:at=>{if(at==='after_commit'){g.control.status='revoked';g.control.revision++;}}}).create(g.input));
 assert.equal(count(g,'local_image_previews'),1);
});
test('trusted clock expiry during encoding cannot be bypassed by old caller time',t=>{
 const f=previewFixture(t);const service=f.open({checkpoint:at=>{if(at==='after_decode')f.control.now=f.control.validTo;}});
 assert.throws(()=>service.create(f.input));empty(f);
});
test('all precommit failure points atomically roll back PNG, record and audit',t=>{
 for(const stage of ['before_decode','after_decode','before_result','after_result','after_audit']){
  const f=previewFixture(t);assert.throws(()=>f.open({checkpoint:at=>{if(at===stage)throw Error('synthetic failure');}}).create(f.input));
  empty(f);assert.equal(f.open().create(f.input).idempotent,false);
 }
});
test('lost commit acknowledgement recovers one exact durable preview',t=>{
 const f=previewFixture(t);assert.throws(()=>f.open({checkpoint:at=>{if(at==='after_commit')throw Error('lost');}}).create(f.input),/unknown_effect/);
 assert.equal(count(f,'local_image_previews'),1);const result=f.open().create(f.input);assert.equal(result.idempotent,true);
 assert.equal(count(f,'local_image_preview_audit'),1);
});
test('original mutation before generation, replay or read returns no bytes',t=>{
 const f=previewFixture(t),service=f.open();service.create(f.input);const bytes=readFileSync(f.file(f.session));bytes[bytes.length-1]^=1;
 writeFileSync(f.file(f.session),bytes);assert.throws(()=>service.read(f.input));assert.throws(()=>service.create(f.input));assert.equal(count(f,'local_image_previews'),1);
});
test('original mutation after decode rolls back',t=>{
 const f=previewFixture(t);assert.throws(()=>f.open({checkpoint:stage=>{if(stage==='after_decode'){const bytes=readFileSync(f.file(f.session));bytes[bytes.length-1]^=1;writeFileSync(f.file(f.session),bytes);}}}).create(f.input));empty(f);
});
test('forged, stale and mismatched persisted assessment evidence is rejected',t=>{
 for(const change of [r=>({...r,outcome:'NOT_DECODED'}),r=>({...r,ruleset_id:sha256('old-rules')}),
 r=>({...r,objects:r.objects.map(o=>({...o,width:o.width+1}))}),r=>({...r,event_id:sha256('wrong-event')}),
 r=>({...r,objects:r.objects.map(o=>({...o,original_ref_sha256:sha256('wrong-original')}))})]){
  const f=previewFixture(t),db=f.inspect();db.exec('DROP TRIGGER image_assessments_no_update');
  db.prepare('UPDATE local_image_assessments SET record=?').run(canonical(change(f.assessment)));
  assert.throws(()=>f.open().create(f.input));empty(f);
 }
});
test('PNG BLOB, evidence and audit corruption fail closed on replay and read',t=>{
 for(const table of ['blob','record','audit']) {
  const f=previewFixture(t),service=f.open();service.create(f.input);const db=f.inspect();
  if(table==='blob'){db.exec('DROP TRIGGER previews_no_update');const row=db.prepare('SELECT png FROM local_image_previews').get();const bytes=Buffer.from(row.png);bytes[40]^=1;db.prepare('UPDATE local_image_previews SET png=?').run(bytes);}
  if(table==='record'){db.exec('DROP TRIGGER previews_no_update');db.exec("UPDATE local_image_previews SET record=json_set(record,'$.derivative.parent_version',999)");}
  if(table==='audit'){db.exec('DROP TRIGGER preview_audit_no_update');db.exec("UPDATE local_image_preview_audit SET record='{}'");}
  assert.throws(()=>service.read(f.input));assert.throws(()=>service.create(f.input));assert.equal(count(f,'local_image_previews'),1);
 }
});
test('malformed, oversized, pixel limits, media mismatch and protocol corruption are bounded',()=>{
 for(const bytes of [Buffer.alloc(0),Buffer.from('bad'),syntheticImage().subarray(0,40),Buffer.alloc(PREVIEW_RULES.max_input_bytes+1)])assert.throws(()=>encodePreview(bytes,'image/png'));
 assert.throws(()=>encodePreview(syntheticImage({width:2001,height:2000}),'image/png'));
 assert.throws(()=>encodePreview(syntheticImage(),'image/jpeg'),/preview_format_mismatch/);
 assert.throws(()=>encodePreview(syntheticImage(),'image/gif'));
 assert.throws(()=>previewRules(513));assert.throws(()=>previewRules(0));
 const result=encodePreview(syntheticImage(),'image/png');const head=Buffer.from(canonical(result.info)),size=Buffer.alloc(4);size.writeUInt32BE(head.length);
 const valid=Buffer.concat([size,head,result.bytes]);assert.deepEqual(parsePreviewProtocol(valid).bytes,result.bytes);
 for(const bytes of [Buffer.alloc(0),Buffer.from('not a protocol'),Buffer.concat([Buffer.from([0,0,9,0]),valid]),valid.subarray(0,-1),Buffer.concat([valid,Buffer.from([0])]),Buffer.alloc(PREVIEW_RULES.max_output_bytes+4097)])assert.throws(()=>parsePreviewProtocol(bytes));
 for(const patch of [{width:513},{mode:'P'},{orientation:9},{decoder_version:'0'},{source_width:999999},{extra:true}]){
  const header=Buffer.from(canonical({...result.info,...patch})),prefix=Buffer.alloc(4);prefix.writeUInt32BE(header.length);
  assert.throws(()=>parsePreviewProtocol(Buffer.concat([prefix,header,result.bytes])));
 }
 const corrupt=Buffer.from(result.bytes);corrupt[40]^=1;assert.throws(()=>inspectPreviewPNG(corrupt));
});
test('decoder missing executable fails without committing partial output',t=>{
 const f=previewFixture(t),service=f.open(),before=process.env.PATH;
 try{process.env.PATH='';assert.throws(()=>service.create(f.input),/preview_decoder_failed/);}finally{process.env.PATH=before;}
 empty(f);assert.equal(service.create(f.input).idempotent,false);
});
test('subprocess malformed output, exit, output limit and timeout fail closed',t=>{
 const f=previewFixture(t),service=f.open();const bin=path.join(path.dirname(f.filename),'fake-bin');mkdirSync(bin);
 const executable=path.join(bin,'python3'),before=process.env.PATH;
 for(const script of ["process.stdout.write('bad')",'process.exit(3)',"process.stdout.write(Buffer.alloc(3000000))",'setTimeout(()=>{},10000)']){
  writeFileSync(executable,`#!${process.execPath}\n${script}\n`);chmodSync(executable,0o700);
  try{process.env.PATH=bin;assert.throws(()=>service.create(f.input));}finally{process.env.PATH=before;}empty(f);
 }
});
test('self-consistent forged assessment dimensions cannot substitute for actual decoded pixels',t=>{
 const f=previewFixture(t),db=f.inspect();const {assessment_id,result_sha256,...basis}=f.assessment;
 basis.objects=basis.objects.map(o=>({...o,width:o.width+1}));const forged={...basis,assessment_id,result_sha256:digest(basis)};
 db.exec('DROP TRIGGER image_assessments_no_update;DROP TRIGGER image_audit_no_update;');
 db.prepare('UPDATE local_image_assessments SET record=?').run(canonical(forged));
 db.prepare('UPDATE local_image_assessment_audit SET record=?').run(canonical({assessment_id,result_sha256:forged.result_sha256}));
 assert.throws(()=>f.open().create({...f.input,assessment_result_sha256:forged.result_sha256}),/assessment_mismatch/);empty(f);
});
test('unsupported color may decode technically, but creates no preview evidence or bytes',t=>{
 const f=previewFixture(t,{bytes:syntheticImage({mode:'P'})});assert.equal(f.assessment.outcome,'DECODED');
 assert.throws(()=>f.open().create(f.input),/preview_decoder_failed/);empty(f);
});
test('fresh separate Node process recovers the same persisted bytes and evidence',t=>{
 const f=previewFixture(t);const result=f.open().create(f.input);
 // The deterministic synthetic harness replays original intake/assessment before the preview read.
 const script=`import {previewFixture} from './ci/regressions/image-preview-fixture.mjs';
 const f=previewFixture({after(){}},{directory:${JSON.stringify(path.dirname(f.filename))}});
 const r=f.open().read(f.input);console.log(JSON.stringify({record:r.record,png:Buffer.from(r.bytes).toString('base64'),idempotent:r.idempotent}));`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',cwd:new URL('../../',import.meta.url),timeout:10000});
 assert.equal(child.status,0,child.stderr);const readback=JSON.parse(child.stdout);
 assert.deepEqual(readback.record,result.record);assert.equal(readback.png,result.bytes.toString('base64'));assert.equal(readback.idempotent,true);
});
test('a valid renewed grant may authorize read without rewriting historical rights evidence',t=>{
 const f=previewFixture(t),service=f.open();const first=service.create(f.input);f.control.validTo+=100;f.control.revision++;
 assert.deepEqual(service.read(f.input).record,first.record);assert.equal(count(f,'local_image_previews'),1);
 f.control.revision--;assert.throws(()=>service.read(f.input));
});
for (const mode of ['L','LA','RGB','RGBA']) test(`ordinary metadata-free ${mode} PNG verifies before pixel/EXIF access`,t=>{
 const source=syntheticImage({width:91,height:47,mode,metadata:false});
 assert.deepEqual(pixels(source).info,[]);
 const result=encodePreview(source,'image/png'),actual=pixels(result.bytes);
 assert.equal(actual.mode,mode);assert.deepEqual(actual.size,[91,47]);assert.deepEqual(actual.info,[]);
 assert.deepEqual(actual.corners,pixels(source).corners);
 const f=previewFixture(t,{bytes:source});const saved=f.open().create(f.input);
 assert.equal(saved.record.evidence.encoding.mode,mode);assert.deepEqual(saved.bytes,result.bytes);
});
for(const [channels,colorType,name] of [[2,4,'LA'],[3,2,'RGB'],[4,6,'RGBA']]) test(`16-bit ${name} PNG is rejected even when Pillow conceals source depth`,t=>{
 const child=spawnSync('python3',['-I','-c',`import struct,zlib,sys
channels=${channels};w,h=8,6
chunk=lambda t,b:struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b)&0xffffffff)
pixels=b''.join(b'\\x00'+b''.join(struct.pack('>H',((x+y+c)*7777)%65536) for x in range(w) for c in range(channels)) for y in range(h))
sys.stdout.buffer.write(b'\\x89PNG\\r\\n\\x1a\\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,16,${colorType},0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))`],{timeout:10000});
 assert.equal(child.status,0,child.stderr.toString());assert.equal(child.stdout[24],16);
 assert.ok(['LA','RGB','RGBA'].includes(pixels(child.stdout).mode));
 assert.throws(()=>encodePreview(child.stdout,'image/png'),/preview_decoder_failed/);
 const f=previewFixture(t,{bytes:child.stdout});assert.equal(f.assessment.outcome,'DECODED');
 assert.throws(()=>f.open().create(f.input),/preview_decoder_failed/);empty(f);
});
