# PACS defense and demo guide

## Prepare once while Internet access is available

1. Install Node.js `>=24.15 <25` and dependencies with `npm ci`.
2. Copy `.env.example` to `.env`; keep `PACS_HOST=127.0.0.1`.
3. Put exactly 12 permitted searchable PDFs in `storage/demo-fixtures/`.
4. Run `npm run setup:demo`.
5. Run `npm run verify` and save the console output with the date/commit.
6. Run `npm run build`, then rehearse `start-pacs.cmd` with Wi-Fi disconnected.

The fixture set must be synthetic or explicitly permitted. Do not put confidential theses in the repository. Setup records a content hash and reconciles reruns so a fixture is not duplicated merely because it was renamed.

## Pre-defense checklist

- Back up the current corpus from Backup/Settings.
- Confirm both databases and the expected thesis files exist locally.
- Confirm the 12-fixture demo state and any separately permitted evaluation corpus are visibly labeled.
- Close memory-heavy programs and unnecessary browser tabs.
- Disable Wi-Fi only after opening any non-PACS presentation materials needed for the defense.
- Start PACS with `start-pacs.cmd`; confirm `http://127.0.0.1:4317/api/v1/health` is healthy.
- Keep the server terminal visible so errors are observable; do not close it during the demo.

## Suggested 10-minute walkthrough

### 1. Boundary and repository (2 minutes)

Open the dashboard and state: PACS works locally, prepared PDFs are authoritative, and missing fields stay missing. Open a thesis, its local PDF, and a structured section. Show provenance, page/excerpt traceability, and review state.

Edit a verified value in the demo record. Show that it returns to `needs_review` and retains history. Explain that it is therefore excluded from verified-only downstream evidence until reviewed again.

### 2. Search and mining (2 minutes)

Search for a known fixture term. Show BM25-ranked results and a source excerpt/page. Open Related Studies and point to shared weighted terms/fields behind the cosine score. State that similarity is computed evidence, not plagiarism detection or human confirmation.

### 3. Warehouse and analytics (2 minutes)

Run or show the latest ETL snapshot. Identify the source boundary, transformation status, reconciliation counts, and separate warehouse database. Open one frequency/co-occurrence/year trend and trace a value back to eligible source records.

Run ETL again without changing evidence and show the idempotent reconciliation rather than duplicated facts.

### 4. PQL compiler/interpreter (2 minutes)

Run a valid example:

```text
FIND RESEARCH
WHERE year >= 2023
  AND text MATCHES "offline"
SORT BY relevance DESC
LIMIT 10
```

Show tokens/AST/controlled plan if exposed by the console, then results. Run an invalid field/operator and an unterminated string to show precise diagnostics. Explain that PQL is compiled to an allowlisted parameterized plan, never executed as SQL or JavaScript.

### 5. Academic continuity and offline proof (2 minutes)

Open a continuity signal and its supporting excerpts/pages. Read the required label exactly: **“Candidate evidence - not a proven research gap.”** Explain that advisers/researchers decide what it means.

Show Wi-Fi is disconnected, refresh PACS, open another PDF page, and repeat a query. End with the latest backup state and the prototype limitations: small permitted corpus, no OCR, no cloud, and no target-hardware claim unless measured.

## Recovery during a demo

- If the page does not load, inspect the server terminal, confirm the URL/port, and retry `/api/v1/health`.
- If an analytical view is stale, keep the last complete snapshot visible and show the failed/stale status; do not claim it is current.
- If one fixture fails import, preserve the failure message and continue with already imported records; never bypass file validation.
- If the demo state is corrupted, stop PACS and use `restore-pacs.ps1` with a validated rehearsal backup. Do not restore while the server is running.

## Evidence to retain after the defense

Record the PACS commit, build/test output, corpus manifest hash, browser/offline checklist, hardware details, timings, ETL reconciliation, and any failures. Automated verification, manual browser/offline QA, target-device measurement, and GitHub publication are separate evidence categories.
