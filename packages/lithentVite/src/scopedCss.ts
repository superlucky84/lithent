import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { parse } from '@babel/parser';
import {
  transform as transformCss,
  type Selector,
  type SelectorComponent,
  type SelectorList,
  type TokenOrValue,
} from 'lightningcss';
import MagicString from 'magic-string';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import {
  DEFAULT_ALLOWED_GLOBAL_CSS,
  analyzeComponentStaticClasses,
  checkPlainCssGlobalLeak,
  checkScopedCssBareGlobal,
  checkTokenBypassInCss,
  checkUnknownStaticClasses,
  checkUnusedScopedClasses,
  extractScopedCssClasses,
  type CssGuardrailDiagnostic,
  type LithentCssGuardrailsOptions,
  type StaticClassAnalysis,
} from './cssGuardrails';
import {
  extractDesignSystemManifest,
  findTokensCssFile,
  type DesignSystemManifest,
} from './designSystem';

export const DEFAULT_SCOPED_CSS_PREFIX = 'data-l-';
export const DEFAULT_SHADOW_HELPER_IMPORT = 'lithent/element/scoped';
export const SCOPED_CSS_MAP_ENDPOINT = '/@lithent-scoped-css/map';
export const SCOPED_CSS_CLIENT_URL = '/@lithent-scoped-css/client';
const SCOPED_CSS_CLIENT_ID = '\0virtual:lithent-scoped-css/client';
export const SCOPED_CSS_WS_EVENT = 'lithent:scoped-css:map';

export type ScopedCssShadowMode = false | true | 'only';

export interface ScopedCssMapEntry {
  scopeAttr: string;
  cssFile: string;
  componentFiles: string[];
}

export interface LithentScopedCssOptions {
  /**
   * Enable automatic Shadow DOM `adoptedStyleSheets` registration via
   * `lithent/element/scoped`.
   * - `false` (default): Light DOM static CSS only (0B JS style runtime in prod).
   * - `true`: Hybrid mode — emits static Light DOM CSS and registers lazy sheets
   *   for `ShadowRoot`.
   * - `'only'`: Shadow DOM widget mode — adopts lazy sheets into `ShadowRoot`
   *   without emitting Light DOM CSS.
   */
  shadow?: ScopedCssShadowMode;
  /**
   * Prefix for generated scope attributes. Defaults to `'data-l-'`.
   */
  attributePrefix?: string;
  /**
   * Module specifier used to import Shadow DOM scope helpers when `shadow` is
   * enabled. Defaults to `'lithent/element/scoped'`.
   */
  shadowHelperImport?: string;
  /**
   * Static CSS guardrails (`DC-11`, `DC-13`, `#188` RQ-8).
   * Enabled by default: auto-skips token & plain-CSS checks when `tokens.css`
   * is absent (0 false positives on 1.x apps). Pass `false` to disable, or an
   * options object (e.g. `{ tokens: 'error' }`) to customize severity.
   */
  guardrails?: boolean | LithentCssGuardrailsOptions;
  /**
   * Optional callback invoked whenever a `.scoped.css` scope mapping is
   * recorded (used by dev tooling / Phase 7 `layoutAudit` reverse mapping).
   */
  onScopeMap?: (entry: ScopedCssMapEntry) => void;
}

export interface LithentScopedCssApi {
  getScopeMap(): ReadonlyMap<string, ScopedCssMapEntry>;
  getRelativeScopeMap(): Record<string, ScopedCssMapEntry>;
  getDiagnostics(): ReadonlyArray<CssGuardrailDiagnostic>;
  getDesignSystem(): DesignSystemManifest | null;
}

export interface ScopedCssResult {
  code: string;
  scopeAttr: string;
}

export interface ScopedJsxImport {
  specifier: string;
  cssFile: string;
  scopeAttr: string;
}

export interface ScopedJsxTransformResult {
  code: string;
  map: ReturnType<MagicString['generateMap']>;
  transformed: boolean;
}

const SCRIPT_FILE_RE = /\.[cm]?[tj]sx?$/;
const SCOPED_CSS_FILE_RE = /\.scoped\.css$/i;
const RAW_OR_URL_QUERY_RE = /[?&](?:raw|url)\b/;
const INLINE_QUERY_RE = /[?&]inline\b/;

const normalizePosix = (filePath: string): string =>
  filePath.replace(/\\/g, '/');

