CREATE TABLE IF NOT EXISTS continuity_runs (
  id TEXT PRIMARY KEY,
  source_revision INTEGER NOT NULL,
  corpus_kind TEXT NOT NULL CHECK (corpus_kind IN ('real', 'synthetic')),
  algorithm_version TEXT NOT NULL,
  parameters_json TEXT NOT NULL CHECK (json_valid(parameters_json)),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  signal_count INTEGER,
  error_message TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_continuity_completed_revision
  ON continuity_runs(source_revision, corpus_kind, algorithm_version)
  WHERE status = 'completed';

CREATE TABLE IF NOT EXISTS continuity_signals (
  id TEXT PRIMARY KEY,
  continuity_run_id TEXT NOT NULL REFERENCES continuity_runs(id) ON DELETE CASCADE,
  phrase TEXT NOT NULL,
  phrase_kind TEXT NOT NULL CHECK (phrase_kind IN ('unigram', 'bigram', 'trigram')),
  document_frequency INTEGER NOT NULL CHECK (document_frequency >= 2),
  score REAL NOT NULL CHECK (score >= 0),
  explanation TEXT NOT NULL,
  UNIQUE(continuity_run_id, phrase)
);

CREATE TABLE IF NOT EXISTS continuity_signal_evidence (
  continuity_signal_id TEXT NOT NULL REFERENCES continuity_signals(id) ON DELETE CASCADE,
  thesis_id TEXT NOT NULL,
  title TEXT,
  section_kind TEXT NOT NULL CHECK (section_kind IN ('limitations', 'recommendations')),
  excerpt TEXT NOT NULL,
  page_start INTEGER NOT NULL CHECK (page_start > 0),
  page_end INTEGER NOT NULL CHECK (page_end >= page_start),
  PRIMARY KEY(continuity_signal_id, thesis_id, section_kind)
);

CREATE INDEX IF NOT EXISTS idx_continuity_signals_run_score
  ON continuity_signals(continuity_run_id, score DESC, phrase);
