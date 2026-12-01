import { startsMarkup } from '../parser/markup';

export interface TemplateMatch {
  start: number;
  end: number;
  snippet: string;
}

// Sticky matching keeps offsets in UTF-16 while recognizing full Unicode identifiers.
const jsIdentifier = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
const expressionKeywords = new Set([
  'return',
  'throw',
  'yield',
  'await',
  'case',
  'delete',
  'void',
  'typeof',
  'new',
  'in',
  'instanceof',
  'else',
  'do',
]);

const skipQuoted = (source: string, index: number, quote: string): number => {
  let i = index + 1;
  while (i < source.length) {
    if (source[i] === '\\') i += 2;
    else if (source[i++] === quote) return i;
  }
  return source.length;
};

const skipLineComment = (source: string, index: number): number => {
  let i = index;
  while (i < source.length && !/[\r\n\u2028\u2029]/.test(source[i])) i++;
  return i;
};

const skipBlockComment = (source: string, index: number): number => {
  const end = source.indexOf('*/', index + 2);
  return end === -1 ? source.length : end + 2;
};

const skipRegex = (source: string, index: number): number => {
  let i = index + 1;
  let inClass = false;
  while (i < source.length) {
    const char = source[i++];
    if (char === '\\') i++;
    else if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) {
      while (i < source.length && /[a-z]/i.test(source[i])) i++;
      return i;
    } else if (char === '\n' || char === '\r') return i;
  }
  return i;
};

const skipTemplateLiteral = (
  source: string,
  index: number,
  matches?: TemplateMatch[]
): number => {
  let i = index + 1;
  while (i < source.length) {
    if (source[i] === '\\') i += 2;
    else if (source[i] === '`') return i + 1;
    else if (source[i] === '$' && source[i + 1] === '{') {
      const end = skipJsExpression(source, i + 2, matches);
      if (end === null) return source.length;
      i = end;
    } else i++;
  }
  return i;
};

interface JsContext {
  parentheses: { control: string; functionExpression: boolean }[];
  brackets: number;
  classHeads: {
    parens: number;
    braces: number;
    brackets: number;
    angles: number;
    declaration: boolean;
  }[];
  controlKeyword: string;
  functionExpression: boolean;
  afterFunctionParameters: boolean;
  blocks: boolean[];
  previous: string;
  statementStart: boolean;
}

const createContext = (statementStart: boolean): JsContext => ({
  parentheses: [],
  brackets: 0,
  classHeads: [],
  controlKeyword: '',
  functionExpression: false,
  afterFunctionParameters: false,
  blocks: [],
  previous: '',
  statementStart,
});

interface JsToken {
  end: number;
  expressionAllowed: boolean;
}

