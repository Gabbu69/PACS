# PACS data dictionary

PACS maintains two independently migrated SQLite databases. `data/pacs.db` is the operational evidence/review store. `data/pacs_warehouse.db` contains immutable analytical snapshots. Foreign keys are enabled for every connection; timestamps are UTC ISO-8601 text.

## Operational database

### Corpus control and theses

| Table | Key fields | Purpose and rules |
| --- | --- | --- |
| `corpus_state` | singleton `1`, `source_revision`, `relationship_revision`, three derived revisions, `updated_at` | Monotonic content revision plus a separate relationship revision and the content revision last reflected by FTS, mining, and warehouse outputs. Evidence-changing transactions increment `source_revision`; confirming a relationship increments only `relationship_revision`; successful rebuilds advance only their own marker. |
| `theses` | `id`; current metadata; lifecycle `status`; `review_state`; `corpus_kind`; `revision` | One current research record. Lifecycle `status` is `draft`, `verified`, or `archived`; review state independently records `unreviewed`, `needs_review`, `verified`, `unavailable`, or `rejected`. `corpus_kind` is `real` or `synthetic`. Years are nullable and bounded 1900–2100. Missing fields remain `NULL`. |
| `thesis_revisions` | `id`, unique (`thesis_id`, `thesis_revision`) | Immutable JSON snapshots before/at material edits. Supports optimistic revision checks and auditability. |
| `verification_events` | `id`, `thesis_id`, `thesis_revision`, `action`, `snapshot_json` | Append-only history for verify, verification reset, archive, and unarchive. Editing verified evidence creates a reset event rather than rewriting history. |

The section-like columns on `theses` are the current record values used for bounded list/detail/search operations. Provenance, page range, and per-section review eligibility live in `research_sections`; downstream indexing uses eligible verified content, not the presence of a convenience column alone.

### Source evidence and structured research

| Table | Key fields | Purpose and rules |
| --- | --- | --- |
| `source_files` | `id`, unique `thesis_id`, unique `stored_relative_path`, unique `sha256` | One locally copied PDF per thesis. Records original display name, application-owned relative path, exact PDF MIME, bytes, permission attestation, extraction outcome, and import time. PDF bytes are never stored as a database BLOB. |
| `source_pages` | `id`, unique (`source_file_id`, `page_number`) | Extracted searchable text by page with `extracted` provenance and `needs_review`, `verified`, or `rejected` state. Approved pages may support search/evidence snippets. |
| `research_sections` | `id`, `thesis_id`, `kind`, `content`, provenance, page range, review state | Structured abstract/problem/objectives/methodology/findings/limitations/recommendations/other evidence. Draft page values may be absent, but verification requires an ordered page or page range within the source PDF bounds. |
| `metadata_evidence` | `id`, unique thesis/field, value, provenance, optional source page, review state | Evidence state for current title/year/program/topic/method/technology-style metadata rather than treating a populated field as automatically verified. |

Extraction records what a searchable PDF contains; it is not OCR and is not automatic academic verification. A `no_text` or `failed` extraction stays explicit and never causes invented content.

### Normalized labels and relationships

| Table | Key fields | Purpose and rules |
| --- | --- | --- |
| `authors` | `id`, unique `normalized_name` | Deduplicated author label. `display_name` preserves the chosen display form. |
| `thesis_authors` | (`thesis_id`, `author_id`), unique (`thesis_id`, `author_order`) | Ordered many-to-many authorship. |
| `keywords` | `id`, unique `normalized_label` | Deduplicated keyword label without manufacturing absent keywords. |
| `thesis_keywords` | (`thesis_id`, `keyword_id`) | Many-to-many thesis keyword assignment. |
| `concepts` | `id`, unique type/normalized label | Normalized topic, method, technology, or other analytical concept. |
| `thesis_concepts` | (`thesis_id`, `concept_id`), provenance, review state | Evidence-governed many-to-many concept assignment. Only verified links enter mining/ETL. |
| `research_relationships` | `id`, unique source/target/type | Candidate, confirmed, or dismissed relationship. A computed score/explanation is stored separately from human review state; self-links are prohibited. |

### User workflow and audit

