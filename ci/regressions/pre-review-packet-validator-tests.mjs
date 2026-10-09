import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { planRecoveryWake, validatePreReviewPacket } from '../../build-os/pre-review-packet-validator.mjs';

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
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

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

const args = process.argv.slice(2);
const value = flag => {
  const index = args.indexOf(flag);
  assert.notEqual(index, -1, `missing ${flag}`);
  return args[index + 1];
};
const oraclePath = value('--oracle');
const shardIndex = Number(value('--shard-index'));
const shardCount = Number(value('--shard-count'));
assert.equal(shardCount, 5);
assert.ok(Number.isInteger(shardIndex) && shardIndex >= 0 && shardIndex < shardCount);

const oracleRaw = await readFile(oraclePath);
const oracle = parseLossless(oracleRaw.toString('utf8'));
const cases = oracle.fixtures.flatMap(fixture => fixture.cases.map(testCase => ({ fixture_id: fixture.fixture_id, ...testCase })));
assert.equal(cases.length, 39);

let executed = 0;
for (const [index, testCase] of cases.entries()) {
  if (index % shardCount !== shardIndex) continue;
  const inputBytes = Buffer.from(canonicalJson(testCase.input), 'ascii');
  assert.deepEqual(inputBytes, Buffer.from(testCase.input_canonical_base64, 'base64'));
  assert.equal(sha256(inputBytes), testCase.input_sha256);
  const actual = testCase.fixture_id === 'P02_DUPLICATE_WAKE'
    ? planRecoveryWake(testCase.input)
    : validatePreReviewPacket(testCase.input);
  const actualBytes = Buffer.from(canonicalJson(actual), 'ascii');
  const expectedBytes = Buffer.from(
    testCase.expected_output_kind === 'REPLAY_RECEIPT'
      ? testCase.expected_replay_receipt_canonical_base64
      : testCase.expected_plan_canonical_base64,
    'base64',
  );
  assert.deepEqual(actualBytes, expectedBytes, `${testCase.case_id} output bytes`);
  assert.equal(sha256(actualBytes), testCase.expected_output_sha256, `${testCase.case_id} output hash`);
  executed += 1;
}