/** Advance one JS token without interpreting strings, comments, or regexes as markup. */
const nextJsToken = (
  source: string,
  index: number,
  expressionAllowed: boolean,
  context: JsContext,
  matches?: TemplateMatch[]
): JsToken => {
  const char = source[index];
  if (/\s/.test(char)) return { end: index + 1, expressionAllowed };
  if (char === '/' && source[index + 1] === '/') {
    return { end: skipLineComment(source, index + 2), expressionAllowed };
  }
  if (char === '/' && source[index + 1] === '*') {
    return { end: skipBlockComment(source, index), expressionAllowed };
  }
  if (char === '"' || char === "'") {
    context.previous = 'literal';
    context.statementStart = false;
    return { end: skipQuoted(source, index, char), expressionAllowed: false };
  }
  if (char === '`')
    return {
      end: skipTemplateLiteral(source, index, matches),
      expressionAllowed: false,
    };
  if (char === '/' && expressionAllowed)
    return { end: skipRegex(source, index), expressionAllowed: false };
  jsIdentifier.lastIndex = index;
  const identifier = jsIdentifier.exec(source);
  if (identifier) {
    const word = identifier[0];
    const end = jsIdentifier.lastIndex;
    const property = context.previous === '.';
    const defaultExport = context.previous === 'export' && word === 'default';
    const header = context.parentheses[context.parentheses.length - 1];
    const forOf =
      word === 'of' &&
      !expressionAllowed &&
      header?.control === 'for' &&
      !['const', 'let', 'var'].includes(context.previous);
    if (word === 'class' && !property && startsClassHead(source, end)) {
      context.classHeads.push({
        parens: context.parentheses.length,
        braces: context.blocks.length,
        brackets: context.brackets,
        angles: 0,
        declaration:
          context.statementStart ||
          !expressionAllowed ||
          context.previous === 'export' ||
          context.previous === 'default',
      });
    }
    if (word === 'function' && !property) {
      context.functionExpression =
        expressionAllowed &&
        !context.statementStart &&
        context.previous !== 'export' &&
        context.previous !== 'default';
    }
    context.controlKeyword =
      word === 'await' && context.controlKeyword === 'for'
        ? 'for'
        : !property && /^(if|while|for|with|switch|catch)$/.test(word)
          ? word
          : '';
    context.statementStart =
      /^(else|do|try|finally)$/.test(word) ||
      (word === 'async' &&
        (context.statementStart ||
          !expressionAllowed ||
          ['export', 'default'].includes(context.previous)));
    context.previous = word;
    return {
      end,
      expressionAllowed:
        defaultExport || (!property && (forOf || expressionKeywords.has(word))),
    };
  }
  if (/[0-9]/.test(char)) {
    let end = index + 1;
    while (end < source.length && /[\w.]/.test(source[end])) end++;
    return { end, expressionAllowed: false };
  }
  if (char === '(') {
    context.parentheses.push({
      control: context.controlKeyword,
      functionExpression: context.functionExpression,
    });
    context.functionExpression = false;
    context.controlKeyword = '';
    context.previous = char;
    context.statementStart = false;
    return { end: index + 1, expressionAllowed: true };
  }
  if (char === ')') {
    const header = context.parentheses.pop();
    const control = Boolean(header?.control);
    context.afterFunctionParameters = Boolean(header?.functionExpression);
    context.previous = char;
    context.statementStart = control;
    return { end: index + 1, expressionAllowed: control };
  }
  const head = context.classHeads[context.classHeads.length - 1];
  const inClassHead =
    head &&
    head.parens === context.parentheses.length &&
    head.braces === context.blocks.length &&
    head.brackets === context.brackets;
  if (inClassHead && char === '<') head.angles++;
  if (inClassHead && char === '>' && source[index - 1] !== '=' && head.angles)
    head.angles--;
  if (char === '[') context.brackets++;
  if (char === ']') context.brackets--;
  if (char === '{') {
    const classBody = inClassHead && head.angles === 0;
    if (classBody) context.classHeads.pop();
    const block =
      context.statementStart ||
      context.previous === ')' ||
      context.previous === '>';
    context.blocks.push(
      classBody
        ? head.declaration
        : block &&
            !(context.previous === ')' && context.afterFunctionParameters)
    );
    context.previous = char;
    context.statementStart = block;
    return { end: index + 1, expressionAllowed: true };
  }
  if (char === '}') {
    const block = context.blocks.pop() ?? false;
    context.previous = char;
    context.statementStart = block;
    return { end: index + 1, expressionAllowed: block };
  }
  if (source.startsWith('...', index)) {
    context.previous = '...';
    context.statementStart = false;
    return { end: index + 3, expressionAllowed: true };
  }
  context.previous = char;
  context.statementStart = char === ';';
  if (char === '!' && source[index + 1] !== '=') {
    // Prefix negation expects an operand; TypeScript's postfix assertion ends one.
    return { end: index + 1, expressionAllowed };
  }
  if ((char === '+' || char === '-') && source[index + 1] === char) {
    return { end: index + 2, expressionAllowed };
  }
  return { end: index + 1, expressionAllowed: !/[)\]}.]/.test(char) };
};

/** Return the offset after a matching }, starting immediately after the opening {. */
export const skipJsExpression = (
  source: string,
  index: number,
  matches?: TemplateMatch[]
): number | null => {
  let depth = 1;
  let i = index;
  let expressionAllowed = true;
  const context = createContext(false);
  while (i < source.length) {
    const char = source[i];
    if (char === '<' && expressionAllowed) {
      const match = extractTemplate(source, i);
      if (match) {
        matches?.push(match);
        i = match.end;
        expressionAllowed = false;
        context.previous = 'template';
        context.statementStart = false;
        continue;
      }
    }
    if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return i + 1;
    const token = nextJsToken(source, i, expressionAllowed, context, matches);
    i = token.end;
    expressionAllowed = token.expressionAllowed;
  }
  return null;
};

