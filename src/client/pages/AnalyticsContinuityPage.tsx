import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  Database,
  GitMerge,
  Layers3,
  Lightbulb,
  LoaderCircle,
  RefreshCw,
  Route,
  TableProperties,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  EvidenceQuote,
  FreshnessBadge,
  LoadingBlock,
  PageHeader,
  Panel,
  QualityMark,
  cx,
} from '../components/ui';
import { api } from '../lib/api';
import { demoAnalytics, demoContinuitySignals } from '../lib/demo';
import { formatDate, formatPercent } from '../lib/format';
import type {
  AnalyticsData,
  ContinuitySignal,
  FrequencyDatum,
} from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';

interface AnalyticsDeskData {
  analytics: AnalyticsData;
  continuity: ContinuitySignal[];
}

const demoDesk: AnalyticsDeskData = {
  analytics: demoAnalytics,
  continuity: demoContinuitySignals,
};

const dimensionLabels = {
  topics: 'Topics',
  methods: 'Methods',
  technologies: 'Technologies',
  keywords: 'Keywords',
} as const;

type Dimension = keyof typeof dimensionLabels;

function FrequencyLedger({ rows }: { rows: FrequencyDatum[] }) {
  let maximum = 1;
  for (const row of rows) maximum = Math.max(maximum, row.count);
  return (
    <div className="frequency-ledger">
      {rows.map((row, index) => (
        <div className="frequency-row" key={row.label}>
          <span className="frequency-row__rank">{String(index + 1).padStart(2, '0')}</span>
          <div className="frequency-row__main">
            <div>
              <strong>{row.label}</strong>
              <span>{row.count} verified {row.count === 1 ? 'thesis' : 'theses'}</span>
            </div>
            <div className="frequency-row__bar" aria-hidden="true">
              <i style={{ width: `${Math.max(5, (row.count / maximum) * 100)}%` }} />
            </div>
          </div>
          <strong className="frequency-row__share">{formatPercent(row.share)}</strong>
        </div>
      ))}
    </div>
  );
}

function TrendFigure({ rows }: { rows: Array<{ year: number; count: number }> }) {
  let maximum = 1;
  for (const row of rows) maximum = Math.max(maximum, row.count);
  return (
    <figure className="trend-figure">
      <div className="trend-figure__plot" role="img" aria-label="Verified thesis count by year">
        {rows.map((row) => (
          <div className="trend-column" key={row.year}>
            <span>{row.count}</span>
            <i style={{ height: `${Math.max(8, (row.count / maximum) * 100)}%` }} />
            <strong>{row.year}</strong>
          </div>
        ))}
      </div>
      <figcaption>
        Descriptive counts only. The prototype corpus does not represent all university research.
      </figcaption>
    </figure>
  );
}

