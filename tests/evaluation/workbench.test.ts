import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bumpCorpusRevision } from '../../src/server/audit.js';
import { runEvaluation } from '../../src/server/evaluation/index.js';
import { refreshFtsThesis } from '../../src/server/search/fts.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

function seedEvaluatedThesis(manager: ReturnType<typeof createTestPacs>['databases']): void {
  const now = '2026-08-22T00:00:00.000Z';
  manager.operational
    .prepare(
      `INSERT INTO theses(
        id, title, year, program, status, review_state, corpus_kind, revision,
        created_at, updated_at, verified_at
      ) VALUES ('eval-thesis', 'Offline evidence evaluation', 2026, 'BSCS',
                'verified', 'verified', 'synthetic', 1, ?, ?, ?)`,
    )
    .run(now, now, now);
  manager.operational
    .prepare(
      `INSERT INTO source_files(
        id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes,
        sha256, permission_attested, extraction_state, imported_at
      ) VALUES ('eval-source', 'eval-thesis', 'eval.pdf', 'theses/eval.pdf',
                'application/pdf', 10, ?, 1, 'searchable', ?)`,
    )
    .run('c'.repeat(64), now);
  manager.operational
    .prepare(
      `INSERT INTO metadata_evidence(
        id, thesis_id, field_name, value_text, provenance, review_state, created_at, updated_at
      ) VALUES ('eval-title', 'eval-thesis', 'title', 'Offline evidence evaluation',
                'manual', 'verified', ?, ?)`,
    )
    .run(now, now);
  bumpCorpusRevision(manager.operational);
  refreshFtsThesis(manager.operational, 'eval-thesis');
}

describe('offline evaluation workbench', () => {
  it('records transparent Precision@K numerators and local artifacts for a frozen revision', () => {
    const pacs = createTestPacs();
    seedEvaluatedThesis(pacs.databases);
    const result = runEvaluation(pacs.databases, {
      corpusKind: 'synthetic',
      corpusRevision: 1,
      searchQueries: [
        { id: 'Q1', query: 'offline evidence', relevantThesisIds: ['eval-thesis'] },
      ],
      relatedPairs: [],
    });
    expect(result.metrics.p1).toEqual({ relevant: 1, examined: 1, value: 1 });
    expect(result.rawRankings[0]).toMatchObject({
      id: 'Q1',
      ranked: [expect.objectContaining({ thesisId: 'eval-thesis', relevant: true })],
    });
    const artifact = path.join(pacs.dataDir, result.artifactPaths[0]!);
    expect(existsSync(artifact)).toBe(true);
    expect(JSON.parse(readFileSync(artifact, 'utf8')).summary.corpusManifestSha256).toBe(
      result.corpusManifestSha256,
    );
  });

  it('rejects a judgment set after the corpus revision changes', () => {
    const pacs = createTestPacs();
    seedEvaluatedThesis(pacs.databases);
    expect(() =>
      runEvaluation(pacs.databases, {
        corpusKind: 'synthetic',
        corpusRevision: 0,
        searchQueries: [],
        relatedPairs: [],
      }),
    ).toThrow(/frozen judgment revision/i);
  });
});
