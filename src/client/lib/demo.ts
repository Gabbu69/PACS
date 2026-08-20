import type {
  AnalyticsData,
  BackupRecord,
  ComparisonData,
  ContinuitySignal,
  DashboardData,
  PqlResult,
  RelatedStudy,
  SystemSettings,
  SystemStatus,
  ThesisDetail,
  ThesisSummary,
} from './types';

export const DEMO_NOTICE =
  'Synthetic demonstration preview - the local API is unavailable. These records are not real theses.';

export const demoTheses: ThesisSummary[] = [
  {
    id: 'demo-001',
    title: 'Offline Attendance Records for Resource-Constrained Campus Laboratories',
    authors: ['Synthetic demonstration record'],
    year: 2024,
    program: 'BS Computer Science',
    status: 'verified',
    corpusKind: 'synthetic',
    abstract:
      'A synthetic example exploring local-first attendance records and intermittent connectivity.',
    matchedSection: 'Abstract',
    matchedPage: 7,
    excerpt:
      'The prototype retains attendance records locally and synchronizes only when connectivity becomes available.',
    score: 0.86,
    topics: ['Offline systems', 'Attendance'],
    methods: ['Descriptive evaluation'],
    technologies: ['SQLite', 'RFID'],
    updatedAt: '2026-08-20T08:15:00.000Z',
  },
  {
    id: 'demo-002',
    title: 'A Local Crop Advisory Ledger for Smallholder Field Schools',
    authors: ['Synthetic demonstration record'],
    year: 2023,
    program: 'BS Computer Science',
    status: 'verified',
    corpusKind: 'synthetic',
    abstract:
      'A synthetic decision-support record designed to illustrate evidence-linked related-study results.',
    matchedSection: 'Recommendations',
    matchedPage: 63,
    excerpt:
      'Future evaluations should include a longer field period and a wider range of seasonal observations.',
    score: 0.73,
    topics: ['Agriculture', 'Decision support'],
    methods: ['Iterative prototyping'],
    technologies: ['SQLite', 'Progressive web app'],
    updatedAt: '2026-08-19T06:42:00.000Z',
  },
  {
    id: 'demo-003',
    title: 'Community Readiness Mapping Without Continuous Internet Access',
    authors: ['Synthetic demonstration record'],
    year: 2025,
    program: 'BS Computer Science',
    status: 'needs_review',
    corpusKind: 'synthetic',
    abstract:
      'A synthetic imported record awaiting curator review. It is intentionally excluded from derived outputs.',
    matchedSection: 'Research problem',
    matchedPage: 9,
    excerpt:
      'Connectivity limitations make centrally hosted readiness tools unavailable during critical local planning.',
    topics: ['Disaster readiness', 'Offline systems'],
    methods: ['Needs assessment'],
    technologies: ['Local web application'],
    updatedAt: '2026-08-20T07:08:00.000Z',
  },
  {
    id: 'demo-004',
    title: null,
    authors: [],
    year: null,
    program: null,
    status: 'needs_review',
    corpusKind: 'synthetic',
    abstract: null,
    matchedSection: null,
    matchedPage: null,
    excerpt: null,
    topics: [],
    methods: [],
    technologies: [],
    updatedAt: '2026-08-20T05:20:00.000Z',
  },
];

