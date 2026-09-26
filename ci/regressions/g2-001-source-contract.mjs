import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';

export const ADMITTED_PATHS = Object.freeze([
  'docs/contracts/ARCH-IDENTITY.md',
  'docs/tasks/G2-001.json',
  'product-os/identity/authority.mjs',
  'product-os/identity/schema.mjs',
  'product-os/identity/index.mjs',
  'product-os/identity/README.md',
  'ci/regressions/g2-001-source-contract.mjs',
  'ci/regressions/g2-001-tests.mjs',
  'scripts/validate-g2-001.mjs'
].sort());

export const PREDECESSOR = Object.freeze({
  files: 412,
  bytes: 8842080,
  manifest_sha256: '83c07982f53ee923d6b2d10ad01eea47f16a8f4f76614fdeb7ceddbc6ce3a845',
  identity_sha256: 'ad66acfa96388f08abfde98d144101ac9a7ecfdad41a20c378b60aed421ff507'
});

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const gitBlob = value => crypto.createHash('sha1').update(`blob ${value.length}\0`).update(value).digest('hex');

export function inventory(root) {
  const rows = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      const relative = path.relative(root, full).split(path.sep).join('/');
      if (entry.isSymbolicLink()) throw Error(`G2_SCOPE_SYMLINK:${relative}`);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const content = fs.readFileSync(full);
        rows.push({
          path: relative,
          mode: (fs.statSync(full).mode & 0o777).toString(8).padStart(3, '0'),
          bytes: content.length,
          sha256: sha256(content),
          git_blob: gitBlob(content)
        });
      } else throw Error(`G2_SCOPE_ENTRY:${relative}`);
    }
  };
  visit(root);
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}

export const summarize = rows => ({
  files: rows.length,
  bytes: rows.reduce((total, row) => total + row.bytes, 0),
  manifest_sha256: sha256(rows.map(row => `${row.sha256}  ./${row.path}\n`).join('')),
  identity_sha256: sha256(rows.map(row => `${row.mode} ${row.bytes} ${row.sha256}  ./${row.path}\n`).join(''))
});

const equalSummary = (actual, expected) => Object.keys(expected).every(key => actual[key] === expected[key]);

export function validateInventory(rows) {
  const byPath = new Map(rows.map(row => [row.path, row]));
  if (byPath.size !== rows.length) throw Error('G2_SCOPE_DUPLICATE_PATH');
  const missing = ADMITTED_PATHS.filter(item => !byPath.has(item));
  if (missing.length) throw Error(`G2_SCOPE_MISSING:${missing.join(',')}`);
  if (rows.length !== PREDECESSOR.files + ADMITTED_PATHS.length) throw Error('G2_SCOPE_UNAUTHORIZED_PATH');
  for (const admitted of ADMITTED_PATHS) {
    if (byPath.get(admitted).mode !== '644') throw Error(`G2_SCOPE_MODE:${admitted}`);
  }
  const baseRows = rows.filter(row => !ADMITTED_PATHS.includes(row.path));
  const base = summarize(baseRows);
  if (!equalSummary(base, PREDECESSOR)) throw Error('G2_PREDECESSOR_IDENTITY_MISMATCH');
  return {base, candidate: summarize(rows), additions: ADMITTED_PATHS.map(item => byPath.get(item))};
}

function executableCode(source, literalRecords = null) {
  let output = '';
  let state = 'code';
  let quote = '';
  let regexClass = false;
  let expressionAllowed = true;
  let lastToken = '';
  let lineBreakSinceToken = false;
  let pendingControl = '';
  let atStatementStart = true;
  let labelCandidate = false;
  let labelledStatementPending = false;
  let declarationBodyKind = '';
  let exportDeclarationPrefix = false;
  let asyncDeclarationPrefix = false;
  let moduleDeclarationKind = '';
  let moduleDeclarationCanEnd = false;
  let restrictedAsiStatement = '';
  let uninitializedDeclarationCanEnd = false;
  let variableDeclaration = null;
  let squareDepth = 0;
  let activeStringRecord = null;
  const templateReturnStates = [];
  const templateRecords = [];
  const parenthesisKinds = [];
  const braceKinds = [];
  const controlHeaders = new Set(['catch', 'for', 'if', 'switch', 'while', 'with']);
  const expressionKeywords = new Set([
    'await', 'case', 'delete', 'in', 'instanceof', 'new', 'return', 'throw', 'typeof', 'void', 'yield'
  ]);
  const statementKeywords = new Set(['do', 'else']);
  const asiStatementKeywords = new Set(['break', 'continue', 'debugger']);
  const identifierStart = value => value !== undefined && /[$_\p{ID_Start}]/u.test(value);
  const identifierContinue = value => value !== undefined && /[$\u200c\u200d_\p{ID_Continue}]/u.test(value);
  const readUnicodeEscape = start => {
    if (source[start] !== '\\' || source[start + 1] !== 'u') return null;
    if (source[start + 2] === '{') {
      const close = source.indexOf('}', start + 3);
      if (close === -1 || !/^[0-9a-f]{1,6}$/i.test(source.slice(start + 3, close))) return null;
      const codePoint = Number.parseInt(source.slice(start + 3, close), 16);
      if (codePoint > 0x10ffff) return null;
      return {value: String.fromCodePoint(codePoint), end: close + 1};
    }
    const digits = source.slice(start + 2, start + 6);
    if (!/^[0-9a-f]{4}$/i.test(digits)) return null;
    return {value: String.fromCodePoint(Number.parseInt(digits, 16)), end: start + 6};
  };
  const readIdentifier = start => {
    let cursor = start;
    let decoded = '';
    let first = true;
    while (cursor < source.length) {
      const escaped = readUnicodeEscape(cursor);
      const value = escaped?.value ?? String.fromCodePoint(source.codePointAt(cursor));
      if (!(first ? identifierStart(value) : identifierContinue(value))) break;
      decoded += value;
      cursor = escaped?.end ?? cursor + value.length;
      first = false;
    }
    return first ? null : {raw: source.slice(start, cursor), decoded, end: cursor};
  };
  const canStartRegex = () => expressionAllowed
    || (lineBreakSinceToken && (asiStatementKeywords.has(lastToken)
      || restrictedAsiStatement !== '' || moduleDeclarationCanEnd || uninitializedDeclarationCanEnd));
  const noteToken = (token, allowed) => {
    lastToken = token;
    expressionAllowed = allowed;
    lineBreakSinceToken = false;
  };
  for (let index = 0; index < source.length; index++) {
    const current = source[index];
    const currentPoint = String.fromCodePoint(source.codePointAt(index));
    const next = source[index + 1];
    if (state === 'line') {
      if (current === '\n') { output += '\n'; state = 'code'; lineBreakSinceToken = true; } else output += ' ';
      continue;
    }
    if (state === 'block') {
      if (current === '*' && next === '/') { output += '  '; index++; state = 'code'; }
      else {
        output += current === '\n' ? '\n' : ' ';
        if (current === '\n') lineBreakSinceToken = true;
      }
      continue;
    }
    if (state === 'string') {
      if (current === '\\' && next !== undefined) { output += '  '; index++; continue; }
      if (current === quote) {
        output += ' ';
        if (activeStringRecord) activeStringRecord.end = index + 1;
        activeStringRecord = null;
        state = 'code';
        quote = '';
        noteToken('literal', false);
        if (moduleDeclarationKind !== '') moduleDeclarationCanEnd = true;
      }
      else output += current === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'regex') {
      if (current === '\\' && next !== undefined) { output += '  '; index++; continue; }
      if (current === '[') regexClass = true;
      else if (current === ']' && regexClass) regexClass = false;
      else if (current === '/' && !regexClass) {
        output += ' ';
        while (/[a-z]/i.test(source[index + 1] ?? '')) { output += ' '; index++; }
        state = 'code';
        noteToken('literal', false);
        continue;
      }
      output += current === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'template') {
      if (current === '\\' && next !== undefined) { output += '  '; index++; continue; }
      if (current === '`') {
        output += ' ';
        const record = templateRecords.pop();
        if (record) record.end = index + 1;
        state = templateReturnStates.pop() ?? 'code';
        noteToken('literal', false);
        continue;
      }
      if (current === '$' && next === '{') {
        output += '  ';
        if (templateRecords.length) templateRecords.at(-1).interpolated = true;
        index++;
        braceKinds.push('template-expression');
        state = 'code';
        noteToken('{', true);
        atStatementStart = false;
        labelCandidate = false;
        continue;
      }
      output += current === '\n' ? '\n' : ' ';
      continue;
    }
    if (index === 0 && current === '#' && next === '!') {
      output += '  ';
      index++;
      state = 'line';
      continue;
    }
    if (/\s/.test(current)) {
      output += current;
      if (current === '\n') lineBreakSinceToken = true;
      continue;
    }
    if (current === '/' && next === '/') { output += '  '; index++; state = 'line'; continue; }
    if (current === '/' && next === '*') { output += '  '; index++; state = 'block'; continue; }
    if (current === '`') {
      output += ' ';
      const record = {type: 'template', start: index, end: null, interpolated: false, expressionEnds: []};
      if (literalRecords) literalRecords.push(record);
      templateRecords.push(record);
      templateReturnStates.push('code');
      state = 'template';
      continue;
    }
    if (current === "'" || current === '"') {
      output += ' ';
      activeStringRecord = {type: 'string', start: index, end: null, interpolated: false};
      if (literalRecords) literalRecords.push(activeStringRecord);
      state = 'string';
      quote = current;
      continue;
    }
    if (current === '/' && canStartRegex()) {
      output += ' ';
      state = 'regex';
      regexClass = false;
      uninitializedDeclarationCanEnd = false;
      variableDeclaration = null;
      continue;
    }
    const identifier = identifierStart(currentPoint) || current === '\\' ? readIdentifier(index) : null;
    if (identifier) {
      const {raw, decoded: token, end} = identifier;
      output += raw;
      const insideForHeader = parenthesisKinds.includes('for');
      const priorToken = lastToken;
      const wasStatementStart = atStatementStart;
      if (['const', 'let', 'var'].includes(token)
        && (wasStatementStart || parenthesisKinds.at(-1) === 'for')) {
        variableDeclaration = {
          parens: parenthesisKinds.length,
          braces: braceKinds.length,
          squares: squareDepth,
          expectName: true
        };
        uninitializedDeclarationCanEnd = false;
      } else if (variableDeclaration?.expectName) {
        variableDeclaration.expectName = false;
        uninitializedDeclarationCanEnd = true;
      }
      if (controlHeaders.has(token)) pendingControl = token;
      else if (!(pendingControl === 'for' && token === 'await')) pendingControl = '';
      if (token === 'import' && wasStatementStart) {
        moduleDeclarationKind = 'import';
        moduleDeclarationCanEnd = false;
      } else if (token === 'export' && wasStatementStart) {
        exportDeclarationPrefix = true;
        moduleDeclarationKind = 'export';
        moduleDeclarationCanEnd = false;
      } else if (token === 'async' && (wasStatementStart || exportDeclarationPrefix)) {
        asyncDeclarationPrefix = true;
      } else if (exportDeclarationPrefix
        && token !== 'default' && token !== 'class' && token !== 'function' && token !== 'async') {
        exportDeclarationPrefix = false;
      }
      if (token === 'class' || token === 'function') {
        declarationBodyKind = wasStatementStart || exportDeclarationPrefix || asyncDeclarationPrefix
          ? 'statement' : 'expression';
        exportDeclarationPrefix = false;
        asyncDeclarationPrefix = false;
        moduleDeclarationKind = '';
        moduleDeclarationCanEnd = false;
      } else if (moduleDeclarationKind === 'export'
        && ['const', 'default', 'let', 'var'].includes(token)) {
        moduleDeclarationKind = '';
        moduleDeclarationCanEnd = false;
      }
      if (token === 'break' || token === 'continue') restrictedAsiStatement = token;
      else if (restrictedAsiStatement === '' || priorToken !== restrictedAsiStatement) restrictedAsiStatement = '';
      const allowed = expressionKeywords.has(token)
        || statementKeywords.has(token)
        || token === 'extends'
        || (token === 'of' && insideForHeader)
        || (token === 'default' && priorToken === 'export');
      noteToken(token, allowed);
      labelCandidate = wasStatementStart && !controlHeaders.has(token)
        && !expressionKeywords.has(token) && !statementKeywords.has(token)
        && !asiStatementKeywords.has(token) && !['class', 'function', 'export', 'try', 'finally'].includes(token);
      atStatementStart = statementKeywords.has(token) || token === 'catch'
        || token === 'try' || token === 'finally';
      index = end - 1;
      continue;
    }
    if (/[0-9]/.test(current)) {
      let end = index + 1;
      while (/[A-Za-z0-9_.]/.test(source[end] ?? '')) end++;
      output += source.slice(index, end);
      noteToken('number', false);
      index = end - 1;
      continue;
    }
    if (current === '(') {
      if (moduleDeclarationKind === 'import' && lastToken === 'import') {
        moduleDeclarationKind = '';
        moduleDeclarationCanEnd = false;
      }
      parenthesisKinds.push(pendingControl || (controlHeaders.has(lastToken) ? lastToken : 'expression'));
      pendingControl = '';
      output += current;
      noteToken('(', true);
      atStatementStart = false;
      labelCandidate = false;
      continue;
    }
    if (current === ')') {
      const kind = parenthesisKinds.pop() ?? 'expression';
      output += current;
      noteToken(')', controlHeaders.has(kind));
      atStatementStart = controlHeaders.has(kind);
      labelCandidate = false;
      continue;
    }
    if (current === '[') {
      squareDepth++;
      output += current;
      noteToken(current, true);
      atStatementStart = false;
      labelCandidate = false;
      continue;
    }
    if (current === '{') {
      const exportListBrace = moduleDeclarationKind === 'export' && lastToken === 'export';
      const statementBrace = !exportListBrace && (declarationBodyKind === 'statement'
        || atStatementStart || labelledStatementPending);
      braceKinds.push(exportListBrace ? 'export-list' : statementBrace ? 'statement' : 'expression');
      declarationBodyKind = '';
      labelledStatementPending = false;
      pendingControl = '';
      output += current;
      noteToken(current, true);
      atStatementStart = true;
      labelCandidate = false;
      continue;
    }
    if (current === ']') {
      squareDepth = Math.max(0, squareDepth - 1);
      output += current;
      noteToken(current, false);
      atStatementStart = false;
      labelCandidate = false;
      continue;
    }
    if (current === '}') {
      const kind = braceKinds.pop() ?? 'expression';
      output += current;
      if (kind === 'template-expression') {
        if (templateRecords.length) templateRecords.at(-1).expressionEnds.push(index);
        state = 'template';
        noteToken(current, false);
        atStatementStart = false;
        labelCandidate = false;
        continue;
      }
      if (kind === 'export-list') moduleDeclarationCanEnd = true;
      noteToken(current, kind === 'statement');
      atStatementStart = kind === 'statement';
      labelCandidate = false;
      continue;
    }
    if ((current === '+' || current === '-') && next === current) {
      const postfix = !expressionAllowed;
      output += current + next;
      index++;
      noteToken(current + next, !postfix);
      continue;
    }
    if (current === '/') {
      output += current;
      if (next === '=') { output += next; index++; }
      noteToken('/', true);
      atStatementStart = false;
      labelCandidate = false;
      continue;
    }
    output += current;
    if (current === ':') {
      labelledStatementPending = labelCandidate;
      noteToken(':', true);
      atStatementStart = labelCandidate;
      labelCandidate = false;
    } else if (current === ';') {
      noteToken(';', true);
      atStatementStart = true;
      labelCandidate = false;
      restrictedAsiStatement = '';
      moduleDeclarationKind = '';
      moduleDeclarationCanEnd = false;
      uninitializedDeclarationCanEnd = false;
      variableDeclaration = null;
    } else if (current === '.') {
      if (moduleDeclarationKind === 'import' && lastToken === 'import') {
        moduleDeclarationKind = '';
        moduleDeclarationCanEnd = false;
      }
      noteToken('.', false);
      atStatementStart = false;
      labelCandidate = false;
    } else if (/[,?=!?&|+\-*%^~<>]/.test(current)) {
      const atDeclarationDepth = variableDeclaration
        && variableDeclaration.parens === parenthesisKinds.length
        && variableDeclaration.braces === braceKinds.length
        && variableDeclaration.squares === squareDepth;
      if (current === ',' && atDeclarationDepth) {
        variableDeclaration.expectName = true;
        uninitializedDeclarationCanEnd = false;
      }
      noteToken(current, true);
      if (current === '=') uninitializedDeclarationCanEnd = false;
      atStatementStart = false;
      labelCandidate = false;
    } else {
      noteToken(current, false);
      atStatementStart = false;
      labelCandidate = false;
    }
  }
  if (state === 'block' || state === 'string' || state === 'regex' || state === 'template') {
    throw Error('G2_SOURCE_UNTERMINATED_LEXEME');
  }
  return output;
}

function decodeIdentifierEscapes(value) {
  return value.replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})/gi, (match, braced, fixed) => {
    const codePoint = Number.parseInt(braced ?? fixed, 16);
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
  });
}

function decodeCookedLiteral(source, record) {
  if (!record.end) return null;
  const body = source.slice(record.start + 1, record.end - 1);
  let value = '';
  for (let index = 0; index < body.length; index++) {
    const current = body[index];
    if (current !== '\\') { value += current; continue; }
    if (++index >= body.length) return null;
    const escaped = body[index];
    if (escaped === '\n' || escaped === '\r') {
      if (escaped === '\r' && body[index + 1] === '\n') index++;
      continue;
    }
    const simple = {b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '0': '\0'};
    if (Object.hasOwn(simple, escaped)) { value += simple[escaped]; continue; }
    if (escaped === 'x') {
      const digits = body.slice(index + 1, index + 3);
      if (!/^[0-9a-f]{2}$/i.test(digits)) return null;
      value += String.fromCodePoint(Number.parseInt(digits, 16));
      index += 2;
      continue;
    }
    if (escaped === 'u') {
      if (body[index + 1] === '{') {
        const close = body.indexOf('}', index + 2);
        const digits = close === -1 ? '' : body.slice(index + 2, close);
        if (!/^[0-9a-f]{1,6}$/i.test(digits)) return null;
        const codePoint = Number.parseInt(digits, 16);
        if (codePoint > 0x10ffff) return null;
        value += String.fromCodePoint(codePoint);
        index = close;
      } else {
        const digits = body.slice(index + 1, index + 5);
        if (!/^[0-9a-f]{4}$/i.test(digits)) return null;
        value += String.fromCodePoint(Number.parseInt(digits, 16));
        index += 4;
      }
      continue;
    }
    value += escaped;
  }
  return value;
}

function executableTokens(source) {
  const literals = [];
  const code = executableCode(source, literals);
  const byStart = new Map(literals.map(record => [record.start, record]));
  const templateExpressionEnds = new Set(literals.flatMap(record => record.expressionEnds ?? []));
  const tokens = [];
  const identifierStart = value => value !== undefined && /[$_\p{ID_Start}]/u.test(value);
  const identifierContinue = value => value !== undefined && /[$\u200c\u200d_\p{ID_Continue}]/u.test(value);
  const readEscape = start => {
    if (source[start] !== '\\' || source[start + 1] !== 'u') return null;
    if (source[start + 2] === '{') {
      const close = source.indexOf('}', start + 3);
      const digits = close === -1 ? '' : source.slice(start + 3, close);
      if (!/^[0-9a-f]{1,6}$/i.test(digits)) return null;
      const point = Number.parseInt(digits, 16);
      return point <= 0x10ffff ? {value: String.fromCodePoint(point), end: close + 1} : null;
    }
    const digits = source.slice(start + 2, start + 6);
    return /^[0-9a-f]{4}$/i.test(digits)
      ? {value: String.fromCodePoint(Number.parseInt(digits, 16)), end: start + 6} : null;
  };
  for (let index = 0; index < code.length;) {
    if (templateExpressionEnds.has(index)) { index++; continue; }
    const literal = byStart.get(index);
    if (literal) {
      const value = literal.interpolated ? null : decodeCookedLiteral(source, literal);
      tokens.push({type: literal.interpolated ? 'dynamic-template' : 'literal', value, start: index});
      if (!literal.interpolated && literal.end) { index = literal.end; continue; }
      index++;
      continue;
    }
    const point = String.fromCodePoint(code.codePointAt(index));
    if (/\s/.test(point)) { index += point.length; continue; }
    if (identifierStart(point) || code[index] === '\\') {
      let cursor = index;
      let decoded = '';
      let first = true;
      while (cursor < code.length) {
        const escaped = readEscape(cursor);
        const value = escaped?.value ?? String.fromCodePoint(code.codePointAt(cursor));
        if (!(first ? identifierStart(value) : identifierContinue(value))) break;
        decoded += value;
        cursor = escaped?.end ?? cursor + value.length;
        first = false;
      }
      if (!first) {
        tokens.push({type: 'identifier', value: decoded, start: index});
        index = cursor;
        continue;
      }
    }
    if (/[0-9]/.test(code[index])) {
      let cursor = index + 1;
      while (/[A-Za-z0-9_.]/.test(code[cursor] ?? '')) cursor++;
      tokens.push({type: 'number', value: code.slice(index, cursor), start: index});
      index = cursor;
      continue;
    }
    const punctuator = ['===', '!==', '&&=', '||=', '??=', '**=', '>>>', '...', '?.', '=>',
      '++', '--', '==', '!=', '<=', '>=', '&&', '||', '??', '**', '+=', '-=', '*=', '/=', '%=']
      .find(item => code.startsWith(item, index)) ?? code[index];
    tokens.push({type: 'punctuator', value: punctuator, start: index});
    index += punctuator.length;
  }
  return tokens;
}

