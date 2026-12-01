import { skipTrivia } from '../docPipe/scan';
import { Token, TokenType, positionAfter } from './tokens';
import {
  RootNode,
  TemplateNode,
  AttributeNode,
  DirectiveNode,
  NodeType,
  createRootNode,
  createElementNode,
  createTextNode,
  createInterpolationNode,
  createCommentNode,
  createAttributeNode,
  createDirectiveIfNode,
  createDirectiveElseIfNode,
  createDirectiveElseNode,
  createDirectiveForNode,
  createFragmentNode,
} from './ast';

// BindingIdentifier in strict ECMAScript modules also excludes eval and arguments.
const invalidBinding = new Set(
  (
    'arguments await break case catch class const continue debugger default delete do else enum eval ' +
    'export extends false finally for function if implements import in instanceof interface let new ' +
    'null package private protected public return static super switch this throw true try typeof var ' +
    'void while with yield'
  ).split(' ')
);

// Keep a terminating newline when trimming would extend a JS line comment.
function expressionText(value: string): string {
  if (skipTrivia(value, 0) === value.length) return '';
  const trimmed = value.trim();
  if (
    trimmed.includes('//') &&
    /[\r\n\u2028\u2029]/.test(value.slice(value.trimEnd().length))
  )
    return trimmed + '\n';
  return trimmed;
}

// All embedded expressions, including the list part of l-for, end at the closing brace.
function expressionStart(token: Token, expression: string) {
  const leading = token.value.trimEnd().length - expression.trimEnd().length;
  return positionAfter(token.start, token.value, 0, leading);
}

/**
 * Parser for Lithent templates
 * Converts token stream into AST
 */
export class Parser {
  private tokens: Token[];
  private position: number = 0;

  constructor(tokens: Token[], preserveWhitespace = false) {
    // Filter out whitespace tokens for easier parsing
    this.tokens = preserveWhitespace
      ? tokens
      : tokens.filter(t => t.type !== TokenType.WHITESPACE);
  }

  /**
   * Parse tokens into AST
   */
  public parse(): RootNode {
    const children: TemplateNode[] = [];

    while (!this.isEOF()) {
      const node = this.parseTemplateNode();
      if (node) {
        children.push(node);
      }
    }

    const start =
      children.length > 0
        ? children[0].start
        : { line: 1, column: 1, offset: 0 };
    const end =
      children.length > 0
        ? children[children.length - 1].end
        : { line: 1, column: 1, offset: 0 };

    return createRootNode(children, start, end);
  }

  /**
   * Parse a single template node
   */
  private parseTemplateNode(): TemplateNode | null {
    const token = this.peek();

    switch (token.type) {
      case TokenType.TAG_OPEN_START:
        return this.parseElement();
      case TokenType.FRAGMENT_OPEN:
        return this.parseFragment();
      case TokenType.TEXT:
      case TokenType.WHITESPACE:
        return this.parseText();
      case TokenType.EXPRESSION_START:
        return this.parseInterpolation();
      case TokenType.COMMENT:
        return this.parseComment();
      case TokenType.TAG_CLOSE_START:
        throw this.error('Unexpected closing tag', token);
      case TokenType.FRAGMENT_CLOSE:
        throw this.error('Unexpected fragment closing tag', token);
      case TokenType.EOF:
        return null;
      default:
        this.advance();
        return null;
    }
  }

  /**
   * Parse fragment node
   */
  private parseFragment(): TemplateNode | null {
    const start = this.peek().start;
    this.expect(TokenType.FRAGMENT_OPEN);

    const children: TemplateNode[] = [];

    while (!this.isEOF() && !this.check(TokenType.FRAGMENT_CLOSE)) {
      const child = this.parseTemplateNode();
      if (child) {
        children.push(child);
      }
    }

    if (this.check(TokenType.FRAGMENT_CLOSE)) {
      const closeToken = this.expect(TokenType.FRAGMENT_CLOSE);
      return createFragmentNode(children, start, closeToken.end);
    }

    throw Object.assign(new Error('Unclosed fragment'), {
      line: start.line,
      column: start.column,
    });
  }

