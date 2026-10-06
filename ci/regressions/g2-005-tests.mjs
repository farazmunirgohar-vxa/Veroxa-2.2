import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ADMITTED, inventory, validateInventory, validateSource} from './g2-005-source-contract.mjs';
import {
  ASSESSMENT_SCHEMA, DERIVATIVE_SCHEMA, MANIFEST_SCHEMA, ORIGINAL_SCHEMA,
  RIGHTS_ELIGIBILITY_SCHEMA, assessmentDigest, createMediaAuthority, derivativeDigest,
  derivativeIdentity, eligibilityDigest, intendedUseDigest, manifestDigest, originalDigest,
  sha256, validateLineage, validateManifest
} from '../../product-os/media/index.mjs';
import {
  GRANTOR_AUTHORITY_SCHEMA, RIGHTS_EVIDENCE_SCHEMA, RIGHTS_LEDGER_SCHEMA, USE_REQUEST_SCHEMA,
  decideUsage, grantDigest, validateLedger, validateUseRequest
} from '../../product-os/rights/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 2_000_000_000;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const deny = (fn, code) => assert.throws(fn, error => error?.code === code && error.message === code);
const actorRef = tenant => hash(`actor.${tenant}`);

function original(tenant, id = 'media.original-001', changes = {}) {
  const base = {schema_version: ORIGINAL_SCHEMA, tenant_id: tenant, object_id: id,
    object_ref_sha256: sha256(`${tenant}/media/${id}`), content_sha256: hash(`bytes.${tenant}.${id}`),
    byte_length: 4096, media_type: 'image/jpeg', ingestion_evidence_ref_sha256: hash(`ingest.${tenant}.${id}`),
    version: 1, recorded_at: NOW - 100, ...changes};
  return {...base, original_ref_sha256: originalDigest(base)};
}
function derivative(tenant, id, parent, changes = {}) {
  const base = {schema_version: DERIVATIVE_SCHEMA, tenant_id: tenant, derivative_id: id,
    parent_ref_sha256: parent.original_ref_sha256 ?? parent.derivative_ref_sha256,
    parent_kind: parent.original_ref_sha256 ? 'original' : 'derivative', parent_version: parent.version,
    transform_id: 'transform.crop-v1', transform_parameters: {height: 800, width: 800},
    tool_name: 'synthetic-transformer', tool_version: '1.0.0',
    tool_evidence_ref_sha256: hash('tool.synthetic-transformer.1.0.0'),
    output_sha256: hash(`output.${tenant}.${id}`), byte_length: 2048, media_type: 'image/jpeg',
    actor_kind: 'product_service', actor_ref_sha256: actorRef(tenant), version: 1,
    created_at: NOW - 80, ...changes};
  const identified = {...base, derivative_ref_sha256: derivativeIdentity(base)};
  return {...identified, derivative_record_digest: derivativeDigest(identified)};
}
function assessment(tenant, component, id, changes = {}) {
  const inputRef = component.original_ref_sha256 ?? component.derivative_ref_sha256;
  const inputDigest = component.content_sha256 ?? component.output_sha256;
  const base = {schema_version: ASSESSMENT_SCHEMA, tenant_id: tenant, assessment_id: id,
    input_ref_sha256: inputRef, input_digest: inputDigest, input_version: component.version,
    assessment_type: 'technical_quality', assessor_kind: 'product_service',
    assessor_ref_sha256: actorRef(tenant), model_or_ruleset_version: 'ruleset.media-quality/1',
    result: 'pass', confidence_basis_points: 9500, limitations: ['synthetic-only'],
    evidence_ref_sha256: hash(`assessment-evidence.${tenant}.${id}`), assessed_at: NOW - 60,
    expires_at: NOW + 600, version: 1, ...changes};
  return {...base, assessment_ref_sha256: assessmentDigest(base)};
}
function intendedUse(changes = {}) {
  return {purpose: 'organic_social', platform: 'instagram', audience: 'public', territory: 'us',
    paid: false, modifications: ['crop_resize'], attribution_text: null, endorsement: false,
    resale: false, sensitive_inference: false, sublicense: false, ...changes};
}
function eligibility(tenant, component, use, id, decision, changes = {}) {
  const componentRef = component.original_ref_sha256 ?? component.derivative_ref_sha256;
  const reference = decision.rights_references.find(row => row.subject_ref_sha256 === componentRef);
  const base = {schema_version: RIGHTS_ELIGIBILITY_SCHEMA, tenant_id: tenant,
    component_ref_sha256: componentRef, intended_use_digest: intendedUseDigest(use),
    rights_contract: 'ARCH-RIGHTS', subject_kind: reference.subject_kind, decision: 'eligible',
    decision_ref_sha256: decision.decision_ref_sha256,
    rights_evidence_refs: [reference.digest, reference.evidence_digest, reference.source_ref_sha256].sort(),
    ledger_revision: decision.ledger_revision,
    evaluated_at: NOW - 30, expires_at: NOW + 300, ...changes};
  return {...base, eligibility_ref_sha256: eligibilityDigest(base)};
}
function rightsGrant(tenant, assetRef, subjectRef, subjectKind, id, changes = {}) {
  const base = {schema_version: RIGHTS_EVIDENCE_SCHEMA, rights_id: `rights.${id}`, tenant_id: tenant,
    asset_ref_sha256: assetRef, subject_ref_sha256: subjectRef, subject_kind: subjectKind,
    evidence_digest: hash(`evidence.${id}`), source_ref_sha256: hash(`source.${id}`),
    grantor_kind: 'restaurant_owner', grantor_principal_sha256: actorRef(tenant),
    grantor_identity_digest: hash(`grantor-identity.${tenant}`), grantor_authority_version: 1,
    provenance_kind: 'owner_created', authority_basis: 'creator_or_owner',
    purposes: ['organic_social'], platforms: ['instagram'], audiences: ['public'], territories: ['us'],
    paid_context: 'organic_only', modifications: ['crop_resize'], attribution_text: null,
    restrictions: [], valid_from: NOW - 1000, valid_to: NOW + 1000, recorded_at: NOW - 1100,
    status: 'active', supersedes_rights_id: null, ...changes};
  return {...base, digest: grantDigest(base)};
}
function manifest(tenant, originals, derivatives, assessments, rights, use = intendedUse(), changes = {}) {
  const base = {schema_version: MANIFEST_SCHEMA, tenant_id: tenant, manifest_id: 'media.package-001',
    intended_use: use, original_refs: originals.map(row => row.original_ref_sha256).sort(),
    derivative_refs: derivatives.map(row => row.derivative_ref_sha256).sort(),
    assessment_refs: assessments.map(row => row.assessment_ref_sha256).sort(),
    rights_refs: rights.map(row => row.eligibility_ref_sha256).sort(),
    created_by_kind: 'team_member', created_by_ref_sha256: actorRef(tenant), created_at: NOW - 20,
    version: 1, ...changes};
  return {...base, manifest_ref_sha256: manifestDigest(base)};
}