function analyzeTokens(tokens) {
  const pairs = new Map();
  const openers = [];
  const closes = {')': '(', ']': '[', '}': '{'};
  for (let index = 0; index < tokens.length; index++) {
    const value = tokens[index].value;
    if (['(', '[', '{'].includes(value)) openers.push(index);
    else if (Object.hasOwn(closes, value)) {
      const position = openers.findLastIndex(open => tokens[open].value === closes[value]);
      const open = position === -1 ? undefined : openers.splice(position, 1)[0];
      if (open !== undefined) {
        pairs.set(open, index);
        pairs.set(index, open);
      }
    }
  }

  const scopes = [{parent: null, bindings: new Set(), kind: 'global'}];
  const tokenScopes = [];
  const braceScopes = new Map();
  const scopeStack = [0];
  for (let index = 0; index < tokens.length; index++) {
    tokenScopes[index] = scopeStack.at(-1);
    if (tokens[index].value === '{') {
      const child = scopes.length;
      scopes.push({parent: scopeStack.at(-1), bindings: new Set(), kind: 'block'});
      braceScopes.set(index, child);
      scopeStack.push(child);
    } else if (tokens[index].value === '}' && scopeStack.length > 1) scopeStack.pop();
  }
  const declarationTokens = new Set();
  const declarationScopes = new Map();
  const virtualScopes = [];
  const declarators = [];
  const functions = [];
  const bindIndex = (scope, index) => {
    if (tokens[index]?.type !== 'identifier') return;
    scopes[scope].bindings.add(tokens[index].value);
    declarationTokens.add(index);
    declarationScopes.set(index, scope);
  };
  const topLevelIndex = (start, end, values) => {
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = pairs.get(index) ?? end;
        continue;
      }
      if (values.includes(tokens[index]?.value)) return index;
    }
    return -1;
  };
  const splitTopLevel = (start, end) => {
    const ranges = [];
    let cursor = start;
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = pairs.get(index) ?? end;
        continue;
      }
      if (tokens[index]?.value === ',') {
        ranges.push([cursor, index - 1]);
        cursor = index + 1;
      }
    }
    ranges.push([cursor, end]);
    return ranges.filter(([first, last]) => first <= last);
  };
  const patternBindings = (start, end) => {
    while (tokens[start]?.value === '...') start++;
    if (start > end) return [];
    const assignment = topLevelIndex(start, end, ['=']);
    if (assignment !== -1) end = assignment - 1;
    if (tokens[start]?.type === 'identifier' && start === end) return [start];
    if (!['{', '['].includes(tokens[start]?.value) || pairs.get(start) !== end) return [];
    const object = tokens[start].value === '{';
    const found = [];
    for (const [itemStart, itemEnd] of splitTopLevel(start + 1, end - 1)) {
      let first = itemStart;
      while (tokens[first]?.value === '...') first++;
      if (object) {
        const colon = topLevelIndex(first, itemEnd, [':']);
        if (colon !== -1) found.push(...patternBindings(colon + 1, itemEnd));
        else if (tokens[first]?.value !== '[') found.push(...patternBindings(first, itemEnd));
      } else found.push(...patternBindings(first, itemEnd));
    }
    return found;
  };
  const bindPattern = (scope, start, end) => {
    const bindings = patternBindings(start, end);
    for (const binding of bindings) bindIndex(scope, binding);
    return bindings;
  };
  const declarationContext = index => {
    let cursor = index - 1;
    while (['async', 'default', 'export'].includes(tokens[cursor]?.value)) cursor--;
    return cursor < 0 || [';', '{', '}'].includes(tokens[cursor]?.value)
      || ['export', 'default'].includes(tokens[index - 1]?.value);
  };

  // Mark function/class bodies first so `var` declarations can target their
  // nearest function scope instead of the syntactic block that contains them.
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index]?.type !== 'identifier' || !['function', 'class'].includes(tokens[index].value)) continue;
    const isFunction = tokens[index].value === 'function';
    let cursor = index + 1;
    if (isFunction && tokens[cursor]?.value === '*') cursor++;
    const name = tokens[cursor]?.type === 'identifier' ? cursor++ : null;
    let parameters = null;
    if (isFunction) {
      while (cursor < tokens.length && tokens[cursor].value !== '(') cursor++;
      parameters = tokens[cursor]?.value === '(' ? cursor : null;
      if (parameters !== null) cursor = (pairs.get(parameters) ?? parameters) + 1;
    }
    while (cursor < tokens.length && tokens[cursor].value !== '{') cursor++;
    const bodyScope = braceScopes.get(cursor);
    if (bodyScope === undefined) continue;
    scopes[bodyScope].kind = isFunction ? 'function' : 'class';
    if (name !== null) {
      if (declarationContext(index)) bindIndex(tokenScopes[index], name);
      else bindIndex(bodyScope, name);
    }
    if (parameters !== null) {
      const close = pairs.get(parameters);
      for (const [start, end] of splitTopLevel(parameters + 1, close - 1)) bindPattern(bodyScope, start, end);
      functions.push({name, parameters: splitTopLevel(parameters + 1, close - 1), bodyScope});
    }
  }

  // Imports introduce local bindings. Imported property names are not local
  // bindings unless they are shorthand specifiers.
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index]?.value !== 'import' || tokens[index + 1]?.value === '(' || tokens[index + 1]?.value === '.') continue;
    let end = index + 1;
    while (end < tokens.length && tokens[end].value !== ';') end++;
    const from = tokens.findIndex((token, candidate) => candidate > index && candidate < end && token.value === 'from');
    const last = from === -1 ? end - 1 : from - 1;
    let cursor = index + 1;
    if (tokens[cursor]?.type === 'literal') continue;
    if (tokens[cursor]?.type === 'identifier') {
      bindIndex(tokenScopes[index], cursor);
      cursor++;
      if (tokens[cursor]?.value === ',') cursor++;
    }
    if (tokens[cursor]?.value === '*' && tokens[cursor + 1]?.value === 'as') {
      bindIndex(tokenScopes[index], cursor + 2);
      continue;
    }
    if (tokens[cursor]?.value === '{') {
      const close = Math.min(pairs.get(cursor) ?? last, last);
      for (const [start, finish] of splitTopLevel(cursor + 1, close - 1)) {
        const as = topLevelIndex(start, finish, ['as']);
        bindIndex(tokenScopes[index], as === -1 ? start : as + 1);
      }
    }
  }

  // Catch and method parameter bindings live in the following body.
  for (let open = 0; open < tokens.length; open++) {
    if (tokens[open]?.value !== '(') continue;
    const close = pairs.get(open);
    const body = close === undefined ? undefined : close + 1;
    const bodyScope = braceScopes.get(body);
    if (bodyScope === undefined) continue;
    const before = tokens[open - 1]?.value;
    const isCatch = before === 'catch';
    const isMethod = !['if', 'for', 'while', 'switch', 'with', 'catch', 'function'].includes(before)
      && (tokens[open - 1]?.type === 'identifier' || tokens[open - 1]?.type === 'literal'
        || (tokens[open - 1]?.value === ']' && pairs.has(open - 1)));
    if (!isCatch && !isMethod) continue;
    for (const [start, end] of splitTopLevel(open + 1, close - 1)) bindPattern(bodyScope, start, end);
  }

  // Arrow parameters need a virtual scope when the body is a concise
  // expression; block-bodied arrows use the ordinary body scope.
  for (let arrow = 0; arrow < tokens.length; arrow++) {
    if (tokens[arrow]?.value !== '=>') continue;
    let bindings = [];
    if (tokens[arrow - 1]?.value === ')') {
      const open = pairs.get(arrow - 1);
      if (open !== undefined) for (const [start, end] of splitTopLevel(open + 1, arrow - 2)) {
        bindings.push(...patternBindings(start, end));
      }
    } else if (tokens[arrow - 1]?.type === 'identifier') bindings = [arrow - 1];
    for (const binding of bindings) declarationTokens.add(binding);
    if (tokens[arrow + 1]?.value === '{') {
      const scope = braceScopes.get(arrow + 1);
      if (scope !== undefined) for (const binding of bindings) bindIndex(scope, binding);
      continue;
    }
    let end = tokens.length - 1;
    for (let cursor = arrow + 1; cursor < tokens.length; cursor++) {
      if (['(', '[', '{'].includes(tokens[cursor]?.value)) {
        cursor = pairs.get(cursor) ?? cursor;
        continue;
      }
      if ([';', ','].includes(tokens[cursor]?.value)) { end = cursor - 1; break; }
    }
    virtualScopes.push({start: arrow + 1, end, bindings: new Set(bindings.map(binding => tokens[binding].value))});
  }

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== 'identifier') continue;
    if (!['const', 'let', 'var'].includes(token.value)) continue;
    let declarationScope = tokenScopes[index];
    if (token.value === 'var') {
      while (!['function', 'global'].includes(scopes[declarationScope].kind)) declarationScope = scopes[declarationScope].parent;
    }
    let cursor = index + 1;
    while (cursor < tokens.length) {
      if (tokens[cursor]?.value === ';' || ['of', 'in'].includes(tokens[cursor]?.value)) break;
      const patternStart = cursor;
      const patternEnd = ['{', '['].includes(tokens[cursor]?.value)
        ? pairs.get(cursor) : cursor;
      if (patternEnd === undefined) break;
      const bindings = bindPattern(declarationScope, patternStart, patternEnd);
      cursor = patternEnd + 1;
      let initializer = null;
      if (tokens[cursor]?.value === '=') {
        const start = cursor + 1;
        cursor = start;
        while (cursor < tokens.length) {
          if (['(', '[', '{'].includes(tokens[cursor]?.value)) {
            cursor = (pairs.get(cursor) ?? cursor) + 1;
            continue;
          }
          if ([',', ';'].includes(tokens[cursor]?.value)) break;
          cursor++;
        }
        initializer = [start, cursor - 1];
      }
      declarators.push({kind: token.value, scope: declarationScope, pattern: [patternStart, patternEnd], bindings, initializer});
      if (tokens[cursor]?.value !== ',') break;
      cursor++;
    }
  }

  const bindingScope = (index, name) => {
    const virtual = virtualScopes
      .map((scope, id) => ({...scope, id}))
      .filter(scope => index >= scope.start && index <= scope.end && scope.bindings.has(name))
      .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
    if (virtual) return `virtual:${virtual.id}`;
    let scope = tokenScopes[index] ?? 0;
    while (scope !== null) {
      if (scopes[scope].bindings.has(name)) return scope;
      scope = scopes[scope].parent;
    }
    return null;
  };
  // Bare static property names and method names are syntax, not a read of the
  // identifier. Shorthand properties and computed keys still read the value.
  const isStaticPropertyName = index => {
    if (tokens[index + 1]?.value === ':' && ['{', ','].includes(tokens[index - 1]?.value)) return true;
    if (tokens[index + 1]?.value !== '(') return false;
    const close = pairs.get(index + 1);
    return close !== undefined && tokens[close + 1]?.value === '{';
  };
  const isUnboundReference = (index, name) => tokens[index]?.type === 'identifier'
    && tokens[index].value === name
    && !['.', '?.', '#'].includes(tokens[index - 1]?.value)
    && !isStaticPropertyName(index)
    && !declarationTokens.has(index)
    && bindingScope(index, name) === null;
  return {
    pairs, scopes, tokenScopes, bindingScope, isUnboundReference, declarators,
    patternBindings, declarationScopes, functions
  };
}

function groupedRange(tokens, pairs, index) {
  let start = index;
  let end = index;
  while (tokens[start - 1]?.value === '(' && pairs.get(start - 1) === end + 1) {
    start--;
    end++;
  }
  return {start, end};
}

function staticString(tokens, start, end) {
  if (start > end) return null;
  let value = '';
  let expectValue = true;
  for (let index = start; index <= end; index++) {
    const token = tokens[index];
    if (expectValue) {
      if (token?.type !== 'literal' || token.value === null) return null;
      value += token.value;
    } else if (token?.value !== '+') return null;
    expectValue = !expectValue;
  }
  return expectValue ? null : value;
}

function callArguments(tokens, pairs, open) {
  if (tokens[open]?.value !== '(') return null;
  const close = pairs.get(open);
  if (close === undefined) return null;
  const ranges = [];
  let start = open + 1;
  for (let index = start; index < close; index++) {
    if (['(', '[', '{'].includes(tokens[index].value)) {
      index = pairs.get(index) ?? index;
      continue;
    }
    if (tokens[index].value === ',') {
      ranges.push([start, index - 1]);
      start = index + 1;
    }
  }
  if (start < close || ranges.length) ranges.push([start, close - 1]);
  return {close, ranges};
}

function readMember(tokens, pairs, start) {
  let cursor = start;
  if (tokens[cursor]?.value === '?.' && tokens[cursor + 1]?.value === '[') cursor++;
  if (['.', '?.'].includes(tokens[cursor]?.value) && tokens[cursor + 1]?.type === 'identifier') {
    return {name: tokens[cursor + 1].value, end: cursor + 1};
  }
  if (tokens[cursor]?.value !== '[') return null;
  const close = pairs.get(cursor);
  if (close === undefined) return null;
  const name = staticString(tokens, cursor + 1, close - 1);
  return name === null ? null : {name, end: close};
}

function invocation(tokens, model, index) {
  let target = groupedRange(tokens, model.pairs, index);
  if (tokens[index - 1]?.value === ',' && tokens[index - 2]?.value === '0'
    && tokens[index - 3]?.value === '(' && model.pairs.get(index - 3) === index + 1) {
    target = {start: index - 3, end: index + 1};
  }
  let cursor = target.end + 1;
  if (tokens[cursor]?.value === '?.' && tokens[cursor + 1]?.value === '(') cursor++;
  if (tokens[cursor]?.value === '(') return {kind: 'direct', call: callArguments(tokens, model.pairs, cursor)};
  if (['literal', 'dynamic-template'].includes(tokens[cursor]?.type)) return {kind: 'tagged', call: null};
  const member = readMember(tokens, model.pairs, cursor);
  if (!member) return null;
  const call = callArguments(tokens, model.pairs, member.end + 1);
  if (!call || !['call', 'apply', 'bind'].includes(member.name)) return null;
  if (member.name === 'call') return {kind: 'call', call};
  if (member.name === 'apply') return {kind: 'apply', call};
  let next = call.close + 1;
  if (tokens[next]?.value === '?.' && tokens[next + 1]?.value === '(') next++;
  const boundCall = callArguments(tokens, model.pairs, next);
  return boundCall ? {kind: 'bind', call: boundCall} : null;
}

function capabilityAnalysis(tokens, model) {
  const aliases = new Map();
  const constants = new Map();
  const containerMembers = new Map();
  const key = (index, name = tokens[index]?.value) => {
    if (model.declarationScopes.has(index)) return `${model.declarationScopes.get(index)}:${name}`;
    const scope = model.bindingScope(index, name);
    return scope === null ? null : `${scope}:${name}`;
  };
  const split = (start, end) => {
    const ranges = [];
    let cursor = start;
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = model.pairs.get(index) ?? end;
        continue;
      }
      if (tokens[index]?.value === ',') {
        ranges.push([cursor, index - 1]);
        cursor = index + 1;
      }
    }
    ranges.push([cursor, end]);
    return ranges.filter(([first, last]) => first <= last);
  };
  const topLevel = (start, end, wanted) => {
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = model.pairs.get(index) ?? end;
        continue;
      }
      if (wanted.includes(tokens[index]?.value)) return index;
    }
    return -1;
  };
  const unwrap = (start, end) => {
    while (tokens[start]?.value === '(' && model.pairs.get(start) === end) {
      start++;
      end--;
    }
    return [start, end];
  };
  const stringValue = (start, end) => {
    [start, end] = unwrap(start, end);
    if (start > end) return null;
    let value = '';
    let expect = true;
    for (let index = start; index <= end; index++) {
      if (expect) {
        const token = tokens[index];
        if (token?.type === 'literal' && token.value !== null) value += token.value;
        else if (token?.type === 'number') value += token.value;
        else if (token?.type === 'identifier') {
          const constant = constants.get(key(index));
          if (constant === undefined) return null;
          value += constant;
        } else return null;
      } else if (tokens[index]?.value !== '+') return null;
      expect = !expect;
    }
    return expect ? null : value;
  };
  const member = start => {
    let cursor = start;
    if (tokens[cursor]?.value === '?.' && tokens[cursor + 1]?.value === '[') cursor++;
    if (['.', '?.'].includes(tokens[cursor]?.value) && tokens[cursor + 1]?.type === 'identifier') {
      return {name: tokens[cursor + 1].value, end: cursor + 1};
    }
    if (tokens[cursor]?.value !== '[') return null;
    const close = model.pairs.get(cursor);
    if (close === undefined) return null;
    const name = stringValue(cursor + 1, close - 1);
    return {name, dynamic: name === null, end: close};
  };
  const baseCapability = index => {
    if (tokens[index]?.type !== 'identifier') return null;
    for (const name of ['fetch', 'process', 'require', 'module', 'globalThis']) {
      if (model.isUnboundReference(index, name)) return name === 'globalThis' ? 'global' : name;
    }
    return aliases.get(key(index)) ?? null;
  };
  const capabilityAt = (start, limit = tokens.length - 1) => {
    let targetStart = start;
    let targetEnd = start;
    if (tokens[start]?.value === '(') {
      const close = model.pairs.get(start);
      if (close === undefined || close > limit) return null;
      const sequence = split(start + 1, close - 1);
      const [innerStart, innerEnd] = sequence.at(-1) ?? [];
      const inner = innerStart === undefined ? null : capabilityAt(innerStart, innerEnd);
      if (!inner || inner.end !== close - 1) return null;
      targetEnd = close;
      var kind = inner.kind;
    } else {
      kind = baseCapability(start);
      if (!kind) return null;
      const grouped = groupedRange(tokens, model.pairs, start);
      if (grouped.end <= limit) {
        targetStart = grouped.start;
        targetEnd = grouped.end;
      }
      if (targetStart === start && tokens[start - 1]?.value === ',' && tokens[start - 2]?.value === '0'
        && tokens[start - 3]?.value === '(' && model.pairs.get(start - 3) === start + 1) {
        targetStart = start - 3;
        targetEnd = start + 1;
      }
    }
    let cursor = targetEnd + 1;
    while (cursor <= limit) {
      const property = member(cursor);
      if (!property || property.end > limit) break;
      const transitions = {
        'global:fetch': 'fetch',
        'global:process': 'process',
        'global:require': 'require',
        'global:globalThis': 'global',
        'module:require': 'require',
        'process:env': 'processEnv'
      };
      let next = property.dynamic ? null : transitions[`${kind}:${property.name}`];
      if (!property.dynamic && kind.startsWith('container:')) {
        next = containerMembers.get(`${kind}:${property.name}`) ?? null;
      }
      if (property.dynamic) {
        if (kind === 'global') next = 'dynamicGlobal';
        else if (kind === 'process' || kind === 'processEnv') next = 'dynamicProcess';
        else if (kind === 'module') next = 'dynamicModule';
      }
      if (!next) break;
      kind = next;
      targetEnd = property.end;
      cursor = targetEnd + 1;
    }
    return {kind, start: targetStart, end: targetEnd};
  };
  const invocationAfter = end => {
    let cursor = end + 1;
    if (tokens[cursor]?.value === '?.' && tokens[cursor + 1]?.value === '(') cursor++;
    if (tokens[cursor]?.value === '(') return {kind: 'direct', call: callArguments(tokens, model.pairs, cursor), end: model.pairs.get(cursor)};
    if (['literal', 'dynamic-template'].includes(tokens[cursor]?.type)) return {kind: 'tagged', call: null, end: cursor};
    const property = member(cursor);
    if (!property || !['call', 'apply', 'bind'].includes(property.name)) return null;
    const call = callArguments(tokens, model.pairs, property.end + 1);
    if (!call) return null;
    if (property.name !== 'bind') return {kind: property.name, call, end: call.close};
    let next = call.close + 1;
    if (tokens[next]?.value === '?.' && tokens[next + 1]?.value === '(') next++;
    const boundCall = callArguments(tokens, model.pairs, next);
    return {kind: boundCall ? 'bind-call' : 'bind', call: boundCall ?? call, bindCall: call, end: boundCall?.close ?? call.close};
  };
  const exactCapability = range => {
    if (!range || range[0] > range[1]) return null;
    const [start, end] = unwrap(range[0], range[1]);
    const logical = topLevel(start, end, ['||', '&&', '??']);
    if (logical !== -1) {
      return exactCapability([start, logical - 1]) ?? exactCapability([logical + 1, end]);
    }
    const question = topLevel(start, end, ['?']);
    if (question !== -1) {
      const colon = topLevel(question + 1, end, [':']);
      if (colon !== -1) {
        return exactCapability([question + 1, colon - 1]) ?? exactCapability([colon + 1, end]);
      }
    }
    const capability = capabilityAt(start, end);
    if (!capability) return null;
    if (capability.end === end) return capability.kind;
    const invoked = invocationAfter(capability.end);
    return invoked?.kind === 'bind' && invoked.end === end ? capability.kind : null;
  };
  const setAlias = (binding, kind) => {
    const bindingKey = key(binding);
    if (bindingKey === null || !kind || aliases.get(bindingKey) === kind) return false;
    aliases.set(bindingKey, kind);
    return true;
  };
  const makeContainer = (binding, initializer) => {
    if (!initializer) return null;
    const [start, end] = unwrap(initializer[0], initializer[1]);
    if (!['[', '{'].includes(tokens[start]?.value) || model.pairs.get(start) !== end) return null;
    const bindingKey = key(binding);
    if (bindingKey === null) return null;
    const kind = `container:${bindingKey}:${start}`;
    const object = tokens[start].value === '{';
    const items = split(start + 1, end - 1);
    for (let position = 0; position < items.length; position++) {
      const [itemStart, itemEnd] = items[position];
      const colon = object ? topLevel(itemStart, itemEnd, [':']) : -1;
      const propertyEnd = colon === -1 ? itemStart : colon - 1;
      const property = object
        ? (tokens[itemStart]?.type === 'identifier' && itemStart === propertyEnd
          ? tokens[itemStart].value : stringValue(itemStart, propertyEnd))
        : String(position);
      const valueStart = colon === -1 ? itemStart : colon + 1;
      const value = exactCapability([valueStart, itemEnd]);
      if (property !== null && value) containerMembers.set(`${kind}:${property}`, value);
    }
    return kind;
  };
  const assignPattern = declarator => {
    const [patternStart, patternEnd] = declarator.pattern;
    const initializer = declarator.initializer;
    let changed = false;
    if (tokens[patternStart]?.type === 'identifier') {
      const kind = exactCapability(initializer) ?? makeContainer(patternStart, initializer);
      changed = setAlias(patternStart, kind) || changed;
      return changed;
    }
    const object = tokens[patternStart]?.value === '{';
    const array = tokens[patternStart]?.value === '[';
    if (!object && !array) return false;
    const items = split(patternStart + 1, patternEnd - 1);
    const source = exactCapability(initializer);
    const sourceItems = initializer && tokens[initializer[0]]?.value === '['
      && model.pairs.get(initializer[0]) === initializer[1]
      ? split(initializer[0] + 1, initializer[1] - 1) : [];
    for (let position = 0; position < items.length; position++) {
      const [start, end] = items[position];
      const colon = object ? topLevel(start, end, [':']) : -1;
      const targetStart = colon === -1 ? start : colon + 1;
      const equal = topLevel(targetStart, end, ['=']);
      const targetEnd = equal === -1 ? end : equal - 1;
      const bindings = model.patternBindings(targetStart, targetEnd);
      if (bindings.length === 1) {
        let kind = null;
        if (array && sourceItems[position]) {
          if (tokens[targetStart]?.value === '...') {
            const container = `container:rest:${key(bindings[0])}:${patternStart}`;
            for (let sourcePosition = position; sourcePosition < sourceItems.length; sourcePosition++) {
              const itemKind = exactCapability(sourceItems[sourcePosition]);
              if (itemKind) containerMembers.set(`${container}:${sourcePosition - position}`, itemKind);
            }
            kind = container;
          } else kind = exactCapability(sourceItems[position]);
        }
        if (object && source) {
          const propertyEnd = colon === -1 ? (equal === -1 ? end : equal - 1) : colon - 1;
          const property = tokens[start]?.type === 'identifier' && start === propertyEnd
            ? tokens[start].value : stringValue(start, propertyEnd);
          const transitions = {
            'global:fetch': 'fetch',
            'global:process': 'process',
            'global:require': 'require',
            'process:env': 'processEnv',
            'module:require': 'require'
          };
          kind = transitions[`${source}:${property}`] ?? kind;
        }
        if (equal !== -1) kind = exactCapability([equal + 1, end]) ?? kind;
        changed = setAlias(bindings[0], kind) || changed;
      }
    }
    return changed;
  };

  const assignments = [...model.declarators];
  for (let equal = 0; equal < tokens.length; equal++) {
    if (tokens[equal]?.value !== '=') continue;
    let patternStart;
    let patternEnd = equal - 1;
    if (tokens[patternEnd]?.type === 'identifier') patternStart = patternEnd;
    else if (['}', ']'].includes(tokens[patternEnd]?.value)) patternStart = model.pairs.get(patternEnd);
    if (patternStart === undefined) continue;
    let end = equal;
    for (let cursor = equal + 1; cursor < tokens.length; cursor++) {
      if (['(', '[', '{'].includes(tokens[cursor]?.value)) {
        cursor = model.pairs.get(cursor) ?? cursor;
        end = cursor;
        continue;
      }
      if ([',', ';'].includes(tokens[cursor]?.value) || [')', ']', '}'].includes(tokens[cursor]?.value)) break;
      end = cursor;
    }
    if (end > equal) assignments.push({pattern: [patternStart, patternEnd], initializer: [equal + 1, end]});
  }

  // Literal property names and capability aliases are both monotone, so a
  // short fixed point handles chains without depending on declaration order.
  for (let pass = 0; pass <= assignments.length + model.functions.length; pass++) {
    let changed = false;
    for (const declarator of assignments) {
      const bindings = model.patternBindings(...declarator.pattern);
      if (bindings.length !== 1 || !declarator.initializer) continue;
      const value = stringValue(declarator.initializer[0], declarator.initializer[1]);
      const bindingKey = key(bindings[0]);
      if (value !== null && bindingKey !== null && constants.get(bindingKey) !== value) {
        constants.set(bindingKey, value);
        changed = true;
      }
    }
    for (const assignment of assignments) changed = assignPattern(assignment) || changed;
    for (const functionRecord of model.functions) {
      if (functionRecord.name === null) continue;
      const functionKey = key(functionRecord.name);
      for (let call = 0; call < tokens.length; call++) {
        if (tokens[call]?.type !== 'identifier' || key(call) !== functionKey || tokens[call + 1]?.value !== '(') continue;
        if (call === functionRecord.name) continue;
        const argumentsList = callArguments(tokens, model.pairs, call + 1)?.ranges ?? [];
        for (let position = 0; position < functionRecord.parameters.length; position++) {
          const parameterBindings = model.patternBindings(...functionRecord.parameters[position]);
          if (parameterBindings.length !== 1) continue;
          changed = setAlias(parameterBindings[0], exactCapability(argumentsList[position])) || changed;
        }
      }
    }
    if (!changed) break;
  }
  return {aliases, constants, capabilityAt, exactCapability, invocationAfter, member, stringValue, split, key};
}

