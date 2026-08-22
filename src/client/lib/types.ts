export type CorpusKind = 'real' | 'synthetic' | 'demo' | 'unknown';

export type ReviewState =
  | 'imported'
  | 'needs_review'
  | 'verified'
  | 'archived'
  | 'unavailable';

export type FreshnessState = 'current' | 'stale' | 'never_run' | 'unknown';

export interface EvidenceRef {
  id?: string;
  section?: string;
  page?: number | null;
  excerpt?: string | null;
  sourceKind?: 'extracted' | 'manual' | 'source_pdf' | 'unknown';
  reviewState?: ReviewState;
}

export interface ThesisSummary {
  id: string;
  title: string | null;
  authors: string[];
  year: number | null;
  program: string | null;
  status: ReviewState;
  corpusKind?: CorpusKind;
  abstract?: string | null;
  matchedSection?: string | null;
  matchedPage?: number | null;
  excerpt?: string | null;
  score?: number | null;
  topics?: string[];
  methods?: string[];
  technologies?: string[];
  updatedAt?: string | null;
  revision?: number | null;
  matchedField?: string | null;
  matchedTerms?: string[];
  corpusRevision?: number | null;
  evidenceRef?: {
    type: 'metadata' | 'keyword' | 'concept' | 'section' | 'page';
    id: string;
    section?: string | null;
    pageStart?: number | null;
    pageEnd?: number | null;
  } | null;
}

export interface PaginationInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  corpusRevision: number | null;
}

export interface ThesisPage {
  items: ThesisSummary[];
  meta: PaginationInfo;
}

export interface SearchFacets {
  years: number[];
  programs: string[];
  topics: string[];
  methods: string[];
  technologies: string[];
}

export interface EvaluationJudgmentSet {
  corpusKind: 'real' | 'synthetic';
  corpusRevision: number;
  searchQueries: Array<{ id: string; query: string; relevantThesisIds: string[] }>;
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
  corpusKind: 'real' | 'synthetic';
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

export interface ThesisSection {
  id?: string;
  kind: string;
  label?: string;
  text: string | null;
  reviewState: ReviewState;
  sourceKind?: 'extracted' | 'manual' | 'unknown';
  pageFrom?: number | null;
  pageTo?: number | null;
}

export interface ThesisDetail extends ThesisSummary {
  sourceFileName?: string | null;
  sourceHash?: string | null;
  pageCount?: number | null;
  importedAt?: string | null;
  verifiedAt?: string | null;
  sourceAvailable?: boolean;
  permissionConfirmed?: boolean;
  sections: ThesisSection[];
  keywords: string[];
  evidence: EvidenceRef[];
}

export interface ReviewSourcePage {
  id: string;
  pageNumber: number;
  extractedText: string | null;
  reviewState: ReviewState;
}

export interface ReviewWorkspaceData {
  thesis: ThesisDetail;
  pages: ReviewSourcePage[];
  verificationHistory: Array<{
    id: string;
    action: string;
    thesisRevision: number;
    reviewer: string | null;
    note: string | null;
    createdAt: string;
  }>;
}

export interface RevisionStatus {
  corpus: number | null;
  search: number | null;
  mining: number | null;
  warehouse: number | null;
  searchState: FreshnessState;
  miningState: FreshnessState;
  warehouseState: FreshnessState;
}

export interface DashboardData {
  corpusKind: CorpusKind;
  corpusLabel?: string;
  offlineReady?: boolean;
  totalTheses?: number | null;
  verifiedTheses?: number | null;
  needsReview?: number | null;
  searchablePages?: number | null;
  recentTheses?: ThesisSummary[];
  reviewQueue?: ThesisSummary[];
  revisions?: Partial<RevisionStatus>;
  continuitySignals?: ContinuitySignal[];
  lastBackupAt?: string | null;
  lastEtlAt?: string | null;
}

export interface RelatedStudy {
  thesis: ThesisSummary;
  similarity: number;
  sharedTerms: string[];
  sharedConcepts?: string[];
  algorithm?: string;
  corpusRevision?: number | null;
  evidence?: EvidenceRef[];
}

export interface ComparisonData {
  left: ThesisDetail;
  right: ThesisDetail;
  sharedTerms?: string[];
  notes?: string[];
}

export interface FrequencyDatum {
  label: string;
  count: number;
  share?: number | null;
  supportingThesisIds?: string[];
}

export interface TrendDatum {
  year: number;
  count: number;
}

export interface CooccurrenceDatum {
  left: string;
  right: string;
  count: number;
  supportingThesisIds?: string[];
}

export interface AnalyticsData {
  corpusKind: CorpusKind;
  snapshotId?: string | null;
  snapshotAt?: string | null;
  freshness?: FreshnessState;
  sourceCount?: number | null;
  warehouseCount?: number | null;
  frequencies?: {
    topics?: FrequencyDatum[];
    methods?: FrequencyDatum[];
    technologies?: FrequencyDatum[];
    keywords?: FrequencyDatum[];
  };
  trends?: TrendDatum[];
  cooccurrences?: CooccurrenceDatum[];
  qualityChecks?: Array<{
    name: string;
    status: 'passed' | 'failed' | 'warning' | 'unknown';
    detail?: string;
  }>;
  insufficientReasons?: string[];
}

export interface EtlRunSummary {
  id: string;
  sourceRevision: number;
  corpusKind: 'real' | 'synthetic';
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

export interface ContinuitySignal {
  id: string;
  label: string;
  detail: string;
  strength?: number | null;
  kind?: 'limitation' | 'recommendation' | 'theme' | 'unknown';
  runId?: string | null;
  algorithmVersion?: string | null;
  score?: number | null;
  documentFrequency?: number | null;
  phraseKind?: 'unigram' | 'bigram' | 'trigram' | 'unknown';
  explanation?: string | null;
  evidence: Array<EvidenceRef & { thesisId?: string; thesisTitle?: string }>;
}

export interface PqlToken {
  kind: string;
  lexeme: string;
  line?: number;
  column?: number;
}

export interface PqlDiagnostic {
  stage?: 'lexer' | 'parser' | 'semantic' | 'execution';
  code?: string;
  message: string;
  line?: number;
  column?: number;
  hint?: string;
}

export interface PqlResult {
  query?: string;
  tokens?: PqlToken[];
  ast?: unknown;
  plan?: unknown;
  rows?: ThesisSummary[];
  diagnostics?: PqlDiagnostic[];
  durationMs?: number | null;
  corpusRevision?: number | null;
  limitedTo?: number | null;
}

export interface SavedPqlQuery {
  id: string;
  name: string;
  queryText: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SystemSettings {
  corpusKind?: CorpusKind;
  corpusLabel?: string;
  bindAddress?: string;
  port?: number;
  dataDirectory?: string;
  storageDirectory?: string;
  backupDirectory?: string;
  maxPdfMegabytes?: number;
  defaultPageSize?: number;
  offlineOnly?: boolean;
}

export interface BackupRecord {
  id: string;
  createdAt?: string | null;
  sizeBytes?: number | null;
  thesisCount?: number | null;
  status?: 'verified' | 'failed' | 'creating' | 'unknown';
  manifestHash?: string | null;
  location?: string | null;
  failureReason?: string | null;
  applicationVersion?: string | null;
}

export interface SystemStatus {
  appName?: string;
  version?: string;
  status?: 'ready' | 'degraded' | 'starting' | 'unknown';
  corpusKind?: CorpusKind;
  corpusLabel?: string;
  offlineReady?: boolean;
  bindAddress?: string;
  revisions?: Partial<RevisionStatus>;
  warnings?: string[];
}
