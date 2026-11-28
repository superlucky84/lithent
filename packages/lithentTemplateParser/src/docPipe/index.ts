import { rewriteTemplates } from '../codegen/callbacks';
import type { SourceMap } from 'magic-string';
import { compile, type CompileError, type CompileOptions } from '../compiler';
import { createPosition, positionAfter } from '../parser/tokens';
import { scanTemplates, type TemplateMatch } from './scan';

export interface DocumentTransformOptions {
  /**
   * Include original source name in generated source map.
   */
  source?: string;
  /**
   * Emit a source map when true.
   */
  generateSourceMap?: boolean;
  /**
   * Forwarded compile options for each template block.
   */
  compileOptions?: CompileOptions;
}

export interface DocumentTransformError {
  match: TemplateMatch;
  /** One-based line and column in the original document. */
  error: CompileError;
}

export interface DocumentTransformResult {
  code: string;
  map: SourceMap | null;
  /**
   * `true` when at least one replacement succeeded.
   */
  transformed: boolean;
  /**
   * Errors produced while compiling templates.
   */
  errors: DocumentTransformError[];
  /**
   * All template matches discovered in the source.
   */
  matches: TemplateMatch[];
}

export const transformDocument = (
  source: string,
  options: DocumentTransformOptions = {}
): DocumentTransformResult => {
  const matches = scanTemplates(source);
  if (matches.length === 0) {
    return {
      code: source,
      map: null,
      transformed: false,
      errors: [],
      matches: [],
    };
  }

  const errors: DocumentTransformError[] = [];
  let transformed = false;

  let origin = createPosition(1, 1, 0);
  const factories = {
    templateFactory: 'h',
    templateFragmentFactory: 'Fragment',
    ...options.compileOptions?.generate,
  };
  const ms = rewriteTemplates(
    source,
    matches,
    factories,
    'document',
    (match, generate) => {
      origin = positionAfter(origin, source, origin.offset, match.start);
      const result = compile(
        match.snippet,
        { ...options.compileOptions, generate },
        origin
      );
      if (result.errors.length > 0 || !result.code) {
        for (const error of result.errors) {
          errors.push({ match, error });
        }
        return null;
      }

      transformed = true;
      return result.code;
    }
  );

  if (!transformed) {
    return {
      code: source,
      map: null,
      transformed: false,
      errors,
      matches,
    };
  }

  const code = ms.toString();
  let map: SourceMap | null = null;

  if (options.generateSourceMap) {
    map = ms.generateMap({
      source: options.source,
      hires: true,
      includeContent: true,
    });
  }

  return {
    code,
    map,
    transformed: true,
    errors,
    matches,
  };
};

export { scanTemplates };
export type { TemplateMatch };
