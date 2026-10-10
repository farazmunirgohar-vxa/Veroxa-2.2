import {mkdtempSync, mkdirSync, writeFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {previewFixture, syntheticImage} from '../ci/regressions/image-preview-fixture.mjs';
import {sha256} from '../product-os/intake/schema.mjs';

const destination = process.argv[2] ? path.resolve(process.argv[2]) : mkdtempSync(path.join(tmpdir(), 'veroxa-preview-demo-'));
mkdirSync(destination, {recursive: true});
const cleanups = [], source = syntheticImage({width: 960, height: 640, mode: 'RGBA', orientation: 6});
try {
  const fixture = previewFixture({after(fn) {cleanups.push(fn);}}, {bytes: source});
  const service = fixture.open(), created = service.create(fixture.input), readback = service.read(fixture.input);
  if (!created.bytes.equals(readback.bytes) || created.record.record_sha256 !== readback.record.record_sha256) throw Error('readback mismatch');
  const original = fixture.h.media.readRange({binding: fixture.binding(fixture.session), offset: 0, length: source.length});
  if (!original.equals(source)) throw Error('original changed');
  const evidence = {demo: 'SYNTHETIC LOCAL PREVIEW', source_sha256: sha256(source), source_byte_length: source.length,
    source_dimensions: [960,640], source_exif_orientation: 6, preview_sha256: sha256(readback.bytes),
    preview_byte_length: readback.bytes.length,
    preview_dimensions: [readback.record.evidence.encoding.width, readback.record.evidence.encoding.height],
    exact_original_preserved: true, same_preview_on_authorized_read: true, record: readback.record};
  writeFileSync(path.join(destination, 'synthetic-original.png'), source, {flag: 'wx'});
  writeFileSync(path.join(destination, 'synthetic-preview.png'), readback.bytes, {flag: 'wx'});
  writeFileSync(path.join(destination, 'evidence.json'), JSON.stringify(evidence, null, 2)+'\n', {flag: 'wx'});
  const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Veroxa • synthetic preview evidence</title><style>
body{font:16px/1.55 system-ui,sans-serif;background:#07111f;color:#e7eef8;margin:0;padding:36px;max-width:1080px;margin:auto}h1{font-size:32px}small,.muted{color:#a7b8ca}.badge{padding:9px 14px;background:#354522;border:1px solid #809d4e;border-radius:10px;display:inline-block}.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}.panel{background:#122236;border:1px solid #2c425e;border-radius:16px;padding:22px;overflow-wrap:anywhere}.checker{background:repeating-conic-gradient(#dedede 0% 25%,#fff 0% 50%) 50%/24px 24px;border-radius:8px;padding:10px;min-height:300px;display:flex;align-items:center;justify-content:center}img{max-width:100%;max-height:420px;object-fit:contain}code{font-size:12px}a{color:#80caff}@media(max-width:700px){body{padding:18px}.grid{grid-template-columns:1fr}}
</style><p class="badge">LOCAL SYNTHETIC EVIDENCE SNAPSHOT</p><h1>A viewable preview, with its original preserved.</h1>
<p>Generated colored shapes and text only. No AI, content review, approval, Ready package or publication.</p>
<div class="grid"><section class="panel"><h2>Preserved source</h2><div class="checker"><img src="synthetic-original.png" alt="Synthetic asymmetric colored shapes, shown with source orientation metadata"></div>
<p>Stored raster: 960 × 640. EXIF orientation: 6.<br>Browsers may apply the source orientation metadata.</p><small>SHA-256</small><br><code>${evidence.source_sha256}</code></section>
<section class="panel"><h2>Persisted PNG preview</h2><div class="checker"><img src="synthetic-preview.png" alt="Portrait preview after orientation, with transparent regions preserved"></div>
<p>${evidence.preview_dimensions.join(' × ')} pixels • ${evidence.preview_byte_length} bytes<br>EXIF orientation applied; no copied EXIF, text or ICC chunks.</p><small>SHA-256</small><br><code>${evidence.preview_sha256}</code></section></div>
<section class="panel" style="margin-top:24px"><h2>Exact evidence</h2><p>Original reference<br><code>${escape(readback.record.derivative.parent_ref_sha256)}</code></p>
<p>Preview identity<br><code>${escape(readback.record.preview_id)}</code></p><p>Assessment<br><code>${escape(readback.record.evidence.identity.assessment_id)}</code></p>
<p>Stored PNG, derivative evidence and audit were committed together in local SQLite. A fresh authorized read returned the same bytes. The synthetic rights fixture explicitly allows crop_resize for internal review.</p>
<p><a href="evidence.json">Open full evidence JSON</a></p></section>
<p class="muted">This exported snapshot has no login or runtime rights gate. It is for synthetic inspection only. Live component reads recheck rights; already exported copies cannot be recalled. Visible private content would remain in pixels. Metadata omission is not comprehensive sanitization. No hosted integration, provider, customer media or publication is involved. Subprocess bounds are not a hard OS sandbox.</p></html>`;
  writeFileSync(path.join(destination, 'index.html'), html, {flag: 'wx'});
  console.log(JSON.stringify({directory: destination, preview_sha256: evidence.preview_sha256, dimensions: evidence.preview_dimensions}));
} finally {for (const cleanup of cleanups.reverse()) cleanup();}
