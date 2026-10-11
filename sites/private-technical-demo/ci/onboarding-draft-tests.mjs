import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {draftTools as tools} from '../worker/onboarding-draft.mjs';
import {CATEGORIES, validateClaim, validateEvidence} from './baseline/product-os/truth/schema.mjs';
import {decideClaim} from './baseline/product-os/truth/claims.mjs';

const owner = 'a'.repeat(64);
const fact = () => ({category: 'hours', wording: 'Synthetic cafe opens for a demonstration.', valid_from: '2026-10-11', valid_to: '2026-10-12', source_note: '', status: 'UNCONFIRMED'});
const draft = () => ({...tools.emptyDraft(), restaurant_label: 'Synthetic cafe', priority: 'lunch', facts: [fact()]});

test('blank and partial drafts remain incomplete without inventing facts', () => {
  assert.deepEqual(tools.emptyDraft(), {schema_version: tools.SCHEMA, restaurant_label: '', priority: '', facts: []});
  assert.equal(tools.completeness(tools.emptyDraft()).missing.length, 3);
  const partial = {...tools.emptyDraft(), facts: [tools.emptyFact()]};
  assert.equal(tools.completeness(partial).missing.length, 6);
  assert.deepEqual(tools.validateDraft(partial), partial);
});
test('complete is only bounded fields: facts stay unconfirmed and exact wording is preserved', () => {
  const value = draft(); value.facts[0].wording = '  Synthetic exact wording  ';
  assert.deepEqual(tools.completeness(value), {complete: true, missing: []});
  assert.equal(tools.decode(owner, tools.encode(owner, value)).facts[0].wording, '  Synthetic exact wording  ');
  assert.equal(value.facts[0].status, 'UNCONFIRMED');
});
test('the five owner priorities permit only one selected scalar', () => {
  assert.deepEqual(tools.PRIORITIES, ['lunch', 'dinner', 'weekend', 'weekday', 'catering']);
  for (const priority of tools.PRIORITIES) assert.equal(tools.completeness({...draft(), priority}).complete, true);
  for (const priority of [['lunch', 'dinner'], 'weekdays', 'social', null]) assert.throws(() => tools.validateDraft({...draft(), priority}));
});
test('categories and complete claim constraints reuse the pinned donor meaning', () => {
  assert.deepEqual(tools.CATEGORIES, CATEGORIES);
  for (const category of CATEGORIES) {
    const proposal = tools.validateFact({...fact(), category});
    const claim = validateClaim({schema_version: 'product.truth/claim/v1', category, wording: proposal.wording,
      valid_from: Date.parse(proposal.valid_from + 'T00:00:00Z') / 1000,
      valid_to: Date.parse(proposal.valid_to + 'T00:00:00Z') / 1000});
    assert.equal(claim.wording, proposal.wording);
    assert.equal(decideClaim({scope: {}, claim, ledger: {records: []}, now: claim.valid_from}).reason, 'unsupported');
    assert.throws(() => validateEvidence(proposal));
  }
});
for (const category of ['dish', 'location', 'confirmed', null, {}, ['hours']]) test('invalid category rejected: ' + JSON.stringify(category), () => {
  assert.throws(() => tools.validateFact({...fact(), category}));
});
for (const [field, value] of [['wording', 'x'.repeat(129)], ['source_note', 'x'.repeat(129)], ['wording', 'bad\ntext'],
  ['wording', 'bad\u0000text'], ['source_note', 'bad\u007ftext'], ['wording', null], ['status', 'VERIFIED'], ['status', 'owner_confirmed']])
  test('invalid fact field safely rejected: ' + field + ' ' + JSON.stringify(value).slice(0, 35), () => {
    assert.throws(() => tools.validateFact({...fact(), [field]: value}));
  });
