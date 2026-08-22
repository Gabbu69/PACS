import type { DatabaseSync } from 'node:sqlite';
import type { PqlExecuteData } from '../../shared/api.js';
import { CORPUS_KINDS, type CorpusKind } from '../../shared/domain.js';
import { getCorpusRevision } from '../audit.js';
import { AppError } from '../errors.js';
import { plainTextFtsQuery } from '../search/fts.js';
import { getThesisSummary } from '../theses.js';
import type { PqlExpression, PqlPlan, PqlQuery } from './ast.js';
import { lexPql, type Token } from './lexer.js';
import { parsePql } from './parser.js';

type FieldType = 'string' | 'number';
export const MAX_PQL_PREDICATES = 32;
const FIELD_TYPES: Record<string, FieldType> = {
  title: 'string', year: 'number', program: 'string', academic_unit: 'string', topic: 'string',
  author: 'string', method: 'string', technology: 'string', keyword: 'string', abstract: 'string', problem: 'string',
  objective: 'string', objectives: 'string', methodology: 'string', finding: 'string', findings: 'string',
  limitation: 'string', limitations: 'string', recommendation: 'string', recommendations: 'string', text: 'string',
};

const SECTION_FIELDS: Record<string, string> = {
  abstract: 'abstract', problem: 'research_problem', objective: 'objectives', objectives: 'objectives',
  methodology: 'methodology', finding: 'findings', findings: 'findings', limitation: 'limitations',
  limitations: 'limitations', recommendation: 'recommendations', recommendations: 'recommendations',
};

function fieldSql(field: string): string {
  const direct: Record<string, string> = {
    title: "coalesce(t.title, '')", year: 't.year', program: "coalesce(t.program, '')",
    academic_unit: "coalesce(t.academic_unit, '')", topic: "coalesce(t.topic, '')",
    method: "coalesce(t.research_method, '')", technology: "coalesce(t.technologies, '')",
    keyword: `coalesce((SELECT group_concat(k.label, ' ') FROM thesis_keywords tk
                        JOIN keywords k ON k.id = tk.keyword_id
                        WHERE tk.thesis_id = t.id AND tk.review_state = 'verified'), '')`,
    author: `coalesce((SELECT group_concat(a.display_name, ' ') FROM thesis_authors ta
                       JOIN authors a ON a.id = ta.author_id
                       WHERE ta.thesis_id = t.id AND ta.review_state = 'verified'), '')`,
  };
  if (direct[field]) return direct[field];
  if (SECTION_FIELDS[field]) {
    return `coalesce((SELECT group_concat(rs.content, ' ') FROM research_sections rs
                      WHERE rs.thesis_id = t.id AND rs.review_state = 'verified'
                        AND rs.kind = '${SECTION_FIELDS[field]}'), '')`;
  }
  if (field === 'text') {
    return `trim(coalesce(t.title, '') || ' ' || coalesce(t.topic, '') || ' ' ||
                 coalesce(t.research_method, '') || ' ' || coalesce(t.technologies, '') || ' ' ||
                 coalesce((SELECT group_concat(rs.content, ' ') FROM research_sections rs
                           WHERE rs.thesis_id = t.id AND rs.review_state = 'verified'), ''))`;
  }
  throw new Error(`Unplanned PQL field ${field}.`);
}

function escapeLike(value: string): string { return value.replace(/[\\%_]/g, '\\$&'); }

function validateExpression(expression: PqlExpression): void {
  if (expression.kind === 'logical') {
    validateExpression(expression.left);
    validateExpression(expression.right);
    return;
  }
  const fieldType = FIELD_TYPES[expression.field];
  if (!fieldType) {
    throw new AppError(400, 'PQL_FIELD', `Unsupported field ${expression.field}.`, {
      field: expression.field,
      location: expression.location,
    });
  }
  if (fieldType !== expression.value.kind) {
    throw new AppError(400, 'PQL_TYPE', `${expression.field} requires a ${fieldType} value.`, {
      field: expression.field,
      location: expression.value.location,
    });
  }
  if (expression.operator === 'CONTAINS' && fieldType !== 'string') {
    throw new AppError(400, 'PQL_OPERATOR_TYPE', 'CONTAINS is available only for text fields.', { location: expression.location });
  }
  if (expression.operator === 'MATCHES' && expression.field !== 'text') {
    throw new AppError(400, 'PQL_MATCHES_FIELD', 'MATCHES is supported only as TEXT MATCHES "...".', {
      field: expression.field,
      location: expression.location,
    });
  }
  if (fieldType === 'string' && ['>', '>=', '<', '<='].includes(expression.operator)) {
    throw new AppError(400, 'PQL_OPERATOR_TYPE', 'Text fields support only =, !=, and CONTAINS.', { location: expression.location });
  }
}

export function validatePql(ast: PqlQuery): void {
  if (ast.limit < 1 || ast.limit > 100) throw new AppError(400, 'PQL_LIMIT', 'LIMIT must be between 1 and 100.', { location: ast.location });
  if (ast.where) {
    let predicateCount = 0;
    const countPredicates = (expression: PqlExpression): void => {
      if (expression.kind === 'predicate') {
        predicateCount += 1;
        return;
      }
      countPredicates(expression.left);
      countPredicates(expression.right);
    };
    countPredicates(ast.where);
    if (predicateCount > MAX_PQL_PREDICATES) {
      throw new AppError(400, 'PQL_COMPLEXITY', `PQL supports at most ${MAX_PQL_PREDICATES} predicates.`, {
        location: ast.where.location,
      });
    }
    validateExpression(ast.where);
  }
  if (ast.sort && !['title', 'year', 'relevance'].includes(ast.sort.field)) {
    throw new AppError(400, 'PQL_SORT_FIELD', 'SORT BY supports title, year, or relevance.', { location: ast.sort.location });
  }
  if (ast.sort?.field === 'relevance' && !matchesPredicate(ast.where)) {
    throw new AppError(400, 'PQL_RELEVANCE', 'SORT BY relevance requires a TEXT MATCHES predicate.', { location: ast.sort.location });
  }
}

