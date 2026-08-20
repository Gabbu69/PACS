-- Similarity rows are derived data. If an earlier development build produced duplicate
-- completed runs, retain the newest row before enforcing the revision cache key.
DELETE FROM mining_runs
WHERE status = 'completed'
  AND rowid NOT IN (
    SELECT max(rowid)
    FROM mining_runs
    WHERE status = 'completed'
    GROUP BY source_revision, corpus_kind, algorithm
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_mining_completed_cache
  ON mining_runs(source_revision, corpus_kind, algorithm)
  WHERE status = 'completed';
