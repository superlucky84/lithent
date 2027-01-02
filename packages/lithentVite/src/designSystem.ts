import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parse } from '@babel/parser';

export interface DesignSystemPropSpec {
  type: string;
  required: boolean;
  variants?: string[];
}

export interface DesignSystemComponentEntry {
  name: string;
  file: string;
  scopedCss?: string;
  props: Record<string, DesignSystemPropSpec>;
}

export interface DesignSystemTokensEntry {
  file: string;
  variables: Record<string, string>;
  categories: Record<string, string[]>;
}

export interface DesignSystemManifest {
  tokens?: DesignSystemTokensEntry;
  components: DesignSystemComponentEntry[];
}

export interface ExtractDesignSystemOptions {
  /** Candidate relative paths to search for `tokens.css`. */
  tokensPaths?: string[];
  /** Candidate relative directories to search for copy-owned `ui/` components. */
  uiDirs?: string[];
}

export const DEFAULT_TOKENS_PATHS = [
  'src/tokens.css',
  'src/styles/tokens.css',
  'app/tokens.css',
  'app/styles/tokens.css',
  'tokens.css',
  'styles/tokens.css',
] as const;

export const DEFAULT_UI_DIRS = [
  'src/ui',
  'app/ui',
  'src/components/ui',
  'app/components/ui',
  'ui',
] as const;

const normalizePosix = (filePath: string): string =>
  filePath.replace(/\\/g, '/');

const stripCssComments = (css: string): string =>
  css.replace(/\/\*[\s\S]*?\*\//g, '');

const categorizeToken = (name: string): string => {
  if (/^--(?:color|bg|fg|surface|ink|border)-/.test(name)) return 'color';
  if (/^--(?:space|gap|size|container)-/.test(name)) return 'space';
  if (/^--(?:font|text|leading|tracking)-/.test(name)) return 'typography';
  if (/^--radius-/.test(name)) return 'radius';
  if (/^--shadow-/.test(name)) return 'shadow';
  return 'other';
};

/**
 * Locate the project's Layer 1 `tokens.css` file, if present.
 */
export const findTokensCssFile = (
  root: string,
  options: Pick<ExtractDesignSystemOptions, 'tokensPaths'> = {}
): string | null => {
  const candidates = options.tokensPaths ?? DEFAULT_TOKENS_PATHS;
  for (const rel of candidates) {
    const abs = resolve(root, rel);
    if (existsSync(abs)) {
      try {
        if (statSync(abs).isFile()) return abs;
      } catch {
        // ignore unreadable candidate
      }
    }
  }
  return null;
};

/**
 * Parse CSS custom properties (`--*`) from a `tokens.css` file.
 * Preserves the first (base `:root`/`:host`) value so later `@media`
 * overrides (e.g. dark mode) do not overwrite the base token, and handles
 * blocks that omit the trailing semicolon on the final declaration.
 */
export const parseTokensCss = (
  css: string,
  fileRel: string
): DesignSystemTokensEntry => {
  const stripped = stripCssComments(css);
  const variables: Record<string, string> = {};
  const categories: Record<string, string[]> = {};
  const declRe = /(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+)(?:;|(?=\}))/g;
  let match: RegExpExecArray | null;
  while ((match = declRe.exec(stripped)) !== null) {
    const name = match[1];
    const value = match[2].replace(/\s+/g, ' ').trim();
    if (!value || name in variables) continue;
    const cat = categorizeToken(name);
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(name);
    variables[name] = value;
  }
  return {
    file: normalizePosix(fileRel),
    variables,
    categories,
  };
};

interface BabelNode {
  type: string;
  start?: number | null;
  end?: number | null;
  [key: string]: unknown;
}

const isNode = (v: unknown): v is BabelNode =>
  !!v && typeof v === 'object' && 'type' in v;

const isComponentName = (name: string): boolean =>
  /^[A-Z][A-Za-z0-9]*$/.test(name) && !/^[A-Z0-9_]+$/.test(name);

const isComponentInitNode = (initNode: BabelNode | undefined): boolean => {
  if (!initNode) return false;
  return (
    initNode.type === 'ArrowFunctionExpression' ||
    initNode.type === 'FunctionExpression' ||
    initNode.type === 'CallExpression'
  );
};