// The lexical capability pass above is deliberately small and fast.  This
// companion pass supplies the interprocedural part of the contract: abstract
// values flow through bindings, patterns, containers, calls, returns and the
// small set of reflection primitives that can expose a prohibited capability.
// Values and object members form a monotone lattice, so forward references and
// cycles converge without executing candidate code.
function flowCapabilityFindings(tokens, model) {
  const values = new Map();
  const objects = new Map();
  const prototypes = new Map();
  const behaviors = new Map();
  const functions = new Map();
  const functionAt = new Map();
  const methodAt = new Map();
  const classAt = new Map();
  const methodOwners = new Map();
  const staticClassBlocks = [];
  const functionArguments = new Map();
  const functionThis = new Map();
  const functionPrototypes = new Map();
  const findings = {dependency: false, effect: false};
  let revision = 0;
  const set = (...items) => new Set(items.filter(Boolean));
  const add = (target, incoming) => {
    let changed = false;
    for (const item of incoming ?? []) if (!target.has(item)) {
      target.add(item);
      changed = true;
    }
    if (changed) revision++;
    return changed;
  };
  const bindingKey = (index, name = tokens[index]?.value, context = index) => {
    const declared = model.declarationScopes.get(index);
    const scope = declared ?? model.bindingScope(context, name);
    return scope === null || scope === undefined ? null : `${scope}:${name}`;
  };
  const bindingValues = (index, name = tokens[index]?.value) => {
    const key = bindingKey(index, name);
    return key === null ? set() : values.get(key) ?? set();
  };
  const putBinding = (index, incoming, context = index) => {
    const key = bindingKey(index, tokens[index]?.value, context);
    if (key === null) return false;
    if (!values.has(key)) values.set(key, set());
    return add(values.get(key), incoming);
  };
  const object = id => {
    const atom = `object:${id}`;
    if (!objects.has(atom)) objects.set(atom, new Map());
    return atom;
  };
  const memberSet = (atom, name) => {
    const members = objects.get(atom);
    if (!members) return null;
    if (!members.has(name)) members.set(name, set());
    return members.get(name);
  };
  const putMember = (atom, name, incoming) => {
    const target = memberSet(atom, name);
    return target ? add(target, incoming) : false;
  };
  const copyObject = (target, source, excluded = new Set()) => {
    let changed = false;
    for (const [name, incoming] of objects.get(source) ?? []) {
      if (!excluded.has(name)) changed = putMember(target, name, incoming) || changed;
    }
    return changed;
  };
  const split = (start, end) => {
    const ranges = [];
    let cursor = start;
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = model.pairs.get(index) ?? end;
        continue;
      }
      if (tokens[index]?.value === ',') {
        ranges.push([cursor, index - 1]);
        cursor = index + 1;
      }
    }
    ranges.push([cursor, end]);
    return ranges.filter(([first, last]) => first <= last);
  };
  const splitWithHoles = (start, end) => {
    const ranges = [];
    let cursor = start;
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = model.pairs.get(index) ?? end;
        continue;
      }
      if (tokens[index]?.value === ',') {
        ranges.push([cursor, index - 1]);
        cursor = index + 1;
      }
    }
    ranges.push([cursor, end]);
    return ranges;
  };
  const topLevel = (start, end, wanted) => {
    for (let index = start; index <= end; index++) {
      if (['(', '[', '{'].includes(tokens[index]?.value)) {
        index = model.pairs.get(index) ?? end;
        continue;
      }
      if (wanted.includes(tokens[index]?.value)) return index;
    }
    return -1;
  };
  const expressionEnd = start => {
    let end = start - 1;
    for (let index = start; index < tokens.length; index++) {
      const value = tokens[index]?.value;
      if (['(', '[', '{'].includes(value)) {
        const close = model.pairs.get(index);
        if (close === undefined) break;
        end = close;
        index = close;
        continue;
      }
      if ([')', ']', '}', ';', ','].includes(value)) break;
      end = index;
    }
    return end;
  };
  const unwrap = (start, end) => {
    while (tokens[start]?.value === '(' && model.pairs.get(start) === end) {
      start++;
      end--;
    }
    return [start, end];
  };
  const staticNames = incoming => [...incoming]
    .filter(value => typeof value === 'string' && value.startsWith('string:'))
    .map(value => value.slice('string:'.length));
  let coerceNames = incoming => staticNames(incoming);
  const propertyNames = (start, end) => {
    if (tokens[start]?.value === '[' && tokens[end]?.value === ']') {
      return coerceNames(evalRange(start + 1, end - 1), start);
    }
    return tokens[start]?.type === 'identifier' && start === end
      ? [tokens[start].value] : coerceNames(evalRange(start, end), start);
  };
  const note = incoming => {
    for (const value of incoming) {
      if (value === 'cap:processEnv' || value === 'cap:dynamicProcess') findings.effect = true;
    }
  };
  const callable = (kind, target, position) => {
    const atom = `callable:${kind}:${target}:${position}`;
    behaviors.set(atom, {kind, target});
    return atom;
  };

  // Discover function and class identities before propagation, including
  // nested closures.  Return/yield ranges are attached in a second pass so an
  // outer function never absorbs a nested function's return.
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index]?.value === 'function') {
      let cursor = index + 1;
      const generator = tokens[cursor]?.value === '*';
      if (generator) cursor++;
      const name = tokens[cursor]?.type === 'identifier' ? cursor++ : null;
      while (cursor < tokens.length && tokens[cursor]?.value !== '(') cursor++;
      const parameterOpen = cursor;
      const parameterClose = model.pairs.get(parameterOpen);
      if (parameterClose === undefined) continue;
      cursor = parameterClose + 1;
      while (cursor < tokens.length && tokens[cursor]?.value !== '{') cursor++;
      const bodyClose = model.pairs.get(cursor);
      if (bodyClose === undefined) continue;
      const atom = `function:${index}`;
      functionPrototypes.set(atom, object(`function-prototype:${index}`));
      const record = {
        atom, start: index, end: bodyClose, generator,
        parameters: split(parameterOpen + 1, parameterClose - 1),
        body: [cursor + 1, bodyClose - 1], returns: [], yields: []
      };
      functions.set(atom, record);
      functionAt.set(index, atom);
      if (!objects.has(atom)) objects.set(atom, new Map());
      if (name !== null) putBinding(name, set(atom), cursor + 1);
    }
    if (tokens[index]?.value === 'class') {
      const name = tokens[index + 1]?.type === 'identifier' ? index + 1 : null;
      let body = index + (name === null ? 1 : 2);
      while (body < tokens.length && tokens[body]?.value !== '{') body++;
      const close = model.pairs.get(body);
      if (close === undefined) continue;
      const atom = `class:${index}`;
      const prototype = object(`prototype:${index}`);
      if (!objects.has(atom)) objects.set(atom, new Map());
      classAt.set(index, atom);
      let parentRange = null;
      const extendsIndex = tokens.findIndex((token, candidate) => candidate > (name ?? index)
        && candidate < body && token.value === 'extends');
      if (extendsIndex !== -1) parentRange = [extendsIndex + 1, body - 1];
      behaviors.set(atom, {kind: 'class', target: prototype, fields: [], staticFields: [], methods: [], parentRange});
      if (name !== null) putBinding(name, set(atom), body + 1);
    }
  }
  for (let arrow = 0; arrow < tokens.length; arrow++) {
    if (tokens[arrow]?.value !== '=>') continue;
    const parameters = tokens[arrow - 1]?.value === ')'
      ? split((model.pairs.get(arrow - 1) ?? arrow) + 1, arrow - 2)
      : [[arrow - 1, arrow - 1]];
    const bodyStart = arrow + 1;
    const block = tokens[bodyStart]?.value === '{';
    const bodyEnd = block ? model.pairs.get(bodyStart) : expressionEnd(bodyStart);
    if (bodyEnd === undefined || bodyEnd < bodyStart) continue;
      const atom = `function:arrow:${arrow}`;
    functionPrototypes.set(atom, object(`function-prototype:arrow:${arrow}`));
    const record = {
      atom, start: arrow, end: bodyEnd, generator: false, parameters,
      body: block ? [bodyStart + 1, bodyEnd - 1] : [bodyStart, bodyEnd],
      returns: block ? [] : [[bodyStart, bodyEnd]], yields: []
    };
    functions.set(atom, record);
    functionAt.set(arrow, atom);
    if (!objects.has(atom)) objects.set(atom, new Map());
  }
  // Method definitions are callable identities too. Discover them separately
  // from ordinary call expressions by requiring a body immediately after the
  // parameter list.
  for (let open = 0; open < tokens.length; open++) {
    if (tokens[open]?.value !== '(') continue;
    const close = model.pairs.get(open);
    const bodyStart = close === undefined ? undefined : close + 1;
    const bodyEnd = bodyStart === undefined ? undefined : model.pairs.get(bodyStart);
    if (tokens[bodyStart]?.value !== '{' || bodyEnd === undefined) continue;
    let key = open - 1;
    if (tokens[key]?.value === ']') {
      key = [...model.pairs].find(([candidate, paired]) => tokens[candidate]?.value === '[' && paired === key)?.[0] ?? key;
    }
    if (tokens[key]?.type !== 'identifier' && tokens[key]?.type !== 'literal' && tokens[key]?.value !== '[') continue;
    if (tokens[key - 1]?.value === 'function') continue;
    if (['function', 'if', 'for', 'while', 'switch', 'catch', 'with'].includes(tokens[key]?.value)) continue;
    const atom = `function:method:${open}`;
    functionPrototypes.set(atom, object(`function-prototype:method:${open}`));
    functions.set(atom, {
      atom, start: key, end: bodyEnd, generator: tokens[key - 1]?.value === '*',
      parameters: split(open + 1, close - 1), body: [bodyStart + 1, bodyEnd - 1], returns: [], yields: []
    });
    if (!objects.has(atom)) objects.set(atom, new Map());
    methodAt.set(key, atom);
  }
  // Materialize class methods and fields onto their static object or instance
  // prototype. The scan stays at the class body's top level.
  for (const [classStart, classAtom] of classAt) {
    let body = classStart + 1;
    if (tokens[body]?.type === 'identifier') body++;
    while (body < tokens.length && tokens[body]?.value !== '{') body++;
    const close = model.pairs.get(body);
    if (close === undefined) continue;
    const prototype = behaviors.get(classAtom).target;
    for (let cursor = body + 1; cursor < close;) {
      if (tokens[cursor]?.value === 'static' && tokens[cursor + 1]?.value === '{') {
        const blockEnd = model.pairs.get(cursor + 1);
        if (blockEnd !== undefined) {
          staticClassBlocks.push({start: cursor + 2, end: blockEnd - 1, classAtom});
          cursor = blockEnd + 1;
          continue;
        }
      }
      let isStatic = false;
      if (tokens[cursor]?.value === 'static' && tokens[cursor + 1]?.value !== '{') { isStatic = true; cursor++; }
      const accessor = ['get', 'set'].includes(tokens[cursor]?.value) ? tokens[cursor++].value : null;
      const keyStart = cursor;
      let keyEnd = cursor;
      if (tokens[cursor]?.value === '[') keyEnd = model.pairs.get(cursor) ?? cursor;
      const privateName = tokens[keyStart]?.value === '#' && tokens[keyStart + 1]?.type === 'identifier';
      if (privateName) keyEnd = keyStart + 1;
      const names = privateName ? [`#${tokens[keyStart + 1].value}`]
        : tokens[keyStart]?.type === 'identifier' || tokens[keyStart]?.type === 'literal'
        ? [String(tokens[keyStart].value)] : [];
      cursor = keyEnd + 1;
      if (tokens[cursor]?.value === '(') {
        const method = methodAt.get(keyStart) ?? methodAt.get(keyEnd);
        const parameterClose = model.pairs.get(cursor);
        const methodBody = parameterClose === undefined ? undefined : parameterClose + 1;
        const methodEnd = methodBody === undefined ? undefined : model.pairs.get(methodBody);
        behaviors.get(classAtom).methods.push({names, keyRange: [keyStart, keyEnd], method, accessor, isStatic});
        if (method) methodOwners.set(method, {classAtom, isStatic});
        cursor = methodEnd === undefined ? cursor + 1 : methodEnd + 1;
        continue;
      }
      if (tokens[cursor]?.value === '=') {
        const start = cursor + 1;
        const end = expressionEnd(start);
        const field = {names, keyRange: [keyStart, keyEnd], range: [start, end]};
        if (isStatic) behaviors.get(classAtom).staticFields.push(field);
        else behaviors.get(classAtom).fields.push(field);
        cursor = end + 1;
        if (tokens[cursor]?.value === ';') cursor++;
        continue;
      }
      cursor++;
    }
  }
  const nestedRanges = [...functions.values()].map(record => [record.start, record.end]);
  const containingFunction = position => [...functions.values()]
    .filter(record => position >= record.body[0] && position <= record.body[1])
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
  const containingStaticClass = position => staticClassBlocks
    .find(block => position >= block.start && position <= block.end)?.classAtom;
  for (const record of functions.values()) {
    if (record.returns.length) continue;
    const [bodyStart, bodyEnd] = record.body;
    for (let index = bodyStart; index <= bodyEnd; index++) {
      const nested = nestedRanges.find(([start, end]) => start === index && end <= bodyEnd && start !== record.start);
      if (nested) { index = nested[1]; continue; }
      if (!['return', 'yield'].includes(tokens[index]?.value)) continue;
      const starred = tokens[index].value === 'yield' && tokens[index + 1]?.value === '*';
      const start = index + (starred ? 2 : 1);
      const end = expressionEnd(start);
      if (end < start) continue;
      const range = [start, end];
      if (starred) range.star = true;
      (tokens[index].value === 'return' ? record.returns : record.yields).push(range);
      index = end;
    }
  }

  let materializeClass = () => {};
  const getMember = (incoming, names, position) => {
    const result = set();
    const dynamic = names.length === 0;
    for (const atom of incoming) {
      for (const name of dynamic ? [null] : names) {
        if (atom === 'cap:global') {
          const next = name === 'fetch' ? 'cap:fetch'
            : name === 'process' ? 'cap:process'
              : name === 'require' ? 'cap:require'
                : name === 'globalThis' ? 'cap:global'
                  : name === 'valueOf' ? callable('identity', atom, position)
                    : name === null ? 'cap:dynamicGlobal' : null;
          if (next) result.add(next);
          continue;
        }
        if (atom === 'cap:process' || atom === 'cap:processEnv') {
          result.add(name === 'env' ? 'cap:processEnv'
            : name === 'valueOf' ? callable('identity', atom, position)
              : name === null ? 'cap:dynamicProcess' : null);
          result.delete(null);
          continue;
        }
        if (atom === 'cap:module') {
          result.add(name === 'require' ? 'cap:require'
            : name === 'valueOf' ? callable('identity', atom, position)
              : name === null ? 'cap:dynamicModule' : null);
          result.delete(null);
          continue;
        }
        if (typeof atom === 'string' && atom.startsWith('class:') && name === 'prototype') {
          materializeClass(atom);
          result.add(behaviors.get(atom)?.target);
          continue;
        }
        if (functions.has(atom) && name === 'prototype') {
          result.add(functionPrototypes.get(atom));
          continue;
        }
        if (typeof atom === 'string' && atom.startsWith('class:')) materializeClass(atom);
        const proxy = behaviors.get(atom);
        if (proxy?.kind === 'proxy') {
          let trapped = false;
          for (const handler of proxy.handler) {
            const traps = set(...(objects.get(handler)?.get('get') ?? set()));
            for (const parent of prototypes.get(handler) ?? []) add(traps, objects.get(parent)?.get('get') ?? set());
            if (traps.size) {
              trapped = true;
              add(result, invoke(traps, [], position, false, [proxy.target, set(`string:${String(name)}`)]));
            }
          }
          if (!trapped) add(result, getMember(proxy.target, name === null ? [] : [name], position));
          continue;
        }
        if (objects.has(atom)) {
          const direct = objects.get(atom).get(String(name)) ?? set();
          for (const value of direct) {
            const getter = behaviors.get(value);
            if (getter?.kind === 'getter') {
              for (const [start, end] of functions.get(getter.target)?.returns ?? []) add(result, evalRange(start, end));
            } else if (getter?.kind === 'deferred-field') {
              const [start, end] = getter.target.split(':').map(Number);
              add(result, evalRange(start, end));
            } else {
              result.add(value);
              if (functions.has(value)) {
                if (!functionThis.has(value)) functionThis.set(value, set());
                add(functionThis.get(value), set(atom));
              }
            }
          }
          const inherited = set();
          const collectInherited = (source, seen = new Set()) => {
            if (seen.has(source)) return;
            seen.add(source);
            for (const parent of prototypes.get(source) ?? []) {
              for (const value of objects.get(parent)?.get(String(name)) ?? []) inherited.add(value);
              collectInherited(parent, seen);
            }
          };
          collectInherited(atom);
          for (const value of inherited) {
              const getter = behaviors.get(value);
              if (getter?.kind === 'getter') {
                for (const [start, end] of functions.get(getter.target)?.returns ?? []) add(result, evalRange(start, end));
              } else if (getter?.kind === 'deferred-field') {
                const [start, end] = getter.target.split(':').map(Number);
                add(result, evalRange(start, end));
              } else {
                result.add(value);
                if (functions.has(value)) {
                  if (!functionThis.has(value)) functionThis.set(value, set());
                  add(functionThis.get(value), set(atom));
                }
              }
          }
          if (name === 'push') result.add(callable('push', atom, position));
          if (name === 'unshift') result.add(callable('unshift', atom, position));
          if (name === 'concat') result.add(callable('concat', atom, position));
          if (name === 'join') result.add(callable('array-join', atom, position));
          if (name === 'includes') result.add(callable('array-includes', atom, position));
          if (name === 'copyWithin') result.add(callable('copy-within', atom, position));
          if (name === 'fill') result.add(callable('fill', atom, position));
          if (name === 'toReversed') result.add(callable('to-reversed', atom, position));
          if (name === 'toSpliced') result.add(callable('to-spliced', atom, position));
          if (['pop', 'shift', 'at', 'find', 'slice', 'reverse', 'with', 'flat', 'splice'].includes(name)) {
            result.add(callable(name, atom, position));
          }
          if (name === 'get') result.add(callable('map-get', atom, position));
          if (name === 'set') result.add(callable('map-set', atom, position));
          if (name === 'add') result.add(callable('set-add', atom, position));
          if (name === '__defineGetter__') result.add(callable('define-getter', atom, position));
          if (name === '__lookupGetter__') result.add(callable('lookup-getter', atom, position));
          if (['filter', 'sort', 'toSorted'].includes(name)) result.add(callable(name, atom, position));
          if (['map', 'some', 'every', 'flatMap', 'find', 'findIndex', 'findLast', 'findLastIndex'].includes(name)) {
            result.add(callable('collection-callback', atom, position));
          }
          if (name === 'then') result.add(callable('callback', atom, position));
          if (name === 'forEach') result.add(callable('for-each', atom, position));
          if (name === 'reduce' || name === 'reduceRight') result.add(callable('reduce', atom, position));
          if (name === 'values') result.add(callable('values-iterator', atom, position));
          if (name === 'keys') result.add(callable('keys-iterator', atom, position));
          if (name === 'entries') result.add(callable('entries-iterator', atom, position));
          if (name === 'symbol:iterator') result.add(callable('values-iterator', atom, position));
          continue;
        }
        if (typeof atom === 'string' && atom.startsWith('string:')
          && ['replace', 'replaceAll', 'match', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'includes'].includes(name)) {
          result.add(callable(name === 'replace' || name === 'replaceAll' ? 'string-replace' : `string-${name}`, atom, position));
          continue;
        }
        if (typeof atom === 'string' && atom.startsWith('builtin:')) {
          result.add(atom === 'builtin:Symbol' && name !== 'for' ? `symbol:${name}` : `${atom}.${name}`);
          continue;
        }
        if (behaviors.get(atom)?.kind === 'promise' && ['then', 'catch', 'finally'].includes(name)) {
          result.add(callable(name === 'finally' ? 'promise-finally' : 'callback', atom, position));
          continue;
        }
        if (typeof atom === 'string' && atom.startsWith('iterator:') && name === 'next') {
          result.add(callable('iterator-next', behaviors.has(atom) ? atom : atom.slice('iterator:'.length), position));
          continue;
        }
        if (typeof atom === 'string' && (atom.startsWith('cap:') || atom.startsWith('function:') || atom.startsWith('callable:'))
          && ['bind', 'call', 'apply'].includes(name)) {
          result.add(callable(name, atom, position));
        }
      }
    }
    note(result);
    return result;
  };

  let evalRange;
  let iterateValues = () => [];
  const bindPattern = (start, end, incoming, context, restId = `${start}`) => {
    while (tokens[start]?.value === '...') start++;
    if (start > end) return;
    const equal = topLevel(start, end, ['=']);
    if (equal !== -1) {
      const combined = set(...incoming);
      if (incoming.size === 0) add(combined, evalRange(equal + 1, end));
      bindPattern(start, equal - 1, combined, context, restId);
      return;
    }
    if (tokens[start]?.type === 'identifier' && start === end) {
      putBinding(start, incoming, context);
      return;
    }
    const objectPattern = tokens[start]?.value === '{' && model.pairs.get(start) === end;
    const arrayPattern = tokens[start]?.value === '[' && model.pairs.get(start) === end;
    if (!objectPattern && !arrayPattern) return;
    const used = new Set();
    const items = arrayPattern ? splitWithHoles(start + 1, end - 1) : split(start + 1, end - 1);
    for (let position = 0; position < items.length; position++) {
      let [itemStart, itemEnd] = items[position];
      if (itemStart > itemEnd) continue;
      if (tokens[itemStart]?.value === '...') {
        const rest = object(`rest:${restId}:${position}`);
        for (const source of incoming) if (objects.has(source)) {
          if (arrayPattern) {
            let offset = 0;
            for (const [name, child] of [...objects.get(source)].filter(([name]) => /^\d+$/.test(name))
              .sort((a, b) => Number(a[0]) - Number(b[0]))) {
              if (Number(name) >= position) putMember(rest, String(offset++), child);
            }
          } else copyObject(rest, source, used);
        }
        bindPattern(itemStart + 1, itemEnd, set(rest), context, `${restId}:rest`);
        continue;
      }
      let property = String(position);
      let targetStart = itemStart;
      if (objectPattern) {
        const colon = topLevel(itemStart, itemEnd, [':']);
        const propertyEnd = colon === -1 ? itemStart : colon - 1;
        property = propertyNames(itemStart, propertyEnd)[0];
        if (property === undefined) continue;
        used.add(property);
        targetStart = colon === -1 ? itemStart : colon + 1;
      }
      const child = set();
      for (const source of incoming) {
        const transitions = {
          'cap:global:fetch': 'cap:fetch',
          'cap:global:process': 'cap:process',
          'cap:global:require': 'cap:require',
          'cap:process:env': 'cap:processEnv',
          'cap:module:require': 'cap:require'
        };
        if (transitions[`${source}:${property}`]) child.add(transitions[`${source}:${property}`]);
        if (typeof source === 'string' && source.startsWith('builtin:') && property !== undefined) {
          child.add(`${source}.${property}`);
        }
        if (!objects.has(source)) continue;
        add(child, objects.get(source).get(property) ?? set());
        for (const parent of prototypes.get(source) ?? []) add(child, objects.get(parent)?.get(property) ?? set());
        if (arrayPattern && child.size === 0) add(child, iterateValues(source, context)[position] ?? set());
      }
      bindPattern(targetStart, itemEnd, child, context, `${restId}:${property}`);
    }
  };

  const invoke = (targets, argumentRanges, position, construct = false, providedArgs = null) => {
    const args = providedArgs ?? argumentRanges.map(([start, end]) => evalRange(start, end));
    const result = set();
    for (const target of targets) {
      if (target === 'cap:fetch' || target === 'cap:dynamicGlobal') findings.effect = true;
      if (target === 'cap:require') {
        const range = argumentRanges[0];
        const specifier = range ? staticString(tokens, range[0], range[1]) : null;
        if (specifier === null || (specifier !== 'node:crypto' && !specifier.startsWith('./'))) findings.dependency = true;
      }
      if (target === 'cap:dynamicModule') findings.dependency = true;
      const record = functions.get(target);
      if (record) {
        const argumentsObject = object(`arguments:${record.atom}`);
        for (let index = 0; index < args.length; index++) putMember(argumentsObject, String(index), args[index]);
        functionArguments.set(record.atom, argumentsObject);
        for (let index = 0; index < record.parameters.length; index++) {
          const [start, end] = record.parameters[index];
          if (tokens[start]?.value === '...') {
            const rest = object(`parameter-rest:${record.atom}:${index}`);
            for (let offset = index; offset < args.length; offset++) putMember(rest, String(offset - index), args[offset]);
            bindPattern(start, end, set(rest), record.body[0], `${record.atom}:parameter:${index}`);
          } else bindPattern(start, end, args[index] ?? set(), record.body[0], `${record.atom}:parameter:${index}`);
        }
        if (construct) {
          const instance = object(`function-instance:${record.atom}:${position}`);
          if (!prototypes.has(instance)) prototypes.set(instance, set());
          add(prototypes.get(instance), set(functionPrototypes.get(record.atom)));
          if (!functionThis.has(record.atom)) functionThis.set(record.atom, set());
          add(functionThis.get(record.atom), set(instance));
          result.add(instance);
        } else if (record.generator) result.add(`iterator:${record.atom}`);
        else for (const [start, end] of record.returns) add(result, evalRange(start, end));
        continue;
      }
      const behavior = behaviors.get(target);
      if (!behavior) continue;
      if (behavior.kind === 'class') {
        materializeClass(target);
        const instance = object(`instance:${target}:${position}`);
        if (!prototypes.has(instance)) prototypes.set(instance, set());
        add(prototypes.get(instance), set(behavior.target));
        const lineage = [];
        const collect = current => {
          for (const parent of current.parents ?? []) {
            const parentBehavior = behaviors.get(parent);
            if (parentBehavior?.kind === 'class') collect(parentBehavior);
          }
          lineage.push(current);
        };
        collect(behavior);
        for (const current of lineage) for (const field of current.fields ?? []) {
          for (const name of field.names) putMember(instance, name, evalRange(...field.range));
        }
        const constructors = objects.get(behavior.target)?.get('constructor') ?? set();
        for (const constructor of constructors) {
          if (!functionThis.has(constructor)) functionThis.set(constructor, set());
          add(functionThis.get(constructor), set(instance));
          invoke(set(constructor), argumentRanges, position, false, args);
        }
        result.add(instance);
      } else if (behavior.kind === 'proxy') {
        const trapName = construct ? 'construct' : 'apply';
        let trapped = false;
        for (const handler of behavior.handler) {
          const traps = objects.get(handler)?.get(trapName) ?? set();
          if (traps.size) {
            trapped = true;
            add(result, invoke(traps, [], position, false, [behavior.target]));
          }
        }
        if (!trapped) add(result, invoke(behavior.target, argumentRanges, position, construct, args));
      } else if (behavior.kind === 'identity') add(result, set(behavior.target));
      else if (behavior.kind === 'bind') add(result, set(behavior.target));
      else if (behavior.kind === 'call') add(result, invoke(set(behavior.target), argumentRanges.slice(1), position));
      else if (behavior.kind === 'apply') {
        const appliedArgs = behaviors.get(behavior.target)?.kind === 'string-match-bound'
          ? [...(args[1] ?? [])].flatMap(source => iterateValues(source, position))
          : null;
        add(result, invoke(set(behavior.target), [], position, false, appliedArgs));
      }
      else if (behavior.kind === 'push') {
        const members = objects.get(behavior.target);
        const next = members ? [...members.keys()].filter(name => /^\d+$/.test(name)).length : 0;
        for (let index = 0; index < args.length; index++) putMember(behavior.target, String(next + index), args[index]);
      } else if (behavior.kind === 'unshift') {
        const members = objects.get(behavior.target);
        const numeric = [...(members?.entries() ?? [])].filter(([name]) => /^\d+$/.test(name)).sort((a, b) => Number(b[0]) - Number(a[0]));
        for (const [name, incoming] of numeric) putMember(behavior.target, String(Number(name) + args.length), incoming);
        for (let index = 0; index < args.length; index++) putMember(behavior.target, String(index), args[index]);
      } else if (behavior.kind === 'concat') {
        const combined = object(`concat:${position}`);
        let offset = 0;
        for (const sourceSet of [set(behavior.target), ...args]) for (const source of sourceSet) {
          invokeProxyTraps(set(source), ['get'], position);
          if (objects.has(source)) for (const [name, incoming] of [...objects.get(source)].sort((a, b) => Number(a[0]) - Number(b[0]))) {
            if (/^\d+$/.test(name)) putMember(combined, String(offset++), incoming);
          }
          else putMember(combined, String(offset++), set(source));
        }
        result.add(combined);
      } else if (behavior.kind === 'copy-within') {
        const values = iterateValues(behavior.target, position);
        const numeric = value => {
          const name = [...staticNames(value ?? set())][0];
          return /^-?\d+$/.test(name ?? '') ? Number(name) : undefined;
        };
        const normalize = (value, length, fallback) => {
          if (value === undefined) return fallback;
          return Math.min(Math.max(value < 0 ? length + value : value, 0), length);
        };
        const target = normalize(numeric(args[0]), values.length, 0);
        const start = normalize(numeric(args[1]), values.length, 0);
        const end = normalize(numeric(args[2]), values.length, values.length);
        for (const [offset, incoming] of values.slice(start, end).entries()) {
          if (target + offset < values.length) putMember(behavior.target, String(target + offset), incoming);
        }
        result.add(behavior.target);
      } else if (behavior.kind === 'fill') {
        const members = objects.get(behavior.target);
        for (const name of members?.keys() ?? []) if (/^\d+$/.test(name)) putMember(behavior.target, name, args[0] ?? set());
        result.add(behavior.target);
      } else if (behavior.kind === 'to-reversed') {
        const copied = object(`to-reversed:${position}`);
        for (const [offset, incoming] of [...iterateValues(behavior.target, position)].reverse().entries()) {
          putMember(copied, String(offset), incoming);
        }
        result.add(copied);
      } else if (behavior.kind === 'to-spliced') {
        const copied = object(`to-spliced:${position}`);
        const values = iterateValues(behavior.target, position);
        const number = (incoming, fallback) => {
          const name = staticNames(incoming ?? set())[0];
          return /^-?\d+$/.test(name ?? '') ? Number(name) : fallback;
        };
        const start = number(args[0], 0);
        const count = number(args[1], values.length - start);
        const combined = [...values.slice(0, start), ...args.slice(2), ...values.slice(start + count)];
        for (const [offset, incoming] of combined.entries()) putMember(copied, String(offset), incoming);
        result.add(copied);
      } else if (behavior.kind === 'slice' || behavior.kind === 'reverse') {
        const copied = object(`${behavior.kind}:${position}`);
        const values = iterateValues(behavior.target, position);
        const ordered = behavior.kind === 'reverse' ? [...values].reverse() : values;
        const firstName = [...staticNames(args[0] ?? set())][0];
        const lastName = [...staticNames(args[1] ?? set())][0];
        const first = behavior.kind === 'slice' && /^-?\d+$/.test(firstName ?? '') ? Number(firstName) : 0;
        const last = behavior.kind === 'slice' && /^-?\d+$/.test(lastName ?? '') ? Number(lastName) : ordered.length;
        for (const [offset, incoming] of ordered.slice(first, last).entries()) putMember(copied, String(offset), incoming);
        result.add(copied);
      } else if (behavior.kind === 'with') {
        const copied = object(`with:${position}`);
        const values = iterateValues(behavior.target, position);
        const names = staticNames(args[0] ?? set());
        const requested = /^-?\d+$/.test(names[0] ?? '') ? Number(names[0]) : 0;
        const replacement = requested < 0 ? values.length + requested : requested;
        for (const [offset, incoming] of values.entries()) {
          putMember(copied, String(offset), offset === replacement ? args[1] ?? set() : incoming);
        }
        result.add(copied);
      } else if (behavior.kind === 'flat') {
        const flattened = object(`flat:${position}`);
        let offset = 0;
        for (const incoming of iterateValues(behavior.target, position)) {
          let expanded = false;
          for (const source of incoming) if (objects.has(source)) {
            expanded = true;
            for (const nested of iterateValues(source, position)) putMember(flattened, String(offset++), nested);
          }
          if (!expanded) putMember(flattened, String(offset++), incoming);
        }
        result.add(flattened);
      } else if (behavior.kind === 'splice') {
        const removed = object(`splice:${position}`);
        const values = iterateValues(behavior.target, position);
        const firstName = [...staticNames(args[0] ?? set())][0];
        const countName = [...staticNames(args[1] ?? set())][0];
        const first = /^-?\d+$/.test(firstName ?? '') ? Number(firstName) : 0;
        const count = /^\d+$/.test(countName ?? '') ? Number(countName) : values.length - first;
        for (const [offset, incoming] of values.slice(first, first + count).entries()) {
          putMember(removed, String(offset), incoming);
        }
        result.add(removed);
      } else if (behavior.kind === 'pop') {
        const numeric = [...(objects.get(behavior.target)?.keys() ?? [])].filter(name => /^\d+$/.test(name)).sort((a, b) => Number(b) - Number(a));
        add(result, objects.get(behavior.target)?.get(numeric[0]) ?? set());
      } else if (behavior.kind === 'shift') add(result, objects.get(behavior.target)?.get('0') ?? set());
      else if (behavior.kind === 'at') {
        const names = staticNames(args[0] ?? set());
        for (const name of names) add(result, objects.get(behavior.target)?.get(name) ?? set());
      } else if (behavior.kind === 'find') {
        for (const [name, incoming] of objects.get(behavior.target) ?? []) if (/^\d+$/.test(name)) add(result, incoming);
      } else if (behavior.kind === 'map-get') {
        for (const name of staticNames(args[0] ?? set())) add(result, objects.get(behavior.target)?.get(name) ?? set());
        for (const key of args[0] ?? []) if (typeof key === 'string' && !key.startsWith('string:')) {
          add(result, objects.get(behavior.target)?.get(`@${key}`) ?? set());
        }
      } else if (behavior.kind === 'map-set') {
        for (const name of staticNames(args[0] ?? set())) putMember(behavior.target, name, args[1] ?? set());
        for (const key of args[0] ?? []) if (typeof key === 'string' && !key.startsWith('string:')) {
          putMember(behavior.target, `@${key}`, args[1] ?? set());
        }
        result.add(behavior.target);
      } else if (behavior.kind === 'set-add') {
        const next = [...(objects.get(behavior.target)?.keys() ?? [])].filter(name => /^\d+$/.test(name)).length;
        putMember(behavior.target, String(next), args[0] ?? set());
        result.add(behavior.target);
      } else if (behavior.kind === 'define-getter') {
        for (const name of coerceNames(args[0] ?? set(), position)) {
          const getterValues = set();
          for (const getter of args[1] ?? []) getterValues.add(callable('getter', getter, position));
          putMember(behavior.target, name, getterValues);
        }
      } else if (behavior.kind === 'lookup-getter') {
        for (const name of coerceNames(args[0] ?? set(), position)) {
          for (const getter of objects.get(behavior.target)?.get(name) ?? []) {
            const getterBehavior = behaviors.get(getter);
            if (getterBehavior?.kind === 'getter') result.add(getterBehavior.target);
          }
        }
      } else if (behavior.kind === 'callback') {
        const callbackArgs = behaviors.get(behavior.target)?.kind === 'promise'
          ? [behaviors.get(behavior.target).value ?? set()]
          : [];
        for (const callback of args[0] ?? []) add(result, invoke(set(callback), [], position, false, callbackArgs));
      } else if (behavior.kind === 'promise-finally') {
        for (const callback of args[0] ?? []) invoke(set(callback), [], position, false, []);
        const promise = `promise:finally:${position}`;
        behaviors.set(promise, {kind: 'promise', value: behaviors.get(behavior.target)?.value ?? set()});
        result.add(promise);
      } else if (['filter', 'sort', 'toSorted'].includes(behavior.kind)) {
        const copied = behavior.kind === 'sort' ? behavior.target : object(`${behavior.kind}:${position}`);
        const values = iterateValues(behavior.target, position);
        for (const incoming of values) for (const callback of args[0] ?? []) {
          invoke(set(callback), [], position, false, [incoming]);
        }
        for (const [offset, incoming] of values.entries()) putMember(copied, String(offset), incoming);
        result.add(copied);
      } else if (behavior.kind === 'collection-callback') {
        for (const incoming of iterateValues(behavior.target, position)) {
          for (const callback of args[0] ?? []) add(result, invoke(set(callback), [], position, false, [incoming]));
        }
      } else if (behavior.kind === 'for-each') {
        const values = behaviors.get(behavior.target)?.kind === 'map'
          ? [...(objects.get(behavior.target)?.values() ?? [])]
          : iterateValues(behavior.target, position);
        for (const incoming of values) {
          for (const callback of args[0] ?? []) add(result, invoke(set(callback), [], position, false, [incoming]));
        }
      } else if (behavior.kind === 'reduce') {
        for (const incoming of iterateValues(behavior.target, position)) {
          for (const callback of args[0] ?? []) add(result, invoke(set(callback), [], position, false, [set(), incoming]));
        }
      } else if (behavior.kind === 'string-replace') {
        for (const callback of args[1] ?? []) add(result, invoke(set(callback), [], position,
          false, [set(behavior.target)]));
      } else if (behavior.kind === 'string-match') {
        const matcher = getMember(args[0] ?? set(), ['symbol:match'], position);
        add(result, invoke(matcher, [], position, false, [set(behavior.target)]));
      } else if (behavior.kind === 'string-match-bound') {
        const matcher = getMember((behavior.boundArgs.length ? behavior.boundArgs : args)[0] ?? set(), ['symbol:match'], position);
        add(result, invoke(matcher, [], position, false, [behavior.receiver]));
      } else if (behavior.kind.startsWith('string-')) {
        coerceNames(args[0] ?? set(), position);
        if (behavior.kind === 'string-indexOf' || behavior.kind === 'string-lastIndexOf') {
          coerceNames(args[1] ?? set(), position);
        }
        result.add('string:true');
      } else if (behavior.kind === 'array-join') {
        coerceNames(args[0] ?? set(), position);
        result.add('string:');
      } else if (behavior.kind === 'array-includes') {
        coerceNames(args[1] ?? set(), position);
        result.add('string:true');
      } else if (behavior.kind === 'values-iterator') {
        const iterator = `iterator:object:${behavior.target}:${position}`;
        const kind = behaviors.get(behavior.target)?.kind === 'map' ? 'map-values-iterator' : 'object-iterator';
        behaviors.set(iterator, {kind, target: behavior.target});
        result.add(iterator);
      } else if (behavior.kind === 'entries-iterator') {
        const iterator = `iterator:entries:${behavior.target}:${position}`;
        behaviors.set(iterator, {kind: 'entries-iterator', target: behavior.target});
        result.add(iterator);
      } else if (behavior.kind === 'keys-iterator') {
        const iterator = `iterator:keys:${behavior.target}:${position}`;
        behaviors.set(iterator, {kind: 'keys-iterator', target: behavior.target});
        result.add(iterator);
      } else if (behavior.kind === 'iterator-next') {
        const response = object(`iteration:${behavior.target}:${position}`);
        const iterator = behaviors.get(behavior.target);
        if (iterator?.kind === 'object-iterator' || iterator?.kind === 'map-values-iterator') {
          const values = iterator.kind === 'map-values-iterator'
            ? [...(objects.get(iterator.target)?.values() ?? [])]
            : iterateValues(iterator.target, position);
          for (const incoming of values) putMember(response, 'value', incoming);
        } else if (iterator?.kind === 'entries-iterator') {
          let offset = 0;
          for (const [name, incoming] of objects.get(iterator.target) ?? []) {
            const pair = object(`map-entry:${position}:${offset++}`);
            const key = behaviors.get(iterator.target)?.kind === 'set' ? incoming : set(`string:${name.replace(/^@/, '')}`);
            putMember(pair, '0', key);
            putMember(pair, '1', incoming);
            putMember(response, 'value', set(pair));
          }
        } else if (iterator?.kind === 'keys-iterator') {
          for (const [name, incoming] of objects.get(iterator.target) ?? []) {
            const key = behaviors.get(iterator.target)?.kind === 'set' ? incoming : set(`string:${name.replace(/^@/, '')}`);
            putMember(response, 'value', key);
          }
        } else for (const range of functions.get(behavior.target)?.yields ?? []) {
            const yielded = evalRange(range[0], range[1]);
            if (range.star) {
              for (const source of yielded) for (const incoming of iterateValues(source, position)) putMember(response, 'value', incoming);
            } else putMember(response, 'value', yielded);
          }
        result.add(response);
      }
    }
    note(result);
    return result;
  };

  const invokeProxyTraps = (incoming, trapNames, position, trapArgs = []) => {
    let trapped = false;
    for (const candidate of incoming ?? []) {
      const proxy = behaviors.get(candidate);
      if (proxy?.kind !== 'proxy') continue;
      for (const handler of proxy.handler) for (const trapName of trapNames) {
        const traps = objects.get(handler)?.get(trapName) ?? set();
        if (traps.size) {
          trapped = true;
          invoke(traps, [], position, false, [proxy.target, ...trapArgs]);
        }
      }
    }
    return trapped;
  };

  const callBuiltin = (target, args, argumentRanges, position) => {
    const result = set();
    if (target === 'builtin:Object') return args[0] ?? result;
    if (target === 'builtin:String' || target === 'builtin:Number'
      || target === 'builtin:parseFloat' || target === 'builtin:parseInt'
      || target === 'builtin:encodeURI' || target === 'builtin:encodeURIComponent'
      || target === 'builtin:decodeURI' || target === 'builtin:decodeURIComponent') {
      coerceNames(args[0] ?? set(), position);
      result.add('string:coerced');
      return result;
    }
    if (/^builtin:String\.prototype\.(?:startsWith|endsWith|indexOf|lastIndexOf|includes)\.(?:call|apply)$/.test(target)) {
      const values = target.endsWith('.apply')
        ? [...(args[1] ?? [])].flatMap(source => iterateValues(source, position))
        : args.slice(1);
      coerceNames(values[0] ?? set(), position);
      coerceNames(values[1] ?? set(), position);
      result.add('string:true');
      return result;
    }
    if (target === 'builtin:String.prototype.match.call' || target === 'builtin:String.prototype.match.apply') {
      const values = target.endsWith('.apply')
        ? [...(args[1] ?? [])].flatMap(source => iterateValues(source, position))
        : args.slice(1);
      const matcher = getMember(values[0] ?? set(), ['symbol:match'], position);
      add(result, invoke(matcher, [], position, false, [args[0] ?? set()]));
      return result;
    }
    if (target === 'builtin:String.prototype.match') {
      const matcher = getMember(args[0] ?? set(), ['symbol:match'], position);
      add(result, invoke(matcher, [], position, false, [set('string:')]));
      return result;
    }
    if (target === 'builtin:String.prototype.match.bind'
      || target === 'builtin:String.prototype.match.bind.call'
      || target === 'builtin:String.prototype.match.bind.apply'
      || target === 'builtin:Function.prototype.bind.call'
      || target === 'builtin:Function.prototype.bind.apply') {
      const indirect = target !== 'builtin:String.prototype.match.bind';
      if (indirect && !(args[0] ?? set()).has('builtin:String.prototype.match')) return result;
      const boundArgs = target.endsWith('.apply')
        ? [...(args[1] ?? [])].flatMap(source => iterateValues(source, position))
        : indirect ? args.slice(1) : args;
      const bound = callable('string-match-bound', target, position);
      behaviors.set(bound, {kind: 'string-match-bound', receiver: boundArgs[0] ?? set(), boundArgs: boundArgs.slice(1)});
      result.add(bound);
      return result;
    }
    if (target === 'builtin:Array.prototype.join.call' || target === 'builtin:Array.prototype.join.apply') {
      const values = target.endsWith('.apply')
        ? [...(args[1] ?? [])].flatMap(source => iterateValues(source, position))
        : args.slice(1);
      coerceNames(values[0] ?? set(), position);
      result.add('string:');
      return result;
    }
    if (target === 'builtin:Array.prototype.concat.apply' || target === 'builtin:Array.prototype.concat.call') {
      const combined = object(`builtin-concat:${position}`);
      const values = target.endsWith('.apply')
        ? [...(args[1] ?? [])].flatMap(source => iterateValues(source, position))
        : args.slice(1);
      let offset = 0;
      for (const incoming of values) for (const source of incoming) {
        invokeProxyTraps(set(source), ['get'], position);
        if (objects.has(source)) {
          for (const [name, member] of [...objects.get(source)].sort((a, b) => Number(a[0]) - Number(b[0]))) {
            if (/^\d+$/.test(name)) putMember(combined, String(offset++), member);
          }
        } else putMember(combined, String(offset++), set(source));
      }
      result.add(combined);
      return result;
    }
    if (target === 'builtin:Proxy') {
      const proxy = `proxy:${position}`;
      behaviors.set(proxy, {kind: 'proxy', target: args[0] ?? set(), handler: args[1] ?? set()});
      result.add(proxy);
      return result;
    }
    if (target === 'builtin:Proxy.revocable') {
      const proxy = `proxy:${position}`;
      behaviors.set(proxy, {kind: 'proxy', target: args[0] ?? set(), handler: args[1] ?? set()});
      const record = object(`proxy-revocable:${position}`);
      putMember(record, 'proxy', set(proxy));
      result.add(record);
      return result;
    }
    if (target === 'builtin:Symbol.for') {
      for (const name of staticNames(args[0] ?? set())) result.add(`symbol:${name}`);
      return result;
    }
    if (target === 'builtin:Map' || target === 'builtin:WeakMap') {
      const map = object(`map:${position}`);
      behaviors.set(map, {kind: 'map'});
      for (const source of args[0] ?? []) for (const pairs of iterateValues(source, position)) for (const pair of pairs) {
        const keys = objects.get(pair)?.get('0') ?? set();
        for (const name of staticNames(keys)) putMember(map, name, objects.get(pair)?.get('1') ?? set());
        for (const key of keys) if (typeof key === 'string' && !key.startsWith('string:')) {
          putMember(map, `@${key}`, objects.get(pair)?.get('1') ?? set());
        }
      }
      result.add(map);
      return result;
    }
    if (target === 'builtin:Set' || target === 'builtin:WeakSet') {
      const created = object(`set:${position}`);
      behaviors.set(created, {kind: 'set'});
      let offset = 0;
      for (const source of args[0] ?? []) for (const incoming of iterateValues(source, position)) {
        putMember(created, String(offset++), incoming);
      }
      result.add(created);
      return result;
    }
    if (target === 'builtin:Function.prototype.call.call') return invoke(args[0] ?? set(), argumentRanges.slice(2), position);
    if (target === 'builtin:Promise') {
      invoke(args[0] ?? set(), [], position, false, [set(), set()]);
      const promise = `promise:${position}`;
      behaviors.set(promise, {kind: 'promise', value: set()});
      result.add(promise);
      return result;
    }
    if (target === 'builtin:queueMicrotask' || target === 'builtin:setTimeout' || target === 'builtin:setInterval') {
      invoke(args[0] ?? set(), [], position, false, []);
      return result;
    }
    if (target === 'builtin:WeakRef') {
      const reference = object(`weak-ref:${position}`);
      putMember(reference, 'deref', args[0] ?? set());
      result.add(reference);
      return result;
    }
    if (target === 'builtin:Promise.resolve' || target === 'builtin:Promise.reject') {
      add(result, args[0] ?? set());
      const promise = `promise:${position}`;
      behaviors.set(promise, {kind: 'promise', value: args[0] ?? set()});
      result.add(promise);
      return result;
    }
    if (target === 'builtin:Promise.all') {
      const aggregate = object(`promise-all:${position}`);
      let offset = 0;
      for (const source of args[0] ?? []) {
        if (objects.has(source)) {
          for (const incoming of iterateValues(source, position)) putMember(aggregate, String(offset++), incoming);
        } else putMember(aggregate, String(offset++), set(source));
      }
      const promise = `promise:${position}`;
      behaviors.set(promise, {kind: 'promise', value: set(aggregate)});
      result.add(promise);
      return result;
    }
    if (target === 'builtin:Promise.race' || target === 'builtin:Promise.any') {
      const value = set();
      for (const source of args[0] ?? []) {
        if (objects.has(source)) for (const incoming of iterateValues(source, position)) add(value, incoming);
        else value.add(source);
      }
      const promise = `promise:${position}`;
      behaviors.set(promise, {kind: 'promise', value});
      result.add(promise);
      return result;
    }
    if (target === 'builtin:Promise.allSettled') {
      const settled = object(`promise-all-settled:${position}`);
      let offset = 0;
      for (const source of args[0] ?? []) for (const incoming of iterateValues(source, position)) {
        const record = object(`promise-all-settled-record:${position}:${offset}`);
        putMember(record, 'value', incoming);
        putMember(settled, String(offset++), set(record));
      }
      const promise = `promise:${position}`;
      behaviors.set(promise, {kind: 'promise', value: set(settled)});
      result.add(promise);
      return result;
    }
    if (target === 'builtin:Array.of') {
      const created = object(`array-of:${position}`);
      for (const [index, incoming] of args.entries()) putMember(created, String(index), incoming);
      result.add(created);
      return result;
    }
    if (target === 'builtin:Array.from') {
      const created = object(`array-from:${position}`);
      let offset = 0;
      for (const source of args[0] ?? []) for (const incoming of iterateValues(source, position)) {
        let value = incoming;
        for (const callback of args[1] ?? []) value = invoke(set(callback), [], position, false, [incoming]);
        putMember(created, String(offset++), value);
      }
      result.add(created);
      return result;
    }
    if (target === 'builtin:Object.keys') {
      invokeProxyTraps(args[0], ['ownKeys', 'getOwnPropertyDescriptor'], position);
      const list = object(`keys:${position}`);
      let offset = 0;
      for (const source of args[0] ?? []) for (const name of objects.get(source)?.keys() ?? []) {
        putMember(list, String(offset++), set(`string:${name}`));
      }
      result.add(list);
      return result;
    }
    if (target === 'builtin:Object.hasOwn') {
      invokeProxyTraps(args[0], ['getOwnPropertyDescriptor'], position, [args[1] ?? set()]);
      return set('string:true');
    }
    if (target === 'builtin:Object.getOwnPropertyNames'
      || target === 'builtin:Object.getOwnPropertySymbols'
      || target === 'builtin:Reflect.ownKeys') {
      invokeProxyTraps(args[0], ['ownKeys'], position);
      const list = object(`own-keys:${position}`);
      let offset = 0;
      const symbolsOnly = target === 'builtin:Object.getOwnPropertySymbols';
      const namesOnly = target === 'builtin:Object.getOwnPropertyNames';
      for (const source of args[0] ?? []) for (const name of objects.get(source)?.keys() ?? []) {
        const symbolic = name.startsWith('symbol:');
        if ((symbolsOnly && !symbolic) || (namesOnly && symbolic)) continue;
        putMember(list, String(offset++), set(symbolic ? name : `string:${name}`));
      }
      result.add(list);
      return result;
    }
    if (target === 'builtin:Object.getPrototypeOf' || target === 'builtin:Reflect.getPrototypeOf') {
      invokeProxyTraps(args[0], ['getPrototypeOf'], position);
      for (const source of args[0] ?? []) add(result, prototypes.get(source) ?? set());
      return result;
    }
    if (target === 'builtin:Object.freeze' || target === 'builtin:Object.seal') {
      invokeProxyTraps(args[0], ['preventExtensions', 'ownKeys', 'defineProperty'], position);
      return args[0] ?? result;
    }
    if (target === 'builtin:Object.preventExtensions' || target === 'builtin:Reflect.preventExtensions') {
      invokeProxyTraps(args[0], ['preventExtensions'], position);
      return target.startsWith('builtin:Reflect') ? set('string:true') : args[0] ?? result;
    }
    if (target === 'builtin:Object.isFrozen' || target === 'builtin:Object.isSealed') {
      invokeProxyTraps(args[0], ['isExtensible'], position);
      return set('string:true');
    }
    if (target === 'builtin:Object.isExtensible' || target === 'builtin:Reflect.isExtensible') {
      invokeProxyTraps(args[0], ['isExtensible'], position);
      return set('string:true');
    }
    if (target === 'builtin:Object.create') {
      const created = object(`create:${position}`);
      if (!prototypes.has(created)) prototypes.set(created, set());
      for (const source of args[0] ?? []) if (objects.has(source)) add(prototypes.get(created), set(source));
      for (const descriptors of args[1] ?? []) for (const [name, descriptorValues] of objects.get(descriptors) ?? []) {
        for (const descriptor of descriptorValues) {
          const value = set(...(objects.get(descriptor)?.get('value') ?? set()));
          for (const getter of objects.get(descriptor)?.get('get') ?? []) value.add(callable('getter', getter, position));
          putMember(created, name, value);
        }
      }
      result.add(created);
      return result;
    }
    if (target === 'builtin:Object.values') {
      invokeProxyTraps(args[0], ['ownKeys', 'getOwnPropertyDescriptor', 'get'], position);
      const list = object(`values:${position}`);
      let offset = 0;
      for (const source of args[0] ?? []) for (const incoming of objects.get(source)?.values() ?? []) {
        putMember(list, String(offset++), incoming);
      }
      result.add(list);
      return result;
    }
    if (target === 'builtin:Object.assign') {
      invokeProxyTraps(args[0], ['set'], position);
      for (const sources of args.slice(1)) invokeProxyTraps(sources, ['ownKeys', 'getOwnPropertyDescriptor', 'get'], position);
      for (const destination of args[0] ?? []) if (objects.has(destination)) {
        for (const sources of args.slice(1)) for (const source of sources) copyObject(destination, source);
        result.add(destination);
      }
      return result;
    }
    if (target === 'builtin:Object.defineProperty') {
      invokeProxyTraps(args[0], ['defineProperty'], position, [args[1] ?? set(), args[2] ?? set()]);
      const names = coerceNames(args[1] ?? set(), position);
      for (const destination of args[0] ?? []) for (const descriptor of args[2] ?? []) {
        const value = set(...(objects.get(descriptor)?.get('value') ?? set()));
        for (const getter of objects.get(descriptor)?.get('get') ?? []) value.add(callable('getter', getter, position));
        for (const name of names) putMember(destination, name, value);
      }
      return args[0] ?? result;
    }
    if (target === 'builtin:Object.defineProperties') {
      invokeProxyTraps(args[0], ['defineProperty'], position);
      for (const destination of args[0] ?? []) for (const descriptors of args[1] ?? []) {
        for (const [name, descriptorValues] of objects.get(descriptors) ?? []) for (const descriptor of descriptorValues) {
          const value = set(...(objects.get(descriptor)?.get('value') ?? set()));
          for (const getter of objects.get(descriptor)?.get('get') ?? []) value.add(callable('getter', getter, position));
          putMember(destination, name, value);
        }
      }
      return args[0] ?? result;
    }
    if (target === 'builtin:Object.setPrototypeOf' || target === 'builtin:Reflect.setPrototypeOf') {
      invokeProxyTraps(args[0], ['setPrototypeOf'], position, [args[1] ?? set()]);
      for (const destination of args[0] ?? []) if (objects.has(destination)) {
        if (!prototypes.has(destination)) prototypes.set(destination, set());
        for (const source of args[1] ?? []) if (objects.has(source)) add(prototypes.get(destination), set(source));
      }
      return target === 'builtin:Reflect.setPrototypeOf' ? set('string:true') : args[0] ?? result;
    }
    if (target === 'builtin:Object.fromEntries') {
      const created = object(`fromEntries:${position}`);
      for (const source of args[0] ?? []) for (const pairs of objects.get(source)?.values() ?? []) for (const pair of pairs) {
        for (const name of coerceNames(objects.get(pair)?.get('0') ?? set(), position)) putMember(created, name, objects.get(pair)?.get('1') ?? set());
      }
      result.add(created);
      return result;
    }
    if (target === 'builtin:Object.entries') {
      invokeProxyTraps(args[0], ['ownKeys', 'getOwnPropertyDescriptor', 'get'], position);
      const list = object(`entries:${position}`);
      let offset = 0;
      for (const source of args[0] ?? []) for (const [name, incoming] of objects.get(source) ?? []) {
        const pair = object(`entry:${position}:${offset}`);
        putMember(pair, '0', set(`string:${name}`));
        putMember(pair, '1', incoming);
        putMember(list, String(offset++), set(pair));
      }
      result.add(list);
      return result;
    }
    if (target === 'builtin:Object.getOwnPropertyDescriptor' || target === 'builtin:Reflect.getOwnPropertyDescriptor') {
      invokeProxyTraps(args[0], ['getOwnPropertyDescriptor'], position, [args[1] ?? set()]);
      const descriptor = object(`descriptor:${position}`);
      putMember(descriptor, 'value', getMember(args[0] ?? set(), coerceNames(args[1] ?? set(), position), position));
      result.add(descriptor);
      return result;
    }
    if (target === 'builtin:Object.getOwnPropertyDescriptors') {
      invokeProxyTraps(args[0], ['ownKeys', 'getOwnPropertyDescriptor'], position);
      const descriptors = object(`descriptors:${position}`);
      for (const source of args[0] ?? []) {
        if (source === 'cap:global') {
          const descriptor = object(`descriptor:${position}:fetch`);
          putMember(descriptor, 'value', set('cap:fetch'));
          putMember(descriptors, 'fetch', set(descriptor));
        }
        for (const [name, incoming] of objects.get(source) ?? []) {
          const descriptor = object(`descriptor:${position}:${name}`);
          putMember(descriptor, 'value', incoming);
          putMember(descriptors, name, set(descriptor));
        }
      }
      result.add(descriptors);
      return result;
    }
    if (target === 'builtin:Reflect.set') {
      invokeProxyTraps(args[0], ['set'], position, [args[1] ?? set(), args[2] ?? set()]);
      for (const destination of args[0] ?? []) for (const name of coerceNames(args[1] ?? set(), position)) putMember(destination, name, args[2] ?? set());
      return set('string:true');
    }
    if (target === 'builtin:Reflect.defineProperty') {
      invokeProxyTraps(args[0], ['defineProperty'], position, [args[1] ?? set(), args[2] ?? set()]);
      const names = coerceNames(args[1] ?? set(), position);
      for (const destination of args[0] ?? []) for (const descriptor of args[2] ?? []) {
        const value = set(...(objects.get(descriptor)?.get('value') ?? set()));
        for (const getter of objects.get(descriptor)?.get('get') ?? []) value.add(callable('getter', getter, position));
        for (const name of names) putMember(destination, name, value);
      }
      return set('string:true');
    }
    if (target === 'builtin:Reflect.get') return getMember(args[0] ?? set(), coerceNames(args[1] ?? set(), position), position);
    if (target === 'builtin:Reflect.has') {
      invokeProxyTraps(args[0], ['has'], position, [args[1] ?? set()]);
      return set('string:true');
    }
    if (target === 'builtin:Reflect.deleteProperty') {
      invokeProxyTraps(args[0], ['deleteProperty'], position, [args[1] ?? set()]);
      return set('string:true');
    }
    if (target === 'builtin:Object.groupBy' || target === 'builtin:Map.groupBy') {
      const grouped = object(`group-by:${position}`);
      if (target === 'builtin:Map.groupBy') behaviors.set(grouped, {kind: 'map'});
      for (const source of args[0] ?? []) for (const incoming of iterateValues(source, position)) {
        const keys = set();
        for (const callback of args[1] ?? []) add(keys, invoke(set(callback), [], position, false, [incoming]));
        for (const name of staticNames(keys)) {
          const bucket = objects.get(grouped)?.get(name)?.values().next().value ?? object(`group-by:${position}:${name}`);
          const next = [...(objects.get(bucket)?.keys() ?? [])].filter(key => /^\d+$/.test(key)).length;
          putMember(bucket, String(next), incoming);
          putMember(grouped, name, set(bucket));
        }
      }
      result.add(grouped);
      return result;
    }
    if (target === 'builtin:Reflect.apply' || target === 'builtin:Reflect.construct') {
      return invoke(args[0] ?? set(), [], position, target.endsWith('construct'));
    }
    return result;
  };

  evalRange = (rawStart, rawEnd) => {
    if (rawStart === undefined || rawEnd === undefined || rawStart > rawEnd) return set();
    let [start, end] = unwrap(rawStart, rawEnd);
    if (start > end) return set();
    const sequence = split(start, end);
    if (sequence.length > 1) {
      for (const [first, last] of sequence.slice(0, -1)) evalRange(first, last);
      return evalRange(...sequence.at(-1));
    }
    const logical = topLevel(start, end, ['||', '&&', '??']);
    if (logical !== -1) {
      const result = evalRange(start, logical - 1);
      add(result, evalRange(logical + 1, end));
      return result;
    }
    const question = topLevel(start, end, ['?']);
    if (question !== -1) {
      const colon = topLevel(question + 1, end, [':']);
      if (colon !== -1) {
        evalRange(start, question - 1);
        const result = evalRange(question + 1, colon - 1);
        add(result, evalRange(colon + 1, end));
        return result;
      }
    }
    const arrow = topLevel(start, end, ['=>']);
    if (arrow !== -1) return set(functionAt.get(arrow));
    let construct = false;
    let awaited = false;
    while (['await', 'void', 'yield', 'new'].includes(tokens[start]?.value)) {
      if (tokens[start]?.value === 'new') construct = true;
      if (tokens[start]?.value === 'await') awaited = true;
      start++;
    }
    if (tokens[start]?.value === 'async' && tokens[start + 1]?.value === 'function') start++;
    if (start > end) return set();
    let current = set();
    let cursor = start;
    if (tokens[cursor]?.value === '(') {
      const close = model.pairs.get(cursor);
      if (close === undefined || close > end) return set();
      current = evalRange(cursor + 1, close - 1);
      cursor = close + 1;
    } else if (tokens[cursor]?.value === '[' || tokens[cursor]?.value === '{') {
      const close = model.pairs.get(cursor);
      if (close === undefined || close > end) return set();
      const container = object(`literal:${cursor}`);
      const array = tokens[cursor].value === '[';
      let offset = 0;
      for (const [itemStart, itemEnd] of split(cursor + 1, close - 1)) {
        if (tokens[itemStart]?.value === '...') {
          for (const source of evalRange(itemStart + 1, itemEnd)) if (objects.has(source)) {
            if (array) {
              for (const incoming of iterateValues(source, itemStart)) putMember(container, String(offset++), incoming);
            } else copyObject(container, source);
          }
          continue;
        }
        if (array) putMember(container, String(offset++), evalRange(itemStart, itemEnd));
        else {
          const colon = topLevel(itemStart, itemEnd, [':']);
          const keyEnd = colon === -1 ? itemStart : colon - 1;
          let methodKey = itemStart;
          let accessor = null;
          if (['get', 'set'].includes(tokens[methodKey]?.value) && methodAt.has(methodKey + 1)) {
            accessor = tokens[methodKey].value;
            methodKey++;
          }
          const method = methodAt.get(methodKey);
          const methodKeyEnd = method && tokens[methodKey]?.value === '['
            ? model.pairs.get(methodKey) ?? methodKey : methodKey;
          const names = propertyNames(method ? methodKey : itemStart, method ? methodKeyEnd : keyEnd);
          const incoming = method
            ? set(accessor === 'get' ? callable('getter', method, methodKey) : method)
            : evalRange(colon === -1 ? itemStart : colon + 1, itemEnd);
          for (const name of names) putMember(container, name, incoming);
        }
      }
      current.add(container);
      cursor = close + 1;
    } else if (tokens[cursor]?.value === 'function') {
      current.add(functionAt.get(cursor));
      cursor = (functions.get(functionAt.get(cursor))?.end ?? cursor) + 1;
    } else if (tokens[cursor]?.value === 'class') {
      current.add(classAt.get(cursor));
      cursor++;
      } else if (tokens[cursor]?.type === 'dynamic-template') {
      const templateClose = tokens[end]?.value === '}' ? end : -1;
        current = templateClose > cursor + 1 ? evalRange(cursor + 1, templateClose - 1)
          : cursor < end ? evalRange(cursor + 1, end) : set();
        coerceNames(current, cursor);
      cursor = end + 1;
    } else if (tokens[cursor]?.type === 'literal') {
      if (tokens[cursor].value !== null) current.add(`string:${tokens[cursor].value}`);
      cursor++;
    } else if (tokens[cursor]?.type === 'number') {
      current.add(`string:${tokens[cursor].value}`);
      cursor++;
    } else if (tokens[cursor]?.type === 'identifier') {
      const name = tokens[cursor].value;
      if (name === 'arguments' && model.isUnboundReference(cursor, name)) {
        const record = containingFunction(cursor);
        const argumentObject = record && functionArguments.get(record.atom);
        if (argumentObject) current.add(argumentObject);
      } else if (model.isUnboundReference(cursor, name)) {
        const bases = {fetch: 'cap:fetch', process: 'cap:process', require: 'cap:require', module: 'cap:module', globalThis: 'cap:global'};
        if (bases[name]) current.add(bases[name]);
        else if (name === 'this') {
          const record = containingFunction(cursor);
          add(current, record ? functionThis.get(record.atom) ?? set() : set());
          const staticClass = containingStaticClass(cursor);
          if (staticClass) current.add(staticClass);
        } else if (name === 'super') {
          const record = containingFunction(cursor);
          const owner = record && methodOwners.get(record.atom);
          if (owner) {
            materializeClass(owner.classAtom);
            for (const parent of behaviors.get(owner.classAtom)?.parents ?? []) {
              current.add(owner.isStatic ? parent : behaviors.get(parent)?.target);
            }
          }
        } else if (['Object', 'Reflect', 'Promise', 'Array', 'Map', 'WeakMap', 'Set', 'WeakSet', 'Proxy', 'Function', 'Symbol',
          'String', 'Number', 'parseFloat', 'parseInt', 'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent',
          'WeakRef', 'queueMicrotask', 'setTimeout', 'setInterval'].includes(name)) current.add(`builtin:${name}`);
      } else add(current, bindingValues(cursor, name));
      cursor++;
    } else return set();
    current.delete(undefined);
    while (cursor <= end) {
      if (tokens[cursor]?.value === '?.' && tokens[cursor + 1]?.value === '(') cursor++;
      if (tokens[cursor]?.value === '(') {
        const call = callArguments(tokens, model.pairs, cursor);
        if (!call || call.close > end) break;
        const args = call.ranges.map(([first, last]) => evalRange(first, last));
        const built = set();
        for (const target of current) {
          if (typeof target === 'string' && target.startsWith('builtin:')) add(built, callBuiltin(target, args, call.ranges, cursor));
          else add(built, invoke(set(target), call.ranges, cursor, construct));
        }
        construct = false;
        current = built;
        cursor = call.close + 1;
        continue;
      }
      if (tokens[cursor]?.type === 'literal' || tokens[cursor]?.type === 'dynamic-template') {
        if (tokens[cursor].type === 'dynamic-template') {
          current = invoke(current, [], cursor, false, [set(), evalRange(cursor + 1, end)]);
          cursor = end + 1;
        } else {
          current = invoke(current, [], cursor, false, [set()]);
          cursor++;
        }
        continue;
      }
      let names;
      if (['.', '?.'].includes(tokens[cursor]?.value) && tokens[cursor + 1]?.type === 'identifier') {
        names = [tokens[cursor + 1].value];
        cursor += 2;
      } else if (tokens[cursor]?.value === '.' && tokens[cursor + 1]?.value === '#' && tokens[cursor + 2]?.type === 'identifier') {
        names = [`#${tokens[cursor + 2].value}`];
        cursor += 3;
      } else if (tokens[cursor]?.value === '[') {
        const close = model.pairs.get(cursor);
        if (close === undefined || close > end) break;
        names = coerceNames(evalRange(cursor + 1, close - 1), cursor);
        cursor = close + 1;
      } else break;
      current = getMember(current, names, cursor);
    }
    if (awaited) {
      const settled = set();
      for (const atom of current) {
        const behavior = behaviors.get(atom);
        add(settled, behavior?.kind === 'promise' ? behavior.value ?? set() : set(atom));
      }
      current = settled;
    }
    note(current);
    return current;
  };

  coerceNames = (incoming, position = 0) => {
    const names = new Set(staticNames(incoming));
    for (const atom of incoming ?? []) {
      if (typeof atom === 'string' && atom.startsWith('symbol:')) names.add(atom);
      if (!objects.has(atom)) continue;
      for (const conversionName of ['symbol:toPrimitive', 'toString', 'valueOf']) {
        const conversions = getMember(set(atom), [conversionName], position);
        for (const value of invoke(conversions, [], position)) {
          if (typeof value === 'string' && value.startsWith('string:')) names.add(value.slice('string:'.length));
        }
      }
    }
    return [...names];
  };
  iterateValues = (source, position = 0) => {
    if (behaviors.get(source)?.kind === 'map-values-iterator') {
      return [...(objects.get(behaviors.get(source).target)?.values() ?? [])];
    }
    if (behaviors.get(source)?.kind === 'map') {
      const values = [];
      let offset = 0;
      for (const [name, incoming] of objects.get(source) ?? []) {
        const pair = object(`iterated-map-entry:${position}:${offset++}`);
        putMember(pair, '0', name.startsWith('@') ? set(name.slice(1)) : set(`string:${name}`));
        putMember(pair, '1', incoming);
        values.push(set(pair));
      }
      return values;
    }
    if (behaviors.get(source)?.kind === 'object-iterator') return iterateValues(behaviors.get(source).target, position);
    if (behaviors.get(source)?.kind === 'entries-iterator') {
      const values = [];
      let offset = 0;
      for (const [name, incoming] of objects.get(behaviors.get(source).target) ?? []) {
        const pair = object(`iterated-entry:${position}:${offset++}`);
        const key = behaviors.get(behaviors.get(source).target)?.kind === 'set'
          ? incoming : set(`string:${name.replace(/^@/, '')}`);
        putMember(pair, '0', key);
        putMember(pair, '1', incoming);
        values.push(set(pair));
      }
      return values;
    }
    if (typeof source === 'string' && source.startsWith('iterator:')) {
      const target = source.slice('iterator:'.length);
      const values = [];
      for (const range of functions.get(target)?.yields ?? []) {
        const yielded = evalRange(range[0], range[1]);
        if (range.star) {
          for (const nested of yielded) values.push(...iterateValues(nested, position));
        } else values.push(yielded);
      }
      return values;
    }
    const numeric = [...(objects.get(source)?.entries() ?? [])]
      .filter(([name]) => /^\d+$/.test(name)).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, value]) => value);
    if (numeric.length) return numeric;
    const rawIteratorFunctions = objects.get(source)?.get('symbol:iterator') ?? set();
    const iteratorFunctions = set();
    for (const iteratorFunction of rawIteratorFunctions) {
      const getter = behaviors.get(iteratorFunction);
      if (getter?.kind === 'getter') add(iteratorFunctions, invoke(set(getter.target), [], position));
      else iteratorFunctions.add(iteratorFunction);
    }
    const values = [];
    for (const iteratorFunction of iteratorFunctions) {
      const iterators = invoke(set(iteratorFunction), [], position);
      for (const iterator of iterators) {
        if (typeof iterator === 'string' && iterator.startsWith('iterator:')) {
          const target = iterator.slice('iterator:'.length);
          for (const range of functions.get(target)?.yields ?? []) values.push(evalRange(range[0], range[1]));
        } else if (objects.has(iterator)) {
          const nextFunctions = getMember(set(iterator), ['next'], position);
          const nextRecords = invoke(nextFunctions, [], position);
          for (const record of nextRecords) add(values, objects.get(record)?.get('value') ?? set());
        }
      }
    }
    return values;
  };
  materializeClass = atom => {
    const behavior = behaviors.get(atom);
    if (!behavior || behavior.kind !== 'class') return;
    if (behavior.parentRange) {
      for (const parent of evalRange(...behavior.parentRange)) {
        const parentBehavior = behaviors.get(parent);
        if (parentBehavior?.kind === 'class') {
          materializeClass(parent);
          if (!behavior.parents) behavior.parents = set();
          add(behavior.parents, set(parent));
          if (!prototypes.has(behavior.target)) prototypes.set(behavior.target, set());
          add(prototypes.get(behavior.target), set(parentBehavior.target));
          if (!prototypes.has(atom)) prototypes.set(atom, set());
          add(prototypes.get(atom), set(parent));
        }
      }
    }
    for (const field of [...behavior.fields, ...behavior.staticFields]) {
      if (field.names.length === 0) field.names = propertyNames(...field.keyRange);
    }
    for (const method of behavior.methods ?? []) {
      if (method.names.length === 0) method.names = propertyNames(...method.keyRange);
      const target = method.isStatic ? atom : behavior.target;
      const value = method.accessor === 'get'
        ? callable('getter', method.method, method.keyRange[0]) : method.method;
      for (const name of method.names) putMember(target, name, set(value));
    }
    for (const field of behavior.staticFields) for (const name of field.names) {
      putMember(atom, name, set(callable('deferred-field', `${field.range[0]}:${field.range[1]}`, field.keyRange[0])));
    }
  };

  const assignmentEnd = operator => expressionEnd(operator + 1);
  const expressionStartBefore = end => {
    let start = end;
    while (start > 0 && ![';', '{', '}', ',', '='].includes(tokens[start - 1]?.value)) start--;
    return start;
  };
  const processAssignments = () => {
    for (const declarator of model.declarators) {
      if (!declarator.initializer) continue;
      bindPattern(...declarator.pattern, evalRange(...declarator.initializer), declarator.initializer[0], `declaration:${declarator.pattern[0]}`);
    }
    for (let operator = 0; operator < tokens.length; operator++) {
      if (!['=', '||=', '??=', '&&='].includes(tokens[operator]?.value)) continue;
      const end = assignmentEnd(operator);
      if (end < operator + 1) continue;
      const incoming = evalRange(operator + 1, end);
      const left = operator - 1;
      let propertyNames = [];
      let baseEnd;
      if (['}', ']'].includes(tokens[left]?.value)) {
        const open = model.pairs.get(left);
        if (open === undefined) continue;
        const previous = tokens[open - 1]?.value;
        if (tokens[left]?.value === '}' || !previous || ['(', '{', '[', ';', ',', '='].includes(previous)) {
          bindPattern(open, left, incoming, operator + 1, `assignment:${open}`);
          continue;
        }
        propertyNames = staticNames(evalRange(open + 1, left - 1));
        baseEnd = open - 1;
      } else if (tokens[left]?.type === 'identifier' && ['.', '?.'].includes(tokens[left - 1]?.value)) {
        propertyNames = [tokens[left].value];
        baseEnd = left - 2;
      } else if (tokens[left]?.type === 'identifier') {
        putBinding(left, incoming);
        continue;
      } else continue;
      const baseStart = expressionStartBefore(baseEnd);
      for (const base of evalRange(baseStart, baseEnd)) {
        for (const name of propertyNames) putMember(base, name, incoming);
      }
    }
    for (let index = 0; index < tokens.length; index++) {
      if (tokens[index]?.value !== 'for') continue;
      const open = tokens[index + 1]?.value === 'await' ? index + 2 : index + 1;
      if (tokens[open]?.value !== '(') continue;
      const close = model.pairs.get(open);
      if (close === undefined) continue;
      const of = topLevel(open + 1, close - 1, ['of']);
      if (of === -1) continue;
      let patternStart = open + 1;
      if (['const', 'let', 'var'].includes(tokens[patternStart]?.value)) patternStart++;
      const incoming = set();
      for (const source of evalRange(of + 1, close - 1)) {
        if (behaviors.get(source)?.kind === 'map') {
          let offset = 0;
          for (const [name, value] of objects.get(source) ?? []) {
            const pair = object(`for-of-map-entry:${index}:${offset++}`);
            putMember(pair, '0', set(`string:${name.replace(/^@/, '')}`));
            putMember(pair, '1', value);
            incoming.add(pair);
          }
        } else for (const value of iterateValues(source, of)) add(incoming, value);
      }
      bindPattern(patternStart, of - 1, incoming, of + 1, `for-of:${index}`);
    }
  };

  for (let pass = 0; pass < 24; pass++) {
    const before = revision;
    processAssignments();
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      const relevantIdentifier = token?.type === 'identifier'
        && (model.isUnboundReference(index, token.value)
          ? ['fetch', 'process', 'require', 'module', 'globalThis', 'Object', 'Reflect', 'Promise', 'Array', 'Map', 'WeakMap', 'Set', 'WeakSet', 'Proxy', 'Function', 'Symbol',
            'String', 'Number', 'parseFloat', 'parseInt', 'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent',
            'WeakRef', 'queueMicrotask', 'setTimeout', 'setInterval'].includes(token.value)
          : bindingValues(index, token.value).size > 0);
      const groupedChain = ['(', '[', '{'].includes(token?.value)
        && (model.pairs.get(index) ?? tokens.length) < tokens.length - 1;
      const literalChain = token?.type === 'literal'
        && ['.', '?.', '['].includes(tokens[index + 1]?.value);
      const templateChain = token?.type === 'dynamic-template';
      if (!relevantIdentifier && !groupedChain && !literalChain && !templateChain && !['await', 'void', 'new'].includes(token?.value)) continue;
      evalRange(index, expressionEnd(index));
    }
    for (let index = 0; index < tokens.length; index++) {
      if (tokens[index]?.value === 'in') {
        invokeProxyTraps(evalRange(index + 1, expressionEnd(index + 1)), ['has'], index);
      }
      if (tokens[index]?.value === 'delete') {
        const start = index + 1;
        const end = expressionEnd(start);
        let member = -1;
        for (let cursor = start; cursor <= end; cursor++) {
          if (['(', '[', '{'].includes(tokens[cursor]?.value)) {
            cursor = model.pairs.get(cursor) ?? cursor;
            continue;
          }
          if (tokens[cursor]?.value === '.' && tokens[cursor + 1]?.type === 'identifier') member = cursor;
        }
        if (member !== -1) invokeProxyTraps(evalRange(start, member - 1), ['deleteProperty'], index);
      }
    }
    if (revision === before) break;
  }
  return findings;
}