export const demoThesisDetail: ThesisDetail = {
  ...demoTheses[0],
  sourceFileName: 'SYNTHETIC-DEMO-001.pdf',
  sourceHash: 'a2cf419bc5103b1d44e21a1f3b357e7ffca8a3812f41a0f9212cf9f782ee4a91',
  pageCount: 78,
  importedAt: '2026-08-18T04:20:00.000Z',
  verifiedAt: '2026-08-19T09:10:00.000Z',
  sourceAvailable: false,
  permissionConfirmed: true,
  keywords: ['offline-first', 'attendance', 'local storage', 'resource-constrained'],
  sections: [
    {
      id: 'demo-section-abstract',
      kind: 'abstract',
      label: 'Abstract',
      text: demoTheses[0].abstract ?? null,
      reviewState: 'verified',
      sourceKind: 'manual',
      pageFrom: 7,
      pageTo: 7,
    },
    {
      id: 'demo-section-problem',
      kind: 'research_problem',
      label: 'Research problem',
      text:
        'Campus laboratories with unreliable connectivity require attendance records that remain usable without a remote service.',
      reviewState: 'verified',
      sourceKind: 'extracted',
      pageFrom: 9,
      pageTo: 10,
    },
    {
      id: 'demo-section-method',
      kind: 'methodology',
      label: 'Methodology',
      text:
        'The synthetic study uses iterative prototyping and a descriptive task-based evaluation.',
      reviewState: 'verified',
      sourceKind: 'manual',
      pageFrom: 31,
      pageTo: 36,
    },
    {
      id: 'demo-section-limitations',
      kind: 'limitations',
      label: 'Limitations',
      text:
        'The evaluation covers one laboratory and does not establish performance across an entire institution.',
      reviewState: 'verified',
      sourceKind: 'manual',
      pageFrom: 67,
      pageTo: 67,
    },
    {
      id: 'demo-section-recommendations',
      kind: 'recommendations',
      label: 'Recommendations',
      text:
        'Future evaluation may compare additional laboratories and measure repeated offline operation over a longer period.',
      reviewState: 'verified',
      sourceKind: 'manual',
      pageFrom: 69,
      pageTo: 69,
    },
  ],
  evidence: [
    {
      id: 'demo-evidence-1',
      section: 'Abstract',
      page: 7,
      excerpt:
        'The prototype retains attendance records locally and synchronizes only when connectivity becomes available.',
      sourceKind: 'source_pdf',
      reviewState: 'verified',
    },
    {
      id: 'demo-evidence-2',
      section: 'Limitations',
      page: 67,
      excerpt:
        'The evaluation covers one laboratory and does not establish performance across an entire institution.',
      sourceKind: 'source_pdf',
      reviewState: 'verified',
    },
  ],
};

export const demoReviewDetail: ThesisDetail = {
  ...demoTheses[2],
  sourceFileName: 'SYNTHETIC-REVIEW-003.pdf',
  sourceHash: '24c7e35ed83aa7120f6755f524402606b0a53cc59a5a7134c0c618cf5a11e051',
  pageCount: 64,
  importedAt: '2026-08-20T07:08:00.000Z',
  verifiedAt: null,
  sourceAvailable: false,
  permissionConfirmed: true,
  keywords: ['readiness', 'offline mapping'],
  sections: [
    {
      kind: 'abstract',
      label: 'Abstract',
      text: demoTheses[2].abstract ?? null,
      reviewState: 'needs_review',
      sourceKind: 'extracted',
      pageFrom: 7,
      pageTo: 7,
    },
    {
      kind: 'research_problem',
      label: 'Research problem',
      text:
        'Connectivity limitations make centrally hosted readiness tools unavailable during critical local planning.',
      reviewState: 'needs_review',
      sourceKind: 'extracted',
      pageFrom: 9,
      pageTo: 10,
    },
    {
      kind: 'methodology',
      label: 'Methodology',
      text: null,
      reviewState: 'unavailable',
      sourceKind: 'unknown',
      pageFrom: null,
      pageTo: null,
    },
  ],
  evidence: [],
};

export const demoContinuitySignals: ContinuitySignal[] = [
  {
    id: 'demo-signal-1',
    label: 'Longer offline reliability evaluation',
    detail:
      'Two synthetic records contain recommendations for longer repeated-operation evaluations under intermittent connectivity.',
    strength: 0.72,
    kind: 'recommendation',
    evidence: [
      {
        thesisId: 'demo-001',
        thesisTitle: demoTheses[0].title ?? undefined,
        section: 'Recommendations',
        page: 69,
        excerpt: 'Measure repeated offline operation over a longer period.',
        reviewState: 'verified',
      },
      {
        thesisId: 'demo-002',
        thesisTitle: demoTheses[1].title ?? undefined,
        section: 'Recommendations',
        page: 63,
        excerpt: 'Include a longer field period and a wider range of seasonal observations.',
        reviewState: 'verified',
      },
    ],
  },
  {
    id: 'demo-signal-2',
    label: 'Single-site evaluation limitation',
    detail:
      'Repeated single-site limitations may support a human review of broader evaluation designs.',
    strength: 0.61,
    kind: 'limitation',
    evidence: [
      {
        thesisId: 'demo-001',
        thesisTitle: demoTheses[0].title ?? undefined,
        section: 'Limitations',
        page: 67,
        excerpt: 'The evaluation covers one laboratory.',
        reviewState: 'verified',
      },
    ],
  },
];

