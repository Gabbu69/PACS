import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { compilePql, executePql } from '../../src/server/pql/compiler.js';
import { lexPql } from '../../src/server/pql/lexer.js';
import { parsePql } from '../../src/server/pql/parser.js';
import { refreshFtsThesis } from '../../src/server/search/fts.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

describe('PQL lexer and diagnostics', () => {
  it('tokenizes keywords case-insensitively and preserves source locations and escaped strings', () => {
    const tokens = lexPql('find research\nWHERE title CONTAINS "A \\"quoted\\" path \\\\" LIMIT 5');
    expect(tokens.map((token) => token.type)).toEqual([
      'FIND',
      'RESEARCH',
      'WHERE',
      'IDENTIFIER',
      'CONTAINS',
      'STRING',
      'LIMIT',
      'NUMBER',
      'EOF',
    ]);
    expect(tokens[2]?.location).toMatchObject({ line: 2, column: 1, offset: 14, length: 5 });
    expect(tokens[3]).toMatchObject({ value: 'title', location: { line: 2, column: 7 } });
    expect(tokens[5]?.value).toBe('A "quoted" path \\');
    expect(tokens[7]?.value).toBe(5);
  });

  it.each([
    ['FIND RESEARCH WHERE title = "open', 'PQL_UNTERMINATED_STRING'],
    ['FIND RESEARCH WHERE title = "bad\\n"', 'PQL_ESCAPE'],
    ['FIND RESEARCH; DROP TABLE theses', 'PQL_CHARACTER'],
  ])('returns a located diagnostic for invalid source: %s', (query, code) => {
    try {
      lexPql(query);
      throw new Error('Expected lexPql to fail.');
    } catch (error) {
      expect(error).toMatchObject({ code, status: 400 });
      expect((error as { location?: { line: number; column: number } }).location).toMatchObject({
        line: 1,
      });
    }
  });

  it('bounds source size before tokenization work', () => {
    expect(() => lexPql(`FIND RESEARCH ${' '.repeat(10_001)}`)).toThrow(/10,000/);
  });

  it('bounds token count before pathological input reaches the parser', () => {
    const predicates = Array.from({ length: 70 }, (_, index) => `title = "item ${index}"`).join(' OR ');
    expect(() => lexPql(`FIND RESEARCH WHERE ${predicates}`)).toThrow(/at most 256 tokens/i);
  });
});

describe('PQL parser precedence', () => {
  it('binds AND more tightly than OR', () => {
    const ast = parsePql(
      'FIND RESEARCH WHERE year = 2023 OR topic CONTAINS "offline" AND method CONTAINS "survey"',
    );
    expect(ast.where).toMatchObject({
      kind: 'logical',
      operator: 'OR',
      left: { kind: 'predicate', field: 'year' },
      right: {
        kind: 'logical',
        operator: 'AND',
        left: { kind: 'predicate', field: 'topic' },
        right: { kind: 'predicate', field: 'method' },
      },
    });
  });

  it('uses parentheses to override precedence', () => {
    const ast = parsePql(
      'FIND RESEARCH WHERE (year = 2023 OR topic CONTAINS "offline") AND method CONTAINS "survey"',
    );
    expect(ast.where).toMatchObject({
      kind: 'logical',
      operator: 'AND',
      left: { kind: 'logical', operator: 'OR' },
      right: { kind: 'predicate', field: 'method' },
    });
  });

  it('bounds recursive parenthesis nesting', () => {
    const query = `FIND RESEARCH WHERE ${'('.repeat(13)}year = 2024${')'.repeat(13)}`;
    expect(() => parsePql(query)).toThrow(/nested groups/i);
  });

  it('applies deterministic defaults', () => {
    expect(parsePql('FIND RESEARCH')).toMatchObject({
      entity: 'research',
      where: null,
      sort: null,
      limit: 25,
    });
    expect(parsePql('FIND RESEARCH SORT BY year')).toMatchObject({
      sort: { field: 'year', direction: 'ASC' },
    });
  });

  it.each([
    ['SELECT RESEARCH', 'PQL must begin with FIND'],
    ['FIND ITEMS', 'FIND must be followed by RESEARCH'],
    ['FIND RESEARCH WHERE (year = 2024', 'closing parenthesis'],
    ['FIND RESEARCH WHERE title', 'Expected =, !='],
    ['FIND RESEARCH LIMIT 2.5', 'whole number'],
  ])('rejects malformed grammar: %s', (query, message) => {
    expect(() => parsePql(query)).toThrow(new RegExp(message, 'i'));
  });
});

