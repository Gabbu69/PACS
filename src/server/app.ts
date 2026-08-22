import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { realpath, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import type {
  ApiEnvelope,
  CompareData,
  PqlExecuteInput,
  RevisionLedger,
  SettingsData,
  ThesisReviewPatch,
  VerifyThesisInput,
} from '../shared/api.js';
import { CORPUS_KINDS, REVIEW_STATES, THESIS_STATUSES, type CorpusKind } from '../shared/domain.js';
import { getCorpusRevision, getRevisionState, writeAuditEvent } from './audit.js';
import { backupCorpus, listBackups } from './backup/index.js';
import { loadConfig, nodeVersionIsSupported, type PacsConfig } from './config.js';
import { openDatabases, withTransaction, type DatabaseManager } from './db/index.js';
import { AppError, asyncRoute, errorMiddleware } from './errors.js';
import { evaluationArtifactPath, runEvaluation } from './evaluation/index.js';
import { importThesisPdf } from './import/importThesisPdf.js';
import { receiveMultipartPdf } from './import/multipart.js';
import { JobCoordinator } from './jobs/coordinator.js';
import {
  compareTheses,
  rankRelatedStudies,
  runContinuityMining,
  runSimilarityMining,
} from './mining/index.js';
import { compilePql, executePql } from './pql/index.js';
import { repairFts, searchVerified } from './search/index.js';
import {
  currentCorpusRevision,
  getReviewWorkspace,
  getThesisDetail,
  getThesisSummary,
  listTheses,
  setThesisArchived,
  updateThesisReview,
  verifyThesis,
} from './theses.js';
import { getAnalytics, getEtlRun, listEtlRuns, runEtlSnapshot } from './warehouse/index.js';
import { refreshFtsThesis } from './search/fts.js';

export interface CreateAppOptions {
  manager?: DatabaseManager;
  config?: Partial<PacsConfig>;
  viteMiddleware?: RequestHandler;
  serveStatic?: boolean;
}

function stringQuery(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function integerQuery(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new AppError(400, 'INVALID_QUERY', `${field} must be a whole number.`, { field });
  return parsed;
}

function corpusQuery(value: unknown, allowAll = false, fallback: CorpusKind = 'real'): CorpusKind | 'all' {
  const corpus = stringQuery(value) ?? fallback;
  if (allowAll && corpus === 'all') return 'all';
  if (!CORPUS_KINDS.includes(corpus as CorpusKind)) {
    throw new AppError(400, 'INVALID_CORPUS', `corpusKind must be ${allowAll ? 'real, synthetic, or all' : 'real or synthetic'}.`, {
      field: 'corpusKind',
    });
  }
  return corpus as CorpusKind;
}

function readSettings(manager: DatabaseManager): SettingsData {
  const rows = manager.operational.prepare('SELECT key, value_json FROM settings').all() as unknown as Array<{
    key: keyof SettingsData;
    value_json: string;
  }>;
  const values = Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value_json)]));
  return {
    displayName: typeof values.displayName === 'string' ? values.displayName : 'PACS Research Desk',
    defaultPageSize: Number.isInteger(values.defaultPageSize) ? values.defaultPageSize as number : 20,
    corpusMode: ['all', 'real', 'synthetic'].includes(String(values.corpusMode))
      ? values.corpusMode as SettingsData['corpusMode']
      : 'all',
  };
}

