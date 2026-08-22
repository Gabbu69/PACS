# PACS Product Boundary

PACS (Platform for Academic Continuity and Search) is a single-operator, localhost-only research desk for preserving permitted thesis PDFs, verifying source-linked fields, retrieving approved evidence, and examining explainable continuity candidates.

## Product promise

- The preserved PDF remains authoritative.
- Structured content records provenance and human review separately.
- Search, mining, and ETL use only verified sections or approved source pages.
- Computed similarity is not a human-confirmed research relationship.
- Continuity candidates are evidence for investigation, not proven research gaps.
- Synthetic records demonstrate function and never stand in for institutional evaluation.

## Defense scope

The defense build includes secure local PDF ingestion, verification, evidence-segment FTS5/BM25 search, corpus-wide TF-IDF/cosine similarity, a separate versioned SQLite warehouse, phrase-level continuity candidates, PQL, local evaluation artifacts, and validated backups.

It deliberately excludes OCR, cloud services, authentication, LAN access, embeddings, LLMs, plagiarism detection, automatic title or gap generation, and automatic academic decisions.

## Acceptance boundary

Automated verification proves software behavior on the development machine. Offline acceptance, a full recovery drill, real-corpus relevance results, and 4 GB Pentium performance must be recorded separately and must not be claimed before measurement.
