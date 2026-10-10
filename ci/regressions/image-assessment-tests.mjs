import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {fixture} from './image-assessment-fixture.mjs';
import {createImageAssessmentService} from '../../product-os/processing/image-assessment.mjs';
import {decodeImage, IMAGE_RULESET_ID, IMAGE_RULES} from '../../product-os/processing/image-decoder.mjs';
import {digest, sha256} from '../../product-os/intake/schema.mjs';
const generated = spawnSync('python3', ['-I', '-c', `
from PIL import Image
import io,base64,json
out={}
for name,fmt,size,kwargs in [('png','PNG',(8,6),{}),('jpeg','JPEG',(8,6),{}),('gif','GIF',(8,6),{}),('big','PNG',(2001,2000),{}),('apng','PNG',(8,6),{'save_all':True,'append_images':[Image.new('RGB',(8,6),'blue')],'duration':100})]:
 b=io.BytesIO();Image.new('RGB',size,'red').save(b,format=fmt,**kwargs);out[name]=base64.b64encode(b.getvalue()).decode()
print(json.dumps(out))
`], {encoding: 'utf8'});
assert.equal(generated.status, 0, generated.stderr);
const images = Object.fromEntries(Object.entries(JSON.parse(generated.stdout)).map(([k,v])=>[k,Buffer.from(v,'base64')]));
function service(t, f, h, checkpoint) {const s = createImageAssessmentService({filename:f.filename,
  originalRoot:f.root, intakeStore:h.db, intakeService:h.service, checkpoint}); t.after(()=>s.close()); return s;}
