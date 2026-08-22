import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  EvaluationJudgmentSet,
  EvaluationRunSummary,
} from '../../shared/api.js';
import { CORPUS_KINDS } from '../../shared/domain.js';
import { getCorpusRevision } from '../audit.js';
import type { DatabaseManager } from '../db/index.js';
import { AppError } from '../errors.js';
import {
  SIMILARITY_ALGORITHM_VERSION,
  compareTheses,
} from '../mining/similarity.js';
import { searchVerified } from '../search/fts.js';

const EVALUATION_SCHEMA_VERSION = 'pacs-evaluation-v1';

function boundedText(value: unknown, field: string, maximum = 500): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new AppError(400, 'EVALUATION_INPUT', `${field} must be between 1 and ${maximum} characters.`, { field });
  }
  return value.trim();
}

function validateJudgments(value: unknown): EvaluationJudgmentSet {
  if (!value || typeof value !== 'object') {
    throw new AppError(400, 'EVALUATION_INPUT', 'Provide a bounded evaluation judgment set.');
  }
  const source = value as Partial<EvaluationJudgmentSet>;
  if (!CORPUS_KINDS.includes(source.corpusKind as EvaluationJudgmentSet['corpusKind'])) {
    throw new AppError(400, 'EVALUATION_INPUT', 'corpusKind must be real or synthetic.', { field: 'corpusKind' });
  }
  if (!Number.isInteger(source.corpusRevision) || Number(source.corpusRevision) < 0) {
    throw new AppError(400, 'EVALUATION_INPUT', 'corpusRevision must be a non-negative integer.', { field: 'corpusRevision' });
  }
  if (!Array.isArray(source.searchQueries) || source.searchQueries.length > 50) {
    throw new AppError(400, 'EVALUATION_INPUT', 'searchQueries must contain at most 50 cases.', { field: 'searchQueries' });
  }
  if (!Array.isArray(source.relatedPairs) || source.relatedPairs.length > 100) {
    throw new AppError(400, 'EVALUATION_INPUT', 'relatedPairs must contain at most 100 cases.', { field: 'relatedPairs' });
  }
  const searchQueries = source.searchQueries.map((query, index) => {
    if (!query || typeof query !== 'object' || !Array.isArray(query.relevantThesisIds)) {
      throw new AppError(400, 'EVALUATION_INPUT', `searchQueries[${index}] is invalid.`);
    }
    if (query.relevantThesisIds.length > 100 || query.relevantThesisIds.some((id) => typeof id !== 'string')) {
      throw new AppError(400, 'EVALUATION_INPUT', `searchQueries[${index}].relevantThesisIds is invalid.`);
    }
    return {
      id: boundedText(query.id, `searchQueries[${index}].id`, 80),
      query: boundedText(query.query, `searchQueries[${index}].query`),
      relevantThesisIds: [...new Set(query.relevantThesisIds.map((id) => boundedText(id, 'relevantThesisId', 100)))],
    };
  });
  const relatedPairs = source.relatedPairs.map((pair, index) => {
    if (!pair || typeof pair !== 'object' || typeof pair.relevant !== 'boolean') {
      throw new AppError(400, 'EVALUATION_INPUT', `relatedPairs[${index}] is invalid.`);
    }
    return {
      leftThesisId: boundedText(pair.leftThesisId, `relatedPairs[${index}].leftThesisId`, 100),
      rightThesisId: boundedText(pair.rightThesisId, `relatedPairs[${index}].rightThesisId`, 100),
      relevant: pair.relevant,
    };
  });
  return {
    corpusKind: source.corpusKind as EvaluationJudgmentSet['corpusKind'],
    corpusRevision: Number(source.corpusRevision),
    searchQueries,
    relatedPairs,
  };
}

