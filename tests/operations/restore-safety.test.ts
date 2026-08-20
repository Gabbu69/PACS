import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const backupsRoot = path.join(repositoryRoot, 'backups');
const createdDirectories: string[] = [];

function safeCleanup(directory: string): void {
  const resolved = path.resolve(directory);
  if (
    path.dirname(resolved) !== path.resolve(backupsRoot) ||
    !path.basename(resolved).startsWith('restore-test-')
  ) {
    throw new Error(`Refusing test cleanup outside the restore-test backup boundary: ${resolved}`);
  }
  rmSync(resolved, { recursive: true, force: true });
}

function sha256(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function runValidation(backupDirectory: string) {
  return spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(repositoryRoot, 'restore-pacs.ps1'),
      '-BackupPath',
      backupDirectory,
      '-ValidateOnly',
    ],
    { cwd: repositoryRoot, encoding: 'utf8' },
  );
}

function createBackupFixture(): string {
  const root = path.join(backupsRoot, `restore-test-${randomUUID()}`);
  createdDirectories.push(root);
  const data = path.join(root, 'data');
  mkdirSync(data, { recursive: true });
  const operational = path.join(data, 'pacs.db');
  const warehouse = path.join(data, 'pacs_warehouse.db');
  writeFileSync(operational, 'synthetic operational backup bytes');
  writeFileSync(warehouse, 'synthetic warehouse backup bytes');
  const files = [operational, warehouse].map((filePath) => ({
    path: `data/${path.basename(filePath)}`,
    sha256: sha256(filePath),
    bytes: readFileSync(filePath).byteLength,
  }));
  writeFileSync(
    path.join(root, 'manifest.json'),
    JSON.stringify({
      format: 'pacs-backup-v1',
      schemaVersion: 1,
      createdAt: '2026-08-20T00:00:00.000Z',
      files,
    }),
  );
  return root;
}

afterEach(() => {
  for (const directory of createdDirectories.splice(0)) safeCleanup(directory);
});

describe('restore boundary validation', () => {
  it('accepts an intact allowlisted manifest without changing runtime files', () => {
    const backup = createBackupFixture();
    const result = runValidation(backup);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toMatch(/validation passed; no runtime files were changed/i);
  });

  it('rejects checksum tampering', () => {
    const backup = createBackupFixture();
    writeFileSync(path.join(backup, 'data', 'pacs.db'), 'tampered bytes');
    const result = runValidation(backup);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toMatch(/byte-length mismatch|SHA-256 mismatch/i);
  });

  it('rejects a backup path outside the repository backup directory', () => {
    const result = runValidation(path.parse(repositoryRoot).root);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toMatch(/must stay beneath/i);
  });
});
