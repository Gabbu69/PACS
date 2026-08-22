import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ReviewWorkspace,
  SectionReviewInput,
  ThesisListQuery,
  ThesisReviewPatch,
  VerifyThesisInput,
} from '../shared/api.js';
import {
  CORPUS_KINDS,
  REVIEW_STATES,
  SECTION_KINDS,
  THESIS_STATUSES,
  type Author,
  type CorpusKind,
  type ResearchSection,
  type SourceFile,
  type SourcePage,
  type ThesisDetail,
  type ThesisStatus,
  type ThesisSummary,
} from '../shared/domain.js';
import { bumpCorpusRevision, getCorpusRevision, markDerivedRevision, writeAuditEvent } from './audit.js';
import { withTransaction } from './db/index.js';
import { AppError, assertFound } from './errors.js';

interface ThesisRow {
  id: string;
  title: string | null;
  year: number | null;
  program: string | null;
  academic_unit: string | null;
  topic: string | null;
  research_method: string | null;
  technologies: string | null;
  abstract: string | null;
  research_problem: string | null;
  objectives: string | null;
  methodology: string | null;
  findings: string | null;
  limitations: string | null;
  recommendations: string | null;
  status: ThesisStatus;
  review_state: ThesisSummary['reviewState'];
  corpus_kind: CorpusKind;
  revision: number;
  created_at: string;
  updated_at: string;
  verified_at: string | null;
  archived_at: string | null;
}

interface SourceFileRow {
  id: string;
  original_name: string;
  mime_type: 'application/pdf';
  size_bytes: number;
  page_count: number;
  sha256: string;
  permission_attested: number;
  extraction_state: SourceFile['extractionState'];
  extraction_error: string | null;
  imported_at: string;
}

const METADATA_COLUMNS = {
  title: 'title',
  year: 'year',
  program: 'program',
  academicUnit: 'academic_unit',
  topic: 'topic',
  researchMethod: 'research_method',
  technologies: 'technologies',
  abstract: 'abstract',
  researchProblem: 'research_problem',
  objectives: 'objectives',
  methodology: 'methodology',
  findings: 'findings',
  limitations: 'limitations',
  recommendations: 'recommendations',
  corpusKind: 'corpus_kind',
} as const;

const SECTION_FIELD_KIND = {
  abstract: 'abstract',
  researchProblem: 'research_problem',
  objectives: 'objectives',
  methodology: 'methodology',
  findings: 'findings',
  limitations: 'limitations',
  recommendations: 'recommendations',
} as const;

function cleanOptionalString(value: unknown, field: string, maximum = 100_000): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new AppError(400, 'INVALID_FIELD', `${field} must be text.`, { field });
  const cleaned = value.replaceAll('\u0000', '').trim();
  if (cleaned.length > maximum) {
    throw new AppError(413, 'FIELD_TOO_LARGE', `${field} exceeds ${maximum} characters.`, { field });
  }
  return cleaned || null;
}

export function normalizeLabel(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

function getAuthorRows(database: DatabaseSync, thesisId: string): Author[] {
  return (
    database
      .prepare(
        `SELECT a.id, a.display_name AS displayName, ta.author_order AS "order"
         FROM thesis_authors ta JOIN authors a ON a.id = ta.author_id
         WHERE ta.thesis_id = ? ORDER BY ta.author_order`,
      )
      .all(thesisId) as unknown as Author[]
  );
}

function getKeywordLabels(database: DatabaseSync, thesisId: string): string[] {
  return (
    database
      .prepare(
        `SELECT k.label FROM thesis_keywords tk JOIN keywords k ON k.id = tk.keyword_id
         WHERE tk.thesis_id = ? ORDER BY k.normalized_label`,
      )
      .all(thesisId) as Array<{ label: string }>
  ).map((row) => row.label);
}

function mapSummary(database: DatabaseSync, row: ThesisRow): ThesisSummary {
  const authors = getAuthorRows(database, row.id);
  return {
    id: row.id,
    title: row.title,
    year: row.year,
    program: row.program,
    academicUnit: row.academic_unit,
    topic: row.topic,
    researchMethod: row.research_method,
    technologies: row.technologies,
    status: row.status,
    reviewState: row.review_state,
    corpusKind: row.corpus_kind,
    revision: row.revision,
    authorNames: authors.map((author) => author.displayName),
    keywords: getKeywordLabels(database, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    verifiedAt: row.verified_at,
    archivedAt: row.archived_at,
  };
}

function sectionRows(database: DatabaseSync, thesisId: string): ResearchSection[] {
  const rows = database
    .prepare(
      `SELECT id, kind, content, provenance, source_page_start, source_page_end,
              review_state, updated_at
       FROM research_sections WHERE thesis_id = ? ORDER BY kind, created_at`,
    )
    .all(thesisId) as Array<{
    id: string;
    kind: ResearchSection['kind'];
    content: string;
    provenance: ResearchSection['provenance'];
    source_page_start: number | null;
    source_page_end: number | null;
    review_state: ResearchSection['reviewState'];
    updated_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    content: row.content,
    provenance: row.provenance,
    sourcePageStart: row.source_page_start,
    sourcePageEnd: row.source_page_end,
    reviewState: row.review_state,
    updatedAt: row.updated_at,
  }));
}

