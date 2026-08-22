import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { DatabaseManager } from './index.js';

function migrationFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^\d+_[a-z0-9_-]+\.sql$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
}

function migrationChecksum(sql: string): string {
  return createHash('sha256').update(sql, 'utf8').digest('hex');
}

export function runMigrationSet(database: DatabaseSync, directory: string): string[] {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      sha256 TEXT,
      applied_at TEXT NOT NULL
    ) STRICT;
  `);
  const migrationColumns = database.prepare('PRAGMA table_info(schema_migrations)').all() as Array<{ name: string }>;
  if (!migrationColumns.some((column) => column.name === 'sha256')) {
    database.exec('ALTER TABLE schema_migrations ADD COLUMN sha256 TEXT');
  }
  const applied = new Map(
    (database.prepare('SELECT name, sha256 FROM schema_migrations').all() as Array<{ name: string; sha256: string | null }>).map(
      (row) => [row.name, row.sha256] as const,
    ),
  );
  const newlyApplied: string[] = [];

  for (const file of migrationFiles(directory)) {
    const sql = readFileSync(path.join(directory, file), 'utf8');
    const sha256 = migrationChecksum(sql);
    if (applied.has(file)) {
      const recorded = applied.get(file);
      if (recorded && recorded !== sha256) {
        throw new Error(`Applied migration ${file} does not match its recorded SHA-256 checksum.`);
      }
      if (!recorded) {
        database.prepare('UPDATE schema_migrations SET sha256 = ? WHERE name = ?').run(sha256, file);
      }
      continue;
    }
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(sql);
      database
        .prepare('INSERT INTO schema_migrations(name, sha256, applied_at) VALUES (?, ?, ?)')
        .run(file, sha256, new Date().toISOString());
      database.exec('COMMIT');
      newlyApplied.push(file);
    } catch (error) {
      database.exec('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${error instanceof Error ? error.message : error}`, {
        cause: error,
      });
    }
  }
  return newlyApplied;
}

export function runMigrations(manager: DatabaseManager, migrationsDir = manager.migrationsDir): {
  operational: string[];
  warehouse: string[];
} {
  return {
    operational: runMigrationSet(manager.operational, path.join(migrationsDir, 'operational')),
    warehouse: runMigrationSet(manager.warehouse, path.join(migrationsDir, 'warehouse')),
  };
}