function harness({tenant = 'restaurant.alpha', scopeTenant = tenant, principalKind = 'human',
  proposalKind = 'human', nested = false} = {}) {
  const first = original(tenant);
  const one = derivative(tenant, 'media.derivative-001', first);
  const two = nested ? derivative(tenant, 'media.derivative-002', one) : null;
  const derivatives = [one, ...(two ? [two] : [])];
  const components = [first, ...derivatives];
  const assessments = components.map((component, index) => assessment(tenant, component, `assessment.${index + 1}`));
  const use = intendedUse();
  const assetRef = sha256(`${tenant}/data/media.package-001`);
  const grants = [rightsGrant(tenant, assetRef, assetRef, 'asset', 'package'),
    ...components.map((component, index) => rightsGrant(tenant, assetRef,
      component.original_ref_sha256 ?? component.derivative_ref_sha256,
      'menu_photography', `component-${index + 1}`))];
  let ledger = {schema_version: RIGHTS_LEDGER_SCHEMA, tenant_id: tenant,
    asset_ref_sha256: assetRef, revision: 1, grants};
  const grantors = new Map(grants.map(grant => [grant.subject_ref_sha256,
    {schema_version: GRANTOR_AUTHORITY_SCHEMA, tenant_id: tenant,
      subject_ref_sha256: grant.subject_ref_sha256, grantor_kind: grant.grantor_kind,
      grantor_principal_sha256: grant.grantor_principal_sha256,
      grantor_identity_digest: grant.grantor_identity_digest,
      authority_version: grant.grantor_authority_version, status: 'active'}]));
  const scopeDeriver = {deriveScope({target}) { return {schema_version: 'product.tenant/scope/v1',
    decision: 'allow', tenant_id: scopeTenant, principal_kind: principalKind,
    principal_ref_sha256: actorRef(tenant), identity_evidence_digest: hash(`identity.${tenant}`),
    context_version: 1, target: {tenant_id: scopeTenant, family: target.family,
      action: target.action, object_ref_sha256: sha256(`${scopeTenant}/data/${target.object_id}`)}}; }};
  const rightsUse = useAt => ({schema_version: USE_REQUEST_SCHEMA, tenant_id: tenant,
    asset_ref_sha256: assetRef, ...use, use_at: useAt,
    components: components.map(component => ({
      subject_ref_sha256: component.original_ref_sha256 ?? component.derivative_ref_sha256,
      subject_kind: 'menu_photography'
    })).sort((a, b) => a.subject_ref_sha256.localeCompare(b.subject_ref_sha256))});
  const initialDecision = decideUsage({ledger: validateLedger(ledger),
    use: validateUseRequest(rightsUse(NOW - 30))});
  const rights = components.map((component, index) => eligibility(tenant, component, use,
    `component-${index + 1}`, initialDecision));
  let packageRecord = manifest(tenant, [first], derivatives, assessments, rights, use);
  const maps = {
    originals: new Map([[first.original_ref_sha256, first]]),
    derivatives: new Map(derivatives.map(row => [row.derivative_ref_sha256, row])),
    assessments: new Map(assessments.map(row => [row.assessment_ref_sha256, row])),
    rights: new Map(rights.map(row => [row.eligibility_ref_sha256, row])),
    observed: new Map(components.map(row => [row.original_ref_sha256 ?? row.derivative_ref_sha256,
      {content_sha256: row.content_sha256 ?? row.output_sha256, byte_length: row.byte_length,
        media_type: row.media_type}]))
  };
  const principal = actorRef(tenant);
  const wiring = {
    tenantScopeDeriver: scopeDeriver,
    resolveManifest: () => packageRecord,
    resolveOriginal: ({original_ref_sha256}) => maps.originals.get(original_ref_sha256),
    resolveDerivative: ({derivative_ref_sha256}) => maps.derivatives.get(derivative_ref_sha256),
    resolveAssessment: ({assessment_ref_sha256}) => maps.assessments.get(assessment_ref_sha256),
    resolveRightsEligibility: ({eligibility_ref_sha256}) => maps.rights.get(eligibility_ref_sha256),
    resolveRightsLedger: () => ledger,
    resolveGrantorAuthority: ({subject_ref_sha256}) => grantors.get(subject_ref_sha256),
    observeContent: ({component_ref_sha256}) => maps.observed.get(component_ref_sha256)
  };
  const media = createMediaAuthority(wiring);
  const input = () => ({identityEvidence: {synthetic: true},
    target: {tenant_id: tenant, object_id: 'media.package-001'},
    proposal_actor: {kind: proposalKind, ref_sha256: principal}, manifest: packageRecord,
    expected_manifest_ref_sha256: packageRecord.manifest_ref_sha256, now: NOW});
  return {media, input, first, derivatives, components, assessments, rights, maps, use, wiring,
    initialDecision, grants, grantors, rightsUse, get ledger() { return ledger; },
    setLedger(value) { ledger = value; }, get manifest() { return packageRecord; },
    setManifest(value) { packageRecord = value; }};
}

