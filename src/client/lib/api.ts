import type {
  AnalyticsData,
  BackupRecord,
  ComparisonData,
  ContinuitySignal,
  DashboardData,
  EvaluationJudgmentSet,
  EvaluationRunSummary,
  EtlRunDetail,
  EtlRunSummary,
  PqlResult,
  RelatedStudy,
  ReviewWorkspaceData,
  SavedPqlQuery,
  SystemSettings,
  SystemStatus,
  ThesisDetail,
  ThesisSection,
  ThesisSummary,
} from './types';

const API_BASE = '/api/v1';

interface ApiEnvelope<T> {
  data?: T;
  meta?: unknown;
  warnings?: string[];
  error?: string | { message?: string };
  message?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, status = 0, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

function unwrap<T>(payload: T | ApiEnvelope<T>): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as ApiEnvelope<T>).data as T;
  }
  return payload as T;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function searchExcerpt(value: unknown): string | null {
  const excerpt = text(value);
  return excerpt ? excerpt.replaceAll('[hit]', '').replaceAll('[/hit]', '') : null;
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (typeof item === 'string' && item.trim()) return [item];
      const itemRecord = record(item);
      const label = text(itemRecord.displayName) ?? text(itemRecord.label) ?? text(itemRecord.name);
      return label ? [label] : [];
    });
  }
  const single = text(value);
  return single ? single.split(/[,;|]/).map((item) => item.trim()).filter(Boolean) : [];
}

function reviewState(value: unknown): ThesisSummary['status'] {
  switch (value) {
    case 'verified':
    case 'archived':
    case 'needs_review':
    case 'unavailable':
    case 'imported':
      return value;
    case 'draft':
    case 'unreviewed':
      return 'needs_review';
    case 'rejected':
      return 'unavailable';
    default:
      return 'imported';
  }
}

function corpusKind(value: unknown): ThesisSummary['corpusKind'] {
  return value === 'real' || value === 'synthetic' ? value : 'unknown';
}

function adaptEvidence(value: unknown) {
  const entries = Array.isArray(value) ? value : [];
  return entries.map((item, index) => {
    const source = record(item);
    return {
      id: text(source.id) ?? `evidence-${index}`,
      section: text(source.section) ?? text(source.matchedField) ?? undefined,
      page: numberValue(source.page) ?? numberValue(source.pageStart),
      excerpt: text(source.excerpt),
      sourceKind: 'source_pdf' as const,
      reviewState: 'verified' as const,
    };
  });
}

export function adaptThesisSummary(value: unknown): ThesisSummary {
  const source = record(value);
  const evidenceRef = record(source.evidenceRef);
  const evidence = adaptEvidence(source.evidence);
  return {
    id: text(source.id) ?? 'unknown-record',
    title: text(source.title),
    authors: stringList(source.authors).length
      ? stringList(source.authors)
      : stringList(source.authorNames),
    year: numberValue(source.year),
    program: text(source.program),
    status: reviewState(source.reviewState ?? source.status),
    corpusKind: corpusKind(source.corpusKind),
    abstract: text(source.abstract),
    matchedSection:
      text(source.matchedSection) ?? evidence[0]?.section ?? text(record(source.match).section),
    matchedPage:
      numberValue(source.matchedPage) ?? evidence[0]?.page ?? numberValue(record(source.match).page),
    excerpt: searchExcerpt(source.excerpt),
    score: numberValue(source.score),
    topics: stringList(source.topics).length ? stringList(source.topics) : stringList(source.topic),
    methods: stringList(source.methods).length
      ? stringList(source.methods)
      : stringList(source.researchMethod),
    technologies: stringList(source.technologies),
    updatedAt: text(source.updatedAt),
    revision: numberValue(source.revision),
    matchedField: text(source.matchedField),
    matchedTerms: stringList(source.matchedTerms),
    corpusRevision: numberValue(source.corpusRevision),
    evidenceRef: text(evidenceRef.id)
      ? {
          type:
            evidenceRef.type === 'metadata' ||
            evidenceRef.type === 'keyword' ||
            evidenceRef.type === 'concept' ||
            evidenceRef.type === 'section' ||
            evidenceRef.type === 'page'
              ? evidenceRef.type
              : 'metadata',
          id: text(evidenceRef.id) as string,
          section: text(evidenceRef.section),
          pageStart: numberValue(evidenceRef.pageStart),
          pageEnd: numberValue(evidenceRef.pageEnd),
        }
      : null,
  };
}