function resolveCommitSha(): string {
  try {
    const gitDirectory = path.resolve(process.cwd(), '.git');
    const head = readFileSync(path.join(gitDirectory, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return head;
    return readFileSync(path.join(gitDirectory, head.slice(5)), 'utf8').trim();
  } catch {
    return process.env.PACS_COMMIT_SHA?.trim() || 'unrecorded';
  }
}

function corpusManifestSha256(manager: DatabaseManager, corpusKind: EvaluationJudgmentSet['corpusKind']): string {
  const files = manager.operational
    .prepare(
      `SELECT t.id, sf.sha256 FROM theses t JOIN source_files sf ON sf.thesis_id = t.id
       WHERE t.status = 'verified' AND t.review_state = 'verified' AND t.corpus_kind = ?
       ORDER BY t.id, sf.sha256`,
    )
    .all(corpusKind) as unknown as Array<{ id: string; sha256: string }>;
  return createHash('sha256').update(JSON.stringify(files)).digest('hex');
}

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return `"${raw.replaceAll('"', '""')}"`;
}

export function runEvaluation(
  manager: DatabaseManager,
  input: unknown,
): EvaluationRunSummary & { rawRankings: unknown[]; relatedResults: unknown[] } {
  const judgments = validateJudgments(input);
  const currentRevision = getCorpusRevision(manager.operational);
  if (judgments.corpusRevision !== currentRevision) {
    throw new AppError(
      409,
      'EVALUATION_REVISION_MISMATCH',
      `The frozen judgment revision is ${judgments.corpusRevision}, but the current corpus revision is ${currentRevision}.`,
    );
  }
  const cutoffs = [1, 3, 5, 10] as const;
  const metricCounts = new Map(cutoffs.map((cutoff) => [cutoff, { relevant: 0, examined: 0 }]));
  const rawRankings = judgments.searchQueries.map((caseItem) => {
    const result = searchVerified(manager.operational, {
      query: caseItem.query,
      corpusKind: judgments.corpusKind,
      limit: 10,
      offset: 0,
    });
    const relevantIds = new Set(caseItem.relevantThesisIds);
    for (const cutoff of cutoffs) {
      const rows = result.items.slice(0, cutoff);
      const metric = metricCounts.get(cutoff)!;
      metric.examined += rows.length;
      metric.relevant += rows.filter((row) => relevantIds.has(row.id)).length;
    }
    return {
      id: caseItem.id,
      query: caseItem.query,
      relevantThesisIds: caseItem.relevantThesisIds,
      ranked: result.items.map((row, index) => ({
        rank: index + 1,
        thesisId: row.id,
        score: row.score,
        relevant: relevantIds.has(row.id),
        evidenceRef: row.evidenceRef,
      })),
    };
  });
  const relatedResults = judgments.relatedPairs.map((pair) => {
    const comparison = compareTheses(manager.operational, [pair.leftThesisId, pair.rightThesisId]);
    const score = comparison.pairs[0]?.score ?? 0;
    return { ...pair, score };
  });
  const id = randomUUID();
  const metrics = Object.fromEntries(
    cutoffs.map((cutoff) => {
      const counts = metricCounts.get(cutoff)!;
      return [
        `p${cutoff}`,
        {
          ...counts,
          value: counts.examined > 0 ? Number((counts.relevant / counts.examined).toFixed(6)) : null,
        },
      ];
    }),
  ) as EvaluationRunSummary['metrics'];
  const relativeDirectory = path.join('evaluation', id);
  const outputDirectory = path.join(manager.config.dataDir, relativeDirectory);
  mkdirSync(outputDirectory, { recursive: true });
  const artifactPaths = [
    path.join(relativeDirectory, 'evaluation-run.json').replaceAll('\\', '/'),
    path.join(relativeDirectory, 'search-rankings.csv').replaceAll('\\', '/'),
  ];
  const summary: EvaluationRunSummary = {
    id,
    commitSha: resolveCommitSha(),
    corpusManifestSha256: corpusManifestSha256(manager, judgments.corpusKind),
    corpusKind: judgments.corpusKind,
    corpusRevision: judgments.corpusRevision,
    algorithmVersions: {
      schema: EVALUATION_SCHEMA_VERSION,
      search: 'sqlite_fts5_bm25_evidence_segments_v2',
      similarity: SIMILARITY_ALGORITHM_VERSION,
    },
    metrics,
    artifactPaths,
    createdAt: new Date().toISOString(),
  };
  const fullArtifact = { summary, judgments, rawRankings, relatedResults };
  writeFileSync(
    path.join(outputDirectory, 'evaluation-run.json'),
    `${JSON.stringify(fullArtifact, null, 2)}\n`,
    { encoding: 'utf8', flag: 'wx' },
  );
  const rows = ['query_id,query,rank,thesis_id,relevant,score,evidence_type,evidence_id'];
  for (const ranking of rawRankings) {
    for (const row of ranking.ranked) {
      rows.push(
        [
          ranking.id,
          ranking.query,
          row.rank,
          row.thesisId,
          row.relevant,
          row.score,
          row.evidenceRef.type,
          row.evidenceRef.id,
        ].map(csvCell).join(','),
      );
    }
  }
  writeFileSync(path.join(outputDirectory, 'search-rankings.csv'), `${rows.join('\n')}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });
  return { ...summary, rawRankings, relatedResults };
}

export function evaluationArtifactPath(
  manager: DatabaseManager,
  runId: string,
  format: string,
): string {
  if (!/^[0-9a-f-]{36}$/i.test(runId) || !['json', 'csv'].includes(format)) {
    throw new AppError(400, 'EVALUATION_ARTIFACT', 'The evaluation artifact request is invalid.');
  }
  const filename = format === 'json' ? 'evaluation-run.json' : 'search-rankings.csv';
  const resolved = path.join(manager.config.dataDir, 'evaluation', runId, filename);
  if (!existsSync(resolved)) throw new AppError(404, 'EVALUATION_ARTIFACT', 'The evaluation artifact was not found.');
  return resolved;
}