export default function AnalyticsContinuityPage() {
  const remote = useRemoteData<AnalyticsDeskData>({
    load: async (signal) => {
      const [analytics, continuity] = await Promise.all([
        api.getAnalytics(signal),
        api.getContinuity(signal),
      ]);
      return {
        analytics,
        continuity: Array.isArray(continuity) ? continuity : [],
      };
    },
    demo: demoDesk,
    isEmpty: (value) => !value.analytics,
  });
  const [dimension, setDimension] = useState<Dimension>('keywords');
  const [etlState, setEtlState] = useState<'idle' | 'working' | 'success' | 'error'>('idle');
  const [etlMessage, setEtlMessage] = useState<string | null>(null);
  const data = remote.data;
  const analytics = data?.analytics;

  const frequencyRows = useMemo(() => {
    return analytics?.frequencies?.[dimension] ?? [];
  }, [analytics?.frequencies, dimension]);

  const runEtl = async () => {
    setEtlState('working');
    setEtlMessage('Building a new analytical snapshot from verified operational records…');
    if (remote.state === 'demo') {
      setEtlState('success');
      setEtlMessage('Preview only: no synthetic warehouse snapshot was written.');
      return;
    }
    try {
      const result = await api.runEtl();
      setEtlState('success');
      setEtlMessage(
        result.runId
          ? `ETL run ${result.runId} completed. Refreshing the analytical ledger…`
          : 'The analytical snapshot completed. Refreshing the ledger…',
      );
      remote.reload();
    } catch (error) {
      setEtlState('error');
      setEtlMessage(error instanceof Error ? error.message : 'The ETL run failed safely.');
    }
  };

  return (
    <div className="page-stack analytics-page">
      <PageHeader
        eyebrow="Research data mart · continuity notebook"
        title="Patterns become useful when their lineage remains visible."
        introduction="Read descriptive frequencies, co-occurrences, and year summaries from a separate ETL snapshot, then return to the source records behind each candidate continuity signal."
        actions={
          <button
            className="button button--primary"
            type="button"
            disabled={etlState === 'working'}
            onClick={() => void runEtl()}
          >
            {etlState === 'working' ? (
              <LoaderCircle className="spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            Refresh data mart
          </button>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      {etlMessage ? (
        <div
          className={cx('action-message', etlState === 'error' && 'action-message--error')}
          role={etlState === 'error' ? 'alert' : 'status'}
        >
          {etlState === 'working' ? (
            <LoaderCircle className="spin" aria-hidden="true" />
          ) : etlState === 'error' ? (
            <AlertTriangle aria-hidden="true" />
          ) : (
            <Check aria-hidden="true" />
          )}
          <span>{etlMessage}</span>
        </div>
      ) : null}

      {remote.state === 'loading' ? (
        <LoadingBlock label="Reading the latest successful analytical snapshot…" />
      ) : analytics ? (
        <>
          <section className="warehouse-docket">
            <div className="warehouse-docket__identity">
              <Database aria-hidden="true" />
              <div>
                <span>Analytical snapshot</span>
                <strong>{analytics.snapshotId || 'No snapshot identifier'}</strong>
                <small>{analytics.snapshotAt ? formatDate(analytics.snapshotAt) : 'No completed ETL time'}</small>
              </div>
            </div>
            <div className="warehouse-docket__counts">
              <span>
                <small>Verified source</small>
                <strong>{analytics.sourceCount ?? '—'}</strong>
              </span>
              <ArrowRight aria-hidden="true" />
              <span>
                <small>Fact rows</small>
                <strong>{analytics.warehouseCount ?? '—'}</strong>
              </span>
            </div>
            <div className="warehouse-docket__state">
              <DataMarker kind={analytics.corpusKind ?? 'unknown'} compact />
              <FreshnessBadge state={analytics.freshness ?? 'unknown'} />
            </div>
          </section>

          {analytics.freshness === 'stale' ? (
            <div className="stale-note" role="status">
              <RefreshCw aria-hidden="true" />
              <p>
                <strong>The corpus has newer verified evidence.</strong>
                These analytics remain truthful to the labeled snapshot, but they do not include the latest
                corpus revision.
              </p>
            </div>
          ) : null}

          <div className="analytics-grid analytics-grid--main">
            <Panel
              className="frequency-panel"
              eyebrow="Dimension ledger"
              title="Recurring verified concepts"
              action={<TableProperties aria-hidden="true" />}
            >
              <div className="dimension-tabs" role="tablist" aria-label="Analytical dimension">
                {(Object.keys(dimensionLabels) as Dimension[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={dimension === key}
                    className={cx(dimension === key && 'is-active')}
                    onClick={() => setDimension(key)}
                  >
                    {dimensionLabels[key]}
                  </button>
                ))}
              </div>
              {frequencyRows.length ? (
                <FrequencyLedger rows={frequencyRows} />
              ) : (
                <EmptyState
                  kind="insufficient"
                  title={`No verified ${dimensionLabels[dimension].toLowerCase()}`}
                  detail="The analytical mart does not invent dimension values merely to complete a chart."
                />
              )}
            </Panel>

            <Panel eyebrow="Year desk" title="Corpus coverage by year" action={<BarChart3 aria-hidden="true" />}>
              {analytics.trends?.length && analytics.trends.length > 1 ? (
                <TrendFigure rows={analytics.trends} />
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="Insufficient year coverage"
                  detail="At least two represented years are needed before PACS shows a descriptive year comparison."
                />
              )}
            </Panel>
          </div>

          <div className="analytics-grid analytics-grid--secondary">
            <Panel eyebrow="Factless pattern table" title="Co-occurring concepts" action={<GitMerge aria-hidden="true" />}>
              {analytics.cooccurrences?.length ? (
                <div className="cooccurrence-list">
                  {analytics.cooccurrences.map((item, index) => (
                    <article key={`${item.left}-${item.right}`}>
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <div>
                        <strong>{item.left}</strong>
                        <Route aria-hidden="true" />
                        <strong>{item.right}</strong>
                      </div>
                      <small>{item.count} shared {item.count === 1 ? 'thesis' : 'theses'}</small>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="No repeated concept pairs"
                  detail="A co-occurrence appears only when verified concepts share supporting thesis records."
                />
              )}
            </Panel>

            <Panel eyebrow="ETL reconciliation" title="Snapshot quality checks" action={<Layers3 aria-hidden="true" />}>
              {analytics.qualityChecks?.length ? (
                <div className="quality-list">
                  {analytics.qualityChecks.map((check) => (
                    <QualityMark
                      key={check.name}
                      status={check.status}
                      label={check.name}
                      detail={check.detail}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="No ETL checks reported"
                  detail="The snapshot should not be treated as defense-ready until source reconciliation is recorded."
                />
              )}
            </Panel>
          </div>

          {analytics.insufficientReasons?.length ? (
            <aside className="insufficiency-ledger">
              <AlertTriangle aria-hidden="true" />
              <div>
                <strong>Interpretation limits</strong>
                <ul>
                  {analytics.insufficientReasons.map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
              </div>
            </aside>
          ) : null}

          <section className="continuity-section" id="continuity" aria-labelledby="continuity-title">
            <div className="continuity-section__heading">
              <div>
                <p className="eyebrow">Continuity notebook · human review</p>
                <h2 id="continuity-title">Follow recurring evidence back to the source.</h2>
                <p>
                  PACS surfaces repeated verified limitations, recommendations, and themes. An adviser or
                  researcher decides whether they merit further investigation.
                </p>
              </div>
              <div className="decision-boundary">
                <Lightbulb aria-hidden="true" />
                <div>
                  <strong>Candidate evidence - not a proven research gap</strong>
                  <span>No title approval or novelty claim is produced.</span>
                </div>
              </div>
            </div>

            {data?.continuity.length ? (
              <div className="continuity-cards">
                {data.continuity.map((signal, index) => (
                  <article className="continuity-card" key={signal.id}>
                    <div className="continuity-card__number">Thread {String(index + 1).padStart(2, '0')}</div>
                    <div className="continuity-card__head">
                      <span className={cx('signal-kind', `signal-kind--${signal.kind ?? 'unknown'}`)}>
                        {signal.kind ?? 'candidate'}
                      </span>
                      {typeof signal.strength === 'number' ? (
                        <span>{formatPercent(signal.strength)} section similarity</span>
                      ) : null}
                    </div>
                    <h3>{signal.label}</h3>
                    <p>{signal.detail}</p>
                    <div className="continuity-card__evidence">
                      {signal.evidence.map((evidence, evidenceIndex) => (
                        <div key={`${signal.id}-${evidenceIndex}`}>
                          <EvidenceQuote
                            excerpt={evidence.excerpt}
                            section={evidence.section}
                            page={evidence.page}
                          />
                          {evidence.thesisId ? (
                            <Link className="text-button" to={`/theses/${encodeURIComponent(evidence.thesisId)}`}>
                              {evidence.thesisTitle || 'Open supporting folio'} <ArrowRight aria-hidden="true" />
                            </Link>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <Panel>
                <EmptyState
                  kind="insufficient"
                  title="No continuity candidates yet"
                  detail="Verify limitations and recommendations across multiple theses before PACS compares recurring evidence."
                />
              </Panel>
            )}
          </section>
        </>
      ) : (
        <Panel>
          <EmptyState
            kind="insufficient"
            title="No analytical snapshot exists"
            detail="Verify research records, then run ETL to build the separate local research data mart."
            action={
              <button className="button button--primary" type="button" onClick={() => void runEtl()}>
                Build first snapshot
              </button>
            }
          />
        </Panel>
      )}
    </div>
  );
}
