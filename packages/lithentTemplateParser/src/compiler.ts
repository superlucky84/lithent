import { tokenize } from './parser/lexer';
import type { Position } from './parser/tokens';
import { parse } from './parser/parser';
import { transform, TransformOptions } from './transform';
import { generate, GenerateOptions } from './codegen';

/**
 * Compile a Lithent template to JavaScript code
 */
export function compile(
  template: string,
  options?: CompileOptions,
  origin?: Position
): CompileResult {
  try {
    // 1. Tokenize
    const tokens = tokenize(template, origin);

    // 2. Parse
    const ast = parse(tokens, true);

    // 3. Transform
    const transformedAst = transform(ast, options?.transform);

    // 4. Generate
    const code = generate(
      transformedAst,
      options?.generate,
      options?.transform
    );

    return {
      code,
      ast: transformedAst,
      errors: [],
    };
  } catch (error) {
    const err = error as Error & { line?: number; column?: number };
    return {
      code: '',
      ast: null,
      errors: [
        {
          message: error instanceof Error ? error.message : String(error),
          line: err.line ?? 0,
          column: err.column ?? 0,
        },
      ],
    };
  }
}

export interface CompileOptions {
  transform?: TransformOptions;
  generate?: GenerateOptions;
}

export interface CompileResult {
  code: string;
  ast: any;
  errors: CompileError[];
}

export interface CompileError {
  message: string;
  line: number;
  column: number;
}

// Re-export all modules
export * from './parser/tokens';
export * from './parser/lexer';
export * from './parser/parser';
export * from './parser/ast';
export * from './transform';
export * from './codegen';