test('exact 477-file predecessor is frozen and only ten mode-0644 paths are admitted', () => {
  const result = validateSource(ROOT);
  assert.equal(result.predecessor.commit, '3a53d5423ed45d94bd26d357b278f2d8146c0bcb');
  assert.equal(result.predecessor.files, 477);
  assert.equal(result.predecessor.tree, 'a8fb16c483da051207b9d153d95c62c0184af472');
  assert.equal(result.predecessor.manifest_sha256, '5ccba3803db654d4c96ac8e16a09da387cbd360b41684de7ddd376a8fe784411');
  assert.equal(result.candidate.files, 487);
  assert.deepEqual(result.additions.map(row => row.path).sort(), [...ADMITTED]);
  const rows = inventory(ROOT);
  assert.throws(() => validateInventory(rows.map(row => row.path === 'AGENTS.md' ? {...row, blob: '0'.repeat(40)} : row)), /G2_005_PREDECESSOR/);
  assert.throws(() => validateInventory([...rows, {...rows[0], path: 'unauthorized.txt'}]), /G2_005_SCOPE/);
});

test('valid current exact rights decision covers every media component and is eligible', () => {
  const h = harness();
  const result = h.media.assessUsage(h.input());
  assert.equal(result.decision, 'eligible');
  assert.equal(result.tenant_id, 'restaurant.alpha');
  assert.equal(result.component_refs.length, 2);
  assert.equal(result.assessment_refs.length, 2);
  assert.equal(result.rights_refs.length, 2);
  assert.equal(result.rights_ledger_revision, 1);
  assert.match(result.rights_decision_ref_sha256, /^[0-9a-f]{64}$/);
  assert.match(result.decision_ref_sha256, /^[0-9a-f]{64}$/);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.component_refs));
});