describe('PQL semantic validation and planning', () => {
  it.each([
    ['FIND RESEARCH WHERE unknown = "x"', 'PQL_FIELD'],
    ['FIND RESEARCH WHERE year = "2024"', 'PQL_TYPE'],
    ['FIND RESEARCH WHERE title > "A"', 'PQL_OPERATOR_TYPE'],
    ['FIND RESEARCH WHERE year CONTAINS 2024', 'PQL_OPERATOR_TYPE'],
    ['FIND RESEARCH WHERE topic MATCHES "offline"', 'PQL_MATCHES_FIELD'],
    ['FIND RESEARCH SORT BY author', 'PQL_SORT_FIELD'],
    ['FIND RESEARCH SORT BY relevance', 'PQL_RELEVANCE'],
    ['FIND RESEARCH WHERE topic CONTAINS "offline" SORT BY relevance', 'PQL_RELEVANCE'],
    ['FIND RESEARCH LIMIT 0', 'PQL_LIMIT'],
    ['FIND RESEARCH LIMIT 101', 'PQL_LIMIT'],
  ])('rejects invalid semantics: %s', (query, code) => {
    try {
      compilePql(query);
      throw new Error('Expected compilePql to fail.');
    } catch (error) {
      expect(error).toMatchObject({ code, status: 400 });
      expect((error as { location?: { offset: number } }).location?.offset).toBeGreaterThanOrEqual(0);
    }
  });

  it('emits only allowlisted SQL with correctly ordered bound parameters', () => {
    const query =
      'FIND RESEARCH WHERE year >= 2023 AND text MATCHES "50%_offline" SORT BY relevance DESC LIMIT 10';
    const compiled = compilePql(query, { corpusKind: 'synthetic' });

    expect(compiled.plan.sql).toContain("t.status = 'verified'");
    expect(compiled.plan.sql).toContain("t.review_state = 'verified'");
    expect(compiled.plan.sql).toContain('t.corpus_kind = ?');
    expect(compiled.plan.sql).not.toContain('50%_offline');
    expect(compiled.plan.parameters).toEqual([
      '"50" AND "offline"',
      'synthetic',
      2023,
      '"50" AND "offline"',
      10,
    ]);
    expect(compiled.plan.hasRelativeRelevance).toBe(true);
    expect((compiled.plan.sql.match(/\?/g) ?? []).length).toBe(compiled.plan.parameters.length);
  });

  it('bounds semantic predicate count', () => {
    const predicates = Array.from({ length: 33 }, (_, index) => `year = ${1990 + index}`).join(' OR ');
    try {
      compilePql(`FIND RESEARCH WHERE ${predicates}`);
      throw new Error('Expected predicate complexity validation to fail.');
    } catch (error) {
      expect(error).toMatchObject({ code: 'PQL_COMPLEXITY', status: 400 });
    }
  });
});

function insertPqlThesis(
  database: DatabaseSync,
  input: {
    id: string;
    title: string;
    year: number;
    topic: string;
    method: string;
    corpusKind?: 'real' | 'synthetic';
    status?: 'draft' | 'verified';
  },
): void {
  const now = '2026-08-20T00:00:00.000Z';
  const status = input.status ?? 'verified';
  database
    .prepare(
      `INSERT INTO theses(
        id, title, year, topic, research_method, status, review_state, corpus_kind,
        revision, created_at, updated_at, verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.title,
      input.year,
      input.topic,
      input.method,
      status,
      status === 'verified' ? 'verified' : 'needs_review',
      input.corpusKind ?? 'synthetic',
      now,
      now,
      status === 'verified' ? now : null,
    );
  if (status === 'verified') {
    const evidence = [
      ['title', input.title],
      ['topic', input.topic],
      ['research_method', input.method],
    ] as const;
    const insertEvidence = database.prepare(
      `INSERT INTO metadata_evidence(
        id, thesis_id, field_name, value_text, provenance, source_page_number,
        review_state, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'manual', NULL, 'verified', ?, ?)`,
    );
    for (const [fieldName, value] of evidence) {
      insertEvidence.run(`${input.id}-${fieldName}`, input.id, fieldName, value, now, now);
    }
  }
  refreshFtsThesis(database, input.id);
}

describe('PQL prepared execution boundary', () => {
  it('returns only verified records from the selected corpus in deterministic order', () => {
    const pacs = createTestPacs();
    insertPqlThesis(pacs.databases.operational, {
      id: 'a',
      title: 'Alpha offline desk',
      year: 2024,
      topic: 'Offline continuity',
      method: 'Design study',
    });
    insertPqlThesis(pacs.databases.operational, {
      id: 'b',
      title: 'Beta online archive',
      year: 2025,
      topic: 'Cloud repository',
      method: 'Survey',
    });
    insertPqlThesis(pacs.databases.operational, {
      id: 'draft',
      title: 'Draft offline desk',
      year: 2025,
      topic: 'Offline continuity',
      method: 'Design study',
      status: 'draft',
    });
    insertPqlThesis(pacs.databases.operational, {
      id: 'real',
      title: 'Real offline desk',
      year: 2025,
      topic: 'Offline continuity',
      method: 'Design study',
      corpusKind: 'real',
    });

    const result = executePql(
      pacs.databases.operational,
      'FIND RESEARCH WHERE year >= 2023 AND text MATCHES "offline" SORT BY relevance DESC LIMIT 10',
      { corpusKind: 'synthetic', explain: true },
    );
    expect(result.items.map((item) => item.id)).toEqual(['a']);
    expect(result.plan).toMatchObject({ limit: 10, parameterCount: 5 });
  });

  it('keeps hostile-looking literals in parameters and leaves the schema intact', () => {
    const pacs = createTestPacs();
    insertPqlThesis(pacs.databases.operational, {
      id: 'safe',
      title: 'Safe record',
      year: 2025,
      topic: 'Offline',
      method: 'Survey',
    });
    const hostile = 'FIND RESEARCH WHERE title CONTAINS "x\' OR 1=1 --" LIMIT 10';
    const compiled = compilePql(hostile, { corpusKind: 'synthetic' });
    expect(compiled.plan.sql).not.toContain("x' OR 1=1");
    expect(compiled.plan.parameters).toContain("%x' OR 1=1 --%");
    expect(executePql(pacs.databases.operational, hostile, { corpusKind: 'synthetic' }).items).toEqual(
      [],
    );
    expect(
      (pacs.databases.operational
        .prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'theses'")
        .get() as { count: number }).count,
    ).toBe(1);
  });
});
