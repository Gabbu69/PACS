# PACS architecture

## System context

PACS is one local Node.js process plus one browser. Express exposes the API on loopback and serves the production React build. SQLite and the local filesystem are embedded resources; no database server or background cloud service is required.

```text
Browser: React + local fonts + one-page PDF rendering
                         |
                         | HTTP on 127.0.0.1 only
                         v
Express API: validation, evidence policy, bounded local jobs
        |                         |                      |
        v                         v                      v
data/pacs.db             storage/theses/...      PQL/mining pipeline
operational records      authoritative PDFs      whitelisted execution
        |
        | verified, eligible rows only
        v
ETL extract -> normalize -> reconcile -> logged load
        |
        v
data/pacs_warehouse.db
analytical dimensions, facts, bridges, run state
```

During normal use, only `start-pacs.cmd` and the browser need to run. Import, FTS repair, ETL, similarity refresh, continuity mining, backup, and benchmark work execute as bounded jobs in the same application or a maintenance command. One in-process coordinator serializes these heavy jobs and returns `409 JOB_BUSY` with recovery guidance when another is active.

## Evidence lifecycle

1. PACS accepts a prepared PDF, validates it, hashes it, and copies it to an application-controlled path.
2. Available metadata/sections are stored with provenance such as `extracted` or `manual`; absent content remains absent.
3. A curator reviews a value against its source page/excerpt and transitions it to `verified` or back to `needs_review`.
4. Editing a verified value creates review history and resets eligibility to `needs_review`.
5. FTS, mining, and ETL consume only eligible verified structured content and curator-approved source pages.
6. Analytical and relationship outputs retain thesis/section/page traceability.
7. Continuity outputs use the fixed wording **“Candidate evidence - not a proven research gap.”**

The PDF is evidence, not a generated record. Derived scores and analytical rows can be repaired or recomputed; verification history must remain immutable.

## Operational and analytical separation

`pacs.db` is normalized for repository transactions: imports, metadata, sections, review transitions, saved PQL, audit events, and search eligibility. `pacs_warehouse.db` is separately versioned and optimized for repeatable counts, bridges, co-occurrences, and trends.

The warehouse is not a blind database copy. Each ETL run:

- records its source boundary and status;
- extracts eligible verified facts;
- normalizes stable analytical labels without inventing values;
- upserts dimensions and reconciles facts/bridges idempotently;
- records source-to-target counts and rejects inconsistent loads;
- publishes the snapshot only after validation.

Readers can continue using the last completed snapshot if a refresh fails. A failed or stale run is visible and never represented as current.

## Search, mining, and PQL

- FTS5 stores one repairable row per eligible metadata, concept, section, keyword, or approved-page evidence segment. BM25 results therefore carry a stable evidence reference, matched terms, field, page/section context, corpus revision, and distinct-thesis pagination.
- TF-IDF uses one deterministic corpus-wide vocabulary per corpus revision. Related Studies and Compare reuse that same model and cached pair score. Cosine similarity returns shared weighted terms; a score is never human confirmation.
- Frequency, co-occurrence, and year trends run against the analytical snapshot.
- PQL never evaluates input as SQL or JavaScript. The grammar produces an AST; semantic analysis resolves allowlisted fields/operators; the planner emits parameterized query operations.

Continuity mining creates versioned phrase-level candidates from verified limitations and recommendations, persists run metadata and evidence in the analytical database, and retains the mandatory non-gap disclaimer. The Evaluation Workbench freezes a corpus revision, accepts bounded local judgment JSON, records raw rankings and Precision@K numerators, and writes ignored JSON/CSV evidence artifacts.

Normal graphical screens and PQL use the same evidence policy. PQL is a reproducible alternate interface, not a security bypass.

## Resource strategy

- Stream uploads and hash/copy them without buffering a full PDF.
- Paginate repository/search results and cap PQL `LIMIT`.
- Render one PDF page at a time and lazy-load heavy routes.
- Precompute reusable document vectors after evidence changes, not on every page view.
- Use short SQLite transactions, busy timeouts, WAL, and the embedded database's single-writer boundary for write-heavy jobs.
- Keep both databases and source documents on the same local machine; do not expose file paths directly to clients.

## Trust and failure boundaries

- The network boundary is loopback HTTP; a non-loopback host value is rejected/overridden.
- The file boundary is an application-owned storage root; client paths and filenames are never trusted.
- The language boundary is PQL tokens and a whitelist, never direct SQL text.
- The evidence boundary is review eligibility; unverified content may be viewed for curation but is excluded from downstream claims.
- Database/filesystem operations can fail independently. Imports and restores use staging/rollback so a partial copy is not published as complete.

See [Security and offline operations](security-offline.md) for controls and [Data dictionary](data-dictionary.md) for persistence details.
