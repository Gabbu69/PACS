import { getRevisionState } from '../src/server/audit.js';
import { openDatabases } from '../src/server/db/index.js';
import { repairFts } from '../src/server/search/fts.js';

const databases = openDatabases();

try {
  const before = getRevisionState(databases.operational);
  const repaired = repairFts(databases.operational);
  const after = getRevisionState(databases.operational);
  const indexedRows = (
    databases.operational.prepare('SELECT count(*) AS count FROM thesis_fts').get() as {
      count: number;
    }
  ).count;

  if (indexedRows !== repaired.indexed) {
    throw new Error(
      `FTS reconciliation failed: repair reported ${repaired.indexed}, index contains ${indexedRows}.`,
    );
  }

  console.log(
    JSON.stringify(
      {
        database: databases.operationalPath,
        before,
        after,
        indexed: indexedRows,
        eligibility: 'verified theses and verified sections/approved pages only',
      },
      null,
      2,
    ),
  );
} finally {
  databases.close();
}
