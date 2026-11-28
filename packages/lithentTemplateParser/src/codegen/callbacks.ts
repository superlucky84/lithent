import MagicString from 'magic-string';
import { parse, parseExpression, type ParserOptions } from '@babel/parser';
import type { TemplateMatch } from '../docPipe/scan';

const identifier = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/gu;

type Mode = 'expression' | 'document';
type Factories = { templateFactory: string; templateFragmentFactory: string };

interface Range {
  start: number;
  end: number;
}

interface CaptureRange extends Range {
  tryStatement?: Range;
}

// An array literal occupies exactly the markup range, including line breaks.
// Its brackets cannot be parsed as typed arrow parameters before a colon.
function captureRanges(
  expression: string,
  matches: TemplateMatch[],
  factories: Factories,
  mode: Mode
): CaptureRange[] {
  if (!matches.length) return [];
  let host = '';
  let end = 0;
  for (const match of matches) {
    host +=
      expression.slice(end, match.start) +
      '[0' +
      match.snippet.slice(2, -1).replace(/[^\r\n\u2028\u2029]/g, ' ') +
      ']';
    end = match.end;
  }
  host += expression.slice(end);
  const names = new Set(
    (factories.templateFactory + ' ' + factories.templateFragmentFactory).match(
      identifier
    )
  );
  const hasName = (source: string) =>
    source.includes('\\u') ||
    (source.match(identifier) ?? []).some(word => names.has(word));
  if (!/=>|function|catch/.test(host) || !hasName(host)) return [];

  // The synthetic generator lets an expression retain outer await/yield.
  const prefix = mode === 'expression' ? 'async function*(){ return (' : '';
  const parseOptions: ParserOptions = {
    plugins: ['typescript', 'decorators-legacy'],
    sourceType: 'unambiguous',
    allowSuperOutsideMethod: true,
    allowNewTargetOutsideFunction: true,
    errorRecovery: true,
  };
  let root;
  try {
    root =
      mode === 'document'
        ? parse(host, parseOptions)
        : parseExpression(prefix + host + '\n); }', parseOptions);
  } catch {
    // A partial or invalid host still needs the regular template diagnostics.
    return [];
  }
  const ranges: CaptureRange[] = [];
  type HostNode = Range & {
    type: string;
    params?: HostNode[];
    param?: HostNode;
    body?: HostNode;
    handler?: HostNode;
    id?: HostNode;
  };

  const mentionsFactory = (binding: HostNode) =>
    hasName(
      host.slice(binding.start - prefix.length, binding.end - prefix.length)
    );
  const containsMarkup = (node: HostNode) =>
    matches.some(
      match =>
        node.start <= prefix.length + match.start &&
        prefix.length + match.end <= node.end
    );
  const rangeOf = (node: HostNode): Range => ({
    start: node.start - prefix.length,
    end: node.end - prefix.length,
  });

  function captures(node: HostNode): boolean {
    if (
      node.params?.some(mentionsFactory) ||
      (node.id && mentionsFactory(node.id))
    )
      return true;
    // Check declarations in this callback, leaving nested callbacks in their
    // own scope. A reference to an enclosing factory does not shadow it.
    function declares(value: unknown): boolean {
      if (!value || typeof value !== 'object') return false;
      if (Array.isArray(value)) return value.some(declares);
      const child = value as HostNode;
      if (child.id && mentionsFactory(child.id)) return true;
      if (/Function|Method/.test(child.type)) return false;
      return Object.values(child).some(declares);
    }
    return declares(node.body);
  }

  function visit(value: unknown, argument = false): void {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(child => visit(child, argument));
      return;
    }
    if (!('type' in value)) return;
    const node = value as HostNode;
    if (
      (argument || mode === 'expression') &&
      (node.type === 'ArrowFunctionExpression' ||
        node.type === 'FunctionExpression') &&
      captures(node) &&
      containsMarkup(node)
    ) {
      ranges.push(rangeOf(node));
      return;
    }
    const handler = node.handler;
    const captureCatch =
      node.type === 'TryStatement' &&
      handler?.param &&
      mentionsFactory(handler.param) &&
      containsMarkup(handler);
    if (captureCatch)
      ranges.push({ ...rangeOf(handler), tryStatement: rangeOf(node) });
    const call =
      node.type === 'CallExpression' || node.type === 'OptionalCallExpression';
    for (const [key, child] of Object.entries(node)) {
      if (captureCatch && key === 'handler') continue;
      const forwarded =
        argument &&
        ((node.type === 'ConditionalExpression' &&
          (key === 'consequent' || key === 'alternate')) ||
          (node.type === 'LogicalExpression' &&
            (key === 'left' || key === 'right')) ||
          ((node.type.startsWith('TS') ||
            node.type === 'ParenthesizedExpression') &&
            key === 'expression') ||
          (node.type === 'SequenceExpression' && key === 'expressions'));
      visit(
        child,
        key === 'arguments' || (call && key === 'callee') || forwarded
      );
    }
  }
  visit(root.type === 'FunctionExpression' ? root.body : root);
  return ranges.sort((a, b) => a.start - b.start);
}

export function captureFactories<T extends Factories>(
  options: T,
  source: string
) {
  const scope =
    source + options.templateFactory + options.templateFragmentFactory;
  const identifiers = scope.replace(
    /\\+u(?:\{([0-9a-f]+)\}|([0-9a-f]{4}))/gi,
    (raw, long, short) => {
      const point = parseInt(long ?? short, 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : raw;
    }
  );
  let binding = '$factory';
  while (identifiers.includes(binding)) binding += '$';
  const factories = `{ render: (...${binding}) => ${options.templateFactory}(...${binding}), fragment: () => ${options.templateFragmentFactory} }`;
  return {
    declaration: `const ${binding} = ${factories};`,
    options: {
      ...options,
      templateFactory: `${binding}.render`,
      templateFragmentFactory: `${binding}.fragment()`,
    },
    open: `(${binding} => `,
    close: `)(${factories})`,
  };
}

export function rewriteTemplates<T extends Factories>(
  source: string,
  matches: TemplateMatch[],
  options: T,
  mode: Mode,
  compileMatch: (match: TemplateMatch, scoped: T) => string | null
): MagicString {
  const result = new MagicString(source);
  const ranges = captureRanges(source, matches, options, mode);
  const capture = ranges.length ? captureFactories(options, source) : undefined;
  let index = 0;
  const used = new Set<CaptureRange>();
  for (const match of matches) {
    while (ranges[index]?.end <= match.start) index++;
    const range = ranges[index];
    const inside = capture && range && range.start <= match.start;
    const code = compileMatch(match, inside ? capture.options : options);
    if (code !== null) {
      result.overwrite(match.start, match.end, code);
      if (inside) used.add(range);
    }
  }
  if (capture)
    for (const range of used) {
      if (range.tryStatement) {
        // Keep return, await and yield in the original function while capturing
        // the factories outside the catch parameter's lexical scope.
        result.appendRight(range.tryStatement.start, '{' + capture.declaration);
        result.appendLeft(range.tryStatement.end, '}');
      } else {
        result.appendRight(range.start, capture.open);
        result.appendLeft(range.end, capture.close);
      }
    }
  return result;
}