  /**
   * Parse element
   */
  private parseElement(): TemplateNode | null {
    const start = this.peek().start;

    // Consume <
    this.expect(TokenType.TAG_OPEN_START);

    // Get tag name
    const tagToken = this.peek();
    if (tagToken.type !== TokenType.IDENTIFIER) {
      throw this.error('Expected tag name', tagToken);
    }

    const tag = tagToken.value;
    this.advance();

    // Parse attributes and directives
    const { attributes, directives } = this.parseAttributesAndDirectives();

    // Check for self-closing tag
    if (this.check(TokenType.TAG_SELF_CLOSE)) {
      const end = this.peek().end;
      this.advance(); // consume />
      return createElementNode(
        tag,
        attributes,
        directives,
        [],
        true,
        start,
        end
      );
    }

    // Consume >
    this.expect(TokenType.TAG_OPEN_END);

    // Parse children (if not self-closing)
    const children: TemplateNode[] = [];

    while (!this.isEOF() && !this.check(TokenType.TAG_CLOSE_START)) {
      const child = this.parseTemplateNode();
      if (child) {
        children.push(child);
      }
    }

    // Parse closing tag
    if (this.check(TokenType.TAG_CLOSE_START)) {
      this.advance(); // consume </

      const closeTagToken = this.peek();
      if (closeTagToken.type !== TokenType.IDENTIFIER) {
        const error = new Error(
          `Expected closing tag name at line ${closeTagToken.start.line}, column ${closeTagToken.start.column}`
        ) as Error & { line?: number; column?: number };
        error.line = closeTagToken.start.line;
        error.column = closeTagToken.start.column;
        throw error;
      }

      const closeTag = closeTagToken.value;
      if (closeTag !== tag) {
        const error = new Error(
          `Mismatched closing tag: expected </${tag}> but got </${closeTag}> at line ${closeTagToken.start.line}, column ${closeTagToken.start.column}`
        ) as Error & { line?: number; column?: number };
        error.line = closeTagToken.start.line;
        error.column = closeTagToken.start.column;
        throw error;
      }

      this.advance(); // consume tag name

      const end = this.peek().end;
      this.expect(TokenType.TAG_OPEN_END); // consume >

      return createElementNode(
        tag,
        attributes,
        directives,
        children,
        false,
        start,
        end
      );
    }

    throw this.error(`Unclosed tag <${tag}>`, tagToken);
  }

  /**
   * Parse attributes and directives
   */
  private parseAttributesAndDirectives(): {
    attributes: AttributeNode[];
    directives: DirectiveNode[];
  } {
    const attributes: AttributeNode[] = [];
    const directives: DirectiveNode[] = [];

    while (
      !this.isEOF() &&
      !this.check(TokenType.TAG_OPEN_END) &&
      !this.check(TokenType.TAG_SELF_CLOSE)
    ) {
      const token = this.peek();

      // Check for directives
      if (
        token.type === TokenType.DIRECTIVE_IF ||
        token.type === TokenType.DIRECTIVE_ELSE_IF ||
        token.type === TokenType.DIRECTIVE_ELSE ||
        token.type === TokenType.DIRECTIVE_FOR
      ) {
        const directive = this.parseDirective();
        if (directive) {
          const loop = directive.type === NodeType.DIRECTIVE_FOR;
          if (
            directives.some(
              previous => (previous.type === NodeType.DIRECTIVE_FOR) === loop
            )
          ) {
            throw this.error(
              loop ? 'Duplicate l-for' : 'Conflicting conditional directives',
              token
            );
          }
          directives.push(directive);
        }
      } else if (
        token.type === TokenType.IDENTIFIER ||
        token.type === TokenType.KEYWORD_REF
      ) {
        const attribute = this.parseAttribute();
        if (attribute) {
          if (attributes.some(previous => previous.name === attribute.name))
            throw this.error(`Duplicate attribute ${attribute.name}`, token);
          attributes.push(attribute);
        }
      } else {
        throw this.error('Unexpected token in attributes', token);
      }
    }

    return { attributes, directives };
  }

