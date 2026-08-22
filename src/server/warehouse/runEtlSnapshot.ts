import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AnalyticsData, EtlRunData, EtlRunDetail, EtlRunSummary } from '../../shared/api.js';
import { CORPUS_KINDS, type CorpusKind, type SectionKind } from '../../shared/domain.js';
import { getCorpusRevision, markDerivedRevision, writeAuditEvent } from '../audit.js';
import type { DatabaseManager } from '../db/index.js';
import { withTransaction } from '../db/index.js';
import { AppError } from '../errors.js';
import { tokenizeText } from '../mining/similarity.js';
import { normalizeLabel } from '../theses.js';

interface EtlThesis {
  id: string;
  title: string;
  year: number | null;
  program: string | null;
  topic: string | null;
  research_method: string | null;
  technologies: string | null;
  corpus_kind: CorpusKind;
  source_sha256: string;
}

interface EtlSection {
  thesis_id: string;
  kind: SectionKind;
  content: string;
}

interface EtlConcept {
  thesis_id: string;
  type: 'topic' | 'keyword' | 'method' | 'technology';
  label: string;
}

function stableKey(prefix: string, value: string): string {
  return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 20)}`;
}

function extractTheses(database: DatabaseSync, corpusKind: CorpusKind): EtlThesis[] {
  return database
    .prepare(
      `SELECT t.id, t.title, t.year,
              CASE WHEN EXISTS (SELECT 1 FROM metadata_evidence me WHERE me.thesis_id = t.id AND me.field_name = 'program' AND me.review_state = 'verified') THEN t.program ELSE NULL END AS program,
              NULL AS topic, NULL AS research_method, NULL AS technologies,
              t.corpus_kind, sf.sha256 AS source_sha256
       FROM theses t JOIN source_files sf ON sf.thesis_id = t.id
       WHERE t.status = 'verified' AND t.review_state = 'verified'
         AND t.corpus_kind = ? AND sf.permission_attested = 1
         AND EXISTS (SELECT 1 FROM metadata_evidence me WHERE me.thesis_id = t.id AND me.field_name = 'title' AND me.review_state = 'verified')
       ORDER BY t.id`,
    )
    .all(corpusKind) as unknown as EtlThesis[];
}

function extractSections(database: DatabaseSync, thesisIds: string[]): EtlSection[] {
  if (thesisIds.length === 0) return [];
  const placeholders = thesisIds.map(() => '?').join(',');
  return database
    .prepare(
      `SELECT thesis_id, kind, content FROM research_sections
       WHERE review_state = 'verified' AND thesis_id IN (${placeholders})
       ORDER BY thesis_id, kind, id`,
    )
    .all(...thesisIds) as unknown as EtlSection[];
}

function extractConcepts(database: DatabaseSync, theses: EtlThesis[]): EtlConcept[] {
  if (theses.length === 0) return [];
  const ids = theses.map((thesis) => thesis.id);
  const placeholders = ids.map(() => '?').join(',');
  const structured = database
    .prepare(
      `SELECT tc.thesis_id, c.concept_type AS type, c.label
       FROM thesis_concepts tc JOIN concepts c ON c.id = tc.concept_id
       WHERE tc.review_state = 'verified' AND c.concept_type IN ('topic', 'method', 'technology')
         AND tc.thesis_id IN (${placeholders})
       ORDER BY tc.thesis_id, c.concept_type, c.normalized_label`,
    )
    .all(...ids) as unknown as EtlConcept[];
  const keywords = database
    .prepare(
      `SELECT tk.thesis_id, 'keyword' AS type, k.label
       FROM thesis_keywords tk JOIN keywords k ON k.id = tk.keyword_id
       WHERE tk.review_state = 'verified' AND tk.thesis_id IN (${placeholders})
       ORDER BY tk.thesis_id, k.normalized_label`,
    )
    .all(...ids) as unknown as EtlConcept[];
  return [...structured, ...keywords];
}

function sourceChecksum(thesis: EtlThesis, sections: EtlSection[], concepts: EtlConcept[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        thesis,
        sections: sections.filter((section) => section.thesis_id === thesis.id),
        concepts: concepts.filter((concept) => concept.thesis_id === thesis.id),
      }),
    )
    .digest('hex');
}

function insertQualityCheck(
  database: DatabaseSync,
  runId: string,
  name: string,
  expected: string,
  actual: string,
  details?: string,
): boolean {
  const passed = expected === actual;
  database
    .prepare(
      `INSERT INTO etl_quality_checks(
        id, etl_run_id, check_name, passed, expected_value, actual_value, details, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(randomUUID(), runId, name, passed ? 1 : 0, expected, actual, details ?? null, new Date().toISOString());
  return passed;
}