function adaptSection(value: unknown): ThesisSection {
  const source = record(value);
  return {
    id: text(source.id) ?? undefined,
    kind: text(source.kind) ?? 'other',
    label: text(source.label) ?? undefined,
    text: text(source.text) ?? text(source.content),
    reviewState: reviewState(source.reviewState),
    sourceKind:
      source.provenance === 'manual' || source.provenance === 'extracted'
        ? source.provenance
        : source.sourceKind === 'manual' || source.sourceKind === 'extracted'
          ? source.sourceKind
          : 'unknown',
    pageFrom: numberValue(source.pageFrom) ?? numberValue(source.sourcePageStart),
    pageTo: numberValue(source.pageTo) ?? numberValue(source.sourcePageEnd),
  };
}

export function adaptThesisDetail(value: unknown): ThesisDetail {
  const source = record(value);
  const summary = adaptThesisSummary(source);
  const sourceFile = record(source.sourceFile);
  let sections = Array.isArray(source.sections) ? source.sections.map(adaptSection) : [];
  if (!sections.length) {
    sections = [
      ['abstract', source.abstract],
      ['research_problem', source.researchProblem],
      ['objectives', source.objectives],
      ['methodology', source.methodology],
      ['findings', source.findings],
      ['limitations', source.limitations],
      ['recommendations', source.recommendations],
    ].map(([kind, content]) => ({
      kind: String(kind),
      text: text(content),
      reviewState: text(content) ? summary.status : 'unavailable',
      sourceKind: 'unknown',
      pageFrom: null,
      pageTo: null,
    }));
  }
  const sourceEvidence = adaptEvidence(source.evidence);
  const evidence = sourceEvidence.length
    ? sourceEvidence
    : sections
        .filter(
          (section) =>
            section.reviewState === 'verified' &&
            section.text !== null &&
            section.pageFrom !== null &&
            section.pageFrom !== undefined,
        )
        .slice(0, 8)
        .map((section, index) => ({
          id: section.id ?? `section-evidence-${index}`,
          section: section.label ?? section.kind,
          page: section.pageFrom,
          excerpt: section.text,
          sourceKind: 'source_pdf' as const,
          reviewState: 'verified' as const,
        }));
  return {
    ...summary,
    abstract: text(source.abstract),
    sourceFileName: text(source.sourceFileName) ?? text(sourceFile.originalName),
    sourceHash: text(source.sourceHash) ?? text(sourceFile.sha256),
    pageCount: numberValue(source.pageCount) ?? numberValue(sourceFile.pageCount),
    importedAt: text(source.importedAt) ?? text(sourceFile.importedAt),
    verifiedAt: text(source.verifiedAt),
    sourceAvailable: Boolean(source.sourceAvailable ?? text(sourceFile.id)),
    permissionConfirmed: Boolean(source.permissionConfirmed ?? sourceFile.permissionAttested),
    sections,
    keywords: stringList(source.keywords),
    evidence,
  };
}

