import path from 'node:path';

export interface PacsConfig {
  host: '127.0.0.1';
  port: number;
  maxUploadBytes: number;
  dataDir: string;
  storageDir: string;
  backupDir: string;
  migrationsDir: string;
  clientDistDir: string;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(overrides: Partial<PacsConfig> = {}): PacsConfig {
  const root = process.cwd();
  const requestedHost = process.env.PACS_HOST;
  if (requestedHost && requestedHost !== '127.0.0.1') {
    throw new Error('PACS_HOST must be 127.0.0.1; PACS is intentionally localhost-only.');
  }

  const maxUploadMiB = positiveInteger(process.env.PACS_MAX_UPLOAD_MIB, 50);
  return {
    port: positiveInteger(process.env.PACS_PORT, 4317),
    maxUploadBytes: maxUploadMiB * 1024 * 1024,
    dataDir: path.resolve(root, process.env.PACS_DATA_DIR ?? './data'),
    storageDir: path.resolve(root, process.env.PACS_STORAGE_DIR ?? './storage'),
    backupDir: path.resolve(root, process.env.PACS_BACKUP_DIR ?? './backups'),
    migrationsDir: path.resolve(root, 'migrations'),
    clientDistDir: path.resolve(root, 'dist/client'),
    ...overrides,
    host: '127.0.0.1',
  };
}

export function nodeVersionIsSupported(version = process.versions.node): boolean {
  const [major = 0, minor = 0] = version.split('.').map((part) => Number.parseInt(part, 10));
  return major === 24 && minor >= 15;
}
