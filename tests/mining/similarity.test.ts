import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { bumpCorpusRevision, getRevisionState } from '../../src/server/audit.js';
import {
  buildTfIdfVectors,
  compareTheses,
  cosineSimilarity,
  explainSimilarity,
  findContinuitySignals,
  rankRelatedStudies,
  runContinuityMining,
  runSimilarityMining,
  tokenizeText,
} from '../../src/server/mining/similarity.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

describe('TF-IDF and cosine similarity', () => {
  it('normalizes deterministic terms and removes the documented stop words', () => {
    expect(tokenizeText('THE café cafe\u0301 and Offline-first systems, A 4.')).toEqual([
      'café',
      'café',
      'offline-first',
      'systems',
    ]);
  });

  it('builds smoothed IDF weights and term-frequency vectors', () => {
    const model = buildTfIdfVectors([
      { id: 'a', text: 'alpha alpha shared' },
      { id: 'b', text: 'beta shared' },
      { id: 'c', text: 'gamma' },
    ]);
    expect(model.documentFrequency.get('shared')).toBe(2);
    expect(model.documentFrequency.get('alpha')).toBe(1);
    expect(model.idf.get('alpha')!).toBeGreaterThan(model.idf.get('shared')!);
    expect(model.vectors.get('a')!.get('alpha')).toBeCloseTo((2 / 3) * model.idf.get('alpha')!);
    expect(model.vectors.get('a')!.get('shared')).toBeCloseTo((1 / 3) * model.idf.get('shared')!);
  });

  it('handles identity, symmetry, orthogonality, and empty vectors', () => {
    const left = new Map([
      ['alpha', 2],
      ['shared', 1],
    ]);
    const right = new Map([
      ['beta', 3],
      ['shared', 1],
    ]);
    const orthogonal = new Map([['other', 4]]);
    expect(cosineSimilarity(left, left)).toBeCloseTo(1);
    expect(cosineSimilarity(left, right)).toBeCloseTo(cosineSimilarity(right, left));
    expect(cosineSimilarity(left, orthogonal)).toBe(0);
    expect(cosineSimilarity(left, new Map())).toBe(0);
  });

  it('explains shared weighted terms without implying human confirmation', () => {
    const explanation = explainSimilarity(
      new Map([
        ['beta', 0.4],
        ['alpha', 0.5],
        ['ignored', 0.2],
      ]),
      new Map([
        ['alpha', 0.8],
        ['beta', 0.5],
      ]),
      2,
    );
    expect(explanation.sharedTerms).toEqual([
      { term: 'alpha', contribution: 0.4 },
      { term: 'beta', contribution: 0.2 },
    ]);
    expect(explanation.notice).toBe('Computed similarity - not a human-confirmed relationship');
    expect(explanation.comparedFields).toContain('recommendations');
  });
});