export const cleanModuleId = (id: string): string => id.split(/[?#]/)[0];

export const isScopedCssRequest = (id: string): boolean =>
  SCOPED_CSS_FILE_RE.test(cleanModuleId(id));

export const isRawOrUrlCssQuery = (id: string): boolean =>
  RAW_OR_URL_QUERY_RE.test(id);

export const isInlineCssQuery = (id: string): boolean =>
  INLINE_QUERY_RE.test(id);

/**
 * DC-10: Deterministic scope attribute hashed from the `.scoped.css` file path
 * relative to project root. Identical across dev, SSR, client prod builds, and
 * multiple `.tsx` importers of the same `.scoped.css`.
 */
export const computeScopeAttribute = (
  cssFilePath: string,
  root?: string,
  prefix = DEFAULT_SCOPED_CSS_PREFIX
): string => {
  const normalizedFile = normalizePosix(cssFilePath);
  let key = normalizedFile;
  if (root) {
    const rel = normalizePosix(relative(root, cssFilePath));
    if (rel && !rel.startsWith('..') && !rel.startsWith('/')) {
      key = rel;
    }
  }
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 8);
  return `${prefix}${hash}`;
};

const serializeTokenOrValue = (
  items: TokenOrValue[],
  prevIsDimensionN = false
): string => {
  let out = '';
  let lastWasDimensionN = prevIsDimensionN;

  for (const item of items) {
    if (item.type === 'token') {
      const token = item.value;
      switch (token.type) {
        case 'ident':
          out += token.value;
          lastWasDimensionN = false;
          break;
        case 'at-keyword':
          out += `@${token.value}`;
          lastWasDimensionN = false;
          break;
        case 'hash':
        case 'id-hash':
          out += `#${token.value}`;
          lastWasDimensionN = false;
          break;
        case 'string':
          out += JSON.stringify(token.value);
          lastWasDimensionN = false;
          break;
        case 'unquoted-url':
          out += `url(${token.value})`;
          lastWasDimensionN = false;
          break;
        case 'delim':
          out += token.value;
          lastWasDimensionN = false;
          break;
        case 'number':
          if (lastWasDimensionN && token.value >= 0) {
            out += `+${token.value}`;
          } else {
            out += String(token.value);
          }
          lastWasDimensionN = false;
          break;
        case 'percentage':
          out += `${token.value * 100}%`;
          lastWasDimensionN = false;
          break;
        case 'dimension':
          out += `${token.value}${token.unit}`;
          lastWasDimensionN = token.unit.toLowerCase() === 'n';
          break;
        case 'white-space':
          out += token.value;
          lastWasDimensionN = false;
          break;
        case 'colon':
          out += ':';
          lastWasDimensionN = false;
          break;
        case 'semicolon':
          out += ';';
          lastWasDimensionN = false;
          break;
        case 'comma':
          out += ',';
          lastWasDimensionN = false;
          break;
        case 'include-match':
          out += '~=';
          lastWasDimensionN = false;
          break;
        case 'dash-match':
          out += '|=';
          lastWasDimensionN = false;
          break;
        case 'prefix-match':
          out += '^=';
          lastWasDimensionN = false;
          break;
        case 'suffix-match':
          out += '$=';
          lastWasDimensionN = false;
          break;
        case 'substring-match':
          out += '*=';
          lastWasDimensionN = false;
          break;
        case 'function':
          out += `${token.value}(`;
          lastWasDimensionN = false;
          break;
        case 'parenthesis-block':
          out += '(';
          lastWasDimensionN = false;
          break;
        case 'square-bracket-block':
          out += '[';
          lastWasDimensionN = false;
          break;
        case 'curly-bracket-block':
          out += '{';
          lastWasDimensionN = false;
          break;
        case 'close-parenthesis':
          out += ')';
          lastWasDimensionN = false;
          break;
        case 'close-square-bracket':
          out += ']';
          lastWasDimensionN = false;
          break;
        case 'close-curly-bracket':
          out += '}';
          lastWasDimensionN = false;
          break;
        default:
          lastWasDimensionN = false;
          break;
      }
    } else if (item.type === 'function') {
      out += `${item.value.name}(${serializeTokenOrValue(item.value.arguments)})`;
      lastWasDimensionN = false;
    } else if (item.type === 'length') {
      out += `${item.value.value}${item.value.unit}`;
      lastWasDimensionN = false;
    } else if (item.type === 'dashed-ident') {
      out += item.value;
      lastWasDimensionN = false;
    } else if (item.type === 'color') {
      lastWasDimensionN = false;
    }
  }
  return out;
};

const parseSelectorList = (
  selectorText: string,
  filename: string
): SelectorList => {
  let parsed: SelectorList = [];
  transformCss({
    filename,
    code: Buffer.from(`${selectorText} {}`),
    visitor: {
      Rule: {
        style(rule) {
          parsed = rule.value.selectors;
          return rule;
        },
      },
    },
  });
  return parsed;
};

const makeScopeWhere = (scopeAttr: string): SelectorComponent => ({
  type: 'pseudo-class',
  kind: 'where',
  selectors: [[{ type: 'attribute', name: scopeAttr }]],
});

const isGlobalPseudo = (
  component: SelectorComponent
): component is Extract<
  SelectorComponent,
  { type: 'pseudo-class'; kind: 'custom-function' }
> =>
  component.type === 'pseudo-class' &&
  component.kind === 'custom-function' &&
  component.name === 'global';

const isUnscopedBoundaryComponent = (component: SelectorComponent): boolean => {
  if (component.type === 'nesting') return true;
  if (component.type !== 'pseudo-class') return false;
  if (
    component.kind === 'custom-function' &&
    component.name === 'host-context'
  ) {
    return true;
  }
  return (
    component.kind === 'host' ||
    component.kind === 'root' ||
    component.kind === 'scope'
  );
};

const insertScopeIntoCompound = (
  compound: SelectorComponent[],
  scopeAttr: string
): SelectorComponent[] => {
  if (compound.length === 0) return compound;
  if (compound.some(isUnscopedBoundaryComponent)) return compound;

  const pseudoElementIdx = compound.findIndex(
    part => part.type === 'pseudo-element'
  );
  // Standalone pseudo-elements (e.g. `::slotted(.item)`, `::part(btn)`,
  // `::backdrop`) do not carry the local component's scope attribute.
  if (pseudoElementIdx === 0) return compound;

  const whereScope = makeScopeWhere(scopeAttr);
  if (pseudoElementIdx === -1) {
    return [...compound, whereScope];
  }
  return [
    ...compound.slice(0, pseudoElementIdx),
    whereScope,
    ...compound.slice(pseudoElementIdx),
  ];
};

const expandGlobalPseudo = (
  part: Extract<
    SelectorComponent,
    { type: 'pseudo-class'; kind: 'custom-function' }
  >,
  filename: string
): SelectorComponent[] => {
  const raw = serializeTokenOrValue(part.arguments).trim();
  if (!raw) return [];
  const globalSelectors = parseSelectorList(raw, filename);
  if (globalSelectors.length === 0) return [];
  if (globalSelectors.length === 1) return globalSelectors[0];
  return [
    {
      type: 'pseudo-class',
      kind: 'is',
      selectors: globalSelectors,
    },
  ];
};

const rewriteCompound = (
  compound: SelectorComponent[],
  scopeAttr: string,
  filename: string
): SelectorComponent[] => {
  const out: SelectorComponent[] = [];
  let hasLocalPart = false;

  for (const part of compound) {
    if (isGlobalPseudo(part)) {
      out.push(...expandGlobalPseudo(part, filename));
      continue;
    }
    hasLocalPart = true;
    out.push(rewriteFunctionalPseudo(part, scopeAttr, filename));
  }

  if (!hasLocalPart) {
    // Pure `:global(...)` segment: keep completely unscoped (DC-11).
    return out;
  }

  return insertScopeIntoCompound(out, scopeAttr);
};

const rewriteFunctionalPseudo = (
  component: SelectorComponent,
  scopeAttr: string,
  filename: string
): SelectorComponent => {
  if (component.type !== 'pseudo-class') return component;

  if (component.kind === 'has') {
    return {
      ...component,
      selectors: component.selectors.map(sel =>
        rewriteSelector(sel, scopeAttr, filename)
      ),
    };
  }

  if (
    component.kind === 'is' ||
    component.kind === 'where' ||
    component.kind === 'not'
  ) {
    return {
      ...component,
      selectors: component.selectors.map(sel =>
        rewriteNestedSelectorList(sel, scopeAttr, filename)
      ),
    };
  }

  return component;
};

/**
 * Inside `:is()`, `:where()`, `:not()`:
 * - Unwrap any `:global(...)` tokens.
 * - If the selector has combinators (e.g. `:is(.a > .b)`), scope its segments
 *   so descendants stay isolated.
 * - If it is a single simple compound (e.g. `.btn:not(.disabled)`), leave the
 *   outer compound to carry `:where([data-l-<hash>])` so `:not(.disabled)` does
 *   not invert the scope attribute.
 */
const rewriteNestedSelectorList = (
  selector: Selector,
  scopeAttr: string,
  filename: string
): Selector => {
  const hasCombinator = selector.some(part => part.type === 'combinator');
  if (hasCombinator) {
    return rewriteSelector(selector, scopeAttr, filename);
  }

  const out: SelectorComponent[] = [];
  for (const part of selector) {
    if (isGlobalPseudo(part)) {
      out.push(...expandGlobalPseudo(part, filename));
    } else {
      out.push(rewriteFunctionalPseudo(part, scopeAttr, filename));
    }
  }
  return out;
};

const rewriteSelector = (
  selector: Selector,
  scopeAttr: string,
  filename: string
): Selector => {
  const out: SelectorComponent[] = [];
  let current: SelectorComponent[] = [];

  for (const part of selector) {
    if (part.type === 'combinator') {
      if (current.length > 0) {
        out.push(...rewriteCompound(current, scopeAttr, filename));
        current = [];
      }
      out.push(part);
    } else {
      current.push(part);
    }
  }
  if (current.length > 0) {
    out.push(...rewriteCompound(current, scopeAttr, filename));
  }

  return out;
};

/**
 * DC-9 & DC-11: Rewrite all style rule selectors in a `.scoped.css` stylesheet
 * using Lightning CSS's `Selector` visitor to append zero-specificity
 * `:where([data-l-<hash>])` on every local compound segment, while unwrapping
 * `:global(...)`.
 */
export const scopeCss = (
  css: string,
  scopeAttr: string,
  filename = 'component.scoped.css'
): ScopedCssResult => {
  const result = transformCss({
    filename,
    code: Buffer.from(css),
    visitor: {
      Selector(selector) {
        return rewriteSelector(selector, scopeAttr, filename);
      },
    },
  });

  return {
    code: result.code.toString(),
    scopeAttr,
  };
};

interface BabelNode {
  type: string;
  start?: number | null;
  end?: number | null;
  [key: string]: unknown;
}

const isBabelNode = (value: unknown): value is BabelNode =>
  !!value && typeof value === 'object' && 'type' in value;

const isIntrinsicJsxName = (nameNode: BabelNode): boolean =>
  nameNode.type === 'JSXIdentifier' &&
  typeof nameNode.name === 'string' &&
  /^[a-z]/.test(nameNode.name);

const hasJsxAttribute = (opening: BabelNode, attrName: string): boolean => {
  const attributes = opening.attributes as BabelNode[] | undefined;
  if (!Array.isArray(attributes)) return false;
  return attributes.some(
    attr =>
      attr.type === 'JSXAttribute' &&
      isBabelNode(attr.name) &&
      attr.name.type === 'JSXIdentifier' &&
      attr.name.name === attrName
  );
};

const getJsxRefExpr = (attr: BabelNode | undefined): BabelNode | null => {
  if (!attr || !isBabelNode(attr.value)) return null;
  const val = attr.value;
  if (
    val.type === 'JSXExpressionContainer' &&
    isBabelNode(val.expression) &&
    val.expression.start != null &&
    val.expression.end != null
  ) {
    return val.expression;
  }
  return null;
};

/**
 * Find static side-effect `*.scoped.css` import declarations in a module's AST.
 * Value imports (e.g. `import css from './Card.scoped.css?inline'`) and
 * `?inline` / `?raw` / `?url` queries are excluded so callers can inspect or
 * pass compiled scoped CSS strings without triggering JSX scoping or rewrite.
 */
export const collectScopedCssSpecifiers = (
  code: string
): Array<{ specifier: string; start: number; end: number }> => {
  const ast = parse(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
  });
  const found: Array<{ specifier: string; start: number; end: number }> = [];
  for (const stmt of ast.program.body) {
    if (stmt.type !== 'ImportDeclaration') continue;
    if (stmt.importKind === 'type') continue;
    if (stmt.specifiers.length > 0) continue;
    const specifier = stmt.source.value;
    if (
      !isScopedCssRequest(specifier) ||
      isRawOrUrlCssQuery(specifier) ||
      isInlineCssQuery(specifier)
    ) {
      continue;
    }
    if (stmt.start != null && stmt.end != null) {
      found.push({ specifier, start: stmt.start, end: stmt.end });
    }
  }
  return found;
};

