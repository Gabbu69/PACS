import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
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
import { Link, useLocation } from 'react-router-dom';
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
  EtlRunDetail,
  EtlRunSummary,
  FrequencyDatum,
} from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';

interface AnalyticsDeskData {
  analytics: AnalyticsData;
  continuity: ContinuitySignal[];
  etlRuns: EtlRunSummary[];
}

const demoDesk: AnalyticsDeskData = {
  analytics: demoAnalytics,
  continuity: demoContinuitySignals,
  etlRuns: [],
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
  const location = useLocation();
  const dimensionTabs = useRef<Array<HTMLButtonElement | null>>([]);
  const remote = useRemoteData<AnalyticsDeskData>({
    load: async (signal) => {
      const [analytics, continuity, etlRuns] = await Promise.all([
        api.getAnalytics(signal),
        api.getContinuity(signal),
        api.getEtlRuns(signal),
      ]);
      return {
        analytics,
        continuity: Array.isArray(continuity) ? continuity : [],
        etlRuns,
      };
    },
    demo: demoDesk,
    isEmpty: (value) => !value.analytics,
  });
  const [dimension, setDimension] = useState<Dimension>('keywords');
  const [etlState, setEtlState] = useState<'idle' | 'working' | 'success' | 'error'>('idle');
  const [etlMessage, setEtlMessage] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<EtlRunDetail | null>(null);
  const [visibleCooccurrences, setVisibleCooccurrences] = useState(8);
  const [visibleContinuity, setVisibleContinuity] = useState(6);
  const data = remote.data;
  const analytics = data?.analytics;

  const frequencyRows = useMemo(() => {
    return analytics?.frequencies?.[dimension] ?? [];
  }, [analytics?.frequencies, dimension]);

  useEffect(() => {
    if (remote.state === 'loading' || !location.hash) return;
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'start' });
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
  }, [location.hash, remote.state]);

  const moveDimensionTab = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys = Object.keys(dimensionLabels) as Dimension[];
    const target = event.key === 'ArrowRight'
      ? (index + 1) % keys.length
      : event.key === 'ArrowLeft'
        ? (index - 1 + keys.length) % keys.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? keys.length - 1
            : null;
    if (target === null) return;
    event.preventDefault();
    setDimension(keys[target]!);
    dimensionTabs.current[target]?.focus();
  };

  const openEtlRun = async (runId: string) => {
    try {
      setSelectedRun(await api.getEtlRun(runId));
    } catch (error) {
      setEtlState('error');
      setEtlMessage(error instanceof Error ? error.message : 'The ETL ledger entry could not be opened.');
    }
  };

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
        eyebrow="Analytics and continuity"
        title="Read patterns with source context."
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

      <nav className="analytics-section-nav" aria-label="Analytics sections">
        <a href="#frequencies">Frequencies</a>
        <a href="#trends">Trends</a>
        <a href="#cooccurrences">Co-occurrence</a>
        <a href="#etl-ledger">ETL ledger</a>
        <a href="#continuity">Continuity</a>
      </nav>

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
              id="frequencies"
              className="frequency-panel"
              eyebrow="Verified concepts"
              title="Recurring verified concepts"
              action={<TableProperties aria-hidden="true" />}
            >
              <div className="dimension-tabs" role="tablist" aria-label="Analytical dimension">
                {(Object.keys(dimensionLabels) as Dimension[]).map((key) => (
                  <button
                    key={key}
                    ref={(element) => { dimensionTabs.current[(Object.keys(dimensionLabels) as Dimension[]).indexOf(key)] = element; }}
                    type="button"
                    role="tab"
                    aria-selected={dimension === key}
                    aria-controls="dimension-panel"
                    tabIndex={dimension === key ? 0 : -1}
                    className={cx(dimension === key && 'is-active')}
                    onClick={() => setDimension(key)}
                    onKeyDown={(event) => moveDimensionTab(event, (Object.keys(dimensionLabels) as Dimension[]).indexOf(key))}
                  >
                    {dimensionLabels[key]}
                  </button>
                ))}
              </div>
              <div id="dimension-panel" role="tabpanel" tabIndex={0}>
                {frequencyRows.length ? (
                  <FrequencyLedger rows={frequencyRows} />
                ) : (
                  <EmptyState
                    kind="insufficient"
                    title={`No verified ${dimensionLabels[dimension].toLowerCase()}`}
                    detail="The analytical mart does not invent dimension values merely to complete a chart."
                  />
                )}
              </div>
            </Panel>

            <Panel id="trends" eyebrow="Year coverage" title="Corpus coverage by year" action={<BarChart3 aria-hidden="true" />}>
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
            <Panel id="cooccurrences" eyebrow="Concept relationships" title="Co-occurring concepts" action={<GitMerge aria-hidden="true" />}>
              {analytics.cooccurrences?.length ? (
                <div className="cooccurrence-list">
                  {analytics.cooccurrences.slice(0, visibleCooccurrences).map((item, index) => (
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
                  {analytics.cooccurrences.length > visibleCooccurrences ? (
                    <button className="button button--secondary" type="button" onClick={() => setVisibleCooccurrences((value) => value + 8)}>
                      Show 8 more pairs
                    </button>
                  ) : null}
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

          <Panel id="etl-ledger" eyebrow="ETL evidence ledger" title="Snapshot run history" action={<Database aria-hidden="true" />}>
            {data.etlRuns.length ? (
              <div className="etl-ledger">
                <div className="etl-ledger__runs" role="list" aria-label="ETL runs">
                  {data.etlRuns.map((run) => (
                    <button key={run.id} type="button" role="listitem" className={cx(selectedRun?.id === run.id && 'is-active')} onClick={() => void openEtlRun(run.id)}>
                      <span><strong>Revision {run.sourceRevision}</strong><small>{formatDate(run.startedAt)}</small></span>
                      <span>{run.loadedCount} loaded · {run.skippedCount} skipped</span>
                      <QualityMark status={run.status === 'completed' && run.failedCheckCount === 0 ? 'passed' : run.status === 'failed' ? 'failed' : 'warning'} label={run.status} />
                    </button>
                  ))}
                </div>
                <div className="etl-ledger__detail" aria-live="polite">
                  {selectedRun ? (
                    <>
                      <dl className="technical-ledger">
                        <div><dt>Run</dt><dd><code>{selectedRun.id}</code></dd></div>
                        <div><dt>Snapshot</dt><dd><code>{selectedRun.snapshotId ?? 'Not published'}</code></dd></div>
                        <div><dt>Checksum</dt><dd><code>{selectedRun.checksum ?? 'Unavailable'}</code></dd></div>
                        <div><dt>Status</dt><dd>{selectedRun.status}</dd></div>
                      </dl>
                      <div className="quality-list">
                        {selectedRun.qualityChecks.map((check) => (
                          <QualityMark key={check.name} status={check.passed ? 'passed' : 'failed'} label={check.name.replaceAll('_', ' ')} detail={check.details ?? `Expected ${check.expected ?? 'not recorded'}; actual ${check.actual ?? 'not recorded'}.`} />
                        ))}
                      </div>
                      {selectedRun.items.filter((item) => item.outcome !== 'loaded').length ? (
                        <ul className="plain-list">
                          {selectedRun.items.filter((item) => item.outcome !== 'loaded').map((item) => (
                            <li key={item.thesisId}><code>{item.thesisId}</code> — {item.reason ?? item.outcome}</li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : (
                    <p>Select a run to inspect its checksum, reconciliation checks, and skipped-record reasons.</p>
                  )}
                </div>
              </div>
            ) : (
              <EmptyState kind="insufficient" title="No ETL history yet" detail="Run the first analytical refresh to create a versioned ledger entry." />
            )}
          </Panel>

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
                {data.continuity.slice(0, visibleContinuity).map((signal, index) => (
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
                    {signal.explanation ? <p className="continuity-card__explanation">{signal.explanation}</p> : null}
                    <div className="tag-row">
                      {signal.phraseKind ? <span className="tag">{signal.phraseKind}</span> : null}
                      {typeof signal.documentFrequency === 'number' ? <span className="tag">{signal.documentFrequency} theses</span> : null}
                      {signal.algorithmVersion ? <span className="tag"><code>{signal.algorithmVersion}</code></span> : null}
                    </div>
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
                {data.continuity.length > visibleContinuity ? (
                  <button className="button button--secondary" type="button" onClick={() => setVisibleContinuity((value) => value + 6)}>
                    Show 6 more candidates
                  </button>
                ) : null}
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