function rangeSpecifier(tokens, range) {
  if (!range) return null;
  const value = staticString(tokens, range[0], range[1]);
  return {value, dynamic: value === null};
}

function dependencySpecifiers(tokens, model = analyzeTokens(tokens), flow = null) {
  const specifiers = [];
  const capabilities = capabilityAnalysis(tokens, model);
  const addRange = range => {
    const specifier = rangeSpecifier(tokens, range);
    if (specifier) specifiers.push(specifier);
  };
  const statementEnd = start => {
    const relative = tokens.slice(start).findIndex(token => token.value === ';');
    return relative === -1 ? tokens.length : start + relative;
  };
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type === 'identifier' && token.value === 'import') {
      if (tokens[index + 1]?.value === '.') continue;
      if (tokens[index + 1]?.value === '(') {
        addRange(callArguments(tokens, model.pairs, index + 1)?.ranges[0]);
        continue;
      }
      if (tokens[index + 1]?.type === 'literal' || tokens[index + 1]?.type === 'dynamic-template') {
        addRange([index + 1, index + 1]);
        continue;
      }
      const end = statementEnd(index + 1);
      const from = tokens.findIndex((candidate, candidateIndex) => candidateIndex > index
        && candidateIndex < end && candidate.type === 'identifier' && candidate.value === 'from');
      if (from !== -1) addRange([from + 1, from + 1]);
      continue;
    }
    if (token.type === 'identifier' && token.value === 'export') {
      const end = statementEnd(index + 1);
      const from = tokens.findIndex((candidate, candidateIndex) => candidateIndex > index
        && candidateIndex < end && candidate.type === 'identifier' && candidate.value === 'from');
      if (from !== -1) addRange([from + 1, from + 1]);
      continue;
    }
    const capability = capabilities.capabilityAt(index);
    if (capability?.kind === 'require' || capability?.kind === 'dynamicModule') {
      const invoked = capabilities.invocationAfter(capability.end);
      if (capability.kind === 'dynamicModule' && invoked) {
        specifiers.push({value: null, dynamic: true});
        continue;
      }
      if (invoked?.kind === 'direct') addRange(invoked.call?.ranges[0]);
      else if (invoked?.kind === 'call') addRange(invoked.call?.ranges[1]);
      else if (invoked?.kind === 'apply') {
        const range = invoked.call?.ranges[1];
        if (range && tokens[range[0]]?.value === '[' && model.pairs.get(range[0]) === range[1]) {
          addRange([range[0] + 1, range[1] - 1]);
        } else addRange(null);
      } else if (invoked?.kind === 'bind-call') addRange(invoked.call?.ranges[0]);
    }
    if (model.isUnboundReference(index, 'Reflect')) {
      const member = readMember(tokens, model.pairs, index + 1);
      const call = ['apply', 'construct'].includes(member?.name)
        ? callArguments(tokens, model.pairs, member.end + 1) : null;
      const target = call?.ranges[0];
      const argumentArray = call?.ranges[member?.name === 'apply' ? 2 : 1];
      if (capabilities.exactCapability(target) === 'require' && argumentArray
        && tokens[argumentArray[0]]?.value === '[' && tokens[argumentArray[1]]?.value === ']') {
        addRange([argumentArray[0] + 1, argumentArray[1] - 1]);
      }
    }
  }
  if ((flow ?? flowCapabilityFindings(tokens, model)).dependency) specifiers.push({value: null, dynamic: true});
  return specifiers;
}