for (const [from, to] of [['2026-02-30', '2026-03-02'], ['2026-2-03', '2026-03-01'], ['1970-01-01', '2026-10-12'],
  ['2026-10-11', '2026-10-11'], ['2026-10-12', '2026-10-11'], ['2026-10-11', 'no date'],
  ['2026-10-11T00:00Z', '2026-10-12'], [null, '2026-10-12']]) test('malformed or reversed dates rejected: ' + from + ' / ' + to, () => {
    assert.throws(() => tools.validateFact({...fact(), valid_from: from, valid_to: to}));
  });
test('leap dates and partial dates follow strict UTC interval semantics', () => {
  assert.equal(tools.validateFact({...fact(), valid_from: '2028-02-29', valid_to: '2028-03-01'}).valid_from, '2028-02-29');
  assert.throws(() => tools.validateFact({...fact(), valid_from: '2027-02-29'}));
  const partial = {...draft(), facts: [{...fact(), valid_to: ''}]};
  assert.deepEqual(tools.completeness(partial).missing, ['Fact 1: add end date.']);
});
test('whitespace-only wording and label cannot complete a draft', () => {
  const value = draft(); value.restaurant_label = ' '; value.facts[0].wording = ' ';
  assert.equal(tools.completeness(value).complete, false);
});
test('source note remains supplied inert text and cannot promote status', () => {
  const value = draft(); value.facts[0].source_note = 'https://example.invalid/owner-confirmed';
  const copy = tools.decode(owner, tools.encode(owner, value));
  assert.equal(copy.facts[0].status, 'UNCONFIRMED');
  assert.throws(() => tools.validateFact({...fact(), verified_at: 123}));
});
test('strict shapes reject unknown keys, accessors, symbols and sparse or extra-property arrays', () => {
  for (const value of [{...draft(), tenant_id: 'fake'}, {...draft(), __extra: true}, {...draft(), schema_version: 'v0'}]) assert.throws(() => tools.validateDraft(value));
  let invoked = 0; const getter = draft(); Object.defineProperty(getter, 'restaurant_label', {get() { invoked++; return 'x'; }, enumerable: true});
  assert.throws(() => tools.validateDraft(getter)); assert.equal(invoked, 0);
  const symbol = draft(); symbol[Symbol('extra')] = 1; assert.throws(() => tools.validateDraft(symbol));
  const sparse = draft(); sparse.facts = new Array(1); assert.throws(() => tools.validateDraft(sparse));
  const extra = draft(); extra.facts.foo = true; assert.throws(() => tools.validateDraft(extra));
  assert.throws(() => tools.validateDraft({...draft(), restaurant_label: 'x'.repeat(81)}));
});
test('fact proposal count is bounded and copies do not alias the input', () => {
  const value = draft(); value.facts = Array.from({length: 8}, fact);
  const copy = tools.validateDraft(value); copy.facts[0].wording = 'Changed';
  assert.notEqual(value.facts[0].wording, copy.facts[0].wording);
  value.facts.push(fact()); assert.throws(() => tools.validateDraft(value));
});
test('storage is owner and schema scoped, including copied or tampered envelopes', () => {
  const raw = tools.encode(owner, draft()), other = 'b'.repeat(64);
  assert.notEqual(tools.storageKey(owner), tools.storageKey(other));
  assert.ok(tools.storageKey(owner).includes(tools.SCHEMA));
  assert.throws(() => tools.decode(other, raw));
  for (const raw of ['broken', 'null', '{}', 'x'.repeat(tools.MAX_STORAGE + 1),
    JSON.stringify({...JSON.parse(tools.encode(owner, draft())), unknown: true}),
    tools.encode(owner, draft()).replace(tools.SCHEMA, 'old-version')]) assert.throws(() => tools.decode(owner, raw));
  assert.throws(() => tools.storageKey('client-controlled-owner'));
});
test('provenance matches exact unchanged donor bytes', () => {
  const provenance = JSON.parse(readFileSync(new URL('../ONBOARDING-REUSE-PROVENANCE.json', import.meta.url)));
  for (const item of provenance.donors) {
    const bytes = readFileSync(new URL('../' + item.path, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256, item.path);
    assert.equal(createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex'), item.git_blob, item.path);
  }
});