export const demoDashboard: DashboardData = {
  corpusKind: 'synthetic',
  corpusLabel: 'Synthetic defense corpus',
  offlineReady: true,
  totalTheses: 24,
  verifiedTheses: 19,
  needsReview: 4,
  searchablePages: 1_482,
  recentTheses: demoTheses.slice(0, 3),
  reviewQueue: demoTheses.filter((thesis) => thesis.status === 'needs_review'),
  revisions: {
    corpus: 27,
    search: 27,
    mining: 26,
    warehouse: 26,
    searchState: 'current',
    miningState: 'stale',
    warehouseState: 'stale',
  },
  continuitySignals: demoContinuitySignals,
  lastBackupAt: '2026-08-19T10:45:00.000Z',
  lastEtlAt: '2026-08-19T08:20:00.000Z',
};

export const demoRelated: RelatedStudy[] = [
  {
    thesis: demoTheses[1],
    similarity: 0.73,
    sharedTerms: ['local', 'offline', 'evaluation', 'records'],
    sharedConcepts: ['SQLite', 'Decision support'],
    algorithm: 'TF-IDF cosine v1',
    corpusRevision: 26,
    evidence: [
      {
        section: 'Recommendations',
        page: 63,
        excerpt: demoTheses[1].excerpt,
        reviewState: 'verified',
      },
    ],
  },
  {
    thesis: {
      ...demoTheses[2],
      status: 'verified',
      excerpt:
        'The local application remains usable during interrupted connectivity in field exercises.',
      matchedPage: 42,
    },
    similarity: 0.58,
    sharedTerms: ['offline', 'local', 'connectivity'],
    sharedConcepts: ['Offline systems'],
    algorithm: 'TF-IDF cosine v1',
    corpusRevision: 26,
    evidence: [
      {
        section: 'Findings',
        page: 42,
        excerpt:
          'The local application remains usable during interrupted connectivity in field exercises.',
        reviewState: 'verified',
      },
    ],
  },
];

export const demoComparison: ComparisonData = {
  left: demoThesisDetail,
  right: {
    ...demoThesisDetail,
    ...demoTheses[1],
    id: 'demo-002',
    sourceFileName: 'SYNTHETIC-DEMO-002.pdf',
    sections: demoThesisDetail.sections.map((section) =>
      section.kind === 'methodology'
        ? {
            ...section,
            text: 'The synthetic study uses iterative prototyping with guided field review.',
            pageFrom: 28,
            pageTo: 32,
          }
        : section,
    ),
    keywords: ['agriculture', 'decision support', 'offline-first'],
    evidence: [],
  },
  sharedTerms: ['local', 'offline-first', 'evaluation'],
  notes: [
    'Both synthetic records use a local-first implementation boundary.',
    'Their domains and evaluation settings remain different.',
  ],
};

export const demoAnalytics: AnalyticsData = {
  corpusKind: 'synthetic',
  snapshotId: 'DEMO-SNAPSHOT-026',
  snapshotAt: '2026-08-19T08:20:00.000Z',
  freshness: 'stale',
  sourceCount: 19,
  warehouseCount: 19,
  frequencies: {
    topics: [
      { label: 'Offline systems', count: 8, share: 0.42 },
      { label: 'Decision support', count: 6, share: 0.32 },
      { label: 'Agriculture', count: 5, share: 0.26 },
      { label: 'Readiness', count: 4, share: 0.21 },
    ],
    methods: [
      { label: 'Iterative prototyping', count: 7, share: 0.37 },
      { label: 'Descriptive evaluation', count: 6, share: 0.32 },
      { label: 'Needs assessment', count: 3, share: 0.16 },
    ],
    technologies: [
      { label: 'SQLite', count: 9, share: 0.47 },
      { label: 'Local web application', count: 7, share: 0.37 },
      { label: 'RFID', count: 4, share: 0.21 },
    ],
    keywords: [
      { label: 'offline-first', count: 10, share: 0.53 },
      { label: 'evaluation', count: 8, share: 0.42 },
      { label: 'local storage', count: 6, share: 0.32 },
    ],
  },
  trends: [
    { year: 2021, count: 2 },
    { year: 2022, count: 3 },
    { year: 2023, count: 5 },
    { year: 2024, count: 4 },
    { year: 2025, count: 5 },
  ],
  cooccurrences: [
    { left: 'Offline systems', right: 'SQLite', count: 6 },
    { left: 'Decision support', right: 'Iterative prototyping', count: 4 },
    { left: 'Agriculture', right: 'Local web application', count: 3 },
  ],
  qualityChecks: [
    { name: 'Verified thesis reconciliation', status: 'passed', detail: '19 source / 19 fact rows' },
    { name: 'Orphan dimension keys', status: 'passed', detail: 'No orphan keys in the snapshot' },
    {
      name: 'Corpus freshness',
      status: 'warning',
      detail: 'Corpus revision 27 is newer than warehouse revision 26',
    },
  ],
  insufficientReasons: [
    'The synthetic corpus is too small for institution-wide conclusions.',
  ],
};

