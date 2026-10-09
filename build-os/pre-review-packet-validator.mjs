import { createHash } from 'node:crypto';

const CHECK_IDS = Object.freeze([
  'C01_PATH_GRAMMAR',
  'C02_INVENTORY_EQUALITY',
  'C03_ROOT_SEPARATION',
  'C04_PHASE_STATE',
  'C05_ARTIFACT_RETENTION',
  'C06_HELPER_BINDING',
  'C07_ALLOWED_WRITES',
  'C08_AGGREGATE_ACCOUNTING',
  'C09_AUTHORITY',
  'C10_RETRY_BUDGET',
  'C11_OWNERSHIP',
  'C12_SUCCESSOR',
  'C13_EFFECT_RECONCILIATION',
  'C14_WAKE_REPLAY',
  'C15_RUNTIME_RESOURCES',
]);

const REQUIRED_KEYS = Object.freeze([
  'schema', 'packet_id', 'phase', 'candidate', 'roots', 'root_state',
  'state', 'artifacts', 'helper_invocations', 'expected_inventory',
  'actual_inventory', 'allowed_writes', 'proposed_writes', 'accounting',
  'construction_accounting', 'authority', 'retry_budget', 'ownership',
  'successor', 'effects', 'wake', 'runtime',
]);

const ALLOWED_WRITES = Object.freeze([
  'build-os/pre-review-packet-validator-cli.mjs',
  'build-os/pre-review-packet-validator.mjs',
  'ci/regressions/cont-recovery-001-source-contract.mjs',
  'ci/regressions/pre-review-packet-validator-tests.mjs',
]);

const FIXTURE_IDS = Object.freeze([
  'N01_ORDERING', 'N02_PHASE_LITERAL', 'N03_MALFORMED_PATH',
  'N04_MISSING_RAW_ARTIFACT', 'N05_HELPER_BINDING',
  'N06_DUPLICATE_CONSTRUCTION', 'N07_CONTAMINATED_ROOT',
  'N08_UNSORTED_INVENTORY', 'N09_ROOT_COLLISION',
  'N10_PHASE_OWNERSHIP', 'N11_ALLOWED_WRITE_ESCAPE',
  'N12_ACCOUNTING_MISMATCH', 'P01_PREPUBLICATION_FINAL_LIFECYCLE',
  'P02_DUPLICATE_WAKE', 'P03_MISSING_SUCCESSOR',
  'P04_RELEASED_INTERRUPTED_OWNERSHIP', 'P05_UNKNOWN_EFFECT',
  'P06_EXHAUSTED_BUDGET', 'P07_GENUINE_AUTHORITY_HOLD',
]);

