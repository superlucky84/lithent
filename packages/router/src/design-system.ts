// Compact Design System Manifest extractor for `lithent-router routes --json`
// (`RQ-9`, `#226`, `#173`, `#188`). Zero extra runtime dependencies: uses
// Vite 8's built-in `parseSync` (oxc) to inspect Layer 1 `tokens.css` and
// Layer 2 `ui/` component prop/variant metadata.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseSync } from 'vite';
import type { AstNode } from './split-route';

export type DesignSystemPropSpec = {
  type: string;
  required: boolean;
  variants?: string[];
};

export type DesignSystemComponentEntry = {
  name: string;
  file: string;
  scopedCss?: string;
  props: Record<string, DesignSystemPropSpec>;
};

export type DesignSystemTokensEntry = {
  file: string;
  variables: Record<string, string>;
  categories: Record<string, string[]>;
};

export type DesignSystemManifest = {
  tokens?: DesignSystemTokensEntry;
  components: DesignSystemComponentEntry[];
};

const DEFAULT_TOKENS_PATHS = [
  'src/tokens.css',
  'src/styles/tokens.css',
  'app/tokens.css',
  'app/styles/tokens.css',
  'tokens.css',
  'styles/tokens.css',
] as const;

const DEFAULT_UI_DIRS = [
  'src/ui',
  'app/ui',
  'src/components/ui',
  'app/components/ui',
  'ui',
] as const;

const normalizePosix = (filePath: string): string =>
  filePath.replace(/\\/g, '/');

const isNode = (v: unknown): v is AstNode =>
  !!v && typeof v === 'object' && 'type' in v;

const isComponentName = (name: string): boolean =>
  /^[A-Z][A-Za-z0-9]*$/.test(name) && !/^[A-Z0-9_]+$/.test(name);

const isComponentInitNode = (initNode: AstNode | undefined): boolean => {
  if (!initNode) return false;
  return (
    initNode.type === 'ArrowFunctionExpression' ||
    initNode.type === 'FunctionExpression' ||
    initNode.type === 'CallExpression'
  );
};

const categorizeToken = (name: string): string => {
  if (/^--(?:color|bg|fg|surface|ink|border)-/.test(name)) return 'color';
  if (/^--(?:space|gap|size|container)-/.test(name)) return 'space';
  if (/^--(?:font|text|leading|tracking)-/.test(name)) return 'typography';
  if (/^--radius-/.test(name)) return 'radius';
  if (/^--shadow-/.test(name)) return 'shadow';
  return 'other';
};