function insertThesis(
  database: DatabaseSync,
  input: {
    id: string;
    title: string;
    corpusKind?: 'real' | 'synthetic';
    status?: 'draft' | 'verified';
    reviewState?: 'needs_review' | 'verified';
    limitation: string;
    recommendation?: string;
  },
): void {
  const now = '2026-08-20T00:00:00.000Z';
  const status = input.status ?? 'verified';
  const reviewState = input.reviewState ?? (status === 'verified' ? 'verified' : 'needs_review');
  database
    .prepare(
      `INSERT INTO theses(
        id, title, year, program, status, review_state, corpus_kind, revision,
        created_at, updated_at, verified_at
      ) VALUES (?, ?, 2025, 'BS Computer Science', ?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.title,
      status,
      reviewState,
      input.corpusKind ?? 'synthetic',
      now,
      now,
      status === 'verified' ? now : null,
    );
  const insertSection = database.prepare(
    `INSERT INTO research_sections(
      id, thesis_id, kind, content, provenance, source_page_start, source_page_end,
      review_state, created_at, updated_at, verified_at
    ) VALUES (?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?)`,
  );
  insertSection.run(
    `${input.id}-limitation`,
    input.id,
    'limitations',
    input.limitation,
    3,
    3,
    reviewState,
    now,
    now,
    reviewState === 'verified' ? now : null,
  );
  if (input.recommendation) {
    insertSection.run(
      `${input.id}-recommendation`,
      input.id,
      'recommendations',
      input.recommendation,
      3,
      3,
      reviewState,
      now,
      now,
      reviewState === 'verified' ? now : null,
    );
  }
}

describe('mining evidence boundary', () => {
  function seedCorpus(database: DatabaseSync): void {
    insertThesis(database, {
      id: 'alpha',
      title: 'Offline evidence continuity records',
      limitation: 'Repeated connectivity evaluation covered only one synthetic site.',
      recommendation: 'Future evaluation should measure repeated offline operation.',
    });
    insertThesis(database, {
      id: 'beta',
      title: 'Local evidence continuity archive',
      limitation: 'Repeated connectivity evaluation covered a short synthetic period.',
      recommendation: 'Future evaluation should measure repeated offline reliability.',
    });
    insertThesis(database, {
      id: 'gamma',
      title: 'Marine catch catalog',
      limitation: 'Species observations were fabricated and season coverage was brief.',
    });
    insertThesis(database, {
      id: 'draft-overlap',
      title: 'Offline evidence continuity records',
      status: 'draft',
      limitation: 'Repeated connectivity evaluation covered only one synthetic site.',
    });
    insertThesis(database, {
      id: 'real-overlap',
      title: 'Offline evidence continuity records',
      corpusKind: 'real',
      limitation: 'Repeated connectivity evaluation covered only one permitted site.',
    });
    bumpCorpusRevision(database);
  }

  it('ranks only verified studies from the same corpus with explainable terms', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    const related = rankRelatedStudies(pacs.databases.operational, 'alpha', 10);

    expect(related.map((item) => item.thesis.id)).toEqual(['beta', 'gamma']);
    expect(related[0]!.score).toBeGreaterThan(related[1]!.score);
    expect(related[0]!.explanation.sharedTerms.map((term) => term.term)).toContain('evaluation');
    expect(related[0]!.explanation.sharedTerms.map((term) => term.term)).not.toContain('continuity');
    expect(
      related[0]!.explanation.termEvidence.find((item) => item.term === 'evaluation')
        ?.supportingFields,
    ).toEqual(['limitations', 'recommendations']);
    expect(related[0]!.explanation.notice).toBe(
      'Computed similarity - not a human-confirmed relationship',
    );
    expect(() => rankRelatedStudies(pacs.databases.operational, 'draft-overlap')).toThrow(
      /verified theses only/i,
    );
  });

  it('blocks invalid comparison ranges, unverified records, and corpus mixing', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    expect(() => compareTheses(pacs.databases.operational, ['alpha'])).toThrow(/two and four/i);
    expect(() => compareTheses(pacs.databases.operational, ['alpha', 'draft-overlap'])).toThrow(
      /verified theses only/i,
    );
    expect(() => compareTheses(pacs.databases.operational, ['alpha', 'real-overlap'])).toThrow(
      /cannot be compared together/i,
    );
    const comparison = compareTheses(pacs.databases.operational, ['alpha', 'beta', 'gamma']);
    expect(comparison.pairs).toHaveLength(3);
    expect(comparison.notice).toBe('Computed similarity - not a human-confirmed relationship');
  });

  it('uses the same corpus-wide model for Related Studies and Compare', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    const related = rankRelatedStudies(pacs.databases.operational, 'alpha', 10);
    const relatedBeta = related.find((item) => item.thesis.id === 'beta');
    const comparison = compareTheses(pacs.databases.operational, ['alpha', 'beta']);
    expect(comparison.pairs[0]?.score).toBe(relatedBeta?.score);
  });

  it('returns traceable recurring continuity evidence with the mandatory notice', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    const signals = findContinuitySignals(pacs.databases.operational, {
      corpusKind: 'synthetic',
      limit: 100,
    });
    const repeated = signals.find((signal) => signal.term === 'repeated');
    expect(repeated).toMatchObject({
      thesisCount: 2,
      notice: 'Candidate evidence - not a proven research gap',
    });
    expect(repeated?.sources.map((source) => source.thesisId).sort()).toEqual(['alpha', 'beta']);
    expect(repeated?.sources.every((source) => source.pageStart === 3 && source.excerpt.length > 0)).toBe(
      true,
    );
    expect(signals.flatMap((signal) => signal.sources).some((source) => source.thesisId === 'draft-overlap')).toBe(
      false,
    );
  });

  it('persists and reuses versioned phrase-level continuity candidates', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    const first = runContinuityMining(pacs.databases, { corpusKind: 'synthetic', limit: 100 });
    const second = runContinuityMining(pacs.databases, { corpusKind: 'synthetic', limit: 100 });
    expect(first.length).toBeGreaterThan(0);
    expect(second).toEqual(first);
    expect(first.every((signal) => signal.documentFrequency >= 2 && signal.sources.every((source) => source.pageStart))).toBe(true);
    expect(first.some((signal) => signal.phraseKind === 'bigram' || signal.phraseKind === 'trigram')).toBe(true);
    expect(
      pacs.databases.warehouse.prepare("SELECT count(*) AS count FROM continuity_runs WHERE status = 'completed'").get(),
    ).toEqual({ count: 1 });
  });

  it('persists a reproducible pair set and advances only the mining revision', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    const result = runSimilarityMining(pacs.databases, 'synthetic');
    expect(result).toMatchObject({
      pairCount: 3,
      sourceRevision: 1,
      algorithm: 'tfidf_cosine_v1',
      reused: false,
    });
    const reused = runSimilarityMining(pacs.databases, 'synthetic');
    expect(reused).toEqual({ ...result, reused: true });
    expect(
      (pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM similarity_results WHERE mining_run_id = ?')
        .get(result.runId) as { count: number }).count,
    ).toBe(3);
    expect(
      (pacs.databases.operational
        .prepare('SELECT count(*) AS count FROM mining_runs')
        .get() as { count: number }).count,
    ).toBe(1);
    expect(
      pacs.databases.operational
        .prepare('SELECT status, algorithm, parameters_json AS parameters FROM mining_runs WHERE id = ?')
        .get(result.runId),
    ).toMatchObject({ status: 'completed', algorithm: 'tfidf_cosine_v1' });
    expect(getRevisionState(pacs.databases.operational)).toMatchObject({
      sourceRevision: 1,
      miningRevision: 1,
    });
  });

  it('serves related-study ranking from the completed revision cache', () => {
    const pacs = createTestPacs();
    seedCorpus(pacs.databases.operational);
    runSimilarityMining(pacs.databases, 'synthetic');
    const cached = rankRelatedStudies(pacs.databases.operational, 'alpha', 10);
    expect(cached[0]!.explanation.sharedTerms.map((term) => term.term)).toContain('evaluation');

    // Simulate changed source rows without a revision bump. A cached read must remain tied to the
    // completed source revision instead of silently recomputing from this uncommitted state.
    pacs.databases.operational
      .prepare(
        `UPDATE research_sections
         SET content = thesis_id || '-private-term'
         WHERE review_state = 'verified'`,
      )
      .run();

    expect(rankRelatedStudies(pacs.databases.operational, 'alpha', 10)).toEqual(cached);
  });
});