const ZERO_SHA = '0'.repeat(64);
const SHA_RE = /^[0-9a-f]{64}$/;
const ID_RE = /^[A-Z0-9][A-Z0-9._-]{0,127}$/;
const RESERVED = new Set([
  'con', 'prn', 'aux', 'nul',
  ...Array.from({ length: 9 }, (_, index) => `com${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `lpt${index + 1}`),
]);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function canonicalize(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('number must be a safe integer');
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (typeof value === 'object') {
    const output = {};
    for (const key of Object.keys(value).sort()) {
      output[key] = canonicalize(value[key]);
    }
    return output;
  }
  throw new TypeError('unsupported JSON value');
}

function canonicalJson(value) {
  const normalized = canonicalize(value);
  const encode = item => {
    if (item === null) return 'null';
    if (typeof item === 'boolean' || typeof item === 'number' || typeof item === 'bigint') return String(item);
    if (typeof item === 'string') {
      return JSON.stringify(item).replace(/[\u007f-\uffff]/g, character =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
      );
    }
    if (Array.isArray(item)) return `[${item.map(encode).join(',')}]`;
    return `{${Object.keys(item).map(key => `${encode(key)}:${encode(item[key])}`).join(',')}}`;
  };
  return encode(normalized);
}

function utf8Compare(left, right) {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

function equal(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

function isSortedUniqueStrings(values) {
  return Array.isArray(values) && values.every((value, index) =>
    typeof value === 'string' && (index === 0 || utf8Compare(values[index - 1], value) < 0),
  );
}

function pathIsValid(path) {
  if (typeof path !== 'string' || path.length === 0 || Buffer.byteLength(path) > 4096) return false;
  if (path !== path.normalize('NFC')) return false;
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path) || path.includes('\\')) return false;
  const segments = path.split('/');
  if (segments.some(segment => segment.length === 0 || segment === '.' || segment === '..')) return false;
  for (const segment of segments) {
    if (Buffer.byteLength(segment) > 255 || /[ .]$/.test(segment)) return false;
    if (/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(segment)) return false;
    if (RESERVED.has(segment.split('.', 1)[0].toLocaleLowerCase('und'))) return false;
  }
  return true;
}

function validPathCollection(paths) {
  if (!Array.isArray(paths) || !paths.every(pathIsValid)) return false;
  const keys = paths.map(path => path.normalize('NFC').toLocaleLowerCase('und'));
  if (new Set(keys).size !== keys.length) return false;
  const ordered = [...keys].sort(utf8Compare);
  for (let index = 0; index < ordered.length; index += 1) {
    for (let other = index + 1; other < ordered.length; other += 1) {
      if (ordered[other].startsWith(`${ordered[index]}/`)) return false;
    }
  }
  return true;
}

function inventorySorted(rows) {
  return Array.isArray(rows) && rows.every((row, index) =>
    row && typeof row.path === 'string' && (index === 0 || utf8Compare(rows[index - 1].path, row.path) < 0),
  );
}

function decodedArtifact(artifact) {
  if (artifact?.content_encoding !== 'base64' || typeof artifact.content_base64 !== 'string') return null;
  const bytes = Buffer.from(artifact.content_base64, 'base64');
  if (bytes.toString('base64') !== artifact.content_base64) return null;
  return bytes;
}

function artifactFailure(packet) {
  if (!Array.isArray(packet.artifacts) || packet.artifacts.length === 0) return null;
  const byKind = new Map(packet.artifacts.map(artifact => [artifact.kind, artifact]));
  if (!byKind.has('RAW_INPUT')) return 'MISSING_RAW_ARTIFACT';
  const kindCode = new Map([
    ['RAW_INPUT', 'INPUT_BYTE_BINDING_MISMATCH'],
    ['CANONICAL_INPUT', 'INPUT_BYTE_BINDING_MISMATCH'],
    ['STDOUT', 'OUTPUT_BYTE_BINDING_MISMATCH'],
    ['READBACK', 'READBACK_BYTE_BINDING_MISMATCH'],
    ['RESULT_SOURCE', 'RESULT_BYTE_BINDING_MISMATCH'],
    ['RESULT_IDENTITY', 'RESULT_BYTE_BINDING_MISMATCH'],
    ['STAFF_RESULT', 'RESULT_BYTE_BINDING_MISMATCH'],
  ]);
  for (const artifact of packet.artifacts) {
    const bytes = decodedArtifact(artifact);
    if (!bytes || bytes.length !== artifact.utf8_bytes || sha256(bytes) !== artifact.sha256) {
      return kindCode.get(artifact.kind) ?? 'ARTIFACT_BYTE_BINDING_MISMATCH';
    }
  }
  return null;
}

function helperFailure(packet) {
  if (!Array.isArray(packet.helper_invocations) || packet.helper_invocations.length === 0) return null;
  const artifacts = new Map(packet.artifacts.map(artifact => [artifact.artifact_id, artifact]));
  for (const invocation of packet.helper_invocations) {
    if (invocation?.helper?.sha256 !== '53e9ea0e06dd940e1eddcf781a378c79391d6bb131988a432413ecf10b1d2afb') {
      return 'HELPER_IDENTITY_MISMATCH';
    }
    const argvArtifact = [...artifacts.values()].find(artifact => artifact.kind === 'ARGV');
    const argvBytes = argvArtifact ? decodedArtifact(argvArtifact) : null;
    if (!argvBytes || canonicalJson(invocation.argv) !== argvBytes.toString('ascii')) {
      return 'ARGV_BYTE_BINDING_MISMATCH';
    }
    if (!Array.isArray(invocation.artifact_ids) ||
        invocation.artifact_ids.some(id => !artifacts.has(id))) {
      return 'HELPER_ARTIFACT_BINDING_MISMATCH';
    }
  }
  return null;
}

function constructionDigest(components, expectedIds) {
  let body = '';
  for (const id of expectedIds) {
    for (const row of components.filter(component => component.component_id === id)) {
      body += `${id}\n${row.contribution_sha256}\n${row.contribution_count}\n`;
    }
  }
  return sha256(Buffer.from(body, 'ascii'));
}

const MAX_BOUND_BYTES = 1073741824;
const MAX_CANONICAL_BYTES = 1048576;
const MAX_COLLECTION_ITEMS = 4096;
const MAX_HELPER_INVOCATIONS = 128;
const MAX_STRING_BYTES = 4096;
const MAX_WAKE_NO_ADVANCEMENT = 1000000;
const RUNTIME_RESOURCE_BINDING_SHA256 = '9f614dbb91eabde1e058b6d2cbde3b77b4ad23280f71d985aad5226b65932da5';
const REQUIRED_AUTHORITY_EXCLUSIONS = Object.freeze(['database', 'production', 'spend']);
const REQUIRED_FINAL_ARTIFACT_KINDS = Object.freeze(['ARGV', 'CANONICAL_INPUT', 'RAW_INPUT', 'READBACK', 'RESULT_IDENTITY', 'RESULT_SOURCE', 'STAFF_RESULT', 'STDERR', 'STDOUT']);
const ENUMS = Object.freeze({
  artifactKind: ['ARGV', 'CANONICAL_INPUT', 'COMMENT_API_OBJECT', 'COMMENT_MANIFEST', 'COMMENT_RECEIPT', 'PLAN_BODY', 'RAW_INPUT', 'READBACK', 'RESULT_IDENTITY', 'RESULT_SOURCE', 'STAFF_RESULT', 'STDERR', 'STDOUT'],
  authorityStatus: ['AUTHORIZED', 'HOLD_AUTHORITY'],
  effectState: ['KNOWN_APPLIED', 'KNOWN_NONE', 'UNKNOWN_EFFECT'],
  entryType: ['DIRECTORY', 'FILE', 'OTHER', 'SYMLINK'],
  mode: ['600', '644', '755', '0600', '0644', '0755', '100644', '100755'],
  ownerState: ['ACTIVE', 'FENCED_INTERRUPTED', 'FENCED_UNKNOWN_EFFECT', 'RELEASED'],
  phase: ['FINAL', 'PREPUBLICATION'],
  priorDisposition: ['DIAGNOSE', 'HOLD', 'NONE', 'NO_ADVANCEMENT_HOLD', 'PASS', 'REPLAY'],
  rootExistence: ['ABSENT', 'DIRECTORY', 'ERROR', 'FILE', 'OTHER', 'SYMLINK'],
  rootPair: ['DISTINCT_NONOVERLAPPING', 'EQUAL_COLLISION', 'PREFIX_COLLISION'],
  subcommand: ['comment-manifest', 'dedupe-key', 'input-manifest', 'result-identity', 'validate-canonical-json'],
  successorStatus: ['MISSING', 'NOT_APPLICABLE', 'RECORDED'],
  taskState: ['ACTIVE', 'COMPLETE', 'HOLD', 'NONE', 'PLANNED'],
});
const OBJECT_KEYS = Object.freeze({
  candidate: ['sha256', 'utf8_bytes'],
  roots: ['final', 'staging'],
  root_state: ['final', 'inspection_method', 'no_follow', 'pair_relation', 'staging'],
  root_snapshot: ['entries', 'entry_count', 'existence', 'path'],
  root_entry: ['device', 'entry_type', 'inode', 'mode', 'nlink', 'relative_path', 'sha256', 'size_bytes'],
  state: ['owner_id', 'owner_state', 'supersedes', 'task_state'],
  artifact: ['artifact_id', 'command_id', 'content_base64', 'content_encoding', 'derivation', 'kind', 'mode', 'path', 'sha256', 'utf8_bytes'],
  helper_invocation: ['argv', 'artifact_ids', 'command_id', 'helper', 'python', 'subcommand'],
  executable_identity: ['absolute_path', 'bytes', 'device', 'inode', 'mode', 'sha256', 'version'],
  inventory_row: ['bytes', 'mode', 'path', 'sha256'],
  accounting: ['expected_fixture_total', 'fixture_ids', 'observed_fixture_total', 'terminal_digest'],
  construction_accounting: ['aggregate_sha256', 'aggregation_formula', 'components', 'expected_component_count', 'expected_component_ids', 'observed_component_count'],
  construction_component: ['component_id', 'contribution_count', 'contribution_sha256'],
  authority: ['allowed_actions', 'excluded_actions', 'source_comment_id', 'status'],
  retry_budget: ['attempts_total', 'attempts_used', 'forward_repairs_total', 'forward_repairs_used'],
  ownership: ['fence', 'owner_id', 'released_at', 'state'],
  successor: ['action', 'dedupe_key', 'recipient', 'status'],
  effects: ['effect_ids', 'reconciliation', 'state'],
  wake: ['dedupe_key', 'evidence_snapshot_sha256', 'persisted_plan_bytes_base64', 'persisted_plan_present', 'persisted_plan_sha256', 'pre_append_body_sha256', 'prior_disposition', 'prior_no_advancement_count', 'receipt_body_sha256', 'receipt_comment_id', 'record_version', 'requested_action', 'result_comment_id', 'result_comment_manifest_sha256', 'task_record_comment_id'],
  runtime: ['node_sha256', 'node_version', 'prlimit_sha256', 'prlimit_version', 'resource_binding_sha256'],
});

function hasExactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    equal(Object.keys(value).sort(), [...keys].sort());
}

function isSafeIntegerIn(value, minimum, maximum = Number.MAX_SAFE_INTEGER) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function isProvenanceInteger(value) {
  return (typeof value === 'bigint' && value >= 0n) || isSafeIntegerIn(value, 0);
}

function isBoundedString(value, minimum = 1, maximum = MAX_STRING_BYTES) {
  return typeof value === 'string' && Buffer.byteLength(value, 'utf8') >= minimum && Buffer.byteLength(value, 'utf8') <= maximum;
}

function isId(value) {
  return typeof value === 'string' && ID_RE.test(value) && Buffer.byteLength(value, 'utf8') <= 128;
}

function isEnum(value, values) {
  return typeof value === 'string' && values.includes(value);
}

function isTimestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));
}

function boundedArray(value, maximum = MAX_COLLECTION_ITEMS) {
  return Array.isArray(value) && value.length <= maximum;
}

function stringArray(value, { nonempty = false, sortedUnique = false, maximum = MAX_COLLECTION_ITEMS } = {}) {
  return boundedArray(value, maximum) && (!nonempty || value.length > 0) &&
    value.every(item => isBoundedString(item)) && (!sortedUnique || isSortedUniqueStrings(value));
}

function isCanonicalBase64(value) {
  if (typeof value !== 'string') return false;
  const decoded = Buffer.from(value, 'base64');
  return decoded.toString('base64') === value;
}

function isSha(value) {
  return typeof value === 'string' && SHA_RE.test(value);
}

function exactOrNullSha(value) {
  return value === null || isSha(value);
}

function exactOrNullPositiveInteger(value) {
  return value === null || isSafeIntegerIn(value, 1);
}

function closedSchemaFailure(packet) {
  const exact = [
    [packet.candidate, OBJECT_KEYS.candidate], [packet.roots, OBJECT_KEYS.roots],
    [packet.root_state, OBJECT_KEYS.root_state], [packet.root_state?.staging, OBJECT_KEYS.root_snapshot],
    [packet.root_state?.final, OBJECT_KEYS.root_snapshot], [packet.state, OBJECT_KEYS.state],
    [packet.accounting, OBJECT_KEYS.accounting], [packet.construction_accounting, OBJECT_KEYS.construction_accounting],
    [packet.authority, OBJECT_KEYS.authority], [packet.retry_budget, OBJECT_KEYS.retry_budget],
    [packet.ownership, OBJECT_KEYS.ownership], [packet.successor, OBJECT_KEYS.successor],
    [packet.effects, OBJECT_KEYS.effects], [packet.wake, OBJECT_KEYS.wake], [packet.runtime, OBJECT_KEYS.runtime],
  ];
  for (const [value, keys] of exact) if (!hasExactKeys(value, keys)) return ['C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY'];
  const arrays = [
    [packet.root_state.staging.entries, OBJECT_KEYS.root_entry], [packet.root_state.final.entries, OBJECT_KEYS.root_entry],
    [packet.artifacts, OBJECT_KEYS.artifact], [packet.helper_invocations, OBJECT_KEYS.helper_invocation],
    [packet.expected_inventory, OBJECT_KEYS.inventory_row], [packet.actual_inventory, OBJECT_KEYS.inventory_row],
    [packet.construction_accounting.components, OBJECT_KEYS.construction_component],
  ];
  for (const [values, keys] of arrays) {
    if (!Array.isArray(values) || values.some(value => !hasExactKeys(value, keys))) return ['C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY'];
    if (values.length > MAX_COLLECTION_ITEMS) return ['C01_PATH_GRAMMAR', 'COLLECTION_BOUND_EXCEEDED'];
  }
  if (Buffer.byteLength(canonicalJson(packet), 'ascii') > MAX_CANONICAL_BYTES) return ['C01_PATH_GRAMMAR', 'PACKET_SIZE_BOUND_EXCEEDED'];
  if (packet.helper_invocations.length > MAX_HELPER_INVOCATIONS) return ['C06_HELPER_BINDING', 'COLLECTION_BOUND_EXCEEDED'];
  if (packet.schema !== 'VXA-PRE-REVIEW-PACKET/v1' || !isBoundedString(packet.packet_id, 1, 128)) return ['C01_PATH_GRAMMAR', 'INVALID_BOUNDED_SCALAR'];
  if (!isEnum(packet.phase, ENUMS.phase)) return ['C04_PHASE_STATE', 'INVALID_PHASE'];
  if (!isSha(packet.candidate.sha256 ?? '') || !isSafeIntegerIn(packet.candidate.utf8_bytes, 0, MAX_BOUND_BYTES)) return ['C01_PATH_GRAMMAR', 'INVALID_BOUNDED_SCALAR'];
  if (!pathIsValid(packet.roots.staging) || !pathIsValid(packet.roots.final)) return ['C01_PATH_GRAMMAR', 'MALFORMED_PATH'];
  if (packet.root_state.inspection_method !== 'LSTAT_NO_FOLLOW_ENTRY_INVENTORY/v1' || typeof packet.root_state.no_follow !== 'boolean' || !isEnum(packet.root_state.pair_relation, ENUMS.rootPair)) return ['C03_ROOT_SEPARATION', 'INVALID_ROOT_STATE'];
  for (const snapshot of [packet.root_state.staging, packet.root_state.final]) {
    if (!pathIsValid(snapshot.path) || !isEnum(snapshot.existence, ENUMS.rootExistence) || !isSafeIntegerIn(snapshot.entry_count, 0, MAX_COLLECTION_ITEMS) || snapshot.entry_count !== snapshot.entries.length) return ['C03_ROOT_SEPARATION', 'INVALID_ROOT_ENTRY_COUNT'];
    for (const entry of snapshot.entries) {
      if (!pathIsValid(entry.relative_path) || !isEnum(entry.entry_type, ENUMS.entryType) || !isEnum(entry.mode, ENUMS.mode) || !isSafeIntegerIn(entry.size_bytes, 0, MAX_BOUND_BYTES) || !isProvenanceInteger(entry.device) || !isProvenanceInteger(entry.inode) || !isSafeIntegerIn(entry.nlink, 1) || (entry.entry_type === 'FILE' ? !isSha(entry.sha256 ?? '') : entry.sha256 !== null)) return ['C03_ROOT_SEPARATION', 'INVALID_ROOT_SCALAR'];
    }
  }
  if (!isEnum(packet.state.task_state, ENUMS.taskState) || !isEnum(packet.state.owner_state, ENUMS.ownerState) || !isId(packet.state.owner_id) || !exactOrNullSha(packet.state.supersedes)) return ['C04_PHASE_STATE', 'INVALID_STATE_SCALAR'];
  for (const artifact of packet.artifacts) {
    if (!isId(artifact.artifact_id) || !isId(artifact.command_id) || !isEnum(artifact.kind, ENUMS.artifactKind) || !pathIsValid(artifact.path) || !isEnum(artifact.mode, ENUMS.mode) || !isSafeIntegerIn(artifact.utf8_bytes, 0, MAX_BOUND_BYTES) || !isSha(artifact.sha256 ?? '') || artifact.content_encoding !== 'base64' || !isCanonicalBase64(artifact.content_base64) || !isBoundedString(artifact.derivation)) return ['C05_ARTIFACT_RETENTION', 'INVALID_ARTIFACT_FIELD'];
  }
  const artifactIds = packet.artifacts.map(artifact => artifact.artifact_id);
  if (new Set(artifactIds).size !== artifactIds.length) return ['C05_ARTIFACT_RETENTION', 'DUPLICATE_ARTIFACT_ID'];
  for (const invocation of packet.helper_invocations) {
    if (!hasExactKeys(invocation.helper, OBJECT_KEYS.executable_identity) || !hasExactKeys(invocation.python, OBJECT_KEYS.executable_identity)) return ['C01_PATH_GRAMMAR', 'UNKNOWN_OR_MISSING_NESTED_KEY'];
    if (!isId(invocation.command_id) || !isEnum(invocation.subcommand, ENUMS.subcommand) || !stringArray(invocation.argv, { nonempty: true }) || !stringArray(invocation.artifact_ids, { nonempty: true }) || new Set(invocation.artifact_ids).size !== invocation.artifact_ids.length) return ['C06_HELPER_BINDING', 'INCOMPLETE_HELPER_INVOCATION'];
    for (const executable of [invocation.helper, invocation.python]) {
      if (!isBoundedString(executable.absolute_path) || !executable.absolute_path.startsWith('/') || !isSha(executable.sha256 ?? '') || !isSafeIntegerIn(executable.bytes, 0, MAX_BOUND_BYTES) || !isEnum(executable.mode, ENUMS.mode) || !isProvenanceInteger(executable.device) || !isProvenanceInteger(executable.inode) || !isBoundedString(executable.version)) return ['C06_HELPER_BINDING', 'INVALID_EXECUTABLE_IDENTITY'];
    }
  }
  for (const row of [...packet.expected_inventory, ...packet.actual_inventory]) {
    if (!pathIsValid(row.path) || !isEnum(row.mode, ENUMS.mode) || !isSafeIntegerIn(row.bytes, 0, MAX_BOUND_BYTES) || !isSha(row.sha256 ?? '')) return ['C02_INVENTORY_EQUALITY', 'INVALID_INVENTORY_ROW'];
  }
  if (!stringArray(packet.allowed_writes, { maximum: MAX_COLLECTION_ITEMS }) || !stringArray(packet.proposed_writes, { maximum: MAX_COLLECTION_ITEMS })) return ['C07_ALLOWED_WRITES', 'COLLECTION_BOUND_EXCEEDED'];
  if (!stringArray(packet.accounting.fixture_ids, { maximum: MAX_COLLECTION_ITEMS }) || packet.accounting.expected_fixture_total !== 19 || !isSafeIntegerIn(packet.accounting.observed_fixture_total, 0, 19) || !isSha(packet.accounting.terminal_digest ?? '')) return ['C08_AGGREGATE_ACCOUNTING', 'INVALID_ACCOUNTING_FIELD'];
  const construction = packet.construction_accounting;
  if (!stringArray(construction.expected_component_ids, { nonempty: true, sortedUnique: true }) || !isSafeIntegerIn(construction.expected_component_count, 1, MAX_COLLECTION_ITEMS) || !isSafeIntegerIn(construction.observed_component_count, 0, MAX_COLLECTION_ITEMS) || construction.aggregation_formula !== 'SHA256(component_id LF contribution_sha256 LF contribution_count LF in expected id order)' || !isSha(construction.aggregate_sha256 ?? '')) return ['C08_AGGREGATE_ACCOUNTING', 'INVALID_CONSTRUCTION_FIELD'];
  for (const component of construction.components) if (!isId(component.component_id) || component.contribution_count !== 1 || !isSha(component.contribution_sha256 ?? '')) return ['C08_AGGREGATE_ACCOUNTING', 'INVALID_CONSTRUCTION_FIELD'];
  if (!isEnum(packet.authority.status, ENUMS.authorityStatus) || !isSafeIntegerIn(packet.authority.source_comment_id, 1) || !stringArray(packet.authority.allowed_actions, { nonempty: true, sortedUnique: true }) || !stringArray(packet.authority.excluded_actions, { nonempty: true, sortedUnique: true }) || REQUIRED_AUTHORITY_EXCLUSIONS.some(value => !packet.authority.excluded_actions.includes(value))) return ['C09_AUTHORITY', 'MISSING_AUTHORITY_EXCLUSIONS'];
  const budget = packet.retry_budget;
  if (!isSafeIntegerIn(budget.attempts_total, 0, 3) || !isSafeIntegerIn(budget.attempts_used, 0, budget.attempts_total) || budget.forward_repairs_total !== 2 || !isSafeIntegerIn(budget.forward_repairs_used, 0, budget.forward_repairs_total)) return ['C10_RETRY_BUDGET', 'INVALID_BUDGET_SCALAR'];
  const owner = packet.ownership;
  if (!isId(owner.owner_id) || !isEnum(owner.state, ENUMS.ownerState) || !exactOrNullSha(owner.fence) || !(owner.released_at === null || isTimestamp(owner.released_at))) return ['C11_OWNERSHIP', 'INVALID_OWNERSHIP_SCALAR'];
  const successor = packet.successor;
  if (!isEnum(successor.status, ENUMS.successorStatus)) return ['C12_SUCCESSOR', 'INVALID_SUCCESSOR'];
  if (successor.status === 'RECORDED') {
    if (!isBoundedString(successor.action) || !isBoundedString(successor.recipient) || !isSha(successor.dedupe_key ?? '')) return ['C12_SUCCESSOR', 'INCOMPLETE_RECORDED_SUCCESSOR'];
  } else if (successor.action !== null || successor.recipient !== null || successor.dedupe_key !== null) return ['C12_SUCCESSOR', 'INCONSISTENT_EMPTY_SUCCESSOR'];
  if (!isEnum(packet.effects.state, ENUMS.effectState) || !stringArray(packet.effects.effect_ids, { sortedUnique: true }) || packet.effects.effect_ids.some(value => !isSha(value)) || !isBoundedString(packet.effects.reconciliation)) return ['C13_EFFECT_RECONCILIATION', 'INVALID_EFFECTS_FIELD'];
  const wake = packet.wake;
  if (!isSafeIntegerIn(wake.task_record_comment_id, 1) || !isSha(wake.evidence_snapshot_sha256 ?? '') || !isSafeIntegerIn(wake.record_version, 0) || !(wake.requested_action === null || isBoundedString(wake.requested_action)) || !exactOrNullSha(wake.dedupe_key) || typeof wake.persisted_plan_present !== 'boolean' || typeof wake.persisted_plan_bytes_base64 !== 'string' || !exactOrNullSha(wake.persisted_plan_sha256) || !isSafeIntegerIn(wake.prior_no_advancement_count, 0, MAX_WAKE_NO_ADVANCEMENT) || !isEnum(wake.prior_disposition, ENUMS.priorDisposition) || !isSha(wake.pre_append_body_sha256 ?? '') || !exactOrNullPositiveInteger(wake.result_comment_id) || !exactOrNullSha(wake.result_comment_manifest_sha256) || !exactOrNullPositiveInteger(wake.receipt_comment_id) || !exactOrNullSha(wake.receipt_body_sha256)) return ['C14_WAKE_REPLAY', 'INVALID_WAKE_SCALAR'];
  if ((wake.persisted_plan_present && (!isCanonicalBase64(wake.persisted_plan_bytes_base64) || !isSha(wake.persisted_plan_sha256 ?? ''))) || (!wake.persisted_plan_present && (wake.persisted_plan_bytes_base64 !== '' || wake.persisted_plan_sha256 !== null)) || ((wake.result_comment_id === null) !== (wake.result_comment_manifest_sha256 === null)) || ((wake.receipt_comment_id === null) !== (wake.receipt_body_sha256 === null))) return ['C14_WAKE_REPLAY', 'INCONSISTENT_WAKE_LIFECYCLE'];
  if (![packet.runtime.node_sha256, packet.runtime.prlimit_sha256, packet.runtime.resource_binding_sha256].every(value => isSha(value ?? '')) || !isBoundedString(packet.runtime.node_version) || !isBoundedString(packet.runtime.prlimit_version)) return ['C15_RUNTIME_RESOURCES', 'INVALID_RUNTIME_FIELD'];

  if (packet.phase === 'FINAL' && packet.state.owner_state === 'ACTIVE') return ['C04_PHASE_STATE', 'FINAL_ACTIVE_OWNER'];
  if (packet.phase === 'FINAL' && !['COMPLETE', 'HOLD'].includes(packet.state.task_state)) return ['C04_PHASE_STATE', 'INVALID_FINAL_TASK_STATE'];
  if (packet.phase === 'FINAL' && !['RELEASED', 'FENCED_INTERRUPTED', 'FENCED_UNKNOWN_EFFECT'].includes(packet.state.owner_state)) return ['C04_PHASE_STATE', 'INVALID_FINAL_OWNER_STATE'];
  if (packet.phase === 'PREPUBLICATION' && !['PLANNED', 'ACTIVE', 'HOLD'].includes(packet.state.task_state)) return ['C04_PHASE_STATE', 'INVALID_PREPUBLICATION_TASK_STATE'];
  if (packet.state.owner_state !== owner.state || packet.state.owner_id !== owner.owner_id) return ['C11_OWNERSHIP', 'OWNERSHIP_MISMATCH'];
  if ((owner.state === 'ACTIVE' && (owner.released_at !== null || owner.fence !== null)) || (owner.state === 'RELEASED' && (owner.released_at === null || owner.fence !== null)) || (owner.state.startsWith('FENCED_') && !isSha(owner.fence ?? ''))) return ['C11_OWNERSHIP', 'OWNERSHIP_MISMATCH'];
  if (packet.phase === 'FINAL') {
    const kinds = [...new Set(packet.artifacts.map(artifact => artifact.kind))].sort();
    if (!REQUIRED_FINAL_ARTIFACT_KINDS.every(kind => kinds.includes(kind))) return ['C05_ARTIFACT_RETENTION', 'INCOMPLETE_FINAL_ARTIFACT_LIFECYCLE'];
    if (packet.helper_invocations.length === 0) return ['C06_HELPER_BINDING', 'EMPTY_HELPER_INVOCATIONS'];
  }
  if (wake.requested_action !== successor.action || wake.dedupe_key !== successor.dedupe_key) return ['C14_WAKE_REPLAY', 'WAKE_BINDING_MISMATCH'];
  if (packet.runtime.resource_binding_sha256 !== RUNTIME_RESOURCE_BINDING_SHA256) return ['C15_RUNTIME_RESOURCES', 'RUNTIME_RESOURCE_BINDING_MISMATCH'];
  return null;
}

function firstFailure(packet, { allowMissingSuccessor = false } = {}) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
      !equal(Object.keys(packet).sort(), [...REQUIRED_KEYS].sort()) ||
      ![
        packet.allowed_writes,
        packet.proposed_writes,
        Array.isArray(packet.expected_inventory) ? packet.expected_inventory.map(row => row.path) : null,
        Array.isArray(packet.actual_inventory) ? packet.actual_inventory.map(row => row.path) : null,
      ].every(validPathCollection)) {
    return ['C01_PATH_GRAMMAR', 'MALFORMED_PATH'];
  }

  const schemaFailure = closedSchemaFailure(packet);
  if (schemaFailure) return schemaFailure;

  if (!inventorySorted(packet.expected_inventory) || !inventorySorted(packet.actual_inventory)) {
    return ['C02_INVENTORY_EQUALITY', 'UNSORTED_INVENTORY'];
  }
  if (!equal(packet.expected_inventory, packet.actual_inventory)) {
    return ['C02_INVENTORY_EQUALITY', 'INVENTORY_MISMATCH'];
  }

  const rootState = packet.root_state;
  const rootsClean = rootState?.inspection_method === 'LSTAT_NO_FOLLOW_ENTRY_INVENTORY/v1' &&
    rootState?.no_follow === true && rootState?.pair_relation === 'DISTINCT_NONOVERLAPPING' &&
    rootState?.staging?.path === packet.roots?.staging && rootState?.final?.path === packet.roots?.final;
  if (!rootsClean) return ['C03_ROOT_SEPARATION', 'ROOT_COLLISION'];
  for (const root of [rootState.staging, rootState.final]) {
    if (root.existence !== 'ABSENT' || root.entry_count !== 0 || !equal(root.entries, [])) {
      return ['C03_ROOT_SEPARATION', 'UNTRACKED_ROOT_ENTRY'];
    }
  }

  if (!['PREPUBLICATION', 'FINAL'].includes(packet.phase)) {
    return ['C04_PHASE_STATE', 'INVALID_PHASE'];
  }
  if (packet.phase === 'FINAL' && packet.state?.owner_state === 'ACTIVE') {
    return ['C04_PHASE_STATE', 'FINAL_ACTIVE_OWNER'];
  }

  const artifactCode = artifactFailure(packet);
  if (artifactCode) return ['C05_ARTIFACT_RETENTION', artifactCode];
  const helperCode = helperFailure(packet);
  if (helperCode) return ['C06_HELPER_BINDING', helperCode];

  if (!equal(packet.allowed_writes, ALLOWED_WRITES) || !equal(packet.proposed_writes, ALLOWED_WRITES)) {
    return ['C07_ALLOWED_WRITES', 'WRITE_ESCAPE'];
  }

  const construction = packet.construction_accounting;
  const ids = construction?.expected_component_ids;
  const components = construction?.components;
  if (!isSortedUniqueStrings(ids) || !Array.isArray(components)) {
    return ['C08_AGGREGATE_ACCOUNTING', 'MISSING_CONSTRUCTION_COMPONENT'];
  }
  const observedIds = components.map(component => component.component_id);
  if (new Set(observedIds).size !== observedIds.length) {
    return ['C08_AGGREGATE_ACCOUNTING', 'DUPLICATE_CONSTRUCTION_CONTRIBUTION'];
  }
  if (!equal(observedIds, ids) || construction.expected_component_count !== ids.length ||
      construction.observed_component_count !== components.length ||
      components.some(component => component.contribution_count !== 1 || !isSha(component.contribution_sha256)) ||
      construction.aggregate_sha256 !== constructionDigest(components, ids)) {
    return ['C08_AGGREGATE_ACCOUNTING', 'MISSING_CONSTRUCTION_COMPONENT'];
  }

  if (packet.accounting?.expected_fixture_total !== 19 ||
      packet.accounting?.observed_fixture_total !== 19 || !equal(packet.accounting?.fixture_ids, FIXTURE_IDS)) {
    return ['C08_AGGREGATE_ACCOUNTING', 'ACCOUNTING_MISMATCH'];
  }
  if (packet.authority?.status !== 'AUTHORIZED') return ['C09_AUTHORITY', 'AUTHORITY_HOLD'];

  const budget = packet.retry_budget;
  if (budget?.attempts_used >= budget?.attempts_total &&
      budget?.forward_repairs_used >= budget?.forward_repairs_total) {
    return ['C10_RETRY_BUDGET', 'BUDGET_EXHAUSTED'];
  }

  const owner = packet.ownership;
  if (!owner || owner.owner_id !== packet.state?.owner_id ||
      (owner.state === 'ACTIVE' && (owner.released_at !== null || owner.fence !== null)) ||
      (owner.state === 'RELEASED' && (owner.released_at === null || owner.fence !== null)) ||
      (owner.state.startsWith('FENCED_') && !isSha(owner.fence ?? ''))) {
    return ['C11_OWNERSHIP', 'OWNERSHIP_MISMATCH'];
  }

  if (!allowMissingSuccessor && packet.successor?.status !== 'RECORDED') {
    return ['C12_SUCCESSOR', 'MISSING_SUCCESSOR'];
  }
  if (packet.effects?.state === 'UNKNOWN_EFFECT') return ['C13_EFFECT_RECONCILIATION', 'UNKNOWN_EFFECT'];

  const wake = packet.wake;
  if (!wake || !Number.isSafeInteger(wake.record_version) || wake.record_version < 0 ||
      wake.requested_action !== packet.successor?.action || wake.dedupe_key !== packet.successor?.dedupe_key) {
    return ['C14_WAKE_REPLAY', 'WAKE_BINDING_MISMATCH'];
  }

  const runtime = packet.runtime;
  if (runtime?.node_sha256 !== 'bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12' ||
      runtime?.node_version !== 'v24.19.0' ||
      runtime?.prlimit_sha256 !== 'f27cfd8c1512a4cc6541b59b80cb4cdfd6ef28c34aa21db4299b48264cd0d128' ||
      runtime?.prlimit_version !== 'prlimit from util-linux 2.39.3') {
    return ['C15_RUNTIME_RESOURCES', 'RUNTIME_MISMATCH'];
  }
  return null;
}

function plan(packet, failure, status = failure ? 'HOLD' : 'PASS', countIncrement = 0) {
  const inputBytes = Buffer.from(canonicalJson(packet), 'ascii');
  const inputSha = sha256(inputBytes);
  const planId = sha256(Buffer.concat([Buffer.from('VXA-PRE-REVIEW-PLAN/v1\n', 'ascii'), inputBytes]));
  const checkResults = [];
  const findings = [];
  const uninspected = [];
  let blocked = false;
  for (const checkId of CHECK_IDS) {
    if (blocked) {
      checkResults.push({ check_id: checkId, status: 'UNINSPECTED' });
      uninspected.push({ check_id: checkId, reason: `unsafe inspection stopped after ${failure[0]}` });
    } else if (failure && checkId === failure[0]) {
      checkResults.push({ check_id: checkId, status: 'FAIL' });
      findings.push({ check_id: checkId, path: '', code: failure[1], detail: `${failure[1]} expected failure` });
      blocked = true;
    } else {
      checkResults.push({ check_id: checkId, status: 'PASS' });
    }
  }
  const action = status === 'PASS' ? packet.successor : { action: null, recipient: null, dedupe_key: null };
  const result = {
    schema: 'VXA-PRE-REVIEW-PLAN/v1',
    packet_id: packet.packet_id,
    input_sha256: inputSha,
    plan_id: planId,
    status,
    check_results: checkResults,
    findings,
    uninspected_checks: uninspected,
    next_action: { action: action.action ?? null, recipient: action.recipient ?? null, dedupe_key: action.dedupe_key ?? null },
    wake_transition: {
      expected_record_version: packet.wake.record_version,
      new_record_version: packet.wake.record_version + (status === 'REPLAY' ? 0 : 1),
      new_no_advancement_count: packet.wake.prior_no_advancement_count + countIncrement,
      plan_to_persist_sha256: ZERO_SHA,
    },
    budget_disposition: {
      attempts_remaining: packet.retry_budget.attempts_total - packet.retry_budget.attempts_used,
      forward_repairs_remaining: 2 - packet.retry_budget.forward_repairs_used,
      consumes_budget: false,
    },
    effect_disposition: packet.effects.state === 'UNKNOWN_EFFECT' ? 'RECONCILE_FIRST' : 'NO_EFFECT',
  };
  result.wake_transition.plan_to_persist_sha256 = sha256(Buffer.from(canonicalJson(result), 'ascii'));
  return result;
}

function replayReceipt(packet) {
  const inputBytes = Buffer.from(canonicalJson(packet), 'ascii');
  const persisted = Buffer.from(packet.wake.persisted_plan_bytes_base64, 'base64');
  if (persisted.toString('base64') !== packet.wake.persisted_plan_bytes_base64 ||
      sha256(persisted) !== packet.wake.persisted_plan_sha256) {
    return plan(packet, ['C14_WAKE_REPLAY', 'MALFORMED_PERSISTED_PLAN']);
  }
  let prior;
  try {
    prior = JSON.parse(persisted.toString('ascii'));
  } catch {
    return plan(packet, ['C14_WAKE_REPLAY', 'MALFORMED_PERSISTED_PLAN']);
  }
  if (canonicalJson(prior) !== persisted.toString('ascii') || prior.schema !== 'VXA-PRE-REVIEW-PLAN/v1') {
    return plan(packet, ['C14_WAKE_REPLAY', 'MALFORMED_PERSISTED_PLAN']);
  }
  return {
    schema: 'VXA-PRE-REVIEW-REPLAY-RECEIPT/v1',
    request_input_sha256: sha256(inputBytes),
    request_identity: sha256(Buffer.concat([Buffer.from('VXA-PRE-REVIEW-REPLAY-REQUEST/v1\n', 'ascii'), inputBytes])),
    persisted_plan_sha256: sha256(persisted),
    persisted_plan_id: prior.plan_id,
    persisted_plan_canonical_base64: persisted.toString('base64'),
    record_version_unchanged: true,
    no_advancement_count_unchanged: true,
    budget_consumed: false,
    disposition: 'REPLAY_BYTE_IDENTICAL',
  };
}

export function validatePreReviewPacket(packet) {
  const snapshot = structuredClone(packet);
  return plan(snapshot, firstFailure(snapshot));
}

export function planRecoveryWake(packet) {
  const snapshot = structuredClone(packet);
  if (snapshot.wake?.persisted_plan_present === true) return replayReceipt(snapshot);
  const failure = firstFailure(snapshot, { allowMissingSuccessor: true });
  if (failure) return plan(snapshot, failure);
  if (snapshot.successor?.status === 'MISSING') {
    const count = snapshot.wake.prior_no_advancement_count;
    const status = count === 0 ? 'HOLD' : count === 1 ? 'DIAGNOSE' : 'NO_ADVANCEMENT_HOLD';
    return plan(snapshot, null, status, 1);
  }
  return plan(snapshot, null);
}