  /**
   * Parse attribute
   */
  private parseAttribute(): AttributeNode | null {
    const start = this.peek().start;
    const nameToken = this.advance();
    const name = nameToken.value;

    // Check for = sign
    if (!this.check(TokenType.ATTRIBUTE_EQUALS)) {
      // Attribute without value (e.g., disabled, checked)
      return createAttributeNode(name, null, false, start, nameToken.end);
    }

    this.advance(); // consume =

    // Parse attribute value
    const valueToken = this.peek();
    let value: string | { expression: string };
    let isDynamic = false;
    let end = valueToken.end;
    let origin;

    if (valueToken.type === TokenType.STRING_LITERAL) {
      // Static string value
      value = valueToken.value.slice(1, -1); // Remove quotes
      this.advance();
    } else if (valueToken.type === TokenType.EXPRESSION_START) {
      // Dynamic expression value
      this.advance(); // consume {

      const exprToken = this.peek();
      if (exprToken.type === TokenType.EXPRESSION_CONTENT) {
        value = { expression: expressionText(exprToken.value) };
        if (!value.expression)
          throw this.error(
            'Expected a non-empty attribute expression',
            exprToken
          );
        origin = expressionStart(exprToken, value.expression);
        isDynamic = true;
        this.advance();
      } else {
        throw this.error(
          'Expected a non-empty attribute expression',
          exprToken
        );
      }
      end = this.expect(TokenType.EXPRESSION_END).end;
    } else {
      throw this.error('Expected a quoted attribute or expression', valueToken);
    }

    const attr = createAttributeNode(name, value, isDynamic, start, end);
    if (origin) attr.expressionStart = origin;
    return attr;
  }

  /**
   * Parse directive
   */
  private parseDirective(): DirectiveNode | null {
    const start = this.peek().start;
    const directiveToken = this.advance();

    switch (directiveToken.type) {
      case TokenType.DIRECTIVE_IF:
      case TokenType.DIRECTIVE_ELSE_IF: {
        this.expect(TokenType.ATTRIBUTE_EQUALS);
        this.expect(TokenType.EXPRESSION_START);

        const exprToken = this.peek();
        let condition = '';

        if (exprToken.type === TokenType.EXPRESSION_CONTENT) {
          condition = expressionText(exprToken.value);
          this.advance();
        }

        if (!condition)
          throw this.error('Expected a non-empty condition', exprToken);
        const end = this.peek().end;
        this.expect(TokenType.EXPRESSION_END);

        const directive =
          directiveToken.type === TokenType.DIRECTIVE_IF
            ? createDirectiveIfNode(condition, start, end)
            : createDirectiveElseIfNode(condition, start, end);
        directive.expressionStart = expressionStart(exprToken, condition);
        return directive;
      }

      case TokenType.DIRECTIVE_ELSE: {
        if (this.check(TokenType.ATTRIBUTE_EQUALS))
          throw this.error('l-else does not accept a value', this.peek());
        const end = directiveToken.end;
        return createDirectiveElseNode(start, end);
      }

      case TokenType.DIRECTIVE_FOR: {
        this.expect(TokenType.ATTRIBUTE_EQUALS);
        this.expect(TokenType.EXPRESSION_START);

        const exprToken = this.peek();
        let expression = '';

        if (exprToken.type === TokenType.EXPRESSION_CONTENT) {
          expression = expressionText(exprToken.value);
          this.advance();
        }

        const end = this.peek().end;
        this.expect(TokenType.EXPRESSION_END);

        // Parse for expression: "item in list" or "(item, index) in list"
        const { item, index, list } = this.parseForExpression(
          expression,
          exprToken
        );

        return {
          ...createDirectiveForNode(item, list, index, start, end),
          expressionStart: expressionStart(exprToken, list),
        };
      }

      default:
        return null;
    }
  }

