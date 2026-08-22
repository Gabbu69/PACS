import type {
  ContinuitySignal,
  CorpusKind,
  Provenance,
  RelatedThesis,
  ResearchSection,
  ReviewState,
  SearchHit,
  SectionKind,
  SourcePage,
  ThesisDetail,
  ThesisStatus,
  ThesisSummary,
} from './domain.js';

export interface ApiEnvelope<T, M = Record<string, unknown>> {
  data: T;
  meta?: M;
  warnings?: string[];
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    field?: string;
    location?: { offset: number; line: number; column: number; length?: number };
  };
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  corpusRevision: number;
}

export interface ThesisListData {
  items: ThesisSummary[];
}

export interface ThesisListQuery {
  query?: string;
  status?: ThesisStatus;
  reviewState?: ReviewState;
  corpusKind?: CorpusKind | 'all';
  year?: number;
  program?: string;
  topic?: string;
  method?: string;
  technology?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
  offset?: number;
}

export interface SectionReviewInput {
  id?: string;
  kind: SectionKind;
  content: string;
  provenance?: Provenance;
  sourcePageStart?: number | null;
  sourcePageEnd?: number | null;
  reviewState?: ReviewState;
}

export interface ThesisReviewPatch {
  expectedRevision?: number;
  title?: string | null;
  year?: number | null;
  program?: string | null;
  academicUnit?: string | null;
  topic?: string | null;
  researchMethod?: string | null;
  technologies?: string | null;
  abstract?: string | null;
  researchProblem?: string | null;
  objectives?: string | null;
  methodology?: string | null;
  findings?: string | null;
  limitations?: string | null;
  recommendations?: string | null;
  corpusKind?: CorpusKind;
  authors?: string[];
  keywords?: string[];
  sections?: SectionReviewInput[];
  pageReviews?: Array<{ pageNumber: number; reviewState: ReviewState }>;
  note?: string;
}

export interface VerifyThesisInput {
  expectedRevision?: number;
  reviewer?: string;
  note?: string;
  sectionIds?: string[];
  approvedPageNumbers?: number[];
}

export interface ImportMetadata {
  title?: string | null;
  year?: number | null;
  program?: string | null;
  academicUnit?: string | null;
  topic?: string | null;
  researchMethod?: string | null;
  technologies?: string | null;
  authors?: string[];
  keywords?: string[];
  corpusKind?: CorpusKind;
  abstract?: string | null;
  researchProblem?: string | null;
  objectives?: string | null;
  methodology?: string | null;
  findings?: string | null;
  limitations?: string | null;
  recommendations?: string | null;
  sections?: SectionReviewInput[];
}

export interface ImportResult {
  thesis: ThesisDetail;
  extractedPageCount: number;
  searchablePageCount: number;
  warnings: string[];
}

export interface ReviewWorkspace {
  thesis: ThesisDetail;
  pages: SourcePage[];
  verificationHistory: Array<{
    id: string;
    action: string;
    thesisRevision: number;
    reviewer: string | null;
    note: string | null;
    createdAt: string;
  }>;
}

export type FreshnessState = 'current' | 'stale' | 'never_run';

export interface RevisionLedger {
  corpus: number;
  search: number;
  mining: number;
  warehouse: number;
  searchState: FreshnessState;
  miningState: FreshnessState;
  warehouseState: FreshnessState;
}

export interface SystemStatus {
  app: { name: string; version: string; host: '127.0.0.1'; port: number };
  node: { version: string; supported: boolean };
  sqlite: {
    version: string;
    foreignKeys: boolean;
    fts5: boolean;
    json: boolean;
  };
  corpus: { kind: CorpusKind; revision: number; theses: number; verified: number; needsReview: number };
  warehouse: { latestSourceRevision: number | null; stale: boolean };
  corpusKind: CorpusKind;
  searchablePages: number;
  offlineReady: boolean;
  revisions: RevisionLedger;
  offlineRuntime: true;
}

export interface DashboardData {
  counts: {
    theses: number;
    verified: number;
    needsReview: number;
    archived: number;
    synthetic: number;
  };
  recent: ThesisSummary[];
  warehouseStale: boolean;
  corpusRevision: number;
  corpusKind: CorpusKind;
  searchablePages: number;
  offlineReady: boolean;
  revisions: RevisionLedger;
}