function adaptDashboard(value: unknown): DashboardData {
  const source = record(value);
  const counts = record(source.counts);
  const recent = Array.isArray(source.recent) ? source.recent.map(adaptThesisSummary) : [];
  const total = numberValue(source.totalTheses) ?? numberValue(counts.theses);
  const syntheticCount = numberValue(counts.synthetic) ?? 0;
  return {
    corpusKind:
      source.corpusKind === 'real' || source.corpusKind === 'synthetic'
        ? source.corpusKind
        : total !== null && total > 0 && syntheticCount === total
          ? 'synthetic'
          : syntheticCount === 0
            ? 'real'
            : 'unknown',
    corpusLabel: text(source.corpusLabel) ?? undefined,
    offlineReady: source.offlineReady === true,
    totalTheses: total,
    verifiedTheses: numberValue(source.verifiedTheses) ?? numberValue(counts.verified),
    needsReview: numberValue(source.needsReview) ?? numberValue(counts.needsReview),
    searchablePages: numberValue(source.searchablePages),
    recentTheses: Array.isArray(source.recentTheses)
      ? source.recentTheses.map(adaptThesisSummary)
      : recent,
    reviewQueue: Array.isArray(source.reviewQueue)
      ? source.reviewQueue.map(adaptThesisSummary)
      : recent.filter((item) => item.status === 'needs_review'),
    revisions: source.revisions
      ? (source.revisions as DashboardData['revisions'])
      : {
          corpus: numberValue(source.corpusRevision),
          warehouseState: source.warehouseStale === true ? 'stale' : 'current',
        },
    continuitySignals: Array.isArray(source.continuitySignals)
      ? (source.continuitySignals as DashboardData['continuitySignals'])
      : [],
    lastBackupAt: text(source.lastBackupAt),
    lastEtlAt: text(source.lastEtlAt),
  };
}

function adaptSystemStatus(value: unknown): SystemStatus {
  const source = record(value);
  const app = record(source.app);
  const corpus = record(source.corpus);
  const warehouse = record(source.warehouse);
  const sqlite = record(source.sqlite);
  return {
    appName: text(source.appName) ?? text(app.name) ?? undefined,
    version: text(source.version) ?? text(app.version) ?? undefined,
    status:
      source.status === 'ready' || source.status === 'degraded' || source.status === 'starting'
        ? source.status
        : sqlite.fts5 === false
          ? 'degraded'
          : 'ready',
    corpusKind: corpusKind(source.corpusKind ?? corpus.kind),
    corpusLabel: text(source.corpusLabel) ?? undefined,
    offlineReady: source.offlineReady === true,
    bindAddress: text(source.bindAddress) ?? text(app.host) ?? undefined,
    revisions: source.revisions
      ? (source.revisions as SystemStatus['revisions'])
      : {
          corpus: numberValue(corpus.revision),
          warehouse: numberValue(warehouse.latestSourceRevision),
          warehouseState: warehouse.stale === true ? 'stale' : 'current',
        },
    warnings: Array.isArray(source.warnings) ? stringList(source.warnings) : [],
  };
}

function adaptSettings(value: unknown): SystemSettings {
  const source = record(value);
  const mode = source.corpusMode;
  return {
    corpusKind:
      mode === 'real' || mode === 'synthetic' ? mode : corpusKind(source.corpusKind),
    corpusLabel: text(source.corpusLabel) ?? text(source.displayName) ?? undefined,
    bindAddress: text(source.bindAddress) ?? undefined,
    port: numberValue(source.port) ?? undefined,
    dataDirectory: text(source.dataDirectory) ?? undefined,
    storageDirectory: text(source.storageDirectory) ?? undefined,
    backupDirectory: text(source.backupDirectory) ?? undefined,
    maxPdfMegabytes: numberValue(source.maxPdfMegabytes) ?? undefined,
    defaultPageSize: numberValue(source.defaultPageSize) ?? undefined,
    offlineOnly: source.offlineOnly === true,
  };
}

function pqlStage(code: string | null): NonNullable<PqlResult['diagnostics']>[number]['stage'] {
  if (
    code &&
    ['PQL_CHARACTER', 'PQL_ESCAPE', 'PQL_UNTERMINATED_STRING', 'PQL_NUMBER', 'PQL_TOO_LARGE'].includes(code)
  ) {
    return 'lexer';
  }
  if (code && ['PQL_SYNTAX', 'PQL_OPERATOR', 'PQL_LITERAL', 'PQL_QUERY_REQUIRED'].includes(code)) {
    return 'parser';
  }
  if (code?.startsWith('PQL_')) return 'semantic';
  return 'execution';
}

