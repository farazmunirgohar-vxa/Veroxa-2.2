import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {digest, freeze, canonical, sha256} from '../intake/schema.mjs';

const implementation = digest({python_sha256: sha256(readFileSync(new URL('./image-preview.py', import.meta.url))),
  adapter_sha256: sha256(readFileSync(new URL('./image-preview-encoder.mjs', import.meta.url)))});
export const PREVIEW_RULES = freeze({version: 'pixel-preview/v1', implementation_sha256: implementation, longest_edge: 512,
  format: 'PNG', resize: 'contain-floor-no-upscale', orientation: 'exif-transpose',
  modes: ['L', 'LA', 'RGB', 'RGBA'], metadata: 'fresh-pixels-no-copied-metadata',
  resample: 'LANCZOS', compress_level: 6, decoder: 'Pillow', decoder_version: '12.3.0',
  max_input_bytes: 2097152, max_output_bytes: 2097152, max_pixels: 4000000,
  subprocess_timeout_ms: 5000});
export const PREVIEW_LIMITATIONS = Object.freeze(['Local synthetic preview only; no AI or content review',
  'No Ready, approval, publication or hosted integration',
  'Visible private content is preserved; no comprehensive sanitization claim',
  'Metadata omission is not a color-management or fidelity guarantee',
  'Subprocess bounds are not a hard OS CPU or memory sandbox']);
export function previewRules(longestEdge = 512) {
  if (!Number.isSafeInteger(longestEdge) || longestEdge < 1 || longestEdge > 512) throw Error('preview_rules');
  return freeze({...PREVIEW_RULES, longest_edge: longestEdge});
}
const fail = () => {throw Error('preview_protocol');};
const crc32 = bytes => {let crc = 0xffffffff; for (const byte of bytes) {crc ^= byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));} return (crc ^ 0xffffffff) >>> 0;};
// Check exact PNG framing, CRCs, critical dimensions and absence of metadata chunks.
export function inspectPreviewPNG(bytes, rules = PREVIEW_RULES) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 57 || bytes.length > rules.max_output_bytes
    || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) fail();
  let offset = 8, width, height, mode, idat = false, ended = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) fail();
    const n = bytes.readUInt32BE(offset), end = offset + 12 + n;
    if (end > bytes.length) fail();
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) fail();
    if (offset === 8) {
      if (type !== 'IHDR' || n !== 13) fail();
      width = bytes.readUInt32BE(offset + 8); height = bytes.readUInt32BE(offset + 12);
      mode = ({0: 'L', 2: 'RGB', 4: 'LA', 6: 'RGBA'})[bytes[offset + 17]];
      if (!width || !height || Math.max(width, height) > rules.longest_edge || !mode
        || bytes[offset + 16] !== 8 || bytes[offset + 18] !== 0 || bytes[offset + 19] !== 0 || bytes[offset + 20] !== 0) fail();
    } else if (type === 'IDAT') {if (ended || !n) fail(); idat = true;}
    else if (type === 'IEND') {if (n || !idat || end !== bytes.length) fail(); ended = true;}
    else fail();
    offset = end;
  }
  if (!ended) fail();
  return {width, height, mode};
}
export function parsePreviewProtocol(stdout, rules = PREVIEW_RULES) {
  if (!Buffer.isBuffer(stdout) || stdout.length < 5 || stdout.length > rules.max_output_bytes + 4096) fail();
  const length = stdout.readUInt32BE(0);
  if (length < 2 || length > 2048 || 4 + length >= stdout.length) fail();
  const header = stdout.subarray(4, 4 + length).toString('utf8');
  let info; try {info = JSON.parse(header); if (header !== canonical(info)) fail();} catch {fail();}
  const keys = ['protocol','decoder','decoder_version','source_format','source_width','source_height','mode','orientation','width','height','byte_length'];
  if (!info || canonical(Object.keys(info).sort()) !== canonical(keys.sort())
    || info.protocol !== 'veroxa-preview/v1' || info.decoder !== rules.decoder || info.decoder_version !== rules.decoder_version
    || !['JPEG', 'PNG'].includes(info.source_format) || !rules.modes.includes(info.mode)
    || !Number.isSafeInteger(info.source_width) || !Number.isSafeInteger(info.source_height)
    || info.source_width < 1 || info.source_height < 1 || info.source_width * info.source_height > rules.max_pixels
    || !Number.isSafeInteger(info.orientation) || info.orientation < 1 || info.orientation > 8) fail();
  const [w, h] = info.orientation >= 5 ? [info.source_height, info.source_width] : [info.source_width, info.source_height];
  const longest = Math.max(w, h), edge = rules.longest_edge;
  const expected = longest <= edge ? [w, h] : [Math.max(1, Math.floor(w * edge / longest)), Math.max(1, Math.floor(h * edge / longest))];
  const bytes = Buffer.from(stdout.subarray(4 + length));
  const actual = inspectPreviewPNG(bytes, rules);
  if (info.byte_length !== bytes.length || info.width !== expected[0] || info.height !== expected[1]
    || info.width !== actual.width || info.height !== actual.height || info.mode !== actual.mode) fail();
  return {info: freeze(info), bytes};
}
export function encodePreview(bytes, mediaType, rules = PREVIEW_RULES) {
  if (canonical(rules) !== canonical(previewRules(rules.longest_edge))) throw Error('preview_rules');
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > rules.max_input_bytes) throw Error('preview_input_limit');
  if (!['image/jpeg', 'image/png'].includes(mediaType)) throw Error('preview_media_type');
  const child = spawnSync('python3', ['-I', fileURLToPath(new URL('./image-preview.py', import.meta.url)), String(rules.longest_edge)],
    {input: bytes, timeout: rules.subprocess_timeout_ms, killSignal: 'SIGKILL', maxBuffer: rules.max_output_bytes + 4096, windowsHide: true});
  if (child.error?.code === 'ETIMEDOUT') throw Error('preview_timeout');
  if (child.error || child.signal || child.status !== 0 || child.stderr.length) throw Error('preview_decoder_failed');
  const result = parsePreviewProtocol(child.stdout, rules);
  if ((result.info.source_format === 'JPEG' ? 'image/jpeg' : 'image/png') !== mediaType) throw Error('preview_format_mismatch');
  return result;
}
export const PREVIEW_RULESET_ID = digest(PREVIEW_RULES);
