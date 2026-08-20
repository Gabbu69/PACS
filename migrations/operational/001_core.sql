CREATE TABLE IF NOT EXISTS corpus_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  source_revision INTEGER NOT NULL DEFAULT 0,
  fts_revision INTEGER NOT NULL DEFAULT 0,
  mining_revision INTEGER NOT NULL DEFAULT 0,
  warehouse_revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO corpus_state(
  singleton, source_revision, fts_revision, mining_revision, warehouse_revision, updated_at
) VALUES (1, 0, 0, 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE TABLE IF NOT EXISTS theses (
  id TEXT PRIMARY KEY,
  title TEXT,
  year INTEGER CHECK (year IS NULL OR year BETWEEN 1900 AND 2100),
  program TEXT,
  academic_unit TEXT,
  topic TEXT,
  research_method TEXT,
  technologies TEXT,
  abstract TEXT,
  research_problem TEXT,
  objectives TEXT,
  methodology TEXT,
  findings TEXT,
  limitations TEXT,
  recommendations TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'verified', 'archived')),
  review_state TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  corpus_kind TEXT NOT NULL DEFAULT 'real'
    CHECK (corpus_kind IN ('real', 'synthetic')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  verified_at TEXT,
  archived_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_theses_status_year ON theses(status, year);
CREATE INDEX IF NOT EXISTS idx_theses_corpus_kind ON theses(corpus_kind, status);

CREATE TABLE IF NOT EXISTS source_files (
  id TEXT PRIMARY KEY,
  thesis_id TEXT NOT NULL UNIQUE REFERENCES theses(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_relative_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type = 'application/pdf'),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL UNIQUE CHECK (length(sha256) = 64),
  permission_attested INTEGER NOT NULL DEFAULT 0 CHECK (permission_attested IN (0, 1)),
  extraction_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (extraction_state IN ('pending', 'searchable', 'no_text', 'failed')),
  extraction_error TEXT,
  imported_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_pages (
  id TEXT PRIMARY KEY,
  source_file_id TEXT NOT NULL REFERENCES source_files(id) ON DELETE CASCADE,
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK (page_number > 0),
  extracted_text TEXT NOT NULL DEFAULT '',
  provenance TEXT NOT NULL DEFAULT 'extracted' CHECK (provenance = 'extracted'),
  review_state TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  verified_at TEXT,
  UNIQUE(source_file_id, page_number)
);

CREATE INDEX IF NOT EXISTS idx_source_pages_thesis_review
  ON source_pages(thesis_id, review_state, page_number);

CREATE TABLE IF NOT EXISTS authors (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS thesis_authors (
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE RESTRICT,
  author_order INTEGER NOT NULL CHECK (author_order > 0),
  provenance TEXT NOT NULL DEFAULT 'manual' CHECK (provenance IN ('manual', 'extracted')),
  review_state TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  PRIMARY KEY(thesis_id, author_id),
  UNIQUE(thesis_id, author_order)
);

CREATE TABLE IF NOT EXISTS keywords (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS thesis_keywords (
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  keyword_id TEXT NOT NULL REFERENCES keywords(id) ON DELETE RESTRICT,
  provenance TEXT NOT NULL DEFAULT 'manual' CHECK (provenance IN ('manual', 'extracted')),
  review_state TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  PRIMARY KEY(thesis_id, keyword_id)
);

CREATE TABLE IF NOT EXISTS research_sections (
  id TEXT PRIMARY KEY,
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (
    'abstract', 'research_problem', 'objectives', 'methodology', 'findings',
    'limitations', 'recommendations', 'other'
  )),
  content TEXT NOT NULL,
  provenance TEXT NOT NULL CHECK (provenance IN ('extracted', 'manual')),
  source_page_start INTEGER CHECK (source_page_start IS NULL OR source_page_start > 0),
  source_page_end INTEGER CHECK (source_page_end IS NULL OR source_page_end > 0),
  review_state TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  verified_at TEXT,
  CHECK (
    source_page_start IS NULL OR source_page_end IS NULL OR
    source_page_end >= source_page_start
  )
);

CREATE INDEX IF NOT EXISTS idx_sections_thesis_review
  ON research_sections(thesis_id, review_state, kind);

CREATE TABLE IF NOT EXISTS metadata_evidence (
  id TEXT PRIMARY KEY,
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  field_name TEXT NOT NULL,
  value_text TEXT,
  provenance TEXT NOT NULL CHECK (provenance IN ('extracted', 'manual')),
  source_page_number INTEGER CHECK (source_page_number IS NULL OR source_page_number > 0),
  review_state TEXT NOT NULL DEFAULT 'needs_review'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(thesis_id, field_name)
);

CREATE TABLE IF NOT EXISTS concepts (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  concept_type TEXT NOT NULL CHECK (concept_type IN ('topic', 'method', 'technology', 'other')),
  UNIQUE(concept_type, normalized_label)
);

CREATE TABLE IF NOT EXISTS thesis_concepts (
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE RESTRICT,
  provenance TEXT NOT NULL CHECK (provenance IN ('manual', 'extracted')),
  review_state TEXT NOT NULL DEFAULT 'needs_review'
    CHECK (review_state IN ('unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected')),
  PRIMARY KEY(thesis_id, concept_id)
);

CREATE TABLE IF NOT EXISTS verification_events (
  id TEXT PRIMARY KEY,
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  thesis_revision INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('verified', 'verification_reset', 'archived', 'unarchived')),
  reviewer TEXT,
  note TEXT,
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verification_events_thesis
  ON verification_events(thesis_id, created_at DESC);

CREATE TABLE IF NOT EXISTS thesis_revisions (
  id TEXT PRIMARY KEY,
  thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  thesis_revision INTEGER NOT NULL,
  reason TEXT NOT NULL,
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
  created_at TEXT NOT NULL,
  UNIQUE(thesis_id, thesis_revision)
);

CREATE TABLE IF NOT EXISTS research_relationships (
  id TEXT PRIMARY KEY,
  source_thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  target_thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL DEFAULT 'related',
  review_state TEXT NOT NULL DEFAULT 'candidate'
    CHECK (review_state IN ('candidate', 'confirmed', 'dismissed')),
  computed_score REAL,
  explanation_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(explanation_json)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (source_thesis_id <> target_thesis_id),
  UNIQUE(source_thesis_id, target_thesis_id, relationship_type)
);

CREATE TABLE IF NOT EXISTS saved_pql_queries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query_text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mining_runs (
  id TEXT PRIMARY KEY,
  source_revision INTEGER NOT NULL,
  corpus_kind TEXT NOT NULL CHECK (corpus_kind IN ('real', 'synthetic')),
  algorithm TEXT NOT NULL,
  parameters_json TEXT NOT NULL CHECK (json_valid(parameters_json)),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS similarity_results (
  mining_run_id TEXT NOT NULL REFERENCES mining_runs(id) ON DELETE CASCADE,
  source_thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  target_thesis_id TEXT NOT NULL REFERENCES theses(id) ON DELETE CASCADE,
  score REAL NOT NULL CHECK (score >= 0 AND score <= 1),
  explanation_json TEXT NOT NULL CHECK (json_valid(explanation_json)),
  PRIMARY KEY(mining_run_id, source_thesis_id, target_thesis_id),
  CHECK (source_thesis_id <> target_thesis_id)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  corpus_revision INTEGER NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(details_json)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_events_created_at
  ON audit_events(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL CHECK (json_valid(value_json)),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO settings(key, value_json, updated_at)
VALUES
  ('displayName', '"PACS Research Desk"', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('defaultPageSize', '20', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('corpusMode', '"real"', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