function adaptPqlDiagnostic(value: unknown) {
  const source = record(value);
  const location = record(source.location);
  const code = text(source.code);
  const stage =
    source.stage === 'lexer' ||
    source.stage === 'parser' ||
    source.stage === 'semantic' ||
    source.stage === 'execution'
      ? source.stage
      : pqlStage(code);
  return {
    stage,
    code: code ?? undefined,
    message: text(source.message) ?? 'The PQL interpreter rejected this query.',
    line: numberValue(source.line) ?? numberValue(location.line) ?? undefined,
    column: numberValue(source.column) ?? numberValue(location.column) ?? undefined,
    hint: text(source.hint) ?? undefined,
  } satisfies NonNullable<PqlResult['diagnostics']>[number];
}

export function adaptPqlResult(value: unknown, query: string): PqlResult {
  const source = record(value);
  const tokens = Array.isArray(source.tokens)
    ? source.tokens.map((item) => {
        const token = record(item);
        const location = record(token.location);
        return {
          kind: text(token.kind) ?? text(token.type) ?? 'UNKNOWN',
          lexeme: typeof token.lexeme === 'string' ? token.lexeme : '',
          line: numberValue(token.line) ?? numberValue(location.line) ?? undefined,
          column: numberValue(token.column) ?? numberValue(location.column) ?? undefined,
        };
      })
    : [];
  return {
    query,
    tokens,
    ast: source.ast,
    plan: source.plan,
    rows: Array.isArray(source.items) ? source.items.map(adaptThesisSummary) : [],
    diagnostics: Array.isArray(source.diagnostics)
      ? source.diagnostics.map(adaptPqlDiagnostic)
      : [],
    durationMs: numberValue(source.durationMs),
    corpusRevision: numberValue(source.corpusRevision) ?? numberValue(source.sourceRevision),
    limitedTo: numberValue(record(source.plan).limit),
  };
}

export function adaptPqlError(reason: unknown, query: string): PqlResult | null {
  if (!(reason instanceof ApiError) || reason.status < 400 || reason.status >= 500) return null;
  const payload = record(reason.details);
  const structured = record(payload.error);
  const code = text(structured.code);
  if (!code?.startsWith('PQL_')) return null;
  return {
    query,
    tokens: [],
    ast: null,
    plan: null,
    rows: [],
    diagnostics: [
      adaptPqlDiagnostic({
        code,
        message: text(structured.message) ?? reason.message,
        location: structured.location,
      }),
    ],
    durationMs: null,
    corpusRevision: null,
    limitedTo: null,
  };
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal,
  preserveEnvelope = false,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal,
      credentials: 'same-origin',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('The local PACS service could not be reached.', 0, error);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = undefined;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const envelope = payload as ApiEnvelope<unknown> | undefined;
    const nestedMessage =
      typeof envelope?.error === 'object' ? envelope.error.message : envelope?.error;
    const message =
      nestedMessage ?? envelope?.message ?? `The local service returned ${response.status}.`;
    throw new ApiError(message, response.status, payload);
  }

  return preserveEnvelope ? payload as T : unwrap(payload as T | ApiEnvelope<T>);
}

