import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig, type PacsConfig } from '../config.js';
import { runMigrations } from './migrations.js';

export interface SqliteCapabilities {
  version: string;
  foreignKeys: boolean;
  fts5: boolean;
  json: boolean;
}

export interface DatabaseManager {
  operational: DatabaseSync;
  warehouse: DatabaseSync;
  operationalPath: string;
  warehousePath: string;
  migrationsDir: string;
  config: PacsConfig;
  capabilities: SqliteCapabilities;
  close(): void;
}

export interface OpenDatabaseOptions extends Partial<PacsConfig> {
  migrate?: boolean;
}

function configureDatabase(database: DatabaseSync): void {
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA journal_mode = WAL');
  database.exec('PRAGMA synchronous = NORMAL');
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec('PRAGMA temp_store = MEMORY');
}

export function checkSqliteCapabilities(database: DatabaseSync): SqliteCapabilities {
  const version = (database.prepare('SELECT sqlite_version() AS version').get() as { version: string })
    .version;
  const foreignKeys =
    (database.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys === 1;
  const fts5 = (() => {
    try {
      database.exec('CREATE VIRTUAL TABLE temp.__pacs_fts_probe USING fts5(value)');
      database.exec('DROP TABLE temp.__pacs_fts_probe');
      return true;
    } catch {
      return false;
    }
  })();
  const json = (() => {
    try {
      return (database.prepare("SELECT json_valid('{}') AS valid").get() as { valid: number }).valid === 1;
    } catch {
      return false;
    }
  })();
  return { version, foreignKeys, fts5, json };
}

export function openDatabases(options: OpenDatabaseOptions = {}): DatabaseManager {
  const { migrate = true, ...overrides } = options;
  const config = loadConfig(overrides);
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(config.storageDir, { recursive: true });
  mkdirSync(config.backupDir, { recursive: true });

  const operationalPath = path.join(config.dataDir, 'pacs.db');
  const warehousePath = path.join(config.dataDir, 'pacs_warehouse.db');
  const operational = new DatabaseSync(operationalPath);
  const warehouse = new DatabaseSync(warehousePath);
  configureDatabase(operational);
  configureDatabase(warehouse);
  const capabilities = checkSqliteCapabilities(operational);
  if (!capabilities.foreignKeys || !capabilities.fts5 || !capabilities.json) {
    operational.close();
    warehouse.close();
    throw new Error(
      `Required SQLite capabilities unavailable: ${JSON.stringify(capabilities)}. ` +
        'PACS requires foreign keys, JSON functions, and FTS5.',
    );
  }

  let closed = false;
  const manager: DatabaseManager = {
    operational,
    warehouse,
    operationalPath,
    warehousePath,
    migrationsDir: config.migrationsDir,
    config,
    capabilities,
    close() {
      if (closed) return;
      closed = true;
      operational.close();
      warehouse.close();
    },
  };

  if (migrate) runMigrations(manager);
  return manager;
}

export function closeDatabases(manager: DatabaseManager): void {
  manager.close();
}

export function withTransaction<T>(database: DatabaseSync, work: () => T): T {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export { runMigrations, runMigrationSet } from './migrations.js';
