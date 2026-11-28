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

// Parse the host language only. Parenthesized placeholders keep offsets and
// line breaks intact, including when markup ends a concise arrow body.
function enclosingCallbacks(
  expression: string,
  matches: TemplateMatch[],
  factories: Factories,
  mode: Mode
): Range[] {
  if (!matches.length) return [];
  let host = '';
  let end = 0;
  for (const match of matches) {
    host +=
      expression.slice(end, match.start) +
      '(_' +
      match.snippet.slice(2, -1).replace(/[^\r\n\u2028\u2029]/g, ' ') +
      ')';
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
  if (!(host.includes('=>') || host.includes('function')) || !hasName(host))
    return [];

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
  const ranges: Range[] = [];
  type HostNode = Range & {
    type: string;
    params?: HostNode[];
    body?: HostNode;
    id?: HostNode;
  };

  function captures(node: HostNode): boolean {
    const mentionsFactory = (binding: HostNode) =>
      hasName(
        host.slice(binding.start - prefix.length, binding.end - prefix.length)
      );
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
      matches.some(
        match =>
          node.start <= prefix.length + match.start &&
          prefix.length + match.end <= node.end
      )
    ) {
      ranges.push({
        start: node.start - prefix.length,
        end: node.end - prefix.length,
      });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      visit(child, key === 'arguments');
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
  return {
    options: {
      ...options,
      templateFactory: `${binding}.render`,
      templateFragmentFactory: `${binding}.fragment()`,
    },
    open: `(${binding} => `,
    close: `)({ render: (...${binding}) => ${options.templateFactory}(...${binding}), fragment: () => ${options.templateFragmentFactory} })`,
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
  const ranges = enclosingCallbacks(source, matches, options, mode);
  const capture = ranges.length ? captureFactories(options, source) : undefined;
  let index = 0;
  const used = new Set<Range>();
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
      result.appendRight(range.start, capture.open);
      result.appendLeft(range.end, capture.close);
    }
  return result;
}