function hasExternalEffect(tokens, model = analyzeTokens(tokens), flow = null) {
  if ((flow ?? flowCapabilityFindings(tokens, model)).effect) return true;
  const capabilities = capabilityAnalysis(tokens, model);
  for (let index = 0; index < tokens.length; index++) {
    // The identity module never needs the ambient fetch capability. Reject a
    // reference even if an indirect callback/spread form escapes flow tracing.
    if (model.isUnboundReference(index, 'fetch')) return true;
    const capability = capabilities.capabilityAt(index);
    if (['processEnv', 'dynamicProcess'].includes(capability?.kind)) return true;
    if (['fetch', 'dynamicGlobal'].includes(capability?.kind)
      && capabilities.invocationAfter(capability.end)) return true;
    if (model.isUnboundReference(index, 'Reflect')) {
      const member = readMember(tokens, model.pairs, index + 1);
      const call = ['apply', 'construct'].includes(member?.name)
        ? callArguments(tokens, model.pairs, member.end + 1) : null;
      const target = call?.ranges[0];
      if (capabilities.exactCapability(target) === 'fetch') return true;
    }
  }
  return false;
}

const syntaxValidated = new Set();
function validateModuleSyntax(source, file) {
  const identity = sha256(source);
  if (syntaxValidated.has(identity)) return;
  const checked = spawnSync(process.execPath, ['--check', '--input-type=module'], {
    input: source,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024
  });
  if (checked.error || checked.status !== 0) throw Error(`G2_SOURCE_SYNTAX:${file}`);
  syntaxValidated.add(identity);
}