function withQuery(path: string, values: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export const api = {
  getDashboard: (signal?: AbortSignal) =>
    request<unknown>('/dashboard', {}, signal).then(adaptDashboard),
  getSystemStatus: (signal?: AbortSignal) =>
    request<unknown>('/system/status', {}, signal).then(adaptSystemStatus),
  getTheses: (
    filters: {
      query?: string;
      status?: string;
      reviewState?: string;
      year?: number;
      program?: string;
      topic?: string;
      method?: string;
      technology?: string;
      page?: number;
      pageSize?: number;
    } = {},
    signal?: AbortSignal,
  ) =>
    request<ApiEnvelope<unknown>>(
      withQuery('/theses', filters),
      {},
      signal,
      true,
    ).then((value) => {
      const envelope = record(value);
      const source = record(envelope.data);
      const metadata = record(envelope.meta);
      const items = Array.isArray(envelope.data)
        ? envelope.data
        : Array.isArray(source.items)
          ? source.items
          : Array.isArray(source.theses)
            ? source.theses
            : [];
      return {
        items: items.map(adaptThesisSummary),
        meta: {
          page: numberValue(metadata.page) ?? filters.page ?? 1,
          pageSize: numberValue(metadata.pageSize) ?? filters.pageSize ?? 20,
          total: numberValue(metadata.total) ?? items.length,
          totalPages: numberValue(metadata.totalPages) ?? 1,
          corpusRevision: numberValue(metadata.corpusRevision),
        },
      };
    }),
  search: (
    filters: {
      query: string;
      year?: number;
      program?: string;
      topic?: string;
      method?: string;
      technology?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ) =>
    request<ApiEnvelope<unknown>>(
      withQuery('/search', {
        q: filters.query,
        year: filters.year,
        program: filters.program,
        topic: filters.topic,
        method: filters.method,
        technology: filters.technology,
        limit: filters.limit,
        offset: filters.offset,
      }),
      {},
      signal,
      true,
    ).then((value) => {
      const envelope = record(value);
      const source = record(envelope.data);
      const metadata = record(envelope.meta);
      const items = Array.isArray(envelope.data) ? envelope.data : Array.isArray(source.items) ? source.items : [];
      const pageSize = numberValue(metadata.pageSize) ?? filters.limit ?? 20;
      return {
        items: items.map(adaptThesisSummary),
        meta: {
          page: numberValue(metadata.page) ?? Math.floor((filters.offset ?? 0) / pageSize) + 1,
          pageSize,
          total: numberValue(metadata.total) ?? items.length,
          totalPages: numberValue(metadata.totalPages) ?? 1,
          corpusRevision: numberValue(metadata.corpusRevision),
        },
      };
    }),
  getSearchFacets: (signal?: AbortSignal) =>
    request<unknown>('/search/facets', {}, signal).then((value) => {
      const source = record(value);
      return {
        years: (Array.isArray(source.years) ? source.years : []).flatMap((item) => {
          const parsed = numberValue(item);
          return parsed === null ? [] : [parsed];
        }),
        programs: stringList(source.programs),
        topics: stringList(source.topics),
        methods: stringList(source.methods),
        technologies: stringList(source.technologies),
      };
    }),
  getThesis: (id: string, signal?: AbortSignal) =>
    request<unknown>(`/theses/${encodeURIComponent(id)}`, {}, signal).then(adaptThesisDetail),
  getReviewWorkspace: (id: string, signal?: AbortSignal) =>
    request<unknown>(`/theses/${encodeURIComponent(id)}/review`, {}, signal).then(
      (value): ReviewWorkspaceData => {
        const source = record(value);
        const pages = Array.isArray(source.pages) ? source.pages : [];
        return {
          thesis: adaptThesisDetail(source.thesis ?? value),
          pages: pages.flatMap((item) => {
            const page = record(item);
            const pageNumber = numberValue(page.pageNumber);
            if (pageNumber === null) return [];
            return [
              {
                id: text(page.id) ?? `page-${pageNumber}`,
                pageNumber,
                extractedText: text(page.extractedText),
                reviewState: reviewState(page.reviewState),
              },
            ];
          }),
          verificationHistory: Array.isArray(source.verificationHistory)
            ? source.verificationHistory.flatMap((item) => {
                const event = record(item);
                const id = text(event.id);
                const action = text(event.action);
                const thesisRevision = numberValue(event.thesisRevision);
                const createdAt = text(event.createdAt);
                if (!id || !action || thesisRevision === null || !createdAt) return [];
                return [{
                  id,
                  action,
                  thesisRevision,
                  reviewer: text(event.reviewer),
                  note: text(event.note),
                  createdAt,
                }];
              })
            : [],
        };
      },
    ),
  pdfUrl: (id: string) => `${API_BASE}/theses/${encodeURIComponent(id)}/pdf`,
  importPdf: (file: File, permissionAttested: boolean, signal?: AbortSignal) => {
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('permissionAttested', String(permissionAttested));
    return request<unknown>('/imports', { method: 'POST', body }, signal).then((value) => {
      const source = record(value);
      return adaptThesisDetail(source.thesis ?? value);
    });
  },
  saveReview: (id: string, changes: unknown, signal?: AbortSignal) =>
    request<unknown>(
      `/theses/${encodeURIComponent(id)}/review`,
      { method: 'PATCH', body: JSON.stringify(changes) },
      signal,
    ).then((value) => adaptThesisDetail(record(value).thesis ?? value)),
  verifyThesis: (
    id: string,
    approvals: { expectedRevision?: number; sectionIds?: string[]; approvedPageNumbers?: number[] } = {},
    signal?: AbortSignal,
  ) =>
    request<unknown>(
      `/theses/${encodeURIComponent(id)}/verify`,
      {
        method: 'POST',
        body: JSON.stringify({ reviewer: 'Local curator', ...approvals }),
      },
      signal,
    ).then((value) => adaptThesisDetail(record(value).thesis ?? value)),
  getRelated: (id: string, signal?: AbortSignal) =>
    request<unknown>(`/theses/${encodeURIComponent(id)}/related`, {}, signal).then((value) => {
      const source = record(value);
      const items = Array.isArray(value) ? value : Array.isArray(source.items) ? source.items : [];
      return items.map((item): RelatedStudy => {
        const related = record(item);
        const explanation = record(related.explanation);
        const sharedTerms = Array.isArray(explanation.sharedTerms)
          ? explanation.sharedTerms.flatMap((term) => {
              const termRecord = record(term);
              const label = text(termRecord.term) ?? text(term);
              return label ? [label] : [];
            })
          : stringList(related.sharedTerms);
        return {
          thesis: adaptThesisSummary(related.thesis),
          similarity: numberValue(related.similarity) ?? numberValue(related.score) ?? 0,
          sharedTerms,
          sharedConcepts: stringList(related.sharedConcepts),
          algorithm: text(related.algorithm) ?? 'TF-IDF cosine v1',
          corpusRevision: numberValue(related.corpusRevision),
          evidence: adaptEvidence(related.evidence),
        };
      });
    }),
  compare: (thesisIds: string[], signal?: AbortSignal) =>
    request<unknown>(
      '/compare',
      { method: 'POST', body: JSON.stringify({ thesisIds }) },
      signal,
    ).then((value): ComparisonData => {
      const source = record(value);
      const theses = Array.isArray(source.theses) ? source.theses.map(adaptThesisDetail) : [];
      const firstPair = Array.isArray(source.pairs) ? record(source.pairs[0]) : {};
      const sharedTerms = Array.isArray(firstPair.sharedTerms)
        ? firstPair.sharedTerms.flatMap((term) => {
            const label = text(record(term).term) ?? text(term);
            return label ? [label] : [];
          })
        : stringList(source.sharedTerms);
      return {
        left: theses[0] ?? adaptThesisDetail(record(source).left),
        right: theses[1] ?? adaptThesisDetail(record(source).right),
        sharedTerms,
        notes: text(source.notice) ? [String(source.notice)] : stringList(source.notes),
      };
    }),
  confirmRelationship: (sourceThesisId: string, targetThesisId: string, signal?: AbortSignal) =>
    request<unknown>(
      '/relationships',
      {
        method: 'POST',
        body: JSON.stringify({
          sourceThesisId,
          targetThesisId,
          relationshipType: 'related',
          reviewState: 'confirmed',
        }),
      },
      signal,
    ).then((value) => {
      const source = record(value);
      return {
        id: text(source.id) ?? 'confirmed-relationship',
        sourceThesisId: text(source.sourceThesisId) ?? sourceThesisId,
        targetThesisId: text(source.targetThesisId) ?? targetThesisId,
        reviewState: text(source.reviewState) ?? 'confirmed',
      };
    }),
  getAnalytics: (signal?: AbortSignal) =>
    request<unknown>('/analytics', {}, signal).then((value): AnalyticsData => {
      const source = record(value);
      const snapshot = record(source.snapshot);
      const frequencies: NonNullable<AnalyticsData['frequencies']> = {};
      if (Array.isArray(source.topTerms)) {
        for (const item of source.topTerms) {
          const term = record(item);
          const key =
            term.kind === 'topic'
              ? 'topics'
              : term.kind === 'method'
                ? 'methods'
                : term.kind === 'technology'
                  ? 'technologies'
                  : 'keywords';
          const row = {
            label: text(term.label) ?? 'Unavailable',
            count: numberValue(term.count) ?? 0,
          };
          frequencies[key] = [...(frequencies[key] ?? []), row];
        }
      }
      return {
        corpusKind: corpusKind(source.corpusKind) ?? 'unknown',
        snapshotId: text(source.snapshotId) ?? text(snapshot.id),
        snapshotAt: text(source.snapshotAt) ?? text(snapshot.createdAt),
        freshness:
          source.freshness === 'current' || source.freshness === 'stale' || source.freshness === 'never_run'
            ? source.freshness
            : source.snapshot
              ? 'unknown'
              : 'never_run',
        sourceCount: numberValue(source.sourceCount),
        warehouseCount: numberValue(source.warehouseCount) ?? numberValue(snapshot.thesisCount),
        frequencies,
        trends: Array.isArray(source.countsByYear)
          ? source.countsByYear.flatMap((item) => {
              const row = record(item);
              const year = numberValue(row.year);
              return year === null ? [] : [{ year, count: numberValue(row.count) ?? 0 }];
            })
          : [],
        cooccurrences: Array.isArray(source.cooccurrences)
          ? (source.cooccurrences as AnalyticsData['cooccurrences'])
          : [],
        qualityChecks: Array.isArray(source.qualityChecks)
          ? (source.qualityChecks as AnalyticsData['qualityChecks'])
          : [],
        insufficientReasons: stringList(source.insufficientReasons),
      };
    }),
  getContinuity: (signal?: AbortSignal) =>
    request<unknown>('/continuity', {}, signal).then((value): ContinuitySignal[] => {
      const source = record(value);
      const items = Array.isArray(value) ? value : Array.isArray(source.items) ? source.items : [];
      return items.map((item, index) => {
        const signal = record(item);
        const sources = Array.isArray(signal.sources) ? signal.sources : [];
        const firstSourceSection = sources
          .map((entry) => text(record(entry).section))
          .find((section) => section === 'limitations' || section === 'recommendations');
        const rawKind = text(signal.kind) ?? firstSourceSection;
        return {
          id: text(signal.id) ?? `continuity-${index}`,
          label: text(signal.label) ?? text(signal.term) ?? 'Candidate continuity evidence',
          detail:
            text(signal.detail) ??
            `${numberValue(signal.thesisCount) ?? sources.length} verified thesis records contain supporting evidence.`,
          strength: numberValue(signal.strength),
          runId: text(signal.runId),
          algorithmVersion: text(signal.algorithmVersion),
          score: numberValue(signal.score),
          documentFrequency: numberValue(signal.documentFrequency),
          phraseKind:
            signal.phraseKind === 'unigram' || signal.phraseKind === 'bigram' || signal.phraseKind === 'trigram'
              ? signal.phraseKind
              : 'unknown',
          explanation: text(signal.explanation),
          kind:
            rawKind === 'limitation' || rawKind === 'limitations'
              ? 'limitation'
              : rawKind === 'recommendation' || rawKind === 'recommendations'
                ? 'recommendation'
                : rawKind === 'theme'
                  ? 'theme'
                  : 'unknown',
          evidence: sources.map((entry) => {
            const evidence = record(entry);
            return {
              thesisId: text(evidence.thesisId) ?? undefined,
              thesisTitle: text(evidence.thesisTitle) ?? text(evidence.title) ?? undefined,
              section: text(evidence.section) ?? undefined,
              page: numberValue(evidence.page) ?? numberValue(evidence.pageStart),
              excerpt: text(evidence.excerpt),
              reviewState: 'verified' as const,
            };
          }),
        };
      });
    }),
  runEtl: (signal?: AbortSignal) =>
    request<{ status?: string; runId?: string; checks?: unknown[] }>(
      '/etl/runs',
      { method: 'POST' },
      signal,
    ),
  getEtlRuns: (signal?: AbortSignal) =>
    request<{ items?: EtlRunSummary[] }>('/warehouse/runs', {}, signal).then((value) =>
      Array.isArray(value.items) ? value.items : [],
    ),
  getEtlRun: (id: string, signal?: AbortSignal) =>
    request<EtlRunDetail>(`/warehouse/runs/${encodeURIComponent(id)}`, {}, signal),
  runEvaluation: (judgments: EvaluationJudgmentSet, signal?: AbortSignal) =>
    request<EvaluationRunSummary>(
      '/evaluation/runs',
      { method: 'POST', body: JSON.stringify(judgments) },
      signal,
    ),
  evaluationArtifactUrl: (runId: string, format: 'json' | 'csv') =>
    `${API_BASE}/evaluation/runs/${encodeURIComponent(runId)}/${format}`,
  executePql: (query: string, signal?: AbortSignal) =>
    request<unknown>(
      '/pql/execute',
      { method: 'POST', body: JSON.stringify({ query, explain: true }) },
      signal,
    )
      .then((value) => adaptPqlResult(value, query))
      .catch((reason: unknown) => {
        const diagnosticResult = adaptPqlError(reason, query);
        if (diagnosticResult) return diagnosticResult;
        throw reason;
      }),
  getSavedPqlQueries: (signal?: AbortSignal) =>
    request<{ items?: SavedPqlQuery[] }>('/pql/saved', {}, signal).then((value) =>
      Array.isArray(value.items) ? value.items : [],
    ),
  savePqlQuery: (name: string, queryText: string, signal?: AbortSignal) =>
    request<SavedPqlQuery>(
      '/pql/saved',
      { method: 'POST', body: JSON.stringify({ name, queryText }) },
      signal,
    ),
  deleteSavedPqlQuery: (id: string, signal?: AbortSignal) =>
    request<void>(`/pql/saved/${encodeURIComponent(id)}`, { method: 'DELETE' }, signal),
  getSettings: (signal?: AbortSignal) =>
    request<unknown>('/settings', {}, signal).then(adaptSettings),
  updateSettings: (settings: Partial<SystemSettings>, signal?: AbortSignal) =>
    request<unknown>(
      '/settings',
      {
        method: 'PATCH',
        body: JSON.stringify({
          ...(settings.corpusLabel !== undefined ? { displayName: settings.corpusLabel } : {}),
          ...(settings.defaultPageSize !== undefined
            ? { defaultPageSize: settings.defaultPageSize }
            : {}),
        }),
      },
      signal,
    ).then(adaptSettings),
  getBackups: (signal?: AbortSignal) =>
    request<unknown>('/backups', {}, signal).then((value): BackupRecord[] => {
      const source = record(value);
      const items = Array.isArray(value) ? value : Array.isArray(source.items) ? source.items : [];
      return items.map((item) => {
        const backup = record(item);
        return {
          id: text(backup.id) ?? 'unknown-backup',
          createdAt: text(backup.createdAt),
          sizeBytes: numberValue(backup.sizeBytes) ?? numberValue(backup.totalBytes),
          thesisCount: numberValue(backup.thesisCount),
          status:
            backup.status === 'verified' || backup.status === 'failed' || backup.status === 'creating'
              ? backup.status
              : 'unknown',
          manifestHash: text(backup.manifestHash),
          location: text(backup.location) ?? text(backup.relativePath),
          failureReason: text(backup.failureReason),
          applicationVersion: text(backup.applicationVersion),
        };
      });
    }),
  createBackup: (signal?: AbortSignal) =>
    request<unknown>('/backups', { method: 'POST' }, signal).then((value) => {
      const backup = record(value);
      return {
        id: text(backup.id) ?? 'new-backup',
        createdAt: text(backup.createdAt),
        sizeBytes: numberValue(backup.sizeBytes) ?? numberValue(backup.totalBytes),
        thesisCount: numberValue(backup.thesisCount),
        status:
          backup.status === 'verified' || backup.status === 'failed' || backup.status === 'creating'
            ? backup.status
            : 'unknown',
        manifestHash: text(backup.manifestHash),
        location: text(backup.location) ?? text(backup.relativePath),
        failureReason: text(backup.failureReason),
        applicationVersion: text(backup.applicationVersion),
      } satisfies BackupRecord;
    }),
};

export function normalizeThesisList(
  value: ThesisSummary[] | { items?: ThesisSummary[]; theses?: ThesisSummary[] } | null | undefined,
): ThesisSummary[] {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.theses)) return value.theses;
  return [];
}