const collectUiFiles = (rootDir: string): string[] => {
  const out: string[] = [];
  const visit = (current: string, depth: number) => {
    let entries: string[];
    try {
      entries = readdirSync(current);
    } catch {
      return;
    }
    entries.sort();
    for (const name of entries) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = join(current, name);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        visit(full, depth + 1);
      } else if (
        /\.[jt]sx?$/.test(name) &&
        !/\.(?:test|spec|d)\.[jt]sx?$/.test(name) &&
        !(depth === 0 && /^index\.[jt]sx?$/.test(name))
      ) {
        out.push(full);
      }
    }
  };
  visit(rootDir, 0);
  return out;
};

const extractLiteralVariants = (
  typeNode: BabelNode | undefined,
  aliases: Map<string, BabelNode>,
  seen = new Set<string>()
): string[] | undefined => {
  if (!typeNode) return undefined;
  if (
    typeNode.type === 'TSParenthesizedType' &&
    isNode(typeNode.typeAnnotation)
  ) {
    return extractLiteralVariants(typeNode.typeAnnotation, aliases, seen);
  }
  if (typeNode.type === 'TSTypeReference' && isNode(typeNode.typeName)) {
    const refName =
      typeNode.typeName.type === 'Identifier'
        ? String(typeNode.typeName.name)
        : null;
    if (refName && !seen.has(refName) && aliases.has(refName)) {
      seen.add(refName);
      return extractLiteralVariants(aliases.get(refName), aliases, seen);
    }
    return undefined;
  }
  if (typeNode.type === 'TSLiteralType' && isNode(typeNode.literal)) {
    const lit = typeNode.literal;
    if (
      lit.type === 'StringLiteral' ||
      lit.type === 'NumericLiteral' ||
      lit.type === 'BooleanLiteral'
    ) {
      return [String(lit.value)];
    }
    return undefined;
  }
  if (typeNode.type === 'TSUnionType' && Array.isArray(typeNode.types)) {
    const values: string[] = [];
    for (const member of typeNode.types as BabelNode[]) {
      if (
        member.type === 'TSUndefinedKeyword' ||
        member.type === 'TSNullKeyword'
      ) {
        continue;
      }
      const sub = extractLiteralVariants(member, aliases, new Set(seen));
      if (!sub || sub.length === 0) return undefined;
      values.push(...sub);
    }
    return values.length > 0 ? [...new Set(values)] : undefined;
  }
  return undefined;
};

const printType = (typeNode: BabelNode | undefined, code: string): string => {
  if (!typeNode || typeNode.start == null || typeNode.end == null) {
    return 'unknown';
  }
  return code.slice(typeNode.start, typeNode.end).replace(/\s+/g, ' ').trim();
};

interface InterfaceRecord {
  members: BabelNode[];
  extendsNames: string[];
}

const extractPropsFromMembers = (
  members: BabelNode[],
  code: string,
  aliases: Map<string, BabelNode>
): Record<string, DesignSystemPropSpec> => {
  const props: Record<string, DesignSystemPropSpec> = {};
  for (const member of members) {
    if (member.type !== 'TSPropertySignature') continue;
    const key = member.key as BabelNode | undefined;
    let name: string | null = null;
    if (key?.type === 'Identifier' && typeof key.name === 'string') {
      name = key.name;
    } else if (key?.type === 'StringLiteral' && typeof key.value === 'string') {
      name = key.value;
    }
    if (!name) continue;
    const ann = member.typeAnnotation as BabelNode | undefined;
    const typeNode =
      ann && isNode(ann.typeAnnotation) ? ann.typeAnnotation : undefined;
    const variants = extractLiteralVariants(typeNode, aliases);
    props[name] = {
      type: printType(typeNode, code),
      required: !member.optional,
      ...(variants ? { variants } : {}),
    };
  }
  return props;
};

const resolveInterfaceProps = (
  ifaceName: string,
  code: string,
  interfaces: Map<string, InterfaceRecord>,
  aliases: Map<string, BabelNode>,
  seen: Set<string>
): Record<string, DesignSystemPropSpec> => {
  if (seen.has(ifaceName)) return {};
  const record = interfaces.get(ifaceName);
  if (!record) return {};
  seen.add(ifaceName);
  const merged: Record<string, DesignSystemPropSpec> = {};
  for (const parent of record.extendsNames) {
    if (interfaces.has(parent)) {
      Object.assign(
        merged,
        resolveInterfaceProps(parent, code, interfaces, aliases, new Set(seen))
      );
    } else if (aliases.has(parent)) {
      Object.assign(
        merged,
        resolvePropsTypeNode(
          aliases.get(parent),
          code,
          interfaces,
          aliases,
          new Set(seen)
        )
      );
    }
  }
  Object.assign(merged, extractPropsFromMembers(record.members, code, aliases));
  return merged;
};

