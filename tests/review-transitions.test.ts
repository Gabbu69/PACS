import { describe, expect, it } from 'vitest';
import {
  getReviewWorkspace,
  getThesisDetail,
  recordInitialRevision,
  setThesisArchived,
  updateThesisReview,
  verifyThesis,
} from '../src/server/theses.js';
import { createTestPacs } from './helpers/temp-pacs.js';
import { refreshFtsThesis } from '../src/server/search/fts.js';

function seedReviewableThesis(
  database: ReturnType<typeof createTestPacs>['databases']['operational'],
  options: { permissionAttested?: boolean; withSection?: boolean } = {},
): { thesisId: string; sectionId: string } {
  const thesisId = 'thesis-review-1';
  const sectionId = 'section-review-1';
  const now = '2026-08-20T00:00:00.000Z';
  database
    .prepare(
      `INSERT INTO theses(
        id, title, year, program, status, review_state, corpus_kind, revision, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'draft', 'needs_review', 'synthetic', 1, ?, ?)`,
    )
    .run(thesisId, 'Evidence-linked synthetic thesis', 2025, 'BS Computer Science', now, now);
  database
    .prepare(
      `INSERT INTO source_files(
        id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes, sha256,
        permission_attested, extraction_state, imported_at
      ) VALUES (?, ?, ?, ?, 'application/pdf', 100, ?, ?, 'searchable', ?)`,
    )
    .run(
      'source-review-1',
      thesisId,
      'synthetic.pdf',
      'theses/synthetic.pdf',
      'a'.repeat(64),
      options.permissionAttested === false ? 0 : 1,
      now,
    );
  database
    .prepare(
      `INSERT INTO source_pages(
        id, source_file_id, thesis_id, page_number, extracted_text, review_state
      ) VALUES (?, ?, ?, 1, ?, 'needs_review')`,
    )
    .run(
      'page-review-1',
      'source-review-1',
      thesisId,
      'Synthetic source-linked abstract.',
    );
  if (options.withSection !== false) {
    database
      .prepare(
        `INSERT INTO research_sections(
          id, thesis_id, kind, content, provenance, source_page_start, source_page_end,
          review_state, created_at, updated_at
        ) VALUES (?, ?, 'abstract', ?, 'manual', 1, 1, 'needs_review', ?, ?)`,
      )
      .run(sectionId, thesisId, 'Synthetic source-linked abstract.', now, now);
  }
  recordInitialRevision(database, thesisId);
  return { thesisId, sectionId };
}

function simpleSearchRefresh(
  database: ReturnType<typeof createTestPacs>['databases']['operational'],
  thesisId: string,
): void {
  refreshFtsThesis(database, thesisId);
}

