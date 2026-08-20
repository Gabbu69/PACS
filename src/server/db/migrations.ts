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

export function runMigrationSet(database: DatabaseSync, directory: string): string[] {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    ) STRICT;
  `);
  const applied = new Set(
    (database.prepare('SELECT name FROM schema_migrations').all() as Array<{ name: string }>).map(
      (row) => row.name,
    ),
  );
  const newlyApplied: string[] = [];

  for (const file of migrationFiles(directory)) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(directory, file), 'utf8');
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(sql);
      database
        .prepare('INSERT INTO schema_migrations(name, applied_at) VALUES (?, ?)')
        .run(file, new Date().toISOString());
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
