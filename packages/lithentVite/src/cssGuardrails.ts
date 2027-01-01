import { basename } from 'node:path';
import { parse } from '@babel/parser';
import {
  transform as transformCss,
  type Selector,
  type SelectorComponent,
} from 'lightningcss';

export type CssGuardrailMode = 'off' | 'warn' | 'error';

export type CssGuardrailRule =
  | 'global-leak'
  | 'token-bypass'
  | 'class-mismatch';

export interface CssGuardrailDiagnostic {
  rule: CssGuardrailRule;
  code:
    | 'bare-global-selector'
    | 'unscoped-css-file'
    | 'hardcoded-color'
    | 'unknown-scoped-class'
    | 'unused-scoped-class';
  severity: 'warn' | 'error';
  file: string;
  line?: number;
  message: string;
  detail?: string;
}

export interface LithentCssGuardrailsOptions {
  /**
   * Token bypass check for hardcoded colors in `*.scoped.css` (`DC-13`).
   * Defaults to `'warn'` when `tokens.css` exists in the project, and `'off'`
   * (auto-skipped) when absent (`#188` RQ-8). Pass `'error'` to fail builds.
   */
  tokens?: CssGuardrailMode;
  /**
   * Global selector leak check (`DC-11`, `RQ-9`):
   * - Always checks bare `:global(...)` without a local scope anchor in
   *   `*.scoped.css` (default `'warn'`).
   * - Checks non-allowlisted plain `.css` files when `tokens.css` exists in the
   *   project (or when explicitly configured to `'warn'`/`'error'`).
   */
  globalLeak?: CssGuardrailMode;
  /**
   * Static `class="..."` ↔ `*.scoped.css` class mismatch check (`RQ-9`).
   * Files with any dynamic class expression or prop spread are skipped to
   * preserve zero false positives (`#188` RQ-8). Defaults to `'warn'`.
   */
  classMismatch?: CssGuardrailMode;
  /**
   * Additional plain `.css` basenames allowlisted for global rules.
   */
  allowedGlobalFiles?: string[];
  /**
   * Optional custom paths to search for `tokens.css`.
   */
  tokensPaths?: string[];
  /**
   * Optional callback invoked whenever a diagnostic is produced.
   */
  onDiagnostic?: (diagnostic: CssGuardrailDiagnostic) => void;
}

export const DEFAULT_ALLOWED_GLOBAL_CSS = [
  'tokens.css',
  'reset.css',
  'normalize.css',
  'fonts.css',
  'global.css',
  'globals.css',
] as const;

const IGNORE_FILE_RE = /\/\*\s*lithent-css-ignore-file\b[\s\S]*?\*\//;
const IGNORE_LINE_RE = /\/\*\s*lithent-css-ignore\b[\s\S]*?\*\//;
const STANDALONE_IGNORE_LINE_RE =
  /^(?:\{\s*)?\/\*\s*lithent-css-ignore\b[\s\S]*?\*\/(?:\s*\})?$/;
const CSS_MODULE_RE = /\.module\.css$/i;