let repairRegressionsExecuted = 0;
if (shardIndex === 0) {
  const finalPositive = cases.find(testCase => testCase.case_id === 'P01-final-pass').input;
  const clone = value => structuredClone(value);
  const expectHold = (name, mutate, checkId, code) => {
    const packet = clone(finalPositive);
    mutate(packet);
    const result = validatePreReviewPacket(packet);
    assert.equal(result.status, 'HOLD', name);
    assert.deepEqual(result.findings, [{ check_id: checkId, path: '', code, detail: `${code} expected failure` }], name);
    repairRegressionsExecuted += 1;
  };
  expectHold('CR8-001 nested unknown key', packet => { packet.candidate.unexpected_nested_key = 1; }, 'C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY');
  expectHold('CR8-001 nested missing key', packet => { delete packet.candidate.sha256; }, 'C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY');
  expectHold('CR8-001 nested array-object missing key', packet => { delete packet.artifacts[0].derivation; }, 'C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY');
  expectHold('CR8-001 executable unknown key', packet => { packet.helper_invocations[0].python.unexpected = true; }, 'C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY');
  expectHold('CR8-001 FINAL invalid task state', packet => { packet.state.task_state = 'PLANNED'; packet.state.owner_state = 'RELEASED'; }, 'C04_PHASE_STATE', 'INVALID_FINAL_TASK_STATE');
  expectHold('CR8-001 PREPUBLICATION COMPLETE task state', packet => { packet.phase = 'PREPUBLICATION'; packet.state.task_state = 'COMPLETE'; packet.state.owner_state = 'ACTIVE'; packet.ownership.state = 'ACTIVE'; packet.ownership.released_at = null; }, 'C04_PHASE_STATE', 'INVALID_PREPUBLICATION_TASK_STATE');
  expectHold('CR8-001 invalid task enum', packet => { packet.state.task_state = 'DONE'; }, 'C04_PHASE_STATE', 'INVALID_STATE_SCALAR');
  expectHold('CR8-001 state ownership mismatch', packet => { packet.state.owner_state = 'FENCED_INTERRUPTED'; }, 'C11_OWNERSHIP', 'OWNERSHIP_MISMATCH');
  expectHold('CR8-001 owner enum', packet => { packet.ownership.state = 'GONE'; }, 'C11_OWNERSHIP', 'INVALID_OWNERSHIP_SCALAR');
  expectHold('CR8-001 RECORDED missing action', packet => { packet.successor.action = null; packet.wake.requested_action = null; }, 'C12_SUCCESSOR', 'INCOMPLETE_RECORDED_SUCCESSOR');
  expectHold('CR8-001 empty successor carries action', packet => { packet.successor.status = 'MISSING'; }, 'C12_SUCCESSOR', 'INCONSISTENT_EMPTY_SUCCESSOR');
  expectHold('CR8-001 FINAL incomplete lifecycle', packet => { packet.artifacts = packet.artifacts.filter(artifact => artifact.kind !== 'STAFF_RESULT'); }, 'C05_ARTIFACT_RETENTION', 'INCOMPLETE_FINAL_ARTIFACT_LIFECYCLE');
  expectHold('CR8-001 empty artifact lifecycle', packet => { packet.artifacts = []; }, 'C05_ARTIFACT_RETENTION', 'INCOMPLETE_FINAL_ARTIFACT_LIFECYCLE');
  expectHold('CR8-001 artifact kind enum', packet => { packet.artifacts[0].kind = 'OTHER'; }, 'C05_ARTIFACT_RETENTION', 'INVALID_ARTIFACT_FIELD');
  expectHold('CR8-001 duplicate artifact identity', packet => { packet.artifacts[1].artifact_id = packet.artifacts[0].artifact_id; }, 'C05_ARTIFACT_RETENTION', 'DUPLICATE_ARTIFACT_ID');
  expectHold('CR8-001 empty helper invocations', packet => { packet.helper_invocations = []; }, 'C06_HELPER_BINDING', 'EMPTY_HELPER_INVOCATIONS');
  expectHold('CR8-001 effects enum', packet => { packet.effects.state = 'MAYBE'; }, 'C13_EFFECT_RECONCILIATION', 'INVALID_EFFECTS_FIELD');
  expectHold('CR8-001 invalid effect id', packet => { packet.effects.effect_ids = ['bad']; }, 'C13_EFFECT_RECONCILIATION', 'INVALID_EFFECTS_FIELD');
  expectHold('CR8-001 retry attempts fixed maximum', packet => { packet.retry_budget.attempts_total = 4; }, 'C10_RETRY_BUDGET', 'INVALID_BUDGET_SCALAR');
  expectHold('CR8-001 retry used exceeds total', packet => { packet.retry_budget.attempts_used = 2; }, 'C10_RETRY_BUDGET', 'INVALID_BUDGET_SCALAR');
  expectHold('CR8-001 repair total fixed two', packet => { packet.retry_budget.forward_repairs_total = 3; }, 'C10_RETRY_BUDGET', 'INVALID_BUDGET_SCALAR');
  expectHold('CR8-001 repair used exceeds total', packet => { packet.retry_budget.forward_repairs_used = 3; }, 'C10_RETRY_BUDGET', 'INVALID_BUDGET_SCALAR');
  expectHold('CR8-001 wake upper bound', packet => { packet.wake.prior_no_advancement_count = 1000001; }, 'C14_WAKE_REPLAY', 'INVALID_WAKE_SCALAR');
  expectHold('CR8-001 wake result pair', packet => { packet.wake.result_comment_id = 1; }, 'C14_WAKE_REPLAY', 'INCONSISTENT_WAKE_LIFECYCLE');
  expectHold('CR8-001 wake persisted pair', packet => { packet.wake.persisted_plan_present = true; }, 'C14_WAKE_REPLAY', 'INCONSISTENT_WAKE_LIFECYCLE');
  expectHold('CR8-001 runtime drift', packet => { packet.runtime.resource_binding_sha256 = '0'.repeat(64); }, 'C15_RUNTIME_RESOURCES', 'RUNTIME_RESOURCE_BINDING_MISMATCH');
  expectHold('CR8-001 missing authority exclusions', packet => { packet.authority.excluded_actions = []; }, 'C09_AUTHORITY', 'MISSING_AUTHORITY_EXCLUSIONS');
  expectHold('CR8-002 unsafe candidate bytes', packet => { packet.candidate.utf8_bytes = 9007199254740992n; }, 'C01_PATH_GRAMMAR', 'INVALID_BOUNDED_SCALAR');
  expectHold('CR8-002 over one GiB candidate', packet => { packet.candidate.utf8_bytes = 1073741825; }, 'C01_PATH_GRAMMAR', 'INVALID_BOUNDED_SCALAR');
  expectHold('CR8-002 over one GiB artifact', packet => { packet.artifacts[0].utf8_bytes = 1073741825; }, 'C05_ARTIFACT_RETENTION', 'INVALID_ARTIFACT_FIELD');
  expectHold('CR8-002 over one GiB inventory', packet => { packet.actual_inventory[0].bytes = 1073741825; }, 'C02_INVENTORY_EQUALITY', 'INVALID_INVENTORY_ROW');
  expectHold('CR8-002 over one GiB executable', packet => { packet.helper_invocations[0].python.bytes = 1073741825; }, 'C06_HELPER_BINDING', 'INVALID_EXECUTABLE_IDENTITY');
  expectHold('CR8-002 string bound', packet => { packet.effects.reconciliation = 'x'.repeat(4097); }, 'C13_EFFECT_RECONCILIATION', 'INVALID_EFFECTS_FIELD');
  expectHold('CR8-002 argv string bound', packet => { packet.helper_invocations[0].argv[0] = 'x'.repeat(4097); }, 'C06_HELPER_BINDING', 'INCOMPLETE_HELPER_INVOCATION');
  expectHold('CR8-002 collection bound', packet => { packet.effects.effect_ids = Array.from({ length: 4097 }, (_, index) => index.toString(16).padStart(64, '0')); }, 'C13_EFFECT_RECONCILIATION', 'INVALID_EFFECTS_FIELD');
  expectHold('CR8-002 helper collection fixed maximum', packet => { packet.helper_invocations = Array.from({ length: 129 }, () => clone(packet.helper_invocations[0])); }, 'C06_HELPER_BINDING', 'COLLECTION_BOUND_EXCEEDED');
  expectHold('CR8-002 canonical packet byte maximum', packet => { packet.artifacts[0].content_base64 = 'AAAA'.repeat(262145); }, 'C01_PATH_GRAMMAR', 'PACKET_SIZE_BOUND_EXCEEDED');
  for (const boundary of [0, 1073741824]) {
    const packet = clone(finalPositive);
    packet.candidate.utf8_bytes = boundary;
    assert.equal(validatePreReviewPacket(packet).status, 'PASS', `candidate byte boundary ${boundary}`);
    repairRegressionsExecuted += 1;
  }
  for (const boundary of [0, 1000000]) {
    const packet = clone(finalPositive);
    packet.wake.prior_no_advancement_count = boundary;
    assert.equal(validatePreReviewPacket(packet).status, 'PASS', `wake count boundary ${boundary}`);
    repairRegressionsExecuted += 1;
  }
  const provenancePacket = clone(finalPositive);
  assert.equal(provenancePacket.helper_invocations[0].python.inode, 9223372036855188965n);
  assert.equal(validatePreReviewPacket(provenancePacket).status, 'PASS', 'lossless provenance sentinel');
  repairRegressionsExecuted += 1;
  assert.ok(finalPositive.candidate && typeof finalPositive.candidate.sha256 === 'string');
  assert.ok(Array.isArray(finalPositive.root_state.staging.entries));
  assert.ok(finalPositive.artifacts.length > 0 && typeof finalPositive.artifacts[0].sha256 === 'string');
  assert.ok(finalPositive.helper_invocations.length > 0 && typeof finalPositive.helper_invocations[0].python.sha256 === 'string');
  assert.ok(finalPositive.actual_inventory.length > 0 && typeof finalPositive.actual_inventory[0].sha256 === 'string');
  assert.ok(typeof finalPositive.accounting.terminal_digest === 'string');
  assert.ok(typeof finalPositive.construction_accounting.aggregate_sha256 === 'string');
  assert.ok(finalPositive.construction_accounting.components.length > 0 && typeof finalPositive.construction_accounting.components[0].contribution_sha256 === 'string');
  assert.ok(typeof finalPositive.successor.dedupe_key === 'string');
  assert.ok(Array.isArray(finalPositive.effects.effect_ids));
  assert.ok(typeof finalPositive.wake.evidence_snapshot_sha256 === 'string');
  assert.ok(typeof finalPositive.runtime.node_sha256 === 'string');
  expectHold('CR8-001 wrong-type candidate SHA', packet => { packet.candidate.sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C01_PATH_GRAMMAR', 'INVALID_BOUNDED_SCALAR');
  expectHold('CR8-001 wrong-type root-entry SHA', packet => { packet.root_state.staging.existence = 'DIRECTORY'; packet.root_state.staging.entry_count = 1; packet.root_state.staging.entries = [{ device: 1n, entry_type: 'FILE', inode: 2n, mode: '600', nlink: 1, relative_path: 'synthetic.bin', sha256: 'a'.repeat(64), size_bytes: 0 }]; packet.root_state.staging.entries[0].sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C03_ROOT_SEPARATION', 'INVALID_ROOT_SCALAR');
  expectHold('CR8-001 wrong-type artifact SHA', packet => { packet.artifacts[0].sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C05_ARTIFACT_RETENTION', 'INVALID_ARTIFACT_FIELD');
  expectHold('CR8-001 wrong-type executable SHA', packet => { packet.helper_invocations[0].python.sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C06_HELPER_BINDING', 'INVALID_EXECUTABLE_IDENTITY');
  expectHold('CR8-001 wrong-type inventory SHA', packet => { packet.actual_inventory[0].sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C02_INVENTORY_EQUALITY', 'INVALID_INVENTORY_ROW');
  expectHold('CR8-001 wrong-type accounting SHA', packet => { packet.accounting.terminal_digest = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C08_AGGREGATE_ACCOUNTING', 'INVALID_ACCOUNTING_FIELD');
  expectHold('CR8-001 wrong-type construction aggregate SHA', packet => { packet.construction_accounting.aggregate_sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C08_AGGREGATE_ACCOUNTING', 'INVALID_CONSTRUCTION_FIELD');
  expectHold('CR8-001 wrong-type construction contribution SHA', packet => { packet.construction_accounting.components[0].contribution_sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C08_AGGREGATE_ACCOUNTING', 'INVALID_CONSTRUCTION_FIELD');
  expectHold('CR8-001 wrong-type successor SHA', packet => { packet.successor.dedupe_key = 1234567890123456789012345678901234567890123456789012345678901234n; packet.wake.dedupe_key = packet.successor.dedupe_key; }, 'C12_SUCCESSOR', 'INCOMPLETE_RECORDED_SUCCESSOR');
  expectHold('CR8-001 wrong-type effect SHA', packet => { packet.effects.effect_ids = [1234567890123456789012345678901234567890123456789012345678901234n]; }, 'C13_EFFECT_RECONCILIATION', 'INVALID_EFFECTS_FIELD');
  expectHold('CR8-001 wrong-type wake SHA', packet => { packet.wake.evidence_snapshot_sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C14_WAKE_REPLAY', 'INVALID_WAKE_SCALAR');
  expectHold('CR8-001 wrong-type runtime SHA', packet => { packet.runtime.node_sha256 = 1234567890123456789012345678901234567890123456789012345678901234n; }, 'C15_RUNTIME_RESOURCES', 'INVALID_RUNTIME_FIELD');
}

process.stdout.write(canonicalJson({
  schema: 'CONT-RECOVERY-001-TEST-SHARD/v1',
  shard_count: shardCount,
  shard_index: shardIndex,
  cases_executed: executed,
  repair_regressions_executed: repairRegressionsExecuted,
  result: 'PASS',
}));
