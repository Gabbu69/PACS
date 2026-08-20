import os from 'node:os';
import { performance } from 'node:perf_hooks';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabases } from '../src/server/db/index.js';
import {
  buildTfIdfVectors,
  cosineSimilarity,
  tokenizeText,
} from '../src/server/mining/similarity.js';
import { compilePql, executePql } from '../src/server/pql/index.js';
import { searchVerified } from '../src/server/search/fts.js';
import { getAnalytics } from '../src/server/warehouse/runEtlSnapshot.js';
import type { CorpusKind } from '../src/shared/domain.js';

interface TimingSummary {
  iterations: number;
  minimumMs: number;
  medianMs: number;
  p95Ms: number;
  maximumMs: number;
}

interface BenchmarkResult {
  name: string;
  timing?: TimingSummary;
  skipped?: string;
  detail?: Record<string, unknown>;
}

const iterations = Math.min(
  20,
  Math.max(1, Number.parseInt(process.env.PACS_BENCH_ITERATIONS ?? '5', 10) || 5),
);

function round(value: number): number {
  return Number(value.toFixed(3));
}

function percentile(sorted: number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))]!;
}

function summarize(samples: number[]): TimingSummary {
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    iterations: sorted.length,
    minimumMs: round(sorted[0]!),
    medianMs: round(percentile(sorted, 0.5)),
    p95Ms: round(percentile(sorted, 0.95)),
    maximumMs: round(sorted.at(-1)!),
  };
}

function measure(name: string, work: () => void, detail?: Record<string, unknown>): BenchmarkResult {
  work(); // Warm caches once; this sample is intentionally not reported.
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const startedAt = performance.now();
    work();
    samples.push(performance.now() - startedAt);
  }
  return { name, timing: summarize(samples), detail };
}

function verifiedCount(database: DatabaseSync, corpusKind: CorpusKind): number {
  return (
    database
      .prepare(
        `SELECT count(*) AS count FROM theses
         WHERE status = 'verified' AND review_state = 'verified' AND corpus_kind = ?`,
      )
      .get(corpusKind) as { count: number }
  ).count;
}

const openedAt = performance.now();
const manager = openDatabases();
const databaseOpenMs = performance.now() - openedAt;

try {
  const results: BenchmarkResult[] = [];
  const corpusCounts = {
    real: verifiedCount(manager.operational, 'real'),
    synthetic: verifiedCount(manager.operational, 'synthetic'),
  };

  results.push(
    measure('operational_quick_check', () => {
      const result = manager.operational.prepare('PRAGMA quick_check').get() as { quick_check: string };
      if (result.quick_check !== 'ok') throw new Error(`Operational quick_check: ${result.quick_check}`);
    }),
  );
  results.push(
    measure('warehouse_quick_check', () => {
      const result = manager.warehouse.prepare('PRAGMA quick_check').get() as { quick_check: string };
      if (result.quick_check !== 'ok') throw new Error(`Warehouse quick_check: ${result.quick_check}`);
    }),
  );

  const pqlSource = 'FIND RESEARCH SORT BY year DESC LIMIT 25';
  results.push(measure('pql_compile', () => void compilePql(pqlSource, { corpusKind: 'synthetic' })));
  for (const corpusKind of ['real', 'synthetic'] as const) {
    results.push(
      measure(
        `pql_execute_${corpusKind}`,
        () => void executePql(manager.operational, pqlSource, { corpusKind }),
        { verifiedRows: corpusCounts[corpusKind], limit: 25 },
      ),
    );
    results.push(
      measure(
        `analytics_read_${corpusKind}`,
        () => void getAnalytics(manager, corpusKind),
        { snapshotPresent: getAnalytics(manager, corpusKind).snapshot !== null },
      ),
    );
  }

  const indexedRow = manager.operational
    .prepare(
      `SELECT t.corpus_kind AS corpusKind,
              trim(f.title || ' ' || f.abstract || ' ' || f.approved_pages) AS text
       FROM thesis_fts f JOIN theses t ON t.id = f.thesis_id
       WHERE t.status = 'verified' AND t.review_state = 'verified'
       ORDER BY t.corpus_kind, t.id LIMIT 1`,
    )
    .get() as { corpusKind: CorpusKind; text: string } | undefined;
  const searchTerm = indexedRow ? tokenizeText(indexedRow.text).find((term) => term.length >= 3) : undefined;
  if (indexedRow && searchTerm) {
    const baseline = searchVerified(manager.operational, {
      query: searchTerm,
      corpusKind: indexedRow.corpusKind,
      limit: 20,
    });
    results.push(
      measure(
        'fts_verified_search',
        () =>
          void searchVerified(manager.operational, {
            query: searchTerm,
            corpusKind: indexedRow.corpusKind,
            limit: 20,
          }),
        { corpusKind: indexedRow.corpusKind, resultCount: baseline.total, limit: 20 },
      ),
    );
  } else {
    results.push({ name: 'fts_verified_search', skipped: 'No searchable verified FTS row is available.' });
  }

  const documents = manager.operational
    .prepare(
      `SELECT f.thesis_id AS id,
              trim(f.title || ' ' || f.abstract || ' ' || f.keywords || ' ' || f.methodology ||
                   ' ' || f.limitations || ' ' || f.recommendations || ' ' || f.approved_pages) AS text
       FROM thesis_fts f JOIN theses t ON t.id = f.thesis_id
       WHERE t.status = 'verified' AND t.review_state = 'verified'
       ORDER BY f.thesis_id LIMIT 100`,
    )
    .all() as unknown as Array<{ id: string; text: string }>;
  if (documents.length > 0) {
    results.push(
      measure(
        'tfidf_build_up_to_100',
        () => void buildTfIdfVectors(documents),
        { documentCount: documents.length },
      ),
    );
    if (documents.length >= 2) {
      const model = buildTfIdfVectors(documents);
      results.push(
        measure(
          'cosine_single_pair',
          () =>
            void cosineSimilarity(
              model.vectors.get(documents[0]!.id) ?? new Map(),
              model.vectors.get(documents[1]!.id) ?? new Map(),
            ),
          { documentCount: documents.length },
        ),
      );
    }
  } else {
    results.push({ name: 'tfidf_build_up_to_100', skipped: 'No searchable verified documents are available.' });
    results.push({ name: 'cosine_single_pair', skipped: 'At least two searchable verified documents are required.' });
  }

  const memory = process.memoryUsage();
  console.log(
    JSON.stringify(
      {
        notice: 'Observational local benchmark only; these measurements are not a hardware acceptance result.',
        measuredAt: new Date().toISOString(),
        runtime: { node: process.version, platform: process.platform, arch: process.arch },
        host: {
          logicalCpuCount: os.cpus().length,
          cpuModel: os.cpus()[0]?.model ?? 'unknown',
          totalMemoryMiB: round(os.totalmem() / 1024 / 1024),
          freeMemoryMiBAtEnd: round(os.freemem() / 1024 / 1024),
        },
        corpusCounts,
        databaseOpenMs: round(databaseOpenMs),
        processMemoryMiBAtEnd: {
          rss: round(memory.rss / 1024 / 1024),
          heapUsed: round(memory.heapUsed / 1024 / 1024),
          external: round(memory.external / 1024 / 1024),
        },
        results,
      },
      null,
      2,
    ),
  );
} finally {
  manager.close();
}
