CREATE TABLE IF NOT EXISTS etl_runs (
  id TEXT PRIMARY KEY,
  source_revision INTEGER NOT NULL,
  corpus_kind TEXT NOT NULL CHECK (corpus_kind IN ('real', 'synthetic')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  thesis_count INTEGER,
  checksum TEXT,
  error_message TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_etl_completed_revision
  ON etl_runs(source_revision, corpus_kind) WHERE status = 'completed';

CREATE TABLE IF NOT EXISTS etl_run_items (
  etl_run_id TEXT NOT NULL REFERENCES etl_runs(id) ON DELETE CASCADE,
  source_thesis_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('loaded', 'skipped', 'failed')),
  reason TEXT,
  source_checksum TEXT,
  PRIMARY KEY(etl_run_id, source_thesis_id)
);

CREATE TABLE IF NOT EXISTS etl_quality_checks (
  id TEXT PRIMARY KEY,
  etl_run_id TEXT NOT NULL REFERENCES etl_runs(id) ON DELETE CASCADE,
  check_name TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  expected_value TEXT,
  actual_value TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS warehouse_snapshots (
  id TEXT PRIMARY KEY,
  etl_run_id TEXT NOT NULL UNIQUE REFERENCES etl_runs(id) ON DELETE CASCADE,
  source_revision INTEGER NOT NULL,
  corpus_kind TEXT NOT NULL CHECK (corpus_kind IN ('real', 'synthetic')),
  created_at TEXT NOT NULL,
  thesis_count INTEGER NOT NULL CHECK (thesis_count >= 0),
  checksum TEXT NOT NULL,
  UNIQUE(source_revision, corpus_kind)
);

CREATE TABLE IF NOT EXISTS dim_year (
  snapshot_id TEXT NOT NULL REFERENCES warehouse_snapshots(id) ON DELETE CASCADE,
  year_key INTEGER NOT NULL,
  year_value INTEGER,
  label TEXT NOT NULL,
  PRIMARY KEY(snapshot_id, year_key)
);

CREATE TABLE IF NOT EXISTS dim_program (
  snapshot_id TEXT NOT NULL REFERENCES warehouse_snapshots(id) ON DELETE CASCADE,
  program_key TEXT NOT NULL,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  PRIMARY KEY(snapshot_id, program_key),
  UNIQUE(snapshot_id, normalized_label)
);

CREATE TABLE IF NOT EXISTS dim_concept (
  snapshot_id TEXT NOT NULL REFERENCES warehouse_snapshots(id) ON DELETE CASCADE,
  concept_key TEXT NOT NULL,
  concept_type TEXT NOT NULL CHECK (concept_type IN ('topic', 'keyword', 'method', 'technology')),
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  PRIMARY KEY(snapshot_id, concept_key),
  UNIQUE(snapshot_id, concept_type, normalized_label)
);

CREATE TABLE IF NOT EXISTS dim_section (
  snapshot_id TEXT NOT NULL REFERENCES warehouse_snapshots(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL,
  section_kind TEXT NOT NULL,
  label TEXT NOT NULL,
  PRIMARY KEY(snapshot_id, section_key),
  UNIQUE(snapshot_id, section_kind)
);

CREATE TABLE IF NOT EXISTS fact_thesis (
  snapshot_id TEXT NOT NULL REFERENCES warehouse_snapshots(id) ON DELETE CASCADE,
  thesis_id TEXT NOT NULL,
  year_key INTEGER NOT NULL,
  program_key TEXT NOT NULL,
  title TEXT NOT NULL,
  corpus_kind TEXT NOT NULL CHECK (corpus_kind IN ('real', 'synthetic')),
  PRIMARY KEY(snapshot_id, thesis_id),
  FOREIGN KEY(snapshot_id, year_key) REFERENCES dim_year(snapshot_id, year_key),
  FOREIGN KEY(snapshot_id, program_key) REFERENCES dim_program(snapshot_id, program_key)
);

CREATE TABLE IF NOT EXISTS fact_thesis_concept (
  snapshot_id TEXT NOT NULL,
  thesis_id TEXT NOT NULL,
  concept_key TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK (occurrence_count > 0),
  PRIMARY KEY(snapshot_id, thesis_id, concept_key),
  FOREIGN KEY(snapshot_id, thesis_id)
    REFERENCES fact_thesis(snapshot_id, thesis_id) ON DELETE CASCADE,
  FOREIGN KEY(snapshot_id, concept_key)
    REFERENCES dim_concept(snapshot_id, concept_key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fact_section_term (
  snapshot_id TEXT NOT NULL,
  thesis_id TEXT NOT NULL,
  section_key TEXT NOT NULL,
  term TEXT NOT NULL,
  normalized_term TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL CHECK (occurrence_count > 0),
  PRIMARY KEY(snapshot_id, thesis_id, section_key, normalized_term),
  FOREIGN KEY(snapshot_id, thesis_id)
    REFERENCES fact_thesis(snapshot_id, thesis_id) ON DELETE CASCADE,
  FOREIGN KEY(snapshot_id, section_key)
    REFERENCES dim_section(snapshot_id, section_key) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fact_concept
  ON fact_thesis_concept(snapshot_id, concept_key);
CREATE INDEX IF NOT EXISTS idx_fact_section_term
  ON fact_section_term(snapshot_id, section_key, normalized_term);
