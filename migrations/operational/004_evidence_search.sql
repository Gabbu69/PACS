ALTER TABLE corpus_state ADD COLUMN relationship_revision INTEGER NOT NULL DEFAULT 0;

DROP TABLE IF EXISTS thesis_fts;

CREATE VIRTUAL TABLE thesis_fts USING fts5(
  thesis_id UNINDEXED,
  evidence_type UNINDEXED,
  evidence_id UNINDEXED,
  matched_field UNINDEXED,
  section_kind UNINDEXED,
  page_start UNINDEXED,
  page_end UNINDEXED,
  title,
  keywords,
  concepts,
  section_text,
  page_text,
  tokenize = 'unicode61 remove_diacritics 2'
);

INSERT INTO thesis_fts(
  thesis_id, evidence_type, evidence_id, matched_field, section_kind,
  page_start, page_end, title, keywords, concepts, section_text, page_text
)
SELECT t.id, 'metadata', me.id, 'title', NULL,
       me.source_page_number, me.source_page_number,
       coalesce(me.value_text, ''), '', '', '', ''
FROM theses t
JOIN metadata_evidence me ON me.thesis_id = t.id
WHERE t.status = 'verified' AND t.review_state = 'verified'
  AND me.review_state = 'verified' AND me.field_name = 'title'
  AND length(trim(coalesce(me.value_text, ''))) > 0
UNION ALL
SELECT t.id, 'keyword', 'keyword:' || k.id, 'keyword', NULL,
       me.source_page_number, me.source_page_number,
       '', k.label, '', '', ''
FROM theses t
JOIN thesis_keywords tk ON tk.thesis_id = t.id AND tk.review_state = 'verified'
JOIN keywords k ON k.id = tk.keyword_id
LEFT JOIN metadata_evidence me
  ON me.thesis_id = t.id AND me.field_name = 'keywords' AND me.review_state = 'verified'
WHERE t.status = 'verified' AND t.review_state = 'verified'
UNION ALL
SELECT t.id, 'concept', 'concept:' || c.id, c.concept_type, NULL,
       me.source_page_number, me.source_page_number,
       '', '', c.label, '', ''
FROM theses t
JOIN thesis_concepts tc ON tc.thesis_id = t.id AND tc.review_state = 'verified'
JOIN concepts c ON c.id = tc.concept_id
LEFT JOIN metadata_evidence me
  ON me.thesis_id = t.id
 AND me.review_state = 'verified'
 AND me.field_name = CASE c.concept_type
   WHEN 'method' THEN 'research_method'
   WHEN 'technology' THEN 'technologies'
   ELSE 'topic'
 END
WHERE t.status = 'verified' AND t.review_state = 'verified'
UNION ALL
SELECT t.id, 'metadata', me.id, me.field_name, NULL,
       me.source_page_number, me.source_page_number,
       '', '', coalesce(me.value_text, ''), '', ''
FROM theses t
JOIN metadata_evidence me ON me.thesis_id = t.id
WHERE t.status = 'verified' AND t.review_state = 'verified'
  AND me.review_state = 'verified'
  AND me.field_name IN ('program', 'academic_unit')
  AND length(trim(coalesce(me.value_text, ''))) > 0
UNION ALL
SELECT t.id, 'section', rs.id, rs.kind, rs.kind,
       rs.source_page_start, rs.source_page_end,
       '', '', '', rs.content, ''
FROM theses t
JOIN research_sections rs ON rs.thesis_id = t.id
WHERE t.status = 'verified' AND t.review_state = 'verified'
  AND rs.review_state = 'verified' AND length(trim(rs.content)) > 0
UNION ALL
SELECT t.id, 'page', sp.id, 'approved_page_text', NULL,
       sp.page_number, sp.page_number,
       '', '', '', '', sp.extracted_text
FROM theses t
JOIN source_pages sp ON sp.thesis_id = t.id
WHERE t.status = 'verified' AND t.review_state = 'verified'
  AND sp.review_state = 'verified' AND length(trim(sp.extracted_text)) > 0;
