import { startsMarkup } from './markup';
import { skipJsExpression } from '../docPipe/scan';
import {
  Token,
  TokenType,
  Position,
  createPosition,
  isLineTerminator,
  createToken,
} from './tokens';

/**
 * Lexer for Lithent templates
 * Converts template string into a stream of tokens
 */
export class Lexer {
  private input: string;
  private position: number = 0;
  private line: number = 1;
  private column: number = 1;
  private tokens: Token[] = [];

  constructor(
    input: string,
    private origin = createPosition(1, 1, 0)
  ) {
    this.input = input;
    this.line = origin.line;
    this.column = origin.column;
  }

  /**
   * Tokenize the entire input
   */
  public tokenize(): Token[] {
    while (this.position < this.input.length) {
      this.readToken();
    }

    // Add EOF token
    const pos = this.getCurrentPosition();
    this.tokens.push(createToken(TokenType.EOF, '', pos, pos));

    return this.tokens;
  }

  /**
   * Get current position
   */
  private getCurrentPosition(): Position {
    return createPosition(
      this.line,
      this.column,
      this.origin.offset + this.position
    );
  }

  /**
   * Peek at character without consuming
   */
  private peek(offset: number = 0): string {
    return this.input[this.position + offset] || '';
  }

  /**
   * Consume and return current character
   */
  private advance(): string {
    const char = this.input[this.position];
    this.position++;

    if (char === '\n' && this.input[this.position - 2] === '\r') return char;
    if (isLineTerminator(char)) {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }

    return char;
  }

  /**
   * Check if we've reached the end
   */
  private isEOF(): boolean {
    return this.position >= this.input.length;
  }

  /**
   * Read next token
   */
  private readToken(): void {
    const char = this.peek();

    // Fragment open <>
    if (char === '<' && this.peek(1) === '>') {
      this.readFragmentOpen();
      return;
    }

    // Fragment close </>
    if (char === '<' && this.peek(1) === '/' && this.peek(2) === '>') {
      this.readFragmentClose();
      return;
    }

    // Check for comments first
    if (
      char === '<' &&
      this.peek(1) === '!' &&
      this.peek(2) === '-' &&
      this.peek(3) === '-'
    ) {
      this.readComment();
      return;
    }

    // Check for tags
    if (startsMarkup(this.input, this.position)) {
      if (this.peek(1) === '/') {
        this.readCloseTag();
      } else {
        this.readOpenTag();
      }
      return;
    }

    // Check for expressions
    if (char === '{') {
      this.readExpression();
      return;
    }

    // Check for whitespace
    if (this.isWhitespace(char)) {
      this.readWhitespace();
      return;
    }

    // Otherwise it's text content
    this.readText();
  }

  /**
   * Read HTML comment
   */
  private readComment(): void {
    const start = this.getCurrentPosition();
    let value = '';

    // Consume <!--
    value += this.advance() + this.advance() + this.advance() + this.advance();

    let closed = false;
    // Read until -->
    while (!this.isEOF()) {
      if (this.peek() === '-' && this.peek(1) === '-' && this.peek(2) === '>') {
        value += this.advance() + this.advance() + this.advance();
        closed = true;
        break;
      }
      value += this.advance();
    }

    const end = this.getCurrentPosition();
    if (!closed)
      throw Object.assign(new Error('Unclosed comment'), {
        line: start.line,
        column: start.column,
      });
    this.tokens.push(createToken(TokenType.COMMENT, value, start, end));
  }

  /**
   * Read opening tag <
   */
  private readOpenTag(): void {
    const start = this.getCurrentPosition();
    this.advance(); // consume <
    const end = this.getCurrentPosition();
    this.tokens.push(createToken(TokenType.TAG_OPEN_START, '<', start, end));

    // Now read attributes until we hit > or />
    this.readTagContent();
  }