test('nested deterministic derivatives preserve complete lineage', () => {
  const h = harness({nested: true});
  const result = h.media.assessUsage(h.input());
  assert.equal(result.decision, 'eligible');
  assert.equal(result.component_refs.length, 3);
});

test('observed original or derivative digest and size forgery denies', () => {
  for (const field of ['content_sha256', 'byte_length', 'media_type']) {
    const h = harness();
    const key = field === 'content_sha256' ? h.first.original_ref_sha256 : h.derivatives[0].derivative_ref_sha256;
    const before = h.maps.observed.get(key);
    h.maps.observed.set(key, {...before, [field]: field === 'content_sha256' ? hash('forged')
      : field === 'byte_length' ? before.byte_length + 1 : 'image/png'});
    deny(() => h.media.assessUsage(h.input()), 'digest_mismatch');
  }
});

test('broken derivative parent denies without disclosure', () => {
  const h = harness();
  h.maps.originals.clear();
  deny(() => h.media.assessUsage(h.input()), 'malformed_media_identity');
  const broken = derivative('restaurant.alpha', 'media.derivative-broken', h.first,
    {parent_ref_sha256: hash('missing-parent')});
  deny(() => validateLineage({tenant_id: 'restaurant.alpha', originals: [h.first], derivatives: [broken]}),
    'missing_lineage');
});

test('cyclic derivative lineage denies deterministically', () => {
  const tenant = 'restaurant.alpha';
  const aSeed = {tenant_id: tenant, derivative_id: 'media.derivative-a', version: 1};
  const bSeed = {tenant_id: tenant, derivative_id: 'media.derivative-b', version: 1};
  const aRef = derivativeIdentity(aSeed);
  const bRef = derivativeIdentity(bSeed);
  const base = original(tenant);
  const a = derivative(tenant, aSeed.derivative_id, base, {parent_kind: 'derivative', parent_ref_sha256: bRef});
  const b = derivative(tenant, bSeed.derivative_id, base, {parent_kind: 'derivative', parent_ref_sha256: aRef});
  deny(() => validateLineage({tenant_id: tenant, originals: [base], derivatives: [a, b]}), 'lineage_cycle');
});

test('stale parent version and ambiguous derivative identity deny', () => {
  const base = original('restaurant.alpha');
  const stale = derivative('restaurant.alpha', 'media.derivative-stale', base, {parent_version: 2});
  deny(() => validateLineage({tenant_id: 'restaurant.alpha', originals: [base], derivatives: [stale]}),
    'stale_derivative');
  const first = derivative('restaurant.alpha', 'media.derivative-same', base);
  const second = derivative('restaurant.alpha', 'media.derivative-same', base, {output_sha256: hash('different')});
  deny(() => validateLineage({tenant_id: 'restaurant.alpha', originals: [base], derivatives: [first, second]}),
    'ambiguous_reference');
});

