// Pure draft constraints only. See ONBOARDING-REUSE-PROVENANCE.json.
// The same factory is embedded in the page: no independent browser validator.
export function createDraftTools() {
  const SCHEMA = 'veroxa.synthetic-owner-draft/v1';
  const CATEGORIES = Object.freeze(['ingredients', 'prices', 'hours', 'offers', 'halal_status',
    'cuisine', 'ownership', 'popularity', 'freshness', 'health', 'availability']);
  const PRIORITIES = Object.freeze(['lunch', 'dinner', 'weekend', 'weekday', 'catering']);
  const MAX_FACTS = 8, MAX_STORAGE = 16000;
  const fail = message => { throw new Error(message); };
  function exact(value, keys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail('Invalid draft object.');
    const actual = Reflect.ownKeys(value);
    if (actual.length !== keys.length || actual.some(key => !keys.includes(key))) fail('Unexpected draft fields.');
    for (const key of keys) {
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) fail('Invalid draft field.');
    }
  }
  function text(value, max, label) {
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/u.test(value))
      fail(label + ' must be bounded, single-line text.');
    return value;
  }
  function date(value) {
    if (value === '') return value;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Use YYYY-MM-DD dates.');
    const stamp = Date.parse(value + 'T00:00:00.000Z');
    if (!Number.isSafeInteger(stamp) || stamp <= 0 || new Date(stamp).toISOString().slice(0, 10) !== value)
      fail('Use real calendar dates after 1970-01-01.');
    return value;
  }
  function validateFact(value) {
    exact(value, ['category', 'wording', 'valid_from', 'valid_to', 'source_note', 'status']);
    if (value.category !== '' && !CATEGORIES.includes(value.category)) fail('Choose a listed fact category.');
    if (value.status !== 'UNCONFIRMED') fail('Draft facts must remain unconfirmed.');
    const result = {category: value.category, wording: text(value.wording, 128, 'Exact wording'),
      valid_from: date(value.valid_from), valid_to: date(value.valid_to),
      source_note: text(value.source_note, 128, 'Source note'), status: 'UNCONFIRMED'};
    if (result.valid_from && result.valid_to && result.valid_to <= result.valid_from)
      fail('The end date must be later than the start date.');
    return result;
  }
  function validateDraft(value) {
    exact(value, ['schema_version', 'restaurant_label', 'priority', 'facts']);
    if (value.schema_version !== SCHEMA) fail('Unsupported draft version.');
    if (value.priority !== '' && !PRIORITIES.includes(value.priority)) fail('Choose one listed priority.');
    if (!Array.isArray(value.facts) || value.facts.length > MAX_FACTS
      || Reflect.ownKeys(value.facts).length !== value.facts.length + 1) fail('Use at most eight fact proposals.');
    const facts = [];
    for (let i = 0; i < value.facts.length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(value.facts, String(i));
      if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) fail('Invalid fact list.');
      facts.push(validateFact(descriptor.value));
    }
    return {schema_version: SCHEMA, restaurant_label: text(value.restaurant_label, 80, 'Restaurant label'),
      priority: value.priority, facts};
  }
  const emptyFact = () => ({category: '', wording: '', valid_from: '', valid_to: '', source_note: '', status: 'UNCONFIRMED'});
  const emptyDraft = () => ({schema_version: SCHEMA, restaurant_label: '', priority: '', facts: []});
  function completeness(value) {
    let draft;
    try { draft = validateDraft(value); } catch (error) { return {complete: false, missing: [error.message]}; }
    const missing = [];
    if (!draft.restaurant_label.trim()) missing.push('Add a synthetic restaurant label.');
    if (!draft.priority) missing.push('Choose one priority.');
    if (!draft.facts.length) missing.push('Add at least one fact proposal.');
    draft.facts.forEach((fact, i) => {
      for (const [key, label] of [['category', 'category'], ['wording', 'exact wording'], ['valid_from', 'start date'], ['valid_to', 'end date']])
        if (!fact[key].trim()) missing.push('Fact ' + (i + 1) + ': add ' + label + '.');
    });
    return {complete: missing.length === 0, missing};
  }
  function ownerRef(value) {
    if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) fail('Missing server owner reference.');
    return value;
  }
  const storageKey = owner => 'veroxa.owner-onboarding:' + SCHEMA + ':' + ownerRef(owner);
  function encode(owner, draft) {
    const value = JSON.stringify({schema_version: SCHEMA, owner_ref: ownerRef(owner), draft: validateDraft(draft)});
    if (value.length > MAX_STORAGE) fail('Draft storage limit exceeded.');
    return value;
  }
  function decode(owner, raw) {
    ownerRef(owner);
    if (typeof raw !== 'string' || raw.length > MAX_STORAGE) fail('Invalid stored draft.');
    const value = JSON.parse(raw);
    exact(value, ['schema_version', 'owner_ref', 'draft']);
    if (value.schema_version !== SCHEMA || value.owner_ref !== owner) fail('Stored draft does not match this owner or version.');
    return validateDraft(value.draft);
  }
  return Object.freeze({SCHEMA, CATEGORIES, PRIORITIES, MAX_FACTS, MAX_STORAGE,
    emptyFact, emptyDraft, validateFact, validateDraft, completeness, storageKey, encode, decode});
}
export const draftTools = createDraftTools();