| Table | Key fields | Purpose and rules |
| --- | --- | --- |
| `saved_pql_queries` | `id`, `name`, `query_text` | Locally named reproducible PQL text. Saving text does not bypass parsing/semantic validation when executed. |
| `mining_runs` | `id`, source revision/corpus/algorithm/parameters/status | Reproducibility ledger for a bounded mining refresh. |
| `similarity_results` | run/source/target, score, explanation JSON | One stored unordered thesis-pair result per mining run, represented by source/target IDs, with bounded TF-IDF/cosine score and shared-term explanation; it is not a confirmed relationship. |
| `audit_events` | `id`, type/entity/revision, `details_json` | Append-only safe operational events tied to the corpus revision. Details should contain identifiers/reason codes, not document bodies or secrets. |
| `settings` | `key`, `value_json` | Small local preferences. Seeded keys are `displayName`, `defaultPageSize`, and `corpusMode`. |
| `schema_migrations` | migration filename, applied time, SHA-256 | Per-database migration ledger managed by the migration runner. Historical checksum drift is rejected at startup. |

No user/password table is included in version 1. PACS is a single-Windows-account, loopback-only prototype; adding login would not protect data from someone who controls that account.

## FTS5 index

`thesis_fts` is a deliberately repairable index, not the evidence source of truth.

| Column | Meaning |
| --- | --- |
| `thesis_id`, `evidence_id`, `evidence_kind` | Unindexed stable keys back to the operational record and exact eligible evidence segment. |
| `page_start`, `page_end`, `section_kind` | Unindexed page/section routing context for the result. |
| `title`, `keyword`, `concept`, `section_text`, `page_text`, `metadata_text` | Weighted text columns. Exactly one evidence-bearing column normally contains the segment text. |

The tokenizer is `unicode61` with diacritic removal. Application code updates/rebuilds the index after evidence changes; SQL triggers do not guess eligibility. FTS rows must represent only verified, non-archived theses with eligible verified sections/pages. `npm run fts:repair` deterministically reconciles the index from operational evidence.

## Analytical warehouse

Every analytical row belongs to a published snapshot. This keeps prior completed results readable and makes a failed refresh observable rather than partially overwriting the current view.

| Table | Grain and purpose |
| --- | --- |
| `etl_runs` | One ETL attempt, recording source revision, corpus kind, running/completed/failed status, time, thesis count, checksum, and safe error. At most one completed run exists per source revision/corpus pair. |
| `etl_run_items` | One source thesis outcome per run (`loaded`, `skipped`, or `failed`) with reason and source checksum. |
| `etl_quality_checks` | Named expected/actual reconciliation and integrity result for one run. |
| `warehouse_snapshots` | One successfully published snapshot for one completed ETL run/source revision. Contains reconciled thesis count and deterministic checksum. |
| `dim_year` | One year member per snapshot. A designated unknown member represents genuinely missing years without imputation. |
| `dim_program` | One normalized academic program member per snapshot, including a documented unknown member for genuinely missing data. |
| `dim_concept` | One normalized topic/keyword/method/technology member per snapshot. The analytical display label is retained. |
| `dim_section` | One supported section-kind member per snapshot for limitation/recommendation term facts. |
| `fact_thesis` | One eligible verified thesis per snapshot with its source thesis ID, year/program keys, title, and real/synthetic marker. |
| `fact_thesis_concept` | One thesis–concept link per snapshot with an occurrence count. Supports frequencies and co-occurrences without comma-list scans. |
| `fact_section_term` | One normalized term per thesis/section/snapshot with occurrence count for recurring limitations/recommendations. |
| `continuity_runs` | One versioned phrase-mining run for a corpus revision, including algorithm version, parameters, and status. |
| `continuity_signals` | One ranked unigram/bigram/trigram candidate per run with score, document frequency, and explanation. |
| `continuity_signal_evidence` | One source thesis/section/page excerpt supporting a persisted candidate. |

ETL extracts only verified, non-archived eligible evidence; normalizes documented labels; loads the snapshot within controlled transactions; checks counts and foreign keys; and publishes a checksum. Rerunning an unchanged source revision reuses/reconciles the completed snapshot rather than duplicating rows. Staleness is computed by comparing the newest completed snapshot’s `source_revision` and warehouse marker with `corpus_state.source_revision`.

## Retention and deletion

- Archive a verified thesis rather than destroying evidence/history.
- Rebuildable indexes, vectors, and failed/incomplete ETL work may be removed by controlled repair.
- Restore replaces only validated runtime directories after creating a pre-restore safety copy.
- Real corpus state, PDFs, backups, and evaluation material are ignored by Git.
