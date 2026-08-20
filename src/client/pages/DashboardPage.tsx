import {
  ArrowRight,
  BookCopy,
  CheckCircle2,
  Clock3,
  FileCheck2,
  FileSearch,
  FileUp,
  Fingerprint,
  LibraryBig,
  Lightbulb,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { demoDashboard } from '../lib/demo';
import { formatDate, safeTitle } from '../lib/format';
import type { FreshnessState, ThesisSummary } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  RevisionRail,
  ReviewBadge,
  StatBlock,
} from '../components/ui';

function ThesisLedgerRow({ thesis }: { thesis: ThesisSummary }) {
  return (
    <Link className="ledger-row" to={`/theses/${encodeURIComponent(thesis.id)}`}>
      <span className="ledger-row__folio" aria-hidden="true">
        {thesis.year ?? '—'}
      </span>
      <span className="ledger-row__main">
        <strong>{safeTitle(thesis.title)}</strong>
        <small>
          {thesis.authors.length ? thesis.authors.join(', ') : 'Author unavailable'} ·{' '}
          {thesis.program || 'Program unavailable'}
        </small>
      </span>
      <ReviewBadge state={thesis.status} />
      <ArrowRight className="ledger-row__arrow" aria-hidden="true" />
    </Link>
  );
}
function freshness(value: FreshnessState | undefined): FreshnessState {
  return value ?? 'unknown';
}

