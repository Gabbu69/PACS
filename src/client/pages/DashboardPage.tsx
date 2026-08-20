import {
  ArrowRight,
  BarChart3,
  BookOpenText,
  CheckCircle2,
  Database,
  FileSearch,
  FileUp,
  FlaskConical,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  ReviewBadge,
} from '../components/ui';
import { useRemoteData } from '../hooks/useRemoteData';
import { api } from '../lib/api';
import { demoDashboard } from '../lib/demo';
import { safeTitle } from '../lib/format';
import type { FreshnessState, ThesisSummary } from '../lib/types';

function displayCount(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toLocaleString('en-PH');
}

function freshnessLabel(value: FreshnessState | undefined): string {
  if (value === 'current') return 'Current';
  if (value === 'stale') return 'Refresh needed';
  if (value === 'never_run') return 'Not built';
  return 'Unknown';
}

function ReviewQueueItem({ thesis }: { thesis: ThesisSummary }) {
  return (
    <Link className="workflow-review-item" to={`/theses/${encodeURIComponent(thesis.id)}`}>
      <span className="workflow-review-item__copy">
        <strong>{safeTitle(thesis.title)}</strong>
        <small>
          {thesis.authors.length ? thesis.authors.join(', ') : 'Author unavailable'}
          {thesis.year ? ` · ${thesis.year}` : ''}
        </small>
      </span>
      <ReviewBadge state={thesis.status} />
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}

export default function DashboardPage() {
  const remote = useRemoteData({
    load: api.getDashboard,
    demo: demoDashboard,
    isEmpty: () => false,
  });
  const data = remote.data;
  const reviewCount = data?.needsReview ?? data?.reviewQueue?.length;
  const recentThesis = data?.recentTheses?.[0];
  const continuityCandidate = data?.continuitySignals?.[0];
  const revisions = data?.revisions;

  return (
    <div className="page-stack dashboard-page dashboard-page--human-centered">
      <PageHeader
        eyebrow="Platform for Academic Continuity and Search"
        title="Keep research connected to its evidence."
        introduction="Preserve permitted theses, verify every claim, and continue earlier work from one private local desk."
        variant="centered"
        trustLine={
          <span className="dashboard-hero__trust">
            <ShieldCheck aria-hidden="true" />
            Stored locally on 127.0.0.1 · human-reviewed evidence only
          </span>
        }
        actions={
          <>
            <Link className="button button--primary" to="/repository">
              <Search aria-hidden="true" /> Search archive
            </Link>
            <Link className="button button--secondary" to="/import">
              <FileUp aria-hidden="true" /> Import PDF
            </Link>
          </>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      {remote.state === 'loading' ? (
        <LoadingBlock label="Opening the local research desk…" />
      ) : data ? (
        <section className="workflow-board" aria-labelledby="workflow-board-title">
          <h2 className="sr-only" id="workflow-board-title">
            Research evidence workflow
          </h2>

          <Panel
            className="workflow-board__verification"
            eyebrow="Verification queue"
            title="Review before reuse"
            action={
              <Link className="text-button" to="/import">
                Open queue <ArrowRight aria-hidden="true" />
              </Link>
            }
          >
            <div
              className="workflow-board__count"
              aria-label={`${displayCount(reviewCount)} records need review`}
            >
              <strong>{displayCount(reviewCount)}</strong>
              <span>{reviewCount === 1 ? 'record needs review' : 'records need review'}</span>
            </div>
            {data.reviewQueue?.length ? (
              <div className="workflow-review-list">
                {data.reviewQueue.slice(0, 2).map((thesis) => (
                  <ReviewQueueItem key={thesis.id} thesis={thesis} />
                ))}
              </div>
            ) : (
              <EmptyState
                title="No records are waiting"
                detail="New imports appear here until a curator verifies their fields or marks them unavailable."
              />
            )}
          </Panel>

          <Panel
            className="workflow-board__readiness"
            tone="mint"
            eyebrow="Evidence readiness"
            title="Approved for discovery"
            action={<DataMarker kind={data.corpusKind ?? 'unknown'} compact />}
          >
            <div className="readiness-metrics">
              <div className="readiness-metric">
                <strong>{displayCount(data.verifiedTheses)}</strong>
                <span>verified theses</span>
                <small>
                  {data.totalTheses === null || data.totalTheses === undefined
                    ? 'Collection total unavailable'
                    : `${displayCount(data.totalTheses)} total records`}
                </small>
              </div>
              <div className="readiness-metric">
                <strong>{displayCount(data.searchablePages)}</strong>
                <span>approved pages</span>
                <small>Available to evidence-linked search</small>
              </div>
            </div>
            <p className="readiness-note">
              <CheckCircle2 aria-hidden="true" /> Only verified sections and approved source pages are
              included.
            </p>
          </Panel>

          <nav className="workflow-board__shortcuts" aria-label="Research desk shortcuts">
            <div className="workflow-shortcut-intro">
              <strong>Continue your work</strong>
              <span>Open a focused workspace</span>
            </div>
            <Link to="/repository">
              <FileSearch aria-hidden="true" /> Search
            </Link>
            <Link to="/import">
              <FileUp aria-hidden="true" /> Import
            </Link>
            <Link to="/pql">
              <FlaskConical aria-hidden="true" /> PQL
            </Link>
            <Link to="/analytics">
              <BarChart3 aria-hidden="true" /> Analytics
            </Link>
          </nav>

          <section
            className="workflow-board__evidence-stage"
            aria-label="Recent evidence and derived-data status"
          >
            <div className="evidence-stage__wash" aria-hidden="true" />

            <article className="evidence-stage-card evidence-stage-card--thesis">
              <div className="evidence-stage-card__heading">
                <span className="evidence-stage-card__icon">
                  <BookOpenText aria-hidden="true" />
                </span>
                <span>Recent thesis</span>
              </div>
              {recentThesis ? (
                <>
                  <h3>{safeTitle(recentThesis.title)}</h3>
                  <p>
                    {recentThesis.authors.length
                      ? recentThesis.authors.join(', ')
                      : 'Author unavailable'}
                  </p>
                  <small>
                    {recentThesis.program || 'Program unavailable'}
                    {recentThesis.year ? ` · ${recentThesis.year}` : ''}
                  </small>
                  <div className="evidence-stage-card__footer">
                    <ReviewBadge state={recentThesis.status} />
                    <Link
                      className="text-button"
                      to={`/theses/${encodeURIComponent(recentThesis.id)}`}
                    >
                      Open record <ArrowRight aria-hidden="true" />
                    </Link>
                  </div>
                </>
              ) : (
                <EmptyState
                  kind="archive"
                  title="No thesis has been imported"
                  detail="A permitted PDF will appear here after it is copied into local storage."
                  action={
                    <Link className="button button--primary button--small" to="/import">
                      <FileUp aria-hidden="true" /> Import first PDF
                    </Link>
                  }
                />
              )}
            </article>

            <article className="evidence-stage-card evidence-stage-card--continuity">
              <div className="boundary-note">
                <ShieldCheck aria-hidden="true" />
                <span>Candidate evidence - not a proven research gap</span>
              </div>
              {continuityCandidate ? (
                <>
                  <span className="evidence-stage-card__label">Continuity candidate</span>
                  <h3>{continuityCandidate.label}</h3>
                  <p>{continuityCandidate.detail}</p>
                  <small>
                    {continuityCandidate.evidence.length} supporting evidence item
                    {continuityCandidate.evidence.length === 1 ? '' : 's'} · human review required
                  </small>
                  <Link className="text-button" to="/analytics#continuity">
                    Review sources <ArrowRight aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="No continuity candidate yet"
                  detail="Candidates appear only when multiple verified records provide supporting evidence."
                  action={
                    <Link className="text-button" to="/analytics#continuity">
                      Open continuity view <ArrowRight aria-hidden="true" />
                    </Link>
                  }
                />
              )}
            </article>

            <article className="evidence-stage-card evidence-stage-card--freshness">
              <div className="evidence-stage-card__heading">
                <span className="evidence-stage-card__icon">
                  <Database aria-hidden="true" />
                </span>
                <span>Derived-data freshness</span>
              </div>
              <strong className="freshness-revision">Corpus r{revisions?.corpus ?? '—'}</strong>
              <dl className="freshness-list">
                <div>
                  <dt>Search index</dt>
                  <dd>
                    <span>
                      {revisions?.search === null || revisions?.search === undefined
                        ? 'No revision'
                        : `r${revisions.search}`}
                    </span>
                    <strong>{freshnessLabel(revisions?.searchState)}</strong>
                  </dd>
                </div>
                <div>
                  <dt>Similarity</dt>
                  <dd>
                    <span>
                      {revisions?.mining === null || revisions?.mining === undefined
                        ? 'No revision'
                        : `r${revisions.mining}`}
                    </span>
                    <strong>{freshnessLabel(revisions?.miningState)}</strong>
                  </dd>
                </div>
                <div>
                  <dt>Data mart</dt>
                  <dd>
                    <span>
                      {revisions?.warehouse === null || revisions?.warehouse === undefined
                        ? 'No revision'
                        : `r${revisions.warehouse}`}
                    </span>
                    <strong>{freshnessLabel(revisions?.warehouseState)}</strong>
                  </dd>
                </div>
              </dl>
              <Link className="text-button" to="/settings">
                <RefreshCw aria-hidden="true" /> Check revisions
              </Link>
            </article>
          </section>
        </section>
      ) : null}
    </div>
  );
}