export function runEtlSnapshot(
  manager: DatabaseManager,
  options: { corpusKind?: CorpusKind } = {},
): EtlRunData {
  const corpusKind = options.corpusKind ?? 'real';
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  const sourceRevision = getCorpusRevision(manager.operational);
  const existing = manager.warehouse
    .prepare(
      `SELECT r.id AS runId, s.id AS snapshotId, s.source_revision AS sourceRevision,
              s.thesis_count AS thesisCount, s.checksum
       FROM warehouse_snapshots s JOIN etl_runs r ON r.id = s.etl_run_id
       WHERE s.source_revision = ? AND s.corpus_kind = ?`,
    )
    .get(sourceRevision, corpusKind) as Omit<EtlRunData, 'reused'> | undefined;
  if (existing) return { ...existing, reused: true };

  const theses = extractTheses(manager.operational, corpusKind);
  const thesisIds = theses.map((thesis) => thesis.id);
  const sections = extractSections(manager.operational, thesisIds);
  const concepts = extractConcepts(manager.operational, theses);
  const perThesisChecksums = theses.map((thesis) => sourceChecksum(thesis, sections, concepts));
  const checksum = createHash('sha256').update(perThesisChecksums.join('\n')).digest('hex');
  const runId = randomUUID();
  const snapshotId = randomUUID();
  const now = new Date().toISOString();

  try {
    withTransaction(manager.warehouse, () => {
      manager.warehouse
        .prepare(
          `INSERT INTO etl_runs(id, source_revision, corpus_kind, status, started_at)
           VALUES (?, ?, ?, 'running', ?)`,
        )
        .run(runId, sourceRevision, corpusKind, now);
      manager.warehouse
        .prepare(
          `INSERT INTO warehouse_snapshots(
            id, etl_run_id, source_revision, corpus_kind, created_at, thesis_count, checksum
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(snapshotId, runId, sourceRevision, corpusKind, now, theses.length, checksum);

      const allSourceRows = manager.operational
        .prepare('SELECT id, status, review_state FROM theses WHERE corpus_kind = ? ORDER BY id')
        .all(corpusKind) as unknown as Array<{ id: string; status: string; review_state: string }>;
      const loaded = new Map(theses.map((thesis, index) => [thesis.id, perThesisChecksums[index]!])) ;
      for (const source of allSourceRows) {
        const sourceHash = loaded.get(source.id);
        manager.warehouse
          .prepare(
            `INSERT INTO etl_run_items(
              etl_run_id, source_thesis_id, outcome, reason, source_checksum
            ) VALUES (?, ?, ?, ?, ?)`,
          )
          .run(
            runId,
            source.id,
            sourceHash ? 'loaded' : 'skipped',
            sourceHash ? null : `Lifecycle ${source.status}; review ${source.review_state}`,
            sourceHash ?? null,
          );
      }

      const yearKeys = new Set<number>();
      const programKeys = new Set<string>();
      for (const thesis of theses) {
        const yearKey = thesis.year ?? -1;
        if (!yearKeys.has(yearKey)) {
          manager.warehouse
            .prepare('INSERT INTO dim_year(snapshot_id, year_key, year_value, label) VALUES (?, ?, ?, ?)')
            .run(snapshotId, yearKey, thesis.year, thesis.year === null ? 'Unavailable' : String(thesis.year));
          yearKeys.add(yearKey);
        }
        const programLabel = thesis.program?.trim() || 'Unavailable';
        const programNormalized = normalizeLabel(programLabel);
        const programKey = stableKey('program', programNormalized);
        if (!programKeys.has(programKey)) {
          manager.warehouse
            .prepare(
              `INSERT INTO dim_program(
                snapshot_id, program_key, label, normalized_label
              ) VALUES (?, ?, ?, ?)`,
            )
            .run(snapshotId, programKey, programLabel, programNormalized);
          programKeys.add(programKey);
        }
        manager.warehouse
          .prepare(
            `INSERT INTO fact_thesis(
              snapshot_id, thesis_id, year_key, program_key, title, corpus_kind
            ) VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(snapshotId, thesis.id, yearKey, programKey, thesis.title, corpusKind);
      }

      const conceptKeys = new Set<string>();
      for (const concept of concepts) {
        const normalized = normalizeLabel(concept.label);
        const key = stableKey(concept.type, normalized);
        if (!conceptKeys.has(key)) {
          manager.warehouse
            .prepare(
              `INSERT INTO dim_concept(
                snapshot_id, concept_key, concept_type, label, normalized_label
              ) VALUES (?, ?, ?, ?, ?)`,
            )
            .run(snapshotId, key, concept.type, concept.label, normalized);
          conceptKeys.add(key);
        }
        manager.warehouse
          .prepare(
            `INSERT INTO fact_thesis_concept(
              snapshot_id, thesis_id, concept_key, occurrence_count
            ) VALUES (?, ?, ?, 1)
            ON CONFLICT(snapshot_id, thesis_id, concept_key)
            DO UPDATE SET occurrence_count = occurrence_count + 1`,
          )
          .run(snapshotId, concept.thesis_id, key);
      }

      const sectionKeys = new Set<string>();
      for (const section of sections) {
        const sectionKey = `section_${section.kind}`;
        if (!sectionKeys.has(sectionKey)) {
          manager.warehouse
            .prepare(
              `INSERT INTO dim_section(snapshot_id, section_key, section_kind, label)
               VALUES (?, ?, ?, ?)`,
            )
            .run(snapshotId, sectionKey, section.kind, section.kind.replaceAll('_', ' '));
          sectionKeys.add(sectionKey);
        }
        const counts = new Map<string, number>();
        for (const term of tokenizeText(section.content)) counts.set(term, (counts.get(term) ?? 0) + 1);
        for (const [term, count] of counts) {
          manager.warehouse
            .prepare(
              `INSERT INTO fact_section_term(
                snapshot_id, thesis_id, section_key, term, normalized_term, occurrence_count
              ) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(snapshot_id, thesis_id, section_key, normalized_term)
              DO UPDATE SET occurrence_count = occurrence_count + excluded.occurrence_count`,
            )
            .run(snapshotId, section.thesis_id, sectionKey, term, term, count);
        }
      }

      const factCount = (
        manager.warehouse
          .prepare('SELECT count(*) AS count FROM fact_thesis WHERE snapshot_id = ?')
          .get(snapshotId) as { count: number }
      ).count;
      const mixedCount = (
        manager.warehouse
          .prepare('SELECT count(*) AS count FROM fact_thesis WHERE snapshot_id = ? AND corpus_kind <> ?')
          .get(snapshotId, corpusKind) as { count: number }
      ).count;
      const loadedCount = (
        manager.warehouse
          .prepare("SELECT count(*) AS count FROM etl_run_items WHERE etl_run_id = ? AND outcome = 'loaded'")
          .get(runId) as { count: number }
      ).count;
      const checks = [
        insertQualityCheck(manager.warehouse, runId, 'source_to_fact_reconciliation', String(theses.length), String(factCount)),
        insertQualityCheck(manager.warehouse, runId, 'loaded_item_reconciliation', String(theses.length), String(loadedCount)),
        insertQualityCheck(manager.warehouse, runId, 'single_corpus_boundary', '0', String(mixedCount)),
      ];
      if (checks.some((passed) => !passed)) throw new Error('ETL quality checks failed.');
      manager.warehouse
        .prepare(
          `UPDATE etl_runs SET status = 'completed', completed_at = ?, thesis_count = ?, checksum = ?
           WHERE id = ?`,
        )
        .run(new Date().toISOString(), theses.length, checksum, runId);
    });
  } catch (error) {
    manager.warehouse
      .prepare(
        `INSERT OR REPLACE INTO etl_runs(
          id, source_revision, corpus_kind, status, started_at, completed_at, error_message
        ) VALUES (?, ?, ?, 'failed', ?, ?, ?)`,
      )
      .run(runId, sourceRevision, corpusKind, now, new Date().toISOString(), error instanceof Error ? error.message : String(error));
    throw error;
  }

  markDerivedRevision(manager.operational, 'warehouse_revision', sourceRevision);
  writeAuditEvent(manager.operational, {
    eventType: 'warehouse.snapshot_completed',
    entityType: 'warehouse_snapshot',
    entityId: snapshotId,
    corpusRevision: sourceRevision,
    details: { corpusKind, runId, thesisCount: theses.length, checksum },
  });
  return { runId, snapshotId, sourceRevision, thesisCount: theses.length, checksum, reused: false };
}

