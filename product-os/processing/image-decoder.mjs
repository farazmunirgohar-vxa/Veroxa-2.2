import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {digest, freeze} from '../intake/schema.mjs';
export const IMAGE_RULES = freeze({version: 'jpeg-png-full-decode/v1',
  max_input_bytes: 2097152, max_pixels: 4000000, max_objects: 4,
  subprocess_timeout_ms: 5000, decoder: 'Pillow', decoder_version: '12.3.0'});
export const IMAGE_RULESET_ID = digest(IMAGE_RULES);
export const IMAGE_LIMITATIONS = Object.freeze(['Technical decoding only',
  'No visual quality, semantic truth, rights approval, AI, Ready or publication decision',
  'No hard OS memory or CPU sandbox; subprocess timeout is best-effort',
  'No metadata sanitization or proof of canonical encoding; decoder may tolerate trailing bytes']);
export function decodeImage(bytes, declaredMediaType) {
  if (!Buffer.isBuffer(bytes)) throw Error('invalid_input');
  const base = {decoder: IMAGE_RULES.decoder, decoder_version: IMAGE_RULES.decoder_version,
    detected_format: null, width: null, height: null};
  if (bytes.length > IMAGE_RULES.max_input_bytes) return {...base, outcome: 'LIMIT_EXCEEDED', code: 'input_bytes'};
  if (!['image/jpeg', 'image/png'].includes(declaredMediaType)) return {...base, outcome: 'UNSUPPORTED', code: 'declared_format'};
  const child = spawnSync('python3', ['-I', fileURLToPath(new URL('./image-decoder.py', import.meta.url))],
    {input: bytes, timeout: IMAGE_RULES.subprocess_timeout_ms, killSignal: 'SIGKILL',
      maxBuffer: 16384, windowsHide: true, encoding: 'utf8'});
  if (child.error?.code === 'ETIMEDOUT') throw Error('decoder_timeout');
  if (child.error || child.signal || child.status !== 0) throw Error('decoder_unavailable');
  let result; try {result = JSON.parse(child.stdout);} catch {throw Error('decoder_unavailable');}
  if (result.decoder !== base.decoder || result.decoder_version !== base.decoder_version
    || !['DECODED', 'MALFORMED', 'LIMIT_EXCEEDED', 'UNSUPPORTED'].includes(result.outcome)) throw Error('decoder_version_or_protocol');
  if (result.outcome === 'DECODED') {
    if (!['JPEG', 'PNG'].includes(result.detected_format) || !Number.isSafeInteger(result.width)
      || !Number.isSafeInteger(result.height) || result.width < 1 || result.height < 1
      || result.width * result.height > IMAGE_RULES.max_pixels) throw Error('decoder_protocol');
    if ((result.detected_format === 'JPEG' ? 'image/jpeg' : 'image/png') !== declaredMediaType) {
      return {...result, outcome: 'MISMATCH', code: 'declared_format_mismatch'};
    }
  }
  return result;
}
