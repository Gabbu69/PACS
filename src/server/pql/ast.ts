import type { CorpusKind } from '../../shared/domain.js';

export interface SourceLocation {
  offset: number;
  line: number;
  column: number;
  length: number;
}

export type PqlLiteral =
  | { kind: 'string'; value: string; location: SourceLocation }
  | { kind: 'number'; value: number; location: SourceLocation };

export type PqlComparisonOperator = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'CONTAINS' | 'MATCHES';

export type PqlExpression =
  | {
      kind: 'predicate';
      field: string;
      operator: PqlComparisonOperator;
      value: PqlLiteral;
      location: SourceLocation;
    }
  | {
      kind: 'logical';
      operator: 'AND' | 'OR';
      left: PqlExpression;
      right: PqlExpression;
      location: SourceLocation;
    };

export interface PqlQuery {
  kind: 'query';
  entity: 'research';
  where: PqlExpression | null;
  sort: null | { field: string; direction: 'ASC' | 'DESC'; location: SourceLocation };
  limit: number;
  location: SourceLocation;
}

export interface PqlPlan {
  sql: string;
  parameters: Array<string | number>;
  limit: number;
  corpusKind: CorpusKind;
  hasRelativeRelevance: boolean;
}
