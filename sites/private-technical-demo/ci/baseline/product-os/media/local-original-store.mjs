import {createHash} from 'node:crypto';
import {closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync, readSync, writeSync} from 'node:fs';
import path from 'node:path';
import {OBSERVATION_SCHEMA, canonical, digest, freeze, safeId, safeInteger,
  validateObservation, validateSession} from '../intake/schema.mjs';
import {validateReceipt} from '../intake/receipt.mjs';
import {ORIGINAL_SCHEMA, originalDigest, sha256, validateOriginal} from './schema.mjs';

const HEADER_LIMIT = 8192;
const CHUNK = 65536;
const MAX_BYTES = 104857600;
export class LocalOriginalError extends Error {
  constructor(code) { super(code); this.name = 'LocalOriginalError'; this.code = code; }
}
const fail = code => { throw new LocalOriginalError(code); };
const bindingKeys = ['tenant_id', 'session_id', 'slot', 'object_id', 'storage_locator_sha256'];
const same = (a, b, keys) => keys.every(key => a[key] === b[key]);

// Internal storage dependency: callers must authenticate before exposing these methods.
// root must be an application-owned local directory, not a shared/untrusted filesystem.
export function createLocalOriginalStore({root, intakeStore, maxObjectBytes = 10485760,
  checkpoint = () => {}}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)
    || typeof intakeStore?.readSession !== 'function'
    || typeof intakeStore?.reconcileReceipt !== 'function'
    || !Number.isSafeInteger(maxObjectBytes) || maxObjectBytes < 1 || maxObjectBytes > MAX_BYTES
    || typeof checkpoint !== 'function') fail('invalid_configuration');
  mkdirSync(root, {recursive: true});
  let closed = false;
  const checkOpen = () => { if (closed) fail('store_closed'); };
  function filename(tenant_id, object_id) {
    safeId(tenant_id, 'invalid_binding'); safeId(object_id, 'invalid_binding');
    return path.join(root, sha256(tenant_id), `${sha256(object_id)}.original`);
  }
  function bind(input, writing = false) {
    checkOpen();
    const session = validateSession(intakeStore.readSession({session_id: input.session_id}));
    const slot = session.slots.find(row => row.slot === input.slot);
    if (session.tenant_id !== input.tenant_id || !slot
      || !same(slot, input, ['slot', 'object_id', 'storage_locator_sha256'])) fail('binding_mismatch');
    if (writing && !['PENDING', 'ACCEPTED'].includes(session.state)) fail('session_not_writable');
    return session;
  }
  function scan(tenant_id, object_id, range) {
    checkOpen();
    let fd;
    try {
      fd = openSync(filename(tenant_id, object_id), constants.O_RDONLY | constants.O_NOFOLLOW);
      const size = fstatSync(fd);
      if (!size.isFile() || size.size < 6 || size.size > HEADER_LIMIT + 4 + maxObjectBytes) fail('incomplete_or_corrupt');
      const prefix = Buffer.alloc(4);
      if (readSync(fd, prefix, 0, 4, 0) !== 4) fail('incomplete_or_corrupt');
      const headerLength = prefix.readUInt32BE();
      if (headerLength < 2 || headerLength > HEADER_LIMIT) fail('incomplete_or_corrupt');
      const headerBytes = Buffer.alloc(headerLength);
      if (readSync(fd, headerBytes, 0, headerLength, 4) !== headerLength) fail('incomplete_or_corrupt');
      let header;
      try { header = JSON.parse(headerBytes.toString('utf8')); } catch { fail('incomplete_or_corrupt'); }
      if (header?.format !== 'veroxa.local-original/v1') fail('incomplete_or_corrupt');
      const original = validateOriginal(header.original);
      const observation = validateObservation(header.observation);
      if (original.tenant_id !== tenant_id || original.object_id !== object_id
        || !same(original, observation, ['tenant_id', 'object_id', 'content_sha256', 'byte_length', 'media_type'])
        || observation.storage_provider_id !== 'local.original'
        || observation.storage_object_id !== object_id
        || observation.storage_version !== 'version.1' || observation.completion_state !== 'complete'
        || original.ingestion_evidence_ref_sha256 !== digest(observation)
        || original.byte_length > maxObjectBytes
        || size.size !== 4 + headerLength + original.byte_length) fail('incomplete_or_corrupt');
      bind(observation);
      const hash = createHash('sha256');
      const scratch = Buffer.alloc(Math.min(CHUNK, original.byte_length));
      // At most one bounded range is retained; no bytes escape before full verification.
      const output = range ? Buffer.alloc(Math.min(range.length, Math.max(0, original.byte_length - range.offset))) : null;
      let offset = 0;
      while (offset < original.byte_length) {
        const n = readSync(fd, scratch, 0, Math.min(scratch.length, original.byte_length - offset), 4 + headerLength + offset);
        if (n === 0) fail('incomplete_or_corrupt');
        hash.update(scratch.subarray(0, n));
        if (output) {
          const start = Math.max(offset, range.offset);
          const end = Math.min(offset + n, range.offset + output.length);
          if (end > start) scratch.copy(output, start - range.offset, start - offset, end - offset);
        }
        offset += n;
      }
      if (hash.digest('hex') !== original.content_sha256) fail('incomplete_or_corrupt');
      return {original, observation, bytes: output};
    } finally { if (fd !== undefined) closeSync(fd); }
  }
  function putOriginal({binding, bytes, media_type, now}) {
    const session = bind(binding, true);
    safeInteger(now, 'invalid_time');
    if (now < session.issued_at || now >= session.expires_at) fail('session_expired');
    if (!Buffer.isBuffer(bytes) || bytes.length < 1
      || bytes.length > Math.min(maxObjectBytes, session.intent.max_object_bytes)
      || !session.intent.allowed_media_types.includes(media_type)) fail('limit_exceeded');
    // Snapshot caller memory before hashing or invoking trusted test checkpoints.
    const content = Buffer.from(bytes);
    const observation = validateObservation({schema_version: OBSERVATION_SCHEMA,
      ...Object.fromEntries(bindingKeys.map(key => [key, binding[key]])),
      storage_provider_id: 'local.original',
      storage_object_id: binding.object_id,
      storage_version: 'version.1', completion_state: 'complete', byte_length: content.length,
      media_type, content_sha256: sha256(content), observed_at: now});
    const basis = {schema_version: ORIGINAL_SCHEMA, tenant_id: binding.tenant_id,
      object_id: binding.object_id, object_ref_sha256: sha256(`${binding.tenant_id}/media/${binding.object_id}`),
      content_sha256: observation.content_sha256, byte_length: content.length, media_type,
      ingestion_evidence_ref_sha256: digest(observation), version: 1, recorded_at: now};
    const original = validateOriginal({...basis, original_ref_sha256: originalDigest(basis)});
    const header = Buffer.from(canonical({format: 'veroxa.local-original/v1', original, observation}));
    if (header.length > HEADER_LIMIT) fail('limit_exceeded');
    const target = filename(binding.tenant_id, binding.object_id);
    mkdirSync(path.dirname(target), {recursive: true});
    checkpoint('before_create');
    if (session.state === 'ACCEPTED') {
      const prior = scan(binding.tenant_id, binding.object_id);
      if (!same(prior.observation, observation, [...bindingKeys, 'content_sha256', 'byte_length', 'media_type'])) fail('immutable_conflict');
      return freeze({original: prior.original, observation: prior.observation, idempotent: true});
    }
    let fd;
    try { fd = openSync(target, 'wx'); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const prior = scan(binding.tenant_id, binding.object_id);
      if (!same(prior.observation, observation, [...bindingKeys, 'content_sha256', 'byte_length', 'media_type'])) fail('immutable_conflict');
      return freeze({original: prior.original, observation: prior.observation, idempotent: true});
    }
    try {
      const prefix = Buffer.alloc(4); prefix.writeUInt32BE(header.length);
      const writeAll = buffer => {
        let offset = 0;
        while (offset < buffer.length) {
          const n = writeSync(fd, buffer, offset, Math.min(CHUNK, buffer.length - offset));
          if (n < 1) fail('write_failed'); offset += n;
        }
      };
      writeAll(prefix); writeAll(header); checkpoint('after_header');
      writeAll(content); fsyncSync(fd); checkpoint('after_write');
    } finally { closeSync(fd); }
    const checked = scan(binding.tenant_id, binding.object_id);
    return freeze({original: checked.original, observation: checked.observation, idempotent: false});
  }
  function observeObject(binding) {
    bind(binding);
    const checked = scan(binding.tenant_id, binding.object_id);
    if (!same(checked.observation, binding, bindingKeys)) fail('binding_mismatch');
    return checked.observation;
  }
  function resolveMediaOriginal(input) {
    const checked = scan(input.tenant_id, input.object_id);
    if (!same(checked.original, input, ['tenant_id', 'object_id', 'content_sha256', 'byte_length', 'media_type'])) fail('binding_mismatch');
    return checked.original;
  }
  function readRange({binding, offset = 0, length = CHUNK}) {
    bind(binding);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length)
      || length < 1 || length > CHUNK) fail('invalid_range');
    const checked = scan(binding.tenant_id, binding.object_id, {offset, length});
    if (!same(checked.observation, binding, bindingKeys)) fail('binding_mismatch');
    return checked.bytes;
  }
  function reconcileOriginal(binding) {
    bind(binding);
    const {observation, original} = scan(binding.tenant_id, binding.object_id);
    if (!same(observation, binding, bindingKeys)) fail('binding_mismatch');
    const result = intakeStore.reconcileReceipt({session_id: binding.session_id});
    if (result.state !== 'COMMITTED') return freeze({state: 'STORED_UNRECEIPTED', observation, receipt_id: null});
    const receipt = validateReceipt(result.record);
    const row = receipt.object_records.find(item => item.object_id === binding.object_id);
    if (receipt.tenant_id !== binding.tenant_id || receipt.session_id !== binding.session_id || !row
      || row.original_ref_sha256 !== original.original_ref_sha256
      || !same(row, observation, ['slot', 'object_id', 'content_sha256', 'byte_length', 'media_type',
        'storage_locator_sha256', 'storage_provider_id', 'storage_object_id', 'storage_version'])) fail('receipt_mismatch');
    return freeze({state: 'RECEIPTED', observation, receipt_id: receipt.receipt_id});
  }
  return Object.freeze({putOriginal, observeObject, resolveMediaOriginal, readRange, reconcileOriginal,
    close() { closed = true; }});
}
