import test from 'node:test';
import assert from 'node:assert/strict';
import {IMAGE_FIXTURES} from '../../sites/private-technical-demo/worker/synthetic-image-fixtures.mjs';
import {decodePreview,fixtureBytes,PREVIEW_RULES_SHA256} from '../../sites/private-technical-demo/worker/synthetic-image-codec.mjs';
import {encodePreview,previewRules,inspectPreviewPNG} from '../../product-os/processing/image-preview-encoder.mjs';
import {digest} from '../../product-os/intake/schema.mjs';
// Both runtimes consume the same immutable manifest and geometry/output contracts.
// JPEG pixel equivalence and identical compressed PNG bytes are deliberately not asserted.
for(const fixture of IMAGE_FIXTURES)test('shared synthetic manifest and contain/no-upscale geometry: '+fixture.id,async()=>{
 const source=fixtureBytes(fixture),worker=await decodePreview(source,fixture),rules=previewRules(128);
 const reference=encodePreview(Buffer.from(source),fixture.media_type,rules);
 assert.notEqual(PREVIEW_RULES_SHA256,digest(rules));
 assert.equal(worker.source_width,fixture.width);assert.equal(worker.source_height,fixture.height);
 assert.equal(worker.width,reference.info.width);assert.equal(worker.height,reference.info.height);
 assert.ok(worker.width<=fixture.width&&worker.height<=fixture.height);
 const fresh=inspectPreviewPNG(Buffer.from(worker.png),rules);assert.equal(fresh.mode,'RGBA');
 assert.equal(fresh.width,worker.width);assert.equal(fresh.height,worker.height);
 assert.equal(worker.source_sha256,fixture.sha256);
});