/**
 * DC-9 & DC-10: Tag every intrinsic HTML/SVG JSX element in a `.tsx`/`.jsx`
 * file with `data-l-<hash>=""` for each `.scoped.css` file imported by that
 * module. Custom components (`<Child />`, `<ns.Item />`) and Fragments are
 * skipped (true donut scoping).
 *
 * When `shadow` is `true` or `'only'`, also attaches lazy Shadow DOM style
 * adoption refs via `lithent/element/scoped` on root-level intrinsic JSX,
 * `fTags.<tag>()`, and `h('<tag>')` elements. When `shadow` is `false`
 * (default Light DOM), 0B JS style runtime is emitted.
 */
export const transformScopedJsx = (
  code: string,
  id: string,
  imports: ScopedJsxImport[],
  options: {
    shadow?: ScopedCssShadowMode;
    shadowHelperImport?: string;
  } = {}
): ScopedJsxTransformResult | null => {
  if (imports.length === 0) return null;

  const shadowMode = options.shadow ?? false;
  const shadowHelperImport =
    options.shadowHelperImport ?? DEFAULT_SHADOW_HELPER_IMPORT;

  const ast = parse(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
  });

  const s = new MagicString(code);
  const scopeAttrs = [...new Set(imports.map(entry => entry.scopeAttr))];
  const importBySpecifier = new Map<string, ScopedJsxImport>();
  for (const entry of imports) {
    if (!importBySpecifier.has(entry.specifier)) {
      importBySpecifier.set(entry.specifier, entry);
    }
  }

  let transformed = false;
  let needsCreateRef = false;
  let needsMergeRef = false;
  let needsWithScopeRef = false;

  // Track end position of last import statement so shadow constants are
  // initialized before any top-level executable statements (no TDZ).
  let lastImportEnd = 0;
  for (const stmt of ast.program.body) {
    if (stmt.type === 'ImportDeclaration' && stmt.end != null) {
      lastImportEnd = stmt.end;
    }
  }

  // Handle Shadow DOM imports if enabled (side-effect imports only).
  const shadowImports: Array<{ varName: string; scopeAttr: string }> = [];
  if (shadowMode) {
    let idx = 0;
    for (const stmt of ast.program.body) {
      if (
        stmt.type !== 'ImportDeclaration' ||
        stmt.importKind === 'type' ||
        stmt.specifiers.length > 0
      ) {
        continue;
      }
      const entry = importBySpecifier.get(stmt.source.value);
      if (!entry || stmt.start == null || stmt.end == null) continue;

      const varName = `__lithentScopedCss_${idx++}`;
      shadowImports.push({ varName, scopeAttr: entry.scopeAttr });

      const inlineSpecifier = entry.specifier.includes('?')
        ? `${entry.specifier}&inline`
        : `${entry.specifier}?inline`;

      if (shadowMode === 'only') {
        s.overwrite(
          stmt.start,
          stmt.end,
          `import ${varName} from ${JSON.stringify(inlineSpecifier)};`
        );
      } else {
        s.appendRight(
          stmt.end,
          `\nimport ${varName} from ${JSON.stringify(inlineSpecifier)};`
        );
      }
      transformed = true;
    }
  }

  const wrapSpreadArgument = (
    spreadNode: BabelNode,
    preserveExisting: boolean
  ): void => {
    const arg = spreadNode.argument as BabelNode | undefined;
    if (!arg || arg.start == null || arg.end == null) return;
    needsWithScopeRef = true;
    s.prependLeft(arg.start, '__lithentWithScopeRef(');
    s.appendRight(
      arg.end,
      preserveExisting
        ? ', __lithentScopeStyles, true)'
        : ', __lithentScopeStyles)'
    );
    transformed = true;
  };

  const wrapObjectRefProp = (prop: BabelNode): boolean => {
    if (prop.shorthand) {
      if (prop.start == null || prop.end == null) return false;
      needsMergeRef = true;
      s.prependLeft(prop.start, 'ref: __lithentMergeScopeRef(');
      s.appendRight(prop.end, ', __lithentScopeStyles)');
      transformed = true;
      return true;
    }
    const val = prop.value as BabelNode | undefined;
    if (val && val.start != null && val.end != null) {
      needsMergeRef = true;
      s.prependLeft(val.start, '__lithentMergeScopeRef(');
      s.appendRight(val.end, ', __lithentScopeStyles)');
      transformed = true;
      return true;
    }
    return false;
  };

  const walk = (node: unknown, insideIntrinsicParent: boolean): void => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, insideIntrinsicParent);
      return;
    }
    if (!isBabelNode(node)) return;

    if (node.type === 'JSXElement') {
      const opening = node.openingElement as BabelNode;
      const nameNode = opening.name as BabelNode;
      const isIntrinsic = isIntrinsicJsxName(nameNode);

      if (isIntrinsic && opening.end != null) {
        const missingAttrs = scopeAttrs.filter(
          attr => !hasJsxAttribute(opening, attr)
        );
        const insertPos = opening.selfClosing
          ? opening.end - 2
          : opening.end - 1;

        if (missingAttrs.length > 0) {
          const prevChar = code[insertPos - 1] ?? '';
          const leading = /\s/.test(prevChar) ? '' : ' ';
          const suffix =
            leading + missingAttrs.map(attr => `${attr}=""`).join(' ');
          s.appendLeft(insertPos, suffix);
          transformed = true;
        }

        // In Shadow DOM mode, attach lazy adoption ref on root-level intrinsic
        // JSX elements (not direct children of an already-handled intrinsic
        // element in the same file).
        if (shadowMode && shadowImports.length > 0 && !insideIntrinsicParent) {
          const attributes =
            (opening.attributes as BabelNode[] | undefined) ?? [];
          let lastRefIdx = -1;
          let lastRefAttr: BabelNode | undefined;
          const spreadEntries: Array<{ idx: number; node: BabelNode }> = [];

          for (let i = 0; i < attributes.length; i++) {
            const attr = attributes[i];
            if (
              attr.type === 'JSXAttribute' &&
              isBabelNode(attr.name) &&
              attr.name.type === 'JSXIdentifier' &&
              attr.name.name === 'ref'
            ) {
              lastRefIdx = i;
              lastRefAttr = attr;
            } else if (attr.type === 'JSXSpreadAttribute') {
              spreadEntries.push({ idx: i, node: attr });
            }
          }

          if (spreadEntries.length === 0) {
            if (lastRefAttr) {
              const expr = getJsxRefExpr(lastRefAttr);
              if (expr && expr.start != null && expr.end != null) {
                needsMergeRef = true;
                s.prependLeft(expr.start, '__lithentMergeScopeRef(');
                s.appendRight(expr.end, ', __lithentScopeStyles)');
                transformed = true;
              }
            } else {
              needsCreateRef = true;
              s.appendLeft(insertPos, ' ref={__lithentScopeRef}');
              transformed = true;
            }
          } else {
            const lastSpreadIdx = spreadEntries[spreadEntries.length - 1].idx;
            const refExpr = getJsxRefExpr(lastRefAttr);

            if (lastRefIdx > lastSpreadIdx) {
              // Explicit `ref` after all spreads wins over every spread.
              if (refExpr && refExpr.start != null && refExpr.end != null) {
                needsMergeRef = true;
                s.prependLeft(refExpr.start, '__lithentMergeScopeRef(');
                s.appendRight(refExpr.end, ', __lithentScopeStyles)');
                transformed = true;
              }
            } else if (
              refExpr &&
              refExpr.start != null &&
              refExpr.end != null
            ) {
              // Explicit `ref` before one or more spreads: merge the ref, then
              // wrap subsequent spreads with `preserveExisting=true` so they
              // only override when the spread object itself declares `ref`.
              needsMergeRef = true;
              s.prependLeft(refExpr.start, '__lithentMergeScopeRef(');
              s.appendRight(refExpr.end, ', __lithentScopeStyles)');
              transformed = true;
              for (const entry of spreadEntries) {
                if (entry.idx > lastRefIdx) {
                  wrapSpreadArgument(entry.node, true);
                }
              }
            } else {
              // One or more spreads with no overriding expression `ref`:
              // first spread always provides a scope ref; subsequent spreads
              // preserve the earlier ref unless they declare their own `ref`.
              wrapSpreadArgument(spreadEntries[0].node, false);
              for (let i = 1; i < spreadEntries.length; i++) {
                wrapSpreadArgument(spreadEntries[i].node, true);
              }
            }
          }
        }
      }

      // Walk attribute expressions (e.g. render props / JSX inside props) as
      // fresh roots, and walk children with updated intrinsic-parent flag.
      walk(opening.attributes, false);
      walk(node.children, isIntrinsic);
      return;
    }

    if (node.type === 'JSXFragment') {
      walk(node.children, false);
      return;
    }

    if (node.type === 'CallExpression' && node.end != null) {
      const callee = node.callee as BabelNode | undefined;
      const args = (node.arguments as BabelNode[] | undefined) ?? [];
      const attachShadowRef = Boolean(
        shadowMode && shadowImports.length > 0 && !insideIntrinsicParent
      );

      const injectIntoObjectExpr = (
        obj: BabelNode,
        attrs: string[],
        withShadowRef: boolean
      ) => {
        if (obj.start == null || obj.end == null) return;
        const props = (obj.properties as BabelNode[] | undefined) ?? [];
        const existingKeys = new Set<string>();
        let lastRefIdx = -1;
        let lastRefProp: BabelNode | undefined;
        const spreadEntries: Array<{ idx: number; node: BabelNode }> = [];

        for (let i = 0; i < props.length; i++) {
          const prop = props[i];
          if (prop.type === 'SpreadElement') {
            spreadEntries.push({ idx: i, node: prop });
            continue;
          }
          if (
            prop.type !== 'ObjectProperty' ||
            prop.computed ||
            !isBabelNode(prop.key)
          ) {
            continue;
          }
          let keyName: string | null = null;
          if (
            prop.key.type === 'StringLiteral' &&
            typeof prop.key.value === 'string'
          ) {
            keyName = prop.key.value;
          } else if (
            prop.key.type === 'Identifier' &&
            typeof prop.key.name === 'string'
          ) {
            keyName = prop.key.name;
          }
          if (keyName) {
            existingKeys.add(keyName);
            if (keyName === 'ref') {
              lastRefIdx = i;
              lastRefProp = prop;
            }
          }
        }

        const extraPairs: string[] = [];
        if (withShadowRef) {
          if (spreadEntries.length === 0) {
            if (lastRefProp) {
              wrapObjectRefProp(lastRefProp);
            } else {
              needsCreateRef = true;
              extraPairs.push('ref: __lithentScopeRef');
            }
          } else {
            const lastSpreadIdx = spreadEntries[spreadEntries.length - 1].idx;
            if (lastRefIdx > lastSpreadIdx) {
              if (lastRefProp) {
                wrapObjectRefProp(lastRefProp);
              }
            } else if (lastRefProp) {
              wrapObjectRefProp(lastRefProp);
              for (const entry of spreadEntries) {
                if (entry.idx > lastRefIdx) {
                  wrapSpreadArgument(entry.node, true);
                }
              }
            } else {
              wrapSpreadArgument(spreadEntries[0].node, false);
              for (let i = 1; i < spreadEntries.length; i++) {
                wrapSpreadArgument(spreadEntries[i].node, true);
              }
            }
          }
        }

        const missing = attrs.filter(a => !existingKeys.has(a));
        const allPairs = [
          ...missing.map(a => `${JSON.stringify(a)}: ""`),
          ...extraPairs,
        ];
        if (allPairs.length === 0) return;

        const fields = allPairs.join(', ');
        if (props.length === 0) {
          s.appendLeft(obj.end - 1, ` ${fields} `);
        } else {
          const lastProp = props[props.length - 1];
          const insertAt =
            lastProp && lastProp.end != null ? lastProp.end : obj.end - 1;
          const afterLast = code.slice(insertAt, obj.end - 1);
          const hasTrailingComma = afterLast.trimStart().startsWith(',');
          if (hasTrailingComma) {
            const commaIdx = code.indexOf(',', insertAt);
            s.appendRight(commaIdx + 1, ` ${fields}`);
          } else {
            s.appendRight(insertAt, `, ${fields}`);
          }
        }
        transformed = true;
      };

      const isFTagsIntrinsic =
        callee &&
        callee.type === 'MemberExpression' &&
        !callee.computed &&
        isBabelNode(callee.object) &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'fTags' &&
        isBabelNode(callee.property) &&
        callee.property.type === 'Identifier' &&
        typeof callee.property.name === 'string' &&
        /^[a-z]/.test(callee.property.name);

      if (isFTagsIntrinsic) {
        const attrFields = scopeAttrs
          .map(a => `${JSON.stringify(a)}: ""`)
          .join(', ');
        const makeNewPropsLiteral = () => {
          if (attachShadowRef) {
            needsCreateRef = true;
            return `{ ${attrFields}, ref: __lithentScopeRef }`;
          }
          return `{ ${attrFields} }`;
        };
        if (args.length === 0) {
          s.appendLeft(node.end - 1, makeNewPropsLiteral());
          transformed = true;
        } else if (args[0].type === 'ObjectExpression') {
          injectIntoObjectExpr(args[0], scopeAttrs, attachShadowRef);
        } else if (
          args[0].start != null &&
          (args[0].type === 'StringLiteral' ||
            args[0].type === 'NumericLiteral' ||
            args[0].type === 'TemplateLiteral' ||
            args[0].type === 'JSXElement' ||
            args[0].type === 'JSXFragment' ||
            args[0].type === 'CallExpression' ||
            args[0].type === 'ArrayExpression')
        ) {
          s.prependLeft(args[0].start, `${makeNewPropsLiteral()}, `);
          transformed = true;
        }
        if (args.length > 0 && args[0].type === 'ObjectExpression') {
          walk(args[0], false);
          walk(args.slice(1), true);
        } else {
          walk(args, true);
        }
        return;
      }

      const isHIntrinsic =
        callee &&
        callee.type === 'Identifier' &&
        callee.name === 'h' &&
        args.length >= 1 &&
        args[0].type === 'StringLiteral' &&
        typeof args[0].value === 'string' &&
        /^[a-z]/.test(args[0].value);

      if (isHIntrinsic) {
        const attrFields = scopeAttrs
          .map(a => `${JSON.stringify(a)}: ""`)
          .join(', ');
        const makeNewPropsLiteral = () => {
          if (attachShadowRef) {
            needsCreateRef = true;
            return `{ ${attrFields}, ref: __lithentScopeRef }`;
          }
          return `{ ${attrFields} }`;
        };
        if (args.length === 1 && args[0].end != null) {
          s.appendRight(args[0].end, `, ${makeNewPropsLiteral()}`);
          transformed = true;
        } else if (args.length >= 2) {
          const propsArg = args[1];
          if (propsArg.type === 'ObjectExpression') {
            injectIntoObjectExpr(propsArg, scopeAttrs, attachShadowRef);
          } else if (
            propsArg.start != null &&
            propsArg.end != null &&
            (propsArg.type === 'NullLiteral' ||
              (propsArg.type === 'Identifier' && propsArg.name === 'undefined'))
          ) {
            s.overwrite(propsArg.start, propsArg.end, makeNewPropsLiteral());
            transformed = true;
          } else if (propsArg.start != null && propsArg.end != null) {
            if (attachShadowRef) {
              needsWithScopeRef = true;
              s.prependLeft(propsArg.start, '{ ...__lithentWithScopeRef(');
              s.appendRight(
                propsArg.end,
                `, __lithentScopeStyles), ${attrFields} }`
              );
            } else {
              s.prependLeft(propsArg.start, '{ ...(');
              s.appendRight(propsArg.end, `), ${attrFields} }`);
            }
            transformed = true;
          }
        }
        if (args.length >= 2) {
          walk(args[1], false);
          walk(args.slice(2), true);
        }
        return;
      }
    }

    // Expressions inside JSXExpressionContainer (conditionals, .map(), etc.)
    // start a fresh root check so conditional/mapped branches still adopt styles
    // if mounted inside a custom component or Fragment.
    const nextInside =
      node.type === 'JSXExpressionContainer' ? insideIntrinsicParent : false;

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
      walk(value, nextInside);
    }
  };

  walk(ast.program.body, false);

  if (shadowMode && shadowImports.length > 0) {
    const helperImports: string[] = [];
    if (needsCreateRef) {
      helperImports.push('createScopeRef as __lithentCreateScopeRef');
    }
    if (needsMergeRef) {
      helperImports.push('mergeScopeRef as __lithentMergeScopeRef');
    }
    if (needsWithScopeRef) {
      helperImports.push('withScopeRef as __lithentWithScopeRef');
    }
    if (helperImports.length > 0) {
      const stylesTuple = shadowImports
        .map(item => `[${JSON.stringify(item.scopeAttr)}, ${item.varName}]`)
        .join(', ');
      s.prepend(
        `import { ${helperImports.join(', ')} } from ${JSON.stringify(shadowHelperImport)};\n`
      );
      const decls = [`\nconst __lithentScopeStyles = [${stylesTuple}];`];
      if (needsCreateRef) {
        decls.push(
          `const __lithentScopeRef = __lithentCreateScopeRef(__lithentScopeStyles);`
        );
      }
      s.appendRight(lastImportEnd, `${decls.join('\n')}\n`);
    }
  }

  if (!transformed) return null;

  return {
    code: s.toString(),
    map: s.generateMap({ hires: true, source: id }),
    transformed: true,
  };
};