function sourceFile(database: DatabaseSync, thesisId: string): SourceFile | null {
  const row = database
    .prepare(
      `SELECT id, original_name, mime_type, size_bytes, sha256, permission_attested,
              extraction_state, extraction_error, imported_at,
              (SELECT COUNT(*) FROM source_pages WHERE source_file_id = source_files.id) AS page_count
       FROM source_files WHERE thesis_id = ?`,
    )
    .get(thesisId) as SourceFileRow | undefined;
  return row
    ? {
        id: row.id,
        originalName: row.original_name,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        pageCount: row.page_count,
        sha256: row.sha256,
        permissionAttested: row.permission_attested === 1,
        extractionState: row.extraction_state,
        extractionError: row.extraction_error,
        importedAt: row.imported_at,
      }
    : null;
}

export function getThesisRow(database: DatabaseSync, thesisId: string): ThesisRow | undefined {
  return database.prepare('SELECT * FROM theses WHERE id = ?').get(thesisId) as ThesisRow | undefined;
}

export function getThesisSummary(database: DatabaseSync, thesisId: string): ThesisSummary {
  return mapSummary(database, assertFound(getThesisRow(database, thesisId), 'Thesis not found.'));
}

export function getThesisDetail(database: DatabaseSync, thesisId: string): ThesisDetail {
  const row = assertFound(getThesisRow(database, thesisId), 'Thesis not found.');
  return {
    ...mapSummary(database, row),
    abstract: row.abstract,
    researchProblem: row.research_problem,
    objectives: row.objectives,
    methodology: row.methodology,
    findings: row.findings,
    limitations: row.limitations,
    recommendations: row.recommendations,
    authors: getAuthorRows(database, thesisId),
    sections: sectionRows(database, thesisId),
    sourceFile: sourceFile(database, thesisId),
  };
}