  /**
   * Parse l-for expression
   */
  private parseForExpression(
    expression: string,
    token: Token
  ): {
    item: string;
    index?: string;
    list: string;
  } {
    const identifier = '[A-Za-z_$][\\w$]*';
    const withParenRegex = new RegExp(
      `^\\s*\\(\\s*(${identifier})\\s*,\\s*(${identifier})\\s*\\)\\s+in\\s+([\\s\\S]+)$`
    );
    const simpleRegex = new RegExp(
      `^\\s*(${identifier})\\s+in\\s+([\\s\\S]+)$`
    );

    const pair = withParenRegex.exec(expression);
    const match = pair ?? simpleRegex.exec(expression);
    if (!match) {
      throw this.error(
        'Invalid l-for: expected item in list or (item, index) in list',
        token
      );
    }

    const item = match[1];
    const index = pair?.[2];
    const bindingError = (message: string, offset: number): never => {
      throw this.error(message, {
        ...token,
        start: positionAfter(token.start, token.value, 0, offset),
      });
    };
    const itemOffset = token.value.indexOf(item);
    if (invalidBinding.has(item))
      bindingError('Invalid l-for binding ' + item, itemOffset);
    if (index) {
      const indexOffset = token.value.indexOf(
        index,
        token.value.indexOf(',') + 1
      );
      if (index === item) bindingError('Duplicate l-for binding', indexOffset);
      if (invalidBinding.has(index))
        bindingError('Invalid l-for binding ' + index, indexOffset);
    }
    const rawList = match[match.length - 1];
    const list = expressionText(rawList);
    if (!list)
      bindingError(
        'Expected a non-empty l-for list',
        token.value.indexOf(rawList, itemOffset + item.length)
      );
    return { item, index, list };
  }

  /**
   * Parse text node
   */
  private parseText(): TemplateNode | null {
    const token = this.advance();
    return createTextNode(token.value, token.start, token.end);
  }

  /**
   * Parse interpolation node
   */
  private parseInterpolation(): TemplateNode | null {
    const start = this.peek().start;

    this.expect(TokenType.EXPRESSION_START);

    const exprToken = this.peek();
    let expression = '';

    if (exprToken.type === TokenType.EXPRESSION_CONTENT) {
      expression = expressionText(exprToken.value);
      this.advance();
    }

    if (!expression)
      throw this.error('Expected a non-empty interpolation', exprToken);
    const end = this.peek().end;
    this.expect(TokenType.EXPRESSION_END);

    return {
      ...createInterpolationNode(expression, start, end),
      expressionStart: expressionStart(exprToken, expression),
    };
  }

  /**
   * Parse comment node
   */
  private parseComment(): TemplateNode | null {
    const token = this.advance();
    // Extract content between <!-- and -->
    const content = token.value.replace(/^<!--\s*|\s*-->$/g, '');
    return createCommentNode(content, token.start, token.end);
  }

  private error(message: string, token: Token): Error {
    return Object.assign(
      new Error(
        `${message} at line ${token.start.line}, column ${token.start.column}`
      ),
      { line: token.start.line, column: token.start.column }
    );
  }

  /**
   * Peek at current token without consuming
   */
  private peek(): Token {
    return this.tokens[this.position];
  }

  /**
   * Advance to next token and return current
   */
  private advance(): Token {
    const token = this.tokens[this.position];
    this.position++;
    return token;
  }

  /**
   * Check if current token matches type
   */
  private check(type: TokenType): boolean {
    if (this.isEOF()) return false;
    return this.peek().type === type;
  }

  /**
   * Expect a token of specific type, throw error if not found
   */
  private expect(type: TokenType): Token {
    const token = this.peek();
    if (token.type !== type) {
      const error = new Error(
        `Expected token ${type} but got ${token.type} at line ${token.start.line}, column ${token.start.column}`
      ) as Error & { line?: number; column?: number };
      error.line = token.start.line;
      error.column = token.start.column;
      throw error;
    }
    return this.advance();
  }

  /**
   * Check if we've reached EOF
   */
  private isEOF(): boolean {
    return (
      this.position >= this.tokens.length || this.peek().type === TokenType.EOF
    );
  }
}

/**
 * Parse template string into AST
 */
export function parse(tokens: Token[], preserveWhitespace = false): RootNode {
  const parser = new Parser(tokens, preserveWhitespace);
  return parser.parse();
}