const skipTag = (source: string, index: number): number | null => {
  let i = index;
  while (i < source.length) {
    const char = source[i];
    if (char === '"' || char === "'") i = skipQuoted(source, i, char);
    else if (char === '{') {
      const end = skipJsExpression(source, i + 1);
      if (end === null) return null;
      i = end;
    } else if (char === '>') return i + 1;
    else i++;
  }
  return null;
};

export function skipTrivia(source: string, index: number): number {
  while (index < source.length) {
    if (/\s/.test(source[index])) index++;
    else if (source.startsWith('/*', index))
      index = skipBlockComment(source, index);
    else if (source.startsWith('//', index))
      index = skipLineComment(source, index + 2);
    else break;
  }
  return index;
}

// Object keys and methods named class do not introduce a class body.
function startsClassHead(source: string, end: number): boolean {
  const next = skipTrivia(source, end);
  jsIdentifier.lastIndex = next;
  return (
    source[next] === '{' || source[next] === '<' || jsIdentifier.test(source)
  );
}

// TSX uses a trailing comma, default, modifier, or constraint to distinguish
// generic arrows. A constraint can resemble boolean props: verify the arrow.
function startsTypeParameters(source: string, start: number): boolean {
  jsIdentifier.lastIndex = start + 1;
  const first = jsIdentifier.exec(source);
  if (!first) return false;
  let pos = skipTrivia(source, jsIdentifier.lastIndex);
  if (first[0] === 'const') {
    jsIdentifier.lastIndex = pos;
    if (!jsIdentifier.test(source)) return false;
    pos = skipTrivia(source, jsIdentifier.lastIndex);
  }
  if (source[pos] === ',' || source[pos] === '=') return true;
  if (first[0] !== 'const' && !source.startsWith('extends', pos)) return false;
  let depth = 1;
  while (pos < source.length) {
    pos = skipTrivia(source, pos);
    const char = source[pos++];
    if (char === '"' || char === "'") pos = skipQuoted(source, pos - 1, char);
    else if (char === '<') depth++;
    else if (char === '>' && source[pos - 2] !== '=' && --depth === 0) break;
  }
  pos = skipTrivia(source, pos);
  if (depth || source[pos] !== '(') return false;
  const context = createContext(false);
  let expressionAllowed = true;
  do {
    const token = nextJsToken(source, pos, expressionAllowed, context);
    pos = token.end;
    expressionAllowed = token.expressionAllowed;
  } while (pos < source.length && context.parentheses.length);
  pos = skipTrivia(source, pos);
  return source.startsWith('=>', pos) || source[pos] === ':';
}

const extractTemplate = (
  source: string,
  start: number
): TemplateMatch | null => {
  if (!startsMarkup(source, start) || source[start + 1] === '/') return null;
  if (startsTypeParameters(source, start)) return null;
  let pos = start;
  let depth = 0;
  while (pos < source.length) {
    if (source.startsWith('<!--', pos)) {
      const end = source.indexOf('-->', pos + 4);
      if (end === -1) return null;
      pos = end + 3;
      continue;
    }
    if (source[pos] === '{') {
      const end = skipJsExpression(source, pos + 1);
      if (end !== null) {
        pos = end;
        continue;
      }
      // Still extract a malformed template when possible so compile can diagnose it.
    }
    if (startsMarkup(source, pos)) {
      const closing = source[pos + 1] === '/';
      const end = skipTag(source, pos + (closing ? 2 : 1));
      if (end === null) return null;
      depth += closing ? -1 : 1;
      if (!closing && source[end - 2] === '/') depth--;
      pos = end;
      if (depth === 0)
        return { start, end: pos, snippet: source.slice(start, pos) };
      continue;
    }
    // Template text is not JavaScript: quotes and // or /* have no special meaning here.
    pos++;
  }
  return null;
};

export const scanTemplates = (code: string): TemplateMatch[] => {
  const matches: TemplateMatch[] = [];
  let index = 0;
  let expressionAllowed = true;
  const context = createContext(true);
  while (index < code.length) {
    if (code[index] === '<' && expressionAllowed) {
      const match = extractTemplate(code, index);
      if (match) {
        matches.push(match);
        index = match.end;
        expressionAllowed = false;
        context.previous = 'template';
        context.statementStart = false;
        continue;
      }
    }
    const token = nextJsToken(code, index, expressionAllowed, context, matches);
    index = token.end;
    expressionAllowed = token.expressionAllowed;
  }
  return matches;
};