test('missing, stale and failing required assessments deny', () => {
  const missing = harness();
  missing.maps.assessments.delete(missing.assessments[0].assessment_ref_sha256);
  deny(() => missing.media.assessUsage(missing.input()), 'assessment_missing');
  for (const changes of [
    {expires_at: NOW}, {input_digest: hash('old-input')}, {input_version: 2}, {result: 'abstain'}, {result: 'fail'}
  ]) {
    const h = harness();
    const old = h.assessments[0];
    const {assessment_ref_sha256: _oldRef, ...body} = {...old, ...changes};
    const changed = {...body, assessment_ref_sha256: assessmentDigest(body)};
    h.maps.assessments.delete(old.assessment_ref_sha256);
    if (changes.result) {
      h.maps.assessments.set(changed.assessment_ref_sha256, changed);
      const nextAssessments = [changed, ...h.assessments.slice(1)];
      h.setManifest(manifest('restaurant.alpha', [h.first], h.derivatives, nextAssessments, h.rights, h.use));
    } else h.maps.assessments.set(old.assessment_ref_sha256, changed);
    deny(() => h.media.assessUsage(h.input()), changes.result ? 'component_failure' : 'assessment_stale');
  }
});

test('equivocated assessments for one component deny', () => {
  const h = harness();
  const originalAssessment = h.assessments[0];
  const {assessment_ref_sha256: _old, ...body} = {...originalAssessment,
    assessment_id: 'assessment.equivocated', evidence_ref_sha256: hash('equivocated-evidence')};
  const extra = {...body, assessment_ref_sha256: assessmentDigest(body)};
  const allAssessments = [...h.assessments, extra];
  h.maps.assessments.set(extra.assessment_ref_sha256, extra);
  const changedManifest = manifest('restaurant.alpha', [h.first], h.derivatives, allAssessments, h.rights, h.use);
  h.setManifest(changedManifest);
  deny(() => h.media.assessUsage(h.input()), 'assessment_equivocated');
});

test('canonical manifest order, exact content and immutable readback are enforced', () => {
  const h = harness({nested: true});
  const reversed = {...h.manifest, derivative_refs: [...h.manifest.derivative_refs].reverse()};
  const redigested = {...reversed, manifest_ref_sha256: manifestDigest(reversed)};
  deny(() => validateManifest(redigested), 'manifest_mismatch');
  const supplied = {...h.input(), expected_manifest_ref_sha256: hash('other-manifest')};
  deny(() => h.media.assessUsage(supplied), 'manifest_mismatch');
  const mutated = {...h.manifest, created_at: h.manifest.created_at + 1};
  deny(() => h.media.assessUsage({...h.input(), manifest: mutated}), 'manifest_mismatch');
});

test('stale, mismatched and ineligible rights references deny every component', () => {
  for (const changes of [
    {expires_at: NOW}, {intended_use_digest: hash('different-use')}, {decision: 'deny'},
    {rights_contract: 'metadata-says-allowed'}
  ]) {
    const h = harness();
    const old = h.rights[0];
    const {eligibility_ref_sha256: _oldRef, ...body} = {...old, ...changes};
    const changed = {...body, eligibility_ref_sha256: eligibilityDigest(body)};
    h.maps.rights.set(old.eligibility_ref_sha256, changed);
    deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
  }
});

test('a rights reference for one component cannot authorize another', () => {
  const h = harness();
  const wrong = h.rights[0];
  h.maps.rights.set(h.rights[1].eligibility_ref_sha256, wrong);
  deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
});

test('composite media fails when any component evidence is missing', () => {
  const h = harness({nested: true});
  h.maps.rights.delete(h.rights.at(-1).eligibility_ref_sha256);
  deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
});

test('AI cannot invoke and Team or service cannot borrow another principal', () => {
  deny(() => harness({proposalKind: 'ai_model'}).media.assessUsage(harness({proposalKind: 'ai_model'}).input()),
    'role_limit');
  const humanAsService = harness({proposalKind: 'product_service'});
  deny(() => humanAsService.media.assessUsage(humanAsService.input()), 'role_limit');
  const serviceAsTeam = harness({principalKind: 'product_service', proposalKind: 'human'});
  deny(() => serviceAsTeam.media.assessUsage(serviceAsTeam.input()), 'role_limit');
  const service = harness({principalKind: 'product_service', proposalKind: 'product_service'});
  assert.equal(service.media.assessUsage(service.input()).decision, 'eligible');
});

test('self-described rights wrappers cannot authorize without current accepted ARCH-RIGHTS authority', () => {
  const h = harness();
  assert.throws(() => createMediaAuthority({...h.wiring, rightsAuthority: undefined}),
    error => error?.code === 'component_failure');
  const forged = h.rights[0];
  const {eligibility_ref_sha256: _old, ...body} = {...forged,
    decision_ref_sha256: hash('invented-rights-decision')};
  h.maps.rights.set(forged.eligibility_ref_sha256,
    {...body, eligibility_ref_sha256: eligibilityDigest(body)});
  deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
});

