# PACS evaluation protocol

This protocol evaluates the implemented prototype, not the scientific quality of archived theses and not the existence of research gaps. Results must identify the exact PACS commit, corpus manifest, hardware, operating system, Node version, database state, and test date.

## Corpus controls

Use two clearly separated corpora:

1. **Synthetic demo corpus:** the 12 permitted fixtures used for repeatable functional testing and defense rehearsal.
2. **Evaluation corpus:** approximately 20–30 permitted undergraduate theses, included only with the institution/adviser’s approval.

Record each corpus in a local, non-committed manifest containing a stable document identifier, SHA-256, permission/synthetic status, searchable-text availability, and available ground-truth fields. Missing metadata remains missing. Never commit the real PDFs, extracted text, databases, manifests containing sensitive data, or human judgments.

Freeze the corpus and verification states before comparing runs. Do not mix synthetic and real results or generalize findings from this small prototype to the institution.

## Offline Evaluation Workbench

The `/evaluation` screen accepts a bounded local `EvaluationJudgmentSet`, requires an exact current corpus revision, and executes deterministic search and related-pair cases. It records the Git commit, corpus-manifest SHA-256, algorithm versions, raw rankings, and Precision@1/3/5/10 numerators. Outputs are written beneath the Git-ignored `data/evaluation/<run-id>/` directory as JSON and CSV.

The synthetic corpus is suitable for workflow verification only. Final thesis relevance claims require a permitted real corpus and adviser-approved judgments whose thresholds were registered before results were visible. Related-pair judgments are preserved as human labels; PACS does not manufacture a pass/fail threshold from a cosine score.

## Repository and evidence handling

Measure:

- import success rate = completed imports / attempted eligible PDFs;
- duplicate detection by importing the same bytes under the same and a different filename;
- metadata completeness by field, with “missing in source” separate from extraction/review failure;
- source traceability = eligible indexed/warehouse values with a resolvable thesis, section, and page/excerpt reference / all eligible values;
- review-transition correctness, including reset to `needs_review` after editing a verified value;
- rejection behavior for wrong signatures, oversized uploads, path-like names, malformed requests, and unsupported documents.

Report counts and failure reasons. A rejected unsafe file is a successful control, not an import failure.

## Search and related-study ranking

Create query topics from the corpus without using the system ranking as ground truth. For each query, have the authorized reviewer label candidate documents as relevant/not relevant and record the criteria.

For FTS and related-study lists:

- report Precision@1, Precision@3, Precision@5, and Precision@10 where the corpus has enough candidates;
- report the number of judged candidates and ties;
- manually inspect selected high, middle, and low similarity pairs;
- verify that every result explanation points to real shared fields/terms and source evidence;
- keep computed similarity distinct from a human-confirmed relationship.

Formula:

```text
Precision@K = relevant documents in the first K results / K
```

Do not choose a pass threshold after seeing the results. If an adviser requires a threshold, register it before the final run and report confidence limits or raw numerators with the score.

## Warehouse and ETL

For every evaluated run, preserve the ETL run identifier and reconciliation report. Check:

- operational eligible counts against warehouse facts/bridges by thesis and entity;
- referential integrity and absence of orphan dimension keys;
- normalization examples against the documented transformation rules;
- transformation-log completeness and source watermark;
- idempotency: a second run over unchanged sources produces the same published counts/content fingerprint;
- change handling: verification, edit, archive, and re-verification are reflected on the next successful run;
- failure handling: an interrupted/rejected refresh leaves the last complete snapshot readable and marks state stale/failed.

The evaluation must not count an operational-table copy as warehousing evidence. Demonstrate dimensions/facts or bridges, a controlled transform, reconciliation, and an independently migrated analytical database.

## PQL

Maintain a versioned test matrix with:

- tokenization for every keyword, operator, string escape, number, and source position;
- parser precedence (`AND` binds more tightly than `OR`) and parenthesized overrides;
- AST snapshots for representative valid queries;
- semantic errors for unknown fields, invalid field/operator pairs, invalid sort fields, out-of-range years/limits, and type mismatches;
- interpreter agreement with equivalent graphical filters;
- injection controls containing SQL, JavaScript, shell, traversal, comments, and unterminated strings;
- stable, user-facing diagnostics containing a code and source span;
- deterministic ordering and bounded result sizes.

Record passed/total cases by layer. A parser rejection alone does not establish safe execution; semantic allowlisting and prepared execution must also be demonstrated.

## Performance and stability

Use `npm run benchmark` for a reproducible local read-path sample, then run the broader protocol on the target laptop. The command currently measures database open/integrity checks, PQL compilation/execution, analytics reads, and—when eligible records exist—FTS, TF-IDF, and a cosine pair. It deliberately does not mutate the corpus or claim to measure HTTP cold start, PDF import, ETL refresh, browser memory, or sustained stability; collect those observations separately below. Before measuring, record CPU, RAM, storage type, Windows build, Node version, corpus count/bytes, and PACS commit.

Measure at minimum:

- cold start until `/api/v1/health` is ready;
- warm repository/search/PQL response time;
- one PDF import and text-extraction time;
- ETL full refresh and unchanged rerun time;
- related-study calculation time;
- representative analytical-query time;
- PACS Node-process working set and whole-system available memory;
- stability during repeated search/PQL/import-safe operations.

Use one cold run and at least five warm repetitions. Report median, minimum, maximum, and individual samples rather than only the best value. Close unrelated programs, document browser tabs, and keep power mode consistent. Do not label development-server timing as production performance.

The repository’s automated tests and a benchmark on another machine do **not** verify the stated 4 GB Pentium target. That claim remains unverified until this protocol is executed there.

## Offline reliability

After dependencies and the production build are prepared:

1. Stop PACS and disconnect Wi-Fi/Ethernet.
2. Start with `start-pacs.cmd`.
3. Confirm health and navigate every defense screen.
4. Import a permitted prepared PDF, review evidence, search, open the local PDF, run similarity, refresh ETL, view analytics, and execute valid/invalid PQL.
5. Inspect browser developer tools for failed external requests.
6. Stop and restart PACS; confirm persistence.
7. Record pass/fail, screenshots, timings, and unexpected network attempts.

This is a manual acceptance test and must be reported separately from `npm run verify`.

## Optional usability study

Only perform a human usability evaluation after adviser/ethics approval. Predefine participants, tasks, consent, instrument, and analysis. Avoid implying that a convenience sample proves institutional usability.

## Result report

For every result include:

```text
Question / metric:
Commit and build:
Corpus and eligibility boundary:
Hardware / OS / Node:
Procedure and repetitions:
Raw observations:
Calculated result:
Failures / exclusions:
Interpretation:
Limitations:
Evidence artifact location:
```

Preserve raw observations locally, redact sensitive content, and distinguish measured evidence from expectation.

Start from [`evaluation-judgment-template.json`](evaluation-judgment-template.json), replace the placeholder revision and identifiers with the frozen local corpus values, and keep completed judgment files out of Git.
