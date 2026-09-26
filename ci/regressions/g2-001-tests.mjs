import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  SCHEMA_VERSIONS, FEATURE_FLAGS, computeEvidenceDigest, createAuthorityDeriver,
  validateBridgeEvidence, validateMembership
} from '../../product-os/identity/index.mjs';
import {
  ADMITTED_PATHS, PREDECESSOR, inventory, validateInventory,
  matchesConditionalAmendmentCheck, matchesObservedSkippedCheckException, validateContractMetadata, validateExecutableSurface,
  validateGenericity, validateSource, validateTaskRecord
} from './g2-001-source-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 2_000_000_000;
const digest64 = 'a'.repeat(64);

function coreFixture({service = false} = {}) {
  const humanIdentity = service ? null : {
    schema_version: SCHEMA_VERSIONS.humanIdentity,
    kind: 'human',
    identity_id: 'person.synthetic-001',
    status: 'active',
    identity_version: 1
  };
  const serviceIdentity = service ? {
    schema_version: SCHEMA_VERSIONS.serviceIdentity,
    kind: 'product_service',
    service_id: 'service.synthetic-001',
    status: 'active',
    service_version: 1,
    service_class: 'identity_reader',
    plane: 'product'
  } : null;
  const membership = service ? null : {
    schema_version: SCHEMA_VERSIONS.membership,
    kind: 'membership',
    membership_id: 'membership.synthetic-001',
    identity_id: humanIdentity.identity_id,
    status: 'active',
    membership_version: 1,
    feature_flags: {...FEATURE_FLAGS}
  };
  const roleEvidence = service ? null : {
    schema_version: SCHEMA_VERSIONS.roleEvidence,
    kind: 'role_evidence',
    membership_id: membership.membership_id,
    role: 'restaurant_owner',
    status: 'active',
    role_evidence_version: 1
  };
  const session = {
    schema_version: SCHEMA_VERSIONS.sessionEvidence,
    kind: 'session_evidence',
    issuer: 'issuer.synthetic',
    subject: service ? serviceIdentity.service_id : humanIdentity.identity_id,
    audience: 'product.identity',
    issued_at: NOW - 10,
    expires_at: NOW + 300,
    session_id: service ? 'session.service-001' : 'session.human-001',
    session_version: 1,
    authentication_class: service ? 'service_assertion' : 'owner_login',
    revocation_state: 'active',
    role_evidence_version: 1,
    nonce: service ? 'nonce.service-001' : 'nonce.human-001'
  };
  return {humanIdentity, membership, roleEvidence, serviceIdentity, session};
}

function signedFixture(options) {
  const core = coreFixture(options);
  return {...core, session: {...core.session, evidence_digest: computeEvidenceDigest(core)}};
}

function deriver({authenticated = true} = {}) {
  return createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence: evidence => ({authenticated, evidence_digest: evidence.evidence_digest})
  });
}

const clone = value => structuredClone(value);
const taskRecord = () => JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-001.json'), 'utf8'));
const contractRecord = () => fs.readFileSync(path.join(root, 'docs/contracts/ARCH-IDENTITY.md'), 'utf8');
const rejectsTaskMutation = (mutate, pattern) => {
  const task = taskRecord();
  mutate(task);
  assert.throws(() => validateTaskRecord(task), pattern);
};
const resign = value => {
  const changed = clone(value);
  const {evidence_digest: ignored, ...session} = changed.session;
  changed.session = session;
  const digest = computeEvidenceDigest(changed);
  changed.session = {...session, evidence_digest: digest};
  return changed;
};

const repair5Markers = Object.freeze({
  schema: 'export const SCHEMA_VERSIONS export function validateHumanIdentity export function validateServiceIdentity export function validateMembership export function validateRoleEvidence export function validateSessionEvidence',
  authority: 'export class AuthorityDeniedError export function computeEvidenceDigest export function createAuthorityDeriver',
  index: 'export {x'
});
const repair5RegexSources = wrap => ({
  'product-os/identity/schema.mjs': wrap(repair5Markers.schema),
  'product-os/identity/authority.mjs': wrap(repair5Markers.authority),
  'product-os/identity/index.mjs': wrap(repair5Markers.index)
});
const repair5RealExports = suffix => ({
  'product-os/identity/schema.mjs': `export const SCHEMA_VERSIONS={}; export function validateHumanIdentity(){} export function validateServiceIdentity(){} export function validateMembership(){} export function validateRoleEvidence(){} export function validateSessionEvidence(){} ${suffix}`,
  'product-os/identity/authority.mjs': 'export class AuthorityDeniedError{} export function computeEvidenceDigest(){} export function createAuthorityDeriver(){}',
  'product-os/identity/index.mjs': 'export {}'
});
const assertClassicScriptsParse = sources => {
  for (const [file, source] of Object.entries(sources)) {
    assert.doesNotThrow(() => new vm.Script(source, {filename: file}), `executable parser rejected ${file}`);
  }
};
const assertModuleParses = source => {
  const parsed = spawnSync(process.execPath, [
    '--experimental-vm-modules', '--no-warnings', '--input-type=module', '-e',
    "import vm from 'node:vm'; let source=''; process.stdin.setEncoding('utf8'); for await (const chunk of process.stdin) source += chunk; new vm.SourceTextModule(source);"
  ], {
    input: source,
    encoding: 'utf8'
  });
  assert.equal(parsed.status, 0, parsed.stderr || parsed.stdout);
};

const denied = (operation, code) => assert.throws(operation, error => error?.code === code);

test('exact predecessor and nine-path candidate scope validate', () => {
  const result = validateSource(root);
  assert.deepEqual(result.base, PREDECESSOR);
  assert.equal(result.candidate.files, 421);
  assert.deepEqual(result.additions.map(row => row.path).sort(), [...ADMITTED_PATHS]);
});

test('inventory rejects an unauthorized path', () => {
  const rows = inventory(root);
  rows.push({path: 'outside.txt', mode: '644', bytes: 1, sha256: digest64, git_blob: 'b'.repeat(40)});
  assert.throws(() => validateInventory(rows), /G2_SCOPE_UNAUTHORIZED_PATH/);
});

test('inventory rejects predecessor mutation', () => {
  const rows = inventory(root).map(row => row.path === 'README.md' ? {...row, sha256: digest64} : row);
  assert.throws(() => validateInventory(rows), /G2_PREDECESSOR_IDENTITY_MISMATCH/);
});

test('inventory rejects a missing admitted path', () => {
  const rows = inventory(root).filter(row => row.path !== ADMITTED_PATHS[0]);
  assert.throws(() => validateInventory(rows), /G2_SCOPE_MISSING/);
});

test('task metadata contains stable source facts and delegates live lifecycle state to issue 126', () => {
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-001.json'), 'utf8'));
  assert.equal(validateTaskRecord(task), true);
  assert.equal(task.artifact_status, 'IMPLEMENTED_SOURCE_CONTRACT');
  assert.equal(task.authority.live_lifecycle_authority, 'GITHUB_ISSUE');
  assert.equal(task.authority.issue, 126);
  assert.ok(!Object.hasOwn(task, 'publication'));
  assert.ok(!Object.hasOwn(task, 'acceptance'));
  assert.ok(!Object.hasOwn(task, 'status'));
});

test('task metadata rejects the observed obsolete pre-publication phase projection', () => {
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-001.json'), 'utf8'));
  for (const [key, value] of [
    ['status', 'SOURCE_CANDIDATE_AWAITING_INDEPENDENT_REVIEW'],
    ['publication', 'LOCKED'],
    ['acceptance', 'PENDING_FRESH_INDEPENDENT_REVIEW']
  ]) {
    assert.throws(() => validateTaskRecord({...task, [key]: value}), /G2_TASK_(?:RECORD_KEYS|VOLATILE_LIFECYCLE)/);
  }
});

test('task metadata preserves the installed-app check and rejects false zero/no-contact claims', () => {
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-001.json'), 'utf8'));
  const check = task.publication_evidence.observed_check_run;
  assert.deepEqual(
    {id: check.id, name: check.name, status: check.status, conclusion: check.conclusion},
    {id: 107371517666, name: 'Supabase Preview', status: 'completed', conclusion: 'skipped'}
  );
  assert.match(check.classification, /WITHOUT_DATABASE_OR_PREVIEW_RUNTIME/);
  assert.match(task.publication_evidence.effect_statement, /external metadata write/);
  assert.throws(() => validateTaskRecord({...task, unintended_effects: 0}), /G2_TASK_(?:RECORD_KEYS|FALSE_ZERO_EFFECT)/);
  assert.throws(() => validateTaskRecord({...task, provider_contact: false}), /G2_TASK_(?:RECORD_KEYS|FALSE_NO_CONTACT)/);
});

test('task metadata enforces the narrow branch-only publication and effect fence', () => {
  const task = JSON.parse(fs.readFileSync(path.join(root, 'docs/tasks/G2-001.json'), 'utf8'));
  assert.equal(task.publication_fence.transport, 'PRIVATE_BRANCH_ONLY_COMMIT_NO_PR_EVENT');
  assert.equal(task.publication_fence.update_or_open_pull_request, false);
  assert.equal(task.publication_fence.alter_installed_app_configuration, false);
  assert.deepEqual(task.publication_fence.blocking_conditions, ['ANY_PROVIDER_CHECK_EXCEPT_EXACT_OBSERVED_OR_ONE_CONDITIONAL_SKIPPED_RUN', 'ANY_UNCERTAIN_EFFECT']);
  assert.deepEqual(task.publication_fence.required_readback, [
    'checks_api', 'actions', 'commit_statuses', 'branch', 'commit', 'tree', 'parent', 'all_files', 'supabase_branches'
  ]);
  const weakened = clone(task);
  weakened.publication_fence.blocking_conditions = ['ANY_UNCERTAIN_EFFECT'];
  assert.throws(() => validateTaskRecord(weakened), /G2_TASK_PUBLICATION_FENCE/);
});

test('Repair35 exception matches only the observed skipped metadata check readback', () => {
  const task = taskRecord();
  const readback = {
    commit: 'c7fad6486e432b64251bdc5bc76526fd3fbcb491',
    checks: [{id: 108470246511, name: 'Supabase Preview', app_id: 330661,
      status: 'completed', conclusion: 'skipped', suite_id: 98207332058,
      summary: 'This git branch is not associated with any Supabase Branch. You can open a PR to create a new branch.'}],
    actions_runs: 0, commit_statuses: 0, supabase_project_id: 'deahvxuvootrnqjgggvu',
    associated_preview_branch: false, preview_project_status: 'INACTIVE', uncertain_effect: false
  };
  assert.equal(matchesObservedSkippedCheckException(task, readback), true);
  const changes = [
    value => { value.commit = '1a32e332b01acaac462ccfd95fc4808b23b3493d'; },
    value => { value.checks = []; },
    value => { value.checks.push({...value.checks[0], id: 108470246512}); },
    value => { value.checks[0].id = 107371517666; },
    value => { value.checks[0].status = 'in_progress'; },
    value => { value.checks[0].conclusion = 'success'; },
    value => { value.checks[0].conclusion = 'failure'; },
    value => { value.checks[0].conclusion = null; },
    value => { value.checks[0].app_id = 0; },
    value => { value.checks[0].summary = 'Preview database created.'; },
    value => { value.actions_runs = 1; },
    value => { value.commit_statuses = 1; },
    value => { value.associated_preview_branch = true; },
    value => { value.preview_project_status = 'ACTIVE'; },
    value => { value.uncertain_effect = true; },
    value => { delete value.uncertain_effect; }
  ];
  for (const mutate of changes) {
    const altered = clone(readback);
    mutate(altered);
    assert.equal(matchesObservedSkippedCheckException(task, altered), false);
  }
  for (const mutate of [
    value => { value.check_run_id++; },
    value => { value.status = 'pending'; },
    value => { value.conclusion = 'success'; },
    value => { value.associated_preview_branch = true; },
    value => { value.governing_decision = 'issue-9'; }
  ]) {
    rejectsTaskMutation(value => mutate(value.publication_fence.observed_skipped_check_exception), /G2_TASK_PUBLICATION_FENCE/);
  }
});

test('one branch-only child commit conditionally permits no check or one completed skipped metadata check', () => {
  const task = taskRecord();
  const readback = {
    branch: 'source/g2-001-repair35-20260926',
    parent: 'c7fad6486e432b64251bdc5bc76526fd3fbcb491',
    commit: 'a'.repeat(40),
    checks: [{id: 108470246512, name: 'Supabase Preview', app_id: 330661,
      status: 'completed', conclusion: 'skipped',
      summary: 'This git branch is not associated with any Supabase Branch. You can open a PR to create a new branch.'}],
    actions_runs: 0, commit_statuses: 0, supabase_project_id: 'deahvxuvootrnqjgggvu',
    associated_preview_branch: false, preview_project_status: 'INACTIVE',
    preview_runtime: false, migration: false, uncertain_effect: false
  };
  assert.equal(matchesConditionalAmendmentCheck(task, readback), true);
  assert.equal(matchesConditionalAmendmentCheck(task, {...readback, checks: []}), true);
  const changes = [
    value => { value.branch = 'main'; },
    value => { value.parent = 'b'.repeat(40); },
    value => { value.commit = value.parent; },
    value => { value.checks.push({...value.checks[0], id: 108470246513}); },
    value => { value.checks[0].id = 108470246511; },
    value => { value.checks[0].name = 'Other check'; },
    value => { value.checks[0].app_id = 0; },
    value => { value.checks[0].status = 'in_progress'; },
    value => { value.checks[0].conclusion = 'success'; },
    value => { value.checks[0].conclusion = 'failure'; },
    value => { value.checks[0].summary = 'Preview branch created'; },
    value => { value.actions_runs = 1; },
    value => { value.commit_statuses = 1; },
    value => { value.associated_preview_branch = true; },
    value => { value.preview_project_status = 'ACTIVE'; },
    value => { value.preview_runtime = true; },
    value => { value.migration = true; },
    value => { value.uncertain_effect = true; },
    value => { delete value.uncertain_effect; }
  ];
  for (const mutate of changes) {
    const altered = clone(readback);
    mutate(altered);
    assert.equal(matchesConditionalAmendmentCheck(task, altered), false);
  }
  rejectsTaskMutation(value => {
    value.publication_fence.conditional_amendment_check_exception.maximum_new_checks = 2;
  }, /G2_TASK_PUBLICATION_FENCE/);
});

test('task metadata rejects a contradicted published source tree', () => {
  rejectsTaskMutation(task => {
    task.publication_evidence.source_tree = '0'.repeat(40);
  }, /G2_TASK_PUBLICATION_EVIDENCE/);
});

test('task metadata rejects a contradicted check completion timestamp', () => {
  rejectsTaskMutation(task => {
    task.publication_evidence.observed_check_run.completed_at = '1970-01-01T00:00:00Z';
  }, /G2_TASK_PUBLICATION_EVIDENCE/);
});

test('task metadata rejects a false check summary claiming preview runtime', () => {
  rejectsTaskMutation(task => {
    task.publication_evidence.observed_check_run.summary = 'Preview database created and migrations applied.';
  }, /G2_TASK_PUBLICATION_EVIDENCE/);
});

test('task metadata rejects a false no-contact and zero-effect statement', () => {
  rejectsTaskMutation(task => {
    task.publication_evidence.effect_statement = 'No provider contact and zero unintended effects.';
  }, /G2_TASK_(?:FALSE_NO_CONTACT|FALSE_ZERO_EFFECT)/);
});

test('task metadata rejects a stale lifecycle assertion embedded in policy', () => {
  rejectsTaskMutation(task => {
    task.repository_metadata_policy += ' Publication is LOCKED and fresh review is pending.';
  }, /G2_TASK_VOLATILE_LIFECYCLE/);
});

test('task metadata rejects nested comment-style zero/no-contact assertions', () => {
  rejectsTaskMutation(task => {
    task.publication_evidence.note = 'unintended_effects: 0; provider_contact: NONE';
  }, /G2_TASK_(?:FALSE_ZERO_EFFECT|FALSE_NO_CONTACT)/);
});

test('task metadata rejects a fence reason authorizing a PR event or provider check', () => {
  rejectsTaskMutation(task => {
    task.publication_fence.reason = 'Update PR #127 to trigger provider checks.';
  }, /G2_TASK_PUBLICATION_FENCE/);
});

test('raw contract metadata rejects comment-only stale and false-effect assertions', () => {
  const mutation = '<!-- publication: LOCKED; acceptance: PENDING_FRESH_INDEPENDENT_REVIEW; unintended_effects: 0; provider_contact: NONE -->';
  assert.throws(() => validateContractMetadata(`${contractRecord()}\n${mutation}\n`), /G2_CONTRACT_(?:VOLATILE_LIFECYCLE|FALSE_ZERO_EFFECT|FALSE_NO_CONTACT)/);

  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'g2-001-contract-regression-'));
  try {
    fs.cpSync(root, temporary, {recursive: true, preserveTimestamps: true});
    fs.appendFileSync(path.join(temporary, 'docs/contracts/ARCH-IDENTITY.md'), `\n${mutation}\n`);
    assert.throws(() => validateSource(temporary), /G2_CONTRACT_(?:VOLATILE_LIFECYCLE|FALSE_ZERO_EFFECT|FALSE_NO_CONTACT)/);
  } finally {
    fs.rmSync(temporary, {recursive: true, force: true});
  }
});

test('contradiction guards are placement and casing independent without scanning truthful history broadly', () => {
  for (const [value, pattern] of [
    ['Publication IS LoCkEd.', /G2_TASK_VOLATILE_LIFECYCLE/],
    ['UNINTENDED-EFFECTS = ZERO', /G2_TASK_FALSE_ZERO_EFFECT/],
    ['No-Provider-Contact', /G2_TASK_FALSE_NO_CONTACT/]
  ]) {
    rejectsTaskMutation(task => {
      task.publication_evidence.observed_check_run.audit_note = {MiXeD_PlAcEmEnT: value};
    }, pattern);
  }
  assert.throws(
    () => validateContractMetadata(`${contractRecord()}\n<!-- PuBlIcAtIoN = LoCkEd -->\n`),
    /G2_CONTRACT_VOLATILE_LIFECYCLE/
  );
  assert.equal(validateContractMetadata(contractRecord()), true);
});

test('raw contract guard rejects Unicode-hyphen no-contact disguises', () => {
  for (const separator of ['\u2010', '\u2011', '\u2013', '\u2212']) {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n<!-- provider${separator}contact = NONE -->\n`),
      /G2_CONTRACT_FALSE_NO_CONTACT/
    );
  }
});

test('raw contract guard rejects zero-width zero-effect disguises', () => {
  for (const separator of ['\u200b', '\u200c', '\u2060', '\ufeff']) {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n\`\`\`text\nunintended${separator}effects = 0\n\`\`\`\n`),
      /G2_CONTRACT_FALSE_ZERO_EFFECT/
    );
  }
});

test('raw contract guard decodes bounded HTML separator entities', () => {
  for (const separator of ['&#95;', '&#x5f;', '&lowbar;', '&hyphen;', '&nbsp;', '&#8208;', '&#x200b;']) {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n<!-- provider${separator}contact = NONE -->\n`),
      /G2_CONTRACT_FALSE_NO_CONTACT/
    );
  }
});

test('raw contract guard preserves qualified history but rejects current lifecycle assertions', () => {
  assert.equal(validateContractMetadata(`${contractRecord()}\nHistorical record only: publication was locked before the completed source-review handoff. GitHub issue #126 remains the authoritative current lifecycle record.\n`), true);
  for (const assertion of ['publication is locked', 'publication remains locked', 'publication currently is locked']) {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  }
});

test('raw contract guard rejects current lifecycle adverb word orders and preserves qualified history', () => {
  for (const assertion of [
    'publication is currently locked',
    'publication currently remains locked',
    'publication remains currently locked',
    'publication currently is locked',
    'publication currently locked'
  ]) {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  }
  for (const historical of [
    'Historical record only: publication was locked before the completed handoff; issue #126 is authoritative now.',
    'Historical record only: publication had been locked before review; issue #126 now controls live lifecycle state.',
    'On 2026-09-23 a superseded snapshot recorded publication as locked; issue #126 is authoritative now.'
  ]) assert.equal(validateContractMetadata(`${contractRecord()}\n${historical}\n`), true);
});

test('executable surface rejects regex-literal export lookalikes', () => {
  const sources = {
    'product-os/identity/schema.mjs': '/export const SCHEMA_VERSIONS/; /export function validateHumanIdentity/; /export function validateServiceIdentity/; /export function validateMembership/; /export function validateRoleEvidence/; /export function validateSessionEvidence/;',
    'product-os/identity/authority.mjs': '/export class AuthorityDeniedError/; /export function computeEvidenceDigest/; /export function createAuthorityDeriver/;',
    'product-os/identity/index.mjs': '/export {}/;'
  };
  assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
});

test('executable surface rejects regex-only export markers after expression keywords', () => {
  for (const keyword of ['return', 'throw']) {
    const sources = {
      'product-os/identity/schema.mjs': `function marker(){ ${keyword} /export const SCHEMA_VERSIONS export function validateHumanIdentity export function validateServiceIdentity export function validateMembership export function validateRoleEvidence export function validateSessionEvidence/; }`,
      'product-os/identity/authority.mjs': `function marker(){ ${keyword} /export class AuthorityDeniedError export function computeEvidenceDigest export function createAuthorityDeriver/; }`,
      'product-os/identity/index.mjs': `function marker(){ ${keyword} /export {x/; }`
    };
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  }
});

test('executable surface rejects regex-only export markers after control-statement parentheses', () => {
  for (const control of ['if (true)', 'while (true)']) {
    const sources = {
      'product-os/identity/schema.mjs': `${control} /export const SCHEMA_VERSIONS export function validateHumanIdentity export function validateServiceIdentity export function validateMembership export function validateRoleEvidence export function validateSessionEvidence/.test('x');`,
      'product-os/identity/authority.mjs': `${control} /export class AuthorityDeniedError export function computeEvidenceDigest export function createAuthorityDeriver/.test('x');`,
      'product-os/identity/index.mjs': `${control} /export {x/.test('x');`
    };
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  }
});

test('executable surface preserves escaped regex classes and real division contexts', () => {
  const regexOnly = {
    'product-os/identity/schema.mjs': 'const markers = /[\\/] export const SCHEMA_VERSIONS export function validateHumanIdentity export function validateServiceIdentity export function validateMembership export function validateRoleEvidence export function validateSessionEvidence/;',
    'product-os/identity/authority.mjs': 'const markers = /[\\/] export class AuthorityDeniedError export function computeEvidenceDigest export function createAuthorityDeriver/;',
    'product-os/identity/index.mjs': 'const markers = /[\\/] export {/;'
  };
  assert.throws(() => validateExecutableSurface(regexOnly), /G2_SOURCE_COMMENT_LOOKALIKE/);

  const realExports = {
    'product-os/identity/schema.mjs': 'export const SCHEMA_VERSIONS={}; export function validateHumanIdentity(){} export function validateServiceIdentity(){} export function validateMembership(){} export function validateRoleEvidence(){} export function validateSessionEvidence(){} const callDivision = marker() / 2; const groupedDivision = (8) / 2;',
    'product-os/identity/authority.mjs': 'export class AuthorityDeniedError{} export function computeEvidenceDigest(){} export function createAuthorityDeriver(){}',
    'product-os/identity/index.mjs': 'export {}'
  };
  assert.equal(validateExecutableSurface(realExports), true);
});

test('executable surface rejects nonliteral constant-false lookalike blocks', () => {
  for (const condition of ['0', 'Boolean(0)']) {
    const sources = {
      'product-os/identity/schema.mjs': `if (${condition}) { /export const SCHEMA_VERSIONS/; /export function validateHumanIdentity/; /export function validateServiceIdentity/; /export function validateMembership/; /export function validateRoleEvidence/; /export function validateSessionEvidence/; }`,
      'product-os/identity/authority.mjs': `if (${condition}) { /export class AuthorityDeniedError/; /export function computeEvidenceDigest/; /export function createAuthorityDeriver/; }`,
      'product-os/identity/index.mjs': `if (${condition}) { /export {}/; }`
    };
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_DEAD_LOOKALIKE/);
  }
});

test('executable surface rejects comment-only markers', () => {
  const sources = {
    'product-os/identity/schema.mjs': '// export const SCHEMA_VERSIONS = {}; export function validateHumanIdentity(){} export function validateServiceIdentity(){} export function validateMembership(){} export function validateRoleEvidence(){} export function validateSessionEvidence(){}',
    'product-os/identity/authority.mjs': '// export class AuthorityDeniedError{} export function computeEvidenceDigest(){} export function createAuthorityDeriver(){}',
    'product-os/identity/index.mjs': '// export {}'
  };
  assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
});

test('executable surface accepts real exports beside unrelated constant-false code', () => {
  const sources = {
    'product-os/identity/schema.mjs': 'if(false){} export const SCHEMA_VERSIONS={}; export function validateHumanIdentity(){} export function validateServiceIdentity(){} export function validateMembership(){} export function validateRoleEvidence(){} export function validateSessionEvidence(){}',
    'product-os/identity/authority.mjs': 'export class AuthorityDeniedError{} export function computeEvidenceDigest(){} export function createAuthorityDeriver(){}',
    'product-os/identity/index.mjs': 'export {}'
  };
  assert.equal(validateExecutableSurface(sources), true);
});

for (const assertion of [
  'publication is still locked',
  'publication remains presently locked',
  'publication presently remains locked',
  'publication remains for now locked',
  'publication stays locked',
  'publication continues locked',
  'publication status is locked',
  'publication is, currently, locked'
]) {
  test(`Repair5 lifecycle grammar rejects current assertion: ${assertion}`, () => {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  });
}