export function getAnalytics(
  manager: DatabaseManager,
  corpusKind: CorpusKind = 'real',
): AnalyticsData {
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  const sourceRevision = getCorpusRevision(manager.operational);
  const sourceCount = extractTheses(manager.operational, corpusKind).length;
  const snapshotRow = manager.warehouse
    .prepare(
      `SELECT id, source_revision AS sourceRevision, created_at AS createdAt,
              thesis_count AS thesisCount, checksum, etl_run_id AS etlRunId
       FROM warehouse_snapshots WHERE corpus_kind = ?
       ORDER BY source_revision DESC, created_at DESC LIMIT 1`,
    )
    .get(corpusKind) as
    | (NonNullable<AnalyticsData['snapshot']> & { etlRunId: string })
    | undefined;
  if (!snapshotRow) {
    return {
      corpusKind,
      sourceRevision,
      sourceCount,
      warehouseCount: 0,
      freshness: 'never_run',
      snapshot: null,
      countsByYear: [],
      topTerms: [],
      cooccurrences: [],
      qualityChecks: [],
      insufficientReasons: ['No completed analytical snapshot exists for this corpus.'],
    };
  }
  const snapshot: NonNullable<AnalyticsData['snapshot']> = {
    id: snapshotRow.id,
    sourceRevision: snapshotRow.sourceRevision,
    createdAt: snapshotRow.createdAt,
    thesisCount: snapshotRow.thesisCount,
    checksum: snapshotRow.checksum,
  };
  const countsByYear = manager.warehouse
    .prepare(
      `SELECT y.year_value AS year, y.label, count(*) AS count
       FROM fact_thesis f JOIN dim_year y
         ON y.snapshot_id = f.snapshot_id AND y.year_key = f.year_key
       WHERE f.snapshot_id = ? GROUP BY y.year_key, y.year_value, y.label
       ORDER BY y.year_value IS NULL, y.year_value`,
    )
    .all(snapshot.id) as unknown as AnalyticsData['countsByYear'];
  const topTerms = manager.warehouse
    .prepare(
      `SELECT c.concept_type AS kind, c.label, sum(f.occurrence_count) AS count
       FROM fact_thesis_concept f JOIN dim_concept c
         ON c.snapshot_id = f.snapshot_id AND c.concept_key = f.concept_key
       WHERE f.snapshot_id = ?
       GROUP BY c.concept_key, c.concept_type, c.label
       ORDER BY count DESC, c.label LIMIT 30`,
    )
    .all(snapshot.id) as unknown as AnalyticsData['topTerms'];
  const cooccurrenceRows = manager.warehouse
    .prepare(
      `SELECT left_dim.label AS leftLabel, right_dim.label AS rightLabel,
              count(DISTINCT left_fact.thesis_id) AS count,
              group_concat(DISTINCT left_fact.thesis_id) AS supportingIds
       FROM fact_thesis_concept left_fact
       JOIN fact_thesis_concept right_fact
         ON right_fact.snapshot_id = left_fact.snapshot_id
        AND right_fact.thesis_id = left_fact.thesis_id
        AND right_fact.concept_key > left_fact.concept_key
       JOIN dim_concept left_dim
         ON left_dim.snapshot_id = left_fact.snapshot_id
        AND left_dim.concept_key = left_fact.concept_key
       JOIN dim_concept right_dim
         ON right_dim.snapshot_id = right_fact.snapshot_id
        AND right_dim.concept_key = right_fact.concept_key
       WHERE left_fact.snapshot_id = ?
       GROUP BY left_fact.concept_key, right_fact.concept_key, left_dim.label, right_dim.label
       ORDER BY count DESC, leftLabel, rightLabel
       LIMIT 50`,
    )
    .all(snapshot.id) as unknown as Array<{
    leftLabel: string;
    rightLabel: string;
    count: number;
    supportingIds: string | null;
  }>;
  const cooccurrences: AnalyticsData['cooccurrences'] = cooccurrenceRows.map((row) => ({
    left: row.leftLabel,
    right: row.rightLabel,
    count: row.count,
    supportingThesisIds: (row.supportingIds ?? '').split(',').filter(Boolean).sort(),
  }));
  const qualityRows = manager.warehouse
    .prepare(
      `SELECT check_name AS name, passed, expected_value AS expectedValue,
              actual_value AS actualValue, details
       FROM etl_quality_checks
       WHERE etl_run_id = ?
       ORDER BY created_at, name, id`,
    )
    .all(snapshotRow.etlRunId) as unknown as Array<{
    name: string;
    passed: number;
    expectedValue: string | null;
    actualValue: string | null;
    details: string | null;
  }>;
  const qualityChecks: AnalyticsData['qualityChecks'] = qualityRows.map((row) => ({
    name: row.name.replaceAll('_', ' '),
    status: row.passed === 1 ? 'passed' : 'failed',
    detail:
      row.details ??
      `Expected ${row.expectedValue ?? 'not recorded'}; actual ${row.actualValue ?? 'not recorded'}.`,
  }));
  const insufficientReasons: string[] = [];
  if (sourceCount < 2) insufficientReasons.push('At least two verified source theses are needed for cross-thesis patterns.');
  if (countsByYear.filter((row) => row.year !== null).length < 2) {
    insufficientReasons.push('At least two represented years are needed for a descriptive trend comparison.');
  }
  if (cooccurrences.length === 0) insufficientReasons.push('No verified concept pair recurs in this snapshot.');
  return {
    corpusKind,
    sourceRevision,
    sourceCount,
    warehouseCount: snapshot.thesisCount,
    freshness: snapshot.sourceRevision === sourceRevision ? 'current' : 'stale',
    snapshot,
    countsByYear,
    topTerms,
    cooccurrences,
    qualityChecks,
    insufficientReasons,
  };
}

