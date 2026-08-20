import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Braces,
  Check,
  GitCompareArrows,
  Info,
  Lightbulb,
  LoaderCircle,
  Scale,
  SearchCheck,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  EvidenceQuote,
  LoadingBlock,
  PageHeader,
  Panel,
  ReviewBadge,
  cx,
} from '../components/ui';
import { api, normalizeThesisList } from '../lib/api';
import { demoComparison, demoRelated, demoTheses, demoThesisDetail } from '../lib/demo';
import { formatPercent, safeTitle } from '../lib/format';
import type { ComparisonData, RelatedStudy, ThesisDetail, ThesisSummary } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';

interface RelatedDeskData {
  catalog: ThesisSummary[];
  source: ThesisDetail | null;
  related: RelatedStudy[];
}

const demoDesk: RelatedDeskData = {
  catalog: demoTheses.slice(0, 3).map((thesis) => ({ ...thesis, status: 'verified' })),
  source: demoThesisDetail,
  related: demoRelated,
};

function ComparisonColumn({ thesis, side }: { thesis: ThesisDetail; side: 'A' | 'B' }) {
  const methodology = thesis.sections.find((section) => section.kind === 'methodology');
  const limitation = thesis.sections.find((section) => section.kind === 'limitations');
  return (
    <article className={cx('comparison-column', `comparison-column--${side.toLowerCase()}`)}>
      <span className="comparison-column__flag">Record {side}</span>
      <h3>{safeTitle(thesis.title)}</h3>
      <p>{thesis.year ?? 'Year unavailable'} · {thesis.program || 'Program unavailable'}</p>
      <dl>
        <div>
          <dt>Authors</dt>
          <dd>{thesis.authors.length ? thesis.authors.join(', ') : 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Methodology</dt>
          <dd>{methodology?.text || 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Limitation</dt>
          <dd>{limitation?.text || 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Keywords</dt>
          <dd>{thesis.keywords.length ? thesis.keywords.join(' · ') : 'Unavailable'}</dd>
        </div>
      </dl>
      <Link className="text-button" to={`/theses/${encodeURIComponent(thesis.id)}`}>
        Open full folio <ArrowRight aria-hidden="true" />
      </Link>
    </article>
  );
}

export default function RelatedComparePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSourceId = searchParams.get('source') ?? '';
  const remote = useRemoteData<RelatedDeskData>({
    load: async (signal) => {
      const catalogResponse = await api.getTheses({ status: 'verified', pageSize: 100 }, signal);
      const catalog = normalizeThesisList(catalogResponse);
      const sourceId = requestedSourceId || catalog[0]?.id;
      if (!sourceId) return { catalog, source: null, related: [] };
      const [source, related] = await Promise.all([
        api.getThesis(sourceId, signal),
        api.getRelated(sourceId, signal),
      ]);
      return { catalog, source, related: Array.isArray(related) ? related : [] };
    },
    demo: demoDesk,
    isEmpty: (value) => !value.source,
    dependencies: [requestedSourceId],
  });

  const data = remote.data;
  const [compareIds, setCompareIds] = useState<[string, string]>([
    demoThesisDetail.id,
    demoRelated[0].thesis.id,
  ]);
  const [comparison, setComparison] = useState<ComparisonData | null>(null);
  const [compareState, setCompareState] = useState<'idle' | 'working' | 'error'>('idle');
  const [compareError, setCompareError] = useState<string | null>(null);
  const [relationshipState, setRelationshipState] = useState<
    'idle' | 'working' | 'success' | 'error'
  >('idle');
  const [relationshipMessage, setRelationshipMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!data?.source) return;
    const nextRight = data.related[0]?.thesis.id ?? data.catalog.find((item) => item.id !== data.source?.id)?.id;
    queueMicrotask(() => {
      if (nextRight) setCompareIds([data.source!.id, nextRight]);
      setComparison(null);
      setRelationshipState('idle');
      setRelationshipMessage(null);
    });
  }, [data]);

  const comparisonOptions = useMemo(() => {
    const byId = new Map<string, ThesisSummary>();
    for (const item of data?.catalog ?? []) byId.set(item.id, item);
    if (data?.source) byId.set(data.source.id, data.source);
    for (const item of data?.related ?? []) byId.set(item.thesis.id, item.thesis);
    return [...byId.values()];
  }, [data]);

  const runComparison = async () => {
    if (!compareIds[0] || !compareIds[1] || compareIds[0] === compareIds[1]) {
      setCompareState('error');
      setCompareError('Choose two different research records.');
      return;
    }
    setCompareState('working');
    setCompareError(null);
    setRelationshipState('idle');
    setRelationshipMessage(null);
    if (remote.state === 'demo' || compareIds.some((id) => id.startsWith('demo-'))) {
      setComparison(demoComparison);
      setCompareState('idle');
      return;
    }
    try {
      setComparison(await api.compare(compareIds));
      setCompareState('idle');
    } catch (error) {
      setCompareState('error');
      setCompareError(error instanceof Error ? error.message : 'The comparison could not be prepared.');
    }
  };

  const confirmRelationship = async () => {
    if (!comparison) return;
    setRelationshipState('working');
    setRelationshipMessage('Recording a separate curator decision…');
    if (remote.state === 'demo' || [comparison.left.id, comparison.right.id].some((id) => id.startsWith('demo-'))) {
      setRelationshipState('success');
      setRelationshipMessage('Preview only: no synthetic relationship decision was stored.');
      return;
    }
    try {
      const saved = await api.confirmRelationship(comparison.left.id, comparison.right.id);
      setRelationshipState('success');
      setRelationshipMessage(`Human-confirmed relationship ${saved.id} was stored in the local audit trail.`);
    } catch (error) {
      setRelationshipState('error');
      setRelationshipMessage(
        error instanceof Error ? error.message : 'The curator decision could not be stored.',
      );
    }
  };

  return (
    <div className="page-stack related-page">
      <PageHeader
        eyebrow="Related studies · explainable comparison"
        title="Similarity opens a trail. Evidence decides where it leads."
        introduction="Review TF-IDF cosine rankings, inspect the terms that contributed to each score, and compare verified fields without turning similarity into an academic verdict."
        actions={
          <Link className="button button--quiet" to="/pql">
            <Braces aria-hidden="true" /> Query with PQL
          </Link>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      <div className="decision-boundary decision-boundary--prominent">
        <Lightbulb aria-hidden="true" />
        <div>
          <strong>Candidate evidence - not a proven research gap</strong>
          <span>
            A similarity score does not approve a title, establish novelty, grade research, or confirm a
            scientific relationship.
          </span>
        </div>
      </div>

      {remote.state === 'loading' ? (
        <LoadingBlock label="Rebuilding the explainable research trail…" />
      ) : data?.source ? (
        <>
          <Panel className="source-selector" eyebrow="Anchor record" title="Start from a verified folio">
            <div className="source-selector__body">
              <label>
                <span>Research record</span>
                <select
                  value={data.source.id}
                  onChange={(event) => setSearchParams({ source: event.target.value })}
                >
                  {data.catalog.map((thesis) => (
                    <option value={thesis.id} key={thesis.id}>
                      {safeTitle(thesis.title)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="source-ticket">
                <span className="source-ticket__year">{data.source.year ?? '—'}</span>
                <div>
                  <ReviewBadge state={data.source.status} />
                  <strong>{safeTitle(data.source.title)}</strong>
                  <small>
                    {data.source.authors.length ? data.source.authors.join(', ') : 'Author unavailable'}
                  </small>
                </div>
                <DataMarker kind={data.source.corpusKind ?? (remote.state === 'demo' ? 'synthetic' : 'unknown')} compact />
              </div>
            </div>
          </Panel>

          <div className="related-heading">
            <div>
              <p className="section-kicker">Similarity trail</p>
              <h2>{data.related.length} candidate related stud{data.related.length === 1 ? 'y' : 'ies'}</h2>
            </div>
            <span className="algorithm-stamp">
              <SearchCheck aria-hidden="true" /> TF-IDF cosine · corpus revision{' '}
              {data.related[0]?.corpusRevision ?? 'not reported'}
            </span>
          </div>

          {data.related.length ? (
            <div className="similarity-trail">
              {data.related.map((item, index) => (
                <article className="similarity-card" key={item.thesis.id}>
                  <div className="similarity-card__score" aria-label={`${formatPercent(item.similarity)} similarity`}>
                    <svg viewBox="0 0 44 44" aria-hidden="true">
                      <circle cx="22" cy="22" r="18" />
                      <circle
                        className="similarity-card__score-value"
                        cx="22"
                        cy="22"
                        r="18"
                        pathLength="100"
                        strokeDasharray={`${Math.round(item.similarity * 100)} 100`}
                      />
                    </svg>
                    <strong>{Math.round(item.similarity * 100)}</strong>
                    <span>%</span>
                  </div>
                  <div className="similarity-card__line" aria-hidden="true">
                    <span>{String(index + 1).padStart(2, '0')}</span>
                  </div>
                  <div className="similarity-card__body">
                    <div className="similarity-card__meta">
                      <span>{item.thesis.year ?? 'Year unavailable'}</span>
                      <ReviewBadge state={item.thesis.status} />
                      <span>{item.algorithm || 'Algorithm not reported'}</span>
                    </div>
                    <h3>
                      <Link to={`/theses/${encodeURIComponent(item.thesis.id)}`}>
                        {safeTitle(item.thesis.title)}
                      </Link>
                    </h3>
                    <p>
                      {item.thesis.authors.length
                        ? item.thesis.authors.join(', ')
                        : 'Author unavailable'}
                    </p>
                    <div className="contribution-box">
                      <span>Terms contributing to this score</span>
                      <div className="tag-row">
                        {item.sharedTerms.length ? (
                          item.sharedTerms.map((term) => (
                            <span className="tag tag--contribution" key={term}>
                              {term}
                            </span>
                          ))
                        ) : (
                          <em>No contribution terms were returned.</em>
                        )}
                      </div>
                    </div>
                    {item.evidence?.[0] ? (
                      <EvidenceQuote
                        excerpt={item.evidence[0].excerpt}
                        section={item.evidence[0].section}
                        page={item.evidence[0].page}
                      />
                    ) : null}
                    <div className="similarity-card__actions">
                      <Link className="text-button" to={`/theses/${encodeURIComponent(item.thesis.id)}`}>
                        Inspect evidence <ArrowRight aria-hidden="true" />
                      </Link>
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => {
                          setCompareIds([data.source!.id, item.thesis.id]);
                          setComparison(null);
                          setRelationshipState('idle');
                          setRelationshipMessage(null);
                          document.getElementById('comparison-desk')?.scrollIntoView({ behavior: 'smooth' });
                        }}
                      >
                        Add to comparison <GitCompareArrows aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Panel>
              <EmptyState
                kind="insufficient"
                title="No related-study ranking yet"
                detail="At least two verified records with approved searchable text are needed for TF-IDF comparison."
              />
            </Panel>
          )}

          <Panel
            id="comparison-desk"
            className="comparison-desk"
            eyebrow="Research comparison"
            title="Place two folios side by side"
            action={<Scale aria-hidden="true" />}
          >
            <div className="comparison-picker">
              <label>
                <span>Record A</span>
                <select
                  value={compareIds[0]}
                  onChange={(event) => {
                    setCompareIds(([, right]) => [event.target.value, right]);
                    setComparison(null);
                    setRelationshipState('idle');
                    setRelationshipMessage(null);
                  }}
                >
                  {comparisonOptions.map((thesis) => (
                    <option value={thesis.id} key={`left-${thesis.id}`}>
                      {safeTitle(thesis.title)}
                    </option>
                  ))}
                </select>
              </label>
              <GitCompareArrows aria-hidden="true" />
              <label>
                <span>Record B</span>
                <select
                  value={compareIds[1]}
                  onChange={(event) => {
                    setCompareIds(([left]) => [left, event.target.value]);
                    setComparison(null);
                    setRelationshipState('idle');
                    setRelationshipMessage(null);
                  }}
                >
                  {comparisonOptions.map((thesis) => (
                    <option value={thesis.id} key={`right-${thesis.id}`}>
                      {safeTitle(thesis.title)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button button--primary"
                type="button"
                disabled={compareState === 'working'}
                onClick={() => void runComparison()}
              >
                {compareState === 'working' ? (
                  <LoaderCircle className="spin" aria-hidden="true" />
                ) : (
                  <GitCompareArrows aria-hidden="true" />
                )}
                Compare evidence
              </button>
            </div>

            {compareError ? (
              <div className="inline-error" role="alert">
                <Info aria-hidden="true" /> {compareError}
              </div>
            ) : null}

            {comparison ? (
              <>
                <div className="comparison-sheet" aria-label="Computed comparison evidence">
                  <ComparisonColumn thesis={comparison.left} side="A" />
                  <div className="comparison-middle">
                    <span>
                      <Check aria-hidden="true" /> Shared verified terms
                    </span>
                    <div className="tag-row">
                      {comparison.sharedTerms?.map((term) => (
                        <span className="tag tag--shared" key={term}>
                          {term}
                        </span>
                      ))}
                    </div>
                    {comparison.notes?.map((note) => <p key={note}>{note}</p>)}
                  </div>
                  <ComparisonColumn thesis={comparison.right} side="B" />
                </div>
                <section className="relationship-confirmation" aria-labelledby="relationship-confirmation-title">
                  <div>
                    <p className="section-kicker">Human decision · separate audit event</p>
                    <h3 id="relationship-confirmation-title">Confirm only after reviewing both sources.</h3>
                    <p>
                      The computed score remains unchanged. This action records a curator's explicit
                      relationship decision and does not claim novelty or prove a research gap.
                    </p>
                  </div>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={relationshipState === 'working' || relationshipState === 'success'}
                    onClick={() => void confirmRelationship()}
                  >
                    {relationshipState === 'working' ? (
                      <LoaderCircle className="spin" aria-hidden="true" />
                    ) : (
                      <Check aria-hidden="true" />
                    )}
                    {relationshipState === 'success'
                      ? 'Human relationship recorded'
                      : 'Save human-confirmed relationship'}
                  </button>
                </section>
                {relationshipMessage ? (
                  <div
                    className={cx(
                      'action-message',
                      relationshipState === 'error' && 'action-message--error',
                    )}
                    role={relationshipState === 'error' ? 'alert' : 'status'}
                  >
                    {relationshipState === 'working' ? (
                      <LoaderCircle className="spin" aria-hidden="true" />
                    ) : relationshipState === 'error' ? (
                      <Info aria-hidden="true" />
                    ) : (
                      <Check aria-hidden="true" />
                    )}
                    <span>{relationshipMessage}</span>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="comparison-placeholder">
                <GitCompareArrows aria-hidden="true" />
                <div>
                  <strong>Choose two distinct verified records</strong>
                  <span>The desk will align available fields without inventing missing values.</span>
                </div>
              </div>
            )}
          </Panel>
        </>
      ) : (
        <Panel>
          <EmptyState
            kind="insufficient"
            title="The verified corpus is too small"
            detail="Verify at least two research records before calculating an explainable similarity trail."
            action={
              <Link className="button button--primary" to="/import">
                Open verification desk
              </Link>
            }
          />
        </Panel>
      )}
    </div>
  );
}