export interface SearchData {
  items: SearchHit[];
  query: string;
}

export interface RelatedData {
  source: ThesisSummary;
  items: RelatedThesis[];
}

export interface CompareData {
  theses: ThesisDetail[];
  pairs: Array<{
    leftId: string;
    rightId: string;
    score: number;
    sharedTerms: Array<{ term: string; contribution: number }>;
  }>;
  notice: 'Computed similarity - not a human-confirmed relationship';
}

export interface AnalyticsData {
  corpusKind: CorpusKind;
  sourceRevision: number;
  sourceCount: number;
  warehouseCount: number;
  freshness: FreshnessState;
  snapshot: null | {
    id: string;
    sourceRevision: number;
    createdAt: string;
    thesisCount: number;
    checksum: string;
  };
  countsByYear: Array<{ year: number | null; label: string; count: number }>;
  topTerms: Array<{ kind: 'topic' | 'keyword' | 'method' | 'technology'; label: string; count: number }>;
  cooccurrences: Array<{
    left: string;
    right: string;
    count: number;
    supportingThesisIds: string[];
  }>;
  qualityChecks: Array<{
    name: string;
    status: 'passed' | 'failed';
    detail: string;
  }>;
  insufficientReasons: string[];
}

export interface ContinuityData {
  items: ContinuitySignal[];
  notice: 'Candidate evidence - not a proven research gap';
}

export interface EtlRunData {
  runId: string;
  snapshotId: string;
  sourceRevision: number;
  thesisCount: number;
  checksum: string;
  reused: boolean;
}

export interface EtlRunSummary {
  id: string;
  sourceRevision: number;
  corpusKind: CorpusKind;
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt: string | null;
  thesisCount: number | null;
  checksum: string | null;
  errorMessage: string | null;
  loadedCount: number;
  skippedCount: number;
  failedCheckCount: number;
}

export interface EtlRunDetail extends EtlRunSummary {
  snapshotId: string | null;
  items: Array<{
    thesisId: string;
    outcome: 'loaded' | 'skipped' | 'failed';
    reason: string | null;
    sourceChecksum: string | null;
  }>;
  qualityChecks: Array<{
    name: string;
    passed: boolean;
    expected: string | null;
    actual: string | null;
    details: string | null;
  }>;
}

export interface EvaluationJudgmentSet {
  corpusKind: CorpusKind;
  corpusRevision: number;
  searchQueries: Array<{
    id: string;
    query: string;
    relevantThesisIds: string[];
  }>;
  relatedPairs: Array<{
    leftThesisId: string;
    rightThesisId: string;
    relevant: boolean;
  }>;
}

export interface EvaluationRunSummary {
  id: string;
  commitSha: string;
  corpusManifestSha256: string;
  corpusKind: CorpusKind;
  corpusRevision: number;
  algorithmVersions: Record<string, string>;
  metrics: Record<'p1' | 'p3' | 'p5' | 'p10', {
    relevant: number;
    examined: number;
    value: number | null;
  }>;
  artifactPaths: string[];
  createdAt: string;
}

export interface PqlExecuteInput {
  query: string;
  explain?: boolean;
  corpusKind?: CorpusKind;
}

export interface PqlExecuteData {
  items: ThesisSummary[];
  tokens: Array<{
    kind: string;
    type: string;
    lexeme: string;
    value?: string | number;
    line: number;
    column: number;
    location: { offset: number; line: number; column: number; length?: number };
  }>;
  ast: unknown;
  plan?: { sql: string; parameterCount: number; limit: number };
  diagnostics: [];
  corpusRevision: number;
  durationMs: number;
}

export interface BackupSummary {
  id: string;
  createdAt: string;
  sourceRevision: number;
  relativePath: string;
  fileCount: number;
  totalBytes: number;
  status?: 'verified' | 'failed';
  manifestHash?: string;
  failureReason?: string;
  applicationVersion?: string;
}

export interface SettingsData {
  displayName: string;
  defaultPageSize: number;
  corpusMode: 'all' | 'real' | 'synthetic';
}

export type { ThesisDetail, ThesisSummary, ResearchSection, SearchHit };
