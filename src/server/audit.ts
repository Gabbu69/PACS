import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export function getCorpusRevision(database: DatabaseSync): number {
  return (database.prepare('SELECT source_revision FROM corpus_state WHERE singleton = 1').get() as {
    source_revision: number;
  }).source_revision;
}

export function bumpCorpusRevision(database: DatabaseSync): number {
  const now = new Date().toISOString();
  database
    .prepare(
      `UPDATE corpus_state
       SET source_revision = source_revision + 1, updated_at = ? WHERE singleton = 1`,
    )
    .run(now);
  return getCorpusRevision(database);
}

export type DerivedRevisionKind = 'fts_revision' | 'mining_revision' | 'warehouse_revision';

export function markDerivedRevision(
  database: DatabaseSync,
  kind: DerivedRevisionKind,
  sourceRevision = getCorpusRevision(database),
): void {
  if (!['fts_revision', 'mining_revision', 'warehouse_revision'].includes(kind)) {
    throw new Error('Invalid derived revision kind.');
  }
  database
    .prepare(`UPDATE corpus_state SET ${kind} = ?, updated_at = ? WHERE singleton = 1`)
    .run(sourceRevision, new Date().toISOString());
}

export function getRevisionState(database: DatabaseSync): {
  sourceRevision: number;
  ftsRevision: number;
  miningRevision: number;
  warehouseRevision: number;
} {
  const row = database
    .prepare(
      `SELECT source_revision, fts_revision, mining_revision, warehouse_revision
       FROM corpus_state WHERE singleton = 1`,
    )
    .get() as {
    source_revision: number;
    fts_revision: number;
    mining_revision: number;
    warehouse_revision: number;
  };
  return {
    sourceRevision: row.source_revision,
    ftsRevision: row.fts_revision,
    miningRevision: row.mining_revision,
    warehouseRevision: row.warehouse_revision,
  };
}

export function writeAuditEvent(
  database: DatabaseSync,
  input: {
    eventType: string;
    entityType: string;
    entityId?: string | null;
    corpusRevision: number;
    details?: Record<string, unknown>;
  },
): string {
  const id = randomUUID();
  database
    .prepare(
      `INSERT INTO audit_events(
        id, event_type, entity_type, entity_id, corpus_revision, details_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.eventType,
      input.entityType,
      input.entityId ?? null,
      input.corpusRevision,
      JSON.stringify(input.details ?? {}),
      new Date().toISOString(),
    );
  return id;
}
