import { AppError } from '../errors.js';
import type { SourceLocation } from './ast.js';

export type TokenType =
  | 'FIND'
  | 'RESEARCH'
  | 'WHERE'
  | 'AND'
  | 'OR'
  | 'CONTAINS'
  | 'MATCHES'
  | 'SORT'
  | 'BY'
  | 'ASC'
  | 'DESC'
  | 'LIMIT'
  | 'IDENTIFIER'
  | 'STRING'
  | 'NUMBER'
  | 'EQUAL'
  | 'NOT_EQUAL'
  | 'GREATER'
  | 'GREATER_EQUAL'
  | 'LESS'
  | 'LESS_EQUAL'
  | 'LEFT_PAREN'
  | 'RIGHT_PAREN'
  | 'EOF';

export interface Token {
  type: TokenType;
  lexeme: string;
  value?: string | number;
  location: SourceLocation;
}

const KEYWORDS = new Map<string, TokenType>([
  ['FIND', 'FIND'],
  ['RESEARCH', 'RESEARCH'],
  ['WHERE', 'WHERE'],
  ['AND', 'AND'],
  ['OR', 'OR'],
  ['CONTAINS', 'CONTAINS'],
  ['MATCHES', 'MATCHES'],
  ['SORT', 'SORT'],
  ['BY', 'BY'],
  ['ASC', 'ASC'],
  ['DESC', 'DESC'],
  ['LIMIT', 'LIMIT'],
]);

export const MAX_PQL_TOKENS = 256;

export function lexPql(source: string): Token[] {
  if (source.length > 10_000) throw new AppError(413, 'PQL_TOO_LARGE', 'PQL input exceeds 10,000 characters.');
  const tokens: Token[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;
  const location = (start: number, startLine: number, startColumn: number, length: number): SourceLocation => ({
    offset: start,
    line: startLine,
    column: startColumn,
    length,
  });
  const advance = (): string => {
    const character = source[offset++]!;
    if (character === '\n') {
      line += 1;
      column = 1;
    } else column += 1;
    return character;
  };
  const add = (type: TokenType, start: number, startLine: number, startColumn: number, value?: string | number): void => {
    if (tokens.length >= MAX_PQL_TOKENS) {
      throw new AppError(400, 'PQL_COMPLEXITY', `PQL supports at most ${MAX_PQL_TOKENS} tokens.`, {
        location: location(start, startLine, startColumn, Math.max(1, offset - start)),
      });
    }
    tokens.push({ type, lexeme: source.slice(start, offset), value, location: location(start, startLine, startColumn, offset - start) });
  };

  while (offset < source.length) {
    const character = source[offset]!;
    if (/\s/u.test(character)) {
      advance();
      continue;
    }
    const start = offset;
    const startLine = line;
    const startColumn = column;
    if (/[\p{L}_]/u.test(character)) {
      advance();
      while (offset < source.length && /[\p{L}\p{N}_]/u.test(source[offset]!)) advance();
      const lexeme = source.slice(start, offset);
      const keyword = KEYWORDS.get(lexeme.toLocaleUpperCase('en-US'));
      add(keyword ?? 'IDENTIFIER', start, startLine, startColumn, keyword ? undefined : lexeme.toLocaleLowerCase('en-US'));
      continue;
    }
    if (/\d/u.test(character)) {
      advance();
      while (offset < source.length && /\d/u.test(source[offset]!)) advance();
      if (source[offset] === '.' && /\d/u.test(source[offset + 1] ?? '')) {
        advance();
        while (offset < source.length && /\d/u.test(source[offset]!)) advance();
      }
      const value = Number(source.slice(start, offset));
      if (!Number.isFinite(value)) throw new AppError(400, 'PQL_NUMBER', 'Invalid numeric literal.', { location: location(start, startLine, startColumn, offset - start) });
      add('NUMBER', start, startLine, startColumn, value);
      continue;
    }
    if (character === '"') {
      advance();
      let value = '';
      let closed = false;
      while (offset < source.length) {
        const current = advance();
        if (current === '"') {
          closed = true;
          break;
        }
        if (current === '\n' || current === '\r') break;
        if (current === '\\') {
          const escaped = source[offset];
          if (escaped !== '"' && escaped !== '\\') {
            throw new AppError(400, 'PQL_ESCAPE', 'Only \\" and \\\\ escapes are supported.', {
              location: location(offset - 1, line, Math.max(1, column - 1), 1),
            });
          }
          value += advance();
        } else value += current;
      }
      if (!closed) {
        throw new AppError(400, 'PQL_UNTERMINATED_STRING', 'Unterminated string literal.', {
          location: location(start, startLine, startColumn, Math.max(1, offset - start)),
        });
      }
      add('STRING', start, startLine, startColumn, value);
      continue;
    }
    const two = source.slice(offset, offset + 2);
    if (two === '!=') {
      advance(); advance(); add('NOT_EQUAL', start, startLine, startColumn); continue;
    }
    if (two === '>=') {
      advance(); advance(); add('GREATER_EQUAL', start, startLine, startColumn); continue;
    }
    if (two === '<=') {
      advance(); advance(); add('LESS_EQUAL', start, startLine, startColumn); continue;
    }
    const single: Partial<Record<string, TokenType>> = {
      '=': 'EQUAL', '>': 'GREATER', '<': 'LESS', '(': 'LEFT_PAREN', ')': 'RIGHT_PAREN',
    };
    const type = single[character];
    if (type) {
      advance(); add(type, start, startLine, startColumn); continue;
    }
    throw new AppError(400, 'PQL_CHARACTER', `Unsupported character ${JSON.stringify(character)}.`, {
      location: location(start, startLine, startColumn, 1),
    });
  }
  tokens.push({ type: 'EOF', lexeme: '', location: location(offset, line, column, 0) });
  return tokens;
}

export const tokenizePql = lexPql;