const resolvePropsTypeNode = (
  typeNode: BabelNode | undefined,
  code: string,
  interfaces: Map<string, InterfaceRecord>,
  aliases: Map<string, BabelNode>,
  seen = new Set<string>()
): Record<string, DesignSystemPropSpec> => {
  if (!typeNode) return {};
  if (
    typeNode.type === 'TSParenthesizedType' &&
    isNode(typeNode.typeAnnotation)
  ) {
    return resolvePropsTypeNode(
      typeNode.typeAnnotation,
      code,
      interfaces,
      aliases,
      seen
    );
  }
  if (typeNode.type === 'TSTypeLiteral' && Array.isArray(typeNode.members)) {
    return extractPropsFromMembers(
      typeNode.members as BabelNode[],
      code,
      aliases
    );
  }
  if (typeNode.type === 'TSTypeReference' && isNode(typeNode.typeName)) {
    const refName =
      typeNode.typeName.type === 'Identifier'
        ? String(typeNode.typeName.name)
        : null;
    if (!refName || seen.has(refName)) return {};
    if (interfaces.has(refName)) {
      return resolveInterfaceProps(
        refName,
        code,
        interfaces,
        aliases,
        new Set(seen)
      );
    }
    if (aliases.has(refName)) {
      const nextSeen = new Set(seen);
      nextSeen.add(refName);
      return resolvePropsTypeNode(
        aliases.get(refName),
        code,
        interfaces,
        aliases,
        nextSeen
      );
    }
  }
  if (typeNode.type === 'TSIntersectionType' && Array.isArray(typeNode.types)) {
    const merged: Record<string, DesignSystemPropSpec> = {};
    for (const part of typeNode.types as BabelNode[]) {
      Object.assign(
        merged,
        resolvePropsTypeNode(part, code, interfaces, aliases, new Set(seen))
      );
    }
    return merged;
  }
  return {};
};

const findComponentPropsType = (
  initNode: BabelNode | undefined
): BabelNode | undefined => {
  if (!initNode) return undefined;
  if (
    initNode.type === 'ArrowFunctionExpression' ||
    initNode.type === 'FunctionExpression' ||
    initNode.type === 'FunctionDeclaration'
  ) {
    const params = (initNode.params as BabelNode[] | undefined) ?? [];
    const first = params[0];
    if (first) {
      const target =
        first.type === 'AssignmentPattern' && isNode(first.left)
          ? first.left
          : first;
      const ann = target.typeAnnotation as BabelNode | undefined;
      if (ann && isNode(ann.typeAnnotation)) {
        return ann.typeAnnotation;
      }
    }
    return undefined;
  }
  if (initNode.type === 'CallExpression') {
    const typeParams = initNode.typeParameters as BabelNode | undefined;
    if (
      typeParams &&
      Array.isArray(typeParams.params) &&
      typeParams.params.length > 0 &&
      isNode(typeParams.params[0])
    ) {
      return typeParams.params[0] as BabelNode;
    }
    const args = (initNode.arguments as BabelNode[] | undefined) ?? [];
    for (const arg of args) {
      const nested = findComponentPropsType(arg);
      if (nested) return nested;
    }
  }
  return undefined;
};

