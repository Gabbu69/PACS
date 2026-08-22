import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  backupCorpus,
  listBackups,
  validateBackupManifest,
} from '../../src/server/backup/index.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('portable corpus backups', () => {
  it('snapshots both SQLite databases and the thesis file tree with a verifiable manifest', async () => {
    const pacs = createTestPacs();
    const thesisFile = path.join(pacs.storageDir, 'theses', '2026', 'sample.pdf');
    mkdirSync(path.dirname(thesisFile), { recursive: true });
    writeFileSync(thesisFile, Buffer.from('%PDF-1.4\n% deterministic test payload\n'));

    const summary = await backupCorpus(pacs.databases);
    const backupRoot = path.join(pacs.backupDir, summary.relativePath);
    const manifest = await validateBackupManifest(backupRoot);

    expect(manifest).toMatchObject({
      format: 'pacs-backup-v1',
      schemaVersion: 1,
      sourceRevision: summary.sourceRevision,
      applicationVersion: '1.0.0',
    });
    expect(manifest.migrationFingerprints?.operational.every((migration) => migration.sha256)).toBe(true);
    expect(manifest.migrationFingerprints?.warehouse.every((migration) => migration.sha256)).toBe(true);
    expect(manifest.files.map((file) => file.path)).toEqual([
      'data/pacs.db',
      'data/pacs_warehouse.db',
      'storage/theses/2026/sample.pdf',
    ]);
    expect(manifest.files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256))).toBe(true);
    expect(readFileSync(path.join(backupRoot, 'data', 'pacs.db')).subarray(0, 16).toString()).toBe(
      'SQLite format 3\0',
    );
    expect(readFileSync(path.join(backupRoot, 'storage', 'theses', '2026', 'sample.pdf'))).toEqual(
      readFileSync(thesisFile),
    );
    expect(await listBackups(pacs.databases)).toEqual([summary]);
  });

  it('rejects a changed payload and exposes a safe failed state in the ledger', async () => {
    const pacs = createTestPacs();
    const summary = await backupCorpus(pacs.databases);
    const backupRoot = path.join(pacs.backupDir, summary.relativePath);
    appendFileSync(path.join(backupRoot, 'data', 'pacs.db'), 'tamper');

    await expect(validateBackupManifest(backupRoot)).rejects.toMatchObject({
      code: 'BACKUP_SIZE_MISMATCH',
      status: 422,
    });
    expect(await listBackups(pacs.databases)).toEqual([
      expect.objectContaining({
        id: summary.id,
        status: 'failed',
        failureReason: expect.stringMatching(/wrong size/i),
      }),
    ]);
  });

  it('rejects manifest traversal before resolving a payload path', async () => {
    const pacs = createTestPacs();
    const summary = await backupCorpus(pacs.databases);
    const backupRoot = path.join(pacs.backupDir, summary.relativePath);
    const manifestPath = path.join(backupRoot, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      files: Array<{ path: string; sha256: string; bytes: number }>;
    };
    manifest.files[0]!.path = '../pacs.db';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    await expect(validateBackupManifest(backupRoot)).rejects.toMatchObject({
      code: 'INVALID_BACKUP_PATH',
      status: 400,
    });
  });

  it('produces the exact manifest contract accepted by the Windows restore validator', async () => {
    const pacs = createTestPacs();
    const restoreTestRoot = path.join(
      repositoryRoot,
      'backups',
      `restore-test-backend-${randomUUID()}`,
    );
    if (
      path.dirname(restoreTestRoot) !== path.join(repositoryRoot, 'backups') ||
      !path.basename(restoreTestRoot).startsWith('restore-test-backend-')
    ) {
      throw new Error(`Unsafe restore compatibility test path: ${restoreTestRoot}`);
    }
    mkdirSync(restoreTestRoot, { recursive: true });
    pacs.databases.config.backupDir = restoreTestRoot;
    try {
      const summary = await backupCorpus(pacs.databases);
      const backupRoot = path.join(restoreTestRoot, summary.relativePath);
      const result = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          path.join(repositoryRoot, 'restore-pacs.ps1'),
          '-BackupPath',
          backupRoot,
          '-ValidateOnly',
        ],
        { cwd: repositoryRoot, encoding: 'utf8' },
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(result.stdout).toMatch(/validation passed; no runtime files were changed/i);
    } finally {
      rmSync(restoreTestRoot, { recursive: true, force: true });
    }
  });
});