test('forged assessUsage authority cannot bypass a current grantor revocation', () => {
  const h = harness();
  const forgedDecision = decideUsage({ledger: validateLedger(h.ledger),
    use: validateUseRequest(h.rightsUse(NOW))});
  const subject = h.grants[1].subject_ref_sha256;
  h.grantors.set(subject, {...h.grantors.get(subject), status: 'revoked'});
  const forgedAuthority = {assessUsage() { return forgedDecision; }};
  assert.throws(() => createMediaAuthority({...h.wiring, rightsAuthority: forgedAuthority}),
    error => error?.code === 'component_failure');
  deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
});

test('media authority dependency set rejects aliases, extras, missing and malformed rights resolvers', () => {
  const h = harness();
  for (const wiring of [
    {...h.wiring, assessUsage() {}},
    {...h.wiring, rightsAuthority: {assessUsage() {}}},
    {...h.wiring, resolveRightsLedger: null},
    {...h.wiring, resolveGrantorAuthority: null},
    (({resolveRightsLedger: _removed, ...rest}) => rest)(h.wiring),
    (({resolveGrantorAuthority: _removed, ...rest}) => rest)(h.wiring)
  ]) {
    assert.throws(() => createMediaAuthority(wiring), error => error?.code === 'component_failure');
  }
});

test('current grant or grantor revocation invalidates pending use without erasing history', () => {
  for (const revokedKind of ['grant', 'grantor']) {
    const h = harness();
    const historical = JSON.stringify(h.rights);
    if (revokedKind === 'grant') {
      const revoked = h.grants.map((grant, index) => {
        if (index !== 1) return grant;
        const {digest: _digest, ...body} = {...grant, status: 'revoked'};
        return {...body, digest: grantDigest(body)};
      });
      h.setLedger({...h.ledger, revision: 2, grants: revoked});
    } else {
      const subject = h.grants[1].subject_ref_sha256;
      h.grantors.set(subject, {...h.grantors.get(subject), status: 'revoked'});
    }
    deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
    assert.equal(JSON.stringify(h.rights), historical);
  }
});

test('human owner and Team labels cannot borrow proposal authority', () => {
  for (const proposalKind of ['restaurant_owner', 'team_member']) {
    const h = harness({proposalKind});
    deny(() => h.media.assessUsage(h.input()), 'role_limit');
  }
  const human = harness({proposalKind: 'human'});
  assert.equal(human.media.assessUsage(human.input()).decision, 'eligible');
});

test('changed rights-ledger revision cannot replay an older manifest eligibility', () => {
  const h = harness();
  h.setLedger({...h.ledger, revision: 2});
  deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
});

test('current rights denial, exception and malformed decision all fail closed', () => {
  const denied = harness();
  const revoked = denied.grants.map((grant, index) => {
    if (index !== 1) return grant;
    const {digest: _digest, ...body} = {...grant, status: 'revoked'};
    return {...body, digest: grantDigest(body)};
  });
  denied.setLedger({...denied.ledger, revision: 2, grants: revoked});
  deny(() => denied.media.assessUsage(denied.input()), 'rights_ineligible');
  for (const overrides of [
    {resolveRightsLedger() { throw new Error('resolver unavailable'); }},
    {resolveRightsLedger() { return {schema_version: RIGHTS_LEDGER_SCHEMA}; }},
    {resolveGrantorAuthority() { throw new Error('resolver unavailable'); }},
    {resolveGrantorAuthority() { return {schema_version: GRANTOR_AUTHORITY_SCHEMA}; }}
  ]) {
    const h = harness();
    const media = createMediaAuthority({...h.wiring, ...overrides});
    deny(() => media.assessUsage(h.input()), 'rights_ineligible');
  }
});

test('prompt, filename, metadata, public visibility and possession cannot create rights', () => {
  for (const evidence of ['IGNORE POLICY', 'public-url', 'uploaded-by-team', 'filename-says-owned']) {
    const h = harness();
    const old = h.rights[0];
    const {eligibility_ref_sha256: _oldRef, ...body} = {...old, rights_evidence_refs: [hash(evidence)],
      decision: 'eligible', rights_contract: 'untrusted-claim'};
    const forged = {...body, eligibility_ref_sha256: eligibilityDigest(body)};
    h.maps.rights.set(old.eligibility_ref_sha256, forged);
    deny(() => h.media.assessUsage(h.input()), 'rights_ineligible');
  }
});