const parseTokensCss = (
  css: string,
  fileRel: string
): DesignSystemTokensEntry => {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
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
  typeNode: AstNode | undefined,
  aliases: Map<string, AstNode>,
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
      lit.type === 'Literal' ||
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
    for (const member of typeNode.types as AstNode[]) {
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

const printType = (typeNode: AstNode | undefined, code: string): string => {
  if (!typeNode || typeNode.start == null || typeNode.end == null) {
    return 'unknown';
  }
  return code.slice(typeNode.start, typeNode.end).replace(/\s+/g, ' ').trim();
};

type InterfaceRecord = {
  members: AstNode[];
  extendsNames: string[];
};

const extractPropsFromMembers = (
  members: AstNode[],
  code: string,
  aliases: Map<string, AstNode>
): Record<string, DesignSystemPropSpec> => {
  const props: Record<string, DesignSystemPropSpec> = {};
  for (const member of members) {
    if (member.type !== 'TSPropertySignature') continue;
    const key = member.key as AstNode | undefined;
    let name: string | null = null;
    if (key?.type === 'Identifier' && typeof key.name === 'string') {
      name = key.name;
    } else if (
      (key?.type === 'Literal' || key?.type === 'StringLiteral') &&
      typeof key.value === 'string'
    ) {
      name = key.value;
    }
    if (!name) continue;
    const ann = member.typeAnnotation as AstNode | undefined;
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
  aliases: Map<string, AstNode>,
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
  typeNode: AstNode | undefined,
  code: string,
  interfaces: Map<string, InterfaceRecord>,
  aliases: Map<string, AstNode>,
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
      typeNode.members as AstNode[],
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
    for (const part of typeNode.types as AstNode[]) {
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
  initNode: AstNode | undefined
): AstNode | undefined => {
  if (!initNode) return undefined;
  if (
    initNode.type === 'ArrowFunctionExpression' ||
    initNode.type === 'FunctionExpression' ||
    initNode.type === 'FunctionDeclaration'
  ) {
    const params = (initNode.params as AstNode[] | undefined) ?? [];
    const first = params[0];
    if (first) {
      const target =
        first.type === 'AssignmentPattern' && isNode(first.left)
          ? first.left
          : first;
      const ann = target.typeAnnotation as AstNode | undefined;
      if (ann && isNode(ann.typeAnnotation)) {
        return ann.typeAnnotation;
      }
    }
    return undefined;
  }
  if (initNode.type === 'CallExpression') {
    const typeArgs = (initNode.typeArguments ?? initNode.typeParameters) as
      | AstNode
      | undefined;
    if (
      typeArgs &&
      Array.isArray(typeArgs.params) &&
      typeArgs.params.length > 0 &&
      isNode(typeArgs.params[0])
    ) {
      return typeArgs.params[0] as AstNode;
    }
    const args = (initNode.arguments as AstNode[] | undefined) ?? [];
    for (const arg of args) {
      const nested = findComponentPropsType(arg);
      if (nested) return nested;
    }
  }
  return undefined;
};

const parseUiFile = (
  filePath: string,
  root: string
): DesignSystemComponentEntry[] => {
  let code: string;
  try {
    code = readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }
  let body: AstNode[];
  try {
    const parsed = parseSync(filePath, code);
    if (parsed.errors?.length) return [];
    body = parsed.program.body as unknown as AstNode[];
  } catch {
    return [];
  }

  const interfaces = new Map<string, InterfaceRecord>();
  const aliases = new Map<string, AstNode>();
  let scopedCss: string | undefined;

  const collectTypeDecls = (stmt: AstNode) => {
    if (
      stmt.type === 'TSInterfaceDeclaration' &&
      isNode(stmt.id) &&
      typeof stmt.id.name === 'string' &&
      isNode(stmt.body) &&
      Array.isArray(stmt.body.body)
    ) {
      const extendsNames: string[] = [];
      if (Array.isArray(stmt.extends)) {
        for (const ext of stmt.extends as AstNode[]) {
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
        members: stmt.body.body as AstNode[],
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

  for (const stmt of body) {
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

  const pushEntry = (name: string, targetNode: AstNode | undefined) => {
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

  for (const stmt of body) {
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
      for (const declarator of decl.declarations as AstNode[]) {
        if (
          !isNode(declarator.id) ||
          declarator.id.type !== 'Identifier' ||
          typeof declarator.id.name !== 'string'
        ) {
          continue;
        }
        const initNode = declarator.init as AstNode | undefined;
        if (!isComponentInitNode(initNode)) continue;
        pushEntry(declarator.id.name, initNode);
      }
    }
  }

  return entries;
};

/**
 * Extract a compact Design System Manifest from a project root (`tokens.css`
 * variables + Layer 2 `ui/` component prop/variant metadata). Returns
 * `undefined` when the project has neither `tokens.css` nor `ui/` components.
 */
export const extractDesignSystem = (
  root: string,
  appDirectory?: string
): DesignSystemManifest | undefined => {
  const tokenCandidates = [
    ...(appDirectory
      ? [`${appDirectory}/tokens.css`, `${appDirectory}/styles/tokens.css`]
      : []),
    ...DEFAULT_TOKENS_PATHS,
  ];
  let tokens: DesignSystemTokensEntry | undefined;
  for (const rel of tokenCandidates) {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) continue;
    try {
      if (!statSync(abs).isFile()) continue;
      tokens = parseTokensCss(readFileSync(abs, 'utf8'), relative(root, abs));
      break;
    } catch {
      // ignore
    }
  }

  const uiCandidates = [
    ...(appDirectory
      ? [`${appDirectory}/ui`, `${appDirectory}/components/ui`]
      : []),
    ...DEFAULT_UI_DIRS,
  ];
  const seenFiles = new Set<string>();
  const components: DesignSystemComponentEntry[] = [];
  for (const relDir of uiCandidates) {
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
      components.push(...parseUiFile(file, root));
    }
  }

  if (!tokens && components.length === 0) {
    return undefined;
  }

  return {
    ...(tokens ? { tokens } : {}),
    components,
  };
};
