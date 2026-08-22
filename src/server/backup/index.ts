import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { backup as sqliteBackup } from 'node:sqlite';
import type { BackupSummary } from '../../shared/api.js';
import { getCorpusRevision, writeAuditEvent } from '../audit.js';
import type { DatabaseManager } from '../db/index.js';
import { AppError } from '../errors.js';

export interface BackupManifestFile {
  path: string;
  sha256: string;
  bytes: number;
}

export interface BackupManifest {
  format: 'pacs-backup-v1';
  schemaVersion: 1;
  createdAt: string;
  sourceRevision?: number;
  applicationVersion?: string;
  migrationFingerprints?: {
    operational: Array<{ name: string; sha256: string | null }>;
    warehouse: Array<{ name: string; sha256: string | null }>;
  };
  files: BackupManifestFile[];
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

function safeChild(root: string, relativePath: string): string {
  if (
    !relativePath ||
    relativePath.includes('\\') ||
    path.posix.isAbsolute(relativePath) ||
    relativePath.split('/').some((part) => part === '..' || part === '' || part === '.')
  ) {
    throw new AppError(400, 'INVALID_BACKUP_PATH', `Unsafe backup path ${JSON.stringify(relativePath)}.`);
  }
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(root, ...relativePath.split('/'));
  if (!resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new AppError(400, 'INVALID_BACKUP_PATH', 'Backup entry escapes its backup directory.');
  }
  return resolved;
}

async function copyThesisTree(sourceRoot: string, targetRoot: string): Promise<string[]> {
  const copied: string[] = [];
  const sourceTheses = path.join(sourceRoot, 'theses');
  try {
    await stat(sourceTheses);
  } catch {
    return copied;
  }
  const walk = async (current: string): Promise<void> => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const source = path.join(current, entry.name);
      const relativeFromStorage = path.relative(sourceRoot, source);
      const relativeBackupPath = `storage/${relativeFromStorage.split(path.sep).join('/')}`;
      if (entry.isSymbolicLink()) throw new AppError(422, 'BACKUP_SYMLINK', 'Symlinks are not permitted in PACS backups.');
      if (entry.isDirectory()) {
        await walk(source);
      } else if (entry.isFile()) {
        const target = safeChild(targetRoot, relativeBackupPath);
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(source, target);
        copied.push(relativeBackupPath);
      }
    }
  };
  await walk(sourceTheses);
  return copied;
}

function backupId(createdAt: string): string {
  return `${createdAt.replace(/[-:.]/g, '').replace('Z', 'Z')}-${randomUUID().slice(0, 8)}`;
}