export function listTheses(
  database: DatabaseSync,
  query: ThesisListQuery = {},
): { items: ThesisSummary[]; total: number; page: number; pageSize: number } {
  const requestedPageSize = query.pageSize ?? query.limit ?? 20;
  const pageSize = Math.min(100, Math.max(1, Math.trunc(requestedPageSize)));
  const page = query.offset !== undefined
    ? Math.floor(Math.max(0, query.offset) / pageSize) + 1
    : Math.max(1, Math.trunc(query.page ?? 1));
  const where: string[] = [];
  const parameters: Array<string | number> = [];

  if (query.status) {
    if (!THESIS_STATUSES.includes(query.status)) throw new AppError(400, 'INVALID_STATUS', 'Unknown thesis status.');
    where.push('status = ?');
    parameters.push(query.status);
  } else {
    where.push("status <> 'archived'");
  }
  if (query.reviewState) {
    if (!REVIEW_STATES.includes(query.reviewState)) throw new AppError(400, 'INVALID_REVIEW_STATE', 'Unknown review state.');
    where.push('review_state = ?');
    parameters.push(query.reviewState);
  }
  const corpusKind = query.corpusKind ?? 'real';
  if (corpusKind !== 'all') {
    if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Unknown corpus kind.');
    where.push('corpus_kind = ?');
    parameters.push(corpusKind);
  }
  if (query.year !== undefined) {
    where.push('year = ?');
    parameters.push(query.year);
  }
  if (query.program?.trim()) {
    where.push(`lower(coalesce(program, '')) LIKE lower(?) ESCAPE '\\'`);
    parameters.push(`%${query.program.trim().replace(/[\\%_]/g, '\\$&')}%`);
  }
  for (const [kind, value] of [
    ['topic', query.topic],
    ['method', query.method],
    ['technology', query.technology],
  ] as const) {
    if (value?.trim()) {
      where.push(`EXISTS (
        SELECT 1 FROM thesis_concepts tc JOIN concepts c ON c.id = tc.concept_id
        WHERE tc.thesis_id = theses.id AND tc.review_state = 'verified'
          AND c.concept_type = ? AND lower(c.label) = lower(?)
      )`);
      parameters.push(kind, value.trim());
    }
  }
  if (query.query?.trim()) {
    where.push(`(
      lower(coalesce(title, '')) LIKE lower(?) ESCAPE '\\' OR
      lower(coalesce(topic, '')) LIKE lower(?) ESCAPE '\\' OR
      lower(coalesce(program, '')) LIKE lower(?) ESCAPE '\\'
    )`);
    const term = `%${query.query.trim().replace(/[\\%_]/g, '\\$&')}%`;
    parameters.push(term, term, term);
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (
    database.prepare(`SELECT count(*) AS count FROM theses ${clause}`).get(...parameters) as { count: number }
  ).count;
  const rows = database
    .prepare(`SELECT * FROM theses ${clause} ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`)
    .all(...parameters, pageSize, (page - 1) * pageSize) as unknown as ThesisRow[];
  return { items: rows.map((row) => mapSummary(database, row)), total, page, pageSize };
}

function pageRows(database: DatabaseSync, thesisId: string): SourcePage[] {
  const rows = database
    .prepare(
      `SELECT id, page_number, extracted_text, review_state
       FROM source_pages WHERE thesis_id = ? ORDER BY page_number`,
    )
    .all(thesisId) as Array<{
    id: string;
    page_number: number;
    extracted_text: string;
    review_state: SourcePage['reviewState'];
  }>;
  return rows.map((row) => ({
    id: row.id,
    pageNumber: row.page_number,
    extractedText: row.extracted_text,
    reviewState: row.review_state,
  }));
}

export function getReviewWorkspace(database: DatabaseSync, thesisId: string): ReviewWorkspace {
  const thesis = getThesisDetail(database, thesisId);
  const verificationHistory = database
    .prepare(
      `SELECT id, action, thesis_revision AS thesisRevision, reviewer, note, created_at AS createdAt
       FROM verification_events WHERE thesis_id = ? ORDER BY created_at DESC`,
    )
    .all(thesisId) as ReviewWorkspace['verificationHistory'];
  return { thesis, pages: pageRows(database, thesisId), verificationHistory };
}

function replaceAuthors(database: DatabaseSync, thesisId: string, names: string[]): void {
  database.prepare('DELETE FROM thesis_authors WHERE thesis_id = ?').run(thesisId);
  const seen = new Set<string>();
  let order = 0;
  for (const rawName of names) {
    const displayName = cleanOptionalString(rawName, 'authors', 300);
    if (!displayName) continue;
    const normalized = normalizeLabel(displayName);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    order += 1;
    const existing = database.prepare('SELECT id FROM authors WHERE normalized_name = ?').get(normalized) as
      | { id: string }
      | undefined;
    const authorId = existing?.id ?? randomUUID();
    if (!existing) {
      database
        .prepare('INSERT INTO authors(id, display_name, normalized_name) VALUES (?, ?, ?)')
        .run(authorId, displayName, normalized);
    }
    database
      .prepare(
        `INSERT INTO thesis_authors(
          thesis_id, author_id, author_order, provenance, review_state
        ) VALUES (?, ?, ?, 'manual', 'needs_review')`,
      )
      .run(thesisId, authorId, order);
  }
}

function replaceKeywords(database: DatabaseSync, thesisId: string, labels: string[]): void {
  database.prepare('DELETE FROM thesis_keywords WHERE thesis_id = ?').run(thesisId);
  const seen = new Set<string>();
  for (const rawLabel of labels) {
    const label = cleanOptionalString(rawLabel, 'keywords', 200);
    if (!label) continue;
    const normalized = normalizeLabel(label);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const existing = database.prepare('SELECT id FROM keywords WHERE normalized_label = ?').get(normalized) as
      | { id: string }
      | undefined;
    const keywordId = existing?.id ?? randomUUID();
    if (!existing) {
      database
        .prepare('INSERT INTO keywords(id, label, normalized_label) VALUES (?, ?, ?)')
        .run(keywordId, label, normalized);
    }
    database
      .prepare(
        `INSERT INTO thesis_keywords(
          thesis_id, keyword_id, provenance, review_state
        ) VALUES (?, ?, 'manual', 'needs_review')`,
      )
      .run(thesisId, keywordId);
  }
}

function replaceConceptType(
  database: DatabaseSync,
  thesisId: string,
  conceptType: 'topic' | 'method' | 'technology',
  labels: string[],
): void {
  database
    .prepare(
      `DELETE FROM thesis_concepts
       WHERE thesis_id = ? AND concept_id IN (SELECT id FROM concepts WHERE concept_type = ?)`,
    )
    .run(thesisId, conceptType);
  for (const rawLabel of labels) {
    const label = cleanOptionalString(rawLabel, conceptType, 1000);
    if (!label) continue;
    const normalized = normalizeLabel(label);
    const existing = database
      .prepare('SELECT id FROM concepts WHERE concept_type = ? AND normalized_label = ?')
      .get(conceptType, normalized) as { id: string } | undefined;
    const conceptId = existing?.id ?? randomUUID();
    if (!existing) {
      database
        .prepare('INSERT INTO concepts(id, label, normalized_label, concept_type) VALUES (?, ?, ?, ?)')
        .run(conceptId, label, normalized, conceptType);
    }
    database
      .prepare(
        `INSERT INTO thesis_concepts(
          thesis_id, concept_id, provenance, review_state
        ) VALUES (?, ?, 'manual', 'needs_review')`,
      )
      .run(thesisId, conceptId);
  }
}

function upsertSection(
  database: DatabaseSync,
  thesisId: string,
  input: SectionReviewInput,
): void {
  if (!SECTION_KINDS.includes(input.kind)) throw new AppError(400, 'INVALID_SECTION', 'Unknown section kind.');
  const content = cleanOptionalString(input.content, 'sections.content');
  if (!content) throw new AppError(400, 'INVALID_SECTION', 'Section content cannot be empty.');
  const now = new Date().toISOString();
  if (input.id) {
    const owner = database.prepare('SELECT thesis_id FROM research_sections WHERE id = ?').get(input.id) as
      | { thesis_id: string }
      | undefined;
    if (!owner || owner.thesis_id !== thesisId) throw new AppError(404, 'SECTION_NOT_FOUND', 'Section not found.');
    database
      .prepare(
        `UPDATE research_sections
         SET kind = ?, content = ?, provenance = ?, source_page_start = ?, source_page_end = ?,
             review_state = 'needs_review', verified_at = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.kind,
        content,
        input.provenance ?? 'manual',
        input.sourcePageStart ?? null,
        input.sourcePageEnd ?? null,
        now,
        input.id,
      );
    return;
  }
  database
    .prepare(
      `INSERT INTO research_sections(
        id, thesis_id, kind, content, provenance, source_page_start, source_page_end,
        review_state, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'needs_review', ?, ?)`,
    )
    .run(
      randomUUID(),
      thesisId,
      input.kind,
      content,
      input.provenance ?? 'manual',
      input.sourcePageStart ?? null,
      input.sourcePageEnd ?? null,
      now,
      now,
    );
}

function upsertMetadataSection(
  database: DatabaseSync,
  thesisId: string,
  kind: ResearchSection['kind'],
  content: string | null,
): void {
  const existing = database
    .prepare('SELECT id FROM research_sections WHERE thesis_id = ? AND kind = ? ORDER BY created_at LIMIT 1')
    .get(thesisId, kind) as { id: string } | undefined;
  if (!content) {
    if (existing) database.prepare('DELETE FROM research_sections WHERE id = ?').run(existing.id);
    return;
  }
  upsertSection(database, thesisId, { id: existing?.id, kind, content, provenance: 'manual' });
}

function insertRevision(database: DatabaseSync, thesisId: string, reason: string): void {
  const thesis = getThesisDetail(database, thesisId);
  database
    .prepare(
      `INSERT INTO thesis_revisions(
        id, thesis_id, thesis_revision, reason, snapshot_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(randomUUID(), thesisId, thesis.revision, reason, JSON.stringify(thesis), new Date().toISOString());
}

export function recordInitialRevision(database: DatabaseSync, thesisId: string): void {
  insertRevision(database, thesisId, 'imported');
}

export function updateThesisReview(
  database: DatabaseSync,
  thesisId: string,
  patch: ThesisReviewPatch,
): ThesisDetail {
  const before = getThesisDetail(database, thesisId);
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== before.revision) {
    throw new AppError(409, 'REVISION_CONFLICT', 'The thesis changed after this review was opened.', {
      field: 'expectedRevision',
    });
  }
  if (patch.year !== undefined && patch.year !== null && (!Number.isInteger(patch.year) || patch.year < 1900 || patch.year > 2100)) {
    throw new AppError(400, 'INVALID_YEAR', 'Year must be between 1900 and 2100.', { field: 'year' });
  }
  if (patch.corpusKind !== undefined && !CORPUS_KINDS.includes(patch.corpusKind)) {
    throw new AppError(400, 'INVALID_CORPUS', 'Unknown corpus kind.', { field: 'corpusKind' });
  }

  withTransaction(database, () => {
    const assignments: string[] = [];
    const values: Array<string | number | null> = [];
    const evidence: Array<{ field: string; value: string | null }> = [];
    for (const [apiField, column] of Object.entries(METADATA_COLUMNS)) {
      if (!(apiField in patch)) continue;
      const rawValue = patch[apiField as keyof ThesisReviewPatch];
      const value = apiField === 'year' || apiField === 'corpusKind'
        ? (rawValue as number | string | null)
        : cleanOptionalString(rawValue, apiField, apiField === 'title' ? 1000 : 100_000);
      assignments.push(`${column} = ?`);
      values.push(value ?? null);
      if (column !== 'corpus_kind') evidence.push({ field: column, value: value === null || value === undefined ? null : String(value) });
    }

    const now = new Date().toISOString();
    assignments.push(
      "status = 'draft'",
      "review_state = 'needs_review'",
      'verified_at = NULL',
      'archived_at = NULL',
      'revision = revision + 1',
      'updated_at = ?',
    );
    values.push(now, thesisId);
    database.prepare(`UPDATE theses SET ${assignments.join(', ')} WHERE id = ?`).run(...values);

    for (const item of evidence) {
      database
        .prepare(
          `INSERT INTO metadata_evidence(
            id, thesis_id, field_name, value_text, provenance, source_page_number,
            review_state, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'manual', NULL, ?, ?, ?)
          ON CONFLICT(thesis_id, field_name) DO UPDATE SET
            value_text = excluded.value_text,
            provenance = 'manual',
            source_page_number = NULL,
            review_state = excluded.review_state,
            updated_at = excluded.updated_at`,
        )
        .run(
          randomUUID(),
          thesisId,
          item.field,
          item.value,
          item.value === null ? 'unavailable' : 'needs_review',
          now,
          now,
        );
    }

    if (patch.authors) replaceAuthors(database, thesisId, patch.authors);
    if (patch.keywords) replaceKeywords(database, thesisId, patch.keywords);
    if (patch.topic !== undefined) replaceConceptType(database, thesisId, 'topic', patch.topic ? [patch.topic] : []);
    if (patch.researchMethod !== undefined) {
      replaceConceptType(database, thesisId, 'method', patch.researchMethod ? [patch.researchMethod] : []);
    }
    if (patch.technologies !== undefined) {
      replaceConceptType(
        database,
        thesisId,
        'technology',
        patch.technologies?.split(/[;,]/).map((value) => value.trim()).filter(Boolean) ?? [],
      );
    }
    for (const [field, kind] of Object.entries(SECTION_FIELD_KIND)) {
      if (field in patch) {
        upsertMetadataSection(
          database,
          thesisId,
          kind,
          cleanOptionalString(patch[field as keyof ThesisReviewPatch], field),
        );
      }
    }
    for (const section of patch.sections ?? []) upsertSection(database, thesisId, section);
    for (const pageReview of patch.pageReviews ?? []) {
      if (!Number.isInteger(pageReview.pageNumber) || pageReview.pageNumber < 1 || !REVIEW_STATES.includes(pageReview.reviewState)) {
        throw new AppError(400, 'INVALID_PAGE_REVIEW', 'Invalid page review value.');
      }
      const result = database
        .prepare(
          `UPDATE source_pages SET review_state = ?, verified_at = ?
           WHERE thesis_id = ? AND page_number = ?`,
        )
        .run(
          pageReview.reviewState,
          pageReview.reviewState === 'verified' ? now : null,
          thesisId,
          pageReview.pageNumber,
        );
      if (result.changes === 0) throw new AppError(404, 'PAGE_NOT_FOUND', `Page ${pageReview.pageNumber} not found.`);
    }

    database.prepare('DELETE FROM thesis_fts WHERE thesis_id = ?').run(thesisId);
    const revision = bumpCorpusRevision(database);
    if (before.status === 'verified') {
      database
        .prepare(
          `INSERT INTO verification_events(
            id, thesis_id, thesis_revision, action, reviewer, note, snapshot_json, created_at
          ) VALUES (?, ?, ?, 'verification_reset', NULL, ?, ?, ?)`,
        )
        .run(randomUUID(), thesisId, before.revision, patch.note ?? null, JSON.stringify(before), now);
    }
    insertRevision(database, thesisId, 'review_updated');
    writeAuditEvent(database, {
      eventType: 'thesis.review_updated',
      entityType: 'thesis',
      entityId: thesisId,
      corpusRevision: revision,
      details: { previousRevision: before.revision, note: patch.note ?? null },
    });
  });
  return getThesisDetail(database, thesisId);
}

export function verifyThesis(
  database: DatabaseSync,
  thesisId: string,
  input: VerifyThesisInput,
  refreshSearch: (database: DatabaseSync, thesisId: string) => void,
): ThesisDetail {
  const before = getThesisDetail(database, thesisId);
  if (input.expectedRevision !== undefined && input.expectedRevision !== before.revision) {
    throw new AppError(409, 'REVISION_CONFLICT', 'The thesis changed after this review was opened.');
  }
  if (!before.title?.trim()) throw new AppError(422, 'TITLE_REQUIRED', 'A reviewed title is required before verification.');
  if (!before.sourceFile?.permissionAttested) {
    throw new AppError(422, 'PERMISSION_REQUIRED', 'Permission attestation is required before verification.');
  }

  withTransaction(database, () => {
    const now = new Date().toISOString();
    if (input.sectionIds?.length) {
      for (const sectionId of new Set(input.sectionIds)) {
        const section = database
          .prepare(
            `SELECT source_page_start AS pageStart, source_page_end AS pageEnd
             FROM research_sections
             WHERE id = ? AND thesis_id = ? AND length(trim(content)) > 0`,
          )
          .get(sectionId, thesisId) as { pageStart: number | null; pageEnd: number | null } | undefined;
        if (!section) throw new AppError(404, 'SECTION_NOT_FOUND', 'A selected section was not found.');
        if (section.pageStart === null || section.pageEnd === null) {
          throw new AppError(
            422,
            'SECTION_PAGE_REQUIRED',
            'A structured section requires a source page or page range before verification.',
          );
        }
        const pageCount = before.sourceFile?.pageCount ?? 0;
        if (
          section.pageStart < 1 ||
          section.pageEnd < section.pageStart ||
          pageCount < 1 ||
          section.pageEnd > pageCount
        ) {
          throw new AppError(
            422,
            'SECTION_PAGE_INVALID',
            `The section page range must be within the source PDF's ${pageCount} pages.`,
          );
        }
        const result = database
          .prepare(
            `UPDATE research_sections SET review_state = 'verified', verified_at = ?, updated_at = ?
             WHERE id = ? AND thesis_id = ? AND length(trim(content)) > 0`,
          )
          .run(now, now, sectionId, thesisId);
        if (result.changes === 0) throw new AppError(409, 'SECTION_VERIFY_FAILED', 'The section could not be verified.');
      }
    }
    if (input.approvedPageNumbers?.length) {
      for (const pageNumber of new Set(input.approvedPageNumbers)) {
        const result = database
          .prepare(
            `UPDATE source_pages SET review_state = 'verified', verified_at = ?
             WHERE thesis_id = ? AND page_number = ? AND length(trim(extracted_text)) > 0`,
          )
          .run(now, thesisId, pageNumber);
        if (result.changes === 0) throw new AppError(404, 'PAGE_NOT_FOUND', `Searchable page ${pageNumber} was not found.`);
      }
    }
    database
      .prepare("UPDATE metadata_evidence SET review_state = 'verified', updated_at = ? WHERE thesis_id = ? AND review_state = 'needs_review'")
      .run(now, thesisId);
    database
      .prepare("UPDATE thesis_concepts SET review_state = 'verified' WHERE thesis_id = ? AND review_state = 'needs_review'")
      .run(thesisId);
    database
      .prepare("UPDATE thesis_authors SET review_state = 'verified' WHERE thesis_id = ? AND review_state IN ('unreviewed', 'needs_review')")
      .run(thesisId);
    database
      .prepare("UPDATE thesis_keywords SET review_state = 'verified' WHERE thesis_id = ? AND review_state IN ('unreviewed', 'needs_review')")
      .run(thesisId);
    const verifiedEvidence = (
      database
        .prepare(
          `SELECT
             (SELECT count(*) FROM research_sections WHERE thesis_id = ? AND review_state = 'verified') +
             (SELECT count(*) FROM source_pages WHERE thesis_id = ? AND review_state = 'verified') AS count`,
        )
        .get(thesisId, thesisId) as { count: number }
    ).count;
    if (verifiedEvidence === 0) {
      throw new AppError(
        422,
        'EVIDENCE_REQUIRED',
        'Verified source evidence is required; verify at least one structured section or extracted source page.',
      );
    }
    database
      .prepare(
        `UPDATE theses SET status = 'verified', review_state = 'verified', verified_at = ?, archived_at = NULL,
                           revision = revision + 1, updated_at = ? WHERE id = ?`,
      )
      .run(now, now, thesisId);
    const after = getThesisDetail(database, thesisId);
    database
      .prepare(
        `INSERT INTO verification_events(
          id, thesis_id, thesis_revision, action, reviewer, note, snapshot_json, created_at
        ) VALUES (?, ?, ?, 'verified', ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        thesisId,
        after.revision,
        cleanOptionalString(input.reviewer, 'reviewer', 300),
        cleanOptionalString(input.note, 'note', 2000),
        JSON.stringify(after),
        now,
      );
    insertRevision(database, thesisId, 'verified');
    const revision = bumpCorpusRevision(database);
    writeAuditEvent(database, {
      eventType: 'thesis.verified',
      entityType: 'thesis',
      entityId: thesisId,
      corpusRevision: revision,
      details: { thesisRevision: after.revision },
    });
    refreshSearch(database, thesisId);
    markDerivedRevision(database, 'fts_revision', revision);
  });
  return getThesisDetail(database, thesisId);
}

export function setThesisArchived(
  database: DatabaseSync,
  thesisId: string,
  archived: boolean,
  note?: string,
): ThesisDetail {
  const before = getThesisDetail(database, thesisId);
  if (archived && before.status === 'archived') return before;
  if (!archived && before.status !== 'archived') return before;
  withTransaction(database, () => {
    const now = new Date().toISOString();
    const nextStatus: ThesisStatus = archived ? 'archived' : 'draft';
    database
      .prepare(
        `UPDATE theses SET status = ?, review_state = ?, archived_at = ?, verified_at = NULL,
                           revision = revision + 1, updated_at = ? WHERE id = ?`,
      )
      .run(
        nextStatus,
        archived ? before.reviewState : 'needs_review',
        archived ? now : null,
        now,
        thesisId,
      );
    database.prepare('DELETE FROM thesis_fts WHERE thesis_id = ?').run(thesisId);
    const after = getThesisDetail(database, thesisId);
    database
      .prepare(
        `INSERT INTO verification_events(
          id, thesis_id, thesis_revision, action, reviewer, note, snapshot_json, created_at
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        thesisId,
        after.revision,
        archived ? 'archived' : 'unarchived',
        cleanOptionalString(note, 'note', 2000),
        JSON.stringify(after),
        now,
      );
    insertRevision(database, thesisId, archived ? 'archived' : 'unarchived');
    const revision = bumpCorpusRevision(database);
    writeAuditEvent(database, {
      eventType: archived ? 'thesis.archived' : 'thesis.unarchived',
      entityType: 'thesis',
      entityId: thesisId,
      corpusRevision: revision,
      details: { previousStatus: before.status },
    });
  });
  return getThesisDetail(database, thesisId);
}

export function currentCorpusRevision(database: DatabaseSync): number {
  return getCorpusRevision(database);
}
