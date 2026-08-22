export const THESIS_STATUSES = ['draft', 'verified', 'archived'] as const;
export type ThesisStatus = (typeof THESIS_STATUSES)[number];

export const CORPUS_KINDS = ['real', 'synthetic'] as const;
export type CorpusKind = (typeof CORPUS_KINDS)[number];

export const REVIEW_STATES = ['unreviewed', 'needs_review', 'verified', 'unavailable', 'rejected'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const SECTION_KINDS = [
  'abstract',
  'research_problem',
  'objectives',
  'methodology',
  'findings',
  'limitations',
  'recommendations',
  'other',
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

export type Provenance = 'extracted' | 'manual';

export interface Author {
  id: string;
  displayName: string;
  order: number;
}

export interface ResearchSection {
  id: string;
  kind: SectionKind;
  content: string;
  provenance: Provenance;
  sourcePageStart: number | null;
  sourcePageEnd: number | null;
  reviewState: ReviewState;
  updatedAt: string;
}

export interface SourcePage {
  id: string;
  pageNumber: number;
  extractedText: string;
  reviewState: ReviewState;
}

export interface SourceFile {
  id: string;
  originalName: string;
  mimeType: 'application/pdf';
  sizeBytes: number;
  pageCount: number;
  sha256: string;
  permissionAttested: boolean;
  extractionState: 'pending' | 'searchable' | 'no_text' | 'failed';
  extractionError: string | null;
  importedAt: string;
}

export interface ThesisSummary {
  id: string;
  title: string | null;
  year: number | null;
  program: string | null;
  academicUnit: string | null;
  topic: string | null;
  researchMethod: string | null;
  technologies: string | null;
  status: ThesisStatus;
  reviewState: ReviewState;
  corpusKind: CorpusKind;
  revision: number;
  authorNames: string[];
  keywords: string[];
  createdAt: string;
  updatedAt: string;
  verifiedAt: string | null;
  archivedAt: string | null;
}

export interface ThesisDetail extends ThesisSummary {
  abstract: string | null;
  researchProblem: string | null;
  objectives: string | null;
  methodology: string | null;
  findings: string | null;
  limitations: string | null;
  recommendations: string | null;
  authors: Author[];
  sections: ResearchSection[];
  sourceFile: SourceFile | null;
}

export interface SearchHit extends ThesisSummary {
  score: number;
  scoreKind: 'relative_bm25_rank';
  excerpt: string;
  evidenceRef: {
    type: 'metadata' | 'keyword' | 'concept' | 'section' | 'page';
    id: string;
    matchedField: string;
    section: string | null;
    pageStart: number | null;
    pageEnd: number | null;
  };
  matchedTerms: string[];
  matchedField: string;
  corpusRevision: number;
  evidence: Array<{
    matchedField: string;
    section: string | null;
    pageStart: number | null;
    pageEnd: number | null;
  }>;
}

export interface SimilarityExplanation {
  sharedTerms: Array<{ term: string; contribution: number }>;
  termEvidence: Array<{ term: string; supportingFields: string[] }>;
  comparedFields: string[];
  notice: 'Computed similarity - not a human-confirmed relationship';
}

export interface RelatedThesis {
  thesis: ThesisSummary;
  score: number;
  algorithm: string;
  corpusRevision: number;
  explanation: SimilarityExplanation;
}

export interface ContinuitySignal {
  id: string;
  term: string;
  thesisCount: number;
  runId: string;
  algorithmVersion: string;
  score: number;
  documentFrequency: number;
  phraseKind: 'unigram' | 'bigram' | 'trigram';
  explanation: string;
  sources: Array<{
    thesisId: string;
    title: string | null;
    section: 'limitations' | 'recommendations';
    excerpt: string;
    pageStart: number | null;
    pageEnd: number | null;
  }>;
  notice: 'Candidate evidence - not a proven research gap';
}