  /**
   * Read closing tag </
   */
  private readCloseTag(): void {
    const start = this.getCurrentPosition();
    this.advance(); // consume <
    this.advance(); // consume /
    const end = this.getCurrentPosition();
    this.tokens.push(createToken(TokenType.TAG_CLOSE_START, '</', start, end));

    // Read tag name
    this.skipWhitespace();
    this.readIdentifier();

    // Read closing >
    this.skipWhitespace();
    if (this.peek() === '>') {
      const start = this.getCurrentPosition();
      this.advance();
      const end = this.getCurrentPosition();
      this.tokens.push(createToken(TokenType.TAG_OPEN_END, '>', start, end));
    }
  }

  /**
   * Read tag content (tag name and attributes)
   */
  private readTagContent(): void {
    this.skipWhitespace();

    // Read tag name
    this.readIdentifier();

    // Read attributes
    while (!this.isEOF()) {
      this.skipWhitespace();

      const char = this.peek();

      // Self-closing tag
      if (char === '/' && this.peek(1) === '>') {
        const start = this.getCurrentPosition();
        this.advance();
        this.advance();
        const end = this.getCurrentPosition();
        this.tokens.push(
          createToken(TokenType.TAG_SELF_CLOSE, '/>', start, end)
        );
        return;
      }

      // End of opening tag
      if (char === '>') {
        const start = this.getCurrentPosition();
        this.advance();
        const end = this.getCurrentPosition();
        this.tokens.push(createToken(TokenType.TAG_OPEN_END, '>', start, end));
        return;
      }

      // Read attribute
      this.readAttribute();
    }
  }

  /**
   * Read an attribute (name and optional value)
   */
  private readAttribute(): void {
    const identifier = this.readIdentifier();
    if (!identifier) return;

    this.skipWhitespace();

    // Check for = sign
    if (this.peek() === '=') {
      const start = this.getCurrentPosition();
      this.advance();
      const end = this.getCurrentPosition();
      this.tokens.push(
        createToken(TokenType.ATTRIBUTE_EQUALS, '=', start, end)
      );

      this.skipWhitespace();

      // Read attribute value
      const char = this.peek();
      if (char === '"' || char === "'") {
        this.readStringLiteral();
      } else if (char === '{') {
        this.readExpression();
      }
    }
  }

  /**
   * Read identifier (tag name or attribute name)
   */
  private readIdentifier(): string {
    const start = this.getCurrentPosition();
    let value = '';

    // First character must be letter, underscore, or $ (or : for namespaced attributes)
    const first = this.peek();
    if (this.isIdentifierStart(first)) {
      value += this.advance();
    } else {
      // Consume unexpected character to avoid infinite loops
      const unexpectedStart = this.getCurrentPosition();
      const char = this.advance();
      const unexpectedEnd = this.getCurrentPosition();
      this.tokens.push(
        createToken(TokenType.TEXT, char, unexpectedStart, unexpectedEnd)
      );
      return '';
    }

    // Read rest of identifier
    while (!this.isEOF() && this.isIdentifierPart(this.peek())) {
      value += this.advance();
    }

    const end = this.getCurrentPosition();

    // Check if this is a directive or special keyword
    const tokenType = this.getIdentifierTokenType(value);
    this.tokens.push(createToken(tokenType, value, start, end));

    return value;
  }

  /**
   * Determine token type for identifier
   */
  private getIdentifierTokenType(value: string): TokenType {
    switch (value) {
      case 'l-if':
        return TokenType.DIRECTIVE_IF;
      case 'l-else-if':
        return TokenType.DIRECTIVE_ELSE_IF;
      case 'l-else':
        return TokenType.DIRECTIVE_ELSE;
      case 'l-for':
        return TokenType.DIRECTIVE_FOR;
      case 'ref':
        return TokenType.KEYWORD_REF;
      default:
        return TokenType.IDENTIFIER;
    }
  }

