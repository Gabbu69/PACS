import type { DatabaseSync } from 'node:sqlite';
import type { SearchHit } from '../../shared/domain.js';
import { CORPUS_KINDS, type CorpusKind } from '../../shared/domain.js';
import { getCorpusRevision, markDerivedRevision } from '../audit.js';
import { AppError } from '../errors.js';
import { getThesisSummary } from '../theses.js';

interface FtsSourceRow {
  id: string;
  title: string | null;
  topic: string | null;
  research_method: string | null;
  technologies: string | null;
  status: string;
  review_state: string;
}

function aggregateSections(database: DatabaseSync, thesisId: string, kind: string): string {
  return (
    database
      .prepare(
        `SELECT coalesce(group_concat(content, char(10)), '') AS content
         FROM research_sections
         WHERE thesis_id = ? AND kind = ? AND review_state = 'verified'`,
      )
      .get(thesisId, kind) as { content: string }
  ).content;
}

export function removeFromFts(database: DatabaseSync, thesisId: string): void {
  database.prepare('DELETE FROM thesis_fts WHERE thesis_id = ?').run(thesisId);
}

export function refreshFtsThesis(database: DatabaseSync, thesisId: string): void {
  removeFromFts(database, thesisId);
  const thesis = database
    .prepare(
      `SELECT id,
              CASE WHEN EXISTS (
                SELECT 1 FROM metadata_evidence me
                WHERE me.thesis_id = theses.id AND me.field_name = 'title' AND me.review_state = 'verified'
              ) THEN title ELSE '' END AS title,
              CASE WHEN EXISTS (
                SELECT 1 FROM metadata_evidence me
                WHERE me.thesis_id = theses.id AND me.field_name = 'topic' AND me.review_state = 'verified'
              ) THEN topic ELSE '' END AS topic,
              CASE WHEN EXISTS (
                SELECT 1 FROM metadata_evidence me
                WHERE me.thesis_id = theses.id AND me.field_name = 'research_method' AND me.review_state = 'verified'
              ) THEN research_method ELSE '' END AS research_method,
              CASE WHEN EXISTS (
                SELECT 1 FROM metadata_evidence me
                WHERE me.thesis_id = theses.id AND me.field_name = 'technologies' AND me.review_state = 'verified'
              ) THEN technologies ELSE '' END AS technologies,
              status, review_state
       FROM theses WHERE id = ?`,
    )
    .get(thesisId) as FtsSourceRow | undefined;
  if (!thesis || thesis.status !== 'verified' || thesis.review_state !== 'verified') return;

  const keywords = (
    database
      .prepare(
        `SELECT coalesce(group_concat(k.label, ' '), '') AS labels
         FROM thesis_keywords tk JOIN keywords k ON k.id = tk.keyword_id
         WHERE tk.thesis_id = ? AND tk.review_state = 'verified'`,
      )
      .get(thesisId) as { labels: string }
  ).labels;
  const approvedPages = (
    database
      .prepare(
        `SELECT coalesce(group_concat(extracted_text, char(10)), '') AS content
         FROM source_pages WHERE thesis_id = ? AND review_state = 'verified'`,
      )
      .get(thesisId) as { content: string }
  ).content;

  database
    .prepare(
      `INSERT INTO thesis_fts(
        thesis_id, title, abstract, keywords, research_problem, objectives, methodology,
        limitations, recommendations, topic, method, technologies, approved_pages
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      thesis.id,
      thesis.title ?? '',
      aggregateSections(database, thesisId, 'abstract'),
      keywords,
      aggregateSections(database, thesisId, 'research_problem'),
      aggregateSections(database, thesisId, 'objectives'),
      aggregateSections(database, thesisId, 'methodology'),
      aggregateSections(database, thesisId, 'limitations'),
      aggregateSections(database, thesisId, 'recommendations'),
      thesis.topic ?? '',
      thesis.research_method ?? '',
      thesis.technologies ?? '',
      approvedPages,
    );
}

export function repairFts(database: DatabaseSync): { indexed: number; sourceRevision: number } {
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec('DELETE FROM thesis_fts');
    const rows = database
      .prepare("SELECT id FROM theses WHERE status = 'verified' AND review_state = 'verified' ORDER BY id")
      .all() as Array<{ id: string }>;
    for (const row of rows) refreshFtsThesis(database, row.id);
    const sourceRevision = getCorpusRevision(database);
    markDerivedRevision(database, 'fts_revision', sourceRevision);
    database.exec('COMMIT');
    return { indexed: rows.length, sourceRevision };
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function plainTextFtsQuery(input: string): string {
  const normalized = input.normalize('NFKC');
  const terms: string[] = [];
  const matcher = /"([^"]+)"|([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu;
  for (const match of normalized.matchAll(matcher)) {
    const raw = match[1] ?? match[2] ?? '';
    const safeWords = raw.match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? [];
    if (safeWords.length) terms.push(safeWords.join(' '));
    if (terms.length >= 20) break;
  }
  if (terms.length === 0) throw new AppError(400, 'SEARCH_QUERY_REQUIRED', 'Enter at least one searchable word.', { field: 'q' });
  return terms.map((term) => `"${term.replaceAll('"', '""')}"`).join(' AND ');
}

function matchingEvidence(database: DatabaseSync, thesisId: string, term: string): SearchHit['evidence'] {
  const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const sections = database
      .prepare(
        `SELECT kind AS matchedField, kind AS section,
                source_page_start AS pageStart, source_page_end AS pageEnd
         FROM research_sections
         WHERE thesis_id = ? AND review_state = 'verified'
           AND lower(content) LIKE lower(?) ESCAPE '\\'
         ORDER BY kind LIMIT 3`,
      )
      .all(thesisId, pattern) as unknown as SearchHit['evidence'];
  const pages = database
    .prepare(
      `SELECT 'approved_page_text' AS matchedField, NULL AS section,
              page_number AS pageStart, page_number AS pageEnd
       FROM source_pages
       WHERE thesis_id = ? AND review_state = 'verified'
         AND lower(extracted_text) LIKE lower(?) ESCAPE '\\'
       ORDER BY page_number LIMIT 3`,
    )
    .all(thesisId, pattern) as unknown as SearchHit['evidence'];
  const metadata = database
    .prepare(
      `SELECT field_name AS matchedField, NULL AS section,
              source_page_number AS pageStart, source_page_number AS pageEnd
       FROM metadata_evidence
       WHERE thesis_id = ? AND review_state = 'verified'
         AND lower(coalesce(value_text, '')) LIKE lower(?) ESCAPE '\\'
       ORDER BY field_name LIMIT 3`,
    )
    .all(thesisId, pattern) as unknown as SearchHit['evidence'];
  return [...sections, ...pages, ...metadata].slice(0, 5);
}

export interface SearchOptions {
  query: string;
  year?: number;
  corpusKind?: CorpusKind;
  topic?: string;
  method?: string;
  limit?: number;
  offset?: number;
}

export function searchVerified(database: DatabaseSync, options: SearchOptions): {
  items: SearchHit[];
  total: number;
} {
  const corpusKind = options.corpusKind ?? 'real';
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  const ftsQuery = plainTextFtsQuery(options.query);
  const limit = Math.min(100, Math.max(1, Math.trunc(options.limit ?? 20)));
  const offset = Math.max(0, Math.trunc(options.offset ?? 0));
  const where = ["t.status = 'verified'", "t.review_state = 'verified'", 't.corpus_kind = ?', 'thesis_fts MATCH ?'];
  const parameters: Array<string | number> = [corpusKind, ftsQuery];
  if (options.year !== undefined) {
    where.push('t.year = ?');
    parameters.push(options.year);
  }
  if (options.topic?.trim()) {
    where.push("lower(coalesce(t.topic, '')) LIKE lower(?) ESCAPE '\\'");
    parameters.push(`%${options.topic.trim().replace(/[\\%_]/g, '\\$&')}%`);
  }
  if (options.method?.trim()) {
    where.push("lower(coalesce(t.research_method, '')) LIKE lower(?) ESCAPE '\\'");
    parameters.push(`%${options.method.trim().replace(/[\\%_]/g, '\\$&')}%`);
  }
  const clause = where.join(' AND ');
  const total = (
    database
      .prepare(`SELECT count(*) AS count FROM thesis_fts JOIN theses t ON t.id = thesis_fts.thesis_id WHERE ${clause}`)
      .get(...parameters) as { count: number }
  ).count;
  const rows = database
    .prepare(
      `SELECT t.id, -bm25(thesis_fts, 0, 5, 2, 4, 2, 2, 2, 2, 2, 4, 4, 4, 1) AS score,
              snippet(thesis_fts, -1, '[hit]', '[/hit]', ' ... ', 24) AS excerpt
       FROM thesis_fts JOIN theses t ON t.id = thesis_fts.thesis_id
       WHERE ${clause}
       ORDER BY bm25(thesis_fts, 0, 5, 2, 4, 2, 2, 2, 2, 2, 4, 4, 4, 1), t.title, t.id
       LIMIT ? OFFSET ?`,
    )
    .all(...parameters, limit, offset) as Array<{ id: string; score: number; excerpt: string }>;
  const firstTerm = options.query.match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/u)?.[0] ?? '';
  return {
    total,
    items: rows.map((row) => ({
      ...getThesisSummary(database, row.id),
      score: Number(row.score.toFixed(6)),
      scoreKind: 'relative_bm25_rank',
      excerpt: row.excerpt,
      evidence: matchingEvidence(database, row.id, firstTerm),
    })),
  };
}