export default function DashboardPage() {
  const remote = useRemoteData({
    load: api.getDashboard,
    demo: demoDashboard,
    isEmpty: () => false,
  });
  const data = remote.data;
  const revisions = data?.revisions;
  const today = new Intl.DateTimeFormat('en-PH', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  return (
    <div className="page-stack dashboard-page">
      <PageHeader
        eyebrow="Desk overview · daily brief"
        title="The archive remembers what research can continue."
        introduction="Review incoming evidence, check derived-data freshness, and follow traceable research threads from one local desk."
        actions={
          <>
            <Link className="button button--primary" to="/import">
              <FileUp aria-hidden="true" /> Import thesis
            </Link>
            <Link className="button button--secondary" to="/repository">
              <FileSearch aria-hidden="true" /> Search archive
            </Link>
          </>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      {remote.state === 'loading' ? (
        <LoadingBlock label="Preparing the research desk…" />
      ) : data ? (
        <>
          <section className="daily-brief" aria-labelledby="daily-brief-title">
            <div className="daily-brief__lead">
              <div className="daily-brief__date">
                <Clock3 aria-hidden="true" />
                <span>{today}</span>
              </div>
              <DataMarker kind={data.corpusKind ?? 'unknown'} />
              <h2 id="daily-brief-title">Archive brief</h2>
              <p>
                {data.needsReview
                  ? `${data.needsReview} record${data.needsReview === 1 ? '' : 's'} need a curator decision before entering search, mining, or the warehouse.`
                  : 'The review tray is clear. Newly verified evidence can now move through the derived-data pipeline.'}
              </p>
              <div className="daily-brief__note">
                <Fingerprint aria-hidden="true" />
                <span>
                  Original PDFs remain authoritative. Missing information stays missing until a human
                  verifies it.
                </span>
              </div>
            </div>
            <div className="daily-brief__stats">
              <StatBlock
                label="Local collection"
                value={data.totalTheses ?? '—'}
                note="imported records"
                tone="ink"
              />
              <StatBlock
                label="Evidence-ready"
                value={data.verifiedTheses ?? '—'}
                note="verified theses"
                tone="teal"
              />
              <StatBlock
                label="Review tray"
                value={data.needsReview ?? '—'}
                note="awaiting decisions"
                tone="ochre"
              />
              <StatBlock
                label="Searchable"
                value={data.searchablePages?.toLocaleString('en-PH') ?? '—'}
                note="approved pages"
                tone="plum"
              />
            </div>
          </section>

          <div className="dashboard-grid dashboard-grid--primary">
            <Panel
              eyebrow="Derived-data ledger"
              title="What is current?"
              action={<span className="folio-label">Corpus r{revisions?.corpus ?? '—'}</span>}
            >
              <div className="revision-list">
                <RevisionRail
                  label="Full-text index"
                  revision={revisions?.search}
                  state={freshness(revisions?.searchState)}
                />
                <RevisionRail
                  label="Similarity model"
                  revision={revisions?.mining}
                  state={freshness(revisions?.miningState)}
                />
                <RevisionRail
                  label="Research data mart"
                  revision={revisions?.warehouse}
                  state={freshness(revisions?.warehouseState)}
                />
              </div>
              <div className="ledger-footnote">
                <CheckCircle2 aria-hidden="true" />
                <span>
                  Search, mining, and analytics publish their source revision so stale evidence is visible.
                </span>
              </div>
            </Panel>

            <Panel
              eyebrow="Curator's tray"
              title="Needs verification"
              action={
                <Link className="text-button" to="/import">
                  Open tray <ArrowRight aria-hidden="true" />
                </Link>
              }
            >
              {data.reviewQueue?.length ? (
                <div className="compact-ledger">
                  {data.reviewQueue.slice(0, 3).map((thesis) => (
                    <ThesisLedgerRow key={thesis.id} thesis={thesis} />
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="The tray is clear"
                  detail="New imports will wait here until each required field is verified or marked unavailable."
                />
              )}
            </Panel>
          </div>

          <div className="dashboard-grid dashboard-grid--secondary">
            <Panel
              className="recent-records"
              eyebrow="Recent folios"
              title="Open research records"
              action={
                <Link className="text-button" to="/repository">
                  Full repository <ArrowRight aria-hidden="true" />
                </Link>
              }
            >
              {data.recentTheses?.length ? (
                <div className="folio-stack">
                  {data.recentTheses.slice(0, 4).map((thesis, index) => (
                    <Link
                      className="folio-card"
                      key={thesis.id}
                      to={`/theses/${encodeURIComponent(thesis.id)}`}
                    >
                      <span className="folio-card__tab">Folio {String(index + 1).padStart(2, '0')}</span>
                      <span className="folio-card__icon">
                        <BookCopy aria-hidden="true" />
                      </span>
                      <span className="folio-card__copy">
                        <strong>{safeTitle(thesis.title)}</strong>
                        <small>
                          {thesis.year ?? 'Year unavailable'} · {thesis.program || 'Program unavailable'}
                        </small>
                        <em>Updated {formatDate(thesis.updatedAt)}</em>
                      </span>
                      <ReviewBadge state={thesis.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  kind="archive"
                  title="No research has been imported"
                  detail="Begin with a permitted, prepared PDF. PACS will copy the source into local storage."
                  action={
                    <Link className="button button--primary button--small" to="/import">
                      <FileUp aria-hidden="true" /> Import first thesis
                    </Link>
                  }
                />
              )}
            </Panel>

            <Panel
              className="thread-preview"
              eyebrow="Continuity notebook"
              title="Candidate threads"
              action={
                <Link className="text-button" to="/analytics#continuity">
                  Review evidence <ArrowRight aria-hidden="true" />
                </Link>
              }
            >
              <div className="boundary-note">
                <Lightbulb aria-hidden="true" />
                <span>Candidate evidence - not a proven research gap</span>
              </div>
              {data.continuitySignals?.length ? (
                <div className="thread-list">
                  {data.continuitySignals.slice(0, 3).map((signal, index) => (
                    <article className="thread-card" key={signal.id}>
                      <span className="thread-card__index">{String(index + 1).padStart(2, '0')}</span>
                      <div>
                        <strong>{signal.label}</strong>
                        <p>{signal.detail}</p>
                        <small>
                          {signal.evidence.length} evidence item
                          {signal.evidence.length === 1 ? '' : 's'} · human review required
                        </small>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="Not enough verified evidence"
                  detail="Candidate threads appear only after verified limitations or recommendations can be compared."
                />
              )}
            </Panel>
          </div>

          <section className="desk-principles" aria-label="Research desk principles">
            <div>
              <LibraryBig aria-hidden="true" />
              <span>
                <strong>Preserve</strong> the original source
              </span>
            </div>
            <div>
              <FileCheck2 aria-hidden="true" />
              <span>
                <strong>Verify</strong> every structured claim
              </span>
            </div>
            <div>
              <FileSearch aria-hidden="true" />
              <span>
                <strong>Trace</strong> every result to evidence
              </span>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