function matchesPredicate(expression: PqlExpression | null): boolean {
  if (!expression) return false;
  return expression.kind === 'predicate'
    ? expression.operator === 'MATCHES' && expression.field === 'text'
    : matchesPredicate(expression.left) || matchesPredicate(expression.right);
}

function compileExpression(expression: PqlExpression): { sql: string; parameters: Array<string | number>; scores: Array<{ sql: string; parameter: string }> } {
  if (expression.kind === 'logical') {
    const left = compileExpression(expression.left);
    const right = compileExpression(expression.right);
    return {
      sql: `(${left.sql} ${expression.operator} ${right.sql})`,
      parameters: [...left.parameters, ...right.parameters],
      scores: [...left.scores, ...right.scores],
    };
  }
  const column = fieldSql(expression.field);
  if (expression.operator === 'MATCHES') {
    const query = plainTextFtsQuery(String(expression.value.value));
    return {
      sql: `t.id IN (SELECT thesis_id FROM thesis_fts WHERE thesis_fts MATCH ?)`,
      parameters: [query],
      scores: [{
        sql: `coalesce((SELECT -bm25(thesis_fts, 0, 0, 0, 0, 0, 0, 0, 5, 4, 4, 2, 1)
                        FROM thesis_fts
                        WHERE thesis_id = t.id AND thesis_fts MATCH ?
                        ORDER BY bm25(thesis_fts, 0, 0, 0, 0, 0, 0, 0, 5, 4, 4, 2, 1)
                        LIMIT 1), 0)`,
        parameter: query,
      }],
    };
  }
  if (expression.operator === 'CONTAINS') {
    const pattern = `%${escapeLike(String(expression.value.value))}%`;
    return {
      sql: `(lower(${column}) LIKE lower(?) ESCAPE '\\')`,
      parameters: [pattern],
      scores: [{ sql: `(CASE WHEN lower(${column}) LIKE lower(?) ESCAPE '\\' THEN 1 ELSE 0 END)`, parameter: pattern }],
    };
  }
  return { sql: `(${column} ${expression.operator} ?)`, parameters: [expression.value.value], scores: [] };
}

export function planPql(ast: PqlQuery, corpusKind: CorpusKind = 'real'): PqlPlan {
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  validatePql(ast);
  const compiled = ast.where ? compileExpression(ast.where) : { sql: '1 = 1', parameters: [], scores: [] };
  const relevanceSql = compiled.scores.length ? compiled.scores.map((score) => score.sql).join(' + ') : '0';
  const scoreParameters = compiled.scores.map((score) => score.parameter);
  const order = ast.sort?.field === 'relevance'
    ? `pql_relevance ${ast.sort.direction}, t.title, t.id`
    : ast.sort?.field === 'year'
      ? `t.year ${ast.sort.direction}, t.title, t.id`
      : ast.sort?.field === 'title'
        ? `t.title ${ast.sort.direction}, t.id`
        : 't.title, t.id';
  return {
    sql: `SELECT t.id, (${relevanceSql}) AS pql_relevance
          FROM theses t
          WHERE t.status = 'verified' AND t.review_state = 'verified' AND t.corpus_kind = ?
            AND ${compiled.sql}
          ORDER BY ${order}
          LIMIT ?`,
    parameters: [...scoreParameters, corpusKind, ...compiled.parameters, ast.limit],
    limit: ast.limit,
    corpusKind,
    hasRelativeRelevance: compiled.scores.length > 0,
  };
}

export interface CompiledPql { tokens: Token[]; ast: PqlQuery; plan: PqlPlan }

export function compilePql(query: string, options: { corpusKind?: CorpusKind } = {}): CompiledPql {
  const tokens = lexPql(query);
  const ast = parsePql(tokens);
  return { tokens, ast, plan: planPql(ast, options.corpusKind ?? 'real') };
}

export function executePql(
  database: DatabaseSync,
  query: string,
  options: { corpusKind?: CorpusKind; explain?: boolean } = {},
): PqlExecuteData {
  const startedAt = process.hrtime.bigint();
  const corpusRevision = getCorpusRevision(database);
  const compiled = compilePql(query, options);
  const rows = database.prepare(compiled.plan.sql).all(...compiled.plan.parameters) as unknown as Array<{ id: string }>;
  return {
    items: rows.map((row) => getThesisSummary(database, row.id)),
    tokens: compiled.tokens.map((token) => ({
      kind: token.type,
      type: token.type,
      lexeme: token.lexeme,
      ...(token.value !== undefined ? { value: token.value } : {}),
      line: token.location.line,
      column: token.location.column,
      location: token.location,
    })),
    ast: compiled.ast,
    ...(options.explain
      ? { plan: { sql: compiled.plan.sql, parameterCount: compiled.plan.parameters.length, limit: compiled.plan.limit } }
      : {}),
    diagnostics: [],
    corpusRevision,
    durationMs: Number((Number(process.hrtime.bigint() - startedAt) / 1_000_000).toFixed(3)),
  };
}
