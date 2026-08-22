import type { DatabaseSync } from 'node:sqlite';
import type { SearchHit } from '../../shared/domain.js';
import { CORPUS_KINDS, type CorpusKind } from '../../shared/domain.js';
import { getCorpusRevision, markDerivedRevision } from '../audit.js';
import { AppError } from '../errors.js';
import { getThesisSummary } from '../theses.js';

const FTS_WEIGHTS = '0, 0, 0, 0, 0, 0, 0, 5, 4, 4, 2, 1';

interface EvidenceSegment {
  thesisId: string;
  evidenceType: 'metadata' | 'keyword' | 'concept' | 'section' | 'page';
  evidenceId: string;
  matchedField: string;
  sectionKind: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  title: string;
  keywords: string;
  concepts: string;
  sectionText: string;
  pageText: string;
}

function evidenceSegments(database: DatabaseSync, thesisId: string): EvidenceSegment[] {
  const thesis = database
    .prepare('SELECT status, review_state FROM theses WHERE id = ?')
    .get(thesisId) as { status: string; review_state: string } | undefined;
  if (!thesis || thesis.status !== 'verified' || thesis.review_state !== 'verified') return [];

  const rows: EvidenceSegment[] = [];
  const metadata = database
    .prepare(
      `SELECT id, field_name AS fieldName, value_text AS valueText,
              source_page_number AS pageNumber
       FROM metadata_evidence
       WHERE thesis_id = ? AND review_state = 'verified'
         AND field_name IN ('title', 'program', 'academic_unit')
         AND length(trim(coalesce(value_text, ''))) > 0
       ORDER BY field_name`,
    )
    .all(thesisId) as Array<{ id: string; fieldName: string; valueText: string; pageNumber: number | null }>;
  for (const item of metadata) {
    rows.push({
      thesisId,
      evidenceType: 'metadata',
      evidenceId: item.id,
      matchedField: item.fieldName,
      sectionKind: null,
      pageStart: item.pageNumber,
      pageEnd: item.pageNumber,
      title: item.fieldName === 'title' ? item.valueText : '',
      keywords: '',
      concepts: item.fieldName === 'title' ? '' : item.valueText,
      sectionText: '',
      pageText: '',
    });
  }

  const keywordRows = database
    .prepare(
      `SELECT k.id, k.label, me.source_page_number AS pageNumber
       FROM thesis_keywords tk
       JOIN keywords k ON k.id = tk.keyword_id
       LEFT JOIN metadata_evidence me
         ON me.thesis_id = tk.thesis_id AND me.field_name = 'keywords' AND me.review_state = 'verified'
       WHERE tk.thesis_id = ? AND tk.review_state = 'verified'
       ORDER BY k.normalized_label`,
    )
    .all(thesisId) as Array<{ id: string; label: string; pageNumber: number | null }>;
  for (const item of keywordRows) {
    rows.push({
      thesisId,
      evidenceType: 'keyword',
      evidenceId: `keyword:${item.id}`,
      matchedField: 'keyword',
      sectionKind: null,
      pageStart: item.pageNumber,
      pageEnd: item.pageNumber,
      title: '',
      keywords: item.label,
      concepts: '',
      sectionText: '',
      pageText: '',
    });
  }

  const conceptRows = database
    .prepare(
      `SELECT c.id, c.label, c.concept_type AS conceptType,
              me.source_page_number AS pageNumber
       FROM thesis_concepts tc
       JOIN concepts c ON c.id = tc.concept_id
       LEFT JOIN metadata_evidence me
         ON me.thesis_id = tc.thesis_id AND me.review_state = 'verified'
        AND me.field_name = CASE c.concept_type
          WHEN 'method' THEN 'research_method'
          WHEN 'technology' THEN 'technologies'
          ELSE 'topic'
        END
       WHERE tc.thesis_id = ? AND tc.review_state = 'verified'
       ORDER BY c.concept_type, c.normalized_label`,
    )
    .all(thesisId) as Array<{ id: string; label: string; conceptType: string; pageNumber: number | null }>;
  for (const item of conceptRows) {
    rows.push({
      thesisId,
      evidenceType: 'concept',
      evidenceId: `concept:${item.id}`,
      matchedField: item.conceptType,
      sectionKind: null,
      pageStart: item.pageNumber,
      pageEnd: item.pageNumber,
      title: '',
      keywords: '',
      concepts: item.label,
      sectionText: '',
      pageText: '',
    });
  }

  const sectionRows = database
    .prepare(
      `SELECT id, kind, content, source_page_start AS pageStart, source_page_end AS pageEnd
       FROM research_sections
       WHERE thesis_id = ? AND review_state = 'verified' AND length(trim(content)) > 0
       ORDER BY kind, id`,
    )
    .all(thesisId) as Array<{ id: string; kind: string; content: string; pageStart: number; pageEnd: number }>;
  for (const item of sectionRows) {
    rows.push({
      thesisId,
      evidenceType: 'section',
      evidenceId: item.id,
      matchedField: item.kind,
      sectionKind: item.kind,
      pageStart: item.pageStart,
      pageEnd: item.pageEnd,
      title: '',
      keywords: '',
      concepts: '',
      sectionText: item.content,
      pageText: '',
    });
  }

  const pageRows = database
    .prepare(
      `SELECT id, page_number AS pageNumber, extracted_text AS extractedText
       FROM source_pages
       WHERE thesis_id = ? AND review_state = 'verified' AND length(trim(extracted_text)) > 0
       ORDER BY page_number`,
    )
    .all(thesisId) as Array<{ id: string; pageNumber: number; extractedText: string }>;
  for (const item of pageRows) {
    rows.push({
      thesisId,
      evidenceType: 'page',
      evidenceId: item.id,
      matchedField: 'approved_page_text',
      sectionKind: null,
      pageStart: item.pageNumber,
      pageEnd: item.pageNumber,
      title: '',
      keywords: '',
      concepts: '',
      sectionText: '',
      pageText: item.extractedText,
    });
  }
  return rows;
}