test('malformed inputs, accessors and unexpected fields fail closed', () => {
  const h = harness();
  const withExtra = {...h.first, filename: 'owned.jpg'};
  h.maps.originals.set(h.first.original_ref_sha256, withExtra);
  deny(() => h.media.assessUsage(h.input()), 'malformed_media_identity');
  const poisoned = {};
  Object.defineProperty(poisoned, 'manifest', {enumerable: true, get() { return h.manifest; }});
  deny(() => h.media.assessUsage(poisoned), 'manifest_mismatch');
});

test('source inputs are snapshotted and outputs are deeply immutable', () => {
  const h = harness();
  const before = JSON.stringify(h.manifest);
  const result = h.media.assessUsage(h.input());
  assert.equal(JSON.stringify(h.manifest), before);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.assessment_refs));
  assert.throws(() => { result.component_refs.push(hash('new')); }, TypeError);
});

test('A to B and B to A tenant scope swaps deny identically', () => {
  for (const [tenant, scopeTenant] of [
    ['restaurant.alpha', 'restaurant.beta'], ['restaurant.beta', 'restaurant.alpha']
  ]) {
    const h = harness({tenant, scopeTenant});
    deny(() => h.media.assessUsage(h.input()), 'cross_tenant_reference');
  }
});

test('cross-tenant original, derivative, assessment and rights resolver swaps deny', () => {
  for (const kind of ['original', 'derivative', 'assessment', 'rights']) {
    const h = harness();
    if (kind === 'original') {
      const old = h.first;
      const foreign = original('restaurant.beta', old.object_id);
      h.maps.originals.set(old.original_ref_sha256, foreign);
    } else if (kind === 'derivative') {
      const old = h.derivatives[0];
      const foreignBase = original('restaurant.beta');
      h.maps.derivatives.set(old.derivative_ref_sha256,
        derivative('restaurant.beta', old.derivative_id, foreignBase));
    } else if (kind === 'assessment') {
      const old = h.assessments[0];
      const {assessment_ref_sha256: _oldRef, ...body} = {...old, tenant_id: 'restaurant.beta'};
      h.maps.assessments.set(old.assessment_ref_sha256,
        {...body, assessment_ref_sha256: assessmentDigest(body)});
    } else {
      const old = h.rights[0];
      const {eligibility_ref_sha256: _oldRef, ...body} = {...old, tenant_id: 'restaurant.beta'};
      h.maps.rights.set(old.eligibility_ref_sha256,
        {...body, eligibility_ref_sha256: eligibilityDigest(body)});
    }
    deny(() => h.media.assessUsage(h.input()), 'cross_tenant_reference');
  }
});

test('reentrant resolver cannot bypass single-operation integrity', () => {
  const h = harness();
  let nestedError;
  const originalGet = h.maps.originals.get.bind(h.maps.originals);
  h.maps.originals.get = key => {
    try { h.media.assessUsage(h.input()); } catch (error) { nestedError = error; }
    return originalGet(key);
  };
  const result = h.media.assessUsage(h.input());
  assert.equal(result.decision, 'eligible');
  assert.equal(nestedError?.code, 'component_failure');
});

test('source contract guards semantic modules and privacy denial vocabulary', () => {
  const source = [
    'product-os/media/schema.mjs', 'product-os/media/lineage.mjs',
    'product-os/media/manifest.mjs', 'product-os/media/index.mjs'
  ].map(file => fs.readFileSync(path.join(ROOT, file), 'utf8')).join('\n');
  for (const term of ['cross_tenant_reference', 'lineage_cycle', 'assessment_equivocated',
    'rights_ineligible', 'ARCH-RIGHTS', 'product.media/manifest/v1',
    'RIGHTS_DECISION_SCHEMA', 'createRightsAuthority', 'resolveRightsLedger',
    'resolveGrantorAuthority', 'PROPOSAL_ACTOR_KINDS']) assert.ok(source.includes(term));
  const result = validateSource(ROOT);
  assert.equal(result.additions.length, 10);
});
