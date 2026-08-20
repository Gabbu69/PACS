import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRevisionState } from '../src/server/audit.js';
import { openDatabases } from '../src/server/db/index.js';
import { setupDemoCorpus } from '../src/server/import/importThesisPdf.js';
import { repairFts } from '../src/server/search/fts.js';
import { runEtlSnapshot } from '../src/server/warehouse/runEtlSnapshot.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureDir = path.join(repositoryRoot, 'storage', 'demo-fixtures');
const expectedFiles = [
  '01-offline-crop-planning-desk.pdf',
  '02-barangay-flood-evacuation-records.pdf',
  '03-library-discovery-kiosk.pdf',
  '04-clinic-queue-flow-board.pdf',
  '05-oral-history-evidence-archive.pdf',
  '06-internship-evidence-matcher.pdf',
  '07-waste-route-review.pdf',
  '08-campus-energy-audit-ledger.pdf',
  '09-local-language-learning-cards.pdf',
  '10-fisheries-catch-log.pdf',
  '11-water-quality-observation-register.pdf',
  '12-academic-continuity-search.pdf',
] as const;
const existingImportWarning = 'This PDF was already imported; the existing record was returned.';

const entries = await readdir(fixtureDir, { withFileTypes: true });
const actualFiles = entries
  .filter((entry) => entry.isFile() && entry.name.toLocaleLowerCase('en-US').endsWith('.pdf'))
  .map((entry) => entry.name)
  .sort();
if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
  throw new Error(
    `Synthetic demo fixture set mismatch. Expected exactly:\n${expectedFiles.join('\n')}\n\nFound:\n${actualFiles.join('\n')}`,
  );
}
for (const fileName of expectedFiles) {
  const stats = await lstat(path.join(fixtureDir, fileName));
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size <= 0) {
    throw new Error(`Demo fixture must be a non-empty regular file: ${fileName}`);
  }
}

const databases = openDatabases();
try {
  const result = await setupDemoCorpus(databases, { fixtureDir });
  const duplicateWarningCount = result.warnings.filter(
    (warning) => warning === existingImportWarning,
  ).length;
  const unexpectedWarnings = result.warnings.filter(
    (warning) => warning !== existingImportWarning,
  );
  if (unexpectedWarnings.length > 0) {
    throw new Error(`Demo PDF extraction produced warnings:\n${unexpectedWarnings.join('\n')}`);
  }
  if (
    result.imported + result.existing !== expectedFiles.length ||
    duplicateWarningCount !== result.existing
  ) {
    throw new Error(
      `Demo import reconciliation mismatch: ${JSON.stringify({
        imported: result.imported,
        existing: result.existing,
        duplicateWarningCount,
      })}`,
    );
  }
  const thesisIds = [...new Set(result.thesisIds)];
  if (thesisIds.length !== expectedFiles.length) {
    throw new Error(`Demo reconciliation returned ${thesisIds.length} unique theses; expected 12.`);
  }
  const placeholders = thesisIds.map(() => '?').join(', ');
  const postconditions = databases.operational
    .prepare(
      `SELECT
        count(*) AS theses,
        sum(CASE WHEN status = 'verified' AND review_state = 'verified'
                       AND corpus_kind = 'synthetic' THEN 1 ELSE 0 END) AS eligible,
        (SELECT count(*) FROM source_files
         WHERE thesis_id IN (${placeholders}) AND permission_attested = 1
               AND extraction_state = 'searchable') AS searchable_files,
        (SELECT count(*) FROM source_pages
         WHERE thesis_id IN (${placeholders}) AND review_state = 'verified'
               AND length(trim(extracted_text)) > 0) AS searchable_pages,
        (SELECT count(*) FROM research_sections
         WHERE thesis_id IN (${placeholders}) AND review_state = 'verified') AS verified_sections
       FROM theses WHERE id IN (${placeholders})`,
    )
    .get(...thesisIds, ...thesisIds, ...thesisIds, ...thesisIds) as {
    theses: number;
    eligible: number;
    searchable_files: number;
    searchable_pages: number;
    verified_sections: number;
  };
  if (
    postconditions.theses !== 12 ||
    postconditions.eligible !== 12 ||
    postconditions.searchable_files !== 12 ||
    postconditions.searchable_pages !== 36 ||
    postconditions.verified_sections < 84
  ) {
    throw new Error(`Synthetic demo postconditions failed: ${JSON.stringify(postconditions)}`);
  }

  const fts = repairFts(databases.operational);
  const indexedDemo = (
    databases.operational
      .prepare(`SELECT count(*) AS count FROM thesis_fts WHERE thesis_id IN (${placeholders})`)
      .get(...thesisIds) as { count: number }
  ).count;
  if (indexedDemo !== 12) {
    throw new Error(`Expected 12 verified synthetic FTS rows, found ${indexedDemo}.`);
  }
  const mining = result.mining;
  const revisions = getRevisionState(databases.operational);
  if (
    mining.pairCount !== 66 ||
    mining.sourceRevision !== revisions.sourceRevision ||
    revisions.miningRevision !== revisions.sourceRevision
  ) {
    throw new Error(
      `Expected 66 current synthetic similarity pairs: ${JSON.stringify({ mining, revisions })}`,
    );
  }
  const etl = runEtlSnapshot(databases, { corpusKind: 'synthetic' });
  const warehouseDemo = (
    databases.warehouse
      .prepare(`SELECT count(*) AS count FROM fact_thesis WHERE snapshot_id = ? AND thesis_id IN (${placeholders})`)
      .get(etl.snapshotId, ...thesisIds) as { count: number }
  ).count;
  if (warehouseDemo !== 12) {
    throw new Error(`Expected 12 synthetic warehouse facts, found ${warehouseDemo}.`);
  }

  console.log(
    JSON.stringify(
      {
        fixtureDir,
        imported: result.imported,
        existing: result.existing,
        duplicateWarningCount,
        postconditions,
        fts,
        mining,
        etl,
        notice: 'Synthetic demo only - not institutional research.',
      },
      null,
      2,
    ),
  );
} finally {
  databases.close();
}
