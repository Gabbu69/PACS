import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getRevisionState } from '../../src/server/audit.js';
import { setupDemoCorpus } from '../../src/server/import/importThesisPdf.js';
import { runSimilarityMining } from '../../src/server/mining/similarity.js';
import { repairFts } from '../../src/server/search/fts.js';
import { runEtlSnapshot } from '../../src/server/warehouse/runEtlSnapshot.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixtureDir = path.join(repositoryRoot, 'storage', 'demo-fixtures');
const duplicateWarning = 'This PDF was already imported; the existing record was returned.';

describe('fresh synthetic demo reconciliation', () => {
  it('loads 12 evidence-complete records, 66 cached pairs, and one reusable ETL snapshot', async () => {
    const pacs = createTestPacs();
    const first = await setupDemoCorpus(pacs.databases, { fixtureDir });

    expect(first).toMatchObject({ imported: 12, existing: 0, warnings: [] });
    expect(new Set(first.thesisIds).size).toBe(12);
    expect(
      pacs.databases.operational
        .prepare(
          `SELECT
             count(*) AS theses,
             sum(CASE WHEN status = 'verified' AND review_state = 'verified'
                           AND corpus_kind = 'synthetic' THEN 1 ELSE 0 END) AS eligible,
             (SELECT count(*) FROM source_pages WHERE review_state = 'verified') AS pages,
             (SELECT count(*) FROM research_sections WHERE review_state = 'verified') AS sections
           FROM theses`,
        )
        .get(),
    ).toEqual({ theses: 12, eligible: 12, pages: 36, sections: 84 });
    expect(repairFts(pacs.databases.operational)).toEqual({ indexed: 12, sourceRevision: 12 });

    const mining = first.mining;
    expect(mining).toMatchObject({
      pairCount: 66,
      sourceRevision: 12,
      algorithm: 'tfidf_cosine_v1',
      reused: false,
    });
    const etl = runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' });
    expect(etl).toMatchObject({ sourceRevision: 12, thesisCount: 12, reused: false });
    expect(getRevisionState(pacs.databases.operational)).toMatchObject({
      sourceRevision: 12,
      ftsRevision: 12,
      miningRevision: 12,
      warehouseRevision: 12,
    });

    const second = await setupDemoCorpus(pacs.databases, { fixtureDir });
    expect(second.imported).toBe(0);
    expect(second.existing).toBe(12);
    expect(second.warnings).toEqual(Array.from({ length: 12 }, () => duplicateWarning));
    expect(second.mining).toEqual({ ...mining, reused: true });
    expect(runSimilarityMining(pacs.databases, 'synthetic')).toEqual({ ...mining, reused: true });
    expect(runEtlSnapshot(pacs.databases, { corpusKind: 'synthetic' })).toEqual({
      ...etl,
      reused: true,
    });
    expect(getRevisionState(pacs.databases.operational).sourceRevision).toBe(12);
  });
});