const HARDCODED_COLOR_RE =
  /(?:#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|\b(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb)\s*\()/i;

const COLOR_FN_RE = /\b(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb)\s*\(/i;

const isGlobalPseudo = (component: SelectorComponent): boolean =>
  component.type === 'pseudo-class' &&
  component.kind === 'custom-function' &&
  component.name === 'global';

const isLineIgnored = (lines: string[], lineNumber: number): boolean => {
  const idx = lineNumber - 1;
  if (idx < 0 || idx >= lines.length) return false;
  if (IGNORE_LINE_RE.test(lines[idx])) return true;
  // Honor a standalone `/* lithent-css-ignore */` (or JSX `{/* ... */}`)
  // comment on the immediately preceding non-empty line, without leaking an
  // inline comment from an earlier declaration onto the next rule.
  for (let prev = idx - 1; prev >= 0; prev -= 1) {
    const trimmed = lines[prev].trim();
    if (!trimmed) continue;
    return STANDALONE_IGNORE_LINE_RE.test(trimmed);
  }
  return false;
};

/**
 * Mask CSS comments, string literals, and `url(...)` arguments with spaces
 * while preserving line breaks so delimiters (`;`, `{`, `}`) and `#hash`
 * inside strings/URLs never cause false positives (`#188` RQ-8).
 */
const maskCssNonCodeKeepLines = (css: string): string => {
  let out = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    const ch = css[i];
    // Block comment
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      out += css.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
      continue;
    }
    // Quoted string
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (css[j] === '\\') {
          j += 2;
          continue;
        }
        if (css[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += css.slice(i, j).replace(/[^\n]/g, ' ');
      i = j;
      continue;
    }
    // `url(...)` — mask its argument so `url(#abc)` / `url(data:image/svg+xml;...)`
    // neither split declarations on `;` nor trigger `#hex` color detection.
    if (
      (ch === 'u' || ch === 'U') &&
      (i === 0 || !/[A-Za-z0-9_-]/.test(css[i - 1])) &&
      /^url\s*\(/i.test(css.slice(i))
    ) {
      const openIdx = css.indexOf('(', i);
      let j = openIdx + 1;
      let depth = 1;
      while (j < len && depth > 0) {
        const c = css[j];
        if (c === '"' || c === "'") {
          const q = c;
          j += 1;
          while (j < len) {
            if (css[j] === '\\') {
              j += 2;
              continue;
            }
            if (css[j] === q) {
              j += 1;
              break;
            }
            j += 1;
          }
          continue;
        }
        if (c === '(') depth += 1;
        else if (c === ')') depth -= 1;
        j += 1;
      }
      out += css.slice(i, j).replace(/[^\n]/g, ' ');
      i = j;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
};

/**
 * Strip `var(...)` calls and token-derived color functions (e.g.
 * `oklch(from var(--color-accent) l c h / 0.5)`, `rgb(var(--accent-rgb) / 0.2)`)
 * so token fallbacks and relative/channel token colors never trigger false
 * `hardcoded-color` alerts (`#188` RQ-8).
 */
const stripTokenDerivedValues = (value: string): string => {
  let out = '';
  let i = 0;
  const len = value.length;

  while (i < len) {
    const rest = value.slice(i);
    // Skip `var(...)` (including fallback colors like `var(--accent, #2563eb)`).
    if (
      (i === 0 || !/[A-Za-z0-9_-]/.test(value[i - 1])) &&
      /^var\s*\(/i.test(rest)
    ) {
      const openIdx = value.indexOf('(', i);
      let depth = 1;
      let j = openIdx + 1;
      while (j < len && depth > 0) {
        if (value[j] === '(') depth += 1;
        else if (value[j] === ')') depth -= 1;
        j += 1;
      }
      out += ' ';
      i = j;
      continue;
    }

    // Check color functions: if their arguments reference `var(...)`, treat as token-derived.
    const fnMatch =
      (i === 0 || !/[A-Za-z0-9_-]/.test(value[i - 1])) &&
      COLOR_FN_RE.exec(rest);
    if (fnMatch && fnMatch.index === 0) {
      const openIdx = i + fnMatch[0].length - 1;
      let depth = 1;
      let j = openIdx + 1;
      while (j < len && depth > 0) {
        if (value[j] === '(') depth += 1;
        else if (value[j] === ')') depth -= 1;
        j += 1;
      }
      const args = value.slice(openIdx + 1, j - 1);
      if (/\bvar\s*\(/i.test(args)) {
        out += ' ';
        i = j;
        continue;
      }
    }

    out += value[i];
    i += 1;
  }

  return out;
};

const stripBalancedPseudo = (text: string, prefix: string): string => {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text.startsWith(prefix, i)) {
      const openIdx = text.indexOf('(', i + prefix.length);
      if (openIdx === -1) {
        out += text[i];
        i += 1;
        continue;
      }
      let depth = 1;
      let j = openIdx + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '(') depth += 1;
        else if (text[j] === ')') depth -= 1;
        j += 1;
      }
      i = j;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
};

const splitTopLevelCommas = (
  text: string,
  baseLine: number
): Array<{ text: string; line: number }> => {
  const parts: Array<{ text: string; line: number }> = [];
  let start = 0;
  let line = baseLine;
  let segStartLine = baseLine;
  let parenDepth = 0;
  let bracketDepth = 0;

  const pushSlice = (endIdx: number) => {
    const raw = text.slice(start, endIdx);
    const trimmed = raw.trim();
    if (!trimmed) return;
    const leadIdx = raw.indexOf(trimmed[0]);
    const leadNewlines = (raw.slice(0, leadIdx).match(/\n/g) || []).length;
    parts.push({ text: trimmed, line: segStartLine + leadNewlines });
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n') {
      line += 1;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      pushSlice(i);
      start = i + 1;
      segStartLine = line;
    }
  }
  pushSlice(text.length);
  return parts;
};

/**
 * Detect bare `:global(...)` selectors in `*.scoped.css` that have no local
 * scope anchor (`DC-11`).
 *
 * Valid (anchored): `.prose :global(h2)`, `:global([data-theme="dark"]) .card`,
 * `.card:global(.open)`, `.prose { & :global(blockquote) {} }`,
 * `.prose { :global(h2) {} }` (implicit CSS nesting inside a local rule).
 * Invalid (bare leak): `:global(.btn)`, `:global(h2, h3)`,
 * `.card, :global(.leaked)`.
 */
export const findBareGlobalSelectors = (
  css: string,
  _file?: string
): Array<{ line: number; detail: string }> => {
  if (IGNORE_FILE_RE.test(css) || !css.includes(':global')) return [];

  const rawLines = css.split('\n');
  const masked = maskCssNonCodeKeepLines(css);
  const found: Array<{ line: number; detail: string }> = [];

  // Track block stack: `'at'` for grouping at-rules (`@media`, `@supports`,
  // `@container`, `@layer`, `@scope`) and `'style'` for style rules.
  // A selector inside a `'style'` block already has an outer local anchor
  // (CSS Nesting), unless that outer block itself was bare.
  const blockStack: Array<'at' | 'style'> = [];
  let styleDepth = 0;
  let lineNo = 1;
  let headerStart = 0;
  let headerStartLine = 1;

  for (let i = 0; i < masked.length; i += 1) {
    const ch = masked[i];
    if (ch === '\n') {
      lineNo += 1;
      continue;
    }
    if (ch === ';') {
      headerStart = i + 1;
      headerStartLine = lineNo;
      continue;
    }
    if (ch === '{') {
      const header = masked.slice(headerStart, i);
      const trimmedHeader = header.trim();
      const isAtRule = trimmedHeader.startsWith('@');

      if (!isAtRule && styleDepth === 0 && /:global\s*\(/.test(trimmedHeader)) {
        const selectors = splitTopLevelCommas(header, headerStartLine);
        for (const sel of selectors) {
          if (!/:global\s*\(/.test(sel.text)) continue;
          const remainder = stripBalancedPseudo(sel.text, ':global').trim();
          if (remainder.length > 0) continue;
          if (isLineIgnored(rawLines, sel.line)) continue;
          found.push({ line: sel.line, detail: sel.text });
        }
      }

      if (isAtRule) {
        blockStack.push('at');
      } else {
        blockStack.push('style');
        styleDepth += 1;
      }
      headerStart = i + 1;
      headerStartLine = lineNo;
      continue;
    }
    if (ch === '}') {
      const popped = blockStack.pop();
      if (popped === 'style' && styleDepth > 0) {
        styleDepth -= 1;
      }
      headerStart = i + 1;
      headerStartLine = lineNo;
    }
  }

  return found;
};

/**
 * Check a `*.scoped.css` stylesheet for hardcoded color values bypassing
 * `tokens.css` custom properties (`DC-13`).
 */
export const checkTokenBypassInCss = (
  css: string,
  file: string,
  severity: 'warn' | 'error'
): CssGuardrailDiagnostic[] => {
  if (IGNORE_FILE_RE.test(css)) return [];

  const rawLines = css.split('\n');
  const masked = maskCssNonCodeKeepLines(css);
  const diagnostics: CssGuardrailDiagnostic[] = [];

  // Scan inside `{ ... }` blocks so both multiline and single-line declarations
  // (e.g. `.card { color: #ff0000; }`) are inspected while strings, `url(...)`,
  // selectors, and `@media` queries are never misread as declarations.
  let lineNo = 1;
  let braceDepth = 0;
  let segStart = 0;
  let segLine = 1;

  const inspectSegment = (segment: string, startLine: number) => {
    const colonIdx = segment.indexOf(':');
    if (colonIdx === -1) return;
    const prop = segment.slice(0, colonIdx).trim();
    if (!prop || prop.startsWith('--') || !/^[A-Za-z-]+$/.test(prop)) {
      return;
    }
    const valuePart = segment.slice(colonIdx + 1);
    const cleaned = stripTokenDerivedValues(valuePart);
    const match = HARDCODED_COLOR_RE.exec(cleaned);
    if (!match) return;

    const leadingNewlines = (
      segment.slice(0, segment.indexOf(prop)).match(/\n/g) || []
    ).length;
    const declLine = startLine + leadingNewlines;
    if (isLineIgnored(rawLines, declLine)) return;

    diagnostics.push({
      rule: 'token-bypass',
      code: 'hardcoded-color',
      severity,
      file,
      line: declLine,
      detail: match[0],
      message: `Hardcoded color "${match[0]}" in ${file}:${declLine}. Prefer a semantic token from tokens.css (e.g. var(--color-*)), or suppress with /* lithent-css-ignore */.`,
    });
  };

  for (let i = 0; i < masked.length; i += 1) {
    const ch = masked[i];
    if (ch === '\n') {
      lineNo += 1;
      continue;
    }
    if (ch === '{') {
      braceDepth += 1;
      segStart = i + 1;
      segLine = lineNo;
    } else if (ch === '}') {
      if (braceDepth > 0) {
        inspectSegment(masked.slice(segStart, i), segLine);
        braceDepth -= 1;
      }
      segStart = i + 1;
      segLine = lineNo;
    } else if (ch === ';' && braceDepth > 0) {
      inspectSegment(masked.slice(segStart, i), segLine);
      segStart = i + 1;
      segLine = lineNo;
    }
  }

  return diagnostics;
};

/**
 * Check a plain (non-`*.scoped.css`) stylesheet for unscoped global selector
 * leaks in a 3-Layer project (`RQ-9`, `#188` RQ-8).
 * Skips Vite CSS Modules (`*.module.css`) and allowlisted global stylesheets.
 */
export const checkPlainCssGlobalLeak = (
  css: string,
  file: string,
  severity: 'warn' | 'error',
  allowedGlobalFiles: ReadonlyArray<string> = DEFAULT_ALLOWED_GLOBAL_CSS
): CssGuardrailDiagnostic[] => {
  if (IGNORE_FILE_RE.test(css)) return [];
  if (CSS_MODULE_RE.test(file)) return [];
  const base = basename(file).toLowerCase();
  if (allowedGlobalFiles.some(name => name.toLowerCase() === base)) {
    return [];
  }

  let hasUnscopedRule = false;
  try {
    transformCss({
      filename: file,
      code: Buffer.from(css),
      visitor: {
        Selector(selector: Selector) {
          const onlyRootOrHost = selector.every(
            part =>
              part.type === 'pseudo-class' &&
              (part.kind === 'root' ||
                part.kind === 'host' ||
                part.kind === 'scope')
          );
          if (!onlyRootOrHost) {
            hasUnscopedRule = true;
          }
          return selector;
        },
      },
    });
  } catch {
    return [];
  }

  if (!hasUnscopedRule) return [];

  return [
    {
      rule: 'global-leak',
      code: 'unscoped-css-file',
      severity,
      file,
      line: 1,
      message: `Unscoped global stylesheet "${file}" contains global selectors. Rename to "*.scoped.css" for automatic scoping, or add /* lithent-css-ignore-file */ if global rules are intentional.`,
    },
  ];
};

/**
 * Check `*.scoped.css` for bare `:global(...)` leaks (`DC-11`).
 */
export const checkScopedCssBareGlobal = (
  css: string,
  file: string,
  severity: 'warn' | 'error'
): CssGuardrailDiagnostic[] => {
  const hits = findBareGlobalSelectors(css, file);
  return hits.map(hit => ({
    rule: 'global-leak',
    code: 'bare-global-selector',
    severity,
    file,
    line: hit.line,
    detail: hit.detail,
    message: `Bare ":global(...)" selector without a local scope anchor in ${file}:${hit.line} ("${hit.detail}"). Anchor it to a local selector (e.g. ".prose :global(h2)") or suppress with /* lithent-css-ignore */.`,
  }));
};

const collectClassesFromSelector = (
  selector: Selector,
  classes: Set<string>
): void => {
  for (const part of selector) {
    if (isGlobalPseudo(part)) continue;
    if (part.type === 'class' && typeof part.name === 'string') {
      classes.add(part.name);
      continue;
    }
    if (
      part.type === 'pseudo-class' &&
      (part.kind === 'is' ||
        part.kind === 'where' ||
        part.kind === 'not' ||
        part.kind === 'has')
    ) {
      for (const nested of part.selectors) {
        collectClassesFromSelector(nested, classes);
      }
    }
  }
};

/**
 * Extract all locally scoped class names declared in a `*.scoped.css` file,
 * recursing into `:is()`, `:where()`, `:not()`, and `:has()` while excluding
 * class names inside `:global(...)`.
 */
export const extractScopedCssClasses = (
  css: string,
  file = 'component.scoped.css'
): Set<string> => {
  const classes = new Set<string>();
  try {
    transformCss({
      filename: file,
      code: Buffer.from(css),
      visitor: {
        Selector(selector: Selector) {
          collectClassesFromSelector(selector, classes);
          return selector;
        },
      },
    });
  } catch {
    // ignore malformed CSS
  }
  return classes;
};

interface BabelNode {
  type: string;
  start?: number | null;
  end?: number | null;
  loc?: { start?: { line?: number } } | null;
  [key: string]: unknown;
}

const isNode = (v: unknown): v is BabelNode =>
  !!v && typeof v === 'object' && 'type' in v;

export interface StaticClassUsage {
  name: string;
  line?: number;
  /** True when the line carries `/* lithent-css-ignore *\/` (still counts as used). */
  ignored?: boolean;
}

export interface StaticClassAnalysis {
  hasDynamicClass: boolean;
  hasPlainCssImport: boolean;
  staticClasses: StaticClassUsage[];
  ignoredFile: boolean;
}

const DEFINITE_CHILD_NODE_TYPES = new Set([
  'StringLiteral',
  'NumericLiteral',
  'TemplateLiteral',
  'JSXElement',
  'JSXFragment',
  'CallExpression',
  'ArrayExpression',
]);

/**
 * Statically inspect a `.tsx`/`.jsx` module to collect literal `class="..."` /
 * `className="..."` usages on intrinsic elements and detect whether the module
 * uses any dynamic class expressions, spreads, destructured `fTags`, or
 * `classList` mutations (`#188` RQ-8 zero false positives).
 */
export const analyzeComponentStaticClasses = (
  code: string
): StaticClassAnalysis => {
  if (IGNORE_FILE_RE.test(code)) {
    return {
      hasDynamicClass: false,
      hasPlainCssImport: false,
      staticClasses: [],
      ignoredFile: true,
    };
  }

  let ast;
  try {
    ast = parse(code, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx'],
    });
  } catch {
    return {
      hasDynamicClass: true,
      hasPlainCssImport: false,
      staticClasses: [],
      ignoredFile: false,
    };
  }

  const lines = code.split('\n');
  let hasDynamicClass = false;
  let hasPlainCssImport = false;
  const staticClasses: StaticClassUsage[] = [];

  for (const stmt of ast.program.body as unknown as BabelNode[]) {
    if (stmt.type === 'ImportDeclaration' && isNode(stmt.source)) {
      const spec = String(stmt.source.value ?? '').split(/[?#]/)[0];
      if (/\.css$/i.test(spec) && !/\.scoped\.css$/i.test(spec)) {
        const base = basename(spec).toLowerCase();
        if (base !== 'tokens.css' && base !== 'reset.css') {
          hasPlainCssImport = true;
        }
      }
    }
  }

  const addStaticString = (raw: string, line?: number) => {
    const ignored = Boolean(line && isLineIgnored(lines, line));
    for (const token of raw.split(/\s+/)) {
      const trimmed = token.trim();
      if (trimmed) {
        staticClasses.push({
          name: trimmed,
          line,
          ...(ignored ? { ignored: true } : {}),
        });
      }
    }
  };

  const inspectObjectProps = (obj: BabelNode) => {
    const props = (obj.properties as BabelNode[] | undefined) ?? [];
    for (const prop of props) {
      if (prop.type === 'SpreadElement') {
        hasDynamicClass = true;
        continue;
      }
      if (prop.type !== 'ObjectProperty' || !isNode(prop.key)) continue;
      if (prop.computed) {
        hasDynamicClass = true;
        continue;
      }
      const keyName =
        prop.key.type === 'Identifier'
          ? String(prop.key.name)
          : prop.key.type === 'StringLiteral'
            ? String(prop.key.value)
            : null;
      if (keyName !== 'class' && keyName !== 'className') continue;
      const val = prop.value as BabelNode | undefined;
      if (val?.type === 'StringLiteral' && typeof val.value === 'string') {
        addStaticString(val.value, val.loc?.start?.line);
      } else if (
        val?.type === 'TemplateLiteral' &&
        Array.isArray(val.expressions) &&
        val.expressions.length === 0 &&
        Array.isArray(val.quasis) &&
        val.quasis.length === 1
      ) {
        const raw = String(
          ((val.quasis[0] as BabelNode).value as { cooked?: string })?.cooked ??
            ''
        );
        addStaticString(raw, val.loc?.start?.line);
      } else {
        hasDynamicClass = true;
      }
    }
  };

  const walk = (node: unknown): void => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!isNode(node)) return;

    // Destructuring `const { div, span } = fTags` or accessing `.classList`
    // means static tag-class analysis cannot see every class reference.
    if (
      node.type === 'VariableDeclarator' &&
      isNode(node.id) &&
      node.id.type === 'ObjectPattern' &&
      isNode(node.init) &&
      node.init.type === 'Identifier' &&
      node.init.name === 'fTags'
    ) {
      hasDynamicClass = true;
    }
    if (
      node.type === 'MemberExpression' &&
      !node.computed &&
      isNode(node.property) &&
      node.property.type === 'Identifier' &&
      node.property.name === 'classList'
    ) {
      hasDynamicClass = true;
    }

    if (node.type === 'JSXElement') {
      const opening = node.openingElement as BabelNode;
      const nameNode = opening.name as BabelNode;
      const isIntrinsic =
        nameNode.type === 'JSXIdentifier' &&
        typeof nameNode.name === 'string' &&
        /^[a-z]/.test(nameNode.name);

      if (isIntrinsic) {
        const attributes =
          (opening.attributes as BabelNode[] | undefined) ?? [];
        for (const attr of attributes) {
          if (attr.type === 'JSXSpreadAttribute') {
            hasDynamicClass = true;
            continue;
          }
          if (attr.type !== 'JSXAttribute' || !isNode(attr.name)) continue;
          if (
            attr.name.type !== 'JSXIdentifier' ||
            (attr.name.name !== 'class' && attr.name.name !== 'className')
          ) {
            continue;
          }
          const val = attr.value as BabelNode | null | undefined;
          if (val?.type === 'StringLiteral' && typeof val.value === 'string') {
            addStaticString(val.value, attr.loc?.start?.line);
          } else if (
            val?.type === 'JSXExpressionContainer' &&
            isNode(val.expression) &&
            val.expression.type === 'StringLiteral' &&
            typeof val.expression.value === 'string'
          ) {
            addStaticString(val.expression.value, attr.loc?.start?.line);
          } else {
            hasDynamicClass = true;
          }
        }
      }
    } else if (node.type === 'CallExpression') {
      const callee = node.callee as BabelNode | undefined;
      const args = (node.arguments as BabelNode[] | undefined) ?? [];
      const isFTags =
        callee?.type === 'MemberExpression' &&
        !callee.computed &&
        isNode(callee.object) &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'fTags' &&
        isNode(callee.property) &&
        callee.property.type === 'Identifier' &&
        /^[a-z]/.test(String(callee.property.name));
      const isH =
        callee?.type === 'Identifier' &&
        callee.name === 'h' &&
        args.length >= 2 &&
        args[0].type === 'StringLiteral' &&
        /^[a-z]/.test(String(args[0].value));

      if (isFTags && args.length > 0) {
        if (args[0].type === 'ObjectExpression') {
          inspectObjectProps(args[0]);
        } else if (!DEFINITE_CHILD_NODE_TYPES.has(args[0].type)) {
          // Dynamic props object such as `fTags.div(dynamicProps, 'hi')`.
          hasDynamicClass = true;
        }
      } else if (isH) {
        if (args[1].type === 'ObjectExpression') {
          inspectObjectProps(args[1]);
        } else if (
          args[1].type !== 'NullLiteral' &&
          !(args[1].type === 'Identifier' && args[1].name === 'undefined')
        ) {
          hasDynamicClass = true;
        }
      }
    }

    for (const [key, value] of Object.entries(node)) {
      if (
        key === 'type' ||
        key === 'start' ||
        key === 'end' ||
        key === 'loc' ||
        key === 'extra'
      ) {
        continue;
      }
      walk(value);
    }
  };

  walk(ast.program.body);

  return {
    hasDynamicClass,
    hasPlainCssImport,
    staticClasses,
    ignoredFile: false,
  };
};

/**
 * Compare a component's static `class="..."` usages against the declared class
 * set of its imported `*.scoped.css` files. Skips entirely when the component
 * uses dynamic class expressions/spreads or when global stylesheets are in use
 * (`#188` RQ-8).
 */
export const checkUnknownStaticClasses = (
  analysis: StaticClassAnalysis,
  declaredClasses: ReadonlySet<string>,
  componentFile: string,
  severity: 'warn' | 'error',
  options: { projectHasGlobalCss?: boolean } = {}
): CssGuardrailDiagnostic[] => {
  if (
    analysis.ignoredFile ||
    analysis.hasDynamicClass ||
    analysis.hasPlainCssImport ||
    options.projectHasGlobalCss
  ) {
    return [];
  }

  const seen = new Set<string>();
  const diagnostics: CssGuardrailDiagnostic[] = [];
  for (const usage of analysis.staticClasses) {
    if (
      usage.ignored ||
      declaredClasses.has(usage.name) ||
      seen.has(usage.name)
    )
      continue;
    seen.add(usage.name);
    diagnostics.push({
      rule: 'class-mismatch',
      code: 'unknown-scoped-class',
      severity,
      file: componentFile,
      ...(usage.line ? { line: usage.line } : {}),
      detail: usage.name,
      message: `Static class "${usage.name}" in ${componentFile}${usage.line ? `:${usage.line}` : ''} is not defined in its imported *.scoped.css file(s). Fix the class name or suppress with /* lithent-css-ignore */.`,
    });
  }
  return diagnostics;
};

/**
 * Check a `*.scoped.css` file for declared classes that are never referenced by
 * any of its importing components. Skips when any importer uses dynamic class
 * expressions or spreads (`#188` RQ-8).
 */
export const checkUnusedScopedClasses = (
  cssFile: string,
  declaredClasses: ReadonlySet<string>,
  importers: ReadonlyArray<StaticClassAnalysis>,
  severity: 'warn' | 'error'
): CssGuardrailDiagnostic[] => {
  if (importers.length === 0 || declaredClasses.size === 0) return [];
  if (importers.some(imp => imp.ignoredFile || imp.hasDynamicClass)) {
    return [];
  }

  const used = new Set<string>();
  for (const imp of importers) {
    for (const entry of imp.staticClasses) {
      used.add(entry.name);
    }
  }

  const diagnostics: CssGuardrailDiagnostic[] = [];
  for (const className of declaredClasses) {
    if (used.has(className)) continue;
    diagnostics.push({
      rule: 'class-mismatch',
      code: 'unused-scoped-class',
      severity,
      file: cssFile,
      detail: className,
      message: `Scoped class ".${className}" in ${cssFile} is not referenced by any importing component. Remove it or add /* lithent-css-ignore-file */ if referenced dynamically.`,
    });
  }
  return diagnostics;
};