export function removeFromFts(database: DatabaseSync, thesisId: string): void {
  database.prepare('DELETE FROM thesis_fts WHERE thesis_id = ?').run(thesisId);
}

export function refreshFtsThesis(database: DatabaseSync, thesisId: string): void {
  removeFromFts(database, thesisId);
  const insert = database.prepare(
    `INSERT INTO thesis_fts(
      thesis_id, evidence_type, evidence_id, matched_field, section_kind,
      page_start, page_end, title, keywords, concepts, section_text, page_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const segment of evidenceSegments(database, thesisId)) {
    insert.run(
      segment.thesisId,
      segment.evidenceType,
      segment.evidenceId,
      segment.matchedField,
      segment.sectionKind,
      segment.pageStart,
      segment.pageEnd,
      segment.title,
      segment.keywords,
      segment.concepts,
      segment.sectionText,
      segment.pageText,
    );
  }
}

export function repairFts(database: DatabaseSync): { indexed: number; sourceRevision: number } {
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec('DELETE FROM thesis_fts');
    const rows = database
      .prepare("SELECT id FROM theses WHERE status = 'verified' AND review_state = 'verified' ORDER BY id")
      .all() as Array<{ id: string }>;
    for (const row of rows) refreshFtsThesis(database, row.id);
    database.prepare("INSERT INTO thesis_fts(thesis_fts) VALUES('integrity-check')").run();
    const sourceRevision = getCorpusRevision(database);
    markDerivedRevision(database, 'fts_revision', sourceRevision);
    database.exec('COMMIT');
    return { indexed: rows.length, sourceRevision };
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function parsedSearchTerms(input: string): string[] {
  const normalized = input.normalize('NFKC');
  const terms: string[] = [];
  const matcher = /"([^"]+)"|([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu;
  for (const match of normalized.matchAll(matcher)) {
    const raw = match[1] ?? match[2] ?? '';
    const safeWords = raw.match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? [];
    if (safeWords.length) terms.push(safeWords.join(' '));
    if (terms.length >= 20) break;
  }
  return terms;
}

export function plainTextFtsQuery(input: string): string {
  const terms = parsedSearchTerms(input);
  if (terms.length === 0) throw new AppError(400, 'SEARCH_QUERY_REQUIRED', 'Enter at least one searchable word.', { field: 'q' });
  return terms.map((term) => `"${term.replaceAll('"', '""')}"`).join(' AND ');
}

function escapedContains(value: string): string {
  return `%${value.trim().replace(/[\\%_]/g, '\\$&')}%`;
}

export interface SearchOptions {
  query: string;
  year?: number;
  corpusKind?: CorpusKind;
  program?: string;
  topic?: string;
  method?: string;
  technology?: string;
  limit?: number;
  offset?: number;
}

interface SearchRow {
  id: string;
  rawRank: number;
  excerpt: string;
  evidenceType: SearchHit['evidenceRef']['type'];
  evidenceId: string;
  matchedField: string;
  sectionKind: string | null;
  pageStart: number | null;
  pageEnd: number | null;
}

export function searchVerified(database: DatabaseSync, options: SearchOptions): {
  items: SearchHit[];
  total: number;
  limit: number;
  offset: number;
  corpusRevision: number;
} {
  const corpusKind = options.corpusKind ?? 'real';
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  const matchedTerms = parsedSearchTerms(options.query);
  const ftsQuery = plainTextFtsQuery(options.query);
  const limit = Math.min(100, Math.max(1, Math.trunc(options.limit ?? 20)));
  const offset = Math.max(0, Math.trunc(options.offset ?? 0));
  const where = ["t.status = 'verified'", "t.review_state = 'verified'", 't.corpus_kind = ?', 'thesis_fts MATCH ?'];
  const parameters: Array<string | number> = [corpusKind, ftsQuery];
  if (options.year !== undefined) {
    where.push('t.year = ?');
    parameters.push(options.year);
  }
  if (options.program?.trim()) {
    where.push(`lower(coalesce(t.program, '')) LIKE lower(?) ESCAPE '\\'
      AND EXISTS (SELECT 1 FROM metadata_evidence me
                  WHERE me.thesis_id = t.id AND me.field_name = 'program' AND me.review_state = 'verified')`);
    parameters.push(escapedContains(options.program));
  }
  for (const [kind, value] of [
    ['topic', options.topic],
    ['method', options.method],
    ['technology', options.technology],
  ] as const) {
    if (value?.trim()) {
      where.push(`EXISTS (
        SELECT 1 FROM thesis_concepts tc JOIN concepts c ON c.id = tc.concept_id
        WHERE tc.thesis_id = t.id AND tc.review_state = 'verified'
          AND c.concept_type = ? AND lower(c.label) = lower(?)
      )`);
      parameters.push(kind, value.trim());
    }
  }
  const clause = where.join(' AND ');
  const total = (
    database
      .prepare(`SELECT count(DISTINCT t.id) AS count FROM thesis_fts JOIN theses t ON t.id = thesis_fts.thesis_id WHERE ${clause}`)
      .get(...parameters) as { count: number }
  ).count;
  const rows = database
    .prepare(
      `WITH matches AS (
         SELECT t.id,
                bm25(thesis_fts, ${FTS_WEIGHTS}) AS rawRank,
                snippet(thesis_fts, -1, '[hit]', '[/hit]', ' ... ', 28) AS excerpt,
                evidence_type AS evidenceType,
                evidence_id AS evidenceId,
                matched_field AS matchedField,
                nullif(section_kind, '') AS sectionKind,
                CAST(nullif(page_start, '') AS INTEGER) AS pageStart,
                CAST(nullif(page_end, '') AS INTEGER) AS pageEnd
         FROM thesis_fts JOIN theses t ON t.id = thesis_fts.thesis_id
         WHERE ${clause}
       ), ranked AS (
         SELECT *, row_number() OVER (
           PARTITION BY id ORDER BY rawRank, evidenceType, evidenceId
         ) AS evidenceRank
         FROM matches
       )
       SELECT id, rawRank, excerpt, evidenceType, evidenceId, matchedField,
              sectionKind, pageStart, pageEnd
       FROM ranked WHERE evidenceRank = 1
       ORDER BY rawRank, id
       LIMIT ? OFFSET ?`,
    )
    .all(...parameters, limit, offset) as unknown as SearchRow[];
  const corpusRevision = getCorpusRevision(database);
  return {
    total,
    limit,
    offset,
    corpusRevision,
    items: rows.map((row) => {
      const evidenceRef = {
        type: row.evidenceType,
        id: row.evidenceId,
        matchedField: row.matchedField,
        section: row.sectionKind,
        pageStart: row.pageStart,
        pageEnd: row.pageEnd,
      };
      return {
        ...getThesisSummary(database, row.id),
        score: Number((-row.rawRank).toFixed(6)),
        scoreKind: 'relative_bm25_rank',
        excerpt: row.excerpt,
        evidenceRef,
        matchedTerms,
        matchedField: row.matchedField,
        corpusRevision,
        evidence: [{
          matchedField: row.matchedField,
          section: row.sectionKind,
          pageStart: row.pageStart,
          pageEnd: row.pageEnd,
        }],
      };
    }),
  };
}
