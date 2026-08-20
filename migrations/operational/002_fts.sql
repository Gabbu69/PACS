CREATE VIRTUAL TABLE IF NOT EXISTS thesis_fts USING fts5(
  thesis_id UNINDEXED,
  title,
  abstract,
  keywords,
  research_problem,
  objectives,
  methodology,
  limitations,
  recommendations,
  topic,
  method,
  technologies,
  approved_pages,
  tokenize = 'unicode61 remove_diacritics 2'
);