export function validateExecutableSurface(sources) {
  const required = {
    'product-os/identity/schema.mjs': [
      /export\s+const\s+SCHEMA_VERSIONS\b/,
      /export\s+function\s+validateHumanIdentity\b/,
      /export\s+function\s+validateServiceIdentity\b/,
      /export\s+function\s+validateMembership\b/,
      /export\s+function\s+validateRoleEvidence\b/,
      /export\s+function\s+validateSessionEvidence\b/
    ],
    'product-os/identity/authority.mjs': [
      /export\s+class\s+AuthorityDeniedError\b/,
      /export\s+function\s+computeEvidenceDigest\b/,
      /export\s+function\s+createAuthorityDeriver\b/
    ],
    'product-os/identity/index.mjs': [/export\s*\{/]
  };
  for (const [file, patterns] of Object.entries(required)) {
    const source = sources[file];
    if (typeof source !== 'string') throw Error(`G2_SOURCE_MISSING:${file}`);
    validateModuleSyntax(source, file);
    const code = executableCode(source);
    const missing = patterns.some(pattern => !pattern.test(code));
    if (missing && /\bif\s*\(\s*(?:false|0|Boolean\s*\(\s*0\s*\))\s*\)/.test(code)) {
      throw Error(`G2_SOURCE_DEAD_LOOKALIKE:${file}`);
    }
    if (missing) throw Error(`G2_SOURCE_COMMENT_LOOKALIKE:${file}`);
  }
  const runtime = Object.entries(sources).filter(([file]) => file.startsWith('product-os/identity/') && file.endsWith('.mjs'));
  for (const [file, source] of runtime) {
    const tokens = executableTokens(source);
    const model = analyzeTokens(tokens);
    const flow = flowCapabilityFindings(tokens, model);
    const imports = dependencySpecifiers(tokens, model, flow);
    if (imports.some(item => item.dynamic || (item.value !== 'node:crypto' && !item.value?.startsWith('./')))) {
      throw Error(`G2_DEPENDENCY:${file}`);
    }
    if (hasExternalEffect(tokens, model, flow)) {
      throw Error(`G2_EXTERNAL_EFFECT_SURFACE:${file}`);
    }
  }
  return true;
}

const excludedLabels = Object.freeze([
  ['mo', 'mo'].join(''),
  ['leg', 'acy'].join(''),
  ['pro', 'vider'].join(''),
  ['cus', 'tomer'].join('')
]);

export function validateGenericity(sources) {
  for (const [file, source] of Object.entries(sources).filter(([file]) => file.startsWith('product-os/identity/'))) {
    const lowered = source.toLowerCase();
    for (const label of excludedLabels) if (lowered.includes(label)) throw Error(`G2_GENERICITY:${file}`);
  }
  return true;
}

const exactKeys = (value, expected, code) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error(code);
  const actual = Object.keys(value).sort();
  const keys = [...expected].sort();
  if (actual.length !== keys.length || actual.some((key, index) => key !== keys[index])) throw Error(code);
};