  /**
   * Read string literal
   */
  private readStringLiteral(): void {
    const start = this.getCurrentPosition();
    const quote = this.advance(); // " or '
    let value = quote;
    let escaped = false;
    let closed = false;

    while (!this.isEOF()) {
      const char = this.peek();

      if (escaped) {
        value += this.advance();
        escaped = false;
        continue;
      }

      if (char === '\\') {
        escaped = true;
        value += this.advance();
        continue;
      }

      if (char === quote) {
        value += this.advance();
        closed = true;
        break;
      }

      value += this.advance();
    }

    const end = this.getCurrentPosition();
    if (!closed)
      throw Object.assign(new Error('Unclosed attribute string'), {
        line: start.line,
        column: start.column,
      });
    this.tokens.push(createToken(TokenType.STRING_LITERAL, value, start, end));
  }

  /**
   * Read fragment open <>
   */
  private readFragmentOpen(): void {
    const start = this.getCurrentPosition();
    this.advance(); // <
    this.advance(); // >
    const end = this.getCurrentPosition();
    this.tokens.push(createToken(TokenType.FRAGMENT_OPEN, '<>', start, end));
  }

  /**
   * Read fragment close </>
   */
  private readFragmentClose(): void {
    const start = this.getCurrentPosition();
    this.advance(); // <
    this.advance(); // /
    this.advance(); // >
    const end = this.getCurrentPosition();
    this.tokens.push(createToken(TokenType.FRAGMENT_CLOSE, '</>', start, end));
  }

  /**
   * Read expression content inside {}
   */
  private readExpression(): void {
    const startPos = this.getCurrentPosition();
    this.advance(); // consume {
    const openEnd = this.getCurrentPosition();
    this.tokens.push(
      createToken(TokenType.EXPRESSION_START, '{', startPos, openEnd)
    );

    const contentStart = this.getCurrentPosition();
    const end = skipJsExpression(this.input, this.position);
    if (end === null) {
      throw Object.assign(new Error('Unclosed expression'), {
        line: startPos.line,
        column: startPos.column,
      });
    }
    const value = this.input.slice(this.position, end - 1);
    while (this.position < end - 1) this.advance();
    const contentEnd = this.getCurrentPosition();
    if (value.trim())
      this.tokens.push(
        createToken(
          TokenType.EXPRESSION_CONTENT,
          value,
          contentStart,
          contentEnd
        )
      );
    this.advance();
    this.tokens.push(
      createToken(
        TokenType.EXPRESSION_END,
        '}',
        contentEnd,
        this.getCurrentPosition()
      )
    );
  }

  /**
   * Read text content
   */
  private readText(): void {
    const start = this.getCurrentPosition();
    let value = '';

    while (!this.isEOF()) {
      const char = this.peek();

      // Stop at tag or expression start
      if (char === '{' || startsMarkup(this.input, this.position)) {
        break;
      }

      value += this.advance();
    }

    if (value) {
      const end = this.getCurrentPosition();
      this.tokens.push(createToken(TokenType.TEXT, value, start, end));
    }
  }

  /**
   * Read whitespace
   */
  private readWhitespace(): void {
    const start = this.getCurrentPosition();
    let value = '';

    while (!this.isEOF() && this.isWhitespace(this.peek())) {
      value += this.advance();
    }

    const end = this.getCurrentPosition();
    this.tokens.push(createToken(TokenType.WHITESPACE, value, start, end));
  }

  /**
   * Skip whitespace without creating tokens
   */
  private skipWhitespace(): void {
    while (!this.isEOF() && this.isWhitespace(this.peek())) {
      this.advance();
    }
  }

  /**
   * Check if character is whitespace
   */
  private isWhitespace(char: string): boolean {
    return /\s/.test(char);
  }

  /**
   * Check if character can start an identifier
   */
  private isIdentifierStart(char: string): boolean {
    return /[a-zA-Z_$:]/.test(char);
  }

  /**
   * Check if character can be part of an identifier
   */
  private isIdentifierPart(char: string): boolean {
    return /[a-zA-Z0-9_$:.-]/.test(char);
  }
}

/**
 * Tokenize a template string
 */
export function tokenize(input: string, origin?: Position): Token[] {
  const lexer = new Lexer(input, origin);
  return lexer.tokenize();
}