const count = (f, table) => f.inspect().prepare(`SELECT count(*) n FROM ${table}`).get().n;
const assertEmpty = f => {assert.equal(count(f,'local_image_assessments'),0);assert.equal(count(f,'local_image_assessment_audit'),0);};
for(const fmt of ['png','jpeg']) test(`real ${fmt} pixels decoded, exact receipt and hash durable; original/history unchanged`, t=>{
 const f=fixture(t,{bytes:images[fmt],mediaType:`image/${fmt}`}); const {h,request,session,receipt,emitted}=f.prepare();
 const oldWorker=f.worker(h);oldWorker.enqueue(request);oldWorker.step(request);
 const db=f.inspect(); const history=db.prepare('SELECT * FROM local_verification_results').all();
 const original=readFileSync(f.file(session));let s=service(t,f,h);const first=s.assess(request);
 assert.equal(first.record.outcome,'DECODED');assert.equal(first.record.receipt_id,receipt.receipt_id);
 assert.equal(first.record.event_id,emitted.event_id);assert.equal(first.record.objects[0].original_content_sha256,sha256(images[fmt]));
 assert.equal(first.record.objects[0].width,8);assert.equal(first.record.objects[0].height,6);
 assert.equal(first.record.objects[0].decoder_version,'12.3.0'); assert.equal(first.record.ruleset_id,IMAGE_RULESET_ID);
 s.close();s=service(t,f,f.open());assert.deepEqual(s.assess({...request,now:request.now+1}),{record:first.record,idempotent:true});
 assert.deepEqual(readFileSync(f.file(session)),original);assert.deepEqual(h.db.readReceipt({receipt_id:receipt.receipt_id}),receipt);
 assert.deepEqual(db.prepare('SELECT * FROM local_verification_results').all(),history);
 assert.equal(count(f,'local_image_assessments'),1);assert.equal(count(f,'local_image_assessment_audit'),1);
});
test('both existing 18-byte PNG signature fixtures fail real decoding durably',t=>{
 const paths=['../../product-os/processing/synthetic-review-demo.mjs','./local-verification-tests.mjs'];
 for(const path of paths){const text=readFileSync(new URL(path,import.meta.url),'utf8');
 const hex=text.match(/89504e470d0a1a0a[0-9a-f]+/i)?.[0];assert.ok(hex);const bytes=Buffer.from(hex,'hex');assert.equal(bytes.length,18);
 const f=fixture(t,{bytes});const {h,request}=f.prepare();const s=service(t,f,h);const r=s.assess(request);
 assert.equal(r.record.objects[0].outcome,'MALFORMED');assert.equal(r.record.outcome,'NOT_DECODED');assert.equal(s.assess(request).idempotent,true);}
});
test('empty, random, truncated, corrupt, mislabeled, unsupported, animated and limits are explicit',t=>{
 const corrupt=Buffer.from(images.png);corrupt[corrupt.length-17]^=0xff;
 const cases=[[Buffer.alloc(0),'image/png','MALFORMED'],[Buffer.from('not an image'),'image/png','MALFORMED'],
 [images.png.subarray(0,-15),'image/png','MALFORMED'],[images.jpeg.subarray(0,-10),'image/jpeg','MALFORMED'],
 [corrupt,'image/png','MALFORMED'],[images.png,'image/jpeg','MISMATCH'],[images.jpeg,'image/png','MISMATCH'],
 [images.gif,'image/png','UNSUPPORTED'],[images.png,'image/gif','UNSUPPORTED'],
 [images.apng,'image/png','UNSUPPORTED'],
 [images.big,'image/png','LIMIT_EXCEEDED'],[Buffer.alloc(IMAGE_RULES.max_input_bytes+1),'image/png','LIMIT_EXCEEDED']];
 for(const [bytes,mime,want] of cases){assert.equal(decodeImage(bytes,mime).outcome,want,`${mime},${bytes.length}`);
 if(bytes.length&&['image/png','image/jpeg'].includes(mime)){const f=fixture(t,{bytes,mediaType:mime});const {h,request}=f.prepare();
 assert.equal(service(t,f,h).assess(request).record.objects[0].outcome,want);}}
});
test('authority, tenant, actor, purpose, event and receipt access denied before result reads or writes',t=>{
 const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();const s=service(t,f,h);
 for(const patch of [{tenant_id:'tenant.foreign'},{actor:{kind:'human',ref_sha256:sha256('other')}},{purpose:'other'},
 {event_id:sha256('foreign')},{session_id:'session.missing'},{extra:1}])assert.throws(()=>s.assess({...request,...patch}));
 for(const state of ['deny','expired','changed']){f.state.authority=state;assert.throws(()=>s.assess(request));}assertEmpty(f);
 f.state.authority='allow';s.assess(request);f.state.authority='deny';assert.throws(()=>s.assess(request));assert.equal(count(f,'local_image_assessments'),1);
});
test('fresh rights before and after decode block denial, expiry, changes and replay',t=>{
 const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();const s=service(t,f,h);
 for(const state of ['deny','expired','changed']){f.state.rights=state;assert.throws(()=>s.assess(request));}assertEmpty(f);
 f.state.rights='allow';const mid=service(t,f,h,stage=>{if(stage==='after_decode')f.state.rights='changed';});assert.throws(()=>mid.assess(request));assertEmpty(f);
 f.state.rights='allow';s.assess(request);f.state.rights='changed';assert.throws(()=>s.assess(request));assert.equal(count(f,'local_image_assessments'),1);
});
test('each precommit failure rolls back both records; lost acknowledgement reconciles exact replay',t=>{
 for(const stage of ['before_result','after_result','after_audit','after_decode']){const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();
 const s=service(t,f,h,at=>{if(at===stage)throw Error('synthetic');});assert.throws(()=>s.assess(request));assertEmpty(f);
 assert.equal(service(t,f,h).assess(request).idempotent,false);}
 const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();const s=service(t,f,h,at=>{if(at==='after_commit')throw Error('lost');});
 assert.throws(()=>s.assess(request),e=>e.code==='unknown_effect');assert.equal(service(t,f,h).assess(request).idempotent,true);
});
test('tampered original fails without mutation; forged result conflicts; policy identity distinguishes rulesets',t=>{
 const f=fixture(t,{bytes:images.png});const {h,request,session}=f.prepare();const s=service(t,f,h);s.assess(request);
 assert.notEqual(IMAGE_RULESET_ID,digest({...IMAGE_RULES,version:'jpeg-png-full-decode/v2'}));
 const db=f.inspect();
 for(const table of ['local_image_assessments','local_image_assessment_audit']){assert.throws(()=>db.exec(`DELETE FROM ${table}`));assert.throws(()=>db.exec(`UPDATE ${table} SET record=record`));}
 db.exec('DROP TRIGGER image_assessments_no_update'); // Simulate privileged corruption outside supported API.
 db.prepare("UPDATE local_image_assessments SET record=json_set(record,'$.outcome','FORGED')").run();
 assert.throws(()=>s.assess(request),e=>e.code==='immutable_conflict');
 const original=readFileSync(f.file(session));original[original.length-1]^=1;writeFileSync(f.file(session),original);
 assert.throws(()=>s.assess(request));assert.equal(count(f,'local_image_assessments'),1);
});
test('independent fresh Node process reopens and reauthorizes the exact durable receipt result',t=>{
 const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();const result=service(t,f,h).assess(request);
 const script=`import {fixture} from './ci/regressions/image-assessment-fixture.mjs';import {createImageAssessmentService} from './product-os/processing/image-assessment.mjs';
 const f=fixture({after(){}},{directory:${JSON.stringify(f.root.replace(/\/originals$/,''))}});const h=f.open();const s=createImageAssessmentService({filename:f.filename,originalRoot:f.root,intakeStore:h.db,intakeService:h.service});
 console.log(JSON.stringify(s.assess(${JSON.stringify(request)})));s.close();h.media.close();h.db.close();`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',cwd:new URL('../../',import.meta.url),timeout:10000});
 assert.equal(child.status,0,child.stderr);assert.deepEqual(JSON.parse(child.stdout),{record:result.record,idempotent:true});
});
test('receipt object bound is durable without decoding or altering accepted originals',t=>{
 const f=fixture(t,{bytes:images.png,objectCount:5});const {h,request,receipt}=f.prepare();
 const result=service(t,f,h).assess(request);assert.equal(result.record.objects.length,5);
 assert.ok(result.record.objects.every(x=>x.outcome==='LIMIT_EXCEEDED'&&x.code==='object_count'));
 assert.deepEqual(h.db.readReceipt({receipt_id:receipt.receipt_id}),receipt);
});
test('distinct persisted older ruleset coexists without superseding or reusing current evidence',t=>{
 const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();const s=service(t,f,h);const current=s.assess(request).record;
 const {assessment_id,result_sha256,...basis}=current;const rules={...basis.rules,version:'synthetic-prior/v0'};
 const other={...basis,rules,ruleset_id:digest(rules)};const id=digest({tenant_id:other.tenant_id,receipt_id:other.receipt_id,event_id:other.event_id,ruleset_id:other.ruleset_id});
 const record={...other,assessment_id:id,result_sha256:digest(other)};const db=f.inspect();
 db.prepare('INSERT INTO local_image_assessments VALUES (?,?,?,?,?,?)').run(id,other.tenant_id,other.receipt_id,other.event_id,other.ruleset_id,JSON.stringify(record));
 assert.equal(s.assess(request).idempotent,true);assert.equal(count(f,'local_image_assessments'),2);
 assert.equal(db.prepare('SELECT record FROM local_image_assessments WHERE assessment_id=?').get(id).record,JSON.stringify(record));
});
test('decoder unavailability rolls back rather than saving a malformed verdict',t=>{
 const f=fixture(t,{bytes:images.png});const {h,request}=f.prepare();const s=service(t,f,h);
 const before=process.env.PATH;try{process.env.PATH='';assert.throws(()=>s.assess(request),/decoder_unavailable/);}finally{process.env.PATH=before;}
 assertEmpty(f);assert.equal(s.assess(request).record.outcome,'DECODED');
});

// Fixed synthetic single-frame APNG: explicit acTL/fcTL, one declared animation frame.
const SINGLE_FRAME_APNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAACGFjVEwAAAABAAAAALQt6aAAAAAaZmNUTAAAAAAAAAAIAAAABgAAAAAAAAAAAGQD6AAA9jzxCgAAABJJREFUeJxj/M+AHTDhEKeLBACYhQELbDCCmwAAAABJRU5ErkJggg==', 'base64');
test('single-frame APNG is unsupported despite having only one frame, with durable explicit outcome', t => {
 assert.equal(decodeImage(SINGLE_FRAME_APNG, 'image/png').outcome, 'UNSUPPORTED');
 const f = fixture(t, {bytes: SINGLE_FRAME_APNG}); const {h, request} = f.prepare();
 const s = service(t, f, h); const result = s.assess(request);
 assert.equal(result.record.outcome, 'NOT_DECODED');
 assert.equal(result.record.objects[0].detected_format, 'PNG');
 assert.equal(result.record.objects[0].outcome, 'UNSUPPORTED');
 assert.equal(result.record.objects[0].code, 'animated_or_multipage');
 assert.equal(s.assess(request).idempotent, true);
});
