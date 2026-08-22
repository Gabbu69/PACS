import { describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/server/db/index.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

describe('SQLite foundation', () => {
  it('migrates the operational and warehouse databases independently and idempotently', () => {
    const pacs = createTestPacs();

    expect(
      pacs.databases.operational
        .prepare('SELECT name FROM schema_migrations ORDER BY name')
        .all()
        .map((row) => (row as { name: string }).name),
    ).toEqual(['001_core.sql', '002_fts.sql', '003_mining_cache.sql', '004_evidence_search.sql']);
    expect(
      pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM schema_migrations WHERE sha256 IS NULL')
        .get(),
    ).toEqual({ count: 0 });
    expect(
      pacs.databases.warehouse
        .prepare('SELECT name FROM schema_migrations ORDER BY name')
        .all()
        .map((row) => (row as { name: string }).name),
    ).toEqual(['001_core.sql', '002_continuity_runs.sql']);

    expect(runMigrations(pacs.databases)).toEqual({ operational: [], warehouse: [] });
  });

  it('enables the required embedded SQLite capabilities', () => {
    const pacs = createTestPacs();
    expect(pacs.databases.capabilities).toMatchObject({
      foreignKeys: true,
      fts5: true,
      json: true,
    });
    expect(
      (pacs.databases.operational.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number })
        .foreign_keys,
    ).toBe(1);
    expect(
      (pacs.databases.operational.prepare('PRAGMA quick_check').get() as { quick_check: string })
        .quick_check,
    ).toBe('ok');
    expect(
      (pacs.databases.warehouse.prepare('PRAGMA quick_check').get() as { quick_check: string })
        .quick_check,
    ).toBe('ok');
  });

  it('keeps operational evidence and analytical tables in separate files', () => {
    const pacs = createTestPacs();
    const operationalTables = pacs.databases.operational
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
      .all()
      .map((row) => (row as { name: string }).name);
    const warehouseTables = pacs.databases.warehouse
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
      .all()
      .map((row) => (row as { name: string }).name);

    expect(operationalTables).toContain('theses');
    expect(operationalTables).toContain('thesis_fts');
    expect(operationalTables).not.toContain('warehouse_snapshots');
    expect(warehouseTables).toContain('warehouse_snapshots');
    expect(warehouseTables).not.toContain('theses');
  });
});