const IGNORE_FILE_RE = /\/\*\s*lithent-css-ignore-file\b[\s\S]*?\*\//;

const normalizeBasePrefix = (base?: string): string => {
  if (!base || base === '/' || base === './') return '';
  const withLead = base.startsWith('/') ? base : `/${base}`;
  return withLead.replace(/\/+$/, '');
};

const isLoopbackRemote = (addr?: string): boolean => {
  if (!addr) return true;
  const normalized = addr.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized === 'localhost'
  );
};

const extractHostname = (hostHeader: string): string => {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    return closeIdx === -1 ? trimmed : trimmed.slice(1, closeIdx);
  }
  const colonIdx = trimmed.indexOf(':');
  return colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx);
};

const isLoopbackHostname = (hostname: string): boolean =>
  hostname === 'localhost' ||
  hostname === '127.0.0.1' ||
  hostname === '::1' ||
  hostname === '[::1]';

const isAllowedDevRequest = (req: {
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}): boolean => {
  if (!isLoopbackRemote(req.socket?.remoteAddress)) return false;
  const host = req.headers?.host;
  const hostStr = Array.isArray(host) ? host[0] : host;
  if (hostStr && !isLoopbackHostname(extractHostname(hostStr))) {
    return false;
  }
  const origin = req.headers?.origin;
  const originStr = Array.isArray(origin) ? origin[0] : origin;
  if (originStr) {
    try {
      const parsed = new URL(originStr);
      if (!isLoopbackHostname(parsed.hostname.toLowerCase())) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
};

const detectRouterAppDir = (
  resolvedConfig: ResolvedConfig | undefined
): string | undefined => {
  if (!resolvedConfig?.root || !resolvedConfig.plugins) return undefined;
  for (const p of resolvedConfig.plugins) {
    const api = p.api as { app?: () => { appDir?: string } } | undefined;
    const rawAppDir =
      typeof api?.app === 'function' ? api.app()?.appDir : undefined;
    if (typeof rawAppDir === 'string' && rawAppDir.trim()) {
      const rel = normalizePosix(
        relative(resolvedConfig.root, resolve(resolvedConfig.root, rawAppDir))
      );
      return rel && !rel.startsWith('..') && !rel.startsWith('/')
        ? rel
        : rawAppDir;
    }
  }
  return undefined;
};

const generateDevScopeMapClientCode = (mapEndpoint: string): string => `
const map = (window.__LITHENT_SCOPED_CSS_MAP__ =
  window.__LITHENT_SCOPED_CSS_MAP__ || Object.create(null));

const applyEntries = (entries) => {
  if (!entries || typeof entries !== 'object') return;
  for (const [key, value] of Object.entries(entries)) {
    map[key] = value;
  }
};

if (typeof fetch === 'function') {
  fetch(${JSON.stringify(mapEndpoint)})
    .then(res => (res.ok ? res.json() : null))
    .then(data => applyEntries(data && data.scopes))
    .catch(() => {});
}

if (import.meta.hot) {
  import.meta.hot.on(${JSON.stringify(SCOPED_CSS_WS_EVENT)}, payload => {
    applyEntries(payload && payload.scopes);
  });
}
`;

/**
 * Creates the Vite plugins implementing Pillar D (`#226`) auto-scoped CSS:
 * 1. `lithent:scoped-css-jsx` (`enforce: 'pre'`): tags intrinsic HTML JSX tags
 *    with deterministic `data-l-<hash>=""` attributes for `.scoped.css` imports.
 * 2. `lithent:scoped-css` (`enforce: 'pre'`): rewrites `.scoped.css` selectors
 *    with Lightning CSS to `:where([data-l-<hash>])`, unwraps `:global(...)`,
 *    and runs `ax-dx` static CSS guardrails (`DC-11`, `DC-13`).
 * 3. `lithent:scoped-css-dev` (`apply: 'serve'`, 0B in prod): exposes the
 *    dev-only `data-l-<hash>` → `{ cssFile, componentFiles }` reverse map over
 *    HTTP/HMR for `@axtape/core` `layoutAudit` and Dev MCP.
 */
export const lithentScopedCssPlugin = (
  options: LithentScopedCssOptions = {}
): Plugin[] => {
  const shadow = options.shadow ?? false;
  const prefix = options.attributePrefix ?? DEFAULT_SCOPED_CSS_PREFIX;
  const shadowHelperImport =
    options.shadowHelperImport ?? DEFAULT_SHADOW_HELPER_IMPORT;
  const guardrailsEnabled = options.guardrails !== false;
  const guardrailOpts: LithentCssGuardrailsOptions =
    options.guardrails && typeof options.guardrails === 'object'
      ? options.guardrails
      : {};
  const allowedGlobalFiles = [
    ...DEFAULT_ALLOWED_GLOBAL_CSS,
    ...(guardrailOpts.allowedGlobalFiles ?? []),
  ];

  let config: ResolvedConfig | undefined;
  let devServer: ViteDevServer | undefined;
  let hasTokensFile = false;
  let projectHasGlobalCss = false;
  let detectedAppDir: string | undefined;

  const scopeMap = new Map<string, ScopedCssMapEntry>();
  const diagnosticsByKey = new Map<string, CssGuardrailDiagnostic[]>();
  const declaredClassesByCss = new Map<string, Set<string> | null>();
  const importersByCss = new Map<string, Map<string, StaticClassAnalysis>>();

  const toRelPath = (filePath: string): string => {
    const normalized = normalizePosix(filePath);
    if (!config?.root) return normalized;
    const rel = normalizePosix(relative(config.root, filePath));
    return rel && !rel.startsWith('..') && !rel.startsWith('/')
      ? rel
      : normalized;
  };

  const toRelativeEntry = (entry: ScopedCssMapEntry): ScopedCssMapEntry => ({
    scopeAttr: entry.scopeAttr,
    cssFile: toRelPath(entry.cssFile),
    componentFiles: entry.componentFiles.map(toRelPath),
  });

  const getRelativeScopeMap = (): Record<string, ScopedCssMapEntry> => {
    const out: Record<string, ScopedCssMapEntry> = Object.create(null);
    for (const [attr, entry] of scopeMap.entries()) {
      out[attr] = toRelativeEntry(entry);
    }
    return out;
  };

  const getAllDiagnostics = (): CssGuardrailDiagnostic[] => {
    const all: CssGuardrailDiagnostic[] = [];
    for (const items of diagnosticsByKey.values()) {
      all.push(...items);
    }
    return all;
  };

  const buildDesignSystemOptions = () => {
    const appDirTokens = detectedAppDir
      ? [`${detectedAppDir}/tokens.css`, `${detectedAppDir}/styles/tokens.css`]
      : [];
    const appDirUi = detectedAppDir
      ? [`${detectedAppDir}/ui`, `${detectedAppDir}/components/ui`]
      : [];
    return {
      ...(guardrailOpts.tokensPaths || appDirTokens.length > 0
        ? {
            tokensPaths: [
              ...(guardrailOpts.tokensPaths ?? []),
              ...appDirTokens,
              'src/tokens.css',
              'src/styles/tokens.css',
              'app/tokens.css',
              'app/styles/tokens.css',
              'tokens.css',
              'styles/tokens.css',
            ],
          }
        : {}),
      ...(appDirUi.length > 0
        ? {
            uiDirs: [
              ...appDirUi,
              'src/ui',
              'app/ui',
              'src/components/ui',
              'app/components/ui',
              'ui',
            ],
          }
        : {}),
    };
  };

  const detectGlobalUtilityCss = (root: string, appDir?: string): boolean => {
    const candidates = [
      ...(appDir
        ? [
            `${appDir}/global.css`,
            `${appDir}/globals.css`,
            `${appDir}/styles/global.css`,
            `${appDir}/styles/globals.css`,
          ]
        : []),
      'src/global.css',
      'src/globals.css',
      'src/styles/global.css',
      'src/styles/globals.css',
      'app/global.css',
      'app/globals.css',
      'global.css',
      'globals.css',
    ];
    return candidates.some(rel => existsSync(resolve(root, rel)));
  };

  const recordScope = (
    scopeAttr: string,
    cssFile: string,
    componentFile?: string
  ) => {
    const normalizedCss = normalizePosix(cssFile);
    let entry = scopeMap.get(scopeAttr);
    if (!entry) {
      entry = { scopeAttr, cssFile: normalizedCss, componentFiles: [] };
      scopeMap.set(scopeAttr, entry);
    }
    if (componentFile) {
      const normalizedComp = normalizePosix(componentFile);
      if (!entry.componentFiles.includes(normalizedComp)) {
        entry.componentFiles.push(normalizedComp);
      }
    }
    options.onScopeMap?.(entry);
    if (devServer) {
      devServer.ws.send(SCOPED_CSS_WS_EVENT, {
        scopes: { [scopeAttr]: toRelativeEntry(entry) },
      });
    }
  };

  const pruneComponentLinks = (
    componentFile: string,
    keepCssFiles?: ReadonlySet<string>
  ) => {
    const normalizedComp = normalizePosix(componentFile);
    for (const [cssFile, map] of importersByCss.entries()) {
      if (keepCssFiles?.has(cssFile)) continue;
      map.delete(normalizedComp);
      if (map.size === 0) {
        importersByCss.delete(cssFile);
      }
    }
    for (const entry of scopeMap.values()) {
      if (keepCssFiles?.has(entry.cssFile)) continue;
      const idx = entry.componentFiles.indexOf(normalizedComp);
      if (idx !== -1) {
        entry.componentFiles.splice(idx, 1);
      }
    }
  };

  const setFileDiagnostics = (
    fileKey: string,
    ctx: { warn?: (msg: string) => void; error?: (msg: string) => never },
    items: CssGuardrailDiagnostic[]
  ) => {
    if (items.length === 0) {
      diagnosticsByKey.delete(fileKey);
      return;
    }
    diagnosticsByKey.set(fileKey, items);
    for (const diag of items) {
      guardrailOpts.onDiagnostic?.(diag);
      if (diag.severity === 'error') {
        if (typeof ctx.error === 'function') {
          ctx.error(`[@lithent/lithent-vite] ${diag.message}`);
        } else {
          throw new Error(`[@lithent/lithent-vite] ${diag.message}`);
        }
      } else {
        ctx.warn?.(`[@lithent/lithent-vite] ${diag.message}`);
      }
    }
  };

  const effectiveModes = () => ({
    tokens: guardrailOpts.tokens ?? (hasTokensFile ? 'warn' : 'off'),
    bareGlobal: guardrailOpts.globalLeak ?? 'warn',
    plainGlobal: guardrailOpts.globalLeak ?? (hasTokensFile ? 'warn' : 'off'),
    classMismatch: guardrailOpts.classMismatch ?? 'warn',
  });

  const api: { lithentScopedCss: LithentScopedCssApi } = {
    lithentScopedCss: {
      getScopeMap: () => scopeMap,
      getRelativeScopeMap,
      getDiagnostics: () => getAllDiagnostics(),
      getDesignSystem: () =>
        config?.root
          ? extractDesignSystemManifest(config.root, buildDesignSystemOptions())
          : null,
    },
  };

  const jsxPlugin: Plugin = {
    name: 'lithent:scoped-css-jsx',
    enforce: 'pre',
    api,
    configResolved(resolvedConfig) {
      config = resolvedConfig;
      detectedAppDir = detectRouterAppDir(resolvedConfig);
      hasTokensFile = Boolean(
        resolvedConfig.root &&
          findTokensCssFile(resolvedConfig.root, buildDesignSystemOptions())
      );
      projectHasGlobalCss = Boolean(
        resolvedConfig.root &&
          detectGlobalUtilityCss(resolvedConfig.root, detectedAppDir)
      );
    },
    buildStart() {
      diagnosticsByKey.clear();
      declaredClassesByCss.clear();
      importersByCss.clear();
    },
    async transform(code, id) {
      const cleanId = cleanModuleId(id);
      const normId = normalizePosix(cleanId);
      if (normId.includes('/node_modules/') || !SCRIPT_FILE_RE.test(cleanId)) {
        return null;
      }

      if (!code.includes('.scoped.css')) {
        diagnosticsByKey.delete(`jsx:${normId}`);
        pruneComponentLinks(cleanId);
        return null;
      }

      let rawImports: Array<{ specifier: string; start: number; end: number }>;
      try {
        rawImports = collectScopedCssSpecifiers(code);
      } catch {
        return null;
      }
      if (rawImports.length === 0) {
        diagnosticsByKey.delete(`jsx:${normId}`);
        pruneComponentLinks(cleanId);
        return null;
      }

      const resolvedImports: ScopedJsxImport[] = [];
      const activeCssFiles = new Set<string>();
      for (const item of rawImports) {
        let resolvedPath: string | undefined;
        if (typeof this.resolve === 'function') {
          const resolved = await this.resolve(item.specifier, cleanId, {
            skipSelf: true,
          });
          if (resolved?.id) {
            resolvedPath = cleanModuleId(resolved.id);
          }
        }
        if (!resolvedPath) {
          resolvedPath = resolve(
            dirname(cleanId),
            cleanModuleId(item.specifier)
          );
        }
        const scopeAttr = computeScopeAttribute(
          resolvedPath,
          config?.root,
          prefix
        );
        activeCssFiles.add(normalizePosix(resolvedPath));
        recordScope(scopeAttr, resolvedPath, cleanId);
        resolvedImports.push({
          specifier: item.specifier,
          cssFile: resolvedPath,
          scopeAttr,
        });
      }

      pruneComponentLinks(cleanId, activeCssFiles);

      if (guardrailsEnabled) {
        const modes = effectiveModes();
        if (modes.classMismatch !== 'off') {
          const analysis = analyzeComponentStaticClasses(code);
          const unionDeclared = new Set<string>();
          let allCssReadable = true;

          for (const imp of resolvedImports) {
            const normCss = normalizePosix(imp.cssFile);
            let map = importersByCss.get(normCss);
            if (!map) {
              map = new Map<string, StaticClassAnalysis>();
              importersByCss.set(normCss, map);
            }
            map.set(normId, analysis);

            let declared = declaredClassesByCss.get(normCss);
            if (declared === undefined) {
              try {
                const rawCss = readFileSync(imp.cssFile, 'utf8');
                declared = IGNORE_FILE_RE.test(rawCss)
                  ? null
                  : extractScopedCssClasses(rawCss, imp.cssFile);
                declaredClassesByCss.set(normCss, declared);
              } catch {
                allCssReadable = false;
              }
            }
            if (declared) {
              for (const cls of declared) unionDeclared.add(cls);
            } else if (declared === null) {
              allCssReadable = false;
            }
          }

          const unknownDiags =
            allCssReadable && unionDeclared.size > 0
              ? checkUnknownStaticClasses(
                  analysis,
                  unionDeclared,
                  toRelPath(cleanId),
                  modes.classMismatch,
                  {
                    projectHasGlobalCss:
                      projectHasGlobalCss &&
                      guardrailOpts.classMismatch !== 'error',
                  }
                )
              : [];
          setFileDiagnostics(`jsx:${normId}`, this, unknownDiags);
        } else {
          diagnosticsByKey.delete(`jsx:${normId}`);
        }
      }

      const result = transformScopedJsx(code, cleanId, resolvedImports, {
        shadow,
        shadowHelperImport,
      });
      if (!result) return null;

      return {
        code: result.code,
        map: result.map,
      };
    },
  };

  const cssPlugin: Plugin = {
    name: 'lithent:scoped-css',
    enforce: 'pre',
    configResolved(resolvedConfig) {
      config = resolvedConfig;
    },
    transform(code, id) {
      const cleanId = cleanModuleId(id);
      const normId = normalizePosix(cleanId);
      if (normId.includes('/node_modules/') || isRawOrUrlCssQuery(id)) {
        return null;
      }

      if (!isScopedCssRequest(id)) {
        if (
          guardrailsEnabled &&
          /\.css$/i.test(cleanId) &&
          !isInlineCssQuery(id)
        ) {
          const modes = effectiveModes();
          if (modes.plainGlobal !== 'off') {
            const leakDiags = checkPlainCssGlobalLeak(
              code,
              toRelPath(cleanId),
              modes.plainGlobal,
              allowedGlobalFiles
            );
            setFileDiagnostics(`css:${normId}`, this, leakDiags);
          } else {
            diagnosticsByKey.delete(`css:${normId}`);
          }
        }
        return null;
      }

      const relCss = toRelPath(cleanId);
      if (guardrailsEnabled) {
        const modes = effectiveModes();
        const fileDiags: CssGuardrailDiagnostic[] = [];
        if (modes.bareGlobal !== 'off') {
          fileDiags.push(
            ...checkScopedCssBareGlobal(code, relCss, modes.bareGlobal)
          );
        }
        if (modes.tokens !== 'off') {
          fileDiags.push(...checkTokenBypassInCss(code, relCss, modes.tokens));
        }
        if (modes.classMismatch !== 'off') {
          declaredClassesByCss.set(
            normId,
            IGNORE_FILE_RE.test(code)
              ? null
              : extractScopedCssClasses(code, cleanId)
          );
        }
        setFileDiagnostics(`css:${normId}`, this, fileDiags);
      }

      const scopeAttr = computeScopeAttribute(cleanId, config?.root, prefix);
      recordScope(scopeAttr, cleanId);
      const result = scopeCss(code, scopeAttr, cleanId);
      return {
        code: result.code,
        map: null,
      };
    },
    buildEnd() {
      if (!guardrailsEnabled) return;
      const modes = effectiveModes();
      if (modes.classMismatch === 'off') return;
      for (const [cssFile, declared] of declaredClassesByCss.entries()) {
        const key = `unused:${cssFile}`;
        if (!declared) {
          diagnosticsByKey.delete(key);
          continue;
        }
        const importers = importersByCss.get(cssFile);
        if (!importers || importers.size === 0) {
          diagnosticsByKey.delete(key);
          continue;
        }
        const unusedDiags = checkUnusedScopedClasses(
          toRelPath(cssFile),
          declared,
          Array.from(importers.values()),
          modes.classMismatch
        );
        setFileDiagnostics(key, this, unusedDiags);
      }
    },
  };

  // Strictly `apply: 'serve'` so production bundles contain 0B of reverse
  // scope mapping metadata or dev client code (`RQ-9`, `M-6`).
  const devScopeMapPlugin: Plugin = {
    name: 'lithent:scoped-css-dev',
    apply: 'serve',
    configureServer(server) {
      devServer = server;
      const basePrefix = normalizeBasePrefix(server.config.base);
      const mapEndpointWithBase = `${basePrefix}${SCOPED_CSS_MAP_ENDPOINT}`;

      const onChange = (file: string) => {
        const norm = normalizePosix(file);
        if (SCOPED_CSS_FILE_RE.test(norm)) {
          declaredClassesByCss.delete(norm);
        }
      };
      const onUnlink = (file: string) => {
        const norm = normalizePosix(file);
        diagnosticsByKey.delete(`jsx:${norm}`);
        diagnosticsByKey.delete(`css:${norm}`);
        diagnosticsByKey.delete(`unused:${norm}`);
        declaredClassesByCss.delete(norm);
        importersByCss.delete(norm);
        pruneComponentLinks(file);
        if (SCOPED_CSS_FILE_RE.test(norm)) {
          for (const [attr, entry] of scopeMap.entries()) {
            if (entry.cssFile === norm) {
              scopeMap.delete(attr);
            }
          }
        }
      };

      server.watcher?.on?.('change', onChange);
      server.watcher?.on?.('unlink', onUnlink);
      server.httpServer?.once('close', () => {
        server.watcher?.off?.('change', onChange);
        server.watcher?.off?.('unlink', onUnlink);
        if (devServer === server) {
          devServer = undefined;
        }
      });

      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        if (url !== SCOPED_CSS_MAP_ENDPOINT && url !== mapEndpointWithBase) {
          next();
          return;
        }
        const method = (req.method || 'GET').toUpperCase();
        if (method !== 'GET' && method !== 'HEAD') {
          res.statusCode = 405;
          res.setHeader('Allow', 'GET, HEAD');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Method Not Allowed' }));
          return;
        }
        if (!isAllowedDevRequest(req)) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Forbidden' }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          method === 'HEAD'
            ? ''
            : JSON.stringify({
                scopes: getRelativeScopeMap(),
                diagnostics: getAllDiagnostics(),
              })
        );
      });
    },
    resolveId(id) {
      const cleanId = cleanModuleId(id);
      const basePrefix = normalizeBasePrefix(config?.base);
      const clientWithBase = `${basePrefix}${SCOPED_CSS_CLIENT_URL}`;
      if (
        cleanId === SCOPED_CSS_CLIENT_URL ||
        cleanId === clientWithBase ||
        cleanId === 'virtual:lithent-scoped-css/client'
      ) {
        return SCOPED_CSS_CLIENT_ID;
      }
      return null;
    },
    load(id) {
      if (id === SCOPED_CSS_CLIENT_ID) {
        const mapEndpoint = `${normalizeBasePrefix(config?.base)}${SCOPED_CSS_MAP_ENDPOINT}`;
        return generateDevScopeMapClientCode(mapEndpoint);
      }
      return null;
    },
    transformIndexHtml() {
      const clientUrl = `${normalizeBasePrefix(config?.base)}${SCOPED_CSS_CLIENT_URL}`;
      return [
        {
          tag: 'script',
          attrs: {
            type: 'module',
            src: clientUrl,
          },
          injectTo: 'head',
        },
      ];
    },
  };

  return [jsxPlugin, cssPlugin, devScopeMapPlugin];
};