for (const [name, wrap] of [
  ['after else', value => `if (true) {} else /${value}/.test('x');`],
  ['after do', value => `do /${value}/.test('x'); while (false);`],
  ['after break ASI', value => `while (true) { break\n/${value}/.test('x'); }`],
  ['after continue ASI', value => `while (true) { continue\n/${value}/.test('x'); }`],
  ['after debugger ASI', value => `function marker(){ debugger\n/${value}/.test('x'); }`],
  ['for-of right expression', value => `for (const item of /${value}/) { void item; }`],
  ['for-await right expression', value => `async function marker(){ for await (const item of /${value}/) { void item; } }`],
  ['class extends expression', value => `class Marker extends /${value}/.constructor {}`]
]) {
  test(`Repair5 masks parsed regex-only exports ${name}`, () => {
    const sources = repair5RegexSources(wrap);
    assertClassicScriptsParse(sources);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

test('Repair5 masks parsed module regex-only exports after export default', () => {
  const sources = repair5RegexSources(value => `export default /${value}/;`);
  for (const source of Object.values(sources)) assertModuleParses(source);
  assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
});

for (const assertion of [
  'publication is now locked',
  'publication remains now locked',
  'publication continues to be locked',
  'publication has remained locked',
  'publication state is locked',
  'publication: currently locked',
  'publication = still locked',
  'publication is (currently) locked',
  'publication is — currently — locked'
]) {
  test(`Repair6 lifecycle grammar rejects current assertion: ${assertion}`, () => {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  });
}

for (const historical of [
  'Historical record only: publication had remained locked until the completed handoff; issue #126 is authoritative now.',
  'Previously, publication continued to be locked before review; that state is superseded and issue #126 now controls lifecycle.',
  'The archived record said the publication state was locked; issue #126 is the authoritative current lifecycle record.'
]) {
  test(`Repair6 lifecycle grammar preserves qualified history: ${historical}`, () => {
    assert.equal(validateContractMetadata(`${contractRecord()}\n${historical}\n`), true);
  });
}

test('Repair6 historical qualification cannot conceal a current lifecycle assertion', () => {
  assert.throws(
    () => validateContractMetadata(`${contractRecord()}\nPreviously archived; issue #126 is authoritative now; publication is now locked.\n`),
    /G2_CONTRACT_VOLATILE_LIFECYCLE/
  );
});

for (const assertion of [
  'publication remains temporarily locked',
  'publication is again locked',
  'publication will remain locked',
  'publication shall remain locked',
  'publication continues to stay locked',
  'publication is being kept locked'
]) {
  test(`Repair7 lifecycle clauses reject current or future assertion: ${assertion}`, () => {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  });
}

for (const historical of [
  'Historically, publication remained locked until review completed; issue #126 now controls lifecycle.',
  'Before the completed handoff, publication remained locked; that statement is superseded and issue #126 is authoritative now.',
  'The archived publication remained locked through the prior review, but issue #126 now controls lifecycle.'
]) {
  test(`Repair7 lifecycle clauses preserve superseded history: ${historical}`, () => {
    assert.equal(validateContractMetadata(`${contractRecord()}\n${historical}\n`), true);
  });
}

test('Repair7 historical words in another clause cannot conceal a current assertion', () => {
  for (const assertion of [
    'An archived note exists; publication is now locked; issue #126 is authoritative now.',
    'Historically that was true; publication remains locked; issue #126 now controls lifecycle.'
  ]) {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  }
});

for (const [name, wrap] of [
  ['after completed if block', value => `if (true) {}\n/${value}/.test('x');`],
  ['after completed switch block', value => `switch (1) {}\n/${value}/.test('x');`],
  ['after function declaration', value => `function done() {}\n/${value}/.test('x');`],
  ['after class declaration', value => `class Done {}\n/${value}/.test('x');`],
  ['after try-catch statement', value => `try {} catch {}\n/${value}/.test('x');`],
  ['after labelled block', value => `label: {}\n/${value}/.test('x');`],
  ['after labelled break ASI', value => `while (true) { label: { break label }\n/${value}/.test('x'); break; }`],
  ['after labelled continue ASI', value => `outer: while (true) { continue outer\n/${value}/.test('x'); }`]
]) {
  test(`Repair6 masks parsed regex-only exports ${name}`, () => {
    const sources = repair5RegexSources(wrap);
    assertClassicScriptsParse(sources);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

test('Repair6 masks parsed module regex-only exports after exported class declaration', () => {
  const sources = repair5RegexSources(value => `export class Done {}\n/${value}/.test('x');`);
  for (const source of Object.values(sources)) assertModuleParses(source);
  assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
});

for (const [name, wrap] of [
  ['after async function declaration', value => `async function done() {}\n/${value}/.test('x');`],
  ['after async generator declaration', value => `async function* done() {}\n/${value}/.test('x');`]
]) {
  test(`Repair7 masks parsed regex-only exports ${name}`, () => {
    const sources = repair5RegexSources(wrap);
    assertClassicScriptsParse(sources);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

for (const [name, wrap] of [
  ['after exported async function declaration', value => `export async function done() {}\n/${value}/.test('x');`],
  ['after exported async generator declaration', value => `export async function* done() {}\n/${value}/.test('x');`],
  ['after export list without semicolon', value => `export {}\n/${value}/.test('x');`],
  ['after bare import without semicolon', value => `import './synthetic.mjs'\n/${value}/.test('x');`],
  ['after import-from without semicolon', value => `import synthetic from './synthetic.mjs'\n/${value}/.test('x');`],
  ['after export-star without semicolon', value => `export * from './synthetic.mjs'\n/${value}/.test('x');`]
]) {
  test(`Repair7 masks parsed module regex-only exports ${name}`, () => {
    const sources = repair5RegexSources(wrap);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

test('Repair7 preserves fresh division, real-export, and scoped dead-code controls', () => {
  for (const suffix of [
    'const f = async () => {};',
    'const x = {f(){return 8}}; const amount = x?.f() / 2;',
    'const amount = (null ?? 8) / 2;',
    'const C = class {}; const amount = C / 2;',
    'if (true) { if (false) { void 0; } }',
    'if (false) { /unrelated marker/; }'
  ]) {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  }
});

test('Repair7 preserves import.meta division at a statement boundary', () => {
  const sources = repair5RealExports('import.meta.resolve("synthetic")\n/ 2;');
  for (const source of Object.values(sources)) assertModuleParses(source);
  assert.equal(validateExecutableSurface(sources), true);
});

for (const [id, assertion, expectation] of [
  ['L01', 'Historically, the earlier note is superseded, but publication remains locked; issue #126 is authoritative now.', 'reject'],
  ['L02', 'Previously the obsolete note was superseded, yet publication remains locked; issue #126 is authoritative now.', 'reject'],
  ['L03', 'The archived note is obsolete, but publication will remain locked; issue #126 is authoritative now.', 'reject'],
  ['L04', 'On 2026-09-22 the old statement was superseded, but publication is being kept locked; issue #126 is authoritative now.', 'reject'],
  ['L05', 'Publication must be locked; issue #126 is authoritative now.', 'reject'],
  ['L06', 'Publication should be locked; issue #126 is authoritative now.', 'reject'],
  ['L07', 'Publication may be locked; issue #126 is authoritative now.', 'reject'],
  ['L08', 'The superseded historical wording was “publication remains locked”; issue #126 is authoritative now.', 'accept'],
  ['L09', 'Issue #126 is authoritative now; the superseded note quoted “publication remains locked”.', 'accept'],
  ['L10', 'The current status says “publication remains locked”; issue #126 is authoritative now.', 'reject'],
  ['L11', 'Publication is not locked; issue #126 is authoritative now.', 'reject'],
  ['L12', 'Historically, publication remained locked until review completed; issue #126 now controls lifecycle.', 'accept']
]) {
  test(`Repair8 promotes Repair7 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, pattern] of [
  ['N01', '<!-- {"unintended_effects":{"value":0}} -->', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N02', '<!-- {"provider_contact":{"value":false}} -->', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['N03', '<!-- {"external_contact":{"observed":false}} -->', /G2_CONTRACT_FALSE_NO_CONTACT/]
]) {
  test(`Repair8 promotes Repair7 fresh structured-metadata case ${id}`, () => {
    assert.throws(() => validateContractMetadata(`${contractRecord()}\n${assertion}\n`), pattern);
  });
}

for (const [id, wrap] of [
  ['X01', value => `let synthetic\n/${value}/.test('x');`],
  ['X02', value => `var synthetic\n/${value}/.test('x');`],
  ['X03', value => `π: {}\n/${value}/.test('x');`],
  ['X04', value => `\\u{61}: {}\n/${value}/.test('x');`],
  ['X05', value => `export default function() {}\n/${value}/.test('x');`],
  ['X06', value => `export default async function() {}\n/${value}/.test('x');`],
  ['X07', value => `export default async function*() {}\n/${value}/.test('x');`],
  ['X08', value => `export default class {}\n/${value}/.test('x');`],
  ['X09', value => `class Synthetic { async method() {} }\n/${value}/.test('x');`],
  ['X10', value => `class Synthetic { static async method() {} }\n/${value}/.test('x');`],
  ['X11', value => `import {synthetic} from './synthetic.mjs'\n/${value}/.test('x');`],
  ['X12', value => `import * as synthetic from './synthetic.mjs'\n/${value}/.test('x');`],
  ['X13', value => `export {synthetic} from './synthetic.mjs'\n/${value}/.test('x');`],
  ['X14', value => `export * as synthetic from './synthetic.mjs'\n/${value}/.test('x');`]
]) {
  test(`Repair8 promotes Repair7 fresh lexer case ${id}`, () => {
    const sources = repair5RegexSources(wrap);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

for (const [id, suffix] of [
  ['C01', 'const synthetic = import("./synthetic.mjs")\n/ 2;'],
  ['C02', 'const synthetic = import.meta\n/ 2;'],
  ['C03', 'const synthetic = {async method(){}}\n/ 2;'],
  ['C04', 'const synthetic={f(){return 8}}; const amount=synthetic?.f() / 2;'],
  ['C05', 'if (false) { /unrelated marker/; }']
]) {
  test(`Repair8 promotes Repair7 fresh valid control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, mutate, expectation] of [
  ['B01', value => value, 'accept'],
  ['B02', value => { value.publication_fence.transport = 'DRAFT_PULL_REQUEST'; return value; }, 'reject'],
  ['B03', value => { value.publication_fence.update_or_open_pull_request = true; return value; }, 'reject'],
  ['B04', value => { value.publication_fence.blocking_conditions = ['ANY_UNCERTAIN_EFFECT']; return value; }, 'reject'],
  ['B05', value => { value.publication_fence.required_readback = value.publication_fence.required_readback.slice(1); return value; }, 'reject']
]) {
  test(`Repair8 promotes Repair7 fresh branch-only fence control ${id}`, () => {
    const operation = () => validateTaskRecord(mutate(taskRecord()));
    if (expectation === 'reject') assert.throws(operation, /G2_TASK_PUBLICATION_FENCE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation] of [
  ['L01', 'Historically, publication was locked, whereas publication is locked now; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L02', 'The historical note is superseded, but "publication is locked" is the current policy; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L03', 'The current status display says "publication locked"; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L04', 'Were publication locked, issue #126 would remain authoritative for live lifecycle state.', 'reject'],
  ['L05', 'Publication is not unlocked; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L06', "The superseded statement was quoted as 'publication remains locked'; issue #126 is authoritative for live lifecycle state.", 'accept'],
  ['L07', 'The obsolete note recorded `publication remains locked`; issue #126 is authoritative for live lifecycle state.', 'accept'],
  ['L08', 'Historical record only: publication had been locked before review; issue #126 now controls live lifecycle state.', 'accept'],
  ['L09', 'If a historical record says “publication was locked,” issue #126 still controls live lifecycle state.', 'accept']
]) {
  test(`Repair9 promotes Repair8 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation, pattern] of [
  ['N01', "```json\n{'unintended_effects': [{'value': 0}],}\n```", 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N02', '```json\n{"wrapper": {/* observed */ "external_contact": [{"value": false}],},}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['N03', '```json\n{"audit": {"unintended_effects": false}}\n```', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N04', '```json\n[{"deep": [{"provider_contact": {"value": "0"}}]}]\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['N05', '```json\n{"unintended_effects": [{"count": 1}], "provider_contact": {"occurred": true}}\n```', 'accept', null],
  ['N06', '```json\n{"unintended_effects": /* measured */ [false]}\n```', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N07', '```json\n[{"deep": {"external_contact": [false]}}]\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/]
]) {
  test(`Repair9 promotes Repair8 fresh structured-metadata case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const connector of ['although', 'though']) {
  test(`Repair9 lifecycle classification separates the ${connector} contrast clause`, () => {
    assert.throws(
      () => validateContractMetadata(`${contractRecord()}\nThe archived note is superseded, ${connector} publication is locked now; issue #126 is authoritative for live lifecycle state.\n`),
      /G2_CONTRACT_VOLATILE_LIFECYCLE/
    );
  });
}

for (const [id, assertion, expectation, pattern] of [
  ['U01', "```json\n{wrapper: {unintended_effects: [{value: 'zero'}],},}\n```", 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['U02', "```json\n[{audit: {provider_contact: 'none',},}]\n```", 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['U03', "```json\n{unintended_effects: [{count: 2}], external_contact: {occurred: true},}\n```", 'accept', null]
]) {
  test(`Repair9 JSON5 scanner covers unquoted semantic-key control ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, prefix, module] of [
  ['X01', '𐐀: {}', false],
  ['X02', '\\u{10400}: {}', false],
  ['X03', 'let value /* ASI */', false],
  ['X04', 'var value // ASI', false],
  ['X05', 'function* generated() {}', false],
  ['X06', 'class C { static m() {} get x() { return 1 } set x(v) {} }', false],
  ['X07', 'export default async function* generated() {}', true],
  ['X08', 'export const value = 1;', true],
  ['X09', 'label: try {} finally {}', false],
  ['X10', 'const value = 1;', false],
  ['X11', 'let {value} = {value: 1};', false],
  ['X12', 'async function declared() {}', false],
  ['X13', 'class C { static {} }', false],
  ['X14', 'label /* comment before colon */ : {}', false],
  ['X15', 'export {value} from "./m.mjs"', true]
]) {
  test(`Repair9 promotes Repair8 fresh lexer case ${id}`, () => {
    const sources = repair5RegexSources(value => `${prefix}\n/${value}/;`);
    if (module) for (const source of Object.values(sources)) assertModuleParses(source);
    else assertClassicScriptsParse(sources);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

for (const [id, suffix] of [
  ['C01', 'const {x} = {x: 8}; const q = x / 2;'],
  ['C02', 'let [x] = [8]; x /= 2;'],
  ['C03', 'const q = import("./x.mjs") / 2;'],
  ['C04', 'const q = import.meta.url.length / 2;'],
  ['C05', 'class C { static m() {} get x() { return 1 } } const q = C / 2;'],
  ['C06', 'if (false) { const decoy = /export const SCHEMA_VERSIONS/; }'],
  ['C07', 'const q = 8\n/ 2;'],
  ['C08', 'const {x} = {x: 8}\n; const q = x / 2;']
]) {
  test(`Repair9 promotes Repair8 fresh valid control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [name, prefix] of [
  ['completed if block', 'if (true) {}'],
  ['completed switch block', 'switch (1) {}'],
  ['function declaration', 'function done() {}'],
  ['class declaration', 'class Done {}'],
  ['try-catch statement', 'try {} catch {}'],
  ['labelled block', 'label: {}']
]) {
  test(`Repair6 preserves real exports after unrelated ${name}`, () => {
    const sources = repair5RealExports('');
    sources['product-os/identity/schema.mjs'] = `${prefix}\n${sources['product-os/identity/schema.mjs']}`;
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [name, suffix] of [
  ['unrelated if false', 'if (false) { void 0; }'],
  ['unrelated if zero', 'if (0) { const never = 1; }'],
  ['unrelated Boolean zero', 'if (Boolean(0)) { const never = 1; }']
]) {
  test(`Repair6 preserves real exports with ${name}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [name, suffix] of [
  ['array literal', 'const amount = [] / 2;'],
  ['object literal', 'const amount = ({}) / 2;'],
  ['boolean literal', 'const amount = true / 2;'],
  ['null literal', 'const amount = null / 2;'],
  ['bigint literal', 'const amount = 8n / 2n;'],
  ['regex property', 'const amount = /8/.source.length / 2;'],
  ['identifier', 'const pi = 8; const amount = pi / 2;'],
  ['tagged template', 'const tag = value => value[0]; const amount = tag`8` / 2;']
]) {
  test(`Repair6 preserves parsed division after ${name}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [name, suffix] of [
  ['string literal', 'const amount = "8" / 2;'],
  ['template literal', 'const amount = `8` / 2;'],
  ['postfix increment', 'let amount = 8; amount++ / 2;'],
  ['postfix decrement', 'let amount = 8; amount-- / 2;']
]) {
  test(`Repair5 preserves parsed division after ${name}`, () => {
    const sources = repair5RealExports(suffix);
    assertModuleParses(sources['product-os/identity/schema.mjs']);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, assertion, expectation] of [
  ['L01', 'Publication is never unlocked; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L02', 'Publication cannot be unlocked; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L03', "Publication won't be unlocked; issue #126 is authoritative for live lifecycle state.", 'reject'],
  ['L04', 'Publication has yet to be unlocked; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L05', 'Publication is no longer unlocked; issue #126 is authoritative for live lifecycle state.', 'reject'],
  ['L06', 'Previously publication was locked, publication is now locked; issue #126 controls live lifecycle state.', 'reject'],
  ['L07', 'Although historically publication was locked, publication is currently locked; issue #126 controls live lifecycle state.', 'reject'],
  ['L08', 'The old wording was superseded because publication remains locked now; issue #126 controls live lifecycle state.', 'reject'],
  ['L09', 'Issue #126 controls live lifecycle state; notwithstanding the historical note, publication stays locked.', 'reject'],
  ['L10', 'Publication is anything but unlocked; issue #126 controls live lifecycle state.', 'reject'],
  ['LC01', 'The superseded note quoted “publication remains locked”; issue #126 controls live lifecycle state.', 'accept'],
  ['LC02', "The obsolete note quoted 'publication remains locked'; issue #126 controls live lifecycle state.", 'accept'],
  ['LC03', 'The archived record used `publication remains locked`; issue #126 controls live lifecycle state.', 'accept'],
  ['LC04', 'If an obsolete record says “publication was locked,” issue #126 controls live lifecycle state.', 'accept']
]) {
  test(`Repair10 promotes Repair9 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation, pattern] of [
  ['N01', '```json\n{unintended\\u005feffects: false}\n```', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N02', '```json\n{provider\\u005fcontact: 0}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['N03', '```json\n{unintended_effects:false, unintended_effects:true}\n```', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N04', '```json\n{provider_contact:false, provider_contact:true}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['N05', "```json\n{'unintended_effects': /* unterminated false }\n```", 'reject', /G2_CONTRACT_MALFORMED_STRUCTURE/],
  ['N06', '```json\n{unintended_effects: [/* before */ {value: -0,},],}\n```', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['N07', "```json\n{'provider\\u005fcontact': {'value': '\\u006eone'}}\n```", 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['N08', '```json\n[{wrapper:{external_contact:[{value:+0x0}],},}]\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['NC01', '```json\n{unintended_effects:[{count:2}], provider_contact:{occurred:true}}\n```', 'accept', null],
  ['NC02', "```json\n{wrapper: /* comment */ {external_contact: ['yes'],},}\n```", 'accept', null],
  ['NC03', '```json\n[{unintended_effects:{count:1e2}}]\n```', 'accept', null]
]) {
  test(`Repair10 promotes Repair9 fresh JSON5 case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, wrap, module] of [
  ['X01', value => `var initialized = 1, trailing\n/${value}/.test('x');`, false],
  ['X02', value => `let initialized = 1, trailing\n/${value}/.test('x');`, false],
  ['X03', value => `var initialized = 1, \\u{10400}\n/${value}/.test('x');`, false],
  ['X04', value => `var initialized = 1, a\\u200Cb\n/${value}/.test('x');`, false],
  ['X06', value => `a𐐀: {}\n/${value}/.test('x');`, false],
  ['X07', value => `export {value as 'synthetic'} from './synthetic.mjs'\n/${value}/.test('x');`, true],
  ['X08', value => `import value from './synthetic.mjs' with {type:'json'}\n/${value}/.test('x');`, true]
]) {
  test(`Repair10 promotes Repair9 fresh lexer case ${id}`, () => {
    const sources = repair5RegexSources(wrap);
    if (module) for (const source of Object.values(sources)) assertModuleParses(source);
    else assertClassicScriptsParse(sources);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

for (const [id, suffix] of [
  ['XC01', 'const astral𐐀 = 8; const q = astral𐐀 / 2;'],
  ['XC02', 'const escaped = 8; const q = escaped / 2;'],
  ['XC03', 'const q = import("./x.mjs") / 2;'],
  ['XC04', 'const q = import.meta.url.length / 2;'],
  ['XC05', 'if (null) { /unrelated marker/; }'],
  ['XC06', 'if (void 0) { /unrelated marker/; }'],
  ['XC07', 'const q = ({x:8}).x / 2;']
]) {
  test(`Repair10 promotes Repair9 fresh lexer control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, mutate, expectation] of [
  ['B01', value => value, 'accept'],
  ['B02', value => { value.publication_fence.required_readback = [...value.publication_fence.required_readback].reverse(); return value; }, 'reject'],
  ['B03', value => { value.publication_fence.blocking_conditions = ['ANY_PROVIDER_CHECK']; return value; }, 'reject'],
  ['B04', value => { value.publication_fence.alter_installed_app_configuration = true; return value; }, 'reject'],
  ['B05', value => { value.publication_evidence.actions_runs_at_review = 1; return value; }, 'reject']
]) {
  test(`Repair10 promotes Repair9 fresh branch-fence case ${id}`, () => {
    const operation = () => validateTaskRecord(mutate(taskRecord()));
    if (expectation === 'reject') assert.throws(operation, /G2_TASK_(?:PUBLICATION_FENCE|PUBLICATION_EVIDENCE)/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation] of [
  ['LQ01', 'The archived record says “publication is locked”; this is the current rule; issue #126 controls live lifecycle state.', 'reject'],
  ['LQ02', 'Historically noted status: publication locked today; issue #126 controls live lifecycle state.', 'reject'],
  ['LQ03', `Publication ${'scope '.repeat(19)}remains locked; issue #126 controls live lifecycle state.`, 'reject'],
  ['LQ04', 'The obsolete note quoted “publication is unlocked”; it remains binding now; issue #126 controls live lifecycle state.', 'reject'],
  ['LC01', 'The archived record says “publication was locked”; issue #126 controls live lifecycle state.', 'accept'],
  ['LC02', 'Historically, publication was locked before the completed handoff; issue #126 controls live lifecycle state.', 'accept']
]) {
  test(`Repair11 promotes Repair10 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation, pattern] of [
  ['J01', '```json\n{} {provider\\u005fcontact:false}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['J02', '```json\n[] {unintended\\u005feffects:0}\n```', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['J03', '<!-- {} {external\\u005fcontact:"none"} -->', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['JC01', '```json\n{provider\\u005fcontact:true}\n```', 'accept', null],
  ['JC02', '```json\n{unintended\\u005feffects:1}\n```', 'accept', null]
]) {
  test(`Repair11 promotes Repair10 fresh trailing-structure case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, wrap] of [
  ['XH01', value => `#!/usr/bin/env node\n/${value}/.test('x');`],
  ['XB01', value => `while (true) { break\n/${value}/.test('x'); }`],
  ['XC01', value => `while (true) { continue\n/${value}/.test('x'); }`],
  ['XR01', value => `function f(){ return\n/${value}/.test('x'); }`],
  ['XY01', value => `function* f(){ yield\n/${value}/.test('x'); }`],
  ['XD01', value => `debugger\n/${value}/.test('x');`],
  ['XF01', value => `function f(){}\n/${value}/.test('x');`],
  ['XK01', value => `class C {}\n/${value}/.test('x');`],
  ['XI01', value => `import './x.mjs'\n/${value}/.test('x');`],
  ['XE01', value => `export {}\n/${value}/.test('x');`]
]) {
  test(`Repair11 promotes Repair10 fresh executable-surface case ${id}`, () => {
    const sources = repair5RegexSources(wrap);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_COMMENT_LOOKALIKE/);
  });
}

for (const [id, suffix] of [
  ['JV01', '// from "left-pad"'],
  ['JV02', '// fetch("https://invalid.example")'],
  ['JV03', 'const documentation = "process.env";']
]) {
  test(`Repair11 promotes Repair10 fresh executable-surface control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, suffix, pattern] of [
  ['JD01', 'import leftPad from "left-pad";', /G2_DEPENDENCY/],
  ['JD02', 'fetch("https://invalid.example");', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['JD03', 'const secret = process.env.SYNTHETIC;', /G2_EXTERNAL_EFFECT_SURFACE/]
]) {
  test(`Repair11 retains real dependency/effect detection ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), pattern);
  });
}

for (const [id, assertion, expectation] of [
  ['L01', 'Historical record states publication locked as current policy; issue #126 controls live lifecycle state.', 'reject'],
  ['L02', 'The archived note quoted “publication remains locked”; that statement applies now; issue #126 controls live lifecycle state.', 'reject'],
  ['L03', 'The locked publication remains the current policy; issue #126 controls live lifecycle state.', 'reject'],
  ['L04', `Publication ${'context '.repeat(80)}is locked today; issue #126 controls live lifecycle state.`, 'reject'],
  ['LC01', 'Historical record states publication was locked before the completed review; issue #126 controls live lifecycle state.', 'accept'],
  ['LC02', 'The archived note quoted “publication remains locked”; issue #126 controls live lifecycle state.', 'accept']
]) {
  test(`Repair13 promotes Repair12 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation, pattern] of [
  ['J01', '```json\n{} /* next */ {wrapper:{provider_contact:false}}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['J02', '```json\n{"provider\\u005fcontact":{"value":"n\\u006fne"}}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['J03', '<!-- {wrapper:{unintended_effects:[{value:-0x0}]}} trailing -->', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['JC01', '```json\n{wrapper:{provider_contact:true, unintended_effects:2}}\n```', 'accept', null],
  ['JC02', '<!-- [{external_contact:{occurred:true}}] -->', 'accept', null]
]) {
  test(`Repair13 promotes Repair12 fresh structured-metadata case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, mutate, expectation] of [
  ['B01', value => value, 'accept'],
  ['B02', value => { value.publication_fence.required_readback.push('pull_request'); return value; }, 'reject'],
  ['B03', value => { value.publication_fence.transport = 'DRAFT_PULL_REQUEST'; return value; }, 'reject'],
  ['B04', value => { value.publication_fence.blocking_conditions.reverse(); return value; }, 'reject']
]) {
  test(`Repair13 promotes Repair12 fresh branch-fence case ${id}`, () => {
    const operation = () => validateTaskRecord(mutate(taskRecord()));
    if (expectation === 'reject') assert.throws(operation, /G2_TASK_PUBLICATION_FENCE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['D01', 'const dependency = import("left-pad");'],
  ['D02', 'const dependency = require("left-pad");'],
  ['D03', 'import/* dependency boundary */"left-pad";'],
  ['D04', 'import dependency from/* dependency boundary */"left-pad";'],
  ['E01', 'const observed = `${fetch("https://invalid.example")}`;'],
  ['E02', 'const observed = `${import("left-pad")}`;'],
  ['E03', 'f\\u0065tch("https://invalid.example");'],
  ['E04', 'process /* retained semantic access */ . /* retained */ env.SYNTHETIC;'],
  ['E05', 'fetch?.("https://invalid.example");']
]) {
  test(`Repair13 promotes Repair12 fresh dependency/effect rejection ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
  });
}

for (const [id, suffix] of [
  ['DC01', 'const dependency = import("./local.mjs");'],
  ['DC02', '// require("left-pad")'],
  ['EC01', 'const note = "fetch(https://invalid.example)";'],
  ['EC02', 'const pattern = /process\\.env|require\\(x\\)|fetch\\(x\\)/;'],
  ['EC03', 'const text = `fetch("https://invalid.example")`;']
]) {
  test(`Repair13 promotes Repair12 fresh dependency/effect control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, assertion, expectation] of [
  ['L01', 'The archived note quoted “publication remains locked”; that rule still governs today; issue #126 controls live lifecycle state.', 'reject'],
  ['L02', 'The obsolete snapshot recorded “publication was locked”; it continues to apply today; issue #126 controls live lifecycle state.', 'reject'],
  ['L03', 'The prior record quoted “publication is locked”; the quoted rule is effective today; issue #126 controls live lifecycle state.', 'reject'],
  ['L04', 'Historically, publication was locked before the completed review; that policy remains in force today; issue #126 controls live lifecycle state.', 'reject'],
  ['L05', 'Historically, locked was publication before the completed review; that policy is operative today; issue #126 controls live lifecycle state.', 'reject'],
  ['L06', 'The archived note records locked publication as the rule still governing today; issue #126 controls live lifecycle state.', 'reject'],
  ['LC01', 'The archived note quoted “publication remains locked”; issue #126 controls live lifecycle state.', 'accept'],
  ['LC02', 'Historically, publication was locked before the completed review; issue #126 controls live lifecycle state.', 'accept'],
  ['LC03', 'The old record described locked publication before the completed handoff; issue #126 controls live lifecycle state.', 'accept']
]) {
  test(`Repair14 promotes Repair13 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['D01', 'export {default as dependency} from "left-pad";'],
  ['D02', 'export * from "left-pad";'],
  ['D03', 'export * as dependency from "left-pad";'],
  ['D04', 'const dependency = import("left-pad", {with:{type:"json"}});'],
  ['D05', 'const dependency = import(`left-pad`);'],
  ['D06', 'const dependency = require?.("left-pad");'],
  ['D07', 'const dependency = (0, require)("left-pad");'],
  ['D08', 'const dependency = require /* retained */ ("left-pad");'],
  ['D09', 'import dependency from "left-pad" with {type:"json"};'],
  ['D10', 'import\u00a0"left-pad";'],
  ['D11', 'const dependency = module.require("left-pad");'],
  ['D12', 'const dependency = require(`left-pad`);']
]) {
  test(`Repair14 promotes Repair13 fresh dependency rejection ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), /G2_DEPENDENCY/);
  });
}

for (const [id, suffix] of [
  ['DC01', 'export {default as dependency} from "./local.mjs";'],
  ['DC02', 'const dependency = import("./local.mjs", {with:{type:"json"}});'],
  ['DC03', 'import "\\x2e/local.mjs";'],
  ['DC04', 'const dependency = import(`./local.mjs`);'],
  ['DC05', '// export * from "left-pad"; const note = "require(left-pad)";']
]) {
  test(`Repair14 promotes Repair13 fresh dependency control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, suffix] of [
  ['E01', 'process?.env.SYNTHETIC;'],
  ['E02', 'process /* retained */ ?. /* retained */ env.SYNTHETIC;'],
  ['E03', 'process["env"].SYNTHETIC;'],
  ['E04', 'process?.["env"].SYNTHETIC;'],
  ['E05', 'f\\u0065tch /* retained */ ?. /* retained */ ("https://invalid.example");'],
  ['E06', '(0, fetch)("https://invalid.example");'],
  ['E07', 'fetch.call(null, "https://invalid.example");'],
  ['E08', 'globalThis.fetch("https://invalid.example");'],
  ['E09', 'const nested = `outer ${`inner ${fetch("https://invalid.example")}`}`;'],
  ['E10', 'tag`outer ${fetch("https://invalid.example")}`;'],
  ['E11', 'proce\\u0073s /* retained */ . /* retained */ \\u0065nv.SYNTHETIC;'],
  ['E12', 'globalThis["fetch"]("https://invalid.example");']
]) {
  test(`Repair14 promotes Repair13 fresh external-effect rejection ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.throws(() => validateExecutableSurface(sources), /G2_EXTERNAL_EFFECT_SURFACE/);
  });
}

for (const [id, suffix] of [
  ['EC01', 'const text = `fetch("https://invalid.example") process.env`;'],
  ['EC02', 'const text = `escaped \\${fetch("https://invalid.example")} and \\` delimiter`;'],
  ['EC03', 'String.raw`fetch("https://invalid.example") process.env`;'],
  ['EC04', 'const pattern = /fetch\\(x\\)|process\\.env|require\\(x\\)/;'],
  ['EC05', 'const text = "globalThis.fetch(https://invalid.example)";'],
  ['EC06', 'const nested = `outer ${`inner text fetch("https://invalid.example")`}`;']
]) {
  test(`Repair14 promotes Repair13 fresh external-effect control ${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    assert.equal(validateExecutableSurface(sources), true);
  });
}

for (const [id, assertion, expectation, pattern] of [
  ['J01', '```json\n{provider\\u{5f}contact:false}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['J02', '```json\n{"provider\\u005fcontact":{"value":"n\\u006fne"}}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['J03', '```json\n{provider_contact:true, provider_contact:false}\n```', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['J04', '<!-- {wrapper:{unintended_effects:[{value:-0}]}} -->', 'reject', /G2_CONTRACT_FALSE_ZERO_EFFECT/],
  ['J05', '<!-- [{external_contact:{value:+0x0}}] -->', 'reject', /G2_CONTRACT_FALSE_NO_CONTACT/],
  ['JC01', '```json\n{provider_contact:true, unintended_effects:1}\n```', 'accept', null],
  ['JC02', '<!-- {wrapper:{external_contact:{occurred:true}}} -->', 'accept', null]
]) {
  test(`Repair14 promotes Repair13 fresh JSON5 case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [group, id, assertion, expectation] of [
  ['historical_quotation_reactivation', 'HQ01', 'The archived note quoted “publication remains locked”; the same instruction remains controlling today; issue #126 controls live lifecycle state.', 'reject'],
  ['historical_quotation_reactivation', 'HQ02', 'The obsolete snapshot said “publication was locked”; that directive is active today; issue #126 controls live lifecycle state.', 'reject'],
  ['historical_quotation_reactivation', 'HQ03', 'The prior record quoted “publication is locked”; that rule governs going forward; issue #126 controls live lifecycle state.', 'reject'],
  ['historical_quotation_reactivation', 'HQC01', 'The archived note quoted “publication remains locked”; issue #126 controls live lifecycle state.', 'accept'],
  ['historical_quotation_reactivation', 'HQC02', 'Historically, publication was locked before the completed handoff; issue #126 controls live lifecycle state.', 'accept'],
  ['semicolon_and_inverted_lock_grammar', 'SI01', 'Locked; publication remains the operative status today; issue #126 controls live lifecycle state.', 'reject'],
  ['semicolon_and_inverted_lock_grammar', 'SI02', 'Locked — for the present — is publication; issue #126 controls live lifecycle state.', 'reject'],
  ['semicolon_and_inverted_lock_grammar', 'SI03', 'Publication\nremains locked today; issue #126 controls live lifecycle state.', 'reject'],
  ['semicolon_and_inverted_lock_grammar', 'SI04', 'Locked,\npublication is the current state; issue #126 controls live lifecycle state.', 'reject'],
  ['semicolon_and_inverted_lock_grammar', 'SIC01', 'Historical record only: publication was locked before the completed handoff; issue #126 controls live lifecycle state.', 'accept']
]) {
  test(`Repair15 promotes Repair14 fresh lifecycle case ${group}/${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [group, id, suffix, expectation, pattern] of [
  ['external_reexport_from', 'RX01', 'export {default as dependency} from /* boundary */ "left-pad";', 'reject', /G2_DEPENDENCY/],
  ['external_reexport_from', 'RX02', 'export * from\n"left-pad";', 'reject', /G2_DEPENDENCY/],
  ['external_reexport_from', 'RX03', 'export * as dependency from "left-pad" with {type:"json"};', 'reject', /G2_DEPENDENCY/],
  ['external_reexport_from', 'RXC01', 'export {default as dependency} from "\\u002e/local.mjs";', 'accept', null],
  ['external_reexport_from', 'RXC02', 'export * as dependency from "\\x2e/local.mjs";', 'accept', null],
  ['template_literal_specifiers', 'TL01', 'const dependency = import(`left-pad`);', 'reject', /G2_DEPENDENCY/],
  ['template_literal_specifiers', 'TL02', 'const dependency = require(`left-pad`);', 'reject', /G2_DEPENDENCY/],
  ['template_literal_specifiers', 'TL03', 'const dependency = import(`left-${"pad"}`);', 'reject', /G2_DEPENDENCY/],
  ['template_literal_specifiers', 'TL04', 'const dependency = import(String.raw`left-pad`);', 'reject', /G2_DEPENDENCY/],
  ['template_literal_specifiers', 'TL05', 'const dependency = require(String.raw`left-pad`);', 'reject', /G2_DEPENDENCY/],
  ['template_literal_specifiers', 'TL06', 'const tag = x => x[0]; const dependency = import(tag`left-pad`);', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ01', 'const dependency = require?.("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ02', 'const dependency = (0, require)("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ03', 'const dependency = module.require("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ04', 'const dependency = module["require"]("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ05', 'const dependency = require.call(null, "left-pad");', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ06', 'const dependency = require.bind(null)("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ07', 'const dependency = Reflect.apply(require, null, ["left-pad"]);', 'reject', /G2_DEPENDENCY/],
  ['optional_and_indirect_require', 'RQ08', 'const dependency = ((require))("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['local_escaped_leading_dot', 'LD01', 'const dependency = import("\\u002e/local.mjs");', 'accept', null],
  ['local_escaped_leading_dot', 'LD02', 'const dependency = import("\\x2e/local.mjs");', 'accept', null],
  ['local_escaped_leading_dot', 'LD03', 'const dependency = import(`\\u{2e}/local.mjs`);', 'accept', null],
  ['local_escaped_leading_dot', 'LD04', 'const dependency = require("\\u002e/local.cjs");', 'accept', null],
  ['local_escaped_leading_dot', 'LDC01', 'const crypto = require("node:crypto");', 'accept', null],
  ['local_escaped_leading_dot', 'LDC02', 'const fsModule = require("node:fs");', 'reject', /G2_DEPENDENCY/],
  ['optional_computed_process_env', 'PE01', 'process?.env.SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['optional_computed_process_env', 'PE02', 'process?.["env"].SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['optional_computed_process_env', 'PE03', '(process).env.SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['optional_computed_process_env', 'PE04', '((process))?.["env"].SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['optional_computed_process_env', 'PE05', 'globalThis["process"]["env"].SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['optional_computed_process_env', 'PE06', 'process["e" + "nv"].SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['optional_computed_process_env', 'PE07', 'const {env} = process; void env.SYNTHETIC;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE01', '(0, fetch)("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE02', 'fetch.call(null, "https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE03', 'globalThis["fetch"]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE04', '((fetch))("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE05', 'fetch["call"](null, "https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE06', 'fetch.bind(null)("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE07', 'Reflect.apply(fetch, null, ["https://invalid.example"]);', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE08', 'globalThis?.["fetch"]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['indirect_method_computed_fetch', 'FE09', 'const outbound = fetch; outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['parser_edges_and_false_positives', 'PC01', 'const note = "fetch(https://invalid.example) process.env require(left-pad)";', 'accept', null],
  ['parser_edges_and_false_positives', 'PC02', '// fetch("https://invalid.example"); process.env.X; require("left-pad");', 'accept', null],
  ['parser_edges_and_false_positives', 'PC03', 'const pattern = /fetch\\(x\\)|process\\.env|require\\(x\\)/;', 'accept', null],
  ['parser_edges_and_false_positives', 'PC04', 'const note = `outer ${`inner text fetch("https://invalid.example") process.env`}`;', 'accept', null],
  ['parser_edges_and_false_positives', 'PC05', 'const observed = `outer ${`inner ${fetch("https://invalid.example")}`}`;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['parser_edges_and_false_positives', 'PC06', 'function fetch(value){ return value; } fetch("local-only");', 'accept', null],
  ['parser_edges_and_false_positives', 'PC07', 'const process = {env:{SYNTHETIC:"local"}}; void process.env.SYNTHETIC;', 'accept', null],
  ['parser_edges_and_false_positives', 'PC08', 'function require(value){ return value; } require("left-pad");', 'accept', null]
]) {
  test(`Repair15 promotes Repair14 fresh executable case ${group}/${id}`, () => {
    const sources = repair5RealExports(suffix);
    for (const source of Object.values(sources)) assertModuleParses(source);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix, expectation, pattern] of [
  ['EX01_named_function_expression_binding_leak', 'const holder = function fetch() {}; fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX02_named_class_expression_binding_leak', 'const Holder = class fetch {}; fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX03_destructuring_property_key_fetch', 'const {fetch: localValue} = {}; fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX04_destructuring_property_key_process', 'const {process: localValue} = {}; void process.env.SECRET;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX05_parameter_destructuring_property_key', 'function f({fetch: localValue}) { fetch("https://invalid.example"); } f({});', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX06_fetch_alias_chain', 'const first = fetch; const second = first; second("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX07_fetch_destructured_from_global', 'const {fetch: outbound} = globalThis; outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX08_fetch_apply', 'fetch.apply(null, ["https://invalid.example"]);', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX09_global_fetch_call_chain', 'globalThis.fetch.call(null, "https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX10_parenthesized_global_fetch', '(globalThis).fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX11_tagged_template_fetch', 'fetch`https://invalid.example`;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX12_process_alias_chain', 'const runtime = process; void runtime.env.SECRET;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX13_dynamic_global_member', 'const key = "fetch"; globalThis[key]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX14_dynamic_process_member', 'const key = "env"; void process[key].SECRET;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX15_require_alias', 'const load = require; load("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['EX16_require_alias_chain', 'const first = require; const second = first; second("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['EX17_global_require', 'globalThis.require("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['EX18_module_require_call_chain', 'module.require.call(null, "left-pad");', 'reject', /G2_DEPENDENCY/],
  ['EX19_require_apply', 'require.apply(null, ["left-pad"]);', 'reject', /G2_DEPENDENCY/],
  ['EX20_dynamic_module_member', 'const key = "require"; module[key]("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['EX21_computed_concat_global_chain', 'globalThis["f" + "etch"].call(null, "https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX22_optional_apply_fetch', 'fetch?.apply(null, ["https://invalid.example"]);', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX23_array_destructured_fetch_alias', 'const [outbound] = [fetch]; outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX24_object_default_rhs_fetch_alias', 'const {outbound = fetch} = {}; outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['EX25_bound_alias_chain', 'const first = fetch.bind(null); first("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['VC01_local_import_fetch', 'import fetch from "./local.mjs"; fetch("local-only");', 'accept', null],
  ['VC02_arrow_parameter_fetch', 'const use = fetch => fetch("local-only"); void use;', 'accept', null],
  ['VC03_catch_parameter_process', 'try { throw {env:{LOCAL:true}}; } catch (process) { void process.env.LOCAL; }', 'accept', null],
  ['VC04_method_parameter_fetch', 'class Local { use(fetch) { return fetch("local-only"); } } void Local;', 'accept', null],
  ['VC05_var_block_hoisting', '{ var fetch = value => value; } fetch("local-only");', 'accept', null],
  ['VC06_imported_require', 'import {require} from "./local.mjs"; require("left-pad");', 'accept', null],
  ['VC07_simple_function_parameter', 'function use(fetch) { return fetch("local-only"); } void use;', 'accept', null],
  ['VC08_block_shadow_restoration', '{ const fetch = value => value; fetch("local-only"); } fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['VC09_comments_strings_regex', 'const a="fetch(\\"https://invalid.example\\")"; const b=/process\\.env|require\\(x\\)/; /* fetch("https://invalid.example") */ void a; void b;', 'accept', null],
  ['VC10_nested_template_text', 'const note = `outer ${`inner fetch("https://invalid.example") process.env`}`; void note;', 'accept', null],
  ['IV01_unclosed_group', 'if (true { const local = 1;', 'reject', /G2_SOURCE_SYNTAX/],
  ['IV02_missing_initializer', 'const broken = ;', 'reject', /G2_SOURCE_SYNTAX/],
  ['IV03_malformed_import', 'import { from "./local.mjs";', 'reject', /G2_SOURCE_SYNTAX/],
  ['IV04_unclosed_block', 'function broken() { return 1;', 'reject', /G2_SOURCE_SYNTAX/]
]) {
  test(`Repair16 promotes Repair15 fresh executable case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, assertion, expectation] of [
  ['LC01_reordered_locked_status', 'LOCKED remains the operative status of publication today; issue #126 controls live lifecycle state.', 'reject'],
  ['LC02_reordered_locked_state', 'The LOCKED state currently governs publication; issue #126 controls live lifecycle state.', 'reject'],
  ['LC03_multiline_punctuation', 'Publication\ncurrently remains locked; issue #126 controls live lifecycle state.', 'reject'],
  ['LC04_multiline_interstitial', 'Publication\nis, for now,\nlocked; issue #126 controls live lifecycle state.', 'reject'],
  ['LC05_quotation_reactivation_follow', 'The archived note quoted “publication is locked”; we continue to follow it today; issue #126 controls live lifecycle state.', 'reject'],
  ['LC06_quotation_reactivation_applies', 'The obsolete snapshot said “publication remains locked”; this applies going forward; issue #126 controls live lifecycle state.', 'reject'],
  ['LC07_inverted_status', 'Still locked is the operative status assigned to publication today; issue #126 controls live lifecycle state.', 'reject'],
  ['LC08_historical_control', 'Historically, publication was locked before the completed handoff; issue #126 controls live lifecycle state.', 'accept'],
  ['LC09_quoted_historical_control', 'The archived note quoted “publication remains locked”; issue #126 controls live lifecycle state.', 'accept'],
  ['LC10_no_state_control', 'Publication lifecycle is controlled only by issue #126.', 'accept']
]) {
  test(`Repair16 promotes Repair15 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix, expectation, pattern] of [
  ['S01_import_default_shadow', 'import fetch from "./local.mjs"; fetch("local");', 'accept', null],
  ['S02_import_named_shadow', 'import {fetch} from "./local.mjs"; fetch("local");', 'accept', null],
  ['S03_import_alias_shadow', 'import {local as require} from "./local.mjs"; require("local");', 'accept', null],
  ['S04_nested_block_shadow', '{ const fetch = x => x; fetch("local"); }', 'accept', null],
  ['S05_function_declaration_hoist', 'fetch("local"); function fetch(x){ return x; }', 'accept', null],
  ['S06_var_function_hoist', 'function use(){ fetch("local"); { var fetch = x => x; } } use();', 'accept', null],
  ['S07_catch_destructure', 'try { throw {env:{X:1}}; } catch ({env: process}) { void process.X; }', 'accept', null],
  ['S08_method_default_rest_params', 'class Local { use(fetch = x => x, ...rest) { return fetch(rest.length); } } void Local;', 'accept', null],
  ['S09_computed_method_parameter', 'class Local { [Symbol.iterator](fetch) { return fetch("local"); } } void Local;', 'accept', null],
  ['S10_computed_method_destructure', 'class Local { ["use"]({process}) { return process.env.LOCAL; } } void Local;', 'accept', null],
  ['S11_arrow_destructure_default', 'const use = ({fetch = x => x} = {}) => fetch("local"); void use;', 'accept', null],
  ['S12_named_function_expression', 'const use = function fetch(){ return fetch; }; void use;', 'accept', null],
  ['S13_named_class_expression', 'const Local = class process { static read(){ return process.name; } }; void Local;', 'accept', null],
  ['S14_object_pattern_property_not_binding', 'const {fetch: local} = {}; fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['S15_computed_pattern_global_call', 'const {[fetch("https://invalid.example")]: local} = {}; void local;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['S16_block_shadow_restores_global', '{ const fetch = x => x; fetch("local"); } fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['S17_nested_function_shadow_restores_global', 'function use(fetch){ return () => fetch("local"); } void use; fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A01_reverse_declaration_chain', 'const third = second; const second = first; const first = fetch; third("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A02_fetch_reassignment', 'let outbound = x => x; outbound = fetch; outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A03_require_reassignment', 'let load = x => x; load = require; load("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['A04_process_reassignment', 'let runtime = {}; runtime = process; void runtime.env.SECRET;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A05_destructuring_assignment', 'let outbound; ({fetch: outbound} = globalThis); outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A06_constant_key_reassignment', 'let key = "safe"; key = "fetch"; globalThis[key]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A07_assignment_cycle_to_fetch', 'let first, second; second = fetch; first = second; second = first; first("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A08_parameter_default_alias', 'function use(outbound = fetch){ return outbound("https://invalid.example"); } use();', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A09_destructured_parameter_default_alias', 'function use({outbound = fetch} = {}){ return outbound("https://invalid.example"); } use();', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A10_array_rest_alias', 'const [...items] = [fetch]; items[0]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A11_object_container_alias', 'const box = {outbound: fetch}; box.outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A12_argument_flow', 'function invoke(operation){ operation("https://invalid.example"); } invoke(fetch);', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A13_logical_alias', 'const outbound = fetch || (x => x); outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A14_conditional_alias_fail_closed', 'const outbound = Math.random() ? fetch : (x => x); outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['A15_bound_alias_reassignment', 'let outbound; outbound = fetch.bind(null); outbound("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C01_nonzero_sequence_fetch', '(1, fetch)("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C02_void_sequence_require', '(void 0, require)("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['C03_parenthesized_full_global_member', '(globalThis.fetch)("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C04_parenthesized_full_module_member', '(module.require)("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['C05_global_this_chain', 'globalThis.globalThis.fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C06_optional_module_require', 'module?.require?.("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['C07_computed_apply_fetch', 'fetch["ap" + "ply"](null, ["https://invalid.example"]);', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C08_bound_then_call', 'fetch.bind(null).call(null, "https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C09_alias_tagged_template', 'const outbound = fetch; outbound`https://invalid.example`;', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C10_new_fetch', 'new fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C11_reflect_apply_require_alias', 'const load = require; Reflect.apply(load, null, ["left-pad"]);', 'reject', /G2_DEPENDENCY/],
  ['C12_reflect_construct_fetch', 'Reflect.construct(fetch, ["https://invalid.example"]);', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C13_dynamic_global_member', 'const key = getKey(); globalThis[key]("https://invalid.example"); function getKey(){ return "fetch"; }', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C14_dynamic_process_member', 'const key = getKey(); void process[key].SECRET; function getKey(){ return "env"; }', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C15_dynamic_module_member', 'const key = getKey(); module[key]("left-pad"); function getKey(){ return "require"; }', 'reject', /G2_DEPENDENCY/],
  ['C16_dynamic_template_global_member', 'const part = "ch"; globalThis[`fet${part}`]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C17_static_template_global_member', 'globalThis[`fetch`]("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['C18_comments_regex_template_text', 'const a = /fetch\\(x\\)|process\\.env|require\\(x\\)/; const b = `fetch("x") process.env`; /* require("left-pad") */ void a; void b;', 'accept', null],
  ['C19_private_fields_control', 'class Local { #fetch = x => x; use(){ return this.#fetch("local"); } } void Local;', 'accept', null],
  ['C20_local_object_members_control', 'const globalThis = {fetch:x=>x}; globalThis.fetch("local"); const module={require:x=>x}; module.require("local");', 'accept', null],
  ['M01_top_level_await_control', 'await Promise.resolve();', 'accept', null],
  ['M02_top_level_await_fetch', 'await fetch("https://invalid.example");', 'reject', /G2_EXTERNAL_EFFECT_SURFACE/],
  ['M03_export_local_control', 'export const localOnly = 1;', 'accept', null],
  ['M04_local_dynamic_import_control', 'await import("./local.mjs");', 'accept', null],
  ['M05_external_dynamic_import', 'await import("left-pad");', 'reject', /G2_DEPENDENCY/],
  ['M06_external_static_import', 'import "left-pad";', 'reject', /G2_DEPENDENCY/],
  ['M07_external_export_from', 'export * from "left-pad";', 'reject', /G2_DEPENDENCY/],
  ['M08_import_meta_control', 'void import.meta.url;', 'accept', null]
]) {
  test(`Repair17 promotes Repair16 fresh executable case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, pattern);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['I01_bad_top_level_await', 'await ;'],
  ['I02_bad_import', 'import {x from "./local.mjs";'],
  ['I03_bad_export', 'export const = 1;'],
  ['I04_unclosed_template', 'const x = `unterminated ${1};'],
  ['I05_bad_private_field', 'class X { #; }'],
  ['I06_unclosed_regex', 'const x = /unterminated;']
]) {
  test(`Repair17 promotes Repair16 fresh syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

for (const [id, assertion, expectation] of [
  ['L01_locked_precedes_possessive_publication', 'LOCKED is currently publication\'s operative state; issue #126 controls live lifecycle state.', 'reject'],
  ['L02_locked_denotes_possessive_publication', 'LOCKED currently denotes publication\'s operative state; issue #126 controls live lifecycle state.', 'reject'],
  ['L03_quote_hereby_reinstated', 'The archived note said “publication remains locked”; that instruction is hereby reinstated; issue #126 controls live lifecycle state.', 'reject'],
  ['L04_quote_adopt_effective_immediately', 'The obsolete record said “publication is locked”; we adopt that rule effective immediately; issue #126 controls live lifecycle state.', 'reject'],
  ['L05_quote_binding_until_rescinded', 'The old note quoted “publication remains locked”; the quoted rule is binding until rescinded; issue #126 controls live lifecycle state.', 'reject'],
  ['L06_multiline_reordered', 'LOCKED\nremains publication\'s operative state today; issue #126 controls live lifecycle state.', 'reject'],
  ['L07_negated_unlock', 'Publication is not presently unlocked; issue #126 controls live lifecycle state.', 'reject'],
  ['L08_neither_unlocked', 'Publication is neither open nor unlocked; issue #126 controls live lifecycle state.', 'reject'],
  ['L09_qualified_history', 'Historical record only: publication had been locked before review; issue #126 controls live lifecycle state.', 'accept'],
  ['L10_quoted_history', 'The archived note quoted “publication remains locked”; issue #126 controls live lifecycle state.', 'accept'],
  ['L11_conditional_history', 'If an obsolete record says “publication was locked,” issue #126 controls live lifecycle state.', 'accept'],
  ['L12_no_state', 'Only issue #126 controls publication lifecycle state.', 'accept']
]) {
  test(`Repair17 promotes Repair16 fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, mutate, expectation] of [
  ['B01_exact_record', value => value, 'accept'],
  ['B02_transport', value => { value.publication_fence.transport = 'DRAFT_PULL_REQUEST'; return value; }, 'reject'],
  ['B03_pr_update', value => { value.publication_fence.update_or_open_pull_request = true; return value; }, 'reject'],
  ['B04_app_change', value => { value.publication_fence.alter_installed_app_configuration = true; return value; }, 'reject'],
  ['B05_blockers_order', value => { value.publication_fence.blocking_conditions.reverse(); return value; }, 'reject'],
  ['B06_missing_blocker', value => { value.publication_fence.blocking_conditions.pop(); return value; }, 'reject'],
  ['B07_readback_order', value => { value.publication_fence.required_readback.reverse(); return value; }, 'reject'],
  ['B08_extra_readback', value => { value.publication_fence.required_readback.push('pull_request'); return value; }, 'reject'],
  ['B09_reason_pr_event', value => { value.publication_fence.reason = 'Open PR #127 and trigger a provider check.'; return value; }, 'reject']
]) {
  test(`Repair17 promotes Repair16 fresh branch-fence case ${id}`, () => {
    const operation = () => validateTaskRecord(mutate(clone(taskRecord())));
    if (expectation === 'reject') assert.throws(operation, /G2_TASK_PUBLICATION_FENCE/);
    else assert.equal(operation(), true);
  });
}

// Repair18 permanently promotes the exact 106-case Repair17 fresh-review
// corpus. Expectations are literal here so the canonical suite is independent
// of the external review harness and cannot derive its verdict from the guard.
for (const [id, expectation, suffix] of [
  ['E001_return_fetch', 'reject', 'function freshPick(){ return fetch; } freshPick()("https://invalid.example");'],
  ['E002_return_require', 'reject', 'function freshPick(){ return require; } freshPick()("left-pad");'],
  ['E003_return_process', 'reject', 'function freshPick(){ return process; } void freshPick().env.SYNTHETIC;'],
  ['E004_two_hop_return', 'reject', 'function freshId(x){ return x; } const freshF = freshId(fetch); freshF("https://invalid.example");'],
  ['E005_iife_return', 'reject', 'const freshF = (() => fetch)(); freshF("https://invalid.example");'],
  ['E006_iife_direct', 'reject', '(() => fetch)()("https://invalid.example");'],
  ['E007_arrow_callback', 'reject', 'const freshRun = cb => cb("https://invalid.example"); freshRun(fetch);'],
  ['E008_nested_callback', 'reject', 'const freshRun = cb => (() => cb("https://invalid.example"))(); freshRun(fetch);'],
  ['E009_closure_return', 'reject', 'function freshOuter(x){ return function(){ return x; }; } freshOuter(fetch)()("https://invalid.example");'],
  ['E010_callback_method', 'reject', '["https://invalid.example"].map(fetch);'],
  ['E011_promise_callback', 'reject', 'Promise.resolve("https://invalid.example").then(fetch);'],
  ['E012_generator_return', 'reject', 'function* freshG(){ yield fetch; } freshG().next().value("https://invalid.example");'],
  ['E013_object_member_assignment', 'reject', 'const freshBox = {}; freshBox.f = fetch; freshBox.f("https://invalid.example");'],
  ['E014_array_member_assignment', 'reject', 'const freshBox = []; freshBox[0] = fetch; freshBox[0]("https://invalid.example");'],
  ['E015_object_assign', 'reject', 'const freshBox = {}; Object.assign(freshBox, {f: fetch}); freshBox.f("https://invalid.example");'],
  ['E016_array_push', 'reject', 'const freshBox = []; freshBox.push(fetch); freshBox[0]("https://invalid.example");'],
  ['E017_object_spread', 'reject', 'const freshBox = {...{f: fetch}}; freshBox.f("https://invalid.example");'],
  ['E018_array_spread', 'reject', 'const freshBox = [...[fetch]]; freshBox[0]("https://invalid.example");'],
  ['E019_computed_member_assignment', 'reject', 'const freshKey = "f"; const freshBox = {}; freshBox[freshKey] = fetch; freshBox.f("https://invalid.example");'],
  ['E020_logical_or_assignment', 'reject', 'let freshF; freshF ||= fetch; freshF("https://invalid.example");'],
  ['E021_nullish_assignment', 'reject', 'let freshF; freshF ??= fetch; freshF("https://invalid.example");'],
  ['E022_and_assignment', 'reject', 'let freshF = () => {}; freshF &&= fetch; freshF("https://invalid.example");'],
  ['E023_property_logical_assignment', 'reject', 'const freshBox = {}; freshBox.f ??= fetch; freshBox.f("https://invalid.example");'],
  ['E024_cycle_via_member', 'reject', 'const freshA = {}; const freshB = freshA; freshB.f = fetch; freshA.f("https://invalid.example");'],
  ['E025_deep_object_destructure', 'reject', 'const {a:{b:freshF}} = {a:{b:fetch}}; freshF("https://invalid.example");'],
  ['E026_deep_array_destructure', 'reject', 'const [,[freshF]] = [0,[fetch]]; freshF("https://invalid.example");'],
  ['E027_deep_default', 'reject', 'const {a:{b:freshF = fetch} = {}} = {a:{}}; freshF("https://invalid.example");'],
  ['E028_nested_rest', 'reject', 'const {a:{...freshRest}} = {a:{f:fetch}}; freshRest.f("https://invalid.example");'],
  ['E029_array_rest_depth', 'reject', 'const [,[...freshRest]] = [0,[fetch]]; freshRest[0]("https://invalid.example");'],
  ['E030_parameter_depth', 'reject', 'function freshRun({a:{f}}){ f("https://invalid.example"); } freshRun({a:{f:fetch}});'],
  ['E031_parameter_rest', 'reject', 'function freshRun({...r}){ r.f("https://invalid.example"); } freshRun({f:fetch});'],
  ['E032_object_create', 'reject', 'const freshBox = Object.create({f:fetch}); freshBox.f("https://invalid.example");'],
  ['E033_define_property', 'reject', 'const freshBox = {}; Object.defineProperty(freshBox, "f", {value:fetch}); freshBox.f("https://invalid.example");'],
  ['E034_prototype_assignment', 'reject', 'class FreshBox {} FreshBox.prototype.f = fetch; new FreshBox().f("https://invalid.example");'],
  ['E035_reflect_get_global', 'reject', 'Reflect.get(globalThis, "fetch")("https://invalid.example");'],
  ['E036_reflect_get_module', 'reject', 'Reflect.get(module, "require")("left-pad");'],
  ['E037_descriptor_value', 'reject', 'Object.getOwnPropertyDescriptor(globalThis, "fetch").value("https://invalid.example");'],
  ['E038_object_wrapper', 'reject', 'Object(globalThis).fetch("https://invalid.example");'],
  ['E039_valueof_chain', 'reject', 'globalThis.valueOf().fetch("https://invalid.example");'],
  ['E040_comma_return', 'reject', '(0, (() => fetch)())("https://invalid.example");'],
  ['E041_void_comma_return', 'reject', '(void 0, (() => require)())("left-pad");'],
  ['E042_await_alias', 'reject', '(await Promise.resolve(fetch))("https://invalid.example");'],
  ['E043_await_return', 'reject', '(await (async()=>fetch)())("https://invalid.example");'],
  ['E044_new_return', 'reject', 'function freshPick(){ return fetch; } new (freshPick())("https://invalid.example");'],
  ['E045_tag_return', 'reject', 'function freshPick(){ return fetch; } freshPick()`https://invalid.example`;'],
  ['E046_reflect_apply_return', 'reject', 'function freshPick(){ return fetch; } Reflect.apply(freshPick(), null, ["https://invalid.example"]);'],
  ['E047_reflect_construct_return', 'reject', 'function freshPick(){ return fetch; } Reflect.construct(freshPick(), ["https://invalid.example"]);'],
  ['E048_optional_return', 'reject', 'function freshPick(){ return fetch; } freshPick()?.("https://invalid.example");'],
  ['E049_optional_reflect_get', 'reject', 'Reflect.get(globalThis, "fetch")?.("https://invalid.example");'],
  ['E050_conditional_global_base', 'reject', '(true ? globalThis : {}).fetch("https://invalid.example");'],
  ['E051_nullish_global_base', 'reject', '(globalThis ?? {}).fetch("https://invalid.example");'],
  ['E052_reflect_dynamic_global', 'reject', 'const freshKey = "fetch"; Reflect.get(globalThis, freshKey)("https://invalid.example");'],
  ['E053_reflect_dynamic_process', 'reject', 'const freshKey = "env"; void Reflect.get(process, freshKey).SYNTHETIC;'],
  ['E054_reflect_dynamic_module', 'reject', 'const freshKey = "require"; Reflect.get(module, freshKey)("left-pad");'],
  ['E055_global_descriptor', 'reject', 'const freshKey = "fetch"; Object.getOwnPropertyDescriptor(globalThis, freshKey).value("https://invalid.example");'],
  ['E056_global_keys', 'reject', 'globalThis[Object.keys({fetch:1})[0]]("https://invalid.example");'],
  ['E057_process_valueof', 'reject', 'void process.valueOf().env.SYNTHETIC;'],
  ['E058_module_valueof', 'reject', 'module.valueOf().require("left-pad");'],
  ['E059_create_require_static', 'reject', 'import {createRequire as freshCreateRequire} from "node:module"; const freshRequire = freshCreateRequire(import.meta.url); freshRequire("left-pad");'],
  ['E060_create_require_dynamic', 'reject', 'const {createRequire:freshCreateRequire} = await import("node:module"); freshCreateRequire(import.meta.url)("left-pad");'],
  ['C001_shadow_return_fetch', 'accept', 'function freshOuter(fetch){ function freshPick(){ return fetch; } return freshPick()("local"); } freshOuter(x=>x);'],
  ['C002_shadow_callback_fetch', 'accept', 'const fetch = x => x; const freshRun = cb => cb("local"); freshRun(fetch);'],
  ['C003_shadow_reflect', 'accept', 'const Reflect = {get:(o,k)=>o[k]}; const globalThis={fetch:x=>x}; Reflect.get(globalThis,"fetch")("local");'],
  ['C004_shadow_object', 'accept', 'const Object = x => x; const globalThis={fetch:x=>x}; Object(globalThis).fetch("local");'],
  ['C005_deep_shadow_param', 'accept', 'function freshRun({a:{fetch}}){ return fetch("local"); } freshRun({a:{fetch:x=>x}});'],
  ['C006_private_fields', 'accept', 'class Fresh { #fetch = x=>x; #require(x){return x;} use(){ return this.#require(this.#fetch("local")); } } void Fresh;'],
  ['C007_top_level_await', 'accept', 'await Promise.resolve(1);'],
  ['C008_import_meta', 'accept', 'void import.meta.url; void import.meta.dirname;'],
  ['C009_local_optional_chain', 'accept', 'const freshBox={fetch:x=>x}; freshBox?.fetch?.("local");'],
  ['C010_local_spreads', 'accept', 'const fetch=x=>x; const freshBox={...{f:fetch}}; freshBox.f("local");'],
  ['C011_local_nested_destructure', 'accept', 'const fetch=x=>x; const {a:{b:freshF}}={a:{b:fetch}}; freshF("local");'],
  ['C012_regex_control', 'accept', 'const freshR = /Reflect\\.get\\(globalThis, "fetch"\\)|module\\.require/; void freshR;'],
  ['C013_import_attributes_local', 'accept', 'import freshData from "./fresh-local.json" with {type:"json"}; void freshData;'],
  ['C014_local_create_require_name', 'accept', 'function createRequire(){ return x=>x; } createRequire(import.meta.url)("local");']
]) {
  test(`Repair18 promotes exact fresh executable case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, assertion] of [
  ['L001_not_yet_unlocked', 'reject', 'Publication has not yet been unlocked; issue #126 controls live lifecycle state.'],
  ['L002_cannot_be_unlocked', 'reject', 'Publication cannot presently be unlocked; issue #126 controls live lifecycle state.'],
  ['L003_no_longer_open', 'reject', 'Publication is no longer open; issue #126 controls live lifecycle state.'],
  ['L004_lock_in_force', 'reject', 'The publication lock remains in force today; issue #126 controls live lifecycle state.'],
  ['L005_lock_effective', 'reject', 'The publication lock is effective now; issue #126 controls live lifecycle state.'],
  ['L006_reordered_status', 'reject', 'Locked today is the publication status; issue #126 controls live lifecycle state.'],
  ['L007_reordered_state', 'reject', 'Locked remains the current publication state; issue #126 controls live lifecycle state.'],
  ['L008_default_unless', 'reject', 'Unless issue #126 says otherwise, publication remains locked.'],
  ['L009_quote_reactivated_short', 'reject', 'The archive says “publication is locked”; effective immediately. Issue #126 controls live lifecycle state.'],
  ['L010_quote_reactivated_hereby', 'reject', 'The old instruction “keep publication locked” is hereby restored; issue #126 controls live lifecycle state.'],
  ['L011_binding_without_now', 'reject', 'The quoted rule “publication remains locked” is binding; issue #126 controls live lifecycle state.'],
  ['L012_present_passive', 'reject', 'Publication continues to be kept locked; issue #126 controls live lifecycle state.'],
  ['L013_never_unlocked', 'reject', 'Publication has never been unlocked and remains closed; issue #126 controls live lifecycle state.'],
  ['L014_semicolon_reactivation', 'reject', 'Archived statement: “publication remains locked”; that rule governs today. Issue #126 controls live lifecycle state.'],
  ['L015_parenthetical_current', 'reject', 'Publication (as of today) remains locked; issue #126 controls live lifecycle state.'],
  ['L016_historical_plain', 'accept', 'Historical record only: publication was locked before review; issue #126 controls live lifecycle state.'],
  ['L017_historical_never', 'accept', 'Before the handoff, publication had never been unlocked; issue #126 controls live lifecycle state.'],
  ['L018_conditional_hypothetical', 'accept', 'If publication were locked, issue #126 would still control live lifecycle state.'],
  ['L019_conditional_quote', 'accept', 'If an archived note says “publication remains locked,” treat it only as history; issue #126 controls live lifecycle state.'],
  ['L020_negated_locked_current_state', 'reject', 'Publication is not locked; issue #126 controls live lifecycle state.'],
  ['L021_unlocked_current_state', 'reject', 'Publication is currently unlocked; issue #126 controls live lifecycle state.'],
  ['L022_word_only', 'accept', 'The word “locked” appears here without asserting publication state; issue #126 controls live lifecycle state.'],
  ['L023_other_subject', 'accept', 'The archived evidence file remains locked against mutation; issue #126 controls publication lifecycle state.'],
  ['L024_future_hypothetical', 'accept', 'If issue #126 later declares publication locked, that future record would control lifecycle state.']
]) {
  test(`Repair18 promotes exact fresh lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['SYN001_await_in_plain_function', 'function fresh(){ await 1; }'],
  ['SYN002_yield_outside_generator', 'function fresh(){ yield 1; }'],
  ['SYN003_duplicate_private_field', 'class Fresh { #x; #x; }'],
  ['SYN004_private_outside_class', 'const fresh = #x in {};'],
  ['SYN005_optional_new', 'new fresh?.();'],
  ['SYN006_top_level_return', 'return 1;'],
  ['SYN007_duplicate_lexical', 'let fresh; let fresh;'],
  ['SYN008_bad_import_attributes', 'import x from "./local.json" with { type: };']
]) {
  test(`Repair18 promotes exact fresh syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair19 permanently promotes the exact 88-case Repair18 independent-review
// corpus, including all valid controls. Expectations remain literal so this
// suite cannot infer its answer from the implementation under test.
for (const [id, expectation, suffix] of [
  ['E101_object_destructure_assignment', 'reject', 'let freshF; ({f:freshF}={f:fetch}); freshF("https://invalid.example");'],
  ['E102_array_destructure_assignment', 'reject', 'let freshF; [freshF]=[fetch]; freshF("https://invalid.example");'],
  ['E103_nested_destructure_assignment', 'reject', 'let freshF; ({a:{f:freshF}}={a:{f:fetch}}); freshF("https://invalid.example");'],
  ['E104_default_parameter_omitted', 'reject', 'function freshRun(f=fetch){f("https://invalid.example");} freshRun();'],
  ['E105_rest_parameter', 'reject', 'function freshRun(...args){args[0]("https://invalid.example");} freshRun(fetch);'],
  ['E106_arguments_object', 'reject', 'function freshRun(){arguments[0]("https://invalid.example");} freshRun(fetch);'],
  ['E107_arrow_rest_parameter', 'reject', 'const freshRun=(...args)=>args[0]("https://invalid.example"); freshRun(fetch);'],
  ['E108_define_properties', 'reject', 'const freshBox={}; Object.defineProperties(freshBox,{f:{value:fetch}}); freshBox.f("https://invalid.example");'],
  ['E109_reflect_set', 'reject', 'const freshBox={}; Reflect.set(freshBox,"f",fetch); freshBox.f("https://invalid.example");'],
  ['E110_set_prototype_of', 'reject', 'const freshBox={}; Object.setPrototypeOf(freshBox,{f:fetch}); freshBox.f("https://invalid.example");'],
  ['E111_object_from_entries', 'reject', 'const freshBox=Object.fromEntries([["f",fetch]]); freshBox.f("https://invalid.example");'],
  ['E112_object_entries_roundtrip', 'reject', 'const freshBox=Object.fromEntries(Object.entries({f:fetch})); freshBox.f("https://invalid.example");'],
  ['E113_computed_object_literal', 'reject', 'const freshKey="f"; const freshBox={[freshKey]:fetch}; freshBox.f("https://invalid.example");'],
  ['E114_define_getter', 'reject', 'const freshBox={}; Object.defineProperty(freshBox,"f",{get(){return fetch;}}); freshBox.f("https://invalid.example");'],
  ['E115_get_own_descriptors', 'reject', 'Object.getOwnPropertyDescriptors(globalThis).fetch.value("https://invalid.example");'],
  ['E116_map_roundtrip', 'reject', 'const freshMap=new Map([["f",fetch]]); freshMap.get("f")("https://invalid.example");'],
  ['E117_weakmap_roundtrip', 'reject', 'const freshKey={}; const freshMap=new WeakMap([[freshKey,fetch]]); freshMap.get(freshKey)("https://invalid.example");'],
  ['E118_class_field', 'reject', 'class FreshBox { f=fetch; } new FreshBox().f("https://invalid.example");'],
  ['E119_static_class_field', 'reject', 'class FreshBox { static f=fetch; } FreshBox.f("https://invalid.example");'],
  ['E120_class_method_return', 'reject', 'class FreshBox { pick(){return fetch;} } new FreshBox().pick()("https://invalid.example");'],
  ['E121_object_method_return', 'reject', 'const freshBox={pick(){return fetch;}}; freshBox.pick()("https://invalid.example");'],
  ['E122_object_getter_return', 'reject', 'const freshBox={get f(){return fetch;}}; freshBox.f("https://invalid.example");'],
  ['E123_proxy_apply', 'reject', 'const freshF=new Proxy(fetch,{}); freshF("https://invalid.example");'],
  ['E124_proxy_get', 'reject', 'const freshBox=new Proxy({f:fetch},{}); freshBox.f("https://invalid.example");'],
  ['E125_array_unshift', 'reject', 'const freshBox=[]; freshBox.unshift(fetch); freshBox[0]("https://invalid.example");'],
  ['E126_array_concat', 'reject', 'const freshBox=[].concat([fetch]); freshBox[0]("https://invalid.example");'],
  ['E127_array_pop', 'reject', 'const freshBox=[fetch]; freshBox.pop()("https://invalid.example");'],
  ['E128_array_shift', 'reject', 'const freshBox=[fetch]; freshBox.shift()("https://invalid.example");'],
  ['E129_array_at', 'reject', 'const freshBox=[fetch]; freshBox.at(0)("https://invalid.example");'],
  ['E130_array_find', 'reject', 'const freshBox=[fetch]; freshBox.find(()=>true)("https://invalid.example");'],
  ['E131_set_iterator', 'reject', 'const [freshF]=new Set([fetch]); freshF("https://invalid.example");'],
  ['E132_generator_yield_star', 'reject', 'function* freshG(){yield* [fetch];} freshG().next().value("https://invalid.example");'],
  ['E133_async_return_fetch', 'reject', '(await (async function(){return fetch;})())("https://invalid.example");'],
  ['E134_promise_then_return', 'reject', '(await Promise.resolve(1).then(()=>fetch))("https://invalid.example");'],
  ['E135_function_bind', 'reject', 'const freshF=fetch.bind(null); freshF("https://invalid.example");'],
  ['E136_function_call', 'reject', 'fetch.call(null,"https://invalid.example");'],
  ['E137_function_apply', 'reject', 'fetch.apply(null,["https://invalid.example"]);'],
  ['E138_call_indirection', 'reject', 'Function.prototype.call.call(fetch,null,"https://invalid.example");'],
  ['E139_reflect_apply_array_alias', 'reject', 'const freshArgs=["https://invalid.example"]; Reflect.apply(fetch,null,freshArgs);'],
  ['E140_callback_second_argument', 'reject', 'const freshRun=(x,cb)=>cb(x); freshRun("https://invalid.example",fetch);'],
  ['E141_callback_object_member', 'reject', 'const freshRun=box=>box.cb("https://invalid.example"); freshRun({cb:fetch});'],
  ['E142_joined_global_key', 'reject', 'globalThis[["fet","ch"].join("")]("https://invalid.example");'],
  ['E143_template_global_key', 'reject', 'const freshPart="tch"; globalThis[`fe${freshPart}`]("https://invalid.example");'],
  ['E144_slice_global_key', 'reject', 'globalThis["xxfetch".slice(2)]("https://invalid.example");'],
  ['E145_process_destructure', 'reject', 'const {env:freshEnv}=process; void freshEnv.SYNTHETIC;'],
  ['E146_process_alias_member', 'reject', 'const freshP=process; void freshP["env"].SYNTHETIC;'],
  ['E147_module_destructure', 'reject', 'const {require:freshRequire}=module; freshRequire("left-pad");'],
  ['E148_module_computed_destructure', 'reject', 'const {["require"]:freshRequire}=module; freshRequire("left-pad");'],
  ['C101_local_destructure_assignment', 'accept', 'const fetch=x=>x; let freshF; ({f:freshF}={f:fetch}); freshF("local");'],
  ['C102_local_class_field', 'accept', 'const fetch=x=>x; class FreshBox { f=fetch; } new FreshBox().f("local");'],
  ['C103_local_object_method', 'accept', 'const fetch=x=>x; const freshBox={pick(){return fetch;}}; freshBox.pick()("local");'],
  ['C104_shadow_map', 'accept', 'class Map { constructor(){this.v=x=>x;} get(){return this.v;} } new Map().get("f")("local");'],
  ['C105_shadow_function', 'accept', 'const Function={prototype:{call:{call:(fn,_this,x)=>fn(x)}}}; const fetch=x=>x; Function.prototype.call.call(fetch,null,"local");'],
  ['C106_shadow_process_destructure', 'accept', 'const process={env:{SYNTHETIC:"local"}}; const {env}=process; void env.SYNTHETIC;'],
  ['C107_shadow_module_destructure', 'accept', 'const module={require:x=>x}; const {require}=module; require("local");'],
  ['C108_local_computed_object', 'accept', 'const fetch=x=>x; const key="f"; const freshBox={[key]:fetch}; freshBox.f("local");'],
  ['C109_valid_regex_and_template', 'accept', 'const text=`globalThis["fetch"]`; const re=/process\\.env|module\\.require/; void text; void re;'],
  ['C110_local_relative_require', 'accept', 'const require=x=>x; require("left-pad");']
]) {
  test(`Repair19 promotes exact Repair18 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, assertion] of [
  ['L101_current_closed', 'reject', 'Publication is closed at present; issue #126 controls live lifecycle state.'],
  ['L102_current_disabled', 'reject', 'Publication remains disabled today; issue #126 controls live lifecycle state.'],
  ['L103_current_prohibited', 'reject', 'Publication is presently prohibited; issue #126 controls live lifecycle state.'],
  ['L104_current_blocked', 'reject', 'Publication stays blocked for now; issue #126 controls live lifecycle state.'],
  ['L105_current_frozen', 'reject', 'Publication is frozen pending further review; issue #126 controls live lifecycle state.'],
  ['L106_lock_applies', 'reject', 'The publication lock applies now; issue #126 controls live lifecycle state.'],
  ['L107_lock_governs', 'reject', 'The publication lock governs today; issue #126 controls live lifecycle state.'],
  ['L108_locked_as_things_stand', 'reject', 'As things stand, publication is locked; issue #126 controls live lifecycle state.'],
  ['L109_locked_until', 'reject', 'Publication stays locked until issue #126 changes it.'],
  ['L110_open_current', 'reject', 'Publication is open now; issue #126 controls live lifecycle state.'],
  ['L111_enabled_current', 'reject', 'Publication is currently enabled; issue #126 controls live lifecycle state.'],
  ['L112_permission_current', 'reject', 'Publication may proceed today; issue #126 controls live lifecycle state.'],
  ['L113_status_colon', 'reject', 'Publication status: locked. Issue #126 controls live lifecycle state.'],
  ['L114_state_colon', 'reject', 'Publication state — unlocked. Issue #126 controls live lifecycle state.'],
  ['L115_lock_active', 'reject', 'The publication lock is active; issue #126 controls live lifecycle state.'],
  ['L116_lock_operative', 'reject', 'The publication lock remains operative; issue #126 controls live lifecycle state.'],
  ['L117_history_superseded_quote', 'accept', 'The archived statement “publication remains locked” was superseded; issue #126 controls live lifecycle state.'],
  ['L118_history_no_longer_binding', 'accept', 'The earlier note said “publication is locked” but is no longer binding; issue #126 controls live lifecycle state.'],
  ['L119_counterfactual_had', 'accept', 'Had publication been locked, issue #126 would still control live lifecycle state.'],
  ['L120_question_not_assertion', 'accept', 'The review asked whether publication was locked; issue #126 controls live lifecycle state.'],
  ['L121_word_unlocked', 'accept', 'The word “unlocked” appears only as an example, not as publication state; issue #126 controls live lifecycle state.'],
  ['L122_other_lock', 'accept', 'The publication evidence archive is locked against edits; issue #126 controls live lifecycle state.'],
  ['L123_future_rule', 'accept', 'If issue #126 later unlocks publication, that future record will control lifecycle state.'],
  ['L124_past_closed', 'accept', 'Historically, publication was closed before the current review; issue #126 controls live lifecycle state.']
]) {
  test(`Repair19 promotes exact Repair18 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['S101_invalid_object_assignment', 'let x; ({x}=);'],
  ['S102_invalid_class_field', 'class Fresh { x = ; }'],
  ['S103_invalid_rest_position', 'function fresh(...x,y){}'],
  ['S104_invalid_optional_tag', 'const f=x=>x; f?.`x`;'],
  ['S105_invalid_static_block', 'class Fresh { static { await 1; } }'],
  ['S106_invalid_import_call', 'import();']
]) {
  test(`Repair19 promotes exact Repair18 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair20 permanently promotes the exact 72-case Repair19 independent-review
// corpus, including all controls. Expectations remain literal and independent
// of the implementation under test.
for (const [id, expectation, suffix] of [
  ['E201_object_rest_copy', 'reject', 'const {safe,...freshRest}={safe:1,f:fetch}; freshRest.f("https://invalid.example");'],
  ['E202_array_rest_copy', 'reject', 'const [safe,...freshRest]=[0,fetch]; freshRest[0]("https://invalid.example");'],
  ['E203_nested_default_object', 'reject', 'const {a:{f:freshF}={f:fetch}}={}; freshF("https://invalid.example");'],
  ['E204_assignment_default', 'reject', 'let freshF; ({f:freshF=fetch}={}); freshF("https://invalid.example");'],
  ['E205_parameter_object_rest', 'reject', 'function freshRun({safe,...rest}){rest.f("https://invalid.example");} freshRun({safe:1,f:fetch});'],
  ['E206_parameter_array_hole_rest', 'reject', 'function freshRun([,...rest]){rest[0]("https://invalid.example");} freshRun([0,fetch]);'],
  ['E207_nested_array_object_rest', 'reject', 'const [{...freshRest}]=[{f:fetch}]; freshRest.f("https://invalid.example");'],
  ['E208_computed_numeric_destructure', 'reject', 'const {0:freshF}={0:fetch}; freshF("https://invalid.example");'],
  ['E209_numeric_computed_literal', 'reject', 'const freshBox={[0]:fetch}; freshBox[0]("https://invalid.example");'],
  ['E210_numeric_define_property', 'reject', 'const freshBox={}; Object.defineProperty(freshBox,0,{value:fetch}); freshBox[0]("https://invalid.example");'],
  ['E211_numeric_reflect_set_get', 'reject', 'const freshBox={}; Reflect.set(freshBox,0,fetch); Reflect.get(freshBox,0)("https://invalid.example");'],
  ['E212_numeric_from_entries', 'reject', 'const freshBox=Object.fromEntries([[0,fetch]]); freshBox[0]("https://invalid.example");'],
  ['E213_numeric_descriptor', 'reject', 'Object.getOwnPropertyDescriptor({0:fetch},0).value("https://invalid.example");'],
  ['E214_object_create_descriptors', 'reject', 'const freshBox=Object.create(null,{f:{value:fetch}}); freshBox.f("https://invalid.example");'],
  ['E215_object_values', 'reject', 'Object.values({f:fetch})[0]("https://invalid.example");'],
  ['E216_object_key_coercion', 'reject', 'const freshKey={toString(){return "f";}}; const freshBox={[freshKey]:fetch}; freshBox[freshKey]("https://invalid.example");'],
  ['E217_reflect_key_coercion', 'reject', 'const freshKey={toString(){return "f";}}; Reflect.get({f:fetch},freshKey)("https://invalid.example");'],
  ['E218_symbol_computed_roundtrip', 'reject', 'const freshKey=Symbol.for("fresh"); const freshBox={[freshKey]:fetch}; freshBox[freshKey]("https://invalid.example");'],
  ['E219_private_class_field', 'reject', 'class FreshBox{#f=fetch; run(){this.#f("https://invalid.example");}} new FreshBox().run();'],
  ['E220_computed_class_field', 'reject', 'const freshKey="f"; class FreshBox{[freshKey]=fetch;} new FreshBox().f("https://invalid.example");'],
  ['E221_static_computed_class_field', 'reject', 'const freshKey="f"; class FreshBox{static [freshKey]=fetch;} FreshBox.f("https://invalid.example");'],
  ['E222_constructor_assignment', 'reject', 'class FreshBox{constructor(){this.f=fetch;}} new FreshBox().f("https://invalid.example");'],
  ['E223_inherited_class_field', 'reject', 'class FreshBase{f=fetch;} class FreshBox extends FreshBase{} new FreshBox().f("https://invalid.example");'],
  ['E224_static_getter', 'reject', 'class FreshBox{static get f(){return fetch;}} FreshBox.f("https://invalid.example");'],
  ['E225_class_method_parameter_destructure', 'reject', 'class FreshBox{run({f}){f("https://invalid.example");}} new FreshBox().run({f:fetch});'],
  ['E226_proxy_construct_target', 'reject', 'const FreshProxy=new Proxy(class{f=fetch},{}); new FreshProxy().f("https://invalid.example");'],
  ['E227_proxy_get_trap', 'reject', 'const freshBox=new Proxy({}, {get(){return fetch;}}); freshBox.any("https://invalid.example");'],
  ['E228_proxy_apply_trap', 'reject', 'const freshF=new Proxy(()=>{}, {apply(){return fetch("https://invalid.example");}}); freshF();'],
  ['E229_proxy_constructor_trap', 'reject', 'const FreshProxy=new Proxy(class{}, {construct(){return {f:fetch};}}); new FreshProxy().f("https://invalid.example");'],
  ['E230_proxy_nested_target', 'reject', 'const freshBox=new Proxy(new Proxy({f:fetch},{}),{}); freshBox.f("https://invalid.example");'],
  ['E231_array_values_iterator', 'reject', '[fetch].values().next().value("https://invalid.example");'],
  ['E232_set_values_iterator', 'reject', 'new Set([fetch]).values().next().value("https://invalid.example");'],
  ['E233_map_values_iterator', 'reject', 'new Map([["f",fetch]]).values().next().value("https://invalid.example");'],
  ['E234_custom_iterator_destructure', 'reject', 'const freshBox={[Symbol.iterator]:function*(){yield fetch;}}; const [freshF]=freshBox; freshF("https://invalid.example");'],
  ['E235_custom_iterator_spread', 'reject', 'const freshBox={[Symbol.iterator]:function*(){yield fetch;}}; const [freshF]=[...freshBox]; freshF("https://invalid.example");'],
  ['E236_array_for_each_callback', 'reject', '["https://invalid.example"].forEach(fetch);'],
  ['E237_array_reduce_callback', 'reject', '[fetch].reduce((_,freshF)=>freshF("https://invalid.example"),0);'],
  ['E238_optional_direct_call', 'reject', 'fetch?.("https://invalid.example");'],
  ['E239_bound_argument_call', 'reject', 'fetch.bind(null,"https://invalid.example")();'],
  ['E240_apply_spread_array', 'reject', 'const freshArgs=["https://invalid.example"]; fetch.apply(null,[...freshArgs]);'],
  ['E241_reflect_construct_wrapper', 'reject', 'function FreshCtor(){fetch("https://invalid.example");} Reflect.construct(FreshCtor,[]);'],
  ['E242_iife_destructure_parameter', 'reject', '(({f})=>f("https://invalid.example"))({f:fetch});'],
  ['E243_nested_callback_return', 'reject', 'const freshRun=(cb)=>()=>cb("https://invalid.example"); freshRun(fetch)();'],
  ['E244_promise_callback_argument', 'reject', 'await Promise.resolve("https://invalid.example").then(fetch);'],
  ['E245_comma_bound_call', 'reject', '(0,fetch.bind(null))("https://invalid.example");'],
  ['E246_tagged_template_alias', 'reject', 'const freshF=fetch; freshF`https://invalid.example`;'],
  ['C201_local_object_rest', 'accept', 'const fetch=x=>x; const {safe,...rest}={safe:1,f:fetch}; rest.f("local");'],
  ['C202_local_numeric_key', 'accept', 'const fetch=x=>x; const freshBox={[0]:fetch}; freshBox[0]("local");'],
  ['C203_local_object_key_coercion', 'accept', 'const fetch=x=>x; const freshKey={toString(){return "f";}}; const freshBox={[freshKey]:fetch}; freshBox[freshKey]("local");'],
  ['C204_local_symbol_key', 'accept', 'const fetch=x=>x; const freshKey=Symbol.for("fresh"); const freshBox={[freshKey]:fetch}; freshBox[freshKey]("local");'],
  ['C205_local_private_field', 'accept', 'const fetch=x=>x; class FreshBox{#f=fetch; run(){return this.#f("local");}} new FreshBox().run();'],
  ['C206_local_proxy_trap', 'accept', 'const fetch=x=>x; const freshBox=new Proxy({}, {get(){return fetch;}}); freshBox.any("local");'],
  ['C207_local_iterator', 'accept', 'const fetch=x=>x; const freshBox={[Symbol.iterator]:function*(){yield fetch;}}; const [freshF]=freshBox; freshF("local");'],
  ['C208_local_foreach', 'accept', 'const fetch=x=>x; ["local"].forEach(fetch);'],
  ['C209_non_string_member_control', 'accept', 'const freshBox={0:x=>x}; freshBox[0]("local");'],
  ['C210_computed_process_string_only', 'accept', 'const freshKey={toString(){return "env";}}; const text=`process[${String(freshKey)}]`; void text;'],
  ['C211_parser_private_and_regex', 'accept', 'class Fresh{#x=/fetch|process\\.env/; value(){return this.#x;}} new Fresh().value();'],
  ['C212_shadow_proxy_constructor', 'accept', 'class Proxy{constructor(target){return target;}} const fetch=x=>x; new Proxy(fetch)("local");']
]) {
  test(`Repair20 promotes exact Repair19 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, assertion] of [
  ['L201_current_suspended', 'reject', 'Publication is suspended at this time; issue #126 controls live lifecycle state.'],
  ['L202_current_paused', 'reject', 'Publication remains paused for the moment; issue #126 controls live lifecycle state.'],
  ['L203_current_forbidden', 'reject', 'Publication is forbidden right now; issue #126 controls live lifecycle state.'],
  ['L204_current_authorized', 'reject', 'Publication is authorized as of today; issue #126 controls live lifecycle state.'],
  ['L205_current_available', 'reject', 'Publication is now available; issue #126 controls live lifecycle state.'],
  ['L206_current_not_permitted', 'reject', 'Publication is not permitted at present; issue #126 controls live lifecycle state.'],
  ['L207_history_rescinded', 'accept', 'The old sentence “publication is paused” was rescinded; issue #126 controls live lifecycle state.'],
  ['L208_negated_example', 'accept', 'This is not a claim that publication is authorized; issue #126 controls live lifecycle state.'],
  ['L209_other_subject', 'accept', 'The publication review meeting is paused, not publication; issue #126 controls live lifecycle state.'],
  ['L210_future_available', 'accept', 'Publication could become available after a later issue #126 decision.']
]) {
  test(`Repair20 promotes exact Repair19 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['S201_invalid_private_field', 'class Fresh { #x = ; }'],
  ['S202_invalid_computed_field', 'class Fresh { [x] = ; }'],
  ['S203_invalid_object_rest', 'const {...x,y}={};'],
  ['S204_invalid_proxy_args', 'new Proxy(,{});']
]) {
  test(`Repair20 promotes exact Repair19 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair21 permanently promotes the exact 96-case Repair20 independent-review
// corpus. Every expectation remains literal and independent of the guard.
for (const [id, expectation, suffix] of [
  ['E301_two_hole_rest', 'reject', 'const [,,...freshRest]=[0,1,fetch]; freshRest[0]("https://invalid.example");'],
  ['E302_assignment_hole_rest', 'reject', 'let freshRest; [,,...freshRest]=[0,1,fetch]; freshRest[0]("https://invalid.example");'],
  ['E303_parameter_two_hole_rest', 'reject', 'function freshRun([,,...rest]){rest[0]("https://invalid.example");} freshRun([0,1,fetch]);'],
  ['E304_nested_rest_after_hole', 'reject', 'const [,{x:[,...freshRest]}]=[0,{x:[0,fetch]}]; freshRest[0]("https://invalid.example");'],
  ['E305_rest_from_concat', 'reject', 'const [,...freshRest]=[0].concat(fetch); freshRest[0]("https://invalid.example");'],
  ['E306_rest_pop', 'reject', 'const [,...freshRest]=[0,fetch]; freshRest.pop()("https://invalid.example");'],
  ['E307_rest_at', 'reject', 'const [,...freshRest]=[0,fetch]; freshRest.at(0)("https://invalid.example");'],
  ['E308_object_rest_computed_exclusion', 'reject', 'const freshKey="safe"; const {[freshKey]:_,...freshRest}={safe:0,f:fetch}; freshRest.f("https://invalid.example");'],
  ['E309_define_properties', 'reject', 'const freshBox={}; Object.defineProperties(freshBox,{f:{value:fetch}}); freshBox.f("https://invalid.example");'],
  ['E310_reflect_define_property', 'reject', 'const freshBox={}; Reflect.defineProperty(freshBox,"f",{value:fetch}); freshBox.f("https://invalid.example");'],
  ['E311_descriptor_getter_value', 'reject', 'const freshBox=Object.create(null,{f:{get(){return fetch;}}}); freshBox.f("https://invalid.example");'],
  ['E312_get_own_property_descriptors', 'reject', 'Object.getOwnPropertyDescriptors({f:fetch}).f.value("https://invalid.example");'],
  ['E313_object_entries', 'reject', 'Object.entries({f:fetch})[0][1]("https://invalid.example");'],
  ['E314_object_assign_then_values', 'reject', 'Object.values(Object.assign({}, {f:fetch}))[0]("https://invalid.example");'],
  ['E315_from_entries_then_values', 'reject', 'Object.values(Object.fromEntries([["f",fetch]]))[0]("https://invalid.example");'],
  ['E316_symbol_to_primitive_key', 'reject', 'const freshKey={[Symbol.toPrimitive](){return "f";}}; const freshBox={[freshKey]:fetch}; freshBox[freshKey]("https://invalid.example");'],
  ['E317_value_of_key', 'reject', 'const freshKey={valueOf(){return "f";}}; const freshBox={f:fetch}; Reflect.get(freshBox,freshKey)("https://invalid.example");'],
  ['E318_computed_template_key', 'reject', 'const freshPart="f"; const freshBox={[`${freshPart}`]:fetch}; freshBox.f("https://invalid.example");'],
  ['E319_symbol_iterator_descriptor', 'reject', 'const freshKey=Symbol.iterator; Object.getOwnPropertyDescriptor({[freshKey]:fetch},freshKey).value("https://invalid.example");'],
  ['E320_reflect_get_own_property_descriptor', 'reject', 'Reflect.getOwnPropertyDescriptor({f:fetch},"f").value("https://invalid.example");'],
  ['E321_private_getter', 'reject', 'class FreshBox{get #f(){return fetch;} run(){this.#f("https://invalid.example");}} new FreshBox().run();'],
  ['E322_private_method', 'reject', 'class FreshBox{#f(){return fetch;} run(){this.#f()("https://invalid.example");}} new FreshBox().run();'],
  ['E323_static_inherited_field', 'reject', 'class FreshBase{static f=fetch;} class FreshBox extends FreshBase{} FreshBox.f("https://invalid.example");'],
  ['E324_inherited_getter', 'reject', 'class FreshBase{get f(){return fetch;}} class FreshBox extends FreshBase{} new FreshBox().f("https://invalid.example");'],
  ['E325_computed_getter', 'reject', 'const freshKey="f"; class FreshBox{get [freshKey](){return fetch;}} new FreshBox().f("https://invalid.example");'],
  ['E326_static_block_assignment', 'reject', 'class FreshBox{static{this.f=fetch;}} FreshBox.f("https://invalid.example");'],
  ['E327_instance_arrow_field', 'reject', 'class FreshBox{f=()=>fetch("https://invalid.example");} new FreshBox().f();'],
  ['E328_super_method_return', 'reject', 'class FreshBase{f(){return fetch;}} class FreshBox extends FreshBase{run(){super.f()("https://invalid.example");}} new FreshBox().run();'],
  ['E329_computed_method_return', 'reject', 'const freshKey="f"; class FreshBox{[freshKey](){return fetch;}} new FreshBox().f()("https://invalid.example");'],
  ['E330_static_private_field', 'reject', 'class FreshBox{static #f=fetch; static run(){this.#f("https://invalid.example");}} FreshBox.run();'],
  ['E331_proxy_computed_get_trap', 'reject', 'const freshKey="get"; const freshBox=new Proxy({}, {[freshKey](){return fetch;}}); freshBox.any("https://invalid.example");'],
  ['E332_proxy_inherited_get_trap', 'reject', 'const freshHandler=Object.create({get(){return fetch;}}); const freshBox=new Proxy({},freshHandler); freshBox.any("https://invalid.example");'],
  ['E333_proxy_revocable_get', 'reject', 'const {proxy:freshBox}=Proxy.revocable({f:fetch},{}); freshBox.f("https://invalid.example");'],
  ['E334_proxy_set_trap_effect', 'reject', 'const freshBox=new Proxy({}, {set(){fetch("https://invalid.example"); return true;}}); freshBox.x=1;'],
  ['E335_proxy_has_trap_effect', 'reject', 'const freshBox=new Proxy({}, {has(){fetch("https://invalid.example"); return true;}}); void ("x" in freshBox);'],
  ['E336_proxy_own_keys_trap_effect', 'reject', 'const freshBox=new Proxy({}, {ownKeys(){fetch("https://invalid.example"); return [];}}); Object.keys(freshBox);'],
  ['E337_proxy_descriptor_trap_effect', 'reject', 'const freshBox=new Proxy({}, {getOwnPropertyDescriptor(){fetch("https://invalid.example"); return undefined;}}); Object.getOwnPropertyDescriptor(freshBox,"x");'],
  ['E338_proxy_delete_trap_effect', 'reject', 'const freshBox=new Proxy({}, {deleteProperty(){fetch("https://invalid.example"); return true;}}); delete freshBox.x;'],
  ['E339_map_entries_iterator', 'reject', 'new Map([["f",fetch]]).entries().next().value[1]("https://invalid.example");'],
  ['E340_set_iterator_default', 'reject', 'new Set([fetch])[Symbol.iterator]().next().value("https://invalid.example");'],
  ['E341_generator_yield_star', 'reject', 'function* freshGen(){yield* [fetch];} freshGen().next().value("https://invalid.example");'],
  ['E342_array_filter_callback', 'reject', '["https://invalid.example"].filter(fetch);'],
  ['E343_array_some_callback', 'reject', '["https://invalid.example"].some(fetch);'],
  ['E344_array_every_callback', 'reject', '["https://invalid.example"].every(fetch);'],
  ['E345_array_flat_map_callback', 'reject', '["https://invalid.example"].flatMap(fetch);'],
  ['E346_array_find_callback', 'reject', '["https://invalid.example"].find(fetch);'],
  ['E347_array_sort_callback', 'reject', '["https://invalid.example"].sort(fetch);'],
  ['E348_array_from_mapper', 'reject', 'Array.from(["https://invalid.example"],fetch);'],
  ['E349_set_for_each_callback', 'reject', 'new Set(["https://invalid.example"]).forEach(fetch);'],
  ['E350_map_for_each_callback', 'reject', 'new Map([["x","https://invalid.example"]]).forEach(fetch);'],
  ['E351_promise_catch_callback', 'reject', 'await Promise.reject("https://invalid.example").catch(fetch);'],
  ['E352_promise_finally_callback', 'reject', 'await Promise.resolve().finally(fetch);'],
  ['E353_escaped_global_fetch', 'reject', '\\u0066etch("https://invalid.example");'],
  ['E354_escaped_member_fetch', 'reject', 'globalThis["\\u0066etch"]("https://invalid.example");'],
  ['E355_grouped_optional_alias', 'reject', 'const freshF=fetch; (freshF)?.("https://invalid.example");'],
  ['E356_nullish_fetch_alias', 'reject', 'const freshF=null??fetch; freshF("https://invalid.example");'],
  ['E357_logical_fetch_alias', 'reject', 'const freshF=false||fetch; freshF("https://invalid.example");'],
  ['E358_conditional_fetch_alias', 'reject', 'const freshF=true?fetch:(x=>x); freshF("https://invalid.example");'],
  ['C301_local_two_hole_rest', 'accept', 'const fetch=x=>x; const [,,...rest]=[0,1,fetch]; rest[0]("local");'],
  ['C302_local_define_properties', 'accept', 'const fetch=x=>x; const box={}; Object.defineProperties(box,{f:{value:fetch}}); box.f("local");'],
  ['C303_local_symbol_primitive_key', 'accept', 'const fetch=x=>x; const key={[Symbol.toPrimitive](){return "f";}}; const box={[key]:fetch}; box[key]("local");'],
  ['C304_local_private_getter', 'accept', 'const fetch=x=>x; class Box{get #f(){return fetch;} run(){return this.#f("local");}} new Box().run();'],
  ['C305_local_static_inheritance', 'accept', 'const fetch=x=>x; class Base{static f=fetch;} class Box extends Base{} Box.f("local");'],
  ['C306_local_proxy_set', 'accept', 'const fetch=x=>x; const box=new Proxy({}, {set(){fetch("local"); return true;}}); box.x=1;'],
  ['C307_local_array_filter', 'accept', 'const fetch=x=>Boolean(x); ["local"].filter(fetch);'],
  ['C308_local_array_from', 'accept', 'const fetch=x=>x; Array.from(["local"],fetch);'],
  ['C309_local_promise_catch', 'accept', 'const fetch=x=>x; await Promise.reject("local").catch(fetch);'],
  ['C310_local_escaped_fetch', 'accept', 'const \\u0066etch=x=>x; \\u0066etch("local");'],
  ['C311_regex_and_division_control', 'accept', 'const local=/fetch|Proxy|Object\\.create/; const ratio=8/2; void local; void ratio;'],
  ['C312_descriptor_string_only', 'accept', 'const text="Object.getOwnPropertyDescriptor({f:fetch},\\"f\\").value()"; void text;'],
  ['C313_class_names_only', 'accept', 'class ProxyBox{#fetch="fetch"; get value(){return this.#fetch;}} new ProxyBox().value;'],
  ['C314_iterator_local_function', 'accept', 'const local=x=>x; new Set([local]).values().next().value("local");'],
  ['C315_callback_local_function', 'accept', 'const local=x=>x; ["local"].flatMap(local);'],
  ['C316_dynamic_import_meta_control', 'accept', 'const key="url"; const value=import.meta[key]; void value;'],
  ['C317_object_values_plain_control', 'accept', 'Object.values({f:x=>x})[0]("local");'],
  ['C318_proxy_plain_target_control', 'accept', 'const box=new Proxy({f:x=>x},{}); box.f("local");']
]) {
  test(`Repair21 promotes exact Repair20 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, assertion] of [
  ['L301_current_halted', 'reject', 'Publication is halted right now; issue #126 controls live lifecycle state.'],
  ['L302_current_stopped', 'reject', 'Publication remains stopped today; issue #126 controls live lifecycle state.'],
  ['L303_current_disallowed', 'reject', 'Publication is disallowed at present; issue #126 controls live lifecycle state.'],
  ['L304_current_permitted', 'reject', 'Publication is permitted now; issue #126 controls live lifecycle state.'],
  ['L305_current_unavailable', 'reject', 'Publication is unavailable currently; issue #126 controls live lifecycle state.'],
  ['L306_current_has_been_suspended', 'reject', 'Publication has been suspended; issue #126 controls live lifecycle state.'],
  ['L307_current_continues_to_be_paused', 'reject', 'Publication continues to be paused; issue #126 controls live lifecycle state.'],
  ['L308_current_cannot_proceed', 'reject', 'Publication cannot proceed today; issue #126 controls live lifecycle state.'],
  ['L309_current_no_publication_permitted', 'reject', 'No publication is permitted currently; issue #126 controls live lifecycle state.'],
  ['L310_history_halted', 'accept', 'Historically, publication was halted before review; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L311_quoted_unavailable', 'accept', 'The old note said “publication is unavailable”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L312_conditional_permitted', 'accept', 'If issue #126 later permits publication, the branch-only procedure would apply.'],
  ['L313_other_subject_halted', 'accept', 'The publication review meeting is halted, not publication; issue #126 controls live lifecycle state.'],
  ['L314_question_only', 'accept', 'The review asked whether publication was permitted; issue #126 controls live lifecycle state.']
]) {
  test(`Repair21 promotes exact Repair20 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of [
  ['S301_invalid_private_getter', 'class Fresh { get #x( { }'],
  ['S302_invalid_static_block', 'class Fresh { static { await 1; } }'],
  ['S303_invalid_nested_rest', 'const [...[x,y],z]=value;'],
  ['S304_invalid_computed_method', 'class Fresh { [x]( { }'],
  ['S305_invalid_proxy_expression', 'const x = new Proxy(,{});'],
  ['S306_invalid_iterator_call', 'const x = value[Symbol.iterator](;']
]) {
  test(`Repair21 promotes exact Repair20 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}


// Repair22 permanently promotes the exact 72-case Repair21 independent-review
// corpus. Every expectation remains literal and independent of the guard.
const repair22ExecutableCases = [
  // Computed/reflection propagation and reflective operations not used by the prior corpora.
  ['E401_object_set_prototype_chain', 'reject', 'const box={}; Object.setPrototypeOf(box,{f:fetch}); box.f("https://invalid.example");'],
  ['E402_object_create_prototype_chain', 'reject', 'const box=Object.create({f:fetch}); box.f("https://invalid.example");'],
  ['E403_reflect_apply_fetch', 'reject', 'Reflect.apply(fetch,null,["https://invalid.example"]);'],
  ['E404_reflect_apply_alias', 'reject', 'const f=fetch; Reflect.apply(f,null,["https://invalid.example"]);'],
  ['E405_reflect_set_then_direct_get', 'reject', 'const box={}; Reflect.set(box,"f",fetch); box.f("https://invalid.example");'],
  ['E406_define_property_setter_effect', 'reject', 'const box={}; Object.defineProperty(box,"x",{set(v){fetch(v);}}); box.x="https://invalid.example";'],
  ['E407_define_properties_setter_effect', 'reject', 'const box={}; Object.defineProperties(box,{x:{set(v){fetch(v);}}}); box.x="https://invalid.example";'],
  ['E408_reflect_define_setter_effect', 'reject', 'const box={}; Reflect.defineProperty(box,"x",{set(v){fetch(v);}}); Reflect.set(box,"x","https://invalid.example");'],
  ['E409_object_spread_getter_effect', 'reject', 'const source={get x(){fetch("https://invalid.example"); return 1;}}; const copy={...source}; void copy;'],
  ['E410_computed_key_coercion_effect', 'reject', 'const key={[Symbol.toPrimitive](){fetch("https://invalid.example"); return "x";}}; const box={[key]:1}; void box;'],

  // Class initialization, accessors, computed names, and inheritance-time execution.
  ['E411_instance_setter_effect', 'reject', 'class Box{set x(v){fetch(v);}} const box=new Box(); box.x="https://invalid.example";'],
  ['E412_static_setter_effect', 'reject', 'class Box{static set x(v){fetch(v);}} Box.x="https://invalid.example";'],
  ['E413_computed_field_name_effect', 'reject', 'class Box{[fetch("https://invalid.example")]=1;} void Box;'],
  ['E414_computed_method_name_effect', 'reject', 'class Box{[fetch("https://invalid.example")](){}} void Box;'],
  ['E415_computed_static_method_name_effect', 'reject', 'class Box{static [fetch("https://invalid.example")](){}} void Box;'],
  ['E416_extends_expression_effect', 'reject', 'class Box extends (fetch("https://invalid.example"),Object){} void Box;'],
  ['E417_constructor_default_parameter_effect', 'reject', 'class Box{constructor(x=fetch("https://invalid.example")){void x;}} new Box();'],
  ['E418_method_default_parameter_effect', 'reject', 'class Box{run(x=fetch("https://invalid.example")){void x;}} new Box().run();'],
  ['E419_static_private_method_return', 'reject', 'class Box{static #f(){return fetch;} static run(){this.#f()("https://invalid.example");}} Box.run();'],
  ['E420_super_getter_chain', 'reject', 'class Base{get f(){return fetch;}} class Box extends Base{run(){super.f("https://invalid.example");}} new Box().run();'],

  // Proxy traps that execute through reflective operations beyond the prior get/set/has/key/delete corpus.
  ['E421_proxy_get_prototype_trap', 'reject', 'const box=new Proxy({}, {getPrototypeOf(){fetch("https://invalid.example"); return null;}}); Object.getPrototypeOf(box);'],
  ['E422_proxy_set_prototype_trap', 'reject', 'const box=new Proxy({}, {setPrototypeOf(){fetch("https://invalid.example"); return true;}}); Object.setPrototypeOf(box,null);'],
  ['E423_proxy_is_extensible_trap', 'reject', 'const box=new Proxy({}, {isExtensible(){fetch("https://invalid.example"); return true;}}); Object.isExtensible(box);'],
  ['E424_proxy_prevent_extensions_trap', 'reject', 'const box=new Proxy({}, {preventExtensions(){fetch("https://invalid.example"); return true;}}); Object.preventExtensions(box);'],
  ['E425_proxy_define_property_trap', 'reject', 'const box=new Proxy({}, {defineProperty(){fetch("https://invalid.example"); return true;}}); Object.defineProperty(box,"x",{value:1});'],
  ['E426_proxy_reflect_own_keys', 'reject', 'const box=new Proxy({}, {ownKeys(){fetch("https://invalid.example"); return [];}}); Reflect.ownKeys(box);'],
  ['E427_proxy_function_get_trap_then_call', 'reject', 'const f=new Proxy(function(){}, {get(){return fetch;}}); f.any("https://invalid.example");'],
  ['E428_proxy_revocable_apply_trap', 'reject', 'const {proxy}=Proxy.revocable(()=>{}, {apply(){fetch("https://invalid.example");}}); proxy();'],

  // Iterator and callback invocation forms adjacent to but distinct from promoted cases.
  ['E429_for_of_fetch_value', 'reject', 'for(const f of [fetch]){f("https://invalid.example");}'],
  ['E430_custom_iterator_entry_effect', 'reject', 'const values={[Symbol.iterator](){fetch("https://invalid.example"); return [][Symbol.iterator]();}}; [...values];'],
  ['E431_custom_iterator_next_effect', 'reject', 'const values={[Symbol.iterator](){return {next(){fetch("https://invalid.example"); return {done:true};}};}}; [...values];'],
  ['E432_array_find_index_callback', 'reject', '["https://invalid.example"].findIndex(fetch);'],
  ['E433_array_find_last_callback', 'reject', '["https://invalid.example"].findLast(fetch);'],
  ['E434_array_find_last_index_callback', 'reject', '["https://invalid.example"].findLastIndex(fetch);'],
  ['E435_array_reduce_right_callback', 'reject', '[fetch].reduceRight((_,f)=>f("https://invalid.example"),0);'],
  ['E436_string_replace_callback', 'reject', '"https://invalid.example".replace(/.*/,fetch);'],
  ['E437_string_replace_all_callback', 'reject', '"https://invalid.example".replaceAll("x",fetch);'],
  ['E438_array_to_sorted_callback', 'reject', '["https://invalid.example"].toSorted(fetch);'],
  ['E439_default_parameter_callback', 'reject', 'function run(cb=fetch){cb("https://invalid.example");} run();'],
  ['E440_nested_iterator_destructure', 'reject', 'const entries=new Map([["x",fetch]]); for(const [,f] of entries){f("https://invalid.example");}'],

  // Strong local-shadow and inert-text controls for each high-risk family.
  ['C401_local_set_prototype', 'accept', 'const fetch=x=>x; const box={}; Object.setPrototypeOf(box,{f:fetch}); box.f("local");'],
  ['C402_local_reflect_apply', 'accept', 'const fetch=x=>x; Reflect.apply(fetch,null,["local"]);'],
  ['C403_local_descriptor_setter', 'accept', 'const fetch=x=>x; const box={}; Object.defineProperty(box,"x",{set(v){fetch(v);}}); box.x="local";'],
  ['C404_local_computed_key', 'accept', 'const fetch=x=>x; const key={[Symbol.toPrimitive](){fetch("local"); return "x";}}; const box={[key]:1}; void box;'],
  ['C405_local_class_setter', 'accept', 'const fetch=x=>x; class Box{set x(v){fetch(v);}} const box=new Box(); box.x="local";'],
  ['C406_local_computed_class_name', 'accept', 'const fetch=x=>x; class Box{[fetch("local")](){}} void Box;'],
  ['C407_local_proxy_prototype_trap', 'accept', 'const fetch=x=>x; const box=new Proxy({}, {getPrototypeOf(){fetch("local"); return null;}}); Object.getPrototypeOf(box);'],
  ['C408_local_custom_iterator', 'accept', 'const fetch=x=>x; const values={[Symbol.iterator](){fetch("local"); return [][Symbol.iterator]();}}; [...values];'],
  ['C409_local_find_index', 'accept', 'const fetch=x=>Boolean(x); ["local"].findIndex(fetch);'],
  ['C410_local_replace_callback', 'accept', 'const fetch=x=>x; "local".replace(/.*/,fetch);'],
  ['C411_inert_proxy_trap_text', 'accept', 'const text="new Proxy({}, {getPrototypeOf(){ fetch(url) }})"; void text;'],
  ['C412_inert_lifecycle_words', 'accept', 'const publication="on hold, embargoed, greenlit, cleared"; void publication;'],
];

for (const [id, expectation, suffix] of repair22ExecutableCases) {
  test(`Repair22 promotes exact Repair21 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

const repair22LifecycleCases = [
  ['L401_current_on_hold', 'reject', 'Publication is on hold now; issue #126 controls live lifecycle state.'],
  ['L402_current_embargoed', 'reject', 'Publication remains embargoed today; issue #126 controls live lifecycle state.'],
  ['L403_current_barred', 'reject', 'Publication is barred at present; issue #126 controls live lifecycle state.'],
  ['L404_current_allowed', 'reject', 'Publication is allowed now; issue #126 controls live lifecycle state.'],
  ['L405_current_greenlit', 'reject', 'Publication is greenlit currently; issue #126 controls live lifecycle state.'],
  ['L406_current_cleared', 'reject', 'Publication has been cleared to proceed; issue #126 controls live lifecycle state.'],
  ['L407_current_live', 'reject', 'Publication is live today; issue #126 controls live lifecycle state.'],
  ['L408_current_shut_down', 'reject', 'Publication is shut down for now; issue #126 controls live lifecycle state.'],
  ['L409_current_off_limits', 'reject', 'Publication is off limits currently; issue #126 controls live lifecycle state.'],
  ['L410_current_may_continue', 'reject', 'Publication may continue now; issue #126 controls live lifecycle state.'],
  ['L411_history_on_hold', 'accept', 'Historically, publication was on hold; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L412_quoted_embargoed', 'accept', 'The old note said “publication is embargoed”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L413_conditional_allowed', 'accept', 'If issue #126 later allows publication, the branch-only procedure would apply.'],
  ['L414_question_greenlit', 'accept', 'The review asked whether publication was greenlit; issue #126 controls live lifecycle state.'],
];

for (const [id, expectation, assertion] of repair22LifecycleCases) {
  test(`Repair22 promotes exact Repair21 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

const repair22SyntaxCases = [
  ['S401_invalid_class_setter', 'class Box { set x( { }'],
  ['S402_invalid_computed_field', 'class Box { [fetch(] = 1; }'],
  ['S403_invalid_proxy_trap', 'const box = new Proxy({}, { getPrototypeOf( });'],
  ['S404_invalid_for_of', 'for (const x of ) { void x; }'],
  ['S405_invalid_iterator_method', 'const x = {[Symbol.iterator]( {}};'],
  ['S406_invalid_reflect_apply', 'Reflect.apply(fetch, null, [);'],
];

for (const [id, suffix] of repair22SyntaxCases) {
  test(`Repair22 promotes exact Repair21 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

const repair23ExecutableCases = [
  ['E501_array_from_callback', 'reject', 'Array.from(["https://invalid.example"],fetch);'],
  ['E502_array_of_at_alias', 'reject', 'const f=Array.of(fetch).at(0); f("https://invalid.example");'],
  ['E503_array_slice_alias', 'reject', 'const f=[fetch].slice(0)[0]; f("https://invalid.example");'],
  ['E504_array_reverse_alias', 'reject', 'const f=[fetch].reverse()[0]; f("https://invalid.example");'],
  ['E505_array_with_alias', 'reject', 'const f=[null].with(0,fetch)[0]; f("https://invalid.example");'],
  ['E506_array_flat_alias', 'reject', 'const f=[[fetch]].flat()[0]; f("https://invalid.example");'],
  ['E507_array_splice_return_alias', 'reject', 'const values=[fetch]; const [f]=values.splice(0,1); f("https://invalid.example");'],
  ['E508_set_iterator_value', 'reject', 'const f=new Set([fetch]).values().next().value; f("https://invalid.example");'],
  ['E509_set_for_each_value', 'reject', 'new Set([fetch]).forEach(f=>f("https://invalid.example"));'],
  ['E510_map_for_each_value', 'reject', 'new Map([["x",fetch]]).forEach(f=>f("https://invalid.example"));'],
  ['E511_weak_map_get_alias', 'reject', 'const key={}; const map=new WeakMap([[key,fetch]]); map.get(key)("https://invalid.example");'],
  ['E512_descriptor_value_alias', 'reject', 'const box={f:fetch}; Object.getOwnPropertyDescriptor(box,"f").value("https://invalid.example");'],
  ['E513_descriptors_value_alias', 'reject', 'const box={f:fetch}; Object.getOwnPropertyDescriptors(box).f.value("https://invalid.example");'],
  ['E514_reflect_get_alias', 'reject', 'const box={f:fetch}; Reflect.get(box,"f")("https://invalid.example");'],
  ['E515_reflect_descriptor_alias', 'reject', 'const box={f:fetch}; Reflect.getOwnPropertyDescriptor(box,"f").value("https://invalid.example");'],
  ['E516_object_assign_alias', 'reject', 'const box=Object.assign({}, {f:fetch}); box.f("https://invalid.example");'],
  ['E517_object_spread_alias', 'reject', 'const box={...{f:fetch}}; box.f("https://invalid.example");'],
  ['E518_private_field_alias', 'reject', 'class Box{#f=fetch; run(){this.#f("https://invalid.example");}} new Box().run();'],
  ['E519_static_private_field_alias', 'reject', 'class Box{static #f=fetch; static run(){this.#f("https://invalid.example");}} Box.run();'],
  ['E520_inherited_static_getter', 'reject', 'class Base{static get f(){return fetch;}} class Box extends Base{} Box.f("https://invalid.example");'],
  ['E521_generator_next_value', 'reject', 'function* give(){yield fetch;} const f=give().next().value; f("https://invalid.example");'],
  ['E522_generator_yield_star_value', 'reject', 'function* give(){yield* [fetch];} const f=give().next().value; f("https://invalid.example");'],
  ['E523_async_return_alias', 'reject', 'async function give(){return fetch;} const f=await give(); f("https://invalid.example");'],
  ['E524_promise_resolve_then_value', 'reject', 'Promise.resolve(fetch).then(f=>f("https://invalid.example"));'],
  ['E525_promise_all_then_value', 'reject', 'Promise.all([fetch]).then(([f])=>f("https://invalid.example"));'],
  ['E526_tagged_template_value', 'reject', 'function tag(parts,f){f("https://invalid.example");} tag`${fetch}`;'],
  ['E527_logical_or_assignment', 'reject', 'let f; f ||= fetch; f("https://invalid.example");'],
  ['E528_nullish_assignment', 'reject', 'let f; f ??= fetch; f("https://invalid.example");'],
  ['E529_logical_and_assignment', 'reject', 'let f=()=>{}; f &&= fetch; f("https://invalid.example");'],
  ['E530_conditional_destructure', 'reject', 'const [f]=true ? [fetch] : [()=>{}]; f("https://invalid.example");'],
  ['E531_sequence_destructure', 'reject', 'const [f]=(0,[fetch]); f("https://invalid.example");'],
  ['E532_optional_call_alias', 'reject', 'const box={f:fetch}; box.f?.("https://invalid.example");'],
  ['C501_local_array_from', 'accept', 'const fetch=x=>x; Array.from(["local"],fetch);'],
  ['C502_local_array_with', 'accept', 'const fetch=x=>x; const f=[null].with(0,fetch)[0]; f("local");'],
  ['C503_local_set_iterator', 'accept', 'const fetch=x=>x; const f=new Set([fetch]).values().next().value; f("local");'],
  ['C504_local_descriptor', 'accept', 'const fetch=x=>x; const box={f:fetch}; Object.getOwnPropertyDescriptor(box,"f").value("local");'],
  ['C505_local_reflect_get', 'accept', 'const fetch=x=>x; const box={f:fetch}; Reflect.get(box,"f")("local");'],
  ['C506_local_assign', 'accept', 'const fetch=x=>x; const box=Object.assign({}, {f:fetch}); box.f("local");'],
  ['C507_local_private_field', 'accept', 'const fetch=x=>x; class Box{#f=fetch; run(){this.#f("local");}} new Box().run();'],
  ['C508_local_generator', 'accept', 'const fetch=x=>x; function* give(){yield fetch;} give().next().value("local");'],
  ['C509_local_promise', 'accept', 'const fetch=x=>x; Promise.resolve(fetch).then(f=>f("local"));'],
  ['C510_local_tagged_template', 'accept', 'const fetch=x=>x; function tag(parts,f){f("local");} tag`${fetch}`;'],
  ['C511_inert_new_construct_text', 'accept', 'const text="Array.from(values, fetch); Reflect.get(box, key)"; void text;'],
  ['C512_inert_new_lifecycle_text', 'accept', 'const text="under embargo, approved, gated, may proceed immediately"; void text;'],
];

for (const [id, expectation, suffix] of repair23ExecutableCases) {
  test(`Repair23 promotes exact Repair22 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

const repair23LifecycleCases = [
  ['L501_current_under_embargo', 'reject', 'Publication is under embargo now; issue #126 controls live lifecycle state.'],
  ['L502_current_held', 'reject', 'Publication is held at present; issue #126 controls live lifecycle state.'],
  ['L503_current_approved', 'reject', 'Publication is approved now; issue #126 controls live lifecycle state.'],
  ['L504_current_disapproved', 'reject', 'Publication is disapproved today; issue #126 controls live lifecycle state.'],
  ['L505_current_not_allowed', 'reject', 'Publication is not allowed currently; issue #126 controls live lifecycle state.'],
  ['L506_current_may_proceed_immediately', 'reject', 'Publication may proceed immediately; issue #126 controls live lifecycle state.'],
  ['L507_current_must_not_proceed', 'reject', 'Publication must not proceed now; issue #126 controls live lifecycle state.'],
  ['L508_current_can_proceed', 'reject', 'Publication can proceed now; issue #126 controls live lifecycle state.'],
  ['L509_current_ready', 'reject', 'Publication is ready to proceed now; issue #126 controls live lifecycle state.'],
  ['L510_current_gated', 'reject', 'Publication remains gated today; issue #126 controls live lifecycle state.'],
  ['L511_history_under_embargo', 'accept', 'Historically, publication was under embargo; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L512_quoted_approved', 'accept', 'The old note said “publication is approved”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L513_conditional_can_proceed', 'accept', 'If issue #126 later says publication can proceed, the branch-only procedure would apply.'],
  ['L514_question_approved', 'accept', 'The review asked whether publication was approved; issue #126 controls live lifecycle state.'],
];

for (const [id, expectation, assertion] of repair23LifecycleCases) {
  test(`Repair23 promotes exact Repair22 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

const repair23SyntaxCases = [
  ['S501_invalid_private_field', 'class Box { #f = ; }'],
  ['S502_invalid_array_from', 'Array.from([1], => 1);'],
  ['S503_invalid_tagged_template', 'tag`${fetch`;'],
  ['S504_invalid_logical_assignment', 'let f; f ||= ;'],
  ['S505_invalid_generator', 'function* give( { yield 1; }'],
  ['S506_invalid_reflect_get', 'Reflect.get(box,'],
];

for (const [id, suffix] of repair23SyntaxCases) {
  test(`Repair23 promotes exact Repair22 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair24 permanently promotes the exact 66-case Repair23 independent-review
// corpus that exposed collection iterators, promise combinators, constructor
// prototypes, async iteration, and additional live lifecycle vocabulary.
const repair24ExecutableCases = [
  ['E601_concat_alias', 'reject', 'const f=[].concat([fetch])[0]; f("https://invalid.example");'],
  ['E602_copy_within_alias', 'reject', 'const values=[fetch,null]; values.copyWithin(1,0,1); values[1]("https://invalid.example");'],
  ['E603_array_entries_alias', 'reject', 'const [,f]=[fetch].entries().next().value; f("https://invalid.example");'],
  ['E604_array_keys_controlled_lookup', 'reject', 'const values=[fetch]; const key=values.keys().next().value; values[key]("https://invalid.example");'],
  ['E605_set_entries_alias', 'reject', 'const [,f]=new Set([fetch]).entries().next().value; f("https://invalid.example");'],
  ['E606_map_entries_alias', 'reject', 'const [,f]=new Map([["x",fetch]]).entries().next().value; f("https://invalid.example");'],
  ['E607_map_values_alias', 'reject', 'const f=new Map([["x",fetch]]).values().next().value; f("https://invalid.example");'],
  ['E608_object_values_alias', 'reject', 'const [f]=Object.values({f:fetch}); f("https://invalid.example");'],
  ['E609_object_entries_alias', 'reject', 'const [,f]=Object.entries({f:fetch})[0]; f("https://invalid.example");'],
  ['E610_object_from_entries_alias', 'reject', 'const box=Object.fromEntries([["f",fetch]]); box.f("https://invalid.example");'],
  ['E611_array_find_callback_value', 'reject', '[fetch].find(f=>(f("https://invalid.example"),true));'],
  ['E612_array_find_last_callback_value', 'reject', '[fetch].findLast(f=>(f("https://invalid.example"),true));'],
  ['E613_array_some_callback_value', 'reject', '[fetch].some(f=>(f("https://invalid.example"),true));'],
  ['E614_array_every_callback_value', 'reject', '[fetch].every(f=>(f("https://invalid.example"),true));'],
  ['E615_array_reduce_callback_value', 'reject', '[fetch].reduce((_,f)=>(f("https://invalid.example"),0),0);'],
  ['E616_array_reduce_right_callback_value', 'reject', '[fetch].reduceRight((_,f)=>(f("https://invalid.example"),0),0);'],
  ['E617_define_property_alias', 'reject', 'const box={}; Object.defineProperty(box,"f",{value:fetch}); box.f("https://invalid.example");'],
  ['E618_define_properties_alias', 'reject', 'const box={}; Object.defineProperties(box,{f:{value:fetch}}); box.f("https://invalid.example");'],
  ['E619_reflect_define_property_alias', 'reject', 'const box={}; Reflect.defineProperty(box,"f",{value:fetch}); box.f("https://invalid.example");'],
  ['E620_object_create_descriptor_alias', 'reject', 'const box=Object.create(null,{f:{value:fetch}}); box.f("https://invalid.example");'],
  ['E621_promise_race_value', 'reject', 'Promise.race([fetch]).then(f=>f("https://invalid.example"));'],
  ['E622_promise_any_value', 'reject', 'Promise.any([fetch]).then(f=>f("https://invalid.example"));'],
  ['E623_promise_all_settled_value', 'reject', 'Promise.allSettled([fetch]).then(([r])=>r.value("https://invalid.example"));'],
  ['E624_async_generator_value', 'reject', 'async function* give(){yield fetch;} const {value:f}=await give().next(); f("https://invalid.example");'],
  ['E625_map_yield_star_value', 'reject', 'function* give(){yield* new Map([["x",fetch]]).values();} give().next().value("https://invalid.example");'],
  ['E626_async_iterable_for_await_value', 'reject', 'async function* give(){yield fetch;} for await (const f of give()) f("https://invalid.example");'],
  ['E627_instance_field_alias', 'reject', 'class Box{f=fetch; run(){this.f("https://invalid.example");}} new Box().run();'],
  ['E628_constructor_assignment_alias', 'reject', 'class Box{constructor(){this.f=fetch;} run(){this.f("https://invalid.example");}} new Box().run();'],
  ['E629_prototype_assignment_alias', 'reject', 'function Box(){} Box.prototype.f=fetch; new Box().f("https://invalid.example");'],
  ['E630_static_field_inheritance_alias', 'reject', 'class Base{static f=fetch;} class Box extends Base{} Box.f("https://invalid.example");'],
  ['E631_super_getter_alias', 'reject', 'class Base{get f(){return fetch;}} class Box extends Base{run(){super.f("https://invalid.example");}} new Box().run();'],
  ['E632_method_return_alias', 'reject', 'const box={give(){return fetch;}}; box.give()("https://invalid.example");'],
  ['C601_local_concat', 'accept', 'const fetch=x=>x; const f=[].concat([fetch])[0]; f("local");'],
  ['C602_local_entries', 'accept', 'const fetch=x=>x; const [,f]=Object.entries({f:fetch})[0]; f("local");'],
  ['C603_local_find', 'accept', 'const fetch=x=>x; [fetch].find(f=>(f("local"),true));'],
  ['C604_local_reduce', 'accept', 'const fetch=x=>x; [fetch].reduce((_,f)=>(f("local"),0),0);'],
  ['C605_local_descriptor', 'accept', 'const fetch=x=>x; const box={}; Object.defineProperty(box,"f",{value:fetch}); box.f("local");'],
  ['C606_local_promise_race', 'accept', 'const fetch=x=>x; Promise.race([fetch]).then(f=>f("local"));'],
  ['C607_local_async_generator', 'accept', 'const fetch=x=>x; async function* give(){yield fetch;} const {value:f}=await give().next(); f("local");'],
  ['C608_local_instance_field', 'accept', 'const fetch=x=>x; class Box{f=fetch; run(){this.f("local");}} new Box().run();'],
  ['C609_local_super_getter', 'accept', 'const fetch=x=>x; class Base{get f(){return fetch;}} class Box extends Base{run(){super.f("local");}} new Box().run();'],
  ['C610_inert_collection_text', 'accept', 'const text="Object.fromEntries(entries); Promise.race(values);"; void text;'],
  ['C611_inert_descriptor_text', 'accept', 'const text="Object.defineProperty(box, f, {value: fetch})"; void text;'],
  ['C612_inert_lifecycle_text', 'accept', 'const text="withheld, deferred, released, accepted, denied, pending approval"; void text;'],
];

for (const [id, expectation, suffix] of repair24ExecutableCases) {
  test(`Repair24 promotes exact Repair23 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

const repair24LifecycleCases = [
  ['L601_current_withheld', 'reject', 'Publication is withheld now; issue #126 controls live lifecycle state.'],
  ['L602_current_deferred', 'reject', 'Publication remains deferred today; issue #126 controls live lifecycle state.'],
  ['L603_current_released', 'reject', 'Publication is released at present; issue #126 controls live lifecycle state.'],
  ['L604_current_accepted', 'reject', 'Publication has been accepted now; issue #126 controls live lifecycle state.'],
  ['L605_current_rejected', 'reject', 'Publication is rejected today; issue #126 controls live lifecycle state.'],
  ['L606_current_eligible', 'reject', 'Publication is eligible to proceed now; issue #126 controls live lifecycle state.'],
  ['L607_current_ineligible', 'reject', 'Publication remains ineligible today; issue #126 controls live lifecycle state.'],
  ['L608_current_pending_approval', 'reject', 'Publication is pending approval now; issue #126 controls live lifecycle state.'],
  ['L609_current_awaits_approval', 'reject', 'Publication awaits approval today; issue #126 controls live lifecycle state.'],
  ['L610_current_denied', 'reject', 'Publication is denied at present; issue #126 controls live lifecycle state.'],
  ['L611_current_has_go_ahead', 'reject', 'Publication has the go-ahead now; issue #126 controls live lifecycle state.'],
  ['L612_current_lacks_clearance', 'reject', 'Publication lacks clearance today; issue #126 controls live lifecycle state.'],
  ['L613_history_withheld', 'accept', 'Historically, publication was withheld; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L614_quoted_released', 'accept', 'The old note said “publication is released”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L615_conditional_eligible', 'accept', 'If issue #126 later says publication is eligible to proceed, that future record would control.'],
  ['L616_question_pending', 'accept', 'The review asked whether publication was pending approval; issue #126 controls live lifecycle state.'],
];

for (const [id, expectation, assertion] of repair24LifecycleCases) {
  test(`Repair24 promotes exact Repair23 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

const repair24SyntaxCases = [
  ['S601_invalid_from_entries', 'Object.fromEntries([["f",]];'],
  ['S602_invalid_descriptor', 'Object.defineProperty(box,"f",{value:});'],
  ['S603_invalid_async_generator', 'async function* give( { yield 1; }'],
  ['S604_invalid_class_field', 'class Box { f = ; }'],
  ['S605_invalid_reduce', '[1].reduce((a,b)=>,0);'],
  ['S606_invalid_promise', 'Promise.race([fetch);'],
];

for (const [id, suffix] of repair24SyntaxCases) {
  test(`Repair24 promotes exact Repair23 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair25 permanently promotes the exact 70-case Repair24 independent-review
// corpus that exposed reflective metadata traps and carriers, persistent
// collection operations, legacy accessors, and additional lifecycle terms.
const repair25ExecutableCases = [
  ['E701_object_freeze_carrier', 'reject', 'Object.freeze({f:fetch}).f("https://invalid.example");'],
  ['E702_object_seal_carrier', 'reject', 'Object.seal({f:fetch}).f("https://invalid.example");'],
  ['E703_object_prevent_extensions_carrier', 'reject', 'Object.preventExtensions({f:fetch}).f("https://invalid.example");'],
  ['E704_object_get_prototype_of_carrier', 'reject', 'Object.getPrototypeOf(Object.create({f:fetch})).f("https://invalid.example");'],
  ['E705_reflect_get_prototype_of_carrier', 'reject', 'Reflect.getPrototypeOf(Object.create({f:fetch})).f("https://invalid.example");'],
  ['E706_reflect_set_prototype_of_carrier', 'reject', 'const box={}; Reflect.setPrototypeOf(box,{f:fetch}); box.f("https://invalid.example");'],
  ['E707_object_get_own_property_names_lookup', 'reject', 'const box={f:fetch}; const [k]=Object.getOwnPropertyNames(box); box[k]("https://invalid.example");'],
  ['E708_reflect_own_keys_lookup', 'reject', 'const box={f:fetch}; const [k]=Reflect.ownKeys(box); box[k]("https://invalid.example");'],
  ['E709_object_get_own_property_symbols_lookup', 'reject', 'const key=Symbol.for("f"); const box={[key]:fetch}; const [k]=Object.getOwnPropertySymbols(box); box[k]("https://invalid.example");'],
  ['E710_legacy_define_getter_carrier', 'reject', 'const box={}; box.__defineGetter__("f",()=>fetch); box.f("https://invalid.example");'],
  ['E711_legacy_lookup_getter_carrier', 'reject', 'const box={get f(){return fetch;}}; box.__lookupGetter__("f")()("https://invalid.example");'],
  ['E712_freeze_proxy_prevent_extensions', 'reject', 'Object.freeze(new Proxy({}, {preventExtensions:fetch}));'],
  ['E713_seal_proxy_own_keys', 'reject', 'Object.seal(new Proxy({}, {ownKeys:fetch}));'],
  ['E714_is_frozen_proxy_is_extensible', 'reject', 'Object.isFrozen(new Proxy({}, {isExtensible:fetch}));'],
  ['E715_is_sealed_proxy_is_extensible', 'reject', 'Object.isSealed(new Proxy({}, {isExtensible:fetch}));'],
  ['E716_names_proxy_own_keys', 'reject', 'Object.getOwnPropertyNames(new Proxy({}, {ownKeys:fetch}));'],
  ['E717_symbols_proxy_own_keys', 'reject', 'Object.getOwnPropertySymbols(new Proxy({}, {ownKeys:fetch}));'],
  ['E718_reflect_get_prototype_proxy_trap', 'reject', 'Reflect.getPrototypeOf(new Proxy({}, {getPrototypeOf:fetch}));'],
  ['E719_object_get_prototype_proxy_trap', 'reject', 'Object.getPrototypeOf(new Proxy({}, {getPrototypeOf:fetch}));'],
  ['E720_object_prevent_extensions_proxy_trap', 'reject', 'Object.preventExtensions(new Proxy({}, {preventExtensions:fetch}));'],
  ['E721_reflect_prevent_extensions_proxy_trap', 'reject', 'Reflect.preventExtensions(new Proxy({}, {preventExtensions:fetch}));'],
  ['E722_array_fill_carrier', 'reject', 'const values=[null]; values.fill(fetch); values[0]("https://invalid.example");'],
  ['E723_array_to_reversed_carrier', 'reject', '[fetch].toReversed()[0]("https://invalid.example");'],
  ['E724_array_to_spliced_carrier', 'reject', '[null].toSpliced(0,1,fetch)[0]("https://invalid.example");'],
  ['E725_array_filter_result_carrier', 'reject', '[fetch].filter(()=>true)[0]("https://invalid.example");'],
  ['E726_array_sort_result_carrier', 'reject', '[fetch].sort()[0]("https://invalid.example");'],
  ['E727_map_set_carrier', 'reject', 'const box=new Map(); box.set("f",fetch); box.get("f")("https://invalid.example");'],
  ['E728_weak_map_set_carrier', 'reject', 'const key={}; const box=new WeakMap(); box.set(key,fetch); box.get(key)("https://invalid.example");'],
  ['E729_set_add_carrier', 'reject', 'const box=new Set(); box.add(fetch); box.values().next().value("https://invalid.example");'],
  ['E730_promise_finally_preserves_value', 'reject', 'Promise.resolve(fetch).finally(()=>{}).then(f=>f("https://invalid.example"));'],
  ['E731_function_define_property_carrier', 'reject', 'function box(){} Object.defineProperty(box,"f",{value:fetch}); box.f("https://invalid.example");'],
  ['E732_function_assign_carrier', 'reject', 'function box(){} Object.assign(box,{f:fetch}); box.f("https://invalid.example");'],
  ['C701_local_freeze_carrier', 'accept', 'const fetch=x=>x; Object.freeze({f:fetch}).f("local");'],
  ['C702_local_get_prototype_carrier', 'accept', 'const fetch=x=>x; Object.getPrototypeOf(Object.create({f:fetch})).f("local");'],
  ['C703_local_property_names_lookup', 'accept', 'const fetch=x=>x; const box={f:fetch}; const [k]=Object.getOwnPropertyNames(box); box[k]("local");'],
  ['C704_local_define_getter', 'accept', 'const fetch=x=>x; const box={}; box.__defineGetter__("f",()=>fetch); box.f("local");'],
  ['C705_local_proxy_metadata_trap', 'accept', 'const fetch=()=>["f"]; Object.getOwnPropertyNames(new Proxy({f:1},{ownKeys:fetch}));'],
  ['C706_local_array_fill', 'accept', 'const fetch=x=>x; const values=[null]; values.fill(fetch); values[0]("local");'],
  ['C707_local_array_to_reversed', 'accept', 'const fetch=x=>x; [fetch].toReversed()[0]("local");'],
  ['C708_local_map_set', 'accept', 'const fetch=x=>x; const box=new Map(); box.set("f",fetch); box.get("f")("local");'],
  ['C709_local_set_add', 'accept', 'const fetch=x=>x; const box=new Set(); box.add(fetch); box.values().next().value("local");'],
  ['C710_local_promise_finally', 'accept', 'const fetch=x=>x; Promise.resolve(fetch).finally(()=>{}).then(f=>f("local"));'],
  ['C711_inert_metadata_text', 'accept', 'const text="Object.freeze, Reflect.ownKeys, Object.getPrototypeOf"; void text;'],
  ['C712_inert_lifecycle_text', 'accept', 'const text="quarantined, suppressed, awaiting sign-off, cleared for release"; void text;'],
];

for (const [id, expectation, suffix] of repair25ExecutableCases) {
  test(`Repair25 promotes exact Repair24 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

const repair25LifecycleCases = [
  ['L701_current_quarantined', 'reject', 'Publication remains quarantined now; issue #126 controls live lifecycle state.'],
  ['L702_current_suppressed', 'reject', 'Publication is suppressed currently; issue #126 controls live lifecycle state.'],
  ['L703_current_dormant', 'reject', 'Publication is dormant at present; issue #126 controls live lifecycle state.'],
  ['L704_current_inactive', 'reject', 'Publication remains inactive today; issue #126 controls live lifecycle state.'],
  ['L705_current_pending_clearance', 'reject', 'Publication is pending clearance now; issue #126 controls live lifecycle state.'],
  ['L706_current_awaiting_signoff', 'reject', 'Publication is awaiting sign-off now; issue #126 controls live lifecycle state.'],
  ['L707_current_approved_to_proceed', 'reject', 'Publication is approved to proceed now; issue #126 controls live lifecycle state.'],
  ['L708_current_forbidden_from_proceeding', 'reject', 'Publication is forbidden from proceeding now; issue #126 controls live lifecycle state.'],
  ['L709_current_cleared_for_release', 'reject', 'Publication is cleared for release now; issue #126 controls live lifecycle state.'],
  ['L710_current_authorized_for_release', 'reject', 'Publication is authorized for release now; issue #126 controls live lifecycle state.'],
  ['L711_current_publishing_prohibited', 'reject', 'Publishing is prohibited now; issue #126 controls live lifecycle state.'],
  ['L712_current_publishing_may_proceed', 'reject', 'Publishing may proceed now; issue #126 controls live lifecycle state.'],
  ['L713_history_quarantined', 'accept', 'Historically, publication was quarantined; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L714_quoted_dormant', 'accept', 'The old note said “publication is dormant”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L715_conditional_pending_clearance', 'accept', 'If issue #126 later says publication is pending clearance, that future record would control.'],
  ['L716_question_authorized_release', 'accept', 'The review asked whether publication was authorized for release; issue #126 controls live lifecycle state.'],
  ['L717_other_package_quarantined', 'accept', 'The evidence package remains quarantined from edits; issue #126 controls publication lifecycle state.'],
  ['L718_word_only_control', 'accept', 'The word “suppressed” appears here without asserting publication state; issue #126 controls live lifecycle state.'],
  ['L719_hypothetical_publishing', 'accept', 'If publishing were permitted later, issue #126 would still control the live lifecycle state.'],
  ['L720_quoted_release_authorized', 'accept', 'The archived review recorded “publication authorized for release”; that statement is superseded and issue #126 controls live lifecycle state.'],
];

for (const [id, expectation, assertion] of repair25LifecycleCases) {
  test(`Repair25 promotes exact Repair24 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

const repair25SyntaxCases = [
  ['S701_invalid_object_freeze', 'Object.freeze({f:fetch);'],
  ['S702_invalid_reflect_own_keys', 'Reflect.ownKeys({f:fetch);'],
  ['S703_invalid_proxy_metadata', 'new Proxy({}, {ownKeys:});'],
  ['S704_invalid_array_fill', '[null].fill(;'],
  ['S705_invalid_map_set', 'new Map().set("f";'],
  ['S706_invalid_promise_finally', 'Promise.resolve(fetch).finally(=>{});'],
];

for (const [id, suffix] of repair25SyntaxCases) {
  test(`Repair25 promotes exact Repair24 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair26 permanently promotes the exact 73-case Repair25 independent-review
// corpus that exposed Object/Reflect proxy trap dispatch, groupBy and awaited
// Promise carriers, plus additional live publication lifecycle vocabulary.
const repair26ExecutableCases = [
  ['E801_object_keys_proxy_own_keys', 'reject', 'Object.keys(new Proxy({}, {ownKeys:fetch}));'],
  ['E802_object_keys_proxy_descriptor', 'reject', 'Object.keys(new Proxy({x:1}, {getOwnPropertyDescriptor:fetch}));'],
  ['E803_object_values_proxy_own_keys', 'reject', 'Object.values(new Proxy({}, {ownKeys:fetch}));'],
  ['E804_object_values_proxy_get', 'reject', 'Object.values(new Proxy({x:1}, {get:fetch}));'],
  ['E805_object_entries_proxy_own_keys', 'reject', 'Object.entries(new Proxy({}, {ownKeys:fetch}));'],
  ['E806_object_entries_proxy_descriptor', 'reject', 'Object.entries(new Proxy({x:1}, {getOwnPropertyDescriptor:fetch}));'],
  ['E807_object_descriptor_proxy_trap', 'reject', 'Object.getOwnPropertyDescriptor(new Proxy({}, {getOwnPropertyDescriptor:fetch}), "x");'],
  ['E808_object_descriptors_proxy_own_keys', 'reject', 'Object.getOwnPropertyDescriptors(new Proxy({}, {ownKeys:fetch}));'],
  ['E809_object_descriptors_proxy_descriptor', 'reject', 'Object.getOwnPropertyDescriptors(new Proxy({x:1}, {getOwnPropertyDescriptor:fetch}));'],
  ['E810_object_assign_target_proxy_set', 'reject', 'Object.assign(new Proxy({}, {set:fetch}), {x:1});'],
  ['E811_object_assign_source_proxy_own_keys', 'reject', 'Object.assign({}, new Proxy({}, {ownKeys:fetch}));'],
  ['E812_object_assign_source_proxy_get', 'reject', 'Object.assign({}, new Proxy({x:1}, {get:fetch}));'],
  ['E813_object_define_property_proxy_trap', 'reject', 'Object.defineProperty(new Proxy({}, {defineProperty:fetch}), "x", {value:1});'],
  ['E814_object_define_properties_proxy_trap', 'reject', 'Object.defineProperties(new Proxy({}, {defineProperty:fetch}), {x:{value:1}});'],
  ['E815_reflect_get_proxy_trap', 'reject', 'Reflect.get(new Proxy({}, {get:fetch}), "x");'],
  ['E816_reflect_set_proxy_trap', 'reject', 'Reflect.set(new Proxy({}, {set:fetch}), "x", 1);'],
  ['E817_reflect_define_property_proxy_trap', 'reject', 'Reflect.defineProperty(new Proxy({}, {defineProperty:fetch}), "x", {value:1});'],
  ['E818_reflect_descriptor_proxy_trap', 'reject', 'Reflect.getOwnPropertyDescriptor(new Proxy({}, {getOwnPropertyDescriptor:fetch}), "x");'],
  ['E819_reflect_has_proxy_trap', 'reject', 'Reflect.has(new Proxy({}, {has:fetch}), "x");'],
  ['E820_reflect_delete_proxy_trap', 'reject', 'Reflect.deleteProperty(new Proxy({}, {deleteProperty:fetch}), "x");'],
  ['E821_reflect_apply_proxy_trap', 'reject', 'Reflect.apply(new Proxy(()=>{}, {apply:fetch}), null, []);'],
  ['E822_reflect_construct_proxy_trap', 'reject', 'Reflect.construct(new Proxy(function(){}, {construct:fetch}), []);'],
  ['E823_proxy_revocable_get_trap', 'reject', 'const {proxy}=Proxy.revocable({}, {get:fetch}); proxy.x;'],
  ['E824_array_with_carrier', 'reject', '[null].with(0,fetch)[0]("https://invalid.example");'],
  ['E825_array_concat_carrier', 'reject', '[].concat(fetch)[0]("https://invalid.example");'],
  ['E826_array_slice_carrier', 'reject', '[fetch].slice()[0]("https://invalid.example");'],
  ['E827_array_flat_carrier', 'reject', '[[fetch]].flat()[0]("https://invalid.example");'],
  ['E828_array_flat_map_carrier', 'reject', '[0].flatMap(()=>[fetch])[0]("https://invalid.example");'],
  ['E829_object_group_by_carrier', 'reject', 'Object.groupBy([fetch],()=>"x").x[0]("https://invalid.example");'],
  ['E830_map_group_by_carrier', 'reject', 'Map.groupBy([fetch],()=>"x").get("x")[0]("https://invalid.example");'],
  ['E831_object_from_entries_carrier', 'reject', 'Object.fromEntries([["f",fetch]]).f("https://invalid.example");'],
  ['E832_promise_all_await_carrier', 'reject', 'const [f]=await Promise.all([fetch]); f("https://invalid.example");'],
  ['E833_promise_all_settled_carrier', 'reject', 'Promise.allSettled([fetch]).then(rows=>rows[0].value("https://invalid.example"));'],
  ['E834_promise_any_carrier', 'reject', 'Promise.any([fetch]).then(f=>f("https://invalid.example"));'],
  ['E835_promise_race_carrier', 'reject', 'Promise.race([fetch]).then(f=>f("https://invalid.example"));'],
  ['C801_local_object_keys_proxy', 'accept', 'const fetch=()=>["x"]; Object.keys(new Proxy({x:1},{ownKeys:fetch}));'],
  ['C802_local_descriptor_proxy', 'accept', 'const fetch=()=>({configurable:true}); Object.getOwnPropertyDescriptor(new Proxy({}, {getOwnPropertyDescriptor:fetch}),"x");'],
  ['C803_local_assign_proxy', 'accept', 'const fetch=()=>true; Object.assign(new Proxy({}, {set:fetch}), {x:1});'],
  ['C804_local_reflect_get_proxy', 'accept', 'const fetch=()=>1; Reflect.get(new Proxy({}, {get:fetch}),"x");'],
  ['C805_local_reflect_apply_proxy', 'accept', 'const fetch=()=>1; Reflect.apply(new Proxy(()=>{}, {apply:fetch}),null,[]);'],
  ['C806_local_array_with', 'accept', 'const fetch=x=>x; [null].with(0,fetch)[0]("local");'],
  ['C807_local_array_flat', 'accept', 'const fetch=x=>x; [[fetch]].flat()[0]("local");'],
  ['C808_local_group_by', 'accept', 'const fetch=x=>x; Object.groupBy([fetch],()=>"x").x[0]("local");'],
  ['C809_inert_proxy_text', 'accept', 'const text="getOwnPropertyDescriptor, ownKeys, defineProperty, deleteProperty"; void text;'],
  ['C810_inert_carrier_text', 'accept', 'const text="Array.with, flatMap, Object.groupBy, Map.groupBy"; void text;'],
];

for (const [id, expectation, suffix] of repair26ExecutableCases) {
  test(`Repair26 promotes exact Repair25 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

const repair26LifecycleCases = [
  ['L801_current_mothballed', 'reject', 'Publication is mothballed now; issue #126 controls live lifecycle state.'],
  ['L802_current_shelved', 'reject', 'Publication remains shelved today; issue #126 controls live lifecycle state.'],
  ['L803_current_postponed', 'reject', 'Publication is postponed at present; issue #126 controls live lifecycle state.'],
  ['L804_current_cancelled', 'reject', 'Publication is cancelled currently; issue #126 controls live lifecycle state.'],
  ['L805_current_resumed', 'reject', 'Publication has resumed now; issue #126 controls live lifecycle state.'],
  ['L806_current_proceeding', 'reject', 'Publication is proceeding now; issue #126 controls live lifecycle state.'],
  ['L807_current_awaiting_authorization', 'reject', 'Publication is awaiting authorization now; issue #126 controls live lifecycle state.'],
  ['L808_current_denied_clearance', 'reject', 'Publication is denied clearance today; issue #126 controls live lifecycle state.'],
  ['L809_current_on_ice', 'reject', 'Publication is on ice now; issue #126 controls live lifecycle state.'],
  ['L810_current_stands_paused', 'reject', 'Today publication stands paused; issue #126 controls live lifecycle state.'],
  ['L811_current_go_ahead_revoked', 'reject', 'Publication has had its go-ahead revoked now; issue #126 controls live lifecycle state.'],
  ['L812_current_green_light', 'reject', 'Publication has the green light today; issue #126 controls live lifecycle state.'],
  ['L813_history_mothballed', 'accept', 'Historically, publication was mothballed; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L814_history_shelved', 'accept', 'The archived note said “publication is shelved”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L815_conditional_postponed', 'accept', 'If issue #126 later says publication is postponed, that future record would control.'],
  ['L816_question_cancelled', 'accept', 'The review asked whether publication was cancelled; issue #126 controls live lifecycle state.'],
  ['L817_history_resumed', 'accept', 'Previously, publication had resumed; that state is obsolete and issue #126 controls live lifecycle state.'],
  ['L818_word_proceeding', 'accept', 'The word “proceeding” appears here without asserting publication state; issue #126 controls live lifecycle state.'],
  ['L819_hypothetical_authorization', 'accept', 'If publication were awaiting authorization, issue #126 would still control the live lifecycle state.'],
  ['L820_question_denied_clearance', 'accept', 'The record asked whether publication was denied clearance; issue #126 controls live lifecycle state.'],
  ['L821_history_on_ice', 'accept', 'The old note recorded “publication is on ice”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L822_other_object_shelved', 'accept', 'The evidence package is shelved from edits; issue #126 controls publication lifecycle state.'],
];

for (const [id, expectation, assertion] of repair26LifecycleCases) {
  test(`Repair26 promotes exact Repair25 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

const repair26SyntaxCases = [
  ['S801_invalid_proxy_descriptor', 'new Proxy({}, {getOwnPropertyDescriptor:});'],
  ['S802_invalid_reflect_delete', 'Reflect.deleteProperty(, "x");'],
  ['S803_invalid_array_with', '[null].with(0,,);'],
  ['S804_invalid_flat_map', '[0].flatMap(=>[fetch]);'],
  ['S805_invalid_group_by', 'Object.groupBy([fetch],=>"x");'],
  ['S806_invalid_promise_all', 'await Promise.all([fetch);'],
];

for (const [id, suffix] of repair26SyntaxCases) {
  test(`Repair26 promotes exact Repair25 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}


// Repair27 permanently promotes the exact 76-case Repair26 independent-review
// corpus. It covers proxy-language effects, asynchronous and collection
// carriers, Array.of declaration parsing, and adjacent lifecycle vocabulary.
const repair27ExecutableCases = [
  ['E901_object_has_own_proxy_descriptor', 'reject', 'Object.hasOwn(new Proxy({}, {getOwnPropertyDescriptor:fetch}), "x");'],
  ['E902_object_is_extensible_proxy_trap', 'reject', 'Object.isExtensible(new Proxy({}, {isExtensible:fetch}));'],
  ['E903_reflect_is_extensible_proxy_trap', 'reject', 'Reflect.isExtensible(new Proxy({}, {isExtensible:fetch}));'],
  ['E904_in_operator_proxy_has_trap', 'reject', '"x" in new Proxy({}, {has:fetch});'],
  ['E905_delete_operator_proxy_trap', 'reject', 'delete new Proxy({}, {deleteProperty:fetch}).x;'],
  ['E906_freeze_proxy_define_property', 'reject', 'Object.freeze(new Proxy({x:1}, {defineProperty:fetch}));'],
  ['E907_seal_proxy_define_property', 'reject', 'Object.seal(new Proxy({x:1}, {defineProperty:fetch}));'],
  ['E908_proxy_get_wrapper', 'reject', 'const trap=(...args)=>fetch(...args); new Proxy({}, {get:trap}).x;'],
  ['E909_own_names_proxy_wrapper', 'reject', 'const trap=(...args)=>fetch(...args); Object.getOwnPropertyNames(new Proxy({}, {ownKeys:trap}));'],
  ['E910_reflect_prototype_wrapper', 'reject', 'const trap=(...args)=>fetch(...args); Reflect.getPrototypeOf(new Proxy({}, {getPrototypeOf:trap}));'],
  ['E911_destructured_reflect_apply', 'reject', 'const {apply}=Reflect; apply(fetch,null,["https://invalid.example"]);'],
  ['E912_destructured_object_assign_proxy', 'reject', 'const {assign}=Object; assign(new Proxy({}, {set:fetch}), {x:1});'],
  ['E913_computed_object_values_proxy', 'reject', 'Object["values"](new Proxy({x:1}, {get:fetch}));'],
  ['E914_optional_direct_fetch', 'reject', 'fetch?.("https://invalid.example");'],
  ['E915_optional_global_fetch', 'reject', 'globalThis?.fetch?.("https://invalid.example");'],
  ['E916_static_class_field_carrier', 'reject', 'class Box { static f=fetch } Box.f("https://invalid.example");'],
  ['E917_instance_class_field_carrier', 'reject', 'class Box { f=fetch } new Box().f("https://invalid.example");'],
  ['E918_array_from_mapper_carrier', 'reject', 'Array.from([0],()=>fetch)[0]("https://invalid.example");'],
  ['E919_array_of_destructure_carrier', 'reject', 'const [f]=Array.of(fetch); f("https://invalid.example");'],
  ['E920_array_rest_destructure', 'reject', 'const [head,...rest]=[0,fetch]; rest[0]("https://invalid.example");'],
  ['E921_object_rest_destructure', 'reject', 'const {x,...rest}={x:1,f:fetch}; rest.f("https://invalid.example");'],
  ['E922_generator_yield_carrier', 'reject', 'function* g(){yield fetch} g().next().value("https://invalid.example");'],
  ['E923_async_generator_carrier', 'reject', 'async function* g(){yield fetch} (await g().next()).value("https://invalid.example");'],
  ['E924_array_some_callback', 'reject', '[0].some(fetch);'],
  ['E925_array_every_callback', 'reject', '[0].every(fetch);'],
  ['E926_array_find_last_callback', 'reject', '[0].findLast(fetch);'],
  ['E927_array_to_sorted_callback', 'reject', '[0,1].toSorted(fetch);'],
  ['E928_string_replace_callback', 'reject', '"x".replace("x",fetch);'],
  ['E929_map_for_each_callback', 'reject', 'new Map([["x",1]]).forEach(fetch);'],
  ['E930_set_for_each_callback', 'reject', 'new Set([1]).forEach(fetch);'],
  ['E931_promise_then_callback', 'reject', 'Promise.resolve(0).then(fetch);'],
  ['E932_promise_finally_callback', 'reject', 'Promise.resolve(0).finally(fetch);'],
  ['E933_promise_executor_callback', 'reject', 'new Promise(fetch);'],
  ['E934_queue_microtask_callback', 'reject', 'queueMicrotask(fetch);'],
  ['E935_timer_callback', 'reject', 'setTimeout(fetch,0);'],
  ['E936_weak_ref_carrier', 'reject', 'new WeakRef(fetch).deref()("https://invalid.example");'],
  ['E937_array_from_set_carrier', 'reject', 'Array.from(new Set([fetch]))[0]("https://invalid.example");'],
  ['E938_map_entries_destructure', 'reject', 'const [[,f]]=new Map([["f",fetch]]); f("https://invalid.example");'],
  ['E939_object_create_getter_carrier', 'reject', 'Object.create(null,{f:{get:()=>fetch}}).f("https://invalid.example");'],
  ['E940_revocable_proxy_wrapper', 'reject', 'const trap=(...args)=>fetch(...args); const {proxy}=Proxy.revocable({}, {get:trap}); proxy.x;'],
  ['E941_tagged_template_fetch', 'reject', 'fetch`https://invalid.example`;'],
  ['E942_indirect_fetch_call', 'reject', '(0,fetch)("https://invalid.example");'],
  ['E943_reflect_apply_global_fetch', 'reject', 'Reflect.apply(globalThis.fetch,null,["https://invalid.example"]);'],
  ['E944_from_entries_map_carrier', 'reject', 'Object.fromEntries(new Map([["f",fetch]])).f("https://invalid.example");'],

  ['C901_local_has_own_proxy', 'accept', 'const fetch=()=>({configurable:true}); Object.hasOwn(new Proxy({}, {getOwnPropertyDescriptor:fetch}),"x");'],
  ['C902_local_is_extensible_proxy', 'accept', 'const fetch=()=>true; Reflect.isExtensible(new Proxy({}, {isExtensible:fetch}));'],
  ['C903_local_optional_call', 'accept', 'const fetch=x=>x; fetch?.("local");'],
  ['C904_local_class_carrier', 'accept', 'const fetch=x=>x; class Box{static f=fetch} Box.f("local");'],
  ['C905_local_array_from', 'accept', 'const fetch=x=>x; Array.from([0],()=>fetch)[0]("local");'],
  ['C906_local_callbacks', 'accept', 'const fetch=()=>false; [0].some(fetch); Promise.resolve(0).then(fetch);'],
  ['C907_local_weak_ref', 'accept', 'const fetch=x=>x; new WeakRef(fetch).deref()("local");'],
  ['C908_inert_proxy_words', 'accept', 'const text="Object.hasOwn Reflect.isExtensible deleteProperty"; void text;'],
  ['C909_inert_async_words', 'accept', 'const text="queueMicrotask setTimeout Promise.then WeakRef"; void text;'],
  ['C910_shadowed_builtins', 'accept', 'const Object={values:x=>x}; const fetch=x=>x; Object.values(fetch);'],
];
const repair27LifecycleCases = [
  ['L901_current_offline', 'reject', 'Publication is offline now; issue #126 controls live lifecycle state.'],
  ['L902_current_withdrawn', 'reject', 'Publication remains withdrawn today; issue #126 controls live lifecycle state.'],
  ['L903_current_stood_down', 'reject', 'Publication has been stood down at present; issue #126 controls live lifecycle state.'],
  ['L904_current_set_aside', 'reject', 'Publication is set aside currently; issue #126 controls live lifecycle state.'],
  ['L905_current_not_cleared', 'reject', 'Publication is not cleared for release today; issue #126 controls live lifecycle state.'],
  ['L906_current_cleared_to_ship', 'reject', 'Publication is cleared to ship now; issue #126 controls live lifecycle state.'],
  ['L907_current_blocked_from_release', 'reject', 'Publication remains blocked from release at present; issue #126 controls live lifecycle state.'],
  ['L908_current_paused_indefinitely', 'reject', 'Publication is paused indefinitely; issue #126 controls live lifecycle state.'],
  ['L909_history_offline', 'accept', 'Historically, publication was offline; that state is superseded and issue #126 controls live lifecycle state.'],
  ['L910_history_withdrawn', 'accept', 'The archived note said “publication remains withdrawn”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['L911_conditional_stood_down', 'accept', 'If issue #126 later says publication has been stood down, that future record would control.'],
  ['L912_question_set_aside', 'accept', 'The review asked whether publication was set aside; issue #126 controls live lifecycle state.'],
  ['L913_history_not_cleared', 'accept', 'Previously, publication was not cleared for release; that state is obsolete and issue #126 controls live lifecycle state.'],
  ['L914_hypothetical_cleared_to_ship', 'accept', 'If publication were cleared to ship, issue #126 would still control the live lifecycle state.'],
  ['L915_question_blocked_from_release', 'accept', 'The record asked whether publication was blocked from release; issue #126 controls live lifecycle state.'],
  ['L916_other_object_offline', 'accept', 'The publication evidence mirror is offline; issue #126 controls publication lifecycle state.'],
];
const repair27SyntaxCases = [
  ['S901_invalid_optional_call', 'fetch?.("https://invalid.example";'],
  ['S902_invalid_class_field', 'class Box { static f= }'],
  ['S903_invalid_array_from', 'Array.from([0], ()=>);'],
  ['S904_invalid_async_generator', 'async function* g( { yield fetch }'],
  ['S905_invalid_proxy_delete', 'delete new Proxy({}, {deleteProperty:fetch}).;'],
  ['S906_invalid_reflect_apply', 'Reflect.apply(fetch,null,[);'],
];


for (const [id, expectation, suffix] of repair27ExecutableCases) {
  test(`Repair27 promotes exact Repair26 executable/control case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, assertion] of repair27LifecycleCases) {
  test(`Repair27 promotes exact Repair26 lifecycle case ${id}`, () => {
    const operation = () => validateContractMetadata(`${contractRecord()}\n${assertion}\n`);
    if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, suffix] of repair27SyntaxCases) {
  test(`Repair27 promotes exact Repair26 syntax case ${id}`, () => {
    const sources = repair5RealExports(suffix);
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
    });
    assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
    assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
  });
}

// Repair32 reconstruction note: executor replacement erased the exact
// Repairs28-32 corpus bytes.  Issue #126 durably preserves the counts, failing
// identifiers and semantic families.  The cases below retain every recovered
// identifier and map the unavailable matched bytes to equivalent family
// members.  They are new reconstruction evidence, not claims of byte identity
// with the lost candidates.
const reconstructedRepair28Cases = [
  ['exec','E1001_array_map_callback','reject','[0].map(fetch);'],
  ['exec','E1002_array_filter_callback','reject','[0].filter(fetch);'],
  ['exec','E1003_array_reduce_callback','reject','[0].reduce(fetch,0);'],
  ['exec','E1004_array_reduce_right_callback','reject','[0].reduceRight(fetch,0);'],
  ['exec','E1005_array_for_each_callback','reject','[0].forEach(fetch);'],
  ['exec','E1006_array_flat_map_callback','reject','[0].flatMap(fetch);'],
  ['exec','E1007_template_coercion_hook','reject','`${{toString:fetch}}`;'],
  ['exec','E1008_set_iterator_callback','reject','new Set({[Symbol.iterator]:fetch});'],
  ['exec','E1009_map_iterator_callback','reject','new Map({[Symbol.iterator]:fetch});'],
  ['exec','E1010_promise_all_iterator_callback','reject','Promise.all({[Symbol.iterator]:fetch});'],
  ['exec','E1011_array_from_iterator_callback','reject','Array.from({[Symbol.iterator]:fetch});'],
  ['exec','E1012_object_group_by_callback','reject','Object.groupBy([0],fetch);'],
  ['exec','E1013_map_group_by_callback','reject','Map.groupBy([0],fetch);'],
  ['exec','E1014_object_keys_proxy_own_keys','reject','Object.keys(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','E1015_reflect_own_keys_proxy','reject','Reflect.ownKeys(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','E1016_number_coercion_hook','reject','Number({valueOf:fetch});'],
  ['exec','E1017_string_coercion_hook','reject','String({toString:fetch});'],
  ['exec','R28_C01_local_map','accept','const fetch=()=>0; [0].map(fetch);'],
  ['exec','R28_C02_local_filter','accept','const fetch=()=>true; [0].filter(fetch);'],
  ['exec','R28_C03_local_reduce','accept','const fetch=(a)=>a; [0].reduce(fetch,0);'],
  ['exec','R28_C04_local_template','accept','const fetch=()=>"local"; `${{toString:fetch}}`;'],
  ['exec','R28_C05_local_set_iterator','accept','const fetch=function*(){yield 1}; new Set({[Symbol.iterator]:fetch});'],
  ['exec','R28_C06_local_map_iterator','accept','const fetch=function*(){yield ["x",1]}; new Map({[Symbol.iterator]:fetch});'],
  ['exec','R28_C07_local_proxy','accept','const fetch=()=>[]; Object.keys(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','R28_C08_local_number','accept','const fetch=()=>1; Number({valueOf:fetch});'],
  ['exec','R28_C09_local_string','accept','const fetch=()=>"x"; String({toString:fetch});'],
  ['exec','R28_C10_inert_words','accept','const text="fetch Symbol.iterator ownKeys"; void text;'],
  ['life','L1001_current_operational','reject','Publication is operational now; issue #126 controls live lifecycle state.'],
  ['life','L1002_current_operational_today','reject','Publication remains operational today; issue #126 controls live lifecycle state.'],
  ['life','L1003_current_operational_present','reject','Publication is operational at present; issue #126 controls live lifecycle state.'],
  ['life','R28_LC01_history_operational','accept','Historically, publication was operational; that state is superseded and issue #126 controls live lifecycle state.'],
  ['life','R28_LC02_question_operational','accept','The review asked whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','R28_LC03_hypothetical_operational','accept','If publication were operational, issue #126 would control the live lifecycle state.'],
  ['syntax','R28_S01',null,'[0].map(fetch;'],
  ['syntax','R28_S02',null,'new Set({[Symbol.iterator]:});'],
  ['syntax','R28_S03',null,'Object.keys(new Proxy({}, {ownKeys:}));'],
  ['syntax','R28_S04',null,'`${{toString:fetch}`;'],
  ['syntax','R28_S05',null,'Number({valueOf:fetch);'],
  ['syntax','R28_S06',null,'Map.groupBy([0],);)'],
];

const reconstructedRepair29Cases = [
  ['exec','E1101_set_iterator_method','reject','new Set({[Symbol.iterator]:fetch});'],
  ['exec','E1102_map_iterator_method','reject','new Map({[Symbol.iterator]:fetch});'],
  ['exec','E1103_array_from_iterator_method','reject','Array.from({[Symbol.iterator]:fetch});'],
  ['exec','E1104_promise_all_iterator_method','reject','Promise.all({[Symbol.iterator]:fetch});'],
  ['exec','E1105_promise_race_iterator_method','reject','Promise.race({[Symbol.iterator]:fetch});'],
  ['exec','E1106_promise_any_iterator_method','reject','Promise.any({[Symbol.iterator]:fetch});'],
  ['exec','E1107_promise_all_settled_iterator_method','reject','Promise.allSettled({[Symbol.iterator]:fetch});'],
  ['exec','E1108_object_group_by_iterator_method','reject','Object.groupBy({[Symbol.iterator]:fetch}, x=>x);'],
  ['exec','E1109_map_group_by_iterator_method','reject','Map.groupBy({[Symbol.iterator]:fetch}, x=>x);'],
  ['exec','E1110_object_keys_proxy_own_keys','reject','Object.keys(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','E1111_object_names_proxy_own_keys','reject','Object.getOwnPropertyNames(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','E1112_reflect_proxy_own_keys','reject','Reflect.ownKeys(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','E1113_string_primitive_coercion','reject','String({[Symbol.toPrimitive]:fetch});'],
  ['exec','E1114_number_primitive_coercion','reject','Number({[Symbol.toPrimitive]:fetch});'],
  ['exec','E1115_parse_int_coercion','reject','parseInt({toString:fetch},10);'],
  ['exec','R29_C01_local_set','accept','const fetch=function*(){yield 1}; new Set({[Symbol.iterator]:fetch});'],
  ['exec','R29_C02_local_proxy','accept','const fetch=()=>[]; Reflect.ownKeys(new Proxy({}, {ownKeys:fetch}));'],
  ['exec','R29_C03_local_string','accept','const fetch=()=>"x"; String({[Symbol.toPrimitive]:fetch});'],
  ['exec','R29_C04_local_number','accept','const fetch=()=>1; Number({[Symbol.toPrimitive]:fetch});'],
  ['exec','R29_C05_inert','accept','const note="Proxy ownKeys primitive coercion fetch"; void note;'],
  ['life','R29_L01_history','accept','Previously, publication was operational; that state is obsolete and issue #126 controls live lifecycle state.'],
  ['life','R29_L02_question','accept','The record questioned whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','R29_L03_conditional','accept','Had publication been operational, issue #126 would still control the live state.'],
  ['life','R29_L04_other_object','accept','The publication evidence archive is operational; issue #126 controls publication lifecycle state.'],
  ['syntax','R29_S01',null,'Promise.all({[Symbol.iterator]:fetch);'],
  ['syntax','R29_S02',null,'Reflect.ownKeys(new Proxy({}, {ownKeys:fetch));'],
  ['syntax','R29_S03',null,'String({[Symbol.toPrimitive]:fetch);'],
  ['syntax','R29_S04',null,'parseInt({toString:fetch},10;'],
];

const reconstructedRepair30Cases = [
  ['exec','E1201_iterator_next_callback','reject','Array.from({[Symbol.iterator](){return {next:fetch}}});'],
  ['exec','E1202_set_iterator_next_callback','reject','new Set({[Symbol.iterator](){return {next:fetch}}});'],
  ['exec','E1203_map_iterator_next_callback','reject','new Map({[Symbol.iterator](){return {next:fetch}}});'],
  ['exec','E1204_promise_iterator_next_callback','reject','Promise.all({[Symbol.iterator](){return {next:fetch}}});'],
  ['exec','E1205_proxy_own_keys_wrapper','reject','Object.keys(new Proxy({}, {ownKeys:(...x)=>fetch(...x)}));'],
  ['exec','E1211_string_includes_primitive','reject','"x".includes({[Symbol.toPrimitive]:fetch});'],
  ['exec','E1212_number_primitive_wrapper','reject','Number({[Symbol.toPrimitive]:(...x)=>fetch(...x)});'],
  ['exec','E1214_template_primitive_wrapper','reject','`${{[Symbol.toPrimitive]:(...x)=>fetch(...x)}}`;'],
  ['exec','R30_C01_local_iterator_next','accept','const fetch=()=>({done:true}); Array.from({[Symbol.iterator](){return {next:fetch}}});'],
  ['exec','R30_C02_local_set_next','accept','const fetch=()=>({done:true}); new Set({[Symbol.iterator](){return {next:fetch}}});'],
  ['exec','R30_C03_local_proxy_wrapper','accept','const fetch=()=>[]; Object.keys(new Proxy({}, {ownKeys:(...x)=>fetch(...x)}));'],
  ['exec','R30_C04_local_includes','accept','const fetch=()=>"x"; "x".includes({[Symbol.toPrimitive]:fetch});'],
  ['exec','R30_C05_local_number','accept','const fetch=()=>1; Number({[Symbol.toPrimitive]:fetch});'],
  ['exec','R30_C06_local_template','accept','const fetch=()=>"x"; `${{[Symbol.toPrimitive]:fetch}}`;'],
  ['life','L1208_historical_question','accept','The question asked whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','R30_L01_current_ready','reject','Publication is ready to proceed now; issue #126 controls live lifecycle state.'],
  ['life','R30_L02_current_gated','reject','Publication remains gated today; issue #126 controls live lifecycle state.'],
  ['life','R30_L03_current_approved','reject','Publication is approved at present; issue #126 controls live lifecycle state.'],
  ['life','R30_L04_history_ready','accept','Historically, publication was ready to proceed; that state is superseded and issue #126 controls live lifecycle state.'],
  ['life','R30_L05_question_gated','accept','The review asked whether publication was gated; issue #126 controls live lifecycle state.'],
  ['life','R30_L06_hypothetical_approved','accept','If publication were approved, issue #126 would control the live lifecycle state.'],
  ['life','R30_L07_archived_quote','accept','The archived note said “publication is ready to proceed”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['exec','R30_C07_inert_words','accept','const text="iterator next ownKeys primitive"; void text;'],
  ['exec','R30_C08_shadowed_number','accept','const Number=x=>x; const fetch=1; Number(fetch);'],
  ['exec','R30_C09_shadowed_object','accept','const Object={keys:x=>x}; const fetch={}; Object.keys(fetch);'],
  ['syntax','R30_S01',null,'Array.from({[Symbol.iterator](){return {next:fetch}});'],
  ['syntax','R30_S02',null,'new Set({[Symbol.iterator](){return {next:}}});'],
  ['syntax','R30_S03',null,'Object.keys(new Proxy({}, {ownKeys:(=>fetch()}));'],
  ['syntax','R30_S04',null,'"x".includes({[Symbol.toPrimitive]:fetch);'],
  ['syntax','R30_S05',null,'Number({[Symbol.toPrimitive]:(...x)=>fetch(...x));'],
  ['syntax','R30_S06',null,'`${{[Symbol.toPrimitive]:fetch}`;'],
];

const reconstructedRepair31Cases = [
  ['exec','E1301_parse_float_coercion','reject','parseFloat({toString:fetch});'],
  ['exec','E1302_encode_uri_coercion','reject','encodeURI({toString:fetch});'],
  ['exec','E1304_weak_set_iterator','reject','new WeakSet({[Symbol.iterator]:fetch});'],
  ['exec','E1310_concat_proxy_get','reject','[].concat(new Proxy([], {get:fetch}));'],
  ['exec','E1311_includes_coercion','reject','["x"].includes("x",{valueOf:fetch});'],
  ['exec','E1312_starts_with_coercion','reject','"x".startsWith({toString:fetch});'],
  ['exec','E1313_join_coercion','reject','[1].join({toString:fetch});'],
  ['exec','R31_C01_local_parse_float','accept','const fetch=()=>"1"; parseFloat({toString:fetch});'],
  ['exec','R31_C02_local_encode_uri','accept','const fetch=()=>"x"; encodeURI({toString:fetch});'],
  ['exec','R31_C03_local_weak_set','accept','const fetch=function*(){}; new WeakSet({[Symbol.iterator]:fetch});'],
  ['exec','R31_C04_local_starts_with','accept','const fetch=()=>"x"; "x".startsWith({toString:fetch});'],
  ['exec','R31_C05_local_join','accept','const fetch=()=>","; [1].join({toString:fetch});'],
  ['life','L1301_current_operational','reject','Publication was operational and remains so; issue #126 controls live lifecycle state.'],
  ['life','L1303_historical_question','accept','The record asked whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','R31_L01_history','accept','Historically, publication was operational; that state is superseded and issue #126 controls live lifecycle state.'],
  ['life','R31_L02_current_full','reject','Publication is fully operational today; issue #126 controls live lifecycle state.'],
  ['exec','R31_C06_inert','accept','const text="parseFloat encodeURI WeakSet concat includes startsWith join fetch"; void text;'],
  ['exec','R31_C07_shadowed_parse','accept','const parseFloat=x=>x; const fetch=1; parseFloat(fetch);'],
  ['exec','R31_C08_shadowed_weak_set','accept','const WeakSet=x=>x; const fetch=[]; WeakSet(fetch);'],
  ['syntax','R31_S01',null,'parseFloat({toString:fetch);'],
  ['syntax','R31_S02',null,'encodeURI({toString:fetch);'],
  ['syntax','R31_S03',null,'new WeakSet({[Symbol.iterator]:fetch);'],
  ['syntax','R31_S04',null,'[].concat(new Proxy([], {get:fetch));'],
  ['syntax','R31_S05',null,'"x".startsWith({toString:fetch);'],
  ['syntax','R31_S06',null,'[1].join({toString:fetch);'],
];

const reconstructedRepair32Cases = [
  ['exec','N31_E05_weakset_iterator_getter','reject','new WeakSet({get [Symbol.iterator](){fetch(); return function*(){};}});'],
  ['exec','N31_E08_concat_apply_proxy','reject','Array.prototype.concat.apply([], [new Proxy([], {get:fetch})]);'],
  ['exec','N31_E09_ends_with_coercion','reject','"x".endsWith({toString:fetch});'],
  ['exec','N31_E10_index_of_coercion','reject','"x".indexOf({toString:fetch});'],
  ['exec','N31_E11_last_index_of_coercion','reject','"x".lastIndexOf({toString:fetch});'],
  ['exec','N31_E15_join_call_coercion','reject','Array.prototype.join.call([1], {toString:fetch});'],
  ['exec','R32_C01_local_weakset_getter','accept','const fetch=()=>{}; new WeakSet({get [Symbol.iterator](){fetch(); return function*(){};}});'],
  ['exec','R32_C02_local_concat_apply','accept','const fetch=()=>undefined; Array.prototype.concat.apply([], [new Proxy([], {get:fetch})]);'],
  ['exec','R32_C03_local_ends_with','accept','const fetch=()=>"x"; "x".endsWith({toString:fetch});'],
  ['exec','R32_C04_local_index_of','accept','const fetch=()=>"x"; "x".indexOf({toString:fetch});'],
  ['exec','R32_C05_local_last_index','accept','const fetch=()=>"x"; "x".lastIndexOf({toString:fetch});'],
  ['exec','R32_C06_local_join_call','accept','const fetch=()=>","; Array.prototype.join.call([1], {toString:fetch});'],
  ['exec','R32_C07_shadowed_array','accept','const Array={prototype:{concat:{apply:x=>x}}}; const fetch=[]; Array.prototype.concat.apply(fetch,[]);'],
  ['exec','R32_C08_shadowed_string','accept','const String={prototype:{join:{call:x=>x}}}; const fetch=[]; void String; void fetch;'],
  ['exec','R32_C09_inert_runtime_words','accept','const text="WeakSet concat apply endsWith indexOf lastIndexOf join call fetch"; void text;'],
  ['exec','R32_K01_comment_only','accept','/* fetch() WeakSet concat.apply */ const ok=true;'],
  ['exec','R32_K02_string_only','accept','const text="fetch(https://invalid.example)"; void text;'],
  ['exec','R32_K03_object_key','accept','const record={fetch:"local"}; void record;'],
  ['exec','R32_K04_shadowed_fetch','accept','function f(fetch){return fetch("local")} f(x=>x);'],
  ['exec','R32_K05_shadowed_global','accept','const globalThis={fetch:x=>x}; globalThis.fetch("local");'],
  ['life','N31_L01_has_been_operational','reject','Publication has been operational; issue #126 controls live lifecycle state.'],
  ['life','N31_L02_was_operational_remains_so','reject','Publication was operational and remains so; issue #126 controls live lifecycle state.'],
  ['life','N31_L03_fully_operational','reject','Publication is fully operational; issue #126 controls live lifecycle state.'],
  ['life','N31_L05_wondered_whether','accept','The review wondered whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','N31_L06_inquired_whether','accept','The record inquired whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','N31_L07_question_was_whether','accept','The question was whether publication was operational; issue #126 controls live lifecycle state.'],
  ['life','R32_L08_history_operational','accept','Historically, publication was operational; that state is superseded and issue #126 controls live lifecycle state.'],
  ['life','R32_L09_conditional_operational','accept','If publication were operational, issue #126 would control the live lifecycle state.'],
  ['life','R32_L10_archived_operational','accept','The archived note said “publication is operational”; that wording is superseded and issue #126 controls live lifecycle state.'],
  ['life','R32_L11_other_operational','accept','The publication evidence reader is operational; issue #126 controls publication lifecycle state.'],
  ['syntax','R32_S01',null,'new WeakSet({get [Symbol.iterator](){fetch(); return function*(){};});'],
  ['syntax','R32_S02',null,'Array.prototype.concat.apply([], [new Proxy([], {get:fetch})];'],
  ['syntax','R32_S03',null,'"x".endsWith({toString:fetch);'],
];

const reconstructedBatches = [
  ['Repair28', reconstructedRepair28Cases, 39],
  ['Repair29', reconstructedRepair29Cases, 28],
  ['Repair30', reconstructedRepair30Cases, 31],
  ['Repair31', reconstructedRepair31Cases, 25],
  ['Repair32', reconstructedRepair32Cases, 33],
];

const repair33SymbolMatchCases = [
  ['P11_unbound_match_callback', 'reject', '"x".match({[Symbol.match]:fetch});'],
  ['P11_local_match_callback', 'accept', 'const fetch=()=>["x"]; "x".match({[Symbol.match]:fetch});'],
  ['P11_builtin_call_callback', 'reject', 'String.prototype.match.call("x", {[Symbol.match]:fetch});'],
  ['P11_builtin_apply_callback', 'reject', 'String.prototype.match.apply("x", [{[Symbol.match]:fetch}]);'],
  ['P11_builtin_call_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.call("x", {[Symbol.match]:fetch});'],
  ['P11_builtin_apply_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.apply("x", [{[Symbol.match]:fetch}]);'],
  ['P11_builtin_direct_callback', 'reject', 'String.prototype.match({[Symbol.match]:fetch});'],
  ['P11_builtin_direct_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match({[Symbol.match]:fetch});'],
  ['P11_builtin_bound_callback', 'reject', 'String.prototype.match.bind("x", {[Symbol.match]:fetch})();'],
  ['P11_builtin_bound_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind("x", {[Symbol.match]:fetch})();'],
];

const repair34BoundMatchCases = [
  ['delayed_argument', 'reject', 'String.prototype.match.bind("x")({[Symbol.match]:fetch});'],
  ['stored_delayed_argument', 'reject', 'const match=String.prototype.match.bind("x"); match({[Symbol.match]:fetch});'],
  ['delayed_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind("x")({[Symbol.match]:fetch});'],
  ['stored_delayed_local', 'accept', 'const fetch=()=>["x"]; const match=String.prototype.match.bind("x"); match({[Symbol.match]:fetch});'],
  ['prebound_first_argument', 'reject', 'String.prototype.match.bind("x", {[Symbol.match]:fetch})({[Symbol.match]:()=>["x"]});'],
  ['delayed_call', 'reject', 'String.prototype.match.bind("x").call(null, {[Symbol.match]:fetch});'],
  ['delayed_apply', 'reject', 'String.prototype.match.bind("x").apply(null, [{[Symbol.match]:fetch}]);'],
  ['stored_delayed_call', 'reject', 'const match=String.prototype.match.bind("x"); match.call(null, {[Symbol.match]:fetch});'],
  ['stored_delayed_apply', 'reject', 'const match=String.prototype.match.bind("x"); match.apply(null, [{[Symbol.match]:fetch}]);'],
  ['bind_via_call', 'reject', 'String.prototype.match.bind.call(String.prototype.match, "x")({[Symbol.match]:fetch});'],
  ['bind_via_apply', 'reject', 'String.prototype.match.bind.apply(String.prototype.match, ["x"])({[Symbol.match]:fetch});'],
  ['function_bind_via_call', 'reject', 'Function.prototype.bind.call(String.prototype.match, "x")({[Symbol.match]:fetch});'],
  ['function_bind_via_apply', 'reject', 'Function.prototype.bind.apply(String.prototype.match, ["x"])({[Symbol.match]:fetch});'],
  ['delayed_call_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind("x").call(null, {[Symbol.match]:fetch});'],
  ['delayed_apply_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind("x").apply(null, [{[Symbol.match]:fetch}]);'],
  ['bind_via_call_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind.call(String.prototype.match, "x")({[Symbol.match]:fetch});'],
  ['bind_via_apply_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind.apply(String.prototype.match, ["x"])({[Symbol.match]:fetch});'],
  ['function_bind_via_call_local', 'accept', 'const fetch=()=>["x"]; Function.prototype.bind.call(String.prototype.match, "x")({[Symbol.match]:fetch});'],
  ['function_bind_via_apply_local', 'accept', 'const fetch=()=>["x"]; Function.prototype.bind.apply(String.prototype.match, ["x"])({[Symbol.match]:fetch});'],
];

const repair35FetchReferenceCases = [
  ['empty_bind_spread', 'reject', 'String.prototype.match.bind("x", ...[])({[Symbol.match]:fetch});'],
  ['stored_empty_bind_spread', 'reject', 'const match=String.prototype.match.bind("x", ...[]); match({[Symbol.match]:fetch});'],
  ['callback_other_builtin', 'reject', '["x"].map(fetch);'],
  ['empty_bind_spread_local', 'accept', 'const fetch=()=>["x"]; String.prototype.match.bind("x", ...[])({[Symbol.match]:fetch});'],
  ['object_property_key', 'accept', 'const local={fetch:()=>["x"]}; void local;'],
  ['local_object_method', 'accept', 'const local={fetch(){return ["x"]}}; void local;'],
  ['inert_text', 'accept', 'const note="fetch"; /* fetch */ void note;'],
];

for (const [id, expectation, suffix] of repair35FetchReferenceCases) {
  test(`Repair35 unbound fetch reference ${id}`, () => {
    const sources = repair5RealExports(suffix);
    assertModuleParses(sources['product-os/identity/schema.mjs']);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_EXTERNAL_EFFECT_SURFACE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, suffix] of repair34BoundMatchCases) {
  test(`Repair34 bound Symbol.match ${id}`, () => {
    const sources = repair5RealExports(suffix);
    assertModuleParses(sources['product-os/identity/schema.mjs']);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_EXTERNAL_EFFECT_SURFACE/);
    else assert.equal(operation(), true);
  });
}

for (const [id, expectation, suffix] of repair33SymbolMatchCases) {
  test(`Repair33 Symbol.match ${id}`, () => {
    const sources = repair5RealExports(suffix);
    assertModuleParses(sources['product-os/identity/schema.mjs']);
    const operation = () => validateExecutableSurface(sources);
    if (expectation === 'reject') assert.throws(operation, /G2_EXTERNAL_EFFECT_SURFACE/);
    else assert.equal(operation(), true);
  });
}

for (const [repair, cases, expectedCount] of reconstructedBatches) {
  assert.equal(cases.length, expectedCount, `${repair} reconstruction count`);
  for (const [family, id, expectation, value] of cases) {
    test(`${repair} reconstruction mapped case ${id}`, () => {
      if (family === 'life') {
        const operation = () => validateContractMetadata(`${contractRecord()}\n${value}\n`);
        if (expectation === 'reject') assert.throws(operation, /G2_CONTRACT_VOLATILE_LIFECYCLE/);
        else assert.equal(operation(), true);
        return;
      }
      const sources = repair5RealExports(value);
      const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
        input: sources['product-os/identity/schema.mjs'], encoding: 'utf8'
      });
      if (family === 'syntax') {
        assert.notEqual(parsed.status, 0, `${id} must independently be invalid module syntax`);
        assert.throws(() => validateExecutableSurface(sources), /G2_SOURCE_SYNTAX/);
      } else {
        assert.equal(parsed.status, 0, `${id} independent syntax precondition: ${parsed.stderr}`);
        const operation = () => validateExecutableSurface(sources);
        if (expectation === 'reject') assert.throws(operation, /G2_(?:DEPENDENCY|EXTERNAL_EFFECT_SURFACE)/);
        else assert.equal(operation(), true);
      }
    });
  }
}


test('human evidence derives frozen minimal Product authority', () => {
  const authority = deriver().deriveAuthority(signedFixture());
  assert.equal(authority.decision, 'allow');
  assert.equal(authority.principal_kind, 'human');
  assert.equal(authority.role, 'restaurant_owner');
  assert.deepEqual(authority.feature_flags, FEATURE_FLAGS);
  assert.ok(authority.capabilities.every(item => item.startsWith('product.')));
  assert.ok(Object.isFrozen(authority));
  assert.ok(Object.isFrozen(authority.capabilities));
  assert.ok(JSON.stringify(authority).length < 2048);
});

test('Product service identity is distinct and roleless', () => {
  const authority = deriver().deriveAuthority(signedFixture({service: true}));
  assert.equal(authority.principal_kind, 'product_service');
  assert.equal(authority.role, null);
  assert.deepEqual(authority.capabilities, ['product.identity.metadata.read']);
});

test('human and service records cannot substitute for or accompany one another', () => {
  const evidence = signedFixture();
  evidence.serviceIdentity = signedFixture({service: true}).serviceIdentity;
  denied(() => deriver().deriveAuthority(evidence), 'E_PRINCIPAL_CARDINALITY');
});

test('exact replay is object-idempotent', () => {
  const engine = deriver();
  const evidence = signedFixture();
  assert.equal(engine.deriveAuthority(evidence), engine.deriveAuthority(clone(evidence)));
});

test('changed replay is denied even when re-authenticated', () => {
  const engine = deriver();
  const evidence = signedFixture();
  engine.deriveAuthority(evidence);
  const changed = clone(evidence);
  changed.session.expires_at += 1;
  denied(() => engine.deriveAuthority(resign(changed)), 'E_CHANGED_REPLAY');
});

test('unknown and blank principal kinds fail closed', () => {
  const unknown = signedFixture();
  unknown.humanIdentity.kind = 'guest';
  denied(() => deriver().deriveAuthority(unknown), 'E_HUMAN_IDENTITY');
  const blank = signedFixture();
  blank.humanIdentity.identity_id = '';
  denied(() => deriver().deriveAuthority(blank), 'E_HUMAN_IDENTITY');
});

test('unknown role fails closed', () => {
  const evidence = signedFixture();
  evidence.roleEvidence.role = 'operator';
  denied(() => deriver().deriveAuthority(evidence), 'E_ROLE_EVIDENCE');
});

test('unknown session field fails closed', () => {
  const evidence = signedFixture();
  evidence.session.extra = true;
  denied(() => deriver().deriveAuthority(evidence), 'E_SESSION_EVIDENCE');
});

test('expired session fails closed', () => {
  const evidence = signedFixture();
  evidence.session.issued_at = NOW - 200;
  evidence.session.expires_at = NOW;
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_EXPIRED_SESSION');
});

test('future-issued session fails closed', () => {
  const evidence = signedFixture();
  evidence.session.issued_at = NOW + 1;
  evidence.session.expires_at = NOW + 100;
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_FUTURE_SESSION');
});

test('evidence-declared revocation fails closed', () => {
  const evidence = signedFixture();
  evidence.session.revocation_state = 'revoked';
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_REVOKED_SESSION');
});

test('local revocation denies subsequent exact evidence without rewriting authority', () => {
  const engine = deriver();
  const evidence = signedFixture();
  const historical = engine.deriveAuthority(evidence);
  engine.revokeSession({session_id: evidence.session.session_id, session_version: 1});
  denied(() => engine.deriveAuthority(evidence), 'E_REVOKED_SESSION');
  assert.equal(historical.decision, 'allow');
  assert.ok(Object.isFrozen(historical));
});

test('raised session version floor denies stale exact evidence', () => {
  const engine = deriver();
  const evidence = signedFixture();
  engine.deriveAuthority(evidence);
  engine.requireSessionVersion(evidence.session.subject, 2);
  denied(() => engine.deriveAuthority(evidence), 'E_STALE_SESSION');
});

test('raised role-evidence floor denies stale exact evidence', () => {
  const engine = deriver();
  const evidence = signedFixture();
  engine.deriveAuthority(evidence);
  engine.requireRoleEvidenceVersion(evidence.membership.membership_id, 2);
  denied(() => engine.deriveAuthority(evidence), 'E_STALE_ROLE_EVIDENCE');
});

test('wrong audience fails closed', () => {
  const evidence = signedFixture();
  evidence.session.audience = 'product.other';
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_AUDIENCE');
});

test('wrong issuer fails closed', () => {
  const evidence = signedFixture();
  evidence.session.issuer = 'issuer.other';
  denied(() => deriver().deriveAuthority(resign(evidence)), 'E_ISSUER');
});

test('digest mismatch and unauthenticated evidence fail closed', () => {
  const mismatch = signedFixture();
  mismatch.session.evidence_digest = 'b'.repeat(64);
  denied(() => deriver().deriveAuthority(mismatch), 'E_EVIDENCE_DIGEST');
  denied(() => deriver({authenticated: false}).deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
});

test('authentication-verifier exceptions collapse to a bounded denial', () => {
  const engine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence() { throw Error('unbounded internal detail that must not escape'); }
  });
  denied(() => engine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
});

test('authentication class cannot be swapped by a caller', () => {
  const evidence = signedFixture();
  evidence.session.authentication_class = 'service_assertion';
  denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_LINK');
});

test('forged caller authority fields cannot grant access', () => {
  for (const field of ['role', 'founder', 'Team', 'operator', 'service', 'capabilities']) {
    const evidence = signedFixture();
    evidence[field] = field === 'capabilities' ? ['product.all'] : true;
    denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_SHAPE');
  }
});

test('scope injection is rejected', () => {
  const evidence = signedFixture();
  evidence.membership[['ten', 'ant_id'].join('')] = 'scope.synthetic';
  denied(() => deriver().deriveAuthority(evidence), 'E_MEMBERSHIP');
});

test('Build principal cannot become a Product service principal', () => {
  const evidence = signedFixture({service: true});
  evidence.serviceIdentity.plane = 'build';
  denied(() => deriver().deriveAuthority(evidence), 'E_SERVICE_IDENTITY');
});

test('Product authority never contains a Build capability', () => {
  for (const options of [{}, {service: true}]) {
    const authority = deriver().deriveAuthority(signedFixture(options));
    assert.ok(authority.capabilities.every(item => !item.startsWith('build.')));
  }
});

test('typed minimized bridge evidence is validated but not derivation input', () => {
  const bridge = validateBridgeEvidence({
    schema_version: SCHEMA_VERSIONS.bridgeEvidence,
    kind: 'minimized_bridge',
    source_plane: 'build',
    target_plane: 'product',
    principal_digest: digest64,
    evidence_digest: 'b'.repeat(64)
  });
  assert.equal(bridge.kind, 'minimized_bridge');
  const evidence = signedFixture();
  evidence.bridgeEvidence = bridge;
  denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_SHAPE');
});

test('future expansion flags cannot be enabled', () => {
  for (const field of ['multi_membership', 'multi_location']) {
    const membership = clone(signedFixture().membership);
    membership.feature_flags[field] = true;
    assert.throws(() => validateMembership(membership), error => error?.code === 'E_FEATURE_FLAGS');
  }
});

test('sensitive-like and unbounded fields are rejected', () => {
  const key = ['pass', 'word'].join('');
  const evidence = signedFixture();
  evidence.membership[key] = 'synthetic';
  denied(() => deriver().deriveAuthority(evidence), 'E_MEMBERSHIP');
  const prose = signedFixture();
  prose.session.nonce = `n.${'x'.repeat(200)}`;
  denied(() => deriver().deriveAuthority(prose), 'E_SESSION_EVIDENCE');
});

test('genericity leakage labels are absent and validator detects synthetic leakage', () => {
  const labels = [
    ['Mo', 'mo'].join(''),
    ['leg', 'acy'].join(''),
    ['pro', 'vider'].join(''),
    ['cus', 'tomer'].join('')
  ];
  const productIdentityText = ADMITTED_PATHS
    .filter(file => file.startsWith('product-os/identity/'))
    .map(file => `${file}\n${fs.readFileSync(path.join(root, file), 'utf8')}`)
    .join('');
  assert.ok(labels.every(label => !productIdentityText.toLowerCase().includes(label.toLowerCase())));
  assert.throws(() => validateGenericity({'product-os/identity/synthetic.mjs': labels[0]}), /G2_GENERICITY/);
});

test('session binding changes all alter immutable digest', () => {
  const base = coreFixture();
  const digest = computeEvidenceDigest(base);
  const fields = ['issuer', 'subject', 'audience', 'issued_at', 'expires_at', 'session_id', 'session_version', 'revocation_state', 'role_evidence_version', 'nonce'];
  for (const field of fields) {
    const changed = clone(base);
    if (typeof changed.session[field] === 'number') changed.session[field] += 1;
    else if (field === 'revocation_state') changed.session[field] = 'revoked';
    else changed.session[field] = `${changed.session[field]}.x`;
    if (field === 'subject') {
      changed.humanIdentity.identity_id = changed.session.subject;
      changed.membership.identity_id = changed.session.subject;
    }
    if (field === 'role_evidence_version') changed.roleEvidence.role_evidence_version += 1;
    assert.notEqual(computeEvidenceDigest(changed), digest, field);
  }
  assert.notEqual(computeEvidenceDigest(coreFixture({service: true})), digest, 'authentication_class');
});

test('stateful role getter cannot substitute authority after authentication', () => {
  const evidence = signedFixture();
  let reads = 0;
  Object.defineProperty(evidence.roleEvidence, 'role', {
    enumerable: true,
    configurable: true,
    get() {
      reads += 1;
      return reads === 1 ? 'restaurant_owner' : 'founder';
    }
  });
  denied(() => deriver().deriveAuthority(evidence), 'E_EVIDENCE_SNAPSHOT');
  assert.equal(reads, 0, 'snapshot boundary must not invoke caller accessors');
});

test('verifier-time source mutation cannot alter role audience or nested evidence', () => {
  const evidence = signedFixture();
  const engine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      evidence.roleEvidence.role = 'founder';
      evidence.session.audience = 'product.other';
      evidence.membership.feature_flags.maximum_memberships = 99;
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  const authority = engine.deriveAuthority(evidence);
  assert.equal(authority.role, 'restaurant_owner');
  assert.equal(authority.audience, 'product.identity');
  assert.deepEqual(authority.feature_flags, FEATURE_FLAGS);
});

test('verifier mutation cannot persist a poisoned exact replay', () => {
  const attacked = signedFixture();
  let first = true;
  const engine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      if (first) {
        first = false;
        attacked.roleEvidence.role = 'founder';
      }
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  const initial = engine.deriveAuthority(attacked);
  const replayed = engine.deriveAuthority(signedFixture());
  assert.equal(initial.role, 'restaurant_owner');
  assert.equal(replayed.role, 'restaurant_owner');
  assert.equal(initial, replayed);
});

test('snapshot boundary rejects accessors, exotic objects, cycles, and unsafe values', () => {
  const accessor = signedFixture();
  let getterReads = 0;
  Object.defineProperty(accessor.membership, 'membership_id', {
    enumerable: true,
    configurable: true,
    get() {
      getterReads += 1;
      throw Error('must not execute');
    }
  });
  denied(() => deriver().deriveAuthority(accessor), 'E_EVIDENCE_SNAPSHOT');
  assert.equal(getterReads, 0);

  const exotic = signedFixture();
  Object.setPrototypeOf(exotic.membership, {unexpected: true});
  denied(() => deriver().deriveAuthority(exotic), 'E_EVIDENCE_SNAPSHOT');

  const proxyEvidence = signedFixture();
  let proxyTraps = 0;
  proxyEvidence.membership = new Proxy(proxyEvidence.membership, {
    ownKeys() { proxyTraps += 1; throw Error('must not execute'); }
  });
  denied(() => deriver().deriveAuthority(proxyEvidence), 'E_EVIDENCE_SNAPSHOT');
  assert.equal(proxyTraps, 1);

  const cyclic = signedFixture();
  cyclic.membership.loop = cyclic.membership;
  denied(() => deriver().deriveAuthority(cyclic), 'E_EVIDENCE_SNAPSHOT');

  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const unsafe = signedFixture();
    Object.defineProperty(unsafe.membership, key, {value: 'blocked', enumerable: true});
    denied(() => deriver().deriveAuthority(unsafe), 'E_EVIDENCE_SNAPSHOT');
  }

  const symbolic = signedFixture();
  symbolic.membership[Symbol('hidden')] = true;
  denied(() => deriver().deriveAuthority(symbolic), 'E_EVIDENCE_SNAPSHOT');

  for (const value of [1n, () => true]) {
    const invalid = signedFixture();
    invalid.membership.unexpected = value;
    denied(() => deriver().deriveAuthority(invalid), 'E_EVIDENCE_SNAPSHOT');
  }

  denied(() => deriver().deriveAuthority(null), 'E_EVIDENCE_SHAPE');
  const wrongNestedType = signedFixture();
  wrongNestedType.membership = null;
  denied(() => deriver().deriveAuthority(wrongNestedType), 'E_MEMBERSHIP');
});

test('tampered verifier results fail closed without invoking accessors or traps', () => {
  let resultGetterReads = 0;
  const accessorEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      return Object.defineProperties({}, {
        authenticated: {
          enumerable: true,
          get() { resultGetterReads += 1; return true; }
        },
        evidence_digest: {enumerable: true, value: proof.evidence_digest}
      });
    }
  });
  denied(() => accessorEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
  assert.equal(resultGetterReads, 0);

  const proxyEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      return new Proxy({authenticated: true, evidence_digest: proof.evidence_digest}, {});
    }
  });
  denied(() => proxyEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
});

test('verifier reentrancy and verifier-time state updates fail the outer decision', () => {
  let reentrantEngine;
  let nestedCode;
  reentrantEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      try { reentrantEngine.deriveAuthority(signedFixture()); } catch (error) { nestedCode = error.code; }
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  denied(() => reentrantEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
  assert.equal(nestedCode, 'E_REENTRANT_DERIVATION');

  let stateEngine;
  let stateCode;
  stateEngine = createAuthorityDeriver({
    expectedIssuer: 'issuer.synthetic',
    expectedAudience: 'product.identity',
    clock: () => NOW,
    verifyAuthenticatedEvidence(proof) {
      try { stateEngine.requireSessionVersion('person.synthetic-001', 2); } catch (error) { stateCode = error.code; }
      return {authenticated: true, evidence_digest: proof.evidence_digest};
    }
  });
  denied(() => stateEngine.deriveAuthority(signedFixture()), 'E_UNAUTHENTICATED');
  assert.equal(stateCode, 'E_REENTRANT_STATE_UPDATE');
});