const OBSOLETE_LIFECYCLE = /(?:source_candidate_awaiting_independent_review|pending_fresh_independent_review|\b(?:fresh\s+)?(?:independent\s+)?review\s+is\s+pending\b|\bawaiting\s+(?:fresh\s+)?independent\s+review\b)/i;
const FALSE_ZERO_EFFECT = /(?:unintended[\s_-]*effects?\s*(?::|=|is)\s*(?:0|zero|none)|\b(?:zero|no)\s+unintended\s+effects?\b)/i;
const FALSE_NO_CONTACT = /(?:provider[\s_-]*contact\s*(?::|=|is)\s*(?:0|false|none|no)|external[\s_-]*contact\s*(?::|=|is)\s*(?:0|false|none|no)|\bno[\s-]+provider[\s-]+contact\b)/i;

function normalizeGuardText(value) {
  const named = {lowbar: '_', hyphen: '-', dash: '-', minus: '-', nbsp: ' '};
  const decoded = value.replace(/&(?:#(?:x[0-9a-f]+|[0-9]+)|lowbar|hyphen|dash|minus|nbsp);/gi, entity => {
    if (!entity.startsWith('&#')) return named[entity.slice(1, -1).toLowerCase()] ?? entity;
    const token = entity.slice(2, -1);
    const codePoint = token[0]?.toLowerCase() === 'x'
      ? Number.parseInt(token.slice(1), 16)
      : Number.parseInt(token, 10);
    const bounded = codePoint === 0x2d || codePoint === 0x5f || codePoint === 0xa0
      || (codePoint >= 0x2010 && codePoint <= 0x2015) || codePoint === 0x2212
      || (codePoint >= 0x200b && codePoint <= 0x200d) || codePoint === 0x2060 || codePoint === 0xfeff;
    return bounded ? String.fromCodePoint(codePoint) : entity;
  });
  return decoded
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
}

function hasCurrentPublicationState(value) {
  const issueAuthority = /\bissue\s*#?\s*126\b[^\n]{0,200}\b(?:authoritative|controls?)\b|\b(?:authoritative|controls?)\b[^\n]{0,200}\bissue\s*#?\s*126\b/i;
  const historicalContext = /\b(?:historically|historical(?:\s+record)?|previously|superseded|obsolete|archived|prior\s+(?:review|handoff|record)|before\s+the\s+(?:completed|current)|old\s+(?:note|record|statement|sentence)|earlier\s+(?:note|record|statement|sentence))\b/i;
  const liveQualifier = /\b(?:is|are|has|have|remains?|stays?|continues?|currently|presently|still|now|today|again|temporarily|never|yet|will|shall|must|should|may|can(?:not|'t)?|won't)\b|\bno\s+longer\b|\banything\s+but\b/i;
  const historyBoundary = /\b(?:but|yet|whereas|however|although|though|because|notwithstanding)\b|[;.!?]/i;
  const historicalAttribution = /\b(?:quote[ds]?|quoted\s+as|record(?:ed)?|said|says|used|wording|statement|sentence|note|snapshot)\b/i;
  const reactivation = /\b(?:(?:is\s+)?hereby\s+reinstated|(?:we\s+)?adopt(?:s|ed)?\s+(?:that|this|the|same|quoted)?\s*(?:rule|policy|directive|instruction|statement|proposition|status)?\s*(?:as\s+)?effective\s+immediately|(?:(?:that|this|the|same|quoted)\s+)?(?:rule|policy|directive|instruction|statement|proposition|status)?\s*(?:still\s+governs?|continues?\s+to\s+(?:apply|follow)|applies?|(?:is|remains?)\s+(?:active|effective|operative|binding|controlling|in\s+force)|governs?|controls?|remains?\s+controlling)\b[^.!?;\n]{0,64}\b(?:now|today|currently|presently|going\s+forward))\b/i;
  const quotePairs = new Map([['"', '"'], ["'", "'"], ['`', '`'], ['“', '”'], ['‘', '’']]);
  const quotes = [];
  for (let index = 0; index < value.length; index++) {
    const close = quotePairs.get(value[index]);
    if (!close) continue;
    let cursor = index + 1;
    while (cursor < value.length) {
      if (value[cursor] === '\\') { cursor += 2; continue; }
      if (value[cursor] === close) break;
      cursor++;
    }
    if (cursor < value.length) { quotes.push([index, cursor + 1]); index = cursor; }
  }
  const statementAt = (start, end) => {
    const lineStart = value.lastIndexOf('\n', start) + 1;
    const lineEndCandidate = value.indexOf('\n', end);
    return value.slice(lineStart, lineEndCandidate === -1 ? value.length : lineEndCandidate);
  };
  const isQualifiedNonAssertion = (start, end) => {
    const statement = statementAt(start, end);
    return /\bthe\s+word\s+["'`“‘]?locked["'`”’]?\s+appears\b[^.!?;]*\bwithout\s+asserting\s+publication\s+state\b/i.test(statement)
      || /\bnot\s+a\s+claim\s+that\s+publication\s+(?:is|remains?|stays?)\s+(?:suspended|paused|forbidden|authorized|available|not\s+permitted)\b/i.test(statement)
      || /\bif\s+publication\s+were\s+locked\b[^.!?;]*\bwould\b/i.test(statement)
      || /\bhad\s+publication\s+been\s+locked\b[^.!?;]*\bwould\b/i.test(statement)
      || /\b(?:review|record|note|question|we|they|the\s+author)\s+(?:asked|asks|questioned|wondered|inquired)\s+whether\s+publication\s+(?:was|is|has\s+been)\s+locked\b/i.test(statement)
      || /\bthe\s+question\s+was\s+whether\s+publication\s+(?:was|is|has\s+been)\s+locked\b/i.test(statement)
      || /\bpublication\s+(?:evidence\s+)?(?:archive|file|record)\s+(?:is|remains?|stays?)\s+locked\s+against\s+(?:edits?|mutation|changes?)\b/i.test(statement)
      || /\bif\s+issue\s*#?\s*126\s+later\s+declares\s+publication\s+locked\b[^.!?;]*\bwould\b/i.test(statement)
      || /\bif\s+issue\s*#?\s*126\s+later\s+(?:allows?|greenlights?|clears?)\s+publication\b/i.test(statement)
      || /\bif\s+issue\s*#?\s*126\s+later\s+says\s+publication\s+(?:can|may)\s+proceed\b/i.test(statement)
      || /\bif\s+issue\s*#?\s*126\s+later\s+says\s+publication\s+(?:is|remains?|stays?)\s+(?:quarantined|suppressed|dormant|inactive|pending\s+clearance|awaiting\s+sign-?off|cleared\s+for\s+release|authorized\s+for\s+release)\b/i.test(statement)
      || /\bif\s+issue\s*#?\s*126\s+later\s+says\s+publication\s+(?:is|remains?|stays?)\s+(?:mothballed|shelved|postponed|cancelled|resumed|proceeding|awaiting\s+authorization|denied\s+clearance|on\s+ice)\b/i.test(statement)
      || /\bif\s+issue\s*#?\s*126\s+later\s+says\s+publication\s+(?:has\s+been\s+stood\s+down|is\s+(?:offline|withdrawn|set\s+aside|not\s+cleared\s+for\s+release|cleared\s+to\s+ship|blocked\s+from\s+release|paused\s+indefinitely))\b/i.test(statement)
      || /\b(?:review|record|note|question|we|they|the\s+author)\s+(?:asked|asks|questioned|wondered|inquired)\s+whether\s+publication\s+(?:was|is|has\s+been)\s+(?:on\s+hold|embargoed|barred|allowed|greenlit|cleared|live|operational|fully\s+operational|shut\s+down|off\s+limits)\b/i.test(statement)
      || /\bthe\s+question\s+was\s+whether\s+publication\s+(?:was|is|has\s+been)\s+(?:on\s+hold|embargoed|barred|allowed|greenlit|cleared|live|operational|fully\s+operational|shut\s+down|off\s+limits)\b/i.test(statement)
      || /\b(?:review|record|note|question)\s+(?:asked|asks|questioned)\s+whether\s+publication\s+(?:was|is)\s+(?:quarantined|suppressed|dormant|inactive|pending\s+clearance|awaiting\s+sign-?off|cleared\s+for\s+release|authorized\s+for\s+release)\b/i.test(statement)
      || /\b(?:review|record|note|question)\s+(?:asked|asks|questioned)\s+whether\s+publication\s+(?:was|is)\s+(?:mothballed|shelved|postponed|cancelled|resumed|proceeding|awaiting\s+authorization|denied\s+clearance|on\s+ice)\b/i.test(statement)
      || /\b(?:review|record|note|question)\s+(?:asked|asks|questioned)\s+whether\s+publication\s+(?:was|is)\s+(?:offline|withdrawn|stood\s+down|set\s+aside|not\s+cleared\s+for\s+release|cleared\s+to\s+ship|blocked\s+from\s+release|paused\s+indefinitely)\b/i.test(statement)
      || /\bif\s+publication\s+were\s+(?:offline|withdrawn|stood\s+down|set\s+aside|not\s+cleared\s+for\s+release|cleared\s+to\s+ship|blocked\s+from\s+release|paused\s+indefinitely)\b[^.!?;]*\bwould\b/i.test(statement)
      || /\b(?:review|record|note|question)\s+(?:asked|asks|questioned)\s+whether\s+publication\s+(?:was|is)\s+(?:under\s+embargo|held|approved|disapproved|not\s+allowed|ready(?:\s+to\s+proceed)?|gated)\b/i.test(statement)
      || /\bbefore\s+the\s+handoff\b[^.!?;]*\bpublication\s+had\s+never\s+been\s+unlocked\b/i.test(statement);
  };
  const isQualifiedHistory = (start, end) => {
    if (isQualifiedNonAssertion(start, end)) return true;
    const statement = statementAt(start, end);
    if (!issueAuthority.test(statement)) return false;
    const statementStart = value.lastIndexOf('\n', start) + 1;
    const relativeStart = start - statementStart;
    const relativeEnd = end - statementStart;
    const quote = quotes.find(([open, close]) => start > open && end < close);
    if (quote) {
      const prefix = value.slice(statementStart, quote[0]);
      const suffix = value.slice(quote[1], statementStart + statement.length);
      return historicalContext.test(prefix) && historicalAttribution.test(prefix)
        && !reactivation.test(suffix)
        && !/\b(?:current|live|present)\s+(?:policy|rule|status|state|wording)\b|\b(?:is|remains?|stays?|continues?)\s+(?:the\s+)?(?:current\s+)?(?:binding|policy|rule|status|state)\b|\b(?:applies?|binding)\s+(?:now|today|currently|presently)\b/i.test(suffix);
    }
    const prefix = statement.slice(0, relativeStart);
    const proposition = statement.slice(relativeStart, relativeEnd);
    const followingClause = statement.slice(relativeEnd)
      .split(/\b(?:but|yet|whereas|however|although|though|because|notwithstanding)\b|[;.!?]/i, 1)[0];
    if (liveQualifier.test(proposition) || liveQualifier.test(followingClause)
      || reactivation.test(statement.slice(relativeEnd))
      || /\b(?:as|is|remains?|stays?|continues?)\s+(?:the\s+)?(?:current|live|present|binding)\s+(?:policy|rule|status|state|wording)\b/i.test(followingClause)) return false;
    const historyMatches = [...prefix.matchAll(new RegExp(historicalContext.source, 'gi'))];
    if (historyMatches.length === 0) return false;
    const lastHistory = historyMatches.at(-1);
    const afterHistory = prefix.slice(lastHistory.index + lastHistory[0].length);
    if (historyBoundary.test(afterHistory)) return false;
    return true;
  };

  for (const publication of value.matchAll(/\bpublication\b/gi)) {
    const start = publication.index;
    const remainder = value.slice(start);
    const boundary = remainder.search(/[.!?;]/);
    const tail = remainder.slice(0, boundary === -1 ? remainder.length : boundary);
    const state = /\b(?:unlocked|locked)\b/i.exec(tail);
    if (!state) continue;
    const end = start + state.index + state[0].length;
    if (!isQualifiedHistory(start, end)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:(?:is|remains?|stays?|continues?)\s+|has\s+been\s+)?(?:currently\s+|presently\s+|temporarily\s+)?(?:closed|disabled|prohibited|blocked|frozen|open|enabled)\b|\bpublication\s+may\s+proceed\b[^.!?;\n]{0,48}\b(?:now|today|currently|presently)\b|\bpublication\s+lock\s+(?:(?:is|remains?)\s+)?(?:active|operative)\b|\bpublication\s+lock\s+(?:applies|governs)\b[^.!?;\n]{0,48}\b(?:now|today|currently|presently)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is|remains?|stays?|continues?)\s+(?:(?:currently|presently|temporarily|now)\s+)?(?:suspended|paused|forbidden|authorized|available|not\s+permitted)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is|was|remains?|stays?|continues?)\s+(?:(?:currently|presently|temporarily|now|today|at\s+present)\s+)?(?:quarantined|suppressed|dormant|inactive|pending\s+clearance|awaiting\s+sign-?off|cleared\s+for\s+release|authorized\s+for\s+release)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublishing\s+(?:is\s+)?(?:prohibited|may\s+proceed)\s+(?:now|today|currently|presently|at\s+present)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is|was|remains?|stays?|continues?)\s+(?:(?:currently|presently|temporarily|now|today|at\s+present)\s+)?(?:mothballed|shelved|postponed|cancelled|resumed|proceeding|awaiting\s+authorization|denied\s+clearance|on\s+ice)\b|\bpublication\s+has\s+(?:resumed|had\s+its\s+go-ahead\s+revoked|the\s+green\s+light)\s+(?:now|today|currently|presently|at\s+present)\b|\b(?:now|today|currently|presently|at\s+present)\s+publication\s+stands\s+paused\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:(?:is|was|remains?|stays?)\s+(?:offline|withdrawn|set\s+aside|not\s+cleared\s+for\s+release|cleared\s+to\s+ship|blocked\s+from\s+release)(?:\s+(?:now|today|currently|presently|at\s+present))?|has\s+been\s+stood\s+down(?:\s+(?:now|today|currently|presently|at\s+present))?|is\s+paused\s+indefinitely)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is|remains?|stays?)\s+(?:(?:currently|presently|temporarily|now|today|at\s+present)\s+)?(?:halted|stopped|disallowed|permitted|unavailable)\b|\bpublication\s+has\s+been\s+suspended\b|\bpublication\s+continues?\s+to\s+be\s+paused\b|\bpublication\s+cannot\s+proceed\b|\bno\s+publication\s+is\s+permitted\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is|remains?|stays?)\s+(?:(?:currently|presently|temporarily|now|today|at\s+present)\s+)?(?:on\s+hold|embargoed|barred|allowed|greenlit|live|shut\s+down|off\s+limits)\b|\bpublication\s+has\s+been\s+cleared(?:\s+to\s+proceed)?\b|\bpublication\s+may\s+continue\b[^.!?;\n]{0,48}\b(?:now|today|currently|presently)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is\s+)?no\s+longer\s+open\b|\bpublication\s+lock\s+(?:(?:is|remains?)\s+)?(?:in\s+force|effective)\b[^.!?;\n]{0,48}\b(?:now|today|currently|presently)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:(?:is|remains?)\s+(?:withheld|deferred|released|rejected|eligible(?:\s+to\s+proceed)?|ineligible|pending\s+approval|denied)|has\s+been\s+accepted|awaits\s+approval|has\s+the\s+go-ahead|lacks\s+clearance)\s+(?:now|today|currently|presently|at\s+present)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:is|remains?|stays?)\s+(?:(?:currently|presently|temporarily|now|today|at\s+present)\s+)?(?:under\s+embargo|held|approved|disapproved|not\s+allowed|ready(?:\s+to\s+proceed)?|gated)\b|\bpublication\s+(?:may\s+proceed\s+immediately|must\s+not\s+proceed(?:\s+now)?|can\s+proceed(?:\s+now)?)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const assertion of value.matchAll(/\bpublication\s+(?:(?:is|remains?|stays?)\s+(?:(?:currently|presently|temporarily|now|today|at\s+present|fully)\s+)?operational|has\s+been\s+(?:fully\s+)?operational|was\s+(?:fully\s+)?operational[^.!?;\n]{0,64}\bremains?\s+so)\b/gi)) {
    if (!isQualifiedHistory(assertion.index, assertion.index + assertion[0].length)) return true;
  }
  for (const inverted of value.matchAll(/\b(?:were|was|is|are|had)\s+publication\b[^.!?;\n]{0,64}\blocked\b/gi)) {
    if (!isQualifiedHistory(inverted.index, inverted.index + inverted[0].length)) return true;
  }
  for (const inverted of value.matchAll(/\blocked\s+publication\b/gi)) {
    if (!isQualifiedHistory(inverted.index, inverted.index + inverted[0].length)) return true;
  }
  for (const inverted of value.matchAll(/\blocked\s+(?:was|is|were|are)\s+publication\b/gi)) {
    if (!isQualifiedHistory(inverted.index, inverted.index + inverted[0].length)) return true;
  }
  for (const multiline of value.matchAll(/\bpublication[ \t]*\n[ \t]*(?:remains?|is|stays?)\s+locked\b/gi)) {
    if (!isQualifiedHistory(multiline.index, multiline.index + multiline[0].length)) return true;
  }
  for (const inverted of value.matchAll(/\blocked\b[\s,;\u2014-]*(?:for\s+the\s+present[\s,;\u2014-]*)?(?:is\s+)?publication\b/gi)) {
    if (!isQualifiedHistory(inverted.index, inverted.index + inverted[0].length)) return true;
  }
  for (const reordered of value.matchAll(/\b(?:still\s+)?locked\b[\s\S]{0,96}\b(?:operative\s+)?(?:status|state)\b[\s\S]{0,64}\bpublication\b/gi)) {
    if (!isQualifiedHistory(reordered.index, reordered.index + reordered[0].length)) return true;
  }
  for (const possessive of value.matchAll(/\b(?:still\s+)?locked\b[\s\S]{0,96}\bpublication(?:['\u2019]s)?\b[\s\S]{0,64}\b(?:operative\s+)?(?:status|state)\b/gi)) {
    if (!isQualifiedHistory(possessive.index, possessive.index + possessive[0].length)) return true;
  }
  return false;
}

function rejectContradictoryRawStructures(source, prefix) {
  const regions = [];
  for (const match of source.matchAll(/<!--([\s\S]*?)-->/g)) regions.push(match[1].trim());
  for (const match of source.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)) regions.push(match[1].trim());
  const parseJsonLike = (text, start) => {
    let cursor = start;
    const skip = () => {
      while (cursor < text.length) {
        if (/\s/.test(text[cursor])) { cursor++; continue; }
        if (text.startsWith('//', cursor)) {
          cursor += 2;
          while (cursor < text.length && text[cursor] !== '\n') cursor++;
          continue;
        }
        if (text.startsWith('/*', cursor)) {
          const close = text.indexOf('*/', cursor + 2);
          if (close === -1) throw Error('G2_JSON5_UNTERMINATED_COMMENT');
          cursor = close + 2;
          continue;
        }
        break;
      }
    };
    const string = () => {
      const quote = text[cursor++];
      let value = '';
      while (cursor < text.length) {
        const current = text[cursor++];
        if (current === quote) return value;
        if (current !== '\\') { value += current; continue; }
        if (cursor >= text.length) break;
        const escaped = text[cursor++];
        const simple = {b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '0': '\0'};
        if (escaped === 'u') {
          const digits = text.slice(cursor, cursor + 4);
          if (!/^[0-9a-f]{4}$/i.test(digits)) throw Error('G2_JSON5_ESCAPE');
          value += String.fromCodePoint(Number.parseInt(digits, 16));
          cursor += 4;
        } else if (escaped === 'x') {
          const digits = text.slice(cursor, cursor + 2);
          if (!/^[0-9a-f]{2}$/i.test(digits)) throw Error('G2_JSON5_ESCAPE');
          value += String.fromCodePoint(Number.parseInt(digits, 16));
          cursor += 2;
        } else value += simple[escaped] ?? escaped;
      }
      throw Error('G2_JSON5_UNTERMINATED_STRING');
    };
    const identifier = () => {
      let decoded = '';
      let first = true;
      while (cursor < text.length) {
        let character = String.fromCodePoint(text.codePointAt(cursor));
        let nextCursor = cursor + character.length;
        if (character === '\\' && text[cursor + 1] === 'u') {
          if (text[cursor + 2] === '{') {
            const close = text.indexOf('}', cursor + 3);
            const digits = close === -1 ? '' : text.slice(cursor + 3, close);
            if (!/^[0-9a-f]{1,6}$/i.test(digits)) throw Error('G2_JSON5_ESCAPE');
            const codePoint = Number.parseInt(digits, 16);
            if (codePoint > 0x10ffff) throw Error('G2_JSON5_ESCAPE');
            character = String.fromCodePoint(codePoint);
            nextCursor = close + 1;
          } else {
            const digits = text.slice(cursor + 2, cursor + 6);
            if (!/^[0-9a-f]{4}$/i.test(digits)) throw Error('G2_JSON5_ESCAPE');
            character = String.fromCodePoint(Number.parseInt(digits, 16));
            nextCursor = cursor + 6;
          }
        }
        const valid = first
          ? /[$_\p{ID_Start}]/u.test(character)
          : /[$\u200c\u200d_\p{ID_Continue}]/u.test(character);
        if (!valid) break;
        decoded += character;
        cursor = nextCursor;
        first = false;
      }
      if (first) throw Error('G2_JSON5_IDENTIFIER');
      return decoded;
    };
    const value = () => {
      skip();
      if (text[cursor] === '{') {
        cursor++;
        const object = {};
        skip();
        while (text[cursor] !== '}') {
          const key = text[cursor] === '"' || text[cursor] === "'" ? string() : identifier();
          skip();
          if (text[cursor++] !== ':') throw Error('G2_JSON5_COLON');
          const child = value();
          const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (['unintendedeffects', 'providercontact', 'externalcontact'].includes(normalizedKey)) {
            rejectStructuredValue(child, normalizedKey);
          }
          object[key] = child;
          skip();
          if (text[cursor] === ',') { cursor++; skip(); if (text[cursor] === '}') break; continue; }
          if (text[cursor] !== '}') throw Error('G2_JSON5_OBJECT');
        }
        if (text[cursor++] !== '}') throw Error('G2_JSON5_OBJECT');
        return object;
      }
      if (text[cursor] === '[') {
        cursor++;
        const array = [];
        skip();
        while (text[cursor] !== ']') {
          array.push(value());
          skip();
          if (text[cursor] === ',') { cursor++; skip(); if (text[cursor] === ']') break; continue; }
          if (text[cursor] !== ']') throw Error('G2_JSON5_ARRAY');
        }
        if (text[cursor++] !== ']') throw Error('G2_JSON5_ARRAY');
        return array;
      }
      if (text[cursor] === '"' || text[cursor] === "'") return string();
      const number = /^[+-]?(?:0[xX][0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(text.slice(cursor));
      if (number) {
        cursor += number[0].length;
        const raw = number[0];
        if (/^[+-]?0x/i.test(raw)) {
          const sign = raw.startsWith('-') ? -1 : 1;
          return sign * Number.parseInt(raw.replace(/^[+-]?0x/i, ''), 16);
        }
        return Number(raw);
      }
      const token = identifier();
      if (token === 'true') return true;
      if (token === 'false') return false;
      if (token === 'null') return null;
      return token;
    };
    const parsed = value();
    skip();
    return {parsed, end: cursor};
  };
  const zeroLike = value => value === false || value === 0
    || /^(?:0|zero|none|false|no|nil|null)$/i.test(String(value).trim());
  const rejectStructuredValue = (value, semanticKey = '') => {
    if (Array.isArray(value)) {
      for (const item of value) rejectStructuredValue(item, semanticKey);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
        rejectStructuredValue(child, ['unintendedeffects', 'providercontact', 'externalcontact'].includes(normalized)
          ? normalized : semanticKey);
      }
      return;
    }
    if (semanticKey === 'unintendedeffects' && zeroLike(value)) {
      throw Error(`${prefix}_FALSE_ZERO_EFFECT`);
    }
    if ((semanticKey === 'providercontact' || semanticKey === 'externalcontact')
      && zeroLike(value)) {
      throw Error(`${prefix}_FALSE_NO_CONTACT`);
    }
  };
  const semanticRegion = region => normalizeGuardText(region)
    .replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})/gi, (_match, braced, fixed) => {
      const codePoint = Number.parseInt(braced ?? fixed, 16);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : _match;
    })
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const region of regions) {
    const starts = [...region.matchAll(/[\[{]/g)].map(match => match.index);
    if (starts.length === 0) continue;
    const normalizedRegion = semanticRegion(region);
    const hasSemanticStructure = ['unintendedeffects', 'providercontact', 'externalcontact']
      .some(key => normalizedRegion.includes(key));
    try {
      let cursor = starts[0];
      while (cursor < region.length) {
        const parsed = parseJsonLike(region, cursor);
        rejectStructuredValue(parsed.parsed);
        cursor = parsed.end;
        while (/\s/.test(region[cursor] ?? '')) cursor++;
        if (cursor >= region.length) break;
        if (region.startsWith('//', cursor)) {
          const lineEnd = region.indexOf('\n', cursor + 2);
          cursor = lineEnd === -1 ? region.length : lineEnd + 1;
          continue;
        }
        if (region.startsWith('/*', cursor)) {
          const close = region.indexOf('*/', cursor + 2);
          if (close === -1) throw Error('G2_JSON5_UNTERMINATED_COMMENT');
          cursor = close + 2;
          continue;
        }
        if (region[cursor] !== '{' && region[cursor] !== '[') {
          if (hasSemanticStructure) throw Error('G2_JSON5_TRAILING_STRUCTURE');
          break;
        }
      }
    } catch (error) {
      if (String(error?.message).startsWith(`${prefix}_`)) throw error;
      if (hasSemanticStructure) throw Error(`${prefix}_MALFORMED_STRUCTURE`);
    }
  }
}

function rejectContradictoryText(value, prefix) {
  const normalized = normalizeGuardText(value);
  if (hasCurrentPublicationState(normalized) || OBSOLETE_LIFECYCLE.test(normalized)) {
    throw Error(`${prefix}_VOLATILE_LIFECYCLE`);
  }
  if (FALSE_ZERO_EFFECT.test(normalized)) throw Error(`${prefix}_FALSE_ZERO_EFFECT`);
  if (FALSE_NO_CONTACT.test(normalized)) throw Error(`${prefix}_FALSE_NO_CONTACT`);
}

function rejectContradictoryMetadata(value, key = '') {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (typeof value === 'string') rejectContradictoryText(value, 'G2_TASK');
  if (normalizedKey === 'unintendedeffects'
    && (value === false || value === 0 || /^(?:0|zero|none|false|no|nil|null)$/i.test(String(value).trim()))) {
    throw Error('G2_TASK_FALSE_ZERO_EFFECT');
  }
  if ((normalizedKey === 'providercontact' || normalizedKey === 'externalcontact')
    && (value === false || value === 0 || /^(?:0|zero|false|none|no|nil|null)$/i.test(String(value).trim()))) {
    throw Error('G2_TASK_FALSE_NO_CONTACT');
  }
  if (Array.isArray(value)) {
    for (const item of value) rejectContradictoryMetadata(item, key);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [childKey, child] of Object.entries(value)) rejectContradictoryMetadata(child, childKey);
  }
}