const parseUiComponentFile = (
  filePath: string,
  root: string
): DesignSystemComponentEntry[] => {
  let code: string;
  try {
    code = readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }
  let ast;
  try {
    ast = parse(code, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx'],
    });
  } catch {
    return [];
  }

  const interfaces = new Map<string, InterfaceRecord>();
  const aliases = new Map<string, BabelNode>();
  let scopedCss: string | undefined;

  const collectTypeDecls = (stmt: BabelNode) => {
    if (
      stmt.type === 'TSInterfaceDeclaration' &&
      isNode(stmt.id) &&
      typeof stmt.id.name === 'string' &&
      isNode(stmt.body) &&
      Array.isArray(stmt.body.body)
    ) {
      const extendsNames: string[] = [];
      if (Array.isArray(stmt.extends)) {
        for (const ext of stmt.extends as BabelNode[]) {
          if (
            isNode(ext.expression) &&
            ext.expression.type === 'Identifier' &&
            typeof ext.expression.name === 'string'
          ) {
            extendsNames.push(ext.expression.name);
          }
        }
      }
      interfaces.set(stmt.id.name, {
        members: stmt.body.body as BabelNode[],
        extendsNames,
      });
    } else if (
      stmt.type === 'TSTypeAliasDeclaration' &&
      isNode(stmt.id) &&
      typeof stmt.id.name === 'string' &&
      isNode(stmt.typeAnnotation)
    ) {
      aliases.set(stmt.id.name, stmt.typeAnnotation);
    }
  };

  for (const stmt of ast.program.body as unknown as BabelNode[]) {
    if (stmt.type === 'ImportDeclaration' && isNode(stmt.source)) {
      const rawSpec = String(stmt.source.value ?? '').split(/[?#]/)[0];
      if (/\.scoped\.css$/i.test(rawSpec) && !scopedCss) {
        if (rawSpec.startsWith('.')) {
          const resolvedCss = resolve(dirname(filePath), rawSpec);
          scopedCss = normalizePosix(relative(root, resolvedCss));
        } else {
          scopedCss = normalizePosix(rawSpec);
        }
      }
      continue;
    }
    if (stmt.type === 'ExportNamedDeclaration' && isNode(stmt.declaration)) {
      collectTypeDecls(stmt.declaration);
    } else {
      collectTypeDecls(stmt);
    }
  }

  const fileRel = normalizePosix(relative(root, filePath));
  const entries: DesignSystemComponentEntry[] = [];
  const addedNames = new Set<string>();

  const pushEntry = (name: string, targetNode: BabelNode | undefined) => {
    if (!isComponentName(name) || addedNames.has(name)) return;
    addedNames.add(name);
    const propsType = findComponentPropsType(targetNode);
    const props = resolvePropsTypeNode(propsType, code, interfaces, aliases);
    entries.push({
      name,
      file: fileRel,
      ...(scopedCss ? { scopedCss } : {}),
      props,
    });
  };

  for (const stmt of ast.program.body as unknown as BabelNode[]) {
    if (
      stmt.type === 'ExportDefaultDeclaration' &&
      isNode(stmt.declaration) &&
      stmt.declaration.type === 'FunctionDeclaration' &&
      isNode(stmt.declaration.id) &&
      typeof stmt.declaration.id.name === 'string'
    ) {
      pushEntry(stmt.declaration.id.name, stmt.declaration);
      continue;
    }
    if (stmt.type !== 'ExportNamedDeclaration' || !isNode(stmt.declaration)) {
      continue;
    }
    const decl = stmt.declaration;
    if (
      decl.type === 'FunctionDeclaration' &&
      isNode(decl.id) &&
      typeof decl.id.name === 'string'
    ) {
      pushEntry(decl.id.name, decl);
    } else if (
      decl.type === 'VariableDeclaration' &&
      Array.isArray(decl.declarations)
    ) {
      for (const declarator of decl.declarations as BabelNode[]) {
        if (
          !isNode(declarator.id) ||
          declarator.id.type !== 'Identifier' ||
          typeof declarator.id.name !== 'string'
        ) {
          continue;
        }
        const initNode = declarator.init as BabelNode | undefined;
        if (!isComponentInitNode(initNode)) continue;
        pushEntry(declarator.id.name, initNode);
      }
    }
  }

  return entries;
};

/**
 * Extracts a compact Design System Manifest (`tokens.css` variables + Layer 2
 * `ui/` component prop/variant metadata) from a project root (`RQ-9`, `#226`).
 * Returns `null` when neither `tokens.css` nor `ui/` components exist.
 */
export const extractDesignSystemManifest = (
  root: string,
  options: ExtractDesignSystemOptions = {}
): DesignSystemManifest | null => {
  const tokensFile = findTokensCssFile(root, options);
  let tokens: DesignSystemTokensEntry | undefined;
  if (tokensFile) {
    try {
      tokens = parseTokensCss(
        readFileSync(tokensFile, 'utf8'),
        relative(root, tokensFile)
      );
    } catch {
      tokens = undefined;
    }
  }

  const uiDirs = options.uiDirs ?? DEFAULT_UI_DIRS;
  const seenFiles = new Set<string>();
  const components: DesignSystemComponentEntry[] = [];

  for (const relDir of uiDirs) {
    const absDir = resolve(root, relDir);
    if (!existsSync(absDir)) continue;
    try {
      if (!statSync(absDir).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const file of collectUiFiles(absDir)) {
      const normalized = normalizePosix(file);
      if (seenFiles.has(normalized)) continue;
      seenFiles.add(normalized);
      components.push(...parseUiComponentFile(file, root));
    }
  }

  if (!tokens && components.length === 0) {
    return null;
  }

  return {
    ...(tokens ? { tokens } : {}),
    components,
  };
};
