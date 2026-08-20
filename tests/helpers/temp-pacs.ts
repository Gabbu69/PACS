import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';
import { openDatabases, type DatabaseManager } from '../../src/server/db/index.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const activeSandboxes = new Set<TestPacsSandbox>();

export interface TestPacsSandbox {
  root: string;
  dataDir: string;
  storageDir: string;
  backupDir: string;
  databases: DatabaseManager;
  cleanup(): void;
}

function safeRemove(root: string): void {
  const resolved = path.resolve(root);
  const expectedBase = path.resolve(tmpdir());
  if (!resolved.startsWith(`${expectedBase}${path.sep}`) || !path.basename(resolved).startsWith('pacs-test-')) {
    throw new Error(`Refusing to remove an unexpected test path: ${resolved}`);
  }
  rmSync(resolved, { recursive: true, force: true });
}

export function createTestPacs(options: { migrate?: boolean } = {}): TestPacsSandbox {
  const root = mkdtempSync(path.join(tmpdir(), 'pacs-test-'));
  const dataDir = path.join(root, 'data');
  const storageDir = path.join(root, 'storage');
  const backupDir = path.join(root, 'backups');
  const databases = openDatabases({
    migrate: options.migrate ?? true,
    dataDir,
    storageDir,
    backupDir,
    migrationsDir: path.join(repositoryRoot, 'migrations'),
    clientDistDir: path.join(repositoryRoot, 'dist', 'client'),
  });
  let closed = false;

  const sandbox: TestPacsSandbox = {
    root,
    dataDir,
    storageDir,
    backupDir,
    databases,
    cleanup() {
      if (closed) return;
      closed = true;
      activeSandboxes.delete(sandbox);
      databases.close();
      safeRemove(root);
    },
  };
  activeSandboxes.add(sandbox);
  return sandbox;
}

afterEach(() => {
  for (const sandbox of [...activeSandboxes]) sandbox.cleanup();
});
