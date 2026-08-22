# Security and offline operations

PACS protects a local, single-computer research collection. It is not designed as an Internet-facing, LAN, multi-tenant, or high-assurance archival service. Physical Windows account security, disk protection, and permission to hold each thesis remain the operator’s responsibility.

## Localhost boundary

- Production binds only to `127.0.0.1`; `0.0.0.0`, LAN addresses, and public exposure are unsupported.
- The API uses security headers, conservative body limits, explicit content types, and bounded pagination.
- Production assets, fonts, PDF tooling, and application code are installed locally. Runtime code must not call remote APIs, CDNs, telemetry, or cloud storage.
- The local browser is part of the trusted single-user deployment. Authentication should not be represented as protection against an attacker who already controls the Windows account.

Before an offline demonstration, prepare dependencies/build once, disconnect Wi-Fi, start PACS, exercise the workflow, and inspect browser network activity for external requests. See [Evaluation protocol](evaluation.md).

## PDF import boundary

PACS accepts already prepared PDFs; it does not scan or OCR documents.

- Treat the client filename as display metadata only. Generate the stored name/path inside `storage/theses`.
- Reject traversal components, control characters, unsupported extension/signature combinations, malformed multipart requests, and files over the configured limit.
- Stream to a staging file while hashing; never buffer a full upload in memory.
- Verify the PDF signature/type before publishing the file and record SHA-256 for duplicate detection and traceability.
- On failure, remove only the exact staging file and do not create a completed database record.
- Serve a PDF only by an internal thesis/source identifier resolved under the storage root; never accept an arbitrary filesystem path.
- Browser rendering is one page at a time. PDF content remains untrusted and is never executed as application HTML/script.

## Database, evidence, and language controls

- SQLite statements are parameterized. Identifiers come from code allowlists rather than user strings.
- PQL input goes through lexer, parser, typed AST, semantic allowlist, bounded plan, and prepared execution. SQL/JavaScript/shell/filesystem evaluation is prohibited.
- FTS, mining, and ETL include only verified structured sections and curator-approved source pages.
- Editing verified evidence resets it to `needs_review` and appends immutable review history.
- Missing information remains missing; normalization cannot silently create research content.
- Similarity/continuity outputs retain evidence links and cannot be presented as plagiarism, approval, grading, or a proven gap.
- Archive records with established evidence/history instead of destructive deletion.

## Local data handling

`data/`, `storage/`, and `backups/` are excluded from Git. Keep real theses, databases, extracted text, evaluations, and backup manifests out of commits. Store the repository and runtime state in a Windows account/location with appropriate access controls. Use full-disk encryption where institution policy requires it.

Audit events should record operation, record identity, time, outcome, and safe reason codes—not passwords, full document contents, or unnecessary personal data. PACS has no reason to collect telemetry.

## Backup contract

A PACS backup is a directory beneath `backups/` with a manifest and these logical payloads:

```text
<backup>/
  manifest.json
  data/
    pacs.db
    pacs_warehouse.db
  storage/
    theses/...
```

The version 1 manifest includes application compatibility and migration fingerprints:

```json
{
  "format": "pacs-backup-v1",
  "schemaVersion": 1,
  "createdAt": "2026-08-20T00:00:00.000Z",
  "applicationVersion": "1.0.0",
  "migrationFingerprints": {
    "operational": [
      { "name": "001_core.sql", "sha256": "<64 lowercase hex characters>" }
    ],
    "warehouse": [
      { "name": "001_core.sql", "sha256": "<64 lowercase hex characters>" }
    ]
  },
  "sourceRevision": 12,
  "files": [
    { "path": "data/pacs.db", "sha256": "<64 lowercase hex characters>", "bytes": 1234 }
  ]
}
```

`sourceRevision`, `applicationVersion`, and `migrationFingerprints` may be absent when validating an older version 1 backup. File paths are relative, POSIX-style paths. The two database files are mandatory; `storage/theses/**` entries are optional when the corpus contains no stored PDFs. A backup is usable only after SQLite-consistent copies and every manifest payload pass regular-file, allowlist, byte-length, and SHA-256 validation. Compatibility metadata assists diagnosis but never replaces post-restore migration and SQLite integrity checks. Unknown or invalid backup state is displayed as unknown/failed, never silently upgraded to verified.

Keep at least two generations on a separate permitted local medium when possible. Never treat a backup as verified until a restore drill succeeds.

## Safe restore

Stop PACS before restore. Run:

```powershell
.\restore-pacs.ps1 -BackupPath .\backups\<backup-folder>
```

Use `-ValidateOnly` first to check the manifest, allowlisted paths, byte lengths, and SHA-256 values without changing runtime files.

The restore operation must:

1. resolve the repository, backup, `data`, `storage`, and `backups` paths absolutely;
2. reject a source outside `backups`, a source inside a destination, links/reparse points, unknown manifest versions, missing files, extra traversal paths, or checksum/size mismatch;
3. refuse while the local health endpoint indicates PACS is running;
4. copy/validate the backup into staging without changing live state;
5. move the current database files and `storage/theses` payload into a timestamped `pre-restore-*` safety directory while preserving tracked demo fixtures;
6. publish the staged databases and thesis payload;
7. run migrations/integrity checks after publication;
8. roll back to the safety copy if publication or validation fails.

Do not manually overwrite an open SQLite file. Preserve the pre-restore safety copy until the application and representative PDFs/search/analytics have been checked.

## Incident response

- **Unexpected network listening/request:** stop PACS, preserve logs, inspect host configuration and production assets, and do not continue the offline claim.
- **Suspect import:** archive/quarantine the exact stored file and record; do not open it outside a controlled PDF viewer or delete history silently.
- **Database integrity failure:** stop writes, make a filesystem-level safety copy, use the last verified backup, and retain the failed state for diagnosis.
- **Lost verification traceability:** mark affected derived outputs stale and exclude them until evidence is reviewed/rebuilt.
- **Lost or stolen device:** follow institution privacy response policy; PACS cannot compensate for an unprotected Windows account/disk.

## Explicit non-claims

Passing automated tests does not prove absence of vulnerabilities, offline behavior, successful restore, safe handling of every PDF, or performance on the target laptop. Record those manual checks separately and state any unverified boundary.
