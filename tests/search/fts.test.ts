import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { bumpCorpusRevision, getRevisionState } from '../../src/server/audit.js';
import {
  plainTextFtsQuery,
  refreshFtsThesis,
  repairFts,
  searchVerified,
} from '../../src/server/search/fts.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

function insertThesis(
  database: DatabaseSync,
  input: { id: string; title: string; status: 'verified' | 'draft' | 'archived' },
): void {
  const now = '2026-08-20T00:00:00.000Z';
  database
    .prepare(
      `INSERT INTO theses(
        id, title, year, program, status, review_state, corpus_kind, revision, created_at, updated_at,
        verified_at, archived_at
      ) VALUES (?, ?, 2025, 'BS Computer Science', ?, ?, 'synthetic', 1, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.title,
      input.status,
      input.status === 'verified' ? 'verified' : 'needs_review',
      now,
      now,
      input.status === 'verified' ? now : null,
      input.status === 'archived' ? now : null,
    );
  if (input.status === 'verified') {
    database
      .prepare(
        `INSERT INTO metadata_evidence(
          id, thesis_id, field_name, value_text, provenance, source_page_number,
          review_state, created_at, updated_at
        ) VALUES (?, ?, 'title', ?, 'manual', NULL, 'verified', ?, ?)`,
      )
      .run(`evidence-${input.id}-title`, input.id, input.title, now, now);
  }
}

function insertSection(
  database: DatabaseSync,
  input: { id: string; thesisId: string; content: string; reviewState: 'verified' | 'needs_review' },
): void {
  const now = '2026-08-20T00:00:00.000Z';
  database
    .prepare(
      `INSERT INTO research_sections(
        id, thesis_id, kind, content, provenance, source_page_start, source_page_end,
        review_state, created_at, updated_at, verified_at
      ) VALUES (?, ?, 'abstract', ?, 'manual', 1, 1, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.thesisId,
      input.content,
      input.reviewState,
      now,
      now,
      input.reviewState === 'verified' ? now : null,
    );
}

function insertSourcePages(database: DatabaseSync, thesisId: string): void {
  const now = '2026-08-20T00:00:00.000Z';
  database
    .prepare(
      `INSERT INTO source_files(
        id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes, sha256,
        permission_attested, extraction_state, imported_at
      ) VALUES (?, ?, ?, ?, 'application/pdf', 100, ?, 1, 'searchable', ?)`,
    )
    .run(`source-${thesisId}`, thesisId, `${thesisId}.pdf`, `theses/${thesisId}.pdf`, thesisId.padEnd(64, '0'), now);
  const insertPage = database.prepare(
    `INSERT INTO source_pages(
      id, source_file_id, thesis_id, page_number, extracted_text, review_state, verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insertPage.run(`page-${thesisId}-1`, `source-${thesisId}`, thesisId, 1, 'approvedpageword source evidence', 'verified', now);
  insertPage.run(`page-${thesisId}-2`, `source-${thesisId}`, thesisId, 2, 'unapprovedpageword hidden draft', 'needs_review', null);
}

describe('verified-only FTS5 index', () => {
  it('indexes verified structured/page evidence and excludes every unverified or archived boundary', () => {
    const pacs = createTestPacs();
    const database = pacs.databases.operational;
    insertThesis(database, { id: 'visible', title: 'Verified source record', status: 'verified' });
    insertThesis(database, { id: 'pending', title: 'Pending secret-title word', status: 'draft' });
    insertThesis(database, { id: 'archived', title: 'Archived secret-title word', status: 'archived' });
    insertSection(database, {
      id: 'verified-section',
      thesisId: 'visible',
      content: 'visiblephrase traceable evidence',
      reviewState: 'verified',
    });
    insertSection(database, {
      id: 'draft-section',
      thesisId: 'visible',
      content: 'hiddenphrase must not enter search',
      reviewState: 'needs_review',
    });
    insertSection(database, {
      id: 'pending-section',
      thesisId: 'pending',
      content: 'visiblephrase even verified-looking content is ineligible',
      reviewState: 'verified',
    });
    insertSourcePages(database, 'visible');
    database
      .prepare('INSERT INTO keywords(id, label, normalized_label) VALUES (?, ?, ?)')
      .run('keyword-visible', 'Precision evaluation', 'precision evaluation');
    database
      .prepare(
        `INSERT INTO thesis_keywords(thesis_id, keyword_id, provenance, review_state)
         VALUES ('visible', 'keyword-visible', 'manual', 'verified')`,
      )
      .run();
    bumpCorpusRevision(database);

    expect(repairFts(database)).toEqual({ indexed: 1, sourceRevision: 1 });
    expect(repairFts(database)).toEqual({ indexed: 1, sourceRevision: 1 });
    expect(getRevisionState(database)).toMatchObject({ sourceRevision: 1, ftsRevision: 1 });

    const structured = searchVerified(database, {
      query: 'visiblephrase',
      corpusKind: 'synthetic',
    });
    expect(structured.total).toBe(1);
    expect(structured.items.map((item) => item.id)).toEqual(['visible']);
    expect(structured.items[0]?.evidence).toEqual([
      { matchedField: 'abstract', section: 'abstract', pageStart: 1, pageEnd: 1 },
    ]);
    expect(structured.items[0]?.evidenceRef).toMatchObject({
      type: 'section',
      id: 'verified-section',
      section: 'abstract',
      pageStart: 1,
    });
    expect(structured.items[0]?.matchedTerms).toEqual(['visiblephrase']);

    const keywordOnly = searchVerified(database, {
      query: 'precision evaluation',
      corpusKind: 'synthetic',
    });
    expect(keywordOnly.items[0]?.evidenceRef).toMatchObject({
      type: 'keyword',
      id: 'keyword:keyword-visible',
    });
    expect(keywordOnly.items[0]?.matchedField).toBe('keyword');

    const phrase = searchVerified(database, {
      query: '"traceable evidence"',
      corpusKind: 'synthetic',
    });
    expect(phrase.items[0]?.evidenceRef.id).toBe('verified-section');

    expect(
      searchVerified(database, { query: 'hiddenphrase', corpusKind: 'synthetic' }),
    ).toMatchObject({ total: 0, items: [] });
    expect(
      searchVerified(database, { query: 'unapprovedpageword', corpusKind: 'synthetic' }),
    ).toMatchObject({ total: 0, items: [] });
    expect(
      searchVerified(database, { query: 'approvedpageword', corpusKind: 'synthetic' }).items.map(
        (item) => item.id,
      ),
    ).toEqual(['visible']);
    expect(
      searchVerified(database, { query: 'secret-title', corpusKind: 'synthetic' }),
    ).toMatchObject({ total: 0, items: [] });
  });

  it('removes a row immediately when its thesis becomes ineligible', () => {
    const pacs = createTestPacs();
    const database = pacs.databases.operational;
    insertThesis(database, { id: 'changing', title: 'Transient searchword', status: 'verified' });
    refreshFtsThesis(database, 'changing');
    expect(
      searchVerified(database, { query: 'searchword', corpusKind: 'synthetic' }).total,
    ).toBe(1);

    database
      .prepare("UPDATE theses SET status = 'draft', review_state = 'needs_review' WHERE id = 'changing'")
      .run();
    refreshFtsThesis(database, 'changing');
    expect(
      searchVerified(database, { query: 'searchword', corpusKind: 'synthetic' }).total,
    ).toBe(0);
  });

  it('turns plain text into an AND-only quoted FTS expression', () => {
    expect(plainTextFtsQuery('alpha OR beta* "gamma"')).toBe(
      '"alpha" AND "OR" AND "beta" AND "gamma"',
    );
    expect(() => plainTextFtsQuery('***')).toThrow(/searchable word/i);
  });
});