describe('review-state evidence boundary', () => {
  it('verifies selected evidence, then resets eligibility and search after an edit', () => {
    const pacs = createTestPacs();
    const { thesisId, sectionId } = seedReviewableThesis(pacs.databases.operational);

    const verified = verifyThesis(
      pacs.databases.operational,
      thesisId,
      {
        expectedRevision: 1,
        sectionIds: [sectionId],
        reviewer: 'Synthetic curator',
        note: 'Compared with page 1.',
      },
      simpleSearchRefresh,
    );

    expect(verified.status).toBe('verified');
    expect(verified.reviewState).toBe('verified');
    expect(verified.revision).toBe(2);
    expect(verified.sections[0]?.reviewState).toBe('verified');
    expect(
      (pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM thesis_fts WHERE thesis_id = ?')
        .get(thesisId) as { count: number }).count,
    ).toBe(1);

    const edited = updateThesisReview(pacs.databases.operational, thesisId, {
      expectedRevision: verified.revision,
      title: 'Edited synthetic thesis title',
      sections: [
        {
          id: sectionId,
          kind: 'abstract',
          content: 'Corrected source-linked abstract.',
          provenance: 'manual',
          sourcePageStart: 1,
          sourcePageEnd: 1,
        },
      ],
      note: 'Corrected against the source.',
    });

    expect(edited.status).toBe('draft');
    expect(edited.reviewState).toBe('needs_review');
    expect(edited.verifiedAt).toBeNull();
    expect(edited.revision).toBe(3);
    expect(edited.sections[0]).toMatchObject({
      content: 'Corrected source-linked abstract.',
      reviewState: 'needs_review',
    });
    expect(
      (pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM thesis_fts WHERE thesis_id = ?')
        .get(thesisId) as { count: number }).count,
    ).toBe(0);

    const workspace = getReviewWorkspace(pacs.databases.operational, thesisId);
    expect(workspace.verificationHistory.map((event) => event.action)).toEqual([
      'verification_reset',
      'verified',
    ]);
    const revisions = pacs.databases.operational
      .prepare(
        `SELECT thesis_revision AS revision, reason, snapshot_json AS snapshot
         FROM thesis_revisions WHERE thesis_id = ? ORDER BY thesis_revision`,
      )
      .all(thesisId) as Array<{ revision: number; reason: string; snapshot: string }>;
    expect(revisions.map(({ revision, reason }) => ({ revision, reason }))).toEqual([
      { revision: 1, reason: 'imported' },
      { revision: 2, reason: 'verified' },
      { revision: 3, reason: 'review_updated' },
    ]);
    expect(JSON.parse(revisions[1]!.snapshot).title).toBe('Evidence-linked synthetic thesis');
  });

  it('rejects verification without permission or reviewed evidence', () => {
    const permissionCase = createTestPacs();
    const withoutPermission = seedReviewableThesis(permissionCase.databases.operational, {
      permissionAttested: false,
    });
    expect(() =>
      verifyThesis(
        permissionCase.databases.operational,
        withoutPermission.thesisId,
        { sectionIds: [withoutPermission.sectionId] },
        simpleSearchRefresh,
      ),
    ).toThrow(/permission/i);

    permissionCase.cleanup();
    const evidenceCase = createTestPacs();
    const withoutEvidence = seedReviewableThesis(evidenceCase.databases.operational, {
      withSection: false,
    });
    expect(() =>
      verifyThesis(evidenceCase.databases.operational, withoutEvidence.thesisId, {}, simpleSearchRefresh),
    ).toThrow(/evidence/i);
    expect(getThesisDetail(evidenceCase.databases.operational, withoutEvidence.thesisId)).toMatchObject({
      status: 'draft',
      reviewState: 'needs_review',
    });
  });

  it('rejects page-less and out-of-range section evidence', () => {
    const pageLess = createTestPacs();
    const first = seedReviewableThesis(pageLess.databases.operational);
    pageLess.databases.operational
      .prepare('UPDATE research_sections SET source_page_start = NULL, source_page_end = NULL WHERE id = ?')
      .run(first.sectionId);
    expect(() =>
      verifyThesis(
        pageLess.databases.operational,
        first.thesisId,
        { sectionIds: [first.sectionId] },
        simpleSearchRefresh,
      ),
    ).toThrow(/source page/i);
    pageLess.cleanup();

    const outOfRange = createTestPacs();
    const second = seedReviewableThesis(outOfRange.databases.operational);
    outOfRange.databases.operational
      .prepare('UPDATE research_sections SET source_page_start = 2, source_page_end = 2 WHERE id = ?')
      .run(second.sectionId);
    expect(() =>
      verifyThesis(
        outOfRange.databases.operational,
        second.thesisId,
        { sectionIds: [second.sectionId] },
        simpleSearchRefresh,
      ),
    ).toThrow(/within the source PDF/i);
    outOfRange.cleanup();
  });

  it('rejects stale revisions without mutating the thesis', () => {
    const pacs = createTestPacs();
    const { thesisId } = seedReviewableThesis(pacs.databases.operational);
    const before = getThesisDetail(pacs.databases.operational, thesisId);

    expect(() =>
      updateThesisReview(pacs.databases.operational, thesisId, {
        expectedRevision: 999,
        title: 'Must not be saved',
      }),
    ).toThrow(/changed after this review|revision/i);
    expect(getThesisDetail(pacs.databases.operational, thesisId)).toEqual(before);
  });

  it('archives evidence instead of deleting it and requires review after unarchive', () => {
    const pacs = createTestPacs();
    const { thesisId, sectionId } = seedReviewableThesis(pacs.databases.operational);
    verifyThesis(
      pacs.databases.operational,
      thesisId,
      { sectionIds: [sectionId] },
      simpleSearchRefresh,
    );

    const archived = setThesisArchived(pacs.databases.operational, thesisId, true, 'Retention test');
    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).not.toBeNull();
    expect(
      (pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM source_files WHERE thesis_id = ?')
        .get(thesisId) as { count: number }).count,
    ).toBe(1);
    expect(
      (pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM thesis_fts WHERE thesis_id = ?')
        .get(thesisId) as { count: number }).count,
    ).toBe(0);

    const unarchived = setThesisArchived(pacs.databases.operational, thesisId, false);
    expect(unarchived.status).toBe('draft');
    expect(unarchived.reviewState).toBe('needs_review');
    expect(unarchived.archivedAt).toBeNull();
    expect(unarchived.verifiedAt).toBeNull();
  });
});