const ACCEPTANCE_COVERAGE = Object.freeze([
  'separate identity membership role service session authority records',
  'closed versioned kinds and strict malformed-input denial',
  'authenticated immutable evidence only',
  'dependency-free generic identity with no scope assignment',
  'Product and Build principal separation',
  'single-owner and single-future-location disabled expansion flags',
  'complete session binding',
  'idempotent exact replay and denied changed replay',
  'privacy-bounded errors inputs and projections',
  'no external effect path',
  'positive and adversarial synthetic regressions including lexical lookalikes',
  'two clean exact-candidate rounds before independent review'
]);

const REQUIRED_READBACK = Object.freeze([
  'checks_api', 'actions', 'commit_statuses', 'branch', 'commit', 'tree', 'parent', 'all_files', 'supabase_branches'
]);

const OBSERVED_SKIPPED_CHECK_EXCEPTION = Object.freeze({
  source_commit: 'c7fad6486e432b64251bdc5bc76526fd3fbcb491',
  check_run_id: 108470246511,
  check_name: 'Supabase Preview',
  app_id: 330661,
  status: 'completed',
  conclusion: 'skipped',
  check_suite_id: 98207332058,
  summary: 'This git branch is not associated with any Supabase Branch. You can open a PR to create a new branch.',
  actions_runs: 0,
  commit_statuses: 0,
  supabase_project_id: 'deahvxuvootrnqjgggvu',
  associated_preview_branch: false,
  preview_project_status: 'INACTIVE',
  governing_decision: 'issue-126-comment-5849840811',
  condition: 'Exact GitHub and Supabase readback plus fresh independent review; any new or uncertain effect blocks. This records one installed-app metadata write and does not establish absence of every internal provider effect.'
});

const CONDITIONAL_AMENDMENT_CHECK_EXCEPTION = Object.freeze({
  base_commit: 'c7fad6486e432b64251bdc5bc76526fd3fbcb491',
  branch: 'source/g2-001-repair35-20260926',
  maximum_new_checks: 1,
  check_name: 'Supabase Preview',
  app_id: 330661,
  status: 'completed',
  conclusion: 'skipped',
  summary: 'This git branch is not associated with any Supabase Branch. You can open a PR to create a new branch.',
  supabase_project_id: 'deahvxuvootrnqjgggvu',
  governing_decision: 'issue-126-comment-5850153264',
  condition: 'One branch-only child commit of base_commit; exact GitHub and Supabase readback, zero Actions/statuses, no associated preview branch or provider runtime/migration, no uncertain effect, and fresh independent review. Any different or additional check blocks.'
});

// Classifies supplied facts only. An independent reviewer must establish their provenance.
export function matchesConditionalAmendmentCheck(task, readback) {
  validateTaskRecord(task);
  const expected = task.publication_fence.conditional_amendment_check_exception;
  const checks = readback?.checks;
  if (readback?.branch !== expected.branch || readback.parent !== expected.base_commit
    || typeof readback.commit !== 'string' || !/^[a-f0-9]{40}$/.test(readback.commit)
    || readback.commit === expected.base_commit || !Array.isArray(checks)
    || checks.length > expected.maximum_new_checks
    || readback.actions_runs !== 0 || readback.commit_statuses !== 0
    || readback.supabase_project_id !== expected.supabase_project_id
    || readback.associated_preview_branch !== false
    || readback.preview_project_status !== 'INACTIVE'
    || readback.preview_runtime !== false || readback.migration !== false
    || readback.uncertain_effect !== false) return false;
  if (checks.length === 0) return true;
  const check = checks[0];
  return Number.isSafeInteger(check?.id) && check.id !== 108470246511
    && check.name === expected.check_name && check.app_id === expected.app_id
    && check.status === expected.status && check.conclusion === expected.conclusion
    && check.summary === expected.summary;
}

// This classifies supplied readback facts only; independent review must verify their provenance.
export function matchesObservedSkippedCheckException(task, readback) {
  validateTaskRecord(task);
  const expected = task.publication_fence.observed_skipped_check_exception;
  const checks = readback?.checks;
  if (readback?.commit !== expected.source_commit || !Array.isArray(checks) || checks.length !== 1
    || readback.actions_runs !== 0 || readback.commit_statuses !== 0
    || readback.supabase_project_id !== expected.supabase_project_id
    || readback.associated_preview_branch !== false
    || readback.preview_project_status !== 'INACTIVE'
    || readback.uncertain_effect !== false) return false;
  const check = checks[0];
  return check?.id === expected.check_run_id && check?.name === expected.check_name
    && check?.app_id === expected.app_id && check?.status === expected.status
    && check?.conclusion === expected.conclusion && check?.suite_id === expected.check_suite_id
    && check?.summary === expected.summary;
}

const exactArray = (actual, expected, code) => {
  if (!Array.isArray(actual) || actual.length !== expected.length
    || actual.some((item, index) => item !== expected[index])) throw Error(code);
};

export function validateTaskRecord(task) {
  rejectContradictoryMetadata(task);
  exactKeys(task, [
    'schema', 'task', 'contract', 'artifact_status', 'dependency', 'outcome', 'authority',
    'activation_limits', 'acceptance_coverage', 'execution_boundary', 'publication_evidence',
    'publication_fence', 'repository_metadata_policy'
  ], 'G2_TASK_RECORD_KEYS');
  if (task.schema !== 'VEROXA_PRODUCT_SOURCE_TASK/v1' || task.task !== 'G2-001'
    || task.contract !== 'ARCH-IDENTITY' || task.artifact_status !== 'IMPLEMENTED_SOURCE_CONTRACT'
    || task.dependency !== null
    || task.outcome !== 'Canonical dependency-free Product identity records and deterministic fail-closed authority derivation without scope binding.') {
    throw Error('G2_TASK_RECORD');
  }
  exactKeys(task.authority, [
    'issue', 'issue_url', 'live_lifecycle_authority', 'operations_manual_sha256', 'governing_amendment'
  ], 'G2_TASK_AUTHORITY_KEYS');
  if (task.authority.issue !== 126
    || task.authority.issue_url !== 'https://github.com/farazmunirgohar-vxa/Veroxa-2.2/issues/126'
    || task.authority.live_lifecycle_authority !== 'GITHUB_ISSUE'
    || task.authority.operations_manual_sha256 !== '09f712cda4e8886da05777f76507a8460cf0c8af9e88bf40b6e4532a821ca97c'
    || task.authority.governing_amendment !== 'issue-9-2026-09-13') throw Error('G2_TASK_LIFECYCLE_AUTHORITY');
  exactKeys(task.activation_limits, [
    'owner_logins', 'future_locations', 'multi_membership', 'multi_location'
  ], 'G2_TASK_ACTIVATION_KEYS');
  if (task.activation_limits.owner_logins !== 1 || task.activation_limits.future_locations !== 1
    || task.activation_limits.multi_membership !== false || task.activation_limits.multi_location !== false) {
    throw Error('G2_TASK_ACTIVATION_LIMITS');
  }
  exactArray(task.acceptance_coverage, ACCEPTANCE_COVERAGE, 'G2_TASK_ACCEPTANCE_COVERAGE');
  exactKeys(task.execution_boundary, ['runtime', 'implementation_external_writes'], 'G2_TASK_EXECUTION_KEYS');
  if (task.execution_boundary.runtime !== 'LOCAL_SYNTHETIC_REFERENCE'
    || task.execution_boundary.implementation_external_writes !== 'NOT_EXPOSED') {
    throw Error('G2_TASK_EXECUTION_BOUNDARY');
  }
  exactKeys(task.publication_evidence, [
    'transport', 'pull_request', 'source_commit', 'source_tree', 'observed_check_run',
    'observation_scope', 'actions_runs_at_review', 'commit_statuses_at_review', 'effect_statement'
  ], 'G2_TASK_PUBLICATION_EVIDENCE_KEYS');
  exactKeys(task.publication_evidence.observed_check_run, [
    'id', 'name', 'status', 'conclusion', 'completed_at', 'summary', 'classification'
  ], 'G2_TASK_CHECK_KEYS');
  const check = task.publication_evidence?.observed_check_run;
  if (task.publication_evidence.transport !== 'DRAFT_PULL_REQUEST'
    || task.publication_evidence.pull_request !== 127
    || task.publication_evidence?.source_commit !== '1a32e332b01acaac462ccfd95fc4808b23b3493d'
    || task.publication_evidence.source_tree !== '593587b9b6764398fa7f83342c4c0c35a5b2e52e'
    || check?.id !== 107371517666 || check?.name !== 'Supabase Preview'
    || check?.status !== 'completed' || check?.conclusion !== 'skipped'
    || check?.completed_at !== '2026-09-23T20:37:01Z'
    || check?.summary !== 'Preview branch creation is disabled.'
    || check?.classification !== 'INSTALLED_APP_CHECK_WRITE_WITHOUT_DATABASE_OR_PREVIEW_RUNTIME'
    || task.publication_evidence?.observation_scope !== 'PR_127_POST_PUBLICATION_ACCEPTANCE_REVIEW'
    || task.publication_evidence?.actions_runs_at_review !== 0
    || task.publication_evidence?.commit_statuses_at_review !== 0
    || task.publication_evidence.effect_statement !== 'The skipped installed-app check is a recorded external metadata write; it is not evidence of a database or preview runtime.') {
    throw Error('G2_TASK_PUBLICATION_EVIDENCE');
  }
  const fence = task.publication_fence;
  exactKeys(fence, [
    'reason', 'transport', 'update_or_open_pull_request', 'alter_installed_app_configuration',
    'required_readback', 'blocking_conditions', 'observed_skipped_check_exception',
    'conditional_amendment_check_exception'
  ], 'G2_TASK_PUBLICATION_FENCE_KEYS');
  exactKeys(fence?.observed_skipped_check_exception,
    Object.keys(OBSERVED_SKIPPED_CHECK_EXCEPTION), 'G2_TASK_SKIPPED_CHECK_EXCEPTION_KEYS');
  exactKeys(fence?.conditional_amendment_check_exception,
    Object.keys(CONDITIONAL_AMENDMENT_CHECK_EXCEPTION), 'G2_TASK_CONDITIONAL_CHECK_EXCEPTION_KEYS');
  if (fence?.transport !== 'PRIVATE_BRANCH_ONLY_COMMIT_NO_PR_EVENT'
    || fence?.reason !== 'PR #127 demonstrated that a pull-request event can create an installed-app check.'
    || fence?.update_or_open_pull_request !== false || fence?.alter_installed_app_configuration !== false
    || JSON.stringify(fence?.required_readback) !== JSON.stringify(REQUIRED_READBACK)
    || JSON.stringify(fence?.blocking_conditions) !== JSON.stringify(['ANY_PROVIDER_CHECK_EXCEPT_EXACT_OBSERVED_OR_ONE_CONDITIONAL_SKIPPED_RUN', 'ANY_UNCERTAIN_EFFECT'])
    || JSON.stringify(fence?.observed_skipped_check_exception) !== JSON.stringify(OBSERVED_SKIPPED_CHECK_EXCEPTION)
    || JSON.stringify(fence?.conditional_amendment_check_exception) !== JSON.stringify(CONDITIONAL_AMENDMENT_CHECK_EXCEPTION)) {
    throw Error('G2_TASK_PUBLICATION_FENCE');
  }
  if (task.repository_metadata_policy !== 'Only stable source facts and policies are stored here; issue #126 is authoritative for live lifecycle state.') {
    throw Error('G2_TASK_LIFECYCLE_AUTHORITY');
  }
  return true;
}

export function validateContractMetadata(source) {
  if (typeof source !== 'string') throw Error('G2_CONTRACT_METADATA');
  rejectContradictoryText(source, 'G2_CONTRACT');
  rejectContradictoryRawStructures(source, 'G2_CONTRACT');
  const requirements = [
    /GitHub issue #126[^\n]*is the authoritative lifecycle record\./,
    /check run `107371517666` \(`Supabase Preview`\), completed with conclusion `skipped`/,
    /preview branch creation is disabled/,
    /external metadata write, not evidence that a database or preview runtime ran/,
    /preserved as consumed evidence/,
    /one new private branch-only child commit of `c7fad6486e432b64251bdc5bc76526fd3fbcb491` on `source\/g2-001-repair35-20260926`, with no pull-request event and no installed-app configuration change/,
    /Readback must cover the Checks API, Actions, commit statuses, branch, commit, tree, parent, every file identity, and Supabase branches/,
    /Any provider check or any uncertain effect blocks acceptance, except the already observed `Supabase Preview` check run `108470246511` on Repair35 commit `c7fad6486e432b64251bdc5bc76526fd3fbcb491`/,
    /exact GitHub and Supabase readback and fresh independent review confirm its `completed\/skipped` conclusion/,
    /Issue #126 comment `5850153264` also conditionally permits at most one new `Supabase Preview` check on that single child commit/,
    /A pending, successful, failed, unknown, different, or additional provider check blocks/
  ];
  if (requirements.some(pattern => !pattern.test(source))) throw Error('G2_CONTRACT_METADATA');
  const competingAuthority = /(?:issue|record)\s*#?\s*(\d+)[^\n.]{0,100}\bis\s+(?:the\s+)?authoritative(?:\s+live)?\s+lifecycle/ig;
  for (const match of source.matchAll(competingAuthority)) {
    if (match[1] !== '126') throw Error('G2_CONTRACT_LIFECYCLE_AUTHORITY');
  }
  return true;
}

export function validateSource(root) {
  const rows = inventory(root);
  const result = validateInventory(rows);
  const sources = Object.fromEntries(ADMITTED_PATHS.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  validateExecutableSurface(sources);
  validateGenericity(sources);
  const task = JSON.parse(sources['docs/tasks/G2-001.json']);
  validateTaskRecord(task);
  validateContractMetadata(sources['docs/contracts/ARCH-IDENTITY.md']);
  return result;
}