export function listEtlRuns(
  manager: DatabaseManager,
  corpusKind: CorpusKind = 'real',
  limit = 20,
): EtlRunSummary[] {
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  return manager.warehouse
    .prepare(
      `SELECT r.id, r.source_revision AS sourceRevision, r.corpus_kind AS corpusKind,
              r.status, r.started_at AS startedAt, r.completed_at AS completedAt,
              r.thesis_count AS thesisCount, r.checksum, r.error_message AS errorMessage,
              coalesce(sum(CASE WHEN i.outcome = 'loaded' THEN 1 ELSE 0 END), 0) AS loadedCount,
              coalesce(sum(CASE WHEN i.outcome = 'skipped' THEN 1 ELSE 0 END), 0) AS skippedCount,
              (SELECT count(*) FROM etl_quality_checks q
               WHERE q.etl_run_id = r.id AND q.passed = 0) AS failedCheckCount
       FROM etl_runs r LEFT JOIN etl_run_items i ON i.etl_run_id = r.id
       WHERE r.corpus_kind = ?
       GROUP BY r.id
       ORDER BY r.started_at DESC, r.id DESC LIMIT ?`,
    )
    .all(corpusKind, Math.min(100, Math.max(1, limit))) as unknown as EtlRunSummary[];
}

export function getEtlRun(manager: DatabaseManager, runId: string): EtlRunDetail {
  const summary = manager.warehouse
    .prepare(
      `SELECT r.id, r.source_revision AS sourceRevision, r.corpus_kind AS corpusKind,
              r.status, r.started_at AS startedAt, r.completed_at AS completedAt,
              r.thesis_count AS thesisCount, r.checksum, r.error_message AS errorMessage,
              coalesce(sum(CASE WHEN i.outcome = 'loaded' THEN 1 ELSE 0 END), 0) AS loadedCount,
              coalesce(sum(CASE WHEN i.outcome = 'skipped' THEN 1 ELSE 0 END), 0) AS skippedCount,
              (SELECT count(*) FROM etl_quality_checks q
               WHERE q.etl_run_id = r.id AND q.passed = 0) AS failedCheckCount,
              (SELECT id FROM warehouse_snapshots s WHERE s.etl_run_id = r.id) AS snapshotId
       FROM etl_runs r LEFT JOIN etl_run_items i ON i.etl_run_id = r.id
       WHERE r.id = ? GROUP BY r.id`,
    )
    .get(runId) as (EtlRunSummary & { snapshotId: string | null }) | undefined;
  if (!summary) throw new AppError(404, 'ETL_RUN_NOT_FOUND', 'The ETL run was not found.');
  const items = manager.warehouse
    .prepare(
      `SELECT source_thesis_id AS thesisId, outcome, reason, source_checksum AS sourceChecksum
       FROM etl_run_items WHERE etl_run_id = ? ORDER BY outcome, source_thesis_id`,
    )
    .all(runId) as unknown as EtlRunDetail['items'];
  const qualityChecks = (
    manager.warehouse
      .prepare(
        `SELECT check_name AS name, passed, expected_value AS expected,
                actual_value AS actual, details
         FROM etl_quality_checks WHERE etl_run_id = ? ORDER BY created_at, name`,
      )
      .all(runId) as unknown as Array<{
      name: string;
      passed: number;
      expected: string | null;
      actual: string | null;
      details: string | null;
    }>
  ).map((check) => ({ ...check, passed: check.passed === 1 }));
  return { ...summary, items, qualityChecks };
}
