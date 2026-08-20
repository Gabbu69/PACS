# PACS Engineering Rules

PACS is a single-computer, localhost-only thesis application. Keep every production feature usable after Wi-Fi is disconnected and bind only to `127.0.0.1`.

## Fixed boundaries

- Target Node `>=24.15 <25`, TypeScript, React, Express, official `node:sqlite`, and locally stored PDFs.
- Keep operational data in `data/pacs.db` and analytical snapshots in the separately migrated `data/pacs_warehouse.db`.
- Do not add Docker, cloud services, remote databases, CDNs, telemetry, OCR, embeddings, LLMs, plagiarism detection, or LAN/multi-user behavior.
- Optimize for the stated 4 GB RAM/Pentium target: stream files, serialize expensive jobs, paginate lists, lazy-load heavy routes, and render one PDF page at a time.
- Do not claim target-hardware performance until it has been measured on that device.

## Evidence and safety

- Never invent missing metadata or research content. Preserve `extracted` versus `manual` provenance separately from review state.
- Editing a verified value must reset it to `needs_review` and retain immutable verification history.
- Only verified structured sections and curator-approved source pages may enter search, mining, or ETL.
- Candidate continuity signals must link to excerpts/pages and say `Candidate evidence - not a proven research gap`.
- Computed similarity is not a human-confirmed relationship. Never imply approval, grading, plagiarism, or a proven gap.
- Keep synthetic and real corpora explicitly marked and separately selectable. Never commit real theses, local databases, backups, or sensitive content.
- PQL must follow lexer -> parser -> AST -> semantics -> whitelisted plan -> prepared execution. Never evaluate PQL as SQL, JavaScript, shell, or filesystem syntax.
- Archive verified research instead of destructively deleting it.

## Change quality

- Add numbered SQL migrations for schema changes and tests for evidence boundaries, migrations, FTS, ETL/mining, PQL, and import security.
- Keep the production runtime free of external network requests and remote font/assets.
- Run `npm run verify` before publishing. Report functional verification separately from browser, offline, Windows launcher, target-device, and remote publication evidence.
