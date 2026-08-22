import { AppError } from '../errors.js';
import type { PqlComparisonOperator, PqlExpression, PqlLiteral, PqlQuery, SourceLocation } from './ast.js';
import { lexPql, type Token, type TokenType } from './lexer.js';

const OPERATOR_TOKENS: Partial<Record<TokenType, PqlComparisonOperator>> = {
  EQUAL: '=', NOT_EQUAL: '!=', GREATER: '>', GREATER_EQUAL: '>=', LESS: '<', LESS_EQUAL: '<=',
  CONTAINS: 'CONTAINS', MATCHES: 'MATCHES',
};

export const MAX_PQL_NESTING = 12;

function combinedLocation(left: SourceLocation, right: SourceLocation): SourceLocation {
  return { ...left, length: right.offset + right.length - left.offset };
}

class Parser {
  private index = 0;
  private parenthesisDepth = 0;
  constructor(private readonly tokens: Token[]) {}

  private current(): Token { return this.tokens[this.index]!; }
  private previous(): Token { return this.tokens[Math.max(0, this.index - 1)]!; }
  private match(...types: TokenType[]): boolean {
    if (!types.includes(this.current().type)) return false;
    this.index += 1;
    return true;
  }
  private consume(type: TokenType, message: string): Token {
    if (this.current().type === type) return this.tokens[this.index++]!;
    throw new AppError(400, 'PQL_SYNTAX', message, { location: this.current().location });
  }

  parse(): PqlQuery {
    const start = this.consume('FIND', 'PQL must begin with FIND.');
    this.consume('RESEARCH', 'FIND must be followed by RESEARCH.');
    const where = this.match('WHERE') ? this.parseOr() : null;
    let sort: PqlQuery['sort'] = null;
    if (this.match('SORT')) {
      this.consume('BY', 'SORT must be followed by BY.');
      const field = this.consume('IDENTIFIER', 'SORT BY requires a supported field.');
      const direction = this.match('DESC') ? 'DESC' : (this.match('ASC'), 'ASC');
      sort = { field: String(field.value), direction, location: field.location };
    }
    let limit = 25;
    if (this.match('LIMIT')) {
      const token = this.consume('NUMBER', 'LIMIT requires a whole number.');
      limit = Number(token.value);
      if (!Number.isInteger(limit)) throw new AppError(400, 'PQL_LIMIT', 'LIMIT must be a whole number.', { location: token.location });
    }
    this.consume('EOF', 'Unexpected text after the PQL query.');
    return {
      kind: 'query',
      entity: 'research',
      where,
      sort,
      limit,
      location: combinedLocation(start.location, this.previous().location),
    };
  }

  private parseOr(): PqlExpression {
    let expression = this.parseAnd();
    while (this.match('OR')) {
      const right = this.parseAnd();
      expression = { kind: 'logical', operator: 'OR', left: expression, right, location: combinedLocation(expression.location, right.location) };
    }
    return expression;
  }
  private parseAnd(): PqlExpression {
    let expression = this.parsePrimary();
    while (this.match('AND')) {
      const right = this.parsePrimary();
      expression = { kind: 'logical', operator: 'AND', left: expression, right, location: combinedLocation(expression.location, right.location) };
    }
    return expression;
  }
  private parsePrimary(): PqlExpression {
    if (this.match('LEFT_PAREN')) {
      this.parenthesisDepth += 1;
      if (this.parenthesisDepth > MAX_PQL_NESTING) {
        throw new AppError(400, 'PQL_COMPLEXITY', `PQL supports at most ${MAX_PQL_NESTING} nested groups.`, {
          location: this.previous().location,
        });
      }
      try {
        const expression = this.parseOr();
        this.consume('RIGHT_PAREN', 'Expected a closing parenthesis.');
        return expression;
      } finally {
        this.parenthesisDepth -= 1;
      }
    }
    const field = this.consume('IDENTIFIER', 'Expected a research field in WHERE.');
    const operatorToken = this.current();
    const operator = OPERATOR_TOKENS[operatorToken.type];
    if (!operator) throw new AppError(400, 'PQL_OPERATOR', 'Expected =, !=, >, >=, <, <=, CONTAINS, or MATCHES.', { location: operatorToken.location });
    this.index += 1;
    const token = this.current();
    let value: PqlLiteral;
    if (this.match('STRING')) value = { kind: 'string', value: String(token.value), location: token.location };
    else if (this.match('NUMBER')) value = { kind: 'number', value: Number(token.value), location: token.location };
    else throw new AppError(400, 'PQL_LITERAL', 'Expected a quoted string or number.', { location: token.location });
    return {
      kind: 'predicate',
      field: String(field.value),
      operator,
      value,
      location: combinedLocation(field.location, value.location),
    };
  }
}

export function parsePql(input: string | Token[]): PqlQuery {
  return new Parser(typeof input === 'string' ? lexPql(input) : input).parse();
}
