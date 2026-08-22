import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CompareData } from '../../shared/api.js';
import type {
  ContinuitySignal,
  CorpusKind,
  RelatedThesis,
  SimilarityExplanation,
} from '../../shared/domain.js';
import { CORPUS_KINDS } from '../../shared/domain.js';
import { getCorpusRevision, markDerivedRevision } from '../audit.js';
import type { DatabaseManager } from '../db/index.js';
import { withTransaction } from '../db/index.js';
import { AppError } from '../errors.js';
import { getThesisDetail, getThesisSummary } from '../theses.js';

const STOP_WORDS = new Set([
  'about', 'after', 'again', 'against', 'also', 'among', 'an', 'and', 'are', 'as', 'because', 'been', 'before',
  'being', 'between', 'both', 'but', 'by', 'can', 'could', 'does', 'each', 'for', 'from', 'had', 'has',
  'have', 'if', 'in', 'into', 'is', 'it', 'its', 'may', 'more', 'most', 'no', 'not', 'of', 'on', 'only',
  'or', 'other', 'our', 'out', 'over',
  'should', 'such', 'than', 'that', 'the', 'their', 'then', 'there', 'these', 'they', 'this',
  'through', 'to', 'under', 'used', 'using', 'via', 'was', 'we', 'were', 'which', 'while', 'will', 'with', 'would',
  'ang', 'at', 'ay', 'dahil', 'din', 'dito', 'doon', 'habang', 'ito', 'kanilang', 'kung', 'lahat',
  'may', 'mga', 'na', 'nang', 'ng', 'para', 'rin', 'sa', 'sila', 'siya', 'upang',
  // Boilerplate identifiers used by the explicitly labeled local synthetic fixtures.
  'corpus', 'demo', 'fixture', 'pacs', 'synthetic', 'verified',
]);

export const MINING_TOKENIZER_VERSION = 'unicode-en-fil-v1';
export const SIMILARITY_ALGORITHM_VERSION = 'tfidf_cosine_v1';
export const CONTINUITY_ALGORITHM_VERSION = 'continuity_phrases_v2';

const CONTINUITY_BOILERPLATE = new Set([
  'analysis', 'based', 'conducted', 'data', 'development', 'findings', 'future', 'further',
  'implementation', 'information', 'limitation', 'limitations', 'recommend', 'recommended',
  'recommendation', 'recommendations', 'research', 'researchers', 'respondents', 'results',
  'study', 'system', 'systems',
]);

export interface SimilarityMiningRun {
  runId: string;
  pairCount: number;
  sourceRevision: number;
  algorithm: typeof SIMILARITY_ALGORITHM_VERSION;
  reused: boolean;
}

export interface TextDocument {
  id: string;
  text: string;
}

interface MiningDocument extends TextDocument {
  termFields: Map<string, Set<string>>;
}

export interface TfIdfModel {
  vectors: Map<string, Map<string, number>>;
  documentFrequency: Map<string, number>;
  idf: Map<string, number>;
}

export function tokenizeText(text: string): string[] {
  return (
    text
      .normalize('NFKC')
      .toLocaleLowerCase('en-US')
      .match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? []
  ).filter((term) => term.length > 1 && !STOP_WORDS.has(term));
}