export async function backupCorpus(manager: DatabaseManager): Promise<BackupSummary> {
  const createdAt = new Date().toISOString();
  const id = backupId(createdAt);
  const backupRoot = path.resolve(manager.config.backupDir, id);
  const configuredRoot = path.resolve(manager.config.backupDir);
  if (!backupRoot.startsWith(`${configuredRoot}${path.sep}`)) throw new AppError(500, 'BACKUP_PATH', 'Backup path resolution failed.');
  const databaseDirectory = path.join(backupRoot, 'data');
  await mkdir(databaseDirectory, { recursive: true });
  try {
    const operationalTarget = path.join(databaseDirectory, 'pacs.db');
    const warehouseTarget = path.join(databaseDirectory, 'pacs_warehouse.db');
    await sqliteBackup(manager.operational, operationalTarget);
    await sqliteBackup(manager.warehouse, warehouseTarget);
    const relativeFiles = [
      'data/pacs.db',
      'data/pacs_warehouse.db',
      ...(await copyThesisTree(manager.config.storageDir, backupRoot)),
    ].sort();
    const files: BackupManifestFile[] = [];
    for (const relativePath of relativeFiles) {
      const absolutePath = safeChild(backupRoot, relativePath);
      const fileStat = await lstat(absolutePath);
      if (!fileStat.isFile() || fileStat.isSymbolicLink()) throw new AppError(422, 'BACKUP_FILE_TYPE', 'Backup sources must be regular files.');
      files.push({ path: relativePath, sha256: await sha256File(absolutePath), bytes: fileStat.size });
    }
    const sourceRevision = getCorpusRevision(manager.operational);
    const manifest: BackupManifest = {
      format: 'pacs-backup-v1',
      schemaVersion: 1,
      createdAt,
      sourceRevision,
      applicationVersion: '1.0.0',
      migrationFingerprints: {
        operational: manager.operational
          .prepare('SELECT name, sha256 FROM schema_migrations ORDER BY name')
          .all() as unknown as Array<{ name: string; sha256: string | null }>,
        warehouse: manager.warehouse
          .prepare('SELECT name, sha256 FROM schema_migrations ORDER BY name')
          .all() as unknown as Array<{ name: string; sha256: string | null }>,
      },
      files,
    };
    const manifestPath = path.join(backupRoot, 'manifest.json');
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    const manifestHash = await sha256File(manifestPath);
    writeAuditEvent(manager.operational, {
      eventType: 'backup.created',
      entityType: 'backup',
      entityId: id,
      corpusRevision: sourceRevision,
      details: { fileCount: files.length, totalBytes: files.reduce((sum, file) => sum + file.bytes, 0) },
    });
    return {
      id,
      createdAt,
      sourceRevision,
      relativePath: id,
      fileCount: files.length,
      totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
      status: 'verified',
      manifestHash,
      applicationVersion: manifest.applicationVersion,
    };
  } catch (error) {
    await rm(backupRoot, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export async function validateBackupManifest(backupRoot: string): Promise<BackupManifest> {
  const manifestPath = path.join(path.resolve(backupRoot), 'manifest.json');
  const manifestStat = await lstat(manifestPath).catch(() => null);
  if (!manifestStat?.isFile() || manifestStat.isSymbolicLink()) {
    throw new AppError(422, 'BACKUP_MANIFEST_MISSING', 'Backup manifest is missing or unsafe.');
  }
  let value: unknown;
  try {
    value = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    throw new AppError(422, 'BACKUP_MANIFEST_INVALID', 'Backup manifest is not valid JSON.', { cause: error });
  }
  const manifest = value as Partial<BackupManifest>;
  if (manifest.format !== 'pacs-backup-v1' || manifest.schemaVersion !== 1 || !Array.isArray(manifest.files)) {
    throw new AppError(422, 'BACKUP_FORMAT', 'Unsupported PACS backup format.');
  }
  const seen = new Set<string>();
  for (const file of manifest.files) {
    if (!file || typeof file.path !== 'string' || typeof file.sha256 !== 'string' || typeof file.bytes !== 'number') {
      throw new AppError(422, 'BACKUP_ENTRY', 'Backup manifest contains an invalid file entry.');
    }
    if (seen.has(file.path)) throw new AppError(422, 'BACKUP_DUPLICATE_ENTRY', 'Backup manifest contains duplicate paths.');
    seen.add(file.path);
    const absolutePath = safeChild(backupRoot, file.path);
    const fileStat = await lstat(absolutePath).catch(() => null);
    if (!fileStat?.isFile() || fileStat.isSymbolicLink()) throw new AppError(422, 'BACKUP_FILE_MISSING', `Backup file ${file.path} is missing or unsafe.`);
    if (fileStat.size !== file.bytes) throw new AppError(422, 'BACKUP_SIZE_MISMATCH', `Backup file ${file.path} has the wrong size.`);
    if ((await sha256File(absolutePath)) !== file.sha256) {
      throw new AppError(422, 'BACKUP_HASH_MISMATCH', `Backup file ${file.path} failed its SHA-256 check.`);
    }
  }
  for (const required of ['data/pacs.db', 'data/pacs_warehouse.db']) {
    if (!seen.has(required)) throw new AppError(422, 'BACKUP_DATABASE_MISSING', `Backup is missing ${required}.`);
  }
  return manifest as BackupManifest;
}

export async function listBackups(manager: DatabaseManager): Promise<BackupSummary[]> {
  const entries = await readdir(manager.config.backupDir, { withFileTypes: true }).catch(() => []);
  const summaries: BackupSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const root = path.join(manager.config.backupDir, entry.name);
    try {
      const manifest = await validateBackupManifest(root);
      summaries.push({
        id: entry.name,
        createdAt: manifest.createdAt,
        sourceRevision: manifest.sourceRevision ?? 0,
        relativePath: entry.name,
        fileCount: manifest.files.length,
        totalBytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0),
        status: 'verified',
        manifestHash: await sha256File(path.join(root, 'manifest.json')),
        applicationVersion: manifest.applicationVersion,
      });
    } catch (error) {
      const entryStat = await stat(root).catch(() => null);
      summaries.push({
        id: entry.name,
        createdAt: entryStat?.mtime.toISOString() ?? new Date(0).toISOString(),
        sourceRevision: 0,
        relativePath: entry.name,
        fileCount: 0,
        totalBytes: 0,
        status: 'failed',
        failureReason: error instanceof AppError ? error.message : 'Manifest validation failed.',
      });
    }
  }
  return summaries.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}