export const demoPqlResult: PqlResult = {
  query:
    'FIND RESEARCH WHERE year >= 2023 AND TEXT MATCHES "offline" SORT BY relevance LIMIT 10',
  tokens: [
    { kind: 'FIND', lexeme: 'FIND', line: 1, column: 1 },
    { kind: 'RESEARCH', lexeme: 'RESEARCH', line: 1, column: 6 },
    { kind: 'WHERE', lexeme: 'WHERE', line: 1, column: 15 },
    { kind: 'FIELD', lexeme: 'year', line: 1, column: 21 },
    { kind: 'GTE', lexeme: '>=', line: 1, column: 26 },
    { kind: 'INTEGER', lexeme: '2023', line: 1, column: 29 },
    { kind: 'AND', lexeme: 'AND', line: 1, column: 34 },
    { kind: 'TEXT', lexeme: 'TEXT', line: 1, column: 38 },
    { kind: 'MATCHES', lexeme: 'MATCHES', line: 1, column: 43 },
    { kind: 'STRING', lexeme: '"offline"', line: 1, column: 51 },
    { kind: 'SORT', lexeme: 'SORT', line: 1, column: 61 },
    { kind: 'BY', lexeme: 'BY', line: 1, column: 66 },
    { kind: 'FIELD', lexeme: 'relevance', line: 1, column: 69 },
    { kind: 'LIMIT', lexeme: 'LIMIT', line: 1, column: 79 },
    { kind: 'INTEGER', lexeme: '10', line: 1, column: 85 },
  ],
  ast: {
    type: 'FindResearch',
    where: {
      type: 'And',
      left: { field: 'year', operator: '>=', value: 2023 },
      right: { type: 'TextMatch', phrase: 'offline' },
    },
    sort: { field: 'relevance', direction: 'DESC' },
    limit: 10,
  },
  plan: {
    source: 'verified_research',
    textSearch: [{ field: 'TEXT', phrase: 'offline' }],
    filters: [{ field: 'year', operator: '>=', value: 2023 }],
    prepared: true,
  },
  rows: demoTheses.slice(0, 2),
  diagnostics: [],
  durationMs: 12.4,
  corpusRevision: 26,
  limitedTo: 10,
};

export const demoSettings: SystemSettings = {
  corpusKind: 'synthetic',
  corpusLabel: 'Synthetic defense corpus',
  bindAddress: '127.0.0.1',
  port: 4173,
  dataDirectory: 'data/',
  storageDirectory: 'storage/theses/',
  backupDirectory: 'backups/',
  maxPdfMegabytes: 50,
  defaultPageSize: 20,
  offlineOnly: true,
};

export const demoBackups: BackupRecord[] = [
  {
    id: 'DEMO-BACKUP-20260819-1845',
    createdAt: '2026-08-19T10:45:00.000Z',
    sizeBytes: 182_400_000,
    thesisCount: 24,
    status: 'verified',
    manifestHash: '40f3a48bf1dbd5824a7719513e5d95e55dc11a31b252809259201536e017f50b',
    location: 'backups/DEMO-BACKUP-20260819-1845/',
  },
  {
    id: 'DEMO-BACKUP-20260815-0912',
    createdAt: '2026-08-15T01:12:00.000Z',
    sizeBytes: 175_300_000,
    thesisCount: 22,
    status: 'verified',
    manifestHash: '1b3ba32a4a9340af0ef22c94bc2ea842f6424422749f720b79e4dcff29e41a58',
    location: 'backups/DEMO-BACKUP-20260815-0912/',
  },
];

export const demoSystemStatus: SystemStatus = {
  appName: 'PACS Research Desk',
  version: '1.0.0-demo',
  status: 'ready',
  corpusKind: 'synthetic',
  corpusLabel: 'Synthetic defense corpus',
  offlineReady: true,
  bindAddress: '127.0.0.1',
  revisions: demoDashboard.revisions,
  warnings: ['Synthetic preview only; no real thesis records are shown.'],
};
