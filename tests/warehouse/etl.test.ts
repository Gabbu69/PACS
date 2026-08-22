import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { bumpCorpusRevision, getRevisionState } from '../../src/server/audit.js';
import {
  getAnalytics,
  getEtlRun,
  listEtlRuns,
  runEtlSnapshot,
} from '../../src/server/warehouse/runEtlSnapshot.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

function insertOperationalThesis(
  database: DatabaseSync,
  input: {
    id: string;
    title: string;
    status: 'draft' | 'verified';
    reviewState: 'needs_review' | 'verified';
    corpusKind?: 'real' | 'synthetic';
    year?: number | null;
    program?: string | null;
    permission?: boolean;
  },
): void {
  const now = '2026-08-20T00:00:00.000Z';
  database
    .prepare(
      `INSERT INTO theses(
        id, title, year, program, topic, research_method, technologies, status,
        review_state, corpus_kind, revision, created_at, updated_at, verified_at
      ) VALUES (?, ?, ?, ?, 'Offline systems', 'Design and development', 'SQLite; React',
                ?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.title,
      input.year ?? 2025,
      input.program ?? 'BS Computer Science',
      input.status,
      input.reviewState,
      input.corpusKind ?? 'synthetic',
      now,
      now,
      input.status === 'verified' ? now : null,
    );
  database
    .prepare(
      `INSERT INTO source_files(
        id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes, sha256,
        permission_attested, extraction_state, imported_at
      ) VALUES (?, ?, ?, ?, 'application/pdf', 100, ?, ?, 'searchable', ?)`,
    )
    .run(
      `source-${input.id}`,
      input.id,
      `${input.id}.pdf`,
      `theses/${input.id}.pdf`,
      input.id.padEnd(64, '0'),
      input.permission === false ? 0 : 1,
      now,
    );
  const evidenceValues = [
    ['title', input.title],
    ['program', input.program ?? 'BS Computer Science'],
    ['topic', 'Offline systems'],
    ['research_method', 'Design and development'],
    ['technologies', 'SQLite; React'],
  ] as const;
  const insertEvidence = database.prepare(
    `INSERT INTO metadata_evidence(
      id, thesis_id, field_name, value_text, provenance, source_page_number,
      review_state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'manual', NULL, ?, ?, ?)`,
  );
  for (const [fieldName, value] of evidenceValues) {
    insertEvidence.run(
      `evidence-${input.id}-${fieldName}`,
      input.id,
      fieldName,
      value,
      input.reviewState,
      now,
      now,
    );
  }
}

function seedWarehouseCorpus(database: DatabaseSync): void {
  const now = '2026-08-20T00:00:00.000Z';
  insertOperationalThesis(database, {
    id: 'eligible',
    title: 'Verified synthetic research',
    status: 'verified',
    reviewState: 'verified',
  });
  insertOperationalThesis(database, {
    id: 'draft',
    title: 'Draft synthetic research',
    status: 'draft',
    reviewState: 'needs_review',
  });
  insertOperationalThesis(database, {
    id: 'no-permission',
    title: 'Unattested synthetic research',
    status: 'verified',
    reviewState: 'verified',
    permission: false,
  });
  insertOperationalThesis(database, {
    id: 'real-record',
    title: 'Verified real research',
    status: 'verified',
    reviewState: 'verified',
    corpusKind: 'real',
  });
  database
    .prepare('INSERT INTO keywords(id, label, normalized_label) VALUES (?, ?, ?)')
    .run('keyword-offline', 'Academic continuity', 'academic continuity');
  database
    .prepare(
      `INSERT INTO thesis_keywords(thesis_id, keyword_id, provenance, review_state)
       VALUES (?, ?, 'manual', 'verified')`,
    )
    .run('eligible', 'keyword-offline');
  const section = database.prepare(
    `INSERT INTO research_sections(
      id, thesis_id, kind, content, provenance, source_page_start, source_page_end,
      review_state, created_at, updated_at, verified_at
    ) VALUES (?, ?, ?, ?, 'manual', 3, 3, ?, ?, ?, ?)`,
  );
  section.run(
    'eligible-verified-section',
    'eligible',
    'recommendations',
    'Repeat offline reliability evaluation evaluation.',
    'verified',
    now,
    now,
    now,
  );
  section.run(
    'eligible-draft-section',
    'eligible',
    'limitations',
    'leakword must remain excluded from the analytical snapshot.',
    'needs_review',
    now,
    now,
    null,
  );
  bumpCorpusRevision(database);
}

describe('warehouse ETL reconciliation', () => {
  it('loads only eligible evidence and records source-to-target quality checks', () => {
    const pacs = createTestPacs();
    seedWarehouseCorpus(pacs.databases.operational);
    const result = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });

    expect(result).toMatchObject({ sourceRevision: 1, thesisCount: 1, reused: false });
    expect(
      pacs.databases.warehouse
        .prepare('SELECT thesis_id AS thesisId, title FROM fact_thesis WHERE snapshot_id = ?')
        .all(result.snapshotId),
    ).toEqual([{ thesisId: 'eligible', title: 'Verified synthetic research' }]);
    expect(
      pacs.databases.warehouse
        .prepare(
          `SELECT source_thesis_id AS thesisId, outcome
           FROM etl_run_items WHERE etl_run_id = ? ORDER BY source_thesis_id`,
        )
        .all(result.runId),
    ).toEqual([
      { thesisId: 'draft', outcome: 'skipped' },
      { thesisId: 'eligible', outcome: 'loaded' },
      { thesisId: 'no-permission', outcome: 'skipped' },
    ]);
    expect(
      pacs.databases.warehouse
        .prepare(
          `SELECT check_name AS name, passed FROM etl_quality_checks
           WHERE etl_run_id = ? ORDER BY check_name`,
        )
        .all(result.runId),
    ).toEqual([
      { name: 'loaded_item_reconciliation', passed: 1 },
      { name: 'single_corpus_boundary', passed: 1 },
      { name: 'source_to_fact_reconciliation', passed: 1 },
    ]);
    const terms = pacs.databases.warehouse
      .prepare(
        `SELECT normalized_term AS term, occurrence_count AS count
         FROM fact_section_term WHERE snapshot_id = ? ORDER BY normalized_term`,
      )
      .all(result.snapshotId) as Array<{ term: string; count: number }>;
    expect(terms).toContainEqual({ term: 'evaluation', count: 2 });
    expect(terms.some((term) => term.term === 'leakword')).toBe(false);
    expect(getAnalytics(pacs.databases, 'synthetic').topTerms).toContainEqual({
      kind: 'keyword',
      label: 'Academic continuity',
      count: 1,
    });
    expect(getRevisionState(pacs.databases.operational)).toMatchObject({
      sourceRevision: 1,
      warehouseRevision: 1,
    });
    expect(listEtlRuns(pacs.databases, 'synthetic')).toEqual([
      expect.objectContaining({
        id: result.runId,
        status: 'completed',
        loadedCount: 1,
        skippedCount: 2,
        failedCheckCount: 0,
      }),
    ]);
    expect(getEtlRun(pacs.databases, result.runId)).toMatchObject({
      snapshotId: result.snapshotId,
      items: expect.arrayContaining([
        expect.objectContaining({ thesisId: 'eligible', outcome: 'loaded' }),
        expect.objectContaining({ thesisId: 'draft', outcome: 'skipped' }),
      ]),
      qualityChecks: expect.arrayContaining([
        expect.objectContaining({ name: 'source_to_fact_reconciliation', passed: true }),
      ]),
    });
  });

  it('reuses the completed snapshot for an unchanged source revision', () => {
    const pacs = createTestPacs();
    seedWarehouseCorpus(pacs.databases.operational);
    const first = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });
    const second = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });

    expect(second).toEqual({ ...first, reused: true });
    expect(
      (pacs.databases.warehouse.prepare('SELECT count(*) AS count FROM warehouse_snapshots').get() as {
        count: number;
      }).count,
    ).toBe(1);
    expect(
      (pacs.databases.warehouse.prepare('SELECT count(*) AS count FROM etl_runs').get() as {
        count: number;
      }).count,
    ).toBe(1);
  });

  it('publishes a new immutable snapshot after an evidence revision', () => {
    const pacs = createTestPacs();
    seedWarehouseCorpus(pacs.databases.operational);
    const first = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });
    pacs.databases.operational
      .prepare("UPDATE theses SET title = 'Revised verified synthetic research' WHERE id = 'eligible'")
      .run();
    pacs.databases.operational
      .prepare(
        `UPDATE metadata_evidence
         SET value_text = 'Revised verified synthetic research', updated_at = '2026-08-20T01:00:00.000Z'
         WHERE thesis_id = 'eligible' AND field_name = 'title'`,
      )
      .run();
    bumpCorpusRevision(pacs.databases.operational);
    const second = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });

    expect(second.sourceRevision).toBe(2);
    expect(second.snapshotId).not.toBe(first.snapshotId);
    expect(
      pacs.databases.warehouse
        .prepare('SELECT title FROM fact_thesis WHERE snapshot_id = ?')
        .get(first.snapshotId),
    ).toEqual({ title: 'Verified synthetic research' });
    expect(
      pacs.databases.warehouse
        .prepare('SELECT title FROM fact_thesis WHERE snapshot_id = ?')
        .get(second.snapshotId),
    ).toEqual({ title: 'Revised verified synthetic research' });
  });

  it('keeps the last complete snapshot and stale marker when a refresh fails', () => {
    const pacs = createTestPacs();
    seedWarehouseCorpus(pacs.databases.operational);
    const completed = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });
    pacs.databases.operational
      .prepare("UPDATE theses SET title = 'Revision that will fail ETL' WHERE id = 'eligible'")
      .run();
    pacs.databases.operational
      .prepare(
        `UPDATE metadata_evidence
         SET value_text = 'Revision that will fail ETL', updated_at = '2026-08-20T01:00:00.000Z'
         WHERE thesis_id = 'eligible' AND field_name = 'title'`,
      )
      .run();
    bumpCorpusRevision(pacs.databases.operational);
    pacs.databases.warehouse.exec(`
      CREATE TRIGGER force_fact_failure
      BEFORE INSERT ON fact_thesis
      BEGIN
        SELECT RAISE(ABORT, 'forced ETL failure');
      END;
    `);

    expect(() => runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' })).toThrow(
      /forced ETL failure/i,
    );
    expect(getRevisionState(pacs.databases.operational)).toMatchObject({
      sourceRevision: 2,
      warehouseRevision: 1,
    });
    expect(getAnalytics(pacs.databases, 'synthetic').snapshot?.id).toBe(completed.snapshotId);
    expect(
      pacs.databases.warehouse
        .prepare("SELECT count(*) AS count FROM etl_runs WHERE status = 'failed'")
        .get(),
    ).toEqual({ count: 1 });
  });
});