export function buildTfIdfVectors(documents: TextDocument[]): TfIdfModel {
  const counts = new Map<string, Map<string, number>>();
  const documentFrequency = new Map<string, number>();
  for (const document of documents) {
    const termCounts = new Map<string, number>();
    for (const term of tokenizeText(document.text)) termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
    counts.set(document.id, termCounts);
    for (const term of termCounts.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  for (const [term, frequency] of documentFrequency) {
    idf.set(term, Math.log((1 + documents.length) / (1 + frequency)) + 1);
  }
  const vectors = new Map<string, Map<string, number>>();
  for (const document of documents) {
    const termCounts = counts.get(document.id) ?? new Map();
    const total = [...termCounts.values()].reduce((sum, value) => sum + value, 0) || 1;
    const vector = new Map<string, number>();
    for (const [term, count] of termCounts) vector.set(term, (count / total) * (idf.get(term) ?? 0));
    vectors.set(document.id, vector);
  }
  return { vectors, documentFrequency, idf };
}

export function cosineSimilarity(left: Map<string, number>, right: Map<string, number>): number {
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (const value of left.values()) leftMagnitude += value * value;
  for (const value of right.values()) rightMagnitude += value * value;
  const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
  for (const [term, value] of smaller) dot += value * (larger.get(term) ?? 0);
  if (leftMagnitude === 0 || rightMagnitude === 0) return 0;
  return dot / Math.sqrt(leftMagnitude * rightMagnitude);
}

export function explainSimilarity(
  left: Map<string, number>,
  right: Map<string, number>,
  limit = 8,
  leftFields: Map<string, Set<string>> = new Map(),
  rightFields: Map<string, Set<string>> = new Map(),
): SimilarityExplanation {
  const contributions: Array<{ term: string; contribution: number }> = [];
  for (const [term, leftWeight] of left) {
    const contribution = leftWeight * (right.get(term) ?? 0);
    if (contribution > 0) contributions.push({ term, contribution: Number(contribution.toFixed(8)) });
  }
  contributions.sort((a, b) => b.contribution - a.contribution || a.term.localeCompare(b.term));
  const selected = contributions.slice(0, limit);
  return {
    sharedTerms: selected,
    termEvidence: selected.map(({ term }) => ({
      term,
      supportingFields: [...new Set([...(leftFields.get(term) ?? []), ...(rightFields.get(term) ?? [])])].sort(),
    })),
    comparedFields: [
      'title',
      'abstract',
      'keywords',
      'research problem',
      'objectives',
      'methodology',
      'limitations',
      'recommendations',
    ],
    notice: 'Computed similarity - not a human-confirmed relationship',
  };
}

function verifiedDocumentRows(database: DatabaseSync, corpusKind: CorpusKind): MiningDocument[] {
  const rows = database
    .prepare(
      `SELECT t.id,
              CASE WHEN EXISTS (SELECT 1 FROM metadata_evidence me WHERE me.thesis_id = t.id AND me.field_name = 'title' AND me.review_state = 'verified') THEN t.title ELSE '' END AS title,
              CASE WHEN EXISTS (SELECT 1 FROM metadata_evidence me WHERE me.thesis_id = t.id AND me.field_name = 'topic' AND me.review_state = 'verified') THEN t.topic ELSE '' END AS topic,
              CASE WHEN EXISTS (SELECT 1 FROM metadata_evidence me WHERE me.thesis_id = t.id AND me.field_name = 'research_method' AND me.review_state = 'verified') THEN t.research_method ELSE '' END AS research_method,
              CASE WHEN EXISTS (SELECT 1 FROM metadata_evidence me WHERE me.thesis_id = t.id AND me.field_name = 'technologies' AND me.review_state = 'verified') THEN t.technologies ELSE '' END AS technologies
       FROM theses t
       WHERE t.status = 'verified' AND t.review_state = 'verified' AND t.corpus_kind = ?
       ORDER BY t.id`,
    )
    .all(corpusKind) as unknown as Array<{
    id: string;
    title: string | null;
    topic: string | null;
    research_method: string | null;
    technologies: string | null;
  }>;
  const repeatInto = (
    weightedTokens: string[],
    termFields: Map<string, Set<string>>,
    text: string | null,
    field: string,
    repetitions: number,
  ): void => {
    const terms = tokenizeText(text ?? '');
    for (const term of terms) {
      const fields = termFields.get(term) ?? new Set<string>();
      fields.add(field);
      termFields.set(term, fields);
    }
    for (let index = 0; index < repetitions; index += 1) weightedTokens.push(...terms);
  };
  return rows.map((row) => {
    const weightedTokens: string[] = [];
    const termFields = new Map<string, Set<string>>();
    repeatInto(weightedTokens, termFields, row.title, 'title', 6);
    repeatInto(weightedTokens, termFields, row.topic, 'topic', 2);
    repeatInto(weightedTokens, termFields, row.research_method, 'method', 2);
    repeatInto(weightedTokens, termFields, row.technologies, 'technology', 2);
    const keywords = (
      database
        .prepare(
          `SELECT group_concat(k.label, ' ') AS value
           FROM thesis_keywords tk JOIN keywords k ON k.id = tk.keyword_id
           WHERE tk.thesis_id = ? AND tk.review_state = 'verified'`,
        )
        .get(row.id) as { value: string | null }
    ).value;
    repeatInto(weightedTokens, termFields, keywords, 'keywords', 6);
    const sections = database
      .prepare(
        `SELECT kind, content FROM research_sections
         WHERE thesis_id = ? AND review_state = 'verified' ORDER BY kind, id`,
      )
      .all(row.id) as unknown as Array<{ kind: string; content: string }>;
    for (const section of sections) {
      const repetitions = section.kind === 'abstract'
        ? 4
        : ['research_problem', 'objectives'].includes(section.kind)
          ? 3
          : 2;
      repeatInto(weightedTokens, termFields, section.content, section.kind, repetitions);
    }
    return { id: row.id, text: weightedTokens.join(' '), termFields };
  });
}

export function rankRelatedStudies(
  database: DatabaseSync,
  thesisId: string,
  limit = 8,
): RelatedThesis[] {
  const source = getThesisSummary(database, thesisId);
  if (source.status !== 'verified' || source.reviewState !== 'verified') {
    throw new AppError(422, 'VERIFICATION_REQUIRED', 'Related-study mining uses verified theses only.');
  }
  const sourceRevision = getCorpusRevision(database);
  const cachedRun = database
    .prepare(
      `SELECT id FROM mining_runs
       WHERE source_revision = ? AND corpus_kind = ? AND algorithm = ? AND status = 'completed'
       ORDER BY completed_at DESC LIMIT 1`,
    )
    .get(sourceRevision, source.corpusKind, SIMILARITY_ALGORITHM_VERSION) as { id: string } | undefined;
  if (cachedRun) {
    const cached = database
      .prepare(
        `SELECT
           CASE WHEN source_thesis_id = ? THEN target_thesis_id ELSE source_thesis_id END AS related_id,
           score, explanation_json
         FROM similarity_results
         WHERE mining_run_id = ? AND (source_thesis_id = ? OR target_thesis_id = ?)
         ORDER BY score DESC, related_id
         LIMIT ?`,
      )
      .all(thesisId, cachedRun.id, thesisId, thesisId, Math.min(50, Math.max(1, limit))) as unknown as Array<{
      related_id: string;
      score: number;
      explanation_json: string;
    }>;
    return cached.map((row) => ({
      thesis: getThesisSummary(database, row.related_id),
      score: Number(row.score.toFixed(6)),
      algorithm: SIMILARITY_ALGORITHM_VERSION,
      corpusRevision: sourceRevision,
      explanation: JSON.parse(row.explanation_json) as SimilarityExplanation,
    }));
  }
  const documents = verifiedDocumentRows(database, source.corpusKind);
  const model = buildTfIdfVectors(documents);
  const sourceVector = model.vectors.get(thesisId);
  if (!sourceVector) return [];
  return documents
    .filter((document) => document.id !== thesisId)
    .map((document) => {
      const vector = model.vectors.get(document.id) ?? new Map();
      return {
        thesis: getThesisSummary(database, document.id),
        score: Number(cosineSimilarity(sourceVector, vector).toFixed(6)),
        algorithm: SIMILARITY_ALGORITHM_VERSION,
        corpusRevision: sourceRevision,
        explanation: explainSimilarity(sourceVector, vector, 8, documents.find((item) => item.id === thesisId)?.termFields, document.termFields),
      };
    })
    .sort((left, right) => right.score - left.score || left.thesis.id.localeCompare(right.thesis.id))
    .slice(0, Math.min(50, Math.max(1, limit)));
}

export function compareTheses(database: DatabaseSync, thesisIds: string[]): CompareData {
  const ids = [...new Set(thesisIds)];
  if (ids.length < 2 || ids.length > 4) throw new AppError(400, 'COMPARE_RANGE', 'Compare between two and four theses.');
  const details = ids.map((id) => getThesisDetail(database, id));
  if (details.some((thesis) => thesis.status !== 'verified' || thesis.reviewState !== 'verified')) {
    throw new AppError(422, 'VERIFICATION_REQUIRED', 'Comparison uses verified theses only.');
  }
  const corpusKinds = new Set(details.map((thesis) => thesis.corpusKind));
  if (corpusKinds.size !== 1) throw new AppError(422, 'CORPUS_MIXING_BLOCKED', 'Real and synthetic corpora cannot be compared together.');
  const corpusDocuments = verifiedDocumentRows(database, details[0]!.corpusKind);
  const documents = corpusDocuments.filter((doc) => ids.includes(doc.id));
  const model = buildTfIdfVectors(corpusDocuments);
  const pairs: CompareData['pairs'] = [];
  for (let leftIndex = 0; leftIndex < ids.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < ids.length; rightIndex += 1) {
      const leftId = ids[leftIndex]!;
      const rightId = ids[rightIndex]!;
      const left = model.vectors.get(leftId) ?? new Map();
      const right = model.vectors.get(rightId) ?? new Map();
      pairs.push({
        leftId,
        rightId,
        score: Number(cosineSimilarity(left, right).toFixed(6)),
        sharedTerms: explainSimilarity(
          left,
          right,
          8,
          documents.find((document) => document.id === leftId)?.termFields,
          documents.find((document) => document.id === rightId)?.termFields,
        ).sharedTerms,
      });
    }
  }
  return {
    theses: details,
    pairs,
    notice: 'Computed similarity - not a human-confirmed relationship',
  };
}

export function findContinuitySignals(
  database: DatabaseSync,
  options: { corpusKind?: CorpusKind; limit?: number } = {},
): ContinuitySignal[] {
  const corpusKind = options.corpusKind ?? 'real';
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  return computeContinuitySignals(
    database,
    corpusKind,
    Math.min(100, Math.max(1, options.limit ?? 20)),
    `live-${getCorpusRevision(database)}`,
  );
}

function computeContinuitySignals(
  database: DatabaseSync,
  corpusKind: CorpusKind,
  limit: number,
  runId: string,
): ContinuitySignal[] {
  const sections = database
    .prepare(
      `SELECT rs.thesis_id, t.title, rs.kind, rs.content, rs.source_page_start, rs.source_page_end
       FROM research_sections rs JOIN theses t ON t.id = rs.thesis_id
       WHERE t.status = 'verified' AND t.review_state = 'verified' AND t.corpus_kind = ?
         AND rs.review_state = 'verified' AND rs.kind IN ('limitations', 'recommendations')
         AND rs.source_page_start IS NOT NULL AND rs.source_page_end IS NOT NULL
       ORDER BY rs.thesis_id, rs.kind`,
    )
    .all(corpusKind) as unknown as Array<{
    thesis_id: string;
    title: string | null;
    kind: 'limitations' | 'recommendations';
    content: string;
    source_page_start: number | null;
    source_page_end: number | null;
  }>;
  const thesisCount = new Set(sections.map((section) => section.thesis_id)).size;
  const byTerm = new Map<
    string,
    { kind: 'unigram' | 'bigram' | 'trigram'; theses: Map<string, (typeof sections)[number]> }
  >();
  for (const section of sections) {
    const tokens = tokenizeText(section.content).filter(
      (token) => token.length >= 4 && !CONTINUITY_BOILERPLATE.has(token),
    );
    const candidates = new Map<string, 'unigram' | 'bigram' | 'trigram'>();
    for (let size = 1; size <= 3; size += 1) {
      for (let index = 0; index <= tokens.length - size; index += 1) {
        const phrase = tokens.slice(index, index + size).join(' ');
        candidates.set(phrase, size === 1 ? 'unigram' : size === 2 ? 'bigram' : 'trigram');
      }
    }
    for (const [term, kind] of candidates) {
      const entry = byTerm.get(term) ?? { kind, theses: new Map() };
      if (!entry.theses.has(section.thesis_id)) entry.theses.set(section.thesis_id, section);
      byTerm.set(term, entry);
    }
  }
  return [...byTerm]
    .filter(([, entry]) => entry.theses.size >= 2)
    .filter(([, entry]) => thesisCount < 4 || entry.theses.size / thesisCount <= 0.8)
    .map(([term, entry]) => {
      const documentFrequency = entry.theses.size;
      const phraseWeight = entry.kind === 'trigram' ? 2.2 : entry.kind === 'bigram' ? 1.6 : 1;
      const specificity = Math.min(1.5, term.replaceAll(' ', '').length / 12);
      const score = Number((Math.log1p(documentFrequency) * phraseWeight * specificity).toFixed(6));
      return {
      id: `${runId}:${createHash('sha256').update(term).digest('hex').slice(0, 16)}`,
      term,
      thesisCount: documentFrequency,
      runId,
      algorithmVersion: CONTINUITY_ALGORITHM_VERSION,
      score,
      documentFrequency,
      phraseKind: entry.kind,
      explanation: `${entry.kind} recurring in ${documentFrequency} verified theses; ranked by document frequency, phrase specificity, and phrase length.`,
      sources: [...entry.theses.values()].slice(0, 5).map((section) => {
        const lower = section.content.toLocaleLowerCase('en-US');
        const position = lower.indexOf(term);
        const safePosition = position >= 0 ? position : 0;
        const start = Math.max(0, safePosition - 70);
        const end = Math.min(section.content.length, safePosition + term.length + 90);
        return {
          thesisId: section.thesis_id,
          title: section.title,
          section: section.kind,
          excerpt: `${start > 0 ? '...' : ''}${section.content.slice(start, end).trim()}${end < section.content.length ? '...' : ''}`,
          pageStart: section.source_page_start,
          pageEnd: section.source_page_end,
        };
      }),
      notice: 'Candidate evidence - not a proven research gap' as const,
    }})
    .sort((left, right) => right.score - left.score || right.thesisCount - left.thesisCount || left.term.localeCompare(right.term))
    .slice(0, limit);
}

function readContinuityRun(
  manager: DatabaseManager,
  runId: string,
  limit: number,
): ContinuitySignal[] {
  const run = manager.warehouse
    .prepare(
      `SELECT algorithm_version AS algorithmVersion
       FROM continuity_runs WHERE id = ? AND status = 'completed'`,
    )
    .get(runId) as { algorithmVersion: string } | undefined;
  if (!run) return [];
  const signals = manager.warehouse
    .prepare(
      `SELECT id, phrase AS term, phrase_kind AS phraseKind,
              document_frequency AS documentFrequency, score, explanation
       FROM continuity_signals WHERE continuity_run_id = ?
       ORDER BY score DESC, document_frequency DESC, phrase LIMIT ?`,
    )
    .all(runId, limit) as unknown as Array<{
      id: string;
      term: string;
      phraseKind: ContinuitySignal['phraseKind'];
      documentFrequency: number;
      score: number;
      explanation: string;
    }>;
  const sourceStatement = manager.warehouse.prepare(
    `SELECT thesis_id AS thesisId, title, section_kind AS section,
            excerpt, page_start AS pageStart, page_end AS pageEnd
     FROM continuity_signal_evidence WHERE continuity_signal_id = ?
     ORDER BY thesis_id, section_kind`,
  );
  return signals.map((signal) => ({
    ...signal,
    thesisCount: signal.documentFrequency,
    runId,
    algorithmVersion: run.algorithmVersion,
    sources: sourceStatement.all(signal.id) as unknown as ContinuitySignal['sources'],
    notice: 'Candidate evidence - not a proven research gap',
  }));
}

export function runContinuityMining(
  manager: DatabaseManager,
  options: { corpusKind?: CorpusKind; limit?: number } = {},
): ContinuitySignal[] {
  const corpusKind = options.corpusKind ?? 'real';
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const sourceRevision = getCorpusRevision(manager.operational);
  const cached = manager.warehouse
    .prepare(
      `SELECT id FROM continuity_runs
       WHERE source_revision = ? AND corpus_kind = ? AND algorithm_version = ? AND status = 'completed'
       ORDER BY completed_at DESC LIMIT 1`,
    )
    .get(sourceRevision, corpusKind, CONTINUITY_ALGORITHM_VERSION) as { id: string } | undefined;
  if (cached) return readContinuityRun(manager, cached.id, limit);

  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  const signals = computeContinuitySignals(manager.operational, corpusKind, 100, runId);
  try {
    withTransaction(manager.warehouse, () => {
      manager.warehouse
        .prepare(
          `INSERT INTO continuity_runs(
             id, source_revision, corpus_kind, algorithm_version, parameters_json, status, started_at
           ) VALUES (?, ?, ?, ?, ?, 'running', ?)`,
        )
        .run(
          runId,
          sourceRevision,
          corpusKind,
          CONTINUITY_ALGORITHM_VERSION,
          JSON.stringify({ minDocumentFrequency: 2, phraseSizes: [1, 2, 3], maxCorpusShare: 0.8 }),
          startedAt,
        );
      const insertSignal = manager.warehouse.prepare(
        `INSERT INTO continuity_signals(
           id, continuity_run_id, phrase, phrase_kind, document_frequency, score, explanation
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertEvidence = manager.warehouse.prepare(
        `INSERT INTO continuity_signal_evidence(
           continuity_signal_id, thesis_id, title, section_kind, excerpt, page_start, page_end
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const signal of signals) {
        insertSignal.run(
          signal.id,
          runId,
          signal.term,
          signal.phraseKind,
          signal.documentFrequency,
          signal.score,
          signal.explanation,
        );
        for (const source of signal.sources) {
          insertEvidence.run(
            signal.id,
            source.thesisId,
            source.title,
            source.section,
            source.excerpt,
            source.pageStart,
            source.pageEnd,
          );
        }
      }
      manager.warehouse
        .prepare(
          `UPDATE continuity_runs
           SET status = 'completed', completed_at = ?, signal_count = ? WHERE id = ?`,
        )
        .run(new Date().toISOString(), signals.length, runId);
    });
  } catch (error) {
    manager.warehouse
      .prepare(
        `INSERT OR REPLACE INTO continuity_runs(
           id, source_revision, corpus_kind, algorithm_version, parameters_json,
           status, started_at, completed_at, error_message
         ) VALUES (?, ?, ?, ?, '{}', 'failed', ?, ?, ?)`,
      )
      .run(
        runId,
        sourceRevision,
        corpusKind,
        CONTINUITY_ALGORITHM_VERSION,
        startedAt,
        new Date().toISOString(),
        error instanceof Error ? error.message : String(error),
      );
    throw error;
  }
  return signals.slice(0, limit);
}

export function runSimilarityMining(
  manager: DatabaseManager,
  corpusKind: CorpusKind = 'real',
): SimilarityMiningRun {
  if (!CORPUS_KINDS.includes(corpusKind)) throw new AppError(400, 'INVALID_CORPUS', 'Choose real or synthetic corpus.');
  const sourceRevision = getCorpusRevision(manager.operational);
  const cached = manager.operational
    .prepare(
      `SELECT id AS runId,
              (SELECT count(*) FROM similarity_results sr WHERE sr.mining_run_id = mr.id) AS pairCount
       FROM mining_runs mr
       WHERE source_revision = ? AND corpus_kind = ? AND algorithm = ? AND status = 'completed'
       ORDER BY completed_at DESC LIMIT 1`,
    )
    .get(sourceRevision, corpusKind, SIMILARITY_ALGORITHM_VERSION) as
    | { runId: string; pairCount: number }
    | undefined;
  if (cached) {
    markDerivedRevision(manager.operational, 'mining_revision', sourceRevision);
    return {
      ...cached,
      sourceRevision,
      algorithm: SIMILARITY_ALGORITHM_VERSION,
      reused: true,
    };
  }
  const documents = verifiedDocumentRows(manager.operational, corpusKind);
  const model = buildTfIdfVectors(documents);
  const runId = randomUUID();
  let pairCount = 0;
  withTransaction(manager.operational, () => {
    const now = new Date().toISOString();
    manager.operational
      .prepare(
        `INSERT INTO mining_runs(
          id, source_revision, corpus_kind, algorithm, parameters_json, status, started_at
        ) VALUES (?, ?, ?, ?, ?, 'running', ?)`,
      )
      .run(
        runId,
        sourceRevision,
        corpusKind,
        SIMILARITY_ALGORITHM_VERSION,
        JSON.stringify({
          tokenizer: MINING_TOKENIZER_VERSION,
          weights: { title: 3, keywords: 3, abstract: 2, problemObjectives: 1.5, otherSections: 1 },
        }),
        now,
      );
    for (let leftIndex = 0; leftIndex < documents.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < documents.length; rightIndex += 1) {
        const left = documents[leftIndex]!;
        const right = documents[rightIndex]!;
        const leftVector = model.vectors.get(left.id) ?? new Map();
        const rightVector = model.vectors.get(right.id) ?? new Map();
        const score = cosineSimilarity(leftVector, rightVector);
        const explanation = explainSimilarity(leftVector, rightVector, 8, left.termFields, right.termFields);
        manager.operational
          .prepare(
            `INSERT INTO similarity_results(
              mining_run_id, source_thesis_id, target_thesis_id, score, explanation_json
            ) VALUES (?, ?, ?, ?, ?)`,
          )
          .run(runId, left.id, right.id, score, JSON.stringify(explanation));
        pairCount += 1;
      }
    }
    manager.operational
      .prepare("UPDATE mining_runs SET status = 'completed', completed_at = ? WHERE id = ?")
      .run(new Date().toISOString(), runId);
    markDerivedRevision(manager.operational, 'mining_revision', sourceRevision);
  });
  return {
    runId,
    pairCount,
    sourceRevision,
    algorithm: SIMILARITY_ALGORITHM_VERSION,
    reused: false,
  };
}
