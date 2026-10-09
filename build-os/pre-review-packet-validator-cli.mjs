#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { planRecoveryWake, validatePreReviewPacket } from './pre-review-packet-validator.mjs';

function canonicalize(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new TypeError('number must be a safe integer');
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  const output = {};
  for (const key of Object.keys(value).sort()) output[key] = canonicalize(value[key]);
  return output;
}

function canonicalJson(value) {
  const normalized = canonicalize(value);
  const encode = item => {
    if (item === null) return 'null';
    if (typeof item === 'boolean' || typeof item === 'number' || typeof item === 'bigint') return String(item);
    if (typeof item === 'string') return JSON.stringify(item).replace(/[\u007f-\uffff]/g, character =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    if (Array.isArray(item)) return `[${item.map(encode).join(',')}]`;
    return `{${Object.keys(item).map(key => `${encode(key)}:${encode(item[key])}`).join(',')}}`;
  };
  return encode(normalized);
}

function parseLossless(raw) {
  let output = '';
  let inString = false;
  let escaped = false;
  for (let index = 0; index < raw.length;) {
    const character = raw[index];
    if (inString) {
      output += character;
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      index += 1;
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
      index += 1;
      continue;
    }
    if (character === '-' || /[0-9]/.test(character)) {
      const match = raw.slice(index).match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/);
      if (match) {
        const token = match[0];
        output += !/[.eE]/.test(token) && !Number.isSafeInteger(Number(token))
          ? `"__VXA_BIGINT__${token}"`
          : token;
        index += token.length;
        continue;
      }
    }
    output += character;
    index += 1;
  }
  return JSON.parse(output, (_key, value) =>
    typeof value === 'string' && /^__VXA_BIGINT__-?[0-9]+$/.test(value)
      ? BigInt(value.slice('__VXA_BIGINT__'.length))
      : value,
  );
}

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--input') throw new Error('usage: pre-review-packet-validator-cli.mjs --input PATH');
const raw = await readFile(args[1]);
const packet = parseLossless(raw.toString('utf8'));
if (Buffer.from(canonicalJson(packet), 'ascii').compare(raw) !== 0) throw new Error('input must be canonical ASCII JSON without final LF');
const output = packet.wake?.persisted_plan_present || packet.successor?.status === 'MISSING'
  ? planRecoveryWake(packet)
  : validatePreReviewPacket(packet);
process.stdout.write(canonicalJson(output));