function updateSettings(manager: DatabaseManager, input: Partial<SettingsData>): SettingsData {
  const allowed = new Set(['displayName', 'defaultPageSize', 'corpusMode']);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new AppError(400, 'SETTING_NOT_ALLOWED', `Unknown setting ${key}.`, { field: key });
  if (input.displayName !== undefined && (typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.length > 120)) {
    throw new AppError(400, 'INVALID_SETTING', 'displayName must be 1-120 characters.', { field: 'displayName' });
  }
  if (input.defaultPageSize !== undefined && (!Number.isInteger(input.defaultPageSize) || input.defaultPageSize < 1 || input.defaultPageSize > 100)) {
    throw new AppError(400, 'INVALID_SETTING', 'defaultPageSize must be between 1 and 100.', { field: 'defaultPageSize' });
  }
  if (input.corpusMode !== undefined && !['all', 'real', 'synthetic'].includes(input.corpusMode)) {
    throw new AppError(400, 'INVALID_SETTING', 'corpusMode must be all, real, or synthetic.', { field: 'corpusMode' });
  }
  withTransaction(manager.operational, () => {
    const statement = manager.operational.prepare(
      `INSERT INTO settings(key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    );
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) statement.run(key, JSON.stringify(value), new Date().toISOString());
    }
    writeAuditEvent(manager.operational, {
      eventType: 'settings.updated',
      entityType: 'settings',
      corpusRevision: getCorpusRevision(manager.operational),
      details: { keys: Object.keys(input) },
    });
  });
  return readSettings(manager);
}

function revisionFreshness(sourceRevision: number, derivedRevision: number): RevisionLedger['searchState'] {
  if (derivedRevision === 0) return 'never_run';
  return derivedRevision === sourceRevision ? 'current' : 'stale';
}

function revisionLedger(manager: DatabaseManager): RevisionLedger {
  const revision = getRevisionState(manager.operational);
  return {
    corpus: revision.sourceRevision,
    search: revision.ftsRevision,
    mining: revision.miningRevision,
    warehouse: revision.warehouseRevision,
    searchState: revisionFreshness(revision.sourceRevision, revision.ftsRevision),
    miningState: revisionFreshness(revision.sourceRevision, revision.miningRevision),
    warehouseState: revisionFreshness(revision.sourceRevision, revision.warehouseRevision),
  };
}

function searchablePageCount(manager: DatabaseManager, corpusKind: CorpusKind): number {
  return (
    manager.operational
      .prepare(
        `SELECT count(*) AS count
         FROM source_pages sp JOIN theses t ON t.id = sp.thesis_id
         WHERE t.corpus_kind = ? AND t.status = 'verified' AND t.review_state = 'verified'
           AND sp.review_state = 'verified' AND length(trim(sp.extracted_text)) > 0`,
      )
      .get(corpusKind) as { count: number }
  ).count;
}

function isOfflineReady(manager: DatabaseManager): boolean {
  return (
    manager.config.host === '127.0.0.1' &&
    nodeVersionIsSupported() &&
    manager.capabilities.foreignKeys &&
    manager.capabilities.fts5 &&
    manager.capabilities.json
  );
}

async function streamThesisPdf(
  manager: DatabaseManager,
  thesisId: string,
  request: express.Request,
  response: express.Response,
): Promise<void> {
  const row = manager.operational
    .prepare('SELECT original_name, stored_relative_path FROM source_files WHERE thesis_id = ?')
    .get(thesisId) as { original_name: string; stored_relative_path: string } | undefined;
  if (!row) throw new AppError(404, 'PDF_NOT_FOUND', 'Thesis PDF not found.');
  const storageRoot = await realpath(manager.config.storageDir);
  const candidate = path.resolve(manager.config.storageDir, ...row.stored_relative_path.split('/'));
  const resolved = await realpath(candidate).catch(() => null);
  if (!resolved || (resolved !== storageRoot && !resolved.startsWith(`${storageRoot}${path.sep}`))) {
    throw new AppError(404, 'PDF_NOT_FOUND', 'Thesis PDF is unavailable.');
  }
  const fileStat = await stat(resolved);
  const size = fileStat.size;
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('Content-Type', 'application/pdf');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.original_name)}`);
  const range = request.headers.range;
  let start = 0;
  let end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match || (match[1] === '' && match[2] === '')) {
      response.status(416).setHeader('Content-Range', `bytes */${size}`).end();
      return;
    }
    if (match[1] === '') {
      const suffix = Number(match[2]);
      if (!Number.isInteger(suffix) || suffix <= 0) {
        response.status(416).setHeader('Content-Range', `bytes */${size}`).end();
        return;
      }
      start = Math.max(0, size - suffix);
    } else {
      start = Number(match[1]);
      if (match[2]) end = Number(match[2]);
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) {
      response.status(416).setHeader('Content-Range', `bytes */${size}`).end();
      return;
    }
    end = Math.min(end, size - 1);
    response.status(206);
    response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  response.setHeader('Content-Length', end - start + 1);
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(resolved, { start, end });
    stream.on('error', reject);
    response.on('finish', resolve);
    response.on('close', resolve);
    stream.pipe(response);
  });
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config = options.manager?.config ?? loadConfig(options.config);
  const manager = options.manager ?? openDatabases(config);
  const requestedCorpus = (value: unknown, allowAll = false): CorpusKind | 'all' => {
    const mode = readSettings(manager).corpusMode;
    const fallback: CorpusKind = mode === 'synthetic' ? 'synthetic' : 'real';
    return corpusQuery(value, allowAll, fallback);
  };
  const app = express();
  const jobs = new JobCoordinator();
  app.disable('x-powered-by');
  app.locals.databaseManager = manager;
  app.locals.close = () => manager.close();
  app.use(
    helmet({
      contentSecurityPolicy: options.viteMiddleware
        ? false
        : {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:', 'blob:'],
              fontSrc: ["'self'", 'data:'],
              objectSrc: ["'self'", 'blob:'],
              workerSrc: ["'self'", 'blob:'],
              connectSrc: ["'self'"],
            },
          },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const health = (_request: express.Request, response: express.Response<ApiEnvelope<{ status: 'ok'; ok: true }>>) => {
    response.json({ data: { status: 'ok', ok: true } });
  };
  app.get('/health', health);
  app.get('/api/health', health);
  app.get('/api/v1/health', health);

  const api = express.Router();
  api.get('/system/status', (request, response) => {
    const corpusKind = requestedCorpus(request.query.corpusKind) as CorpusKind;
    const counts = manager.operational
      .prepare(
        `SELECT count(*) AS theses,
                sum(CASE WHEN status = 'verified' AND review_state = 'verified' THEN 1 ELSE 0 END) AS verified,
                sum(CASE WHEN review_state IN ('unreviewed', 'needs_review') THEN 1 ELSE 0 END) AS needsReview
         FROM theses WHERE corpus_kind = ? AND status <> 'archived'`,
      )
      .get(corpusKind) as { theses: number; verified: number | null; needsReview: number | null };
    const revision = getRevisionState(manager.operational);
    const revisions = revisionLedger(manager);
    const searchablePages = searchablePageCount(manager, corpusKind);
    const latest = manager.warehouse
      .prepare('SELECT max(source_revision) AS revision FROM warehouse_snapshots WHERE corpus_kind = ?')
      .get(corpusKind) as { revision: number | null };
    response.json({
      data: {
        app: { name: 'PACS Research Desk', version: '1.0.0', host: '127.0.0.1', port: config.port },
        node: { version: process.versions.node, supported: nodeVersionIsSupported() },
        sqlite: manager.capabilities,
        corpus: {
          kind: corpusKind,
          revision: revision.sourceRevision,
          theses: counts.theses,
          verified: counts.verified ?? 0,
          needsReview: counts.needsReview ?? 0,
        },
        warehouse: { latestSourceRevision: latest.revision, stale: latest.revision !== revision.sourceRevision },
        corpusKind,
        searchablePages,
        offlineReady: isOfflineReady(manager),
        revisions,
        offlineRuntime: true,
      },
    });
  });
  api.get('/jobs/status', (_request, response) => response.json({ data: jobs.status() }));

  api.get('/dashboard', (request, response) => {
    const corpusKind = requestedCorpus(request.query.corpusKind) as CorpusKind;
    const counts = manager.operational
      .prepare(
        `SELECT count(*) AS theses,
                sum(CASE WHEN status = 'verified' AND review_state = 'verified' THEN 1 ELSE 0 END) AS verified,
                sum(CASE WHEN review_state IN ('unreviewed', 'needs_review') AND status <> 'archived' THEN 1 ELSE 0 END) AS needsReview,
                sum(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) AS archived,
                sum(CASE WHEN corpus_kind = 'synthetic' THEN 1 ELSE 0 END) AS synthetic
         FROM theses WHERE corpus_kind = ?`,
      )
      .get(corpusKind) as Record<string, number | null>;
    const recent = listTheses(manager.operational, { corpusKind, pageSize: 5 }).items;
    const revisions = revisionLedger(manager);
    const sourceRevision = revisions.corpus;
    const latest = manager.warehouse
      .prepare('SELECT max(source_revision) AS revision FROM warehouse_snapshots WHERE corpus_kind = ?')
      .get(corpusKind) as { revision: number | null };
    response.json({
      data: {
        counts: {
          theses: counts.theses ?? 0,
          verified: counts.verified ?? 0,
          needsReview: counts.needsReview ?? 0,
          archived: counts.archived ?? 0,
          synthetic: counts.synthetic ?? 0,
        },
        recent,
        warehouseStale: latest.revision !== sourceRevision,
        corpusRevision: sourceRevision,
        corpusKind,
        searchablePages: searchablePageCount(manager, corpusKind),
        offlineReady: isOfflineReady(manager),
        revisions,
      },
    });
  });

  api.get('/theses', (request, response) => {
    const status = stringQuery(request.query.status);
    const reviewState = stringQuery(request.query.reviewState);
    if (status && !THESIS_STATUSES.includes(status as never)) throw new AppError(400, 'INVALID_STATUS', 'Unknown lifecycle status.');
    if (reviewState && !REVIEW_STATES.includes(reviewState as never)) throw new AppError(400, 'INVALID_REVIEW_STATE', 'Unknown review state.');
    const result = listTheses(manager.operational, {
      query: stringQuery(request.query.query),
      status: status as never,
      reviewState: reviewState as never,
      corpusKind: requestedCorpus(request.query.corpusKind, true),
      year: integerQuery(request.query.year, 'year'),
      program: stringQuery(request.query.program),
      topic: stringQuery(request.query.topic),
      method: stringQuery(request.query.method),
      technology: stringQuery(request.query.technology),
      page: integerQuery(request.query.page, 'page'),
      pageSize: integerQuery(request.query.pageSize, 'pageSize') ?? readSettings(manager).defaultPageSize,
      limit: integerQuery(request.query.limit, 'limit'),
      offset: integerQuery(request.query.offset, 'offset'),
    });
    const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
    response.json({
      data: { items: result.items },
      meta: {
        page: result.page,
        pageSize: result.pageSize,
        total: result.total,
        totalPages,
        corpusRevision: currentCorpusRevision(manager.operational),
      },
    });
  });
  api.get('/theses/:id', (request, response) => response.json({ data: getThesisDetail(manager.operational, request.params.id) }));
  api.get('/theses/:id/review', (request, response) => response.json({ data: getReviewWorkspace(manager.operational, request.params.id) }));
  api.get('/theses/:id/history', (request, response) => {
    response.json({ data: { items: getReviewWorkspace(manager.operational, request.params.id).verificationHistory } });
  });
  api.patch('/theses/:id/review', (request, response) => {
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) throw new AppError(400, 'INVALID_BODY', 'Review patch must be an object.');
    response.json({ data: updateThesisReview(manager.operational, request.params.id, request.body as ThesisReviewPatch) });
  });
  api.patch('/theses/:id', (request, response) => {
    response.json({ data: updateThesisReview(manager.operational, request.params.id, request.body as ThesisReviewPatch) });
  });
  api.post('/theses/:id/verify', (request, response) => {
    response.json({ data: verifyThesis(manager.operational, request.params.id, (request.body ?? {}) as VerifyThesisInput, refreshFtsThesis) });
  });
  api.post('/theses/:id/archive', (request, response) => {
    response.json({ data: setThesisArchived(manager.operational, request.params.id, true, request.body?.note) });
  });
  api.post('/theses/:id/unarchive', (request, response) => {
    response.json({ data: setThesisArchived(manager.operational, request.params.id, false, request.body?.note) });
  });
  api.get('/theses/:id/pdf', asyncRoute(async (request, response) => {
    await streamThesisPdf(manager, String(request.params.id), request, response);
  }));

  const importHandler = asyncRoute(async (request, response) => {
    await jobs.run('PDF import', async () => {
      const upload = await receiveMultipartPdf(request, config);
      try {
        const result = await importThesisPdf({
          manager,
          sourcePath: upload.temporaryPath,
          originalName: upload.originalName,
          mimeType: upload.mimeType,
          permissionAttested: upload.permissionAttested,
          metadata: upload.metadata,
        });
        response.status(201).json({ data: result, ...(result.warnings.length ? { warnings: result.warnings } : {}) });
      } finally {
        await unlink(upload.temporaryPath).catch(() => undefined);
      }
    });
  });
  api.post('/imports', importHandler);
  api.post('/theses/import', importHandler);

  api.get('/search/facets', (request, response) => {
    const corpusKind = requestedCorpus(request.query.corpusKind) as CorpusKind;
    const programs = (): string[] =>
      (manager.operational
        .prepare(
          `SELECT DISTINCT trim(t.program) AS value
           FROM theses t JOIN metadata_evidence me
             ON me.thesis_id = t.id AND me.field_name = 'program' AND me.review_state = 'verified'
           WHERE t.status = 'verified' AND t.review_state = 'verified' AND t.corpus_kind = ?
             AND length(trim(coalesce(t.program, ''))) > 0
           ORDER BY value LIMIT 100`,
        )
        .all(corpusKind) as Array<{ value: string }>).map((row) => row.value);
    const concepts = (conceptType: 'topic' | 'method' | 'technology'): string[] =>
      (manager.operational
        .prepare(
          `SELECT DISTINCT c.label AS value
           FROM thesis_concepts tc JOIN concepts c ON c.id = tc.concept_id
           JOIN theses t ON t.id = tc.thesis_id
           WHERE t.status = 'verified' AND t.review_state = 'verified' AND t.corpus_kind = ?
             AND tc.review_state = 'verified' AND c.concept_type = ?
           ORDER BY c.normalized_label LIMIT 100`,
        )
        .all(corpusKind, conceptType) as Array<{ value: string }>).map((row) => row.value);
    const years = (manager.operational
      .prepare(
        `SELECT DISTINCT year FROM theses
         WHERE status = 'verified' AND review_state = 'verified' AND corpus_kind = ? AND year IS NOT NULL
         ORDER BY year DESC LIMIT 100`,
      )
      .all(corpusKind) as Array<{ year: number }>).map((row) => row.year);
    response.json({
      data: {
        years,
        programs: programs(),
        topics: concepts('topic'),
        methods: concepts('method'),
        technologies: concepts('technology'),
      },
    });
  });

  api.get('/search', (request, response) => {
    const query = stringQuery(request.query.q) ?? '';
    const result = searchVerified(manager.operational, {
      query,
      year: integerQuery(request.query.year, 'year'),
      corpusKind: requestedCorpus(request.query.corpusKind) as CorpusKind,
      program: stringQuery(request.query.program),
      topic: stringQuery(request.query.topic),
      method: stringQuery(request.query.method),
      technology: stringQuery(request.query.technology),
      limit: integerQuery(request.query.limit, 'limit') ?? readSettings(manager).defaultPageSize,
      offset: integerQuery(request.query.offset, 'offset'),
    });
    response.json({
      data: { items: result.items, query },
      meta: {
        total: result.total,
        page: Math.floor(result.offset / result.limit) + 1,
        pageSize: result.limit,
        totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
        corpusRevision: result.corpusRevision,
      },
    });
  });
  api.get('/theses/:id/related', asyncRoute(async (request, response) => {
    const thesisId = String(request.params.id);
    const source = getThesisSummary(manager.operational, thesisId);
    await jobs.run('similarity mining', () => runSimilarityMining(manager, source.corpusKind));
    response.json({ data: { source, items: rankRelatedStudies(manager.operational, thesisId, integerQuery(request.query.limit, 'limit') ?? 8) } });
  }));
  api.post('/compare', (request, response) => {
    const thesisIds = request.body?.thesisIds;
    if (!Array.isArray(thesisIds) || thesisIds.some((id) => typeof id !== 'string')) throw new AppError(400, 'INVALID_COMPARE', 'thesisIds must be an array of IDs.');
    response.json({ data: compareTheses(manager.operational, thesisIds) satisfies CompareData });
  });
  api.get('/analytics', (request, response) => {
    response.json({ data: getAnalytics(manager, requestedCorpus(request.query.corpusKind) as CorpusKind) });
  });
  api.get('/continuity', asyncRoute(async (request, response) => {
    const items = await jobs.run('continuity mining', () => runContinuityMining(manager, {
      corpusKind: requestedCorpus(request.query.corpusKind) as CorpusKind,
      limit: integerQuery(request.query.limit, 'limit'),
    }));
    response.json({ data: { items, notice: 'Candidate evidence - not a proven research gap' } });
  }));
  api.post('/etl/runs', asyncRoute(async (request, response) => {
    const corpusKind = requestedCorpus(request.body?.corpusKind) as CorpusKind;
    response.status(201).json({ data: await jobs.run('ETL refresh', () => runEtlSnapshot(manager, { corpusKind })) });
  }));
  api.post('/warehouse/refresh', asyncRoute(async (request, response) => {
    const corpusKind = requestedCorpus(request.body?.corpusKind) as CorpusKind;
    response.status(201).json({ data: await jobs.run('ETL refresh', () => runEtlSnapshot(manager, { corpusKind })) });
  }));
  api.get('/warehouse/status', (request, response) => {
    const corpusKind = requestedCorpus(request.query.corpusKind) as CorpusKind;
    const sourceRevision = getCorpusRevision(manager.operational);
    const snapshot = manager.warehouse
      .prepare(
        `SELECT id, source_revision AS sourceRevision, created_at AS createdAt,
                thesis_count AS thesisCount, checksum
         FROM warehouse_snapshots WHERE corpus_kind = ?
         ORDER BY source_revision DESC, created_at DESC LIMIT 1`,
      )
      .get(corpusKind) as Record<string, unknown> | undefined;
    response.json({ data: { corpusKind, sourceRevision, snapshot: snapshot ?? null, stale: !snapshot || snapshot.sourceRevision !== sourceRevision } });
  });
  api.get('/warehouse/runs', (request, response) => {
    const corpusKind = requestedCorpus(request.query.corpusKind) as CorpusKind;
    response.json({
      data: {
        items: listEtlRuns(manager, corpusKind, integerQuery(request.query.limit, 'limit') ?? 20),
      },
    });
  });
  api.get('/warehouse/runs/:id', (request, response) => {
    response.json({ data: getEtlRun(manager, request.params.id) });
  });
  api.get('/analytics/frequencies', (request, response) => {
    const analytics = getAnalytics(manager, requestedCorpus(request.query.corpusKind) as CorpusKind);
    response.json({ data: { snapshot: analytics.snapshot, items: analytics.topTerms } });
  });
  api.get('/analytics/trends', (request, response) => {
    const analytics = getAnalytics(manager, requestedCorpus(request.query.corpusKind) as CorpusKind);
    response.json({ data: { snapshot: analytics.snapshot, items: analytics.countsByYear } });
  });
  api.get('/analytics/co-occurrences', (request, response) => {
    const corpusKind = requestedCorpus(request.query.corpusKind) as CorpusKind;
    const snapshot = manager.warehouse
      .prepare('SELECT id FROM warehouse_snapshots WHERE corpus_kind = ? ORDER BY source_revision DESC LIMIT 1')
      .get(corpusKind) as { id: string } | undefined;
    const items = snapshot
      ? manager.warehouse
          .prepare(
            `SELECT left_dim.label AS leftLabel, left_dim.concept_type AS leftKind,
                    right_dim.label AS rightLabel, right_dim.concept_type AS rightKind,
                    count(DISTINCT left_fact.thesis_id) AS count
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
             GROUP BY left_fact.concept_key, right_fact.concept_key
             ORDER BY count DESC, leftLabel, rightLabel LIMIT 50`,
          )
          .all(snapshot.id)
      : [];
    response.json({ data: { snapshotId: snapshot?.id ?? null, items } });
  });
  api.get('/analytics/continuity', asyncRoute(async (request, response) => {
    const items = await jobs.run('continuity mining', () => runContinuityMining(manager, {
      corpusKind: requestedCorpus(request.query.corpusKind) as CorpusKind,
      limit: integerQuery(request.query.limit, 'limit'),
    }));
    response.json({ data: { items, notice: 'Candidate evidence - not a proven research gap' } });
  }));
  api.post('/evaluation/runs', (request, response) => {
    response.status(201).json({ data: runEvaluation(manager, request.body) });
  });
  api.get('/evaluation/runs/:id/:format', (request, response) => {
    const artifact = evaluationArtifactPath(manager, String(request.params.id), String(request.params.format));
    response.download(artifact);
  });
  api.post('/relationships', (request, response) => {
    const { sourceThesisId, targetThesisId, relationshipType = 'related', reviewState = 'candidate' } = request.body ?? {};
    if (typeof sourceThesisId !== 'string' || typeof targetThesisId !== 'string' || sourceThesisId === targetThesisId) {
      throw new AppError(400, 'INVALID_RELATIONSHIP', 'Provide two distinct thesis IDs.');
    }
    if (!['candidate', 'confirmed', 'dismissed'].includes(reviewState)) {
      throw new AppError(400, 'INVALID_RELATIONSHIP_STATE', 'Relationship state must be candidate, confirmed, or dismissed.');
    }
    const source = getThesisSummary(manager.operational, sourceThesisId);
    const target = getThesisSummary(manager.operational, targetThesisId);
    if (source.corpusKind !== target.corpusKind) throw new AppError(422, 'CORPUS_MIXING_BLOCKED', 'Real and synthetic relationships cannot be mixed.');
    if (source.status !== 'verified' || target.status !== 'verified') {
      throw new AppError(422, 'VERIFICATION_REQUIRED', 'Relationships require verified theses.');
    }
    const relationshipId = randomUUID();
    const now = new Date().toISOString();
    withTransaction(manager.operational, () => {
      manager.operational
        .prepare(
          `INSERT INTO research_relationships(
            id, source_thesis_id, target_thesis_id, relationship_type, review_state,
            computed_score, explanation_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)
          ON CONFLICT(source_thesis_id, target_thesis_id, relationship_type) DO UPDATE SET
            review_state = excluded.review_state,
            explanation_json = excluded.explanation_json,
            updated_at = excluded.updated_at`,
        )
        .run(
          relationshipId,
          sourceThesisId,
          targetThesisId,
          String(relationshipType).slice(0, 100),
          reviewState,
          JSON.stringify({ note: typeof request.body?.note === 'string' ? request.body.note.slice(0, 2000) : null }),
          now,
          now,
        );
      manager.operational
        .prepare('UPDATE corpus_state SET relationship_revision = relationship_revision + 1, updated_at = ? WHERE singleton = 1')
        .run(now);
      writeAuditEvent(manager.operational, {
        eventType: 'relationship.updated',
        entityType: 'relationship',
        entityId: relationshipId,
        corpusRevision: getCorpusRevision(manager.operational),
        details: { sourceThesisId, targetThesisId, reviewState },
      });
    });
    response.status(201).json({ data: { id: relationshipId, sourceThesisId, targetThesisId, relationshipType, reviewState } });
  });
  api.post('/search/repair', asyncRoute(async (_request, response) => {
    response.json({ data: await jobs.run('search index repair', () => repairFts(manager.operational)) });
  }));
  api.post('/pql/execute', (request, response) => {
    const input = request.body as PqlExecuteInput;
    if (!input || typeof input.query !== 'string') throw new AppError(400, 'PQL_QUERY_REQUIRED', 'query must be text.', { field: 'query' });
    response.json({
      data: executePql(manager.operational, input.query, {
        explain: input.explain,
        corpusKind: requestedCorpus(input.corpusKind) as CorpusKind,
      }),
    });
  });
  api.get('/pql/saved', (_request, response) => {
    const items = manager.operational
      .prepare(
        `SELECT id, name, query_text AS queryText, created_at AS createdAt, updated_at AS updatedAt
         FROM saved_pql_queries ORDER BY name COLLATE NOCASE, id`,
      )
      .all();
    response.json({ data: { items } });
  });
  api.post('/pql/saved', (request, response) => {
    const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
    const queryText = typeof request.body?.queryText === 'string' ? request.body.queryText.trim() : '';
    if (!name || name.length > 100) throw new AppError(400, 'PQL_SAVED_NAME', 'Saved query names must be between 1 and 100 characters.');
    compilePql(queryText, { corpusKind: requestedCorpus(request.body?.corpusKind) as CorpusKind });
    const id = randomUUID();
    const now = new Date().toISOString();
    manager.operational
      .prepare('INSERT INTO saved_pql_queries(id, name, query_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, queryText, now, now);
    response.status(201).json({ data: { id, name, queryText, createdAt: now, updatedAt: now } });
  });
  api.patch('/pql/saved/:id', (request, response) => {
    const existing = manager.operational
      .prepare('SELECT id, name, query_text AS queryText FROM saved_pql_queries WHERE id = ?')
      .get(request.params.id) as { id: string; name: string; queryText: string } | undefined;
    if (!existing) throw new AppError(404, 'PQL_SAVED_NOT_FOUND', 'The saved PQL query was not found.');
    const name = request.body?.name === undefined ? existing.name : typeof request.body.name === 'string' ? request.body.name.trim() : '';
    const queryText = request.body?.queryText === undefined ? existing.queryText : typeof request.body.queryText === 'string' ? request.body.queryText.trim() : '';
    if (!name || name.length > 100) throw new AppError(400, 'PQL_SAVED_NAME', 'Saved query names must be between 1 and 100 characters.');
    compilePql(queryText, { corpusKind: requestedCorpus(request.body?.corpusKind) as CorpusKind });
    const now = new Date().toISOString();
    manager.operational.prepare('UPDATE saved_pql_queries SET name = ?, query_text = ?, updated_at = ? WHERE id = ?').run(name, queryText, now, existing.id);
    response.json({ data: { id: existing.id, name, queryText, updatedAt: now } });
  });
  api.delete('/pql/saved/:id', (request, response) => {
    const deleted = manager.operational.prepare('DELETE FROM saved_pql_queries WHERE id = ?').run(request.params.id);
    if (deleted.changes === 0) throw new AppError(404, 'PQL_SAVED_NOT_FOUND', 'The saved PQL query was not found.');
    response.status(204).end();
  });
  api.get('/backups', asyncRoute(async (_request, response) => {
    response.json({ data: { items: await listBackups(manager) } });
  }));
  api.post('/backups', asyncRoute(async (_request, response) => {
    response.status(201).json({ data: await jobs.run('backup creation', () => backupCorpus(manager)) });
  }));
  api.get('/settings', (_request, response) => response.json({ data: readSettings(manager) }));
  api.patch('/settings', (request, response) => response.json({ data: updateSettings(manager, request.body as Partial<SettingsData>) }));

  api.use((_request, _response, next) => next(new AppError(404, 'API_NOT_FOUND', 'API endpoint not found.')));
  app.use('/api/v1', api);

  if (options.viteMiddleware) {
    app.use(options.viteMiddleware);
  } else if (options.serveStatic !== false && existsSync(path.join(config.clientDistDir, 'index.html'))) {
    app.use(express.static(config.clientDistDir, { index: false, maxAge: '1h' }));
    app.use((request, response, next) => {
      if (request.method !== 'GET' || request.path.startsWith('/api/')) return next();
      response.sendFile(path.join(config.clientDistDir, 'index.html'));
    });
  }
  app.use(errorMiddleware);
  return app;
}
